// Headless Electron smoke test + screenshots.
// Run: xvfb-run -a npx electron --no-sandbox test/smoke-electron.js
'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'numicbt-smoke-'));
app.setPath('userData', userData);
const shotDir = path.join(__dirname, '..', 'shots');
fs.mkdirSync(shotDir, { recursive: true });

require('../main.js');

function fail(msg) { console.error('SMOKE FAIL: ' + msg); app.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));

app.whenReady().then(async () => {
  try {
    await sleep(1500);
    const win = BrowserWindow.getAllWindows()[0];
    if (!win) return fail('no window');
    win.setSize(1280, 860);
    const js = code => win.webContents.executeJavaScript(code);
    async function shot(name) {
      await sleep(450);
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(shotDir, name + '.png'), img.toPNG());
      console.log('shot:', name);
    }

    let probe = await js(`({
      title: document.title,
      hasBank: !!(window.__cbt && window.__cbt.bank),
      papers: window.__cbt ? window.__cbt.bank.papers.length : 0,
      version: window.cbtApp && window.cbtApp.version,
      bankVersion: window.__cbt && window.__cbt.bankMeta.version,
      loginVisible: !!document.getElementById('auth-guest')
    })`);
    console.log('probe:', JSON.stringify(probe));
    if (!probe.hasBank || probe.papers < 25) return fail('bank not loaded in renderer');
    if (!probe.loginVisible) return fail('login screen not shown');
    await shot('01-login');

    // Guest login -> home
    await js(`document.getElementById('auth-guest').click()`);
    await sleep(600);
    probe = await js(`({ onboarding: document.body.innerText.includes('Welcome to Test Yourself') })`);
    if (!probe.onboarding) return fail('onboarding not shown for new guest');
    await shot('01b-onboarding');
    await js(`document.getElementById('ob-skip').click()`);
    await sleep(600);
    probe = await js(`({ home: document.body.innerText.includes("Today's plan"),
      portionSwitch: !!document.querySelector('[data-portion]') })`);
    if (!probe.home) return fail('home not shown after guest login');
    await shot('02-home');

    // CBT setup -> start 50 -> answer -> palette -> submit via finish path
    await js(`window.__cbt.go('cbt')`); await sleep(400);
    await shot('03-cbt-setup');
    await js(`document.getElementById('cbt-50').click()`); await sleep(600);
    probe = await js(`({ timer: !!document.getElementById('timer'),
      palette: document.querySelectorAll('.palette button').length,
      options: document.querySelectorAll('.option').length })`);
    console.log('test probe:', JSON.stringify(probe));
    if (!probe.timer || probe.palette !== 50 || probe.options < 3) return fail('CBT test screen broken');
    await shot('04-cbt-test');
    await js(`document.querySelector('[data-opt="0"]').click()`); await sleep(300);
    await js(`document.getElementById('flag-q').click()`); await sleep(300);
    await js(`document.querySelector('[data-goto="4"]').click()`); await sleep(300);
    // Bypass confirm dialog, then submit.
    await js(`window.confirm = () => true; document.getElementById('submit-test').click()`);
    await sleep(700);
    probe = await js(`({ result: document.body.innerText.includes('Result'),
      ring: !!document.querySelector('.score-ring'),
      share: !!document.getElementById('share-result'),
      history: window.__cbt.db().profiles.guest.history.length })`);
    if (!probe.ring || !probe.share) return fail('result ring/share missing');
    if (!probe.result || probe.history !== 1) return fail('result/history after submit broken');
    await shot('05-result');

    // Quiz instant feedback
    await js(`window.__cbt.go('quiz')`); await sleep(400);
    await js(`document.getElementById('daily-quiz').click()`); await sleep(600);
    await js(`document.querySelector('[data-opt="1"]').click()`); await sleep(400);
    probe = await js(`({ feedback: /Correct answer|Correct|Wrong/.test(document.body.innerText) })`);
    if (!probe.feedback) return fail('quiz instant feedback missing');
    await shot('06-quiz');
    // Quiz UI: 390px width, palette hidden, bottom nav visible
    win.setSize(390, 800); await sleep(500);
    probe = await js(`({ sheetHidden: document.getElementById('palette-sheet').hidden,
      bottomNav: !!document.querySelector('.quiz-bottomnav'),
      count: document.body.innerText.includes('Question 1 of') })`);
    console.log('quiz mobile probe:', JSON.stringify(probe));
    if (!probe.sheetHidden || !probe.bottomNav || !probe.count) return fail('quiz mobile UI broken');
    await shot('20-quiz-mobile');
    win.setSize(1280, 860); await sleep(400);

    // Papers -> read solved
    await js(`window.__cbt.go('papers')`); await sleep(400);
    await shot('07-papers');
    await js(`document.querySelector('[data-paper]').click()`); await sleep(600);
    probe = await js(`({ solved: document.body.innerText.includes('Correct answer') })`);
    if (!probe.solved) return fail('paper solved view missing correct highlight');
    await shot('08-paper-read');

    // Guess, plan, progress, settings, profile, help, search
    for (const [screen, name] of [['guess', '09-guess'], ['plan', '10-plan'],
      ['progress', '11-progress'], ['settings', '12-settings'],
      ['profile', '13-profile'], ['help', '14-help'], ['search', '15-search'],
      ['bookmarks', '16-bookmarks'], ['downloads', '21-downloads']]) {
      await js(`window.__cbt.go('${screen}')`);
      await sleep(500);
      await shot(name);
    }
    probe = await js(`({ guessNote: document.body.innerText.includes('Bookmarks') })`);
    // Dark mode toggle check
    await js(`window.__cbt.go('settings')`); await sleep(400);
    await js(`document.getElementById('set-dark').click()`); await sleep(400);
    probe = await js(`({ theme: document.documentElement.getAttribute('data-theme') })`);
    if (probe.theme !== 'dark') return fail('dark mode toggle broken');
    await shot('17-dark-home');
    await js(`window.__cbt.go('home')`); await sleep(400);
    await shot('18-dark-home');

    // Constable portion switch
    await js(`document.querySelector('[data-portion="Constable BPS-7"]').click()`); await sleep(500);
    probe = await js(`({ portion: window.__cbt.db().profiles.guest.portion })`);
    if (probe.portion !== 'Constable BPS-7') return fail('portion switch broken');

    // Command palette (Ctrl+K): open, filter, run "guess"
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }))`);
    await sleep(500);
    probe = await js(`({ palette: !!document.getElementById('palette-input'),
      items: document.querySelectorAll('.palette-item').length })`);
    if (!probe.palette || probe.items < 10) return fail('command palette did not open');
    await shot('19-command-palette');
    await js(`(() => { const i = document.getElementById('palette-input');
      i.value = 'guess paper'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(400);
    await js(`document.getElementById('palette-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
    await sleep(600);
    probe = await js(`({ guess: document.body.innerText.includes('Guess Paper'),
      paletteGone: !document.getElementById('palette-input') })`);
    if (!probe.guess || !probe.paletteGone) return fail('palette command did not navigate to guess');

    // Data file persisted + encrypted at rest
    await sleep(800);
    const dataFile = path.join(userData, 'numicbt-data.json');
    if (!fs.existsSync(dataFile)) return fail('data file not written');
    const rawSaved = fs.readFileSync(dataFile, 'utf8');
    const saved = JSON.parse(rawSaved);
    if (saved.enc !== 'aes-256-gcm') return fail('data file not encrypted at rest');
    if (rawSaved.includes('Guest') && rawSaved.includes('history')) return fail('plain-text user data on disk');
    if (!fs.existsSync(path.join(userData, 'numicbt-key.bin'))) return fail('store key file missing');
    console.log('SMOKE OK — bank', probe && '', 'data file:', dataFile);
    app.exit(0);
  } catch (e) {
    console.error(e);
    fail(String(e && e.message || e));
  }
});
