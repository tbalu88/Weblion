# Edzés – saját edzésnapló iPhone-app

Terv és feladatok: `tasks/edzes-plan.md`. Fordítás és tesztek: `.github/workflows/ios-edzes.yml` (GitHub macOS-gép).

- `EdzesKit/` – tiszta logika (gyakorlatkönyvtár, pótló edzés, felismerés párosítása), `swift test`.
- `Edzes/` – SwiftUI + SwiftData app. `EdzesTests/`, `EdzesUITests/` – tesztek.
- Helyben Macen: `brew install xcodegen && cd ios-edzes && xcodegen generate && open Edzes.xcodeproj`.
