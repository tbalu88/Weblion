/* Panel- és galéria-kapcsolat: a nap rendezvényei, a deal sablonja, a képek háttérfeltöltése (sorban, net nélkül is), QR, helyi galéria. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const QR = require('qrcode');

const PANEL = 'https://eventcrazy.hu/wp-json/crazy/v1/booth';
const GALLERY = 'https://tartalek.eventcrazy.hu';
const PUBLIC = 'https://galeria.eventcrazy.hu';

function make(o) {
  /* o: { dataDir, picDir, key: () => string, log } */
  const qdir = path.join(o.dataDir, 'queue'); const tdir = path.join(o.dataDir, 'templates');
  fs.mkdirSync(qdir, { recursive: true }); fs.mkdirSync(tdir, { recursive: true });
  const tok = n => crypto.randomBytes(16).toString('base64').replace(/[^a-z0-9]/gi, '').toLowerCase().slice(0, n);
  const hdr = () => ({ 'X-Booth-Key': o.key() || '' });
  /* 0.19.16: a sor elemei atomikusan íródnak (ideiglenes fájl + átnevezés), és a sérült / üres elemet (pl. áramszünet vagy
     kényszerített kilépés után) félretesszük (.hibas), hogy ne akassza meg a mögötte várakozókat */
  const putJ = (f, obj) => { const t = f + '.' + process.pid + '.tmp'; fs.writeFileSync(t, JSON.stringify(obj)); fs.renameSync(t, f); };
  const getJ = (dir, f) => { try { const raw = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, ''); return JSON.parse(raw); } catch (e) { try { fs.renameSync(path.join(dir, f), path.join(dir, f + '.hibas')); } catch (x) { /* */ } o.log('sérült sorelem félretéve: ' + f + ' (' + e.message + ')'); return null; } };
  async function api(p) {
    if (!o.key()) throw new Error('Nincs megadva gépkulcs (Beállítások → Gépkulcs).');
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
    try {
      const r = await fetch(PANEL + p, { headers: hdr(), signal: ctl.signal });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401 || r.status === 403) throw new Error('A panel nem fogadja el a gépkulcsot (letiltva vagy hibás).');
      if (!r.ok || j.ok === false) throw new Error(j.message || ('Panel-hiba (' + r.status + ')'));
      return j;
    } catch (e) { if (e.name === 'AbortError') throw new Error('A panel nem válaszol (nincs internet?)'); throw e; } finally { clearTimeout(t); }
  }
  let busy = false, last = { ok: 0, err: '' };
  async function pump() {
    if (busy || !o.key()) return; busy = true;
    try {
      for (const f of fs.readdirSync(qdir).filter(x => x.endsWith('.json')).sort()) {
        const j = getJ(qdir, f); if (!j) continue;
        if (!j.file || !fs.existsSync(j.file)) { fs.unlinkSync(path.join(qdir, f)); continue; }
        const fd = new FormData();
        ['ev', 'photo', 'date'].forEach(k => fd.append(k, String(j[k] || '')));
        fd.append('deal', String(j.deal || 0));
        const ext = path.extname(j.file).slice(1).toLowerCase(), mime = ext === 'mp4' ? 'video/mp4' : ext === 'webm' ? 'video/webm' : 'image/jpeg';
        fd.append('file', new Blob([fs.readFileSync(j.file)], { type: mime }), j.photo + '.' + (ext || 'jpg'));
        if (j.poster && fs.existsSync(j.poster)) fd.append('poster', new Blob([fs.readFileSync(j.poster)], { type: 'image/jpeg' }), j.photo + '.jpg');
        if (j.kind) fd.append('kind', j.kind);
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 60000);
        let r;
        try { r = await fetch(GALLERY + '/wp-json/crazy-galeria/v1/upload', { method: 'POST', headers: hdr(), body: fd, signal: ctl.signal }); }
        catch (e) { last.err = 'nincs kapcsolat'; break; } finally { clearTimeout(t); }
        const b = await r.json().catch(() => ({}));
        if (r.ok && b.ok) { fs.unlinkSync(path.join(qdir, f)); last.ok++; last.err = ''; o.log('feltöltve: ' + j.ev + '/' + j.photo); }
        else if (r.status === 401) { last.err = 'gépkulcs elutasítva'; break; }
        else if (r.status >= 400 && r.status < 500) { o.log('feltöltés elutasítva (' + r.status + '): ' + (b.message || '')); fs.renameSync(path.join(qdir, f), path.join(qdir, f + '.hibas')); }
        else { last.err = 'szerverhiba ' + r.status; break; }
      }
    } catch (e) { last.err = String(e.message || e); o.log('sor hiba: ' + last.err); } finally { busy = false; }
  }
  setInterval(pump, 15000);

  /* v0.7: vendégadatok (név, e-mail, kérdőív) a panelbe – sorban, net nélkül is; a panel küldi a fotó-levelet */
  const gdir = path.join(o.dataDir, 'guests'); fs.mkdirSync(gdir, { recursive: true });
  let gbusy = false, glast = '';
  async function pumpGuests() {
    if (gbusy || !o.key()) return; gbusy = true;
    try {
      for (const f of fs.readdirSync(gdir).filter(x => x.endsWith('.json')).sort()) {
        const jb = getJ(gdir, f); if (!jb) continue; const body = JSON.stringify(jb);
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 45000);
        let r;
        try { r = await fetch(PANEL + '/guest', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr()), body, signal: ctl.signal }); }
        catch (e) { glast = 'nincs kapcsolat'; break; } finally { clearTimeout(t); }
        const b = await r.json().catch(() => ({}));
        if (r.ok && b.ok) { fs.unlinkSync(path.join(gdir, f)); glast = ''; o.log('vendégadat elküldve' + (b.mail ? ' (levél: ' + b.mail + ')' : '')); }
        else if (r.status === 401 || r.status === 403) { glast = 'gépkulcs elutasítva'; break; }
        else if (r.status >= 400 && r.status < 500) { o.log('vendégadat elutasítva (' + r.status + '): ' + (b.message || '')); fs.renameSync(path.join(gdir, f), path.join(gdir, f + '.hibas')); }
        else { glast = 'szerverhiba ' + r.status; break; }
      }
    } catch (e) { glast = String(e.message || e); } finally { gbusy = false; }
  }
  setInterval(pumpGuests, 20000);

  /* v0.11: törlés az online galériából – sorban, net nélkül is (a gép csak a saját maga által feltöltött képeket törölheti) */
  const ddir = path.join(o.dataDir, 'deletes'); fs.mkdirSync(ddir, { recursive: true });
  let dbusy = false, dlast = '';
  async function pumpDel() {
    if (dbusy || !o.key()) return { left: fs.readdirSync(ddir).filter(x => x.endsWith('.json')).length, denied: [] };
    dbusy = true; const denied = [];
    try {
      for (const f of fs.readdirSync(ddir).filter(x => x.endsWith('.json')).sort()) {
        const j = getJ(ddir, f); if (!j) continue;
        const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
        let r;
        try { r = await fetch(GALLERY + '/wp-json/crazy-galeria/v1/delete', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, hdr()), body: new URLSearchParams({ ev: j.ev, photos: j.photos.join(',') }).toString(), signal: ctl.signal }); }
        catch (e) { dlast = 'nincs kapcsolat'; break; } finally { clearTimeout(t); }
        const b = await r.json().catch(() => ({}));
        if (r.ok && b.ok) { fs.unlinkSync(path.join(ddir, f)); dlast = ''; (b.denied || []).forEach(x => denied.push(x)); o.log('online galériából törölve: ' + j.ev + ' – ' + (b.deleted || []).length + ' kép' + ((b.denied || []).length ? ', ' + b.denied.length + ' nem ennek a gépnek a képe' : '')); }
        else if (r.status === 401) { dlast = 'gépkulcs elutasítva'; break; }
        else if (r.status >= 400 && r.status < 500) { o.log('online törlés elutasítva (' + r.status + '): ' + (b.message || '')); fs.renameSync(path.join(ddir, f), path.join(ddir, f + '.hibas')); }
        else { dlast = 'szerverhiba ' + r.status; break; }
      }
    } catch (e) { dlast = String(e.message || e); } finally { dbusy = false; }
    return { left: fs.readdirSync(ddir).filter(x => x.endsWith('.json')).length, denied };
  }
  setInterval(pumpDel, 30000);

  /* v0.6: nyomtatási sor a galérián (nyomtatóállomás) – csak a /print végpontok */
  async function printq(method, p, body) {
    if (!o.key()) throw new Error('Nincs megadva gépkulcs.');
    if (!/^\/print(\/(next|status|\d+))?(\?[a-z0-9=&]*)?$/.test(p)) throw new Error('tiltott kérés');
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
    try {
      const r = await fetch(GALLERY + '/wp-json/crazy-galeria/v1' + p, { method, headers: Object.assign({ 'Content-Type': 'application/json' }, hdr()), body: body ? JSON.stringify(body) : undefined, signal: ctl.signal });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) throw new Error('A galéria nem fogadja el a gépkulcsot.');
      if (!r.ok || j.ok === false) throw new Error(j.message || ('Galéria-hiba (' + r.status + ')'));
      return j;
    } catch (e) { if (e.name === 'AbortError') throw new Error('A galéria nem válaszol (nincs internet?)'); throw e; } finally { clearTimeout(t); }
  }

  return {
    newTok: tok,
    printq,
    /* v0.8: állapotjelentés a panelnek (percenként); a válaszban a deal panelből mentett beállításai */
    async beat(d) {
      if (!o.key()) return null;
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
      try {
        const r = await fetch(PANEL + '/beat', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr()), body: JSON.stringify(d || {}), signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || j.ok === false) throw new Error(j.message || ('Panel-hiba (' + r.status + ')'));
        return j;
      } catch (e) { if (e.name === 'AbortError') throw new Error('A panel nem válaszol'); throw e; } finally { clearTimeout(t); }
    },
    /* 0.20.0: képernyőkép a panelnek (a panel kérte – az állapotjelentés válaszában) */
    async shot(dataUrl) {
      if (!o.key()) return null;
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
      try {
        const r = await fetch(PANEL + '/shot', { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr()), body: JSON.stringify({ img: dataUrl }), signal: ctl.signal });
        const j = await r.json().catch(() => ({})); if (!r.ok || j.ok === false) throw new Error(j.message || ('Panel-hiba (' + r.status + ')'));
        return true;
      } catch (e) { if (e.name === 'AbortError') throw new Error('A panel nem válaszol'); throw e; } finally { clearTimeout(t); }
    },
    /* v0.10: AI-kép a galérián át (a szerver hívja a modellt, menti a galériába és visszaküldi). A hibakód a szövegben: […] */
    /* 0.17.1: a rendezvény AI-kerete (felhasznált / keret) és a közös kredit (kb. hány képre elég) */
    async aiStatus(ev) {
      if (!o.key()) throw new Error('Nincs gépkulcs.');
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
      try {
        const r = await fetch(GALLERY + '/wp-json/crazy-galeria/v1/ai-status?ev=' + encodeURIComponent(String(ev || '')), { headers: hdr(), signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error(j.message || ('AI-állapot (' + r.status + ')'));
        return j;
      } catch (e) { if (e.name === 'AbortError') throw new Error('nem érhető el (nincs internet?)'); throw e; } finally { clearTimeout(t); }
    },
    async ai(d) {
      if (!o.key()) throw new Error('Nincs gépkulcs. [key]');
      const m = /^data:([^;]+);base64,(.*)$/s.exec(String(d.jpeg || '')); if (!m) throw new Error('Hibás kép. [bad]');
      const fd = new FormData();
      ['ev', 'deal', 'date', 'src', 'photo', 'prompt'].forEach(k => fd.append(k, String(d[k] == null ? '' : d[k])));
      fd.append('file', new Blob([Buffer.from(m[2], 'base64')], { type: m[1] }), 'foto.jpg');
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 120000);
      try {
        const r = await fetch(GALLERY + '/wp-json/crazy-galeria/v1/ai', { method: 'POST', headers: hdr(), body: fd, signal: ctl.signal });
        const j = await r.json().catch(() => ({}));
        if (!r.ok || !j.ok) throw new Error((j.message || ('AI-hiba (' + r.status + ')')) + ' [' + (j.code || r.status) + ']');
        o.log('AI-kép kész: ' + j.photo + ' (' + j.sec + ' mp, ' + j.cost + ' $)');
        return j;
      } catch (e) { if (e.name === 'AbortError') throw new Error('Az AI nem válaszolt időben. [timeout]'); throw e; } finally { clearTimeout(t); }
    },
    guest(d) { putJ(path.join(gdir, Date.now() + '-' + tok(6) + '.json'), d); setTimeout(pumpGuests, 200); return true; },
    /* 2026-11-22: a QR-kódokba a galéria nyilvános címe kerül (a feltöltés és a REST továbbra is a GALLERY címre megy) */
    photoUrl: (ev, ph) => PUBLIC + '/galeria/' + ev + '/' + ph,
    eventUrl: ev => PUBLIC + '/galeria/' + ev + '/',
    async events(date) { return (await api('/events?date=' + encodeURIComponent(date || ''))).events || []; },
    /* sablon: letöltés és helyi tárolás (rendezvény közben net nélkül is megvan) */
    async template(deal) {
      const f = path.join(tdir, deal + '.png');
      try {
        const j = await api('/template?deal=' + encodeURIComponent(deal));
        /* 0.20.6: csonka / hibás válasz (gyenge net) ≠ „nincs sablon” – ilyenkor a helyi másolat marad (eddig törlődött) */
        if (!j || j.ok !== true || !('template' in j)) throw new Error('A panel válasza hiányos (gyenge net?)');
        if (j.template && j.template.png) { fs.writeFileSync(f, Buffer.from(j.template.png.split(',')[1], 'base64')); return { png: j.template.png, name: j.template.name, cached: false }; }
        if (fs.existsSync(f)) fs.unlinkSync(f);
        return null;
      } catch (e) {
        if (fs.existsSync(f)) return { png: 'data:image/png;base64,' + fs.readFileSync(f).toString('base64'), cached: true };
        throw e;
      }
    },
    /* a kész kép mentése a rendezvény mappájába + sorba állítás feltöltésre */
    /* v0.5: kép (JPG) vagy videó (MP4/WebM, borítóképpel); meta: { poster (JPG data URL), kind: photo|video|guestbook } */
    async keep(ev, deal, date, photo, dataUrl, meta) {
      meta = meta || {};
      const dir = path.join(o.picDir(), 'galeria-' + ev); fs.mkdirSync(dir, { recursive: true });
      const mime = (/^data:([^;]+);/.exec(String(dataUrl)) || [])[1] || 'image/jpeg';
      const ext = /mp4/.test(mime) ? 'mp4' : /webm/.test(mime) ? 'webm' : 'jpg';
      const file = path.join(dir, photo + '.' + ext);
      fs.writeFileSync(file, Buffer.from(String(dataUrl).split(',')[1], 'base64'));
      let poster = '';
      if (meta.poster) { poster = path.join(dir, photo + '_p.jpg'); fs.writeFileSync(poster, Buffer.from(String(meta.poster).split(',')[1], 'base64')); }
      putJ(path.join(qdir, Date.now() + '-' + photo + '.json'), { ev, deal, date, photo, file, poster, kind: meta.kind || (ext === 'jpg' ? 'photo' : 'video') });
      setTimeout(pump, 200);
      return file;
    },
    /* helyi galéria: a rendezvény képei (újabb elöl) */
    list(ev) {
      const dir = path.join(o.picDir(), 'galeria-' + ev);
      if (!fs.existsSync(dir)) return [];
      return fs.readdirSync(dir).filter(x => /\.(jpg|mp4|webm)$/.test(x) && !/_p\.jpg$/.test(x)).map(x => { const ph = x.replace(/\.[a-z0-9]+$/, ''), vid = !/\.jpg$/.test(x), po = path.join(dir, ph + '_p.jpg'); return { photo: ph, file: path.join(dir, x), video: vid, poster: vid && fs.existsSync(po) ? po : '', t: fs.statSync(path.join(dir, x)).mtimeMs }; }).sort((a, b) => b.t - a.t);
    },
    readImage: f => 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64'),
    /* v0.3.1: a QR mátrixa (a felület rajzolja ki vászonra – nincs képbetöltés) */
    qr: url => { const q = QR.create(url, { errorCorrectionLevel: 'M' }); const m = q.modules; let s = '', k = 0; for (let i = 0; i < m.size * m.size; i++) { const on = m.data[i] ? 1 : 0; k += on; s += on ? '1' : '0'; } o.log('QR: ' + m.size + '×' + m.size + ', ' + k + ' sötét modul'); return { n: m.size, bits: s }; },
    status: () => ({ queued: fs.readdirSync(qdir).filter(x => x.endsWith('.json')).length, qp: fs.readdirSync(qdir).filter(x => x.endsWith('.json')).slice(0, 5000).map(x => x.replace(/^\d+-/, '').replace(/\.json$/, '')), bad: fs.readdirSync(qdir).filter(x => x.endsWith('.hibas')).length, /* 0.20.4: a statisztikához – melyik kép vár, hány hibás */ sent: last.ok, err: last.err, guests: fs.readdirSync(gdir).filter(x => x.endsWith('.json')).length, gerr: glast, dels: fs.readdirSync(ddir).filter(x => x.endsWith('.json')).length, derr: dlast }),
    /* v0.11: képek törlése a gépről (a rendszer Kukájába – visszaállítható) és kérésre az online galériából (véglegesen).
     * trash: a fő folyamat shell.trashItem-je. A Kukába nem tehető kép marad (nem törlődik véglegesen helyben). */
    async del(ev, photos, cloudToo, trash) {
      const ok = x => /^[a-z0-9]{6,32}$/.test(String(x || ''));
      if (!ok(ev)) throw new Error('Hibás rendezvény.');
      const L = [...new Set((photos || []).map(String))].filter(ok).slice(0, 3000);
      const dir = path.join(o.picDir(), 'galeria-' + ev), done = [], failed = [];
      for (const ph of L) {
        const files = [ph + '.jpg', ph + '.mp4', ph + '.webm', ph + '_p.jpg'].map(x => path.join(dir, x)).filter(f => fs.existsSync(f));
        try {
          for (const f of files) {
            await trash(f);
            /* 0.20.8: OneDrive alatti mappában a Kuka „sikeres”, de a fájl marad → a CrazyBooth saját _torolt mappájába tesszük (onnan visszahozható) */
            if (fs.existsSync(f)) { const td = path.join(o.picDir(), '_torolt', ev); fs.mkdirSync(td, { recursive: true }); fs.renameSync(f, path.join(td, path.basename(f))); o.log('a Kuka nem vitte el, áthelyezve a _torolt mappába: ' + path.basename(f)); }
          }
          done.push(ph);
        } catch (e) { failed.push(ph); o.log('Kukába tétel nem sikerült: ' + ph + ' – ' + e.message); }
      }
      /* a még fel nem töltött példány se menjen fel utólag */
      for (const f of fs.readdirSync(qdir).filter(x => x.endsWith('.json'))) { try { const j = JSON.parse(fs.readFileSync(path.join(qdir, f), 'utf8')); if (j.ev === ev && done.includes(j.photo)) fs.unlinkSync(path.join(qdir, f)); } catch (e) { /* sérült sorfájl: a feltöltő kezeli */ } }
      let cloud = 'off', denied = [];
      if (cloudToo && done.length && o.key()) {
        for (let i = 0; i < done.length; i += 500) putJ(path.join(ddir, Date.now() + '-' + i + '-' + ev + '.json'), { ev, photos: done.slice(i, i + 500) });
        const r = await Promise.race([pumpDel(), new Promise(res => setTimeout(() => res(null), 20000))]);
        cloud = r && !r.left ? 'done' : 'queued'; denied = (r && r.denied) || [];
      }
      o.log('törlés a gépről: ' + done.length + ' kép' + (failed.length ? ', ' + failed.length + ' nem sikerült' : '') + (cloudToo ? ' · online: ' + cloud : ''));
      return { trashed: done.length, failed, cloud, denied };
    },
    pump
  };
}
module.exports = { make };
