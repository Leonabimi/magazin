// outbox.ts — deliveries recorded without a connection.
//
// A driver can confirm a delivery in a basement with no signal: the delivery
// is kept on the phone (with the signature name, notes, cash, empties, returns
// and the real time) and sent as soon as the device is back online. Sending the
// same delivery again is safe: the server accepts the driver's own delivery
// with the same time once more and changes nothing.
//
// A delivery the server refuses for good (someone else delivered or cancelled
// the order: WRONG_STAGE, or any other 4xx) is never thrown away: it moves to
// the "couldn't be sent" list on the phone (`unsent()`), with the reason, so the
// cash, returns and empties it held reach Finance. The banner shows that list
// (app-chrome.tsx) until the driver marks each one done.
//
// A phone whose storage is full makes room by dropping its copies of server data
// (session.ts → keepOnDevice). If the delivery still doesn't fit, queueDelivery
// answers false and the driver is told it was not saved: never "saved" when it wasn't.

import api from '../api.ts'
import { mzApp, toast } from './runtime.ts'
import { t, tn } from '../i18n.ts'
import { eur } from './format.ts'
import { returnsOf } from './returns.ts'
import { keepOnDevice } from './session.ts'
import type { ReturnDraft } from './returns.ts'

const KEY = 'mz_outbox'
const UNSENT_KEY = 'mz_outbox_unsent'

export interface QueuedDelivery {
  apiId: string
  code: string
  /** The shop, and product names by SKU or product id, for the "couldn't be sent" list. */
  shop?: string
  names?: Record<string, string>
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

/** A delivery the server refused: what it said (for WRONG_STAGE, where the order is now) and when. */
export interface UnsentDelivery extends QueuedDelivery {
  error: { status?: number; code?: string; message?: string; stage?: string }
  refusedAt: string
}

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())
export function onOutboxChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }

const read = <T>(key: string): T[] => { try { return JSON.parse(localStorage.getItem(key) || '[]') } catch { return [] } }
const write = (key: string, list: unknown[]): boolean => {
  const kept = keepOnDevice(key, list)
  emit()
  return kept
}
export const queued = (): QueuedDelivery[] => read<QueuedDelivery>(KEY)
const save = (list: QueuedDelivery[]) => write(KEY, list)
const signedIn = () => (mzApp.current?.user?.email as string | undefined) || undefined
/** False when the phone could not keep it (storage full): the delivery was not saved. */
export function queueDelivery(d: QueuedDelivery): boolean {
  return save([...queued().filter((q) => q.apiId !== d.apiId), { by: signedIn(), ...d }])
}

/** Deliveries the server refused, oldest first; they stay until the driver marks them done. */
export const unsent = (): UnsentDelivery[] => read<UnsentDelivery>(UNSENT_KEY)
const same = (a: QueuedDelivery, b: QueuedDelivery) => a.apiId === b.apiId && a.at === b.at
/** The driver has handed over what it held: off the list. */
export function dismissUnsent(d: QueuedDelivery) { write(UNSENT_KEY, unsent().filter((u) => !same(u, d))) }

/** Why the server refused it, in the reader's language. */
export function whyUnsent(u: Pick<UnsentDelivery, 'code' | 'error'>): string {
  const e = u.error || {}
  if (e.code === 'WRONG_STAGE') {
    if (e.stage === 'cancelled') return t('{code} was cancelled.', { code: u.code })
    if (e.stage === 'delivered') return t('{code} was already delivered by someone else.', { code: u.code })
    return t('{code} has already moved on.', { code: u.code })
  }
  return t("{code} couldn't be synced: {reason}", { code: u.code, reason: t(e.message || 'error') })
}

/**
 * The server said no for good: keep the delivery in the "couldn't be sent" list
 * and tell the driver, naming the order and the cash they hold. False when the
 * phone could not keep it in the list (storage full); the driver is told that too.
 */
export function keepUnsent(d: QueuedDelivery, ex: { status?: unknown; code?: unknown; message?: unknown; details?: unknown } | null | undefined): boolean {
  const details = (ex?.details || {}) as { stage?: unknown }
  const u: UnsentDelivery = {
    ...d,
    error: {
      status: typeof ex?.status === 'number' ? ex.status : undefined,
      code: typeof ex?.code === 'string' ? ex.code : undefined,
      message: typeof ex?.message === 'string' ? ex.message : undefined,
      stage: typeof details.stage === 'string' ? details.stage : undefined,
    },
    refusedAt: new Date().toISOString(),
  }
  const kept = write(UNSENT_KEY, [...unsent().filter((x) => !same(x, d)), u])
  const cash = Number(d.cash) || 0
  const msg = cash > 0 ? `${whyUnsent(u)} ${t("The {amount} you collected wasn't recorded: hand it to Finance.", { amount: eur(cash) })}` : whyUnsent(u)
  toast(kept ? msg : `${msg} ${t("This phone's storage is full, so it isn't kept in the list: write it down.")}`, { kind: 'danger', ttl: 15000 })
  return kept
}

/** Worth trying again later: no connection, the server or a gateway down, too many
 *  requests, or signed out (the same person signs in again). Anything else is a
 *  real answer about this delivery. */
const retryLater = (ex: { status?: unknown } | null | undefined) => {
  const s = ex?.status
  return typeof s !== 'number' || s === 0 || s === 401 || s === 408 || s === 429 || s >= 500
}
export function clearOutbox() { save([]); write(UNSENT_KEY, []) }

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
  let synced = 0, left = 0
  try {
    for (const d of items) {
      if (d.by && d.by !== signedIn()) continue // someone else's delivery: it waits for them
      try {
        await api.post(`/orders/${d.apiId}/deliver`, { signedByName: d.signedByName || 'Signed on delivery', notes: d.notes || undefined, cashCollected: d.cash || undefined, emptiesReturned: emptiesOf(d.empties), returns: returnsOf(d.returns), deliveredAt: d.at })
        synced++
      } catch (ex) {
        if (retryLater(ex)) break // keep it, and the rest, for the next try
        if (!keepUnsent(d, ex)) continue // refused for good, but the list is full: it stays queued, never dropped
      }
      left++
      save(queued().filter((q) => q.apiId !== d.apiId))
    }
  } finally { flushing = false }
  if (synced) toast(tn(synced, '1 offline delivery synced', '{n} offline deliveries synced'), { kind: 'ok' })
  if (left) mzApp.current?.reload?.()
}

/** Retry when the connection returns, on launch, and every 30 s while anything is waiting. */
export function startOutbox() {
  window.addEventListener('online', () => { flushOutbox() })
  setInterval(() => { if (queued().length && navigator.onLine !== false) flushOutbox() }, 30000)
  setTimeout(() => flushOutbox(), 1500)
}
