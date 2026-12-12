const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--allow-file-access-from-files'] });
  const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const pol = JSON.parse(fs.readFileSync('tests/pol-list.json')).slice(0, 50);
  await p.addInitScript((pol) => {
    window.__calls = [];
    let tok = null;
    const chans = [{ id: 'c1', name: '🏛️politiques-et-info', type: 0, position: 1, parent_id: 'k' }, { id: 'c2', name: '⚔️guerres', type: 0, position: 2 }, { id: 'c3', name: 'général', type: 0, position: 0 }, { id: 'c4', name: '🏗️constructions', type: 0, position: 3 }, { id: 'k', name: 'RP', type: 4, position: 0 }];
    window.orealis = {
      mapInfo: async () => ({ maxZoom: 7, tileSize: 512, ext: 'webp', root: 'file:///home/claude/orealis/map' }),
      initialPolitical: async () => [],
      mapVectors: async () => null,
      version: async () => '2.4.0', onUpdate() {}, installUpdate() {}, checkUpdate: async () => false,
      discord: {
        setToken: async (t) => { tok = t; return true; }, hasToken: async () => !!tok, getToken: async () => tok,
        rest: async (m, r, pl, f) => { __calls.push(['rest', m, r, pl && JSON.stringify(pl).slice(0, 200), f && f.length]);
          if (r === '/users/@me') return { ok: true, data: { id: 'b1', username: 'Orealis Bot' } };
          if (r === '/oauth2/applications/@me') return { ok: true, data: { id: 'app1' } };
          if (r === '/users/@me/guilds') return { ok: true, data: [{ id: '1400456483476607117', name: 'Oréalis' }] };
          if (r.endsWith('/channels') && m === 'GET') return { ok: true, data: chans };
          if (r.endsWith('/channels') && m === 'POST') { const c = { id: 'n' + chans.length, name: pl.name, type: 0, position: 9 }; chans.push(c); return { ok: true, data: c }; }
          if (r.endsWith('/webhooks') && m === 'GET') return { ok: true, data: [] };
          if (r.endsWith('/webhooks') && m === 'POST') return { ok: true, data: { id: 'w' + r.split('/')[2], token: 'tok' } };
          return { ok: true, data: {} }; },
        webhook: async (url, pl, f) => { __calls.push(['hook', url, pl.embeds && pl.embeds[0] && pl.embeds[0].title, pl.content, (f || []).map(x => x.name + ':' + x.b64.length).join(',')]); return { ok: true }; }
      }
    };
  }, pol);
  await p.goto('file:///home/claude/orealis/src/renderer/test.html');
  await p.waitForTimeout(1500);
  await p.fill('#stPwd', 'orealis1'); await p.click('#stGo');
  await p.waitForFunction(() => typeof Net !== 'undefined' && Net.W.meta && Net.W.meta.seededV === 2, null, { timeout: 120000 });
  await p.evaluate(async () => {
    const mk = async (name, color) => { const c = newCountry(name, color); const id = c.id; delete c.id; c.official = name; await Net.put('countries/' + id, c); return id; };
    window.fr = await mk('France', '#00137f'); window.de = await mk('Empire allemand', '#96b1a2');
  });
  await p.click('[data-page=admin]'); await p.waitForTimeout(300);
  await p.click('[data-tab=discord]'); await p.waitForTimeout(800);
  await p.screenshot({ path: 'tests/shots4/01-discord-vide.png', fullPage: false });
  await p.fill('#dcTok', 'FAKE.TOKEN'); await p.click('#dcTokGo'); await p.waitForTimeout(1200);
  await p.click('#dcAnalyze'); await p.waitForTimeout(1200);
  await p.screenshot({ path: 'tests/shots4/02-analyse.png' });
  await p.click('[data-mk=journal]'); await p.waitForTimeout(800);
  await p.click('#dcLink'); await p.waitForTimeout(2500);
  await p.evaluate(() => document.querySelector('#adminBody').scrollIntoView());
  await p.screenshot({ path: 'tests/shots4/03-relie.png' });
  // actions → annonces
  await p.evaluate(async () => {
    await Net.add('wars', { attacker: fr, defender: de, started: now(), status: 'active', reason: 'test', score: { a: 0, d: 0 } });
    await postNews('France déclare la guerre à Empire allemand !', 'Les armées se mettent en marche.', 'war', null, { countryId: fr, others: [de] });
    await Timeline.add({ title: 'Traité test', type: 'peace' });
    MapView.on && 0;
  });
  await p.waitForTimeout(6000);
  console.log(JSON.stringify(await p.evaluate(() => __calls.filter(c => c[0] === 'hook' || c[2].includes('commands'))), null, 1));
  console.log('cfg', JSON.stringify(await p.evaluate(() => Net.W.discord)).slice(0, 600));
  console.log('errors:', errs.slice(0, 10));
  await b.close();
})();
