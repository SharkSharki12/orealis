// Batailles en temps réel (style « War of Dots ») — synchronisées par Firebase
// Un joueur présent sert d'hôte : il calcule la simulation et diffuse l'état ; les autres envoient leurs ordres.
const Battle = (() => {
  const STATS = { i: { hp: 100, sp: 22, rg: 26, dps: 6, name: 'Infanterie' }, c: { hp: 85, sp: 40, rg: 20, dps: 8, name: 'Cavalerie' }, r: { hp: 60, sp: 13, rg: 120, dps: 9, name: 'Artillerie' } };
  const TERR_MOD = { foret: [.6, 1.3], jungle: [.5, 1.35], marais: [.5, 1.1], colline: [.75, 1.35], montagne: [.45, 1.7], sommet: [.3, 1.9], desert: [.85, 1], glace: [.6, 1], toundra: [.8, 1], volcan: [.4, 1.5], urbain: [.9, 1.5], steppe: [1, 1], savane: [.95, 1] };
  const WATER_T = ['ocean', 'mer', 'lac'];
  const CELL = 8, DURATION = 8 * 60 * 1000, CAPTURE_R = 45, HOLD_WIN = 20;
  let id = null, B = null, unsub = [], active = false;
  let F = null;            // champ : { x0, y0, w, h, s, FW, FH, zone, bg, grid }
  let mySide = null, isHost = false, sim = null, hostTimers = [], snaps = [], lastState = null;
  let cam = { x: 0, y: 0, s: 1 }, cv, g, sel = new Set(), box = null, pings = [], destMarks = new Map(), panDrag = null;

  // ---------- ouverture / fermeture ----------
  async function open(battleId) {
    leave();
    id = battleId; active = true; snaps = []; sel.clear(); destMarks.clear(); sim = null; isHost = false; F = null; lastState = null;
    go('battle');
    cv = $('#bfCanvas'); g = cv.getContext('2d');
    $('#bfEnd').classList.add('hidden');
    $('#bfTop').innerHTML = '<div class="mid"><b>Préparation du champ de bataille…</b></div>'; $('#bfSide').innerHTML = '';
    const refs = Net.battleRefs(id);
    unsub.push(Net.F.onValue(refs.battle, s => { B = s.val(); if (!B) { toast('Bataille introuvable', 'bad'); go('wars'); return; } onBattle(); }));
    unsub.push(Net.F.onValue(refs.state, s => { const v = s.val(); if (v) { lastState = v; if (!isHost) { snaps.push({ v, at: performance.now() }); if (snaps.length > 4) snaps.shift(); } } }));
    bindInput();
    requestAnimationFrame(loop);
  }
  function leave() {
    active = false;
    while (unsub.length) { const u = unsub.pop(); try { u(); } catch { } }
    hostTimers.forEach(clearInterval); hostTimers = [];
    if (id && B && mySide && B.ctrl && B.ctrl[mySide] === (me && me.uid)) Net.patch('battles/' + id + '/ctrl', { [mySide]: null }).catch(() => {});
    id = null; B = null; sim = null; isHost = false;
  }
  function participant() { const mc = myCountry(); if (!mc || !B) return null; return mc.id === B.attacker ? 'a' : mc.id === B.defender ? 'd' : null; }

  let preparing = false;
  async function onBattle() {
    if (!F && !preparing) { preparing = true; await prepareField(); preparing = false; }
    if (!F) return;
    const p = participant();
    if (p && mySide !== p) { mySide = p; Net.patch('battles/' + id + '/ctrl', { [p]: me.uid }).catch(() => {}); }
    if (B.status !== 'ended') checkHost();
    if (isHost && B.startReq && B.status === 'lobby' && !sim) startSim();
    if (B.status === 'ended') showEnd();
    renderPanels();
  }

  // ---------- préparation du champ ----------
  async function prepareField() {
    const [bx0, by0, bx1, by1] = B.bbox;
    const padX = (bx1 - bx0) * .12 + 60, padY = (by1 - by0) * .12 + 60;
    const x0 = bx0 - padX, y0 = by0 - padY, w = bx1 - bx0 + padX * 2, h = by1 - by0 + padY * 2;
    const s = Math.min(1600 / w, 1100 / h, 2);
    const FW = Math.round(w * s), FH = Math.round(h * s);
    const bg = document.createElement('canvas'); bg.width = FW; bg.height = FH;
    await MapView.renderRegion(bg.getContext('2d'), x0, y0, w, h, FW, FH, { polAlpha: .5 });
    const an = document.createElement('canvas'); an.width = FW; an.height = FH;
    await MapView.renderRegion(an.getContext('2d'), x0, y0, w, h, FW, FH, { skip: ['political', 'build'] });
    const zone = B.zone.map(([x, y]) => ({ x: (x - x0) * s, y: (y - y0) * s }));
    // grille de terrain
    const cols = Math.ceil(FW / CELL), rows = Math.ceil(FH / CELL);
    const speed = new Float32Array(cols * rows), def = new Float32Array(cols * rows).fill(1);
    const px = an.getContext('2d').getImageData(0, 0, FW, FH).data;
    const tcache = new Map();
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const X = Math.min(FW - 1, c * CELL + CELL / 2), Y = Math.min(FH - 1, r * CELL + CELL / 2), i = (Y * FW + X) * 4;
      const R = px[i], G = px[i + 1], Bl = px[i + 2];
      const wx = x0 + X / s, wy = y0 + Y / s;
      let sp = 1, df = 1;
      if (wx < 0 || wy < 0 || wx > WORLD_W || wy > WORLD_H || MapView.basePixelIsWater(R, G, Bl)) sp = 0;
      else if (!(R > 235 && G > 235 && Bl > 235)) {
        const key = (R >> 3) << 10 | (G >> 3) << 5 | (Bl >> 3);
        let t = tcache.get(key); if (t === undefined) { const hex = '#' + [R, G, Bl].map(v => v.toString(16).padStart(2, '0')).join(''); const nt = nearestTerrain(hex); const b = rgbOf(nt.color); t = ((R - b[0]) ** 2 + (G - b[1]) ** 2 + (Bl - b[2]) ** 2) < 1600 ? nt.id : ''; tcache.set(key, t); }
        if (WATER_T.includes(t)) sp = 0; else if (TERR_MOD[t]) [sp, df] = TERR_MOD[t];
      }
      speed[r * cols + c] = sp; def[r * cols + c] = df;
    }
    F = { x0, y0, w, h, s, FW, FH, zone, bg, grid: { cols, rows, speed, def } };
    cam.s = Math.min(cv.clientWidth / FW, cv.clientHeight / FH) * .95; cam.x = FW / 2; cam.y = FH / 2;
  }
  const cellAt = (x, y) => { const c = Math.floor(x / CELL), r = Math.floor(y / CELL); if (c < 0 || r < 0 || c >= F.grid.cols || r >= F.grid.rows) return -1; return r * F.grid.cols + c; };
  const speedAt = (x, y) => { const i = cellAt(x, y); return i < 0 ? 0 : F.grid.speed[i]; };
  const defAt = (x, y) => { const i = cellAt(x, y); return i < 0 ? 1 : F.grid.def[i]; };
  function snapLand(x, y) {
    if (speedAt(x, y) > 0) return { x, y };
    for (let rad = CELL; rad < 600; rad += CELL) for (let a = 0; a < 16; a++) { const nx = x + Math.cos(a / 16 * 6.283) * rad, ny = y + Math.sin(a / 16 * 6.283) * rad; if (speedAt(nx, ny) > 0) return { x: nx, y: ny }; }
    return { x, y };
  }

  // ---------- recherche de chemin (A*) ----------
  function astar(sx, sy, tx, ty) {
    const { cols, rows, speed } = F.grid;
    const t = snapLand(tx, ty); tx = t.x; ty = t.y;
    const start = cellAt(sx, sy), goal = cellAt(tx, ty);
    if (start < 0 || goal < 0) return [{ x: tx, y: ty }];
    const gS = new Float32Array(cols * rows).fill(1e9), from = new Int32Array(cols * rows).fill(-1), closed = new Uint8Array(cols * rows);
    const heap = []; const push = (n, f) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top[1]; };
    const gx = goal % cols, gy = (goal / cols) | 0;
    gS[start] = 0; push(start, 0);
    let it = 0;
    while (heap.length && it++ < 30000) {
      const n = pop(); if (n === goal) break; if (closed[n]) continue; closed[n] = 1;
      const nx = n % cols, ny = (n / cols) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const x = nx + dx, y = ny + dy; if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const m = y * cols + x, sp = speed[m]; if (sp <= 0 || closed[m]) continue;
        const cost = gS[n] + (dx && dy ? 1.414 : 1) / sp;
        if (cost < gS[m]) { gS[m] = cost; from[m] = n; push(m, cost + Math.hypot(gx - x, gy - y)); }
      }
    }
    if (from[goal] < 0 && goal !== start) return [];
    const path = []; let n = goal, k = 0;
    while (n !== start && n >= 0) { if (k++ % 3 === 0) path.push({ x: (n % cols) * CELL + CELL / 2, y: ((n / cols) | 0) * CELL + CELL / 2 }); n = from[n]; }
    path.reverse(); path.push({ x: tx, y: ty });
    return path;
  }

  // ---------- hôte ----------
  async function checkHost() {
    if (!me || (!participant() && !isAdmin())) return;
    const stale = !B.host || Net.now() - (B.hostAt || 0) > 9000 || (B.host !== me.uid && !isOnline(B.host));
    if (B.host === me.uid && !isHost) becomeHost();
    else if (stale && B.host !== me.uid) {
      const r = await Net.F.runTransaction(Net.R('battles/' + id), cur => {
        if (!cur) return cur;
        if (!cur.host || Net.now() - (cur.hostAt || 0) > 9000 || cur.host === me.uid || (cur.host !== me.uid && !isOnline(cur.host))) { cur.host = me.uid; cur.hostAt = Net.now(); return cur; }
        return undefined;
      }).catch(() => null);
      if (r && r.committed) becomeHost();
    }
  }
  function becomeHost() {
    if (isHost) return; isHost = true;
    hostTimers.push(setInterval(() => { if (id && B && B.status !== 'ended') Net.patch('battles/' + id, { hostAt: Net.now() }).catch(() => {}); }, 2500));
    const ordRef = Net.battleRefs(id).orders;
    unsub.push(Net.F.onChildAdded(ordRef, s => { const o = s.val(); Net.F.remove(s.ref).catch(() => {}); if (sim && o) applyOrder(o); }));
    if (B.status === 'live' && lastState && !sim) restoreSim(lastState);
    hostTimers.push(setInterval(step, 100));
    hostTimers.push(setInterval(publish, 250));
  }
  function countryArmy(cid) { const c = country(cid); return c ? (c.army || 50000) : 50000; }
  function startSim() {
    const units = {}; let n = 0;
    const objs = [];
    const markers = list(W.markers).filter(m => m.type !== 'text' && War.pointIn(m, B.zone.map(([x, y]) => ({ x, y })))).slice(0, 5);
    for (const m of markers) { const p = snapLand((m.x - F.x0) * F.s, (m.y - F.y0) * F.s); objs.push({ x: p.x, y: p.y, name: m.name, p: -1 }); }
    let tries = 0;
    let zx0 = 1e9, zy0 = 1e9, zx1 = -1e9, zy1 = -1e9; for (const p of F.zone) { zx0 = Math.min(zx0, p.x); zy0 = Math.min(zy0, p.y); zx1 = Math.max(zx1, p.x); zy1 = Math.max(zy1, p.y); }
    while (objs.length < 3 && tries++ < 400) {
      const x = zx0 + Math.random() * (zx1 - zx0), y = zy0 + Math.random() * (zy1 - zy0);
      if (!War.pointIn({ x, y }, F.zone) || speedAt(x, y) <= 0) continue;
      if (objs.some(o => Math.hypot(o.x - x, o.y - y) < 110)) continue;
      objs.push({ x, y, name: 'Position ' + (objs.length + 1), p: -1 });
    }
    if (!objs.length) objs.push({ ...snapLand((zx0 + zx1) / 2, (zy0 + zy1) / 2), name: 'Centre', p: -1 });
    // points d'apparition
    const dc = objs.reduce((a, o) => ({ x: a.x + o.x / objs.length, y: a.y + o.y / objs.length }), { x: 0, y: 0 });
    const aCol = (country(B.attacker) || {}).color || '#ff0000';
    let ax = 0, ay = 0, an = 0;
    for (let i = 0; i < 26; i++) for (let j = 0; j < 26; j++) {
      const fx = F.FW * i / 25, fy = F.FH * j / 25;
      if (War.pointIn({ x: fx, y: fy }, F.zone)) continue;
      const col = MapView.readPixel('political', F.x0 + fx / F.s, F.y0 + fy / F.s);
      if (col && colorDist(col, aCol) < 2500) { ax += fx; ay += fy; an++; }
    }
    let as;
    if (an) as = { x: ax / an, y: ay / an }; else as = { x: dc.x < F.FW / 2 ? F.FW - 60 : 60, y: dc.y };
    as = snapLand(Math.max(40, Math.min(F.FW - 40, as.x)), Math.max(40, Math.min(F.FH - 40, as.y)));
    const spawn = (side, cid, cx, cy) => {
      const N = Math.max(4, Math.min(40, Math.round(countryArmy(cid) / 10000)));
      const art = N >= 6 ? Math.max(1, Math.round(N * .1)) : 0, cav = Math.round(N * .2), inf = N - art - cav;
      const kinds = [...Array(inf).fill('i'), ...Array(cav).fill('c'), ...Array(art).fill('r')];
      const per = Math.ceil(Math.sqrt(kinds.length));
      kinds.forEach((k, i) => {
        const p = snapLand(cx + (i % per - per / 2) * 18, cy + (Math.floor(i / per) - per / 2) * 18);
        units[side + (n++)] = { s: side, k, x: p.x, y: p.y, hp: STATS[k].hp, path: [], eng: false, ch: 0, ft: null };
      });
    };
    spawn('a', B.attacker, as.x, as.y);
    spawn('d', B.defender, dc.x, dc.y);
    sim = { units, objs, holdA: 0, endAt: Net.now() + DURATION, t: 0, aiT: 0 };
    Net.patch('battles/' + id, { status: 'live', startedAt: Net.now(), endAt: sim.endAt, startReq: null }).catch(fail);
    publish();
  }
  function restoreSim(st) {
    const units = {};
    for (const [uid_, a] of Object.entries(st.u || {})) units[uid_] = { x: a[0], y: a[1], hp: a[2], k: a[3], s: a[4], path: [], eng: false, ch: 0, ft: null };
    sim = { units, objs: (st.o || []).map(o => ({ x: o[0], y: o[1], p: o[2], name: o[3] })), holdA: st.h || 0, endAt: st.e || Net.now() + DURATION, t: 0, aiT: 0 };
  }
  function colorDist(a, b) { const x = rgbOf(a), y = rgbOf(b); return (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2; }
  function applyOrder(o) {
    const ids = (o.ids || []).filter(k => sim.units[k] && sim.units[k].s === o.side);
    const per = Math.ceil(Math.sqrt(ids.length));
    ids.forEach((k, i) => {
      const u = sim.units[k];
      const tx = o.x + (i % per - (per - 1) / 2) * 16, ty = o.y + (Math.floor(i / per) - (per - 1) / 2) * 16;
      u.path = astar(u.x, u.y, tx, ty); u.manual = 6;
    });
  }
  const ctrlIsAI = (side) => { const c = B.ctrl && B.ctrl[side]; return !c || !isOnline(c); };
  function step() {
    if (!sim || !B || B.status !== 'live') return;
    const dt = 0.1, U = sim.units, arr = Object.entries(U);
    sim.t += dt;
    // combat
    for (const [, u] of arr) {
      const st = STATS[u.k]; let best = null, bd = 1e9;
      for (const [k2, v] of arr) { if (v.s === u.s) continue; const d = Math.hypot(v.x - u.x, v.y - u.y); if (d < bd) { bd = d; best = k2; } }
      u.near = bd; u.nearK = best;
      const wasEng = u.eng; u.eng = best && bd <= st.rg; u.ft = u.eng ? best : null;
      if (u.k === 'c' && u.eng && !wasEng) u.ch = 1.5;
      if (u.ch > 0) u.ch -= dt;
      if (u.eng) { const t = U[best]; const mult = (u.k === 'c' && u.ch > 0 ? 2.2 : 1) * (0.8 + Math.random() * .4); t.hp -= st.dps * dt * mult / defAt(t.x, t.y); }
      if (u.manual > 0) u.manual -= dt;
    }
    for (const [k, u] of arr) if (u.hp <= 0) delete U[k];
    // déplacement
    for (const u of Object.values(U)) {
      if (!u.path.length || (u.eng && !(u.manual > 0 && u.k !== 'r'))) continue;
      if (u.eng && u.k === 'r') continue;
      const p = u.path[0], d = Math.hypot(p.x - u.x, p.y - u.y);
      const sp = STATS[u.k].sp * Math.max(.25, speedAt(u.x, u.y)) * dt;
      if (d <= sp) { u.x = p.x; u.y = p.y; u.path.shift(); }
      else { const nx = u.x + (p.x - u.x) / d * sp, ny = u.y + (p.y - u.y) / d * sp; if (speedAt(nx, ny) > 0) { u.x = nx; u.y = ny; } else u.path.shift(); }
    }
    // séparation
    const vs = Object.values(U);
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
      const a = vs[i], b = vs[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d > 0 && d < 11) { const push = (11 - d) / 2, ux = dx / d * push, uy = dy / d * push; if (speedAt(a.x - ux, a.y - uy) > 0) { a.x -= ux; a.y -= uy; } if (speedAt(b.x + ux, b.y + uy) > 0) { b.x += ux; b.y += uy; } }
    }
    // IA pour les camps sans joueur présent
    sim.aiT += dt;
    if (sim.aiT >= 1.5) { sim.aiT = 0; for (const side of ['a', 'd']) if (ctrlIsAI(side)) ai(side); }
    // objectifs
    for (const o of sim.objs) {
      let na = 0, nd = 0;
      for (const u of vs) if (Math.hypot(u.x - o.x, u.y - o.y) < CAPTURE_R) u.s === 'a' ? na++ : nd++;
      if (na && !nd) o.p = Math.min(1, o.p + dt / 10); else if (nd && !na) o.p = Math.max(-1, o.p - dt / 10);
    }
    const allA = sim.objs.every(o => o.p >= 1);
    sim.holdA = allA ? sim.holdA + dt : 0;
    const aliveA = vs.some(u => u.s === 'a'), aliveD = vs.some(u => u.s === 'd');
    let winner = null, why = '';
    if (!aliveA) { winner = 'd'; why = "L'armée attaquante a été anéantie."; }
    else if (!aliveD) { winner = 'a'; why = "L'armée défenseure a été anéantie."; }
    else if (sim.holdA >= HOLD_WIN) { winner = 'a'; why = 'Toutes les positions ont été prises et tenues.'; }
    else if (Net.now() >= sim.endAt) { const ownA = sim.objs.filter(o => o.p >= 1).length; winner = ownA > sim.objs.length / 2 ? 'a' : 'd'; why = winner === 'a' ? 'À la fin du temps, l\'attaquant tient la majorité des positions.' : 'Le défenseur a tenu jusqu\'au bout.'; }
    if (winner) finish(winner, why);
  }
  function ai(side) {
    const U = sim.units, mine = Object.values(U).filter(u => u.s === side), foes = Object.values(U).filter(u => u.s !== side);
    for (const u of mine) {
      if (u.eng || u.path.length) continue;
      const near = foes.reduce((b, f) => { const d = Math.hypot(f.x - u.x, f.y - u.y); return d < b.d ? { f, d } : b; }, { f: null, d: 1e9 });
      if (near.f && near.d < (side === 'a' ? 260 : 220)) { u.path = astar(u.x, u.y, near.f.x, near.f.y); continue; }
      const targets = side === 'a' ? sim.objs.filter(o => o.p < 1) : sim.objs;
      const pool = targets.length ? targets : sim.objs;
      let best = null, bd = 1e9;
      for (const o of pool) { const d = Math.hypot(o.x - u.x, o.y - u.y) * (side === 'd' ? 1 + mine.filter(m => Math.hypot(m.x - o.x, m.y - o.y) < CAPTURE_R).length * .5 : 1); if (d < bd) { bd = d; best = o; } }
      if (best && Math.hypot(best.x - u.x, best.y - u.y) > CAPTURE_R * .6) u.path = astar(u.x, u.y, best.x + (Math.random() - .5) * 40, best.y + (Math.random() - .5) * 40);
      else if (side === 'a' && near.f) u.path = astar(u.x, u.y, near.f.x, near.f.y);
    }
  }
  function publish() {
    if (!sim || !id || !B || B.status !== 'live') return;
    const u = {};
    for (const [k, v] of Object.entries(sim.units)) u[k] = [Math.round(v.x * 10) / 10, Math.round(v.y * 10) / 10, Math.round(v.hp), v.k, v.s, v.ft || 0];
    Net.F.set(Net.battleRefs(id).state, { t: Net.now(), u, o: sim.objs.map(o => [Math.round(o.x), Math.round(o.y), Math.round(o.p * 100) / 100, o.name]), h: Math.round(sim.holdA * 10) / 10, e: sim.endAt }).catch(() => {});
  }
  async function finish(winner, why) {
    if (!B || B.status !== 'live') return;
    const A = country(B.attacker), D = country(B.defender);
    const resultText = (winner === 'a' ? `Victoire de ${A ? A.name : '?'}` : `Victoire de ${D ? D.name : '?'}`) + ' — ' + why;
    publish();
    const r = await Net.F.runTransaction(Net.R('battles/' + id + '/status'), cur => cur === 'live' ? 'ended' : undefined).catch(() => null);
    if (!r || !r.committed) return;
    await Net.patch('battles/' + id, { winner, endedGame: now(), endedAt: Net.now(), resultText }).catch(() => {});
    await Net.F.runTransaction(Net.R('wars/' + B.warId + '/score/' + winner), v => (v || 0) + 1).catch(() => {});
    if (winner === 'a' && A) {
      const pts = B.zone.map(([x, y]) => ({ x, y }));
      MapView.fillPolygon('political', pts, A.color, false, 1);
      const upd = {}; for (const m of list(W.markers)) if (m.countryId === B.defender && War.pointIn(m, pts)) upd['markers/' + m.id + '/countryId'] = B.attacker;
      if (Object.keys(upd).length) Net.multi(upd).catch(() => {});
    }
    postNews(B.name || 'Bataille', resultText + (winner === 'a' ? ' La région change de mains.' : ''), 'battle').catch(() => {});
    Net.log('Bataille terminée : ' + (B.name || '') + ' — ' + resultText);
  }

  // ---------- ordres du joueur ----------
  function order(x, y) {
    if (!mySide || !sel.size || !B || B.status !== 'live') return;
    const ids = [...sel];
    pings.push({ x, y, t: performance.now() });
    ids.forEach(k => destMarks.set(k, { x, y }));
    const o = { side: mySide, ids, x, y, by: me.uid };
    if (isHost && sim) applyOrder(o); else Net.F.push(Net.battleRefs(id).orders, o);
  }

  // ---------- état affiché ----------
  function viewUnits() {
    if (isHost && sim) return Object.entries(sim.units).map(([k, u]) => ({ k, x: u.x, y: u.y, hp: u.hp, t: u.k, s: u.s, ft: u.ft }));
    if (!snaps.length) return [];
    const last = snaps[snaps.length - 1];
    const prev = snaps.length > 1 ? snaps[snaps.length - 2] : last;
    const span = Math.max(1, last.at - prev.at), a = Math.min(1.2, (performance.now() - last.at) / span);
    return Object.entries(last.v.u || {}).map(([k, v]) => {
      const p = prev.v.u && prev.v.u[k];
      const x = p ? p[0] + (v[0] - p[0]) * a : v[0], y = p ? p[1] + (v[1] - p[1]) * a : v[1];
      return { k, x, y, hp: v[2], t: v[3], s: v[4], ft: v[5] || null };
    });
  }
  function viewObjs() { if (isHost && sim) return sim.objs; const st = lastState; return st && st.o ? st.o.map(o => ({ x: o[0], y: o[1], p: o[2], name: o[3] })) : []; }
  function sideColor(side) {
    const A = (country(B && B.attacker) || {}).color || '#e0605a', D = (country(B && B.defender) || {}).color || '#5aa2e8';
    if (side === 'a') return A;
    return colorDist(A, D) < 6000 ? '#f4f1e8' : D;
  }

  // ---------- rendu ----------
  function loop() {
    if (!active) return;
    requestAnimationFrame(loop);
    if (!cv || currentPage !== 'battle') return;
    const dpr = window.devicePixelRatio || 1, Wc = cv.clientWidth, Hc = cv.clientHeight;
    if (cv.width !== Wc * dpr || cv.height !== Hc * dpr) { cv.width = Wc * dpr; cv.height = Hc * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#050910'; g.fillRect(0, 0, Wc, Hc);
    if (!F) return;
    const T = (x, y) => ({ x: (x - cam.x) * cam.s + Wc / 2, y: (y - cam.y) * cam.s + Hc / 2 });
    const o = T(0, 0);
    g.imageSmoothingEnabled = true;
    g.drawImage(F.bg, o.x, o.y, F.FW * cam.s, F.FH * cam.s);
    // hors zone assombri
    g.save(); g.beginPath(); g.rect(o.x, o.y, F.FW * cam.s, F.FH * cam.s);
    F.zone.forEach((p, i) => { const q = T(p.x, p.y); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); }); g.closePath();
    g.fillStyle = 'rgba(3,6,14,.45)'; g.fill('evenodd'); g.restore();
    g.save(); g.beginPath(); F.zone.forEach((p, i) => { const q = T(p.x, p.y); i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y); }); g.closePath();
    g.strokeStyle = '#f6dc9c'; g.lineWidth = 2; g.setLineDash([10, 6]); g.stroke(); g.restore();
    // objectifs
    for (const ob of viewObjs()) {
      const q = T(ob.x, ob.y), r = CAPTURE_R * cam.s;
      g.fillStyle = 'rgba(255,255,255,.07)'; g.beginPath(); g.arc(q.x, q.y, r, 0, 7); g.fill();
      const own = ob.p >= 1 ? 'a' : ob.p <= -1 ? 'd' : null;
      g.strokeStyle = own ? sideColor(own) : 'rgba(255,255,255,.5)'; g.lineWidth = 3;
      g.beginPath(); g.arc(q.x, q.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.abs(ob.p)); g.stroke();
      g.strokeStyle = sideColor(ob.p >= 0 ? 'a' : 'd'); g.globalAlpha = .9;
      g.fillStyle = sideColor(ob.p > 0 ? 'a' : 'd');
      g.beginPath(); g.moveTo(q.x - 1, q.y + 10); g.lineTo(q.x - 1, q.y - 14); g.lineTo(q.x + 12, q.y - 9); g.lineTo(q.x - 1, q.y - 4); g.fill();
      g.globalAlpha = 1; g.strokeStyle = '#111'; g.lineWidth = 2; g.beginPath(); g.moveTo(q.x - 1, q.y + 10); g.lineTo(q.x - 1, q.y - 14); g.stroke();
      g.font = '700 11px Inter'; g.textAlign = 'center'; g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(ob.name || '', q.x, q.y + 24); g.fillStyle = '#fff'; g.fillText(ob.name || '', q.x, q.y + 24);
    }
    const us = viewUnits(); const byK = new Map(us.map(u => [u.k, u]));
    // destinations
    for (const [k, d] of destMarks) { const u = byK.get(k); if (!u || !sel.has(k)) continue; const a = T(u.x, u.y), b = T(d.x, d.y); if (Math.hypot(a.x - b.x, a.y - b.y) < 6) { destMarks.delete(k); continue; } g.strokeStyle = 'rgba(246,220,156,.35)'; g.lineWidth = 1; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]); }
    // tirs
    const flick = performance.now() / 90 | 0;
    for (const u of us) if (u.ft && byK.get(u.ft) && (flick + u.k.length) % 3) { const a = T(u.x, u.y), t = byK.get(u.ft), b = T(t.x, t.y); g.strokeStyle = u.t === 'r' ? 'rgba(255,190,90,.8)' : 'rgba(255,240,200,.55)'; g.lineWidth = u.t === 'r' ? 1.5 : 1; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); if (u.t === 'r') { g.fillStyle = 'rgba(255,170,60,.6)'; g.beginPath(); g.arc(b.x + (Math.random() - .5) * 8, b.y + (Math.random() - .5) * 8, 3 + Math.random() * 4, 0, 7); g.fill(); } }
    // unités
    const R = Math.max(4, Math.min(9, 6 * cam.s));
    for (const u of us) {
      const q = T(u.x, u.y), col = sideColor(u.s), mine = u.s === mySide, isSel = sel.has(u.k);
      if (isSel) { g.strokeStyle = '#f6dc9c'; g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, R + 4, 0, 7); g.stroke(); }
      g.fillStyle = col; g.strokeStyle = mine ? '#fff' : '#111'; g.lineWidth = 2;
      g.beginPath();
      if (u.t === 'c') { g.moveTo(q.x, q.y - R * 1.2); g.lineTo(q.x + R * 1.1, q.y + R * .8); g.lineTo(q.x - R * 1.1, q.y + R * .8); g.closePath(); }
      else if (u.t === 'r') g.rect(q.x - R * .9, q.y - R * .9, R * 1.8, R * 1.8);
      else g.arc(q.x, q.y, R, 0, 7);
      g.fill(); g.stroke();
      const mx = STATS[u.t] ? STATS[u.t].hp : 100;
      if (u.hp < mx) { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(q.x - R, q.y - R - 6, R * 2, 3); g.fillStyle = u.hp / mx > .5 ? '#4fc28a' : u.hp / mx > .25 ? '#e8be62' : '#e0605a'; g.fillRect(q.x - R, q.y - R - 6, R * 2 * Math.max(0, u.hp / mx), 3); }
    }
    // pings
    pings = pings.filter(p => performance.now() - p.t < 700);
    for (const p of pings) { const q = T(p.x, p.y), a = (performance.now() - p.t) / 700; g.strokeStyle = `rgba(246,220,156,${1 - a})`; g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, 6 + a * 18, 0, 7); g.stroke(); }
    if (box) { g.strokeStyle = '#f6dc9c'; g.fillStyle = 'rgba(246,220,156,.1)'; g.lineWidth = 1; g.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0); g.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0); }
    if (performance.now() - (loop.p || 0) > 500) { loop.p = performance.now(); renderTop(us); }
  }
  function renderTop(us) {
    if (!B) return;
    const A = country(B.attacker) || { name: '?' }, D = country(B.defender) || { name: '?' };
    const na = us.filter(u => u.s === 'a').length, nd = us.filter(u => u.s === 'd').length;
    const end = B.endAt || (lastState && lastState.e) || 0, left = Math.max(0, end - Net.now());
    const objs = viewObjs(), oa = objs.filter(o => o.p >= 1).length;
    $('#bfTop').innerHTML = `
      <div class="side"><div class="f">${flagSVG(A.flag)}</div><div>${esc(A.name)}<br><small class="muted">${na} unités${B.ctrl && B.ctrl.a && isOnline(B.ctrl.a) ? '' : ' · IA'}</small></div></div>
      <div class="mid"><b>${esc(B.name || 'Bataille')}</b><small>${B.status === 'lobby' ? 'En préparation' : B.status === 'live' ? `⏱ ${pad(Math.floor(left / 60000))}:${pad(Math.floor(left / 1000) % 60)} · positions ${oa}/${objs.length}` : 'Terminée'}</small></div>
      <div class="side"><div>${esc(D.name)}<br><small class="muted">${nd} unités${B.ctrl && B.ctrl.d && isOnline(B.ctrl.d) ? '' : ' · IA'}</small></div><div class="f">${flagSVG(D.flag)}</div></div>`;
    renderSideCounts(us);
  }
  function renderPanels() {
    if (!B) return;
    const A = country(B.attacker) || { name: '?' }, D = country(B.defender) || { name: '?' };
    const canStart = B.status === 'lobby' && (mySide === 'a' || isAdmin() || (me && B.createdBy === me.uid));
    $('#bfSide').innerHTML = `
      <h4>${mySide ? 'Tu commandes : ' + esc(mySide === 'a' ? A.name : D.name) : 'Spectateur'}</h4>
      ${!mySide && isAdmin() && B.status !== 'ended' ? `<div class="row" style="gap:6px;margin-bottom:10px"><button class="btn small" data-take="a">Contrôler ${esc(A.name)}</button><button class="btn small" data-take="d">Contrôler ${esc(D.name)}</button></div>` : ''}
      <div id="bfCounts"></div>
      ${B.status === 'lobby' ? `<p class="muted small">Les unités dépendent de la taille des armées. Un camp sans joueur connecté est joué par l'IA.</p>${canStart ? '<button class="btn gold" id="bfStart" style="width:100%">⚔️ Commencer la bataille</button>' : '<p class="small">En attente du lancement par l\'attaquant…</p>'}` : ''}
      <p class="muted small" style="margin-top:12px"><b>Victoire de l'attaquant</b> : prendre toutes les positions et les tenir ${HOLD_WIN} s, ou anéantir l'ennemi. Sinon le défenseur gagne à la fin du temps (8 min).</p>
      <div class="muted small">● Infanterie &nbsp; ▲ Cavalerie (charge) &nbsp; ■ Artillerie (longue portée)<br>Forêts, collines et montagnes ralentissent et protègent.</div>
      <button class="btn small" id="bfLeave" style="width:100%;margin-top:12px">← Retour aux guerres</button>`;
    const st = $('#bfStart'); if (st) st.onclick = async () => { await Net.patch('battles/' + id, { startReq: true }).catch(fail); checkHost(); };
    $$('[data-take]').forEach(b => b.onclick = () => { mySide = b.dataset.take; Net.patch('battles/' + id + '/ctrl', { [mySide]: me.uid }).catch(fail); renderPanels(); });
    $('#bfLeave').onclick = () => go('wars');
  }
  function renderSideCounts(us) {
    const el = $('#bfCounts'); if (!el) return;
    const mine = us.filter(u => u.s === (mySide || 'a'));
    const by = k => mine.filter(u => u.t === k);
    el.innerHTML = ['i', 'c', 'r'].map(k => `<div class="u"><span>${STATS[k].name}</span><b>${by(k).length}</b></div>`).join('') + `<div class="u"><span>Sélection</span><b>${sel.size}</b></div>`;
  }
  function showEnd() {
    const el = $('#bfEnd'); if (!el.classList.contains('hidden')) return;
    const A = country(B.attacker) || { name: '?' }, D = country(B.defender) || { name: '?' };
    const w = B.winner === 'a' ? A : D;
    el.innerHTML = `<div class="box"><div class="eyebrow">${esc(B.name || 'Bataille')}</div><h2>${B.winner === mySide ? 'Victoire !' : mySide ? 'Défaite' : 'Victoire de ' + esc(w.name)}</h2><div style="width:120px;height:80px;margin:10px auto;border-radius:8px;overflow:hidden">${flagSVG(w.flag)}</div><p>${esc(B.resultText || '')}</p>${B.winner === 'a' ? '<p class="muted small">La zone de bataille passe sous le contrôle de ' + esc(A.name) + ' sur la carte.</p>' : ''}<div class="row" style="justify-content:center;gap:8px"><button class="btn" id="bfStay">Voir le champ de bataille</button><button class="btn gold" id="bfBack">Retour aux guerres</button></div></div>`;
    el.classList.remove('hidden');
    $('#bfBack').onclick = () => go('wars'); $('#bfStay').onclick = () => el.classList.add('hidden');
  }

  // ---------- entrées ----------
  let bound = false;
  function bindInput() {
    if (bound) return; bound = true;
    const c = $('#bfCanvas');
    const toField = (sx, sy) => ({ x: (sx - c.clientWidth / 2) / cam.s + cam.x, y: (sy - c.clientHeight / 2) / cam.s + cam.y });
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      if (e.button === 1 || (e.button === 0 && e.altKey)) { panDrag = { x: e.offsetX, y: e.offsetY, cx: cam.x, cy: cam.y }; return; }
      if (e.button === 2) { const p = toField(e.offsetX, e.offsetY); order(p.x, p.y); return; }
      if (e.button === 0) box = { x0: e.offsetX, y0: e.offsetY, x1: e.offsetX, y1: e.offsetY, add: e.shiftKey };
    });
    c.addEventListener('pointermove', e => {
      if (panDrag) { cam.x = panDrag.cx - (e.offsetX - panDrag.x) / cam.s; cam.y = panDrag.cy - (e.offsetY - panDrag.y) / cam.s; return; }
      if (box) { box.x1 = e.offsetX; box.y1 = e.offsetY; }
    });
    c.addEventListener('pointerup', () => {
      if (panDrag) { panDrag = null; return; }
      if (!box) return;
      const b = { x0: Math.min(box.x0, box.x1), y0: Math.min(box.y0, box.y1), x1: Math.max(box.x0, box.x1), y1: Math.max(box.y0, box.y1) };
      if (!box.add) sel.clear();
      const us = viewUnits().filter(u => u.s === mySide);
      if (b.x1 - b.x0 < 5 && b.y1 - b.y0 < 5) {
        const p = toField(b.x0, b.y0); let best = null, bd = 14 / cam.s;
        for (const u of us) { const d = Math.hypot(u.x - p.x, u.y - p.y); if (d < bd) { bd = d; best = u; } }
        if (best) sel.add(best.k);
      } else {
        const a = toField(b.x0, b.y0), z = toField(b.x1, b.y1);
        for (const u of us) if (u.x >= a.x && u.x <= z.x && u.y >= a.y && u.y <= z.y) sel.add(u.k);
      }
      box = null;
    });
    c.addEventListener('wheel', e => { e.preventDefault(); const p = toField(e.offsetX, e.offsetY); cam.s = Math.max(.2, Math.min(6, cam.s * Math.pow(1.0018, -e.deltaY))); const q = toField(e.offsetX, e.offsetY); cam.x += p.x - q.x; cam.y += p.y - q.y; }, { passive: false });
    window.addEventListener('keydown', e => {
      if (currentPage !== 'battle' || e.target.matches('input, textarea')) return;
      const us = viewUnits().filter(u => u.s === mySide);
      if (e.key === 'a' || e.key === 'A') { sel = new Set(us.map(u => u.k)); }
      if (e.key === '1') sel = new Set(us.filter(u => u.t === 'i').map(u => u.k));
      if (e.key === '2') sel = new Set(us.filter(u => u.t === 'c').map(u => u.k));
      if (e.key === '3') sel = new Set(us.filter(u => u.t === 'r').map(u => u.k));
      if (e.code === 'Space' && us.length) { e.preventDefault(); cam.x = us.reduce((s, u) => s + u.x, 0) / us.length; cam.y = us.reduce((s, u) => s + u.y, 0) / us.length; }
      if (e.key === 'Escape') sel.clear();
    });
  }

  return { open, leave, _finish: (w) => finish(w, 'Test'), onBattles() { if (id && W.battles && !W.battles[id] && currentPage === 'battle') go('wars'); } };
})();
