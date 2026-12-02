import EdzesKit
import SwiftUI

/// Gyakorlatválasztó: keresés (ékezet nélkül is), szűrés izomcsoportra.
struct ExercisePicker: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(LibraryStore.self) private var library
    let onPick: (Exercise) -> Void
    @State private var query = ""
    @State private var muscle: Muscle?

    var body: some View {
        NavigationStack {
            let list = library.lib.search(query, muscle: muscle)
            List(list) { e in
                Button {
                    onPick(e); dismiss()
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(e.name).foregroundStyle(.primary)
                        Text([e.primary.name, e.equipment.name].joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                }
            }
            .overlay { if list.isEmpty { ContentUnavailableView.search(text: query) } }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Keresés")
            .navigationTitle("Gyakorlat")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Mégse") { dismiss() } }
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Picker("Izomcsoport", selection: $muscle) {
                            Text("Mind").tag(Muscle?.none)
                            ForEach(Muscle.allCases, id: \.self) { Text($0.name).tag(Muscle?.some($0)) }
                        }
                    } label: { Label(muscle?.name ?? "Szűrés", systemImage: muscle == nil ? "line.3.horizontal.decrease.circle" : "line.3.horizontal.decrease.circle.fill") }
                }
            }
        }
    }
}
