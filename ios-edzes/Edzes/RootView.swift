import SwiftData
import SwiftUI

/// Fő fülek: Edzés, Előzmények, Gépek, Terv.
struct RootView: View {
    @Environment(\.modelContext) private var ctx
    @State private var library = LibraryStore()

    var body: some View {
        TabView {
            WorkoutHome().tabItem { Label("Edzés", systemImage: "figure.strengthtraining.traditional") }
            HistoryView().tabItem { Label("Előzmények", systemImage: "clock.arrow.circlepath") }
            Placeholder(title: "Gépek", text: "Itt veszed fel és ismered fel a terem gépeit.").tabItem { Label("Gépek", systemImage: "camera.viewfinder") }
            Placeholder(title: "Heti terv", text: "Itt állítod össze a heti tervet, és innen kérhetsz pótló edzést.").tabItem { Label("Terv", systemImage: "calendar") }
        }
        .environment(library)
        .task { library.reload(ctx) }
    }
}

struct HistoryView: View {
    @Environment(LibraryStore.self) private var library
    @Query(filter: #Predicate<WorkoutSession> { $0.endedAt != nil }, sort: \WorkoutSession.startedAt, order: .reverse) private var sessions: [WorkoutSession]

    var body: some View {
        NavigationStack {
            Group {
                if sessions.isEmpty {
                    ContentUnavailableView("Nincs előzmény", systemImage: "clock", description: Text("Az elmentett edzéseid itt jelennek meg. Korábbi edzéseidet az Edzés fülön a Hevy-importtal hozhatod át."))
                } else {
                    List(sessions) { s in
                        NavigationLink { SessionDetail(session: s) } label: { SessionRow(session: s) }
                    }
                }
            }
            .navigationTitle("Előzmények")
        }
    }
}

struct SessionRow: View {
    @Environment(LibraryStore.self) private var library
    let session: WorkoutSession

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline) {
                Text(session.title).font(.headline)
                Spacer()
                Text(session.startedAt, format: .dateTime.month(.abbreviated).day().weekday(.abbreviated)).font(.subheadline).foregroundStyle(.secondary)
            }
            Text(session.exerciseOrder.map(library.name).joined(separator: ", "))
                .font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
            HStack(spacing: 14) {
                if let e = session.endedAt { Label(Fmt.duration(Int(e.timeIntervalSince(session.startedAt))), systemImage: "timer") }
                if session.volumeKg > 0 { Label("\(Int(session.volumeKg).formatted()) kg", systemImage: "scalemass") }
            }
            .font(.caption).foregroundStyle(.secondary).monospacedDigit()
        }
        .padding(.vertical, 2)
    }
}

struct SessionDetail: View {
    @Environment(LibraryStore.self) private var library
    let session: WorkoutSession

    var body: some View {
        List {
            ForEach(session.exerciseOrder, id: \.self) { id in
                Section(library.name(id)) {
                    ForEach(Array(session.orderedSets.filter { $0.exerciseID == id }.enumerated()), id: \.offset) { i, s in
                        HStack {
                            Text(s.kind == .warmup ? "B" : s.kind == .dropset ? "D" : s.kind == .failure ? "F" : "\(i + 1)")
                                .font(.subheadline.weight(.semibold)).foregroundStyle(s.kind == .normal ? Color.secondary : Color.accentColor).frame(width: 28)
                            Text(Fmt.set(s, library.tracking(id))).monospacedDigit()
                            Spacer()
                            if let r = s.rpe { Text("RPE \(Fmt.kg(r))").font(.caption).foregroundStyle(.secondary) }
                        }
                    }
                }
            }
        }
        .navigationTitle(session.title)
        .navigationBarTitleDisplayMode(.inline)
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
