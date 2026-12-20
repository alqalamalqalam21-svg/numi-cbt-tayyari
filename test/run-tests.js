// Test Yourself — automated tests (node test/run-tests.js)
// Covers: bank integrity, CBT composition (JC pattern + Constable mixed),
// quiz, guess-paper frequency, scoring, progress, streak, study plan,
// wrong-question spaced repetition, local account auth, search, sync queue.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const E = require('../src/engine');

let passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) { passed++; }
  else { failed++; console.error('FAIL:', name); }
}
function canon(v) {
  if (Array.isArray(v)) return v.map(canon);
  if (v && typeof v === 'object') {
    const out = {};
    Object.keys(v).sort().forEach(k => { out[k] = canon(v[k]); });
    return out;
  }
  return v;
}
function eq(a, b, name) { ok(JSON.stringify(canon(a)) === JSON.stringify(canon(b)), name + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }

const raw = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'bank.json'), 'utf8'));
const meta = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'bank-version.json'), 'utf8'));
const bank = E.normalizeBank(raw, meta);

/* bank integrity */
const jcPapers = E.portionPapers(bank, 'Junior Clerk');
const constPapers = E.portionPapers(bank, 'Constable BPS-7');
const jcQs = E.portionQuestions(bank, 'Junior Clerk', false);
const constQs = E.portionQuestions(bank, 'Constable BPS-7', false);
console.log('Bank', meta.version, '| JC', jcPapers.length, 'papers', jcQs.length, 'Q | Constable', constPapers.length, 'papers', constQs.length, 'Q');
ok(jcPapers.length >= 16 && constPapers.length >= 9, 'both portions have papers');
ok(jcQs.length > 700 && constQs.length > 500, 'both portions have questions');
eq(meta.totalQuestions, jcQs.length + constQs.length, 'bank-version total matches bank');
const jcUsable = E.portionQuestions(bank, 'Junior Clerk', true);
const constUsable = E.portionQuestions(bank, 'Constable BPS-7', true);
ok(jcUsable.length / jcQs.length > 0.95, 'JC mostly usable (' + jcUsable.length + '/' + jcQs.length + ')');
ok(constUsable.length / constQs.length > 0.9, 'Constable mostly usable (' + constUsable.length + '/' + constQs.length + ')');
ok(jcUsable.every(q => q.answerIndex >= 0 && q.answerIndex < q.options.length), 'usable answers in range');
const jcSubjects = E.subjectCounts(bank, 'Junior Clerk');
E.SUBJECTS.forEach(s => ok(jcSubjects[s] >= E.JC_PATTERN[s], 'JC pool enough for 100Q pattern: ' + s + ' (' + jcSubjects[s] + ')'));

/* CBT composition — Junior Clerk pattern */
[50, 100].forEach(count => {
  for (let trial = 0; trial < 5; trial++) {
    const rng = E.mulberry32(1000 + trial * 7 + count);
    const { questions, composition, wanted } = E.composeCBT(bank, 'Junior Clerk', count, rng);
    eq(questions.length, count, 'JC CBT ' + count + ' length');
    eq(composition, wanted, 'JC CBT ' + count + ' composition == pattern ' + JSON.stringify(wanted));
    const stems = questions.map(q => E.normStem(q.question));
    eq(new Set(stems).size, count, 'JC CBT ' + count + ' no repeated question');
    ok(questions.every(q => q.portion === 'Junior Clerk' && q.usable), 'JC CBT only JC usable');
  }
});
eq(E.scalePattern(E.JC_PATTERN, 100), { English: 30, 'Basic IT Skills': 30, 'G. Knowledge': 20, 'Basic Mathematics': 10, 'Pak Study': 10 }, 'pattern 100 exact');
eq(E.scalePattern(E.JC_PATTERN, 50), { English: 15, 'Basic IT Skills': 15, 'G. Knowledge': 10, 'Basic Mathematics': 5, 'Pak Study': 5 }, 'pattern 50 exact');

/* CBT composition — Constable mixed */
[50, 100].forEach(count => {
  const { questions } = E.composeCBT(bank, 'Constable BPS-7', count, E.mulberry32(42 + count));
  eq(questions.length, count, 'Constable CBT ' + count + ' length');
  ok(questions.every(q => q.portion === 'Constable BPS-7'), 'Constable CBT only Constable');
  eq(new Set(questions.map(q => E.normStem(q.question))).size, count, 'Constable CBT no repeats');
});

/* quiz */
const quiz10 = E.pickQuiz(bank, 'Junior Clerk', 10, E.mulberry32(1));
eq(quiz10.length, 10, 'quiz 10 length');
const quizSubj = E.pickQuiz(bank, 'Constable BPS-7', 20, E.mulberry32(2), { subject: 'English' });
ok(quizSubj.length === 20 && quizSubj.every(q => q.subject === 'English'), 'subject quiz pure');
const preferId = jcUsable[0].id;
const quizPrefer = E.pickQuiz(bank, 'Junior Clerk', 10, E.mulberry32(3), { preferIds: [preferId] });
ok(quizPrefer.some(q => q.id === preferId), 'quiz preferIds included (wrong-repeat)');
const daily1 = E.pickQuiz(bank, 'Junior Clerk', 20, E.mulberry32(20261219)).map(q => q.id);
const daily2 = E.pickQuiz(bank, 'Junior Clerk', 20, E.mulberry32(20261219)).map(q => q.id);
eq(daily1, daily2, 'daily quiz deterministic for a seed');

/* guess paper frequency (synthetic, exact) */
const synth = E.normalizeBank({ papers: [
  { paper: 'P1', portion: 'Junior Clerk', questions: [
    { number: 1, question: 'Capital of Pakistan?', options: ['Lahore', 'Islamabad', 'Karachi', 'Peshawar'], correct_answer: 'B', subject: 'Pak Study' },
    { number: 2, question: 'Ctrl+C does?', options: ['Copy', 'Paste', 'Cut', 'Undo'], correct_answer: 'A', subject: 'Basic IT Skills' },
    { number: 3, question: 'Only once?', options: ['a', 'b', 'c', 'd'], correct_answer: 'A', subject: 'English' }
  ] },
  { paper: 'P2', portion: 'Junior Clerk', questions: [
    { number: 1, question: 'Capital of Pakistan?', options: ['Lahore', 'Islamabad', 'Karachi', 'Peshawar'], correct_answer: 'B', subject: 'Pak Study' },
    { number: 2, question: 'capital of pakistan', options: ['Lahore', 'Islamabad', 'Karachi', 'Peshawar'], correct_answer: 'B', subject: 'Pak Study' }
  ] },
  { paper: 'P3', portion: 'Junior Clerk', questions: [
    { number: 1, question: 'Capital of Pakistan?', options: ['Lahore', 'Islamabad', 'Karachi', 'Peshawar'], correct_answer: 'B', subject: 'Pak Study' },
    { number: 2, question: 'Ctrl+C does?', options: ['Copy', 'Paste', 'Cut', 'Undo'], correct_answer: 'A', subject: 'Basic IT Skills' }
  ] },
  { paper: 'C1', portion: 'Constable BPS-7', questions: [
    { number: 1, question: 'Capital of Pakistan?', options: ['Lahore', 'Islamabad', 'Karachi', 'Peshawar'], correct_answer: 'B', subject: 'Pak Study' }
  ] }
] });
const g = E.guessPaper(synth, 'Junior Clerk');
eq(g.all[0].count, 3, 'guess: most repeated counts distinct papers (dup in same paper once)');
eq(g.all[1].count, 2, 'guess: second repeated');
eq(g.repeated.length, 2, 'guess: repeated list');
eq(g.bySubject['Pak Study'][0].count, 3, 'guess: subject grouping');
eq(E.guessPaper(synth, 'Constable BPS-7').all[0].count, 1, 'guess: portions separate');
const gt = E.guessTest(synth, 'Junior Clerk', 3, E.mulberry32(5));
eq(gt.length, 3, 'guess test length');
ok(gt.some(q => q.question.startsWith('Capital')), 'guess test includes most repeated');
/* guess on real bank */
const realGuess = E.guessPaper(bank, 'Junior Clerk');
ok(realGuess.repeated.length > 20, 'real JC guess repeats found: ' + realGuess.repeated.length);
ok(realGuess.all[0].count >= 3, 'real JC top repeat count >= 3 (got ' + realGuess.all[0].count + ')');
console.log('Top JC guess:', realGuess.all[0].count + 'x', realGuess.all[0].question.question.slice(0, 70));

/* scoring */
const qs = quiz10;
const allRight = E.scoreTest(qs, qs.map(q => q.answerIndex));
eq([allRight.correct, allRight.percent, allRight.wrong.length], [10, 100, 0], 'score all right');
const none = E.scoreTest(qs, qs.map(() => null));
eq([none.correct, none.attempted, none.wrong.length], [0, 0, 10], 'score none attempted');
const half = E.scoreTest(qs, qs.map((q, i) => i < 5 ? q.answerIndex : (q.answerIndex + 1) % q.options.length));
eq(half.correct, 5, 'score half');
ok(Object.keys(half.bySubject).length >= 1, 'score bySubject present');

/* progress calc */
const history = [
  { date: '2026-12-17', portion: 'Junior Clerk', kind: 'cbt', total: 50, correct: 25, bySubject: { English: { total: 15, correct: 12 }, 'Basic Mathematics': { total: 5, correct: 1 } } },
  { date: '2026-12-18', portion: 'Junior Clerk', kind: 'quiz', total: 20, correct: 16, bySubject: { English: { total: 10, correct: 9 }, 'Basic Mathematics': { total: 10, correct: 3 } } },
  { date: '2026-12-18', portion: 'Constable BPS-7', kind: 'quiz', total: 20, correct: 20, bySubject: { English: { total: 20, correct: 20 } } }
];
const prog = E.progressCalc(history, 'Junior Clerk');
eq(prog.tests, 2, 'progress tests (portion filtered)');
eq(prog.overallPercent, Math.round(41 / 70 * 100), 'progress overall %');
eq(prog.subjects.English.percent, 84, 'progress English %');
ok(prog.weak.includes('Basic Mathematics'), 'progress weak area detected');
ok(prog.strong.includes('English'), 'progress strong detected');
eq(E.progressCalc([], 'Junior Clerk').overallPercent, null, 'progress empty safe');

/* streak */
eq(E.streakCalc(['2026-12-17', '2026-12-18', '2026-12-19'], new Date('2026-12-19T12:00:00')), 3, 'streak 3 incl today');
eq(E.streakCalc(['2026-12-17', '2026-12-18'], new Date('2026-12-19T12:00:00')), 2, 'streak alive via yesterday');
eq(E.streakCalc(['2026-12-10'], new Date('2026-12-19T12:00:00')), 0, 'streak broken');

/* wrong-question spaced repetition */
let queue = {};
queue = E.queueWrong(queue, 'q1', new Date('2026-12-19T10:00:00'));
eq(E.dueWrongIds(queue, new Date('2026-12-19T10:00:00')), [], 'wrong not due same day');
eq(E.dueWrongIds(queue, new Date('2026-12-20T10:00:00')), ['q1'], 'wrong due next day');
queue = E.queueCorrect(queue, 'q1', new Date('2026-12-20T10:00:00'));
eq(queue.q1.due, '2026-12-23', 'correct once -> +3 days');
queue = E.queueWrong(queue, 'q1', new Date('2026-12-23T10:00:00'));
eq(queue.q1.box, 0, 'wrong again resets box');
eq(queue.q1.wrongCount, 2, 'wrong count tracked');
for (let i = 0; i < 4; i++) queue = E.queueCorrect(queue, 'q1', new Date('2026-12-24T10:00:00'));
ok(!queue.q1, 'mastered after all boxes -> removed');

/* study plan */
const plan = E.studyPlan({ weakSubjects: ['Basic Mathematics'], wrongDue: 12, testDate: '2026-12-29', today: new Date('2026-12-19T10:00:00') });
eq(plan.days.length, 7, 'plan 7 days');
eq(plan.countdown, 10, 'plan countdown');
eq(plan.days[0].focus, 'Basic Mathematics', 'plan weak subject first');
ok(plan.days[0].tasks.some(t => t.kind === 'quiz'), 'plan has daily quiz');
ok(plan.days.some(d => d.tasks.some(t => t.kind === 'cbt')), 'plan has CBT days');
ok(plan.days[6].tasks.some(t => t.kind === 'guess'), 'plan day 7 guess test');
const mathDays = plan.days.filter(d => d.focus === 'Basic Mathematics').length;
const engDays = plan.days.filter(d => d.focus === 'English').length;
ok(mathDays > engDays, 'weak subject repeats more (' + mathDays + ' vs ' + engDays + ')');
eq(E.daysUntil('', new Date()), null, 'countdown no date safe');

/* local account auth (hash done by caller, like the app) */
function hash(salt, pass) { return crypto.createHash('sha256').update(salt + ':' + pass).digest('hex'); }
ok(E.validEmail('a@b.com') && !E.validEmail('not-an-email') && !E.validEmail('a@b'), 'email validation');
const salt = crypto.randomBytes(16).toString('hex');
const rec = E.makeAccount('User@Example.com ', 'Test User', salt, hash(salt, 'secret123'));
eq(rec.email, 'user@example.com', 'account email normalised');
ok(E.verifyHash(rec, hash(salt, 'secret123')), 'login correct password');
ok(!E.verifyHash(rec, hash(salt, 'wrong-pass')), 'login wrong password rejected');
ok(!JSON.stringify(rec).includes('secret123'), 'password never stored in plain text');

/* search */
const hits = E.searchBank(bank, 'Junior Clerk', 'Khyber', 20);
ok(hits.length > 0 && hits.every(q => q.portion === 'Junior Clerk'), 'search portion-scoped (' + hits.length + ' hits)');
eq(E.searchBank(bank, 'Junior Clerk', 'zzzqqqxx', 20).length, 0, 'search no hits safe');
eq(E.searchBank(bank, null, '', 20).length, 0, 'search empty safe');

/* sync queue + versions */
let sq = E.enqueueSync([], { type: 'result' });
sq = E.enqueueSync(sq, { type: 'bookmarks' });
eq(E.pendingSync(sq).length, 2, 'sync queue pending');
ok(E.compareVersions('1.1.0', '1.0.0') > 0 && E.compareVersions('1.0.0', '1.0.0') === 0 && E.compareVersions('0.9.9', '1.0.0') < 0, 'version compare');

/* encrypted local storage at rest */
const os = require('os');
const { createDataStore } = require('../lib/datastore');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'numicbt-store-'));
const key = crypto.randomBytes(32);
const store1 = createDataStore(tmpDir, key);
store1.save({ accounts: { 'a@b.com': { hash: 'deadbeef' } }, profiles: { guest: { name: 'SecretName' } } });
const onDisk = fs.readFileSync(path.join(tmpDir, 'numicbt-data.json'), 'utf8');
ok(onDisk.includes('"enc":"aes-256-gcm"'), 'store file is encrypted envelope');
ok(!onDisk.includes('SecretName') && !onDisk.includes('a@b.com'), 'no plain-text user data on disk');
const store2 = createDataStore(tmpDir, key);
eq(store2.load().data.profiles.guest.name, 'SecretName', 'encrypted store roundtrip');
const storeWrong = createDataStore(tmpDir, crypto.randomBytes(32));
eq(storeWrong.load().data, {}, 'wrong key cannot read store (no crash, no leak)');
// legacy plain store still loads (migration), then re-saves encrypted
const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'numicbt-store2-'));
fs.writeFileSync(path.join(tmpDir2, 'numicbt-data.json'), JSON.stringify({ profiles: { guest: { name: 'Old' } } }));
const store3 = createDataStore(tmpDir2, key);
eq(store3.load().data.profiles.guest.name, 'Old', 'legacy plain store loads');
store3.save(store3.load().data);
ok(fs.readFileSync(path.join(tmpDir2, 'numicbt-data.json'), 'utf8').includes('aes-256-gcm'), 'legacy store re-saved encrypted');


/* Phase 3: result summary, series, topics, calendar, goal, mistake schedule */
const sc3 = E.scoreTest(qs, qs.map((q,i)=> i<4?q.answerIndex:(i<7?(q.answerIndex+1)%q.options.length:null)));
eq([sc3.correct, sc3.wrongOnly, sc3.skipped, sc3.accuracy], [4,3,3,57], 'score correct/wrong/skipped/accuracy');
ok(sc3.byTopic && Object.keys(sc3.byTopic).length>=1, 'score byTopic present');
const sum3 = E.resultSummary(sc3, 125);
eq([sum3.wrong, sum3.skipped, sum3.seconds], [3,3,125], 'result summary');
eq(E.scoreSeries(history,'Junior Clerk',14).map(x=>x.percent), [50,80], 'score series portion filtered');
const th = [{date:'2026-12-19',portion:'Junior Clerk',total:10,correct:2,byTopic:{'Shortcuts':{total:10,correct:2,subject:'Basic IT Skills'}}},
{date:'2026-12-19',portion:'Constable BPS-7',total:10,correct:10,byTopic:{'Shortcuts':{total:10,correct:10,subject:'Basic IT Skills'}}}];
eq(E.topicProgress(th,'Junior Clerk').weak[0].name, 'Shortcuts', 'weak topic detected, portions separate');
const cal = E.streakCalendar(['2026-12-19','2026-12-20'], new Date('2026-12-20T12:00:00'), 28);
eq([cal.length, cal[27].active, cal[27].isToday, cal[26].active], [28,true,true,true], 'streak calendar 28 days');
const goal = E.dailyGoalCalc([{date:'2026-12-20',total:15},{date:'2026-12-19',total:50}], 20, new Date('2026-12-20T12:00:00'));
eq([goal.done, goal.left, goal.percent, goal.met], [15,5,75,false], 'daily goal calc');
let mq={}; mq=E.queueWrong(mq,'a',new Date('2026-12-19T10:00:00')); mq=E.queueWrong(mq,'b',new Date('2026-12-20T10:00:00'));
const sched=E.mistakeSchedule(mq,new Date('2026-12-20T10:00:00'));
eq([sched.total,sched.dueToday,sched.dueTomorrow], [2,1,1], 'mistake schedule due counts');
eq(sched.boxes.map(b=>b.days), [1,3,7,14], 'mistake schedule boxes 1/3/7/14');

console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
