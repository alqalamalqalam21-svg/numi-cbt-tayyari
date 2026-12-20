// Test Yourself — renderer app. Simple English only.
// Offline-first: embedded bank + file-backed local data. Online only for
// update/bank checks and (once configured) cloud sync.
(function () {
  'use strict';
  var E = window.CbtEngine;
  var APP_VERSION = (window.cbtApp && window.cbtApp.version) || '1.5.0';
  var REPO = (window.cbtApp && window.cbtApp.repo) || 'alqalamalqalam21-svg/numi-cbt-tayyari';

  /* ---------- bank ---------- */
  var bank = null, bankMeta = {};
  if (window.cbtBank && window.cbtBank.bank) {
    bankMeta = window.cbtBank.meta || {};
    bank = E.normalizeBank(window.cbtBank.bank, bankMeta);
  }

  /* ---------- storage ---------- */
  var LS_KEY = 'numicbt-data-v1';
  var db = { accounts: {}, profiles: {}, sessionKey: null, cloud: (window.CbtCloud?CbtCloud.DEFAULT_CONFIG:null), syncQueue: [] };
  function loadDb() {
    if (window.cbtData && window.cbtData.initial && Object.keys(window.cbtData.initial).length) {
      db = Object.assign(db, window.cbtData.initial);
    } else {
      try {
        var raw = localStorage.getItem(LS_KEY);
        if (raw) db = Object.assign(db, JSON.parse(raw));
      } catch (e) { /* fresh start */ }
    }
    if (!db.accounts) db.accounts = {};
    if (!db.profiles) db.profiles = {};
    if (!db.syncQueue) db.syncQueue = [];
  }
  var saveTimer = null;
  function saveDb(sync) {
    var json = JSON.stringify(db);
    if (window.cbtData) {
      if (sync) window.cbtData.saveSync(json);
      else { clearTimeout(saveTimer); saveTimer = setTimeout(function () { window.cbtData.save(json); }, 250); }
    } else {
      try { localStorage.setItem(LS_KEY, json); } catch (e) { /* ignore */ }
    }
  }
  function defaultProfile(name, email, guest) {
    return {
      name: name || (guest ? 'Guest' : ''), email: email || '', guest: !!guest,
      portion: 'Junior Clerk', testDate: '',
      settings: { dark: false, fontSize: 16, timer: true, sound: true, reminderOn: true, reminderTime: '19:00' },
      bookmarks: [], history: [], wrongQueue: {}, activity: [], planDone: {}, dailyGoal: 20, onboarded: false,
      lastQuizDate: '', createdAt: new Date().toISOString()
    };
  }
  function profile() {
    if (!db.sessionKey) return null;
    if (!db.profiles[db.sessionKey]) {
      db.profiles[db.sessionKey] = defaultProfile('', db.sessionKey === 'guest' ? '' : db.sessionKey, db.sessionKey === 'guest');
    }
    var pr = db.profiles[db.sessionKey];
    if (!pr.dailyGoal) pr.dailyGoal = 20;
    if (pr.onboarded == null) pr.onboarded = (pr.history && pr.history.length > 0);
    if (!pr.settings) pr.settings = defaultProfile().settings;
    return pr;
  }
  function enqueue(op) {
    db.syncQueue = E.enqueueSync(db.syncQueue, Object.assign({ user: db.sessionKey }, op));
  }
  function touchActivity() {
    var p = profile(); if (!p) return;
    var today = E.dateKey(new Date());
    if (p.activity.indexOf(today) < 0) p.activity.push(today);
  }

  /* ---------- helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var toastTimer = null;
  function toast(msg) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 3600);
  }
  function beep(kind) {
    var p = profile();
    if (!p || !p.settings.sound) return;
    try {
      var ctx = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.frequency.value = kind === 'good' ? 880 : kind === 'bad' ? 220 : 520;
      g.gain.setValueAtTime(0.12, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      o.start(); o.stop(ctx.currentTime + 0.24);
    } catch (e) { /* no sound, no problem */ }
  }
  function sha256Hex(text) {
    if (window.crypto && crypto.subtle) {
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)).then(function (buf) {
        return Array.from(new Uint8Array(buf)).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      });
    }
    // Fallback (non-secure context): local-only obfuscation hash.
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < text.length; i++) {
      var ch = text.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    var out = '';
    for (var j = 0; j < 8; j++) {
      h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
      h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
      out += (h2 >>> 0).toString(16).padStart(8, '0');
    }
    return Promise.resolve(out);
  }
  function randomSalt() {
    var a = new Uint8Array(16);
    (window.crypto || {}).getRandomValues ? crypto.getRandomValues(a)
      : a.forEach(function (_, i) { a[i] = Math.floor(Math.random() * 256); });
    return Array.from(a).map(function (b) { return b.toString(16).padStart(2, '0'); }).join('');
  }
  function applySettings() {
    var p = profile();
    var s = p ? p.settings : { dark: false, fontSize: 16 };
    document.documentElement.setAttribute('data-theme', s.dark ? 'dark' : 'light');
    document.documentElement.style.setProperty('--fs', (s.fontSize || 16) + 'px');
  }
  function isBookmarked(id) { var p = profile(); return p && p.bookmarks.indexOf(id) >= 0; }
  function toggleBookmark(id) {
    var p = profile(); if (!p) return;
    var i = p.bookmarks.indexOf(id);
    if (i >= 0) p.bookmarks.splice(i, 1); else p.bookmarks.push(id);
    enqueue({ type: 'bookmarks' });
    saveDb();
  }
  function bookmarkBtn(id) {
    var on = isBookmarked(id);
    return '<button class="bookmark-btn' + (on ? ' on' : '') + '" data-bookmark="' + esc(id) +
      '" title="Bookmark">' + (on ? '★' : '☆') + '</button>';
  }
  function bindBookmarks(root) {
    root.querySelectorAll('[data-bookmark]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        toggleBookmark(btn.getAttribute('data-bookmark'));
        var on = isBookmarked(btn.getAttribute('data-bookmark'));
        btn.classList.toggle('on', on);
        btn.textContent = on ? '★' : '☆';
        toast(on ? 'Bookmark saved ★' : 'Bookmark removed');
      });
    });
  }
  function questionCard(q, opts) {
    opts = opts || {};
    var letters = 'ABCDE';
    var optsHtml = q.options.map(function (opt, i) {
      var cls = 'option';
      if (opts.showAnswer && i === q.answerIndex) cls += ' correct';
      if (opts.choice != null && i === opts.choice && i !== q.answerIndex) cls += ' wrong';
      if (opts.choice != null && i === opts.choice && i === q.answerIndex) cls += ' correct';
      return '<div class="' + cls + '"><span class="letter">' + letters[i] + '</span><span>' + esc(opt) +
        (opts.showAnswer && i === q.answerIndex ? ' &nbsp;<b>✓ Correct answer</b>' : '') + '</span></div>';
    }).join('');
    return '<div class="review-q">' +
      '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">' +
      '<div><span class="badge teal">' + esc(q.subject) + '</span> ' +
      (q.topic ? '<span class="badge">' + esc(q.topic) + '</span>' : '') +
      (opts.badge || '') + '</div>' + bookmarkBtn(q.id) + '</div>' +
      '<div class="q-text">' + (opts.number ? 'Q' + opts.number + '. ' : '') + esc(q.question) + '</div>' +
      '<div class="options">' + optsHtml + '</div>' +
      (q.answerIndex < 0 ? '<div class="notice">The correct answer for this question is not confirmed, so it will not appear in tests.</div>' : '') +
      (opts.showAnswer && q.explanation ? '<div class="explain"><b>Explanation:</b> ' + esc(q.explanation) + '</div>' : '') +
      (q.keyNote ? '<div class="small muted" style="margin-top:8px">Note: ' + esc(q.keyNote) + '</div>' : '') +
      '</div>';
  }

  /* ---------- app state ---------- */
  var screen = 'home';
  var session = null;      // active test/quiz
  var lastResult = null;   // {kind, portion, questions, answers, score}
  var openPaper = null;    // paper index
  var guessSubject = 'All';
  var searchState = { q: '', both: false };
  var paperFilter = { q: '', status: 'All' };
  var updateInfo = null;   // {version, url}
  var bankUpdateMsg = '';
  var remindedToday = '';
  var reviewFilter = 'wrong';
  var onboardStep = 0;

  var NAV = [
    ['home', '🏠 Home'], ['cbt', '🖥️ CBT Test'], ['quiz', '⚡ Quiz'],
    ['papers', '📄 Read Papers'], ['guess', '🎯 Guess Paper'],
    ['plan', '🗓️ Study Plan'], ['progress', '📈 Progress'],
    ['bookmarks', '★ Bookmarks'], ['search', '🔍 Search'],
    ['profile', '👤 Profile'], ['downloads', '⬇️ Offline & Downloads'], ['settings', '⚙️ Settings'], ['help', '❓ Help / Guide']
  ];

  var TABS = [
    ['home', '🏠', 'Home'], ['papers', '📄', 'Papers'], ['quiz', '⚡', 'Quiz'],
    ['progress', '📈', 'Progress'], ['profile', '👤', 'Profile']
  ];
  function tabFor(scr) {
    if (scr === 'papers' || scr === 'paperRead') return 'papers';
    if (['quiz', 'cbt', 'guess', 'test', 'result'].indexOf(scr) >= 0) return 'quiz';
    if (['progress', 'plan', 'bookmarks', 'search'].indexOf(scr) >= 0) return 'progress';
    if (['profile', 'settings', 'help', 'downloads'].indexOf(scr) >= 0) return 'profile';
    return 'home';
  }
  function render() {
    applySettings();
    var app = document.getElementById('app');
    if (!bank) {
      app.innerHTML = '<div class="login-wrap"><div class="login-card"><h1>Test Yourself</h1>' +
        '<div class="error">Question bank did not load. Please install the app again.</div></div></div>';
      return;
    }
    if (!db.sessionKey) { renderLogin(app); return; }
    var p = profile();
    if (!p.onboarded) { renderOnboarding(app, p); return; }
    var nav = NAV.map(function (n) {
      return '<button class="nav-btn' + (screen === n[0] ? ' active' : '') + '" data-nav="' + n[0] + '">' + n[1] + '</button>';
    }).join('');
    app.innerHTML =
      '<div class="layout"><aside class="sidebar">' +
      '<div class="logo">Test <span class="gold">Yourself</span></div>' +
      '<div class="logo-sub">Junior Clerk + Constable BPS-7</div>' + nav +
      '<div class="sidebar-foot">' + esc(p.name || 'Guest') + (p.guest ? ' (Guest)' : '') +
      '<br>Bank: ' + esc(bankMeta.version || 'embedded') +
      '<br><span id="net-status">' + (navigator.onLine ? '● Online' : '○ Offline — everything works') + '</span>' +
      '<br>v' + APP_VERSION + '</div></aside>' +
      '<main class="main" id="main"></main>' +
      (screen === 'test' ? '' : '<nav class="tabbar" aria-label="Main">' + TABS.map(function (t) {
        return '<button class="tab-btn' + (tabFor(screen) === t[0] ? ' active' : '') + '" data-nav="' + t[0] +
          '" aria-current="' + (tabFor(screen) === t[0] ? 'page' : 'false') + '"><span class="tab-icon">' + t[1] +
          '</span><span>' + t[2] + '</span></button>';
      }).join('') + '</nav>') + '</div>';
    app.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-nav')); });
    });
    var main = document.getElementById('main');
    var screens = {
      home: renderHome, cbt: renderCbtSetup, quiz: renderQuizSetup, papers: renderPapers,
      guess: renderGuess, plan: renderPlan, progress: renderProgress,
      bookmarks: renderBookmarks, search: renderSearch, profile: renderProfile,
      settings: renderSettings, help: renderHelp, downloads: renderDownloads, test: renderTest, result: renderResult,
      paperRead: renderPaperRead
    };
    (screens[screen] || renderHome)(main);
  }
  function go(next) {
    if (session && session.timerId) { clearInterval(session.timerId); session.timerId = null; }
    screen = next;
    render();
    window.scrollTo(0, 0);
  }
  function topbar(title, sub) {
    var p = profile();
    var sw = E.PORTIONS.map(function (portion) {
      return '<button data-portion="' + esc(portion) + '" class="' + (p.portion === portion ? 'active' : '') + '">' + esc(portion) + '</button>';
    }).join('');
    return '<div class="topbar"><div><h1>' + esc(title) + '</h1>' +
      (sub ? '<div class="muted">' + esc(sub) + '</div>' : '') + '</div>' +
      '<div class="portion-switch" title="Choose portion">' + sw + '</div></div>';
  }
  function bindPortionSwitch(root) {
    root.querySelectorAll('[data-portion]').forEach(function (b) {
      b.addEventListener('click', function () {
        profile().portion = b.getAttribute('data-portion');
        saveDb(); render();
      });
    });
  }

  /* ---------- login / signup / guest ---------- */
  var authTab = 'login';
  function handleAuthCallback(url) {
    if (!window.CbtCloud || !url) return;
    var params = CbtCloud.parseAuthCallback(url);
    if (params.error) { toast('Google login failed. Please try email login.'); return; }
    if (!params.access_token) return;
    CbtCloud.fetchAuthUser(db.cloud || CbtCloud.DEFAULT_CONFIG, params.access_token).then(function (user) {
      var email = String((user && user.email) || '').trim().toLowerCase();
      if (!email) throw new Error('No email');
      var name = (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || '';
      if (!db.accounts[email]) db.accounts[email] = { email: email, name: name, provider: 'google', createdAt: new Date().toISOString() };
      if (!db.profiles[email]) db.profiles[email] = defaultProfile(name, email, false);
      db.sessionKey = email;
      saveDb(true); go('home'); toast('Logged in with Google — welcome!');
      syncCloudQuiet();
    }).catch(function () { toast('Google login failed. Please try email login.'); });
  }
  function renderLogin(app) {
    app.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
      '<div style="text-align:center"><div class="logo" style="color:var(--navy)">Test <span style="color:var(--teal-d)">Yourself</span></div>' +
      '<div class="muted">Junior Clerk + Constable BPS-7 — CBT test practice</div>' +
      '<div class="small muted" style="margin-top:6px">' + bankCountsLine() + ' • Works offline too</div></div>' +
      '<div class="tabs"><button id="tab-login" class="' + (authTab === 'login' ? 'active' : '') + '">Login</button>' +
      '<button id="tab-signup" class="' + (authTab === 'signup' ? 'active' : '') + '">Sign Up</button></div>' +
      (authTab === 'signup' ? '<label>Name</label><input id="auth-name" placeholder="Enter your name">' : '') +
      '<label>Email</label><input id="auth-email" type="email" placeholder="you@example.com" autocomplete="username">' +
      '<label>Password</label><input id="auth-pass" type="password" placeholder="Password" autocomplete="current-password">' +
      '<div id="auth-error"></div>' +
      '<div class="btn-row"><button class="btn primary" id="auth-go" style="flex:1">' +
      (authTab === 'signup' ? 'Create account' : 'Log in') + '</button></div>' +
      '<div class="btn-row"><button class="btn" id="auth-google" style="flex:1">Continue with Google</button></div>' +
      '<div class="btn-row"><button class="btn gold" id="auth-guest" style="flex:1">Guest mode — start without an account</button></div>' +
      '<p class="small muted">Your account is saved on this device. ' +
      'Cloud sync is ON. Your progress can sync by email.</p>' +
      '</div></div>';
    document.getElementById('tab-login').onclick = function () { authTab = 'login'; render(); };
    document.getElementById('tab-signup').onclick = function () { authTab = 'signup'; render(); };
    document.getElementById('auth-guest').onclick = function () {
      db.sessionKey = 'guest';
      if (!db.profiles.guest) db.profiles.guest = defaultProfile('Guest', '', true);
      saveDb(true); go('home');
      toast('Guest mode is ON — progress stays on this device');
    };
    document.getElementById('auth-google').onclick = function () {
      var err = document.getElementById('auth-error');
      function fail(msg) { err.innerHTML = '<div class="error">' + esc(msg) + '</div>'; }
      if (!window.CbtCloud) return fail('Google login is not available.');
      if (!navigator.onLine) return fail('No internet. Google login needs internet.');
      CbtCloud.googleEnabled(db.cloud || CbtCloud.DEFAULT_CONFIG).then(function (enabled) {
        if (!enabled) return fail('Google login is not enabled yet. Please use email login for now.');
        var url = CbtCloud.googleAuthorizeUrl(db.cloud || CbtCloud.DEFAULT_CONFIG);
        if (window.cbtApp && window.cbtApp.openExternal) window.cbtApp.openExternal(url);
        else window.location.href = url;
      });
    };
    document.getElementById('auth-go').onclick = function () {
      var email = document.getElementById('auth-email').value.trim().toLowerCase();
      var pass = document.getElementById('auth-pass').value;
      var err = document.getElementById('auth-error');
      function fail(msg) { err.innerHTML = '<div class="error">' + esc(msg) + '</div>'; }
      if (!E.validEmail(email)) return fail('Enter a valid email (example: you@example.com)');
      if (pass.length < 6) return fail('Password must be at least 6 characters');
      if (authTab === 'signup') {
        if (db.accounts[email]) return fail('This email is already registered — please log in');
        var name = (document.getElementById('auth-name').value || '').trim();
        var salt = randomSalt();
        sha256Hex(salt + ':' + pass).then(function (hash) {
          db.accounts[email] = E.makeAccount(email, name, salt, hash);
          db.profiles[email] = defaultProfile(name, email, false);
          db.sessionKey = email;
          enqueue({ type: 'account-created' });
          saveDb(true); go('home');
          toast('Account created — welcome ' + (name || '') + '!');
        });
      } else {
        var rec = db.accounts[email];
        if (!rec) return fail('This email is not registered — please sign up first');
        sha256Hex(rec.salt + ':' + pass).then(function (hash) {
          if (!E.verifyHash(rec, hash)) return fail('Wrong password — please try again');
          db.sessionKey = email;
          if (!db.profiles[email]) db.profiles[email] = defaultProfile(rec.name, email, false);
          saveDb(true); go('home');
          toast('Logged in — welcome!');
        });
      }
    };
    var passInput = document.getElementById('auth-pass');
    passInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') document.getElementById('auth-go').click();
    });
  }
  function bankCountsLine() {
    var parts = E.PORTIONS.map(function (portion) {
      var papers = E.portionPapers(bank, portion);
      var qs = papers.reduce(function (s, p) { return s + p.questions.length; }, 0);
      return portion + ': ' + papers.length + ' papers, ' + qs + ' questions';
    });
    return parts.join(' • ');
  }


  function dailyGoalCard(p) {
    var g = E.dailyGoalCalc(p.history, p.dailyGoal, new Date());
    return '<div class="card goal-card"><div class="goal-head"><h3 style="margin:0">🎯 Daily goal</h3>' +
      '<span class="badge ' + (g.met ? 'good' : 'gold') + '">' + g.done + ' / ' + g.goal + ' questions</span></div>' +
      '<div class="progressbar" role="progressbar" aria-valuenow="' + g.percent + '" aria-valuemin="0" aria-valuemax="100"><div style="width:' + g.percent + '%"></div></div>' +
      '<p class="small muted" style="margin:0">' + (g.met ? 'Goal complete today. Well done! 🎉' : g.left + ' more questions to reach today\'s goal.') + '</p></div>';
  }
  function renderOnboarding(app, p) {
    var slides = [
      ['📚', 'Welcome to Test Yourself', 'Practice Junior Clerk and Constable BPS-7 past papers. 4,002 questions, fully offline.'],
      ['⚡', 'Practice every day', 'Daily quiz, CBT tests with timer, guess paper, and wrong questions that return until you learn them.'],
      ['🎯', 'Set your start', 'Choose your portion and daily goal. You can change both later in Profile and Settings.']
    ];
    var s = slides[Math.min(onboardStep, 2)];
    var extra = onboardStep === 2
      ? '<label>Your portion</label><select id="ob-portion">' + E.PORTIONS.map(function (x) {
          return '<option' + (p.portion === x ? ' selected' : '') + '>' + esc(x) + '</option>'; }).join('') + '</select>' +
        '<label>Daily goal (questions)</label><select id="ob-goal">' + [10, 20, 30, 50].map(function (n) {
          return '<option value="' + n + '"' + (p.dailyGoal === n ? ' selected' : '') + '>' + n + ' questions a day</option>'; }).join('') + '</select>'
      : '';
    app.innerHTML = '<div class="login-wrap"><div class="login-card onboard" role="dialog" aria-label="Welcome">' +
      '<div class="splash-logo">Test <span>Yourself</span></div><div class="empty-icon" aria-hidden="true">' + s[0] + '</div>' +
      '<h1>' + esc(s[1]) + '</h1><p class="muted">' + esc(s[2]) + '</p>' + extra +
      '<div class="onboard-dots" aria-hidden="true">' + slides.map(function (_, i) {
        return '<span class="' + (i === onboardStep ? 'on' : '') + '"></span>'; }).join('') + '</div>' +
      '<div class="btn-row"><button class="btn" id="ob-skip">Skip</button>' +
      '<button class="btn primary" id="ob-next" style="flex:1">' + (onboardStep === 2 ? 'Start practice' : 'Next') + '</button></div></div></div>';
    function finish() {
      var portion = document.getElementById('ob-portion');
      var goal = document.getElementById('ob-goal');
      if (portion) p.portion = portion.value;
      if (goal) p.dailyGoal = Number(goal.value);
      p.onboarded = true; onboardStep = 0; saveDb(true); render();
    }
    document.getElementById('ob-skip').onclick = finish;
    document.getElementById('ob-next').onclick = function () {
      if (onboardStep < 2) { onboardStep++; render(); } else finish();
    };
  }
  function renderDownloads(main) {
    var p = profile();
    var pending = E.pendingSync(db.syncQueue).length;
    var storageKb = 0;
    try { storageKb = Math.round(JSON.stringify(db).length / 1024); } catch (e) {}
    main.innerHTML = topbar('Offline & Downloads', 'Everything works offline. Updates download when you are online.') +
      '<div class="grid cols3">' +
      statCard('📚 Question bank', esc(bankMeta.version || 'embedded'), bankCountsLine()) +
      statCard('💾 Your data on device', storageKb + ' KB', 'encrypted on Windows, saved on this device') +
      statCard('☁️ Sync queue', pending, navigator.onLine ? 'online — sync can run now' : 'offline — will sync when online') +
      '</div>' +
      '<div class="card" style="margin-top:16px"><h2>Downloads</h2>' +
      '<p class="muted">All papers and questions are already inside the app — no download is needed to practice. ' +
      'When new papers are published, use Check for updates and they download as a small bundle, without reinstalling the app.</p>' +
      (bankUpdateMsg ? '<div class="notice">' + esc(bankUpdateMsg) + '</div>' : '') +
      '<div class="btn-row"><button class="btn primary" id="dl-check">Check for new papers & app update</button>' +
      '<button class="btn" id="dl-sync">Sync now</button>' +
      '<button class="btn" id="dl-export">Export backup</button></div><div id="update-msg"></div></div>' +
      '<div class="card" style="margin-top:16px"><h2>Offline promise</h2><ul class="clean-list">' +
      '<li>✅ CBT, quiz, papers, guess paper, progress — all offline</li>' +
      '<li>✅ Progress saves on this device first</li>' +
      '<li>✅ Cloud sync runs when internet returns</li>' +
      '<li>✅ Google/email login only needs internet at sign-in</li></ul></div>';
    bindPortionSwitch(main);
    document.getElementById('dl-check').onclick = function () { checkUpdates(true); };
    document.getElementById('dl-sync').onclick = function () { syncCloud(true); };
    document.getElementById('dl-export').onclick = exportBackup;
  }

  /* ---------- home ---------- */
  function renderHome(main) {
    var p = profile();
    var prog = E.progressCalc(p.history, p.portion);
    var streak = E.streakCalc(p.activity, new Date());
    var countdown = E.daysUntil(p.testDate, new Date());
    var plan = E.studyPlan({ weakSubjects: prog.weak, wrongDue: E.dueWrongIds(p.wrongQueue).length, testDate: p.testDate });
    var today = plan.days[0];
    var dueWrong = E.dueWrongIds(p.wrongQueue).filter(function (id) {
      return bank.byId[id] && bank.byId[id].portion === p.portion;
    }).length;
    var banners = '';
    if (updateInfo) {
      banners += '<div class="notice">🆕 New version <b>v' + esc(updateInfo.version) + '</b> is available. ' +
        '<button class="btn small" id="dl-update">Download</button></div>';
    }
    if (bankUpdateMsg) banners += '<div class="notice">' + esc(bankUpdateMsg) + '</div>';
    if (p.savedSession) banners += '<div class="notice">▶️ You have a saved quiz: <b>' + esc(p.savedSession.title) +
      '</b> (Question ' + (p.savedSession.idx + 1) + ' of ' + p.savedSession.questionIds.length + '). ' +
      '<button class="btn primary" id="resume-saved">Resume</button> ' +
      '<button class="btn" id="discard-saved">Discard</button></div>';
    if (reminderDue()) {
      banners += '<div class="notice">⏰ <b>Daily quiz is pending!</b> Take today\'s quiz and keep your streak. ' +
        '<button class="btn primary" id="banner-quiz">Start quiz</button></div>';
    }
    main.innerHTML = topbar('Hello' + (p.name ? ', ' + p.name : '') + ' 👋',
      p.portion + ' practice — ' + bankCountsLine()) + banners +
      (countdown != null
        ? '<div class="banner">🗓️ Test date: <b>' + esc(p.testDate) + '</b> — ' +
          (countdown > 0 ? '<span class="gold">' + countdown + ' days left</span>. Practice a little every day!'
            : countdown === 0 ? '<span class="gold">Your test is today!</span> Best of luck 🤲'
            : 'Test date has passed — set a new date in Profile') + '</div>'
        : '<div class="banner">🗓️ Set your <span class="gold">test date</span> to see the countdown and study plan. ' +
          '<button class="btn gold" id="set-date">Set test date</button></div>') +
      '<div class="grid cols4">' +
      statCard('🔥 Streak', streak + ' days', 'practice daily') +
      statCard('📝 Tests taken', prog.tests, p.portion) +
      statCard('🎯 Overall score', prog.overallPercent == null ? '—' : prog.overallPercent + '%', prog.totalQuestions + ' questions attempted') +
      statCard('↩️ Wrong questions due', dueWrong, 'practice again') +
      '</div>' +
      dailyGoalCard(p) +
      smartSuggestionCard(prog, dueWrong, countdown) +
      '<h2 style="margin-top:22px">Today\'s plan — focus: ' + esc(today.focus) + '</h2>' +
      '<div class="card">' + today.tasks.map(function (t, i) {
        return '<div class="switch-row"><span>' + (isPlanDone(today.date, i) ? '✅ ' : '⬜ ') + esc(t.label) + '</span>' +
          '<button class="btn" data-task="' + i + '">Start</button></div>';
      }).join('') + '</div>' +
      '<h2 style="margin-top:22px">Quick start</h2><div class="grid cols3">' +
      quickCard('cbt', '🖥️ CBT Test', 'Like the real test — timer, palette, flag. 50 / 100 questions.') +
      quickCard('quiz', '⚡ Daily Quiz', '10 / 20 questions with instant answers.') +
      quickCard('guess', '🎯 Guess Paper', 'The most repeated questions.') +
      quickCard('papers', '📄 Read Papers', 'Every past paper solved — correct answers highlighted.') +
      quickCard('plan', '🗓️ Study Plan', '7-day schedule, more weak subjects.') +
      quickCard('progress', '📈 Progress', 'Subject-wise score and weak areas.') +
      '</div>' +
      (prog.weak.length ? '<div class="notice">⚠️ Weak subjects: <b>' + esc(prog.weak.join(', ')) +
        '</b> — practice these more. <button class="btn" id="weak-quiz">Weak subject quiz</button></div>' : '');
    bindPortionSwitch(main);
    main.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-go')); });
    });
    main.querySelectorAll('[data-task]').forEach(function (b) {
      b.addEventListener('click', function () { startPlanTask(today, Number(b.getAttribute('data-task'))); });
    });
    var sd = document.getElementById('set-date');
    if (sd) sd.onclick = function () { go('plan'); };
    var bq = document.getElementById('banner-quiz');
    if (bq) bq.onclick = function () { startDailyQuiz(); };
    var wq = document.getElementById('weak-quiz');
    if (wq) wq.onclick = function () { startQuiz(20, prog.weak[0]); };
    var sg = document.getElementById('smart-go');
    if (sg) sg.onclick = function () { runSmartSuggestion(prog, dueWrong, countdown); };
    var rs = document.getElementById('resume-saved');
    if (rs) rs.onclick = resumeSavedSession;
    var ds = document.getElementById('discard-saved');
    if (ds) ds.onclick = function () { delete profile().savedSession; saveDb(true); render(); };
    var dl = document.getElementById('dl-update');
    if (dl) dl.onclick = function () { openExternal(updateInfo.url); };
  }
  function statCard(label, value, sub) {
    return '<div class="card"><div class="muted small">' + esc(label) + '</div>' +
      '<div class="stat-num">' + esc(value) + '</div><div class="muted small">' + esc(sub) + '</div></div>';
  }
  function quickCard(target, title, sub) {
    return '<button class="card" data-go="' + target + '" style="text-align:left;color:var(--text)">' +
      '<h3 style="margin-top:0">' + esc(title) + '</h3><div class="muted">' + esc(sub) + '</div></button>';
  }
  function isPlanDone(date, idx) {
    var p = profile();
    return !!(p.planDone[date] && p.planDone[date].indexOf(idx) >= 0);
  }
  function markPlanDone(date, idx) {
    var p = profile();
    if (!p.planDone[date]) p.planDone[date] = [];
    if (p.planDone[date].indexOf(idx) < 0) p.planDone[date].push(idx);
    saveDb();
  }
  function startPlanTask(day, idx) {
    var task = day.tasks[idx];
    markPlanDone(day.date, idx);
    if (task.kind === 'quiz') startQuiz(task.count || 20, task.subject);
    else if (task.kind === 'cbt') startCbt(50);
    else if (task.kind === 'guess') startGuessTest(50);
    else if (task.kind === 'wrong') startWrongPractice();
    else if (task.kind === 'paper') go('papers');
  }
  function reminderDue() {
    var p = profile();
    if (!p || !p.settings.reminderOn) return false;
    var now = new Date();
    var hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    return hhmm >= (p.settings.reminderTime || '19:00') && p.lastQuizDate !== E.dateKey(now);
  }
  function openExternal(url) {
    if (window.cbtApp && window.cbtApp.openExternal) window.cbtApp.openExternal(url);
    else window.open(url, '_blank');
  }

  /* ---------- CBT / quiz / tests ---------- */
  function renderCbtSetup(main) {
    var p = profile();
    var patternRows = '';
    if (p.portion === 'Junior Clerk') {
      patternRows = E.SUBJECTS.map(function (s) {
        return '<tr><td>' + esc(s) + '</td><td>' + E.JC_PATTERN[s] + '</td><td>' + Math.round(E.JC_PATTERN[s] / 2) + '</td></tr>';
      }).join('');
    } else {
      var counts = E.subjectCounts(bank, p.portion);
      var total = Object.keys(counts).reduce(function (s, k) { return s + counts[k]; }, 0) || 1;
      patternRows = E.SUBJECTS.map(function (s) {
        return '<tr><td>' + esc(s) + '</td><td>' + Math.round(counts[s] / total * 100) + '</td><td>' + Math.round(counts[s] / total * 50) + '</td></tr>';
      }).join('');
    }
    main.innerHTML = topbar('CBT Test', 'Like the real CBT — timer, palette, flag, auto-submit') +
      '<div class="card"><h2>' + esc(p.portion) + ' pattern</h2>' +
      '<table><tr><th>Subject</th><th>In 100 questions</th><th>In 50 questions</th></tr>' + patternRows + '</table>' +
      '<p class="muted">Questions are random every time, from the past-paper bank. ' +
      (p.settings.timer ? 'Timer: 1 minute per question. The test submits automatically when time ends.' : 'Timer is OFF (you can turn it ON in Settings).') +
      ' Keyboard: <span class="kbd">A</span>–<span class="kbd">E</span> answer, <span class="kbd">←</span><span class="kbd">→</span> next/previous, <span class="kbd">F</span> flag.</p>' +
      '<div class="btn-row"><button class="btn primary" id="cbt-50">Start 50-question test</button>' +
      '<button class="btn navy" id="cbt-100">Full 100-question test</button></div></div>';
    bindPortionSwitch(main);
    document.getElementById('cbt-50').onclick = function () { startCbt(50); };
    document.getElementById('cbt-100').onclick = function () { startCbt(100); };
  }
  function renderQuizSetup(main) {
    var p = profile();
    var due = E.dueWrongIds(p.wrongQueue).filter(function (id) {
      return bank.byId[id] && bank.byId[id].portion === p.portion;
    }).length;
    main.innerHTML = topbar('Quiz', 'Short quiz — see right or wrong after every answer') +
      '<div class="grid cols2">' +
      '<div class="card"><h2>⚡ Daily Quiz</h2><p class="muted">Today\'s 20 questions (' + esc(p.portion) + '). New questions daily. Keep your streak.</p>' +
      '<div class="btn-row"><button class="btn primary" id="daily-quiz">Start today\'s quiz</button></div></div>' +
      '<div class="card"><h2>🎲 Random Quiz</h2><p class="muted">10 or 20 questions, mixed subjects.</p>' +
      '<div class="btn-row"><button class="btn" id="quiz-10">10 questions</button><button class="btn" id="quiz-20">20 questions</button></div></div>' +
      '<div class="card"><h2>📚 Subject Quiz</h2><label>Choose subject</label>' +
      '<select id="quiz-subject">' + E.SUBJECTS.map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') + '</select>' +
      '<div class="btn-row"><button class="btn" id="quiz-subject-go">20-question quiz</button></div></div>' +
      '<div class="card"><h2>↩️ Wrong Questions Again</h2><p class="muted">' +
      (due ? due + ' wrong questions are due for practice again.' : 'No wrong questions are due. Wrong answers will appear here.') +
      '</p><div class="btn-row"><button class="btn" id="wrong-go" ' + (due ? '' : 'disabled') + '>Start practice</button></div></div>' +
      '</div>';
    bindPortionSwitch(main);
    document.getElementById('daily-quiz').onclick = startDailyQuiz;
    document.getElementById('quiz-10').onclick = function () { startQuiz(10); };
    document.getElementById('quiz-20').onclick = function () { startQuiz(20); };
    document.getElementById('quiz-subject-go').onclick = function () {
      startQuiz(20, document.getElementById('quiz-subject').value);
    };
    document.getElementById('wrong-go').onclick = startWrongPractice;
  }
  function newSession(kind, title, questions, instant, minutes) {
    var p = profile();
    session = {
      kind: kind, title: title, portion: p.portion, questions: questions,
      answers: questions.map(function () { return null; }),
      flags: questions.map(function () { return false; }),
      revealed: questions.map(function () { return false; }),
      idx: 0, instant: !!instant,
      secondsLeft: (minutes && p.settings.timer) ? minutes * 60 : null,
      timerId: null, startedAt: Date.now()
    };
    go('test');
    if (session.secondsLeft != null) {
      session.timerId = setInterval(function () {
        if (!session) return;
        session.secondsLeft--;
        var el = document.getElementById('timer');
        if (el) {
          el.textContent = fmtTime(session.secondsLeft);
          el.classList.toggle('low', session.secondsLeft <= 60);
        }
        if (session.secondsLeft === 60) toast('⏰ Only 1 minute left!');
        if (session.secondsLeft <= 0) { toast('Time is over — test submitted'); finishSession(true); }
      }, 1000);
    }
  }
  function fmtTime(sec) {
    sec = Math.max(0, sec);
    return String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
  }
  function startCbt(count) {
    var p = profile();
    var composed = E.composeCBT(bank, p.portion, count, Math.random);
    newSession('cbt', 'CBT Test — ' + p.portion + ' (' + composed.questions.length + ' questions)',
      composed.questions, false, count);
  }
  function startQuiz(count, subject) {
    var p = profile();
    var qs = E.pickQuiz(bank, p.portion, count, Math.random, { subject: subject || null });
    newSession('quiz', 'Quiz' + (subject ? ' — ' + subject : '') + ' (' + qs.length + ' questions)', qs, true, null);
  }
  function startDailyQuiz() {
    var p = profile();
    var seedStr = E.dateKey(new Date()) + '|' + p.portion;
    var seed = 0;
    for (var i = 0; i < seedStr.length; i++) seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
    var qs = E.pickQuiz(bank, p.portion, 20, E.mulberry32(seed));
    newSession('daily', 'Daily Quiz — ' + E.dateKey(new Date()), qs, true, null);
  }
  function startGuessTest(count) {
    var p = profile();
    var qs = E.guessTest(bank, p.portion, count, Math.random);
    newSession('guess', 'Guess Paper Test (' + qs.length + ' questions)', qs, false, count);
  }
  function startWrongPractice() {
    var p = profile();
    var due = E.dueWrongIds(p.wrongQueue);
    var qs = E.pickQuiz(bank, p.portion, Math.min(20, Math.max(due.length, 1)), Math.random, { preferIds: due });
    // Keep only due questions if there are enough of them.
    var dueSet = {};
    due.forEach(function (id) { dueSet[id] = 1; });
    var onlyDue = qs.filter(function (q) { return dueSet[q.id]; });
    if (onlyDue.length >= Math.min(due.length, 20)) qs = onlyDue;
    newSession('wrong', 'Wrong Questions Again (' + qs.length + ' questions)', qs, true, null);
  }
  function startPaperTest(paperIndex) {
    var paper = bank.papers[paperIndex];
    var qs = paper.questions.filter(function (q) { return q.usable; });
    profile().portion = paper.portion;
    newSession('paper', 'Paper Test — ' + paper.title, E.shuffle(qs, Math.random), false, qs.length);
  }
  function startBookmarkPractice() {
    var p = profile();
    var qs = p.bookmarks.map(function (id) { return bank.byId[id]; })
      .filter(function (q) { return q && q.usable && q.portion === p.portion; });
    if (!qs.length) { toast('No bookmarks in this portion'); return; }
    newSession('quiz', 'Bookmarks Practice (' + qs.length + ' questions)', E.shuffle(qs, Math.random).slice(0, 50), true, null);
  }

  function saveSessionProgress() {
    if (!session) return;
    profile().savedSession = {
      kind: session.kind, title: session.title, portion: session.portion,
      questionIds: session.questions.map(function (q) { return q.id; }),
      answers: session.answers, flags: session.flags, revealed: session.revealed,
      idx: session.idx, instant: session.instant, secondsLeft: session.secondsLeft
    };
    saveDb(true);
  }
  function resumeSavedSession() {
    var saved = profile().savedSession;
    if (!saved) return;
    var questions = saved.questionIds.map(function (id) { return bank.byId[id]; }).filter(Boolean);
    if (!questions.length) { delete profile().savedSession; saveDb(true); render(); return; }
    session = {
      kind: saved.kind, title: saved.title, portion: saved.portion, questions: questions,
      answers: saved.answers, flags: saved.flags, revealed: saved.revealed || questions.map(function () { return false; }),
      idx: Math.min(saved.idx || 0, questions.length - 1), instant: !!saved.instant,
      secondsLeft: saved.secondsLeft, timerId: null, startedAt: Date.now()
    };
    delete profile().savedSession; saveDb(true);
    go('test');
    if (session.secondsLeft != null) startTimer();
  }
  function startTimer() {
    if (!session || session.timerId) return;
    session.timerId = setInterval(function () {
      if (!session) return;
      session.secondsLeft--;
      var el = document.getElementById('timer');
      if (el) { el.textContent = fmtTime(Math.max(0, session.secondsLeft)); el.classList.toggle('low', session.secondsLeft <= 60); }
      if (session.secondsLeft <= 0) { clearInterval(session.timerId); session.timerId = null; finishTest(true); }
    }, 1000);
  }
  function renderTest(main) {
    if (!session) { go('home'); return; }
    var s = session, q = s.questions[s.idx];
    var answered = s.answers.filter(function (a) { return a != null; }).length;
    var letters = 'ABCDE';
    var revealed = s.instant && s.revealed[s.idx];
    var options = q.options.map(function (opt, i) {
      var cls = 'option';
      if (revealed) {
        if (i === q.answerIndex) cls += ' correct';
        else if (s.answers[s.idx] === i) cls += ' wrong';
      } else if (s.answers[s.idx] === i) cls += ' selected';
      return '<button class="' + cls + '" data-opt="' + i + '"><span class="letter">' + letters[i] +
        '</span><span>' + esc(opt) + '</span></button>';
    }).join('');
    var feedback = '';
    if (revealed) {
      var right = s.answers[s.idx] === q.answerIndex;
      feedback = '<div class="notice" style="' + (right ? 'background:#f0fdf4;color:#166534;border-color:#bbf7d0' : '') + '">' +
        (right ? '✅ <b>Correct!</b> Well done.' : '❌ <b>Wrong.</b> Correct answer: <b>' + letters[q.answerIndex] + '. ' +
          esc(q.options[q.answerIndex]) + '</b>') +
        (q.keyNote ? '<div class="small">Note: ' + esc(q.keyNote) + '</div>' : '') + '</div>';
    }
    var palette = s.questions.map(function (_, i) {
      var cls = (s.answers[i] != null ? 'answered ' : '') + (s.flags[i] ? 'flagged ' : '') + (i === s.idx ? 'current' : '');
      return '<button class="' + cls + '" data-goto="' + i + '" aria-label="Question ' + (i + 1) +
        (s.answers[i] != null ? ', answered' : ', not answered') + (s.flags[i] ? ', flagged' : '') + '">' +
        (i + 1) + (s.flags[i] ? ' ⚑' : '') + '</button>';
    }).join('');
    var last = s.idx >= s.questions.length - 1;
    main.innerHTML =
      '<div class="quiz-screen">' +
      '<div class="quiz-topbar">' +
      '<button class="icon-btn" id="quit-test" aria-label="Back">←</button>' +
      '<div class="quiz-count">Question ' + (s.idx + 1) + ' of ' + s.questions.length + '</div>' +
      (s.secondsLeft != null ? '<div class="timer quiz-timer' + (s.secondsLeft <= 60 ? ' low' : '') + '" id="timer">' + fmtTime(s.secondsLeft) + '</div>' : '<span></span>') +
      '<button class="icon-btn' + (s.flags[s.idx] ? ' flagged-on' : '') + '" id="flag-q" aria-label="Flag for review" title="Flag for review">⚑</button>' +
      '<button class="icon-btn" id="palette-open" aria-label="All questions" title="All questions">▦</button>' +
      '</div>' +
      '<div class="progressbar quiz-progress"><div style="width:' + Math.round((s.idx + 1) / s.questions.length * 100) + '%"></div></div>' +
      '<div class="quiz-scroll" id="quiz-scroll"><div class="card quiz-card">' +
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">' +
      '<div><span class="badge teal">' + esc(q.subject) + '</span> ' +
      (q.topic ? '<span class="badge">' + esc(q.topic) + '</span>' : '') + '</div>' + bookmarkBtn(q.id) + '</div>' +
      '<div class="q-text">' + esc(q.question) + '</div>' +
      '<div class="options">' + options + '</div>' + feedback +
      '<p class="small muted" style="margin-bottom:0">' + esc(s.title) + ' • Answered: ' + answered + '/' + s.questions.length + '</p>' +
      '</div></div>' +
      '<div class="quiz-bottomnav">' +
      '<button class="btn quiz-prev" id="prev-q" ' + (s.idx === 0 ? 'disabled' : '') + '>← Previous</button>' +
      (last ? '<button class="btn gold quiz-next" id="finish-q">Submit ✓</button>'
            : '<button class="btn primary quiz-next" id="next-q">Next →</button>') +
      '</div>' +
      '<div class="sheet-overlay" id="palette-sheet" hidden><div class="bottom-sheet" role="dialog" aria-label="All questions">' +
      '<div class="sheet-head"><h3 style="margin:0">All questions</h3>' +
      '<button class="icon-btn" id="palette-close" aria-label="Close">✕</button></div>' +
      '<div class="palette">' + palette + '</div>' +
      '<p class="small muted">Teal = answered • ⚑ = flagged • Tap a number to jump.</p>' +
      '<button class="btn gold" id="submit-test" style="width:100%">Submit (' + answered + '/' + s.questions.length + ')</button>' +
      '</div></div>' +
      '<div class="sheet-overlay" id="quit-dialog" hidden><div class="bottom-sheet quit-sheet" role="alertdialog" aria-label="Quit quiz">' +
      '<h3 style="margin-top:0">Quit quiz?</h3><p class="muted">Your progress will be saved.</p>' +
      '<div class="btn-row"><button class="btn primary" id="quit-resume">Resume</button>' +
      '<button class="btn danger" id="quit-confirm">Quit</button></div>' +
      '</div></div></div>';
    bindBookmarks(main);
    main.querySelectorAll('[data-opt]').forEach(function (b) {
      b.addEventListener('click', function () { chooseOption(Number(b.getAttribute('data-opt'))); });
    });
    main.querySelectorAll('[data-goto]').forEach(function (b) {
      b.addEventListener('click', function () { session.idx = Number(b.getAttribute('data-goto')); render(); });
    });
    var prev = document.getElementById('prev-q');
    if (prev) prev.onclick = function () { if (session.idx > 0) { session.idx--; render(); } };
    var next = document.getElementById('next-q');
    if (next) next.onclick = function () { if (session.idx < session.questions.length - 1) { session.idx++; render(); } };
    var fin = document.getElementById('finish-q');
    if (fin) fin.onclick = function () { confirmFinish(); };
    document.getElementById('flag-q').onclick = function () {
      session.flags[session.idx] = !session.flags[session.idx]; render();
    };
    document.getElementById('submit-test').onclick = confirmFinish;
    var sheet = document.getElementById('palette-sheet');
    document.getElementById('palette-open').onclick = function () { sheet.hidden = false; };
    document.getElementById('palette-close').onclick = function () { sheet.hidden = true; };
    sheet.addEventListener('click', function (ev) { if (ev.target === sheet) sheet.hidden = true; });
    var quitDialog = document.getElementById('quit-dialog');
    document.getElementById('quit-test').onclick = function () { quitDialog.hidden = false; };
    document.getElementById('quit-resume').onclick = function () { quitDialog.hidden = true; };
    document.getElementById('quit-confirm').onclick = function () {
      saveSessionProgress();
      if (session.timerId) clearInterval(session.timerId);
      session = null; go('home'); toast('Quiz saved — resume it from Home.');
    };
    var scroll = document.getElementById('quiz-scroll'), touchX = null, touchY = null;
    scroll.addEventListener('touchstart', function (ev) {
      touchX = ev.changedTouches[0].clientX; touchY = ev.changedTouches[0].clientY;
    }, { passive: true });
    scroll.addEventListener('touchend', function (ev) {
      if (touchX === null) return;
      var dx = ev.changedTouches[0].clientX - touchX;
      var dy = ev.changedTouches[0].clientY - touchY;
      touchX = null;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      if (dx < 0 && session.idx < session.questions.length - 1) { session.idx++; render(); }
      else if (dx > 0 && session.idx > 0) { session.idx--; render(); }
    }, { passive: true });
  }
  function chooseOption(i) {
    if (!session) return;
    var s = session, q = s.questions[s.idx];
    if (s.instant && s.revealed[s.idx]) return; // quiz: answer locked
    s.answers[s.idx] = i;
    if (s.instant) {
      s.revealed[s.idx] = true;
      beep(i === q.answerIndex ? 'good' : 'bad');
    } else beep('click');
    render();
  }
  function confirmFinish() {
    var s = session;
    var left = s.answers.filter(function (a) { return a == null; }).length;
    var flagged = s.flags.filter(Boolean).length;
    var msg = 'Submit the test?';
    if (left) msg += '\n' + left + ' questions are unanswered.';
    if (flagged) msg += '\n' + flagged + ' questions are flagged.';
    if (confirm(msg)) finishSession(false);
  }
  function finishSession(auto) {
    if (!session) return;
    var s = session;
    if (s.timerId) clearInterval(s.timerId);
    var score = E.scoreTest(s.questions, s.answers);
    var p = profile();
    var today = E.dateKey(new Date());
    // History + wrong-question spaced repetition.
    delete p.savedSession;
    p.history.push({
      date: today, portion: s.portion, kind: s.kind, title: s.title,
      total: score.total, correct: score.correct, percent: score.percent,
      bySubject: score.bySubject, byTopic: score.byTopic, attempted: score.attempted, skipped: score.skipped, autoSubmitted: !!auto,
      seconds: Math.round((Date.now() - s.startedAt) / 1000)
    });
    s.questions.forEach(function (q, i) {
      if (s.answers[i] === q.answerIndex) p.wrongQueue = E.queueCorrect(p.wrongQueue, q.id, new Date());
      else p.wrongQueue = E.queueWrong(p.wrongQueue, q.id, new Date());
    });
    if (s.kind === 'quiz' || s.kind === 'daily' || s.kind === 'wrong') p.lastQuizDate = today;
    touchActivity();
    enqueue({ type: 'result', kind: s.kind, percent: score.percent });
    saveDb(true);
    lastResult = { kind: s.kind, title: s.title, portion: s.portion, questions: s.questions, answers: s.answers, score: score, auto: !!auto, seconds: Math.round((Date.now() - s.startedAt) / 1000) }; reviewFilter = 'wrong';
    session = null;
    beep(score.percent >= 50 ? 'good' : 'bad');
    go('result');
    syncCloudQuiet();
  }
  function renderResult(main) {
    if (!lastResult) { go('home'); return; }
    var r = lastResult, sc = r.score, sum = E.resultSummary(sc, r.seconds);
    var msg = sc.percent >= 80 ? 'Excellent work 🌟' : sc.percent >= 60 ? 'Good! Keep working 💪'
      : sc.percent >= 40 ? 'Okay, keep practicing 📚' : 'Do not give up — review wrong questions and try again 🌱';
    var circumference = 2 * Math.PI * 54;
    var ring = '<div class="score-ring" role="img" aria-label="Score ' + sc.percent + ' percent">' +
      '<svg viewBox="0 0 128 128" width="150" height="150" aria-hidden="true">' +
      '<circle cx="64" cy="64" r="54" class="ring-bg"></circle>' +
      '<circle cx="64" cy="64" r="54" class="ring-fg" stroke-dasharray="' + circumference.toFixed(1) +
      '" stroke-dashoffset="' + (circumference * (1 - sc.percent / 100)).toFixed(1) + '"></circle></svg>' +
      '<div class="ring-text"><b>' + sc.percent + '%</b><span>' + sc.correct + ' / ' + sc.total + '</span></div></div>';
    var subjectRows = Object.keys(sc.bySubject).map(function (s) {
      var b = sc.bySubject[s];
      return '<div class="bar-row"><span>' + esc(s) + '</span><div class="bar"><div class="' +
        (b.percent < 50 ? 'weak' : b.percent < 75 ? 'mid' : '') + '" style="width:' + b.percent + '%"></div></div>' +
        '<b>' + b.correct + '/' + b.total + ' (' + b.percent + '%)</b></div>';
    }).join('');
    var reviewItems = r.questions.map(function (q, i) {
      return { q: q, choice: r.answers[i], n: i + 1, wrong: r.answers[i] !== q.answerIndex };
    }).filter(function (x) { return reviewFilter === 'all' || x.wrong; });
    var reviewHtml = reviewItems.length ? reviewItems.map(function (x) {
      return questionCard(x.q, { showAnswer: true, choice: x.choice, number: x.n,
        badge: ' <span class="badge ' + (x.wrong ? 'bad' : 'good') + '">' +
          (x.choice == null ? 'Skipped' : x.wrong ? 'Wrong' : 'Correct') + '</span>' });
    }).join('') : '<div class="card">🎉 No wrong questions — perfect!</div>';
    main.innerHTML = topbar('Result — ' + r.title, msg + (r.auto ? ' (auto-submitted when time ended)' : '')) +
      '<div class="card result-hero">' + ring + '<div class="grid cols3 result-stats">' +
      statCard('✅ Correct', sum.correct, 'questions') +
      statCard('❌ Wrong', sum.wrong, 'answered wrong') +
      statCard('⏭️ Skipped', sum.skipped, 'not answered') +
      statCard('🎯 Accuracy', sum.accuracy + '%', 'of answered questions') +
      statCard('⏱️ Time taken', fmtTime(sum.seconds), r.auto ? 'time ended' : 'this test') +
      statCard('✍️ Attempted', sum.attempted, 'of ' + sum.total + ' total') +
      '</div></div>' +
      '<div class="card" style="margin-top:16px"><h2>Subject-wise result</h2>' + subjectRows + '</div>' +
      '<div class="btn-row">' +
      (sc.wrong.length ? '<button class="btn primary" id="practice-wrong">↩️ Retry wrong only (' + sc.wrong.length + ')</button>' : '') +
      '<button class="btn" id="again">Take test again</button>' +
      '<button class="btn" id="share-result">📤 Share result</button>' +
      '<button class="btn navy" id="go-home">Home</button></div>' +
      '<h2 style="margin-top:24px">Review answers</h2>' +
      '<div class="chip-row" role="group" aria-label="Review filter">' +
      '<button class="chip' + (reviewFilter === 'wrong' ? ' active' : '') + '" data-review="wrong">Wrong & skipped</button>' +
      '<button class="chip' + (reviewFilter === 'all' ? ' active' : '') + '" data-review="all">All questions</button></div>' +
      reviewHtml;
    bindPortionSwitch(main);
    bindBookmarks(main);
    main.querySelectorAll('[data-review]').forEach(function (b) {
      b.addEventListener('click', function () { reviewFilter = b.getAttribute('data-review'); render(); });
    });
    var pw = document.getElementById('practice-wrong');
    if (pw) pw.onclick = function () {
      var qs = sc.wrong.map(function (w) { return w.question; });
      newSession('wrong', 'Wrong Question Practice (' + qs.length + ')', qs, true, null);
    };
    document.getElementById('again').onclick = function () {
      if (r.kind === 'cbt') startCbt(r.questions.length);
      else if (r.kind === 'guess') startGuessTest(r.questions.length);
      else if (r.kind === 'daily') startDailyQuiz();
      else startQuiz(Math.min(20, r.questions.length));
    };
    document.getElementById('share-result').onclick = function () {
      var text = 'Test Yourself — ' + r.title + '\nScore: ' + sc.correct + '/' + sc.total +
        ' (' + sc.percent + '%) • Correct ' + sum.correct + ', Wrong ' + sum.wrong +
        ', Skipped ' + sum.skipped + '\nPractice Junior Clerk + Constable past papers offline.';
      if (navigator.share) navigator.share({ title: 'Test Yourself result', text: text }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('Result copied — paste it anywhere to share 📤'); });
      else toast(text);
    };
    document.getElementById('go-home').onclick = function () { go('home'); };
  }

  /* ---------- read papers ---------- */
  function paperStatus(p, paper) {
    var best = null;
    (p.history || []).forEach(function (h) {
      if (h.title && h.title.indexOf(paper.title) >= 0 && (best === null || h.percent > best)) best = h.percent;
    });
    return best === null ? { label: 'New', cls: 'gold', done: false }
      : { label: 'Done • ' + best + '%', cls: 'good', done: true };
  }
  function renderPapers(main) {
    var p = profile();
    var papers = E.portionPapers(bank, p.portion);
    var q = paperFilter.q.trim().toLowerCase();
    var shown = papers.filter(function (paper) {
      var st = paperStatus(p, paper);
      if (paperFilter.status === 'New' && st.done) return false;
      if (paperFilter.status === 'Done' && !st.done) return false;
      return !q || (paper.title + ' ' + (paper.note || '')).toLowerCase().indexOf(q) >= 0;
    });
    var chips = ['All', 'New', 'Done'].map(function (f) {
      return '<button class="chip' + (paperFilter.status === f ? ' active' : '') + '" data-pfilter="' + f + '">' + f + '</button>';
    }).join('');
    main.innerHTML = topbar('Papers', p.portion + ' — ' + papers.length + ' past papers, solved with correct answers highlighted') +
      '<div class="searchbar"><input id="paper-search" type="search" placeholder="Search papers by name or year…" value="' + esc(paperFilter.q) + '" aria-label="Search papers"></div>' +
      '<div class="chip-row" role="group" aria-label="Filter papers">' + chips +
      '<span class="small muted">' + shown.length + ' shown</span></div>' +
      (shown.length ? shown.map(function (paper) {
        var st = paperStatus(p, paper);
        return '<button class="list-item paper-card" data-paper="' + paper.index + '"><span><b>' + esc(paper.title) + '</b>' +
          (paper.note ? '<div class="small muted">' + esc(paper.note) + '</div>' : '') +
          '<div class="small muted">' + esc(p.portion) + '</div></span>' +
          '<span class="paper-badges"><span class="badge ' + st.cls + '">' + st.label + '</span>' +
          '<span class="badge teal">' + paper.questions.length + ' questions</span></span></button>';
      }).join('')
      : '<div class="empty-state"><div class="empty-icon">📄</div><h3>No papers found</h3>' +
        '<p class="muted">Try a different search or filter.</p>' +
        '<button class="btn primary" id="paper-clear">Clear search</button></div>');
    bindPortionSwitch(main);
    var search = document.getElementById('paper-search');
    search.addEventListener('input', function () {
      paperFilter.q = search.value;
      var pos = search.selectionStart; render();
      var again = document.getElementById('paper-search');
      if (again) { again.focus(); again.setSelectionRange(pos, pos); }
    });
    main.querySelectorAll('[data-pfilter]').forEach(function (b) {
      b.addEventListener('click', function () { paperFilter.status = b.getAttribute('data-pfilter'); render(); });
    });
    var clear = document.getElementById('paper-clear');
    if (clear) clear.onclick = function () { paperFilter = { q: '', status: 'All' }; render(); };
    main.querySelectorAll('[data-paper]').forEach(function (b) {
      b.addEventListener('click', function () { openPaper = Number(b.getAttribute('data-paper')); go('paperRead'); });
    });
  }
  function renderPaperRead(main) {
    var paper = bank.papers[openPaper];
    if (!paper) { go('papers'); return; }
    main.innerHTML = topbar(paper.title, paper.questions.length + ' questions • correct answers in green • tap ★ to bookmark') +
      '<div class="btn-row" style="margin:0 0 16px"><button class="btn" id="back-papers">← All papers</button>' +
      '<button class="btn primary" id="paper-test">🖥️ Take this paper test</button></div>' +
      paper.questions.map(function (q, i) {
        return questionCard(q, { showAnswer: true, number: q.number || i + 1 });
      }).join('') +
      '<div class="btn-row"><button class="btn primary" id="paper-test-2">🖥️ Take this paper test</button></div>';
    bindPortionSwitch(main);
    bindBookmarks(main);
    document.getElementById('back-papers').onclick = function () { go('papers'); };
    document.getElementById('paper-test').onclick = function () { startPaperTest(paper.index); };
    document.getElementById('paper-test-2').onclick = function () { startPaperTest(paper.index); };
  }

  /* ---------- guess paper ---------- */
  function renderGuess(main) {
    var p = profile();
    var guess = E.guessPaper(bank, p.portion, 60);
    var tabs = ['All'].concat(E.SUBJECTS).map(function (s) {
      return '<button class="btn' + (guessSubject === s ? ' navy' : '') + '" data-gsubject="' + esc(s) + '">' + esc(s) + '</button>';
    }).join(' ');
    var items;
    if (guessSubject === 'All') items = guess.all.slice(0, 80);
    else items = guess.bySubject[guessSubject] || [];
    main.innerHTML = topbar('Guess Paper', p.portion + ' — most repeated questions first') +
      '<div class="notice">🎯 These questions repeat in past papers — learn them well. ' +
      '<b>' + guess.repeated.length + ' questions</b> repeat in more than one paper. ' +
      'Note: the large collection overlaps smaller papers, so repeats include that overlap.</div>' +
      '<div class="btn-row" style="margin:0 0 14px"><button class="btn primary" id="guess-test-20">Guess test 20 questions</button>' +
      '<button class="btn navy" id="guess-test-50">Guess test 50 questions</button></div>' +
      '<div class="btn-row" style="margin:0 0 16px">' + tabs + '</div>' +
      (items.length ? items.map(function (item, i) {
        return questionCard(item.question, { showAnswer: true, number: i + 1,
          badge: ' <span class="badge gold">×' + item.count + ' papers</span>' });
      }).join('') : '<div class="card">No questions found in this subject.</div>');
    bindPortionSwitch(main);
    bindBookmarks(main);
    main.querySelectorAll('[data-gsubject]').forEach(function (b) {
      b.addEventListener('click', function () { guessSubject = b.getAttribute('data-gsubject'); render(); });
    });
    document.getElementById('guess-test-20').onclick = function () { startGuessTest(20); };
    document.getElementById('guess-test-50').onclick = function () { startGuessTest(50); };
  }

  /* ---------- study plan ---------- */
  function renderPlan(main) {
    var p = profile();
    var prog = E.progressCalc(p.history, p.portion);
    var due = E.dueWrongIds(p.wrongQueue).length;
    var plan = E.studyPlan({ weakSubjects: prog.weak, wrongDue: due, testDate: p.testDate });
    main.innerHTML = topbar('Study Plan', 'Daily schedule — weak subjects repeat more') +
      '<div class="card"><h2>🗓️ Test date</h2>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">' +
      '<div style="flex:1;min-width:200px"><label>Choose your test date</label>' +
      '<input type="date" id="test-date" value="' + esc(p.testDate || '') + '"></div>' +
      '<button class="btn primary" id="save-date">Save</button></div>' +
      (plan.countdown != null
        ? '<p style="margin-bottom:0">⏳ <b>' + (plan.countdown >= 0 ? plan.countdown + ' days left' : 'date has passed') + '</b> — ' +
          (plan.countdown > 30 ? 'you have time. Follow the daily plan.' : plan.countdown > 7 ? 'focus more on guess paper and CBT tests.' : 'revision only: guess paper, wrong questions, daily CBT.') + '</p>'
        : '<p class="muted" style="margin-bottom:0">Set a date to start the countdown.</p>') +
      (prog.weak.length ? '<p>⚠️ Weak subjects: <b>' + esc(prog.weak.join(', ')) + '</b> — these will appear more in your plan.</p>'
        : '<p class="muted">No weak-subject data yet — take some tests to make the plan smarter.</p>') +
      '</div>' +
      plan.days.map(function (day) {
        return '<div class="card" style="margin-top:14px"><h3 style="margin-top:0">' +
          (day.isToday ? '📌 Today — ' : '') + esc(day.date) + ' • Focus: ' + esc(day.focus) + '</h3>' +
          day.tasks.map(function (t, i) {
            var done = isPlanDone(day.date, i);
            return '<div class="switch-row"><span>' + (done ? '✅ ' : '⬜ ') + esc(t.label) + '</span>' +
              (day.isToday ? '<button class="btn" data-day-task="' + i + '">Start</button>' : '') + '</div>';
          }).join('') + '</div>';
      }).join('');
    bindPortionSwitch(main);
    document.getElementById('save-date').onclick = function () {
      p.testDate = document.getElementById('test-date').value;
      enqueue({ type: 'test-date' });
      saveDb(true); render();
      toast(p.testDate ? 'Test date saved — countdown started!' : 'Test date removed');
    };
    main.querySelectorAll('[data-day-task]').forEach(function (b) {
      b.addEventListener('click', function () { startPlanTask(plan.days[0], Number(b.getAttribute('data-day-task'))); });
    });
  }

  /* ---------- progress ---------- */
  function renderProgress(main) {
    var p = profile();
    var prog = E.progressCalc(p.history, p.portion);
    var streak = E.streakCalc(p.activity, new Date());
    var topics = E.topicProgress(p.history, p.portion);
    var schedule = E.mistakeSchedule(p.wrongQueue, new Date());
    var subjectRows = E.SUBJECTS.map(function (s) {
      var b = prog.subjects[s];
      if (!b.total) return '<div class="bar-row"><span>' + esc(s) + '</span><div class="bar"></div><span class="muted">not yet</span></div>';
      return '<div class="bar-row"><span>' + esc(s) + '</span><div class="bar"><div class="' +
        (b.percent < 50 ? 'weak' : b.percent < 75 ? 'mid' : '') + '" style="width:' + b.percent + '%"></div></div>' +
        '<b>' + b.percent + '%</b></div><div class="small muted bar-note">' + b.correct + '/' + b.total + ' correct</div>';
    }).join('');
    var series = E.scoreSeries(p.history, p.portion, 14);
    var chart;
    if (series.length) {
      var w = 640, h = 190, pad = 34;
      var pts = series.map(function (d, i) {
        var x = series.length === 1 ? w / 2 : pad + i * (w - pad * 2) / (series.length - 1);
        var y = h - 28 - (d.percent / 100) * (h - 58);
        return { x: x, y: y, d: d };
      });
      chart = '<svg class="line-chart" viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="Score over time chart">' +
        [0, 50, 100].map(function (v) {
          var y = h - 28 - (v / 100) * (h - 58);
          return '<line x1="' + pad + '" y1="' + y + '" x2="' + (w - pad) + '" y2="' + y + '" class="chart-grid"></line>' +
            '<text x="4" y="' + (y + 4) + '" class="chart-label">' + v + '%</text>';
        }).join('') +
        (pts.length > 1 ? '<polyline points="' + pts.map(function (pt) { return pt.x.toFixed(1) + ',' + pt.y.toFixed(1); }).join(' ') + '" class="chart-line"></polyline>' : '') +
        pts.map(function (pt) {
          return '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="5" class="chart-dot"><title>' +
            esc(pt.d.date) + ': ' + pt.d.percent + '%</title></circle>' +
            '<text x="' + pt.x.toFixed(1) + '" y="' + (pt.y - 10) + '" text-anchor="middle" class="chart-label">' + pt.d.percent + '%</text>';
        }).join('') + '</svg>' +
        '<p class="small muted">Last ' + series.length + ' tests in ' + esc(p.portion) + '. Higher is better.</p>';
    } else chart = '<p class="muted">No test taken yet — take your first CBT test or quiz.</p>';
    var calendar = E.streakCalendar(p.activity, new Date(), 28).map(function (d) {
      return '<div class="cal-day' + (d.active ? ' active' : '') + (d.isToday ? ' today' : '') +
        '" title="' + esc(d.date) + (d.active ? ' — practiced' : '') + '" aria-label="' + esc(d.date) + '">' + d.day + '</div>';
    }).join('');
    var weakTopics = topics.weak.length
      ? topics.weak.slice(0, 8).map(function (x) {
          return '<div class="bar-row"><span>' + esc(x.name) + '</span><div class="bar"><div class="weak" style="width:' +
            x.percent + '%"></div></div><b>' + x.correct + '/' + x.total + ' (' + x.percent + '%)</b></div>';
        }).join('')
      : '<p class="muted">No weak topic yet. Topics appear after a few tests (new results save topic scores).</p>';
    var historyRows = p.history.slice().reverse().slice(0, 30).map(function (h) {
      return '<tr><td>' + esc(h.date) + '</td><td>' + esc(h.portion) + '</td><td>' + esc(h.title || h.kind) +
        '</td><td><b>' + h.correct + '/' + h.total + '</b></td><td>' +
        '<span class="badge ' + (h.percent >= 60 ? 'good' : h.percent >= 40 ? 'gold' : 'bad') + '">' + h.percent + '%</span></td></tr>';
    }).join('');
    main.innerHTML = topbar('Progress', p.portion + ' — score, subjects, weak topics, streak') +
      '<div class="grid cols4">' +
      statCard('🔥 Streak', streak + ' days', 'daily practice') +
      statCard('📝 Total tests', prog.tests, prog.totalQuestions + ' questions') +
      statCard('🎯 Accuracy', prog.overallPercent == null ? '—' : prog.overallPercent + '%', 'all tests together') +
      statCard('🏆 Best score', prog.bestPercent == null ? '—' : prog.bestPercent + '%', 'last: ' + (prog.lastPercent == null ? '—' : prog.lastPercent + '%')) +
      '</div>' + dailyGoalCard(p) +
      '<div class="card" style="margin-top:16px"><h2>Score over time</h2>' + chart + '</div>' +
      '<div class="card" style="margin-top:16px"><h2>Subject-wise score</h2>' + subjectRows +
      (prog.weak.length ? '<div class="notice">⚠️ Weak subjects: <b>' + esc(prog.weak.join(', ')) + '</b> — take more quizzes in these subjects.</div>' : '') +
      (prog.strong.length ? '<p>💪 Strong subjects: <b>' + esc(prog.strong.join(', ')) + '</b></p>' : '') + '</div>' +
      '<div class="card" style="margin-top:16px"><h2>Weak topics</h2>' + weakTopics + '</div>' +
      '<div class="grid cols2" style="margin-top:16px">' +
      '<div class="card"><h2>🔥 Streak calendar</h2><div class="cal-grid">' + calendar + '</div>' +
      '<p class="small muted">Teal day = you practiced. Last 28 days.</p></div>' +
      '<div class="card"><h2>↩️ Mistake bank</h2>' +
      '<p><b>' + schedule.dueToday + '</b> due today • <b>' + schedule.dueTomorrow + '</b> tomorrow • <b>' +
      schedule.dueThisWeek + '</b> later this week • <b>' + schedule.total + '</b> total saved</p>' +
      schedule.boxes.map(function (b) {
        return '<div class="bar-row"><span>Review in ' + b.days + ' day' + (b.days > 1 ? 's' : '') + '</span>' +
          '<div class="bar"><div style="width:' + (schedule.total ? Math.round(b.count / schedule.total * 100) : 0) + '%"></div></div><b>' + b.count + '</b></div>';
      }).join('') +
      '<p class="small muted">Wrong questions return after 1, 3, 7, then 14 days. Answer correctly each time to clear them.</p>' +
      (schedule.dueToday ? '<button class="btn primary" id="mistake-practice">Practice due mistakes now</button>' : '') +
      '</div></div>' +
      '<div class="card" style="margin-top:16px"><h2>History</h2>' +
      (historyRows ? '<div class="table-wrap"><table><tr><th>Date</th><th>Portion</th><th>Test</th><th>Score</th><th>%</th></tr>' + historyRows + '</table></div>'
        : '<p class="muted">History is empty.</p>') + '</div>';
    bindPortionSwitch(main);
    var mp = document.getElementById('mistake-practice');
    if (mp) mp.onclick = startWrongPractice;
  }

  /* ---------- bookmarks & search ---------- */
  function renderBookmarks(main) {
    var p = profile();
    var items = p.bookmarks.map(function (id) { return bank.byId[id]; }).filter(Boolean);
    var inPortion = items.filter(function (q) { return q.portion === p.portion; });
    main.innerHTML = topbar('Bookmarks ★', items.length + ' questions saved') +
      (inPortion.length ? '<div class="btn-row" style="margin:0 0 16px"><button class="btn primary" id="bm-practice">▶️ ' +
        esc(p.portion) + ' bookmarks — practice (' + inPortion.length + ')</button></div>' : '') +
      (items.length ? items.map(function (q, i) {
        return questionCard(q, { showAnswer: true, number: i + 1, badge: ' <span class="badge">' + esc(q.portion) + '</span>' });
      }).join('') : '<div class="card">No bookmarks yet. Tap ☆ on any question to save it here.</div>');
    bindPortionSwitch(main);
    bindBookmarks(main);
    var bp = document.getElementById('bm-practice');
    if (bp) bp.onclick = startBookmarkPractice;
  }
  function renderSearch(main) {
    var p = profile();
    var results = searchState.q ? E.searchBank(bank, searchState.both ? null : p.portion, searchState.q, 60) : [];
    main.innerHTML = topbar('Search 🔍', 'Search the full question bank') +
      '<div class="card"><label>Type a question or topic (for example: Khyber, shortcut, Quran)</label>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap"><input id="search-input" style="flex:1;min-width:220px" placeholder="Search..." value="' + esc(searchState.q) + '">' +
      '<button class="btn primary" id="search-go">Search</button></div>' +
      '<label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" id="search-both" style="width:auto" ' +
      (searchState.both ? 'checked' : '') + '> Search both portions (Junior Clerk + Constable)</label></div>' +
      (searchState.q ? '<h2 style="margin-top:18px">' + results.length + ' questions found</h2>' +
        (results.length ? results.map(function (q, i) {
          return questionCard(q, { showAnswer: true, number: i + 1, badge: ' <span class="badge">' + esc(q.portion) + '</span>' });
        }).join('') : '<div class="card">Nothing found — try another word.</div>') : '');
    bindPortionSwitch(main);
    bindBookmarks(main);
    function doSearch() {
      searchState.q = document.getElementById('search-input').value.trim();
      searchState.both = document.getElementById('search-both').checked;
      render();
    }
    document.getElementById('search-go').onclick = doSearch;
    document.getElementById('search-input').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doSearch();
    });
  }

  /* ---------- profile / account / cloud ---------- */
  function renderProfile(main) {
    var p = profile();
    var cloud = db.cloud || {};
    var cloudOn = window.CbtCloud && CbtCloud.isConfigured(cloud);
    var pending = E.pendingSync(db.syncQueue).length;
    main.innerHTML = topbar('Profile', p.guest ? 'Guest mode — progress stays on this device' : p.email) +
      '<div class="card"><h2>👤 My information</h2>' +
      '<label>Name</label><input id="profile-name" value="' + esc(p.name || '') + '" placeholder="Your name">' +
      '<label>Default portion</label><select id="profile-portion">' +
      E.PORTIONS.map(function (portion) {
        return '<option' + (p.portion === portion ? ' selected' : '') + '>' + esc(portion) + '</option>';
      }).join('') + '</select>' +
      '<label>Test date</label><input type="date" id="profile-date" value="' + esc(p.testDate || '') + '">' +
      '<div class="btn-row"><button class="btn primary" id="profile-save">Save</button>' +
      '<button class="btn" id="logout">Logout</button></div></div>' +

      '<div class="card" style="margin-top:16px"><h2>More</h2><div class="btn-row" style="margin-top:0">' +
      '<button class="btn" data-more="plan">🗓️ Study Plan</button>' +
      '<button class="btn" data-more="bookmarks">★ Bookmarks</button>' +
      '<button class="btn" data-more="search">🔍 Search</button>' +
      '<button class="btn" data-more="guess">🎯 Guess Paper</button>' +
      '<button class="btn" data-more="downloads">⬇️ Offline & Downloads</button>' +
      '<button class="btn" data-more="settings">⚙️ Settings</button>' +
      '<button class="btn" data-more="help">❓ Help / Guide</button></div></div>' +
      '<div class="card" style="margin-top:16px"><h2>☁️ Cloud Sync ' +
      (cloudOn ? '<span class="badge good">ON</span>' : '<span class="badge gold">OFF — setup needed</span>') + '</h2>' +
      '<p class="muted">' + esc(window.CbtCloud ? CbtCloud.ACTIVATION_NOTE : '') + '</p>' +
      '<p class="small muted">Sync queue has <b>' + pending + '</b> changes ready. They will sync when cloud is ON. ' +
      'Use the same email on other devices to sync.</p>' +
      '<label>Supabase Project URL</label><input id="cloud-url" placeholder="https://xxxx.supabase.co" value="' + esc(cloud.url || '') + '">' +
      '<label>Supabase anon public key</label><input id="cloud-key" placeholder="eyJ..." value="' + esc(cloud.anonKey || '') + '">' +
      '<div class="btn-row"><button class="btn primary" id="cloud-save">Save cloud settings</button>' +
      '<button class="btn" id="cloud-push" ' + (cloudOn && !p.guest ? '' : 'disabled') + '>⬆️ Sync now (upload)</button>' +
      '<button class="btn" id="cloud-pull" ' + (cloudOn && !p.guest ? '' : 'disabled') + '>⬇️ Download from cloud</button></div>' +
      '<div id="cloud-msg"></div>' +
      '<details style="margin-top:12px"><summary><b>Cloud setup steps (free, 5 minutes)</b></summary>' +
      '<ol><li>Create a free account and a new project on supabase.com.</li>' +
      '<li>Create the <code>numi_progress</code> table in SQL Editor.</li>' +
      '<li>Copy the <b>Project URL</b> and <b>anon public key</b> from Project Settings → API.</li>' +
      '<li>Paste both above and save — sync will turn ON.</li></ol></details></div>' +

      '<div class="card" style="margin-top:16px"><h2>💾 Backup (export / import)</h2>' +
      '<p class="muted">Save all progress in one file, or restore it from a backup file.</p>' +
      '<div class="btn-row"><button class="btn" id="export-btn">⬇️ Export backup</button>' +
      '<button class="btn" id="import-btn">⬆️ Import backup</button></div></div>' +

      '<div class="card" style="margin-top:16px"><h2>⚠️ Account delete</h2>' +
      '<p class="muted">Your account and all progress on this device will be deleted. This cannot be undone.</p>' +
      '<button class="btn danger" id="delete-account">Delete my account</button></div>';
    bindPortionSwitch(main);
    main.querySelectorAll('[data-more]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-more')); });
    });
    document.getElementById('profile-save').onclick = function () {
      p.name = document.getElementById('profile-name').value.trim();
      p.portion = document.getElementById('profile-portion').value;
      p.testDate = document.getElementById('profile-date').value;
      if (!p.guest && db.accounts[p.email]) db.accounts[p.email].name = p.name;
      enqueue({ type: 'profile' });
      saveDb(true); render(); toast('Profile saved ✓');
    };
    document.getElementById('logout').onclick = function () {
      db.sessionKey = null; saveDb(true); screen = 'home'; render();
    };
    document.getElementById('cloud-save').onclick = function () {
      db.cloud = {
        provider: 'supabase',
        url: document.getElementById('cloud-url').value.trim(),
        anonKey: document.getElementById('cloud-key').value.trim()
      };
      saveDb(true); render();
      toast(CbtCloud.isConfigured(db.cloud) ? 'Cloud settings saved — sync ON ☁️' : 'Settings saved, but URL/key is incomplete');
    };
    var pushBtn = document.getElementById('cloud-push');
    if (pushBtn) pushBtn.onclick = function () { syncCloud(true); };
    var pullBtn = document.getElementById('cloud-pull');
    if (pullBtn) pullBtn.onclick = function () {
      var adapter = CbtCloud.createAdapter(db.cloud);
      if (!adapter) return;
      adapter.pull(p.email).then(function (row) {
        if (!row || !row.data) { toast('No cloud data found for this account'); return; }
        if (!confirm('Cloud progress will replace progress on this device. Continue?')) return;
        db.profiles[db.sessionKey] = Object.assign(defaultProfile(p.name, p.email, false), row.data);
        saveDb(true); render(); toast('Progress downloaded from cloud ✓');
      }).catch(function (e) { toast('Cloud error: ' + e.message); });
    };
    document.getElementById('export-btn').onclick = exportBackup;
    document.getElementById('import-btn').onclick = importBackup;
    document.getElementById('delete-account').onclick = function () {
      if (!confirm('Delete for sure? All progress will be removed.')) return;
      if (!p.guest) delete db.accounts[p.email];
      delete db.profiles[db.sessionKey];
      db.sessionKey = null;
      saveDb(true); screen = 'home'; render();
      toast('Account deleted');
    };
  }
  function exportBackup() {
    if (window.cbtData && window.cbtData.exportData) {
      window.cbtData.exportData().then(function (ok) {
        toast(ok ? 'Backup file saved ✓' : 'Export cancelled');
      });
      return;
    }
    var blob = new Blob([JSON.stringify({ app: 'Test Yourself', exportedAt: new Date().toISOString(), data: db }, null, 2)],
      { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'numicbt-progress-backup.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function importBackup() {
    if (window.cbtData && window.cbtData.importData) {
      window.cbtData.importData().then(function (res) {
        if (res && res.ok) { toast('Backup imported — please restart the app'); setTimeout(function () { location.reload(); }, 800); }
        else if (res && !res.canceled) toast('Import failed: ' + (res.error || 'invalid file'));
      });
      return;
    }
    var input = document.createElement('input');
    input.type = 'file'; input.accept = '.json';
    input.onchange = function () {
      var file = input.files[0]; if (!file) return;
      file.text().then(function (text) {
        try {
          var parsed = JSON.parse(text);
          var data = parsed.data || parsed;
          if (!data.accounts && !data.profiles) throw new Error('bad file');
          db = Object.assign(db, data);
          saveDb(true); toast('Backup imported ✓'); render();
        } catch (e) { toast('This backup file is not valid'); }
      });
    };
    input.click();
  }
  function syncCloud(manual) {
    var p = profile();
    if (!p || p.guest || !window.CbtCloud) { if (manual) toast('Log in with an account first for cloud sync'); return; }
    var adapter = CbtCloud.createAdapter(db.cloud);
    if (!adapter) { if (manual) toast('Cloud is OFF — set it up in Profile'); return; }
    if (!navigator.onLine) { if (manual) toast('No internet — it will sync when you are online'); return; }
    adapter.push(p.email, p).then(function () {
      db.syncQueue = db.syncQueue.map(function (op) {
        return op.status === 'pending' ? Object.assign({}, op, { status: 'done' }) : op;
      }).filter(function (op) { return op.status === 'pending'; });
      saveDb();
      if (manual) { toast('Cloud sync complete ☁️✓'); render(); }
    }).catch(function (e) { if (manual) toast('Cloud error: ' + e.message); });
  }
  function syncCloudQuiet() { syncCloud(false); }

  /* ---------- settings / help ---------- */
  function renderSettings(main) {
    var p = profile(), s = p.settings;
    function toggleRow(id, label, sub, on) {
      return '<div class="switch-row"><div><b>' + esc(label) + '</b><div class="small muted">' + esc(sub) + '</div></div>' +
        '<button class="toggle' + (on ? ' on' : '') + '" id="' + id + '" aria-label="' + esc(label) + '"></button></div>';
    }
    main.innerHTML = topbar('Settings', 'Set up the app your way') +
      '<div class="card">' +
      toggleRow('set-dark', '🌙 Dark mode', 'Easy on the eyes', s.dark) +
      '<div class="switch-row"><div><b>🔠 Font size</b><div class="small muted">Make text bigger or smaller</div></div>' +
      '<select id="set-font" style="width:auto">' +
      [14, 16, 18, 20].map(function (n) {
        return '<option value="' + n + '"' + (s.fontSize === n ? ' selected' : '') + '>' + n + 'px</option>';
      }).join('') + '</select></div>' +
      toggleRow('set-timer', '⏱️ CBT timer', 'Time limit in tests, like the real CBT', s.timer) +
      toggleRow('set-sound', '🔊 Sound', 'Sound for right and wrong answers', s.sound) +
      toggleRow('set-reminder', '⏰ Daily quiz reminder', 'Daily quiz reminder', s.reminderOn) +
      '<div class="switch-row"><div><b>🎯 Daily goal</b><div class="small muted">Questions to practice every day</div></div>' +
      '<select id="set-goal" style="width:auto">' + [10, 20, 30, 50, 100].map(function (n) {
        return '<option value="' + n + '"' + (p.dailyGoal === n ? ' selected' : '') + '>' + n + ' / day</option>';
      }).join('') + '</select></div>' +
      '<div class="switch-row"><div><b>Reminder time</b><div class="small muted">Reminder shows after this time</div></div>' +
      '<input type="time" id="set-reminder-time" style="width:auto" value="' + esc(s.reminderTime || '19:00') + '"></div>' +
      '</div>' +
      '<div class="card" style="margin-top:16px"><h2>🔄 Updates</h2>' +
      '<p class="muted">App version <b>v' + APP_VERSION + '</b> • Question bank <b>' + esc(bankMeta.version || 'embedded') + '</b> (' +
      esc(bankCountsLine()) + ')</p>' +
      '<p class="muted">' + (navigator.onLine ? '● You are online — you can check for updates.' : '○ You are offline — everything works without internet.') + '</p>' +
      (updateInfo ? '<div class="notice">🆕 New version v' + esc(updateInfo.version) + ' is available. <button class="btn" id="dl-update2">Download</button></div>' : '') +
      (bankUpdateMsg ? '<div class="notice">' + esc(bankUpdateMsg) + '</div>' : '') +
      '<div class="btn-row"><button class="btn primary" id="check-updates">Check for updates now</button></div>' +
      '<div id="update-msg"></div></div>' +
      '<div class="card" style="margin-top:16px"><h2>ℹ️ About</h2>' +
      '<p><b>Test Yourself</b> v' + APP_VERSION + ' — Junior Clerk + Constable BPS-7 CBT practice.</p>' +
      '<p class="muted">Questions come from TestPoint past papers. Wrong answer keys were corrected and marked. ' +
      'The app works fully offline. Internet is only needed for updates and cloud sync.</p></div>';
    bindPortionSwitch(main);
    function bindToggle(id, key) {
      document.getElementById(id).onclick = function () {
        s[key] = !s[key]; enqueue({ type: 'settings' }); saveDb(); render();
      };
    }
    bindToggle('set-dark', 'dark');
    bindToggle('set-timer', 'timer');
    bindToggle('set-sound', 'sound');
    bindToggle('set-reminder', 'reminderOn');
    document.getElementById('set-font').onchange = function (e) {
      s.fontSize = Number(e.target.value); saveDb(); render();
    };
    document.getElementById('set-goal').onchange = function (e) {
      p.dailyGoal = Number(e.target.value); enqueue({ type: 'daily-goal' }); saveDb(); render(); toast('Daily goal saved 🎯');
    };
    document.getElementById('set-reminder-time').onchange = function (e) {
      s.reminderTime = e.target.value; saveDb(); toast('Reminder time set ⏰');
    };
    document.getElementById('check-updates').onclick = function () { checkUpdates(true); };
    var dl2 = document.getElementById('dl-update2');
    if (dl2) dl2.onclick = function () { openExternal(updateInfo.url); };
  }
  function renderHelp(main) {
    main.innerHTML = topbar('Help / Guide', 'How to use the app — simple guide') +
      '<div class="card">' +
      '<h2>How do I start?</h2><p>Choose your <b>portion</b> above (Junior Clerk or Constable BPS-7). ' +
      'Then start with the <b>Daily Quiz</b> and take a <b>CBT Test</b> 2–3 times a week.</p>' +
      '<h2>CBT Test</h2><p>Like the real test: timer, question palette, and flag (⚑) for hard questions. ' +
      'Junior Clerk pattern: English 30, Basic IT 30, G. Knowledge 20, Maths 10, Pak Study 10 (In 100 questions). ' +
      'The test submits automatically when time ends. After the result, read wrong questions with correct answers.</p>' +
      '<h2>Quiz</h2><p>10/20 questions, with instant right/wrong feedback. The daily quiz builds your streak.</p>' +
      '<h2>Read Papers</h2><p>Every past paper in solved view — correct answers in green. Bookmark hard questions with ☆.</p>' +
      '<h2>Guess Paper</h2><p>Most repeated past-paper questions come first. Learning them helps most.</p>' +
      '<h2>Study Plan + Progress</h2><p>Set your test date to get a 7-day plan. Weak subjects appear more. ' +
      'Wrong questions return for practice until you answer them correctly.</p>' +
      '<h2>Keyboard shortcuts</h2><p><span class="kbd">Ctrl</span>+<span class="kbd">K</span> command palette (start anything quickly) • ' +
      '<span class="kbd">A</span>–<span class="kbd">E</span> choose an answer • ' +
      '<span class="kbd">←</span> <span class="kbd">→</span> previous/next question • <span class="kbd">F</span> flag</p>' +
      '<h2>Backup drag &amp; drop</h2><p>Drag a backup file onto the app to import progress. ' +
      'Your data is saved encrypted on this device.</p>' +
      '<h2>Offline / Online</h2><p>After install, everything works without internet — the full question bank is inside the app. ' +
      'When online, check Settings for a new version and new papers.</p>' +
      '<h2>Account + Cloud</h2><p>Your account is saved on this device. Cloud sync is preset ON. ' +
      'Use the same email on other devices. Export a backup to keep progress safe.</p>' +
      '</div>';
    bindPortionSwitch(main);
  }

  /* ---------- online update + bank check ---------- */
  function checkUpdates(manual) {
    var msgEl = document.getElementById('update-msg');
    function say(m) { if (msgEl) msgEl.innerHTML = '<div class="notice">' + esc(m) + '</div>'; if (manual) toast(m); }
    if (!navigator.onLine) { say('No internet — everything works in offline mode.'); return; }
    var appCheck = fetch('https://api.github.com/repos/' + REPO + '/releases/latest')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rel) {
        var latest = String(rel.tag_name || '').replace(/^v/, '');
        if (latest && E.compareVersions(latest, APP_VERSION) > 0) {
          updateInfo = { version: latest, url: rel.html_url };
          say('New version v' + latest + ' is available!');
        } else say('App is up to date (v' + APP_VERSION + ') ✓');
      }).catch(function () { if (manual) say('Could not check version — check your internet.'); });
    var bankCheck = fetch('https://raw.githubusercontent.com/' + REPO + '/main/data/bank-version.json')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (meta) {
        if (!meta.version || meta.version === bankMeta.version) return null;
        return fetch('https://raw.githubusercontent.com/' + REPO + '/main/data/bank.json')
          .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
          .then(function (newBank) {
            if (!newBank.papers || !newBank.papers.length) throw new Error('bad bank');
            if (window.cbtBank && window.cbtBank.saveDownloaded) {
              return window.cbtBank.saveDownloaded(newBank, meta).then(function () {
                bankUpdateMsg = '📚 New papers downloaded (' + meta.version + ') — restart the app to see new questions.';
                say(bankUpdateMsg);
              });
            }
            bankUpdateMsg = '📚 New question bank is available (' + meta.version + ').';
            say(bankUpdateMsg);
          });
      }).catch(function () { /* bank check is best-effort */ });
    return Promise.all([appCheck, bankCheck]).then(function () { if (manual) render(); });
  }

  /* ---------- smart suggestion (rule-based; AI assistant is a later phase) ---------- */
  function smartSuggestion(prog, dueWrong, countdown) {
    if (dueWrong >= 5) return { text: dueWrong + ' wrong questions are due — fix these first to raise your score.', action: 'wrong', btn: '↩️ Practice wrong questions' };
    if (prog.weak.length) return { text: 'Your weakest subject is ' + prog.weak[0] + ' (' + prog.subjects[prog.weak[0]].percent + '%) — take its quiz today.', action: 'weak', btn: '⚡ ' + prog.weak[0] + ' quiz 20' };
    if (countdown != null && countdown >= 0 && countdown <= 7) return { text: 'Test is near (' + countdown + ' days) — revise with the guess paper test.', action: 'guess', btn: '🎯 Guess test 50' };
    if (!prog.tests) return { text: 'First step: take the daily quiz, then try a CBT test.', action: 'daily', btn: '⚡ Daily quiz' };
    return { text: 'All good — take one full CBT test today.', action: 'cbt', btn: '🖥️ CBT test 50' };
  }
  function smartSuggestionCard(prog, dueWrong, countdown) {
    var s = smartSuggestion(prog, dueWrong, countdown);
    return '<div class="card" style="margin-top:16px;border-color:var(--teal)"><h3 style="margin-top:0">💡 Suggestion for today</h3>' +
      '<p style="margin:4px 0 10px">' + esc(s.text) + '</p>' +
      '<button class="btn primary" id="smart-go">' + esc(s.btn) + '</button></div>';
  }
  function runSmartSuggestion(prog, dueWrong, countdown) {
    var s = smartSuggestion(prog, dueWrong, countdown);
    if (s.action === 'wrong') startWrongPractice();
    else if (s.action === 'weak') startQuiz(20, prog.weak[0]);
    else if (s.action === 'guess') startGuessTest(50);
    else if (s.action === 'daily') startDailyQuiz();
    else startCbt(50);
  }

  /* ---------- command palette (Ctrl+K) ---------- */
  var paletteEl = null, paletteItems = [], paletteIdx = 0;
  function paletteCommands() {
    var p = profile();
    var cmds = NAV.map(function (n) {
      return { label: n[1], hint: 'open screen', run: function () { go(n[0]); } };
    });
    cmds.push(
      { label: '🖥️ Start CBT Test 50', hint: 'test', run: function () { startCbt(50); } },
      { label: '🖥️ Start CBT Test 100 (full)', hint: 'test', run: function () { startCbt(100); } },
      { label: '⚡ Daily Quiz', hint: 'quiz', run: startDailyQuiz },
      { label: '⚡ Quiz 10 questions', hint: 'quiz', run: function () { startQuiz(10); } },
      { label: '⚡ Quiz 20 questions', hint: 'quiz', run: function () { startQuiz(20); } },
      { label: '🎯 Guess Paper Test 50', hint: 'guess', run: function () { startGuessTest(50); } },
      { label: '↩️ Wrong question practice', hint: 'revision', run: startWrongPractice },
      { label: '🌙 Dark mode on/off', hint: 'settings', run: function () { p.settings.dark = !p.settings.dark; saveDb(); render(); } },
      { label: '🔄 Change portion (' + (p.portion === 'Junior Clerk' ? 'Constable BPS-7' : 'Junior Clerk') + ')', hint: 'portion',
        run: function () { p.portion = p.portion === 'Junior Clerk' ? 'Constable BPS-7' : 'Junior Clerk'; saveDb(); render(); } },
      { label: '🔄 Check for updates', hint: 'online', run: function () { go('settings'); checkUpdates(true); } },
      { label: '💾 Export backup', hint: 'backup', run: exportBackup }
    );
    E.SUBJECTS.forEach(function (s) {
      cmds.push({ label: '📚 ' + s + ' quiz 20', hint: 'subject quiz', run: function () { startQuiz(20, s); } });
    });
    return cmds;
  }
  function openPalette() {
    if (!db.sessionKey || paletteEl) return;
    paletteEl = document.createElement('div');
    paletteEl.className = 'palette-overlay';
    paletteEl.innerHTML = '<div class="palette-box"><input id="palette-input" placeholder="Type a command... (for example: guess, quiz, dark)">' +
      '<div class="palette-list" id="palette-list"></div></div>';
    document.body.appendChild(paletteEl);
    var input = document.getElementById('palette-input');
    function refresh() {
      var q = input.value.trim().toLowerCase();
      paletteItems = paletteCommands().filter(function (c) {
        return !q || (c.label + ' ' + c.hint).toLowerCase().indexOf(q) >= 0;
      });
      paletteIdx = Math.min(paletteIdx, Math.max(0, paletteItems.length - 1));
      document.getElementById('palette-list').innerHTML = paletteItems.map(function (c, i) {
        return '<button class="palette-item' + (i === paletteIdx ? ' active' : '') + '" data-pal="' + i + '">' +
          '<span>' + esc(c.label) + '</span><span class="hint">' + esc(c.hint) + '</span></button>';
      }).join('') || '<div class="muted" style="padding:14px">No command found</div>';
      paletteEl.querySelectorAll('[data-pal]').forEach(function (b) {
        b.addEventListener('click', function () { runPalette(Number(b.getAttribute('data-pal'))); });
      });
    }
    input.addEventListener('input', function () { paletteIdx = 0; refresh(); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); paletteIdx = Math.min(paletteIdx + 1, paletteItems.length - 1); refresh(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); paletteIdx = Math.max(paletteIdx - 1, 0); refresh(); }
      else if (e.key === 'Enter') runPalette(paletteIdx);
      else if (e.key === 'Escape') closePalette();
    });
    paletteEl.addEventListener('click', function (e) { if (e.target === paletteEl) closePalette(); });
    refresh();
    input.focus();
  }
  function runPalette(i) {
    var cmd = paletteItems[i];
    closePalette();
    if (cmd) cmd.run();
  }
  function closePalette() {
    if (paletteEl) { paletteEl.remove(); paletteEl = null; }
  }

  /* ---------- drag & drop backup import ---------- */
  function importFromText(text) {
    try {
      var parsed = JSON.parse(text);
      var data = parsed.data || parsed;
      if (!data.accounts && !data.profiles) throw new Error('bad file');
      if (!confirm('Import backup? Current progress will be replaced.')) return;
      db = Object.assign({ accounts: {}, profiles: {}, sessionKey: null, cloud: (window.CbtCloud?CbtCloud.DEFAULT_CONFIG:null), syncQueue: [] }, data); if(!db.cloud && window.CbtCloud) db.cloud=CbtCloud.DEFAULT_CONFIG;
      saveDb(true);
      toast('Backup imported ✓');
      screen = 'home';
      render();
    } catch (e) { toast('This backup file is not valid'); }
  }
  var dropEl = null;
  window.addEventListener('dragover', function (e) {
    e.preventDefault();
    if (!dropEl) {
      dropEl = document.createElement('div');
      dropEl.className = 'drop-overlay';
      dropEl.textContent = '💾 Drop the backup file here — progress will import';
      document.body.appendChild(dropEl);
    }
  });
  window.addEventListener('dragleave', function (e) {
    if (!e.relatedTarget && dropEl) { dropEl.remove(); dropEl = null; }
  });
  window.addEventListener('drop', function (e) {
    e.preventDefault();
    if (dropEl) { dropEl.remove(); dropEl = null; }
    var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (!file) return;
    file.text().then(importFromText);
  });

  /* ---------- keyboard, reminder, init ---------- */
  document.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (paletteEl) closePalette(); else openPalette();
      return;
    }
    if (screen !== 'test' || !session) return;
    var tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    var k = e.key.toUpperCase();
    if ('ABCDE'.indexOf(k) >= 0) {
      var i = 'ABCDE'.indexOf(k);
      if (i < session.questions[session.idx].options.length) chooseOption(i);
    } else if (e.key === 'ArrowRight' && session.idx < session.questions.length - 1) {
      session.idx++; render();
    } else if (e.key === 'ArrowLeft' && session.idx > 0) {
      session.idx--; render();
    } else if (k === 'F') {
      session.flags[session.idx] = !session.flags[session.idx]; render();
    }
  });
  setInterval(function () {
    if (!db.sessionKey) return;
    var today = E.dateKey(new Date());
    if (reminderDue() && remindedToday !== today) {
      remindedToday = today;
      toast('⏰ Daily quiz is pending — take today\'s quiz!');
      if (window.cbtApp && window.cbtApp.notify) {
        window.cbtApp.notify('Test Yourself ⏰', 'Daily quiz is pending — keep your streak!');
      }
      if (screen === 'home') render();
    }
  }, 60000);
  window.addEventListener('online', function () { syncCloudQuiet(); if (db.sessionKey) render(); });
  window.addEventListener('offline', function () { if (db.sessionKey) render(); });
  window.addEventListener('beforeunload', function () { saveDb(true); });

  if (window.cbtApp && window.cbtApp.onStartDailyQuiz) {
    window.cbtApp.onStartDailyQuiz(function () {
      if (db.sessionKey) startDailyQuiz();
      else toast('Please log in or choose guest mode first');
    });
  }
  loadDb();
  if (window.cbtApp && window.cbtApp.onAuthCallback) window.cbtApp.onAuthCallback(handleAuthCallback);
  if (window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.App) {
    window.Capacitor.Plugins.App.addListener('appUrlOpen', function (event) { handleAuthCallback(event && event.url); });
  }
  if (location.hash && location.hash.indexOf('access_token=') >= 0) handleAuthCallback(location.href);
  if (window.cbtData && window.cbtData.recovered) {
    setTimeout(function () { toast('Data file was damaged — restored from backup ✓'); }, 600);
  }
  render();
  if (navigator.onLine) setTimeout(function () { checkUpdates(false); }, 2500);

  // Exposed for smoke tests.
  window.__cbt = { engine: E, bank: bank, bankMeta: bankMeta, go: go, db: function () { return db; } };
})();
