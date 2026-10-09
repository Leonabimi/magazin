// lazy.ts — screens that load on first use, so a phone downloads only the
// part of the app its person uses (a shop never needs the owner's analytics
// or the map library).
//
// - A failed load after a new release (old file names are gone) reloads the
//   page once to pick up the new build.
// - preload() fetches a set of screens in the background after sign-in, so the
//   service worker has them before the connection drops.

import * as React from 'react'

type Loader = () => Promise<Record<string, unknown>>
const RELOADED = 'mz_chunk_reload'

function retrying(load: Loader): Loader {
  return () => load().then(
    (m) => { try { sessionStorage.removeItem(RELOADED) } catch { /* storage unavailable */ } return m },
    (err) => {
      let again = false
      try { again = navigator.onLine !== false && !sessionStorage.getItem(RELOADED); if (again) sessionStorage.setItem(RELOADED, '1') } catch { /* storage unavailable */ }
      if (again) { location.reload(); return new Promise<never>(() => {}) }
      throw err
    },
  )
}

export function lazyScreen<P = any>(load: Loader, name: string): React.ComponentType<P> & { preload: () => Promise<unknown> } {
  const get = retrying(load)
  const C = React.lazy(() => get().then((m) => ({ default: m[name] as React.ComponentType<P> })))
  return Object.assign(C as unknown as React.ComponentType<P>, { preload: () => get().catch(() => {}) })
}

/** Load these screens when the browser is idle. */
export function preload(...screens: { preload: () => Promise<unknown> }[]) {
  const run = () => screens.forEach((s) => s.preload())
  const idle = (window as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback
  if (idle) idle(run, { timeout: 4000 }); else setTimeout(run, 1500)
}
