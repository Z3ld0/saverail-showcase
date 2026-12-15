import type { Goal, Locale, Plan } from './model'
import catalog from './iso4217.json'

export const locales: Locale[] = ['en-CA', 'es-MX', 'fr-CA']
export const popular = ['CAD', 'USD', 'MXN', 'EUR']
export const codes = Object.keys(catalog.minorUnits)
export const catalogDate = catalog.published
export function digits(code: string): number {
  const d = catalog.minorUnits[code as keyof typeof catalog.minorUnits]
  if (typeof d !== 'number') throw new RangeError('ISO 4217')
  return d
}
export function currencyName(code: string, locale: Locale) {
  return catalog.names[locale][code as keyof typeof catalog.minorUnits]
}
export function detect(languages: readonly string[]) {
  for (const language of languages) {
    const locale = locales.find(l => l.startsWith(language.split('-')[0].toLowerCase() + '-'))
    if (locale) return locale
  }
  return locales[0]
}
export function goalName(goal: Goal, locale: Locale) {
  const labels = {
    starter: ['Starter cushion', 'Colchón inicial', 'Coussin de départ'],
    emergency: ['Emergency fund', 'Fondo de emergencia', 'Fonds d’urgence'],
    custom: ['Trip to Montréal', 'Viaje a Montreal', 'Voyage à Montréal'],
  }
  return goal.kind === 'custom' && goal.name ? goal.name : labels[goal.kind][locales.indexOf(locale)]
}

export function decimal(v: bigint, scale: number) {
  const text = (v < 0n ? -v : v).toString().padStart(scale + 1, '0')
  return (v < 0n ? '-' : '') + (scale ? text.slice(0, -scale) + '.' + text.slice(-scale) : text)
}
export function inputAmount(v: bigint, currency: string, locale: Locale) {
  const raw = decimal(v, digits(currency)).replace(/\.0+$/, '')
  return locale === 'fr-CA' ? raw.replace('.', ',') : raw
}

// Format the integer part as BigInt, then insert the exact minor units. Never cast a balance to Number.
export function money(v: bigint, currency: string, locale: Locale, mode: 'symbol'|'code'|'both' = 'both') {
  const places = digits(currency)
  const raw = decimal(v < 0n ? -v : v, places)
  const [whole, fraction] = raw.split('.')
  const display = mode === 'code' ? 'code' : 'narrowSymbol'
  const formatter = new Intl.NumberFormat(locale, {
    style: 'currency', currency, currencyDisplay: display,
    minimumFractionDigits: places, maximumFractionDigits: places,
  })
  const parts = formatter.formatToParts(BigInt(whole))
  const symbol = parts.find(p => p.type === 'currency')?.value
  const formatted = parts.map(p => p.type === 'fraction' ? fraction : p.value).join('')
  return (v < 0n ? '−' : '') + formatted +
    (mode === 'both' && symbol !== currency && symbol !== '€' ? '\u00a0' + currency : '')
}

// Grouping must match the chosen locale. Exchange rates deliberately accept no grouping.
function parts(text: string, locale: Locale, groups: boolean) {
  const fr = locale === 'fr-CA'
  const pieces = text.trim().split(fr ? ',' : '.')
  if (pieces.length > 2 || (pieces.length === 2 && !/^\d+$/.test(pieces[1]))) return null
  const grouped = fr ? /^\d{1,3}(?:[ \u00a0\u202f]\d{3})+$/ : /^\d{1,3}(?:,\d{3})+$/
  if (!/^\d+$/.test(pieces[0]) && !(groups && grouped.test(pieces[0]))) return null
  return [pieces[0].replace(/[ ,\u00a0\u202f]/g, ''), pieces[1] ?? '']
}
export function parseAmount(text: string, currency: string, locale: Locale): bigint | null {
  const fields = parts(text, locale, true)
  const places = digits(currency)
  if (!fields || fields[1].length > places) return null
  return BigInt(fields[0] + fields[1].padEnd(places, '0'))
}
export function rateRatio(text: string, locale: Locale) {
  const fields = parts(text, locale, false)
  if (!fields) return null
  const numerator = BigInt(fields.join(''))
  return numerator > 0n ? { numerator, denominator: 10n ** BigInt(fields[1].length) } : null
}
export function convertPlan(plan: Plan, currency: string, ratio: NonNullable<ReturnType<typeof rateRatio>>): Plan {
  const num = ratio.numerator * 10n ** BigInt(digits(currency))
  const den = ratio.denominator * 10n ** BigInt(digits(plan.currency))
  const convert = (x: bigint) => (x * num + den / 2n) / den
  return {
    ...plan, currency, income: convert(plan.income), essentials: convert(plan.essentials),
    other: convert(plan.other), reserve: convert(plan.reserve), unassigned: convert(plan.unassigned),
    goals: plan.goals.map(g => ({ ...g, assigned: convert(g.assigned), target: convert(g.target) })),
    scenarios: plan.scenarios.map(s => ({ ...s, boost: convert(s.boost) })),
  }
}
