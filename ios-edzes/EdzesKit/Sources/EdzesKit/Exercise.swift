import Foundation

/// Izomcsoport – a heti terv és a pótló edzés ezek szerint számol.
public enum Muscle: String, Codable, CaseIterable, Sendable {
    case mell, hat, vall, bicepsz, tricepsz, alkar, has, comb_elso, comb_hatso, farizom, vadli, kardio

    public var name: String {
        switch self {
        case .mell: "Mell"
        case .hat: "Hát"
        case .vall: "Váll"
        case .bicepsz: "Bicepsz"
        case .tricepsz: "Tricepsz"
        case .alkar: "Alkar"
        case .has: "Has"
        case .comb_elso: "Comb (elülső)"
        case .comb_hatso: "Comb (hátsó)"
        case .farizom: "Farizom"
        case .vadli: "Vádli"
        case .kardio: "Kardió"
        }
    }
}

/// Eszköz – a pótló edzés csak olyat javasol, ami a teremben van.
public enum Equipment: String, Codable, CaseIterable, Sendable {
    case gep, csiga, rud, kezisulyzo, kettlebell, sajat_testsuly

    public var name: String {
        switch self {
        case .gep: "Gép"
        case .csiga: "Csiga"
        case .rud: "Rúd"
        case .kezisulyzo: "Kézisúlyzó"
        case .kettlebell: "Kettlebell"
        case .sajat_testsuly: "Saját testsúly"
        }
    }
}

/// Mit rögzítünk egy sorozatnál.
public enum Tracking: String, Codable, Sendable {
    case sulyism   // súly × ismétlés
    case ism       // csak ismétlés (saját testsúly)
    case tavido    // táv + idő (kardió)
    case ido       // csak idő (plank, nyújtás)
}

public struct Exercise: Codable, Hashable, Identifiable, Sendable {
    public let id: String
    public let name: String
    /// A Hevy-export angol nevei (az importhoz).
    public let hevy: [String]
    public let primary: Muscle
    public let secondary: [Muscle]
    public let equipment: Equipment
    public let tracking: Tracking

    public init(id: String, name: String, hevy: [String] = [], primary: Muscle, secondary: [Muscle] = [], equipment: Equipment, tracking: Tracking = .sulyism) {
        self.id = id; self.name = name; self.hevy = hevy; self.primary = primary; self.secondary = secondary; self.equipment = equipment; self.tracking = tracking
    }
}
