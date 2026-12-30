import AVFoundation

/// Where sound comes in: the microphone, or in debug builds a file played as if it were one.
/// The Simulator's microphone is silent, so tests and store footage use the file.
struct AudioInput {
    enum Purpose: String { case take, layer, tuner }

    let node: AVAudioNode
    let format: AVAudioFormat
    /// Call once the engine is running.
    let start: () -> Void

    static func attach(to engine: AVAudioEngine, for purpose: Purpose) throws -> AudioInput {
        #if DEBUG
        if UserDefaults.standard.bool(forKey: "demoInput") {
            let url = FileManager.default.temporaryDirectory.appending(path: "demo-\(purpose.rawValue).wav")
            let file = try AVAudioFile(forReading: url)
            let node = AVAudioPlayerNode()
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: file.processingFormat)
            node.volume = 0
            return AudioInput(node: node, format: file.processingFormat) {
                node.scheduleFile(file, at: nil)
                node.play()
            }
        }
        #endif
        let format = engine.inputNode.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw AudioError.noInput }
        return AudioInput(node: engine.inputNode, format: format) {}
    }
}
