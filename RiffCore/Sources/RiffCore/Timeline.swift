import Foundation

/// Hands out consecutive stretches of a take, wrapping round the loop if there is one.
public struct PlaybackCursor: Sendable {
    public let start: Int
    public let length: Int
    public let loop: Range<Int>?
    private var next: Int

    public init(start: Int, length: Int, loop: Range<Int>? = nil) {
        let loop = loop.map { $0.clamped(to: 0..<max(0, length)) }.flatMap { $0.isEmpty ? nil : $0 }
        self.loop = loop
        self.length = length
        // Starting past the loop's end would never reach it, so go to its top.
        if let loop, start >= loop.upperBound {
            self.start = loop.lowerBound
        } else {
            self.start = max(0, min(start, length))
        }
        next = self.start
    }

    /// The next `count` frames as one or more ranges. Empty at the end of the take.
    public mutating func advance(_ count: Int) -> [Range<Int>] {
        var ranges: [Range<Int>] = []
        var wanted = count
        while wanted > 0 {
            let end = loop?.upperBound ?? length
            if next >= end {
                guard let loop else { break }
                next = loop.lowerBound
            }
            let taken = min(wanted, end - next)
            ranges.append(next..<next + taken)
            next += taken
            wanted -= taken
        }
        return ranges
    }

    /// Where the playhead is once `elapsed` frames have been heard.
    public func position(after elapsed: Int) -> Int {
        let raw = start + max(0, elapsed)
        guard let loop else { return min(raw, length) }
        return raw < loop.upperBound ? raw : loop.lowerBound + (raw - loop.upperBound) % loop.count
    }
}

/// Where a track's file sits on the take's timeline. A negative offset trims its start.
public struct TrackPlacement: Hashable, Sendable {
    public var offset: Int
    public var length: Int

    public init(offset: Int, length: Int) {
        self.offset = offset
        self.length = length
    }

    public var end: Int { max(0, offset + length) }

    /// The part of the file that falls inside `range`, and where in the range it lands.
    public func overlap(with range: Range<Int>) -> (fileStart: Int, destination: Int, count: Int)? {
        let low = max(range.lowerBound, offset), high = min(range.upperBound, offset + length)
        guard low < high else { return nil }
        return (low - offset, low - range.lowerBound, high - low)
    }
}

public enum Capture {
    /// Frames to drop from a buffer captured at `bufferTime` so that recording begins at `startTime`.
    public static func framesToSkip(bufferTime: Double, startTime: Double, sampleRate: Double, frameCount: Int) -> Int {
        let early = ((startTime - bufferTime) * sampleRate).rounded()
        return Int(max(0, min(Double(frameCount), early)))
    }
}

public enum Meter {
    /// Seconds in one bar.
    public static func barLength(bpm: Double, beatsPerBar: Int) -> Double { 60 / bpm * Double(beatsPerBar) }

    /// Moves a time to the nearest bar line.
    public static func snapToBar(_ time: Double, bpm: Double, beatsPerBar: Int) -> Double {
        let bar = barLength(bpm: bpm, beatsPerBar: beatsPerBar)
        return max(0, (time / bar).rounded() * bar)
    }

    /// One bar of metronome, first beat accented.
    public static func clickBar(bpm: Double, beatsPerBar: Int, sampleRate: Double) -> [Float] {
        let beat = 60 / bpm * sampleRate
        var bar = [Float](repeating: 0, count: Int((beat * Double(beatsPerBar)).rounded()))
        let clickLength = Int(sampleRate * 0.03)
        for index in 0..<beatsPerBar {
            let start = Int((Double(index) * beat).rounded())
            let pitch = index == 0 ? 1_760.0 : 1_175.0
            let level = index == 0 ? 0.7 : 0.45
            for i in 0..<clickLength where start + i < bar.count {
                let t = Double(i) / sampleRate
                bar[start + i] = Float(level * exp(-t * 160) * sin(2 * .pi * pitch * t))
            }
        }
        return bar
    }
}

public struct TapTempo: Sendable {
    private var taps: [Double] = []
    public init() {}

    /// Returns a tempo once there are enough taps. A long pause starts a new count.
    public mutating func tap(at time: Double) -> Double? {
        if let last = taps.last, time - last > 2 { taps = [] }
        taps.append(time)
        if taps.count > 8 { taps.removeFirst() }
        guard taps.count >= 3 else { return nil }
        let beat = (taps.last! - taps[0]) / Double(taps.count - 1)
        guard beat > 0 else { return nil }
        return min(240, max(40, (60 / beat).rounded()))
    }
}

public enum Levels {
    /// Squeezes or stretches peaks to exactly `count` bars, keeping the loudest of each group.
    public static func resample(_ peaks: [Float], to count: Int) -> [Float] {
        guard !peaks.isEmpty, count > 0 else { return [] }
        return (0..<count).map { i in
            let low = i * peaks.count / count
            let high = max(low + 1, (i + 1) * peaks.count / count)
            return peaks[low..<min(high, peaks.count)].max() ?? 0
        }
    }

    /// Leaves normal levels untouched and rounds off only what would clip.
    public static func softLimit(_ x: Float) -> Float {
        let knee: Float = 0.85
        let size = abs(x)
        guard size > knee else { return x }
        let over = (size - knee) / (1 - knee)
        let limited = knee + (1 - knee) * (over / (1 + over))
        return x < 0 ? -limited : limited
    }
}
