// format.ts — one place for how numbers, money, dates and initials look.
// Rules: whole euros on KPI tiles, cents in tables/invoices, "10 Sep 2026" dates.

import type React from 'react'

const EUR0 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const EUR2 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const INT = new Intl.NumberFormat('en-IE')

export const eur = (n: unknown) => EUR2.format(Number(n) || 0)
export const eur0 = (n: unknown) => EUR0.format(Math.round(Number(n) || 0))
export const int = (n: unknown) => INT.format(Math.round(Number(n) || 0))

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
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

// Display name without the demo-tenant "[XX] " prefix.
export const displayName = (name: string | null | undefined) => String(name || '').replace(/^\s*\[[^\]]*\]\s*/, '')

// Percentage change with an explicit "no change" state.
export function delta(cur: number, prev: number): { flat?: boolean; up?: boolean; label: string } {
  if (!prev) return { flat: true, label: '—' }
  const pct = ((cur - prev) / prev) * 100
  if (Math.abs(pct) < 0.05) return { flat: true, label: 'no change' }
  return { up: pct > 0, label: `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(1)}%` }
}

// Background for a product picture: the uploaded image, else a soft brand tint.
export function productArt(p: { image?: string } | null | undefined): React.CSSProperties {
  return p?.image
    ? { backgroundImage: `url(${p.image})`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : { background: 'linear-gradient(160deg, var(--accent-soft), color-mix(in srgb, var(--accent-soft) 35%, var(--surface)))' }
}

/** "ES9121000418450200051332" → "ES91 2100 0418 4502 0005 1332" */
export const groupIban = (iban?: string | null): string => String(iban || '').replace(/\s/g, '').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ')
