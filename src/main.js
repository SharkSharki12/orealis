// Le Monde d'Orealis — processus principal (fenêtre, carte embarquée, mises à jour GitHub)
const { app, BrowserWindow, ipcMain, Menu, shell, safeStorage, session } = require('electron');
const path = require('path');
const fs = require('fs');
let autoUpdater = null;
try { autoUpdater = require('electron-updater').autoUpdater; } catch { /* mode dev */ }

const MAP_DIR = app.isPackaged ? path.join(process.resourcesPath, 'map') : path.join(__dirname, '..', 'map');
let win;

// tuiles officielles : on s'identifie comme le demandent les règles d'OpenStreetMap / OpenTopoMap / CARTO
function tileHeaders() {
  const ua = `MondeOrealis/${app.getVersion()} (+https://github.com/SharkSharki12/orealis)`;
  session.defaultSession.webRequest.onBeforeSendHeaders({ urls: ['https://tile.openstreetmap.org/*', 'https://*.tile.opentopomap.org/*', 'https://*.basemaps.cartocdn.com/*'] }, (d, cb) => {
    d.requestHeaders['User-Agent'] = ua; d.requestHeaders['Referer'] = 'https://github.com/SharkSharki12/orealis'; cb({ requestHeaders: d.requestHeaders });
  });
}

function createWindow() {
  Menu.setApplicationMenu(null);
  tileHeaders();
  win = new BrowserWindow({
    width: 1500, height: 920, minWidth: 1100, minHeight: 700,
    backgroundColor: '#060b18', title: "Le Monde d'Orealis",
    icon: path.join(__dirname, '..', 'build', 'icon.ico'), show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false, backgroundThrottling: false }
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') win.setFullScreen(!win.isFullScreen());
    if (input.key === 'F12') win.webContents.toggleDevTools();
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

// ---- carte de base embarquée ----
ipcMain.handle('map:info', () => {
  const f = path.join(MAP_DIR, 'info.json');
  if (!fs.existsSync(f)) return null;
  return { ...JSON.parse(fs.readFileSync(f, 'utf8')), root: 'file:///' + MAP_DIR.replace(/\\/g, '/') };
});
ipcMain.handle('map:vectors', () => {
  const rd = (n) => { const f = path.join(MAP_DIR, n); return fs.existsSync(f) ? fs.readFileSync(f) : null; };
  return { rivers: rd('rivers.bin'), land: rd('land.bin') };
});
ipcMain.handle('map:initial-political', () => {
  const dir = path.join(MAP_DIR, 'pol');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(n => n.endsWith('.png')).map(n => ({ key: n.slice(0, -4), data: 'data:image/png;base64,' + fs.readFileSync(path.join(dir, n)).toString('base64') }));
});
ipcMain.handle('app:version', () => app.getVersion());

// ---- Discord : jeton du bot gardé chiffré sur CE PC (jamais envoyé dans la base) + appels HTTP sans CORS ----
const DAPI = 'https://discord.com/api/v10';
const tokFile = () => path.join(app.getPath('userData'), 'discord-bot.bin');
function readToken() {
  try { const b = fs.readFileSync(tokFile()); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf8'); } catch { return null; }
}
ipcMain.handle('discord:token:set', (_e, tok) => {
  if (!tok) { try { fs.unlinkSync(tokFile()); } catch { } return true; }
  fs.writeFileSync(tokFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(tok) : Buffer.from(tok, 'utf8'));
  return true;
});
ipcMain.handle('discord:token:has', () => !!readToken());
ipcMain.handle('discord:token:get', () => readToken());   // utilisé seulement pour la connexion temps réel du bot
async function dfetch(url, opts, tries = 0) {
  const r = await fetch(url, opts);
  if (r.status === 429 && tries < 4) { const j = await r.json().catch(() => ({})); await new Promise(res => setTimeout(res, ((j.retry_after || 1) * 1000) + 100)); return dfetch(url, opts, tries + 1); }
  const txt = await r.text(); let data = null; try { data = txt ? JSON.parse(txt) : null; } catch { data = txt; }
  return { ok: r.ok, status: r.status, data };
}
function body(payload, files) {
  if (!files || !files.length) return { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
  const fd = new FormData();
  fd.append('payload_json', JSON.stringify(payload));
  files.forEach((f, i) => fd.append('files[' + i + ']', new Blob([Buffer.from(f.b64, 'base64')], { type: f.type || 'image/png' }), f.name));
  return { body: fd, headers: {} };
}
ipcMain.handle('discord:rest', async (_e, method, route, payload, files) => {
  const tok = readToken(); if (!tok) return { ok: false, status: 0, data: 'Pas de jeton de bot sur ce PC' };
  const b = payload === undefined ? { headers: {} } : body(payload, files);
  try { return await dfetch(DAPI + route, { method, headers: { Authorization: 'Bot ' + tok, ...b.headers }, body: b.body }); }
  catch (e) { return { ok: false, status: 0, data: String(e) }; }
});
ipcMain.handle('discord:webhook', async (_e, url, payload, files) => {
  if (!/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(url || '')) return { ok: false, status: 0, data: 'URL de webhook invalide' };
  const b = body(payload, files);
  try { return await dfetch(url + (url.includes('?') ? '&' : '?') + 'wait=true', { method: 'POST', headers: b.headers, body: b.body }); }
  catch (e) { return { ok: false, status: 0, data: String(e) }; }
});

// ---- mises à jour automatiques (GitHub Releases) ----
function send(ch, data) { if (win && !win.isDestroyed()) win.webContents.send(ch, data); }
function setupUpdater() {
  if (!autoUpdater || !app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => send('update', { state: 'checking' }));
  autoUpdater.on('update-available', (i) => send('update', { state: 'available', version: i.version }));
  autoUpdater.on('update-not-available', () => send('update', { state: 'none' }));
  autoUpdater.on('download-progress', (p) => send('update', { state: 'downloading', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => send('update', { state: 'ready', version: i.version }));
  autoUpdater.on('error', (e) => send('update', { state: 'error', message: String(e && e.message || e) }));
  autoUpdater.checkForUpdates().catch(() => {});
  setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 30 * 60 * 1000);
}
ipcMain.handle('update:install', () => { if (autoUpdater) autoUpdater.quitAndInstall(false, true); });
ipcMain.handle('update:check', () => autoUpdater && app.isPackaged ? autoUpdater.checkForUpdates().then(() => true).catch(() => false) : false);

app.whenReady().then(() => { createWindow(); setupUpdater(); });
app.on('window-all-closed', () => app.quit());
