// NUMI CBT Tayyari — renderer app. Simple English + Roman Urdu labels.
// Offline-first: embedded bank + file-backed local data. Online only for
// update/bank checks and (once configured) cloud sync.
(function () {
  'use strict';
  var E = window.CbtEngine;
  var APP_VERSION = (window.cbtApp && window.cbtApp.version) || '1.0.0';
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
      bookmarks: [], history: [], wrongQueue: {}, activity: [], planDone: {},
      lastQuizDate: '', createdAt: new Date().toISOString()
    };
  }
  function profile() {
    if (!db.sessionKey) return null;
    if (!db.profiles[db.sessionKey]) {
      db.profiles[db.sessionKey] = defaultProfile('', db.sessionKey === 'guest' ? '' : db.sessionKey, db.sessionKey === 'guest');
    }
    return db.profiles[db.sessionKey];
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
      '" title="Bookmark (save karo)">' + (on ? '★' : '☆') + '</button>';
  }
  function bindBookmarks(root) {
    root.querySelectorAll('[data-bookmark]').forEach(function (btn) {
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        toggleBookmark(btn.getAttribute('data-bookmark'));
        var on = isBookmarked(btn.getAttribute('data-bookmark'));
        btn.classList.toggle('on', on);
        btn.textContent = on ? '★' : '☆';
        toast(on ? 'Bookmark save ho gaya ★' : 'Bookmark hata diya');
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
        (opts.showAnswer && i === q.answerIndex ? ' &nbsp;<b>✓ Sahi jawab</b>' : '') + '</span></div>';
    }).join('');
    return '<div class="review-q">' +
      '<div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start">' +
      '<div><span class="badge teal">' + esc(q.subject) + '</span> ' +
      (q.topic ? '<span class="badge">' + esc(q.topic) + '</span>' : '') +
      (opts.badge || '') + '</div>' + bookmarkBtn(q.id) + '</div>' +
      '<div class="q-text">' + (opts.number ? 'Q' + opts.number + '. ' : '') + esc(q.question) + '</div>' +
      '<div class="options">' + optsHtml + '</div>' +
      (q.answerIndex < 0 ? '<div class="notice">Is sawal ka sahi jawab bank mein confirm nahi — test mein nahi aayega.</div>' : '') +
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
  var updateInfo = null;   // {version, url}
  var bankUpdateMsg = '';
  var remindedToday = '';

  var NAV = [
    ['home', '🏠 Home'], ['cbt', '🖥️ CBT Test'], ['quiz', '⚡ Quiz'],
    ['papers', '📄 Papers Parho'], ['guess', '🎯 Guess Paper'],
    ['plan', '🗓️ Study Plan'], ['progress', '📈 Progress'],
    ['bookmarks', '★ Bookmarks'], ['search', '🔍 Search'],
    ['profile', '👤 Profile'], ['settings', '⚙️ Settings'], ['help', '❓ Help / Guide']
  ];

  function render() {
    applySettings();
    var app = document.getElementById('app');
    if (!bank) {
      app.innerHTML = '<div class="login-wrap"><div class="login-card"><h1>NUMI CBT Tayyari</h1>' +
        '<div class="error">Question bank load nahi hua. App dobara install karo.</div></div></div>';
      return;
    }
    if (!db.sessionKey) { renderLogin(app); return; }
    var p = profile();
    var nav = NAV.map(function (n) {
      return '<button class="nav-btn' + (screen === n[0] ? ' active' : '') + '" data-nav="' + n[0] + '">' + n[1] + '</button>';
    }).join('');
    app.innerHTML =
      '<div class="layout"><aside class="sidebar">' +
      '<div class="logo">NUMI <span class="gold">CBT</span> Tayyari</div>' +
      '<div class="logo-sub">Junior Clerk + Constable BPS-7</div>' + nav +
      '<div class="sidebar-foot">' + esc(p.name || 'Guest') + (p.guest ? ' (Guest)' : '') +
      '<br>Bank: ' + esc(bankMeta.version || 'embedded') +
      '<br><span id="net-status">' + (navigator.onLine ? '● Online' : '○ Offline — sab chalega') + '</span>' +
      '<br>v' + APP_VERSION + '</div></aside>' +
      '<main class="main" id="main"></main></div>';
    app.querySelectorAll('[data-nav]').forEach(function (b) {
      b.addEventListener('click', function () { go(b.getAttribute('data-nav')); });
    });
    var main = document.getElementById('main');
    var screens = {
      home: renderHome, cbt: renderCbtSetup, quiz: renderQuizSetup, papers: renderPapers,
      guess: renderGuess, plan: renderPlan, progress: renderProgress,
      bookmarks: renderBookmarks, search: renderSearch, profile: renderProfile,
      settings: renderSettings, help: renderHelp, test: renderTest, result: renderResult,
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
      '<div class="portion-switch" title="Portion choose karo">' + sw + '</div></div>';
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
  function renderLogin(app) {
    app.innerHTML =
      '<div class="login-wrap"><div class="login-card">' +
      '<div style="text-align:center"><div class="logo" style="color:var(--navy)">NUMI <span style="color:var(--teal-d)">CBT</span> Tayyari</div>' +
      '<div class="muted">Junior Clerk + Constable BPS-7 — CBT test ki tayyari</div>' +
      '<div class="small muted" style="margin-top:6px">' + bankCountsLine() + ' • Offline bhi chalta hai</div></div>' +
      '<div class="tabs"><button id="tab-login" class="' + (authTab === 'login' ? 'active' : '') + '">Login</button>' +
      '<button id="tab-signup" class="' + (authTab === 'signup' ? 'active' : '') + '">Sign Up (naya account)</button></div>' +
      (authTab === 'signup' ? '<label>Naam</label><input id="auth-name" placeholder="Apna naam likho">' : '') +
      '<label>Email</label><input id="auth-email" type="email" placeholder="you@example.com" autocomplete="username">' +
      '<label>Password</label><input id="auth-pass" type="password" placeholder="Password" autocomplete="current-password">' +
      '<div id="auth-error"></div>' +
      '<div class="btn-row"><button class="btn primary" id="auth-go" style="flex:1">' +
      (authTab === 'signup' ? 'Account banao' : 'Login karo') + '</button></div>' +
      '<div class="btn-row"><button class="btn gold" id="auth-guest" style="flex:1">Guest mode — baghair account shuru karo</button></div>' +
      '<p class="small muted">Account isi device par banta hai (password safe hash mein save hota hai). ' +
      'Cloud sync baad mein free Supabase account se ON hoga — tab yehi account doosri device par bhi chalega.</p>' +
      '</div></div>';
    document.getElementById('tab-login').onclick = function () { authTab = 'login'; render(); };
    document.getElementById('tab-signup').onclick = function () { authTab = 'signup'; render(); };
    document.getElementById('auth-guest').onclick = function () {
      db.sessionKey = 'guest';
      if (!db.profiles.guest) db.profiles.guest = defaultProfile('Guest', '', true);
      saveDb(true); go('home');
      toast('Guest mode ON — progress isi device par save hoga');
    };
    document.getElementById('auth-go').onclick = function () {
      var email = document.getElementById('auth-email').value.trim().toLowerCase();
      var pass = document.getElementById('auth-pass').value;
      var err = document.getElementById('auth-error');
      function fail(msg) { err.innerHTML = '<div class="error">' + esc(msg) + '</div>'; }
      if (!E.validEmail(email)) return fail('Sahi email likho (misal: you@example.com)');
      if (pass.length < 6) return fail('Password kam se kam 6 characters ka ho');
      if (authTab === 'signup') {
        if (db.accounts[email]) return fail('Ye email pehle se registered hai — Login karo');
        var name = (document.getElementById('auth-name').value || '').trim();
        var salt = randomSalt();
        sha256Hex(salt + ':' + pass).then(function (hash) {
          db.accounts[email] = E.makeAccount(email, name, salt, hash);
          db.profiles[email] = defaultProfile(name, email, false);
          db.sessionKey = email;
          enqueue({ type: 'account-created' });
          saveDb(true); go('home');
          toast('Account ban gaya — khush amdeed ' + (name || '') + '!');
        });
      } else {
        var rec = db.accounts[email];
        if (!rec) return fail('Ye email registered nahi — pehle Sign Up karo');
        sha256Hex(rec.salt + ':' + pass).then(function (hash) {
          if (!E.verifyHash(rec, hash)) return fail('Password ghalat hai — dobara try karo');
          db.sessionKey = email;
          if (!db.profiles[email]) db.profiles[email] = defaultProfile(rec.name, email, false);
          saveDb(true); go('home');
          toast('Login ho gaya — khush amdeed!');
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
      return portion + ': ' + papers.length + ' papers, ' + qs + ' sawal';
    });
    return parts.join(' • ');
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
      banners += '<div class="notice">🆕 Naya version <b>v' + esc(updateInfo.version) + '</b> aa gaya hai. ' +
        '<button class="btn small" id="dl-update">Download karo</button></div>';
    }
    if (bankUpdateMsg) banners += '<div class="notice">' + esc(bankUpdateMsg) + '</div>';
    if (reminderDue()) {
      banners += '<div class="notice">⏰ <b>Roz ka quiz baaki hai!</b> Aaj ka quiz kar lo — streak qaim rakho. ' +
        '<button class="btn primary" id="banner-quiz">Quiz shuru karo</button></div>';
    }
    main.innerHTML = topbar('Assalam-o-Alaikum' + (p.name ? ', ' + p.name : '') + ' 👋',
      p.portion + ' ki tayyari — ' + bankCountsLine()) + banners +
      (countdown != null
        ? '<div class="banner">🗓️ Test date: <b>' + esc(p.testDate) + '</b> — ' +
          (countdown > 0 ? '<span class="gold">' + countdown + ' din baaki hain</span>. Roz thora thora, in shaa Allah kamyabi!'
            : countdown === 0 ? '<span class="gold">Aaj test hai!</span> Allah kamyab kare 🤲'
            : 'Test date guzar gayi — Profile mein nayi date set karo') + '</div>'
        : '<div class="banner">🗓️ Apni <span class="gold">test date</span> set karo to countdown aur study plan ban jayega. ' +
          '<button class="btn gold" id="set-date">Test date set karo</button></div>') +
      '<div class="grid cols4">' +
      statCard('🔥 Streak', streak + ' din', 'roz practice = kamyabi') +
      statCard('📝 Tests diye', prog.tests, p.portion + ' mein') +
      statCard('🎯 Overall score', prog.overallPercent == null ? '—' : prog.overallPercent + '%', prog.totalQuestions + ' sawal attempt') +
      statCard('↩️ Ghalat sawal due', dueWrong, 'dobara practice ke liye') +
      '</div>' +
      smartSuggestionCard(prog, dueWrong, countdown) +
      '<h2 style="margin-top:22px">Aaj ka plan — focus: ' + esc(today.focus) + '</h2>' +
      '<div class="card">' + today.tasks.map(function (t, i) {
        return '<div class="switch-row"><span>' + (isPlanDone(today.date, i) ? '✅ ' : '⬜ ') + esc(t.label) + '</span>' +
          '<button class="btn" data-task="' + i + '">Shuru karo</button></div>';
      }).join('') + '</div>' +
      '<h2 style="margin-top:22px">Jaldi shuru karo</h2><div class="grid cols3">' +
      quickCard('cbt', '🖥️ CBT Test', 'Asal test jaisa — timer, palette, flag. 50 / 100 sawal.') +
      quickCard('quiz', '⚡ Roz ka Quiz', '10 / 20 sawal, foran jawab ke saath.') +
      quickCard('guess', '🎯 Guess Paper', 'Sab se zyada repeat honay walay sawal.') +
      quickCard('papers', '📄 Papers Parho', 'Har past paper solved — sahi jawab highlight.') +
      quickCard('plan', '🗓️ Study Plan', '7 din ka schedule, kamzor subjects zyada.') +
      quickCard('progress', '📈 Progress', 'Subject-wise score aur weak areas.') +
      '</div>' +
      (prog.weak.length ? '<div class="notice">⚠️ Kamzor subjects: <b>' + esc(prog.weak.join(', ')) +
        '</b> — in par zyada practice karo. <button class="btn" id="weak-quiz">Weak subject quiz</button></div>' : '');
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
    main.innerHTML = topbar('CBT Test', 'Asal CBT jaisa test — timer, palette, flag, auto-submit') +
      '<div class="card"><h2>' + esc(p.portion) + ' pattern</h2>' +
      '<table><tr><th>Subject</th><th>100 sawal mein</th><th>50 sawal mein</th></tr>' + patternRows + '</table>' +
      '<p class="muted">Sawal har dafa random aayenge (past papers ke bank se). ' +
      (p.settings.timer ? 'Timer: 1 minute per sawal. Waqt khatam to test khud submit ho jayega.' : 'Timer OFF hai (Settings se ON kar sakte ho).') +
      ' Keyboard: <span class="kbd">A</span>–<span class="kbd">E</span> jawab, <span class="kbd">←</span><span class="kbd">→</span> agla/pichla, <span class="kbd">F</span> flag.</p>' +
      '<div class="btn-row"><button class="btn primary" id="cbt-50">50 sawal ka test shuru karo</button>' +
      '<button class="btn navy" id="cbt-100">100 sawal ka full test</button></div></div>';
    bindPortionSwitch(main);
    document.getElementById('cbt-50').onclick = function () { startCbt(50); };
    document.getElementById('cbt-100').onclick = function () { startCbt(100); };
  }
  function renderQuizSetup(main) {
    var p = profile();
    var due = E.dueWrongIds(p.wrongQueue).filter(function (id) {
      return bank.byId[id] && bank.byId[id].portion === p.portion;
    }).length;
    main.innerHTML = topbar('Quiz', 'Chhota quiz — har jawab par foran sahi/ghalat pata chalega') +
      '<div class="grid cols2">' +
      '<div class="card"><h2>⚡ Roz ka Quiz</h2><p class="muted">Aaj ke 20 sawal (' + esc(p.portion) + '). Roz naye sawal, streak ke liye lazmi.</p>' +
      '<div class="btn-row"><button class="btn primary" id="daily-quiz">Aaj ka quiz shuru karo</button></div></div>' +
      '<div class="card"><h2>🎲 Random Quiz</h2><p class="muted">10 ya 20 sawal, mix subjects.</p>' +
      '<div class="btn-row"><button class="btn" id="quiz-10">10 sawal</button><button class="btn" id="quiz-20">20 sawal</button></div></div>' +
      '<div class="card"><h2>📚 Subject Quiz</h2><label>Subject choose karo</label>' +
      '<select id="quiz-subject">' + E.SUBJECTS.map(function (s) { return '<option>' + esc(s) + '</option>'; }).join('') + '</select>' +
      '<div class="btn-row"><button class="btn" id="quiz-subject-go">20 sawal ka quiz</button></div></div>' +
      '<div class="card"><h2>↩️ Ghalat Sawal Dobara</h2><p class="muted">' +
      (due ? due + ' ghalat sawal dobara practice ke liye due hain.' : 'Abhi koi ghalat sawal due nahi. Test/quiz mein ghalat honay walay sawal yahan aayenge.') +
      '</p><div class="btn-row"><button class="btn" id="wrong-go" ' + (due ? '' : 'disabled') + '>Practice shuru karo</button></div></div>' +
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
        if (session.secondsLeft === 60) toast('⏰ Sirf 1 minute baaki hai!');
        if (session.secondsLeft <= 0) { toast('Waqt khatam — test submit ho gaya'); finishSession(true); }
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
    newSession('cbt', 'CBT Test — ' + p.portion + ' (' + composed.questions.length + ' sawal)',
      composed.questions, false, count);
  }
  function startQuiz(count, subject) {
    var p = profile();
    var qs = E.pickQuiz(bank, p.portion, count, Math.random, { subject: subject || null });
    newSession('quiz', 'Quiz' + (subject ? ' — ' + subject : '') + ' (' + qs.length + ' sawal)', qs, true, null);
  }
  function startDailyQuiz() {
    var p = profile();
    var seedStr = E.dateKey(new Date()) + '|' + p.portion;
    var seed = 0;
    for (var i = 0; i < seedStr.length; i++) seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
    var qs = E.pickQuiz(bank, p.portion, 20, E.mulberry32(seed));
    newSession('daily', 'Roz ka Quiz — ' + E.dateKey(new Date()), qs, true, null);
  }
  function startGuessTest(count) {
    var p = profile();
    var qs = E.guessTest(bank, p.portion, count, Math.random);
    newSession('guess', 'Guess Paper Test (' + qs.length + ' sawal)', qs, false, count);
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
    newSession('wrong', 'Ghalat Sawal Dobara (' + qs.length + ' sawal)', qs, true, null);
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
    if (!qs.length) { toast('Is portion mein koi bookmark nahi'); return; }
    newSession('quiz', 'Bookmarks Practice (' + qs.length + ' sawal)', E.shuffle(qs, Math.random).slice(0, 50), true, null);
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
        (right ? '✅ <b>Sahi jawab!</b> Shabash.' : '❌ <b>Ghalat.</b> Sahi jawab: <b>' + letters[q.answerIndex] + '. ' +
          esc(q.options[q.answerIndex]) + '</b>') +
        (q.keyNote ? '<div class="small">Note: ' + esc(q.keyNote) + '</div>' : '') + '</div>';
    }
    var palette = s.questions.map(function (_, i) {
      var cls = (s.answers[i] != null ? 'answered ' : '') + (s.flags[i] ? 'flagged ' : '') + (i === s.idx ? 'current' : '');
      return '<button class="' + cls + '" data-goto="' + i + '">' + (i + 1) + (s.flags[i] ? ' ⚑' : '') + '</button>';
    }).join('');
    main.innerHTML =
      '<div class="test-head"><div><h1 style="font-size:1.35em">' + esc(s.title) + '</h1>' +
      '<div class="muted">Sawal ' + (s.idx + 1) + ' / ' + s.questions.length + ' • Jawab diye: ' + answered + '</div></div>' +
      (s.secondsLeft != null ? '<div class="timer' + (s.secondsLeft <= 60 ? ' low' : '') + '" id="timer">' + fmtTime(s.secondsLeft) + '</div>' : '') +
      '</div>' +
      '<div class="progressbar"><div style="width:' + Math.round(answered / s.questions.length * 100) + '%"></div></div>' +
      '<div class="test-grid"><div class="card">' +
      '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">' +
      '<div><span class="badge teal">' + esc(q.subject) + '</span> ' +
      (q.topic ? '<span class="badge">' + esc(q.topic) + '</span>' : '') + '</div>' + bookmarkBtn(q.id) + '</div>' +
      '<div class="q-text">Q' + (s.idx + 1) + '. ' + esc(q.question) + '</div>' +
      '<div class="options">' + options + '</div>' + feedback +
      '<div class="btn-row">' +
      '<button class="btn" id="prev-q" ' + (s.idx === 0 ? 'disabled' : '') + '>← Pichla</button>' +
      '<button class="btn" id="flag-q">' + (s.flags[s.idx] ? '⚑ Flag hatao' : '⚑ Flag karo (baad mein dekho)') + '</button>' +
      (s.idx < s.questions.length - 1
        ? '<button class="btn primary" id="next-q">Agla sawal →</button>'
        : '<button class="btn gold" id="finish-q">Test submit karo ✓</button>') +
      '</div></div>' +
      '<div class="card"><h3 style="margin-top:0">Question Palette</h3><div class="palette">' + palette + '</div>' +
      '<p class="small muted">Teal = jawab diya • ⚑ = flag • Number par click karke seedha us sawal par jao.</p>' +
      '<button class="btn gold" id="submit-test" style="width:100%">Submit karo (' + answered + '/' + s.questions.length + ')</button>' +
      '<button class="btn danger" id="quit-test" style="width:100%;margin-top:8px">Test chor do</button></div></div>';
    bindBookmarks(main);
    main.querySelectorAll('[data-opt]').forEach(function (b) {
      b.addEventListener('click', function () { chooseOption(Number(b.getAttribute('data-opt'))); });
    });
    main.querySelectorAll('[data-goto]').forEach(function (b) {
      b.addEventListener('click', function () { session.idx = Number(b.getAttribute('data-goto')); render(); });
    });
    var prev = document.getElementById('prev-q');
    if (prev) prev.onclick = function () { session.idx--; render(); };
    var next = document.getElementById('next-q');
    if (next) next.onclick = function () { session.idx++; render(); };
    var fin = document.getElementById('finish-q');
    if (fin) fin.onclick = function () { confirmFinish(); };
    document.getElementById('flag-q').onclick = function () {
      session.flags[session.idx] = !session.flags[session.idx]; render();
    };
    document.getElementById('submit-test').onclick = confirmFinish;
    document.getElementById('quit-test').onclick = function () {
      if (confirm('Test chor dein? Progress save nahi hoga.')) { session = null; go('home'); }
    };
  }
  function chooseOption(i) {
    if (!session) return;
    var s = session, q = s.questions[s.idx];
    if (s.instant && s.revealed[s.idx]) return; // quiz: jawab lock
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
    var msg = 'Test submit kar dein?';
    if (left) msg += '\n' + left + ' sawal baghair jawab ke hain.';
    if (flagged) msg += '\n' + flagged + ' sawal flag kiye hue hain.';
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
    p.history.push({
      date: today, portion: s.portion, kind: s.kind, title: s.title,
      total: score.total, correct: score.correct, percent: score.percent,
      bySubject: score.bySubject, autoSubmitted: !!auto,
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
    lastResult = { kind: s.kind, title: s.title, portion: s.portion, questions: s.questions, answers: s.answers, score: score, auto: !!auto };
    session = null;
    beep(score.percent >= 50 ? 'good' : 'bad');
    go('result');
    syncCloudQuiet();
  }
  function renderResult(main) {
    if (!lastResult) { go('home'); return; }
    var r = lastResult, sc = r.score;
    var msg = sc.percent >= 80 ? 'Mashallah! Bohat khoob 🌟' : sc.percent >= 60 ? 'Acha hai! Thori aur mehnat 💪'
      : sc.percent >= 40 ? 'Theek hai, practice jaari rakho 📚' : 'Himmat na haro — ghalat sawal parho, phir dobara try karo 🌱';
    var subjectRows = Object.keys(sc.bySubject).map(function (s) {
      var b = sc.bySubject[s];
      return '<div class="bar-row"><span>' + esc(s) + '</span><div class="bar"><div class="' +
        (b.percent < 50 ? 'weak' : b.percent < 75 ? 'mid' : '') + '" style="width:' + b.percent + '%"></div></div>' +
        '<b>' + b.correct + '/' + b.total + ' (' + b.percent + '%)</b></div>';
    }).join('');
    var wrongHtml = sc.wrong.length
      ? sc.wrong.map(function (w, i) {
          return questionCard(w.question, { showAnswer: true, choice: w.choice, number: i + 1,
            badge: ' <span class="badge bad">' + (w.choice == null ? 'Jawab nahi diya' : 'Ghalat') + '</span>' });
        }).join('')
      : '<div class="card">🎉 Koi ghalat sawal nahi — perfect!</div>';
    main.innerHTML = topbar('Result — ' + r.title, msg + (r.auto ? ' (waqt khatam par auto-submit hua)' : '')) +
      '<div class="grid cols4">' +
      statCard('🎯 Score', sc.correct + ' / ' + sc.total, sc.percent + '%') +
      statCard('✅ Sahi', sc.correct, 'sawal') +
      statCard('❌ Ghalat / khali', sc.wrongCount, 'neeche review karo') +
      statCard('✍️ Attempt kiye', sc.attempted, 'kul ' + sc.total + ' mein se') +
      '</div>' +
      '<div class="card" style="margin-top:16px"><h2>Subject-wise result</h2>' + subjectRows + '</div>' +
      '<div class="btn-row">' +
      (sc.wrong.length ? '<button class="btn primary" id="practice-wrong">↩️ Ghalat sawal abhi practice karo</button>' : '') +
      '<button class="btn" id="again">Dobara test do</button>' +
      '<button class="btn navy" id="go-home">Home</button></div>' +
      '<h2 style="margin-top:24px">Ghalat sawal — sahi jawab ke saath parho</h2>' + wrongHtml;
    bindPortionSwitch(main);
    bindBookmarks(main);
    var pw = document.getElementById('practice-wrong');
    if (pw) pw.onclick = function () {
      var qs = sc.wrong.map(function (w) { return w.question; });
      newSession('wrong', 'Ghalat Sawal Practice (' + qs.length + ')', qs, true, null);
    };
    document.getElementById('again').onclick = function () {
      if (r.kind === 'cbt') startCbt(r.questions.length);
      else if (r.kind === 'guess') startGuessTest(r.questions.length);
      else if (r.kind === 'daily') startDailyQuiz();
      else startQuiz(Math.min(20, r.questions.length));
    };
    document.getElementById('go-home').onclick = function () { go('home'); };
  }

  /* ---------- papers parho ---------- */
  function renderPapers(main) {
    var p = profile();
    var papers = E.portionPapers(bank, p.portion);
    main.innerHTML = topbar('Papers Parho', p.portion + ' ke ' + papers.length + ' past papers — solved, sahi jawab highlight') +
      papers.map(function (paper) {
        return '<button class="list-item" data-paper="' + paper.index + '"><span><b>' + esc(paper.title) + '</b>' +
          (paper.note ? '<div class="small muted">' + esc(paper.note) + '</div>' : '') + '</span>' +
          '<span class="badge teal">' + paper.questions.length + ' sawal</span></button>';
      }).join('');
    bindPortionSwitch(main);
    main.querySelectorAll('[data-paper]').forEach(function (b) {
      b.addEventListener('click', function () { openPaper = Number(b.getAttribute('data-paper')); go('paperRead'); });
    });
  }
  function renderPaperRead(main) {
    var paper = bank.papers[openPaper];
    if (!paper) { go('papers'); return; }
    main.innerHTML = topbar(paper.title, paper.questions.length + ' sawal • sahi jawab green highlight • ★ se bookmark karo') +
      '<div class="btn-row" style="margin:0 0 16px"><button class="btn" id="back-papers">← Saaray papers</button>' +
      '<button class="btn primary" id="paper-test">🖥️ Is paper ka test do</button></div>' +
      paper.questions.map(function (q, i) {
        return questionCard(q, { showAnswer: true, number: q.number || i + 1 });
      }).join('') +
      '<div class="btn-row"><button class="btn primary" id="paper-test-2">🖥️ Is paper ka test do</button></div>';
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
    main.innerHTML = topbar('Guess Paper', p.portion + ' — sab se zyada repeat honay walay sawal pehle') +
      '<div class="notice">🎯 Ye sawal past papers mein baar baar aaye hain — inhein achi tarah yaad karo. ' +
      '<b>' + guess.repeated.length + ' sawal</b> aik se zyada papers mein repeat hue. ' +
      'Note: bara collection paper chhotay papers se overlap karta hai, is liye repeat count mein woh bhi shamil hai.</div>' +
      '<div class="btn-row" style="margin:0 0 14px"><button class="btn primary" id="guess-test-20">Guess test 20 sawal</button>' +
      '<button class="btn navy" id="guess-test-50">Guess test 50 sawal</button></div>' +
      '<div class="btn-row" style="margin:0 0 16px">' + tabs + '</div>' +
      (items.length ? items.map(function (item, i) {
        return questionCard(item.question, { showAnswer: true, number: i + 1,
          badge: ' <span class="badge gold">×' + item.count + ' papers mein aaya</span>' });
      }).join('') : '<div class="card">Is subject mein sawal nahi mile.</div>');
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
    main.innerHTML = topbar('Study Plan', 'Roz ka schedule — kamzor subjects zyada repeat hongay') +
      '<div class="card"><h2>🗓️ Test date</h2>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">' +
      '<div style="flex:1;min-width:200px"><label>Test ki date choose karo</label>' +
      '<input type="date" id="test-date" value="' + esc(p.testDate || '') + '"></div>' +
      '<button class="btn primary" id="save-date">Save karo</button></div>' +
      (plan.countdown != null
        ? '<p style="margin-bottom:0">⏳ <b>' + (plan.countdown >= 0 ? plan.countdown + ' din baaki hain' : 'date guzar gayi') + '</b> — ' +
          (plan.countdown > 30 ? 'waqt hai, roz ka plan follow karo.' : plan.countdown > 7 ? 'ab guess paper + CBT tests zyada karo.' : 'sirf revision: guess paper, ghalat sawal, roz CBT.') + '</p>'
        : '<p class="muted" style="margin-bottom:0">Date set karne se countdown shuru ho jayega.</p>') +
      (prog.weak.length ? '<p>⚠️ Kamzor subjects: <b>' + esc(prog.weak.join(', ')) + '</b> — plan mein ye zyada aayenge.</p>'
        : '<p class="muted">Abhi weak subject data nahi — kuch tests do to plan smart ban jayega.</p>') +
      '</div>' +
      plan.days.map(function (day) {
        return '<div class="card" style="margin-top:14px"><h3 style="margin-top:0">' +
          (day.isToday ? '📌 Aaj — ' : '') + esc(day.date) + ' • Focus: ' + esc(day.focus) + '</h3>' +
          day.tasks.map(function (t, i) {
            var done = isPlanDone(day.date, i);
            return '<div class="switch-row"><span>' + (done ? '✅ ' : '⬜ ') + esc(t.label) + '</span>' +
              (day.isToday ? '<button class="btn" data-day-task="' + i + '">Shuru karo</button>' : '') + '</div>';
          }).join('') + '</div>';
      }).join('');
    bindPortionSwitch(main);
    document.getElementById('save-date').onclick = function () {
      p.testDate = document.getElementById('test-date').value;
      enqueue({ type: 'test-date' });
      saveDb(true); render();
      toast(p.testDate ? 'Test date save ho gayi — countdown shuru!' : 'Test date hata di');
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
    var subjectRows = E.SUBJECTS.map(function (s) {
      var b = prog.subjects[s];
      if (!b.total) return '<div class="bar-row"><span>' + esc(s) + '</span><div class="bar"></div><span class="muted">abhi nahi</span></div>';
      return '<div class="bar-row"><span>' + esc(s) + '</span><div class="bar"><div class="' +
        (b.percent < 50 ? 'weak' : b.percent < 75 ? 'mid' : '') + '" style="width:' + b.percent + '%"></div></div>' +
        '<b>' + b.percent + '%</b></div><div class="small muted" style="margin:-4px 0 6px 162px">' + b.correct + '/' + b.total + ' sahi</div>';
    }).join('');
    var recent = p.history.filter(function (h) { return h.portion === p.portion; }).slice(-10);
    var graph = recent.length
      ? '<div style="display:flex;gap:8px;align-items:flex-end;height:130px;padding-top:10px">' +
        recent.map(function (h) {
          var pct = h.total ? Math.round(h.correct / h.total * 100) : 0;
          return '<div style="flex:1;text-align:center"><div class="small"><b>' + pct + '%</b></div>' +
            '<div style="height:' + Math.max(6, pct) + 'px;background:' + (pct >= 60 ? 'var(--teal)' : pct >= 40 ? 'var(--warn)' : 'var(--bad)') +
            ';border-radius:6px 6px 0 0"></div><div class="small muted">' + esc(h.date.slice(5)) + '</div></div>';
        }).join('') + '</div>'
      : '<p class="muted">Abhi koi test nahi diya — pehla CBT test ya quiz do, graph yahan banega.</p>';
    var historyRows = p.history.slice().reverse().slice(0, 30).map(function (h) {
      return '<tr><td>' + esc(h.date) + '</td><td>' + esc(h.portion) + '</td><td>' + esc(h.title || h.kind) +
        '</td><td><b>' + h.correct + '/' + h.total + '</b></td><td>' +
        '<span class="badge ' + (h.percent >= 60 ? 'good' : h.percent >= 40 ? 'gold' : 'bad') + '">' + h.percent + '%</span></td></tr>';
    }).join('');
    main.innerHTML = topbar('Progress', p.portion + ' — subject scores, weak areas, history') +
      '<div class="grid cols4">' +
      statCard('🔥 Streak', streak + ' din', 'lagatar practice') +
      statCard('📝 Kul tests', prog.tests, prog.totalQuestions + ' sawal') +
      statCard('🎯 Overall', prog.overallPercent == null ? '—' : prog.overallPercent + '%', 'sab tests mila kar') +
      statCard('🏆 Best score', prog.bestPercent == null ? '—' : prog.bestPercent + '%', 'aakhri: ' + (prog.lastPercent == null ? '—' : prog.lastPercent + '%')) +
      '</div>' +
      '<div class="card" style="margin-top:16px"><h2>Subject-wise score</h2>' + subjectRows +
      (prog.weak.length ? '<div class="notice">⚠️ Weak areas: <b>' + esc(prog.weak.join(', ')) + '</b> — in subjects ka quiz zyada karo.</div>' : '') +
      (prog.strong.length ? '<p>💪 Strong subjects: <b>' + esc(prog.strong.join(', ')) + '</b></p>' : '') + '</div>' +
      '<div class="card" style="margin-top:16px"><h2>Aakhri 10 tests ka graph</h2>' + graph + '</div>' +
      '<div class="card" style="margin-top:16px"><h2>History</h2>' +
      (historyRows ? '<table><tr><th>Date</th><th>Portion</th><th>Test</th><th>Score</th><th>%</th></tr>' + historyRows + '</table>'
        : '<p class="muted">History khali hai.</p>') + '</div>';
    bindPortionSwitch(main);
  }

  /* ---------- bookmarks & search ---------- */
  function renderBookmarks(main) {
    var p = profile();
    var items = p.bookmarks.map(function (id) { return bank.byId[id]; }).filter(Boolean);
    var inPortion = items.filter(function (q) { return q.portion === p.portion; });
    main.innerHTML = topbar('Bookmarks ★', items.length + ' sawal save kiye hue hain') +
      (inPortion.length ? '<div class="btn-row" style="margin:0 0 16px"><button class="btn primary" id="bm-practice">▶️ ' +
        esc(p.portion) + ' bookmarks practice karo (' + inPortion.length + ')</button></div>' : '') +
      (items.length ? items.map(function (q, i) {
        return questionCard(q, { showAnswer: true, number: i + 1, badge: ' <span class="badge">' + esc(q.portion) + '</span>' });
      }).join('') : '<div class="card">Abhi koi bookmark nahi. Kisi sawal par ☆ dabao to woh yahan save ho jayega.</div>');
    bindPortionSwitch(main);
    bindBookmarks(main);
    var bp = document.getElementById('bm-practice');
    if (bp) bp.onclick = startBookmarkPractice;
  }
  function renderSearch(main) {
    var p = profile();
    var results = searchState.q ? E.searchBank(bank, searchState.both ? null : p.portion, searchState.q, 60) : [];
    main.innerHTML = topbar('Search 🔍', 'Poore question bank mein sawal ya topic dhundo') +
      '<div class="card"><label>Sawal / topic likho (misal: Khyber, shortcut, Quran)</label>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap"><input id="search-input" style="flex:1;min-width:220px" placeholder="Search karo..." value="' + esc(searchState.q) + '">' +
      '<button class="btn primary" id="search-go">Search</button></div>' +
      '<label style="display:flex;gap:8px;align-items:center;font-weight:600"><input type="checkbox" id="search-both" style="width:auto" ' +
      (searchState.both ? 'checked' : '') + '> Dono portions mein dhundo (Junior Clerk + Constable)</label></div>' +
      (searchState.q ? '<h2 style="margin-top:18px">' + results.length + ' sawal mile</h2>' +
        (results.length ? results.map(function (q, i) {
          return questionCard(q, { showAnswer: true, number: i + 1, badge: ' <span class="badge">' + esc(q.portion) + '</span>' });
        }).join('') : '<div class="card">Kuch nahi mila — doosra lafz try karo.</div>') : '');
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
    main.innerHTML = topbar('Profile', p.guest ? 'Guest mode — progress sirf isi device par hai' : p.email) +
      '<div class="card"><h2>👤 Meri maloomat</h2>' +
      '<label>Naam</label><input id="profile-name" value="' + esc(p.name || '') + '" placeholder="Apna naam">' +
      '<label>Default portion</label><select id="profile-portion">' +
      E.PORTIONS.map(function (portion) {
        return '<option' + (p.portion === portion ? ' selected' : '') + '>' + esc(portion) + '</option>';
      }).join('') + '</select>' +
      '<label>Test date</label><input type="date" id="profile-date" value="' + esc(p.testDate || '') + '">' +
      '<div class="btn-row"><button class="btn primary" id="profile-save">Save karo</button>' +
      '<button class="btn" id="logout">Logout</button></div></div>' +

      '<div class="card" style="margin-top:16px"><h2>☁️ Cloud Sync ' +
      (cloudOn ? '<span class="badge good">ON</span>' : '<span class="badge gold">OFF — setup baaki hai</span>') + '</h2>' +
      '<p class="muted">' + esc(window.CbtCloud ? CbtCloud.ACTIVATION_NOTE : '') + '</p>' +
      '<p class="small muted">Sync queue mein <b>' + pending + '</b> changes tayyar hain — cloud ON hotay hi ye bhej diye jayenge. ' +
      'Yehi account aagay NUMI TYPE mein bhi chalega (aik login, dono apps).</p>' +
      '<label>Supabase Project URL</label><input id="cloud-url" placeholder="https://xxxx.supabase.co" value="' + esc(cloud.url || '') + '">' +
      '<label>Supabase anon public key</label><input id="cloud-key" placeholder="eyJ..." value="' + esc(cloud.anonKey || '') + '">' +
      '<div class="btn-row"><button class="btn primary" id="cloud-save">Cloud settings save karo</button>' +
      '<button class="btn" id="cloud-push" ' + (cloudOn && !p.guest ? '' : 'disabled') + '>⬆️ Abhi sync karo (upload)</button>' +
      '<button class="btn" id="cloud-pull" ' + (cloudOn && !p.guest ? '' : 'disabled') + '>⬇️ Cloud se wapas lao (download)</button></div>' +
      '<div id="cloud-msg"></div>' +
      '<details style="margin-top:12px"><summary><b>Cloud ON karne ke steps (free, 5 minute)</b></summary>' +
      '<ol><li>supabase.com par free account banao, naya project banao.</li>' +
      '<li>SQL Editor mein <code>numi_progress</code> table banao (code app ke README mein hai).</li>' +
      '<li>Project Settings → API se <b>Project URL</b> aur <b>anon public key</b> copy karo.</li>' +
      '<li>Upar dono paste karke Save karo — bas, sync ON.</li></ol></details></div>' +

      '<div class="card" style="margin-top:16px"><h2>💾 Backup (export / import)</h2>' +
      '<p class="muted">Apna saara progress aik file mein save karo, ya purani backup file se wapas lao.</p>' +
      '<div class="btn-row"><button class="btn" id="export-btn">⬇️ Backup export karo</button>' +
      '<button class="btn" id="import-btn">⬆️ Backup import karo</button></div></div>' +

      '<div class="card" style="margin-top:16px"><h2>⚠️ Account delete</h2>' +
      '<p class="muted">Account aur is device ka saara progress delete ho jayega. Ye wapas nahi aayega.</p>' +
      '<button class="btn danger" id="delete-account">Mera account delete karo</button></div>';
    bindPortionSwitch(main);
    document.getElementById('profile-save').onclick = function () {
      p.name = document.getElementById('profile-name').value.trim();
      p.portion = document.getElementById('profile-portion').value;
      p.testDate = document.getElementById('profile-date').value;
      if (!p.guest && db.accounts[p.email]) db.accounts[p.email].name = p.name;
      enqueue({ type: 'profile' });
      saveDb(true); render(); toast('Profile save ho gaya ✓');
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
      toast(CbtCloud.isConfigured(db.cloud) ? 'Cloud settings save — sync ON ☁️' : 'Settings save, lekin URL/key adhoora hai');
    };
    var pushBtn = document.getElementById('cloud-push');
    if (pushBtn) pushBtn.onclick = function () { syncCloud(true); };
    var pullBtn = document.getElementById('cloud-pull');
    if (pullBtn) pullBtn.onclick = function () {
      var adapter = CbtCloud.createAdapter(db.cloud);
      if (!adapter) return;
      adapter.pull(p.email).then(function (row) {
        if (!row || !row.data) { toast('Cloud par is account ka data nahi mila'); return; }
        if (!confirm('Cloud wala progress is device par aa jayega (maujooda progress replace hoga). Theek hai?')) return;
        db.profiles[db.sessionKey] = Object.assign(defaultProfile(p.name, p.email, false), row.data);
        saveDb(true); render(); toast('Cloud se progress aa gaya ✓');
      }).catch(function (e) { toast('Cloud error: ' + e.message); });
    };
    document.getElementById('export-btn').onclick = exportBackup;
    document.getElementById('import-btn').onclick = importBackup;
    document.getElementById('delete-account').onclick = function () {
      if (!confirm('Pakka delete kar dein? Saara progress khatam ho jayega.')) return;
      if (!p.guest) delete db.accounts[p.email];
      delete db.profiles[db.sessionKey];
      db.sessionKey = null;
      saveDb(true); screen = 'home'; render();
      toast('Account delete ho gaya');
    };
  }
  function exportBackup() {
    if (window.cbtData && window.cbtData.exportData) {
      window.cbtData.exportData().then(function (ok) {
        toast(ok ? 'Backup file save ho gayi ✓' : 'Export cancel ho gaya');
      });
      return;
    }
    var blob = new Blob([JSON.stringify({ app: 'NUMI CBT Tayyari', exportedAt: new Date().toISOString(), data: db }, null, 2)],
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
        if (res && res.ok) { toast('Backup import ho gaya — app restart karo'); setTimeout(function () { location.reload(); }, 800); }
        else if (res && !res.canceled) toast('Import nahi hua: ' + (res.error || 'file sahi nahi'));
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
          saveDb(true); toast('Backup import ho gaya ✓'); render();
        } catch (e) { toast('Ye backup file sahi nahi hai'); }
      });
    };
    input.click();
  }
  function syncCloud(manual) {
    var p = profile();
    if (!p || p.guest || !window.CbtCloud) { if (manual) toast('Cloud ke liye pehle account se login karo'); return; }
    var adapter = CbtCloud.createAdapter(db.cloud);
    if (!adapter) { if (manual) toast('Cloud abhi OFF hai — Profile mein setup karo'); return; }
    if (!navigator.onLine) { if (manual) toast('Internet nahi hai — online hotay hi sync ho jayega'); return; }
    adapter.push(p.email, p).then(function () {
      db.syncQueue = db.syncQueue.map(function (op) {
        return op.status === 'pending' ? Object.assign({}, op, { status: 'done' }) : op;
      }).filter(function (op) { return op.status === 'pending'; });
      saveDb();
      if (manual) { toast('Cloud sync ho gaya ☁️✓'); render(); }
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
    main.innerHTML = topbar('Settings', 'App apni marzi se set karo') +
      '<div class="card">' +
      toggleRow('set-dark', '🌙 Dark mode', 'Aankhon ke liye araam deh', s.dark) +
      '<div class="switch-row"><div><b>🔠 Font size</b><div class="small muted">Lafz baray/chhotay karo</div></div>' +
      '<select id="set-font" style="width:auto">' +
      [14, 16, 18, 20].map(function (n) {
        return '<option value="' + n + '"' + (s.fontSize === n ? ' selected' : '') + '>' + n + 'px</option>';
      }).join('') + '</select></div>' +
      toggleRow('set-timer', '⏱️ CBT timer', 'Test mein waqt ki pabandi (asal CBT jaisa)', s.timer) +
      toggleRow('set-sound', '🔊 Sound', 'Sahi/ghalat jawab par awaz', s.sound) +
      toggleRow('set-reminder', '⏰ Roz quiz reminder', 'Roz quiz ki yaad dehani', s.reminderOn) +
      '<div class="switch-row"><div><b>Reminder time</b><div class="small muted">Is waqt ke baad reminder dikhega</div></div>' +
      '<input type="time" id="set-reminder-time" style="width:auto" value="' + esc(s.reminderTime || '19:00') + '"></div>' +
      '</div>' +
      '<div class="card" style="margin-top:16px"><h2>🔄 Updates</h2>' +
      '<p class="muted">App version <b>v' + APP_VERSION + '</b> • Question bank <b>' + esc(bankMeta.version || 'embedded') + '</b> (' +
      esc(bankCountsLine()) + ')</p>' +
      '<p class="muted">' + (navigator.onLine ? '● Online ho — naya version/bank check kar sakte ho.' : '○ Offline ho — sab kuch baghair internet chalta hai.') + '</p>' +
      (updateInfo ? '<div class="notice">🆕 Naya version v' + esc(updateInfo.version) + ' available hai. <button class="btn" id="dl-update2">Download karo</button></div>' : '') +
      (bankUpdateMsg ? '<div class="notice">' + esc(bankUpdateMsg) + '</div>' : '') +
      '<div class="btn-row"><button class="btn primary" id="check-updates">Abhi update check karo</button></div>' +
      '<div id="update-msg"></div></div>' +
      '<div class="card" style="margin-top:16px"><h2>ℹ️ About</h2>' +
      '<p><b>NUMI CBT Tayyari</b> v' + APP_VERSION + ' — Junior Clerk + Constable BPS-7 CBT tayyari.</p>' +
      '<p class="muted">Sawal TestPoint past papers se liye gaye hain. Jahan TestPoint ki answer key ghalat thi, wahan sahi jawab diya gaya hai aur note laga hai. ' +
      'App poori tarah offline chalta hai; internet sirf update check aur cloud sync ke liye chahiye.</p></div>';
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
    document.getElementById('set-reminder-time').onchange = function (e) {
      s.reminderTime = e.target.value; saveDb(); toast('Reminder time set ho gaya ⏰');
    };
    document.getElementById('check-updates').onclick = function () { checkUpdates(true); };
    var dl2 = document.getElementById('dl-update2');
    if (dl2) dl2.onclick = function () { openExternal(updateInfo.url); };
  }
  function renderHelp(main) {
    main.innerHTML = topbar('Help / Guide', 'App kaise use karein — simple guide') +
      '<div class="card">' +
      '<h2>Shuru kaise karoon?</h2><p>Upar se apna <b>portion</b> choose karo (Junior Clerk ya Constable BPS-7). ' +
      'Phir <b>Roz ka Quiz</b> se shuru karo, aur haftay mein 2–3 dafa <b>CBT Test</b> do.</p>' +
      '<h2>CBT Test</h2><p>Asal test jaisa: timer, question palette, flag (⚑) mushkil sawal ke liye. ' +
      'Junior Clerk pattern: English 30, Basic IT 30, G. Knowledge 20, Maths 10, Pak Study 10 (100 sawal mein). ' +
      'Waqt khatam honay par test khud submit ho jata hai. Result ke baad ghalat sawal sahi jawab ke saath parho.</p>' +
      '<h2>Quiz</h2><p>10/20 sawal, har jawab par foran sahi/ghalat. Roz ka quiz streak ke liye hai.</p>' +
      '<h2>Papers Parho</h2><p>Har past paper solved view mein — sahi jawab green. Mushkil sawal ☆ se bookmark kar lo.</p>' +
      '<h2>Guess Paper</h2><p>Jo sawal past papers mein baar baar aaye, woh pehle. Inhein yaad karna sab se faida mand hai.</p>' +
      '<h2>Study Plan + Progress</h2><p>Test date set karo, 7 din ka plan milega. Kamzor subjects plan mein zyada aayenge. ' +
      'Ghalat sawal khud dobara practice mein aate rahenge jab tak sahi na hon.</p>' +
      '<h2>Keyboard shortcuts</h2><p><span class="kbd">Ctrl</span>+<span class="kbd">K</span> command palette (koi bhi kaam jaldi shuru karo) • ' +
      '<span class="kbd">A</span>–<span class="kbd">E</span> jawab choose karo • ' +
      '<span class="kbd">←</span> <span class="kbd">→</span> pichla/agla sawal • <span class="kbd">F</span> flag</p>' +
      '<h2>Backup drag &amp; drop</h2><p>Backup file ko app par drag karke chor do — progress import ho jayega. ' +
      'Tumhara data device par encrypted save hota hai (safe storage).</p>' +
      '<h2>Offline / Online</h2><p>Install ke baad sab kuch baghair internet chalta hai — poora question bank app ke andar hai. ' +
      'Internet ho to Settings se naya version aur naye papers check kar sakte ho.</p>' +
      '<h2>Account + Cloud</h2><p>Account isi device par banta hai. Cloud sync ke liye free Supabase account chahiye — ' +
      'steps Profile → Cloud mein diye hain. Tab tak backup export karke apna progress safe rakho.</p>' +
      '</div>';
    bindPortionSwitch(main);
  }

  /* ---------- online update + bank check ---------- */
  function checkUpdates(manual) {
    var msgEl = document.getElementById('update-msg');
    function say(m) { if (msgEl) msgEl.innerHTML = '<div class="notice">' + esc(m) + '</div>'; if (manual) toast(m); }
    if (!navigator.onLine) { say('Internet nahi hai — offline mode mein sab chal raha hai.'); return; }
    var appCheck = fetch('https://api.github.com/repos/' + REPO + '/releases/latest')
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (rel) {
        var latest = String(rel.tag_name || '').replace(/^v/, '');
        if (latest && E.compareVersions(latest, APP_VERSION) > 0) {
          updateInfo = { version: latest, url: rel.html_url };
          say('Naya version v' + latest + ' available hai!');
        } else say('App up to date hai (v' + APP_VERSION + ') ✓');
      }).catch(function () { if (manual) say('Version check nahi ho saka — internet check karo.'); });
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
                bankUpdateMsg = '📚 Naye papers download ho gaye (' + meta.version + ') — app restart karo to naye sawal aa jayenge.';
                say(bankUpdateMsg);
              });
            }
            bankUpdateMsg = '📚 Naya question bank available hai (' + meta.version + ').';
            say(bankUpdateMsg);
          });
      }).catch(function () { /* bank check is best-effort */ });
    return Promise.all([appCheck, bankCheck]).then(function () { if (manual) render(); });
  }

  /* ---------- smart suggestion (rule-based; AI assistant is a later phase) ---------- */
  function smartSuggestion(prog, dueWrong, countdown) {
    if (dueWrong >= 5) return { text: dueWrong + ' ghalat sawal due hain — pehle inhein sahi karo, yehi number barhayenge.', action: 'wrong', btn: '↩️ Ghalat sawal practice karo' };
    if (prog.weak.length) return { text: 'Sab se kamzor subject ' + prog.weak[0] + ' hai (' + prog.subjects[prog.weak[0]].percent + '%) — aaj is ka quiz karo.', action: 'weak', btn: '⚡ ' + prog.weak[0] + ' quiz 20' };
    if (countdown != null && countdown >= 0 && countdown <= 7) return { text: 'Test qareeb hai (' + countdown + ' din) — guess paper test se revision karo.', action: 'guess', btn: '🎯 Guess test 50' };
    if (!prog.tests) return { text: 'Pehla qadam: roz ka quiz do, phir CBT test try karo.', action: 'daily', btn: '⚡ Roz ka quiz' };
    return { text: 'Sab theek ja raha hai — aaj aik full CBT test do asal mahol mein.', action: 'cbt', btn: '🖥️ CBT test 50' };
  }
  function smartSuggestionCard(prog, dueWrong, countdown) {
    var s = smartSuggestion(prog, dueWrong, countdown);
    return '<div class="card" style="margin-top:16px;border-color:var(--teal)"><h3 style="margin-top:0">💡 Aaj ki suggestion</h3>' +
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
      return { label: n[1], hint: 'screen kholo', run: function () { go(n[0]); } };
    });
    cmds.push(
      { label: '🖥️ CBT Test 50 shuru karo', hint: 'test', run: function () { startCbt(50); } },
      { label: '🖥️ CBT Test 100 (full) shuru karo', hint: 'test', run: function () { startCbt(100); } },
      { label: '⚡ Roz ka Quiz', hint: 'quiz', run: startDailyQuiz },
      { label: '⚡ Quiz 10 sawal', hint: 'quiz', run: function () { startQuiz(10); } },
      { label: '⚡ Quiz 20 sawal', hint: 'quiz', run: function () { startQuiz(20); } },
      { label: '🎯 Guess Paper Test 50', hint: 'guess', run: function () { startGuessTest(50); } },
      { label: '↩️ Ghalat sawal practice', hint: 'revision', run: startWrongPractice },
      { label: '🌙 Dark mode on/off', hint: 'settings', run: function () { p.settings.dark = !p.settings.dark; saveDb(); render(); } },
      { label: '🔄 Portion badlo (' + (p.portion === 'Junior Clerk' ? 'Constable BPS-7' : 'Junior Clerk') + ')', hint: 'portion',
        run: function () { p.portion = p.portion === 'Junior Clerk' ? 'Constable BPS-7' : 'Junior Clerk'; saveDb(); render(); } },
      { label: '🔄 Update check karo', hint: 'online', run: function () { go('settings'); checkUpdates(true); } },
      { label: '💾 Backup export karo', hint: 'backup', run: exportBackup }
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
    paletteEl.innerHTML = '<div class="palette-box"><input id="palette-input" placeholder="Command likho... (misal: guess, quiz, dark)">' +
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
      }).join('') || '<div class="muted" style="padding:14px">Koi command nahi mila</div>';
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
      if (!confirm('Backup import kar dein? Maujooda progress replace ho jayega.')) return;
      db = Object.assign({ accounts: {}, profiles: {}, sessionKey: null, cloud: (window.CbtCloud?CbtCloud.DEFAULT_CONFIG:null), syncQueue: [] }, data); if(!db.cloud && window.CbtCloud) db.cloud=CbtCloud.DEFAULT_CONFIG;
      saveDb(true);
      toast('Backup import ho gaya ✓');
      screen = 'home';
      render();
    } catch (e) { toast('Ye backup file sahi nahi hai'); }
  }
  var dropEl = null;
  window.addEventListener('dragover', function (e) {
    e.preventDefault();
    if (!dropEl) {
      dropEl = document.createElement('div');
      dropEl.className = 'drop-overlay';
      dropEl.textContent = '💾 Backup file yahan choro — progress import ho jayega';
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
      toast('⏰ Roz ka quiz baaki hai — aaj ka quiz kar lo!');
      if (window.cbtApp && window.cbtApp.notify) {
        window.cbtApp.notify('NUMI CBT Tayyari ⏰', 'Roz ka quiz baaki hai — streak qaim rakho!');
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
      else toast('Pehle login / guest mode choose karo');
    });
  }
  loadDb();
  if (window.cbtData && window.cbtData.recovered) {
    setTimeout(function () { toast('Data file kharab thi — backup se wapas le liya gaya ✓'); }, 600);
  }
  render();
  if (navigator.onLine) setTimeout(function () { checkUpdates(false); }, 2500);

  // Exposed for smoke tests.
  window.__cbt = { engine: E, bank: bank, bankMeta: bankMeta, go: go, db: function () { return db; } };
})();
