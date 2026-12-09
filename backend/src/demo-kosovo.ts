// demo-kosovo.ts — a ready-to-show Kosovo workspace for demos and testing on
// a phone: a drinks distributor in Prishtinë with Albanian staff, ten shops
// and bars across Kosovo (each with a portal login), local products at 18% /
// 8% VAT, and ~2½ months of orders. Most are delivered and paid; some are
// overdue; a few wait at every pipeline step, so every role has work. One shop
// paid an order in advance and gave a case back: it has shop credit.
//
//   npm run demo:kosovo        (uses DATABASE_PATH like the server; safe to re-run)
//   DEMO_RESET=1 npm run demo:kosovo   deletes the demo workspace and builds it again
//
// Everything goes through the real API (in-process), then the order dates are
// spread over the past weeks so the dashboard and analytics have history.
// All logins use the password printed at the end.
import { randomInt } from 'node:crypto'
import type { InjectOptions } from 'fastify'
import { buildApp } from './app.ts'
import { db, migrate } from './db.ts'
import { createHash } from 'node:crypto'
import { canonical } from './fiscal-docs.ts'
import { features } from './features.ts'

const PW = 'Dardania-2026'
const DOMAIN = 'dardania-demo.com'
const OWNER = { name: 'Agron Shala', email: `pronari@${DOMAIN}` }
const COMPANY = 'Dardania Pije sh.p.k.'

const STAFF = [
  { name: 'Arben Krasniqi', email: `menaxheri@${DOMAIN}`, role: 'manager', phone: '+383 44 210 301' },
  { name: 'Blerta Gashi', email: `financa@${DOMAIN}`, role: 'finance', phone: '+383 44 210 302' },
  { name: 'Driton Hoxha', email: `magazina@${DOMAIN}`, role: 'warehouse', phone: '+383 44 210 303' },
  { name: 'Valon Berisha', email: `shoferi@${DOMAIN}`, role: 'driver', phone: '+383 44 210 304' },
  { name: 'Fatos Morina', email: `shoferi2@${DOMAIN}`, role: 'driver', phone: '+383 44 210 305' },
]

const SHOPS = [
  { name: 'Market Liria', city: 'Prishtinë', address: 'Rr. Agim Ramadani 15', contact: 'Besnik Rexhepi', tier: 'Gold', limit: 6000, terms: 30, login: 'liria' },
  { name: 'Kafe Bar Sheshi', city: 'Prishtinë', address: 'Sheshi Skënderbeu 3', contact: 'Edona Bytyqi', tier: 'Silver', limit: 2500, terms: 15, login: 'sheshi' },
  { name: 'Restorant Te Ura', city: 'Prizren', address: 'Rr. Shën Kolli 8', contact: 'Ilir Kabashi', tier: 'Platinum', limit: 9000, terms: 30, login: 'teura' },
  { name: 'Market Arbëria', city: 'Pejë', address: 'Rr. Mbretëresha Teutë 41', contact: 'Shpresa Lleshi', tier: 'Gold', limit: 5000, terms: 30, login: 'arberia' },
  { name: 'Hotel Bjeshkët', city: 'Pejë', address: 'Rr. e Rugovës 2', contact: 'Gent Haxhiu', tier: 'Platinum', limit: 8000, terms: 45, login: 'bjeshket' },
  { name: 'Pizzeria Napoli', city: 'Gjakovë', address: 'Rr. Nëna Terezë 22', contact: 'Arta Dervishi', tier: 'Silver', limit: 2000, terms: 15, login: 'napoli' },
  { name: 'Kafe Diamond', city: 'Ferizaj', address: 'Rr. Dëshmorët e Kombit 7', contact: 'Kujtim Sylejmani', tier: 'Bronze', limit: 1500, terms: 7, login: 'diamond' },
  { name: 'Market Ylli', city: 'Gjilan', address: 'Rr. Adem Jashari 104', contact: 'Teuta Musliu', tier: 'Gold', limit: 4500, terms: 30, login: 'ylli' },
  { name: 'Mini Market Besa', city: 'Mitrovicë', address: 'Rr. Mbretëreshë Teuta 9', contact: 'Fisnik Osmani', tier: 'Silver', limit: 2000, terms: 15, login: 'besa' },
  { name: 'Restorant Lisi', city: 'Fushë Kosovë', address: 'Rr. Nënë Tereza 56', contact: 'Mimoza Ahmeti', tier: 'Gold', limit: 4000, terms: 30, login: 'lisi' },
]

// sku, name, category, price (with VAT), VAT %, cost, stock, par, unit, units per case, brand, volume
const PRODUCTS: [string, string, string, number, number, number, number, number, string, number, string, string][] = [
  ['BIR-001', 'Birra Peja 0.5L × 20', 'Beer', 14.40, 18, 10.20, 420, 60, 'case', 20, 'Birra Peja', '0.5L'],
  ['BIR-002', 'Birra Peja kanaçe 0.5L × 24', 'Beer', 18.90, 18, 13.40, 300, 50, 'case', 24, 'Birra Peja', '0.5L'],
  ['BIR-003', 'Birra Prishtina 0.5L × 20', 'Beer', 13.80, 18, 9.70, 360, 60, 'case', 20, 'Birra Prishtina', '0.5L'],
  ['BIR-004', 'Birra Peja Dark 0.33L × 24', 'Beer', 17.50, 18, 12.30, 18, 30, 'case', 24, 'Birra Peja', '0.33L'],
  ['UJE-001', 'Ujë Rugove 0.5L × 12', 'Water', 3.60, 18, 2.30, 800, 120, 'case', 12, 'Rugove', '0.5L'],
  ['UJE-002', 'Ujë Rugove 1.5L × 6', 'Water', 2.70, 18, 1.70, 650, 100, 'case', 6, 'Rugove', '1.5L'],
  ['UJE-003', 'Ujë mineral i gazuar 0.25L × 24', 'Water', 7.20, 18, 4.80, 240, 40, 'case', 24, '', '0.25L'],
  ['LEN-001', 'Lëng molle 1L × 12', 'Juice', 13.20, 18, 8.90, 210, 40, 'case', 12, 'Frutomania', '1L'],
  ['LEN-002', 'Lëng portokalli 0.2L × 24', 'Juice', 11.50, 18, 7.60, 260, 40, 'case', 24, 'Frutomania', '0.2L'],
  ['PIJ-001', 'Coca-Cola kanaçe 0.33L × 24', 'Soft drinks', 14.40, 18, 10.10, 380, 60, 'case', 24, 'Coca-Cola', '0.33L'],
  ['PIJ-002', 'Fanta portokall 1.5L × 6', 'Soft drinks', 7.80, 18, 5.30, 260, 40, 'case', 6, 'Fanta', '1.5L'],
  ['PIJ-003', 'Ice tea pjeshkë 0.5L × 12', 'Soft drinks', 9.60, 18, 6.40, 12, 30, 'case', 12, '', '0.5L'],
  ['VER-001', 'Verë e kuqe Vranac 0.75L × 6', 'Wine', 27.00, 18, 18.50, 220, 20, 'case', 6, 'Stone Castle', '0.75L'],
  ['VER-002', 'Verë e bardhë Smederevka 0.75L × 6', 'Wine', 22.80, 18, 15.20, 200, 20, 'case', 6, 'Stone Castle', '0.75L'],
  ['ALK-001', 'Raki rrushi 0.7L', 'Spirits', 9.50, 18, 6.10, 260, 24, 'bottle', 1, '', '0.7L'],
  ['ALK-002', 'Uiski 0.7L', 'Spirits', 18.90, 18, 13.20, 200, 12, 'bottle', 1, '', '0.7L'],
  ['KAF-001', 'Kafe espresso kokërr 1kg', 'Coffee & Tea', 16.50, 18, 11.00, 260, 25, 'kg', 1, '', '1kg'],
  ['KAF-002', 'Çaj mali 50g × 20', 'Coffee & Tea', 12.00, 18, 7.80, 220, 15, 'box', 20, '', '50g'],
  ['USH-001', 'Çips me kripë 150g × 20', 'Snacks', 19.00, 18, 12.80, 240, 20, 'box', 20, '', '150g'],
  ['USH-002', 'Kikirikë të pjekur 100g × 30', 'Snacks', 15.00, 18, 9.90, 220, 20, 'box', 30, '', '100g'],
  ['TJE-001', 'Qumësht 1L × 12', 'Other', 10.20, 8, 7.90, 200, 40, 'case', 12, 'Vita', '1L'],
  ['TJE-002', 'Sheqer 1kg × 10', 'Other', 9.00, 8, 6.80, 160, 30, 'case', 10, '', '1kg'],
]

// ── Helpers ───────────────────────────────────────────────────────────────
const app = await buildApp({ logger: false })
type Json = any // eslint-disable-line @typescript-eslint/no-explicit-any
async function call(method: NonNullable<InjectOptions['method']>, url: string, tok?: string, body?: unknown): Promise<Json> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  const json = res.body ? JSON.parse(res.body) : {}
  if (res.statusCode >= 400) throw new Error(`${method} ${url} → ${res.statusCode} ${JSON.stringify(json.error || json)}`)
  return json
}
const login = async (email: string, portal: string) => (await call('POST', '/auth/login', undefined, { email, password: PW, portal })).token as string
const pick = <T>(xs: T[]) => xs[randomInt(xs.length)]
const sqlTime = (d: Date) => d.toISOString().replace('T', ' ').slice(0, 19)
const sqlDate = (d: Date) => d.toISOString().slice(0, 10)
const at = (daysAgo: number, hour: number, min = randomInt(60)) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - daysAgo); d.setUTCHours(hour - 2, min, randomInt(60), 0); return d }
const plusHours = (d: Date, h: number) => new Date(d.getTime() + h * 3600_000)

/** A valid Kosovo IBAN (XK + check digits + 16 digits). */
function kosovoIban(bban: string) {
  const digits = (bban + 'XK00').replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
  let rem = 0
  for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97
  return `XK${String(98 - rem).padStart(2, '0')}${bban}`
}

// ── Build ─────────────────────────────────────────────────────────────────
// Already here: left as it is, unless DEMO_RESET=1 asks to start it again. Then the
// demo owner deletes the workspace (POST /auth/delete-account: everything in it, and
// the logins that belong only to it) and it is built anew, with today's dates.
if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(OWNER.email)) {
  if (process.env.DEMO_RESET !== '1') {
    console.log(`The Kosovo demo is already here. Sign in as ${OWNER.email} / ${PW}. (DEMO_RESET=1 builds it again.)`)
    printLogins()
    process.exit(0)
  }
  const old = await call('POST', '/auth/login', undefined, { email: OWNER.email, password: PW, portal: 'owner' })
  await call('POST', '/auth/delete-account', old.token, { password: PW, confirm: old.workspace.name })
  console.log(`Deleted the old "${old.workspace.name}" and its logins.`)
}

console.log(`Building "${COMPANY}"…`)
const owner = (await call('POST', '/auth/signup', undefined, { ...OWNER, password: PW, company: COMPANY, acceptTerms: true })).token as string
await call('PATCH', '/workspace', owner, {
  country: 'XK', name: COMPANY, vatId: '811234567', address: 'Rr. Lidhja e Prizrenit 12, 10000 Prishtinë',
  phone: '+383 38 555 120', email: `info@${DOMAIN}`, iban: kosovoIban('1212012345678906'),
  invoiceNote: 'NUI 811234567 · Nr. TVSH 330123456 · Regjistruar në ARBK, Prishtinë',
})

for (const s of STAFF) await call('POST', '/team', owner, { name: s.name, email: s.email, roleKey: s.role, phone: s.phone, password: PW })

// Barcodes for scanning: EAN-13 in the 20–29 range GS1 keeps for in-store
// codes, so they never collide with a real product's.
const ean13 = (i: number) => {
  const body = `20${String(1000000000 + i * 7919).slice(-10)}`
  const sum = [...body].reduce((n, d, k) => n + Number(d) * (k % 2 ? 3 : 1), 0)
  return body + ((10 - (sum % 10)) % 10)
}
const imported = await call('POST', '/products/import', owner, {
  rows: PRODUCTS.map(([sku, name, category, salePrice, vatRate, costPrice, openingStock, parLevel, unit, unitsPerCase, brand, volume], i) =>
    ({ sku, name, category, salePrice, vatRate, costPrice, openingStock, parLevel, unit, unitsPerCase, brand, volume, barcode: ean13(i + 1) })),
})
if (!imported.applied) throw new Error(`product import failed: ${JSON.stringify(imported.errors)}`)

const shops: { id: string; name: string; token: string; tier: string }[] = []
for (const [i, s] of SHOPS.entries()) {
  const b = (await call('POST', '/businesses', owner, {
    name: s.name, city: s.city, address: s.address, contactName: s.contact, tier: s.tier,
    vatId: String(810000100 + i * 1371), email: `${s.login}@${DOMAIN}`, phone: `+383 49 ${300 + i} ${String(100 + i * 7).padStart(3, '0')}`,
    creditLimit: s.limit, paymentTermsDays: s.terms,
  })).business
  await call('POST', `/businesses/${b.id}/contacts`, owner, { name: s.contact, email: `${s.login}@${DOMAIN}`, password: PW })
  shops.push({ id: b.id, name: s.name, token: await login(`${s.login}@${DOMAIN}`, 'client'), tier: s.tier })
}

const [manager, finance, warehouse, driver1, driver2] = await Promise.all(STAFF.map((s) => login(s.email, 'staff')))
const driverIds = STAFF.filter((s) => s.role === 'driver').map((s) => (db.prepare('SELECT id FROM users WHERE email = ?').get(s.email) as { id: string }).id)
/** The login of the driver /pick gave the order (dispatch.ts): only they may deliver it. */
const driverOf = (orderId: string) =>
  (db.prepare('SELECT driver_user_id FROM orders WHERE id = ?').get(orderId) as { driver_user_id: string | null }).driver_user_id === driverIds[1] ? driver2 : driver1
// Delivery zones (dispatch.ts): Valon drives the Prishtinë area, Fatos the west.
// Ferizaj and Gjilan have no driver, so their orders go to whoever is less busy.
const team = (await call('GET', '/team', owner)).members as { id: string; email: string }[]
const ZONES: Record<string, string[]> = { [`shoferi@${DOMAIN}`]: ['Prishtinë', 'Fushë Kosovë', 'Mitrovicë'], [`shoferi2@${DOMAIN}`]: ['Prizren', 'Pejë', 'Gjakovë'] }
for (const m of team) if (ZONES[m.email]) await call('PATCH', `/team/${m.id}`, owner, { zones: ZONES[m.email] })
const products = (await call('GET', '/products', owner)).products as { id: string; sku: string; category: string }[]
// Glass-bottle beer comes in crates the shops give back (empties.ts). The value is a demo figure.
for (const p of products) if (['BIR-001', 'BIR-003'].includes(p.sku)) await call('PATCH', `/products/${p.id}`, owner, { returnable: true, deposit: 3 })
// Each shop has its usual range; the two deliberately low-stock lines stay out so the alerts have something to show.
const favourites = (shop: number) => products.filter((p, i) => (i + shop) % 3 !== 0 && !['BIR-004', 'PIJ-003'].includes(p.sku))

// Orders: [days ago placed, how far it got]. Delivered history first, then open work.
type Stop = 'pending' | 'approved' | 'picking' | 'delivery' | 'delivered'
const plan: [number, Stop][] = []
for (let d = 75; d >= 3; d -= randomInt(1, 3)) plan.push([d, 'delivered'])
plan.push([2, 'delivered'], [1, 'delivery'], [1, 'delivery'], [0, 'delivery'], [1, 'picking'], [0, 'picking'], [0, 'approved'], [0, 'approved'], [0, 'pending'], [0, 'pending'], [0, 'pending'])

// One regular (Restorant Lisi) stopped ordering a month ago, so the dashboard's
// "shops that stopped ordering" signal has something to show (src/prototype/insights.ts).
const QUIET = SHOPS.findIndex((s) => s.login === 'lisi')
let n = 0
for (const [daysAgo, upTo] of plan) {
  let si = daysAgo >= 30 && randomInt(3) === 0 ? QUIET : randomInt(shops.length)
  if (daysAgo < 30 && si === QUIET) si = (si + 1) % shops.length
  const shop = shops[si]
  const range = favourites(si)
  const lines = Array.from({ length: randomInt(2, 6) }, () => ({ productId: pick(range).id, qty: randomInt(1, 8) }))
  const notes = randomInt(6) === 0 ? pick(['Dërgojeni para orës 10:00, ju lutem.', 'Telefononi kur të arrini.', 'Hyrja nga oborri i pasmë.']) : undefined
  const viaPortal = randomInt(3) > 0
  const placed = viaPortal
    ? await call('POST', '/orders', shop.token, { lines, notes })
    : await call('POST', '/orders', owner, { businessId: shop.id, lines, notes, channel: 'Phone' })
  const id = placed.order.id as string
  const t0 = at(daysAgo, randomInt(8, 16))
  const times: Partial<Record<Stop, Date>> = { pending: t0 }
  const steps: [Stop, () => Promise<unknown>][] = [
    ['approved', () => call('POST', `/orders/${id}/approve`, manager)],
    ['picking', () => call('POST', `/orders/${id}/invoice`, finance)],
    // Picking gives the order its driver: the shop's zone, else the less busy one; only that driver delivers it.
    ['delivery', () => call('POST', `/orders/${id}/pick`, warehouse)],
    ['delivered', () => call('POST', `/orders/${id}/deliver`, driverOf(id), { signedByName: pick(['Besnik', 'Edona', 'Ilir', 'Shpresa', 'Gent', 'Arta']), emptiesReturned: emptiesBack(shop.id) })],
  ]
  const order: Stop[] = ['pending', 'approved', 'picking', 'delivery', 'delivered']
  let h = 0
  for (const [stage, run] of steps) {
    if (order.indexOf(stage) > order.indexOf(upTo)) break
    await run()
    h += stage === 'delivered' ? randomInt(3, 20) : randomInt(1, 4)
    times[stage] = plusHours(t0, h)
  }
  backdate(id, times)
  n++
}

// Payments: older invoices are mostly paid; a few are partly paid or overdue.
const invoices = (await call('GET', '/invoices', finance)).invoices as { id: string; order_id: string; total: number; issue_date: string }[]
for (const inv of invoices) {
  const age = (Date.now() - Date.parse(inv.issue_date)) / 86400_000
  const roll = randomInt(10)
  if (age < 10 || roll === 0) continue                                  // not yet paid, or overdue
  const amount = roll === 1 ? Math.round(inv.total * 50) / 100 : inv.total
  await call('POST', `/invoices/${inv.id}/payments`, finance, { amount, method: pick(['transfer', 'transfer', 'cash', 'card']), reference: `PAG-${randomInt(10000, 99999)}` })
  const paidOn = new Date(Date.parse(inv.issue_date) + Math.min(age - 1, randomInt(3, 25)) * 86400_000)
  db.prepare('UPDATE payments SET received_on = ?, created_at = ? WHERE invoice_id = ?').run(sqlDate(paidOn), sqlTime(paidOn), inv.id)
}

// Volume discounts the shops see in their catalog (routes/promotions.ts).
const bySku = (sku: string) => products.find((p) => p.sku === sku)!.id
await call('POST', '/promotions', owner, { name: 'Birra Peja 10+', productId: bySku('BIR-001'), minQty: 10, discountPct: 8 })
await call('POST', '/promotions', owner, { name: 'Ujë me shumicë', category: 'Water', minQty: 20, discountPct: 5 })
await call('POST', '/promotions', owner, { name: 'Klientët Gold & Platinum', minQty: 1, discountPct: 2, tiers: ['Gold', 'Platinum'] })

// Market Liria restocks every Monday and Thursday without asking (routes/standing.ts).
const liria = shops[SHOPS.findIndex((x) => x.login === 'liria')]
await call('POST', '/standing-orders', liria.token, {
  days: [1, 4], notes: 'Porosia e zakonshme e javës',
  lines: favourites(0).filter((p) => ['Beer', 'Water', 'Soft drinks'].includes(p.category)).slice(0, 4).map((p) => ({ productId: p.id, qty: 4 })),
})

// The invoices were backdated above, which the fiscal register rightly sees as
// "changed after issue". Demo data only: rebuild this workspace's register in
// issue order. (Real documents are sealed once, when issued, and never again.)
{
  const wsId = (db.prepare('SELECT workspace_id FROM workspace_members wm JOIN users u ON u.id = wm.user_id WHERE u.email = ?').get(OWNER.email) as { workspace_id: string }).workspace_id
  db.exec('DROP TRIGGER IF EXISTS fiscal_journal_no_delete')
  db.prepare('DELETE FROM fiscal_journal WHERE workspace_id = ?').run(wsId)
  migrate() // puts the trigger back
  let prev = '0'.repeat(64)
  const lines = (orderId: string) => db.prepare('SELECT sku, name_at_purchase AS description, qty, unit_price, vat_rate, line_total, discount_pct FROM order_lines WHERE order_id = ?').all(orderId) as never[]
  for (const i of db.prepare('SELECT * FROM invoices WHERE workspace_id = ? ORDER BY issue_date, code').all(wsId) as Json[]) {
    const hash = createHash('sha256').update(prev + canonical({ kind: 'invoice', code: i.code, issue_date: i.issue_date, supply_date: i.supply_date, seller: JSON.parse(i.seller_json), buyer: JSON.parse(i.buyer_json), lines: lines(i.order_id), subtotal: i.subtotal, vat_total: i.vat_total, total: i.total })).digest('hex')
    db.prepare("INSERT INTO fiscal_journal (workspace_id, doc_type, doc_id, code, hash, prev_hash) VALUES (?, 'invoice', ?, ?, ?, ?)").run(wsId, i.id, i.code, hash, prev)
    db.prepare('UPDATE invoices SET hash = ? WHERE id = ?').run(hash, i.id)
    prev = hash
  }
}

// Market Liria paid an order in advance and gave a damaged case back at the
// door: what it had paid for that case is its shop credit (shop-credit.ts).
// After the register rebuild above, so the invoice and credit note are sealed as issued.
{
  const juice = products.find((p) => p.sku === 'LEN-001')!
  const o = (await call('POST', '/orders', owner, { businessId: liria.id, lines: [{ productId: juice.id, qty: 6 }], channel: 'Phone' })).order
  await call('POST', `/orders/${o.id}/approve`, manager)
  const inv = (await call('POST', `/orders/${o.id}/invoice`, finance)).invoice
  await call('POST', `/invoices/${inv.id}/payments`, finance, { amount: o.total, method: 'transfer', reference: `PAG-${randomInt(10000, 99999)}` })
  await call('POST', `/orders/${o.id}/pick`, warehouse)
  await call('POST', `/orders/${o.id}/deliver`, driverOf(o.id), { signedByName: 'Besnik', returns: [{ sku: juice.sku, qty: 1, reason: 'damaged' }] })
}

// Valon's van was loaded this morning and he has sold from it once (van.ts):
// he sees it under My van, the warehouse under Vans. Only with van sales on (features.ts).
if (features().vanSales) {
  const stocked = ((await call('GET', '/products', owner)).products as { id: string; available: number }[]).filter((p) => p.available >= 30).slice(0, 4)
  const { load } = await call('POST', '/van/loads', warehouse, { driverUserId: driverIds[0], lines: stocked.map((p, i) => ({ productId: p.id, qty: [20, 12, 24, 10][i] })) })
  const shop = shops.find((x) => x.id !== liria.id)!.id
  await call('POST', '/van/sales', driver1, { loadId: load.id, businessId: shop, lines: [{ productId: stocked[0].id, qty: 4 }, { productId: stocked[1].id, qty: 2 }], cash: 20, signedByName: 'Gent' })
}

await app.close()
console.log(`Done: ${STAFF.length} staff, ${SHOPS.length} shops, ${PRODUCTS.length} products, ${n} orders.\n`)
printLogins()

// Most of the crates a shop holds come back with the next delivery.
function emptiesBack(businessId: string) {
  const held = db.prepare('SELECT product_id, SUM(qty) AS qty FROM empties_movements WHERE business_id = ? GROUP BY product_id').all(businessId) as { product_id: string; qty: number }[]
  return Object.fromEntries(held.filter((h) => h.qty > 0).map((h) => [h.product_id, Math.floor(h.qty * (0.6 + Math.random() * 0.4))]))
}

// ── Spread one order's timeline over the past weeks ───────────────────────
function backdate(orderId: string, t: Partial<Record<Stop, Date>>) {
  const s = (st: Stop) => (t[st] ? sqlTime(t[st]!) : null)
  db.prepare(`UPDATE orders SET placed_at = ?, approved_at = COALESCE(?, approved_at), invoiced_at = COALESCE(?, invoiced_at),
    picked_at = COALESCE(?, picked_at), delivered_at = COALESCE(?, delivered_at) WHERE id = ?`)
    .run(s('pending'), s('approved'), s('picking'), s('delivery'), s('delivered'), orderId)
  // Delivered orders were due the day they arrived; open ones keep the date they were given.
  if (t.delivered) db.prepare('UPDATE orders SET delivery_date = ? WHERE id = ?').run(sqlDate(t.delivered), orderId)
  if (t.delivered) db.prepare('UPDATE empties_movements SET at = ? WHERE order_id = ?').run(sqlTime(t.delivered), orderId)
  const byKind: Record<string, Stop> = { placed: 'pending', approved: 'approved', invoiced: 'picking', picked: 'delivery', driver_assigned: 'delivery', delivered: 'delivered' }
  for (const [kind, st] of Object.entries(byKind)) if (t[st]) db.prepare('UPDATE order_events SET at = ? WHERE order_id = ? AND kind = ?').run(sqlTime(t[st]!), orderId, kind)
  const inv = db.prepare('SELECT i.id, b.payment_terms_days AS terms FROM invoices i JOIN businesses b ON b.id = i.business_id WHERE i.order_id = ?').get(orderId) as { id: string; terms: number } | undefined
  if (inv && t.picking) {
    const due = new Date(t.picking.getTime() + inv.terms * 86400_000)
    const supply = t.delivered && sqlDate(t.delivered) !== sqlDate(t.picking) ? sqlDate(t.delivered) : null
    db.prepare('UPDATE invoices SET issue_date = ?, due_date = ?, supply_date = ?, created_at = ? WHERE id = ?').run(sqlDate(t.picking), sqlDate(due), supply, sqlTime(t.picking), inv.id)
  }
  // The activity feed follows the same timeline.
  const code = (db.prepare('SELECT code FROM orders WHERE id = ?').get(orderId) as { code: string }).code
  const invoiceCode = (db.prepare('SELECT code FROM invoices WHERE order_id = ?').get(orderId) as { code: string } | undefined)?.code
  const feed: [string, Stop][] = [['order.placed', 'pending'], ['order.approved', 'approved'], ['order.invoiced', 'picking'], ['order.picked', 'delivery'], ['order.dispatched', 'delivery'], ['order.delivered', 'delivered']]
  for (const [kind, st] of feed) {
    if (!t[st]) continue
    db.prepare(`UPDATE activity_log SET at = ? WHERE kind = ? AND (ref LIKE ? OR message LIKE ?)`)
      .run(sqlTime(t[st]!), kind, `%"${orderId}"%`, `%${invoiceCode ?? code}%`)
  }
}

function printLogins() {
  console.log(`Password for every login: ${PW}\n`)
  console.log(`  Owner        ${OWNER.email}`)
  for (const s of STAFF) console.log(`  ${s.role.padEnd(12)} ${s.email}`)
  for (const s of SHOPS) console.log(`  shop         ${s.login}@${DOMAIN}  (${s.name}, ${s.city})`)
}
