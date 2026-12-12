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
      version: async () => '2.2.0', onUpdate() {}, installUpdate() {}, checkUpdate: async () => false
    };
  }, pol);
  await p.goto('file:///home/claude/orealis/src/renderer/test.html');
  const shot = async (n, w = 700) => { await p.waitForTimeout(w); await p.screenshot({ path: 'tests/shots2/' + n + '.png' }); };
  await p.waitForTimeout(1500);
  await p.fill('#stPwd', 'orealis1'); await p.click('#stGo');
  await p.waitForFunction(() => !document.querySelector('#seedBar') && typeof Net !== 'undefined' && Net.W.meta && Net.W.meta.seededV === 2, null, { timeout: 180000 });
  await p.evaluate(async () => {
    const mk = async (name, color, army, extra) => { const c = newCountry(name, color); const id = c.id; delete c.id; Object.assign(c, { official: name, army }, extra); await Net.put('countries/' + id, c); return id; };
    window.fr = await mk('France', '#00137f', 250000, { flag: { pattern: 'tri-v', colors: ['#1f3d7a', '#f4f1e8', '#c0392b'], emblem: '', emblemColor: '#e8be62', image: '' }, capital: 'Paris', government: 'République parlementaire', utcOffset: 0 });
    window.de = await mk('Empire allemand', '#96b1a2', 320000, { flag: { pattern: 'tri-h', colors: ['#111111', '#f4f1e8', '#c0392b'], emblem: '🦅', emblemColor: '#111', image: '' }, capital: 'Berlin', government: 'Empire', utcOffset: 1 });
    await mk('Royaume-Uni', '#fe5471', 200000, {}); await mk('Empire russe', '#224677', 800000, {}); await mk('États-Unis', '#0064c4', 100000, {});
    await mk('Empire ottoman', '#7c0f03', 300000, {}); await mk('Espagne', '#e8b50c', 120000, {}); await mk('Italie', '#7dab53', 150000, {}); await mk('Autriche-Hongrie', '#ffffff', 280000, {});
    await Net.createAccount('france', 'france1', 'player', fr);
    const P = (lon, lat) => ({ x: xOfLon(lon, lon < -25 ? 'am' : 'eur'), y: yOfLat(lat, lon < -25 ? 'am' : 'eur') });
    const add = (name, lon, lat, type, cid) => Net.add('markers', { ...P(lon, lat), type, name, countryId: cid });
    await add('Paris', 2.35, 48.85, 'capital', fr); await add('Berlin', 13.4, 52.5, 'capital', de); await add('Strasbourg', 7.75, 48.58, 'city', de); await add('Nancy', 6.18, 48.69, 'city', fr);
    await add('Metz', 6.17, 49.12, 'city', de); await add('Reims', 4.03, 49.25, 'city', fr); await add('Lyon', 4.83, 45.76, 'city', fr); await add('Munich', 11.57, 48.13, 'city', de);
    const R = (pts, type, curve) => Net.add('roads', { pts: pts.map(([a, b]) => { const q = P(a, b); return [Math.round(q.x), Math.round(q.y)]; }), type, curve, by: Net.me.uid });
    await R([[2.35, 48.85], [4.03, 49.25], [6.17, 49.12], [7.75, 48.58]], 'autoroute', true);
    await R([[2.35, 48.85], [3.5, 47.3], [4.83, 45.76]], 'route', true);
    await R([[6.18, 48.69], [6.17, 49.12]], 'rail', false);
    await R([[7.75, 48.58], [9.2, 48.8], [11.57, 48.13]], 'route', true);
    MapView.scheduleLabels();
  });
  await p.click('[data-page=home]'); await shot('01-accueil-globe', 6000);
  await p.click('[data-page=map]'); await shot('02-carte-monde', 3500);
  await p.evaluate(() => { const q = { x: xOfLon(8, 'eur'), y: yOfLat(48, 'eur') }; MapView.centerOn(q.x, q.y, 0.075); }); await shot('03-europe', 4000);
  await p.evaluate(() => { const q = { x: xOfLon(5, 'eur'), y: yOfLat(48.8, 'eur') }; MapView.centerOn(q.x, q.y, 0.42); }); await shot('04-zoom-routes', 4500);
  await p.evaluate(() => { const q = { x: xOfLon(4.6, 'eur'), y: yOfLat(46.2, 'eur') }; MapView.centerOn(q.x, q.y, 1.6); }); await shot('04b-zoom-rivieres', 4500);
  await p.click('[data-style=terrain]'); await shot('04c-zoom-rivieres-terrain', 4500);
  await p.evaluate(() => { const q = { x: xOfLon(5, 'eur'), y: yOfLat(48.8, 'eur') }; MapView.centerOn(q.x, q.y, 0.42); });
  await shot('05-terrain-zoom', 4000);
  await p.evaluate(() => { const q = { x: xOfLon(60, 'eur'), y: yOfLat(35, 'eur') }; MapView.centerOn(q.x, q.y, 0.035); }); await shot('06-terrain-asie', 4000);
  await p.click('[data-style=globe]'); await shot('07-globe', 7000);
  await p.click('[data-style=light]');
  await p.click('#toolButtons [data-tool=road]'); await p.evaluate(() => { const q = { x: xOfLon(5, 'eur'), y: yOfLat(48.8, 'eur') }; MapView.centerOn(q.x, q.y, 0.3); });
  await p.mouse.click(700, 400); await p.mouse.click(820, 470); await p.mouse.move(950, 430); await shot('08-outil-route', 1200);
  console.log('road over sea ->', await p.evaluate(() => roadCheck(null, { x: xOfLon(-3, 'eur'), y: yOfLat(46, 'eur') })), '| land ->', await p.evaluate(() => roadCheck(null, { x: xOfLon(3, 'eur'), y: yOfLat(47, 'eur') })));
  await p.keyboard.press('Escape');
  // admin : choisir la couleur sur la carte
  await p.click('[data-page=admin]'); await p.waitForTimeout(500);
  await p.click('#naPick'); await shot('09-choix-couleur', 1200);
  await p.evaluate(() => { const q = { x: xOfLon(-4, 'eur'), y: yOfLat(40, 'eur') }; MapView.centerOn(q.x, q.y, 0.04); }); await p.waitForTimeout(1500);
  await p.mouse.click(950, 520); await shot('10-admin-couleur-choisie', 1200);
  // guerre + bataille sur un front
  await p.evaluate(async () => { await Net.add('wars', { attacker: de, defender: fr, started: Net.gameNow(), status: 'active', reason: "Alsace-Lorraine", score: { a: 0, d: 0 }, by: Net.me.uid }); });
  await p.waitForFunction(() => Net.W.wars && Object.keys(Net.W.wars).length > 0, null, { timeout: 20000 });
  const wid = await p.evaluate(() => Object.keys(Net.W.wars)[0]);
  console.log('wid', wid); await p.evaluate(w => War.startZone(w), wid); await p.waitForTimeout(500);
  await p.evaluate(() => { const q = { x: xOfLon(6.8, 'eur'), y: yOfLat(48.8, 'eur') }; MapView.centerOn(q.x, q.y, 0.3); }); await p.waitForTimeout(1500);
  const c = await p.evaluate(() => { const r = document.getElementById('mapCanvas').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
  console.log('at', await p.evaluate(([x,y]) => { const e = document.elementFromPoint(x,y); return e.tagName+'#'+e.id+'.'+e.className; }, c));
  await p.mouse.click(c[0], c[1]); await shot('11-front-choisi', 800);
  await p.click('#nbGo'); await p.waitForTimeout(6000);
  await shot('12-bataille-lobby', 300);
  await p.click('[data-take=a]'); await p.waitForTimeout(400);
  await p.click('#bfStart'); await p.waitForTimeout(3000); await shot('13-bataille-debut', 200);
  await p.keyboard.press('a');
  const ord = await p.evaluate(() => { const cv = document.getElementById('bfCanvas'); const r = cv.getBoundingClientRect(); return [r.left + r.width * .38, r.top + r.height * .55]; });
  await p.mouse.click(ord[0], ord[1], { button: 'right' });
  await p.waitForTimeout(25000); await shot('14-bataille-combat', 100);
  await p.waitForTimeout(25000); await shot('15-bataille-front', 100);
  for (let k = 0; k < 6; k++) { await p.mouse.move(800, 560); await p.mouse.wheel(0, -300); await p.waitForTimeout(100); }
  await shot('15b-bataille-zoom', 600);
  await p.evaluate(() => Battle._finish(null)); await p.waitForTimeout(3000); await shot('16-bataille-fin', 100);
  await p.click('#bfBack'); await p.click('[data-page=map]');
  await p.evaluate(() => { const q = { x: xOfLon(6.8, 'eur'), y: yOfLat(48.8, 'eur') }; MapView.centerOn(q.x, q.y, 0.12); }); await shot('17-carte-apres-bataille', 3500);
  await p.click('[data-page=wars]'); await shot('18-guerres', 800);
  await p.click('[data-page=map]'); await p.evaluate(() => MapView.centerOn(20000, 8000, 0.02)); await p.evaluate(() => resyncMap()); await shot('18b-apres-resync', 6000);
  // joueur France : pas de peinture, outils retirés, routes seulement chez lui
  await p.evaluate(async () => { await Net.logout(); });
  await p.waitForTimeout(800);
  await p.evaluate(async () => { await Net.login('france', 'france1'); });
  await p.waitForTimeout(2500);
  await p.click('[data-page=map]'); await p.evaluate(() => { const q = { x: xOfLon(3, 'eur'), y: yOfLat(47, 'eur') }; MapView.centerOn(q.x, q.y, 0.12); });
  await p.click('#onlineChip'); await shot('19-joueur-carte', 3000);
  console.log('player road in Germany ->', await p.evaluate(() => roadCheck(null, { x: xOfLon(11, 'eur'), y: yOfLat(51, 'eur') })), '| in France ->', await p.evaluate(() => roadCheck(null, { x: xOfLon(2.5, 'eur'), y: yOfLat(47, 'eur') })));
  console.log('tools visible:', await p.evaluate(() => [...document.querySelectorAll('#toolButtons button')].filter(b => !b.classList.contains('hidden')).map(b => b.dataset.tool).join(',')));
  console.log('errors:', errs.slice(0, 20));
  await b.close();
})();
