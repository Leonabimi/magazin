// van-queue.ts — the driver's van and van sales kept on the phone (van.ts has
// the pricing and the delivery note).
//
// cacheVan keeps the van (GET /van/mine) so the driver can sell without signal.
// sell() sends a sale at once; with no signal, or the server down, it is kept
// on the phone (queuedSales) and sent when the signal is back (flushVanQueue,
// started by startVanQueue). Sending a sale again is safe: its `key` is the
// Idempotency-Key. A sale the server refuses for good (the van was counted, not
// that much left in it) moves to the "couldn't be sent" list with the reason,
// never dropped: the cash it holds must reach Finance.

import api from '../api.ts'
import type { Order, VanLoad, VanPricing, VanSaleInput } from '../api.ts'
import { whyRefused } from './van.ts'
import type { QueuedSale, UnsentSale } from './van.ts'
import { eur } from './format.ts'
import { mzApp, toast } from './runtime.ts'
import { t, tn } from '../i18n.ts'

// Under the cache prefix, so signing out forgets it (session.ts): it holds shops' agreed prices.
const VAN_KEY = 'mz_cache:van'
const QUEUE_KEY = 'mz_van_queue'
const UNSENT_KEY = 'mz_van_unsent'

interface CachedVan { load: VanLoad | null; pricing: VanPricing | null; by?: string; at: string }
const signedIn = () => (mzApp.current?.user?.email as string | undefined) || undefined
const read = <T>(key: string, empty: T): T => { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) as T : empty } catch { return empty } }

const listeners = new Set<() => void>()
const emit = () => listeners.forEach((fn) => fn())
/** Called whenever the queue or the "couldn't be sent" list changes; returns the unsubscribe. */
export function onVanChange(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }
const write = (key: string, v: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* storage full or blocked */ }
  emit()
}

/** Keep the driver's van on the phone, to sell from it without signal. */
export function cacheVan(v: { load: VanLoad | null; pricing: VanPricing | null }) {
  try { localStorage.setItem(VAN_KEY, JSON.stringify({ ...v, by: signedIn(), at: new Date().toISOString() })) } catch { /* storage full or blocked */ }
}
/** The van as last loaded by this person on this phone, or null. */
export function cachedVan(): CachedVan | null {
  const v = read<CachedVan | null>(VAN_KEY, null)
  return v && (!v.by || v.by === signedIn()) ? v : null
}

/** The sales waiting for signal. `version` (bumped by onVanChange) makes a component read them again (the React Compiler would keep the first answer). */
export const queuedSales = (version = 0): QueuedSale[] => { void version; return read<QueuedSale[]>(QUEUE_KEY, []) }
export const unsentSales = (version = 0): UnsentSale[] => { void version; return read<UnsentSale[]>(UNSENT_KEY, []) }
export function queueSale(s: QueuedSale) { write(QUEUE_KEY, [...queuedSales().filter((q) => q.key !== s.key), { by: signedIn(), ...s }]) }
/** The driver handed over what it held: off the list. */
export function dismissUnsentSale(key: string) { write(UNSENT_KEY, unsentSales().filter((u) => u.key !== key)) }
export function clearVanQueue() { write(QUEUE_KEY, []); write(UNSENT_KEY, []) }

const toInput = (s: QueuedSale): VanSaleInput => ({
  loadId: s.loadId, businessId: s.businessId, lines: s.lines, cash: s.cash || undefined,
  emptiesReturned: s.emptiesReturned, signedByName: s.signedByName, notes: s.notes, at: s.at,
})

/** No connection, the server or a gateway down, too many requests, signed out: try again later. */
const retryLater = (ex: unknown) => {
  const s = (ex as { status?: unknown } | null)?.status
  return typeof s !== 'number' || s === 0 || s === 401 || s === 408 || s === 429 || s >= 500
}

function keepUnsent(s: QueuedSale, ex: unknown) {
  const e = (ex || {}) as { status?: unknown; code?: unknown; message?: unknown }
  const u: UnsentSale = {
    ...s,
    error: { status: typeof e.status === 'number' ? e.status : undefined, code: typeof e.code === 'string' ? e.code : undefined, message: typeof e.message === 'string' ? e.message : undefined },
    refusedAt: new Date().toISOString(),
  }
  write(UNSENT_KEY, [...unsentSales().filter((x) => x.key !== s.key), u])
  const cash = Number(s.cash) || 0
  toast(`${t("The sale to {shop} couldn't be sent: {reason}", { shop: s.shopName, reason: whyRefused(u) })}${cash > 0 ? ` ${t('Hand the {amount} you took to Finance.', { amount: eur(cash) })}` : ''}`, { kind: 'danger', ttl: 15000 })
}

export type SellResult = { sent: true; order: Order; invoice: unknown } | { sent: false; sale: QueuedSale }

/**
 * Sell now: sent at once when there is signal; with no signal (or the server
 * down) kept on the phone and sent later. Any other refusal is thrown.
 */
export async function sell(s: QueuedSale): Promise<SellResult> {
  try {
    const r = await api.sellFromVan(toInput(s), s.key)
    return { sent: true, order: r.order, invoice: r.invoice }
  } catch (ex) {
    if (!retryLater(ex)) throw ex
    queueSale(s)
    return { sent: false, sale: s }
  }
}

let flushing = false
/** Send the sales kept on the phone, oldest first; stops at the first that must wait. */
export async function flushVanQueue() {
  if (flushing || !api.token) return
  const items = queuedSales()
  if (!items.length) return
  flushing = true
  let sent = 0
  try {
    for (const s of items) {
      if (s.by && s.by !== signedIn()) continue // someone else's sale: it waits for them
      try { await api.sellFromVan(toInput(s), s.key); sent++ }
      catch (ex) {
        if (retryLater(ex)) break
        keepUnsent(s, ex)
      }
      write(QUEUE_KEY, queuedSales().filter((q) => q.key !== s.key))
    }
  } finally { flushing = false }
  if (sent) {
    toast(tn(sent, '1 van sale sent: its invoice is issued', '{n} van sales sent: their invoices are issued'), { kind: 'ok' })
    mzApp.current?.reload?.()
  }
}

/** Send when the signal returns, on launch, and every 30 s while anything waits. */
export function startVanQueue() {
  window.addEventListener('online', () => { flushVanQueue() })
  setInterval(() => { if (queuedSales().length && navigator.onLine !== false) flushVanQueue() }, 30000)
  setTimeout(() => flushVanQueue(), 2000)
}

