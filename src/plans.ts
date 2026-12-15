import type { Plan } from './model'
import { digits } from './format'

export function localDay() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export function dateOffset(day: string, days: number) {
  const date = new Date(day + 'T00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
export function monthEnd(month: string) {
  const d = new Date(month + '-01T00:00Z')
  d.setUTCMonth(d.getUTCMonth() + 1, 0)
  return d.toISOString().slice(0, 10)
}
export function afterYear(start: string) {
  const year = Number(start.slice(0, 4)) + 1
  if (year > 9999) return '9999-12-31'
  return dateOffset(String(year) + start.slice(4), -1)
}
export function createPlan(currency: string, today: string, demo: boolean): Plan {
  const scale = 10n ** BigInt(digits(currency))
  const value = (n: number) => demo ? BigInt(n) * scale : 0n
  const next = demo ? (today.slice(-2) <= '15' ? today.slice(0, 8) + '15' : monthEnd(today.slice(0, 7))) : today
  return {
    currency, income: value(30000), essentials: value(18000), other: value(2000),
    reserve: value(2000), unassigned: 0n, months: 3, shared: true,
    schedule: { frequency: demo ? 'twice' : 'biweekly', next, day1: 15, day2: 31 },
    goals: [
      { id: 'starter', name: '', kind: 'starter', target: value(5000), assigned: value(3000), due: '' },
      { id: 'emergency', name: '', kind: 'emergency', target: 0n, assigned: value(6000), due: '' },
      ...(demo ? [{ id: 'trip', name: '', kind: 'custom' as const, target: value(18000), assigned: value(4500), due: dateOffset(today, 300) }] : []),
    ],
    scenarios: [30, 60, 90].map(percent => ({ percent, pauseUntil: '', boostFrom: '', boost: 0n })),
  }
}
