import AVFoundation
import RiffCore

/// Keeps a player node a few short chunks ahead, looping seamlessly.
/// Short chunks mean volume changes are heard almost at once.
final class ChunkFeeder: @unchecked Sendable {
    private let mixer: TakeMixer
    private let node: AVAudioPlayerNode
    private let queue = DispatchQueue(label: "riffbook.feeder", qos: .userInitiated)
    private var cursor: PlaybackCursor
    private var isStopped = false

    init(mixer: TakeMixer, node: AVAudioPlayerNode, cursor: PlaybackCursor) {
        self.mixer = mixer
        self.node = node
        self.cursor = cursor
    }

    /// Queues the first chunks before returning, so the node can start on time.
    func prime() {
        queue.sync { for _ in 0..<6 { scheduleNext() } }
    }

    /// After this returns no more audio will be queued. Stop the node next.
    func stop() {
        queue.sync { isStopped = true }
    }

    private func scheduleNext() {
        guard !isStopped else { return }
        let ranges = cursor.advance(Int(mixer.format.sampleRate / 10))
        guard let buffer = try? mixer.render(ranges) else { return }
        node.scheduleBuffer(buffer, completionCallbackType: .dataConsumed) { [weak self] _ in
            guard let self else { return }
            self.queue.async { self.scheduleNext() }
        }
    }
}
