import AVFoundation
import Observation
import RiffCore

/// Runs one recording: count-in, click, backing take and capture.
@MainActor @Observable
final class Recorder {
    struct Click: Equatable {
        var bpm: Double
        var beatsPerBar: Int
        var countInBars: Int
        /// Keep clicking through the take, if headphones stop it leaking into the microphone.
        var continues: Bool
    }

    struct Result {
        var fileName: String
        var seconds: Double
        var sampleRate: Double
        /// Where a layer sits against its backing take.
        var offset: Double
        var startedAt: Date
    }

    enum Phase: Equatable {
        case preparing, countIn, recording, finished, denied
        case failed(String)
    }

    private(set) var phase = Phase.preparing
    private(set) var elapsed = 0.0
    private(set) var level: Float = 0
    private(set) var peaks: [Float] = []
    private(set) var isClickAudible = false
    /// Host-clock time of the first beat of the take.
    private(set) var downbeat = 0.0

    /// Called when the take has to end by itself: a phone call, unplugged gear, a full disk.
    @ObservationIgnored var onForcedStop: ((String) -> Void)?

    @ObservationIgnored private var engine: AVAudioEngine?
    @ObservationIgnored private var input: AudioInput?
    @ObservationIgnored private var writer: CaptureWriter?
    @ObservationIgnored private var feeder: ChunkFeeder?
    @ObservationIgnored private var nodes: [AVAudioPlayerNode] = []
    @ObservationIgnored private var url: URL?
    @ObservationIgnored private var sampleRate = 0.0
    @ObservationIgnored private var startedAt = Date()
    @ObservationIgnored private var timer: Timer?
    @ObservationIgnored private var observers: [NSObjectProtocol] = []

    func start(store: LibraryStore, click: Click?, backing: Take?, rawInput: Bool) async {
        guard phase == .preparing, engine == nil else { return }
        guard await AVAudioApplication.requestRecordPermission() else {
            phase = .denied
            return
        }
        // The screen may have been closed while the permission question was up.
        guard !Task.isCancelled else { return }
        do {
            try begin(store: store, click: click, backing: backing, rawInput: rawInput)
        } catch {
            tearDown()
            if let url { try? FileManager.default.removeItem(at: url) }
            phase = .failed(error.localizedDescription)
        }
    }

    private func begin(store: LibraryStore, click: Click?, backing: Take?, rawInput: Bool) throws {
        try AudioSession.prepareForRecording(rawInput: rawInput)
        let engine = AVAudioEngine()
        self.engine = engine
        let input = try AudioInput.attach(to: engine, for: backing == nil ? .take : .layer)
        let format = input.format
        sampleRate = format.sampleRate

        startedAt = Date()
        let url = store.freeURL(for: startedAt, extension: "caf")
        self.url = url
        // Nothing is kept until the real start time is known, below.
        let writer = try CaptureWriter(url: url, format: format, startTime: .infinity)
        self.writer = writer
        writer.install(on: input.node, format: format)
        self.input = input

        var clickNode: AVAudioPlayerNode?
        if let click, let clickFormat = AVAudioFormat(standardFormatWithSampleRate: format.sampleRate, channels: 1),
           let bar = Self.buffer(Meter.clickBar(bpm: click.bpm, beatsPerBar: click.beatsPerBar, sampleRate: format.sampleRate), clickFormat) {
            let node = AVAudioPlayerNode()
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: clickFormat)
            for _ in 0..<click.countInBars { node.scheduleBuffer(bar, completionHandler: nil) }
            isClickAudible = click.continues && AudioSession.outputIsPrivate
            if isClickAudible { node.scheduleBuffer(bar, at: nil, options: .loops, completionHandler: nil) }
            clickNode = node
            nodes.append(node)
        }

        var backingNode: AVAudioPlayerNode?
        if let backing {
            let mixer = try TakeMixer(take: backing, folder: store.audioFolder)
            let node = AVAudioPlayerNode()
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: mixer.format)
            let feeder = ChunkFeeder(mixer: mixer, node: node, cursor: PlaybackCursor(start: 0, length: mixer.length))
            feeder.prime()
            self.feeder = feeder
            backingNode = node
            nodes.append(node)
        }

        engine.prepare()
        try engine.start()
        input.start()
        observe(engine)

        if click == nil, backing == nil {
            downbeat = AudioSession.now
            writer.setStartTime(downbeat)
        } else {
            // A layer with no count-in still gets a moment to breathe in.
            let first = AudioSession.now + (click == nil ? 1.5 : 0.3)
            let countIn = click.map { Double($0.countInBars) * Meter.barLength(bpm: $0.bpm, beatsPerBar: $0.beatsPerBar) } ?? 0
            downbeat = first + countIn
            clickNode?.play(at: AVAudioTime(hostTime: AVAudioTime.hostTime(forSeconds: first)))
            backingNode?.play(at: AVAudioTime(hostTime: AVAudioTime.hostTime(forSeconds: downbeat)))
            // The player hears the downbeat late and the microphone reports it later still.
            writer.setStartTime(downbeat + AudioSession.roundTripLatency)
        }

        phase = downbeat > AudioSession.now ? .countIn : .recording
        let timer = Timer(timeInterval: 1 / 20, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer
    }

    /// Ends the take. Returns nil, leaving no file behind, if nothing was captured.
    func stop() -> Result? {
        guard let writer, let url, phase == .recording || phase == .countIn else {
            tearDown()
            return nil
        }
        tearDown()
        let (seconds, lateness) = writer.finish()
        phase = .finished
        guard seconds > 0.1 else {
            try? FileManager.default.removeItem(at: url)
            return nil
        }
        return Result(fileName: url.lastPathComponent, seconds: seconds, sampleRate: sampleRate, offset: lateness, startedAt: startedAt)
    }

    private func tick() {
        guard let snapshot = writer?.current else { return }
        elapsed = snapshot.seconds
        level = snapshot.level
        peaks = snapshot.peaks
        if phase == .countIn, AudioSession.now >= downbeat { phase = .recording }
        if snapshot.error != nil { onForcedStop?("Recording stopped because the file couldn't be written. Your iPhone may be out of storage.") }
    }

    private func observe(_ engine: AVAudioEngine) {
        let center = NotificationCenter.default
        observers = [
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
                let began = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue
                if began { MainActor.assumeIsolated { self?.onForcedStop?("Another app needed the microphone, so the take was stopped and saved.") } }
            },
            center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self, self.engine?.isRunning == false else { return }
                    self.onForcedStop?("The microphone or headphones changed, so the take was stopped and saved.")
                }
            },
        ]
    }

    private func tearDown() {
        timer?.invalidate()
        timer = nil
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        feeder?.stop()
        nodes.forEach { $0.stop() }
        input?.node.removeTap(onBus: 0)
        input = nil
        engine?.stop()
        feeder = nil
        nodes = []
        engine = nil
        AudioSession.finish()
    }

    private static func buffer(_ samples: [Float], _ format: AVAudioFormat) -> AVAudioPCMBuffer? {
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)),
              let target = buffer.floatChannelData else { return nil }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        for (i, sample) in samples.enumerated() { target[0][i] = sample }
        return buffer
    }
}
