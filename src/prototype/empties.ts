// empties.ts — loads the returnable crates and kegs shops hold
// (backend/src/empties.ts) for the screens in screens/empties.tsx.

import * as React from 'react'
import api from '../api.ts'
import type { EmptiesBalance } from '../api.ts'
import { mzApp } from './runtime.ts'

/** Live balances (all shops, or one); empty without a server. `reload` refetches. */
export function useEmpties(businessId?: string) {
  const [balances, setBalances] = React.useState<EmptiesBalance[]>([])
  const [n, setN] = React.useState(0)
  React.useEffect(() => {
    if (!mzApp.current?.live) return
    let live = true
    api.empties(businessId).then((r) => { if (live) setBalances(r.balances) }).catch(() => { /* offline: keep what we had */ })
    return () => { live = false }
  }, [businessId, n])
  return { balances, reload: () => setN((x) => x + 1) }
}

export const emptiesTotal = (list: EmptiesBalance[]) => ({
  qty: list.reduce((s, b) => s + b.qty, 0),
  value: Math.round(list.reduce((s, b) => s + b.value, 0) * 100) / 100,
})

