import Testing
@testable import EdzesKit

@Suite struct LibraryTests {
    let lib = ExerciseLibrary.builtIn()

    @Test func loadsBuiltIn() {
        #expect(lib.all.count >= 90)
        #expect(Set(lib.all.map(\.id)).count == lib.all.count)
    }

    @Test func matchesHevyNames() {
        #expect(lib.match(hevy: "Incline Bench Press (Dumbbell)")?.id == "ferde_nyomas_kezi")
        #expect(lib.match(hevy: "  chest fly BENCH machine ")?.id == "mellrepules_gep")
        #expect(lib.match(hevy: "Rowing Machine")?.tracking == .tavido)
        #expect(lib.match(hevy: "Nincs ilyen") == nil)
    }

    @Test func searchIsAccentInsensitiveAndFilters() {
        #expect(lib.search("lehuzas").contains { $0.id == "lehuzas_csiga" })
        #expect(lib.search("Lat Pulldown").count >= 3)
        let legs = lib.search(muscle: .comb_elso)
        #expect(!legs.isEmpty && legs.allSatisfy { $0.primary == .comb_elso || $0.secondary.contains(.comb_elso) })
        #expect(lib.search(equipment: .gep).allSatisfy { $0.equipment == .gep })
    }

    @Test func addCustom() {
        var l = lib
        l.add(Exercise(id: "sajat_1", name: "Saját gyakorlat", primary: .has, equipment: .gep))
        #expect(l.exercise("sajat_1")?.name == "Saját gyakorlat")
        let n = l.all.count
        l.add(Exercise(id: "sajat_1", name: "Más", primary: .has, equipment: .gep))
        #expect(l.all.count == n)
    }
}
