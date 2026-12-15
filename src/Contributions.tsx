import { useState } from 'react'
import { ArrowBendUpRight, CalendarBlank, Check, DownloadSimple, PencilSimple, SkipForward, Trash } from '@phosphor-icons/react'
import { Day, Form, type Context } from './dialog'
import { inputAmount, money, parseAmount } from './format'
import { civilDay, EventFields, eventFile, ImportHint, localTiming, readTiming } from './Reminder'
import { scenarios, translator, type Translate } from './labels'
import { download } from './export'
import { hasShortfall } from './replan'
import { dateOffset } from './plans'
import type { Locale, Payday } from './model'
import { clearRecords, findRecord, loadRecords, persistRecords, removeRecord, upsert, type Contribution } from './records'

export function useContributions() {
  const [state, setState] = useState(() => loadRecords())
  function commit(records: Contribution[], remember: boolean, purge = false) {
    const ok = remember ? persistRecords(records) : (!state.remember && !purge) || clearRecords()
    if (ok) setState({records, remember, error:false})
    else setState({...state, error:true})
    return ok
  }
  return {...state, commit, erase: () => commit([], false, true)}
}

type Ledger = ReturnType<typeof useContributions>
export type Notice = 'recorded' | 'imported' | 'removed'

export function statusText(record: Contribution, locale: Locale) {
  const t = translator(locale)
  const {status, date, time, currency, actual} = record
  if (status === 'done') return t('done') + ' · ' + money(actual!, currency, locale)
  if (status === 'postponed') return t('postponed') + ' ' + civilDay(date, locale)
  if (status === 'scheduled') return t('scheduled') + ' · ' + time
  return t('skipped')
}

function Remember({t, enabled, toggle}: {t: Translate; enabled: boolean; toggle: (value: boolean) => void}) {
  return <div className="record-storage">
    <label className="check"><input name="remember" type="checkbox" checked={enabled}
      onChange={e => toggle(e.target.checked)} aria-describedby="retention"/>{t('keepRecords')}</label>
    <p id="retention">{t(enabled ? 'localRecords' : 'memory')}</p>
  </div>
}

const modes = [
  ['scheduled', 'scheduleEntry', CalendarBlank],
  ['done', 'markDone', Check],
  ['postponed', 'postpone', ArrowBendUpRight],
  ['skipped', 'skipPay', SkipForward],
] as const

type Editing = {
  ctx: Context
  ledger: Ledger
  saved: (notice: Notice) => void
}

export function ContributionForm({ctx, ledger, active, selected, calendar, entry, saved}: Editing & {
  active: number; selected?: string; calendar: Payday[]; entry?: Contribution
}) {
  const {t, plan, locale} = ctx
  const options = calendar.filter(p => p.amount > 0n)
  const [day, setDay] = useState(options.find(p => p.date === selected) ?? options[0])
  if (!entry && !day) return <p role="status">{t('noEvent')}</p>
  const date = entry?.payday ?? day.date
  const existing = entry ?? findRecord(ledger.records, plan.currency, date)
  const currency = entry?.currency ?? plan.currency
  const suggested = existing?.suggested ?? day.amount
  return <>
    {entry ? <p className="original-pay">{t('originalPay')} · {civilDay(date,locale)}<br/>
      {t('suggested')} · {money(suggested,currency,locale)}</p> :
      <label>{t('selectPay')} · {t(scenarios[active])}
        <select name="payday" value={date} onChange={e => setDay(options.find(p => p.date === e.target.value)!)}>
          {options.map(p => <option value={p.date} key={p.date}>
            {civilDay(p.date,locale)} · {money(p.amount,currency,locale)}
          </option>)}
        </select>
      </label>}
    <RecordForm key={date} ctx={ctx} ledger={ledger} saved={saved} currency={currency}
      payday={date} suggested={suggested} existing={existing}/>
  </>
}

function RecordForm({ctx, ledger, saved, currency, payday, suggested, existing}: Editing & {
  currency: string; payday: string; suggested: bigint; existing?: Contribution
}) {
  const {t, locale, today} = ctx
  const [status, setStatus] = useState<Contribution['status']>(existing?.status ?? 'scheduled')
  const [remember, setRemember] = useState(ledger.remember)
  const [initial] = useState(() => existing ?? localTiming())
  const scheduled = status === 'scheduled' || status === 'postponed'
  const earliest = payday < today ? today : payday < '9999-12-31' ? dateOffset(payday,1) : payday
  return <>
    <div className="contribution-modes" role="group" aria-label={t('recordStatus')}>
      {modes.map(([value,label,Icon]) => <button type="button" key={value} data-status={value}
        aria-pressed={value === status} onClick={() => setStatus(value)}>
        <Icon size={19} aria-hidden="true"/>{t(label)}
      </button>)}
    </div>
    <Form key={status} context={ctx} submit={(f, type) => {
      let date = payday
      let actual: bigint | undefined
      if (status === 'done') {
        const value = parseAmount(f.raw('actual'), currency, locale)
        if (value === null || value <= 0n) return f.fail('actual', t('positive'))
        actual = value
        date = f.date('paidOn',false)
        if (date > today) f.fail('paidOn',t('actualDate'))
      }
      if (status === 'postponed') {
        date = f.date('postponed',false)
        if (date <= payday || date < today) f.fail('postponed',t('laterDate'))
      }
      const timing = scheduled ? readTiming(f) : {time:initial.time, timeZone:initial.timeZone}
      const content = scheduled && eventFile(f, [{date, payday, amount:suggested, free:0n}], timing, type === 'ics')
      const record: Contribution = {payday, currency, suggested, date, status, actual, ...timing}
      if (!ledger.commit(upsert(ledger.records,record),remember)) f.fail('remember',t('storageError'))
      if (content) download(content,'ics')
      saved(content ? 'imported' : 'recorded')
    }} actions={scheduled ? <>
      <button type="submit" value="save">{t('saveOnly')}</button>
      <button type="submit" value="ics" className="primary"><DownloadSimple aria-hidden="true"/>{t('ics')}</button>
    </> : <button type="submit" value="save" className="primary">{t('save')}</button>}>
      {status === 'done' && <>
        <div className="pair">
          <label>{t('actual')}<span className="amount-field">
            <input name="actual" inputMode="decimal"
              defaultValue={existing?.actual ? inputAmount(existing.actual,currency,locale) : ''}/>
            <span>{currency}</span>
          </span></label>
          <Day name="paidOn" label={t('paidOn')} value={existing?.status === 'done' ? existing.date : today} max={today}/>
        </div>
        <p>{t('manual')}</p>
      </>}
      {status === 'skipped' && <p>{t('skipHint')}</p>}
      {status === 'postponed' && <Day name="postponed" label={t('newDate')} min={earliest}
        value={existing?.status === 'postponed' ? existing.date : earliest}/>}
      {scheduled && <><EventFields t={t} initial={initial}/><ImportHint t={t}/></>}
      {!scheduled && existing && <p>{t('copies')}</p>}
      <Remember t={t} enabled={remember} toggle={setRemember}/>
    </Form>
  </>
}

export function History({ctx, ledger, edit, notice, replan}: {
  ctx: Context; ledger: Ledger; edit: (entry:Contribution) => void; notice?: Notice; replan: () => void
}) {
  const {t, locale} = ctx
  const [confirm, setConfirm] = useState<Contribution | 'all'>()
  const [message, setMessage] = useState(notice)
  const records = [...ledger.records].reverse()
  const erase = () => {
    if (!confirm) return
    const all = confirm === 'all'
    const ok = all ? ledger.erase() : ledger.commit(removeRecord(ledger.records,confirm), ledger.remember)
    if (ok) {
      setMessage(all ? undefined : 'removed')
      setConfirm(undefined)
    }
  }
  return <div className="record-history">
    {ledger.error && <p role="alert">{t('storageError')}</p>}
    {confirm ? <>
      <p>{confirm === 'all' ? t('clearRecordsHint') :
        t('deleteOne') + ' · ' + civilDay(confirm.payday,locale) + ' · ' + confirm.currency}</p>
      <p>{t('copies')}</p>
      <div className="buttons">
        <button type="button" onClick={() => setConfirm(undefined)}>{t('cancel')}</button>
        <button type="button" data-confirm-delete className="primary" onClick={erase}>{t('confirmDelete')}</button>
      </div>
    </> : <>
      {message && <p role="status">{t(message)}</p>}
      {records.some(r => r.currency === ctx.plan.currency && hasShortfall(r)) &&
        <button type="button" className="replan-link" data-replan-history onClick={replan}>{t('replan')}</button>}
      {!records.length && <p>{t('noRecords')}</p>}
      {records.map(r => {
        const date = civilDay(r.payday,locale)
        const scheduled = r.status === 'scheduled' || r.status === 'postponed'
        return <div className="record-row" data-record={r.payday} key={r.currency + r.payday}>
          <button type="button" data-edit-record onClick={() => edit(r)}>
            <span>{t('originalPay')} · {date}<PencilSimple size={15} aria-label={t('editContribution')}/></span>
            <small>{t('suggested')} · {money(r.suggested,r.currency,locale)}</small>
            <strong>{statusText(r,locale)}</strong>
            {scheduled && <small>{r.status === 'postponed' ? r.time + ' · ' : ''}{r.timeZone.replaceAll('_',' ')}</small>}
            {r.status === 'done' && <small>{t('paidOn')} · {civilDay(r.date,locale)}</small>}
          </button>
          <button type="button" className="icon" data-delete-record aria-label={t('deleteOne') + ' · ' + date + ' · ' + r.currency}
            onClick={() => setConfirm(r)}><Trash size={19}/></button>
        </div>
      })}
      <Remember t={t} enabled={ledger.remember} toggle={remember => ledger.commit(ledger.records,remember)}/>
      {(records.length > 0 || ledger.error) && <button className="quiet delete-records" data-delete-records
        type="button" onClick={() => setConfirm('all')}><Trash aria-hidden="true"/>{t('clearRecords')}</button>}
    </>}
  </div>
}
