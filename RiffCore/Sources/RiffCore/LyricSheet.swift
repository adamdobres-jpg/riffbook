import Foundation

/// Lyrics with chords typed in square brackets: `[Am]Midnight on the [F]radio`.
/// A bracket alone on a line that is not a chord is a section heading: `[Chorus]`.
public enum LyricSheet {
    public struct Segment: Hashable, Sendable {
        public var chord: String?
        public var text: String
        public init(chord: String?, text: String) {
            self.chord = chord
            self.text = text
        }
    }

    public enum Line: Hashable, Sendable {
        case heading(String)
        case lyric([Segment])
        case blank
    }

    public static func parse(_ source: String) -> [Line] {
        source.split(separator: "\n", omittingEmptySubsequences: false).map { raw in
            let line = raw.trimmingCharacters(in: .whitespaces)
            if line.isEmpty { return .blank }
            if let heading = heading(in: line) { return .heading(heading) }
            return .lyric(segments(of: line))
        }
    }

    static func heading(in line: String) -> String? {
        guard line.hasPrefix("["), line.hasSuffix("]") else { return nil }
        let inner = String(line.dropFirst().dropLast())
        guard !inner.isEmpty, !inner.contains("["), !inner.contains("]"), Chord(inner) == nil else { return nil }
        return inner
    }

    static func segments(of line: String) -> [Segment] {
        var result: [Segment] = []
        var chord: String?
        var text = ""
        func flush() {
            if chord != nil || !text.isEmpty { result.append(Segment(chord: chord, text: text)) }
            chord = nil
            text = ""
        }
        var rest = Substring(line)
        while let character = rest.first {
            if character == "[", let close = rest.firstIndex(of: "]") {
                let inner = String(rest[rest.index(after: rest.startIndex)..<close])
                if Chord(inner) != nil {
                    flush()
                    chord = inner
                    rest = rest[rest.index(after: close)...]
                    continue
                }
            }
            text.append(character)
            rest = rest.dropFirst()
        }
        flush()
        return result
    }

    /// Rewrites every chord in place, leaving words, headings and spacing alone.
    public static func transpose(_ source: String, by semitones: Int, flats: Bool) -> String {
        var output = ""
        var rest = Substring(source)
        while let open = rest.firstIndex(of: "["), let close = rest[open...].firstIndex(of: "]") {
            let inner = String(rest[rest.index(after: open)..<close])
            if let chord = Chord(inner) {
                output += rest[..<open] + "[" + chord.transposed(by: semitones).name(flats: flats) + "]"
                rest = rest[rest.index(after: close)...]
            } else {
                output += rest[...open]
                rest = rest[rest.index(after: open)...]
            }
        }
        return output + rest
    }
}
