// i18n.ts — English and Albanian (shqip). Screens are written in English and
// wrap their text in t(); the Albanian dictionary (i18n-sq.ts) is looked up by
// that English text, and anything missing simply stays English.
//
//   t("Sign in")                        → "Hyr"
//   t("{n} orders", { n: 3 })           → "3 porosi"
//
// The language follows the device (Albanian phones start in Albanian) until
// the person picks one; switching reloads the app so every screen re-renders.

import { SQ, SQ_ACTIVITY } from './i18n-sq.ts'

export type Lang = 'en' | 'sq'
export const LANGS: { id: Lang; label: string }[] = [{ id: 'sq', label: 'Shqip' }, { id: 'en', label: 'English' }]
const KEY = 'mz_lang'

function detect(): Lang {
  try { const s = localStorage.getItem(KEY); if (s === 'en' || s === 'sq') return s } catch { /* storage blocked */ }
  return typeof navigator !== 'undefined' && /^sq\b/i.test(navigator.language || '') ? 'sq' : 'en'
}

export const lang: Lang = detect()
/** For Intl number/date formatting. */
export const locale = lang === 'sq' ? 'sq-XK' : 'en-IE'
if (typeof document !== 'undefined') document.documentElement.lang = lang

export function setLang(l: Lang) {
  if (l === lang) return
  try { localStorage.setItem(KEY, l) } catch { /* storage blocked */ }
  location.reload()
}

export function t(en: string, vars?: Record<string, string | number>): string {
  let s = lang === 'sq' ? (SQ[en] ?? en) : en
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
  return s
}

/** "1 order" / "{n} orders" — picks the key by count, then translates. */
export const tn = (n: number, one: string, many: string, vars: Record<string, string | number> = {}) =>
  t(n === 1 ? one : many, { n, ...vars })

/** An activity-feed entry (stored in English by the server) in the current language. */
export function tMsg(message: string): string {
  if (lang !== 'sq' || !message) return message
  for (const [re, sq] of SQ_ACTIVITY) if (re.test(message)) return message.replace(re, sq)
  return message
}
