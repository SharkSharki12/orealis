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
  let minS = 0.01; const MAX_S = 3200;   // 1 unité ≈ 1 km : jusqu'au niveau 19 d'OpenStreetMap (rues, bâtiments, numéros)
  const show = { terrain: true, political: true, build: true, timezones: false, markers: true, grid: false, roads: true, labels: true, borders: true, rivers: true };
  let tool = 'pan', activeLayer = 'political', brush = 40, opacity = 1, soft = false, color = '#c0392b';
  let perms = { view: true, paint: false, layers: [], lockColor: null };
  let undoStack = [], redoStack = [], stroke = null, linePrev = null;
  const dirtySave = new Set(), thumbQueue = new Set();
  function dirty() { needs = true; ovlDirty = true; }
  let needs = true, ovlDirty = true, mouse = { sx: -1, sy: -1, wx: 0, wy: 0, in: false }, panning = null, spaceDown = false, frame = 0;
  let base = null, baseThumb = null, mapStyle = 'osm'; const baseCache = new Map();
  const cb = { info: () => {}, marker: () => {}, text: () => {}, pick: () => {}, hover: () => {}, markers: () => [], time: () => EPOCH_1880, countryColor: () => '#fff', changed: () => {}, upload: async () => {}, synced: () => {}, countries: () => [], roads: () => [], roadDone: () => {}, roadInfo: () => {}, canRoad: () => false, roadCheck: () => null, roadErr: () => {} };

  // ---------- blocs (avec mise en veille mémoire : seuls ~300 blocs restent décompressés) ----------
  const MAX_LIVE = 300, UNDO_BUDGET = 320 * 1024 * 1024, CHB = CH * CH * 4;
  let live = 0, useClock = 0, opQ = Promise.resolve(), undoBytes = 0;
  const queue = (fn) => (opQ = opQ.then(fn).catch(e => console.error(e)));
  // décodage d'image robuste : file d'attente (pas des centaines en même temps), cache des blocs identiques
  // (ex. intérieur uni de la Russie), et repli sur onload si decode() échoue
  const imgCache = new Map(); let decActive = 0; const decWait = [];
  function decodeOne(url) {
    return new Promise((res) => {
      const run = async () => {
        decActive++;
        let im = null;
        for (let t = 0; t < 3 && !im; t++) {
          const x = new Image(); x.src = url;
          try { await x.decode(); im = x; }
          catch { im = await new Promise(r => { if (x.complete && x.naturalWidth) return r(x); x.onload = () => r(x); x.onerror = () => r(null); setTimeout(() => r(x.naturalWidth ? x : null), 4000); }); if (!im) await new Promise(r => setTimeout(r, 150 * (t + 1))); }
        }
        decActive--; if (decWait.length) decWait.shift()();
        res(im);
      };
      if (decActive < 24) run(); else decWait.push(run);
    });
  }
  function loadImg(url) {
    if (url.length < 6000) { let p = imgCache.get(url); if (!p) { p = decodeOne(url); imgCache.set(url, p); p.then(im => { if (!im) imgCache.delete(url); }); if (imgCache.size > 400) imgCache.delete(imgCache.keys().next().value); } return p; }
    return decodeOne(url);
  }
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
      c = { key, cx, cy, layer, canvas: null, ctx: null, blob: null, thumb, tctx: thumb.getContext('2d'), last: 0, fresh: true };
      makeCanvas(c);
      L.chunks.set(key, c);
    }
    if (c) c.last = ++useClock;
    return c;
  }
  function ensure(c) { // décompresse un bloc en veille
    if (c.canvas) return Promise.resolve(c);
    if (!c.loading) {
      const src = c.blob;
      c.loading = loadImg(src).then((im) => {
        if (!c.canvas) { makeCanvas(c); if (im) c.ctx.drawImage(im, 0, 0); else c.broken = true; }
        if (c.blob === src) c.blob = null; else if (c.blob) { const nb = c.blob; c.blob = null; loadImg(nb).then((im2) => { if (im2 && c.canvas) { c.ctx.clearRect(0, 0, CH, CH); c.ctx.drawImage(im2, 0, 0); c.broken = false; refreshThumb(c.layer, c); dirty(); } }).catch(() => {}); }
        c.loading = null; dirty(); return c;
      });
    }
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
      dirtySave.add(s.layer + '|' + key); c.localT = Date.now();
    }
    dirty();
  }
  function extendStroke(p) { const s = stroke; if (s) { s.lastP = p; queue(() => extendStrokeAsync(s, p)); } }
  function endStroke() {
    const s = stroke; stroke = null; if (!s) return;
    queue(() => {
      for (const c of s.touched) c.pinned = false;
      if (s.before.size) { pushUndo({ layer: s.layer, before: s.before, after: null }); cb.changed(); scheduleSync(); if (s.layer === 'political') scheduleLabels(); }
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
    dirty(); cb.changed(); scheduleSync();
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
      dirty(); cb.changed(); scheduleSync(); if (layer === 'political') scheduleLabels(); evict();
    });
  }
  let poly = null, polyHandler = null, pickHandler = null, editHook = null;
  function finishPoly() {
    if (polyHandler) { const p = poly; poly = null; dirty(); if (p && p.length >= 3) polyHandler(p); return; }
    if (poly && poly.length >= 3) fillPolygon(activeLayer, poly, perms.lockColor && activeLayer === 'political' ? perms.lockColor : color, false, opacity);
    poly = null; dirty();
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
    view.s = Math.max(minS, Math.min(MAX_S, view.s * f));
    view.x = w.x - sx / view.s; view.y = w.y - sy / view.s;
    clampView(); needs = true;
  }
  // zoom animé (comme une carte en ligne) et glisse après un déplacement
  let zoomAnim = null, glide = null;
  function smoothZoom(sx, sy, f) {
    const target = Math.max(minS, Math.min(MAX_S, (zoomAnim ? zoomAnim.target : view.s) * f));
    zoomAnim = { sx, sy, target }; needs = true;
  }
  function animate() {
    let moving = false;
    if (zoomAnim) {
      const k = Math.abs(Math.log(zoomAnim.target / view.s)) < 0.002 ? 1 : 0.22;
      zoomAt(zoomAnim.sx, zoomAnim.sy, Math.pow(zoomAnim.target / view.s, k));
      if (k === 1) zoomAnim = null; else moving = true;
    }
    if (glide && !panning) {
      view.x -= glide.vx / view.s; view.y -= glide.vy / view.s; glide.vx *= .9; glide.vy *= .9; clampView();
      if (Math.hypot(glide.vx, glide.vy) < 0.3) glide = null; else moving = true;
    }
    if (moving) needs = true;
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
    dirty();
  }

  // ---------- rendu ----------
  // ---- fonds de carte officiels (tuiles OpenStreetMap) + fond hors-ligne ----
  const TILES = {
    osm: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, sea: '#aad3df', local: 'osm_bg.png' },
    clean: { url: 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager_nolabels/{z}/{x}/{y}@2x.png', sub: 'abcd', max: 20, size: 512, sea: '#d4dadc', local: 'clean_bg.png' },
    terrain: { url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', sub: 'abc', max: 17, sea: '#97d2e3', local: 'relief_s.jpg' }
  };
  const ATTR = { osm: '© contributeurs <a data-href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', clean: '© contributeurs <a data-href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · © <a data-href="https://carto.com/attributions">CARTO</a>', terrain: 'Données © contributeurs <a data-href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, SRTM · Style © <a data-href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)' };
  const tileCache = new Map(); let tilesOk = true, tileFails = 0, tileLoads = 0;
  const T0 = 256 / WORLD_W;   // pixels de tuile par unité au niveau 0
  function tileUrl(st, z, x, y) { const t = TILES[st]; return t.url.replace('{s}', t.sub ? t.sub[(x + y) % t.sub.length] : '').replace('{z}', z).replace('{x}', x).replace('{y}', y); }
  function tileZoom(st, s) { const t = TILES[st]; const z = Math.round(Math.log2(s * dpr / T0 / ((t.size || 256) / 256)) - .15); return Math.max(0, Math.min(t.max, z)); }
  function getTile(st, z, x, y, load) {
    const url = tileUrl(st, z, x, y); let im = tileCache.get(url);
    if (im) { tileCache.delete(url); tileCache.set(url, im); return im; }
    if (!load) return null;
    im = new Image(); im.decoding = 'async';
    im.onload = () => { tileLoads++; tileFails = 0; tilesOk = true; needs = true; };
    im.onerror = () => { im.failed = true; if (++tileFails > 12 && !tileLoads) tilesOk = false; setTimeout(() => { if (tileCache.get(url) === im) tileCache.delete(url); }, 15000); };
    im.src = url; tileCache.set(url, im);
    if (tileCache.size > 700) { const k = tileCache.keys().next().value; const old = tileCache.get(k); old.src = ''; tileCache.delete(k); }
    return im;
  }
  const ready = (im) => im && im.complete && im.naturalWidth && !im.failed;
  function drawTile(im, st, z, x, y, g = ctx) {
    const span = WORLD_W / Math.pow(2, z);
    const p = toScreen(x * span, y * span), q = toScreen((x + 1) * span, (y + 1) * span);
    const x0 = Math.floor(p.x * dpr) / dpr, y0 = Math.floor(p.y * dpr) / dpr;
    g.drawImage(im, x0, y0, Math.ceil(q.x * dpr) / dpr - x0 + .5 / dpr, Math.ceil(q.y * dpr) / dpr - y0 + .5 / dpr);
  }
  function drawBase(sx, sy, sw, sh) {
    const t = TILES[mapStyle] || TILES.osm;
    ctx.save(); ctx.beginPath(); ctx.rect(sx, sy, sw, sh); ctx.clip();
    try { drawBaseIn(t, sx, sy, sw, sh); } finally { ctx.restore(); }
  }
  function drawBaseIn(t, sx, sy, sw, sh) {
    ctx.fillStyle = t.sea; ctx.fillRect(sx, sy, sw, sh);
    if (baseThumb) ctx.drawImage(baseThumb, sx, sy, sw, baseThumb.naturalHeight / baseThumb.naturalWidth * sw);   // fond hors-ligne (toujours dessous)
    if (!tilesOk && !(tileLoads === 0 && tileFails < 13)) return;
    const z = tileZoom(mapStyle, view.s), n = 1 << z, span = WORLD_W / n;
    const x0 = Math.max(0, Math.floor(view.x / span)), y0 = Math.max(0, Math.floor(view.y / span));
    const x1 = Math.min(n - 1, Math.floor((view.x + W / view.s) / span)), y1 = Math.min(Math.ceil(WORLD_H / span) - 1, Math.floor((view.y + H / view.s) / span));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 400) return;
    // tuiles parentes déjà chargées dessous (pas de trous pendant le chargement)
    const miss = [];
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const im = getTile(mapStyle, z, tx, ty, true);
      if (ready(im)) continue;
      miss.push([tx, ty]);
    }
    if (miss.length) {
      for (let dz = 1; dz <= 6 && z - dz >= 0; dz++) {
        const pz = z - dz, done = new Set();
        for (const [tx, ty] of miss) { const px = tx >> dz, py = ty >> dz, k = px + '_' + py; if (done.has(k)) continue; done.add(k); const im = getTile(mapStyle, pz, px, py, false); if (ready(im)) drawTile(im, mapStyle, pz, px, py); }
      }
    }
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) { const im = getTile(mapStyle, z, tx, ty, false); if (ready(im)) drawTile(im, mapStyle, z, tx, ty); }
  }
  let buf = null, bctx = null, polAlpha = 1;
  function drawLayer(name, wantBorders) {
    const L = layers[name];
    if (!L.chunks.size) return;
    const alpha = name === 'political' ? polA() : 1;
    // on dessine d'abord dans un tampon opaque puis on compose → pas de jointures visibles entre blocs
    if (!buf || buf.width !== cv.width || buf.height !== cv.height) { buf = document.createElement('canvas'); buf.width = cv.width; buf.height = cv.height; bctx = buf.getContext('2d'); }
    bctx.setTransform(1, 0, 0, 1, 0, 0); bctx.clearRect(0, 0, buf.width, buf.height);
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0); bctx.imageSmoothingEnabled = true;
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
    if (name === 'political' && wantBorders) computeBorders();
  }
  let eb = null, ebx = null, fb = null, fbx = null, bordersReady = false;
  // frontières : détection des changements de couleur sur la carte des pays (fait seulement à l'arrêt, puis réutilisé)
  function computeBorders() {
    if (!eb || eb.width !== buf.width || eb.height !== buf.height) {
      eb = document.createElement('canvas'); eb.width = buf.width; eb.height = buf.height; ebx = eb.getContext('2d');
      fb = document.createElement('canvas'); fb.width = buf.width; fb.height = buf.height; fbx = fb.getContext('2d');
    }
    const d = Math.max(1, Math.round(dpr));
    for (const [g, dx, dy] of [[ebx, d, 0], [fbx, 0, d]]) {
      g.globalCompositeOperation = 'copy'; g.drawImage(buf, 0, 0);
      g.globalCompositeOperation = 'difference'; g.drawImage(buf, dx, dy);
      // seulement entre deux pays : pas de trait le long des côtes ni des terres libres
      g.globalCompositeOperation = 'destination-in'; g.drawImage(buf, 0, 0); g.drawImage(buf, dx, dy);
    }
    ebx.globalCompositeOperation = 'source-over';
    ebx.globalCompositeOperation = 'lighter'; ebx.drawImage(fb, 0, 0);
    bordersReady = true;
  }
  function drawBorders() {
    if (!bordersReady) return;
    const d = Math.max(1, Math.round(dpr));
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    // halo blanc doux + trait gris foncé net (style carte officielle)
    if (view.s > 0.02) { ctx.filter = 'url(#edgeHalo) blur(' + Math.min(3, 1 + view.s) * dpr + 'px)'; ctx.globalAlpha = .7; ctx.drawImage(eb, 0, 0); }
    ctx.filter = 'url(#edgeF)'; ctx.globalAlpha = .8; ctx.drawImage(eb, 0, 0);
    if (view.s > 0.08) ctx.drawImage(eb, -d * .5, -d * .5);
    ctx.restore();
  }
  function drawGrid(sx, sy, sw, sh) {
    ctx.save();
    ctx.beginPath(); ctx.rect(sx, sy, sw, sh); ctx.clip();
    const stepDeg = view.s > 0.4 ? 1 : view.s > 0.12 ? 5 : 15;
    const line = (main, major) => { ctx.strokeStyle = main ? 'rgba(232,190,98,.75)' : major ? 'rgba(10,30,70,.28)' : 'rgba(10,30,70,.12)'; ctx.lineWidth = main ? 1.5 : 1; };
    for (let lon = -180; lon <= 180; lon += stepDeg) {
      const x = toScreen(xOfLon(lon), 0).x; line(lon === 0, lon % 15 === 0);
      ctx.beginPath(); ctx.moveTo(Math.round(x) + .5, sy); ctx.lineTo(Math.round(x) + .5, sy + sh); ctx.stroke();
    }
    for (let lat = -80; lat <= 85; lat += stepDeg) {
      const y = toScreen(0, yOfLat(lat)).y; line(lat === 0, lat % 15 === 0);
      ctx.beginPath(); ctx.moveTo(sx, Math.round(y) + .5); ctx.lineTo(sx + sw, Math.round(y) + .5); ctx.stroke();
    }
    ctx.font = '600 10.5px Inter'; ctx.fillStyle = 'rgba(6,20,50,.75)';
    for (let lon = -165; lon <= 180; lon += 15 * (view.s < 0.03 ? 2 : 1)) {
      const x = toScreen(xOfLon(lon), 0).x;
      if (x < 270 || x > W - 60) continue;
      ctx.fillText(Math.abs(lon) + '°' + (lon < 0 ? 'O' : lon > 0 ? 'E' : ''), x + 4, H - 64);
    }
    for (let lat = -75; lat <= 75; lat += 15) {
      const y = toScreen(0, yOfLat(lat)).y;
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
  // --- noms des pays (calculés depuis la vue d'ensemble du calque politique)
  let countryLabels = [], labelsTimer = null;
  function scheduleLabels() { clearTimeout(labelsTimer); labelsTimer = setTimeout(computeLabels, 1200); }
  function computeLabels() {
    const L = layers.political, w = L.ov.width, h = L.ov.height;
    const data = L.ovCtx.getImageData(0, 0, w, h).data;
    const list = cb.countries(); if (!list.length) { countryLabels = []; dirty(); return; }
    const rgb = list.map(c => [parseInt(c.color.slice(1, 3), 16), parseInt(c.color.slice(3, 5), 16), parseInt(c.color.slice(5, 7), 16)]);
    const cache = new Map(), acc = list.map(() => ({ n: 0, sx: 0, sy: 0, x0: 1e9, x1: -1, y0: 1e9, y1: -1 }));
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4; if (data[i + 3] < 200) continue;
      const key = data[i] << 16 | data[i + 1] << 8 | data[i + 2];
      let k = cache.get(key);
      if (k === undefined) { k = -1; let bd = 500; for (let j = 0; j < rgb.length; j++) { const dd = (rgb[j][0] - data[i]) ** 2 + (rgb[j][1] - data[i + 1]) ** 2 + (rgb[j][2] - data[i + 2]) ** 2; if (dd < bd) { bd = dd; k = j; } } cache.set(key, k); }
      if (k < 0) continue;
      const a = acc[k]; a.n++; a.sx += x; a.sy += y; if (x < a.x0) a.x0 = x; if (x > a.x1) a.x1 = x; if (y < a.y0) a.y0 = y; if (y > a.y1) a.y1 = y;
    }
    countryLabels = [];
    list.forEach((c, j) => {
      const a = acc[j]; if (a.n < 3) return;
      let cx = a.sx / a.n, cy = a.sy / a.n;
      const own = (x, y) => { const i = (Math.round(y) * w + Math.round(x)) * 4; return data[i + 3] > 200 && cache.get(data[i] << 16 | data[i + 1] << 8 | data[i + 2]) === j; };
      if (!own(cx, cy)) { let best = null; for (let r = 1; r < 80 && !best; r += 1) for (let t = 0; t < 24 && !best; t++) { const x = cx + Math.cos(t / 24 * 6.283) * r, y = cy + Math.sin(t / 24 * 6.283) * r; if (x >= 0 && y >= 0 && x < w && y < h && own(x, y)) best = [x, y]; } if (best) [cx, cy] = best; }
      const bw = (a.x1 - a.x0 + 1) * OVF, area = a.n * 4 * OVF * OVF;
      countryLabels.push({ name: c.name, color: c.color, x: cx * OVF, y: cy * OVF, size: Math.max(140, Math.min(1500, Math.sqrt(area) / Math.max(4, c.name.length) * 1.6)), bw });
    });
    dirty();
  }
  const OCEANS = [['OCÉAN ATLANTIQUE', -38, 28], ['OCÉAN PACIFIQUE', -140, 10], ['OCÉAN PACIFIQUE', 165, 15], ['OCÉAN INDIEN', 78, -12], ['MER MÉDITERRANÉE', 17, 35.2], ['OCÉAN ARCTIQUE', 40, 76], ['MER DU NORD', 3.5, 56], ['MER NOIRE', 34, 43.2], ['MER DE CHINE', 115, 14], ['OCÉAN AUSTRAL', 60, -52], ['MER BALTIQUE', 19.5, 57], ['GOLFE DU MEXIQUE', -90, 25], ['MER CASPIENNE', 51, 42], ['MER ROUGE', 38.5, 20.5], ['MER DU JAPON', 135, 40], ['MER DES CARAÏBES', -75, 15]];
  function darken(hex, k) { const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16); return `rgb(${r * k | 0},${g * k | 0},${b * k | 0})`; }
  function drawLabels() {
    ctx.save(); { const p0 = toScreen(0, 0); ctx.beginPath(); ctx.rect(p0.x, p0.y, WORLD_W * view.s, WORLD_H * view.s); ctx.clip(); }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const placed = [];
    for (const l of [...countryLabels].sort((a, b) => b.size - a.size)) {
      const p = toScreen(l.x, l.y); if (p.x < -400 || p.x > W + 400 || p.y < -100 || p.y > H + 100) continue;
      const fs = Math.max(9, Math.min(30, l.size * view.s)); const txt = l.name.toUpperCase();
      ctx.font = `700 ${fs}px Inter`; ctx.letterSpacing = (fs * .18) + 'px';
      const tw = ctx.measureText(txt).width; if (tw > l.bw * view.s * 1.6 && fs < 11) continue;
      const bx = [p.x - tw / 2 - 4, p.y - fs * .6, p.x + tw / 2 + 4, p.y + fs * .6];
      if (placed.some(q => bx[0] < q[2] && bx[2] > q[0] && bx[1] < q[3] && bx[3] > q[1])) continue; placed.push(bx);
      ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2.5, fs / 4); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.strokeText(txt, p.x, p.y);
      ctx.fillStyle = darken(l.color, .45); ctx.fillText(txt, p.x, p.y);
    }
    // mers et océans : après les pays, plus petits de loin, sans chevaucher
    for (const [name, lon, lat] of OCEANS) {
      const major = name.startsWith('OCÉAN');
      if (!major && view.s < 0.045) continue;
      if (view.s > 0.35) continue;
      const p = toScreen(xOfLon(lon), yOfLat(lat));
      if (p.x < -300 || p.x > W + 300 || p.y < -50 || p.y > H + 50) continue;
      const fs = Math.max(major ? 8.5 : 8, Math.min(major ? 17 : 14, (major ? 330 : 230) * view.s));
      ctx.font = `italic 500 ${fs}px Inter`; ctx.letterSpacing = (fs * .22) + 'px';
      const tw = ctx.measureText(name).width, bx = [p.x - tw / 2 - 6, p.y - fs * .7, p.x + tw / 2 + 6, p.y + fs * .7];
      if (placed.some(q => bx[0] < q[2] && bx[2] > q[0] && bx[1] < q[3] && bx[3] > q[1])) continue; placed.push(bx);
      ctx.fillStyle = mapStyle === 'terrain' ? 'rgba(30,70,120,.7)' : 'rgba(70,120,170,.8)'; ctx.fillText(name, p.x, p.y);
    }
    ctx.letterSpacing = '0px';
    ctx.restore();
  }
  // --- routes (vectorielles, droites ou courbes)
  const ROAD_STYLES = {
    autoroute: { w: 3.2, min: 1.5, max: 9, fill: '#ffd36b', casing: '#d8952c', minS: 0.018 },
    route: { w: 2.2, min: 1.1, max: 7, fill: '#ffffff', casing: '#c9c1b2', minS: 0.045 },
    chemin: { w: 1.3, min: .9, max: 4, fill: '#f4ead4', casing: '#b9a98a', dash: [3, 2.2], minS: 0.14 },
    rail: { w: 1.5, min: 1.1, max: 5, fill: '#7a7a80', casing: null, rail: true, minS: 0.035 }
  };
  function tracePath2(g, pts, curve) {
    g.beginPath(); const P = pts.map(q => toScreen(q[0], q[1]));
    g.moveTo(P[0].x, P[0].y);
    if (!curve || P.length < 3) { for (let i = 1; i < P.length; i++) g.lineTo(P[i].x, P[i].y); return; }
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[i - 1] || P[i], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2] || p2;
      g.bezierCurveTo(p1.x + (p2.x - p0.x) / 6, p1.y + (p2.y - p0.y) / 6, p2.x - (p3.x - p1.x) / 6, p2.y - (p3.y - p1.y) / 6, p2.x, p2.y);
    }
  }
  function drawRoads() {
    const roads = cb.roads(); if (!roads.length) return;
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const order = ['chemin', 'rail', 'route', 'autoroute'];
    for (const pass of ['casing', 'fill']) for (const type of order) {
      const st = ROAD_STYLES[type]; if (view.s < st.minS) continue;
      const w = Math.max(st.min, Math.min(st.max, st.w * view.s)), fade = Math.min(1, (view.s - st.minS) / (st.minS * .6) + .35); ctx.globalAlpha = fade;
      for (const r of roads) {
        if ((r.type || 'route') !== type || !r.pts || r.pts.length < 2) continue;
        if (pass === 'casing') { if (!st.casing) continue; ctx.strokeStyle = st.casing; ctx.lineWidth = w + Math.max(1, w * .35); ctx.setLineDash([]); tracePath2(ctx, r.pts, r.curve); ctx.stroke(); }
        else {
          ctx.strokeStyle = st.fill; ctx.lineWidth = w; ctx.setLineDash(st.dash ? st.dash.map(v => v * Math.max(1, w / 2)) : []); tracePath2(ctx, r.pts, r.curve); ctx.stroke();
          if (st.rail) { ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(.6, w * .42); ctx.setLineDash([w * 2.4, w * 2.4]); tracePath2(ctx, r.pts, r.curve); ctx.stroke(); }
          if (selRoad && r.id === selRoad.id) { ctx.strokeStyle = 'rgba(246,220,156,.8)'; ctx.lineWidth = w + 6; ctx.setLineDash([]); ctx.globalAlpha = .5; tracePath2(ctx, r.pts, r.curve); ctx.stroke(); ctx.globalAlpha = 1; }
        }
      }
    }
    ctx.setLineDash([]); ctx.globalAlpha = 1; ctx.restore();
  }
  let roadDraft = null, roadOpts = { type: 'route', curve: true }, selRoad = null;
  function finishRoad() { const d = roadDraft; roadDraft = null; dirty(); if (d && d.length >= 2) cb.roadDone(d, { ...roadOpts }); }
  function hitRoad(sx, sy) {
    let best = null, bd = 9;
    for (const r of cb.roads()) {
      if (!r.pts) continue;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const a = toScreen(r.pts[i][0], r.pts[i][1]), b = toScreen(r.pts[i + 1][0], r.pts[i + 1][1]);
        const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((sx - a.x) * dx + (sy - a.y) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(a.x + dx * t - sx, a.y + dy * t - sy); if (d < bd) { bd = d; best = r; }
      }
    }
    return best;
  }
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
      const r = isCap ? 7 : m.type === 'town' ? 3.5 : 5.5;
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.arc(p.x, p.y + 1, r + 1.5, 0, 7); ctx.fill();
      ctx.fillStyle = isCap ? '#fff' : col; ctx.strokeStyle = isCap ? '#333' : '#fff'; ctx.lineWidth = isCap ? 2 : 1.6;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.stroke();
      if (isCap) { ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(p.x, p.y, r * .45, 0, 7); ctx.fill(); }
      const icon = (MARKER_TYPES.find(t => t.id === m.type) || {}).icon;
      if (icon && r > 5 && !isCap) { ctx.fillStyle = '#fff'; ctx.font = `700 ${r * 1.25}px "Segoe UI Symbol", sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(icon, p.x, p.y + .5); }
      if (view.s > 0.035 || isCap) {
        ctx.font = `${isCap ? 700 : 600} ${isCap ? 13.5 : 12}px Inter`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.strokeText(m.name, p.x + r + 5, p.y);
        ctx.fillStyle = '#2a2a2e'; ctx.fillText(m.name, p.x + r + 5, p.y);
      }
    }
    ctx.restore();
  }
  // Rendu en deux étages :
  //  • « raster » à chaque image (fond, pays) : rapide ;
  //  • « dessus » (frontières, rivières, rues, bâtiments, noms…) : calculé seulement quand la vue est à l'arrêt,
  //    puis simplement étiré/déplacé pendant les glissements et zooms → plus de lag.
  let ovl = null, octx = null, ovlView = null, ovlKey = '', lastVk = '', lastMove = 0, ovlTimer = null, lastOvl = 0;
  // teinte des pays : pleine de loin, de plus en plus légère quand on zoome (on voit la carte détaillée, comme OSM)
  function polA() { const z = view.s; const k = z < .3 ? 1 : z < 3 ? 1 - .6 * (z - .3) / 2.7 : Math.max(.22, .4 - (z - 3) / 150); return polAlpha * k; }
  function drawDeepLand() {
    // très grand zoom : côtes nettes en vectoriel et couleurs à plat (comme OpenStreetMap)
    if (tilesOk || view.s < 1.5 || typeof Vec === 'undefined' || !Vec.ready) return;
    const a = Math.min(1, (view.s - 1.5) / 6);
    ctx.save(); ctx.globalAlpha = a; ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, -view.x * view.s * dpr, -view.y * view.s * dpr);
    const x1 = view.x + W / view.s, y1 = view.y + H / view.s;
    ctx.fillStyle = (TILES[mapStyle] || TILES.osm).sea; ctx.fillRect(Math.max(0, view.x), Math.max(0, view.y), Math.min(WORLD_W, x1) - Math.max(0, view.x), Math.min(WORLD_H, y1) - Math.max(0, view.y));
    Vec.drawLand(ctx, view.x, view.y, x1, y1, mapStyle === 'terrain' ? '#e4dcc4' : '#f2efe9', (TILES[mapStyle] || TILES.osm).sea);
    ctx.restore();
  }
  function renderOverlay() {
    if (!ovl || ovl.width !== cv.width || ovl.height !== cv.height) { ovl = document.createElement('canvas'); ovl.width = cv.width; ovl.height = cv.height; octx = ovl.getContext('2d'); }
    const main = ctx; ctx = octx;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, ovl.width, ovl.height); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const p = toScreen(0, 0), sw = WORLD_W * view.s, sh = WORLD_H * view.s;
    try {
      if (show.political && show.borders) drawBorders();
      ctx.save(); ctx.setTransform(dpr * view.s, 0, 0, dpr * view.s, -view.x * view.s * dpr, -view.y * view.s * dpr);
      ctx.beginPath(); ctx.rect(0, 0, WORLD_W, WORLD_H); ctx.clip();
      const bx = [view.x, view.y, view.x + W / view.s, view.y + H / view.s];
      if (show.rivers && !tilesOk && typeof Vec !== 'undefined' && Vec.ready) Vec.drawRivers(ctx, bx[0], bx[1], bx[2], bx[3], view.s, mapStyle === 'terrain' ? '#5f9dd3' : '#9cc9dc');
      if (show.roads && typeof OSM !== 'undefined') OSM.draw(ctx, bx, view.s, mapStyle);
      ctx.restore();
      if (show.roads) drawRoads();
      if (show.grid) drawGrid(p.x, p.y, sw, sh);
      if (show.timezones) drawTimezones(p.x, p.y, sw, sh);
      if (show.roads && typeof OSM !== 'undefined') OSM.drawLabels(ctx, view, W, H);
      if (show.labels) drawLabels();
      if (show.markers) drawMarkers();
    } finally { ctx = main; }
    ovlView = { x: view.x, y: view.y, s: view.s }; ovlDirty = false; lastOvl = performance.now();
  }
  function render() {
    if (!cv.width || !cv.height) return;
    frame++;
    const now = performance.now(), vk = view.x.toFixed(3) + ',' + view.y.toFixed(3) + ',' + view.s.toFixed(5);
    if (vk !== lastVk) { lastVk = vk; lastMove = now; }
    const moving = now - lastMove < 140 || !!zoomAnim || !!glide || !!panning;
    const redoOvl = !moving && (ovlKey !== vk || (ovlDirty && now - lastOvl > 180));
    if ((moving || ovlDirty || ovlKey !== vk) && !redoOvl) { clearTimeout(ovlTimer); ovlTimer = setTimeout(() => { needs = true; }, moving ? 160 : 200); }
    for (const k of thumbQueue) { const [l, key] = k.split('|'); const c = layers[l].chunks.get(key); if (c) refreshThumb(l, c); }
    thumbQueue.clear();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#04070f'; ctx.fillRect(0, 0, W, H);
    const p = toScreen(0, 0), sw = WORLD_W * view.s, sh = WORLD_H * view.s;
    if (view.s < 1) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 40; ctx.fillStyle = '#000'; ctx.fillRect(p.x, p.y, sw, sh); ctx.restore(); }
    ctx.imageSmoothingEnabled = true;
    drawBase(p.x, p.y, sw, sh);
    drawDeepLand();
    for (const n of ORDER) if (show[n]) drawLayer(n, redoOvl && n === 'political' && show.borders);
    // étage du dessus
    if (redoOvl) { renderOverlay(); ovlKey = vk; }
    if (ovl && ovlView) {
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (ovlKey === vk) ctx.drawImage(ovl, 0, 0);
      else { const k = view.s / ovlView.s; ctx.drawImage(ovl, (ovlView.x - view.x) * view.s * dpr, (ovlView.y - view.y) * view.s * dpr, ovl.width * k, ovl.height * k); }
      ctx.restore();
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.strokeStyle = 'rgba(232,190,98,.35)'; ctx.lineWidth = 1; ctx.strokeRect(p.x - .5, p.y - .5, sw + 1, sh + 1);
    if (roadDraft && roadDraft.length) {
      const pts = mouse.in ? roadDraft.concat([[mouse.wx, mouse.wy]]) : roadDraft;
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; tracePath2(ctx, pts, roadOpts.curve); ctx.stroke(); ctx.restore();
    }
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
    if (editHook && editHook.draw) { ctx.save(); editHook.draw(ctx, { toScreen, toWorld, view, W, H, mouse }); ctx.restore(); }
    if (mouse.in && ['brush', 'eraser', 'line'].includes(tool) && !panning && !editHook) {
      const r = Math.max(2, brush / 2 * view.s);
      ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(mouse.sx, mouse.sy, r, 0, 7); ctx.stroke();
      ctx.strokeStyle = tool === 'eraser' ? '#fff' : '#f6dc9c'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(mouse.sx, mouse.sy, r, 0, 7); ctx.stroke();
    }
    drawMinimap();
  }
  let mmBg = null, mmBgT = 0;
  function drawMinimap() {
    const w = mm.width, h = mm.height; if (!w) return;
    const now = performance.now();
    if (!mmBg || mmBg.width !== w || !mm.drawnOnce || (ovlDirty && now - mmBgT > 1500)) {
      mm.drawnOnce = true; mmBgT = now;
      if (!mmBg || mmBg.width !== w) { mmBg = document.createElement('canvas'); mmBg.width = w; mmBg.height = h; }
      const g = mmBg.getContext('2d'); g.clearRect(0, 0, w, h);
      g.fillStyle = (TILES[mapStyle] || TILES.osm).sea; g.fillRect(0, 0, w, h); if (baseThumb) g.drawImage(baseThumb, 0, 0, w, h);
      for (const n of ORDER) if (show[n] && layers[n].chunks.size) { g.globalAlpha = n === 'political' ? polAlpha : 1; g.drawImage(layers[n].ov, 0, 0, w, h); }
      g.globalAlpha = 1;
    }
    mmCtx.clearRect(0, 0, w, h); mmCtx.drawImage(mmBg, 0, 0);
    const k = w / WORLD_W;
    mmCtx.strokeStyle = '#f6dc9c'; mmCtx.lineWidth = 1.5; mmCtx.fillStyle = 'rgba(246,220,156,.12)';
    const rw = Math.max(3, W / view.s * k), rh = Math.max(3, H / view.s * k);
    mmCtx.fillRect(view.x * k, view.y * k, rw, rh); mmCtx.strokeRect(view.x * k, view.y * k, rw, rh);
  }
  function loop() { animate(); if (needs) { needs = false; render(); } requestAnimationFrame(loop); }

  // ---------- entrées ----------
  const loaded = { terrain: false, political: false, build: false };
  const canPaintLayer = () => perms.paint && perms.layers.includes(activeLayer) && (loaded[activeLayer] || (cb.notLoaded && cb.notLoaded(), false));
  function onDown(e) {
    cv.setPointerCapture(e.pointerId);
    const w = toWorld(e.offsetX, e.offsetY);
    if (editHook && e.button === 0 && !spaceDown && editHook.down(e, w) !== false) { needs = true; return; }
    if (pickHandler && e.button === 0) { const fn = pickHandler; fn({ x: w.x, y: w.y, political: readPixel('political', w.x, w.y) }); return; }
    if (e.button === 1 || e.button === 2 || tool === 'pan' || spaceDown) { glide = null; zoomAnim = null; panning = { sx: e.offsetX, sy: e.offsetY, vx: view.x, vy: view.y, lx: e.offsetX, ly: e.offsetY, t: performance.now(), mvx: 0, mvy: 0 }; cv.style.cursor = 'grabbing'; return; }
    if (w.x < 0 || w.y < 0 || w.x > WORLD_W || w.y > WORLD_H) return;
    if (tool === 'road') {
      if (!cb.canRoad()) return cb.denied && cb.denied();
      if (!roadDraft) roadDraft = [];
      if (e.detail >= 2 && roadDraft.length >= 2) return finishRoad();
      const prev = roadDraft[roadDraft.length - 1], err = cb.roadCheck(prev ? { x: prev[0], y: prev[1] } : null, w);
      if (err) { cb.roadErr(err, w); return; }
      roadDraft.push([Math.round(w.x), Math.round(w.y)]); dirty(); return;
    }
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
      poly.push(w); dirty();
    } else if (tool === 'marker' || tool === 'text') {
      const hit = hitMarker(e.offsetX, e.offsetY);
      if (hit) cb.marker(w, hit); else (tool === 'marker' ? cb.marker : cb.text)(w, null);
    } else if (tool === 'picker') {
      const c = readPixel(activeLayer, w.x, w.y); if (c) cb.pick(c, activeLayer);
    } else if (tool === 'info') {
      const hit = hitMarker(e.offsetX, e.offsetY);
      const road = hit ? null : hitRoad(e.offsetX, e.offsetY);
      selRoad = road; dirty();
      if (road) return cb.roadInfo(road);
      cb.info({ x: w.x, y: w.y, political: readPixel('political', w.x, w.y), terrain: readPixel('terrain', w.x, w.y), marker: hit });
    }
  }
  function onMove(e) {
    mouse.sx = e.offsetX; mouse.sy = e.offsetY; mouse.in = true;
    const w = toWorld(e.offsetX, e.offsetY); mouse.wx = w.x; mouse.wy = w.y;
    cb.hover(w, view.s);
    if (editHook && !panning && editHook.move(e, w)) { needs = true; return; }
    if (panning) {
      view.x = panning.vx - (e.offsetX - panning.sx) / view.s; view.y = panning.vy - (e.offsetY - panning.sy) / view.s; clampView();
      const t = performance.now(), dt = Math.max(1, t - panning.t); panning.mvx = (e.offsetX - panning.lx) / dt * 16; panning.mvy = (e.offsetY - panning.ly) / dt * 16; panning.lx = e.offsetX; panning.ly = e.offsetY; panning.t = t;
    }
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
  function onUp(e) {
    if (editHook && !panning && e && editHook.up && editHook.up(e, toWorld(e.offsetX, e.offsetY))) { needs = true; return; }
    if (panning) { if (performance.now() - panning.t < 80 && Math.hypot(panning.mvx, panning.mvy) > 2) glide = { vx: panning.mvx, vy: panning.mvy }; panning = null; updateCursor(); }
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
    if (editHook) { cv.style.cursor = spaceDown ? 'grab' : (editHook.cursor ? editHook.cursor() : 'default'); return; }
    cv.style.cursor = tool === 'pan' || spaceDown ? 'grab' : ['brush', 'eraser', 'line'].includes(tool) ? 'none' : tool === 'picker' ? 'copy' : tool === 'text' ? 'text' : 'crosshair';
    if (tool === 'poly' || tool === 'road' || pickHandler) cv.style.cursor = 'crosshair';
  }
  function resize() {
    dpr = window.devicePixelRatio || 1;
    const r = cv.getBoundingClientRect(); const first = !W;
    W = r.width; H = r.height; cv.width = W * dpr; cv.height = H * dpr;
    if (first && W) fit();
    dirty();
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
        if (c && c.broken) continue;
        if (c && c.canvas) { if (isEmpty(c)) { if (c.fresh || !loaded[layer]) continue; removeChunk(layer, c); } else data = c.canvas.toDataURL('image/png'); }
        else if (c) data = c.blob;
        try { await cb.upload(layer, key, data); if (c) { c.fresh = false; c.localT = 0; } } catch (e) { console.error(e); dirtySave.add(k); }
      }
      cb.synced(dirtySave.size);
    });
  }
  // un bloc modifié par un autre joueur arrive
  function applyRemote(layer, key, url, force, tries = 0) {
    if (!layers[layer]) return;
    let im = null, dec = Promise.resolve();
    if (url) dec = loadImg(url).then(x => { im = x; });
    dec.then(() => queue(async () => {
      const [cx, cy] = key.split('_').map(Number);
      if (!url) { const c = layers[layer].chunks.get(key); if (c) removeChunk(layer, c); dirty(); return; }
      let c = layers[layer].chunks.get(key);
      if (!im) {
        // image illisible pour l'instant : on garde quand même la donnée, elle sera relue au zoom
        console.warn('bloc non décodé', layer, key);
        if (!c) { const thumb = document.createElement('canvas'); thumb.width = thumb.height = TS; c = { key, cx, cy, layer, canvas: null, ctx: null, blob: url, thumb, tctx: thumb.getContext('2d'), last: 0 }; layers[layer].chunks.set(key, c); }
        else if (!c.canvas) c.blob = url;
        if (tries < 6) setTimeout(() => applyRemote(layer, key, url, force, tries + 1), 1500 * (tries + 1) + Math.random() * 1500);
        return;
      }
      if (!c) {
        const thumb = document.createElement('canvas'); thumb.width = thumb.height = TS;
        c = { key, cx, cy, layer, canvas: null, ctx: null, blob: url, thumb, tctx: thumb.getContext('2d'), last: 0 };
        layers[layer].chunks.set(key, c);
      }
      if (!force && c.canvas && c.fresh && (dirtySave.has(layer + '|' + key) || c.pinned || c.localT)) {
        // notre trait a été posé sur un bloc pas encore reçu : on glisse le bloc du serveur dessous
        c.ctx.save(); c.ctx.globalCompositeOperation = 'destination-over'; c.ctx.drawImage(im, 0, 0); c.ctx.restore();
        c.fresh = false; c.broken = false; dirtySave.add(layer + '|' + key); scheduleSync();
        refreshThumb(layer, c); dirty(); remoteCount++; return;
      }
      c.fresh = false; c.broken = false;
      if (c.canvas) { c.ctx.clearRect(0, 0, CH, CH); c.ctx.drawImage(im, 0, 0); } else c.blob = url;
      c.tctx.clearRect(0, 0, TS, TS); c.tctx.drawImage(im, 0, 0, TS, TS);
      const o = CH / OVF; layers[layer].ovCtx.clearRect(cx * o, cy * o, o, o); layers[layer].ovCtx.drawImage(im, cx * o, cy * o, o, o);
      dirty(); remoteCount++; if (layer === 'political') scheduleLabels();
    }));
  }
  let remoteCount = 0;
  function loadThumb() { if (!base) return; const im = new Image(); im.src = `${base.root}/${(TILES[mapStyle] || TILES.osm).local}`; im.onload = () => { baseThumb = im; dirty(); mm.drawnOnce = false; }; }
  let reliefImg = null;
  function relief() { if (!reliefImg && base) reliefImg = new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `${base.root}/relief.webp`; }); return reliefImg || Promise.resolve(null); }
  function updateAttr() { const el = document.getElementById('mapAttr'); if (el) el.innerHTML = ATTR[mapStyle] || ATTR.osm; }
  async function loadBase() { if (window.orealis && window.orealis.mapInfo) base = await window.orealis.mapInfo(); loadThumb(); updateAttr(); dirty(); }
  // rendu d'une région (pour le champ de bataille)
  async function renderRegion(g, x, y, w, h, cw, ch, opts = {}) {
    const s = cw / w, st = opts.style || mapStyle;
    g.imageSmoothingEnabled = !opts.nearest;
    if (!opts.noBase) {
      const sea = st === 'terrain' ? '#86b9e0' : (TILES[st] || TILES.osm).sea;
      g.fillStyle = sea; g.fillRect(0, 0, cw, ch);
      if (st === 'terrain') {
        const im = await relief();
        if (im) { const k = im.naturalWidth / WORLD_W; g.drawImage(im, x * k, y * k, w * k, h * k, 0, 0, cw, ch); }
      } else if (typeof Vec !== 'undefined' && Vec.ready) {
        g.save(); g.setTransform(s, 0, 0, s, -x * s, -y * s); Vec.drawLand(g, x, y, x + w, y + h, st === 'clean' ? '#f5f3ef' : '#f2efe9', sea); g.restore();
      }
    }
    for (const n of ORDER) {
      if (opts.skip && opts.skip.includes(n)) continue;
      if (opts.only && !opts.only.includes(n)) continue;
      g.globalAlpha = n === 'political' ? (opts.polAlpha ?? 0.55) : 1;
      for (const [cx, cy] of chunksForBox(x, y, x + w, y + h)) {
        const c = layers[n].chunks.get(cx + '_' + cy); if (!c) continue;
        if (!c.canvas) await ensure(c);
        g.drawImage(c.canvas || c.thumb, (cx * CH - x) * s, (cy * CH - y) * s, CH * s + (opts.nearest ? 0 : 1), CH * s + (opts.nearest ? 0 : 1));
      }
    }
    g.globalAlpha = 1;
  }
  // repeint des cases conquises (batailles) sur le calque politique
  function paintCells(cells, cs) {
    return queue(async () => {
      const byChunk = new Map(), r = cs * .78;
      for (const c of cells) for (const [cx, cy] of chunksForBox(c.x - r, c.y - r, c.x + r, c.y + r)) { const k = cx + '_' + cy; if (!byChunk.has(k)) byChunk.set(k, []); byChunk.get(k).push(c); }
      for (const [k, list] of byChunk) {
        const [cx, cy] = k.split('_').map(Number);
        let ch = chunk('political', cx, cy, false);
        if (ch && !ch.canvas) await ensure(ch);
        if (!ch) ch = chunk('political', cx, cy, true);
        const gg = ch.ctx; gg.save(); gg.translate(-cx * CH, -cy * CH);
        for (const atop of [true, false]) {
          gg.globalCompositeOperation = atop ? 'source-atop' : 'source-over';
          for (const c of list) { if (c.atop !== atop) continue; gg.fillStyle = c.color; gg.beginPath(); gg.arc(c.x, c.y, r, 0, Math.PI * 2); gg.fill(); }
        }
        gg.restore();
        refreshThumb('political', ch); dirtySave.add('political|' + k);
      }
      dirty(); scheduleSync(); scheduleLabels();
    });
  }
  function basePixelIsWater(r, g, b) { return b > 200 && r < 90 && g > 120 && g < 210; }

  return {
    init(canvas, minimap) {
      cv = canvas; ctx = cv.getContext('2d'); mm = minimap; mmCtx = mm.getContext('2d');
      cv.addEventListener('pointerdown', onDown); cv.addEventListener('pointermove', onMove);
      cv.addEventListener('pointerup', onUp); cv.addEventListener('pointercancel', onUp);
      cv.addEventListener('pointerleave', () => { mouse.in = false; needs = true; });
      cv.addEventListener('contextmenu', e => e.preventDefault());
      cv.addEventListener('wheel', e => { e.preventDefault(); smoothZoom(e.offsetX, e.offsetY, Math.pow(1.0022, -e.deltaY)); }, { passive: false });
      cv.addEventListener('dblclick', e => { if (tool === 'pan' && !editHook) smoothZoom(e.offsetX, e.offsetY, 2); });
      const mmMove = e => { if (e.buttons !== 1) return; const k = WORLD_W / mm.clientWidth; const wx = e.offsetX * k, wy = e.offsetY * k; view.x = wx - W / view.s / 2; view.y = wy - H / view.s / 2; clampView(); needs = true; };
      mm.addEventListener('pointerdown', e => { mm.setPointerCapture(e.pointerId); mmMove(e); }); mm.addEventListener('pointermove', mmMove);
      window.addEventListener('resize', resize);
      window.addEventListener('keydown', e => { if (e.code === 'Space' && !e.repeat && document.activeElement === document.body) { spaceDown = true; updateCursor(); } });
      window.addEventListener('keyup', e => { if (e.code === 'Space') { spaceDown = false; updateCursor(); } });
      resize(); loop();
    },
    resize, fit, undo, redo, flush, loadBase, applyRemote, renderRegion, basePixelIsWater, paintCells,
    remoteCount: () => remoteCount,
    setLoaded(l) { loaded[l] = true; },
    isLoaded: (l) => !!loaded[l],
    politicalAt(x, y) { return readPixel('political', x, y); },
    // oublie tout l'état local d'un calque (avant un rechargement complet depuis le serveur)
    resetLayer(layer) {
      return queue(async () => {
        for (const k of [...dirtySave]) if (k.startsWith(layer + '|')) dirtySave.delete(k);
        for (const c of [...layers[layer].chunks.values()]) removeChunk(layer, c);
        layers[layer].ovCtx.clearRect(0, 0, layers[layer].ov.width, layers[layer].ov.height);
        undoStack = undoStack.filter(e => e.layer !== layer); redoStack = redoStack.filter(e => e.layer !== layer);
        dirty(); mm.drawnOnce = false;
      });
    },
    dropPending(layer) { for (const k of [...dirtySave]) if (k.startsWith(layer + '|')) dirtySave.delete(k); },
    setPolAlpha(v) { polAlpha = v; dirty(); },
    on(name, fn) { cb[name] = fn; },
    setTool(t) { if (t !== 'poly') poly = null; tool = t; updateCursor(); dirty(); },
    finishPoly, cancelPoly() { poly = null; dirty(); }, fillPolygon,
    setPolyHandler(fn) { polyHandler = fn; poly = null; dirty(); },
    getTool: () => tool,
    setLayer(l) { activeLayer = l; },
    getLayer: () => activeLayer,
    setBrush(v) { brush = v; needs = true; }, setOpacity(v) { opacity = v; }, setSoft(v) { soft = v; },
    setColor(c) { color = c; }, getColor: () => color,
    setShow(k, v) { show[k] = v; dirty(); }, getShow: () => ({ ...show }),
    setPerms(p) { perms = p; },
    zoomBy(f) { smoothZoom(W / 2, H / 2, f); },
    setStyle(st) { mapStyle = TILES[st] ? st : 'osm'; mm.drawnOnce = false; tilesOk = true; tileFails = 0; loadThumb(); updateAttr(); dirty(); },
    tilesOnline: () => tilesOk && tileLoads > 0,
    getStyle: () => mapStyle,
    setPickHandler(fn) { pickHandler = fn; updateCursor(); },
    setRoadOpts(o) { Object.assign(roadOpts, o); dirty(); }, getRoadOpts: () => ({ ...roadOpts }),
    finishRoad, cancelRoad() { roadDraft = null; dirty(); }, roadActive: () => !!roadDraft,
    clearRoadSel() { selRoad = null; dirty(); },
    scheduleLabels, baseInfo: () => base,
    overview(layer) { return layers[layer].ov; },
    centerOn(x, y, s) { if (s) view.s = s; view.x = x - W / 2 / view.s; view.y = y - H / 2 / view.s; clampView(); needs = true; },
    refresh() { dirty(); },
    setEditHook(h) { editHook = h; updateCursor(); dirty(); },
    redraw() { needs = true; },
    cursor() { updateCursor(); },
    toWorld, toScreen,
    get maxZoom() { return MAX_S; },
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
