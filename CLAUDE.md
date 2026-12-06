# Crazy panel – munkaszabályok

## Munkamenet-indítás (kötelező)
- Minden új beszélgetés és minden érdemi kérés ELŐTT olvasd el a közös memóriát (Claude Docs: „Claude memória”, doc id: 26d6a638-2117-4bcd-a626-8b794811b201; a „Projekt: Crazy panel” és az „Általános” szakasz). Csak utána válaszolj vagy nyúlj a kódhoz.
- Ha egy kérdés régebbi döntésre, szkriptre, beállításra vagy rendezvényre vonatkozik, a válasz előtt a memóriában keress rá. Ha nincs ott, mondd meg, és csak utána feltételezz.
- Ha a Docs eszköz nem elérhető, mondd meg egy sorban, és ne állítsd, hogy nincs róla információ.

## Felhasználói útmutató (kötelező karbantartás)
- A kollégáknak szóló felhasználói útmutató egy Claude Docs dokumentum: „Crazy panel – felhasználói útmutató”
  https://claude.ai/artifact/HfLeD1Sh5MPMqhaxW4JMvd (doc id: 86ec9619-5e10-490d-801e-dfad7391842e).
- Minden új vagy módosított funkció élesítése után frissítsd a megfelelő szakaszt, és vegyél fel egy sort a
  „Verziók és változások” táblázat tetejére (dátum · verzió · változás). Megszűnő funkciót töröld az útmutatóból,
  és jelöld a változásnaplóban.
- Az útmutató nyelve magyar, felhasználói szemszögből (mit hol talál, lépésről lépésre), technikai részletek nélkül.

## Félretett ötletek
- A félretett UX-/fejlesztési javaslatok a `docs/ux-otlettar.md` fájlban vannak. Ha a felhasználó új javaslatokat kér,
  ezeket is ajánld fel (az újak mellett); ami elkészült, azt töröld onnan.

## Tervezés skillekkel (kötelező)
- Felület tervezése vagy átdolgozása előtt az `impeccable` skill (részletekhez `emil-design-eng`), élesítés előtt `break-ui` a legrosszabb adatokkal; animációhoz `animate`; fejlesztés tervezéséhez, feladatbontáshoz `planning-and-task-breakdown`.
- Minden fejlesztési feladatnál (írás, javítás, átalakítás) a `ponytail` skill szerint dolgozz: a legkisebb változtatás, ami teljesen megoldja a feladatot, és rövid, egyszer elolvasható válasz (a felhasználó döntése, 2026-12-01). Nagyobb módosítás után `ponytail-review`.

## Élesítés – mikor kell visszakérdezni (a felhasználó döntése, 2026-11-07)
- Tesztelt hibajavítás és már jóváhagyott funkció élesítése KÉRDEZÉS NÉLKÜL mehet (a `tools/cp-deploy.sh` szkripttel), utána rövid jelentés.
- Csak ezekben kérdezz előtte: adatvesztés vagy törlés; ügyfélnek kimenő levél; pénz (számla); Salesmate-adat módosítása; új funkció tervének jóváhagyása.
- Élesítés előtt mindig: élő sha = utolsó ismert verzió, helyi teszt; utána 200-as válasz és útmutató-frissítés.
- Élesítés után az OPcache-t NEM kell üríteni (a szerver 2 mp-enként magától észleli a változást); a teljes ürítés ~4100 fájlt fordít újra és leállást okozhat (2026-11-12).
