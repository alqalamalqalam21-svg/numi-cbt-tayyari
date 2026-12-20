// Test Yourself — pure engine (no DOM, no Electron).
// Runs in the renderer (window.CbtEngine) and in Node tests (module.exports).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CbtEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PORTIONS = ['Junior Clerk', 'Constable BPS-7'];
  var SUBJECTS = ['English', 'Basic IT Skills', 'G. Knowledge', 'Basic Mathematics', 'Pak Study'];
  // Junior Clerk CBT pattern (per 100 questions), from the master bank.
  var JC_PATTERN = { 'English': 30, 'Basic IT Skills': 30, 'G. Knowledge': 20, 'Basic Mathematics': 10, 'Pak Study': 10 };

  /* ---------- rng ---------- */
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rng) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ---------- bank normalisation ---------- */
  function normStem(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function answerIndex(q) {
    var a = q && q.correct_answer;
    if (!a || typeof a !== 'string') return -1;
    var idx = 'ABCDE'.indexOf(a.trim().toUpperCase());
    if (idx < 0 || !Array.isArray(q.options) || idx >= q.options.length) return -1;
    return idx;
  }
  // raw = parsed question-bank.json. Returns a normalised bank object.
  function normalizeBank(raw, meta) {
    var papers = (raw.papers || []).map(function (p, pi) {
      var portion = p.portion || 'Junior Clerk';
      var questions = (p.questions || []).map(function (q, qi) {
        var ai = answerIndex(q);
        var options = Array.isArray(q.options) ? q.options.map(String) : [];
        return {
          id: 'p' + pi + 'q' + (q.number != null ? q.number : qi + 1),
          paperIndex: pi,
          number: q.number != null ? q.number : qi + 1,
          portion: portion,
          subject: q.subject || 'G. Knowledge',
          topic: q.topic || '', explanation: q.explanation || '',
          question: String(q.question || ''),
          options: options,
          answerIndex: ai,
          keyNote: q.key_note || null,
          keyCorrected: !!q.key_corrected,
          // Usable in tests/quizzes: real MCQ with a known correct answer.
          usable: options.length >= 3 && ai >= 0 && String(q.question || '').trim().length > 0
        };
      });
      return {
        index: pi,
        title: p.paper || ('Paper ' + (pi + 1)),
        date: p.date || '',
        portion: portion,
        note: p.note || null,
        questions: questions
      };
    });
    var byId = {};
    papers.forEach(function (p) { p.questions.forEach(function (q) { byId[q.id] = q; }); });
    return {
      meta: meta || {},
      source: raw.source || '',
      papers: papers,
      byId: byId,
      portions: PORTIONS.slice(),
      subjects: SUBJECTS.slice()
    };
  }
  function portionPapers(bank, portion) {
    return bank.papers.filter(function (p) { return p.portion === portion; });
  }
  function portionQuestions(bank, portion, usableOnly) {
    var out = [];
    portionPapers(bank, portion).forEach(function (p) {
      p.questions.forEach(function (q) { if (!usableOnly || q.usable) out.push(q); });
    });
    return out;
  }
  function subjectCounts(bank, portion) {
    var counts = {};
    SUBJECTS.forEach(function (s) { counts[s] = 0; });
    portionQuestions(bank, portion, true).forEach(function (q) {
      counts[q.subject] = (counts[q.subject] || 0) + 1;
    });
    return counts;
  }

  /* ---------- CBT composition ---------- */
  // Scale a pattern (per-100 weights) to `count`, keeping the total exact.
  function scalePattern(weights, count) {
    var keys = Object.keys(weights);
    var totalW = keys.reduce(function (s, k) { return s + weights[k]; }, 0);
    var out = {}, assigned = 0;
    keys.forEach(function (k) {
      out[k] = Math.floor(weights[k] / totalW * count);
      assigned += out[k];
    });
    // Give the remainder to the largest fractional parts.
    var frac = keys.map(function (k) {
      return { k: k, f: weights[k] / totalW * count - out[k] };
    }).sort(function (a, b) { return b.f - a.f; });
    var i = 0;
    while (assigned < count && frac.length) { out[frac[i % frac.length].k]++; assigned++; i++; }
    return out;
  }
  function dedupeByStem(questions) {
    var seen = {}, out = [];
    questions.forEach(function (q) {
      var key = normStem(q.question);
      if (key && !seen[key]) { seen[key] = 1; out.push(q); }
    });
    return out;
  }
  // Compose a CBT test. Junior Clerk follows the official pattern;
  // Constable is mixed in proportion to its bank subject share.
  // No repeated question text inside one test. If a subject pool is too
  // small, the shortfall is filled from the other subjects.
  function composeCBT(bank, portion, count, rng) {
    rng = rng || Math.random;
    var pool = portionQuestions(bank, portion, true);
    var weights = portion === 'Junior Clerk' ? JC_PATTERN : subjectCounts(bank, portion);
    var want = scalePattern(weights, count);
    var bySubject = {};
    SUBJECTS.forEach(function (s) { bySubject[s] = []; });
    dedupeByStem(pool).forEach(function (q) {
      if (!bySubject[q.subject]) bySubject[q.subject] = [];
      bySubject[q.subject].push(q);
    });
    var picked = [], usedStems = {};
    Object.keys(want).forEach(function (s) {
      var candidates = shuffle(bySubject[s] || [], rng);
      var take = candidates.slice(0, want[s]);
      take.forEach(function (q) { usedStems[normStem(q.question)] = 1; picked.push(q); });
    });
    if (picked.length < count) {
      var rest = shuffle(dedupeByStem(pool).filter(function (q) {
        return !usedStems[normStem(q.question)];
      }), rng);
      picked = picked.concat(rest.slice(0, count - picked.length));
    }
    picked = shuffle(picked.slice(0, count), rng);
    var composition = {};
    picked.forEach(function (q) { composition[q.subject] = (composition[q.subject] || 0) + 1; });
    return { questions: picked, composition: composition, wanted: want };
  }
  // Small quiz / practice set. opts: {subject, preferIds} — preferIds
  // (e.g. wrong-question repeat) are placed first, then random fill.
  function pickQuiz(bank, portion, count, rng, opts) {
    rng = rng || Math.random; opts = opts || {};
    var pool = dedupeByStem(portionQuestions(bank, portion, true));
    if (opts.subject) pool = pool.filter(function (q) { return q.subject === opts.subject; });
    var picked = [], used = {};
    (opts.preferIds || []).forEach(function (id) {
      var q = bank.byId[id];
      if (q && q.usable && q.portion === portion && !used[normStem(q.question)]) {
        if (!opts.subject || q.subject === opts.subject) {
          used[normStem(q.question)] = 1; picked.push(q);
        }
      }
    });
    var rest = shuffle(pool.filter(function (q) { return !used[normStem(q.question)]; }), rng);
    picked = picked.concat(rest.slice(0, Math.max(0, count - picked.length)));
    return shuffle(picked.slice(0, count), rng);
  }

  /* ---------- guess paper (most repeated) ---------- */
  // Frequency = number of distinct papers (in this portion) containing the
  // same question text. Returns subject-grouped, most-repeated first.
  function guessPaper(bank, portion, perSubject) {
    var map = {};
    portionPapers(bank, portion).forEach(function (p) {
      var seenInPaper = {};
      p.questions.forEach(function (q) {
        if (!q.usable) return;
        var key = normStem(q.question);
        if (!key || seenInPaper[key]) return;
        seenInPaper[key] = 1;
        if (!map[key]) map[key] = { question: q, count: 0, papers: [] };
        map[key].count++;
        map[key].papers.push(p.title);
      });
    });
    var all = Object.keys(map).map(function (k) { return map[k]; })
      .sort(function (a, b) { return b.count - a.count || a.question.question.localeCompare(b.question.question); });
    var bySubject = {};
    SUBJECTS.forEach(function (s) { bySubject[s] = []; });
    all.forEach(function (item) {
      var s = item.question.subject;
      if (!bySubject[s]) bySubject[s] = [];
      if (!perSubject || bySubject[s].length < perSubject) bySubject[s].push(item);
    });
    return { all: all, bySubject: bySubject, repeated: all.filter(function (i) { return i.count > 1; }) };
  }
  function guessTest(bank, portion, count, rng) {
    rng = rng || Math.random;
    var guess = guessPaper(bank, portion);
    // Most-repeated first; if repeats are fewer than count, top up with
    // the next most frequent (count 1) questions, still subject-mixed.
    var top = guess.all.slice(0, Math.max(count, Math.min(guess.all.length, count * 2)));
    var picked = shuffle(top.slice(0, count), rng);
    if (picked.length < count) {
      var extra = pickQuiz(bank, portion, count - picked.length, rng);
      var used = {};
      picked.forEach(function (q) { used[q.id] = 1; });
      picked = picked.concat(extra.filter(function (q) { return !used[q.id]; }));
    }
    return picked.map(function (item) { return item.question || item; });
  }

  /* ---------- scoring & progress ---------- */
  // answers: array aligned with questions, choice index or null.
  function scoreTest(questions, answers) {
    var correct = 0, attempted = 0, skipped = 0, bySubject = {}, byTopic = {}, wrong = [];
    questions.forEach(function (q, i) {
      var choice = answers[i];
      if (!bySubject[q.subject]) bySubject[q.subject] = { total: 0, correct: 0, attempted: 0 };
      bySubject[q.subject].total++;
      var topic = q.topic || q.subject;
      if (!byTopic[topic]) byTopic[topic] = { total: 0, correct: 0, attempted: 0, subject: q.subject };
      byTopic[topic].total++;
      if (choice != null && choice >= 0) {
        attempted++;
        bySubject[q.subject].attempted++; byTopic[topic].attempted++;
        if (choice === q.answerIndex) { correct++; bySubject[q.subject].correct++; byTopic[topic].correct++; }
        else wrong.push({ question: q, choice: choice });
      } else {
        skipped++;
        wrong.push({ question: q, choice: null });
      }
    });
    Object.keys(bySubject).forEach(function (s) {
      var b = bySubject[s];
      b.percent = b.total ? Math.round(b.correct / b.total * 100) : 0;
    });
    Object.keys(byTopic).forEach(function (s) {
      var b = byTopic[s];
      b.percent = b.total ? Math.round(b.correct / b.total * 100) : 0;
    });
    return {
      total: questions.length, attempted: attempted, correct: correct,
      skipped: skipped, wrongOnly: attempted - correct,
      accuracy: attempted ? Math.round(correct / attempted * 100) : 0,
      wrongCount: questions.length - correct,
      percent: questions.length ? Math.round(correct / questions.length * 100) : 0,
      bySubject: bySubject, byTopic: byTopic, wrong: wrong
    };
  }
  // history: [{date:'YYYY-MM-DD', portion, kind, total, correct, bySubject}]
  function progressCalc(history, portion) {
    var rows = (history || []).filter(function (h) { return !portion || h.portion === portion; });
    var subjects = {};
    SUBJECTS.forEach(function (s) { subjects[s] = { total: 0, correct: 0, percent: null }; });
    var totalQ = 0, totalC = 0;
    rows.forEach(function (h) {
      totalQ += h.total || 0; totalC += h.correct || 0;
      Object.keys(h.bySubject || {}).forEach(function (s) {
        if (!subjects[s]) subjects[s] = { total: 0, correct: 0, percent: null };
        subjects[s].total += h.bySubject[s].total || 0;
        subjects[s].correct += h.bySubject[s].correct || 0;
      });
    });
    Object.keys(subjects).forEach(function (s) {
      var b = subjects[s];
      b.percent = b.total ? Math.round(b.correct / b.total * 100) : null;
    });
    var weak = Object.keys(subjects)
      .filter(function (s) { return subjects[s].total >= 5 && subjects[s].percent < 60; })
      .sort(function (a, b) { return subjects[a].percent - subjects[b].percent; });
    var strong = Object.keys(subjects)
      .filter(function (s) { return subjects[s].total >= 5 && subjects[s].percent >= 75; })
      .sort(function (a, b) { return subjects[b].percent - subjects[a].percent; });
    return {
      tests: rows.length, totalQuestions: totalQ, totalCorrect: totalC,
      overallPercent: totalQ ? Math.round(totalC / totalQ * 100) : null,
      subjects: subjects, weak: weak, strong: strong,
      bestPercent: rows.length ? Math.max.apply(null, rows.map(function (h) {
        return h.total ? Math.round(h.correct / h.total * 100) : 0;
      })) : null,
      lastPercent: rows.length ? Math.round(rows[rows.length - 1].correct / Math.max(1, rows[rows.length - 1].total) * 100) : null
    };
  }
  function dateKey(d) {
    var x = d instanceof Date ? d : new Date(d);
    return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
  }
  // Consecutive-day streak ending today (or yesterday, if today not done yet).
  function streakCalc(activityDates, today) {
    var set = {};
    (activityDates || []).forEach(function (d) { set[d] = 1; });
    var cursor = new Date(today || new Date());
    if (!set[dateKey(cursor)]) cursor.setDate(cursor.getDate() - 1);
    var streak = 0;
    while (set[dateKey(cursor)]) { streak++; cursor.setDate(cursor.getDate() - 1); }
    return streak;
  }

  /* ---------- wrong-question spaced repetition ---------- */
  var BOX_DAYS = [1, 3, 7, 14];
  // queue: {questionId: {box, due:'YYYY-MM-DD', wrongCount}}
  function queueWrong(queue, questionId, today) {
    var q = Object.assign({}, queue || {});
    var item = q[questionId] || { box: 0, wrongCount: 0 };
    item.box = 0;
    item.wrongCount = (item.wrongCount || 0) + 1;
    var d = new Date(today || new Date()); d.setDate(d.getDate() + BOX_DAYS[0]);
    item.due = dateKey(d);
    q[questionId] = item;
    return q;
  }
  function queueCorrect(queue, questionId, today) {
    var q = Object.assign({}, queue || {});
    var item = q[questionId];
    if (!item) return q;
    item = Object.assign({}, item);
    item.box = (item.box || 0) + 1;
    if (item.box >= BOX_DAYS.length) { delete q[questionId]; return q; }
    var d = new Date(today || new Date()); d.setDate(d.getDate() + BOX_DAYS[item.box]);
    item.due = dateKey(d);
    q[questionId] = item;
    return q;
  }
  function dueWrongIds(queue, today) {
    var t = dateKey(today || new Date());
    return Object.keys(queue || {})
      .filter(function (id) { return queue[id].due <= t; })
      .sort(function (a, b) { return queue[a].due < queue[b].due ? -1 : 1; });
  }


  /* ---------- Phase 3: result / progress / mistake bank / goal ---------- */
  function scoreSeries(history, portion, limit) {
    return (history || []).filter(function (h) { return !portion || h.portion === portion; })
      .slice(-(limit || 14)).map(function (h) {
        return { date: h.date, percent: h.total ? Math.round(h.correct / h.total * 100) : 0,
          correct: h.correct || 0, total: h.total || 0, kind: h.kind || '' };
      });
  }
  function topicProgress(history, portion) {
    var topics = {};
    (history || []).filter(function (h) { return !portion || h.portion === portion; }).forEach(function (h) {
      Object.keys(h.byTopic || {}).forEach(function (name) {
        if (!topics[name]) topics[name] = { name: name, subject: h.byTopic[name].subject || '', total: 0, correct: 0 };
        topics[name].total += h.byTopic[name].total || 0;
        topics[name].correct += h.byTopic[name].correct || 0;
      });
    });
    var rows = Object.keys(topics).map(function (k) {
      var b = topics[k]; b.percent = b.total ? Math.round(b.correct / b.total * 100) : 0; return b;
    }).sort(function (a, b) { return a.percent - b.percent || b.total - a.total; });
    return { rows: rows, weak: rows.filter(function (r) { return r.total >= 3 && r.percent < 60; }) };
  }
  function streakCalendar(activityDates, today, days) {
    var set = {}; (activityDates || []).forEach(function (d) { set[d] = 1; });
    var out = [], end = new Date(today || new Date());
    for (var i = (days || 28) - 1; i >= 0; i--) {
      var d = new Date(end); d.setDate(d.getDate() - i);
      out.push({ date: dateKey(d), day: d.getDate(), active: !!set[dateKey(d)], isToday: i === 0 });
    }
    return out;
  }
  function dailyGoalCalc(history, goal, today) {
    var key = dateKey(today || new Date());
    var done = (history || []).filter(function (h) { return h.date === key; })
      .reduce(function (s, h) { return s + (h.total || 0); }, 0);
    var g = Math.max(1, Number(goal) || 20);
    return { goal: g, done: done, left: Math.max(0, g - done),
      percent: Math.min(100, Math.round(done / g * 100)), met: done >= g };
  }
  function mistakeSchedule(queue, today) {
    var t = dateKey(today || new Date());
    var tomorrow = new Date(today || new Date()); tomorrow.setDate(tomorrow.getDate() + 1);
    var week = new Date(today || new Date()); week.setDate(week.getDate() + 7);
    var rows = Object.keys(queue || {}).map(function (id) {
      var it = queue[id] || {};
      return { id: id, box: it.box || 0, due: it.due || t, wrongCount: it.wrongCount || 0,
        nextInDays: BOX_DAYS[Math.min(it.box || 0, BOX_DAYS.length - 1)] };
    }).sort(function (a, b) { return a.due < b.due ? -1 : 1; });
    return { total: rows.length, rows: rows,
      dueToday: rows.filter(function (r) { return r.due <= t; }).length,
      dueTomorrow: rows.filter(function (r) { return r.due === dateKey(tomorrow); }).length,
      dueThisWeek: rows.filter(function (r) { return r.due > t && r.due <= dateKey(week); }).length,
      boxes: BOX_DAYS.map(function (d, i) { return { box: i, days: d,
        count: rows.filter(function (r) { return r.box === i; }).length }; }) };
  }
  function resultSummary(score, seconds) {
    score = score || {};
    return { percent: score.percent || 0, correct: score.correct || 0,
      wrong: score.wrongOnly != null ? score.wrongOnly : Math.max(0, (score.attempted || 0) - (score.correct || 0)),
      skipped: score.skipped || 0, attempted: score.attempted || 0, total: score.total || 0,
      accuracy: score.accuracy || 0, seconds: Math.max(0, Math.round(seconds || 0)) };
  }

  /* ---------- study plan ---------- */
  function daysUntil(testDate, today) {
    if (!testDate) return null;
    var a = new Date(dateKey(today || new Date()) + 'T00:00:00');
    var b = new Date(testDate + 'T00:00:00');
    if (isNaN(b)) return null;
    return Math.round((b - a) / 86400000);
  }
  // 7-day plan: weak subjects appear twice as often; CBT every other day;
  // wrong-repeat + paper reading daily. Deterministic for a given input.
  function studyPlan(opts) {
    opts = opts || {};
    var today = opts.today ? new Date(opts.today) : new Date();
    var weak = (opts.weakSubjects || []).filter(function (s) { return SUBJECTS.indexOf(s) >= 0; });
    var rotation = [];
    SUBJECTS.forEach(function (s) { rotation.push(s); if (weak.indexOf(s) >= 0) rotation.push(s); });
    if (weak.length) rotation = weak.concat(rotation); // weak first today
    var days = [];
    for (var i = 0; i < 7; i++) {
      var d = new Date(today); d.setDate(d.getDate() + i);
      var focus = rotation[i % rotation.length];
      var tasks = [
        { kind: 'quiz', label: 'Quiz 20 — ' + focus, subject: focus, count: 20 },
        { kind: 'paper', label: 'Read one past paper (solved)', count: 1 }
      ];
      if ((opts.wrongDue || 0) > 0 || i > 0) {
        tasks.push({ kind: 'wrong', label: 'Practice wrong questions again', count: Math.min(20, Math.max(5, opts.wrongDue || 10)) });
      }
      if (i % 2 === 1) tasks.push({ kind: 'cbt', label: 'CBT test 50 questions (with timer)', count: 50 });
      if (i === 6) tasks.push({ kind: 'guess', label: 'Guess paper test 50', count: 50 });
      days.push({ date: dateKey(d), focus: focus, tasks: tasks, isToday: i === 0 });
    }
    return { days: days, countdown: daysUntil(opts.testDate, today), weak: weak };
  }

  /* ---------- search ---------- */
  function searchBank(bank, portion, query, limit) {
    var q = normStem(query);
    if (!q) return [];
    var terms = q.split(' ');
    var out = [];
    var pool = portion ? portionQuestions(bank, portion, false) : bank.papers.reduce(function (a, p) { return a.concat(p.questions); }, []);
    for (var i = 0; i < pool.length && out.length < (limit || 100); i++) {
      var item = pool[i];
      var hay = normStem(item.question + ' ' + item.options.join(' ') + ' ' + item.topic + ' ' + item.subject);
      if (terms.every(function (t) { return hay.indexOf(t) >= 0; })) out.push(item);
    }
    return out;
  }

  /* ---------- local account (hashing done by caller) ---------- */
  function validEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
  }
  function makeAccount(email, name, salt, hashHex) {
    return {
      email: String(email).trim().toLowerCase(),
      name: String(name || '').trim(),
      salt: salt, hash: hashHex,
      createdAt: new Date().toISOString()
    };
  }
  function verifyHash(record, hashHex) {
    if (!record || !record.hash || !hashHex) return false;
    var a = String(record.hash), b = String(hashHex);
    if (a.length !== b.length) return false;
    var diff = 0;
    for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
  }

  /* ---------- sync queue (cloud-ready structure) ---------- */
  function enqueueSync(queue, op) {
    var q = (queue || []).slice();
    q.push(Object.assign({ id: 'op-' + Date.now() + '-' + q.length, at: new Date().toISOString(), status: 'pending' }, op));
    return q.slice(-500); // keep the queue bounded
  }
  function pendingSync(queue) {
    return (queue || []).filter(function (op) { return op.status === 'pending'; });
  }

  function compareVersions(a, b) {
    var pa = String(a || '0').replace(/^v/, '').split('.').map(Number);
    var pb = String(b || '0').replace(/^v/, '').split('.').map(Number);
    for (var i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1;
    }
    return 0;
  }

  return {
    PORTIONS: PORTIONS, SUBJECTS: SUBJECTS, JC_PATTERN: JC_PATTERN, BOX_DAYS: BOX_DAYS,
    mulberry32: mulberry32, shuffle: shuffle, normStem: normStem,
    normalizeBank: normalizeBank, portionPapers: portionPapers,
    portionQuestions: portionQuestions, subjectCounts: subjectCounts,
    scalePattern: scalePattern, composeCBT: composeCBT, pickQuiz: pickQuiz,
    guessPaper: guessPaper, guessTest: guessTest,
    scoreTest: scoreTest, progressCalc: progressCalc, streakCalc: streakCalc,
    scoreSeries: scoreSeries, topicProgress: topicProgress, streakCalendar: streakCalendar,
    dailyGoalCalc: dailyGoalCalc, mistakeSchedule: mistakeSchedule, resultSummary: resultSummary,
    dateKey: dateKey, queueWrong: queueWrong, queueCorrect: queueCorrect,
    dueWrongIds: dueWrongIds, daysUntil: daysUntil, studyPlan: studyPlan,
    searchBank: searchBank, validEmail: validEmail, makeAccount: makeAccount,
    verifyHash: verifyHash, enqueueSync: enqueueSync, pendingSync: pendingSync,
    compareVersions: compareVersions
  };
});
