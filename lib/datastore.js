// File-backed JSON store in userData: atomic writes + .bak recovery +
// encryption at rest (AES-256-GCM) when a key is supplied by main.
// The key itself is protected by Electron safeStorage (Windows DPAPI) in
// main.js, so the data file alone is useless if copied off the device.
// Exported backups stay plain JSON (user's own backup file) by design.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function encryptJson(key, obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return JSON.stringify({
    enc: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64')
  });
}
function decryptJson(key, text) {
  const env = JSON.parse(text);
  if (!env || env.enc !== 'aes-256-gcm') return env; // legacy plain JSON
  if (!key) throw new Error('encrypted store but no key');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(env.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(env.tag, 'base64'));
  const plain = Buffer.concat([decipher.update(Buffer.from(env.data, 'base64')), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}

function createDataStore(dir, key) {
  const file = path.join(dir, 'numicbt-data.json');
  const bak = file + '.bak';
  let cache = null;

  function readStore(p) {
    try { return decryptJson(key, fs.readFileSync(p, 'utf8')); } catch (e) { return null; }
  }
  function load() {
    if (cache) return { data: cache, recovered: false };
    let data = readStore(file);
    let recovered = false;
    if (!data) { data = readStore(bak); recovered = !!data; }
    cache = data || {};
    return { data: cache, recovered };
  }
  function save(data) {
    cache = data;
    fs.mkdirSync(dir, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, key ? encryptJson(key, data) : JSON.stringify(data));
    if (fs.existsSync(file)) { try { fs.copyFileSync(file, bak); } catch (e) { /* ignore */ } }
    fs.renameSync(tmp, file);
  }
  function exportTo(dest) {
    const { data } = load();
    fs.writeFileSync(dest, JSON.stringify({ app: 'NUMI CBT Tayyari', exportedAt: new Date().toISOString(), data }, null, 2));
  }
  function importFrom(src) {
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(src, 'utf8')); } catch (e) { parsed = null; }
    if (!parsed || typeof parsed !== 'object') throw new Error('Ye backup file sahi nahi hai.');
    const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : parsed;
    if (!data.accounts && !data.profiles) throw new Error('Is file mein NUMI CBT ka data nahi mila.');
    save(data);
  }
  return { load, save, exportTo, importFrom, file, encrypted: !!key };
}
module.exports = { createDataStore, encryptJson, decryptJson };
