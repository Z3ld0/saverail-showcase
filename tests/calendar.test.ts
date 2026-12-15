import { describe, expect, it } from 'vitest'
import { asIcs, EventTimeError, eventInstant } from '../src/export'
import type { Locale } from '../src/model'

const locales: Locale[] = ['en-CA', 'es-MX', 'fr-CA']
const baseOptions = {
  time: '09:15',
  timeZone: 'America/Toronto',
  appUrl: 'https://saverail.ycojuc.dev/app?token=private#section',
}

describe('local event time resolution', () => {
  it('resolves the requested wall time with each date’s time-zone offset', () => {
    expect(eventInstant('2026-01-15', '09:15', 'America/Toronto').toISOString()).toBe('2026-01-15T14:15:00.000Z')
    expect(eventInstant('2026-07-15', '09:15', 'America/Toronto').toISOString()).toBe('2026-07-15T13:15:00.000Z')
    expect(eventInstant('2026-07-15', '09:15', 'America/Mexico_City').toISOString()).toBe('2026-07-15T15:15:00.000Z')
  })

  it('reports invalid clocks, zones, missing times, and repeated times with typed errors', () => {
    const expectCode = (run: () => unknown, code: EventTimeError['code']) => {
      try {
        run()
        throw new Error('Expected EventTimeError')
      } catch (error) {
        expect(error).toBeInstanceOf(EventTimeError)
        expect((error as EventTimeError).code).toBe(code)
      }
    }
    expectCode(() => eventInstant('2026-01-15', '9:15', 'America/Toronto'), 'time')
    expectCode(() => eventInstant('2026-01-15', '09:15', 'Invalid/Zone'), 'zone')
    expectCode(() => eventInstant('2026-03-08', '02:30', 'America/Toronto'), 'missing')
    expectCode(() => eventInstant('2026-11-01', '01:30', 'America/Toronto'), 'ambiguous')
    expectCode(() => eventInstant('2027-02-29', '09:15', 'America/Toronto'), 'missing')
  })
})

describe('private timed calendar export', () => {
  it('uses effective dates, stable original-payday UIDs, deduplication, and no financial details', () => {
    const ics = asIcs([
      { date: '2028-02-29', payday: '2028-02-28', amount: 123456789n, free: 200n },
      { date: '2028-02-29', payday: '2028-02-28', amount: 987654321n, free: 400n },
      { date: '2028-03-15', payday: '2028-03-14', amount: 100n, free: 0n },
      { date: '2028-03-15', payday: '2028-03-15', amount: 400n, free: 0n },
      { date: '2028-03-31', amount: 0n, free: -300n },
    ], 'en-CA', baseOptions, new Date('2026-12-15T12:34:56.000Z'))
    const unfolded = ics.replace(/\r\n[ \t]/g, '')
    expect(unfolded).toContain('DTSTART:20280229T141500Z')
    expect(unfolded).toContain('DTSTART:20280315T131500Z')
    expect(unfolded).toContain('DTSTAMP:20261215T123456Z')
    expect(unfolded.match(/BEGIN:VEVENT/g)).toHaveLength(2)
    expect(unfolded.match(/UID:payday-20280228@saverail\.ycojuc\.dev/g)).toHaveLength(1)
    expect(unfolded).toContain('CLASS:PRIVATE')
    expect(unfolded).toContain('DESCRIPTION;LANGUAGE=en-CA:Local time 09:15 (America/Toronto)')
    expect(unfolded).toContain('URL:https://saverail.ycojuc.dev/app')
    expect(ics).not.toMatch(/token|private|section|123456789|987654321|KWD|CAD|20280331/)
  })

  it('localizes neutral event and alarm text and includes a valid optional DISPLAY alarm', () => {
    const row = [{ date: '2028-02-29', amount: 1n, free: 0n }]
    const title = ['Personal reminder', 'Recordatorio personal', 'Rappel personnel']
    const alarm = ['Personal reminder', 'Recordatorio personal', 'Rappel personnel']
    locales.forEach((locale, index) => {
      const withoutAlarm = asIcs(row, locale, baseOptions, new Date('2026-01-01T00:00:00Z'))
      expect(withoutAlarm).toContain('SUMMARY;LANGUAGE=' + locale + ':' + title[index])
      expect(withoutAlarm).not.toContain('BEGIN:VALARM')

      const withAlarm = asIcs(row, locale, { ...baseOptions, alarmMinutes: 15 }, new Date('2026-01-01T00:00:00Z'))
      expect(withAlarm).toContain('BEGIN:VALARM')
      expect(withAlarm).toContain('ACTION:DISPLAY')
      expect(withAlarm).toContain('DESCRIPTION;LANGUAGE=' + locale + ':' + alarm[index])
      expect(withAlarm).toContain('TRIGGER:-PT15M')
      expect(withAlarm).toContain('END:VALARM')
    })
    expect(() => asIcs(row, 'en-CA', { ...baseOptions, alarmMinutes: 0 })).toThrow(RangeError)
  })

  it('keeps February’s effective leap and short-month dates and folds every line by UTF-8 octets', () => {
    const longUrl = 'https://saverail.ycojuc.dev/' + 'saving-plan/'.repeat(12) + '?secret=value#fragment'
    const ics = asIcs([
      { date: '2027-02-28', amount: 1n, free: 0n },
      { date: '2028-02-29', amount: 1n, free: 0n },
    ], 'fr-CA', { ...baseOptions, appUrl: longUrl }, new Date('2026-01-01T00:00:00Z'))
    const unfolded = ics.replace(/\r\n[ \t]/g, '')
    expect(unfolded).toContain('DTSTART:20270228T141500Z')
    expect(unfolded).toContain('DTSTART:20280229T141500Z')
    expect(unfolded).toContain('URL:https://saverail.ycojuc.dev/' + 'saving-plan/'.repeat(12))
    expect(ics).not.toMatch(/secret|value|fragment/)
    expect(ics.split('\r\n').every(line => Buffer.byteLength(line, 'utf8') <= 75)).toBe(true)
  })
})
