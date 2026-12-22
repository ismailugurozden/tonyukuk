import SwiftUI

#if os(iOS)
@main
struct SentinelsApp: App {
    @State private var selectedMode: SentinelsGameMode = .otuken5v5
    @State private var selectedOperator: SentinelsOperator = .borte
    @State private var inMatch: Bool = false

    var body: some Scene {
        WindowGroup {
            Group {
                if inMatch {
                    MetalGameRootView()
                        .ignoresSafeArea()
                } else {
                    LobbyView(
                        selectedMode: $selectedMode,
                        selectedOperator: $selectedOperator,
                        onDeploy: { inMatch = true }
                    )
                }
            }
            .statusBarHidden(true)
            .persistentSystemOverlays(.hidden)
        }
    }
}
#endif
