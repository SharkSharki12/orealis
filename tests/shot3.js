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
      version: async () => '2.3.0', onUpdate() {}, installUpdate() {}, checkUpdate: async () => false
    };
  }, pol);
  await p.goto('file:///home/claude/orealis/src/renderer/test.html');
  const shot = async (n, w = 700) => { await p.waitForTimeout(w); await p.screenshot({ path: 'tests/shots3/' + n + '.png' }); };
  await p.waitForTimeout(1500);
  await p.fill('#stPwd', 'orealis1'); await p.click('#stGo');
  await p.waitForFunction(() => !document.querySelector('#seedBar') && typeof Net !== 'undefined' && Net.W.meta && Net.W.meta.seededV === 2, null, { timeout: 180000 });
  await p.evaluate(async () => {
    const mk = async (name, color, extra) => { const c = newCountry(name, color); const id = c.id; delete c.id; Object.assign(c, { official: name }, extra); await Net.put('countries/' + id, c); return id; };
    window.ru = await mk('Empire russe', '#224677', { utcOffset: 3, timezones: [2, 3, 5, 7, 9, 12] });
    window.fr = await mk('France', '#00137f', { utcOffset: 0, flag: { pattern: 'tri-v', colors: ['#1f3d7a', '#f4f1e8', '#c0392b'], emblem: '', emblemColor: '#e8be62', image: '' } });
    await mk('Royaume-Uni', '#fe5471', {});
    await Net.add('timeline', { time: EPOCH_1880 + 40 * 864e5, title: 'Traité de Berlin', type: 'peace' });
    await Net.add('timeline', { time: EPOCH_1880 + 90 * 864e5, title: 'Fondation de la Ligue', type: 'found' });
    await Net.add('wars', { attacker: fr, defender: ru, started: EPOCH_1880 + 120 * 864e5, status: 'active', reason: 'Test', score: { a: 0, d: 0 } });
    await Net.setClock(EPOCH_1880 + 160 * 864e5, 1);
    await Net.createAccount('russie', 'russie1', 'player', ru);
  });
  await p.click('[data-page=home]'); await shot('01-accueil', 3000);
  await p.click('[data-page=map]'); await p.evaluate(() => MapView.fit && MapView.fit()); await shot('02-monde', 3500);
  await p.evaluate(() => { const q = { x: xOfLon(95, 'eur'), y: yOfLat(60, 'eur') }; MapView.centerOn(q.x, q.y, 0.06); }); await shot('03-russie', 3500);
  await p.click('[data-page=nations]'); await shot('04-nations', 1200);
  await p.click('[data-page=wars]'); await shot('05-guerres', 1000);
  await p.click('[data-page=admin]'); await shot('06-admin', 1000);
  await p.evaluate(async () => { await Net.logout(); }); await p.waitForTimeout(800);
  await p.evaluate(async () => { await Net.login('russie', 'russie1'); }); await p.waitForTimeout(2500);
  await p.click('[data-page=mycountry]'); await shot('07-mon-pays', 1500);
  console.log('errors:', errs.slice(0, 20));
  await b.close();
})();
