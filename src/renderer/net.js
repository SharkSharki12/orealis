// Couche réseau : Firebase (authentification + base temps réel)
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCPMlLZpEGYaxX504m6fDXXbDZz4sAIqDY',
  authDomain: 'monde-orealis.firebaseapp.com',
  databaseURL: 'https://monde-orealis-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'monde-orealis',
  storageBucket: 'monde-orealis.firebasestorage.app',
  messagingSenderId: '147291170094',
  appId: '1:147291170094:web:3cfda6b99dda2bcf1886bf'
};
const EMAIL_DOMAIN = '@orealis.game';

const Net = (() => {
  const F = window.FB;
  const app = F.initializeApp(FIREBASE_CONFIG);
  const auth = F.getAuth(app);
  const db = F.getDatabase(app);
  const R = (p) => F.ref(db, p);
  let offset = 0;                  // décalage horloge serveur
  let connected = false;
  const listeners = {};
  const emit = (ev, d) => (listeners[ev] || []).forEach(fn => fn(d));
  const on = (ev, fn) => (listeners[ev] = listeners[ev] || []).push(fn);

  F.onValue(R('.info/serverTimeOffset'), s => { offset = s.val() || 0; });
  F.onValue(R('.info/connected'), s => { connected = !!s.val(); emit('connection', connected); });

  const slug = (u) => u.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9._-]/g, '_');
  const emailOf = (u) => slug(u) + EMAIL_DOMAIN;
  const now = () => Date.now() + offset;

  // ---------- état du monde partagé ----------
  const W = { discord: {}, discordReq: {}, meta: null, world: null, users: {}, countries: {}, news: {}, markers: {}, roads: {}, timeline: {}, wars: {}, battles: {}, presence: {}, log: {} };
  const subs = [], byKey = {};
  function watch(path, key, transform) {
    const r = R(path);
    if (byKey[key]) { try { byKey[key](); } catch { } }
    const fn = F.onValue(r, s => { W[key] = transform ? transform(s.val()) : (s.val() || {}); emit('data', key); }, e => emit('error', e));
    subs.push(fn); byKey[key] = fn;
  }
  function startWorld() {
    stopWorld();
    watch('meta', 'meta', v => v);
    watch('world', 'world', v => v || {});
    watch('users', 'users');
    watch('countries', 'countries');
    watch('news', 'news');
    watch('markers', 'markers');
    watch('roads', 'roads');
    watch('timeline', 'timeline');
    watch('wars', 'wars');
    watch('battles', 'battles');
    watch('presence', 'presence');
  }
  function stopWorld() { while (subs.length) subs.pop()(); }

  // ---------- temps du monde ----------
  // temps de jeu = base + (maintenant serveur − baseReal) × vitesse ; ×1 normal, ×5 en session RP
  function gameNow() {
    const c = W.world && W.world.clock;
    if (!c) return EPOCH_1880;
    return c.baseGame + (now() - c.baseReal) * (c.speed ?? 1);
  }
  async function setClock(baseGame, speed) {
    await F.set(R('world/clock'), { baseGame, baseReal: F.serverTimestamp(), speed });
  }

  // ---------- présence (joueurs connectés + visiteurs anonymes) ----------
  let presRef = null, presInfo = null, presTimer = null, presConn = null;
  function startPresence(uid, info) {
    if (presRef && presRef.key !== uid) F.update(presRef, { online: false, at: F.serverTimestamp() }).catch(() => {});
    presRef = R('presence/' + uid); presInfo = info;
    const ping = () => { if (!presRef || !connected) return; F.onDisconnect(presRef).update({ online: false, at: F.serverTimestamp() }); F.update(presRef, { online: true, at: F.serverTimestamp(), ...presInfo }).catch(() => {}); };
    if (!presConn) presConn = F.onValue(R('.info/connected'), s => { if (s.val()) ping(); });
    ping();
    clearInterval(presTimer); presTimer = setInterval(() => { if (presRef && connected) F.update(presRef, { at: F.serverTimestamp(), online: true }).catch(() => {}); }, 15000);
  }

  // ---------- comptes ----------
  let me = null;
  let meSub = null, presStarted = null;
  F.onAuthStateChanged(auth, (u) => {
    if (meSub) { meSub(); meSub = null; }
    if (!u) { me = null; presStarted = null; emit('auth', null); if (F.signInAnonymously) F.signInAnonymously(auth).catch(() => {}); return; }
    if (u.isAnonymous) { if (me) { me = null; emit('auth', null); } if (presStarted !== u.uid) { presStarted = u.uid; startPresence(u.uid, { name: 'Visiteur', visitor: true }); } watch('users', 'users'); return; }
    watch('users', 'users'); watch('config/discord', 'discord', v => v || {}); watch('discordReq', 'discordReq');
    let first = true;
    // le profil peut arriver juste après la création du compte : on l'écoute en continu
    meSub = F.onValue(R('users/' + u.uid), s => {
      const prof = s.val();
      if (!prof) { if (first) { first = false; setTimeout(() => { if (!me || me.uid !== u.uid) { me = { uid: u.uid, username: u.email.split('@')[0], role: 'none' }; emit('auth', me); } }, 4000); } return; }
      const wasNew = !me || me.uid !== u.uid || me.role === 'none';
      me = { uid: u.uid, ...prof, role: prof.disabled ? 'none' : prof.role };
      if (presStarted !== u.uid && !prof.disabled) { presStarted = u.uid; startPresence(u.uid, { name: prof.username || '', visitor: null, countryId: prof.countryId || null, role: prof.role || null }); }
      emit(wasNew ? 'auth' : 'me', me);
    }, () => {});
  });
  async function login(username, password) {
    const old = presRef;
    await F.signInWithEmailAndPassword(auth, emailOf(username), password);
    if (old && presRef === old) F.update(old, { online: false, at: F.serverTimestamp() }).catch(() => {});
  }
  async function logout() {
    if (presRef) await F.update(presRef, { online: false, at: F.serverTimestamp() }).catch(() => {});
    presRef = null; presStarted = null;
    await F.signOut(auth);
  }
  // premier lancement : le premier compte créé devient administrateur
  async function bootstrapAdmin(username, password) {
    const cred = await F.createUserWithEmailAndPassword(auth, emailOf(username), password);
    const uid = cred.user.uid;
    const upd = {};
    upd['meta/owner'] = uid;
    upd['meta/created'] = F.serverTimestamp();
    upd['users/' + uid] = { username, role: 'admin', countryId: null, created: F.serverTimestamp() };
    upd['world/name'] = 'Orealis';
    upd['world/clock'] = { baseGame: EPOCH_1880, baseReal: F.serverTimestamp(), speed: SPEED_NORMAL };
    upd['world/rp'] = false;
    await F.update(R('/'), upd);
    return uid;
  }
  // l'admin crée un compte sans être déconnecté (app Firebase secondaire)
  async function createAccount(username, password, role, countryId) {
    const sec = F.initializeApp(FIREBASE_CONFIG, 'creator-' + Date.now());
    try {
      const sa = F.getAuth(sec);
      const cred = await F.createUserWithEmailAndPassword(sa, emailOf(username), password);
      await F.set(R('users/' + cred.user.uid), { username, role, countryId: countryId || null, created: F.serverTimestamp() });
      await F.signOut(sa);
      return cred.user.uid;
    } finally { await F.deleteApp(sec).catch(() => {}); }
  }
  async function changeMyPassword(pw) { await F.updatePassword(auth.currentUser, pw); }

  // ---------- écritures génériques ----------
  const put = (p, v) => F.set(R(p), v);
  const patch = (p, v) => F.update(R(p), v);
  const del = (p) => F.remove(R(p));
  const add = (p, v) => { const r = F.push(R(p)); return F.set(r, v).then(() => r.key); };
  const newKey = (p) => F.push(R(p)).key;
  const multi = (u) => F.update(R('/'), u);
  function log(msg) { return F.push(R('log'), { at: F.serverTimestamp(), wt: gameNow(), by: me ? me.username : '?', msg }).catch(() => {}); }

  // ---------- blocs de la carte ----------
  const myWrites = new Map();
  function writeChunk(layer, key, dataURL) {
    const t = now();
    myWrites.set(layer + '|' + key, t);
    return F.set(R(`chunks/${layer}/${key}`), dataURL ? { d: dataURL, t, by: me ? me.uid : null } : null);
  }
  async function getVal(p) { const s = await F.get(R(p)); return s.val(); }
  async function fetchChunks(layer) { const s = await F.get(R('chunks/' + layer)); const v = s.val() || {}; const out = {}; for (const k in v) out[k] = v[k] && v[k].d; return out; }
  function watchChunks(layer, onChunk, onLoaded) {
    const r = R('chunks/' + layer);
    if (onLoaded) { let un = null, done = false; un = F.onValue(r, () => { if (done) return; done = true; setTimeout(() => { try { un && un(); } catch { } onLoaded(); }, 0); }, () => onLoaded()); }
    const h = (s) => { const v = s.val(); const mine = myWrites.get(layer + '|' + s.key); if (v && mine && mine >= v.t) return; onChunk(layer, s.key, v ? v.d : null); };
    F.onChildAdded(r, h); F.onChildChanged(r, h);
    F.onChildRemoved(r, s => onChunk(layer, s.key, null));
  }

  // ---------- données de carte façon OpenStreetMap (beaucoup d'éléments → écoute élément par élément) ----------
  function watchChildren(path, onSet, onDel) {
    const r = R(path);
    F.onChildAdded(r, s => onSet(s.key, s.val())); F.onChildChanged(r, s => onSet(s.key, s.val()));
    F.onChildRemoved(r, s => onDel(s.key));
  }

  // ---------- bataille (temps réel) ----------
  function battleRefs(id) { return { state: R('battleState/' + id), orders: R('battleOrders/' + id), battle: R('battles/' + id) }; }

  return {
    F, db, R, auth, on, W, startWorld, stopWorld, gameNow, setClock, now,
    login, logout, bootstrapAdmin, createAccount, changeMyPassword,
    put, patch, del, add, newKey, multi, log, writeChunk, watchChunks, fetchChunks, getVal, watchChildren, battleRefs,
    get me() { return me; }, get connected() { return connected; }, slug
  };
})();
