import { describe, expect, it } from 'vitest'
import { clearRecords, findRecord, loadRecords, persistRecords, removeRecord, upsert, type Contribution } from '../src/records'

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>()

  get length(): number { return this.values.size }

  clear(): void { this.values.clear() }

  getItem(key: string): string | null { return this.values.get(key) ?? null }

  key(index: number): string | null { return [...this.values.keys()][index] ?? null }

  removeItem(key: string): void { this.values.delete(key) }

  setItem(key: string, value: string): void { this.values.set(key, value) }
}

function contribution(overrides: Partial<Contribution> = {}): Contribution {
  return {
    payday: '2026-05-15',
    currency: 'CAD',
    suggested: 123456789012345678901234567890n,
    status: 'scheduled',
    date: '2026-05-15',
    time: '09:30',
    timeZone: 'America/Toronto',
    ...overrides,
  }
}

describe('local contribution records', () => {
  it('upserts by currency and original payday across status and effective-date changes', () => {
    const first = contribution()
    const postponed = contribution({ status: 'postponed', date: '2026-05-20' })
    const afterFirst = upsert([], first)
    const afterPostponing = upsert(afterFirst, postponed)

    expect(afterPostponing).toEqual([postponed])
    expect(findRecord(afterPostponing, 'CAD', '2026-05-15')).toBe(postponed)
    expect(findRecord(afterPostponing, 'USD', '2026-05-15')).toBeUndefined()
    expect(upsert(afterPostponing, postponed)).toEqual(afterPostponing)
    expect(afterFirst).toEqual([first])
  })

  it('isolates currencies and removes every duplicate of the same composite key', () => {
    const cad = contribution()
    const usd = contribution({ currency: 'USD' })
    const duplicate = contribution({ status: 'done', actual: 100n })
    const records = [cad, usd, duplicate]

    expect(upsert(records, cad)).toEqual([usd, cad])
    expect(removeRecord(records, cad)).toEqual([usd])
    expect(findRecord(records, 'USD', cad.payday)).toBe(usd)
  })

  it('requires valid status data and exact ISO dates', () => {
    const storage = new MemoryStorage()
    expect(persistRecords([contribution({ status: 'done', actual: 1n })], storage)).toBe(true)
    expect(persistRecords([contribution({ status: 'done', actual: 0n })], storage)).toBe(false)
    expect(persistRecords([contribution({ status: 'skipped', actual: 1n })], storage)).toBe(false)
    expect(persistRecords([contribution({ status: 'postponed', date: '2026-05-15' })], storage)).toBe(false)
    expect(persistRecords([contribution({ payday: '2026-02-29' })], storage)).toBe(false)
    expect(persistRecords([contribution({ time: '24:00' })], storage)).toBe(false)
    expect(persistRecords([contribution({ timeZone: 'Mars/Olympus' })], storage)).toBe(false)
  })

  it('keeps persistence opt-in and round-trips exact BigInt values', () => {
    const storage = new MemoryStorage()
    const entry = contribution({ alarmMinutes: 15 })
    expect(loadRecords(storage)).toEqual({ records: [], remember: false, error: false })
    expect(storage.length).toBe(0)

    expect(persistRecords([entry], storage)).toBe(true)
    const loaded = loadRecords(storage)
    expect(loaded).toEqual({ records: [entry], remember: true, error: false })
    expect(loaded.records[0].suggested).toBe(entry.suggested)
    expect(storage.length).toBe(1)
    expect(storage.key(0)).toBe('saverail.records.v1')
    expect(storage.getItem('saverail.records.v1')).not.toContain('plan')
  })

  it('validates untrusted stored records and refuses disabled or malformed data', () => {
    const storage = new MemoryStorage()
    storage.setItem('saverail.records.v1', JSON.stringify({ version: 1, remember: false, records: [
      { payday: '2026-05-15', currency: 'CAD', suggested: '3', status: 'scheduled', date: '2026-05-15', time: '09:30', timeZone: 'UTC' },
    ] }))
    expect(loadRecords(storage)).toEqual({ records: [], remember: false, error: false })

    storage.setItem('saverail.records.v1', JSON.stringify({ version: 1, remember: true, records: [
      { payday: '2026-05-15', currency: 'CAD', suggested: '3e5', status: 'scheduled', date: '2026-05-15', time: '09:30', timeZone: 'UTC' },
    ] }))
    expect(loadRecords(storage)).toEqual({ records: [], remember: false, error: true })

    storage.setItem('saverail.records.v1', JSON.stringify({ version: 2, remember: true, records: [] }))
    expect(loadRecords(storage)).toEqual({ records: [], remember: false, error: true })
  })

  it('clears only its own key and reports storage failures', () => {
    const storage = new MemoryStorage()
    storage.setItem('saverail.records.v1', 'owned')
    storage.setItem('saverail.language', 'es-MX')
    expect(clearRecords(storage)).toBe(true)
    expect(storage.getItem('saverail.records.v1')).toBeNull()
    expect(storage.getItem('saverail.language')).toBe('es-MX')

    const failingStorage = {
      getItem: () => { throw new Error('read blocked') },
      setItem: () => { throw new Error('write blocked') },
      removeItem: () => { throw new Error('remove blocked') },
    } as unknown as Storage
    expect(loadRecords(failingStorage)).toEqual({ records: [], remember: false, error: true })
    expect(persistRecords([contribution()], failingStorage)).toBe(false)
    expect(clearRecords(failingStorage)).toBe(false)
  })
})
