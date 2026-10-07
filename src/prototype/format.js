// format.js — one place for how numbers, money, dates and initials look.
// Rules: whole euros on KPI tiles, cents in tables/invoices, "10 Sep 2026" dates.

const EUR0 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const EUR2 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const INT = new Intl.NumberFormat('en-IE')

export const eur = (n) => EUR2.format(Number(n) || 0)
export const eur0 = (n) => EUR0.format(Math.round(Number(n) || 0))
export const int = (n) => INT.format(Math.round(Number(n) || 0))

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// Accepts ISO strings ("2026-09-10" or full timestamps) or Date. Unparseable → returned as-is.
export function fmtDate(v, { year = true } = {}) {
  if (!v) return '—'
  const d = v instanceof Date ? v : new Date(String(v).length === 10 ? v + 'T00:00:00' : v)
  if (isNaN(d)) return String(v)
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${year ? ' ' + d.getFullYear() : ''}`
}

export function daysBetween(a, b = new Date()) {
  const d1 = a instanceof Date ? a : new Date(String(a).length === 10 ? a + 'T00:00:00' : a)
  if (isNaN(d1)) return null
  return Math.floor((b - d1) / 86400000)
}

// "[NW] Hotel Miramar" → "HM"; ignores bracketed prefixes and punctuation.
export function initials(name, max = 2) {
  const clean = String(name || '').replace(/\[[^\]]*\]/g, ' ').replace(/[^\p{L}\p{N}\s]/gu, ' ').trim()
  const parts = clean.split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return parts.slice(0, max).map(p => p[0]).join('').toUpperCase()
}

// Display name without the demo-tenant "[XX] " prefix.
export const displayName = (name) => String(name || '').replace(/^\s*\[[^\]]*\]\s*/, '')

// Percentage change with an explicit "no change" state.
export function delta(cur, prev) {
  if (!prev) return { flat: true, label: '—' }
  const pct = ((cur - prev) / prev) * 100
  if (Math.abs(pct) < 0.05) return { flat: true, label: 'no change' }
  return { up: pct > 0, label: `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(1)}%` }
}

// Background for a product picture: the uploaded image, else a soft brand tint.
export function productArt(p) {
  return p?.image
    ? { backgroundImage: `url(${p.image})`, backgroundSize: 'cover', backgroundPosition: 'center' }
    : { background: 'linear-gradient(160deg, var(--accent-soft), color-mix(in srgb, var(--accent-soft) 35%, var(--surface)))' }
}
