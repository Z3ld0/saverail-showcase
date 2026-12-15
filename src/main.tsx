import { useMemo, useState, useLayoutEffect, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { PlayCircle } from '@phosphor-icons/react'
import './base.css'
import { Dashboard } from './dashboard/Dashboard'
import { registerPwa } from './pwa'
import { projectPlan, type Choice } from './replan'
import { Replan } from './ReplanDialog'
import { Backup } from './Backup'
import type { BackupData } from './backupData'
import { detect, locales } from './format'
import { translator } from './labels'
import { createPlan, afterYear, monthEnd, localDay } from './plans'
import type { Action, Locale, Plan } from './model'
import { Dialog } from './dialog'
import { GoalsForm, PlanForm, ScenarioForm } from './editors'
import { CurrencyForm } from './currency'
import { Help, Install } from './extras'
import { ExportForm } from './Reminder'
import { ContributionForm, History, useContributions, type Notice } from './Contributions'
import type { Contribution } from './records'
import './calendar.css'
import { UpdateNotice, restore, type Session } from './update'
import { Guide } from './Guide'
import { guideText } from './guideText'

const languageKey = 'saverail.language'
function initial(today: string): Session {
  let locale = detect(navigator.languages)
  try {
    const saved = localStorage.getItem(languageKey)
    locale = locales.find(l => l === saved) ?? locale
  } catch { /* Private browsing may restrict preferences. */ }
  const plan = createPlan(locale === 'es-MX' ? 'MXN' : 'CAD', today, true)
  return {locale, plan, demo:true, active:1, month:plan.schedule.next.slice(0,7)}
}

function App({restored}: {restored: Session | null | undefined}) {
  const today = localDay()
  const [session, setSession] = useState(() => restored ?? initial(today))
  const ledger = useContributions()
  const [modal, setModal] = useState<{
    action: Action; index: number; payday?: string; entry?: Contribution; notice?: Notice
  }>()
  const [guideOpen, setGuideOpen] = useState(false)
  const [restoredFile,setRestoredFile] = useState(false)
  const [offline, setOffline] = useState<'prepare'|'offline'|'unsupported'>('prepare')
  const {locale, plan, demo, active, month, receipt, revision} = session
  const t = translator(locale)
  const action = modal?.action
  const close = () => setModal(undefined)
  const openGuide = () => setGuideOpen(true)
  const through = [afterYear(plan.schedule.next > today ? plan.schedule.next : today), monthEnd(month)].sort()[1]
  const results = useMemo(() => plan.scenarios.map((_,i) => projectPlan(plan,i,today,through,ledger.records,revision)),
    [plan,today,through,ledger.records,revision])

  useLayoutEffect(() => {
    document.documentElement.lang = locale
    document.title = 'SaveRail · ' + translator(locale)('subtitle')
    document.querySelector<HTMLMetaElement>('meta[name=description]')!.content = translator(locale)('description')
    document.querySelector<HTMLLinkElement>('link[rel=manifest]')!.href =
      import.meta.env.BASE_URL + 'manifest.' + locale + '.webmanifest'
  }, [locale])

  useEffect(() => {
    const unavailable = () => setOffline('unsupported')
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return unavailable()
    window.addEventListener('saverail:offline-error', unavailable)
    registerPwa()
    void navigator.serviceWorker.ready.then(reg => {
      if (reg.scope === new URL(import.meta.env.BASE_URL, location.origin).href) setOffline('offline')
    })
    return () => window.removeEventListener('saverail:offline-error', unavailable)
  }, [])

  function language(next: Locale) {
    setSession({...session, locale:next})
    try { localStorage.setItem(languageKey, next) } catch { /* Session-only mode */ }
  }
  function reset(currency: string, sample: boolean, edit = false) {
    const replacement = createPlan(currency, today, sample)
    setSession({plan:replacement, locale, demo:sample, active:1, month:replacement.schedule.next.slice(0,7)})
    if (edit) setModal({action:'plan', index:1})
    else close()
  }
  function save(next: Plan) {
    const changed = action === 'plan' && (['income','essentials','other','reserve','unassigned'] as const)
      .some(key => plan[key] !== next[key])
    const prior = session.previousBudget ?? (changed ? plan : undefined)
    // Keep independent changes to goals, paydays and scenarios made before replanning.
    const previousBudget = prior && {...next, income:prior.income, essentials:prior.essentials,
      other:prior.other, reserve:prior.reserve, unassigned:prior.unassigned}
    const adjusted = revision && !next.goals.some(g=>g.id===revision.goalId)
      ? {...revision,goalId:next.goals[0].id,strategy:'move' as const} : revision
    setSession({...session, plan:next, demo:false, active:modal?.index ?? active, revision:adjusted, previousBudget,
      month: action === 'plan' ? next.schedule.next.slice(0,7) : month})
    close()
  }
  function applyChoice(choice: Choice, goalId: string) {
    if (choice.problem) return
    const original = revision?.original ?? session.previousBudget ?? plan
    setSession({...session, plan:choice.plan, demo:false, previousBudget:undefined,
      month:choice.result.calendar[0]?.date.slice(0,7) ?? month,
      revision:{original, originalActive:revision?.originalActive ?? active, originalDemo:revision?.originalDemo ?? demo,
        active,goalId,strategy:choice.strategy,until:choice.until}})
    close()
  }
  function undoChoice() {
    if (!revision) return
    const original = revision.original
    setSession({plan:original, locale, demo:revision.originalDemo, active:revision.originalActive,
      month:(original.schedule.next > today ? original.schedule.next : today).slice(0,7),
      receipt:original.currency === plan.currency ? receipt : undefined})
    close()
  }
  function restoreBackup(data: BackupData) {
    const changesPlan = !!(data.plan || data.goals)
    if (changesPlan && !(data.plan && data.goals) && plan.currency !== data.currency) return false
    const next = {...plan,...data.plan?.budget,...data.goals}
    const updated: Session = changesPlan ? {
      plan:next, active:data.plan?.active ?? active, locale, demo:data.plan?.demo ?? false,
      receipt:data.plan ? data.plan.receipt : receipt, revision:data.revision,
      month:(next.schedule.next > today ? next.schedule.next : today).slice(0,7),
    } : session
    // No other state changes until a previously authorised local write has succeeded.
    if (data.records && !ledger.commit(data.records,ledger.remember)) return false
    setSession(updated)
    setRestoredFile(true)
    close()
    return true
  }
  const ctx = { t, locale, plan, today, close, save }

  return <>
    {restored === null && demo && <p className="restore-warning" role="alert">{t('lost')}</p>}
    {restoredFile && <p className="restore-warning" role="status">{t('backupRestored')}</p>}
    <Dashboard key={plan.schedule.next + String(demo) + plan.currency} plan={plan} active={active} demo={demo}
      openGuide={openGuide} records={ledger.records} changed={!!session.previousBudget} revised={!!revision}
      results={results} month={month} locale={locale} today={today} onLanguage={language}
      onScenario={index => setSession({...session, active:index})}
      onAction={(action, index = active, payday) => { setRestoredFile(false); setModal({action, index, payday}) }}
      onMonth={m => { if (/^\d{4}-\d\d$/.test(m) && m >= '0001-01') setSession({...session,month:m}) }}/>
    {!modal && <UpdateNotice session={session} t={t}/>}
    {modal && action && <Dialog key={action} title={t(modal.entry ? 'editContribution' : action)} close={close} t={t}>
      {action === 'plan' && <PlanForm ctx={ctx} demo={demo} saveBlank={p => {
        setSession({plan:p, locale, demo:false, active:1, month:p.schedule.next.slice(0,7)})
        close()
      }}/>}
      {action === 'goals' && <GoalsForm ctx={ctx}/>}
      {action === 'scenario' && <ScenarioForm ctx={ctx} index={modal.index}/>}
      {action === 'currency' && <CurrencyForm ctx={ctx} receipt={receipt} change={(next, receipt) => {
        if (typeof next === 'string') return reset(next, false, true)
        setSession({...session,plan:next,receipt,previousBudget:undefined})
        close()
      }}/>}
      {action === 'export' && <ExportForm ctx={ctx} active={active} calendar={results[active].calendar}
        records={ledger.records} selected={modal.payday} revision={revision}/>}
      {action === 'backup' && <Backup session={session} records={ledger.records}
        remember={ledger.remember} close={close} restore={restoreBackup}/>}
      {action === 'replan' && <Replan session={session} current={results[active]} today={today}
        records={ledger.records} apply={applyChoice} undo={undoChoice} close={close}/>}
      {action === 'contribution' && <ContributionForm ctx={ctx} ledger={ledger} active={active}
        calendar={results[active].calendar} selected={modal.payday} entry={modal.entry}
        saved={notice => setModal({action:'history', index:active, notice})}/>}
      {action === 'history' && <History ctx={ctx} ledger={ledger} notice={modal.notice}
        replan={() => setModal({action:'replan',index:active})}
        edit={entry => setModal({action:'contribution', index:active, entry})}/>}
      {action === 'help' && <>
        <button className="guide-link" type="button" data-guide-replay aria-haspopup="dialog" onClick={openGuide}>
          <PlayCircle size={20} aria-hidden="true"/>{guideText[locale].replay}
        </button>
        <Help ctx={ctx} result={results[active]}/>
      </>}
      {action === 'install' && <Install ctx={ctx} status={offline}/>}
      {(action === 'clear' || action === 'demo') && <>
        <p>{t(action === 'clear' ? 'clearNotice' : 'demoNotice')}</p>
        {action === 'clear' && ledger.error && <p role="alert">{t('storageError')}</p>}
        <div className="buttons">
          <button type="button" className="quiet" onClick={close}>{t('cancel')}</button>
          <button type="button" className="primary" onClick={() => {
            if (action === 'clear' && !ledger.erase()) return
            reset(plan.currency, action === 'demo')
          }}>{t(action)}</button>
        </div>
      </>}
    </Dialog>}
    {guideOpen && <Guide currency={plan.currency} locale={locale} today={today} onLanguage={language}
      onExit={() => setGuideOpen(false)} onUsePlan={() => {
        setGuideOpen(false)
        if (action === 'help') {
          close()
          requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('[data-action=help]')?.focus({preventScroll:true}))
        }
      }}/>}
  </>
}

void restore().then(restored => createRoot(document.getElementById('root')!).render(<App restored={restored}/>))
