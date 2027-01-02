# Ritmus – macOS naptár (első változat)

Saját készítésű, SwiftUI + EventKit alapú naptár macOS-re. A Mac-en már meglévő
naptáraidat (iCloud, Google-fiókok a Beállításokban hozzáadva, stb.) mutatja.

## Mit tud most

- Bal oldalon a naptárak listája, kijelölhetővel (ki/be kapcsolás).
- Napi nézet: a kiválasztott nap eseményei, időpontokkal, naptárszínnel.
- Nap léptetése (‹ ›), „Ma” gomb, ⌘T billentyű.
- Gyors új esemény: szöveg beírása, Enter – 09:00-tól egy órás esemény az első írható naptárba.
- **Mini ablak:** kis, 300×400-as ablak a mai nap eseményeivel és gyors felvevővel. A főablak jobb felső sarkában a gombbal nyitható.

## Még nincs benne (szándékosan)

- Heti / havi nézet, időpont-szabad szöveges értelmezés („holnap 15:00”).
- Esemény szerkesztése és törlése.

## Futtatás Macen

Követelmény: macOS 13+, Xcode 15+ (Swift 5.9).

```bash
cd ritmus-mac
swift build
swift run
```

Első indításkor a rendszer kérdezi a naptár-hozzáférést; engedélyezd.
Ha `swift run` után nincs ablak, nyisd a projektet Xcode-ban (`File → Open` a `Package.swift`-re)
és futtasd onnan. Megjelenítési névhez és ikonhoz később `.app` csomag kell (Info.plist-ben
`NSCalendarsFullAccessUsageDescription` kulccsal).

> Ez a kód Linux-környezetben készült, Swift-fordítóval nem lett lefordítva. Az első macOS-es
> `swift build` hibáit érdemes visszajelezni.
