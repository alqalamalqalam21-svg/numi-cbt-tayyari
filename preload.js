// Test Yourself — preload bridge (contextIsolation ON, nodeIntegration OFF).
const { contextBridge, ipcRenderer } = require('electron');

let initialData = {};
let recovered = false;
try {
  const res = ipcRenderer.sendSync('cbt:load-data') || {};
  initialData = res.data || {};
  recovered = !!res.recovered;
} catch (e) { initialData = {}; }

// Embedded question bank (offline). A newer downloaded bank wins.
let embeddedBank = null;
let embeddedMeta = null;
try {
  const res = ipcRenderer.sendSync('cbt:load-embedded-bank') || {};
  embeddedBank = res.bank || null;
  embeddedMeta = res.meta || null;
} catch (e) { /* renderer shows a clear error if the bank is missing */ }
let downloaded = null;
try { downloaded = ipcRenderer.sendSync('cbt:load-downloaded-bank'); } catch (e) { downloaded = null; }

const useDownloaded = !!(downloaded && downloaded.meta && embeddedMeta &&
  String(downloaded.meta.date || '') >= String(embeddedMeta.date || '') &&
  downloaded.meta.version !== embeddedMeta.version);

contextBridge.exposeInMainWorld('cbtApp', {
  platform: process.platform,
  version: '1.2.0',
  repo: 'alqalamalqalam21-svg/numi-cbt-tayyari',
  openExternal: function (url) { return ipcRenderer.invoke('cbt:open-external', url); },
  notify: function (title, body) { return ipcRenderer.invoke('cbt:notify', { title: title, body: body }); },
  onStartDailyQuiz: function (cb) { ipcRenderer.on('cbt:start-daily-quiz', function () { cb(); }); },
  onAuthCallback: function (cb) { ipcRenderer.on('cbt:auth-callback', function (event, url) { cb(url); }); }
});
contextBridge.exposeInMainWorld('cbtBank', {
  bank: useDownloaded ? downloaded.bank : embeddedBank,
  meta: useDownloaded ? downloaded.meta : embeddedMeta,
  embeddedMeta: embeddedMeta,
  fromDownload: useDownloaded,
  saveDownloaded: function (bank, meta) {
    return ipcRenderer.invoke('cbt:save-downloaded-bank', { bank: bank, meta: meta });
  }
});
contextBridge.exposeInMainWorld('cbtData', {
  initial: initialData,
  recovered: recovered,
  save: function (json) { ipcRenderer.send('cbt:save-data', json); },
  saveSync: function (json) {
    try { return ipcRenderer.sendSync('cbt:save-data-sync', json); }
    catch (e) { return false; }
  },
  exportData: function () { return ipcRenderer.invoke('cbt:export-data'); },
  importData: function () { return ipcRenderer.invoke('cbt:import-data'); }
});
