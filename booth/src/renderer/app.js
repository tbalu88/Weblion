/* Crazy Booth – felület: kezdő → élőkép + visszaszámlálás → fotó(k) → előnézet → nyomtatás. */
(function () {
  'use strict';
  const B = window.booth;
  /* 0.21.0: a Liene PixCut S1 (matrica nyomtatás + vágás USB-n) kezelője CSAK Macen töltődik be – Windowson semmi nem változik */
  if (B && B.platform === 'darwin') { const ps = document.createElement('script'); ps.src = 'pixcut.js'; document.head.appendChild(ps); }
  /* 12-17: az AI matrica vágóvonal-keresője – ha a gép régi kezdőlapja még nem tölti be, a felület tölti */
  if (!window.BoothStk) { const ts = document.createElement('script'); ts.src = 'stktrace.js'; document.head.appendChild(ts); }
  const $ = s => document.querySelector(s);
  const S = { cfg: null, scr: 'start', busy: false, shots: [], copies: 1, lvT: 0, stream: null, idleT: 0 };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const call = async (fn, ...a) => { const r = await fn(...a); if (!r || !r.ok) throw new Error((r && r.err) || 'ismeretlen hiba'); return r.v; };

  function show(s) {
    if (s === 'start' && S.remotePending) { const rp = S.remotePending; S.remotePending = null; setTimeout(() => remoteApply(rp), 300); }
    if (s === 'start' && isStation()) { s = 'station'; $('[data-stev]').textContent = (S.cfg.event && S.cfg.event.title) || 'nincs rendezvény'; clearTimeout(S.stT); setTimeout(stationLoop, 50); }
    if (S.scr === 'review' && s !== 'review' && s !== 'live' && S.pending) commit();
    document.body.classList.toggle('ctltop', !!(S.cfg && S.cfg.ui && S.cfg.ui.ctlTop));   /* 12-04: földig érő kijelző – a gombok felül */
    document.querySelectorAll('.scr').forEach(x => x.classList.toggle('on', x.dataset.s === s)); const was = S.scr; S.scr = s; document.body.classList.toggle('scr-main', s === 'start' || s === 'standby'); if (s === 'start' && S.uiNew) uiSwap();
    if (s === 'start' && was !== 'start' && typeof warnings === 'function') setTimeout(() => { if (S.scr === 'start') warnings().catch(() => {}); }, 400); /* 12-11: a figyelmeztetések mindig frissek, amikor a kezdőképernyő megjelenik */
  }
  /* online felület: ha új változat jött, a kezdőképernyőn (tétlenül) töltjük újra */
  /* 2026-11-28: rendezvény alatt (az utolsó fotó óta 2 órán belül) nem cseréljük a felületet – a letöltött új változat
     a rendezvény után, tétlen kezdőképernyőn töltődik be (a panel „Felület frissítése most” parancsa felülírja) */
  const evLive = () => { if (S.cfg && S.cfg.uiCanary) return false; /* a próbagép mindig a legújabb buildet kapja */ let t = 0; try { t = Number(localStorage.getItem('cb_lastshot')) || 0; } catch (e) { t = 0; } return Date.now() - t < 2 * 3600 * 1000; };
  setInterval(() => { if (S.uiNew) uiSwap(); }, 5 * 60 * 1000);
  function uiSwap(force) { if (S.busy || S.scr !== 'start' || !B.reloadUi) return; if (!force && evLive()) { if (!S.uiHoldLog) { S.uiHoldLog = 1; B.log('új felület letöltve – rendezvény alatt nem töltjük be'); } return; } S.uiNew = false; setTimeout(() => { if (!S.busy && S.scr === 'start') B.reloadUi(); else S.uiNew = true; }, 1500); }
  if (B.onPrintStuck) B.onPrintStuck(d => (S.pst = { at: Math.round(Date.now() / 1000), n: d.n || 1 }, beat(), err('A nyomtató nem nyomtatta ki ' + (d.n > 1 ? d.n + ' képet' : 'a képet') + ' – nézd meg a nyomtatót (bekapcsolva, papír, szalag), vagy nyomtasd újra a Galériából.')));   /* 0.20.4; a panel is értesítést küld (Szelfigép-értesítések) */
  if (B.onUiReady) B.onUiReady(() => { S.uiNew = true; uiSwap(); });
  function err(m) { S.lastErr = { m: String(m), t: Date.now() }; if (/kamera|fényképez|digiCamControl|kamerakezel/i.test(String(m))) S.camBadAt = Date.now(); const e = $('[data-err]'); e.classList.remove('ok'); e.textContent = m; e.hidden = false; clearTimeout(err.t); err.t = setTimeout(() => { e.hidden = true; }, 6000); B.log('hiba: ' + m); diagSoon('hiba: ' + m); }
  /* v0.11: semleges (nem hiba) visszajelzés ugyanott */
  function note(m) { const e = $('[data-err]'); e.classList.add('ok'); e.textContent = m; e.hidden = false; clearTimeout(err.t); err.t = setTimeout(() => { e.hidden = true; e.classList.remove('ok'); }, 7000); B.log(m); }
  /* v0.11: megerősítő ablak nagy gombokkal; btns: [[érték, felirat, osztály]] → a választott érték, vagy null (Mégse, Esc, háttér) */
  /* 2026-12-08: kilépés előtt emlékeztető a kezelői adatlapra (QR-kóddal, ha a rendezvényhez van) – a menü gombja és (0.20.12-től) az ablak bezárása is */
  async function quitAsk() {
    if (S.quitAsking) return; S.quitAsking = 1;
    try {
      const ev = S.cfg.event, el = ev && ev.deal && ev.el;
      const v = await ask('Kitöltötted a kezelői adatlapot?', el ? 'Ha még nem, olvasd be a QR-kódot a telefonoddal, és töltsd ki most – utána léphetsz ki.' : 'Ha még nem, töltsd ki a kezelői adatlapot (a linket e-mailben kaptad), mielőtt elmész.', [['go', 'Igen, kilépek', 'del'], [null, 'Mégse']], el || '');
      if (v !== 'go') return;
      S.bye = 1; Promise.race([beat().catch(() => {}), new Promise(r => setTimeout(r, 2500))]).finally(() => B.quit());
    } finally { S.quitAsking = 0; }
  }
  if (B.onAskQuit) B.onAskQuit(() => { if (B.askQuitAck) B.askQuitAck().catch(() => {}); quitAsk(); });
  function ask(title, text, btns, qrUrl) {
    const box = $('[data-ask]');
    $('[data-askt]').textContent = title; $('[data-askp]').textContent = text;
    const qb = $('[data-askq]'); if (qb) { qb.hidden = !qrUrl; qb.querySelector('.qrc').innerHTML = ''; if (qrUrl) call(B.qr, qrUrl).then(q => drawQr(qb.querySelector('.qrc'), q)).catch(() => { qb.hidden = true; }); }
    $('[data-askb]').innerHTML = btns.map((b, i) => '<button type="button" class="big' + (b[2] ? ' ' + b[2] : '') + '" data-askv="' + i + '">' + esc(b[1]) + '</button>').join('');
    box.hidden = false;
    return new Promise(res => {
      const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } };
      const done = v => { box.hidden = true; box.onclick = null; document.removeEventListener('keydown', key, true); res(v); };
      document.addEventListener('keydown', key, true);
      box.onclick = e => { const b = e.target.closest('[data-askv]'); if (b) done(btns[Number(b.dataset.askv)][0] || null); else if (e.target === box) done(null); };
      const f = box.querySelector('[data-askv]'); if (f) f.focus();
    });
  }
  const today = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()) + '.'; };

  /* ---------- élőkép */
  const WEB = () => S.cfg.camera !== 'dcc';
  /* webkamera (Mac / PC): a választott kamera, a kért felbontásban; a folyam nyitva marad a fotózások között (gyorsabb indulás) */
  /* 2026-12-09: a kamera indítása nem várhat örökké (Surface Pro: a getUserMedia nem tér vissza) – időkorlát, a későn érkező folyamot leállítjuk */
  const gum = (c, ms) => { const p = navigator.mediaDevices.getUserMedia(c); return Promise.race([p, sleep(ms || 8000).then(() => { p.then(x => x.getTracks().forEach(t => t.stop())).catch(() => {}); const e = new Error('a kamera nem válaszolt ' + Math.round((ms || 8000) / 1000) + ' mp alatt'); e.name = 'TimeoutError'; throw e; })]); };
  async function webStream() {
    const h = Number(S.cfg.camRes) || 1080, w = Math.round(h * 16 / 9);
    const key = (S.cfg.camId || '') + '|' + h;
    if (S.stream && S.streamKey === key && S.stream.getVideoTracks().some(t => t.readyState === 'live')) return S.stream;
    if (S.stream) S.stream.getTracks().forEach(t => t.stop());
    S.stream = null;
    const v = { width: { ideal: w }, height: { ideal: h } };
    if (S.cfg.camId) v.deviceId = { exact: S.cfg.camId };
    try { S.stream = await gum({ video: v, audio: false }); }
    catch (e) {
      if (S.cfg.camId && e.name === 'OverconstrainedError') { delete v.deviceId; S.stream = await gum({ video: v, audio: false }).catch(() => null); }
      /* 2026-12-09: „Could not start video source” (pl. Surface Pro): a többi kamera sorban, az infravörös (arcfelismerő) kihagyásával, majd kisebb felbontással */
      if (!S.stream && e.name !== 'NotAllowedError') {
        let L = []; try { L = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput' && !/\bIR\b|infra/i.test(d.label || '')); } catch (x) { /* */ }
        L.sort((a, b) => (b.deviceId === S.cfg.camId) - (a.deviceId === S.cfg.camId) || (/front|elüls/i.test(b.label) - /front|elüls/i.test(a.label)));
        outer: for (const res of [h, 720]) for (const d of L) {
          try { S.stream = await gum({ video: { deviceId: { exact: d.deviceId }, width: { ideal: Math.round(res * 16 / 9) }, height: { ideal: res } }, audio: false }, 4000); B.log('webkamera: a(z) „' + (d.label || 'kamera') + '” indult el (' + res + 'p) – a beállított nem indult: ' + (e.message || e.name)); break outer; } catch (x) { /* következő */ }
        }
      }
      if (!S.stream) throw new Error(e.name === 'NotAllowedError' ? 'Nincs engedély a kamerához – Macen: Rendszerbeállítások → Adatvédelem és biztonság → Kamera → Crazy Booth bekapcsolása.' : 'A webkamera nem indul (' + (e.message || e.name) + '). Zárd be a kamerát használó programokat (Kamera, Teams, Zoom), és Windowsban: Beállítások → Adatvédelem és biztonság → Kamera → „Hozzáférés a kamerához” és „Asztali alkalmazások hozzáférése” legyen bekapcsolva.');
    }
    S.streamKey = key; await webApply();
    const st = S.stream.getVideoTracks()[0].getSettings(); B.log('webkamera: ' + (st.width || '?') + '×' + (st.height || '?'));
    return S.stream;
  }
  async function liveOn() {
    const v = $('[data-video]'), im = $('[data-lvimg]');
    document.querySelector('.lv').classList.toggle('mir', S.cfg.mirror !== false);
    document.querySelector('.lv').dataset.rot = WEB() ? '0' : String(camRot());
    if (WEB()) {
      im.hidden = true; v.hidden = false;
      let st = null;
      try { st = await webStream(); } catch (e) { if (!S.cfg.mock) throw e; }
      if (st) { if (v.srcObject !== st) v.srcObject = st; await v.play().catch(() => {}); const fg = !(MODES[S.mode] && MODES[S.mode].clip) || S.mode === 'spin'; requestAnimationFrame(() => frameGuide(fg)); }
      else { v.hidden = true; im.hidden = false; im.src = mockFrame(); }
      return;
    }
    v.hidden = true; im.hidden = false;
    /* 2026-11-30: az élőkép-beállítás az élőkép indítása ELŐTT kerül a gépre – így a visszaszámlálás eleje sem sötét */
    await lvAltOn().catch(() => {});
    await call(B.liveStart);
    im.classList.add('lv-wait');   /* 2026-11-30: a Canon az indulás után 1–2 mp-ig sötét képkockákat ad – addig rejtve */
    lvAttach(im, () => S.scr === 'live');
    await lvReady(); im.classList.remove('lv-wait'); lvUnfreeze();
    { const fg = !(MODES[S.mode] && MODES[S.mode].clip) || S.mode === 'spin'; requestAnimationFrame(() => frameGuide(fg)); }
    lvDiag();
  }
  /* 2026-11-28: élőkép-napló – a gép naplójába írja az élőkép mért fényességét és a kamera beállításait (a panelből kiolvasható).
     A képkockát a kamerakezelő tárolt utolsó képéből veszi (nem ad parancsot a gépnek); beállításokat legfeljebb 5 percenként olvas. */
  async function lvLuma() {
    const r = await B.liveFrame(); if (!r || !r.ok || !r.v) return null;
    const img = await loadImg(r.v), c = document.createElement('canvas'); c.width = 80; c.height = 54;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, 80, 54); const d = g.getImageData(0, 0, 80, 54).data;
    let sum = 0, dark = 0, hot = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += y; if (y < 25) dark++; if (y > 245) hot++; }
    S.camBadAt = 0;
    return { y: Math.round(sum / n), dark: Math.round(dark * 100 / n), hot: Math.round(hot * 100 / n), w: img.naturalWidth, h: img.naturalHeight };
  }
  async function lvDiag() {
    if (WEB() || !B.liveFrame) return;
    clearTimeout(S.lvDgT);
    S.lvDgT = setTimeout(async () => {
      if (S.scr !== 'live') return;
      try {
        const m = []; for (let k = 0; k < 3; k++) { const x = await lvLuma().catch(() => null); if (x) m.push(x); await new Promise(r => setTimeout(r, 400)); }
        const a = m.length ? m[m.length - 1] : null, ys = m.map(x => x.y).join('/');
        B.log('élőkép-mérés: ' + (a ? 'fényesség ' + ys + ' (0–255) · sötét ' + a.dark + '% · beégett ' + a.hot + '% · ' + a.w + '×' + a.h : 'nincs képkocka')
          + ' · folyam=' + (S.lvMj ? 'MJPEG' : 'képkockánként') + ' · élőkép-beáll=' + (S.lvAltOn ? JSON.stringify(lvCfg()) : 'ki') + ' · képernyő-világosítás=' + (Number(U().lvBoost) || 0));
      } catch (e) { B.log('élőkép-mérés hiba: ' + e.message); }
      /* a kamera beállításait csak a visszaszámlálás UTÁN olvassuk (ne lassítsa az exponálást), legfeljebb 5 percenként */
      if (!B.camProps || (S.lvDgP && Date.now() - S.lvDgP < 300000) || S.lvDgW) return;
      S.lvDgW = true; const t0 = Date.now();
      while (S.scr === 'live' && Date.now() - t0 < 120000) await new Promise(r => setTimeout(r, 1000));
      await new Promise(r => setTimeout(r, 3000));
      try {
        if (S.scr !== 'live') { S.lvDgP = Date.now(); const P = await call(B.camProps).catch(() => null) || {}; B.log('kamera-beállítások: ' + (Object.keys(P).map(k => k + '=' + ((P[k] && P[k].cur) || '?')).join(' · ') || 'nem olvasható')); }
      } finally { S.lvDgW = false; }
    }, 1500);
  }
  /* 0.19.13: élőkép a tükörreflexes gépről – ha a beépített kamerakezelő fut, folyamatos képfolyam (MJPEG, egy kapcsolat,
     a kép azonnal megjön); különben képkockánként kérjük, a következőt rögtön az előző után (nem fix szünettel) */
  /* 2026-11-28: a tükörreflexes gép élőképe vakus / kézi beállításnál sötét lehet – csak a KÉPERNYŐN világosítjuk (a fotó nem változik) */
  const lvBoostF = () => { const n = Number(U().lvBoost) || 0; return n ? 'brightness(' + Math.pow(2, n / 1.4).toFixed(2) + ') contrast(' + (1 + n * 0.04).toFixed(2) + ') saturate(1.1)' : ''; };
  const lvBoostApply = () => { if (WEB()) return; document.querySelectorAll('img[data-lvb]').forEach(i => { i.style.filter = lvBoostF(); }); };
  async function lvAttach(im, alive) {
    if (im) { im.setAttribute('data-lvb', ''); im.style.filter = WEB() ? '' : lvBoostF(); } /* saját jelölés – a data-lvimg a visszaszámlálás élőképéé, azt nem szabad máshova tenni */
    clearTimeout(S.lvT); S.lvMj = false;
    let u = null; try { if (B.liveUrl) { const r = await B.liveUrl(); u = r && r.ok && r.v; } } catch (e) { /* régi program */ }
    if (u && alive()) {
      S.lvMj = true;
      im.onerror = () => { im.onerror = null; if (!S.lvMj) return; S.lvMj = false; if (alive()) poll(); };
      im.src = u + '?t=' + Date.now();
      return;
    }
    poll();
    function poll() {
      const tick = async () => {
        if (!alive()) return;
        const r = await B.liveFrame();
        if (r && r.ok && r.v) { im.src = r.v; try { await im.decode(); } catch (e) { /* */ } }
        S.lvT = setTimeout(tick, r && r.ok ? 15 : 200);
      };
      tick();
    }
  }
  /* 2026-11-30: megvárjuk, míg az élőkép bevilágosodik és beáll (két egymás utáni képkocka hasonló), legfeljebb 3 mp */
  async function lvReady() {
    if (WEB() || !B.liveFrame) return;
    const t0 = Date.now(); let prev = -1, y = -1;
    while (Date.now() - t0 < 3000) {
      await wait(150);
      const L = await lvLuma().catch(() => null); if (!L) continue; y = L.y;
      if (y >= 30 && prev >= 0 && Math.abs(y - prev) < 10) break; prev = y;
    }
    B.log('élőkép kész: ' + (Date.now() - t0) + ' ms · fényesség ' + y);
  }
  /* exponálás előtt a fotó beállításai visszaállnak (az élőkép sötétebb lenne) – addig fehér „Mosolyt!” képernyő takar (derítőfénynek is jó) */
  function lvHold() {
    const lv = document.querySelector('.lv'); if (WEB() || !lv || lv.querySelector('.lv-hold')) return;
    const d = document.createElement('div'); d.className = 'lv-hold'; d.textContent = 'Mosolyt!'; lv.appendChild(d);
  }
  const lvUnfreeze = () => document.querySelectorAll('.lv-hold').forEach(x => x.remove());
  /* a visszaszámlálás végén: fehér képernyő + a fotó beállításainak visszaállítása, hogy utána azonnal exponáljon */
  function preShot() { if (WEB() || !S.lvAltOn || S.preShot) return; lvHold(); const t0 = Date.now(); S.preShot = lvAltOff().catch(() => {}).then(() => B.log('fotó-beállítás vissza: ' + (Date.now() - t0) + ' ms')); }
  function lvDetach(im) { clearTimeout(S.lvT); if (S.lvMj && im) { S.lvMj = false; im.onerror = null; im.removeAttribute('src'); } }
  async function liveOff() { lvDetach($('[data-lvimg]')); lvUnfreeze(); S.preShot = null; frameGuide(false); if (!WEB()) { await lvAltOff(); await B.liveStop(); } }
  function mockFrame() {
    const c = document.createElement('canvas'); c.width = 1500; c.height = 1000; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 1500, 1000); gr.addColorStop(0, '#2F4A7A'); gr.addColorStop(1, '#E8894A'); g.fillStyle = gr; g.fillRect(0, 0, 1500, 1000);
    g.fillStyle = '#fff'; g.font = '800 90px "Segoe UI",sans-serif'; g.textAlign = 'center'; g.fillText('PRÓBAMÓD', 750, 480); g.font = '400 44px "Segoe UI",sans-serif'; g.fillText(new Date().toLocaleTimeString('hu-HU'), 750, 560);
    return c.toDataURL('image/jpeg', 0.9);
  }
  /* egy fotó: D5300 → teljes felbontású JPG; próbamód → a webkamera / minta képkockája */
  async function snap() {
    if (WEB()) {
      const v = $('[data-video]'), c = document.createElement('canvas');
      if (S.stream && v.videoWidth) { c.width = v.videoWidth; c.height = v.videoHeight; const g = c.getContext('2d'); g.filter = evFilter(); g.drawImage(v, 0, 0); g.filter = 'none';   /* a mentett kép nem tükrözött (csak az élőkép) */ return c.toDataURL('image/jpeg', 0.92); }
      return mockFrame();
    }
    if (S.preShot) { await S.preShot; S.preShot = null; } else if (S.lvAltOn) { lvHold(); await lvAltOff(); }
    let r;
    /* 2026-12-03: egy exponálás legfeljebb 12 mp – utána újracsatlakozás (a keret 45 mp-ig várt, ha a hibaüzenet ugyanaz volt, mint az előző – fehér képernyőn fagyás) */
    const cap = () => Promise.race([call(B.capture), sleep(12000).then(() => { throw new Error('A kamera nem adott képet 12 mp alatt (fókusz?)'); })]);
    const lvWas = !!U().lvShoot;
    try { r = await cap(); }
    catch (e) {
      if (!B.camReset) throw e;
      /* 0.20.0: önjavítás – egyszer újracsatlakoztatjuk a kamerát és újra exponálunk */
      /* 2026-11-30: foglalt kamera („busy”) → nem indítjuk újra, csak várunk és újra exponálunk; különben újracsatlakozás.
         Az élőképet az újrapróbálás előtt NEM indítjuk (az élőkép-indítás és az exponálás ütközött: „Device is busy”) */
      /* 0.20.11: a fókuszhiba („Unable to focus”) nem kamera-összeomlás: a fényképező a következő próbára élesít – ilyenkor nem indítjuk újra a kamerakezelőt */
      const isBusy = /busy|foglalt|még tart|focus|fókusz/i.test(e.message);
      /* 2026-11-30: az élőképből exponálást nem minden gép tudja (Nikon D5100: „Invalid status”) → a beállítást kikapcsoljuk, és élőkép nélkül exponálunk */
      if (/invalid status/i.test(e.message) && U().lvShoot) {
        B.log('ez a fényképezőgép nem tud élőképből exponálni – „Exponálás élőképből” kikapcsolva');
        try { S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { lvShoot: false }) })); } catch (x) { /* */ }
        note('Ez a fényképezőgép nem tud élőképből exponálni – a beállítást kikapcsoltam.');
      }
      /* az élőkép-folyam leválasztása, hogy újracsatlakozás közben ne indítsa újra az élőképet (ütközött az exponálással) */
      lvDetach($('[data-lvimg]'));
      B.log('exponálási hiba – ' + (isBusy ? 'a kamera foglalt, újrapróbálás' : 'kamera újracsatlakoztatása') + ': ' + e.message); pose('Egy pillanat, a kamera újracsatlakozik…');
      const lvBad = /invalid status/i.test(e.message) && lvWas;   /* 2026-12-03: élőkép nélküli „Invalid status” (pl. az élőkép nem állt le, fókuszkeresés) → újracsatlakozás */   /* élőkép-exponálás elutasítva – nem kell újracsatlakozás */
      try {
        if (!isBusy && !lvBad) await call(B.camReset); await wait(isBusy ? 3000 : 2500);
        try { r = await cap(); }
        catch (e3) {
          /* 2026-12-02: a kamera másodszor is foglalt (Nikon: sikertelen élességállítás után) → újracsatlakozás és egy utolsó próba */
          if (!isBusy || !/busy|foglalt|még tart/i.test(e3.message)) throw e3;
          B.log('a kamera másodszor is foglalt – újracsatlakozás'); await call(B.camReset); await wait(2500); r = await cap();
        }
        B.log((isBusy ? 'várakozás' : 'újracsatlakozás') + ' után az exponálás sikerült');
      }
      catch (e2) {
        S.camBadAt = Date.now();
        const pr = B.procs ? await call(B.procs).catch(() => null) : null;
        if (pr && pr.list && pr.list.length) throw new Error('A fényképezőgépet más program fogja (' + pr.list.join(', ') + ') – zárd be: Kezelő → Áttekintés → Diagnosztika.');
        throw e2;
      } finally { pose(''); }
    }
    lsSet('cb_lastshot', Date.now()); S.camBadAt = 0; if (B.uiHold && !S.cfg.uiCanary) B.uiHold(Date.now() + 2 * 3600 * 1000).catch(() => {}); return r;
  }
  /* 2026-11-28: élőkép-beállítás (tükörreflexes gép) – a visszaszámlálás alatt világosabb ISO / záridő, hogy a vendég lássa magát;
     exponálás előtt visszaáll a fotó (vakus) beállítása. Alapból ki; a ☀ Kamera panelen kapcsolható. */
  /* 2026-11-30: élőkép-beállítás – U().lvCam = { aperture: 'open'|érték, shutterspeed, iso, whitebalance: 'auto'|érték } (üres = mint a fotón).
     A régi U().lvAlt szöveget ('open|1600|1/30|awb') is érti. A visszaszámlálás alatt / a Kamera panel Élőkép fülén él, exponálás előtt visszaáll a fotóé. */
  const fnum = s => { const m = /(\d+(?:[.,]\d+)?)/.exec(String(s || '')); return m ? Number(m[1].replace(',', '.')) : NaN; };
  const lvCfg = () => {
    const c = U().lvCam; if (c && typeof c === 'object') return c;
    const a = String(U().lvAlt || ''); if (!a) return {};
    const pa = a.split('|'), o = {}, r = pa.filter(x => x !== 'open' && x !== 'awb');
    if (pa.includes('open')) o.aperture = 'open'; if (pa.includes('awb')) o.whitebalance = 'auto'; if (r[0] && r[1]) { o.iso = r[0]; o.shutterspeed = r[1]; }
    return o;
  };
  const LV_KEYS = ['aperture', 'whitebalance', 'iso', 'shutterspeed'];
  const lvResolve = (k, want, L) => k === 'aperture' && want === 'open' ? (L.filter(o => !isNaN(fnum(o))).sort((a, b) => fnum(a) - fnum(b))[0] || '') : k === 'whitebalance' && want === 'auto' ? (L.find(o => /^auto|^awb|automatic/i.test(String(o))) || '') : want;
  async function lvAltOn() {
    const c = lvCfg(); if (WEB() || S.lvAltOn || !B.camProps || !B.camSet || !LV_KEYS.some(k => c[k])) return;
    await lvAltOff();   /* ha egy korábbi (pl. frissítés miatt félbemaradt) élőkép-beállítás maradt a gépen, előbb az álljon vissza */
    try {
      const P = await call(B.camProps) || {}, sv = {}, todo = [];
      /* 12-14: a fotó értéke a kezelő beállítása (camProps), nem a kamera pillanatnyi állapota – egy elbukott visszaállítás után a kamerán
         még az élőkép értéke (pl. ISO 100) volt, és a program azt jegyezte meg fotó-értéknek: onnantól minden kép sötét lett */
      const CP = U().camProps || {};
      for (const k of LV_KEYS) { const x = P[k] || {}, L = x.list || []; if (!c[k] || !x.cur) continue; const v = lvResolve(k, c[k], L); if (!v || !L.includes(v)) continue; const ph = CP[k] && L.includes(String(CP[k])) ? String(CP[k]) : x.cur; if (v === ph) continue; sv[k] = ph; if (v !== x.cur) todo.push([k, v]); }
      if (!Object.keys(sv).length) return;
      S.lvSaved = sv; lsSet('cb_lvsaved', sv); S.lvAltOn = true;
      for (const [k, v] of todo) await call(B.camSet, k, v);
    } catch (e) { B.log('élőkép-beállítás: ' + e.message); }
  }
  async function lvAltOff() {
    const sv0 = S.lvSaved || lsGet('cb_lvsaved', null); S.lvAltOn = false; if (!sv0 || !Object.keys(sv0).length) return;
    const CPx = U().camProps || {}, sv = Object.assign({}, sv0); Object.keys(sv).forEach(k => { if (CPx[k]) sv[k] = String(CPx[k]); });   /* 12-14: a kezelő beállítása az irányadó (a régi, hibásan mentett érték nem) */
    /* 12-14: a visszaállítás elbukhat (a kamera USB-n nem válaszol) – ilyenkor az élőkép ISO-jával (pl. 100) sötét kép készült.
       Kulcsonként legfeljebb 3 próba, utána visszaolvassuk a kamerából, és ha még mindig nem a fotó értéke, újra beállítjuk. */
    const setK = async k => { for (let a = 1; a <= 3; a++) { try { await call(B.camSet, k, sv[k]); return true; } catch (e) { B.log('fotó-beállítás vissza (' + k + ', ' + a + '. próba): ' + e.message); if (/nem válaszol|nem érhető el|nem csatlakozik/i.test(e.message)) S.camBadAt = Date.now(); await sleep(300); } } return false; };
    for (const k of LV_KEYS.slice().reverse()) if (sv[k]) await setK(k);
    if (B.camProps) {
      for (let a = 1; a <= 2; a++) {
        const P = await call(B.camProps).catch(() => null) || {}, bad = LV_KEYS.filter(k => sv[k] && P[k] && P[k].cur && String(P[k].cur) !== String(sv[k]));
        if (!bad.length) break;
        B.log('fotó-beállítás ellenőrzés: ' + bad.map(k => k + ' ' + P[k].cur + ' ≠ ' + sv[k]).join(', ') + ' – újra');
        for (const k of bad) await setK(k);
      }
    }
    S.lvSaved = null; lsSet('cb_lvsaved', null);
    await new Promise(r => setTimeout(r, 600));   /* 2026-11-28: a Canon a beállítás után még dolgozik – ne rögtön exponáljunk */
  }
  const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('A kép nem tölthető be')); i.src = src; });

  /* ---------- fotózás */
  /* megszakítás (✕ gomb / ESC) fotózás közben */
  class Cancel extends Error {}
  const chk = () => { if (S.cancel) throw new Cancel('megszakítva'); };
  const wait = async ms => { const end = Date.now() + ms; while (Date.now() < end) { chk(); await sleep(Math.min(100, end - Date.now())); } chk(); };
  function cancelRun() { if (S.scr === 'live' && S.busy) { S.cancel = true; $('[data-cd]').textContent = ''; } }
  /* ---------- fotózási módok (3. fázis) */
  const MODES = {
    photo: { name: 'Fotó', sub: 'klasszikus nyomat', ico: '<rect x="6" y="14" width="36" height="26" rx="5"/><circle cx="24" cy="27" r="7"/><path d="M17 14l3-5h8l3 5"/>' },
    glam: { name: 'Glam', sub: 'fekete-fehér, sztáros', ico: '<circle cx="24" cy="20" r="9"/><path d="M10 42c2-8 8-12 14-12s12 4 14 12"/><path d="M36 6l1.5 3.5L41 11l-3.5 1.5L36 16l-1.5-3.5L31 11l3.5-1.5z"/>' },
    group: { name: 'Csoportkép', sub: 'több idő beállni', ico: '<circle cx="16" cy="18" r="5"/><circle cx="32" cy="18" r="5"/><circle cx="24" cy="14" r="5"/><path d="M6 38c1-6 5-9 10-9M42 38c-1-6-5-9-10-9M14 40c1-7 5-10 10-10s9 3 10 10"/>' },
    gif: { name: 'GIF', sub: '4 kép, pörgetve', clip: true, ico: '<rect x="6" y="8" width="16" height="14" rx="3"/><rect x="26" y="8" width="16" height="14" rx="3"/><rect x="6" y="26" width="16" height="14" rx="3"/><rect x="26" y="26" width="16" height="14" rx="3"/>' },
    boom: { name: 'Boomerang', sub: 'oda-vissza mozdulat', clip: true, ico: '<path d="M8 24c0-8 6-12 12-12 8 0 8 24 16 24 6 0 8-6 8-12"/><path d="M40 16l4 8-8 1"/>' },
    video: { name: 'Videó', sub: 'rövid klip zenével', clip: true, ico: '<rect x="5" y="12" width="28" height="24" rx="5"/><path d="M33 21l10-6v18l-10-6z"/>' },
    slow: { name: 'Lassított', sub: 'slow motion', clip: true, ico: '<circle cx="24" cy="24" r="17"/><path d="M24 14v10l7 5"/>' },
    spin: { name: '360°', sub: 'forgó platform, lassítva', clip: true, ico: '<ellipse cx="24" cy="36" rx="17" ry="5"/><path d="M24 8v20M17 15l7-7 7 7"/><path d="M38 24a14 14 0 0 1-3 8"/>' },
    ai: { name: 'AI-kép', sub: 'rajzolt, stílusos változat', ico: '<path d="M10 38l4-12 18-18 8 8-18 18z"/><path d="M28 12l8 8"/><path d="M36 30l2 4 4 2-4 2-2 4-2-4-4-2 4-2z"/>' },
    aisticker: { name: 'AI matrica', sub: 'saját matricaív rólad', ico: '<rect x="8" y="5" width="32" height="38" rx="4"/><circle cx="18" cy="16" r="5"/><circle cx="31" cy="16" r="5"/><circle cx="18" cy="32" r="5"/><path d="M27 30l8 8M35 30l-8 8"/>' },
    aidraw: { name: 'AI-rajz', sub: 'élőben megrajzolva', ico: '<path d="M8 40c6-2 10-8 14-8s4 6 9 6 8-6 10-10"/><path d="M30 8l10 10-14 14-8 2 2-8z"/>' },
    greenbox: { name: 'Greenbox', sub: 'válassz hátteret', ico: '<rect x="6" y="8" width="36" height="30" rx="4"/><circle cx="24" cy="20" r="5"/><path d="M14 38c1-6 5-9 10-9s9 3 10 9"/><path d="M10 14h4M10 18h2"/>' },
    aibg: { name: 'AI háttér', sub: 'válassz hátteret', ico: '<rect x="6" y="8" width="36" height="30" rx="4"/><path d="M6 30l10-9 8 7 6-5 12 10"/><path d="M34 12l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5z"/>' },
    guestbook: { name: 'Videóüzenet', sub: 'jókívánság hanggal', clip: true, ico: '<rect x="18" y="6" width="12" height="22" rx="6"/><path d="M11 22c0 7 6 12 13 12s13-5 13-12M24 34v8M17 42h14"/>' }
  };
  const U = () => (S.cfg && S.cfg.ui) || {};
  const modeList = () => { const m = (U().modes || ['photo']).filter(k => MODES[k] && (k === 'aisticker' ? stkReady() : k === 'greenbox' ? gbReady() : k === 'aibg' ? aiBgReady() : (k !== 'ai' && k !== 'aidraw') || aiReady())); return m.length ? m : ['photo']; };
  const POSES = ['Mosolyt!', 'Most egy vicceset!', 'És egy utolsót – a legjobbat!', 'Még egyet!'];
  const svgIco = p => '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
  function modesScreen() {
    const L = modeList();
    $('[data-modes]').innerHTML = L.map(k => '<button type="button" class="mt" data-mode="' + k + '">' + svgIco(MODES[k].ico) + '<b>' + MODES[k].name + '</b><small>' + MODES[k].sub + '</small></button>').join('');
    $('[data-modes]').style.setProperty('--n', Math.min(4, L.length));
    show('modes');
    clearTimeout(S.idleT); S.idleT = setTimeout(() => { if (S.scr === 'modes') show('start'); }, 25000);
  }
  /* 2026-12-03: több sablonnál a vendég a kezdéskor választ keretet (a választás marad aktív a következő vendégig) */
  async function tplPick() {
    if (!S.sbs || S.sbs.list.length < 2) return true;
    const it = await Promise.all(S.sbs.list.map(async n => ({ n, loc: await kvGet(sbKey(n)).catch(() => null) })));
    const box = $('[data-tpls]');
    const pc = S.ptc && S.cfg.event && S.ptc.deal === S.cfg.event.deal ? S.ptc : null, pp = n => pc ? (n === 1 ? pc.t && pc.t.png : (pc.more[n - 2] || {}).png) : '';
    const it2 = it.filter(x => x.n === 1 || (x.loc && x.loc.png) || pp(x.n)); if (it2.length < 2) return true; /* a panelből törölt sablon helye ne maradjon „alap keret” csempeként */
    box.innerHTML = it2.map(x => { const src = (x.loc && x.loc.png) || pp(x.n) || (x.n === S.sbAct && S.tpl && S.tpl.img ? S.tpl.img.src : ''); return '<button type="button" class="mt tp' + (x.n === S.sbAct ? ' on' : '') + '" data-tpn="' + x.n + '">' + (src ? '<img alt="" src="' + src + '">' : '<i>alap keret</i>') + '<b>' + x.n + '. keret</b></button>'; }).join('');
    box.style.setProperty('--n', Math.min(4, it2.length));
    show('tpls'); clearTimeout(S.idleT); S.idleT = setTimeout(() => { if (S.scr === 'tpls') show('start'); }, 25000);
    const n = await new Promise(res => { box.onclick = e => { const b = e.target.closest('[data-tpn]'); if (b) res(Number(b.dataset.tpn)); }; });
    box.onclick = null; clearTimeout(S.idleT);
    if (n !== S.sbAct) { S.sbs.act = n; await kvSet('sbset:' + evKey(), S.sbs); await loadTemplate(true); modeInfo(); }
    return true;
  }
  async function startTap() {
    await tplPick();
    if (U().formBefore && B.guest && S.cfg.event && S.cfg.event.deal && !S.busy && formFields('before').length) { const d = await guestForm('before'); if (!d) { show('start'); return; } S.guestPre = d; }
    const L = modeList(); if (L.length > 1) modesScreen(); else run(L[0]);
  }

  /* glam: fekete-fehér, kontraszt, lágy bőr (elmosott réteg ráúsztatva) */
  /* ---------- 12-31: Greenbox – zöld háttér cseréje a gépen (élőképen is), AI nélkül */
  const gbList = async () => { if (!S.gbL) S.gbL = (await kvGet('gbbgs').catch(() => null)) || []; return S.gbL; };
  const gbReady = () => !!(S.gbL && S.gbL.length);
  /* kulcsolás: zöld-dominancia (g − max(r,b)) alapján átlátszóság, a zöld visszaverődés (spill) levágva; a háttér „cover” illesztéssel */
  function gbKey(src, bg, maxDim) {
    const sw = src.naturalWidth || src.videoWidth || src.width, sh = src.naturalHeight || src.videoHeight || src.height; if (!sw || !sh) return null;
    const k = Math.min(1, (maxDim || 3000) / Math.max(sw, sh)), W = Math.round(sw * k), H = Math.round(sh * k);
    const c = S.gbC && S.gbC.width === W && S.gbC.height === H && maxDim < 1000 ? S.gbC : document.createElement('canvas'); c.width = W; c.height = H; if (maxDim < 1000) S.gbC = c;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0, W, H);
    const fg = g.getImageData(0, 0, W, H), d = fg.data, tol = Number(U().gbTol) || 50, a0 = 50 - tol * 0.4, a1 = a0 + 35;
    let b = S.gbBd && S.gbBd.bg === bg && S.gbBd.W === W && S.gbBd.H === H ? S.gbBd.d : null;
    if (!b) { const bgc = document.createElement('canvas'); bgc.width = W; bgc.height = H; const bx = bgc.getContext('2d'); const bw = bg.naturalWidth, bh = bg.naturalHeight, bk = Math.max(W / bw, H / bh); bx.drawImage(bg, (W - bw * bk) / 2, (H - bh * bk) / 2, bw * bk, bh * bk); b = bx.getImageData(0, 0, W, H).data; S.gbBd = { bg, W, H, d: b }; }
    for (let i = 0; i < d.length; i += 4) { const r = d[i], gg = d[i + 1], bl = d[i + 2], m = Math.max(r, bl), e = gg - m; if (e <= a0) continue;
      const al = e >= a1 ? 0 : 1 - (e - a0) / (a1 - a0), ng = m; /* spill: a zöld legfeljebb a másik két csatorna szintje */
      d[i] = r * al + b[i] * (1 - al); d[i + 1] = ng * al + b[i + 1] * (1 - al); d[i + 2] = bl * al + b[i + 2] * (1 - al); }
    g.putImageData(fg, 0, 0); if (maxDim >= 1000) { let n = 0; for (let i = 1; i < d.length; i += 4 * 16) { const ii = i - 1; if (b[ii] === d[ii] && b[ii + 1] === d[ii + 1] && b[ii + 2] === d[ii + 2]) n++; } B.log('greenbox: a kép ~' + Math.round(n * 1600 / (d.length / 4)) + '%-a lett háttér (érzékenység ' + tol + ')' + (n * 16 < d.length / 4 / 50 ? ' – szinte nincs zöld a képen' : '')); }
    return c;
  }
  /* 12-31: AI háttér – a gépen futó háttéreltávolító (seg.js), zöld vászon nélkül; ugyanazokkal a háttérképekkel */
  const segImg = async (img, bg) => { try { const c = BoothSeg.compose(img, bg, 3000); if (c) return loadImg(c.toDataURL('image/jpeg', 0.93)); } catch (e) { B.log('háttércsere hiba: ' + e.message); } return img; };
  const gbKeyImg = async (img, bg) => { const c = gbKey(img, bg, 3000); return c ? loadImg(c.toDataURL('image/jpeg', 0.93)) : img; };
  function gbLiveOn() {
    const cv = $('[data-lvkey]'); if (!cv || !S.gbBg) return; cv.hidden = false; S.gbOn = true; let last = 0;
    let chkAt = 0, fixing = false;
    /* 12-31: ha a webkamera-folyam közben leállt és a gép újat nyitott, az élőkép átkapcsol rá (különben fekete maradna) */
    const keepAlive = async () => { if (fixing || !WEB()) return; const v = $('[data-video]'), live = S.stream && S.stream.getVideoTracks().some(x => x.readyState === 'live');
      if (live && v.srcObject === S.stream && !v.paused) return; fixing = true;
      try { const st = live ? S.stream : await webStream(); if (st && v.srcObject !== st) v.srcObject = st; await v.play().catch(() => {}); if (!live) B.log('greenbox-hangolás: a webkamera újranyitva'); } catch (x) { /* */ } finally { fixing = false; } };
    const tick = t => { if (!S.gbOn) return; if (t - chkAt > 1000) { chkAt = t; keepAlive(); } if (t - last > 70) { last = t; const v = $('[data-video]'), im = $('[data-lvimg]'), src = WEB() ? v : im;
      if (src && (src.naturalWidth || src.videoWidth)) { let c = null; try { c = S.mode === 'aibg' && !S.gbTune ? BoothSeg.compose(src, S.gbBg, 640) : gbKey(src, S.gbBg, 720); } catch (e) { c = null; } if (c) { if (cv.width !== c.width) { cv.width = c.width; cv.height = c.height; } cv.getContext('2d').drawImage(c, 0, 0); } } }
      requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  function gbLiveOff() { S.gbOn = false; const cv = $('[data-lvkey]'); if (cv) cv.hidden = true; }
  async function gbPick() {
    const L = await gbList(); if (!L.length) return null;
    const imgs = await Promise.all(L.map(x => loadImg(x.b).catch(() => null)));
    if (L.length === 1) return imgs[0];
    /* 12-31: lapozható rács – oldalanként 6 (álló kijelzőn 2×3, fekvőn 3×2); a fájlnév eleji dátum nem látszik */
    const box = $('[data-bgs]'), nav = $('[data-bgnav]'), PG = 6, pages = Math.ceil(L.length / PG); let pg = 0;
    const lbl = (x, i) => (String(x.n || '').replace(/^[\d\s._-]{6,}/, '').replace(/[_-]+/g, ' ').trim() || ('Háttér ' + (i + 1)));
    const draw = () => { box.innerHTML = L.slice(pg * PG, pg * PG + PG).map((x, j) => { const i = pg * PG + j; return '<button type="button" data-bgn="' + i + '"><img alt="" src="' + x.b + '"><b>' + esc(lbl(x, i)) + '</b></button>'; }).join('');
      nav.hidden = pages < 2; $('[data-bgdots]').innerHTML = Array.from({ length: pages }, (_, k) => '<i' + (k === pg ? ' class="on"' : '') + '></i>').join('');
      nav.querySelector('[data-bgpg="-1"]').disabled = pg === 0; nav.querySelector('[data-bgpg="1"]').disabled = pg >= pages - 1; };
    draw(); show('bgs'); clearTimeout(S.idleT);
    const arm = res => { clearTimeout(S.idleT); S.idleT = setTimeout(() => res(-1), 25000); };
    const i = await new Promise(res => { S.gbRes = res; arm(res);
      box.onclick = e => { const b2 = e.target.closest('[data-bgn]'); if (b2) res(Number(b2.dataset.bgn)); };
      nav.onclick = e => { const b2 = e.target.closest('[data-bgpg]'); if (!b2 || b2.disabled) return; pg = Math.max(0, Math.min(pages - 1, pg + Number(b2.dataset.bgpg))); draw(); arm(res); };
      let x0 = null; box.onpointerdown = e => { x0 = e.clientX; }; box.onpointerup = e => { if (x0 == null) return; const dx = e.clientX - x0; x0 = null; if (Math.abs(dx) > 60 && pages > 1) { const np = Math.max(0, Math.min(pages - 1, pg + (dx < 0 ? 1 : -1))); if (np !== pg) { pg = np; draw(); arm(res); } } }; });
    S.gbRes = null; box.onclick = null; nav.onclick = null; box.onpointerdown = box.onpointerup = null; clearTimeout(S.idleT); return i >= 0 ? imgs[i] : null;
  }
  setTimeout(() => gbList().catch(() => {}), 0);
  /* az AI háttér motorja előre betöltődik (és első alkalommal letöltődik), ha a mód be van kapcsolva – így a vendégnek nem kell várnia */
  setInterval(() => { if (window.BoothSeg && !BoothSeg.ready() && !S.segLoading && (U().modes || []).includes('aibg') && navigator.onLine !== false) { S.segLoading = true; BoothSeg.load().then(() => B.log('háttércsere: motor betöltve')).catch(e => { if (S.segErr !== e.message) B.log('háttércsere: ' + e.message); S.segErr = e.message; }).finally(() => { S.segLoading = false; }); } }, 20000);
  $('[data-gbtol]').addEventListener('input', e => { const v = Number(e.target.value) || 50; $('[data-gbtolv]').textContent = v; S.cfg.ui = Object.assign({}, U(), { gbTol: v }); });
  $('[data-gbtbgs]').addEventListener('click', e => { const b2 = e.target.closest('[data-gbti]'); if (!b2 || !S.gbTune) return; S.gbBg = S.gbTune.imgs[Number(b2.dataset.gbti)]; S.gbBd = null; document.querySelectorAll('[data-gbti]').forEach(x => x.classList.toggle('on', x === b2)); });
  async function gbSettings() {
    const L = await gbList(), box = $('[data-gblist]'); if (!box) return;
    box.innerHTML = L.length ? L.map((x, i) => '<span class="gb-th"><img alt="" src="' + x.b + '"><small>' + esc(x.n) + '</small><button type="button" data-act="gbdel" data-i="' + i + '" title="Törlés">×</button></span>').join('') : '<small class="st-up">Még nincs háttérkép.</small>';
  }
  async function glamify(img) {
    const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    g.filter = 'grayscale(1) contrast(1.18) brightness(1.06)'; g.drawImage(img, 0, 0);
    g.globalAlpha = 0.38; g.filter = 'grayscale(1) blur(' + Math.max(2, Math.round(w / 420)) + 'px) brightness(1.1)'; g.drawImage(img, 0, 0);
    g.globalAlpha = 1; g.filter = 'none';
    const vg = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.75); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.35)'); g.fillStyle = vg; g.fillRect(0, 0, w, h);
    return loadImg(c.toDataURL('image/jpeg', 0.93));
  }
  async function countdown(sec, prep, noFlash) {
    for (let k = sec; k > 0; k--) { $('[data-cd]').textContent = k; if (prep && k === 1) { await wait(650); preShot(); await wait(350); } else await wait(1000); }
    $('[data-cd]').textContent = ''; chk();
    if (!noFlash) flashNow();
  }
  const flashNow = () => { const f = $('[data-flash]'); f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); };
  const pose = t => { const p = $('[data-pose]'); if (U().getReady === false) t = ''; p.textContent = t || ''; p.hidden = !t; };
  const cdNext = () => Number(U().cdNext) || Number(S.cfg.countdown) || 3;
  const cdSec = mode => { const b = Number(S.cfg.countdown) || 3; return mode === 'group' ? Math.max(b, Number(U().groupCd) || 6) : mode === 'spin' ? Math.max(b, Number(U().spinCd) || 5) : b; };
  /* 2026-12-04: elforgatott (álló) kamera – a kész fotót a beállított szöggel forgatjuk; az élőképet CSS forgatja (.lv[data-rot]) */
  const camRot = () => Number(U().camRot) || 0;
  /* a JPEG EXIF-tájolása fokban (a fényképező a saját helyzetérzékelője szerint beírja; a betöltés ezt már alkalmazza) */
  function exifDeg(src) {
    try {
      if (!/^data:image\/jpe?g;base64,/i.test(src)) return 0;
      const b = atob(src.slice(src.indexOf(',') + 1, src.indexOf(',') + 1 + 87384)), u = i => b.charCodeAt(i) & 255;
      for (let i = 2; i < b.length - 10;) {
        if (u(i) !== 0xFF) return 0; const m = u(i + 1), len = (u(i + 2) << 8) | u(i + 3);
        if (m === 0xE1 && b.substr(i + 4, 4) === 'Exif') {
          const t = i + 10, le = b.substr(t, 2) === 'II', r16 = o => le ? u(o) | (u(o + 1) << 8) : (u(o) << 8) | u(o + 1), r32 = o => le ? (u(o) | (u(o + 1) << 8) | (u(o + 2) << 16)) + u(o + 3) * 16777216 : u(o) * 16777216 + ((u(o + 1) << 16) | (u(o + 2) << 8) | u(o + 3));
          const ifd = t + r32(t + 4), n = r16(ifd);
          for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; if (r16(e) === 0x0112) { const o = r16(e + 8); return o === 6 ? 90 : o === 8 ? 270 : o === 3 ? 180 : 0; } }
          return 0;
        }
        if (m === 0xDA) return 0; i += 2 + len;
      }
    } catch (e) { /* */ }
    return 0;
  }
  /* 2026-12-07: a DSLR-fotó adatai a naplóba (minőségi hibák kereséséhez): pixelméret, fájlméret és a kamera EXIF-adatai */
  function exifInfo(src) {
    const o = {};
    try {
      if (!/^data:image\/jpe?g;base64,/i.test(src)) return o;
      const b = atob(src.slice(src.indexOf(',') + 1, src.indexOf(',') + 1 + 87384)), u = i => b.charCodeAt(i) & 255;
      for (let i = 2; i < b.length - 10;) {
        if (u(i) !== 0xFF) return o; const m = u(i + 1), len = (u(i + 2) << 8) | u(i + 3);
        if (m === 0xE1 && b.substr(i + 4, 4) === 'Exif') {
          const t = i + 10, le = b.substr(t, 2) === 'II', r16 = x => le ? u(x) | (u(x + 1) << 8) : (u(x) << 8) | u(x + 1), r32 = x => le ? (u(x) | (u(x + 1) << 8) | (u(x + 2) << 16)) + u(x + 3) * 16777216 : u(x) * 16777216 + ((u(x + 1) << 16) | (u(x + 2) << 8) | u(x + 3));
          const s16 = x => { const q = r16(x); return q > 32767 ? q - 65536 : q; }, s32 = x => { const q = r32(x); return q > 2147483647 ? q - 4294967296 : q; };
          /* törtszám: RATIONAL (5) / SRATIONAL (10) az adatterületen; egyes programok két rövid számként (3 / 8) helyben írják */
          const rat = (ty, v) => { let n, d; if (ty === 5 || ty === 10) { const x = t + r32(v); n = ty === 10 ? s32(x) : r32(x); d = ty === 10 ? s32(x + 4) : r32(x + 4); } else { n = ty === 8 ? s16(v) : r16(v); d = ty === 8 ? s16(v + 2) : r16(v + 2); } return d ? n / d : 0; }, str = (x, c) => b.substr(c > 4 ? t + x : 0, c).replace(/\0.*$/, '').trim();
          const walk = (ifd, fn) => { const n = r16(ifd); for (let k = 0; k < n; k++) { const e = ifd + 2 + k * 12; fn(r16(e), r16(e + 2), r32(e + 4), e + 8); } };
          let sub = 0;
          walk(t + r32(t + 4), (tag, ty, cnt, v) => { if (tag === 0x0110) o.model = str(r32(v), cnt); if (tag === 0x8769) sub = r32(v); });
          if (sub) walk(t + sub, (tag, ty, cnt, v) => {
            if (tag === 0x829A) { const x = rat(ty, v); o.exp = x >= 1 ? x + ' s' : x ? '1/' + Math.round(1 / x) : ''; }
            if (tag === 0x829D) o.f = 'f/' + rat(ty, v).toFixed(1);
            if (tag === 0x8827) o.iso = r16(v);
            if (tag === 0x9204) o.ev = rat(ty, v).toFixed(1);
            if (tag === 0x9209) o.flash = r16(v) & 1 ? 'igen' : 'nem';
          });
          return o;
        }
        if (m === 0xDA) return o; i += 2 + len;
      }
    } catch (e) { /* */ }
    return o;
  }
  /* ---------- 12-11: expozíció- és fehéregyensúly-őr – az ELKÉSZÜLT képet méri (nem a gép beállításait).
     Referencia: a Kamera panelen egy jó próbakép („Legyen ez a referencia”), különben a fényesség 125-ös célértéke.
     2 egymás utáni, 25%-nál jobban eltérő kép → jelzés a kezdőképernyőn + értesítés a panelbe (óránként egyszer);
     ha be van kapcsolva (alap: be), DSLR-nél ISO-korrekció (legfeljebb ±2 fényérték a mentetthez képest), a fehéregyensúlyt a képen javítja. */
  const XG = { y: [], c: [], fixes: 0 }; S.wbWarn = '';
  function imgStats(img) {
    const W = 160, H = Math.max(1, Math.round(160 * img.naturalHeight / Math.max(1, img.naturalWidth))), c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'); g.drawImage(img, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data;
    let ys = 0, yn = 0, R = 0, G = 0, Bb = 0, cn = 0, hot = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
      if (x > W * 0.2 && x < W * 0.8 && y > H * 0.15 && y < H * 0.85) { ys += l; yn++; if (l > 248) hot++; }   /* a középső rész (az emberek) számít; hot = kiégett */
      if (l > 30 && l < 230) { R += d[i]; G += d[i + 1]; Bb += d[i + 2]; cn++; }
    }
    return { y: Math.round(ys / Math.max(1, yn)), hot: Math.round(hot * 100 / Math.max(1, yn)), rg: cn ? +(R / Math.max(1, G)).toFixed(3) : 1, bg: cn ? +(Bb / Math.max(1, G)).toFixed(3) : 1 };
  }
  /* 12-11 17:25: élesben rossz irányba állított (más háttér / fény, mint a referenciáé) – az automatikus korrekció KIKAPCSOLVA, csak jelez */
  const expoAuto = () => false;
  /* 12-11: a jobb alsó ☀ Kamera panelen is kapcsolható (ugyanaz a beállítás, mint a Kezelő → Kamera fülön) */
  document.addEventListener('change', async e => {
    if (!e.target.matches || !e.target.matches('[data-expoauto]')) return;
    const on = e.target.checked;
    try { S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { expoAuto: on }) })); const u = $('#u-expoAuto'); if (u) u.checked = on; B.log('expozíció-őr: automatikus korrekció ' + (on ? 'bekapcsolva' : 'kikapcsolva') + ' (Kamera panel)'); }
    catch (x) { e.target.checked = !on; }
  });
  setInterval(() => { const c = document.querySelector('[data-expoauto]'); if (c && document.activeElement !== c) c.checked = expoAuto(); }, 2000);
  function expoReport(kind, txt, st, ref) {
    if (Date.now() - (XG['rep' + kind] || 0) < 3600e3) return; XG['rep' + kind] = Date.now();
    const key = String((S.cfg || {}).boothKey || ''); if (!key) return;
    fetch(DIAG_URL.replace(/\/diag$/, '/expo'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Booth-Key': key }, body: JSON.stringify({ kind, txt, y: st.y, ref: ref, auto: expoAuto(), event: S.cfg.event ? { deal: S.cfg.event.deal || 0, title: S.cfg.event.title || '' } : null }) }).catch(() => {});
  }
  async function expoIso(ratio) {
    if (WEB() || !B.camProps || !B.camSet) return '';
    const P = await call(B.camProps), iso = P && P.iso; if (!iso || !iso.list || !iso.list.length) return '';
    const curS = photoIsoCur(P), cur = parseFloat(curS); if (!(cur > 0)) return ''; XG.iso = cur;
    const base = parseFloat((U().camProps || {}).iso) || cur, lo = 50, hi = Math.min(Math.max(base * 4, 400), 1600); /* 12-11: 1600 fölé nem – onnan a vaku kell; lefelé nincs határ (kiégett kép) */
    const want = Math.max(lo, Math.min(hi, cur * ratio));
    const L = iso.list.map(v => [v, parseFloat(v)]).filter(x => x[1] > 0).sort((a, b) => Math.abs(Math.log(a[1] / want)) - Math.abs(Math.log(b[1] / want)));
    if (!L.length || L[0][1] === cur) return '';
    const was = curS; await photoIsoSet(L[0][0]); XG.fixes++; XG.iso = L[0][1];
    B.log('expozíció-őr: ISO ' + was + ' → ' + L[0][0] + ' (automatikus korrekció)');
    return 'ISO ' + was + ' → ' + L[0][0];
  }
  /* 12-11: a FOTÓ ISO-ja – ha épp az élőkép-beállítás van a gépen (visszaszámlálás, ☀ panel Élőkép fül), a félretett fotóérték számít;
     állításkor azt írjuk át (exponálás előtt az áll vissza), az élőkép-beállításhoz nem nyúlunk. Mentés: U().camProps.iso */
  function photoIsoCur(P) { const ci = (U().camProps || {}).iso; return S.lvAltOn && (ci || (S.lvSaved && S.lvSaved.iso)) ? String(ci || S.lvSaved.iso) : String((P && P.iso && P.iso.cur) || ''); }
  async function photoIsoSet(v) {
    if (S.lvAltOn && S.lvSaved && S.lvSaved.iso) { S.lvSaved.iso = v; lsSet('cb_lvsaved', S.lvSaved); }
    else await call(B.camSet, 'iso', v);
    S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { camProps: Object.assign({}, U().camProps || {}, { iso: v }) }) }));
  }
  /* 12-11: kézi expozíció a panelből (harmad fényérték): DSLR-nél az ISO-t lépteti és elmenti, webkamerán a kép világosságát tolja el */
  async function expoManual(st) {
    if (!st) return;
    if (WEB()) {
      const o = Math.max(-9, Math.min(9, (U().expoOfs || 0) + st));
      S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { expoOfs: o }) }));
      B.log('a panel kérte: expozíció ' + (st > 0 ? '+' : '') + st + '/3 → webkamera ' + (o > 0 ? '+' : '') + o + '/3'); return;
    }
    if (!B.camProps || !B.camSet) return;
    const P = await call(B.camProps), iso = P && P.iso; if (!iso || !iso.list || !iso.list.length) { B.log('kézi expozíció: az ISO nem állítható'); return; }
    const curS = photoIsoCur(P), cur = parseFloat(curS); if (!(cur > 0)) return;
    const want = cur * Math.pow(2, st / 3), L = iso.list.map(v => [v, parseFloat(v)]).filter(x => x[1] > 0);
    let pick = L.slice().sort((a, b) => Math.abs(Math.log(a[1] / want)) - Math.abs(Math.log(b[1] / want)))[0];
    if (pick && pick[1] === cur) { const i = L.findIndex(x => x[1] === cur), j = Math.max(0, Math.min(L.length - 1, i + Math.sign(st))); pick = L[j]; }   /* ha a lista csak egész lépéses, legalább egyet lép */
    if (!pick || pick[1] === cur) { B.log('kézi expozíció: az ISO a határon van (' + curS + ')'); return; }
    await photoIsoSet(pick[0]); XG.iso = pick[1]; XG.manUntil = Date.now() + 30 * 60000; XG.y = [];   /* 12-11: a kézi állítás után 30 percig nincs automatikus ISO-korrekció */
    B.log('a panel kérte: expozíció ' + (st > 0 ? '+' : '') + st + '/3 → fotó ISO ' + curS + ' → ' + pick[0] + (S.lvAltOn ? ' (az élőkép-beállítás közben, exponáláskor lép életbe)' : ''));
  }
  /* szín- (kr, kb szorzó) és tónuskorrekció (gamma) egy menetben, táblázattal */
  function wbFix(img, kr, kb, gm, gain) {
    const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
    const D = g.getImageData(0, 0, c.width, c.height), d = D.data, T = new Uint8ClampedArray(256), gg = gm || 1, k = gain || 1;
    for (let v = 0; v < 256; v++) T[v] = Math.round(255 * Math.min(1, Math.pow(v / 255, gg) * k));
    for (let i = 0; i < d.length; i += 4) { d[i] = T[Math.min(255, d[i] * kr) | 0]; d[i + 1] = T[d[i + 1]]; d[i + 2] = T[Math.min(255, d[i + 2] * kb) | 0]; }
    g.putImageData(D, 0, 0); return loadImg(c.toDataURL('image/jpeg', 0.95));
  }
  async function expoGuard(img) {
    /* 12-11: a referencia központi (panel → Szelfigépek → Expozíció-referencia), a gép a jelentkezéskor kapja */
    const st = imgStats(img), ref = S.xref !== undefined ? S.xref : lsGet('cb_xref', null), refY = ref && ref.y > 0 ? ref.y : 125;
    const dev = st.y / refY - 1;
    /* 12-11: webkamerás gépen a javított kép számít – ha a javítás rendbe hozza, nincs figyelmeztetés (és a régi eltűnik) */
    let gm = 1;
    if (expoAuto() && WEB() && Math.abs(dev) > 0.10 && st.y > 8 && st.y < 247) gm = Math.max(0.45, Math.min(1.6, Math.log(refY / 255) / Math.log(st.y / 255)));
    /* 12-11 18:21: a háttér miatt a mérés pontatlan – csak durva eltérés (>60% vagy >15% kiégett) számít hibának */
    const yEff = gm !== 1 ? 255 * Math.pow(st.y / 255, gm) : st.y, devE = yEff / refY - 1, bad = (Math.abs(devE) > 0.6 || (devE > 0 && st.hot > 15)) ? Math.sign(devE) : 0;
    XG.y.push(bad); if (XG.y.length > 2) XG.y.shift();
    let note = '';
    /* 12-11: nagy eltérésnél (>50% vagy >8% kiégett) már az első kép után lép, és nagyobbat */
    const big = bad && (Math.abs(devE) > 0.5 || (bad > 0 && st.hot > 8));
    if (big || (XG.y.length === 2 && XG.y[0] && XG.y[0] === XG.y[1])) {
      const dark = bad < 0, pct = Math.round(Math.abs(dev) * 100);
      /* kiégett képnél az átlag alábecsüli a túlexponálást: erősebb kitevő + kiégett arányában további lépés */
      const ratio = dark ? Math.pow(refY / Math.max(1, st.y), 2.2) : Math.max(1 / 16, Math.pow(refY / Math.max(1, st.y), 3) * Math.pow(2, -Math.min(1.5, st.hot / 20)));
      const manual = Date.now() < (XG.manUntil || 0);
      let fix = ''; if (expoAuto() && !WEB() && !manual) { try { fix = await expoIso(ratio); } catch (e) { B.log('expozíció-őr ISO: ' + e.message); } }
      if (expoAuto() && WEB()) fix = 'a képek világosságát a program igazítja';
      /* 12-11: ha az ISO már elérte az 1600-at, és a kép még mindig sötét: a vaku fényerejét kell emelni */
      const isoTop = dark && !fix && XG.iso >= 1600;
      note = 'A képek ' + (dark ? 'túl sötétek' : 'túl világosak') + ' (' + pct + '%-kal a referencia ' + (dark ? 'alatt' : 'felett') + ')' + (manual ? ' – kézi beállítás van (a panelből), az automatika ' + Math.ceil((XG.manUntil - Date.now()) / 60000) + ' percig nem állít' : isoTop ? ' – az ISO már ' + XG.iso + ': emeld a vaku fényerejét!' : fix ? ' – automatikusan javítva: ' + fix : ' – kezelő: ☀ Kamera panel, ' + (dark ? 'emeld az ISO-t / nézd meg a vakut' : 'csökkentsd az ISO-t'));
      S.expoWarn = note; B.log('expozíció-őr: ' + note + ' · fényesség ' + st.y + ' / ref ' + refY + ' · kiégett ' + st.hot + '%');
      expoReport('expo', note, st, refY); XG.y = [];
      if (S.scr === 'start') warnings();
    } else if (!bad && XG.y.every(x => !x) && S.expoWarn) { S.expoWarn = ''; B.log('expozíció-őr: rendben, a figyelmeztetés megszűnt'); }
    /* webkamerás gépen nincs ISO – a képet magát igazítjuk (gm fent: gamma 0,45–1,6, csak 10%-nál nagyobb eltérésnél) */
    let kr = 1, kb = 1;
    /* fehéregyensúly – csak elmentett referenciával (a háttér színe rendezvényenként más) */
    if (false && ref && ref.rg > 0 && ref.bg > 0) {   /* 12-11 18:21: a színjelzés kikapcsolva – a háttér színe (pl. arany) tévesen eltérésnek számított */
      const dr = st.rg / ref.rg - 1, db = st.bg / ref.bg - 1;
      if (expoAuto() && Math.max(Math.abs(dr), Math.abs(db)) > 0.08) { kr = Math.max(0.8, Math.min(1.25, ref.rg / st.rg)); kb = Math.max(0.8, Math.min(1.25, ref.bg / st.bg)); }
      const cbad = Math.max(Math.abs(st.rg * kr / ref.rg - 1), Math.abs(st.bg * kb / ref.bg - 1)) > 0.15;   /* a javítás után maradt eltérés számít */
      XG.c.push(cbad ? 1 : 0); if (XG.c.length > 2) XG.c.shift();
      if (XG.c.length === 2 && XG.c[0] && XG.c[1]) {
        const w = 'A képek színe eltér a referenciától (' + (dr > db ? 'pirosas / sárgás' : 'kékes') + ')' + (expoAuto() ? ' – a program a képeken automatikusan javítja' : ' – kezelő: ☀ Kamera panel, fehéregyensúly');
        S.wbWarn = w; B.log('fehéregyensúly-őr: ' + w + ' · R/G ' + st.rg + ' (ref ' + ref.rg + '), B/G ' + st.bg + ' (ref ' + ref.bg + ')'); expoReport('wb', w, st, refY); XG.c = [];
        if (S.scr === 'start') warnings();
      } else if (!cbad && XG.c.every(x => !x) && S.wbWarn) { S.wbWarn = ''; B.log('fehéregyensúly-őr: rendben, a figyelmeztetés megszűnt'); }
    }
    const man = WEB() && U().expoOfs ? Math.pow(2, U().expoOfs / 3) : 1;   /* 12-11: kézi eltolás a panelből (webkamera) */
    if (gm !== 1 || kr !== 1 || kb !== 1 || man !== 1) { if (gm !== 1) B.log('expozíció-őr: tónuskorrekció a képen (fényesség ' + st.y + ' → kb. ' + refY + ')'); return wbFix(img, kr, kb, gm, man); }
    return img;
  }
  function shotLog(img) {
    try {
      const s = img.src || '', kb = Math.round((s.length - s.indexOf(',') - 1) * 3 / 4 / 1024), x = exifInfo(s);
      B.log('fotó: ' + img.naturalWidth + '×' + img.naturalHeight + ' px, ' + kb + ' kB' + (x.model ? ' · ' + x.model : '') + (x.iso ? ' · ISO ' + x.iso : '') + (x.exp ? ' · ' + x.exp : '') + (x.f ? ' · ' + x.f : '') + (x.ev && x.ev !== '0.0' ? ' · ' + x.ev + ' EV' : '') + (x.flash ? ' · vaku: ' + x.flash : ''));
    } catch (e) { /* */ }
  }
  async function rotImg(img) {
    /* 12-04: a fényképező EXIF-forgatását a betöltés már elvégezte – csak a hiányzó részt forgatjuk (különben kétszer fordult) */
    const r = WEB() ? 0 : (camRot() - exifDeg(img.src) + 360) % 360; if (!r) return img;
    const w = img.naturalWidth, h = img.naturalHeight, q = r % 180 !== 0, c = document.createElement('canvas'); c.width = q ? h : w; c.height = q ? w : h;
    const g = c.getContext('2d'); g.translate(c.width / 2, c.height / 2); g.rotate(r * Math.PI / 180); g.drawImage(img, -w / 2, -h / 2);
    return loadImg(c.toDataURL('image/jpeg', 0.95));
  }
  async function shoot(mode) {
    const img0 = await loadImg(await snap()); if (!WEB()) shotLog(img0); let img = await rotImg(img0); chk();
    img = await expoGuard(img).catch(e => { B.log('expozíció-őr: ' + e.message); return img; });
    B.saveShot(img.src);
    return mode === 'glam' ? glamify(img) : mode === 'greenbox' && S.gbBg ? gbKeyImg(img, S.gbBg) : mode === 'aibg' && S.gbBg ? segImg(img, S.gbBg) : img;
  }
  async function run(mode) {
    if (S.busy) return; S.busy = true; S.shots = []; S.cancel = false; clearTimeout(S.idleT);
    mode = MODES[mode] ? mode : modeList()[0]; S.mode = mode; B.log('fotózás: ' + mode + ' (választható: ' + modeList().join(', ') + ')');
    if (mode === 'ai' || mode === 'aidraw') { S.busy = false; return runAi(mode === 'aidraw'); }
    if (mode === 'aisticker') { S.busy = false; return runAiSticker(); }
    if (mode === 'greenbox' || mode === 'aibg') { const bg = await gbPick(); if (!bg) { S.busy = false; show('start'); return; } S.gbBg = bg;
      if (mode === 'aibg' && !BoothSeg.ready()) { busy('Pillanat, indul a háttércsere…'); try { await BoothSeg.load(t => { $('[data-busyt]').textContent = 'Első indítás – ' + t; }); } catch (e) { S.busy = false; show('start'); err('Háttércsere: ' + e.message); return; } } }
    if (MODES[mode].clip) { S.busy = false; return runClip(mode); }
    const n = S.tpl ? S.tpl.shots : (Number(S.cfg.shots) >= 3 ? 3 : 1), take = n === 1 && U().bestOf ? 3 : n;
    try {
      show('live'); await liveOn(); if (mode === 'greenbox' || mode === 'aibg') gbLiveOn();
      const pool = [];
      for (let i = 0; i < take; i++) {
        $('[data-shotno]').textContent = take > 1 ? (i + 1) + ' / ' + take : '';
        pose(i === 0 ? (take > 1 ? 'Készülj: ' + take + ' fotó jön!' : mode === 'group' ? 'Mindenki beférjen a képbe!' : mode === 'glam' ? 'Glam fotó – nézz a kamerába!' : 'Mosolyt!') : POSES[i === take - 1 ? 2 : (i - 1) % 2]);
        /* 12-14: a 3-2-1 után „Mosolyogj!”, amíg a gép exponál (DSLR-en 1–3 mp); a villanás akkor jön, amikor a kép tényleg elkészült */
        await countdown(i ? cdNext() : cdSec(mode), true, true); pose('Mosolyogj!');
        pool.push(await shoot(mode)); flashNow(); pose('');
        if (i < take - 1) { await lvAltOn().catch(() => {}); if (!WEB()) { const im2 = $('[data-lvimg]'); await B.liveStop().catch(() => {}); await call(B.liveStart).catch(() => {}); im2.classList.add('lv-wait');   /* 12-03: exponáláskor a kamera leállítja az élőképet, de a program „futónak” hitte → a 2. képnél befagyott; ezért leállít + újraindít */ lvAttach(im2, () => S.scr === 'live'); await lvReady(); im2.classList.remove('lv-wait'); } lvUnfreeze(); }   /* 2026-11-30: a következő képhez újra az élőkép-beállítás */
      }
      gbLiveOff(); await liveOff();
      S.pool = pool; S.pick = take > n; S.shots = S.pick ? [pool[0]] : pool.slice();
      review();
    } catch (e) {
      /* 2026-12-02: a foglalt kamera az élőkép-leállításra nem felelt → a képernyő az élőképen ragadt („kifagyott”); legfeljebb 3 mp-et várunk */
      gbLiveOff(); await Promise.race([liveOff().catch(() => {}), sleep(3000)]);
      $('[data-cd]').textContent = ''; $('[data-shotno]').textContent = ''; pose('');
      show('start'); S.guestPre = null;
      if (!(e instanceof Cancel)) err(e.message);
    } finally { S.busy = false; S.cancel = false; }
  }
  /* m12: egy kép újrafotózása a csíkban */
  async function retake(i) {
    if (S.busy) return; S.busy = true; S.cancel = false; clearTimeout(S.idleT); clearTimeout(S.saveT);
    try {
      show('live'); await liveOn(); if (S.mode === 'greenbox' || S.mode === 'aibg') gbLiveOn(); $('[data-shotno]').textContent = (i + 1) + '. kép újra'; pose('Még egyszer!');
      await countdown(Number(S.cfg.countdown) || 3, true); pose('');
      const img = await shoot(S.mode); gbLiveOff(); await liveOff();
      S.pool[i] = img; S.shots[i] = img; S.retakes = (S.retakes || 0) + 1;
      review(true);
    } catch (e) { await Promise.race([liveOff().catch(() => {}), sleep(3000)]); pose(''); show('review'); if (!(e instanceof Cancel)) err(e.message); idle(); }
    finally { S.busy = false; S.cancel = false; $('[data-shotno]').textContent = ''; }
  }
  function thumbs() {
    const el = $('[data-thumbs]'), canRe = U().retake !== false && !S.pick && S.pool && S.pool.length > 1 && (S.retakes || 0) < 3;
    if (!S.pick && !canRe) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = '<p>' + (S.pick ? 'Válaszd ki a kedvenced!' : 'Nem tetszik egy kép? Koppints rá, és újrafotózzuk.') + '</p><div>' +
      S.pool.map((im, i) => '<button type="button" data-th="' + i + '"' + (S.pick && S.shots[0] === im ? ' class="on"' : '') + '><img alt="" src="' + im.src + '">' + (S.pick ? '' : '<span>↻</span>') + '</button>').join('') + '</div>';
  }
  $('[data-thumbs]').addEventListener('click', e => {
    const b = e.target.closest('[data-th]'); if (!b) return; const i = Number(b.dataset.th);
    if (S.pick) { S.shots = [S.pool[i]]; review(true); } else retake(i);
  });
  /* a kész kép mentése (helyben + háttérfeltöltés). Ha még cserélhető (választás / újrafotózás), csak kilépéskor vagy 12 mp nyugalom után. */
  /* a panelből jött sablonnál nincs csík-jelölés: akkor csík, ha a fotóablakok bal és jobb fele pontosan ismétlik egymást */
  function dupHalves(t) {
    const W = t.img && (t.img.naturalWidth || t.img.width), H = t.img && (t.img.naturalHeight || t.img.height), h = t.holes || [];
    if (!W || H <= W || h.length < 2 || h.length % 2) return false;
    const L = h.filter(r => r[0] + r[2] <= W / 2 + 2), R = h.filter(r => r[0] >= W / 2 - 2), e = W * 0.02;
    return L.length * 2 === h.length && R.length === L.length && L.every(a => R.some(b => Math.abs(b[0] - a[0] - W / 2) < e && Math.abs(b[1] - a[1]) < e && Math.abs(b[2] - a[2]) < e && Math.abs(b[3] - a[3]) < e));
  }
  async function commit() {
    clearTimeout(S.saveT); const p = S.pending; if (!p) return; S.pending = null;
    try { S.lastFile = await call(B.keep, p.ev.ev, p.ev.deal || 0, p.ev.date || '', p.photo, p.data, p.meta); } catch (e) { err('A kép mentése nem sikerült: ' + e.message); return; }
    /* kérdőív a fotózás előtt: most küldjük be, a kész fotóhoz kötve */
    if (S.guestPre) { const d = S.guestPre; S.guestPre = null; submitGuest(d, p.photo, !!d.email && !!U().shareEmail).catch(e => B.log('vendégadat: ' + e.message)); }
  }
  async function review(again) {
    drawBtns(false);
    const cv = $('[data-out]'), vo = $('[data-outv]');
    vo.hidden = true; vo.removeAttribute('src'); cv.hidden = false;
    BoothCompose.compose(cv, S.shots, { title: S.cfg.title || 'EventCrazy', date: today(), tpl: S.tpl });
    if (noKey()) wmark(cv);   /* 12-20: érvényes gépkulcs nélkül vízjeles (nyomat és galéria) */
    $('[data-printui]').hidden = false; $('[data-stickerbtn]').hidden = !U().sticker;
    if (!again) { S.copies = Number(S.cfg.copies) || 1; S.retakes = 0; }
    $('[data-cpn]').textContent = S.copies;
    thumbs(); show('review');
    const ev = S.cfg.event;
    shareButtons();
    if (!again) { S.lastPhoto = await call(B.newTok, 10); $('[data-qrbox]').hidden = true; if (qrOn() && (S.cfg.boothKey || lanActive())) showQr($('[data-qrbox]'), $('[data-qr]'), ev.ev, S.lastPhoto); }
    /* 2026-12-03: 2×6"-os csíknál a lapon két egyforma csík van – a galériába (és a QR-hoz) elég az egyik fele */
    let gcv = cv; if (S.tpl && (S.tpl.strip || dupHalves(S.tpl))) { const land = cv.width > cv.height, w = land ? cv.width : cv.width / 2, h = land ? cv.height / 2 : cv.height; gcv = document.createElement('canvas'); gcv.width = Math.round(w); gcv.height = Math.round(h); gcv.getContext('2d').drawImage(cv, 0, 0); }
    S.pending = { ev, photo: S.lastPhoto, data: gcv.toDataURL('image/jpeg', 0.92), meta: {} };
    const changeable = S.pick || (S.pool && S.pool.length > 1);
    if (changeable && !lanActive()) { clearTimeout(S.saveT); S.saveT = setTimeout(commit, 12000); } else await commit();
    if (S.cfg.autoPrint && !again && !changeable) { print(); return; }
    idle();
  }

  /* ---------- mozgóképes módok */
  async function runClip(mode) {
    if (S.busy) return; S.busy = true; S.cancel = false;
    const C = window.BoothClips, v = $('[data-video]'), opt = { text: (S.cfg.event && S.cfg.event.title) || '', sub: today() };
    const rec = $('[data-rec]'), bar = $('[data-recbar]'), stopB = $('[data-act=recstop]');
    let stopFn = null; S.recStop = false;
    const tick = (p, stop) => { bar.style.transform = 'scaleX(' + Math.min(1, p) + ')'; if (stop) stopFn = stop; if ((S.cancel || S.recStop) && stopFn) stopFn(); };
    try {
      if (!WEB()) throw new Error('A mozgóképes módokhoz webkamera kell (Beállítások → Kamera).');
      if (!window.MediaRecorder || !C) throw new Error('Ezen a gépen nem készíthető videó.');
      show('live'); await liveOn();
      if (!v.videoWidth) throw new Error('A kamera nem ad képet.');
      if (mode !== 'guestbook' && U().music) { const m = await kvGet('music').catch(() => null); if (m && m.blob) opt.music = m.blob; }
      let out;
      if (mode === 'gif') {
        const list = [];
        for (let i = 0; i < 4; i++) {
          $('[data-shotno]').textContent = (i + 1) + ' / 4'; pose(i ? POSES[i % 2] : 'Négy kép jön egymás után!');
          await countdown(i ? Math.min(2, cdNext()) : cdSec(mode)); pose('');
          const fr = await C.frames(v, 1, 1); list.push(fr[0]); chk();
        }
        $('[data-shotno]').textContent = '';
        busy('Készül a GIF…'); out = await C.render(list, C.seqStills(4, 15, 2), 15, Object.assign({ onTick: busyBar, tpl: S.tpl }, opt));
      } else if (mode === 'boom' || mode === 'slow') {
        pose(mode === 'boom' ? 'Mozogj! Integess, ugorj, koccints!' : 'Valami látványosat!'); await countdown(cdSec(mode)); pose('');
        rec.hidden = false;
        const fr = await C.frames(v, mode === 'boom' ? 1600 : 3000, mode === 'boom' ? 24 : 30, p => tick(p)); chk();
        rec.hidden = true;
        busy(mode === 'boom' ? 'Készül a boomerang…' : 'Készül a lassított videó…');
        out = await C.render(fr, mode === 'boom' ? C.seqBoom(fr.length, 2) : C.seqRamp(fr.length), mode === 'boom' ? 24 : 30, Object.assign({ onTick: busyBar, tpl: S.tpl }, opt));
      } else if (mode === 'spin') {
        /* 360°: külön kamera is lehet (a karon); álló 9:16; normál → lassítva → visszatekerés */
        const sid = U().spinCam, vert = U().spinVertical !== false;
        if (sid && sid !== S.cfg.camId) {
          try { S.spinStream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: sid }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
          catch (e) { throw new Error('A 360° kamera nem indul (' + (e.message || e.name) + ').'); }
          v.srcObject = S.spinStream; await v.play().catch(() => {}); await sleep(300); frameGuide(true);
        }
        const sec = Math.max(4, Math.min(20, Number(U().spinSec) || 8));
        pose('Mindenki fel a platformra – indulunk!'); await countdown(cdSec(mode)); pose('');
        rec.hidden = false;
        const fr = await C.captureJpeg(v, sec * 1000, 30, { vertical: vert }, p => tick(p)); chk();
        rec.hidden = true;
        if (S.spinStream) { S.spinStream.getTracks().forEach(t => t.stop()); S.spinStream = null; v.srcObject = S.stream; }
        if (!fr.blobs.length) throw new Error('A kamera nem adott képet.');
        busy('Készül a 360°-os videó…');
        out = await C.renderJpeg(fr.blobs, C.seqSpin(fr.blobs.length), 30, Object.assign({ onTick: busyBar, w: fr.w, h: fr.h }, opt));
      } else {
        const gb = mode === 'guestbook', sec = gb ? (Number(U().gbSec) || 30) : (Number(U().videoSec) || 10);
        pose(gb ? 'Mondd el a jókívánságaidat! (' + sec + ' mp)' : 'Indul a felvétel – ' + sec + ' mp'); await countdown(cdSec(mode)); pose('');
        rec.hidden = false; stopB.hidden = !gb;
        out = await C.live(v, sec * 1000, Object.assign({ mic: gb, onTick: tick }, opt));
        rec.hidden = true; stopB.hidden = true; chk();
      }
      await liveOff();
      S.clip = out; await reviewClip(mode);
    } catch (e) {
      await liveOff().catch(() => {});
      rec.hidden = true; stopB.hidden = true; $('[data-cd]').textContent = ''; $('[data-shotno]').textContent = ''; pose('');
      if (S.spinStream) { S.spinStream.getTracks().forEach(t => t.stop()); S.spinStream = null; v.srcObject = S.stream; }
      show('start'); S.guestPre = null;
      if (!(e instanceof Cancel)) err(e.message);
    } finally { S.busy = false; S.cancel = false; }
  }
  const busy = t => { show('busy'); $('[data-busyt]').textContent = t; busyBar(0); };
  const busyBar = p => { const b = $('[data-busybar]'); b.hidden = !(p > 0); b.firstElementChild.style.transform = 'scaleX(' + Math.min(1, p) + ')'; };
  async function reviewClip(mode) {
    drawBtns(false);
    const cv = $('[data-out]'), vo = $('[data-outv]');
    cv.hidden = true; vo.hidden = false; vo.src = URL.createObjectURL(S.clip.blob); vo.muted = mode !== 'guestbook'; vo.play().catch(() => {});
    $('[data-printui]').hidden = true; $('[data-thumbs]').hidden = true; S.pool = null; S.pick = false; shareButtons();
    $('[data-qrbox]').hidden = true; show('review');
    const ev = S.cfg.event; S.lastPhoto = await call(B.newTok, 10);
    if (qrOn() && (S.cfg.boothKey || lanActive())) showQr($('[data-qrbox]'), $('[data-qr]'), ev.ev, S.lastPhoto);
    S.pending = { ev, photo: S.lastPhoto, data: await window.BoothClips.blobToDataUrl(S.clip.blob), meta: { poster: S.clip.poster, kind: mode === 'guestbook' ? 'guestbook' : 'video' } };
    await commit();
    idle();
  }
  function idle() {
    clearTimeout(S.idleT); let left = Number(S.cfg.reviewSec) || 25;
    const t = () => { if (S.scr !== 'review') return; $('[data-rvt]').textContent = 'Vissza a kezdéshez ' + left + ' mp múlva'; if (left-- <= 0) { show('start'); return; } S.idleT = setTimeout(t, 1000); };
    t();
  }
  /* ---------- beállítások (PIN) */
  let pinBuf = '';
  function openSettings(then) {
    S.pinThen = then || null;
    pinBuf = ''; $('[data-pin]').textContent = ''; $('[data-pinbox]').hidden = false; $('[data-form]').hidden = true; show('settings');
    if (U().pinOff) { $('[data-pinbox]').hidden = true; $('[data-form]').hidden = false; tab('ov'); fillForm().then(preflight).catch(e => err(e.message)); }
  }
  async function fillForm() {
    aiSelRender();
    const f = $('[data-form]'), c = S.cfg;
    ['camera', 'dccUrl', 'shots', 'countdown', 'copies', 'reviewSec', 'camRes'].forEach(k => { f.elements[k].value = c[k]; });
    f.elements.autoPrint.checked = !!c.autoPrint; f.elements.mirror.checked = c.mirror !== false; f.elements.pin.value = '';
    /* a D5300 (digiCamControl) csak Windowson; Macen csak a webkamera választható */
    f.elements.camera.querySelector('option[value=dcc]').disabled = !!c.mac;
    /* webkamerák listája (a nevek csak engedély után látszanak) */
    /* 2026-12-09: a gépkulcs és a verzió azonnal – eddig a kameraindítás után töltődtek be, és ha az elhúzódott (Surface Pro),
       a közben beírt gépkulcsot visszaírta üresre, a build-szám pedig nem jelent meg */
    f.elements.boothKey.value = c.boothKey || '';
    $('[data-ver2]').textContent = 'program v' + c.version + (c.mac ? ' · Mac' : '') + (c.mock ? ' · próbamód' : '');
    if (B.uiInfo) B.uiInfo().then(r => { if (r && r.ok) $('[data-ver2]').textContent += ' · build ' + r.v.v + (r.v.online ? ' (online)' : ''); });
    let cams = [];
    try { if (WEB()) await Promise.race([webStream().catch(() => null), sleep(5000)]); cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch (e) { cams = []; }
    $('[data-spincam]').innerHTML = '<option value="">(ugyanaz, mint a fotózásnál)</option>' + cams.map((d, i) => '<option value="' + d.deviceId.replace(/"/g, '&quot;') + '">' + (d.label || ('Kamera ' + (i + 1))).replace(/</g, '&lt;') + '</option>').join('');
    f.elements.camId.innerHTML = '<option value="">(az első / beépített kamera)</option>' + cams.map((d, i) => '<option value="' + d.deviceId.replace(/"/g, '&quot;') + '"' + (d.deviceId === c.camId ? ' selected' : '') + '>' + (d.label || ('Kamera ' + (i + 1))).replace(/</g, '&lt;') + '</option>').join('');
    camFormRows();
    if (!f.elements.boothKey.value) f.elements.boothKey.value = c.boothKey || '';
    const d0 = (c.event && c.event.date) || new Date().toISOString().slice(0, 10);
    $('[data-evdate]').value = d0; S.evList = null;
    $('[data-evlist]').innerHTML = '<p class="st-msg">' + esc(c.event ? 'Most: ' + c.event.title : '') + '</p>';
    $('[data-upst]').textContent = await upStatus();
    preDraw(); tplInfo(); screenForm(); uiForm(); musicInfo();
    await prForm();
    projForm(); keyInfo();
  }
  document.querySelector('.pad').innerHTML = '1 2 3 4 5 6 7 8 9 ⌫ 0 ✓'.split(' ').map(k => '<button type="button" data-k="' + k + '">' + k + '</button>').join('');
  /* a PIN a képernyő-billentyűzetről és a gép billentyűzetéről is (számok, numerikus billentyűzet, Backspace, Enter) */
  document.querySelector('.pad').addEventListener('click', e => { const k = e.target.dataset.k; if (k) pinKey(k); });
  async function pinKey(k) {
    if (k === '⌫') pinBuf = pinBuf.slice(0, -1);
    else if (k === '✓') { if (pinBuf === String(S.cfg.pin)) { $('[data-pinbox]').hidden = true; $('[data-form]').hidden = false; tab('ov'); await fillForm(); preflight(); } else { pinBuf = ''; err('Hibás PIN'); } }
    else if (pinBuf.length < 8) pinBuf += k;
    $('[data-pin]').textContent = '•'.repeat(pinBuf.length);
  }
  document.addEventListener('click', async e => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'print') print();
    else if (act === 'updcheck') { updCheck(); }
    else if (act === 'updgo') { updGo(); }
    else if (act === 'drawplay') { drawPlay(); }
    else if (act === 'drawqr') { drawQrToggle(); }
    else if (act === 'again') { clearTimeout(S.idleT); await commit(); run(S.mode); }
    else if (act === 'recstop') { S.recStop = true; }
    else if (act === 'keycap') { S.keyCap = true; keyInfo(); }
    else if (act === 'camread') { camRead(); }
    else if (act === 'evshot') { evShot(); }
    else if (act === 'evback') { evBack(); }
    else if (act === 'aiyes') { aiDone(true); }
    else if (act === 'aino') { aiDone(false); }
    else if (act === 'sticker') { stickerPrint(); }
    else if (act === 'stknew' || act === 'stkdel') {
      const loc = lsGet('cb_stp_loc', []), msg = $('[data-stkmsg]');
      if (act === 'stknew') { const nm = $('#u-stkNm').value.trim().slice(0, 40), pr = $('#u-aiStkCustom').value.trim().slice(0, 6000); if (!nm || !pr) { msg.textContent = !nm ? 'Adj nevet a témának.' : 'Írd be a téma leírását.'; return; } const k = 'l' + Date.now().toString(36); loc.push({ k, label: nm, prompt: pr }); lsSet('cb_stp_loc', loc); S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { aiStkTheme: k, aiStkCustom: '' }) })); $('#u-aiStkCustom').value = ''; $('#u-stkNm').value = ''; msg.textContent = '„' + nm + '” elmentve ezen a gépen.'; }
      else { const k = $('#u-aiStkTheme').value; lsSet('cb_stp_loc', loc.filter(x => x.k !== k)); S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { aiStkTheme: 'emoji' }) })); msg.textContent = 'Törölve.'; }
      stkThemeForm();
    }
    else if (act === 'stickertest') { const keep = S.cfg.ui; S.cfg.ui = uiCollect(); $('[data-stmsg]').textContent = 'Próba-ív indul…'; try { await stickerOut(S.shots && S.shots.length ? S.shots : [await loadImg(mockFrame())]); $('[data-stmsg]').textContent = 'Próba-ív elküldve.'; await prForm(); } catch (x) { $('[data-stmsg]').textContent = x.message; } finally { S.cfg.ui = keep; } }
    else if (act === 'camapply') {
      const vals = {}; document.querySelectorAll('[data-cp]').forEach(x => { if (x.value.trim()) vals[x.dataset.cp] = x.value.trim(); });
      if (!Object.keys(vals).length) { $('[data-stmsg]').textContent = 'Előbb olvasd be a kamerát, és válassz értéket.'; return; }
      const r = await camApply(vals);
      /* csak a kamera által elfogadott értékeket mentjük – ezeket állítja vissza induláskor */
      try { S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { camProps: Object.assign({}, U().camProps || {}, r.good) }) })); } catch (x) { $('[data-stmsg]').textContent = x.message; return; }
      $('[data-stmsg]').textContent = r.errs.length ? r.errs.join(' · ') + (Object.keys(r.good).length ? ' – a többi beállítás mentve.' : '') : 'Kamerabeállítások alkalmazva és mentve.';
    }
    else if (act === 'keyclear') { try { const u = Object.assign({}, U()); delete u.startKey; S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: u })); keyInfo(); $('[data-stmsg]').textContent = 'Indítógomb: alapértelmezés (szóköz / Enter).'; } catch (x) { $('[data-stmsg]').textContent = x.message; } }
    else if (act === 'pjopen') { window.open(a.dataset.url, '_blank'); }
    else if (act === 'email') { emailFlow(); }
    else if (act === 'phemail') { clearTimeout(S.idleT); const d = await guestForm('send'); if (!d) { show('photo'); return; } show('busy'); $('[data-busyt]').textContent = 'Küldés…'; try { await submitGuest(d, S.lastPhoto, true); $('[data-busyt]').textContent = navigator.onLine ? 'Elküldtük! Pár percen belül megérkezik (nézd meg a Promóciók mappát is).' : 'Rögzítettük! Amint lesz internet, elküldjük.'; await sleep(2500); } catch (e) { err(e.message); } show('photo'); }
    else if (act === 'airdrop') { airdrop(); }
    else if (act === 'gfsend') { if (GF) gfSend(); }
    else if (act === 'gfcancel') { gfDone(null); }
    else if (act === 'roll') { paperSet(a.dataset.name, Number($('#u-paperRoll').value) || ROLL()); await prForm(); $('[data-stmsg]').textContent = 'Új tekercs: ' + a.dataset.name + ' – ' + (Number($('#u-paperRoll').value) || ROLL()) + ' lap.'; }
    else if (act === 'prprefs') { $('[data-stmsg]').textContent = 'A nyomtató beállításai megnyílnak (a Windows ablaka a program mögött is lehet)…'; try { await call(B.printPrefs, a.dataset.name); } catch (x) { $('[data-stmsg]').textContent = 'Nem nyitható meg: ' + x.message; } }
    else if (act === 'testprint') { const keep = S.cfg.ui; S.cfg.ui = uiCollect(); $('[data-stmsg]').textContent = 'Próbanyomat indul…'; try { await testPrint(a.dataset.name); $('[data-stmsg]').textContent = 'Próbanyomat elküldve: ' + a.dataset.name + '.'; await prForm(); } catch (x) { $('[data-stmsg]').textContent = x.message; } finally { S.cfg.ui = keep; } }
    else if (act === 'clrreset') { Object.values(CLR).forEach(id => { $('#' + id).value = 0; }); clrLbl(); }
    else if (act === 'pfre') { preflight(); }
    /* 12-10: segítségkérés – a panel értesíti az irodát (csengő + Pumble), ők Chrome Távoli asztallal rácsatlakoznak; a napló is felmegy */
    else if (act === 'help') {
      /* az Electron nem támogatja a window.prompt-ot (null-t ad) – megjegyzés nélkül, azonnal küldjük */
      const note = '';
      const b = document.querySelector('[data-act="help"]'); if (b) { b.disabled = true; b.textContent = 'Küldés…'; }
      try {
        const c = S.cfg || {}, key = String(c.boothKey || '');
        if (!key) throw new Error('Nincs gépkulcs – a gép nem tud jelezni a panelnek.');
        /* 0.20.15-től: a gép felkészül a távoli csatlakozásra (Chrome Távoli asztal szolgáltatás indítása, nincs „mindig felül”) */
        let crd = '', hostId = ''; if (B.remoteReady) { try { const rr = await call(B.remoteReady); crd = rr.crd || ''; hostId = rr.hostId || ''; } catch (x) { crd = 'nem ellenőrizhető'; } } else crd = 'a program régi (0.20.15 előtti) – nem ellenőrizhető';
        diagSoon('segítségkérés');
        const r = await fetch(DIAG_URL.replace(/\/diag$/, '/help'), { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Booth-Key': key }, body: JSON.stringify({ note: String(note || '').slice(0, 300), crd, hostId, scr: S.scr, event: c.event ? { deal: c.event.deal || 0, title: c.event.title || '' } : null }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.message || ('HTTP ' + r.status));
        B.log('segítségkérés elküldve' + (note ? ': ' + note : ''));
        $('[data-stmsg]').textContent = /^nincs telep|^nem fut/.test(crd) ? 'Elküldve, de a Chrome Távoli asztal ' + crd + ' ezen a gépen – hívd fel az irodát.' : 'Elküldve – az iroda értesítést kapott, és távolról rá tud csatlakozni a gépre (távoli asztal: ' + (crd || '?') + '). Hagyd bekapcsolva és netre kötve.';
      } catch (e) { $('[data-stmsg]').textContent = 'A segítségkérés nem ment el: ' + e.message + ' – hívd fel az irodát.'; }
      finally { if (b) { b.disabled = false; b.textContent = '🆘 Segítséget kérek'; } }
    }
    else if (act === 'picopen') { if (!B.picOpen) { err('Ehhez új program kell (0.20.18) – Program frissítése.'); return; } try { await call(B.picOpen); } catch (e) { err('A mappa nem nyitható meg: ' + e.message); } }
    else if (act === 'picpick' || act === 'picdef') {
      if (!B.picPick) { err('Ehhez új program kell (0.20.18) – Program frissítése.'); return; }
      if (evLive() && !await ask('Rendezvény közben?', 'A mentési hely váltása rendezvény alatt nem ajánlott: az eddigi képek a régi helyen maradnak, az újak az új helyre mennek.', [['y', 'Mégis módosítom', 'del'], ['', 'Mégse', 'ghost']])) return;
      try { const d = await call(B.picPick, act === 'picdef'); if (d) { S.cfg.picRoot = act === 'picdef' ? '' : d; note('Mentési hely: ' + d); } } catch (e) { err('Ebbe a mappába nem lehet menteni: ' + e.message); }
      picInfo();
    }
    else if (act === 'oldpics') {
      /* 0.20.7: a 30 napnál régebbi rendezvények képei véglegesen törlődnek a gépről (a még fel nem töltöttek maradnak; a felhős galéria marad) */
      if (!B.oldPics) return;
      const m = $('[data-oldmsg]'); m.textContent = 'Számolás…';
      try {
        const r = await call(B.oldPics, 30, false);
        if (!r.n) { m.textContent = 'Nincs 30 napnál régebbi, már feltöltött rendezvény a gépen.'; return; }
        const gb = (r.size / 1e9).toFixed(1).replace('.', ',');
        m.textContent = '';
        if (await ask('Régi képek végleges törlése', r.n + ' mappa · ' + r.files + ' fájl · ' + gb + ' GB szabadul fel. A 30 napnál régebbi rendezvények képei VÉGLEGESEN törlődnek erről a gépről (nem a Lomtárba). A felhős galéria megmarad, a még fel nem töltött képekhez nem nyúl.', [['del', 'Végleges törlés', 'del'], ['', 'Mégse', 'ghost']]) !== 'del') return;
        m.textContent = 'Törlés…';
        const x = await call(B.oldPics, 30, true);
        m.textContent = 'Kész: ' + (x.size / 1e9).toFixed(1).replace('.', ',') + ' GB felszabadult.';
        preflight(true);
      } catch (e) { m.textContent = 'Nem sikerült: ' + e.message; }
    }
    else if (act === 'diagrun') { diagRun(); }
    else if (act === 'uiback') {
      if (!B.uiRollback) { err('Ehhez a 0.20-as vagy újabb program kell (Program frissítése).'); }
      else if (await ask('Előző build', 'Visszaállítsam az előző buildet? A gép ezt használja, amíg nem jön újabb.', [['ok', 'Visszaállítom', 'pri'], [null, 'Mégse', 'ghost']]) === 'ok') { try { if (B.uiHold) await call(B.uiHold, Date.now() + 2 * 3600 * 1000).catch(() => {}); await call(B.uiRollback); } catch (e) { err(e.message); } }
    }
    else if (act === 'fstoggle') { const r = await B.fullscreen(); if (r && r.ok) $('[data-stmsg]').textContent = r.v ? 'Teljes képernyő bekapcsolva.' : 'Ablakos nézet.'; fsSync(); }
    else if (act === 'standby') { standby(); }
    else if (act === 'musicclear') { await kvSet('music', null); musicInfo(); $('[data-stmsg]').textContent = 'Zene törölve.'; }
    else if (act === 'defaults') { if (!window.confirm('Visszaállítod a fotózási, nyomtatási és mód-beállításokat az alapértékekre? (A gépkulcs, a PIN, a rendezvény és a kamera marad.)')) return; try { S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { countdown: 3, shots: 1, copies: 1, autoPrint: false, reviewSec: 25, mirror: true, ui: {} })); await fillForm(); $('[data-stmsg]').textContent = 'Alapértékek visszaállítva.'; } catch (x) { $('[data-stmsg]').textContent = x.message; } }
    else if (act === 'done') { clearTimeout(S.idleT); show('start'); }
    else if (act === 'close') { if (S.cfgDirty) { const sb = $('[data-act=save]'); if (sb) { B.log('kezelő: a nem mentett beállítások mentése (Fotózás indítása)'); sb.click(); } } show('start'); if (!S.stream) initCam(); if (S.fsWas) { S.fsWas = false; B.fullscreen(true).then(() => setTimeout(fsSync, 300)).catch(() => {}); } }   /* 12-04: a Menü előtti teljes képernyő visszaáll (álló tükrön a tálca ott maradt) */
    else if (act === 'quit') { quitAsk(); } /* a panel tudja: szándékos kilépés, nem kiesés */
    else if (act === 'cancel') { cancelRun(); }
    else if (act === 'scsave') { const sc = (await kvGet('screen')) || {}; sc.t1 = $('#sc-t1').value.trim(); sc.t2 = $('#sc-t2').value.trim(); sc.brand = $('#sc-brand').value.trim(); sc.logo = $('#sc-logo').checked; sc.xmas = $('#sc-xmas').checked; sc.color = $('#sc-color').value; await kvSet('screen', sc); await screenForm(); $('[data-stmsg]').textContent = 'Kezdőképernyő mentve.'; }
    else if (act === 'bgclear') { const sc = (await kvGet('screen')) || {}; delete sc.bg; await kvSet('screen', sc); await screenForm(); $('[data-stmsg]').textContent = 'Háttér törölve.'; }
    else if (act === 'tpledit') { const e = S.cfg.event; if (!e || !e.deal) { $('[data-stmsg]').textContent = 'Előbb válassz rendezvényt (deal), és mentsd el.'; return; } window.open('https://eventcrazy.hu/crazy-panel/?szelfigep=1#sablon:' + e.deal, '_blank', 'width=1400,height=900'); S.tplEditing = true; $('[data-stmsg]').textContent = 'A panel Sablonkészítője új ablakban nyílt meg. A „Mentés a szelfigéphez” után magától visszatér ide (vagy a jobb felső „Vissza a szelfigéphez” gombbal).'; }
    else if (act === 'tplreload') { S.cfg.event && (S.cfg.event.template = true); await loadTemplate(); tplInfo(); modeInfo(); $('[data-stmsg]').textContent = S.tpl && /^a gépen/.test(S.tplName) ? 'A gépen szerkesztett sablon van használatban – a panel sablonjához: Sablonszerkesztő → Vissza a panel sablonjára.' : S.tpl ? 'Sablon frissítve (' + S.tpl.shots + ' fotó).' : 'Ehhez a rendezvényhez nincs sablon – az alap keret marad.'; }
    else if (act === 'presave') { const n = $('#pre-name').value.trim(); if (!n) { $('[data-stmsg]').textContent = 'Adj nevet a sablonnak.'; return; } const L = preLoad(), cfg = {}; PRE_KEYS.forEach(k => { cfg[k] = S.cfg[k]; }); const ev = S.cfg.event && S.cfg.event.deal ? S.cfg.event : null; const i = L.findIndex(p => p.name === n); const p = { name: n, cfg, event: ev, at: Date.now() }; if (i >= 0) L[i] = p; else L.push(p); preStore(L); $('#pre-name').value = ''; preDraw(); $('[data-stmsg]').textContent = '„' + n + '” elmentve.'; }
    else if (act === 'export') { const cfg = {}; EXP_KEYS.forEach(k => { cfg[k] = S.cfg[k]; }); const blob = new Blob([JSON.stringify({ crazyBooth: 1, at: new Date().toISOString(), cfg, presets: preLoad() }, null, 2)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'crazy-booth-beallitasok.json'; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); $('[data-stmsg]').textContent = 'Exportálva.'; }
    else if (act === 'gallery') { gallery(); }
    else if (act === 'gbtune') { const L = await gbList(); if (!L.length) { $('[data-gbmsg]').textContent = 'Előbb adj hozzá legalább egy háttérképet.'; return; }
      const imgs = await Promise.all(L.map(x => loadImg(x.b).catch(() => null))); S.gbTune = { imgs, tol0: Number(U().gbTol) || 50 }; S.gbBg = imgs[0]; S.gbBd = null;
      const t = $('[data-gbtol]'); t.value = S.gbTune.tol0; $('[data-gbtolv]').textContent = t.value;
      $('[data-gbtbgs]').innerHTML = L.map((x, i) => '<button type="button" data-gbti="' + i + '"' + (i ? '' : ' class="on"') + '><img alt="" src="' + x.b + '"></button>').join('');
      clearTimeout(S.idleT); show('live'); pose(''); $('[data-cd]').textContent = ''; $('[data-shotno]').textContent = ''; $('[data-gbtune]').hidden = false;
      try { await liveOn(); gbLiveOn(); } catch (x) { $('[data-gbtune]').hidden = true; show('settings'); $('[data-gbmsg]').textContent = 'Élőkép: ' + x.message; } }
    else if (act === 'gbtdone' || act === 'gbtcancel') { const v = Number($('[data-gbtol]').value) || 50, tn = S.gbTune; $('[data-gbtune]').hidden = true; gbLiveOff(); await liveOff().catch(() => {});
      S.cfg.ui = Object.assign({}, U(), { gbTol: act === 'gbtdone' ? v : (tn ? tn.tol0 : v) }); S.gbTune = null; S.gbBg = null; S.gbBd = null;
      if (act === 'gbtdone') { try { S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { gbTol: v }) })); $('#u-gbTol').value = v; $('[data-gbmsg]').textContent = 'Greenbox érzékenység mentve: ' + v + '.'; } catch (x) { $('[data-gbmsg]').textContent = x.message; } }
      show('settings'); }
    else if (act === 'gbdel') { const L = await gbList(); L.splice(Number(a.dataset.i), 1); await kvSet('gbbgs', L); S.gbL = L; await gbSettings(); }
    else if (act === 'pxcheck') { const m = $('[data-pxmsg]'); m.hidden = false; m.textContent = 'PixCut keresése…'; try { const r = await window.PixCut.check(); m.textContent = (r.ok ? '✓ ' : '⚠ ') + 'Liene PixCut S1' + (r.model ? ' (' + r.model + ')' : '') + ': ' + r.msg; const ps = $('[data-pxst]'); if (ps) { ps.textContent = '· ' + r.msg + (r.model ? ' (' + r.model + ')' : ''); ps.className = r.ok ? 'pr-ok' : 'pr-bad'; } B.log('pixcut-ellenőrzés: ' + m.textContent); } catch (e) { m.textContent = '✗ ' + e.message; const ps = $('[data-pxst]'); if (ps) { ps.textContent = '· ' + e.message; ps.className = 'pr-bad'; } B.log('pixcut-ellenőrzés: ' + e.message); } }
    else if (act === 'phprev' || act === 'phnext') { phStep(act === 'phprev' ? -1 : 1); }
    else if (act === 'sboff') { tpEdit(); }
    else if (act === 'tslot') { S.sbs.act = Number(a.dataset.tslot); await kvSet('sbset:' + evKey(), S.sbs); await loadTemplate(); tplInfo(); modeInfo(); note('Aktív: ' + S.sbs.act + '. sablon' + (S.tpl ? ' (' + S.tpl.shots + ' fotó)' : '') + '.'); }
    else if (act === 'tslotx') {
      const n = Number(a.dataset.tslotx);
      if (!await ask(n + '. sablon törlése?', 'Ez a sablon végleg törlődik erről a gépről. A rendezvény többi sablonja megmarad.', [['y', 'Törlés', 'del'], ['', 'Mégse', 'ghost']])) return;
      await kvSet(sbKey(n), undefined); S.sbs.list = S.sbs.list.filter(x => x !== n); if (S.sbs.act === n) S.sbs.act = S.sbs.list[0];
      await kvSet('sbset:' + evKey(), S.sbs); await loadTemplate(); tplInfo(); modeInfo(); note(n + '. sablon törölve.');
    }
    else if (act === 'sbclose') { show('settings'); tplInfo(); }
    else if (act === 'sbreset') {
      const ok = await ask('Vissza a panel sablonjára?', 'A gépen szerkesztett sablon törlődik erről a gépről, és újra a panelben mentett sablon lesz érvényes (ha van).', [['y', 'Igen, vissza a panel sablonjára', 'del'], ['', 'Mégse', 'ghost']]);
      if (!ok) return;
      await kvSet(sbKey(), undefined); await loadTemplate(); tplInfo(); modeInfo(); $('[data-sbreset]').hidden = true; sbInfo(null); tplInfo();
      note(S.tpl ? 'Újra a panel sablonja érvényes (' + S.tpl.shots + ' fotó).' : 'A gépen mentett sablon törölve; ennél a rendezvénynél nincs panelsablon – alap keret.');
    }
    else if (act === 'glsel') { S.gsel = new Set(); glMark(); glTb(); }
    else if (act === 'glall') { if (!S.gsel) return; const all = glTiles().map(b => b.dataset.ph); if (S.gsel.size === all.length) S.gsel.clear(); else all.forEach(x => S.gsel.add(x)); glMark(); glTb(); }
    else if (act === 'glselx') { S.gsel = null; glMark(); glTb(); }
    else if (act === 'gldel') { if (S.gsel && S.gsel.size) delPhotos([...S.gsel]); }
    else if (act === 'phdel') { if (S.lastPhoto) delPhotos([S.lastPhoto]); }
    else if (act === 'back') { if (S.gbTune) { $('[data-act=gbtcancel]').click(); return; } if (S.gbRes) { const f = S.gbRes; S.gbRes = null; f(-1); } clearTimeout(S.idleT); const pv = $('[data-phvid]'); if (pv) pv.pause(); show('start'); }
    else if (act === 'reprint') { reprint(); }
    else if (act === 'evload') { evLoad(); }
    else if (act === 'ev') { e.stopPropagation(); evOpen(); }
    else if (act === 'evtab') { e.stopPropagation(); evTab(a.dataset.t); }
    else if (act === 'cpdn' || act === 'cpup') { e.stopPropagation(); camStep(a.dataset.k, act === 'cpup' ? 1 : -1); }
    else if (act === 'evclose') { e.stopPropagation(); evClose(); }
    else if (act === 'fsgo') { e.stopPropagation(); await B.fullscreen(true); fsSync(); }
    else if (act === 'menu') { e.stopPropagation(); try { const r = await B.isFullscreen(); S.fsWas = !!(r && r.ok && r.v); } catch (x) { S.fsWas = false; } B.fullscreen(false).then(() => setTimeout(fsSync, 300)).catch(() => {}); openSettings(); } /* a Menü mindig ablakos nézetbe vált (a felhasználó kérése) */ /* 2026-11-27: a sarokgomb a Kezelő menüt nyitja (PIN-nel) */
    else if (act === 'save') {
      S.cfgDirty = false;
      const f = $('[data-form]'), o = {};
      ['camera', 'dccUrl', 'camId', 'camRes'].forEach(k => { o[k] = f.elements[k].value; });
      o.mirror = f.elements.mirror.checked;
      o.boothKey = f.elements.boothKey.value.trim(); if (o.boothKey !== String(S.cfg.boothKey || '')) lsSet('cb_keybad', false);   /* új kulcs: a következő jelentés dönt */
      const pick = f.querySelector('input[name=evpick]:checked');
      if (pick && S.evList) {
        const e = Number(pick.value) >= 0 ? S.evList[Number(pick.value)] : null;
        if (e) o.event = { deal: e.deal, title: e.title, date: e.date, ev: e.ev, template: !!e.template, el: e.el || '' };
        else if (S.cfg.event && S.cfg.event.deal) o.event = null;
      }
      ['shots', 'countdown', 'copies', 'reviewSec'].forEach(k => { o[k] = Number(f.elements[k].value) || S.cfg[k]; });
      o.autoPrint = f.elements.autoPrint.checked;
      o.ui = uiCollect(); o.printer = (o.ui.printers && o.ui.printers[0]) || '';
      if (f.elements.pin.value.trim()) o.pin = f.elements.pin.value.trim();
      try { S.cfg = Object.assign(S.cfg, await call(B.saveConfig, o)); await ensureEvent(); await loadTemplate(); $('[data-stmsg]').textContent = 'Mentve.' + (S.tpl ? ' Sablon betöltve (' + S.tpl.shots + ' fotó).' : ''); await initCam(); modeInfo(); }
      catch (x) { $('[data-stmsg]').textContent = x.message; }
    }
  });
  document.querySelectorAll('[data-pcp]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); S.phCopies = Math.max(1, Math.min(10, (S.phCopies || 1) + Number(b.dataset.pcp))); $('[data-pcpn]').textContent = S.phCopies; }));
  document.querySelectorAll('[data-cp]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); S.copies = Math.max(1, Math.min(10, S.copies + Number(b.dataset.cp))); $('[data-cpn]').textContent = S.copies; idle(); }));
  /* bal felső sarok 3 mp-ig nyomva / F2 → beállítások */
  let hold = 0;
  $('[data-corner]').addEventListener('pointerdown', () => { hold = setTimeout(openSettings, 3000); });
  ['pointerup', 'pointerleave'].forEach(ev => $('[data-corner]').addEventListener(ev, () => clearTimeout(hold)));
  document.addEventListener('keydown', e => {
    if (S.keyCap) { e.preventDefault(); S.keyCap = false; if (e.code !== 'Escape') { call(B.saveConfig, { ui: Object.assign({}, U(), { startKey: e.code }) }).then(c => { S.cfg = Object.assign(S.cfg, c); keyInfo(); $('[data-stmsg]').textContent = 'Indítógomb mentve: ' + e.code; }).catch(x => { $('[data-stmsg]').textContent = x.message; }); } else keyInfo(); return; }
    if (S.scr === 'start' && !S.busy && !isStation() && startKeyOk(e.code)) { e.preventDefault(); startTap(); return; }
    if (S.scr === 'settings' && !$('[data-pinbox]').hidden && !e.ctrlKey && !e.metaKey && !e.altKey) {
      /* a numerikus billentyűzet kikapcsolt NumLock mellett is számot ad; a felső sor a billentyűkiosztás szerint (magyaron a 0 máshol van) */
      const np = /^Numpad([0-9])$/.exec(e.code || '');
      const k = np ? np[1] : /^[0-9]$/.test(e.key) ? e.key : e.key === 'Backspace' ? '⌫' : (e.key === 'Enter' || e.code === 'NumpadEnter') ? '✓' : '';
      if (k) { e.preventDefault(); pinKey(k); return; }
    }
    if (e.key === 'F2' && S.scr !== 'sbed' && S.scr !== 'tped') openSettings();
    if (e.key === 'Escape') { if (S.gbTune) { $('[data-act=gbtcancel]').click(); return; } if (S.scr === 'live') cancelRun(); else if (S.scr === 'settings' || S.scr === 'gallery' || S.scr === 'modes') show('start'); else if (S.scr === 'photo') gallery(); }
    if (S.scr === 'photo' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) phStep(e.key === 'ArrowLeft' ? -1 : 1);
  });
  $('[data-s=start]').addEventListener('click', e => { if (!e.target.closest('[data-act]') && !e.target.closest('[data-evp]')) startTap(); });
  $('[data-modes]').addEventListener('click', e => { const b = e.target.closest('[data-mode]'); if (b) { clearTimeout(S.idleT); run(b.dataset.mode); } });

  /* v0.3.2: QR inline SVG-ként (sem képbetöltés, sem vászon); hibánál kivétel – a csempe nem jelenik meg */
  function drawQr(el, q) {
    if (!q || !q.n || typeof q.bits !== 'string' || q.bits.length !== q.n * q.n) throw new Error('hibás QR-adat (' + (q && q.n) + '/' + (q && q.bits && q.bits.length) + ')');
    let d = '', ones = 0;
    for (let y = 0; y < q.n; y++) for (let x = 0; x < q.n; x++) if (q.bits.charCodeAt(y * q.n + x) === 49) { d += 'M' + (x + 2) + ' ' + (y + 2) + 'h1v1h-1z'; ones++; }
    if (!ones) throw new Error('üres QR');
    const s = q.n + 4;
    el.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ' + s + ' ' + s + '" shape-rendering="crispEdges" style="display:block"><rect width="' + s + '" height="' + s + '" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
    /* napló: mekkora lett a QR a képernyőn (hibakereséshez) */
    requestAnimationFrame(() => {
      const sv = el.querySelector('svg'), r = sv ? sv.getBoundingClientRect() : null, pr = el.getBoundingClientRect();
      const info = 'QR ' + q.n + '×' + q.n + ' · ' + ones + ' modul · svg ' + (r ? Math.round(r.width) + '×' + Math.round(r.height) : 'nincs') + ' · doboz ' + Math.round(pr.width) + '×' + Math.round(pr.height) + ' · d ' + d.length;
      B.log('QR kirajzolva: ' + info);
    });
  }
  async function showQr(box, el, ev, photo) {
    box.hidden = true;
    if (box.dataset.err || box.dataset.lan) { box.classList.remove('err'); delete box.dataset.err; delete box.dataset.lan; const sp = box.querySelector('span'); if (sp) sp.innerHTML = 'Olvasd be a telefonoddal,<br>és töltsd le' + (box.hasAttribute('data-qrbox') ? ' a fotódat!' : '!'); }
    try {
      const lu = await lanUrl(ev, photo).catch(e => { B.log('helyi QR: ' + e.message); return ''; });
      if (lu) { drawQr(el, await call(B.qr, lu)); const sp = box.querySelector('span'); if (sp) sp.innerHTML = 'Csatlakozz a(z) <b>' + esc(U().lanSsid || 'gép') + '</b> Wi-Fi-hez,<br>majd olvasd be!'; box.dataset.lan = '1'; box.hidden = false; return; }
      if (!S.cfg.boothKey) return;
      const u = await call(B.urls, ev, photo); drawQr(el, await call(B.qr, u.photo)); box.hidden = false;
    }
    catch (e) {
      B.log('QR hiba: ' + e.message);
      box.hidden = true;   /* hiba esetén nincs csempe (a hiba a naplóban) */
    }
  }
  /* ---------- rendezvény (a panelből) + sablon */
  async function ensureEvent() {
    if (!S.cfg.event || !S.cfg.event.ev) {
      const d = new Date(), p = n => String(n).padStart(2, '0');
      S.cfg.event = { deal: 0, title: 'Kézi (rendezvény nélkül)', date: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()), ev: 'k' + (await call(B.newTok, 12)), template: false };
      await call(B.saveConfig, { event: S.cfg.event });
    }
  }
  /* 12-11: lassú netnél a program 15 mp után feladja a (kb. 400 KB-os) sablon letöltését – ilyenkor 2 percig várunk rá, és megőrizzük */
  async function tplSlow(deal, x0) {
    const ck = 'tplslow_' + deal, key = String((S.cfg || {}).boothKey || '');
    if (key && navigator.onLine) {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 120000);
      try {
        const r = await fetch('https://eventcrazy.hu/wp-json/crazy/v1/booth/template?deal=' + encodeURIComponent(deal), { headers: { 'X-Booth-Key': key }, signal: ctl.signal });
        const j = await r.json();
        if (r.ok && j && j.ok === true && 'template' in j) { B.log('sablon: lassú letöltés sikerült (' + Math.round(JSON.stringify(j).length / 1024) + ' KB)'); if (j.template && j.template.png) { await kvSet(ck, j.template).catch(() => {}); return j.template; } return null; }
      } catch (x) { B.log('sablon: lassú letöltés sem sikerült – ' + x.message); } finally { clearTimeout(tm); }
    }
    const c = await kvGet(ck).catch(() => null); if (c && c.png) return Object.assign({}, c, { cached: true });
    throw x0;
  }
  /* 2026-11-27: a sablon betöltésének eredménye a naplóba is (a panel Szelfigépek nézetében látszik) */
  async function loadTemplate(quick) {
    await loadTemplate0(quick);
    try { B.log('sablon: ' + (S.tpl ? S.tplName + ' (' + S.tpl.shots + ' fotó)' : 'nincs – alap keret') + ' · rendezvény: ' + ((S.cfg.event && S.cfg.event.title) || '–')); } catch (e) { /* */ }
  }
  /* 12-15: a panelből több sablon is jöhet (a vendég választ) – a további sablonokat a felület maga tölti le (a régi gépprogram csak az elsőt adja át) */
  async function tplMore(deal) {
    const ck = 'tplmore_' + deal, key = String((S.cfg || {}).boothKey || '');
    if (key && navigator.onLine) {
      const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 90000);
      try {
        const r = await fetch('https://eventcrazy.hu/wp-json/crazy/v1/booth/template?only=more&deal=' + encodeURIComponent(deal), { headers: { 'X-Booth-Key': key }, signal: ctl.signal });
        const j = await r.json();
        if (r.ok && j && j.ok === true && Array.isArray(j.more)) { await kvSet(ck, j.more).catch(() => {}); return j.more; }
      } catch (x) { B.log('további sablonok: ' + x.message); } finally { clearTimeout(tm); }
    }
    const c = await kvGet(ck).catch(() => null); return Array.isArray(c) ? c : [];
  }
  const sbGrow = n => { for (let i = 1; i <= n; i++) if (!S.sbs.list.includes(i)) S.sbs.list.push(i); S.sbs.list.sort((a, b) => a - b); };
  async function loadTemplate0(quick) {
    S.tpl = null;
    const e = S.cfg.event;
    /* v0.11: a gépen (internet nélkül is) szerkesztett sablon elsőbbséget kap ennél a rendezvénynél */
    await sbSet();
    if (e && S.ptc && S.ptc.deal === e.deal) sbGrow(1 + S.ptc.more.length);
    const loc = e && e.ev ? await kvGet(sbKey()).catch(() => null) : null;
    if (loc && loc.png) {
      try { const img = await loadImg(loc.png), h = docHoles(img, loc.doc) || BoothCompose.holes(img); if (h.holes.length) { S.tpl = Object.assign({ img, strip: !!(loc.doc && loc.doc.strip) }, h); S.tplName = 'a gépen szerkesztett' + (S.tpl.strip ? ' (2×6" csík)' : ''); return; } } catch (x) { B.log('a gépen mentett sablon nem tölthető be: ' + x.message); }
    }
    if (!e || !e.deal) return;   /* v: a sablon a panelből később is jöhet – mindig megkérdezzük */
    /* 2026-11-30: lassú netnél a letöltés percekig tarthat – felül jelezzük, hogy folyamatban van (becsült sáv, eltelt idő) */
    const P = $('[data-tplp]'), PT = $('[data-tplpt]'), PB = P && P.querySelector('.busybar div'), t0 = Date.now();
    let tick = null; const prog = () => { const s = (Date.now() - t0) / 1000; if (PB) PB.style.transform = 'scaleX(' + Math.min(0.95, 1 - Math.exp(-s / 25)).toFixed(3) + ')'; if (PT) PT.textContent = 'Sablon letöltése a panelből… ' + Math.round(s) + ' mp'; };
    const show0 = setTimeout(() => { if (!P) return; P.classList.remove('ok'); P.hidden = false; prog(); tick = setInterval(prog, 500); }, 700);
    const done = (msg) => { clearTimeout(show0); clearInterval(tick); if (!P) return; if (P.hidden && !msg) return; if (!msg) { P.hidden = true; return; } P.classList.add('ok'); PT.textContent = msg; P.hidden = false; clearTimeout(S.tplpT); S.tplpT = setTimeout(() => { P.hidden = true; }, 3500); };
    try {
      let t, more;
      if (quick && S.ptc && S.ptc.deal === e.deal) { t = S.ptc.t; more = S.ptc.more; }
      else { try { t = await call(B.template, e.deal); } catch (x) { t = await tplSlow(e.deal, x); } more = t ? await tplMore(e.deal) : []; S.ptc = { deal: e.deal, t, more }; sbGrow(1 + more.length); }
      const sl = S.sbAct || 1; if (t && sl > 1 && more[sl - 2] && more[sl - 2].png) t = Object.assign({}, t, { png: more[sl - 2].png, name: more[sl - 2].name || sl + '. sablon' });
      if (!t) { done(Date.now() - t0 > 700 ? 'Ehhez a rendezvényhez nincs sablon – alap keret' : ''); return; }
      done(Date.now() - t0 > 700 ? 'Sablon betöltve ✓' : '');
      S.tplName = (t.src === 'panel' ? 'panelből mentett' : 'ügyfélportálon mentett') + (t.name ? ': ' + t.name : '') + (t.cached ? ' (offline másolat)' : '');
      const img = await loadImg(t.png);
      const h = BoothCompose.holes(img);
      if (!h.holes.length) { err('A sablonban nem találtam fotóablakot – alap keret marad.'); return; }
      S.tpl = Object.assign({ img }, h);
    } catch (x) { done(''); err('Sablon: ' + x.message); }
  }
  /* 2026-12-07: a gépen szerkesztett sablonnál a fotó helye a „Fotó a gépről” rétegekből jön (nem az átlátszóság kitalálásából) –
     a félig átlátszó keretrész (pl. felül sötét átmenet) eddig kiszorította a fotót, és a helyén szürke sáv maradt.
     Csík (2×6") és elforgatott fotóréteg esetén marad a régi felismerés. */
  function docHoles(img, doc) {
    const L = doc && !doc.strip && Array.isArray(doc.layers) ? doc.layers.filter(l => l.type === 'photo' && l.vis !== false) : [];
    if (!L.length || L.some(l => (l.rot || 0) % 360) || !doc.w) return null;
    const k = (img.naturalWidth || img.width) / doc.w, n = L.map(l => Math.max(1, Number(l.n) || 1));
    return { holes: L.map(l => [l.x * k, l.y * k, l.w * k, l.h * k]), map: n.map(v => v - 1), shots: Math.min(4, Math.max(...n)), pad: -2 };
  }
  async function evLoad() {
    const box = $('[data-evlist]'), msg = $('[data-evmsg]'), date = $('[data-evdate]').value;
    msg.textContent = 'Betöltés…'; box.innerHTML = '';
    try {
      const list = await call(B.events, date);
      const cur = S.cfg.event || {};
      box.innerHTML = list.map((e, i) => '<label><input type="radio" name="evpick" value="' + i + '"' + (cur.deal === e.deal ? ' checked' : '') + '> <span>' + (e.time ? '<b>' + e.time + '</b> ' : '') + esc(e.title) + ' <small>' + esc(e.loc || '') + (e.template ? ' · sablon ✓' : ' · nincs sablon') + '</small></span></label>').join('') +
        '<label><input type="radio" name="evpick" value="-1"' + (!cur.deal ? ' checked' : '') + '> <span>Kézi (rendezvény nélkül)</span></label>';
      S.evList = list.map(e => Object.assign({ date }, e));
      msg.textContent = list.length ? '' : 'Erre a napra nincs foglalt rendezvény.';
    } catch (x) { msg.textContent = x.message; diagSoon('rendezvénylista: ' + x.message); S.evList = []; box.innerHTML = '<label><input type="radio" name="evpick" value="-1" checked> <span>Kézi (rendezvény nélkül)</span></label>'; }
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  /* ---------- galéria a gépen */
  async function gallery(keepSel) {
    clearTimeout(S.idleT); if (!keepSel) S.gsel = null;
    const ev = S.cfg.event; show('gallery');
    $('[data-glinfo]').textContent = ev.title || '';
    const grid = $('[data-glgrid]');
    const L = (await B.list(ev.ev)).v || []; S.glList = L;
    const fu = f => encodeURI('file://' + f.replace(/\\/g, '/')).replace(/'/g, '%27');
    grid.innerHTML = L.length ? L.map(p => '<button type="button" data-ph="' + p.photo + '" data-f="' + esc(p.file) + '"' + (p.video ? ' data-v="1" class="vid"' : '') + ' style="background-image:url(\'' + fu(p.video ? (p.poster || '') : p.file) + '\')">' + (p.video ? '<video muted loop playsinline preload="none" data-vs="' + esc(fu(p.file)) + '"></video>' : '') + '</button>').join('') : '<p>Még nincs kép ezen a rendezvényen.</p>';
    /* 2026-11-27: a videók (pl. az AI-rajz) a rácsban maguktól, némán, ismétlődve játszódnak, ha látszanak – egyszerre legfeljebb 8 */
    if (S.glIo) S.glIo.disconnect();
    S.glIo = new IntersectionObserver(es => es.forEach(x => { const v = x.target;
      if (x.isIntersecting && grid.querySelectorAll('video.pl').length < 8) { if (!v.src) v.src = v.dataset.vs; v.play().then(() => { v.classList.add('pl'); v.parentNode.classList.add('pl'); }).catch(() => {}); }
      else if (!x.isIntersecting) { v.pause(); v.classList.remove('pl'); v.parentNode.classList.remove('pl'); } }), { threshold: 0.4 });
    grid.querySelectorAll('video[data-vs]').forEach(v => S.glIo.observe(v));
    grid.querySelectorAll('[data-ph]').forEach(b => { const i = new Image(); i.onload = () => b.classList.toggle('land', i.naturalWidth > i.naturalHeight); i.src = b.style.backgroundImage.slice(5, -2); });
    if (S.gsel) { const have = new Set(L.map(p => p.photo)); [...S.gsel].forEach(x => { if (!have.has(x)) S.gsel.delete(x); }); }
    glMark(); glTb();
    const q = $('[data-glqr]'); q.innerHTML = '';
    if (S.cfg.boothKey) { try { const u = await call(B.urls, ev.ev); q.innerHTML = '<div class="qrc"></div><span>Az összes fotó<br>a telefonodon</span>'; drawQr(q.querySelector('.qrc'), await call(B.qr, u.event)); } catch (e) { /* */ } }
  }
  async function openPhoto(photo, file, vid) {
    const im = $('[data-phbig]'), vv = $('[data-phvid]');
    im.hidden = !!vid; vv.hidden = !vid; $('[data-reprint]').hidden = !!vid; vv.pause();
    S.phCopies = 1; $('[data-pcpn]').textContent = 1; $('[data-phcopies]').hidden = !!vid;   /* 2026-12-01: példányszám a galériából nyomtatáshoz is */
    if (vid) { vv.src = encodeURI('file://' + file.replace(/\\/g, '/')); vv.play().catch(() => {}); S.photoSrc = ''; }
    else { const src = await call(B.readImage, file); im.src = src; S.photoSrc = src; }
    S.lastPhoto = photo; $('[data-phdel]').hidden = !B.galDel; $('[data-phemail]').hidden = !canEmail();   /* 12-14: e-mail a Galériából is */
    $('[data-phqrbox]').hidden = true;
    show('photo'); phNav();
    if (S.cfg.boothKey && qrOn()) showQr($('[data-phqrbox]'), $('[data-phqr]'), S.cfg.event.ev, photo);
  }
  /* 12-19: lapozó a galéria fotónézetében (a kép alatt): előző / következő a galéria sorrendjében */
  const phIdx = () => (S.glList || []).findIndex(p => String(p.photo) === String(S.lastPhoto));
  function phNav() {
    const L = S.glList || [], i = phIdx(), n = $('[data-phnav]');
    n.hidden = i < 0 || L.length < 2; if (n.hidden) return;
    $('[data-phpos]').textContent = (i + 1) + ' / ' + L.length;
    $('[data-act=phprev]').disabled = i <= 0; $('[data-act=phnext]').disabled = i >= L.length - 1;
  }
  function phStep(d) { const L = S.glList || [], p = L[phIdx() + d]; if (p) { clearTimeout(S.idleT); openPhoto(p.photo, p.file, !!p.video); } }
  $('[data-glgrid]').addEventListener('click', e => {
    const b = e.target.closest('[data-ph]'); if (!b) return;
    if (S.gsel) { const ph = b.dataset.ph; if (S.gsel.has(ph)) S.gsel.delete(ph); else S.gsel.add(ph); glMark(); glTb(); return; }
    openPhoto(b.dataset.ph, b.dataset.f, !!b.dataset.v);
  });
  /* ---------- v0.11: offline sablonszerkesztő – a panel Sablonkészítője a gépen; a mintaképek és a betűk a helyi
   * adatcsomagból (sablon-adat.js) jönnek, így internet nélkül is működik. A mentett, lyukasztott PNG azonnal a rendezvény sablonja. */
  /* 2026-12-03: több sablon egy rendezvényhez – az 1. a régi kulcson, a többi „#n” végű; sbset:<ev> = {act, list}; a kezelő a Kezelőben váltja az aktívat */
  const evKey = () => (S.cfg.event && S.cfg.event.ev) || 'nincs';
  const sbKey = n => { n = n || S.sbAct || 1; return 'sbloc:' + evKey() + (n > 1 ? '#' + n : ''); };
  async function sbSet() { const v = await kvGet('sbset:' + evKey()).catch(() => null); S.sbs = v && v.list && v.list.length ? v : { act: 1, list: [1] }; S.sbAct = S.sbs.act; return S.sbs; }
  async function sbSlots() {
    const box = $('[data-tslots]'); if (!box) return;
    const L = S.sbs && S.sbs.list.length > 1 ? S.sbs.list : null; box.hidden = !L; if (!L) { box.innerHTML = ''; return; }
    const it = await Promise.all(L.map(async n => ({ n, loc: await kvGet(sbKey(n)).catch(() => null) })));
    box.innerHTML = '<span>A rendezvény sablonjai – kattints, melyik legyen aktív:</span>' + it.map(x => '<button type="button" class="st-slot' + (x.n === S.sbAct ? ' on' : '') + '" data-act="tslot" data-tslot="' + x.n + '" aria-pressed="' + (x.n === S.sbAct) + '">' + (x.loc && x.loc.png ? '<img alt="" src="' + x.loc.png + '">' : '<i>panel sablonja</i>') + '<b>' + x.n + '. sablon' + (x.n === S.sbAct ? ' · aktív' : '') + '</b></button>' + (x.n > 1 ? '<button type="button" class="st-slotx" data-act="tslotx" data-tslotx="' + x.n + '" title="' + x.n + '. sablon törlése" aria-label="' + x.n + '. sablon törlése">×</button>' : '')).join('');
  }
  const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('A szerkesztő része nem tölthető be (' + src + ').')); document.head.appendChild(s); });
  /* 12-11: ha a panelben / portálon a gépen szerkesztettnél újabb sablont mentettek, a gép átáll rá (két fotózás között) */
  async function tplNewer(tat) {
    const e = S.cfg.event; if (!e || !e.deal || S.busy || S.scr !== 'start') return;
    const loc = await kvGet(sbKey()).catch(() => null); if (!loc || !loc.png || !loc.at || tat * 1000 <= loc.at) return;
    await kvSet(sbKey(), undefined); await loadTemplate(); tplInfo(); modeInfo(); const rb = $('[data-sbreset]'); if (rb) rb.hidden = true;
    B.log('sablon: a panelben újabbat mentettek – a gépen szerkesztett helyett az töltődött be'); note('Új sablon érkezett a panelből – betöltve');
  }
  function sbInfo(loc) { const ev = S.cfg.event || {}; $('[data-sbinfo]').textContent = (ev.deal ? ev.title : 'Kézi rendezvény') + (loc && loc.png ? ' · a gépen mentett sablon van használatban' + (S.tpl ? ' (' + S.tpl.shots + ' fotó)' : '') : ' · mentés után a gép azonnal ezt használja'); }
  async function sbOffline() {
    await ensureEvent();
    const main = $('[data-sbmain]'); clearTimeout(S.idleT); show('sbed');
    main.innerHTML = '<p class="sbed-load">A szerkesztő betöltése…</p>';
    try {
      if (!document.getElementById('cb-sbcss')) { const l = document.createElement('link'); l.id = 'cb-sbcss'; l.rel = 'stylesheet'; l.href = 'sablon.css'; document.head.appendChild(l); }
      if (!window.CB_SB_ASSETS) await loadScript('sablon-adat.js');
      if (!window.CPSablon) { window.CPX = Object.assign(window.CPX || {}, { sb: { client: 1, booth: 1, imgMap: window.CB_SB_ASSETS.img, fontsCss: window.CB_SB_ASSETS.css } }); await loadScript('sablon.js'); }
    } catch (e) { main.innerHTML = '<p class="sbed-load">' + esc(e.message) + '</p>'; return; }
    const ev = S.cfg.event || {}, loc = await kvGet(sbKey()).catch(() => null);
    $('[data-sbreset]').hidden = !(loc && loc.png); sbInfo(loc);
    window.CPSablon.view(main, {
      deal: { id: 'gep-' + (ev.ev || 'x'), title: ev.title || '', date: ev.date || '' },
      saved: loc && loc.snap ? loc.snap : null,
      logoUrl: loc && /^data:/.test(loc.logo || '') ? loc.logo : '',
      take: () => '', toast: m => note(m),
      save: async o => {
        if (!o.png) throw new Error('A nyomtatható PNG nem készült el.');
        const prev = await kvGet(sbKey()).catch(() => null), logo = o.logo === 'keep' ? ((prev && prev.logo) || '') : (o.logo || '');
        await kvSet(sbKey(), { png: o.png, snap: o.snap, logo, at: Date.now() });
        await loadTemplate(); tplInfo(); modeInfo();
        if (!S.tpl) throw new Error('A mentett sablonban nem találtam fotóablakot.');
        $('[data-sbreset]').hidden = false; sbInfo({ png: 1 });
        B.log('sablon a gépen mentve (' + S.tpl.shots + ' fotó)');
      }
    });
  }
  /* ---------- 0.18.0: rétegalapú sablonszerkesztő (tpled.js) – a régi (kész sablonos) szerkesztő a „Kész sablonok” gombról érhető el */
  async function sbFonts() {
    try { if (!window.CB_SB_ASSETS) await loadScript('sablon-adat.js'); } catch (e) { return []; }
    if (!document.getElementById('cb-sbfonts') && window.CB_SB_ASSETS.css) { const st = document.createElement('style'); st.id = 'cb-sbfonts'; st.textContent = window.CB_SB_ASSETS.css; document.head.appendChild(st); }
    return [...new Set((String(window.CB_SB_ASSETS.css || '').match(/font-family:\s*'([^']+)'/g) || []).map(x => x.replace(/.*'([^']+)'.*/, '$1')))];
  }
  /* egy meglévő (csak PNG) sablonból kiinduló terv: a kép zárolt alsó réteg, a fotóablakok fölötte */
  function tpFromPng() {
    if (!S.tpl || !S.tpl.img) return null;
    const im = S.tpl.img, W = im.naturalWidth || im.width, H = im.naturalHeight || im.height, land = W > H;
    const d = BoothTplEd.preset(0, land), k = d.w / W, c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').drawImage(im, 0, 0);
    d.layers.push({ id: 'base', type: 'image', name: 'Eddigi sablon', src: c.toDataURL('image/png'), x: 0, y: 0, w: d.w, h: d.h, rot: 0, vis: 1, lock: 1, op: 1 });
    /* 12-12: a fotóablakok a sablon ALÁ kerülnek (elöl a sablon), és körben pad + 2 px-lel nagyobbak – ne kelljen kézzel hátraküldeni és nagyítani */
    const e = (S.tpl.pad || 1) + Math.max(12, Math.round(Math.max(W, H) * 0.008)); /* ugyanaz a ráhagyás, mint nyomtatáskor (compose.js) */
    S.tpl.holes.forEach((r, i) => { const n = (S.tpl.map[i] % 4) + 1; d.layers.splice(i, 0, { id: 'h' + i, type: 'photo', n, name: 'Fotó ' + n, x: Math.round((r[0] - e) * k), y: Math.round((r[1] - e) * k), w: Math.round((r[2] + 2 * e) * k), h: Math.round((r[3] + 2 * e) * k), rot: 0, vis: 1, lock: 0, r: 0, sw: 0, sc: '#FFFFFF' }); });
    return d;
  }
  async function tpEdit(nu) {
    await ensureEvent(); await sbSet();
    const old = $('[data-tpmain]'), main = old.cloneNode(false); old.replaceWith(main); clearTimeout(S.idleT); show('tped');   /* friss elem: a korábbi szerkesztő eseménykezelői nem futnak újra */
    const slot = nu ? Math.max.apply(null, S.sbs.list) + 1 : S.sbAct, many = nu || S.sbs.list.length > 1;
    const ev = S.cfg.event || {}, loc = nu ? null : await kvGet(sbKey(slot)).catch(() => null), fonts = await sbFonts();
    let url = ''; if (S.cfg.boothKey) { try { url = (await call(B.urls, ev.ev)).event; } catch (e) { url = ''; } }
    BoothTplEd.view(main, {
      doc: nu ? null : (loc && loc.doc ? loc.doc : tpFromPng()), fonts, toast: m => note(m),   /* 12-03: új sablon üres lappal indul, hogy egyértelmű legyen */
      label: many ? (ev.title || 'Sablon') + ' · ' + slot + '. sablon' + (nu ? ' (új, még nincs mentve)' : '') : '',
      more: () => tpEdit(true),
      ev: { title: ev.deal ? ev.title : '', date: (ev.date || '').replace(/^(\d{4})-(\d\d)-(\d\d)$/, '$1.$2.$3.'), url },
      qr: async u => call(B.qr, u),
      library: () => sbOffline(),
      close: () => { show('settings'); tplInfo(); },
      print: async png => { try { const pr = await printLocal(png, 1); note('Próbanyomat elküldve' + (pr ? ' (' + pName(pr) + ')' : '') + '.'); } catch (e) { err('Próbanyomat: ' + e.message); } },
      save: async o => {
        await kvSet(sbKey(slot), { png: o.png, doc: o.doc, at: Date.now() });
        if (!S.sbs.list.includes(slot)) S.sbs.list.push(slot); S.sbs.act = slot; await kvSet('sbset:' + evKey(), S.sbs);
        await loadTemplate(); tplInfo(); modeInfo();
        if (!S.tpl) throw new Error('A mentett sablonban nem találtam fotóablakot.');
        B.log('sablon a gépen mentve – rétegszerkesztő (' + S.tpl.shots + ' fotó)');
      }
    });
    if (nu) note('Új, üres sablon (' + slot + '.) – elrendezést az „Új sablon” gombbal választhatsz.');
  }
  /* ---------- v0.11: képek törlése – kijelölés a galériában (tömegesen is) vagy egy kép nézetéből */
  const glTiles = () => [...$('[data-glgrid]').querySelectorAll('[data-ph]')];
  function glMark() {
    $('[data-glgrid]').classList.toggle('selm', !!S.gsel);
    glTiles().forEach(b => { const on = !!S.gsel && S.gsel.has(b.dataset.ph); b.classList.toggle('sel', on); if (S.gsel) b.setAttribute('aria-pressed', on ? 'true' : 'false'); else b.removeAttribute('aria-pressed'); });
  }
  function glTb() {
    const tb = $('[data-gltb]'), n = glTiles().length;
    $('[data-glqr]').hidden = !!S.gsel;
    if (!n) { tb.innerHTML = ''; return; }
    if (!B.galDel) { tb.innerHTML = '<span class="st-up">Képtörléshez frissítsd a programot (0.11.0 vagy újabb).</span>'; return; }
    if (!S.gsel) { tb.innerHTML = '<button type="button" class="big ghost sm" data-act="glsel">Kijelölés</button>'; return; }
    const k = S.gsel.size;
    tb.innerHTML = '<b>' + k + ' kijelölve</b><button type="button" class="big ghost sm" data-act="glall">' + (k === n ? 'Egyik sem' : 'Mind (' + n + ')') + '</button>' +
      '<button type="button" class="big sm del" data-act="gldel"' + (k ? '' : ' disabled') + '>Törlés' + (k ? ' (' + k + ')' : '') + '</button><button type="button" class="big ghost sm" data-act="glselx">Kész</button>';
  }
  async function delPhotos(L) {
    const ev = S.cfg.event || {}; if (!ev.ev || !L.length || !B.galDel) return;
    const n = L.length, online = !!S.cfg.boothKey;
    const v = await ask(n === 1 ? 'Kép törlése' : n + ' kép törlése',
      (n === 1 ? 'A kép' : 'A ' + n + ' kép') + ' a gép Kukájába kerül, onnan visszaállítható.' + (online ? ' Az online galériából viszont véglegesen törlődik: a vendégek QR-kódja már nem nyitja meg.' : ''),
      online ? [['both', 'Törlés a gépről és az online galériából', 'del'], ['local', 'Csak erről a gépről', 'ghost'], ['', 'Mégse', 'ghost']] : [['local', 'Törlés', 'del'], ['', 'Mégse', 'ghost']]);
    if (!v) return;
    let r; try { r = await call(B.galDel, ev.ev, L, v === 'both'); } catch (e) { err('A törlés nem sikerült: ' + e.message); return; }
    await gallery();
    const parts = [r.trashed + ' kép a Kukába került'];
    if (v === 'both' && r.trashed) parts.push(r.cloud === 'done' ? 'az online galériából is törölve' : 'az online galériából az internet visszatérése után törlődik');
    if (r.denied && r.denied.length) parts.push(r.denied.length + ' képet másik gép töltötte fel – azt a panelből törölheted');
    if (r.failed && r.failed.length) { err(r.failed.length + ' képet nem sikerült a Kukába tenni (lehet, hogy egy másik program épp használja). ' + parts.join(', ') + '.'); return; }
    note(parts.join(', ') + '.');
  }
  async function upStatus() { const r = await B.cloudStatus(); if (!r || !r.ok) return ''; const s = r.v; return s.queued ? 'Feltöltésre vár: ' + s.queued + ' kép' + (s.err ? ' (' + s.err + ')' : '') : (S.cfg.boothKey ? 'Minden kép feltöltve' + (s.sent ? ' (' + s.sent + ')' : '') : 'Nincs gépkulcs – a képek csak a gépen vannak'); }
  /* ---------- v11: figyelmeztetések a kezdőképernyőn (net, feltöltési sor, gépkulcs, kamera) */
  /* 12-23: csatlakoztatott Liene PixCut (csak Macen; USB-n, nem rendszernyomtató) */
  async function pxConnected() { try { return !!(window.PixCut && navigator.usb && (await navigator.usb.getDevices()).some(d => d.vendorId === 0x302c)); } catch (e) { return false; } }
  async function warnings() {
    let L = [];
    if (!navigator.onLine) L.push(['Nincs internet – a képek a gépen várnak, a QR később is működik', 'mid']);
    /* 12-31: bekapcsolt, de nem indítható mód (pl. greenbox háttérkép nélkül) – a gép kihagyná, ezért szólunk */
    { const um = U().modes || []; if (um.includes('greenbox') && !gbReady()) L.push(['A Greenbox be van kapcsolva, de nincs háttérkép – Beállítások → Kezdés → Greenbox és AI háttér', 'mid']); if (um.includes('aibg') && !aiBgReady()) L.push(['Az AI háttér be van kapcsolva, de nincs háttérkép – Beállítások → Kezdés → Greenbox és AI háttér', 'mid']); if (um.includes('aibg') && window.BoothSeg && BoothSeg.error()) L.push(['A háttércsere nem indult el: ' + BoothSeg.error(), 'mid']); }
    try { const r = await B.cloudStatus(); if (r && r.ok) { const s = r.v; if (s.queued > 0 && (s.err || !navigator.onLine)) L.push(['Feltöltésre vár: ' + s.queued + ' kép' + (s.err ? ' (' + s.err + ')' : ''), 'mid']); if (s.err && /kulcs/.test(s.err)) L.push(['A gépkulcsot a galéria elutasította – F2 → Gépkulcs', '']); } } catch (e) { /* */ }
    /* 12-11: ha a webkamera folyama leállt (pl. Macen alvás / kamera-váltás után), előbb magától újranyitjuk – csak akkor jelez, ha ez sem sikerül */
    if (WEB() && S.stream && !S.stream.getVideoTracks().some(t => t.readyState === 'live')) {
      let ok = false; try { const st = await webStream(); ok = !!(st && st.getVideoTracks().some(t => t.readyState === 'live')); if (ok) B.log('webkamera: a folyam leállt, újranyitva'); } catch (e) { ok = false; }
      if (!ok) L.push(['A kamera kapcsolata megszakadt – húzd ki és dugd vissza, vagy indítsd újra a programot', '']);
    }
    if (!remote() && !isStation()) printList().forEach(n => { const l = paperLeft(n); if (l === 0) L.push(['Elfogyott a papír' + (printList().length > 1 ? ' (' + pName(n) + ')' : '') + ' – szólj a kezelőnek', '']); else if (l !== null && l <= 30) L.push(['Kevés a papír: ' + l + ' lap' + (printList().length > 1 ? ' (' + pName(n) + ')' : ''), 'mid']); });
    const d = new Date(); if (d.getFullYear() < 2026) L.push(['A gép órája rossz (' + d.toLocaleDateString('hu-HU') + ') – a képek dátuma hibás lesz', '']);
    /* 2026-11-26: a nyomtató állapota a kezdőképernyőn is (ki van kapcsolva, kifogyott) – csak ha van nyomtatós mód */
    /* 12-11: ha a Nyomtatás fülön egyetlen nyomtató sincs bejelölve, erről szól a jelzés (nem a rendszer alapértelmezett nyomtatójáról) */
    const noPrn = !(U().printers || []).filter(Boolean).length && !S.cfg.printer;
    const px = await pxConnected(), needPrn = modeList().some(k => !MODES[k].clip && !(k === 'aisticker' && px));   /* 12-23: AI matricához a csatlakoztatott PixCut elég */
    if (!remote() && !isStation() && noPrn && needPrn) L.push(['Nincs kiválasztott nyomtató – Kezelő → Nyomtatás fülön jelöld be, melyikre nyomtasson', '']);
    if (!remote() && !isStation() && !noPrn && B.printers && needPrn) {
      try { const pr = ((await B.printers()).v) || []; printList().forEach(name => { const p = name ? pr.find(x => x.name === name) : (pr.find(x => x.def || x.isDefault) || pr[0]); if (!p) { if (name) L.push(['Nyomtató nem található: ' + name, '']); return; } const st = prState(p); if (st[0] === 'bad') L.push(['Nyomtató (' + pName(p.name) + '): ' + st[1], '']); }); } catch (e) { /* */ }
    }
    if (B.picInfo) { try { const pi = await call(B.picInfo); if (pi.bad) L.push(['A választott mentési hely nem elérhető (' + pi.set + ') – a képek az alap mappába mennek', 'mid']); } catch (e) { /* */ } }
    /* 12-14: az expozíció- / színfigyelmeztetés bezárható – utána erre a rendezvényre nem jön elő (és a panelbe sem megy) */
    const xwOff = (() => { try { return localStorage.getItem('cb_xwoff') === evKey(); } catch (e) { return false; } })();
    if (!xwOff) { if (S.expoWarn) L.push([S.expoWarn, '', 'x']); if (S.wbWarn) L.push([S.wbWarn, '', 'x']); }
    S.warnL = L.map(x => x[0]);
    diagProblems('kezdőképernyő', L.filter(x => !x[1]).map(x => x[0]));
    const w = $('[data-warn]'); L = L.filter(x => !x[1]); /* 2026-12-01: a főképernyőn csak a vendéget érintő hiba (papír, kamera, nyomtató); a net / feltöltés csak a kezelőnek (Diagnosztika, Áttekintés) */ w.innerHTML = L.map(x => '<span class="' + x[1] + '">⚠ ' + esc(x[0]) + (x[2] ? '<button type="button" class="warn-x" data-xwoff aria-label="Bezárás">×</button>' : '') + '</span>').join(''); w.hidden = !L.length;
    const xb = w.querySelector('[data-xwoff]'); if (xb) xb.onclick = e => { e.stopPropagation(); try { localStorage.setItem('cb_xwoff', evKey()); } catch (x) { /* */ } B.log('kezelő: expozíció-figyelmeztetés bezárva erre a rendezvényre'); warnings(); };
  }
  setInterval(() => { if (S.scr === 'start') warnings(); }, 20000);
  window.addEventListener('online', warnings); window.addEventListener('offline', warnings);
  /* ---------- s10: mentett beállítások (rendezvény-sablonok) – ezen a gépen */
  const PRE_KEYS = ['shots', 'countdown', 'copies', 'autoPrint', 'reviewSec', 'mirror', 'camRes', 'camera', 'ui'];
  const preLoad = () => { try { return JSON.parse(localStorage.getItem('cb_presets') || '[]'); } catch (e) { return []; } };
  const preStore = L => { try { localStorage.setItem('cb_presets', JSON.stringify(L)); } catch (e) { err('A sablon nem menthető'); } };
  function preDraw() {
    const L = preLoad(), box = $('[data-prelist]');
    box.innerHTML = L.length ? L.map((p, i) => '<div><b>' + esc(p.name) + '</b><small>' + (Number(p.cfg.shots) >= 3 ? '3 képes csík' : '1 kép') + ' · ' + p.cfg.countdown + ' mp' + (p.event && p.event.deal ? ' · ' + esc(p.event.title) : '') + '</small><button type="button" data-preuse="' + i + '">Betöltés</button><button type="button" data-predel="' + i + '">Törlés</button></div>').join('') : '<small style="color:var(--mu)">Még nincs mentett beállítás.</small>';
  }
  $('[data-prelist]').addEventListener('click', async e => {
    const u = e.target.closest('[data-preuse]'), d = e.target.closest('[data-predel]'); const L = preLoad();
    if (d) { L.splice(Number(d.dataset.predel), 1); preStore(L); preDraw(); return; }
    if (u) { const p = L[Number(u.dataset.preuse)]; if (!p) return; const o = Object.assign({}, p.cfg); if (p.event && p.event.deal) o.event = p.event; S.cfg = Object.assign(S.cfg, await call(B.saveConfig, o)); await ensureEvent(); await loadTemplate(); await fillForm(); modeInfo(); $('[data-stmsg]').textContent = '„' + p.name + '” betöltve.'; }
  });
  /* ---------- v12: beállítások exportja / importja (gépkulcs és PIN nélkül) */
  const EXP_KEYS = ['camera', 'camId', 'camRes', 'mirror', 'shots', 'countdown', 'copies', 'printer', 'autoPrint', 'reviewSec', 'dccUrl', 'ui'];
  $('[data-import]').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    try { const j = JSON.parse(await f.text()); if (!j || j.crazyBooth !== 1) throw new Error('Ez nem Crazy Booth beállításfájl'); const o = {}; EXP_KEYS.forEach(k => { if (j.cfg && j.cfg[k] !== undefined) o[k] = j.cfg[k]; }); S.cfg = Object.assign(S.cfg, await call(B.saveConfig, o)); if (Array.isArray(j.presets)) preStore(j.presets); await fillForm(); modeInfo(); $('[data-stmsg]').textContent = 'Beállítások betöltve.'; }
    catch (x) { $('[data-stmsg]').textContent = 'Importálás: ' + x.message; }
  });
  /* 0.20.18: hová ment a gép (Kezelő → Tárhely) */
  async function picInfo() {
    const m = $('[data-picmsg]'), b = $('[data-picdef]'); if (!m || !B.picInfo) return;
    try { const i = await call(B.picInfo); m.textContent = 'A képek helye: ' + i.root + (i.bad ? ' – a választott hely (' + i.set + ') nem elérhető, ezért az alap mappába ment' : ''); if (b) b.hidden = !i.set; } catch (e) { m.textContent = ''; }
  }
  function tplInfo() { picInfo(); sbSlots(); { const tb = $('[data-tplback]'); if (tb) tb.hidden = !(S.tpl && /^a gépen/.test(S.tplName || '')); } /* 12-12: a rétegszerkesztővel mentett sablonról is vissza lehessen állni */ const pv = $('[data-tplprev]'); if (pv) { pv.hidden = !(S.tpl && S.tpl.img); if (S.tpl && S.tpl.img) pv.src = S.tpl.img.src; } const el = $('[data-tplinfo]'); if (el) el.textContent = 'Sablon: ' + (S.tpl ? S.tplName + ' · ' + S.tpl.shots + ' fotó' : (S.cfg.event && S.cfg.event.deal ? 'nincs – alap keret' : 'nincs rendezvény kiválasztva – alap keret')); }
  /* a panelből visszatérve a sablon újratöltődik */
  /* v0.9.1: a panel-ablak bezárásakor (sablonszerkesztő) azonnal újratöltjük a sablont */
  if (B.onChildClosed) B.onChildClosed(() => { if (S.tplEditing) window.dispatchEvent(new Event('focus')); });
  window.addEventListener('focus', async () => { if (!S.tplEditing || S.busy) return; S.tplEditing = false; if (S.cfg.event) S.cfg.event.template = true; await loadTemplate(); tplInfo(); modeInfo(); });
  /* ---------- s5/s6: kezdőképernyő testreszabása (felirat, szín, háttérkép vagy ismétlődő videó) – IndexedDB-ben, a gépen */
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open('crazybooth', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const kvGet = async k => { const d = await idb(); return new Promise(res => { const q = d.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); };
  const kvSet = async (k, v) => { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('kv', 'readwrite'); if (v === undefined) t.objectStore('kv').delete(k); else t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); };
  let bgUrl = '';
  const xmasOn = () => new Date().getMonth() === 11;
  async function screenApply() {
    let sc = {}; try { sc = (await kvGet('screen')) || {}; } catch (e) { sc = {}; }
    /* 2026-12-04: üres felirat / alcím nem jelenik meg (a helytartó csak a beállításnál látszik); a logó kikapcsolható, és az eredeti logó */
    $('[data-st1]').textContent = sc.t1 || '';
    $('[data-st2]').textContent = sc.t2 || '';
    const br = $('[data-brand]'); if (sc.brand) br.textContent = sc.brand; else br.innerHTML = sc.logo === false ? '' : '<i class="ec-logo" role="img" aria-label="EventCrazy"></i>';
    document.documentElement.style.setProperty('--o', sc.color || '#E8894A');
    document.documentElement.style.setProperty('--g', sc.color ? 'linear-gradient(120deg,' + sc.color + ' 0%,' + sc.color + ' 100%)' : 'linear-gradient(120deg,#E8894A 0%,#F2B35B 100%)');
    /* 12-04: ugyanazt a hátteret nem rajzoljuk újra (a videó minden beállítás-frissítéskor elölről indult → szakadozott) */
    const box = $('[data-bgm]'), bk = sc.bg instanceof Blob ? 'bg:' + sc.bg.size + ':' + sc.bg.type : (xmasOn() && sc.xmas !== false ? 'xmas' : '');
    if (bk && bk === S.bgKey && box.firstChild) return sc;
    S.bgKey = bk; if (bgUrl) { URL.revokeObjectURL(bgUrl); bgUrl = ''; } box.innerHTML = '';
    if (sc.bg instanceof Blob) { bgUrl = URL.createObjectURL(sc.bg); box.innerHTML = /^video\//.test(sc.bg.type) ? '<video autoplay muted loop playsinline src="' + bgUrl + '"></video>' : '<img alt="" src="' + bgUrl + '">'; }
    /* 2026-12-04: karácsonyi háttérvideó decemberben (dec. 31-ig) alapból – kikapcsolható; a saját háttér elsőbbséget kap */
    else if (xmasOn() && sc.xmas !== false) {
      try { if (!window.CB_XMAS_BG) await loadScript('xmas-bg.js'); if (!S.xmasUrl) { const b = atob(window.CB_XMAS_BG.split(',')[1]), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); S.xmasUrl = URL.createObjectURL(new Blob([u], { type: 'video/mp4' })); } if (!box.innerHTML) box.innerHTML = '<video autoplay muted loop playsinline src="' + S.xmasUrl + '"></video>'; } catch (e) { B.log('karácsonyi háttér: ' + e.message); }
    }
    return sc;
  }
  async function screenForm() {
    const sc = await screenApply();
    $('#sc-t1').value = sc.t1 || ''; $('#sc-t2').value = sc.t2 || ''; $('#sc-brand').value = sc.brand || ''; $('#sc-logo').checked = sc.logo !== false; $('#sc-xmas').checked = sc.xmas !== false; $('#sc-color').value = sc.color || '#E8894A';
    $('[data-bginfo]').textContent = sc.bg instanceof Blob ? 'Háttér: ' + (/^video/.test(sc.bg.type) ? 'videó' : 'kép') + ' (' + Math.round(sc.bg.size / 1048576 * 10) / 10 + ' MB)' : (xmasOn() && sc.xmas !== false ? 'Háttér: karácsonyi videó (december 31-ig)' : 'Háttér: alap (sötétkék)');
  }
  $('[data-bgfile]').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.size > 300 * 1048576) { $('[data-stmsg]').textContent = 'A fájl túl nagy (legfeljebb 300 MB).'; return; }
    try { const sc = (await kvGet('screen')) || {}; sc.bg = f; await kvSet('screen', sc); await screenForm(); $('[data-stmsg]').textContent = 'Háttér beállítva.'; } catch (x) { $('[data-stmsg]').textContent = 'A háttér nem menthető: ' + x.message; }
  });
  /* 12-04: átnevezve – a Kamera-panel azonos nevű függvénye felülírta, így DSLR-nél is látszottak a webkamerás mezők */
  function camFormRows() { const f = $('[data-form]'), web = f.elements.camera.value !== 'dcc'; f.querySelectorAll('[data-web]').forEach(x => { x.hidden = !web; }); f.querySelectorAll('[data-dcc]').forEach(x => { x.hidden = web; }); }
  $('[data-form]').elements.camera.addEventListener('change', camFormRows);
  function modeInfo() { $('[data-modeinfo]').textContent = S.cfg.boothKey ? '' : '⚠ nincs gépkulcs: QR és online galéria kikapcsolva (F2)'; }   /* 2026-12-01: a főképernyőre nem kell felirat (kamera, fotószám, deal, sablon) – csak a gépkulcs hiánya */
  /* ---------- kezelőpult: fülek a vendég útja szerint, keresés, indulás előtti ellenőrzés, szünet */
  function tab(t) {
    $('[data-stq]').value = ''; search('');
    document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    document.querySelectorAll('[data-pane]').forEach(p => p.classList.toggle('on', p.dataset.pane === t));
    if (t === 'ov') preflight();
    if (t === 'hw') updInfo();
    if (t === 'sx') sxDraw();
    const tb = document.querySelector('[data-tab="' + t + '"]'); if (tb && tb.scrollIntoView) tb.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  /* 2026-12-01: Statisztika fül – a kiválasztott rendezvény számai ezen a gépen (fotók, nyomtatás, feltöltés, papír, óránkénti forgalom) */
  async function sxDraw() {
    const box = $('[data-sx]'), ev = S.cfg.event || {};
    if (!ev.ev) { box.innerHTML = '<p class="st-up">Nincs kiválasztott rendezvény.</p>'; return; }
    let L = [], st = {}; try { L = (await B.list(ev.ev)).v || []; } catch (e) { L = []; } try { const r = await B.cloudStatus(); st = (r && r.ok && r.v) || {}; } catch (e) { st = {}; }
    const ph = L.filter(x => !x.video), vid = L.length - ph.length, pc = counts()[ev.ev] || { total: 0, ph: {} }, printed = Object.keys(pc.ph || {}).length;
    const qp = Array.isArray(st.qp) ? new Set(st.qp) : null, wait = qp ? L.filter(x => qp.has(x.photo)).length : null;
    const n = v => Number(v || 0).toLocaleString('hu-HU'), pct = (a, b) => b ? Math.round(a * 100 / b) + '%' : '–';
    const tile = (v, l, c) => '<div class="sx-t' + (c ? ' ' + c : '') + '"><b>' + v + '</b><span>' + esc(l) + '</span></div>';
    const hrs = {}; L.forEach(x => { const h = new Date(x.t).getHours(); hrs[h] = (hrs[h] || 0) + 1; }); const hk = Object.keys(hrs).map(Number).sort((a, b) => a - b), mx = Math.max(1, ...Object.values(hrs));
    const t0 = L.length ? new Date(Math.min(...L.map(x => x.t))) : null, t1 = L.length ? new Date(Math.max(...L.map(x => x.t))) : null, hm = d => d.toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' });
    const peak = hk.length ? hk.reduce((a, b) => hrs[b] > hrs[a] ? b : a) : null;
    let h = '<section class="st-grp"><h3 class="st-h"><svg><use href="#i-sx"/></svg>' + esc(ev.title || 'Rendezvény') + '</h3><div class="sx-g">' +
      tile(n(ph.length), 'fotó') + (vid ? tile(n(vid), 'videó') : '') + tile(n(pc.total), 'nyomat') + tile(pct(printed, ph.length), 'képek nyomtatva') + tile(printed ? (pc.total / printed).toLocaleString('hu-HU', { maximumFractionDigits: 1 }) : '–', 'példány / kép') + '</div>' +
      (t0 ? '<p class="st-up">Első fotó ' + hm(t0) + ', utolsó ' + hm(t1) + (peak !== null ? ' · legforgalmasabb óra: ' + peak + ':00 (' + hrs[peak] + ' kép)' : '') + '</p>' : '') + '</section>';
    h += '<section class="st-grp"><h3 class="st-h"><svg><use href="#i-af"/></svg>Feltöltés az online galériába</h3>' + (!S.cfg.boothKey ? '<p class="st-up">Nincs gépkulcs – a képek nem töltődnek fel.</p>' :
      '<div class="sx-g">' + (wait === null ? tile(n(st.queued), 'vár (minden rendezvény)', st.queued ? 'mid' : '') : tile(n(L.length - wait), 'feltöltve', 'ok') + tile(n(wait), 'feltöltésre vár', wait ? 'mid' : '')) + (st.bad ? tile(n(st.bad), 'elutasítva', 'bad') : '') + tile(n(st.guests), 'vendégadat vár') + '</div>' +
      '<p class="st-up">' + (st.err ? 'Utolsó hiba: ' + esc(st.err) : navigator.onLine ? 'Az internetkapcsolat rendben.' : 'Nincs internet – a képek a gépen várnak, és maguktól feltöltődnek.') + '</p>') + '</section>';
    if (!remote()) h += '<section class="st-grp"><h3 class="st-h"><svg><use href="#i-pr"/></svg>Papír</h3><div class="sx-g">' + printList().map(p => { const l = paperLeft(p); return tile(l === null ? '–' : n(l), pName(p), l === 0 ? 'bad' : l !== null && l < 30 ? 'mid' : ''); }).join('') + '</div><p class="st-up">Hátralévő lapok nyomtatónként (a Nyomtatás fülön állítható).</p></section>';
    if (hk.length > 1) h += '<section class="st-grp"><h3 class="st-h"><svg><use href="#i-sx"/></svg>Fotók óránként</h3><div class="sx-h">' + hk.map(k => '<div title="' + k + ':00 – ' + hrs[k] + ' kép"><i style="height:' + Math.max(4, Math.round(hrs[k] / mx * 100)) + '%"></i><small>' + k + '</small><em>' + hrs[k] + '</em></div>').join('') + '</div></section>';
    box.innerHTML = h;
  }
  $('[data-tabs]').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) tab(b.dataset.tab); });
  /* keresés: minden fülön, a találatok látszanak, a többi elrejtve */
  const norm = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  function search(q) {
    q = norm(q.trim()); const panes = document.querySelectorAll('[data-pane]'); let hit = 0;
    $('[data-form]').classList.toggle('srch', !!q);
    panes.forEach(p => {
      let ph = 0;
      /* 0.18: csoportokban (.st-grp); ha a csoport címe illik, az egész csoport látszik */
      p.querySelectorAll('.st-grp').forEach(g => {
        const h = g.querySelector(':scope > .st-h'), gm = !q || norm(h ? h.textContent : '').includes(q); let gh = 0;
        g.querySelectorAll(':scope > label, :scope > .st-row > label, :scope > .st-b, :scope > .st-ev, :scope > .st-tpl, :scope > .st-slots, :scope > .st-modes, :scope > .st-pre, :scope > .st-prel, :scope > .st-upd, :scope > p').forEach(el => {
          const m = gm || norm(el.textContent + ' ' + [...el.querySelectorAll('input[placeholder]')].map(i => i.placeholder).join(' ')).includes(q);
          el.classList.toggle('st-hide', !m); if (m) gh++;
        });
        g.classList.toggle('st-hide', !!q && !gh); if (q) ph += gh;
      });
      p.classList.toggle('hit', !!ph); hit += ph;
    });
    $('[data-stnone]').hidden = !q || !!hit;
  }
  $('[data-stq]').addEventListener('input', e => search(e.target.value));

  /* a felület saját beállításai (cfg.ui) */
  const UI_NUM = ['gbTol', 'cdNext', 'groupCd', 'videoSec', 'gbSec', 'paperRoll', 'spinSec', 'spinCd', 'drawSec'], UI_CHK = ['ctlTop', 'bestOf', 'retake', 'music', 'getReady', 'frameGuide', 'station', 'shareQr', 'shareEmail', 'airdrop', 'formBefore', 'osk', 'sticker', 'spinVertical', 'pinOff', 'startFull', 'drawVideo', 'dccShow', 'lvShoot', 'expoAuto', 'aiStkName'], UI_SEL = ['aiModel', 'aiStkPaper', 'aiStkN', 'camRot', 'paperSize', 'printFit', 'printLand', 'printMode', 'printWhere', 'askName', 'lanQr', 'stickerGrid', 'stickerPrinter', 'spinCam'], UI_LIM = ['limitPhoto', 'limitEvent', 'stickerBleed'], UI_TXT = ['aiStkCustom', 'questions', 'consentText', 'lanSsid'];
  const UI_PRN = ['printScale', 'printDx', 'printDy'];
  const verGe = (a, b) => { const x = String(a || '0').split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return true; };
  const prOpt = () => { const u = Object.assign({}, UI_DEF, U()); return { paper: u.paperSize, fit: u.printFit, scale: u.printScale, dx: u.printDx, dy: u.printDy, engine: u.printEngine || '', cut2: !!(S.cutOnce || (S.tpl && (S.tpl.strip || dupHalves(S.tpl)))) }; };   /* 12-14: két egyforma csík a lapon = 2×6" csík – a gépen szerkesztett sablonnál is (a 2 inch-es vágás kell) */
  const UI_DEF = { gbTol: 50, aiModel: '', aiStkPaper: '4x7', aiStkN: '9', aiStkTheme: 'emoji', aiStkCustom: '', aiStkName: true, expoAuto: true, camRot: '0', drawSec: 20, drawVideo: true, cdNext: 2, groupCd: 6, videoSec: 10, gbSec: 30, paperRoll: 400, bestOf: false, retake: true, music: false, getReady: true, frameGuide: true, station: false, printMode: 'one', printWhere: 'local', limitPhoto: 0, limitEvent: 0, paperSize: '4x6', printLand: '', printFit: 'cover', printScale: 100, printDx: 0, printDy: 0, shareQr: true, shareEmail: false, airdrop: false, formBefore: false, osk: true, askName: 'opt', lanQr: 'off', sticker: false, stickerGrid: '4', stickerPrinter: '', stickerBleed: 1.5, spinSec: 8, spinCd: 5, spinVertical: true, spinCam: '', pinOff: false, startWindowed: false, questions: '', consentText: '', lanSsid: '' };
  const CLR = { b: 'u-cb', c: 'u-cc', s: 'u-cs', w: 'u-cw' };
  const clrLbl = () => Object.keys(CLR).forEach(k => { const v = Number($('#' + CLR[k]).value) || 0; $('[data-cv=' + k + ']').textContent = v > 0 ? '+' + v : String(v); });
  function uiForm() {
    gbList().then(gbSettings).catch(() => {});
    const u = Object.assign({}, UI_DEF, U()), on = modeList();
    UI_NUM.forEach(k => { $('#u-' + k).value = u[k]; });
    UI_CHK.forEach(k => { $('#u-' + k).checked = !!u[k]; });
    UI_SEL.concat(UI_LIM, UI_TXT, UI_PRN).forEach(k => { $('#u-' + k).value = u[k]; });
    if (!u.limEv || u.limEv !== ((S.cfg.event && S.cfg.event.ev) || '')) { $('#u-limitPhoto').value = 0; $('#u-limitEvent').value = 0; }
    $('[data-prpinfo]').textContent = verGe(S.cfg.version, '0.14.0') ? 'A papírméretet a nyomtató-meghajtóban is állítsd ugyanerre. Próbanyomattal ellenőrizd az illesztést.' : 'A papírméret és az illesztés a program 0.14.0-s változatától működik (most: ' + (S.cfg.version || '?') + ').';
    if (!$('#u-consentText').value) $('#u-consentText').value = CONSENT_DEF;
    document.querySelectorAll('[data-maconly]').forEach(x => { x.hidden = !S.cfg.mac; });
    /* v0.13: megosztási opciók – ha az e-mail nem jelenhet meg, a beállítás megmondja, miért */
    const emw = !B.guest ? 'Az e-mailes küldéshez a program újabb változata kell.' : !S.cfg.boothKey ? 'Az e-mail gomb csak párosított gépen jelenik meg (Beállítások → Párosítás).' : !(S.cfg.event && S.cfg.event.deal) ? 'Az e-mail gomb csak akkor jelenik meg, ha a kiválasztott rendezvény deallel van összekötve.' : '';
    $('[data-shemhint]').textContent = emw; $('[data-shemhint]').hidden = !emw;
    $('#u-shareEmail').disabled = !B.guest; $('#u-formBefore').disabled = !B.guest; $('#u-lanQr').disabled = !B.lanStart;
    $('[data-laninfo]').textContent = !B.lanStart ? 'Ehhez a program 0.7.0-s vagy újabb változata kell.' : 'A vendég telefonja ugyanazon a Wi-Fi-n legyen, mint a gép (pl. a gép internetmegosztása / hotspotja).';
    if (B.lanInfo) B.lanInfo().then(r => { if (r && r.ok && r.v.ip) $('[data-laninfo]').textContent += ' A gép címe: ' + r.v.ip + (r.v.on ? ':' + r.v.port + ' (fut)' : ''); });
    const cl = colorAdj(); Object.keys(CLR).forEach(k => { $('#' + CLR[k]).value = cl[k]; }); clrLbl();
    const st = $('#u-station'); st.disabled = !B.printq; $('#u-printWhere').querySelector('option[value=station]').disabled = !B.printq;
    $('[data-stinfo]').textContent = B.printq ? 'A fotózó gépeken a „Hol nyomtasson?” legyen „Nyomtatóállomáson”, és mindegyik ugyanarra a rendezvényre legyen állítva.' : 'A nyomtatóállomáshoz a program 0.6.0-s vagy újabb változata kell.';
    const ev = (S.cfg.event && S.cfg.event.ev) || '-', pc = counts()[ev];
    $('[data-prcount]').textContent = 'Ezen a gépen ezen a rendezvényen eddig: ' + ((pc && pc.total) || 0) + ' nyomat.';
    const rec = !!(window.MediaRecorder && window.BoothClips);
    stkThemeForm();
    $('[data-modecheck]').innerHTML = Object.keys(MODES).map(k => { const dis = (MODES[k].clip && !rec) || ((k === 'ai' || k === 'aidraw') && !aiReady()); return '<label class="mchk' + (dis ? ' dis' : '') + '"><input type="checkbox" data-m="' + k + '"' + (on.includes(k) || (['aisticker', 'greenbox', 'aibg'].includes(k) && (U().modes || []).includes(k)) ? ' checked' : '') + (dis ? ' disabled' : '') + '>' + svgIco(MODES[k].ico) + '<b>' + MODES[k].name + '</b><small>' + ((k === 'ai' || k === 'aidraw') && !aiReady() ? aiWhy() : k === 'aisticker' && !stkReady() ? (S.cfg.boothKey ? 'válassz rendezvényt' : 'gépkulcs kell') : k === 'greenbox' && !gbReady() ? '⚠ adj hozzá háttérképet (lent: Greenbox és AI háttér)' : k === 'aibg' && !aiBgReady() ? '⚠ adj hozzá háttérképet (lent: Greenbox és AI háttér)' : MODES[k].sub) + '</small></label>'; }).join('');
  }
  /* AI matrica témaválasztó a Kezelőben: beépített + a panel témái + a gépen mentettek; mentés / törlés helyben */
  function stkThemeForm() {
    const sel = $('#u-aiStkTheme'); if (!sel) return; const cur = U().aiStkTheme || UI_DEF.aiStkTheme, pl = ((lsGet('cb_stp', null) || {}).list) || [], loc = lsGet('cb_stp_loc', []);
    const B0 = [['emoji', 'Pózok / emoji'], ['karacsony', 'Karácsonyi'], ['party', 'Buli'], ['sport', 'Sport'], ['elegans', 'Elegáns'], ['sajat', 'Csak a saját leírás']], op = (k, l) => '<option value="' + esc(k) + '"' + (k === cur ? ' selected' : '') + '>' + esc(l) + '</option>';
    sel.innerHTML = '<optgroup label="Beépített">' + B0.map(o => op(o[0], o[1])).join('') + '</optgroup>' + (pl.length ? '<optgroup label="A panel témái">' + pl.map(x => op(x.k, x.label)).join('') + '</optgroup>' : '') + (loc.length ? '<optgroup label="Ezen a gépen mentett">' + loc.map(x => op(x.k, x.label)).join('') + '</optgroup>' : '');
    const lib = stkLib().find(x => x.k === sel.value), dl = $('[data-act="stkdel"]'); if (dl) dl.hidden = !loc.some(x => x.k === sel.value);
    const ta = $('#u-aiStkCustom'); if (ta && lib && !ta.value) ta.placeholder = lib.prompt;
  }
  document.addEventListener('change', e => { if (e.target && e.target.id === 'u-aiStkTheme') { const dl = $('[data-act="stkdel"]'); if (dl) dl.hidden = !lsGet('cb_stp_loc', []).some(x => x.k === e.target.value); } });
  function aiSelRender() {
    const box = $('[data-aisel]'); if (!box) return; const c = aiCat(), sel = aiSelKeys(), cur = sel || aiStyles().map(x => x.k);
    const cu = aiCus() || {};
    box.innerHTML = (c.length ? c.map(x => '<label class="chk"><input type="checkbox" data-aik="' + esc(x.k) + '"' + (cur.includes(x.k) ? ' checked' : '') + '> ' + esc(x.label) + '</label>').join('') : '<p class="st-up">A stílusok listája a panelkapcsolat után jelenik meg (gépkulcs és internet kell).</p>') +
      /* 2026-12-08: egyéni utasítás (prompt) erre a rendezvényre, a meglévő stílusok mellé */
      '<div class="st-aicus"><label class="chk"><input type="checkbox" data-aicus' + (cu.on ? ' checked' : '') + '> Egyéni</label>' +
      '<input type="text" data-aicusl maxlength="30" placeholder="A gomb felirata, pl. Sonic" value="' + esc(cu.label || '') + '">' +
      '<textarea data-aicusp rows="4" maxlength="1500" placeholder="Az AI-nak szóló utasítás angolul, pl.: Turn the person into a playful cartoon caricature … Keep the face recognizable.">' + esc(cu.prompt || '') + '</textarea>' +
      '<small>Angolul írd – a modellek így a legpontosabbak. {nev}, {rendezveny}, {datum} helyettesítők használhatók. Szöveg a képre nem kerül.</small></div>';
  }
  function uiCollect() {
    const u = Object.assign({}, U());
    { const ev = S.cfg.event && S.cfg.event.ev, cbs = document.querySelectorAll('[data-aisel] [data-aik]'); if (ev && cbs.length) { u.aiSel = Object.assign({}, u.aiSel || {}); u.aiSel[ev] = [...cbs].filter(x => x.checked).map(x => x.dataset.aik); const ks = Object.keys(u.aiSel); if (ks.length > 30) delete u.aiSel[ks[0]]; }
      const cb = $('[data-aicus]'); if (ev && cb) { u.aiCus = Object.assign({}, u.aiCus || {}); const p = $('[data-aicusp]').value.trim(); u.aiCus[ev] = { on: cb.checked && !!p, label: $('[data-aicusl]').value.trim().slice(0, 30) || 'Egyéni', prompt: p.slice(0, 1500) }; const kc = Object.keys(u.aiCus); if (kc.length > 30) delete u.aiCus[kc[0]]; } }
    UI_NUM.forEach(k => { const v = Number($('#u-' + k).value); if (v > 0) u[k] = v; });
    UI_CHK.forEach(k => { u[k] = $('#u-' + k).checked; });
    UI_SEL.forEach(k => { u[k] = $('#u-' + k).value; });
    UI_TXT.forEach(k => { u[k] = $('#u-' + k).value.trim(); }); if (u.consentText === CONSENT_DEF) u.consentText = '';
    UI_LIM.forEach(k => { u[k] = Math.max(0, Number($('#u-' + k).value) || 0); });
    if ($('#u-aiStkTheme')) u.aiStkTheme = $('#u-aiStkTheme').value; u.limEv = (S.cfg.event && S.cfg.event.ev) || '';
    /* v0.14: papír-illesztés – a nagyítás 90–110 %, az eltolás ±5 mm */
    u.printScale = Math.min(110, Math.max(90, Number($('#u-printScale').value) || 100)); ['printDx', 'printDy'].forEach(k => { u[k] = Math.min(5, Math.max(-5, Number($('#u-' + k).value) || 0)); });
    u.stickerBleed = Math.min(5, u.stickerBleed);
    u.color = {}; Object.keys(CLR).forEach(k => { u.color[k] = Number($('#' + CLR[k]).value) || 0; });
    const pr = [...document.querySelectorAll('[data-prn]:checked')].map(x => x.dataset.prn); u.printers = pr;
    if (u.printWhere === 'station' && u.station) u.printWhere = 'local';
    const m = [...document.querySelectorAll('[data-m]:checked')].map(x => x.dataset.m); u.modes = m.length ? m : ['photo'];
    return u;
  }
  async function musicInfo() { let m = null; try { m = await kvGet('music'); } catch (e) { /* */ } $('[data-musicinfo]').textContent = m && m.blob ? 'Zene: ' + m.name + ' (' + Math.round(m.blob.size / 1024) + ' KB)' : 'Nincs zene kiválasztva.'; }
  /* 12-25: kész matricaív fájlból – AI nélkül: vágóvonal, szürke szél fehérítése, előnézet, nyomtatás és vágás */
  /* 12-31: greenbox-háttérképek a gépen (max. 12, egyenként ~2400 px-re kicsinyítve) */
  $('[data-gbfile]').addEventListener('change', async e => {
    const fs = Array.from(e.target.files || []); e.target.value = ''; if (!fs.length) return;
    const L = await gbList(), msg = $('[data-gbmsg]');
    for (const f of fs) { if (L.length >= 12) { msg.textContent = 'Legfeljebb 12 háttér lehet.'; break; }
      try { const im = await loadImg(URL.createObjectURL(f)), k = Math.min(1, 2400 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        L.push({ n: f.name.replace(/\.[^.]+$/, '').slice(0, 30), b: c.toDataURL('image/jpeg', 0.9) }); } catch (x) { msg.textContent = f.name + ': ' + x.message; } }
    await kvSet('gbbgs', L); S.gbL = L; await gbSettings(); B.log('greenbox: ' + L.length + ' háttér');
  });
  $('[data-stkready]').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.size > 25 * 1024 * 1024) { $('[data-stmsg]').textContent = 'A kép túl nagy (max. 25 MB).'; return; }
    if (S.cfgDirty) { const sb = $('[data-act=save]'); if (sb) sb.click(); await sleep(600); }
    try {
      const img = await loadImg(URL.createObjectURL(f)), paper = stkCfg().paper, { sheet, polys } = stkBuild(img, paper);
      B.log('kész matricaív fájlból: ' + f.name + ' – ' + polys.length + ' matrica, papír ' + paper);
      S.mode = 'aisticker'; S.stk = { sheet, polys, paper }; S.lastPhoto = null; S.aiInfo = { style: 'Kész matricaív' };
      stkPreview(sheet, polys);
      S.shots = [img]; S.pool = null; S.pick = false; S.pending = null; S.copies = 1; $('[data-cpn]').textContent = 1; S.busy = false; aiReview(true);
    } catch (x) { $('[data-stmsg]').textContent = 'Kész matricaív: ' + x.message; }
  });
  $('[data-stkfile]').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.size > 25 * 1024 * 1024) { $('[data-stmsg]').textContent = 'A kép túl nagy (max. 25 MB).'; return; }
    if (!(S.cfg && S.cfg.event && S.cfg.event.ev)) { $('[data-stmsg]').textContent = 'Előbb válaszd ki a rendezvényt (az AI rendezvényhez kötött).'; return; }
    if (S.cfgDirty) { const sb = $('[data-act=save]'); if (sb) sb.click(); await sleep(600); }
    let img; try { img = await loadImg(URL.createObjectURL(f)); } catch (x) { $('[data-stmsg]').textContent = x.message; return; }
    B.log('AI matrica külső fotóból: ' + f.name + ' (' + img.naturalWidth + '×' + img.naturalHeight + ')');
    runAiSticker(img);
  });
  $('[data-musicfile]').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.size > 15 * 1024 * 1024) { $('[data-stmsg]').textContent = 'A zenefájl túl nagy (max. 15 MB).'; return; }
    try { await kvSet('music', { name: f.name, blob: f }); await musicInfo(); $('#u-music').checked = true; $('[data-stmsg]').textContent = 'Zene beállítva – a Mentés gombbal véglegesítsd.'; } catch (x) { $('[data-stmsg]').textContent = 'A zene nem menthető: ' + x.message; }
  });

  /* nyomtatók: kiválasztás, papír (lap), új tekercs, próbanyomat, a rendszer szerinti állapot */
  const prState = p => { const r = String(p.reasons || ''); if (/media-empty|media-needed/.test(r)) return ['bad', 'kifogyott a papír / szalag']; if (/offline|connecting/.test(r) || p.state === '5') return ['bad', 'nem elérhető (ki van kapcsolva?)']; if (/media-low|marker-supply-low/.test(r)) return ['mid', 'fogy a papír / szalag']; if (p.state === '4') return ['ok', 'nyomtat']; return ['ok', p.state ? 'kész' : '']; };
  async function prForm() {
    let L = []; try { L = (await call(B.printers)) || []; } catch (e) { L = []; }
    S.prSys = L; const sel = printList().filter(Boolean), box = $('[data-prlist]');
    const pxb = $('[data-pxcheck]'); if (pxb) pxb.hidden = !window.PixCut;
    const sp = $('[data-stprn]'); sp.innerHTML = '<option value="">(az első nyomtató)</option>' + (window.PixCut ? '<option value="pixcut"' + (U().stickerPrinter === 'pixcut' ? ' selected' : '') + '>Liene PixCut S1 – nyomtat és vág (USB)</option>' : '') + L.map(p => '<option' + (p.name === U().stickerPrinter ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('');
    /* 12-23: a Liene PixCut (USB, nem rendszernyomtató) is a listában – a matricákhoz, állapottal */
    const pxRow = window.PixCut ? '<div class="pr-i"><label class="chk"><b>Liene PixCut S1</b> <small>(matrica: nyomtat és vág, USB)</small> <small class="pr-mid" data-pxst>· keresés…</small></label><button type="button" class="big ghost sm" data-act="pxcheck">Ellenőrzés</button><button type="button" class="big ghost sm" data-act="stickertest">Próba-ív</button></div>' : '';
    if (pxRow) pxConnected().then(on => { const e = $('[data-pxst]'); if (e) { e.textContent = on ? '· csatlakoztatva' : '· nincs csatlakoztatva (USB, bekapcsolva?)'; e.className = on ? 'pr-ok' : 'pr-bad'; } });
    if (!L.length) { box.innerHTML = pxRow + '<p class="st-up">Nincs telepített nyomtató ezen a gépen.</p>'; return; }
    box.innerHTML = pxRow + L.map(p => { const on = sel.includes(p.name) || (!sel.length && p.def), left = paperLeft(p.name), st = prState(p);
      return '<div class="pr-i"><label class="chk"><input type="checkbox" data-prn="' + esc(p.name) + '"' + (on ? ' checked' : '') + '> <b>' + esc(p.name) + '</b>' + (p.def ? ' <small>(alapértelmezett)</small>' : '') + (st[1] ? ' <small class="pr-' + st[0] + '">· ' + esc(st[1]) + '</small>' : '') + '</label>' +
        '<span class="pr-pp">Papír: <input type="number" min="0" max="5000" data-paper="' + esc(p.name) + '" value="' + (left === null ? '' : left) + '" placeholder="–"> lap</span>' +
        '<button type="button" class="big ghost sm" data-act="roll" data-name="' + esc(p.name) + '">Új tekercs</button><button type="button" class="big ghost sm" data-act="testprint" data-name="' + esc(p.name) + '">Próbanyomat</button>' + (B.printPrefs ? '<button type="button" class="big ghost sm" data-act="prprefs" data-name="' + esc(p.name) + '">Nyomtató beállításai</button>' : '') + '</div>'; }).join('');
  }
  $('[data-prlist]').addEventListener('change', e => { const i = e.target.closest('[data-paper]'); if (i) { if (i.value === '') { const p = paper(); delete p[i.dataset.paper]; lsSet('cb_paper', p); } else paperSet(i.dataset.paper, i.value); $('[data-stmsg]').textContent = 'Papír: ' + i.dataset.paper + ' – ' + (i.value || 'nincs számolva'); } });
  Object.values(CLR).forEach(id => $('#' + id).addEventListener('input', clrLbl));

  /* indulás előtti ellenőrzés */
  /* 0.19.14: az Áttekintés magától frissül, amíg nyitva van (20 mp-enként, csendben – a régi eredmény látszik a frissítésig) */
  setInterval(() => { if (S.scr === 'settings' && document.querySelector('[data-pane="ov"].on') && !S.pfBusy) preflight(true); }, 20000);
  async function preflight(quiet) {
    if (S.pfBusy) return; S.pfBusy = true;
    try { await preflight1(quiet); } finally { S.pfBusy = false; }
  }
  /* 12-10: az ellenőrzés egyik lépése sem akadhat el („Ellenőrzés…” beragadt, amikor a gép közben lecsatlakozott) */
  const tmo = (p, ms, what) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error(what + ' nem válaszolt ' + Math.round(ms / 1000) + ' mp alatt')), ms))]);
  async function preflight1(quiet) {
    const box = $('[data-preflight]'), L = [], add = (st, t, d) => L.push([st, t, d || '']);
    if (!quiet || !box.children.length) box.innerHTML = '<p class="st-up">Ellenőrzés…</p>';
    if (S.cfg.mock) add('mid', 'Próbamód', 'a program próbamódban fut – éles rendezvény előtt indítsd normálisan');
    try {
      if (WEB()) { const st = await webStream(); const s0 = st.getVideoTracks()[0]; const t = s0.getSettings(); add('ok', 'Kamera', (s0.label || 'webkamera') + ' · ' + (t.width || '?') + '×' + (t.height || '?')); }
      else { const r = await tmo(call(B.camInit), 25000, 'a fényképezőgép'); S.camBadAt = 0; S.camName = typeof r === 'string' && r ? r : ''; add('ok', 'Kamera', S.camName ? S.camName + ' csatlakozva' : 'tükörreflexes gép (digiCamControl) csatlakozik'); }
    } catch (e) { add(S.cfg.mock ? 'mid' : 'bad', 'Kamera', e.message); }
    const ms = modeList(), clips = ms.filter(k => MODES[k].clip);
    if (clips.length) add(window.MediaRecorder ? 'ok' : 'bad', 'Videó', window.MediaRecorder ? (window.BoothClips.pickMime().indexOf('mp4') >= 0 ? 'MP4' : 'WebM') + ' formátumban' : 'ezen a gépen nem készíthető videó');
    const px = await pxConnected();
    if (px) add('ok', 'Matricanyomtató', 'Liene PixCut S1 csatlakoztatva');
    if (ms.some(k => !MODES[k].clip && !(k === 'aisticker' && px))) {
      if (remote()) {
        try { const q = await tmo(call(B.printq, 'GET', '/print/status?ev=' + (S.cfg.event && S.cfg.event.ev)), 15000, 'a nyomtatóállomás'); add(q.stations && q.stations.length ? 'ok' : 'mid', 'Nyomtatás', 'nyomtatóállomáson' + (q.stations && q.stations.length ? ' (' + q.stations.join(', ') + ')' : ' – az elmúlt 10 percben nem jelentkezett állomás') + (q.new ? ' · sorban: ' + q.new : '')); }
        catch (e) { add('bad', 'Nyomtatás', 'nyomtatóállomás: ' + e.message); }
      } else {
        try {
          const pr = ((await tmo(B.printers(), 12000, 'a nyomtatólista')).v) || [];
          if (!(U().printers || []).filter(Boolean).length && !S.cfg.printer) add('bad', 'Nyomtató', 'nincs kiválasztva – a Nyomtatás fülön jelöld be, melyikre nyomtasson'); else
          printList().forEach(name => {
            const p = name ? pr.find(x => x.name === name) : (pr.find(x => x.def || x.isDefault) || pr[0]);
            if (!p) { add('bad', 'Nyomtató', name ? '„' + name + '” nem található' : 'nincs nyomtató'); return; }
            const st = prState(p), left = paperLeft(p.name), lp = left === null ? '' : ' · papír: ' + left + ' lap';
            add(left === 0 ? 'bad' : st[0] === 'bad' ? 'bad' : (st[0] === 'mid' || (left !== null && left <= 30)) ? 'mid' : 'ok', 'Nyomtató', p.name + (name ? '' : ' (alapértelmezett)') + (st[1] ? ' · ' + st[1] : '') + lp + (left === null ? ' · a papír nincs számolva (Nyomtatás fül)' : ''));
          });
        } catch (e) { add('bad', 'Nyomtató', e.message); }
        if (B.dnp) { await tmo(dnpPoll(!S.dnp), 25000, 'a DNP-számláló').catch(() => {}); if (S.dnp) add(S.dnp.left == null ? 'ok' : S.dnp.left <= 30 ? 'mid' : 'ok', 'DNP-számláló', S.dnp.left != null ? 'a nyomtató szerint ' + S.dnp.left + ' lap maradt' + (S.dnp.init ? ' (tekercs: ' + S.dnp.init + ')' : '') + ' · ' + new Date(S.dnp.at).toLocaleTimeString('hu-HU', { hour: '2-digit', minute: '2-digit' }) : S.dnp.why); }
      }
    }
    add(navigator.onLine ? 'ok' : 'mid', 'Internet', navigator.onLine ? 'van kapcsolat' : 'nincs – a képek a gépen várnak, később feltöltődnek');
    add(S.cfg.boothKey ? 'ok' : 'mid', 'Gépkulcs', S.cfg.boothKey ? 'megadva' : 'nincs – QR és online galéria kikapcsolva (Gép fül)');
    try { const r = await tmo(B.cloudStatus(), 12000, 'a feltöltési sor'); if (r && r.ok) { const s = r.v; add(s.err ? 'bad' : s.queued ? 'mid' : 'ok', 'Feltöltés', s.err ? s.err : s.queued ? s.queued + ' kép vár feltöltésre' : 'minden feltöltve'); } } catch (e) { /* */ }
    const ev = S.cfg.event; add(ev && ev.deal ? 'ok' : 'mid', 'Rendezvény', ev && ev.deal ? ev.title + ' · ' + (ev.date || '') : 'nincs kiválasztva (Rendezvény fül)');
    add(S.tpl ? 'ok' : 'mid', 'Sablon', S.tpl ? S.tplName + ' · ' + S.tpl.shots + ' fotó' : 'alap keret');
    add('ok', 'Módok', ms.map(k => MODES[k].name).join(', '));
    if ((U().modes || []).some(k => k === 'ai' || k === 'aidraw')) {
      /* 0.17.1: a panel AI-kerete (felhasznált / keret) és a közös kredit; narancs, ha a kredit kevesebb, mint egy rendezvénynyi (200) képre elég */
      let st = !B.ai ? 'bad' : aiReady() ? 'ok' : 'mid', txt = !B.ai ? 'ehhez újabb program kell (ezen a gépen: v' + (S.cfg.version || '?') + ') – telepítsd a 0.17.1-et, utána a programból frissül' : aiReady() ? aiStyles().map(x => x.label).join(', ') + (aiSelKeys() ? ' (a gépen választva)' : ' (a panelből)') : 'nincs AI-stílus kiválasztva (Kezelő → Módok → AI-kép), vagy nincs rendezvény / gépkulcs';
      /* a kredit csak a 0.17.1-es programmal kérdezhető le – addig nem mutathatunk zöldet */
      if (aiReady() && !B.aiStatus) { st = 'mid'; txt += ' · az AI-kredit ezen a programváltozaton nem ellenőrizhető – frissíts: Gép fül → Program frissítése (0.17.1)'; }
      if (aiReady() && B.aiStatus) {
        try {
          const a = await tmo(call(B.aiStatus, S.cfg.event.ev), 15000, 'az AI-állapot');
          txt = aiStyles().map(x => x.label).join(', ') + ' · keret: ' + a.used + ' / ' + a.limit + ' kép felhasználva' + (a.left != null ? ' (még ' + a.left + ')' : '') + (a.imgs != null ? ' · AI-kredit: kb. ' + a.imgs + ' képre elég' : '');
          if (a.imgs == null) { st = 'mid'; txt += ' · az AI-kredit egyenlege most nem ismert – kérdezd az irodát'; }
          if (a.imgs != null && a.imgs < 200) { st = a.imgs < 1 ? 'bad' : 'mid'; txt += a.imgs < 1 ? ' – elfogyott az AI-kredit, szólj az irodának!' : ' – kevés lesz az AI-kredit: kb. ' + a.imgs + ' képre elég (egy rendezvényre ~200 kell), szólj az irodának'; }
          if (a.left != null && a.left < 1) { st = 'bad'; txt += ' – a rendezvény AI-kerete elfogyott'; }
        } catch (e) { st = 'mid'; txt += ' · a kredit most nem kérdezhető le (' + e.message + ')'; }
      }
      add(st, 'AI-kép', txt);
    }
    if (U().remoteAt) add('ok', 'Panel-beállítás', 'a deal adatlapjáról, ' + new Date(U().remoteAt * 1000).toLocaleString('hu-HU'));
    const d = new Date(); add(d.getFullYear() < 2026 ? 'bad' : 'ok', 'Óra', d.toLocaleString('hu-HU'));
    /* 0.20.7: tárhely – 85% fölött piros (90% fölött a panel Pumble-jelzést küld) */
    if (B.disk) { try { const k = await call(B.disk); S.disk = k.pct; add(k.pct >= 85 ? 'bad' : 'ok', 'Tárhely', k.pct + '% foglalt · ' + (k.free / 1e9).toFixed(k.free < 1e10 ? 1 : 0).replace('.', ',') + ' GB szabad' + (k.pct >= 85 ? ' – szabadíts fel helyet (Régi képek törlése lent)' : '')); } catch (e) { add('mid', 'Tárhely', 'nem mérhető: ' + e.message); } }
    if (S.pfDeep) { S.pfDeep = false; await deepChecks(add); }
    const bad = L.filter(x => x[0] === 'bad').length, mid = L.filter(x => x[0] === 'mid').length;
    diagProblems('áttekintés', L.filter(x => x[0] === 'bad' && x[1] !== 'Próbamód').map(x => x[1] + ': ' + x[2])); /* 2026-11-26: a hibák a panel naplójába is */
    /* a hibák és a figyelmeztetések (pl. kevés AI-kredit) röviden az összegzés alatt is */
    const why = x => { const t = String(x[2]), i = t.lastIndexOf(' – '); return i > 0 ? t.slice(i + 3) : t; };
    const probs = L.filter(x => x[0] === 'bad').concat(L.filter(x => x[0] === 'mid'));
    S.pfProbs = L.filter(x => x[0] !== 'ok').map(x => x[1] + ': ' + x[2]); S.pfAt = Date.now(); /* 2026-11-28: a panel csempéjére (beat → probs) */
    box.innerHTML = '<div class="pf-sum ' + (bad ? 'bad' : mid ? 'mid' : 'ok') + '"><p>' + (bad ? bad + ' hiba – javítsd indulás előtt' + (mid ? ', és ' + mid + ' figyelmeztetés' : '') : mid ? 'Indulhat, ' + mid + ' figyelmeztetéssel' : 'Minden rendben – indulhat a fotózás') + '</p>' +
      (probs.length ? '<ul>' + probs.map(x => '<li class="' + x[0] + '"><b>' + esc(x[1]) + ':</b> ' + esc(why(x)) + '</li>').join('') + '</ul>' : '') + '</div>' +
      L.map(x => '<div class="pf-i ' + x[0] + '"><i></i><b>' + esc(x[1]) + '</b><span>' + esc(x[2]) + '</span></div>').join('');
  }

  /* 2026-11-28: Diagnosztika – az Áttekintés ellenőrzései + élőkép-mérés, ütköző programok, kamerabeállítások;
     a végén a teljes naplót elküldi a panelbe (Napló → Szelfigépek) */
  async function deepChecks(add) {
    if (!WEB() && B.liveStart && B.liveFrame) {
      try {
        await call(B.liveStart); await lvAltOn(); await new Promise(r => setTimeout(r, 1800));
        const m = []; for (let k = 0; k < 3; k++) { const x = await lvLuma().catch(() => null); if (x) m.push(x.y); await new Promise(r => setTimeout(r, 350)); }
        await lvAltOff(); await call(B.liveStop).catch(() => {});
        const y = m.length ? Math.round(m.reduce((a, b) => a + b, 0) / m.length) : -1;
        add(y < 0 ? 'bad' : y < 15 ? 'bad' : y < 40 ? 'mid' : 'ok', 'Élőkép', y < 0 ? 'nem jön kép a fényképezőgépről' : 'fényesség ' + y + ' / 255' + (y < 15 ? ' – a vendég nem látja magát: Kamera panel → „Élőkép külön beállítással”' : y < 40 ? ' – sötétes' : ''));
      } catch (e) { add('bad', 'Élőkép', e.message); }
      if (B.camProps) { try { const P = await call(B.camProps) || {}; add('ok', 'Kamerabeállítás', ['iso', 'aperture', 'shutterspeed', 'whitebalance'].map(k => k === 'iso' ? 'ISO ' + ((P.iso || {}).cur || '?') : k === 'aperture' ? 'f/' + ((P.aperture || {}).cur || '?') : ((P[k] || {}).cur || '?')).join(' · ')); } catch (e) { add('mid', 'Kamerabeállítás', e.message); } }
    }
    if (B.procs) {
      try { const r = await call(B.procs); const L = (r && r.list) || []; add(L.length ? 'bad' : 'ok', 'Más kameraprogram', L.length ? 'a fényképezőgépet egyszerre csak egy program használhatja – zárd be: ' + L.join(', ') : 'nem fut'); } catch (e) { add('mid', 'Más kameraprogram', e.message); }
    } else if (!WEB()) add('mid', 'Más kameraprogram', 'ezen a programváltozaton nem ellenőrizhető – zárd be kézzel a LumaBootht / EOS Utilityt, ha fut');
    let ui = ''; try { const r = await B.uiInfo(); ui = r && r.ok ? r.v.v : ''; } catch (e) { /* */ }
    add('ok', 'Verzió', 'program ' + (S.cfg.version || '?') + (ui ? ' · build ' + ui : ''));
  }
  async function diagRun() {
    const b = document.querySelector('[data-act="diagrun"]'); if (b) { b.disabled = true; b.textContent = 'Fut…'; }
    try { for (let i = 0; i < 40 && S.pfBusy; i++) await new Promise(r => setTimeout(r, 250)); S.pfDeep = true; await preflight(false); S.pfDeep = false; D.full = true; diagNow('diagnosztika (kezelő)'); note('Diagnosztika kész – a napló elküldve a panelbe.'); }
    finally { if (b) { b.disabled = false; b.textContent = 'Diagnosztika'; } }
  }

  /* szünet-képernyő: üzenet, kamera ki, folytatás kézzel vagy a megadott időpontban */
  function standby() {
    const msg = $('#sb-msg').value.trim() || 'Hamarosan folytatjuk!', until = $('#sb-until').value;
    $('[data-sbmsg]').textContent = msg; $('[data-sbuntil]').textContent = until ? 'Folytatás: ' + until : '';
    S.sbUntil = until || '';
    if (S.stream) { S.stream.getTracks().forEach(t => t.stop()); S.stream = null; }
    show('standby'); B.log('szünet: ' + msg + (until ? ' (' + until + ')' : ''));
  }
  setInterval(() => {
    if (S.scr !== 'standby' || !S.sbUntil) return;
    const d = new Date(), now = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (now >= S.sbUntil) { S.sbUntil = ''; show('start'); initCam(); }
  }, 15000);
  /* ---------- 4. fázis: nyomtatás – több nyomtató (felváltva / tartalék), papírszámláló, korlátok, színkorrekció, nyomtatóállomás */
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') || d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* */ } };
  const ROLL = () => Number(U().paperRoll) || 400;   /* DNP DS620 4×6": 400 lap / tekercs */
  const paper = () => lsGet('cb_paper', {});
  const paperLeft = name => { const p = paper(); return p[name || ''] == null ? null : Number(p[name || '']); };
  const paperUse = (name, n) => { const p = paper(), k = name || ''; if (p[k] != null) { p[k] = Math.max(0, p[k] - n); lsSet('cb_paper', p); } };
  const paperSet = (name, n) => { const p = paper(); p[name || ''] = Math.max(0, Number(n) || 0); lsSet('cb_paper', p); };
  const printList = () => { const L = (U().printers || []).filter(Boolean); return L.length ? L : [S.cfg.printer || '']; };
  const pName = n => n || 'alapértelmezett nyomtató';
  /* nyomtatási korlát: képenként / rendezvényenként (ezen a gépen számolva) */
  const counts = () => lsGet('cb_prints', {});
  function allowed(photo, want) {
    const ev = (S.cfg.event && S.cfg.event.ev) || '-', c = counts()[ev] || { total: 0, ph: {} };
    /* 12-15: a keret csak arra a rendezvényre él, amelyikhez beállították (különben egy régi deal kerete a gépen ragadt) */
    const on = !!U().limEv && U().limEv === ev;
    let n = want; const lp = on ? Number(U().limitPhoto) || 0 : 0, le = on ? Number(U().limitEvent) || 0 : 0;
    if (lp && photo) n = Math.min(n, lp - (c.ph[photo] || 0));
    if (le) n = Math.min(n, le - c.total);
    return { n: Math.max(0, n), why: le && c.total >= le ? 'Elértük a rendezvény nyomtatási keretét – a képet QR-ral letöltheted.' : 'Ebből a képből már nem nyomtatható több – QR-ral letöltheted.' };
  }
  function counted(photo, n) {
    const ev = (S.cfg.event && S.cfg.event.ev) || '-', all = counts(), c = all[ev] || { total: 0, ph: {} };
    c.total += n; if (photo) c.ph[photo] = (c.ph[photo] || 0) + n; all[ev] = c; lsSet('cb_prints', all);
  }
  /* színkorrekció (a nyomtató „színprofilja”): fényerő, kontraszt, telítettség, melegség – -10…+10 */
  const colorAdj = () => Object.assign({ b: 0, c: 0, s: 0, w: 0 }, U().color || {});
  /* nyomtatás a helyi nyomtató(k)on: sorrend a mód szerint, hiba / papírhiány esetén a következő */
  /* 0.19.17: fekvő kép nyomtatása – „land”: fekvő lapként, elforgatás nélkül (Windows-alapértelmezés: a DNP-meghajtó a
     programból elforgatva küldött képet visszaforgatta és levágta); „rot”: elforgatva, álló lapként (Mac-alapértelmezés) */
  const landMode = cv => cv.width > cv.height && verGe(S.cfg.version, '0.19.17') && (U().printLand || (S.cfg.mac ? 'rot' : 'land')) === 'land';
  const prepPrint = (cv, adj) => { const l = landMode(cv); return { url: BoothCompose.toPrint(cv, adj, l), land: l }; };
  async function printLocal(dataUrl, copies) {
    let land = false; if (dataUrl && typeof dataUrl === 'object') { land = !!dataUrl.land; dataUrl = dataUrl.url; }
    const L = printList(), mode = U().printMode || 'one';
    let order = L.slice();
    if (mode === 'rr' && L.length > 1) { const i = (lsGet('cb_rr', 0) || 0) % L.length; order = L.slice(i).concat(L.slice(0, i)); lsSet('cb_rr', i + 1); }
    if (mode === 'one') order = [L[0]];
    let last = null;
    for (const name of order) {
      const left = paperLeft(name);
      if (left !== null && left < copies && order.length > 1) { last = new Error(pName(name) + ': kevés a papír'); continue; }
      try {
        await call(B.print, dataUrl, Object.assign(prOpt(), { copies, printer: name || undefined, land }));
        paperUse(name, copies); S.lastPrintAt = Date.now(); B.log('nyomtatva: ' + pName(name) + ' ×' + copies + (left !== null ? ' (papír: ' + Math.max(0, left - copies) + ')' : ''));
        return name;
      } catch (e) { last = e; B.log('nyomtatási hiba (' + pName(name) + '): ' + e.message); if (mode === 'one') break; }
    }
    throw last || new Error('Nincs elérhető nyomtató');
  }
  const remote = () => U().printWhere === 'station' && !!B.printq;
  /* a vendég nyomtatása: korlát → helyben vagy a nyomtatóállomásra */
  async function doPrint(canvas, copies, photo) {
    const a = allowed(photo, copies);
    if (!a.n) throw new Error(a.why);
    if (remote()) {
      const ev = S.cfg.event;
      await commit();
      const r = await call(B.printq, 'POST', '/print', { ev: ev.ev, photo, copies: a.n });
      counted(photo, a.n);
      return { remote: true, ahead: r.ahead || 0, n: a.n };
    }
    const name = await printLocal(prepPrint(canvas, colorAdj()), a.n);
    counted(photo, a.n);
    return { name, n: a.n };
  }
  async function print() {
    clearTimeout(S.idleT);
    if (S.mode === 'aisticker' && S.stk) return stkPrint();
    show('busy'); $('[data-busyt]').textContent = remote() ? 'Küldés a nyomtatóra…' : 'Nyomtatás…';
    try {
      const r = await doPrint($('[data-out]'), S.copies, S.lastPhoto);
      $('[data-busyt]').textContent = r.remote ? 'Elküldve! A fotót a nyomtatónál veheted át' + (r.ahead ? ' (előtted ' + r.ahead + ' kép).' : '.') : 'Kész! Vedd ki a fotót a nyomtatóból.' + (r.n < S.copies ? ' (' + r.n + ' példány – elérted a keretet)' : '');
      await sleep(r.remote ? 3500 : 2500); show('start'); warnings();
    } catch (e) { show('review'); err(e.message); idle(); }
  }
  /* 12-14: a galériába 12-03 óta csak a fél csík kerül (1:3) – újranyomtatáskor (és a nyomtatóállomáson) a lapra kétszer, egymás mellé kerül, mint az eredeti nyomatnál */
  function sheetFrom(img) {
    const w = img.naturalWidth, h = img.naturalHeight, c = document.createElement('canvas'), r = h / w;
    const strip = r > 2.7 && r < 3.3 ? 'p' : (w / h > 2.7 && w / h < 3.3 ? 'l' : '');
    c.width = strip === 'p' ? w * 2 : w; c.height = strip === 'l' ? h * 2 : h; const g = c.getContext('2d');
    g.drawImage(img, 0, 0); if (strip === 'p') g.drawImage(img, w, 0); if (strip === 'l') g.drawImage(img, 0, h);
    c.cbStrip = !!strip; return c;
  }
  async function reprint() {
    const img = await loadImg(S.photoSrc);
    /* 12-23: AI matrica a galériából – újra kiszámolt vágóvonallal a PixCut-re (a galéria a nyers AI-képet tárolja); régebbi ívnél: csak AI matrica módban, álló 9:16 körüli kép */
    const ms = U().modes || [], ar = img.naturalWidth / img.naturalHeight;
    if (window.PixCut && (stkIdHas(S.lastPhoto) || (ms.includes('aisticker') && !ms.includes('ai') && !ms.includes('aidraw') && ar > 0.5 && ar < 0.62))) {
      show('busy'); const say = tx => { $('[data-busyt]').textContent = tx; };
      try { const st = stkBuild(img, '4x7'); say('Matricaív nyomtatása…'); await window.PixCut.printSheet(st.sheet, st.polys, tx => { say(tx); B.log('pixcut: ' + tx); }); counted(S.lastPhoto, 1); B.log('AI matrica: ív újranyomtatva a galériából'); say('Kész! Vedd ki a matricaívet.'); await sleep(2500); show('photo'); }
      catch (e) { show('photo'); err(e.message); }
      return;
    }
    const c = sheetFrom(img);
    show('busy'); $('[data-busyt]').textContent = 'Nyomtatás…';
    S.cutOnce = c.cbStrip; try { const r = await doPrint(c, S.phCopies || 1, S.lastPhoto); $('[data-busyt]').textContent = r.remote ? 'Elküldve a nyomtatóra!' : 'Kész!'; await sleep(1800); show('photo'); }
    catch (e) { show('photo'); err(e.message); }
    finally { S.cutOnce = false; }
  }
  /* matrica-ív: a vendég fotói (csíknál váltakozva) egy íven, a matricanyomtatóra; nyomatnak számít (korlát, papír) */
  async function stickerOut(imgs) {
    /* 0.21.0: Liene PixCut S1 – a matricaív nyomtatása és kivágása egy feladatként (csak Macen van window.PixCut) */
    if (U().stickerPrinter === 'pixcut' || (!U().stickerPrinter && await pxConnected())) {   /* 12-23: ha nincs külön matricanyomtató választva, a csatlakoztatott PixCut */
      if (!window.PixCut) throw new Error('A PixCut matricanyomtató csak a Mac-es Crazy Boothban érhető el.');
      await window.PixCut.print(imgs, Number(U().stickerGrid) || 4, U().stickerBleed != null ? U().stickerBleed : 1.5, t => { const e = $('[data-busyt]'); if (e) e.textContent = t; if (S.scr === 'settings') { const m = $('[data-stmsg]'); if (m) m.textContent = t; } B.log('pixcut: ' + t); });   /* 12-23: a Kezelőben a próba-ív állapota is látszik */
      B.log('matrica-ív: PixCut S1'); return;
    }
    const name = U().stickerPrinter || printList()[0] || '';
    const sheet = BoothCompose.stickerSheet(imgs, Number(U().stickerGrid) || 4, U().stickerBleed != null ? U().stickerBleed : 1.5);
    await call(B.print, BoothCompose.toPrint(sheet, colorAdj()), Object.assign(prOpt(), { copies: 1, printer: name || undefined }));
    paperUse(name, 1); B.log('matrica-ív: ' + pName(name));
  }
  async function stickerPrint() {
    clearTimeout(S.idleT);
    if (S.mode === 'aisticker' && S.stk) return stkPrint();   /* 12-23: AI matricánál a „Matrica” gomb is az AI-ívet nyomtatja (a PixCut-re) */
    const a = allowed(S.lastPhoto, 1); if (!a.n) { err(a.why); idle(); return; }
    show('busy'); $('[data-busyt]').textContent = 'Matrica-ív nyomtatása…';
    try { await stickerOut(S.pick ? S.shots : (S.pool || S.shots)); counted(S.lastPhoto, 1); $('[data-busyt]').textContent = 'Kész! Vedd ki a matricákat a nyomtatóból.'; await sleep(2500); show('start'); }
    catch (e) { show('review'); err(e.message); idle(); }
  }
  /* próbanyomat: színsáv, szürkeskála, bőrtónusok + az utolsó fotó – a színkorrekció beállításához */
  async function testPrint(name) {
    const c = document.createElement('canvas'); c.width = 1800; c.height = 1200; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 1800, 1200);
    const sw = ['#000000', '#333333', '#666666', '#999999', '#CCCCCC', '#FFFFFF', '#FF0000', '#00FF00', '#0000FF', '#00FFFF', '#FF00FF', '#FFFF00', '#8D5524', '#C68642', '#E0AC69', '#F1C27D', '#FFDBAC', '#E8894A'];
    sw.forEach((col, i) => { g.fillStyle = col; g.fillRect(60 + (i % 9) * 186, 60 + Math.floor(i / 9) * 200, 170, 180); g.strokeStyle = '#999'; g.strokeRect(60 + (i % 9) * 186, 60 + Math.floor(i / 9) * 200, 170, 180); });
    const gr = g.createLinearGradient(60, 0, 1740, 0); gr.addColorStop(0, '#000'); gr.addColorStop(1, '#fff'); g.fillStyle = gr; g.fillRect(60, 480, 1680, 90);
    const ph = S.shots && S.shots[0];
    if (ph) { const iw = ph.naturalWidth, ih = ph.naturalHeight, k = Math.min(1000 / iw, 520 / ih); g.drawImage(ph, 60, 610, iw * k, ih * k); }
    const a = colorAdj();
    g.fillStyle = '#141C33'; g.font = '700 46px "Segoe UI",sans-serif'; g.fillText('Crazy Booth – próbanyomat', 1100, 680);
    g.font = '400 32px "Segoe UI",sans-serif'; ['Nyomtató: ' + pName(name), 'Fényerő ' + a.b + ' · Kontraszt ' + a.c, 'Telítettség ' + a.s + ' · Melegség ' + a.w, new Date().toLocaleString('hu-HU')].forEach((t, i) => g.fillText(t, 1100, 750 + i * 50, 660));
    await call(B.print, BoothCompose.toPrint(c, a), Object.assign(prOpt(), { copies: 1, printer: name || undefined })); paperUse(name, 1);
  }

  /* ---------- nyomtatóállomás: ez a gép a rendezvény nyomtatási sorát nyomtatja (a fotózó gépek „a nyomtatónál vedd át” módban) */
  const isStation = () => !!U().station && !!B.printq;
  async function stationLoop() {
    if (S.scr !== 'station' || S.stBusy) return;
    S.stBusy = true; clearTimeout(S.stT);
    const st = $('[data-ststate]'), ev = S.cfg.event;
    try {
      if (!ev || !ev.ev) throw new Error('Válassz rendezvényt (Kezelő → Rendezvény).');
      const L = printList(), out = L.every(n => paperLeft(n) === 0);
      if (out) { st.textContent = 'Elfogyott a papír – tölts be új tekercset, majd a Kezelőben: Utána → Új tekercs'; st.className = 'st-state bad'; return; }
      const r = await call(B.printq, 'GET', '/print/next?ev=' + ev.ev);
      $('[data-stwait]').textContent = r.waiting || 0;
      if (r.job) {
        const j = r.job; st.textContent = 'Nyomtatás: ' + j.copies + ' példány (' + (j.src || 'fotógép') + ')'; st.className = 'st-state';
        $('[data-stlast]').src = j.img;
        try {
          const img = await loadImg(j.img), c = sheetFrom(img);
          S.cutOnce = c.cbStrip; let name; try { name = await printLocal(prepPrint(c, colorAdj()), j.copies); } finally { S.cutOnce = false; }
          await call(B.printq, 'POST', '/print/' + j.id, { status: 'done', msg: pName(name) });
          S.stDone = (S.stDone || 0) + j.copies; $('[data-stdone]').textContent = S.stDone;
          st.textContent = 'Kinyomtatva – várom a következőt'; st.className = 'st-state ok';
        } catch (e) { await call(B.printq, 'POST', '/print/' + j.id, { status: 'new', msg: e.message }).catch(() => {}); throw e; }
      } else { st.textContent = 'Várom a képeket…'; st.className = 'st-state ok'; }
      $('[data-stpaper]').textContent = L.map(n => pName(n) + ': ' + (paperLeft(n) === null ? '–' : paperLeft(n) + ' lap')).join(' · ');
    } catch (e) { st.textContent = e.message; st.className = 'st-state bad'; B.log('állomás: ' + e.message); }
    finally { S.stBusy = false; if (S.scr === 'station') S.stT = setTimeout(stationLoop, 4000); }
  }

  /* ---------- élőkép-keret: a nyomaton látszó rész (a sablon első ablaka / az alap elrendezés képaránya) */
  function shotAspect() {
    if (S.mode === 'spin') return U().spinVertical === false ? 16 / 9 : 9 / 16;
    if (S.tpl && S.tpl.holes && S.tpl.holes[0]) { const h = S.tpl.holes[0]; return h[2] / h[3]; }
    return Number(S.cfg.shots) >= 3 ? 3 / 2 : 1720 / 950;
  }
  function frameGuide(on) {
    /* 12-31: a DSLR-élőképpel (digiCamControl, img) is – eddig csak a webkamerával (video) működött; elforgatott kameránál a képarány megfordul */
    const f = $('[data-lvframe]'), src = WEB() ? $('[data-video]') : $('[data-lvimg]'), nw = src.videoWidth || src.naturalWidth, nh = src.videoHeight || src.naturalHeight;
    if (!on || U().frameGuide === false || !nw || !nh) { f.hidden = true; return; }
    const rot = Number(document.querySelector('.lv').dataset.rot) || 0, box = src.getBoundingClientRect(), va = rot === 90 || rot === 270 ? nh / nw : nw / nh;
    let w = box.width, h = box.height; if (w / h > va) w = h * va; else h = w / va;   /* a videó látható része (contain) */
    const a = shotAspect(); let fw = w, fh = h; if (w / h > a) fw = h * a; else fh = w / a;
    Object.assign(f.style, { width: fw + 'px', height: fh + 'px', left: (box.left + (box.width - fw) / 2) + 'px', top: (box.top + (box.height - fh) / 2) + 'px' });
    f.hidden = false;
  }
  window.addEventListener('resize', () => { if (S.scr === 'live' && !$('[data-lvframe]').hidden) frameGuide(true); });
  /* ---------- 5. fázis: megosztás és adatgyűjtés (e-mail a panel levélküldőjén, vendégadat csak a panelbe, AirDrop, helyi Wi-Fi-s QR) */
  const CONSENT_DEF = 'Hozzájárulok, hogy az EventCrazy a megadott adataimat a fotó elküldéséhez és a rendezvény szervezőjének átadásához kezelje. Az adatokat 60 nap után töröljük.';
  const qrOn = () => U().shareQr !== false; /* v0.13: a QR-kód kikapcsolható (alapból be) */
  const canEmail = () => !!(U().shareEmail && B.guest && S.cfg.boothKey && S.cfg.event && S.cfg.event.deal);
  const canAir = () => !!(U().airdrop && S.cfg.mac && B.shareMac);
  const questions = () => String(U().questions || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3);
  function shareButtons() { const e = canEmail(), a = canAir(); $('[data-shemail]').hidden = !e; $('[data-shair]').hidden = !a; $('[data-shr]').hidden = !e && !a; }
  const lanActive = () => !!B.lanStart && (U().lanQr === 'always' || (U().lanQr === 'auto' && !navigator.onLine));
  async function lanUrl(ev, photo) {
    if (!lanActive()) return '';
    const i = await call(B.lanStart, 8787); if (!i || !i.ip) return '';
    return 'http://' + i.ip + ':' + i.port + '/p/' + ev + '/' + photo;
  }
  /* a vendég adatainak beküldése (a gép sorba teszi, net nélkül később megy) */
  async function submitGuest(d, photo, send) {
    const ev = S.cfg.event; if (!ev || !ev.deal || !B.guest) return;
    await call(B.guest, { deal: ev.deal, ev: ev.ev, photo: photo || '', title: ev.title || '', name: d.name || '', email: d.email || '', answers: d.answers || {}, consent: true, send: !!send });
    B.log('vendégadat sorba téve' + (send ? ' (e-mail)' : ''));
  }

  /* űrlap: e-mail / név / telefon / saját kérdések + hozzájárulás; érintős billentyűzettel */
  let GF = null;
  /* az űrlap mezői: e-mailes küldésnél csak e-mail (+ név); a saját kérdések csak a fotózás előtti kérdőívben.
   * Telefonszámot nem kérünk (döntés 2026-11-13). */
  function formFields(mode) {
    const u = U(), F = [], nm = u.askName || 'opt';
    if (mode === 'send') F.push(['email', 'E-mail-címed', 'email', true]);
    if (nm !== 'off') F.push(['name', 'Neved', 'text', nm === 'req']);
    if (mode === 'before') {
      if (u.shareEmail) F.push(['email', 'E-mail-címed (ide küldjük a fotót – nem kötelező)', 'email', false]);
      questions().forEach((t, i) => F.push(['q' + i, t, 'text', false]));
    }
    return F;
  }
  function guestForm(mode) {
    const u = U(), F = mode === 'name' ? [['name', 'A neved a matricára (nem kötelező)', 'text', false]] : formFields(mode);   /* 12-23: matricánál a név nem kötelező, hozzájárulás nem kell */
    const osk = u.osk !== false;
    $('[data-gfh]').textContent = mode === 'send' ? 'Küldés e-mailben' : mode === 'name' ? 'Mi legyen a matricaíveden?' : 'Mielőtt fotózunk…';
    $('[data-gfsend]').textContent = mode === 'send' ? 'Küldés' : 'Tovább';
    $('[data-gform]').innerHTML = F.map(f => '<label>' + esc(f[1]) + (f[3] ? ' *' : '') + '<input name="' + f[0] + '" type="' + (f[2] === 'email' ? 'email' : 'text') + '"' + (osk ? ' inputmode="none"' : '') + ' maxlength="' + (f[2] === 'email' ? 190 : 120) + '" spellcheck="false" autocapitalize="off"></label>').join('') +
      (mode === 'name' ? '' : '<label class="gf-c"><input type="checkbox" name="consent"> <span>' + esc(u.consentText || CONSENT_DEF) + '</span></label>');
    $('[data-gferr]').textContent = ''; $('[data-osk]').hidden = !osk;
    show('form'); oskDraw();
    const first = $('[data-gform] input[name]'); if (first) { first.focus(); OSK.t = first; }
    clearTimeout(S.idleT); const bump = () => { clearTimeout(S.idleT); S.idleT = setTimeout(() => { if (S.scr === 'form' && GF) gfDone(null); }, 90000); }; bump(); GF && GF.res(null);
    return new Promise(res => { GF = { mode, res, F, bump }; });
  }
  function gfDone(v) { const g = GF; GF = null; clearTimeout(S.idleT); if (g) g.res(v); }
  function gfSend() {
    const f = $('[data-gform]'), d = { answers: {} }, E = $('[data-gferr]');
    for (const x of GF.F) {
      const v = f.elements[x[0]].value.trim();
      if (x[3] && !v) { E.textContent = 'Kérjük, add meg: ' + x[1].replace(/ \(.*/, '') + '.'; f.elements[x[0]].focus(); return; }
      if (x[2] === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) { E.textContent = 'Ez az e-mail-cím nem tűnik helyesnek.'; f.elements[x[0]].focus(); return; }
      if (x[0][0] === 'q') { if (v) d.answers[x[1]] = v; } else d[x[0]] = v;
    }
    if (GF.mode !== 'name' && !f.elements.consent.checked) { E.textContent = 'A küldéshez fogadd el a hozzájárulást (lent).'; f.elements.consent.closest('label').scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    gfDone(d);
  }
  async function emailFlow() {
    clearTimeout(S.idleT);
    const d = await guestForm('send');
    if (!d) { show('review'); idle(); return; }
    show('busy'); $('[data-busyt]').textContent = 'Küldés…';
    try { await commit(); await submitGuest(d, S.lastPhoto, true); $('[data-busyt]').textContent = navigator.onLine ? 'Elküldtük! Pár percen belül megérkezik (nézd meg a Promóciók mappát is).' : 'Rögzítettük! Amint lesz internet, elküldjük.'; await sleep(2800); }
    catch (e) { err(e.message); }
    show('review'); idle();
  }
  async function airdrop() {
    clearTimeout(S.idleT);
    try { await commit(); if (!S.lastFile) throw new Error('A kép még nincs mentve'); await call(B.shareMac, S.lastFile); } catch (e) { err(e.message); }
    idle();
  }
  /* érintős billentyűzet (magyar QWERTZ) */
  const OSK = { t: null, sh: false };
  const OSK_ROWS = [['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'ö', 'ü', 'ó'], ['q', 'w', 'e', 'r', 't', 'z', 'u', 'i', 'o', 'p', 'ő', 'ú'], ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'é', 'á', 'ű'], ['⇧', 'y', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '-', '⌫'], ['@', '.hu', '.com', '_', '␣', '⏎']];
  function oskDraw() { $('[data-osk]').innerHTML = OSK_ROWS.map(r => '<div>' + r.map(k => '<button type="button" data-ok="' + esc(k) + '" class="' + (k.length > 1 && k !== '.hu' ? 'w' : '') + (k === '␣' ? ' sp' : '') + (k === '⇧' && OSK.sh ? ' on' : '') + '">' + esc(OSK.sh && k.length === 1 ? k.toUpperCase() : k === '␣' ? 'szóköz' : k) + '</button>').join('') + '</div>').join(''); }
  $('[data-osk]').addEventListener('pointerdown', e => {
    const b = e.target.closest('[data-ok]'); if (!b) return; e.preventDefault();
    const t = OSK.t || $('[data-gform] input[name]'); if (!t) return; if (GF) GF.bump();
    const k = b.dataset.ok;
    if (k === '⇧') { OSK.sh = !OSK.sh; oskDraw(); return; }
    if (k === '⏎') { const L = [...document.querySelectorAll('[data-gform] input[name]:not([type=checkbox])')], i = L.indexOf(t); if (L[i + 1]) { L[i + 1].focus(); OSK.t = L[i + 1]; } else gfSend(); return; }
    const v = t.value, s0 = t.selectionStart == null ? v.length : t.selectionStart, s1 = t.selectionEnd == null ? v.length : t.selectionEnd;
    let ins = k === '␣' ? ' ' : k;
    if (k === '⌫') { const a = s0 === s1 ? Math.max(0, s0 - 1) : s0; t.value = v.slice(0, a) + v.slice(s1); try { t.setSelectionRange(a, a); } catch (x) { /* email mező */ } return; }
    if (OSK.sh && ins.length === 1) { ins = ins.toUpperCase(); OSK.sh = false; oskDraw(); }
    if (t.value.length + ins.length > (Number(t.maxLength) > 0 ? t.maxLength : 999)) return;
    t.value = v.slice(0, s0) + ins + v.slice(s1); try { t.setSelectionRange(s0 + ins.length, s0 + ins.length); } catch (x) { /* email mező */ }
  });
  $('[data-gform]').addEventListener('focusin', e => { if (e.target.matches('input[name]:not([type=checkbox])')) OSK.t = e.target; });
  $('[data-gform]').addEventListener('input', () => { if (GF) GF.bump(); });
  $('[data-gform]').addEventListener('submit', e => { e.preventDefault(); gfSend(); });
  /* ---------- 7. fázis: állapotjelentés a panelnek (percenként) + a panelből kapott beállítások (a deal adatlapján) */
  /* 0.20.0: a panel parancsai az állapotjelentés válaszában – próbagép, azonnali felületfrissítés, visszalépés, képernyőkép */
  /* 0.20.20: tesztnyomat (4×6", fekvő) – géppel, dátummal, rendezvénnyel */
  function testPrint() {
    const c = document.createElement('canvas'); c.width = 1800; c.height = 1200; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 1800, 1200); g.strokeStyle = '#141C33'; g.lineWidth = 8; g.strokeRect(40, 40, 1720, 1120);
    const grd = g.createLinearGradient(120, 0, 1680, 0); grd.addColorStop(0, '#E8894A'); grd.addColorStop(1, '#2F5BD8'); g.fillStyle = grd; g.fillRect(120, 760, 1560, 120);
    g.fillStyle = '#141C33'; g.textAlign = 'center'; g.font = '800 120px "Segoe UI", sans-serif'; g.fillText('Tesztnyomat', 900, 330);
    g.font = '400 56px "Segoe UI", sans-serif'; g.fillText((S.cfg.event && S.cfg.event.title) || 'Kézi rendezvény', 900, 470, 1560);
    g.fillText(new Date().toLocaleString('hu-HU') + ' · Crazy Booth ' + (S.cfg.version || ''), 900, 570, 1560);
    g.font = '400 40px "Segoe UI", sans-serif'; g.fillStyle = '#5B6275'; g.fillText('A panelből kért próba – ha a színsáv egyenletes és a keret teljes, a nyomtató rendben van.', 900, 1000, 1560);
    return c.toDataURL('image/jpeg', 0.92);
  }
  /* 12-13: vészjelzés a panelből – sárga sáv a képernyő alján, amíg a kezelő nem nyugtázza */
  function emApply(em) {
    let el = document.getElementById('cb-em');
    if (!em || em.id === S.emAck) { if (el) el.remove(); return; }
    if (el && el.dataset.id === em.id) return;
    if (el) el.remove();
    el = document.createElement('div'); el.id = 'cb-em'; el.dataset.id = em.id; el.setAttribute('role', 'alert');
    el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 1.8 20.5h20.4L12 3z" fill="#1A1A1A"/><path d="M12 9.5v5" stroke="#FFC400" stroke-width="2.4" stroke-linecap="round"/><circle cx="12" cy="17.6" r="1.4" fill="#FFC400"/></svg>' +
      '<div><b></b></div><button type="button">Rendben, hívom</button>';
    el.querySelector('b').textContent = em.txt || 'Hívd fel a rendezvénykoordinátort!';
    el.querySelector('button').addEventListener('click', () => { S.emAck = em.id; el.remove(); B.log('vészjelzés nyugtázva: ' + (em.txt || '')); beat().catch(() => {}); });
    if (!document.getElementById('cb-em-css')) { const st = document.createElement('style'); st.id = 'cb-em-css'; st.textContent = 'body:not(.scr-main) #cb-em{display:none!important}#cb-em{position:fixed;left:50%;transform:translateX(-50%);width:min(60vw,calc(100vw - 32px));bottom:16px;z-index:2147483000;display:flex;align-items:center;gap:16px;background:#FFC400;color:#1A1A1A;border-radius:16px;padding:14px 18px;box-shadow:0 10px 30px rgba(0,0,0,.45);font-family:Inter,"Segoe UI",sans-serif;animation:cbEm 1.6s ease-in-out infinite}#cb-em svg{width:40px;height:40px;flex:none}#cb-em div{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}#cb-em b{font-size:20px;font-weight:800;line-height:1.2}#cb-em small{font-size:14px;opacity:.75}#cb-em button{flex:none;border:0;border-radius:12px;background:#1A1A1A;color:#FFC400;font:700 16px Inter,"Segoe UI",sans-serif;padding:12px 16px;cursor:pointer}@keyframes cbEm{0%,100%{box-shadow:0 10px 30px rgba(0,0,0,.45),0 0 0 0 rgba(255,196,0,.6)}50%{box-shadow:0 10px 30px rgba(0,0,0,.45),0 0 0 10px rgba(255,196,0,0)}}@media (prefers-reduced-motion:reduce){#cb-em{animation:none}}'; document.head.appendChild(st); }
    document.body.appendChild(el); S.emShown = em.id; B.log('vészjelzés megjelent: ' + (em.txt || ''));
  }
  async function panelCmds(r) {
    try {
      if (r.canary !== undefined && B.uiCanary && !!r.canary !== !!S.cfg.uiCanary) { await call(B.uiCanary, !!r.canary); S.cfg.uiCanary = !!r.canary; }
      if (S.cfg.uiCanary && B.uiHold && !S.canHoldOff) { S.canHoldOff = 1; await call(B.uiHold, 0).catch(() => {}); if (S.uiNew) uiSwap(); } /* próbagép: nincs rendezvény alatti tilalom */
      if (r.uinow && !S.uiNowAt) { S.uiNowAt = 1; B.log('a panel kérte: felület frissítése most'); if (B.uiHold) await call(B.uiHold, 0).catch(() => {}); try { localStorage.removeItem('cb_lastshot'); } catch (e) { /* */ } if (B.uiCheck) { const u = await call(B.uiCheck).catch(() => false); if (!u && S.uiNew) uiSwap(true); } else if (S.uiNew) uiSwap(true); setTimeout(() => { S.uiNowAt = 0; }, 120000); }
      if (r.uiback && B.uiRollback && !S.uiBackAt) { S.uiBackAt = 1; B.log('a panel kérte: vissza az előző felületre'); if (B.uiHold) await call(B.uiHold, Date.now() + 2 * 3600 * 1000).catch(() => {}); await call(B.uiRollback); }
      if (r.ev) await expoManual(Number(r.ev) || 0);
      /* 0.20.20: távoli műveletek – újraindítás és tesztnyomat csak tétlen kezdőképernyőn (különben megvárja), a sor törlése azonnal */
      S.pend = S.pend || {}; ['restart', 'reboot', 'tprint'].forEach(k => { if (r[k]) S.pend[k] = 1; });
      if (r.clearq && B.printClear) { try { await call(B.printClear); note('A panel kérte: nyomtatási sor törölve'); } catch (e) { B.log('nyomtatási sor törlése: ' + e.message); } }
      const idle = !S.busy && /^(start|standby)$/.test(S.scr);
      if (S.pend.tprint && idle) { delete S.pend.tprint; try { await printLocal({ url: testPrint(), land: true }, 1); B.log('a panel kérte: tesztnyomat elküldve'); } catch (e) { B.log('tesztnyomat: ' + e.message); } }
      if (S.pend.reboot && idle && B.sysReboot) { delete S.pend.reboot; try { await call(B.sysReboot); note('A gép 1 perc múlva újraindul (a panel kérte).'); } catch (e) { B.log('gép-újraindítás: ' + e.message); } }
      else if (S.pend.restart && idle && B.appRestart) { delete S.pend.restart; await call(B.appRestart); }
      if (r.shot && B.winShot && B.sendShot && !S.shotBusy) { S.shotBusy = true; try { const d = await call(B.winShot); await call(B.sendShot, d); B.log('képernyőkép elküldve a panelnek'); } catch (e) { B.log('képernyőkép: ' + e.message); } finally { S.shotBusy = false; } }
    } catch (e) { B.log('panelparancs: ' + e.message); }
  }
  /* 0.20.9: a DNP DS620 saját papírszámlálója (CspStat.dll) – csak tétlen nyomtatónál (90 mp-cel az utolsó nyomtatás után, kezdőképernyőn),
     legfeljebb 5 percenként; DS-RX1 mellett soha (a DLL ott megakaszthatja a nyomtatót). Egyelőre csak kijelzés + napló, a kézi számlálót nem írja felül. */
  async function dnpPoll(force) {
    if (WEB() || !B.dnp || remote() || S.dnpBusy) return;
    if (S.busy || Date.now() - (S.lastPrintAt || 0) < 90000) return;
    if (!force && (S.scr !== 'start' || Date.now() - (S.dnpAt || 0) < 5 * 60000)) return;
    S.dnpBusy = true; S.dnpAt = Date.now();
    try {
      const pr = ((await B.printers()).v) || [];
      if (!pr.some(p => /ds-?620/i.test(p.name))) { S.dnp = null; return; }   /* 12-04: DS620 nélkül (pl. csak DS-RX1) nem jelenik meg sor és figyelmeztetés */
      if (pr.some(p => /rx-?1/i.test(p.name))) { S.dnp = { why: 'a gépre DS-RX1 is telepítve van – mellette nem kérdezzük le (megakaszthatja)' }; return; }
      const r = (await B.dnp()).v || {};
      if (!r.ok) { if (!S.dnp || S.dnp.why !== r.why) B.log('DNP-számláló: ' + r.why + (r.diag ? ' · ' + r.diag : '')); S.dnp = { why: r.why }; return; }
      const p = (r.ports || [])[0];
      if (!p) { if (!S.dnp || !S.dnp.diagged) B.log('DNP-számláló: nincs válasz · ' + (r.diag || '')); S.dnp = { why: 'a lapszámhoz nyisd meg egyszer a nyomtató beállításainál a Printer Info fület (Nyomtatás → Nyomtató beállításai) – a nyomtatást nem érinti', diagged: 1 }; return; }
      if (!S.dnp || S.dnp.left !== p.left) B.log('DNP-számláló: maradt ' + p.left + ' lap' + (p.init > 0 ? ' / ' + p.init : '') + ' · állapot ' + p.st + ' · ' + r.dll + ' (' + r.bits + ' bit)');
      S.dnp = { left: p.left, init: p.init > 0 ? p.init : null, st: p.st, at: Date.now() };
    } catch (e) { S.dnp = { why: e.message }; }
    finally { S.dnpBusy = false; }
  }
  /* 12-20: biztonság – üres vagy a panel által elutasított gépkulcs = bemutató mód (vízjeles kép; AI kulcs nélkül eleve nincs).
     Internet nélkül a jó kulcs nem válik vízjelessé: csak a panel kifejezett elutasítása kapcsolja be, a következő sikeres jelentés kikapcsolja. */
  const noKey = () => !(S.cfg && String(S.cfg.boothKey || '').trim()) || lsGet('cb_keybad', false) === true;
  function wmark(c) {
    const g = c.getContext('2d'), W = c.width, H = c.height, fs = Math.round(Math.max(W, H) / 16), t = 'EventCrazy – bemutató';
    g.save(); g.translate(W / 2, H / 2); g.rotate(-Math.PI / 6);
    g.font = '800 ' + fs + 'px Inter, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = Math.max(2, fs / 18); g.strokeStyle = 'rgba(0,0,0,.22)'; g.fillStyle = 'rgba(255,255,255,.32)';
    const step = fs * 3.2, ext = Math.hypot(W, H);
    for (let y = -ext / 2; y <= ext / 2; y += step) for (let x = -ext / 2 + ((y / step) % 2 ? step : 0); x <= ext / 2; x += step * 4) { g.strokeText(t, x, y); g.fillText(t, x, y); }
    g.restore();
  }
  async function beat() {
    if (!B.beat || !S.cfg || !S.cfg.boothKey) return;
    if (B.disk) { try { S.disk = (await call(B.disk)).pct; } catch (e) { /* */ } }
    const ev = S.cfg.event || {}, pc = counts()[ev.ev || '-'];
    let st = {}; try { const r = await B.cloudStatus(); if (r && r.ok) st = r.v || {}; } catch (e) { st = {}; }
    const cam = isStation() ? null : WEB() ? (S.stream ? S.stream.getVideoTracks().some(t => t.readyState === 'live') : null) : !(S.camBadAt && Date.now() - S.camBadAt < 10 * 60000);
    const pp = {}; if (!remote() || isStation()) printList().forEach(n => { pp[n || 'alapértelmezett'] = paperLeft(n); });
    dnpPoll().catch(() => {});
    let sys = null; if (B.sysStats) { try { sys = await Promise.race([call(B.sysStats), sleep(4000).then(() => null)]); } catch (e) { sys = null; } } /* 12-16: lassú Windows-lekérdezés ne tartsa fel a jelentést */
    const body = { em_s: S.emShown || '', em_a: S.emAck || '', sys, disk: S.disk || 0, deal: ev.deal || 0, title: ev.title || '', ver: S.cfg.version + (S.uiVer ? '/' + S.uiVer : ''), scr: S.bye ? 'bye' : S.scr, paper: pp, queue: st.queued || 0, guests: st.guests || 0, prints: (pc && pc.total) || 0, lim: (() => { const a = allowed('', 1e6); return a.n < 1e6 ? a.n : null; })(), dnp: S.dnp && S.dnp.left != null ? { l: S.dnp.left, i: S.dnp.init, a: Math.round(S.dnp.at / 1000) } : null,
      ev: ev.ev || '', probs: [...new Set([...(S.warnL || []), ...(S.pfAt && Date.now() - S.pfAt < 30 * 60000 ? S.pfProbs || [] : [])])].slice(0, 8),
      xp: WEB() ? 'webkamera ' + ((U().expoOfs || 0) > 0 ? '+' : '') + (U().expoOfs ? (U().expoOfs) + '/3' : '0') : ((U().camProps || {}).iso ? 'ISO ' + U().camProps.iso + (Date.now() < (XG.manUntil || 0) ? ' (kézi)' : '') : ''), aipv: (S.aip || lsGet('cb_aip', null) || {}).v || '', stpv: (lsGet('cb_stp', null) || {}).v || '', upd_res: S.updRes || '', err: S.lastErr ? S.lastErr.m : '', err_at: S.lastErr ? Math.round(S.lastErr.t / 1000) : 0, cam, net: navigator.onLine, station: isStation(), pstuck: S.pst ? S.pst.at : 0, pstuck_n: S.pst ? S.pst.n : 0, disk: S.disk == null ? null : S.disk };
    try { const r = await call(B.beat, body); if (lsGet('cb_keybad', false)) { lsSet('cb_keybad', false); B.log('gépkulcs: a panel elfogadja – vízjel ki'); } S.beatFast = r && r.fast ? Date.now() + 3 * 60000 : 0; if (r && r.diag) { D.full = true; diagNow('a panel kérte'); } if (r && r.upd) remoteUpd(); if (r) panelCmds(r); if (r && 'xref' in r) { S.xref = r.xref || null; lsSet('cb_xref', S.xref); } if (r && r.aip && r.aip.list) { S.aip = r.aip; lsSet('cb_aip', r.aip); } if (r && r.stp && Array.isArray(r.stp.list)) lsSet('cb_stp', r.stp); if (r) remoteApply(r); if (r && r.tat) tplNewer(r.tat); if (r && 'em' in r) emApply(r.em); } catch (e) { /* net nélkül nincs jelentés – a következő perc pótolja */ if (/nem engedélyezett|forbidden|gépkulcs/i.test(e.message) && !lsGet('cb_keybad', false)) { lsSet('cb_keybad', true); B.log('gépkulcs: a panel elutasítja – vízjeles bemutató mód'); } if (navigator.onLine) diagSoon('állapotjelentés: ' + e.message); }
  }
  /* 12-11: percenként; ha a panelen épp nézik a Szelfigépek oldalt (válaszban fast=1), 8 mp-enként – így a távparancs 10 mp alatt átmegy */
  /* 12-14: a Kezelőben átírt, de nem mentett beállítás a „Fotózás indítása” gombbal is mentődik (eddig elveszett, pl. a visszaszámlálás) */
  { const fm = $('[data-form]'); if (fm) ['input', 'change'].forEach(t => fm.addEventListener(t, () => { S.cfgDirty = true; })); }
  (function beatLoop() { setTimeout(async () => { try { await beat(); } catch (e) { /* */ } beatLoop(); }, S.beatFast && Date.now() < S.beatFast ? 8000 : 60000); })();
  setTimeout(beat, 6000);
  /* a panelből (deal adatlap → Szelfigép → Beállítások a gépekre) mentett beállítások: csak a kezdőképernyőn, fotózás közben soha */
  async function remoteApply(r) {
    if (!r || !r.cfg || !r.at || r.at <= (Number(U().remoteAt) || 0)) return;
    if (S.busy || (S.scr !== 'start' && S.scr !== 'station')) { S.remotePending = r; return; }
    const c = r.cfg, o = {};
    ['shots', 'countdown', 'copies', 'reviewSec', 'autoPrint'].forEach(k => { if (c[k] !== undefined) o[k] = c[k]; });
    o.ui = Object.assign({}, U(), c.ui || {}, { remoteAt: r.at, limEv: (S.cfg.event && S.cfg.event.ev) || '' });
    try {
      S.cfg = Object.assign(S.cfg, await call(B.saveConfig, o));
      if (c.screen) {
        const sc = (await kvGet('screen')) || {};
        ['t1', 't2', 'brand', 'color', 'logo', 'xmas'].forEach(k => { if (c.screen[k] !== undefined) sc[k] = c.screen[k]; });
        if (/^#e8894a$/i.test(sc.color || '')) delete sc.color;   /* az alapszín = az eredeti színátmenet */
        await kvSet('screen', sc); await screenApply();
      }
      modeInfo(); B.log('a panelből kapott beállítások alkalmazva (' + new Date(r.at * 1000).toLocaleString('hu-HU') + ')');
    } catch (e) { B.log('távoli beállítás hiba: ' + e.message); }
  }
  /* indítógomb (USB / arcade): alapból a szóköz és az Enter; a Kezelőben bármelyik gomb beállítható */
  const startKeyOk = code => U().startKey ? code === U().startKey : (code === 'Space' || code === 'Enter' || code === 'NumpadEnter');
  function keyInfo() { const k = U().startKey; $('[data-keyinfo]').textContent = S.keyCap ? 'Nyomd meg most a gombot…' : k ? 'Beállított gomb: ' + k : 'Alapból: szóköz vagy Enter (a legtöbb USB-s arcade gomb ezt küldi).'; }
  /* kivetítés (TV / projektor) és megosztó állomás (tablet): a rendezvény címei + QR */
  async function projForm() {
    const box = $('[data-proj]'), ev = S.cfg.event;
    if (!ev || !ev.ev || !S.cfg.boothKey) { box.innerHTML = '<p class="st-up">Előbb válassz rendezvényt (és add meg a gépkulcsot).</p>'; return; }
    let base = ''; try { base = (await call(B.urls, ev.ev)).event; } catch (e) { base = ''; }
    if (!base) { box.innerHTML = ''; return; }
    const L = [['Diavetítés TV-re / projektorra', base + '?vetites=1', 'A friss fotók azonnal megjelennek; a sarokban QR az összes képhez.'], ['Megosztó állomás tabletre', base + '?allomas=1', 'A sorban állók a legfrissebb képek közül QR-ral töltik le a sajátjukat.']];
    box.innerHTML = L.map((x, i) => '<div class="pj"><div class="qrc" data-pjqr="' + i + '"></div><div><b>' + esc(x[0]) + '</b><span>' + esc(x[2]) + '</span><code>' + esc(x[1].replace(/^https?:\/\//, '')) + '</code><button type="button" class="big ghost sm" data-act="pjopen" data-url="' + esc(x[1]) + '">Megnyitás ezen a gépen</button></div></div>').join('');
    for (let i = 0; i < L.length; i++) { try { drawQr(box.querySelector('[data-pjqr="' + i + '"]'), await call(B.qr, L[i][1])); } catch (e) { /* QR nélkül is ott a cím */ } }
  }
  /* ---------- 6. fázis: AI-kép (a panelből kapcsolható rendezvényenként; a szerver hívja a modellt – alap: Nano Banana 2.1) */
  /* 0.16.1: miért nem választható az AI (a beállításokban kiírva) */
  const aiWhy = () => !B.ai ? 'frissítés kell' : !(S.cfg && S.cfg.boothKey) ? 'nincs gépkulcs' : !(S.cfg.event && S.cfg.event.ev) ? 'nincs rendezvény kiválasztva' : S.remotePending ? 'a panel beállítása a kezdőképernyőn töltődik be' : !aiCat().length ? 'a stílusok listája a panelkapcsolat után jön (internet kell)' : 'nincs kipipált AI-stílus (lent, „AI-stílusok ezen a rendezvényen”)';
  /* 2026-11-27: az AI-stílusokat a kezelő a gépen választja ki rendezvényenként (Kezelő → Módok → AI-kép); ha itt nincs választás,
     a panelben a dealen beállított stílusok érvényesek. Jogosultság a dealen nem kell (a galéria szerver visszaállításig engedi). */
  const aiCat = () => ((S.aip || lsGet('cb_aip', null) || {}).list) || [];
  const aiSelKeys = () => { const ev = S.cfg && S.cfg.event && S.cfg.event.ev, m = U().aiSel || {}; return ev && Array.isArray(m[ev]) ? m[ev] : null; };
  const aiCus = () => { const ev = S.cfg && S.cfg.event && S.cfg.event.ev, m = U().aiCus || {}; return ev && m[ev] ? m[ev] : null; };
  const aiStyles = () => { const cu = aiCus(), add = L => cu && cu.on && cu.prompt ? L.concat([{ k: 'egyeni', label: cu.label || 'Egyéni', prompt: cu.prompt }]) : L; return add(aiStyles0()); };
  const aiStyles0 = () => { const sel = aiSelKeys(); if (sel) { const c = aiCat(); return sel.map(k => c.find(x => x.k === k)).filter(Boolean); } const c = aiCat(); const dl = (U().ai && U().ai.styles) || []; if (!dl.length) return aiCat(); /* 2026-11-28: se gépi választás, se deal-beállítás → az összes stílus (nem kell a dealen bekapcsolni) */ return dl.map(x => Object.assign({}, x, (c.find(y => y.k === x.k) || {}).prompt ? { prompt: c.find(y => y.k === x.k).prompt } : {})); }; /* a dealen mentett stílus is a friss (felirat nélküli) promptot kapja */
  const aiReady = () => !!(B.ai && S.cfg && S.cfg.boothKey && aiStyles().length && S.cfg.event && S.cfg.event.ev);
  const aiBgReady = () => gbReady() && !!window.BoothSeg;
  const aiWait = (scr, ms) => new Promise(res => { S.aiRes = res; clearTimeout(S.idleT); S.idleT = setTimeout(() => { if (S.scr === scr && S.aiRes) { const r = S.aiRes; S.aiRes = null; r(null); } }, ms); });
  const aiDone = v => { clearTimeout(S.idleT); const r = S.aiRes; S.aiRes = null; if (r) r(v); };
  function fillPrompt(p) {
    const ev = S.cfg.event || {}, d = (ev.date || '').replace(/-/g, '.'), ttl = ev.deal ? ev.title : 'EventCrazy';
    const nm = (S.guestPre && S.guestPre.name) || (S.aiName || '') || 'EventCrazy';
    return String(p || '').replace(/\{nev\}|\{név\}/gi, nm).replace(/\{rendezveny\}|\{rendezvény\}/gi, ttl || 'EventCrazy').replace(/\{datum\}|\{dátum\}/gi, d ? d + '.' : today());
  }
  /* 2026-11-27: AI-stílusok piktogramja és rövid leírása a választóképernyőn */
  const AI_ICO = {
    karikatura: ['<circle cx="12" cy="9" r="6"/><path d="M9.6 8.2v.6M14.4 8.2v.6"/><path d="M9.4 11.2c1.5 1.4 3.7 1.4 5.2 0"/><path d="M8.5 21c.6-2.6 1.9-4 3.5-4s2.9 1.4 3.5 4"/>', 'vicces, rajzolt'],
    magazin: ['<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M8 6.5h8"/><circle cx="12" cy="11.5" r="2.3"/><path d="M8.3 18c.6-2 1.9-3.2 3.7-3.2s3.1 1.2 3.7 3.2"/>', 'divatlap címlapján'],
    plakat: ['<path d="M4 10h16v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="M4 10l1.2-5 15 1.4L19.6 10"/><path d="M9.6 5.5 8.6 10M14.6 6 13.6 10"/>', 'mozis hangulat'],
    kartya: ['<rect x="6" y="3" width="12" height="18" rx="2"/><path d="M12 7.5l1.2 2.4 2.6.4-1.9 1.8.5 2.6-2.4-1.2-2.4 1.2.5-2.6-1.9-1.8 2.6-.4z"/><path d="M9.5 18h5"/>', 'fantasy kártya'],
    portre: ['<circle cx="12" cy="8" r="3.5"/><path d="M5 21c.8-4 3.6-6 7-6s6.2 2 7 6"/><path d="M11.2 15.2 12 17l.8-1.8M12 17l-.9 3.6M12 17l.9 3.6"/>', 'profi stúdiófotó'],
    x: ['<path d="M5 19l3-9 9-6 3 3-6 9z"/><path d="M14 6l4 4"/><path d="M5 19l4-1"/>', '']
  };
  async function runAi(draw) {
    if (S.busy || S.scr === 'aiok') return;
    /* 2026-11-27: a hozzájárulási képernyő a felhasználó kérésére kikerült – azonnal indul a fotó */
    if (S.busy) return;
    S.busy = true; S.cancel = false; S.mode = draw ? 'aidraw' : 'ai';
    let img = null;
    try {
      show('live'); await liveOn();
      pose('Mosolyt! Ebből rajzolunk.'); await countdown(cdSec('ai')); pose('');
      img = await shoot('photo'); await liveOff();
      const L = aiStyles(); let st = L[0];
      if (L.length > 1) {
        $('[data-aistyles]').innerHTML = L.map((x, i) => { const a = AI_ICO[x.k] || AI_ICO.x; return '<button type="button" class="mt" data-ais="' + i + '"><svg viewBox="0 0 24 24" aria-hidden="true">' + a[0] + '</svg><b>' + esc(x.label) + '</b>' + (a[1] ? '<small>' + a[1] + '</small>' : '') + '</button>'; }).join('');
        $('[data-aistyles]').dataset.n = L.length;
        show('aistyle');
        const i = await aiWait('aistyle', 25000);
        st = L[i == null ? 0 : i];
      }
      await aiMake(img, st, draw);
    } catch (e) {
      await liveOff().catch(() => {}); pose(''); $('[data-cd]').textContent = '';
      if (e instanceof Cancel) { show('start'); }
      else if (img) aiFallback(e.message, img);
      else { show('start'); err(e.message); }
    } finally { S.busy = false; S.cancel = false; clearInterval(S.aiT); }
  }
  async function aiMake(img, st, draw) {
    busy('Pillanat, rajzolunk… (kb. 20–30 mp)');
    const t0 = Date.now(); clearInterval(S.aiT); S.aiT = setInterval(() => busyBar(Math.min(0.95, 1 - Math.exp(-(Date.now() - t0) / 12000))), 250);
    const ev = S.cfg.event, src = await call(B.newTok, 10), aiId = await call(B.newTok, 10);
    /* 12-16: a fotót már az AI előtt a sablon fotóablakának arányára vágjuk (álló kamera + fekvő ablak esetén eddig a kész rajzból csak a közepe maradt) */
    /* 12-16: ha a fotó és a sablon fotóablakának tájolása eltér (pl. fekvő fotó, álló keret), a TELJES fotót tesszük az ablak arányú vászonra
       (a maradék helyen a fotó elmosott, sötétített folytatása) – így az AI mindenkit megrajzol, kisebben; vágásnál a szélső emberek kilógtak */
    const sw = img.naturalWidth, sh = img.naturalHeight;
    const hole = (U().ai || {}).out !== 'both' && S.tpl && S.tpl.shots === 1 && S.tpl.holes && S.tpl.holes[0];
    let W = sw, H = sh; const fit = hole && hole[2] > 0 && hole[3] > 0 && (hole[2] > hole[3]) !== (sw > sh);
    if (fit) { const r = hole[2] / hole[3]; if (sw / sh > r) H = sw / r; else W = sh * r; }
    const k = Math.min(1, 1600 / Math.max(W, H)), c = document.createElement('canvas'); c.width = Math.round(W * k); c.height = Math.round(H * k);
    const x2 = c.getContext('2d');
    if (fit) {
      const bk = Math.max(c.width / sw, c.height / sh); x2.filter = 'blur(28px) brightness(0.85)'; x2.drawImage(img, (c.width - sw * bk) / 2, (c.height - sh * bk) / 2, sw * bk, sh * bk); x2.filter = 'none';
      const fk = Math.min(c.width / sw, c.height / sh); x2.drawImage(img, (c.width - sw * fk) / 2, (c.height - sh * fk) / 2, sw * fk, sh * fk);
      img = await loadImg(c.toDataURL('image/jpeg', 0.92));
    } else x2.drawImage(img, 0, 0, c.width, c.height);
    const req = { ev: ev.ev, deal: ev.deal || 0, date: ev.date || '', src, photo: aiId, prompt: fillPrompt(st.prompt) + (fit ? ' The blurred bands at the edges of the photo are only empty space: continue the background of the drawing there, and do not place any person or figure in them. Keep everyone from the sharp part of the photo fully visible.' : ''), jpeg: c.toDataURL('image/jpeg', 0.9) };
    /* 2026-11-27: akadozó helyszíni netnél (fetch failed) még egyszer próbáljuk, mielőtt az eredeti fotó jönne */
    let r; try { r = await call(B.ai, aiReq(req)); } catch (e) { if (!/fetch failed|nem érhető el|ECONN|ETIMEDOUT|socket/i.test(e.message)) throw e; B.log('AI: hálózati hiba, újrapróbálás – ' + e.message); await sleep(2500); r = await call(B.ai, aiReq(req)); }
    clearInterval(S.aiT); busyBar(1);
    const ai = await loadImg(r.img);
    S.lastPhoto = r.photo || aiId; S.aiInfo = { left: r.left, style: st.label };
    /* 2026-11-27: csak az AI-kép marad meg (az eredeti nem kerül a galériába – a felhasználó kérése); helyben is megvan (újranyomtatáshoz) */
    call(B.keep, ev.ev, ev.deal || 0, ev.date || '', S.lastPhoto, r.img, { kind: 'ai' }).catch(() => {});
    if (S.guestPre) { const d = S.guestPre; S.guestPre = null; submitGuest(d, S.lastPhoto, !!d.email && !!U().shareEmail).catch(() => {}); }
    /* 12-09: az élő megrajzolás csak az AI-karikatúránál (a többi stílusnál, pl. céges portré, a kész kép jön) */
    if (draw && st.k !== 'karikatura') { draw = false; S.mode = 'ai'; }
    if (draw) await drawAi(img, ai); else reviewAi(img, ai);
  }
  function reviewAi(orig, ai) { aiOut(orig, ai); aiReview(false); }
  /* ---------- AI matrica: egy AI-hívás rajzolja meg az egész matricaívet, a gép megkeresi a vágóvonalakat (stktrace.js) */
  const STK_THEMES = {
    karacsony: 'Christmas: Santa hat, reindeer antlers headband, cozy Christmas sweater, holding a gift box, mug of hot cocoa, candy cane, hugging a snowman, striped scarf with earmuffs, waving with a red mitten; small stars and snowflakes around',
    emoji: 'fun expressive poses: peace sign, thumbs up, heart hands, laughing out loud, surprised face, winking, cool sunglasses, headphones, waving hello',
    party: 'party: confetti, party hat, balloons, disco ball, singing into a microphone, dancing, toasting with a drink, sparkles',
    sport: 'sports fan: holding a trophy, wearing a medal, winning pose, team jersey, cheering with a flag, football, high five',
    elegans: 'elegant gala: champagne toast, evening outfit or bow tie, golden sparkles, red carpet pose, roses, elegant gestures',
    sajat: ''
  };
  const stkReady = () => !!(B.ai && window.BoothStk && S.cfg && S.cfg.boothKey && S.cfg.event && S.cfg.event.ev);
  /* 12-17: saját témák – a panel könyvtára (beat: stp) + a gépen mentettek (cb_stp_loc) */
  const stkLib = () => [...(((lsGet('cb_stp', null) || {}).list) || []), ...lsGet('cb_stp_loc', [])].filter(x => x && x.k && x.prompt);
  const stkCfg = () => { const u = Object.assign({}, UI_DEF, U()), lib = stkLib().find(x => x.k === u.aiStkTheme); return { paper: u.aiStkPaper === '4x6' ? '4x6' : '4x7', n: Math.max(4, Math.min(12, Number(u.aiStkN) || 9)), theme: lib ? 'lib' : STK_THEMES[u.aiStkTheme] != null ? u.aiStkTheme : 'emoji', lib, custom: String(u.aiStkCustom || '').trim().slice(0, 6000), name: u.aiStkName !== false }; };
  /* 12-24: gépenként választható AI-motor – a prompt elején jelzés (a szerver a fehérlistáról fogadja el), így programfrissítés nem kell */
  const aiReq = r => (U().aiModel ? Object.assign({}, r, { prompt: '[[M:' + U().aiModel + ']]' + r.prompt }) : r);
  function stkPrompt(c, name) {
    const th = c.lib ? c.lib.prompt + (c.custom ? '; also: ' + c.custom : '') : c.theme === 'sajat' ? (c.custom || 'fun expressive poses') : STK_THEMES[c.theme] + (c.custom ? '; also: ' + c.custom : '');
    return '[[STICKER]] Create a printable die-cut sticker sheet from the person or people in this photo. Draw exactly ' + c.n + ' separate stickers of the same person(s) in different poses and outfits. Theme: ' + th + '.' + (c.theme === 'sajat' && !c.lib ? '' : ' Style: high quality semi-realistic cartoon illustration with clean bold lines and vivid colors.') + ' Keep every face clearly recognizable and show the same people as in the photo in every sticker; never add other people. Each sticker has a clean thick white border around it, like a real die-cut sticker, with no outline line, no grey edge and no drop shadow around the white border. Arrange the stickers in a neat grid with generous empty space between them (at least 3% of the sheet width); stickers never touch or overlap each other and never touch the edges of the image. Plain pure white background, no shadows, textures, frames or patterns.' +
      ' IMPORTANT: the theme only describes scenes, props and decorations. Never change who the person is: keep their gender, age, face, hairstyle, hair color, skin tone and body type exactly as in the photo in every sticker, and choose outfits that suit that person.' + (name ? ' At the top add one extra sticker with the name "' + name + '" in large decorative lettering matching the theme, with the same clean thick white border (no outline, no shadow). Apart from that name, no other text, letters or numbers anywhere.' : ' No text, letters or numbers anywhere.');
  }
  async function runAiSticker(fileImg) {
    if (S.busy) return; S.busy = true; S.cancel = false; S.mode = 'aisticker'; S.stk = null; clearTimeout(S.idleT);
    const c = stkCfg(); let stage = 'name';
    try {
      let name = '';
      if (c.name) {
        name = (S.guestPre && S.guestPre.name) || '';
        if (!name) { const d = await guestForm('name'); if (!d) { show('start'); return; } name = d.name || ''; }
        name = String(name).replace(/["\\<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 24);
      }
      stage = 'photo';
      let img = fileImg;   /* 12-25: külső (fájlból betöltött) fotó – kamera nélkül */
      if (!img) { show('live'); await liveOn();
        pose('Mosolyt! Ebből lesznek a matricáid.'); await countdown(cdSec('ai'), true, true); pose('Mosolyogj!');
        img = await shoot('photo'); flashNow(); pose(''); await liveOff(); }
      stage = 'ai';
      busy('Pillanat, rajzoljuk a matricaívedet… (kb. 30–40 mp)');
      const t0 = Date.now(); clearInterval(S.aiT); S.aiT = setInterval(() => busyBar(Math.min(0.95, 1 - Math.exp(-(Date.now() - t0) / 15000))), 250);
      /* a fotó az ív arányú fehér vászonra (így az AI ív alakú képet rajzol: 4×7" ≈ 9:16, 4×6" = 2:3) */
      const ar = c.paper === '4x6' ? 4 / 6 : 4 / 7, sw = img.naturalWidth, sh = img.naturalHeight;
      let W = sw, H = sh; if (sw / sh > ar) H = sw / ar; else W = sh * ar;
      const k = Math.min(1, 1600 / Math.max(W, H)), cv = document.createElement('canvas'); cv.width = Math.round(W * k); cv.height = Math.round(H * k);
      const g0 = cv.getContext('2d'); g0.fillStyle = '#fff'; g0.fillRect(0, 0, cv.width, cv.height); const fk = Math.min(cv.width / sw, cv.height / sh); g0.drawImage(img, (cv.width - sw * fk) / 2, (cv.height - sh * fk) / 2, sw * fk, sh * fk);
      const ev = S.cfg.event, src = await call(B.newTok, 10), aiId = await call(B.newTok, 10);
      const req = { ev: ev.ev, deal: ev.deal || 0, date: ev.date || '', src, photo: aiId, prompt: stkPrompt(c, name), jpeg: cv.toDataURL('image/jpeg', 0.9) };
      let r; try { r = await call(B.ai, aiReq(req)); } catch (e) { if (!/fetch failed|nem érhető el|ECONN|ETIMEDOUT|socket/i.test(e.message)) throw e; B.log('AI matrica: hálózati hiba, újrapróbálás – ' + e.message); await sleep(2500); r = await call(B.ai, aiReq(req)); }
      clearInterval(S.aiT); busyBar(1);
      const ai = await loadImg(r.img); S.lastPhoto = r.photo || aiId; S.aiInfo = { left: r.left, style: 'AI matrica' };
      call(B.keep, ev.ev, ev.deal || 0, ev.date || '', S.lastPhoto, r.img, { kind: 'ai' }).catch(() => {});
      const { sheet, polys } = stkBuild(ai, c.paper);
      stkIdAdd(S.lastPhoto);
      S.stk = { sheet, polys, paper: c.paper };
      B.log('AI matrica: ' + polys.length + ' matrica (kért: ' + c.n + (name ? ' + név' : '') + '), papír ' + c.paper);
      /* előnézet: az ív a vágóvonalakkal (piros szaggatott – ez nem nyomtatódik) */
      stkPreview(sheet, polys);
      S.shots = [ai]; S.pool = null; S.pick = false; S.pending = null; S.copies = 1; $('[data-cpn]').textContent = 1;
      S.busy = false; aiReview(false);
    } catch (e) {
      clearInterval(S.aiT); await Promise.race([liveOff().catch(() => {}), sleep(3000)]); pose(''); $('[data-cd]').textContent = '';
      show('start'); if (!(e instanceof Cancel)) err((stage === 'ai' ? 'AI matrica: ' : '') + e.message);
    } finally { S.busy = false; S.cancel = false; clearInterval(S.aiT); }
  }
  /* 12-23: matricaív az AI-képből (vágóvonalakkal) – az elkészítéskor és a galériából újranyomtatáskor is */
  const stkIdAdd = id => { const L = lsGet('cb_stkids', []); if (id && !L.includes(id)) { L.push(id); lsSet('cb_stkids', L.slice(-300)); } };
  const stkIdHas = id => lsGet('cb_stkids', []).includes(id);
  /* 12-24: kivágott matricák látszata – halvány alap, a matricák fehéren, puha árnyékkal (a vágóvonal így is látszik; nem nyomtatódik) */
  function stkPreview(sheet, polys) {
    const out = $('[data-out]'), vo = $('[data-outv]'); vo.hidden = true; vo.removeAttribute('src'); out.hidden = false; out.width = sheet.width; out.height = sheet.height;
    const g = out.getContext('2d'), all = new Path2D(); polys.forEach(p => { p.forEach(([x, y], i) => i ? all.lineTo(x, y) : all.moveTo(x, y)); all.closePath(); });
    g.fillStyle = '#E9EBEF'; g.fillRect(0, 0, out.width, out.height);
    g.save(); g.shadowColor = 'rgba(0,0,0,.28)'; g.shadowBlur = 22; g.shadowOffsetY = 7; g.fillStyle = '#fff'; g.fill(all); g.restore();
    g.save(); g.clip(all); g.drawImage(sheet, 0, 0); g.restore();
  }
  function stkDegrey(sheet, polys) {
    const W = sheet.width, H = sheet.height, N = W * H, g = sheet.getContext('2d'), im = g.getImageData(0, 0, W, H), d = im.data;
    const mc = document.createElement('canvas'); mc.width = W; mc.height = H; const mg = mc.getContext('2d'); mg.fillStyle = '#000';
    polys.forEach(p => { mg.beginPath(); p.forEach(([x, y], i) => i ? mg.lineTo(x, y) : mg.moveTo(x, y)); mg.closePath(); mg.fill(); });
    const ins = mg.getImageData(0, 0, W, H).data, seen = new Uint8Array(N), dist = new Uint8Array(N), q = new Int32Array(N), MAXD = Math.round(2.5 / 25.4 * 300); let h = 0, t = 0;
    const light = i => { const r = d[i * 4], gg = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b); return mn > 150 && mx - mn < 22; };
    for (let i = 0; i < N; i++) if (ins[i * 4 + 3] < 128) { seen[i] = 1; q[t++] = i; }
    while (h < t) { const i = q[h++], x = i % W; if (dist[i] >= MAXD) continue; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !seen[j]) { seen[j] = 1; if (light(j)) { d[j * 4] = d[j * 4 + 1] = d[j * 4 + 2] = 255; dist[j] = dist[i] + 1; q[t++] = j; } } }
    g.putImageData(im, 0, 0);
  }
  function stkBuild(ai, paper) {
      /* ív: 300 dpi, 3 mm margó, az AI-kép beleférve; vágóvonal 1 mm-rel a matricák körül */
      const SW = 1200, SH = paper === '4x6' ? 1800 : 2100, m = Math.round(3 / 25.4 * 300), aw = ai.naturalWidth, ah = ai.naturalHeight, kk = Math.min((SW - 2 * m) / aw, (SH - 2 * m) / ah), dw = aw * kk, dh = ah * kk, dx = (SW - dw) / 2, dy = (SH - dh) / 2;
      const t = BoothStk.trace(ai, { offsetFrac: (1 / 25.4 * 300) / dh });
      if (!t.polys.length) throw new Error('Az AI-képen nem találtam matricát – próbáld újra.');
      const sheet = document.createElement('canvas'); sheet.width = SW; sheet.height = SH; const gs = sheet.getContext('2d'); gs.fillStyle = '#fff'; gs.fillRect(0, 0, SW, SH); gs.drawImage(ai, dx, dy, dw, dh);
      let polys = t.polys.map(p => p.map(([x, y]) => [dx + x * dw, dy + y * dh]));
      /* 12-24: tartalom nélküli (szinte csak fehér) matrica kimarad – az AI néha üres formát rajzol */
      const px = gs.getImageData(0, 0, SW, SH).data, full = (p) => { const P = new Path2D(); p.forEach(([x, y], i) => i ? P.lineTo(x, y) : P.moveTo(x, y)); P.closePath(); let xs = p.map(q => q[0]), ys = p.map(q => q[1]), n = 0, ink = 0; for (let y = Math.max(0, Math.min(...ys) | 0); y < Math.min(SH, Math.max(...ys)); y += 6) for (let x = Math.max(0, Math.min(...xs) | 0); x < Math.min(SW, Math.max(...xs)); x += 6) { if (!gs.isPointInPath(P, x, y)) continue; n++; const i = ((y | 0) * SW + (x | 0)) * 4; if (px[i] + px[i + 1] + px[i + 2] < 690) ink++; } return n === 0 || ink / n > 0.12; };
      const kept = polys.filter(full); if (kept.length) polys = kept;
      /* a vágóvonalakon kívüli rész fehér (pl. szürke AI-háttérnél ne nyomtasson feleslegesen) */
      gs.save(); gs.beginPath(); gs.rect(0, 0, SW, SH); polys.forEach(p => { p.forEach(([x, y], i) => i ? gs.lineTo(x, y) : gs.moveTo(x, y)); gs.closePath(); }); gs.fillStyle = '#fff'; gs.fill('evenodd'); gs.restore();
      /* 12-25: az AI néha halványszürke kontúrt/árnyékot rajzol a fehér szegély köré – ezt a vágóvonal felől befelé fehérre festjük
         (csak a színtelen, világos képpontokat; a tartalomnál – haj, bőr, ruha, kellék – megáll), így nem nyomtatódik ki szürke sáv */
      stkDegrey(sheet, polys);
      return { sheet, polys };
  }
  async function stkPrint() {
    show('busy'); const say = tx => { $('[data-busyt]').textContent = tx; }; say('Matricaív nyomtatása…');
    try {
      const st = S.stk;
      if (st.paper === '4x7' && window.PixCut) {   /* 12-23: a 4×7"-es matricaív mindig a PixCut-re megy (más nyomtató nem tudja kivágni) – a nyomtatóválasztás mentése nélkül is */ await window.PixCut.printSheet(st.sheet, st.polys, tx => { say(tx); B.log('pixcut: ' + tx); }); }
      else { const r = await doPrint(st.sheet, S.copies || 1, S.lastPhoto); say(r.remote ? 'Elküldve a nyomtatóra!' : 'Kész! Vedd ki a matricaívet a nyomtatóból.'); }
      counted(S.lastPhoto, 1); B.log('AI matrica: ív nyomtatva (' + st.paper + ')');
      await sleep(2500); show('start'); warnings();
    } catch (e) { show('review'); err(e.message); idle(); }
  }
  function aiOut(orig, ai) {
    const cv = $('[data-out]'), vo = $('[data-outv]'); vo.hidden = true; vo.removeAttribute('src'); cv.hidden = false;
    const o = { title: (S.cfg.event && S.cfg.event.deal && S.cfg.event.title) || S.cfg.title || 'EventCrazy', date: today() };
    if ((U().ai || {}).out === 'both') BoothCompose.pair(cv, orig, ai, o);
    else BoothCompose.compose(cv, [ai], Object.assign({ tpl: S.tpl && S.tpl.shots === 1 ? S.tpl : null }, o));
    /* 2026-11-27: ha a rendezvénynek van (egyablakos) sablonja, a galériába is a sablonos AI-kép kerül (felülírja a nyers AI-képet) */
    if ((U().ai || {}).out !== 'both' && S.tpl && S.tpl.shots === 1 && S.lastPhoto && S.cfg.event) { const ev = S.cfg.event; call(B.keep, ev.ev, ev.deal || 0, ev.date || '', S.lastPhoto, cv.toDataURL('image/jpeg', 0.92), { kind: 'aiframed' }).catch(e => B.log('sablonos AI-kép mentése: ' + e.message)); }
    S.shots = [ai]; S.pool = null; S.pick = false; S.pending = null; S.copies = Number(S.cfg.copies) || 1; $('[data-cpn]').textContent = S.copies;
  }
  function aiReview(noAuto) {
    drawBtns(S.mode === 'aidraw' && !!S.drawClip);
    $('[data-printui]').hidden = false; $('[data-stickerbtn]').hidden = !U().sticker; $('[data-thumbs]').hidden = true; shareButtons();
    $('[data-qrbox]').hidden = true; show('review');
    if (S.cfg.boothKey && S.lastPhoto) showQr($('[data-qrbox]'), $('[data-qr]'), S.cfg.event.ev, S.lastPhoto);
    if (S.cfg.autoPrint && !noAuto) { print(); return; }
    idle();
  }
  /* 0.15.0: AI-rajz – a kész AI-kép „élő megrajzolása” a képernyőn (draw.js); automatikus nyomtatásnál a nyomtatás közben már fut */
  async function drawAi(orig, ai) {
    aiOut(orig, ai); S.drawClip = null; S.drawVid = '';
    const pr = S.cfg.autoPrint ? doPrint($('[data-out]'), S.copies, S.lastPhoto).then(r => ({ r }), e => ({ e })) : null;
    show('draw');
    let clip = null;
    try { clip = await BoothDraw.play($('[data-drawcv]'), ai, Math.max(8, Math.min(60, Number(U().drawSec) || 20)), null, { record: U().drawVideo !== false }); } catch (e) { B.log('AI-rajz: ' + e.message); }
    /* 0.16.0: a rajzolás videója a galériába (a fotó mellé, saját QR-kóddal) és helyben is megmarad */
    if (clip && clip.blob && clip.blob.size) {
      S.drawClip = clip;
      try {
        const ev = S.cfg.event, vid = await call(B.newTok, 10); S.drawVid = vid;
        const du = await BoothClips.blobToDataUrl(clip.blob);
        call(B.keep, ev.ev, ev.deal || 0, ev.date || '', vid, du, { poster: clip.poster, kind: 'video' }).catch(e => B.log('AI-rajz videó mentése: ' + e.message));
      } catch (e) { B.log('AI-rajz videó: ' + e.message); }
    } else await sleep(1500);
    if (!pr) { aiReview(true); return; }
    show('busy'); $('[data-busyt]').textContent = remote() ? 'Küldés a nyomtatóra…' : 'Nyomtatás…';
    const x = await pr;
    if (x.e) { aiReview(true); err(x.e.message); return; }
    const r = x.r;
    $('[data-busyt]').textContent = r.remote ? 'Elküldve! A rajzot a nyomtatónál veheted át' + (r.ahead ? ' (előtted ' + r.ahead + ' kép).' : '.') : 'Kész! Vedd ki a rajzot a nyomtatóból.' + (r.n < S.copies ? ' (' + r.n + ' példány – elérted a keretet)' : '');
    await sleep(r.remote ? 3500 : 2500); show('start'); warnings();
  }
  /* 0.17.0: a program önfrissítése – csak kézzel (Beállítások → Gép → Program frissítése) */
  function updText(t) { const e = $('[data-updt]'); if (e) e.innerHTML = t; }
  async function updInfo() {
    const cur = (S.cfg && S.cfg.version) || '';
    if (!B.updCheck) { updText('Jelenlegi változat: ' + esc(cur) + '. Az önfrissítéshez egyszer kézzel kell telepíteni a 0.17.0-s vagy újabb programot.'); const b = $('[data-act=updcheck]'); if (b) b.hidden = true; return false; }
    updText('Jelenlegi változat: <b>' + esc(cur) + '</b>. Új változatot a „Frissítés keresése” gombbal tölthetsz le – magától nem frissül.'); return true;
  }
  async function updCheck() {
    if (!(await updInfo())) return;
    const g = $('[data-act=updgo]'); g.hidden = true; updText('Keresés…');
    try {
      const r = await call(B.updCheck);
      /* 12-13: a gomb a felületet is frissíti (a kezelő kérte – rendezvény alatt is) */
      if (!r.avail) {
        updText('A program naprakész (' + esc(r.cur) + '). Felület keresése…');
        const had = S.uiNew, u = B.uiCheck ? await call(B.uiCheck).catch(() => false) : false;
        if ((u || had) && B.reloadUi) { updText('A program naprakész (' + esc(r.cur) + '). Új felület letöltve – betöltés pár másodperc múlva…'); B.log('kezelő: felület frissítése (Frissítés keresése)'); S.uiNew = false; setTimeout(() => { if (!S.busy) B.reloadUi(); }, 2500); }
        else updText('A program és a felület is naprakész (' + esc(r.cur) + (S.uiVer ? ' · ' + esc(S.uiVer) : '') + ').');
        return;
      }
      S.updV = r.avail.v;
      updText('Új változat érhető el: <b>' + esc(r.avail.v) + '</b> (most: ' + esc(r.cur) + ', ' + (r.avail.small ? 'kis frissítés, csak a programkód: ' : 'teljes csomag: ') + Math.max(1, Math.round((r.avail.size || 0) / 1048576)) + ' MB). A telepítés után a program magától újraindul – a beállítások, képek és sablonok megmaradnak. Rendezvény közben ne indítsd.');
      g.hidden = false; g.textContent = 'Letöltés és telepítés (' + r.avail.v + ')';
    } catch (e) { updText('Nem sikerült a keresés: ' + esc(e.message)); }
  }
  /* 2026-11-27: a panelből kért programfrissítés (Napló → Szelfigépek → „Program frissítése”) – csak tétlen kezdőképernyőn,
     fotózás közben soha; az eredményt a következő állapotjelentés viszi vissza (upd_res), a siker a frissített verzióból látszik */
  /* 2026-11-27: frissítés előtt piros felirat a képernyőn, és megjegyezzük a teljes képernyős állapotot – újraindulás után
     minden onnan folytatódik (a rendezvény, a sablon, a módok és a beállítások amúgy is megmaradnak a gépen) */
  async function updPrep(v) {
    let o = document.querySelector('.updov');
    if (!o) { o = document.createElement('div'); o.className = 'updov'; document.body.appendChild(o); }
    o.innerHTML = '<b>A program frissítés miatt újraindul</b><span>' + esc(v ? 'Új változat: ' + v + ' · ' : '') + 'pár másodperc, utána minden onnan folytatódik, ahol abbahagytad.</span>';
    try { const f = await B.isFullscreen(); lsSet('cb_resume', { fs: !!(f && f.ok && f.v), at: Date.now() }); } catch (e) { /* */ }
  }
  function updUnprep() { const o = document.querySelector('.updov'); if (o) o.remove(); lsSet('cb_resume', null); }
  /* 2026-11-27: ablakos nézetben a bal felső sarokban teljes képernyő gomb */
  /* 12-04: keskeny képernyőn a fülek csak ikonnal látszanak – a név súgóként és felolvasóknak megmarad */
  document.querySelectorAll('.st-tabs button').forEach(b => { const t = b.textContent.trim(); if (t) { b.title = t; b.setAttribute('aria-label', t); } });
  async function fsSync() { try { const r = await B.isFullscreen(); const b = $('[data-act=fsgo]'), w = !!(r && r.ok && !r.v); if (b) b.hidden = !w; document.body.classList.toggle('win', w); /* ablakban a rejtett sarok-zóna nem takarja a gombot */ } catch (e) { /* */ } }
  window.addEventListener('resize', () => { clearTimeout(S.fsT); S.fsT = setTimeout(fsSync, 300); });
  async function remoteUpd() {
    if (S.updRun) return;
    /* 2026-11-27: a Kezelő menüből és a galériából is frissít (csak fotózás közben nem) */
    if (S.busy || !['start', 'station', 'settings', 'gallery', 'photo'].includes(S.scr)) { S.updRes = 'vár: a gép épp fotóz – a kezdőképernyőn frissít'; return; }
    if (!B.updCheck) { S.updRes = 'hiba: ehhez a programhoz kézi telepítés kell (0.17.0 vagy újabb)'; return; }
    S.updRun = 1; S.updRes = 'keresés';
    try {
      const r = await call(B.updCheck);
      if (!r.avail) { S.updRes = 'naprakész: ' + r.cur; S.updRun = 0; beat(); return; }
      S.updRes = 'letöltés: ' + r.cur + ' → ' + r.avail.v; beat(); B.log('panelből kért frissítés: ' + r.cur + ' → ' + r.avail.v); await updPrep(r.avail.v);
      await call(B.updDownload);
      S.updRes = 'telepítés: ' + r.avail.v; await beat();
      await call(B.updInstall);
    } catch (e) { updUnprep(); S.updRes = 'hiba: ' + e.message; S.updRun = 0; diagSoon('programfrissítés: ' + e.message); beat(); }
  }
  async function updGo() {
    if (S.busy) { err('Fotózás közben nem lehet frissíteni.'); return; }
    const g = $('[data-act=updgo]'), bar = $('[data-updbar]'); g.disabled = true;
    bar.hidden = false; bar.firstElementChild.style.transform = 'scaleX(0)';
    if (B.onUpdProgress && !S.updHook) { S.updHook = 1; B.onUpdProgress(p => { bar.firstElementChild.style.transform = 'scaleX(' + Math.min(1, p) + ')'; updText('Letöltés… ' + Math.round(p * 100) + '%'); }); }
    try {
      updText('Letöltés…'); await call(B.updDownload);
      updText('Telepítés – a program pár másodpercre bezárul, majd az új változattal újraindul…'); await updPrep('');
      await call(B.updInstall);
    } catch (e) { updUnprep(); g.disabled = false; bar.hidden = true; updText('A frissítés nem sikerült: ' + esc(e.message) + ' – a mostani változat marad.'); }
  }
  /* 0.16.0: AI-rajz a kész képernyőn – újrajátszás (a rögzített videó) és a videó QR-kódja */
  function drawBtns(on) {
    const w = $('[data-drawbtns]'); if (!w) return; w.hidden = !on; S.drawQr = false;
    const sp = $('[data-qrbox] span'), bx = $('[data-qrbox]'); if (sp && !bx.dataset.lan && !bx.dataset.err) sp.innerHTML = 'Olvasd be a telefonoddal,<br>és töltsd le a fotódat!';
    const q = $('[data-act=drawqr]'); if (q) { q.hidden = !(on && S.drawVid && qrOn() && (S.cfg.boothKey || lanActive())); q.textContent = 'Videó QR'; }
  }
  function drawPlay() {
    if (!S.drawClip) return;
    const cv = $('[data-out]'), vo = $('[data-outv]');
    if (vo.dataset.u) URL.revokeObjectURL(vo.dataset.u);
    vo.dataset.u = URL.createObjectURL(S.drawClip.blob); vo.src = vo.dataset.u; vo.loop = false; vo.muted = true;
    cv.hidden = true; vo.hidden = false; vo.currentTime = 0; vo.play().catch(() => {});
    vo.onended = () => { vo.onended = null; vo.loop = true; if (S.scr === 'review' && S.mode === 'aidraw') { vo.hidden = true; cv.hidden = false; } };
    idle();
  }
  function drawQrToggle() {
    S.drawQr = !S.drawQr; const ev = S.cfg.event;
    $('[data-act=drawqr]').textContent = S.drawQr ? 'Kép QR' : 'Videó QR';
    showQr($('[data-qrbox]'), $('[data-qr]'), ev.ev, S.drawQr ? S.drawVid : S.lastPhoto).then(() => { const sp = $('[data-qrbox] span'); if (sp && !$('[data-qrbox]').dataset.lan && !$('[data-qrbox]').dataset.err) sp.innerHTML = 'Olvasd be a telefonoddal,<br>és töltsd le a ' + (S.drawQr ? 'rajzvideót!' : 'fotódat!'); });
    idle();
  }
  /* ha az AI nem sikerül (nincs net, elfogyott a keret, a szolgáltató elutasította): az eredeti fotó a szokásos módon */
  function aiFallback(msg, img) {
    clearInterval(S.aiT);
    const code = (/\[([a-z0-9]+)\]\s*$/i.exec(msg || '') || [])[1] || '';
    const why = code === 'limit' ? 'Elfogyott a rendezvény AI-kerete.' : code === 'refused' ? 'Ezt a képet a rajzoló nem tudta feldolgozni.' : code === 'off' ? 'Az AI ezen a rendezvényen nincs bekapcsolva.' : 'A rajzoló most nem elérhető.';
    B.log('AI-hiba: ' + msg);
    S.shots = [img]; S.pool = [img]; S.pick = false;
    review();
    err(why + ' Itt az eredeti fotód.');
  }
  $('[data-aistyles]').addEventListener('click', e => { const b = e.target.closest('[data-ais]'); if (b) aiDone(Number(b.dataset.ais)); });
  /* 0.20.0: más kameraprogram (LumaBooth, EOS Utility…) – a kamerát egyszerre csak egy program foghatja; legfeljebb 2 percenként kérdez */
  async function conflictCheck() {
    if (WEB() || !B.procs || (S.ccAt && Date.now() - S.ccAt < 120000)) return; S.ccAt = Date.now();
    let L = []; try { const r = await call(B.procs); L = (r && r.list) || []; } catch (e) { return; }
    if (!L.length) return;
    B.log('más kameraprogram fut: ' + L.join(', '));
    const v = await ask('Más kameraprogram fut', L.join(', ') + ' fut a gépen. A fényképezőgépet egyszerre csak egy program használhatja, ezért a Crazy Booth így nem éri el. Bezárjam?', [['kill', 'Bezárom', 'pri'], [null, 'Nem', 'ghost']]);
    if (v !== 'kill') return;
    try { const k = await call(B.procKill); note('Bezárva: ' + ((k && k.length ? k : L).join(', ')) + ' – a kamera újracsatlakozik.'); if (B.camReset) await call(B.camReset).catch(() => {}); }
    catch (e) { err('Nem sikerült bezárni: ' + e.message); }
  }
  /* 12-23: kamera-figyelő – ha a fényképező megszakadt (pl. Selfie #3, 12.22.: táp / USB), a kezdőképernyőn percenként
     újrapróbálja; ha a fényképező visszajön, magától folytatja (programújraindítás nélkül), ha nem, a kamerakezelőt újraindítja */
  async function camWatch() {
    if (WEB() || !B.camInit || S.busy || S.scr !== 'start' || !S.camBadAt) return;
    try {
      const r = await tmo(call(B.camInit), 20000, 'a fényképezőgép'); S.camBadAt = 0; if (typeof r === 'string' && r) S.camName = r;
      note('A fényképezőgép újra csatlakozott – lehet fotózni.'); B.log('kamera-figyelő: a fényképező újra elérhető');
      if (B.camSet && U().camProps) { const c = await camApply(U().camProps); if (c.errs.length) B.log('kamerabeállítás: ' + c.errs.join(' · ')); }
      warnings();
    } catch (e) {
      B.log('kamera-figyelő: még nem elérhető (' + e.message + ') – a kamerakezelő újraindítása');
      if (B.camReset) await call(B.camReset).catch(() => {});
    }
  }
  setInterval(() => { camWatch().catch(() => {}); }, 60000);
  async function initCam() {
    await conflictCheck();
    try { await call(B.camInit); } catch (e) {
      if (WEB() || !B.camReset) { err(e.message); return; }
      B.log('kamera indítási hiba – újracsatlakozás: ' + e.message);
      try { await call(B.camReset); } catch (e2) { err(e2.message); return; }
    }
    /* v0.9: a mentett DSLR-beállítások visszaállítása (ISO, rekesz, záridő…) */
    if (!WEB() && B.camSet && U().camProps) { const r = await camApply(U().camProps); if (r.errs.length) B.log('kamerabeállítás: ' + r.errs.join(' · ')); }
  }
  /* ---------- kamerabeállítás élőképpel (kezdőképernyő ☀ gomb)
   * DSLR (digiCamControl): záridő, ISO, expozíció-korrekció, fehéregyensúly, kézi fehéregyensúly (Kelvin, 0.12-es programtól)
   * webkamera: amit a kamera tud (záridő, ISO, expozíció, fehéregyensúly / Kelvin); ha semmit, világosítás az élőképen és a fotón */
  const evNum = s => { const m = /^([+-]?\d+(?:[.,]\d+)?)/.exec(String(s).trim()); return m ? Number(m[1].replace(',', '.')) : NaN; };
  const evFmt = n => (n > 0 ? '+' : '') + (Math.round(n * 10) / 10).toString().replace('.', ',') + ' EV';
  const evFilter = () => { const n = WEB() ? Number(U().webEv) || 0 : 0; return n ? 'brightness(' + Math.pow(2, n / 2.2).toFixed(3) + ')' : 'none'; };
  function evShow() {
    const f = evFilter(); [$('[data-video]'), $('[data-evv]')].forEach(x => { if (x) x.style.filter = f === 'none' ? '' : f; });
    const cp = U().camProps || {}, n = WEB() ? Number(U().webEv) || 0 : evNum(cp.exposurecompensation);
    $('[data-evval]').textContent = 'Kamera' + (n ? ' · ' + evFmt(n) : '');
  }
  const CAM_ROWS = [['aperture', 'Rekesz'], ['shutterspeed', 'Záridő'], ['iso', 'ISO'], ['exposurecompensation', 'Expozíció'], ['whitebalance', 'Fehéregyensúly'], ['temperature', 'Kézi fehéregyensúly']];
  /* S.cp: { key: { label, values: [..], idx, kind: 'step' | 'select', off } } */
  function camRows() {
    const box = $('[data-evrows]'); if (!S.cp) { box.innerHTML = ''; return; }
    const tabs = S.cpLive && S.cpPhoto ? '<div class="evp-tabs" role="tablist"><button type="button" role="tab" data-act="evtab" data-t="live" aria-selected="' + (S.evTab === 'live') + '">Élőkép</button><button type="button" role="tab" data-act="evtab" data-t="photo" aria-selected="' + (S.evTab === 'photo') + '">Fotó</button></div>' +
      '<p class="evp-hint">' + (S.evTab === 'live' ? 'Amit a vendég lát a visszaszámlálás alatt. Exponáláskor magától a Fotó fül beállításai állnak vissza.' : 'A kész (vakus) kép beállításai – a Próbakép ezekkel exponál.') + '</p>' : '';
    box.innerHTML = tabs + Object.entries(S.cp).map(([k, r]) => {
      const v = r.values[r.idx] != null ? r.values[r.idx] : '–';
      if (r.kind === 'select') return '<div class="evp-r' + (r.off ? ' off' : '') + '"><span>' + esc(r.label) + '</span><select data-cpsel="' + k + '">' + r.values.map((o, i) => '<option value="' + i + '"' + (i === r.idx ? ' selected' : '') + '>' + esc(r.show ? r.show(o) : o) + '</option>').join('') + '</select></div>';
      return '<div class="evp-r' + (r.off ? ' off' : '') + '"><span>' + esc(r.label) + '</span><button type="button" data-act="cpdn" data-k="' + k + '"' + (r.idx <= 0 ? ' disabled' : '') + ' aria-label="' + esc(r.label) + ' le">‹</button><b>' + esc(r.show ? r.show(v) : v) + '</b><button type="button" data-act="cpup" data-k="' + k + '"' + (r.idx >= r.values.length - 1 ? ' disabled' : '') + ' aria-label="' + esc(r.label) + ' fel">›</button>' +
        /* 2026-11-27: a kézi fehéregyensúlyhoz csúszka is (gyors állítás); a gépre elengedéskor megy ki */
        ((k === 'temperature' || k === 'colorTemperature') && r.values.length > 2 ? '<input type="range" class="evp-sl" min="0" max="' + (r.values.length - 1) + '" step="1" value="' + r.idx + '" data-cprange="' + k + '" aria-label="' + esc(r.label) + ' csúszka">' : '') + '</div>';
    }).join('');
  }
  $('[data-evrows]').addEventListener('change', e => { const sel = e.target.closest('[data-cpsel]'); if (sel) camSet(sel.dataset.cpsel, Number(sel.value)); const rg = e.target.closest('[data-cprange]'); if (rg) camSet(rg.dataset.cprange, Number(rg.value)); });
  $('[data-evrows]').addEventListener('input', e => { const rg = e.target.closest('[data-cprange]'); if (!rg) return; const r = S.cp && S.cp[rg.dataset.cprange]; if (!r) return; const v = r.values[Number(rg.value)]; const b = rg.parentNode.querySelector('b'); if (b) b.textContent = r.show ? r.show(v) : v; });
  async function evOpen() {
    const p = $('[data-evp]'), v = $('[data-evv]'), im = $('[data-evimg]'); p.hidden = false; $('[data-evmsg]').textContent = ''; S.evOpen = true; S.cp = null; S.cpLive = null; S.cpPhoto = null; S.evTab = 'photo'; camRows();
    if (WEB()) {
      im.hidden = true; v.hidden = false;
      try { const st = await webStream(); if (v.srcObject !== st) v.srcObject = st; await v.play().catch(() => {}); } catch (x) { $('[data-evmsg]').textContent = x.message; return; }
      webRows(); evShow(); return;
    }
    v.hidden = true; im.hidden = false;
    try {
      await lvAltOff();   /* a fotó beállításait olvassuk be (ha élőkép-beállítás maradt a gépen, az előbb visszaáll) */
      const P = await call(B.camProps) || {}; S.cp = {};
      for (const [k, label] of CAM_ROWS) {
        const x = P[k] || {}; let vals = (x.list || []).slice();
        if (!vals.length) continue;
        if (k === 'aperture') vals = vals.filter(o => !isNaN(fnum(o))).sort((a, b) => fnum(a) - fnum(b));
        if (k === 'exposurecompensation' || k === 'temperature') vals = vals.map(o => ({ o, n: evNum(o) })).filter(o => !isNaN(o.n)).sort((a, b) => a.n - b.n).map(o => o.o);
        const idx = Math.max(0, vals.indexOf(x.cur));
        S.cp[k] = { label, values: vals, idx, kind: k === 'whitebalance' ? 'select' : 'step' };
      }
      if (S.cp.temperature) S.cp.temperature.off = !/kelvin/i.test((S.cp.whitebalance && S.cp.whitebalance.values[S.cp.whitebalance.idx]) || '');
      S.cpPhoto = S.cp; S.cpLive = {};
      /* 2026-11-30: Élőkép fül – külön beállítás az élőképhez (üres = mint a fotón); azonnal a gépre megy, mentődik, a visszaszámlálásnál is ez él */
      const lc = lvCfg(), fmtA = v => /^f/i.test(v) ? v : 'f/' + v;
      for (const [k, label] of [['aperture', 'Rekesz'], ['shutterspeed', 'Záridő'], ['iso', 'ISO'], ['whitebalance', 'Fehéregyensúly']]) {
        const x = P[k] || {}; let L = (x.list || []).slice(); if (!L.length) continue;
        if (k === 'aperture') L = L.filter(o => !isNaN(fnum(o))).sort((a, b) => fnum(a) - fnum(b));
        const vals = [''].concat(k === 'aperture' ? ['open'] : k === 'whitebalance' ? ['auto'] : [], L);
        S.cpLive[k] = { label, values: vals, idx: Math.max(0, vals.indexOf(lc[k] || '')), kind: k === 'whitebalance' ? 'select' : 'step',
          show: v => v === '' ? 'mint a fotón' : v === 'open' ? 'legtágabb' : v === 'auto' ? 'automatikus' : k === 'aperture' ? fmtA(v) : v,
          apply: async v => { const c = Object.assign({}, lvCfg()); if (v) c[k] = v; else delete c[k];
            S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { lvCam: c, lvAlt: '' }) }));
            await lvAltOff(); await lvAltOn(); $('[data-evmsg]').textContent = 'Élőkép: mentve – a visszaszámlálás alatt is így látszik.'; } };
      }
      { const vals = [0, 1, 2, 3, 4, 5, 6];
        S.cpLive.lvBoost = { label: 'Képernyő-világosítás (csak a képernyőn)', values: vals, idx: Math.max(0, vals.indexOf(Number(U().lvBoost) || 0)), kind: 'step', show: v => v ? '+' + String(v).replace('.', ',') + ' EV' : 'ki',
          apply: async v => { S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { lvBoost: v }) })); lvBoostApply(); $('[data-evmsg]').textContent = 'Mentve – csak az élőképet világosítja, a fotót nem.'; } }; }
      if (S.cpPhoto.aperture) S.cpPhoto.aperture.show = fmtA;
      S.evTab = 'live'; S.cp = S.cpLive; await lvAltOn();
      if (!Object.keys(S.cp).length) $('[data-evmsg]').textContent = 'A kamera nem adott beállítási értékeket (fut a digiCamControl, be van kötve a gép?).';
      else if (!P.temperature) $('[data-evmsg]').textContent = 'Kézi fehéregyensúly (Kelvin): a 0.12-es programtól.';
      camRows();
    } catch (x) { $('[data-evmsg]').textContent = x.message; }
    try { await call(B.liveStart); lvAttach(im, () => S.evOpen); } catch (x) { $('[data-evmsg]').textContent = 'Élőkép: ' + x.message; }
  }
  async function evTab(t) {
    if (!S.cpLive || !S.cpPhoto || S.evTab === t || S.evTabBusy) return; S.evTabBusy = true;
    await evBack();
    S.evTab = t; S.cp = t === 'live' ? S.cpLive : S.cpPhoto; camRows(); $('[data-evmsg]').textContent = 'Átállás…';
    try { if (t === 'live') await lvAltOn(); else await lvAltOff(); $('[data-evmsg]').textContent = ''; } catch (x) { $('[data-evmsg]').textContent = x.message; }
    S.evTabBusy = false;
  }
  function camStep(k, d) { const r = S.cp && S.cp[k]; if (!r) return; const i = r.idx + d; if (i < 0 || i >= r.values.length) return; camSet(k, i); }
  async function camSet(k, i) {
    const r = S.cp[k]; if (!r) return;
    if (WEB() || r.apply) { r.idx = i; await r.apply(r.values[i]); camRows(); return; }
    const val = r.values[i]; $('[data-evmsg]').textContent = 'Beállítás…';
    try {
      const saved = Object.assign({}, U().camProps || {});
      if (k === 'temperature' && S.cp.whitebalance) {   /* a Kelvin csak „Kelvin” fehéregyensúlynál hat: előbb azt kapcsoljuk */
        const wb = S.cp.whitebalance, ki = wb.values.findIndex(o => /kelvin/i.test(o));
        if (ki >= 0 && wb.idx !== ki) { await call(B.camSet, 'whitebalance', wb.values[ki]); wb.idx = ki; }
        if (ki >= 0) { delete saved.whitebalance; saved.whitebalance = wb.values[ki]; }
      }
      await call(B.camSet, k, val); r.idx = i;
      delete saved[k]; saved[k] = val;
      if (k === 'whitebalance' && S.cp.temperature) S.cp.temperature.off = !/kelvin/i.test(val);
      if (k === 'temperature') r.off = false;
      S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { camProps: saved }) }));
      $('[data-evmsg]').textContent = 'Mentve – induláskor is ez lesz.' + (k === 'exposurecompensation' ? ' Kézi (M) módban a korrekció nem hat.' : '');
      evShow();
    } catch (x) { $('[data-evmsg]').textContent = x.message; }
    camRows();
  }
  /* webkamera: a getCapabilities szerint, amit tud; a beállítás a következő indításkor is visszaáll (webApply) */
  function webRows() {
    const t = S.stream && S.stream.getVideoTracks()[0], caps = (t && t.getCapabilities && t.getCapabilities()) || {}, cur = (t && t.getSettings && t.getSettings()) || {};
    const W = Object.assign({}, U().webCam || {}); S.cp = {};
    const rng = (c, n) => { const out = [], st = c.step || (c.max - c.min) / n; for (let x = c.min; x <= c.max + 1e-9 && out.length < 200; x += st) out.push(Math.round(x * 1000) / 1000); return out; };
    const near = (vals, x) => vals.reduce((bi, v, i) => Math.abs(v - x) < Math.abs(vals[bi] - x) ? i : bi, 0);
    const save = async patch => { Object.assign(W, patch); S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { webCam: W }) })); };
    const apply = async c => { try { await t.applyConstraints({ advanced: [c] }); $('[data-evmsg]').textContent = 'Mentve.'; } catch (x) { $('[data-evmsg]').textContent = 'A kamera nem fogadta el: ' + x.message; } };
    /* 2026-11-28: vissza lehessen állni automatikus expozícióra (korábban egy kézi záridő / ISO után a kamera soha többé nem kompenzált) */
    if (caps.exposureMode && caps.exposureMode.includes('continuous') && caps.exposureMode.includes('manual')) {
      const man = !!(W.exposureTime || W.iso);
      S.cp.expMode = { label: 'Expozíció', values: ['continuous', 'manual'], idx: man ? 1 : 0, kind: 'select', show: m => m === 'continuous' ? 'Automatikus (ajánlott)' : 'Kézi (záridő / ISO lent)',
        apply: async m => { if (m === 'continuous') { delete W.exposureTime; delete W.iso; await apply({ exposureMode: 'continuous' }); S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { webCam: W }) })); } else await apply({ exposureMode: 'manual' }); webRows(); } };
    }
    if (caps.exposureTime && caps.exposureMode && caps.exposureMode.includes('manual')) {
      const vals = rng(caps.exposureTime, 40);
      S.cp.exposureTime = { label: 'Záridő', values: vals, idx: near(vals, W.exposureTime || cur.exposureTime || vals[0]), kind: 'step', show: v => '1/' + Math.round(10000 / v),
        apply: async v => { await apply({ exposureMode: 'manual', exposureTime: v }); await save({ exposureTime: v }); } };
    }
    if (caps.iso) { const vals = rng(caps.iso, 20); S.cp.iso = { label: 'ISO', values: vals, idx: near(vals, W.iso || cur.iso || vals[0]), kind: 'step', apply: async v => { await apply({ exposureMode: 'manual', iso: v }); await save({ iso: v }); } }; }
    if (caps.exposureCompensation) { const vals = rng(caps.exposureCompensation, 12); S.cp.exposureCompensation = { label: 'Expozíció', values: vals, idx: near(vals, W.exposureCompensation || 0), kind: 'step', show: evFmt, apply: async v => { await apply({ exposureCompensation: v }); await save({ exposureCompensation: v }); } }; }
    else { const vals = [-3, -2.5, -2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3]; S.cp.webEv = { label: 'Világosítás', values: vals, idx: near(vals, Number(U().webEv) || 0), kind: 'step', show: evFmt, apply: async v => { S.cfg = Object.assign(S.cfg, await call(B.saveConfig, { ui: Object.assign({}, U(), { webEv: v }) })); evShow(); } }; }
    if (caps.whiteBalanceMode && caps.whiteBalanceMode.length > 1) {
      const modes = caps.whiteBalanceMode.slice(), nm = { continuous: 'Automatikus', manual: 'Kézi (Kelvin)', 'single-shot': 'Egyszeri mérés', none: 'Nincs' };
      S.cp.wbMode = { label: 'Fehéregyensúly', values: modes, idx: Math.max(0, modes.indexOf(W.wbMode || cur.whiteBalanceMode || 'continuous')), kind: 'select', show: m => nm[m] || m,
        apply: async m => { await apply({ whiteBalanceMode: m }); await save({ wbMode: m }); if (S.cp.colorTemperature) S.cp.colorTemperature.off = m !== 'manual'; } };
    }
    if (caps.colorTemperature) { const vals = rng(caps.colorTemperature, 30); S.cp.colorTemperature = { label: 'Kézi fehéregyensúly', values: vals, idx: near(vals, W.colorTemperature || cur.colorTemperature || 5000), kind: 'step', off: (W.wbMode || cur.whiteBalanceMode) !== 'manual', show: v => Math.round(v) + ' K',
      apply: async v => { await apply({ whiteBalanceMode: 'manual', colorTemperature: v }); await save({ wbMode: 'manual', colorTemperature: v }); if (S.cp.wbMode) S.cp.wbMode.idx = Math.max(0, S.cp.wbMode.values.indexOf('manual')); S.cp.colorTemperature.off = false; } }; }
    $('[data-evmsg]').textContent = Object.keys(S.cp).length > 1 ? 'Webkamera: amit ez a kamera állítani enged.' : 'Ez a webkamera nem enged kézi beállítást – a világosítás az élőképre és a fotóra kerül.';
    camRows();
  }
  /* induláskor / új webkamera-kapcsolatnál a mentett webkamera-beállítások */
  async function webApply() {
    const t = S.stream && S.stream.getVideoTracks()[0], W = U().webCam; if (!t || !W || !t.applyConstraints) return;
    const c = {};
    if (W.exposureTime) { c.exposureMode = 'manual'; c.exposureTime = W.exposureTime; }
    if (W.iso) { c.exposureMode = 'manual'; c.iso = W.iso; }
    if (W.exposureCompensation != null) c.exposureCompensation = W.exposureCompensation;
    if (W.wbMode) c.whiteBalanceMode = W.wbMode;
    if (W.wbMode === 'manual' && W.colorTemperature) c.colorTemperature = W.colorTemperature;
    try { await t.applyConstraints({ advanced: [c] }); } catch (x) { B.log('webkamera-beállítás: ' + x.message); }
  }
  /* 2026-11-30: próbakép – a mostani beállításokkal (vakuval) exponál, és megmutatja a végső képet a fényességgel; a galériába nem kerül */
  function lumaOf(img) {
    const c = document.createElement('canvas'); c.width = 120; c.height = 80; const g = c.getContext('2d'); g.drawImage(img, 0, 0, 120, 80); const d = g.getImageData(0, 0, 120, 80).data;
    let sum = 0, dark = 0, hot = 0; const n = d.length / 4;
    for (let i = 0; i < d.length; i += 4) { const y = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; sum += y; if (y < 25) dark++; if (y > 245) hot++; }
    return { y: Math.round(sum / n), dark: Math.round(dark * 100 / n), hot: Math.round(hot * 100 / n) };
  }
  async function evShot() {
    const b = document.querySelector('[data-act="evshot"]'), sh = $('[data-evshot]'), msg = $('[data-evmsg]');
    const bk = document.querySelector('[data-act="evback"]');
    if (S.evShotBusy) return; S.evShotBusy = true; b.disabled = true; b.textContent = 'Exponálás…'; msg.textContent = '';
    if (S.cpPhoto && S.evTab !== 'photo') { S.evTab = 'photo'; S.cp = S.cpPhoto; camRows(); }   /* a próbakép a fotó beállításaival exponál */
    await lvAltOff().catch(() => {});
    try {
      let src;
      if (WEB()) src = await snap();
      else { lvDetach($('[data-evimg]')); await lvAltOff(); src = await call(B.capture); }
      if (!src) throw new Error('Nem jött kép.');
      const img = await loadImg(src), L = lumaOf(img); 
      sh.src = src; sh.hidden = false; b.textContent = 'Új próbakép'; if (bk) bk.hidden = false;
      const cp = S.cp || {}, cur = k => cp[k] && cp[k].values ? cp[k].values[cp[k].idx] : '';
      msg.textContent = 'Próbakép · fényesség ' + L.y + '/255' + (L.hot >= 3 ? ' · beégett ' + L.hot + '% – túl világos' : '') + (L.dark >= 40 ? ' · sötét ' + L.dark + '% – túl sötét' : '') + (L.hot < 3 && L.dark < 40 ? ' · rendben' : '') + ([cur('shutterspeed'), cur('iso') ? 'ISO ' + cur('iso') : ''].filter(Boolean).length ? ' · ' + [cur('shutterspeed'), cur('iso') ? 'ISO ' + cur('iso') : ''].filter(Boolean).join(' · ') : '');
      B.log('próbakép (Kamera panel): fényesség ' + L.y + ' · beégett ' + L.hot + '% · sötét ' + L.dark + '%');
    } catch (e) { msg.textContent = 'Próbakép: ' + e.message; b.textContent = 'Próbakép'; if (!WEB()) { try { await B.liveStop().catch(() => {}); await call(B.liveStart); lvAttach($('[data-evimg]'), () => S.evOpen); } catch (x) { /* */ } } }
    finally { S.evShotBusy = false; b.disabled = false; }
  }
  /* 2026-11-30: a próbakép után külön gomb lép vissza az élőképhez – a Próbakép gomb megmarad (új próbakép) */
  async function evBack() {
    const sh = $('[data-evshot]'), b = document.querySelector('[data-act="evshot"]'), bk = document.querySelector('[data-act="evback"]');
    if (bk) bk.hidden = true; if (b) b.textContent = 'Próbakép'; if (!sh || sh.hidden) return;
    sh.hidden = true; sh.removeAttribute('src'); $('[data-evmsg]').textContent = '';
    if (!WEB()) { try { await B.liveStop().catch(() => {}); await call(B.liveStart); lvAttach($('[data-evimg]'), () => S.evOpen); } catch (x) { /* */ } }
  }
  async function evClose() { S.evTab = 'photo'; await lvAltOff().catch(() => {}); const sh = $('[data-evshot]'); if (sh) { sh.hidden = true; sh.removeAttribute('src'); } const tb = document.querySelector('[data-act="evshot"]'); if (tb) tb.textContent = 'Próbakép'; { const bk = document.querySelector('[data-act="evback"]'); if (bk) bk.hidden = true; } S.evOpen = false; lvDetach($('[data-evimg]')); $('[data-evp]').hidden = true; if (!WEB()) { try { await call(B.liveStop); } catch (x) { /* mindegy */ } } }
  const CAMP = [['iso', 'ISO', 'pl. 200'], ['aperture', 'Rekesz (f)', 'pl. 5.6'], ['shutterspeed', 'Záridő', 'pl. 1/125'], ['exposurecompensation', 'Expozíció-korrekció', 'pl. +0.3'], ['whitebalance', 'Fehéregyensúly', 'pl. Auto']];
  async function camRead() {
    const box = $('[data-camprops]');
    if (!B.camProps) { box.innerHTML = '<p class="st-up">Ehhez a program 0.9.0-s vagy újabb változata kell.</p>'; return; }
    box.innerHTML = '<p class="st-up">Beolvasás a kamerából…</p>';
    let P = {}; try { P = await call(B.camProps); } catch (e) { box.innerHTML = '<p class="st-up">' + esc(e.message) + '</p>'; return; }
    const saved = U().camProps || {};
    box.innerHTML = CAMP.map(([k, n, ph]) => {
      const x = P[k] || {}, L = x.list || [], v = saved[k] || '';
      const lbl = n + (x.cur ? ' <small>(most: ' + esc(x.cur) + ')</small>' : '');
      return '<label>' + lbl + (L.length ? '<select data-cp="' + k + '"><option value="">– nem állítjuk –</option>' + L.map(o => '<option' + (o === v ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>' : '<input data-cp="' + k + '" value="' + esc(v) + '" placeholder="' + esc(ph) + '">') + '</label>';
    }).join('');
  }
  async function camApply(vals) {
    const errs = [], good = {};
    for (const [k, v] of Object.entries(vals || {})) { if (!v || (k === 'temperature' && !/kelvin/i.test((vals || {}).whitebalance || ''))) continue; try { await call(B.camSet, k, v); good[k] = v; } catch (e) { errs.push(e.message); } }
    return { errs, good };
  }

  /* ---------- 2026-11-26: hibanapló a panelbe (automatikus, kattintás nélkül)
   * Indításkor, minden hibánál (legfeljebb percenként egyszer, az utána jövő sorokat is megvárva) és ha a panel kéri,
   * elküldi a program naplójának végét (booth.log), a verziót és az állapotot. Gépkulcs nélkül / hibás kulccsal is
   * (azonosítatlan gépként). A gépkulcs a küldés előtt kikerül a naplóból. Net nélkül megjegyzi, és 2 percenként újrapróbálja. */
  const DIAG_URL = 'https://eventcrazy.hu/wp-json/crazy/v1/booth/diag';
  const D = { t: 0, last: 0, why: [], busy: false };
  function diagInst() { try { let v = localStorage.getItem('cb_inst'); if (!v) { v = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); localStorage.setItem('cb_inst', v); } return v; } catch (e) { return 'nols'; } }
  function diagSoon(why) {
    if (D.why.length < 20) D.why.push(new Date().toLocaleTimeString('hu-HU') + ' ' + String(why).slice(0, 300));
    if (D.t) return;
    const wait = Math.max(20000, 60000 - (Date.now() - D.last));
    D.t = setTimeout(() => { D.t = 0; diagSend(); }, wait);
  }
  /* figyelmeztetéslista → napló: csak ha változott (ugyanaz a hiba 20 mp-enként nem megy újra) */
  const DSIG = {};
  function diagProblems(src, list) { const sig = (list || []).join(' · '); if (!sig) { DSIG[src] = ''; return; } if (DSIG[src] === sig) return; DSIG[src] = sig; diagSoon(src + ' – hiba: ' + sig); }
  function diagNow(why) { D.why.push(new Date().toLocaleTimeString('hu-HU') + ' ' + why); clearTimeout(D.t); D.t = 0; diagSend(); }
  function diagMerge(main, cb) {
    if (!cb) return main;
    const since = (/^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s/m.exec(main) || [])[1] || '';
    const add = [];
    cb.split(/\r?\n/).forEach(l => {
      const m = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) (.*)$/.exec(l); if (!m) return;
      const d = new Date(m[1] + 'T' + m[2]); if (isNaN(d)) return;
      const iso = d.toISOString(); if (since && iso < since) return;
      add.push(iso + ' cbcam: ' + m[3]);
    });
    if (!add.length) return main;
    const rows = []; let cur = null;
    main.split('\n').forEach(l => { const m = /^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s/.exec(l); if (m || !cur) { cur = [m ? m[1] : '', l]; rows.push(cur); } else cur[1] += '\n' + l; });
    add.forEach(l => rows.push([l.slice(0, 24), l]));
    rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return rows.map(r => r[1]).join('\n');
  }
  async function diagLog() {
    if (!B.uiInfo || !B.readImage) return '';
    try {
      const r = await B.uiInfo(); const f = r && r.ok && r.v && r.v.online ? String(r.v.file) : '';
      const m = /^(.*)[\\/]ui[\\/]current[\\/]index\.html$/.exec(f); if (!m) return '';
      const sep = f.indexOf('\\') >= 0 ? '\\' : '/';
      const rd = async n => {
        const x = await B.readImage(m[1] + sep + n).catch(() => null); if (!x || !x.ok) return '';
        const b64 = String(x.v).replace(/^data:[^,]*,/, ''), cut = b64.length > 400000; const bin = atob(cut ? b64.slice(-(400000 - (400000 % 4))) : b64);
        const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
        const t = new TextDecoder('utf-8').decode(u8); return cut ? t.slice(t.indexOf('\n') + 1) : t; /* levágott elejű sor eldobva */
      };
      let t = await rd('booth.log'); if (!t) return '';
      /* 2026-11-28: a kamerakezelő (cbcam) saját naplója is – helyi időből ISO-időre alakítva, időrendben összefésülve */
      try { t = diagMerge(t, await rd('cbcam.log')); } catch (e) { /* */ }
      return t.slice(-120000);
    } catch (e) { return 'naplóolvasási hiba: ' + e.message; }
  }
  async function diagSend() {
    if (D.busy) return; D.busy = true; D.last = Date.now();
    const why = D.why.splice(0); let pend = []; try { pend = JSON.parse(localStorage.getItem('cb_diag_p') || '[]'); } catch (e) { pend = []; }
    const reasons = pend.concat(why).slice(-30);
    try {
      const c = S.cfg || {}, key = String(c.boothKey || '');
      let log = await diagLog(); if (key.length >= 8) log = log.split(key).join('[gépkulcs]');
      /* 2026-11-26: csak az előző küldés óta írt sorok (a panel kérésére a teljes vég, legfeljebb 120 ezer karakter);
         az első küldésnél az utolsó 30 ezer karakter. Így egy küldés jellemzően néhány kB. */
      let since = ''; try { since = localStorage.getItem('cb_diag_ts') || ''; } catch (e) { since = ''; }
      const full = D.full; D.full = false;
      const tsOf = l => (/^(\d{4}-\d\d-\d\dT[\d:.]+Z)\s/.exec(l) || [])[1] || '';
      let lastTs = ''; log.split('\n').forEach(l => { const t = tsOf(l); if (t) lastTs = t; });
      if (!full) {
        if (since) { const L = log.split('\n'); let i = L.findIndex(l => { const t = tsOf(l); return t && t > since; }); log = i < 0 ? '' : L.slice(i).join('\n'); }
        else log = log.slice(-30000);
      }
      let st = {}; try { const r = await B.cloudStatus(); if (r && r.ok) st = r.v || {}; } catch (e) { st = {}; }
      const body = { inst: diagInst(), reasons, ver: String(c.version || '') + (S.uiVer ? '/' + S.uiVer : ''), os: navigator.userAgent.slice(0, 200), mac: !!c.mac,
        key: key ? (key.length >= 12 ? 'van' : 'rövid') : 'nincs', cam: c.camera || '', camOk: !S.cfg ? null : WEB() ? !!(S.stream && S.stream.getVideoTracks().some(t => t.readyState === 'live')) : null,
        net: navigator.onLine, scr: S.scr, event: c.event ? { deal: c.event.deal || 0, title: c.event.title || '', date: c.event.date || '' } : null, queue: st.queued || 0, upErr: st.err || '', log, full: full || !since };
      const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 30000);
      const r = await fetch(DIAG_URL, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, key ? { 'X-Booth-Key': key } : {}), body: JSON.stringify(body), signal: ctl.signal });
      clearTimeout(to);
      if (!r.ok && r.status !== 429) throw new Error('HTTP ' + r.status);
      try { localStorage.removeItem('cb_diag_p'); if (lastTs) localStorage.setItem('cb_diag_ts', lastTs); } catch (e) { /* */ }
    } catch (e) {
      try { localStorage.setItem('cb_diag_p', JSON.stringify(reasons)); } catch (x) { /* */ }
      clearTimeout(D.r); D.r = setTimeout(() => { if (!D.t) diagSend(); }, 120000);
    } finally { D.busy = false; }
  }
  window.addEventListener('error', e => diagSoon('JS-hiba: ' + (e.message || '') + ' ' + (e.filename || '').split(/[\\/]/).pop() + ':' + (e.lineno || '')));
  window.addEventListener('unhandledrejection', e => diagSoon('JS-hiba: ' + String(e.reason && e.reason.message || e.reason)));
  setTimeout(() => diagSoon('indítás'), 10000); /* az indulás utáni hibákkal együtt, egy küldésben (kb. 30 mp múlva) */
  (async () => { S.cfg = await call(B.config); { const sv = lsGet('cb_lvsaved', null); if (sv && !WEB()) { S.lvAltOn = true; S.lvSaved = sv; setTimeout(() => lvAltOff().catch(() => {}), 8000); } } /* összeomlás után a fotó-beállítás visszaállítása */ screenApply().catch(() => {}); await ensureEvent(); await loadTemplate(); modeInfo(); if (isStation()) show('start'); setTimeout(warnings, 3000); if (B.uiInfo) B.uiInfo().then(r => { if (r && r.ok && r.v) S.uiVer = r.v.v; }); { const rs = lsGet('cb_resume', null); lsSet('cb_resume', null); B.fullscreen(rs && Date.now() - rs.at < 15 * 60000 ? !!rs.fs : !!U().startFull).then(() => setTimeout(fsSync, 400)).catch(() => {}); if (rs) B.log('újraindulás frissítés után – folytatás' + (rs.fs ? ' teljes képernyőn' : '')); } /* 2026-11-27: alapból ablakban indul (a felhasználó kérése); teljes képernyő: Kezelő → Gép */ evShow(); await initCam(); })().catch(e => err(e.message));
})();
