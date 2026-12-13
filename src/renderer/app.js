// Le Monde d'Orealis — application (multijoueur Firebase)
const W = Net.W;
const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MAP_PALETTE = ["#224677", "#e2ffe7", "#0064c4", "#ff6a00", "#00137f", "#5349ff", "#ffb951", "#239f3f", "#fff772", "#0a875c", "#59dbff", "#5782c7", "#7c0f03", "#b31d64", "#56862d", "#96b1a2", "#476cff", "#ffffff", "#1c2263", "#ff6d6d", "#e8b50c", "#725044", "#ff8ea5", "#ffaf72", "#fe5471", "#5656bf", "#ca51ff", "#ff82ea", "#a54839", "#390000", "#5b7f00", "#638898", "#d8ac00", "#ff194b", "#1139ff", "#73c2fd", "#1b5692", "#7dab53", "#ff00c3", "#d8f4ff", "#9b4574", "#008284", "#7bb4d2", "#ffda9b", "#7c686e", "#38a065", "#d20001", "#f8e4f8", "#baffd3", "#0f3821", "#a3ffbd", "#7fffee", "#00338f", "#8f3908", "#7c4a68", "#ff4800", "#ffbf00", "#f2ffa0", "#f5ff44", "#731916"];

let me = null;
const now = () => Net.gameNow();
function countries() { return Object.entries(W.countries || {}).map(([id, c]) => ({ ...c, id })); }
function country(id) { return id && W.countries && W.countries[id] ? { ...W.countries[id], id } : null; }
function myCountry() { return me && me.countryId ? country(me.countryId) : null; }
function isAdmin() { return !!me && me.role === 'admin'; }
function users() { return Object.entries(W.users || {}).map(([uid, u]) => ({ ...u, uid })); }
function list(obj) { return Object.entries(obj || {}).map(([id, v]) => ({ ...v, id })); }
function toast(msg, kind = 'ok') { const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; $('#toasts').appendChild(t); setTimeout(() => t.remove(), 3500); }
function fail(e) { console.error(e); toast(errText(e), 'bad'); }
function errText(e) {
  const c = (e && e.code) || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Identifiant ou mot de passe incorrect.';
  if (c.includes('email-already-in-use')) return 'Cet identifiant existe déjà.';
  if (c.includes('weak-password')) return 'Mot de passe trop court (6 caractères minimum).';
  if (c.includes('permission') || String(e).includes('PERMISSION_DENIED')) return 'Action refusée par le serveur (permissions).';
  if (c.includes('network')) return 'Pas de connexion internet.';
  return (e && e.message) || String(e);
}

// ---------------- Démarrage ----------------
let booted = false;
(async function boot() {
  await Promise.resolve();   // laisse finir le chargement du script (HomeGlobe, MapGlobe…)
  HomeGlobe.init(); HomeGlobe.start();
  MapView.init($('#mapCanvas'), $('#minimap'));
  $('#mapAttr').onclick = (e) => { const a = e.target.closest('a[data-href]'); if (a) window.open(a.dataset.href); };
  bindMap(); bindUI(); Timeline.init();
  MapView.loadBase(); Vec.load().then(() => MapView.refresh()); OSM.start(); Editor.bind();
  Net.startWorld();
  for (const l of ['terrain', 'political', 'build']) Net.watchChunks(l, (layer, key, d) => MapView.applyRemote(layer, key, d), () => MapView.setLoaded(l));
  Net.on('data', onData);
  Net.on('auth', (u) => { me = u; applySession(); if (!booted) finishBoot(); renderAll(); if (isAdmin()) { setTimeout(() => Discord.start(), 4000); setTimeout(migrateRoads, 2500); } else Discord.stop(); });
  Net.on('me', (u) => { me = u; applySession(); });
  Net.on('connection', (c) => { $('#netBanner').classList.toggle('hidden', c || !booted); });
  setInterval(tick, 250);
  setTimeout(() => { if (!booted) finishBoot(); }, 6000);
  if (window.orealis) {
    window.orealis.onUpdate(onUpdate);
    window.orealis.version().then(v => { APP_VERSION = v; });
  }
})();
let APP_VERSION = '';
function finishBoot() {
  booted = true;
  $('#bootScreen').classList.add('gone');
  setTimeout(() => $('#bootScreen').remove(), 600);
  if (W.meta === null && !me) openSetup();
}
let renderTimer = null;
function onData(key) {
  if (key === 'meta' && W.meta === null && booted && !me) openSetup();
  if (key === 'meta' && W.meta && W.meta.seeded && W.meta.projV !== 2 && isAdmin() && !onData.asked) { onData.asked = true; setTimeout(() => confirmBox('🗺️ <b>Nouvelle carte officielle</b> (fond OpenStreetMap) et <b>ta nouvelle carte de 1880</b> sont prêtes.<br><br>Il faut convertir le monde une fois pour tout le monde : les villes, les rues dessinées et le relief peint sont déplacés au bon endroit, et les frontières sont remplacées par ta nouvelle carte.<br><br>Lancer la conversion maintenant ?', migrateWorld, false), 1500); }
  if (key === 'roads') { MapView.refresh(); migrateRoads(); }
  if ((key === 'discord' || key === 'discordReq') && currentPage === 'admin' && adminTab === 'discord' && !(document.activeElement && document.activeElement.matches('input, textarea, select'))) renderAdmin();
  if (key === 'discord' && isAdmin() && W.discord && W.discord.guildId && Discord.status === 'off' && !onData.dcTried) { onData.dcTried = true; Discord.start(); }
  if (key === 'countries') { MapView.scheduleLabels(); MapGlobe.dirty(); HomeGlobe.dirty(); }
  if (['markers', 'countries'].includes(key)) MapView.refresh();
  if (['timeline', 'wars', 'battles', 'news'].includes(key)) Timeline.draw();
  if (key === 'presence') renderOnline();
  if (key === 'wars' || key === 'battles') updateWarBadge();
  if (key === 'battles') Battle.onBattles && Battle.onBattles();
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => { if (!editingNow()) renderPage(currentPage); if (currentPage !== 'home') renderHome(); }, 200);
}
function editingNow() { const a = document.activeElement; return (currentPage === 'mycountry' || currentPage === 'admin') && a && a.matches && a.matches('input, textarea, select'); }

function onUpdate(d) {
  const bar = $('#updateBar');
  if (d.state === 'downloading') { bar.classList.remove('hidden'); bar.innerHTML = `⬇️ Mise à jour en cours… <b>${d.percent} %</b>`; }
  else if (d.state === 'ready') { bar.classList.remove('hidden'); bar.innerHTML = `✨ Version <b>${esc(d.version)}</b> prête. <button class="btn gold small" id="updNow">Redémarrer et installer</button>`; $('#updNow').onclick = () => window.orealis.installUpdate(); }
  else if (d.state === 'available') { bar.classList.remove('hidden'); bar.innerHTML = `Nouvelle version <b>${esc(d.version)}</b> trouvée, téléchargement…`; }
}

// ---------------- Horloge ----------------
function tick() {
  if (Date.now() - (tick.on || 0) > 5000) { tick.on = Date.now(); renderOnline(); }
  const t = now();
  $('#clockDate').textContent = fmtDate(t);
  $('#clockUtc').textContent = fmtTime(t);
  const c = W.world && W.world.clock; const sp = c ? c.speed : 1;
  const rp = !!(W.world && W.world.rp);
  $('#rpBadge').classList.toggle('hidden', !rp);
  $('#clockSpeed').textContent = sp === 0 ? '⏸ en pause' : rp ? '' : '▶ temps réel';
  const mc = myCountry();
  if (mc) {
    const lt = t + (mc.utcOffset || 0) * 3600000;
    const sameDay = new Date(lt).getUTCDate() === new Date(t).getUTCDate();
    const tzs = tzList(mc);
    $('#clockLocal').innerHTML = `Heure de <b>${esc(mc.name)}</b> : <b>${fmtTime(lt)}</b> <span class="tag">${fmtOffset(mc.utcOffset || 0)}</span>${tzs.length > 1 ? ` <span class="tag tz-more" title="${tzs.slice(1).map(o => fmtOffset(o) + ' : ' + fmtTime(t + o * 3600000, false)).join(' · ')}">+${tzs.length - 1} fuseau${tzs.length > 2 ? 'x' : ''}</span>` : ''}${sameDay ? '' : ' · ' + fmtDate(lt)}`;
  } else if (isAdmin()) $('#clockLocal').innerHTML = 'Mode <b>administrateur</b> · aucun pays';
  else $('#clockLocal').textContent = "Connecte-toi pour voir l'heure de ton pays";
  if (currentPage === 'admin' && adminTab === 'time') { const el = $('#adm-now'); if (el) el.innerHTML = `${fmtDate(t, true)}<br>${fmtTime(t)} UTC+0`; }
  if (MapView.getShow().timezones && currentPage === 'map' && Math.floor(Date.now() / 1000) !== tick.s) { tick.s = Math.floor(Date.now() / 1000); MapView.refresh(); }
  if (Math.floor(Date.now() / 1000) % 5 === 0 && tick.tl !== Math.floor(Date.now() / 5000)) { tick.tl = Math.floor(Date.now() / 5000); Timeline.draw(); }
}
function onlineList() {
  const t = Net.now();
  return Object.entries(W.presence || {}).filter(([, p]) => p.online && t - (p.at || 0) < 45000).map(([uid, p]) => ({ uid, ...p }));
}
function renderOnline() {
  const on = onlineList(), players = on.filter(p => !p.visitor), vis = on.length - players.length;
  $('#onlineCount').textContent = on.length + (on.length > 1 ? ' en ligne' : ' en ligne');
  $('#onlineChip').title = 'Clique pour voir qui est connecté';
  const pop = $('#onlinePop'); if (!pop || pop.classList.contains('hidden')) return;
  pop.innerHTML = `<div class="op-title">Connectés · ${on.length}</div>` + (players.map(p => { const c = p.countryId && country(p.countryId); return `<div class="op-row">${c ? `<span class="op-flag">${flagSVG(c.flag)}</span>` : '<span class="op-flag op-admin">★</span>'}<div><b>${esc(c ? c.name : p.name || '?')}</b><small>${p.role === 'admin' ? 'Administrateur' : esc(p.name || '')}${p.uid === (me && me.uid) ? ' · toi' : ''}</small></div><i class="op-dot"></i></div>`; }).join('') || '<div class="muted small">Aucun joueur connecté</div>') + (vis ? `<div class="op-row op-vis"><span class="op-flag">👁</span><div><b>${vis} visiteur${vis > 1 ? 's' : ''}</b><small>sur l'accueil, pas encore connecté${vis > 1 ? 's' : ''}</small></div><i class="op-dot"></i></div>` : '');
}
function isOnline(uid) { const p = W.presence && W.presence[uid]; return !!(p && p.online && Net.now() - (p.at || 0) < 60000); }

// ---------------- Navigation ----------------
let currentPage = 'home';
function go(page) {
  if (page === 'mycountry' && !myCountry()) return;
  if (page === 'admin' && !isAdmin()) return;
  if (currentPage === 'battle' && page !== 'battle') Battle.leave();
  currentPage = page;
  $$('#nav button').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $$('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + page));
  if (page === 'home') HomeGlobe.start(); else HomeGlobe.stop();
  if (page !== 'map') MapGlobe.hide();
  if (page === 'map') requestAnimationFrame(() => { MapView.resize(); MapView.refresh(); });
  renderPage(page);
}
function renderPage(p) {
  if (p === 'home') renderHome();
  if (p === 'nations') renderNations();
  if (p === 'news') renderNews();
  if (p === 'wars') War.render();
  if (p === 'mycountry' && !editorDirty) renderEditor($('#countryEditor'), myCountry(), false);
  if (p === 'admin' && !editorDirty) renderAdmin();
  if (p === 'map') refreshMapPanel();
}
function renderAll() { renderPage(currentPage); renderHome(); Timeline.draw(); renderOnline(); updateWarBadge(); }
function updateWarBadge() { const n = list(W.wars).filter(w => w.status === 'active').length; const b = $('#warCount'); b.textContent = n; b.classList.toggle('hidden', !n); }

function bindUI() {
  $('#resyncBtn').onclick = () => resyncMap();
  $('#onlineChip').onclick = (e) => { e.stopPropagation(); const p = $('#onlinePop'); p.classList.toggle('hidden'); renderOnline(); };
  document.addEventListener('click', (e) => { const p = $('#onlinePop'); if (p && !p.contains(e.target)) p.classList.add('hidden'); });
  $$('#nav button').forEach(b => b.onclick = () => go(b.dataset.page));
  document.addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (g) go(g.dataset.goto); });
  $('#loginBtn').onclick = () => openLogin();
  $('#heroLogin').onclick = () => me ? go(isAdmin() ? 'admin' : 'mycountry') : openLogin();
  $('#logoutBtn').onclick = async () => { await Net.logout(); go('home'); toast('Déconnecté'); };
  $('#nationSearch').oninput = renderNations;
  $('#newNewsBtn').onclick = () => openNewsEditor();
  $('#declareWarBtn').onclick = () => War.openDeclare();
  $$('#adminTabs button').forEach(b => b.onclick = () => { adminTab = b.dataset.tab; editorDirty = false; $$('#adminTabs button').forEach(x => x.classList.toggle('active', x === b)); renderAdmin(); });
  window.addEventListener('keydown', e => {
    if (e.target.matches('input, textarea, select')) return;
    if (e.key === 'Escape') { closeModal(); MapView.cancelPoly(); MapView.cancelRoad(); War.cancelZone(); cancelColorPick(); }
    if (currentPage !== 'map') return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey && k === 'z') { e.preventDefault(); MapView.undo(); }
    else if (e.ctrlKey && (k === 'y' || (e.shiftKey && k === 'z'))) { e.preventDefault(); MapView.redo(); }
    else if (!e.ctrlKey) {
      if (Editor.active) return;
      const map = { h: 'pan', i: 'info', b: 'brush', l: 'line', g: 'poly', e: 'eraser', v: 'marker', t: 'text', p: 'picker' };
      if (e.key === 'Enter') { if (MapView.roadActive()) MapView.finishRoad(); else MapView.finishPoly(); }
      if (map[k]) selectTool(map[k]);
      if (k === '+' || k === '=') MapView.zoomBy(1.4);
      if (k === '-') MapView.zoomBy(1 / 1.4);
      if (k === '[') setBrushSlider(+$('#brushSize').value - 4);
      if (k === ']') setBrushSlider(+$('#brushSize').value + 4);
    }
  });
}

// ---------------- Session ----------------
function applySession() {
  const logged = !!me && me.role !== 'none';
  $('#loginBtn').classList.toggle('hidden', !!me);
  $('#userChip').classList.toggle('hidden', !me);
  $$('.need-admin').forEach(e => e.classList.toggle('hidden', !isAdmin()));
  $$('.need-player').forEach(e => e.classList.toggle('hidden', !myCountry()));
  $$('.need-auth').forEach(e => e.classList.toggle('hidden', !logged));
  if (me) {
    const c = myCountry();
    $('#userName').textContent = c ? c.name : me.username;
    $('#userRole').textContent = isAdmin() ? 'Administrateur' : me.role === 'none' ? 'Compte désactivé' : 'Pays · ' + me.username;
    $('#userFlag').innerHTML = c ? flagSVG(c.flag) : `<img src="icons/${isAdmin() ? 'crown' : 'flag'}.png" style="object-fit:contain;background:#0b1328;padding:2px">`;
  }
  $('#heroLogin').textContent = me ? (isAdmin() ? "Ouvrir l'administration" : 'Gérer mon pays') : 'Rejoindre le monde';
  if (isAdmin()) MapView.setPerms({ paint: true, layers: ['terrain', 'political', 'build'], lockColor: null });
  else MapView.setPerms({ paint: false, layers: [], lockColor: null });
  if (!myCountry() && currentPage === 'mycountry') go('home');
  if (!isAdmin() && currentPage === 'admin') go('home');
  refreshMapPanel(); tick();
}

function openSetup() {
  const m = modal(`
    <img class="login-crest" src="icon.png">
    <h2 style="text-align:center">Bienvenue dans Orealis</h2>
    <div class="sub" style="text-align:center">Le serveur est neuf : crée le compte <b>administrateur</b> (le maître du monde).</div>
    <div class="field"><label>Identifiant administrateur</label><input id="stUser" value="admin" autocomplete="off"></div>
    <div class="field"><label>Mot de passe (6 caractères min.)</label><input id="stPwd" type="password"></div>
    <div class="err" id="stErr"></div>
    <button class="btn gold big" style="width:100%" id="stGo">Créer le monde</button>`);
  $('#stGo', m).onclick = async () => {
    const u = $('#stUser', m).value.trim(), p = $('#stPwd', m).value;
    if (!u || p.length < 6) return $('#stErr', m).textContent = 'Identifiant requis et mot de passe de 6 caractères minimum.';
    $('#stGo', m).disabled = true; $('#stGo', m).textContent = 'Création…';
    try { await Net.bootstrapAdmin(u, p); closeModal(); toast('Monde créé ! Chargement de la carte politique de 1880…'); setTimeout(seedPolitical, 1500); }
    catch (e) { $('#stErr', m).textContent = errText(e); $('#stGo', m).disabled = false; $('#stGo', m).textContent = 'Créer le monde'; }
  };
}
// charge les frontières de la carte d'origine dans la base (une seule fois)
async function seedPolitical() {
  if (!window.orealis) return toast("Disponible dans l'application", 'bad');
  const items = await window.orealis.initialPolitical();
  const keep = new Set(items.map(i => i.key)), extra = new Set(MapView.chunksOf('political').keys());
  try { for (const k of Object.keys(await Net.fetchChunks('political'))) extra.add(k); } catch (e) { console.error(e); }
  for (const k of extra) if (!keep.has(k)) items.push({ key: k, data: null });
  const m = modal(`<h2>Carte politique de 1880</h2><div class="sub">Envoi des frontières sur le serveur…</div><div class="meter"><i id="seedBar" style="width:0%"></i></div><p class="muted small" id="seedTxt"></p>`);
  let done = 0; MapView.dropPending('political');
  const write = async (it) => { for (let t = 0; t < 4; t++) { try { await Net.writeChunk('political', it.key, it.data); return; } catch (e) { await new Promise(r => setTimeout(r, 800 * (t + 1))); } } throw new Error('Envoi impossible du bloc ' + it.key); };
  for (let i = 0; i < items.length; i += 8) {
    await Promise.all(items.slice(i, i + 8).map(write));
    done = Math.min(items.length, i + 8);
    const bar = $('#seedBar', m); if (bar) bar.style.width = (done / items.length * 100) + '%';
    const tx = $('#seedTxt', m); if (tx) tx.textContent = `${done} / ${items.length} blocs`;
  }
  await MapView.resetLayer('political');
  for (const it of items) if (it.data) MapView.applyRemote('political', it.key, it.data, true);
  await Net.patch('meta', { seeded: true, seededV: 3, projV: 2 });
  Net.log('Carte politique initiale chargée');
  closeModal(); toast('Carte de 1880 chargée pour tout le monde ✔');
}

function openLogin(mode = 'player') {
  const m = modal(`
    <button class="close" data-close>✕</button>
    <img class="login-crest" src="icon.png">
    <h2 style="text-align:center">Connexion</h2>
    <div class="sub" style="text-align:center">Entre dans le Monde d'Orealis</div>
    <div class="login-tabs"><button data-m="player">🏳️ Pays (joueur)</button><button data-m="admin">👑 Administrateur</button></div>
    <div class="field"><label>Identifiant</label><input id="lgUser" autocomplete="off"></div>
    <div class="field"><label>Mot de passe</label><input id="lgPwd" type="password"></div>
    <div class="err" id="lgErr"></div>
    <button class="btn gold big" style="width:100%" id="lgGo">Se connecter</button>
    <p class="muted small" id="lgHint" style="text-align:center;margin:14px 0 0"></p>`);
  const setMode = (md) => { mode = md; $$('.login-tabs button', m).forEach(b => b.classList.toggle('active', b.dataset.m === md)); $('#lgHint', m).textContent = md === 'admin' ? 'Accès réservé aux administrateurs du monde.' : "Ton compte de pays est créé par un administrateur."; };
  $$('.login-tabs button', m).forEach(b => b.onclick = () => setMode(b.dataset.m));
  setMode(mode);
  const go_ = async () => {
    const u = $('#lgUser', m).value.trim(), p = $('#lgPwd', m).value;
    if (!u || !p) return;
    $('#lgGo', m).disabled = true; $('#lgErr', m).textContent = '';
    try {
      await Net.login(u, p);
      await new Promise(r => { const chk = () => (me ? r() : setTimeout(chk, 100)); chk(); });
      if (mode === 'admin' && me.role !== 'admin') { await Net.logout(); $('#lgErr', m).textContent = "Ce compte n'est pas administrateur."; $('#lgGo', m).disabled = false; return; }
      if (me.role === 'none') { await Net.logout(); $('#lgErr', m).textContent = 'Ce compte a été désactivé.'; $('#lgGo', m).disabled = false; return; }
      closeModal(); toast('Bienvenue, ' + (myCountry() ? myCountry().name : me.username) + ' !');
      Net.log('Connexion');
    } catch (e) { $('#lgErr', m).textContent = errText(e); $('#lgGo', m).disabled = false; }
  };
  $('#lgGo', m).onclick = go_;
  $('#lgPwd', m).onkeydown = e => { if (e.key === 'Enter') go_(); };
  setTimeout(() => $('#lgUser', m).focus(), 50);
}

// ---------------- Modales ----------------
function modal(html, opts = {}) {
  closeModal();
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${opts.wide ? 'wide' : ''}">${html}</div>`;
  bg.addEventListener('mousedown', e => { if (e.target === bg && !opts.sticky) closeModal(); });
  bg.addEventListener('click', e => { if (e.target.closest('[data-close]')) closeModal(); });
  $('#modalRoot').appendChild(bg);
  return bg.firstElementChild;
}
function closeModal() { $('#modalRoot').innerHTML = ''; }
function confirmBox(text, onYes, danger = true) {
  const m = modal(`<h2>Confirmation</h2><p class="sub">${text}</p><div class="actions"><button class="btn" data-close>Annuler</button><button class="btn ${danger ? 'danger' : 'gold'}" id="cfYes">Confirmer</button></div>`);
  $('#cfYes', m).onclick = () => { closeModal(); onYes(); };
}

// ---------------- Accueil ----------------
function renderHome() {
  const players = users().filter(u => u.role === 'player' && !u.disabled).length;
  const wars = list(W.wars).filter(w => w.status === 'active').length;
  $('#homeStats').innerHTML = [[countries().length, 'Nations', 'nations'], [players, 'Joueurs', 'people'], [new Date(now()).getUTCFullYear(), 'Année', 'calendar'], [wars, 'Guerres en cours', 'wars']]
    .map(([v, l, ic]) => `<div class="stat"><img class="stat-ic" src="icons/${ic}.png" alt=""><b>${v}</b><span>${l}</span></div>`).join('');
  const news = list(W.news).sort((a, b) => b.time - a.time).slice(0, 4);
  $('#homeNews').innerHTML = news.length ? news.map(n => { const c = country(n.author); return `<div class="item"><div class="date">${fmtShortDate(n.time)}</div><div><div class="t">${esc(n.title)}</div><div class="s">${c ? esc(c.name) : 'Communiqué officiel'}</div></div></div>`; }).join('') : '<div class="empty">Aucune dépêche pour l\'instant.</div>';
  const cs = countries();
  $('#homeNations').innerHTML = cs.length ? cs.slice(0, 12).map(c => `<div class="ns-item" data-cid="${c.id}"><div class="f">${flagSVG(c.flag)}</div><div>${esc(c.name)}</div></div>`).join('') : '<div class="empty" style="grid-column:1/-1">Aucune nation fondée. Les administrateurs créent les pays et leurs comptes.</div>';
  $$('#homeNations [data-cid]').forEach(el => el.onclick = () => openCountryDetail(el.dataset.cid));
}

// ---------------- Nations ----------------
function renderNations() {
  const q = ($('#nationSearch').value || '').toLowerCase();
  const l = countries().filter(c => (c.name + ' ' + c.official + ' ' + c.capital).toLowerCase().includes(q));
  $('#nationGrid').innerHTML = l.length ? l.map(c => {
    const atWar = list(W.wars).some(w => w.status === 'active' && (w.attacker === c.id || w.defender === c.id));
    const acc = users().find(u => u.countryId === c.id && !u.disabled);
    return `<div class="ncard" data-cid="${c.id}">
      <div class="banner">${flagSVG(c.flag, 450, 180)}</div>
      <div class="body">
        <h3><span class="dot" style="background:${c.color}"></span>${esc(c.name)} ${atWar ? '<span title="En guerre">⚔️</span>' : ''} ${acc && isOnline(acc.uid) ? '<span title="En ligne" style="color:var(--green);font-size:12px">● en ligne</span>' : ''}</h3>
        <div class="off">${esc(c.official)}</div>
        <div class="mini">
          <div><span>Capitale</span><br>${esc(c.capital || '—')}</div>
          <div><span>Régime</span><br>${esc(c.government)}</div>
          <div><span>Population</span><br>${fmtNum(c.population)}</div>
          <div><span>Fuseau${tzList(c).length > 1 ? 'x' : ''}</span><br>${tzLabel(c)}</div>
        </div>
      </div>
    </div>`; }).join('') : '<div class="empty" style="grid-column:1/-1">Aucune nation trouvée.</div>';
  $$('#nationGrid [data-cid]').forEach(el => el.onclick = () => openCountryDetail(el.dataset.cid));
}
function openCountryDetail(id) {
  const c = country(id); if (!c) return;
  const acc = users().find(u => u.countryId === id && !u.disabled);
  const lt = now() + (c.utcOffset || 0) * 3600000;
  const mc = myCountry();
  const atWarWithMe = mc && list(W.wars).some(w => w.status === 'active' && ((w.attacker === mc.id && w.defender === id) || (w.defender === mc.id && w.attacker === id)));
  const m = modal(`
    <button class="close" data-close>✕</button>
    <div class="detail-hero">
      <div class="flag-big">${flagSVG(c.flag)}</div>
      <div>
        <div class="eyebrow">${esc(c.government)}</div>
        <h2 style="font-size:30px">${esc(c.name)}</h2>
        <div class="sub" style="margin-bottom:10px">${esc(c.official)}</div>
        ${c.motto ? `<div style="font-family:Cinzel;color:var(--gold2);margin-bottom:10px">« ${esc(c.motto)} »</div>` : ''}
        <div class="muted small">Heure locale : ${tzList(c).map((o, i) => `<b style="color:var(--text)">${fmtTime(now() + o * 3600000, false)}</b> (${fmtOffset(o)}${i === 0 && tzList(c).length > 1 ? ', capitale' : ''})`).join(' · ')} · ${fmtDate(lt)}</div>
        <div class="muted small">Joueur : <b style="color:var(--text)">${acc ? esc(acc.username) + (isOnline(acc.uid) ? ' <span style="color:var(--green)">● en ligne</span>' : '') : '—'}</b></div>
      </div>
    </div>
    <div class="dl">
      <div><span>Capitale</span><span>${esc(c.capital || '—')}</span></div>
      <div><span>Chef d'État</span><span>${esc((c.leaderTitle ? c.leaderTitle + ' ' : '') + (c.leader || '—'))}</span></div>
      <div><span>Idéologie</span><span>${esc(c.ideology)}</span></div>
      <div><span>Population</span><span>${fmtNum(c.population)}</span></div>
      <div><span>Langue</span><span>${esc(c.language || '—')}</span></div>
      <div><span>Religion</span><span>${esc(c.religion || '—')}</span></div>
      <div><span>Monnaie</span><span>${esc(c.currency || '—')} ${c.currencyCode ? '(' + esc(c.currencyCode) + ')' : ''}</span></div>
      <div><span>PIB</span><span>${fmtNum(c.gdp)} M</span></div>
      <div><span>Armée de terre</span><span>${fmtNum(c.army)} soldats</span></div>
      <div><span>Marine</span><span>${fmtNum(c.navy)} navires</span></div>
      <div><span>Stabilité</span><span>${c.stability} %</span></div>
      <div><span>Hymne</span><span>${esc(c.anthem || '—')}</span></div>
    </div>
    ${c.description ? `<h3 style="margin:20px 0 8px;color:var(--gold2);font-size:16px">Histoire</h3><div class="prose">${esc(c.description)}</div>` : ''}
    ${c.relations ? `<h3 style="margin:20px 0 8px;color:var(--gold2);font-size:16px">Diplomatie</h3><div class="prose">${esc(c.relations)}</div>` : ''}
    <div class="actions" style="margin-top:20px">
      <button class="btn" id="cdMap">📍 Voir sur la carte</button>
      ${mc && mc.id !== id && !atWarWithMe ? '<button class="btn danger" id="cdWar">⚔️ Déclarer la guerre</button>' : ''}
      ${isAdmin() ? '<button class="btn gold" id="cdEdit">Modifier</button>' : ''}</div>`, { wide: true });
  $('#cdMap', m).onclick = () => { closeModal(); go('map'); const cap = list(W.markers).find(k => k.countryId === id && k.type === 'capital'); if (cap) setTimeout(() => MapView.centerOn(cap.x, cap.y, 0.25), 60); else toast('Aucune capitale placée pour ce pays.', 'bad'); };
  if ($('#cdWar', m)) $('#cdWar', m).onclick = () => { closeModal(); War.openDeclare(id); };
  if (isAdmin()) $('#cdEdit', m).onclick = () => { closeModal(); openAdminCountry(id); };
}

// ---------------- Journal ----------------
function renderNews() {
  const l = list(W.news).sort((a, b) => b.time - a.time);
  $('#newsList').innerHTML = l.map(n => {
    const c = country(n.author);
    const canDel = isAdmin() || (me && n.by === me.uid);
    return `<div class="news-card">
      ${c ? `<div class="nf">${flagSVG(c.flag)}</div>` : `<div class="nf official">${n.kind === 'war' ? '⚔️' : n.kind === 'battle' ? '💥' : n.kind === 'peace' ? '🕊️' : '📜'}</div>`}
      <div style="flex:1">
        <div class="meta">${fmtDate(n.time)} · ${c ? esc(c.name) : 'Communiqué officiel du monde'}</div>
        <h3>${esc(n.title)}</h3><p>${esc(n.text)}</p>
      </div>
      ${canDel ? `<button class="icon-btn" data-del="${n.id}" title="Supprimer">🗑</button>` : ''}
    </div>`;
  }).join('') || '<div class="empty">Le journal est vide.</div>';
  $$('#newsList [data-del]').forEach(b => b.onclick = () => confirmBox('Supprimer cette dépêche ?', () => Net.del('news/' + b.dataset.del).catch(fail)));
}
function postNews(title, text, kind = 'event', author = null, extra = {}) {
  return Net.add('news', { time: now(), title, text, author, kind, by: me ? me.uid : null }).then((id) => {
    setTimeout(() => Discord.fromNews(kind, title, text, author, extra), extra.delay || 0); return id;
  });
}
function openNewsEditor() {
  const c = myCountry();
  const m = modal(`<button class="close" data-close>✕</button><h2>Publier un communiqué</h2>
    <div class="sub">Daté du ${fmtDate(now())} · ${c ? 'au nom de ' + esc(c.name) : 'communiqué officiel'}</div>
    <div class="field"><label>Titre</label><input id="nwT" maxlength="120"></div>
    <div class="field"><label>Texte</label><textarea id="nwX" rows="7"></textarea></div>
    ${isAdmin() ? '<label class="check"><input type="checkbox" id="nwTl" checked> Ajouter à la frise chronologique</label>' : ''}
    <div class="actions"><button class="btn" data-close>Annuler</button><button class="btn gold" id="nwGo">Publier</button></div>`);
  $('#nwGo', m).onclick = async () => {
    const title = $('#nwT', m).value.trim(); if (!title) return;
    try {
      await postNews(title, $('#nwX', m).value.trim(), 'event', c ? c.id : null);
      if ($('#nwTl', m) && $('#nwTl', m).checked) await Timeline.add({ title, type: 'event', text: $('#nwX', m).value.trim() });
      Net.log('Communiqué : ' + title); closeModal(); toast('Communiqué publié');
    } catch (e) { fail(e); }
  };
}

// ---------------- Éditeur de pays ----------------
function getPath(o, p) { return p.split('.').reduce((a, k) => a == null ? a : a[k], o); }
function setPath(o, p, v) { const ks = p.split('.'); const last = ks.pop(); const t = ks.reduce((a, k) => (a[k] = a[k] ?? {}), o); t[last] = v; }
let editorTab = 'identity', editorDirty = false;

function renderEditor(root, c, adminMode) {
  if (!c) { root.innerHTML = '<div class="empty">Aucun pays.</div>'; return; }
  const draft = JSON.parse(JSON.stringify(c)); delete draft.id;
  const base = newCountry(c.name, c.color);
  for (const k of Object.keys(base)) if (draft[k] === undefined) draft[k] = base[k];
  draft.budget = { ...base.budget, ...(draft.budget || {}) }; draft.flag = { ...base.flag, ...(draft.flag || {}) };
  editorDirty = false;
  const tabs = [['identity', '🏛️ Identité'], ['flag', '🏳️ Drapeau'], ['gov', '⚖️ Gouvernement'], ['eco', '💰 Économie'], ['army', '⚔️ Armée'], ['society', '👥 Société & histoire']];
  root.innerHTML = `
    <div class="page-head"><div><div class="eyebrow">${adminMode ? "Administration · édition d'un pays" : 'Gouvernement de ta nation'}</div><h2>${esc(c.name)}</h2></div>
      <div class="row">${adminMode ? '<button class="btn" id="edBack">← Retour</button>' : '<button class="btn" id="edPwd">🔑 Mon mot de passe</button>'}<button class="btn gold" id="edSave">💾 Enregistrer les changements</button></div></div>
    <div class="editor">
      <div class="editor-side">
        <div class="flag-big" id="edFlag"></div>
        <h2 id="edName"></h2><div class="off" id="edOff"></div>
        <div class="kpis" id="edKpis"></div>
      </div>
      <div>
        <div class="tabs" id="edTabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${k === editorTab ? 'active' : ''}">${l}</button>`).join('')}</div>
        <div id="edBody"></div>
      </div>
    </div>`;
  const preview = () => {
    $('#edFlag', root).innerHTML = flagSVG(draft.flag);
    $('#edName', root).textContent = draft.name; $('#edOff', root).textContent = draft.official;
    const revenue = draft.gdp * draft.taxRate / 100;
    const pc = draft.population ? draft.gdp * 1e6 / draft.population : 0;
    const power = Math.round(draft.army / 1000 + draft.navy * 4 + draft.airforce * 2 + draft.budget.army * 3 + draft.industry * 2);
    const lt = now() + draft.utcOffset * 3600000;
    $('#edKpis', root).innerHTML = `
      <div class="kpi"><b>${fmtNum(draft.population)}</b><span>Habitants</span></div>
      <div class="kpi"><b>${fmtNum(draft.gdp)} M</b><span>PIB</span></div>
      <div class="kpi"><b>${fmtNum(revenue)} M</b><span>Recettes / an</span></div>
      <div class="kpi"><b>${fmtNum(pc)}</b><span>PIB / habitant</span></div>
      <div class="kpi"><b>${fmtNum(power)}</b><span>Puissance militaire</span></div>
      <div class="kpi"><b>${fmtTime(lt, false)}</b><span>Heure · ${tzLabel(draft)}</span></div>
      <div class="kpi" style="grid-column:1/-1"><span>Stabilité ${draft.stability} %</span><div class="meter"><i style="width:${draft.stability}%"></i></div><span style="margin-top:8px;display:block">Soutien populaire ${draft.approval} %</span><div class="meter"><i style="width:${draft.approval}%"></i></div></div>`;
  };
  const F = (k, label, type = 'text', extra = '') => {
    const v = getPath(draft, k);
    if (type === 'select') return `<div class="field"><label>${label}</label><select data-k="${k}">${extra.map(o => `<option ${o == v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
    if (type === 'textarea') return `<div class="field"><label>${label}</label><textarea data-k="${k}" rows="8">${esc(v)}</textarea></div>`;
    return `<div class="field"><label>${label}</label><input data-k="${k}" type="${type}" value="${esc(v)}" ${extra}></div>`;
  };
  const SL = (k, label, min, max, unit = '%') => `<div class="slider-row"><label>${label}</label><input type="range" data-k="${k}" min="${min}" max="${max}" value="${getPath(draft, k)}"><output data-o="${k}">${getPath(draft, k)}${unit}</output></div>`;
  const tzOpts = []; for (let o = -12; o <= 14; o++) tzOpts.push(o); tzOpts.push(-3.5, 3.5, 4.5, 5.5, 5.75, 6.5, 9.5); tzOpts.sort((a, b) => a - b);
  const body = () => {
    const b = $('#edBody', root);
    if (editorTab === 'identity') b.innerHTML = `<div class="card"><h3>Identité de la nation</h3>
      <div class="grid2">${F('name', 'Nom court')}${F('official', 'Nom officiel')}${F('capital', 'Capitale')}${F('demonym', 'Gentilé (habitants)')}${F('motto', 'Devise')}${F('anthem', 'Hymne national')}${F('founded', 'Année de fondation')}${F('discord.name', 'Ton pseudo Discord (pour être mentionné et recevoir le rôle de ta nation)')}
      </div>
      <div class="field"><label>Fuseaux horaires du pays <span class="muted small" style="text-transform:none;letter-spacing:0">— clique pour en ajouter ou en retirer (un ou plusieurs) · ★ = fuseau principal, celui de la capitale</span></label>
      <div class="tz-chips" id="tzChips"></div></div>
      <div class="color-row"><div class="field"><label>Couleur sur la carte</label><input type="color" data-k="color" value="${draft.color}" ${adminMode ? '' : 'disabled'}></div>
      <p class="muted small" style="align-self:flex-end;max-width:420px">${adminMode ? 'Couleur du territoire sur la carte politique (repeins les frontières si tu la changes).' : "La couleur du territoire est fixée par l'administrateur."}</p></div></div>`;
    if (editorTab === 'flag') b.innerHTML = `<div class="card"><h3>Motif du drapeau</h3>
      <div class="flag-patterns">${FLAG_PATTERNS.map(p => `<button data-pat="${p}" class="${draft.flag.pattern === p && !draft.flag.image ? 'active' : ''}">${flagSVG({ pattern: p, colors: draft.flag.colors }, 90, 60)}</button>`).join('')}</div>
      <div class="color-row">${[0, 1, 2].map(i => `<div class="field"><label>Couleur ${i + 1}</label><input type="color" data-k="flag.colors.${i}" value="${draft.flag.colors[i]}"></div>`).join('')}
      <div class="field"><label>Couleur emblème</label><input type="color" data-k="flag.emblemColor" value="${draft.flag.emblemColor}"></div></div>
      <h3>Emblème</h3><div class="emblems">${EMBLEMS.map(e => `<button data-emb="${e}" class="${draft.flag.emblem === e ? 'active' : ''}">${e || '∅'}</button>`).join('')}</div>
      <h3>Ou importer ton propre drapeau</h3>
      <div class="row"><input type="file" id="flagFile" accept="image/*" class="hidden"><button class="btn" id="flagUp">🖼️ Choisir une image…</button>${draft.flag.image ? '<button class="btn danger" id="flagRm">Retirer l\'image</button>' : ''}</div></div>`;
    if (editorTab === 'gov') b.innerHTML = `<div class="card"><h3>Pouvoir et institutions</h3><div class="grid2">
      ${F('government', 'Type de régime', 'select', GOVERNMENTS)}${F('ideology', 'Idéologie dominante', 'select', IDEOLOGIES)}
      ${F('leaderTitle', 'Titre du dirigeant')}${F('leader', 'Nom du dirigeant')}</div>
      ${SL('stability', 'Stabilité', 0, 100)}${SL('approval', 'Soutien populaire', 0, 100)}</div>
      <div class="card"><h3>Diplomatie</h3>${F('relations', 'Alliances, rivalités, traités…', 'textarea')}</div>`;
    if (editorTab === 'eco') {
      const tot = Object.values(draft.budget).reduce((a, x) => a + +x, 0);
      b.innerHTML = `<div class="card"><h3>Économie</h3><div class="grid3">
        ${F('currency', 'Monnaie')}${F('currencyCode', 'Code (ex. ORL)')}${F('gdp', 'PIB (millions)', 'number', 'min="0"')}
        ${F('treasury', 'Trésor (millions)', 'number')}${F('debt', 'Dette (millions)', 'number', 'min="0"')}${F('inflation', 'Inflation (%)', 'number', 'step="0.1"')}</div>
        ${SL('taxRate', "Taux d'imposition", 0, 90)}${SL('industry', 'Industrialisation', 0, 100)}</div>
        <div class="card"><h3>Répartition du budget <span class="muted small" id="budTot" style="font-family:Inter;margin-left:8px;color:${tot === 100 ? 'var(--green)' : 'var(--red)'}">total ${tot} %</span></h3>
        ${SL('budget.army', '⚔️ Défense', 0, 100)}${SL('budget.education', '🎓 Éducation', 0, 100)}${SL('budget.health', '⚕️ Santé', 0, 100)}${SL('budget.infra', '🛤️ Infrastructures', 0, 100)}${SL('budget.admin', '🏛️ Administration', 0, 100)}${SL('budget.research', '🔬 Recherche', 0, 100)}
        <button class="btn small" id="budNorm">Équilibrer à 100 %</button></div>`;
    }
    if (editorTab === 'army') b.innerHTML = `<div class="card"><h3>Forces armées</h3><div class="grid3">
      ${F('army', 'Armée de terre (soldats)', 'number', 'min="0"')}${F('navy', 'Marine (navires)', 'number', 'min="0"')}${F('airforce', 'Aviation (appareils)', 'number', 'min="0"')}</div>
      <label class="check"><input type="checkbox" data-k="conscription" ${draft.conscription ? 'checked' : ''}> Service militaire obligatoire</label>
      <p class="muted small">La taille de l'armée détermine le nombre d'unités dans les batailles (1 bataillon ≈ 10 000 soldats, max 40).</p></div>`;
    if (editorTab === 'society') b.innerHTML = `<div class="card"><h3>Peuple</h3><div class="grid3">
      ${F('population', 'Population', 'number', 'min="0"')}${F('language', 'Langue officielle')}${F('religion', "Religion d'État")}</div>
      ${SL('literacy', 'Alphabétisation', 0, 100)}</div>
      <div class="card"><h3>Histoire et description</h3>${F('description', "Raconte l'histoire de ta nation", 'textarea')}</div>`;
    $$('[data-k]', b).forEach(el => {
      const ev = el.type === 'range' || el.type === 'color' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' ? 'input' : 'change';
      el.addEventListener(ev, () => {
        let v = el.type === 'checkbox' ? el.checked : el.value;
        if (el.type === 'number' || el.type === 'range' || el.dataset.num !== undefined) v = parseFloat(v) || 0;
        setPath(draft, el.dataset.k, v); editorDirty = true;
        const o = $(`[data-o="${el.dataset.k}"]`, b); if (o) o.textContent = v + '%';
        if (el.dataset.k.startsWith('budget.')) { const tot = Object.values(draft.budget).reduce((a, x) => a + +x, 0); const t = $('#budTot', b); t.textContent = 'total ' + tot + ' %'; t.style.color = tot === 100 ? 'var(--green)' : 'var(--red)'; }
        if (el.dataset.k.startsWith('flag.colors')) $$('.flag-patterns button', b).forEach(btn => btn.innerHTML = flagSVG({ pattern: btn.dataset.pat, colors: draft.flag.colors }, 90, 60));
        preview();
      });
    });
    const tzc = $('#tzChips', b);
    if (tzc) {
      const draw = () => {
        const sel = tzList(draft);
        tzc.innerHTML = tzOpts.map(o => { const on = sel.includes(o), main = o === sel[0]; return `<button class="tzc ${on ? 'on' : ''} ${main ? 'main' : ''}" data-tz="${o}" title="${fmtOffset(o)} — ${fmtTime(now() + o * 3600000, false)}">${on ? `<i data-main="${o}" title="Fuseau principal">${main ? '★' : '☆'}</i>` : ''}${fmtOffset(o).replace('UTC', '')}</button>`; }).join('');
        $$('[data-tz]', tzc).forEach(btn => btn.onclick = (e) => {
          const o = parseFloat(btn.dataset.tz); let l = tzList(draft);
          if (e.target.dataset.main !== undefined) { draft.utcOffset = o; }
          else if (l.includes(o)) { if (l.length === 1) return toast('Il faut au moins un fuseau.', 'bad'); l = l.filter(x => x !== o); if (draft.utcOffset === o) draft.utcOffset = l[0]; draft.timezones = l; }
          else { draft.timezones = [...l, o].sort((a, b) => a - b); }
          if (!draft.timezones) draft.timezones = tzList(draft);
          editorDirty = true; draw(); preview();
        });
      };
      draw();
    }
    $$('[data-pat]', b).forEach(el => el.onclick = () => { draft.flag.pattern = el.dataset.pat; draft.flag.image = ''; editorDirty = true; body(); preview(); });
    $$('[data-emb]', b).forEach(el => el.onclick = () => { draft.flag.emblem = el.dataset.emb; editorDirty = true; $$('[data-emb]', b).forEach(x => x.classList.toggle('active', x === el)); preview(); });
    const up = $('#flagUp', b); if (up) { up.onclick = () => $('#flagFile', b).click(); $('#flagFile', b).onchange = e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => resizeImage(r.result, 450, 300).then(url => { draft.flag.image = url; editorDirty = true; body(); preview(); }); r.readAsDataURL(f); }; }
    const rm = $('#flagRm', b); if (rm) rm.onclick = () => { draft.flag.image = ''; editorDirty = true; body(); preview(); };
    const bn = $('#budNorm', b); if (bn) bn.onclick = () => { const tot = Object.values(draft.budget).reduce((a, x) => a + +x, 0) || 1; let acc = 0; const ks = Object.keys(draft.budget); ks.forEach((k, i) => { draft.budget[k] = i === ks.length - 1 ? 100 - acc : Math.round(draft.budget[k] / tot * 100); acc += draft.budget[k]; }); editorDirty = true; body(); preview(); };
  };
  $$('#edTabs button', root).forEach(btn => btn.onclick = () => { editorTab = btn.dataset.t; $$('#edTabs button', root).forEach(x => x.classList.toggle('active', x === btn)); body(); });
  $('#edSave', root).onclick = async () => {
    try { await Net.put('countries/' + c.id, draft); editorDirty = false; Net.log('Pays modifié : ' + draft.name); toast('Changements enregistrés pour ' + draft.name); applySession(); }
    catch (e) { fail(e); }
  };
  const back = $('#edBack', root); if (back) back.onclick = () => { editorDirty = false; renderAdmin(); };
  const pw = $('#edPwd', root); if (pw) pw.onclick = openChangePassword;
  body(); preview();
}
function openChangePassword() {
  const m = modal(`<button class="close" data-close>✕</button><h2>Changer mon mot de passe</h2><div class="field"><label>Nouveau mot de passe</label><input id="cpN" type="password"></div><div class="actions"><button class="btn" data-close>Annuler</button><button class="btn gold" id="cpGo">Valider</button></div>`);
  $('#cpGo', m).onclick = async () => { try { await Net.changeMyPassword($('#cpN', m).value); closeModal(); toast('Mot de passe changé'); } catch (e) { if (String(e.code).includes('recent-login')) toast('Reconnecte-toi puis réessaie.', 'bad'); else fail(e); } };
}
function resizeImage(url, mw, mh) {
  return new Promise(res => { const im = new Image(); im.onload = () => { const k = Math.min(1, mw / im.width, mh / im.height); const c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k; c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/png')); }; im.src = url; });
}

// ---------------- Discord (onglet admin) ----------------
const DS = { info: null, an: null, map: {}, has: null, loading: false };
async function renderDiscordAdmin(b) {
  if (!Discord.available()) { b.innerHTML = `<div class="card"><h3>💬 Discord</h3><p class="muted">Disponible dans l'application installée.</p></div>`; return; }
  if (DS.has === null) { DS.has = await Discord.hasToken(); if (DS.has && !DS.info) DS.info = await Discord.info().catch(() => null); }
  const C = W.discord || {}, linked = !!C.guildId, chans = C.channels || {};
  const st = { on: '🟢 Bot en ligne (sur ce PC)', connecting: '🟡 Connexion au Discord…', other: '🔵 ' + Discord.statusMsg, error: '🔴 ' + Discord.statusMsg, off: DS.has ? '⚪ Bot arrêté' : '⚪ Pas de bot sur ce PC' }[Discord.status] || '';
  const reqs = Object.entries(W.discordReq || {}).map(([id, r]) => ({ id, ...r })).sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.at - a.at);
  const kinds = Object.entries(Discord.KINDS);
  b.innerHTML = `
  <div class="card dc-hero"><div class="dc-logo">💬</div><div style="flex:1"><h3 style="margin:0">Serveur Discord ${linked ? '« ' + esc(C.guildName || '') + ' »' : ''}</h3>
    <div class="muted small">${linked ? `Relié · ${Object.keys(chans).length} salons · bot <b>${esc(C.botName || '')}</b> · ${st}` : "Pas encore relié. Suis les étapes : c'est à faire une seule fois."}${Discord.statusMsg && Discord.status === 'connecting' ? '<br>' + esc(Discord.statusMsg) : ''}</div></div>
    ${DS.has ? `<button class="btn small" id="dcRestart">↻ Redémarrer le bot</button>` : ''}</div>

  <div class="card"><h3>① Créer le bot <span class="muted small" style="font-family:Inter">(sur le site de Discord, 2 minutes)</span></h3>
    <ol class="dc-steps">
      <li>Ouvre le <a href="#" id="dcPortal">portail des développeurs Discord</a> → <b>New Application</b> → nomme-la « Orealis ».</li>
      <li>Onglet <b>Bot</b> → active <b>Message Content Intent</b> et <b>Server Members Intent</b> → <b>Save</b>.</li>
      <li>Toujours dans <b>Bot</b> → <b>Reset Token</b> → <b>Copy</b>, puis colle le jeton ici (il reste chiffré sur ce PC, il n'est jamais envoyé aux autres joueurs).</li>
    </ol>
    <div class="row" style="gap:8px"><input type="password" id="dcTok" placeholder="${DS.has ? '•••••••• jeton enregistré sur ce PC' : 'Colle le jeton du bot ici'}" style="flex:1"><button class="btn gold" id="dcTokGo">Enregistrer</button>${DS.has ? '<button class="btn danger" id="dcTokRm">Retirer</button>' : ''}</div>
    ${DS.info ? `<p class="small" style="margin-top:10px">✅ Bot reconnu : <b>${esc(DS.info.bot.username)}</b></p>` : ''}</div>

  <div class="card ${DS.info ? '' : 'dc-off'}"><h3>② Inviter le bot sur le serveur</h3>
    <p class="muted small">Ouvre le lien, choisis « Oréalis » et valide (il faut être propriétaire ou admin du serveur).</p>
    <div class="row" style="gap:8px"><button class="btn gold" id="dcInvite" ${DS.info ? '' : 'disabled'}>➕ Inviter le bot sur Oréalis</button>
    ${DS.info ? `<span class="small muted">Serveurs du bot : ${DS.info.guilds.map(g => '<b>' + esc(g.name) + '</b>').join(', ') || 'aucun pour l\'instant'}</span>` : ''}</div></div>

  <div class="card ${DS.info && DS.info.guilds.length ? '' : 'dc-off'}"><h3>③ Analyser les salons et relier</h3>
    <div class="row" style="gap:8px;margin-bottom:10px">${DS.info && DS.info.guilds.length ? `<select id="dcGuild">${DS.info.guilds.map(g => `<option value="${g.id}" ${g.id === (C.guildId || '1400456483476607117') ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>` : ''}<button class="btn" id="dcAnalyze" ${DS.info && DS.info.guilds.length ? '' : 'disabled'}>🔎 Analyser les salons</button></div>
    ${DS.an ? `<table class="dc-map"><tr><th>Usage</th><th>Salon Discord</th><th></th></tr>${kinds.map(([k, K]) => `<tr><td>${K.label}</td><td><select data-kind="${k}"><option value="">— aucun —</option>${DS.an.channels.map(c => `<option value="${c.id}" ${DS.map[k] === c.id ? 'selected' : ''}>#${esc(c.name)}${c.cat ? ' · ' + esc(c.cat) : ''}</option>`).join('')}</select></td><td>${DS.map[k] ? '<span class="tag ok">trouvé</span>' : `<button class="btn small" data-mk="${k}">Créer le salon</button>`}</td></tr>`).join('')}</table>
    <button class="btn gold" id="dcLink" style="margin-top:12px">🔗 Relier ces salons (webhooks + commandes du bot)</button>` : linked ? `<div class="dl">${kinds.map(([k, K]) => `<div><span>${K.label}</span><span>${chans[k] ? '#' + esc(chans[k].name) : '—'}</span></div>`).join('')}</div>` : ''}</div>

  <div class="card ${linked ? '' : 'dc-off'}"><h3>④ Annonces automatiques</h3>
    <div class="dc-events">${Object.entries(Discord.EVENTS).map(([k, [kind, label]]) => `<label class="check"><input type="checkbox" data-ev="${k}" ${(C.events || {})[k] === false ? '' : 'checked'}> ${label} <span class="muted small">→ ${chans[kind] ? '#' + esc(chans[kind].name) : 'salon non relié'}</span></label>`).join('')}</div></div>

  <div class="card ${linked ? '' : 'dc-off'}"><h3>📣 Publier une annonce</h3>
    <div class="grid2"><div class="field"><label>Titre</label><input id="dcAT" placeholder="Ex. : Grande session ce soir !"></div>
    <div class="field"><label>Salon</label><select id="dcAK">${kinds.filter(([k]) => chans[k]).map(([k, K]) => `<option value="${k}">${K.label}</option>`).join('')}</select></div></div>
    <div class="field"><label>Message</label><textarea id="dcAX" rows="4"></textarea></div>
    <div class="row" style="gap:16px;flex-wrap:wrap"><label class="check"><input type="checkbox" id="dcAE"> Mentionner @everyone</label><label class="check"><input type="checkbox" id="dcAM"> Joindre la vue actuelle de la carte</label><span style="flex:1"></span><button class="btn gold" id="dcAGo">Publier sur Discord</button></div></div>

  <div class="card ${linked ? '' : 'dc-off'}"><h3>🏗️ Demandes de construction <span class="muted small" style="font-family:Inter">(salon ${chans.constructions ? '#' + esc(chans.constructions.name) : 'des constructions'} + commande /construire)</span></h3>
    ${reqs.length ? `<div class="dc-reqs">${reqs.slice(0, 40).map(r => `<div class="dc-req ${r.status}"><div><b>${esc(r.author)}</b> <span class="muted small">${new Date(r.at).toLocaleString('fr-FR')} · ${fmtDate(r.game || now())}</span><div>${esc(r.text)}</div>${r.note ? `<div class="muted small">Note : ${esc(r.note)}</div>` : ''}</div>
      ${r.status === 'pending' ? `<div class="row" style="gap:6px"><button class="btn small gold" data-acc="${r.id}">✅ Accepter</button><button class="btn small danger" data-ref="${r.id}">❌ Refuser</button></div>` : `<span class="tag ${r.status === 'accepted' ? 'ok' : 'bad'}">${r.status === 'accepted' ? 'acceptée' : 'refusée'}</span>`}</div>`).join('')}</div>` : '<p class="muted small">Aucune demande. Les joueurs écrivent dans le salon des constructions ou utilisent /construire.</p>'}</div>

  <div class="card ${linked ? '' : 'dc-off'}"><h3>🔗 Joueurs et rôles</h3>
    <p class="muted small">Chaque pays indique son pseudo Discord (dans « Mon pays » ou ci-dessous). Le bot trouve le membre, le mentionne dans les annonces et lui donne le rôle de sa nation (avec sa couleur).</p>
    <table class="dc-map"><tr><th>Nation</th><th>Pseudo Discord</th><th></th></tr>${countries().map(c => `<tr><td><span class="dot" style="background:${c.color}"></span>${esc(c.name)}</td><td><input data-dn="${c.id}" value="${esc((c.discord || {}).name || '')}" placeholder="pseudo"></td><td>${c.discord && c.discord.id ? '<span class="tag ok">relié</span>' : ''}</td></tr>`).join('')}</table>
    <div class="row" style="gap:8px;margin-top:10px"><button class="btn" id="dcResolve">🔎 Retrouver les membres</button><button class="btn gold" id="dcRoles">🎖️ Créer / mettre à jour les rôles des nations</button></div></div>`;

  const busy = async (btn, fn) => { if (btn) { btn.disabled = true; btn.dataset.t = btn.textContent; btn.textContent = '…'; } try { await fn(); } catch (e) { fail(e); } finally { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.textContent = btn.dataset.t; } } };
  $('#dcPortal').onclick = (e) => { e.preventDefault(); window.open('https://discord.com/developers/applications'); };
  $('#dcTokGo').onclick = () => busy($('#dcTokGo'), async () => {
    const t = $('#dcTok').value.trim(); if (!t) return;
    const r = await Discord.setToken(t); if (!r.ok) return toast(r.msg, 'bad');
    DS.has = true; DS.info = await Discord.info(); toast('Bot reconnu : ' + DS.info.bot.username); renderAdmin(); Discord.start();
  });
  if ($('#dcTokRm')) $('#dcTokRm').onclick = () => confirmBox('Retirer le jeton du bot de ce PC ? Le bot s\'arrêtera (les annonces par webhook continuent).', async () => { await Discord.setToken(null); DS.has = false; DS.info = null; renderAdmin(); }, false);
  if ($('#dcRestart')) $('#dcRestart').onclick = () => { Discord.stop(); setTimeout(() => Discord.start(), 500); };
  $('#dcInvite').onclick = () => DS.info && window.open(DS.info.invite);
  if ($('#dcAnalyze')) $('#dcAnalyze').onclick = () => busy($('#dcAnalyze'), async () => {
    DS.info = await Discord.info(); const g = $('#dcGuild') ? $('#dcGuild').value : DS.info.guilds[0].id;
    const a = await Discord.analyze(g); if (!a.ok) return toast(a.msg, 'bad');
    DS.an = { ...a, guildId: g }; DS.map = { ...a.map, ...Object.fromEntries(Object.entries(C.channels || {}).filter(([, v]) => a.channels.some(c => c.id === v.id)).map(([k, v]) => [k, v.id])) };
    toast(`${a.channels.length} salons analysés · ${Object.keys(DS.map).length} reconnus`); renderAdmin();
  });
  $$('[data-kind]', b).forEach(el => el.onchange = () => { DS.map[el.dataset.kind] = el.value || undefined; });
  $$('[data-mk]', b).forEach(el => el.onclick = () => busy(el, async () => {
    const ch = await Discord.createChannel(DS.an.guildId, el.dataset.mk); if (!ch) return toast('Création refusée : donne au bot « Gérer les salons ».', 'bad');
    DS.an.channels.push({ id: ch.id, name: ch.name, cat: '' }); DS.map[el.dataset.mk] = ch.id; toast('Salon #' + ch.name + ' créé'); renderAdmin();
  }));
  if ($('#dcLink')) $('#dcLink').onclick = () => busy($('#dcLink'), async () => {
    const g = DS.info.guilds.find(x => x.id === DS.an.guildId) || {};
    const names = Object.fromEntries(DS.an.channels.map(c => [c.id, c.name]));
    const r = await Discord.link(DS.an.guildId, g.name || '', Object.fromEntries(Object.entries(DS.map).filter(([, v]) => v)), names);
    if (!r.ok) return toast(r.msg, 'bad');
    DS.an = null; toast('Serveur relié ! Une annonce de bienvenue a été publiée.'); renderAdmin();
  });
  $$('[data-ev]', b).forEach(el => el.onchange = () => Net.patch('config/discord/events', { [el.dataset.ev]: el.checked }).catch(fail));
  if ($('#dcAGo')) $('#dcAGo').onclick = () => busy($('#dcAGo'), async () => {
    const t = $('#dcAT').value.trim(), x = $('#dcAX').value.trim(); if (!t && !x) return;
    const ok = await Discord.manual($('#dcAK').value, t || 'Annonce', x, $('#dcAE').checked, $('#dcAM').checked);
    toast(ok ? 'Annonce publiée sur Discord' : "L'annonce n'a pas pu partir", ok ? 'ok' : 'bad'); if (ok) { $('#dcAT').value = ''; $('#dcAX').value = ''; }
  });
  $$('[data-acc]', b).forEach(el => el.onclick = () => Discord.decide(el.dataset.acc, true).catch(fail));
  $$('[data-ref]', b).forEach(el => el.onclick = () => { const m = modal(`<h2>Refuser la demande</h2><div class="field"><label>Raison (facultatif)</label><input id="rfN"></div><div class="actions"><button class="btn" data-close>Annuler</button><button class="btn danger" id="rfGo">Refuser</button></div>`); $('#rfGo', m).onclick = () => { Discord.decide(el.dataset.ref, false, $('#rfN', m).value.trim()).catch(fail); closeModal(); }; });
  $$('[data-dn]', b).forEach(el => el.onchange = () => Net.patch('countries/' + el.dataset.dn + '/discord', { name: el.value.trim(), id: null }).catch(fail));
  $('#dcResolve').onclick = () => busy($('#dcResolve'), async () => { const r = await Discord.resolveMembers(); if (!r.ok) return toast(r.msg, 'bad'); toast(`${r.n} joueur(s) retrouvé(s)${r.miss.length ? ' · introuvables : ' + r.miss.join(', ') : ''}`); });
  $('#dcRoles').onclick = () => busy($('#dcRoles'), async () => { const r = await Discord.syncRoles(); if (!r.ok) return toast(r.msg, 'bad'); toast(`Rôles des nations à jour · ${r.n} joueur(s) ont reçu leur rôle`); });
}

// ---------------- Administration ----------------
let adminTab = 'accounts';
function renderAdmin() {
  const b = $('#adminBody'); if (!b || !isAdmin()) return;
  if (adminTab === 'accounts') {
    const used = new Set(countries().map(c => (c.color || '').toLowerCase()));
    const free = MAP_PALETTE.filter(c => !used.has(c));
    const unassigned = countries().filter(c => !users().some(u => u.countryId === c.id && !u.disabled));
    b.innerHTML = `
      <div class="card"><h3>➕ Créer un compte</h3>
        <div class="grid3">
          <div class="field"><label>Identifiant</label><input id="naUser" autocomplete="off"></div>
          <div class="field"><label>Mot de passe (6 min.)</label><input id="naPwd" autocomplete="off"></div>
          <div class="field"><label>Rôle</label><select id="naRole"><option value="player">Pays (joueur normal)</option><option value="admin">Administrateur</option></select></div>
        </div>
        <div class="grid3" id="naCountryBox">
          <div class="field"><label>Pays</label><select id="naMode"><option value="new">Créer un nouveau pays</option>${unassigned.map(c => `<option value="${c.id}">Lier à : ${esc(c.name)}</option>`).join('')}</select></div>
          <div class="field" id="naNameF"><label>Nom du nouveau pays</label><input id="naName"></div>
          <div class="field" id="naColF"><label>Couleur sur la carte</label><div class="row"><input type="color" id="naColor" value="${pendingColor || free[0] || '#c0392b'}"><button class="btn small" id="naPick" title="Clique sur un territoire de la carte">🎯 Choisir sur la carte</button></div></div>
        </div>
        <button class="btn gold" id="naGo">Créer le compte</button>
      </div>
      ${free.length ? `<div class="card"><h3>🗺️ Territoires de la carte sans pays (${free.length})</h3>
        <p class="muted small" style="margin-top:-8px">Chaque couleur de la carte de 1880 peut devenir un pays : clique sur une couleur pour la nommer.</p>
        <div class="row" style="flex-wrap:wrap;gap:6px">${free.map(c => `<button class="sw-btn" data-free="${c}" title="${c}" style="width:34px;height:26px;border-radius:6px;border:1px solid rgba(255,255,255,.25);background:${c}"></button>`).join('')}</div></div>` : ''}
      <div class="card"><h3>👥 Comptes (${users().filter(u => !u.disabled).length})</h3>
        <table class="tbl"><tr><th>Identifiant</th><th>Rôle</th><th>Pays</th><th>Statut</th><th></th></tr>
        ${users().filter(u => !u.disabled).map(a => { const c = country(a.countryId); return `<tr>
          <td><b>${esc(a.username)}</b></td><td><span class="badge ${a.role}">${a.role === 'admin' ? 'ADMIN' : 'PAYS'}</span></td>
          <td>${c ? `<span class="tf">${flagSVG(c.flag)}</span>${esc(c.name)}` : '<span class="muted">—</span>'}</td>
          <td>${isOnline(a.uid) ? '<span style="color:var(--green)">● en ligne</span>' : '<span class="muted">hors ligne</span>'}</td>
          <td style="text-align:right">${a.role === 'player' ? `<select class="btn small" data-link="${a.uid}"><option value="">Changer de pays…</option>${countries().map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>` : ''} ${a.uid !== me.uid ? `<button class="btn small danger" data-delacc="${a.uid}">Désactiver</button>` : ''}</td></tr>`; }).join('')}
        </table><p class="muted small">Un joueur change lui-même son mot de passe depuis « Mon pays ».</p></div>
      <div class="card"><h3>🏳️ Pays (${countries().length})</h3>
        ${countries().length ? `<table class="tbl"><tr><th>Nation</th><th>Régime</th><th>Population</th><th>Fuseau</th><th>Joueur</th><th></th></tr>
        ${countries().map(c => { const a = users().find(x => x.countryId === c.id && !x.disabled); return `<tr>
          <td><span class="tf">${flagSVG(c.flag)}</span><b>${esc(c.name)}</b> <span class="dot" style="background:${c.color};margin-left:6px"></span></td>
          <td class="muted">${esc(c.government)}</td><td>${fmtNum(c.population)}</td><td>${tzLabel(c)}</td><td>${a ? esc(a.username) : '<span class="muted">libre</span>'}</td>
          <td style="text-align:right"><button class="btn small" data-editc="${c.id}">✏️ Modifier</button> <button class="btn small danger" data-delc="${c.id}">Supprimer</button></td></tr>`; }).join('')}</table>` : '<div class="empty">Aucun pays.</div>'}
        <button class="btn" id="ncOnly" style="margin-top:14px">➕ Créer un pays sans joueur (PNJ)</button></div>`;
    const syncMode = () => { const isP = $('#naRole').value === 'player'; $('#naCountryBox').classList.toggle('hidden', !isP); const nw = $('#naMode').value === 'new'; $('#naNameF').classList.toggle('hidden', !nw); $('#naColF').classList.toggle('hidden', !nw); };
    $('#naRole').onchange = syncMode; $('#naMode').onchange = syncMode; syncMode();
    if (pendingForm) { $('#naUser').value = pendingForm.u || ''; $('#naPwd').value = pendingForm.p || ''; $('#naName').value = pendingForm.n || ''; pendingForm = null; }
    $('#naPick').onclick = (e) => { e.preventDefault(); pendingForm = { u: $('#naUser').value, p: $('#naPwd').value, n: $('#naName').value }; pickColorOnMap(col => { pendingColor = col; go('admin'); }); };
    $('#naGo').onclick = async () => {
      const u = $('#naUser').value.trim(), p = $('#naPwd').value, role = $('#naRole').value;
      if (!u || p.length < 6) return toast('Identifiant et mot de passe (6 caractères min.) requis', 'bad');
      $('#naGo').disabled = true;
      try {
        let countryId = null;
        if (role === 'player') {
          if ($('#naMode').value === 'new') {
            const name = $('#naName').value.trim(); if (!name) { $('#naGo').disabled = false; return toast('Donne un nom au pays', 'bad'); }
            const c = newCountry(name, $('#naColor').value); countryId = c.id; delete c.id;
            await Net.put('countries/' + countryId, c); Net.log('Pays fondé : ' + name); Discord.announce('country', { title: '🏳️ Une nouvelle nation : ' + name, text: "Une nouvelle puissance entre dans l'Histoire d'Orealis.", countryId });
          } else countryId = $('#naMode').value;
        }
        await Net.createAccount(u, p, role, countryId);
        Net.log('Compte créé : ' + u); toast('Compte « ' + u + ' » créé');
      } catch (e) { fail(e); }
      $('#naGo').disabled = false; renderAdmin();
    };
    $$('[data-free]').forEach(el => el.onclick = () => quickCountryFromColor(el.dataset.free));
    $$('[data-link]').forEach(el => el.onchange = () => { if (!el.value) return; Net.patch('users/' + el.dataset.link, { countryId: el.value }).then(() => toast('Pays du joueur modifié')).catch(fail); });
    $$('[data-delacc]').forEach(el => el.onclick = () => { const a = W.users[el.dataset.delacc]; confirmBox(`Désactiver le compte <b>${esc(a.username)}</b> ? Il ne pourra plus se connecter (son pays est conservé).`, () => Net.patch('users/' + el.dataset.delacc, { disabled: true, countryId: null }).then(() => Net.log('Compte désactivé : ' + a.username)).catch(fail)); });
    $$('[data-editc]').forEach(el => el.onclick = () => openAdminCountry(el.dataset.editc));
    $$('[data-delc]').forEach(el => el.onclick = () => { const c = country(el.dataset.delc); confirmBox(`Supprimer la nation <b>${esc(c.name)}</b> ? Ses villes seront supprimées. Le territoire peint reste sur la carte.`, async () => {
      const upd = { ['countries/' + c.id]: null };
      for (const mk of list(W.markers)) if (mk.countryId === c.id) upd['markers/' + mk.id] = null;
      for (const u of users()) if (u.countryId === c.id) upd['users/' + u.uid + '/countryId'] = null;
      await Net.multi(upd).catch(fail); Net.log('Pays supprimé : ' + c.name);
    }); });
    $('#ncOnly').onclick = () => quickCountryFromColor(free[0] || '#c0392b');
  }
  if (adminTab === 'time') {
    const t = now(); const d = new Date(t);
    const dateVal = `${String(d.getUTCFullYear()).padStart(4, '0')}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
    const rp = !!(W.world && W.world.rp), sp = W.world && W.world.clock ? W.world.clock.speed : 1;
    b.innerHTML = `
      <div class="card"><h3>🕰️ Heure actuelle du monde</h3><div class="time-big" id="adm-now">${fmtDate(t, true)}<br>${fmtTime(t)} UTC+0</div>
        <p class="muted" style="margin-bottom:0">Le temps avance en continu pour tout le monde : <b>1 h en jeu = 1 h réelle</b>. Pendant une session RP, il passe à <b>×5</b>.</p></div>
      <div class="card"><h3>🎭 Session RP</h3>
        <p class="muted" style="margin-top:-6px">${rp ? '<b style="color:#ff9a94">Une session RP est en cours</b> : le temps avance 5 fois plus vite.' : 'Aucune session RP en cours.'}</p>
        <div class="row" style="gap:8px">${rp ? '<button class="btn" id="rpStop">⏹ Terminer la session RP (retour ×1)</button>' : '<button class="btn gold" id="rpStart">▶ Lancer une session RP (×5)</button>'}
        ${sp === 0 ? '<button class="btn" id="tResume">▶ Reprendre le temps</button>' : '<button class="btn danger" id="tPause">⏸ Mettre le temps en pause</button>'}</div></div>
      <div class="card"><h3>📅 Changer la date et l'heure (UTC+0)</h3>
        <div class="grid3"><div class="field"><label>Date</label><input type="date" id="tDate" value="${dateVal}"></div>
        <div class="field"><label>Heure</label><input type="time" id="tTime" step="1" value="${fmtTime(t)}"></div>
        <div class="field"><label>&nbsp;</label><button class="btn gold" id="tSet">Appliquer</button></div></div>
        <div class="row" style="flex-wrap:wrap;gap:8px">
          ${[['+1 heure', 3600e3], ['+6 heures', 6 * 3600e3], ['+1 jour', 864e5], ['+1 semaine', 7 * 864e5]].map(([l, v]) => `<button class="btn small" data-add="${v}">${l}</button>`).join('')}
          <button class="btn small" data-mon="1">+1 mois</button><button class="btn small" data-yr="1">+1 an</button>
          <button class="btn small danger" id="tReset">Revenir au 1er janvier 1880</button>
        </div></div>`;
    const curSpeed = () => (W.world && W.world.rp) ? SPEED_RP : SPEED_NORMAL;
    const setT = async (ms, msg) => { try { await Net.setClock(ms, sp === 0 ? 0 : curSpeed()); Net.log(msg || ('Date réglée : ' + fmtDate(ms) + ' ' + fmtTime(ms))); Discord.announce('date', { title: '🕰️ Le monde est maintenant le ' + fmtDate(ms), text: `Il est **${fmtTime(ms, false)}** (UTC+0).` }); toast('Date du monde mise à jour'); } catch (e) { fail(e); } };
    $('#tSet').onclick = () => {
      const [y, mo, da] = $('#tDate').value.split('-').map(Number); const [h, mi, se] = ($('#tTime').value || '0:0:0').split(':').map(Number);
      const dt = new Date(0); dt.setUTCFullYear(y, mo - 1, da); dt.setUTCHours(h || 0, mi || 0, se || 0, 0); setT(dt.getTime());
    };
    $$('[data-add]').forEach(el => el.onclick = () => setT(now() + +el.dataset.add));
    $$('[data-mon]').forEach(el => el.onclick = () => { const d = new Date(now()); d.setUTCMonth(d.getUTCMonth() + 1); setT(d.getTime()); });
    $$('[data-yr]').forEach(el => el.onclick = () => { const d = new Date(now()); d.setUTCFullYear(d.getUTCFullYear() + 1); setT(d.getTime()); });
    $('#tReset').onclick = () => confirmBox('Remettre le monde au 1er janvier 1880, 00:00 ?', () => setT(EPOCH_1880, 'Date remise à 1880'));
    const rpSet = async (on) => { try { await Net.patch('world', { rp: on }); await Net.setClock(now(), on ? SPEED_RP : SPEED_NORMAL); Net.log(on ? 'Session RP lancée (×5)' : 'Session RP terminée'); Discord.announce('rp', { title: on ? '🎭 La session RP commence !' : '🎭 Fin de la session RP', text: on ? 'Le temps passe maintenant **×5**. Rejoignez le monde !' : 'Le temps reprend son cours normal (×1).', everyone: on }); if (on) Timeline.add({ title: 'Session RP', type: 'rp' }); toast(on ? 'Session RP lancée : le temps passe ×5' : 'Session RP terminée'); } catch (e) { fail(e); } };
    if ($('#rpStart')) $('#rpStart').onclick = () => rpSet(true);
    if ($('#rpStop')) $('#rpStop').onclick = () => rpSet(false);
    if ($('#tPause')) $('#tPause').onclick = () => Net.setClock(now(), 0).then(() => Net.log('Temps en pause')).catch(fail);
    if ($('#tResume')) $('#tResume').onclick = () => Net.setClock(now(), curSpeed()).then(() => Net.log('Temps repris')).catch(fail);
  }
  if (adminTab === 'world') {
    b.innerHTML = `
      <div class="card"><h3>🗺️ Carte du monde</h3>
        <div class="dl" style="margin-bottom:16px"><div><span>Dimensions</span><span>40 000 × 20 000 px</span></div><div><span>Total</span><span>800 000 000 pixels</span></div>
        <div><span>Blocs politiques</span><span>${MapView.chunksOf('political').size}</span></div><div><span>Villes & lieux</span><span>${list(W.markers).length}</span></div>
        <div><span>Carte de 1880 chargée</span><span>${W.meta && W.meta.seeded ? 'oui' : 'non'}</span></div><div><span>Version de l'app</span><span>${esc(APP_VERSION || '—')}</span></div></div>
        <div class="row" style="gap:8px;flex-wrap:wrap"><button class="btn gold" id="wSeed">${W.meta && W.meta.seeded ? '↺ Recharger la carte politique de 1880' : '⬆️ Charger la carte politique de 1880'}</button><button class="btn" id="wUpd">🔄 Chercher une mise à jour</button></div></div>
      <div class="card"><h3>🔐 Mon compte administrateur</h3><button class="btn" id="adPw">🔑 Changer mon mot de passe</button></div>`;
    $('#wSeed').onclick = () => confirmBox('Envoyer les frontières de la carte de 1880 sur le serveur ? Cela remplace le calque politique actuel aux endroits concernés.', seedPolitical, false);
    $('#wUpd').onclick = async () => { if (window.orealis) { const ok = await window.orealis.checkUpdate(); toast(ok ? 'Recherche lancée…' : 'Mises à jour disponibles uniquement dans la version installée', ok ? 'ok' : 'bad'); } };
    $('#adPw').onclick = openChangePassword;
  }
  if (adminTab === 'discord') renderDiscordAdmin(b);
  if (adminTab === 'log') {
    b.innerHTML = `<div class="card"><h3>📜 Registre des actions</h3><div class="log" id="logBox">Chargement…</div></div>`;
    Net.F.get(Net.F.query(Net.R('log'), Net.F.limitToLast(300))).then(s => {
      const l = Object.values(s.val() || {}).sort((a, b) => b.at - a.at);
      $('#logBox').innerHTML = l.map(e => `<div><span>${new Date(e.at).toLocaleString('fr-FR')}</span><span style="color:var(--muted)">${fmtShortDate(e.wt)}</span> <b>${esc(e.by)}</b> — ${esc(e.msg)}</div>`).join('') || 'Vide';
    }).catch(fail);
  }
}
function quickCountryFromColor(color) {
  const m = modal(`<h2>Nouveau pays</h2><div class="sub">Pays lié à la couleur <span class="dot" style="background:${color}"></span>${color} sur la carte.</div><div class="field"><label>Nom</label><input id="ncN"></div><div class="field"><label>Couleur</label><input type="color" id="ncC" value="${color}"></div><div class="actions"><button class="btn" data-close>Annuler</button><button class="btn gold" id="ncGo">Créer</button></div>`);
  setTimeout(() => $('#ncN', m).focus(), 40);
  $('#ncGo', m).onclick = async () => { const n = $('#ncN', m).value.trim(); if (!n) return; const c = newCountry(n, $('#ncC', m).value); const id = c.id; delete c.id; c.official = n; try { await Net.put('countries/' + id, c); Net.log('Pays fondé : ' + n); Discord.announce('country', { title: '🏳️ Une nouvelle nation : ' + n, text: "Une nouvelle puissance entre dans l'Histoire d'Orealis.", countryId: id }); closeModal(); toast('Pays « ' + n + ' » créé'); } catch (e) { fail(e); } };
}
function openAdminCountry(id) { go('admin'); renderEditor($('#adminBody'), country(id), true); }

// ---------------- Carte : panneau d'outils ----------------
function brushFromSlider(v) { return Math.round(Math.pow(2, v / 100 * Math.log2(3000))); }
function setBrushSlider(v) { v = Math.max(0, Math.min(100, v)); $('#brushSize').value = v; const px = brushFromSlider(v); MapView.setBrush(px); $('#brushVal').textContent = fmtNum(px) + ' px'; }
function selectTool(t) {
  if (t !== 'road') MapView.cancelRoad();
  $('#roadGroup').classList.toggle('hidden', t !== 'road');
  $('#paletteGroup').classList.toggle('hidden', t === 'road');
  if (t === 'fit') return MapView.fit();
  const btn = $(`#toolButtons [data-tool="${t}"]`); if (!btn || btn.disabled) return;
  MapView.setTool(t); $$('#toolButtons button').forEach(b => b.classList.toggle('active', b === btn));
  if (t !== 'info') $('#mapInfo').classList.add('hidden');
}
function bindMap() {
  $$('#toolButtons button').forEach(b => b.onclick = () => selectTool(b.dataset.tool));
  $$('#layerSeg button').forEach(b => b.onclick = () => { if (b.disabled) return; MapView.setLayer(b.dataset.layer); $$('#layerSeg button').forEach(x => x.classList.toggle('active', x === b)); refreshMapPanel(); });
  $('#brushSize').oninput = e => setBrushSlider(+e.target.value);
  $('#brushOpacity').oninput = e => { MapView.setOpacity(e.target.value / 100); $('#opacityVal').textContent = e.target.value + ' %'; };
  $('#brushSoft').onchange = e => MapView.setSoft(e.target.checked);
  $('#polAlpha').oninput = e => { MapView.setPolAlpha(e.target.value / 100); $('#polAlphaVal').textContent = e.target.value + ' %'; };
  MapView.setPolAlpha(.72);
  $$('#styleSwitch button').forEach(b => b.onclick = () => setMapStyle(b.dataset.style));
  $$('#roadType button').forEach(b => b.onclick = () => { MapView.setRoadOpts({ type: b.dataset.rt }); $$('#roadType button').forEach(x => x.classList.toggle('active', x === b)); });
  $$('#roadCurve button').forEach(b => b.onclick = () => { MapView.setRoadOpts({ curve: b.dataset.rc === '1' }); $$('#roadCurve button').forEach(x => x.classList.toggle('active', x === b)); });
  MapView.on('countries', () => countries().map(c => ({ id: c.id, name: c.name, color: c.color || '#888888' })));
  MapView.on('roads', () => list(W.roads));
  MapView.on('canRoad', () => !!me && me.role !== 'none' && (isAdmin() || !!myCountry()));
  MapView.on('roadCheck', (a, b) => roadCheck(a, b));
  MapView.on('roadErr', (msg) => toast(msg, 'bad'));
  MapView.on('roadDone', (pts, o) => { Net.add('roads', { pts, type: o.type, curve: !!o.curve, by: me.uid, countryId: me.countryId || null, at: Net.now() }).then(() => {
    toast('Route construite');
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), len = Math.round(pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]) * kmPerUnit((p[1] + pts[i][1]) / 2), 0));
    const names = { autoroute: 'route nationale', route: 'route', chemin: 'chemin', rail: 'voie ferrée' };
    Discord.announce('road', { title: `🛣️ Nouvelle ${names[o.type] || 'route'}${myCountry() ? ' — ' + myCountry().name : ''}`, text: `Longueur : environ **${fmtNum(len)} km**.`, countryId: me.countryId || null, at: { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }, zoomW: Math.max(900, (Math.max(...xs) - Math.min(...xs)) * 1.5, (Math.max(...ys) - Math.min(...ys)) * 2.4) });
  }).catch(fail); });
  MapView.on('roadInfo', r => openRoadInfo(r));
  $('#customColor').oninput = e => { MapView.setColor(e.target.value); $$('#palette .sw').forEach(s => s.classList.remove('active')); $('#colorHint').textContent = e.target.value; };
  $$('[data-show]').forEach(c => c.onchange = () => { MapView.setShow(c.dataset.show, c.checked); if (c.dataset.show === 'terrain') updateLegend(); });
  MapView.setShow('grid', false);
  $('#undoBtn').onclick = () => MapView.undo(); $('#redoBtn').onclick = () => MapView.redo();
  $('#zoomIn').onclick = () => MapView.zoomBy(1.5); $('#zoomOut').onclick = () => MapView.zoomBy(1 / 1.5); $('#zoomFit').onclick = () => MapView.fit();
  setBrushSlider(60);
  MapView.on('markers', () => list(W.markers));
  MapView.on('time', () => now());
  MapView.on('countryColor', id => (W.countries[id] || {}).color || '#888');
  MapView.on('notLoaded', () => toast('La carte se charge encore depuis le serveur… réessaie dans quelques secondes.'));
  MapView.on('denied', () => !MapView.isLoaded(MapView.getLayer()) ? null : toast(me ? "Tu n'as pas le droit de modifier ce calque." : 'Connecte-toi pour construire sur la carte.', 'bad'));
  MapView.on('upload', (layer, key, data) => Net.writeChunk(layer, key, data));
  MapView.on('changed', () => { MapGlobe.dirty(); HomeGlobe.dirty(); const s = $('#syncState'); s.className = 'sync busy'; s.textContent = '● Envoi…'; });
  MapView.on('synced', (left) => { const s = $('#syncState'); s.className = 'sync ' + (left ? 'busy' : 'ok'); s.textContent = left ? '● Envoi…' : '● Synchronisé'; });
  MapView.on('hover', (w, s) => {
    const inside = w.x >= 0 && w.y >= 0 && w.x <= WORLD_W && w.y <= WORLD_H;
    const hc = inside ? countryByColor(MapView.politicalAt(w.x, w.y)) : null;
    const lat = latOfY(w.y, w.x), lon = lonOfX(w.x), tz = hc ? tzAt(hc, w.x) : tzOfX(w.x);
    $('#hudCoords').textContent = inside ? `x ${fmtNum(w.x)} · y ${fmtNum(w.y)}` : 'hors carte';
    $('#hudLatLon').textContent = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'O'}`;
    $('#hudTz').textContent = fmtOffset(tz);
    $('#hudTime').textContent = 'heure locale ' + fmtTime(now() + tz * 3600000, false);
    $('#hudZoom').textContent = 'zoom ' + (s >= 1 ? '×' + s.toFixed(1) : (s * 100).toFixed(s < 0.1 ? 2 : 1) + ' %');
  });
  MapView.on('pick', (col, layer) => {
    if (layer === 'terrain') { const t = nearestTerrain(col); setPaletteColor(t.color); toast('Terrain : ' + t.name); }
    else { setPaletteColor(col); const c = countryByColor(col); toast(c ? 'Couleur de ' + c.name : 'Couleur ' + col); }
  });
  MapView.on('info', info => showInfo(info));
  MapView.on('marker', (w, existing) => openMarkerEditor(w, existing, 'marker'));
  MapView.on('text', (w, existing) => openMarkerEditor(w, existing, 'text'));
}
function rgbOf(h) { return [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); }
function nearestTerrain(hex) {
  const a = rgbOf(hex); let best = TERRAINS[0], bd = 1e9;
  for (const t of TERRAINS) { const b = rgbOf(t.color); const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; if (d < bd) { bd = d; best = t; } }
  return best;
}
// anciennes routes (outil Route) → éléments de la carte détaillée (une seule fois, par un admin)
const ROAD_TAG = { autoroute: { highway: 'trunk' }, route: { highway: 'secondary' }, chemin: { highway: 'track' }, rail: { railway: 'rail' } };
function migrateRoads() {
  if (!isAdmin() || migrateRoads.busy) return; const rs = list(W.roads); if (!rs.length) return;
  migrateRoads.busy = true; const upd = {};
  for (const r of rs) {
    if (!r.pts || r.pts.length < 2) { upd['roads/' + r.id] = null; continue; }
    let pts = r.pts;
    if (r.curve && pts.length > 2) { const out = []; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2; for (let k = 0; k < 8; k++) { const t = k / 8, t2 = t * t, t3 = t2 * t; out.push([0, 1].map(j => .5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3))); } } out.push(pts[pts.length - 1]); pts = out; }
    upd['osm/f/r' + r.id] = { k: 'w', p: pts.flat().map(v => Math.round(v * 1000) / 1000), t: { ...(ROAD_TAG[r.type] || ROAD_TAG.route) }, cid: r.countryId || null, by: r.by || me.uid, byName: 'import', at: r.at || Net.now() };
    upd['roads/' + r.id] = null;
  }
  Net.multi(upd).then(() => Net.log('Anciennes routes converties pour l\'éditeur de carte')).catch(e => console.warn(e)).finally(() => { migrateRoads.busy = false; });
}
// une route doit rester sur la terre ferme, et (pour un pays) sur son propre territoire
// recharge toute la carte depuis le serveur (efface l'état local, utile si l'affichage a des blocs bizarres)
// ---- conversion du monde vers la projection OpenStreetMap (v2.6) ----
async function reprojectLayer(layer, prog) {
  const old = await Net.fetchChunks(layer), keys = Object.keys(old).filter(k => old[k]);
  if (!keys.length) return 0;
  const C = 512, imgs = new Map(), targets = new Set();
  for (const k of keys) {
    const im = new Image(); im.src = old[k]; try { await im.decode(); } catch { continue; }
    const c = document.createElement('canvas'); c.width = c.height = C; const g = c.getContext('2d'); g.drawImage(im, 0, 0); imgs.set(k, g.getImageData(0, 0, C, C).data);
    const [cx, cy] = k.split('_').map(Number); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let u = 0; u <= 1; u += .25) for (let v = 0; v <= 1; v += .25) { const [x, y] = OLD_PROJ.toNew((cx + u) * C, (cy + v) * C); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    for (let ty = Math.max(0, Math.floor(y0 / C)); ty <= Math.min(Math.ceil(WORLD_H / C) - 1, Math.floor(y1 / C)); ty++) for (let tx = Math.max(0, Math.floor(x0 / C)); tx <= Math.min(Math.ceil(WORLD_W / C) - 1, Math.floor(x1 / C)); tx++) targets.add(tx + '_' + ty);
  }
  const cv = document.createElement('canvas'); cv.width = cv.height = C; const g = cv.getContext('2d');
  const out = {}; let i = 0;
  for (const k of targets) {
    const [tx, ty] = k.split('_').map(Number), id = g.createImageData(C, C), d = id.data; let any = false;
    for (let py = 0; py < C; py++) for (let px = 0; px < C; px++) {
      const [ox, oy] = OLD_PROJ.fromNew(tx * C + px + .5, ty * C + py + .5);
      const src = imgs.get(Math.floor(ox / C) + '_' + Math.floor(oy / C)); if (!src) continue;
      const j = ((Math.floor(oy) % C) * C + (Math.floor(ox) % C)) * 4; if (!src[j + 3]) continue;
      const q = (py * C + px) * 4; d[q] = src[j]; d[q + 1] = src[j + 1]; d[q + 2] = src[j + 2]; d[q + 3] = src[j + 3]; any = true;
    }
    if (any) { g.putImageData(id, 0, 0); out[k] = cv.toDataURL('image/png'); }
    prog(++i / targets.size); await new Promise(r => setTimeout(r, 0));
  }
  for (const k of keys) if (!out[k]) await Net.writeChunk(layer, k, null);
  for (const [k, v] of Object.entries(out)) await Net.writeChunk(layer, k, v);
  return Object.keys(out).length;
}
async function migrateWorld() {
  onData.asked = true;
  const m = modal(`<h2>Conversion du monde</h2><div class="sub">Passage à la carte officielle OpenStreetMap…</div><div class="meter"><i id="mgBar" style="width:0%"></i></div><p class="muted small" id="mgTxt"></p>`);
  const step = (t, p) => { const b = $('#mgBar', m), x = $('#mgTxt', m); if (b) b.style.width = Math.round(p * 100) + '%'; if (x) x.textContent = t; };
  try {
    step('Villes, lieux et batailles…', .02);
    const upd = {}, cv = (x, y) => OLD_PROJ.toNew(x, y).map(v => Math.round(v * 100) / 100);
    for (const mk of list(await Net.getVal('markers'))) if (typeof mk.x === 'number') { const [x, y] = cv(mk.x, mk.y); upd[`markers/${mk.id}/x`] = x; upd[`markers/${mk.id}/y`] = y; }
    for (const b of list(await Net.getVal('battles'))) if (b.status !== 'ended' && Array.isArray(b.area)) { const [x0, y0] = cv(b.area[0], b.area[1]), [x1, y1] = cv(b.area[0] + b.area[2], b.area[1] + b.area[3]); upd[`battles/${b.id}/area`] = [x0, y0, x1 - x0, y1 - y0]; }
    step('Rues, bâtiments et zones dessinés…', .06);
    const feats = (await Net.getVal('osm/f')) || {};
    for (const [id, f] of Object.entries(feats)) if (f && Array.isArray(f.p)) { const p = []; for (let i = 0; i < f.p.length; i += 2) p.push(...cv(f.p[i], f.p[i + 1])); upd[`osm/f/${id}/p`] = p; }
    const ks = Object.keys(upd);
    for (let i = 0; i < ks.length; i += 300) { const part = {}; for (const k of ks.slice(i, i + 300)) part[k] = upd[k]; await Net.multi(part); }
    for (const [n, l, a, b] of [['Relief peint', 'terrain', .1, .3], ['Dessins', 'build', .3, .5]]) await reprojectLayer(l, (p) => step(`${n}… ${Math.round(p * 100)} %`, a + (b - a) * p));
    await Net.patch('meta', { projV: 2 });
    closeModal();
    await seedPolitical();
    await resyncMap();
    Net.log('Monde converti vers la carte OpenStreetMap (v2.6)');
  } catch (e) { closeModal(); fail(e); onData.asked = false; }
}
async function resyncMap() {
  toast('Rechargement de la carte depuis le serveur…');
  for (const l of ['political', 'terrain', 'build']) {
    const data = await Net.fetchChunks(l).catch(e => { fail(e); return null; }); if (!data) return;
    await MapView.resetLayer(l);
    for (const [k, d] of Object.entries(data)) if (d) MapView.applyRemote(l, k, d, true);
  }
  toast('Carte rechargée ✔');
}
function roadPointErr(p) {
  if (typeof Vec !== 'undefined' && Vec.ready && !Vec.isLand(p.x, p.y)) return 'Impossible de construire une route sur l\'eau.';
  if (!isAdmin()) { const mc = myCountry(); const c = countryByColor(MapView.politicalAt(p.x, p.y)); if (!mc || !c || c.id !== mc.id) return 'Tu ne peux construire que sur ton propre territoire.'; }
  return null;
}
function roadCheck(a, b) {
  let e = roadPointErr(b); if (e) return e;
  if (a) { const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.min(80, Math.ceil(L / 6)); for (let i = 1; i < n; i++) { e = roadPointErr({ x: a.x + (b.x - a.x) * i / n, y: a.y + (b.y - a.y) * i / n }); if (e) return e.replace('construire', 'faire passer') ; } }
  return null;
}
// fuseaux horaires d'un pays : un ou plusieurs (le premier / utcOffset = principal)
function tzList(c) { if (!c) return [0]; const l = Array.isArray(c.timezones) && c.timezones.length ? c.timezones.map(Number) : [c.utcOffset || 0]; const main = c.utcOffset ?? l[0]; return [main, ...l.filter(o => o !== main)]; }
function tzLabel(c) { const l = tzList(c); if (l.length === 1) return fmtOffset(l[0]); const s = [...l].sort((a, b) => a - b); return fmtOffset(s[0]) + ' → ' + fmtOffset(s[s.length - 1]) + ` (${l.length})`; }
function tzAt(c, x) { const l = tzList(c); if (l.length === 1) return l[0]; const g = tzOfX(x); return l.reduce((b, o) => Math.abs(o - g) < Math.abs(b - g) ? o : b, l[0]); }
function countryByColor(hex) {
  if (!hex) return null;
  const a = rgbOf(hex); let best = null, bd = 700;
  for (const c of countries()) { const b = rgbOf(c.color || '#000000'); const d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2; if (d < bd) { bd = d; best = c; } }
  return best;
}
function setPaletteColor(col) { MapView.setColor(col); $('#customColor').value = col; $$('#palette .sw').forEach(s => s.classList.toggle('active', s.dataset.c === col)); }
function refreshMapPanel() {
  if (!$('#palette')) return;
  const layer = MapView.getLayer(), admin = isAdmin(), mc = myCountry();
  // outils visibles : l'admin a tout ; un pays a seulement routes et lieux (chez lui) ; un visiteur regarde
  const allowed = admin ? null : mc ? ['pan', 'info', 'marker', 'fit'] : ['pan', 'info', 'fit'];
  $('#editBtn').classList.toggle('hidden', !admin && !mc);
  if (!admin && !mc && Editor.active) Editor.close(true);
  $$('#toolButtons button').forEach(b => { b.classList.toggle('hidden', !!allowed && !allowed.includes(b.dataset.tool)); b.disabled = false; });
  if (allowed && !allowed.includes(MapView.getTool())) selectTool('pan');
  ['#layerGroup', '#brushGroup', '#paletteGroup', '#undoBtn', '#redoBtn'].forEach(q => { const el = $(q); if (el) el.classList.toggle('hidden', !admin); });
  if (!admin) MapView.setLayer('political');
  const pal = $('#palette'); let html = '';
  $('#customColor').parentElement.classList.toggle('hidden', layer === 'terrain' || (!admin && layer === 'political'));
  if (layer === 'terrain') { $('#paletteTitle').textContent = 'Type de terrain'; html = TERRAINS.map(t => `<div class="sw" data-c="${t.color}" title="${t.name}" style="background:${t.color}"></div>`).join(''); }
  else if (layer === 'political') {
    $('#paletteTitle').textContent = admin ? 'Territoire de…' : 'Ton territoire';
    const l = admin ? countries() : (mc ? [mc] : []);
    html = l.map(c => `<div class="sw wide" data-c="${c.color}" style="background:${c.color}">${esc(c.name)}</div>`).join('') || '<div class="muted small" style="grid-column:1/-1">Aucun pays — crée-en dans Administration.</div>';
    if (!admin && mc) MapView.setColor(mc.color);
  } else { $('#paletteTitle').textContent = 'Couleur de construction'; html = BUILD_COLORS.map(c => `<div class="sw" data-c="${c}" style="background:${c}"></div>`).join(''); }
  pal.innerHTML = html;
  $$('.sw', pal).forEach(s => s.onclick = () => setPaletteColor(s.dataset.c));
  const first = $('.sw', pal);
  if (first && !$$('.sw', pal).some(s => s.dataset.c === MapView.getColor())) setPaletteColor(first.dataset.c);
  else if (first) $$('.sw', pal).forEach(s => s.classList.toggle('active', s.dataset.c === MapView.getColor()));
  $('#colorHint').textContent = layer === 'terrain' ? '' : 'Couleur libre';
  updateLegend();
}
function updateLegend() {
  const el = $('#mapLegend'); const show = MapView.getShow().terrain && MapView.getLayer() === 'terrain';
  el.classList.toggle('hidden', !show);
  if (show) el.innerHTML = '<div class="tg-title">Légende des terrains</div>' + TERRAINS.map(t => `<div class="lg"><i style="background:${t.color}"></i>${t.name}</div>`).join('');
}
function showInfo(info) {
  const el = $('#mapInfo'); el.classList.remove('hidden');
  const c = countryByColor(info.political);
  const t = info.terrain ? nearestTerrain(info.terrain) : null;
  const tz = c ? tzAt(c, info.x) : tzOfX(info.x);
  const lat = latOfY(info.y, info.x), lon = lonOfX(info.x);
  const unclaimed = info.political && !c;
  el.innerHTML = `
    <button class="close icon-btn" id="miClose" style="position:absolute;right:22px;top:22px;z-index:3;background:rgba(6,11,24,.8)">✕</button>
    ${c ? `<div class="flag-big" style="height:110px;aspect-ratio:auto;margin-bottom:12px">${flagSVG(c.flag)}</div>` : ''}
    <h4>${info.marker ? esc(info.marker.name) : c ? esc(c.name) : unclaimed ? 'Territoire sans pays' : 'Terres libres'}</h4>
    <div class="kv"><span>Souveraineté</span><span>${c ? esc(c.name) : unclaimed ? `<span class="dot" style="background:${info.political}"></span>${info.political}` : 'Aucune'}</span></div>
    <div class="kv"><span>Terrain</span><span>${t ? t.name : 'Non défini'}</span></div>
    <div class="kv"><span>Fuseau horaire</span><span>${fmtOffset(tz)}${c ? ' (pays)' : ''}</span></div>
    <div class="kv"><span>Heure locale</span><span>${fmtTime(now() + tz * 3600000, false)}</span></div>
    <div class="kv"><span>Coordonnées</span><span>${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'O'}</span></div>
    ${c ? `<button class="btn small" id="miSheet" style="width:100%;margin-top:10px">Fiche du pays</button>` : ''}
    ${unclaimed && isAdmin() ? `<button class="btn small gold" id="miCreate" style="width:100%;margin-top:10px">Créer un pays avec cette couleur</button>` : ''}`;
  $('#miClose', el).onclick = () => el.classList.add('hidden');
  if (c) $('#miSheet', el).onclick = () => openCountryDetail(c.id);
  if ($('#miCreate', el)) $('#miCreate', el).onclick = () => quickCountryFromColor(info.political);
}
function openMarkerEditor(w, existing, kind) {
  if (!me || me.role === 'none') return;
  if (!existing && !isAdmin()) { const c = countryByColor(MapView.politicalAt(w.x, w.y)), mc = myCountry(); if (!mc || !c || c.id !== mc.id) return toast('Tu ne peux placer un lieu que sur ton territoire.', 'bad'); }
  if (existing && !isAdmin() && existing.countryId !== me.countryId) return toast('Ce lieu appartient à un autre pays.', 'bad');
  kind = existing ? (existing.type === 'text' ? 'text' : 'marker') : kind;
  const m0 = existing || { x: w.x, y: w.y, type: kind === 'text' ? 'text' : 'city', name: '', countryId: me.countryId || null, size: 400, color: '#ffffff', italic: false };
  const cOpts = isAdmin() ? `<div class="field"><label>Pays</label><select id="mkC"><option value="">— Aucun —</option>${countries().map(c => `<option value="${c.id}" ${c.id === m0.countryId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>` : '';
  const m = modal(kind === 'text' ? `
    <button class="close" data-close>✕</button><h2>${existing ? 'Modifier le texte' : 'Ajouter un texte'}</h2><div class="sub">Nom de région, d'océan, de chaîne de montagnes…</div>
    <div class="field"><label>Texte</label><input id="mkN" value="${esc(m0.name)}"></div>
    <div class="grid2"><div class="field"><label>Taille (pixels de carte)</label><input id="mkS" type="number" min="20" max="8000" value="${m0.size}"></div>
    <div class="field"><label>Couleur</label><input id="mkCol" type="color" value="${m0.color || '#ffffff'}"></div></div>
    <label class="check"><input type="checkbox" id="mkI" ${m0.italic ? 'checked' : ''}> Italique (mers, océans)</label>${cOpts}
    <div class="actions">${existing ? '<button class="btn danger" id="mkDel">Supprimer</button>' : ''}<button class="btn" data-close>Annuler</button><button class="btn gold" id="mkGo">Valider</button></div>` : `
    <button class="close" data-close>✕</button><h2>${existing ? 'Modifier le lieu' : 'Nouveau lieu'}</h2><div class="sub">Position : ${fmtNum(m0.x)} , ${fmtNum(m0.y)}</div>
    <div class="field"><label>Nom</label><input id="mkN" value="${esc(m0.name)}"></div>
    <div class="field"><label>Type</label><select id="mkT">${MARKER_TYPES.map(t => `<option value="${t.id}" ${t.id === m0.type ? 'selected' : ''}>${t.icon} ${t.name}</option>`).join('')}</select></div>${cOpts}
    <div class="actions">${existing ? '<button class="btn danger" id="mkDel">Supprimer</button>' : ''}<button class="btn" data-close>Annuler</button><button class="btn gold" id="mkGo">Valider</button></div>`);
  setTimeout(() => $('#mkN', m).focus(), 30);
  $('#mkGo', m).onclick = async () => {
    const name = $('#mkN', m).value.trim(); if (!name) return;
    const id = existing ? existing.id : Net.newKey('markers');
    const mk = { x: m0.x, y: m0.y, name, countryId: isAdmin() ? ($('#mkC', m).value || null) : me.countryId || null };
    const upd = {};
    if (kind === 'text') Object.assign(mk, { type: 'text', size: +$('#mkS', m).value || 400, color: $('#mkCol', m).value, italic: $('#mkI', m).checked });
    else {
      mk.type = $('#mkT', m).value;
      if (mk.type === 'capital' && mk.countryId) { for (const o of list(W.markers)) if (o.id !== id && o.countryId === mk.countryId && o.type === 'capital') upd['markers/' + o.id + '/type'] = 'city'; upd['countries/' + mk.countryId + '/capital'] = name; }
    }
    upd['markers/' + id] = mk;
    try {
      await Net.multi(upd); Net.log((existing ? 'Lieu modifié : ' : 'Lieu ajouté : ') + name); closeModal();
      if (!existing && kind !== 'text') Discord.announce('place', { title: (mk.type === 'capital' ? '👑 Nouvelle capitale : ' : '🏙️ Nouvelle ville : ') + name, text: mk.countryId && country(mk.countryId) ? 'Fondée par **' + country(mk.countryId).name + '**.' : '', countryId: mk.countryId || null, at: { x: mk.x, y: mk.y }, zoomW: 1400 });
    } catch (e) { fail(e); }
  };
  const del = $('#mkDel', m); if (del) del.onclick = () => Net.del('markers/' + existing.id).then(() => { closeModal(); Net.log('Lieu supprimé : ' + existing.name); }).catch(fail);
  $('#mkN', m).onkeydown = e => { if (e.key === 'Enter') $('#mkGo', m).click(); };
}

// ---------- choix d'une couleur de pays directement sur la carte ----------
let pendingColor = null, pendingForm = null, colorPickCb = null;
function pickColorOnMap(cb) {
  colorPickCb = cb; go('map');
  const b = $('#mapBanner'); b.classList.remove('hidden');
  b.innerHTML = '🎯 <b>Clique sur le territoire</b> dont tu veux la couleur pour ce pays · <b>Échap</b> pour annuler';
  MapView.setPickHandler(p => {
    if (!p.political) return toast('Pas de territoire coloré ici : clique sur un pays de la carte.', 'bad');
    const used = countryByColor(p.political);
    if (used) toast(`Attention : cette couleur est déjà celle de « ${used.name} ».`, 'bad');
    const cbk = colorPickCb; cancelColorPick(); toast('Couleur choisie : ' + p.political); cbk && cbk(p.political);
  });
}
function cancelColorPick() { if (!colorPickCb) return; colorPickCb = null; MapView.setPickHandler(null); $('#mapBanner').classList.add('hidden'); }

// ---------- routes ----------
function openRoadInfo(r) {
  const names = { autoroute: 'Route nationale', route: 'Route', chemin: 'Chemin', rail: 'Voie ferrée' };
  const owner = r.countryId && country(r.countryId);
  const canDel = isAdmin() || (me && (r.by === me.uid || (me.countryId && r.countryId === me.countryId)));
  let len = 0; for (let i = 1; i < r.pts.length; i++) len += Math.hypot(r.pts[i][0] - r.pts[i - 1][0], r.pts[i][1] - r.pts[i - 1][1]) * kmPerUnit((r.pts[i][1] + r.pts[i - 1][1]) / 2);
  const m = modal(`<button class="close" data-close>✕</button><h2>🛣️ ${names[r.type] || 'Route'}</h2>
    <div class="dl" style="margin-top:12px"><div><span>Tracé</span><span>${r.curve ? 'Courbe' : 'Ligne droite'}</span></div><div><span>Points</span><span>${r.pts.length}</span></div>
    <div><span>Longueur</span><span>~${fmtNum(len)} km</span></div><div><span>Pays</span><span>${owner ? esc(owner.name) : '—'}</span></div></div>
    <div class="actions">${canDel ? '<button class="btn danger" id="rdDel">Supprimer la route</button>' : ''}<button class="btn" data-close>Fermer</button></div>`);
  const d = $('#rdDel', m); if (d) d.onclick = () => Net.del('roads/' + r.id).then(() => { closeModal(); MapView.clearRoadSel(); toast('Route supprimée'); }).catch(fail);
}

// ---------- style de la carte (carte / terrain / globe) ----------
function setMapStyle(st) {
  $$('#styleSwitch button').forEach(b => b.classList.toggle('active', b.dataset.style === st));
  if (st === 'globe') { MapGlobe.show(); return; }
  MapGlobe.hide();
  MapView.setStyle(st);
  const a = st === 'terrain' ? 30 : st === 'clean' ? 50 : 40; $('#polAlpha').value = a; $('#polAlphaVal').textContent = a + ' %'; MapView.setPolAlpha(a / 100);
}

// ---------- globes ----------
const HomeGlobe = (() => {
  let g3, ring, rctx, stars = [], starsCv, sctx, running = false, needTex = true, texT = 0, shooting = [];
  function init() {
    g3 = new Globe3D($('#globe3d'), { autoRotate: .06, interactive: true, radius: .4, lon: 10, lat: 22, light: [-0.55, 0.45, 0.72] });
    ring = $('#globeRing'); rctx = ring.getContext('2d');
    starsCv = $('#stars'); sctx = starsCv.getContext('2d');
    const resize = () => { starsCv.width = starsCv.clientWidth; starsCv.height = starsCv.clientHeight; stars = []; const n = Math.floor(starsCv.width * starsCv.height / 3500); for (let i = 0; i < n; i++) stars.push({ x: Math.random() * starsCv.width, y: Math.random() * starsCv.height, r: Math.random() * 1.3 + .2, p: Math.random() * 6.28, s: Math.random() * 1.5 + .3, gold: Math.random() < .15 }); };
    resize(); window.addEventListener('resize', resize);
  }
  async function refreshTex() { needTex = false; texT = Date.now(); const c = await GlobeTex.build('osm', .78); g3.setTexture(c); }
  function frame() {
    if (!running) return; requestAnimationFrame(frame);
    if (needTex && Date.now() - texT > 4000) refreshTex();
    const t = performance.now() / 1000;
    sctx.clearRect(0, 0, starsCv.width, starsCv.height);
    for (const s of stars) { const a = .35 + .65 * (0.5 + 0.5 * Math.sin(t * s.s + s.p)); sctx.fillStyle = s.gold ? `rgba(246,220,156,${a})` : `rgba(210,225,255,${a})`; sctx.beginPath(); sctx.arc(s.x, s.y, s.r, 0, 7); sctx.fill(); }
    if (Math.random() < 0.006) shooting.push({ x: Math.random() * starsCv.width * .7, y: Math.random() * starsCv.height * .4, l: 0 });
    shooting = shooting.filter(s => s.l < 1);
    for (const s of shooting) { s.l += .02; const x = s.x + s.l * 380, y = s.y + s.l * 160; const gr = sctx.createLinearGradient(x - 90, y - 38, x, y); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(1, `rgba(255,240,210,${1 - s.l})`); sctx.strokeStyle = gr; sctx.lineWidth = 1.5; sctx.beginPath(); sctx.moveTo(x - 90, y - 38); sctx.lineTo(x, y); sctx.stroke(); }
    // anneau orbital doré
    const W2 = ring.width, c = W2 / 2, R = W2 * .4 * g3.zoom;
    rctx.clearRect(0, 0, W2, W2); rctx.save(); rctx.translate(c, c); rctx.rotate(-.32);
    rctx.strokeStyle = 'rgba(232,190,98,.55)'; rctx.lineWidth = 1.3; rctx.beginPath(); rctx.ellipse(0, 0, R * 1.2, R * .25, 0, 0, Math.PI); rctx.stroke();
    for (let k = 0; k < 3; k++) { const a = t * .3 + k * 2.1; if (Math.sin(a) < 0) continue; const x = Math.cos(a) * R * 1.2, y = Math.sin(a) * R * .25; const gr = rctx.createRadialGradient(x, y, 0, x, y, 8); gr.addColorStop(0, 'rgba(255,240,200,1)'); gr.addColorStop(1, 'rgba(232,190,98,0)'); rctx.fillStyle = gr; rctx.beginPath(); rctx.arc(x, y, 8, 0, 7); rctx.fill(); }
    rctx.restore();
  }
  return { init, start() { if (running) return; running = true; g3.start(); frame(); }, stop() { running = false; g3 && g3.stop(); }, dirty() { needTex = true; } };
})();
const MapGlobe = (() => {
  let g3 = null, style = 'osm', needTex = true, hint = null, visible = false;
  function ensure() {
    if (g3) return;
    g3 = new Globe3D($('#mapGlobe'), { autoRotate: 0, interactive: true, radius: .42, lon: 15, lat: 35, onPick: (p) => {
      const x = xOfLon(p.lon), y = yOfLat(p.lat);
      if (x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) return toast('Cette région est hors de la carte plane.', 'bad');
      setMapStyle(style); MapView.centerOn(x, y, 0.08);
    } });
  }
  async function refresh() { needTex = false; const c = await GlobeTex.build(style, style === 'terrain' ? .35 : .78, 4096, 2048); g3.setTexture(c); }
  return {
    show() {
      ensure(); style = MapView.getStyle(); visible = true; $('#mapGlobe').classList.remove('hidden');
      if (!hint) { hint = document.createElement('div'); hint.className = 'globe-hint glass'; hint.textContent = 'Fais tourner le globe à la souris · molette pour zoomer · clique sur un endroit pour y aller sur la carte plane'; $('#page-map').appendChild(hint); }
      hint.classList.remove('hidden'); g3.start(); refresh();
    },
    hide() { if (!g3 || !visible) return; visible = false; $('#mapGlobe').classList.add('hidden'); if (hint) hint.classList.add('hidden'); g3.stop(); },
    dirty() { needTex = true; if (visible) { clearTimeout(this.t); this.t = setTimeout(refresh, 2000); } }
  };
})();
