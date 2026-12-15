import { useState } from 'react'
import { CaretLeft, Check, MagnifyingGlass } from '@phosphor-icons/react'
import { Day, Form, type Context } from './dialog'
import { codes, convertPlan, currencyName, rateRatio, popular, catalogDate, money } from './format'
import type { Plan } from './model'

export type Receipt = { from: string; to: string; rate: string; date: string; source: string }
const clean = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').trim()

export function CurrencyForm({ctx, change, receipt}: {
  ctx: Context; change: (plan: Plan | string, receipt?: Receipt) => void; receipt?: Receipt
}) {
  const { plan, locale, today, t } = ctx
  const [query, setQuery] = useState('')
  const [to, setTo] = useState('')
  const [convert, setConvert] = useState(false)
  const [rate, setRate] = useState('')
  const from = plan.currency
  function choose(code: string) {
    if (code === from) return ctx.close()
    const data = plan.income || plan.essentials || plan.other || plan.reserve || plan.unassigned ||
      plan.goals.some(g => g.assigned || g.target) || plan.scenarios.some(s => s.boost)
    if (data) setTo(code)
    else change({...plan, currency: code})
  }
  if (!to) {
    const matches = codes.filter(code => clean(code + ' ' + currencyName(code, locale)).includes(clean(query)))
      .sort((a,b) => currencyName(a, locale).localeCompare(currencyName(b, locale), locale))
    return <>
      <div className="popular">{popular.map(code =>
        <button key={code} type="button" aria-pressed={code === from} data-code={code} onClick={() => choose(code)}>{code}</button>)}</div>
      <label className="finder"><MagnifyingGlass/><input type="search" aria-label={t('search')} placeholder={t('search')}
        autoComplete="off" value={query} onChange={e=>setQuery(e.target.value)}/></label>
      <div className="choices">
        {matches.map(code => <button type="button" key={code} data-currency={code} onClick={() => choose(code)}>
          <strong>{code}</strong><span>{currencyName(code, locale)}</span>
          {from === code && <Check weight="bold" aria-label={t('currency')}/>}
        </button>)}
        {!matches.length && <p role="status">{t('noCurrency')}</p>}
      </div>
      {receipt && <p>{t('conversionInfo')} · 1 {receipt.from} = {locale === 'fr-CA' ? receipt.rate.replace('.',',') : receipt.rate} {receipt.to} · {receipt.date} · {receipt.source}</p>}
      <p className="source">ISO 4217 · SIX · {catalogDate}</p>
    </>
  }
  const ratio = rateRatio(rate, locale)
  return <>
    <button type="button" className="back" onClick={() => {
      if (convert) setConvert(false)
      else setTo('')
      setRate('')
    }}><CaretLeft/>{t('back')}</button>
    <h3 className="exchange">{from} → {to}</h3>
    {!convert ? <>
      <p>{t('switchHint')}</p>
      <div className="branch">
        <button type="button" className="primary" data-convert onClick={() => setConvert(true)}>{t('conversion')}</button>
        <button type="button" data-new-plan onClick={() => change(to)}>{t('newPlan')}</button>
      </div>
    </> : <Form context={ctx} submit={f => {
      if (!ratio) return f.fail('rate', t('invalidRate'))
      const date = f.date('rateDate', false)
      if (date > today) f.fail('rateDate', t('invalidDate'))
      const source = f.text('source')
      change(convertPlan(plan, to, ratio), {from, to, rate: rate.trim().replace(',','.'), date, source})
    }} actions={<button type="submit" className="primary">{t('conversion')}</button>}>
      <div className="pair">
        <label>{t('rate')} · 1 {from} =<span className="amount-field">
          <input name="rate" inputMode="decimal" value={rate} onChange={e=>setRate(e.target.value)}/><span>{to}</span>
        </span></label>
        <Day name="rateDate" label={t('rateDate')} max={today}/>
      </div>
      <label>{t('source')}<input name="source"/></label>
      {ratio && <p aria-live="polite">{t('income')} · {money(convertPlan(plan,to,ratio).income,to,locale,'code')}</p>}
      <p>{t('rounding')}</p>
    </Form>}
  </>
}
