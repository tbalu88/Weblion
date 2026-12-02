import EdzesKit
import SwiftData
import Testing
@testable import Edzes

@MainActor @Suite struct ImportTests {
    let sample = #"""
    "title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"
    "Push","1 Dec 2026, 14:05","1 Dec 2026, 15:13","","Incline Bench Press (Dumbbell)",,"",0,"normal",44,12,,,
    "Push","1 Dec 2026, 14:05","1 Dec 2026, 15:13","","Incline Bench Press (Dumbbell)",,"",1,"normal",56,8,,,
    "Legs","29 Nov 2026, 10:00","29 Nov 2026, 11:00","","Mesterséges Gyakorlat",,"",0,"normal",20,10,,,

    """#

    @Test func importsOnceAndKeepsLastWeights() throws {
        let container = try Store.container(inMemory: true)   // a tárolót meg kell tartani, különben a környezete felszabadul
        let ctx = container.mainContext
        let a = try Store.importHevy(sample, into: ctx)
        #expect(a.added == 2 && a.skipped == 0 && a.newExercises == 1)
        let b = try Store.importHevy(sample, into: ctx)
        #expect(b.added == 0 && b.skipped == 2)
        #expect(try ctx.fetch(FetchDescriptor<WorkoutSession>()).count == 2)
        let last = Store.lastSets(of: "ferde_nyomas_kezi", before: .now, in: ctx)
        #expect(last.map(\.weightKg) == [44, 56])
        #expect(Store.library(ctx).match(hevy: "Mesterséges Gyakorlat") != nil)
    }
}
