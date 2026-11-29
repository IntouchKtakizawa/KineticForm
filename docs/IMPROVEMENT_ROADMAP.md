# KineticForm — Improvement Roadmap

Priorities: **P0** critical failure/data loss · **P1** major bug/usability · **P2** important polish/workflow · **P3** optional.

## Done in this audit (branch `qa/audit-and-hardening`)

| Pri | Item |
| --- | --- |
| P0 | Progress/history reachable again (hidden-tab redirect) |
| P0 | Corrupted storage preserved to a recovery key; read-only mode if storage is unreadable |
| P0 | Per-workout weight unit; kg/lb switch converts instead of relabelling |
| P0 | Rep ranges can no longer produce NaN/`null` volume; old values repaired on load |
| P1 | Record-level validation and sanitising migration (schema 5) with pre-migration snapshot |
| P1 | v3 backup merge crash; clearer restore errors; merge never overwrites the active workout |
| P1 | Split persistence: per-keystroke writes ~2.6 KB instead of the full state |
| P1 | Reliable finish (idempotent, no redirect race) and a post-workout summary with PRs |
| P1 | Collision-free IDs; `finishWorkout`/`duplicatePlan` return values fixed |
| P1 | One-tap repeat sets from last session or the set above; "Last time / Best" line; PR marker |
| P1 | RPE field width bug on web; larger inputs/targets/text in the logger |
| P1 | Correct "best set" and units on Progress and Exercise detail; empty-plans state |
| P2 | Rest −15, rest-over state and haptic; keep screen awake during workouts |
| P2 | Inline substitute picker (up to 4 options); skip/discard dialogs state what is lost |
| P2 | History pagination, per-session delete, weekly streak, chart value labels |
| P2 | CSV formula neutralisation + unit column; safer import matching |
| P2 | SDK 58 dependency alignment (`expo-doctor` 20/20); Jest + 41 tests |

## Next — before any public release

| Pri | Item | Why / notes |
| --- | --- | --- |
| P1 | **Test on iOS and Android devices** (dev build): logging, kill/restore, backup share sheet, haptics, keep-awake, keyboard | Nothing native has been verified |
| P1 | **Background rest notification** (`expo-notifications`, local only) | Users leave the app between sets; parity feature |
| P1 | **Per-exercise history view**: best set and estimated 1RM over time, last N sessions | Most-requested long-term view; `bestSetsByExercise`/`estimatedOneRepMax` already exist |
| P1 | **Edit a finished session** (fix a typo'd weight) | Deletion exists, correction doesn't |
| P1 | **Web storage ceiling**: move web persistence to IndexedDB or warn at ~70 % of quota with a backup prompt | localStorage fills around 2,000 detailed sessions |
| P1 | **Native PDF/DOCX import** (currently web only; mobile asks to paste) | Advertised feature |
| P2 | **Dark mode** via a theme hook replacing literal colours | Gyms are often dim; OS-level expectation |
| P2 | **Superset / circuit grouping** (shared rest, alternating order) | Common programming pattern |
| P2 | Weight ± steppers (2.5/5 kg, 5/10 lb) and a plate calculator | Removes keyboard use entirely for load changes |
| P2 | Auto-scroll to the next unfinished set after ticking | Fewer scrolls between stations |
| P2 | Per-row "Previous" column instead of only a summary line | Clearer comparison per set |
| P2 | Narrow Google OAuth scope (drop `calendar.readonly`; consider `calendar.app.created`) | Least privilege; needs a client ID to verify |
| P2 | Merge Plan and Programs navigation (e.g. "Plan" = schedule + workouts) | Reduce first-run confusion |
| P2 | Type scale and minimum 12 px text across Plan/Programs/Schedule | Legibility |
| P2 | Rest timer presets per exercise from the logger | Currently edited only in the builder |
| P2 | Replace web `window.confirm`/`alert` with in-app dialogs | Consistent look, accessible |
| P3 | Body measurements and bodyweight trend | Profile already stores current/target weight |
| P3 | Automatic periodic local backup file (opt-in) | Extra protection for a local-only app |
| P3 | Screen components split (workout/programs/schedule are 700–1,100 lines) | Maintainability |
| P3 | Track Expo patch releases for build-tool `npm audit` findings | Not user-facing |
