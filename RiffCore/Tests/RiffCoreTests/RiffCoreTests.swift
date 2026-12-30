import XCTest
@testable import RiffCore

/// Plucked, harmonically rich tone, closer to a guitar than a sine is.
private func pluck(_ midi: Int, seconds: Double, rate: Double, decay: Double = 2) -> [Float] {
    let f = 440 * pow(2, Double(midi - 69) / 12)
    return (0..<Int(seconds * rate)).map { i in
        let t = Double(i) / rate
        var v = 0.0
        for h in 1...5 { v += sin(2 * .pi * f * Double(h) * t) / Double(h) }
        return Float(0.15 * v * exp(-t * decay))
    }
}

private func strum(_ notes: [Int], seconds: Double, rate: Double) -> [Float] {
    notes.map { pluck($0, seconds: seconds, rate: rate) }
        .reduce([Float](repeating: 0, count: Int(seconds * rate))) { zip($0, $1).map(+) }
}

final class MusicTests: XCTestCase {
    func testChordsAreToldFromWords() {
        for chord in ["A", "Am", "F#m7", "Bb", "C/E", "Gsus4", "Dmaj7", "E7#9", "C6/9", "Bm7b5", "Ab/Bb", "G+", "Cadd9", "D(add9)"] {
            XCTAssertNotNil(Chord(chord), chord)
        }
        for word in ["Bridge", "Chorus", "Verse", "Break", "Ad lib", "End", "Coda", "x2", "", "Dance", "am"] {
            XCTAssertNil(Chord(word), word)
        }
    }

    func testChordTransposition() {
        XCTAssertEqual(Chord("F#m7/C#")?.transposed(by: 1).name(flats: false), "Gm7/D")
        XCTAssertEqual(Chord("C")?.transposed(by: -2).name(flats: true), "Bb")
        XCTAssertEqual(Chord("C6/9")?.transposed(by: 2).name(flats: false), "D6/9")
    }

    func testKeySpelling() {
        XCTAssertEqual(MusicalKey(tonic: 10, isMinor: false).name, "Bb")
        XCTAssertEqual(MusicalKey(tonic: 6, isMinor: true).name, "F#m")
        XCTAssertEqual(MusicalKey(tonic: 7, isMinor: true).commonChords, ["Gm", "Bb", "Cm", "Dm", "D", "Eb", "F"])
        XCTAssertEqual(MusicalKey(tonic: 7, isMinor: false).commonChords.first, "G")
        XCTAssertEqual(MusicalKey(tonic: 0, isMinor: false).commonChords, ["C", "Dm", "Em", "F", "G", "Am", "Bb"])
    }

    func testLyricParsing() {
        let lines = LyricSheet.parse("[Chorus]\n[Am]Midnight on the [F]radio\n\n[C]\nOh [laughs] yeah")
        XCTAssertEqual(lines, [
            .heading("Chorus"),
            .lyric([.init(chord: "Am", text: "Midnight on the "), .init(chord: "F", text: "radio")]),
            .blank,
            .lyric([.init(chord: "C", text: "")]),
            .lyric([.init(chord: nil, text: "Oh [laughs] yeah")]),
        ])
    }

    func testTransposingLyricsKeepsWordsAndHeadings() {
        XCTAssertEqual(LyricSheet.transpose("[Bridge]\n[G]Go [D/F#]on [unclosed", by: 2, flats: false),
                       "[Bridge]\n[A]Go [E/G#]on [unclosed")
        XCTAssertEqual(LyricSheet.transpose("a [ b [C]c", by: 0, flats: false), "a [ b [C]c")
    }

    func testSongTransposeRoundTrips() {
        var song = Song(title: "x")
        song.key = MusicalKey(tonic: 7, isMinor: false)
        song.capo = 2
        song.lyrics = "[F]a [Bb/D]b"
        XCTAssertEqual(song.shapeKey?.name, "F")
        let before = song
        song.transpose(by: 3)
        song.transpose(by: -3)
        XCTAssertEqual(song, before)
    }
}

final class AnalysisTests: XCTestCase {
    func testTunerAccuracyAcrossInstruments() {
        let detector = PitchDetector()
        for rate in [44_100.0, 48_000.0] {
            // Bass B0 and E1, guitar strings, vocal range.
            for midi in [23, 28, 40, 45, 50, 55, 59, 64, 72, 84] {
                let samples = pluck(midi, seconds: Double(detector.samplesNeeded(sampleRate: rate)) / rate, rate: rate)
                guard let f = detector.frequency(in: samples, sampleRate: rate) else { XCTFail("nothing for \(midi)"); continue }
                let note = NoteReading(frequency: f)
                XCTAssertEqual(note.midi, midi)
                XCTAssertLessThan(abs(note.cents), 3, "midi \(midi) at \(rate)")
            }
        }
    }

    func testTunerSeesDetuningAndIgnoresNoise() {
        let flat = NoteReading(frequency: 440 * pow(2, -20.0 / 1200))
        XCTAssertEqual(flat.cents, -20, accuracy: 0.01)
        XCTAssertFalse(flat.isInTune)
        XCTAssertEqual(NoteReading(frequency: 432, a4: 432).name, "A")
        XCTAssertEqual(NoteReading(frequency: 440).octave, 4)
        var random = SystemRandomNumberGenerator()
        let noise = (0..<4096).map { _ in Float.random(in: -0.5...0.5, using: &random) }
        XCTAssertNil(PitchDetector().frequency(in: noise, sampleRate: 48_000))
        XCTAssertNil(PitchDetector().frequency(in: [Float](repeating: 0, count: 4096), sampleRate: 48_000))
    }

    func testKeyFromChordProgressions() {
        let rate = 22_050.0
        for tonic in 0..<12 {
            let root = 48 + tonic
            func major(_ n: Int) -> [Int] { [n, n + 4, n + 7, n + 12] }
            func minor(_ n: Int) -> [Int] { [n, n + 3, n + 7, n + 12] }
            let popMajor = [major(root), major(root + 7), minor(root + 9), major(root + 5), major(root)]
            let popMinor = [minor(root), major(root + 8), minor(root + 5), major(root + 7), minor(root)]
            for (progression, isMinor) in [(popMajor, false), (popMinor, true)] {
                let audio = progression.flatMap { strum($0, seconds: 1, rate: rate) }
                XCTAssertEqual(AudioAnalysis.detectKey(audio, sampleRate: rate), MusicalKey(tonic: tonic, isMinor: isMinor))
            }
        }
        XCTAssertNil(AudioAnalysis.detectKey([Float](repeating: 0, count: 100_000), sampleRate: rate))
    }

    func testTempoFromStrumming() {
        let rate = 44_100.0
        for bpm in [72.0, 90, 104.5, 120, 138] {
            let beat = 60 / bpm
            var audio = [Float](repeating: 0, count: Int(rate * 20))
            var time = 0.3, index = 0
            while time < 19 {
                let chord = [[48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48]][(index / 4) % 4]
                let hit = strum(chord, seconds: min(beat, 0.6), rate: rate)
                let start = Int(time * rate)
                for i in hit.indices where start + i < audio.count { audio[start + i] += hit[i] }
                time += beat
                index += 1
            }
            guard let found = AudioAnalysis.detectTempo(audio, sampleRate: rate) else { XCTFail("no tempo for \(bpm)"); continue }
            XCTAssertEqual(found, bpm, accuracy: 1)
        }
        XCTAssertNil(AudioAnalysis.detectTempo([Float](repeating: 0, count: 500_000), sampleRate: rate))
        // A held note has no pulse.
        let held = (0..<441_000).map { Float(0.3 * sin(2 * .pi * 220 * Double($0) / rate)) }
        XCTAssertNil(AudioAnalysis.detectTempo(held, sampleRate: rate))
    }
}

final class TimelineTests: XCTestCase {
    func testPlaysToTheEndThenStops() {
        var cursor = PlaybackCursor(start: 10, length: 25)
        XCTAssertEqual(cursor.advance(10), [10..<20])
        XCTAssertEqual(cursor.advance(10), [20..<25])
        XCTAssertEqual(cursor.advance(10), [])
        XCTAssertEqual(cursor.position(after: 100), 25)
    }

    func testLoopWrapsWithoutLosingFrames() {
        var cursor = PlaybackCursor(start: 0, length: 100, loop: 10..<13)
        let heard = (0..<5).flatMap { _ in cursor.advance(7) }.flatMap { Array($0) }
        XCTAssertEqual(heard.count, 35)
        // What was handed out must agree with where the playhead claims to be.
        for (elapsed, frame) in heard.enumerated() { XCTAssertEqual(cursor.position(after: elapsed), frame) }
    }

    func testOddLoopsAreSafe() {
        var late = PlaybackCursor(start: 50, length: 100, loop: 10..<20)
        XCTAssertEqual(late.advance(3), [10..<13])
        var outside = PlaybackCursor(start: 0, length: 5, loop: 50..<60)
        XCTAssertEqual(outside.advance(10), [0..<5])
        XCTAssertNil(outside.loop)
    }

    func testTrackPlacement() {
        let late = TrackPlacement(offset: 5, length: 10)
        XCTAssertNil(late.overlap(with: 0..<5))
        XCTAssertTrue(late.overlap(with: 0..<8)! == (0, 5, 3))
        XCTAssertTrue(late.overlap(with: 12..<30)! == (7, 0, 3))
        let trimmed = TrackPlacement(offset: -4, length: 10)
        XCTAssertTrue(trimmed.overlap(with: 0..<100)! == (4, 0, 6))
        XCTAssertEqual(trimmed.end, 6)
    }

    func testCaptureStartsOnTheDownbeat() {
        func skip(_ time: Double) -> Int { Capture.framesToSkip(bufferTime: time, startTime: 10, sampleRate: 1_000, frameCount: 100) }
        XCTAssertEqual(skip(9), 100)
        XCTAssertEqual(skip(9.95), 50)
        XCTAssertEqual(skip(10), 0)
        XCTAssertEqual(skip(11), 0)
        XCTAssertEqual(Capture.framesToSkip(bufferTime: 5, startTime: 0, sampleRate: 48_000, frameCount: 10), 0)
    }

    func testMetronomeAndTaps() {
        let bar = Meter.clickBar(bpm: 120, beatsPerBar: 3, sampleRate: 1_000)
        XCTAssertEqual(bar.count, 1_500)
        XCTAssertEqual(Meter.snapToBar(3.8, bpm: 120, beatsPerBar: 4), 4)
        var taps = TapTempo()
        XCTAssertNil(taps.tap(at: 0))
        XCTAssertNil(taps.tap(at: 0.5))
        XCTAssertEqual(taps.tap(at: 1), 120)
        XCTAssertNil(taps.tap(at: 9))
    }

    func testLevels() {
        XCTAssertEqual(Levels.resample([1, 5, 2, 3], to: 2), [5, 3])
        XCTAssertEqual(Levels.resample([1, 2], to: 4), [1, 1, 2, 2])
        XCTAssertEqual(Levels.resample([], to: 4), [])
        XCTAssertEqual(Levels.softLimit(0.5), 0.5)
        XCTAssertLessThan(Levels.softLimit(4), 1)
        XCTAssertGreaterThan(Levels.softLimit(-4), -1)
    }
}

final class LibraryTests: XCTestCase {
    private var root: URL!
    private var store: LibraryStore!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        store = try LibraryStore(indexURL: root.appendingPathComponent("s/library.json"), audioFolder: root.appendingPathComponent("a"))
    }

    override func tearDownWithError() throws { try FileManager.default.removeItem(at: root) }

    private func take(_ title: String, _ file: String, song: UUID? = nil) -> Take {
        Take(title: title, songID: song, track: Track(name: "Original", fileName: file, duration: 10), sampleRate: 48_000)
    }

    func testRoundTripAndStrays() throws {
        XCTAssertEqual(try store.load(), Library())
        var library = Library()
        library.songs = [Song(title: "Blue", date: Date(timeIntervalSince1970: 5))]
        var known = take("Idea 1", "known.caf")
        known.createdAt = Date(timeIntervalSince1970: 1)
        library.takes = [known]
        try store.save(library)
        XCTAssertEqual(try store.load(), library)
        for name in ["known.caf", "lost.caf", "readme.txt"] { try Data().write(to: store.audioFolder.appendingPathComponent(name)) }
        XCTAssertEqual(try store.strays(in: library).map(\.lastPathComponent), ["lost.caf"])
    }

    func testUnreadableIndexIsKept() throws {
        try Data("not json".utf8).write(to: store.indexURL)
        XCTAssertEqual(try store.load(), Library())
        let left = try FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent("s").path)
        XCTAssertEqual(left.count, 1)
        XCTAssertTrue(left[0].hasPrefix("library-unreadable-"))
    }

    func testFileNamesNeverCollide() throws {
        let date = Date(timeIntervalSince1970: 0), utc = TimeZone(identifier: "UTC")!
        let first = store.freeURL(for: date, extension: "caf", timeZone: utc)
        XCTAssertEqual(first.lastPathComponent, "1970-01-01 at 00.00.00.caf")
        try Data().write(to: first)
        XCTAssertEqual(store.freeURL(for: date, extension: "caf", timeZone: utc).lastPathComponent, "1970-01-01 at 00.00.00 2.caf")
    }

    func testTitlesAndActivity() {
        var library = Library()
        XCTAssertEqual(library.nextTitle(for: nil), "Idea 1")
        library.takes = [take("Idea 1", "a"), take("Idea 7", "b"), take("Humming", "c")]
        XCTAssertEqual(library.nextTitle(for: nil), "Idea 8")
        let old = Song(title: "old", date: Date(timeIntervalSince1970: 1)), new = Song(title: "new", date: Date(timeIntervalSince1970: 2))
        library.songs = [old, new]
        XCTAssertEqual(library.songsByActivity.map(\.title), ["new", "old"])
        library.takes.append(take("Take 1", "d", song: old.id))
        XCTAssertEqual(library.songsByActivity.map(\.title), ["old", "new"])
        XCTAssertEqual(library.nextTitle(for: old.id), "Take 2")
    }

    func testSpansAndDuration() {
        var take = take("x", "x")
        take.marks = [SectionMark(kind: .chorus, time: 6), SectionMark(kind: .verse, time: 2), SectionMark(kind: .outro, time: 40)]
        XCTAssertEqual(take.spans.map(\.range), [2..<6, 6..<10])
        take.tracks.append(Track(name: "Layer", fileName: "y", offset: 1, duration: 12))
        XCTAssertEqual(take.duration, 13)
    }
}
