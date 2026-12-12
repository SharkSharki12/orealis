// Globe 3D (WebGL) : texture équirectangulaire, éclairage, atmosphère, rotation à la souris
class Globe3D {
  constructor(canvas, opts = {}) {
    this.cv = canvas; this.opts = Object.assign({ autoRotate: 0, interactive: true, radius: 0.42, light: [-0.5, 0.45, 0.75], bg: null }, opts);
    this.lon = opts.lon ?? 10; this.lat = opts.lat ?? 25; this.zoom = 1; this.vlon = 0; this.vlat = 0;
    const gl = this.gl = canvas.getContext('webgl', { antialias: true, premultipliedAlpha: true, alpha: true, preserveDrawingBuffer: !!opts.preserve });
    if (!gl) { this.failed = true; return; }
    const vs = 'attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }';
    const fs = `precision highp float;
      uniform vec2 res; uniform float rad; uniform mat3 rot; uniform sampler2D tex; uniform vec3 L; uniform float hasTex;
      void main(){
        vec2 p = (gl_FragCoord.xy - res*0.5) / rad;
        float r2 = dot(p, p);
        if (r2 > 1.0) {
          float d = sqrt(r2) - 1.0;
          float g = exp(-d * 9.0) * 0.85;
          gl_FragColor = vec4(vec3(0.45, 0.68, 1.0) * g, g);
          return;
        }
        vec3 n = vec3(p.x, p.y, sqrt(1.0 - r2));
        vec3 w = rot * n;
        float lat = asin(clamp(w.y, -1.0, 1.0));
        float lon = atan(w.x, w.z);
        vec2 uv = vec2(lon / 6.2831853 + 0.5, 0.5 - lat / 3.1415927);
        vec3 c = hasTex > 0.5 ? texture2D(tex, uv).rgb : vec3(0.2, 0.4, 0.8);
        float diff = max(dot(n, normalize(L)), 0.0);
        float light = 0.32 + 0.85 * diff;
        vec3 col = c * light;
        float water = smoothstep(0.05, 0.2, c.b - max(c.r, c.g) * 0.85);
        vec3 h = normalize(normalize(L) + vec3(0.0, 0.0, 1.0));
        col += water * pow(max(dot(n, h), 0.0), 40.0) * 0.35;
        float rim = pow(1.0 - n.z, 2.6);
        col = mix(col, vec3(0.55, 0.75, 1.0), rim * 0.55);
        float edge = smoothstep(1.0, 0.985, sqrt(r2));
        gl_FragColor = vec4(col * edge, edge);
      }`;
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; };
    const pr = this.pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr); gl.useProgram(pr);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.u = {}; for (const k of ['res', 'rad', 'rot', 'tex', 'L', 'hasTex']) this.u[k] = gl.getUniformLocation(pr, k);
    this.tex = gl.createTexture(); this.hasTex = 0;
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (this.opts.interactive) this.bind();
    this.running = false;
  }
  setTexture(src) {
    const gl = this.gl; if (!gl) return;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, src);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.hasTex = 1; this.draw();
  }
  rotMatrix() {
    const lo = this.lon * Math.PI / 180, la = this.lat * Math.PI / 180;
    const cy = Math.cos(lo), sy = Math.sin(lo), cx = Math.cos(-la), sx = Math.sin(-la);
    // R = Ry(lon) · Rx(-lat), en colonnes pour WebGL
    const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], Rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]];
    const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) M[i][j] += Ry[i][k] * Rx[k][j];
    this.M = M;
    return new Float32Array([M[0][0], M[1][0], M[2][0], M[0][1], M[1][1], M[2][1], M[0][2], M[1][2], M[2][2]]);
  }
  radiusPx() { return Math.min(this.cv.width, this.cv.height) * this.opts.radius * this.zoom; }
  draw() {
    const gl = this.gl; if (!gl) return;
    const dpr = window.devicePixelRatio || 1, w = Math.round(this.cv.clientWidth * dpr), h = Math.round(this.cv.clientHeight * dpr);
    if (!w || !h) return;
    if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.pr);
    gl.uniform2f(this.u.res, w, h); gl.uniform1f(this.u.rad, this.radiusPx());
    gl.uniformMatrix3fv(this.u.rot, false, this.rotMatrix());
    gl.uniform3fv(this.u.L, this.opts.light); gl.uniform1f(this.u.hasTex, this.hasTex);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.uniform1i(this.u.tex, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  // point écran → lon/lat (ou null hors du globe)
  pick(cx, cy) {
    const dpr = window.devicePixelRatio || 1, r = this.radiusPx();
    const x = (cx * dpr - this.cv.width / 2) / r, y = -(cy * dpr - this.cv.height / 2) / r, r2 = x * x + y * y;
    if (r2 > 1) return null;
    const n = [x, y, Math.sqrt(1 - r2)], M = this.M;
    const w = [M[0][0] * n[0] + M[0][1] * n[1] + M[0][2] * n[2], M[1][0] * n[0] + M[1][1] * n[1] + M[1][2] * n[2], M[2][0] * n[0] + M[2][1] * n[1] + M[2][2] * n[2]];
    return { lat: Math.asin(Math.max(-1, Math.min(1, w[1]))) * 180 / Math.PI, lon: Math.atan2(w[0], w[2]) * 180 / Math.PI };
  }
  bind() {
    const c = this.cv; let drag = null;
    c.addEventListener('pointerdown', e => { c.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, lon: this.lon, lat: this.lat, moved: false, t: performance.now() }; this.vlon = this.vlat = 0; });
    c.addEventListener('pointermove', e => {
      if (!drag) return;
      const k = 90 / (this.radiusPx() / (window.devicePixelRatio || 1));
      const nl = drag.lon - (e.clientX - drag.x) * k, nt = Math.max(-85, Math.min(85, drag.lat + (e.clientY - drag.y) * k));
      this.vlon = nl - this.lon; this.vlat = nt - this.lat;
      this.lon = nl; this.lat = nt; if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true; this.draw();
    });
    c.addEventListener('pointerup', e => { const d = drag; drag = null; if (d && !d.moved && this.opts.onPick) { const r = c.getBoundingClientRect(); const p = this.pick(e.clientX - r.left, e.clientY - r.top); if (p) this.opts.onPick(p); } });
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom = Math.max(.6, Math.min(4, this.zoom * Math.pow(1.0015, -e.deltaY))); this.draw(); }, { passive: false });
    this.dragging = () => !!drag;
  }
  start() { if (this.running || this.failed) return; this.running = true; const tick = () => { if (!this.running) return; if (!(this.dragging && this.dragging())) { this.lon += this.opts.autoRotate + this.vlon; this.lat = Math.max(-85, Math.min(85, this.lat + this.vlat)); this.vlon *= .94; this.vlat *= .94; } this.draw(); requestAnimationFrame(tick); }; tick(); }
  stop() { this.running = false; }
}

// Texture du globe : fond (carte claire ou terrain) + calque politique reprojeté
const GlobeTex = (() => {
  const imgs = {};
  function base(style) {
    if (imgs[style]) return imgs[style];
    imgs[style] = new Promise(res => {
      if (!window.orealis) return res(null);
      window.orealis.mapInfo().then(info => { if (!info) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = `${info.root}/globe_${style}.jpg`; });
    });
    return imgs[style];
  }
  // reprojette la vue d'ensemble du calque politique (carte de type Mercator) vers l'équirectangulaire
  async function build(style, alpha = .72, W = 2048, H = 1024) {
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    const im = await base(style);
    if (im) g.drawImage(im, 0, 0, W, H); else { g.fillStyle = '#aad4f4'; g.fillRect(0, 0, W, H); }
    const ov = MapView.overview('political'), ow = ov.width, oh = ov.height;
    const od = ov.getContext('2d').getImageData(0, 0, ow, oh).data;
    const out = g.getImageData(0, 0, W, H), d = out.data;
    const k = ow / WORLD_W;
    for (let y = 0; y < H; y++) {
      const lat = 90 - (y + .5) / H * 180;
      const yA = yOfLat(lat, 'am') * k, yE = yOfLat(lat, 'eur') * k;
      for (let x = 0; x < W; x++) {
        const lon = (x + .5) / W * 360 - 180, am = lon < -25;
        const mx = Math.floor(xOfLon(lon, am ? 'am' : 'eur') * k), my = Math.floor(am ? yA : yE);
        if (mx < 0 || my < 0 || mx >= ow || my >= oh) continue;
        if (!am && mx < PROJ.splitX * k) continue;
        const j = (my * ow + mx) * 4, a = od[j + 3] / 255 * alpha; if (a < .02) continue;
        const i = (y * W + x) * 4;
        d[i] = d[i] * (1 - a) + od[j] * a; d[i + 1] = d[i + 1] * (1 - a) + od[j + 1] * a; d[i + 2] = d[i + 2] * (1 - a) + od[j + 2] * a;
      }
    }
    g.putImageData(out, 0, 0);
    return c;
  }
  return { build };
})();
