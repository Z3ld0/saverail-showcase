export type Locale = 'en-CA' | 'es-MX' | 'fr-CA'
export type Frequency = 'monthly' | 'twice' | 'biweekly' | 'weekly'
export type Goal = {
  id: string
  kind: 'starter' | 'emergency' | 'custom'
  name: string
  target: bigint
  assigned: bigint
  due: string
}
export type Schedule = { next: string; frequency: Frequency; day1: number; day2: number }
export type Scenario = { percent: number; pauseUntil: string; boostFrom: string; boost: bigint }
export type Plan = {
  currency: string
  income: bigint
  essentials: bigint
  other: bigint
  reserve: bigint
  unassigned: bigint
  months: number
  shared: boolean
  schedule: Schedule
  goals: Goal[]
  scenarios: Scenario[]
}
export type ReplanStrategy = 'move' | 'spread' | 'reduce'
export type Revision = {
  original: Plan
  originalActive: number
  originalDemo: boolean
  goalId: string
  strategy: ReplanStrategy
  active: number
  until: string
}
export type GoalResult = {
  id: string
  target: bigint
  funded: bigint
  remaining: bigint
  perPay: bigint
  eta: string | null
  gap: bigint
}
export type Payday = { date: string; amount: bigint; free: bigint }
export type Result = {
  surplus: bigint
  beforeReserve: bigint
  available: bigint
  amount: bigint
  free: bigint
  goals: GoalResult[]
  calendar: Payday[]
}
export type Action = 'plan' | 'goals' | 'scenario' | 'currency' | 'export' | 'help' | 'install' | 'clear' | 'demo' | 'contribution' | 'history' | 'backup' | 'replan'
export type DashboardProps = {
  locale: Locale
  today: string
  plan: Plan
  results: Result[]
  active: number
  demo: boolean
  month: string
  onMonth: (month: string) => void
  onLanguage: (locale: Locale) => void
  onScenario: (index: number) => void
  onAction: (action: Action, scenarioIndex?: number, payday?: string) => void
}
