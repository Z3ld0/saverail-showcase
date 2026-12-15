import { useState } from 'react'
import { DownloadSimple } from '@phosphor-icons/react'
import { Day, Form, type Context, type Fields } from './dialog'
import { asCsv, asIcs, download, eventInstant, EventTimeError } from './export'
import { projectPlan } from './replan'
import { scenarios, type Translate } from './labels'
import { afterYear } from './plans'
import { findRecord, type Contribution } from './records'
import type { Locale, Payday, Revision } from './model'

type Timing = Pick<Contribution, 'time' | 'timeZone' | 'alarmMinutes'>
type EventDay = Payday & {payday?: string}

export function civilDay(date: string, locale: Locale) {
  return new Intl.DateTimeFormat(locale, {dateStyle:'medium', timeZone:'UTC'}).format(new Date(date))
}

export function localTiming(): Timing {
  const now = new Date()
  if (now.getHours() < 23) now.setHours(now.getHours() + 1, 0)
  else now.setMinutes(59)
  return {time: now.toTimeString().slice(0,5), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'}
}

function availableZones(zone: string) {
  const zones = Intl.supportedValuesOf?.('timeZone') ?? []
  return Array.from(new Set([zone, 'UTC', ...zones]))
}

export function EventFields({t, initial}: {t: Translate; initial: Timing}) {
  const [notify, setNotify] = useState(initial.alarmMinutes !== undefined)
  const [zones] = useState(() => availableZones(initial.timeZone))
  return <div className="reminder-fields">
    <div className="reminder-time">
      <label>{t('time')}<input type="time" name="time" defaultValue={initial.time}/></label>
      <label>{t('zone')}<select name="timeZone" defaultValue={initial.timeZone}>
        {zones.map(zone => <option key={zone} value={zone}>{zone.replaceAll('_', ' ')}</option>)}
      </select></label>
    </div>
    <div className="reminder-alarm">
      <label className="check"><input name="alarm" type="checkbox" checked={notify}
        onChange={e => setNotify(e.target.checked)}/>{t('alarm')}</label>
      {notify && <label>{t('minutes')}<input type="number" inputMode="numeric" name="minutes"
        min="1" step="1" defaultValue={initial.alarmMinutes}/></label>}
    </div>
  </div>
}

export function readTiming(f: Fields): Timing {
  const time = f.raw('time')
  const timeZone = f.raw('timeZone')
  const minutes = f.raw('minutes')
  if (!f.raw('alarm')) return {time, timeZone}
  if (!/^\d+$/.test(minutes) || !Number.isSafeInteger(Number(minutes)) || Number(minutes) < 1)
    f.fail('minutes', f.context.t('invalidMinutes'))
  return {time, timeZone, alarmMinutes: Number(minutes)}
}

export function eventFile(f: Fields, days: EventDay[], timing: Timing, exporting: boolean) {
  try {
    if (exporting) {
      const appUrl = new URL(import.meta.env.BASE_URL, location.origin).href
      return asIcs(days, f.context.locale, {...timing, appUrl})
    }
    eventInstant(days[0].date, timing.time, timing.timeZone)
  } catch (error) {
    if (!(error instanceof EventTimeError)) throw error
    const key = error.code
    const message = key === 'time' ? 'invalidTime' : key === 'zone' ? 'invalidZone' : key
    f.fail(key === 'zone' ? 'timeZone' : 'time', f.context.t(message))
  }
}

export function ImportHint({t}: {t: Translate}) {
  return <p className="import-hint">{t('icsHint')} {t('copies')}</p>
}

// A record can reschedule a reminder, but never changes the projected CSV amounts.
function pending(days: Payday[], records: Contribution[], currency: string) {
  return days.flatMap(p => {
    const record = findRecord(records, currency, p.date)
    if (!p.amount || record?.status === 'done' || record?.status === 'skipped') return []
    return [{...p, payday:p.date, date:record?.date ?? p.date}]
  })
}

export function ExportForm({ctx, active, calendar, records, selected, revision}: {
  ctx: Context; active: number; calendar: Payday[]; records: Contribution[]; selected?: string; revision?: Revision
}) {
  const {plan, locale, today, t} = ctx
  const start = calendar[0]?.date ?? plan.schedule.next
  const options = pending(calendar, records, plan.currency)
  const [multiple, setMultiple] = useState(false)
  const [day, setDay] = useState(options.find(p => p.payday === selected) ?? options[0])
  const [defaults] = useState(localTiming)
  const saved = day && findRecord(records, plan.currency, day.payday)
  return <Form context={ctx} submit={(f, type) => {
    let days = day ? [day] : []
    if (multiple || type === 'csv') {
      const end = f.date('end', false)
      if (end < start) f.fail('end', t('invalidDate'))
      const result = projectPlan(plan, active, today, end, records, revision)
      if (type === 'csv') return download(asCsv(result.calendar, plan.currency, locale), 'csv')
      days = pending(result.calendar, records, plan.currency).filter(p => p.date <= end)
    }
    if (!days.length) f.fail(multiple ? 'end' : 'payday', t('noEvent'))
    const content = eventFile(f, days, readTiming(f), true)
    if (content) download(content, 'ics')
  }} actions={<>
    <button type="submit" value="csv"><DownloadSimple/>{t('csv')}</button>
    <button type="submit" className="primary" value="ics" disabled={!multiple && !day}><DownloadSimple/>{t('ics')}</button>
  </>}>
    <h3>{t(scenarios[active])} · {plan.currency}</h3>
    {!multiple && (day ? <label>{t('eventDay')} · {t('oneEvent')}
      <select name="payday" value={day.payday} onChange={e => setDay(options.find(p => p.payday === e.target.value)!)}>
        {options.map(p => <option value={p.payday} key={p.payday}>
          {civilDay(p.date,locale)}{p.date !== p.payday ? ' · ' + t('originalPay') + ' ' + civilDay(p.payday,locale) : ''}
        </option>)}
      </select>
    </label> : <p>{t('noEvent')}</p>)}
    <label className="check export-many"><input type="checkbox" name="multiple" checked={multiple}
      onChange={e => setMultiple(e.target.checked)}/>{t('allEvents')}</label>
    {(multiple || day) && <EventFields key={saved?.payday ?? 'default'} t={t} initial={saved ?? defaults}/>}
    <ImportHint t={t}/>
    <hr/>
    <Day name="end" label={t('endExport')} min={start} value={afterYear(start)}/>
    <p>{t('from')} {civilDay(start,locale)}. {t('csvHint')}</p>
  </Form>
}
