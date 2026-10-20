// error-report.ts — sends the app's own crashes to the server (POST /errors →
// backend/src/errors.ts), where whoever runs it gets an email. Uncaught errors,
// rejected promises and screens the ErrorBoundary caught. The same error is
// sent once per 5 minutes from one device; reporting never throws.

import api from '../api.ts'

const SAME_ERROR_MS = 5 * 60 * 1000
const recent = new Map<string, number>()

/** Which build this is: the hash in the main bundle's name (index-BcPwydKO.js); "dev" when run from source. */
export function appVersion(): string {
  try {
    const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="index-"]')
    const m = s && /index-([A-Za-z0-9_-]+)\.js/.exec(s.src)
    return m ? m[1] : 'dev'
  } catch { return 'dev' }
}

/** Errors that say nothing about the app: an extension, a cancelled request, a cross-origin script. */
export function ignorable(message: string): boolean {
  return !message
    || /^Script error\.?$/.test(message)
    || /ResizeObserver loop/.test(message)
    || /AbortError|The user aborted a request/.test(message)
    || /cannot reach API|NetworkError|Failed to fetch|Load failed/.test(message)
}

export function reportError(error: unknown, where?: string, now = Date.now()): boolean {
  try {
    const e = error instanceof Error ? error : new Error(typeof error === 'string' ? error : JSON.stringify(error ?? 'Unknown error'))
    const message = String(e.message || e.name || 'Unknown error').slice(0, 500)
    if (ignorable(message)) return false
    const key = `${message}|${String(e.stack || '').split('\n')[1] || ''}`
    const last = recent.get(key)
    if (last && now - last < SAME_ERROR_MS) return false
    recent.set(key, now)
    const path = where || (typeof location === 'undefined' ? '' : location.pathname + location.hash)
    void api.reportError({ message, stack: String(e.stack || '').slice(0, 4000), path, version: appVersion() })
    return true
  } catch { return false }
}

/** Listens for uncaught errors and rejected promises (main.tsx). */
export function startErrorReporting() {
  if (typeof window === 'undefined') return
  window.addEventListener('error', (ev) => { reportError(ev.error ?? ev.message) })
  window.addEventListener('unhandledrejection', (ev) => { reportError(ev.reason) })
}

/** Forget what was sent (tests). */
export function resetErrorReports() { recent.clear() }
