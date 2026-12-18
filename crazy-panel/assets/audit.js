/* Crazy panel – Eszközök → Napló (v1.46): ki, mikor, mit csinált a panelben. Csak az adminok látják. */
(function () {
	'use strict';
	const C = window.CPX || {};
	if (!C.au || !C.au.on) return;
	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const S = { seq: 0, main: null, f: { who: '', area: '', from: '', to: '', q: '' }, p: 0, data: null, err: '' };
	const AREAS = [['', 'Minden terület'], ['deal', 'Deal-ek'], ['levelezes', 'Levelezés'], ['feladatok', 'Feladatok'], ['elszamolas', 'Elszámolás'], ['tarca', 'Tárca'], ['naptar', 'Naptár'], ['kovetes', 'Követés'], ['stat', 'Statisztikák'], ['rendszer', 'Belépés és beállítások']];
	const AN = {}; AREAS.forEach(a => { AN[a[0]] = a[1]; });

	async function post(action, params) {
		const fd = new FormData();
		fd.append('action', action);
		fd.append('t', C.t);
		Object.keys(params || {}).forEach(k => fd.append(k, params[k]));
		const r = await fetch(C.ajax, { method: 'POST', body: fd, credentials: 'same-origin' });
		let j = null;
		try { j = await r.json(); } catch (e) { throw new Error('Szerverhiba (' + r.status + ')'); }
		if (!j || !j.success) throw new Error((j && j.data && j.data.msg) === 'auth' ? 'Lejárt a belépés – töltsd újra az oldalt.' : ((j && j.data && j.data.msg) || 'Hiba'));
		return j.data;
	}
	function qs() {
		const o = Object.assign({}, S.f);
		Object.keys(o).forEach(k => { if (o[k] === '') delete o[k]; });
		return o;
	}
	function csvUrl() {
		const u = new URLSearchParams(Object.assign({ action: 'cp_audit_csv', t: C.t }, qs()));
		return C.ajax + '?' + u.toString();
	}
	/* a bejegyzés tárgya: deal / levélszál / kártya megnyitása */
	function objLink(o) {
		const m = /^(deal|mail|card):(\d+)$/.exec(o || '');
		if (!m) return '';
		const t = { deal: 'deal megnyitása', mail: 'levél megnyitása', card: 'kártya megnyitása' }[m[1]];
		return ' <a href="#" class="au-go" data-k="' + m[1] + '" data-id="' + m[2] + '">' + t + ' →</a>';
	}
	function go(k, id) {
		if (k === 'deal' && window.CPCrm && window.CPCrm.open) { window.CPCrm.open(id); return; }
		if (k === 'mail' && window.CPMail && window.CPMail.open) { window.CPMail.open(id); return; }
		if (k === 'card' && window.CPNotify && window.CPNotify.go) { window.CPNotify.go('feladatok:' + id); return; }
		/* v2.9.60 (P3): a Feladatok modul igény szerint töltődik */
		if (k === 'card' && (window.CPKanban || (window.CPXHas && window.CPXHas('kanban')))) { if (window.CPXGo) window.CPXGo('feladatok'); (window.CPXNeed ? window.CPXNeed('kanban') : Promise.resolve()).then(() => setTimeout(() => { if (window.CPKanban) window.CPKanban.deep(String(id)); }, 60), () => { /* a fül maga mutatja a hibát */ }); }
	}
	function when(s) { return s ? String(s).slice(0, 16).replace(/-/g, '.').replace(' ', '. ') : ''; }

	/* v2.9.88: nézetváltó – Műveletek (a napló) | Panelhasználat (ki mennyi időt töltött a panelben, mikor) */
	/* v2.9.89: saját címek – #naplo = Műveletek, #naplo:hasznalat = Panelhasználat (könyvjelzőzhető, küldhető) */
	/* v2.9.145: #naplo:elemzes = Elemzés */
	const auUrl = m => m === 'use' ? '#naplo:hasznalat' : m === 'an' ? '#naplo:elemzes' : m === 'srv' ? '#naplo:szerver' : m === 'gep' ? '#naplo:szelfigepek' : '#naplo';
	function auHash() { const m = /^#naplo(?::(hasznalat|elemzes|szerver|szelfigepek))?$/.exec(location.hash); return m ? (m[1] === 'hasznalat' ? 'use' : m[1] === 'elemzes' ? 'an' : m[1] === 'szerver' ? 'srv' : m[1] === 'szelfigepek' ? 'gep' : 'log') : null; }
	const segH = () => C.au.full === false ? '' : '<nav class="crm-seg au-seg" aria-label="Nézet"><a href="#naplo" data-mode="log"' + (S.mode !== 'use' && S.mode !== 'an' && S.mode !== 'srv' && S.mode !== 'gep' ? ' class="on" aria-current="page"' : '') + '>Műveletek</a><a href="#naplo:hasznalat" data-mode="use"' + (S.mode === 'use' ? ' class="on" aria-current="page"' : '') + '>Panelhasználat</a><a href="#naplo:elemzes" data-mode="an"' + (S.mode === 'an' ? ' class="on" aria-current="page"' : '') + '>Elemzés</a><a href="#naplo:szerver" data-mode="srv"' + (S.mode === 'srv' ? ' class="on" aria-current="page"' : '') + '>Szerver</a></nav>';
	function nav(mode) {
		S.mode = mode;
		try { localStorage.setItem('cpx_au_mode', mode); } catch (e) { /* privát mód */ }
		if (location.hash !== auUrl(mode)) history.pushState({ cpAu: mode }, '', auUrl(mode));
		if (S.main && S.main.isConnected) view(S.main);
	}
	function bindSeg(main) { main.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); if (S.mode !== b.dataset.mode) nav(b.dataset.mode); })); }
	window.addEventListener('popstate', () => {
		const h = auHash(); if (!h) return;
		if (!(S.main && S.main.isConnected && S.main.querySelector('.au'))) { if (window.CPXGo) { S.force = h; window.CPXGo('naplo'); } return; }
		if (h !== S.mode) { S.mode = h; view(S.main); }
	});
	async function view(main) {
		/* v2.9.219: a Naplóra kattintva a Panelhasználat mindig a mai nappal nyílik (a fülön belüli váltás megtartja a választást) */
		if (S.main !== main || !main.querySelector('.au')) { U.pre = 'ma'; U.from = ''; U.to = ''; }
		S.main = main;
		const h = S.force || auHash(); S.force = null;
		if (h) S.mode = h;
		/* 2026-12-03: a Szelfigépek önálló menüpont (Eszközök) – a régi #naplo:szelfigepek link oda visz */
		if (h === 'gep' || C.au.full === false) { if (window.CPXGo) { history.replaceState(history.state, '', '#szelfigepek'); window.CPXGo('szelfigepek'); return; } }
		if (S.mode === 'gep') S.mode = 'log'; /* v2.9.404: csak „Szelfigép-naplók” joga van – csak ez a nézet */
		if (!S.mode) { try { S.mode = localStorage.getItem('cpx_au_mode') || 'log'; } catch (e) { S.mode = 'log'; } }
		if (location.hash !== auUrl(S.mode) && /^#naplo(:|$)/.test(location.hash || '#naplo')) history.replaceState(history.state, '', auUrl(S.mode));
		if (S.mode === 'use') { useView(main); return; }
		if (S.mode === 'an') { anView(main); return; }
		if (S.mode === 'srv') { srvView(main); return; }
		if (S.mode === 'gep') { gView(main); return; }
		main.innerHTML = '<div class="au"><div class="au-head"><div class="au-ht"><h2>Napló</h2>' + segH() + '</div><p>Ki, mikor, mit csinált a panelben: deal-ek, levelezés, feladatok, elszámolás, tárca, be- és kilépés. Csak az adminok látják; a bejegyzéseket nem lehet módosítani, 2 év után törlődnek.</p></div>' +
			'<div class="au-f"><select data-f="who"><option value="">Mindenki</option></select><select data-f="area">' + AREAS.map(a => '<option value="' + a[0] + '">' + a[1] + '</option>').join('') + '</select>' +
			'<label>Ettől <input type="date" data-f="from"></label><label>Eddig <input type="date" data-f="to"></label><input type="search" data-f="q" placeholder="Keresés (pl. deal neve)…">' +
			'<a class="cpx-btn ghost au-csv" href="#" download>CSV letöltése</a></div><div class="au-box"><div class="cpx-muted">Betöltés…</div></div></div>';
		main.querySelectorAll('[data-f]').forEach(el => {
			el.value = S.f[el.dataset.f];
			let tm = null;
			el.addEventListener(el.tagName === 'INPUT' && el.type === 'search' ? 'input' : 'change', () => {
				clearTimeout(tm);
				tm = setTimeout(() => { S.f[el.dataset.f] = el.value.trim(); S.p = 0; load(); }, el.type === 'search' ? 350 : 0);
			});
		});
		main.querySelector('.au-csv').addEventListener('click', e => { e.currentTarget.href = csvUrl(); });
		bindSeg(main);
		await load();
	}

	/* ------------------------------------------------------------ v2.9.88: Panelhasználat */
	const pad2 = n => String(n).padStart(2, '0');
	const ymd = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
	const hm = m => pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
	const dur = m => { m = Number(m) || 0; if (!m) return '–'; const h = Math.floor(m / 60); return (h ? h + ' ó ' : '') + pad2(m % 60) + ' p'; };
	const DOW = ['V', 'H', 'K', 'Sze', 'Cs', 'P', 'Szo'];
	const dLabel = s => { const d = new Date(s + 'T12:00:00'); return s.slice(5).replace('-', '.') + '. ' + DOW[d.getDay()]; };
	function presets() {
		const t = new Date(); t.setHours(12, 0, 0, 0);
		const mon = new Date(t); mon.setDate(t.getDate() - ((t.getDay() + 6) % 7));
		const pm = new Date(mon); pm.setDate(mon.getDate() - 7); const ps = new Date(mon); ps.setDate(mon.getDate() - 1);
		const m1 = new Date(t.getFullYear(), t.getMonth(), 1, 12), lm1 = new Date(t.getFullYear(), t.getMonth() - 1, 1, 12), lme = new Date(t.getFullYear(), t.getMonth(), 0, 12);
		return [['ma', 'Ma', ymd(t), ymd(t)], ['het', 'Ez a hét', ymd(mon), ymd(t)], ['eh', 'Előző hét', ymd(pm), ymd(ps)], ['ho', 'Ez a hónap', ymd(m1), ymd(t)], ['eho', 'Előző hónap', ymd(lm1), ymd(lme)]];
	}
	/* v2.9.93: fülnév a panel menüjéből (ami ott nincs, annak a kulcsa) */
	const TABN = { mail: 'Levelezés', deals: 'Deal-ek', feladatok: 'Feladatok', naptar: 'Naptár', kapcsolatok: 'Kapcsolatok', elszamolas: 'Elszámolás', tarca: 'Tárca', naplo: 'Napló', stat: 'Statisztikák', kezdolap: 'Kezdőlap', kezelok: 'Kezelők', munkanaplo: 'Munkanapló' };
	const tabName = k => { if (!k) return 'Fül nélkül (frissítés előtt)'; const b = document.querySelector('.cpx-tabs [data-tab="' + k + '"] span'); return (b && b.textContent.trim()) || TABN[k] || k; };
	const doingH = u => { const g = u.doing; if (!g) return ''; return '<span class="au-do">' + (g.st === 'reply' ? '✍ levelet ír · ' : '') + esc(tabName(g.tab)) + (g.o ? ' · ' + objA(g) : '') + '</span>'; };
	const objA = g => { const m = /^(mail|deal):(\d+)$/.exec(g.o || ''); return m ? '<a href="#" class="au-go" data-k="' + m[1] + '" data-id="' + m[2] + '">' + esc(g.ol) + '</a>' : esc(g.ol || ''); };
	const U = { pre: 'ma', from: '', to: '', uid: 0, d: null, seq: 0, err: '', ms: [] };
	/* v2.9.135: több ember összevetése (a kijelölés megmarad ezen a gépen) */
	try { U.ms = JSON.parse(localStorage.getItem('cpx_au_ms') || '[]').map(Number).filter(Boolean).slice(0, 8); } catch (e) { U.ms = []; }
	const msSave = () => { try { localStorage.setItem('cpx_au_ms', JSON.stringify(U.ms)); } catch (e) { /* privát mód */ } };
	function useView(main) {
		if (!U.from) { const p = presets().find(x => x[0] === U.pre); U.from = p[2]; U.to = p[3]; }
		main.innerHTML = '<div class="au"><div class="au-head"><div class="au-ht"><h2>Napló</h2>' + segH() + '</div><p>Ki mennyi időt töltött a panelben, és mikor. <b>Aktív</b>: dolgozott a panelben (egér, billentyű, görgetés, érintés). <b>Nyitva</b>: a panel látható ablakban volt. Csak a személyes fiókokat méri, és csak az adminok látják; a percenkénti részletek 90 napig, a napi összesítők 2 évig maradnak meg.</p></div>' +
			'<div class="au-f"><div class="crm-seg au-pre">' + presets().map(p => '<button type="button" data-pre="' + p[0] + '" class="' + (U.pre === p[0] ? 'on' : '') + '">' + p[1] + '</button>').join('') + '</div>' +
			'<label>Ettől <input type="date" data-uf="from" value="' + U.from + '"></label><label>Eddig <input type="date" data-uf="to" value="' + U.to + '"></label></div><div class="au-box"><div class="cpx-muted">Betöltés…</div></div></div>';
		bindSeg(main);
		main.querySelectorAll('[data-pre]').forEach(b => b.addEventListener('click', () => { const p = presets().find(x => x[0] === b.dataset.pre); U.pre = p[0]; U.from = p[2]; U.to = p[3]; useView(main); }));
		main.querySelectorAll('[data-uf]').forEach(i => i.addEventListener('change', () => { if (!i.value) return; U[i.dataset.uf] = i.value; U.pre = ''; main.querySelectorAll('[data-pre]').forEach(b => b.classList.remove('on')); useLoad(); }));
		useLoad();
	}
	async function useLoad() {
		const main = S.main; if (!main || !main.isConnected || S.mode !== 'use') return;
		const box = main.querySelector('.au-box'); const my = ++U.seq;
		let r;
		try { r = await post('cp_us_stats', { from: U.from, to: U.to, uid: U.uid || '', uids: U.ms.join(',') }); } catch (e) { if (my !== U.seq) return; U.err = e.message; box.innerHTML = '<div class="cpx-empty err">' + esc(e.message) + '</div>'; return; }
		if (my !== U.seq || !main.isConnected) return;
		U.err = ''; U.d = r; U.uid = r.uid;
		const any = r.users.some(u => u.open);
		const sel = r.users.find(u => u.id === r.uid);
		/* 12-16: heti nézettől felfelé: aktív idő a munkanapok (H–P) számával osztva – a ma utáni napok nem számítanak */
		const wd = (() => { const a = new Date(U.from + 'T12:00:00'), t = new Date(); t.setHours(12, 0, 0, 0); let b = new Date(U.to + 'T12:00:00'); if (b > t) b = t; let n = 0; for (const d = new Date(a); d <= b; d.setDate(d.getDate() + 1)) { const w = d.getDay(); if (w && w < 6) n++; } return n; })();
		const wdOn = ['het', 'eh', 'ho', 'eho'].includes(U.pre) || (new Date(U.to) - new Date(U.from)) / 864e5 >= 6;
		box.innerHTML = '<div class="au-tw"><table class="au-t au-ut"><thead><tr><th>Ki</th><th class="r">Aktív</th><th class="r">Nyitva</th><th class="r">Napok</th><th class="r">Aktív / nap</th>' + (wdOn ? '<th class="r" title="Az aktív idő osztva az időszak munkanapjaival (hétfő–péntek, ' + wd + ' nap)">Aktív / munkanap</th>' : '') + '<th>Utoljára</th><th>Most</th></tr></thead><tbody>' +
			r.users.map(u => '<tr data-u="' + u.id + '" class="' + (u.id === r.uid ? 'on' : '') + (u.open ? '' : ' nil') + '" tabindex="0"><td class="au-who"><input type="checkbox" class="au-ck" data-ck="' + u.id + '"' + (U.ms.includes(u.id) ? ' checked' : '') + ' title="Kijelölés az összevetéshez (ki mikor kezdett és fejezett be)" aria-label="' + esc(u.n) + ' kijelölése az összevetéshez">' + (u.now ? '<i class="au-live" title="Most a panelben"></i>' : '') + esc(u.n) + (u.now && u.doing ? '<small class="au-dom">' + doingH(u) + '</small>' : '') + '</td><td class="r"><b>' + dur(u.act) + '</b></td><td class="r">' + dur(u.open) + '</td><td class="r">' + (u.days || '–') + '</td><td class="r">' + (u.days ? dur(Math.round(u.act / u.days)) : '–') + '</td>' + (wdOn ? '<td class="r">' + (wd && u.act ? dur(Math.round(u.act / wd)) : '–') + '</td>' : '') + '<td class="au-at">' + (u.now ? 'most a panelben' : esc(when(u.last))) + '</td><td class="au-dc">' + (u.now ? doingH(u) : '') + '</td></tr>').join('') + '</tbody></table></div>' +
			(!any ? '<p class="cpx-muted">Ebben az időszakban még nincs adat. A mérés a 2.9.88-as frissítéssel indult; ettől kezdve minden személyes fiók panelhasználata ide kerül.</p>' : '') +
			cmpH(r) +
			(sel ? '<h3 class="au-h3">' + esc(sel.n) + ' – napi idővonal' + (U.from < r.detail_from ? ' <small>(a 90 napnál régebbi napoknál csak az összesítő van meg)</small>' : '') + '</h3>' +
				(r.days.length ? (R1 => '<div class="au-tl"><div class="au-tlh"><span></span>' + axH(R1) + '<span></span></div>' +
					r.days.map(d => '<div class="au-tlr"><span class="au-dl">' + dLabel(d.d) + '<small>' + hm(d.first) + '–' + hm(d.last) + '</small></span>' + barH(d, R1) + '<span class="au-tn"><b>' + dur(d.act) + '</b><small>' + dur(d.open) + ' nyitva</small></span></div>').join('') +
					'<div class="au-lg"><span><i class="a2"></i>aktív</span><span><i class="a1"></i>nyitva, de nem dolgozott benne</span><span class="au-lgh">Vidd az egeret a sávra: mikor, mit csinált</span></div></div>')(rng(r.days)) : '<p class="cpx-muted">Ebben az időszakban nem használta a panelt.</p>') +
				/* v2.9.93: mire ment az idő – fülenként, és a legtöbb időt kapott levélszálak / deal-ek */
				(r.tabs && r.tabs.some(x => x.tab) ? (() => { const mx = Math.max(...r.tabs.map(x => x.n)); return '<h3 class="au-h3">Mire ment az idő</h3><div class="au-tl au-br">' + r.tabs.map(x => '<div class="au-brr"><span class="au-brl">' + esc(tabName(x.tab)) + '</span><div class="au-brb"><i class="a1" style="width:' + (x.n / mx * 100) + '%"></i><i class="a2" style="width:' + (x.a / mx * 100) + '%"></i></div><span class="au-tn"><b>' + dur(x.a) + '</b><small>' + dur(x.n) + ' nyitva</small></span></div>').join('') +
					(r.objs && r.objs.length ? '<div class="au-obj"><b>Legtöbbet ezekkel foglalkozott</b>' + r.objs.map(o => '<div class="au-objr"><span>' + (o.o.indexOf('mail:') === 0 ? '✉ ' : '$ ') + objA(o) + '</span><span class="au-tn">' + dur(o.a || o.n) + '</span></div>').join('') + '</div>' : '') +
					'<p class="au-cpn">A fülenkénti bontás a 2.9.93-as frissítéstől mért percekből készül (a percek 90 napig maradnak meg).</p></div>'; })() : '') : '');
		box.querySelectorAll('.au-go').forEach(a => a.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); go(a.dataset.k, Number(a.dataset.id)); }));
		box.querySelectorAll('[data-ck]').forEach(c => { c.addEventListener('click', e => e.stopPropagation()); c.addEventListener('keydown', e => e.stopPropagation()); c.addEventListener('change', () => { const id = Number(c.dataset.ck); U.ms = U.ms.filter(x => x !== id); if (c.checked) U.ms.push(id); U.ms = U.ms.slice(-8); msSave(); useLoad(); }); });
		const cx = box.querySelector('[data-cmpx]'); if (cx) cx.addEventListener('click', () => { U.ms = []; msSave(); useLoad(); });
		box.querySelectorAll('[data-u]').forEach(tr => { const go = () => { U.uid = Number(tr.dataset.u); useLoad(); }; tr.addEventListener('click', go); tr.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }); });
	}
	/* v2.9.135: összevetés – naponként egymás alatt a kijelöltek: kezdés–befejezés, idővonal, aktív idő */
	function cmpH(r) {
		const M = r.multi || [];
		if (U.ms.length === 1) return '<p class="au-cmph">Jelölj ki még legalább egy embert (☐ a nevük előtt) az összevetéshez.</p>';
		if (M.length < 2) return '';
		const dd = Array.from(new Set([].concat(...M.map(p => p.days.map(d => d.d))))).sort().reverse();
		const tot = p => p.days.reduce((a, d) => a + d.act, 0);
		const RC = rng([].concat(...M.map(p => p.days)));
		return '<h3 class="au-h3">Összevetés – ' + M.map(p => esc(p.n)).join(', ') + ' <button type="button" class="au-cmpx" data-cmpx>Kijelölés törlése</button></h3>' +
			'<div class="au-tl au-cmp"><div class="au-tlh"><span></span>' + axH(RC) + '<span></span></div>' +
			(dd.length ? dd.map(day => '<div class="au-cday">' + dLabel(day) + '</div>' + M.map(p => { const d = p.days.find(x => x.d === day); return '<div class="au-tlr au-cr' + (d ? '' : ' nil') + '"><span class="au-dl">' + esc(p.n) + '<small>' + (d ? hm(d.first) + '–' + hm(d.last) : 'nem dolgozott') + '</small></span>' + (d ? barH(d, RC) : '<div class="au-bar" style="--hw:' + (6000 / (RC.b - RC.a)) + '%"></div>') + '<span class="au-tn">' + (d ? '<b>' + dur(d.act) + '</b><small>' + dur(d.open) + ' nyitva</small>' : '') + '</span></div>'; }).join('')).join('') : '<p class="cpx-muted">Ebben az időszakban egyikük sem használta a panelt.</p>') +
			/* v2.9.252: a kijelöltek összesített munkaideje (aktív + nyitva), a nevenkénti sorok előtt */
			'<div class="au-csum"><span class="au-ctot"><b>Összesen (' + M.length + ' fő)</b> ' + dur(M.reduce((a, p) => a + tot(p), 0)) + ' aktív · ' + dur(M.reduce((a, p) => a + p.days.reduce((b, d) => b + (Number(d.open) || 0), 0), 0)) + ' nyitva</span>' +
			M.map(p => '<span><b>' + esc(p.n) + '</b> ' + dur(tot(p)) + ' aktív · ' + p.days.length + ' nap</span>').join('') + '</div>' +
			'<div class="au-lg"><span><i class="a2"></i>aktív</span><span><i class="a1"></i>nyitva, de nem dolgozott benne</span><span class="au-lgh">Vidd az egeret a sávra: mikor, mit csinált</span></div></div>';
	}
	/* ------------------------------------------------------------ v2.9.145: Elemzés – üzleti és működési számok */
	const A = { pre: 'n90', from: '', to: '', d: null, seq: 0, err: '' };
	const nf = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
	const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
	const mins = m => m == null ? '–' : m < 60 ? Math.round(m) + ' perc' : m < 1440 ? (Math.round(m / 6) / 10).toString().replace('.', ',') + ' óra' : (Math.round(m / 144) / 10).toString().replace('.', ',') + ' nap';
	function anPresets() {
		const t = new Date(); t.setHours(12, 0, 0, 0); const back = n => { const d = new Date(t); d.setDate(d.getDate() - n); return ymd(d); };
		return [['n30', 'Utolsó 30 nap', back(29), ymd(t)], ['n90', 'Utolsó 90 nap', back(89), ymd(t)], ['n180', 'Fél év', back(179), ymd(t)], ['n365', 'Egy év', back(364), ymd(t)]];
	}
	function anView(main) {
		if (!A.from) { const p = anPresets().find(x => x[0] === A.pre); A.from = p[2]; A.to = p[3]; }
		main.innerHTML = '<div class="au an"><div class="au-head"><div class="au-ht"><h2>Napló</h2>' + segH() + '</div><p>Üzleti és működési számok a deal-ekből, a levelekből és a panelhasználatból – hol nyerünk, hol veszítünk, hol megy el az idő. Csak az adminok látják.</p></div>' +
			'<div class="au-f"><div class="crm-seg au-pre">' + anPresets().map(p => '<button type="button" data-apre="' + p[0] + '" class="' + (A.pre === p[0] ? 'on' : '') + '">' + p[1] + '</button>').join('') + '</div>' +
			'<label>Ettől <input type="date" data-af="from" value="' + A.from + '"></label><label>Eddig <input type="date" data-af="to" value="' + A.to + '"></label></div><div class="au-box"><div class="cpx-muted">Számolás…</div></div></div>';
		bindSeg(main);
		main.querySelectorAll('[data-apre]').forEach(b => b.addEventListener('click', () => { const p = anPresets().find(x => x[0] === b.dataset.apre); A.pre = p[0]; A.from = p[2]; A.to = p[3]; anView(main); }));
		main.querySelectorAll('[data-af]').forEach(i => i.addEventListener('change', () => { if (!i.value) return; A[i.dataset.af] = i.value; A.pre = ''; main.querySelectorAll('[data-apre]').forEach(b => b.classList.remove('on')); anLoad(); }));
		anLoad();
	}
	async function anLoad(fresh) {
		const main = S.main; if (!main || !main.isConnected || S.mode !== 'an') return;
		const box = main.querySelector('.au-box'); const my = ++A.seq;
		let r;
		try { r = await post('cp_an_stats', { from: A.from, to: A.to, fresh: fresh ? 1 : '' }); } catch (e) { if (my !== A.seq) return; A.err = e.message; box.innerHTML = '<div class="cpx-empty err">' + esc(e.message) + '</div>'; return; }
		if (my !== A.seq || !main.isConnected) return;
		A.err = ''; A.d = r;
		box.innerHTML = anWeek(r.week) + anResp(r.resp) + anFunnel(r.funnel) + anUnans(r.unans) + anLoadH(r.load) + anUse(r.use) + anEff(r.eff) + anLost(r.lost) + anRot(r.rot) + anRep(r.rep) + '<p class="an-ft">Számolva: ' + esc(r.at) + ' · 10 percig tárolt eredmény; a ↻ frissítés újraszámol.</p>';
		box.querySelectorAll('.au-go').forEach(a => a.addEventListener('click', e => { e.preventDefault(); go(a.dataset.k, Number(a.dataset.id)); }));
	}

	/* v2.9.389: Szelfigépek – a gépek maguktól küldött hibanaplói (indításkor, hibánál, kérésre), 14 napig */
	const G = { dev: '', open: {}, t: 0 };
	const ago = s => { if (!s) return '–'; const d = Math.max(0, Math.round(Date.now() / 1000 - s)); return d < 90 ? 'most' : d < 3600 ? Math.round(d / 60) + ' perce' : d < 86400 ? Math.round(d / 3600) + ' órája' : Math.round(d / 86400) + ' napja'; };
	const dt = s => { if (!s) return ''; const d = new Date(s * 1000), p = n => String(n).padStart(2, '0'); return p(d.getMonth() + 1) + '.' + p(d.getDate()) + '. ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
	/* v2.9.408: gépenkénti nézet – minden gép egy sáv (állapot, gombok), lenyitva az eseményei (az ismétlődők összevonva) és a teljes napló.
	   10+ gépnél is követhető: elöl a futó, majd a hibás gépek. */
	function gView(main) {
		/* 12-13: flottaáttekintés – állapotkártyák, rendszerállapot, nyomat-grafikon, riasztások; Gépek / Térkép / Lista; jobbra a kiválasztott gép */
		main.innerHTML = '<div class="au gp gx"><div class="gx-head"><div><h2>Szelfigépek</h2><p>A gépek, rendezvények és rendszerek valós idejű állapota</p></div>' +
			'<label class="gx-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" data-gq placeholder="Keresés (gép, rendezvény, helyszín)…" aria-label="Keresés a gépek között"></label>' +
			'<button type="button" class="gx-ib" data-gre title="Frissítés" aria-label="Frissítés"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/></svg></button></div>' +
			'<div class="gx-kpi" data-gkpi role="group" aria-label="Szűrés állapot szerint"></div>' +
			'<div class="gx-row3"><section class="gx-box" data-gsys></section><section class="gx-box" data-gpc></section><section class="gx-box" data-gal></section></div>' +
			'<div class="gx-wrap"><div class="gx-mainc"><div class="gx-bar"><div class="gx-tabs" role="tablist" data-gvt></div><select data-gfs aria-label="Állapot"></select><select data-gfe aria-label="Rendezvény"></select></div><div data-gbody></div></div><aside class="gx-det" data-gdet aria-live="polite"></aside></div>' +
			(C.au.adm ? '<h3 class="gp-h">Expozíció-referencia</h3><div class="gp-keys" data-gxref><p class="cpx-muted">Betöltés…</p></div>' : '') + (C.au.adm ? '<h3 class="gp-h">Gépkulcsok</h3><div class="gp-keys" data-gkeys><p class="cpx-muted">Betöltés…</p></div>' : '') + '</div>';
		bindSeg(main);
		main.querySelector('[data-gre]').addEventListener('click', () => gLoad());
		main.querySelector('[data-gq]').addEventListener('input', e => { G.q = e.target.value.trim().toLowerCase(); clearTimeout(G.qt); G.qt = setTimeout(() => gDraw(main), 150); });
		gLoad();
		if (C.au.adm) { gKeys(main.querySelector('[data-gkeys]')); gXref(main.querySelector('[data-gxref]')); }
		clearInterval(G.t); G.t = setInterval(() => { if (!main.isConnected || S.mode !== 'gep') { clearInterval(G.t); return; } if (!document.hidden && !(window.CPXIdle && window.CPXIdle())) gLoad(true); }, 60000);
	}
	/* 12-11: kézi expozíció után 10 mp-enként frissít (legfeljebb 2 percig), hogy látszódjon, mikor vette át a gép */
	function gEvWatch() { clearInterval(G.evW); let n = 0; G.evW = setInterval(() => { n++; if (n > 12 || S.mode !== 'gep') { clearInterval(G.evW); return; } gLoad(true); }, 10000); }
	/* 12-11: központi expozíció-referencia – egy jó szelfigépes fotó feltöltése; a böngésző méri (a középső rész fényessége, R/G, B/G), minden gép ehhez hasonlít */
	function xrStats(img) {
		const W = 160, H = Math.max(1, Math.round(160 * img.naturalHeight / Math.max(1, img.naturalWidth))), c = document.createElement('canvas'); c.width = W; c.height = H;
		const g = c.getContext('2d'); g.drawImage(img, 0, 0, W, H); const d = g.getImageData(0, 0, W, H).data;
		let ys = 0, yn = 0, R = 0, G = 0, Bb = 0, cn = 0;
		for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; if (x > W * 0.2 && x < W * 0.8 && y > H * 0.15 && y < H * 0.85) { ys += l; yn++; } if (l > 30 && l < 230) { R += d[i]; G += d[i + 1]; Bb += d[i + 2]; cn++; } }
		return { y: Math.round(ys / Math.max(1, yn)), rg: cn ? +(R / Math.max(1, G)).toFixed(3) : 1, bg: cn ? +(Bb / Math.max(1, G)).toFixed(3) : 1 };
	}
	async function gXref(box, op, p) {
		let x; try { x = await post('cp_bdg_xref', Object.assign({ op: op || 'get' }, p || {})); } catch (e) { box.innerHTML = '<p class="cpx-empty err">' + esc(e.message) + '</p>'; return; }
		const r = x.ref;
		box.innerHTML = '<p class="gp-kh">Minden szelfigép ehhez a képhez méri az elkészült fotók fényességét és színét; ha 2 kép egymás után 25%-nál jobban eltér, jelez (és ha a gépen be van kapcsolva, javít). Tölts fel egy jól sikerült, nyers szelfigépes fotót (keret nélkül).</p>' +
			(r ? '<div class="gp-xr">' + (r.th ? '<img src="' + esc(r.th) + '" alt="Referenciakép">' : '') + '<div><b>Fényesség ' + r.y + ' / 255</b><small>színarány R/G ' + r.rg + ' · B/G ' + r.bg + '</small><small>Beállítva: ' + esc(r.at) + (r.by ? ' · ' + esc(r.by) : '') + '</small></div></div>' : '<p class="gp-knote">Még nincs központi referencia – a gépek egy átlagos jó fényességhez (125) mérnek, színt nem ellenőriznek.</p>') +
			'<div class="gp-kadd"><label class="cpx-btn sm">' + (r ? 'Új referenciakép' : 'Referenciakép feltöltése') + '<input type="file" accept="image/jpeg,image/png" data-xrf hidden></label>' + (r ? '<button type="button" class="cpx-btn ghost sm gp-kdel" data-xrdel>Törlés</button>' : '') + '</div><p class="gp-knote" data-xrmsg hidden></p>';
		box.querySelector('[data-xrf]').addEventListener('change', async e => {
			const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
			const m = box.querySelector('[data-xrmsg]'); m.hidden = false; m.textContent = 'Mérés…';
			const url = URL.createObjectURL(f), img = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url; });
			if (!img) { m.textContent = 'A kép nem olvasható.'; return; }
			const st = xrStats(img), c = document.createElement('canvas'), k = Math.min(1, 360 / Math.max(img.naturalWidth, img.naturalHeight)); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
			if (!window.confirm('Ez legyen a központi referencia?\n\nFényesség: ' + st.y + ' / 255\nSzínarány: R/G ' + st.rg + ' · B/G ' + st.bg + '\n\nA gépek 1–2 percen belül átveszik.')) { m.hidden = true; return; }
			gXref(box, 'set', { y: st.y, rg: st.rg, bg: st.bg, th: c.toDataURL('image/jpeg', 0.8) });
		});
		const d = box.querySelector('[data-xrdel]'); if (d) d.addEventListener('click', () => { if (window.confirm('Törlöd a központi referenciát? A gépek utána egy átlagos fényességhez mérnek, a színt nem ellenőrzik.')) gXref(box, 'del'); });
	}
	/* 12-10: gépkulcsok (a WP-admin „Crazy Booth gépek” helyett) – csak admin */
	async function gKeys(box, op, p) {
		let x;
		try { x = await post('cp_bdg_keys', Object.assign({ op: op || 'list' }, p || {})); }
		catch (e) { if (op) { alert(e.message); return; } box.innerHTML = '<p class="cpx-empty err">' + esc(e.message) + '</p>'; return; }
		box.innerHTML = '<p class="gp-kh">Minden szelfigép saját kulcsot kap; a kulcsot a gépen a Beállításokban (F2) kell megadni.</p>' +
			(x.key ? '<div class="gp-knew"><b>' + esc(x.note) + '</b><code>' + esc(x.key) + '</code><button type="button" class="cpx-btn sm" data-kcp="' + esc(x.key) + '">Másolás</button></div>' : x.note ? '<p class="gp-knote">' + esc(x.note) + '</p>' : '') +
			'<div class="gp-kt"><table class="el-t"><thead><tr><th>Gép</th><th>Létrehozva</th><th>Utoljára jelentkezett</th><th>Állapot</th><th>Kulcs</th><th></th></tr></thead><tbody>' +
			(x.list.length ? x.list.map(d => '<tr><td><b>' + esc(d.name) + '</b></td><td>' + esc(d.at) + '</td><td>' + esc(d.seen || '–') + '</td><td>' + (d.off ? '<b class="gp-koff">letiltva</b>' : 'aktív') + '</td>' +
				'<td>' + (d.enc ? '<button type="button" class="cpx-btn ghost sm" data-kshow="' + esc(d.id) + '">Megjelenítés</button><code class="gp-kv" hidden></code>' : '<small class="cpx-muted">nem nézhető vissza</small>') + '</td>' +
				'<td class="gp-ka"><button type="button" class="cpx-btn ghost sm" data-kop="rename" data-id="' + esc(d.id) + '" data-n="' + esc(d.name) + '">Átnevezés</button><button type="button" class="cpx-btn ghost sm" data-kop="toggle" data-id="' + esc(d.id) + '">' + (d.off ? 'Engedélyezés' : 'Letiltás') + '</button><button type="button" class="cpx-btn ghost sm" data-kop="rekey" data-id="' + esc(d.id) + '">Új kulcs</button><button type="button" class="cpx-btn ghost sm gp-kdel" data-kop="del" data-id="' + esc(d.id) + '" data-n="' + esc(d.name) + '">Törlés</button></td></tr>').join('') : '<tr><td colspan="6">Még nincs gép.</td></tr>') +
			'</tbody></table></div><form class="gp-kadd" data-kadd><input name="n" maxlength="60" placeholder="pl. Selfie #6" aria-label="Az új gép neve"><button class="cpx-btn sm">Új gép + kulcs</button></form>';
		box.querySelectorAll('[data-kcp]').forEach(b => b.addEventListener('click', () => { try { navigator.clipboard.writeText(b.dataset.kcp); b.textContent = 'Kimásolva ✓'; } catch (e) { /* */ } }));
		box.querySelectorAll('[data-kshow]').forEach(b => b.addEventListener('click', async () => {
			const c = b.nextElementSibling;
			if (!c.hidden) { c.hidden = true; b.textContent = 'Megjelenítés'; return; }
			try { const r = await post('cp_bdg_keys', { op: 'show', id: b.dataset.kshow }); c.textContent = r.key; c.hidden = false; b.textContent = 'Elrejtés'; } catch (e) { alert(e.message); }
		}));
		box.querySelectorAll('[data-kop]').forEach(b => b.addEventListener('click', () => {
			const o = b.dataset.kop, id = b.dataset.id;
			if (o === 'rename') { const n = window.prompt('A gép új neve:', b.dataset.n); if (!n || !n.trim() || n.trim() === b.dataset.n) return; gKeys(box, o, { id, name: n.trim() }); return; }
			if (o === 'rekey' && !window.confirm('Új kulcsot készítesz ehhez a géphez? A régi kulcs azonnal megszűnik, a gépen az újat kell beírni.')) return;
			if (o === 'del' && !window.confirm('Biztosan törlöd: „' + b.dataset.n + '”? A kulcsa azonnal megszűnik. (A képei a galériában megmaradnak.)')) return;
			gKeys(box, o, { id });
		}));
		box.querySelector('[data-kadd]').addEventListener('submit', e => { e.preventDefault(); const n = e.target.elements.n.value.trim(); if (!n) { e.target.elements.n.focus(); return; } gKeys(box, 'add', { name: n }); });
	}
	const BAD = /hiba|nem |nincs|sikertelen|lejárt|időtúllépés|failed/i;
	/* egy gép eseményei időrendben (újabb elöl), az egymás utáni azonos szövegek összevonva */
	function gEvents(rows) {
		const out = [];
		rows.forEach(x => (x.r || []).slice().reverse().forEach(t => {
			const m = /^(\d\d:\d\d(?::\d\d)?)\s+(.*)$/.exec(String(t)), tm = m ? m[1].slice(0, 5) : dt(x.at).slice(-5), tx = m ? m[2] : String(t), last = out[out.length - 1];
			if (last && last.tx === tx) { last.n++; last.from = tm; } else out.push({ tx, n: 1, to: tm, from: tm, day: dt(x.at).slice(0, 6) });
		}));
		return out;
	}
	/* 2026-12-07: egyszerűsített csempe – frissesség egy verziójelvényben + egy rövid sorban; távparancsok a „Továbbiak” alatt (az „Előző build” megszűnt) */
	const gCmp = (a, b) => { const x = String(a).split('.').map(v => parseInt(v, 10)), y = String(b).split('.').map(v => parseInt(v, 10)); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
	function gFresh(d, r) {
		const ver = String(d.ver || '').split('/')[0];
		const mac = !!(d.rows && d.rows[0] && d.rows[0].m && d.rows[0].m.mac), want = mac && r.shell_new_mac ? r.shell_new_mac : r.shell_new; /* 0.21.0: Mac külön ágon */
		return { ver, shOk: !ver || !want || gCmp(ver, want) >= 0, uiOk: !d.build_new || !d.build || d.build >= d.build_new };
	}
	async function gShotWait(dev, b, t0) {
		const end = Date.now() + 120000;
		while (Date.now() < end) {
			await new Promise(r => setTimeout(r, 4000));
			try { const r = await post('cp_bdg_shot', { dev }); if (r && r.at) { b.disabled = false; b.textContent = t0; gShotView(r); return; } } catch (e) { /* */ }
		}
		b.disabled = false; b.textContent = 'Nem jött kép – fut a gép?';
	}
	async function gShotShow(dev) { try { const r = await post('cp_bdg_shot', { dev }); if (r && r.at) gShotView(r); else window.alert('Nincs képernyőkép (24 óra után törlődik).'); } catch (e) { window.alert(e.message); } }
	function gShotView(r) {
		const o = document.createElement('div'); o.className = 'gp-shot';
		o.innerHTML = '<figure><img alt="A szelfigép képernyője" src="' + esc(r.img) + '"><figcaption>Képernyőkép · ' + esc(dt(r.at)) + ' <button type="button" class="cpx-btn sm">Bezárás</button></figcaption></figure>';
		const close = () => { o.remove(); document.removeEventListener('keydown', key, true); }, key = e => { if (e.key === 'Escape') close(); };
		o.addEventListener('click', e => { if (e.target === o || e.target.closest('button')) close(); }); document.addEventListener('keydown', key, true);
		document.body.appendChild(o);
	}
	async function gLoad(quiet) {
		const main = S.main; if (!main || !main.isConnected || S.mode !== 'gep') return;
		const box = main.querySelector('[data-gcards]');
		let r; try { r = await post('cp_bdg_list', {}); } catch (e) { if (!quiet && box) box.innerHTML = '<div class="cpx-empty err">' + esc(e.message) + '</div>'; return; }
		if (!main.isConnected || S.mode !== 'gep') return;
		const by = {}; r.rows.forEach(x => { const k = x.dev || ('anon:' + x.name); (by[k] = by[k] || []).push(x); });
		const list = r.devs.map(d => Object.assign({}, d, { rows: by[d.id] || [] }));
		Object.keys(by).filter(k => k.indexOf('anon:') === 0).forEach(k => list.push({ id: k, name: by[k][0].name, anon: 1, rows: by[k], beat: 0, seen: by[k][0].at }));
		const hour = r.now - 3600, on = d => d.beat && r.now - d.beat < 190, /* 12-16: 3 kimaradt jelentésig online (100 mp-nél egy hálózati akadás is offline-nak mutatta) */ badN = d => d.rows.filter(x => x.at > hour).reduce((n, x) => n + (x.r || []).filter(t => BAD.test(t)).length, 0);
		list.forEach(d => { d.on = on(d); d.bad = badN(d); d.lastAt = Math.max(d.beat || 0, d.seen || 0, d.rows[0] ? d.rows[0].at : 0); });
		list.sort((a, b) => (b.on - a.on) || (a.on ? String(a.name || '').localeCompare(String(b.name || ''), 'hu', { numeric: true }) : b.lastAt - a.lastAt)); /* 12-11: futó gépek név szerint – ne ugráljanak a csempék frissítéskor */
		G.r = r; G.list = list.filter(d => !d.anon); list.forEach(d => { d.prs = gProbs(d); });
		if (!G.sel || !G.list.some(d => d.id === G.sel)) { const f = G.list.find(d => d.on && d.prs.length) || G.list.find(d => d.on) || G.list[0]; G.sel = f ? f.id : ''; }
		gDraw(main);
	}
	/* a gép mostani hibái: a gép Áttekintéséből (probs) + a jelentésből; az azonos hiba két megfogalmazásban csak egyszer */
	function gProbs(d) {
		const m = (d.rows[0] && d.rows[0].m) || {}, pr = [];
		(d.probs || []).forEach(t => pr.push(t));
		if (d.on && d.cam === false && !pr.some(t => /kamera/i.test(t))) pr.push('Kamera: nincs kép');
		if (d.on && d.bnet === false && !pr.some(t => /internet|net/i.test(t))) pr.push('Nincs internet');
		if (d.on && d.queue > 0 && !pr.some(t => /feltölt/i.test(t))) pr.push('Feltöltésre vár: ' + d.queue + ' kép');
		if (m.keybad || (m.key && m.key !== 'van')) pr.push('Gépkulcs: ' + (m.keybad ? 'a panel nem fogadta el' : 'nincs'));
		if (d.on && d.err && !pr.some(t => t.indexOf(d.err) >= 0)) pr.push(d.err);
		const key = t => String(t).toLowerCase().replace(/[^a-záéíóöőúüű]+/g, '').slice(0, 28), seen = {}, out = [];
		pr.slice().sort((x, y) => y.length - x.length).forEach(t => { const k = key(t); if (!seen[k]) { seen[k] = 1; out.push(t); } });
		return out;
	}
	const GI = {
		prn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5M7 17H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v6H7z"/></svg>',
		cam: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.5"/></svg>',
		net: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 9a14 14 0 0 1 19 0M5.5 12.5a9.5 9.5 0 0 1 13 0M8.6 15.8a5 5 0 0 1 6.8 0"/><circle cx="12" cy="19" r="1.2"/></svg>',
		pap: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h9l3 3v15H6zM14 3v4h4M9 12h6M9 16h6"/></svg>'
	};
	/* 12-13: sematikus gépkép a weboldal fotói alapján – állványos (tálas vakuval), oszlopos (ovális fej), tükrös; a kijelző színe az állapot */
	const gType = d => d.type || (/laptop|\bmac\b|teszt/i.test(d.name) ? 'laptop' : /mirror|tükör/i.test(d.name) ? 'mirror' : /kioszk|kiosk|polcos/i.test(d.name) ? 'kiosk' : /mini/i.test(d.name) ? 'mini' : /stand/i.test(d.name) ? 'pole' : 'tripod');
	const GT = { tripod: 'Állványos', pole: 'Oszlopos', mirror: 'Tükrös', laptop: 'Teszt / laptop', kiosk: 'Kioszk (polcos)', mini: 'Mini (kis fejű)' };
	function gArt(t, k) {
		const sc = { live: '#8B5CF6', idle: '#2F5BD8', warn: '#E8890C', down: '#C9C4BB', off: '#C9C4BB' }[k] || '#C9C4BB', bd = k === 'down' || k === 'off' ? '#8A8F9C' : '#1A1F2B';
		const svg = b => '<svg viewBox="0 0 60 100" aria-hidden="true">' + b + '</svg>';
		if (t === 'pole') return svg('<rect x="16.5" y="5.5" width="27" height="41" rx="13.5" fill="none" stroke="' + sc + '" stroke-width="1.6"/><rect x="18" y="7" width="24" height="38" rx="12" fill="' + bd + '"/><rect x="22" y="16" width="16" height="15" rx="2" fill="' + sc + '"/><circle cx="30" cy="12" r="1.2" fill="#5B6275"/><rect x="28" y="46" width="4" height="44" fill="' + bd + '"/><rect x="29.3" y="58" width="1.4" height="20" rx=".7" fill="' + sc + '"/><ellipse cx="30" cy="93" rx="14" ry="4" fill="' + bd + '"/>');
		if (t === 'mini') return svg('<rect x="17" y="16" width="26" height="24" rx="2.5" fill="' + bd + '"/><rect x="19.5" y="18.5" width="5" height="4" rx=".8" fill="#5B6275"/><rect x="34" y="18" width="6" height="5" rx="1" fill="#5B6275"/><circle cx="37" cy="20.5" r="1.5" fill="#C9CBD6"/><rect x="20" y="25" width="20" height="12.5" rx="1" fill="' + sc + '"/><path d="M30 40 15 98M30 40l15 58M30 40v58" stroke="' + bd + '" stroke-width="2.2" stroke-linecap="round"/>');
		if (t === 'kiosk') return svg('<rect x="14.6" y="3.6" width="30.8" height="32.8" rx="3" fill="none" stroke="' + sc + '" stroke-width="1.3"/><rect x="16" y="5" width="28" height="30" rx="2.2" fill="' + bd + '"/><circle cx="30" cy="11" r="3" fill="#5B6275"/><circle cx="30" cy="11" r="1.3" fill="#C9CBD6"/><rect x="19" y="17" width="22" height="15" rx="1" fill="' + sc + '"/><rect x="27.5" y="36" width="5" height="56" fill="' + bd + '"/><rect x="29.2" y="40" width="1.6" height="48" rx=".8" fill="' + sc + '"/><path d="M11 62h16.5v2.4H13z" fill="' + bd + '"/><rect x="18" y="92" width="24" height="5" rx="2" fill="' + bd + '"/>');
		if (t === 'laptop') return svg('<rect x="9" y="36" width="42" height="28" rx="2.5" fill="' + bd + '"/><rect x="12" y="39" width="36" height="22" rx="1" fill="' + sc + '"/><circle cx="30" cy="37.6" r=".8" fill="#5B6275"/><path d="M4 66h52l-4 5H8z" fill="' + bd + '"/><rect x="25" y="66" width="10" height="1.6" rx=".8" fill="#5B6275"/>');
		if (t === 'mirror') return svg('<circle cx="30" cy="6" r="4" fill="#F3D27A"/><rect x="12" y="11" width="36" height="86" rx="5" fill="' + bd + '"/><rect x="13.6" y="12.6" width="32.8" height="82.8" rx="4" fill="none" stroke="' + sc + '" stroke-width="1.3"/><circle cx="30" cy="18" r="1.3" fill="#5B6275"/><rect x="19" y="25" width="22" height="30" rx="1.5" fill="' + sc + '"/>');
		return svg('<circle cx="30" cy="13" r="10.5" fill="#D9DCE2" stroke="#9AA0AE" stroke-width="1"/><circle cx="30" cy="13" r="4" fill="#F4F5F7"/><path d="M30 24v8" stroke="' + bd + '" stroke-width="1.6"/><rect x="13" y="32" width="34" height="30" rx="4" fill="' + bd + '"/><rect x="17" y="40" width="26" height="18" rx="1.5" fill="' + sc + '"/><circle cx="30" cy="36" r="1.3" fill="#5B6275"/><path d="M30 62 16 98M30 62l14 36M30 62v36" stroke="' + bd + '" stroke-width="2.2" stroke-linecap="round"/>');
	}
	/* állapot a kártyához: kind = live | warn | idle | down | off */
	function gKind(d) { return d.off ? 'off' : !d.on ? 'down' : d.prs.length ? 'warn' : d.title ? 'live' : 'idle'; }
	const GK = { live: 'Rendezvényen', idle: 'Fut', warn: 'Figyelmeztetés', down: 'Nem fut', off: 'Letiltva' };
	function gChecks(d) {
		const has = re => d.prs.some(t => re.test(t)), st = (bad, unk) => !d.on ? 'na' : bad ? 'bad' : unk ? 'na' : 'ok';
		return [
			['prn', 'Nyomtató', st(has(/nyomtat/i), false)],
			['cam', 'Kamera', st(d.cam === false || has(/^kamera:|kamera kapcsolata|nincs (csatlakoztatott )?fényképez|fényképez\S* nem (csatlakozik|válaszol)/i), d.cam == null)], /* 12-14: a „Kamera panel” említése (expozíció-tipp) nem kamerahiba */
			['net', 'Internet', st(d.bnet === false || has(/internet/i), d.bnet == null)]
		];
	}
	/* ikonok (egységes, 1,7-es vonal) */
	const IC = {
		layers: '<path d="m12 3 9 5-9 5-9-5 9-5z"/><path d="m3 13 9 5 9-5"/>', ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>', pause: '<path d="M9 6v12M15 6v12"/>', warn: '<path d="M12 4 2.8 19.5h18.4L12 4z"/><path d="M12 10v4M12 17v.5"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>',
		cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>', pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>', clock: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/>',
		srv: '<rect x="4" y="4" width="16" height="7" rx="1.5"/><rect x="4" y="13" width="16" height="7" rx="1.5"/><path d="M8 7.5h.01M8 16.5h.01"/>', upd: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/>', remote: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
		info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.5"/>', restart: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>', power: '<path d="M12 3v8M7 6.5a7 7 0 1 0 10 0"/>', clearq: '<path d="M4 6h11M4 11h11M4 16h7M15 15l5 5M20 15l-5 5"/>', shot: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M8.5 10l2 2 4-4"/>',
		log: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>', disk: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 14h.01M11 14h6"/>', chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>', temp: '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0z"/>',
		grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>', map: '<path d="m9 4-5 2v14l5-2 6 2 5-2V4l-5 2-6-2z"/><path d="M9 4v14M15 6v14"/>', list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>'
	};
	const ic = (k, c) => '<svg class="gx-i' + (c ? ' ' + c : '') + '" viewBox="0 0 24 24" aria-hidden="true">' + (IC[k] || GI[k] || '') + '</svg>';
	const GKS = { live: 'Rendezvényen', idle: 'Tétlen', warn: 'Figyelmeztetés', down: 'Offline', off: 'Letiltva' };
	const gDur = s => { s = Math.max(0, s | 0); const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? d + ' nap ' + h + ' óra' : h ? h + ' óra ' + m + ' perc' : m + ' perc'; };
	function gFilter(d) {
		const k = gKind(d), f = G.f || 'all', ev = G.fe || '';
		if (f !== 'all' && !(f === 'on' ? d.on : f === 'down' ? k === 'down' || k === 'off' : f === 'ev' ? d.on && !!d.title : k === f)) return false;
		if (ev && d.title !== ev) return false;
		if (G.q && [d.name, d.title, d.loc].join(' ').toLowerCase().indexOf(G.q) < 0) return false;
		return true;
	}
	function gKpi(L) {
		const n = L.length || 1, on = L.filter(d => d.on).length, idle = L.filter(d => gKind(d) === 'idle').length, warn = L.filter(d => gKind(d) === 'warn').length, down = L.filter(d => !d.on).length, evs = new Set(L.filter(d => d.on && d.title).map(d => d.title)).size;
		const K = [['all', 'layers', L.length, 'Összes gép', ''], ['on', 'ok', on, 'Online', Math.round(on / n * 100) + '%'], ['idle', 'pause', idle, 'Tétlen', Math.round(idle / n * 100) + '%'], ['warn', 'warn', warn, 'Figyelmeztetés', Math.round(warn / n * 100) + '%'], ['down', 'x', down, 'Offline', Math.round(down / n * 100) + '%'], ['ev', 'cal', evs, 'Aktív rendezvény', 'ma']];
		return K.map(k => '<button type="button" class="gx-k k-' + k[0] + ((G.f || 'all') === k[0] ? ' on' : '') + '" data-gf="' + k[0] + '" aria-pressed="' + ((G.f || 'all') === k[0]) + '"><span class="gx-kic">' + ic(k[1]) + '</span><span class="gx-kt"><b>' + k[2] + '</b><span>' + k[3] + '</span>' + (k[4] ? '<small>' + k[4] + '</small>' : '') + '</span></button>').join('');
	}
	function gSys(r, L) {
		const on = L.filter(d => d.on), old = on.filter(d => !gFresh(d, r).shOk).length, rc = on.filter(d => gCmp(gFresh(d, r).ver || '0', '0.20.20') >= 0).length;
		const row = (i, t, v, st) => '<li><span class="gx-si ' + st + '">' + ic(i) + '</span><span>' + t + '</span><small>' + v + '</small></li>';
		return '<h3>Rendszer állapot</h3><ul class="gx-sys">' + row('srv', 'Crazy panel szerver', 'Működik', 'ok') + row('upd', 'Frissítések', old ? old + ' gép frissíthető' : 'Naprakész (v' + esc(r.shell_new) + ')', old ? 'warn' : 'ok') +
			row('remote', 'Távvezérlés', rc ? 'Elérhető · ' + rc + ' gépen' : 'Nincs 0.20.20-as gép', rc ? 'ok' : 'warn') + row('bell', 'Értesítések', r.notif === 0 ? 'Kikapcsolva' : 'Aktív', r.notif === 0 ? 'warn' : 'ok') + '</ul>';
	}
	/* nyomatok óránként, összesítve (vonal + terület); halványan a tegnapi ugyanígy */
	function gPrints(r) {
		const D = r.pdays || {}, keys = Object.keys(D).sort(), today = keys.length ? keys[keys.length - 1] : '', day = G.pd && D[G.pd] ? G.pd : today, idx = keys.indexOf(day), prev = idx > 0 ? D[keys[idx - 1]] : null;
		const h = (D[day] || (r.pday && r.pday.h) || Array(24).fill(0)), isToday = day === today && r.pday, upto = isToday ? r.pday.hn : 23;
		const cum = a => { let s = 0; return a.map(v => (s += v)); }, c = cum(h).slice(0, upto + 1), cp = prev ? cum(prev).slice(0, upto + 1) : null, tot = c[c.length - 1] || 0, pt = cp ? cp[cp.length - 1] : 0;
		const mx = Math.max(1, ...c, ...(cp || [0])), W = 300, H = 110, x = i => i / 23 * W, y = v => H - 6 - v / mx * (H - 16);
		const line = a => a.map((v, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1)).join(' ');
		const dl = pt ? Math.round((tot - pt) / pt * 100) : null, lab = k => k === today ? 'Ma' : k === keys[keys.length - 2] ? 'Tegnap' : k.slice(5).replace('-', '.') + '.';
		return '<div class="gx-bh"><h3>Nyomatok</h3>' + (keys.length > 1 ? '<select data-gpd aria-label="Nap">' + keys.slice().reverse().map(k => '<option value="' + k + '"' + (k === day ? ' selected' : '') + '>' + lab(k) + '</option>').join('') + '</select>' : '<span class="gx-chip">Ma</span>') + '</div>' +
			'<div class="gx-pn2"><b>' + tot.toLocaleString('hu-HU') + '</b>' + (dl !== null ? '<span class="' + (dl >= 0 ? 'up' : 'dn') + '">' + (dl >= 0 ? '↗ +' : '↘ −') + Math.abs(dl) + '%</span><small>az előző nap ugyanekkorához</small>' : '<small>' + (keys.length ? 'a gépek jelentéseiből' : 'ma kezdtük gyűjteni') + '</small>') + '</div>' +
			'<svg class="gx-line" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Nyomatok összesítve, óránként"><defs><linearGradient id="gxg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7C5CF0" stop-opacity=".28"/><stop offset="1" stop-color="#7C5CF0" stop-opacity="0"/></linearGradient></defs>' +
			[0.25, 0.5, 0.75].map(f => '<path d="M0 ' + (H * f).toFixed(1) + 'H' + W + '" class="gl"/>').join('') + (cp ? '<path d="' + line(cp) + '" class="prev"/>' : '') +
			'<path d="' + line(c) + ' L' + x(c.length - 1).toFixed(1) + ' ' + H + ' L0 ' + H + 'Z" fill="url(#gxg)"/><path d="' + line(c) + '" class="cur"/><circle cx="' + x(c.length - 1).toFixed(1) + '" cy="' + y(tot).toFixed(1) + '" r="3.5" class="dot"/></svg>' +
			'<div class="gx-ax"><span>00:00</span><span>04:00</span><span>08:00</span><span>12:00</span><span>16:00</span><span>20:00</span></div>';
	}
	function gAlerts(r, L) {
		const it = [];
		L.filter(d => d.on).forEach(d => { d.prs.forEach(t => it.push({ d, t, s: /nincs|nem |hiba|elfogy/i.test(t) ? 'warn' : 'info' })); if (!gFresh(d, r).shOk) it.push({ d, t: 'Új program elérhető (' + r.shell_new + ')', s: 'info' }); });
		it.sort((a, b) => (a.s === 'warn' ? 0 : 1) - (b.s === 'warn' ? 0 : 1));
		const all = G.alAll, show = all ? it : it.slice(0, 4);
		return '<div class="gx-bh"><h3>Aktív riasztások' + (it.length ? ' <span class="gx-chip">' + it.length + '</span>' : '') + '</h3>' + (it.length > 4 ? '<button type="button" class="gx-lnk" data-galall>' + (all ? 'Kevesebb' : 'Összes ›') + '</button>' : '') + '</div>' +
			(it.length ? '<ul class="gx-alr">' + show.map(a => '<li><button type="button" data-gsel="' + esc(a.d.id) + '"><span class="gx-si ' + (a.s === 'warn' ? 'warn' : 'info') + '">' + ic(a.s === 'warn' ? 'warn' : 'info') + '</span><span><span class="gx-at" title="' + esc(a.d.name + ' – ' + a.t) + '"><b>' + esc(a.d.name) + '</b> – ' + esc(a.t) + '</span><small>' + esc(a.d.title || 'rendezvény nélkül') + '</small></span></button></li>').join('') + '</ul>' : '<p class="gx-none">' + ic('ok') + ' Nincs aktív riasztás</p>');
	}
	function gCard(d, r) {
		const k = gKind(d), f = gFresh(d, r), ck = gChecks(d);
		const tm = d.on ? (d.sys && d.sys.up ? 'fut ' + gDur(d.sys.up) : (r.now - d.beat) + ' mp-e jelzett') : d.lastAt ? esc(ago(d.lastAt)) : 'még nem jelentkezett';
		return '<button type="button" class="gx-c k-' + k + (G.sel === d.id ? ' sel' : '') + '" data-gsel="' + esc(d.id) + '" aria-pressed="' + (G.sel === d.id) + '"><span class="gx-art">' + gArt(gType(d), k) + '</span><span class="gx-cb">' +
			'<span class="gx-ct"><span class="gx-pill k-' + k + '">' + (k === 'idle' ? ic('pause') : k === 'warn' ? ic('warn') : k === 'down' || k === 'off' ? ic('x') : '<i></i>') + GKS[k] + '</span>' + (f.ver ? '<span class="gx-ver' + (f.shOk && f.uiOk ? '' : ' new') + '" title="' + (f.shOk ? '' : 'Új program: ' + esc(r.shell_new) + ' · ') + (f.uiOk ? 'Felület friss' : 'Új felület vár') + '">v' + esc(f.ver) + (f.uiOk ? '' : ' · régi felület') + '</span>' : '') + '</span>' +
			'<b class="gx-nm">' + esc(d.name) + (d.em && !d.em.ack ? ' <span class="gx-emc" title="Vészjelzés kint – a kezelő még nem nyugtázta">' + ic('warn') + '</span>' : '') + '</b>' +
			'<span class="gx-ln">' + ic('cal') + '<span>' + (d.on && d.title ? esc(d.title) : 'Nincs aktív rendezvény') + '</span></span>' +
			'<span class="gx-ln">' + ic('pin') + '<span>' + (d.on && d.loc ? esc(d.loc) : 'Raktár') + '</span></span>' +
			'<span class="gx-ck">' + ck.map(c => '<span class="' + c[2] + '" title="' + c[1] + ': ' + (c[2] === 'ok' ? 'rendben' : c[2] === 'bad' ? 'hiba' : 'nincs adat') + '">' + ic(c[0]) + (c[2] === 'na' ? '' : ic(c[2] === 'ok' ? 'ok' : 'x', 'sm')) + '</span>').join('') + '</span>' +
			'<span class="gx-ft"><span>' + ic('prn') + (d.on && d.title ? (d.prints || 0) : '–') + '</span><span>' + ic('clock') + tm + '</span></span></span></button>';
	}
	function gTable(L, r) {
		return '<div class="gx-tw"><table class="gx-t"><thead><tr><th>Gép</th><th>Állapot</th><th>Rendezvény</th><th>Helyszín</th><th>Nyomtató / kamera / net</th><th class="n">Nyomat</th><th>Verzió</th></tr></thead><tbody>' +
			L.map(d => { const k = gKind(d), f = gFresh(d, r); return '<tr class="' + (G.sel === d.id ? 'sel' : '') + '" data-gsel="' + esc(d.id) + '" tabindex="0"><td><b>' + esc(d.name) + '</b></td><td><span class="gx-pill k-' + k + '"><i></i>' + GKS[k] + (d.prs.length ? ' · ' + d.prs.length : '') + '</span></td><td>' + esc(d.on ? d.title || '–' : '–') + '</td><td>' + esc(d.on ? d.loc || 'Raktár' : '–') + '</td><td class="gx-ck">' + gChecks(d).map(c => '<span class="' + c[2] + '">' + ic(c[0]) + '</span>').join('') + '</td><td class="n">' + (d.on && d.title ? d.prints || 0 : '–') + '</td><td><span class="gx-ver' + (f.shOk ? '' : ' new') + '">' + (f.ver ? 'v' + esc(f.ver) : '–') + '</span></td></tr>'; }).join('') +
			'</tbody></table></div>';
	}
	/* térkép: a Logisztika Leaflet-betöltője mintájára; a rendezvény nélküli / helyszín nélküli gépek a raktárnál */
	let LFP = null;
	function gLeaflet() {
		if (window.L && window.L.map) return Promise.resolve();
		if (LFP) return LFP;
		LFP = new Promise((res, rej) => {
			const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.appendChild(css);
			const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'; s.onload = () => res(); s.onerror = () => { LFP = null; rej(new Error('A térkép nem tölthető be.')); }; document.head.appendChild(s);
		});
		return LFP;
	}
	async function gMap(box, L, r) {
		if (!box.querySelector('.gx-map')) box.innerHTML = '<div class="gx-map"><div class="cpx-muted" style="padding:16px">Térkép betöltése…</div></div><p class="gx-mapn"></p>';
		try { await gLeaflet(); } catch (e) { box.innerHTML = '<div class="cpx-empty err">' + esc(e.message) + '</div>'; return; }
		const el = box.querySelector('.gx-map'); if (!el || !el.isConnected) return;
		if (!G.map || G.mapEl !== el) { el.innerHTML = ''; G.map = window.L.map(el, { scrollWheelZoom: false }); G.mapEl = el; window.L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap', referrerPolicy: 'origin' }).addTo(G.map); G.ml = window.L.layerGroup().addTo(G.map); G.fit = 0; }
		G.ml.clearLayers();
		const pts = [], at = {}, home = r.home && r.home.ll, noLoc = [];
		L.forEach(d => {
			const ll = d.on && d.ll ? d.ll : home; if (!ll) { noLoc.push(d.name); return; }
			const key = ll.join(','), n = at[key] = (at[key] || 0) + 1, off = (n - 1) * 0.0009, p = [ll[0] + off, ll[1] + off], k = gKind(d);
			pts.push(p);
			window.L.marker(p, { icon: window.L.divIcon({ className: 'gx-pin k-' + k, html: '<span>' + esc(d.name.replace(/^Selfie\s*/i, '').slice(0, 10) || d.name) + '</span>', iconSize: null }) }).addTo(G.ml)
				.on('click', () => { G.sel = d.id; gDraw(S.main); })
				.bindTooltip('<b>' + esc(d.name) + '</b><br>' + GKS[k] + (d.on && d.title ? '<br>' + esc(d.title) : '') + (d.on && d.loc ? '<br>' + esc(d.loc) : ll === home ? '<br>Raktár' : ''), { direction: 'top', offset: [0, -14] });
		});
		if (pts.length && !G.fit) { G.map.fitBounds(pts, { padding: [40, 40], maxZoom: 12 }); G.fit = 1; }
		if (!pts.length) G.map.setView([47.25, 19.3], 7);
		setTimeout(() => G.map && G.map.invalidateSize(), 50);
		const nn = box.querySelector('.gx-mapn'); if (nn) nn.textContent = noLoc.length ? 'Helyszín nélkül (nem találtam a térképen): ' + noLoc.join(', ') : '';
	}
	function gDraw(main) {
		const r = G.r, L = G.list; if (!r || !main) return;
		main.querySelector('[data-gkpi]').innerHTML = gKpi(L);
		main.querySelector('[data-gsys]').innerHTML = gSys(r, L);
		main.querySelector('[data-gpc]').innerHTML = gPrints(r);
		main.querySelector('[data-gal]').innerHTML = gAlerts(r, L);
		const vis = L.filter(gFilter), vt = G.vt || 'grid';
		main.querySelector('[data-gvt]').innerHTML = [['grid', 'grid', 'Gépek (' + vis.length + ')'], ['map', 'map', 'Térkép'], ['list', 'list', 'Lista']].map(t => '<button type="button" role="tab" data-gvtb="' + t[0] + '" aria-selected="' + (vt === t[0]) + '"' + (vt === t[0] ? ' class="on"' : '') + '>' + ic(t[1]) + t[2] + '</button>').join('');
		const fs = main.querySelector('[data-gfs]'); fs.innerHTML = [['all', 'Minden állapot'], ['ev', 'Rendezvényen'], ['idle', 'Tétlen'], ['warn', 'Figyelmeztetés'], ['down', 'Offline']].map(o => '<option value="' + o[0] + '"' + ((G.f || 'all') === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + (G.f === 'on' ? '<option value="on" selected>Online</option>' : '');
		const evs = [...new Set(L.filter(d => d.on && d.title).map(d => d.title))].sort(), fe = main.querySelector('[data-gfe]');
		if (G.fe && evs.indexOf(G.fe) < 0) G.fe = ''; fe.innerHTML = '<option value="">Minden rendezvény</option>' + evs.map(t => '<option' + (G.fe === t ? ' selected' : '') + '>' + esc(t) + '</option>').join(''); fe.hidden = !evs.length;
		const body = main.querySelector('[data-gbody]');
		if (vt === 'map') { if (!body.querySelector('.gx-map')) body.innerHTML = ''; gMap(body, vis, r); }
		else { G.map = null; body.innerHTML = !vis.length ? '<div class="cpx-empty">' + (L.length ? 'Ebben a szűrésben nincs gép.' : 'Nincs még szelfigép a panelben.') + '</div>' : vt === 'list' ? gTable(vis, r) : '<div class="gx-cards">' + vis.map(d => gCard(d, r)).join('') + '</div>'; }
		const d = L.find(x => x.id === G.sel), det = main.querySelector('[data-gdet]');
		det.innerHTML = d ? gDetail(d, r) : '<p class="cpx-muted">Válassz egy gépet.</p>';
		main.querySelectorAll('[data-gf]').forEach(b => b.addEventListener('click', () => { G.f = b.dataset.gf; gDraw(main); }));
		fs.onchange = () => { G.f = fs.value; gDraw(main); }; fe.onchange = () => { G.fe = fe.value; gDraw(main); };
		main.querySelectorAll('[data-gvtb]').forEach(b => b.addEventListener('click', () => { G.vt = b.dataset.gvtb; gDraw(main); }));
		const pd = main.querySelector('[data-gpd]'); if (pd) pd.onchange = () => { G.pd = pd.value; main.querySelector('[data-gpc]').innerHTML = gPrints(r); gDraw(main); };
		const aa = main.querySelector('[data-galall]'); if (aa) aa.onclick = () => { G.alAll = !G.alAll; gDraw(main); };
		main.querySelectorAll('[data-gsel]').forEach(b => { const go1 = () => { G.sel = b.dataset.gsel; gDraw(main); if (window.matchMedia('(max-width:1199px), (max-height:859px)').matches) { const x = main.querySelector('[data-gdet]'); if (x) x.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }; b.addEventListener('click', go1); if (b.tagName === 'TR') b.addEventListener('keydown', e => { if (e.key === 'Enter') go1(); }); });
		if (d) { gBindDet(det, d); gShotLoad(det, d); }
	}
	/* a részletek fejlécében a gép utolsó képernyőképe (24 óráig őrizzük) */
	async function gShotLoad(det, d) {
		const box = det.querySelector('[data-gshotbox]'); if (!box) return;
		/* 12-13: ha a kép 5 percnél régebbi (vagy nincs), a futó géptől magától kérünk frissebbet – gépenként legfeljebb 5 percenként */
		G.shotAsk = G.shotAsk || {}; G.shots = G.shots || {};
		if (d.on && d.v20 && (!d.shot || G.r.now - d.shot > 300) && (d.cmd || []).indexOf('shot') < 0 && Date.now() - (G.shotAsk[d.id] || 0) > 300000) {
			G.shotAsk[d.id] = Date.now(); const b = box.querySelector('[data-gcmd]'); if (b) { b.disabled = true; b.lastChild.textContent = 'Frissítés…'; }
			post('cp_bdg_cmd', { dev: d.id, cmd: 'shot' }).then(() => { const t0 = d.shot || 0, end = Date.now() + 90000; const w = async () => { if (Date.now() > end || S.mode !== 'gep') return; try { const r = await post('cp_bdg_shot', { dev: d.id }); if (r && r.at && r.at > t0) { G.shots[d.id] = { at: r.at, img: r.img }; const x = G.list.find(v => v.id === d.id); if (x) { x.shot = r.at; x.cmd = (x.cmd || []).filter(c => c !== 'shot'); } if (G.sel === d.id) gDraw(S.main); return; } } catch (e) { /* */ } setTimeout(w, 4000); }; setTimeout(w, 4000); }, () => {});
		}
		if (!d.shot) return;
		G.shots = G.shots || {}; let c = G.shots[d.id];
		if (!c || c.at !== d.shot) { try { const r = await post('cp_bdg_shot', { dev: d.id }); if (r && r.at) c = G.shots[d.id] = { at: r.at, img: r.img }; } catch (e) { return; } }
		if (c && box.isConnected) { const im = box.querySelector('img'); im.src = c.img; im.hidden = false; box.classList.add('has'); box.querySelector('.gx-shph').hidden = true; im.onclick = () => gShotView(c); }
	}
	/* 12-14: build (yyyymmddHHMMSS) olvashatóan: 12.14. 08:59 */
	const bld = b => { b = String(b || ''); return /^\d{12}/.test(b) ? b.slice(4, 6) + '.' + b.slice(6, 8) + '. ' + b.slice(8, 10) + ':' + b.slice(10, 12) : (b || '–'); };
	function gDetail(d, r) {
		const k = gKind(d), f = gFresh(d, r), tab = G.tab || 'ov', pend = c => (d.cmd || []).indexOf(c) >= 0, v20 = gCmp(f.ver || '0', '0.20.20') >= 0, ck = gChecks(d);
		const up = d.upd && !d.upd.done, upBad = d.upd && d.upd.done === 2, upNew = d.upd && d.upd.done === 1 && r.now - d.upd.at < 86400;
		let h = '<header class="gx-dh"><span class="gx-art big">' + gArt(gType(d), k) + '</span><div><h3><i class="gx-dot k-' + k + '" aria-hidden="true"></i>' + esc(d.name) + '</h3>' +
			'<span class="gx-ln">' + ic('cal') + (d.on && d.title ? (d.deal ? '<button type="button" class="gp-deal" data-gdeal="' + d.deal + '">' + esc(d.title) + '</button>' : '<span>' + esc(d.title) + '</span>') : '<span>Nincs aktív rendezvény</span>') + '</span>' +
			'<span class="gx-ln">' + ic('pin') + '<span>' + (d.on && d.loc ? esc(d.loc) : 'Raktár') + '</span></span>' + (d.gal ? '<a class="gx-gal" href="' + esc(d.gal) + '" target="_blank" rel="noopener">' + ic('grid') + 'Galéria megnyitása</a>' : '') + (d.on && d.ops && d.ops.length ? '<span class="gx-ln">' + ic('log') + '<span>Kezelő: ' + esc(d.ops.join(', ')) + '</span></span>' : '') + '</div>' +
			'<span class="gx-ver' + (f.shOk ? '' : ' new') + '">' + (f.ver ? 'v' + esc(f.ver) : '–') + '</span></header>';
		h += '<div class="gx-dtabs" role="tablist">' + [['ov', 'Áttekintés'], ['diag', 'Diagnosztika'], ['log', 'Naplók'], ['set', 'Beállítások']].map(t => '<button type="button" role="tab" data-gtab="' + t[0] + '" aria-selected="' + (tab === t[0]) + '"' + (tab === t[0] ? ' class="on"' : '') + '>' + t[1] + '</button>').join('') + '</div>';
		const cmd = (c, t, i, cls, need) => '<button type="button" class="gx-act' + (cls ? ' ' + cls : '') + '" data-gcmd="' + esc(d.id) + '|' + c + '"' + (pend(c) || need ? ' disabled' : '') + (need ? ' title="' + need + '"' : '') + '>' + ic(i) + '<span>' + (pend(c) ? 'Kérve – vár a gépre' : t) + '</span></button>';
		const need20 = v20 ? '' : 'Ehhez 0.20.20-as program kell';
		if (tab === 'log') return h + '<div class="gx-log">' + gLogSec(d) + '</div>';
		if (tab === 'diag') {
			h += (d.prs.length ? '<ul class="gp-pr">' + d.prs.map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>' : d.on ? '<p class="gp-note ok">Nincs hiba</p>' : '<p class="gp-note">A gép nem fut.</p>');
			if (d.v20 && !d.off) h += '<div class="gp-ev"><span>Expozíció' + (d.xp ? ': <b>' + esc(d.xp) + '</b>' : '') + (d.evp ? ' <small>(' + (d.evp > 0 ? '+' : '−') + Math.abs(d.evp) + '/3 vár a gépre)</small>' : '') + '</span><button type="button" class="cpx-btn ghost sm" data-gev="' + esc(d.id) + '|evdn" title="Sötétebb – egyharmad fényérték">−⅓</button><button type="button" class="cpx-btn ghost sm" data-gev="' + esc(d.id) + '|evup" title="Világosabb – egyharmad fényérték">+⅓</button></div>';
			h += '<ul class="gx-rows">' + '<li><span>Program</span><b>' + (f.ver ? 'v' + esc(f.ver) : '–') + (f.shOk ? '' : ' → ' + esc(r.shell_new)) + '</b></li><li><span>Felület</span><b>' + esc(d.build || '–') + (f.uiOk ? '' : ' (új vár)') + '</b></li><li><span>Utoljára jelzett</span><b>' + (d.beat ? esc(dt(d.beat)) : '–') + '</b></li>' + (d.sys && d.sys.up ? '<li><span>A gép bekapcsolva</span><b>' + gDur(d.sys.up) + '</b></li>' : '') + '</ul>';
			h += upBad ? '<p class="gp-note bad">Frissítés sikertelen: ' + esc(d.upd.res) + '</p>' : upNew ? '<p class="gp-note ok">Frissítve: ' + esc(d.upd.res) + ' · ' + esc(ago(d.upd.at)) + '</p>' : '';
			return h + '<div class="gx-acts">' + cmd('reboot', 'Gép (Windows) újraindítása', 'power', 'danger', need20) + '<button type="button" class="gx-act" data-gask="' + esc(d.id) + '"' + (d.req ? ' disabled' : '') + '>' + ic('log') + '<span>' + (d.req ? 'Napló bekérve' : 'Napló bekérése') + '</span></button></div>';
		}
		if (tab === 'set') {
			return h + '<label class="gx-type">Gép típusa (kép) <select data-gtype="' + esc(d.id) + '"><option value="auto">' + GT[gType(Object.assign({}, d, { type: '' }))] + ' (a névből)</option>' + ['tripod', 'mini', 'pole', 'kiosk', 'mirror', 'laptop'].map(t => '<option value="' + t + '"' + (d.type === t ? ' selected' : '') + '>' + GT[t] + '</option>').join('') + '</select></label>' +
				(d.v20 ? '<label class="gp-can"><input type="checkbox" data-gcan="' + esc(d.id) + '"' + (d.canary ? ' checked' : '') + '> Próbagép <small>– az új felületet előbb ez kapja</small></label>' : '') +
				(d.v20 && !f.uiOk ? '<div class="gx-acts">' + cmd('uinow', 'Új felület betöltése most', 'upd') + '</div>' : '') + '<p class="gp-note">A gépkulcsokat lent, a „Gépkulcsok” résznél kezelheted.</p>';
		}
		/* Áttekintés */
		h += '<div class="gx-shot" data-gshotbox><img alt="A gép képernyője" hidden><div class="gx-shph">' + (d.shot ? 'Képernyőkép betöltése…' : 'Még nincs képernyőkép') + '</div>' + (d.shot ? '<span class="gx-shb">Képernyőkép · ' + esc(ago(d.shot)) + '</span>' : '') + (d.v20 && d.on ? '<button type="button" class="gx-shr" data-gcmd="' + esc(d.id) + '|shot"' + (pend('shot') ? ' disabled' : '') + '>' + ic('restart') + (pend('shot') ? 'Kérve…' : 'Friss kép') + '</button>' : '') + '</div>';
		const row = (i, t, v, st) => '<li><span class="gx-ri">' + ic(i) + '</span><span>' + t + '</span><b>' + v + '</b><span class="gx-si ' + st + '">' + ic(st === 'ok' ? 'ok' : st === 'bad' ? 'x' : st === 'warn' ? 'warn' : 'info') + '</span></li>';
		const S2 = { ok: 'Működik', bad: 'Hiba', na: 'Nincs adat' }, sy = d.sys || {};
		h += '<ul class="gx-rows">' + row('prn', 'Nyomtató', S2[ck[0][2]] + (d.paper != null ? ' · ' + d.paper + ' lap' : '') + (d.title ? ' · ' + (d.prints || 0) + ' nyomat' : '') + (d.lim != null ? ' · keret: még ' + d.lim : ''), d.paper != null && d.paper <= 30 || d.lim === 0 ? 'bad' : ck[0][2]) +
			row('cam', 'Kamera', ck[1][2] === 'ok' ? 'Elérhető' : S2[ck[1][2]], ck[1][2]) +
			(d.on && d.disk ? row('disk', 'Tárhely', d.disk + '% foglalt', d.disk >= 85 ? 'bad' : 'ok') : '') +
			(d.on && (sy.cpu != null || sy.ram != null) ? row('chip', 'CPU / RAM', (sy.cpu != null ? sy.cpu + '%' : '–') + ' / ' + (sy.ram != null ? sy.ram + '%' : '–'), sy.cpu > 90 ? 'bad' : 'ok') : '') + /* a RAM-ot nem minősítjük: a Mac / Windows a szabad memóriát gyorsítótárnak használja */
			(d.on && sy.temp != null ? row('temp', 'Hőmérséklet', sy.temp + ' °C', sy.temp > 85 ? 'bad' : 'ok') : '') +
			row('upd', 'Felület (build)', !d.build ? 'Nincs adat' : bld(d.build) + (f.uiOk ? ' · friss' : ' · új vár (' + bld(d.build_new) + ')'), !d.build ? 'na' : f.uiOk ? 'ok' : 'warn') +
			row('net', 'Hálózat', !d.on ? 'Offline' : ck[2][2] === 'bad' ? 'Nincs internet' : 'Online' + (d.queue ? ' · ' + d.queue + ' kép vár' : ''), ck[2][2]) + '</ul>';
		if (d.off) return h;
		/* 12-13: vészjelzés a kezelőnek – állapot (ha van) a műveletek fölött; a gomb a műveletek között */
		const em = d.em, emOn = em && !em.ack;
		const emK = em ? 'cp_gem_x_' + d.id + '_' + em.at : '', emX = em && em.ack && (() => { try { return !!localStorage.getItem(emK); } catch (e) { return false; } })();
		if (em && !emX) h += '<div class="gx-em' + (emOn ? ' on' : '') + '">' + ic('warn') + '<span title="' + esc(em.txt) + '"><b>„' + esc(em.txt) + '”</b> · ' + (emOn ? (em.shown ? 'kint, még nem nyugtázta' : 'elküldve, vár a gépre') : 'nyugtázta ' + esc(dt(em.ack).slice(-5))) + '</span>' + (emOn ? '<button type="button" class="gx-emx" data-gemoff="' + esc(d.id) + '">Visszavonás</button>' : '<button type="button" class="gx-emx" data-gemx="' + esc(emK) + '" aria-label="Bezárás" title="Bezárás">' + ic('x') + '</button>') + '</div>';
		h += '<h4 class="gx-h">Távoli műveletek</h4>' + (v20 ? '' : '<p class="gx-need">Az újraindítás, a tesztnyomtatás és a nyomtatási sor törlése 0.20.20-as programtól működik – frissítsd a gépet (Frissítés telepítése, rendezvényen kívül).</p>') + '<div class="gx-acts">' +
			cmd('restart', 'Program újraindítása', 'restart', 'pri', need20) + (d.on && !emOn ? '<button type="button" class="gx-act gx-emb" data-gem="' + esc(d.id) + '">' + ic('warn') + '<span>Vészjelzés a kezelőnek</span></button>' : '<button type="button" class="gx-act gx-emb" disabled title="' + (emOn ? 'Már kint van egy vészjelzés' : 'A gép nem fut') + '">' + ic('warn') + '<span>Vészjelzés a kezelőnek</span></button>') +
			cmd('tprint', 'Tesztnyomtatás', 'prn', '', need20) + cmd('clearq', 'Nyomtatási sor törlése', 'clearq', '', need20) +
			(d.v20 ? cmd('shot', 'Képernyőkép', 'shot') : '') + (d.crd ? '<a class="gx-act" href="' + esc(d.crd) + '" target="_blank" rel="noopener">' + ic('remote') + '<span>Távoli asztal</span></a>' : '') +
			(f.shOk && !f.uiOk && d.v20 && !up ? cmd('uinow', 'Új felület betöltése', 'upd') : '<button type="button" class="gx-act" data-gupd="' + esc(d.id) + '"' + (f.shOk || up ? ' disabled' : '') + '>' + ic('upd') + '<span>' + (up ? 'Frissítés folyamatban' : f.shOk ? 'Naprakész' : 'Frissítés telepítése') + '</span></button>') +
			'<button type="button" class="gx-act" data-gask="' + esc(d.id) + '"' + (d.req ? ' disabled' : '') + '>' + ic('log') + '<span>' + (d.req ? 'Napló bekérve' : 'Napló bekérése') + '</span></button></div>';
		return h;
	}
	/* a gép eseményei és teljes naplója (Napló fül) */
	function gLogSec(d) {
		const ev = gEvents(d.rows), lr = d.rows.find(x => x.ln);
		if (!ev.length) return '<p class="gp-none">Még nem érkezett napló erről a gépről.</p>';
		return '<ol class="gp-evl">' + ev.slice(0, 60).map(e => '<li' + (BAD.test(e.tx) ? ' class="bad"' : '') + '><time>' + esc(e.day + ' ' + (e.n > 1 && e.from !== e.to ? e.from + '–' + e.to : e.to)) + '</time><span>' + (e.n > 1 ? '<em>' + e.n + '×</em> ' : '') + esc(e.tx) + '</span></li>').join('') + '</ol>' +
			(lr ? '<details class="gp-lg" data-glog="' + lr.id + '" data-gln="' + lr.ln + '"' + (G.open['log:' + d.id] ? ' open' : '') + ' data-gd="' + esc(d.id) + '"><summary>Teljes napló (' + lr.ln.toLocaleString('hu-HU') + ' karakter)</summary><pre class="gp-log">Betöltés…</pre></details>' : '');
	}
	function gBindDet(det, d) {
		G.logs = G.logs || {};
		det.querySelectorAll('[data-gtab]').forEach(b => b.addEventListener('click', () => { G.tab = b.dataset.gtab; gDraw(S.main); }));
		det.querySelectorAll('[data-gdeal]').forEach(b => b.addEventListener('click', () => go('deal', Number(b.dataset.gdeal))));
		det.querySelectorAll('[data-gupd]').forEach(b => b.addEventListener('click', async () => { if (!window.confirm('Frissíted a gépen a Crazy Booth programot a legújabb változatra? A gép csak akkor frissít, ha épp nem fotóznak, a program pár másodpercre bezárul és újraindul.')) return; b.disabled = true; b.textContent = 'Frissítés kérve'; try { await post('cp_bdg_upd', { dev: b.dataset.gupd }); gLoad(true); } catch (e) { b.disabled = false; b.textContent = e.message; } }));
		/* 12-11: kézi expozíció ⅓ lépésben – a gép a következő jelentkezéskor (≤1 perc) állítja */
		det.querySelectorAll('[data-gev]').forEach(b => b.addEventListener('click', async () => {
			const [dev, cmd] = b.dataset.gev.split('|'); b.disabled = true;
			try { await post('cp_bdg_cmd', { dev, cmd }); gLoad(true); gEvWatch(); } catch (e) { window.alert(e.message); } finally { b.disabled = false; }
		}));
		det.querySelectorAll('[data-gcmd]').forEach(b => b.addEventListener('click', async () => {
			const [dev, cmd] = b.dataset.gcmd.split('|');
			const Q = { uinow: 'A gép most letölti és betölti a legújabb buildet – akkor is, ha épp rendezvényen van (csak tétlen kezdőképernyőn cserél, fotózás közben soha). Mehet?',
				restart: 'Újraindítod a Crazy Booth programot ezen a gépen? Csak tétlen kezdőképernyőn indul újra (fotózás közben megvárja), kb. 20 másodperc.',
				reboot: 'Újraindítod a Windowst ezen a gépen? Tétlen kezdőképernyőn 1 perces visszaszámlálással indul; kb. 2–3 percig nem lesz elérhető. Rendezvény közben csak végszükségben!',
				clearq: 'Törlöd a gép összes nyomtatási sorát? A még ki nem nyomtatott képek nem jönnek ki (a galériában megmaradnak).',
				tprint: 'Kinyomtat egy tesztlapot a gép nyomtatóján (tétlen kezdőképernyőn). Mehet?' };
			if (Q[cmd] && !window.confirm(Q[cmd])) return;
			b.disabled = true; const t0 = b.textContent; b.textContent = 'Kérve – vár a gépre';
			try { await post('cp_bdg_cmd', { dev, cmd }); if (cmd === 'shot') gShotWait(dev, b, t0); }
			catch (e) { b.disabled = false; b.textContent = e.message; }
		}));
		det.querySelectorAll('[data-gcan]').forEach(x => x.addEventListener('change', async () => { x.disabled = true; try { await post('cp_bdg_cmd', { dev: x.dataset.gcan, cmd: x.checked ? 'canary_on' : 'canary_off' }); } catch (e) { x.checked = !x.checked; window.alert(e.message); } finally { x.disabled = false; } }));
		det.querySelectorAll('[data-gem]').forEach(b => b.addEventListener('click', async () => {
			const t = window.prompt('Vészjelzés a gépre – a kezelő a képernyő alján sárga sávban látja, amíg nem nyugtázza:', 'Hívd fel a rendezvénykoordinátort!'); if (t === null) return;
			b.disabled = true; try { await post('cp_bdg_em', { dev: b.dataset.gem, txt: t }); gLoad(true); gEvWatch(); } catch (e) { window.alert(e.message); b.disabled = false; }
		}));
		det.querySelectorAll('[data-gemx]').forEach(b => b.addEventListener('click', () => { try { localStorage.setItem(b.dataset.gemx, '1'); } catch (e) { /* */ } b.closest('.gx-em').remove(); }));
		det.querySelectorAll('[data-gemoff]').forEach(b => b.addEventListener('click', async () => { if (!window.confirm('Visszavonod a vészjelzést? A sárga sáv eltűnik a gépről.')) return; b.disabled = true; try { await post('cp_bdg_em', { dev: b.dataset.gemoff, op: 'off' }); gLoad(true); } catch (e) { window.alert(e.message); b.disabled = false; } }));
		det.querySelectorAll('[data-gtype]').forEach(x => x.addEventListener('change', async () => { x.disabled = true; try { await post('cp_bdg_cmd', { dev: x.dataset.gtype, cmd: 'type_' + x.value }); const g = G.list.find(v => v.id === x.dataset.gtype); if (g) g.type = x.value === 'auto' ? '' : x.value; gDraw(S.main); } catch (e) { window.alert(e.message); x.disabled = false; } }));
		det.querySelectorAll('[data-gshotv]').forEach(b => b.addEventListener('click', () => gShotShow(b.dataset.gshotv)));
		det.querySelectorAll('[data-gask]').forEach(b => b.addEventListener('click', async () => { b.disabled = true; b.textContent = 'Bekérve – vár a gépre'; try { await post('cp_bdg_ask', { dev: b.dataset.gask }); } catch (e) { b.disabled = false; b.textContent = e.message; } }));
		det.querySelectorAll('[data-glog]').forEach(x => { const ld = async () => { if (!x.open || x.dataset.done) return; x.dataset.done = 1; const pre = x.querySelector('pre'), id = x.dataset.glog, ln = x.dataset.gln, c = G.logs[id]; if (c && c.ln === ln) { pre.innerHTML = c.h; pre.scrollTop = pre.scrollHeight; return; } try { const l = (await post('cp_bdg_log', { id: id })).log; pre.textContent = l; pre.innerHTML = pre.innerHTML.replace(/^(.*(?:HIBA|KRITIKUS|hiba|Error|error).*)$/gm, '<mark>$1</mark>'); G.logs[id] = { ln: ln, h: pre.innerHTML }; pre.scrollTop = pre.scrollHeight; } catch (e) { pre.textContent = e.message; } };
			x.addEventListener('toggle', () => { G.open['log:' + x.dataset.gd] = x.open; ld(); }); ld(); });
	}
	/* v2.9.236: Szerver – OPcache és terhelés (csak olvasás) */
	function srvView(main) {
		main.innerHTML = '<div class="au an"><div class="au-head"><div class="au-ht"><h2>Napló</h2>' + segH() + '</div><p>A szerver gyorsítótárának (OPcache) és terhelésének állapota. Ha az OPcache megtelik, a PHP-fájlok egy része minden kérésnél újrafordul, és a panel lelassul. Csak olvasható; ürítés innen nincs. Csak az adminok látják.</p></div>' +
			'<div class="au-f"><button type="button" class="cpx-btn ghost sm" data-srvre>↻ Frissítés</button></div><div class="au-box"><div class="cpx-muted">Lekérdezés…</div></div></div>';
		bindSeg(main);
		main.querySelector('[data-srvre]').addEventListener('click', srvLoad);
		srvLoad();
	}
	async function srvLoad() {
		const main = S.main; if (!main || !main.isConnected || S.mode !== 'srv') return;
		const box = main.querySelector('.au-box');
		let r;
		try { r = await post('cp_srv_stats', {}); } catch (e) { box.innerHTML = '<div class="cpx-empty err">' + esc(e.message) + '</div>'; return; }
		if (!main.isConnected || S.mode !== 'srv') return;
		const o = r.opc, n = v => v == null ? '–' : String(v).replace('.', ',');
		let h = '';
		if (!r.on || !o) h += '<p class="cpx-muted">Az OPcache ezen a szerveren nem érhető el (vagy ki van kapcsolva).</p>';
		else {
			const tot = o.used + o.free + o.wasted, pc = x => tot ? (x / tot * 100) : 0;
			const st = o.full || o.free < 5 ? ['bad', 'Megtelt – lassulást okoz'] : o.hit < 98.5 ? ['mid', 'Figyelni kell'] : ['ok', 'Rendben'];
			h += '<div class="srv-st ' + st[0] + '"><b>' + st[1] + '</b><span>' + (o.full ? 'A gyorsítótár tele van: az új / módosított fájlok nem férnek be, minden kérésnél újrafordulnak.' : o.free < 5 ? 'Kevés a szabad memória, hamarosan megtelik.' : 'Van szabad hely; a találati arány ' + n(o.hit) + '%.') + '</span></div>';
			h += '<div class="an-kpi"><div><span class="an-l">Memória</span><b>' + n(o.used) + ' / ' + n(Math.round(tot)) + ' MB</b><small>szabad: ' + n(o.free) + ' MB · elpazarolt: ' + n(o.wasted) + ' MB</small></div>' +
				'<div><span class="an-l">Találati arány</span><b>' + n(o.hit) + '%</b><small>egészséges: 99% fölött</small></div>' +
				'<div><span class="an-l">Tárolt fájlok</span><b>' + o.scripts + '</b><small>kulcsok: ' + o.keys + ' / ' + o.max_keys + '</small></div>' +
				'<div><span class="an-l">Szövegpuffer</span><b>' + n(o.is_used) + ' / ' + n(o.is_size) + ' MB</b><small>szabad: ' + n(o.is_free) + ' MB</small></div></div>';
			h += '<div class="srv-bar" title="foglalt / elpazarolt / szabad"><i class="u" style="width:' + pc(o.used) + '%"></i><i class="w" style="width:' + pc(o.wasted) + '%"></i><i class="f" style="width:' + pc(o.free) + '%"></i></div>';
			h += '<div class="srv-two"><div><h3 class="au-h3">Beállítások</h3><table class="au-t srv-t">' + Object.keys(r.cfg || {}).map(k => '<tr><td>' + esc(k.replace('opcache.', '')) + '</td><td class="r"><b>' + esc(String(r.cfg[k])) + '</b></td></tr>').join('') + '</table><p class="an-note">Javasolt: memory_consumption 256 MB, max_accelerated_files 20000, interned_strings_buffer 16.</p></div>' +
				'<div><h3 class="au-h3">Újraindulások</h3><table class="au-t srv-t"><tr><td>Indult</td><td class="r">' + esc(o.start || '–') + '</td></tr><tr><td>Utolsó újraindulás</td><td class="r">' + esc(o.last_restart || '–') + '</td></tr><tr><td>Memóriahiány miatt</td><td class="r">' + o.oom + '</td></tr><tr><td>Kulcshiány miatt</td><td class="r">' + o.hash + '</td></tr><tr><td>Kézi ürítés</td><td class="r">' + o.manual + '</td></tr></table></div></div>';
			h += '<h3 class="au-h3">A panel gyorsítótáron kívüli fájljai (' + (r.miss || []).length + ')</h3>' + ((r.miss || []).length ? '<p class="an-sub">Ezek nincsenek a gyorsítótárban – ha egy kérés betölti őket, újra kell fordítani (lassabb).</p><div class="an-pairs">' + r.miss.map(f => '<span>' + esc(f) + '</span>').join('') + '</div>' : '<p class="cpx-muted">Minden panelfájl a gyorsítótárban van.</p>');
		}
		h += '<h3 class="au-h3">Szerver</h3><div class="an-kpi"><div><span class="an-l">Terhelés (1 / 5 / 15 perc)</span><b>' + (r.load ? r.load.map(n).join(' · ') : '–') + '</b><small>' + (r.cpus ? r.cpus + ' processzormag (osztott tárhely)' : '') + '</small></div>' +
			'<div><span class="an-l">WordPress betöltése</span><b>' + (r.boot_ms != null ? r.boot_ms + ' ms' : '–') + '</b><small>ennél a kérésnél · ' + r.files + ' PHP-fájl</small></div>' +
			'<div><span class="an-l">PHP</span><b>' + esc(r.php) + '</b><small>memórialimit: ' + esc(r.mem_limit) + '</small></div>' +
			'<div><span class="an-l">Lekérdezve</span><b>' + esc(r.at.slice(-8)) + '</b><small>' + esc(r.at.slice(0, 12)) + '</small></div></div>';
		box.innerHTML = h;
	}
	const card = (t, sub, body) => '<section class="an-c"><h3 class="au-h3">' + t + '</h3>' + (sub ? '<p class="an-sub">' + sub + '</p>' : '') + body + '</section>';
	/* S7 */
	function anResp(x) {
		if (!x || !x.n) return card('Válaszsebesség és nyerés', '', '<p class="cpx-muted">Ebben az időszakban nincs deal-hez kötött, ügyfél által indított levélszál.</p>');
		const L = x.b.filter(b => b.n), mx = Math.max(...L.map(b => b.n));
		const rows = L.map(b => { const cl = b.won + b.lost; return '<tr><td>' + esc(b.l) + '</td><td class="r">' + b.n + '</td><td><div class="an-bar"><i class="w" style="width:' + (b.won / mx * 100) + '%"></i><i class="l" style="width:' + (b.lost / mx * 100) + '%"></i><i class="o" style="width:' + (b.open / mx * 100) + '%"></i></div></td><td class="r"><b>' + pct(b.won, cl) + '</b><small>' + b.won + ' / ' + cl + ' lezárt</small></td></tr>'; }).join('');
		const best = L.filter(b => b.won + b.lost >= 5 && !/nem ment/.test(b.l)).sort((a, c) => c.won / (c.won + c.lost) - a.won / (a.won + a.lost))[0];
		return card('Válaszsebesség és nyerés', 'Az ügyfél első levelétől az első válaszlevelünkig eltelt idő, és mi lett a deal sorsa (' + x.n + ' deal). A „nyerés” a lezártak (megnyert + elvesztett) közül a megnyertek aránya.' + (best ? ' Legjobb arány: <b>' + esc(best.l) + '</b>.' : ''),
			'<div class="au-tw"><table class="au-t an-t"><thead><tr><th>Első válasz</th><th class="r">Deal</th><th>Megnyert · elvesztett · nyitott</th><th class="r">Nyerés</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
			'<div class="au-lg an-lg"><span><i class="w"></i>megnyert</span><span><i class="l"></i>elvesztett</span><span><i class="o"></i>még nyitott</span></div>' +
			(x.own.length ? '<div class="an-own">' + x.own.map(o => '<span><b>' + esc(o.who) + '</b> medián első válasz: ' + mins(o.med) + ' · 1 órán belül: ' + pct(o.fast, o.n) + '</span>').join('') + '</div>' : '') +
			'<p class="an-note">A „nem ment válasz a levélből” csoportban telefonon vagy a Salesmate-ből intézett ügyek is lehetnek. Az időt naptári órákban mérjük (éjszaka és hétvége is beleszámít).</p>');
	}
	/* S6 */
	function anFunnel(f) {
		if (!f || !f.tot) return card('Tölcsér', '', '<p class="cpx-muted">Ebben az időszakban nem jött létre deal.</p>');
		const row = (who, x) => '<tr><td class="au-who">' + esc(who) + '</td><td class="r">' + x.n + '</td><td class="r">' + x.offer + '<small>' + pct(x.offer, x.n) + '</small></td><td class="r">' + x.contract + '<small>' + pct(x.contract, x.offer) + '</small></td><td class="r"><b>' + x.won + '</b><small>' + pct(x.won, x.won + x.lost) + ' a lezártakból</small></td><td class="r">' + x.lost + '</td><td class="r">' + x.open + '</td><td class="r">' + nf(x.won_v) + ' Ft</td><td class="r">' + (x.med_days == null ? '–' : String(x.med_days).replace('.', ',') + ' nap') + '</td></tr>';
		return card('Tölcsér kollégánként', 'Az időszakban létrejött deal-ek: hány jutott el ajánlatig, szerződésig, megnyerésig (a deal felelőse szerint). Az átfutás a létrehozástól a megnyerésig eltelt idő mediánja.',
			'<div class="au-tw"><table class="au-t an-t"><thead><tr><th>Felelős</th><th class="r">Új deal</th><th class="r">Ajánlatig</th><th class="r">Szerződésig</th><th class="r">Megnyert</th><th class="r">Elvesztett</th><th class="r">Nyitott</th><th class="r">Megnyert érték</th><th class="r">Átfutás</th></tr></thead><tbody>' +
			f.rows.map(x => row(x.who, x)).join('') + (f.rows.length > 1 ? row('Összesen', f.tot).replace('<tr>', '<tr class="an-tot">') : '') + '</tbody></table></div>');
	}
	/* S13 */
	function anUnans(u) {
		if (!u) return '';
		const B = [['lt4', '4 órán belüli'], ['d1', '4–24 órás'], ['d3', '1–3 napos'], ['gt3', '3 napnál régebbi']];
		return card('Megválaszolatlan levelek – most', 'A Beérkezett mappa nyitott szálai, ahol az utolsó levél az ügyfélé (az elmúlt 30 napból). A lezárt szálak nem számítanak.',
			'<div class="an-kpi">' + B.map(b => '<div class="' + (b[0] === 'd3' || b[0] === 'gt3' ? (u.b[b[0]] ? 'bad' : '') : '') + '"><b>' + (u.b[b[0]] || 0) + '</b><span>' + b[1] + '</span></div>').join('') + '</div>' +
			(u.who.length ? '<div class="an-own">' + u.who.map(w => '<span><b>' + esc(w.who) + '</b> ' + w.n + (w.old ? ' · ebből ' + w.old + ' egy napnál régebbi' : '') + '</span>').join('') + '</div>' : '') +
			(u.list.length ? '<div class="au-tw"><table class="au-t an-t"><thead><tr><th>Mióta vár</th><th>Levél</th><th>Felelős</th></tr></thead><tbody>' + u.list.map(l => '<tr><td class="r">' + mins(l.h * 60) + '</td><td><a href="#" class="au-go" data-k="mail" data-id="' + l.id + '">' + esc(l.s || '(nincs tárgy)') + '</a>' + (l.c ? '<small>' + esc(l.c) + '</small>' : '') + '</td><td>' + esc(l.as) + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="cpx-muted">Nincs megválaszolatlan levél. 🎉</p>'));
	}
	/* v2.9.146: S1, S2, S4, S5 – hol megy el az idő */
	function anUse(u) {
		if (!u) return '';
		const note = u.from > A.from ? ' <small>(a panelhasználat percenkénti adata ' + esc(u.from.replace(/-/g, '.')) + '-tól van meg)</small>' : '';
		const objT = (u.obj || []).length ? '<div class="au-tw"><table class="au-t an-t"><thead><tr><th>Ügy</th><th class="r">Panelidő</th><th class="r">Ebből aktív</th><th class="r">Kollégák</th><th>Állapot</th></tr></thead><tbody>' +
			u.obj.map(o => { const m = /^(mail|deal):(\d+)$/.exec(o.o || ''); return '<tr><td>' + (m ? (m[1] === 'mail' ? '✉ ' : '$ ') + '<a href="#" class="au-go" data-k="' + m[1] + '" data-id="' + m[2] + '">' + esc(o.ol) + '</a>' : esc(o.ol)) + '</td><td class="r"><b>' + dur(o.n) + '</b></td><td class="r">' + dur(o.a) + '</td><td class="r">' + o.ppl + '</td><td>' + (o.ds ? esc(o.ds === 'Won' ? 'Megnyert' : o.ds === 'Lost' ? 'Elvesztett' : o.dst || 'Nyitott') + (o.dv ? '<small>' + nf(o.dv) + ' Ft</small>' : '') : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="cpx-muted">Nincs adat.</p>';
		const rep = (u.rep || []).length ? '<div class="an-own">' + u.rep.map(x => '<span><b>' + esc(x.who) + '</b> ' + x.ses + ' válaszírás · átlag ' + String(x.avg).replace('.', ',') + ' perc / válasz · összesen ' + dur(x.min) + '</span>').join('') + '</div>' : '<p class="cpx-muted">Még nincs mért válaszírás.</p>';
		const sw = (u.sw || []).length ? '<div class="an-own">' + u.sw.map(x => '<span><b>' + esc(x.who) + '</b> ' + String(x.perhr).replace('.', ',') + ' fülváltás / óra</span>').join('') + '</div>' + ((u.pairs || []).length ? '<div class="an-pairs">' + u.pairs.map(x => { const [f, t] = x.k.split('→'); return '<span>' + esc(tabName(f)) + ' → ' + esc(tabName(t)) + ' <b>' + x.n + '×</b></span>'; }).join('') + '</div>' : '') : '';
		const ih = (u.idle || []).slice(6, 23), mx = Math.max(1, ...ih.map(x => x.o));
		const idle = '<div class="an-two an-one"><div><b class="an-l">Nyitott panel óránként – ebből aktív (6–22 óra)</b><div class="an-cols">' + ih.map((x, i) => '<div class="an-col" title="' + esc((i + 6) + ' óra: ' + dur(x.o) + ' nyitva, ebből ' + dur(x.a) + ' aktív (' + pct(x.a, x.o) + ')') + '"><div class="an-cb"><i class="op" style="height:' + (x.o / mx * 100) + '%;width:60%;position:relative"><i class="ac" style="position:absolute;left:0;right:0;bottom:0;height:' + (x.o ? x.a / x.o * 100 : 0) + '%"></i></i></div><small>' + (i + 6) + 'h</small><small class="an-pc">' + pct(x.a, x.o) + '</small></div>').join('') + '</div></div></div>' +
			'<div class="au-lg an-lg"><span><i class="op"></i>nyitva, de nem dolgozott benne</span><span><i class="ac"></i>aktív</span></div>';
		return card('Hol megy el az idő' + note, 'A panelben töltött percekből: mely ügyek vitték a legtöbb időt, mennyi idő egy válasz megírása, mennyit ugrálunk a fülek között, és mikor áll üresen a nyitott panel.',
			'<h4 class="an-h4">Legtöbb időt vivő ügyek</h4><p class="an-sub">Ha egy ügytípus rendszeresen sok időt visz el, oda érdemes sablon, csomagár vagy szabály.</p>' + objT +
			'<h4 class="an-h4">Válaszírás ráfordítása</h4><p class="an-sub">Egy levélválasz megírására fordított percek (a válaszíró megnyitásától a küldésig vagy bezárásig).</p>' + rep +
			'<h4 class="an-h4">Fülváltások</h4><p class="an-sub">Sok ugrálás két fül között azt jelzi, hogy egy adat rossz helyen van – ide kell egy gomb vagy előnézet.</p>' + sw +
			'<h4 class="an-h4">Üresjárat napszak szerint</h4>' + idle);
	}
	/* v2.9.147: S8 ráfordítás és érték, S9 elvesztés okai, S10 rohadás */
	function anEff(e) {
		if (!e || !(e.rows || []).length) return '';
		return card('Ráfordítás és érték szolgáltatásonként', 'A deal-ekre és a hozzájuk kötött levelekre fordított panelidő (' + esc(e.from.replace(/-/g, '.')) + '-tól), a deal szolgáltatása szerint. A „megnyert érték / munkaóra” mutatja, mely ügyek fizetnek jól a ráfordított időhöz képest.',
			'<div class="au-tw"><table class="au-t an-t"><thead><tr><th>Szolgáltatás</th><th class="r">Deal</th><th class="r">Panelidő</th><th class="r">Átlag / deal</th><th class="r">Megnyert</th><th class="r">Megnyert érték</th><th class="r">Érték / munkaóra</th></tr></thead><tbody>' +
			e.rows.map(x => '<tr><td>' + esc(x.svc) + '</td><td class="r">' + x.n + '</td><td class="r"><b>' + dur(x.min) + '</b></td><td class="r">' + dur(Math.round(x.avg)) + '</td><td class="r">' + x.won + '<small>' + x.lost + ' elvesztett</small></td><td class="r">' + nf(x.won_v) + ' Ft</td><td class="r">' + (x.per_h ? nf(x.per_h) + ' Ft' : '–') + '</td></tr>').join('') + '</tbody></table></div>' +
			'<p class="an-note">Az új deal-eknél a megnyerés még hátravan, ezért az érték az idő múlásával nő. A telefonon és a Salesmate-ben töltött idő nem látszik.</p>');
	}
	function anLost(l) {
		if (!l || !l.n) return '';
		const mx = Math.max(...l.why.map(x => x.n));
		return card('Miért veszítünk', 'Az időszakban elvesztettnek jelölt ' + l.n + ' deal: az ok, és hogy melyik szakaszban estek ki.',
			'<div class="an-two an-lw"><div>' + l.why.map(x => '<div class="an-hr"><span>' + esc(x.k) + '</span><div class="an-bar"><i class="l" style="width:' + (x.n / mx * 100) + '%"></i></div><b>' + x.n + '</b></div>').join('') + '</div>' +
			'<div><b class="an-l">Melyik szakaszban estek ki</b>' + l.stage.map(x => '<div class="an-hr"><span>' + esc(x.k) + '</span><b>' + x.n + '</b><small>' + pct(x.n, l.n) + '</small></div>').join('') + '</div></div>' +
			(l.why[0] && /Nincs megadva/.test(l.why[0].k) ? '<p class="an-note">A legtöbb elvesztésnél nincs ok – ha elvesztéskor kötelezővé tennénk az ok kiválasztását (pl. ár, dátum foglalt, nem válaszolt, más szolgáltató), ez a táblázat sokkal többet mondana.</p>' : ''));
	}
	function anRot(r) {
		if (!r) return '';
		const H = Object.keys(r.hist || {}), hv = H.map(k => r.hist[k]), mx = Math.max(1, ...hv);
		return card('Rohadó deal-ek – most', 'Nyitott deal-ek, amelyeknél lejárt a szakasz türelmi ideje (Beállítások → Rohadás szerint).',
			'<div class="an-kpi"><div class="' + (r.n ? 'bad' : '') + '"><b>' + r.n + '</b><span>rohadó deal (' + pct(r.n, r.open) + ' a nyitottakból)</span></div><div><b>' + nf(r.v) + ' Ft</b><span>összértékük</span></div><div><b>' + (r.med == null ? '–' : String(r.med).replace('.', ',') + ' nap') + '</b><span>medián késés</span></div><div><b>' + r.open + '</b><span>nyitott deal összesen</span></div></div>' +
			'<div class="au-tw"><table class="au-t an-t"><thead><tr><th>Szakasz</th><th class="r">Rohadó</th><th class="r">Átlagos késés</th></tr></thead><tbody>' + r.stage.map(x => '<tr><td>' + esc(x.k) + '</td><td class="r"><b>' + x.n + '</b></td><td class="r">' + String(x.d).replace('.', ',') + ' nap</td></tr>').join('') + '</tbody></table></div>' +
			(r.own.length ? '<div class="an-own">' + r.own.map(o => '<span><b>' + esc(o.k) + '</b> ' + o.n + ' rohadó</span>').join('') + '</div>' : '') +
			(H.length > 1 ? '<div class="an-two an-one"><div><b class="an-l">Rohadó deal-ek száma naponként</b><div class="an-cols an-sm">' + H.map((k, i) => '<div class="an-col" title="' + esc(k.replace(/-/g, '.') + ': ' + hv[i]) + '"><div class="an-cb"><i class="l" style="height:' + (hv[i] / mx * 100) + '%;width:70%;background:#D9534F"></i></div></div>').join('') + '</div></div></div>' : '<p class="an-note">A napi számot mostantól minden nap eltároljuk, így pár nap múlva itt látszik a trend is.</p>'));
	}
	/* v2.9.148: S11 heti összefoglaló, S3 ismétlődő szövegek */
	function anWeek(w) {
		if (!w) return '';
		const c = w.cur, p = w.prev, d = (a, b, inv) => { if (a == null || b == null || a === b) return ''; const up = a > b; return '<i class="' + ((up !== !!inv) ? 'up' : 'dn') + '">' + (up ? '▲' : '▼') + '</i>'; };
		const K = [['Új deal', c.new, p.new, nf], ['Megnyert', c.won, p.won, nf], ['Megnyert érték', c.won_v, p.won_v, v => nf(v) + ' Ft'], ['Elvesztett', c.lost, p.lost, nf, 1], ['Beérkező levél', c.in, p.in, nf], ['Kimenő levél', c.out, p.out, nf], ['Első válasz (medián)', c.resp_med, p.resp_med, mins, 1], ['Aktív panelidő', c.act, p.act, dur]];
		return card('Ez a hét', 'Hétfőtől máig (' + esc(c.from.slice(5).replace('-', '.')) + '–' + esc(c.to.slice(5).replace('-', '.')) + '), összevetve az előző hét ugyanazon napjaival. A nyíl zöld, ha jó irányba változott.',
			'<div class="an-kpi an-wk">' + K.map(k => '<div><b>' + k[3](k[1]) + d(k[1], k[2], k[4]) + '</b><span>' + k[0] + '</span><small>előző hét: ' + k[3](k[2]) + '</small></div>').join('') + '</div>');
	}
	function anRep(r) {
		if (!r || !r.n) return '';
		return card('Újra és újra begépelt szövegek', 'A legutóbbi ' + r.n + ' kimenő levél kézzel írt bekezdései közül azok, amelyek sok különböző levélben visszatérnek, de egyik sablonban sincsenek benne (a számokat # jelöli). Ezek sablon- vagy gyorsszöveg-jelöltek.',
			(r.list.length ? '<div class="au-tw"><table class="au-t an-t"><thead><tr><th class="r">Levél</th><th>Szöveg</th></tr></thead><tbody>' + r.list.map(x => '<tr><td class="r"><b>' + x.n + '×</b></td><td>' + esc(x.t) + '</td></tr>').join('') + '</tbody></table></div>' : '<p class="cpx-muted">Nincs gyakran ismételt, sablonon kívüli szöveg.</p>') +
			'<p class="an-note">' + r.tpl + ' bekezdés sablonból jött (ezek nem szerepelnek a listában).</p>');
	}
	/* S12 */
	function anLoadH(l) {
		if (!l) return '';
		const DN = ['H', 'K', 'Sze', 'Cs', 'P', 'Szo', 'V'];
		const col = (L, lab) => { const mi = Math.max(1, ...L.map(x => Math.max(x.in, x.out))), ma = Math.max(1, ...L.map(x => x.act)); return '<div class="an-cols">' + L.map((x, i) => '<div class="an-col" title="' + esc(lab(i) + ': ' + x.in + ' beérkező, ' + x.out + ' kimenő levél, ' + dur(x.act) + ' aktív panelidő') + '"><div class="an-cb"><i class="in" style="height:' + (x.in / mi * 100) + '%"></i><i class="out" style="height:' + (x.out / mi * 100) + '%"></i><i class="act" style="height:' + (x.act / ma * 100) + '%"></i></div><small>' + lab(i) + '</small></div>').join('') + '</div>'; };
		const hrs = l.h.slice(6, 23);
		return card('Terhelés: mikor jönnek a levelek, és mikor dolgozunk', 'Beérkező és kimenő levelek, mellettük a panelben töltött aktív idő (a panelidő az elmúlt 90 napból van meg). Ha sok levél jön olyankor, amikor kevés az aktív idő, ott nő a válaszidő.',
			'<div class="an-two"><div><b class="an-l">Napszak (6–22 óra)</b>' + col(hrs, i => (i + 6) + 'h') + '</div><div><b class="an-l">A hét napjai</b>' + col(l.w, i => DN[i]) + '</div></div>' +
			'<div class="au-lg an-lg"><span><i class="in"></i>beérkező levél</span><span><i class="out"></i>kimenő levél</span><span><i class="act"></i>aktív panelidő</span></div>');
	}
	/* v2.9.140: a megjelenített órák (a használt időszak ±1 óra, legalább 4 óra), tengely, sáv, egérkövető buborék */
	function rng(days) {
		const f = (days || []).filter(d => d && (d.act || d.open));
		if (!f.length) return { a: 0, b: 1440 };
		let a = Math.min(...f.map(d => d.first)), b = Math.max(...f.map(d => d.last));
		a = Math.max(0, (Math.floor(a / 60) - 1) * 60); b = Math.min(1440, (Math.ceil(b / 60) + 1) * 60);
		while (b - a < 240) { if (a > 0) a -= 60; if (b - a < 240 && b < 1440) b += 60; if (a === 0 && b === 1440) break; }
		return { a, b };
	}
	function axH(R) {
		const st = R.b - R.a <= 720 ? 60 : 120, t = [];
		for (let m = R.a; m <= R.b; m += st) t.push(m);
		return '<div class="au-ax">' + t.map(m => '<i style="left:' + ((m - R.a) / (R.b - R.a) * 100) + '%">' + (m / 60) + '</i>').join('') + '</div>';
	}
	const BARS = [];
	function barH(d, R) {
		const i = BARS.push({ d, R }) - 1, w = R.b - R.a; let out = '';
		const s = d.bar || '';
		let k = 0;
		while (k < s.length) { const c = s[k]; let j = k; while (j < s.length && s[j] === c) j++; if (c !== '0') { const x0 = Math.max(R.a, k * 5), x1 = Math.min(R.b, j * 5); if (x1 > x0) out += '<i class="a' + c + '" style="left:' + ((x0 - R.a) / w * 100) + '%;width:' + ((x1 - x0) / w * 100) + '%"></i>'; } k = j; }
		return '<div class="au-bar" data-bi="' + i + '" style="--hw:' + (6000 / w) + '%">' + out + '<b class="au-hl"></b></div>';
	}
	let tip = null;
	const tipHide = () => { if (tip) tip.hidden = true; document.querySelectorAll('.au-hl.on').forEach(x => x.classList.remove('on')); };
	document.addEventListener('mousemove', e => {
		const el = e.target.closest && e.target.closest('.au-bar[data-bi]');
		if (!el) { tipHide(); return; }
		const B = BARS[Number(el.dataset.bi)]; if (!B) return;
		const rc = el.getBoundingClientRect(), fx = Math.max(0, Math.min(1, (e.clientX - rc.left) / rc.width)), m = Math.round(B.R.a + fx * (B.R.b - B.R.a));
		const sg = (B.d.seg || []).find(x => m >= x.a && m <= x.b + 1);
		if (!tip) { tip = document.createElement('div'); tip.className = 'au-tip'; document.body.appendChild(tip); }
		const kod = B.d.bar ? B.d.bar[Math.min(287, Math.floor(m / 5))] : '0';
		tip.innerHTML = '<b>' + hm(Math.min(1439, m)) + '</b>' + (sg ? ' · <span class="' + (sg.x ? 'ta' : 'tn') + '">' + (sg.x ? 'aktív' : 'nyitva, nem dolgozott') + '</span><div>' + (sg.s === 'reply' ? '✍ levelet ír · ' : '') + esc(tabName(sg.t)) + (sg.ol ? ' · ' + esc(sg.ol) : '') + '</div>' + '<small>' + hm(sg.a) + '–' + hm(Math.min(1439, sg.b + 1)) + '</small>' : kod !== '0' && kod ? ' · ' + (kod === '2' ? 'aktív' : 'nyitva') + (B.d.seg ? '' : '<div><small>(a részletek csak 31 napnál rövidebb időszaknál)</small></div>') : ' · <span class="tn">nem volt a panelben</span>');
		tip.hidden = false;
		const tw = tip.offsetWidth, th = tip.offsetHeight;
		tip.style.left = Math.max(8, Math.min(window.innerWidth - tw - 8, e.clientX - tw / 2)) + 'px';
		tip.style.top = (rc.top - th - 8 < 4 ? rc.bottom + 8 : rc.top - th - 8) + 'px';
		const hl = el.querySelector('.au-hl'); document.querySelectorAll('.au-hl.on').forEach(x => { if (x !== hl) x.classList.remove('on'); });
		if (hl) { hl.classList.add('on'); hl.style.left = (fx * 100) + '%'; }
	});
	window.addEventListener('scroll', tipHide, true);
	/* 288 db 5 perces sáv → összefüggő szakaszok (0 nincs, 1 nyitva, 2 aktív) */
	function bar(s) {
		if (!s) return '';
		let out = '', i = 0;
		while (i < s.length) { const c = s[i]; let j = i; while (j < s.length && s[j] === c) j++; if (c !== '0') out += '<i class="a' + c + '" style="left:' + (i / 2.88) + '%;width:' + ((j - i) / 2.88) + '%" title="' + hm(i * 5) + '–' + hm(Math.min(1440, j * 5)) + (c === '2' ? ' aktív' : ' nyitva') + '"></i>'; i = j; }
		return out;
	}
	async function load() {
		const main = S.main;
		if (!main || !main.isConnected) return;
		const box = main.querySelector('.au-box');
		let r;
		/* v2.9.58: kérés-sorszám – gyors szűrő-/lapváltásnál a régebbi válasz nem írja felül az újat */
		const my = ++S.seq;
		try { r = await post('cp_audit_list', Object.assign({ p: S.p }, qs())); } catch (e) { if (my !== S.seq) return; S.err = e.message; box.innerHTML = '<div class="cpx-empty err">' + esc(e.message) + '</div>'; return; }
		if (my !== S.seq || !main.isConnected) return;
		S.err = '';
		S.data = r;
		const sel = main.querySelector('[data-f="who"]');
		sel.innerHTML = '<option value="">Mindenki</option>' + r.whos.map(w => '<option' + (w === S.f.who ? ' selected' : '') + '>' + esc(w) + '</option>').join('');
		const pages = Math.max(1, Math.ceil(r.total / 100));
		box.innerHTML = r.rows.length ?
			'<div class="au-n">' + r.total + ' bejegyzés' + (pages > 1 ? ' · ' + (r.p + 1) + '. oldal / ' + pages : '') + '</div><div class="au-tw"><table class="au-t"><thead><tr><th>Időpont</th><th>Ki</th><th>Terület</th><th>Mit csinált</th></tr></thead><tbody>' +
			r.rows.map(l => '<tr class="a-' + esc(l.action) + '"><td class="au-at">' + esc(when(l.at)) + '</td><td class="au-who">' + esc(l.who || '–') + (l.role ? '<small>' + esc(l.role) + '</small>' : '') + '</td><td class="au-ar">' + esc(AN[l.area] || l.area) + '</td><td><b>' + esc(l.label) + '</b>' +
				(l.summary ? '<div class="au-s">' + esc(l.summary) + '</div>' : '') + objLink(l.obj) + '</td></tr>').join('') + '</tbody></table></div>' +
			(pages > 1 ? '<div class="au-pg"><button type="button" class="cpx-btn ghost" data-pg="-1"' + (r.p ? '' : ' disabled') + '>← Újabbak</button><button type="button" class="cpx-btn ghost" data-pg="1"' + (r.p + 1 < pages ? '' : ' disabled') + '>Régebbiek →</button></div>' : '') :
			'<p class="cpx-muted">' + (Object.keys(qs()).length ? 'Nincs a szűrésnek megfelelő bejegyzés.' : 'Még nincs bejegyzés. Az első belépéstől vagy módosítástól itt látod, ki mit csinált.') + '</p>';
		box.querySelectorAll('.au-go').forEach(a => a.addEventListener('click', e => { e.preventDefault(); go(a.dataset.k, Number(a.dataset.id)); }));
		box.querySelectorAll('[data-pg]').forEach(b => b.addEventListener('click', () => { S.p = Math.max(0, S.p + Number(b.dataset.pg)); load(); main.scrollIntoView && window.scrollTo(0, 0); }));
	}
	function status(s) { if (S.mode === 'an') { s.textContent = A.err || (A.d ? 'Számolva: ' + A.d.at : ''); s.className = 'cpx-status' + (A.err ? ' err' : ''); return; } if (S.mode === 'use') { s.textContent = U.err || ''; s.className = 'cpx-status' + (U.err ? ' err' : ''); return; } s.textContent = S.err || (S.data ? S.data.total + ' naplóbejegyzés' : ''); s.className = 'cpx-status' + (S.err ? ' err' : ''); }
	async function refresh() { if (S.main && S.main.isConnected) { if (S.mode === 'gep') await gLoad(); else if (S.mode === 'an') await anLoad(true); else if (S.mode === 'use') await useLoad(); else await load(); } }
	/* értesítésből vagy linkből: „naplo:hasznalat” */
	function deep(arg) { if (String(arg || '') === 'hasznalat') nav('use'); if (String(arg || '') === 'elemzes') nav('an'); }
	/* 2026-12-03: önálló Szelfigépek menüpont */
	function gep(main) { S.main = main; S.mode = 'gep'; gView(main); }
	window.CPAudit = { view, status, refresh, deep, gep };

	const css = document.createElement('style');
	css.textContent = '.au{max-width:1100px}.au-head h2{margin:0 0 4px;font:800 20px "Plus Jakarta Sans",sans-serif}.au-head p{margin:0 0 10px;font-size:13.5px;color:var(--ink)}' +
		'.au-f{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px}.au-f select,.au-f input{border:1px solid var(--li);border-radius:8px;padding:6px 8px;font:13px Inter,sans-serif;background:#fff;color:var(--ink)}.au-f label{font-size:12.5px;color:var(--mu);display:inline-flex;gap:4px;align-items:center}' +
		'.au-f input[type=search]{flex:1;min-width:180px}.au-csv{margin-left:auto;text-decoration:none}.au-n{font-size:12.5px;color:var(--mu);margin-bottom:6px}' +
		'.au-tw{background:#fff;border:1px solid var(--li);border-radius:12px;overflow:auto}.au-t{width:100%;border-collapse:collapse;font-size:13px}.au-t th{text-align:left;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;color:var(--mu);padding:8px 10px;border-bottom:1px solid var(--li);background:#FAF8F5}' +
		'.au-t td{padding:7px 10px;border-bottom:1px solid #F0ECE6;vertical-align:top}.au-at{white-space:nowrap;color:var(--mu);font-variant-numeric:tabular-nums}.au-who{white-space:nowrap;font-weight:600}.au-who small{display:block;font-weight:400;color:var(--mu);font-size:11.5px}.au-ar{white-space:nowrap;color:var(--mu)}' +
		'.au-s{color:var(--ink);opacity:.85;word-break:break-word;margin-top:1px}.au-go{color:#2F5BD8;font-weight:600;text-decoration:none;font-size:12.5px}.a-login_fail td{background:#FDECEA}.au-pg{display:flex;gap:8px;justify-content:center;margin-top:10px}' +
		'.au{min-width:0;max-width:min(1100px,100%)}.au-pre{max-width:100%;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch}.au-pre::-webkit-scrollbar{display:none}.au-pre button{flex:0 0 auto}' +
		'@media (max-width:760px){.au{overflow-x:clip}.au-f select,.au-f input{width:100%;min-width:0;max-width:100%;box-sizing:border-box;font-size:16px}.au-f input[type=date]{-webkit-appearance:none;appearance:none;display:block;min-height:38px}.au-f input[type=search]{grid-column:1 / -1}.au-f .au-csv{grid-column:1 / -1;text-align:center}' +
		'.au-t:not(.au-ut):not(.an-t) thead{display:none}.au-t:not(.au-ut):not(.an-t),.au-t:not(.au-ut):not(.an-t) tbody,.au-t:not(.au-ut):not(.an-t) tr,.au-t:not(.au-ut):not(.an-t) td{display:block;width:auto}.au-t:not(.au-ut):not(.an-t) tr{padding:9px 12px;border-bottom:1px solid #F0ECE6}.au-t:not(.au-ut):not(.an-t) td{padding:0;border:0}.au-t:not(.au-ut):not(.an-t) td.au-at,.au-t:not(.au-ut):not(.an-t) td.au-who{display:inline;font-size:12.5px}.au-t:not(.au-ut):not(.an-t) td.au-who small{display:inline;margin-left:4px}.au-t:not(.au-ut):not(.an-t) td.au-at:after{content:" · "}.au-t:not(.au-ut):not(.an-t) td:last-child{margin-top:3px;overflow-wrap:anywhere}}' +
		'@media (max-width:760px){.au-f{display:grid;grid-template-columns:1fr 1fr;gap:8px}.au-f .au-pre{grid-column:1 / -1;display:flex}.au-f label{display:flex;flex-direction:column;align-items:stretch;gap:2px;min-width:0}.au-f label input{width:100%;min-width:0;box-sizing:border-box;font-size:16px}.au-seg{max-width:100%;overflow-x:auto}}' +
		'.au-seg a{border-radius:999px;padding:6px 14px;font:700 13px "Plus Jakarta Sans",sans-serif;color:var(--mu);text-decoration:none;white-space:nowrap}.au-seg a.on{background:var(--n);color:#fff}.au-seg a:not(.on):hover{color:var(--n)}.au-seg a:focus-visible{outline:2px solid #2F5BD8;outline-offset:2px}.au-ht{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:4px}.au-ht h2{margin:0}.au-pre button{white-space:nowrap}.au-t .r{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}' +
		'.au-dc{min-width:160px;max-width:320px}.au-do{font-size:12.5px;color:var(--ink);overflow-wrap:anywhere}.au-do a{color:#2F5BD8;text-decoration:none;font-weight:600}' +
		'.au-br{display:flex;flex-direction:column;gap:6px}.au-brr{display:grid;grid-template-columns:120px minmax(0,1fr) 104px;gap:10px;align-items:center}.au-brl{font-size:12.5px;font-weight:600;overflow-wrap:anywhere}.au-brb{position:relative;height:14px;background:#F5F3EF;border-radius:4px;overflow:hidden}.au-brb i{position:absolute;left:0;top:0;bottom:0;border-radius:4px}.au-brb i.a1{background:#BFD0F6}.au-brb i.a2{background:#2F5BD8}' +
		'.au-obj{margin-top:10px;border-top:1px solid #F0ECE6;padding-top:8px;font-size:12.5px}.au-obj > b{display:block;margin-bottom:4px}.au-objr{display:flex;justify-content:space-between;gap:10px;padding:3px 0}.au-objr a{color:#2F5BD8;text-decoration:none}.au-objr > span:first-child{min-width:0;overflow-wrap:anywhere}.au-cpn{font-size:11.5px;color:var(--mu);margin:8px 0 0}' +
		'.au-dom{display:none}@media (max-width:760px){.au-dom{display:block;font-weight:400;margin-top:2px}}.au-ut tbody tr{cursor:pointer}.au-ut tbody tr:hover td{background:#FAF8F5}.au-ut tr.on td{background:#EEF3FD}.au-ut tr.nil td{color:var(--mu)}.au-ut tr:focus-visible{outline:2px solid #2F5BD8;outline-offset:-2px}' +
		'.au-live{display:inline-block;width:8px;height:8px;border-radius:50%;background:#17A34A;margin-right:6px;box-shadow:0 0 0 3px #DDF3E6;vertical-align:1px}.au-h3{font:700 15px "Plus Jakarta Sans",sans-serif;margin:18px 0 8px}.au-h3 small{font:400 12px Inter,sans-serif;color:var(--mu)}' +
		'.au-tl{background:#fff;border:1px solid var(--li);border-radius:12px;padding:10px 12px}.au-tlh,.au-tlr{display:grid;grid-template-columns:96px minmax(0,1fr) 104px;gap:10px;align-items:center}.au-tlr{padding:5px 0;border-top:1px solid #F0ECE6}.au-ax{position:relative;height:16px;font-size:10.5px;color:var(--mu)}.au-ax i{position:absolute;transform:translateX(-50%);font-style:normal}.au-ax i:first-child{transform:none}.au-ax i:last-child{transform:translateX(-100%)}' +
		'.au-dl{font-size:12.5px;font-weight:600;font-variant-numeric:tabular-nums}.au-dl small,.au-tn small{display:block;font-weight:400;color:var(--mu);font-size:11px}.au-tn{text-align:right;font-size:12.5px;font-variant-numeric:tabular-nums}' +
		'.au-bar{position:relative;height:16px;border-radius:4px;background:repeating-linear-gradient(90deg,#F5F3EF 0,#F5F3EF calc(25% - 1px),#E6E3DE calc(25% - 1px),#E6E3DE 25%)}.au-bar i{position:absolute;top:0;bottom:0;min-width:2px}.au-bar i.a1,.au-lg i.a1{background:#BFD0F6}.au-bar i.a2,.au-lg i.a2{background:#2F5BD8}' +
		'.au-lg{display:flex;gap:14px;margin-top:8px;font-size:11.5px;color:var(--mu)}.au-lg i{display:inline-block;width:12px;height:8px;border-radius:2px;margin-right:5px}' +
		'@media (max-width:760px){.au-tlh,.au-tlr{grid-template-columns:70px minmax(0,1fr) 70px;gap:6px}.au-ut th:nth-child(3),.au-ut td:nth-child(3),.au-ut th:nth-child(4),.au-ut td:nth-child(4),.au-ut th:nth-child(5),.au-ut td:nth-child(5){display:none}.au-ut td.au-who{white-space:normal;overflow-wrap:anywhere}.au-ut th:nth-child(7){display:none}.au-ut td.au-dc{display:none}.au-brr{grid-template-columns:84px minmax(0,1fr) 70px;gap:6px}.au-ut .au-at{white-space:normal}.au-ut th.r{white-space:normal}.au-ut td.au-who{overflow-wrap:normal}.au-ut th,.au-ut td{padding-left:6px;padding-right:6px}}' +
		'@media (max-width:760px){.au-csv{margin-left:0}.au-t th:nth-child(3),.au-t td:nth-child(3){display:none}}';
	css.textContent += '.au-ck{width:15px;height:15px;margin:0 7px 0 0;vertical-align:-2px;accent-color:#2F5BD8;cursor:pointer}.au-cmph{font-size:12.5px;color:var(--mu);margin:12px 0 0}' +
		'.au-cmpx{border:1px solid var(--li);background:#fff;border-radius:999px;padding:2px 10px;font:500 12px Inter,sans-serif;color:var(--mu);cursor:pointer;margin-left:8px;vertical-align:2px}.au-cmpx:hover{color:var(--ink)}' +
		'.au-cday{font:700 12.5px Inter,sans-serif;margin:10px 0 2px;padding-top:8px;border-top:2px solid #E6E3DE;font-variant-numeric:tabular-nums}.au-cmp .au-tlh + .au-cday{border-top:0;padding-top:2px}.au-cmp .au-cr{border-top:0;padding:3px 0}.au-cmp .au-cr .au-dl{font-weight:600;overflow-wrap:anywhere}.au-cmp .au-cr.nil .au-dl{color:var(--mu);font-weight:400}' +
		'.au-csum{display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:10px;padding-top:8px;border-top:1px solid #F0ECE6;font-size:12.5px;font-variant-numeric:tabular-nums}' +
		'.au-ctot{flex-basis:100%;font-size:13.5px}.au-ctot b{margin-right:4px}' +
		'@media (max-width:760px){.au-ck{width:18px;height:18px}}' +
		/* v2.9.140: nagyobb, egérrel bejárható idővonal */
		'.au-bar{height:30px;border-radius:6px;background:repeating-linear-gradient(90deg,transparent 0,transparent calc(var(--hw,25%) - 1px),#E6E3DE calc(var(--hw,25%) - 1px),#E6E3DE var(--hw,25%)),#F5F3EF;cursor:crosshair}.au-bar i{border-radius:3px}.au-tlr{padding:7px 0}.au-cmp .au-cr{padding:5px 0}' +
		'.au-hl{position:absolute;top:-4px;bottom:-4px;width:2px;margin-left:-1px;background:#141C33;border-radius:1px;display:none;pointer-events:none}.au-hl.on{display:block}' +
		'.au-tip{position:fixed;z-index:10070;background:#141C33;color:#fff;border-radius:8px;padding:7px 10px;font:12.5px/1.4 Inter,sans-serif;box-shadow:0 8px 24px rgba(20,28,51,.25);pointer-events:none;max-width:320px}.au-tip b{font-variant-numeric:tabular-nums}.au-tip div{margin-top:2px;overflow-wrap:anywhere}.au-tip small{display:block;color:#AEB4C2;font-size:11px;font-variant-numeric:tabular-nums}.au-tip .ta{color:#9DB8FF;font-weight:600}.au-tip .tn{color:#C9CDD6}' +
		'.au-lgh{margin-left:auto;font-style:italic}@media (hover:none){.au-lgh{display:none}}' +
		/* v2.9.145: Elemzés */
		'.an .au-box{display:flex;flex-direction:column;gap:6px}.an-c{margin-bottom:6px}.an-sub{margin:-4px 0 8px;font-size:12.5px;color:var(--mu);max-width:760px}.an-note,.an-ft{font-size:11.5px;color:var(--mu);margin:6px 0 0}' +
		'.an-t td small{display:block;color:var(--mu);font-size:11px;font-weight:400}.an-t tr.an-tot td{font-weight:700;background:#FAF8F5}.an-bar{display:flex;height:14px;min-width:120px;background:#F5F3EF;border-radius:4px;overflow:hidden}.an-bar i{display:block;height:100%}' +
		'.an-bar .w,.an-lg .w{background:#1F9D55}.an-bar .l,.an-lg .l{background:#D9534F}.an-bar .o,.an-lg .o{background:#C9CFDA}.an-lg i{display:inline-block;width:12px;height:8px;border-radius:2px;margin-right:5px}' +
		'.an-own{display:flex;flex-wrap:wrap;gap:4px 18px;margin:8px 0;font-size:12.5px}.an-kpi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:8px}.an-kpi div{background:#fff;border:1px solid var(--li);border-radius:12px;padding:10px 12px}.an-kpi b{display:block;font:800 22px "Plus Jakarta Sans",sans-serif}.an-kpi span{font-size:12px;color:var(--mu)}.an-kpi .bad{border-color:#F3C2BF;background:#FDF1F0}.an-kpi .bad b{color:#B42318}' +
		'.an-two{display:grid;grid-template-columns:3fr 2fr;gap:14px;background:#fff;border:1px solid var(--li);border-radius:12px;padding:12px}.an-l{font-size:12px;color:var(--mu)}.an-cols{display:flex;gap:4px;align-items:flex-end;height:150px;margin-top:6px}.an-col{flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;min-width:0;height:100%}.an-cb{flex:1;width:100%;display:flex;align-items:flex-end;justify-content:center;gap:1px}.an-cb i{display:block;width:30%;border-radius:2px 2px 0 0;min-height:1px}.an-cb .in,.an-lg .in{background:#2F5BD8}.an-cb .out,.an-lg .out{background:#7FA2F0}.an-cb .act,.an-lg .act{background:#F2A33A}.an-col small{font-size:10.5px;color:var(--mu)}' +
		'.an-h4{font:700 13px Inter,sans-serif;margin:12px 0 2px}.an-pairs{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0}.an-pairs span{background:#fff;border:1px solid var(--li);border-radius:999px;padding:3px 10px;font-size:12px}.an-one{grid-template-columns:1fr}.an-cb .op,.an-lg .op{background:#BFD0F6}.an-cb .ac,.an-lg .ac{background:#2F5BD8}.an-col .an-pc{font-size:9.5px}.an-cb .op .ac{width:auto;border-radius:0}.an-hr{display:grid;grid-template-columns:minmax(0,180px) minmax(0,1fr) auto auto;gap:8px;align-items:center;font-size:12.5px;padding:3px 0}.an-hr span{overflow-wrap:anywhere}.an-hr small{color:var(--mu)}.an-lw{grid-template-columns:3fr 2fr}.an-lw>div:last-child .an-hr{grid-template-columns:minmax(0,1fr) auto auto}.an-sm{height:70px}.cpx-main:has(.au-ut),.cpx-main:has(.au.an){max-width:none}.au:has(.au-ut),.au.an{max-width:min(1600px,100%)}.au-ut .au-dc{max-width:520px}.au-ut td.au-who small.au-dom{display:none}@media (max-width:760px){.au-ut td.au-who small.au-dom{display:block}}.an-wk{grid-template-columns:repeat(4,minmax(0,1fr))}.an-wk b{font-size:19px}.an-wk b i{font-style:normal;font-size:11px;margin-left:6px;vertical-align:3px}.an-wk i.up{color:#1F9D55}.an-wk i.dn{color:#B42318}.an-wk small{display:block;font-size:11px;color:var(--mu);margin-top:2px}' +
		'.srv-st{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;border-radius:12px;padding:10px 14px;margin-bottom:8px;font-size:13px}.srv-st b{font:800 15px \"Plus Jakarta Sans\",sans-serif}.srv-st.ok{background:#E6F4EA;color:#1E5B34}.srv-st.mid{background:#FFF4DE;color:#7A4A0B}.srv-st.bad{background:#FBE3E1;color:#8E2A22}' +
		'.gp-shot{position:fixed;inset:0;background:rgba(14,18,32,.72);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px}.gp-shot figure{margin:0;max-width:min(1280px,100%);max-height:100%;display:flex;flex-direction:column;gap:8px}.gp-shot img{max-width:100%;max-height:calc(100vh - 90px);object-fit:contain;border-radius:8px;background:#000}.gp-shot figcaption{color:#fff;font-size:13px;display:flex;justify-content:space-between;align-items:center;gap:8px}' +
		'.gp-devs{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:12px;margin:0 0 10px}' +
		'.gp-d{background:#fff;border:1px solid var(--li);border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;gap:8px;min-width:0;box-shadow:0 1px 2px rgba(20,24,36,.04)}.gp-d.live{border-color:#BFE3CC}.gp-d.warn{border-color:#F0C9C4}.gp-d.off{opacity:.55}' +
		'.gp-dh{display:flex;align-items:flex-start;gap:8px;min-width:0}.gp-dh b{font:700 15px Inter,sans-serif;flex:1;min-width:0;overflow-wrap:anywhere}.gp-dot{flex:none;width:8px;height:8px;margin-top:7px;border-radius:50%;background:#C9C4BB}.gp-dot.on{background:#17A34A;box-shadow:0 0 0 3px #DDF3E6}' +
		'.gp-vb{flex:none;margin-top:1px;font:600 11.5px Inter,sans-serif;font-variant-numeric:tabular-nums;padding:2px 8px;border-radius:999px;background:#E8F5EC;color:#1E6B3A}.gp-vb.new{background:#FFF1D6;color:#8A4B00}' +
		'.gp-d small.gp-ago{color:var(--mu);font-size:12.5px;margin-top:-4px;font-variant-numeric:tabular-nums}' +
		'.gp-note{margin:0;font-size:12.5px;color:var(--mu);line-height:1.4}.gp-note b{font-weight:700}.gp-note.new{color:#8A4B00}.gp-note.ok{color:#1E6B3A;font-weight:600}.gp-note.bad{color:#9B2C1F;font-weight:600}' +
		'.gp-more{margin-top:-2px}.gp-more summary{cursor:pointer;font-size:12.5px;color:var(--mu);width:max-content}.gp-more summary:hover{color:var(--ink,#1A1F2B)}.gp-mb{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center}.gp-mb .cpx-btn{margin-top:0}.gp-can{font-size:12.5px;display:flex;gap:6px;align-items:center;flex-wrap:wrap}.gp-can small{color:var(--mu);font-size:12px}' +
		'.gp-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:2px}.gp-btns .cpx-btn{margin:0}.gp-upbtn{background:#1A1F2B;color:#fff;border-color:#1A1F2B}.gp-upd{font-weight:600}.gp-upd.ok{color:#1E5B34!important}.gp-upd.bad{color:#9B2C1F!important}.gp-t td{vertical-align:top}.gp-at{white-space:nowrap;font-variant-numeric:tabular-nums;font-weight:600}.gp-at small{display:block;font-weight:400;color:var(--mu);font-size:11.5px}.gp-r div{font-size:13px;overflow-wrap:anywhere}.gp-r .bad{color:#9B2C1F;font-weight:600}.gp-cs{display:flex;flex-wrap:wrap;gap:4px;margin:5px 0 2px}.gp-c{background:#F1EFEA;border-radius:999px;padding:1px 8px;font-size:11.5px;color:#4A5163;overflow-wrap:anywhere}.gp-c.ok{background:#E6F4EA;color:#1E5B34}.gp-c.bad{background:#FDECEA;color:#9B2C1F}' +
		'.gp-t details summary{cursor:pointer;font-size:12.5px;color:#2F5BD8;margin-top:4px}.gp-log{max-height:420px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font:11.5px/1.45 ui-monospace,Menlo,Consolas,monospace;background:#F7F6F3;border:1px solid var(--li);border-radius:8px;padding:8px 10px;margin:6px 0 0}.gp-log mark{background:#FDECEA;color:#9B2C1F}' +
		'@media (max-width:760px){.gp-t th:nth-child(2),.gp-t td:nth-child(2){display:none}}' +
		/* v2.9.408: gépenkénti sávok */
		'.gp-ev{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:6px 0}.gp-ev span{flex:1;min-width:140px;font-size:13.5px}.gp-ev small{color:var(--mu)}.gp-ev .cpx-btn{min-width:52px;font-weight:700}' +
		'.gp-xr{display:flex;gap:12px;align-items:center;margin:0 0 8px}.gp-xr img{width:120px;height:auto;border-radius:8px;flex-shrink:0}.gp-xr div{display:flex;flex-direction:column;gap:2px}.gp-xr small{color:var(--mu)}' +
		'.gp-kh{color:var(--mu);font-size:13.5px;margin:0 0 8px}.gp-kt{overflow-x:auto}.gp-kt td{vertical-align:middle}.gp-ka{display:flex;flex-wrap:wrap;gap:6px}.gp-kdel{color:#C2392F}.gp-koff{color:#C2392F}.gp-kv{display:block;margin-top:4px;user-select:all;font-size:12px;overflow-wrap:anywhere}.gp-knew{display:flex;flex-wrap:wrap;gap:8px;align-items:center;background:#E3F4EB;border-radius:10px;padding:10px 12px;margin:0 0 10px}.gp-knew code{user-select:all;overflow-wrap:anywhere;font-size:13px}.gp-knote{background:#FCF0DC;border-radius:10px;padding:8px 12px;margin:0 0 10px}.gp-kadd{display:flex;gap:8px;margin:10px 0 4px;flex-wrap:wrap}.gp-kadd input{flex:1;min-width:180px;padding:8px 10px;border:1px solid #E7E2DA;border-radius:8px;font:inherit}' +
		'.gp-ops{flex-basis:100%;color:var(--ink);font-weight:600}.gp-h{font:700 15px Inter,sans-serif;margin:18px 0 8px}.gp-d.live{border-color:#CFE9D8}.gp-ago{font-variant-numeric:tabular-nums}.gp-evt{display:flex;flex-direction:column;gap:2px;padding:8px 10px;background:#F7F6F3;border-radius:10px}.gp-evm{display:flex;flex-wrap:wrap;gap:2px 12px;font-size:12.5px;color:var(--mu)}.gp-deal{border:0;background:none;padding:0;font:600 13px Inter,sans-serif;color:#2F5BD8;text-align:left;cursor:pointer;overflow-wrap:anywhere}.gp-deal:hover{text-decoration:underline}.gp-gal{font-size:12.5px;font-weight:600;color:#2F5BD8;text-decoration:none;white-space:nowrap;margin-left:auto}.gp-gal:hover{text-decoration:underline}' +
		'.gp-pr{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:3px}.gp-pr li{background:#FDECEA;color:#9B2C1F;border-radius:8px;padding:3px 8px;font-size:12.5px;line-height:1.35;overflow-wrap:anywhere}.gp-okk{color:#1E5B34!important;font-weight:600}' +
		'.gp-sum{font-size:13.5px;color:var(--mu);margin-right:auto}.gp-sum b{color:var(--ink,#1A1F2B)}.gp-sum b.bad{color:#9B2C1F}' +
		'.gp-list{display:flex;flex-direction:column;gap:10px}.gp-m{background:#fff;border:1px solid var(--li);border-radius:14px;padding:12px 14px;display:flex;flex-direction:column;gap:6px}.gp-m.off{background:#FBFAF8}.gp-m.hasbad{border-color:#F0C9C4}' +
		'.gp-mh{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px}.gp-mh>b{font-size:15px;display:flex;align-items:center;overflow-wrap:anywhere}.gp-mh>b i{display:inline-block;flex-shrink:0;width:9px;height:9px;border-radius:50%;background:#C9C4BB;margin-right:8px}.gp-mh>b i.on{background:#17A34A;box-shadow:0 0 0 3px #DDF3E6}' +
		'.gp-mh small{color:var(--mu);font-size:12.5px;font-variant-numeric:tabular-nums}.gp-mh .gp-btns{margin:0 0 0 auto}.gp-bad{background:#FDECEA;color:#9B2C1F;border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600}' +
		'.gp-m .gp-cs{margin:0}.gp-m .gp-upd{font-size:12.5px;color:var(--mu)}.gp-none{margin:0;font-size:12.5px;color:var(--mu)}' +
		'.gp-ev>summary{cursor:pointer;font-size:13px;font-weight:600;color:#2F5BD8;display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline}.gp-last{font-weight:400;color:var(--mu);font-size:12.5px;overflow-wrap:anywhere}.gp-last.bad{color:#9B2C1F}' +
		'.gp-evl{list-style:none;margin:8px 0 4px;padding:0;border-top:1px solid var(--li);max-height:360px;overflow:auto}.gp-evl li{display:grid;grid-template-columns:92px minmax(0,1fr);gap:10px;padding:5px 2px;border-bottom:1px solid #F1EFEA;font-size:13px}.gp-evl time{color:var(--mu);font-variant-numeric:tabular-nums;white-space:nowrap}.gp-evl span{overflow-wrap:anywhere}.gp-evl li.bad span{color:#9B2C1F}.gp-evl em{font-style:normal;font-weight:700;background:#F1EFEA;border-radius:6px;padding:0 6px;margin-right:2px}' +
		'.gp-lg>summary{cursor:pointer;font-size:12.5px;color:#2F5BD8;margin-top:6px}' +
		'@media (max-width:760px){.gp-mh .gp-btns{margin-left:0;width:100%}.gp-evl li{grid-template-columns:78px minmax(0,1fr)}}' +
		/* 12-13: flottaáttekintés */
		'.gx{--ac:#6A4DE8;--ac2:#F1EDFF;--ac3:#E4DDFF;--okc:#15803D;--okb:#E6F6EC;--wc:#C2410C;--wb:#FFF1E2;--bc:#B91C1C;--bb:#FDECEC;--card:#fff;--bd:#ECE8F4;--sh:0 1px 2px rgba(31,22,64,.04),0 6px 18px rgba(31,22,64,.05)}' +
		'.gx .gx-i{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.gx .gx-i.sm{width:13px;height:13px;stroke-width:2.4}' +
		'.gx-head{display:flex;align-items:center;gap:12px;margin:0 0 14px;flex-wrap:wrap}.gx-head>div{flex:1;min-width:220px}.gx-head h2{margin:0;font:800 24px/1.15 "Plus Jakarta Sans",sans-serif;letter-spacing:-.01em}.gx-head p{margin:3px 0 0;color:var(--mu);font-size:13.5px}' +
		'.gx-search{display:flex;align-items:center;gap:8px;background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:0 12px;height:40px;min-width:min(320px,100%);color:var(--mu)}.gx-search svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round}.gx-search input{border:0;outline:0;background:none;font:14px Inter,sans-serif;flex:1;min-width:0;color:var(--ink,#1A1F2B)}.gx-search:focus-within{border-color:var(--ac);box-shadow:0 0 0 3px var(--ac2)}' +
		'.gx-ib{width:40px;height:40px;border-radius:50%;border:1px solid var(--bd);background:var(--card);display:grid;place-items:center;cursor:pointer;color:#3B3F55}.gx-ib:hover{border-color:var(--ac);color:var(--ac)}.gx-ib svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}' +
		'.gx-kpi{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:10px;margin:0 0 12px}.gx-k{display:flex;align-items:center;gap:12px;padding:14px;background:var(--card);border:1px solid var(--bd);border-radius:16px;box-shadow:var(--sh);cursor:pointer;text-align:left;font:inherit;color:inherit;transition:border-color .15s,box-shadow .15s}' +
		'.gx-k:hover{border-color:var(--ac3)}.gx-k.on{border-color:var(--ac);box-shadow:0 0 0 1px var(--ac),var(--sh)}.gx-kic{width:42px;height:42px;border-radius:50%;display:grid;place-items:center;flex:none;background:#F2F1F6;color:#4B4F66}.gx-kic .gx-i{width:20px;height:20px}' +
		'.gx-k.k-on .gx-kic{background:var(--okb);color:var(--okc)}.gx-k.k-idle .gx-kic{background:var(--ac2);color:var(--ac)}.gx-k.k-warn .gx-kic{background:var(--wb);color:var(--wc)}.gx-k.k-down .gx-kic{background:var(--bb);color:var(--bc)}.gx-k.k-ev{background:linear-gradient(135deg,#F6F3FF,#fff)}.gx-k.k-ev .gx-kic{background:var(--ac2);color:var(--ac)}' +
		'.gx-kt{display:flex;flex-direction:column;min-width:0}.gx-kt b{font:800 24px/1.05 "Plus Jakarta Sans",sans-serif;font-variant-numeric:tabular-nums;color:#16182A}.gx-kt span{font-size:12.5px;color:#3B3F55;margin-top:2px}.gx-kt small{font-size:12px;color:var(--mu);font-variant-numeric:tabular-nums}' +
		'.gx-row3{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.15fr) minmax(0,1fr);gap:12px;margin:0 0 12px}.gx-box{background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:14px 16px;box-shadow:var(--sh);min-width:0}.gx-box h3{margin:0;font:700 15px "Plus Jakarta Sans",sans-serif;display:flex;align-items:center;gap:6px}' +
		'.gx-bh{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 8px}.gx-bh select,.gx-bar select{font:500 12.5px Inter,sans-serif;padding:6px 10px;border:1px solid var(--bd);border-radius:10px;background:#fff;color:#2B2F45;cursor:pointer}.gx-chip{display:inline-block;font:600 11.5px Inter,sans-serif;background:var(--ac2);color:var(--ac);border-radius:999px;padding:2px 8px}' +
		'.gx-lnk{border:0;background:none;color:var(--ac);font:600 12.5px Inter,sans-serif;cursor:pointer;padding:2px 4px}.gx-lnk:hover{text-decoration:underline}' +
		'.gx-sys{list-style:none;margin:10px 0 0;padding:0}.gx-sys li{display:grid;grid-template-columns:30px minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 0;border-top:1px solid #F3F1F7;font-size:13.5px}.gx-sys li:first-child{border-top:0}.gx-sys small{color:var(--mu);font-size:12px;text-align:right}' +
		'.gx-si{width:28px;height:28px;border-radius:50%;display:grid;place-items:center;flex:none}.gx-si .gx-i{width:15px;height:15px}.gx-si.ok{background:var(--okb);color:var(--okc)}.gx-si.warn,.gx-si.bad{background:var(--wb);color:var(--wc)}.gx-si.bad{background:var(--bb);color:var(--bc)}.gx-si.info,.gx-si.na{background:#EFF2FB;color:#4A5BB5}.gx-si.na{background:#F2F1F6;color:#9A9CAE}' +
		'.gx-pn2{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}.gx-pn2 b{font:800 30px/1.1 "Plus Jakarta Sans",sans-serif;font-variant-numeric:tabular-nums;color:#16182A}.gx-pn2 span{font:700 12.5px Inter,sans-serif}.gx-pn2 .up{color:var(--okc)}.gx-pn2 .dn{color:var(--bc)}.gx-pn2 small{font-size:12px;color:var(--mu)}' +
		'.gx-line{display:block;width:100%;height:110px;margin-top:6px;overflow:visible}.gx-line .gl{stroke:#EFECF5;stroke-width:1}.gx-line .cur{fill:none;stroke:var(--ac);stroke-width:2.2;vector-effect:non-scaling-stroke;stroke-linejoin:round}.gx-line .prev{fill:none;stroke:#C9C3DC;stroke-width:1.4;stroke-dasharray:4 4;vector-effect:non-scaling-stroke}.gx-line .dot{fill:var(--ac);stroke:#fff;stroke-width:2;vector-effect:non-scaling-stroke}' +
		'.gx-ax{display:flex;justify-content:space-between;font-size:11px;color:var(--mu);font-variant-numeric:tabular-nums;margin-top:4px}' +
		'.gx-alr{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:2px}.gx-alr button{display:flex;gap:10px;align-items:flex-start;width:100%;border:0;background:none;padding:6px;border-radius:10px;text-align:left;cursor:pointer;font:13px/1.35 Inter,sans-serif;color:#24263A}.gx-alr button:hover{background:#F7F5FC}.gx-alr b{font-weight:700}.gx-alr small{display:block;color:var(--mu);font-size:12px;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.gx-alr button>span:last-child{min-width:0;flex:1}.gx-alr .gx-at{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}' +
		'.gx-none{display:flex;align-items:center;gap:8px;color:var(--okc);font-size:13.5px;font-weight:600;margin:8px 0 0}' +
		'.gx-wrap{display:grid;grid-template-columns:minmax(0,1fr) 420px;gap:14px;align-items:start;margin-bottom:14px}.gx-mainc{min-width:0}' +
		'.gx-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:6px 8px;margin:0 0 12px;box-shadow:var(--sh)}.gx-bar select{margin-left:4px;width:auto;max-width:240px;min-width:0}.gx-bar .gx-tabs{margin-right:auto}' +
		'.gx-tabs{display:flex;gap:2px}.gx-tabs button{display:inline-flex;align-items:center;gap:6px;border:0;background:none;padding:8px 12px;border-radius:10px;font:600 13.5px Inter,sans-serif;color:#4B4F66;cursor:pointer}.gx-tabs button .gx-i{width:16px;height:16px}.gx-tabs button:hover{background:#F6F4FB}.gx-tabs button.on{background:var(--ac2);color:var(--ac)}' +
		'.gx-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px}' +
		'.gx-c{display:flex;gap:12px;min-width:0;text-align:left;background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:12px;cursor:pointer;font:13px Inter,sans-serif;color:#24263A;box-shadow:var(--sh);transition:border-color .15s,box-shadow .15s,transform .15s}' +
		'.gx-c:hover{border-color:var(--ac3);transform:translateY(-1px)}.gx-c.sel{border-color:var(--ac);box-shadow:0 0 0 1px var(--ac),0 8px 22px rgba(106,77,232,.14)}.gx-c.k-down,.gx-c.k-off{background:#FBFAFC}.gx-c.k-down .gx-nm,.gx-c.k-off .gx-nm{color:#6B6E82}' +
		'.gx-art{flex:none;width:66px;border-radius:12px;background:linear-gradient(160deg,#EDE9F8,#F8F6FC);display:flex;align-items:center;justify-content:center;padding:8px 6px}.gx-art svg{width:100%;height:auto;max-height:100px;display:block}.gx-art.big{width:78px;padding:10px 8px}.gx-c.k-down .gx-art,.gx-c.k-off .gx-art{filter:grayscale(1);opacity:.75}' +
		'.gx-cb{display:flex;flex-direction:column;gap:5px;min-width:0;flex:1}.gx-ct{display:flex;align-items:center;justify-content:space-between;gap:4px 6px;flex-wrap:wrap;min-width:0}.gx-nm{font:800 16px/1.2 "Plus Jakarta Sans",sans-serif;color:#16182A;overflow-wrap:anywhere}' +
		'.gx-pill{display:inline-flex;align-items:center;gap:5px;font:600 12px Inter,sans-serif;padding:3px 9px;border-radius:999px;white-space:nowrap}.gx-pill .gx-i{width:12px;height:12px;stroke-width:2.4}.gx-pill i{width:7px;height:7px;border-radius:50%;background:currentColor}' +
		'.gx-pill.k-live{background:var(--okb);color:var(--okc)}.gx-pill.k-idle{background:var(--ac2);color:var(--ac)}.gx-pill.k-warn{background:var(--wb);color:var(--wc)}.gx-pill.k-down{background:var(--bb);color:var(--bc)}.gx-pill.k-off{background:#F2F1F6;color:#6B6E82}' +
		'.gx-ver{font:600 11.5px Inter,sans-serif;font-variant-numeric:tabular-nums;padding:2px 8px;border-radius:999px;background:#F2F1F6;color:#4B4F66;white-space:nowrap}.gx-ver.new{background:#FFF1D6;color:#8A4B00}' +
		'.gx-ln{display:flex;align-items:center;gap:7px;font-size:12.5px;color:#4B4F66;min-width:0}.gx-ln .gx-i{width:15px;height:15px;color:#8A8DA3}.gx-ln span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}' +
		'.gx-ck{display:flex;align-items:center;gap:14px;margin-top:3px}.gx-ck>span{display:inline-flex;align-items:center;gap:2px}.gx-ck .ok{color:#3B3F55}.gx-ck .ok .sm{color:var(--okc)}.gx-ck .bad{color:var(--bc)}.gx-ck .na{color:#BDBECB}' +
		'.gx-ft{display:flex;align-items:center;gap:16px;margin-top:2px;padding-top:7px;border-top:1px solid #F3F1F7;font-size:12.5px;color:#4B4F66;font-variant-numeric:tabular-nums}.gx-ft span{display:inline-flex;align-items:center;gap:6px}.gx-ft .gx-i{width:15px;height:15px;color:#8A8DA3}' +
		'.gx-tw{overflow-x:auto;background:var(--card);border:1px solid var(--bd);border-radius:16px;box-shadow:var(--sh)}.gx-t{width:100%;border-collapse:collapse;font-size:13px}.gx-t th{text-align:left;font:600 12px Inter,sans-serif;color:var(--mu);padding:10px 12px;border-bottom:1px solid var(--bd);white-space:nowrap}.gx-t td{padding:9px 12px;border-bottom:1px solid #F3F1F7;vertical-align:middle}.gx-t .n{text-align:right;font-variant-numeric:tabular-nums}' +
		'.gx-t tbody tr{cursor:pointer}.gx-t tbody tr:hover td{background:#FAF9FD}.gx-t tr.sel td{background:var(--ac2)}.gx-t tr:focus-visible{outline:2px solid var(--ac);outline-offset:-2px}.gx-t .gx-ck{gap:8px;margin:0}' +
		'.gx-map{height:520px;border-radius:16px;overflow:hidden;border:1px solid var(--bd);box-shadow:var(--sh);background:#EEF0F4}.gx-mapn{font-size:12.5px;color:var(--mu);margin:8px 2px 0}' +
		'.gx-pin{background:none;border:0}.gx-pin span{display:inline-block;transform:translate(-50%,-100%);white-space:nowrap;font:700 11.5px Inter,sans-serif;color:#fff;background:#6B6E82;border-radius:999px;padding:4px 9px;box-shadow:0 2px 6px rgba(0,0,0,.25);border:2px solid #fff;cursor:pointer}' +
		'.gx-pin.k-live span{background:#16A34A}.gx-pin.k-idle span{background:var(--ac)}.gx-pin.k-warn span{background:#EA7A0C}.gx-pin.k-down span{background:#DC2626}' +
		'.gx-det{background:var(--card);border:1px solid var(--bd);border-radius:18px;padding:14px;display:flex;flex-direction:column;gap:10px;min-width:0;box-shadow:var(--sh)}' +
		'.gx-det>*{flex-shrink:0}.gx-dh{display:flex;align-items:flex-start;gap:12px}.gx-dh>div{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px}.gx-dh h3{margin:0 0 2px;font:800 19px "Plus Jakarta Sans",sans-serif;display:flex;align-items:center;gap:8px;overflow-wrap:anywhere}.gx-dh .gp-deal{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}' +
		'.gx-dot{width:9px;height:9px;border-radius:50%;flex:none;background:#B9BBC8}.gx-dot.k-live{background:#16A34A}.gx-dot.k-idle{background:var(--ac)}.gx-dot.k-warn{background:#EA7A0C}.gx-dot.k-down{background:#DC2626}' +
		'.gx-dtabs{display:flex;flex-wrap:wrap;gap:0 2px;border-bottom:1px solid var(--bd)}.gx-dtabs button{border:0;background:none;padding:9px 10px;line-height:1.2;margin-bottom:-1px;border-bottom:2px solid transparent;font:600 13.5px Inter,sans-serif;color:#6B6E82;cursor:pointer;white-space:nowrap}.gx-dtabs button.on{color:var(--ac);border-bottom-color:var(--ac)}.gx-dtabs button:hover{color:#16182A}' +
		'.gx-shot{position:relative;border-radius:14px;overflow:hidden;background:linear-gradient(135deg,#1B1537,#3A2A7A 55%,#7A3FB8);min-height:120px;display:grid;place-items:center}.gx-shot.has{background:#0E0B1C;min-height:0;display:block}.gx-shot img{width:100%;height:auto;max-height:260px;object-fit:contain;display:block;cursor:zoom-in}.gx-shph{color:#D9D2F5;font-size:13px}' +
		'.gx-shb{position:absolute;top:10px;right:10px;background:rgba(14,10,30,.62);color:#fff;font:600 11.5px Inter,sans-serif;padding:4px 9px;border-radius:8px;backdrop-filter:blur(4px)}.gx-shr{position:absolute;bottom:10px;right:10px;display:inline-flex;align-items:center;gap:6px;border:0;border-radius:9px;background:rgba(255,255,255,.92);color:#2B2F45;font:600 12px Inter,sans-serif;padding:6px 10px;cursor:pointer}.gx-shr .gx-i{width:14px;height:14px}.gx-shr:disabled{opacity:.7;cursor:default}' +
		'.gx-rows{list-style:none;margin:0;padding:0}.gx-rows li{display:grid;grid-template-columns:22px minmax(0,1fr) auto 22px;gap:8px;align-items:center;padding:5px 0;border-bottom:1px solid #F3F1F7;font-size:13.5px}.gx-rows li:last-child{border-bottom:0}.gx-rows b{font-weight:500;color:#4B4F66;text-align:right;font-size:12.5px;font-variant-numeric:tabular-nums}.gx-ri{display:flex;color:#6B6E82}.gx-rows .gx-si{width:20px;height:20px}.gx-rows .gx-si .gx-i{width:13px;height:13px;stroke-width:2.4}' +
		'.gx-tab .gx-rows li,.gx-det .gx-rows li:not(:has(.gx-ri)){grid-template-columns:minmax(0,1fr) auto}' +
		'.gx-gal{display:inline-flex;align-items:center;gap:6px;align-self:flex-start;margin-top:4px;padding:5px 10px;border-radius:9px;background:var(--ac2);color:var(--ac);font:600 12.5px Inter,sans-serif;text-decoration:none}.gx-gal:hover{background:var(--ac3)}.gx-gal .gx-i{width:15px;height:15px}.gx-em{display:flex;align-items:center;gap:8px;padding:6px 8px 6px 10px;border-radius:10px;background:#FFF8E1;border:1px solid #FFE08A;font-size:12.5px;color:#6B5310}.gx-em>.gx-i{width:16px;height:16px;color:#B7791F;flex:none}.gx-em>span{flex:1;min-width:0;overflow-wrap:anywhere}.gx-em b{font-weight:700;color:#3D2E05}.gx-emx{border:0;background:none;color:inherit;font:600 12.5px Inter,sans-serif;cursor:pointer;padding:2px 6px;border-radius:6px;flex:none}.gx-emx:hover{background:rgba(0,0,0,.06)}.gx-emx .gx-i{width:14px;height:14px;display:block}@media (min-width:1200px) and (min-height:860px){.gx-det{position:sticky;top:12px}}.gx-em.on{background:#FFC400;border-color:#E6B000}.gx-em.on,.gx-em.on>.gx-i,.gx-em.on b{color:#1A1A1A}.gx-act.gx-emb{background:#FFC400;border-color:#E6B000;color:#1A1A1A}.gx-act.gx-emb:hover:not(:disabled){background:#FFB300;border-color:#E0A000}.gx-emc .gx-i{width:16px;height:16px;color:#D97706;vertical-align:-2px}.gx-need{margin:-4px 0 0;font-size:12.5px;line-height:1.4;color:#8A4B00;background:#FFF6E5;border-radius:10px;padding:8px 10px}.gx-h{margin:2px 0 0;font:700 15px "Plus Jakarta Sans",sans-serif}.gx-acts{display:grid;grid-template-columns:1fr 1fr;gap:8px}' +
		'.gx-act{display:flex;align-items:center;gap:8px;min-height:38px;padding:6px 10px;border:1px solid var(--bd);border-radius:12px;background:#fff;font:600 13px Inter,sans-serif;color:#24263A;cursor:pointer;text-align:left;text-decoration:none;transition:border-color .15s,background-color .15s}.gx-act:hover:not(:disabled){border-color:var(--ac3);background:#FAF9FE}.gx-act:disabled{opacity:.5;cursor:not-allowed}' +
		'.gx-act.pri{background:var(--ac);border-color:var(--ac);color:#fff}.gx-act.pri:hover:not(:disabled){background:#5B3FD6;border-color:#5B3FD6}.gx-act.danger{color:var(--bc)}.gx-act:focus-visible,.gx-k:focus-visible,.gx-c:focus-visible,.gx-tabs button:focus-visible,.gx-dtabs button:focus-visible,.gx-alr button:focus-visible{outline:2px solid var(--ac);outline-offset:2px}' +
		'.gx-type{display:flex;align-items:center;gap:8px;font-size:13px;color:#4B4F66}.gx-type select{font:500 13px Inter,sans-serif;padding:6px 10px;border:1px solid var(--bd);border-radius:10px;background:#fff}.gx-det .gp-ev{margin:0}.gx-log .gp-evl{max-height:none;margin-top:0;border-top:0}' +
		'@media (max-width:1399px){.gx-kpi{grid-template-columns:repeat(3,minmax(0,1fr))}.gx-wrap{grid-template-columns:minmax(0,1fr) 380px}}' +
		'@media (max-width:1199px){.gx-row3{grid-template-columns:1fr 1fr}.gx-row3>[data-gal]{grid-column:1/-1}.gx-wrap{grid-template-columns:1fr}.gx-det{position:static;max-height:none}}' +
		'@media (max-width:760px){.gx-kpi{grid-template-columns:1fr 1fr}.gx-k{padding:10px;gap:8px}.gx-kic{width:34px;height:34px}.gx-kt b{font-size:20px}.gx-row3{grid-template-columns:1fr}.gx-cards{grid-template-columns:1fr}.gx-acts{grid-template-columns:1fr}.gx-map{height:380px}.gx-search{min-width:0;flex:1}.gx-bar select{flex:1;margin:0;max-width:none}.gx-bar .gx-tabs{width:100%}.gx-head>div{flex-basis:100%}.gx-search{order:2}.gx-ib{order:3}}' +
		'.srv-bar{display:flex;height:12px;border-radius:6px;overflow:hidden;background:#F5F3EF;margin:0 0 12px}.srv-bar i{display:block;height:100%}.srv-bar .u{background:#2F5BD8}.srv-bar .w{background:#D9534F}.srv-bar .f{background:#1F9D55}' +
		'.srv-two{display:grid;grid-template-columns:1fr 1fr;gap:14px}.srv-t td{padding:4px 8px;font-size:12.5px;font-variant-numeric:tabular-nums}.an-kpi small{display:block;color:var(--mu);font-size:11.5px;margin-top:2px}' +
		'@media (max-width:760px){.srv-two{grid-template-columns:1fr}.an-kpi{grid-template-columns:repeat(2,minmax(0,1fr))}.an-two{grid-template-columns:1fr}.an-t th:nth-child(n+6),.an-t td:nth-child(n+6){display:none}}';
	document.head.appendChild(css);
})();
