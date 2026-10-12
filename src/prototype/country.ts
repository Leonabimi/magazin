// country.ts — the signed-in workspace's country, as /me reports it: which VAT
// rates a product may carry, what the tax id is called (NUI in Kosovo,
// NIF in Spain) and the time zone its day runs in. Defaults to Kosovo before
// sign-in and in the offline demo.
// No imports on purpose: data.tsx uses it, and runtime.ts imports data.tsx.

type CountryUser = { vatRates?: number[]; standardVat?: number; taxIdLabel?: string; timeZone?: string }
let signedIn: CountryUser = {}
/** App calls this whenever the signed-in user (or their workspace settings) change. */
export function setCountryFrom(u: CountryUser | null | undefined) { signedIn = u || {} }
const user = () => signedIn

export const vatRates = (): number[] => user().vatRates || [0, 8, 18]
export const standardVat = (): number => user().standardVat ?? 18
export const taxIdLabel = (): string => user().taxIdLabel || 'NUI'
/** The workspace's time zone ("Europe/Belgrade"): which calendar day "today" is (format.ts → localDay). */
export const timeZone = (): string => user().timeZone || 'Europe/Belgrade'

/** "18% — Standard", "8% — Reduced", "0% — Exempt". */
export function vatChoices(current?: number): { v: number; label: string }[] {
  const rates = vatRates()
  const std = standardVat()
  // A product saved under another country's rates keeps showing its own.
  const all = current != null && !rates.includes(current) ? [...rates, current].sort((a, b) => a - b) : rates
  return all.map(v => ({ v, label: `${v}% — ${v === 0 ? 'Exempt' : v === std ? 'Standard' : rates.includes(v) ? 'Reduced' : 'previous rate'}` }))
}
