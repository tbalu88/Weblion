import EdzesKit
import Observation
import SwiftData

/// A gyakorlatkönyvtár az app számára (beépített + saját), frissíthető import után.
@Observable final class LibraryStore {
    private(set) var lib = ExerciseLibrary.builtIn()

    func reload(_ ctx: ModelContext) { lib = Store.library(ctx) }

    func name(_ id: String) -> String { lib.exercise(id)?.name ?? id }
    func tracking(_ id: String) -> Tracking { lib.exercise(id)?.tracking ?? .sulyism }
}

enum Fmt {
    static func kg(_ v: Double?) -> String {
        guard let v else { return "" }
        return v.rounded() == v ? String(Int(v)) : String(format: "%.1f", v).replacingOccurrences(of: ".", with: ",")
    }

    static func duration(_ sec: Int) -> String { sec >= 3600 ? String(format: "%d:%02d:%02d", sec / 3600, sec % 3600 / 60, sec % 60) : String(format: "%d:%02d", sec / 60, sec % 60) }

    /// A „Múltkor” oszlop: 60 kg × 8, 12 ism., 1 km · 4:04, 0:45
    static func set(_ s: SetEntry, _ t: Tracking) -> String {
        switch t {
        case .sulyism: return "\(kg(s.weightKg)) kg × \(s.reps ?? 0)"
        case .ism: return s.weightKg.map { "+\(kg($0)) kg × \(s.reps ?? 0)" } ?? "\(s.reps ?? 0) ism."
        case .tavido: return [s.distanceKm.map { "\(kg($0)) km" }, s.durationSec.map { duration($0) }].compactMap { $0 }.joined(separator: " · ")
        case .ido: return s.durationSec.map { duration($0) } ?? ""
        }
    }
}
