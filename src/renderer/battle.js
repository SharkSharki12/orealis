// Batailles « War of Dots » : un front sur la vraie carte, les unités prennent le territoire case par case.
// Un joueur présent sert d'hôte : il calcule la simulation et diffuse l'état ; les autres envoient leurs ordres.
const Battle = (() => {
  const STATS = { i: { hp: 100, sp: 26, rg: 46, dps: 6, name: 'Infanterie' }, c: { hp: 85, sp: 52, rg: 34, dps: 8, name: 'Cavalerie' }, r: { hp: 60, sp: 16, rg: 190, dps: 9, name: 'Artillerie' } };
  const DURATION = 10 * 60 * 1000, COLS = 200;
  const O_U = 0, O_A = 1, O_D = 2, O_N = 3, O_W = 4;
  let id = null, B = null, unsub = [], active = false;
  let F = null;
  let mySide = null, isHost = false, sim = null, hostTimers = [], snaps = [], lastU = null, dirtyCells = new Set(), ownCv = null, ownDirty = true;
  let cam = { x: 0, y: 0, s: 1 }, cv, g, sel = new Set(), box = null, pings = [], destMarks = new Map(), panDrag = null;

  // ---------- ouverture / fermeture ----------
  function open(battleId) {
    leave();
    id = battleId; active = true; snaps = []; sel.clear(); destMarks.clear(); sim = null; isHost = false; F = null; lastU = null; mySide = null;
    go('battle');
    cv = $('#bfCanvas'); g = cv.getContext('2d');
    $('#bfEnd').classList.add('hidden'); $('#bfEnd').dataset.shown = '';
    $('#bfTop').innerHTML = '<div class="mid"><b>Préparation du front…</b></div>'; $('#bfSide').innerHTML = '';
    const R = (p) => Net.R(p);
    unsub.push(Net.F.onValue(R('battles/' + id), s => { B = s.val(); if (!B) { toast('Bataille introuvable', 'bad'); go('wars'); return; } onBattle(); }));
    unsub.push(Net.F.onValue(R('battleState/' + id + '/u'), s => { const v = s.val(); if (v && !isHost) { lastU = v; snaps.push({ v, at: performance.now() }); if (snaps.length > 4) snaps.shift(); } }));
    unsub.push(Net.F.onValue(R('battleState/' + id + '/init'), s => { const v = s.val(); if (v) { pendingInit = v; applyInit(); } }));
    const cellH = s => { if (isHost) return; pendingCells[s.key] = s.val(); applyCells(); };
    unsub.push(Net.F.onChildAdded(R('battleState/' + id + '/c'), cellH));
    unsub.push(Net.F.onChildChanged(R('battleState/' + id + '/c'), cellH));
    bindInput();
    requestAnimationFrame(loop);
  }
  let pendingInit = null, pendingCells = {};
  function applyInit() { if (!F || !pendingInit || isHost) return; F.own0 = rleDecode(pendingInit, F.cols * F.rows); F.own = F.own0.slice(); pendingInit = null; applyCells(); ownDirty = true; }
  function applyCells() { if (!F || pendingInit) return; for (const k in pendingCells) F.own[+k] = pendingCells[k]; pendingCells = {}; ownDirty = true; }
  function leave() {
    active = false;
    while (unsub.length) { const u = unsub.pop(); try { u(); } catch { } }
    hostTimers.forEach(clearInterval); hostTimers = [];
    if (id && B && mySide && B.ctrl && B.ctrl[mySide] === (me && me.uid)) Net.patch('battles/' + id + '/ctrl', { [mySide]: null }).catch(() => {});
    id = null; B = null; sim = null; isHost = false; pendingInit = null; pendingCells = {};
  }
  function participant() { const mc = myCountry(); if (!mc || !B) return null; return mc.id === B.attacker ? 'a' : mc.id === B.defender ? 'd' : null; }

  let preparing = false;
  async function onBattle() {
    if (!F && !preparing) { preparing = true; try { await prepareField(); applyInit(); } catch (e) { console.error(e); } preparing = false; }
    if (!F || !B) return;
    const p = participant();
    if (p && !mySide) { mySide = p; Net.patch('battles/' + id + '/ctrl', { [p]: me.uid }).catch(() => {}); }
    if (B.status !== 'ended') checkHost();
    if (isHost && B.startReq && B.status === 'lobby' && !sim) startSim();
    if (isHost && B.endReq && B.status === 'live' && sim) finish(null, 'La bataille a été arrêtée.');
    if (B.status === 'ended') showEnd();
    renderPanels();
  }

  // ---------- RLE ----------
  function rleEncode(a) { let out = '', i = 0; while (i < a.length) { let j = i; while (j < a.length && a[j] === a[i]) j++; out += a[i] + (j - i > 1 ? 'x' + (j - i) : '') + ','; i = j; } return out; }
  function rleDecode(s, n) { const a = new Uint8Array(n); let k = 0; for (const t of s.split(',')) { if (!t) continue; const [v, c] = t.split('x'); const cnt = c ? +c : 1; a.fill(+v, k, k + cnt); k += cnt; } return a; }

  // ---------- préparation du front ----------
  async function prepareField() {
    const [x0, y0, w, h] = B.area || [B.bbox[0] - 300, B.bbox[1] - 300, B.bbox[2] - B.bbox[0] + 600, B.bbox[3] - B.bbox[1] + 600];
    const cs = w / COLS, cols = COLS, rows = Math.round(h / cs);
    const s = Math.min(1800 / w, 1200 / h); const FW = Math.round(w * s), FH = Math.round(h * s);
    const bg = document.createElement('canvas'); bg.width = FW; bg.height = FH;
    await MapView.renderRegion(bg.getContext('2d'), x0, y0, w, h, FW, FH, { skip: ['political', 'build'], style: 'terrain' });
    const px = bg.getContext('2d').getImageData(0, 0, FW, FH).data;
    const pol = document.createElement('canvas'); pol.width = cols; pol.height = rows;
    await MapView.renderRegion(pol.getContext('2d'), x0, y0, w, h, cols, rows, { only: ['political'], noBase: true, polAlpha: 1, nearest: true });
    const pd = pol.getContext('2d').getImageData(0, 0, cols, rows).data;
    const speed = new Float32Array(cols * rows), def = new Float32Array(cols * rows).fill(1), own0 = new Uint8Array(cols * rows);
    const aCol = rgbOf((country(B.attacker) || {}).color || '#ff0000'), dCol = rgbOf((country(B.defender) || {}).color || '#0000ff');
    const near = (r, gg, b, c) => (r - c[0]) ** 2 + (gg - c[1]) ** 2 + (b - c[2]) ** 2 < 1800;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      const X = Math.min(FW - 1, Math.floor((c + .5) * cs * s)), Y = Math.min(FH - 1, Math.floor((r + .5) * cs * s)), j = (Y * FW + X) * 4;
      const R = px[j], G = px[j + 1], Bl = px[j + 2], br = (R + G + Bl) / 3;
      const wx = x0 + (c + .5) * cs, wy = y0 + (r + .5) * cs;
      let sp = 1, df = 1;
      if (wx < 0 || wy < 0 || wx > WORLD_W || wy > WORLD_H || (Bl > 150 && Bl > R + 35 && Bl > G + 5)) sp = 0;
      else if (br > 228) { sp = .5; df = 1.2; }
      else if (G > R + 18 && br < 150) { sp = .6; df = 1.3; }
      else if (Math.abs(R - G) < 22 && Math.abs(G - Bl) < 30 && br < 175) { sp = .55; df = 1.6; }
      else if (R > 205 && R > G && G > Bl + 15) { sp = .85; }
      speed[i] = sp; def[i] = df;
      const q = i * 4;
      if (!sp) own0[i] = O_W;
      else if (pd[q + 3] < 100) own0[i] = O_U;
      else if (near(pd[q], pd[q + 1], pd[q + 2], aCol)) own0[i] = O_A;
      else if (near(pd[q], pd[q + 1], pd[q + 2], dCol)) own0[i] = O_D;
      else own0[i] = O_N;
    }
    const cities = list(W.markers).filter(m => m.type !== 'text' && m.x > x0 && m.y > y0 && m.x < x0 + w && m.y < y0 + h).map(m => ({ name: m.name, x: m.x - x0, y: m.y - y0, cap: m.type === 'capital' }));
    F = { x0, y0, w, h, cs, cols, rows, own0, own: own0.slice(), speed, def, bg, FW, FH, s, cities };
    ownCv = document.createElement('canvas'); ownCv.width = cols; ownCv.height = rows; ownDirty = true;
    cam.s = Math.min(cv.clientWidth / w, cv.clientHeight / h) * .96; cam.x = w / 2; cam.y = h / 2;
  }
  const cellOf = (x, y) => { const c = Math.floor(x / F.cs), r = Math.floor(y / F.cs); if (c < 0 || r < 0 || c >= F.cols || r >= F.rows) return -1; return r * F.cols + c; };
  const passable = (i) => i >= 0 && F.speed[i] > 0 && F.own[i] !== O_N;
  const speedAt = (x, y) => { const i = cellOf(x, y); return passable(i) ? F.speed[i] : 0; };
  const defAt = (x, y) => { const i = cellOf(x, y); return i < 0 ? 1 : F.def[i]; };
  function snapLand(x, y) {
    if (speedAt(x, y) > 0) return { x, y };
    for (let rad = F.cs; rad < F.cs * 60; rad += F.cs) for (let a = 0; a < 20; a++) { const nx = x + Math.cos(a / 20 * 6.283) * rad, ny = y + Math.sin(a / 20 * 6.283) * rad; if (speedAt(nx, ny) > 0) return { x: nx, y: ny }; }
    return { x, y };
  }

  // ---------- A* ----------
  function astar(sx, sy, tx, ty) {
    const { cols, rows, speed } = F;
    const t = snapLand(tx, ty); tx = t.x; ty = t.y;
    const start = cellOf(sx, sy), goal = cellOf(tx, ty);
    if (start < 0 || goal < 0) return [{ x: tx, y: ty }];
    const gS = new Float32Array(cols * rows).fill(1e9), from = new Int32Array(cols * rows).fill(-1), closed = new Uint8Array(cols * rows);
    const heap = []; const push = (n, f) => { heap.push([f, n]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top[1]; };
    const gx = goal % cols, gy = (goal / cols) | 0;
    gS[start] = 0; push(start, 0); let it = 0;
    while (heap.length && it++ < 40000) {
      const n = pop(); if (n === goal) break; if (closed[n]) continue; closed[n] = 1;
      const nx = n % cols, ny = (n / cols) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const x = nx + dx, y = ny + dy; if (x < 0 || y < 0 || x >= cols || y >= rows) continue;
        const m = y * cols + x; if (!passable(m) || closed[m]) continue;
        const cost = gS[n] + (dx && dy ? 1.414 : 1) / speed[m];
        if (cost < gS[m]) { gS[m] = cost; from[m] = n; push(m, cost + Math.hypot(gx - x, gy - y)); }
      }
    }
    if (from[goal] < 0 && goal !== start) return [];
    const path = []; let n = goal, k = 0;
    while (n !== start && n >= 0) { if (k++ % 2 === 0) path.push({ x: (n % cols + .5) * F.cs, y: (((n / cols) | 0) + .5) * F.cs }); n = from[n]; }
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
        if (!cur.host || Net.now() - (cur.hostAt || 0) > 9000 || !isOnline(cur.host)) { cur.host = me.uid; cur.hostAt = Net.now(); return cur; }
        return undefined;
      }).catch(() => null);
      if (r && r.committed) becomeHost();
    }
  }
  function becomeHost() {
    if (isHost) return; isHost = true;
    hostTimers.push(setInterval(() => { if (id && B && B.status !== 'ended') Net.patch('battles/' + id, { hostAt: Net.now() }).catch(() => {}); }, 2500));
    unsub.push(Net.F.onChildAdded(Net.R('battleOrders/' + id), s => { const o = s.val(); Net.F.remove(s.ref).catch(() => {}); if (sim && o) applyOrder(o); }));
    if (B.status === 'live' && lastU && !sim) restoreSim(lastU);
    hostTimers.push(setInterval(step, 100));
    hostTimers.push(setInterval(publish, 250));
    hostTimers.push(setInterval(publishCells, 500));
    hostTimers.push(setInterval(supply, 1000));
  }
  function countryArmy(cid) { const c = country(cid); return c ? (c.army || 50000) : 50000; }
  function startSim() {
    const units = {}; let n = 0;
    const { cols, rows, own, cs } = F;
    const front = { a: [], d: [] };
    for (let i = 0; i < own.length; i++) {
      const o = own[i]; if (o !== O_A && o !== O_D) continue;
      const enemy = o === O_A ? O_D : O_A, c = i % cols, r = (i / cols) | 0; let close = false;
      for (let dy = -4; dy <= 4 && !close; dy += 2) for (let dx = -4; dx <= 4 && !close; dx += 2) { const x = c + dx, y = r + dy; if (x >= 0 && y >= 0 && x < cols && y < rows && own[y * cols + x] === enemy) close = true; }
      if (close) front[o === O_A ? 'a' : 'd'].push(i);
    }
    const ownCells = { a: [], d: [] }; for (let i = 0; i < own.length; i++) { if (own[i] === O_A) ownCells.a.push(i); else if (own[i] === O_D) ownCells.d.push(i); }
    const spawn = (side, cid) => {
      const N = Math.max(5, Math.min(45, Math.round(countryArmy(cid) / 10000)));
      const art = N >= 6 ? Math.max(1, Math.round(N * .12)) : 0, cav = Math.round(N * .2), inf = N - art - cav;
      const kinds = [...Array(inf).fill('i'), ...Array(cav).fill('c'), ...Array(art).fill('r')];
      let pool = front[side].length ? front[side] : ownCells[side];
      if (!pool.length) pool = [Math.floor(rows / 2) * cols + (side === 'a' ? 5 : cols - 6)];
      kinds.forEach((k, j) => {
        const cell = pool[Math.floor((j + .5) / kinds.length * pool.length)];
        const p = snapLand((cell % cols + .5) * cs + (Math.random() - .5) * cs, (((cell / cols) | 0) + .5) * cs + (Math.random() - .5) * cs);
        units[side + (n++)] = { s: side, k, x: p.x, y: p.y, hp: STATS[k].hp, path: [], eng: false, ch: 0, ft: null, sup: true };
      });
    };
    spawn('a', B.attacker); spawn('d', B.defender);
    sim = { units, endAt: Net.now() + DURATION, t: 0, aiT: 0 };
    const upd = {}; upd['battleState/' + id + '/init'] = rleEncode(F.own0); upd['battleState/' + id + '/c'] = null;
    Net.multi(upd).then(() => Net.patch('battles/' + id, { status: 'live', startedAt: Net.now(), endAt: sim.endAt, startReq: null })).catch(fail);
    supply(); publish();
  }
  function restoreSim(u) {
    const units = {};
    for (const [k, a] of Object.entries(u || {})) units[k] = { x: a[0], y: a[1], hp: a[2], k: a[3], s: a[4], path: [], eng: false, ch: 0, ft: null, sup: !!a[6] };
    sim = { units, endAt: B.endAt || Net.now() + DURATION, t: 0, aiT: 0 };
  }
  function applyOrder(o) {
    const ids = (o.ids || []).filter(k => sim.units[k] && sim.units[k].s === o.side);
    const per = Math.ceil(Math.sqrt(ids.length)), sp = F.cs * 1.3;
    ids.forEach((k, i) => {
      const u = sim.units[k];
      u.path = astar(u.x, u.y, o.x + (i % per - (per - 1) / 2) * sp, o.y + (Math.floor(i / per) - (per - 1) / 2) * sp); u.manual = 8;
    });
  }
  const ctrlIsAI = (side) => { const c = B.ctrl && B.ctrl[side]; return !c || !isOnline(c); };
  function capture(u) {
    const side = u.s === 'a' ? O_A : O_D, c0 = Math.floor(u.x / F.cs), r0 = Math.floor(u.y / F.cs);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const c = c0 + dx, r = r0 + dy; if (c < 0 || r < 0 || c >= F.cols || r >= F.rows) continue;
      const i = r * F.cols + c, o = F.own[i];
      if (o === side || o === O_W || o === O_N) continue;
      F.own[i] = side; dirtyCells.add(i); ownDirty = true;
    }
  }
  function step() {
    if (!sim || !B || B.status !== 'live') return;
    const dt = 0.1, U = sim.units, arr = Object.entries(U);
    sim.t += dt;
    for (const [, u] of arr) {
      const st = STATS[u.k]; let best = null, bd = 1e9;
      for (const [k2, v] of arr) { if (v.s === u.s) continue; const d = Math.hypot(v.x - u.x, v.y - u.y); if (d < bd) { bd = d; best = k2; } }
      u.near = bd;
      const wasEng = u.eng; u.eng = best && bd <= st.rg; u.ft = u.eng ? best : null;
      if (u.k === 'c' && u.eng && !wasEng) u.ch = 1.5;
      if (u.ch > 0) u.ch -= dt;
      if (u.eng) { const t = U[best]; const mult = (u.k === 'c' && u.ch > 0 ? 2.2 : 1) * (u.sup ? 1 : .55) * (0.8 + Math.random() * .4); t.hp -= st.dps * dt * mult / defAt(t.x, t.y); }
      if (!u.sup) u.hp -= 1.4 * dt;
      if (u.manual > 0) u.manual -= dt;
    }
    for (const [k, u] of arr) if (u.hp <= 0) delete U[k];
    for (const u of Object.values(U)) {
      if (u.near > F.cs * 3.5) capture(u);
      if (!u.path.length || (u.eng && !(u.manual > 0 && u.k !== 'r'))) continue;
      if (u.eng && u.k === 'r') continue;
      const p = u.path[0], d = Math.hypot(p.x - u.x, p.y - u.y);
      const sp = STATS[u.k].sp * Math.max(.25, speedAt(u.x, u.y) || .25) * dt;
      if (d <= sp) { u.x = p.x; u.y = p.y; u.path.shift(); }
      else { const nx = u.x + (p.x - u.x) / d * sp, ny = u.y + (p.y - u.y) / d * sp; if (speedAt(nx, ny) > 0) { u.x = nx; u.y = ny; } else u.path.shift(); }
    }
    const vs = Object.values(U), R0 = F.cs * .9;
    for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
      const a = vs[i], b = vs[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d > 0 && d < R0) { const push = (R0 - d) / 2, ux = dx / d * push, uy = dy / d * push; if (speedAt(a.x - ux, a.y - uy) > 0) { a.x -= ux; a.y -= uy; } if (speedAt(b.x + ux, b.y + uy) > 0) { b.x += ux; b.y += uy; } }
    }
    sim.aiT += dt;
    if (sim.aiT >= 1.5) { sim.aiT = 0; for (const side of ['a', 'd']) if (ctrlIsAI(side)) ai(side); }
    const aliveA = vs.some(u => u.s === 'a'), aliveD = vs.some(u => u.s === 'd');
    if (!aliveA) finish('d', "L'armée attaquante a été anéantie.");
    else if (!aliveD) finish('a', "L'armée défenseure a été anéantie.");
    else if (Net.now() >= sim.endAt) finish(null, 'Fin des combats.');
  }
  // ravitaillement : une unité doit être reliée par son propre territoire au bord du front ou à une ville amie
  function supply() {
    if (!sim) return;
    const { cols, rows, own } = F;
    for (const side of ['a', 'd']) {
      const S = side === 'a' ? O_A : O_D, seen = new Uint8Array(cols * rows), q = [];
      for (let c = 0; c < cols; c++) for (const r of [0, rows - 1]) { const i = r * cols + c; if (own[i] === S) { seen[i] = 1; q.push(i); } }
      for (let r = 0; r < rows; r++) for (const c of [0, cols - 1]) { const i = r * cols + c; if (own[i] === S && !seen[i]) { seen[i] = 1; q.push(i); } }
      for (const ct of F.cities) { const i = cellOf(ct.x, ct.y); if (i >= 0 && own[i] === S && !seen[i]) { seen[i] = 1; q.push(i); } }
      while (q.length) { const i = q.pop(), c = i % cols, r = (i / cols) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = c + dx, y = r + dy; if (x < 0 || y < 0 || x >= cols || y >= rows) continue; const j = y * cols + x; if (!seen[j] && own[j] === S) { seen[j] = 1; q.push(j); } } }
      for (const u of Object.values(sim.units)) if (u.s === side) { const i = cellOf(u.x, u.y); u.sup = i >= 0 && !!seen[i]; }
    }
  }
  function ai(side) {
    const U = sim.units, mine = Object.values(U).filter(u => u.s === side), foes = Object.values(U).filter(u => u.s !== side);
    const E = side === 'a' ? O_D : O_A;
    const targets = []; for (let i = 0; i < F.own.length; i += 7) if (F.own[i] === E) targets.push(i);
    for (const u of mine) {
      if (u.eng || u.path.length) continue;
      const near = foes.reduce((b, f) => { const d = Math.hypot(f.x - u.x, f.y - u.y); return d < b.d ? { f, d } : b; }, { f: null, d: 1e9 });
      if (near.f && near.d < F.cs * 18) { u.path = astar(u.x, u.y, near.f.x, near.f.y); continue; }
      const city = F.cities.filter(c => F.own[cellOf(c.x, c.y)] === E).sort((a, b) => Math.hypot(a.x - u.x, a.y - u.y) - Math.hypot(b.x - u.x, b.y - u.y))[0];
      if (side === 'a' && city && Math.random() < .5) { u.path = astar(u.x, u.y, city.x, city.y); continue; }
      let best = null, bd = 1e9;
      for (const i of targets) { const x = (i % F.cols + .5) * F.cs, y = (((i / F.cols) | 0) + .5) * F.cs, d = Math.hypot(x - u.x, y - u.y); if (d < bd) { bd = d; best = { x, y }; } }
      if (best && (side === 'a' || bd < F.cs * 30)) u.path = astar(u.x, u.y, best.x, best.y);
    }
  }
  function publish() {
    if (!sim || !id || !B || B.status !== 'live') return;
    const u = {};
    for (const [k, v] of Object.entries(sim.units)) u[k] = [Math.round(v.x), Math.round(v.y), Math.round(v.hp), v.k, v.s, v.ft || 0, v.sup ? 1 : 0];
    Net.F.set(Net.R('battleState/' + id + '/u'), u).catch(() => {});
  }
  function publishCells() {
    if (!dirtyCells.size || !id) return;
    const upd = {}; for (const i of dirtyCells) upd[i] = F.own[i]; dirtyCells.clear();
    Net.patch('battleState/' + id + '/c', upd).catch(() => {});
  }
  function gains() {
    let a = 0, d = 0; const changed = [];
    for (let i = 0; i < F.own.length; i++) { const o0 = F.own0[i], o = F.own[i]; if (o === o0) continue; changed.push(i); if (o === O_A) a++; else if (o === O_D) d++; }
    return { a, d, changed };
  }
  async function finish(winner, why) {
    if (!B || B.status !== 'live') return;
    publish(); publishCells();
    const gn = gains();
    if (!winner) winner = gn.a > gn.d ? 'a' : 'd';
    const A = country(B.attacker), D = country(B.defender);
    const km = (n) => fmtNum(n * (F.cs / MAP_K / 7.25 * 111) ** 2);
    const resultText = `${winner === 'a' ? 'Victoire de ' + (A ? A.name : '?') : 'Victoire de ' + (D ? D.name : '?')} — ${why} ${A ? A.name : '?'} prend ${gn.a} cases (~${km(gn.a)} km²), ${D ? D.name : '?'} en reprend ${gn.d}.`;
    const r = await Net.F.runTransaction(Net.R('battles/' + id + '/status'), cur => cur === 'live' ? 'ended' : undefined).catch(() => null);
    if (!r || !r.committed) return;
    await Net.patch('battles/' + id, { winner, endedGame: now(), endedAt: Net.now(), resultText, gains: { a: gn.a, d: gn.d }, endReq: null }).catch(() => {});
    await Net.F.runTransaction(Net.R('wars/' + B.warId + '/score/' + winner), v => (v || 0) + 1).catch(() => {});
    // report des conquêtes sur la vraie carte
    const cells = [];
    for (const i of gn.changed) {
      const o = F.own[i]; if (o !== O_A && o !== O_D) continue;
      const cid = o === O_A ? B.attacker : B.defender, col = (country(cid) || {}).color; if (!col) continue;
      cells.push({ x: F.x0 + (i % F.cols + .5) * F.cs, y: F.y0 + (((i / F.cols) | 0) + .5) * F.cs, color: col, atop: F.own0[i] !== O_U });
    }
    if (cells.length) MapView.paintCells(cells, F.cs);
    const upd = {};
    for (const m of list(W.markers)) {
      if (m.type === 'text' || m.x < F.x0 || m.y < F.y0 || m.x > F.x0 + F.w || m.y > F.y0 + F.h) continue;
      const o = F.own[cellOf(m.x - F.x0, m.y - F.y0)];
      if (o === O_A && m.countryId !== B.attacker) upd['markers/' + m.id + '/countryId'] = B.attacker;
      if (o === O_D && m.countryId !== B.defender) upd['markers/' + m.id + '/countryId'] = B.defender;
    }
    if (Object.keys(upd).length) Net.multi(upd).catch(() => {});
    postNews(B.name || 'Bataille', resultText, 'battle').catch(() => {});
    Net.log('Bataille terminée : ' + (B.name || '') + ' — ' + resultText);
  }

  // ---------- ordres ----------
  function order(x, y) {
    if (!mySide || !sel.size || !B || B.status !== 'live') return;
    const ids = [...sel];
    pings.push({ x, y, t: performance.now() });
    ids.forEach(k => destMarks.set(k, { x, y }));
    const o = { side: mySide, ids, x, y, by: me.uid };
    if (isHost && sim) applyOrder(o); else Net.F.push(Net.R('battleOrders/' + id), o);
  }

  // ---------- affichage ----------
  function viewUnits() {
    if (isHost && sim) return Object.entries(sim.units).map(([k, u]) => ({ k, x: u.x, y: u.y, hp: u.hp, t: u.k, s: u.s, ft: u.ft, sup: u.sup }));
    if (!snaps.length) return [];
    const last = snaps[snaps.length - 1], prev = snaps.length > 1 ? snaps[snaps.length - 2] : last;
    const span = Math.max(1, last.at - prev.at), a = Math.min(1.2, (performance.now() - last.at) / span);
    return Object.entries(last.v || {}).map(([k, v]) => {
      const p = prev.v && prev.v[k];
      return { k, x: p ? p[0] + (v[0] - p[0]) * a : v[0], y: p ? p[1] + (v[1] - p[1]) * a : v[1], hp: v[2], t: v[3], s: v[4], ft: v[5] || null, sup: !!v[6] };
    });
  }
  function sideColor(side) {
    const A = (country(B && B.attacker) || {}).color || '#e0605a', D = (country(B && B.defender) || {}).color || '#5aa2e8';
    if (side === 'a') return A;
    const x = rgbOf(A), y = rgbOf(D);
    return (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2 < 6000 ? '#f4f1e8' : D;
  }
  function redrawOwn() {
    const { cols, rows, own } = F, gg = ownCv.getContext('2d'), im = gg.createImageData(cols, rows), d = im.data;
    const a = rgbOf(sideColor('a')), b = rgbOf(sideColor('d'));
    for (let i = 0; i < own.length; i++) {
      const o = own[i], q = i * 4;
      if (o === O_A) { d[q] = a[0]; d[q + 1] = a[1]; d[q + 2] = a[2]; d[q + 3] = 125; }
      else if (o === O_D) { d[q] = b[0]; d[q + 1] = b[1]; d[q + 2] = b[2]; d[q + 3] = 125; }
      else if (o === O_N) { d[q] = 60; d[q + 1] = 60; d[q + 2] = 70; d[q + 3] = 110; }
    }
    gg.putImageData(im, 0, 0); ownDirty = false;
    // ligne de front : cases dont un voisin appartient au camp adverse (calcul CPU, 4× plus fin)
    if (!eCv) eCv = document.createElement('canvas');
    const S = 4; if (eCv.width !== cols * S) { eCv.width = cols * S; eCv.height = rows * S; }
    const eg = eCv.getContext('2d'), ei = eg.createImageData(cols * S, rows * S), ed = ei.data, EW = cols * S;
    const side = (o) => o === O_A ? 1 : o === O_D ? 2 : 0;
    const dot = (X, Y, al) => { const q = (Y * EW + X) * 4; ed[q] = 20; ed[q + 1] = 14; ed[q + 2] = 12; ed[q + 3] = Math.max(ed[q + 3], al); };
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const a = side(own[r * cols + c]); if (!a) continue;
      const right = c + 1 < cols ? side(own[r * cols + c + 1]) : 0, down = r + 1 < rows ? side(own[(r + 1) * cols + c]) : 0;
      if (right && right !== a) for (let k = 0; k < S; k++) { dot(c * S + S - 1, r * S + k, 235); dot(c * S + S, r * S + k, 235); }
      if (down && down !== a) for (let k = 0; k < S; k++) { dot(c * S + k, r * S + S - 1, 235); dot(c * S + k, r * S + S, 235); }
    }
    eg.putImageData(ei, 0, 0);
  }
  let eCv = null;
  function loop() {
    if (!active) return;
    requestAnimationFrame(loop);
    if (!cv || currentPage !== 'battle') return;
    const dpr = window.devicePixelRatio || 1, Wc = cv.clientWidth, Hc = cv.clientHeight;
    if (cv.width !== Wc * dpr || cv.height !== Hc * dpr) { cv.width = Wc * dpr; cv.height = Hc * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#050910'; g.fillRect(0, 0, Wc, Hc);
    if (!F) return;
    const T = (x, y) => ({ x: (x - cam.x) * cam.s + Wc / 2, y: (y - cam.y) * cam.s + Hc / 2 });
    const o = T(0, 0), fw = F.w * cam.s, fh = F.h * cam.s;
    g.imageSmoothingEnabled = true;
    g.drawImage(F.bg, o.x, o.y, fw, fh);
    if (ownDirty) redrawOwn();
    g.drawImage(ownCv, o.x, o.y, fw, fh);
    g.imageSmoothingEnabled = false; g.drawImage(eCv, o.x, o.y, fw, fh); g.imageSmoothingEnabled = true;
    g.strokeStyle = 'rgba(246,220,156,.5)'; g.lineWidth = 1; g.strokeRect(o.x, o.y, fw, fh);
    for (const ct of F.cities) {
      const q = T(ct.x, ct.y), ow = F.own[cellOf(ct.x, ct.y)];
      const col = ow === O_A ? sideColor('a') : ow === O_D ? sideColor('d') : '#ccc';
      g.fillStyle = col; g.strokeStyle = '#111'; g.lineWidth = 2;
      g.beginPath(); for (let k = 0; k < 10; k++) { const r = k % 2 ? 5 : 11, a = -Math.PI / 2 + k * Math.PI / 5; g.lineTo(q.x + Math.cos(a) * r, q.y + Math.sin(a) * r); } g.closePath(); g.fill(); g.stroke();
      g.font = '700 12px Inter'; g.textAlign = 'center'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(ct.name, q.x, q.y + 24); g.fillStyle = '#1d1d22'; g.fillText(ct.name, q.x, q.y + 24);
    }
    const us = viewUnits(); const byK = new Map(us.map(u => [u.k, u]));
    for (const [k, d] of destMarks) { const u = byK.get(k); if (!u || !sel.has(k)) continue; const a = T(u.x, u.y), b = T(d.x, d.y); if (Math.hypot(a.x - b.x, a.y - b.y) < 6) { destMarks.delete(k); continue; } g.strokeStyle = 'rgba(30,30,30,.45)'; g.lineWidth = 1.2; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]); }
    const flick = performance.now() / 90 | 0;
    for (const u of us) if (u.ft && byK.get(u.ft) && (flick + u.k.length) % 3) { const a = T(u.x, u.y), t = byK.get(u.ft), b = T(t.x, t.y); g.strokeStyle = u.t === 'r' ? 'rgba(255,150,40,.85)' : 'rgba(40,30,20,.55)'; g.lineWidth = u.t === 'r' ? 1.6 : 1; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); if (u.t === 'r') { g.fillStyle = 'rgba(255,140,40,.55)'; g.beginPath(); g.arc(b.x + (Math.random() - .5) * 8, b.y + (Math.random() - .5) * 8, 3 + Math.random() * 4, 0, 7); g.fill(); } }
    const R = Math.max(4.5, Math.min(10, F.cs * .45 * cam.s));
    for (const u of us) {
      const q = T(u.x, u.y), col = sideColor(u.s), mine = u.s === mySide, isSel = sel.has(u.k);
      if (isSel) { g.strokeStyle = '#ffffff'; g.lineWidth = 2.5; g.beginPath(); g.arc(q.x, q.y, R + 4, 0, 7); g.stroke(); }
      if (!u.sup) { g.strokeStyle = '#e0302a'; g.lineWidth = 2; g.setLineDash([3, 3]); g.beginPath(); g.arc(q.x, q.y, R + 7, 0, 7); g.stroke(); g.setLineDash([]); }
      g.fillStyle = col; g.strokeStyle = mine ? '#fff' : '#111'; g.lineWidth = 2;
      g.beginPath();
      if (u.t === 'c') { g.moveTo(q.x, q.y - R * 1.2); g.lineTo(q.x + R * 1.1, q.y + R * .8); g.lineTo(q.x - R * 1.1, q.y + R * .8); g.closePath(); }
      else if (u.t === 'r') g.rect(q.x - R * .9, q.y - R * .9, R * 1.8, R * 1.8);
      else g.arc(q.x, q.y, R, 0, 7);
      g.fill(); g.stroke();
      const mx = STATS[u.t] ? STATS[u.t].hp : 100;
      if (u.hp < mx) { g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(q.x - R, q.y - R - 6, R * 2, 3); g.fillStyle = u.hp / mx > .5 ? '#4fc28a' : u.hp / mx > .25 ? '#e8be62' : '#e0605a'; g.fillRect(q.x - R, q.y - R - 6, R * 2 * Math.max(0, u.hp / mx), 3); }
    }
    pings = pings.filter(p => performance.now() - p.t < 700);
    for (const p of pings) { const q = T(p.x, p.y), a = (performance.now() - p.t) / 700; g.strokeStyle = `rgba(20,20,20,${1 - a})`; g.lineWidth = 2; g.beginPath(); g.arc(q.x, q.y, 6 + a * 18, 0, 7); g.stroke(); }
    if (box) { g.strokeStyle = '#fff'; g.fillStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1; g.fillRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0); g.strokeRect(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0); }
    if (performance.now() - (loop.p || 0) > 500) { loop.p = performance.now(); renderTop(us); }
  }
  function renderTop(us) {
    if (!B || !F) return;
    const A = country(B.attacker) || { name: '?' }, D = country(B.defender) || { name: '?' };
    const na = us.filter(u => u.s === 'a').length, nd = us.filter(u => u.s === 'd').length;
    const left = Math.max(0, (B.endAt || 0) - Net.now());
    let ca = 0, cd = 0; for (let i = 0; i < F.own.length; i++) { if (F.own[i] === O_A && F.own0[i] !== O_A) ca++; if (F.own[i] === O_D && F.own0[i] !== O_D) cd++; }
    $('#bfTop').innerHTML = `
      <div class="side"><div class="f">${flagSVG(A.flag)}</div><div>${esc(A.name)}<br><small class="muted">${na} unités${B.ctrl && B.ctrl.a && isOnline(B.ctrl.a) ? '' : ' · IA'} · +${ca} cases</small></div></div>
      <div class="mid"><b>${esc(B.name || 'Bataille')}</b><small>${B.status === 'lobby' ? 'En préparation' : B.status === 'live' ? `⏱ ${pad(Math.floor(left / 60000))}:${pad(Math.floor(left / 1000) % 60)}` : 'Terminée'}</small></div>
      <div class="side"><div>${esc(D.name)}<br><small class="muted">${nd} unités${B.ctrl && B.ctrl.d && isOnline(B.ctrl.d) ? '' : ' · IA'} · +${cd} cases</small></div><div class="f">${flagSVG(D.flag)}</div></div>`;
    renderSideCounts(us);
  }
  function renderPanels() {
    if (!B) return;
    const A = country(B.attacker) || { name: '?' }, D = country(B.defender) || { name: '?' };
    const canStart = B.status === 'lobby' && (mySide === 'a' || isAdmin() || (me && B.createdBy === me.uid));
    const canStop = B.status === 'live' && (mySide === 'a' || isAdmin());
    $('#bfSide').innerHTML = `
      <h4>${mySide ? 'Tu commandes : ' + esc(mySide === 'a' ? A.name : D.name) : 'Spectateur'}</h4>
      ${!mySide && isAdmin() && B.status !== 'ended' ? `<div class="row" style="gap:6px;margin-bottom:10px;flex-wrap:wrap"><button class="btn small" data-take="a">Contrôler ${esc(A.name)}</button><button class="btn small" data-take="d">Contrôler ${esc(D.name)}</button></div>` : ''}
      <div id="bfCounts"></div>
      ${B.status === 'lobby' ? `<p class="muted small">Le nombre d'unités dépend de la taille des armées. Un camp sans joueur connecté est joué par l'ordinateur.</p>${canStart ? '<button class="btn gold" id="bfStart" style="width:100%">⚔️ Commencer la bataille</button>' : '<p class="small">En attente du lancement…</p>'}` : ''}
      ${canStop ? '<button class="btn small danger" id="bfStop" style="width:100%;margin-top:8px">⏹ Arrêter la bataille</button>' : ''}
      <p class="muted small" style="margin-top:12px">Les unités <b>prennent le territoire</b> en avançant. Une unité coupée de son territoire (encerclée) perd des forces : anneau rouge. À la fin, les cases prises sont reportées sur la carte du monde.</p>
      <div class="muted small">● Infanterie &nbsp; ▲ Cavalerie (charge) &nbsp; ■ Artillerie (longue portée) &nbsp; ★ Villes<br>Forêts et montagnes ralentissent et protègent ; on ne traverse ni la mer ni les pays neutres (gris).</div>
      <button class="btn small" id="bfLeave" style="width:100%;margin-top:12px">← Retour aux guerres</button>`;
    const st = $('#bfStart'); if (st) st.onclick = async () => { await Net.patch('battles/' + id, { startReq: true }).catch(fail); checkHost(); };
    const sp = $('#bfStop'); if (sp) sp.onclick = () => confirmBox('Arrêter la bataille maintenant ? Les territoires pris seront reportés sur la carte.', () => Net.patch('battles/' + id, { endReq: true }).catch(fail));
    $$('[data-take]').forEach(b => b.onclick = () => { mySide = b.dataset.take; Net.patch('battles/' + id + '/ctrl', { [mySide]: me.uid }).catch(fail); renderPanels(); });
    $('#bfLeave').onclick = () => go('wars');
  }
  function renderSideCounts(us) {
    const el = $('#bfCounts'); if (!el) return;
    const mine = us.filter(u => u.s === (mySide || 'a'));
    const by = k => mine.filter(u => u.t === k);
    const alive = new Set(us.map(u => u.k)); for (const k of [...sel]) if (!alive.has(k)) sel.delete(k);
    el.innerHTML = ['i', 'c', 'r'].map(k => `<div class="u"><span>${STATS[k].name}</span><b>${by(k).length}</b></div>`).join('') + `<div class="u"><span>Encerclées</span><b>${mine.filter(u => !u.sup).length}</b></div><div class="u"><span>Sélection</span><b>${sel.size}</b></div>`;
  }
  function showEnd() {
    const el = $('#bfEnd'); if (el.dataset.shown === id) return;
    el.dataset.shown = id;
    const A = country(B.attacker) || { name: '?' }, D = country(B.defender) || { name: '?' };
    const w = B.winner === 'a' ? A : D;
    el.innerHTML = `<div class="box"><div class="eyebrow">${esc(B.name || 'Bataille')}</div><h2>${B.winner === mySide ? 'Victoire !' : mySide ? 'Défaite' : 'Victoire de ' + esc(w.name)}</h2><div style="width:120px;height:80px;margin:10px auto;border-radius:8px;overflow:hidden">${flagSVG(w.flag)}</div><p style="max-width:460px">${esc(B.resultText || '')}</p><p class="muted small">Les territoires conquis sont reportés sur la carte du monde.</p><div class="row" style="justify-content:center;gap:8px"><button class="btn" id="bfStay">Voir le champ de bataille</button><button class="btn gold" id="bfBack">Retour aux guerres</button></div></div>`;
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
      if (e.button === 1 || (e.button === 0 && (e.altKey || !mySide))) { panDrag = { x: e.offsetX, y: e.offsetY, cx: cam.x, cy: cam.y }; return; }
      if (e.button === 2) { if (!sel.size) { panDrag = { x: e.offsetX, y: e.offsetY, cx: cam.x, cy: cam.y }; return; } const p = toField(e.offsetX, e.offsetY); order(p.x, p.y); return; }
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
    c.addEventListener('wheel', e => { e.preventDefault(); const p = toField(e.offsetX, e.offsetY); cam.s = Math.max(.02, Math.min(8, cam.s * Math.pow(1.0018, -e.deltaY))); const q = toField(e.offsetX, e.offsetY); cam.x += p.x - q.x; cam.y += p.y - q.y; }, { passive: false });
    window.addEventListener('keydown', e => {
      if (currentPage !== 'battle' || e.target.matches('input, textarea')) return;
      const us = viewUnits().filter(u => u.s === mySide);
      if (e.key === 'a' || e.key === 'A') sel = new Set(us.map(u => u.k));
      if (e.key === '1') sel = new Set(us.filter(u => u.t === 'i').map(u => u.k));
      if (e.key === '2') sel = new Set(us.filter(u => u.t === 'c').map(u => u.k));
      if (e.key === '3') sel = new Set(us.filter(u => u.t === 'r').map(u => u.k));
      if (e.code === 'Space' && us.length) { e.preventDefault(); cam.x = us.reduce((s, u) => s + u.x, 0) / us.length; cam.y = us.reduce((s, u) => s + u.y, 0) / us.length; }
      if (e.key === 'Escape') sel.clear();
    });
  }

  return { open, leave, _finish: (w) => finish(w, 'Test'), onBattles() { if (id && W.battles && !W.battles[id] && currentPage === 'battle') go('wars'); } };
})();
