import SwiftData
import SwiftUI

/// Fő fülek: Edzés, Előzmények, Gépek, Terv. A tartalmuk a következő feladatokban készül el.
struct RootView: View {
    var body: some View {
        TabView {
            WorkoutHome().tabItem { Label("Edzés", systemImage: "figure.strengthtraining.traditional") }
            HistoryView().tabItem { Label("Előzmények", systemImage: "clock.arrow.circlepath") }
            Placeholder(title: "Gépek", text: "Itt veszed fel és ismered fel a terem gépeit.").tabItem { Label("Gépek", systemImage: "camera.viewfinder") }
            Placeholder(title: "Heti terv", text: "Itt állítod össze a heti tervet, és innen kérhetsz pótló edzést.").tabItem { Label("Terv", systemImage: "calendar") }
        }
    }
}

struct WorkoutHome: View {
    var body: some View {
        NavigationStack {
            ContentUnavailableView("Még nincs edzés", systemImage: "dumbbell", description: Text("Az edzés rögzítése a következő változatban jön."))
                .navigationTitle("Edzés")
        }
    }
}

struct HistoryView: View {
    @Query(sort: \WorkoutSession.startedAt, order: .reverse) private var sessions: [WorkoutSession]

    var body: some View {
        NavigationStack {
            Group {
                if sessions.isEmpty {
                    ContentUnavailableView("Nincs előzmény", systemImage: "clock", description: Text("Az elmentett edzéseid itt jelennek meg."))
                } else {
                    List(sessions) { s in
                        VStack(alignment: .leading) {
                            Text(s.title).font(.headline)
                            Text(s.startedAt, format: .dateTime.year().month().day().hour().minute()).font(.subheadline).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .navigationTitle("Előzmények")
        }
    }
}

struct Placeholder: View {
    let title: String
    let text: String

    var body: some View {
        NavigationStack {
            ContentUnavailableView(title, systemImage: "hammer", description: Text(text))
                .navigationTitle(title)
        }
    }
}
