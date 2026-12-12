const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--allow-file-access-from-files', '--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1600, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const pol = JSON.parse(fs.readFileSync('tests/pol-list.json'));
  await p.addInitScript((pol) => {
    window.orealis = {
      mapInfo: async () => ({ maxZoom: 7, tileSize: 512, ext: 'webp', root: 'file:///home/claude/orealis/map' }),
      initialPolitical: async () => Promise.all(pol.map(k => new Promise(r => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); r({ key: k, data: c.toDataURL() }); }; im.onerror = () => r({ key: k, data: null }); im.src = 'file:///home/claude/orealis/map/pol/' + k + '.png'; }))),
      mapVectors: async () => { const g = async (n) => { try { return await (await fetch('file:///home/claude/orealis/map/' + n)).arrayBuffer(); } catch (e) { return null; } }; return { rivers: await g('rivers.bin'), land: await g('land.bin') }; },
      version: async () => '2.5.0', onUpdate() {}, installUpdate() {}, checkUpdate: async () => false
    };
  }, pol);
  await p.goto('file:///home/claude/orealis/src/renderer/test.html');
  const shot = async (n, w = 700) => { await p.waitForTimeout(w); await p.screenshot({ path: 'tests/shots5/' + n + '.png' }); };
  await p.waitForTimeout(1500);
  await p.fill('#stPwd', 'orealis1'); await p.click('#stGo');
  await p.waitForFunction(() => !document.querySelector('#seedBar') && typeof Net !== 'undefined' && Net.W.meta && Net.W.meta.seededV === 2, null, { timeout: 180000 });
  await p.evaluate(async () => {
    const mk = async (name, color, extra) => { const c = newCountry(name, color); const id = c.id; delete c.id; Object.assign(c, { official: name }, extra); await Net.put('countries/' + id, c); return id; };
    window.fr = await mk('France', '#00137f', {}); window.de = await mk('Empire allemand', '#96b1a2', {});
    await Net.createAccount('france', 'france1', 'player', fr);
    // vieille route à convertir
    await Net.add('roads', { pts: [[19900, 4950], [20100, 4900], [20300, 4980]], type: 'route', curve: true, by: Net.me.uid });
    const P = (lon, lat) => ({ x: xOfLon(lon, 'eur'), y: yOfLat(lat, 'eur') });
    const q = P(2.35, 48.85); await Net.add('markers', { ...q, type: 'capital', name: 'Paris', countryId: fr });
  });
  await p.click('[data-page=map]'); await shot('01-monde-osm', 3500); console.log('chunks@3.5s', await p.evaluate(() => MapView.chunkCount())); await p.waitForTimeout(4000); console.log('chunks@7.5s', await p.evaluate(() => MapView.chunkCount()));
  // perf : glisser la carte
  const perf = async (label) => {
    await p.evaluate(() => { window.__ft = []; let last = performance.now(); const f = (t) => { window.__ft.push(t - last); last = t; if (window.__ft.length < 400) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await p.mouse.move(800, 500); await p.mouse.down({ button: 'right' });
    for (let i = 0; i < 40; i++) { await p.mouse.move(800 + i * 8, 500 + Math.sin(i / 5) * 40); await p.waitForTimeout(16); }
    await p.mouse.up({ button: 'right' });
    for (let i = 0; i < 10; i++) { await p.mouse.wheel(0, -120); await p.waitForTimeout(30); }
    const ft = await p.evaluate(() => window.__ft.slice(1, 120)); ft.sort((a, b) => a - b);
    console.log(label, 'frame ms median', ft[ft.length >> 1].toFixed(1), 'p90', ft[Math.floor(ft.length * .9)].toFixed(1));
  };
  await perf('monde');
  await p.evaluate(() => { const q = { x: xOfLon(6.5, 'eur'), y: yOfLat(48.5, 'eur') }; MapView.centerOn(q.x, q.y, 0.3); }); await p.waitForTimeout(2500); await perf('région');
  await p.evaluate(() => { const q = { x: xOfLon(2.35, 'eur'), y: yOfLat(48.85, 'eur') }; MapView.centerOn(q.x, q.y, 1.2); }); await shot('02-paris-region', 2500);
  // éditeur : rue + bâtiment près de Paris (zoom 60 px/km)
  await p.evaluate(() => { const q = { x: xOfLon(2.35, 'eur'), y: yOfLat(48.85, 'eur') }; MapView.centerOn(q.x, q.y, 60); }); await p.waitForTimeout(2000);
  await p.click('#editBtn'); await p.waitForTimeout(500);
  await p.keyboard.press('2');
  for (const [x, y] of [[500, 300], [800, 420], [1100, 430], [1400, 380]]) { await p.mouse.click(x, y); await p.waitForTimeout(80); }
  await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  await shot('03-presets', 300);
  await p.fill('#edSearch', 'principale'); await p.waitForTimeout(200);
  await p.click('[data-pre=primary]'); await p.waitForTimeout(300);
  await p.fill('#edName', 'Avenue de la République'); await p.press('#edName', 'Tab'); await p.evaluate(() => document.activeElement.blur()); await p.waitForTimeout(200);
  await p.keyboard.press('Escape');
  await p.keyboard.press('2');
  for (const [x, y] of [[760, 240], [780, 800]]) { await p.mouse.click(x, y); await p.waitForTimeout(80); }
  await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  await p.click('[data-pre=residential]'); await p.fill('#edName', 'Rue Lafayette'); await p.press('#edName', 'Tab'); await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press('Escape');
  await p.keyboard.press('3');
  for (const [x, y] of [[880, 470], [1000, 470], [1000, 560], [880, 560]]) { await p.mouse.click(x, y); await p.waitForTimeout(80); }
  await p.keyboard.press('Enter'); await p.waitForTimeout(300);
  await p.fill('#edSearch', 'gare'); await p.click('[data-pre=station]'); await p.fill('#edName', 'Gare de l\'Est'); await p.press('#edName', 'Tab'); await p.evaluate(() => document.activeElement.blur());
  await p.keyboard.press('Escape');
  await p.keyboard.press('3');
  for (const [x, y] of [[420, 500], [700, 480], [700, 800], [420, 820]]) { await p.mouse.click(x, y); await p.waitForTimeout(80); }
  await p.keyboard.press('Enter'); await p.click('[data-pre=residential_a]'); await p.keyboard.press('Escape');
  await p.keyboard.press('3');
  for (const [x, y] of [[1150, 500], [1500, 520], [1450, 820], [1120, 780]]) { await p.mouse.click(x, y); await p.waitForTimeout(80); }
  await p.keyboard.press('Enter'); await p.click('[data-pre=park]'); await p.fill('#edName', 'Parc Monceau'); await p.press('#edName', 'Tab'); await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Escape');
  await p.keyboard.press('1'); await p.mouse.click(950, 380); await p.waitForTimeout(200); await p.fill('#edSearch', 'église'); await p.click('[data-pre=worship]'); await p.fill('#edName', 'Saint-Laurent'); await p.press('#edName', 'Tab'); await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Escape');
  await shot('04-avant-enregistrer', 1500);
  console.log('pending', JSON.stringify(await p.evaluate(() => Editor.pending())));
  await p.click('#edSave'); await p.fill('#edCom', 'Quartier de la gare de l\'Est'); await p.click('#edGo'); await p.waitForTimeout(1500);
  console.log('server features', await p.evaluate(() => OSM.server.size), 'roads left', await p.evaluate(() => Object.keys(Net.W.roads || {}).length));
  await p.click('#edQuit'); await shot('05-enregistre', 2000);
  await p.evaluate(() => { const q = { x: xOfLon(2.35, 'eur'), y: yOfLat(48.85, 'eur') }; MapView.centerOn(q.x, q.y, 400); }); await shot('06-zoom-max', 2500);
  await p.evaluate(() => { const q = { x: xOfLon(2.35, 'eur'), y: yOfLat(48.85, 'eur') }; MapView.centerOn(q.x, q.y, 12); }); await shot('07-zoom-12', 2500);
  // joueur France : ne peut pas modifier en Allemagne
  await p.evaluate(async () => { await Net.logout(); }); await p.waitForTimeout(800);
  await p.evaluate(async () => { await Net.login('france', 'france1'); }); await p.waitForTimeout(2500);
  await p.click('[data-page=map]');
  await p.evaluate(() => { const q = { x: xOfLon(11, 'eur'), y: yOfLat(51, 'eur') }; MapView.centerOn(q.x, q.y, 40); }); await p.waitForTimeout(1500);
  await p.click('#editBtn'); await p.keyboard.press('1'); await p.mouse.click(800, 500); await p.waitForTimeout(300);
  console.log('player in germany pending', JSON.stringify(await p.evaluate(() => Editor.pending())), await p.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')));
  await shot('08-joueur-refus', 300);
  console.log('errors:', errs.slice(0, 15));
  await b.close();
})();
