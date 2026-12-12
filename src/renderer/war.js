// Guerres : déclarations, paix, lancement des batailles
const War = (() => {
  let zoneWar = null;
  const wars = () => list(W.wars);
  function sideOf(war) { const mc = myCountry(); if (!mc) return null; return war.attacker === mc.id ? 'a' : war.defender === mc.id ? 'd' : null; }

  function render() {
    const el = $('#warsBody'); if (!el) return;
    const ws = wars().sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || b.started - a.started);
    if (!ws.length) { el.innerHTML = '<div class="empty">Aucune guerre. Le monde est en paix… pour l\'instant.</div>'; return; }
    el.innerHTML = ws.map(w => {
      const A = country(w.attacker) || { name: '?', flag: null, color: '#888' }, D = country(w.defender) || { name: '?', flag: null, color: '#888' };
      const sc = w.score || { a: 0, d: 0 }, tot = (sc.a || 0) + (sc.d || 0);
      const side = sideOf(w), active = w.status === 'active';
      const bs = list(W.battles).filter(b => b.warId === w.id).sort((a, b) => b.created - a.created);
      const peaceFromOther = w.peaceOffer && side && w.peaceOffer !== side;
      return `<div class="war-card ${active ? '' : 'ended'}">
        <div class="war-head">
          <div class="war-side"><div class="f">${flagSVG(A.flag)}</div><div><h3>${esc(A.name)}</h3><small>Attaquant</small></div></div>
          <div class="war-vs"><div class="lbl">${active ? 'En guerre' : 'Guerre terminée'}</div><div class="score">${sc.a || 0} – ${sc.d || 0}</div><small class="muted">batailles gagnées · depuis le ${fmtShortDate(w.started)}</small></div>
          <div class="war-side right"><div><h3>${esc(D.name)}</h3><small>Défenseur</small></div><div class="f">${flagSVG(D.flag)}</div></div>
        </div>
        <div class="war-bar"><i style="width:${tot ? sc.a / tot * 100 : 50}%;background:${A.color}"></i><i style="flex:1;background:${D.color}"></i></div>
        ${w.reason ? `<p class="muted small" style="margin:0 0 10px">Casus belli : ${esc(w.reason)}</p>` : ''}
        ${!active && w.result ? `<p class="small" style="margin:0 0 10px">🕊️ ${esc(w.result)}</p>` : ''}
        <div class="war-actions">
          ${active && (side || isAdmin()) ? `<button class="btn danger" data-launch="${w.id}">💥 Lancer une bataille</button>` : ''}
          ${active && side && !w.peaceOffer ? `<button class="btn" data-peace="${w.id}">🕊️ Proposer la paix</button>` : ''}
          ${active && peaceFromOther ? `<button class="btn gold" data-accept="${w.id}">🕊️ Accepter la paix proposée</button>` : ''}
          ${active && w.peaceOffer && side === w.peaceOffer ? '<span class="muted small" style="align-self:center">Paix proposée, en attente…</span>' : ''}
          ${active && isAdmin() ? `<button class="btn" data-end="${w.id}">Terminer la guerre (admin)</button>` : ''}
          ${isAdmin() ? `<button class="btn danger small" data-delwar="${w.id}">🗑</button>` : ''}
        </div>
        ${bs.length ? `<div class="battle-list">${bs.map(b => `<div class="battle-row">
          <span class="st ${b.status}">${b.status === 'lobby' ? 'PRÉPARATION' : b.status === 'live' ? 'EN COURS' : 'TERMINÉE'}</span>
          <b style="flex:1">${esc(b.name || 'Bataille')}</b>
          ${b.status === 'ended' ? `<span class="small">${b.winner === 'a' ? '🏆 ' + esc(A.name) : '🛡️ ' + esc(D.name)}</span>` : ''}
          <button class="btn small ${b.status !== 'ended' ? 'gold' : ''}" data-open="${b.id}">${b.status === 'ended' ? 'Revoir' : (side || isAdmin()) ? 'Rejoindre' : 'Regarder'}</button>
        </div>`).join('')}</div>` : ''}
      </div>`;
    }).join('');
    $$('[data-launch]', el).forEach(b => b.onclick = () => startZone(b.dataset.launch));
    $$('[data-peace]', el).forEach(b => b.onclick = () => { const w = W.wars[b.dataset.peace]; Net.patch('wars/' + b.dataset.peace, { peaceOffer: sideOf({ ...w }) }).then(() => toast('Proposition de paix envoyée')).catch(fail); });
    $$('[data-accept]', el).forEach(b => b.onclick = () => endWar(b.dataset.accept, 'Paix signée d\'un commun accord'));
    $$('[data-end]', el).forEach(b => b.onclick = () => confirmBox('Terminer cette guerre ?', () => endWar(b.dataset.end, "Fin de la guerre décidée par l'administration")));
    $$('[data-delwar]', el).forEach(b => b.onclick = () => confirmBox('Supprimer définitivement cette guerre et ses batailles ?', async () => {
      const upd = { ['wars/' + b.dataset.delwar]: null };
      for (const bt of list(W.battles)) if (bt.warId === b.dataset.delwar) { upd['battles/' + bt.id] = null; upd['battleState/' + bt.id] = null; upd['battleOrders/' + bt.id] = null; }
      Net.multi(upd).catch(fail);
    }));
    $$('[data-open]', el).forEach(b => b.onclick = () => Battle.open(b.dataset.open));
  }

  async function endWar(id, result) {
    const w = W.wars[id]; if (!w) return;
    try {
      await Net.patch('wars/' + id, { status: 'ended', ended: now(), result, peaceOffer: null });
      const A = country(w.attacker), D = country(w.defender);
      await postNews(`Paix entre ${A ? A.name : '?'} et ${D ? D.name : '?'}`, result, 'peace', null, { countryId: w.attacker, others: [w.defender] });
      Net.log('Guerre terminée : ' + (A && A.name) + ' – ' + (D && D.name)); toast('La guerre est terminée');
    } catch (e) { fail(e); }
  }

  function openDeclare(targetId) {
    const mc = myCountry();
    if (!mc && !isAdmin()) return toast('Il faut un pays pour déclarer la guerre.', 'bad');
    const cs = countries();
    const m = modal(`<button class="close" data-close>✕</button><h2>⚔️ Déclaration de guerre</h2><div class="sub">La guerre sera annoncée au monde entier et inscrite sur la frise.</div>
      <div class="grid2">
        <div class="field"><label>Attaquant</label><select id="dwA" ${mc && !isAdmin() ? 'disabled' : ''}>${cs.map(c => `<option value="${c.id}" ${mc && c.id === mc.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Cible</label><select id="dwD">${cs.filter(c => !mc || c.id !== mc.id || isAdmin()).map(c => `<option value="${c.id}" ${c.id === targetId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>Casus belli (raison)</label><textarea id="dwR" rows="3" placeholder="Revendications territoriales, incident diplomatique…"></textarea></div>
      <div class="actions"><button class="btn" data-close>Annuler</button><button class="btn danger" id="dwGo">Déclarer la guerre</button></div>`);
    $('#dwGo', m).onclick = async () => {
      const a = $('#dwA', m).value, d = $('#dwD', m).value;
      if (a === d) return toast('Un pays ne peut pas s\'attaquer lui-même.', 'bad');
      if (wars().some(w => w.status === 'active' && ((w.attacker === a && w.defender === d) || (w.attacker === d && w.defender === a)))) return toast('Ces deux pays sont déjà en guerre.', 'bad');
      const reason = $('#dwR', m).value.trim();
      try {
        await Net.add('wars', { attacker: a, defender: d, started: now(), status: 'active', reason, score: { a: 0, d: 0 }, by: me.uid });
        const A = country(a), D = country(d);
        await postNews(`${A.name} déclare la guerre à ${D.name} !`, reason || 'Les armées se mettent en marche.', 'war', null, { countryId: a, others: [d] });
        Net.log('Guerre déclarée : ' + A.name + ' → ' + D.name);
        closeModal(); go('wars'); toast('La guerre est déclarée !');
      } catch (e) { fail(e); }
    };
  }

  // ---- choix du front : on clique sur la carte, là où les deux pays se touchent ----
  function startZone(warId) {
    zoneWar = warId; go('map'); selectTool('pan');
    MapView.setPickHandler(onFront);
    const b = $('#mapBanner'); b.classList.remove('hidden');
    b.innerHTML = '💥 <b>Clique sur le front</b> (là où les deux pays se touchent) pour y lancer la bataille · <b>Échap</b> pour annuler';
  }
  function cancelZone() { if (!zoneWar) return; zoneWar = null; MapView.setPickHandler(null); $('#mapBanner').classList.add('hidden'); }
  function finishZone() {}
  function onFront(p) {
    const warId = zoneWar; cancelZone();
    const w = W.wars[warId]; if (!w) return;
    const near = list(W.markers).filter(m => m.type !== 'text').sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    const def = near && Math.hypot(near.x - p.x, near.y - p.y) < 3000 ? 'Bataille de ' + near.name : 'Bataille du ' + fmtDate(now());
    const m = modal(`<h2>💥 Nouvelle bataille</h2><div class="sub">${esc((country(w.attacker) || {}).name)} contre ${esc((country(w.defender) || {}).name)}</div>
      <div class="field"><label>Nom de la bataille</label><input id="nbN" value="${esc(def)}"></div>
      <div class="field"><label>Taille du front</label><select id="nbS"><option value="900">Petit (escarmouche)</option><option value="1600" selected>Moyen (région)</option><option value="2800">Grand (offensive)</option><option value="4500">Immense (campagne)</option></select></div>
      <p class="muted small">Pas de zone imposée : pendant la bataille, chaque camp prend le territoire qu'il occupe. Tout ce qui est pris est reporté sur la carte à la fin.</p>
      <div class="actions"><button class="btn" data-close>Annuler</button><button class="btn danger" id="nbGo">Créer la bataille</button></div>`);
    $('#nbGo', m).onclick = async () => {
      const sw = +$('#nbS', m).value, sh = Math.round(sw * .62);
      const x0 = Math.round(Math.max(0, Math.min(WORLD_W - sw, p.x - sw / 2))), y0 = Math.round(Math.max(0, Math.min(WORLD_H - sh, p.y - sh / 2)));
      try {
        const name = $('#nbN', m).value.trim() || def;
        const id = await Net.add('battles', { warId, attacker: w.attacker, defender: w.defender, area: [x0, y0, sw, sh], status: 'lobby', created: Net.now(), createdBy: me.uid, name });
        Net.log('Bataille créée : ' + name);
        Discord.announce('battleStart', { title: '💥 ' + name, text: `**${(country(w.attacker) || {}).name || '?'}** attaque **${(country(w.defender) || {}).name || '?'}** sur ce front. Les généraux ont 10 minutes !`, countryId: w.attacker, others: [w.defender], area: [x0, y0, sw, sh] });
        closeModal(); Battle.open(id);
      } catch (e) { fail(e); }
    };
  }
  function pointIn(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if (((a.y > p.y) !== (b.y > p.y)) && (p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)) c = !c; } return c; }

  return { render, openDeclare, startZone, cancelZone, finishZone, zoneActive: () => !!zoneWar, pointIn, endWar };
})();
