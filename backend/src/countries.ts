// countries.ts — what changes with the country a workspace trades in: the VAT
// rates a product may carry, what the tax id is called on invoices, and the
// time zone the delivery cut-off is read in.
// Currency is EUR for both (Kosovo uses the euro).
import { db } from './db.ts'

export interface Country { name: string; currency: string; vatRates: number[]; standardVat: number; taxIdLabel: string; timeZone: string }

export const COUNTRIES: Record<string, Country> = {
  XK: { name: 'Kosovo', currency: 'EUR', vatRates: [0, 8, 18], standardVat: 18, taxIdLabel: 'NUI', timeZone: 'Europe/Belgrade' },
  ES: { name: 'Spain', currency: 'EUR', vatRates: [0, 4, 10, 21], standardVat: 21, taxIdLabel: 'NIF', timeZone: 'Europe/Madrid' },
}
export const DEFAULT_COUNTRY = 'XK'

const countryStmt = db.prepare<[string], { country: string | null }>('SELECT country FROM workspaces WHERE id = ?')

export function countryOf(workspaceId: string): Country & { code: string } {
  const code = countryStmt.get(workspaceId)?.country || DEFAULT_COUNTRY
  return { code, ...(COUNTRIES[code] || COUNTRIES[DEFAULT_COUNTRY]) }
}
