// Copy the master question bank into the app as a versioned data file.
// Refresh flow when new papers are added to the master bank:
//   node scripts/sync-bank.js   (then commit + release; installed apps
//   detect the new bank-version.json online and download the new bank)
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const src = process.argv[2] || path.join(__dirname, '..', '..', 'junior-clerk-cbt', 'question-bank.json');
const raw = fs.readFileSync(src, 'utf8');
const bank = JSON.parse(raw);
const sha = crypto.createHash('sha256').update(raw).digest('hex');
const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const version = 'bank-' + today + '-' + sha.slice(0, 8);

const counts = {};
let total = 0;
for (const p of bank.papers) {
  const portion = p.portion || 'Junior Clerk';
  counts[portion] = counts[portion] || { papers: 0, questions: 0 };
  counts[portion].papers += 1;
  counts[portion].questions += (p.questions || []).length;
  total += (p.questions || []).length;
}

const outDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'bank.json'), raw);
const meta = { version, date: new Date().toISOString().slice(0, 10), sha256: sha, totalQuestions: total, portions: counts };
fs.writeFileSync(path.join(outDir, 'bank-version.json'), JSON.stringify(meta, null, 2) + '\n');
console.log('Bank synced:', JSON.stringify(meta));
