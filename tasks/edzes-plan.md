# Terv: saját edzésnapló webapp („Edzés”)

> 2026-12-02: a felhasználó döntése szerint **webapp**, nem natív iPhone-app és nem TestFlight. Cím: https://tartalek.eventcrazy.hu/edzes/
> (kezdőképernyőre tehető, offline is megy; adatok a telefonon (IndexedDB) + szinkron a tartalék szerverre). Belépés: a tartalék WordPress
> adminfiókja. Kód: `tartalek/edzes/` → `mu-plugins/edzes*.{php,js,css,json}` (`tools/tartalek-deploy.sh`), a `tartalek-guard.php` engedi az `/edzes` címet.
> Kész (0.1.0): T2 gyakorlatkönyvtár, T3 edzés rögzítése, T3b Hevy-import (a valódi exporttal kipróbálva: 230 edzés, minden gyakorlat felismerve), szinkron.
> A natív iOS-változat (ios-edzes/) törölve, a git-előzményben megvan. Gépfelismerés webes megfelelője: TensorFlow.js képjellemzők (offline) + AI a szerveren át.


## Áttekintés
Saját használatú iPhone-app a Hevy-féle edzésnaplók műfajában: gyakorlatok, sorozatok (súly × ismétlés), pihenőidő-mérő, előzmények, rekordok.
A két saját funkció:
1. **Gépfelismerés kamerával, net nélkül.** Lefotózod a gépet, és az app megmondja, melyik az, és milyen gyakorlatok mennek rajta.
2. **Pótló edzés.** A heti tervből kimaradt gyakorlatokból és izomcsoportokból összeállít egy edzést.

Csak a telefonon fut. Nincs fiók és nincs szerver. TestFlightról telepíted. AI csak a kapcsolható gépfelismerésnél van, felismerésenként kb. 1–2 Ft (a felhasználó jóváhagyásával, 2026-12-02).

## Döntések
- **Natív iOS (SwiftUI + SwiftData), új XcodeGen-projekt az `ios-edzes/` mappában.** A 360-as app CI-mintáját és TestFlight-folyamatát használja újra; a Crazy360-hoz nem nyúl.
- **Gépfelismerés: a saját termed gépeit tanítod be.** Minden gépet egyszer 3–5 fotóval felveszel. Az Apple beépített Vision „képujjlenyomata” (VNGenerateImageFeaturePrint) eltárolja őket. Később egy fotót a legközelebbi ujjlenyomathoz párosít.
  - Indok: nincs letölthető, jó minőségű és szabadon használható „edzőgép” képadatbázis. A saját gépekkel tanított felismerés pontosabb, ingyenes, és bármilyen gépre működik.
  - Ha a hasonlóság gyenge, felajánlja a 3 legvalószínűbbet, vagy az „Új gép” lehetőséget.
- **AI-s felismerés (kapcsolható, 2026-12-02).** Ha a betanított gépek között nincs találat, vagy új teremben vagy, egy gombbal elküldi a fotót a Claude API-nak (legolcsóbb képfelismerő modell). Visszajön a géptípus és a gyakorlatok, egy koppintással felveszed a géped közé; onnantól offline ismeri fel.
  - Az API-kulcsot egyszer a telefonon adod meg a Beállításokban, és a telefon kulcstartója (Keychain) tárolja. Nincs a kódban és a repóban.
  - Kikapcsolható; havi felismerésszám-számláló a Beállításokban.
- **Gyakorlatkönyvtár beépítve** (kb. 120 gyakorlat, magyar névvel, fő és másodlagos izomcsoporttal, eszköztípussal), saját fájlból. Hevy-tartalmat nem veszünk át.
- **Pótló edzés szabályalapú, offline:**
  - Heti terv: napok, és minden naphoz gyakorlatok cél-sorozatszámmal.
  - Ami a héten elmaradt: a tervezett mínusz az elvégzett sorozat, izomcsoportonként.
  - A javaslat:
    - előnyben részesíti azt, ami a legtöbbet maradt el;
    - kihagyja a 48 órán belül már edzett izmot;
    - csak a termedben felvett gépekre és szabadsúlyos eszközökre épít;
    - beleférteti a megadott időkeretbe (pl. 45 perc);
    - a súlyt az előző azonos gyakorlatból javasolja.

## Feladatok (függőségi sorrendben)

### 1. fázis – Alap
- [ ] **T1 Projektváz és zöld CI.** `ios-edzes/` XcodeGen-projekt, SwiftData-modell (Gyakorlat, Edzés, Sorozat, Gép, HetiTerv), külön CI-munkafolyamat (build + unit tesztek macOS-futtatón). *Elfogadás:* a CI zöld, az app üres listával indul a szimulátorban. (M)
- [ ] **T2 Gyakorlatkönyvtár.** A felhasználó Hevy-exportjában szereplő 87 gyakorlat (angol Hevy-név → magyar név, fő- és másodlagos izom, eszköz) + a gyakori továbbiak; a Hevy-név az importhoz kulcs. Beépített gyakorlatlista, keresés, szűrés izomcsoportra és eszközre, saját gyakorlat felvétele. *Elfogadás:* unit teszt a betöltésre és a szűrésre. (S)
- [ ] **T3 Edzés rögzítése.** Edzés indítása, gyakorlat hozzáadása, sorozat (súly, ismétlés, kész pipa), pihenőidő-mérő, mentés. *Elfogadás:* UI-teszt: 1 edzés 2 gyakorlattal és 3 sorozattal elmentve az előzményekbe kerül. (M)

- [ ] **T3b Hevy-import.** A Hevy CSV-exportja (Fájlok appból): edzések, sorozatok (bemelegítő / normál / drop / bukás), kardió (táv, idő), RPE. Ismeretlen gyakorlat → saját gyakorlatként jön létre. Újraimportnál nincs duplikáció (kezdés + cím kulcs). *Elfogadás:* unit teszt egy kis, mesterséges mintafájllal (a valódi export nem kerül a repóba). (M)

### Ellenőrzőpont A
Saját magad TestFlightról kipróbálod a rögzítést, és visszajelzel.

### 2. fázis – A két saját funkció
- [ ] **T4 Gép felvétele.** Kamera, 3–5 fotó, név, a géphez tartozó gyakorlatok, az ujjlenyomatok mentése. (M)
- [ ] **T5 Gépfelismerés.** Fotó → legközelebbi gép, hasonlósági küszöbbel, 3 javaslattal, „Gyakorlat indítása ezen a gépen” gombbal. *Elfogadás:* unit teszt rögzített mintaképekkel: a saját gép az első helyen. (M)
- [ ] **T6 Heti terv.** Napok, gyakorlatok, cél-sorozatszám; heti előrehaladás izomcsoportonként. (M)
- [ ] **T7 Pótló edzés.** A fenti szabályok alapján javaslat, ami egy gombnyomással induló edzéssé válik. *Elfogadás:* unit tesztek: elmaradt láb- és hátedzés → láb és hát javaslat; 48 órás pihenés; időkeret; csak meglévő gépek. (M)

- [ ] **T5b AI-s felismerés.** Beállítások: kapcsoló és API-kulcs (Keychain). A felismerés-képernyőn „Felismerés AI-val” gomb, ha nincs találat. Válasz: géptípus, gyakorlatok a könyvtárból → „Felvétel a gépeim közé” (a fotó az első ujjlenyomat). *Elfogadás:* unit teszt a válasz feldolgozására rögzített JSON-nal; kulcs nélkül a gomb a Beállításokba visz. (M)

### Ellenőrzőpont B
Teremben próbálod ki a felismerést (fény, szög) és a pótló edzést. A küszöböt a tapasztalat szerint hangoljuk.

### 3. fázis – Kényelem
- [ ] **T8 Előzmények és rekordok.** Gyakorlatonkénti grafikon (max. súly, becsült 1RM, volumen), személyes rekord jelzése. (M)
- [ ] **T9 Biztonsági mentés.** Export és import JSON-fájlba (Fájlok app vagy iCloud Drive), hogy telefoncserénél ne vesszen el semmi. (S)

## Kockázatok
| Kockázat | Hatás | Kezelés |
|---|---|---|
| Hasonló gépek (pl. két lehúzó) összekeveredése | Közepes | Több fotó gépenként, 3 javaslat, a választás tanít (a kiválasztott fotó új ujjlenyomat lesz) |
| Gyenge terembeli fény | Közepes | Vaku/zseblámpa gomb, több szögből felvett minta |
| Az iOS-buildhez Mac kell | Alacsony | A meglévő macOS-os GitHub-futtatón fordul, mint a 360-as app |
| AI-válasz ismeretlen gyakorlatnévvel | Alacsony | A modell csak a könyvtár azonosítóiból választhat (strukturált válasz) |
| TestFlighthoz Apple fejlesztői fiók | Közepes | Ugyanaz a fiók és kulcsok, mint a Crazy360-nál (I7 lépései) |

## A felhasználó edzései (Hevy-export, 2024-12 → 2026-12, 230 edzés)
- Átlag 2,5 edzés/hét; az utóbbi hetekben Push / Pull / Legs felosztás, minden edzés evezőgéppel kezdődik.
- A Legs-nap a legritkább (6 hét alatt 2×) – a pótló edzés első valódi esete.
- A heti terv alapjavaslata ebből: Push, Pull, Legs (heti 3), a jellemző gyakorlatokkal és sorozatszámokkal.

## Nyitott kérdések
- Az app neve (munkacím: „Edzés”).
- Kezdésnek kg-ban dolgozunk, a magyar gyakorlatnevek megfelelnek-e?
- Kell-e Apple Egészség (HealthKit) kapcsolat (edzés mentése, testsúly)? Alapból nem.
