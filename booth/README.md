# Crazy Booth

EventCrazy szelfigép-szoftver.
- **Mac:** webkamera (beépített FaceTime-kamera vagy USB-webkamera) + nyomtató (pl. DNP DS620 Mac-meghajtóval).
- **Windows:** Nikon D5300 (USB, digiCamControl) vagy webkamera + DNP DS620.

## Mac – indítás
1. Node.js (LTS) telepítése: https://nodejs.org
2. A repó letöltése, majd a Terminálban ebben a `booth` mappában: `npm install`
3. Indítás: `npm start` (teljes képernyő). Ablakban, próbához: `npm run mock`
4. Első indításkor a Mac engedélyt kér a kamerához → **Engedélyezés**.
   Ha véletlenül elutasítottad: Rendszerbeállítások → Adatvédelem és biztonság → Kamera → kapcsold be (fejlesztői indításnál a „Terminal” / az Electron sort).
5. Saját telepítő (.dmg) készítése a Macen: `npm run dist:mac` → a `dist` mappában lesz. Mivel nincs Apple-aláírás, első megnyitáskor: jobb klikk → Megnyitás.

## Windows – indítás
1. Node.js (LTS), majd ebben a mappában `npm install`
2. Webkamerával: `npm start`, a beállításokban Kamera = Webkamera.
3. D5300-zal: fusson a digiCamControl, a beállításaiban legyen bekapcsolva a webszerver (5513-as port), a beállításokban Kamera = Nikon D5300.
4. Telepítő: `npm run dist`

## Kezelés
- Bárhol érintés / kattintás a kezdőképernyőn → visszaszámlálás → fotó → előnézet → Nyomtatás / Újra / Kész.
- Beállítások: a bal felső sarokban 3 mp-es nyomva tartás (vagy F2), PIN alapból `2580`.
  Itt: kamera, melyik webkamera, felbontás (HD / Full HD / 4K), tükrözött élőkép, 1 kép vagy 3 képes csík, visszaszámlálás, nyomtató, példányszám, automatikus nyomtatás.
- Kilépés: Cmd+Shift+Q (Mac) / Ctrl+Shift+Q (Windows).

## Mappák
- Fotók: Képek / CrazyBooth / <dátum> (a nyers fotók és a kész nyomatok is)
- Beállítások és napló (`booth.log`): Mac: `~/Library/Application Support/Crazy Booth/`, Windows: `%APPDATA%\Crazy Booth\`

## Online felület (0.4.0-tól)
A gépre telepített program csak a „keret” (kamera, nyomtató, fájlok, feltöltés). A felület a tartalék szerverről frissül:
`https://tartalek.eventcrazy.hu/wp-content/plugins/crazy-booth-ui/` (manifest.json + fájlok, sha256-tal ellenőrizve).
- A gép induláskor és 15 percenként megnézi; az új felületet letölti, és a kezdőképernyőn tétlenül átvált rá.
- Internet nélkül az utoljára letöltött felület fut (Beállítások fejlécében látszik a változata).
- Közzététel (fejlesztő): `bash tools/booth-publish.sh "mi változott"`
- A programot (keretet) csak akkor kell újratelepíteni, ha a kamera / nyomtatás / fájlkezelés változik; a manifest `shell` mezője jelzi, milyen keret kell.
- 0.20.5: a nyomtatásfigyelő csak a hibás / megállt képet indítja újra (a nyomtatás alatt állót soha).
- 0.20.6: gyenge netnél a csonka panelválasz nem törli a gépen tárolt sablont (offline másolat marad).
- 0.20.7: tárhely-figyelés az Áttekintésen (85% fölött piros, 90% fölött Pumble-jelzés a panelen át) és „Régi képek törlése” (30 napnál régebbi, már feltöltött rendezvények, végleges).
- 0.20.8: galériás törlés: ha a Kuka nem viszi el a fájlt (pl. OneDrive alatti Képek mappa), a CrazyBooth\_torolt mappába kerül; exponálás: az előzővel azonos kamerahiba azonnal jelez (eddig 45 mp-ig várt).
- 0.20.9: DNP DS620 papírszámláló a nyomtató saját állapot-DLL-jéből (CspStat.dll, ha a gépen van) – csak tétlen nyomtatónál, külön folyamatban; kijelzés az Áttekintésen és a panelben, a kézi számlálót még nem írja felül.
- 0.20.10: kamerakezelő – beragadt fényképezőnél is 4 mp-en belül elindul (a kapcsolódás a háttérben folytatódik, a program nem fagy le); a „foglalt” élőkép-leállítást exponálás előtt újrapróbálja (Nikon „Invalid status”).
- 0.20.11: nyomtatás – ha a Windows nem készít oldalt, hiba (eddig sikernek látszott); a naplóba kerül, látszik-e a feladat a sorban. Fókuszhiba („Unable to focus”) után nem indul újra a kamerakezelő, egyszer újrapróbál.
- 0.21.0 (12-17, csak Mac): Liene PixCut S1 matricanyomtató + vágó USB-n (WebUSB) – a matrica mód „Liene PixCut S1” nyomtatója egy feladatként nyomtatja és kivágja a 4×7"-os ívet; Windowson semmi nem változik (a kód csak Macen töltődik be, a kiadás csak Mac-csomagot tartalmaz).
- 0.20.21 (12-14): DNP szegély nélküli nyomtatás – a kép a papír valódi méretére (pl. 6x4) igazodik, nem a meghajtó túlméretes lapjára (nem vágódik le 1–2 mm a szélekről).
- 0.20.20 (12-13): távoli műveletek a panelből – program és Windows újraindítása, tesztnyomtatás, nyomtatási sor törlése (újraindítás és tesztnyomat csak tétlen kezdőképernyőn); CPU / RAM / hőmérséklet a jelentésben.
- 0.20.19 (12-13): „Képek mappája” a CrazyBooth gyökérmappát nyitja meg (nem a mai nap mappáját).
- 0.20.18 (12-13): Kezelő → Tárhely: „Képek mappája” (megnyitja a mai nap mappáját) és „Mentési hely módosítása” (másik mappa / meghajtó; ha nem elérhető, az alap Képek\CrazyBooth-ba ment és figyelmeztet).
- 0.20.17 (12-11): DNP-számláló – a telepített PrinterInfo DLL-je az első (nem a kézzel átmásolt), a Cv… függvényeket is próbálja; ha nem olvasható, az nem hiba (a nyomtatást nem érinti).
- 0.20.16: segítségkérésnél a gép kiolvassa a Chrome Távoli asztal azonosítóját (host_id, ProgramData\\Google\\Chrome Remote Desktop\\host_unprivileged.json), a panel ebből közvetlen csatlakozó linket küld.
- 0.20.15: segítségkérésnél (Kezelő → Áttekintés) a gép felkészül a távoli csatlakozásra: a Chrome Távoli asztal szolgáltatást (chromoting) ellenőrzi és szükség esetén elindítja, 2 óráig kikapcsolja a „mindig felül” módot; az állapot az értesítésbe kerül.
- 0.20.14: DNP-számláló – a CspStat.dll a C:\\DNPPIA mappában is (PrinterInfo alapmappája); ha van GetPrinterPortNum, előbb azt hívja; 10 portot próbál; ha nincs válasz, a naplóba írja a DLL függvényneveit és a nyers értékeket.
- 0.20.13: magyar dátumformátum a rendezvény-dátummezőben (Chromium nyelv: hu), angol nyelvű Windowson is.
- 0.20.12: az ablak bezárása (X, Alt+F4) előtt rákérdez a kezelői adatlapra (QR-kóddal); ha a felület 2 mp-en belül nem válaszol, a bezárás a megszokott módon megy. A Ctrl+Shift+Q vészkilépés marad kérdés nélkül.
