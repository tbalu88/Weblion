import Foundation
import Testing
@testable import EdzesKit

@Suite struct HevyImportTests {
    // Mesterséges minta a Hevy-export formátumában (nem valódi adat).
    let sample = #"""
    "title","start_time","end_time","description","exercise_title","superset_id","exercise_notes","set_index","set_type","weight_kg","reps","distance_km","duration_seconds","rpe"
    "Push","1 Dec 2026, 14:05","1 Dec 2026, 15:13","","Rowing Machine",,"",0,"normal",,,1,244,
    "Push","1 Dec 2026, 14:05","1 Dec 2026, 15:13","","Incline Bench Press (Dumbbell)",,"",0,"warmup",24,12,,,
    "Push","1 Dec 2026, 14:05","1 Dec 2026, 15:13","","Incline Bench Press (Dumbbell)",,"jegyzet, vesszővel",1,"normal",44,12,,,8.5
    "Pull","29 Nov 2026, 10:00","29 Nov 2026, 11:00","Jó nap ""idézőjellel""","Pull Up",,"",0,"failure",,10,,,
    "Pull","29 Nov 2026, 10:00","29 Nov 2026, 11:00","","Valami Új Gyakorlat",,"",0,"normal",20,10,,,

    """#

    @Test func parsesWorkoutsAndSets() throws {
        var lib = ExerciseLibrary.builtIn()
        let r = try HevyImport.parse(sample, library: &lib, timeZone: TimeZone(identifier: "Europe/Budapest")!)
        #expect(r.workouts.map(\.title) == ["Pull", "Push"])           // időrendben
        let push = r.workouts[1]
        #expect(push.sets.count == 3)
        #expect(push.sets[0].exerciseID == "evezogep" && push.sets[0].distanceKm == 1 && push.sets[0].durationSec == 244)
        #expect(push.sets[1].kind == .warmup && push.sets[1].weightKg == 24 && push.sets[1].reps == 12)
        #expect(push.sets[2].rpe == 8.5 && push.sets[2].order == 2)
        #expect(r.workouts[0].note == "Jó nap \"idézőjellel\"")
        #expect(r.workouts[0].sets[0].kind == .failure && r.workouts[0].sets[0].weightKg == nil)
        #expect(r.skippedRows == 0)
    }

    @Test func unknownExerciseBecomesCustom() throws {
        var lib = ExerciseLibrary.builtIn()
        let r = try HevyImport.parse(sample, library: &lib)
        #expect(r.newExercises.map(\.name) == ["Valami Új Gyakorlat"])
        #expect(lib.match(hevy: "Valami Új Gyakorlat") != nil)
    }

    @Test func sameKeyOnReimport() throws {
        var a = ExerciseLibrary.builtIn(), b = ExerciseLibrary.builtIn()
        let k1 = try HevyImport.parse(sample, library: &a).workouts.map(\.key)
        let k2 = try HevyImport.parse(sample, library: &b).workouts.map(\.key)
        #expect(k1 == k2 && Set(k1).count == 2)
    }

    @Test func rejectsOtherFiles() {
        var lib = ExerciseLibrary.builtIn()
        #expect(throws: HevyImport.ImportError.notHevy) { try HevyImport.parse("a,b\n1,2\n", library: &lib) }
    }
}
