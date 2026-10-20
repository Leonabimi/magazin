// features.ts — which switched parts of the app this server offers (GET /health
// → features; backend/src/features.ts). Off until the server says on, so a
// switched-off part never flashes in; the offline demo has them all off.
//   vanSales   Vans (owner, staff) and My van (driver)
import * as React from 'react'
import api from '../api.ts'
import type { Features } from '../api.ts'

const OFF: Features = { vanSales: false }
let current: Features = OFF
const listeners = new Set<() => void>()

/** What the server offers now. */
export const features = (): Features => current

/** Ask the server again (every reload): its settings can change on a restart. */
export async function loadFeatures(): Promise<Features> {
  const next = await api.features()
  if (next.vanSales !== current.vanSales) { current = next; listeners.forEach((l) => l()) }
  return current
}

/** For tests: back to everything off. */
export function resetFeatures(): void { current = OFF; listeners.forEach((l) => l()) }

/** The switches, re-rendering when the server's answer changes. */
export function useFeatures(): Features {
  return React.useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, features)
}
