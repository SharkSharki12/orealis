// Données vectorielles nettes à tout zoom : côtes/lacs (land.bin) et réseau hydrographique (rivers.bin)
const Vec = (() => {
  const BK = 1024; // taille des cases d'index (unités monde)
  let rivers = [], rBuckets = new Map(), land = [], lBuckets = new Map(), ready = false;
  const onReady = [];

  // ---------- lecture ----------
  function parseRivers(buf) {
    const dv = new DataView(buf); const n = dv.getUint32(4, true); let o = 8; const out = [];
    for (let r = 0; r < n; r++) {
      const k = dv.getUint8(o), a = dv.getFloat32(o + 1, true), m = dv.getUint32(o + 5, true);
      let x = dv.getInt32(o + 9, true), y = dv.getInt32(o + 13, true); o += 17;
      const p = new Float32Array(m * 2); p[0] = x / 4; p[1] = y / 4;
      let x0 = p[0], y0 = p[1], x1 = x0, y1 = y0;
      for (let i = 1; i < m; i++) { x += dv.getInt16(o, true); y += dv.getInt16(o + 2, true); o += 4; const X = x / 4, Y = y / 4; p[i * 2] = X; p[i * 2 + 1] = Y; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; }
      out.push({ k, a, p, b: [x0, y0, x1, y1], lv: level(a), w: widthOf(a) });
    }
    return out;
  }
  function parseLand(buf) {
    const dv = new DataView(buf); const n = dv.getUint32(4, true); let o = 8; const out = [];
    for (let r = 0; r < n; r++) {
      const k = dv.getUint8(o), m = dv.getUint32(o + 1, true);
      let x = dv.getInt32(o + 5, true), y = dv.getInt32(o + 9, true); o += 13;
      const p = new Float32Array(m * 2); p[0] = x / 4; p[1] = y / 4;
      let x0 = p[0], y0 = p[1], x1 = x0, y1 = y0;
      for (let i = 1; i < m; i++) { x += dv.getInt16(o, true); y += dv.getInt16(o + 2, true); o += 4; const X = x / 4, Y = y / 4; p[i * 2] = X; p[i * 2 + 1] = Y; if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y; }
      out.push({ k, p, b: [x0, y0, x1, y1] });
    }
    return out;
  }
  // niveaux d'apparition selon le débit (cellules de ~5 km)
  const LV = [[20000, 0], [3000, .03], [600, .07], [120, .16], [30, .35], [0, .7]];
  function level(a) { for (let i = 0; i < LV.length; i++) if (a >= LV[i][0]) return i; return LV.length - 1; }
  function widthOf(a) { return .3 + .42 * Math.log10(Math.max(a, 7)); }
  function index(list, map, size) {
    for (const it of list) {
      const key = Math.floor(it.p[0] / size) + '_' + Math.floor(it.p[1] / size);
      let b = map.get(key); if (!b) { b = { items: [], b: [1e9, 1e9, -1e9, -1e9], paths: new Map() }; map.set(key, b); }
      b.items.push(it); b.b[0] = Math.min(b.b[0], it.b[0]); b.b[1] = Math.min(b.b[1], it.b[1]); b.b[2] = Math.max(b.b[2], it.b[2]); b.b[3] = Math.max(b.b[3], it.b[3]);
    }
  }
  async function load() {
    try {
      const v = window.orealis && window.orealis.mapVectors ? await window.orealis.mapVectors() : null;
      if (!v) return;
      const ab = (b) => b instanceof ArrayBuffer ? b : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
      if (v.rivers) v.rivers = ab(v.rivers); if (v.land) v.land = ab(v.land);
      if (v.rivers) { rivers = parseRivers(v.rivers); index(rivers, rBuckets, BK); }
      if (v.land) { land = parseLand(v.land); index(land, lBuckets, BK * 2); }
      ready = true; onReady.splice(0).forEach(f => f());
    } catch (e) { console.error('vecteurs', e); }
  }

  // ---------- lissage + méandres (déterministe) ----------
  function rnd(s) { s = Math.sin(s * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
  function chaikin(p, it) {
    for (let k = 0; k < it; k++) {
      const n = p.length / 2; if (n < 3) return p;
      const q = new Float32Array((n - 1) * 4 + 4); q[0] = p[0]; q[1] = p[1]; let j = 2;
      for (let i = 0; i < n - 1; i++) { const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[i * 2 + 2], by = p[i * 2 + 3]; q[j++] = ax * .75 + bx * .25; q[j++] = ay * .75 + by * .25; q[j++] = ax * .25 + bx * .75; q[j++] = ay * .25 + by * .75; }
      q[j++] = p[p.length - 2]; q[j++] = p[p.length - 1]; p = q;
    }
    return p;
  }
  function meander(p, seed) {
    const n = p.length / 2; if (n < 2) return p;
    const q = [p[0], p[1]];
    for (let i = 0; i < n - 1; i++) {
      const ax = p[i * 2], ay = p[i * 2 + 1], bx = p[i * 2 + 2], by = p[i * 2 + 3], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
      if (L < 1e-6) continue;
      const m = .26 * (rnd(seed + i * 7.3) * 2 - 1);
      q.push((ax + bx) / 2 - dy * m, (ay + by) / 2 + dx * m, bx, by);
    }
    return new Float32Array(q);
  }
  function shapeOf(r) {
    if (!r.s) r.s = r.k === 0 ? chaikin(r.p, 2) : chaikin(meander(chaikin(r.p, 1), r.p[0] * 7 + r.p[1]), 2);
    return r.s;
  }
  function addTo(path, pts) { path.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) path.lineTo(pts[i], pts[i + 1]); }

  // ---------- rivières ----------
  const WCLS = [.9, 1.2, 1.5, 1.8, 2.1, 2.5, 3];
  const wcls = (w) => { let i = 0; while (i < WCLS.length - 1 && w > (WCLS[i] + WCLS[i + 1]) / 2) i++; return i; };
  function bucketPaths(b) {
    if (!b.built) {
      b.built = true;
      for (const r of b.items) {
        const key = r.lv * 10 + wcls(r.w); let pa = b.paths.get(key); if (!pa) { pa = new Path2D(); b.paths.set(key, pa); }
        addTo(pa, shapeOf(r));
      }
    }
    return b.paths;
  }
  // dessine les rivières dans le repère monde déjà appliqué (s = échelle écran/monde)
  function drawRivers(g, x0, y0, x1, y1, s, color, opts = {}) {
    if (!ready) return;
    const maxLv = LV.findLastIndex(l => s * (opts.boost || 1) >= l[1]);
    if (maxLv < 0) return;
    g.save(); g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round';
    const groups = new Map();
    for (const b of rBuckets.values()) {
      if (b.b[2] < x0 || b.b[0] > x1 || b.b[3] < y0 || b.b[1] > y1) continue;
      for (const [key, pa] of bucketPaths(b)) { if (Math.floor(key / 10) > maxLv) continue; let l = groups.get(key % 10); if (!l) groups.set(key % 10, l = []); l.push(pa); }
    }
    for (const [wc, list] of groups) {
      const wu = WCLS[wc], acc = Math.pow(10, (wu - .3) / .42), meters = 4 * Math.pow(acc, .45);
      const carto = Math.min(wu * (opts.maxMul || 3), wu * s * (opts.mul || 1.25)) / (s > 3 && !opts.boost ? Math.sqrt(s / 3) : 1);
      const px = Math.max(opts.min || .7, carto, meters / 1000 * s);
      g.lineWidth = px / s;
      for (const pa of list) g.stroke(pa);
    }
    g.restore();
  }
  // rivières qui comptent pour une bataille (traversée lente)
  function riversIn(x0, y0, x1, y1, minA) {
    const out = [];
    for (const b of rBuckets.values()) { if (b.b[2] < x0 || b.b[0] > x1 || b.b[3] < y0 || b.b[1] > y1) continue; for (const r of b.items) if (r.a >= minA && !(r.b[2] < x0 || r.b[0] > x1 || r.b[3] < y0 || r.b[1] > y1)) out.push({ a: r.a, w: r.w, pts: shapeOf(r) }); }
    return out;
  }

  // ---------- terres ----------
  // chemin des terres (lacs en trous, règle evenodd) pour une région
  function landPath(x0, y0, x1, y1, ox = 0, oy = 0) {
    const pa = new Path2D();
    for (const b of lBuckets.values()) {
      if (b.b[2] < x0 || b.b[0] > x1 || b.b[3] < y0 || b.b[1] > y1) continue;
      for (const it of b.items) {
        if (it.b[2] < x0 || it.b[0] > x1 || it.b[3] < y0 || it.b[1] > y1) continue;
        const p = it.p; pa.moveTo(p[0] - ox, p[1] - oy); for (let i = 2; i < p.length; i += 2) pa.lineTo(p[i] - ox, p[i + 1] - oy); pa.closePath();
      }
    }
    return pa;
  }
  // terres et lacs nets (très grand zoom) : chemins mis en cache par polygone
  function pathOf(it) { if (!it.path) { it.path = new Path2D(); const p = it.p; it.path.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) it.path.lineTo(p[i], p[i + 1]); it.path.closePath(); } return it.path; }
  function drawLand(g, x0, y0, x1, y1, land, water) {
    if (!ready) return;
    for (const pass of [0, 1]) {
      g.fillStyle = pass ? water : land;
      for (const b of lBuckets.values()) {
        if (b.b[2] < x0 || b.b[0] > x1 || b.b[3] < y0 || b.b[1] > y1) continue;
        for (const it of b.items) { if (it.k !== pass || it.b[2] < x0 || it.b[0] > x1 || it.b[3] < y0 || it.b[1] > y1 || it.drawn === drawId) continue; it.drawn = drawId; g.fill(pathOf(it)); }
      }
      drawId++;
    }
  }
  let drawId = 1;
  let testCtx = null;
  // un point est-il sur la terre ferme (hors lacs) ?
  function isLand(x, y) {
    if (!ready) return true;
    if (!testCtx) testCtx = document.createElement('canvas').getContext('2d');
    let inside = 0;
    for (const b of lBuckets.values()) {
      if (x < b.b[0] || x > b.b[2] || y < b.b[1] || y > b.b[3]) continue;
      for (const it of b.items) {
        if (x < it.b[0] || x > it.b[2] || y < it.b[1] || y > it.b[3]) continue;
        if (testCtx.isPointInPath(pathOf(it), x, y)) inside++;
      }
    }
    return inside % 2 === 1;
  }

  return { load, drawRivers, drawLand, riversIn, landPath, isLand, get ready() { return ready; }, whenReady(f) { if (ready) f(); else onReady.push(f); } };
})();
