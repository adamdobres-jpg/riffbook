import Foundation

public enum PitchClass {
    static let sharps = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
    static let flats = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"]

    public static func wrap(_ value: Int) -> Int { ((value % 12) + 12) % 12 }

    public static func name(_ pitchClass: Int, flats useFlats: Bool = false) -> String {
        (useFlats ? flats : sharps)[wrap(pitchClass)]
    }

    /// Reads a note name from the front of `text`, returning what is left over.
    static func read(_ text: Substring) -> (pitchClass: Int, rest: Substring)? {
        guard let letter = text.first,
              let base = ["C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11][letter]
        else { return nil }
        let rest = text.dropFirst()
        switch rest.first {
        case "#", "♯": return (wrap(base + 1), rest.dropFirst())
        case "b", "♭": return (wrap(base - 1), rest.dropFirst())
        default: return (base, rest)
        }
    }
}

public struct MusicalKey: Codable, Hashable, Sendable {
    public var tonic: Int
    public var isMinor: Bool

    public init(tonic: Int, isMinor: Bool) {
        self.tonic = PitchClass.wrap(tonic)
        self.isMinor = isMinor
    }

    /// Whether this key is conventionally written with flats.
    public var prefersFlats: Bool {
        let relativeMajor = isMinor ? PitchClass.wrap(tonic + 3) : tonic
        return [5, 10, 3, 8, 1].contains(relativeMajor)
    }

    public var name: String {
        PitchClass.name(tonic, flats: prefersFlats) + (isMinor ? "m" : "")
    }

    public func transposed(by semitones: Int) -> MusicalKey {
        MusicalKey(tonic: tonic + semitones, isMinor: isMinor)
    }

    /// The chords most likely to be wanted in this key, home chord first.
    public var commonChords: [String] {
        let shape: [(Int, String)] = isMinor
            ? [(0, "m"), (3, ""), (5, "m"), (7, "m"), (7, ""), (8, ""), (10, "")]
            : [(0, ""), (2, "m"), (4, "m"), (5, ""), (7, ""), (9, "m"), (10, "")]
        return shape.map { step, quality in
            // The borrowed chord on the flat seventh is a flat even in C: Bb, not A#.
            PitchClass.name(tonic + step, flats: prefersFlats || (!isMinor && step == 10)) + quality
        }
    }

    public static let all: [MusicalKey] = [false, true].flatMap { minor in
        (0..<12).map { MusicalKey(tonic: $0, isMinor: minor) }
    }
}

public struct Chord: Hashable, Sendable {
    public var root: Int
    public var quality: String
    public var bass: Int?

    private static let qualityTokens = [
        "maj", "min", "dim", "aug", "sus", "add", "alt", "m", "M", "+", "-", "°", "ø", "Δ",
        "(", ")", ",", "/9", "#", "b", "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
    ]

    /// Returns nil for anything that is not a chord, so "[Bridge]" can be told from "[B]".
    public init?(_ text: String) {
        guard let (root, afterRoot) = PitchClass.read(Substring(text)) else { return nil }
        var quality = afterRoot
        var bass: Int?
        if let slash = afterRoot.lastIndex(of: "/"),
           let (note, rest) = PitchClass.read(afterRoot[afterRoot.index(after: slash)...]), rest.isEmpty {
            bass = note
            quality = afterRoot[..<slash]
        }
        var remaining = quality
        while !remaining.isEmpty {
            guard let token = Self.qualityTokens.first(where: { remaining.hasPrefix($0) }) else { return nil }
            remaining = remaining.dropFirst(token.count)
        }
        self.root = root
        self.quality = String(quality)
        self.bass = bass
    }

    public func transposed(by semitones: Int) -> Chord {
        var copy = self
        copy.root = PitchClass.wrap(root + semitones)
        copy.bass = bass.map { PitchClass.wrap($0 + semitones) }
        return copy
    }

    public func name(flats: Bool) -> String {
        PitchClass.name(root, flats: flats) + quality + (bass.map { "/" + PitchClass.name($0, flats: flats) } ?? "")
    }
}
