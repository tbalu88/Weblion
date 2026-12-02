import SwiftData
import Testing
@testable import Edzes

@MainActor @Suite struct StoreTests {
    @Test func sessionWithSetsIsSaved() throws {
        let c = try Store.container(inMemory: true)
        let ctx = c.mainContext
        let s = WorkoutSession(title: "Próba")
        ctx.insert(s)
        s.sets.append(SetEntry(exerciseID: "fekvenyomas", order: 0, weightKg: 60, reps: 8, done: true))
        try ctx.save()
        let all = try ctx.fetch(FetchDescriptor<WorkoutSession>())
        #expect(all.count == 1)
        #expect(all.first?.sets.first?.reps == 8)
    }
}
