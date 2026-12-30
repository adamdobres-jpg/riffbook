import AVFoundation
import RiffCore

/// Reads a take's tracks straight from disk and sums them, so layers are always in step.
/// Everything is addressed in frames at the take's sample rate.
final class TakeMixer: @unchecked Sendable {
    let format: AVAudioFormat
    let length: Int

    private struct Source {
        let id: UUID
        let file: AVAudioFile
        let placement: TrackPlacement
    }

    private let sources: [Source]
    private let lock = NSLock()
    private var gains: [UUID: Float] = [:]

    init(take: Take, folder: URL) throws {
        guard let format = AVAudioFormat(standardFormatWithSampleRate: take.sampleRate, channels: 2) else {
            throw AudioError.unsupportedFormat
        }
        self.format = format
        sources = try take.tracks.map { track in
            let file = try AVAudioFile(forReading: folder.appendingPathComponent(track.fileName))
            let placement = TrackPlacement(offset: Int((track.offset * take.sampleRate).rounded()), length: Int(file.length))
            return Source(id: track.id, file: file, placement: placement)
        }
        length = sources.map(\.placement.end).max() ?? 0
        setGains(from: take)
    }

    func setGains(from take: Take) {
        lock.withLock {
            for track in take.tracks { gains[track.id] = track.isMuted ? 0 : Float(track.volume) }
        }
    }

    /// Call from one thread at a time; the files keep a read position.
    func render(_ ranges: [Range<Int>]) throws -> AVAudioPCMBuffer? {
        let total = ranges.reduce(0) { $0 + $1.count }
        guard total > 0, let output = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(total)),
              let out = output.floatChannelData else { return nil }
        output.frameLength = AVAudioFrameCount(total)
        for channel in 0..<2 { out[channel].update(repeating: 0, count: total) }

        let gains = lock.withLock { self.gains }
        var written = 0
        for range in ranges {
            for source in sources {
                let gain = gains[source.id] ?? 1
                guard gain > 0, let part = source.placement.overlap(with: range) else { continue }
                let input = source.file.processingFormat
                guard let buffer = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: AVAudioFrameCount(part.count)) else { continue }
                source.file.framePosition = AVAudioFramePosition(part.fileStart)
                try source.file.read(into: buffer, frameCount: AVAudioFrameCount(part.count))
                guard let samples = buffer.floatChannelData else { continue }
                for channel in 0..<2 {
                    let from = samples[min(channel, Int(input.channelCount) - 1)]
                    let to = out[channel] + written + part.destination
                    for i in 0..<Int(buffer.frameLength) { to[i] += from[i] * gain }
                }
            }
            written += range.count
        }
        if sources.count > 1 {
            for channel in 0..<2 { for i in 0..<total { out[channel][i] = Levels.softLimit(out[channel][i]) } }
        }
        return output
    }
}

enum AudioError: LocalizedError {
    case unsupportedFormat, noInput, nothingRecorded

    var errorDescription: String? {
        switch self {
        case .unsupportedFormat: return "That audio format isn't supported."
        case .noInput: return "No microphone is available."
        case .nothingRecorded: return "Nothing was recorded."
        }
    }
}
