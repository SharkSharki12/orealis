const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--allow-file-access-from-files', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1600, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/ERR_|404|net::/.test(m.text())) errs.push(m.text()); });
  let tileReq = 0; await p.route(/tile\.openstreetmap|opentopomap|cartocdn/, r => { tileReq++; const m = r.request().url().match(/\/(\d+)\/(\d+)\/(\d+)(@2x)?\.png/); const f = m && `/tmp/ftiles/${m[1]}/${m[2]}/${m[3]}.png`; if (process.env.FAKE && f && fs.existsSync(f)) r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) }); else r.abort(); });
  const pol = JSON.parse(fs.readFileSync('tests/pol-list.json'));
  await p.addInitScript((pol) => {
    window.orealis = {
      mapInfo: async () => ({ root: 'file:///home/claude/orealis/map' }),
      initialPolitical: async () => Promise.all(pol.map(k => new Promise(r => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); r({ key: k, data: c.toDataURL() }); }; im.onerror = () => r({ key: k, data: null }); im.src = 'file:///home/claude/orealis/map/pol/' + k + '.png'; }))),
      mapVectors: async () => { const g = async (n) => { try { return await (await fetch('file:///home/claude/orealis/map/' + n)).arrayBuffer(); } catch (e) { return null; } }; return { rivers: await g('rivers.bin'), land: await g('land.bin') }; },
      version: async () => '2.6.0', onUpdate() {}, installUpdate() {}, checkUpdate: async () => false
    };
  }, pol);
  await p.goto('file:///home/claude/orealis/src/renderer/test.html');
  const shot = async (n, w = 700) => { await p.waitForTimeout(w); await p.screenshot({ path: 'tests/shots6/' + n + '.png' }); };
  await p.waitForTimeout(1500);
  await p.fill('#stPwd', 'orealis1'); await p.click('#stGo');
  await p.waitForFunction(() => !document.querySelector('#seedBar') && typeof Net !== 'undefined' && Net.W.meta && Net.W.meta.projV === 2, null, { timeout: 240000 });
  await p.evaluate(async () => {
    const mk = async (name, color) => { const c = newCountry(name, color); const id = c.id; delete c.id; Object.assign(c, { official: name }); await Net.put('countries/' + id, c); return id; };
    window.fr = await mk('France', '#00137f'); await mk('Empire russe', '#224677'); await mk('Royaume-Uni', '#fe5471'); await mk('Empire allemand', '#96b1a2'); await mk('Brésil', '#30a043');
    await Net.add('markers', { x: xOfLon(2.35), y: yOfLat(48.85), type: 'capital', name: 'Paris', countryId: fr });
  });
  await p.click('[data-page=map]'); await shot('01-monde', 4000);
  await p.evaluate(() => MapView.centerOn(xOfLon(10), yOfLat(50), 0.25)); await shot('02-europe', 3000);
  await p.evaluate(() => MapView.centerOn(xOfLon(2.35), yOfLat(48.85), 3)); await shot('03-paris', 2500);
  // --- conversion d'un monde ancien
  const res = await p.evaluate(async () => {
    const S = 40000 / 2576, old = (lon, lat) => { // ancien fwd (eur)
      const fY = (l, t) => Math.log(Math.tan(Math.PI / 4 + t * l * Math.PI / 180 / 2)) / t * 180 / Math.PI;
      return [(7.254964187143514 * lon + 1277.9938418877011) * S, (840.7172395425698 - 9.443193011653566 * fY(lat, 1.034173680659101)) * S]; };
    const [ox, oy] = old(13.4, 52.52);
    const id = await Net.add('markers', { x: ox, y: oy, type: 'city', name: 'Berlin(ancien)' });
    await Net.put('osm/f/t1', { k: 'w', p: [ox, oy, ox + 5, oy + 3], t: { highway: 'primary' }, by: Net.me.uid });
    // relief peint dans l'ancienne projection
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'); g.fillStyle = '#3f7f3a'; g.fillRect(100, 100, 300, 300);
    const key = Math.floor(ox / 512) + '_' + Math.floor(oy / 512); await Net.writeChunk('terrain', key, c.toDataURL());
    await Net.patch('meta', { projV: null });
    window.confirm = () => true;
    const t0 = performance.now(); await migrateWorld();
    const m = await Net.getVal('markers/' + id), f = await Net.getVal('osm/f/t1'), tc = await Net.fetchChunks('terrain');
    return { m: [m.x, m.y], want: [xOfLon(13.4), yOfLat(52.52)], f: f.p.slice(0, 2), terrain: Object.keys(tc), ms: performance.now() - t0, projV: Net.W.meta.projV };
  });
  console.log(JSON.stringify(res));
  await p.evaluate(() => MapView.centerOn(xOfLon(13.4), yOfLat(52.52), 0.6)); await p.evaluate(() => { const b = document.querySelector('[data-layer=terrain]'); }); await shot('04-berlin', 2500);
  await p.evaluate(() => setMapStyle('terrain')); await shot('05-terrain', 2500);
  console.log('tiles requested', tileReq, 'errors', JSON.stringify(errs.slice(0, 8)));
  await b.close();
})();
