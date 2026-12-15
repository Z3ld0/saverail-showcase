import type { Receipt } from './currency'
import { digits } from './format'
import { scheduleValid } from './engine'
import type { Plan, Revision, Scenario, Schedule } from './model'
import { isContribution, uniqueRecords, validIsoDate, type Contribution } from './records'

export type BackupData = {
  currency: string
  plan?: {
    budget: Omit<Plan, 'goals' | 'months' | 'shared'>
    active: number
    demo: boolean
    receipt?: Receipt
  }
  goals?: Pick<Plan, 'goals' | 'months' | 'shared'>
  records?: Contribution[]
  revision?: Revision
}

type Mode = 'native' | 'wire'
type ObjectValue = Record<string, unknown>

const scenarioCount = 3
const reservedIds = new Set(['__proto__', 'constructor', 'prototype'])
const goalKinds = new Set(['starter', 'emergency', 'custom'])
const strategies = new Set(['move', 'spread', 'reduce'])
const frequencies = new Set(['monthly', 'twice', 'biweekly', 'weekly'])
const statuses = new Set(['scheduled', 'postponed', 'done', 'skipped'])

function invalid(): never {
  throw new Error('Invalid backup data')
}

function objectValue(value: unknown, allowed: readonly string[], required: readonly string[]): ObjectValue {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return invalid()
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) return invalid()

  const keys = Reflect.ownKeys(value)
  for (const key of keys) {
    if (typeof key !== 'string' || !allowed.includes(key)) return invalid()
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) return invalid()
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) return invalid()
  }
  return value as ObjectValue
}

function arrayValue(value: unknown): unknown[] {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return invalid()
  const keys = Reflect.ownKeys(value)
  if (keys.length !== value.length + 1 || !keys.includes('length')) return invalid()
  const keySet = new Set(keys)
  for (let index = 0; index < value.length; index += 1) {
    const key = String(index)
    if (!keySet.has(key)) return invalid()
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) return invalid()
  }
  return value
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value : invalid()
}

function booleanValue(value: unknown): boolean {
  return typeof value === 'boolean' ? value : invalid()
}

function integerValue(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : invalid()
}

function moneyValue(value: unknown, mode: Mode): bigint {
  if (mode === 'native') {
    if (typeof value !== 'bigint' || value < 0n) return invalid()
    return value
  }
  if (typeof value !== 'string' || !/^(0|[1-9]\d*)$/.test(value)) return invalid()
  return BigInt(value)
}

function validCurrency(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) return invalid()
  try {
    digits(value)
  } catch {
    return invalid()
  }
  return value
}

function optionalDate(value: unknown): string {
  const date = stringValue(value)
  return date === '' || validIsoDate(date) ? date : invalid()
}

function normalizeSchedule(value: unknown): Schedule {
  const source = objectValue(value, ['next', 'frequency', 'day1', 'day2'], ['next', 'frequency', 'day1', 'day2'])
  const frequency = stringValue(source.frequency)
  const schedule: Schedule = {
    next: stringValue(source.next),
    frequency: frequency as Schedule['frequency'],
    day1: integerValue(source.day1),
    day2: integerValue(source.day2),
  }
  if (!frequencies.has(frequency) || schedule.day1 < 1 || schedule.day1 > 31 || schedule.day2 < 1 || schedule.day2 > 31 || !scheduleValid(schedule)) {
    return invalid()
  }
  return schedule
}

function validGoalId(id: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(id) && !reservedIds.has(id)
}

function normalizeGoal(value: unknown, mode: Mode): Plan['goals'][number] {
  const source = objectValue(value, ['id', 'kind', 'name', 'target', 'assigned', 'due'], ['id', 'kind', 'name', 'target', 'assigned', 'due'])
  const id = stringValue(source.id)
  const kind = stringValue(source.kind)
  const name = stringValue(source.name)
  if (!validGoalId(id) || !goalKinds.has(kind)) return invalid()
  if ((id === 'starter' && kind !== 'starter') || (id === 'emergency' && kind !== 'emergency') || (id === 'trip' && kind !== 'custom')) return invalid()
  if ((kind === 'starter' || kind === 'emergency') && id !== kind) return invalid()
  if ((kind === 'starter' || kind === 'emergency') && name !== '') return invalid()
  if (kind === 'custom' && name !== name.trim()) return invalid()
  if (kind === 'custom' && id !== 'trip' && !name.trim()) return invalid()

  const target = moneyValue(source.target, mode)
  if (kind === 'emergency' && target !== 0n) return invalid()
  return {
    id,
    kind: kind as Plan['goals'][number]['kind'],
    name,
    target,
    assigned: moneyValue(source.assigned, mode),
    due: optionalDate(source.due),
  }
}

function normalizeGoals(value: unknown, mode: Mode): Plan['goals'] {
  const source = arrayValue(value)
  const goals = source.map(goal => normalizeGoal(goal, mode))
  const ids = new Set<string>()
  let starterCount = 0
  let emergencyCount = 0
  for (const goal of goals) {
    if (ids.has(goal.id)) return invalid()
    ids.add(goal.id)
    if (goal.kind === 'starter') starterCount += 1
    if (goal.kind === 'emergency') emergencyCount += 1
  }
  if (starterCount !== 1 || emergencyCount !== 1) return invalid()
  return goals
}

function normalizeScenario(value: unknown, mode: Mode): Scenario {
  const source = objectValue(value, ['percent', 'pauseUntil', 'boostFrom', 'boost'], ['percent', 'pauseUntil', 'boostFrom', 'boost'])
  const percent = integerValue(source.percent)
  const pauseUntil = optionalDate(source.pauseUntil)
  const boostFrom = optionalDate(source.boostFrom)
  const boost = moneyValue(source.boost, mode)
  if (percent < 0 || percent > 100 || (!boostFrom && boost > 0n)) return invalid()
  return { percent, pauseUntil, boostFrom, boost }
}

function normalizeScenarios(value: unknown, mode: Mode): Plan['scenarios'] {
  const source = arrayValue(value)
  if (source.length !== scenarioCount) return invalid()
  return source.map(scenario => normalizeScenario(scenario, mode))
}

function normalizePlan(value: unknown, mode: Mode): Plan {
  const source = objectValue(value,
    ['currency', 'income', 'essentials', 'other', 'reserve', 'unassigned', 'months', 'shared', 'schedule', 'goals', 'scenarios'],
    ['currency', 'income', 'essentials', 'other', 'reserve', 'unassigned', 'months', 'shared', 'schedule', 'goals', 'scenarios'])
  const months = integerValue(source.months)
  if (![3, 4, 5, 6].includes(months)) return invalid()
  return {
    currency: validCurrency(source.currency),
    income: moneyValue(source.income, mode),
    essentials: moneyValue(source.essentials, mode),
    other: moneyValue(source.other, mode),
    reserve: moneyValue(source.reserve, mode),
    unassigned: moneyValue(source.unassigned, mode),
    months,
    shared: booleanValue(source.shared),
    schedule: normalizeSchedule(source.schedule),
    goals: normalizeGoals(source.goals, mode),
    scenarios: normalizeScenarios(source.scenarios, mode),
  }
}

function normalizeBudget(value: unknown, mode: Mode): Omit<Plan, 'goals' | 'months' | 'shared'> {
  const source = objectValue(value,
    ['currency', 'income', 'essentials', 'other', 'reserve', 'unassigned', 'schedule', 'scenarios'],
    ['currency', 'income', 'essentials', 'other', 'reserve', 'unassigned', 'schedule', 'scenarios'])
  return {
    currency: validCurrency(source.currency),
    income: moneyValue(source.income, mode),
    essentials: moneyValue(source.essentials, mode),
    other: moneyValue(source.other, mode),
    reserve: moneyValue(source.reserve, mode),
    unassigned: moneyValue(source.unassigned, mode),
    schedule: normalizeSchedule(source.schedule),
    scenarios: normalizeScenarios(source.scenarios, mode),
  }
}

function normalizeReceipt(value: unknown): Receipt {
  const source = objectValue(value, ['from', 'to', 'rate', 'date', 'source'], ['from', 'to', 'rate', 'date', 'source'])
  const from = validCurrency(source.from)
  const to = validCurrency(source.to)
  const rate = stringValue(source.rate)
  const digitsOnly = rate.replace('.', '')
  if (from === to || !/^\d+(?:\.\d+)?$/.test(rate) || !/[1-9]/.test(digitsOnly)) return invalid()
  const sourceText = stringValue(source.source)
  if (!sourceText.trim()) return invalid()
  return { from, to, rate, date: validIsoDate(stringValue(source.date)) ? source.date as string : invalid(), source: sourceText }
}

function normalizeContribution(value: unknown, mode: Mode): Contribution {
  const source = objectValue(value,
    ['payday', 'currency', 'suggested', 'status', 'date', 'actual', 'time', 'timeZone', 'alarmMinutes'],
    ['payday', 'currency', 'suggested', 'status', 'date', 'time', 'timeZone'])
  const status = stringValue(source.status)
  if (!statuses.has(status)) return invalid()
  const record: Contribution = {
    payday: stringValue(source.payday),
    currency: validCurrency(source.currency),
    suggested: moneyValue(source.suggested, mode),
    status: status as Contribution['status'],
    date: stringValue(source.date),
    time: stringValue(source.time),
    timeZone: stringValue(source.timeZone),
  }
  if (Object.hasOwn(source, 'actual') && !(mode === 'native' && source.actual === undefined)) {
    record.actual = moneyValue(source.actual, mode)
  }
  if (Object.hasOwn(source, 'alarmMinutes')) {
    const alarmMinutes = integerValue(source.alarmMinutes)
    if (alarmMinutes <= 0) return invalid()
    record.alarmMinutes = alarmMinutes
  }
  if (!isContribution(record)) return invalid()
  return record
}

function normalizeRecordList(value: unknown, mode: Mode): Contribution[] {
  const records = arrayValue(value).map(record => normalizeContribution(record, mode))
  if (!uniqueRecords(records)) return invalid()
  return records
}

function normalizePlanSelection(value: unknown, currency: string, mode: Mode): NonNullable<BackupData['plan']> {
  const source = objectValue(value, ['budget', 'active', 'demo', 'receipt'], ['budget', 'active', 'demo'])
  const budget = normalizeBudget(source.budget, mode)
  if (budget.currency !== currency) return invalid()
  const active = integerValue(source.active)
  if (active < 0 || active >= budget.scenarios.length) return invalid()
  const plan: NonNullable<BackupData['plan']> = {
    budget,
    active,
    demo: booleanValue(source.demo),
  }
  if (Object.hasOwn(source, 'receipt')) {
    const receipt = normalizeReceipt(source.receipt)
    if (receipt.to !== budget.currency) return invalid()
    plan.receipt = receipt
  }
  return plan
}

function normalizeGoalsSelection(value: unknown, mode: Mode): BackupData['goals'] {
  const source = objectValue(value, ['goals', 'months', 'shared'], ['goals', 'months', 'shared'])
  const months = integerValue(source.months)
  if (![3, 4, 5, 6].includes(months)) return invalid()
  return {
    goals: normalizeGoals(source.goals, mode),
    months,
    shared: booleanValue(source.shared),
  }
}

function normalizeRevision(value: unknown, mode: Mode): Revision {
  const source = objectValue(value,
    ['original', 'originalActive', 'originalDemo', 'goalId', 'strategy', 'active', 'until'],
    ['original', 'originalActive', 'originalDemo', 'goalId', 'strategy', 'active', 'until'])
  const original = normalizePlan(source.original, mode)
  const originalActive = integerValue(source.originalActive)
  const active = integerValue(source.active)
  const goalId = stringValue(source.goalId)
  const strategy = stringValue(source.strategy)
  const until = stringValue(source.until)
  if (originalActive < 0 || originalActive >= original.scenarios.length || active < 0 || active >= scenarioCount ||
      !validGoalId(goalId) || !strategies.has(strategy) || !validIsoDate(until)) return invalid()
  return {
    original,
    originalActive,
    originalDemo: booleanValue(source.originalDemo),
    goalId,
    strategy: strategy as Revision['strategy'],
    active,
    until,
  }
}

function normalizeBackupData(value: unknown, mode: Mode): BackupData {
  const source = objectValue(value, ['currency', 'plan', 'goals', 'records', 'revision'], ['currency'])
  const currency = validCurrency(source.currency)
  const result: BackupData = { currency }
  const hasPlan = Object.hasOwn(source, 'plan')
  const hasGoals = Object.hasOwn(source, 'goals')
  const hasRecords = Object.hasOwn(source, 'records')
  const hasRevision = Object.hasOwn(source, 'revision')

  if (hasPlan) result.plan = normalizePlanSelection(source.plan, currency, mode)
  if (hasGoals) result.goals = normalizeGoalsSelection(source.goals, mode)
  if (hasRecords) result.records = normalizeRecordList(source.records, mode)
  if (hasRevision) result.revision = normalizeRevision(source.revision, mode)

  if (!hasPlan && !hasGoals && !hasRecords) return invalid()
  if (hasRevision) {
    if (!result.plan || !result.goals) return invalid()
    const selectedGoalIds = new Set(result.goals.goals.map(goal => goal.id))
    if (!selectedGoalIds.has(result.revision!.goalId)) return invalid()
  }
  return result
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error('Invalid backup data')
}

export function encodeBackupData(data: BackupData): string {
  try {
    const normalized = normalizeBackupData(data, 'native')
    const text = JSON.stringify(normalized, (_key, value: unknown) => typeof value === 'bigint' ? value.toString() : value)
    if (typeof text !== 'string') return invalid()
    return text
  } catch (error) {
    throw asError(error)
  }
}

export function decodeBackupData(text: string): BackupData {
  try {
    if (typeof text !== 'string') return invalid()
    return normalizeBackupData(JSON.parse(text) as unknown, 'wire')
  } catch (error) {
    throw asError(error)
  }
}
