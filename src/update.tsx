import { useState, useSyncExternalStore } from 'react'
import { ArrowsClockwise } from '@phosphor-icons/react'
import { applyUpdate, hasUpdate, subscribeUpdate } from './pwa'
import type { Plan, Locale, Revision } from './model'
import type { Receipt } from './currency'
import type { Translate } from './labels'

export type Session = {
  plan: Plan; locale: Locale; demo: boolean; active: number; month: string; receipt?: Receipt
  revision?: Revision
  previousBudget?: Plan
}

function transfer(type: 'HOLD_PLAN'|'TAKE_PLAN', key: string, state?: Session) {
  return new Promise<Session | boolean | undefined>((resolve, reject) => {
    const worker = navigator.serviceWorker?.controller
    if (!worker || worker.scriptURL !== new URL(import.meta.env.BASE_URL + 'sw.js', location.origin).href) {
      reject(new Error('Missing SaveRail controller'))
      return
    }
    const channel = new MessageChannel()
    channel.port1.onmessage = event => {
      channel.port1.close()
      resolve(event.data)
    }
    channel.port1.onmessageerror = reject
    worker.postMessage({type, key, state}, [channel.port2])
  })
}

export async function restore(): Promise<Session | null | undefined> {
  const key = history.state?.saverailUpdate
  if (!key) return undefined
  const otherState = {...history.state}
  delete otherState.saverailUpdate
  history.replaceState(otherState, '')
  const session = await transfer('TAKE_PLAN', key).catch(() => null)
  return session && typeof session === 'object' ? session : null
}

export function UpdateNotice({session, t}: {session: Session; t: Translate}) {
  const available = useSyncExternalStore(subscribeUpdate, hasUpdate)
  const [status, setStatus] = useState<'update'|'updating'|'retry'>('update')
  if (!available && status === 'update') return null
  async function reload() {
    setStatus('updating')
    try {
      await applyUpdate()
      const key = crypto.randomUUID()
      await transfer('HOLD_PLAN', key, session)
      history.replaceState({...history.state, saverailUpdate:key}, '')
      location.reload()
    } catch {
      setStatus('retry')
    }
  }
  return <aside className="update" role="status">
    <ArrowsClockwise size={20}/><span>{t(status)}</span>
    <button disabled={status === 'updating'} onClick={reload} data-reload>{t('reload')}</button>
  </aside>
}
