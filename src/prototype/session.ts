// session.ts — turns the signed-in API identity (GET /me) into the user object
// the portals render, so a saved token can restore the session on launch.

import api from '../api.ts'

/** Demo helpers (one-click accounts, offline fallback, guided tour). Off with VITE_DEMO=0. */
export const DEMO_MODE: boolean = import.meta.env?.VITE_DEMO !== '0'

export async function sessionUser() {
  const me = await api.me();
  const email = me.user?.email || "";
  const base = { live: true, email, role: me.role, permissions: me.permissions || [], company: me.workspace?.name || "" };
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
  try { localStorage.setItem(cacheKey(email, kind), JSON.stringify(data)) } catch { /* over quota — skip caching */ }
}
