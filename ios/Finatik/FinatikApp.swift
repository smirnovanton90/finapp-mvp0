import SwiftUI
import UIKit

@main
@MainActor
final class FinatikAppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        configurationForConnecting session: UISceneSession,
        options: UIScene.ConnectionOptions
    ) -> UISceneConfiguration {
        UISceneConfiguration(name: "Default Configuration", sessionRole: session.role)
    }
}

@MainActor
final class FinatikSceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private let session = SessionStore()

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = UIHostingController(
            rootView: RootView()
                .environmentObject(self.session)
                .preferredColorScheme(.dark)
        )
        self.window = window
        window.makeKeyAndVisible()
    }
}

struct RootView: View {
    @EnvironmentObject private var session: SessionStore

    var body: some View {
        Group {
            if session.token == nil {
                LoginView()
            } else {
                DashboardView()
            }
        }
        .animation(.easeInOut(duration: 0.2), value: session.token != nil)
    }
}
