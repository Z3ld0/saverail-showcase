import type {
  Frequency,
  Goal,
  GoalResult,
  Payday,
  Plan,
  Result,
  Scenario,
  Schedule,
} from "./model";

type CivilDate = { year: number; month: number; day: number; ordinal: number };
type MonthPayInfo = { count: number; index: number };
type GoalState = { goal: Goal; target: bigint; group: number };
type FundingGroup = { target: bigint; balance: bigint; members: number[] };

const MAX_ORDINAL = daysBeforeYear(10_000) - 1;
const MONTH_LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function daysBeforeYear(year: number): number {
  const prior = year - 1;
  return prior * 365 + Math.floor(prior / 4) - Math.floor(prior / 100) + Math.floor(prior / 400);
}

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return MONTH_LENGTHS[month - 1] ?? 0;
}

function parseCivilDate(value: string): CivilDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null;
  }

  const priorMonthDays = MONTH_LENGTHS.slice(0, month - 1).reduce((sum, length) => sum + length, 0);
  const leapAdjustment = month > 2 && isLeapYear(year) ? 1 : 0;
  return { year, month, day, ordinal: daysBeforeYear(year) + priorMonthDays + leapAdjustment + day - 1 };
}

function requireCivilDate(value: string, name: string): CivilDate {
  const result = parseCivilDate(value);
  if (!result) throw new RangeError(`${name} must be a real ISO date from 0001-01-01 through 9999-12-31`);
  return result;
}

function civilFromOrdinal(ordinal: number): CivilDate | null {
  if (!Number.isInteger(ordinal) || ordinal < 0 || ordinal > MAX_ORDINAL) return null;

  let low = 1;
  let high = 10_000;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (daysBeforeYear(middle) <= ordinal) low = middle;
    else high = middle;
  }

  const year = low;
  let dayOfYear = ordinal - daysBeforeYear(year);
  let month = 1;
  while (dayOfYear >= daysInMonth(year, month)) {
    dayOfYear -= daysInMonth(year, month);
    month += 1;
  }
  return { year, month, day: dayOfYear + 1, ordinal };
}

function isoFromOrdinal(ordinal: number): string | null {
  const date = civilFromOrdinal(ordinal);
  if (!date) return null;
  return `${String(date.year).padStart(4, "0")}-${String(date.month).padStart(2, "0")}-${String(date.day).padStart(2, "0")}`;
}

function adjustedDay(year: number, month: number, requestedDay: number): number {
  return Math.min(requestedDay, daysInMonth(year, month));
}

function scheduleDatesInMonth(schedule: Schedule, year: number, month: number): number[] {
  const dates: number[] = [];
  if (schedule.frequency === "monthly") {
    dates.push(daysBeforeYear(year) + MONTH_LENGTHS.slice(0, month - 1).reduce((sum, value) => sum + value, 0)
      + (month > 2 && isLeapYear(year) ? 1 : 0) + adjustedDay(year, month, schedule.day1) - 1);
  } else if (schedule.frequency === "twice") {
    const monthStart = daysBeforeYear(year) + MONTH_LENGTHS.slice(0, month - 1).reduce((sum, value) => sum + value, 0)
      + (month > 2 && isLeapYear(year) ? 1 : 0);
    dates.push(monthStart + adjustedDay(year, month, schedule.day1) - 1);
    dates.push(monthStart + adjustedDay(year, month, schedule.day2) - 1);
  }
  return dates;
}

function isFrequency(value: unknown): value is Frequency {
  return value === "monthly" || value === "twice" || value === "biweekly" || value === "weekly";
}

/** Checks both the recurrence shape and that next lands on its stated schedule. */
export function scheduleValid(schedule: Schedule): boolean {
  if (!schedule || !isFrequency(schedule.frequency) || !parseCivilDate(schedule.next)) return false;
  if (!Number.isInteger(schedule.day1) || !Number.isInteger(schedule.day2)) return false;

  if (schedule.frequency === "weekly" || schedule.frequency === "biweekly") return true;

  const next = parseCivilDate(schedule.next)!;
  if (schedule.frequency === "monthly") {
    return schedule.day1 >= 1 && schedule.day1 <= 31
      && next.day === adjustedDay(next.year, next.month, schedule.day1);
  }

  return schedule.day1 >= 1 && schedule.day1 <= 27
    && schedule.day2 > schedule.day1 && schedule.day2 <= 31
    && (next.day === adjustedDay(next.year, next.month, schedule.day1)
      || next.day === adjustedDay(next.year, next.month, schedule.day2));
}

function ceilDiv(value: number, divisor: number): number {
  return Math.ceil(value / divisor);
}

/** Yields schedule dates without constructing dates outside the ISO year range. */
function* scheduleOrdinals(schedule: Schedule, from: number, through: number): Generator<number> {
  const next = parseCivilDate(schedule.next)!;
  const start = Math.max(from, next.ordinal);
  if (through < start) return;

  if (schedule.frequency === "weekly" || schedule.frequency === "biweekly") {
    const interval = schedule.frequency === "weekly" ? 7 : 14;
    const firstIndex = Math.max(0, ceilDiv(start - next.ordinal, interval));
    for (let ordinal = next.ordinal + firstIndex * interval; ordinal <= through && ordinal <= MAX_ORDINAL; ordinal += interval) {
      yield ordinal;
    }
    return;
  }

  let year = civilFromOrdinal(start)!.year;
  let month = civilFromOrdinal(start)!.month;
  const last = civilFromOrdinal(through)!;
  while (year < last.year || (year === last.year && month <= last.month)) {
    for (const ordinal of scheduleDatesInMonth(schedule, year, month)) {
      if (ordinal >= start && ordinal <= through) yield ordinal;
    }
    if (month === 12) {
      year += 1;
      month = 1;
    } else {
      month += 1;
    }
  }
}

/** Test an original payroll date without expanding the whole schedule. */
export function isPayday(schedule: Schedule, date: string) {
  const parsed = parseCivilDate(date);
  return !!parsed && !scheduleOrdinals(schedule, parsed.ordinal, parsed.ordinal).next().done;
}

/** Returns payroll dates from next through the inclusive civil date. */
export function paydays(schedule: Schedule, through: string): string[] {
  if (!scheduleValid(schedule)) throw new RangeError("Invalid payroll schedule");
  const end = requireCivilDate(through, "through");
  const start = parseCivilDate(schedule.next)!.ordinal;
  const result: string[] = [];
  for (const ordinal of scheduleOrdinals(schedule, start, end.ordinal)) {
    const date = isoFromOrdinal(ordinal);
    if (date) result.push(date);
  }
  return result;
}

/** Counts the full month's real payrolls, including dates before next in its first month. */
function monthPayInfo(schedule: Schedule, ordinal: number): MonthPayInfo {
  const date = civilFromOrdinal(ordinal)!;
  if (schedule.frequency === "monthly" || schedule.frequency === "twice") {
    const dates = scheduleDatesInMonth(schedule, date.year, date.month);
    const index = dates.indexOf(ordinal);
    return { count: dates.length, index: Math.max(0, index) };
  }

  const interval = schedule.frequency === "weekly" ? 7 : 14;
  const monthStart = daysBeforeYear(date.year)
    + MONTH_LENGTHS.slice(0, date.month - 1).reduce((sum, value) => sum + value, 0)
    + (date.month > 2 && isLeapYear(date.year) ? 1 : 0);
  const monthEnd = monthStart + daysInMonth(date.year, date.month) - 1;
  const anchor = parseCivilDate(schedule.next)!.ordinal;
  const firstIndex = ceilDiv(monthStart - anchor, interval);
  const lastIndex = Math.floor((monthEnd - anchor) / interval);
  const count = Math.max(1, lastIndex - firstIndex + 1);
  const index = Math.floor((ordinal - anchor) / interval) - firstIndex;
  return { count, index };
}

/** Splits signed monthly availability across actual checks without losing a deficit or a cent. */
function availableForPay(schedule: Schedule, ordinal: number, monthlyAvailable: bigint): bigint {
  const { count, index } = monthPayInfo(schedule, ordinal);
  const divisor = BigInt(count);
  const quotient = monthlyAvailable / divisor;
  const remainder = monthlyAvailable % divisor;
  if (remainder > 0n && index < Number(remainder)) return quotient + 1n;
  if (remainder < 0n && index < Number(-remainder)) return quotient - 1n;
  return quotient;
}

function baseSavingsForPay(available: bigint, percent: number, payCount: number): bigint {
  if (available <= 0n) return 0n;
  const monthlySavings = (available * BigInt(percent)) / 100n;
  return monthlySavings / BigInt(payCount);
}

function plannedSavingsForPay(
  schedule: Schedule,
  ordinal: number,
  monthlyAvailable: bigint,
  paycheckBudget: bigint,
  scenario: Scenario,
  pauseUntil: number | null,
  boostFrom: number | null,
): bigint {
  if (paycheckBudget <= 0n || monthlyAvailable <= 0n || (pauseUntil !== null && ordinal <= pauseUntil)) return 0n;
  const { count } = monthPayInfo(schedule, ordinal);
  const base = baseSavingsForPay(monthlyAvailable, scenario.percent, count);
  const boost = boostFrom !== null && ordinal >= boostFrom ? scenario.boost : 0n;
  const requested = base + boost;
  return requested < paycheckBudget ? requested : paycheckBudget;
}

function effectiveTarget(plan: Plan, goal: Goal): bigint {
  if (goal.kind === "emergency") {
    if (!Number.isSafeInteger(plan.months)) throw new RangeError("plan.months must be a safe integer");
    return BigInt(plan.months) * plan.essentials;
  }
  return goal.target;
}

function buildGoalStates(plan: Plan): { goals: GoalState[]; groups: FundingGroup[]; unassigned: bigint } {
  if (plan.unassigned < 0n) throw new RangeError("plan.unassigned cannot be negative");
  const targets = plan.goals.map((goal) => {
    const target = effectiveTarget(plan, goal);
    if (target < 0n || goal.assigned < 0n) throw new RangeError("Goal targets and assignments cannot be negative");
    return target;
  });

  const hasSharedStarterAndEmergency = plan.shared
    && plan.goals.some((goal) => goal.kind === "starter")
    && plan.goals.some((goal) => goal.kind === "emergency");
  const groupByKey = new Map<string, number>();
  const goals: GoalState[] = [];
  const groups: FundingGroup[] = [];

  plan.goals.forEach((goal, index) => {
    const isSharedMember = hasSharedStarterAndEmergency && (goal.kind === "starter" || goal.kind === "emergency");
    const key = isSharedMember ? "shared-emergency" : `goal-${index}`;
    let group = groupByKey.get(key);
    if (group === undefined) {
      group = groups.length;
      groupByKey.set(key, group);
      groups.push({ target: 0n, balance: 0n, members: [] });
    }
    goals.push({ goal, target: targets[index], group });
    groups[group].members.push(index);
    if (targets[index] > groups[group].target) groups[group].target = targets[index];
  });

  let unassigned = plan.unassigned;
  for (const group of groups) {
    const assigned = group.members.reduce((sum, index) => sum + goals[index].goal.assigned, 0n);
    group.balance = assigned < group.target ? assigned : group.target;
    unassigned += assigned - group.balance;
  }

  // Existing goal assignments are accounted for before unassigned cash is placed once in user order.
  for (const state of goals) {
    const funding = groups[state.group];
    const room = state.target - funding.balance;
    if (room <= 0n || unassigned <= 0n) continue;
    const added = unassigned < room ? unassigned : room;
    funding.balance += added;
    unassigned -= added;
  }

  return { goals, groups, unassigned };
}

function copyGroups(groups: FundingGroup[]): FundingGroup[] {
  return groups.map((group) => ({ ...group, members: group.members }));
}

function allocateToGoals(
  goals: GoalState[],
  groups: FundingGroup[],
  amount: bigint,
): { allocated: bigint; perGoal: bigint[] } {
  let remaining = amount;
  const perGoal = goals.map(() => 0n);

  for (let index = 0; index < goals.length && remaining > 0n; index += 1) {
    const groupIndex = goals[index].group;
    const group = groups[groupIndex];
    const room = goals[index].target - group.balance;
    if (room <= 0n) continue;
    const added = remaining < room ? remaining : room;
    group.balance += added;
    perGoal[index] += added;
    remaining -= added;
  }

  return { allocated: amount - remaining, perGoal };
}

function readScenario(scenario: Scenario): { pauseUntil: number | null; boostFrom: number | null } {
  if (!Number.isInteger(scenario.percent) || scenario.percent < 0 || scenario.percent > 100) {
    throw new RangeError("scenario.percent must be an integer from 0 through 100");
  }
  if (scenario.boost < 0n) throw new RangeError("scenario.boost cannot be negative");
  return {
    pauseUntil: scenario.pauseUntil ? requireCivilDate(scenario.pauseUntil, "scenario.pauseUntil").ordinal : null,
    boostFrom: scenario.boostFrom ? requireCivilDate(scenario.boostFrom, "scenario.boostFrom").ordinal : null,
  };
}

function hasSchedulePayday(schedule: Schedule, from: number): number | null {
  const first = scheduleOrdinals(schedule, Math.max(from, parseCivilDate(schedule.next)!.ordinal), MAX_ORDINAL).next();
  return first.done ? null : first.value;
}

function canEverContribute(
  schedule: Schedule,
  monthlyAvailable: bigint,
  scenario: Scenario,
  today: number,
  pauseUntil: number | null,
  boostFrom: number | null,
): boolean {
  if (monthlyAvailable <= 0n) return false;
  const earliest = Math.max(today, parseCivilDate(schedule.next)!.ordinal);
  const afterPause = pauseUntil === null ? earliest : Math.max(earliest, pauseUntil + 1);
  const minimumChecks = schedule.frequency === "monthly" ? 1 : schedule.frequency === "weekly" ? 4 : 2;
  const monthlySavings = (monthlyAvailable * BigInt(scenario.percent)) / 100n;
  if (monthlySavings >= BigInt(minimumChecks) && hasSchedulePayday(schedule, afterPause) !== null) return true;

  if (scenario.boost > 0n && boostFrom !== null) {
    const boostStart = Math.max(afterPause, boostFrom);
    for (const ordinal of scheduleOrdinals(schedule, boostStart, MAX_ORDINAL)) {
      if (availableForPay(schedule, ordinal, monthlyAvailable) > 0n) return true;
    }
  }
  return false;
}

function remainingMonthCount(from: number): bigint {
  const date = civilFromOrdinal(from)!;
  return BigInt((9999 - date.year) * 12 + (12 - date.month) + 1);
}

export type ProjectChanges = {
  closed: ReadonlySet<string>;
  extra?: ReadonlyMap<string, bigint>;
};

/** Projects the monthly budget, ordered goal funding, paycheck calendar, ETA, and due-date gap. */
export function project(plan: Plan, scenario: Scenario, today: string, through: string, changes?: ProjectChanges): Result {
  if (!scheduleValid(plan.schedule)) throw new RangeError("Invalid payroll schedule");
  const todayDate = requireCivilDate(today, "today");
  const throughDate = requireCivilDate(through, "through");
  const { pauseUntil, boostFrom } = readScenario(scenario);

  const beforeReserve = plan.income - plan.essentials - plan.other;
  const available = beforeReserve - plan.reserve;
  const initial = buildGoalStates(plan);
  const firstCalendarOrdinal = Math.max(todayDate.ordinal, parseCivilDate(plan.schedule.next)!.ordinal);
  const calendar: Payday[] = [];
  const calendarGroups = copyGroups(initial.groups);
  let firstAmount = 0n;
  let firstFree = 0n;
  let firstPerGoal: bigint[] | undefined;
  function payment(ordinal: number, date: string, budget: bigint) {
    const base = plannedSavingsForPay(plan.schedule, ordinal, available, budget, scenario, pauseUntil, boostFrom);
    const extra = changes?.extra?.get(date) ?? 0n;
    if (extra <= 0n || budget <= 0n || (pauseUntil !== null && ordinal <= pauseUntil)) return base;
    return minBigInt(budget, base + extra);
  }

  for (const ordinal of scheduleOrdinals(plan.schedule, firstCalendarOrdinal, throughDate.ordinal)) {
    const date = isoFromOrdinal(ordinal);
    if (!date || changes?.closed.has(date)) continue;
    const paycheckBudget = availableForPay(plan.schedule, ordinal, available);
    const planned = payment(ordinal, date, paycheckBudget);
    const allocation = allocateToGoals(initial.goals, calendarGroups, planned);
    const free = paycheckBudget - allocation.allocated;
    calendar.push({ date, amount: allocation.allocated, free });
    if (!firstPerGoal) {
      firstPerGoal = allocation.perGoal;
      firstAmount = allocation.allocated;
      firstFree = free;
    }
  }

  const dueDates = initial.goals.map((state) =>
    state.goal.due ? requireCivilDate(state.goal.due, `goal ${state.goal.id} due`).ordinal : null,
  );
  const dueBalance = initial.goals.map((state) => initial.groups[state.group].balance);
  const dueRecorded = dueDates.map((due) => due === null || due < firstCalendarOrdinal);
  // Even with a boost, contributions cannot exceed the full available budget in any month.
  const futureBudgetBound = available > 0n ? available * remainingMonthCount(firstCalendarOrdinal) : 0n;
  const canReachByYearEnd = initial.goals.map((state) =>
    initial.groups[state.group].balance + futureBudgetBound >= state.target,
  );
  const etaOrdinals: Array<number | null> = initial.goals.map((state) =>
    initial.groups[state.group].balance >= state.target ? todayDate.ordinal : null,
  );
  const futureGroups = copyGroups(initial.groups);
  let allEtasFound = etaOrdinals.every((eta, index) => eta !== null || !canReachByYearEnd[index]);
  let allDuesRecorded = dueRecorded.every(Boolean);
  const canContribute = canEverContribute(plan.schedule, available, scenario, todayDate.ordinal, pauseUntil, boostFrom);
  if (!canContribute && !changes?.extra?.size) {
    allEtasFound = true;
    allDuesRecorded = true;
  }

  // The ISO date range bounds the forecast. It continues past through when due dates or goal ETAs require it.
  for (const ordinal of scheduleOrdinals(plan.schedule, Math.max(firstCalendarOrdinal, todayDate.ordinal), MAX_ORDINAL)) {
    if (allEtasFound && allDuesRecorded) break;

    for (let index = 0; index < dueDates.length; index += 1) {
      const due = dueDates[index];
      if (!dueRecorded[index] && due !== null && due < ordinal) {
        dueBalance[index] = futureGroups[initial.goals[index].group].balance;
        dueRecorded[index] = true;
      }
    }

    const date = isoFromOrdinal(ordinal);
    if (!date || changes?.closed.has(date)) continue;
    const paycheckBudget = availableForPay(plan.schedule, ordinal, available);
    allocateToGoals(initial.goals, futureGroups, payment(ordinal, date, paycheckBudget));
    for (let index = 0; index < initial.goals.length; index += 1) {
      const state = initial.goals[index];
      const groupBalance = futureGroups[state.group].balance;
      if (etaOrdinals[index] === null && canReachByYearEnd[index] && groupBalance >= state.target && date) {
        etaOrdinals[index] = ordinal;
      }
      if (!dueRecorded[index] && dueDates[index] === ordinal) {
        dueBalance[index] = groupBalance;
        dueRecorded[index] = true;
      }
    }

    allEtasFound = etaOrdinals.every((eta, index) => eta !== null || !canReachByYearEnd[index]);
    allDuesRecorded = dueRecorded.every(Boolean);
    if (ordinal === MAX_ORDINAL) break;
  }

  for (let index = 0; index < dueDates.length; index += 1) {
    if (!dueRecorded[index]) dueBalance[index] = futureGroups[initial.goals[index].group].balance;
  }

  const goalResults: GoalResult[] = initial.goals.map((state, index) => {
    const fundedNow = minBigInt(state.target, initial.groups[state.group].balance);
    const remaining = state.target - fundedNow;
    const dueFunded = minBigInt(state.target, dueBalance[index]);
    const dueGap = dueDates[index] === null ? 0n : state.target - dueFunded;
    const eta = etaOrdinals[index] === null ? null : isoFromOrdinal(etaOrdinals[index]!);
    return {
      id: state.goal.id,
      target: state.target,
      funded: fundedNow,
      remaining,
      perPay: firstPerGoal?.[index] ?? 0n,
      eta,
      gap: dueGap,
    };
  });

  return {
    surplus: initial.unassigned,
    beforeReserve,
    available,
    amount: firstAmount,
    free: firstFree,
    goals: goalResults,
    calendar,
  };
}

function minBigInt(left: bigint, right: bigint): bigint {
  return left < right ? left : right;
}
