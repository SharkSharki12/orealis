import sys
p = sys.argv[1]
s = open(p).read()
def rep(a, b, cnt=1):
    global s
    assert a in s, a[:90]
    s = s.replace(a, b, cnt)

rep("""  function zoomAt(sx, sy, f) {
    const w = toWorld(sx, sy);
    view.s = Math.max(minS, Math.min(24, view.s * f));
    view.x = w.x - sx / view.s; view.y = w.y - sy / view.s;
    clampView(); needs = true;
  }""", """  function zoomAt(sx, sy, f) {
    const w = toWorld(sx, sy);
    view.s = Math.max(minS, Math.min(24, view.s * f));
    view.x = w.x - sx / view.s; view.y = w.y - sy / view.s;
    clampView(); needs = true;
  }
  // zoom animé (comme une carte en ligne) et glisse après un déplacement
  let zoomAnim = null, glide = null;
  function smoothZoom(sx, sy, f) {
    const target = Math.max(minS, Math.min(24, (zoomAnim ? zoomAnim.target : view.s) * f));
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
  }""")

rep("""    ctx.fillStyle = '#0094ff'; ctx.fillRect(sx, sy, sw, sh);
    if (!base) return;
    const z = Math.max(0, Math.min(base.maxZoom, base.maxZoom + Math.ceil(Math.log2(view.s))));
    const f = Math.pow(2, z - base.maxZoom), span = base.tileSize / f; // pixels-monde par tuile""", """    ctx.fillStyle = mapStyle === 'terrain' ? '#86b9e0' : '#aad4f4'; ctx.fillRect(sx, sy, sw, sh);
    if (!base) return;
    // niveau inférieur déjà chargé dessous pour éviter les trous pendant le chargement
    drawBaseLevel(Math.max(0, Math.min(base.maxZoom, base.maxZoom + Math.ceil(Math.log2(view.s)) - 2)), true);
    drawBaseLevel(Math.max(0, Math.min(base.maxZoom, base.maxZoom + Math.ceil(Math.log2(view.s)))), false);
  }
  function drawBaseLevel(z, cachedOnly) {
    const f = Math.pow(2, z - base.maxZoom), span = base.tileSize / f; // pixels-monde par tuile""")
rep("""      const url = `${base.root}/${z}/${ty}/${tx}.png`;
      let im = baseCache.get(url);
      if (!im) { im""", """      const url = `${base.root}/${mapStyle}/${z}/${ty}/${tx}.${base.ext || 'png'}`;
      let im = baseCache.get(url);
      if (!im && cachedOnly) continue;
      if (!im) { im""")
rep("if (baseCache.size > 600) baseCache.delete(baseCache.keys().next().value); }", "if (baseCache.size > 900) baseCache.delete(baseCache.keys().next().value); }")
rep("if (im.complete && im.naturalWidth) { const p = toScreen(tx * span, ty * span); ctx.drawImage(im, p.x, p.y, im.naturalWidth / f * view.s, im.naturalHeight / f * view.s); }",
    "if (im.complete && im.naturalWidth) { const p = toScreen(tx * span, ty * span), q = toScreen(tx * span + im.naturalWidth / f, ty * span + im.naturalHeight / f); ctx.drawImage(im, Math.floor(p.x), Math.floor(p.y), Math.ceil(q.x) - Math.floor(p.x) + .5, Math.ceil(q.y) - Math.floor(p.y) + .5); }")
rep("  let base = null, baseThumb = null; const baseCache = new Map();", "  let base = null, baseThumb = null, mapStyle = 'light'; const baseCache = new Map();")

rep("""    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha; ctx.drawImage(buf, 0, 0); ctx.restore();
  }""", """    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha; ctx.drawImage(buf, 0, 0); ctx.restore();
    if (name === 'political' && show.borders) drawBorders();
  }
  let eb = null, ebx = null, fb = null, fbx = null;
  function drawBorders() {
    if (!eb || eb.width !== buf.width || eb.height !== buf.height) {
      eb = document.createElement('canvas'); eb.width = buf.width; eb.height = buf.height; ebx = eb.getContext('2d');
      fb = document.createElement('canvas'); fb.width = buf.width; fb.height = buf.height; fbx = fb.getContext('2d');
    }
    const d = Math.max(1, Math.round(dpr));
    for (const [g, dx, dy] of [[ebx, d, 0], [fbx, 0, d]]) {
      g.globalCompositeOperation = 'copy'; g.drawImage(buf, 0, 0);
      g.globalCompositeOperation = 'difference'; g.drawImage(buf, dx, dy);
    }
    ebx.globalCompositeOperation = 'lighter'; ebx.drawImage(fb, 0, 0);
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = 'url(#edgeF)'; ctx.globalAlpha = mapStyle === 'terrain' ? .9 : .75; ctx.drawImage(eb, 0, 0);
    if (view.s > 0.08) ctx.drawImage(eb, -d * .5, -d * .5);
    ctx.restore();
  }""")

rep("""  function drawMarkers() {""", r"""  // --- noms des pays (calculés depuis la vue d'ensemble du calque politique)
  let countryLabels = [], labelsTimer = null;
  function scheduleLabels() { clearTimeout(labelsTimer); labelsTimer = setTimeout(computeLabels, 1200); }
  function computeLabels() {
    const L = layers.political, w = L.ov.width, h = L.ov.height;
    const data = L.ovCtx.getImageData(0, 0, w, h).data;
    const list = cb.countries(); if (!list.length) { countryLabels = []; needs = true; return; }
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
    needs = true;
  }
  const OCEANS = [['OCÉAN ATLANTIQUE', -38, 28], ['OCÉAN PACIFIQUE', -140, 10], ['OCÉAN PACIFIQUE', 165, 15], ['OCÉAN INDIEN', 78, -12], ['MER MÉDITERRANÉE', 17, 35.2], ['OCÉAN ARCTIQUE', 40, 76], ['MER DU NORD', 3.5, 56], ['MER NOIRE', 34, 43.2], ['MER DE CHINE', 115, 14], ['OCÉAN AUSTRAL', 60, -52], ['MER BALTIQUE', 19.5, 57], ['GOLFE DU MEXIQUE', -90, 25], ['MER CASPIENNE', 51, 42], ['MER ROUGE', 38.5, 20.5], ['MER DU JAPON', 135, 40], ['MER DES CARAÏBES', -75, 15]];
  function darken(hex, k) { const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16); return `rgb(${r * k | 0},${g * k | 0},${b * k | 0})`; }
  function drawLabels() {
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const [name, lon, lat] of OCEANS) {
      const side = lon < -25 ? 'am' : 'eur'; const p = toScreen(xOfLon(lon, side), yOfLat(lat, side));
      const fs = Math.max(9, Math.min(22, 900 * view.s)); if (view.s > 0.35 || p.x < -300 || p.x > W + 300 || p.y < -50 || p.y > H + 50) continue;
      ctx.font = `italic 500 ${fs}px Inter`; ctx.letterSpacing = (fs * .25) + 'px';
      ctx.fillStyle = mapStyle === 'terrain' ? 'rgba(30,70,120,.75)' : 'rgba(70,120,170,.85)'; ctx.fillText(name, p.x, p.y);
    }
    for (const l of countryLabels) {
      const p = toScreen(l.x, l.y); if (p.x < -400 || p.x > W + 400 || p.y < -100 || p.y > H + 100) continue;
      const fs = Math.max(9, Math.min(30, l.size * view.s)); const txt = l.name.toUpperCase();
      ctx.font = `700 ${fs}px Inter`; ctx.letterSpacing = (fs * .18) + 'px';
      const tw = ctx.measureText(txt).width; if (tw > l.bw * view.s * 1.6 && fs < 11) continue;
      ctx.lineJoin = 'round'; ctx.lineWidth = Math.max(2.5, fs / 4); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.strokeText(txt, p.x, p.y);
      ctx.fillStyle = darken(l.color, .45); ctx.fillText(txt, p.x, p.y);
    }
    ctx.letterSpacing = '0px';
    ctx.restore();
  }
  // --- routes (vectorielles, droites ou courbes)
  const ROAD_STYLES = {
    autoroute: { w: 70, min: 2.2, max: 15, fill: '#fbd277', casing: '#d99a33', minS: 0 },
    route: { w: 45, min: 1.6, max: 11, fill: '#ffffff', casing: '#b9b2a4', minS: 0.012 },
    chemin: { w: 24, min: 1, max: 6, fill: '#d9c7a6', casing: null, dash: [4, 3], minS: 0.035 },
    rail: { w: 30, min: 1.5, max: 8, fill: '#6f6f6f', casing: null, rail: true, minS: 0.01 }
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
      const w = Math.max(st.min, Math.min(st.max, st.w * view.s));
      for (const r of roads) {
        if ((r.type || 'route') !== type || !r.pts || r.pts.length < 2) continue;
        if (pass === 'casing') { if (!st.casing) continue; ctx.strokeStyle = st.casing; ctx.lineWidth = w + 2; ctx.setLineDash([]); tracePath2(ctx, r.pts, r.curve); ctx.stroke(); }
        else {
          ctx.strokeStyle = st.fill; ctx.lineWidth = w; ctx.setLineDash(st.dash ? st.dash.map(v => v * Math.max(1, w / 2)) : []); tracePath2(ctx, r.pts, r.curve); ctx.stroke();
          if (st.rail) { ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, w * .45); ctx.setLineDash([w * 2.2, w * 2.2]); tracePath2(ctx, r.pts, r.curve); ctx.stroke(); }
          if (selRoad && r.id === selRoad.id) { ctx.strokeStyle = 'rgba(246,220,156,.8)'; ctx.lineWidth = w + 6; ctx.setLineDash([]); ctx.globalAlpha = .5; tracePath2(ctx, r.pts, r.curve); ctx.stroke(); ctx.globalAlpha = 1; }
        }
      }
    }
    ctx.setLineDash([]); ctx.restore();
  }
  let roadDraft = null, roadOpts = { type: 'route', curve: true }, selRoad = null;
  function finishRoad() { const d = roadDraft; roadDraft = null; needs = true; if (d && d.length >= 2) cb.roadDone(d, { ...roadOpts }); }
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
  function drawMarkers() {""")

rep("""      const r = isCap ? 9 : m.type === 'town' ? 4.5 : 7;
      ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.beginPath(); ctx.arc(p.x, p.y + 1.5, r + 2, 0, 7); ctx.fill();
      ctx.fillStyle = col; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.stroke();""", """      const r = isCap ? 7 : m.type === 'town' ? 3.5 : 5.5;
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.arc(p.x, p.y + 1, r + 1.5, 0, 7); ctx.fill();
      ctx.fillStyle = isCap ? '#fff' : col; ctx.strokeStyle = isCap ? '#333' : '#fff'; ctx.lineWidth = isCap ? 2 : 1.6;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 7); ctx.fill(); ctx.stroke();
      if (isCap) { ctx.fillStyle = '#333'; ctx.beginPath(); ctx.arc(p.x, p.y, r * .45, 0, 7); ctx.fill(); }""")
rep("""      if (icon && r > 5) {""", """      if (icon && r > 5 && !isCap) {""")
rep("""        ctx.font = `${isCap ? 700 : 600} ${isCap ? 13 : 11.5}px Inter`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(6,11,24,.85)'; ctx.strokeText(m.name, p.x + r + 5, p.y);
        ctx.fillStyle = '#fff'; ctx.fillText(m.name, p.x + r + 5, p.y);""", """        ctx.font = `${isCap ? 700 : 600} ${isCap ? 13.5 : 12}px Inter`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round'; ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,255,255,.92)'; ctx.strokeText(m.name, p.x + r + 5, p.y);
        ctx.fillStyle = '#2a2a2e'; ctx.fillText(m.name, p.x + r + 5, p.y);""")

rep("""    for (const n of ORDER) if (show[n]) drawLayer(n);
    ctx.imageSmoothingEnabled = true;
    if (show.grid) drawGrid(p.x, p.y, sw, sh);
    if (show.timezones) drawTimezones(p.x, p.y, sw, sh);
    if (show.markers) drawMarkers();""", """    for (const n of ORDER) if (show[n]) drawLayer(n);
    ctx.imageSmoothingEnabled = true;
    if (show.roads) drawRoads();
    if (show.grid) drawGrid(p.x, p.y, sw, sh);
    if (show.timezones) drawTimezones(p.x, p.y, sw, sh);
    if (show.labels) drawLabels();
    if (show.markers) drawMarkers();
    if (roadDraft && roadDraft.length) {
      const pts = mouse.in ? roadDraft.concat([[mouse.wx, mouse.wy]]) : roadDraft;
      const st = ROAD_STYLES[roadOpts.type]; const w = Math.max(st.min, Math.min(st.max, st.w * view.s));
      ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalAlpha = .85;
      if (st.casing) { ctx.strokeStyle = st.casing; ctx.lineWidth = w + 2; tracePath2(ctx, pts, roadOpts.curve); ctx.stroke(); }
      ctx.strokeStyle = st.fill; ctx.lineWidth = w; tracePath2(ctx, pts, roadOpts.curve); ctx.stroke();
      ctx.globalAlpha = 1; for (const q of roadDraft) { const a = toScreen(q[0], q[1]); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#333'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(a.x, a.y, 4, 0, 7); ctx.fill(); ctx.stroke(); }
      ctx.restore();
    }""")
rep("""    ctx.strokeStyle = 'rgba(232,190,98,.6)'; ctx.lineWidth = 1.5; ctx.strokeRect(p.x - .75, p.y - .75, sw + 1.5, sh + 1.5);""", """    ctx.strokeStyle = 'rgba(232,190,98,.35)'; ctx.lineWidth = 1; ctx.strokeRect(p.x - .5, p.y - .5, sw + 1, sh + 1);""")
rep("function loop() { if (needs) { needs = false; render(); } requestAnimationFrame(loop); }", "function loop() { animate(); if (needs) { needs = false; render(); } requestAnimationFrame(loop); }")
rep("    mmCtx.fillStyle = '#0094ff'; mmCtx.fillRect(0, 0, w, h); if (baseThumb) mmCtx.drawImage(baseThumb, 0, 0, w, h);", "    mmCtx.fillStyle = '#aad4f4'; mmCtx.fillRect(0, 0, w, h); if (baseThumb) mmCtx.drawImage(baseThumb, 0, 0, w, h);")

rep("""    if (e.button === 1 || e.button === 2 || tool === 'pan' || spaceDown) { panning = { sx: e.offsetX, sy: e.offsetY, vx: view.x, vy: view.y }; cv.style.cursor = 'grabbing'; return; }
    if (w.x < 0 || w.y < 0 || w.x > WORLD_W || w.y > WORLD_H) return;""", """    if (pickHandler && e.button === 0) { const fn = pickHandler; fn({ x: w.x, y: w.y, political: readPixel('political', w.x, w.y) }); return; }
    if (e.button === 1 || e.button === 2 || tool === 'pan' || spaceDown) { glide = null; zoomAnim = null; panning = { sx: e.offsetX, sy: e.offsetY, vx: view.x, vy: view.y, lx: e.offsetX, ly: e.offsetY, t: performance.now(), mvx: 0, mvy: 0 }; cv.style.cursor = 'grabbing'; return; }
    if (w.x < 0 || w.y < 0 || w.x > WORLD_W || w.y > WORLD_H) return;
    if (tool === 'road') {
      if (!cb.canRoad()) return cb.denied && cb.denied();
      if (!roadDraft) roadDraft = [];
      if (e.detail >= 2 && roadDraft.length >= 2) return finishRoad();
      roadDraft.push([Math.round(w.x), Math.round(w.y)]); needs = true; return;
    }""")
rep("""    } else if (tool === 'info') {
      const hit = hitMarker(e.offsetX, e.offsetY);
      cb.info({""", """    } else if (tool === 'info') {
      const hit = hitMarker(e.offsetX, e.offsetY);
      const road = hit ? null : hitRoad(e.offsetX, e.offsetY);
      selRoad = road; needs = true;
      if (road) return cb.roadInfo(road);
      cb.info({""")
rep("""    if (panning) { view.x = panning.vx - (e.offsetX - panning.sx) / view.s; view.y = panning.vy - (e.offsetY - panning.sy) / view.s; clampView(); }""", """    if (panning) {
      view.x = panning.vx - (e.offsetX - panning.sx) / view.s; view.y = panning.vy - (e.offsetY - panning.sy) / view.s; clampView();
      const t = performance.now(), dt = Math.max(1, t - panning.t); panning.mvx = (e.offsetX - panning.lx) / dt * 16; panning.mvy = (e.offsetY - panning.ly) / dt * 16; panning.lx = e.offsetX; panning.ly = e.offsetY; panning.t = t;
    }""")
rep("""    if (panning) { panning = null; updateCursor(); }""", """    if (panning) { if (performance.now() - panning.t < 80 && Math.hypot(panning.mvx, panning.mvy) > 2) glide = { vx: panning.mvx, vy: panning.mvy }; panning = null; updateCursor(); }""")
rep("""cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.pow(1.0018, -e.deltaY)); }, { passive: false });""", """cv.addEventListener('wheel', e => { e.preventDefault(); smoothZoom(e.offsetX, e.offsetY, Math.pow(1.0022, -e.deltaY)); }, { passive: false });
      cv.addEventListener('dblclick', e => { if (tool === 'pan') smoothZoom(e.offsetX, e.offsetY, 2); });""")
rep("    zoomBy(f) { zoomAt(W / 2, H / 2, f); },", """    zoomBy(f) { smoothZoom(W / 2, H / 2, f); },
    setStyle(st) { mapStyle = st; mm.drawnOnce = false; if (base) { const im = new Image(); im.src = `${base.root}/${st}/0/0/0.${base.ext || 'png'}`; im.onload = () => { baseThumb = im; mm.drawnOnce = false; needs = true; }; } needs = true; },
    getStyle: () => mapStyle,
    setPickHandler(fn) { pickHandler = fn; updateCursor(); },
    setRoadOpts(o) { Object.assign(roadOpts, o); needs = true; }, getRoadOpts: () => ({ ...roadOpts }),
    finishRoad, cancelRoad() { roadDraft = null; needs = true; }, roadActive: () => !!roadDraft,
    clearRoadSel() { selRoad = null; needs = true; },
    scheduleLabels, baseInfo: () => base,
    overview(layer) { return layers[layer].ov; },""")
rep("  let poly = null, polyHandler = null;", "  let poly = null, polyHandler = null, pickHandler = null;")
rep("const show = { terrain: true, political: true, build: true, timezones: false, markers: true, grid: true };", "const show = { terrain: true, political: true, build: true, timezones: false, markers: true, grid: false, roads: true, labels: true, borders: true };")
rep("changed: () => {}, upload: async () => {}, synced: () => {} };", "changed: () => {}, upload: async () => {}, synced: () => {}, countries: () => [], roads: () => [], roadDone: () => {}, roadInfo: () => {}, canRoad: () => false };")
rep("if (base) { const im = new Image(); im.src = base.root + '/0/0/0.png';", "if (base) { const im = new Image(); im.src = `${base.root}/${mapStyle}/0/0/0.${base.ext || 'png'}`;")
rep("      needs = true; remoteCount++;\n    }));", "      needs = true; remoteCount++; if (layer === 'political') scheduleLabels();\n    }));")
rep("      if (s.before.size) { pushUndo({ layer: s.layer, before: s.before, after: null }); cb.changed(); scheduleSync(); }", "      if (s.before.size) { pushUndo({ layer: s.layer, before: s.before, after: null }); cb.changed(); scheduleSync(); if (s.layer === 'political') scheduleLabels(); }")
rep("      needs = true; cb.changed(); scheduleSync(); evict();", "      needs = true; cb.changed(); scheduleSync(); if (layer === 'political') scheduleLabels(); evict();")
rep("    if (tool === 'poly') cv.style.cursor = 'crosshair';", "    if (tool === 'poly' || tool === 'road' || pickHandler) cv.style.cursor = 'crosshair';")
open(p, 'w').write(s)
print('patch ok')
