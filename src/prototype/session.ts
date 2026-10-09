// session.ts — turns the signed-in API identity (GET /me) into the user object
// the portals render, so a saved token can restore the session on launch.

import api from '../api.ts'

/** Demo helpers (one-click accounts, offline fallback, a live tour account). Off with VITE_DEMO=0;
 *  the product tour then runs on the built-in sample data. */
export const DEMO_MODE: boolean = import.meta.env?.VITE_DEMO !== '0'

export async function sessionUser() {
  const me = await api.me();
  const email = me.user?.email || "";
  const w = me.workspace || {};
  // The workspace's country: which VAT rates products may carry, what the tax id is called.
  const base = { live: true, email, role: me.role, permissions: me.permissions || [], company: w.name || "", companyAddress: w.address || "",
    push: me.push || [], country: w.country || "XK", vatRates: w.vatRates || [0, 8, 18], standardVat: w.standardVat ?? 18, taxIdLabel: w.taxIdLabel || "NUI" };
  if (me.memberType === "client_user") {
    let biz = me.business ? { ...me.business } : null;
    try {
      const full = (await api.businesses()).find(b => b.id === me.business?.id);
      if (full) biz = full;
    } catch { /* keep the summary from /me */ }
    return { ...base, type: "client", biz: biz || { id: me.business?.id, name: me.business?.name || "Client", color: "#A8552B" } };
  }
  if (me.memberType === "employee") {
    return { ...base, type: "staff", emp: { name: me.user.name, email: me.user.email, role: me.role } };
  }
  return { ...base, type: "owner", name: me.user.name, company: me.workspace?.name || "Workspace" };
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
  try {
    localStorage.removeItem(USER_KEY)
    Object.keys(localStorage).filter(k => k.startsWith(CACHE_PREFIX)).forEach(k => localStorage.removeItem(k))
  } catch { /* storage blocked */ }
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
