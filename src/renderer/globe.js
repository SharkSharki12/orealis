// Globe animé et ciel étoilé de l'accueil
const Globe = (() => {
  let canvas, ctx, img, pre, tex, TW = 1024, TH = 512, rot = 0, running = false, stars = [], starsCv, starsCtx, shooting = [];
  const R = 232, SIZE = 620, CX = 310, CY = 310;

  // bruit de valeur 3D (sans couture sur la sphère)
  const perm = new Uint8Array(512);
  (function () { const p = [...Array(256).keys()]; let s = 1880; for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; })();
  const fade = t => t * t * (3 - 2 * t);
  function hash(x, y, z) { return perm[(perm[(perm[x & 255] + y) & 255] + z) & 255] / 255; }
  function noise(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = fade(x - xi), yf = fade(y - yi), zf = fade(z - zi);
    const l = (a, b, t) => a + (b - a) * t;
    return l(l(l(hash(xi, yi, zi), hash(xi + 1, yi, zi), xf), l(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), xf), yf),
             l(l(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), xf), l(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), xf), yf), zf);
  }
  function fbm(x, y, z) { let v = 0, a = .5, f = 1; for (let o = 0; o < 6; o++) { v += a * noise(x * f, y * f, z * f); a *= .46; f *= 2.03; } return v; }

  function buildTexture() {
    tex = new Float32Array(TW * TH);
    for (let j = 0; j < TH; j++) {
      const lat = (0.5 - j / TH) * Math.PI;
      for (let i = 0; i < TW; i++) {
        const lon = i / TW * Math.PI * 2;
        const x = Math.cos(lat) * Math.cos(lon), y = Math.sin(lat), z = Math.cos(lat) * Math.sin(lon);
        let h = fbm(x * 1.6 + 5, y * 1.6 + 2, z * 1.6 + 9);
        h -= Math.abs(y) > .88 ? -0.25 * (Math.abs(y) - .88) * 8 : 0; // calottes
        tex[j * TW + i] = h;
      }
    }
  }

  function precompute() {
    pre = [];
    const L = [-0.55, -0.45, 0.70]; const ln = Math.hypot(...L); L[0] /= ln; L[1] /= ln; L[2] /= ln;
    const tilt = 0.32;
    for (let py = -R; py <= R; py++) for (let px = -R; px <= R; px++) {
      const d2 = px * px + py * py; if (d2 > R * R) continue;
      const nx = px / R, ny = -py / R, nz = Math.sqrt(1 - nx * nx - ny * ny);
      // inclinaison de l'axe
      const y2 = ny * Math.cos(tilt) - nz * Math.sin(tilt), z2 = ny * Math.sin(tilt) + nz * Math.cos(tilt);
      const lat = Math.asin(y2), lon = Math.atan2(nx, z2);
      const light = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
      const spec = Math.pow(Math.max(0, 2 * light * nz - L[2]), 30);
      const rim = Math.pow(1 - nz, 2.2);
      pre.push({ i: ((py + CY) * SIZE + (px + CX)) * 4, v: Math.min(TH - 1, Math.floor((0.5 - lat / Math.PI) * TH)), u: lon / (Math.PI * 2), light, spec, rim, latd: lat * 180 / Math.PI });
    }
  }

  function draw() {
    const d = img.data; d.fill(0);
    for (let k = 0; k < pre.length; k++) {
      const p = pre[k];
      let u = p.u + rot; u -= Math.floor(u);
      const h = tex[p.v * TW + Math.floor(u * TW)];
      const sea = 0.52;
      let r, g, b;
      if (h < sea) { const t = h / sea; r = 8 + 14 * t; g = 24 + 40 * t; b = 62 + 70 * t; if (h > sea - .02) { r += 30; g += 50; b += 60; } }
      else { const t = Math.min(1, (h - sea) / .22); r = 150 + 80 * t; g = 128 + 62 * t; b = 70 + 40 * t; if (h - sea < .012) { r = 246; g = 220; b = 156; } if (Math.abs(p.latd) > 70) { r = g = b = 225; } }
      // grille or
      const lond = u * 360;
      if (Math.abs(p.latd % 30) < .35 || Math.abs(lond % 30) < .35) { r = r * .55 + 232 * .45; g = g * .55 + 190 * .45; b = b * .55 + 98 * .45; }
      const sh = 0.16 + 0.95 * p.light;
      r = r * sh + p.spec * 140 + p.rim * 70; g = g * sh + p.spec * 140 + p.rim * 120; b = b * sh + p.spec * 150 + p.rim * 230;
      d[p.i] = r; d[p.i + 1] = g; d[p.i + 2] = b; d[p.i + 3] = 255;
    }
    ctx.clearRect(0, 0, SIZE, SIZE);
    // halo atmosphérique
    const gl = ctx.createRadialGradient(CX, CY, R * .9, CX, CY, R * 1.32);
    gl.addColorStop(0, 'rgba(110,170,255,.55)'); gl.addColorStop(.4, 'rgba(80,130,255,.18)'); gl.addColorStop(1, 'rgba(60,100,255,0)');
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(CX, CY, R * 1.32, 0, Math.PI * 2); ctx.fill();
    // anneau orbital (arrière)
    drawRing(false);
    const off = drawGlobe.off || (drawGlobe.off = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }));
    off.getContext('2d').putImageData(img, 0, 0);
    ctx.drawImage(off, 0, 0);
    drawRing(true);
  }
  function drawGlobe() {}

  function drawRing(front) {
    const t = performance.now() / 1000;
    ctx.save(); ctx.translate(CX, CY); ctx.rotate(-0.32);
    ctx.strokeStyle = 'rgba(232,190,98,.55)'; ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(0, 0, R * 1.24, R * .26, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232,190,98,.18)'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.ellipse(0, 0, R * 1.24, R * .26, 0, front ? 0 : Math.PI, front ? Math.PI : Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 4; k++) {
      const a = t * 0.35 + k * Math.PI / 2;
      const isFront = Math.sin(a) > 0;
      if (isFront !== front) continue;
      const x = Math.cos(a) * R * 1.24, y = Math.sin(a) * R * .26;
      const g = ctx.createRadialGradient(x, y, 0, x, y, 9);
      g.addColorStop(0, 'rgba(255,240,200,1)'); g.addColorStop(1, 'rgba(232,190,98,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill();
    }
    ctx.restore();
  }

  function initStars() {
    starsCv = document.getElementById('stars'); starsCtx = starsCv.getContext('2d');
    const resize = () => { starsCv.width = starsCv.clientWidth; starsCv.height = starsCv.clientHeight; stars = []; const n = Math.floor(starsCv.width * starsCv.height / 3500); for (let i = 0; i < n; i++) stars.push({ x: Math.random() * starsCv.width, y: Math.random() * starsCv.height, r: Math.random() * 1.3 + .2, p: Math.random() * 6.28, s: Math.random() * 1.5 + .3, gold: Math.random() < .15 }); };
    resize(); window.addEventListener('resize', resize);
  }
  function drawStars() {
    const t = performance.now() / 1000, c = starsCtx;
    c.clearRect(0, 0, starsCv.width, starsCv.height);
    for (const s of stars) { const a = .35 + .65 * (0.5 + 0.5 * Math.sin(t * s.s + s.p)); c.fillStyle = s.gold ? `rgba(246,220,156,${a})` : `rgba(210,225,255,${a})`; c.beginPath(); c.arc(s.x, s.y, s.r, 0, 7); c.fill(); }
    if (Math.random() < 0.006) shooting.push({ x: Math.random() * starsCv.width * .7, y: Math.random() * starsCv.height * .4, l: 0 });
    shooting = shooting.filter(s => s.l < 1);
    for (const s of shooting) { s.l += 0.02; const x = s.x + s.l * 380, y = s.y + s.l * 160; const g = c.createLinearGradient(x - 90, y - 38, x, y); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, `rgba(255,240,210,${1 - s.l})`); c.strokeStyle = g; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x - 90, y - 38); c.lineTo(x, y); c.stroke(); }
  }

  function loop() {
    if (!running) return;
    rot += 0.0009; draw(); drawStars();
    requestAnimationFrame(loop);
  }

  return {
    init() {
      canvas = document.getElementById('globe'); ctx = canvas.getContext('2d');
      img = ctx.createImageData(SIZE, SIZE);
      buildTexture(); precompute(); initStars();
    },
    start() { if (!running) { running = true; loop(); } },
    stop() { running = false; },
    setRot(r) { rot = r; draw(); drawStars(); }
  };
})();
