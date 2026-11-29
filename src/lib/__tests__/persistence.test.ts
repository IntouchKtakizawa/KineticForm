import {
  ACTIVE_KEY,
  createPersister,
  KeyValueStore,
  LEGACY_KEY,
  loadState,
  MAIN_KEY,
  PRE_MIGRATION_PREFIX,
  RECOVERY_PREFIX,
} from "@/lib/persistence";
import { buildActiveWorkout, createInitialState } from "@/lib/workout-logic";
import { WorkoutPlan, WorkoutState } from "@/types/workout";

const plan: WorkoutPlan = {
  id: "plan-a",
  name: "Plan A",
  focus: "Strength",
  durationMinutes: 40,
  exercises: [
    {
      id: "ex",
      name: "Push-up",
      muscle: "Chest",
      sets: 2,
      repTarget: "10",
      restSeconds: 60,
      suggestedWeight: 0,
      type: "Strength",
    },
  ],
};

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const writes: string[] = [];
  const store: KeyValueStore & { data: Map<string, string>; writes: string[] } =
    {
      data,
      writes,
      async getItem(key) {
        return data.has(key) ? data.get(key)! : null;
      },
      async setItem(key, value) {
        writes.push(key);
        data.set(key, value);
      },
    };
  return store;
}

const withHistory = (count: number): WorkoutState => ({
  ...createInitialState(plan),
  history: Array.from({ length: count }, (_, index) => ({
    id: `session-${index}`,
    planId: plan.id,
    name: "Plan A",
    completedAt: 1_700_000_000_000 - index * 1000,
    durationSeconds: 600,
    totalVolume: 0,
    completedSets: 1,
    weightUnit: "kg" as const,
    exercises: [],
  })),
});

describe("loadState", () => {
  it("keeps a recovery copy of corrupted data instead of overwriting it", async () => {
    const corrupted = '{"history":[{"id":"real-session"';
    const store = memoryStore({ [MAIN_KEY]: corrupted });
    const result = await loadState(store, plan, 42);
    expect(result.writable).toBe(true);
    expect(result.notices[0]).toMatch(/recovery copy/);
    expect(store.data.get(`${RECOVERY_PREFIX}42`)).toBe(corrupted);
  });

  it("refuses to write when a recovery copy cannot be made", async () => {
    const store = memoryStore({ [MAIN_KEY]: "{broken" });
    store.setItem = async () => {
      throw new Error("quota");
    };
    const result = await loadState(store, plan);
    expect(result.writable).toBe(false);
  });

  it("refuses to write when storage cannot be read", async () => {
    const store = memoryStore();
    store.getItem = async () => {
      throw new Error("unavailable");
    };
    const result = await loadState(store, plan);
    expect(result.writable).toBe(false);
  });

  it("migrates legacy v2 data and keeps a pre-migration snapshot", async () => {
    const legacy = JSON.stringify({ ...withHistory(2), schemaVersion: 3 });
    const store = memoryStore({ [LEGACY_KEY]: legacy });
    const result = await loadState(store, plan);
    expect(result.state.history).toHaveLength(2);
    expect(result.state.schemaVersion).toBe(5);
    expect(store.data.get(`${PRE_MIGRATION_PREFIX}3`)).toBe(legacy);
  });

  it("skips the pre-migration snapshot for very large data (web quota)", async () => {
    const big = JSON.stringify({ ...withHistory(9000), schemaVersion: 4 });
    expect(big.length).toBeGreaterThan(1_500_000);
    const store = memoryStore({ [MAIN_KEY]: big });
    const result = await loadState(store, plan);
    expect(result.state.history).toHaveLength(9000);
    expect(store.data.has(`${PRE_MIGRATION_PREFIX}4`)).toBe(false);
  });

  it("prefers the dedicated active-workout key, including an explicit null", async () => {
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    const main = JSON.stringify({
      ...withHistory(0),
      schemaVersion: 5,
      activeWorkout: active,
    });
    const resumed = await loadState(memoryStore({ [MAIN_KEY]: main }), plan);
    expect(resumed.state.activeWorkout?.id).toBe(active.id);
    const finished = await loadState(
      memoryStore({ [MAIN_KEY]: main, [ACTIVE_KEY]: "null" }),
      plan,
    );
    expect(finished.state.activeWorkout).toBeNull();
  });
});

describe("createPersister", () => {
  it("writes history once and only rewrites the small active key while logging", async () => {
    const store = memoryStore();
    const persist = createPersister(store, () => {});
    const base = withHistory(500);
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    let state: WorkoutState = { ...base, activeWorkout: active };
    await persist(state);
    expect(store.writes).toEqual([MAIN_KEY, ACTIVE_KEY]);
    for (let i = 0; i < 10; i += 1) {
      state = {
        ...state,
        activeWorkout: { ...state.activeWorkout!, notes: `n${i}` },
      };
      await persist(state);
    }
    expect(store.writes.filter((key) => key === MAIN_KEY)).toHaveLength(1);
    expect(store.writes.filter((key) => key === ACTIVE_KEY)).toHaveLength(11);
  });

  it("round-trips: what is persisted loads back identically", async () => {
    const store = memoryStore();
    const persist = createPersister(store, () => {});
    const active = buildActiveWorkout(plan, { weightUnit: "lb" });
    const state = { ...withHistory(3), activeWorkout: active };
    await persist(state);
    const loaded = await loadState(store, plan);
    expect(loaded.state.history).toEqual(state.history);
    expect(loaded.state.activeWorkout).toEqual(active);
  });

  it("writes history before clearing the active workout when finishing", async () => {
    const store = memoryStore();
    const persist = createPersister(store, () => {});
    const active = buildActiveWorkout(plan, { weightUnit: "kg" });
    await persist({ ...withHistory(0), activeWorkout: active });
    store.writes.length = 0;
    await persist({ ...withHistory(1), activeWorkout: null });
    expect(store.writes).toEqual([MAIN_KEY, ACTIVE_KEY]);
  });

  it("reports write failures and retries a full write next time", async () => {
    const store = memoryStore();
    const errors: unknown[] = [];
    const persist = createPersister(store, (error) => errors.push(error));
    const original = store.setItem;
    store.setItem = async () => {
      throw new Error("QuotaExceededError");
    };
    await persist(withHistory(1));
    expect(errors).toHaveLength(1);
    store.setItem = original;
    const state = withHistory(1);
    await persist({
      ...state,
      activeWorkout: buildActiveWorkout(plan, { weightUnit: "kg" }),
    });
    expect(store.data.has(MAIN_KEY)).toBe(true);
  });
});
