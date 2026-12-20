# Test Yourself — Phase 1 Audit (20 Dec 2026)

Simple English only, always. This overrides the master prompt's Urdu/RTL part.
App: Test Yourself. Windows (Electron) + Android (Capacitor). Repo: alqalamalqalam21-svg/numi-cbt-tayyari. Version 1.1.0.

## What exists
- Code: src/app.js (1,389 lines, all screens + UI logic), src/engine.js (441, test/quiz/score/progress logic), src/cloud.js (118, Supabase), src/styles.css (135), main.js (210, Electron), lib/datastore.js (70), test/ (363 lines, 115 tests pass).
- Screens: Home, Papers, Paper reading, CBT setup, Quiz setup, Test, Result, Guess paper, Study plan, Progress, Bookmarks, Search, Profile, Settings, Help, Login (email + Google + guest).
- Data: data/bank.json 1.6 MB, 27 papers, 4,002 questions. Junior Clerk and Constable BPS-7 separate portions. TestPoint source.
- Storage: local save on device (offline works), Supabase cloud sync by account email, backup export/import.
- Features already: random CBT by pattern (English 30 / IT 30 / GK 20 / Maths 10 / Pak Study 10), quiz, paper-wise solved reading, guess paper, study plan, progress + weak areas, streak, wrong-question queue, bookmarks, search, Ctrl+K, dark mode, reminders, notifications, tray (Windows).

## Gap report (vs master prompt checklist)
| Area | Status | Gap |
|---|---|---|
| Design system | Partial | One CSS file, no component library, no spacing/type scale tokens, touch targets not checked |
| Navigation | Partial | Works, but not clean 5-tab Home/Papers/Quiz/Progress/Profile on mobile |
| Onboarding | Missing | No 3-slide onboarding, no daily goal choice at start |
| Papers library | Partial | List + reading; filters/search chips and status badges (New/In progress/Done+score) weak |
| Quiz engine | Good | Timer/palette/flag exist in CBT; practice-vs-test feedback modes not clear |
| Result/review | Partial | Score + review exist; score ring, topic breakdown, retry-wrong-only to polish |
| Progress | Partial | Weak areas + streak exist; charts and streak calendar missing |
| Mistake bank | Partial | Wrong queue exists; spaced repetition schedule basic |
| Offline/sync | Good | Offline-first + cloud; no download manager (all data in app, 1.6 MB — fine) |
| Content updates | Missing | New papers need app update; no JSON bundle update from server |
| Architecture | Weak | app.js is one big file; UI + logic mixed; no layers |
| Tests/CI | Good | 115 tests, GitHub Actions Android build |
| Performance | Good | Small app, local data; bank.js 1.2 MB loaded at start on Android |
| Accessibility | Weak | Labels, font scaling, contrast not audited |
| Release | Partial | Unsigned Windows, debug-signed APK, no Play Store listing yet |
| Privacy/homepage | Done 20 Dec | GitHub Pages published for Google login |

## Known risks
- One big app.js: changes can break other screens. Split carefully in Phase 2, tests after each step.
- Google login works for test user; publish consent screen for all users (homepage/privacy now live).
- Some TestPoint answer keys are wrong/outdated — flagged in bank, keep flags visible.

## Phased plan (adapted, wait for user "go" each phase)
- Phase 1 (this): audit + publish pages. DONE.
- Phase 2: design system + 5-tab navigation + split app.js into small files. No feature change.
- Phase 3: quiz engine polish + result screen + progress charts + mistake bank schedule.
- Phase 4: content update bundle from server + sync queue polish + accessibility.
- Phase 5: signed release builds, Play Store checklist, screenshots, extras (badges/XP only if user wants).

Do not start Phase 2 until user says go.
