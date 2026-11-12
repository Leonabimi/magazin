// routes/workspace.ts — the supplier's own details: legal name, tax id, address,
// contact, bank account and invoice footer. They head every invoice, so anyone
// signed in to the workspace may read them; changing them needs adm.billing.
// Also the delivery schedule (weekdays, cut-off, minimum order; delivery.ts),
// with the next dates a new order can arrive on.
import type { FastifyInstance } from 'fastify'
import type { JsonBody } from '../types.ts'
import { db } from '../db.ts'
import { badRequest, unprocessable } from '../util.ts'
import { requireAuth, requirePerm } from '../auth.ts'
import { logActivity } from '../events.ts'
import { COUNTRIES, countryOf } from '../countries.ts'
import { deliveryDates, parseDays, validCutoff, type DeliveryRules } from '../delivery.ts'
import { exportWorkspace } from '../workspace-data.ts'

const FIELDS = 'id, name, vat_id, vat_number, address, phone, email, iban, invoice_note, exempt_note, country, fiscal_mode, fiscal_unit, fiscal_pos, updated_at'

const rulesStmt = db.prepare<[string], { delivery_days: string; order_cutoff: string; min_order: number }>(
  'SELECT delivery_days, order_cutoff, min_order FROM workspaces WHERE id = ?')

/** The workspace's delivery schedule (DEFAULT_RULES for a row that predates it). */
export function deliveryRules(workspaceId: string): DeliveryRules {
  const r = rulesStmt.get(workspaceId)
  return { days: parseDays(r?.delivery_days), cutoff: validCutoff(r?.order_cutoff) ? r!.order_cutoff : '16:00', minOrder: Number(r?.min_order) || 0 }
}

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
  const rules = deliveryRules(id)
  return {
    ...db.prepare(`SELECT ${FIELDS} FROM workspaces WHERE id = ?`).get(id), vatRates: c.vatRates, standardVat: c.standardVat, taxIdLabel: c.taxIdLabel, currency: c.currency,
    timeZone: c.timeZone, deliveryDays: rules.days, orderCutoff: rules.cutoff, minOrder: rules.minOrder,
    deliveryDates: deliveryDates(rules, new Date(), c.timeZone, 6),
  }
}

export default async function workspaceRoutes(app: FastifyInstance) {
  app.get('/workspace', { preHandler: requireAuth }, async (req) => {
    return { workspace: load(req.auth.workspaceId) }
  })

  // ── GET /workspace/export ── "Download all my data": everything the workspace
  // holds, as one JSON file (workspace-data.ts). The Owner's (adm.billing) only.
  app.get('/workspace/export', { preHandler: requirePerm('adm.billing') }, async (req, reply) => {
    const data = exportWorkspace(req.auth.workspaceId)
    logActivity(req.auth, { kind: 'workspace.exported', message: `All workspace data downloaded by ${req.auth.name}` })
    const day = new Date().toISOString().slice(0, 10)
    reply.header('content-disposition', `attachment; filename="magazin-export-${day}.json"`)
    return data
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
    if (b.vatNumber !== undefined) {
      const n = text(b.vatNumber, 24, 'the VAT number')?.replace(/[\s.]/g, '').toUpperCase() ?? null
      if (n && !/^[A-Z0-9-]{5,20}$/.test(n)) throw badRequest('the VAT number may only contain letters, digits and dashes')
      set.vat_number = n
    }
    if (b.exemptNote !== undefined) set.exempt_note = text(b.exemptNote, 300, 'the VAT exemption note')
    // Consumer receipts (fiscal-receipts.ts): reporting to ATK itself needs certification first.
    if (b.fiscalMode !== undefined) {
      if (!['off', 'test', 'atk'].includes(String(b.fiscalMode))) throw badRequest('fiscalMode must be off, test or atk')
      if (b.fiscalMode === 'atk') throw unprocessable('FISCAL_NOT_CERTIFIED', 'reporting to ATK needs a certified EFS and this device\'s certificate — see docs/FISCAL.md')
      set.fiscal_mode = b.fiscalMode
    }
    if (b.fiscalUnit !== undefined) set.fiscal_unit = text(b.fiscalUnit, 20, 'the unit number')
    if (b.fiscalPos !== undefined) set.fiscal_pos = text(b.fiscalPos, 20, 'the POS number')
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
    if (b.deliveryDays !== undefined) {
      const days = Array.isArray(b.deliveryDays) ? b.deliveryDays.map(Number) : []
      if (!days.length || days.some((d: number) => !Number.isInteger(d) || d < 1 || d > 7)) throw badRequest('pick at least one delivery day')
      set.delivery_days = parseDays(days.join(',')).join(',')
    }
    if (b.orderCutoff !== undefined) {
      if (!validCutoff(b.orderCutoff)) throw badRequest('the order cut-off must be a time like 16:00')
      set.order_cutoff = b.orderCutoff
    }
    if (b.minOrder !== undefined) {
      const min = Number(b.minOrder)
      if (!Number.isFinite(min) || min < 0 || min > 100000) throw badRequest('the minimum order must be between 0 and 100000')
      set.min_order = Math.round(min * 100) / 100
    }
    const cols = Object.keys(set)
    if (cols.length) {
      db.prepare(`UPDATE workspaces SET ${cols.map((c) => `${c} = @${c}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`)
        .run({ ...set, id: req.auth.workspaceId })
      logActivity(req.auth, { kind: 'workspace.updated', message: 'Company details updated' })
    }
    return { workspace: load(req.auth.workspaceId) }
  })
}
