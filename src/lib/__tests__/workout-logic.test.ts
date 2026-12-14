import { parseNumber, repTargetDefault } from "@/lib/numbers";
import { convertWeightText } from "@/lib/units";
import {
  addSetToExercise,
  applyFinishedSession,
  bestSetsByExercise,
  buildActiveWorkout,
  buildSession,
  createInitialState,
  findPreviousExercise,
  migrateState,
  personalRecordsFor,
  previousWorkingSets,
  restoreFromBackup,
  sessionVolumeIn,
  summarizeExercises,
  toggleSetCompletion,
  validateBackup,
  weeklyStreak,
} from "@/lib/workout-logic";
import { ActiveExercise, WorkoutPlan, WorkoutSession } from "@/types/workout";

const plan: WorkoutPlan = {
  id: "plan-a",
  name: "Plan A",
  focus: "Strength",
  durationMinutes: 40,
  exercises: [
    {
      id: "ex-squat",
      name: "Goblet Squat",
      muscle: "Legs",
      sets: 3,
      repTarget: "8-12",
      restSeconds: 90,
      suggestedWeight: 0,
      type: "Strength",
    },
    {
      id: "ex-run",
      name: "Easy Run",
      muscle: "Cardio",
      sets: 1,
      repTarget: "20 min",
      restSeconds: 0,
      suggestedWeight: 0,
      type: "Cardio",
      durationMinutes: 20,
      distanceKm: 3,
    },
  ],
};

function session(
  id: string,
  completedAt: number,
  sets: {
    reps: string;
    weight: string;
    completed?: boolean;
    kind?: "warmup" | "working";
  }[],
  weightUnit: "kg" | "lb" = "kg",
  name = "Goblet Squat",
): WorkoutSession {
  const exercise: ActiveExercise = {
    ...plan.exercises[0],
    name,
    logs: sets.map((set, index) => ({
      id: `${id}-s${index}`,
      reps: set.reps,
      weight: set.weight,
      completed: set.completed ?? true,
      kind: set.kind ?? "working",
    })),
  };
  const summary = summarizeExercises([exercise]);
  return {
    id,
    planId: plan.id,
    name: "Plan A",
    completedAt,
    durationSeconds: 1800,
    totalVolume: summary.volume,
    completedSets: summary.completedSets,
    weightUnit,
    exercises: [exercise],
  };
}

describe("numbers", () => {
  it("parses only real numbers", () => {
    expect(parseNumber("62.5")).toBe(62.5);
    expect(parseNumber("62,5")).toBe(62.5);
    expect(parseNumber("8-12")).toBeNull();
    expect(parseNumber("6/side")).toBeNull();
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("abc")).toBeNull();
  });
  it("derives a default rep count from targets", () => {
    expect(repTargetDefault("8–12")).toBe("8");
    expect(repTargetDefault("8-12")).toBe("8");
    expect(repTargetDefault("6/side")).toBe("6");
    expect(repTargetDefault("10")).toBe("10");
    expect(repTargetDefault("AMRAP")).toBe("");
    expect(repTargetDefault("30 sec")).toBe("");
  });
});

describe("set logging", () => {
  it("never stores a rep range as reps and never produces NaN volume", () => {
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    const squat = active.exercises[0];
    const withWeight = {
      ...squat,
      logs: squat.logs.map((set, i) =>
        i === 0 ? { ...set, weight: "20" } : set,
      ),
    };
    const toggled = toggleSetCompletion(withWeight, withWeight.logs[0].id, []);
    expect(toggled.logs[0].reps).toBe("8");
    const result = buildSession(
      { ...active, exercises: [toggled] },
      Date.now(),
    );
    expect(result.totalVolume).toBe(160);
    expect(Number.isFinite(result.totalVolume)).toBe(true);
  });

  it("fills empty fields from the matching set of last session", () => {
    const previous = previousWorkingSets(
      findPreviousExercise(
        [
          session("old", 1000, [
            { reps: "10", weight: "24" },
            { reps: "9", weight: "26" },
          ]),
        ],
        "goblet squat",
      ),
      "kg",
    );
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    const squat = active.exercises[0];
    const second = toggleSetCompletion(squat, squat.logs[1].id, previous);
    expect(second.logs[1]).toMatchObject({
      reps: "9",
      weight: "26",
      completed: true,
    });
    const third = toggleSetCompletion(second, squat.logs[2].id, previous);
    expect(third.logs[2]).toMatchObject({ reps: "9", weight: "26" });
  });

  it("with no history, an empty set inherits the load of the set above", () => {
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    const squat = active.exercises[0];
    const first = {
      ...squat,
      logs: squat.logs.map((set, i) =>
        i === 0 ? { ...set, weight: "16", reps: "10" } : set,
      ),
    };
    const done = toggleSetCompletion(first, first.logs[1].id, []);
    expect(done.logs[1]).toMatchObject({
      weight: "16",
      reps: "10",
      completed: true,
    });
  });

  it("does not overwrite values the user typed", () => {
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    const squat = active.exercises[0];
    const typed = {
      ...squat,
      logs: squat.logs.map((set) => ({ ...set, reps: "5", weight: "30" })),
    };
    const toggled = toggleSetCompletion(typed, typed.logs[0].id, [
      { id: "x", reps: "10", weight: "24", completed: true },
    ]);
    expect(toggled.logs[0]).toMatchObject({ reps: "5", weight: "30" });
  });

  it("unticking keeps the numbers", () => {
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    const squat = active.exercises[0];
    const on = toggleSetCompletion(squat, squat.logs[0].id, []);
    const off = toggleSetCompletion(on, squat.logs[0].id, []);
    expect(off.logs[0]).toMatchObject({ completed: false, reps: "8" });
  });

  it("gives every new set a unique id even within one millisecond", () => {
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    let exercise = active.exercises[0];
    for (let i = 0; i < 50; i += 1) exercise = addSetToExercise(exercise, true);
    const ids = exercise.logs.map((set) => set.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("excludes warm-ups and cardio from volume", () => {
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    const [squat, run] = active.exercises;
    const logged = buildSession(
      {
        ...active,
        exercises: [
          {
            ...squat,
            logs: [
              {
                id: "w",
                reps: "10",
                weight: "10",
                completed: true,
                kind: "warmup",
              },
              {
                id: "a",
                reps: "10",
                weight: "20",
                completed: true,
                kind: "working",
              },
              {
                id: "b",
                reps: "10",
                weight: "20",
                completed: false,
                kind: "working",
              },
            ],
          },
          { ...run, logs: [{ ...run.logs[0], completed: true }] },
        ],
      },
      Date.now(),
    );
    expect(logged.totalVolume).toBe(200);
    expect(logged.completedSets).toBe(3);
  });
});

describe("finishing a workout", () => {
  it("is idempotent: finishing the same workout twice never duplicates history", () => {
    const starter = createInitialState(plan);
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    const state = { ...starter, activeWorkout: active };
    const saved = buildSession(active, Date.now());
    const once = applyFinishedSession(state, saved);
    const twice = applyFinishedSession(
      { ...once, activeWorkout: active },
      saved,
    );
    expect(once.activeWorkout).toBeNull();
    expect(twice.history).toHaveLength(1);
    expect(twice.history[0].id).toBe(active.id);
  });

  it("advances a weekly scheduled session only once", () => {
    const now = new Date("2026-11-30T08:00:00Z").getTime();
    const starter = createInitialState(plan);
    const active = {
      ...buildActiveWorkout(plan, { weightUnit: "kg", now }),
      scheduledWorkoutId: "sch",
    };
    const state = {
      ...starter,
      activeWorkout: active,
      schedule: [
        {
          id: "sch",
          planId: plan.id,
          title: "A",
          startISO: "2026-11-30T07:00:00Z",
          durationMinutes: 40,
          recurrence: "weekly" as const,
          weekdays: [1],
          status: "upcoming" as const,
        },
      ],
    };
    const saved = buildSession(active, now);
    const once = applyFinishedSession(state, saved, now);
    const again = applyFinishedSession(
      { ...once, activeWorkout: active },
      saved,
      now,
    );
    expect(new Date(once.schedule[0].startISO).getTime()).toBeGreaterThan(now);
    expect(again.schedule[0].startISO).toBe(once.schedule[0].startISO);
  });
});

describe("migration", () => {
  it("keeps valid plans unchanged and coerces wrongly typed plan fields", () => {
    const hostile = {
      id: "plan-x",
      name: "Imported",
      focus: { evil: true },
      durationMinutes: "<img src=x onerror=alert(1)>",
      exercises: [
        {
          id: "ex-x",
          name: "Run",
          muscle: "Cardio",
          sets: "3",
          repTarget: "<script>alert(1)</script>",
          restSeconds: 60,
          suggestedWeight: 0,
          type: "Cardio",
          distanceKm: "<b>5</b>",
          notes: ["not", "text"],
        },
        { id: "nameless" },
      ],
    };
    const report = migrateState(
      { schemaVersion: 5, plans: [plan, hostile] },
      plan,
    );
    expect(report.state.plans[0]).toEqual(plan);
    const imported = report.state.plans[1];
    expect(imported.focus).toBe("");
    expect(imported.durationMinutes).toBe(0);
    expect(imported.exercises).toHaveLength(1);
    expect(imported.exercises[0]).not.toHaveProperty("distanceKm");
    expect(imported.exercises[0]).not.toHaveProperty("notes");
    expect(imported.exercises[0].sets).toBe(1);
  });

  it("keeps valid history and drops only unreadable records", () => {
    const good = session("good", 2000, [{ reps: "10", weight: "20" }]);
    const report = migrateState(
      {
        schemaVersion: 4,
        weightUnit: "lb",
        history: [good, { id: "broken" }, null, "junk", { ...good }],
        plans: [plan],
        schedule: "not-an-array",
      },
      plan,
    );
    expect(report.state.history.map((item) => item.id)).toEqual(["good"]);
    expect(report.droppedRecords).toBe(3);
    expect(report.state.schedule).toEqual([]);
    expect(report.fromVersion).toBe(4);
    expect(report.state.schemaVersion).toBe(5);
  });

  it("stamps legacy sessions with the unit that was active when they were saved", () => {
    const legacy = {
      ...session("old", 1, [{ reps: "5", weight: "100" }]),
      weightUnit: undefined,
    };
    const report = migrateState(
      { weightUnit: "lb", history: [legacy], plans: [plan], schedule: [] },
      plan,
    );
    expect(report.state.history[0].weightUnit).toBe("lb");
  });

  it("repairs a null (NaN) volume saved by older builds", () => {
    const broken = {
      ...session("old", 1, [{ reps: "10", weight: "20" }]),
      totalVolume: null,
    };
    const report = migrateState(
      { history: [broken], plans: [plan], schedule: [] },
      plan,
    );
    expect(report.state.history[0].totalVolume).toBe(200);
  });

  it("falls back to defaults for non-object data", () => {
    expect(migrateState("garbage", plan).state.plans[0].id).toBe(plan.id);
    expect(migrateState(null, plan).state.history).toEqual([]);
  });
});

describe("backup", () => {
  const backup = (data: object, schemaVersion = 4) => ({
    app: "KineticForm",
    schemaVersion,
    exportedAt: "2026-01-01T00:00:00Z",
    data: { plans: [plan], history: [], schedule: [], ...data },
  });

  it("rejects files that are not KineticForm backups", () => {
    expect(() => validateBackup({ hello: 1 })).toThrow();
    expect(() => validateBackup(backup({}, 99))).toThrow(/version 99/);
    expect(() =>
      validateBackup({ app: "KineticForm", schemaVersion: 4, data: {} }),
    ).toThrow();
  });

  it("merges a v3 backup without customExercises/programs (previously crashed)", () => {
    const current = createInitialState(plan);
    const report = restoreFromBackup(
      current,
      backup(
        { history: [session("from-backup", 5, [{ reps: "5", weight: "50" }])] },
        3,
      ),
      "merge",
      plan,
    );
    expect(report.state.history.map((item) => item.id)).toEqual([
      "from-backup",
    ]);
    expect(report.state.customExercises).toEqual([]);
  });

  it("merge never duplicates or loses sessions, and keeps the local active workout", () => {
    const a = session("a", 1, [{ reps: "5", weight: "50" }]);
    const b = session("b", 2, [{ reps: "5", weight: "55" }]);
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    const current = {
      ...createInitialState(plan),
      history: [a],
      activeWorkout: active,
    };
    const merged = restoreFromBackup(
      current,
      backup({ history: [a, b] }),
      "merge",
      plan,
    ).state;
    expect(merged.history.map((item) => item.id)).toEqual(["b", "a"]);
    expect(merged.activeWorkout?.id).toBe(active.id);
    const again = restoreFromBackup(
      merged,
      backup({ history: [a, b] }),
      "merge",
      plan,
    ).state;
    expect(again.history).toHaveLength(2);
  });

  it("replace uses the backup contents", () => {
    const current = {
      ...createInitialState(plan),
      history: [session("local", 1, [])],
    };
    const replaced = restoreFromBackup(
      current,
      backup({ history: [] }),
      "replace",
      plan,
    ).state;
    expect(replaced.history).toEqual([]);
  });

  it("round-trips through JSON unchanged", () => {
    const state = {
      ...createInitialState(plan),
      history: [session("a", 10, [{ reps: "5", weight: "50" }])],
    };
    const file = JSON.parse(
      JSON.stringify({
        app: "KineticForm",
        schemaVersion: 5,
        exportedAt: "x",
        data: state,
      }),
    );
    const restored = restoreFromBackup(
      createInitialState(plan),
      file,
      "replace",
      plan,
    ).state;
    expect(restored.history).toEqual(state.history);
    expect(restored.plans).toEqual(state.plans);
  });
});

describe("units and records", () => {
  it("does not relabel history when the unit changes", () => {
    const kgSession = session("kg", 1, [{ reps: "5", weight: "100" }], "kg");
    const best = bestSetsByExercise([kgSession], "lb").get("goblet squat");
    expect(best?.weight).toBeCloseTo(220.46, 1);
    expect(convertWeightText("100", "kg", "lb")).toBe("220.5");
    expect(convertWeightText("100", "kg", "kg")).toBe("100");
    expect(convertWeightText("heavy", "kg", "lb")).toBe("heavy");
    expect(sessionVolumeIn(kgSession, "lb")).toBe(1102);
  });

  it("ignores unfinished and warm-up sets when finding records", () => {
    const history = [
      session("s1", 1, [
        { reps: "5", weight: "60" },
        { reps: "5", weight: "200", completed: false },
        { reps: "5", weight: "150", kind: "warmup" },
      ]),
    ];
    expect(bestSetsByExercise(history, "kg").get("goblet squat")?.weight).toBe(
      60,
    );
  });

  it("reports a PR only when an earlier best exists and is beaten", () => {
    const first = session("s1", 1, [{ reps: "5", weight: "60" }]);
    const second = session("s2", 2, [{ reps: "5", weight: "62.5" }]);
    expect(personalRecordsFor(first, [first], "kg")).toEqual([]);
    expect(personalRecordsFor(second, [second, first], "kg")).toEqual([
      expect.objectContaining({ weight: 62.5, previousWeight: 60 }),
    ]);
  });

  it("counts a weekly streak across consecutive weeks", () => {
    const now = new Date(2026, 10, 25, 12).getTime(); // Wed
    const day = 86400000;
    const history = [
      session("w0", now - day, []),
      session("w1", now - 7 * day, []),
      session("w2", now - 14 * day, []),
      session("w4", now - 28 * day, []),
    ];
    expect(weeklyStreak(history, now)).toBe(3);
    expect(weeklyStreak([], now)).toBe(0);
  });
});
