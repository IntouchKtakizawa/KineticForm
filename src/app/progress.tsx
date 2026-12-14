import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Screen, SectionHeader } from "@/components/ui";
import { colors, radius, spacing } from "@/constants/theme";
import { formatNumber } from "@/lib/numbers";
import {
  bestSetsByExercise,
  personalRecordsFor,
  sessionVolumeIn,
  weeklyStreak,
} from "@/lib/workout-logic";
import { useWorkout } from "@/store/workout-store";
import { confirmAction } from "@/utils/alerts";

const PAGE = 20;

function formatDate(timestamp: number) {
  return new Date(timestamp).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export default function ProgressScreen() {
  const { history, schedule, weightUnit, deleteSession } = useWorkout();
  const { finished } = useLocalSearchParams<{ finished?: string }>();
  const [visible, setVisible] = useState(PAGE);
  const [dismissedSummary, setDismissedSummary] = useState(false);
  const totalSets = history.reduce(
    (sum, session) => sum + session.completedSets,
    0,
  );
  const totalMinutes = Math.round(
    history.reduce((sum, session) => sum + session.durationSeconds, 0) / 60,
  );
  const recent = history.slice(0, 8).reverse();
  const recentVolumes = recent.map((session) =>
    sessionVolumeIn(session, weightUnit),
  );
  const maxVolume = Math.max(1, ...recentVolumes);
  const completedPlanned = history.filter(
    (session) => session.scheduledWorkoutId,
  ).length;
  const planned =
    completedPlanned +
    schedule.filter((item) => !item.optional && item.status !== "completed")
      .length;
  const bestSet = useMemo(() => {
    let top: { name: string; weight: number; reps: number } | null = null;
    bestSetsByExercise(history, weightUnit).forEach((set) => {
      if (!top || set.weight > top.weight)
        top = { name: set.exerciseName, weight: set.weight, reps: set.reps };
    });
    return top as { name: string; weight: number; reps: number } | null;
  }, [history, weightUnit]);
  const streak = useMemo(() => weeklyStreak(history), [history]);
  const justFinished =
    !dismissedSummary && finished
      ? history.find((session) => session.id === finished)
      : undefined;
  const records = useMemo(
    () =>
      justFinished ? personalRecordsFor(justFinished, history, weightUnit) : [],
    [justFinished, history, weightUnit],
  );

  const removeSession = async (id: string, name: string) => {
    if (
      await confirmAction({
        title: `Delete “${name}” from history?`,
        message:
          "This permanently removes the session and its sets from this device. Download a backup first if you might want it back.",
        confirmText: "Delete",
        destructive: true,
      })
    )
      deleteSession(id);
  };

  return (
    <Screen>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() =>
          router.canGoBack() ? router.back() : router.replace("/")
        }
        style={styles.back}
      >
        <Ionicons name="arrow-back" size={22} color={colors.text} />
      </Pressable>
      <View style={styles.titleIcon}>
        <Text style={styles.trophy}>🏆</Text>
      </View>
      <Text style={styles.title}>Your wins</Text>
      <Text style={styles.subtitle}>
        Every workout counts. Look what you’ve done!
      </Text>

      {justFinished ? (
        <View style={styles.finishedCard} accessibilityLiveRegion="polite">
          <View style={styles.finishedTop}>
            <Text style={styles.finishedEyebrow}>WORKOUT SAVED</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss workout summary"
              onPress={() => setDismissedSummary(true)}
              hitSlop={12}
            >
              <Ionicons name="close" size={20} color={colors.textMuted} />
            </Pressable>
          </View>
          <Text style={styles.finishedTitle}>{justFinished.name}</Text>
          <Text style={styles.finishedStats}>
            {Math.round(justFinished.durationSeconds / 60)} min ·{" "}
            {justFinished.completedSets} sets ·{" "}
            {sessionVolumeIn(justFinished, weightUnit).toLocaleString()}{" "}
            {weightUnit} volume
          </Text>
          {records.length ? (
            records.map((record) => (
              <Text key={record.exerciseName} style={styles.recordLine}>
                🏆 {record.exerciseName}: {formatNumber(record.weight)}{" "}
                {weightUnit} × {record.reps} (was{" "}
                {formatNumber(record.previousWeight)} × {record.previousReps})
              </Text>
            ))
          ) : (
            <Text style={styles.finishedNote}>
              No new personal bests this time — consistency is what builds them.
            </Text>
          )}
        </View>
      ) : null}

      <View style={styles.summaryGrid}>
        <View style={[styles.summaryCard, styles.purpleCard]}>
          <Ionicons name="checkmark-circle" size={25} color={colors.accent} />
          <Text style={styles.summaryValue}>{history.length}</Text>
          <Text style={styles.summaryLabel}>workouts</Text>
        </View>
        <View style={[styles.summaryCard, styles.greenCard]}>
          <Ionicons name="fitness" size={25} color={colors.success} />
          <Text style={styles.summaryValue}>{totalSets}</Text>
          <Text style={styles.summaryLabel}>sets done</Text>
        </View>
        <View style={[styles.summaryCard, styles.orangeCard]}>
          <Ionicons name="time" size={25} color="#C87500" />
          <Text style={styles.summaryValue}>{totalMinutes}</Text>
          <Text style={styles.summaryLabel}>minutes</Text>
        </View>
      </View>

      <SectionHeader
        title="Training volume"
        action={`Last ${recent.length} workouts`}
      />
      <View
        style={styles.chartCard}
        accessibilityLabel={`Training volume for the last ${recent.length} workouts. Highest ${maxVolume} ${weightUnit} repetitions.`}
      >
        {recent.length ? (
          <View style={styles.chart}>
            {recent.map((session, index) => (
              <View
                key={session.id}
                style={styles.barColumn}
                accessible
                accessibilityLabel={`${formatDate(session.completedAt)}: ${recentVolumes[index]} ${weightUnit}`}
              >
                <Text style={styles.barValue}>
                  {recentVolumes[index] >= 1000
                    ? `${Math.round(recentVolumes[index] / 100) / 10}k`
                    : recentVolumes[index] || ""}
                </Text>
                <View
                  style={[
                    styles.bar,
                    {
                      height: Math.max(
                        4,
                        (recentVolumes[index] / maxVolume) * 100,
                      ),
                    },
                    !recentVolumes[index] && styles.barEmpty,
                  ]}
                />
                <Text style={styles.barLabel}>
                  {formatDate(session.completedAt)}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.empty}>
            Complete a workout to see a traceable volume trend.
          </Text>
        )}
        <Text style={styles.chartNote}>
          Volume = completed working-set weight × reps. Bodyweight, timed, and
          distance work are excluded from this comparison.
        </Text>
      </View>

      <View style={styles.insightRow}>
        <View style={styles.insight}>
          <Text style={styles.insightValue}>{streak}</Text>
          <Text style={styles.insightLabel}>
            week{streak === 1 ? "" : "s"} in a row with a workout
          </Text>
        </View>
        <View style={styles.insight}>
          <Text style={styles.insightValue}>
            {bestSet?.weight
              ? `${formatNumber(bestSet.weight)} ${weightUnit}`
              : "—"}
          </Text>
          <Text style={styles.insightLabel}>
            {bestSet ? `Heaviest: ${bestSet.name}` : "No loaded sets yet"}
            {bestSet?.reps ? ` × ${bestSet.reps}` : ""}
          </Text>
        </View>
      </View>

      <SectionHeader title="Past workouts" />
      <View style={styles.historyList}>
        {!history.length ? (
          <View style={styles.emptyHistory}>
            <Ionicons name="sparkles-outline" size={25} color={colors.accent} />
            <Text style={styles.emptyHistoryTitle}>
              Your first win starts here
            </Text>
            <Text style={styles.emptyHistoryText}>
              Finish any workout and it will appear here automatically.
            </Text>
          </View>
        ) : null}
        {history.slice(0, visible).map((session, index) => (
          <View key={session.id} style={styles.historyRow}>
            <View
              style={[styles.historyIcon, index === 0 && styles.latestIcon]}
            >
              <Ionicons
                name={index === 0 ? "star" : "checkmark"}
                size={21}
                color={index === 0 ? colors.accent : colors.success}
              />
            </View>
            <View style={styles.historyCopy}>
              <Text style={styles.historyName}>{session.name}</Text>
              <Text style={styles.historyDate}>
                {formatDate(session.completedAt)} ·{" "}
                {Math.round(session.durationSeconds / 60)} min ·{" "}
                {session.completedSets} sets
              </Text>
              {session.notes ? (
                <Text numberOfLines={2} style={styles.historyNote}>
                  {session.notes}
                </Text>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${session.name} from history`}
              onPress={() => removeSession(session.id, session.name)}
              hitSlop={8}
              style={styles.deleteButton}
            >
              <Ionicons
                name="trash-outline"
                size={18}
                color={colors.textMuted}
              />
            </Pressable>
          </View>
        ))}
        {history.length > visible ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setVisible((count) => count + PAGE)}
            style={styles.moreButton}
          >
            <Text style={styles.moreText}>
              Show more ({history.length - visible} older)
            </Text>
          </Pressable>
        ) : null}
      </View>
      {completedPlanned || planned ? (
        <Text style={styles.chartNote}>
          {completedPlanned} of {planned} planned sessions completed.
        </Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  back: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
    marginBottom: spacing.md,
  },
  finishedCard: {
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: colors.success,
  },
  finishedTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  finishedEyebrow: {
    color: colors.success,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1,
  },
  finishedTitle: {
    color: colors.text,
    fontSize: 22,
    fontWeight: "900",
    marginTop: 6,
  },
  finishedStats: { color: colors.textMuted, fontSize: 14, marginTop: 4 },
  finishedNote: { color: colors.textMuted, fontSize: 13, marginTop: 10 },
  recordLine: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "800",
    marginTop: 8,
  },
  barValue: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: "800",
    marginBottom: 3,
  },
  barEmpty: { backgroundColor: colors.line },
  deleteButton: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  moreButton: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  moreText: { color: colors.accent, fontSize: 14, fontWeight: "800" },
  titleIcon: {
    width: 58,
    height: 58,
    borderRadius: 20,
    backgroundColor: colors.warmDim,
    alignItems: "center",
    justifyContent: "center",
  },
  trophy: { fontSize: 29 },
  title: {
    color: colors.text,
    fontSize: 36,
    fontWeight: "900",
    letterSpacing: -1.4,
    marginTop: 16,
  },
  subtitle: {
    color: colors.textMuted,
    fontSize: 15,
    lineHeight: 22,
    marginTop: 5,
  },
  summaryGrid: { flexDirection: "row", gap: 10, marginTop: spacing.lg },
  summaryCard: {
    flex: 1,
    minHeight: 134,
    borderRadius: radius.md,
    padding: 14,
    justifyContent: "space-between",
  },
  purpleCard: { backgroundColor: colors.accentDim },
  greenCard: { backgroundColor: colors.successDim },
  orangeCard: { backgroundColor: colors.warmDim },
  summaryValue: {
    color: colors.text,
    fontSize: 27,
    fontWeight: "900",
    marginTop: 12,
  },
  summaryLabel: { color: colors.textMuted, fontSize: 11, fontWeight: "800" },
  historyList: { gap: 10 },
  historyRow: {
    minHeight: 78,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
  },
  historyIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.successDim,
    marginRight: 12,
  },
  latestIcon: { backgroundColor: colors.accentDim },
  historyCopy: { flex: 1 },
  historyName: { color: colors.text, fontSize: 15, fontWeight: "800" },
  historyDate: { color: colors.textMuted, fontSize: 11, marginTop: 4 },
  historyNote: {
    color: colors.textMuted,
    fontSize: 10,
    lineHeight: 14,
    marginTop: 5,
  },
  latest: { color: colors.accent, fontSize: 10, fontWeight: "900" },
  chartCard: {
    padding: 16,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chart: { height: 142, flexDirection: "row", alignItems: "flex-end", gap: 7 },
  barColumn: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  bar: {
    width: "72%",
    maxWidth: 40,
    borderRadius: 8,
    backgroundColor: colors.accent,
  },
  barLabel: { color: colors.textMuted, fontSize: 8, marginTop: 6 },
  chartNote: {
    color: colors.textMuted,
    fontSize: 10,
    lineHeight: 15,
    marginTop: 13,
  },
  empty: {
    color: colors.textMuted,
    fontSize: 12,
    paddingVertical: 30,
    textAlign: "center",
  },
  insightRow: { flexDirection: "row", gap: 10, marginTop: 10 },
  insight: {
    flex: 1,
    minHeight: 85,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    padding: 13,
    justifyContent: "center",
  },
  insightValue: { color: colors.text, fontSize: 20, fontWeight: "900" },
  insightLabel: {
    color: colors.textMuted,
    fontSize: 10,
    lineHeight: 14,
    marginTop: 5,
  },
  emptyHistory: {
    minHeight: 132,
    borderRadius: 18,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  emptyHistoryTitle: {
    color: colors.text,
    fontSize: 14,
    fontWeight: "900",
    marginTop: 8,
  },
  emptyHistoryText: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
    marginTop: 4,
  },
});
