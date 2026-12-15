import { useSyncExternalStore } from 'react'
import type { Context } from './dialog'
import { money } from './format'
import { canInstall, install, subscribeInstall } from './pwa'
import type { Result } from './model'

export function Help({ctx, result}: {ctx: Context; result: Result}) {
  const {t, locale, plan} = ctx
  return <>
    <p>{t('math')}</p>
    <dl>{([['before',result.beforeReserve],['available',result.available],['freeSavings',plan.unassigned],['released',result.surplus]] as const)
      .map(([label,value]) => <div key={label}><dt>{t(label)}</dt><dd>{money(value,plan.currency,locale)}</dd></div>)}</dl>
    <p>{t('estimate')}</p>
    <hr/><p>{t('privacy')}</p>
  </>
}

export function Install({ctx, status}: {ctx: Context; status: 'offline'|'prepare'|'unsupported'}) {
  const ready = useSyncExternalStore(subscribeInstall, canInstall)
  return <>
    <p className="install-state" role="status">{ctx.t(status)}</p>
    {ready && <button type="button" className="primary" onClick={() => void install()}>{ctx.t('install')}</button>}
    <h3>iPhone · iPad</h3><p>{ctx.t('ios')}</p>
    <h3>Android</h3><p>{ctx.t('android')}</p>
    <hr/><p>{ctx.t('privacy')}</p>
  </>
}
