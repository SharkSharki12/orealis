// Le Monde d'Orealis — processus principal (fenêtre, carte embarquée, mises à jour GitHub)
const { app, BrowserWindow, ipcMain, Menu, shell } = require('electron');
const path = require('path');
const fs = require('fs');
let autoUpdater = null;
try { autoUpdater = require('electron-updater').autoUpdater; } catch { /* mode dev */ }

const MAP_DIR = app.isPackaged ? path.join(process.resourcesPath, 'map') : path.join(__dirname, '..', 'map');
let win;

function createWindow() {
  Menu.setApplicationMenu(null);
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
