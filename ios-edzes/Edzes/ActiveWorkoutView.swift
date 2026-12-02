import EdzesKit
import SwiftData
import SwiftUI
import UIKit

/// Edzés rögzítése: gyakorlatonként a sorozatok (múltkori érték, súly, ismétlés, kész pipa), pihenőidő.
struct ActiveWorkoutView: View {
    @Environment(\.modelContext) private var ctx
    @Environment(\.dismiss) private var dismiss
    @Environment(LibraryStore.self) private var library
    @Bindable var session: WorkoutSession
    @State private var rest = RestTimer()
    @State private var picking = false
    @State private var confirmDiscard = false
    @State private var confirmFinish = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    TextField("Edzés neve", text: $session.title).font(.headline)
                }
                ForEach(session.exerciseOrder, id: \.self) { id in
                    ExerciseSection(session: session, exerciseID: id, rest: rest)
                }
                Section {
                    Button { picking = true } label: { Label("Gyakorlat hozzáadása", systemImage: "plus") }
                        .frame(minHeight: 44)
                }
            }
            .listStyle(.insetGrouped)
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom) { RestBar(timer: rest) }
            .sensoryFeedback(.success, trigger: rest.finished)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        Button("Bezárás (folytatom később)") { try? ctx.save(); dismiss() }
                        Button("Edzés elvetése", role: .destructive) { confirmDiscard = true }
                    } label: { Image(systemName: "chevron.down").frame(minWidth: 44, minHeight: 44) }
                    .accessibilityLabel("Lehetőségek")
                }
                ToolbarItem(placement: .principal) {
                    TimelineView(.periodic(from: .now, by: 1)) { _ in
                        Text(Fmt.duration(Int(Date.now.timeIntervalSince(session.startedAt)))).font(.headline).monospacedDigit()
                    }
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Befejezés") { confirmFinish = true }.fontWeight(.semibold).disabled(!session.sets.contains(where: \.done))
                }
                ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Kész") { hideKeyboard() } }
            }
            .sheet(isPresented: $picking) { ExercisePicker { add($0) }.environment(library) }
            .confirmationDialog("Elveted az edzést? A rögzített sorozatok elvesznek.", isPresented: $confirmDiscard, titleVisibility: .visible) {
                Button("Elvetés", role: .destructive) { ctx.delete(session); try? ctx.save(); dismiss() }
            }
            .confirmationDialog("Befejezed az edzést?", isPresented: $confirmFinish, titleVisibility: .visible) {
                Button("Befejezés és mentés") { finish() }
            } message: { Text("A kipipálatlan sorozatok nem kerülnek mentésre.") }
        }
    }

    private func add(_ e: Exercise) {
        let last = Store.lastSets(of: e.id, before: session.startedAt, in: ctx).filter { $0.kind != .warmup }
        let base = (session.sets.map(\.order).max() ?? -1) + 1
        let n = max(1, min(last.count, 5))
        for i in 0..<n {
            let p = i < last.count ? last[i] : nil
            let s = SetEntry(exerciseID: e.id, order: base + i, weightKg: p?.weightKg, reps: p?.reps)
            s.distanceKm = p?.distanceKm; s.durationSec = p?.durationSec
            session.sets.append(s)
        }
        try? ctx.save()
    }

    private func finish() {
        for s in session.sets where !s.done { ctx.delete(s) }
        session.endedAt = .now
        try? ctx.save()
        rest.stop()
        dismiss()
    }
}

private func hideKeyboard() { UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil) }

/// Egy gyakorlat sorozatai.
struct ExerciseSection: View {
    @Environment(\.modelContext) private var ctx
    @Environment(LibraryStore.self) private var library
    let session: WorkoutSession
    let exerciseID: String
    let rest: RestTimer

    private var sets: [SetEntry] { session.orderedSets.filter { $0.exerciseID == exerciseID } }

    var body: some View {
        let t = library.tracking(exerciseID)
        let last = Store.lastSets(of: exerciseID, before: session.startedAt, in: ctx)
        Section {
            HStack {
                Text("Sorozat").frame(width: 52, alignment: .leading)
                Text("Múltkor").frame(maxWidth: .infinity, alignment: .leading)
                ForEach(Self.columns(t), id: \.self) { Text($0).frame(width: 64) }
                Image(systemName: "checkmark").frame(width: 44)
            }
            .font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            ForEach(Array(sets.enumerated()), id: \.element.persistentModelID) { i, s in
                SetRow(set: s, number: number(i), previous: i < last.count ? Fmt.set(last[i], t) : "–", tracking: t) { rest.start() }
                    .swipeActions { Button("Törlés", role: .destructive) { ctx.delete(s); try? ctx.save() } }
            }
            Button { addSet() } label: { Label("Sorozat", systemImage: "plus").font(.subheadline) }.frame(minHeight: 44)
        } header: {
            HStack {
                Text(library.name(exerciseID)).font(.headline).foregroundStyle(Color.accentColor).textCase(nil)
                Spacer()
                Menu {
                    Button("Gyakorlat törlése", role: .destructive) { for s in sets { ctx.delete(s) }; try? ctx.save() }
                } label: { Image(systemName: "ellipsis").frame(minWidth: 44, minHeight: 44) }
                .accessibilityLabel("Gyakorlat lehetőségei")
            }
        }
    }

    static func columns(_ t: Tracking) -> [String] {
        switch t {
        case .sulyism: return ["kg", "Ism."]
        case .ism: return ["+kg", "Ism."]
        case .tavido: return ["km", "Idő"]
        case .ido: return ["Idő"]
        }
    }

    /// Bemelegítő: B, drop: D, bukásig: F; a normál sorozatok számozva.
    private func number(_ i: Int) -> String {
        let s = sets[i]
        switch s.kind {
        case .warmup: return "B"
        case .dropset: return "D"
        case .failure: return "F"
        case .normal: return "\(sets.prefix(i + 1).filter { $0.kind == .normal }.count)"
        }
    }

    private func addSet() {
        let prev = sets.last
        let s = SetEntry(exerciseID: exerciseID, order: (session.sets.map(\.order).max() ?? -1) + 1, weightKg: prev?.weightKg, reps: prev?.reps)
        s.distanceKm = prev?.distanceKm; s.durationSec = prev?.durationSec
        session.sets.append(s)
        try? ctx.save()
    }
}

struct SetRow: View {
    @Bindable var set: SetEntry
    let number: String
    let previous: String
    let tracking: Tracking
    let onDone: () -> Void

    var body: some View {
        HStack {
            Menu {
                Picker("Típus", selection: $set.kindRaw) {
                    Text("Normál").tag(HevyImport.SetKind.normal.rawValue)
                    Text("Bemelegítő").tag(HevyImport.SetKind.warmup.rawValue)
                    Text("Drop").tag(HevyImport.SetKind.dropset.rawValue)
                    Text("Bukásig").tag(HevyImport.SetKind.failure.rawValue)
                }
            } label: {
                Text(number).font(.body.weight(.semibold)).foregroundStyle(set.kind == .normal ? Color.primary : Color.accentColor)
                    .frame(width: 52, height: 44, alignment: .leading)
            }
            .accessibilityLabel("Sorozat \(number), típus")
            Text(previous).font(.subheadline).foregroundStyle(.secondary).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, alignment: .leading)
            switch tracking {
            case .sulyism, .ism:
                NumField(value: $set.weightKg, decimals: true, placeholder: tracking == .ism ? "0" : "kg")
                NumField(value: intBinding($set.reps), decimals: false, placeholder: "0")
            case .tavido:
                NumField(value: $set.distanceKm, decimals: true, placeholder: "km")
                NumField(value: secBinding(), decimals: true, placeholder: "perc")
            case .ido:
                NumField(value: secBinding(), decimals: true, placeholder: "perc")
            }
            Button {
                set.done.toggle()
                if set.done { onDone() }
            } label: {
                Image(systemName: set.done ? "checkmark.circle.fill" : "circle")
                    .font(.title2).foregroundStyle(set.done ? Color.accentColor : Color.secondary)
                    .frame(width: 44, height: 44)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(set.done ? "Kész" : "Megjelölés készként")
        }
        .listRowBackground(set.done ? Color.accentColor.opacity(0.12) : nil)
        .sensoryFeedback(.selection, trigger: set.done)
    }

    private func intBinding(_ b: Binding<Int?>) -> Binding<Double?> {
        Binding(get: { b.wrappedValue.map(Double.init) }, set: { b.wrappedValue = $0.map { Int($0.rounded()) } })
    }

    /// Az idő percben (tizedessel) jelenik meg, másodpercben tárolódik.
    private func secBinding() -> Binding<Double?> {
        Binding(get: { set.durationSec.map { (Double($0) / 60 * 10).rounded() / 10 } }, set: { set.durationSec = $0.map { Int(($0 * 60).rounded()) } })
    }
}

/// Számmező: gépelés közben szöveg (vesszővel is), elhagyáskor szám.
struct NumField: View {
    @Binding var value: Double?
    let decimals: Bool
    let placeholder: String
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        TextField(placeholder, text: $text)
            .keyboardType(decimals ? .decimalPad : .numberPad)
            .multilineTextAlignment(.center)
            .monospacedDigit()
            .focused($focused)
            .frame(width: 64, height: 44)
            .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 8))
            .onAppear { text = Fmt.kg(value) }
            .onChange(of: value) { _, v in if !focused { text = Fmt.kg(v) } }
            .onChange(of: text) { _, t in
                let n = Double(t.replacingOccurrences(of: ",", with: ".").trimmingCharacters(in: .whitespaces))
                if t.isEmpty { value = nil } else if let n { value = n }
            }
            .onChange(of: focused) { _, f in if !f { text = Fmt.kg(value) } }
    }
}
