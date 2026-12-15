export class EventTimeError extends Error {
  readonly code: 'time' | 'zone' | 'missing' | 'ambiguous'

  constructor(code: EventTimeError['code'], message: string) {
    super(message)
    this.name = 'EventTimeError'
    this.code = code
  }
}

type LocalDateTime = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
}

function parseDateTime(date: string, time: string): LocalDateTime {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!dateMatch) throw new EventTimeError('missing', 'A valid event date is required.')
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(time)
  if (!timeMatch) throw new EventTimeError('time', 'Use a 24-hour time in HH:mm format.')

  const [, yearText, monthText, dayText] = dateMatch
  const [, hourText, minuteText] = timeMatch
  const parts = {
    year: Number(yearText),
    month: Number(monthText),
    day: Number(dayText),
    hour: Number(hourText),
    minute: Number(minuteText),
  }
  if (parts.year < 1 || parts.year > 9999) throw new EventTimeError('missing', 'A valid event date is required.')
  const check = new Date(0)
  check.setUTCFullYear(parts.year, parts.month - 1, parts.day)
  check.setUTCHours(0, 0, 0, 0)
  if (check.getUTCFullYear() !== parts.year || check.getUTCMonth() + 1 !== parts.month || check.getUTCDate() !== parts.day) {
    throw new EventTimeError('missing', 'A valid event date is required.')
  }
  if (parts.hour > 23 || parts.minute > 59) throw new EventTimeError('time', 'Use a 24-hour time in HH:mm format.')
  return parts
}

function utcEpoch(parts: LocalDateTime) {
  const date = new Date(0)
  date.setUTCFullYear(parts.year, parts.month - 1, parts.day)
  date.setUTCHours(parts.hour, parts.minute, 0, 0)
  return date.getTime()
}

function formatter(timeZone: string) {
  try {
    return new Intl.DateTimeFormat('en-CA-u-ca-iso8601-nu-latn', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
  } catch {
    throw new EventTimeError('zone', 'Use a valid IANA time zone.')
  }
}

function formattedParts(format: Intl.DateTimeFormat, instant: number) {
  const parts = Object.fromEntries(format.formatToParts(new Date(instant)).map(part => [part.type, part.value]))
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    second: Number(parts.second),
  }
}

function offsetAt(format: Intl.DateTimeFormat, instant: number) {
  const local = formattedParts(format, instant)
  const localAsUtc = new Date(0)
  localAsUtc.setUTCFullYear(local.year, local.month - 1, local.day)
  localAsUtc.setUTCHours(local.hour, local.minute, local.second, 0)
  return localAsUtc.getTime() - instant
}

function sameLocalMinute(format: Intl.DateTimeFormat, instant: number, target: LocalDateTime) {
  const parts = formattedParts(format, instant)
  return parts.year === target.year && parts.month === target.month && parts.day === target.day &&
    parts.hour === target.hour && parts.minute === target.minute && parts.second === 0
}

/** Resolve one wall-clock time using the machine's offline IANA time-zone database. */
export function eventInstant(date: string, time: string, timeZone: string): Date {
  const target = parseDateTime(date, time)
  const format = formatter(timeZone)
  const targetEpoch = utcEpoch(target)

  // A local wall time can map only to an instant within one day of its UTC-shaped value.
  // Probe the target and both ends of that range, then follow each discovered offset.
  const offsets = new Set<number>()
  const pending = [targetEpoch - 24 * 60 * 60 * 1000, targetEpoch, targetEpoch + 24 * 60 * 60 * 1000]
  const candidates = new Set<number>()
  while (pending.length) {
    const probe = pending.pop()!
    const offset = offsetAt(format, probe)
    if (offsets.has(offset)) continue
    offsets.add(offset)
    const candidate = targetEpoch - offset
    candidates.add(candidate)
    // This candidate is also a probe. It finds the other side of an offset transition
    // when the target lies inside a daylight-saving gap or repeated hour.
    pending.push(candidate)
  }

  const matches = [...candidates].filter(candidate => sameLocalMinute(format, candidate, target))
  if (matches.length === 0) throw new EventTimeError('missing', 'That local time does not exist in this time zone.')
  if (matches.length > 1) throw new EventTimeError('ambiguous', 'That local time occurs more than once in this time zone.')
  return new Date(matches[0])
}

