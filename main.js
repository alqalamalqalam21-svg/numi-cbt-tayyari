// Test Yourself — Electron main process.
// Window + on-disk data store (userData/numicbt-data.json) + export/import
// dialogs + downloaded question-bank storage. All app logic lives in src/.
const { app, BrowserWindow, Menu, ipcMain, dialog, shell, Tray, Notification, safeStorage, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { createDataStore } = require('./lib/datastore');

app.setAsDefaultProtocolClient('testyourself');
function handleDeepLink(url) {
  if (!url || String(url).indexOf('testyourself://auth-callback') !== 0) return;
  if (!mainWindow) createWindow();
  showMainWindow();
  setTimeout(() => { if (mainWindow) mainWindow.webContents.send('cbt:auth-callback', String(url)); }, 800);
}
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (event, argv) => {
    showMainWindow();
    const link = (argv || []).find((a) => String(a).indexOf('testyourself://') === 0);
    if (link) handleDeepLink(link);
  });
  app.on('open-url', (event, url) => { event.preventDefault(); handleDeepLink(url); });
}

let store = null;
let mainWindow = null;
// Encryption-at-rest key: random 32-byte key, itself encrypted with
// Electron safeStorage (Windows DPAPI) when available, kept in userData.
function getStoreKey() {
  const keyFile = path.join(app.getPath('userData'), 'numicbt-key.bin');
  try {
    if (fs.existsSync(keyFile)) {
      const raw = fs.readFileSync(keyFile);
      if (safeStorage.isEncryptionAvailable()) {
        return Buffer.from(safeStorage.decryptString(raw), 'base64');
      }
      return raw;
    }
  } catch (e) { /* regenerate below only if no data exists yet */ }
  const key = crypto.randomBytes(32);
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  if (safeStorage.isEncryptionAvailable()) {
    fs.writeFileSync(keyFile, safeStorage.encryptString(key.toString('base64')), { mode: 0o600 });
  } else {
    fs.writeFileSync(keyFile, key, { mode: 0o600 });
  }
  return key;
}
function getStore() {
  if (!store) store = createDataStore(app.getPath('userData'), getStoreKey());
  return store;
}

ipcMain.on('cbt:load-data', (event) => {
  try {
    const res = getStore().load();
    event.returnValue = { data: res.data, recovered: !!res.recovered };
  } catch (e) {
    event.returnValue = { data: {}, recovered: false };
  }
});
ipcMain.on('cbt:save-data', (event, json) => {
  try { getStore().save(JSON.parse(json)); } catch (e) { /* ignore */ }
});
ipcMain.on('cbt:save-data-sync', (event, json) => {
  try { getStore().save(JSON.parse(json)); event.returnValue = true; }
  catch (e) { event.returnValue = false; }
});

ipcMain.handle('cbt:export-data', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showSaveDialog(win, {
    title: 'Export Test Yourself progress (backup)',
    defaultPath: 'numicbt-progress-backup.json',
    filters: [{ name: 'JSON files', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePath) return false;
  try { getStore().exportTo(result.filePath); return true; }
  catch (e) { return false; }
});
ipcMain.handle('cbt:import-data', async (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  const result = await dialog.showOpenDialog(win, {
    title: 'Import Test Yourself progress (backup)',
    properties: ['openFile'],
    filters: [{ name: 'JSON files', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
  try {
    getStore().importFrom(result.filePaths[0]);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

// Embedded question bank (offline), read here because the sandboxed
// preload cannot use fs.
ipcMain.on('cbt:load-embedded-bank', (event) => {
  try {
    event.returnValue = {
      bank: JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'bank.json'), 'utf8')),
      meta: JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'bank-version.json'), 'utf8'))
    };
  } catch (e) {
    event.returnValue = { bank: null, meta: null };
  }
});

// Online question-bank update: a newer bank downloaded from GitHub is kept
// in userData and preferred over the embedded one on next start.
function downloadedBankPaths() {
  const dir = app.getPath('userData');
  return { bank: path.join(dir, 'bank-downloaded.json'), meta: path.join(dir, 'bank-downloaded-version.json') };
}
ipcMain.on('cbt:load-downloaded-bank', (event) => {
  try {
    const p = downloadedBankPaths();
    if (fs.existsSync(p.bank) && fs.existsSync(p.meta)) {
      event.returnValue = {
        bank: JSON.parse(fs.readFileSync(p.bank, 'utf8')),
        meta: JSON.parse(fs.readFileSync(p.meta, 'utf8'))
      };
      return;
    }
  } catch (e) { /* fall through to embedded bank */ }
  event.returnValue = null;
});
ipcMain.handle('cbt:save-downloaded-bank', async (event, payload) => {
  try {
    const p = downloadedBankPaths();
    fs.writeFileSync(p.bank, JSON.stringify(payload.bank));
    fs.writeFileSync(p.meta, JSON.stringify(payload.meta));
    return true;
  } catch (e) { return false; }
});
ipcMain.handle('cbt:open-external', async (event, url) => {
  if (/^https:\/\/([a-z0-9-]+\.)?(github\.com|supabase\.co|supabase\.com)\//.test(String(url))) {
    await shell.openExternal(url);
    return true;
  }
  return false;
});

function showMainWindow() {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
}
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1220, height: 820, minWidth: 900, minHeight: 600,
    title: 'Test Yourself',
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#0b1e3a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  Menu.setApplicationMenu(null);
  mainWindow.loadFile(path.join(__dirname, 'src', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

// System tray + native notifications (daily quiz reminder etc.).
let tray = null;
function createTray() {
  try {
    const icon = nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 32, height: 32 });
    tray = new Tray(icon);
    tray.setToolTip('Test Yourself');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Test Yourself', click: () => { if (!mainWindow) createWindow(); showMainWindow(); } },
      {
        label: '⚡ Start Daily Quiz',
        click: () => {
          if (!mainWindow) createWindow();
          showMainWindow();
          setTimeout(() => {
            if (mainWindow) mainWindow.webContents.send('cbt:start-daily-quiz');
          }, 600);
        }
      },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() }
    ]));
    tray.on('click', () => { if (!mainWindow) createWindow(); showMainWindow(); });
  } catch (e) { /* tray is a bonus; app works without it */ }
}
ipcMain.handle('cbt:notify', async (event, payload) => {
  try {
    if (Notification.isSupported()) {
      const n = new Notification({ title: String(payload.title || 'Test Yourself'), body: String(payload.body || '') });
      n.on('click', () => { if (!mainWindow) createWindow(); showMainWindow(); });
      n.show();
      return true;
    }
  } catch (e) { /* ignore */ }
  return false;
});

app.whenReady().then(() => { createWindow(); createTray(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (!mainWindow) createWindow(); });
