import SwiftData
import SwiftUI

@main
struct EdzesApp: App {
    /// Teszteknél (UI és unit) üres, memóriában tartott adatbázis.
    let container: ModelContainer = {
        let p = ProcessInfo.processInfo
        let test = p.arguments.contains("-uitest") || p.environment["XCTestConfigurationFilePath"] != nil
        do { return try Store.container(inMemory: test) } catch { fatalError("Az adatbázis nem nyitható meg: \(error)") }
    }()

    var body: some Scene {
        WindowGroup { RootView() }
            .modelContainer(container)
    }
}
