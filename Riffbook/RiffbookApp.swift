import SwiftUI

@main
struct RiffbookApp: App {
    @State private var model = AppModel.shared
    @State private var router = Router.shared
    @State private var membership = Membership.shared
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .environment(router)
                .environment(membership)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await membership.refresh() } } else { model.saveNow() }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var model
    @Environment(Router.self) private var router

    var body: some View {
        @Bindable var router = router
        NavigationStack(path: $router.path) {
            LibraryView()
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .song(let id): SongView(songID: id)
                    case .take(let id): TakeView(takeID: id)
                    }
                }
        }
        .fullScreenCover(item: $router.recording) { request in
            RecorderView(request: request)
        }
        .sheet(isPresented: $router.showsPaywall, onDismiss: router.paywallClosed) { PaywallView() }
        .alert("Something went wrong", isPresented: Binding(get: { model.alert != nil }, set: { if !$0 { model.alert = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.alert ?? "")
        }
    }
}
