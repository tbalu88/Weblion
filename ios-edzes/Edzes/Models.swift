import Foundation
import SwiftData

/// Egy elvégzett edzés (Hevy-mintára: kezdés, vége, gyakorlatok sorozatokkal).
@Model final class WorkoutSession {
    var startedAt: Date
    var endedAt: Date?
    var title: String
    @Relationship(deleteRule: .cascade, inverse: \SetEntry.session) var sets: [SetEntry] = []

    init(startedAt: Date = .now, title: String = "Edzés") { self.startedAt = startedAt; self.title = title }
}

/// Egy sorozat: gyakorlat (a könyvtár azonosítója), súly (kg), ismétlés, kész-e.
@Model final class SetEntry {
    var exerciseID: String
    var order: Int
    var weightKg: Double
    var reps: Int
    var done: Bool
    var machineID: UUID?
    var session: WorkoutSession?

    init(exerciseID: String, order: Int, weightKg: Double = 0, reps: Int = 0, done: Bool = false, machineID: UUID? = nil) {
        self.exerciseID = exerciseID; self.order = order; self.weightKg = weightKg; self.reps = reps; self.done = done; self.machineID = machineID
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
    static let models: [any PersistentModel.Type] = [WorkoutSession.self, SetEntry.self, Machine.self, PlanDay.self]

    static func container(inMemory: Bool = false) throws -> ModelContainer {
        try ModelContainer(for: Schema(models), configurations: ModelConfiguration(isStoredInMemoryOnly: inMemory))
    }
}
