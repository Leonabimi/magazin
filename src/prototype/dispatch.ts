// dispatch.ts — which driver takes a picked order: the same rule as the server (backend/src/dispatch.ts).
//
// The driver whose zones include the shop's city; with none, any driver. Among
// them, the fewest open deliveries wins, a tie by name. Dispatch's "Auto-assign
// routes" uses it for orders still waiting (picked before there was a driver).
import { fold } from './format.ts'

export interface ZoneDriver { name: string; zones?: string[] }

/** "Fushë Kosovë" and "fushe  kosove" are the same zone. */
export const zoneKey = (city: unknown): string => fold(city).trim().replace(/\s+/g, ' ')

/** Does this driver deliver to this city? */
export const drivesTo = (d: ZoneDriver, city: unknown): boolean =>
  !!zoneKey(city) && (d.zones || []).some((z) => zoneKey(z) === zoneKey(city))

/** The driver for a shop in `city`, given each driver's open deliveries; null with no driver. */
export function chooseDriver<D extends ZoneDriver>(drivers: D[], city: unknown, open: (d: D) => number): D | null {
  if (!drivers.length) return null
  const inZone = drivers.filter((d) => drivesTo(d, city))
  const pool = inZone.length ? inZone : drivers
  return pool.slice().sort((a, b) => open(a) - open(b) || a.name.localeCompare(b.name))[0] ?? null
}

/** Drivers for every order in turn, counting each one given as an open delivery for the next. */
export function planDispatch<D extends ZoneDriver, O extends { client: { city?: string } }>(orders: O[], drivers: D[], openNow: (d: D) => number): [O, D][] {
  const extra = new Map<D, number>()
  const pairs: [O, D][] = []
  for (const o of orders) {
    const d = chooseDriver(drivers, o.client.city, (x) => openNow(x) + (extra.get(x) || 0))
    if (!d) break
    extra.set(d, (extra.get(d) || 0) + 1)
    pairs.push([o, d])
  }
  return pairs
}
