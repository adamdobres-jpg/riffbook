import AppIntents
import Observation
import SwiftUI

enum Route: Hashable {
    case song(UUID)
    case take(UUID)
}

/// What the recorder should do with what it captures.
struct RecordRequest: Identifiable, Hashable {
    let id = UUID()
    var songID: UUID?
    /// Set when adding a layer to an existing take.
    var layerOn: UUID?
}

@MainActor @Observable
final class Router {
    static let shared = Router()

    var path: [Route] = []
    var recording: RecordRequest?

    func record(songID: UUID? = nil, layerOn: UUID? = nil) {
        guard recording == nil else { return }
        recording = RecordRequest(songID: songID, layerOn: layerOn)
    }
}

/// Lets the Action button, Siri, Shortcuts and Spotlight start a recording.
struct RecordIdeaIntent: AppIntent {
    static let title: LocalizedStringResource = "Record an Idea"
    static let description = IntentDescription("Opens Riffbook and starts recording straight away.")
    static let openAppWhenRun = true

    @MainActor
    func perform() async throws -> some IntentResult {
        Router.shared.record()
        return .result()
    }
}

struct RiffbookShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: RecordIdeaIntent(),
                    phrases: ["Record an idea in \(.applicationName)", "Start \(.applicationName)"],
                    shortTitle: "Record Idea",
                    systemImageName: "waveform.badge.mic")
    }
}
