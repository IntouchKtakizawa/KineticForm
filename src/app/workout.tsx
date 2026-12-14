import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import {
  activateKeepAwakeAsync,
  deactivateKeepAwake,
  isAvailableAsync as isKeepAwakeAvailable,
} from "expo-keep-awake";
import { Redirect, router } from "expo-router";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { colors, radius, spacing } from "@/constants/theme";
import { exerciseLibrary } from "@/data/exercises";
import { numberOrZero, repTargetDefault } from "@/lib/numbers";
import {
  BestSet,
  bestSetsByExercise,
  findPreviousExercise,
  previousWorkingSets,
  setReference,
} from "@/lib/workout-logic";
import { useWorkout } from "@/store/workout-store";
import {
  ActiveExercise,
  ActiveWorkout,
  ExerciseDefinition,
  SetLog,
} from "@/types/workout";
import { confirmAction } from "@/utils/alerts";

function formatTime(totalSeconds: number) {
  const seconds = Math.max(0, totalSeconds);
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Re-renders itself every second so the exercise list does not have to. */
function useNow(active = true, intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const tick = () => setNow(Date.now());
    // Sync immediately when the clock (re)starts so the first second shown
    // is not stale, then keep ticking.
    const first = setTimeout(tick, 0);
    const interval = setInterval(tick, intervalMs);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
    };
  }, [active, intervalMs]);
  return now;
}

function ElapsedTime({ startedAt }: { startedAt: number }) {
  const now = useNow();
  return (
    <Text style={styles.timer} accessibilityRole="timer">
      {formatTime(Math.floor((now - startedAt) / 1000))}
    </Text>
  );
}

/**
 * Keeps the screen on during a workout. Uses the async API with every error
 * swallowed: on web the wake lock can be refused (background tab, no user
 * gesture), and `useKeepAwake` throws on unmount in that case.
 */
function KeepAwake() {
  useEffect(() => {
    const tag = "kineticform-workout";
    let activated = false;
    let cancelled = false;
    isKeepAwakeAvailable()
      .then((available) => {
        if (!available || cancelled) return;
        return activateKeepAwakeAsync(tag).then(() => {
          activated = true;
          if (cancelled) deactivateKeepAwake(tag).catch(() => {});
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      if (activated) deactivateKeepAwake(tag).catch(() => {});
    };
  }, []);
  return null;
}

type Actions = Pick<
  ReturnType<typeof useWorkout>,
  | "updateSet"
  | "toggleSet"
  | "setSetKind"
  | "addSet"
  | "removeSet"
  | "skipExercise"
  | "substituteExercise"
  | "startRest"
  | "pauseRest"
  | "skipRest"
  | "resetRest"
>;

export default function WorkoutScreen() {
  const workout = useWorkout();
  const {
    hydrated,
    activeWorkout,
    history,
    weightUnit,
    finishWorkout,
    discardWorkout,
  } = workout;
  const { width } = useWindowDimensions();
  const compact = width < 370;
  const [leaving, setLeaving] = useState(false);
  const {
    updateSet,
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
  } = workout;
  // Stable identity so memoised exercise cards skip re-rendering while the
  // user types into a different card.
  const actions = useMemo<Actions>(
    () => ({
      updateSet,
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
    }),
    [
      updateSet,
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
    ],
  );

  const unit = activeWorkout?.weightUnit ?? weightUnit;
  const exerciseNames =
    activeWorkout?.exercises.map((item) => item.name).join("|") ?? "";
  // Previous performance only depends on history and which exercises are in
  // the workout, not on every keystroke.
  const previousByName = useMemo(() => {
    const map = new Map<string, SetLog[]>();
    for (const name of exerciseNames.split("|").filter(Boolean))
      map.set(
        name,
        previousWorkingSets(findPreviousExercise(history, name), unit),
      );
    return map;
  }, [history, exerciseNames, unit]);
  const bests = useMemo(
    () => bestSetsByExercise(history, unit),
    [history, unit],
  );

  const progress = useMemo(() => {
    const sets =
      activeWorkout?.exercises.flatMap((exercise) => exercise.logs) ?? [];
    const complete = sets.filter((set) => set.completed).length;
    const pendingWithValues = sets.filter(
      (set) => !set.completed && (set.weight.trim() || set.reps.trim()),
    ).length;
    return {
      complete,
      total: sets.length,
      pendingWithValues,
      percent: sets.length ? complete / sets.length : 0,
    };
  }, [activeWorkout]);

  if (!hydrated) return <SafeAreaView style={styles.safe} />;
  if (leaving) return <SafeAreaView style={styles.safe} />;
  if (!activeWorkout) return <Redirect href="/" />;

  const requestDiscard = async () => {
    const confirmed = await confirmAction({
      title: "Discard this workout?",
      message:
        progress.complete > 0
          ? `${progress.complete} logged set${progress.complete === 1 ? "" : "s"} will be deleted and will not appear in your history.`
          : "Nothing has been logged yet.",
      confirmText: "Discard",
      cancelText: "Keep going",
      destructive: true,
    });
    if (confirmed) {
      setLeaving(true);
      discardWorkout();
      router.replace("/");
    }
  };
  const finish = async () => {
    const confirmed = await confirmAction({
      title: "Finish and save?",
      message: [
        `${progress.complete} completed set${progress.complete === 1 ? "" : "s"} will be saved to your history.`,
        progress.pendingWithValues
          ? `${progress.pendingWithValues} set${progress.pendingWithValues === 1 ? " has" : "s have"} numbers but no tick and will be saved as not done.`
          : "",
      ]
        .filter(Boolean)
        .join(" "),
      confirmText: "Finish and save",
      cancelText: "Keep logging",
    });
    if (!confirmed) return;
    setLeaving(true);
    const session = finishWorkout();
    router.replace(
      session
        ? ({ pathname: "/progress", params: { finished: session.id } } as never)
        : "/progress",
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <KeepAwake />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Discard workout"
            accessibilityHint="Asks before deleting anything"
            onPress={requestDiscard}
            style={styles.closeButton}
          >
            <Ionicons name="close" size={24} color={colors.text} />
          </Pressable>
          <View style={styles.headerCenter}>
            <Text style={styles.live}>Workout time</Text>
            <ElapsedTime startedAt={activeWorkout.startedAt} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Finish workout"
            accessibilityState={{ disabled: progress.complete === 0 }}
            disabled={progress.complete === 0}
            onPress={finish}
            style={[
              styles.finishButton,
              progress.complete === 0 && styles.disabled,
            ]}
          >
            <Text style={styles.finishLabel}>Finish</Text>
          </Pressable>
        </View>

        <View style={styles.progressWrap}>
          <View style={styles.progressCopy}>
            <Text style={styles.progressLabel}>
              {progress.complete} of {progress.total} sets done
            </Text>
            <Text style={styles.percent}>
              {Math.round(progress.percent * 100)}%
            </Text>
          </View>
          <View
            style={styles.progressTrack}
            accessibilityRole="progressbar"
            accessibilityValue={{
              min: 0,
              max: progress.total,
              now: progress.complete,
            }}
          >
            <View
              style={[
                styles.progressFill,
                { width: `${progress.percent * 100}%` },
              ]}
            />
          </View>
        </View>

        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          <Text style={styles.workoutTitle}>{activeWorkout.name}</Text>
          <Text style={styles.help}>
            Tap the circle to log a set. Grey numbers are from last time — an
            empty box uses them, so repeating a set is one tap.
          </Text>

          {activeWorkout.exercises.map((exercise, index) => (
            <ExerciseLogger
              key={exercise.id}
              exercise={exercise}
              index={index}
              unit={unit}
              previousSets={previousByName.get(exercise.name) ?? EMPTY_SETS}
              best={bests.get(exercise.name.trim().toLowerCase())}
              actions={actions}
            />
          ))}

          {activeWorkout.exercises.length === 0 ? (
            <Text style={styles.help}>
              Every exercise was skipped. Finish to save what you logged, or
              discard.
            </Text>
          ) : null}

          <View style={styles.notesCard}>
            <Text style={styles.notesTitle}>Workout notes</Text>
            <Text style={styles.notesHelp}>
              Record technique cues, how you felt, or what to adjust next time.
            </Text>
            <TextInput
              accessibilityLabel="Workout notes"
              value={activeWorkout.notes ?? ""}
              onChangeText={workout.updateWorkoutNotes}
              multiline
              maxLength={1000}
              placeholder="Optional notes…"
              placeholderTextColor={colors.textMuted}
              style={styles.notesInput}
            />
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Finish workout and save completed sets"
            accessibilityState={{ disabled: progress.complete === 0 }}
            disabled={progress.complete === 0}
            style={[
              styles.completeButton,
              progress.complete === 0 && styles.disabled,
            ]}
            onPress={finish}
          >
            <Ionicons name="trophy" size={26} color={colors.white} />
            <View style={styles.completeCopy}>
              <Text style={styles.completeTitle}>Finish workout</Text>
              <Text style={styles.completeSub}>
                {progress.complete
                  ? `Save my ${progress.complete} completed set${progress.complete === 1 ? "" : "s"}`
                  : "Log at least one set to finish"}
              </Text>
            </View>
            <Ionicons name="arrow-forward" size={22} color={colors.white} />
          </Pressable>
        </ScrollView>

        <RestBar active={activeWorkout} compact={compact} actions={actions} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const EMPTY_SETS: SetLog[] = [];

function RestBar({
  active,
  compact,
  actions,
}: {
  active: ActiveWorkout;
  compact: boolean;
  actions: Actions;
}) {
  const running = Boolean(active.restEndAt);
  const now = useNow(running, 250);
  const restRemaining = active.restEndAt
    ? Math.max(0, Math.ceil((active.restEndAt - now) / 1000))
    : 0;
  const notified = useRef<number | null>(null);
  useEffect(() => {
    if (
      active.restEndAt &&
      restRemaining === 0 &&
      notified.current !== active.restEndAt
    ) {
      notified.current = active.restEndAt;
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(
        () => {},
      );
    }
  }, [active.restEndAt, restRemaining]);

  const paused = active.pausedRestSeconds ?? null;
  const done = running && restRemaining === 0;
  if (!running && !paused) return null;
  const shown = paused ?? restRemaining;
  return (
    <View
      style={[
        styles.restBar,
        compact && styles.restBarCompact,
        done && styles.restBarDone,
      ]}
      accessibilityLiveRegion="polite"
    >
      {!compact ? (
        <View style={styles.restIcon}>
          <Ionicons
            name={done ? "notifications" : "timer"}
            size={22}
            color={colors.accent}
          />
        </View>
      ) : null}
      <View style={[styles.restCopy, compact && styles.restCopyCompact]}>
        <Text style={styles.restLabel}>
          {paused ? "Timer paused" : done ? "Rest over — next set" : "Rest"}
        </Text>
        <Text style={styles.restTime}>{formatTime(shown)}</Text>
      </View>
      {!done ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              paused ? "Resume rest timer" : "Pause rest timer"
            }
            onPress={actions.pauseRest}
            style={[styles.restAction, compact && styles.restActionCompact]}
          >
            <Ionicons
              name={paused ? "play" : "pause"}
              size={17}
              color={colors.accent}
            />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove 15 seconds from rest"
            onPress={() =>
              paused
                ? actions.resetRest(Math.max(1, paused - 15))
                : actions.startRest(Math.max(1, restRemaining - 15))
            }
            style={[styles.restAction, compact && styles.restActionCompact]}
          >
            <Text style={styles.restActionText}>−15</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add 30 seconds to rest"
            onPress={() =>
              paused
                ? actions.resetRest(paused + 30)
                : actions.startRest(restRemaining + 30)
            }
            style={[styles.restAction, compact && styles.restActionCompact]}
          >
            <Text style={styles.restActionText}>+30</Text>
          </Pressable>
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={done ? "Dismiss rest timer" : "Skip rest timer"}
        onPress={actions.skipRest}
        style={[
          styles.restAction,
          styles.skipAction,
          compact && styles.restActionCompact,
        ]}
      >
        <Text style={styles.skipText}>{done ? "OK" : "Skip"}</Text>
      </Pressable>
    </View>
  );
}

const ExerciseLogger = memo(function ExerciseLogger({
  exercise,
  index,
  unit,
  previousSets,
  best,
  actions,
}: {
  exercise: ActiveExercise;
  index: number;
  unit: "kg" | "lb";
  previousSets: SetLog[];
  best?: BestSet;
  actions: Actions;
}) {
  const [showSubs, setShowSubs] = useState(false);
  const isCardio = exercise.type === "Cardio";
  const isTimed = exercise.type === "Timed";
  const isDuration = exercise.type === "Duration";
  const canPr = !isCardio && !isDuration && !isTimed;
  const findStartingWeight =
    !previousSets.length &&
    exercise.type === "Strength" &&
    exercise.equipment !== "Floor" &&
    exercise.equipment !== "Bodyweight" &&
    exercise.suggestedWeight === 0;
  const substitutes = useMemo(() => {
    if (!showSubs) return [] as ExerciseDefinition[];
    const definition = exerciseLibrary.find(
      (item) => item.name === exercise.name,
    );
    const ids = definition?.substitutions ?? [];
    const fromIds = ids
      .map((id) => exerciseLibrary.find((item) => item.id === id))
      .filter((item): item is ExerciseDefinition => Boolean(item));
    const byMovement = exerciseLibrary.filter(
      (item) =>
        item.movement === exercise.movement && item.name !== exercise.name,
    );
    return [...fromIds, ...byMovement]
      .filter(
        (item, i, all) => all.findIndex((other) => other.id === item.id) === i,
      )
      .slice(0, 4);
  }, [showSubs, exercise.name, exercise.movement]);
  const completedCount = exercise.logs.filter((set) => set.completed).length;

  const onSkip = async () => {
    if (
      await confirmAction({
        title: `Skip ${exercise.name}?`,
        message: completedCount
          ? `Its ${completedCount} logged set${completedCount === 1 ? "" : "s"} will be removed from this workout.`
          : "It is removed from this workout only. Your saved plan is unchanged.",
        confirmText: "Skip",
        cancelText: "Keep",
        destructive: true,
      })
    )
      actions.skipExercise(exercise.id);
  };

  return (
    <View style={styles.exerciseCard}>
      <View style={styles.exerciseHeader}>
        <View
          style={[
            styles.exerciseIndex,
            index % 2 === 1 && styles.exerciseIndexWarm,
          ]}
        >
          <Text style={styles.exerciseIndexText}>{index + 1}</Text>
        </View>
        <View style={styles.exerciseCopy}>
          <Text style={styles.exerciseName} accessibilityRole="header">
            {exercise.name}
          </Text>
          <Text style={styles.exerciseTarget}>
            {isCardio || isDuration
              ? `${exercise.repTarget}${isCardio && exercise.distanceKm ? ` · ${exercise.distanceKm} km` : ""}`
              : isTimed
                ? `${exercise.setTarget ?? exercise.sets} sets × ${exercise.repTarget} · ${exercise.restSeconds} sec rest`
                : `${exercise.setTarget ?? exercise.sets} sets × ${exercise.repTarget} reps · ${exercise.restSeconds >= 120 ? `${exercise.restSeconds / 60} min` : `${exercise.restSeconds} sec`} rest`}
          </Text>
        </View>
        <Text style={styles.exerciseDone}>
          {completedCount}/{exercise.logs.length}
        </Text>
      </View>
      {exercise.notes ? (
        <Text style={styles.exerciseNote}>{exercise.notes}</Text>
      ) : null}
      {previousSets.length ? (
        <Text style={styles.previous}>
          Last time:{" "}
          {previousSets
            .map((set) =>
              set.weight ? `${set.weight}×${set.reps}` : `${set.reps}`,
            )
            .join(", ")}
          {canPr && best
            ? ` · Best ${Math.round(best.weight * 10) / 10} ${unit} × ${best.reps}`
            : ""}
        </Text>
      ) : null}
      {findStartingWeight ? (
        <View style={styles.startingWeight}>
          <Text style={styles.startingWeightTitle}>
            First time? Find a starting weight
          </Text>
          <Text style={styles.startingWeightText}>
            Begin light and do controlled reps. Add a little only if form stays
            solid and you could still do 2–3 more good reps. No max test needed.
          </Text>
        </View>
      ) : null}

      <View style={styles.setHeader}>
        <Text style={[styles.setHeading, styles.setNumber]}>
          {isCardio ? "Round" : "Set"}
        </Text>
        <Text style={styles.setHeading}>
          {isCardio
            ? "km"
            : isDuration
              ? `Load (${unit})`
              : isTimed
                ? `Load (${unit})`
                : unit}
        </Text>
        <Text style={styles.setHeading}>
          {isCardio || isDuration ? "Minutes" : isTimed ? "Seconds" : "Reps"}
        </Text>
        <Text style={[styles.setHeading, styles.rpeHeading]}>RPE</Text>
        <Text style={styles.doneHeading}>Done</Text>
      </View>

      {exercise.logs.map((set, setIndex) => {
        const ref = setReference(exercise, set.id, previousSets);
        const repsPlaceholder =
          ref?.reps ||
          (isCardio ? "min" : repTargetDefault(exercise.repTarget) || "—");
        const weightPlaceholder = ref?.weight || (isCardio ? "km" : "0");
        const weight = numberOrZero(set.weight);
        const reps = numberOrZero(set.reps);
        const isPb =
          canPr &&
          set.completed &&
          set.kind !== "warmup" &&
          Boolean(best) &&
          (weight > (best?.weight ?? 0) ||
            (weight === best?.weight && reps > (best?.reps ?? 0)));
        const label = `${exercise.name} set ${setIndex + 1}`;
        return (
          <View
            key={set.id}
            style={[styles.setRow, set.completed && styles.completedRow]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${label}, ${set.kind === "warmup" ? "warm-up" : "working"} set`}
              accessibilityHint="Tap to switch warm-up or working. Long press to remove."
              onPress={() =>
                actions.setSetKind(
                  exercise.id,
                  set.id,
                  set.kind === "warmup" ? "working" : "warmup",
                )
              }
              onLongPress={() => actions.removeSet(exercise.id, set.id)}
              style={[
                styles.setBubble,
                set.kind === "warmup" && styles.warmupBubble,
              ]}
              hitSlop={6}
            >
              <Text style={styles.setCount}>
                {set.kind === "warmup" ? "W" : setIndex + 1}
              </Text>
            </Pressable>
            <TextInput
              accessibilityLabel={`${label} ${isCardio ? "distance in kilometres" : `weight in ${unit}`}`}
              value={set.weight}
              onChangeText={(value) =>
                actions.updateSet(exercise.id, set.id, "weight", value)
              }
              style={[styles.input, set.completed && styles.completedInput]}
              keyboardType="decimal-pad"
              inputMode="decimal"
              selectTextOnFocus
              maxLength={7}
              placeholder={weightPlaceholder}
              placeholderTextColor={colors.textMuted}
            />
            <TextInput
              accessibilityLabel={`${label} ${isCardio || isDuration ? "minutes" : isTimed ? "seconds" : "repetitions"}`}
              value={set.reps}
              onChangeText={(value) =>
                actions.updateSet(exercise.id, set.id, "reps", value)
              }
              style={[styles.input, set.completed && styles.completedInput]}
              keyboardType="decimal-pad"
              inputMode="decimal"
              selectTextOnFocus
              maxLength={5}
              placeholder={repsPlaceholder}
              placeholderTextColor={colors.textMuted}
            />
            <TextInput
              accessibilityLabel={`${label} RPE, 1 to 10`}
              value={set.rpe ?? ""}
              onChangeText={(value) =>
                actions.updateSet(exercise.id, set.id, "rpe", value)
              }
              style={[
                styles.input,
                styles.rpeInput,
                set.completed && styles.completedInput,
              ]}
              keyboardType="decimal-pad"
              inputMode="decimal"
              selectTextOnFocus
              maxLength={4}
              placeholder="—"
              placeholderTextColor={colors.textMuted}
            />
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel={`${label} done${isPb ? ", personal best" : ""}`}
              accessibilityState={{ checked: set.completed }}
              onPress={() => {
                actions.toggleSet(exercise.id, set.id);
                if (!set.completed && exercise.restSeconds > 0)
                  actions.startRest(exercise.restSeconds);
              }}
              style={[
                styles.check,
                set.completed && styles.checked,
                isPb && styles.pbCheck,
              ]}
            >
              <Ionicons
                name={
                  isPb
                    ? "trophy"
                    : set.completed
                      ? "checkmark"
                      : "ellipse-outline"
                }
                size={isPb ? 18 : 22}
                color={set.completed ? colors.white : colors.textMuted}
              />
            </Pressable>
          </View>
        );
      })}

      <View style={styles.quickActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add an empty set to ${exercise.name}`}
          onPress={() => actions.addSet(exercise.id, false)}
          style={styles.addSet}
        >
          <Ionicons name="add-circle-outline" size={19} color={colors.accent} />
          <Text style={styles.addSetLabel}>Add set</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add a set to ${exercise.name} copying the last set`}
          onPress={() => actions.addSet(exercise.id, true)}
          style={styles.addSet}
        >
          <Ionicons name="copy-outline" size={17} color={colors.accent} />
          <Text style={styles.addSetLabel}>Repeat last</Text>
        </Pressable>
      </View>
      {showSubs ? (
        <View style={styles.subList}>
          <Text style={styles.subTitle}>Similar movements (not identical)</Text>
          {substitutes.length ? (
            substitutes.map((item) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`Swap to ${item.name}`}
                onPress={() => {
                  actions.substituteExercise(exercise.id, item);
                  setShowSubs(false);
                }}
                style={styles.subRow}
              >
                <Text style={styles.subName}>{item.name}</Text>
                <Text style={styles.subMeta}>{item.equipment}</Text>
              </Pressable>
            ))
          ) : (
            <Text style={styles.subMeta}>
              No close match in the library. Skip it and add a different
              movement to the plan later.
            </Text>
          )}
        </View>
      ) : null}
      <View style={styles.exerciseActions}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: showSubs }}
          onPress={() => setShowSubs((value) => !value)}
          style={styles.exerciseAction}
        >
          <Ionicons name="swap-horizontal" size={16} color={colors.textMuted} />
          <Text style={styles.exerciseActionText}>
            {showSubs ? "Close" : "Substitute"}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={onSkip}
          style={styles.exerciseAction}
        >
          <Text style={[styles.exerciseActionText, styles.skipExercise]}>
            Skip exercise
          </Text>
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.ink },
  flex: { flex: 1 },
  header: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    height: 70,
    paddingHorizontal: spacing.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  closeButton: {
    width: 46,
    height: 46,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  headerCenter: { alignItems: "center" },
  live: { color: colors.textMuted, fontSize: 11, fontWeight: "800" },
  timer: {
    color: colors.text,
    fontFamily: "SpaceMono",
    fontSize: 18,
    marginTop: 2,
  },
  finishButton: {
    minWidth: 70,
    height: 42,
    borderRadius: 14,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  finishLabel: { color: colors.white, fontSize: 13, fontWeight: "900" },
  progressWrap: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
  },
  progressCopy: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  progressLabel: { color: colors.textMuted, fontSize: 12, fontWeight: "700" },
  percent: { color: colors.accent, fontSize: 12, fontWeight: "900" },
  progressTrack: {
    height: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.accentDim,
    overflow: "hidden",
  },
  progressFill: {
    height: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.accent,
  },
  content: {
    width: "100%",
    maxWidth: 760,
    alignSelf: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: 140,
  },
  workoutTitle: {
    color: colors.text,
    fontSize: 29,
    fontWeight: "900",
    letterSpacing: -1,
  },
  help: {
    color: colors.textMuted,
    fontSize: 14,
    marginTop: 4,
    marginBottom: spacing.lg,
  },
  exerciseCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  exerciseHeader: {
    minHeight: 58,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
  },
  exerciseIndex: {
    width: 46,
    height: 46,
    borderRadius: 16,
    backgroundColor: colors.accentDim,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 12,
  },
  exerciseIndexWarm: { backgroundColor: colors.warmDim },
  exerciseIndexText: { color: colors.text, fontSize: 17, fontWeight: "900" },
  exerciseCopy: { flex: 1 },
  exerciseName: {
    color: colors.text,
    fontSize: 17,
    fontWeight: "900",
    letterSpacing: -0.2,
  },
  exerciseTarget: { color: colors.textMuted, fontSize: 13, marginTop: 4 },
  previous: {
    color: colors.success,
    fontSize: 13,
    fontWeight: "800",
    marginBottom: 7,
  },
  exerciseNote: {
    color: colors.textMuted,
    fontSize: 13,
    lineHeight: 16,
    marginBottom: 7,
  },
  startingWeight: {
    backgroundColor: colors.accentDim,
    borderRadius: 13,
    padding: 11,
    marginBottom: 9,
  },
  startingWeightTitle: {
    color: colors.accent,
    fontSize: 11,
    fontWeight: "900",
  },
  startingWeightText: {
    color: colors.text,
    fontSize: 12,
    lineHeight: 15,
    marginTop: 4,
  },
  setHeader: { height: 32, flexDirection: "row", alignItems: "center", gap: 8 },
  setHeading: {
    flex: 1,
    color: colors.textMuted,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "800",
  },
  setNumber: { flexGrow: 0, flexShrink: 0, flexBasis: "auto", width: 38 },
  doneHeading: {
    width: 50,
    color: colors.textMuted,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "800",
  },
  rpeHeading: { flexGrow: 0, flexShrink: 0, flexBasis: "auto", width: 48 },
  setRow: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  completedRow: {
    backgroundColor: colors.successDim,
    marginHorizontal: -8,
    paddingHorizontal: 8,
    borderRadius: 13,
    borderTopColor: "transparent",
  },
  setBubble: { width: 38, alignItems: "center" },
  warmupBubble: {
    backgroundColor: colors.warmDim,
    borderRadius: 10,
    paddingVertical: 6,
  },
  setCount: { color: colors.text, fontSize: 14, fontWeight: "900" },
  input: {
    flex: 1,
    minWidth: 0,
    height: 48,
    paddingHorizontal: 7,
    textAlign: "center",
    borderRadius: 12,
    color: colors.text,
    backgroundColor: colors.ink,
    fontFamily: "SpaceMono",
    fontSize: 17,
    borderWidth: 1,
    borderColor: colors.line,
  },
  completedInput: {
    borderColor: colors.success,
    backgroundColor: colors.surface,
  },
  rpeInput: { flexGrow: 0, flexShrink: 0, flexBasis: "auto", width: 48 },
  check: {
    width: 52,
    height: 48,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.ink,
  },
  checked: { backgroundColor: colors.success, borderColor: colors.success },
  quickActions: { flexDirection: "row", justifyContent: "center", gap: 12 },
  addSet: {
    height: 46,
    flexDirection: "row",
    gap: 6,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  addSetLabel: { color: colors.accent, fontSize: 13, fontWeight: "800" },
  exerciseActions: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingTop: 10,
  },
  exerciseActionText: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: "800",
  },
  skipExercise: { color: colors.danger },
  completeButton: {
    minHeight: 74,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    marginTop: spacing.sm,
  },
  completeCopy: { flex: 1, marginLeft: 12 },
  completeTitle: { color: colors.white, fontSize: 17, fontWeight: "900" },
  completeSub: { color: "#E8E1FF", fontSize: 13, marginTop: 3 },
  notesCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  notesTitle: { color: colors.text, fontSize: 16, fontWeight: "900" },
  notesHelp: {
    color: colors.textMuted,
    fontSize: 12,
    lineHeight: 15,
    marginTop: 4,
  },
  notesInput: {
    minHeight: 88,
    borderRadius: 13,
    backgroundColor: colors.ink,
    borderWidth: 1,
    borderColor: colors.line,
    color: colors.text,
    fontSize: 13,
    lineHeight: 19,
    padding: 12,
    marginTop: 10,
    textAlignVertical: "top",
  },
  restBar: {
    position: "absolute",
    alignSelf: "center",
    width: "94%",
    maxWidth: 720,
    bottom: 9,
    minHeight: 78,
    borderRadius: 20,
    padding: 11,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.accentSoft,
    flexDirection: "row",
    alignItems: "center",
    shadowColor: "#392776",
    shadowOpacity: 0.18,
    shadowRadius: 20,
  },
  restBarCompact: { width: "97%", minHeight: 70, padding: 8 },
  restIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: colors.accentDim,
    alignItems: "center",
    justifyContent: "center",
  },
  restCopy: { flex: 1, marginLeft: 11 },
  restCopyCompact: { marginLeft: 4 },
  restLabel: { color: colors.textMuted, fontSize: 12, fontWeight: "800" },
  restTime: {
    color: colors.text,
    fontFamily: "SpaceMono",
    fontSize: 19,
    marginTop: 2,
  },
  restAction: {
    height: 46,
    minWidth: 46,
    paddingHorizontal: 11,
    borderRadius: 13,
    backgroundColor: colors.accentDim,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 6,
  },
  restActionCompact: {
    width: 44,
    minWidth: 44,
    paddingHorizontal: 0,
    marginLeft: 4,
  },
  restActionText: { color: colors.accent, fontSize: 13, fontWeight: "900" },
  skipAction: { backgroundColor: colors.accent },
  skipText: { color: colors.white, fontSize: 13, fontWeight: "900" },
  restBarDone: {
    borderColor: colors.success,
    backgroundColor: colors.successDim,
  },
  exerciseDone: {
    color: colors.textMuted,
    fontSize: 13,
    fontWeight: "800",
    marginLeft: 8,
  },
  pbCheck: { backgroundColor: colors.warm, borderColor: colors.warm },
  exerciseAction: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  subList: {
    marginTop: 4,
    marginBottom: 8,
    padding: 10,
    borderRadius: 14,
    backgroundColor: colors.ink,
    gap: 6,
  },
  subTitle: { color: colors.textMuted, fontSize: 12, fontWeight: "800" },
  subRow: {
    minHeight: 46,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  subName: { color: colors.text, fontSize: 14, fontWeight: "800", flex: 1 },
  subMeta: { color: colors.textMuted, fontSize: 12 },
  disabled: { opacity: 0.35 },
});
