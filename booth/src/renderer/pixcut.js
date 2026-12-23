/* Crazy Booth – Liene PixCut S1 matricanyomtató + vágó USB-n (WebUSB), CSAK Macen tölti be az app.js.
 * A protokoll a nyílt forrású PixCut CLI (github.com/arthaxllc/PixCut-App, MIT licenc) leírása és kódja alapján:
 *  – vezérlés: 2. interfész, 6-os végpont – „cmd json\n” + tömör JSON, válasz JSON (id szerint)
 *  – adat: 3. interfész, 4-es végpont – „cmd data EXTLEN=<n>\n” + 4 bájt job-id (LE) + legfeljebb 4071 bájt, minden darab után „OK”
 *  – feladat: combo-job (print-job JPG 4×7" + cut-job PLT), előbb a PLT, utána a JPG, majd állapotfigyelés */
(function () {
  'use strict';
  const VID = 0x302c, IF_C = 2, EP_C = 6, IF_D = 3, EP_D = 4;
  const EXTLEN = 4075, CHUNK_DELAY = 250, ACK_MS = 10000, JSON_MS = 10000;
  const MAX_JPG = 1024 * 1024, TARGET_JPG = 500000;
  const DPI = 300, LW = 1200, LH = 2100, PW = 1216, PH = 2128, PADX = 8, PADY = 14; /* 4×7" logikai raszter → a nyomtató valódi rasztere */
  const UPI = 1016, KP = 42;
  const enc = new TextEncoder(), dec = new TextDecoder();
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const cat = (a, b) => { const o = new Uint8Array(a.length + b.length); o.set(a, 0); o.set(b, a.length); return o; };

  /* ---------- keretezés (bájtra egyezik a CLI framing.py-jával) */
  function frameJson(obj) { return cat(enc.encode('cmd json\n'), enc.encode(JSON.stringify(obj))); }
  function frameData(payload, jobId) {
    const out = [], max = EXTLEN - 4, hdr = new Uint8Array(4); new DataView(hdr.buffer).setUint32(0, jobId >>> 0, true);
    for (let off = 0; off < payload.length; off += max) {
      const body = payload.subarray(off, off + max);
      out.push(cat(cat(enc.encode('cmd data EXTLEN=' + (body.length + 4) + '\n'), hdr), body));
    }
    return out;
  }
  /* kiegyensúlyozott { } keresése a fogadott bájtokban (a válaszokban lehet \0 és \r) */
  function parseJson(buf) {
    const i = buf.indexOf(0x7b); if (i < 0) return null;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < buf.length; j++) {
      const c = buf[j];
      if (inStr) { if (esc) esc = false; else if (c === 0x5c) esc = true; else if (c === 0x22) inStr = false; continue; }
      if (c === 0x22) { inStr = true; continue; }
      if (c === 0x7b) depth++;
      else if (c === 0x7d && --depth === 0) {
        const raw = dec.decode(buf.subarray(i, j + 1));
        for (const t of [raw, raw.replace(/\0/g, ''), raw.replace(/[\0\r]/g, '')]) { try { return { obj: JSON.parse(t), end: j + 1 }; } catch (e) { /* következő */ } }
        try { return { obj: JSON.parse(raw.replace(/[^\t\n\r\x20-\x7e]/g, '')), end: j + 1 }; } catch (e) { return { obj: null, end: j + 1 }; }
      }
    }
    return null;
  }

  /* ---------- USB: a fogadó csatornákat folyamatosan olvassuk (a WebUSB-olvasásnak nincs időkorlátja – így nem vész el válasz) */
  let dev = null, rx = {}, pumps = {}, lock = Promise.resolve(), reqId = Date.now() & 0xffff;
  async function pump(ep) {
    while (dev && dev.opened && pumps[ep]) {
      try { const r = await dev.transferIn(ep, 4096); if (r.data && r.data.byteLength) rx[ep] = cat(rx[ep], new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)); if (r.status === 'stall') await dev.clearHalt('in', ep).catch(() => {}); }
      catch (e) { if (!dev || !dev.opened) break; await sleep(50); }
    }
  }
  async function find() {
    if (!navigator.usb) throw new Error('Ezen a gépen nincs USB-elérés (WebUSB) – frissítsd a programot.');
    let d = (await navigator.usb.getDevices()).find(x => x.vendorId === VID);
    if (!d) { try { d = await navigator.usb.requestDevice({ filters: [{ vendorId: VID }] }); } catch (e) { d = null; } }
    if (!d) throw new Error('A PixCut nincs csatlakoztatva – dugd be az USB-kábelt, és kapcsold be.');
    return d;
  }
  async function open() {
    if (dev && dev.opened) return;
    dev = await find();
    await dev.open();
    if (!dev.configuration) await dev.selectConfiguration(1);
    await dev.claimInterface(IF_C); await dev.claimInterface(IF_D);
    for (const ep of [EP_C, EP_D]) { await dev.clearHalt('out', ep).catch(() => {}); await dev.clearHalt('in', ep).catch(() => {}); rx[ep] = new Uint8Array(0); pumps[ep] = true; pump(ep); }
  }
  async function close() {
    pumps = {}; const d = dev; dev = null; if (!d) return;
    try { await d.releaseInterface(IF_C); } catch (e) { /* */ } try { await d.releaseInterface(IF_D); } catch (e) { /* */ }
    try { await d.close(); } catch (e) { /* */ }
  }
  const locked = fn => { const p = lock.then(fn, fn); lock = p.catch(() => {}); return p; };
  function sendJson(obj) {
    return locked(async () => {
      if (obj.id == null) obj = Object.assign({}, obj, { id: ++reqId });
      await dev.transferOut(EP_C, frameJson(obj));
      const t0 = Date.now();
      while (Date.now() - t0 < JSON_MS) {
        for (;;) {
          const p = parseJson(rx[EP_C]); if (!p) break;
          rx[EP_C] = rx[EP_C].slice(p.end);
          if (!p.obj) continue;
          if (p.obj.method === 'event.rpt_err') return p.obj;
          if (p.obj.id === obj.id) return p.obj;
        }
        await sleep(20);
      }
      throw new Error('A PixCut nem válaszol.');
    });
  }
  async function sendData(payload, jobId, onP) {
    const L = frameData(payload, jobId);
    for (let i = 0; i < L.length; i++) {
      await locked(async () => {
        await dev.transferOut(EP_D, L[i]);
        const t0 = Date.now();
        for (;;) {
          for (;;) { const p = parseJson(rx[EP_D]); if (!p) break; rx[EP_D] = rx[EP_D].slice(p.end); if (p.obj && p.obj.method === 'event.rpt_err') throw new Error('A PixCut hibát jelzett adatküldés közben – kapcsold ki és be.'); }
          const t = dec.decode(rx[EP_D]);
          if (t.indexOf('ER') >= 0) { rx[EP_D] = new Uint8Array(0); throw new Error('A PixCut elutasította az adatot – kapcsold ki és be, majd próbáld újra.'); }
          if (t.indexOf('OK') >= 0) { rx[EP_D] = new Uint8Array(0); break; }
          if (Date.now() - t0 > ACK_MS) throw new Error('A PixCut nem nyugtázta az adatot – kapcsold ki és be.');
          await sleep(15);
        }
      });
      if (onP) onP((i + 1) / L.length);
      await sleep(CHUNK_DELAY);
    }
  }

  /* ---------- állapotok, hibakódok (a gyakoriak magyarul) */
  const ERR = {
    5001: 'Elfogyott a papír – tegyél be új ívet.', 5306: 'Nincs papírkazetta – tedd be.', 5401: 'Kifogyott a papírkazetta – töltsd újra.', 5402: 'Nem húzta be a papírt – tedd be újra.',
    5414: 'Rossz papír van betéve – matricaív (4×7") kell.', 5417: 'Vedd ki a kész ívet.', 5418: 'Vedd ki a kész ívet.', 5506: 'Nyitva a nyomtató fedele – csukd le.',
    8101: 'Kifogyott a festékszalag – cseréld.', 8102: 'Nincs festékszalag – tedd be.', 8104: 'Rossz festékszalag.', 8301: 'A vágóvonal kilóg a vágható területről.',
    8302: 'A nyomtató nem fogadta el a vágóvonalat.', 8006: 'A nyomtató még az előző feladattal foglalkozik – várj pár másodpercet.', 8011: 'A nyomtató hibaállapotban van – kapcsold ki és be.'
  };
  const RECOV = new Set([5001, 5306, 5401, 5402, 5417, 5418, 5419, 5420, 5506, 8101, 8102, 8104, 8106]);
  const codes = a => { const s = new Set(); (Array.isArray(a) ? a : [a]).forEach(x => { String(x == null ? '' : x).split(/[;,\s]+/).forEach(t => { const m = /(\d{4})$/.exec(t.trim()); if (m) s.add(Number(m[1])); }); }); return s; };
  const why = s => [...s].map(c => ERR[c] || 'Nyomtatóhiba (' + c + ').').join(' ');
  const first = r => Array.isArray(r) && r.length ? r[0] : r;
  function jobIds(v) {
    const o = []; const add = x => { if (x == null || typeof x === 'boolean') return; if (typeof x === 'number') { if (x > 0) o.push(Math.trunc(x)); return; }
      if (typeof x === 'string') { x.split(';').forEach(p => { p = p.trim(); if (/^\d+$/.test(p) && +p > 0) o.push(+p); }); return; }
      if (Array.isArray(x)) { x.forEach(add); return; } if (typeof x === 'object') ['job-id-list', 'job_id_list', 'job-id', 'job_id', 'result'].forEach(k => { if (k in x) add(x[k]); }); };
    add(v); return [...new Set(o)];
  }
  function errCode(v) { if (v && typeof v === 'object' && !Array.isArray(v)) { if ('error-code' in v) return parseInt(v['error-code'], 10); for (const k of ['result', 'info']) if (k in v) { const c = errCode(v[k]); if (c != null) return c; } } else if (Array.isArray(v)) for (const x of v) { const c = errCode(x); if (c != null) return c; } return null; }
  const props = async () => { const r = await sendJson({ method: 'get-prop', params: ['printer-state', 'printer-sub-state', 'printer-state-alerts'] }); const p = r && r.result; return { st: Array.isArray(p) && p.length ? String(p[0]).trim() : null, sub: Array.isArray(p) ? parseInt(p[1], 10) || 0 : 0, al: Array.isArray(p) ? p[2] : null }; };

  /* ---------- matricaív: 4×7" (1200×2100 px, 300 dpi), rács a matricarács beállítása szerint, lekerekített vágóvonal, kifutóval */
  const mm = v => v / 25.4 * DPI;
  function layout(n, bleedMm, ar) {
    const m = mm(4), gap = mm(4), dim = G => [(LW - 2 * m - (G[0] - 1) * gap) / G[0], (LH - 2 * m - (G[1] - 1) * gap) / G[1]];
    /* a rács a fotó arányához igazodik (fekvő fotó → fekvő cellák), hogy a matricán minél kevesebb vágódjon le */
    let G = [2, Math.max(1, Math.round((Number(n) || 4) / 2))];
    if (ar > 0) { let best = 1e9; for (let c = 1; c <= 4; c++) { const r = Math.ceil((Number(n) || 4) / c); if (r > 6) continue; const d = dim([c, r]), e = Math.abs(Math.log(d[0] / d[1] / ar)); if (e < best - 1e-9) { best = e; G = [c, r]; } } }
    const cw = dim(G)[0], ch = dim(G)[1];
    const cells = []; for (let r = 0; r < G[1]; r++) for (let q = 0; q < G[0]; q++) cells.push({ x: m + q * (cw + gap), y: m + r * (ch + gap), w: cw, h: ch });
    return { cells, bleed: Math.min(mm(Math.max(0, Number(bleedMm) || 0)), gap / 2 - 1), r: mm(3) };
  }
  function cover(g, img, x, y, w, h) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.max(w / iw, h / ih);
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.drawImage(img, x + (w - iw * k) / 2, y + (h - ih * k) / 2, iw * k, ih * k); g.restore();
  }
  /* lekerekített téglalap pontjai (px), az óramutató szerint, zárva */
  function rrect(c, r) {
    const pts = [], seg = 6, arc = (cx, cy, a0) => { for (let i = 0; i <= seg; i++) { const a = a0 + (Math.PI / 2) * i / seg; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } };
    arc(c.x + c.w - r, c.y + r, -Math.PI / 2); arc(c.x + c.w - r, c.y + c.h - r, 0); arc(c.x + r, c.y + c.h - r, Math.PI / 2); arc(c.x + r, c.y + r, Math.PI);
    pts.push(pts[0]); return pts;
  }
  /* px (300 dpi, logikai ív) → PLT (1016 egység/hüvelyk, –90° forgatva, mint a CLI svg_to_plt.py-ja: X = 7" − y, Y = x) */
  function toPlt(polys, kp) {
    const u = v => v / DPI * UPI, parts = ['IN', 'VER0.1.0', 'KP' + (kp || KP)];
    for (const pts of polys) {
      const P = pts.map(([x, y]) => [Math.round(7 * UPI - u(y)), Math.round(u(x))]);
      parts.push('U' + P[0][0] + ',' + P[0][1]); for (const p of P) parts.push('D' + p[0] + ',' + p[1]);
    }
    parts.push(' U6476,0 @ ');
    return parts.join(' ');
  }
  async function jpgOf(cv) {
    for (const q of [0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.6, 0.5]) {
      const b = await new Promise(r => cv.toBlob(r, 'image/jpeg', q)); const a = new Uint8Array(await b.arrayBuffer());
      if (a.length <= TARGET_JPG || (q <= 0.5 && a.length <= MAX_JPG)) return a;
    }
    throw new Error('A matricaív képe túl nagy a PixCutnak.');
  }
  async function sheet(imgs, n, bleedMm) {
    const i0 = imgs[0] || {}, ar = (i0.naturalWidth || i0.width || 0) / ((i0.naturalHeight || i0.height) || 1);
    const L = layout(n, bleedMm, ar), c = document.createElement('canvas'); c.width = PW; c.height = PH;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH); g.translate(PADX, PADY);
    L.cells.forEach((cl, i) => cover(g, imgs[i % imgs.length], cl.x - L.bleed, cl.y - L.bleed, cl.w + 2 * L.bleed, cl.h + 2 * L.bleed));
    return { jpg: await jpgOf(c), plt: enc.encode(toPlt(L.cells.map(cl => rrect(cl, L.r)))), canvas: c };
  }

  /* ---------- nyomtatás + vágás egy feladatként; onS(szöveg) a kezelő képernyőjére */
  async function print(imgs, n, bleedMm, onS) {
    const { jpg, plt } = await sheet(imgs, n, bleedMm);
    return job(jpg, plt, onS);
  }
  /* AI matricaív: kész ív (1200×2100-as logikai vászon) + vágóvonalak px-ben (ugyanazon a vásznon) */
  async function printSheet(cv, polys, onS) {
    if (cv.width !== LW || cv.height !== LH) throw new Error('A matricaív mérete nem 4×7" (1200×2100 px).');
    const c = document.createElement('canvas'); c.width = PW; c.height = PH; const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH); g.drawImage(cv, PADX, PADY);
    return job(await jpgOf(c), enc.encode(toPlt(polys)), onS);
  }
  async function job(jpg, plt, onS) {
    const say = t => { try { if (onS) onS(t); } catch (e) { /* */ } };
    say('PixCut: kapcsolódás…');
    await open();
    try {
      for (const q of [{ id: 101, method: 'get-prop', params: ['firmware-revision', 'hardware-revision', 'model', 'sku'] }, { id: 102, method: 'get-prop', params: ['serial-number', 'mac-address', 'bt-phone-mac', 'sn-pcba', 'media-size', 'auto-off-interval'] }]) { try { await sendJson(q); } catch (e) { /* tájékoztató */ } }
      const p0 = await props();
      if (p0.st !== '20') {
        const s = codes(p0.al);
        throw new Error(p0.st === '40' ? 'A PixCut még dolgozik – várd meg, vagy kapcsold ki és be.' : p0.st === '60' ? (why(s) || 'A PixCut hibaállapotban van.') : p0.st === '30' ? 'A PixCut alszik – ébreszd fel.' : 'A PixCut nem áll készen (' + (p0.st || 'nincs válasz') + ').');
      }
      const name = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''), H = '26b8714aea78792854637621ad5cf1c4ed31ad1f';
      const r = await sendJson({ method: 'combo-job', params: [
        { method: 'print-job', params: { uuid: 'f45d69a1da22727c26aa863ea657de8b32a501f2', 'job-url': '', 'print-quality': 4, copies: 1, 'document-name': name + '.jpg', 'file-size': jpg.length, 'document-format': 9, 'hash-method': 1, 'hash-value': H, 'media-size': 5013, 'media-type': 2030, 'user-account': '12345678', 'job-type': 600, channel: 14864, timeout: 180 } },
        { method: 'cut-job', params: { 'file-size': plt.length, 'document-format': 18, 'document-name': name + '.plt', 'job-url': '', 'hash-method': 1, 'hash-value': H, timeout: 100 } }] });
      const ids = jobIds(r && r.result), ec = errCode(r && r.result);
      if (!ids.length) throw new Error(ec != null ? (ERR[ec] || 'A PixCut elutasította a feladatot (' + ec + ').') : 'A PixCut nem adott feladatszámot.');
      const job = ids[0];
      say('PixCut: adatküldés…');
      await sendData(plt, job); await sendData(jpg, job, f => say('PixCut: adatküldés… ' + Math.round(f * 100) + '%'));
      say('PixCut: nyomtatás…');
      let busy = false, cut = false, done = false, idle = 0, unconf = 0; const t0 = Date.now();
      for (;;) {
        await sleep(2000);
        const p = await props(), s = codes(p.al);
        if (p.st === '60') { if (s.size && [...s].every(c => RECOV.has(c))) { say('PixCut: ' + why(s)); continue; } throw new Error(why(s) || 'A PixCut hibát jelzett (' + p.sub + ').'); }
        if (p.st === '40') { busy = true; idle = 0; unconf = 0; } else if (p.st === '20') { if (done) idle++; else if (busy) unconf++; }
        if (p.sub >= 3028 && p.sub <= 3031) cut = true;
        const ir = await sendJson({ method: 'get-job-info', params: { 'job-id': job } }); let info = first(ir && ir.result); if (info && typeof info.info === 'object') info = info.info;
        if (info && typeof info === 'object') {
          const js = parseInt(info['job-state'], 10) || 0, jss = parseInt(info['job-sub-state'], 10) || 0, ct = parseInt(info['cut-contours'], 10) || 0, cp = parseInt(info['cutting-progress'], 10) || 0, ts = info['transfer-status'] == null ? -1 : parseInt(info['transfer-status'], 10);
          if ((jss >= 3028 && jss <= 3031) || ct > 0) { cut = true; if (ct) say('PixCut: vágás… ' + Math.round(cp / ct * 100) + '%'); }
          if (js === 8 || (js === 7 && jss === 7000)) throw new Error('A PixCut-feladat megszakadt.');
          if (ts === 3 && js !== 1) throw new Error('Az adatátvitel nem sikerült – kapcsold ki és be a PixCutot, majd próbáld újra.');
          if (js === 7) throw new Error(why(s) || 'A PixCut-feladat hibával állt le.');
          if (js === 9) { done = true; if (p.st === '20') idle = Math.max(1, idle); }
        }
        if (done && idle >= 3 && cut) break;
        if (p.st === '20' && busy && !done && unconf >= 3) throw new Error('A PixCut befejezte, de nem jelezte vissza a kész ívet – nézd meg a nyomtatót.');
        if (Date.now() - t0 > 6 * 60000) throw new Error('A PixCut 6 perce dolgozik – nézd meg a nyomtatót.');
      }
      say('Kész! Vedd ki a matricákat.');
    } finally { await close(); }
  }

  /* 12-23: kapcsolat-ellenőrzés a Kezelőből (nyomtatás nélkül): modell, állapot, és ha valami más program fogja a nyomtatót, az ok */
  async function check() {
    try { await open(); } catch (e) {
      await close();
      if (/claim|access|busy|in use|denied|unable/i.test(e.message || '')) throw new Error('A PixCut-et egy másik program használja – zárd be a Liene saját alkalmazását (Liene Photo / PixCut), majd próbáld újra.');
      throw e;
    }
    try {
      let model = ''; try { const r = await sendJson({ id: 103, method: 'get-prop', params: ['model', 'firmware-revision'] }); const v = r && r.result; model = Array.isArray(v) ? v.filter(Boolean).join(' · ') : String(v || ''); } catch (e) { /* tájékoztató */ }
      let media = ''; try { const r = await sendJson({ id: 104, method: 'get-prop', params: ['media-size'] }); const v = r && r.result; const m = parseInt(JSON.stringify(v).replace(/\D+/g, ' ').trim().split(' ').find(x => /^5\d{3}$/.test(x)) || '', 10); media = m === 5013 || m === 5009 ? 'papír: 4×7" matrica' : m === 5012 ? 'papír: 4×6" fotó – erre nem tud vágni' : m ? 'papír: ismeretlen (' + m + ')' : ''; } catch (e) { /* tájékoztató */ }
      const p = await props(), c = codes(p.al);
      const ok = p.st === '20';
      return { ok, model: [model, media].filter(Boolean).join(' · '), msg: ok ? 'Kész a nyomtatásra' : p.st === '40' ? 'Épp dolgozik' : p.st === '30' ? 'Alszik – ébreszd fel' : p.st === '60' ? (why(c) || 'Hibaállapotban van') : 'Állapot: ' + (p.st || 'ismeretlen') };
    } finally { await close(); }
  }
  window.PixCut = { print, printSheet, sheet, check, LW, LH, _t: { frameJson, frameData, parseJson, toPlt, layout, rrect, jobIds, codes } };
})();
