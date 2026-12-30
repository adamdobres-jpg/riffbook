import AVFoundation
import RiffCore

/// Receives microphone buffers off the main thread and writes them to disk as they arrive.
final class CaptureWriter: @unchecked Sendable {
    struct Snapshot {
        var seconds = 0.0
        var level: Float = 0
        var peaks: [Float] = []
        var error: Error?
    }

    private let lock = NSLock()
    private var file: AVAudioFile?
    private let sampleRate: Double
    private var startTime: Double
    private var frames = 0
    private var snapshot = Snapshot()
    private var peak: Float = 0
    private var peakFrames = 0
    /// How late the first sample was, if the microphone was slow to wake.
    private var lateness = 0.0

    /// Uncompressed CAF is readable even if the app is killed partway through a take.
    init(url: URL, format: AVAudioFormat, startTime: Double) throws {
        sampleRate = format.sampleRate
        self.startTime = startTime
        file = try AVAudioFile(forWriting: url, settings: [
            AVFormatIDKey: kAudioFormatLinearPCM,
            AVSampleRateKey: format.sampleRate,
            AVNumberOfChannelsKey: format.channelCount,
            AVLinearPCMBitDepthKey: 24,
            AVLinearPCMIsFloatKey: false,
            AVLinearPCMIsBigEndianKey: false,
        ], commonFormat: format.commonFormat, interleaved: format.isInterleaved)
    }

    /// Installed here, away from the main actor, because the tap runs on an audio thread.
    func install(on input: AVAudioNode, format: AVAudioFormat) {
        input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, time in
            self?.receive(buffer, at: time.isHostTimeValid ? AVAudioTime.seconds(forHostTime: time.hostTime) : AudioSession.now)
        }
    }

    func setStartTime(_ time: Double) { lock.withLock { startTime = time } }

    var current: Snapshot { lock.withLock { snapshot } }

    /// Closes the file. Returns what was captured and how late it began.
    func finish() -> (seconds: Double, lateness: Double) {
        lock.withLock {
            file = nil
            return (Double(frames) / sampleRate, lateness)
        }
    }

    private func receive(_ buffer: AVAudioPCMBuffer, at time: Double) {
        lock.withLock {
            guard let file, snapshot.error == nil, let samples = buffer.floatChannelData else { return }
            let count = Int(buffer.frameLength)
            let skip = Capture.framesToSkip(bufferTime: time, startTime: startTime, sampleRate: sampleRate, frameCount: count)
            guard skip < count else { return }
            if frames == 0 { lateness = max(0, time - startTime) }
            do {
                if skip == 0 {
                    try file.write(from: buffer)
                } else if let rest = buffer.dropping(skip) {
                    try file.write(from: rest)
                }
            } catch {
                snapshot.error = error
                return
            }
            frames += count - skip
            meter(samples[0], range: skip..<count)
            snapshot.seconds = Double(frames) / sampleRate
        }
    }

    /// One peak per twentieth of a second, for the live waveform.
    private func meter(_ samples: UnsafeMutablePointer<Float>, range: Range<Int>) {
        var loudest: Float = 0
        for i in range {
            let size = abs(samples[i])
            loudest = max(loudest, size)
            peak = max(peak, size)
            peakFrames += 1
            if peakFrames >= Int(sampleRate / 20) {
                snapshot.peaks.append(peak)
                peak = 0
                peakFrames = 0
            }
        }
        snapshot.level = loudest
    }
}

extension AVAudioPCMBuffer {
    func dropping(_ skip: Int) -> AVAudioPCMBuffer? {
        let count = Int(frameLength) - skip
        guard !format.isInterleaved, count > 0, let source = floatChannelData,
              let copy = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(count)),
              let target = copy.floatChannelData else { return nil }
        copy.frameLength = AVAudioFrameCount(count)
        for channel in 0..<Int(format.channelCount) {
            target[channel].update(from: source[channel] + skip, count: count)
        }
        return copy
    }
}
