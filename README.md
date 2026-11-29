# KineticForm

KineticForm is a mobile-first workout planning and tracking platform built with React Native, Expo, TypeScript, and Expo Router. Workout data stays on the device by default; optional Google Calendar sync sends only the sessions a user chooses to schedule.

Calendar integration is app-managed rather than two-way synchronization: KineticForm creates and updates events linked to local sessions, but edits made directly in Google Calendar do not automatically return to KineticForm.

[Open the web app](https://intouchktakizawa.github.io/KineticForm/)

**Status:** personal project under active development. This is a local workout tool; data is not backed up to a cloud account. Use the versioned JSON backup before moving devices or clearing browser/app storage.

## Current features

- Today view with a clear planned workout and resumable active session
- Set, rep, and weight logging with haptic completion feedback
- Automatic rest timer with skip and +30 second controls
- Persistent workout-in-progress and completed-session data
- Progress dashboard with volume trend and workout history
- Local preferences for weight units
- Expo configuration for iOS, Android, and web
- Integrated workout schedule with recurring days, completion state, and one-tap workout launch
- Optional Google Calendar OAuth sync plus a no-account Google Calendar handoff
- Searchable 47-exercise library with filters, details, history, and custom exercises
- Reusable workout builder with ordering, duplication, notes, and strength/cardio fields
- Reviewed PDF, DOCX, plain-text, and pasted-plan import
- Single-workout, weekly, monthly, full-program, and history PDF-style exports
- Versioned JSON backup with validation, merge/replace restore, and recovery snapshots
- Active-workout recovery, warm-up sets, previous-set context, repeat/undo controls, substitutions, and a pausable rest timer
- Program grouping, optional onboarding preferences, raw history CSV, richer progress metrics, and expanded exercise aliases
- Safer imports with file limits, scanned-PDF detection, original-line review, and visible unmatched entries
- Editable local profile with name, emoji avatar, body details, activity level, and personal goals
- Built-in “Kenta's goated workout template” with three required full-body days, an optional no-penalty Flex day, safe progression guidance, first-session load selection, RPE logging, notes, previous performance, and personal-best tracking

## Google Calendar setup

Direct Google Calendar sync uses Google Identity Services in the web build. Create a Google OAuth 2.0 Web client, enable the Google Calendar API, add `https://intouchktakizawa.github.io` as an authorized JavaScript origin, then build with:

```bash
EXPO_PUBLIC_GOOGLE_CLIENT_ID="your-client-id.apps.googleusercontent.com" npm run build:web
```

Without that value, scheduling still works locally. Each session has an **Add to Google Calendar** link that opens a pre-filled event, and the complete schedule can be downloaded as a standard `.ics` calendar file. No client secret is stored in the app.

No account, network connection, subscription, or backend is required. Workout data is stored on the device with AsyncStorage.

## Run locally

```bash
git clone https://github.com/IntouchKtakizawa/KineticForm.git
cd KineticForm
npm ci
npm start
```

Then scan the QR code with Expo Go, or press `i`, `a`, or `w` for iOS, Android, or web.

To start the web development version, run `npm run web`. To create a static web build, run `npm run build:web`. Use a Node.js version compatible with the Expo SDK declared in `package.json`.

Direct Google Calendar OAuth is implemented for the web build. Native Calendar sync is not implied by the iOS/Android configuration.

## Quality checks

```bash
npm run typecheck
npm run lint
npm test
npx expo-doctor
```

`npm test` runs the Jest suite (`jest-expo` preset) covering workout logging, persistence, migration, backup/restore, import parsing and CSV export. See `docs/TEST_RESULTS.md` for the latest results and `docs/QA_REPORT.md` for the audit.

## Data safety

- Damaged saved data is copied to a `@kineticform/recovery-<timestamp>` key and the app shows a warning instead of overwriting it.
- Before a schema upgrade the original payload is kept once as `@kineticform/pre-migration-v<n>`.
- The in-progress workout is stored separately (`@kineticform/active-workout-v1`) so logging a set does not rewrite the whole history.
- Each workout records the weight unit it was logged in, so switching kg/lb converts history instead of relabelling it.

## Structure

- `src/app` — Expo Router screens and navigation
- `src/components` — reusable interface components
- `src/store` — React state wiring for the workout store
- `src/lib` — pure, unit-tested workout, migration, backup and persistence logic
- `src/data` — exercise catalog and workout templates
- `src/types` — shared workout data types
- `src/constants` — visual design tokens

The store and data models are separated from the screens so a future backend can replace local persistence without rebuilding the interface.

## License

[MIT](LICENSE). Dependencies retain their own licenses.
