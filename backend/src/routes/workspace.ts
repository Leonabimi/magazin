// routes/workspace.ts — the supplier's own details: legal name, tax id, address,
// contact, bank account and invoice footer. They head every invoice, so anyone
// signed in to the workspace may read them; changing them needs adm.billing.
import type { FastifyInstance } from 'fastify'
import type { JsonBody } from '../types.ts'
import { db } from '../db.ts'
import { badRequest } from '../util.ts'
import { requireAuth, requirePerm } from '../auth.ts'
import { logActivity } from '../events.ts'
import { COUNTRIES, countryOf } from '../countries.ts'

const FIELDS = 'id, name, vat_id, address, phone, email, iban, invoice_note, country, updated_at'

/** ISO 13616 check: move the first 4 chars to the end, letters → numbers, mod 97 = 1. */
export function validIban(iban: string): boolean {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false
  const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
  let rest = 0
  for (const d of digits) rest = (rest * 10 + Number(d)) % 97
  return rest === 1
}

const text = (v: unknown, max: number, label: string) => {
  const s = String(v ?? '').trim()
  if (s.length > max) throw badRequest(`${label} is too long (max ${max} characters)`)
  return s || null
}

/** The row plus what its country implies (VAT choices, tax id label). */
function load(id: string) {
  const c = countryOf(id)
  return { ...db.prepare(`SELECT ${FIELDS} FROM workspaces WHERE id = ?`).get(id), vatRates: c.vatRates, standardVat: c.standardVat, taxIdLabel: c.taxIdLabel, currency: c.currency }
}

export default async function workspaceRoutes(app: FastifyInstance) {
  app.get('/workspace', { preHandler: requireAuth }, async (req) => {
    return { workspace: load(req.auth.workspaceId) }
  })

  app.patch<{ Body: JsonBody }>('/workspace', { preHandler: requirePerm('adm.billing') }, async (req) => {
    const b: JsonBody = req.body ?? {}
    const set: Record<string, unknown> = {}
    if (b.name !== undefined) {
      const name = text(b.name, 120, 'the company name')
      if (!name) throw badRequest('the company name is required')
      set.name = name
    }
    if (b.vatId !== undefined) {
      const vat = text(b.vatId, 24, 'the tax id')?.replace(/[\s.]/g, '').toUpperCase() ?? null
      if (vat && !/^[A-Z0-9-]{5,20}$/.test(vat)) throw badRequest('the tax id may only contain letters, digits and dashes')
      set.vat_id = vat
    }
    if (b.iban !== undefined) {
      const iban = text(b.iban, 42, 'the IBAN')?.replace(/\s/g, '').toUpperCase() ?? null
      if (iban && !validIban(iban)) throw badRequest('that IBAN is not valid — check for a typo')
      set.iban = iban
    }
    if (b.email !== undefined) {
      const email = text(b.email, 160, 'the email')
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('that email address is not valid')
      set.email = email
    }
    if (b.country !== undefined) {
      if (!Object.hasOwn(COUNTRIES, String(b.country))) throw badRequest(`country must be one of ${Object.keys(COUNTRIES).join(', ')}`)
      set.country = String(b.country)
    }
    if (b.address !== undefined) set.address = text(b.address, 300, 'the address')
    if (b.phone !== undefined) set.phone = text(b.phone, 40, 'the phone')
    if (b.invoiceNote !== undefined) set.invoice_note = text(b.invoiceNote, 600, 'the invoice note')
    const cols = Object.keys(set)
    if (cols.length) {
      db.prepare(`UPDATE workspaces SET ${cols.map((c) => `${c} = @${c}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`)
        .run({ ...set, id: req.auth.workspaceId })
      logActivity(req.auth, { kind: 'workspace.updated', message: 'Company details updated' })
    }
    return { workspace: load(req.auth.workspaceId) }
  })
}
