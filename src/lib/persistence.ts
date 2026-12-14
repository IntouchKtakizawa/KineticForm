/**
 * Local-first persistence with explicit data-loss safeguards.
 *
 * - Saved data that cannot be parsed is copied to a recovery key before
 *   anything new is written, instead of being silently overwritten.
 * - Before a schema upgrade, the original payload is kept once.
 * - The in-progress workout is stored under its own small key, so logging a
 *   set does not re-serialise months of history on every keystroke.
 * - Writes are serialised in a queue: history is written before the active
 *   workout is cleared, so an interruption can at worst leave a workout that
 *   is both saved and resumable (finishing again is idempotent), never lost.
 */
import {
  CURRENT_SCHEMA_VERSION,
  createInitialState,
  migrateState,
  sanitizeActive,
} from "@/lib/workout-logic";
import { WorkoutPlan, WorkoutState } from "@/types/workout";

export const MAIN_KEY = "@kineticform/workout-state-v3";
export const LEGACY_KEY = "@kineticform/workout-state-v2";
export const ACTIVE_KEY = "@kineticform/active-workout-v1";
export const RECOVERY_PREFIX = "@kineticform/recovery-";
export const PRE_MIGRATION_PREFIX = "@kineticform/pre-migration-v";
export const MAX_SNAPSHOT_CHARS = 1_500_000;

export type KeyValueStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

export type LoadResult = {
  state: WorkoutState;
  /** False when storage could not be read; the app must not write over it. */
  writable: boolean;
  notices: string[];
};

const MAIN_FIELDS = [
  "schemaVersion",
  "history",
  "displayName",
  "profile",
  "weightUnit",
  "plans",
  "customExercises",
  "schedule",
  "programs",
  "onboardingComplete",
  "preferences",
] as const satisfies readonly (keyof WorkoutState)[];

export async function loadState(
  store: KeyValueStore,
  starterPlan: WorkoutPlan,
  now: number = Date.now(),
): Promise<LoadResult> {
  const notices: string[] = [];
  let mainRaw: string | null;
  let activeRaw: string | null;
  try {
    mainRaw =
      (await store.getItem(MAIN_KEY)) ?? (await store.getItem(LEGACY_KEY));
    activeRaw = await store.getItem(ACTIVE_KEY);
  } catch {
    return {
      state: createInitialState(starterPlan),
      writable: false,
      notices: [
        "KineticForm could not open its local storage. Nothing will be saved until the app is restarted, so your existing data is left untouched.",
      ],
    };
  }

  let saved: unknown = null;
  if (mainRaw !== null) {
    try {
      saved = JSON.parse(mainRaw);
    } catch {
      try {
        await store.setItem(`${RECOVERY_PREFIX}${now}`, mainRaw);
      } catch {
        // If even the recovery copy cannot be written, do not write anything.
        return {
          state: createInitialState(starterPlan),
          writable: false,
          notices: [
            "Your saved data could not be read, and a recovery copy could not be made. KineticForm will not save until this is resolved so nothing is overwritten.",
          ],
        };
      }
      notices.push(
        "Some saved data was damaged and could not be loaded. The original was kept as a recovery copy on this device. Restore a JSON backup from Me → Backup if you have one.",
      );
    }
  }

  const report = migrateState(saved, starterPlan);
  if (mainRaw !== null && saved !== null) {
    // The snapshot duplicates the payload; skip it for very large data so it
    // cannot push web localStorage (~5 MB) over quota. Migration itself keeps
    // every readable record, so the snapshot is a convenience, not the only copy.
    if (
      report.fromVersion < CURRENT_SCHEMA_VERSION &&
      mainRaw.length <= MAX_SNAPSHOT_CHARS
    ) {
      const key = `${PRE_MIGRATION_PREFIX}${report.fromVersion}`;
      try {
        if ((await store.getItem(key)) === null)
          await store.setItem(key, mainRaw);
      } catch {
        // Non-fatal: the migrated data is still complete.
      }
    }
    if (report.droppedRecords > 0) {
      try {
        await store.setItem(`${RECOVERY_PREFIX}${now}`, mainRaw);
      } catch {
        // Non-fatal.
      }
      notices.push(
        `${report.droppedRecords} unreadable record${report.droppedRecords === 1 ? " was" : "s were"} skipped while loading. The original data was kept as a recovery copy.`,
      );
    }
  }

  let state = report.state;
  if (activeRaw !== null) {
    try {
      state = {
        ...state,
        activeWorkout: sanitizeActive(JSON.parse(activeRaw), state.weightUnit),
      };
    } catch {
      notices.push(
        "The in-progress workout could not be restored because its saved data was damaged.",
      );
      state = { ...state, activeWorkout: null };
    }
  }
  return { state, writable: true, notices };
}

export function createPersister(
  store: KeyValueStore,
  onError: (error: unknown) => void,
) {
  let queue: Promise<void> = Promise.resolve();
  let lastMain: unknown[] | null = null;
  let lastActive: unknown = undefined;

  return function persist(state: WorkoutState) {
    const mainRefs = MAIN_FIELDS.map((key) => state[key]);
    const mainChanged =
      !lastMain || mainRefs.some((value, index) => value !== lastMain![index]);
    const activeChanged = state.activeWorkout !== lastActive;
    if (!mainChanged && !activeChanged) return queue;
    lastMain = mainRefs;
    lastActive = state.activeWorkout;
    // Snapshot now; the state may change before the write runs.
    const mainPayload = mainChanged
      ? JSON.stringify({ ...state, activeWorkout: null })
      : null;
    const activePayload = activeChanged
      ? JSON.stringify(state.activeWorkout)
      : null;
    queue = queue
      .then(async () => {
        if (mainPayload !== null) await store.setItem(MAIN_KEY, mainPayload);
        if (activePayload !== null)
          await store.setItem(ACTIVE_KEY, activePayload);
      })
      .catch((error) => {
        // Force a full rewrite on the next change.
        lastMain = null;
        lastActive = undefined;
        onError(error);
      });
    return queue;
  };
}
