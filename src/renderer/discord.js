// Liaison avec le serveur Discord « Oréalis »
//  • Annonces automatiques (guerres, paix, batailles, journal, chronique, nations, constructions…) envoyées par
//    des webhooks : n'importe quelle app qui fait l'action publie tout de suite, pas besoin de serveur allumé.
//  • Le bot (jeton gardé chiffré sur le PC de l'admin) : commandes /date /pays /nations /guerres /carte /construire,
//    lecture du salon des constructions, rôles des nations, analyse et création des salons/webhooks.
const Discord = (() => {
  const API = () => window.orealis && window.orealis.discord;
  const KINDS = {
    annonces: { label: '📣 Annonces', re: /annonce|info|politique|nouvelle|general|général/i, make: '📣annonces' },
    guerres: { label: '⚔️ Guerres & batailles', re: /guerre|bataille|war|conflit|milit|front/i, make: '⚔️guerres-et-batailles' },
    journal: { label: '📰 Journal', re: /journal|presse|gazette|dépêche|depeche|média|media|communiqu/i, make: '📰journal' },
    chronique: { label: '📜 Chronique', re: /chronique|histoire|frise|événement|evenement|archive/i, make: '📜chronique' },
    constructions: { label: '🏗️ Constructions', re: /construct|bâtiment|batiment|chantier|route|urbanis/i, make: '🏗️constructions' },
    bot: { label: '🤖 Commandes du bot', re: /bot|commande|cmd/i, make: '🤖commandes' }
  };
  const EVENTS = {
    war: ['guerres', 'Déclarations de guerre', 0xe0605a],
    peace: ['guerres', 'Traités de paix', 0x4fc28a],
    battleStart: ['guerres', 'Batailles qui commencent (avec la carte du front)', 0xff9f43],
    battle: ['guerres', 'Résultats des batailles (avec la carte)', 0xff9f43],
    news: ['journal', 'Communiqués du journal', 0xe8be62],
    timeline: ['chronique', 'Événements de la Chronique', 0xb07be0],
    country: ['annonces', 'Nouvelles nations', 0x5aa2e8],
    rp: ['annonces', 'Sessions RP (début / fin)', 0xb07be0],
    date: ['annonces', 'Changements de date par l\'admin', 0xe8be62],
    road: ['constructions', 'Routes et voies ferrées construites (avec la carte)', 0x9aa6b8],
    place: ['constructions', 'Villes et lieux fondés (avec la carte)', 0x9aa6b8]
  };
  const PERMS = (268435456 + 16 + 536870912 + 1024 + 2048 + 16384 + 32768 + 65536 + 64 + 131072).toString();
  const GUILD_HINT = '1400456483476607117';
  const cfg = () => (Net.W.discord || {});
  const hookOf = (kind) => { const c = (cfg().channels || {})[kind]; return c && c.hook; };
  const enabled = (ev) => { const e = cfg().events || {}; return e[ev] !== false; };

  // ---------- images ----------
  const b64 = (cv) => cv.toDataURL('image/png').split(',')[1];
  async function flagPng(c, w = 240, h = 160) {
    if (!c || !c.flag) return null;
    try {
      const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(flagSVG(c.flag, w, h)); await im.decode();
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; cv.getContext('2d').drawImage(im, 0, 0, w, h); return b64(cv);
    } catch { return null; }
  }
  // capture d'une zone de la carte (fond + frontières + routes + villes)
  async function snapshot(x, y, w, h, W = 1200, mark) {
    const H = Math.round(W * h / w), cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); const s = W / w;
    await MapView.renderRegion(g, x, y, w, h, W, H, { style: 'light', polAlpha: .62 });
    g.save(); g.setTransform(s, 0, 0, s, -x * s, -y * s);
    if (typeof Vec !== 'undefined' && Vec.ready) Vec.drawRivers(g, x, y, x + w, y + h, s, '#8cc3ec', { boost: 2 });
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const r of list(Net.W.roads)) {
      if (!r.pts || !r.pts.some(p => p[0] > x && p[1] > y && p[0] < x + w && p[1] < y + h)) continue;
      const st = r.type === 'autoroute' ? ['#d8952c', '#ffd36b', 3.2] : r.type === 'rail' ? ['#555', '#999', 1.6] : r.type === 'chemin' ? ['#b9a98a', '#f4ead4', 1.3] : ['#a99f8e', '#fff', 2.2];
      const px = Math.max(1.6, Math.min(8, st[2] * s));
      for (const [col, ww] of [[st[0], px + 1.6], [st[1], px]]) { g.strokeStyle = col; g.lineWidth = ww / s; g.beginPath(); r.pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); }
    }
    g.restore();
    g.font = '700 13px Inter'; g.textAlign = 'center';
    for (const m of list(Net.W.markers)) {
      if (m.type === 'text' || m.x < x || m.y < y || m.x > x + w || m.y > y + h) continue;
      const px = (m.x - x) * s, py = (m.y - y) * s;
      g.fillStyle = '#fff'; g.strokeStyle = '#1d2433'; g.lineWidth = 2; g.beginPath(); g.arc(px, py, m.type === 'capital' ? 6 : 4.5, 0, 7); g.fill(); g.stroke();
      g.lineWidth = 3.5; g.strokeStyle = 'rgba(255,255,255,.9)'; g.strokeText(m.name || '', px, py - 10); g.fillStyle = '#1d2433'; g.fillText(m.name || '', px, py - 10);
    }
    if (mark) { const px = (mark.x - x) * s, py = (mark.y - y) * s; g.strokeStyle = '#e0302a'; g.lineWidth = 3; g.beginPath(); g.arc(px, py, 18, 0, 7); g.stroke(); }
    // cadre doré + signature
    g.strokeStyle = '#e8be62'; g.lineWidth = 4; g.strokeRect(2, 2, W - 4, H - 4);
    g.font = '700 15px Cinzel, serif'; g.textAlign = 'right'; g.fillStyle = 'rgba(8,14,30,.75)'; const tag = "Le Monde d'Orealis · " + fmtDate(now()); const tw = g.measureText(tag).width;
    g.fillRect(W - tw - 22, H - 30, tw + 16, 24); g.fillStyle = '#f6dc9c'; g.fillText(tag, W - 14, H - 12);
    return b64(cv);
  }
  const boxAround = (x, y, w = 2200) => [x - w / 2, y - w * .3, w, w * .6];

  // ---------- annonces (webhooks) ----------
  function mentionOf(cid) { const c = cid && country(cid); return c && c.discord && c.discord.id ? `<@${c.discord.id}>` : ''; }
  async function post(kind, payload, files) {
    const url = hookOf(kind); if (!url || !API()) return false;
    const r = await API().webhook(url, { username: "Le Monde d'Orealis", allowed_mentions: { parse: ['users', ...(payload._everyone ? ['everyone'] : [])] }, ...payload, _everyone: undefined }, files);
    if (!r.ok) console.warn('Discord', kind, r.status, r.data);
    return r.ok;
  }
  // ev : clé d'EVENTS ; o : { title, text, countryId, others:[cid], area:[x,y,w,h], at:{x,y}, fields, everyone }
  async function announce(ev, o) {
    try {
      if (!EVENTS[ev] || !enabled(ev)) return;
      const [kind, , color] = EVENTS[ev]; if (!hookOf(kind)) return;
      const files = [], embed = { title: o.title, description: (o.text || '').slice(0, 3800), color, footer: { text: `📅 ${fmtDate(now())} · ${fmtTime(now(), false)} UTC+0` }, fields: o.fields || [] };
      const c = o.countryId && country(o.countryId);
      if (c) { embed.author = { name: c.name + (c.leader ? ' · ' + (c.leaderTitle ? c.leaderTitle + ' ' : '') + c.leader : '') }; const f = await flagPng(c); if (f) { files.push({ name: 'drapeau.png', b64: f }); embed.thumbnail = { url: 'attachment://drapeau.png' }; } }
      const area = o.area || (o.at ? boxAround(o.at.x, o.at.y, o.zoomW) : null);
      if (area) { const m = await snapshot(area[0], area[1], area[2], area[3], 1200, o.at); files.push({ name: 'carte.png', b64: m }); embed.image = { url: 'attachment://carte.png' }; }
      const content = [o.everyone ? '@everyone' : '', mentionOf(o.countryId), ...(o.others || []).map(mentionOf)].filter(Boolean).join(' ');
      await post(kind, { content, embeds: [embed], attachments: files.map((f, i) => ({ id: i, filename: f.name })), _everyone: !!o.everyone }, files);
    } catch (e) { console.warn('annonce Discord', e); }
  }
  // depuis le journal (postNews) : guerres, paix, batailles, communiqués
  function fromNews(kind, title, text, author, extra = {}) {
    const ev = kind === 'war' ? 'war' : kind === 'peace' ? 'peace' : kind === 'battle' ? 'battle' : 'news';
    return announce(ev, { title: (ev === 'war' ? '⚔️ ' : ev === 'peace' ? '🕊️ ' : ev === 'battle' ? '💥 ' : '📰 ') + title, text, countryId: author || extra.countryId, ...extra });
  }

  // ---------- bot (PC de l'admin qui a mis le jeton) ----------
  let ws = null, hb = null, seq = null, botUser = null, appId = null, running = false, stopFlag = false, intents = 1 | 512 | 32768, lockT = null, retry = 0, status = 'off', statusMsg = '';
  const setStatus = (s, m = '') => { status = s; statusMsg = m; if (typeof renderAdmin === 'function' && currentPage === 'admin' && adminTab === 'discord' && !(document.activeElement && document.activeElement.matches('input, textarea, select'))) renderAdmin(); };
  const rest = (m, r, p, f) => API().rest(m, r, p, f);
  async function hasToken() { return API() ? API().hasToken() : false; }
  async function setToken(t) {
    await API().setToken(t ? t.trim() : null); stop();
    if (!t) return { ok: true };
    const me_ = await rest('GET', '/users/@me'); if (!me_.ok) { await API().setToken(null); return { ok: false, msg: me_.status === 401 ? 'Jeton refusé par Discord (copie-le à nouveau depuis le portail).' : 'Discord ne répond pas (' + me_.status + ').' }; }
    return { ok: true, bot: me_.data };
  }
  async function info() {
    const u = await rest('GET', '/users/@me'); if (!u.ok) return { ok: false };
    const a = await rest('GET', '/oauth2/applications/@me'); const gs = await rest('GET', '/users/@me/guilds');
    appId = a.ok ? a.data.id : u.data.id; botUser = u.data;
    return { ok: true, bot: u.data, appId, guilds: gs.ok ? gs.data : [], invite: `https://discord.com/oauth2/authorize?client_id=${appId}&scope=bot%20applications.commands&permissions=${PERMS}&guild_id=${GUILD_HINT}` };
  }
  // analyse des salons du serveur → proposition de liaison automatique
  async function analyze(guildId) {
    const r = await rest('GET', `/guilds/${guildId}/channels`); if (!r.ok) return { ok: false, msg: 'Impossible de lire les salons (' + r.status + ')' };
    const text = r.data.filter(c => c.type === 0 || c.type === 5).sort((a, b) => a.position - b.position);
    const cats = Object.fromEntries(r.data.filter(c => c.type === 4).map(c => [c.id, c.name]));
    const used = new Set(), map = {};
    for (const [k, K] of Object.entries(KINDS)) { const c = text.find(c => !used.has(c.id) && K.re.test(c.name)); if (c) { map[k] = c.id; used.add(c.id); } }
    return { ok: true, channels: text.map(c => ({ id: c.id, name: c.name, cat: cats[c.parent_id] || '', type: c.type })), map };
  }
  async function createChannel(guildId, kind) {
    const r = await rest('POST', `/guilds/${guildId}/channels`, { name: KINDS[kind].make, type: 0, topic: "Publié automatiquement par Le Monde d'Orealis" });
    return r.ok ? r.data : null;
  }
  async function iconB64() { try { const im = new Image(); im.src = 'icon.png'; await im.decode(); const cv = document.createElement('canvas'); cv.width = cv.height = 128; cv.getContext('2d').drawImage(im, 0, 0, 128, 128); return cv.toDataURL('image/png'); } catch { return null; } }
  // relie : un webhook par salon choisi, config enregistrée pour toutes les apps, commandes du bot
  async function link(guildId, guildName, map, chanNames) {
    const avatar = await iconB64(); const channels = {}; const old = cfg().channels || {};
    for (const [kind, chId] of Object.entries(map)) {
      if (!chId) continue;
      let hook = old[kind] && old[kind].id === chId ? old[kind].hook : null;
      if (!hook) {
        const ex = await rest('GET', `/channels/${chId}/webhooks`);
        const mine = ex.ok && ex.data.find(w => w.name === "Le Monde d'Orealis" && w.token);
        const w = mine || (await rest('POST', `/channels/${chId}/webhooks`, { name: "Le Monde d'Orealis", avatar })).data;
        if (!w || !w.token) return { ok: false, msg: `Impossible de créer le webhook dans #${chanNames[chId] || chId} : donne au bot la permission « Gérer les webhooks ».` };
        hook = `https://discord.com/api/webhooks/${w.id}/${w.token}`;
      }
      channels[kind] = { id: chId, name: chanNames[chId] || '', hook };
    }
    await Net.patch('config/discord', { guildId, guildName, channels, appId, botName: botUser ? botUser.username : '', linkedAt: Net.now() });
    await registerCommands(guildId);
    const welcome = channels.annonces || Object.values(channels)[0];
    if (welcome) await API().webhook(welcome.hook, { username: "Le Monde d'Orealis", embeds: [{ title: "🌍 Le Monde d'Orealis est relié à ce serveur", description: `Les guerres, batailles, traités, communiqués, la Chronique et les constructions seront annoncés ici automatiquement.\n\n**Commandes :** \`/date\` · \`/pays\` · \`/nations\` · \`/guerres\` · \`/carte\` · \`/construire\``, color: 0xe8be62, footer: { text: `📅 ${fmtDate(now())}` } }] }).catch(() => {});
    start();
    return { ok: true };
  }
  async function registerCommands(guildId) {
    if (!appId) await info();
    const cmds = [
      { name: 'date', description: "Date et heure du monde d'Orealis" },
      { name: 'pays', description: "Fiche d'une nation", options: [{ type: 3, name: 'nom', description: 'Nom du pays', required: true }] },
      { name: 'nations', description: 'Toutes les nations du monde' },
      { name: 'guerres', description: 'Les guerres en cours' },
      { name: 'carte', description: 'La carte politique du monde (ou zoomée sur un pays)', options: [{ type: 3, name: 'pays', description: 'Zoomer sur ce pays (facultatif)', required: false }] },
      { name: 'construire', description: 'Demander une construction (route, ville, port, usine…)', options: [{ type: 3, name: 'demande', description: 'Quoi et où ?', required: true }] }
    ];
    return rest('PUT', `/applications/${appId}/guilds/${guildId}/commands`, cmds);
  }

  // un seul PC fait tourner le bot à la fois (verrou dans la base)
  async function takeLock() {
    const L = cfg().lock;
    if (L && L.uid !== Net.me.uid && Net.now() - (L.at || 0) < 70000) return false;
    await Net.patch('config/discord', { lock: { uid: Net.me.uid, at: Net.now(), name: Net.me.username } }); return true;
  }
  async function start() {
    if (running || !API() || !isAdmin() || !(await hasToken()) || !cfg().guildId) return;
    if (!(await takeLock())) { setStatus('other', 'Le bot tourne déjà sur le PC de ' + ((cfg().lock || {}).name || 'un autre admin')); setTimeout(start, 75000); return; }
    running = true; stopFlag = false;
    clearInterval(lockT); lockT = setInterval(() => { if (running) Net.patch('config/discord', { lock: { uid: Net.me.uid, at: Net.now(), name: Net.me.username } }).catch(() => {}); }, 30000);
    if (!appId) await info();
    connect();
  }
  function stop() { stopFlag = true; running = false; clearInterval(hb); clearInterval(lockT); clearInterval(presT); if (ws) try { ws.close(1000); } catch { } ws = null; setStatus('off'); }
  let presT = null;
  async function connect() {
    const tok = await API().getToken(); if (!tok) return stop();
    setStatus('connecting');
    ws = new WebSocket('wss://gateway.discord.gg/?v=10&encoding=json');
    const send = (op, d) => ws && ws.readyState === 1 && ws.send(JSON.stringify({ op, d }));
    ws.onmessage = (m) => {
      const p = JSON.parse(m.data); if (p.s) seq = p.s;
      if (p.op === 10) {
        clearInterval(hb); hb = setInterval(() => send(1, seq), p.d.heartbeat_interval);
        send(2, { token: tok, intents, properties: { os: 'windows', browser: 'orealis', device: 'orealis' }, presence: presence() });
      } else if (p.op === 7 || p.op === 9) { try { ws.close(4000); } catch { } }
      else if (p.op === 0) dispatch(p.t, p.d, send);
    };
    ws.onclose = (e) => {
      clearInterval(hb); clearInterval(presT);
      if (stopFlag) return;
      if (e.code === 4014 && intents & 32768) { intents = 1 | 512; setStatus('connecting', "Active « Message Content Intent » dans le portail Discord pour lire le salon des constructions."); }
      if (e.code === 4004) { stop(); setStatus('error', 'Jeton refusé par Discord.'); return; }
      retry = Math.min(retry + 1, 6); setTimeout(() => { if (!stopFlag) connect(); }, 1500 * retry);
    };
  }
  const presence = () => ({ activities: [{ name: `${fmtDate(now())}${Net.W.world && Net.W.world.rp ? ' · session RP' : ''}`, type: 0 }], status: 'online', since: null, afk: false });
  function dispatch(t, d, send) {
    if (t === 'READY') { retry = 0; botUser = d.user; setStatus('on', statusMsg); clearInterval(presT); presT = setInterval(() => send(3, presence()), 60000); }
    if (t === 'INTERACTION_CREATE' && d.type === 2) onCommand(d).catch(e => console.warn(e));
    if (t === 'MESSAGE_CREATE' && !d.author.bot && d.guild_id === cfg().guildId) {
      const ch = (cfg().channels || {}).constructions;
      if (ch && d.channel_id === ch.id && d.content && d.content.trim().length > 3) addRequest(d.id, d.channel_id, d.author, d.content.trim());
    }
  }
  async function addRequest(msgId, chId, author, text) {
    await Net.put('discordReq/' + msgId, { text: text.slice(0, 1500), author: author.global_name || author.username, authorId: author.id, channelId: chId, at: Net.now(), game: now(), status: 'pending' });
    rest('PUT', `/channels/${chId}/messages/${msgId}/reactions/${encodeURIComponent('📝')}/@me`);
  }
  async function decide(id, ok, note) {
    const r = (Net.W.discordReq || {})[id]; if (!r) return;
    await Net.patch('discordReq/' + id, { status: ok ? 'accepted' : 'refused', by: Net.me.username, note: note || '' });
    if (await hasToken() && r.channelId && !String(id).startsWith('i')) {
      rest('PUT', `/channels/${r.channelId}/messages/${id}/reactions/${encodeURIComponent(ok ? '✅' : '❌')}/@me`);
      rest('POST', `/channels/${r.channelId}/messages`, { content: `${ok ? '✅ Construction **acceptée**' : '❌ Construction **refusée**'} par l'administration${note ? ' — ' + note : ''}.`, message_reference: { message_id: id }, allowed_mentions: { replied_user: true } });
    } else if (hookOf('constructions')) post('constructions', { content: `<@${r.authorId}> ${ok ? '✅ ta demande est **acceptée**' : '❌ ta demande est **refusée**'} : « ${r.text.slice(0, 200)} »${note ? ' — ' + note : ''}` });
  }

  // ---------- commandes ----------
  const findCountry = (q) => { q = (q || '').toLowerCase().trim(); const cs = countries(); return cs.find(c => c.name.toLowerCase() === q) || cs.find(c => c.name.toLowerCase().includes(q) || (c.official || '').toLowerCase().includes(q)); };
  async function reply(d, data, files) { return rest('POST', `/interactions/${d.id}/${d.token}/callback`, { type: 4, data: { ...data, attachments: (files || []).map((f, i) => ({ id: i, filename: f.name })) } }, files); }
  async function onCommand(d) {
    const name = d.data.name, opt = Object.fromEntries((d.data.options || []).map(o => [o.name, o.value]));
    const gold = 0xe8be62;
    if (name === 'date') {
      const t = now(); return reply(d, { embeds: [{ title: '🕰️ ' + fmtDate(t), description: `**${fmtTime(t, false)}** UTC+0${Net.W.world && Net.W.world.rp ? '\n🎭 **Session RP en cours** — le temps passe ×5' : ''}`, color: gold }] });
    }
    if (name === 'pays') {
      const c = findCountry(opt.nom); if (!c) return reply(d, { content: `Aucun pays ne s'appelle « ${opt.nom} ».`, flags: 64 });
      const f = await flagPng(c), files = f ? [{ name: 'drapeau.png', b64: f }] : [];
      const tz = (Array.isArray(c.timezones) && c.timezones.length ? c.timezones : [c.utcOffset || 0]).map(fmtOffset).join(', ');
      return reply(d, { embeds: [{ title: c.name, description: (c.official || '') + (c.motto ? `\n*« ${c.motto} »*` : ''), color: parseInt((c.color || '#e8be62').slice(1), 16), thumbnail: f ? { url: 'attachment://drapeau.png' } : undefined,
        fields: [{ name: 'Capitale', value: c.capital || '—', inline: true }, { name: 'Régime', value: c.government || '—', inline: true }, { name: 'Dirigeant', value: c.leader ? (c.leaderTitle ? c.leaderTitle + ' ' : '') + c.leader : '—', inline: true },
          { name: 'Population', value: fmtNum(c.population || 0), inline: true }, { name: 'Armée', value: fmtNum(c.army || 0) + ' soldats', inline: true }, { name: 'Fuseaux', value: tz, inline: true },
          ...(c.discord && c.discord.id ? [{ name: 'Joueur', value: `<@${c.discord.id}>`, inline: true }] : [])] }], allowed_mentions: { parse: [] } }, files);
    }
    if (name === 'nations') {
      const cs = countries(); return reply(d, { embeds: [{ title: `🏳️ Les nations d'Orealis (${cs.length})`, color: gold, description: cs.map(c => `**${c.name}** — ${c.government || ''}${c.capital ? ' · ' + c.capital : ''}${c.discord && c.discord.id ? ' · <@' + c.discord.id + '>' : ''}`).join('\n').slice(0, 3900) || 'Aucune nation.' }], allowed_mentions: { parse: [] } });
    }
    if (name === 'guerres') {
      const ws_ = list(Net.W.wars).filter(w => w.status === 'active');
      return reply(d, { embeds: [{ title: `⚔️ Guerres en cours (${ws_.length})`, color: 0xe0605a, description: ws_.map(w => { const A = country(w.attacker), D = country(w.defender); return `**${A ? A.name : '?'}** contre **${D ? D.name : '?'}** — batailles gagnées ${(w.score || {}).a || 0} – ${(w.score || {}).d || 0}${w.reason ? '\n> ' + w.reason.slice(0, 140) : ''}`; }).join('\n\n') || 'Le monde est en paix.' }] });
    }
    if (name === 'carte') {
      await rest('POST', `/interactions/${d.id}/${d.token}/callback`, { type: 5 });
      let area = [0, 0, WORLD_W, WORLD_H], title = '🗺️ Le monde d\'Orealis';
      const c = opt.pays && findCountry(opt.pays);
      if (c) { const mk = list(Net.W.markers).filter(m => m.countryId === c.id); if (mk.length) { const xs = mk.map(m => m.x), ys = mk.map(m => m.y); const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2, w = Math.max(2400, (Math.max(...xs) - Math.min(...xs)) * 1.6); area = [cx - w / 2, cy - w * .3, w, w * .6]; title = '🗺️ ' + c.name; } }
      const img = await snapshot(area[0], area[1], area[2], area[3], 1600);
      return rest('PATCH', `/webhooks/${appId}/${d.token}/messages/@original`, { embeds: [{ title, color: gold, image: { url: 'attachment://carte.png' }, footer: { text: fmtDate(now()) } }], attachments: [{ id: 0, filename: 'carte.png' }] }, [{ name: 'carte.png', b64: img }]);
    }
    if (name === 'construire') {
      const u = d.member ? d.member.user : d.user;
      await Net.put('discordReq/i' + d.id, { text: String(opt.demande).slice(0, 1500), author: u.global_name || u.username, authorId: u.id, channelId: d.channel_id, at: Net.now(), game: now(), status: 'pending' });
      return reply(d, { embeds: [{ title: '📝 Demande de construction enregistrée', description: `« ${opt.demande} »\nL'administration va l'examiner dans l'app.`, color: 0x9aa6b8 }] });
    }
  }

  // ---------- liaisons joueurs ↔ Discord + rôles ----------
  async function resolveMembers() {
    const g = cfg().guildId; if (!g) return { ok: false, msg: 'Serveur non relié' };
    let n = 0, miss = [];
    for (const c of countries()) {
      const q = c.discord && c.discord.name; if (!q) continue;
      const r = await rest('GET', `/guilds/${g}/members/search?query=${encodeURIComponent(q.replace(/^@/, ''))}&limit=5`);
      const m = r.ok && r.data.find(m => [m.user.username, m.user.global_name, m.nick].some(x => x && x.toLowerCase() === q.toLowerCase().replace(/^@/, ''))) || (r.ok && r.data[0]);
      if (m) { await Net.patch('countries/' + c.id + '/discord', { id: m.user.id, tag: m.user.username }); n++; } else miss.push(c.name);
    }
    return { ok: true, n, miss };
  }
  async function syncRoles() {
    const g = cfg().guildId; if (!g) return { ok: false, msg: 'Serveur non relié' };
    const roles = await rest('GET', `/guilds/${g}/roles`); if (!roles.ok) return { ok: false, msg: 'Lecture des rôles impossible' };
    let n = 0;
    for (const c of countries()) {
      const col = parseInt((c.color || '#888888').slice(1), 16);
      let role = roles.data.find(r => r.name === c.name);
      if (!role) { const r = await rest('POST', `/guilds/${g}/roles`, { name: c.name, color: col, hoist: true, mentionable: true }); if (!r.ok) return { ok: false, msg: "Création de rôle refusée : donne au bot « Gérer les rôles » et place son rôle en haut de la liste." }; role = r.data; }
      else if (role.color !== col) await rest('PATCH', `/guilds/${g}/roles/${role.id}`, { color: col });
      if (c.discord && c.discord.id) { const r = await rest('PUT', `/guilds/${g}/members/${c.discord.id}/roles/${role.id}`); if (r.ok) n++; }
    }
    return { ok: true, n };
  }
  async function manual(kind, title, text, everyone, withMap) {
    const files = [], embed = { title, description: text, color: 0xe8be62, footer: { text: `📅 ${fmtDate(now())} · ${Net.me ? Net.me.username : ''}` } };
    if (withMap) { const v = MapView.view; const W_ = innerWidth / v.s, H_ = innerHeight / v.s; files.push({ name: 'carte.png', b64: await snapshot(v.x, v.y, W_, H_ * .8, 1400) }); embed.image = { url: 'attachment://carte.png' }; }
    return post(kind, { content: everyone ? '@everyone' : '', embeds: [embed], attachments: files.map((f, i) => ({ id: i, filename: f.name })), _everyone: everyone }, files);
  }

  return { KINDS, EVENTS, announce, fromNews, snapshot, hasToken, setToken, info, analyze, createChannel, link, start, stop, decide, resolveMembers, syncRoles, manual, registerCommands, get status() { return status; }, get statusMsg() { return statusMsg; }, available: () => !!API() };
})();
