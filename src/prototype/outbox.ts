// outbox.ts — deliveries recorded without a connection.
//
// A driver can confirm a delivery in a basement with no signal: the delivery
// is kept on the phone (with the signature name, notes, cash, empties, returns
// and the real time) and sent as soon as the device is back online. Replaying is safe — the server
// answers WRONG_STAGE for an order that's already delivered, which we treat
// as done.

import api from '../api.ts'
import { mzApp, toast } from './runtime.ts'
import { t, tn } from '../i18n.ts'
import { returnsOf } from './returns.ts'
import type { ReturnDraft } from './returns.ts'

const KEY = 'mz_outbox'

export interface QueuedDelivery {
  apiId: string
  code: string
  signedByName?: string
  notes?: string
  /** Cash collected at the door (euros). */
  cash?: number
  /** Empty crates/kegs the shop gave back, by product id. */
  empties?: Record<string, number | string>
  /** Goods the shop gave back, by SKU. */
  returns?: ReturnDraft
  at: string
  /** Who recorded it (email): only that person's sign-in sends it, so the cash and
   *  the delivery are never booked to whoever uses the phone next. */
  by?: string
}

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())
export function onOutboxChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }

export function queued(): QueuedDelivery[] {
  try { return JSON.parse(localStorage.getItem(KEY) || '[]') } catch { return [] }
}
function save(list: QueuedDelivery[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* storage full/blocked */ }
  emit()
}
const signedIn = () => (mzApp.current?.user?.email as string | undefined) || undefined
export function queueDelivery(d: QueuedDelivery) {
  save([...queued().filter((q) => q.apiId !== d.apiId), { by: signedIn(), ...d }])
}

/** Worth trying again later: no connection, the server or a gateway down, too many
 *  requests, or signed out (the same person signs in again). Anything else is a
 *  real answer about this delivery. */
const retryLater = (ex: { status?: unknown } | null | undefined) => {
  const s = ex?.status
  return typeof s !== 'number' || s === 0 || s === 401 || s === 408 || s === 429 || s >= 500
}
export function clearOutbox() { save([]) }

/** Orders with a queued delivery show as delivered until the server confirms.
 *  `version` (from useOutboxVersion) makes the caller recompute when the queue changes. */
export function withOutbox<T>(orders: T[], version = 0): T[] {
  void version
  const ids = new Set(queued().map((q) => q.apiId))
  if (!ids.size) return orders
  return orders.map((o) => {
    const r = o as T & { apiId?: string; stage?: string }
    return r.apiId && ids.has(r.apiId) && r.stage === 'delivery' ? { ...r, stage: 'delivered', pendingSync: true } : o
  })
}

const emptiesOf = (e?: Record<string, number | string>) => {
  const out = Object.fromEntries(Object.entries(e || {}).map(([k, v]) => [k, Math.round(Number(v) || 0)] as const).filter(([, v]) => v > 0))
  return Object.keys(out).length ? out : undefined
}

let flushing = false
export async function flushOutbox() {
  if (flushing || !api.token) return
  const items = queued()
  if (!items.length) return
  flushing = true
  let synced = 0
  try {
    for (const d of items) {
      if (d.by && d.by !== signedIn()) continue // someone else's delivery: it waits for them
      try {
        await api.post(`/orders/${d.apiId}/deliver`, { signedByName: d.signedByName || 'Signed on delivery', notes: d.notes || undefined, cashCollected: d.cash || undefined, emptiesReturned: emptiesOf(d.empties), returns: returnsOf(d.returns), deliveredAt: d.at })
        synced++
      } catch (ex) {
        if (ex?.code === 'WRONG_STAGE') synced++ // already delivered (an earlier sync got through)
        else if (retryLater(ex)) break // keep it, and the rest, for the next try
        else toast(t("{code} couldn't be synced: {reason}", { code: d.code, reason: t(ex?.message || 'error') }), { kind: 'danger', ttl: 9000 })
      }
      save(queued().filter((q) => q.apiId !== d.apiId))
    }
  } finally { flushing = false }
  if (synced) {
    toast(tn(synced, '1 offline delivery synced', '{n} offline deliveries synced'), { kind: 'ok' })
    mzApp.current?.reload?.()
  }
}

/** Retry when the connection returns, on launch, and every 30 s while anything is waiting. */
export function startOutbox() {
  window.addEventListener('online', () => { flushOutbox() })
  setInterval(() => { if (queued().length && navigator.onLine !== false) flushOutbox() }, 30000)
  setTimeout(() => flushOutbox(), 1500)
}
