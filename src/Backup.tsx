import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { DownloadSimple, FileArrowUp, LockKey } from '@phosphor-icons/react'
import { BackupCryptoError, openBackup, sealBackup } from './backupCrypto'
import { decodeBackupData, encodeBackupData, type BackupData } from './backupData'
import { backupText } from './backupCopy'
import { goalName, money } from './format'
import type { Plan } from './model'
import type { Contribution } from './records'
import type { Session } from './update'
import './backup.css'

type Props = {
  session: Session
  records: Contribution[]
  remember: boolean
  close: () => void
  restore: (data: BackupData) => boolean
}

type Parts = { plan: boolean; goals: boolean; records: boolean }
type RestorePreview = { data: BackupData; blocked: boolean }

const recordKey = (record: Contribution) => `${record.currency}:${record.payday}`
const number = (value: number, locale: string) => new Intl.NumberFormat(locale).format(value)

function civilDay(value: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(value + 'T00:00:00Z'))
}

function describeRecord(record: Contribution, locale: Session['locale']) {
  const t = backupText(locale)
  const contributed = record.status === 'done'
  const recordAmount = contributed ? record.actual! : record.suggested
  const amountLabel = money(recordAmount, record.currency, locale)
  const status = t(record.status === 'done' ? 'statusDone' : record.status === 'postponed' ? 'statusPostponed' : record.status === 'skipped' ? 'statusSkipped' : 'statusScheduled')
  return `${civilDay(record.payday, locale)} · ${t(contributed ? 'recordContributed' : 'recordNotContributed')}: ${amountLabel} · ${status}`
}

function copyPlan(plan: Plan): Plan {
  return {
    ...plan,
    schedule: { ...plan.schedule },
    goals: plan.goals.map(goal => ({ ...goal })),
    scenarios: plan.scenarios.map(scenario => ({ ...scenario })),
  }
}

function selectedData(session: Session, records: Contribution[], parts: Parts, selected: Set<string>): BackupData {
  const includedRecords = parts.records ? records.filter(record => selected.has(recordKey(record))) : undefined
  const currency = parts.plan || parts.goals ? session.plan.currency : includedRecords?.[0]?.currency ?? session.plan.currency
  const data: BackupData = { currency }
  const plan = session.plan
  if (parts.plan) {
    data.plan = {
      budget: {
        currency: plan.currency,
        income: plan.income,
        essentials: plan.essentials,
        other: plan.other,
        reserve: plan.reserve,
        unassigned: plan.unassigned,
        schedule: { ...plan.schedule },
        scenarios: plan.scenarios.map(scenario => ({ ...scenario })),
      },
      active: session.active,
      demo: session.demo,
      ...(session.receipt ? { receipt: { ...session.receipt } } : {}),
    }
  }
  if (parts.goals) {
    data.goals = {
      goals: plan.goals.map(goal => ({ ...goal })),
      months: plan.months,
      shared: plan.shared,
    }
  }
  if (parts.plan && parts.goals && session.revision) {
    data.revision = {
      ...session.revision,
      original: copyPlan(session.revision.original),
    }
  }
  if (parts.records) {
    data.records = (includedRecords ?? []).map(record => ({ ...record }))
  }
  return data
}

function downloadBackup(content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.download = 'SaveRail.saverail'
  link.href = url
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function errorKey(error: unknown) {
  if (!(error instanceof BackupCryptoError)) return 'badFile' as const
  if (error.code === 'version') return 'versionError' as const
  if (error.code === 'unavailable') return 'unavailable' as const
  if (error.code === 'unlock') return 'wrongPassword' as const
  if (error.code === 'password') return 'enterPassword' as const
  return 'badFile' as const
}

export function Backup({ session, records, remember, close, restore }: Props) {
  const t = backupText(session.locale)
  const [mode, setMode] = useState<'create' | 'restore'>('create')
  const [parts, setParts] = useState<Parts>({ plan: false, goals: false, records: false })
  const [selected, setSelected] = useState(() => new Set(records.map(recordKey)))
  const [createPassword, setCreatePassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [createError, setCreateError] = useState('')
  const [created, setCreated] = useState(false)
  const [creating, setCreating] = useState(false)
  const [file, setFile] = useState<File>()
  const [restorePassword, setRestorePassword] = useState('')
  const [restoreError, setRestoreError] = useState('')
  const [preview, setPreview] = useState<RestorePreview>()
  const [reading, setReading] = useState(false)
  const [applying, setApplying] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const generation = useRef(0)
  const mounted = useRef(true)

  useEffect(() => () => {
    mounted.current = false
    generation.current += 1
  }, [])

  function invalidateCreate() {
    setCreateError('')
    setCreated(false)
  }

  function invalidateRestore() {
    generation.current += 1
    setPreview(undefined)
    setRestoreError('')
    setRestorePassword('')
    setReading(false)
    setApplying(false)
  }

  function switchMode(next: 'create' | 'restore') {
    generation.current += 1
    setMode(next)
    setCreateError('')
    setRestoreError('')
    setCreatePassword('')
    setConfirmPassword('')
    setRestorePassword('')
    setPreview(undefined)
    setCreated(false)
    setFile(undefined)
    setCreating(false)
    setReading(false)
    setApplying(false)
    if (fileInput.current) fileInput.current.value = ''
  }

  function togglePart(name: keyof Parts, value: boolean) {
    setParts(current => ({ ...current, [name]: value }))
    invalidateCreate()
  }

  function toggleRecord(key: string, value: boolean) {
    setSelected(current => {
      const next = new Set(current)
      if (value) next.add(key)
      else next.delete(key)
      return next
    })
    invalidateCreate()
  }

  function selectAllRecords(value: boolean) {
    setSelected(value ? new Set(records.map(recordKey)) : new Set())
    invalidateCreate()
  }

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (creating) return
    setCreateError('')
    setCreated(false)
    if (!parts.plan && !parts.goals && !parts.records) {
      setCreateError(t('emptyBackup'))
      return
    }
    if (!createPassword) {
      setCreateError(t('enterPassword'))
      return
    }
    if (createPassword !== confirmPassword) {
      setCreateError(t('passwordMismatch'))
      return
    }
    if (parts.records && selectedCount === 0) {
      setCreateError(t('selectAtLeastOne'))
      return
    }

    const token = ++generation.current
    setCreating(true)
    try {
      const cleartext = encodeBackupData(selectedData(session, records, parts, selected))
      const encrypted = await sealBackup(cleartext, createPassword)
      if (!mounted.current || token !== generation.current) return
      downloadBackup(encrypted)
      setCreatePassword('')
      setConfirmPassword('')
      setCreated(true)
    } catch (error) {
      if (mounted.current && token === generation.current) setCreateError(t(errorKey(error)))
    } finally {
      if (mounted.current && token === generation.current) setCreating(false)
    }
  }

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const next = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    invalidateRestore()
    setFile(next)
  }

  async function unlock(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (reading) return
    setRestoreError('')
    if (!file) {
      setRestoreError(t('noFile'))
      return
    }
    if (!restorePassword) {
      setRestoreError(t('enterPassword'))
      return
    }
    const token = ++generation.current
    const password = restorePassword
    setReading(true)
    let stage: 'read' | 'crypto' | 'decode' = 'read'
    try {
      const text = await file.text()
      if (!mounted.current || token !== generation.current) return
      stage = 'crypto'
      const cleartext = await openBackup(text, password)
      if (!mounted.current || token !== generation.current) return
      stage = 'decode'
      const data = decodeBackupData(cleartext)
      if (!data.plan && !data.goals && data.records === undefined) {
        setRestoreError(t('emptyBackup'))
        return
      }
      const blocked = Boolean(data.plan) !== Boolean(data.goals) && data.currency !== session.plan.currency
      if (!mounted.current || token !== generation.current) return
      setRestorePassword('')
      setPreview({ data, blocked })
    } catch (error) {
      if (mounted.current && token === generation.current) {
        setRestoreError(stage === 'read' ? t('readError') : error instanceof BackupCryptoError ? t(errorKey(error)) : t('badFile'))
      }
    } finally {
      if (mounted.current && token === generation.current) setReading(false)
    }
  }

  function cancelReview() {
    generation.current += 1
    setPreview(undefined)
    setRestoreError('')
    setRestorePassword('')
    setReading(false)
    setApplying(false)
  }

  function confirmRestore() {
    if (!preview || preview.blocked || applying) return
    setRestoreError('')
    setApplying(true)
    try {
      if (!restore(preview.data)) {
        setRestoreError(t('restoreFailed'))
        setApplying(false)
      }
    } catch {
      setRestoreError(t('restoreFailed'))
      setApplying(false)
    }
  }

  const selectedCount = records.filter(record => selected.has(recordKey(record))).length
  const sectionChosen = parts.plan || parts.goals || parts.records
  return <div className="backup" data-backup-root>
    <nav className="backup-tabs" aria-label={t('chooseSections')}>
      <button type="button" data-backup-tab="create" aria-pressed={mode === 'create'}
        onClick={() => switchMode('create')}>{t('create')}</button>
      <button type="button" data-backup-tab="restore" aria-pressed={mode === 'restore'}
        onClick={() => switchMode('restore')}>{t('restore')}</button>
    </nav>

    {mode === 'create' ? <form onSubmit={create} autoComplete="off" noValidate>
      <p>{t('createIntro')}</p>
      <fieldset className="backup-sections" disabled={creating}>
        <legend>{t('chooseSections')}</legend>
        <label className="backup-section">
          <span className="backup-check"><input name="includePlan" data-backup-include="plan" type="checkbox"
            checked={parts.plan} onChange={event => togglePart('plan', event.target.checked)}/></span>
          <span><strong>{t('planSection')}</strong><small>{t('planHint')}</small></span>
        </label>
        <label className="backup-section">
          <span className="backup-check"><input name="includeGoals" data-backup-include="goals" type="checkbox"
            checked={parts.goals} onChange={event => togglePart('goals', event.target.checked)}/></span>
          <span><strong>{t('goalsSection')}</strong><small>{t('goalsHint')}</small></span>
        </label>
        <label className="backup-section">
          <span className="backup-check"><input name="includeRecords" data-backup-include="records" type="checkbox"
            disabled={creating || records.length === 0}
            checked={parts.records} onChange={event => togglePart('records', event.target.checked)}/></span>
          <span><strong>{t('recordsSection')}</strong><small>{t('recordsHint')}</small></span>
        </label>
      </fieldset>
      {session.revision && (parts.plan || parts.goals) &&
        <p className="backup-muted" data-backup-revision-note>{parts.plan && parts.goals ? t('originalPlanIncluded') : t('originalPlanOmitted')}</p>}
      {parts.records && <section className="backup-records" aria-label={t('recordsSection')} data-backup-record-list>
        {records.length > 0 && <div className="backup-record-tools">
          <span>{t('selectedCount')} · {number(selectedCount, session.locale)}</span>
          <div>
            <button type="button" className="quiet" data-backup-select-all onClick={() => selectAllRecords(true)}>{t('selectAll')}</button>
            <button type="button" className="quiet" data-backup-clear-selection onClick={() => selectAllRecords(false)}>{t('clearSelection')}</button>
          </div>
        </div>}
        {records.length ? <ul>
          {records.map(record => {
            const key = recordKey(record)
            return <li key={key}>
              <label className="backup-record">
                <input name="record" data-backup-record={key} type="checkbox" checked={selected.has(key)} disabled={creating}
                  onChange={event => toggleRecord(key, event.target.checked)}/>
                <span>{describeRecord(record, session.locale)}</span>
              </label>
            </li>
          })}
        </ul> : <p className="backup-muted">{t('noRecords')}</p>}
        {selectedCount === 0 && <p className="backup-error" role="status">{t('selectAtLeastOne')}</p>}
        <p className="backup-muted">{remember ? t('rememberOn') : t('rememberOff')}</p>
      </section>}

      <label className="backup-field">{t('password')}
        <span className="backup-password"><LockKey size={18} aria-hidden="true"/>
          <input name="backupPassword" data-backup-password type="password" autoComplete="off"
            value={createPassword} disabled={creating} onChange={event => { setCreatePassword(event.target.value); invalidateCreate() }}/>
        </span>
      </label>
      <label className="backup-field">{t('passwordAgain')}
        <span className="backup-password"><LockKey size={18} aria-hidden="true"/>
          <input name="backupPasswordAgain" data-backup-password-confirm type="password" autoComplete="off"
            value={confirmPassword} disabled={creating} onChange={event => { setConfirmPassword(event.target.value); invalidateCreate() }}/>
        </span>
      </label>
      <p className="backup-warning">{t('passwordWarning')}</p>
      {createError && <p className="backup-error" data-backup-error role="alert">{createError}</p>}
      {created && <p className="backup-success" data-backup-success role="status">{t('fileReady')}</p>}
      <footer>
        <div className="buttons">
          <button type="button" className="quiet" onClick={close}>{t('cancelReview')}</button>
          <button className="primary" type="submit" data-backup-create disabled={!sectionChosen || (parts.records && selectedCount === 0) || creating}>
            <DownloadSimple aria-hidden="true"/>{creating ? t('working') : t('makeFile')}
          </button>
        </div>
      </footer>
    </form> : <>
      {!preview && <p>{t('restoreIntro')}</p>}
      {!preview ? <form onSubmit={unlock} autoComplete="off" noValidate>
        <label className="backup-field">{t('chooseFile')}
          <span className="backup-file">
            <FileArrowUp size={19} aria-hidden="true"/>
            <input ref={fileInput} name="backupFile" data-backup-file type="file" accept=".saverail,application/json"
              disabled={reading} onChange={chooseFile}/>
          </span>
        </label>
        {file && <p className="backup-filename" data-backup-filename>{file.name}</p>}
        <label className="backup-field">{t('password')}
          <span className="backup-password"><LockKey size={18} aria-hidden="true"/>
            <input name="restorePassword" data-backup-restore-password type="password" autoComplete="off"
              value={restorePassword} disabled={reading} onChange={event => {
                invalidateRestore()
                setRestorePassword(event.target.value)
              }}/>
          </span>
        </label>
        {restoreError && <p className="backup-error" data-backup-error role="alert">{restoreError}</p>}
        <footer>
          <div className="buttons">
            <button type="button" className="quiet" onClick={close}>{t('cancelReview')}</button>
            <button type="submit" className="primary" data-backup-unlock disabled={reading}>
              <FileArrowUp aria-hidden="true"/>{reading ? t('unlocking') : t('unlock')}
            </button>
          </div>
        </footer>
      </form> : <>
        <BackupSummary data={preview.data} session={session} remember={remember}/>
        {preview.blocked && <p className="backup-error" data-backup-currency-block role="alert">{t('mixedCurrency')}</p>}
        {restoreError && <p className="backup-error" data-backup-error role="alert">{restoreError}</p>}
        <footer>
          <div className="buttons">
            <button type="button" className="quiet" data-backup-cancel-review onClick={cancelReview}>{t('cancelReview')}</button>
            <button type="button" className="primary" data-backup-confirm disabled={preview.blocked || applying}
              onClick={confirmRestore}>{applying ? t('restoring') : t('confirmRestore')}</button>
          </div>
        </footer>
      </>}
    </>}
  </div>
}

function BackupSummary({ data, session, remember }: { data: BackupData; session: Session; remember: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  const t = backupText(session.locale)
  const backupPlan = data.plan
  const plan = backupPlan?.budget
  const goals = data.goals
  const records = data.records
  const original = data.revision
  const revisionGoal = goals?.goals.find(goal => goal.id === original?.goalId)
  const recordCurrencies = records ? [...new Set(records.map(record => record.currency))] : []
  const frequency = (value: Plan['schedule']['frequency']) => t(value === 'monthly' ? 'frequencyMonthly'
    : value === 'twice' ? 'frequencyTwice' : value === 'weekly' ? 'frequencyWeekly' : 'frequencyBiweekly')
  const scenarioName = (index: number) => t(index === 0 ? 'scenarioLight' : index === 1 ? 'scenarioMedium' : 'scenarioIntensive')
  const emergencyNeed = plan || data.currency === session.plan.currency
    ? BigInt(goals?.months ?? 0) * (plan?.essentials ?? session.plan.essentials) : undefined
  return <section className="backup-summary" data-backup-summary aria-labelledby="backup-summary-title">
    <h3 id="backup-summary-title" ref={heading} tabIndex={-1}>{t('summaryTitle')}</h3>
    <dl className="backup-facts">
      <div><dt>{t('currency')}</dt><dd>{data.currency}</dd></div>
    </dl>

    {plan && <details className="backup-summary-part" data-backup-summary-plan>
      <summary>{t('planSection')} · {money(plan.income, plan.currency, session.locale)}</summary>
      <dl className="backup-facts">
        <div><dt>{t('income')}</dt><dd>{money(plan.income, plan.currency, session.locale)}</dd></div>
        <div><dt>{t('essentials')}</dt><dd>{money(plan.essentials, plan.currency, session.locale)}</dd></div>
        <div><dt>{t('other')}</dt><dd>{money(plan.other, plan.currency, session.locale)}</dd></div>
        <div><dt>{t('reserve')}</dt><dd>{money(plan.reserve, plan.currency, session.locale)}</dd></div>
        <div><dt>{t('unassigned')}</dt><dd>{money(plan.unassigned, plan.currency, session.locale)}</dd></div>
        <div><dt>{t('nextPayday')}</dt><dd>{civilDay(plan.schedule.next, session.locale)}</dd></div>
        <div><dt>{t('payFrequency')}</dt><dd>{frequency(plan.schedule.frequency)}</dd></div>
        {(plan.schedule.frequency === 'monthly' || plan.schedule.frequency === 'twice') &&
          <div><dt>{t('paydays')}</dt><dd>{plan.schedule.day1}{plan.schedule.frequency === 'twice' ? `, ${plan.schedule.day2}` : ''}</dd></div>}
      </dl>
      {backupPlan && <p>{t('activeScenario')}: {scenarioName(backupPlan.active)}</p>}
      {backupPlan?.demo && <p>{t('demoPlan')}</p>}
      <ul className="backup-scenarios">
        {plan.scenarios.map((scenario, index) => <li key={index}>
          <strong>{scenarioName(index)} · {number(scenario.percent, session.locale)}%</strong>
          {scenario.boost > 0n && <span>{t('extraSavings')}: {money(scenario.boost, plan.currency, session.locale)}</span>}
          {scenario.pauseUntil && <span>{t('pauseUntil')} {civilDay(scenario.pauseUntil, session.locale)}</span>}
          {scenario.boostFrom && <span>{t('startsOn')} {civilDay(scenario.boostFrom, session.locale)}</span>}
        </li>)}
      </ul>
      {backupPlan?.receipt && <div className="backup-receipt">
        <strong>{t('receipt')}</strong>
        <span>1 {backupPlan.receipt.from} = {backupPlan.receipt.rate} {backupPlan.receipt.to}</span>
        <span>{civilDay(backupPlan.receipt.date, session.locale)} · {backupPlan.receipt.source}</span>
      </div>}
    </details>}

    {goals && <details className="backup-summary-part" data-backup-summary-goals>
      <summary>{t('goals')} · {number(goals.goals.length, session.locale)}</summary>
      {goals.goals.length > 0 && <ul className="backup-summary-goals">
        {goals.goals.map(goal => <li key={goal.id}>
          <strong>{goal.name || goalName(goal, session.locale)}</strong>
          <span>{t('target')}: {goal.kind === 'emergency' && emergencyNeed === undefined
            ? t('targetUnavailable') : money(goal.kind === 'emergency' ? emergencyNeed! : goal.target, data.currency, session.locale)}</span>
          <span>{t('setAside')}: {money(goal.assigned, data.currency, session.locale)}</span>
          <span>{goal.due ? `${t('targetDate')}: ${civilDay(goal.due, session.locale)}` : t('noTargetDate')}</span>
        </li>)}
      </ul>}
      <dl className="backup-facts">
        <div><dt>{t('months')}</dt><dd>{number(goals.months, session.locale)}</dd></div>
        <div><dt>{t('shared')}</dt><dd>{t(goals.shared ? 'yes' : 'no')}</dd></div>
      </dl>
    </details>}

    {records !== undefined && <details className="backup-summary-part" data-backup-summary-records>
      <summary>{t('recordsSection')} · {number(records.length, session.locale)}</summary>
      <ul className="backup-summary-goals">
        {records.map(record => <li key={recordKey(record)}>{describeRecord(record, session.locale)}</li>)}
      </ul>
    </details>}

    {original && <details className="backup-summary-part" data-backup-summary-revision>
      <summary>{t('originalPlan')}</summary>
      {revisionGoal && <p>{goalName(revisionGoal, session.locale)} · {t('adjustmentDate')} {civilDay(original.until, session.locale)}</p>}
      <p>{original.original.currency} · {t('income')}: {money(original.original.income, original.original.currency, session.locale)}</p>
      <p>{t('essentials')}: {money(original.original.essentials, original.original.currency, session.locale)}</p>
      <p>{t('goals')}: {number(original.original.goals.length, session.locale)}</p>
    </details>}

    <div className="backup-impact">
      {data.plan ? <p>{t('replaceBudget')}</p> : <p>{t('keepBudget')}</p>}
      {data.goals ? <p>{t('replaceGoals')}</p> : <p>{t('keepGoals')}</p>}
      {records !== undefined ? <p>{records.length ? t('replaceRecords') : t('clearRecords')}</p> : <p>{t('keepRecords')}</p>}
      {session.revision && (data.plan || data.goals) && !original && <p>{t('originalPlanOmitted')}</p>}
      {records !== undefined && <>
        <p>{remember ? t('rememberOn') : t('rememberOff')}</p>
        {recordCurrencies.some(currency => currency !== (plan?.currency ?? session.plan.currency)) && <p>{t('differentCurrencies')}</p>}
      </>}
    </div>
  </section>
}
