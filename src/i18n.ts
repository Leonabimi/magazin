// i18n.ts — the app's languages: English and Albanian (shqip). Screens are
// written in English and wrap their text in t(); each other language is a
// dictionary keyed by that English text (i18n-sq.ts), and anything missing
// simply stays English.
//
//   t("Sign in")                        → "Kyçu"
//   t("{n} orders", { n: 3 })           → "3 porosi"
//
// Adding a language: a new i18n-xx.ts with the same shape, one entry in
// DICTS / LANGS / LOCALES below, its month and weekday names in format.ts, and
// its push texts in backend/src/push.ts. scripts/i18n-check.mjs lists what's missing.
//
// The language follows the device until the person picks one; switching
// reloads the app so every screen re-renders.

import { SQ, SQ_ACTIVITY } from './i18n-sq.ts'

export type Lang = 'en' | 'sq'
export const LANGS: { id: Lang; label: string }[] = [{ id: 'sq', label: 'Shqip' }, { id: 'en', label: 'English' }]
const DICTS: Record<Exclude<Lang, 'en'>, { words: Record<string, string>; activity: [RegExp, string][] }> = {
  sq: { words: SQ, activity: SQ_ACTIVITY },
}
const LOCALES: Record<Lang, string> = { en: 'en-IE', sq: 'sq-XK' }
const KEY = 'mz_lang'
const isLang = (s: unknown): s is Lang => s === 'en' || s === 'sq'

function detect(): Lang {
  try { const s = localStorage.getItem(KEY); if (isLang(s)) return s } catch { /* storage blocked */ }
  const nav = typeof navigator !== 'undefined' ? navigator.language || '' : ''
  return /^sq\b/i.test(nav) ? 'sq' : 'en'
}

export const lang: Lang = detect()
/** For Intl number/date formatting. */
export const locale = LOCALES[lang]
/** Albanian writes 1.234,50 — a decimal comma and dot thousands. */
export const decimalComma = lang !== 'en'
if (typeof document !== 'undefined') document.documentElement.lang = lang

export function setLang(l: Lang) {
  if (l === lang) return
  try { localStorage.setItem(KEY, l) } catch { /* storage blocked */ }
  location.reload()
}

export function t(en: string, vars?: Record<string, string | number>): string {
  let s = lang === 'en' ? en : (DICTS[lang].words[en] ?? en)
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
  return s
}

/** "1 order" / "{n} orders" — picks the key by count, then translates. */
export const tn = (n: number, one: string, many: string, vars: Record<string, string | number> = {}) =>
  t(n === 1 ? one : many, { n, ...vars })

/** An activity-feed entry (stored in English by the server) in the current language. */
export function tMsg(message: string): string {
  if (lang === 'en' || !message) return message
  for (const [re, to] of DICTS[lang].activity) if (re.test(message)) return message.replace(re, to)
  return message
}
