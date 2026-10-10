// delivery.ts — when an order can arrive. Each workspace sets the weekdays it
// delivers, a daily order cut-off and a minimum order value (Workspace
// settings). An order placed before the cut-off can arrive on the next
// delivery day; after it, on the one after. Times are read in the workspace's
// own time zone, so a server elsewhere doesn't shift the cut-off.
//
// src/prototype/delivery.ts is the same calculation for the app.

export interface DeliveryRules {
  /** ISO weekdays the distributor delivers: 1 = Monday … 7 = Sunday. */
  days: number[]
  /** "HH:MM" local time; orders after it miss the next delivery day. */
  cutoff: string
  /** Minimum order total (VAT included) a shop may place; 0 = none. */
  minOrder: number
}

export const DEFAULT_RULES: DeliveryRules = { days: [1, 2, 3, 4, 5, 6], cutoff: '16:00', minOrder: 0 }

/** "1,2,3" → [1, 2, 3], ignoring junk; empty means every day. */
export function parseDays(s: string | null | undefined): number[] {
  const days = [...new Set(String(s ?? '').split(',').map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort()
  return days.length ? days : [1, 2, 3, 4, 5, 6, 7]
}

export const validCutoff = (s: unknown): s is string => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s)

/** The wall-clock date ("YYYY-MM-DD") and time ("HH:MM") at `now` in `tz`. */
function localParts(now: Date, tz: string) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }
}

const plusDays = (date: string, n: number) => {
  const d = new Date(date + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const isoWeekday = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay() || 7

/** The next `count` dates an order placed at `now` can be delivered on. */
export function deliveryDates(rules: Pick<DeliveryRules, 'days' | 'cutoff'>, now: Date, tz: string, count = 5): string[] {
  const { date, time } = localParts(now, tz)
  let d = plusDays(date, time < rules.cutoff ? 1 : 2)
  const out: string[] = []
  for (let i = 0; out.length < count && i < 60; i++, d = plusDays(d, 1)) {
    if (rules.days.includes(isoWeekday(d))) out.push(d)
  }
  return out
}

/**
 * The UTC moment ("YYYY-MM-DD HH:MM:SS", as SQLite stores datetime('now'))
 * when `date` begins in `tz`: local midnight on the 1st of a month in Kosovo
 * is 22:00 or 23:00 UTC the day before, so a month's orders are those placed
 * from its start to the next month's start.
 */
export function localDayStartUtc(date: string, tz: string): string {
  const guess = Date.parse(`${date}T00:00:00Z`)
  const offsetAt = (t: number) => {
    const { date: d, time } = localParts(new Date(t), tz)
    return Date.parse(`${d}T${time}:00Z`) - t
  }
  let t = guess - offsetAt(guess)
  t = guess - offsetAt(t)                     // again, in case a clock change falls in between
  return new Date(t).toISOString().replace('T', ' ').slice(0, 19)
}

/** Today's date where the workspace is, for checking staff-chosen dates. */
export const localToday = (now: Date, tz: string) => localParts(now, tz).date
