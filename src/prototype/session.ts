// session.ts — turns the signed-in API identity (GET /me) into the user object
// the portals render, so a saved token can restore the session on launch.

import api from '../api.ts'

/** Demo helpers (one-click accounts, offline fallback, a live tour account). On only with
 *  VITE_DEMO=1 (dev, tests, the demo link), so a build nobody configured is a client build;
 *  the product tour then runs on the built-in sample data. */
export const DEMO_MODE: boolean = import.meta.env?.VITE_DEMO === '1'

/** One-click logins of the Kosovo demo workspace (backend/src/demo-kosovo.ts),
 *  all with DEMO_PASSWORD. The first of each door is pre-filled; the owner also
 *  runs the product tour. `role` is English (shown through t()); for shops it is the tier. */
export const DEMO_PASSWORD = 'Dardania-2026'
const D = '@dardania-demo.com'
export const DEMO_ACCOUNTS: Record<'owner' | 'staff' | 'client', { name: string; email: string; role: string; place?: string }[]> = {
  owner: [{ name: 'Agron Shala', email: `pronari${D}`, role: 'Owner', place: 'Dardania Pije' }],
  staff: [
    { name: 'Arben Krasniqi', email: `menaxheri${D}`, role: 'General Manager' },
    { name: 'Blerta Gashi', email: `financa${D}`, role: 'Finance' },
    { name: 'Driton Hoxha', email: `magazina${D}`, role: 'Warehouse' },
    { name: 'Valon Berisha', email: `shoferi${D}`, role: 'Driver' },
    { name: 'Fatos Morina', email: `shoferi2${D}`, role: 'Driver' },
  ],
  client: [
    { name: 'Market Liria', email: `liria${D}`, role: 'Gold', place: 'Prishtinë' },
    { name: 'Kafe Bar Sheshi', email: `sheshi${D}`, role: 'Silver', place: 'Prishtinë' },
    { name: 'Restorant Te Ura', email: `teura${D}`, role: 'Platinum', place: 'Prizren' },
    { name: 'Market Arbëria', email: `arberia${D}`, role: 'Gold', place: 'Pejë' },
    { name: 'Hotel Bjeshkët', email: `bjeshket${D}`, role: 'Platinum', place: 'Pejë' },
    { name: 'Pizzeria Napoli', email: `napoli${D}`, role: 'Silver', place: 'Gjakovë' },
  ],
}

export async function sessionUser() {
  const me = await api.me();
  const email = me.user?.email || "";
  const w = me.workspace || {};
  // The workspace's country: which VAT rates products may carry, what the tax id is called.
  const base = { live: true, email, role: me.role, permissions: me.permissions || [], company: w.name || "", companyAddress: w.address || "",
    push: me.push || [], operator: me.operator === true, terms: me.terms, billing: me.billing || null, deletion: me.deletion || null, country: w.country || "XK", vatRates: w.vatRates || [0, 8, 18], standardVat: w.standardVat ?? 18, taxIdLabel: w.taxIdLabel || "NUI", timeZone: w.timeZone || "Europe/Belgrade" };
  if (me.memberType === "client_user") {
    let biz = me.business ? { ...me.business } : null;
    try {
      const full = (await api.businesses()).find(b => b.id === me.business?.id);
      if (full) biz = full;
    } catch { /* keep the summary from /me */ }
    return { ...base, type: "client", biz: biz || { id: me.business?.id, name: me.business?.name || "Client", color: "#A8552B" } };
  }
  if (me.memberType === "employee") {
    return { ...base, type: "staff", emp: { id: me.user.id, name: me.user.name, email: me.user.email, role: me.role } };
  }
  return { ...base, type: "owner", name: me.user.name, company: me.workspace?.name || "Workspace" };
}

/** The token in this page's address (?link=…) when a link from an email opened it (screens/set-password.tsx). */
export function linkFromUrl(search: string = typeof location === "undefined" ? "" : location.search): string | null {
  return new URLSearchParams(search).get("link")
}

/** Takes ?link=… out of the address, so a reload or a copied URL doesn't open it again. */
export function clearLinkFromUrl() {
  try {
    const u = new URL(location.href)
    u.searchParams.delete("link")
    history.replaceState(null, "", u.pathname + u.search + u.hash)
  } catch { /* no history API (tests) */ }
}

/** Does this signed-in person hold at least one of these permissions (GET /me →
 *  `permissions`, the grants in backend/src/permissions.ts)? The owner holds all
 *  of them, as on the server. Screens use it to hide what the server would refuse. */
export function can(user: SessionUser | null | undefined, ...perms: string[]): boolean {
  if (!user) return false
  if (user.type === "owner") return true
  const held: unknown = user.permissions
  return Array.isArray(held) && perms.some(p => held.includes(p))
}

// ── On-device session + last-synced data ──────────────────────────────
// The signed-in user and the last data the server sent are kept on the
// device, so the app opens straight into the workspace and still shows the
// last-known orders/route without a connection. Writes still need the server.

const USER_KEY = 'mz_user'
const CACHE_PREFIX = 'mz_cache:'
/** The signed-in user as the portals read it (fields vary by portal). */
export type SessionUser = Record<string, any>

export function saveSession(u: SessionUser | null) {
  try { if (u && u.live) localStorage.setItem(USER_KEY, JSON.stringify({ ...u, tour: false })); else localStorage.removeItem(USER_KEY) } catch { /* storage full or blocked */ }
}
export function loadSession(): SessionUser | null {
  if (!api.token) return null
  try { const raw = localStorage.getItem(USER_KEY); return raw ? JSON.parse(raw) : null } catch { return null }
}
export function clearSession() {
  try { localStorage.removeItem(USER_KEY) } catch { /* storage blocked */ }
  dropCachedData()
}
/** Forgets the copies of server data (the next sync downloads them again), except the kinds in `keep`. */
export function dropCachedData(keep: string[] = []) {
  try {
    Object.keys(localStorage).filter(k => k.startsWith(CACHE_PREFIX) && !keep.some(kind => k.endsWith(`:${kind}`))).forEach(k => localStorage.removeItem(k))
  } catch { /* storage blocked */ }
}
/**
 * Keeps something only this device holds: a delivery or a van sale recorded
 * without signal. When storage is full, the copies of server data make room,
 * the ones an offline driver needs (orders, the van) last: they can be
 * downloaded again, a delivery can't. False when it still doesn't fit, or
 * storage is blocked: the caller must tell the person it was not saved.
 */
export function keepOnDevice(key: string, value: unknown): boolean {
  const text = JSON.stringify(value)
  for (const spare of [null, ['orders', 'van'], []]) {
    if (spare) dropCachedData(spare)
    try { localStorage.setItem(key, text); return true } catch { /* full or blocked */ }
  }
  return false
}
const cacheKey = (email: string, kind: string) => `${CACHE_PREFIX}${email}:${kind}`
export function cacheGet<T>(email: string | undefined, kind: string): T | null {
  if (!email) return null
  try { const raw = localStorage.getItem(cacheKey(email, kind)); return raw ? JSON.parse(raw) : null } catch { return null }
}
export function cachePut(email: string | undefined, kind: string, data: unknown) {
  if (!email) return
  const key = cacheKey(email, kind)
  try { localStorage.setItem(key, JSON.stringify(kind === 'orders' && Array.isArray(data) ? ordersForDevice(data) : data)) }
  catch {
    // Over quota: drop the stale copy rather than show last month's data offline.
    try { localStorage.removeItem(key) } catch { /* storage blocked */ }
  }
}

/**
 * What an offline device needs from the order list: everything still open
 * (the driver's stops, the picking queue) and the most recent closed orders.
 * A year of history would overflow the ~5 MB browser storage.
 */
const RECENT_CLOSED = 300
function ordersForDevice<T extends { stage?: string }>(orders: T[]): T[] {
  const closed = (o: T) => o.stage === 'delivered' || o.stage === 'cancelled'
  if (orders.filter(closed).length <= RECENT_CLOSED) return orders
  const keep = new Set(orders.filter(closed).slice(-RECENT_CLOSED))
  return orders.filter(o => !closed(o) || keep.has(o))
}
