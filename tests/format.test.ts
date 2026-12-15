import { describe, expect, it } from 'vitest'
import { codes, convertPlan, currencyName, decimal, detect, digits, inputAmount, locales, money, parseAmount, rateRatio } from '../src/format'
import { createPlan } from '../src/plans'
import { asCsv } from '../src/export'

describe('SIX and exact amounts', () => {
  it('keeps active tender with localized names, no metals, funds, tests or obsolete codes', () => {
    expect(codes).toHaveLength(155)
    for (const code of ['XAU','XAG','XPT','XPD','XDR','XXX','XTS','USN','XAD','BGN','ANG','CLF']) {
      expect(codes).not.toContain(code)
    }
    for (const code of ['XCG','ZWG','XAF','EUR','SLE']) expect(codes).toContain(code)
    for (const code of codes) for (const locale of locales) {
      expect(currencyName(code, locale)).not.toBe(code)
      const amount = 98765432109876543210987654321n
      expect(parseAmount(inputAmount(amount, code, locale), code, locale)).toBe(amount)
      expect(money(amount,code,locale,'code')).toContain(code)
    }
  })
  it('uses the first supported language then falls back to en-CA', () => {
    expect(detect(['de','fr-FR','es-ES'])).toBe('fr-CA')
    expect(detect(['es'])).toBe('es-MX')
    expect(detect(['de-DE'])).toBe('en-CA')
  })
  it('validates local grouping, exact precision and ambiguous inputs', () => {
    expect(['CAD','USD','MXN','EUR','JPY','CLP','KWD'].map(digits)).toEqual([2,2,2,2,0,0,3])
    expect(parseAmount('30,000.25','CAD','en-CA')).toBe(3000025n)
    expect(parseAmount('30 000,250','KWD','fr-CA')).toBe(30000250n)
    expect(parseAmount('30 000,25','EUR','fr-CA')).toBe(3000025n)
    expect(parseAmount('30,000','JPY','es-MX')).toBe(30000n)
    expect(parseAmount('1.2','JPY','en-CA')).toBeNull()
    expect(parseAmount('1.0000','KWD','es-MX')).toBeNull()
    expect(parseAmount('123.45','EUR','fr-CA')).toBeNull()
    for (const value of ['30,10','1.234,00','1e3','-5','2 CAD','12..5','10,00,000','']) {
      expect(parseAmount(value,'CAD','es-MX')).toBeNull()
    }
    expect(money(123456789012345678901n,'CAD','en-CA')).toContain('1,234,567,890,123,456,789.01')
    expect(money(-1n,'KWD','fr-CA')).toContain('−0,001')
  })
  it('converts every monetary input once using a positive explicit rate and target precision', () => {
    expect(rateRatio('1,234','en-CA')).toBeNull()
    expect(rateRatio('0','fr-CA')).toBeNull()
    const plan = createPlan('CAD','2026-02-01',true)
    plan.scenarios[1].boost = 101n
    plan.unassigned = 125n
    const result = convertPlan(plan,'KWD',rateRatio('0,125','fr-CA')!)
    expect(result.income).toBe(3750000n)
    expect(result.essentials).toBe(2250000n)
    expect(result.unassigned).toBe(156n)
    expect(result.scenarios[1].boost).toBe(126n)
    expect(result.goals[0].assigned).toBe(375000n)
    expect(result.goals[0].target).toBe(625000n)
    expect(result.schedule).toEqual(plan.schedule)
    expect(plan.currency).toBe('CAD')
    expect(decimal(-5n,3)).toBe('-0.005')
  })
})

it('exports interoperable calendar amounts', () => {
  const rows = [{date:'2028-02-29',amount:123456n,free:200n},{date:'2028-03-14',amount:0n,free:-300n}]
  for (const locale of locales) {
    const csv = asCsv(rows,'KWD',locale)
    expect(csv).toContain('2028-02-29,KWD,123.456,0.200\r\n')
    expect(csv).toContain('2028-03-14,KWD,0.000,-0.300')
  }
})
