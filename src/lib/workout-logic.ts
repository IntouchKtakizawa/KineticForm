/**
 * Pure workout and persistence logic.
 *
 * Everything here is free of React, storage and platform APIs so it can be
 * unit-tested and reused by the store. The store only wires these functions
 * to state and AsyncStorage.
 */
import { createId } from "@/lib/ids";
import { numberOrZero, parseNumber, repTargetDefault } from "@/lib/numbers";
import { convertWeight, convertWeightText, WeightUnit } from "@/lib/units";
import {
  ActiveExercise,
  ActiveWorkout,
  Exercise,
  ExerciseDefinition,
  KineticFormBackup,
  ScheduledWorkout,
  SetLog,
  UserProfile,
  WorkoutPlan,
  WorkoutSession,
  WorkoutState,
} from "@/types/workout";

export const CURRENT_SCHEMA_VERSION = 5 as const;
export const SUPPORTED_BACKUP_VERSIONS = [3, 4, 5];

export const defaultPreferences: WorkoutState["preferences"] = {
  goal: "Build strength",
  experience: "Some experience",
  equipment: ["Bodyweight", "Dumbbells"],
  trainingDays: [1, 3, 5],
  sessionMinutes: 45,
};

export const defaultProfile: UserProfile = {
  avatarEmoji: "🏋️",
  activityLevel: "Moderately active",
  goalNote: "",
};

export function createInitialState(starterPlan: WorkoutPlan): WorkoutState {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    activeWorkout: null,
    history: [],
    displayName: "Athlete",
    profile: defaultProfile,
    weightUnit: "kg",
    plans: [starterPlan],
    customExercises: [],
    schedule: [],
    programs: [],
    onboardingComplete: false,
    preferences: defaultPreferences,
  };
}

/* ------------------------------------------------------------------ */
/* Validation and migration                                           */
/* ------------------------------------------------------------------ */

type UnknownRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is UnknownRecord =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);
const isString = (value: unknown): value is string => typeof value === "string";
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const asText = (value: unknown) =>
  isString(value) ? value : isFiniteNumber(value) ? String(value) : "";
const isUnit = (value: unknown): value is WeightUnit =>
  value === "kg" || value === "lb";

function sanitizeSet(value: unknown, index: number): SetLog | null {
  if (!isRecord(value)) return null;
  return {
    id: isString(value.id) && value.id ? value.id : `set-recovered-${index}`,
    reps: asText(value.reps),
    weight: asText(value.weight),
    ...(value.rpe !== undefined ? { rpe: asText(value.rpe) } : {}),
    completed: value.completed === true,
    kind: value.kind === "warmup" ? "warmup" : "working",
  };
}

const OPTIONAL_TEXT_FIELDS = [
  "setTarget",
  "equipment",
  "type",
  "movement",
  "purpose",
  "notes",
  "originalText",
] as const;
const OPTIONAL_NUMBER_FIELDS = ["durationMinutes", "distanceKm"] as const;

/**
 * Keeps an exercise's optional fields only when they have the right type, so
 * data from storage or a backup file can't smuggle objects or markup-bearing
 * values into fields the UI and exports assume are plain text or numbers.
 */
function optionalExerciseFields(value: UnknownRecord): Partial<Exercise> {
  const fields: Record<string, unknown> = {};
  for (const key of OPTIONAL_TEXT_FIELDS)
    if (isString(value[key])) fields[key] = value[key];
  for (const key of OPTIONAL_NUMBER_FIELDS)
    if (isFiniteNumber(value[key])) fields[key] = value[key];
  if (
    value.importConfidence === "matched" ||
    value.importConfidence === "unmatched"
  )
    fields.importConfidence = value.importConfidence;
  return fields as Partial<Exercise>;
}

function sanitizePlanExercise(value: unknown): Exercise | null {
  if (!isRecord(value) || !isString(value.name) || !value.name.trim())
    return null;
  return {
    ...optionalExerciseFields(value),
    id: isString(value.id) && value.id ? value.id : createId("exercise"),
    name: value.name,
    muscle: isString(value.muscle) ? value.muscle : "Other",
    sets: isFiniteNumber(value.sets) ? value.sets : 1,
    repTarget: isString(value.repTarget) ? value.repTarget : "",
    restSeconds: isFiniteNumber(value.restSeconds) ? value.restSeconds : 60,
    suggestedWeight: isFiniteNumber(value.suggestedWeight)
      ? value.suggestedWeight
      : 0,
  };
}

function sanitizePlan(value: unknown): WorkoutPlan | null {
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    !value.id ||
    !isString(value.name) ||
    !Array.isArray(value.exercises)
  )
    return null;
  return {
    id: value.id,
    name: value.name,
    focus: isString(value.focus) ? value.focus : "",
    durationMinutes: isFiniteNumber(value.durationMinutes)
      ? value.durationMinutes
      : 0,
    exercises: value.exercises
      .map(sanitizePlanExercise)
      .filter((item): item is Exercise => item !== null),
    ...(isString(value.notes) ? { notes: value.notes } : {}),
    ...(isFiniteNumber(value.createdAt) ? { createdAt: value.createdAt } : {}),
  };
}

function sanitizeExercise(value: unknown): ActiveExercise | null {
  if (!isRecord(value) || !isString(value.name) || !value.name.trim())
    return null;
  const logs = Array.isArray(value.logs)
    ? value.logs.map(sanitizeSet).filter((set): set is SetLog => set !== null)
    : [];
  return {
    ...optionalExerciseFields(value),
    id: isString(value.id) && value.id ? value.id : createId("exercise"),
    name: value.name,
    muscle: isString(value.muscle) ? value.muscle : "Other",
    sets: isFiniteNumber(value.sets) ? value.sets : logs.length || 1,
    repTarget: isString(value.repTarget) ? value.repTarget : "",
    restSeconds: isFiniteNumber(value.restSeconds) ? value.restSeconds : 60,
    suggestedWeight: isFiniteNumber(value.suggestedWeight)
      ? value.suggestedWeight
      : 0,
    logs,
  };
}

function sanitizeSession(
  value: unknown,
  fallbackUnit: WeightUnit,
): WorkoutSession | null {
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    !value.id ||
    !isFiniteNumber(value.completedAt)
  )
    return null;
  const exercises = Array.isArray(value.exercises)
    ? value.exercises
        .map(sanitizeExercise)
        .filter((item): item is ActiveExercise => item !== null)
    : [];
  const weightUnit = isUnit(value.weightUnit) ? value.weightUnit : fallbackUnit;
  const computed = summarizeExercises(exercises);
  return {
    ...(value as unknown as WorkoutSession),
    id: value.id,
    planId: isString(value.planId) ? value.planId : "",
    name: isString(value.name) && value.name ? value.name : "Workout",
    completedAt: value.completedAt,
    durationSeconds: isFiniteNumber(value.durationSeconds)
      ? value.durationSeconds
      : 0,
    // Older builds could save NaN volume (stored as null); recompute it.
    totalVolume: isFiniteNumber(value.totalVolume)
      ? value.totalVolume
      : computed.volume,
    completedSets: isFiniteNumber(value.completedSets)
      ? value.completedSets
      : computed.completedSets,
    ...(value.notes !== undefined
      ? { notes: isString(value.notes) ? value.notes : "" }
      : {}),
    weightUnit,
    exercises,
  };
}

export function sanitizeActive(
  value: unknown,
  fallbackUnit: WeightUnit,
): ActiveWorkout | null {
  if (
    !isRecord(value) ||
    !isString(value.id) ||
    !isFiniteNumber(value.startedAt) ||
    !Array.isArray(value.exercises)
  )
    return null;
  return {
    ...(value as unknown as ActiveWorkout),
    id: value.id,
    planId: isString(value.planId) ? value.planId : "",
    name: isString(value.name) && value.name ? value.name : "Workout",
    startedAt: value.startedAt,
    restEndAt: isFiniteNumber(value.restEndAt) ? value.restEndAt : null,
    pausedRestSeconds: isFiniteNumber(value.pausedRestSeconds)
      ? value.pausedRestSeconds
      : null,
    notes: isString(value.notes) ? value.notes : "",
    weightUnit: isUnit(value.weightUnit) ? value.weightUnit : fallbackUnit,
    exercises: value.exercises
      .map(sanitizeExercise)
      .filter((item): item is ActiveExercise => item !== null),
  };
}

const hasId = <T extends { id: string }>(value: unknown): value is T =>
  isRecord(value) && isString(value.id) && Boolean(value.id);

function dedupeById<T extends { id: string }>(items: T[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

export type MigrationReport = {
  state: WorkoutState;
  /** Records that were unreadable and could not be kept. */
  droppedRecords: number;
  /** Schema version found in the saved data (0 when unknown). */
  fromVersion: number;
};

/**
 * Turns any saved or imported value into a valid current-schema state.
 * Valid records are always kept; only records that cannot be read at all are
 * dropped, and the count is reported so the UI can tell the user.
 */
export function migrateState(
  saved: unknown,
  starterPlan: WorkoutPlan,
): MigrationReport {
  const initial = createInitialState(starterPlan);
  if (!isRecord(saved))
    return { state: initial, droppedRecords: 0, fromVersion: 0 };
  const weightUnit = isUnit(saved.weightUnit) ? saved.weightUnit : "kg";
  let dropped = 0;
  const list = <T>(value: unknown, read: (item: unknown) => T | null) => {
    if (!Array.isArray(value)) return [] as T[];
    const out: T[] = [];
    for (const item of value) {
      const read_ = read(item);
      if (read_ === null) dropped += 1;
      else out.push(read_);
    }
    return out;
  };
  const history = dedupeById(
    list(saved.history, (item) => sanitizeSession(item, weightUnit)),
  ).sort((a, b) => b.completedAt - a.completedAt);
  const plans = dedupeById(list(saved.plans, sanitizePlan));
  const schedule = dedupeById(
    list(saved.schedule, (item) =>
      hasId<ScheduledWorkout>(item) &&
      isString((item as UnknownRecord).startISO)
        ? item
        : null,
    ),
  );
  const customExercises = dedupeById(
    list(saved.customExercises, (item) =>
      hasId<ExerciseDefinition>(item) && isString((item as UnknownRecord).name)
        ? item
        : null,
    ),
  );
  const programs = dedupeById(
    list(saved.programs, (item) =>
      hasId<WorkoutState["programs"][number]>(item) &&
      Array.isArray((item as UnknownRecord).workoutIds)
        ? item
        : null,
    ),
  );
  const preferences = isRecord(saved.preferences)
    ? { ...defaultPreferences, ...saved.preferences }
    : defaultPreferences;
  const profile = isRecord(saved.profile)
    ? { ...defaultProfile, ...saved.profile }
    : defaultProfile;
  return {
    state: {
      ...initial,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      activeWorkout: sanitizeActive(saved.activeWorkout, weightUnit),
      history,
      displayName:
        isString(saved.displayName) && saved.displayName.trim()
          ? saved.displayName
          : initial.displayName,
      profile: profile as UserProfile,
      weightUnit,
      plans: plans.length ? plans : [starterPlan],
      customExercises,
      schedule,
      programs,
      onboardingComplete: saved.onboardingComplete === true,
      preferences: preferences as WorkoutState["preferences"],
    },
    droppedRecords: dropped,
    fromVersion: isFiniteNumber(saved.schemaVersion) ? saved.schemaVersion : 0,
  };
}

export function validateBackup(value: unknown): KineticFormBackup {
  if (!isRecord(value))
    throw new Error("This file is not a KineticForm backup.");
  if (value.app !== "KineticForm")
    throw new Error("This file is not a KineticForm backup.");
  if (!SUPPORTED_BACKUP_VERSIONS.includes(Number(value.schemaVersion)))
    throw new Error(
      `This backup uses version ${String(value.schemaVersion)}, which this version of KineticForm cannot read. Update the app and try again.`,
    );
  const data = value.data;
  if (
    !isRecord(data) ||
    !Array.isArray(data.plans) ||
    !Array.isArray(data.history) ||
    !Array.isArray(data.schedule)
  )
    throw new Error("This backup is incomplete or damaged.");
  return value as unknown as KineticFormBackup;
}

/** Union by ID. When both sides have a record, `incoming` wins. */
export function mergeById<T extends { id: string }>(
  current: T[] | undefined,
  incoming: T[] | undefined,
) {
  return Array.from(
    new Map(
      [...(current ?? []), ...(incoming ?? [])].map((item) => [item.id, item]),
    ).values(),
  );
}

export function restoreFromBackup(
  current: WorkoutState,
  raw: unknown,
  mode: "merge" | "replace",
  starterPlan: WorkoutPlan,
): MigrationReport {
  const backup = validateBackup(raw);
  const incoming = migrateState(backup.data, starterPlan);
  if (mode === "replace") return incoming;
  const data = incoming.state;
  const history = mergeById(current.history, data.history).sort(
    (a, b) => b.completedAt - a.completedAt,
  );
  return {
    ...incoming,
    state: {
      ...current,
      displayName:
        backup.data.displayName && data.displayName
          ? data.displayName
          : current.displayName,
      profile: { ...current.profile, ...(backup.data.profile ?? {}) },
      plans: mergeById(current.plans, data.plans),
      history,
      customExercises: mergeById(current.customExercises, data.customExercises),
      schedule: mergeById(current.schedule, data.schedule),
      programs: mergeById(current.programs, data.programs),
      preferences: { ...current.preferences, ...data.preferences },
      // An in-progress workout on this device is never overwritten by a merge.
      activeWorkout: current.activeWorkout ?? data.activeWorkout,
    },
  };
}

/* ------------------------------------------------------------------ */
/* Workout logging                                                     */
/* ------------------------------------------------------------------ */

const normalizeName = (name: string) => name.trim().toLowerCase();

/** Most recent completed performance of an exercise (by name). */
export function findPreviousExercise(
  history: WorkoutSession[],
  exerciseName: string,
): { exercise: ActiveExercise; session: WorkoutSession } | null {
  const target = normalizeName(exerciseName);
  let best: { exercise: ActiveExercise; session: WorkoutSession } | null = null;
  for (const session of history) {
    if (best && session.completedAt <= best.session.completedAt) continue;
    const exercise = session.exercises.find(
      (item) =>
        normalizeName(item.name) === target &&
        item.logs.some((set) => set.completed),
    );
    if (exercise) best = { exercise, session };
  }
  return best;
}

/** Completed working sets of a previous exercise, converted into `unit`. */
export function previousWorkingSets(
  previous: { exercise: ActiveExercise; session: WorkoutSession } | null,
  unit: WeightUnit,
) {
  if (!previous) return [];
  return previous.exercise.logs
    .filter((set) => set.completed && set.kind !== "warmup")
    .map((set) => ({
      ...set,
      weight: convertWeightText(set.weight, previous.session.weightUnit, unit),
    }));
}

export function buildActiveWorkout(
  plan: WorkoutPlan,
  options: {
    scheduledWorkoutId?: string;
    weightUnit: WeightUnit;
    now?: number;
  },
): ActiveWorkout {
  const stamp = options.now ?? Date.now();
  return {
    id: createId("workout"),
    planId: plan.id,
    name: plan.name,
    startedAt: stamp,
    restEndAt: null,
    pausedRestSeconds: null,
    scheduledWorkoutId: options.scheduledWorkoutId,
    notes: "",
    weightUnit: options.weightUnit,
    exercises: plan.exercises.map((exercise) => ({
      ...exercise,
      logs: Array.from(
        {
          length:
            exercise.type === "Cardio" ? 1 : Math.max(1, exercise.sets || 1),
        },
        () => ({
          id: createId("set"),
          reps: exercise.durationMinutes
            ? String(exercise.durationMinutes)
            : "",
          weight:
            exercise.type === "Cardio"
              ? String(exercise.distanceKm ?? "")
              : exercise.suggestedWeight
                ? String(exercise.suggestedWeight)
                : "",
          rpe: "",
          completed: false,
          kind: "working" as const,
        }),
      ),
    })),
  };
}

/**
 * Toggles a set. When a set is ticked with empty fields, the values the user
 * saw as placeholders are filled in: the matching set from last session,
 * otherwise the lower bound of the rep target. That makes repeating last
 * week's numbers a single tap.
 */
export function toggleSetCompletion(
  exercise: ActiveExercise,
  setId: string,
  previousSets: SetLog[],
): ActiveExercise {
  return {
    ...exercise,
    logs: exercise.logs.map((set) => {
      if (set.id !== setId) return set;
      if (set.completed) return { ...set, completed: false };
      const ref = setReference(exercise, set.id, previousSets);
      const defaultReps =
        exercise.type === "Cardio"
          ? String(exercise.durationMinutes ?? "")
          : repTargetDefault(exercise.repTarget);
      return {
        ...set,
        completed: true,
        reps: set.reps || ref?.reps || defaultReps,
        weight: set.weight || ref?.weight || "",
      };
    }),
  };
}

/**
 * The values an empty set should default to: the matching working set from
 * last session, otherwise the nearest earlier working set in this workout
 * that has a weight (so set 2 inherits set 1's load the first time).
 */
export function setReference(
  exercise: ActiveExercise,
  setId: string,
  previousSets: SetLog[],
): Pick<SetLog, "reps" | "weight"> | undefined {
  const index = exercise.logs.findIndex((set) => set.id === setId);
  const set = exercise.logs[index];
  if (!set || set.kind === "warmup") return undefined;
  const working = exercise.logs.filter((item) => item.kind !== "warmup");
  const fromHistory =
    previousSets[working.findIndex((item) => item.id === setId)] ??
    previousSets.at(-1);
  if (fromHistory) return fromHistory;
  for (let i = index - 1; i >= 0; i -= 1) {
    const earlier = exercise.logs[i];
    if (earlier.kind !== "warmup" && earlier.weight.trim())
      return { reps: earlier.reps, weight: earlier.weight };
  }
  return undefined;
}

export function addSetToExercise(
  exercise: ActiveExercise,
  copyPrevious: boolean,
): ActiveExercise {
  const previous = exercise.logs.at(-1);
  return {
    ...exercise,
    logs: [
      ...exercise.logs,
      {
        id: createId("set"),
        reps: copyPrevious ? (previous?.reps ?? "") : "",
        weight: copyPrevious ? (previous?.weight ?? "") : "",
        rpe: copyPrevious ? (previous?.rpe ?? "") : "",
        completed: false,
        kind: previous?.kind ?? "working",
      },
    ],
  };
}

export function substituteInExercise(
  exercise: ActiveExercise,
  definition: ExerciseDefinition,
): ActiveExercise {
  return {
    ...exercise,
    name: definition.name,
    muscle: definition.primaryMuscle,
    equipment: definition.equipment,
    type: definition.type,
    movement: definition.movement,
    notes: `Substituted for ${exercise.name}.`,
    // Keep reps and completion; a different movement needs a fresh load.
    logs: exercise.logs.map((set) =>
      set.completed ? set : { ...set, weight: "" },
    ),
  };
}

export function isLoadedStrength(exercise: ActiveExercise) {
  return exercise.type !== "Cardio" && exercise.type !== "Duration";
}

export function summarizeExercises(exercises: ActiveExercise[]) {
  let volume = 0;
  let completedSets = 0;
  for (const exercise of exercises) {
    for (const set of exercise.logs) {
      if (!set.completed) continue;
      completedSets += 1;
      if (set.kind === "warmup" || !isLoadedStrength(exercise)) continue;
      volume += numberOrZero(set.reps) * numberOrZero(set.weight);
    }
  }
  return { volume: Math.round(volume), completedSets };
}

export function buildSession(
  active: ActiveWorkout,
  now: number,
): WorkoutSession {
  const summary = summarizeExercises(active.exercises);
  return {
    id: active.id,
    planId: active.planId,
    scheduledWorkoutId: active.scheduledWorkoutId,
    name: active.name,
    startedAt: active.startedAt,
    completedAt: now,
    durationSeconds: Math.max(60, Math.round((now - active.startedAt) / 1000)),
    totalVolume: summary.volume,
    completedSets: summary.completedSets,
    notes: active.notes?.trim() ? active.notes.trim() : undefined,
    weightUnit: active.weightUnit,
    // Unfinished sets are kept but marked as not completed, so history shows
    // exactly what was logged.
    exercises: active.exercises,
  };
}

export function advanceRecurringWorkout(
  item: ScheduledWorkout,
  now: number = Date.now(),
): ScheduledWorkout {
  if (item.recurrence !== "weekly") return { ...item, status: "completed" };
  const currentStart = new Date(item.startISO);
  if (Number.isNaN(currentStart.getTime()))
    return { ...item, status: "completed" };
  const weekdays = item.weekdays?.length
    ? [...item.weekdays].sort((a, b) => a - b)
    : [currentStart.getDay()];
  const nextStart = new Date(currentStart);
  let guard = 0;
  do {
    const nextDay = weekdays
      .map((day) => (day - nextStart.getDay() + 7) % 7 || 7)
      .sort((a, b) => a - b)[0];
    nextStart.setDate(nextStart.getDate() + nextDay);
    guard += 1;
  } while (nextStart.getTime() <= now && guard < 1000);
  return { ...item, startISO: nextStart.toISOString(), status: "upcoming" };
}

/** Applies a finished workout to state. Idempotent for the same session ID. */
export function applyFinishedSession(
  state: WorkoutState,
  session: WorkoutSession,
  now: number = Date.now(),
): WorkoutState {
  const scheduledId =
    session.scheduledWorkoutId ??
    state.schedule
      .filter(
        (item) => item.planId === session.planId && item.status === "upcoming",
      )
      .sort(
        (a, b) =>
          Math.abs(
            new Date(a.startISO).getTime() - (session.startedAt ?? now),
          ) -
          Math.abs(new Date(b.startISO).getTime() - (session.startedAt ?? now)),
      )[0]?.id;
  const alreadySaved = state.history.some((item) => item.id === session.id);
  return {
    ...state,
    activeWorkout:
      state.activeWorkout?.id === session.id ? null : state.activeWorkout,
    history: [
      session,
      ...state.history.filter((item) => item.id !== session.id),
    ],
    schedule: alreadySaved
      ? state.schedule
      : state.schedule.map((item) =>
          item.id === scheduledId ? advanceRecurringWorkout(item, now) : item,
        ),
  };
}

/* ------------------------------------------------------------------ */
/* Records and summaries                                               */
/* ------------------------------------------------------------------ */

/** Estimated one-rep max (Epley). Only meaningful for 1–12 reps. */
export function estimatedOneRepMax(weight: number, reps: number) {
  if (weight <= 0 || reps <= 0 || reps > 12) return 0;
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export type BestSet = {
  exerciseName: string;
  weight: number;
  reps: number;
  completedAt: number;
};

/**
 * Heaviest completed working set per exercise, converted into `unit`.
 * Warm-ups, unfinished sets, cardio distance and timed work are ignored.
 */
export function bestSetsByExercise(
  history: WorkoutSession[],
  unit: WeightUnit,
  excludeSessionId?: string,
) {
  const best = new Map<string, BestSet>();
  for (const session of history) {
    if (session.id === excludeSessionId) continue;
    for (const exercise of session.exercises) {
      if (!isLoadedStrength(exercise) || exercise.type === "Timed") continue;
      for (const set of exercise.logs) {
        if (!set.completed || set.kind === "warmup") continue;
        const raw = parseNumber(set.weight);
        const reps = numberOrZero(set.reps);
        if (raw === null || raw <= 0 || reps <= 0) continue;
        const weight = convertWeight(raw, session.weightUnit ?? unit, unit);
        const key = normalizeName(exercise.name);
        const current = best.get(key);
        if (
          !current ||
          weight > current.weight ||
          (weight === current.weight && reps > current.reps)
        )
          best.set(key, {
            exerciseName: exercise.name,
            weight,
            reps,
            completedAt: session.completedAt,
          });
      }
    }
  }
  return best;
}

export type PersonalRecord = {
  exerciseName: string;
  weight: number;
  reps: number;
  previousWeight: number;
  previousReps: number;
};

/** Sets in `session` that beat every earlier session's best set. */
export function personalRecordsFor(
  session: WorkoutSession,
  history: WorkoutSession[],
  unit: WeightUnit,
): PersonalRecord[] {
  const earlier = history.filter(
    (item) => item.completedAt < session.completedAt && item.id !== session.id,
  );
  const before = bestSetsByExercise(earlier, unit);
  const mine = bestSetsByExercise([session], unit);
  const records: PersonalRecord[] = [];
  mine.forEach((set, key) => {
    const previous = before.get(key);
    if (!previous) return; // A first attempt is a baseline, not a record.
    if (
      set.weight > previous.weight ||
      (set.weight === previous.weight && set.reps > previous.reps)
    )
      records.push({
        exerciseName: set.exerciseName,
        weight: set.weight,
        reps: set.reps,
        previousWeight: previous.weight,
        previousReps: previous.reps,
      });
  });
  return records;
}

export function sessionVolumeIn(session: WorkoutSession, unit: WeightUnit) {
  return Math.round(
    convertWeight(session.totalVolume || 0, session.weightUnit ?? unit, unit),
  );
}

/** Consecutive ISO weeks (ending this week or last) with at least one session. */
export function weeklyStreak(history: WorkoutSession[], now = Date.now()) {
  const weekStart = (time: number) => {
    const date = new Date(time);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    return date.getTime();
  };
  // Step by calendar days (not 7×24h) so daylight-saving changes are safe.
  const previousWeek = (time: number) => {
    const date = new Date(time);
    date.setDate(date.getDate() - 7);
    return weekStart(date.getTime());
  };
  const weeks = new Set(history.map((item) => weekStart(item.completedAt)));
  let cursor = weekStart(now);
  if (!weeks.has(cursor)) cursor = previousWeek(cursor);
  let streak = 0;
  while (weeks.has(cursor)) {
    streak += 1;
    cursor = previousWeek(cursor);
  }
  return streak;
}
