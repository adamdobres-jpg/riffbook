import AVFoundation
import Observation
import RiffCore

@MainActor @Observable
final class Tuner {
    private(set) var frequency: Double?
    private(set) var problem: String?
    @ObservationIgnored private var engine: AVAudioEngine?
    @ObservationIgnored private var input: AudioInput?
    @ObservationIgnored private var listener: Listener?
    @ObservationIgnored private var lastHeard = Date.distantPast

    func start() async {
        guard engine == nil else { return }
        guard await AVAudioApplication.requestRecordPermission() else {
            problem = "Songreel needs the microphone to hear your instrument. Turn it on in Settings."
            return
        }
        guard !Task.isCancelled else { return }
        do {
            try AudioSession.prepareForRecording(rawInput: true)
            let engine = AVAudioEngine()
            let input = try AudioInput.attach(to: engine, for: .tuner)
            let listener = Listener(sampleRate: input.format.sampleRate) { [weak self] frequency in
                Task { @MainActor [weak self] in self?.heard(frequency) }
            }
            listener.install(on: input.node, format: input.format)
            engine.prepare()
            try engine.start()
            input.start()
            self.engine = engine
            self.input = input
            self.listener = listener
        } catch {
            problem = error.localizedDescription
        }
    }

    func stop() {
        guard let engine else { return }
        input?.node.removeTap(onBus: 0)
        input = nil
        engine.stop()
        self.engine = nil
        listener = nil
        frequency = nil
        AudioSession.finish()
    }

    private func heard(_ value: Double?) {
        guard let value else {
            // Hold the last note briefly so the needle doesn't flicker as a string decays.
            if Date().timeIntervalSince(lastHeard) > 1 { frequency = nil }
            return
        }
        lastHeard = Date()
        // Smooth small wobbles, jump straight to new notes.
        if let current = frequency, abs(value / current - 1) < 0.03 {
            frequency = current + (value - current) * 0.35
        } else {
            frequency = value
        }
    }

    /// Collects samples on the audio thread and analyses them on its own queue.
    private final class Listener: @unchecked Sendable {
        private let sampleRate: Double
        private let report: @Sendable (Double?) -> Void
        private let detector = PitchDetector()
        private let queue = DispatchQueue(label: "riffbook.tuner", qos: .userInitiated)
        private let lock = NSLock()
        private var recent: [Float] = []
        private var isBusy = false

        init(sampleRate: Double, report: @escaping @Sendable (Double?) -> Void) {
            self.sampleRate = sampleRate
            self.report = report
        }

        func install(on input: AVAudioNode, format: AVAudioFormat) {
            input.installTap(onBus: 0, bufferSize: 2048, format: format) { [weak self] buffer, _ in
                self?.receive(buffer)
            }
        }

        private func receive(_ buffer: AVAudioPCMBuffer) {
            guard let samples = buffer.floatChannelData else { return }
            let needed = detector.samplesNeeded(sampleRate: sampleRate)
            let window: [Float]? = lock.withLock {
                recent.append(contentsOf: UnsafeBufferPointer(start: samples[0], count: Int(buffer.frameLength)))
                if recent.count > needed { recent.removeFirst(recent.count - needed) }
                guard recent.count == needed, !isBusy else { return nil }
                isBusy = true
                return recent
            }
            guard let window else { return }
            queue.async { [self] in
                report(detector.frequency(in: window, sampleRate: sampleRate))
                lock.withLock { isBusy = false }
            }
        }
    }
}
