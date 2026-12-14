# KineticForm — Test Results

Audit date: 2026-11-29 · Branch: `qa/audit-and-hardening` · App version 1.3.0 · Expo SDK 58

This file records what was actually run. Anything not listed under "Tested" was **not** tested.

## Platforms

| Platform | Status | How |
| --- | --- | --- |
| Web (Chromium, Claude browser pane) | **Tested** | `expo start --web`, 390×844 phone viewport, real UI clicks/typing plus DOM-driven inputs; production `expo export --platform web` build also run |
| iOS | **Not tested** | No simulator or device run in this audit. Unit tests run under the `jest-expo` (iOS) preset only, which does not exercise native UI |
| Android | **Not tested** | No emulator or device run |

Native-only behaviour (haptics, keep-awake on device, Alert dialogs, file sharing, backgrounding/OS kill, AsyncStorage native backend) is therefore unverified on device.

## Automated checks

| Check | Before | After |
| --- | --- | --- |
| `npx tsc --noEmit` | Pass | Pass |
| `npm run lint` (ESLint, expo config) | Pass | Pass |
| `npx expo-doctor` | **Fail** — 1/20 checks: 17 packages out of date for SDK 58 | **Pass** — 20/20 (after `npx expo install --fix`) |
| Unit tests | None existed | **41 passed / 41** (`npm test`, 3 suites, ~1 s) |
| `expo export --platform web` | Not run | Pass (8.8 MB output; pdf.js and mammoth split into lazy chunks) |
| `npm audit --omit=dev` | 12 vulns (9 moderate, 3 high) | Unchanged — all in build tooling (`@expo/cli`, `node-forge`, `zod`, `glob`, `uuid` via `xcode`), none in the shipped runtime bundle |

### Unit test coverage (`src/lib/__tests__`, `src/utils/__tests__`)

- Numbers: rep-range parsing ("8–12", "8-12", "6/side", "AMRAP"), decimal commas.
- Set logging: no NaN volume; fill from last session; fill from the set above on first use; typed values never overwritten; untick keeps values; 50 rapid adds produce unique IDs; warm-ups and cardio excluded from volume.
- Finishing: idempotent (no duplicate history when finished twice); weekly schedule advanced only once.
- Migration: valid records kept, unreadable records dropped and counted; legacy sessions stamped with the unit in use; `null` (NaN) volume repaired; non-object data falls back safely.
- Backup: non-KineticForm / future-version / incomplete files rejected; v3 backup without `customExercises`/`programs` merges (previously crashed); merge never duplicates or loses sessions and never overwrites the local active workout; replace; JSON round-trip equality.
- Units/records: kg history shown correctly in lb; unfinished and warm-up sets ignored for bests; PR only reported when an earlier best is beaten; weekly streak.
- Persistence: corrupted data copied to a recovery key; refuses to write when storage is unreadable or a recovery copy can't be made; v2 legacy key migrated with snapshot; large-payload snapshot skipped; active-workout key precedence (including explicit `null`); typing writes only the small active key; round-trip; history written before the active workout is cleared; write failure reported and retried.
- Security: plan records with wrongly typed or markup-bearing fields are coerced on load; the PDF export escapes cardio targets and numeric fields (no `<script>` survives).
- Import parser: headings, sets × reps, load, rest; bare "3x10" skipped; unknown exercises flagged unmatched. CSV: quoting, formula neutralisation, unit column.

## Manual / runtime tests on web

"Before" = original code (with SDK patch updates applied). "After" = this branch.

| # | Scenario | Before | After |
| --- | --- | --- | --- |
| R1 | Truncate the saved JSON in localStorage, reload | **Data silently replaced** by an empty default (1 history record → 0); original unrecoverable | Original kept byte-for-byte under `@kineticform/recovery-<ts>`; red banner explains and links to Backup |
| R2 | Plan with rep target `8-12`, weight 20, tick set without typing reps, finish | Reps saved as the string `"8-12"`; `totalVolume` saved as `null` | Reps filled as `8`; volume 160; old `null` volumes repaired on load |
| R3 | Tap **Finish** | Lands on Today (redirect race), no summary | Lands on `/progress?finished=<id>` with summary and PRs |
| R4 | Open Progress from Me → "Your progress", or load `/progress` directly | **Redirects to Today — history screen unreachable** (`href: null` tab redirects in this Expo Router; present in the originally pinned 58.0.24) | Progress is a stack screen with Back; reachable from Today and Me |
| R5 | Upgrade path: v4 data in storage, load new build | n/a | `pre-migration-v4` snapshot written; history kept; stamped `kg`; schema 5 |
| R6 | Fresh install → Start workout → type 16 kg → tick | RPE box rendered 16 px wide at 390 px (react-native-web `flex: 0` bug) | RPE 48 px; reps auto-filled 8; rest bar starts |
| R7 | Reload mid-workout (simulated kill) | not re-tested on original | Ticked set (16×8) and running rest timer restored exactly |
| R8 | Tick set 2 with empty fields | Code inspection (not run): weight stays blank, so load must be typed for every set | One tap logs 16 × 8 (inherits set above); set 3 previews 16/8 |
| R9 | Second session, set 1 at 18 kg | n/a | "Last time: 16×8, 16×8 · Best 16 kg × 8"; trophy on set 1; summary "Goblet Squat: 18 kg × 8 (was 16 × 8)" |
| R10 | Switch kg → lb | Code inspection: every stored weight relabelled (100 kg shown as 100 lb) | Stored values unchanged (`kg`, "18"); display 39.7 lb, volume 600 lb |
| R11 | Download backup → delete a session in History → restore (merge) via the real file picker | n/a (no delete) | Backup schema 5, 2 sessions; deletion confirmed; merge restores it, newest-first, no duplicates |
| R12 | Restore `{"app":"Other"}`, non-JSON text, schema 9 | Non-JSON showed raw `Unexpected token…` | All rejected with plain messages; stored data byte-identical |
| R13 | Paste import (heading, numbered line with load/rest, "3 x 12", bare "3x10", unknown name) | n/a | 3 exercises; bare line skipped; unknown flagged "Check match"; load 60, rest 90 parsed |
| R14 | Render every route (Today, Plan, Exercises, Programs, Me, About you, Onboarding, Builder, Import, Exercise detail, Backup, Progress, Workout) | — | All render; no error boundary |
| R15 | 1,000 synthetic sessions (2.33 MB) | Code inspection: full 2.33 MB state re-serialised on every keystroke | Progress interactive ~640 ms after navigation (dev build); 20 rows + "Show more (980 older)"; each keystroke writes ~2.6 KB (active key only) |
| R16 | Rest timer run down with −15 | Display lagged ~1 s after rest started (found in my first version, fixed) | "Rest over — next set", green state, haptic call on native |

### Defects found in my own changes during testing (and fixed)

- `useKeepAwake` threw "wake lock … has not activated yet" on web unmount → replaced with a guarded async activate/deactivate.
- Rest countdown showed a stale value for up to 1 s → clock syncs immediately and ticks every 250 ms.
- Passing the whole context as `actions` defeated `memo` → stable actions object.

## Not tested (explicitly)

- Google Calendar OAuth sync (no `EXPO_PUBLIC_GOOGLE_CLIENT_ID` configured); `.ics` export and "Add to Google Calendar" links.
- PDF/DOCX file import with real documents (parser logic is unit-tested on text; pdf.js/mammoth extraction was not exercised).
- PDF/print export and CSV download in the UI.
- Native backgrounding, OS process death, device restart, low-storage conditions.
- Screen readers (VoiceOver/TalkBack) and Dynamic Type; only accessibility labels/roles were inspected.
- Schedule creation/editing, programs and template import flows beyond rendering.
- Performance on real low-end phones.
