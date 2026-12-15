import { digits } from './format'

export type Contribution = {
  payday: string
  currency: string
  suggested: bigint
  status: 'scheduled' | 'postponed' | 'done' | 'skipped'
  date: string
  actual?: bigint
  time: string
  timeZone: string
  alarmMinutes?: number
}

const recordsKey = 'saverail.records.v1'
const recordStatuses = new Set<Contribution['status']>(['scheduled', 'postponed', 'done', 'skipped'])

function sameRecordKey(left: Contribution, right: Contribution): boolean {
  return left.currency === right.currency && left.payday === right.payday
}

export function upsert(records: Contribution[], entry: Contribution): Contribution[] {
  return [...records.filter(record => !sameRecordKey(record, entry)), entry]
}

export function removeRecord(records: Contribution[], entry: Contribution): Contribution[] {
  return records.filter(record => !sameRecordKey(record, entry))
}

export function findRecord(records: Contribution[], currency: string, payday: string): Contribution | undefined {
  return records.find(record => record.currency === currency && record.payday === payday)
}

export function validIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!year || month < 1 || month > 12) return false
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  return day >= 1 && day <= daysInMonth[month - 1]
}

function validTimeZone(value: string): boolean {
  if (!value) return false
  try {
    new Intl.DateTimeFormat('en', { timeZone: value })
    return true
  } catch {
    return false
  }
}

function hasOnlyContributionFields(value: Record<string, unknown>): boolean {
  const allowed = new Set(['payday', 'currency', 'suggested', 'status', 'date', 'actual', 'time', 'timeZone', 'alarmMinutes'])
  return Object.keys(value).every(key => allowed.has(key))
}

export function isContribution(value: unknown): value is Contribution {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const candidate = value as Record<string, unknown>
  if (!hasOnlyContributionFields(candidate)) return false
  if (typeof candidate.payday !== 'string' || !validIsoDate(candidate.payday)) return false
  if (typeof candidate.date !== 'string' || !validIsoDate(candidate.date)) return false
  if (typeof candidate.currency !== 'string' || !/^[A-Z]{3}$/.test(candidate.currency)) return false
  try {
    digits(candidate.currency)
  } catch {
    return false
  }
  if (typeof candidate.suggested !== 'bigint' || candidate.suggested < 0n) return false
  if (typeof candidate.status !== 'string' || !recordStatuses.has(candidate.status as Contribution['status'])) return false
  if (typeof candidate.time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(candidate.time)) return false
  if (typeof candidate.timeZone !== 'string' || !validTimeZone(candidate.timeZone)) return false
  if (candidate.alarmMinutes !== undefined &&
    (typeof candidate.alarmMinutes !== 'number' || !Number.isSafeInteger(candidate.alarmMinutes) || candidate.alarmMinutes <= 0)) return false
  if (candidate.actual !== undefined && (typeof candidate.actual !== 'bigint' || candidate.actual < 0n)) return false
  if (candidate.status === 'postponed' && candidate.date <= candidate.payday) return false
  if (candidate.status !== 'done' && candidate.actual !== undefined) return false
  if (candidate.status === 'done' && (typeof candidate.actual !== 'bigint' || candidate.actual <= 0n)) return false
  return true
}

export function uniqueRecords(records: unknown[]): records is Contribution[] {
  const keys = new Set<string>()
  for (const value of records) {
    if (!isContribution(value)) return false
    const key = `${value.currency}\u0000${value.payday}`
    if (keys.has(key)) return false
    keys.add(key)
  }
  return true
}

function storageOrDefault(storage?: Storage): Storage | undefined {
  if (storage) return storage
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

function serializeContribution(record: Contribution): Record<string, string | number> {
  return {
    payday: record.payday,
    currency: record.currency,
    suggested: record.suggested.toString(),
    status: record.status,
    date: record.date,
    ...(record.actual === undefined ? {} : { actual: record.actual.toString() }),
    time: record.time,
    timeZone: record.timeZone,
    ...(record.alarmMinutes === undefined ? {} : { alarmMinutes: record.alarmMinutes }),
  }
}

function decodeContribution(value: unknown): Contribution | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const serialized = value as Record<string, unknown>
  if (typeof serialized.suggested !== 'string' || !/^(0|[1-9]\d*)$/.test(serialized.suggested)) return undefined
  if (serialized.actual !== undefined &&
    (typeof serialized.actual !== 'string' || !/^(0|[1-9]\d*)$/.test(serialized.actual))) return undefined

  const candidate: Record<string, unknown> = { ...serialized, suggested: BigInt(serialized.suggested) }
  if (serialized.actual !== undefined) candidate.actual = BigInt(serialized.actual as string)
  if (!isContribution(candidate)) return undefined

  return {
    payday: candidate.payday,
    currency: candidate.currency,
    suggested: candidate.suggested,
    status: candidate.status,
    date: candidate.date,
    ...(candidate.actual === undefined ? {} : { actual: candidate.actual }),
    time: candidate.time,
    timeZone: candidate.timeZone,
    ...(candidate.alarmMinutes === undefined ? {} : { alarmMinutes: candidate.alarmMinutes }),
  }
}

export function loadRecords(storage?: Storage): { records: Contribution[]; remember: boolean; error: boolean } {
  const target = storageOrDefault(storage)
  if (!target) return { records: [], remember: false, error: true }

  try {
    const raw = target.getItem(recordsKey)
    if (raw === null) return { records: [], remember: false, error: false }
    const data: unknown = JSON.parse(raw)
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      return { records: [], remember: false, error: true }
    }
    const stored = data as Record<string, unknown>
    if (Object.keys(stored).some(key => !['version', 'remember', 'records'].includes(key))) {
      return { records: [], remember: false, error: true }
    }
    if (stored.version !== 1 || typeof stored.remember !== 'boolean' || !Array.isArray(stored.records)) {
      return { records: [], remember: false, error: true }
    }
    const records = stored.records.map(decodeContribution)
    if (records.some(record => record === undefined)) return { records: [], remember: false, error: true }
    const valid = records as Contribution[]
    if (!uniqueRecords(valid)) return { records: [], remember: false, error: true }
    return { records: stored.remember ? valid : [], remember: stored.remember, error: false }
  } catch {
    return { records: [], remember: false, error: true }
  }
}

export function persistRecords(records: Contribution[], storage?: Storage): boolean {
  if (!uniqueRecords(records)) return false
  const target = storageOrDefault(storage)
  if (!target) return false

  try {
    const payload = JSON.stringify({
      version: 1,
      remember: true,
      records: records.map(serializeContribution),
    })
    target.setItem(recordsKey, payload)
    return true
  } catch {
    return false
  }
}

export function clearRecords(storage?: Storage): boolean {
  const target = storageOrDefault(storage)
  if (!target) return false

  try {
    target.removeItem(recordsKey)
    return true
  } catch {
    return false
  }
}
