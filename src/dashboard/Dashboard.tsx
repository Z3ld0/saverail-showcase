import { guideText } from '../guideText'
import { Rail } from '../Rail'
import { useMemo, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CalendarBlank,
  CalendarPlus,
  ClockCounterClockwise,
  ArrowsClockwise,
  LockKey,
  DownloadSimple,
  PencilSimple,
  PlayCircle,
  Plus,
  Question,
  Trash,
  Wallet,
} from '@phosphor-icons/react'
import { goalName, money } from '../format'
import { translator } from '../labels'
import { findRecord, type Contribution } from '../records'
import { statusText } from '../Contributions'
import type { DashboardProps, Goal, GoalResult, Locale, Payday } from '../model'
import './dashboard.css'

export const dashboardCopy = {
  'en-CA': {
    subtitle: 'Savings by payday', language: 'Language', currency: 'Currency', help: 'Help', install: 'Install app',
    targetNeeded: 'Set a target', shared: 'Includes the starter cushion', unset: 'No estimate',
    demo: 'Sample plan', nextPayday: 'YOU CAN SET ASIDE', selectedPayday: 'Selected payday', freeAfter: 'Free after saving',
    editPlan: 'Edit plan', amountZero: 'No contribution is scheduled for this payday.',
    deficit: 'Shortfall of', planGap: 'One or more goals may miss their target date.',
    railLabel: 'A rail line traces each planned contribution', calendar: 'Payday calendar', previousMonth: 'Previous month', nextMonth: 'Next month',
    noPaydays: 'No paydays in this month', upcoming: 'Upcoming paydays', contribution: 'contribution', free: 'free',
    scenarios: 'Compare scenarios', scenariosHint: 'Choose how much of your available cash to save.', editScenario: 'Edit {scenario} pace',
    allScenarios: ['Light', 'Balanced', 'Intensive'], goalSection: 'Goals', manageGoals: 'Manage goals',
    assigned: 'Assigned', remaining: 'Left to save', eta: 'Estimated finish', onTrack: 'On track', covered: 'Goal covered',
    due: 'Target date', gap: 'Short by', contributionPerPay: 'Next contribution',
    noGoals: 'Add a goal to see its progress here.',
    export: 'Export calendar', clear: 'Delete data', loadDemo: 'Load sample plan',
    datePicker: 'Payday on {date}. Contribution {amount}. Free after saving {free}.',
    progress: 'Goal funding progress',
    localeNames: ['English (Canada)', 'Español (México)', 'Français (Canada)'], currencyButton: 'Change currency',
    dayNames: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  },
  'es-MX': {
    subtitle: 'Ahorro por día de cobro', language: 'Idioma', currency: 'Moneda', help: 'Ayuda', install: 'Instalar app',
    targetNeeded: 'Define un monto', shared: 'Incluye el colchón inicial', unset: 'Sin estimación',
    demo: 'Plan de ejemplo', nextPayday: 'PUEDES APARTAR', selectedPayday: 'Cobro seleccionado', freeAfter: 'Libre después de ahorrar',
    editPlan: 'Editar plan', amountZero: 'No hay un aporte programado para este cobro.',
    deficit: 'Déficit de', planGap: 'El ahorro previsto no alcanza para cubrir todas tus metas a tiempo.',
    railLabel: 'Una vía muestra cada aporte planeado', calendar: 'Calendario de cobros', previousMonth: 'Mes anterior', nextMonth: 'Mes siguiente',
    noPaydays: 'No hay cobros este mes', upcoming: 'Próximos cobros', contribution: 'aporte', free: 'libre',
    scenarios: 'Compara escenarios', scenariosHint: 'Elige qué porcentaje del dinero disponible quieres ahorrar.', editScenario: 'Editar ritmo {scenario}',
    allScenarios: ['Ligero', 'Medio', 'Intensivo'], goalSection: 'Metas', manageGoals: 'Administrar metas',
    assigned: 'Asignado', remaining: 'Falta ahorrar', eta: 'Fecha estimada', onTrack: 'En camino', covered: 'Meta cubierta',
    due: 'Fecha objetivo', gap: 'Faltan', contributionPerPay: 'Próximo aporte',
    noGoals: 'Agrega una meta para ver su avance aquí.',
    export: 'Exportar calendario', clear: 'Borrar datos', loadDemo: 'Cargar plan de ejemplo',
    datePicker: 'Cobro el {date}. Aporte {amount}. Libre después de ahorrar {free}.',
    progress: 'Progreso de ahorro de la meta',
    localeNames: ['English (Canada)', 'Español (México)', 'Français (Canada)'], currencyButton: 'Cambiar moneda',
    dayNames: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
  },
  'fr-CA': {
    subtitle: 'Épargne à chaque paie', language: 'Langue', currency: 'Devise', help: 'Aide', install: 'Installer l’app',
    targetNeeded: 'Fixez un montant', shared: 'Comprend le coussin de départ', unset: 'Aucune estimation',
    demo: 'Plan fictif', nextPayday: 'VOUS POUVEZ ÉPARGNER', selectedPayday: 'Paie sélectionnée', freeAfter: 'Solde après épargne',
    editPlan: 'Modifier le plan', amountZero: 'Aucun versement n’est prévu pour cette paie.',
    deficit: 'Déficit de', planGap: 'Le montant prévu ne suffit pas pour atteindre tous vos objectifs à temps.',
    railLabel: 'Le rail illustre les versements prévus', calendar: 'Calendrier des paies', previousMonth: 'Mois précédent', nextMonth: 'Mois suivant',
    noPaydays: 'Aucune paie ce mois-ci', upcoming: 'Prochaines paies', contribution: 'versement', free: 'libre',
    scenarios: 'Comparer les scénarios', scenariosHint: 'Choisissez la part du solde disponible à mettre de côté.', editScenario: 'Modifier le rythme {scenario}',
    allScenarios: ['Modéré', 'Équilibré', 'Intensif'], goalSection: 'Objectifs', manageGoals: 'Gérer les objectifs',
    assigned: 'Affecté', remaining: 'À épargner', eta: 'Fin estimée', onTrack: 'En bonne voie', covered: 'Objectif atteint',
    due: 'Date cible', gap: 'Manque', contributionPerPay: 'Prochain versement',
    noGoals: 'Ajoutez un objectif pour voir sa progression ici.',
    export: 'Exporter le calendrier', clear: 'Effacer les données', loadDemo: 'Charger un plan fictif',
    datePicker: 'Paie le {date}. Versement {amount}. Solde après épargne {free}.',
    progress: 'Progression de l’objectif',
    localeNames: ['English (Canada)', 'Español (México)', 'Français (Canada)'], currencyButton: 'Changer de devise',
    dayNames: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'],
  },
} as const

function parseDate(value: string) {
  const [year, month, day] = value.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day, 12))
}

function monthDate(month: string) {
  const [year, monthIndex] = month.split('-').map(Number)
  return new Date(Date.UTC(year, monthIndex - 1, 1, 12))
}

function shiftMonth(month: string, delta: number) {
  const date = monthDate(month)
  date.setUTCMonth(date.getUTCMonth() + delta)
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function formatDate(value: string | null, locale: Locale, options?: Intl.DateTimeFormatOptions) {
  if (!value) return '—'
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric', ...options }).format(parseDate(value))
}

function moneyText(value: bigint, currency: string, locale: Locale, mode: 'symbol' | 'both' = 'both') {
  return money(value, currency, locale, mode)
}

function moneyAmount(value: bigint, currency: string, locale: Locale) {
  return moneyText(value, currency, locale, 'symbol')
}

function formatCode(currency: string) {
  return currency.toUpperCase()
}

function getMonthDays(month: string) {
  const first = monthDate(month)
  const firstDay = (first.getUTCDay() + 6) % 7
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0, 12)).getUTCDate()
  return { firstDay, count }
}

function ratio(numerator: bigint, denominator: bigint) {
  if (denominator <= 0n || numerator <= 0n) return 0
  return Math.min(1, Number(numerator * 10000n / denominator) / 10000)
}

export function LanguageSelector({ locale, onLanguage }: Pick<DashboardProps,'locale'|'onLanguage'>) {
  const t = dashboardCopy[locale]
  return (
    <label className="sr-language-label">
      <span>{t.language}</span>
      <select data-language value={locale} onChange={(event) => onLanguage(event.currentTarget.value as Locale)} aria-label={t.language}>
        {(['en-CA', 'es-MX', 'fr-CA'] as const).map((code, index) => <option key={code} value={code} lang={code} aria-label={code.slice(0,2).toUpperCase() + " · " + t.localeNames[index]}>{['EN', 'ES', 'FR'][index]}</option>)}
      </select>
    </label>
  )
}

type ScenarioChoicesProps = Pick<DashboardProps,'plan'|'results'|'active'|'locale'|'onScenario'> & {
  selectedDate: string
  onEdit?: (index: number) => void
}

export function ScenarioChoices({ plan, results, active, locale, selectedDate, onScenario, onEdit }: ScenarioChoicesProps) {
  const t = dashboardCopy[locale]
  const scenarioLabels = t.allScenarios
  const parseCurrencyCode = formatCode(plan.currency)
  return (
    <div className="sr-scenario-grid">
      {plan.scenarios.map((scenario, index) => {
        const result = results[index]
        const scenarioName = scenarioLabels[index] ?? scenarioLabels[scenarioLabels.length - 1]
        const contribution = result?.calendar.find((payday) => payday.date === selectedDate)?.amount ?? result?.amount ?? 0n
        const availableAfter = result?.calendar.find((payday) => payday.date === selectedDate)?.free ?? result?.free ?? 0n
        const selected = index === active
        return <article className={`sr-scenario${selected ? ' is-active' : ''}`} key={`scenario-${index}`}>
          <button type="button" className="sr-scenario-select" data-action="scenario" data-scenario={index} onClick={() => onScenario(index)} aria-pressed={selected}>
            <span className="sr-scenario-title-row"><strong>{scenarioName}</strong><span className="sr-rate">{new Intl.NumberFormat(locale, {style: "percent"}).format(scenario.percent / 100)}</span>{selected && <span className="sr-current-indicator" aria-hidden="true" />}</span>
            <span className="sr-scenario-amount"><span>{moneyAmount(contribution, plan.currency, locale)}</span><small>{parseCurrencyCode}</small></span>
            <span className="sr-scenario-footer"><span>{t.freeAfter}</span><strong className={availableAfter < 0n ? 'sr-negative' : ''}>{moneyText(availableAfter, plan.currency, locale)}</strong></span>
          </button>
          {onEdit && <button type="button" className="sr-scenario-edit" data-action="scenario" data-scenario={index} onClick={() => onEdit(index)} aria-label={t.editScenario.replace('{scenario}', scenarioName)}><PencilSimple size={15} aria-hidden="true" /></button>}
        </article>
      })}
    </div>
  )
}

export function Dashboard(props: DashboardProps & {
  openGuide: () => void; records: Contribution[]; changed: boolean; revised: boolean
}) {
  const { locale, today, plan, results, active, demo, month, onMonth, onLanguage, onScenario, onAction } = props
  const t = dashboardCopy[locale]
  const label = translator(locale)
  const current = results[active] ?? results[0]
  const [pickedDate, setPickedDate] = useState('')
  const [pickedGoal, setPickedGoal] = useState('')
  const calendar = current?.calendar ?? []
  const visiblePaydays = calendar.filter((payday) => payday.date.slice(0, 7) === month)
  const selectedPayday = visiblePaydays.find((payday) => payday.date === pickedDate) ?? visiblePaydays[0] ?? calendar[0]
  const selectedDate = selectedPayday?.date ?? plan.schedule.next
  const amount = selectedPayday?.amount ?? current?.amount ?? 0n
  const free = selectedPayday?.free ?? current?.free ?? 0n
  const monthTitle = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(monthDate(month))
  const { firstDay, count } = getMonthDays(month)
  const goalById = useMemo(() => new Map(plan.goals.map((goal) => [goal.id, goal])), [plan.goals])
  const firstPendingGoal = current?.goals.find((goal) => goal.remaining > 0n) ?? current?.goals[0]
  const selectedGoalResult = current?.goals.find((goal) => goal.id === pickedGoal) ?? firstPendingGoal
  const selectedGoal = selectedGoalResult ? goalById.get(selectedGoalResult.id) : undefined
  const selectedPercent = selectedGoalResult ? ratio(selectedGoalResult.funded, selectedGoalResult.target) : 0
  const stepCount = 14
  const allGaps = current?.goals.filter((goal) => goal.gap > 0n) ?? []
  const dateText = formatDate(selectedDate, locale, { weekday: 'long', month: 'long', day: 'numeric' })
  const hasDeficit = free < 0n
  const activeIndex = Math.min(Math.max(active, 0), Math.max(results.length - 1, 0))

  const selectPayday = (payday: Payday) => {
    setPickedDate(payday.date)
  }

  const paydayForDay = (day: number) => visiblePaydays.find((payday) => Number(payday.date.slice(8, 10)) === day)
  const goalTitle = (goal: Goal | undefined, id: string) => goal ? goalName(goal, locale) : id
  const goalByResult = (result: GoalResult) => goalById.get(result.id)
  const parseCurrencyCode = formatCode(plan.currency)
  const buildMonthDays = Array.from({ length: count }, (_, index) => index + 1)

  return (
    <main className="sr-dashboard" data-locale={locale}>
      <header className="sr-header">
        <a className="sr-brand" href="#top">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="sr-brand-icon" />
          <span className="sr-brand-copy"><strong>SaveRail</strong><span>{t.subtitle}</span></span>
        </a>
        <div className="sr-toolbar">
          <LanguageSelector locale={locale} onLanguage={onLanguage}/>
          <button className="sr-toolbar-button sr-currency-button" data-action="currency" onClick={() => onAction('currency')} aria-label={`${t.currencyButton}, ${parseCurrencyCode}`}>
            <span>{parseCurrencyCode}</span><PencilSimple size={14} aria-hidden="true" />
          </button>
          <button className="sr-toolbar-icon" data-action="help" onClick={() => onAction('help')} aria-label={t.help}><Question size={20} weight="regular" aria-hidden="true" /></button>
          <button className="sr-toolbar-button sr-install" data-action="install" onClick={() => onAction('install')} aria-label={t.install}><span>{t.install}</span><DownloadSimple size={17} aria-hidden="true" /></button>
        </div>
      </header>

      <div className="sr-content" id="top">
        <section className="sr-primary-grid" aria-label={t.subtitle}>
          <section className="sr-hero" aria-labelledby="sr-next-title">
            <div className="sr-hero-overline">
              <p className="sr-eyebrow" id="sr-next-title">{t.nextPayday}</p>
              {demo && <span className="sr-demo-tag"><span aria-hidden="true" />{t.demo}</span>}
            </div>
            <h1 className="sr-hero-number" aria-live="polite" data-testid="amount">
              <span>{moneyAmount(amount, plan.currency, locale)}</span><small>{parseCurrencyCode}</small>
            </h1>
            <div className="sr-hero-date-row">
              <CalendarBlank size={17} weight="regular" aria-hidden="true" />
              <time dateTime={selectedDate}>{dateText}</time>
              {selectedPayday && selectedPayday.date !== calendar[0]?.date && <button type="button" className="sr-selected-tag" onClick={() => { setPickedDate(''); onMonth(plan.schedule.next.slice(0,7)) }}>{t.selectedPayday} ×</button>}
            </div>
            <div className="sr-hero-funds">
              <div><span>{t.freeAfter}</span><strong className={hasDeficit ? 'sr-negative' : ''}>{moneyText(free, plan.currency, locale)}</strong></div>
              {hasDeficit && <div className="sr-deficit-note"><span>{t.deficit}</span> {moneyText(-free, plan.currency, locale)}</div>}
            </div>
            <div className="sr-rail-wrap">
              <Rail contributing={amount > 0n} pulseKey={`${activeIndex}-${selectedDate}`} label={t.railLabel} />
            </div>
            <div className="sr-hero-bottom">
              <button className="sr-primary-button" data-action="plan" onClick={() => onAction('plan')}>
                <span>{t.editPlan}</span><PencilSimple size={16} weight="bold" aria-hidden="true" />
              </button>
              <button type="button" className="sr-outline-button sr-export" data-action="export" onClick={() => onAction('export', active, selectedDate)}><DownloadSimple size={17} aria-hidden="true" />{t.export}</button>
              <button type="button" className="guide-link" data-guide-start aria-haspopup="dialog" onClick={props.openGuide}>
                <PlayCircle size={19} aria-hidden="true"/>{guideText[locale].start}
              </button>
            </div>
            {amount === 0n && <p className="sr-inline-alert" role="status">{t.amountZero}</p>}
            {allGaps.length > 0 && <p className="sr-inline-alert sr-gap-alert" role="status">{t.planGap}</p>}
          </section>

          <aside className="sr-calendar" aria-labelledby="sr-calendar-title">
            <div className="sr-calendar-head">
              <div><p className="sr-eyebrow">{t.calendar}</p><h2 id="sr-calendar-title">{monthTitle}</h2></div>
              <div className="sr-month-nav">
                <button type="button" disabled={month <= plan.schedule.next.slice(0,7)} aria-label={t.previousMonth} onClick={() => onMonth(shiftMonth(month, -1))}><ArrowLeft size={16} aria-hidden="true" /></button>
                <button type="button" disabled={month === "9999-12"} aria-label={t.nextMonth} onClick={() => onMonth(shiftMonth(month, 1))}><ArrowRight size={16} aria-hidden="true" /></button>
              </div>
            </div>
            <div className="sr-calendar-grid" role="group" aria-label={monthTitle}>
              <div className="sr-weekdays">{t.dayNames.map((name) => <span key={name}>{name}</span>)}</div>
              <div className="sr-days">
                {Array.from({ length: firstDay }, (_, index) => <span aria-hidden="true" className="sr-day-spacer" key={`blank-${month}-${index}`} />)}
                {buildMonthDays.map((day) => {
                  const payday = paydayForDay(day)
                  const value = `${month}-${String(day).padStart(2, '0')}`
                  const isToday = value === today
                  const isSelected = selectedDate === value
                  return payday ? (
                    <button type="button" className={`sr-day sr-day-payday${isSelected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}`} key={value} onClick={() => selectPayday(payday)} aria-pressed={isSelected} aria-label={t.datePicker.replace('{date}', formatDate(value, locale, { weekday: 'long', month: 'long', day: 'numeric' })).replace('{amount}', moneyText(payday.amount, plan.currency, locale)).replace('{free}', moneyText(payday.free, plan.currency, locale))}>
                      {day}<i aria-hidden="true" />
                    </button>
                  ) : <span className={`sr-day${isToday ? ' is-today' : ''}`} key={value}>{day}</span>
                })}
              </div>
            </div>
            <div className="sr-calendar-legend">
              <span className="sr-legend-dot" aria-hidden="true" />{t.upcoming}
              <button type="button" className="sr-history" data-action="history" aria-haspopup="dialog" onClick={() => onAction('history')}>
                <ClockCounterClockwise size={16} aria-hidden="true"/>{label('history')}{props.records.length ? ' (' + props.records.length + ')' : ''}
              </button>
            </div>
            {visiblePaydays.length === 0 ? <p className="sr-empty-calendar">{t.noPaydays}</p> : (
              <div className="sr-payday-list">
                {visiblePaydays.map((payday) => {
                  const selected = selectedDate === payday.date
                  const record = findRecord(props.records, plan.currency, payday.date)
                  return <button type="button" className={`sr-payday-row${selected ? ' is-selected' : ''}`} key={payday.date} onClick={() => selectPayday(payday)} aria-pressed={selected}>
                    <span className="sr-payday-day"><strong>{parseDate(payday.date).getUTCDate()}</strong><small>{new Intl.DateTimeFormat(locale, { timeZone: 'UTC', weekday: 'short' }).format(parseDate(payday.date))}</small></span>
                    <span className="sr-payday-detail"><strong>{moneyText(payday.amount, plan.currency, locale)}</strong><small>{label('suggested')}</small></span>
                    <span className="sr-payday-free"><strong>{moneyText(payday.free, plan.currency, locale)}</strong><small>{t.free}</small></span>
                    {record && <span className="sr-record-state">{statusText(record,locale)}</span>}
                  </button>
                })}
              </div>
            )}
            <button type="button" className="sr-save-payday" data-action="contribution" aria-haspopup="dialog"
              onClick={() => onAction('contribution',active,selectedDate)}>
              <CalendarPlus size={19} aria-hidden="true"/>{label('contribution')}
            </button>
            <div className="sr-replan-note">
              {props.changed ? <span>{label('budgetChanged')}</span> :
                props.revised && <span>{label('replanned')}</span>}
              <button type="button" className="sr-replan" data-action="replan" aria-haspopup="dialog"
                onClick={() => onAction('replan')}>
                <ArrowsClockwise size={17} aria-hidden="true"/>{label('replan')}
              </button>
            </div>
          </aside>
        </section>

        <section className="sr-scenarios" aria-labelledby="sr-scenario-title">
          <div className="sr-section-heading">
            <div><h2 id="sr-scenario-title">{t.scenarios}</h2><p>{t.scenariosHint}</p></div>
          </div>
          <ScenarioChoices plan={plan} results={results} locale={locale} active={active} selectedDate={selectedDate}
            onScenario={onScenario} onEdit={index => onAction('scenario', index)}/>
        </section>

        <section className="sr-goals" aria-labelledby="sr-goals-title">
          <div className="sr-goals-heading">
            <div><h2 id="sr-goals-title">{t.goalSection}</h2></div>
            <button type="button" className="sr-outline-button" data-action="goals" onClick={() => onAction('goals')}><Plus size={16} weight="bold" aria-hidden="true" />{t.manageGoals}</button>
          </div>
          {current?.goals.length ? (
            <div className="sr-goals-layout">
              <div className="sr-goal-list" role="group" aria-label={t.goalSection}>
                {current.goals.map((item, index) => {
                  const goal = goalByResult(item)
                  const selected = item.id === selectedGoalResult?.id
                  const title = goalTitle(goal, item.id)
                  return <button type="button" aria-pressed={selected} className={`sr-goal-tab${selected ? ' is-selected' : ''}`} onClick={() => setPickedGoal(item.id)} key={item.id}>
                    <span className={`sr-goal-index tone-${index % 3}`} aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
                    <span className="sr-goal-tab-copy"><strong>{title}</strong><small>{item.target ? <>{moneyText(item.funded, plan.currency, locale)} / {moneyText(item.target, plan.currency, locale)}</> : t.targetNeeded}</small>{item.gap > 0n && <small className="sr-goal-tab-gap">{t.gap} {moneyText(item.gap, plan.currency, locale)}</small>}</span>
                    <ArrowRight className="sr-goal-tab-arrow" aria-hidden="true" />
                  </button>
                })}
              </div>
              {selectedGoalResult && (
                <article className="sr-goal-detail" aria-label={goalTitle(selectedGoal, selectedGoalResult.id)}>
                  <div className="sr-goal-detail-head"><div><h3>{goalTitle(selectedGoal, selectedGoalResult.id)}</h3></div><span className="sr-goal-percent">{new Intl.NumberFormat(locale,{ style: "percent" }).format(selectedPercent)}</span></div>
                  <div className="sr-segment-meter" role="progressbar" aria-label={t.progress} aria-valuenow={Math.round(selectedPercent * 100)} aria-valuemin={0} aria-valuemax={100}>
                    {Array.from({ length: stepCount }, (_, index) => <span key={index} className={index < Math.round(selectedPercent * stepCount) ? 'is-filled' : ''} />)}
                  </div>
                  <div className="sr-goal-numbers"><div><span>{t.assigned}</span><strong>{moneyText(selectedGoalResult.funded, plan.currency, locale)}</strong></div><div><span>{t.remaining}</span><strong>{moneyText(selectedGoalResult.remaining > 0n ? selectedGoalResult.remaining : 0n, plan.currency, locale)}</strong></div></div>
                  <div className="sr-goal-meta">
                    <div><span>{t.eta}</span><strong>{!selectedGoalResult.target ? t.targetNeeded : !selectedGoalResult.remaining ? t.covered : selectedGoalResult.eta ? formatDate(selectedGoalResult.eta, locale) : t.unset}</strong></div>
                    {selectedGoal && <div><span>{t.due}</span><strong>{formatDate(selectedGoal.due, locale)}</strong></div>}
                    <div><span>{t.contributionPerPay}</span><strong>{moneyText(selectedGoalResult.perPay, plan.currency, locale)}</strong></div>
                  </div>
                  {selectedGoalResult.gap > 0n && <p className="sr-goal-gap"><span>{t.gap}</span><strong>{moneyText(selectedGoalResult.gap, plan.currency, locale)}</strong></p>}
                  {selectedGoal?.due && selectedGoalResult.gap <= 0n && selectedGoalResult.eta && selectedGoalResult.remaining > 0n && <p className="sr-goal-on-track">{t.onTrack}</p>}
                  {selectedGoal?.kind === 'emergency' && plan.shared && <p className="sr-goal-note">{t.shared}</p>}
                </article>
              )}
            </div>
          ) : (
            <div className="sr-empty-goals"><span>{t.noGoals}</span><button type="button" className="sr-outline-button" data-action="goals" onClick={() => onAction('goals')}><Plus size={16} weight="bold" aria-hidden="true" />{t.manageGoals}</button></div>
          )}
        </section>

        <footer className="sr-footer">
          <div className="sr-footer-brand">
            <img src={`${import.meta.env.BASE_URL}icon.svg`} alt=""/>
            <span>
              <strong>SaveRail</strong>
              <small lang="en" className="sr-signature">
                Made by <a href="https://www.ycojuc.dev/" target="_blank" rel="noopener noreferrer">Yediel Cojuc</a> · Z3ld0 · {today.slice(0, 4)}
              </small>
            </span>
          </div>
          <div className="sr-footer-actions">
            <button type="button" data-action="backup" className="sr-backup" aria-haspopup="dialog" onClick={() => onAction('backup')}>
              <LockKey size={16} aria-hidden="true"/>{label('backup')}
            </button>
            <button type="button" data-action="clear" onClick={() => onAction('clear')}><Trash size={16} aria-hidden="true" />{t.clear}</button>
            <button type="button" data-action="demo" onClick={() => onAction('demo')}><Wallet size={16} aria-hidden="true" />{t.loadDemo}</button>
          </div>
        </footer>
      </div>
    </main>
  )
}
