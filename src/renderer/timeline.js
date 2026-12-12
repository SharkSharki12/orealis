// Frise chronologique (en haut de l'écran)
const Timeline = (() => {
  let cv, g, Wd = 0, H = 46, dpr = 1;
  const DAY = 864e5, YEAR = 365.25 * DAY;
  let span = 400 * DAY, center = null, drag = null, hits = [];
  const COLORS = { war: '#e0605a', peace: '#4fc28a', battle: '#ff9f43', event: '#e8be62', rp: '#b07be0', found: '#5aa2e8' };
  const ICON = { war: '⚔', peace: '☮', battle: '✸', event: '◆', rp: '♜', found: '★' };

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
  const MOIS_C = ['JANV', 'FÉVR', 'MARS', 'AVR', 'MAI', 'JUIN', 'JUIL', 'AOÛT', 'SEPT', 'OCT', 'NOV', 'DÉC'];
  const defCenter = (nowT) => Math.max(nowT - span * 0.2, EPOCH_1880 + span * 0.38);
  function medal(x, y, r, col, glyph, hot) {
    if (hot) { const gl = g.createRadialGradient(x, y, 0, x, y, r * 2.6); gl.addColorStop(0, col + '88'); gl.addColorStop(1, col + '00'); g.fillStyle = gl; g.beginPath(); g.arc(x, y, r * 2.6, 0, 7); g.fill(); }
    g.fillStyle = '#0b1530'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    g.lineWidth = 1.6; g.strokeStyle = col; g.stroke();
    g.fillStyle = col; g.font = `700 ${r * 1.15}px Inter`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(glyph, x, y + .5);
  }
  function draw() {
    if (!g || !Wd) return;
    const nowT = Net.gameNow();
    const c = center ?? defCenter(nowT);
    const t0 = c - span / 2, t1 = c + span / 2;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, Wd, H);
    g.textBaseline = 'alphabetic';
    const y = Math.round(H * .58);
    const xNow = xOf(nowT, t0), xEp = xOf(EPOCH_1880, t0);
    // avant 1880 : la nuit des temps
    if (xEp > 0) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, 0, Math.min(Wd, xEp), H); }
    // passé du monde : lueur dorée qui grandit vers « maintenant »
    const pa = Math.max(0, xEp), pb = Math.min(Wd, xNow);
    if (pb > pa) { const gr = g.createLinearGradient(pa, 0, pb, 0); gr.addColorStop(0, 'rgba(232,190,98,0)'); gr.addColorStop(1, 'rgba(232,190,98,.16)'); g.fillStyle = gr; g.fillRect(pa, y - 9, pb - pa, 18); }
    // ligne de temps : double filet doré
    const base = g.createLinearGradient(0, 0, Wd, 0); base.addColorStop(0, 'rgba(232,190,98,0)'); base.addColorStop(.06, 'rgba(232,190,98,.55)'); base.addColorStop(.94, 'rgba(232,190,98,.55)'); base.addColorStop(1, 'rgba(232,190,98,0)');
    g.strokeStyle = base; g.lineWidth = 1; g.beginPath(); g.moveTo(0, y - 1.5); g.lineTo(Wd, y - 1.5); g.moveTo(0, y + 1.5); g.lineTo(Wd, y + 1.5); g.stroke();
    if (pb > pa) { g.strokeStyle = 'rgba(246,220,156,.9)'; g.lineWidth = 2; g.beginPath(); g.moveTo(pa, y); g.lineTo(pb, y); g.stroke(); }
    // graduations
    const d0 = new Date(t0), stepMonths = span > 30 * YEAR ? 120 : span > 8 * YEAR ? 12 : span > 2.5 * YEAR ? 3 : span > 70 * DAY ? 1 : 0;
    g.textAlign = 'center';
    if (stepMonths) {
      const m = new Date(Date.UTC(d0.getUTCFullYear(), 0, 1));
      for (let i = 0; i < 3000; i++) {
        const t = m.getTime(); if (t > t1) break;
        if (t >= t0) {
          const x = xOf(t, t0), isYear = m.getUTCMonth() === 0, yr = m.getUTCFullYear();
          if (isYear && (stepMonths < 120 || yr % 10 === 0)) {
            g.fillStyle = 'rgba(246,220,156,.95)'; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 4, y); g.lineTo(x, y + 5); g.lineTo(x - 4, y); g.fill();
            g.font = '700 12px Cinzel'; g.fillStyle = yr < 1880 ? 'rgba(246,220,156,.35)' : '#f6dc9c'; g.fillText(yr, x, y - 10);
          } else if (!isYear && stepMonths <= 3) {
            g.strokeStyle = 'rgba(246,220,156,.35)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + .5, y - 3); g.lineTo(x + .5, y + 3); g.stroke();
            if (stepMonths === 1 || m.getUTCMonth() % 3 === 0) { g.font = '600 8.5px Inter'; g.fillStyle = 'rgba(200,210,230,.45)'; g.fillText(MOIS_C[m.getUTCMonth()], x, y + 15); }
          }
        }
        m.setUTCMonth(m.getUTCMonth() + (stepMonths >= 12 ? stepMonths : stepMonths));
      }
    } else {
      const d = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate()));
      for (let i = 0; i < 400; i++) {
        const t = d.getTime(); if (t > t1) break;
        if (t >= t0) {
          const x = xOf(t, t0), first = d.getUTCDate() === 1;
          g.strokeStyle = first ? 'rgba(246,220,156,.7)' : 'rgba(246,220,156,.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(x + .5, y - (first ? 5 : 2)); g.lineTo(x + .5, y + (first ? 5 : 2)); g.stroke();
          if (first) { g.font = '700 11px Cinzel'; g.fillStyle = '#f6dc9c'; g.fillText(MOIS[d.getUTCMonth()] + ' ' + d.getUTCFullYear(), x, y - 10); }
          else if (span < 40 * DAY && d.getUTCDate() % (span < 20 * DAY ? 1 : 5) === 0) { g.font = '600 8.5px Inter'; g.fillStyle = 'rgba(200,210,230,.45)'; g.fillText(d.getUTCDate(), x, y + 15); }
        }
        d.setUTCDate(d.getUTCDate() + 1);
      }
    }
    // événements : médaillons au-dessus de la ligne
    hits = [];
    const evs = events().sort((a, b) => a.time - b.time);
    let lastX = -99, lane = 0;
    for (const e of evs) {
      if (e.time < t0 || e.time > t1) continue;
      const x = xOf(e.time, t0);
      lane = x - lastX < 18 ? (lane + 1) % 2 : 0; lastX = x;
      const ey = lane ? y + 13 : y - 13, col = COLORS[e.type] || COLORS.event;
      g.strokeStyle = col + '99'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x, ey); g.stroke();
      medal(x, ey, 7, col, ICON[e.type] || '◆', e.type === 'war' || e.type === 'battle');
      hits.push({ x, y: ey, e });
    }
    // maintenant : faisceau doré
    if (xNow >= -40 && xNow <= Wd + 40) {
      const beam = g.createLinearGradient(xNow - 14, 0, xNow + 14, 0); beam.addColorStop(0, 'rgba(246,220,156,0)'); beam.addColorStop(.5, 'rgba(246,220,156,.22)'); beam.addColorStop(1, 'rgba(246,220,156,0)');
      g.fillStyle = beam; g.fillRect(xNow - 14, 0, 28, H);
      g.strokeStyle = '#f6dc9c'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(xNow, 3); g.lineTo(xNow, H - 3); g.stroke();
      g.fillStyle = '#f6dc9c'; g.beginPath(); g.moveTo(xNow, y - 6); g.lineTo(xNow + 6, y); g.lineTo(xNow, y + 6); g.lineTo(xNow - 6, y); g.fill();
      g.font = '700 11px Cinzel'; g.textAlign = 'left'; const lbl = fmtDate(nowT); const tw = g.measureText(lbl).width;
      const lx = Math.max(6, Math.min(Wd - tw - 16, xNow + 10)), ly = H - 7;
      g.fillStyle = 'rgba(8,14,30,.92)'; g.strokeStyle = 'rgba(232,190,98,.55)'; g.lineWidth = 1;
      g.beginPath(); g.roundRect(lx - 6, ly - 11, tw + 12, 15, 7); g.fill(); g.stroke();
      g.fillStyle = '#f6dc9c'; g.fillText(lbl, lx, ly);
    }
    // bords en fondu
    for (const [a, b] of [[0, 30], [Wd, Wd - 30]]) { const f = g.createLinearGradient(a, 0, b, 0); f.addColorStop(0, '#070d1d'); f.addColorStop(1, 'rgba(7,13,29,0)'); g.fillStyle = f; g.fillRect(Math.min(a, b), 0, 30, H); }
  }
  function hitAt(x, y) { let best = null, bd = 10; for (const h of hits) { const d = Math.hypot(h.x - x, h.y - y); if (d < bd) { bd = d; best = h; } } return best; }
  async function add(e) {
    const r = await Net.add('timeline', { time: e.time ?? Net.gameNow(), title: e.title, type: e.type || 'event', text: e.text || '', by: Net.me ? Net.me.username : '' });
    if (typeof Discord !== 'undefined') Discord.announce('timeline', { title: '📜 ' + e.title, text: (e.text || '') + `\n*${fmtDate(e.time ?? Net.gameNow())}*` });
    return r;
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
      cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, c: center ?? defCenter(Net.gameNow()), moved: false }; cv.setPointerCapture(e.pointerId); });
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
