import { useLayoutEffect, useRef, useState, type ReactNode, type FormEvent } from 'react'
import { X } from '@phosphor-icons/react'
import type { Locale, Plan } from './model'
import { digits, inputAmount, parseAmount } from './format'
import type { Translate } from './labels'

export type Context = { t: Translate; locale: Locale; plan: Plan; today: string; close: () => void }
export type Editor = Context & { save: (plan: Plan) => void }

export function Dialog({ title, t, close, children }: Pick<Context,'t'|'close'> & {title: string; children: ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])
  return <dialog ref={dialog} aria-labelledby="sr-title" className="sheet" onCancel={close}>
    <header><h2 id="sr-title">{title}</h2>
      <button type="button" className="quiet icon" onClick={close} aria-label={t('close')}><X size={21}/></button>
    </header>
    <div className="sheet-body">{children}</div>
  </dialog>
}

class Invalid extends Error {
  field: string
  constructor(field: string, message: string) {
    super(message)
    this.field = field
  }
}
export class Fields {
  data: FormData
  context: Context
  constructor(form: HTMLFormElement, context: Context) {
    this.data = new FormData(form)
    this.context = context
  }
  raw(key: string) { return String(this.data.get(key) ?? '').trim() }
  fail(key: string, message: string): never { throw new Invalid(key, message) }
  text(key: string) { return this.raw(key) || this.fail(key, this.context.t('invalidText')) }
  amount(key: string) {
    const { t, locale, plan: { currency } } = this.context
    const amount = parseAmount(this.raw(key), currency, locale)
    if (amount === null) {
      const example = inputAmount(123n * 10n ** BigInt(digits(currency)) + (digits(currency) ? 1n : 0n), currency, locale)
      this.fail(key, t('invalidAmount') + ' ' + example + ' ' + currency)
    }
    return amount
  }
  date(key: string, optional = true) {
    const v = this.raw(key)
    if (optional && !v) return ''
    if (!/^\d{4}-\d\d-\d\d$/.test(v) || !Number.isFinite(Date.parse(v)) ||
        new Date(v).toISOString().slice(0, 10) !== v || v.startsWith('0000')) {
      this.fail(key, this.context.t('invalidDate'))
    }
    return v
  }
}

export function Form({ context, children, submit, actions }: {
  context: Context; children: ReactNode; submit: (fields: Fields, submitter: string) => void; actions?: ReactNode
}) {
  const [issue, setIssue] = useState('')
  const clear = (form: HTMLFormElement) => {
    form.querySelectorAll('[aria-invalid]').forEach(el => {
      el.removeAttribute('aria-invalid')
      el.removeAttribute('aria-describedby')
    })
    setIssue('')
  }
  function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    clear(form)
    try {
      submit(new Fields(form, context), (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? '')
    } catch (err) {
      if (!(err instanceof Invalid)) throw err
      const field = form.elements.namedItem(err.field)
      if (field instanceof HTMLElement) {
        field.setAttribute('aria-invalid', 'true')
        field.setAttribute('aria-describedby', 'issue')
        field.focus()
      }
      setIssue(err.message)
    }
  }
  return <form noValidate autoComplete="off" onSubmit={handle} onInput={e => issue && clear(e.currentTarget)}>
    {children}
    <footer>
      {issue && <p id="issue" role="alert">{issue}</p>}
      <div className="buttons">
        {actions ?? <><button type="button" className="quiet" onClick={context.close}>{context.t('cancel')}</button>
          <button className="primary" type="submit">{context.t('save')}</button></>}
      </div>
    </footer>
  </form>
}

export function Amount({ ctx, name, label, value }: { ctx: Context; name: string; label: string; value: bigint }) {
  return <label>{label}<span className="amount-field">
    <input type="text" name={name} inputMode="decimal" spellCheck={false}
      defaultValue={inputAmount(value, ctx.plan.currency, ctx.locale)} />
    <span>{ctx.plan.currency}</span>
  </span></label>
}

export function Day({ name, label, value = '', min, max = '9999-12-31' }: {
  name: string; label: string; value?: string; min?: string; max?: string
}) {
  return <label>{label}<input name={name} type="date" defaultValue={value} min={min} max={max}/></label>
}
