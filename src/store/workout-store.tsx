import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import {
  createContext,
  PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { workoutCatalog } from "@/data/workout-catalog";
import { createId } from "@/lib/ids";
import { createPersister, loadState } from "@/lib/persistence";
import {
  addSetToExercise,
  advanceRecurringWorkout,
  applyFinishedSession,
  buildActiveWorkout,
  buildSession,
  createInitialState,
  findPreviousExercise,
  mergeById,
  previousWorkingSets,
  restoreFromBackup,
  substituteInExercise,
  toggleSetCompletion,
  validateBackup,
} from "@/lib/workout-logic";
import {
  ActiveExercise,
  ActiveWorkout,
  ExerciseDefinition,
  KineticFormBackup,
  Program,
  ScheduledWorkout,
  UserProfile,
  WorkoutPlan,
  WorkoutSession,
  WorkoutState,
  WorkoutTemplate,
} from "@/types/workout";

type RestoreMode = "merge" | "replace";
type WorkoutContextValue = WorkoutState & {
  hydrated: boolean;
  /** Messages about storage problems or recovered data, shown on Today. */
  storageNotices: string[];
  dismissStorageNotices: () => void;
  startWorkout: (planId?: string, scheduledWorkoutId?: string) => void;
  updateSet: (
    exerciseId: string,
    setId: string,
    field: "reps" | "weight" | "rpe",
    value: string,
  ) => void;
  updateWorkoutNotes: (value: string) => void;
  toggleSet: (exerciseId: string, setId: string) => void;
  setSetKind: (
    exerciseId: string,
    setId: string,
    kind: "warmup" | "working",
  ) => void;
  addSet: (exerciseId: string, copyPrevious?: boolean) => void;
  removeSet: (exerciseId: string, setId: string) => void;
  skipExercise: (exerciseId: string) => void;
  substituteExercise: (
    exerciseId: string,
    definition: ExerciseDefinition,
  ) => void;
  startRest: (seconds: number) => void;
  pauseRest: () => void;
  skipRest: () => void;
  resetRest: (seconds: number) => void;
  finishWorkout: () => WorkoutSession | null;
  discardWorkout: () => void;
  deleteSession: (id: string) => void;
  setDisplayName: (name: string) => void;
  updateProfile: (profile: UserProfile, displayName: string) => void;
  toggleWeightUnit: () => void;
  savePlan: (plan: WorkoutPlan) => void;
  removePlan: (id: string) => void;
  duplicatePlan: (id: string) => string | null;
  addCustomExercise: (exercise: ExerciseDefinition) => void;
  saveSchedule: (item: ScheduledWorkout) => void;
  removeSchedule: (id: string) => void;
  markSchedule: (id: string, status: ScheduledWorkout["status"]) => void;
  saveProgram: (program: Program) => void;
  importTemplate: (template: WorkoutTemplate) => void;
  completeOnboarding: (preferences: WorkoutState["preferences"]) => void;
  createBackup: () => KineticFormBackup;
  /** Returns the number of unreadable records that were skipped. */
  restoreBackup: (backup: unknown, mode: RestoreMode) => number;
};

const starterPlan =
  workoutCatalog.find((item) => item.plan.id === "catalog-dumbbell-full-body")
    ?.plan ?? workoutCatalog[0].plan;
const initialState = createInitialState(starterPlan);
const WorkoutContext = createContext<WorkoutContextValue | null>(null);

/** Re-exported for screens that validate a file before showing a preview. */
export { validateBackup };

export function WorkoutProvider({ children }: PropsWithChildren) {
  const [state, setState] = useState<WorkoutState>(initialState);
  const [hydrated, setHydrated] = useState(false);
  const [writable, setWritable] = useState(false);
  const [storageNotices, setStorageNotices] = useState<string[]>([]);
  const stateRef = useRef(state);
  const finishingId = useRef<string | null>(null);
  const persist = useMemo(
    () =>
      createPersister(AsyncStorage, () =>
        setStorageNotices((current) =>
          current.some((item) => item.startsWith("Saving failed"))
            ? current
            : [
                ...current,
                "Saving failed. Your device storage may be full. Download a backup from Me → Backup before closing the app.",
              ],
        ),
      ),
    [],
  );
  useEffect(() => {
    let cancelled = false;
    loadState(AsyncStorage, starterPlan).then((result) => {
      if (cancelled) return;
      setState(result.state);
      setWritable(result.writable);
      setStorageNotices(result.notices);
      setHydrated(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    stateRef.current = state;
    if (hydrated && writable) persist(state);
  }, [hydrated, writable, state, persist]);
  const startWorkout = useCallback(
    (planId = starterPlan.id, scheduledWorkoutId?: string) => {
      setState((current) => {
        if (current.activeWorkout) return current;
        const plan =
          current.plans.find((item) => item.id === planId) ??
          current.plans[0] ??
          starterPlan;
        return {
          ...current,
          activeWorkout: buildActiveWorkout(plan, {
            scheduledWorkoutId,
            weightUnit: current.weightUnit,
          }),
        };
      });
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    },
    [],
  );
  const patchActive = useCallback(
    (recipe: (active: ActiveWorkout, state: WorkoutState) => ActiveWorkout) =>
      setState((current) =>
        current.activeWorkout
          ? {
              ...current,
              activeWorkout: recipe(current.activeWorkout, current),
            }
          : current,
      ),
    [],
  );
  const patchExercise = useCallback(
    (
      exerciseId: string,
      recipe: (exercise: ActiveExercise, state: WorkoutState) => ActiveExercise,
    ) =>
      patchActive((active, current) => ({
        ...active,
        exercises: active.exercises.map((exercise) =>
          exercise.id === exerciseId ? recipe(exercise, current) : exercise,
        ),
      })),
    [patchActive],
  );
  const updateSet = useCallback(
    (
      exerciseId: string,
      setId: string,
      field: "reps" | "weight" | "rpe",
      value: string,
    ) =>
      patchExercise(exerciseId, (exercise) => ({
        ...exercise,
        logs: exercise.logs.map((set) =>
          set.id === setId ? { ...set, [field]: value } : set,
        ),
      })),
    [patchExercise],
  );
  const updateWorkoutNotes = useCallback(
    (notes: string) => patchActive((active) => ({ ...active, notes })),
    [patchActive],
  );
  const toggleSet = useCallback(
    (exerciseId: string, setId: string) => {
      patchExercise(exerciseId, (exercise, current) =>
        toggleSetCompletion(
          exercise,
          setId,
          previousWorkingSets(
            findPreviousExercise(current.history, exercise.name),
            current.activeWorkout?.weightUnit ?? current.weightUnit,
          ),
        ),
      );
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    },
    [patchExercise],
  );
  const setSetKind = useCallback(
    (exerciseId: string, setId: string, kind: "warmup" | "working") =>
      patchExercise(exerciseId, (exercise) => ({
        ...exercise,
        logs: exercise.logs.map((set) =>
          set.id === setId ? { ...set, kind } : set,
        ),
      })),
    [patchExercise],
  );
  const addSet = useCallback(
    (exerciseId: string, copyPrevious = false) =>
      patchExercise(exerciseId, (exercise) =>
        addSetToExercise(exercise, copyPrevious),
      ),
    [patchExercise],
  );
  const removeSet = useCallback(
    (exerciseId: string, setId: string) =>
      patchExercise(exerciseId, (exercise) => ({
        ...exercise,
        logs:
          exercise.logs.length > 1
            ? exercise.logs.filter((set) => set.id !== setId)
            : exercise.logs,
      })),
    [patchExercise],
  );
  const skipExercise = useCallback(
    (exerciseId: string) =>
      patchActive((active) => ({
        ...active,
        exercises: active.exercises.filter(
          (exercise) => exercise.id !== exerciseId,
        ),
      })),
    [patchActive],
  );
  const substituteExercise = useCallback(
    (exerciseId: string, definition: ExerciseDefinition) =>
      patchExercise(exerciseId, (exercise) =>
        substituteInExercise(exercise, definition),
      ),
    [patchExercise],
  );
  const startRest = useCallback(
    (seconds: number) =>
      patchActive((active) => ({
        ...active,
        restEndAt: Date.now() + Math.max(0, seconds) * 1000,
        pausedRestSeconds: null,
      })),
    [patchActive],
  );
  const pauseRest = useCallback(
    () =>
      patchActive((active) =>
        active.restEndAt
          ? {
              ...active,
              pausedRestSeconds: Math.max(
                1,
                Math.ceil((active.restEndAt - Date.now()) / 1000),
              ),
              restEndAt: null,
            }
          : active.pausedRestSeconds
            ? {
                ...active,
                restEndAt: Date.now() + active.pausedRestSeconds * 1000,
                pausedRestSeconds: null,
              }
            : active,
      ),
    [patchActive],
  );
  const skipRest = useCallback(
    () =>
      patchActive((active) => ({
        ...active,
        restEndAt: null,
        pausedRestSeconds: null,
      })),
    [patchActive],
  );
  const resetRest = startRest;
  const finishWorkout = useCallback(() => {
    const active = stateRef.current.activeWorkout;
    if (!active || finishingId.current === active.id) return null;
    finishingId.current = active.id;
    const now = Date.now();
    const session = buildSession(active, now);
    setState((current) => applyFinishedSession(current, session, now));
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    return session;
  }, []);
  const deleteSession = useCallback(
    (id: string) =>
      setState((current) => ({
        ...current,
        history: current.history.filter((item) => item.id !== id),
      })),
    [],
  );
  const savePlan = useCallback(
    (plan: WorkoutPlan) =>
      setState((current) => ({
        ...current,
        plans: current.plans.some((item) => item.id === plan.id)
          ? current.plans.map((item) => (item.id === plan.id ? plan : item))
          : [plan, ...current.plans],
      })),
    [],
  );
  const removePlan = useCallback(
    (id: string) =>
      setState((current) => ({
        ...current,
        plans: current.plans.filter((item) => item.id !== id),
        schedule: current.schedule.filter((item) => item.planId !== id),
        programs: current.programs.map((program) => ({
          ...program,
          workoutIds: program.workoutIds.filter((item) => item !== id),
        })),
      })),
    [],
  );
  const duplicatePlan = useCallback((id: string) => {
    const source = stateRef.current.plans.find((item) => item.id === id);
    if (!source) return null;
    const newId = createId("plan");
    const copy: WorkoutPlan = {
      ...source,
      id: newId,
      name: `${source.name} copy`,
      createdAt: Date.now(),
      exercises: source.exercises.map((exercise) => ({
        ...exercise,
        id: createId("exercise"),
      })),
    };
    setState((current) => ({ ...current, plans: [copy, ...current.plans] }));
    return newId;
  }, []);
  const importTemplate = useCallback(
    (template: WorkoutTemplate) =>
      setState((current) => {
        const importedAt = Date.now();
        const nextOccurrence = (weekday: number) => {
          const now = new Date();
          const date = new Date(now);
          let days = (weekday - date.getDay() + 7) % 7;
          date.setDate(date.getDate() + days);
          date.setHours(weekday === 0 ? 10 : 17, 0, 0, 0);
          if (days === 0 && date.getTime() <= now.getTime()) {
            days = 7;
            date.setDate(date.getDate() + days);
          }
          return date.toISOString();
        };
        const plans = mergeById(
          current.plans,
          template.plans.map((plan) => ({ ...plan, createdAt: importedAt })),
        );
        const scheduleItems: ScheduledWorkout[] = template.schedule
          .filter((item) => item.planId)
          .map((item) => ({
            id: `${template.id}-day-${item.day}`,
            planId: item.planId!,
            title: item.label,
            startISO: nextOccurrence(item.day),
            durationMinutes: Number(item.duration.match(/\d+/)?.[0]) || 30,
            recurrence: "weekly",
            weekdays: [item.day],
            status: "upcoming",
            optional: item.optional,
          }));
        const schedule = [
          ...current.schedule.map((item) => {
            const update = scheduleItems.find(
              (candidate) => candidate.id === item.id,
            );
            return update
              ? {
                  ...item,
                  planId: update.planId,
                  title: update.title,
                  durationMinutes: update.durationMinutes,
                  recurrence: update.recurrence,
                  weekdays: update.weekdays,
                  optional: update.optional,
                }
              : item;
          }),
          ...scheduleItems.filter(
            (item) =>
              !current.schedule.some((existing) => existing.id === item.id),
          ),
        ];
        const trainingDays = template.schedule
          .filter((item) => item.planId && !item.optional)
          .map((item) => item.day);
        const program: Program = {
          id: template.id,
          name: template.name,
          description: template.description,
          workoutIds: template.plans.map((plan) => plan.id),
          trainingDays,
          weeklyGoal: template.weeklyGoal,
          notes: [...template.progression, ...template.restGuidance],
          createdAt: importedAt,
        };
        return {
          ...current,
          plans,
          schedule,
          programs: mergeById(current.programs, [program]),
        };
      }),
    [],
  );
  const createBackup = useCallback(
    (): KineticFormBackup => ({
      app: "KineticForm",
      schemaVersion: 5,
      exportedAt: new Date().toISOString(),
      data: stateRef.current,
    }),
    [],
  );
  const restoreBackup = useCallback((raw: unknown, mode: RestoreMode) => {
    // Validate and migrate synchronously so errors reach the caller.
    const report = restoreFromBackup(stateRef.current, raw, mode, starterPlan);
    setState((current) =>
      mode === "replace"
        ? report.state
        : restoreFromBackup(current, raw, mode, starterPlan).state,
    );
    return report.droppedRecords;
  }, []);
  const value = useMemo<WorkoutContextValue>(
    () => ({
      ...state,
      hydrated,
      storageNotices,
      dismissStorageNotices: () => setStorageNotices([]),
      deleteSession,
      startWorkout,
      updateSet,
      updateWorkoutNotes,
      toggleSet,
      setSetKind,
      addSet,
      removeSet,
      skipExercise,
      substituteExercise,
      startRest,
      pauseRest,
      skipRest,
      resetRest,
      finishWorkout,
      savePlan,
      removePlan,
      duplicatePlan,
      importTemplate,
      createBackup,
      restoreBackup,
      discardWorkout: () => {
        finishingId.current = null;
        setState((current) => ({ ...current, activeWorkout: null }));
      },
      setDisplayName: (displayName) =>
        setState((current) => ({ ...current, displayName })),
      updateProfile: (profile, displayName) =>
        setState((current) => ({
          ...current,
          displayName: displayName.trim() || "Athlete",
          profile,
        })),
      toggleWeightUnit: () =>
        setState((current) => ({
          ...current,
          weightUnit: current.weightUnit === "kg" ? "lb" : "kg",
        })),
      addCustomExercise: (exercise) =>
        setState((current) => ({
          ...current,
          customExercises: [
            exercise,
            ...current.customExercises.filter(
              (item) => item.id !== exercise.id,
            ),
          ],
        })),
      saveSchedule: (item) =>
        setState((current) => {
          const matchingId = current.schedule.find(
            (entry) =>
              entry.id === item.id ||
              Boolean(
                item.googleEventId &&
                entry.googleEventId === item.googleEventId,
              ),
          )?.id;
          return {
            ...current,
            schedule: matchingId
              ? current.schedule.map((entry) =>
                  entry.id === matchingId ? { ...item, id: matchingId } : entry,
                )
              : [item, ...current.schedule],
          };
        }),
      removeSchedule: (id) =>
        setState((current) => ({
          ...current,
          schedule: current.schedule.filter((item) => item.id !== id),
        })),
      markSchedule: (id, status) =>
        setState((current) => ({
          ...current,
          schedule: current.schedule.map((item) =>
            item.id === id
              ? status === "completed"
                ? advanceRecurringWorkout(item)
                : { ...item, status }
              : item,
          ),
        })),
      saveProgram: (program) =>
        setState((current) => ({
          ...current,
          programs: current.programs.some((item) => item.id === program.id)
            ? current.programs.map((item) =>
                item.id === program.id ? program : item,
              )
            : [program, ...current.programs],
        })),
      completeOnboarding: (preferences) =>
        setState((current) => ({
          ...current,
          onboardingComplete: true,
          preferences,
        })),
    }),
    [
      state,
      hydrated,
      storageNotices,
      deleteSession,
      startWorkout,
      updateSet,
      updateWorkoutNotes,
      toggleSet,
      setSetKind,
      addSet,
      removeSet,
      skipExercise,
      substituteExercise,
      startRest,
      pauseRest,
      skipRest,
      resetRest,
      finishWorkout,
      savePlan,
      removePlan,
      duplicatePlan,
      importTemplate,
      createBackup,
      restoreBackup,
    ],
  );
  return (
    <WorkoutContext.Provider value={value}>{children}</WorkoutContext.Provider>
  );
}
export function useWorkout() {
  const context = useContext(WorkoutContext);
  if (!context)
    throw new Error("useWorkout must be used inside WorkoutProvider");
  return context;
}
