/* Edzés webapp (2026-12-02) – saját edzésnapló. Adatok: IndexedDB a telefonon + szinkron a tartalék szerverre (/wp-json/edzes/v1/sync).
   Dokumentumok: workout {title, start, end, note, importKey, sets[{ex,k,w,r,d,t,rpe,done}]}, exercise {ex: Exercise}. Utolsó módosítás nyer. */
(() => {
  'use strict';
  const CFG = window.EDZ || {};
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const now = () => Date.now();
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : now().toString(36) + Math.random().toString(36).slice(2));

  /* ---------- ikonok (egy vonalvastagság, SF-szerű) */
  const I = {
    lift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11"/></svg>',
    hist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3.5 4.5V8H7"/><path d="M12 7.5V12l3 2"/></svg>',
    cam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><circle cx="12" cy="12" r="3.2"/></svg>',
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
    chk: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5.5" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18.5" cy="12" r="1.7"/></svg>',
    imp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/></svg>',
    timer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.5l2 1.5M10 3h4M18.5 6.5l1.5-1.5"/></svg>',
    note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3.5H7A2.5 2.5 0 0 0 4.5 6v12A2.5 2.5 0 0 0 7 20.5h10a2.5 2.5 0 0 0 2.5-2.5V9z"/><path d="M14 3.5V9h5.5M8.5 13h7M8.5 16.5h4.5"/></svg>',
    chev: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  };

  /* ---------- formázás */
  const num = (v) => (v == null || v === '' || isNaN(v) ? '' : (Math.round(v * 100) / 100).toString().replace('.', ','));
  const parseNum = (s) => { s = String(s).trim().replace(',', '.'); if (s === '') return null; const n = Number(s); return isFinite(n) ? n : null; };
  const dur = (sec) => { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`; };
  const mmss = (sec) => (sec == null ? '' : `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`);
  /* 4:04 · 4.04 · 4,04 · 404 → 244 mp; 4 → 4 perc */
  const parseTime = (v) => {
    v = String(v).trim(); if (!v) return null;
    let m = /^(\d{1,3})[:.,](\d{1,2})$/.exec(v); if (m) return +m[1] * 60 + Math.min(59, +m[2]);
    if (/^\d{3,5}$/.test(v)) return Math.floor(+v / 100) * 60 + Math.min(59, +v % 100);
    if (/^\d{1,2}$/.test(v)) return +v * 60;
    return null;
  };
  const dateFmt = new Intl.DateTimeFormat('hu-HU', { month: 'short', day: 'numeric', weekday: 'short' });
  const fold = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const MUSCLE = { mell: 'Mell', hat: 'Hát', vall: 'Váll', bicepsz: 'Bicepsz', tricepsz: 'Tricepsz', alkar: 'Alkar', has: 'Has', comb_elso: 'Comb (elülső)', comb_hatso: 'Comb (hátsó)', farizom: 'Farizom', vadli: 'Vádli', kardio: 'Kardió' };
  const EQUIP = { gep: 'Gép', csiga: 'Csiga', rud: 'Rúd', kezisulyzo: 'Kézisúlyzó', kettlebell: 'Kettlebell', sajat_testsuly: 'Saját testsúly' };
  const KIND = { normal: '', warmup: 'B', dropset: 'D', failure: 'F' };

  /* ---------- helyi adatbázis (IndexedDB) */
  const DB = {
    db: null,
    open() {
      return new Promise((res, rej) => {
        const r = indexedDB.open('edzes', 1);
        r.onupgradeneeded = () => { r.result.createObjectStore('docs', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
        r.onsuccess = () => { this.db = r.result; res(); };
        r.onerror = () => rej(r.error);
      });
    },
    tx(store, mode, fn) {
      return new Promise((res, rej) => { const t = this.db.transaction(store, mode); const out = fn(t.objectStore(store)); t.oncomplete = () => res(out instanceof IDBRequest ? out.result : undefined); t.onerror = () => rej(t.error); });
    },
    all() { return this.tx('docs', 'readonly', (s) => s.getAll()); },
    putMany(list) { return this.tx('docs', 'readwrite', (s) => { list.forEach((d) => s.put(d)); }); },
    getMeta(k) { return this.tx('meta', 'readonly', (s) => s.get(k)); },
    setMeta(k, v) { return this.tx('meta', 'readwrite', (s) => { s.put(v, k); }); },
  };

  /* ---------- állapot */
  const S = { docs: new Map(), lib: [], byId: new Map(), byHevy: new Map(), tab: 'edzes', open: null, rest: null, sync: 'idle', dirty: new Set(), view: null };
  const workouts = () => [...S.docs.values()].filter((d) => d.kind === 'workout' && !d.deleted);
  const done = () => workouts().filter((w) => w.end).sort((a, b) => b.start - a.start);
  const active = () => workouts().find((w) => !w.end);
  const routines = () => [...S.docs.values()].filter((d) => d.kind === 'routine' && !d.deleted).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title, 'hu'));

  function save(doc) {
    doc.updated = now();
    S.docs.set(doc.id, doc); S.dirty.add(doc.id);
    DB.putMany([doc]).then(() => DB.setMeta('dirty', [...S.dirty]));
    schedSync();
  }

  /* ---------- gyakorlatkönyvtár */
  function setLib(builtIn) {
    const custom = [...S.docs.values()].filter((d) => d.kind === 'exercise' && !d.deleted).map((d) => d.ex);
    S.lib = [...builtIn, ...custom.filter((c) => !builtIn.some((b) => b.id === c.id))].sort((a, b) => a.name.localeCompare(b.name, 'hu'));
    S.byId = new Map(S.lib.map((e) => [e.id, e]));
    S.byHevy = new Map(); S.lib.forEach((e) => (e.hevy || []).forEach((h) => S.byHevy.set(hkey(h), e.id)));
  }
  const hkey = (s) => String(s).toLowerCase().split(/\s+/).filter(Boolean).join(' ');
  /* gyakorlatkép / animáció (saját használat, a felhasználó döntése 2026-12-02): közvetlenül a forrásrepóból töltve, nem a mi szerverünkről */
  const GIF_BASE = 'https://raw.githubusercontent.com/Rippy1911/anatome/main/api/public/gifs/';
  const exImg = (id) => { const e = S.byId.get(id); return e && e.img ? GIF_BASE + encodeURIComponent(e.img) + '.gif' : ''; };
  const thumb = (id, cls = 'thumb') => { const u = exImg(id); return u ? `<img class="${cls}" src="${esc(u)}" alt="" loading="lazy" decoding="async">` : `<span class="${cls} none">${I.lift}</span>`; };
  const exName = (id) => (S.byId.get(id) || {}).name || id;
  const exTrack = (id) => (S.byId.get(id) || {}).tracking || 'sulyism';

  /* a gyakorlat legutóbbi befejezett edzésbeli sorozatai */
  function lastSets(ex, before) {
    for (const w of done()) { if (w.start >= before) continue; const l = w.sets.filter((s) => s.ex === ex); if (l.length) return l; }
    return [];
  }
  const setText = (s, t) => {
    if (t === 'tavido') return [s.d != null ? num(s.d) + ' km' : '', s.t != null ? dur(s.t) : ''].filter(Boolean).join(' ');
    if (t === 'ido') return s.t != null ? dur(s.t) : '';
    if (t === 'ism') return (s.w ? '+' + num(s.w) + 'kg x ' : '') + (s.r || 0) + (s.w ? '' : ' ism.');
    return `${num(s.w) || 0}kg x ${s.r || 0}`;
  };
  const volume = (w) => w.sets.reduce((a, s) => a + (s.done && s.k !== 'warmup' ? (s.w || 0) * (s.r || 0) : 0), 0);
  const order = (w) => [...new Set(w.sets.map((s) => s.ex))];
  /* blokk: a rutinból jött gyakorlat a saját helyén marad (ugyanaz a gyakorlat többször is szerepelhet), a kézzel hozzáadott gyakorlatonként egy */
  const bkey = (s) => (s.b != null ? 'b' + s.b : 'e:' + s.ex);
  const blocks = (w) => [...new Set(w.sets.map(bkey))];
  const bmeta = (w, key) => (w.bm && w.bm[key]) || {};
  const restOf = (w, s) => { const m = bmeta(w, bkey(s)); return m.rest != null ? m.rest : exSet(s.ex).rest; };
  const repsPh = (s) => (s.rmin ? (s.rmax && s.rmax !== s.rmin ? `${s.rmin}–${s.rmax}` : String(s.rmin)) : '');

  /* gyakorlatonkénti beállítás: pihenőidő (mp, 0 = ki) és tartós jegyzet */
  const exSet = (ex) => S.docs.get('exset:' + ex) || { id: 'exset:' + ex, kind: 'exset', ex, rest: ['tavido', 'ido'].includes(exTrack(ex)) ? 0 : 90, note: '' };
  const restLabel = (sec) => (!sec ? 'KI' : sec % 60 ? mmss(sec) : sec / 60 + ' perc');

  /* ---------- szinkron */
  let syncT = null;
  const schedSync = (ms = 2500) => { clearTimeout(syncT); syncT = setTimeout(sync, ms); };
  let nonce = CFG.nonce;
  async function freshNonce() {
    const r = await fetch('/edzes/nonce', { credentials: 'include', cache: 'no-store' }); const j = await r.json();
    if (!j.ok) { location.href = j.login || CFG.login; throw new Error('login'); }
    nonce = j.nonce;
  }
  let syncing = false;
  async function sync() {
    if (syncing || !navigator.onLine) { setSync(navigator.onLine ? S.sync : 'off'); return; }
    syncing = true; setSync('busy');
    try {
      let since = (await DB.getMeta('cursor')) || 0;
      let push = [...S.dirty].map((id) => S.docs.get(id)).filter(Boolean);
      for (let guard = 0; guard < 20; guard++) {
        const body = JSON.stringify({ since, docs: push.slice(0, 400) });
        let r = await fetch(CFG.api + 'sync', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce }, body });
        if (r.status === 401 || r.status === 403) { await freshNonce(); r = await fetch(CFG.api + 'sync', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce }, body }); }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const j = await r.json();
        const sent = push.slice(0, 400); push = push.slice(400);
        sent.forEach((d) => { if ((S.docs.get(d.id) || {}).updated === d.updated) S.dirty.delete(d.id); });
        const take = (j.docs || []).filter((d) => d && d.id && (!S.docs.has(d.id) || (S.docs.get(d.id).updated || 0) < d.updated));
        take.forEach((d) => S.docs.set(d.id, d));
        if (take.length) await DB.putMany(take);
        since = j.cursor || since;
        await DB.setMeta('cursor', since); await DB.setMeta('dirty', [...S.dirty]);
        if (take.length) { setLib(BUILTIN); if (!S.open) render(); }
        if (!push.length && !j.more) break;
      }
      setSync(S.dirty.size ? 'err' : 'ok');
    } catch (e) {
      setSync('err');
    } finally { syncing = false; }
  }
  function setSync(st) { S.sync = st; const el = $('[data-sync]'); if (el) { el.className = 'sync ' + (st === 'ok' ? 'ok' : st === 'err' ? 'err' : ''); el.lastChild.textContent = { ok: 'Mentve', err: S.dirty.size + ' mentetlen', busy: 'Mentés…', off: 'Offline', idle: '' }[st] || ''; } }

  /* ---------- Hevy-import (a Hevy CSV-exportja) */
  function parseCSV(text) {
    const rows = []; let row = []; let f = ''; let q = false; text = text.replace(/\r\n/g, '\n');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }
  const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  const hevyDate = (s) => { const m = /^(\d{1,2}) (\w{3}) (\d{4}), (\d{1,2}):(\d{2})$/.exec(String(s).trim()); return m && MON[m[2]] != null ? new Date(+m[3], MON[m[2]], +m[1], +m[4], +m[5]).getTime() : null; };
  function importHevy(text) {
    const rows = parseCSV(text);
    const head = rows[0] || [];
    if (!head.includes('exercise_title') || !head.includes('start_time')) throw new Error('notHevy');
    const c = Object.fromEntries(head.map((h, i) => [h, i]));
    const v = (r, k) => (c[k] != null && r[c[k]] != null ? String(r[c[k]]).trim() : '');
    const byKey = new Map(); const newEx = new Map();
    for (const r of rows.slice(1)) {
      if (r.length === 1 && r[0] === '') continue;
      const start = hevyDate(v(r, 'start_time')); const name = v(r, 'exercise_title'); if (!start || !name) continue;
      let id = S.byHevy.get(hkey(name));
      if (!id) {
        id = 'hevy_' + fold(name).replace(/[^a-z0-9]+/g, '_');
        if (!S.byId.has(id) && !newEx.has(id)) newEx.set(id, { id, name, hevy: [name], primary: 'has', secondary: [], equipment: 'gep', tracking: v(r, 'distance_km') || v(r, 'duration_seconds') ? 'tavido' : 'sulyism' });
      }
      const title = v(r, 'title') || 'Edzés'; const key = Math.round(start / 1000) + '|' + title;
      if (!byKey.has(key)) byKey.set(key, { id: 'h' + Math.round(start / 1000) + '-' + fold(title).replace(/[^a-z0-9]+/g, '').slice(0, 24), kind: 'workout', importKey: key, title, start, end: hevyDate(v(r, 'end_time')) || start, note: v(r, 'description'), sets: [] });
      const n = (k) => (v(r, k) === '' ? null : Number(v(r, k)));
      byKey.get(key).sets.push({ ex: id, k: ['warmup', 'dropset', 'failure'].includes(v(r, 'set_type')) ? v(r, 'set_type') : 'normal', w: n('weight_kg'), r: n('reps'), d: n('distance_km'), t: n('duration_seconds'), rpe: n('rpe'), done: true });
    }
    const have = new Set(workouts().map((w) => w.importKey).filter(Boolean));
    let added = 0;
    newEx.forEach((e) => save({ id: 'ex:' + e.id, kind: 'exercise', ex: e }));
    byKey.forEach((w) => { if (!have.has(w.importKey)) { save(w); added++; } });
    setLib(BUILTIN);
    return { added, skipped: byKey.size - added, newEx: newEx.size };
  }

  /* ---------- megjelenítés */
  const app = $('#app');
  function toast(t) { const el = document.createElement('div'); el.className = 'toast'; el.textContent = t; document.body.appendChild(el); setTimeout(() => el.remove(), 3200); }

  function render() {
    if (S.open) { renderWorkout(); return; }
    const tabs = [['edzes', 'Edzés', I.lift], ['elozmeny', 'Előzmények', I.hist], ['gepek', 'Gépek', I.cam], ['terv', 'Terv', I.cal]];
    app.innerHTML = (S.tab === 'edzes' ? homeView() : S.tab === 'elozmeny' ? (S.view ? detailView(S.view) : historyView()) : (S.tab === 'gepek' ? machinesView() : placeholder(S.tab))) +
      `<nav class="tabs">${tabs.map(([k, l, ic]) => `<button class="tab" data-tab="${k}" ${S.tab === k ? 'aria-current="page"' : ''}>${ic}<span>${l}</span></button>`).join('')}</nav>`;
    setSync(S.sync);
  }

  function top(title, right = '') { return `<header class="top"><h1>${esc(title)}</h1>${right}</header>`; }
  const syncBadge = '<span class="sync" data-sync><i></i><span></span></span>';

  function homeView() {
    const a = active(); const seen = new Set();
    const tpl = done().slice(0, 80).filter((w) => !seen.has(w.title) && seen.add(w.title)).slice(0, 6);
    return top('Edzés', `${syncBadge}<button class="icon-btn" data-act="import" aria-label="Hevy-import">${I.imp}</button>`) + `<main class="view">
      ${a ? `<div class="group"><div class="list"><button class="row" data-act="resume"><div class="grow"><div class="t">Folyamatban: ${esc(a.title)}</div><div class="s" data-elapsed="${a.start}">${dur((now() - a.start) / 1000)}</div></div><span class="chev">${I.chev}</span></button></div></div>` : ''}
      <div class="group"><div class="list"><button class="row primary-row" data-act="new" ${a ? 'disabled' : ''}>${I.plus}<span>Üres edzés indítása</span></button></div></div>
      ${routines().length ? `<div class="group"><h2>Rutinok</h2><div class="list">${routines().map((r) => `<button class="row" data-act="routine" data-id="${esc(r.id)}" ${a ? 'disabled' : ''}><div class="grow"><div class="t">${esc(r.title)}</div><div class="s">${esc(r.exercises.map((e) => exName(e.ex || S.byHevy.get(hkey(e.hevy)) || e.hevy)).filter((v, i, l) => l.indexOf(v) === i).join(', '))}</div><div class="m"><span>${r.exercises.length} gyakorlat</span><span>${r.exercises.reduce((n, e) => n + e.sets.length, 0)} sorozat</span></div></div><span class="chev">${I.chev}</span></button>`).join('')}</div></div>` : ''}
      ${tpl.length ? `<div class="group"><h2>Ismétlés a múltkori súlyokkal</h2><div class="list">${tpl.map((w) => `<button class="row" data-act="repeat" data-id="${esc(w.id)}" ${a ? 'disabled' : ''}><div class="grow"><div class="t">${esc(w.title)}</div><div class="s">${esc(order(w).map(exName).join(', '))}</div></div></button>`).join('')}</div></div>`
        : `<p class="note">Korábbi edzéseidet a jobb felső gombbal hozhatod át a Hevyből (Hevy: Profil → Beállítások → Adatok exportálása).</p>`}
    </main><input type="file" accept=".csv,text/csv,text/plain" hidden data-file>`;
  }

  function historyView() {
    const l = done();
    if (!l.length) return top('Előzmények') + `<main class="view"><div class="empty">${I.hist}<h3>Nincs előzmény</h3><p>Az elmentett edzéseid itt jelennek meg. Korábbi edzéseidet az Edzés fülön, a Hevy-importtal hozhatod át.</p></div></main>`;
    let html = '', month = '';
    for (const w of l.slice(0, 400)) {
      const m = new Date(w.start).toLocaleDateString('hu-HU', { year: 'numeric', month: 'long' });
      if (m !== month) { html += (month ? '</div></div>' : '') + `<div class="group"><h2>${esc(m)}</h2><div class="list">`; month = m; }
      const vol = volume(w);
      html += `<button class="row" data-act="detail" data-id="${esc(w.id)}"><div class="grow"><div class="t">${esc(w.title)} <span style="color:var(--text3);font-weight:500">· ${esc(dateFmt.format(w.start))}</span></div><div class="s">${esc(order(w).map(exName).join(', '))}</div><div class="m"><span>${dur((w.end - w.start) / 1000)}</span>${vol ? `<span>${Math.round(vol).toLocaleString('hu-HU')} kg</span>` : ''}</div></div><span class="chev">${I.chev}</span></button>`;
    }
    return top('Előzmények') + `<main class="view">${html}</div></div></main>`;
  }

  function detailView(id) {
    const w = S.docs.get(id); if (!w) { S.view = null; return historyView(); }
    const body = order(w).map((ex) => {
      const t = exTrack(ex); let n = 0;
      return `<div class="group"><h2 style="color:var(--accent);text-transform:none;font-size:15px">${esc(exName(ex))}</h2><div class="list">${w.sets.filter((s) => s.ex === ex).map((s) => `<div class="row"><b style="width:28px;color:${s.k === 'normal' ? 'var(--text2)' : 'var(--accent)'}">${KIND[s.k] || ++n}</b><span class="grow">${esc(setText(s, t))}</span>${s.rpe ? `<span style="color:var(--text3);font-size:13px">RPE ${num(s.rpe)}</span>` : ''}</div>`).join('')}</div></div>`;
    }).join('');
    return `<header class="top"><div class="side"><button class="btn" data-act="back" style="padding:0 4px">‹ Vissza</button></div><div class="mid">${esc(w.title)}</div><div class="side r"><button class="btn danger" data-act="del-workout" data-id="${esc(w.id)}">Törlés</button></div></header>
      <main class="view"><p class="note" style="margin-top:0">${esc(new Date(w.start).toLocaleString('hu-HU', { dateStyle: 'full', timeStyle: 'short' }))} · ${dur((w.end - w.start) / 1000)}</p>${body}</main>`;
  }

  /* ---------- gépek: felvétel és felismerés (MobileNet v2 képjellemzők a telefonon, net nélkül is a letöltés után) */
  const machines = () => [...S.docs.values()].filter((d) => d.kind === 'machine' && !d.deleted).sort((a, b) => a.name.localeCompare(b.name, 'hu'));
  const TF_URL = 'https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js';
  const MODEL_URL = 'https://storage.googleapis.com/tfjs-models/savedmodel/mobilenet_v2_1.0_224/model.json';
  let modelP = null;
  const loadScript = (u) => new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = u; sc.onload = res; sc.onerror = () => rej(new Error('A felismerő nem tölthető le (nincs net?)')); document.head.appendChild(sc); });
  function model() {
    if (!modelP) modelP = (async () => { if (!window.tf) await loadScript(TF_URL); const m = await window.tf.loadGraphModel(MODEL_URL); return m; })().catch((e) => { modelP = null; throw e; });
    return modelP;
  }
  /* fájl → kép (a telefon tájolása szerint) */
  async function fileImg(file) { return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); })); }
  function crop(img, size) {
    const c = document.createElement('canvas'); c.width = c.height = size; const w = img.width, h = img.height, m = Math.min(w, h);
    c.getContext('2d').drawImage(img, (w - m) / 2, (h - m) / 2, m, m, 0, 0, size, size); return c;
  }
  async function embed(img) {
    const m = await model(); const tf = window.tf;
    const v = tf.tidy(() => { const x = tf.browser.fromPixels(crop(img, 224)).toFloat().div(255).expandDims(0); return m.execute(x, 'module_apply_default/MobilenetV2/Logits/AvgPool').reshape([-1]); });
    const a = await v.data(); v.dispose();
    let n = 0; for (const x of a) n += x * x; n = Math.sqrt(n) || 1;
    return Array.from(a, (x) => Math.round((x / n) * 1e4) / 1e4);
  }
  const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
  function match(e) {
    return machines().map((m) => ({ m, s: Math.max(0, ...(m.emb || []).map((x) => cos(e, x))) })).sort((a, b) => b.s - a.s);
  }
  const pct = (x) => Math.round(Math.max(0, Math.min(1, (x - 0.35) / 0.55)) * 100); /* a koszinusz-hasonlóság emberi skálán */

  function machinesView() {
    const l = machines();
    const right = `<button class="icon-btn" data-act="m-new" aria-label="Gép felvétele">${I.plus}</button>`;
    if (!l.length) return top('Gépek', right) + `<main class="view"><div class="empty">${I.cam}<h3>Még nincs gép</h3><p>Vedd fel a terem gépeit: név, a rajta végezhető gyakorlatok és 3–5 fotó különböző szögből. Utána egy fotóból felismeri, melyik gépnél állsz.</p><button class="btn solid" style="margin-top:16px" data-act="m-new">${I.plus}<span>Első gép felvétele</span></button></div></main>`;
    return top('Gépek', right) + `<main class="view">
      <div class="group"><div class="list"><button class="row primary-row" data-act="m-rec">${I.cam}<span>Gép felismerése fotóból</span></button></div></div>
      <div class="group"><h2>A terem gépei (${l.length})</h2><div class="list">${l.map((m) => `<button class="row" data-act="m-edit" data-id="${esc(m.id)}">${m.photos && m.photos[0] ? `<img class="thumb sm" src="${esc(m.photos[0])}" alt="">` : `<span class="thumb sm none">${I.cam}</span>`}<div class="grow"><div class="t">${esc(m.name)}</div><div class="s">${esc((m.exercises || []).map(exName).join(', ') || 'Nincs gyakorlat megadva')}</div><div class="m"><span>${(m.emb || []).length} minta</span></div></div><span class="chev">${I.chev}</span></button>`).join('')}</div></div>
      <p class="note">Minél több fotó (más szögből, más fényben), annál biztosabb a felismerés. A felismerés a telefonon fut; az első alkalommal kb. 14 MB-ot tölt le, utána net nélkül is megy.</p></main>`;
  }

  /* gép felvétele / szerkesztése */
  function machineSheet(m, preset) {
    const d = m ? JSON.parse(JSON.stringify(m)) : { id: uid(), kind: 'machine', name: '', exercises: [], photos: [], emb: [] };
    const pending = []; /* új fotók: { thumb, img } – mentéskor számolunk ujjlenyomatot */
    if (preset) pending.push(preset);
    const mm = sheet(m ? 'Gép szerkesztése' : 'Új gép', `<div class="pane-b">
      <input class="title-in" style="background:var(--card);border-radius:12px;padding:10px 14px;font-size:18px" placeholder="Gép neve (pl. Lehúzó csiga – ablak mellett)" data-mname value="${esc(d.name)}">
      <div class="group"><h2>Fotók (3–5, különböző szögből)</h2><div class="mph" data-mph></div></div>
      <div class="group"><h2>Gyakorlatok ezen a gépen</h2><div class="list" data-mex></div><button class="btn" data-maddex style="margin-top:6px">${I.plus}<span>Gyakorlat hozzáadása</span></button></div>
      <p class="note" data-mmsg></p>
      <button class="btn solid" style="width:100%;margin-top:12px" data-msave>Mentés</button>
      ${m ? '<button class="btn danger" style="width:100%;margin-top:6px" data-mdel>Gép törlése</button>' : ''}
      <input type="file" accept="image/*" capture="environment" hidden data-mfile></div>`, async (e, sh) => {
      if (e.target.closest('[data-maddph]')) { $('[data-mfile]', sh).click(); return; }
      const rp = e.target.closest('[data-rmph]'); if (rp) { const i = +rp.dataset.rmph; if (i < d.photos.length) { d.photos.splice(i, 1); d.emb.splice(i, 1); } else pending.splice(i - d.photos.length, 1); draw(); return; }
      if (e.target.closest('[data-maddex]')) { picker((ex) => { if (!d.exercises.includes(ex)) d.exercises.push(ex); draw(); }, 'Gyakorlat a géphez'); return; }
      const rx = e.target.closest('[data-rmex]'); if (rx) { d.exercises.splice(+rx.dataset.rmex, 1); draw(); return; }
      if (e.target.closest('[data-mdel]')) { sh.remove(); actionSheet('Törlöd ezt a gépet?', [{ label: 'Gép törlése', danger: true, run: () => { d.deleted = true; save(d); render(); } }]); return; }
      if (e.target.closest('[data-msave]')) {
        d.name = $('[data-mname]', sh).value.trim();
        if (!d.name) { $('[data-mmsg]', sh).textContent = 'Adj nevet a gépnek.'; return; }
        if (!d.photos.length && !pending.length) { $('[data-mmsg]', sh).textContent = 'Legalább egy fotó kell a felismeréshez.'; return; }
        const b = $('[data-msave]', sh); b.disabled = true; b.textContent = 'Feldolgozás…';
        try { for (const p of pending) { d.emb.push(p.emb || await embed(p.img)); d.photos.push(p.thumb); } pending.length = 0; save(d); sh.remove(); render(); toast('Gép mentve: ' + d.name); }
        catch (err) { b.disabled = false; b.textContent = 'Mentés'; $('[data-mmsg]', sh).textContent = err.message || 'A feldolgozás nem sikerült.'; }
      }
    });
    $('[data-mfile]', mm).addEventListener('change', async (e) => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const img = await fileImg(f); pending.push({ img, thumb: crop(img, 160).toDataURL('image/jpeg', 0.7) }); draw();
      model().catch(() => {}); /* a modell letöltése már most indul */
    });
    function draw() {
      const all = [...d.photos, ...pending.map((p) => p.thumb)];
      $('[data-mph]', mm).innerHTML = all.map((u, i) => `<div class="mph-i"><img src="${esc(u)}" alt=""><button data-rmph="${i}" aria-label="Fotó törlése">×</button></div>`).join('') + (all.length < 8 ? `<button class="mph-add" data-maddph aria-label="Fotó hozzáadása">${I.cam}<span>Fotó</span></button>` : '');
      $('[data-mex]', mm).innerHTML = d.exercises.length ? d.exercises.map((x, i) => `<div class="row">${thumb(x, 'thumb sm')}<span class="grow">${esc(exName(x))}</span><button class="btn danger" data-rmex="${i}">Törlés</button></div>`).join('') : '<p class="note" style="padding:12px 16px;margin:0">Még nincs gyakorlat.</p>';
    }
    draw();
  }

  /* felismerés: fotó → a legjobb 3 gép */
  function recognize() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('capture', 'environment');
    inp.onchange = async () => {
      const f = inp.files[0]; if (!f) return;
      const img = await fileImg(f); const th = crop(img, 160).toDataURL('image/jpeg', 0.7);
      const sh = sheet('Felismerés', `<div class="pane-b"><div style="display:flex;gap:12px;align-items:center"><img class="rec-ph" src="${esc(th)}" alt=""><p class="note" data-rmsg style="margin:0">Felismerés… (az első alkalommal a felismerő letöltése fél percig is tarthat)</p></div><div data-rres></div></div>`, (e, s2) => {
        const a = e.target.closest('[data-pickm]'); if (a) { const m = S.docs.get(a.dataset.pickm); if (a.dataset.learn && emb) { m.emb.push(emb); m.photos.push(th); if (m.emb.length > 15) { m.emb.splice(0, 1); m.photos.splice(0, 1); } save(m); } s2.remove(); useMachine(m); return; }
        if (e.target.closest('[data-newm]')) { s2.remove(); machineSheet(null, { thumb: th, emb }); }
      });
      let emb = null;
      try {
        emb = await embed(img); const r = match(emb).slice(0, 3);
        const best = r[0];
        $('[data-rmsg]', sh).textContent = !best ? 'Még nincs felvett gép.' : best.s >= 0.72 ? 'Ez lesz az:' : 'Nem biztos – ezekre hasonlít a legjobban:';
        $('[data-rres]', sh).innerHTML = (r.length ? `<div class="list" style="margin-top:12px">${r.map((x) => `<button class="row" data-pickm="${esc(x.m.id)}" data-learn="1">${x.m.photos && x.m.photos[0] ? `<img class="thumb sm" src="${esc(x.m.photos[0])}" alt="">` : ''}<div class="grow"><div class="t">${esc(x.m.name)}</div><div class="s">${esc((x.m.exercises || []).map(exName).join(', '))}</div></div><b style="color:${x.s >= 0.72 ? 'var(--done)' : 'var(--text3)'}">${pct(x.s)}%</b></button>`).join('')}</div>` : '') +
          `<button class="btn" style="width:100%;margin-top:10px" data-newm>${I.plus}<span>Egyik sem – új gép ezzel a fotóval</span></button><p class="note">A kiválasztott gép ezt a fotót is megtanulja, így legközelebb biztosabb lesz.</p>`;
      } catch (err) { $('[data-rmsg]', sh).textContent = err.message || 'A felismerés nem sikerült.'; }
    };
    inp.click();
  }

  /* a felismert gép: gyakorlat hozzáadása a futó edzéshez, vagy új edzés */
  function useMachine(m) {
    const exs = m.exercises || [];
    if (!exs.length) { machineSheet(m); toast('Adj gyakorlatot a géphez.'); return; }
    const go = (ex) => { if (!active()) { const w = { id: uid(), kind: 'workout', title: 'Edzés', start: now(), end: null, note: '', sets: [] }; save(w); } S.open = active().id; render(); addExercise(ex); };
    if (exs.length === 1) { go(exs[0]); return; }
    actionSheet(m.name + (active() ? ' – hozzáadás az edzéshez' : ' – edzés indítása'), exs.map((x) => ({ label: exName(x), run: () => go(x) })));
  }

  function placeholder(tab) {
    const t = tab === 'gepek' ? ['Gépek', 'Itt veszed fel és ismered fel a terem gépeit (a következő változatban).', I.cam] : ['Heti terv', 'Itt állítod össze a heti tervet, és innen kérhetsz pótló edzést (a következő változatban).', I.cal];
    return top(t[0]) + `<main class="view"><div class="empty">${t[2]}<h3>Hamarosan</h3><p>${esc(t[1])}</p></div></main>`;
  }

  /* ---------- futó edzés */
  function renderWorkout() {
    const w = S.docs.get(S.open); if (!w) { S.open = null; render(); return; }
    const exs = blocks(w); const keep = ($('.sheet-b') || {}).scrollTop || 0;
    app.innerHTML = `<div class="sheet">
      <header class="top wtop"><button class="round" data-act="wmenu" aria-label="Lehetőségek">${I.down}</button>
        <div class="wtitle">Rögzítés</div>
        <button class="round" data-act="timer" aria-label="Pihenőidő indítása">${I.timer}</button><button class="btn solid finish" data-act="finish">Befejezés</button></header><div class="sheet-b">
      <div class="sum" data-sum>${sumHtml(w)}</div>
      <main class="view" style="padding-bottom:calc(140px + env(safe-area-inset-bottom,0px))">
        ${exs.map((k) => exBlock(w, k)).join('')}
        <div class="group"><div class="list"><button class="row primary-row" data-act="pick">${I.plus}<span>Gyakorlat hozzáadása</span></button>${machines().length ? `<button class="row primary-row" data-act="recog">${I.cam}<span>Gép felismerése fotóból</span></button>` : ''}</div></div>
      </main></div></div>`;
    if (!$('.rest') && S.rest) document.body.insertAdjacentHTML('beforeend', restBar());
    $('.sheet-b').scrollTop = keep;
  }

  function sumHtml(w) {
    const d = w.sets.filter((s) => s.done && s.k !== 'warmup');
    return `<div><small>Időtartam</small><b data-elapsed="${w.start}">${dur((now() - w.start) / 1000)}</b></div><div><small>Súly</small><b>${Math.round(volume(w)).toLocaleString('hu-HU')} kg</b></div><div><small>Sorozat</small><b>${d.length}</b></div>`;
  }
  const updSum = (w) => { const el = $('[data-sum]'); if (el) el.innerHTML = sumHtml(w); };

  function exBlock(w, key) {
    const first = w.sets.find((s) => bkey(s) === key); const ex = first.ex; const meta = bmeta(w, key);
    const t = exTrack(ex), last = lastSets(ex, w.start); let n = 0; const cnt = {};
    const prevOf = (s) => { const k = s.k === 'warmup' ? 'warmup' : 'work'; const idx = cnt[k] = (cnt[k] || 0) + 1; return last.filter((x) => (x.k === 'warmup' ? 'warmup' : 'work') === k)[idx - 1]; };
    const es = exSet(ex); const rest = meta.rest != null ? meta.rest : es.rest; const note = es.note || meta.note || '';
    const one = t === 'ido';
    const cols = { sulyism: ['kg', 'Ism.'], ism: ['+kg', 'Ism.'], tavido: ['km', 'Idő'], ido: ['Idő'] }[t];
    const rows = w.sets.map((s, i) => [s, i]).filter(([s]) => bkey(s) === key).map(([s, i], j) => {
      const label = KIND[s.k] || String(++n);
      const p = prevOf(s);
      const f = (key, val, dec, ph) => `<input inputmode="${dec ? 'decimal' : 'numeric'}" enterkeyhint="next" data-i="${i}" data-f="${key}" value="${esc(val)}" placeholder="${esc(ph || '')}" aria-label="${esc({ w: 'Súly', r: 'Ismétlés', d: 'Táv', t: 'Idő (perc:mp)' }[key])}">`;
      const fields = t === 'tavido' ? f('d', num(s.d), 1, p ? num(p.d) : '') + f('t', mmss(s.t), 1, p ? mmss(p.t) : '0:00') : t === 'ido' ? f('t', mmss(s.t), 1, p ? mmss(p.t) : '0:00') : f('w', num(s.w), 1, p ? num(p.w) : '0') + f('r', s.r == null ? '' : s.r, 0, repsPh(s) || (p && p.r != null ? String(p.r) : ''));
      return `<div class="sr ${one ? 'one' : ''} ${s.done ? 'done' : ''}"><button class="no ${s.k !== 'normal' ? 'k ' + s.k : ''}" data-act="kind" data-i="${i}" aria-label="Sorozat ${label}, típus">${label}</button><span class="prev">${esc(p ? setText(p, t) : '–')}</span>${fields}<button class="chk" data-act="done" data-i="${i}" aria-label="${s.done ? 'Kész' : 'Megjelölés készként'}">${I.chk}</button></div>`;
    }).join('');
    return `<section class="ex"><div class="ex-h"><button class="tbtn" data-act="exgif" data-ex="${esc(ex)}" aria-label="${esc(exName(ex))} – mozgás">${thumb(ex)}</button><h3>${esc(exName(ex))}</h3><button class="icon-btn" data-act="exmenu" data-key="${esc(key)}" aria-label="Gyakorlat lehetőségei">${I.more}</button></div>
      <div class="ex-tools"><button class="pill" data-act="exrest" data-key="${esc(key)}">${I.timer}<span>Pihenő: ${esc(restLabel(rest))}</span></button><button class="pill" data-act="exnote" data-key="${esc(key)}">${I.note}<span>Jegyzet</span></button></div>
      ${note ? `<p class="ex-note" data-act="exnote" data-key="${esc(key)}">${esc(note)}</p>` : ''}
      <div class="sets"><div class="sr head ${one ? 'one' : ''}"><span>Sor.</span><span>Múltkor</span>${cols.map((c) => `<span>${c === 'kg' || c === '+kg' ? '<i class="kgi">' + I.lift + '</i>' : ''}${c}</span>`).join('')}<span class="hc">${I.chk}</span></div>${rows}</div>
      <button class="add-set" data-act="addset" data-key="${esc(key)}">${I.plus}<span>Sorozat hozzáadása</span></button></section>`;
  }

  function restBar() {
    if (!S.rest) return '';
    const left = Math.max(0, (S.rest.end - now()) / 1000);
    return `<div class="rest"><div class="bar" style="width:${(left / S.rest.len * 100).toFixed(1)}%"></div><button class="btn" data-act="rest" data-d="-15">−15</button><div class="c"><small>Pihenő</small><b data-rest>${dur(Math.ceil(left))}</b></div><button class="btn" data-act="rest" data-d="15">+15</button><button class="btn" data-act="rest" data-d="0">Kihagy</button></div>`;
  }

  /* ---------- értesítés a pihenő végén (webes push a tartalék szerverről; zárolt képernyőn is) */
  const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && CFG.vapid;
  let pushReady = false, pushT = null;
  const b64uBytes = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); const b = atob(s + '='.repeat((4 - s.length % 4) % 4)); return Uint8Array.from(b, (c) => c.charCodeAt(0)); };
  async function pushPost(path, body) {
    const go = () => fetch('/edzes/' + path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce }, body: JSON.stringify(body || {}) });
    let r = await go(); if (r.status === 401 || r.status === 403) { await freshNonce(); r = await go(); } return r.ok;
  }
  async function pushSubscribe() {
    if (pushReady || !canPush() || Notification.permission !== 'granted') return pushReady;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(CFG.vapid) }));
      pushReady = await pushPost('push-sub', { endpoint: sub.endpoint });
    } catch (e) { pushReady = false; }
    return pushReady;
  }
  /* az engedélykérés csak koppintásból indulhat (iOS) – ezért a pipa koppintásakor hívjuk */
  function askPush() {
    if (!canPush() || Notification.permission !== 'default' || S.pushAsked) return;
    S.pushAsked = true; Notification.requestPermission().then((p) => { if (p === 'granted') { pushSubscribe().then(() => schedPush()); toast('Értesítés bekapcsolva: szól, ha lejár a pihenő.'); } });
  }
  function nextText() {
    const w = S.open ? S.docs.get(S.open) : null; if (!w) return '';
    const i = w.sets.findIndex((x) => !x.done); if (i < 0) return 'Minden sorozat kész – befejezheted az edzést.';
    const s = w.sets[i], t = exTrack(s.ex), reps = s.r != null ? String(s.r) : repsPh(s);
    const n = w.sets.slice(0, i + 1).filter((x) => bkey(x) === bkey(s) && x.k === 'normal').length;
    const val = t === 'sulyism' || t === 'ism' ? [s.w != null ? num(s.w) + ' kg' : '', reps ? reps + ' ism.' : ''].filter(Boolean).join(' × ') : '';
    return `Következik: ${exName(s.ex)} – ${s.k === 'warmup' ? 'bemelegítő' : n + '. sorozat'}${val ? ', ' + val : ''}`;
  }
  /* időzítés (a ±15 mp gombok miatt kicsit késleltetve, hogy ne menjen ki minden koppintásra külön kérés) */
  function schedPush() {
    clearTimeout(pushT);
    pushT = setTimeout(async () => {
      if (!(await pushSubscribe())) return;
      if (S.rest) pushPost('push-at', { at: S.rest.end, title: 'Lejárt a pihenő', body: nextText() }).catch(() => {});
      else pushPost('push-cancel').catch(() => {});
    }, 500);
  }

  /* hang a pihenő végén (nyitott appnál). Az iOS csak koppintás után engedi a hangot, ezért az első koppintáskor „élesítjük”. */
  let actx = null;
  function unlockAudio() { try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); const o = actx.createOscillator(), g = actx.createGain(); g.gain.value = 0; o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + 0.01); } catch (e) { /* */ } }
  function beep() {
    if (!actx) return;
    try { if (actx.state === 'suspended') actx.resume(); [0, 0.28, 0.56].forEach((d, i) => { const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + d; o.type = 'sine'; o.frequency.value = i === 2 ? 1320 : 880; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22); o.connect(g).connect(actx.destination); o.start(t); o.stop(t + 0.24); }); } catch (e) { /* */ }
  }

  function startRest(len) { if (!len) return; S.rest = { end: now() + len * 1000, len }; schedPush(); const old = $('.rest'); if (old) old.remove(); document.body.insertAdjacentHTML('beforeend', restBar()); }
  function stopRest(keepPush) { const had = !!S.rest; S.rest = null; const r = $('.rest'); if (r) r.remove(); if (had && !keepPush) schedPush(); }

  /* másodpercenként: eltelt idő, pihenő */
  setInterval(() => {
    document.querySelectorAll('[data-elapsed]').forEach((el) => { el.textContent = dur((now() - +el.dataset.elapsed) / 1000); });
    if (S.rest) {
      const left = (S.rest.end - now()) / 1000;
      if (left <= 2.5 && !S.rest.vis && document.visibilityState === 'visible' && pushReady) { S.rest.vis = 1; pushPost('push-cancel').catch(() => {}); } /* nyitott appnál nem kell a push is */
      if (left <= 0) { stopRest(true); beep(); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); toast('Lejárt a pihenő'); return; }
      const b = $('[data-rest]'); if (b) b.textContent = dur(Math.ceil(left));
      const bar = $('.rest .bar'); if (bar) bar.style.width = (left / S.rest.len * 100).toFixed(1) + '%';
    }
  }, 500);

  /* rutin → edzés: súly a rutinból, ismétlés helyén a tartomány; pihenő és jegyzet blokkonként */
  function exFromHevy(name) {
    let id = S.byHevy.get(hkey(name)); if (id) return id;
    id = 'hevy_' + fold(name).replace(/[^a-z0-9]+/g, '_');
    if (!S.byId.has(id)) { save({ id: 'ex:' + id, kind: 'exercise', ex: { id, name, hevy: [name], primary: 'has', secondary: [], equipment: 'gep', tracking: 'sulyism' } }); setLib(BUILTIN); }
    return id;
  }
  function startRoutine(r) {
    const w = { id: uid(), kind: 'workout', title: r.title, start: now(), end: null, note: '', routine: r.id, sets: [], bm: {} };
    r.exercises.forEach((e, b) => {
      const ex = e.ex || exFromHevy(e.hevy);
      w.bm['b' + b] = { rest: e.rest != null ? e.rest : null, note: e.note || '' };
      const sets = e.sets.length ? e.sets : [{ k: 'normal' }];
      sets.forEach((x) => w.sets.push({ ex, b, k: x.k || 'normal', w: x.w ?? null, r: null, rmin: x.rmin ?? null, rmax: x.rmax ?? null, d: x.d ?? null, t: x.t ?? null, rpe: null, done: false }));
    });
    save(w); S.open = w.id; render();
  }
  function newWorkout(from) {
    const w = { id: uid(), kind: 'workout', title: from ? from.title : 'Edzés', start: now(), end: null, note: '', sets: [] };
    if (from) w.sets = from.sets.map((s) => ({ ex: s.ex, k: s.k === 'warmup' ? 'warmup' : 'normal', w: s.w, r: s.r, d: s.d, t: s.t, rpe: null, done: false }));
    save(w); S.open = w.id; render();
  }

  /* csere: ugyanott, ugyanannyi sorozat (típus, ismétlési tartomány marad), a súly az új gyakorlat múltkorijából */
  function replaceEx(w, key, nx) {
    const last = lastSets(nx, w.start), kk = (x) => (x.k === 'warmup' ? 'w' : 'n'), cnt = {};
    const tr = exTrack(nx);
    w.sets.forEach((s) => {
      if (bkey(s) !== key) return;
      const c = cnt[kk(s)] = (cnt[kk(s)] || 0) + 1; const p = last.filter((x) => kk(x) === kk(s))[c - 1] || {};
      s.ex = nx; s.done = false; s.r = null; s.rpe = null;
      s.w = tr === 'sulyism' || tr === 'ism' ? (p.w ?? null) : null; s.d = p.d ?? null; s.t = p.t ?? null;
    });
    /* a blokk kulcsa a kézzel hozzáadott gyakorlatnál a gyakorlattól függ: a pihenő átkerül, a régi jegyzet nem */
    const nk = w.sets.find((s) => s.ex === nx && (s.b != null ? 'b' + s.b === key : true)); const newKey = nk ? bkey(nk) : key;
    if (w.bm && w.bm[key]) { const m = Object.assign({}, w.bm[key], { note: '' }); delete w.bm[key]; w.bm[newKey] = m; }
    save(w); renderWorkout(); toast('Csere: ' + exName(nx));
  }
  function addExercise(ex) {
    const w = S.docs.get(S.open); const last = lastSets(ex, w.start).filter((s) => s.k !== 'warmup');
    const n = Math.max(1, Math.min(last.length, 5));
    for (let i = 0; i < n; i++) { const p = last[i] || {}; w.sets.push({ ex, k: 'normal', w: p.w ?? null, r: p.r ?? null, d: p.d ?? null, t: p.t ?? null, rpe: null, done: false }); }
    save(w); renderWorkout();
  }

  /* ---------- lapok (alulról felcsúszó) */
  function sheet(title, inner, onClick) {
    const m = document.createElement('div'); m.className = 'modal';
    m.innerHTML = `<div class="pane" role="dialog" aria-label="${esc(title)}"><div class="pane-h"><button class="btn" data-close>Mégse</button><b>${esc(title)}</b><span style="width:72px"></span></div>${inner}</div>`;
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) { m.remove(); return; } if (onClick) onClick(e, m); });
    document.body.appendChild(m); return m;
  }
  function actionSheet(title, items) {
    sheet(title, `<div class="pane-b"><div class="list">${items.map((x, i) => `<button class="row ${x.danger ? '' : 'primary-row'}" data-k="${i}" style="${x.danger ? 'color:var(--danger);font-weight:600' : ''}">${esc(x.label)}</button>`).join('')}</div></div>`,
      (e, m) => { const b = e.target.closest('[data-k]'); if (b) { m.remove(); items[+b.dataset.k].run(); } });
  }

  function picker(onPick = addExercise, title = 'Gyakorlat') {
    let muscle = '';
    const m = sheet(title, `<div class="search"><input type="search" placeholder="Keresés" data-q autocomplete="off" autocorrect="off" enterkeyhint="search"></div>
      <div class="chips"><button class="chip" data-m="" aria-pressed="true">Mind</button>${Object.entries(MUSCLE).map(([k, l]) => `<button class="chip" data-m="${k}" aria-pressed="false">${esc(l)}</button>`).join('')}</div>
      <div class="pane-b"><div class="list" data-res></div></div>`, (e, mm) => {
      const c = e.target.closest('[data-m]'); if (c) { muscle = c.dataset.m; mm.querySelectorAll('[data-m]').forEach((x) => x.setAttribute('aria-pressed', String(x === c))); draw(); return; }
      const r = e.target.closest('[data-ex]'); if (r) { mm.remove(); onPick(r.dataset.ex); }
    });
    const q = $('[data-q]', m);
    function draw() {
      const s = fold(q.value);
      const l = S.lib.filter((e) => (!muscle || e.primary === muscle || (e.secondary || []).includes(muscle)) && (!s || fold(e.name).includes(s) || (e.hevy || []).some((h) => fold(h).includes(s))));
      $('[data-res]', m).innerHTML = l.length ? l.map((e) => `<button class="row" data-ex="${esc(e.id)}">${thumb(e.id, 'thumb sm')}<div class="grow"><div>${esc(e.name)}</div><div class="s" style="font-size:14px">${esc((MUSCLE[e.primary] || '') + ' · ' + (EQUIP[e.equipment] || ''))}</div></div></button>`).join('') : '<p class="note" style="padding:16px">Nincs találat.</p>';
    }
    q.addEventListener('input', draw); draw();
  }

  /* ---------- események */
  app.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab],[data-act]'); if (!t || t.disabled) return;
    if (t.dataset.tab) { S.tab = t.dataset.tab; S.view = null; render();  return; }
    const a = t.dataset.act, w = S.open ? S.docs.get(S.open) : null, i = t.dataset.i != null ? +t.dataset.i : -1;
    switch (a) {
      case 'new': newWorkout(null); break;
      case 'resume': S.open = active().id; render(); break;
      case 'repeat': newWorkout(S.docs.get(t.dataset.id)); break;
      case 'routine': startRoutine(S.docs.get(t.dataset.id)); break;
      case 'detail': S.view = t.dataset.id; render();  break;
      case 'back': S.view = null; render(); break;
      case 'del-workout': actionSheet('Törlöd ezt az edzést?', [{ label: 'Edzés törlése', danger: true, run: () => { const d = S.docs.get(t.dataset.id); d.deleted = true; save(d); S.view = null; render(); } }]); break;
      case 'import': $('[data-file]').click(); break;
      case 'pick': picker(); break;
      case 'recog': case 'm-rec': recognize(); break;
      case 'm-new': machineSheet(null); break;
      case 'm-edit': machineSheet(S.docs.get(t.dataset.id)); break;
      case 'exgif': { const ex = t.dataset.ex, e = S.byId.get(ex) || {}, u = exImg(ex);
        sheet(exName(ex), `<div class="pane-b"><div class="gifbig">${u ? `<img src="${esc(u)}" alt="${esc(exName(ex))} – mozgás">` : `<p class="note">Ehhez a gyakorlathoz nincs kép.</p>`}</div><p class="note">${esc([MUSCLE[e.primary], ...(e.secondary || []).map((m) => MUSCLE[m])].filter(Boolean).join(' · '))}${e.equipment ? ' · ' + esc(EQUIP[e.equipment]) : ''}</p></div>`); break; }
      case 'timer': unlockAudio(); actionSheet('Pihenőidő indítása', [60, 90, 120, 150, 180, 240].map((v) => ({ label: restLabel(v), run: () => startRest(v) })).concat(S.rest ? [{ label: 'Pihenő leállítása', danger: true, run: stopRest }] : [])); break;
      case 'exrest': { const key = t.dataset.key; const s0 = w.sets.find((s) => bkey(s) === key); const ex = s0.ex; const cur = restOf(w, s0);
        /* a beállítás a gyakorlaté (a következő edzéseken is), és erre az edzésre a blokké */
        actionSheet('Pihenőidő – ' + exName(ex), [0, 30, 60, 90, 105, 120, 135, 150, 180, 240, 300].map((v) => ({ label: restLabel(v) + (v === cur ? ' ✓' : ''), run: () => { const d = exSet(ex); d.rest = v; save(d); w.bm = w.bm || {}; w.bm[key] = Object.assign({}, w.bm[key], { rest: v }); save(w); renderWorkout(); } }))); break; }
      case 'exnote': { const key = t.dataset.key; const ex = w.sets.find((s) => bkey(s) === key).ex; const d = exSet(ex); const cur = d.note || bmeta(w, key).note || '';
        const m = sheet('Jegyzet – ' + exName(ex), `<div class="pane-b"><textarea class="note-in" rows="4" placeholder="Pl. ülésmagasság 4, lassú leengedés. A következő edzéseken is itt lesz." data-note>${esc(cur)}</textarea><button class="btn solid" style="width:100%;margin-top:10px" data-save>Mentés</button></div>`,
          (e2, mm) => { if (e2.target.closest('[data-save]')) { d.note = $('[data-note]', mm).value.trim(); save(d); mm.remove(); renderWorkout(); } });
        setTimeout(() => $('[data-note]', m).focus(), 50); break; }
      case 'addset': { const key = t.dataset.key; const l = w.sets.filter((s) => bkey(s) === key).slice(-1)[0]; const at = w.sets.map(bkey).lastIndexOf(key) + 1; w.sets.splice(at, 0, { ex: l.ex, b: l.b, k: 'normal', w: l.w ?? null, r: l.r ?? null, rmin: l.rmin ?? null, rmax: l.rmax ?? null, d: l.d ?? null, t: l.t ?? null, rpe: null, done: false }); save(w); renderWorkout(); break; }
      case 'done': { const s = w.sets[i]; s.done = !s.done; if (s.done) { askPush(); unlockAudio(); }
        if (s.done) { /* üres mező → a javasolt érték (múltkori, ennek híján a tartomány alja / a rutin súlya) */
          const key = bkey(s), kk = (x) => (x.k === 'warmup' ? 'w' : 'n'); const nth = w.sets.slice(0, i + 1).filter((x) => bkey(x) === key && kk(x) === kk(s)).length;
          const p = lastSets(s.ex, w.start).filter((x) => kk(x) === kk(s))[nth - 1] || {};
          if (s.w == null && p.w != null) s.w = p.w; if (s.r == null) s.r = p.r ?? s.rmin ?? null; if (s.d == null && p.d != null) s.d = p.d; if (s.t == null && p.t != null) s.t = p.t;
        } save(w); renderWorkout(); if (s.done) startRest(restOf(w, s)); if (navigator.vibrate) navigator.vibrate(10); break; }
      case 'kind': actionSheet('Sorozat típusa', [['normal', 'Normál'], ['warmup', 'Bemelegítő'], ['dropset', 'Drop'], ['failure', 'Bukásig']].map(([k, l]) => ({ label: l, run: () => { w.sets[i].k = k; save(w); renderWorkout(); } })).concat([{ label: 'Sorozat törlése', danger: true, run: () => { w.sets.splice(i, 1); save(w); renderWorkout(); } }])); break;
      case 'exmenu': { const key = t.dataset.key; actionSheet(exName(w.sets.find((s) => bkey(s) === key).ex), [{ label: 'Gyakorlat cseréje', run: () => picker((nx) => replaceEx(w, key, nx), 'Csere erre') }, { label: 'Gyakorlat törlése az edzésből', danger: true, run: () => { w.sets = w.sets.filter((s) => bkey(s) !== key); save(w); renderWorkout(); } }]); break; }
      case 'wmenu': actionSheet('Edzés', [{ label: 'Bezárás (folytatom később)', run: () => { S.open = null; stopRest(); render(); } }, { label: 'Edzés elvetése', danger: true, run: () => { w.deleted = true; save(w); S.open = null; stopRest(); render(); } }]); break;
      case 'finish': if (!w.sets.some((x) => x.done)) { actionSheet('Még nincs kipipált sorozat – nincs mit menteni.', [{ label: 'Folytatom', run: () => {} }, { label: 'Edzés elvetése', danger: true, run: () => { w.deleted = true; save(w); S.open = null; stopRest(); render(); } }]); break; }
        actionSheet('Befejezed az edzést? A kipipálatlan sorozatok nem kerülnek mentésre.', [{ label: 'Befejezés és mentés', run: () => { w.sets = w.sets.filter((s) => s.done); w.end = now(); save(w); S.open = null; stopRest(); S.tab = 'elozmeny'; S.view = w.id; render(); sync(); } }]); break;
    }
  });
  document.body.addEventListener('click', (e) => {
    const t = e.target.closest('.rest [data-act="rest"]'); if (!t) return;
    const d = +t.dataset.d; if (!d) { stopRest(); return; }
    S.rest.end = Math.max(now() + 1000, S.rest.end + d * 1000); S.rest.len = Math.max(S.rest.len, (S.rest.end - now()) / 1000); schedPush();
  });
  app.addEventListener('input', (e) => {
    const el = e.target; const w = S.open ? S.docs.get(S.open) : null; if (!w) return;
    if (el.matches('[data-title]')) { w.title = el.value.trim() || 'Edzés'; save(w); return; }
    if (el.dataset.f) { const s = w.sets[+el.dataset.i]; const v = parseNum(el.value); const f = el.dataset.f; s[f] = f === 't' ? parseTime(el.value) : f === 'r' ? (v == null ? null : Math.round(v)) : v; save(w); updSum(w); }
  });
  app.addEventListener('change', async (e) => {
    if (!e.target.matches('[data-file]')) return;
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try { const r = importHevy(await file.text()); render(); toast(`${r.added} edzés betöltve` + (r.skipped ? `, ${r.skipped} már megvolt` : '') + (r.newEx ? `, ${r.newEx} új gyakorlat` : '') + '.'); sync(); }
    catch (err) { toast(err.message === 'notHevy' ? 'Ez nem Hevy-export (Hevy: Profil → Beállítások → Adatok exportálása → CSV).' : 'A fájl nem olvasható.'); }
  });
  /* Enter a számmezőben: következő mező */
  app.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('input')) return;
    e.preventDefault(); const all = [...app.querySelectorAll('input')]; const n = all[all.indexOf(e.target) + 1]; if (n) n.focus(); else e.target.blur();
  });
  /* iOS (kezdőképernyőről): a billentyűzet bezárása után a nézet visszaállítása */
  document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (!a || !/^(INPUT|TEXTAREA)$/.test(a.tagName)) window.scrollTo(0, 0); }, 80));
  window.addEventListener('online', () => sync());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, 60000);

  /* ---------- indulás */
  let BUILTIN = [];
  (async () => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/edzes/sw', { scope: '/edzes/' }).catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    await DB.open();
    (await DB.all()).forEach((d) => S.docs.set(d.id, d));
    S.dirty = new Set((await DB.getMeta('dirty')) || []);
    try { BUILTIN = await (await fetch('/edzes/exercises.json')).json(); } catch (e) { BUILTIN = []; }
    setLib(BUILTIN);
    const a = active(); if (a) S.open = a.id;
    render();
    sync();
  })();
  window.EDZ_TEST = { S, importHevy, parseCSV, hevyDate, lastSets, sync, embed, match, fileImg };
})();
