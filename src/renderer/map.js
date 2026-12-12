// Moteur de carte : 45 000 × 18 000 px, découpée en blocs de 512 px, peinture pleine résolution
const MapView = (() => {
  const CH = 512, TS = 128, OVF = 16;              // bloc, miniature, facteur de la vue d'ensemble
  const COLS = Math.ceil(WORLD_W / CH), ROWS = Math.ceil(WORLD_H / CH);
  const ORDER = ['terrain', 'political', 'build'];
  const layers = {};
  for (const n of ORDER) {
    const ov = document.createElement('canvas'); ov.width = Math.ceil(WORLD_W / OVF); ov.height = Math.ceil(WORLD_H / OVF);
    layers[n] = { chunks: new Map(), ov, ovCtx: ov.getContext('2d') };
  }

  let cv, ctx, mm, mmCtx, W = 0, H = 0, dpr = 1;
  const view = { x: 0, y: 0, s: 0.03 };
  let minS = 0.01;
  const show = { terrain: true, political: true, build: true, timezones: false, markers: true, grid: true };
  let tool = 'pan', activeLayer = 'political', brush = 40, opacity = 1, soft = false, color = '#c0392b';
  let perms = { view: true, paint: false, layers: [], lockColor: null };
  let undoStack = [], redoStack = [], stroke = null, linePrev = null;
  const dirtySave = new Set(), thumbQueue = new Set();
  let needs = true, mouse = { sx: -1, sy: -1, wx: 0, wy: 0, in: false }, panning = null, spaceDown = false, frame = 0;
  let base = null, baseThumb = null; const baseCache = new Map();
  const cb = { info: () => {}, marker: () => {}, text: () => {}, pick: () => {}, hover: () => {}, markers: () => [], time: () => EPOCH_1880, countryColor: () => '#fff', changed: () => {}, upload: async () => {}, synced: () => {} };

  // ---------- blocs (avec mise en veille mémoire : seuls ~300 blocs restent décompressés) ----------
  const MAX_LIVE = 300, UNDO_BUDGET = 320 * 1024 * 1024, CHB = CH * CH * 4;
  let live = 0, useClock = 0, opQ = Promise.resolve(), undoBytes = 0;
  const queue = (fn) => (opQ = opQ.then(fn).catch(e => console.error(e)));
  function makeCanvas(c) {
    c.canvas = document.createElement('canvas'); c.canvas.width = c.canvas.height = CH;
    c.ctx = c.canvas.getContext('2d', { willReadFrequently: true }); live++;
  }
  function chunk(layer, cx, cy, create) {
    if (cx < 0 || cy < 0 || cx >= COLS || cy >= ROWS) return null;
    const key = cx + '_' + cy, L = layers[layer];
    let c = L.chunks.get(key);
    if (!c && create) {
      const thumb = document.createElement('canvas'); thumb.width = thumb.height = TS;
      c = { key, cx, cy, layer, canvas: null, ctx: null, blob: null, thumb, tctx: thumb.getContext('2d'), last: 0 };
      makeCanvas(c);
      L.chunks.set(key, c);
    }
    if (c) c.last = ++useClock;
    return c;
  }
  function ensure(c) { // décompresse un bloc en veille
    if (c.canvas) return Promise.resolve(c);
    if (!c.loading) { const im = new Image(); im.src = c.blob; c.loading = im.decode().catch(() => {}).then(() => { if (!c.canvas) { makeCanvas(c); try { c.ctx.drawImage(im, 0, 0); } catch {} } c.blob = null; c.loading = null; needs = true; return c; }); }
    return c.loading;
  }
  async function getLive(layer, cx, cy, create) { const c = chunk(layer, cx, cy, create); if (c && !c.canvas) await ensure(c); return c; }
  let evicting = false;
  async function evict() {
    if (evicting || live <= MAX_LIVE) return; evicting = true;
    try {
      const all = []; for (const n of ORDER) for (const c of layers[n].chunks.values()) if (c.canvas && !c.pinned) all.push(c);
      all.sort((a, b) => a.last - b.last);
      let k = 0;
      for (const c of all.slice(0, live - MAX_LIVE + 40)) {
        if (++k % 8 === 0) await new Promise(r => setTimeout(r, 0));
        if (c.last > useClock - 50) continue;
        if (!c.canvas || layers[c.layer].chunks.get(c.key) !== c) continue;
        c.blob = c.canvas.toDataURL('image/png'); // PNG compressé en mémoire
        c.canvas.width = 0; c.canvas = null; c.ctx = null; live--;
      }
    } finally { evicting = false; if (live > MAX_LIVE + 20) setTimeout(evict, 200); }
  }
  function refreshThumb(layer, c) {
    if (!c.canvas) return;
    c.tctx.clearRect(0, 0, TS, TS); c.tctx.drawImage(c.canvas, 0, 0, TS, TS);
    const L = layers[layer], o = CH / OVF;
    L.ovCtx.clearRect(c.cx * o, c.cy * o, o, o); L.ovCtx.drawImage(c.canvas, c.cx * o, c.cy * o, o, o);
  }
  function removeChunk(layer, c) {
    layers[layer].chunks.delete(c.key);
    if (c.canvas) { c.canvas.width = 0; live--; }
    const o = CH / OVF; layers[layer].ovCtx.clearRect(c.cx * o, c.cy * o, o, o);
  }

  // ---------- peinture ----------
  function tracePath(c, pts, r, erase, col, alpha, softEdge) {
    const g = c.ctx;
    g.save();
    g.translate(-c.cx * CH, -c.cy * CH);
    g.globalAlpha = alpha;
    g.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = r * 2;
    const style = erase ? '#000' : col;
    const off = softEdge ? 200000 : 0;
    if (softEdge) { g.shadowColor = style; g.shadowBlur = Math.max(2, r * 0.5); g.shadowOffsetX = -off; g.lineWidth = r * 1.4; }
    g.strokeStyle = style; g.fillStyle = style;
    g.beginPath();
    if (pts.length === 1) { g.arc(pts[0].x + off, pts[0].y, softEdge ? r * .7 : r, 0, Math.PI * 2); g.fill(); }
    else { g.moveTo(pts[0].x + off, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x + off, pts[i].y); g.stroke(); }
    g.restore();
  }
  function chunksForBox(x0, y0, x1, y1) {
    const out = [];
    const a = Math.max(0, Math.floor(x0 / CH)), b = Math.min(COLS - 1, Math.floor(x1 / CH));
    const c = Math.max(0, Math.floor(y0 / CH)), d = Math.min(ROWS - 1, Math.floor(y1 / CH));
    for (let cy = c; cy <= d; cy++) for (let cx = a; cx <= b; cx++) out.push([cx, cy]);
    return out;
  }
  function pushUndo(entry) {
    entry.bytes = 0; for (const v of entry.before.values()) if (v) entry.bytes += CHB;
    undoStack.push(entry); undoBytes += entry.bytes;
    for (const e of redoStack) undoBytes -= e.bytes; redoStack = [];
    while (undoStack.length > 1 && (undoStack.length > 30 || undoBytes > UNDO_BUDGET)) undoBytes -= undoStack.shift().bytes;
    if (undoBytes > UNDO_BUDGET) { undoBytes -= undoStack.pop().bytes; }
  }
  function beginStroke(layer, erase, col, size, alpha, softEdge) {
    stroke = { layer, erase, col, r: size / 2, alpha, soft: softEdge, pts: [], before: new Map(), touched: new Set() };
    const s = stroke; queue(() => { s.ready = true; });
    return s;
  }
  async function extendStrokeAsync(s, p) {
    s.pts.push(p);
    const prev = s.pts.length > 1 ? s.pts[s.pts.length - 2] : p, r = s.r * (s.soft ? 1.5 : 1) + 4;
    const list = chunksForBox(Math.min(prev.x, p.x) - r, Math.min(prev.y, p.y) - r, Math.max(prev.x, p.x) + r, Math.max(prev.y, p.y) + r);
    for (const [cx, cy] of list) {
      const key = cx + '_' + cy;
      let c = chunk(s.layer, cx, cy, false);
      if (c && !c.canvas) await ensure(c);
      if (!s.before.has(key)) {
        if (!c && s.erase) continue;
        s.before.set(key, c ? c.ctx.getImageData(0, 0, CH, CH) : null);
        if (!c) c = chunk(s.layer, cx, cy, true);
      }
      if (!c) continue;
      c.pinned = true; s.touched.add(c);
      // on repeint tout le tracé depuis l'état d'origine → opacité uniforme
      const snap = s.before.get(key);
      if (snap) c.ctx.putImageData(snap, 0, 0); else c.ctx.clearRect(0, 0, CH, CH);
      tracePath(c, s.pts, s.r, s.erase, s.col, s.alpha, s.soft);
      thumbQueue.add(s.layer + '|' + key);
      dirtySave.add(s.layer + '|' + key);
    }
    needs = true;
  }
  function extendStroke(p) { const s = stroke; if (s) { s.lastP = p; queue(() => extendStrokeAsync(s, p)); } }
  function endStroke() {
    const s = stroke; stroke = null; if (!s) return;
    queue(() => {
      for (const c of s.touched) c.pinned = false;
      if (s.before.size) { pushUndo({ layer: s.layer, before: s.before, after: null }); cb.changed(); scheduleSync(); }
      evict();
    });
  }
  async function snapOf(layer, keys) {
    const m = new Map();
    for (const key of keys) { const c = layers[layer].chunks.get(key); if (c && !c.canvas) await ensure(c); m.set(key, c ? c.ctx.getImageData(0, 0, CH, CH) : null); }
    return m;
  }
  async function applySnap(layer, map) {
    for (const [key, data] of map) {
      const [cx, cy] = key.split('_').map(Number);
      if (!data) { const c = layers[layer].chunks.get(key); if (c) removeChunk(layer, c); }
      else { const c = await getLive(layer, cx, cy, true); c.ctx.putImageData(data, 0, 0); refreshThumb(layer, c); }
      dirtySave.add(layer + '|' + key);
    }
    needs = true; cb.changed(); scheduleSync();
  }
  function undo() { queue(async () => { const e = undoStack.pop(); if (!e) return; if (!e.after) { e.after = await snapOf(e.layer, e.before.keys()); const add = e.after.size * CHB; undoBytes += add; e.bytes += add; } await applySnap(e.layer, e.before); redoStack.push(e); }); }
  function redo() { queue(async () => { const e = redoStack.pop(); if (!e) return; await applySnap(e.layer, e.after); undoStack.push(e); }); }

  function fillPolygon(layer, pts, col, erase = false, alpha = 1) {
    if (pts.length < 3) return Promise.resolve();
    return queue(async () => {
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const p of pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
      const before = new Map();
      for (const [cx, cy] of chunksForBox(x0, y0, x1, y1)) {
        // ignorer les blocs que le polygone ne touche pas
        const bx = cx * CH, by = cy * CH;
        let c = chunk(layer, cx, cy, false);
        if (!c && erase) continue;
        if (c && !c.canvas) await ensure(c);
        before.set(cx + '_' + cy, c ? c.ctx.getImageData(0, 0, CH, CH) : null);
        if (!c) c = chunk(layer, cx, cy, true);
        const g = c.ctx; g.save(); g.translate(-bx, -by);
        g.globalAlpha = alpha; g.globalCompositeOperation = erase ? 'destination-out' : 'source-over'; g.fillStyle = erase ? '#000' : col;
        g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); g.closePath(); g.fill(); g.restore();
        // bloc resté vide → on le retire
        if (!before.get(c.key) && !erase) {
          const d = g.getImageData(0, 0, CH, CH).data; let empty = true;
          for (let i = 3; i < d.length; i += 64) if (d[i]) { empty = false; break; }
          if (empty) { removeChunk(layer, c); before.delete(c.key); continue; }
        }
        refreshThumb(layer, c); dirtySave.add(layer + '|' + c.key);
        if (live > MAX_LIVE + 60) await evict();
      }
      if (before.size) pushUndo({ layer, before, after: null });
      needs = true; cb.changed(); scheduleSync(); evict();
    });
  }
  let poly = null, polyHandler = null;
  function finishPoly() {
    if (polyHandler) { const p = poly; poly = null; needs = true; if (p && p.length >= 3) polyHandler(p); return; }
    if (poly && poly.length >= 3) fillPolygon(activeLayer, poly, perms.lockColor && activeLayer === 'political' ? perms.lockColor : color, false, opacity);
    poly = null; needs = true;
  }

  function readPixel(layer, x, y) {
    const c = chunk(layer, Math.floor(x / CH), Math.floor(y / CH), false);
    if (!c) return null;
    const d = c.canvas ? c.ctx.getImageData(Math.floor(x) - c.cx * CH, Math.floor(y) - c.cy * CH, 1, 1).data
      : c.tctx.getImageData(Math.floor((x - c.cx * CH) / CH * TS), Math.floor((y - c.cy * CH) / CH * TS), 1, 1).data;
    if (d[3] < 10) return null;
    return '#' + [d[0], d[1], d[2]].map(v => v.toString(16).padStart(2, '0')).join('');
  }

  // ---------- coordonnées ----------
  const toWorld = (sx, sy) => ({ x: view.x + sx / view.s, y: view.y + sy / view.s });
  const toScreen = (wx, wy) => ({ x: (wx - view.x) * view.s, y: (wy - view.y) * view.s });
  function zoomAt(sx, sy, f) {
    const w = toWorld(sx, sy);
    view.s = Math.max(minS, Math.min(24, view.s * f));
    view.x = w.x - sx / view.s; view.y = w.y - sy / view.s;
    clampView(); needs = true;
  }
  function clampView() {
    const mx = W / view.s, my = H / view.s;
    view.x = Math.max(-mx * .8, Math.min(WORLD_W - mx * .2, view.x));
    view.y = Math.max(-my * .8, Math.min(WORLD_H - my * .2, view.y));
  }
  function fit() {
    const left = 284, usable = W - left - 24;
    view.s = Math.min(usable / WORLD_W, (H - 120) / WORLD_H);
    minS = view.s * 0.5;
    view.x = -(left + (usable - WORLD_W * view.s) / 2) / view.s;
    view.y = -((H - WORLD_H * view.s) / 2) / view.s;
    needs = true;
  }

  // ---------- rendu ----------
  function drawBase(sx, sy, sw, sh) {
    // fond provisoire gris (en attendant la vraie carte 45000×18000)
    ctx.fillStyle = '#0094ff'; ctx.fillRect(sx, sy, sw, sh);
    if (!base) return;
    const z = Math.max(0, Math.min(base.maxZoom, base.maxZoom + Math.ceil(Math.log2(view.s))));
    const f = Math.pow(2, z - base.maxZoom), span = base.tileSize / f; // pixels-monde par tuile
    const x0 = Math.max(0, Math.floor(view.x / span)), y0 = Math.max(0, Math.floor(view.y / span));
    const x1 = Math.min(Math.ceil(WORLD_W / span) - 1, Math.floor((view.x + W / view.s) / span));
    const y1 = Math.min(Math.ceil(WORLD_H / span) - 1, Math.floor((view.y + H / view.s) / span));
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const url = `${base.root}/${z}/${ty}/${tx}.png`;
      let im = baseCache.get(url);
      if (!im) { im = new Image(); im.onload = () => { needs = true; }; im.src = url; baseCache.set(url, im); if (baseCache.size > 600) baseCache.delete(baseCache.keys().next().value); }
      if (im.complete && im.naturalWidth) { const p = toScreen(tx * span, ty * span); ctx.drawImage(im, p.x, p.y, im.naturalWidth / f * view.s, im.naturalHeight / f * view.s); }
    }
  }
  let buf = null, bctx = null, polAlpha = 1;
  function drawLayer(name) {
    const L = layers[name];
    const alpha = name === 'political' ? polAlpha : 1;
    // on dessine d'abord dans un tampon opaque puis on compose → pas de jointures visibles entre blocs
    if (!buf || buf.width !== cv.width || buf.height !== cv.height) { buf = document.createElement('canvas'); buf.width = cv.width; buf.height = cv.height; bctx = buf.getContext('2d'); }
    bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, buf.width, buf.height);
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0); bctx.imageSmoothingEnabled = view.s < 2;
    if (view.s < 0.055) {
      const p = toScreen(0, 0); bctx.drawImage(L.ov, p.x, p.y, L.ov.width * OVF * view.s, L.ov.height * OVF * view.s);
    } else {
      const useThumb = view.s < 0.3;
      const cx0 = Math.max(0, Math.floor(view.x / CH)), cy0 = Math.max(0, Math.floor(view.y / CH));
      const cx1 = Math.min(COLS - 1, Math.floor((view.x + W / view.s) / CH)), cy1 = Math.min(ROWS - 1, Math.floor((view.y + H / view.s) / CH));
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const c = L.chunks.get(cx + '_' + cy); if (!c) continue;
        const a = toScreen(cx * CH, cy * CH), b = toScreen((cx + 1) * CH, (cy + 1) * CH);
        if (!useThumb) { c.last = ++useClock; if (!c.canvas) ensure(c).then(() => evict()); }
        const x0 = Math.round(a.x * dpr) / dpr, y0 = Math.round(a.y * dpr) / dpr, x1 = Math.round(b.x * dpr) / dpr, y1 = Math.round(b.y * dpr) / dpr;
        bctx.drawImage(useThumb || !c.canvas ? c.thumb : c.canvas, x0, y0, x1 - x0, y1 - y0);
      }
    }
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha; ctx.drawImage(buf, 0, 0); ctx.restore();
  }
  function drawGrid(sx, sy, sw, sh) {
    ctx.save();
    ctx.beginPath(); ctx.rect(sx, sy, sw, sh); ctx.clip();
    const stepDeg = view.s > 0.4 ? 1 : view.s > 0.12 ? 5 : 15;
    const sides = [['am', 0, PROJ.splitX], ['eur', PROJ.splitX, WORLD_W]];
    for (const [side, lo, hi] of sides) {
      const a = toScreen(lo, 0).x, b = toScreen(hi, 0).x;
      ctx.save(); ctx.beginPath(); ctx.rect(a, sy, b - a, sh); ctx.clip();
      for (let lon = -180; lon <= 180; lon += stepDeg) {
        const wx = xOfLon(lon, side); if (wx < lo || wx > hi) continue;
        const x = toScreen(wx, 0).x, main = lon === 0, major = lon % 15 === 0;
        ctx.strokeStyle = main ? 'rgba(232,190,98,.75)' : major ? 'rgba(10,30,70,.28)' : 'rgba(10,30,70,.12)';
        ctx.lineWidth = main ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, sy); ctx.lineTo(Math.round(x) + .5, sy + sh); ctx.stroke();
      }
      for (let lat = -80; lat <= 80; lat += stepDeg) {
        const y = toScreen(0, yOfLat(lat, side)).y, main = lat === 0, major = lat % 15 === 0;
        ctx.strokeStyle = main ? 'rgba(232,190,98,.75)' : major ? 'rgba(10,30,70,.28)' : 'rgba(10,30,70,.12)';
        ctx.lineWidth = main ? 1.5 : 1;
        ctx.beginPath(); ctx.moveTo(a, Math.round(y) + .5); ctx.lineTo(b, Math.round(y) + .5); ctx.stroke();
      }
      ctx.restore();
    }
    ctx.font = '600 10.5px Inter'; ctx.fillStyle = 'rgba(6,20,50,.75)';
    for (let lon = -165; lon <= 180; lon += 15 * (view.s < 0.03 ? 2 : 1)) {
      const side = lon < -25 ? 'am' : 'eur', x = toScreen(xOfLon(lon, side), 0).x;
      if (x < 270 || x > W - 60) continue;
      ctx.fillText(Math.abs(lon) + '°' + (lon < 0 ? 'O' : lon > 0 ? 'E' : ''), x + 4, H - 64);
    }
    for (let lat = -75; lat <= 75; lat += 15) {
      const y = toScreen(0, yOfLat(lat, 'eur')).y;
      if (y < 20 || y > H - 80) continue;
      ctx.fillText(Math.abs(lat) + '°' + (lat > 0 ? 'N' : lat < 0 ? 'S' : ''), Math.max(sx, 276) + 4, y - 4);
    }
    ctx.restore();
  }
  function drawTimezones(sx, sy, sw, sh) {
    ctx.save(); ctx.beginPath(); ctx.rect(sx, sy, sw, sh); ctx.clip();
    const t = cb.time();
    for (let o = -12; o <= 12; o++) for (const [wa, wb] of tzSpans(o)) {
      const pa = toScreen(wa, 0).x, pb = toScreen(wb, 0).x;
      ctx.fillStyle = o % 2 ? 'rgba(20,40,110,.16)' : 'rgba(232,190,98,.14)';
      ctx.fillRect(pa, sy, pb - pa, sh);
      ctx.strokeStyle = 'rgba(10,25,60,.45)'; ctx.setLineDash([8, 6]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(pa, sy); ctx.lineTo(pa, sy + sh); ctx.stroke(); ctx.setLineDash([]);
      const mid = (pa + pb) / 2, wpx = pb - pa;
      if (wpx > 34 && mid > 270 && mid < W) {
        const top = Math.max(sy, 0) + 64;
        ctx.fillStyle = 'rgba(6,11,24,.85)';
        const label = fmtOffset(o), time = fmtTime(t + o * 3600000, false);
        ctx.font = '700 11px Inter'; const tw = Math.max(ctx.measureText(label).width, 34) + 14;
        roundRect(mid - tw / 2, top, tw, 36, 8); ctx.fill();
        ctx.fillStyle = o === 0 ? '#f6dc9c' : '#fff'; ctx.textAlign = 'center';
        ctx.fillText(label, mid, top + 15);
        ctx.font = '600 11px Inter'; ctx.fillStyle = '#e8be62'; ctx.fillText(time, mid, top + 29);
        ctx.textAlign = 'left';
      }
    }
    ctx.restore();
  }
  function roundRect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function drawMarkers() {
    const list = cb.markers();
    ctx.save();
    for (const m of list) {
      const p = toScreen(m.x, m.y);
      if (p.x < -200 || p.y < -200 || p.x > W + 200 || p.y > H + 200) continue;
      const col = m.countryId ? cb.countryColor(m.countryId) : '#e8be62';
      if (m.type === 'text') {
        const fs = m.size * view.s; if (fs < 6) continue;
        ctx.font = `${m.italic ? 'italic ' : ''}700 ${Math.min(fs, 400)}px Cinzel`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = Math.max(2, fs / 9); ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.strokeText(m.name, p.x, p.y);
        ctx.fillStyle = m.color || '#fff'; ctx.fillText(m.name, p.x, p.y);
        continue;
      }
      const isCap = m.type === 'capital';
      if (!isCap && view.s < 0.025) continue;
      const r = isCap ? 9 : m.type === 'town' ? 4.5 : 7;
      ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.arc(p.x, p.y + 1.5, r + 2, 0, 7); ctx.fill();
      ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.stroke();
      const icon = (MARKER_TYPES.find(t => t.id === m.type) || {}).icon;
      if (icon && r > 5) { ctx.fillStyle = '#fff'; ctx.font = `700 ${r * 1.25}px "Segoe UI Symbol", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(icon, p.x, p.y + .5); }
      if (view.s > 0.035 || isCap) {
        ctx.font = `${isCap ? 700 : 600} ${isCap ? 13 : 11.5}px Inter`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(6,11,24,.85)'; ctx.strokeText(m.name, p.x + r + 5, p.y);
        ctx.fillStyle = '#fff'; ctx.fillText(m.name, p.x + r + 5, p.y);
      }
    }
    ctx.restore();
  }
  function render() {
    if (!cv.width || !cv.height) return;
    frame++;
    for (const k of thumbQueue) { const [l, key] = k.split('|'); const c = layers[l].chunks.get(key); if (c) refreshThumb(l, c); }
    thumbQueue.clear();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#04070f'; ctx.fillRect(0, 0, W, H);
    const p = toScreen(0, 0), sw = WORLD_W * view.s, sh = WORLD_H * view.s;
    ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 40; ctx.fillStyle = '#000'; ctx.fillRect(p.x, p.y, sw, sh); ctx.restore();
    ctx.imageSmoothingEnabled = view.s < 2;
    drawBase(p.x, p.y, sw, sh);
    for (const n of ORDER) if (show[n]) drawLayer(n);
    ctx.imageSmoothingEnabled = true;
    if (show.grid) drawGrid(p.x, p.y, sw, sh);
    if (show.timezones) drawTimezones(p.x, p.y, sw, sh);
    if (show.markers) drawMarkers();
    ctx.strokeStyle = 'rgba(232,190,98,.6)'; ctx.lineWidth = 1.5; ctx.strokeRect(p.x - .75, p.y - .75, sw + 1.5, sh + 1.5);
    // aperçu de ligne
    if (linePrev) {
      const a = toScreen(linePrev.a.x, linePrev.a.y), b = toScreen(linePrev.b.x, linePrev.b.y);
      ctx.strokeStyle = tool === 'eraser' ? 'rgba(255,255,255,.6)' : color; ctx.globalAlpha = .7; ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1, brush * view.s); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (poly && poly.length) {
      ctx.save(); ctx.fillStyle = color; ctx.globalAlpha = .35; ctx.beginPath();
      poly.forEach((q, i) => { const a = toScreen(q.x, q.y); i ? ctx.lineTo(a.x, a.y) : ctx.moveTo(a.x, a.y); });
      if (mouse.in) ctx.lineTo(mouse.sx, mouse.sy);
      ctx.closePath(); ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = '#f6dc9c'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 4]); ctx.stroke(); ctx.setLineDash([]);
      for (const q of poly) { const a = toScreen(q.x, q.y); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(a.x, a.y, 3.5, 0, 7); ctx.fill(); }
      ctx.restore();
    }
    // curseur de pinceau
    if (mouse.in && ['brush', 'eraser', 'line'].includes(tool) && !panning) {
      const r = Math.max(2, brush / 2 * view.s);
      ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(mouse.sx, mouse.sy, r, 0, 7); ctx.stroke();
      ctx.strokeStyle = tool === 'eraser' ? '#fff' : '#f6dc9c'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(mouse.sx, mouse.sy, r, 0, 7); ctx.stroke();
    }
    if (frame % 4 === 0 || !mm.drawnOnce) drawMinimap();
  }
  function drawMinimap() {
    mm.drawnOnce = true;
    const w = mm.width, h = mm.height;
    mmCtx.clearRect(0, 0, w, h);
    mmCtx.fillStyle = '#0094ff'; mmCtx.fillRect(0, 0, w, h); if (baseThumb) mmCtx.drawImage(baseThumb, 0, 0, w, h);
    for (const n of ORDER) if (show[n]) { mmCtx.globalAlpha = n === 'political' ? polAlpha : 1; mmCtx.drawImage(layers[n].ov, 0, 0, w, h); }
    mmCtx.globalAlpha = 1;
    const k = w / WORLD_W;
    mmCtx.strokeStyle = '#f6dc9c'; mmCtx.lineWidth = 1.5; mmCtx.fillStyle = 'rgba(246,220,156,.12)';
    mmCtx.fillRect(view.x * k, view.y * k, W / view.s * k, H / view.s * k);
    mmCtx.strokeRect(view.x * k, view.y * k, W / view.s * k, H / view.s * k);
  }
  function loop() { if (needs) { needs = false; render(); } requestAnimationFrame(loop); }

  // ---------- entrées ----------
  const canPaintLayer = () => perms.paint && perms.layers.includes(activeLayer);
  function onDown(e) {
    cv.setPointerCapture(e.pointerId);
    const w = toWorld(e.offsetX, e.offsetY);
    if (e.button === 1 || e.button === 2 || tool === 'pan' || spaceDown) { panning = { sx: e.offsetX, sy: e.offsetY, vx: view.x, vy: view.y }; cv.style.cursor = 'grabbing'; return; }
    if (w.x < 0 || w.y < 0 || w.x > WORLD_W || w.y > WORLD_H) return;
    if (tool === 'brush' || tool === 'eraser') {
      if (!canPaintLayer()) return cb.denied && cb.denied();
      beginStroke(activeLayer, tool === 'eraser', perms.lockColor && activeLayer === 'political' ? perms.lockColor : color, brush, opacity, soft);
      extendStroke(w);
    } else if (tool === 'line') {
      if (!canPaintLayer()) return cb.denied && cb.denied();
      linePrev = { a: w, b: w };
    } else if (tool === 'poly') {
      if (!polyHandler && !canPaintLayer()) return cb.denied && cb.denied();
      if (!poly) poly = [];
      if (poly.length >= 3) { const f = toScreen(poly[0].x, poly[0].y); if (Math.hypot(f.x - e.offsetX, f.y - e.offsetY) < 12) return finishPoly(); }
      if (e.detail >= 2 && poly.length >= 3) return finishPoly();
      poly.push(w); needs = true;
    } else if (tool === 'marker' || tool === 'text') {
      const hit = hitMarker(e.offsetX, e.offsetY);
      if (hit) cb.marker(w, hit); else (tool === 'marker' ? cb.marker : cb.text)(w, null);
    } else if (tool === 'picker') {
      const c = readPixel(activeLayer, w.x, w.y); if (c) cb.pick(c, activeLayer);
    } else if (tool === 'info') {
      const hit = hitMarker(e.offsetX, e.offsetY);
      cb.info({ x: w.x, y: w.y, political: readPixel('political', w.x, w.y), terrain: readPixel('terrain', w.x, w.y), marker: hit });
    }
  }
  function onMove(e) {
    mouse.sx = e.offsetX; mouse.sy = e.offsetY; mouse.in = true;
    const w = toWorld(e.offsetX, e.offsetY); mouse.wx = w.x; mouse.wy = w.y;
    cb.hover(w, view.s);
    if (panning) { view.x = panning.vx - (e.offsetX - panning.sx) / view.s; view.y = panning.vy - (e.offsetY - panning.sy) / view.s; clampView(); }
    else if (stroke) {
      const last = stroke.lastP;
      const minD = Math.max(1, stroke.r * 0.15);
      if (Math.hypot(w.x - last.x, w.y - last.y) >= minD) extendStroke({ x: Math.max(0, Math.min(WORLD_W, w.x)), y: Math.max(0, Math.min(WORLD_H, w.y)) });
    } else if (linePrev) {
      linePrev.b = w;
      if (e.shiftKey) { const dx = Math.abs(w.x - linePrev.a.x), dy = Math.abs(w.y - linePrev.a.y); if (dx > dy) linePrev.b = { x: w.x, y: linePrev.a.y }; else linePrev.b = { x: linePrev.a.x, y: w.y }; }
    }
    needs = true;
  }
  function onUp() {
    if (panning) { panning = null; updateCursor(); }
    if (stroke) endStroke();
    if (linePrev) {
      const { a, b } = linePrev; linePrev = null;
      beginStroke(activeLayer, tool === 'eraser', perms.lockColor && activeLayer === 'political' ? perms.lockColor : color, brush, opacity, soft);
      extendStroke(a); if (a.x !== b.x || a.y !== b.y) extendStroke(b);
      endStroke();
    }
    needs = true;
  }
  function hitMarker(sx, sy) {
    let best = null, bd = 14;
    for (const m of cb.markers()) {
      const p = toScreen(m.x, m.y), d = Math.hypot(p.x - sx, p.y - sy);
      const rad = m.type === 'text' ? Math.max(14, m.size * view.s * m.name.length * .3) : bd;
      if (d < rad && d < (best ? best.d : 1e9)) best = { m, d };
    }
    return best && best.m;
  }
  function updateCursor() {
    cv.style.cursor = tool === 'pan' || spaceDown ? 'grab' : ['brush', 'eraser', 'line'].includes(tool) ? 'none' : tool === 'picker' ? 'copy' : tool === 'text' ? 'text' : 'crosshair';
    if (tool === 'poly') cv.style.cursor = 'crosshair';
  }
  function resize() {
    dpr = window.devicePixelRatio || 1;
    const r = cv.getBoundingClientRect(); const first = !W;
    W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr;
    if (first && W) fit();
    needs = true;
  }

  // ---------- sauvegarde ----------
  function isEmpty(c) {
    const d = c.ctx.getImageData(0, 0, CH, CH).data;
    for (let i = 3; i < d.length; i += 16) if (d[i]) return false;
    return true;
  }
  // ---------- synchronisation multijoueur ----------
  let syncTimer = null, syncing = false;
  function scheduleSync() { clearTimeout(syncTimer); syncTimer = setTimeout(flush, 350); }
  function flush() {
    return queue(async () => {
      const keys = [...dirtySave]; dirtySave.clear();
      for (const k of keys) {
        const [layer, key] = k.split('|'); const c = layers[layer].chunks.get(key);
        let data = null;
        if (c && c.canvas) { if (isEmpty(c)) removeChunk(layer, c); else data = c.canvas.toDataURL('image/png'); }
        else if (c) data = c.blob;
        try { await cb.upload(layer, key, data); } catch (e) { console.error(e); dirtySave.add(k); }
      }
      cb.synced(dirtySave.size);
    });
  }
  // un bloc modifié par un autre joueur arrive
  function applyRemote(layer, key, url) {
    if (!layers[layer]) return;
    let im = null, dec = Promise.resolve();
    if (url) { im = new Image(); im.src = url; dec = im.decode().catch(() => { im = null; }); }
    dec.then(() => queue(async () => {
      const [cx, cy] = key.split('_').map(Number);
      if (!url) { const c = layers[layer].chunks.get(key); if (c) removeChunk(layer, c); needs = true; return; }
      if (!im) return;
      let c = layers[layer].chunks.get(key);
      if (!c) {
        const thumb = document.createElement('canvas'); thumb.width = thumb.height = TS;
        c = { key, cx, cy, layer, canvas: null, ctx: null, blob: url, thumb, tctx: thumb.getContext('2d'), last: 0 };
        layers[layer].chunks.set(key, c);
      }
      if (c.canvas) { c.ctx.clearRect(0, 0, CH, CH); c.ctx.drawImage(im, 0, 0); } else c.blob = url;
      c.tctx.clearRect(0, 0, TS, TS); c.tctx.drawImage(im, 0, 0, TS, TS);
      const o = CH / OVF; layers[layer].ovCtx.clearRect(cx * o, cy * o, o, o); layers[layer].ovCtx.drawImage(im, cx * o, cy * o, o, o);
      needs = true; remoteCount++;
    }));
  }
  let remoteCount = 0;
  async function loadBase() { if (window.orealis && window.orealis.mapInfo) base = await window.orealis.mapInfo(); if (base) { const im = new Image(); im.src = base.root + '/0/0/0.png'; im.onload = () => { baseThumb = im; needs = true; mm.drawnOnce = false; }; } needs = true; }
  // rendu d'une région (pour le champ de bataille)
  async function renderRegion(g, x, y, w, h, cw, ch, opts = {}) {
    const s = cw / w;
    g.fillStyle = '#0094ff'; g.fillRect(0, 0, cw, ch);
    if (base) {
      const z = Math.max(0, Math.min(base.maxZoom, base.maxZoom + Math.ceil(Math.log2(s))));
      const f = Math.pow(2, z - base.maxZoom), span = base.tileSize / f;
      const jobs = [];
      for (let ty = Math.floor(y / span); ty <= Math.floor((y + h) / span); ty++) for (let tx = Math.floor(x / span); tx <= Math.floor((x + w) / span); tx++) {
        if (tx < 0 || ty < 0) continue;
        const im = new Image(); im.src = `${base.root}/${z}/${ty}/${tx}.png`;
        jobs.push(im.decode().then(() => g.drawImage(im, (tx * span - x) * s, (ty * span - y) * s, im.naturalWidth / f * s, im.naturalHeight / f * s)).catch(() => {}));
      }
      await Promise.all(jobs);
    }
    for (const n of ORDER) {
      if (opts.skip && opts.skip.includes(n)) continue;
      g.globalAlpha = n === 'political' ? (opts.polAlpha ?? 0.55) : 1;
      for (const [cx, cy] of chunksForBox(x, y, x + w, y + h)) {
        const c = layers[n].chunks.get(cx + '_' + cy); if (!c) continue;
        if (!c.canvas) await ensure(c);
        g.drawImage(c.canvas || c.thumb, (cx * CH - x) * s, (cy * CH - y) * s, CH * s + 1, CH * s + 1);
      }
    }
    g.globalAlpha = 1;
  }
  function basePixelIsWater(r, g, b) { return b > 200 && r < 90 && g > 120 && g < 210; }

  return {
    init(canvas, minimap) {
      cv = canvas; ctx = cv.getContext('2d'); mm = minimap; mmCtx = mm.getContext('2d');
      cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove);
      cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
      cv.addEventListener('pointerleave', () => { mouse.in = false; needs = true; });
      cv.addEventListener('contextmenu', e => e.preventDefault());
      cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.pow(1.0018, -e.deltaY)); }, { passive: false });
      const mmMove = e => { if (e.buttons !== 1) return; const k = WORLD_W / mm.clientWidth; const wx = e.offsetX * k, wy = e.offsetY * k; view.x = wx - W / view.s / 2; view.y = wy - H / view.s / 2; clampView(); needs = true; };
      mm.addEventListener('pointerdown', e => { mm.setPointerCapture(e.pointerId); mmMove(e); }); mm.addEventListener('pointermove', mmMove);
      window.addEventListener('resize', resize);
      window.addEventListener('keydown', e => { if (e.code === 'Space' && !e.repeat && document.activeElement === document.body) { spaceDown = true; updateCursor(); } });
      window.addEventListener('keyup', e => { if (e.code === 'Space') { spaceDown = false; updateCursor(); } });
      resize(); loop();
    },
    resize, fit, undo, redo, flush, loadBase, applyRemote, renderRegion, basePixelIsWater,
    remoteCount: () => remoteCount,
    setPolAlpha(v) { polAlpha = v; needs = true; },
    on(name, fn) { cb[name] = fn; },
    setTool(t) { if (t !== 'poly') poly = null; tool = t; updateCursor(); needs = true; },
    finishPoly, cancelPoly() { poly = null; needs = true; }, fillPolygon,
    setPolyHandler(fn) { polyHandler = fn; poly = null; needs = true; },
    getTool: () => tool,
    setLayer(l) { activeLayer = l; },
    getLayer: () => activeLayer,
    setBrush(v) { brush = v; needs = true; }, setOpacity(v) { opacity = v; }, setSoft(v) { soft = v; },
    setColor(c) { color = c; }, getColor: () => color,
    setShow(k, v) { show[k] = v; needs = true; }, getShow: () => ({ ...show }),
    setPerms(p) { perms = p; },
    zoomBy(f) { zoomAt(W / 2, H / 2, f); },
    centerOn(x, y, s) { if (s) view.s = s; view.x = x - W / 2 / view.s; view.y = y - H / 2 / view.s; clampView(); needs = true; },
    refresh() { needs = true; },
    hasUnsaved: () => dirtySave.size > 0,
    chunksOf(layer) { return layers[layer].chunks; },
    view,
    // tracé programmatique (utilisé par l'admin pour les tests / imports)
    paintPath(layer, pts, col, size, erase = false) { beginStroke(layer, erase, col, size, 1, false); for (const p of pts) extendStroke(p); endStroke(); return opQ; },
    idle: () => opQ,
    liveCount: () => live,
    _dbg: () => { let pinned = 0, canv = 0; for (const n of ORDER) for (const c of layers[n].chunks.values()) { if (c.pinned) pinned++; if (c.canvas) canv++; } return { live, evicting, pinned, canv, useClock }; },
    chunkCount() { let n = 0; for (const l of ORDER) n += layers[l].chunks.size; return n; },
    readPixel
  };
})();
