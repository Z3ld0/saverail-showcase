import { useMemo, useState } from 'react'
import { ArrowCounterClockwise, CalendarBlank, CheckCircle, MinusCircle, Rows } from '@phosphor-icons/react'
import { goalName, inputAmount, money, parseAmount } from './format'
import { translator, scenarios } from './labels'
import { civilDay } from './Reminder'
import { comparePlans, type Choice } from './replan'
import type { Locale, Payday, Result, ReplanStrategy } from './model'
import type { Contribution } from './records'
import type { Session } from './update'
import './replan.css'

type Props = {
  session: Session
  records: Contribution[]
  today: string
  current: Result
  apply: (choice: Choice, id:string) => void
  undo: () => void
  close: () => void
}

function PreviewCalendar({days, locale, currency}: {days: Payday[]; locale: Locale; currency: string}) {
  const [selected,setSelected] = useState('')
  const months = Array.from(new Set(days.map(p => p.date.slice(0,7))))
  const month = months.includes(selected) ? selected : months[0]
  const formatter = new Intl.DateTimeFormat(locale,{month:'long',year:'numeric',timeZone:'UTC'})
  const t = translator(locale)
  return <details className="preview-paydays">
    <summary>{t('previewPays')} · {civilDay(days[0].date,locale)}</summary>
    <select value={month} aria-label={t('previewPays')} onChange={e => setSelected(e.target.value)}>
      {months.map(m => <option key={m} value={m}>{formatter.format(new Date(m+'-01'))}</option>)}
    </select>
    <table>
      <thead><tr><th>{t('originalPay')}</th><th>{t('perCheck')}</th><th>{t('free')}</th></tr></thead>
      <tbody>{days.filter(p => p.date.startsWith(month)).map(p => <tr key={p.date}>
        <td>{civilDay(p.date,locale)}</td>
        <td>{money(p.amount,currency,locale)}</td>
        <td>{money(p.free,currency,locale)}</td>
      </tr>)}</tbody>
    </table>
  </details>
}

const icons = {move:CalendarBlank,spread:Rows,reduce:MinusCircle}

export function Replan({session,records,current,today,apply,undo,close}: Props) {
  const {plan,active,locale,revision,previousBudget} = session
  const t = translator(locale)
  const cash = (value:bigint) => money(value,plan.currency,locale)
  const candidates = plan.goals.filter((_,i) => current.goals[i].target > 0n)
  const pending = candidates.filter(g => current.goals.find(item => item.id === g.id)?.remaining)
  const [id,setId] = useState(revision?.goalId ?? pending.find(g => g.kind==='custom')?.id ?? pending[0]?.id ?? candidates[0]?.id)
  const [due,setDue] = useState('')
  const [incomeText,setIncome] = useState(inputAmount(plan.income,plan.currency,locale))
  const [method,setMethod] = useState<ReplanStrategy>('move')
  const [confirm,setConfirm] = useState(false)
  const income = parseAmount(incomeText,plan.currency,locale)
  const reference = previousBudget ?? plan
  const comparison = useMemo(() => id && income !== null && plan.goals.some(g=>g.id === id) ?
    comparePlans({...plan,income},active,records,today,id,reference,due) : null,
    [plan,active,today,id,reference,due,records,income])
  const choice = comparison?.choices.find(c => c.strategy === method && !c.problem)
  if (confirm && revision) return <div className="replan">
    <p>{t('confirmUndo')}</p>
    <dl>
      <div><dt>{t('income')}</dt><dd>{money(revision.original.income,revision.original.currency,locale)}</dd></div>
      <div><dt>{t('goals')}</dt><dd>{revision.original.goals.length}</dd></div>
    </dl>
    <p>{t('copiesStay')}</p>
    <div className="buttons">
      <button type="button" onClick={()=>setConfirm(false)}>{t('cancel')}</button>
      <button type="button" data-confirm-undo className="primary" onClick={undo}>{t('undoPlan')}</button>
    </div>
  </div>
  return <div className="replan">
    <div className="replan-bar">
      <strong>{t('preview')} · {t(scenarios[active])} · {plan.currency}</strong>
      {revision && <button type="button" className="quiet" data-undo onClick={()=>setConfirm(true)}>
        <ArrowCounterClockwise aria-hidden="true"/>{t('undoPlan')}
      </button>}
    </div>
    {!candidates.length ? <p>{t('noPending')}</p> : <>
      <div className="replan-inputs">
        <label>{t('selectGoal')}
          <select name="replanGoal" value={id} onChange={e => {setId(e.target.value);setDue('');setMethod('move')}}>
            {candidates.map(g => <option key={g.id} value={g.id}>{goalName(g,locale)}</option>)}
          </select>
        </label>
        <label>{t('plannedBy')}
          <input name="deadline" type="date" value={due || comparison?.deadline || ''} max="9999-12-31"
            onChange={e => { const v = e.target.value; if (!v || (v.length === 10 && v >= '0001-01-01')) setDue(v) }}/>
        </label>
        <label>{t('income')}<span className="amount-field">
          <input name="replanIncome" inputMode="decimal" autoComplete="off" value={incomeText}
            aria-invalid={income === null || undefined} onChange={e=>setIncome(e.target.value)}/>
          <span>{plan.currency}</span>
        </span></label>
      </div>
      {comparison ? <>
        {comparison.estimated && comparison.deadline && <p className="reference-note">{t('useEstimate')}</p>}
        <div className="replan-totals">
          <span>{t('monthlyLeft')} <b>{cash(comparison.available)}</b></span>
          <span>{t('reserve')} <b>{cash(plan.reserve)}</b></span>
          {comparison.closed > 0 && <>
            <span>{t('actualTotal')} <b>{cash(comparison.actual)}</b></span>
            <span>{t('missed')} <b>{cash(comparison.missed)}</b></span>
          </>}
        </div>
        {comparison.actual > 0n && <p className="reference-note">{t('replanBalance')}</p>}
        <div className="replan-options" role="group" aria-label={t('replan')}>
          {comparison.choices.map(c => {
            const Icon = icons[c.strategy]
            const selected = c === choice
            return <button key={c.strategy} type="button" aria-pressed={selected} data-option={c.strategy}
              disabled={!!c.problem} onClick={()=>setMethod(c.strategy)}>
              <span className="option-head"><Icon aria-hidden="true" size={19}/>{t(c.strategy)}
                {selected && <CheckCircle size={19} weight="fill" aria-hidden="true"/>}
              </span>
              <span className="option-values">
                <span>{t(c.problem && c.strategy !== 'move' ? 'plannedBy' : 'estimatedDate')}
                  <b>{c.date ? civilDay(c.date,locale) : '—'}</b>
                </span>
                <span>{t('target')}<b>{cash(c.target)}</b></span>
                <span>{t('onNext')}<b>{cash(c.amount)}</b></span>
                <span>{t('free')}<b>{cash(c.free)}</b></span>
              </span>
              {c.problem && <span className="replan-warning">
                {c.problem !== 'fits' && c.problem !== 'alreadyReached' && <strong>{t('impossible')} · </strong>}
                {t(c.problem)}
              </span>}
            </button>
          })}
        </div>
        {choice && choice.result.calendar.length > 0 &&
          <PreviewCalendar days={choice.result.calendar} locale={locale} currency={plan.currency}/>}
      </> : <p role="alert">{t('invalidAmount')} {inputAmount(plan.income,plan.currency,locale)}</p>}
      <p className="replan-notice">{t('keepPlan')} {t('copiesStay')}</p>
      <div className="buttons">
        <button type="button" onClick={close}>{t('cancel')}</button>
        <button type="button" data-apply-plan className="primary" disabled={!choice}
          onClick={()=>{if (choice && !choice.problem) apply(choice,id)}}>{t('applyPlan')}</button>
      </div>
    </>}
  </div>
}
