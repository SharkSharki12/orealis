const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 1600, height: 950 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const pol = JSON.parse(fs.readFileSync('tests/pol-list.json'));
  await p.addInitScript((pol) => {
    window.orealis = {
      mapInfo: async () => ({ maxZoom: 7, tileSize: 512, ext: 'webp', root: 'file:///home/claude/orealis/map' }),
      initialPolitical: async () => Promise.all(pol.map(k => new Promise(r => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); r({ key: k, data: c.toDataURL() }); }; im.src = 'file:///home/claude/orealis/map/pol/' + k + '.png'; }))),
      version: async () => '2.0.0', onUpdate() {}, installUpdate() {}, checkUpdate: async () => false
    };
  }, pol);
  await p.goto('file:///home/claude/orealis/src/renderer/test.html');
  const shot = async (n, w = 600) => { await p.waitForTimeout(w); await p.screenshot({ path: 'tests/shots/' + n + '.png' }); };
  await p.waitForTimeout(1500);
  await shot('00-setup');
  await p.fill('#stPwd', 'orealis1'); await p.click('#stGo');
  await p.waitForFunction(() => !document.querySelector('#seedBar') && typeof Net !== 'undefined' && Net.W.meta && Net.W.meta.seeded, null, { timeout: 120000 });
  await shot('01-accueil-admin');
  // pays + comptes
  await p.evaluate(async () => {
    const mk = async (name, color, army, extra) => { const c = newCountry(name, color); const id = c.id; delete c.id; Object.assign(c, { official: name, army }, extra); await Net.put('countries/' + id, c); return id; };
    window.fr = await mk('France', '#00137f', 300000, { flag: { pattern: 'tri-v', colors: ['#1f3d7a', '#f4f1e8', '#c0392b'], emblem: '', emblemColor: '#e8be62', image: '' }, capital: 'Paris', government: 'République parlementaire', utcOffset: 0 });
    window.de = await mk('Empire allemand', '#96b1a2', 350000, { flag: { pattern: 'tri-h', colors: ['#111111', '#f4f1e8', '#c0392b'], emblem: '🦅', emblemColor: '#111', image: '' }, capital: 'Berlin', government: 'Empire', utcOffset: 1 });
    await mk('Royaume-Uni', '#fe5471', 200000, { flag: { pattern: 'saltire', colors: ['#1f3d7a', '#ffffff', '#c0392b'], emblem: '', emblemColor: '#fff', image: '' } });
    await mk('Empire russe', '#224677', 800000, { flag: { pattern: 'tri-h', colors: ['#ffffff', '#1f3d7a', '#c0392b'], emblem: '', emblemColor: '#fff', image: '' }, utcOffset: 3 });
    await Net.createAccount('france', 'france1', 'player', fr);
    await Net.createAccount('allemagne', 'allemagne1', 'player', de);
    await Net.add('markers', { x: 20120, y: 5160, type: 'capital', name: 'Paris', countryId: fr });
    await Net.add('markers', { x: 21050, y: 4600, type: 'capital', name: 'Berlin', countryId: de });
    await Net.add('markers', { x: 20640, y: 5050, type: 'city', name: 'Strasbourg', countryId: de });
    await Net.add('markers', { x: 20450, y: 5200, type: 'city', name: 'Nancy', countryId: fr });
    await Net.add('timeline', { time: EPOCH_1880 + 864e5 * 40, title: 'Exposition de Paris', type: 'event', text: '' });
  });
  await p.click('[data-page=map]'); await p.waitForTimeout(1500);
  await shot('02-carte', 1500);
  await p.evaluate(() => MapView.centerOn(20500, 5000, 0.12)); await shot('03-carte-europe', 2500);
  await p.evaluate(() => MapView.centerOn(20500, 5000, 0.5)); await shot('03b-carte-zoom', 3000);
  await p.check('[data-show=timezones]'); await p.evaluate(() => MapView.fit()); await shot('04-fuseaux', 1500); await p.uncheck('[data-show=timezones]');
  // guerre
  await p.evaluate(async () => {
    await Net.add('wars', { attacker: de, defender: fr, started: Net.gameNow(), status: 'active', reason: "Revendications sur l'Alsace-Lorraine", score: { a: 0, d: 0 }, by: Net.me.uid });
  });
  await p.click('[data-page=wars]'); await shot('05-guerres');
  const bid = await p.evaluate(async () => {
    const wid = Object.keys(Net.W.wars)[0];
    const zone = [[20300, 4850], [20800, 4800], [20900, 5250], [20500, 5450], [20250, 5250]];
    return await Net.add('battles', { warId: wid, attacker: de, defender: fr, zone, bbox: [20250, 4800, 20900, 5450], status: 'lobby', created: Net.now(), createdBy: Net.me.uid, name: 'Bataille de Nancy' });
  });
  await p.evaluate(id => Battle.open(id), bid); await p.waitForTimeout(4000);
  await shot('06-bataille-lobby', 500);
  await p.click('[data-take=a]'); await p.waitForTimeout(300);
  await p.click('#bfStart'); await p.waitForTimeout(3000);
  await shot('07-bataille-debut', 200);
  // ordre : tout sélectionner et avancer
  await p.keyboard.press('a');
  const tgt = await p.evaluate(() => { const c = document.getElementById('bfCanvas'); return [c.clientWidth / 2, c.clientHeight / 2]; });
  await p.mouse.click(tgt[0], tgt[1], { button: 'right' });
  await p.waitForTimeout(12000);
  await shot('08-bataille-combat', 100);
  await p.waitForTimeout(25000);
  await shot('09-bataille-suite', 100);
  await p.evaluate(() => Battle._finish('a')); await p.waitForTimeout(2500); await shot('09b-bataille-fin', 100);
  console.log('battle status', await p.evaluate(id => Net.W.battles[id].status + ' ' + (Net.W.battles[id].resultText || ''), bid));
  await p.click('#bfLeave').catch(() => {});
  await p.click('[data-page=wars]'); await shot('10-guerres-apres');
  await p.click('[data-page=map]'); await p.evaluate(() => MapView.centerOn(20550, 5100, 0.25)); await shot('10b-carte-conquete', 2500);
  await p.click('[data-page=news]'); await shot('10c-journal');
  await p.click('[data-page=admin]'); await p.click('[data-tab=time]'); await p.click('#rpStart'); await shot('11-admin-rp', 900);
  await p.click('[data-tab=accounts]'); await shot('12-admin-comptes');
  await p.click('[data-page=home]'); await shot('13-accueil', 1200);
  // joueur
  await p.click('#logoutBtn'); await p.click('#loginBtn'); await p.fill('#lgUser', 'france'); await p.fill('#lgPwd', 'france1'); await p.click('#lgGo'); await p.waitForTimeout(800);
  await p.click('[data-page=mycountry]'); await shot('14-mon-pays');
  console.log('errors:', errs.slice(0, 15));
  await b.close();
})();
