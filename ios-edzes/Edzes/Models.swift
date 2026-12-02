import EdzesKit
import Foundation
import SwiftData

/// Egy edzés (kezdés, vége, sorozatok). Az `importKey` a Hevy-importnál a duplikáció ellen kell.
@Model final class WorkoutSession {
    var startedAt: Date
    var endedAt: Date?
    var title: String
    var note: String = ""
    var importKey: String?
    @Relationship(deleteRule: .cascade, inverse: \SetEntry.session) var sets: [SetEntry] = []

    init(startedAt: Date = .now, title: String = "Edzés") { self.startedAt = startedAt; self.title = title }

    var isActive: Bool { endedAt == nil }
    var orderedSets: [SetEntry] { sets.sorted { $0.order < $1.order } }

    /// A gyakorlatok az első előfordulásuk sorrendjében.
    var exerciseOrder: [String] {
        var seen = Set<String>(); return orderedSets.compactMap { seen.insert($0.exerciseID).inserted ? $0.exerciseID : nil }
    }

    var volumeKg: Double { sets.filter { $0.done && $0.kind != .warmup }.reduce(0) { $0 + ($1.weightKg ?? 0) * Double($1.reps ?? 0) } }
}

/// Egy sorozat. A mezők a gyakorlat rögzítési módjától függnek (súly × ismétlés, ismétlés, táv + idő, idő).
@Model final class SetEntry {
    var exerciseID: String
    var order: Int
    var kindRaw: String = "normal"
    var weightKg: Double?
    var reps: Int?
    var distanceKm: Double?
    var durationSec: Int?
    var rpe: Double?
    var done: Bool
    var machineID: UUID?
    var session: WorkoutSession?

    init(exerciseID: String, order: Int, kind: HevyImport.SetKind = .normal, weightKg: Double? = nil, reps: Int? = nil, done: Bool = false) {
        self.exerciseID = exerciseID; self.order = order; self.kindRaw = kind.rawValue; self.weightKg = weightKg; self.reps = reps; self.done = done
    }

    var kind: HevyImport.SetKind {
        get { HevyImport.SetKind(rawValue: kindRaw) ?? .normal }
        set { kindRaw = newValue.rawValue }
    }
}

/// A beépített könyvtárban nem szereplő, saját (vagy importból jött) gyakorlat.
@Model final class CustomExercise {
    @Attribute(.unique) var exID: String
    var name: String
    var hevy: [String]
    var primaryRaw: String
    var equipmentRaw: String
    var trackingRaw: String

    init(_ e: Exercise) {
        exID = e.id; name = e.name; hevy = e.hevy; primaryRaw = e.primary.rawValue; equipmentRaw = e.equipment.rawValue; trackingRaw = e.tracking.rawValue
    }

    var exercise: Exercise {
        Exercise(id: exID, name: name, hevy: hevy, primary: Muscle(rawValue: primaryRaw) ?? .has,
                 equipment: Equipment(rawValue: equipmentRaw) ?? .gep, tracking: Tracking(rawValue: trackingRaw) ?? .sulyism)
    }
}

/// Egy gép a saját termedben (a felismeréshez: ujjlenyomatok a T4–T5-ben).
@Model final class Machine {
    @Attribute(.unique) var id: UUID
    var name: String
    var exerciseIDs: [String]
    var createdAt: Date

    init(name: String, exerciseIDs: [String] = []) { self.id = UUID(); self.name = name; self.exerciseIDs = exerciseIDs; self.createdAt = .now }
}

/// Heti terv egy napja: gyakorlatok és cél-sorozatszám (T6).
@Model final class PlanDay {
    var weekday: Int          // 1 = hétfő … 7 = vasárnap
    var exerciseIDs: [String]
    var targetSets: [Int]

    init(weekday: Int, exerciseIDs: [String] = [], targetSets: [Int] = []) { self.weekday = weekday; self.exerciseIDs = exerciseIDs; self.targetSets = targetSets }
}

enum Store {
    static let models: [any PersistentModel.Type] = [WorkoutSession.self, SetEntry.self, CustomExercise.self, Machine.self, PlanDay.self]

    static func container(inMemory: Bool = false) throws -> ModelContainer {
        try ModelContainer(for: Schema(models), configurations: ModelConfiguration(isStoredInMemoryOnly: inMemory))
    }

    /// A beépített könyvtár + a saját gyakorlatok.
    static func library(_ ctx: ModelContext) -> ExerciseLibrary {
        var lib = ExerciseLibrary.builtIn()
        for c in (try? ctx.fetch(FetchDescriptor<CustomExercise>())) ?? [] { lib.add(c.exercise) }
        return lib
    }

    /// Hevy-export betöltése: új edzések (a már importáltakat kihagyja) és az ismeretlen gyakorlatok.
    @discardableResult
    static func importHevy(_ text: String, into ctx: ModelContext) throws -> (added: Int, skipped: Int, newExercises: Int) {
        var lib = library(ctx)
        let r = try HevyImport.parse(text, library: &lib)
        let existing = Set(((try? ctx.fetch(FetchDescriptor<WorkoutSession>())) ?? []).compactMap(\.importKey))
        let known = Set(((try? ctx.fetch(FetchDescriptor<CustomExercise>())) ?? []).map(\.exID))
        for e in r.newExercises where !known.contains(e.id) { ctx.insert(CustomExercise(e)) }
        var added = 0
        for w in r.workouts where !existing.contains(w.key) {
            let s = WorkoutSession(startedAt: w.start, title: w.title)
            s.endedAt = w.end ?? w.start; s.note = w.note; s.importKey = w.key
            ctx.insert(s)
            for x in w.sets {
                let e = SetEntry(exerciseID: x.exerciseID, order: x.order, kind: x.kind, weightKg: x.weightKg, reps: x.reps, done: true)
                e.distanceKm = x.distanceKm; e.durationSec = x.durationSec; e.rpe = x.rpe
                s.sets.append(e)
            }
            added += 1
        }
        try ctx.save()
        return (added, r.workouts.count - added, r.newExercises.count)
    }

    /// A gyakorlat legutóbbi befejezett edzésbeli sorozatai (a „Múltkor” oszlophoz és az ismétléshez).
    static func lastSets(of exerciseID: String, before date: Date, in ctx: ModelContext) -> [SetEntry] {
        var d = FetchDescriptor<WorkoutSession>(predicate: #Predicate<WorkoutSession> { $0.endedAt != nil && $0.startedAt < date }, sortBy: [SortDescriptor(\.startedAt, order: .reverse)])
        d.fetchLimit = 60
        for s in (try? ctx.fetch(d)) ?? [] {
            let l = s.orderedSets.filter { $0.exerciseID == exerciseID }
            if !l.isEmpty { return l }
        }
        return []
    }
}
