import AVFoundation
import Observation
import RiffCore

/// Plays one take, with looping, slow-down and pitch shift.
@MainActor @Observable
final class TakePlayer {
    private(set) var isPlaying = false
    private(set) var position = 0.0
    private(set) var duration = 0.0
    private(set) var errorMessage: String?
    private(set) var loop: Range<Double>?

    var rate = 1.0 { didSet { timePitch.rate = Float(rate) } }
    var semitones = 0 { didSet { timePitch.pitch = Float(semitones * 100) } }

    @ObservationIgnored private var ownsSession = false
    @ObservationIgnored private var mixer: TakeMixer?
    @ObservationIgnored private var engine: AVAudioEngine?
    @ObservationIgnored private var node: AVAudioPlayerNode?
    @ObservationIgnored private let timePitch = AVAudioUnitTimePitch()
    @ObservationIgnored private var feeder: ChunkFeeder?
    @ObservationIgnored private var cursor = PlaybackCursor(start: 0, length: 0)
    @ObservationIgnored private var timer: Timer?
    @ObservationIgnored private var observers: [NSObjectProtocol] = []

    func load(_ take: Take, folder: URL) {
        stopEngine()
        do {
            let mixer = try TakeMixer(take: take, folder: folder)
            self.mixer = mixer
            duration = Double(mixer.length) / mixer.format.sampleRate
            position = min(position, duration)
            errorMessage = nil
        } catch {
            mixer = nil
            duration = 0
            errorMessage = "This take's audio can't be opened. It may have been moved or deleted in the Files app."
        }
    }

    func updateGains(from take: Take) { mixer?.setGains(from: take) }

    func toggle() { isPlaying ? pause() : play() }

    func play() {
        guard let mixer, mixer.length > 0 else { return }
        stopEngine()
        if loop == nil, position >= duration - 0.05 { position = 0 }
        do {
            try AudioSession.prepareForPlayback()
            ownsSession = true
            let engine = AVAudioEngine(), node = AVAudioPlayerNode()
            engine.attach(node)
            engine.attach(timePitch)
            engine.connect(node, to: timePitch, format: mixer.format)
            engine.connect(timePitch, to: engine.mainMixerNode, format: mixer.format)

            let sampleRate = mixer.format.sampleRate
            let loopFrames = loop.map { Int($0.lowerBound * sampleRate)..<Int($0.upperBound * sampleRate) }
            cursor = PlaybackCursor(start: Int(position * sampleRate), length: mixer.length, loop: loopFrames)
            let feeder = ChunkFeeder(mixer: mixer, node: node, cursor: cursor)
            feeder.prime()
            try engine.start()
            node.play()

            self.engine = engine
            self.node = node
            self.feeder = feeder
            isPlaying = true
            startWatching(engine)
        } catch {
            errorMessage = "Playback couldn't start: \(error.localizedDescription)"
            stopEngine()
        }
    }

    func pause() {
        updatePosition()
        stopEngine()
    }

    /// Stops and leaves the audio session for the recorder to take over.
    func handOver() {
        pause()
        ownsSession = false
    }

    /// Stops and lets other apps' audio resume.
    func close() {
        pause()
        if ownsSession { AudioSession.finish() }
        ownsSession = false
    }

    func seek(to time: Double) {
        let wasPlaying = isPlaying
        stopEngine()
        position = min(max(0, time), duration)
        if wasPlaying { play() }
    }

    func setLoop(_ range: Range<Double>?) {
        let wasPlaying = isPlaying
        if wasPlaying { pause() }
        // Shorter than this is a slip of the finger, and sounds like a buzz.
        loop = range.flatMap { $0.upperBound - $0.lowerBound >= 0.2 ? $0 : nil }
        if let loop, !loop.contains(position) { position = loop.lowerBound }
        if wasPlaying { play() }
    }

    private func startWatching(_ engine: AVAudioEngine) {
        let timer = Timer(timeInterval: 1 / 30, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        RunLoop.main.add(timer, forMode: .common)
        self.timer = timer

        let center = NotificationCenter.default
        observers = [
            center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
                let began = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt == AVAudioSession.InterruptionType.began.rawValue
                if began { MainActor.assumeIsolated { self?.pause() } }
            },
            // Headphones pulled out, or a new output chosen.
            center.addObserver(forName: .AVAudioEngineConfigurationChange, object: engine, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let self, self.engine?.isRunning == false else { return }
                    self.pause()
                }
            },
        ]
    }

    private func tick() {
        updatePosition()
        if loop == nil, position >= duration {
            stopEngine()
            position = 0
        }
    }

    private func updatePosition() {
        guard isPlaying, let node, let mixer, let rendered = node.lastRenderTime,
              let time = node.playerTime(forNodeTime: rendered), time.sampleTime >= 0 else { return }
        let elapsed = Double(time.sampleTime) / time.sampleRate * mixer.format.sampleRate
        position = Double(cursor.position(after: Int(elapsed))) / mixer.format.sampleRate
    }

    private func stopEngine() {
        timer?.invalidate()
        timer = nil
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        feeder?.stop()
        node?.stop()
        engine?.stop()
        engine?.detach(timePitch)
        feeder = nil
        node = nil
        engine = nil
        isPlaying = false
    }
}
