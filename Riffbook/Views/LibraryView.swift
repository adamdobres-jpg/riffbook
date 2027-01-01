import RiffCore
import SwiftUI
import UniformTypeIdentifiers

struct LibraryView: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router
    @State private var search = ""
    @State private var namesSong = false
    @State private var newTitle = ""
    @State private var showsSettings = false
    @State private var importsAudio = false
    @State private var showsAllIdeas = false

    private var songs: [Song] {
        model.library.songsByActivity.filter {
            search.isEmpty || $0.title.localizedCaseInsensitiveContains(search) || $0.lyrics.localizedCaseInsensitiveContains(search)
        }
    }

    /// Searching looks at every take, not just loose ideas.
    private var takes: [Take] {
        guard !search.isEmpty else { return model.ideas }
        return model.library.takes
            .filter { $0.title.localizedCaseInsensitiveContains(search) || $0.notes.localizedCaseInsensitiveContains(search) }
            .sorted { $0.createdAt > $1.createdAt }
    }

    private var isCollapsed: Bool { search.isEmpty && !showsAllIdeas && takes.count > 5 }

    var body: some View {
        List {
            if !takes.isEmpty {
                Section(search.isEmpty ? "Ideas" : "Takes") {
                    ForEach(isCollapsed ? Array(takes.prefix(4)) : takes) { TakeRow(take: $0) }
                    if isCollapsed { Button("Show all \(takes.count) ideas") { showsAllIdeas = true } }
                }
            }
            if !songs.isEmpty {
                Section("Songs") {
                    ForEach(songs) { SongRow(song: $0) }
                }
            }
        }
        .overlay {
            if model.library.songs.isEmpty, model.library.takes.isEmpty {
                ContentUnavailableView("Catch the first one", systemImage: "waveform",
                                       description: Text("Press record and hum it, strum it or sing it. Sort it into a song later."))
            } else if songs.isEmpty, takes.isEmpty {
                ContentUnavailableView.search(text: search)
            }
        }
        .searchable(text: $search, prompt: "Titles, lyrics and notes")
        .navigationTitle("Songreel")
        .toolbar {
            ToolbarItem(placement: .topBarLeading) {
                Button("Settings", systemImage: "gearshape") { showsSettings = true }
            }
            ToolbarItem(placement: .topBarTrailing) {
                Menu("Add", systemImage: "plus") {
                    Button("New Song", systemImage: "music.note.list") { namesSong = true }
                    Button("Import Audio", systemImage: "square.and.arrow.down") { importsAudio = true }
                }
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { RecordBar() }
        .sheet(isPresented: $showsSettings) { SettingsView() }
        .fileImporter(isPresented: $importsAudio, allowedContentTypes: [.audio], allowsMultipleSelection: true) { result in
            if case .success(let urls) = result { Task { await model.importAudio(urls, into: nil) } }
        }
        .alert("New Song", isPresented: $namesSong) {
            TextField("Working title", text: $newTitle)
            Button("Cancel", role: .cancel) { newTitle = "" }
            Button("Create") {
                router.path.append(.song(model.addSong(titled: newTitle)))
                newTitle = ""
            }
        }
    }
}

struct SongRow: View {
    let song: Song
    @Environment(AppModel.self) private var model
    @State private var confirmsDelete = false

    var body: some View {
        let count = model.takes(in: song.id).count
        NavigationLink(value: Route.song(song.id)) {
            VStack(alignment: .leading, spacing: 3) {
                Text(song.title).font(.system(.headline, design: .serif))
                Text(["\(count) take\(count == 1 ? "" : "s")", song.key?.name, song.bpm.map { bpmText($0) + " BPM" }]
                    .compactMap { $0 }.joined(separator: "  ·  "))
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            .padding(.vertical, 2)
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button("Delete", systemImage: "trash") { confirmsDelete = true }.tint(.red)
        }
        .confirmationDialog("Delete “\(song.title)”?", isPresented: $confirmsDelete, titleVisibility: .visible) {
            if count > 0 {
                Button("Delete Song, Keep Takes in Ideas") { model.deleteSong(song.id, keepingTakes: true) }
                Button("Delete Song and Its Takes", role: .destructive) { model.deleteSong(song.id, keepingTakes: false) }
            } else {
                Button("Delete Song", role: .destructive) { model.deleteSong(song.id, keepingTakes: true) }
            }
        } message: {
            Text("The lyrics will be deleted either way.")
        }
    }
}

struct TakeRow: View {
    let take: Take
    @Environment(AppModel.self) private var model
    @State private var confirmsDelete = false

    var body: some View {
        NavigationLink(value: Route.take(take.id)) {
            VStack(alignment: .leading, spacing: 5) {
                HStack(spacing: 6) {
                    Text(take.title).font(.headline)
                    if take.isFavorite {
                        Image(systemName: "star.fill").font(.caption).foregroundStyle(Color.yellow).accessibilityLabel("Favourite")
                    }
                    Spacer()
                    Text(Clock.text(take.duration)).font(.subheadline.monospacedDigit()).foregroundStyle(.secondary)
                }
                Text(details).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                if !take.spans.isEmpty { FormStrip(take: take) }
            }
            .padding(.vertical, 2)
        }
        .swipeActions(edge: .leading) {
            Button("Favourite", systemImage: take.isFavorite ? "star.slash" : "star") {
                model.updateTake(take.id) { $0.isFavorite.toggle() }
            }
            .tint(.yellow)
        }
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            // Not a destructive role: that would animate the row away before the question is answered.
            Button("Delete", systemImage: "trash") { confirmsDelete = true }.tint(.red)
        }
        .confirmationDialog("Delete “\(take.title)”?", isPresented: $confirmsDelete, titleVisibility: .visible) {
            Button("Delete Recording", role: .destructive) { model.deleteTake(take.id) }
        } message: {
            Text("This can't be undone.")
        }
    }

    private var details: String {
        var parts = [take.createdAt.formatted(.relative(presentation: .named))]
        if model.analysing.contains(take.id) {
            parts.append("Listening…")
        } else {
            if let key = take.key { parts.append(key.name) }
            if let bpm = take.bpm { parts.append(bpmText(bpm) + " BPM") }
        }
        if take.tracks.count > 1 { parts.append("\(take.tracks.count) layers") }
        return parts.joined(separator: "  ·  ")
    }
}

/// A take's sections as a thin band of colour.
struct FormStrip: View {
    let take: Take

    var body: some View {
        Canvas { context, size in
            let scale = Double(size.width) / max(take.duration, 0.01)
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(.secondary.opacity(0.2)))
            for span in take.spans {
                let start = span.range.lowerBound * scale, end = span.range.upperBound * scale
                let rect = CGRect(x: CGFloat(start), y: 0, width: CGFloat(max(2, end - start - 1)), height: size.height)
                context.fill(Path(rect), with: .color(span.mark.kind.color))
            }
        }
        .frame(height: 5)
        .clipShape(Capsule())
        .accessibilityLabel(take.spans.map(\.mark.kind.label).joined(separator: ", "))
    }
}
