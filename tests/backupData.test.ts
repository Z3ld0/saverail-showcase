import { describe, expect, it } from 'vitest'
import { decodeBackupData, encodeBackupData, type BackupData } from '../src/backupData'
import type { Contribution } from '../src/records'
import type { Goal, Plan, Revision } from '../src/model'

const huge = 9876543210123456789012345678901234567890n
type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject
type JsonObject = { [key: string]: JsonValue }

function goal(id: string, kind: Goal['kind'], overrides: Partial<Goal> = {}): Goal {
  return { id, kind, name: '', target: 0n, assigned: 0n, due: '', ...overrides }
}

function goals(): Goal[] {
  return [
    goal('starter', 'starter', { target: huge, assigned: 12345678901234567890n }),
    goal('emergency', 'emergency', { assigned: 99n }),
    goal('trip', 'custom', { target: 50000n, assigned: 1200n, due: '2025-02-28' }),
  ]
}

function plan(currency = 'CAD'): Plan {
  return {
    currency,
    income: huge,
    essentials: 123456789012345678n,
    other: 0n,
    reserve: 0n,
    unassigned: 0n,
    months: 3,
    shared: true,
    schedule: { next: '2001-01-01', frequency: 'biweekly', day1: 15, day2: 31 },
    goals: goals(),
    scenarios: [
      { percent: 30, pauseUntil: '', boostFrom: '', boost: 0n },
      { percent: 60, pauseUntil: '2000-01-01', boostFrom: '2000-01-02', boost: 98765432109876543210n },
      { percent: 90, pauseUntil: '', boostFrom: '', boost: 0n },
    ],
  }
}

function contribution(currency = 'CAD', payday = '2001-01-01'): Contribution {
  return {
    payday,
    currency,
    suggested: huge,
    status: 'scheduled',
    date: payday,
    time: '09:30',
    timeZone: 'UTC',
  }
}

function budget(value: Plan): Omit<Plan, 'goals' | 'months' | 'shared'> {
  const { currency, income, essentials, other, reserve, unassigned, schedule, scenarios } = value
  return { currency, income, essentials, other, reserve, unassigned, schedule, scenarios }
}

function revision(original = plan('USD'), goalId = 'trip'): Revision {
  return {
    original,
    originalActive: 1,
    originalDemo: true,
    goalId,
    strategy: 'spread',
    active: 2,
    until: '2001-12-31',
  }
}

function fullData(): BackupData {
  const current = plan()
  return {
    currency: 'CAD',
    plan: {
      budget: budget(current),
      active: 1,
      demo: true,
      receipt: { from: 'USD', to: 'CAD', rate: '1.2345', date: '2001-01-01', source: 'Manual' },
    },
    goals: { goals: current.goals, months: current.months, shared: current.shared },
    records: [contribution(), contribution('USD', '2001-02-01'), contribution('JPY', '2001-03-01')],
    revision: revision(),
  }
}

function expectInvalid(action: () => unknown) {
  expect(action).toThrow(Error)
}

function object(value: JsonValue | undefined): JsonObject {
  return value as JsonObject
}

function list(value: JsonValue | undefined): JsonValue[] {
  return value as JsonValue[]
}

describe('offline backup payload codec', () => {
  it('round-trips exact bigint values, receipts, revisions, historical dates, and record currencies', () => {
    const data = fullData()
    const encoded = encodeBackupData(data)

    expect(encoded).toContain(`"income":"${huge}"`)
    expect(decodeBackupData(encoded)).toEqual(data)
    expect(encodeBackupData(decodeBackupData(encoded))).toBe(encoded)
  })

  it('accepts each selected section on its own and preserves goal priority order', () => {
    const current = plan()
    const reversed = [...current.goals].reverse()
    const selections: BackupData[] = [
      { currency: 'CAD', plan: { budget: budget(current), active: 0, demo: false } },
      { currency: 'CAD', goals: { goals: reversed, months: 6, shared: false } },
      { currency: 'CAD', records: [] },
    ]
    for (const selection of selections) {
      expect(decodeBackupData(encodeBackupData(selection))).toEqual(selection)
    }
  })

  it('preserves localized custom goal names and supports zero-, two-, and three-decimal currencies', () => {
    for (const [name, currency] of [
      ['', 'JPY'],
      ['Viaje a Montreal', 'CAD'],
      ['Voyage à Montréal', 'KWD'],
    ]) {
      const current = plan(currency)
      current.goals[2].name = name
      const data: BackupData = {
        currency,
        plan: { budget: budget(current), active: 0, demo: false },
        goals: { goals: current.goals, months: 3, shared: true },
        records: [contribution('USD'), contribution(currency, '2001-03-01')],
      }
      expect(decodeBackupData(encodeBackupData(data))).toEqual(data)
    }
  })

  it('accepts zero-valued plans and a revision snapshot in a different currency', () => {
    const blank = plan('JPY')
    blank.income = 0n
    blank.essentials = 0n
    blank.goals[0].target = 0n
    blank.goals[0].assigned = 0n
    blank.goals[2].target = 0n
    blank.goals[2].assigned = 0n
    const data: BackupData = {
      currency: 'JPY',
      plan: { budget: budget(blank), active: 0, demo: false },
      goals: { goals: blank.goals, months: 3, shared: false },
      revision: revision(plan('USD')),
    }
    expect(decodeBackupData(encodeBackupData(data))).toEqual(data)
  })

  it('allows a replan goal added after the saved original snapshot', () => {
    const current = plan()
    const original = plan('USD')
    original.goals = original.goals.filter(item => item.id !== 'trip')
    const data: BackupData = {
      currency: 'CAD',
      plan: { budget: budget(current), active: 1, demo: false },
      goals: { goals: current.goals, months: 3, shared: true },
      revision: revision(original, 'trip'),
    }

    expect(decodeBackupData(encodeBackupData(data))).toEqual(data)
  })

  it('keeps a boost date when currency conversion rounded its boost amount to zero', () => {
    const current = plan()
    current.scenarios[0] = { percent: 30, pauseUntil: '', boostFrom: '2001-01-02', boost: 0n }
    const data: BackupData = {
      currency: 'CAD',
      plan: { budget: budget(current), active: 0, demo: false },
    }

    expect(decodeBackupData(encodeBackupData(data))).toEqual(data)
  })

  it('rejects invalid, unsupported, or inconsistent values on encode and decode', () => {
    const good = fullData()
    const encoded = JSON.parse(encodeBackupData(good)) as JsonObject

    const badInputs: unknown[] = [
      { ...good, unexpected: true },
      { ...good, currency: 'ZZZ' },
      { ...good, plan: { ...good.plan, budget: { ...good.plan!.budget, extra: 1 } } },
      { ...good, plan: { ...good.plan, budget: { ...good.plan!.budget, currency: 'USD' } } },
      { ...good, goals: { ...good.goals, months: 7 } },
      { ...good, records: [contribution(), contribution()] },
      { ...good, revision: { ...good.revision, goalId: 'missing' } },
      { ...good, plan: { ...good.plan, receipt: { ...good.plan!.receipt, to: 'USD' } } },
      { currency: 'CAD' },
      { currency: 'CAD', revision: revision() },
    ]
    for (const bad of badInputs) expectInvalid(() => encodeBackupData(bad as BackupData))

    const corruptions: ((value: JsonObject) => void)[] = [
      value => { value.currency = 'ZZZ' },
      value => { object(object(value.plan).budget).income = '-1' },
      value => { object(object(value.plan).budget).income = '01' },
      value => {
        const planBudget = object(object(value.plan).budget)
        planBudget.schedule = { ...object(planBudget.schedule), next: '2025-02-29' }
      },
      value => { object(list(object(object(value.plan).budget).scenarios)[0]).percent = 101 },
      value => { object(list(object(value.goals).goals)[0]).id = 'same' },
      value => { object(list(object(value.goals).goals)[1]).id = 'same' },
      value => {
        const records = list(value.records)
        object(records[1]).currency = object(records[0]).currency
        object(records[1]).payday = object(records[0]).payday
      },
      value => { object(list(value.records)[0]).suggested = '-5' },
      value => {
        const record = object(list(value.records)[0])
        record.status = 'postponed'
        record.date = record.payday
      },
      value => { object(value.revision).until = '2001-02-29' },
      value => { object(value.revision).strategy = 'delete' },
      value => { object(value.plan).active = 3 },
    ]
    for (const corrupt of corruptions) {
      const value = JSON.parse(JSON.stringify(encoded)) as JsonObject
      corrupt(value)
      expectInvalid(() => decodeBackupData(JSON.stringify(value)))
    }
    expectInvalid(() => decodeBackupData('{'))
  })

  it('encodes runtime contribution entries with omitted actual values', () => {
    const first = contribution()
    const second = contribution('USD', '2001-02-01')
    first.actual = undefined
    second.actual = undefined
    const data: BackupData = { currency: 'CAD', records: [first, second] }
    const encoded = encodeBackupData(data)

    expect(encoded).not.toContain('"actual"')
    expect(decodeBackupData(encoded).records).toEqual([contribution(), contribution('USD', '2001-02-01')])
  })

  it('rejects unexpected prototype keys without polluting Object.prototype', () => {
    const text = encodeBackupData({ currency: 'CAD', records: [] })
      .replace('{"currency":', '{"__proto__":{"polluted":true},"currency":')

    expectInvalid(() => decodeBackupData(text))
    expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
  })

  it('rejects malformed schedules, goal IDs, receipts, and contribution fields', () => {
    const original = fullData()
    const invalidPlan = plan()
    invalidPlan.schedule = { next: '2025-02-27', frequency: 'monthly', day1: 31, day2: 31 }
    expectInvalid(() => encodeBackupData({ currency: 'CAD', plan: { budget: budget(invalidPlan), active: 0, demo: false } }))

    const malformedId = plan()
    malformedId.goals[2].id = '__proto__'
    expectInvalid(() => encodeBackupData({ currency: 'CAD', goals: { goals: malformedId.goals, months: 3, shared: false } }))

    const malformedReceipt = fullData()
    malformedReceipt.plan!.receipt!.rate = '0.000'
    expectInvalid(() => encodeBackupData(malformedReceipt))

    const malformedRecord = fullData()
    malformedRecord.records![0].timeZone = 'Mars/Olympus'
    expectInvalid(() => encodeBackupData(malformedRecord))

    const emptyCustomName = plan()
    emptyCustomName.goals[2].id = 'another-goal'
    emptyCustomName.goals[2].name = ''
    expectInvalid(() => encodeBackupData({ currency: 'CAD', goals: { goals: emptyCustomName.goals, months: 3, shared: false } }))

    const duplicateGoalId = plan()
    duplicateGoalId.goals.push(goal('trip', 'custom', { name: 'Second trip', target: 1n }))
    expectInvalid(() => encodeBackupData({ currency: 'CAD', goals: { goals: duplicateGoalId.goals, months: 3, shared: false } }))
    expect(original.records).toHaveLength(3)
  })

  it('does not mutate caller-owned backup data', () => {
    const data = fullData()
    const original = structuredClone(data)

    encodeBackupData(data)

    expect(data).toEqual(original)
  })
})
