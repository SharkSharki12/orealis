// Faux Firebase en mémoire pour tester l'interface sans réseau
(function () {
  const root = {}; const subs = [];
  const SV = { __sv: 'ts' };
  const parts = p => (p || '').split('/').filter(Boolean);
  const getAt = (ps) => { let o = root; for (const k of ps) { if (o == null || typeof o !== 'object') return null; o = o[k]; } return o === undefined ? null : o; };
  const resolve = v => { if (v && typeof v === 'object') { if (v.__sv) return Date.now(); const o = Array.isArray(v) ? [] : {}; for (const k in v) { const r = resolve(v[k]); if (r !== null && r !== undefined) o[k] = r; } return Object.keys(o).length || Array.isArray(o) ? o : null; } return v; };
  const dirty = new Set();
  const setAt = (ps, v) => { dirty.add(ps.join('/')); v = resolve(v); if (!ps.length) { Object.keys(root).forEach(k => delete root[k]); Object.assign(root, v || {}); return; } let o = root; for (const k of ps.slice(0, -1)) { if (typeof o[k] !== 'object' || o[k] === null) o[k] = {}; o = o[k]; } if (v === null || v === undefined) delete o[ps[ps.length - 1]]; else o[ps[ps.length - 1]] = v; };
  const clone = v => v == null ? null : JSON.parse(JSON.stringify(v));
  const snap = (path, val) => ({ key: parts(path).slice(-1)[0] || null, val: () => clone(val), ref: { path } });
  const prevKids = new Map();
  function notify() {
    const D = [...dirty]; dirty.clear();
    for (const s of subs.slice()) {
      if (s.prev !== undefined && s.type !== 'value' && s.inited && !D.some(d => d.startsWith(s.path) || s.path.startsWith(d))) continue;
      if (s.type === 'value' && s.last !== undefined && !D.some(d => d.startsWith(s.path) || s.path.startsWith(d))) continue;
      s.inited = true;
      const v = getAt(parts(s.path));
      if (s.type === 'value') { const j = JSON.stringify(v); if (j !== s.last) { s.last = j; s.fn(snap(s.path, v)); } }
      else {
        const cur = v && typeof v === 'object' ? v : {}; const prev = s.prev || {};
        for (const k in cur) { const j = JSON.stringify(cur[k]); if (!(k in prev)) { if (s.type === 'added') s.fn(snap(s.path + '/' + k, cur[k])); } else if (prev[k] !== j && s.type === 'changed') s.fn(snap(s.path + '/' + k, cur[k])); }
        for (const k in prev) if (!(k in cur) && s.type === 'removed') s.fn(snap(s.path + '/' + k, null));
        s.prev = Object.fromEntries(Object.entries(cur).map(([k, x]) => [k, JSON.stringify(x)]));
      }
    }
  }
  let pend = false; const sched = () => { if (!pend) { pend = true; setTimeout(() => { pend = false; notify(); }, 5); } };
  let pushN = 0;
  const auth = { currentUser: null, cbs: [] };
  const users = {};
  const FB = {
    initializeApp: (c, n) => ({ name: n || 'main' }), deleteApp: async () => {},
    getAuth: (app) => app && app.name !== 'main' ? { currentUser: null, cbs: [], sec: true } : auth,
    async signInWithEmailAndPassword(a, email, pw) { if (!users[email] || users[email].pw !== pw) { const e = new Error('bad'); e.code = 'auth/invalid-credential'; throw e; } a.currentUser = { uid: users[email].uid, email }; if (!a.sec) a.cbs.forEach(f => f(a.currentUser)); },
    async createUserWithEmailAndPassword(a, email, pw) { if (users[email]) { const e = new Error('x'); e.code = 'auth/email-already-in-use'; throw e; } const uid = 'u' + (++pushN); users[email] = { uid, pw }; a.currentUser = { uid, email }; if (!a.sec) a.cbs.forEach(f => f(a.currentUser)); return { user: a.currentUser }; },
    async signOut(a) { a.currentUser = null; if (!a.sec) a.cbs.forEach(f => f(null)); },
    onAuthStateChanged(a, f) { a.cbs.push(f); setTimeout(() => f(a.currentUser), 10); },
    async updatePassword() {}, setPersistence: async () => {}, browserLocalPersistence: {},
    getDatabase: () => ({}),
    ref: (db, p) => ({ path: parts(p).join('/') }),
    child: (r, p) => ({ path: r.path + '/' + p }),
    async get(r) { return snap(r.path, getAt(parts(r.path))); },
    async set(r, v) { setAt(parts(r.path), v); sched(); },
    async update(r, v) { for (const k in v) setAt(parts(r.path).concat(parts(k)), v[k]); sched(); },
    async remove(r) { setAt(parts(r.path), null); sched(); },
    push(r, v) { const key = 'k' + Date.now().toString(36) + (++pushN); const nr = { path: r.path + '/' + key, key }; if (v !== undefined) { setAt(parts(nr.path), v); sched(); } const pr = Promise.resolve(); return Object.assign(pr, nr); },
    onValue(r, fn) { if (r.path === '.info/serverTimeOffset') { fn(snap(r.path, 0)); return () => {}; } if (r.path === '.info/connected') { fn(snap(r.path, true)); return () => {}; } const s = { type: 'value', path: r.path, fn, last: undefined }; subs.push(s); setTimeout(() => { s.last = JSON.stringify(getAt(parts(r.path))); fn(snap(r.path, getAt(parts(r.path)))); }, 1); return () => subs.splice(subs.indexOf(s), 1); },
    onChildAdded(r, fn) { const s = { type: 'added', path: r.path, fn, prev: {} }; subs.push(s); sched(); return () => subs.splice(subs.indexOf(s), 1); },
    onChildChanged(r, fn) { const s = { type: 'changed', path: r.path, fn, prev: null }; const v = getAt(parts(r.path)) || {}; s.prev = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, JSON.stringify(x)])); subs.push(s); return () => subs.splice(subs.indexOf(s), 1); },
    onChildRemoved(r, fn) { const s = { type: 'removed', path: r.path, fn, prev: {} }; const v = getAt(parts(r.path)) || {}; s.prev = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, JSON.stringify(x)])); subs.push(s); return () => subs.splice(subs.indexOf(s), 1); },
    off() {}, serverTimestamp: () => SV,
    async runTransaction(r, fn) { const cur = clone(getAt(parts(r.path))); const nv = fn(cur); if (nv === undefined) return { committed: false }; setAt(parts(r.path), nv); sched(); return { committed: true }; },
    onDisconnect: () => ({ update() {}, set() {} }),
    query: (r) => r, orderByChild: () => ({}), limitToLast: () => ({})
  };
  window.FB = FB; window.__mock = { root, users };
})();
