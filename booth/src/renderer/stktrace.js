/* Crazy Booth – AI matricaív: a matricák körvonalának megkeresése (vágóvonal), a nyomtató-független része.
 * Az AI fehér háttéren, fehér szegéllyel és vékony sötét körvonallal rajzolja a matricákat. Lépések (kicsinyített képen):
 *  1. előtér: ami nem (közel) fehér  2. bővítés a vágási ráhagyással (pl. 1 mm)  3. a zárt belső részek (a fehér szegély) kitöltése
 *  4. összefüggő foltok (a túl kicsik elhagyva)  5. foltonként a külső körvonal (Moore-féle körbejárás)  6. egyszerűsítés (Ramer–Douglas–Peucker)
 * Kimenet: körvonalak a kép méretéhez viszonyítva (0..1), így bármekkora ívre méretezhetők. Az elv a PixCut CLI (MIT) image_to_cut.py-jából jön. */
(function () {
  'use strict';
  function rdp(P, eps) {
    if (P.length < 3) return P;
    const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
    const st = [[0, P.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let md = 0, mi = -1; const [ax, ay] = P[a], [bx, by] = P[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * P[i][0] - dx * P[i][1] + bx * ay - by * ax) / L; if (d > md) { md = d; mi = i; } }
      if (md > eps && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    return P.filter((p, i) => keep[i]);
  }
  /* opts: { maxDim: 800, offsetFrac: a ráhagyás a kép magasságához képest, minAreaFrac, white: 0..255 küszöb } */
  function trace(img, opts) {
    opts = opts || {};
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, k = Math.min(1, (opts.maxDim || 800) / Math.max(iw, ih));
    const W = Math.max(8, Math.round(iw * k)), H = Math.max(8, Math.round(ih * k));
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0, W, H);
    const px = g.getImageData(0, 0, W, H).data, N = W * H, thr = opts.white || 28;
    /* 12-17: a háttérszín a kép széléből (medián) – fehér és egyszínű (pl. szürke) háttérrel is működik */
    const ch = [[], [], []]; const smp = i => { for (let c = 0; c < 3; c++) ch[c].push(px[i * 4 + c]); };
    for (let x = 0; x < W; x += 2) { smp(x); smp((H - 1) * W + x); } for (let y = 0; y < H; y += 2) { smp(y * W); smp(y * W + W - 1); }
    const bgc = ch.map(a => a.sort((p, q) => p - q)[a.length >> 1]);
    let m = new Uint8Array(N);
    for (let i = 0; i < N; i++) { if (Math.max(Math.abs(px[i * 4] - bgc[0]), Math.abs(px[i * 4 + 1] - bgc[1]), Math.abs(px[i * 4 + 2] - bgc[2])) > thr) m[i] = 1; }
    const R = Math.max(1, Math.round((opts.offsetFrac || 0.004) * H));
    const q = new Int32Array(N);
    /* lyukak kitöltése (a fehér szegély a sötét körvonalon belül): a háttér az, ami a kép széléről elérhető */
    const fill = (mm, w, h) => { const n2 = w * h, bg = new Uint8Array(n2); let qh = 0, qt = 0; const seed = i => { if (!mm[i] && !bg[i]) { bg[i] = 1; q[qt++] = i; } };
      for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); } for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
      while (qh < qt) { const i = q[qh++], x = i % w; if (x > 0) seed(i - 1); if (x < w - 1) seed(i + 1); if (i >= w) seed(i - w); if (i < n2 - w) seed(i + w); }
      for (let i = 0; i < n2; i++) mm[i] = bg[i] ? 0 : 1; };
    /* 12-23: zárás (bővítés + visszaszűkítés) a lyukkitöltés előtt – a halvány, szaggatott körvonalú részek (pl. konfettifelhő)
       egy matricába kerülnek; a sugár kisebb a matricák közti kért távolság felénél, így a szomszédok nem olvadnak össze */
    const rc = opts.close != null ? opts.close : Math.max(1, Math.round(0.0015 * Math.max(W, H)));
    const box = (src, r, mx) => { const t = new Uint8Array(N), o = new Uint8Array(N);
      for (let y = 0; y < H; y++) { const b = y * W; for (let x = 0; x < W; x++) { let v = mx ? 0 : 1; for (let k = -r; k <= r; k++) { const xx = x + k; const s1 = xx < 0 || xx >= W ? (mx ? 0 : 1) : src[b + xx]; if (mx ? s1 : !s1) { v = mx ? 1 : 0; break; } } t[b + x] = v; } }
      for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) { let v = mx ? 0 : 1; for (let k = -r; k <= r; k++) { const yy = y + k; const s1 = yy < 0 || yy >= H ? (mx ? 0 : 1) : t[yy * W + x]; if (mx ? s1 : !s1) { v = mx ? 1 : 0; break; } } o[y * W + x] = v; }
      return o; };
    if (rc > 0) { const d0 = box(m, rc, true); fill(d0, W, H); const e0 = box(d0, rc, false); for (let i = 0; i < N; i++) m[i] = m[i] || e0[i]; }
    fill(m, W, H);
    /* összefüggő foltok (a bővítés ELŐTT – így a közeli matricák nem olvadnak össze) */
    const lab = new Int32Array(N), comps = []; let n = 0;
    for (let s0 = 0; s0 < N; s0++) {
      if (!m[s0] || lab[s0]) continue; n++; let h2 = 0, t2 = 0, area = 0, x0 = W, y0 = H, x1 = 0, y1 = 0; lab[s0] = n; q[t2++] = s0;
      while (h2 < t2) { const i = q[h2++], x = i % W, y = (i / W) | 0; area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && m[j] && !lab[j]) { lab[j] = n; q[t2++] = j; } }
      comps.push({ id: n, area, x0, y0, x1, y1 });
    }
    const minA = (opts.minAreaFrac || 0.002) * N;
    /* 12-24: a ráhagyás nem lépheti át a szomszéd matricák felé eső felezővonalat (legalább ~0,5 mm hézaggal) – így két közeli
       matrica vágóvonala soha nem ér össze; ahol van hely, marad a teljes ráhagyás */
    const big = new Uint8Array(n + 1); comps.forEach(cp => { if (cp.area >= minA) big[cp.id] = 1; });
    const own = new Int32Array(N); let qh = 0, qt = 0;
    for (let i = 0; i < N; i++) if (lab[i] && big[lab[i]]) { own[i] = lab[i]; q[qt++] = i; }
    while (qh < qt) { const i = q[qh++], x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && !own[j]) { own[j] = own[i]; q[qt++] = j; } }
    const G = Math.max(1, Math.round(R / 2)), dB = new Int32Array(N).fill(-1); qh = 0; qt = 0;
    for (let i = 0; i < N; i++) { const x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && own[j] !== own[i]) { dB[i] = 0; q[qt++] = i; break; } }
    while (qh < qt) { const i = q[qh++], x = i % W; for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && dB[j] < 0) { dB[j] = dB[i] + 1; q[qt++] = j; } }
    const okAt = (id, gx, gy) => { if (gx < 0 || gy < 0 || gx >= W || gy >= H) return true; const gi = gy * W + gx; return lab[gi] === id || (own[gi] === id && (dB[gi] < 0 || dB[gi] >= G)); };
    const off = []; for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= R * R) off.push([x, y]);
    const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]; /* óramutató szerint (y lefelé) */
    const polys = [];
    for (const cp of comps) {
      if (cp.area < minA) continue;
      /* a folt saját rácsán bővítünk (ráhagyás), így a szomszéd matrica nem számít */
      const M = R + 2, ox = cp.x0 - M, oy = cp.y0 - M, w = cp.x1 - cp.x0 + 1 + 2 * M, h = cp.y1 - cp.y0 + 1 + 2 * M, L = new Uint8Array(w * h);
      for (let y = cp.y0; y <= cp.y1; y++) for (let x = cp.x0; x <= cp.x1; x++) if (lab[y * W + x] === cp.id) {
        const edge = !(x > 0 && x < W - 1 && y > 0 && y < H - 1 && lab[y * W + x - 1] === cp.id && lab[y * W + x + 1] === cp.id && lab[y * W + x - W] === cp.id && lab[y * W + x + W] === cp.id);
        if (!edge) { L[(y - oy) * w + (x - ox)] = 1; continue; }
        for (const [dx, dy] of off) if (okAt(cp.id, x + dx, y + dy)) L[(y + dy - oy) * w + (x + dx - ox)] = 1;
      }
      fill(L, w, h);
      /* Moore-féle körbejárás a legfelső-legbalabb pontból */
      let s0 = -1; for (let i = 0; i < w * h; i++) if (L[i]) { s0 = i; break; } if (s0 < 0) continue;
      const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && L[y * w + x] === 1;
      const sx = s0 % w, sy = (s0 / w) | 0, P = [[sx, sy]]; let px0 = sx, py0 = sy, bx = sx - 1, by = sy, guard = 0;
      for (;;) {
        let i0 = D.findIndex(d => px0 + d[0] === bx && py0 + d[1] === by); if (i0 < 0) i0 = 4;
        let moved = false;
        for (let t = 1; t <= 8; t++) { const d = D[(i0 + t) % 8], nx = px0 + d[0], ny = py0 + d[1];
          if (at(nx, ny)) { const pd = D[(i0 + t - 1) % 8]; bx = px0 + pd[0]; by = py0 + pd[1]; px0 = nx; py0 = ny; moved = true; break; } }
        if (!moved || (px0 === sx && py0 === sy) || ++guard > 4 * w * h) break;
        P.push([px0, py0]);
      }
      if (P.length < 8) continue;
      /* zárt alakzat: a kezdőponttól legtávolabbi pontnál két félre bontva egyszerűsítünk (azonos végpontokkal az RDP mindent eldobna) */
      let fi = 0, fd = -1; P.forEach((p, i) => { const d = (p[0] - P[0][0]) ** 2 + (p[1] - P[0][1]) ** 2; if (d > fd) { fd = d; fi = i; } });
      const eps = Math.max(0.8, H / 900), S = rdp(P.slice(0, fi + 1), eps).concat(rdp(P.slice(fi).concat([P[0]]), eps).slice(1));
      polys.push(S.map(([a, b2]) => [(a + ox + 0.5) / W, (b2 + oy + 0.5) / H]));
    }
    return { polys, w: W, h: H };
  }
  window.BoothStk = { trace };
})();
