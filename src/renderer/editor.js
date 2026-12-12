// Éditeur de carte façon iD (OpenStreetMap) : points, lignes, surfaces, préréglages, étiquettes,
// annuler/rétablir, enregistrement en « groupe de modifications » avec commentaire.
// Un pays ne modifie que son territoire ; les cours d'eau naturels restent ; les admins modifient partout.
const Editor = (() => {
  let active = false, mode = 'browse', draft = null, sel = null, drag = null, hoverId = null, panelView = 'none', search = '';
  let undoS = [], redoS = [];
  const created = new Set();         // ids créés pendant la session (pas encore sur le serveur)
  const $e = (q) => document.querySelector(q);
  const r3 = (v) => Math.round(v * 1000) / 1000;
  const clone = (f) => f ? { ...f, p: f.p.slice(), t: { ...(f.t || {}) } } : null;
  const s = () => MapView.view.s;

  // ---------- droits ----------
  const admin = () => typeof isAdmin === 'function' && isAdmin();
  const myC = () => typeof myCountry === 'function' ? myCountry() : null;
  function ownerAt(x, y) { const c = countryByColor(MapView.politicalAt(x, y)); return c ? c.id : null; }
  function canPoint(x, y) {
    if (x < 0 || y < 0 || x > WORLD_W || y > WORLD_H) return 'Hors de la carte.';
    if (admin()) return null;
    const mc = myC(); if (!mc) return 'Seuls les pays peuvent modifier la carte.';
    if (ownerAt(x, y) !== mc.id) return `Tu ne peux modifier que le territoire de ${mc.name}.`;
    return null;
  }
  function canFeature(f) {
    if (!f) return 'Rien à modifier.';
    if (admin()) return null;
    const mc = myC(); if (!mc) return 'Seuls les pays peuvent modifier la carte.';
    if (OSM.isWater(f.t)) return 'Les cours d\'eau et lacs naturels ne peuvent être modifiés que par les admins.';
    const orig = OSM.server.get(f.id);
    if (orig && orig.cid && orig.cid !== mc.id) return 'Cet élément appartient à ' + ((country(orig.cid) || {}).name || 'un autre pays') + '.';
    for (let i = 0; i < f.p.length; i += 2) { const e = canPoint(f.p[i], f.p[i + 1]); if (e) return e; }
    return null;
  }

  // ---------- modifications locales + annuler ----------
  function commit(id, before, after, label) {
    undoS.push({ id, before: clone(before), after: clone(after), label }); redoS = [];
    if (after) OSM.setLocal(id, after); else if (OSM.server.has(id)) OSM.setLocal(id, null); else { OSM.clearLocal(id); created.delete(id); }
    ui();
  }
  function applyState(id, f) { if (f) OSM.setLocal(id, clone(f)); else if (OSM.server.has(id)) OSM.setLocal(id, null); else OSM.clearLocal(id); }
  function undo() { const e = undoS.pop(); if (!e) return; applyState(e.id, e.before); redoS.push(e); if (sel && sel.id === e.id && !e.before) sel = null; ui(); }
  function redo() { const e = redoS.pop(); if (!e) return; applyState(e.id, e.after); undoS.push(e); ui(); }
  function pending() {
    let c = 0, m = 0, d = 0;
    for (const [id, f] of OSM.local) { const sv = OSM.server.get(id); if (!f) { if (sv) d++; } else if (!sv) c++; else if (JSON.stringify(f.p) !== JSON.stringify(sv.p) || JSON.stringify(f.t || {}) !== JSON.stringify(sv.t || {})) m++; }
    return { c, m, d, n: c + m + d };
  }

  // ---------- entrées souris ----------
  const tol = () => 9 / s();
  function snapAt(w, exceptId) { if (window.event && window.event.altKey) return w; const v = OSM.snapVertex(w.x, w.y, tol(), exceptId); return v || w; }
  function vertexAt(f, w) { for (let i = 0; i < f.p.length; i += 2) if (Math.hypot(f.p[i] - w.x, f.p[i + 1] - w.y) < tol()) return i; return -1; }
  function midAt(f, w) {
    const n = f.p.length; const last = f.k === 'a' ? n : n - 2;
    for (let i = 0; i < last; i += 2) { const j = (i + 2) % n; const mx = (f.p[i] + f.p[j]) / 2, my = (f.p[i + 1] + f.p[j + 1]) / 2; if (Math.hypot(mx - w.x, my - w.y) < tol()) return i; }
    return -1;
  }
  function down(e, w) {
    if (e.button !== 0) return false;
    if (mode === 'point') {
      const err = canPoint(w.x, w.y); if (err) { toast(err, 'bad'); return true; }
      const id = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const f = { id, k: 'n', p: [r3(w.x), r3(w.y)], t: {} }; created.add(id);
      commit(id, null, f, 'Point'); sel = { id }; mode = 'browse'; panelView = 'presets'; search = ''; ui(); return true;
    }
    if (mode === 'line' || mode === 'area') {
      const q = snapAt(w), err = canPoint(q.x, q.y); if (err) { toast(err, 'bad'); return true; }
      if (!draft) draft = { k: mode === 'line' ? 'w' : 'a', p: [] };
      const n = draft.p.length;
      if (n >= 2) {
        const f0 = MapView.toScreen(draft.p[0], draft.p[1]), fl = MapView.toScreen(draft.p[n - 2], draft.p[n - 1]);
        if (draft.k === 'a' && n >= 6 && Math.hypot(f0.x - e.offsetX, f0.y - e.offsetY) < 10) return finishDraft(), true;
        if (Math.hypot(fl.x - e.offsetX, fl.y - e.offsetY) < 8 || e.detail >= 2) { if (n >= (draft.k === 'a' ? 6 : 4)) finishDraft(); return true; }
      }
      draft.p.push(r3(q.x), r3(q.y)); return true;
    }
    // sélection / déplacement
    if (sel) {
      const f = OSM.cur(sel.id);
      if (f && f.k !== 'n') {
        const vi = vertexAt(f, w);
        if (vi >= 0) { if (!canEdit(f)) return true; drag = { kind: 'v', i: vi, before: clone(f), moved: false }; return true; }
        const mi = midAt(f, w);
        if (mi >= 0) { if (!canEdit(f)) return true; const nf = clone(f); nf.p.splice(mi + 2, 0, r3(w.x), r3(w.y)); OSM.setLocal(f.id, nf); drag = { kind: 'v', i: mi + 2, before: clone(f), moved: true }; return true; }
      }
      const hh = f && (f.k === 'n' ? (Math.hypot(f.p[0] - w.x, f.p[1] - w.y) < tol() ? f : null) : OSM.hit(w.x, w.y, tol()));
      if (f && hh && hh.id === f.id) {
        if (!canEdit(f)) return true;
        drag = { kind: 'all', from: w, before: clone(f), moved: false }; return true;
      }
    }
    const h = OSM.hit(w.x, w.y, tol());
    if (h) { sel = { id: h.id }; panelView = 'inspect'; ui(); return true; }
    if (sel) { sel = null; panelView = 'none'; ui(); }
    return false;   // clic dans le vide : on laisse glisser la carte
  }
  function canEdit(f) { const e = canFeature(f); if (e) { toast(e, 'bad'); return false; } return true; }
  function move(e, w) {
    hoverId = null;
    if (drag) {
      const f = OSM.cur(sel.id); if (!f) return true; const nf = clone(f);
      if (drag.kind === 'v') { const q = snapAt(w, f.id); nf.p[drag.i] = r3(q.x); nf.p[drag.i + 1] = r3(q.y); }
      else { const dx = w.x - drag.from.x, dy = w.y - drag.from.y; for (let i = 0; i < nf.p.length; i += 2) { nf.p[i] = r3(drag.before.p[i] + dx); nf.p[i + 1] = r3(drag.before.p[i + 1] + dy); } }
      drag.moved = true; OSM.setLocal(f.id, nf); return true;
    }
    if (mode === 'browse') { const h = OSM.hit(w.x, w.y, tol()); hoverId = h ? h.id : null; MapView.cursor(); }
    return mode !== 'browse';
  }
  function up(e, w) {
    if (!drag) return false;
    const d = drag; drag = null; const f = OSM.cur(sel.id);
    if (!d.moved) return true;
    if (!f) { applyState(sel.id, d.before); ui(); return true; }
    const err = canFeature(f);
    if (err) { toast(err, 'bad'); applyState(f.id, d.before); return true; }
    commit(f.id, d.before, f, d.kind === 'v' ? 'Sommet déplacé' : 'Déplacement'); return true;
  }
  function finishDraft() {
    const d = draft; draft = null; if (!d) return;
    const id = (d.k === 'a' ? 'a' : 'w') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const f = { id, k: d.k, p: d.p, t: d.k === 'a' ? {} : {} }; created.add(id);
    commit(id, null, f, d.k === 'a' ? 'Surface' : 'Ligne');
    sel = { id }; mode = 'browse'; panelView = 'presets'; search = ''; ui();
  }
  function key(e) {
    if (!active) return;
    const ae = document.activeElement;
    if (ae && ae.matches('input, textarea, select')) { if (e.key === 'Escape' && ae.closest('#edPanel')) ae.blur(); else if (ae.type !== 'checkbox') return; }
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); redo(); return; }
    if ((e.ctrlKey || e.metaKey) && k === 's') { e.preventDefault(); save(); return; }
    if (k === '1') setMode('point'); else if (k === '2') setMode('line'); else if (k === '3') setMode('area');
    else if (k === 'escape') { if (draft) { draft = null; } else if (mode !== 'browse') mode = 'browse'; else { sel = null; panelView = 'none'; } ui(); }
    else if (k === 'enter' && draft) { if (draft.p.length >= (draft.k === 'a' ? 6 : 4)) finishDraft(); }
    else if (k === 'backspace' && draft) { draft.p.splice(-2, 2); if (!draft.p.length) draft = null; MapView.redraw(); }
    else if ((k === 'delete' || (k === 'backspace' && !draft)) && sel) { e.preventDefault(); removeSel(); }
  }
  function removeSel() {
    const f = OSM.cur(sel.id); if (!f || !canEdit(f)) return;
    commit(f.id, f, null, 'Suppression'); sel = null; panelView = 'none'; ui();
  }
  function removeVertex(i) {
    const f = OSM.cur(sel.id); if (!f || !canEdit(f)) return;
    if (f.p.length <= (f.k === 'a' ? 6 : 4)) return removeSel();
    const nf = clone(f); nf.p.splice(i, 2); commit(f.id, f, nf, 'Sommet supprimé');
  }

  // ---------- dessin des poignées / brouillon ----------
  function drawUI(g, o) {
    const S = (x, y) => o.toScreen(x, y);
    g.lineCap = 'round'; g.lineJoin = 'round';
    const outline = (f, col, w) => { if (!f || !f.p) return; g.beginPath(); for (let i = 0; i < f.p.length; i += 2) { const a = S(f.p[i], f.p[i + 1]); i ? g.lineTo(a.x, a.y) : g.moveTo(a.x, a.y); } if (f.k === 'a') g.closePath(); g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
    if (hoverId && (!sel || sel.id !== hoverId)) { const f = OSM.cur(hoverId); if (f) { if (f.k === 'n') { const a = S(f.p[0], f.p[1]); g.strokeStyle = 'rgba(255,200,40,.8)'; g.lineWidth = 3; g.beginPath(); g.arc(a.x, a.y, 11, 0, 7); g.stroke(); } else outline(f, 'rgba(255,200,40,.55)', 6); } }
    if (sel) {
      const f = OSM.cur(sel.id);
      if (f) {
        const ro = !!canFeature(f);
        if (f.k === 'n') { const a = S(f.p[0], f.p[1]); g.fillStyle = 'rgba(255,170,0,.25)'; g.strokeStyle = ro ? '#9aa' : '#ffb000'; g.lineWidth = 3; g.beginPath(); g.arc(a.x, a.y, 13, 0, 7); g.fill(); g.stroke(); }
        else {
          if (f.k === 'a') { g.beginPath(); for (let i = 0; i < f.p.length; i += 2) { const a = S(f.p[i], f.p[i + 1]); i ? g.lineTo(a.x, a.y) : g.moveTo(a.x, a.y); } g.closePath(); g.fillStyle = 'rgba(255,176,0,.12)'; g.fill(); }
          outline(f, ro ? 'rgba(150,160,170,.9)' : 'rgba(255,176,0,.9)', 2.5);
          if (!ro) {
            const n = f.p.length, last = f.k === 'a' ? n : n - 2;
            for (let i = 0; i < last; i += 2) { const j = (i + 2) % n; const a = S((f.p[i] + f.p[j]) / 2, (f.p[i + 1] + f.p[j + 1]) / 2); g.fillStyle = 'rgba(255,255,255,.75)'; g.strokeStyle = '#d08a00'; g.lineWidth = 1; g.beginPath(); g.arc(a.x, a.y, 3.2, 0, 7); g.fill(); g.stroke(); }
            for (let i = 0; i < n; i += 2) { const a = S(f.p[i], f.p[i + 1]); g.fillStyle = '#fff'; g.strokeStyle = '#d08a00'; g.lineWidth = 2; g.beginPath(); g.arc(a.x, a.y, 4.6, 0, 7); g.fill(); g.stroke(); }
          }
        }
      }
    }
    if (draft && draft.p.length) {
      g.beginPath(); for (let i = 0; i < draft.p.length; i += 2) { const a = S(draft.p[i], draft.p[i + 1]); i ? g.lineTo(a.x, a.y) : g.moveTo(a.x, a.y); }
      if (o.mouse.in) { const q = snapAt({ x: o.mouse.wx, y: o.mouse.wy }); const a = S(q.x, q.y); g.lineTo(a.x, a.y); }
      if (draft.k === 'a') { g.closePath(); g.fillStyle = 'rgba(255,176,0,.15)'; g.fill(); }
      g.strokeStyle = '#ffb000'; g.lineWidth = 2.5; g.setLineDash([8, 5]); g.stroke(); g.setLineDash([]);
      for (let i = 0; i < draft.p.length; i += 2) { const a = S(draft.p[i], draft.p[i + 1]); g.fillStyle = '#fff'; g.strokeStyle = '#d08a00'; g.lineWidth = 2; g.beginPath(); g.arc(a.x, a.y, 4.5, 0, 7); g.fill(); g.stroke(); }
    }
    if ((mode !== 'browse') && o.mouse.in) {
      const q = snapAt({ x: o.mouse.wx, y: o.mouse.wy }); const a = S(q.x, q.y);
      if (q.x !== o.mouse.wx) { g.strokeStyle = '#ffb000'; g.lineWidth = 2; g.beginPath(); g.arc(a.x, a.y, 8, 0, 7); g.stroke(); }
      const ok = !canPoint(q.x, q.y); g.fillStyle = ok ? 'rgba(255,176,0,.9)' : 'rgba(224,70,60,.9)'; g.beginPath(); g.arc(a.x, a.y, 3, 0, 7); g.fill();
    }
  }

  // ---------- panneau (inspecteur) ----------
  const esc_ = (v) => esc(String(v ?? ''));
  function ui() {
    MapView.refresh();
    const bar = $e('#edBar'), pn = $e('#edPanel'); if (!bar || !pn) return;
    const pd = pending();
    $$('#edBar [data-mode]').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    $e('#edUndo').disabled = !undoS.length; $e('#edRedo').disabled = !redoS.length;
    $e('#edSave').innerHTML = `💾 Enregistrer${pd.n ? ` <b>${pd.n}</b>` : ''}`; $e('#edSave').disabled = !pd.n;
    const f = sel && OSM.cur(sel.id);
    if (panelView === 'presets' && f) return renderPresets(pn, f);
    if (f) return renderInspect(pn, f);
    const mc = myC();
    pn.innerHTML = `<div class="ed-head"><b>✏️ Éditeur de carte</b><span class="muted small">${admin() ? 'Administrateur : tu peux modifier partout' : mc ? 'Tu peux modifier le territoire de <b>' + esc(mc.name) + '</b>' : ''}</span></div>
      <div class="ed-help">
        <p><b>Sélectionner</b> : clique sur une rue, un bâtiment, une zone…</p>
        <p><b>Dessiner</b> : <kbd>1</kbd> Point · <kbd>2</kbd> Ligne · <kbd>3</kbd> Surface. Clique les sommets, double-clic ou <kbd>Entrée</kbd> pour finir. Les sommets s'accrochent aux routes proches (<kbd>Alt</kbd> pour l'éviter).</p>
        <p><b>Modifier</b> : glisse les sommets ou l'élément entier ; les petits ronds au milieu ajoutent un sommet ; clic droit sur un sommet pour le retirer ; <kbd>Suppr</kbd> efface.</p>
        <p><b>Zoom</b> : plus tu zoomes, plus de détails apparaissent (rues, bâtiments). Les rivières et ruisseaux naturels restent, seuls les admins touchent à l'eau.</p>
      </div>
      <div class="ed-sub">Dernières modifications</div><div id="edHist" class="ed-hist"><span class="muted small">Chargement…</span></div>`;
    loadHistory();
  }
  let histCache = null, histT = 0;
  async function loadHistory() {
    const el = $e('#edHist'); if (!el) return;
    if (!histCache || Date.now() - histT > 15000) { try { const sn = await Net.F.get(Net.F.query(Net.R('osm/cs'), Net.F.limitToLast(20))); histCache = Object.values(sn.val() || {}).sort((a, b) => b.at - a.at); histT = Date.now(); } catch { histCache = []; } }
    const e2 = $e('#edHist'); if (!e2) return;
    e2.innerHTML = histCache.length ? histCache.map(c => `<div class="ed-cs"><div><b>${esc_(c.name)}</b>${c.country ? ' · ' + esc_(c.country) : ''}<span class="muted small"> · ${new Date(c.at).toLocaleString('fr-FR')}</span></div><div class="small">${esc_(c.comment || '—')}</div><div class="muted small">${c.n ? `+${c.n.c || 0} créé(s) · ~${c.n.m || 0} modifié(s) · −${c.n.d || 0} supprimé(s)` : ''}</div></div>`).join('') : '<span class="muted small">Aucune modification enregistrée pour l\'instant.</span>';
  }
  function renderPresets(pn, f) {
    const geomName = { n: 'point', w: 'ligne', a: 'surface' }[f.k];
    const list = OSM.PRESETS.filter(p => p.geom === f.k && (!p.admin || admin()) && (!search || (p.name + ' ' + p.cat + ' ' + JSON.stringify(p.tags)).toLowerCase().includes(search.toLowerCase())));
    const cats = [...new Set(list.map(p => p.cat))];
    pn.innerHTML = `<div class="ed-head"><b>Choisis le type de ${geomName}</b><button class="btn small" id="edPClose">${created.has(f.id) && !Object.keys(f.t || {}).length ? 'Plus tard' : 'Retour'}</button></div>
      <input id="edSearch" class="ed-search" placeholder="Rechercher (rue, église, forêt, gare…)" value="${esc_(search)}">
      <div class="ed-presets">${cats.map(c => `<div class="ed-cat">${esc_(c)}</div>${list.filter(p => p.cat === c).map(p => `<button class="ed-pre" data-pre="${p.id}"><span>${p.icon}</span>${esc_(p.name)}</button>`).join('')}`).join('') || '<p class="muted small">Aucun résultat.</p>'}</div>`;
    const inp = $e('#edSearch'); inp.oninput = () => { search = inp.value; const pos = inp.selectionStart; renderPresets(pn, f); const i2 = $e('#edSearch'); i2.focus(); i2.setSelectionRange(pos, pos); };
    setTimeout(() => { const i2 = $e('#edSearch'); if (i2 && document.activeElement === document.body) i2.focus(); }, 0);
    $e('#edPClose').onclick = () => { panelView = 'inspect'; ui(); };
    $$('[data-pre]', pn).forEach(b => b.onclick = () => {
      const p = OSM.PRESETS.find(x => x.id === b.dataset.pre); const cf = OSM.cur(f.id); if (!cf) return;
      const old = presetOf(cf); const nf = clone(cf);
      if (old) for (const k of Object.keys(old.tags)) delete nf.t[k];
      Object.assign(nf.t, p.tags);
      if (OSM.isWater(nf.t) && !admin()) return toast('Seuls les admins peuvent ajouter de l\'eau naturelle.', 'bad');
      commit(cf.id, cf, nf, 'Type : ' + p.name); panelView = 'inspect'; ui();
      setTimeout(() => { const n = $e('#edName'); if (n) n.focus(); }, 30);
    });
  }
  const presetOf = (f) => OSM.presetOf(f);
  function renderInspect(pn, f) {
    const pr = presetOf(f), ro = canFeature(f), t = f.t || {}, sv = OSM.server.get(f.id);
    const owner = (sv && sv.cid && country(sv.cid)) || (ownerAt(f.p[0], f.p[1]) && country(ownerAt(f.p[0], f.p[1])));
    const measure = f.k === 'w' ? `Longueur : <b>${fmtLen(OSM.lengthOf(f.p))}</b>` : f.k === 'a' ? `Surface : <b>${fmtArea(OSM.areaOf(f.p))}</b>` : `${latOfY(f.p[1], f.p[0]).toFixed(4)}°, ${lonOfX(f.p[0]).toFixed(4)}°`;
    const tags = Object.entries(t);
    pn.innerHTML = `<div class="ed-head"><div class="ed-pre-h"><span>${pr ? pr.icon : '📍'}</span><div><b>${esc_(pr ? pr.name : 'Élément')}</b><span class="muted small">${measure}</span></div></div>${ro ? '' : '<button class="btn small" id="edChType">Changer</button>'}</div>
      ${ro ? `<div class="ed-ro">🔒 ${esc_(ro)}</div>` : ''}
      <div class="field"><label>Nom</label><input id="edName" value="${esc_(t.name || '')}" ${ro ? 'disabled' : ''} placeholder="${f.k === 'w' ? 'Ex. : Rue de la République' : 'Ex. : Gare du Nord'}"></div>
      ${t.highway ? `<label class="check"><input type="checkbox" id="edBridge" ${t.bridge === 'yes' ? 'checked' : ''} ${ro ? 'disabled' : ''}> Pont</label><label class="check"><input type="checkbox" id="edOneway" ${t.oneway === 'yes' ? 'checked' : ''} ${ro ? 'disabled' : ''}> Sens unique</label>` : ''}
      ${t.building ? `<div class="field"><label>Étages</label><input id="edLevels" type="number" min="1" max="40" value="${esc_(t['building:levels'] || '')}" ${ro ? 'disabled' : ''}></div>` : ''}
      <div class="ed-sub">Étiquettes (tags OpenStreetMap)</div>
      <div class="ed-tags">${tags.map(([k, v], i) => `<div class="ed-tag"><input data-tk="${i}" value="${esc_(k)}" ${ro ? 'disabled' : ''}><input data-tv="${i}" value="${esc_(v)}" ${ro ? 'disabled' : ''}>${ro ? '' : `<button data-tdel="${i}" title="Retirer">✕</button>`}</div>`).join('')}
      ${ro ? '' : `<div class="ed-tag"><input id="edNk" placeholder="clé"><input id="edNv" placeholder="valeur"><button id="edAdd" title="Ajouter">＋</button></div>`}</div>
      <div class="ed-info muted small">${owner ? 'Territoire : <b>' + esc_(owner.name) + '</b><br>' : ''}${sv ? `Ajouté par ${esc_(sv.byName || '?')} · ${new Date(sv.at || 0).toLocaleDateString('fr-FR')}` : '<i>Nouveau — pas encore enregistré</i>'}</div>
      ${ro ? '' : `<div class="row" style="gap:8px;margin-top:12px"><button class="btn danger small" id="edDel">🗑️ Supprimer</button>${f.k === 'w' ? '<button class="btn small" id="edRev">⇄ Inverser</button>' : ''}<span style="flex:1"></span><button class="btn small" id="edZoom">🔍 Centrer</button></div>`}`;
    $e('#edZoom') && ($e('#edZoom').onclick = () => { const b = OSM.bboxOf(f.p); MapView.centerOn((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, Math.min(MapView.maxZoom, Math.max(s(), 400 / Math.max(.05, b[2] - b[0], b[3] - b[1])))); });
    if (ro) return;
    const setTag = (k, v, label) => { const cf = OSM.cur(f.id); const nf = clone(cf); if (v === '' || v == null) delete nf.t[k]; else nf.t[k] = v; commit(f.id, cf, nf, label || 'Étiquette'); };
    $e('#edChType').onclick = () => { panelView = 'presets'; search = ''; ui(); };
    $e('#edName').onchange = (e) => setTag('name', e.target.value.trim(), 'Nom');
    $e('#edBridge') && ($e('#edBridge').onchange = (e) => setTag('bridge', e.target.checked ? 'yes' : '', 'Pont'));
    $e('#edOneway') && ($e('#edOneway').onchange = (e) => setTag('oneway', e.target.checked ? 'yes' : '', 'Sens unique'));
    $e('#edLevels') && ($e('#edLevels').onchange = (e) => setTag('building:levels', e.target.value, 'Étages'));
    $$('[data-tv]', pn).forEach(inp => inp.onchange = () => setTag(tags[+inp.dataset.tv][0], inp.value.trim()));
    $$('[data-tk]', pn).forEach(inp => inp.onchange = () => { const cf = OSM.cur(f.id), nf = clone(cf), [ok, ov] = tags[+inp.dataset.tk]; delete nf.t[ok]; if (inp.value.trim()) nf.t[inp.value.trim()] = ov; commit(f.id, cf, nf, 'Étiquette'); });
    $$('[data-tdel]', pn).forEach(b => b.onclick = () => setTag(tags[+b.dataset.tdel][0], ''));
    $e('#edAdd').onclick = () => { const k = $e('#edNk').value.trim(), v = $e('#edNv').value.trim(); if (k && v) setTag(k, v); };
    $e('#edDel').onclick = removeSel;
    $e('#edRev') && ($e('#edRev').onclick = () => { const cf = OSM.cur(f.id), nf = clone(cf), q = []; for (let i = nf.p.length - 2; i >= 0; i -= 2) q.push(nf.p[i], nf.p[i + 1]); nf.p = q; commit(f.id, cf, nf, 'Inversion'); });
  }
  const fmtLen = (u) => { const m = u * 1000; return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(m < 10000 ? 2 : 1) + ' km'; };
  const fmtArea = (u2) => { const m2 = u2 * 1e6; return m2 < 1e4 ? Math.round(m2) + ' m²' : m2 < 1e6 ? (m2 / 1e4).toFixed(1) + ' ha' : (m2 / 1e6).toFixed(2) + ' km²'; };

  // ---------- enregistrement ----------
  function save() {
    const pd = pending(); if (!pd.n) return;
    for (const [id, f] of OSM.local) { if (!f) continue; const e = canFeature(f); if (e) { sel = { id }; panelView = 'inspect'; ui(); return toast('Impossible d\'enregistrer : ' + e, 'bad'); } }
    const m = modal(`<button class="close" data-close>✕</button><h2>💾 Enregistrer les modifications</h2>
      <p class="muted">${pd.c} création(s) · ${pd.m} modification(s) · ${pd.d} suppression(s)</p>
      <div class="field"><label>Décris ce que tu as fait (comme sur OpenStreetMap)</label><textarea id="edCom" rows="3" placeholder="Ex. : Nouvelles rues du quartier de la gare, ajout de l'usine Krupp"></textarea></div>
      <div class="actions"><button class="btn" data-close>Annuler</button><button class="btn gold" id="edGo">Enregistrer</button></div>`);
    setTimeout(() => $('#edCom', m).focus(), 50);
    $('#edGo', m).onclick = async () => {
      const comment = $('#edCom', m).value.trim(); if (!comment) return toast('Ajoute un petit commentaire.', 'bad');
      const upd = {}, mc = myC(), now_ = Net.now(); let roadsNew = 0, firstPt = null;
      for (const [id, f] of OSM.local) {
        const sv = OSM.server.get(id);
        if (!f) { if (sv) upd['osm/f/' + id] = null; continue; }
        if (sv && JSON.stringify(f.p) === JSON.stringify(sv.p) && JSON.stringify(f.t || {}) === JSON.stringify(sv.t || {})) continue;
        const cid = sv ? sv.cid || null : (mc ? mc.id : ownerAt(f.p[0], f.p[1]));
        upd['osm/f/' + id] = { k: f.k, p: f.p.map(r3), t: f.t || {}, cid: cid || null, by: Net.me.uid, byName: Net.me.username, at: now_ };
        if (!sv && f.t && (f.t.highway || f.t.railway) && f.k === 'w') { roadsNew++; firstPt = firstPt || { x: f.p[0], y: f.p[1] }; }
      }
      const csId = Net.newKey('osm/cs');
      upd['osm/cs/' + csId] = { by: Net.me.uid, name: Net.me.username, country: mc ? mc.name : '', comment, at: now_, game: now(), n: { c: pd.c, m: pd.m, d: pd.d } };
      const btn = $('#edGo', m); btn.disabled = true; btn.textContent = 'Envoi…';
      try {
        await Net.multi(upd);
        OSM.clearLocal(); created.clear(); undoS = []; redoS = []; histCache = null; closeModal(); toast('Modifications enregistrées ✔');
        Net.log('Carte modifiée : ' + comment);
        if (roadsNew && typeof Discord !== 'undefined') Discord.announce('road', { title: `🛣️ ${roadsNew} nouvelle${roadsNew > 1 ? 's' : ''} route${roadsNew > 1 ? 's' : ''}${mc ? ' — ' + mc.name : ''}`, text: comment, countryId: mc ? mc.id : null, at: firstPt, zoomW: 300 });
        ui();
      } catch (e) { btn.disabled = false; btn.textContent = 'Enregistrer'; fail(e); }
    };
  }

  // ---------- activer / quitter ----------
  function setMode(m) { if (!active) return; if (m !== 'browse' && !admin() && !myC()) return toast('Seuls les pays et les admins peuvent dessiner.', 'bad'); draft = null; mode = mode === m ? 'browse' : m; ui(); MapView.cursor(); }
  function open() {
    if (active) return; active = true; document.body.classList.add('editing');
    MapView.setTool('pan');
    MapView.setEditHook({ down, move, up, draw: drawUI, cursor: () => mode === 'browse' ? (hoverId ? 'pointer' : 'grab') : 'crosshair' });
    if (MapView.view.s < 2) toast('Zoome sur une ville pour dessiner ses rues et ses bâtiments.');
    ui();
  }
  function close(force) {
    if (!active) return;
    if (!force && pending().n) return confirmBox('Quitter l\'éditeur ? Tes modifications non enregistrées seront perdues.', () => { OSM.clearLocal(); created.clear(); undoS = []; redoS = []; close(true); }, true);
    active = false; draft = null; sel = null; mode = 'browse'; document.body.classList.remove('editing');
    MapView.setEditHook(null);
  }
  function bind() {
    window.addEventListener('keydown', key);
    $e('#editBtn').onclick = () => active ? close() : open();
    $$('#edBar [data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
    $e('#edUndo').onclick = undo; $e('#edRedo').onclick = redo; $e('#edSave').onclick = save; $e('#edQuit').onclick = () => close();
    $e('#mapCanvas').addEventListener('contextmenu', (e) => {
      if (!active || !sel) return; const f = OSM.cur(sel.id); if (!f || f.k === 'n') return;
      const w = MapView.toWorld(e.offsetX, e.offsetY), i = vertexAt(f, w); if (i >= 0) removeVertex(i);
    });
    window.addEventListener('beforeunload', (e) => { if (pending().n) { e.preventDefault(); e.returnValue = ''; } });
  }
  return { bind, open, close, get active() { return active; }, pending, undo, redo, setMode };
})();
