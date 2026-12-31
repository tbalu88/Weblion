/* Crazy Booth – háttéreltávolítás zöld vászon nélkül (12-31, „AI háttér” mód).
 * Google MediaPipe képszegmentáló (Apache 2.0) a gépen fut: a vendégeket felismeri, a hátteret a feltöltött képre cseréli.
 * Az első használatkor a motort (jsDelivr) és a modellt (Google) letölti, és a gépen elmenti (IndexedDB) – utána internet nélkül is megy. */
(function () {
  'use strict';
  const V = '1.5.0', CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + V + '/',
    MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';
  const FILES = { bundle: CDN + 'vision_bundle.mjs', loader: CDN + 'wasm/vision_wasm_internal.js', wasm: CDN + 'wasm/vision_wasm_internal.wasm', model: MODEL };
  let db = null, seg = null, busy = null, err = '';
  const idb = () => db || (db = new Promise((res, rej) => { const q = indexedDB.open('cbseg', 1); q.onupgradeneeded = () => q.result.createObjectStore('f'); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }));
  const get = async k => { const d = await idb(); return new Promise(res => { const q = d.transaction('f').objectStore('f').get(V + ':' + k); q.onsuccess = () => res(q.result); q.onerror = () => res(undefined); }); };
  const put = async (k, v) => { const d = await idb(); return new Promise((res, rej) => { const t = d.transaction('f', 'readwrite'); t.objectStore('f').put(v, V + ':' + k); t.oncomplete = res; t.onerror = () => rej(t.error); }); };
  async function file(k, type, onp) {
    let b = await get(k);
    if (!b) { onp && onp('Letöltés: ' + k + '…'); const r = await fetch(FILES[k]); if (!r.ok) throw new Error('A háttéreltávolító letöltése nem sikerült (' + r.status + ')'); b = new Blob([await r.arrayBuffer()], { type }); await put(k, b); }
    return b;
  }
  /* betöltés (egyszer); onp: állapotszöveg */
  function load(onp) {
    if (seg) return Promise.resolve(seg);
    if (busy) return busy;
    busy = (async () => {
      const [jb, lb, wb, mb] = [await file('bundle', 'text/javascript', onp), await file('loader', 'text/javascript', onp), await file('wasm', 'application/wasm', onp), await file('model', 'application/octet-stream', onp)];
      const m = await import(URL.createObjectURL(jb));
      const fs = { wasmLoaderPath: URL.createObjectURL(lb), wasmBinaryPath: URL.createObjectURL(wb) }, buf = new Uint8Array(await mb.arrayBuffer());
      const mk = delegate => m.ImageSegmenter.createFromOptions(fs, { baseOptions: { modelAssetBuffer: buf, delegate }, runningMode: 'IMAGE', outputConfidenceMasks: true, outputCategoryMask: false });
      try { seg = await mk('GPU'); } catch (e) { seg = await mk('CPU'); }
      err = ''; return seg;
    })().catch(e => { busy = null; err = e.message || String(e); throw e; });
    return busy;
  }
  /* maszk: 0..1 „ember” valószínűség (1 − a háttér osztály) a kép méretében egy alfa-vásznon */
  function mask(src) {
    if (!seg) return null;
    const r = seg.segment(src), cm = r.confidenceMasks && r.confidenceMasks[0]; if (!cm) { r.close && r.close(); return null; }
    const w = cm.width, h = cm.height, f = cm.getAsFloat32Array(), c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'), id = g.createImageData(w, h), d = id.data;
    for (let i = 0; i < f.length; i++) { let a = 1 - f[i]; a = a < 0.35 ? 0 : a > 0.65 ? 1 : (a - 0.35) / 0.3; d[i * 4 + 3] = Math.round(a * 255); }
    g.putImageData(id, 0, 0); r.close && r.close(); return c;
  }
  /* csere: a háttér „cover” illesztéssel, rá az emberek a lágyított maszkkal */
  function compose(src, bg, maxDim) {
    const sw = src.naturalWidth || src.videoWidth || src.width, sh = src.naturalHeight || src.videoHeight || src.height; if (!sw || !sh) return null;
    const mk = mask(src); if (!mk) return null;
    const k = Math.min(1, (maxDim || 3000) / Math.max(sw, sh)), W = Math.round(sw * k), H = Math.round(sh * k);
    const out = document.createElement('canvas'); out.width = W; out.height = H; const g = out.getContext('2d');
    const bw = bg.naturalWidth || bg.width, bh = bg.naturalHeight || bg.height, bk = Math.max(W / bw, H / bh); g.drawImage(bg, (W - bw * bk) / 2, (H - bh * bk) / 2, bw * bk, bh * bk);
    const p = document.createElement('canvas'); p.width = W; p.height = H; const pg = p.getContext('2d');
    pg.drawImage(src, 0, 0, W, H); pg.globalCompositeOperation = 'destination-in'; pg.imageSmoothingQuality = 'high'; pg.filter = 'blur(' + Math.max(1, Math.round(W / 900)) + 'px)'; pg.drawImage(mk, 0, 0, W, H);
    g.drawImage(p, 0, 0); return out;
  }
  window.BoothSeg = { load, compose, mask, ready: () => !!seg, error: () => err };
})();
