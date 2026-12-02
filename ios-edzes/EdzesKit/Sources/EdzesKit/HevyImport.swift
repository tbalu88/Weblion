import Foundation

/// A Hevy CSV-exportjának beolvasása (title, start_time, end_time, exercise_title, set_index, set_type, weight_kg, reps,
/// distance_km, duration_seconds, rpe …). Csak olvas: az app ebből hozza létre az edzéseket.
public enum HevyImport {
    public enum SetKind: String, Sendable { case normal, warmup, dropset, failure }

    public struct ImportedSet: Sendable, Equatable {
        public let exerciseID: String
        public let order: Int
        public let kind: SetKind
        public let weightKg: Double?
        public let reps: Int?
        public let distanceKm: Double?
        public let durationSec: Int?
        public let rpe: Double?
    }

    public struct ImportedWorkout: Sendable, Equatable {
        public let title: String
        public let start: Date
        public let end: Date?
        public let note: String
        public var sets: [ImportedSet]
        /// Az újraimport azonosítója: kezdés + cím.
        public var key: String { "\(Int(start.timeIntervalSince1970))|\(title)" }
    }

    public struct Result: Sendable {
        public let workouts: [ImportedWorkout]
        /// A könyvtárban nem szereplő gyakorlatok (saját gyakorlatként jöttek létre).
        public let newExercises: [Exercise]
        public let skippedRows: Int
    }

    public enum ImportError: Error, Equatable { case notHevy }

    /// `library`: a könyvtár; az ismeretlen gyakorlatok hozzá is adódnak (saját gyakorlatként).
    public static func parse(_ text: String, library: inout ExerciseLibrary, timeZone: TimeZone = .current) throws -> Result {
        let rows = CSV.parse(text)
        guard let head = rows.first, head.contains("exercise_title"), head.contains("start_time") else { throw ImportError.notHevy }
        let col = Dictionary(head.enumerated().map { ($1, $0) }, uniquingKeysWith: { a, _ in a })
        func v(_ r: [String], _ k: String) -> String { col[k].flatMap { $0 < r.count ? r[$0] : nil }?.trimmingCharacters(in: .whitespaces) ?? "" }

        let df = DateFormatter(); df.locale = Locale(identifier: "en_US_POSIX"); df.timeZone = timeZone; df.dateFormat = "d MMM yyyy, HH:mm"
        var order: [String] = []; var byKey: [String: ImportedWorkout] = [:]; var skipped = 0; var added: [Exercise] = []

        for r in rows.dropFirst() where !(r.count == 1 && r[0].isEmpty) {
            guard let start = df.date(from: v(r, "start_time")), !v(r, "exercise_title").isEmpty else { skipped += 1; continue }
            let name = v(r, "exercise_title")
            var ex = library.match(hevy: name)
            if ex == nil {
                let id = "hevy_" + String(ExerciseLibrary.fold(name).map { $0.isLetter || $0.isNumber ? $0 : "_" })
                let e = Exercise(id: id, name: name, hevy: [name], primary: .has, equipment: .gep,
                                 tracking: v(r, "distance_km").isEmpty && v(r, "duration_seconds").isEmpty ? .sulyism : .tavido)
                library.add(e); added.append(e); ex = e
            }
            let title = v(r, "title").isEmpty ? "Edzés" : v(r, "title")
            let w = ImportedWorkout(title: title, start: start, end: df.date(from: v(r, "end_time")), note: v(r, "description"), sets: [])
            if byKey[w.key] == nil { byKey[w.key] = w; order.append(w.key) }
            let s = ImportedSet(exerciseID: ex!.id, order: byKey[w.key]!.sets.count, kind: SetKind(rawValue: v(r, "set_type")) ?? .normal,
                                weightKg: Double(v(r, "weight_kg")), reps: Int(v(r, "reps")), distanceKm: Double(v(r, "distance_km")),
                                durationSec: Int(v(r, "duration_seconds")), rpe: Double(v(r, "rpe")))
            byKey[w.key]!.sets.append(s)
        }
        return Result(workouts: order.compactMap { byKey[$0] }.sorted { $0.start < $1.start }, newExercises: added, skippedRows: skipped)
    }
}

/// Egyszerű CSV-olvasó: idézőjeles mezők, "" mint idézőjel, sortörés idézőjelen belül.
enum CSV {
    static func parse(_ text: String) -> [[String]] {
        var rows: [[String]] = []; var row: [String] = []; var f = ""; var q = false
        var it = Array(text.replacingOccurrences(of: "\r\n", with: "\n")).makeIterator(); var peek: Character? = it.next()
        while let c = peek {
            peek = it.next()
            if q {
                if c == "\"" { if peek == "\"" { f.append("\""); peek = it.next() } else { q = false } } else { f.append(c) }
            } else if c == "\"" { q = true }
            else if c == "," { row.append(f); f = "" }
            else if c == "\n" { row.append(f); rows.append(row); row = []; f = "" }
            else { f.append(c) }
        }
        if !f.isEmpty || !row.isEmpty { row.append(f); rows.append(row) }
        return rows
    }
}
