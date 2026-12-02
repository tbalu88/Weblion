import Foundation

/// A beépített gyakorlatkönyvtár (Resources/exercises.json) + a felhasználó saját gyakorlatai.
public struct ExerciseLibrary: Sendable {
    public private(set) var all: [Exercise]
    private var byID: [String: Exercise]
    private var byHevy: [String: String]

    public init(_ list: [Exercise]) {
        all = list.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        byID = Dictionary(list.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        byHevy = [:]
        for e in list { for h in e.hevy { byHevy[Self.key(h)] = e.id } }
    }

    /// A csomagba épített lista.
    public static func builtIn() -> ExerciseLibrary {
        guard let url = Bundle.module.url(forResource: "exercises", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let list = try? JSONDecoder().decode([Exercise].self, from: data) else { return ExerciseLibrary([]) }
        return ExerciseLibrary(list)
    }

    public func exercise(_ id: String) -> Exercise? { byID[id] }

    /// Hevy-név → gyakorlat (kis- és nagybetű, felesleges szóköz nem számít).
    public func match(hevy name: String) -> Exercise? { byHevy[Self.key(name)].flatMap { byID[$0] } }

    /// Saját gyakorlat felvétele (pl. ismeretlen Hevy-név az importnál). Ha az azonosító már létezik, nem változik semmi.
    public mutating func add(_ e: Exercise) {
        guard byID[e.id] == nil else { return }
        self = ExerciseLibrary(all + [e])
    }

    /// Keresés a magyar és a Hevy-névben, ékezet nélkül is; szűrés izomcsoportra (fő vagy másodlagos) és eszközre.
    public func search(_ text: String = "", muscle: Muscle? = nil, equipment: Equipment? = nil) -> [Exercise] {
        let q = Self.fold(text)
        return all.filter { e in
            (muscle == nil || e.primary == muscle || e.secondary.contains(muscle!))
                && (equipment == nil || e.equipment == equipment)
                && (q.isEmpty || Self.fold(e.name).contains(q) || e.hevy.contains { Self.fold($0).contains(q) })
        }
    }

    static func key(_ s: String) -> String { s.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ") }
    static func fold(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "hu_HU")).trimmingCharacters(in: .whitespaces) }
}
