# KineticForm — UX Audit

Audit date: 2026-11-29. Observations come from using the web build at a 390×844 phone viewport (see [TEST_RESULTS.md](TEST_RESULTS.md)). Native feel (gestures, haptics, keyboard behaviour on iOS/Android) was not observed.

## Scenario A — First-time user

**Path:** open app → Today shows "Dumbbell Full Body" with a large **Start workout** button → logger.

- ✅ A new user can start a workout with zero setup in one tap. Onboarding is optional and clearly labelled "about one minute".
- ✅ The first-time "Find a starting weight" hint is useful and safety-minded.
- ⚠️ Five tabs with overlapping meanings: **Plan** (schedule) vs **Programs** (workout library/studio). A newcomer looking for "my workouts" has to guess.
- ❌ (fixed) There was no visible way to see completed workouts: the Progress screen redirected to Today (D1).
- ⚠️ The "What you'll do → Change" link goes to Programs, which is a long studio screen; picking a different workout for today is several scrolls away.

## Scenario B — During a workout

| Question | Before | After |
| --- | --- | --- |
| Taps to log a set that repeats the previous one | Tap weight → type → tap reps (often pre-filled) → tick ≈ 3–6 interactions plus keyboard | **1 tap** on the tick when repeating last session or the set above (empty fields take the grey values) |
| Keyboard intrusive? | Weight had to be typed every set | Only when the load changes; `keyboardDismissMode="on-drag"` lets a scroll dismiss it |
| Adjust weight/reps quickly | Free typing only | Free typing; no ±2.5 steppers yet (roadmap) |
| One-handed comfort | Inputs 42 px, labels 10–11 px, Substitute/Skip were bare 11 px text | Inputs and tick 48 px, labels 12–13 px, Substitute/Skip ≥44 px targets; Finish stays top-right (hard to reach one-handed — the large Finish button at the end of the list is the thumb-friendly one) |
| Find the next exercise | Numbered cards, no per-card progress | Each card shows `done/total` sets; still no auto-scroll to the next exercise |
| Offline | Works (local only) | Works |
| Readable while moving | Small grey text for targets/previous | "Last time: 16×8, 16×8 · Best 16 kg × 8" in green, 13 px; screen kept awake (native and supporting browsers) |
| Rest timer | Auto-started; Pause/+30/Skip; no end signal; restarted the whole screen render every second | Auto-starts; Pause, −15, +30, Skip; turns green "Rest over — next set" with a haptic; timer isolated so typing isn't disturbed |
| Accidental exit | ✕ asked "Leave this workout?" | ✕ says how many logged sets would be deleted; Finish warns about sets with numbers but no tick |

## Scenario C — Long-term user (simulated 1,000 sessions)

- ✅ History loads; Progress shows 20 rows with "Show more"; streak ("weeks in a row") replaced the confusing "planned sessions completed" headline (kept as a footnote).
- ✅ PRs are now trustworthy: only completed working sets count, units are converted, and a first attempt is a baseline rather than a "record".
- ⚠️ No per-exercise trend chart; the only chart is the last 8 sessions' total volume. Long-term lifters mostly want "how has my squat moved" — the data exists, the view doesn't.
- ⚠️ Sessions can be deleted but not edited after finishing (typo in a weight stays forever).
- ⚠️ On web, storage will fill at roughly 2,000 detailed sessions (~5 MB localStorage).

## Scenario D — Interruption

- ✅ Reload mid-workout restores ticked sets, typed values and the rest countdown (timestamps, not counters).
- ✅ Corrupted storage no longer wipes data.
- ✅ Interrupted finish cannot duplicate history.
- ⚠️ Backgrounded rest has no notification; the user only sees it when they return.
- ❓ Native process death, device restart and low-storage behaviour: not tested.

## Screen-by-screen notes

| Screen | Strengths | Issues (status) |
| --- | --- | --- |
| Today | Clear primary action, resume progress bar, next scheduled session | Storage problems were invisible (fixed: banner); no history entry (fixed); empty-plans dead end (fixed) |
| Workout | Clean card per exercise, warm-up toggle, repeat last, substitutions | See Scenario B; inline substitute picker now offers up to 4 alternatives instead of 1 confirm dialog |
| Progress | Friendly tone, simple chart | Unreachable (fixed); bars had no values (fixed: value labels + a11y labels); best set wrong (fixed); no delete (added); unbounded list (paginated) |
| Exercise detail | Instructions, mistakes, substitutions | Hard-coded "kg", counted unfinished sets (fixed); history limited to recent sessions, no chart |
| Backup | Clear merge/replace explanation, recovery download before replace | Raw parser errors (fixed); "1 workouts" pluralisation in preview (open, cosmetic) |
| Plan / Programs | Feature-rich | Long, dense screens; overlapping concepts; small 10–11 px meta text (open) |
| Tab bar | Icons + labels | Labels were 9 px (now 11 px) |

## Design system observations

- Tokens exist (`src/constants/theme.ts`: colours, spacing, radius) and are used consistently, but typography is ad hoc per screen (sizes from 9 to 36 px, almost everything weight 800–900). A small type scale (12/14/17/22/29) would make hierarchy clearer.
- No dark theme: every colour is a light-mode literal. Supporting dark mode means routing colours through a theme hook — a cross-cutting change left for the roadmap rather than risked here.
- Contrast of `textMuted` (#736B86) on white/near-white is roughly 5:1 (estimated), acceptable for body text; muted text at 10–11 px on Plan/Programs is the bigger legibility issue.

## Accessibility

Improved: checkbox role/state on ticks, unique per-exercise labels ("Goblet Squat set 1 weight in kg"), hints for long-press set removal, `progressbar` value, live region on the rest bar and summary, `alert` role on the storage banner, ≥44 px targets in the logger.

Still missing: dark mode, Dynamic Type/font-scaling review, reduced-motion review, real VoiceOver/TalkBack pass, focus order check on web.

## Competitive view (Hevy, Strong)

Compared on experience, from general knowledge of those apps' public behaviour — not a side-by-side test.

| | KineticForm (after) | Strong / Hevy |
| --- | --- | --- |
| Repeat a set | 1 tap (grey previous values) | 1 tap (previous column) — parity |
| Previous performance | "Last time" line per exercise + placeholders | Per-set "Previous" column — slightly clearer per row |
| Rest timer | Auto, ±, end haptic in app | Auto, plus background notification |
| Supersets/circuits | No | Yes |
| Exercise history charts | No (volume per session only) | Yes (1RM, best set, volume per exercise) |
| Plate calculator, ± steppers | No | Yes (Strong) |
| Account / cloud | None — fully local, JSON backup | Account-based sync (Hevy is social) |
| Import from documents | PDF/DOCX/text with review | Not a core feature |
| Scheduling + calendar | Built-in weekly schedule, .ics, Google | Limited |

**Where KineticForm can win:** privacy (no account, no telemetry), offline by design, document import, and an integrated weekly plan. **Where it loses today:** analysis depth (per-exercise trends), supersets, and background rest alerts — the three things regular lifters notice within a week.
