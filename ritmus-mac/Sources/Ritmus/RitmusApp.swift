import SwiftUI

@main
struct RitmusApp: App {
    @StateObject private var store = CalendarStore()

    var body: some Scene {
        WindowGroup("Ritmus") {
            ContentView()
                .environmentObject(store)
                .frame(minWidth: 880, minHeight: 560)
                .task { await store.requestAccess() }
        }
        .windowStyle(.hiddenTitleBar)
        .commands {
            CommandGroup(replacing: .newItem) {
                Button("Ma") { store.goToToday() }
                    .keyboardShortcut("t", modifiers: .command)
            }
        }

        Window("Ritmus mini", id: "mini") {
            MiniView()
                .environmentObject(store)
        }
        .windowResizability(.contentSize)
        .windowStyle(.hiddenTitleBar)
    }
}
