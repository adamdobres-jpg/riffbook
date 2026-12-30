import AVFoundation

enum AudioSession {
    /// Bluetooth is output-only on purpose: headset microphones drop to phone-call quality.
    static func prepareForRecording(rawInput: Bool) throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord, mode: rawInput ? .measurement : .default,
                                options: [.defaultToSpeaker, .allowBluetoothA2DP])
        // Only a preference: a USB interface may insist on its own rate.
        try? session.setPreferredSampleRate(48_000)
        try session.setActive(true)
    }

    static func prepareForPlayback() throws {
        let session = AVAudioSession.sharedInstance()
        try session.setCategory(.playback, mode: .default, options: [])
        try session.setActive(true)
    }

    static func finish() {
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    /// False when sound would come out of the phone and leak into the microphone.
    static var outputIsPrivate: Bool {
        let open: Set<AVAudioSession.Port> = [.builtInSpeaker, .builtInReceiver, .airPlay, .HDMI]
        return !AVAudioSession.sharedInstance().currentRoute.outputs.contains { open.contains($0.portType) }
    }

    static var roundTripLatency: Double {
        let session = AVAudioSession.sharedInstance()
        return session.inputLatency + session.outputLatency
    }

    static var now: Double { AVAudioTime.seconds(forHostTime: mach_absolute_time()) }
}
