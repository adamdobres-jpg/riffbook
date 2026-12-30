import Foundation

/// In-place radix-2 FFT. Small and portable, so analysis can be tested off-device.
struct FFT {
    let size: Int
    private let cosines: [Float]
    private let sines: [Float]
    let window: [Float]

    init(size: Int) {
        precondition(size > 1 && size & (size - 1) == 0)
        self.size = size
        cosines = (0..<size / 2).map { Float(cos(2 * Double.pi * Double($0) / Double(size))) }
        sines = (0..<size / 2).map { Float(-sin(2 * Double.pi * Double($0) / Double(size))) }
        window = (0..<size).map { Float(0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(size))) }
    }

    /// Hann-windowed magnitudes for bins 0..<size/2.
    func magnitudes(_ samples: [Float], at start: Int) -> [Float] {
        var re = [Float](repeating: 0, count: size)
        var im = [Float](repeating: 0, count: size)
        for i in 0..<min(size, samples.count - start) { re[i] = samples[start + i] * window[i] }

        var j = 0
        for i in 1..<size {
            var bit = size >> 1
            while j & bit != 0 { j ^= bit; bit >>= 1 }
            j ^= bit
            if i < j { re.swapAt(i, j) }
        }
        var length = 2
        while length <= size {
            let half = length / 2, stride = size / length
            var block = 0
            while block < size {
                for k in 0..<half {
                    let wr = cosines[k * stride], wi = sines[k * stride]
                    let a = block + k, b = a + half
                    let tr = re[b] * wr - im[b] * wi
                    let ti = re[b] * wi + im[b] * wr
                    re[b] = re[a] - tr; im[b] = im[a] - ti
                    re[a] += tr; im[a] += ti
                }
                block += length
            }
            length <<= 1
        }
        return (0..<size / 2).map { (re[$0] * re[$0] + im[$0] * im[$0]).squareRoot() }
    }
}

public enum AudioAnalysis {
    /// Averages neighbouring samples down to roughly `target` Hz.
    public static func decimate(_ samples: [Float], from rate: Double, target: Double) -> (samples: [Float], rate: Double) {
        let factor = max(1, Int(rate / target))
        guard factor > 1 else { return (samples, rate) }
        let output = (0..<samples.count / factor).map { i -> Float in
            var sum: Float = 0
            for j in 0..<factor { sum += samples[i * factor + j] }
            return sum / Float(factor)
        }
        return (output, rate / Double(factor))
    }

    // MARK: Key

    private static let majorProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
    private static let minorProfile = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

    /// Best-guess key, or nil when the audio is too short, quiet or atonal to say.
    public static func detectKey(_ input: [Float], sampleRate: Double) -> MusicalKey? {
        let (samples, rate) = decimate(input, from: sampleRate, target: 11_025)
        let fft = FFT(size: 4096)
        guard Double(samples.count) > rate * 2 else { return nil }

        let binWidth = rate / Double(fft.size)
        // Below ~100 Hz the bins are wider than a semitone and would smear the result.
        let bins: [(bin: Int, pitchClass: Int)] = (1..<fft.size / 2).compactMap { bin in
            let frequency = Double(bin) * binWidth
            guard frequency > 100, frequency < 2_000 else { return nil }
            return (bin, PitchClass.wrap(Int((69 + 12 * log2(frequency / 440)).rounded())))
        }

        var chroma = [Double](repeating: 0, count: 12)
        for start in stride(from: 0, through: samples.count - fft.size, by: fft.size / 2) {
            let magnitudes = fft.magnitudes(samples, at: start)
            guard (magnitudes.max() ?? 0) > 0.5 else { continue }
            var frame = [Double](repeating: 0, count: 12)
            for (bin, pitchClass) in bins where bin + 1 < magnitudes.count {
                // Only spectral peaks count, so noise between notes is ignored.
                guard magnitudes[bin] > magnitudes[bin - 1], magnitudes[bin] >= magnitudes[bin + 1] else { continue }
                var value = Double(magnitudes[bin])
                // A string's 3rd and 5th overtones sound a fifth and a third above it.
                // Left in, they make C major look like E minor.
                for overtone in [3, 5] {
                    let source = Int((Double(bin) / Double(overtone)).rounded())
                    if source > 6 { value -= Double(magnitudes[(source - 1)...(source + 1)].max()!) / Double(overtone) }
                }
                // The root lets quiet notes of a chord count beside loud ones.
                if value > 0 { frame[pitchClass] += value.squareRoot() }
            }
            let peak = frame.max() ?? 0
            guard peak > 0 else { continue }
            for i in 0..<12 { chroma[i] += frame[i] / peak }
        }
        guard chroma.contains(where: { $0 > 0 }) else { return nil }

        let best = MusicalKey.all
            .map { key -> (key: MusicalKey, score: Double) in
                let profile = key.isMinor ? minorProfile : majorProfile
                return (key, correlation((0..<12).map { chroma[PitchClass.wrap($0 + key.tonic)] }, profile))
            }
            .max { $0.score < $1.score }
        guard let best, best.score > 0.55 else { return nil }
        return best.key
    }

    private static func correlation(_ a: [Double], _ b: [Double]) -> Double {
        let meanA = a.reduce(0, +) / Double(a.count), meanB = b.reduce(0, +) / Double(b.count)
        var ab = 0.0, aa = 0.0, bb = 0.0
        for (x, y) in zip(a, b) {
            ab += (x - meanA) * (y - meanB)
            aa += (x - meanA) * (x - meanA)
            bb += (y - meanB) * (y - meanB)
        }
        return aa > 0 && bb > 0 ? ab / (aa * bb).squareRoot() : 0
    }

    // MARK: Tempo

    /// Best-guess tempo in BPM, or nil when there is no steady pulse.
    public static func detectTempo(_ input: [Float], sampleRate: Double) -> Double? {
        let (samples, rate) = decimate(input, from: sampleRate, target: 11_025)
        let fft = FFT(size: 512), hop = 128
        let frameRate = rate / Double(hop)
        guard Double(samples.count) > rate * 5 else { return nil }

        // Spectral flux: how much energy newly appears in each frame.
        var previous = [Float](repeating: 0, count: fft.size / 2)
        var flux: [Double] = []
        for start in stride(from: 0, through: samples.count - fft.size, by: hop) {
            let current = fft.magnitudes(samples, at: start).map { log1p(10 * $0) }
            var rise: Float = 0
            for i in 0..<current.count { rise += max(0, current[i] - previous[i]) }
            flux.append(Double(rise))
            previous = current
        }

        // Subtract the local average so only onsets stand out.
        let radius = Int(frameRate / 4)
        var sums = [0.0]
        for value in flux { sums.append(sums.last! + value) }
        let onsets = flux.indices.map { i -> Double in
            let low = max(0, i - radius), high = min(flux.count, i + radius + 1)
            return max(0, flux[i] - (sums[high] - sums[low]) / Double(high - low))
        }

        func similarity(_ lag: Int) -> Double {
            guard lag < onsets.count else { return 0 }
            var sum = 0.0
            for i in 0..<onsets.count - lag { sum += onsets[i] * onsets[i + lag] }
            return sum / Double(onsets.count - lag)
        }
        let energy = similarity(0)
        guard energy > 0 else { return nil }

        let lags = Int(frameRate * 60 / 200)...Int((frameRate * 60 / 55).rounded(.up))
        let scores = lags.map { lag -> Double in
            // Songs cluster around 110 BPM; lean that way to settle half/double-time ties.
            let octaves = log2(60 * frameRate / Double(lag) / 110)
            return similarity(lag) * exp(-0.5 * octaves * octaves / 0.64)
        }
        guard let peak = scores.indices.max(by: { scores[$0] < scores[$1] }) else { return nil }
        let lag = lags.lowerBound + peak
        guard similarity(lag) / energy > 0.15 else { return nil }

        // Follow the pulse out to later multiples of the beat for a finer estimate.
        var period = Double(lag)
        for multiple in [1, 2, 4, 8, 16] {
            let centre = Int((period * Double(multiple)).rounded())
            guard centre + 3 < onsets.count / 2 else { break }
            let near = (centre - 2)...(centre + 2)
            let best = near.max { similarity($0) < similarity($1) }!
            let l = similarity(best - 1), m = similarity(best), r = similarity(best + 1)
            guard m > energy * 0.1 else { break }
            let bend = l - 2 * m + r
            let shift = bend < 0 ? max(-0.5, min(0.5, 0.5 * (l - r) / bend)) : 0
            period = (Double(best) + shift) / Double(multiple)
        }
        return (60 * frameRate / period * 10).rounded() / 10
    }
}

// MARK: - Tuner

public struct NoteReading: Equatable, Sendable {
    public var frequency: Double
    public var midi: Int
    /// Distance from the nearest note, -50...50.
    public var cents: Double

    public init(frequency: Double, a4: Double = 440) {
        self.frequency = frequency
        let exact = 69 + 12 * log2(frequency / a4)
        midi = Int(exact.rounded())
        cents = (exact - exact.rounded()) * 100
    }

    public var name: String { PitchClass.name(midi) }
    public var octave: Int { Int((Double(midi) / 12).rounded(.down)) - 1 }
    public var isInTune: Bool { abs(cents) < 4 }
}

/// YIN fundamental-frequency detection, for one note at a time.
public struct PitchDetector: Sendable {
    public var lowest: Double
    public var highest: Double

    /// The default range reaches from a 5-string bass's low B to well above a soprano's top C.
    public init(lowest: Double = 30, highest: Double = 1_400) {
        self.lowest = lowest
        self.highest = highest
    }

    public func samplesNeeded(sampleRate: Double) -> Int { Int(sampleRate / lowest * 2) + 2 }

    public func frequency(in samples: [Float], sampleRate: Double) -> Double? {
        let maxLag = Int(sampleRate / lowest), minLag = max(2, Int(sampleRate / highest))
        let width = samples.count - maxLag - 1
        guard width >= maxLag / 2 else { return nil }

        var power: Float = 0
        for sample in samples { power += sample * sample }
        guard power / Float(samples.count) > 1e-7 else { return nil }

        var difference = [Float](repeating: 0, count: maxLag + 1)
        samples.withUnsafeBufferPointer { x in
            difference.withUnsafeMutableBufferPointer { d in
                for lag in 1...maxLag {
                    var sum: Float = 0
                    for i in 0..<width {
                        let delta = x[i] - x[i + lag]
                        sum += delta * delta
                    }
                    d[lag] = sum
                }
            }
        }
        var running: Float = 0
        var normalised = [Float](repeating: 1, count: maxLag + 1)
        for lag in 1...maxLag {
            running += difference[lag]
            normalised[lag] = running > 0 ? difference[lag] * Float(lag) / running : 1
        }

        var lag = minLag
        while lag < maxLag, normalised[lag] > 0.15 { lag += 1 }
        guard lag < maxLag else { return nil }
        while lag + 1 < maxLag, normalised[lag + 1] < normalised[lag] { lag += 1 }

        let l = Double(difference[lag - 1]), m = Double(difference[lag]), r = Double(difference[lag + 1])
        let bend = l - 2 * m + r
        let shift = bend > 0 ? max(-0.5, min(0.5, 0.5 * (l - r) / bend)) : 0
        return sampleRate / (Double(lag) + shift)
    }
}
