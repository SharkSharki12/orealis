// Frise chronologique (en haut de l'écran)
const Timeline = (() => {
  let cv, g, Wd = 0, H = 46, dpr = 1;
  const DAY = 864e5, YEAR = 365.25 * DAY;
  let span = 400 * DAY, center = null, drag = null, hits = [];
  const COLORS = { war: '#e0605a', peace: '#4fc28a', battle: '#ff9f43', event: '#e8be62', rp: '#b07be0', found: '#5aa2e8' };
  const ICON = { war: '⚔', peace: '🕊', battle: '✸', event: '◆', rp: '🎭', found: '★' };

  function events() {
    const out = [];
    for (const [id, e] of Object.entries(Net.W.timeline || {})) out.push({ id, ...e });
    for (const [id, w] of Object.entries(Net.W.wars || {})) {
      const a = (Net.W.countries[w.attacker] || {}).name || '?', d = (Net.W.countries[w.defender] || {}).name || '?';
      out.push({ id: 'w' + id, time: w.started, type: 'war', title: `Guerre : ${a} contre ${d}`, text: w.reason || '', warId: id });
      if (w.status === 'ended' && w.ended) out.push({ id: 'p' + id, time: w.ended, type: 'peace', title: `Paix : ${a} – ${d}`, text: w.result || '', warId: id });
    }
    for (const [id, b] of Object.entries(Net.W.battles || {})) if (b.status === 'ended' && b.endedGame) out.push({ id: 'b' + id, time: b.endedGame, type: 'battle', title: b.name || 'Bataille', text: b.resultText || '', warId: b.warId });
    return out.filter(e => e.time);
  }
  function resize() {
    dpr = window.devicePixelRatio || 1; const r = cv.getBoundingClientRect();
    Wd = r.width; H = r.height; cv.width = Wd * dpr; cv.height = H * dpr; draw();
  }
  const xOf = (t, t0) => (t - t0) / span * Wd;
  function draw() {
    if (!g || !Wd) return;
    const nowT = Net.gameNow();
    const c = center ?? nowT - span * 0.25;
    const t0 = c - span / 2, t1 = c + span / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, Wd, H);
    const y = 28;
    g.strokeStyle = 'rgba(232,190,98,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y + .5); g.lineTo(Wd, y + .5); g.stroke();
    // graduations
    const d0 = new Date(t0), stepMonths = span > 30 * YEAR ? 120 : span > 8 * YEAR ? 12 : span > 2.5 * YEAR ? 3 : span > 200 * DAY ? 1 : 0;
    g.font = '600 10px Inter'; g.textAlign = 'left';
    if (stepMonths) {
      const m = new Date(Date.UTC(d0.getUTCFullYear(), 0, 1));
      for (let i = 0; i < 2000; i++) {
        const t = m.getTime(); if (t > t1) break;
        if (t >= t0) {
          const x = xOf(t, t0), isYear = m.getUTCMonth() === 0;
          g.strokeStyle = isYear ? 'rgba(232,190,98,.6)' : 'rgba(255,255,255,.15)';
          g.beginPath(); g.moveTo(x + .5, isYear ? y - 9 : y - 4); g.lineTo(x + .5, y + 4); g.stroke();
          if (isYear && (stepMonths < 120 || m.getUTCFullYear() % 10 === 0)) { g.fillStyle = 'rgba(246,220,156,.85)'; g.fillText(m.getUTCFullYear(), x + 3, y + 14); }
          else if (!isYear && stepMonths === 1) { g.fillStyle = 'rgba(255,255,255,.4)'; g.fillText(MOIS[m.getUTCMonth()].slice(0, 3), x + 3, y + 14); }
        }
        m.setUTCMonth(m.getUTCMonth() + (stepMonths >= 12 ? stepMonths : stepMonths));
      }
    } else {
      const d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate()));
      for (let i = 0; i < 400; i++) {
        const t = d.getTime(); if (t > t1) break;
        if (t >= t0) { const x = xOf(t, t0); g.strokeStyle = d.getUTCDate() === 1 ? 'rgba(232,190,98,.6)' : 'rgba(255,255,255,.15)'; g.beginPath(); g.moveTo(x + .5, y - 5); g.lineTo(x + .5, y + 4); g.stroke(); if (span < 60 * DAY || d.getUTCDate() === 1) { g.fillStyle = 'rgba(255,255,255,.5)'; g.fillText(d.getUTCDate() + ' ' + MOIS[d.getUTCMonth()].slice(0, 3), x + 3, y + 14); } }
        d.setUTCDate(d.getUTCDate() + 1);
      }
    }
    // 1880
    if (EPOCH_1880 > t0 && EPOCH_1880 < t1) { const x = xOf(EPOCH_1880, t0); g.fillStyle = 'rgba(232,190,98,.12)'; g.fillRect(0, 0, x, H); }
    // événements
    hits = [];
    const evs = events().sort((a, b) => a.time - b.time);
    let lastX = -99, lane = 0;
    for (const e of evs) {
      if (e.time < t0 || e.time > t1) continue;
      const x = xOf(e.time, t0);
      lane = x - lastX < 14 ? (lane + 1) % 2 : 0; lastX = x;
      const ey = y - 12 - lane * 0;
      const col = COLORS[e.type] || COLORS.event;
      g.fillStyle = col; g.strokeStyle = '#0a1328'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(x, ey - 6 - lane * 3); g.lineTo(x + 6, ey - lane * 3); g.lineTo(x, ey + 6 - lane * 3); g.lineTo(x - 6, ey - lane * 3); g.closePath(); g.stroke(); g.fill();
      hits.push({ x, y: ey - lane * 3, e });
    }
    // maintenant
    if (nowT >= t0 && nowT <= t1) {
      const x = xOf(nowT, t0);
      g.strokeStyle = '#f6dc9c'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 2); g.lineTo(x, H - 2); g.stroke();
      g.fillStyle = '#f6dc9c'; g.beginPath(); g.moveTo(x - 5, 2); g.lineTo(x + 5, 2); g.lineTo(x, 8); g.fill();
      g.font = '700 10.5px Inter'; const lbl = fmtDate(nowT); const tw = g.measureText(lbl).width;
      const lx = Math.min(Wd - tw - 8, x + 7);
      g.fillStyle = 'rgba(10,19,40,.9)'; g.fillRect(lx - 3, y + 4, tw + 6, 13); g.fillStyle = '#f6dc9c'; g.fillText(lbl, lx, y + 14);
    }
  }
  function hitAt(x, y) { let best = null, bd = 10; for (const h of hits) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h; } } return best; }
  async function add(e) {
    return Net.add('timeline', { time: e.time ?? Net.gameNow(), title: e.title, type: e.type || 'event', text: e.text || '', by: Net.me ? Net.me.username : '' });
  }
  function openAdd() {
    const t = new Date(Net.gameNow());
    const m = modal(`<button class="close" data-close>✕</button><h2>Nouvel événement</h2><div class="sub">Ajouté à la frise chronologique du monde.</div>
      <div class="field"><label>Titre</label><input id="teT"></div>
      <div class="grid2"><div class="field"><label>Date</label><input type="date" id="teD" value="${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}"></div>
      <div class="field"><label>Type</label><select id="teK"><option value="event">Événement</option><option value="found">Fondation</option><option value="war">Guerre</option><option value="peace">Paix / traité</option><option value="battle">Bataille</option></select></div></div>
      <div class="field"><label>Description</label><textarea id="teX" rows="4"></textarea></div>
      <div class="actions"><button class="btn" data-close>Annuler</button><button class="btn gold" id="teGo">Ajouter</button></div>`);
    $('#teGo', m).onclick = async () => {
      const title = $('#teT', m).value.trim(); if (!title) return;
      const [y, mo, d] = $('#teD', m).value.split('-').map(Number); const dt = new Date(0); dt.setUTCFullYear(y, mo - 1, d); dt.setUTCHours(12);
      try { await add({ title, time: dt.getTime(), type: $('#teK', m).value, text: $('#teX', m).value }); closeModal(); toast('Événement ajouté à la frise'); } catch (e) { fail(e); }
    };
  }
  return {
    init() {
      cv = document.getElementById('tlCanvas'); g = cv.getContext('2d');
      window.addEventListener('resize', resize); setTimeout(resize, 50);
      const tip = document.getElementById('tlTip');
      cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, c: center ?? Net.gameNow() - span * 0.25, moved: false }; cv.setPointerCapture(e.pointerId); });
      cv.addEventListener('pointermove', e => {
        const r = cv.getBoundingClientRect();
        if (drag) { const dx = e.clientX - drag.x; if (Math.abs(dx) > 3) drag.moved = true; center = drag.c - dx / Wd * span; draw(); tip.classList.add('hidden'); return; }
        const h = hitAt(e.clientX - r.left, e.clientY - r.top);
        if (h) { tip.classList.remove('hidden'); tip.innerHTML = `<b>${esc(h.e.title)}</b><span class="muted">${fmtDate(h.e.time)}</span>${h.e.text ? '<div style="margin-top:4px">' + esc(h.e.text).slice(0, 200) + '</div>' : ''}`; tip.style.left = Math.min(innerWidth - 330, e.clientX + 12) + 'px'; tip.style.top = (r.bottom + 6) + 'px'; cv.style.cursor = 'pointer'; }
        else { tip.classList.add('hidden'); cv.style.cursor = 'grab'; }
      });
      cv.addEventListener('pointerup', e => {
        const r = cv.getBoundingClientRect();
        if (drag && !drag.moved) { const h = hitAt(e.clientX - r.left, e.clientY - r.top); if (h && h.e.warId) go('wars'); }
        drag = null;
      });
      cv.addEventListener('pointerleave', () => tip.classList.add('hidden'));
      cv.addEventListener('wheel', e => { e.preventDefault(); span = Math.max(10 * DAY, Math.min(150 * YEAR, span * Math.pow(1.0015, e.deltaY))); draw(); }, { passive: false });
      cv.addEventListener('dblclick', () => { center = null; draw(); });
      document.getElementById('tlZoomIn').onclick = () => { span = Math.max(10 * DAY, span / 2); draw(); };
      document.getElementById('tlZoomOut').onclick = () => { span = Math.min(150 * YEAR, span * 2); draw(); };
      document.getElementById('tlAdd').onclick = openAdd;
    },
    draw, add
  };
})();
