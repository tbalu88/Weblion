# Crazy Booth – megbízhatósági csomag (2026-11-28, jóváhagyva: „Mind mehet”)

## Háttér
11-28: Selfie #3 – fekete élőkép, USB-ledobás, a háttérben futó LumaBooth fogta a kamerát; a kamerakezelő
(cbcam) naplója nem jutott el a panelbe; 15 percig nem tudtuk, áll-e a gép; élesben frissítettünk.

## Döntések
- Ami lehet, az online felületben (azonnal minden gépen, telepítő nélkül); ami a főfolyamatot / cbcam-ot érinti,
  az egy programkiadásban (0.20.0) – csak a felhasználó jóváhagyása után kiadva ([booth-release]).
- A naplóba a cbcam.log is bekerül: a felület olvassa (userData/cbcam.log), időrendben összefésüli → régi programon is működik.
- Riasztás a meglévő percenkénti panelfeladatban (booth-log.php, cp_notify, cp_blog_alert_to).
- Fokozatos kiadás: a felület külön „próba” manifesztet is kap (manifest-canary.json); a próbagépnek jelölt gép azt követi.
  Visszalépés: a gép megtartja az előző felületet (ui/prev), parancsra visszaáll.
- Rendezvény alatt (a rendezvény napján, ha volt fotózás az utolsó 3 órában) a felület nem cserélődik: a letöltött
  új változat csak tétlen, rendezvényen kívüli időben töltődik be; újraindításkor is a régi marad (hold-fájl).
- Képernyőkép: a panel kéri (állapotjelentés-válasz), a gép a saját ablakáról küld JPEG-et; csak a legutolsót őrizzük 24 óráig.

## Feladatok
### A) Online felület (azonnal)
- [x] A1 cbcam.log a naplóban (diagLog összefésül) – elfogadás: a panel naplójában „cbcam:” sorok, helyes időrendben
- [x] A2 Diagnosztika gomb (Kezelő menü): net, panel, kamera, élőkép-fényesség, nyomtató, ütköző programok (ha a program tudja) → lista + napló küldése
- [x] A3 Frissítési tilalom a felületben: rendezvény alatt nincs ui:reload
### B) Program 0.20.0
- [x] B1 sys:procs / sys:kill (fehérlista: LumaBooth, dslrBooth, EOS Utility, CameraControl) + figyelmeztető ablak induláskor és kamerahibánál
- [x] B2 Lefagyott példány: élő-fájl (alive.json); ha a második indítás 20 mp-nél régebbi élőjelet lát, leállítja a régit és újraindul
- [x] B3 Önjavító kamera: cbcam ?CMD=Reset (kapcsolat újranyitása); cam:reset IPC (ha a cbcam nem válaszol: újraindítás); a felület kamerahibánál egyszer magától újracsatlakozik
- [x] B4 ui-update: hold, előző felület megtartása + rollback, próba-manifeszt
- [x] B5 win:shot (capturePage → JPEG)
### C) Panel
- [x] C1 Riasztás: rendezvény alatt 3 perce nem jelentkező gép, kamera nélküli gép; helyreállás jelzése
- [x] C2 Szelfigépek csempe: Próbagép kapcsoló, „Előző felületre vissza”, „Képernyőkép” gomb + kép
- [x] C3 /booth/shot végpont (gépkulccsal), tárolás 24 óra

## Ellenőrzőpontok
- A után: felület kint, a panel naplójában cbcam-sorok; Diagnosztika gomb próbamódban fut
- B után: CI zöld (build + wincmd/winprint teszt + új tesztek), kiadás a felhasználó jóváhagyásával
- C után: panel élesítve, útmutató + memória frissítve
