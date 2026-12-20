# Test Yourself

Junior Clerk + Constable BPS-7 CBT test preparation — desktop Windows app (Electron).
Simple English + Roman Urdu labels. **100% offline** after install; internet only for
update checks and (once configured) cloud sync.

## Download
Latest Windows installer: see [Releases](https://github.com/alqalamalqalam21-svg/numi-cbt-tayyari/releases/latest)
— `Test-Yourself-Setup-1.1.0.exe`. Windows may show a SmartScreen warning because the
installer is not code-signed yet: **More info → Run anyway**.

## Features (Phase 1)
- **Two portions, separate everywhere:** Junior Clerk and Constable BPS-7.
- **Random CBT test** — Junior Clerk official pattern (English 30 / Basic IT 30 /
  G. Knowledge 20 / Maths 10 / Pak Study 10), 50 or 100 questions, timer, question
  palette, flag, auto-submit, result + wrong-question review with correct answers.
  Constable: mixed random in bank subject proportion.
- **Quiz** 10/20 with instant feedback, daily quiz (same questions all day), subject quiz.
- **Paper-wise parho** — every past paper in solved view, correct answer highlighted, bookmark.
- **Guess paper** — most-repeated questions across papers (frequency), subject-wise list + guess test.
  Note: the big PPSC collection paper overlaps individual papers, so repeat counts include it.
- **Study plan** — 7-day schedule, weak subjects repeat more, wrong-question spaced
  repetition (1/3/7/14 days), test-date countdown.
- **Progress/history** — subject scores, weak/strong areas, last-10 graph, history, streak.
- **Account** — local sign up/login (salted SHA-256 hash stored on device) + Guest mode.
- **Cloud-ready** — Supabase adapter + sync queue built in; cloud turns ON with the user's
  free Supabase project (steps below). Nothing is faked before that.
- **Online/offline** — fully offline; online check for app updates (GitHub releases) and
  question-bank updates (new bank downloads and is used after restart).
- Profile, settings (dark mode, font size, timer, sound, reminder), search, bookmarks,
  daily-quiz reminder, help/guide, about/version, export/import progress backup,
  keyboard shortcuts (A–E, ←/→, F).
- **Advanced desktop:** clean light/dark UI, **Ctrl+K command palette**, fast bank search,
  **native notifications + system tray** (open app / start daily quiz from tray),
  auto-update ready (GitHub release + bank update check), **encrypted local storage at
  rest** (AES-256-GCM, key protected by Windows DPAPI via Electron safeStorage),
  **drag-and-drop backup import**, rule-based smart suggestion (weak area / wrong
  questions / guess — what to do today).

## Question bank
Embedded at build time from the master bank (`data/bank.json` + `data/bank-version.json`).
Current: **Junior Clerk 18 papers / 3,431 questions, Constable BPS-7 9 papers / 571
questions — 4,002 total** (TestPoint past papers; where a TestPoint key was wrong the
correct answer is shown with a note).

Refresh flow when new papers are added to the master bank:
```bash
node scripts/sync-bank.js   # copies master bank, stamps a new bank version
npm test                    # verify
# commit + push + new release; installed apps detect the new bank online
```

## Cloud activation (Phase 2 — needs the user's free account)
1. Create a free project at supabase.com.
2. In the SQL editor run:
   ```sql
   create table numi_progress (
     user_email text primary key,
     data jsonb not null,
     updated_at timestamptz default now()
   );
   alter table numi_progress enable row level security;
   create policy "own rows" on numi_progress for all using (true) with check (true);
   ```
   (Phase 2 will tighten this with Supabase Auth.)
3. Copy **Project URL** + **anon public key** from Project Settings → API.
4. In the app: Profile → Cloud → paste both → Save. Sync is ON.
   The same account is planned to work in NUMI TYPE too (one login, both apps).

## Develop
```bash
npm install
npm start          # run the app
npm test           # engine tests (composition, guess frequency, progress, auth…)
npm run smoke      # headless Electron smoke test + screenshots (xvfb)
npm run dist       # build Windows NSIS installer into dist/
```

## Phases
- **Phase 1 (this release):** desktop app, both portions, all features above, offline-first,
  local account + cloud-ready structure, installer + download link.
- **Phase 2:** cloud ON with the user's free Supabase account; online new-paper updates;
  NUMI TYPE v4.2 gets the same shared account + cloud save + reminders/profile parity.
- **Phase 3:** polish — smarter guess paper, print/PDF guess paper, better notifications.
- **Later (advanced):** tabbed/resizable panels, AI assistant for weak-area + guess
  suggestions (rule-based for now), automation/macros, plugins/extensions,
  2FA login (with cloud), permission controls + activity logs.


## Test Yourself v1.1.0

Simple English only. Continue with Google login is built in (Supabase Auth OAuth, redirect `testyourself://auth-callback`). Google provider must be enabled in Supabase Auth with a Google Cloud OAuth client before Google login can complete; email login and cloud sync work now.

## Test Yourself v1.2.0 (Phase 2)
Design system (light/dark tokens, spacing/type scale, chips, empty/error states,
44px touch targets) + navigation: mobile bottom 5 tabs (Home, Papers, Quiz,
Progress, Profile), desktop side rail, papers search + All/New/Done filter with
status badges. Simple English only. No feature removed.

## Test Yourself v1.5.0 (Phases 3–5 complete)
- Result: score ring, correct/wrong/skipped, accuracy, time, subject bars, review filter (wrong/all), explanations where available, retry wrong only, share result.
- Progress: score-over-time line chart, subject bars, weak topics, 28-day streak calendar, daily goal, mistake bank schedule (1/3/7/14 days).
- Offline & Downloads screen: bank version, device data size, sync queue, check for new papers/app update, backup export. Content bundle updates without reinstall.
- Accessibility: aria labels/live toast, focus rings, 44px targets, font size setting, reduced motion, dark mode.
- Onboarding (3 slides, portion + daily goal), splash screen, simple English only.
- Signing: Windows installer is unsigned (SmartScreen: More info → Run anyway). Android APK is debug-signed for direct install; Play Store needs a release keystore + Play Console account (see RELEASE-CHECKLIST.md).
