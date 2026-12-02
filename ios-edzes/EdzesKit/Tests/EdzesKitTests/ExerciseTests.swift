import Foundation
import Testing
@testable import EdzesKit

@Suite struct ExerciseTests {
    @Test func codableRoundTrip() throws {
        let e = Exercise(id: "fekvenyomas", name: "Fekvenyomás", hevy: ["Bench Press (Barbell)"], primary: .mell, secondary: [.tricepsz, .vall], equipment: .rud)
        let back = try JSONDecoder().decode(Exercise.self, from: JSONEncoder().encode(e))
        #expect(back == e)
    }

    @Test func everyMuscleHasHungarianName() {
        for m in Muscle.allCases { #expect(!m.name.isEmpty) }
    }
}
