# KineticForm — QA Report

Audit date: 2026-11-29 · Version 1.3.0 · Expo SDK 58 · Branch `qa/audit-and-hardening`

Evidence for every runtime claim is in [TEST_RESULTS.md](TEST_RESULTS.md) (IDs R1–R16). Only the web build was exercised; iOS and Android were not run.

## 1. Architecture summary

- **Expo Router** app (`src/app`), 5 tabs (Today, Plan, Exercises, Programs, Me) plus stack screens (workout, builder, import, backup, about-you, onboarding, exercise detail, and now progress).
- **State**: one React context (`src/store/workout-store.tsx`) holding the whole `WorkoutState`. Before this audit, all logic (migration, logging, finishing, backup merge) lived inside the provider and was untestable.
- **Persistence**: AsyncStorage (localStorage on web). Before: the full state was written as one JSON blob on every state change.
- **Local-first**: no accounts, no analytics, no backend. The only network use is optional Google Calendar (web, OAuth token in memory) and loading pdf.js/mammoth chunks.

## 2. Defects found

Severity: **P0** critical failure/data loss · **P1** major bug/usability · **P2** polish · **P3** optional.

| ID | Sev | Defect | Evidence | Status |
| --- | --- | --- | --- | --- |
| D1 | P0 | **History/Progress screen unreachable.** `progress` was a hidden tab (`href: null`); this Expo Router version redirects hidden tabs, so "Your progress" and post-workout navigation landed on Today. Present in the originally pinned `expo-router@58.0.24` (verified in its source). Users' history was saved but invisible. | R4 | **Fixed** — moved to a stack route with Back; linked from Today and Me |
| D2 | P0 | **Corrupted storage silently overwritten.** `JSON.parse` failure fell through to defaults and the next save erased the original. | R1 | **Fixed** — recovery copy + banner; refuses to write if no copy can be made |
| D3 | P0 | **kg/lb toggle relabelled all history** (weights are unitless strings). | R10, code | **Fixed** — `weightUnit` recorded per workout/session (schema 5); history converted for display; legacy sessions stamped with the unit active at migration |
| D4 | P0/P1 | **Rep ranges saved as reps → NaN volume** (`"8-12"`, `"6/side"`), serialised as `null`. | R2 | **Fixed** — safe number parsing; migration recomputes `null` volumes |
| D5 | P1 | **Merging a v3 backup crashed** (`customExercises`/`programs` undefined → spread of `undefined`). | unit test | **Fixed** |
| D6 | P1 | **No validation of stored/restored records** — one malformed session could crash Progress or Exercise detail. | code | **Fixed** — `migrateState` sanitises every record, keeps valid ones, reports dropped count |
| D7 | P1 | **Whole state rewritten per keystroke** (2.33 MB at 1,000 sessions). | R15 | **Fixed** — active workout on its own key; history written only when it changes; serialised write queue |
| D8 | P1 | **Finish → redirect race**; no workout summary or PR feedback. | R3 | **Fixed** — summary card with duration, sets, volume, PRs |
| D9 | P1 | **Duplicate set IDs** from `Date.now()` on rapid "Add set" (one edit changed two rows). | unit test | **Fixed** — `createId` |
| D10 | P1 | **`finishWorkout`/`duplicatePlan` returned values assigned inside a state updater** (not guaranteed to have run). | code | **Fixed** — computed from a state ref |
| D11 | P1 | **RPE input collapsed to 16 px on web** (`flex: 0` → `flex: 0 1 0%` in react-native-web). | R6 | **Fixed** |
| D12 | P1 | "Best set" counted **unfinished and warm-up sets**, cardio distance as weight; Exercise detail **hard-coded "kg"**. | code | **Fixed** |
| D13 | P1 | **Deleting every workout plan** left Today on "Loading your workouts…" forever. | code | **Fixed** — empty state with a way forward |
| D14 | P1 | Whole workout screen re-rendered every second (timer state at the top); `previous` lookup ran per exercise per second. | code | **Fixed** — isolated timers, memoised cards |
| D15 | P2 | "Leave workout" wording ("ticks and numbers removed") didn't say how many sets would be lost; "Skip exercise" silently discarded logged sets. | code | **Fixed** — counts shown |
| D16 | P2 | CSV export vulnerable to spreadsheet formula injection via notes; no unit column. | unit test | **Fixed** |
| D17 | P2 | Import: a line like `3x10` (no name) matched the first library exercise; very short names matched anything. | unit test | **Fixed** |
| D18 | P2 | Backup download revoked the blob URL synchronously (can cancel downloads in some browsers); non-JSON error shown raw. | R12 | **Fixed** |
| D19 | P2 | `expo-doctor` failed: 17 packages behind SDK 58. | baseline | **Fixed** (`expo install --fix`) |
| D20 | P2 | Screen-reader labels identical across exercises ("Set 1 weight"). | R6 | **Fixed** — exercise name included |
| D21 | P2 | No dark mode (`userInterfaceStyle: "light"`, hard-coded palette). | code | Open |
| D22 | P2 | Rest timer has no notification when the app is backgrounded (on-screen and haptic only). | code | Open |
| D23 | P2 | Google Calendar requests `calendar.readonly` in addition to `calendar.events` — broader than needed for app-managed events. | code | Open (not testable without a client ID) |
| D25 | P1 | **Script injection through the web PDF export.** A cardio target and numeric plan fields were written into the print HTML unescaped, and plan records from storage or a backup file were not type-checked. A crafted backup could run script in the app's origin (the print window is `about:blank`), with access to saved data. Found by automated security review after the first commit. | unit test | **Fixed** — plans and their exercises are sanitised field by field on load and restore; every value in the export HTML is escaped |
| D24 | P3 | Build-tool `npm audit` findings (`@expo/cli`, `node-forge`, `zod`). Not shipped to users. | baseline | Open — wait for Expo patch releases |

## 3. Data integrity audit

| Area | Finding | Result |
| --- | --- | --- |
| AsyncStorage load | Parse failure now preserved (D2); storage read failure → read-only mode, nothing written | Fixed |
| Migration | v2 key, v3/v4 → v5; one-time pre-migration snapshot (skipped above 1.5 MB to protect the ~5 MB web quota); every readable record kept | Fixed |
| Validation | Records sanitised field-by-field; malformed ones counted and reported, raw data copied to recovery | Fixed |
| Duplicates | History de-duplicated by ID on load; finish idempotent; merge is a by-ID union | Fixed, tested |
| Backup/restore | Version check with clear errors; replace downloads a recovery backup first (unchanged); merge never overwrites an in-progress workout | Tested (unit + UI) |
| Write failure | Quota/IO errors surface a "Saving failed — download a backup" banner and force a full rewrite on the next change | Fixed, unit-tested |
| Interrupted finish | History is written before the active workout is cleared; worst case on interruption is a resumable workout that is already saved — finishing again replaces it, never duplicates | Unit-tested |
| Deletion | New explicit per-session delete in History with permanent-delete confirmation | Added |
| Web quota | ~2.3 MB per 1,000 15-set sessions → localStorage (~5 MB) is reached around 2,000 sessions | Open — see roadmap |

## 4. Privacy and security

- No telemetry, analytics SDKs, or `console` logging of user data found.
- Profile data (age, height, body weight, goals) stays in local storage and in user-initiated backups.
- Google OAuth (web only): token held in memory, not persisted; no client secret in the bundle. Scope is broader than necessary (D23).
- Imports: PDF/DOCX parsed locally (pdf.js, mammoth); scanned PDFs are refused rather than uploaded for OCR. Backup files over 50 MB are rejected before parsing.
- Exports escape every value in the PDF/print HTML (D25) and neutralise CSV formulas.

## 5. Scores (0–10)

Scores are for the branch after fixes, with the pre-audit score in brackets.

| Category | Score | Evidence |
| --- | --- | --- |
| UI design | **6** (6) | Consistent purple/white card system and clear hierarchy; heavy use of 900-weight type, some 10–11 px text remains outside the workout screen, no dark mode |
| User experience | **6.5** (4) | History reachable again, post-workout summary, clear destructive-action copy; Plan vs Programs tabs still overlap; web uses browser `confirm()` dialogs |
| Workout logging efficiency | **7.5** (5) | Repeat set = 1 tap (R8), last-session values inline (R9), 48 px inputs, numeric keypad, rest timer auto-starts with −15/+30; no ± steppers or plate calculator |
| Feature completeness | **6** (6) | Broad (schedule, programs, import, export, backup); missing supersets, per-exercise trend charts, body measurements, native calendar |
| Reliability | **7** (3) | Three crash/loss paths fixed, all routes render, 41 tests; native platforms untested |
| Data integrity | **8** (2) | Recovery copies, validation, per-session units, idempotent finish, tested backup round-trip; web quota ceiling remains |
| Performance | **7** (5) | Per-keystroke write 2.6 KB vs 2.33 MB; history paginated; 1,000 sessions load fine on desktop Chromium; not profiled on a phone |
| Accessibility | **5** (4) | Roles, states, unique labels, live regions, ≥44 px targets on workout controls; no dark mode/Dynamic Type check; no screen-reader testing |
| Code quality | **7** (5) | Pure, typed, tested `src/lib`; store reduced to wiring; screen files still 700–1,000 lines |
| Overall product readiness | **5.5** (3) | Solid for personal/beta use on web; not ready for store release (see roadmap P1s) |
