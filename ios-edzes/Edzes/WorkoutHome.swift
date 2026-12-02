import EdzesKit
import SwiftData
import SwiftUI
import UniformTypeIdentifiers

/// Edzés fül: folyamatban lévő edzés folytatása, új edzés, korábbi edzés ismétlése, Hevy-import.
struct WorkoutHome: View {
    @Environment(\.modelContext) private var ctx
    @Environment(LibraryStore.self) private var library
    @Query(filter: #Predicate<WorkoutSession> { $0.endedAt == nil }, sort: \WorkoutSession.startedAt, order: .reverse) private var active: [WorkoutSession]
    @Query(filter: #Predicate<WorkoutSession> { $0.endedAt != nil }, sort: \WorkoutSession.startedAt, order: .reverse) private var done: [WorkoutSession]
    @State private var open: WorkoutSession?
    @State private var importing = false
    @State private var message: String?

    /// Az utóbbi edzések közül címenként a legutóbbi (legfeljebb 6) – ezekből lehet ismételni.
    private var templates: [WorkoutSession] {
        var seen = Set<String>(); return done.prefix(80).filter { seen.insert($0.title).inserted }.prefix(6).map { $0 }
    }

    var body: some View {
        NavigationStack {
            List {
                if let a = active.first {
                    Section {
                        Button { open = a } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Folyamatban: \(a.title)").font(.headline)
                                    TimelineView(.periodic(from: .now, by: 1)) { _ in
                                        Text(Fmt.duration(Int(Date.now.timeIntervalSince(a.startedAt)))).monospacedDigit().foregroundStyle(.secondary)
                                    }
                                }
                                Spacer()
                                Image(systemName: "chevron.right").foregroundStyle(.tertiary)
                            }
                        }
                        .foregroundStyle(.primary)
                    }
                }
                Section {
                    Button { start(WorkoutSession()) } label: { Label("Üres edzés indítása", systemImage: "plus.circle.fill").font(.headline) }
                        .disabled(!active.isEmpty)
                }
                if !templates.isEmpty {
                    Section {
                        ForEach(templates) { t in
                            Button { repeatWorkout(t) } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(t.title).font(.headline).foregroundStyle(.primary)
                                    Text(t.exerciseOrder.map(library.name).joined(separator: ", ")).font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
                                }
                            }
                            .disabled(!active.isEmpty)
                        }
                    } header: { Text("Ismétlés a múltkori súlyokkal") }
                }
            }
            .navigationTitle("Edzés")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { importing = true } label: { Label("Hevy-import", systemImage: "square.and.arrow.down") }
                }
            }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.commaSeparatedText, .plainText, .data]) { r in importFile(r) }
            .alert("Hevy-import", isPresented: .init(get: { message != nil }, set: { if !$0 { message = nil } })) { Button("Rendben") {} } message: { Text(message ?? "") }
            .fullScreenCover(item: $open) { s in ActiveWorkoutView(session: s).environment(library) }
        }
    }

    private func start(_ s: WorkoutSession) { ctx.insert(s); try? ctx.save(); open = s }

    /// Ugyanazok a gyakorlatok és sorozatszámok, a múltkori súlyokkal, kipipálatlanul.
    private func repeatWorkout(_ t: WorkoutSession) {
        let s = WorkoutSession(title: t.title)
        for (i, x) in t.orderedSets.enumerated() {
            let e = SetEntry(exerciseID: x.exerciseID, order: i, kind: x.kind == .warmup ? .warmup : .normal, weightKg: x.weightKg, reps: x.reps)
            e.distanceKm = x.distanceKm; e.durationSec = x.durationSec
            s.sets.append(e)
        }
        start(s)
    }

    private func importFile(_ r: Result<URL, Error>) {
        do {
            let url = try r.get()
            let ok = url.startAccessingSecurityScopedResource(); defer { if ok { url.stopAccessingSecurityScopedResource() } }
            let text = try String(contentsOf: url, encoding: .utf8)
            let n = try Store.importHevy(text, into: ctx)
            library.reload(ctx)
            message = "\(n.added) edzés betöltve" + (n.skipped > 0 ? ", \(n.skipped) már megvolt" : "") + (n.newExercises > 0 ? ". \(n.newExercises) új gyakorlat került a könyvtárba." : ".")
        } catch HevyImport.ImportError.notHevy {
            message = "Ez nem Hevy-export. A Hevyben: Profil → Beállítások → Adatok exportálása → CSV."
        } catch {
            message = "A fájl nem olvasható: \(error.localizedDescription)"
        }
    }
}
