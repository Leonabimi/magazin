// format.ts — one place for how numbers, money, dates and initials look.
// Rules: whole euros on KPI tiles, cents in tables/invoices, "10 Sep 2026" dates.

import type React from 'react'
import { decimalComma, lang, locale, t } from '../i18n.ts'

// Albanian (Kosovo) style is built in rather than taken from Intl: some
// browsers and web views ship without that locale data and would print
// "€ 0.00". Kosovo writes 1.234,50 €.
const sqNum = (n: number, decimals: number) => {
  const [whole, frac] = Math.abs(n).toFixed(decimals).split('.')
  return `${n < 0 ? '−' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${frac ? ',' + frac : ''}`
}
const EUR0 = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const EUR2 = new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const INT = new Intl.NumberFormat(locale)

// \u00a0: a non-breaking space, so "€" never wraps onto a line of its own.
export const eur = (n: unknown) => decimalComma ? `${sqNum(Number(n) || 0, 2)}\u00a0€` : EUR2.format(Number(n) || 0)
export const eur0 = (n: unknown) => decimalComma ? `${sqNum(Math.round(Number(n) || 0), 0)}\u00a0€` : EUR0.format(Math.round(Number(n) || 0))
/** "202.9 km" / "202,9 km". */
export const km = (n: number) => `${decimalComma ? n.toFixed(1).replace('.', ',') : n.toFixed(1)} km`
/** "40.3%" / "40,3%". */
export const num1 = (n: number) => decimalComma ? n.toFixed(1).replace('.', ',') : n.toFixed(1)
export const pct1 = (n: number) => `${num1(n)}%`
/** A number as typed and read in the app's language: 2.5 in English, 2,5 in Albanian. */
export const decimal = (n: number) => decimalComma ? String(n).replace('.', ',') : String(n)
export const int = (n: unknown) => decimalComma ? sqNum(Math.round(Number(n) || 0), 0) : INT.format(Math.round(Number(n) || 0))

const MONTHS = {
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  sq: ['jan', 'shk', 'mar', 'pri', 'maj', 'qer', 'korr', 'gush', 'sht', 'tet', 'nën', 'dhj'],
}[lang]
// Accepts ISO strings ("2026-09-10" or full timestamps) or Date. Unparseable → returned as-is.
type DateLike = Date | string | number | null | undefined
const toDate = (v: Exclude<DateLike, null | undefined>) =>
  v instanceof Date ? v : new Date(String(v).length === 10 ? v + 'T00:00:00' : v)

export function fmtDate(v: DateLike, { year = true } = {}): string {
  if (!v) return '—'
  const d = toDate(v)
  if (isNaN(d.getTime())) return String(v)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year ? ' ' + d.getFullYear() : ''}`
}

/**
 * Midnight that starts the local calendar day `offset` days from `from` (negative: earlier).
 * Counts calendar days, not 24-hour steps, so the 23- and 25-hour days when the clocks change
 * are still one day each.
 */
export function dayStart(from: Date | number = new Date(), offset = 0): Date {
  const d = new Date(from)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + offset)
  return d
}

/** The last `n` local calendar days, oldest first and today last: each from its midnight (`start`) to the next (`end`). */
export function lastDays(n: number, now: Date | number = new Date()): { start: Date; end: number }[] {
  return Array.from({ length: n }, (_, i) => ({ start: dayStart(now, i + 1 - n), end: dayStart(now, i + 2 - n).getTime() }))
}

/** Lower case without accents ("Ujë" → "uje"), so people can type without ë/ç. */
export const fold = (v: unknown): string => String(v ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Search: every word typed appears in one of the fields, ignoring case and accents. */
export function matches(query: string, ...fields: unknown[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const hay = fields.map(fold).join(' ')
  return words.every(w => hay.includes(w))
}

/** Clock time, 24-hour as in Kosovo and Europe: "14:05". */
export function hm(v: DateLike): string {
  if (!v) return ''
  const d = toDate(v)
  return isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const WEEKDAYS = {
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  sq: ['die', 'hën', 'mar', 'mër', 'enj', 'pre', 'sht'],
}[lang]
/** A delivery day: "Today", "Tomorrow", or "Thu 10 Oct" / "enj 10 tet". */
export function dayLabel(v: DateLike, now: Date = new Date()): string {
  if (!v) return '—'
  const d = toDate(v)
  if (isNaN(d.getTime())) return String(v)
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000)
  if (days === 0) return t('Today')
  if (days === 1) return t('Tomorrow')
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** ISO weekdays (1 = Monday) as short names: [1, 4] → "Mon, Thu" / "Hën, Enj". */
export const weekdayNames = (days: number[]) => days.map(d => t(['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][d] || '')).join(', ')

/** A volume discount as a badge: "10+ → −8%", or "−3%" when it starts at one unit. */
export const promoLabel = (p: { minQty: number; discountPct: number }) =>
  `${p.minQty > 1 ? `${p.minQty}+ → ` : ''}−${decimal(p.discountPct)}%`

const MONTHS_LONG = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  sq: ['janar', 'shkurt', 'mars', 'prill', 'maj', 'qershor', 'korrik', 'gusht', 'shtator', 'tetor', 'nëntor', 'dhjetor'],
}[lang]
/** "October 2026" / "tetor 2026". */
export const monthYear = (d: Date = new Date()) => `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`

const pad2 = (n: number) => String(n).padStart(2, '0')
/**
 * The calendar day ("2026-10-12") a moment falls on in a time zone, such as the
 * workspace's (country.ts → timeZone()); the device's own day without one.
 * Without a moment, today. Use it wherever the app asks "today": toISOString()
 * gives the UTC day, which is yesterday in Kosovo between 00:00 and 02:00.
 * '' for nothing or an unreadable date.
 */
export function localDay(v: DateLike = new Date(), timeZone?: string): string {
  if (!v) return ''
  const d = toDate(v)
  if (isNaN(d.getTime())) return ''
  if (timeZone) {
    try {
      const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]))
      return `${p.year}-${p.month}-${p.day}`
    } catch { /* an unknown zone: the device's day */ }
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function daysBetween(a: Exclude<DateLike, null | undefined>, b: Date = new Date()): number | null {
  const d1 = toDate(a)
  if (isNaN(d1.getTime())) return null
  return Math.floor((b.getTime() - d1.getTime()) / 86400000)
}

// "[NW] Hotel Miramar" → "HM"; ignores bracketed prefixes and punctuation.
export function initials(name: string | null | undefined, max = 2): string {
  const clean = String(name || '').replace(/\[[^\]]*\]/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim()
  const parts = clean.split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return parts.slice(0, max).map(p => p[0]).join('').toUpperCase()
}

// Activity severity from the API (ok/info/warning/error/critical) → the tone
// classes the styles know (sev-ok / sev-info / sev-warn / sev-danger).
const SEV_TONE: Record<string, string> = { ok: 'ok', info: 'info', warning: 'warn', error: 'danger', critical: 'danger' }
export const sevTone = (severity: string | null | undefined) => SEV_TONE[severity || ''] || 'info'

// Display name without the demo-tenant "[XX] " prefix.
export const displayName = (name: string | null | undefined) => String(name || '').replace(/^\s*\[[^\]]*\]\s*/, '')

// Percentage change with an explicit "no change" state.
export function delta(cur: number, prev: number): { flat?: boolean; up?: boolean; label: string } {
  if (!prev) return { flat: true, label: '—' }
  const pct = ((cur - prev) / prev) * 100
  if (Math.abs(pct) < 0.05) return { flat: true, label: t('no change') }
  return { up: pct > 0, label: `${pct > 0 ? '▲' : '▼'} ${pct1(Math.abs(pct))}` }
}

// Background for a product picture: the uploaded image, else a soft brand tint.
export function productArt(p: { image?: string } | null | undefined): React.CSSProperties {
  return p?.image
    ? { backgroundImage: `url(${p.image})`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : { background: 'linear-gradient(160deg, var(--accent-soft), color-mix(in srgb, var(--accent-soft) 35%, var(--surface)))' }
}

/** "ES9121000418450200051332" → "ES91 2100 0418 4502 0005 1332" */
export const groupIban = (iban?: string | null): string => String(iban || '').replace(/\s/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ')
