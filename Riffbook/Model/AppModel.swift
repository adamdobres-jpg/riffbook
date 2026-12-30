import Foundation
import Observation
import RiffCore

/// The library in memory, and every change that can be made to it.
@MainActor @Observable
final class AppModel {
    static let shared = AppModel()

    private(set) var library = Library()
    /// Takes whose key and tempo are still being worked out.
    private(set) var analysing: Set<UUID> = []
    var alert: String?

    let store: LibraryStore
    /// Set when the saved library exists but couldn't be read. Saving would destroy it.
    @ObservationIgnored private var isLocked = false
    @ObservationIgnored private var pendingSave: Task<Void, Never>?

    private init() {
        let index = URL.applicationSupportDirectory.appending(path: "library.json")
        do {
            store = try LibraryStore(indexURL: index, audioFolder: .documentsDirectory)
        } catch {
            fatalError("The app's own folders are unavailable: \(error)")
        }
        do {
            library = try store.load()
        } catch {
            isLocked = true
            alert = "Your library couldn't be opened, so nothing will be saved over it. Close Riffbook and try again. (\(error.localizedDescription))"
            return
        }
        // Listed now, before a new recording can appear in the folder and look like a stray.
        let strays = (try? store.strays(in: library)) ?? []
        if !strays.isEmpty { Task { await adopt(strays) } }
    }

    // MARK: Looking things up

    var ideas: [Take] { takes(in: nil) }

    func takes(in songID: UUID?) -> [Take] {
        library.takes.filter { $0.songID == songID }.sorted { $0.createdAt > $1.createdAt }
    }

    func song(_ id: UUID?) -> Song? { library.songs.first { $0.id == id } }
    func take(_ id: UUID?) -> Take? { library.takes.first { $0.id == id } }

    // MARK: Changing things

    func addSong(titled title: String) -> UUID {
        let song = Song(title: title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "Untitled Song" : title)
        library.songs.append(song)
        save()
        return song.id
    }

    func updateSong(_ id: UUID, _ change: (inout Song) -> Void) {
        guard let index = library.songs.firstIndex(where: { $0.id == id }) else { return }
        var song = library.songs[index]
        change(&song)
        guard song != library.songs[index] else { return }
        song.updatedAt = Date()
        library.songs[index] = song
        save()
    }

    func updateTake(_ id: UUID, _ change: (inout Take) -> Void) {
        guard let index = library.takes.firstIndex(where: { $0.id == id }) else { return }
        change(&library.takes[index])
        save()
    }

    func move(_ takeID: UUID, to songID: UUID?) {
        let title = library.nextTitle(for: songID)
        updateTake(takeID) { take in
            // Numbered names belong to the place they came from; names someone chose are kept.
            if take.title.wholeMatch(of: #/(Idea|Take) \d+/#) != nil { take.title = title }
            take.songID = songID
        }
        if let songID, let key = take(takeID)?.key { updateSong(songID) { $0.key = $0.key ?? key } }
    }

    func deleteTake(_ id: UUID) {
        guard let take = take(id) else { return }
        library.takes.removeAll { $0.id == id }
        // Forget the take first: if this is cut short, the audio comes back as a stray, not a dead entry.
        if saveNow() { take.tracks.forEach { deleteAudio($0.fileName) } }
    }

    func deleteSong(_ id: UUID, keepingTakes: Bool) {
        let takes = takes(in: id)
        if keepingTakes {
            takes.reversed().forEach { move($0.id, to: nil) }
        } else {
            takes.forEach { deleteTake($0.id) }
        }
        library.songs.removeAll { $0.id == id }
        saveNow()
    }

    func deleteTrack(_ trackID: UUID, from takeID: UUID) {
        guard let take = take(takeID), take.tracks.count > 1, let track = take.tracks.first(where: { $0.id == trackID }) else { return }
        updateTake(takeID) { $0.tracks.removeAll { $0.id == trackID } }
        if saveNow() { deleteAudio(track.fileName) }
    }

    private func deleteAudio(_ fileName: String) {
        try? FileManager.default.removeItem(at: store.audioFolder.appending(path: fileName))
    }

    // MARK: Recordings coming in

    func addTake(_ result: Recorder.Result, songID: UUID?, marks: [SectionMark], click: Recorder.Click?, compact: Bool) -> UUID {
        let track = Track(name: "Original", fileName: result.fileName, duration: result.seconds)
        var take = Take(title: library.nextTitle(for: songID), createdAt: result.startedAt, songID: songID,
                        track: track, sampleRate: result.sampleRate)
        take.marks = marks
        if let click {
            take.bpm = click.bpm
            take.beatsPerBar = click.beatsPerBar
            take.recordedToClick = true
        }
        library.takes.append(take)
        saveNow()
        Task { await process(take, track, compact: compact) }
        return take.id
    }

    func addLayer(_ result: Recorder.Result, to takeID: UUID, compact: Bool) async {
        guard let take = take(takeID) else { return }
        var fileName = result.fileName
        if result.sampleRate != take.sampleRate {
            let source = store.audioFolder.appending(path: fileName)
            do {
                let converted = try await Task.detached { try AudioFiles.resample(source, to: take.sampleRate) }.value
                fileName = try replace(source, with: converted)
            } catch {
                alert = "The layer couldn't be matched to this take, so it was saved as a separate idea."
                _ = addTake(result, songID: take.songID, marks: [], click: nil, compact: compact)
                return
            }
        }
        let track = Track(name: "Layer \(take.tracks.count)", fileName: fileName, offset: result.offset, duration: result.seconds)
        updateTake(takeID) { $0.tracks.append(track) }
        saveNow()
        if compact { await compress(track, in: takeID) }
    }

    func importAudio(_ urls: [URL], into songID: UUID?) async {
        for url in urls {
            let isScoped = url.startAccessingSecurityScopedResource()
            defer { if isScoped { url.stopAccessingSecurityScopedResource() } }
            let target = store.freeURL(named: url.deletingPathExtension().lastPathComponent, extension: url.pathExtension)
            do {
                try await Task.detached { try FileManager.default.copyItem(at: url, to: target) }.value
            } catch {
                alert = "“\(url.lastPathComponent)” couldn't be imported: \(error.localizedDescription)"
                continue
            }
            if await !adopt([target], songID: songID) {
                deleteAudio(target.lastPathComponent)
                alert = "“\(url.lastPathComponent)” isn't audio that Riffbook can open."
            }
        }
    }

    /// Makes takes out of files already in the audio folder. Unreadable ones are left alone.
    @discardableResult
    private func adopt(_ urls: [URL], songID: UUID? = nil) async -> Bool {
        var adoptedAll = true
        for url in urls {
            guard let info = try? await Task.detached(operation: { try AudioFiles.info(url) }).value else {
                adoptedAll = false
                continue
            }
            let created = try? url.resourceValues(forKeys: [.creationDateKey]).creationDate
            let track = Track(name: "Original", fileName: url.lastPathComponent, duration: info.seconds)
            let take = Take(title: url.deletingPathExtension().lastPathComponent, createdAt: created ?? Date(), songID: songID,
                            track: track, sampleRate: info.sampleRate)
            library.takes.append(take)
            saveNow()
            Task { await process(take, track, compact: false) }
        }
        return adoptedAll
    }

    private func process(_ take: Take, _ track: Track, compact: Bool) async {
        analysing.insert(take.id)
        let url = store.audioFolder.appending(path: track.fileName)
        let needsTempo = take.bpm == nil
        let found = try? await Task.detached(priority: .utility) { try AudioFiles.analyse(url, needsTempo: needsTempo) }.value
        analysing.remove(take.id)
        if let found {
            updateTake(take.id) {
                $0.key = $0.key ?? found.key
                $0.bpm = $0.bpm ?? found.bpm
            }
            if let songID = self.take(take.id)?.songID {
                updateSong(songID) { $0.key = $0.key ?? found.key }
            }
        }
        if compact { await compress(track, in: take.id) }
    }

    /// If this fails for any reason the lossless original simply stays.
    private func compress(_ track: Track, in takeID: UUID) async {
        let source = store.audioFolder.appending(path: track.fileName)
        guard let smaller = try? await Task.detached(priority: .utility, operation: { try AudioFiles.compress(source) }).value,
              take(takeID)?.tracks.contains(where: { $0.id == track.id }) == true else { return }
        let target = store.freeURL(named: source.deletingPathExtension().lastPathComponent, extension: smaller.pathExtension)
        guard (try? FileManager.default.moveItem(at: smaller, to: target)) != nil else { return }
        updateTake(takeID) { take in
            for index in take.tracks.indices where take.tracks[index].id == track.id {
                take.tracks[index].fileName = target.lastPathComponent
            }
        }
        if saveNow() { deleteAudio(track.fileName) }
    }

    private func replace(_ original: URL, with converted: URL) throws -> String {
        let target = store.freeURL(named: original.deletingPathExtension().lastPathComponent, extension: converted.pathExtension)
        try FileManager.default.moveItem(at: converted, to: target)
        try? FileManager.default.removeItem(at: original)
        return target.lastPathComponent
    }

    // MARK: Saving

    /// Waits a moment, so typing lyrics doesn't write the library on every key.
    private func save() {
        pendingSave?.cancel()
        pendingSave = Task {
            try? await Task.sleep(for: .milliseconds(500))
            if !Task.isCancelled { saveNow() }
        }
    }

    @discardableResult
    func saveNow() -> Bool {
        pendingSave?.cancel()
        pendingSave = nil
        guard !isLocked else { return false }
        do {
            try store.save(library)
            return true
        } catch {
            alert = "Your changes couldn't be saved: \(error.localizedDescription)"
            return false
        }
    }
}
