import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowClockwise, ArrowLeft, ArrowRight, CalendarBlank, FlagCheckered, X } from '@phosphor-icons/react'
import { dashboardCopy, LanguageSelector, ScenarioChoices } from './dashboard/Dashboard'
import { project } from './engine'
import { digits, goalName, money } from './format'
import { guideText } from './guideText'
import { translator } from './labels'
import type { Locale, Plan } from './model'
import { afterYear, createPlan } from './plans'
import { Rail } from './Rail'
import './guide.css'

type Props = {
  currency: string
  locale: Locale
  today: string
  onLanguage: (value: Locale) => void
  onExit: () => void
  onUsePlan: () => void
}

// The working plan and every mutation callback for it stay outside the guide.
function practice(currency: string, today: string) {
  const sample = createPlan(currency, today, true)
  const plan: Plan = {
    ...sample, shared: false,
    goals: [{
      id: 'starter', kind: 'starter', name: '', due: '', assigned: 0n,
      target: 9600n * 10n ** BigInt(digits(currency)),
    }],
  }
  const results = plan.scenarios.map(s => project(plan, s, today, afterYear(plan.schedule.next)))
  const routes = results.map(result => result.calendar.filter(day => day.amount > 0n))
  return {plan, results, routes}
}

export function Guide({currency, locale, today, onLanguage, onExit, onUsePlan}: Props) {
  const modal = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const [step, setStep] = useState<1|2|3>(1)
  const [active, setActive] = useState(0)
  const {plan, results, routes} = useMemo(() => practice(currency, today), [currency,today])
  const g = guideText[locale]
  const t = translator(locale)
  const d = dashboardCopy[locale]
  const cash = (value: bigint) => money(value, currency, locale)
  const result = results[active]
  const payday = result.calendar[0]
  const goal = result.goals[0]
  const route = routes[active]
  const end = route[route.length - 1]
  const date = (value: string) => new Intl.DateTimeFormat(locale, {
    dateStyle:'long', timeZone:'UTC',
  }).format(new Date(value))
  const count = g.paydays.replace('{n}', String(route.length))
  const available = cash(payday.amount + payday.free)
  const title = [g.step1, g.step2, g.step3][step - 1]
  const explanation = g.meaning.replace('{amount}',cash(payday.amount))
    .replace('{free}',cash(payday.free)).replace('{date}',date(end.date))

  useLayoutEffect(() => {
    const dialog = modal.current!
    const previous = document.activeElement
    const offset = window.scrollY
    dialog.showModal()
    return () => {
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({preventScroll:true})
      window.scrollTo({top:offset,behavior:'instant'})
    }
  }, [])
  useLayoutEffect(() => {
    modal.current!.scrollTop = 0
    heading.current!.focus({preventScroll:true})
  }, [step])

  const restart = () => { setActive(0); setStep(1) }
  return <dialog data-guide data-step={step} ref={modal} aria-label={g.title} lang={locale}
    className="guide" onCancel={event => {event.preventDefault(); onExit()}}>
    <header className="guide-header">
      <div className="guide-brand">
        <img src={import.meta.env.BASE_URL + 'icon.svg'} alt=""/>
        <strong>SaveRail</strong>
        <span>{g.example} · {currency}</span>
      </div>
      <LanguageSelector locale={locale} onLanguage={onLanguage}/>
      <button className="guide-close" data-guide-exit type="button" aria-label={g.exit} title={g.exit} onClick={onExit}>
        <X size={21} aria-hidden="true"/>
      </button>
    </header>
    <div className="guide-body">
      <div className="guide-position">
        <span id="guide-step">{g.step.replace('{n}', String(step))}</span>
        <div className="guide-index" aria-hidden="true">
          {[1,2,3].map(n => <i key={n} className={n <= step ? 'passed' : ''}/>)}
        </div>
        <button data-guide-skip type="button" onClick={onExit}>{g.skip}</button>
      </div>
      <div className="guide-workspace">
        <section className="guide-instructions">
          <h2 ref={heading} tabIndex={-1} aria-describedby="guide-step guide-why">{title}</h2>
          <p id="guide-why">{step === 1 ? g.why1 : step === 2 ? g.why2.replace('{available}', available) : explanation}</p>
          {step === 1 && <>
            <div className="guide-available">
              <span>{g.available}</span>
              <strong>{available}</strong>
            </div>
            <div className="guide-rail"><Rail label={d.railLabel} pulseKey="budget" contributing={false}/></div>
          </>}
          {step === 2 && <div role="group" aria-label={d.scenarios}>
            <ScenarioChoices plan={plan} results={results} locale={locale} active={active}
              selectedDate={payday.date} onScenario={setActive}/>
          </div>}
          {step === 3 && <>
            <p className="guide-assumption">{g.assumption}</p>
            <p className="guide-apply">{g.apply}</p>
          </>}
        </section>

        {step === 1 ? <section className="guide-budget">
          <h3>{t('budget')}</h3>
          <dl>
            {(['income','essentials','other','reserve'] as const).map(key =>
              <div key={key}><dt>{t(key)}</dt><dd>{cash(key === 'income' ? plan[key] : -plan[key])}</dd></div>)}
            <div className="guide-total"><dt>{g.perMonth}</dt><dd>{cash(result.available)}</dd></div>
          </dl>
          <p><CalendarBlank size={18} aria-hidden="true"/>{t('next')} · {date(payday.date)}</p>
        </section> : <section className="guide-projection" aria-live="polite" aria-atomic="true">
          <dl className="guide-money">
            <div><dt>{d.contributionPerPay}</dt><dd data-guide-amount>{cash(payday.amount)}</dd></div>
            <div><dt>{t('free')}</dt><dd data-guide-free>{cash(payday.free)}</dd></div>
          </dl>
          <h3><FlagCheckered aria-hidden="true" size={19}/>{goalName(plan.goals[0],locale)}<span>{cash(goal.target)}</span></h3>
          <div className="guide-rail">
            <Rail contributing={false} pulseKey="route" label={g.timeline + ' · ' + count}
              stops={{dates:routes[0].map(day => day.date), finish:end.date}}/>
          </div>
          <div className="guide-arrival">
            <div><span>{d.eta}</span><time dateTime={end.date} data-guide-eta>{date(end.date)}</time></div>
            <strong>{count}</strong>
          </div>
        </section>}
      </div>
      <footer className="guide-footer">
        <div className="guide-actions">
          {step > 1 && <button type="button" data-guide-back onClick={() => setStep(step === 3 ? 2 : 1)}>
            <ArrowLeft aria-hidden="true"/>{g.back}
          </button>}
          {step < 3 ? <button className="guide-primary" type="button" data-guide-next onClick={() => setStep(step === 1 ? 2 : 3)}>
            {step === 1 ? g.tryRate.replace('{rate}',String(plan.scenarios[active].percent)) : g.next}
            <ArrowRight size={18} aria-hidden="true"/>
          </button> : <button className="guide-primary" type="button" data-use-plan onClick={onUsePlan}>
            {g.use}<ArrowRight size={18} aria-hidden="true"/>
          </button>}
        </div>
        {step === 1 ? <p>{g.unchanged}</p> :
          <button type="button" data-guide-restart onClick={restart}><ArrowClockwise aria-hidden="true"/>{g.restart}</button>}
      </footer>
    </div>
  </dialog>
}
