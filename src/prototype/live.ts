// live.ts — keeps an open app current and tells people about new work.
//
// While the app is open it asks the server for a short version stamp
// (GET /pulse) every 30 s and reloads only when that changes. Phones pause
// while the app is in the background (battery); the desktop app and browser
// keep checking so a notification can arrive. When a reload
// brings in orders waiting on *this* person (a new order for the manager, a
// pick for the warehouse, a stop for the driver, "on its way" for the shop),
// it says so: a toast, a system notification when the window is in the
// background, and a count on the app icon (desktop app / installed web app).

import api from '../api.ts'
import { haptic } from '../native.ts'
import { isDesktop, isNative } from '../platform.ts'
import { toast } from './runtime.ts'
import type { SessionUser } from './session.ts'
import { t, tn } from '../i18n.ts'

const POLL_MS = 30_000

interface LiveOrder { id: string; stage: string; driver?: string | null; client?: { name?: string } | null; total?: number }

/** The pipeline step this person acts on (mirrors ROLE_THEME in employee-shell). */
const STEP_BY_ROLE: Record<string, string> = { owner: 'pending', manager: 'pending', finance: 'approved', warehouse: 'picking', driver: 'delivery' }

/** Orders waiting on this person's action. Clients act on nothing; their count is "on the way". */
export function needsMe(user: SessionUser | null, orders: LiveOrder[]): LiveOrder[] {
  if (!user?.live) return []
  if (user.type === 'client') return orders.filter(o => o.stage === 'delivery')
  const role = user.type === 'owner' ? 'owner' : user.emp?.role
  const stage = STEP_BY_ROLE[role]
  if (!stage) return []
  // Drivers: their own stops plus ones dispatch hasn't assigned yet.
  const mine = (o: LiveOrder) => role !== 'driver' || !o.driver || o.driver === user.emp?.name
  return orders.filter(o => o.stage === stage && mine(o))
}

const WHAT: Record<string, [one: string, many: string]> = {
  pending: ['New order to approve', '{n} new orders to approve'],
  approved: ['Order ready to invoice', '{n} orders ready to invoice'],
  picking: ['Order ready to pick', '{n} orders ready to pick'],
  delivery: ['New delivery stop', '{n} new delivery stops'],
}

/** Compares the orders before and after a background reload and announces what is new for this person. */
export function announce(user: SessionUser | null, before: LiveOrder[], after: LiveOrder[]) {
  const had = new Set(needsMe(user, before).map(o => o.id))
  const fresh = needsMe(user, after).filter(o => !had.has(o.id))
  if (!fresh.length) return
  let title: string, body: string
  if (user?.type === 'client') {
    title = fresh.length === 1 ? t('Order {code} is on its way', { code: fresh[0].id }) : t('{n} orders are on their way', { n: fresh.length })
    body = t('Track it under Live tracking.')
  } else {
    const [one, many] = WHAT[fresh[0].stage] || ['Order needs you', '{n} orders need you']
    title = tn(fresh.length, one, many)
    body = fresh.slice(0, 3).map(o => `${o.id}${o.client?.name ? ` · ${o.client.name}` : ''}`).join('\n')
  }
  toast(title, { kind: 'info' })
  haptic('tap')
  systemNotify(title, body)
}

/** OS notification, only when the window isn't in front (the toast covers the rest). */
function systemNotify(title: string, body: string) {
  if (!document.hidden && document.hasFocus()) return
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return
  try {
    const n = new Notification(title, { body, tag: 'magazin-work', icon: '/icons/icon-192.png' })
    n.onclick = () => { window.magazinDesktop?.focus?.(); window.focus(); n.close() }
  } catch { /* some platforms only allow notifications from a service worker */ }
}

/** Ask once for notification permission where it makes sense: the desktop app and installed apps. */
export function askForNotifications() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return
  const installed = isDesktop() || window.matchMedia?.('(display-mode: standalone)').matches
  if (installed) Notification.requestPermission().catch(() => {})
}

/** The count on the app icon (desktop Dock/taskbar, installed web app). 0 clears it. */
export function setBadge(count: number) {
  if (isDesktop()) { window.magazinDesktop?.setBadge?.(count); return }
  const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }
  if (count > 0) nav.setAppBadge?.(count).catch(() => {})
  else nav.clearAppBadge?.().catch(() => {})
}

/**
 * Polls /pulse while the app is online (and, on phones, visible); on a change runs
 * `refresh` (which reloads the data). Returns a stop function.
 */
export function startLivePolling(refresh: () => Promise<void>): () => void {
  let last: string | null = null
  let busy = false
  const tick = async () => {
    if (busy || (document.hidden && isNative()) || navigator.onLine === false) return
    busy = true
    try {
      const { v } = await api.pulse()
      if (last !== null && v !== last) await refresh()
      last = v
    } catch { /* offline or signed out — the next tick tries again */ }
    finally { busy = false }
  }
  tick()
  const timer = setInterval(tick, POLL_MS)
  // Coming back to the window: check right away instead of waiting for the next tick.
  const onFocus = () => tick()
  window.addEventListener('focus', onFocus)
  return () => { clearInterval(timer); window.removeEventListener('focus', onFocus) }
}
