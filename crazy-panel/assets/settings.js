/* Crazy panel – Beállítások (v1.55): saját beállítások mindenkinek, adminisztráció az adminoknak */
(function () {
	'use strict';
	const C = window.CPX || {};
	const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
	const S = { main: null, d: null, sec: 'me', err: '' };
	try { const v = localStorage.getItem('cpx_set_sec'); if (v) S.sec = v; } catch (e) { /* privát mód */ }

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
	function toast(t, bad) {
		let d = document.getElementById('cpx-toast');
		if (!d) { d = document.createElement('div'); d.id = 'cpx-toast'; d.className = 'cpx-toast'; d.setAttribute('role', 'status'); document.body.appendChild(d); }
		d.textContent = t; d.classList.toggle('bad', !!bad); d.classList.add('on');
		clearTimeout(d._t); d._t = setTimeout(() => d.classList.remove('on'), bad ? 6000 : 3500);
	}
	/* v1.79: csoportosítva; az „x:” kezdetűek a WordPress-adminból áthozott oldalak (közös mezőleírásból, settings-x.php) */
	const SECS = [['me', 'Saját beállításaim', 0], ['-', 'Csapat', 1], ['users', 'Felhasználók', 1], ['vis', 'Láthatóság', 1], ['notif', 'Értesítések', 1], ['bn', 'Szelfigép-értesítések', 1],
		['-', 'Kapcsolatok', 1], ['x:crm', 'Salesmate-kapcsolat', 1], ['panel', 'Salesmate-be írás, hátterek', 1], ['mail', 'Levelezés', 1], ['x:mailimp', 'Postafiók', 1], ['x:gcal', 'Google Naptár', 1], ['x:gdrive', 'Google Drive mentés', 1], ['ai', 'AI', 1], ['x:leadhook', 'Új deal értesítés (Pumble)', 1], ['x:aiuse', 'AI-használat (tokenek)', 1], ['x:bil_KFT', 'Számlázás – Kft.', 1], ['x:bil_EV', 'Számlázás – E.V.', 1],
		['-', 'Működés', 1], ['menu', 'Menü', 1], ['x:core', 'Kapacitás, szakaszok', 1], ['x:dp', 'Dinamikus árazás', 1], ['rot', 'Rohadás', 1], ['x:el', 'Kezelői elszámolás', 1], ['x:wl', 'Munkanapló', 1], ['x:portal', 'Ügyfélportál', 1], ['ct', 'Szerződésmodulok', 1], ['cut', 'Átállás', 1],
		['-', 'Statisztika', 1], ['x:stat', 'Statisztikák', 1], ['x:digest', 'Összesítők', 1], ['wp', 'Tartalék: WordPress', 1]];
	const secret = (name, has, ph) => '<input type="password" data-k="' + name + '" autocomplete="new-password" placeholder="' + esc(has ? 'beállítva – csak cseréhez írd be az újat' : ph) + '">' + (has ? '<label class="cs-chk"><input type="checkbox" data-k="' + name + '_clear"> törlés</label>' : '');
	const sw = (k, on, label) => '<label class="cs-sw"><input type="checkbox" data-k="' + k + '"' + (on ? ' checked' : '') + '><span></span>' + label + '</label>';
	const val = (box, k) => { const el = box.querySelector('[data-k="' + k + '"]'); if (!el) return ''; return el.type === 'checkbox' ? (el.checked ? 1 : '') : el.value; };

	async function view(main) {
		S.main = main;
		main.innerHTML = '<div class="cpx-empty">Betöltés…</div>';
		try { S.d = await post('cp_set_get', {}); S.err = ''; } catch (e) { S.err = e.message; main.innerHTML = '<div class="cpx-empty err">' + esc(e.message) + '</div>'; return; }
		draw();
	}
	function draw() {
		const d = S.d, X = d.sx || [], secs = SECS.filter(s => (!s[2] || d.admin) && (s[0].indexOf('x:') !== 0 || X.includes(s[0].slice(2))));
		if (!secs.some(s => s[0] === S.sec && s[0] !== '-')) S.sec = 'me';
		S.main.innerHTML = '<div class="cs"><nav class="cs-nav">' + secs.map(s => s[0] === '-' ? '<div class="cs-navh">' + s[1] + '</div>' : '<button type="button" data-sec="' + s[0] + '" class="' + (S.sec === s[0] ? 'on' : '') + '">' + s[1] + '</button>').join('') + '</nav><section class="cs-body" data-body></section></div>';
		S.main.querySelectorAll('[data-sec]').forEach(b => b.addEventListener('click', () => { S.sec = b.dataset.sec; try { localStorage.setItem('cpx_set_sec', S.sec); } catch (e) { /* privát mód */ } draw(); }));
		const box = S.main.querySelector('[data-body]');
		if (S.sec.indexOf('x:') === 0) { secX(box, S.sec.slice(2)); return; }
		({ me: secMe, rot: secRot, users: secUsers, vis: secVis, notif: secNotif, bn: secBn, menu: secMenu, mail: secMail, ai: secAi, panel: secPanel, cut: secCut, ct: secCt, wp: secWp })[S.sec](box, d);
	}
	/* mentés: a válasz friss adataival újrarajzol; a meghívó-linket megmutatja */
	async function save(btn, action, params, after) {
		btn.disabled = true; const old = btn.textContent; btn.textContent = 'Mentés…';
		try { const r = await post(action, params); S.d = r.data; draw(); toast(r.msg || 'Mentve.'); if (r.link) showLink(r.msg, r.link); if (after) after(r); }
		catch (e) { btn.disabled = false; btn.textContent = old; toast(e.message, true); }
	}
	function showLink(msg, link) {
		const box = S.main.querySelector('[data-body]');
		box.insertAdjacentHTML('afterbegin', '<div class="cs-link"><p>' + esc(msg) + '</p><input type="text" readonly value="' + esc(link) + '"><button type="button" class="cpx-btn ghost" data-cplink>Link másolása</button></div>');
		const i = box.querySelector('.cs-link input'); i.addEventListener('click', () => i.select());
		box.querySelector('[data-cplink]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(link); toast('Link kimásolva.'); } catch (e) { i.select(); } });
	}

	/* ------------------------------------------------------------ saját beállítások (aláírás-szerkesztővel) */
	function sigEditor(host, html) {
		const FONTS = [['', 'Betűtípus'], ['Arial, Helvetica, sans-serif', 'Arial'], ['Helvetica, Arial, sans-serif', 'Helvetica'], ['Verdana, Geneva, sans-serif', 'Verdana'], ['Tahoma, Geneva, sans-serif', 'Tahoma'], ['"Trebuchet MS", sans-serif', 'Trebuchet MS'], ['Georgia, serif', 'Georgia'], ['"Times New Roman", Times, serif', 'Times New Roman'], ['"Courier New", monospace', 'Courier New']];
		const SIZES = [['', 'Méret'], ['10px', '10'], ['11px', '11'], ['12px', '12'], ['13px', '13'], ['14px', '14'], ['16px', '16'], ['18px', '18'], ['20px', '20'], ['24px', '24'], ['28px', '28']];
		const B = (c, t, l) => '<button type="button" data-c="' + c + '" title="' + l + '" aria-label="' + l + '">' + t + '</button>';
		host.innerHTML = '<div class="cs-ed"><div class="cs-tb">' +
			'<select data-font aria-label="Betűtípus">' + FONTS.map(f => '<option value="' + esc(f[0]) + '">' + f[1] + '</option>').join('') + '</select>' +
			'<select data-size aria-label="Betűméret">' + SIZES.map(f => '<option value="' + f[0] + '">' + f[1] + '</option>').join('') + '</select><i></i>' +
			B('bold', '<b>B</b>', 'Félkövér') + B('italic', '<i>I</i>', 'Dőlt') + B('underline', '<u>U</u>', 'Aláhúzott') + B('strikeThrough', '<s>S</s>', 'Áthúzott') +
			'<label class="cs-col" title="Betűszín"><span>A</span><input type="color" data-color value="#1a1f2b"></label><i></i>' +
			B('justifyLeft', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 10h10M4 14h16M4 18h10"/></svg>', 'Balra') + B('justifyCenter', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M7 10h10M4 14h16M7 18h10"/></svg>', 'Középre') + B('justifyRight', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M10 10h10M4 14h16M10 18h10"/></svg>', 'Jobbra') + B('insertUnorderedList', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>', 'Felsorolás') + B('insertOrderedList', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 6h10M10 12h10M10 18h10M4 5v3M3.5 12h2l-2 3h2"/></svg>', 'Számozás') + '<i></i>' +
			B('link', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>', 'Link') + B('unlink', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7M4 4l16 16"/></svg>', 'Link eltávolítása') + B('img', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 5h16v14H4zM4 15l4-4 5 5M14 13l2-2 4 4M15 9h.01"/></svg>', 'Kép webcímről') + B('upload', '<span class="cs-up">Logó feltöltése</span>', 'Kép feltöltése a gépről (pl. logó)') + B('insertHorizontalRule', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 12h16"/></svg>', 'Vízszintes vonal') + B('removeFormat', '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6h12M10 6l-3 12M14 18l6-6M20 18l-6-6"/></svg>', 'Formázás törlése') +
			'<span></span>' + B('html', '&lt;/&gt;', 'HTML-forrás (pl. a Salesmate-aláírás bemásolásához)') + '</div>' +
			'<div class="cs-area" contenteditable="true"></div><textarea class="cs-code" hidden spellcheck="false"></textarea><input type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden data-file></div>';
		const area = host.querySelector('.cs-area'), code = host.querySelector('.cs-code'), file = host.querySelector('[data-file]');
		area.innerHTML = html || '';
		let saved = null;
		const keep = () => { const s = window.getSelection(); if (s.rangeCount && area.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange(); };
		const restore = () => { area.focus(); if (saved) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(saved); } };
		area.addEventListener('keyup', keep); area.addEventListener('mouseup', keep); area.addEventListener('blur', keep);
		const fire = () => host.dispatchEvent(new Event('input', { bubbles: true }));
		const cmd = (c, v) => { restore(); try { document.execCommand('styleWithCSS', false, true); } catch (e) { /* régi böngésző */ } document.execCommand(c, false, v == null ? null : v); keep(); fire(); };
		/* betűméret: a böngésző csak 1–7 méretet ismer – ideiglenes 7-esre állítjuk, majd pontos pixelre cseréljük */
		const size = px => {
			cmd('fontSize', '7');
			area.querySelectorAll('font[size="7"]').forEach(f => { const s = document.createElement('span'); s.style.fontSize = px; s.innerHTML = f.innerHTML; f.replaceWith(s); });
			area.querySelectorAll('span').forEach(s => { if (/xxx-large|-webkit-xxx-large/.test(s.style.fontSize)) s.style.fontSize = px; });
			fire();
		};
		host.querySelectorAll('.cs-tb button, .cs-tb select, .cs-tb label').forEach(b => b.addEventListener('mousedown', e => { if (b.tagName === 'BUTTON') e.preventDefault(); keep(); }));
		host.querySelector('[data-font]').addEventListener('change', e => { if (e.target.value) cmd('fontName', e.target.value); e.target.value = ''; });
		host.querySelector('[data-size]').addEventListener('change', e => { if (e.target.value) size(e.target.value); e.target.value = ''; });
		host.querySelector('[data-color]').addEventListener('input', e => cmd('foreColor', e.target.value));
		host.querySelectorAll('[data-c]').forEach(b => b.addEventListener('click', async () => {
			const c = b.dataset.c;
			if (c === 'html') { const on = code.hidden; if (on) code.value = area.innerHTML; else { area.innerHTML = code.value; fire(); } code.hidden = !on; area.hidden = on; b.classList.toggle('on', on); return; }
			if (c === 'link') { const u = window.prompt('Link címe (https://…, mailto:…, tel:…):', 'https://'); if (u && /^(https?:|mailto:|tel:)/i.test(u)) cmd('createLink', u); return; }
			if (c === 'img') { const u = window.prompt('A kép webcíme (https://…):', 'https://'); if (u && /^https:\/\//i.test(u)) cmd('insertImage', u); return; }
			if (c === 'upload') { file.click(); return; }
			cmd(c);
		}));
		file.addEventListener('change', async () => {
			const f = file.files && file.files[0]; file.value = '';
			if (!f) return;
			if (f.size > 2 * 1048576) { toast('A kép legfeljebb 2 MB lehet.', true); return; }
			try {
				const fd = new FormData(); fd.append('action', 'cp_set_img'); fd.append('t', C.t); fd.append('f', f);
				const r = await fetch(C.ajax, { method: 'POST', body: fd, credentials: 'same-origin' }); const j = await r.json();
				if (!j || !j.success) throw new Error((j && j.data && j.data.msg) || 'A feltöltés nem sikerült.');
				cmd('insertImage', j.data.url); toast('Kép beszúrva.');
			} catch (e) { toast(e.message, true); }
		});
		area.addEventListener('input', fire);
		/* a linkek színét és aláhúzását beírja a HTML-be (ahogy most látszik), hogy minden levelezőprogramban így jelenjen meg */
		const norm = () => {
			if (!code.hidden) area.innerHTML = code.value;
			area.querySelectorAll('a').forEach(a => {
				const par = a.parentElement ? getComputedStyle(a.parentElement) : null;
				if (!a.style.color && par) a.style.color = par.color;
				if (!a.style.textDecoration) a.style.textDecoration = 'none';
			});
			return area.innerHTML;
		};
		return { get: () => (code.hidden ? area.innerHTML : code.value), norm: norm };
	}
	/* az aláírás szerkesztése előnézettel (saját vagy – adminnak – egy kollégáé) */
	function sigBlock(box, html) {
		box.innerHTML = '<div data-sig></div><div class="cs-prev"><small>Így néz ki a levél alján (ahogy a levelezőprogram mutatja):</small><iframe data-sigprev sandbox="allow-same-origin" title="Az aláírás előnézete"></iframe></div>';
		const ed = sigEditor(box.querySelector('[data-sig]'), html);
		const fr = box.querySelector('[data-sigprev]');
		/* elszigetelt előnézet: a panel stílusa nem hat rá, csak a levél saját formázása */
		const prev = () => {
			const h = ed.norm();
			fr.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:8px 2px;font:14px/1.5 Arial,Helvetica,sans-serif;color:#000}</style></head><body>' + (h || '<span style="color:#656973">(üres – a közös aláírás megy)</span>') + '<p style="margin-top:18px;color:#656973;font-size:12px">— a levél többi része itt lenne —</p></body></html>';
		};
		fr.addEventListener('load', () => { try { fr.style.height = Math.min(600, fr.contentDocument.documentElement.scrollHeight + 4) + 'px'; } catch (e) { /* zárt keret */ } });
		prev(); box.querySelector('[data-sig]').addEventListener('input', prev);
		return ed;
	}
	function secMe(box, d) {
		const m = d.me;
		if (!m.uid) { box.innerHTML = '<h2>Saját beállításaim</h2><p class="cs-note">Most közös jelszóval vagy belépve. A saját aláíráshoz, értesítésekhez és a naplóhoz lépj be a saját fiókoddal (e-mail-cím + jelszó).</p>'; return; }
		box.innerHTML = '<h2>Saját beállításaim</h2><div class="cs-card"><div class="cs-grid"><label>Név<input type="text" data-k="n" value="' + esc(m.n) + '"></label><label>E-mail (belépés)<input type="text" value="' + esc(m.e) + '" disabled></label><label>Szerepkör<input type="text" value="' + esc(m.r === 'admin' ? 'Admin' : 'Iroda') + '" disabled></label></div></div>' +
			'<div class="cs-card"><h3>E-mail-aláírás</h3><p class="cs-note">A panelből küldött leveleid végére ez kerül („Saját aláírás hozzáadása”). Ha üresen hagyod, a közös aláírás megy. A Salesmate-aláírásod HTML-ként is bemásolható (&lt;/&gt; gomb).</p><div data-sigb></div></div>' +
			'<div class="cs-card"><h3>Kezdőlap</h3><label class="cs-chk"><input type="checkbox" data-nosales' + (m.nosales ? ' checked' : '') + '> Az értékesítési dobozok elrejtése („Figyelmet igényel”, „Új ajánlatkérések”) – ha nem a te feladatköröd</label></div>' +
			'<div class="cs-card"><h3>Levélmellékletek</h3><p class="cs-note">Mi történjen, ha egy levél mellékletére (PDF, kép) kattintasz. Csak rád vonatkozik.</p><label class="cs-chk"><input type="radio" name="cs-attdl" data-attdl value="0"' + (m.attdl ? '' : ' checked') + '> Megnyitás előnézetben (új lapon – onnan menthető)</label><label class="cs-chk"><input type="radio" name="cs-attdl" data-attdl value="1"' + (m.attdl ? ' checked' : '') + '> Azonnali letöltés</label></div>' +
			'<div class="cs-card"><h3>Saját Pumble-értesítés</h3><p class="cs-note">Ha megadod, a megemlítéseket és a rád osztott feladatokat ide, közvetlenül neked küldi a panel (Pumble: Incoming Webhook a saját csatornádra).</p>' + secret('hook', m.hook, 'https://api.pumble.com/…') + '</div>' +
			'<div class="cs-bar"><button type="button" class="cpx-btn" data-save>Mentés</button><button type="button" class="cpx-btn ghost" data-pw>Jelszó-módosító link küldése magamnak</button></div>';
		const ed = sigBlock(box.querySelector('[data-sigb]'), m.sig);
		box.querySelector('[data-save]').addEventListener('click', e => save(e.currentTarget, 'cp_set_me', { op: 'save', attdl: (box.querySelector('[data-attdl]:checked') || {}).value || '0', nosales: box.querySelector('[data-nosales]').checked ? '1' : '0', n: val(box, 'n'), sig: ed.norm(), hook: val(box, 'hook'), hook_clear: val(box, 'hook_clear') }, r => { try { if (window.CPX && window.CPX.mail && r.data && r.data.me) window.CPX.mail.attdl = r.data.me.attdl; } catch (er) { /* újratöltéskor úgyis érvényes */ } }));
		box.querySelector('[data-pw]').addEventListener('click', e => save(e.currentTarget, 'cp_set_me', { op: 'pwlink' }));
	}

	/* ------------------------------------------------------------ felhasználók */
	function secUsers(box, d) {
		const roleSel = (cur, k) => '<select data-k="' + k + '">' + Object.keys(d.roles).map(r => '<option value="' + r + '"' + (r === cur ? ' selected' : '') + '>' + esc(String(d.roles[r]).split(' –')[0]) + '</option>').join('') + '</select>';
		const smSel = (cur, k) => '<select data-k="' + k + '"><option value="0">–</option>' + d.sm_users.filter(s => s.a || s.id === cur).map(s => '<option value="' + s.id + '"' + (s.id === cur ? ' selected' : '') + '>' + esc(s.n) + '</option>').join('') + '</select>';
		box.innerHTML = '<h2>Felhasználók</h2><p class="cs-note">Mindenki saját e-mail-címmel és jelszóval lép be. Az <b>admin</b> mindent lát (Statisztikák, Tárca, Napló, Beállítások), az <b>iroda</b> a napi munkát. A „Salesmate-felhasználó” az „Az enyém” szűrőhöz és a tevékenységek felelőséhez kell.</p>' +
			'<div class="cs-tw"><table class="cs-t cs-ut"><thead><tr><th>Név / e-mail</th><th>Szerepkör</th><th>Salesmate-felhasználó</th><th>Állapot</th><th></th></tr></thead><tbody>' +
			d.users.map(u => '<tr data-u="' + u.id + '"><td><input type="text" data-k="n" value="' + esc(u.n) + '"><small>' + esc(u.e) + '</small></td><td>' + roleSel(u.r, 'r') + '</td><td>' + smSel(u.sm, 'sm') + '</td><td><span class="cs-st ' + (u.st === 'aktív' ? 'ok' : u.st === 'letiltva' ? 'bad' : '') + '">' + u.st + '</span><small>' + (u.last ? 'belépett: ' + esc(u.last) : 'még nem lépett be') + '</small></td>' +
				'<td class="cs-act"><button type="button" class="cpx-btn ghost" data-op="save">Mentés</button><button type="button" class="cpx-btn ghost" data-sigu="' + u.id + '" title="A kolléga e-mail-aláírása">✍ Aláírás' + (u.sig ? ' ✓' : '') + '</button><button type="button" class="cpx-btn ghost" data-op="invite">' + (u.st === 'meghívva' ? 'Meghívó újra' : 'Jelszó-link') + '</button>' + (u.a ? '<button type="button" class="cpx-btn ghost bad" data-op="off">Letiltás</button>' : '<button type="button" class="cpx-btn ghost" data-op="on">Engedélyezés</button><button type="button" class="cpx-btn ghost bad" data-op="del">Törlés</button>') + '</td></tr>').join('') +
			(d.users.length ? '' : '<tr><td colspan="5" class="cs-muted">Még nincs felhasználó.</td></tr>') + '</tbody></table></div><div data-sigcard></div>' +
			'<div class="cs-card"><h3>Új felhasználó</h3><div class="cs-grid"><label>Név<input type="text" data-k="nn"></label><label>E-mail<input type="email" data-k="ne"></label><label>Szerepkör' + roleSel('iroda', 'nr') + '</label><label>Salesmate-felhasználó' + smSel(0, 'nsm') + '</label></div><label class="cs-chk"><input type="checkbox" data-k="nsend" checked> Meghívó levél küldése (a jelszó beállításához)</label><div class="cs-bar"><button type="button" class="cpx-btn" data-add>Felhasználó létrehozása</button></div></div>' +
			'<div class="cs-card"><h3>Közös jelszavak (átmenet)</h3><p class="cs-note">A régi közös admin- és irodai jelszó most <b>' + (d.shared_on ? 'működik' : 'ki van kapcsolva') + '</b>. Ha már mindenkinek van saját fiókja, kapcsold ki – így a Naplóban mindig látszik, ki mit csinált.</p><div class="cs-bar"><button type="button" class="cpx-btn ' + (d.shared_on ? '' : 'ghost') + '" data-shared="' + (d.shared_on ? 1 : 0) + '">' + (d.shared_on ? 'Közös jelszavak kikapcsolása' : 'Közös jelszavak visszakapcsolása') + '</button></div></div>';
		box.querySelectorAll('tr[data-u]').forEach(tr => tr.querySelectorAll('[data-op]').forEach(b => b.addEventListener('click', () => {
			const op = b.dataset.op, n = tr.querySelector('[data-k="n"]').value;
			if (op === 'off' && !window.confirm('Letiltod ' + n + ' fiókját? Azonnal kilépteti.')) return;
			if (op === 'del' && !window.confirm('Végleg törlöd ' + n + ' fiókját?')) return;
			save(b, 'cp_set_admin', { sec: 'user', op: op, uid: tr.dataset.u, n: n, r: tr.querySelector('[data-k="r"]').value, sm: tr.querySelector('[data-k="sm"]').value });
		})));
		box.querySelectorAll('[data-sigu]').forEach(b => b.addEventListener('click', () => {
			const u = d.users.find(x => String(x.id) === b.dataset.sigu), host = box.querySelector('[data-sigcard]');
			host.innerHTML = '<div class="cs-card"><h3>E-mail-aláírás: ' + esc(u.n) + '</h3><p class="cs-note">Ez kerül ' + esc(u.n) + ' panelből küldött leveleinek a végére. A Salesmate-ben használt aláírás a &lt;/&gt; gombbal HTML-ként bemásolható.</p><div data-sigb></div><div class="cs-bar"><button type="button" class="cpx-btn" data-sigsave>Aláírás mentése</button><button type="button" class="cpx-btn ghost" data-sigx>Bezárás</button></div></div>';
			const ed = sigBlock(host.querySelector('[data-sigb]'), u.sig_html || '');
			host.querySelector('[data-sigx]').addEventListener('click', () => { host.innerHTML = ''; });
			host.querySelector('[data-sigsave]').addEventListener('click', e => save(e.currentTarget, 'cp_set_admin', { sec: 'sig', uid: u.id, sig: ed.norm() }));
			host.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}));
		box.querySelector('[data-add]').addEventListener('click', e => save(e.currentTarget, 'cp_set_admin', { sec: 'user', op: 'add', n: val(box, 'nn'), e: val(box, 'ne'), r: val(box, 'nr'), sm: val(box, 'nsm'), send: val(box, 'nsend') }));
		box.querySelector('[data-shared]').addEventListener('click', e => { const off = e.currentTarget.dataset.shared === '1'; if (off && !window.confirm('Kikapcsolod a közös jelszavakat? Ezután csak személyes fiókkal lehet belépni.')) return; save(e.currentTarget, 'cp_set_admin', { sec: 'shared', off: off ? 1 : '' }); });
	}
	/* ------------------------------------------------------------ láthatóság */
	function secVis(box, d) {
		/* v2.9.288: a fülek és az Eszközök menü elemei külön csoportban; soronként „mindenki” gyorsgomb */
		const us = d.users.filter(u => u.a), TK = ['munkanaplo', 'naplo', 'logisztika', 'munkalap', 'ellenorzes', 'sablon', 'hatterkat', 'aikredit', 'flows'];
		const tabs = Object.keys(d.tabs).filter(k => !TK.includes(k)), tools = TK.filter(k => d.tabs[k]);
		const row = k => '<tr><td>' + esc(d.tabs[k]) + '<button type="button" class="cs-vall" data-vall="' + k + '" aria-label="' + esc(d.tabs[k]) + ': mindenkinél be / ki">mind</button></td>' + us.map(u => '<td><input type="checkbox" data-v="' + u.id + '|' + k + '"' + (d.vis[u.id] && d.vis[u.id][k] ? ' checked' : '') + ' aria-label="' + esc(u.n + ' – ' + d.tabs[k]) + '"></td>').join('') + '</tr>';
		const grp = (t, sub) => '<tr class="cs-vg"><th colspan="' + (us.length + 1) + '">' + esc(t) + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</th></tr>';
		box.innerHTML = '<h2>Láthatóság</h2><p class="cs-note">Kinek milyen fülek és eszközök látszanak – pipáld be, kinél jelenjen meg; a „mind” gomb az egész sort kapcsolja. Alapból mindenki mindent lát, kivéve a Statisztikákat, a Tárcát és az Automatizmusokat (ezeket csak az adminok). A Napló és a Beállítások adminisztrációja mindig csak adminnak érhető el.</p>' +
			(us.length ? '<div class="cs-tw"><table class="cs-t cs-vis"><thead><tr><th></th>' + us.map(u => '<th>' + esc(u.n) + '</th>').join('') + '</tr></thead><tbody>' + grp('Fülek') + tabs.map(row).join('') + grp('Eszközök', 'a bal menü „Eszközök” csoportja – akinél egy sincs bepipálva, annál a csoport sem látszik') + tools.map(row).join('') + '</tbody></table></div><div class="cs-bar"><button type="button" class="cpx-btn" data-save>Mentés</button></div>' : '<p class="cs-muted">Még nincs aktív személyes fiók.</p>');
		box.querySelectorAll('[data-vall]').forEach(x => x.addEventListener('click', () => { const cs = box.querySelectorAll('[data-v$="|' + x.dataset.vall + '"]'), on = !Array.from(cs).every(c => c.checked); cs.forEach(c => { c.checked = on; }); }));
		const b = box.querySelector('[data-save]');
		if (b) b.addEventListener('click', () => { const v = {}; box.querySelectorAll('[data-v]').forEach(c => { const [u, k] = c.dataset.v.split('|'); (v[u] = v[u] || {})[k] = c.checked ? 1 : 0; }); save(b, 'cp_set_admin', { sec: 'vis', vis: JSON.stringify(v) }); });
	}
	/* ------------------------------------------------------------ értesítések */
	function secNotif(box, d) {
		const N = d.nt2;
		if (!N) { box.innerHTML = '<h2>Értesítések</h2><div class="cpx-empty">Nem érhető el.</div>'; return; }
		/* helyi másolat a táblázatról: mentésig itt változik */
		if (!S.ntp || S.ntpSrc !== N) { S.ntp = JSON.parse(JSON.stringify(N.pref)); S.ntc = {}; N.ch.forEach(c => { S.ntc[c.k] = c.on; }); S.ntpSrc = N; }
		if (S.ntu === undefined) S.ntu = 'all';
		const CH = [['b', 'Csengő', 'a panel csengője'], ['p', 'Telefon', 'értesítés a telefonra (ha a kolléga bekapcsolta)'], ['u', 'Pumble', 'üzenet a kolléga Pumble-csatornájába']];
		const elig = k => N.users.filter(u => !k.admin_only || u.admin);
		const who = S.ntu === 'all' ? null : N.users.find(u => String(u.id) === String(S.ntu));
		const state = (k, c) => { const us = who ? [who] : elig(k); const on = us.filter(u => S.ntp[u.id] && S.ntp[u.id][k.k] && S.ntp[u.id][k.k][c]).length; return { on, n: us.length }; };
		const nobody = k => !elig(k).some(u => CH.some(c => S.ntp[u.id] && S.ntp[u.id][k.k] && S.ntp[u.id][k.k][c[0]]));
		const groups = []; N.kinds.forEach(k => { let g = groups.find(x => x.g === k.g); if (!g) { g = { g: k.g, ks: [] }; groups.push(g); } g.ks.push(k); });
		const tgt = { own: ['ok', 'saját csatorna beállítva'], fallback: ['', 'a tartalék csatornába megy'], none: ['bad', 'nincs webhook – nem megy sehová'] };
		const row = k => {
			const off = who && k.admin_only && !who.admin;
			return '<tr data-row="' + k.k + '"' + (off ? ' class="na"' : '') + '><td><b>' + esc(k.l) + '</b><small>' + esc(k.d) + '</small><small class="cs-ntw">Kapja: ' + esc(k.who) + (off ? ' – ' + esc(who.n) + ' nem admin, nem kapja' : '') + '</small>' + (k.crit ? '<em class="cs-ntx" data-warn="' + k.k + '"' + (nobody(k) ? '' : ' hidden') + '>Senki nem kapja meg</em>' : '') + '</td>' +
				CH.map(c => '<td data-l="' + c[1] + '"><input type="checkbox" data-nk="' + k.k + '" data-nc="' + c[0] + '"' + (off ? ' disabled' : '') + ' aria-label="' + esc(k.l + ' – ' + c[1] + (who ? ' – ' + who.n : ' – mindenki')) + '"></td>').join('') + '</tr>';
		};
		box.innerHTML = '<h2>Értesítések</h2><p class="cs-note">Itt állítod be, ki milyen jelzést kap, és melyik közös Pumble-csatornába mi menjen. A változás a Mentés után azonnal él.</p>' +
			'<div class="cs-card"><div class="cs-nth"><h3>Ki mit kap</h3><label class="cs-ntu">Kolléga <select data-ntu><option value="all">Mindenki</option>' + N.users.map(u => '<option value="' + u.id + '"' + (String(S.ntu) === String(u.id) ? ' selected' : '') + '>' + esc(u.n) + (u.admin ? ' (admin)' : '') + '</option>').join('') + '</select></label></div>' +
			'<p class="cs-muted">' + (who ? esc(who.n) + ' értesítései.' : 'Mindenki egyszerre: a pipa mindenkinél be- vagy kikapcsol; a félig jelölt négyzet azt jelenti, hogy van, akinél be van kapcsolva, és van, akinél nincs.') + ' Csengő: ' + CH[0][2] + ' · Telefon: ' + CH[1][2] + ' · Pumble: ' + CH[2][2] + '.</p>' +
			'<div class="cs-tw"><table class="cs-t cs-nt"><thead><tr><th>Esemény</th>' + CH.map(c => '<th>' + c[1] + '</th>').join('') + '</tr></thead>' +
			groups.map(g => '<tbody><tr class="cs-ntg"><th colspan="4">' + esc(g.g) + '</th></tr>' + g.ks.map(row).join('') + '</tbody>').join('') + '</table></div></div>' +
			'<div class="cs-card"><h3>Közös csatornák (Pumble)</h3><ul class="cs-chl">' + N.ch.map(c => '<li><div class="cs-chh">' + sw('ch_' + c.k, S.ntc[c.k], esc(c.l)) + '<span class="cs-st ' + tgt[c.target][0] + '">' + tgt[c.target][1] + '</span><button type="button" class="cpx-btn ghost" data-cht="' + c.k + '">Próbaüzenet</button></div><small>' + esc(c.d) + (c.fb ? ' ' + esc(c.fb) : '') + '</small>' +
				'<details><summary>Webhook megadása vagy cseréje</summary>' + secret('h_' + c.k, c.target === 'own', 'https://api.pumble.com/workspaces/…/incomingWebhooks/postMessage/…') + '</details></li>').join('') + '</ul></div>' +
			'<div class="cs-card"><h3>Személyes Pumble-címek</h3><p class="cs-muted">Ide mennek a fenti táblázat Pumble-oszlopának üzenetei: ha a kollégának van saját címe, oda, különben a közös értesítési csatornába.</p><label class="cs-lbl">Közös értesítési csatorna</label>' + secret('common', d.notif.common, 'https://api.pumble.com/workspaces/…/incomingWebhooks/postMessage/…') + '<label class="cs-chk"><input type="checkbox" data-k="test"> próbaüzenet a közös csatornára</label>' +
			N.users.map(u => '<div class="cs-row"><span>' + esc(u.n) + '</span>' + secret('u' + u.id, d.notif.users[u.id], 'saját csatorna webhookja (nem kötelező)') + '</div>').join('') + '</div>' +
			'<div class="cs-bar"><button type="button" class="cpx-btn" data-save>Mentés</button></div>';
		const paint = () => {
			box.querySelectorAll('[data-nk]').forEach(cb => { const k = N.kinds.find(x => x.k === cb.dataset.nk), st = state(k, cb.dataset.nc); cb.checked = st.n > 0 && st.on === st.n; cb.indeterminate = st.on > 0 && st.on < st.n; });
			N.kinds.forEach(k => { const w = box.querySelector('[data-warn="' + k.k + '"]'); if (w) w.hidden = !nobody(k); });
		};
		paint();
		box.querySelector('[data-ntu]').addEventListener('change', e => { S.ntu = e.target.value; secNotif(box, d); });
		box.querySelectorAll('[data-nk]').forEach(cb => cb.addEventListener('change', () => {
			const k = N.kinds.find(x => x.k === cb.dataset.nk);
			(who ? [who] : elig(k)).forEach(u => { S.ntp[u.id] = S.ntp[u.id] || {}; S.ntp[u.id][k.k] = S.ntp[u.id][k.k] || {}; S.ntp[u.id][k.k][cb.dataset.nc] = cb.checked ? 1 : 0; });
			paint();
		}));
		N.ch.forEach(c => { const el = box.querySelector('[data-k="ch_' + c.k + '"]'); if (el) el.addEventListener('change', () => { S.ntc[c.k] = el.checked ? 1 : 0; }); });
		box.querySelectorAll('[data-cht]').forEach(b => b.addEventListener('click', async () => {
			b.disabled = true; const t = b.textContent; b.textContent = 'Küldés…';
			try { const r = await post('cp_set_admin', { sec: 'chtest', ch: b.dataset.cht }); toast(r.msg); } catch (e) { toast(e.message, true); }
			b.disabled = false; b.textContent = t;
		}));
		box.querySelector('[data-save]').addEventListener('click', async e => {
			const btn = e.currentTarget, hooks = {};
			N.ch.forEach(c => { const v = val(box, 'h_' + c.k), cl = val(box, 'h_' + c.k + '_clear'); if (v || cl) hooks[c.k] = { v: v, clear: cl ? 1 : 0 }; });
			const us = {}; N.users.forEach(u => { const v = val(box, 'u' + u.id), c = val(box, 'u' + u.id + '_clear'); if (v || c) us[u.id] = { v: v, clear: c ? 1 : 0 }; });
			const personal = Object.keys(us).length || val(box, 'common') || val(box, 'common_clear') || val(box, 'test');
			if (personal) { try { const r = await post('cp_set_admin', { sec: 'notif', common: val(box, 'common'), common_clear: val(box, 'common_clear'), users: JSON.stringify(us), test: val(box, 'test') }); if (r.msg) toast(r.msg); } catch (er) { toast(er.message, true); return; } }
			S.ntpSrc = null;
			save(btn, 'cp_set_admin', { sec: 'ntprefs', prefs: JSON.stringify(S.ntp), ch: JSON.stringify(S.ntc), hooks: JSON.stringify(hooks) });
		});
	}
	/* ------------------------------------------------------------ v2.9.433: Szelfigép-értesítések – típusonként be/ki, kinek, hova, csak rendezvény alatt; csendes órák */
	function secBn(box, d) {
		const N = d.bn;
		if (!N) { box.innerHTML = '<h2>Szelfigép-értesítések</h2><div class="cpx-empty">Nem érhető el.</div>'; return; }
		const C = N.cfg, H = N.hooks, ck = (k, on, l) => '<label class="cs-chk"><input type="checkbox" data-k="' + k + '"' + (on ? ' checked' : '') + '> ' + l + '</label>';
		const chanOpt = (k, v, own) => '<select data-k="bn_' + k + '_chan"><option value="">nincs</option><option value="setup"' + (v === 'setup' ? ' selected' : '') + '>Kitelepülés csatorna' + (H.setup ? '' : ' (nincs webhook)') + '</option><option value="notif"' + (v === 'notif' ? ' selected' : '') + '>Közös értesítési csatorna' + (H.notif ? '' : ' (nincs webhook)') + '</option><option value="akos"' + (v === 'akos' ? ' selected' : '') + '>Ákos privát csatorna' + (H.akos ? '' : ' (nincs webhook)') + '</option><option value="own"' + (v === 'own' ? ' selected' : '') + '>Saját webhook (lent)' + (own ? '' : ' – nincs megadva') + '</option></select>';
		box.innerHTML = '<h2>Szelfigép-értesítések</h2><p class="cs-note">Mi, kinek és hova menjen a Crazy Booth gépekről. A kolléga a saját Értesítések-beállításában ezen felül is kikapcsolhatja magának.</p>' +
			'<div class="cs-card"><h3>Ákos privát Pumble-csatornája</h3><p class="cs-muted">' + (H.akos ? '✓ Be van állítva.' : 'Nincs megadva.') + ' Új címhez másold be a Pumble bejövő webhook címét; törléshez írj „-” jelet. Üresen hagyva a mostani marad.</p><input type="password" autocomplete="off" data-k="bn_hook_akos" placeholder="https://api.pumble.com/workspaces/…/incomingWebhooks/postMessage/…" style="width:100%"></div>' +
			'<div class="cs-card"><h3>Csendes órák</h3>' + sw('bn_q_on', C.quiet.on, 'Csendes órák – ilyenkor csak a panel csengője jelez (telefon és Pumble nem)') +
			'<div class="cs-row"><span>Ettől</span><input type="time" data-k="bn_q_from" value="' + esc(C.quiet.from) + '"><span>eddig</span><input type="time" data-k="bn_q_to" value="' + esc(C.quiet.to) + '"></div></div>' +
			N.kinds.map(k => { const c = C.k[k.k]; return '<div class="cs-card cs-bn" data-bn="' + k.k + '">' + sw('bn_' + k.k + '_on', c.on, '<b>' + esc(k.l) + '</b>') + '<p class="cs-muted">' + esc(k.d) + '</p>' +
				'<label class="cs-lbl">Kinek</label><div class="cs-users">' + N.users.map(u => '<label class="cs-chk"><input type="checkbox" data-bnu="' + k.k + '" value="' + u.id + '"' + (c.to.includes(u.id) ? ' checked' : '') + '> ' + esc(u.n) + '</label>').join('') + '</div>' +
				'<label class="cs-lbl">Hova</label><div class="cs-row">' + ck('bn_' + k.k + '_b', c.b, 'Csengő a panelben') + ck('bn_' + k.k + '_p', c.p, 'Telefon (push)') + ck('bn_' + k.k + '_u', c.u, 'Személyes Pumble') + '</div>' +
				'<div class="cs-row"><span>Pumble-csatorna</span>' + chanOpt(k.k, c.chan, k.own) + '</div><div class="cs-row"><span>Saját webhook</span><input type="password" autocomplete="off" data-k="bn_' + k.k + '_hook" placeholder="' + (k.own ? '✓ beállítva – új címhez írd be, törléshez „-”' : 'https://api.pumble.com/…') + '" style="flex:1;min-width:200px"></div>' + ck('bn_' + k.k + '_ev', c.ev, 'Csak rendezvény alatt (a próbagépek, tesztek nem riasztanak)') + '</div>'; }).join('') +
			'<div class="cs-bar"><button type="button" class="cpx-btn" data-save>Mentés</button></div>';
		box.querySelector('[data-save]').addEventListener('click', e => {
			const o = { quiet: { on: val(box, 'bn_q_on') ? 1 : 0, from: val(box, 'bn_q_from'), to: val(box, 'bn_q_to') }, k: {}, hook_akos: val(box, 'bn_hook_akos') || '' };
			N.kinds.forEach(k => { const g = f => val(box, 'bn_' + k.k + '_' + f); o.k[k.k] = { on: g('on') ? 1 : 0, b: g('b') ? 1 : 0, p: g('p') ? 1 : 0, u: g('u') ? 1 : 0, ev: g('ev') ? 1 : 0, chan: g('chan'), to: [...box.querySelectorAll('[data-bnu="' + k.k + '"]:checked')].map(x => Number(x.value)), hook: g('hook') || '' }; });
			save(e.currentTarget, 'cp_set_admin', { sec: 'bn', cfg: JSON.stringify(o) });
		});
	}
	/* ------------------------------------------------------------ menü (2026-12-03): sorrend, csoportok (almenük) fogd-és-viddel – mindenkinek */
	function secMenu(box) {
		const M = window.CPXMenu && window.CPXMenu.model(); if (!M) { box.innerHTML = '<h2>Menü</h2><div class="cpx-empty">Nem érhető el – töltsd újra az oldalt.</div>'; return; }
		let T = JSON.parse(JSON.stringify(M.tree)); const K = M.known, nm = id => K.get(id) || id;
		const ar = (a, d) => '<button type="button" class="mn-b" data-mv="' + a + '" title="' + d + '" aria-label="' + d + '">' + ({ up: '↑', dn: '↓', in: '→', out: '←', del: '✕' })[a] + '</button>';
		const row = (it, gi) => '<li class="mn-i" draggable="true" data-id="' + esc(it.id) + '"><span class="mn-h" aria-hidden="true">⠿</span><input class="mn-in" value="' + esc(it.label || '') + '" placeholder="' + esc(nm(it.id)) + '" aria-label="' + esc(nm(it.id)) + ' – felirat"><small>' + esc(nm(it.id)) + '</small>' + ar('up', 'Feljebb') + ar('dn', 'Lejjebb') + (gi < 0 ? ar('in', 'Az előző csoportba') : ar('out', 'Ki a csoportból')) + '</li>';
		function draw() {
			box.querySelector('[data-mn]').innerHTML = T.map((e, i) => e.t === 'grp'
				? '<li class="mn-g" draggable="true" data-g="' + i + '"><div class="mn-gh"><span class="mn-h" aria-hidden="true">⠿</span><span class="mn-f" aria-hidden="true">▸</span><input class="mn-in mn-gl" value="' + esc(e.label) + '" aria-label="Csoport neve">' + ar('up', 'Feljebb') + ar('dn', 'Lejjebb') + ar('del', 'Csoport törlése (a menüpontjai kikerülnek)') + '</div><ul class="mn-sub" data-sub="' + i + '">' + (e.items.length ? e.items.map(x => row(x, i)).join('') : '<li class="mn-empty">Húzz ide menüpontot</li>') + '</ul></li>'
				: row(e, -1)).join('');
		}
		box.innerHTML = '<h2>Menü</h2><p class="cs-note">A bal oldali menü sorrendje és csoportjai – a WordPress menüszerkesztőjéhez hasonlóan. Húzd a sorokat a ⠿ fogónál: máshová, egy csoportba (almenü) vagy onnan ki. A nyilakkal húzás nélkül is mozgathatsz. A felirat átírható (üresen az eredeti marad). Mindenkinél ez a menü látszik; amit valaki nem láthat (jogosultság), az nála kimarad.</p>' +
			'<div class="cs-card"><ul class="mn" data-mn></ul><div class="cs-row" style="margin-top:10px"><button type="button" class="cpx-btn ghost sm" data-mng>+ Új csoport</button></div></div>' +
			'<div class="cs-bar"><button type="button" class="cpx-btn" data-save>Mentés</button><button type="button" class="cpx-btn ghost" data-mnr>Alapértelmezett visszaállítása</button></div>';
		const L = box.querySelector('[data-mn]');
		draw();
		/* a sor helye: [csoport-index vagy -1, index] */
		const where = li => { const sub = li.parentElement.closest('[data-sub]'); const list = li.parentElement; const idx = [...list.children].filter(x => !x.classList.contains('mn-empty')).indexOf(li); return sub ? [Number(sub.dataset.sub), idx] : [-1, [...L.children].indexOf(li)]; };
		/* feliratok beolvasása a mozgatás előtt (a rajzolás felülírja) */
		const sync = () => { L.querySelectorAll('li.mn-i').forEach(li => { const [g, i] = where(li); const it = (g < 0 ? T : T[g].items)[i]; if (it) it.label = li.querySelector('.mn-in').value.trim(); }); L.querySelectorAll('li.mn-g').forEach(li => { const g = T[Number(li.dataset.g)]; if (g) g.label = li.querySelector('.mn-gl').value.trim() || 'Csoport'; }); };
		L.addEventListener('click', e => {
			const b = e.target.closest('[data-mv]'); if (!b) return; sync();
			const li = b.closest('li'), mv = b.dataset.mv;
			if (li.classList.contains('mn-g')) {
				const i = Number(li.dataset.g);
				if (mv === 'del') { const g = T.splice(i, 1)[0]; T.splice(i, 0, ...g.items); }
				else { const j = mv === 'up' ? i - 1 : i + 1; if (j >= 0 && j < T.length) { const g = T.splice(i, 1)[0]; T.splice(j, 0, g); } }
				draw(); return;
			}
			const [g, i] = where(li), arr = g < 0 ? T : T[g].items;
			if (mv === 'up' && i > 0) { arr.splice(i - 1, 0, arr.splice(i, 1)[0]); }
			else if (mv === 'dn' && i < arr.length - 1) { arr.splice(i + 1, 0, arr.splice(i, 1)[0]); }
			else if (mv === 'in') { let k = i - 1; while (k >= 0 && T[k].t !== 'grp') k--; if (k >= 0) T[k].items.push(T.splice(i, 1)[0]); }
			else if (mv === 'out') { const it = T[g].items.splice(i, 1)[0]; T.splice(g + 1, 0, it); }
			draw();
		});
		/* fogd és vidd */
		let D = null, mark = null;
		const clr = () => { if (mark) { mark.classList.remove('mn-before', 'mn-after', 'mn-into'); mark = null; } };
		L.addEventListener('dragstart', e => { const li = e.target.closest('li.mn-i, li.mn-g'); if (!li) return; sync(); D = li.classList.contains('mn-g') ? { g: Number(li.dataset.g) } : { at: where(li) }; li.classList.add('mn-drag'); e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', 'm'); } catch (x) { /* */ } });
		L.addEventListener('dragend', () => { D = null; clr(); L.querySelectorAll('.mn-drag').forEach(x => x.classList.remove('mn-drag')); });
		const target = e => {
			const sub = e.target.closest('[data-sub]'), li = e.target.closest('li.mn-i, li.mn-g, li.mn-empty');
			if (!li) return null;
			if (li.classList.contains('mn-empty')) return { el: li, into: Number(sub.dataset.sub) };
			const r = li.getBoundingClientRect(), y = e.clientY - r.top;
			if (li.classList.contains('mn-g')) { const h = li.querySelector('.mn-gh').getBoundingClientRect(); if (D && D.at && e.clientY < h.bottom && y > h.height * 0.25 && y < h.height * 0.75) return { el: li, into: Number(li.dataset.g), end: 1 }; return { el: li, top: Number(li.dataset.g), after: y > h.height / 2 }; }
			const [g, i] = where(li); return { el: li, at: [g, i], after: y > r.height / 2 };
		};
		L.addEventListener('dragover', e => {
			if (!D) return; const t = target(e); if (!t) return; e.preventDefault(); clr(); mark = t.el;
			t.el.classList.add(t.into != null ? 'mn-into' : t.after ? 'mn-after' : 'mn-before');
		});
		L.addEventListener('drop', e => {
			if (!D) return; e.preventDefault(); const t = target(e); clr(); if (!t) return;
			/* a cél a szomszédos elemhez viszonyítva (nem sorszámmal – a kivétel elcsúsztatná) */
			const it = D.g != null ? T[D.g] : (D.at[0] < 0 ? T : T[D.at[0]].items)[D.at[1]];
			const src = D.g != null || D.at[0] < 0 ? T : T[D.at[0]].items;
			let arr, ref = null, after = false;
			if (t.into != null) { arr = T[t.into].items; }
			else if (t.top != null) { arr = T; ref = T[t.top]; after = t.after; }
			else { arr = t.at[0] < 0 ? T : T[t.at[0]].items; ref = arr[t.at[1]]; after = t.after; }
			if (D.g != null && arr !== T) { ref = T[t.into != null ? t.into : t.at[0]]; arr = T; after = true; } /* csoport csak a főszintre */
			if (ref === it || (D.g != null && t.into === D.g)) { D = null; draw(); return; }
			src.splice(src.indexOf(it), 1);
			arr.splice(ref ? arr.indexOf(ref) + (after ? 1 : 0) : arr.length, 0, it);
			D = null; draw();
		});
		box.querySelector('[data-mng]').addEventListener('click', () => { sync(); const n = T.filter(e => e.t === 'grp').length + 1; T.push({ t: 'grp', id: 'g' + Date.now().toString(36), label: 'Új csoport ' + n, items: [] }); draw(); });
		box.querySelector('[data-mnr]').addEventListener('click', e => { if (!window.confirm('Visszaállítod az alapértelmezett menüt? A saját sorrend és csoportok elvesznek.')) return; save(e.currentTarget, 'cp_set_admin', { sec: 'menu', menu: '[]' }, () => location.reload()); });
		box.querySelector('[data-save]').addEventListener('click', e => { sync(); save(e.currentTarget, 'cp_set_admin', { sec: 'menu', menu: JSON.stringify(T) }, () => setTimeout(() => location.reload(), 600)); });
	}
	/* ------------------------------------------------------------ levelezés */
	function secMail(box, d) {
		const m = d.mail, s = m.send || {};
		box.innerHTML = '<h2>Levelezés</h2>' +
			'<div class="cs-card"><h3>Postafiók</h3><p class="cs-note">' + esc(m.imap.user) + ' · ' + esc(m.imap.host) + ' · jelszó: ' + (m.imap.pw ? 'beállítva' : '<b>nincs megadva</b>') + ' (a jelszót és a régi levelek importját a WordPressben, a Crazy levelezés oldalon állítod).</p>' +
			sw('sync_on', m.sync_on, 'Folyamatos beérkezés (5 percenként, csak olvasva)') + '<p class="cs-muted">' + (m.sync_last ? 'Utolsó ellenőrzés: ' + esc(m.sync_last) + ' · eddig átvéve: ' + m.sync_n + (m.sync_err ? ' · hiba: ' + esc(m.sync_err) : '') : 'Még nem futott.') + '</p></div>' +
			(m.send ? '<div class="cs-card"><h3>Küldés a panelből (próbaüzem)</h3>' + sw('send_on', s.on, 'Küldés bekapcsolva a kijelölt kollégáknak') +
				'<label class="cs-lbl">Kik küldhetnek</label><div class="cs-users">' + d.users.filter(u => u.a).map(u => '<label class="cs-chk"><input type="checkbox" data-su="' + u.id + '"' + (s.users.includes(u.id) ? ' checked' : '') + '> ' + esc(u.n) + (u.sig ? ' <small>(saját aláírás ✓)</small>' : '') + '</label>').join('') + '</div>' +
				'<div class="cs-grid"><label>Feladó neve<input type="text" data-k="from_name" value="' + esc(s.from_name) + '"></label><label>Kimenő szerver<input type="text" data-k="host" value="' + esc(s.host) + '" placeholder="' + esc(m.imap.host) + '" readonly title="Csak a WordPress adminban módosítható (biztonság)"></label><label>Port<input type="number" data-k="port" value="' + s.port + '" readonly title="Csak a WordPress adminban módosítható (biztonság)"></label><label>Titkosítás<select data-k="secure" disabled title="Csak a WordPress adminban módosítható (biztonság)"><option value="ssl"' + (s.secure === 'ssl' ? ' selected' : '') + '>SSL (465)</option><option value="tls"' + (s.secure === 'tls' ? ' selected' : '') + '>STARTTLS (587)</option></select></label></div>' +
				sw('append', s.append, 'Másolat a postafiók Elküldött mappájába' + (s.sent_folder ? ' (' + esc(s.sent_folder) + ')' : '')) +
				'<h3 style="margin-top:14px">Megnyitás-követés</h3>' + sw('px_on', m.px_on, 'Látszódjon, mikor nyitotta meg az ügyfél a panelből küldött levelet') +
				'<p class="cs-note">A levélbe egy láthatatlan kép kerül a saját domainről; a megnyitás ideje a levél alatt és a deal idővonalán látszik. Csak időpontot és darabszámot tárolunk, 90 napig. Az iPhone / Mac levelezője a levelet automatikusan „megnyithatja” – ezt a panel külön jelöli. Kikapcsolva az új levelekbe nem kerül kép.</p>' +
				'<label class="cs-lbl">Közös aláírás (ha a kollégának nincs saját)</label><textarea data-k="sign" rows="4">' + esc(s.sign) + '</textarea>' +
				'<div class="cs-bar"><button type="button" class="cpx-btn ghost" data-smtp>SMTP-kapcsolat ellenőrzése (nem küld levelet)</button></div></div>' : '') +
			'<div class="cs-bar"><button type="button" class="cpx-btn" data-save>Mentés</button></div>';
		box.querySelector('[data-save]').addEventListener('click', e => {
			const su = Array.from(box.querySelectorAll('[data-su]')).filter(c => c.checked).map(c => Number(c.dataset.su));
			if (val(box, 'send_on') && !su.length) { toast('Jelölj ki legalább egy kollégát, aki küldhet.', true); return; }
			save(e.currentTarget, 'cp_set_admin', { sec: 'mail', px_on: box.querySelector('[data-k="px_on"]') ? (val(box, 'px_on') ? '1' : '0') : 'keep', sync_on: val(box, 'sync_on'), send_on: val(box, 'send_on'), send_users: JSON.stringify(su), from_name: val(box, 'from_name'), host: val(box, 'host'), port: val(box, 'port'), secure: val(box, 'secure'), append: val(box, 'append'), sign: val(box, 'sign') });
		});
		const t = box.querySelector('[data-smtp]');
		if (t) t.addEventListener('click', () => save(t, 'cp_set_admin', { sec: 'smtp' }));
	}
	/* ------------------------------------------------------------ AI */
	function secAi(box, d) {
		const a = d.ai;
		if (!a) { box.innerHTML = '<h2>AI</h2><p class="cs-muted">Az AI-modul nincs betöltve.</p>'; return; }
		box.innerHTML = '<h2>AI válaszvarázsló</h2><p class="cs-note">A levelekre az AI válaszpiszkozatot ír a korábbi levelek és a deal adatai alapján. A nevek, e-mail-címek és telefonszámok álnevesítve mennek ki. Ugyanaz a Claude-modell fut az OpenRouteren (openrouter.ai → Keys) vagy közvetlenül az Anthropicnál (console.anthropic.com); a panel a kulcsokat titkosítva tárolja és nem mutatja vissza.</p>' +
			'<div class="cs-card">' + sw('on', a.on, 'AI válasz bekapcsolva') +
				'<label class="cs-lbl">Szolgáltató</label><select data-k="prov"><option value="openrouter"' + (a.prov === 'openrouter' ? ' selected' : '') + '>OpenRouter (az OpenRouter-egyenlegből)</option><option value="anthropic"' + (a.prov !== 'openrouter' ? ' selected' : '') + '>Anthropic (közvetlen)</option></select>' +
				'<label class="cs-lbl">OpenRouter API-kulcs ' + (a.orkey ? '<span class="cs-st ok">beállítva</span>' : '<span class="cs-st bad">nincs</span>') + '</label>' + secret('orkey', a.orkey, 'sk-or-…') +
				'<label class="cs-lbl">Anthropic API-kulcs ' + (a.key ? '<span class="cs-st ok">beállítva</span>' : '<span class="cs-st bad">nincs</span>') + '</label>' + secret('key', a.key, 'sk-ant-…') +
			'<div class="cs-grid"><label>Modell<select data-k="model">' + Object.keys(a.models).map(k => '<option value="' + esc(k) + '"' + (k === a.model ? ' selected' : '') + '>' + esc(a.models[k]) + '</option>').join('') + '</select></label><label>Alaposság<select data-k="effort">' + [['low', 'gyors'], ['medium', 'kiegyensúlyozott'], ['high', 'alapos']].map(x => '<option value="' + x[0] + '"' + (a.effort === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label></div>' +
			'<label class="cs-lbl">Stílus, szabályok (nem kötelező)</label><textarea data-k="style" rows="4" placeholder="pl. tegeződünk, rövid bekezdések, a végén mindig kérdezzünk rá a dátumra">' + esc(a.style) + '</textarea></div><div class="cs-bar"><button type="button" class="cpx-btn" data-save>Mentés</button></div>';
		box.querySelector('[data-save]').addEventListener('click', e => save(e.currentTarget, 'cp_set_admin', { sec: 'ai', on: val(box, 'on'), prov: val(box, 'prov'), orkey: val(box, 'orkey'), orkey_clear: val(box, 'orkey_clear'), key: val(box, 'key'), key_clear: val(box, 'key_clear'), model: val(box, 'model'), effort: val(box, 'effort'), style: val(box, 'style') }));
	}
	/* ------------------------------------------------------------ Salesmate-be írás, hátterek */
	/* v2.9.124: rohadás – határidők és türelmi idők szakaszonként */
	function secRot(box, d) {
		const o = d.rot; if (!o) { box.innerHTML = '<h2>Rohadás</h2><div class="cpx-empty">Nem érhető el.</div>'; return; }
		const n = (k, unit, max) => '<span class="cs-rn"><input type="number" min="0" max="' + max + '" step="1" data-k="' + k + '" value="' + esc(o[k]) + '"> ' + unit + '</span>';
		const row = (st, rule, grace) => '<tr><th>' + st + '</th><td>' + rule + '</td><td>' + grace + '</td></tr>';
		box.innerHTML = '<h2>Rohadás</h2><p class="cs-note">Mikor számít egy nyitott deal „rohadónak” a Pipeline-on (a csempe elszíneződik halványsárgától pirosig). A <b>türelmi idő</b>: ha mi foglalkoztunk a deallel (kimenő levél, deal- vagy levélszál-jegyzet, elvégzett tevékenység), ennyi ideig nem rohad, akkor sem, ha a határidő lejárt – a szakaszváltás nem mindig rajtunk múlik.</p>' +
			'<div class="cs-card"><table class="cs-t cs-rot"><thead><tr><th>Szakasz</th><th>Határidő</th><th>Türelmi idő a legutóbbi saját kommunikációtól</th></tr></thead><tbody>' +
			row('Érdeklődő / Megrendelő', n('lead_h', 'órával a szakaszba kerülés után', 720), n('g_lead_h', 'óra', 720)) +
			row('Ajánlat kiküldve', n('offer_d', 'nappal a szakaszba kerülés után', 365), n('g_offer', 'nap', 90)) +
			row('Adatlap kiküldve', n('sheet_before', 'nappal a rendezvény előtt', 120) + '<br>' + n('sheet_min', 'napot legalább a szakaszban', 60), n('g_sheet', 'nap', 60)) +
			row('Adatlap kitöltve', n('fill_d', 'nappal a szakaszba kerülés után (addig ki kell küldeni a szerződést)', 90), n('g_fill', 'nap', 60)) +
			row('Szerződés kiküldve', n('con_before', 'nappal a rendezvény előtt', 365) + '<br>' + n('con_min', 'napot legalább a szakaszban', 90), n('g_con', 'nap', 90)) +
			row('Szerződés aláírva, Rendezvény felkészül', '<span class="cs-muted">nem rohad</span>', '') +
			row('Rendezvény lement', n('done_wd', 'munkanappal a rendezvény után (ha nincs lezárva)', 30), n('g_done', 'nap', 30)) +
			'</tbody></table></div><div class="cs-bar"><button type="button" class="cpx-btn" data-save>Mentés</button><button type="button" class="cpx-btn ghost" data-def>Alapértékek</button></div>';
		const keys = ['lead_h', 'offer_d', 'sheet_before', 'sheet_min', 'fill_d', 'g_fill', 'con_before', 'con_min', 'done_wd', 'g_lead_h', 'g_offer', 'g_sheet', 'g_con', 'g_done'];
		box.querySelector('[data-save]').addEventListener('click', e => { const p = { sec: 'rot' }; keys.forEach(k => { p[k] = val(box, k); }); save(e.currentTarget, 'cp_set_admin', p); });
		box.querySelector('[data-def]').addEventListener('click', () => { const D = { lead_h: 24, offer_d: 30, sheet_before: 7, sheet_min: 3, fill_d: 3, g_fill: 2, con_before: 30, con_min: 7, done_wd: 2, g_lead_h: 24, g_offer: 7, g_sheet: 3, g_con: 7, g_done: 2 }; keys.forEach(k => { const i = box.querySelector('[data-k="' + k + '"]'); if (i) i.value = D[k]; }); });
	}
	function secPanel(box, d) {
		const p = d.panel;
		box.innerHTML = '<h2>Salesmate és hátterek</h2>' +
			'<div class="cs-card"><h3>Írás a Salesmate-be</h3>' + sw('stage_write', p.stage_write, 'A panel módosításai a Salesmate-be is beíródnak') + '<p class="cs-note">Kikapcsolva a panel semmit nem ír a Salesmate-be: nem lehet deal-t szerkeszteni, szakaszt váltani, jegyzetet és tevékenységet felvenni. Párhuzamos működéshez maradjon bekapcsolva.</p></div>' +
			'<div class="cs-card"><h3>Hátterek</h3><p class="cs-note">A háttérlista a crazyphoto.hu „Választható hátterek” oldaláról jön. Ide azokat írd, amik ott nincsenek, vagy amiből több darab van – soronként: <code>Név</code> vagy <code>Név|darab</code>.</p><textarea data-k="backgrounds" rows="6">' + esc(p.backgrounds) + '</textarea>' +
			'<h3>Kétoldalas hátterek (párok)</h3><p class="cs-note">Soronként egy fizikai háttér két oldala: <code>Arany - Levelek 2</code>. Az egyik foglalása a párját is foglalja aznapra.</p>' + (p.unknown.length ? '<p class="cs-warn">A háttérlistában nem szerepel: <b>' + p.unknown.map(esc).join(', ') + '</b></p>' : '') + '<textarea data-k="bg_pairs" rows="8">' + esc(p.bg_pairs) + '</textarea></div><div class="cs-bar"><button type="button" class="cpx-btn" data-save>Mentés</button></div>';
		box.querySelector('[data-save]').addEventListener('click', e => { if (!val(box, 'stage_write') && p.stage_write && !window.confirm('Kikapcsolod a Salesmate-be írást? Ezután a panelből nem lehet módosítani.')) return; save(e.currentTarget, 'cp_set_admin', { sec: 'panel', stage_write: val(box, 'stage_write'), backgrounds: val(box, 'backgrounds'), bg_pairs: val(box, 'bg_pairs') }); });
	}
	/* ------------------------------------------------------------ v1.70: átállás a Salesmate-ről */
	/* v1.78: a szerződésszerkesztő szövegei (jogi alap, szolgáltatásmodulok, kiállítók) – az alap a Drive-sablonokból, itt átírható */
	const CTL = { targy_intro: 'A megbízás tárgya – bevezető', feladat_intro: 'Megbízott feladatai – bevezető', megbizott_common: 'Megbízott általános vállalásai', megbizo_intro: 'Megbízó feladatai – 1. bekezdés', megbizo_intro2: 'Megbízó feladatai – 2. bekezdés', transport: 'Szállítás, telepítés', parking: 'Parkolás', damage: 'Kárfelelősség ({DEV} = eszköz)', late_interest: 'Késedelmi kamat', acknowledge: 'Díjazás elfogadása', unforeseen: 'Előre nem látható kiegészítő szolgáltatások', invoice_mod: 'Számlamódosítás', contact_intro: 'Kapcsolattartás – bevezető', teljesites: 'Teljesítés ({DEV} = eszköz)', lemondas: 'Lemondás és elállás', vis: 'Vis maior', jog: 'Joghatóság', egyeb_ptk: 'Egyéb – Ptk.', gdpr: 'Adatvédelem (GDPR)', storage: 'Kép-/videótárolás ({MEDIA})', egyeb_post: 'Egyéb – titoktartás, együttműködés',
		name: 'Megnevezés (a szerkesztőben és a szerződés alcímeként)', line: '„Szolgáltatás:” sorban', hours: 'Alap óraszám', tasks: 'Megbízott feladatai ({H} = óra)', hatter: 'Van háttérválasztás', reqs: 'Megbízó biztosítja (felsorolás)', reqs_extra: 'Megbízó – további bekezdések', transport: 'Szállítás-bekezdés kell', dev: 'Eszköz megnevezése (kárfelelősség)', tdev: 'Eszköz megnevezése (teljesítés)', teljesites: 'Egyedi teljesítés-szöveg (üres = általános)', extras: 'Kiegészítő szolgáltatások ({P:30000} = ár)', cash: 'Helyszíni készpénz megengedett', media: 'Készül kép/videó (tárolási mondat)', extra_egyeb: 'Egyéb rendelkezések – további', rows: 'Adatok (soronként: Címke | érték)', sign: 'Aláírás (soronként)', contact: 'Kapcsolattartó (1. sor név, 2. sor telefon)' };
	const CTLL = { transport: 'Szállítás, telepítés', teljesites: 'Teljesítés ({DEV} = eszköz)' };
	async function secCt(box, d, part) {
		box.innerHTML = '<h2>Szerződésmodulok</h2><div class="cpx-empty">Betöltés…</div>';
		let x;
		try { x = await post('cp_ct_lib_get', { part: part || S.ctPart || 'legal' }); } catch (e) { box.innerHTML = '<h2>Szerződésmodulok</h2><div class="cpx-empty err">' + esc(e.message) + '</div>'; return; }
		S.ctPart = x.part;
		const toText = (k, v) => Array.isArray(v) ? (k === 'rows' ? v.map(r => r.join(' | ')).join('\n') : v.join(k === 'sign' || k === 'contact' || k === 'reqs' || k === 'tasks' ? '\n' : '\n\n')) : String(v == null ? '' : v);
		const fromText = (k, base, t) => { if (Array.isArray(base)) { if (k === 'rows') return t.split('\n').map(l => l.split('|').map(z => z.trim())).filter(r => r[0]); return (k === 'sign' || k === 'contact' || k === 'reqs' || k === 'tasks' ? t.split('\n') : t.split(/\n\s*\n/)).map(z => z.trim()).filter(Boolean); } if (typeof base === 'boolean') return t; if (typeof base === 'number') return Number(t); return t; };
		const field = f => {
			const lab = (x.part.indexOf('legal') === 0 && CTLL[f.k]) || CTL[f.k] || f.k, ov = f.over ? ' <span class="cs-tag">átírva</span>' : '';
			let inp;
			if (typeof f.base === 'boolean') inp = '<label class="cs-chk"><input type="checkbox" data-ctf="' + f.k + '"' + (f.v ? ' checked' : '') + '> igen</label>';
			else if (f.k === 'media') inp = '<select data-ctf="media">' + [['', 'nincs'], ['kep', 'képek'], ['video', 'videók'], ['kepvideo', 'képek és videók']].map(o => '<option value="' + o[0] + '"' + (f.v === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select>';
			else if (typeof f.base === 'number') inp = '<input type="number" min="1" max="24" data-ctf="' + f.k + '" value="' + esc(f.v) + '" style="width:90px">';
			else { const t = toText(f.k, f.v); inp = '<textarea data-ctf="' + f.k + '" rows="' + Math.min(14, Math.max(2, Math.ceil(t.length / 90) + (t.match(/\n/g) || []).length)) + '">' + esc(t) + '</textarea>'; }
			return '<div class="cs-card ct-ed" data-row="' + f.k + '"><div class="ct-edh"><b>' + esc(lab) + '</b>' + ov + '</div>' + inp + '<div class="cs-bar"><button type="button" class="cpx-btn" data-ctsave="' + f.k + '">Mentés</button>' + (f.over ? '<button type="button" class="cpx-btn ghost" data-ctreset="' + f.k + '">Vissza az alapra</button>' : '') + '</div></div>';
		};
		box.innerHTML = '<style>.ct-ed textarea{width:100%;box-sizing:border-box;font:14px/1.45 Inter,sans-serif;border:1px solid #DDD9D2;border-radius:8px;padding:8px}.ct-edh{margin-bottom:6px}.cs-tag{background:#FFF1CC;color:#8A6400;border-radius:8px;padding:1px 7px;font-size:11.5px;margin-left:6px}[data-ctpart]{display:block;margin-top:4px;max-width:100%;font:14px Inter,sans-serif;padding:6px}</style><h2>Szerződésmodulok</h2><p class="cs-note">Itt írhatod át a szerződésszerkesztő szövegeit. Az alap a Drive-on lévő sablonokból jön; amit átírsz, az „átírva” jelölést kap, és a „Vissza az alapra” gombbal visszaállítható. A <b>{H}</b> (óraszám), <b>{P:30000}</b> (ár – kft.-nél nettó + ÁFA, egyéni vállalkozónál AAM bruttó formában íródik ki), <b>{DEV}</b> (eszköz) és <b>{MEDIA}</b> jelöléseket a panel tölti ki – ezeket hagyd benne. A felsorolásoknál soronként egy tétel, a bekezdéseknél üres sor választja el őket.' + (x.n_over ? ' Átírt mezők összesen: <b>' + x.n_over + '</b>.' : '') + '</p>' +
			'<div class="cs-card"><label>Melyik rész?<select data-ctpart>' + x.parts.map(p => '<option value="' + esc(p[0]) + '"' + (p[0] === x.part ? ' selected' : '') + '>' + esc(p[1]) + '</option>').join('') + '</select></label>' +
			/* 12-16: új szolgáltatás felvétele (pl. Ülőfoci, Csocsó); a panelben felvett törölhető */
			'<div class="cs-bar" style="flex-wrap:wrap;gap:8px"><input data-ctnew placeholder="Új szolgáltatás neve, pl. Csocsó" maxlength="80" style="flex:1;min-width:200px;height:38px;border:1px solid #DDD9D2;border-radius:8px;padding:0 10px;font:14px Inter,sans-serif"><button type="button" class="cpx-btn" data-ctadd>＋ Új szolgáltatás</button>' + (x.custom ? '<button type="button" class="cpx-btn ghost" data-ctdel="' + esc(x.custom) + '">Ez a szolgáltatás törlése</button>' : '') + '</div><small class="cs-note">Az új szolgáltatás a CrazyCatch szövegének mintájára készül a megadott névvel – felvétel után nézd át a mezőit.</small></div>' + x.fields.map(field).join('');
		box.querySelector('[data-ctpart]').addEventListener('change', e => secCt(box, d, e.target.value));
		box.querySelector('[data-ctadd]').addEventListener('click', async e => { const nm = box.querySelector('[data-ctnew]').value.trim(); if (!nm) { toast('Add meg a szolgáltatás nevét.', true); return; } e.currentTarget.disabled = true; try { const r = await post('cp_ct_svc_add', { name: nm }); toast(r.msg); secCt(box, d, r.part); } catch (er) { e.currentTarget.disabled = false; toast(er.message, true); } });
		const cdel = box.querySelector('[data-ctdel]'); if (cdel) cdel.addEventListener('click', async () => { if (!window.confirm('Törlöd ezt a szolgáltatást a szerződésszerkesztőből? A már elkészült szerződéseket nem érinti, de a mentett szerződés-piszkozatokból kimarad.')) return; try { const r = await post('cp_ct_svc_del', { k: cdel.dataset.ctdel }); toast(r.msg); secCt(box, d, 'legal'); } catch (er) { toast(er.message, true); } });
		box.querySelectorAll('[data-ctsave]').forEach(b => b.addEventListener('click', async () => {
			const f = x.fields.find(z => z.k === b.dataset.ctsave), el = box.querySelector('[data-ctf="' + f.k + '"]');
			const v = el.type === 'checkbox' ? el.checked : fromText(f.k, f.base, el.value);
			b.disabled = true;
			try { const r = await post('cp_ct_lib_set', { part: x.part, field: f.k, value: JSON.stringify(v) }); toast(r.msg, r.warn); secCt(box, d, x.part); } catch (e) { b.disabled = false; toast(e.message, true); }
		}));
		box.querySelectorAll('[data-ctreset]').forEach(b => b.addEventListener('click', async () => {
			if (!window.confirm('Visszaállítod ezt a mezőt az eredeti (sablon) szövegre?')) return;
			try { const r = await post('cp_ct_lib_set', { part: x.part, field: b.dataset.ctreset, reset: 1 }); toast(r.msg); secCt(box, d, x.part); } catch (e) { toast(e.message, true); }
		}));
	}
	async function secCut(box) {
		box.innerHTML = '<h2>Átállás a Salesmate-ről</h2><div class="cpx-empty">Betöltés…</div>';
		let x;
		try { x = await post('cp_cut_get', { check: 1 }); } catch (e) { box.innerHTML = '<h2>Átállás a Salesmate-ről</h2><div class="cpx-empty err">' + esc(e.message) + '</div>'; return; }
		const draw = () => {
			const M = [['sm', 'Salesmate'], ['shadow', 'Árnyék'], ['live', 'Panel + tükör'], ['only', 'Csak panel']];
			const ST = { match: ['egyezik', 'ok'], diff: ['eltér', 'bad'], missing: ['hiányzik', 'bad'], pending: ['vár', ''] };
			const FN = {}; x.feats.forEach(f => { FN[f.k] = f.n; });
			box.innerHTML = '<h2>Átállás a Salesmate-ről</h2><p class="cs-note">Funkciónként állítható, ki csinálja: <b>Salesmate</b> (ma) · <b>Árnyék</b> (a Salesmate csinálja, a panel kiszámolja, mit tenne, és összeveti – semmit nem ír és nem küld) · <b>Panel + tükör</b> (a panel csinálja, és visszaírja a Salesmate-be) · <b>Csak panel</b> (a lemondás után). Egy funkció akkor állhat át, ha 10 egymást követő munkanapon nincs eltérés.</p>' +
				'<div class="cs-card"><table class="cs-cut"><thead><tr><th>Funkció</th><th>Ki csinálja</th><th>Elmúlt 3 hét</th><th>Hibátlan munkanapok</th></tr></thead><tbody>' +
				x.feats.map(f => '<tr><td><b>' + esc(f.n) + '</b><small>' + esc(f.d) + '</small></td><td><select data-cut="' + f.k + '">' + M.map(m => '<option value="' + m[0] + '"' + (f.mode === m[0] ? ' selected' : '') + ((m[0] === 'live' || m[0] === 'only') && !f.live_ok ? ' disabled' : '') + '>' + m[1] + ((m[0] === 'live' || m[0] === 'only') && !f.live_ok ? ' (fejlesztés alatt)' : '') + '</option>').join('') + '</select></td>' +
					'<td>' + (f.tot.match || f.tot.diff || f.tot.missing || f.tot.pending ? '<span class="cs-ok">' + (f.tot.match || 0) + ' egyezik</span> · <span class="' + (f.tot.diff ? 'cs-bad' : '') + '">' + (f.tot.diff || 0) + ' eltér</span> · <span class="' + (f.tot.missing ? 'cs-bad' : '') + '">' + (f.tot.missing || 0) + ' hiányzik</span>' + (f.tot.pending ? ' · ' + f.tot.pending + ' vár' : '') : '<span class="cs-note">még nincs eset</span>') + '</td>' +
					'<td><b class="' + (f.streak >= 10 ? 'cs-ok' : '') + '">' + Math.min(f.streak, 10) + ' / 10</b></td></tr>').join('') + '</tbody></table></div>' +
				'<div class="cs-card"><h3>Felelős-kiosztás</h3><p class="cs-note">Az új deal és az új levélszál annak a kollégának a nevére kerül, aki a kiválasztottak közül <b>elsőként foglalkozik vele</b>: levélszálnál aki először válaszol rá, dealnél aki először levelet, választ küld az ügyfélnek a panelből (a megnyitás, szerkesztés, jegyzet vagy szakaszváltás nem számít). Amíg ez nem történik meg, az űrlapos deal ideiglenesen felváltva kerül a kiválasztottakhoz. A kézzel beállított felelőst nem írja felül.</p><div class="cs-rr">' +
					Object.keys(x.users).map(id => '<label class="cs-chk"><input type="checkbox" data-rr="' + id + '"' + (x.rr.includes(Number(id)) ? ' checked' : '') + '> ' + esc(x.users[id]) + '</label>').join('') + '</div><div class="cs-bar"><button type="button" class="cpx-btn" data-rrsave>Mentés</button></div></div>' +
				'<div class="cs-card"><h3>A crazyphoto.hu űrlap figyelése</h3><p class="cs-note">A crazyphoto.hu főoldala nem ezen a weboldalon van, ezért az árnyék-üzemhez oda is be kell tenni ezt a kis kódot (a Salesmate-űrlap mellé, a főoldal aljára). Nem küld semmit a Salesmate-nek, csak a beküldést jelzi a panelnek.</p><textarea readonly rows="3" class="cs-code" data-snip></textarea><div class="cs-bar"><button type="button" class="cpx-btn ghost" data-snipcopy>Kód másolása</button></div></div>' +
				'<div class="cs-card"><h3>Legutóbbi esetek</h3>' + (x.recent.length ? '<ul class="cs-cutl">' + x.recent.map(r => '<li><span class="cs-st ' + (ST[r.st] || ['', ''])[1] + '">' + esc((ST[r.st] || [r.st])[0]) + '</span><div><b>' + esc(r.title || '–') + '</b><small>' + esc(FN[r.feat] || r.feat) + ' · ' + esc(r.at) + (r.deal ? ' · <a href="#deals:' + r.deal + '">#' + r.deal + '</a>' : '') + '</small>' + (r.diff ? '<pre>' + esc(r.diff) + '</pre>' : '') + '</div></li>').join('') + '</ul>' : '<p class="cs-note">Még nincs eset – az első webes ajánlatkéréssel indul.</p>') + '<div class="cs-bar"><button type="button" class="cpx-btn ghost" data-recheck>Egyeztetés most</button></div></div>';
			box.querySelector('[data-snip]').value = '<script>(function(){window.addEventListener(\'SM_FORM_SUBMITTED\',function(e){try{var d=e.detail||{},b=new FormData();b.append(\'action\',\'cp_lead_in\');b.append(\'form\',d.formId||\'\');b.append(\'fname\',d.formName||\'\');b.append(\'page\',location.href);b.append(\'data\',JSON.stringify(d.formData||d));navigator.sendBeacon(\'' + new URL(C.ajax, location.href).href + '\',b);}catch(x){}});})();<\/script>';
			box.querySelector('[data-snipcopy]').addEventListener('click', async () => { try { await navigator.clipboard.writeText(box.querySelector('[data-snip]').value); toast('A kód a vágólapon.'); } catch (e) { box.querySelector('[data-snip]').select(); } });
			box.querySelectorAll('[data-cut]').forEach(sel => sel.addEventListener('change', async () => {
				const f = x.feats.find(y => y.k === sel.dataset.cut);
				if ((sel.value === 'live' || sel.value === 'only') && !window.confirm('Átkapcsolod: ' + f.n + ' → ' + sel.options[sel.selectedIndex].text + '?\n\n' + (/^forms_/.test(f.k) ? 'A weboldalon azonnal a panel saját űrlapja jelenik meg (a gyorsítótár ürül), a deal a panelből jön létre. A Salesmate-ben semmit nem kell kikapcsolni; visszakapcsoláskor újra a Salesmate-űrlap látszik.' : 'Ezután a panel csinálja; a Salesmate megfelelő automatizmusát kapcsold ki, különben duplán történik meg.'))) { sel.value = f.mode; return; }
				try { x = await post('cp_cut_set', { feat: sel.dataset.cut, mode: sel.value }); toast('Mentve.'); draw(); } catch (e) { toast(e.message, true); sel.value = f.mode; }
			}));
			box.querySelector('[data-rrsave]').addEventListener('click', async () => { const ids = Array.from(box.querySelectorAll('[data-rr]:checked')).map(c => c.dataset.rr).join(','); try { x = await post('cp_cut_set', { rr: ids }); toast('Mentve.'); draw(); } catch (e) { toast(e.message, true); } });
			box.querySelector('[data-recheck]').addEventListener('click', async () => { try { x = await post('cp_cut_get', { check: 1 }); draw(); toast('Egyeztetve.'); } catch (e) { toast(e.message, true); } });
		};
		draw();
	}
	/* ------------------------------------------------------------ v1.79: a WordPress-adminból áthozott beállítások (közös mezőleírásból) */
	async function secX(box, key, pre, out) {
		let x = pre;
		if (!x) { box.innerHTML = '<div class="cpx-empty">Betöltés…</div>'; try { x = await post('cp_sx_get', { sec: key }); } catch (e) { box.innerHTML = '<div class="cpx-empty err">' + esc(e.message) + '</div>'; return; } }
		if (S.sec !== 'x:' + key) return;
		const fld = f => {
			const id = 'sx_' + f.k, lab = '<label class="cs-lbl" for="' + id + '">' + esc(f.l) + (f.t === 'secret' ? ' ' + (f.has ? '<span class="cs-st ok">beállítva</span>' : '<span class="cs-st bad">nincs</span>') : '') + '</label>', h = f.h ? '<p class="cs-note">' + f.h + '</p>' : '';
			if (f.t === 'info') return '<div class="sx-f"><span class="cs-lbl">' + esc(f.l) + '</span><div class="sx-info">' + esc(f.v) + '</div>' + h + '</div>';
			if (f.t === 'sw') return '<div class="sx-f">' + sw(f.k, f.v === '1' || f.v === 1, esc(f.l)) + h + '</div>';
			if (f.t === 'secret') return '<div class="sx-f">' + lab + secret(f.k, f.has, f.ph || '') + h + '</div>';
			if (f.t === 'sel') return '<div class="sx-f">' + lab + '<select id="' + id + '" data-k="' + f.k + '">' + (f.o || []).map(o => '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(f.v) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>' + h + '</div>';
			if (f.t === 'area') return '<div class="sx-f">' + lab + '<textarea id="' + id + '" data-k="' + f.k + '" rows="' + (f.rows || 4) + '" placeholder="' + esc(f.ph || '') + '">' + esc(f.v) + '</textarea>' + h + '</div>';
			if (f.t === 'num') return '<div class="sx-f">' + lab + '<input id="' + id + '" type="number" data-k="' + f.k + '" value="' + esc(f.v) + '"' + (f.min != null ? ' min="' + f.min + '"' : '') + (f.max != null ? ' max="' + f.max + '"' : '') + ' step="' + (f.step || 'any') + '">' + h + '</div>';
			return '<div class="sx-f">' + lab + '<input id="' + id + '" type="text" data-k="' + f.k + '" value="' + esc(f.v) + '" placeholder="' + esc(f.ph || '') + '">' + h + '</div>';
		};
		/* mezők csoportokban (g); csoport nélkül egy kártya */
		const groups = []; x.fields.forEach(f => { const g = f.g || ''; let G = groups.find(z => z.g === g); if (!G) { G = { g: g, f: [] }; groups.push(G); } G.f.push(f); });
		box.innerHTML = '<style>.sx-f{margin:0 0 12px}.sx-f input[type=text],.sx-f input[type=number],.sx-f input[type=password],.sx-f select,.sx-f textarea{width:100%;box-sizing:border-box;max-width:560px}.sx-f textarea{max-width:none;font:13px/1.45 ui-monospace,Menlo,monospace}.sx-info{font-size:13.5px;white-space:pre-wrap}.sx-stat{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;font-size:13.5px;margin:0}.sx-stat dt{color:#656973}.sx-stat dd{margin:0}.sx-stat .ok{color:#216E4E}.sx-stat .bad{color:#B42318}.sx-acts{display:flex;flex-wrap:wrap;gap:8px}.sx-wp{font-size:12.5px;color:#656973;margin-top:14px}.sx-f .cs-lbl{flex-direction:row;align-items:center;flex-wrap:wrap}.sx-f .cs-lbl .cs-st{align-self:center;min-width:0;margin:0 0 0 4px;padding:1px 8px}.sx-out{white-space:pre-wrap;font:12.5px/1.45 ui-monospace,Menlo,monospace;background:#F6F4F0;border-radius:8px;padding:10px;margin:0;max-height:420px;overflow:auto}</style>' +
			'<h2>' + esc(x.n) + '</h2>' + (x.d ? '<p class="cs-note">' + x.d + '</p>' : '') +
			(x.info.length ? '<div class="cs-card"><h3>Állapot</h3><dl class="sx-stat">' + x.info.map(i => '<dt>' + esc(i[0]) + '</dt><dd class="' + esc(i[2] || '') + '">' + esc(i[1]) + '</dd>').join('') + '</dl></div>' : '') +
			groups.map(G => '<div class="cs-card">' + (G.g ? '<h3>' + esc(G.g) + '</h3>' : '') + G.f.map(fld).join('') + '</div>').join('') +
			(x.save ? '<div class="cs-bar"><button type="button" class="cpx-btn" data-sxsave>Mentés</button></div>' : '') +
			(x.acts.length ? '<div class="cs-card"><h3>Műveletek</h3><div class="sx-acts">' + x.acts.map(a => '<button type="button" class="cpx-btn ghost' + (a.bad ? ' bad' : '') + '" data-sxact="' + esc(a.k) + '">' + esc(a.l) + '</button>').join('') + '</div></div>' : '') +
			(out ? '<div class="cs-card"><h3>Eredmény</h3><pre class="sx-out">' + esc(out) + '</pre></div>' : '') +
			(x.wp ? '<p class="sx-wp">Tartalék: ugyanez a WordPress-adminban is elérhető (<a href="' + esc(x.wp) + '" target="_blank" rel="noopener">megnyitás ↗</a>).</p>' : '');
		const sb = box.querySelector('[data-sxsave]');
		if (sb) sb.addEventListener('click', async () => {
			const v = {}; x.fields.forEach(f => { if (f.t === 'info') return; v[f.k] = val(box, f.k); if (f.t === 'secret') v[f.k + '_clear'] = val(box, f.k + '_clear'); });
			if (x.fields.some(f => f.t === 'secret' && v[f.k + '_clear']) && !window.confirm('Biztosan törlöd a kijelölt titkos kulcsot? A kapcsolódó funkció leáll.')) return;
			sb.disabled = true; sb.textContent = 'Mentés…';
			try { const r = await post('cp_sx_set', { sec: key, vals: JSON.stringify(v) }); toast(r.msg); secX(box, key, r.data); } catch (e) { sb.disabled = false; sb.textContent = 'Mentés'; toast(e.message, true); }
		});
		box.querySelectorAll('[data-sxact]').forEach(b => b.addEventListener('click', async () => {
			const a = x.acts.find(z => z.k === b.dataset.sxact);
			if (a.c && !window.confirm(a.c)) return;
			b.disabled = true;
			try { const r = await post('cp_sx_act', { sec: key, act: a.k }); toast(r.msg); secX(box, key, r.data, r.out); } catch (e) { b.disabled = false; toast(e.message, true); }
		}));
	}
	function secWp(box, d) {
		box.innerHTML = '<h2>A WordPressben maradt beállítások</h2><p class="cs-note">Ezek ritkán változnak, vagy titkos kulcsot / tömeges műveletet tartalmaznak, ezért egyelőre a WordPress-adminban vannak (WordPress-belépés kell).</p><ul class="cs-wp">' + d.wp.map(w => '<li><a href="' + esc(w.u) + '" target="_blank" rel="noopener">' + esc(w.n) + ' ↗</a></li>').join('') + '</ul>';
	}
	function status(s) { s.textContent = S.err || ''; s.className = 'cpx-status' + (S.err ? ' err' : ''); }
	async function refresh() { if (S.main && S.main.isConnected) await view(S.main); }
	window.CPSettings = { view, status, refresh };

	const css = document.createElement('style');
	css.textContent = '.cs{display:grid;grid-template-columns:190px minmax(0,1fr);gap:18px;max-width:1200px;align-items:start}.cs-body{min-width:0}.cs-nav{display:flex;flex-direction:column;align-items:stretch;gap:2px;position:sticky;top:12px}.cs-nav button{display:block;width:100%;border:0;background:none;text-align:left;padding:8px 12px;border-radius:9px;font:600 13.5px Inter,sans-serif;color:#141C33;cursor:pointer}.cs-nav button:hover{background:#EFECE7}.cs-nav button.on{background:#fff;box-shadow:0 1px 2px rgba(20,28,51,.12);color:#C2621A}' +
		'.cs-navh{margin:14px 12px 4px;font:700 11px Inter,sans-serif;text-transform:uppercase;letter-spacing:.05em;color:#656973}.cs-body h2{margin:0 0 6px;font:800 20px "Plus Jakarta Sans",sans-serif}.cs-body h3{margin:0 0 8px;font:800 15px "Plus Jakarta Sans",sans-serif}' +
		'.cs-cut{width:100%;border-collapse:collapse;font-size:13px}.cs-cut th{text-align:left;font:700 11.5px Inter,sans-serif;color:#656973;text-transform:uppercase;letter-spacing:.04em;padding:6px 8px;border-bottom:1px solid #EEEAE4}.cs-cut td{padding:9px 8px;border-bottom:1px solid #F2EFEA;vertical-align:top}.cs-cut td small{display:block;color:#656973;font-size:12px;margin-top:2px}.cs-ok{color:#2F7D4F;font-weight:600}.cs-bad{color:#C0392B;font-weight:600}.cs-rr{display:flex;flex-wrap:wrap}.cs-code{width:100%;font:12px ui-monospace,monospace}' +
		'.cs-cutl{list-style:none;margin:0;padding:0}.cs-cutl li{display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-bottom:1px solid #F2EFEA}.cs-cutl b{font-size:13.5px}.cs-cutl small{display:block;color:#656973;font-size:12px}.cs-cutl pre{white-space:pre-wrap;font:12px Inter,sans-serif;color:#7A3B2E;background:#FFF4F1;border-radius:6px;padding:4px 8px;margin:4px 0 0}.cs-st{flex:none;font:700 11.5px Inter,sans-serif;border-radius:6px;padding:2px 8px;background:#F1EDE7;color:#656973;min-width:64px;text-align:center}.cs-st.ok{background:#EEF6F0;color:#2F7D4F}.cs-st.bad{background:#FDECEA;color:#C0392B}' +
		'@media (max-width:760px){.cs-cut thead{display:none}.cs-cut,.cs-cut tbody,.cs-cut tr,.cs-cut td{display:block;width:100%}.cs-cut tr{border-bottom:1px solid #EEEAE4;padding:6px 0}.cs-cut td{border:0;padding:3px 0}}' +
		'.mn{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}.mn li{list-style:none}.mn-i,.mn-gh{display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid #E6E3DE;border-radius:10px;background:#fff}.mn-g{border:1px solid #E6E3DE;border-radius:12px;background:#F7F5F2;padding:6px}.mn-gh{border:0;background:transparent;padding:2px 2px 6px}.mn-sub{list-style:none;margin:0 0 0 22px;padding:0;display:flex;flex-direction:column;gap:4px;min-height:34px}.mn-empty{padding:8px 10px;border:1.5px dashed #D8D0C5;border-radius:10px;color:#8A8478;font-size:13px}.mn-h{cursor:grab;color:#8A8478;font-size:16px;user-select:none}.mn-f{color:#8A8478}.mn-in{flex:1;min-width:0;border:1px solid transparent;border-radius:8px;padding:5px 8px;font:inherit;background:transparent}.mn-in:hover,.mn-in:focus{border-color:#D8D0C5;background:#fff;outline:none}.mn-gl{font-weight:700}.mn-i small{color:#8A8478;font-size:12px;white-space:nowrap}.mn-b{width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:#5B6275;cursor:pointer;font-size:14px}.mn-b:hover{background:#EFEBE5}.mn-drag{opacity:.4}.mn-before{box-shadow:0 -3px 0 #E8894A}.mn-after{box-shadow:0 3px 0 #E8894A}.mn-into{outline:2px solid #E8894A;outline-offset:2px}' +
		'.cs-card{background:#fff;border:1px solid #E6E3DE;border-radius:12px;padding:14px 16px;margin:12px 0}.cs-note{font-size:13px;color:#4A4F5A;margin:0 0 10px;max-width:820px}.cs-muted{color:#656973;font-size:12.5px}.cs-warn{background:#FFF7E0;color:#7F5F01;border-radius:8px;padding:6px 10px;font-size:13px}' +
		'.cs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px 14px;margin:6px 0 10px}.cs-grid label,.cs-lbl{display:flex;flex-direction:column;gap:3px;font:600 12px Inter,sans-serif;color:#656973;margin-top:6px;min-width:0}.cs-grid label input,.cs-grid label select{width:100%}' +
		'.cs input[type=text],.cs input[type=email],.cs input[type=number],.cs input[type=password],.cs select,.cs textarea{border:1px solid #E6E3DE;border-radius:8px;padding:7px 9px;font:13.5px Inter,sans-serif;background:#fff;color:#141C33;box-sizing:border-box;max-width:100%}.cs textarea{width:100%;resize:vertical}.cs input[type=password]{width:min(560px,100%)}.cs input:disabled{background:#F6F4F0;color:#656973}' +
		'.cs-chk{display:inline-flex;align-items:center;gap:6px;font-size:13px;margin:6px 12px 0 0}.cs-sw{display:flex;align-items:center;gap:10px;font:600 13.5px Inter,sans-serif;margin:6px 0;cursor:pointer}.cs-sw input{display:none}.cs-sw span{width:36px;height:20px;border-radius:999px;background:#D7D3CC;position:relative;transition:.15s;flex:none}.cs-sw span::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:.15s}.cs-sw input:checked+span{background:#2E9E62}.cs-sw input:checked+span::after{left:18px}' +
		'.cs-rot th,.cs-rot td{vertical-align:top;text-align:left;padding:8px 10px;font-size:13px}.cs-rot tbody th{font-weight:600;white-space:nowrap}.cs-rn{display:inline-flex;align-items:center;gap:6px;margin:2px 0}.cs-rn input{width:70px}' +
		'.cs-bar{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.cs-tw{overflow:auto;background:#fff;border:1px solid #E6E3DE;border-radius:12px}.cs-t{width:100%;border-collapse:collapse;font-size:13px}.cs-t th{text-align:left;font-size:11.5px;text-transform:uppercase;letter-spacing:.04em;color:#656973;padding:8px 10px;background:#FAF8F5;border-bottom:1px solid #E6E3DE;white-space:nowrap}.cs-t td{padding:6px 10px;border-bottom:1px solid #F0ECE6;vertical-align:middle}' +
		'.cs-t td input[type=text]{width:125px}.cs-t td select{max-width:125px}.cs-act{white-space:normal}.cs-act .cpx-btn{padding:4px 9px;font-size:12px;margin:2px 4px 2px 0}.cs-ut td small{display:block;color:#656973;font-size:11.5px;margin-top:3px}.cs-ut td:last-child{min-width:170px}.cs-ut td,.cs-ut th{padding:6px 8px}.cs-st{display:inline-block;border-radius:999px;padding:1px 8px;font:600 11.5px Inter,sans-serif;background:#EEF0F4}.cs-st.ok{background:#DFF3E8;color:#216E4E}.cs-st.bad{background:#FDECEA;color:#AE2E24}' +
		'.cs-nth{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.cs-nth h3{margin:0}.cs-ntu{display:inline-flex;align-items:center;gap:8px;font:600 13px Inter,sans-serif;color:#4A4F5A}.cs-ntu select{min-width:190px}' +
		'.cs-nt td:not(:first-child),.cs-nt th:not(:first-child){text-align:center;width:84px}.cs-nt td:first-child{padding-top:9px;padding-bottom:9px}.cs-nt td b{font-size:13.5px}.cs-nt td small{display:block;color:#4A4F5A;font-size:12px;margin-top:2px;max-width:62ch}.cs-nt small.cs-ntw{color:#656973;font-size:11.5px}' +
		'.cs-nt input[type=checkbox]{width:18px;height:18px;accent-color:#2E9E62;cursor:pointer}.cs-nt input:disabled{cursor:not-allowed}.cs-nt tr.na td{opacity:.55}.cs-ntg th{background:#FAF8F5;color:#141C33;font:700 12px Inter,sans-serif;text-transform:none;letter-spacing:0;padding:10px 10px 6px}' +
		'.cs-ntx{display:inline-block;margin-top:4px;font:700 11.5px Inter,sans-serif;font-style:normal;color:#AE2E24;background:#FDECEA;border-radius:999px;padding:1px 8px}' +
		'.cs-chl{list-style:none;margin:0;padding:0}.cs-chl li{padding:10px 0;border-bottom:1px solid #F0ECE6}.cs-chl li:last-child{border-bottom:0}.cs-chh{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.cs-chh .cs-sw{margin:0;flex:1 1 220px}.cs-chh .cpx-btn{padding:4px 10px;font-size:12px}.cs-chl small{display:block;color:#4A4F5A;font-size:12px;margin:4px 0 0 46px;max-width:70ch}' +
		'.cs-chl details{margin:6px 0 0 46px}.cs-chl summary{cursor:pointer;font:600 12px Inter,sans-serif;color:#2F6FDB}.cs-chl details input{margin-top:6px}' +
		'@media (max-width:600px){.cs-nt thead{display:none}.cs-nt,.cs-nt tbody,.cs-nt tr{display:block;width:100%}.cs-nt tr[data-row]{display:grid;grid-template-columns:repeat(3,1fr);border-bottom:1px solid #F0ECE6;padding:8px 10px}.cs-nt tr[data-row] td{border:0;padding:0}.cs-nt tr[data-row] td:first-child{grid-column:1/-1;padding-bottom:6px}.cs-nt td:not(:first-child){width:auto;display:flex;align-items:center;justify-content:center;gap:6px;font:600 12px Inter,sans-serif;color:#4A4F5A}.cs-nt td[data-l]::before{content:attr(data-l)}.cs-ntg th{display:block}.cs-chl small,.cs-chl details{margin-left:0}}' +
		'.cs-vg th{background:#F6F4F0;text-align:left!important;font-size:12px;padding-top:10px}.cs-vg small{display:block;text-transform:none;letter-spacing:0;font-weight:400;color:#656973;margin-top:2px}.cs-vall{margin-left:8px;border:1px solid #E6E3DE;background:#fff;border-radius:6px;font-size:11px;padding:1px 6px;cursor:pointer;color:#656973}.cs-vall:hover{color:#141C33}' +
		'.cs-vis td:not(:first-child),.cs-vis th:not(:first-child){text-align:center}.cs-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:6px 0}.cs-row>span{min-width:160px;font-weight:600;font-size:13px}.cs-users{display:flex;flex-wrap:wrap;margin-bottom:6px}' +
		'.cs-ed{border:1px solid #E6E3DE;border-radius:10px;overflow:hidden;background:#fff}.cs-tb{display:flex;flex-wrap:wrap;align-items:center;gap:2px;padding:5px;background:#FAF8F5;border-bottom:1px solid #E6E3DE}.cs-tb span{flex:1}.cs-tb i{width:1px;height:20px;background:#E1DDD6;margin:0 4px}.cs-tb button svg{display:block}.cs-up{font:600 12px Inter,sans-serif}.cs-tb button{border:0;background:none;border-radius:6px;padding:4px 8px;cursor:pointer;font:13px Inter,sans-serif;min-width:28px;color:#141C33}.cs-tb button:hover,.cs-tb button.on{background:#EFECE7}' +
		'.cs .cs-tb select{padding:3px 6px;font-size:12.5px;max-width:140px}.cs-col{position:relative;display:inline-flex;align-items:center;justify-content:center;width:30px;height:28px;border-radius:6px;cursor:pointer}.cs-col:hover{background:#EFECE7}.cs-col span{font:700 14px Inter,sans-serif;text-decoration:underline;text-decoration-thickness:3px}.cs-col input{position:absolute;inset:0;opacity:0;cursor:pointer}' +
		'.cs-area{min-height:110px;padding:10px 12px;font:14px/1.5 Arial,sans-serif;outline:0;color:#000}.cs-area a{color:inherit}.cs-area img{max-width:none}.cs-area *{box-sizing:content-box}.cs-code{width:100%;min-height:140px;border:0;font:12px/1.45 ui-monospace,Menlo,monospace;padding:10px}.cs-prev{margin-top:10px;border-top:1px dashed #E6E3DE;padding-top:8px}.cs-prev iframe{display:block;width:100%;border:0;min-height:80px;margin-top:4px;background:#fff}' +
		'.cs-link{background:#EEF3FD;border-radius:10px;padding:10px 12px;margin-bottom:10px}.cs-link p{margin:0 0 6px;font-size:13px}.cs-link input{width:100%;margin-bottom:6px}.cs-wp li{margin:6px 0}.cs-wp a{color:#2F5BD8;font-weight:600;text-decoration:none}' +
		'@media (max-width:1250px){.cs-ut thead{display:none}.cs-ut,.cs-ut tbody{display:block}.cs-ut tr{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 10px;padding:10px 12px;border-bottom:1px solid #F0ECE6}.cs-ut td{border:0;padding:0!important;min-width:0!important}.cs-ut td:last-child{grid-column:1/-1}.cs-ut td input[type=text],.cs-ut td select{width:100%;max-width:none}}' +
		'@media (max-width:600px){.cs-ut tr{grid-template-columns:1fr}}' +
		'@media (max-width:820px){.cs{grid-template-columns:1fr}.cs-nav{flex-direction:row;flex-wrap:wrap;position:static}.cs-navh{width:100%;margin:6px 4px 0}}';
	document.head.appendChild(css);
})();
