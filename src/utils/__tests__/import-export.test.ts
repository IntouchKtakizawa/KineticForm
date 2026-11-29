import { historyCsv } from "@/utils/export-workout";
import { parseWorkoutText } from "@/utils/import-parser";
import { WorkoutSession } from "@/types/workout";

describe("parseWorkoutText", () => {
  it("parses headings, sets, reps, load and rest", () => {
    const workouts = parseWorkoutText(
      [
        "Monday - Push day",
        "1. Bench Press 3x8-10 60kg 90 sec rest",
        "• Push-up — 3 x 12",
        "Leg day",
        "Goblet squat 4×10",
      ].join("\n"),
    );
    expect(workouts.map((item) => item.name)).toEqual(["Push day", "Leg day"]);
    const [bench, pushup] = workouts[0].exercises;
    expect(bench).toMatchObject({
      sets: 3,
      repTarget: "8–10",
      suggestedWeight: 60,
      restSeconds: 90,
    });
    expect(bench.name.toLowerCase()).toContain("bench");
    expect(pushup.sets).toBe(3);
    expect(workouts[1].exercises[0].sets).toBe(4);
  });

  it("skips lines with no exercise name instead of matching a random exercise", () => {
    const workouts = parseWorkoutText("Workout A\n3x10\nRow 3x10");
    expect(workouts[0].exercises).toHaveLength(1);
  });

  it("flags unknown exercises as unmatched rather than guessing", () => {
    const [workout] = parseWorkoutText("Zercher Pogo Thing 3x5");
    expect(workout.exercises[0].importConfidence).toBe("unmatched");
    expect(workout.exercises[0].originalText).toBe("Zercher Pogo Thing 3x5");
  });

  it("returns nothing for text without sets", () => {
    expect(parseWorkoutText("Just some notes\nabout nothing")).toEqual([]);
  });
});

describe("historyCsv", () => {
  const session: WorkoutSession = {
    id: "s",
    planId: "p",
    name: 'Day "A"',
    completedAt: Date.UTC(2026, 0, 2),
    durationSeconds: 1800,
    totalVolume: 0,
    completedSets: 1,
    notes: '=HYPERLINK("http://evil")',
    weightUnit: "lb",
    exercises: [
      {
        id: "e",
        name: "Squat",
        muscle: "Legs",
        sets: 1,
        repTarget: "5",
        restSeconds: 60,
        suggestedWeight: 0,
        logs: [{ id: "l", reps: "5", weight: "135", completed: true }],
      },
    ],
  };

  it("quotes values, neutralises formulas and records the unit", () => {
    const [header, row] = historyCsv([session]).split("\n");
    expect(header).toContain("weight_unit");
    expect(row).toContain('"Day ""A"""');
    expect(row).toContain(`"'=HYPERLINK(""http://evil"")"`);
    expect(row.endsWith('"lb"')).toBe(true);
  });
});
