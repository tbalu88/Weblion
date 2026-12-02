import SwiftData
import SwiftUI

@main
struct EdzesApp: App {
    /// UI-teszteknél üres, memóriában tartott adatbázis.
    let container: ModelContainer = {
        let test = ProcessInfo.processInfo.arguments.contains("-uitest")
        do { return try Store.container(inMemory: test) } catch { fatalError("Az adatbázis nem nyitható meg: \(error)") }
    }()

    var body: some Scene {
        WindowGroup { RootView() }
            .modelContainer(container)
    }
}
