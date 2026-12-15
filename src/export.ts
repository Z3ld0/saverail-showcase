import type { Locale, Payday } from './model'
import { decimal, digits } from './format'
import { eventInstant, EventTimeError } from './eventTime'
import { translator } from './labels'

export { eventInstant, EventTimeError } from './eventTime'

export function asCsv(calendar: Payday[], currency: string, locale: Locale) {
  const t = translator(locale)
  const places = digits(currency)
  const lines = [
    [t('date'), 'ISO 4217', t('amount'), t('free')],
    ...calendar.map(p => [p.date, currency, decimal(p.amount, places), decimal(p.free, places)]),
  ]
  return lines.map(row => row.join(',')).join('\r\n') + '\r\n'
}

type CalendarEvent = Payday & { payday?: string }

const eventText: Record<Locale, { title: string; alarm: string; localTime: (time: string, zone: string) => string }> = {
  'en-CA': {
    title: 'Personal reminder',
    alarm: 'Personal reminder',
    localTime: (time, zone) => `Local time ${time} (${zone})`,
  },
  'es-MX': {
    title: 'Recordatorio personal',
    alarm: 'Recordatorio personal',
    localTime: (time, zone) => `Hora local ${time} (${zone})`,
  },
  'fr-CA': {
    title: 'Rappel personnel',
    alarm: 'Rappel personnel',
    localTime: (time, zone) => `Heure locale ${time} (${zone})`,
  },
}

function escapeText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')
}

function foldLine(line: string) {
  const encoder = new TextEncoder()
  const segments: string[] = []
  let segment = ''
  let octets = 0
  for (const character of line) {
    const size = encoder.encode(character).length
    if (octets + size > 75) {
      segments.push(segment)
      segment = ' ' + character
      octets = 1 + size
    } else {
      segment += character
      octets += size
    }
  }
  segments.push(segment)
  return segments.join('\r\n')
}

function cleanAppUrl(appUrl: string) {
  let url: URL
  try {
    url = new URL(appUrl)
  } catch {
    throw new TypeError('appUrl must be an absolute HTTP or HTTPS URL.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError('appUrl must be an absolute HTTP or HTTPS URL.')
  }
  url.username = ''
  url.password = ''
  url.search = ''
  url.hash = ''
  return url.toString()
}

function validDate(date: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) return false
  const [, yearText, monthText, dayText] = match
  const parsed = new Date(0)
  parsed.setUTCFullYear(Number(yearText), Number(monthText) - 1, Number(dayText))
  parsed.setUTCHours(0, 0, 0, 0)
  return parsed.getUTCFullYear() === Number(yearText) && parsed.getUTCMonth() + 1 === Number(monthText) && parsed.getUTCDate() === Number(dayText)
}

function icsUtc(instant: Date) {
  return instant.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function canonicalTimeZone(timeZone: string) {
  try {
    return new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone
  } catch {
    throw new EventTimeError('zone', 'Use a valid IANA time zone.')
  }
}

export function asIcs(
  calendar: CalendarEvent[],
  locale: Locale,
  options: { time: string; timeZone: string; alarmMinutes?: number; appUrl: string },
  stamp = new Date(),
) {
  if (options.alarmMinutes !== undefined && (!Number.isSafeInteger(options.alarmMinutes) || options.alarmMinutes <= 0)) {
    throw new RangeError('alarmMinutes must be a positive safe integer.')
  }
  const appUrl = cleanAppUrl(options.appUrl)
  const zone = canonicalTimeZone(options.timeZone)
  const text = eventText[locale]
  const now = icsUtc(stamp)
  const seen = new Set<string>()
  const seenInstants = new Set<string>()
  const events: string[] = []
  const eventKind = 'personal-reminder'

  const paydays = calendar.filter(payday => payday.amount > 0n).sort((left, right) =>
    left.date.localeCompare(right.date) || (left.payday ?? left.date).localeCompare(right.payday ?? right.date))
  for (const payday of paydays) {
    const uidDate = payday.payday ?? payday.date
    if (!validDate(uidDate)) throw new EventTimeError('missing', 'A valid original payday date is required.')
    const dedupeKey = eventKind + ':' + uidDate
    if (seen.has(dedupeKey)) continue
    seen.add(dedupeKey)

    const instant = eventInstant(payday.date, options.time, zone)
    const instantKey = instant.toISOString()
    if (seenInstants.has(instantKey)) continue
    seenInstants.add(instantKey)
    const lines = [
      'BEGIN:VEVENT',
      'UID:payday-' + uidDate.replaceAll('-', '') + '@saverail.ycojuc.dev',
      'DTSTAMP:' + now,
      'DTSTART:' + icsUtc(instant),
      'CLASS:PRIVATE',
      'SUMMARY;LANGUAGE=' + locale + ':' + escapeText(text.title),
      'DESCRIPTION;LANGUAGE=' + locale + ':' + escapeText(text.localTime(options.time, zone)),
      'URL:' + appUrl,
      'TRANSP:TRANSPARENT',
    ]
    if (options.alarmMinutes !== undefined) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'DESCRIPTION;LANGUAGE=' + locale + ':' + escapeText(text.alarm),
        'TRIGGER:-PT' + options.alarmMinutes + 'M',
        'END:VALARM',
      )
    }
    lines.push('END:VEVENT')
    events.push(...lines)
  }

  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//SaveRail//Calendar//EN', 'CALSCALE:GREGORIAN',
    ...events, 'END:VCALENDAR', '',
  ].map(foldLine).join('\r\n')
}

export function download(content: string, ext: 'csv' | 'ics') {
  const type = ext === 'csv' ? 'text/csv' : 'text/calendar'
  const url = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }))
  const link = document.createElement('a')
  link.download = 'SaveRail.' + ext
  link.href = url
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}
