// Carte détaillée façon OpenStreetMap : routes, rues, voies ferrées, bâtiments, zones (champs, forêts…), lieux.
// Données : osm/f/{id} = { k: 'n' (point) | 'w' (ligne) | 'a' (surface), p: [x0,y0,x1,y1,…], t: {tags}, cid, by, at }
// 1 unité de la carte ≈ 1 km : les largeurs sont données en mètres puis converties.
const OSM = (() => {
  // ---------- préréglages (comme l'éditeur iD d'OpenStreetMap) ----------
  const P = (id, name, geom, cat, tags, icon, extra = {}) => ({ id, name, geom, cat, tags, icon, ...extra });
  const PRESETS = [
    P('motorway', 'Autoroute', 'w', 'Routes', { highway: 'motorway' }, '🛣️'),
    P('trunk', 'Route nationale', 'w', 'Routes', { highway: 'trunk' }, '🛣️'),
    P('primary', 'Route principale', 'w', 'Routes', { highway: 'primary' }, '🛣️'),
    P('secondary', 'Route secondaire', 'w', 'Routes', { highway: 'secondary' }, '🛣️'),
    P('tertiary', 'Route tertiaire', 'w', 'Routes', { highway: 'tertiary' }, '🛣️'),
    P('residential', 'Rue', 'w', 'Routes', { highway: 'residential' }, '🏘️'),
    P('unclassified', 'Route de campagne', 'w', 'Routes', { highway: 'unclassified' }, '🌾'),
    P('pedestrian', 'Rue piétonne', 'w', 'Routes', { highway: 'pedestrian' }, '🚶'),
    P('service', 'Allée / voie de service', 'w', 'Routes', { highway: 'service' }, '↔️'),
    P('track', 'Chemin de terre', 'w', 'Routes', { highway: 'track' }, '🐎'),
    P('path', 'Sentier', 'w', 'Routes', { highway: 'path' }, '🥾'),
    P('rail', 'Voie ferrée', 'w', 'Transports', { railway: 'rail' }, '🚂'),
    P('tram', 'Tramway', 'w', 'Transports', { railway: 'tram' }, '🚋'),
    P('canal', 'Canal', 'w', 'Eau', { waterway: 'canal' }, '🛶'),
    P('river', 'Rivière', 'w', 'Eau', { waterway: 'river' }, '🌊', { admin: true }),
    P('stream', 'Ruisseau', 'w', 'Eau', { waterway: 'stream' }, '💧', { admin: true }),
    P('wall', 'Muraille / rempart', 'w', 'Défense', { barrier: 'wall' }, '🧱'),
    P('trench', 'Tranchée / fortification', 'w', 'Défense', { military: 'trench' }, '⚔️'),
    P('building', 'Bâtiment', 'a', 'Bâtiments', { building: 'yes' }, '🏠'),
    P('house', 'Maison', 'a', 'Bâtiments', { building: 'house' }, '🏠'),
    P('apartments', 'Immeuble', 'a', 'Bâtiments', { building: 'apartments' }, '🏢'),
    P('church', 'Église', 'a', 'Bâtiments', { building: 'church', amenity: 'place_of_worship' }, '⛪'),
    P('cathedral', 'Cathédrale', 'a', 'Bâtiments', { building: 'cathedral', amenity: 'place_of_worship' }, '⛪'),
    P('townhall', 'Mairie / hôtel de ville', 'a', 'Bâtiments', { building: 'public', amenity: 'townhall' }, '🏛️'),
    P('palace', 'Palais', 'a', 'Bâtiments', { building: 'palace' }, '👑'),
    P('castle', 'Château / forteresse', 'a', 'Bâtiments', { building: 'castle', historic: 'castle' }, '🏰'),
    P('factory', 'Usine', 'a', 'Bâtiments', { building: 'industrial', man_made: 'works' }, '🏭'),
    P('barracks', 'Caserne', 'a', 'Bâtiments', { building: 'barracks', military: 'barracks' }, '🎖️'),
    P('station', 'Gare', 'a', 'Bâtiments', { building: 'train_station', railway: 'station' }, '🚉'),
    P('warehouse', 'Entrepôt', 'a', 'Bâtiments', { building: 'warehouse' }, '📦'),
    P('farm', 'Ferme', 'a', 'Bâtiments', { building: 'farm' }, '🐄'),
    P('school', 'École', 'a', 'Bâtiments', { building: 'school', amenity: 'school' }, '🏫'),
    P('hospital', 'Hôpital', 'a', 'Bâtiments', { building: 'hospital', amenity: 'hospital' }, '🏥'),
    P('residential_a', 'Zone résidentielle', 'a', 'Zones', { landuse: 'residential' }, '🏘️'),
    P('industrial', 'Zone industrielle', 'a', 'Zones', { landuse: 'industrial' }, '🏭'),
    P('commercial', 'Zone commerciale', 'a', 'Zones', { landuse: 'commercial' }, '🛍️'),
    P('farmland', 'Champs', 'a', 'Zones', { landuse: 'farmland' }, '🌾'),
    P('meadow', 'Prairie', 'a', 'Zones', { landuse: 'meadow' }, '🌿'),
    P('orchard', 'Verger', 'a', 'Zones', { landuse: 'orchard' }, '🍎'),
    P('vineyard', 'Vignoble', 'a', 'Zones', { landuse: 'vineyard' }, '🍇'),
    P('forest', 'Forêt', 'a', 'Zones', { landuse: 'forest' }, '🌲'),
    P('park', 'Parc', 'a', 'Zones', { leisure: 'park' }, '🌳'),
    P('cemetery', 'Cimetière', 'a', 'Zones', { landuse: 'cemetery' }, '🪦'),
    P('military', 'Zone militaire', 'a', 'Zones', { landuse: 'military' }, '🎖️'),
    P('quarry', 'Carrière / mine à ciel ouvert', 'a', 'Zones', { landuse: 'quarry' }, '⛏️'),
    P('port', 'Port', 'a', 'Zones', { landuse: 'port' }, '⚓'),
    P('square', 'Place', 'a', 'Zones', { place: 'square' }, '⛲'),
    P('reservoir', 'Bassin / réservoir', 'a', 'Eau', { landuse: 'reservoir' }, '💧'),
    P('water', 'Lac / étang', 'a', 'Eau', { natural: 'water' }, '🌊', { admin: true }),
    P('city', 'Ville', 'n', 'Lieux', { place: 'city' }, '🏙️'),
    P('town', 'Bourg', 'n', 'Lieux', { place: 'town' }, '🏘️'),
    P('village', 'Village', 'n', 'Lieux', { place: 'village' }, '🏡'),
    P('hamlet', 'Hameau', 'n', 'Lieux', { place: 'hamlet' }, '🛖'),
    P('suburb', 'Quartier', 'n', 'Lieux', { place: 'suburb' }, '📍'),
    P('mine', 'Mine', 'n', 'Points d\'intérêt', { man_made: 'mineshaft' }, '⛏️'),
    P('windmill', 'Moulin', 'n', 'Points d\'intérêt', { man_made: 'windmill' }, '🌬️'),
    P('lighthouse', 'Phare', 'n', 'Points d\'intérêt', { man_made: 'lighthouse' }, '🗼'),
    P('fort', 'Fort', 'n', 'Points d\'intérêt', { historic: 'fort' }, '🏰'),
    P('monument', 'Monument', 'n', 'Points d\'intérêt', { historic: 'monument' }, '🗿'),
    P('station_n', 'Gare (point)', 'n', 'Points d\'intérêt', { railway: 'station' }, '🚉'),
    P('harbour', 'Port (point)', 'n', 'Points d\'intérêt', { harbour: 'yes' }, '⚓'),
    P('worship', 'Église / lieu de culte', 'n', 'Points d\'intérêt', { amenity: 'place_of_worship' }, '⛪'),
    P('well', 'Puits', 'n', 'Points d\'intérêt', { man_made: 'water_well' }, '🪣'),
    P('poi', 'Point', 'n', 'Points d\'intérêt', {}, '📍'),
    P('line', 'Ligne', 'w', 'Autres', {}, '〰️'),
    P('area', 'Surface', 'a', 'Autres', { area: 'yes' }, '⬠')
  ];
  function presetOf(f) {
    if (!f) return null;
    let best = null, bs = -1;
    for (const p of PRESETS) {
      if (p.geom !== f.k) continue;
      const ks = Object.entries(p.tags); if (!ks.every(([k, v]) => f.t && f.t[k] === v)) continue;
      if (ks.length > bs) { bs = ks.length; best = p; }
    }
    return best || PRESETS.find(p => p.geom === f.k && !Object.keys(p.tags).length) || PRESETS.find(p => p.geom === f.k);
  }
  const isWater = (t) => t && ((t.waterway && t.waterway !== 'canal') || t.natural === 'water');

  // ---------- styles (inspirés d'OSM Carto) ----------
  // w : largeur en mètres ; px : largeur mini à l'écran ; s : zoom (px par km) à partir duquel c'est visible
  const ROAD = {
    motorway: { r: 9, fill: '#e892a2', case: '#dc2a67', w: 26, px: 2.2, s: .012 },
    trunk: { r: 8, fill: '#f9b29c', case: '#c84e2f', w: 22, px: 2, s: .016 },
    primary: { r: 7, fill: '#fcd6a4', case: '#a06b00', w: 18, px: 1.7, s: .04 },
    secondary: { r: 6, fill: '#f7fabf', case: '#707d05', w: 16, px: 1.5, s: .1 },
    tertiary: { r: 5, fill: '#ffffff', case: '#8f8f8f', w: 14, px: 1.3, s: .25 },
    unclassified: { r: 4, fill: '#ffffff', case: '#aaaaaa', w: 11, px: 1, s: .9 },
    residential: { r: 4, fill: '#ffffff', case: '#b0b0b0', w: 10, px: 1, s: 1.2 },
    pedestrian: { r: 3, fill: '#dddde8', case: '#a0a0b0', w: 9, px: 1, s: 2 },
    service: { r: 2, fill: '#ffffff', case: '#b8b8b8', w: 6, px: .8, s: 3 },
    track: { r: 1, fill: '#a87b3c', w: 3, px: 1.2, s: 1.5, dash: [5, 3] },
    path: { r: 0, fill: '#fa8072', w: 1.5, px: 1.1, s: 3, dash: [3, 2.5] }
  };
  const AREA = {
    'landuse=residential': ['#e0dfdf', '#d0cfcf'], 'landuse=industrial': ['#ebdbe8', '#d9c4d4'], 'landuse=commercial': ['#f2dad9', '#e8bebc'],
    'landuse=retail': ['#ffd6d1', '#f0b8b0'], 'landuse=farmland': ['#eef0d5', '#c7c9ae'], 'landuse=meadow': ['#cdebb0', '#b0d68c'],
    'landuse=orchard': ['#aedfa3', '#92c486'], 'landuse=vineyard': ['#aedfa3', '#92c486'], 'landuse=forest': ['#add19e', '#8fb87d'],
    'leisure=park': ['#c8facc', '#a6e0aa'], 'landuse=cemetery': ['#aacbaf', '#8fae94'], 'landuse=military': ['#f3e3dd', '#ff5555'],
    'landuse=quarry': ['#c5c3c3', '#a8a6a6'], 'landuse=port': ['#e9d1ff', '#c9a8e8'], 'place=square': ['#dddde8', '#b8b8c8'],
    'landuse=reservoir': ['#aad3df', null], 'natural=water': ['#aad3df', null], 'area=yes': ['#e8e4dc', '#b5ad9e']
  };
  const AREA_ORDER = ['landuse=farmland', 'landuse=meadow', 'landuse=orchard', 'landuse=vineyard', 'landuse=forest', 'landuse=military', 'landuse=quarry', 'landuse=industrial', 'landuse=commercial', 'landuse=retail', 'landuse=residential', 'landuse=port', 'landuse=cemetery', 'leisure=park', 'place=square', 'area=yes', 'landuse=reservoir', 'natural=water'];
  const areaKey = (t) => { for (const k of AREA_ORDER) { const [a, b] = k.split('='); if (t[a] === b) return k; } return null; };
  const PLACE = { city: { fs: 15, s: .02, w: 800 }, town: { fs: 13, s: .12, w: 700 }, village: { fs: 12, s: .5, w: 600 }, hamlet: { fs: 11, s: 2, w: 600 }, suburb: { fs: 12, s: 3, w: 600, up: true } };

  // ---------- données ----------
  const server = new Map(), local = new Map();   // local : modifications pas encore enregistrées (null = supprimé)
  const CELL = 128, BIG = new Set(); const grid = new Map(); const meta = new Map(); // id → {b, cells, path}
  let version = 0;
  function cur(id) { return local.has(id) ? local.get(id) : server.get(id); }
  function bboxOf(p) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 2) { if (p[i] < x0) x0 = p[i]; if (p[i] > x1) x1 = p[i]; if (p[i + 1] < y0) y0 = p[i + 1]; if (p[i + 1] > y1) y1 = p[i + 1]; } return [x0, y0, x1, y1]; }
  function unindex(id) { const m = meta.get(id); if (!m) return; for (const k of m.cells) { const c = grid.get(k); if (c) { c.delete(id); if (!c.size) grid.delete(k); } } BIG.delete(id); meta.delete(id); }
  function reindex(id) {
    unindex(id); const f = cur(id); if (!f || !f.p || f.p.length < 2) return;
    const b = bboxOf(f.p), cx0 = Math.floor(b[0] / CELL), cx1 = Math.floor(b[2] / CELL), cy0 = Math.floor(b[1] / CELL), cy1 = Math.floor(b[3] / CELL);
    const m = { b, cells: [], path: null, len: 0 };
    if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 48) BIG.add(id);
    else for (let y = cy0; y <= cy1; y++) for (let x = cx0; x <= cx1; x++) { const k = x + '_' + y; let c = grid.get(k); if (!c) grid.set(k, c = new Set()); c.add(id); m.cells.push(k); }
    meta.set(id, m); version++;
  }
  function onServer(id, v) { if (v) { v.id = id; if (!Array.isArray(v.p)) v.p = Object.values(v.p || {}); server.set(id, v); } else server.delete(id); if (!local.has(id)) reindex(id); changed(); }
  let changeT = null; const listeners = [];
  function changed() { clearTimeout(changeT); changeT = setTimeout(() => { listeners.forEach(f => f()); if (typeof MapView !== 'undefined') MapView.refresh(); }, 30); }
  function start() { Net.watchChildren('osm/f', (id, v) => onServer(id, v), (id) => onServer(id, null)); }
  function setLocal(id, f) { local.set(id, f); reindex(id); changed(); }
  function clearLocal(id) { if (id === undefined) { const ids = [...local.keys()]; local.clear(); ids.forEach(reindex); } else { local.delete(id); reindex(id); } changed(); }

  function inView(x0, y0, x1, y1) {
    const out = new Set();
    const cells = (Math.floor(x1 / CELL) - Math.floor(x0 / CELL) + 1) * (Math.floor(y1 / CELL) - Math.floor(y0 / CELL) + 1);
    if (cells > meta.size * 2) { for (const [id, m] of meta) if (!(m.b[2] < x0 || m.b[0] > x1 || m.b[3] < y0 || m.b[1] > y1)) out.add(id); return out; }
    for (let y = Math.floor(y0 / CELL); y <= Math.floor(y1 / CELL); y++) for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) { const c = grid.get(x + '_' + y); if (c) for (const id of c) out.add(id); }
    for (const id of BIG) { const m = meta.get(id); if (m && !(m.b[2] < x0 || m.b[0] > x1 || m.b[3] < y0 || m.b[1] > y1)) out.add(id); }
    return out;
  }
  function pathOf(id, f) {
    const m = meta.get(id); if (m.path) return m.path;
    const p = f.p, pa = new Path2D(); pa.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) pa.lineTo(p[i], p[i + 1]);
    if (f.k === 'a') pa.closePath();
    m.path = pa; return pa;
  }
  const areaOf = (p) => { let a = 0, ys = 0; for (let i = 0, n = p.length; i < n; i += 2) { const j = (i + 2) % n; a += p[i] * p[j + 1] - p[j] * p[i + 1]; ys += p[i + 1]; } return Math.abs(a / 2) * kmPerUnit(ys / (p.length / 2)) ** 2; };
  const lengthOf = (p) => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) * kmPerUnit((p[i + 1] + p[i - 1]) / 2); return L; };

  // ---------- rendu ----------
  let lastVis = [];
  const px2w = (px, s) => px / s;
  function roadW(st, s) { return Math.max(st.px, st.w / 1000 * s); }
  function draw(g, b, s, style) {
    const ids = inView(b[0], b[1], b[2], b[3]);
    const areas = [], water = [], buildings = [], roads = [], rails = [], walls = [], waterways = [], points = [];
    for (const id of ids) {
      const f = cur(id); if (!f || !f.p) continue; const t = f.t || {}; const m = meta.get(id);
      const sz = Math.max(m.b[2] - m.b[0], m.b[3] - m.b[1]) * s;     // taille à l'écran (px)
      if (f.k === 'n') { points.push(f); continue; }
      if (f.k === 'a') {
        if (sz < 1.2) continue;
        if (t.building) { if (s >= 4 || sz > 6) buildings.push(f); continue; }
        if (isWater(t) || t.landuse === 'reservoir') { water.push(f); continue; }
        areas.push(f); continue;
      }
      if (t.highway && ROAD[t.highway]) { if (s >= ROAD[t.highway].s || sz > 300) roads.push(f); continue; }
      if (t.railway) { if (s >= (t.railway === 'rail' ? .03 : 2)) rails.push(f); continue; }
      if (t.waterway) { if (s >= (t.waterway === 'river' || t.waterway === 'canal' ? .06 : 1.2)) waterways.push(f); continue; }
      if (t.barrier || t.military) { if (s >= 1) walls.push(f); continue; }
      if (s >= 1) roads.push(f);
    }
    g.lineCap = 'round'; g.lineJoin = 'round';
    // zones
    areas.sort((a, b) => AREA_ORDER.indexOf(areaKey(a.t || {}) || 'area=yes') - AREA_ORDER.indexOf(areaKey(b.t || {}) || 'area=yes'));
    for (const f of areas) {
      const k = areaKey(f.t || {}) || 'area=yes', [fill, line] = AREA[k] || AREA['area=yes'];
      const pa = pathOf(f.id, f); g.fillStyle = fill; g.fill(pa);
      if (line && s > .3) { g.strokeStyle = line; g.lineWidth = px2w(k === 'landuse=military' ? 1.4 : .8, s); if (k === 'landuse=military') g.setLineDash([6 / s, 4 / s]); g.stroke(pa); g.setLineDash([]); }
      if (k === 'landuse=forest' && s > 2) treePattern(g, f, s);
      if (k === 'landuse=farmland' && s > 6) { g.strokeStyle = 'rgba(160,150,100,.25)'; g.lineWidth = .8 / s; g.stroke(pa); }
    }
    for (const f of water) { const pa = pathOf(f.id, f); g.fillStyle = '#aad3df'; g.fill(pa); }
    for (const f of waterways) {
      const t = f.t, w = t.waterway === 'river' ? 40 : t.waterway === 'canal' ? 18 : 5, minpx = t.waterway === 'stream' ? 1 : 1.6;
      g.strokeStyle = '#aad3df'; g.lineWidth = Math.max(minpx, w / 1000 * s) / s; g.stroke(pathOf(f.id, f));
    }
    // bâtiments
    if (buildings.length) {
      const big = s > 30;
      for (const f of buildings) { const pa = pathOf(f.id, f); g.fillStyle = f.t.amenity === 'place_of_worship' || f.t.historic || f.t.building === 'palace' ? '#c9b8a8' : '#d9d0c9'; g.fill(pa); if (big) { g.strokeStyle = '#c4b6ab'; g.lineWidth = 1 / s; g.stroke(pa); } }
    }
    // routes : bordures puis intérieurs, des plus petites aux plus grandes
    roads.sort((a, b) => ((ROAD[a.t.highway] || { r: 0 }).r) - ((ROAD[b.t.highway] || { r: 0 }).r));
    for (const pass of [0, 1]) for (const f of roads) {
      const st = ROAD[f.t.highway] || { fill: '#999', w: 4, px: 1, r: 0 }; const w = roadW(st, s), pa = pathOf(f.id, f);
      if (pass === 0) { if (!st.case || w < 1.6) continue; g.strokeStyle = st.case; g.lineWidth = (w + Math.max(1, w * .22)) / s; g.stroke(pa); }
      else { g.strokeStyle = st.fill; g.lineWidth = w / s; if (st.dash) g.setLineDash(st.dash.map(v => v * Math.max(1, w / 2) / s)); g.stroke(pa); g.setLineDash([]); if (f.t.bridge === 'yes' && w > 4) { g.strokeStyle = '#555'; g.lineWidth = 1 / s; } }
    }
    for (const f of rails) {
      const pa = pathOf(f.id, f), w = Math.max(1.6, 4 / 1000 * s);
      if (f.t.railway === 'tram') { g.strokeStyle = '#444'; g.lineWidth = Math.max(1, w * .6) / s; g.stroke(pa); continue; }
      g.strokeStyle = '#707070'; g.lineWidth = (w + 1) / s; g.stroke(pa);
      g.strokeStyle = '#fff'; g.lineWidth = Math.max(.6, w * .45) / s; g.setLineDash([w * 3 / s, w * 3 / s]); g.stroke(pa); g.setLineDash([]);
    }
    for (const f of walls) { g.strokeStyle = f.t.military ? '#8b5a2b' : '#444'; g.lineWidth = Math.max(1.2, 2 / 1000 * s) / s; if (f.t.military) g.setLineDash([3 / s, 2 / s]); g.stroke(pathOf(f.id, f)); g.setLineDash([]); }
    lastVis = { s, points, roads, areas: areas.concat(buildings, water), waterways };
  }
  function treePattern(g, f, s) {
    const m = meta.get(f.id), step = Math.max(14 / s, .02); if ((m.b[2] - m.b[0]) / step * (m.b[3] - m.b[1]) / step > 2500) return;
    g.save(); g.clip(pathOf(f.id, f)); g.fillStyle = 'rgba(70,120,60,.35)';
    for (let y = m.b[1]; y < m.b[3]; y += step) for (let x = m.b[0] + ((y / step | 0) % 2) * step / 2; x < m.b[2]; x += step) { g.beginPath(); g.arc(x, y, 2.2 / s, 0, 7); g.fill(); }
    g.restore();
  }
  // noms : rues (le long de la route), zones, lieux et points d'intérêt (en coordonnées écran)
  function drawLabels(g, view, W, H) {
    const s = lastVis.s; if (!s) return;
    const S = (x, y) => [(x - view.x) * s, (y - view.y) * s];
    const placed = [];
    const free = (b) => { if (placed.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1])) return false; placed.push(b); return true; };
    g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const halo = (txt, x, y, col, font, hw = 3) => { g.font = font; g.lineWidth = hw; g.strokeStyle = 'rgba(255,255,255,.92)'; g.strokeText(txt, x, y); g.fillStyle = col; g.fillText(txt, x, y); };
    // lieux
    for (const f of lastVis.points) {
      const t = f.t || {}, pl = PLACE[t.place];
      const [x, y] = S(f.p[0], f.p[1]); if (x < -100 || y < -50 || x > W + 100 || y > H + 50) continue;
      if (pl) {
        if (s < pl.s) continue;
        const fs = pl.fs + (pl.up ? 0 : Math.min(4, Math.log2(Math.max(1, s / pl.s)) * .8)), txt = pl.up ? (t.name || '').toUpperCase() : (t.name || '');
        g.font = `${pl.w} ${fs}px Inter`; const tw = g.measureText(txt).width;
        if (!txt || !free([x - tw / 2 - 3, y - fs, x + tw / 2 + 3, y + fs * .6])) continue;
        if (!pl.up && s < 6) { g.fillStyle = '#fff'; g.strokeStyle = '#333'; g.lineWidth = 1.2; g.beginPath(); g.arc(x, y + fs * .9, 2.6, 0, 7); g.fill(); g.stroke(); }
        halo(txt, x, y, pl.up ? '#555' : '#222', g.font, 3.5); continue;
      }
      if (s < 1.5) continue;
      const pr = presetOf(f); const ic = pr ? pr.icon : '📍';
      if (!free([x - 9, y - 9, x + 9, y + 9])) continue;
      g.font = '15px "Segoe UI Emoji", "Apple Color Emoji", sans-serif'; g.fillText(ic, x, y);
      if (t.name && s > 4) { g.font = '600 11px Inter'; const tw = g.measureText(t.name).width; if (free([x - tw / 2, y + 10, x + tw / 2, y + 24])) halo(t.name, x, y + 17, '#734a08', '600 11px Inter'); }
    }
    // zones nommées
    for (const f of lastVis.areas) {
      const t = f.t || {}; if (!t.name) continue; const m = meta.get(f.id); const w = (m.b[2] - m.b[0]) * s; if (w < 40) continue;
      let cx = 0, cy = 0; const n = f.p.length / 2; for (let i = 0; i < f.p.length; i += 2) { cx += f.p[i]; cy += f.p[i + 1]; }
      const [x, y] = S(cx / n, cy / n); if (x < -50 || y < -20 || x > W + 50 || y > H + 20) continue;
      const font = t.building ? '600 10.5px Inter' : 'italic 600 11.5px Inter'; g.font = font; const tw = g.measureText(t.name).width;
      if (tw > w * 1.3 || !free([x - tw / 2, y - 7, x + tw / 2, y + 7])) continue;
      const pr = presetOf(f); halo(t.name, x, y, t.building ? '#5a4a3a' : '#4a6a3a', font);
      if (pr && pr.icon && t.building && s > 25) { g.font = '13px "Segoe UI Emoji", sans-serif'; g.fillText(pr.icon, x, y - 14); }
    }
    // rues : nom posé sur le plus long segment
    for (const f of lastVis.roads) {
      const t = f.t || {}; if (!t.name) continue; const p = f.p; let best = -1, bl = 0;
      for (let i = 2; i < p.length; i += 2) { const l = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); if (l > bl) { bl = l; best = i; } }
      if (best < 0) continue; g.font = '500 11px Inter'; const tw = g.measureText(t.name).width; if (bl * s < tw + 16) continue;
      const [ax, ay] = S(p[best - 2], p[best - 1]), [bx, by] = S(p[best], p[best + 1]); const mx = (ax + bx) / 2, my = (ay + by) / 2;
      if (mx < -50 || my < -20 || mx > W + 50 || my > H + 20 || !free([mx - tw / 2, my - 7, mx + tw / 2, my + 7])) continue;
      let ang = Math.atan2(by - ay, bx - ax); if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI;
      g.save(); g.translate(mx, my); g.rotate(ang); halo(t.name, 0, 0, '#333', '500 11px Inter', 3); g.restore();
    }
    g.restore();
  }

  // ---------- recherche d'élément sous la souris (éditeur) ----------
  function hit(x, y, tol) {
    const ids = inView(x - tol, y - tol, x + tol, y + tol);
    let best = null, bd = 1e9;
    for (const id of ids) {
      const f = cur(id); if (!f || !f.p) continue; const p = f.p;
      if (f.k === 'n') { const d = Math.hypot(p[0] - x, p[1] - y); if (d < tol && d < bd) { bd = d; best = f; } continue; }
      let dmin = 1e9; const n = p.length;
      for (let i = 0; i < n - 2 + (f.k === 'a' ? 2 : 0); i += 2) { const j = (i + 2) % n; dmin = Math.min(dmin, segDist(x, y, p[i], p[i + 1], p[j], p[j + 1])); }
      if (dmin < tol && dmin * 1.01 < bd) { bd = dmin; best = f; continue; }
      if (f.k === 'a' && pointIn(x, y, p)) { const a = areaOf(p), d = tol + Math.sqrt(a) * .01; if (d < bd) { bd = d; best = f; } }
    }
    return best;
  }
  function segDist(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(ax + dx * t - px, ay + dy * t - py); }
  function pointIn(x, y, p) { let c = false; for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) { if ((p[i + 1] > y) !== (p[j + 1] > y) && x < (p[j] - p[i]) * (y - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) c = !c; } return c; }
  // sommet le plus proche (pour s'accrocher aux routes existantes)
  function snapVertex(x, y, tol, exceptId) {
    let best = null, bd = tol;
    for (const id of inView(x - tol, y - tol, x + tol, y + tol)) {
      if (id === exceptId) continue; const f = cur(id); if (!f || !f.p) continue;
      for (let i = 0; i < f.p.length; i += 2) { const d = Math.hypot(f.p[i] - x, f.p[i + 1] - y); if (d < bd) { bd = d; best = { x: f.p[i], y: f.p[i + 1] }; } }
    }
    return best;
  }

  return {
    PRESETS, presetOf, isWater, start, cur, server, local, setLocal, clearLocal, draw, drawLabels, hit, snapVertex, segDist, pointIn,
    areaOf, lengthOf, bboxOf, onChange(f) { listeners.push(f); }, get count() { return meta.size; }
  };
})();
