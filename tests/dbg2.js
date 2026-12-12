const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 1600, height: 950 } });
  p.on('pageerror', e => console.log('ERR', e.message));
  const pol = JSON.parse(fs.readFileSync('tests/pol-list.json'));
  await p.addInitScript((pol) => { window.orealis = { mapInfo: async () => ({ maxZoom: 7, tileSize: 512, root: 'file:///home/claude/orealis/map/base' }), initialPolitical: async () => Promise.all(pol.map(k => new Promise(r => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; c.getContext('2d').drawImage(im, 0, 0); r({ key: k, data: c.toDataURL() }); }; im.onerror = () => r({ key: k, data: null }); im.src = 'file:///home/claude/orealis/map/pol/' + k + '.png'; }))), version: async () => '2', onUpdate() {}, installUpdate() {}, checkUpdate: async () => false }; }, pol);
  await p.goto('file:///home/claude/orealis/src/renderer/test.html'); await p.waitForTimeout(1500);
  await p.fill('#stPwd', 'orealis1'); await p.click('#stGo');
  for (let i = 0; i < 6; i++) { await p.waitForTimeout(4000); console.log(await p.evaluate(() => { const m = MapView.chunksOf('political'); const xs = [...m.keys()].map(k => +k.split('_')[0]); return JSON.stringify({ n: m.size, maxx: Math.max(0, ...xs), live: MapView.liveCount(), db: Object.keys((window.__mock.root.chunks || {}).political || {}).length }); })); }
  await b.close();
})();
