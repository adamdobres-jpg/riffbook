import Foundation

public struct Song: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var title: String
    public var createdAt: Date
    public var updatedAt: Date
    public var lyrics = ""
    public var key: MusicalKey?
    public var bpm: Double?
    public var beatsPerBar = 4
    public var capo = 0

    public init(title: String, date: Date = Date()) {
        self.title = title
        createdAt = date
        updatedAt = date
    }

    /// The key the written chord shapes are in once the capo is on.
    public var shapeKey: MusicalKey? { key?.transposed(by: -capo) }

    public mutating func transpose(by semitones: Int) {
        let newKey = key?.transposed(by: semitones)
        let flats = newKey?.transposed(by: -capo).prefersFlats ?? (semitones < 0)
        lyrics = LyricSheet.transpose(lyrics, by: semitones, flats: flats)
        key = newKey
    }
}

public enum SectionKind: String, Codable, CaseIterable, Sendable {
    case intro, verse, preChorus, chorus, bridge, solo, outro, spark

    public var label: String {
        switch self {
        case .preChorus: return "Pre"
        case .spark: return "Keeper"
        default: return rawValue.capitalized
        }
    }
}

public struct SectionMark: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var kind: SectionKind
    public var time: Double

    public init(kind: SectionKind, time: Double) {
        self.kind = kind
        self.time = time
    }
}

public struct Track: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var name: String
    public var fileName: String
    /// Seconds from the start of the take. Negative trims the front of the file.
    public var offset: Double
    public var duration: Double
    public var volume: Double = 1
    public var isMuted = false

    public init(name: String, fileName: String, offset: Double = 0, duration: Double) {
        self.name = name
        self.fileName = fileName
        self.offset = offset
        self.duration = duration
    }
}

public struct Take: Codable, Identifiable, Hashable, Sendable {
    public var id = UUID()
    public var title: String
    public var createdAt: Date
    public var songID: UUID?
    /// The original recording first, then any layers.
    public var tracks: [Track]
    public var sampleRate: Double
    public var bpm: Double?
    public var beatsPerBar = 4
    /// True when the take starts on a downbeat of its own tempo.
    public var recordedToClick = false
    public var key: MusicalKey?
    public var marks: [SectionMark] = []
    public var isFavorite = false
    public var notes = ""

    public init(title: String, createdAt: Date = Date(), songID: UUID? = nil, track: Track, sampleRate: Double) {
        self.title = title
        self.createdAt = createdAt
        self.songID = songID
        tracks = [track]
        self.sampleRate = sampleRate
    }

    public var duration: Double { tracks.map { $0.offset + $0.duration }.max().map { max(0, $0) } ?? 0 }

    public struct Span: Hashable, Identifiable, Sendable {
        public var mark: SectionMark
        public var range: Range<Double>
        public var id: UUID { mark.id }
    }

    /// Each section lasts until the next mark, or the end of the take.
    public var spans: [Span] {
        let sorted = marks.sorted { $0.time < $1.time }
        return sorted.enumerated().compactMap { index, mark in
            let start = min(max(0, mark.time), duration)
            let end = index + 1 < sorted.count ? min(sorted[index + 1].time, duration) : duration
            return end > start ? Span(mark: mark, range: start..<end) : nil
        }
    }
}

/// Fields added to these types later must be optional, or older libraries will stop decoding.
public struct Library: Codable, Equatable, Sendable {
    public var songs: [Song] = []
    public var takes: [Take] = []
    public init() {}

    /// "Take 3" in a song, "Idea 12" outside one. Never reuses a number still in use.
    public func nextTitle(for songID: UUID?) -> String {
        let prefix = songID == nil ? "Idea" : "Take"
        let used = takes.filter { $0.songID == songID }.compactMap { take -> Int? in
            guard take.title.hasPrefix(prefix + " ") else { return nil }
            return Int(take.title.dropFirst(prefix.count + 1))
        }
        return "\(prefix) \((used.max() ?? 0) + 1)"
    }

    public var fileNames: Set<String> { Set(takes.flatMap { $0.tracks.map(\.fileName) }) }

    /// Newest activity first, counting new takes as activity.
    public var songsByActivity: [Song] {
        var latest: [UUID: Date] = [:]
        for take in takes { if let id = take.songID { latest[id] = max(latest[id] ?? take.createdAt, take.createdAt) } }
        return songs.sorted { max($0.updatedAt, latest[$0.id] ?? $0.updatedAt) > max($1.updatedAt, latest[$1.id] ?? $1.updatedAt) }
    }
}

/// Reads and writes the library index and finds audio it does not know about.
public struct LibraryStore: Sendable {
    public let indexURL: URL
    public let audioFolder: URL
    public static let audioExtensions: Set<String> = ["caf", "wav", "m4a", "aif", "aiff", "mp3"]

    public init(indexURL: URL, audioFolder: URL) throws {
        self.indexURL = indexURL
        self.audioFolder = audioFolder
        let files = FileManager.default
        try files.createDirectory(at: indexURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        try files.createDirectory(at: audioFolder, withIntermediateDirectories: true)
    }

    /// An unreadable index is set aside, never overwritten. Its recordings then turn up as strays.
    public func load() throws -> Library {
        guard FileManager.default.fileExists(atPath: indexURL.path) else { return Library() }
        // Failing to read is not the same as being damaged, so that error goes to the caller.
        let data = try Data(contentsOf: indexURL)
        do {
            return try JSONDecoder().decode(Library.self, from: data)
        } catch {
            let aside = indexURL.deletingLastPathComponent()
                .appendingPathComponent("library-unreadable-\(Int(Date().timeIntervalSince1970))-\(UUID().uuidString.prefix(4)).json")
            try FileManager.default.moveItem(at: indexURL, to: aside)
            return Library()
        }
    }

    public func save(_ library: Library) throws {
        try JSONEncoder().encode(library).write(to: indexURL, options: .atomic)
    }

    /// Audio files no take refers to: recordings cut off by a crash, or files dropped in by the user.
    public func strays(in library: Library) throws -> [URL] {
        let known = library.fileNames
        return try FileManager.default.contentsOfDirectory(at: audioFolder, includingPropertiesForKeys: nil)
            .filter { Self.audioExtensions.contains($0.pathExtension.lowercased()) && !known.contains($0.lastPathComponent) }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// A readable file name that is not taken, such as "2026-12-30 at 14.05.09.caf".
    public func freeURL(for date: Date, extension ext: String, timeZone: TimeZone = .current) -> URL {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = timeZone
        formatter.dateFormat = "yyyy-MM-dd 'at' HH.mm.ss"
        return freeURL(named: formatter.string(from: date), extension: ext)
    }

    public func freeURL(named name: String, extension ext: String) -> URL {
        var url = audioFolder.appendingPathComponent("\(name).\(ext)")
        var number = 2
        while FileManager.default.fileExists(atPath: url.path) {
            url = audioFolder.appendingPathComponent("\(name) \(number).\(ext)")
            number += 1
        }
        return url
    }
}
