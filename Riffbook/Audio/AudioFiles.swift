import AVFoundation
import RiffCore

/// File work that can take a while. Everything here is safe to run off the main thread.
enum AudioFiles {
    struct Info: Sendable {
        var seconds: Double
        var sampleRate: Double
    }

    static func info(_ url: URL) throws -> Info {
        let file = try AVAudioFile(forReading: url)
        guard file.length > 0 else { throw AudioError.nothingRecorded }
        return Info(seconds: Double(file.length) / file.processingFormat.sampleRate, sampleRate: file.processingFormat.sampleRate)
    }

    /// Loudest sample in each of `count` equal slices.
    static func peaks(_ url: URL, count: Int) throws -> [Float] {
        let file = try AVAudioFile(forReading: url)
        let slice = max(1, Int(file.length) / (count * 4))
        var peaks: [Float] = []
        try forEachBuffer(of: file) { samples in
            for start in stride(from: 0, to: samples.count, by: slice) {
                var loudest: Float = 0
                for i in start..<min(start + slice, samples.count) { loudest = max(loudest, abs(samples[i])) }
                peaks.append(loudest)
            }
        }
        return Levels.resample(peaks, to: count)
    }

    struct Analysis: Sendable {
        var key: MusicalKey?
        var bpm: Double?
    }

    /// Listens to at most the first 90 seconds, which is plenty and keeps it quick.
    static func analyse(_ url: URL, needsTempo: Bool) throws -> Analysis {
        let file = try AVAudioFile(forReading: url)
        let rate = file.processingFormat.sampleRate
        var samples: [Float] = []
        try forEachBuffer(of: file, limit: Int(rate * 90)) { samples.append(contentsOf: $0) }
        return Analysis(key: AudioAnalysis.detectKey(samples, sampleRate: rate),
                        bpm: needsTempo ? AudioAnalysis.detectTempo(samples, sampleRate: rate) : nil)
    }

    private static func forEachBuffer(of file: AVAudioFile, limit: Int = .max, _ body: (UnsafeBufferPointer<Float>) -> Void) throws {
        let capacity: AVAudioFrameCount = 65_536
        guard let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: capacity) else { throw AudioError.unsupportedFormat }
        let end = min(Int(file.length), limit)
        while Int(file.framePosition) < end {
            try file.read(into: buffer, frameCount: min(capacity, AVAudioFrameCount(end - Int(file.framePosition))))
            guard buffer.frameLength > 0, let samples = buffer.floatChannelData else { break }
            body(UnsafeBufferPointer(start: samples[0], count: Int(buffer.frameLength)))
        }
    }

    // MARK: Writing

    enum ExportFormat: Sendable {
        case m4a, wav

        var fileExtension: String { self == .m4a ? "m4a" : "wav" }

        func settings(sampleRate: Double, channels: AVAudioChannelCount) -> [String: Any] {
            var settings: [String: Any] = [AVSampleRateKey: sampleRate, AVNumberOfChannelsKey: channels]
            switch self {
            case .m4a:
                settings[AVFormatIDKey] = kAudioFormatMPEG4AAC
                settings[AVEncoderAudioQualityKey] = AVAudioQuality.max.rawValue
            case .wav:
                settings[AVFormatIDKey] = kAudioFormatLinearPCM
                settings[AVLinearPCMBitDepthKey] = 24
                settings[AVLinearPCMIsFloatKey] = false
                settings[AVLinearPCMIsBigEndianKey] = false
            }
            return settings
        }
    }

    /// Mixes every layer down to one file, ready to share.
    static func mixdown(_ take: Take, folder: URL, format: ExportFormat) throws -> URL {
        let mixer = try TakeMixer(take: take, folder: folder)
        let url = try temporaryURL(named: take.title, format.fileExtension)
        let file = try AVAudioFile(forWriting: url, settings: format.settings(sampleRate: take.sampleRate, channels: 2),
                                   commonFormat: .pcmFormatFloat32, interleaved: false)
        var cursor = PlaybackCursor(start: 0, length: mixer.length)
        while let buffer = try mixer.render(cursor.advance(48_000)) { try file.write(from: buffer) }
        return url
    }

    /// Re-encodes a recording as AAC, about a tenth of the size.
    static func compress(_ url: URL) throws -> URL {
        let source = try AVAudioFile(forReading: url)
        let format = source.processingFormat
        let target = try temporaryURL(named: url.deletingPathExtension().lastPathComponent, "m4a")
        let file = try AVAudioFile(forWriting: target,
                                   settings: ExportFormat.m4a.settings(sampleRate: format.sampleRate, channels: format.channelCount),
                                   commonFormat: format.commonFormat, interleaved: format.isInterleaved)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 65_536) else { throw AudioError.unsupportedFormat }
        while source.framePosition < source.length {
            try source.read(into: buffer)
            guard buffer.frameLength > 0 else { break }
            try file.write(from: buffer)
        }
        return target
    }

    /// Converts a layer recorded at another rate, say through a USB interface, to match its take.
    static func resample(_ url: URL, to sampleRate: Double) throws -> URL {
        let source = try AVAudioFile(forReading: url)
        let input = source.processingFormat
        guard let output = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: input.channelCount),
              let converter = AVAudioConverter(from: input, to: output),
              let inBuffer = AVAudioPCMBuffer(pcmFormat: input, frameCapacity: 32_768),
              let outBuffer = AVAudioPCMBuffer(pcmFormat: output, frameCapacity: 32_768) else { throw AudioError.unsupportedFormat }
        let target = try temporaryURL(named: url.deletingPathExtension().lastPathComponent, "caf")
        let file = try AVAudioFile(forWriting: target, settings: ExportFormat.wav.settings(sampleRate: sampleRate, channels: input.channelCount),
                                   commonFormat: .pcmFormatFloat32, interleaved: false)
        while true {
            var failure: NSError?
            let status = converter.convert(to: outBuffer, error: &failure) { _, state in
                guard source.framePosition < source.length, (try? source.read(into: inBuffer)) != nil, inBuffer.frameLength > 0 else {
                    state.pointee = .endOfStream
                    return nil
                }
                state.pointee = .haveData
                return inBuffer
            }
            if let failure { throw failure }
            if outBuffer.frameLength > 0 { try file.write(from: outBuffer) }
            if status == .endOfStream || status == .error || outBuffer.frameLength == 0 { break }
        }
        return target
    }

    /// Each export gets its own folder so the shared file can carry the take's plain name.
    private static func temporaryURL(named name: String, _ ext: String) throws -> URL {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let safe = name.components(separatedBy: CharacterSet(charactersIn: "/:\\")).joined(separator: "-")
        return folder.appendingPathComponent(safe.isEmpty ? "Take" : String(safe.prefix(80))).appendingPathExtension(ext)
    }
}
