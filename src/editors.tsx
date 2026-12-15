import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash } from '@phosphor-icons/react'
import { Amount, Day, Form, type Editor } from './dialog'
import { goalName, money } from './format'
import { scenarios } from './labels'
import { scheduleValid } from './engine'
import type { Frequency, Goal, Schedule } from './model'
import { createPlan, monthEnd } from './plans'

function nextMatching(s: Schedule, today: string) {
  const start = s.next >= today && s.next.length === 10 ? s.next : today
  if (s.frequency !== 'monthly' && s.frequency !== 'twice') return start
  let month = start.slice(0, 7)
  const days = s.frequency === 'monthly' ? [s.day1] : [s.day1, s.day2]
  while (month <= '9999-12') {
    const end = monthEnd(month)
    for (const n of days) {
      const day = month + '-' + String(Math.min(n, Number(end.slice(-2)))).padStart(2, '0')
      if (day >= start) return day
    }
    if (month === '9999-12') return start
    const date = new Date(end + 'T00:00Z')
    date.setUTCDate(date.getUTCDate() + 1)
    month = date.toISOString().slice(0, 7)
  }
  return start
}

export function PlanForm({ ctx, demo, saveBlank }: {ctx: Editor; demo: boolean; saveBlank: (p: Editor['plan']) => void}) {
  const { t, today } = ctx
  const [blank, setBlank] = useState(false)
  const [s, setSchedule] = useState(ctx.plan.schedule)
  const plan = blank ? createPlan(ctx.plan.currency, today, false) : ctx.plan
  const change = (patch: Partial<Schedule>) => {
    const update = { ...s, ...patch }
    if (update.frequency === 'twice') {
      update.day1 = Math.min(27, update.day1)
      update.day2 = Math.max(update.day2, update.day1 + 1)
    }
    if (patch.frequency === 'monthly' && s.next) update.day1 = Number(s.next.slice(-2))
    if (patch.day1 || patch.day2) update.next = today
    setSchedule({ ...update, next: nextMatching(update, today) })
  }
  function daySelect(key: 'day1'|'day2', first: number, last: number) {
    return <label>{t(key)}
      <select name={key} value={s[key]} onChange={e => change({ [key]: Number(e.target.value) })}>
        {Array.from({length: last - first + 1}, (_, i) => i + first).map(n =>
          <option key={n} value={n}>{n === 31 ? t('eom') : n}</option>)}
      </select>
    </label>
  }
  const byMonth = s.frequency === 'monthly' || s.frequency === 'twice'
  return <Form context={ctx} key={String(blank)} submit={f => {
    const next = f.date('next', false)
    if (next < today || !scheduleValid(s)) f.fail('next', t('invalidNext'))
    const update = {
      ...plan, schedule: s, income: f.amount('income'), essentials: f.amount('essentials'),
      other: f.amount('other'), reserve: f.amount('reserve'), unassigned: f.amount('unassigned'),
    }
    if (blank) saveBlank(update)
    else ctx.save(update)
  }}>
    {demo && !blank && <div className="sample"><span>{t('sample')}</span><button type="button" onClick={() => {
      setSchedule(createPlan(plan.currency, today, false).schedule)
      setBlank(true)
    }}>{t('empty')}</button></div>}
    <h3>{t('budget')}</h3>
    <div className="pair">
      {(['income', 'essentials', 'other', 'reserve'] as const).map(name =>
        <Amount key={name} ctx={ctx} name={name} label={t(name)} value={plan[name]} />)}
    </div>
    <h3>{t('schedule')}</h3>
    <div className="pair">
      <label>{t('frequency')}
        <select name="frequency" value={s.frequency} onChange={e => change({frequency: e.target.value as Frequency})}>
          {(['monthly', 'twice', 'biweekly', 'weekly'] as const).map(key => <option value={key} key={key}>{t(key)}</option>)}
        </select>
      </label>
      <label>{t('next')}<input name="next" type="date" min={today} max="9999-12-31" value={s.next}
        onChange={e => setSchedule({...s, next: e.target.value})} /></label>
      {byMonth && daySelect('day1', 1, s.frequency === 'twice' ? 27 : 31)}
      {s.frequency === 'twice' && daySelect('day2', s.day1 + 1, 31)}
    </div>
    {byMonth && <p>{t('shortMonth')}</p>}
    <hr/>
    <Amount ctx={ctx} name="unassigned" label={t('freeSavings')} value={plan.unassigned} />
    <p>{t('freeHint')}</p>
  </Form>
}

export function GoalsForm({ctx}: {ctx: Editor}) {
  const { plan, locale, t } = ctx
  const [goals, setGoals] = useState(plan.goals)
  const [months, setMonths] = useState(plan.months)
  const move = (index: number, diff: number) => {
    const changed = [...goals]
    changed.splice(index + diff, 0, ...changed.splice(index, 1))
    setGoals(changed)
  }
  function add() {
    const id = crypto.randomUUID()
    setGoals([...goals, {id, kind: 'custom', name: '', target: 0n, assigned: 0n, due: ''}])
    requestAnimationFrame(() => document.getElementsByName(id+'-name')[0]?.focus())
  }
  return <Form context={ctx} submit={f => {
    const updated = goals.map(g => {
      const name = g.kind === 'custom' ? f.text(g.id+'-name') : ''
      const target = g.kind === 'emergency' ? 0n : f.amount(g.id+'-target')
      if (g.kind === 'custom' && !target) f.fail(g.id+'-target', t('targetRequired'))
      return {
        ...g, name: g.id === 'trip' && name === goalName({...g, name:''}, locale) ? '' : name,
        target,
        assigned: f.amount(g.id+'-assigned'), due: f.date(g.id+'-due'),
      }
    })
    ctx.save({...plan, goals: updated, months, shared: f.data.has('shared')})
  }}>
    <p>{t('orderHint')}</p>
    <label className="check"><input name="shared" type="checkbox" defaultChecked={plan.shared}/>{t('shared')}</label>
    {goals.map((g: Goal, index) => {
      const title = g.kind === 'custom' && g.id !== 'trip' && !g.name ? t('name') : goalName(g, locale)
      return <section className="goal-editor" key={g.id}>
        <div className="order"><h3>{index+1}. {title}</h3>
          <button type="button" className="icon" disabled={index === 0} aria-label={t('up') + ' · ' + title} onClick={() => move(index,-1)}><ArrowUp /></button>
          <button type="button" className="icon" disabled={index === goals.length-1} aria-label={t('down') + ' · ' + title} onClick={() => move(index,1)}><ArrowDown /></button>
          {g.kind === 'custom' && <button type="button" className="icon" aria-label={t('remove') + ' · ' + title}
            onClick={() => setGoals(goals.filter(item => item.id !== g.id))}><Trash /></button>}
        </div>
        {g.kind === 'custom' && <label>{t('name')}<input name={g.id+'-name'} defaultValue={g.id === 'trip' ? title : g.name}/></label>}
        <div className="pair">
          {g.kind === 'emergency' ?
            <label>{t('months')}<select name="months" value={months} onChange={e => setMonths(Number(e.target.value))}>
              {[3,4,5,6].map(n => <option value={n} key={n}>{n} · {money(BigInt(n)*plan.essentials, plan.currency, locale, 'code')}</option>)}
            </select></label> :
            <Amount ctx={ctx} name={g.id+'-target'} label={t('target')} value={g.target}/>}
          <Amount ctx={ctx} name={g.id+'-assigned'} label={t('assigned')} value={g.assigned}/>
        </div>
        <Day name={g.id+'-due'} label={t('due')} value={g.due}/>
      </section>
    })}
    <button type="button" className="add" data-add-goal onClick={add}><Plus/>{t('add')}</button>
  </Form>
}

export function ScenarioForm({ctx, index}: {ctx: Editor; index: number}) {
  const {plan, t} = ctx
  const s = plan.scenarios[index]
  return <Form context={ctx} submit={f => {
    const percent = Number(f.raw('percent'))
    if (!/^\d+$/.test(f.raw('percent')) || percent > 100) f.fail('percent', t('invalidPercent'))
    const pauseUntil = f.date('pauseUntil')
    const boostFrom = f.date('boostFrom')
    const boost = f.raw('boost') ? f.amount('boost') : 0n
    if (Boolean(boostFrom) !== (boost > 0n)) f.fail(boostFrom ? 'boost' : 'boostFrom', t('invalidBoost'))
    ctx.save({...plan, scenarios: plan.scenarios.map((item,i) => i === index ? {percent, pauseUntil, boostFrom, boost} : item)})
  }}>
    <h3>{t(scenarios[index])}</h3>
    <label>{t('percent')}<input name="percent" inputMode="numeric" defaultValue={s.percent}/></label>
    <p>{t('scenarioHint')}</p>
    <h3>{t('rules')}</h3>
    <Day name="pauseUntil" label={t('pause')} value={s.pauseUntil}/>
    <div className="pair">
      <Amount ctx={ctx} name="boost" label={t('boost')} value={s.boost}/>
      <Day name="boostFrom" label={t('from')} value={s.boostFrom}/>
    </div>
    <p>{t('rulesHint')}</p>
  </Form>
}
