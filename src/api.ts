// api.ts — the Magazin API client: the only code that talks HTTP to the backend.
//
// Default export. All methods return parsed JSON and throw an Error
// (with `.code` / `.status` / `.details`) on a non-2xx response. Adapter
// helpers map backend rows onto the prototype's seed shapes so the existing
// screens render live data without rewrites.

// Loosely-typed JSON straight off the wire; the adapters below give it shape.
import { locale, t } from './i18n.ts'
import { fmtDate } from './prototype/format.ts'
import { returnsOf } from './prototype/returns.ts'
import type { ShopPrice } from './prototype/shop-prices.ts'
import type { ReturnDraft, ReturnRecord } from './prototype/returns.ts'
import { isLocalHost, serverAddressProblem } from './server-policy.ts'

type Json = any
type Body = Record<string, unknown>
type Headers = Record<string, string>

const TOKEN_KEY = 'mz_token'
const SERVER_KEY = 'mz_server'

// Where the API lives, in order: a server the user picked on the sign-in
// screen (the phone app needs this), the build-time VITE_API_URL, then the
// default — localhost in dev, same-origin /api in a production build (the
// backend serves the web app and the API together).
const DEFAULT_BASE: string = import.meta.env?.VITE_API_URL || (import.meta.env?.DEV ? 'http://localhost:3001' : '/api')
// A plain-http address saved before http was limited to local servers
// (server-policy.ts) is dropped, so the app asks for the server again.
function storedServer(): string | null {
  try { const s = localStorage.getItem(SERVER_KEY); return s && !serverAddressProblem(s) ? s : null } catch { return null }
}
let BASE: string = storedServer() || DEFAULT_BASE

/** "shop.example.com" → "https://shop.example.com", "192.168.1.20:3001" → "http://192.168.1.20:3001" (a local address); trims trailing slashes. */
export function normalizeServer(input: string): string {
  let s = input.trim().replace(/\/+$/, '')
  if (!s) return ''
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(s) && !s.startsWith('/')) s = (isLocalHost(s.split('/')[0].replace(/:\d*$/, '')) ? 'http://' : 'https://') + s
  return s
}

// Where syncOrders left off: the server's cursor and when the list was last loaded in full.
const orderSync: { cursor: string | null; fullAt: number } = { cursor: null, fullAt: 0 }


const palette = ['#A8552B', '#3F5A8C', '#5C6B3D', '#7A4A6E', '#2E6B6B', '#B8541C', '#465A30', '#8B4A4A', '#3D6B5A']
function colorFor(id: unknown): string {
  // Stable colour from an id string (businesses may have a null colour column).
  let h = 0
  for (let i = 0; i < String(id).length; i++) h = (h * 31 + String(id).charCodeAt(i)) | 0
  return palette[Math.abs(h) % palette.length]
}

function fmtTime(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const yest = new Date(now); yest.setDate(now.getDate() - 1)
  if (sameDay) return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  if (d.toDateString() === yest.toDateString()) return t('Yesterday')
  return fmtDate(d, { year: false })
}

class ApiError extends Error {
  status: number
  code: string | undefined
  details: unknown
  constructor(status: number, code?: string, message?: string, details?: unknown) {
    super(message || code || `HTTP ${status}`)
    this.status = status; this.code = code; this.details = details
  }
}

/** Form fields the product editor sends (strings straight from inputs, or numbers). */
export interface ProductInput {
  sku?: string; name?: string; price?: number | string; vat?: number | string; par?: number | string
  stock?: number | string; cat?: string; brand?: string; supplier?: string; volume?: string
  description?: string; unit?: string; barcode?: string; abv?: number | string; image?: string
  cost?: number | string; unitsPerCase?: number | string; minOrder?: number | string
  reorderQty?: number | string; active?: boolean; featured?: boolean; perishable?: boolean; requiresAge?: boolean
  /** Comes in a crate or keg the shop gives back; `deposit` is what one is worth (backend/src/empties.ts). */
  returnable?: boolean; deposit?: number | string
}
/** Form fields the business editor sends. */
export interface BusinessInput {
  name?: string; city?: string; tier?: string; contact?: string; email?: string; phone?: string
  address?: string; vatId?: string; vatNumber?: string; kind?: 'business' | 'consumer'; notes?: string; limit?: number | string; paymentTerms?: number | string
}
/** The supplier's own details (Workspace settings); they head every invoice. */
export interface WorkspaceInfo {
  id?: string; name: string; vat_id?: string | null; address?: string | null; phone?: string | null
  email?: string | null; iban?: string | null; invoice_note?: string | null
  /** VAT registration number (Nr. TVSH), separate from the fiscal number (NUI) in vat_id. */
  vat_number?: string | null
  /** Legal basis printed on invoices that have 0% VAT lines. */
  exempt_note?: string | null
  /** Consumer receipts (backend/src/fiscal-receipts.ts): off | test | atk; ATK unit and POS numbers. */
  fiscal_mode?: 'off' | 'test' | 'atk'; fiscal_unit?: string | null; fiscal_pos?: string | null
  country?: string; vatRates?: number[]; standardVat?: number; taxIdLabel?: string
  /** Delivery schedule (backend/src/delivery.ts): ISO weekdays 1 = Mon, "HH:MM" cut-off, minimum order €. */
  timeZone?: string; deliveryDays?: number[]; orderCutoff?: string; minOrder?: number
  /** The next dates ("YYYY-MM-DD") an order placed now can arrive on. */
  deliveryDates?: string[]
}
export interface OrderLineInput { productId: string; qty: number }
/** A volume discount (backend/src/routes/promotions.ts; rules in prototype/promotions.ts). */
export interface Promotion {
  id: string; name: string; productId: string | null; productName?: string | null; category: string | null
  minQty: number; discountPct: number; tiers: string[]; startsOn: string | null; endsOn: string | null; active: boolean
}
/** A price agreed with one shop (backend/src/routes/shop-prices.ts; rules in prototype/shop-prices.ts). */
export interface ShopPriceRow {
  id: string; businessId: string; businessName: string; productId: string | null; productName: string | null; listPrice: number | null
  kind: 'price' | 'pct'; value: number; endsOn: string | null
}
export interface ShopPriceReport { from: string; to: string; total: number; shops: { businessId: string; businessName: string; prices: number; orders: number; discount: number }[] }
/** A driver's door cash on one day (backend/src/cash.ts). */
export interface CashDay {
  driverId: string; driverName: string; day: string; total: number; declared: number | null; declaredAt: string | null
  expected: number | null; counted: number | null; difference: number | null; note: string | null
  confirmedAt: string | null; confirmedBy: string | null; late: number
}
export interface CashPayment { id: string; order_code: string | null; business_name: string; amount: number; at: string }
/** Switched parts of the app (backend/src/features.ts): off unless the server turns them on. */
export interface Features { vanSales: boolean }
/** A product loaded in a van (backend/src/van.ts): in the van now = loaded − sold − counted back. */
export interface VanLine {
  product_id: string; sku: string; name: string; category: string | null; unit: string | null; returnable: boolean
  loaded: number; sold: number; counted: number | null; in_van: number; missing: number
  /** The driver's own van only (GET /van/mine): catalog price with VAT, and its rate. */
  list_price?: number; vat_rate?: number
}
/** A driver's van load: open (on the road), back (waiting for the count) or checked (counted). */
export interface VanLoad {
  id: string; driver_user_id: string; driver_name: string; status: 'open' | 'back' | 'checked'
  loaded_at: string; loaded_by_name: string | null; back_at: string | null; checked_at: string | null; checked_by_name: string | null
  lines: VanLine[]; in_van: number; missing: number
}
/** What prices a van sale on the phone, also without signal: promotions and every shop's agreed prices. */
export interface VanPricing { promotions: Promotion[]; shopPrices: (ShopPrice & { businessId: string })[]; /** Shops at or over their credit limit (no amounts): "pay later" warns. */ overLimit: string[] }
/** One sale from the van, as the phone sends it (and keeps it while offline). */
export interface VanSaleInput {
  loadId: string; businessId: string; lines: OrderLineInput[]; cash?: number
  emptiesReturned?: Record<string, number>; signedByName?: string; notes?: string
  /** When it was sold (ISO): a sale kept on the phone syncs later with its own moment. */
  at?: string
}
/** A shop's account statement, kartela (backend/src/statement.ts). A balance below 0 is what the
 *  distributor owes the shop. `credit_applied`: shop credit used on an invoice (`amount`; it moves no
 *  balance, no money changed hands); `refund`: shop credit paid back (a debit); `correction`: door cash
 *  entered by mistake, taken back (a debit); `payment_undone`: a payment undone (a debit, on the day of the
 *  undo; a use of shop credit undone gives the credit back: `amount`, no balance moved). */
export interface StatementLine {
  date: string; kind: 'invoice' | 'credit_note' | 'payment' | 'credit_applied' | 'refund' | 'correction' | 'payment_undone'; code: string; ref: string | null; method: string | null
  debit: number; credit: number; amount?: number; balance: number
}
export interface Statement {
  business: { id: string; name: string; address: string | null; city: string | null; nui: string | null; paymentTermsDays: number }
  from: string; to: string; opening: number; lines: StatementLine[]; closing: number; totals: { debit: number; credit: number }
  aging: { notDue: number; d1_30: number; d31_60: number; d61_90: number; d90: number }; asOf: string
}
/** Money the distributor owes a shop (backend/src/shop-credit.ts): + gained, − used or paid back. */
export interface ShopCreditMovement {
  id: string; kind: 'return' | 'cancel' | 'overpaid' | 'applied' | 'refund' | 'correction' | 'unapplied'; amount: number; on: string; at: string
  invoice_code: string | null; credit_note_code: string | null; order_code: string | null; method: string | null; reference: string | null
  /** Staff only. */
  note?: string | null; by_name?: string | null
  /** Staff only, on door cash above what was due: how much a correction may still take back. */
  correctable?: number
}
export interface ShopCredit { available: number; movements: ShopCreditMovement[] }
/** A payment on an invoice (GET /invoices/:id). Undone ones stay, with the day of the undo. Staff only: the
 *  reason and who; with fin.payment, `undo_blocked`: null when they may undo it, else why not (payments.ts → undoBlock). */
export interface InvoicePayment {
  id: string; method: string; amount: number; received_on: string; reference?: string | null; undone_on: string | null
  undo_reason?: string | null; undone_by?: string | null; undo_blocked?: string | null
}
/** A fiscal receipt as issued (backend/src/fiscal-receipts.ts → Receipt). */
export interface FiscalReceipt {
  id: string; code: string; number: number; daily_no: number; kind: 'regular' | 'cancellation'; order_id: string | null
  issued_at: string; total: number; mode: 'test' | 'atk'; status: 'pending' | 'fiscalized'; nuikf: string | null; qr: string | null
  attempts: number; last_error: string | null; cancelled_by: string | null; ref_receipt_id: string | null
  receipt: {
    type: string; seller: { nui: string | null; vatNumber: string | null; name: string; address: string | null; unit: string | null; pos: string | null }
    operator: { name: string; id: string | null }
    items: { name: string; sku: string; qty: number; unitPrice: number; value: number; vatLetter: string; vatRate: number; discountPct: number }[]
    vat: { letter: string; rate: number; base: number; amount: number }[]; totalExclVat: number; total: number
    payments: { method: 'cash' | 'later'; amount: number }[]; issuedAt: string; dailyNo: number; number: number
    references: { number: number; issuedAt: string; reason: string } | null; efs: string; test: boolean
  }
}
export type PromotionInput = Partial<Omit<Promotion, 'id' | 'productName'>>
/** "Every Monday and Thursday, these lines" (backend/src/routes/standing.ts). */
export interface StandingOrder {
  id: string; business_id: string; business_name: string
  /** ISO weekdays of delivery, 1 = Monday. */
  days: number[]
  lines: { productId: string; qty: number; sku: string | null; name: string; price: number }[]
  notes: string; active: boolean
  /** The next delivery day it will order for ("YYYY-MM-DD"), null when paused. */
  next_delivery: string | null
  last_run: { delivery_date: string; status: 'placed' | 'partial' | 'skipped'; order_id: string | null } | null
}
/** One issued invoice or credit note in the sales book; credit notes are negative. */
export interface SalesBookRow { date: string; kind: 'invoice' | 'credit_note'; code: string; ref: string | null; buyer: string; buyerNui: string | null; buyerVat: string | null; rates: Record<string, { net: number; vat: number }>; net: number; vat: number; total: number }
export interface SalesBook { from: string; to: string; rates: number[]; rows: SalesBookRow[]; totals: { rates: Record<string, { net: number; vat: number }>; net: number; vat: number; total: number; invoices: number; creditNotes: number } }
/** A supplier invoice in the purchase book (backend/src/purchase-book.ts). */
export interface PurchaseRow { id: string; date: string; number: string; supplier: string; supplierNui: string | null; supplierVat: string | null; rates: Record<string, { net: number; vat: number }>; net: number; vat: number; total: number; note: string | null }
export interface PurchaseBook { from: string; to: string; rates: number[]; rows: PurchaseRow[]; totals: { rates: Record<string, { net: number; vat: number }>; net: number; vat: number; total: number; invoices: number } }
export interface PurchaseInput { supplier: string; supplierNui?: string; supplierVat?: string; number: string; date: string; rates: Record<string, { net: number; vat?: number }>; note?: string }
/** Crates and kegs a shop holds (backend/src/empties.ts), per shop and product. */
export interface EmptiesBalance { business_id: string; business_name: string; product_id: string; sku: string; name: string; deposit: number; qty: number; value: number }
export interface EmptiesMovement { id: string; kind: 'delivered' | 'returned' | 'adjusted'; qty: number; note: string | null; at: string; product_id: string; name: string; order_code: string | null; by_name: string | null }
/** What the driver records at the door. */
/** `at`: when the driver confirmed it (ISO). Sent as deliveredAt, so the same delivery sent again (an answer lost on a bad connection) is accepted as already done. */
export interface DeliveryProof { signedByName?: string; notes?: string; cash?: string | number; empties?: Record<string, number | string>; returns?: ReturnDraft; at?: string }
/** Magazin's monthly invoice to a distributor (backend/src/billing.ts). */
export interface SubscriptionInvoice {
  id: string; number: string; workspace_id: string; buyer: { name: string; address: string; nui: string; email: string }
  period_from: string; period_to: string; amount: number; vat_rate: number; issued_on: string; due_on: string
  status: 'open' | 'paid' | 'void'; paid_on: string | null; void_reason: string | null
}
export type BillingState = 'free' | 'trial' | 'active' | 'due_soon' | 'overdue' | 'locked'
export interface PayTo { name: string; address: string; nui: string; email: string; bank: string; iban: string; vatRate: number }
/** The Owner's subscription (GET /billing). */
export interface Subscription {
  state: BillingState; dueOn: string | null; lockOn: string | null; price: number; trialEndsOn: string | null; paidUntil: string | null
  coveredUntil: string | null; openInvoice: SubscriptionInvoice | null; payTo: PayTo
  /** Active + invited staff logins, and how many the plan allows (null = no limit). */
  staff: number; staffLimit: number | null
}
/** One company on the operator's Clients page (GET /ops/clients). */
export interface PlatformClient {
  id: string; name: string; created_at: string; plan_price: number; trial_ends_on: string | null; paid_until: string | null; staff_limit: number | null; billing_note: string | null
  owner_email: string | null; owner_name: string | null; staff: number; shops: number; orders30: number; last_order: string | null
  state: BillingState; dueOn: string | null; lockOn: string | null; coveredUntil: string | null; openInvoice: SubscriptionInvoice | null
}
/** One distinct error the server or an app reported (backend/src/errors.ts), for the operator. */
export interface ErrorReport {
  id: string; source: 'server' | 'app'; message: string; stack: string | null; path: string | null
  workspace_name: string | null; user_email: string | null; user_agent: string | null; version: string | null
  count: number; first_at: string; last_at: string; resolved_at: string | null
}
export interface EmployeeInput { name: string; email: string; phone?: string; role?: string }

const api = {
  get base(): string { return BASE },
  defaultBase: DEFAULT_BASE,
  /** Point the client at another server (empty → back to the default). Plain http only for a local address (server-policy.ts). */
  setServer(url: string) {
    const v = normalizeServer(url)
    if (v && serverAddressProblem(v)) throw new Error(`not a usable server address: ${v}`)
    BASE = v || DEFAULT_BASE
    try { if (v && v !== DEFAULT_BASE) localStorage.setItem(SERVER_KEY, v); else localStorage.removeItem(SERVER_KEY) } catch { /* localStorage unavailable */ }
  },
  /** Whether this server lets anyone create a workspace (GET /health → signup). */
  async signupOpen(): Promise<boolean> {
    try { return (await this.get('/health')).signup !== false } catch { return true }
  },
  /** Whether this server emails "Forgot password?" links and invites (GET /health → mail). */
  async mailOn(): Promise<boolean> {
    try { return (await this.get('/health')).mail === true } catch { return false }
  },
  /** Switched parts of the app this server offers (GET /health → features; backend/src/features.ts). */
  async features(): Promise<Features> {
    const f = (await this.get('/health')).features
    return { vanSales: f?.vanSales === true }
  },
  /** True when `url` answers like a Magazin API. */
  async ping(url: string = BASE): Promise<boolean> {
    try {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 6000)
      const r = await fetch(`${normalizeServer(url) || url}/health`, { signal: ctl.signal }); clearTimeout(timer)
      const j = await r.json().catch(() => ({}))
      return r.ok && j.name === 'magazin-api'
    } catch { return false }
  },
  _t: null as string | null,
  ApiError,
  colorFor,
  get token(): string | null { try { return localStorage.getItem(TOKEN_KEY) } catch { return this._t || null } },
  set token(v: string | null) { this._t = v; try { if (v) localStorage.setItem(TOKEN_KEY, v); else localStorage.removeItem(TOKEN_KEY) } catch { /* localStorage unavailable */ } },

  async request(method: string, path: string, body?: unknown, extraHeaders?: Headers): Promise<Json> {
    const headers: Headers = { ...(extraHeaders || {}) }
    // Only advertise a JSON body when we actually send one — some endpoints
    // (approve/pick/invoice/void) take no body and a bare content-type header
    // makes strict servers reject the request.
    if (body !== undefined) headers['content-type'] = 'application/json'
    const tok = this.token
    if (tok) headers.authorization = `Bearer ${tok}`
    let res
    try {
      res = await fetch(`${BASE}${path}`, {
        method, headers,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
    } catch {
      throw new ApiError(0, 'NETWORK', 'cannot reach API')
    }
    const text = await res.text()
    let json: Json = {}
    if (text) {
      try { json = JSON.parse(text) }
      catch {
        // Not the API talking: a proxy, gateway or tunnel answered with its own
        // page (Vercel's "An error occurred with this application.", nginx's 502).
        if (res.ok) throw new ApiError(502, 'BAD_RESPONSE', 'the server sent an unexpected answer')
        throw new ApiError(res.status, `HTTP_${res.status}`, res.status >= 500 ? 'the server is not reachable right now — try again in a moment' : 'the server refused the request')
      }
    }
    if (!res.ok) {
      const err = json.error || {}
      // A signed-in request refused as unauthenticated means this session is over
      // (password changed or reset, membership disabled, token expired): the app
      // listens for this and returns to sign-in instead of failing screen by screen.
      if (res.status === 401 && tok && !path.startsWith('/auth/') && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('mz:session-ended', { detail: err.message }))
      }
      throw new ApiError(res.status, err.code, err.message, err.details)
    }
    return json
  },
  get(p: string, h?: Headers) { return this.request('GET', p, undefined, h) },
  post(p: string, b?: unknown, h?: Headers) { return this.request('POST', p, b, h) },
  patch(p: string, b?: unknown) { return this.request('PATCH', p, b) },
  put(p: string, b?: unknown) { return this.request('PUT', p, b) },
  del(p: string) { return this.request('DELETE', p) },

  // ── Auth ──
  async login(email: string, password: string, portal?: string) {
    const r = await this.post('/auth/login', { email, password, portal })
    this.token = r.token
    return r
  },
  async signup(email: string, password: string, name: string, company: string, acceptTerms = false) {
    const r = await this.post('/auth/signup', { email, password, name, company, acceptTerms })
    this.token = r.token
    return r
  },
  me() { return this.get('/me') },
  async changePassword(currentPassword: string, newPassword: string) {
    // The server signs out every other device and hands this one a fresh token.
    const r = await this.post('/auth/password', { currentPassword, newPassword })
    if (r?.token) this.token = r.token
    return r
  },
  /** New temporary password for a staff or client login (owner / adm.users). */
  async resetPassword(memberId: string): Promise<{ email: string; tempPassword: string }> { return this.post(`/members/${memberId}/reset-password`) },
  /** "Forgot password?": the server emails a link if that email has a login (same answer either way). */
  forgotPassword(email: string) { return this.post('/auth/forgot', { email }) },
  /** What a link from an email is for (screens/set-password.tsx). */
  linkInfo(token: string): Promise<{ purpose: 'reset' | 'invite'; name: string; email: string; workspace: string | null }> {
    return this.get(`/auth/link/${encodeURIComponent(token)}`)
  },
  /** Sets the password from an email link and signs in. */
  async useLink(token: string, password: string) {
    const r = await this.post(`/auth/link/${encodeURIComponent(token)}`, { password })
    this.token = r.token
    return r
  },
  /** Sends a staff or shop login's invite email again (a new 7-day link). */
  resendInvite(memberId: string) { return this.post(`/members/${memberId}/invite`) },
  /** The server's public Privacy Policy or Terms page (backend/src/legal.ts), Albanian first. */
  legalUrl(kind: 'privacy' | 'terms'): string { return `${BASE}/${kind}` },
  /** The Owner accepts the Terms and Privacy Policy for the workspace. */
  async acceptTerms(version: string): Promise<{ version: string; accepted: boolean; acceptedAt: string | null }> { return this.post('/legal/accept', { version }) },
  /** The app hit an error (prototype/error-report.ts). Never throws: there is nobody to tell. */
  async reportError(r: { message: string; stack?: string; path?: string; version?: string }): Promise<void> {
    try { await this.post('/errors', r) } catch { /* offline, or too many */ }
  },
  /** Operator only (OPERATOR_EMAILS): errors reported by the server and the apps. */
  async opsErrors(all = false): Promise<ErrorReport[]> { return (await this.get(`/ops/errors${all ? '?all=1' : ''}`)).errors },
  resolveError(id: string) { return this.post(`/ops/errors/${id}/resolve`) },
  /** The Owner's Magazin subscription and its invoices. */
  billing(): Promise<{ subscription: Subscription; invoices: SubscriptionInvoice[] }> { return this.get('/billing') },
  /** Operator: every company with its plan, and the bank details printed on invoices. */
  async opsClients(): Promise<{ clients: PlatformClient[]; payTo: PayTo }> { return this.get('/ops/clients') },
  updateClientPlan(id: string, plan: { price?: number; trialEndsOn?: string | null; paidUntil?: string | null; staffLimit?: number | null; note?: string }) { return this.patch(`/ops/clients/${id}`, plan) },
  markInvoicePaid(id: string, paidOn?: string) { return this.post(`/ops/invoices/${id}/paid`, paidOn ? { paidOn } : {}) },
  voidSubscriptionInvoice(id: string, reason: string) { return this.post(`/ops/invoices/${id}/void`, { reason }) },
  /** Owner: the workspace is deleted 30 days from now, unless cancelled (confirm = its name). Others: closes their own login at once. */
  deleteAccount(password: string, confirm?: string): Promise<{ ok: true; deleted: 'scheduled' | 'login'; on?: string }> { return this.post('/auth/delete-account', { password, confirm }) },
  /** Owner: keeps the workspace after all. */
  cancelDeletion() { return this.post('/auth/delete-account/cancel') },
  /**
   * Forgets this session here and ends it on the server, so a copy of the token
   * stops working too. `after` (forgetting the push token) is sent first, while the
   * session still works. Never throws: signing out works offline.
   */
  logout(after?: Promise<unknown>) {
    const tok = this.token
    this.token = null; orderSync.cursor = null
    if (tok) void Promise.resolve(after).catch(() => {}).then(() => this.post('/auth/logout', undefined, { authorization: `Bearer ${tok}` })).catch(() => {})
  },
  /** Every device signed in as this person, this one included, has to sign in again. */
  logoutEverywhere() { return this.post('/auth/logout-everywhere') },
  /** This phone's push token, so the server can notify it with the app closed (native-push.ts). */
  registerPush(token: string, platform: string, lang: string) { return this.post('/push/devices', { token, platform, lang }) },
  forgetPush(token: string) { return this.post('/push/devices/forget', { token }) },
  /** Short version stamp of everything this login can see; changes on any write (see live.ts). */
  pulse(): Promise<{ v: string }> { return this.get('/pulse') },

  // ── Reads ──
  async products(): Promise<Product[]> { return (await this.get('/products')).products.map(adaptProduct) },
  async businesses(): Promise<Business[]> { return (await this.get('/businesses')).businesses.map(adaptBusiness) },
  async orders(): Promise<Order[]> { return (await this.get('/orders')).orders.map(adaptOrder) },
  /**
   * The order list, kept current cheaply. The first call, and one every 15
   * minutes (to pick up renamed shops or drivers), loads the full list; calls
   * in between fetch only orders changed since the last call (GET /orders?since=)
   * and merge them into `current` by id.
   */
  async syncOrders(current: readonly Order[] | null): Promise<Order[]> {
    const delta = !!(current && orderSync.cursor && Date.now() - orderSync.fullAt < 15 * 60_000)
    const r = await this.get(delta ? `/orders?since=${encodeURIComponent(orderSync.cursor!)}` : '/orders')
    orderSync.cursor = r.cursor || null
    const fresh: Order[] = r.orders.map(adaptOrder)
    if (!delta || !r.delta) { orderSync.fullAt = Date.now(); return fresh }
    if (!fresh.length) return current as Order[]
    const byId = new Map(current!.map(o => [o.apiId, o]))
    for (const o of fresh) byId.set(o.apiId, o)
    return [...byId.values()].sort((a, b) => String(a.placedAt).localeCompare(String(b.placedAt)))
  },
  async team() { return (await this.get('/team')).members },
  async invoices() { return (await this.get('/invoices')).invoices },
  async invoice(id: string) { return this.get(`/invoices/${id}`) },
  /** A credit note with its frozen parties and lines (it cancels an invoice). */
  async creditNote(id: string) { return this.get(`/credit-notes/${id}`) },
  async creditNotes() { return (await this.get('/credit-notes')).creditNotes },
  /** Recompute the fiscal register: has any issued invoice or credit note changed? */
  /** The sales book (backend/src/sales-book.ts) for a month, "YYYY-MM". */
  async salesBook(month: string): Promise<SalesBook> { return (await this.get(`/fiscal/sales-book?month=${encodeURIComponent(month)}`)).salesBook },
  async purchaseBook(month: string): Promise<PurchaseBook> { return (await this.get(`/purchases?month=${encodeURIComponent(month)}`)).purchaseBook },
  async addPurchase(p: PurchaseInput): Promise<PurchaseRow> { return (await this.post('/purchases', p)).purchase },
  deletePurchase(id: string) { return this.del(`/purchases/${id}`) },
  async vatMonth(month: string): Promise<{ from: string; to: string; sales: number; purchases: number; payable: number }> { return (await this.get(`/fiscal/vat?month=${encodeURIComponent(month)}`)).vat },
  async fiscalJournal(): Promise<{ ok: boolean; documents: number; problems: string[]; beforeRegister: number }> { return (await this.get('/fiscal/journal')).journal },
  /** Fiscal receipts for deliveries to final consumers; orderId narrows to one order. */
  async fiscalReceipts(orderId?: string): Promise<FiscalReceipt[]> { return (await this.get(`/fiscal/receipts${orderId ? `?orderId=${encodeURIComponent(orderId)}` : ''}`)).receipts },
  async cancelReceipt(id: string, reason: string): Promise<FiscalReceipt> { return (await this.post(`/fiscal/receipts/${id}/cancel`, { reason })).receipt },
  voidInvoice(id: string, reason: string) { return this.post(`/invoices/${id}/void`, { reason }) },
  /** A payment booked by mistake: undone with the reason, never deleted (fin.payment). */
  undoPayment(id: string, reason: string) { return this.post(`/payments/${encodeURIComponent(id)}/undo`, { reason }) },
  async dashboard() { return this.get('/analytics/dashboard') },
  async activity(limit = 50): Promise<Json[]> { return (await this.get(`/activity?limit=${limit}`)).activity },
  async deliveries() { return (await this.get('/deliveries')).deliveries },
  async roles() { return (await this.get('/roles')).roles },

  // ── Order lifecycle ──
  /** opts.deliveryDate: one of WorkspaceInfo.deliveryDates (staff may give any day from today);
   *  opts.channel: how a staff-entered order came in (Phone, Email, Manual). */
  placeOrder(businessId: string, lines: OrderLineInput[], idemKey?: string, notes?: string, opts: { deliveryDate?: string; channel?: string } = {}) {
    return this.post('/orders', { businessId, lines, notes: notes || undefined, deliveryDate: opts.deliveryDate || undefined, channel: opts.channel || undefined },
      idemKey ? { 'idempotency-key': idemKey } : undefined)
  },
  /** Change an order before it is invoiced (shops: only while pending). Only the fields given change. */
  editOrder(id: string, body: { lines?: OrderLineInput[]; deliveryDate?: string; notes?: string }) { return this.patch(`/orders/${id}`, body) },
  approve(id: string) { return this.post(`/orders/${id}/approve`) },

  // ── Promotions (volume discounts) ──
  /** Staff: all of them. A shop: only those that apply to it today. */
  async promotions(): Promise<Promotion[]> { return (await this.get('/promotions')).promotions },
  // ── Driver cash and the shop statement ──
  /** The signed-in driver's door cash that day (default today). */
  async myCash(day?: string): Promise<{ day: string; payments: CashPayment[]; total: number; handover: CashDay | null }> { return this.get(`/cash/mine${day ? `?day=${day}` : ''}`) },
  async handOverCash(day: string): Promise<CashDay> { return (await this.post('/cash/mine/handover', { day })).handover },

  // ── Van sales (backend/src/van.ts) ──
  /** The driver's van with prices (null load: nothing loaded). */
  myVan(): Promise<{ load: VanLoad | null; pricing: VanPricing | null }> { return this.get('/van/mine') },
  async vanBack(): Promise<VanLoad> { return (await this.post('/van/mine/back')).load },
  /** Sell from the van: `key` is the sale's own id, so sending it again is safe. Returns the order and its printable invoice. */
  async sellFromVan(sale: VanSaleInput, key: string): Promise<{ order: Order; invoice: Json }> {
    const r = await this.post('/van/sales', sale, { 'idempotency-key': key })
    return { order: adaptOrder(r.order), invoice: r.invoice }
  },
  /** The printable invoice of one of this driver's van sales (the order's api id). */
  vanSaleInvoice(orderId: string): Promise<Json> { return this.get(`/van/sales/${encodeURIComponent(orderId)}/invoice`) },
  async vanLoads(): Promise<VanLoad[]> { return (await this.get('/van/loads')).loads },
  async loadVan(driverUserId: string, lines: OrderLineInput[]): Promise<VanLoad> { return (await this.post('/van/loads', { driverUserId, lines })).load },
  /** The warehouse counted what came back: { productId: n }; a product left out came back in full. */
  async checkVan(loadId: string, counts: Record<string, number>): Promise<VanLoad> { return (await this.post(`/van/loads/${encodeURIComponent(loadId)}/check`, { counts })).load },
  /** Every driver's cash on a day (YYYY-MM-DD) or in a month (YYYY-MM). */
  async driverCash(q: { day?: string; month?: string }): Promise<CashDay[]> { return (await this.get(`/cash/drivers?${q.month ? `month=${q.month}` : `day=${q.day || ''}`}`)).days },
  async confirmCash(driverId: string, day: string, counted: number, note?: string): Promise<CashDay> { return (await this.post('/cash/drivers/confirm', { driverId, day, counted, note: note || undefined })).day },
  async statement(businessId: string, from: string, to: string): Promise<Statement> { return adaptStatement((await this.get(`/businesses/${encodeURIComponent(businessId)}/statement?from=${from}&to=${to}`)).statement) },
  // ── Shop credit (money we owe a shop) ──
  /** What the shop can use or be paid back, and its history (Finance, or the shop's own login). */
  async shopCredit(businessId: string): Promise<ShopCredit> { return adaptCredit(await this.get(`/businesses/${encodeURIComponent(businessId)}/credit`)) },
  /** Pay the shop's credit back to it (fin.payment). Using it on an invoice is payInvoice(…, 'credit'). */
  async refundCredit(businessId: string, r: { amount: number; method: 'cash' | 'transfer'; reference?: string; note?: string }): Promise<ShopCredit> {
    return adaptCredit(await this.post(`/businesses/${encodeURIComponent(businessId)}/credit/refund`, { amount: r.amount, method: r.method, reference: r.reference || undefined, note: r.note || undefined }))
  },
  /** Door cash entered by mistake: take that much of an 'overpaid' credit back, with the reason. */
  async correctCredit(businessId: string, r: { creditId: string; amount: number; note: string }): Promise<ShopCredit> {
    return adaptCredit(await this.post(`/businesses/${encodeURIComponent(businessId)}/credit/correct`, r))
  },
  // ── Prices per shop ──
  /** Staff: one shop's (or every shop's) prices; a shop: its own. */
  async shopPrices(businessId?: string): Promise<ShopPriceRow[]> { return (await this.get(`/shop-prices${businessId ? `?businessId=${encodeURIComponent(businessId)}` : ''}`)).shopPrices },
  /** Set a shop's price for a product (or, with productId null, a percent off the whole catalog); replaces the one there was. */
  async saveShopPrice(p: { businessId: string; productId: string | null; kind: 'price' | 'pct'; value: number; endsOn?: string | null }): Promise<ShopPriceRow> { return (await this.post('/shop-prices', p)).shopPrice },
  deleteShopPrice(id: string) { return this.del(`/shop-prices/${id}`) },
  async shopPriceReport(month: string): Promise<ShopPriceReport> { return this.get(`/shop-prices/report?month=${month}`) },
  async createPromotion(p: PromotionInput): Promise<Promotion> { return (await this.post('/promotions', p)).promotion },
  async updatePromotion(id: string, p: PromotionInput): Promise<Promotion> { return (await this.patch(`/promotions/${id}`, p)).promotion },
  deletePromotion(id: string) { return this.del(`/promotions/${id}`) },

  // ── Standing orders ──
  async standingOrders(businessId?: string): Promise<StandingOrder[]> { return (await this.get(`/standing-orders${businessId ? `?businessId=${encodeURIComponent(businessId)}` : ''}`)).standingOrders },
  async createStanding(body: { businessId?: string; days: number[]; lines: OrderLineInput[]; notes?: string }): Promise<StandingOrder> { return (await this.post('/standing-orders', body)).standingOrder },
  async updateStanding(id: string, body: { days?: number[]; lines?: OrderLineInput[]; active?: boolean; notes?: string }): Promise<StandingOrder> { return (await this.patch(`/standing-orders/${id}`, body)).standingOrder },
  deleteStanding(id: string) { return this.del(`/standing-orders/${id}`) },
  invoiceOrder(id: string) { return this.post(`/orders/${id}/invoice`) },
  pick(id: string) { return this.post(`/orders/${id}/pick`) },
  /** cash: money the driver collected at the door, recorded as a cash payment on the invoice.
   *  empties: crates/kegs the shop gave back, by product id.
   *  returns: goods the shop gave back, by SKU; a credit note covers them before the cash is applied. */
  deliver(id: string, signedByName?: string, notes?: string, cash?: number, empties?: Record<string, number>, returns?: ReturnDraft, deliveredAt?: string) {
    return this.post(`/orders/${id}/deliver`, { signedByName: signedByName || 'Signed on delivery', notes: notes || undefined, cashCollected: cash || undefined, emptiesReturned: emptiesOf(empties), returns: returnsOf(returns), deliveredAt: deliveredAt || undefined })
  },
  // ── Returns at delivery ──
  /** open: only those the warehouse hasn't checked; month: YYYY-MM. A shop gets only its own. */
  async returns(q: { open?: boolean; month?: string } = {}): Promise<ReturnRecord[]> {
    return (await this.get(`/returns${q.open ? '?open=1' : q.month ? `?month=${q.month}` : ''}`)).returns
  },
  /** The warehouse counted `qty` of this return on the truck; refused or wrong goods go back into stock. */
  receiveReturn(id: string, qty: number) { return this.post(`/returns/${id}/receive`, { qty }) },
  // ── Empties (returnable crates and kegs) ──
  async empties(businessId?: string): Promise<{ balances: EmptiesBalance[]; total: { qty: number; value: number } }> { return this.get(`/empties${businessId ? `?businessId=${encodeURIComponent(businessId)}` : ''}`) },
  async emptiesHistory(businessId: string, productId?: string): Promise<EmptiesMovement[]> {
    return (await this.get(`/empties/history?businessId=${encodeURIComponent(businessId)}${productId ? `&productId=${encodeURIComponent(productId)}` : ''}`)).movements
  },
  /** A counted balance: the shop holds `count` of this product's crates now. */
  async countEmpties(businessId: string, productId: string, count: number, note?: string): Promise<EmptiesBalance[]> {
    return (await this.post('/empties/adjust', { businessId, productId, count, note: note || undefined })).balances
  },
  /** `credited`: what had been paid, now the shop's credit. */
  cancel(id: string, reason?: string): Promise<{ order: Json; credited?: number }> { return this.post(`/orders/${id}/cancel`, { reason: reason || 'cancelled' }) },
  assignDriver(id: string, driverUserId: string) { return this.post(`/orders/${id}/assign-driver`, { driverUserId }) },

  // Advance one stage based on current stage. Returns the API response.
  advanceOrder(order: Pick<Order, 'stage' | 'apiId'> & { client?: { contact?: string } }, proof?: DeliveryProof): Promise<Json> {
    switch (order.stage) {
      case 'pending':  return this.approve(order.apiId)
      case 'approved': return this.invoiceOrder(order.apiId)
      case 'picking':  return this.pick(order.apiId)
      case 'delivery': return this.deliver(order.apiId, proof?.signedByName || order.client?.contact, proof?.notes, Number(proof?.cash) || 0, emptiesOf(proof?.empties), proof?.returns, proof?.at)
      default: return Promise.reject(new ApiError(422, 'WRONG_STAGE', `cannot advance from ${order.stage}`))
    }
  },

  // ── Catalog writes ──
  createProduct(p: ProductInput) {
    // The backend requires a non-empty SKU; the form lets it be blank ("Auto").
    const sku = (p.sku && String(p.sku).trim())
      || `SKU-${Date.now().toString(36).toUpperCase()}`
    const body: Body = {
      sku, name: p.name,
      salePrice: Number(p.price) || 0,
      // The server checks it against the workspace's country (and defaults to its standard rate).
      ...(p.vat != null && p.vat !== '' ? { vatRate: Number(p.vat) } : {}),
      parLevel: Math.max(0, Math.round(Number(p.par) || 0)),
      openingStock: Math.max(0, Math.round(Number(p.stock) || 0)),
    }
    if (p.cat) body.category = p.cat
    if (p.brand) body.brand = p.brand
    if (p.supplier) body.supplier = p.supplier
    if (p.volume) body.volume = p.volume
    if (p.description) body.description = p.description
    if (p.unit) body.unit = p.unit
    if (p.barcode) body.barcode = p.barcode
    if (Number(p.abv) > 0) body.abv = Number(p.abv)
    if (p.image) body.imageUrl = p.image
    if (Number(p.cost) > 0) body.costPrice = Number(p.cost)
    if (Number(p.unitsPerCase) > 0) body.unitsPerCase = Math.round(Number(p.unitsPerCase))
    if (Number(p.minOrder) > 0) body.minOrderQty = Math.round(Number(p.minOrder))
    if (Number(p.reorderQty) >= 0 && p.reorderQty !== '') body.reorderQty = Math.round(Number(p.reorderQty))
    if (typeof p.active === 'boolean') body.active = p.active
    if (typeof p.featured === 'boolean') body.featured = p.featured
    if (typeof p.perishable === 'boolean') body.perishable = p.perishable
    if (typeof p.requiresAge === 'boolean') body.ageRestricted = p.requiresAge
    if (typeof p.returnable === 'boolean') body.returnable = p.returnable
    if (Number(p.deposit) > 0) body.deposit = Number(p.deposit)
    return this.post('/products', body)
  },
  updateProduct(id: string, p: ProductInput) {
    const body: Body = {}
    if (p.name != null) body.name = p.name
    if (p.price != null) body.salePrice = Number(p.price)
    if (p.par != null) body.parLevel = Math.max(0, Math.round(Number(p.par)))
    if (p.vat != null && p.vat !== '') body.vatRate = Number(p.vat)
    if (p.cat != null) body.category = p.cat
    if (p.brand != null) body.brand = p.brand
    if (p.supplier != null) body.supplier = p.supplier
    if (p.volume != null) body.volume = p.volume
    if (p.description != null) body.description = p.description
    if (p.unit != null) body.unit = p.unit
    if (p.barcode != null) body.barcode = p.barcode
    if (Number(p.abv) > 0) body.abv = Number(p.abv)
    if (p.image != null) body.imageUrl = p.image
    // 0 clears the cost (unknown; the margin then estimates it). Leave it out to keep the cost as it is.
    if (p.cost != null) body.costPrice = Math.max(0, Number(p.cost) || 0)
    if (Number(p.unitsPerCase) > 0) body.unitsPerCase = Math.round(Number(p.unitsPerCase))
    if (Number(p.minOrder) > 0) body.minOrderQty = Math.round(Number(p.minOrder))
    if (p.reorderQty != null && p.reorderQty !== '') body.reorderQty = Math.max(0, Math.round(Number(p.reorderQty) || 0))
    if (typeof p.active === 'boolean') body.active = p.active
    if (typeof p.featured === 'boolean') body.featured = p.featured
    if (typeof p.perishable === 'boolean') body.perishable = p.perishable
    if (typeof p.requiresAge === 'boolean') body.ageRestricted = p.requiresAge
    if (typeof p.returnable === 'boolean') body.returnable = p.returnable
    if (p.deposit != null && p.deposit !== '') body.deposit = Number(p.deposit) || 0
    return this.patch(`/products/${id}`, body)
  },
  deleteProduct(id: string) { return this.del(`/products/${id}`) },
  receiveStock(id: string, qty: number | string, note?: string) { return this.post(`/products/${id}/receive`, { qty: Number(qty), note }) },

  // ── Workspace (the supplier's company details) ──
  async workspace(): Promise<WorkspaceInfo> { return (await this.get('/workspace')).workspace },
  async updateWorkspace(w: { country?: string; name?: string; vatId?: string; vatNumber?: string; exemptNote?: string; fiscalMode?: string; fiscalUnit?: string; fiscalPos?: string; address?: string; phone?: string; email?: string; iban?: string; invoiceNote?: string; deliveryDays?: number[]; orderCutoff?: string; minOrder?: number }): Promise<WorkspaceInfo> {
    return (await this.patch('/workspace', w)).workspace
  },
  /** Owner: everything the workspace holds, as one JSON document (backend/src/workspace-data.ts). */
  exportWorkspace(): Promise<Json> { return this.get('/workspace/export') },

  /** Catalog import (see screens/product-import.tsx). dryRun: check only, save nothing. */
  importProducts(rows: Record<string, string>[], dryRun: boolean) { return this.post('/products/import', { rows, dryRun }) },

  // ── Business writes ──
  createBusiness(b: BusinessInput) {
    const s = (v: unknown) => { const str = (v == null ? '' : String(v)).trim(); return str || undefined }
    const terms = Number(b.paymentTerms)
    const body: Body = {
      name: b.name, city: s(b.city) || '', tier: b.tier || 'Silver',
      creditLimit: Number(b.limit) || 0,
    }
    if (s(b.contact)) body.contactName = s(b.contact)
    if (s(b.email)) body.email = s(b.email)
    if (s(b.phone)) body.phone = s(b.phone)
    if (s(b.address)) body.address = s(b.address)
    if (s(b.vatId)) body.vatId = s(b.vatId)
    if (s(b.vatNumber)) body.vatNumber = s(b.vatNumber)
    if (b.kind) body.kind = b.kind
    if (s(b.notes)) body.notes = s(b.notes)
    if ([0, 7, 14, 30, 60, 90].includes(terms)) body.paymentTermsDays = terms
    return this.post('/businesses', body)
  },
  updateBusiness(id: string, b: BusinessInput) {
    // A box left blank clears the optional field (sent as ''); a missing field is left alone.
    // The city is required, so a blank one is not sent.
    const s = (v: unknown) => { const str = (v == null ? '' : String(v)).trim(); return str || undefined }
    const body: Body = {}
    if (b.name != null) body.name = b.name
    if (s(b.city)) body.city = s(b.city)
    if (b.tier != null) body.tier = b.tier
    if (b.contact != null) body.contactName = s(b.contact) ?? ''
    if (b.email != null) body.email = s(b.email) ?? ''
    if (b.phone != null) body.phone = s(b.phone) ?? ''
    if (b.address != null) body.address = s(b.address) ?? ''
    if (b.vatId != null) body.vatId = s(b.vatId) ?? ''
    if (b.vatNumber != null) body.vatNumber = s(b.vatNumber) ?? ''
    if (b.kind) body.kind = b.kind
    if (b.notes != null) body.notes = s(b.notes) ?? ''
    if (b.limit != null) body.creditLimit = Number(b.limit)
    const terms = Number(b.paymentTerms)
    if ([0, 7, 14, 30, 60, 90].includes(terms)) body.paymentTermsDays = terms
    return this.patch(`/businesses/${id}`, body)
  },
  deleteBusiness(id: string) { return this.del(`/businesses/${id}`) },
  async contacts(businessId: string) { return (await this.get(`/businesses/${businessId}/contacts`)).contacts },
  addContact(businessId: string, c: { name?: string; email: string; password?: string }) { return this.post(`/businesses/${businessId}/contacts`, c) },

  // ── Team writes ──
  invite(m: Body) { return this.post('/team', m) },
  inviteEmployee({ name, email, phone, role }: EmployeeInput) {
    return this.post('/team', {
      name, email, phone: phone || undefined,
      memberType: 'employee', roleKey: role || 'manager',
    })
  },
  updateMember(id: string, body: Body) { return this.patch(`/team/${id}`, body) },
  removeMember(id: string) { return this.del(`/team/${id}`) },

  // ── Finance writes ──
  /** method 'credit' pays from the shop's credit (it must have that much: NOT_ENOUGH_CREDIT). */
  payInvoice(id: string, amount: number | string, method?: string, reference?: string) {
    return this.post(`/invoices/${id}/payments`, {
      amount: Number(amount), method: method || 'transfer',
      reference: reference || undefined,
    })
  },

  adapters: { adaptProduct, adaptBusiness, adaptOrder, adaptStatement, adaptCredit },
}

/** Whole positive counts only; undefined when there are none (keeps the request as it was). */
function emptiesOf(e?: Record<string, number | string>): Record<string, number> | undefined {
  const out = Object.fromEntries(Object.entries(e || {}).map(([k, v]) => [k, Math.round(Number(v) || 0)]).filter(([, v]) => (v as number) > 0))
  return Object.keys(out).length ? out : undefined
}

function adaptProduct(r: Json) {
  return {
    id: r.id, sku: r.sku, name: r.name,
    cat: r.category || 'Other',
    brand: r.brand || '',
    supplier: r.supplier || '',
    volume: r.volume || '',
    unit: r.unit || 'bottle',
    description: r.description || '',
    barcode: r.barcode || '',
    price: Number(r.sale_price),
    cost: Number(r.cost_price) || 0,
    stock: Number(r.on_hand) || 0,
    reserved: Number(r.reserved) || 0,
    available: r.available != null ? Number(r.available) : (Number(r.on_hand) || 0) - (Number(r.reserved) || 0),
    par: Number(r.par_level) || 0,
    reorderQty: Number(r.reorder_qty) || 0,
    minOrder: Number(r.min_order_qty) || 1,
    unitsPerCase: Number(r.units_per_case) || 1,
    vat: Number(r.vat_rate),
    active: r.active !== false,
    featured: !!r.featured,
    perishable: !!r.perishable,
    requiresAge: !!r.age_restricted,
    returnable: !!r.returnable,
    deposit: Number(r.deposit) || 0,
    image: r.image_url || '',
    createdAt: r.created_at || null,
    updatedAt: r.updated_at || null,
  }
}

function adaptBusiness(r: Json) {
  return {
    id: r.id, code: r.code, name: r.name, city: r.city,
    tier: r.tier, contact: r.contactName || r.contact_name || '',
    address: r.address || '', vatId: r.vat_id || '', vatNumber: r.vat_number || '', kind: (r.kind || 'business') as 'business' | 'consumer', terms: Number(r.paymentTermsDays ?? r.payment_terms_days ?? 30),
    email: r.email || '', phone: r.phone || '',
    /** The supplier's internal notes (staff only; a shop's own login never gets them). */
    notes: r.notes || '',
    limit: Number(r.creditLimit ?? r.credit_limit ?? 0),
    balance: Number(r.balance ?? 0),
    /** Shop credit: what we owe it (backend/src/shop-credit.ts); balance is what it owes. */
    credit: Number(r.credit ?? 0) || 0,
    color: r.color || colorFor(r.id),
  }
}

function adaptOrder(r: Json) {
  const lines: OrderLine[] = (r.lines || []).map((l: Json) => ({
    sku: l.sku, name: l.name, qty: Number(l.qty), price: Number(l.price),
    ...(l.vat_rate != null && l.vat_rate !== '' ? { vat: Number(l.vat_rate) } : {}),
    ...(Number(l.discount_pct) > 0 ? { listPrice: Number(l.list_price), discountPct: Number(l.discount_pct) } : {}),
    ...(Number(l.returned) > 0 ? { returned: Number(l.returned) } : {}),
  }))
  return {
    id: r.code,            // human code for display + matching in the UI
    apiId: r.id,           // real uuid for API calls
    clientId: r.business_id,
    client: { id: r.business_id, name: r.business_name, city: r.city, tier: r.tier || '', color: r.color || colorFor(r.business_id) },
    total: Number(r.total),
    /** Still to pay on its invoice (null before invoicing): what the driver collects. */
    amountDue: r.amount_due == null ? null : Number(r.amount_due),
    /** A credit note cancelled its invoice (after delivery): nothing of it counts as sold (margin.ts). */
    invoiceCancelled: !!r.invoice_cancelled,
    items: Number(r.item_count) || lines.reduce((s, l) => s + l.qty, 0),
    placed: fmtTime(r.placed_at),
    placedAt: r.placed_at || null,
    /** "YYYY-MM-DD" the shop expects it; null for orders from before delivery schedules. */
    deliveryDate: (r.delivery_date || null) as string | null,
    /** Set when a standing order placed it. */
    standingOrderId: (r.standing_order_id || null) as string | null,
    /** Sold from this van load (backend/src/van.ts): delivered and invoiced at the door. */
    vanLoadId: (r.van_load_id || null) as string | null,
    approvedAt: r.approved_at || null,
    invoicedAt: r.invoiced_at || null,
    pickedAt: r.picked_at || null,
    deliveredAt: r.delivered_at || null,
    driverId: r.driver_user_id || null,
    channel: r.channel, priority: r.priority, stage: r.stage, notes: r.notes || '',
    driver: r.driver_name || null,
    lines,
  }
}

const num = (v: unknown) => Number(v) || 0
function adaptStatement(s: Json): Statement {
  return {
    ...s, opening: num(s.opening), closing: num(s.closing),
    totals: { debit: num(s.totals?.debit), credit: num(s.totals?.credit) },
    lines: (s.lines || []).map((l: Json) => ({ ...l, debit: num(l.debit), credit: num(l.credit), balance: num(l.balance), ...(l.amount != null ? { amount: num(l.amount) } : {}) })),
  }
}
function adaptCredit(c: Json): ShopCredit {
  return {
    available: Math.max(0, num(c?.available)),
    movements: (c?.movements || []).map((m: Json) => ({ ...m, amount: num(m.amount), ...(m.correctable != null ? { correctable: num(m.correctable) } : {}) })),
  }
}

/** Frontend domain shapes — exactly what the adapters produce. */
export type Product = ReturnType<typeof adaptProduct>
export type Business = ReturnType<typeof adaptBusiness>
/** price is what the shop pays per unit, VAT included; vat is the rate it was sold at (%); listPrice + discountPct only when a promotion applied;
 *  returned: units the shop gave back at delivery (only when some were). */
export interface OrderLine { sku: string; name: string; qty: number; price: number; vat?: number; listPrice?: number; discountPct?: number; returned?: number }
export type Order = ReturnType<typeof adaptOrder>
export type Stage = 'pending' | 'approved' | 'picking' | 'delivery' | 'delivered' | 'cancelled'

export { ApiError }
export default api
