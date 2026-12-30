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
    var showsPaywall = false
    /// What to record once the paywall has been dealt with.
    @ObservationIgnored private var waiting: RecordRequest?

    func record(songID: UUID? = nil, layerOn: UUID? = nil) {
        guard recording == nil else { return }
        let request = RecordRequest(songID: songID, layerOn: layerOn)
        if Membership.shared.isActive {
            recording = request
            return
        }
        Task {
            // Just after launch the subscription may not have been read yet.
            await Membership.shared.refresh()
            if Membership.shared.isActive {
                recording = request
            } else {
                waiting = request
                showsPaywall = true
            }
        }
    }

    /// Goes straight on to the recording someone was trying to make when they subscribed.
    func paywallClosed() {
        if Membership.shared.isActive { recording = waiting }
        waiting = nil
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
