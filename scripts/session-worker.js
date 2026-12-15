// A one-use handoff during a user-requested update. No financial data in Cache Storage,
// IndexedDB, history, request URLs, or the network. A stopped worker forgets this map.
const handoffs = new Map()
self.addEventListener('message', event => {
  const { type, key, state } = event.data || {}
  const port = event.ports[0]
  if (!port || !event.source?.url?.startsWith(self.registration.scope) || !key) return
  if (type === 'HOLD_PLAN') {
    handoffs.set(key, state)
    port.postMessage(true)
  }
  if (type === 'TAKE_PLAN') {
    const plan = handoffs.get(key)
    handoffs.delete(key)
    port.postMessage(plan)
  }
})
