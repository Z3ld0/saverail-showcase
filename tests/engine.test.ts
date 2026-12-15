import { describe, expect, it } from "vitest";
import { paydays, project, scheduleValid } from "../src/engine";
import type { Goal, Plan, Scenario, Schedule } from "../src/model";

const noScenario = (): Scenario => ({ percent: 100, pauseUntil: "", boostFrom: "", boost: 0n });

const goal = (overrides: Partial<Goal> = {}): Goal => ({
  id: "goal",
  kind: "custom",
  name: "Goal",
  target: 1_000n,
  assigned: 0n,
  due: "",
  ...overrides,
});

const schedule = (overrides: Partial<Schedule> = {}): Schedule => ({
  next: "2025-01-01",
  frequency: "monthly",
  day1: 1,
  day2: 15,
  ...overrides,
});

const plan = (overrides: Partial<Plan> = {}): Plan => ({
  currency: "USD",
  income: 0n,
  essentials: 0n,
  other: 0n,
  reserve: 0n,
  unassigned: 0n,
  months: 3,
  shared: false,
  schedule: schedule(),
  goals: [goal()],
  scenarios: [],
  ...overrides,
});

describe("scheduleValid and paydays", () => {
  it("releases a surplus once after all priority goals are covered", () => {
    const input = plan({
      income: 100n, unassigned: 120n,
      goals: [goal({id:"first", target: 100n, assigned: 150n}), goal({id:"second", target: 140n})],
    });
    const result = project(input, noScenario(), "2025-01-01", "2025-01-31");
    expect(result.surplus).toBe(30n);
    expect(result.amount).toBe(0n);
    expect(result.free).toBe(100n);
    expect(result.goals.map(g => g.remaining)).toEqual([0n,0n]);
  });

  it("validates real dates, adjusted month ends, and a matching next payday", () => {
    expect(scheduleValid(schedule({ next: "2025-02-28", day1: 31 }))).toBe(true);
    expect(scheduleValid(schedule({ next: "2025-02-27", day1: 31 }))).toBe(false);
    expect(scheduleValid(schedule({ next: "2024-02-29", day1: 31 }))).toBe(true);
    expect(scheduleValid(schedule({ next: "2025-02-29", day1: 31 }))).toBe(false);
    expect(scheduleValid(schedule({ frequency: "twice", day1: 1, day2: 31, next: "2025-02-28" }))).toBe(true);
    expect(scheduleValid(schedule({ frequency: "twice", day1: 27, day2: 27 }))).toBe(false);
    expect(scheduleValid(schedule({ frequency: "twice", day1: 28, day2: 31 }))).toBe(false);
  });

  it("adjusts day 31 in February and keeps real leap-day dates", () => {
    expect(paydays(schedule({ next: "2025-02-28", day1: 31 }), "2025-03-31")).toEqual([
      "2025-02-28",
      "2025-03-31",
    ]);
    expect(paydays(schedule({ next: "2024-02-29", day1: 31 }), "2024-03-31")).toEqual([
      "2024-02-29",
      "2024-03-31",
    ]);
  });

  it("counts calendar cadence rather than fixed annual assumptions", () => {
    const endOf2027 = "2027-12-31";
    expect(paydays(schedule({ frequency: "twice", next: "2027-01-01", day1: 1, day2: 15 }), endOf2027)).toHaveLength(24);
    expect(paydays(schedule({ frequency: "biweekly", next: "2027-01-01" }), endOf2027)).toHaveLength(27);
    expect(paydays(schedule({ frequency: "weekly", next: "2027-01-01" }), endOf2027)).toHaveLength(53);
  });

  it("generates inclusive weekly and biweekly dates at the ISO year boundaries", () => {
    expect(paydays(schedule({ frequency: "weekly", next: "0001-01-01" }), "0001-01-15")).toEqual([
      "0001-01-01",
      "0001-01-08",
      "0001-01-15",
    ]);
    expect(paydays(schedule({ frequency: "biweekly", next: "9999-12-20" }), "9999-12-31")).toEqual([
      "9999-12-20",
    ]);
  });
});

describe("project", () => {
  it("keeps the monthly budget exact before and after reserve", () => {
    const result = project(
      plan({ income: 30_000n, essentials: 18_000n, other: 2_000n, reserve: 0n }),
      noScenario(),
      "2025-01-01",
      "2025-01-01",
    );
    expect(result.beforeReserve).toBe(10_000n);
    expect(result.available).toBe(10_000n);
  });

  it("sets an emergency target from months times essentials and subtracts its assignment", () => {
    const result = project(
      plan({
        income: 30_000n,
        essentials: 18_000n,
        other: 2_000n,
        months: 3,
        goals: [goal({ id: "emergency", kind: "emergency", target: 1n, assigned: 9_000n })],
      }),
      { ...noScenario(), percent: 0 },
      "2025-01-01",
      "2025-01-01",
    );
    expect(result.goals[0]).toMatchObject({ target: 54_000n, funded: 9_000n, remaining: 45_000n, gap: 0n });
  });

  it("uses every payment in the whole month to prorate a partial first month", () => {
    const result = project(
      plan({
        income: 1_000n,
        schedule: schedule({ frequency: "weekly", next: "2025-01-15" }),
        goals: [goal({ target: 10_000n })],
      }),
      noScenario(),
      "2025-01-15",
      "2025-01-15",
    );
    expect(result.calendar[0]).toEqual({ date: "2025-01-15", amount: 200n, free: 0n });
    expect(result.goals[0].perPay).toBe(200n);
  });

  it("rounds paycheck savings down and leaves the remainder free", () => {
    const result = project(
      plan({
        income: 1_001n,
        schedule: schedule({ frequency: "twice", next: "2025-01-01", day1: 1, day2: 15 }),
        goals: [goal({ target: 1_000n })],
      }),
      noScenario(),
      "2025-01-01",
      "2025-01-01",
    );
    expect(result.amount).toBe(500n);
    expect(result.free).toBe(1n);
  });

  it("reports zero and negative available budgets without creating savings", () => {
    const zero = project(
      plan({ income: 2_000n, essentials: 1_500n, other: 250n, reserve: 250n }),
      noScenario(),
      "2025-01-01",
      "2025-01-15",
    );
    expect(zero.available).toBe(0n);
    expect(zero.calendar.every((payday) => payday.amount === 0n && payday.free === 0n)).toBe(true);
    expect(zero.goals[0].eta).toBeNull();

    const deficit = project(
      plan({ income: 1_000n, essentials: 1_500n, other: 250n, reserve: 250n }),
      noScenario(),
      "2025-01-01",
      "2025-01-15",
    );
    expect(deficit.available).toBe(-1_000n);
    expect(deficit.calendar.reduce((sum, payday) => sum + payday.free, 0n)).toBe(-1_000n);
    expect(deficit.calendar.every((payday) => payday.amount === 0n)).toBe(true);
    expect(deficit.goals[0].eta).toBeNull();
  });

  it("marks a covered goal with today's date", () => {
    const result = project(
      plan({ goals: [goal({ target: 1_000n, assigned: 1_000n, due: "2024-12-31" })] }),
      { ...noScenario(), percent: 0 },
      "2025-01-01",
      "2025-01-31",
    );
    expect(result.goals[0].eta).toBe("2025-01-01");
    expect(result.goals[0].remaining).toBe(0n);
    expect(result.goals[0].gap).toBe(0n);
  });

  it("shares starter progress with emergency without double-funding and preserves order", () => {
    const goals = [
      goal({ id: "emergency", kind: "emergency", target: 1n }),
      goal({ id: "custom", target: 500n }),
      goal({ id: "starter", kind: "starter", target: 1_000n }),
    ];
    const result = project(
      plan({
        income: 19_000n,
        essentials: 18_000n,
        months: 3,
        shared: true,
        goals,
      }),
      noScenario(),
      "2025-01-01",
      "2025-01-01",
    );
    expect(result.amount).toBe(1_000n);
    expect(result.goals.map((item) => item.perPay)).toEqual([1_000n, 0n, 0n]);

    const reverse = project(
      plan({
        income: 19_000n,
        essentials: 18_000n,
        months: 3,
        shared: true,
        goals: [goals[2], goals[1], goals[0]],
      }),
      noScenario(),
      "2025-01-01",
      "2025-01-01",
    );
    expect(reverse.goals.map((item) => item.perPay)).toEqual([1_000n, 0n, 0n]);
  });

  it("uses assigned and unassigned balances once when shared goals appear in either order", () => {
    const sharedGoals = [
      goal({ id: "emergency", kind: "emergency", target: 1n, assigned: 500n }),
      goal({ id: "starter", kind: "starter", target: 1_000n }),
      goal({ id: "custom", target: 1_000n, assigned: 100n }),
    ];
    const forward = project(
      plan({ essentials: 18_000n, months: 3, shared: true, unassigned: 1_000n, goals: sharedGoals }),
      { ...noScenario(), percent: 0 },
      "2025-01-01",
      "2025-01-01",
    );
    expect(forward.goals.map((item) => [item.funded, item.remaining])).toEqual([
      [1_500n, 52_500n],
      [1_000n, 0n],
      [100n, 900n],
    ]);

    const reverse = project(
      plan({ essentials: 18_000n, months: 3, shared: true, unassigned: 1_000n, goals: [sharedGoals[1], sharedGoals[0], sharedGoals[2]] }),
      { ...noScenario(), percent: 0 },
      "2025-01-01",
      "2025-01-01",
    );
    expect(reverse.goals.map((item) => item.funded)).toEqual([1_000n, 1_500n, 100n]);
  });

  it("distributes one paycheck across ordered goal balances and reports per-pay shares", () => {
    const result = project(
      plan({
        income: 500n,
        goals: [goal({ id: "first", target: 300n, assigned: 200n }), goal({ id: "second", target: 300n })],
      }),
      noScenario(),
      "2025-01-01",
      "2025-01-01",
    );
    expect(result.amount).toBe(400n);
    expect(result.free).toBe(100n);
    expect(result.goals.map((item) => item.perPay)).toEqual([100n, 300n]);
  });

  it("pauses through the inclusive date, applies a capped boost, and reports a gap beyond through", () => {
    const result = project(
      plan({
        income: 1_000n,
        goals: [goal({ target: 2_500n, due: "2025-02-15" })],
      }),
      { percent: 50, pauseUntil: "2025-01-01", boostFrom: "2025-02-01", boost: 300n },
      "2025-01-01",
      "2025-02-01",
    );
    expect(result.amount).toBe(0n);
    expect(result.free).toBe(1_000n);
    expect(result.calendar.map((payday) => payday.amount)).toEqual([0n, 800n]);
    expect(result.calendar[1].free).toBe(200n);
    expect(result.goals[0].eta).toBe("2025-05-01");
    expect(result.goals[0].gap).toBe(1_700n);
  });

  it("caps a boost at that paycheck's available amount", () => {
    const result = project(
      plan({ income: 1_000n, goals: [goal({ target: 2_000n })] }),
      { percent: 100, pauseUntil: "", boostFrom: "2025-01-01", boost: 5_000n },
      "2025-01-01",
      "2025-01-01",
    );
    expect(result.amount).toBe(1_000n);
    expect(result.free).toBe(0n);
  });

  it("returns zero gap when a goal has no due date", () => {
    const result = project(
      plan({ goals: [goal({ due: "" })] }),
      { ...noScenario(), percent: 0 },
      "2025-01-01",
      "2025-01-01",
    );
    expect(result.goals[0].gap).toBe(0n);
  });
});
