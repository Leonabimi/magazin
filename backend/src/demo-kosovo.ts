// demo-kosovo.ts — a ready-to-show Kosovo workspace for demos and testing on
// a phone: a drinks distributor in Prishtinë with Albanian staff, fourteen
// shops and bars across Kosovo (ten with a portal login), 32 local products at
// 18% / 8% VAT, and four months of orders. Most are delivered and paid; some
// are overdue, a few had goods returned or were cancelled; and today every role
// has a known set of work waiting (docs/TESTERS.md lists it).
//
//   npm run demo:kosovo            (uses DATABASE_PATH like the server; safe to re-run)
//   npm run demo:kosovo -- --reset (deletes the demo workspace and every demo
//                                   login, then builds it again: same emails,
//                                   same password, fresh data)
//
// Everything goes through the real API (in-process), then the order dates are
// spread over the past weeks so the dashboard and analytics have history.
// All logins use the password printed at the end.
import { randomInt } from 'node:crypto'
import type { InjectOptions } from 'fastify'
import { buildApp } from './app.ts'
import { db, migrate, tx } from './db.ts'
import { createHash } from 'node:crypto'
import { canonical } from './fiscal-docs.ts'
import { deleteWorkspaceAndLogins } from './routes/auth.ts'

const PW = 'Dardania-2026'
const DOMAIN = 'dardania-demo.com'
const OWNER = { name: 'Agron Shala', email: `pronari@${DOMAIN}` }
const COMPANY = 'Dardania Pije sh.p.k.'
const RESET = process.argv.includes('--reset')

const STAFF = [
  { name: 'Arben Krasniqi', email: `menaxheri@${DOMAIN}`, role: 'manager', phone: '+383 44 210 301' },
  { name: 'Blerta Gashi', email: `financa@${DOMAIN}`, role: 'finance', phone: '+383 44 210 302' },
  { name: 'Driton Hoxha', email: `magazina@${DOMAIN}`, role: 'warehouse', phone: '+383 44 210 303' },
  { name: 'Valon Berisha', email: `shoferi@${DOMAIN}`, role: 'driver', phone: '+383 44 210 304' },
  { name: 'Fatos Morina', email: `shoferi2@${DOMAIN}`, role: 'driver', phone: '+383 44 210 305' },
]

// Shops with `login` sign in to the shop portal; the others order by phone.
const SHOPS: { name: string; city: string; address: string; contact: string; tier: string; limit: number; terms: number; login?: string }[] = [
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
  { name: 'Market Rinia', city: 'Vushtrri', address: 'Rr. Skënderbeu 31', contact: 'Agim Bajrami', tier: 'Silver', limit: 2500, terms: 15 },
  { name: 'Kafe Lounge Zana', city: 'Prizren', address: 'Shadërvani 4', contact: 'Zana Krasniqi', tier: 'Bronze', limit: 1200, terms: 7 },
  { name: 'Supermarket Dukagjini', city: 'Gjakovë', address: 'Rr. Ismail Qemali 77', contact: 'Burim Hasani', tier: 'Gold', limit: 6000, terms: 30 },
  { name: 'Restorant Kulla', city: 'Deçan', address: 'Rr. e Manastirit 12', contact: 'Lirim Gashi', tier: 'Silver', limit: 3000, terms: 15 },
]
const LOGIN_SHOPS = SHOPS.filter((s) => s.login)

// sku, name, category, price (with VAT), VAT %, cost, stock, par, unit, units per case, brand, volume
const PRODUCTS: [string, string, string, number, number, number, number, number, string, number, string, string][] = [
  ['BIR-001', 'Birra Peja 0.5L × 20', 'Beer', 14.40, 18, 10.20, 900, 60, 'case', 20, 'Birra Peja', '0.5L'],
  ['BIR-002', 'Birra Peja kanaçe 0.5L × 24', 'Beer', 18.90, 18, 13.40, 700, 50, 'case', 24, 'Birra Peja', '0.5L'],
  ['BIR-003', 'Birra Prishtina 0.5L × 20', 'Beer', 13.80, 18, 9.70, 800, 60, 'case', 20, 'Birra Prishtina', '0.5L'],
  ['BIR-004', 'Birra Peja Dark 0.33L × 24', 'Beer', 17.50, 18, 12.30, 18, 30, 'case', 24, 'Birra Peja', '0.33L'],
  ['BIR-005', 'Birra Peja fuçi 30L', 'Beer', 62.00, 18, 44.00, 160, 10, 'keg', 1, 'Birra Peja', '30L'],
  ['UJE-001', 'Ujë Rugove 0.5L × 12', 'Water', 3.60, 18, 2.30, 1500, 120, 'case', 12, 'Rugove', '0.5L'],
  ['UJE-002', 'Ujë Rugove 1.5L × 6', 'Water', 2.70, 18, 1.70, 1300, 100, 'case', 6, 'Rugove', '1.5L'],
  ['UJE-003', 'Ujë mineral i gazuar 0.25L × 24', 'Water', 7.20, 18, 4.80, 600, 40, 'case', 24, '', '0.25L'],
  ['UJE-004', 'Ujë Rugove 5L', 'Water', 1.40, 18, 0.85, 700, 60, 'bottle', 1, 'Rugove', '5L'],
  ['LEN-001', 'Lëng molle 1L × 12', 'Juice', 13.20, 18, 8.90, 600, 40, 'case', 12, 'Frutomania', '1L'],
  ['LEN-002', 'Lëng portokalli 0.2L × 24', 'Juice', 11.50, 18, 7.60, 600, 40, 'case', 24, 'Frutomania', '0.2L'],
  ['LEN-003', 'Lëng dredhëze 1L × 12', 'Juice', 13.80, 18, 9.20, 0, 20, 'case', 12, 'Frutomania', '1L'],
  ['LEN-004', 'Lëng pjeshke 0.2L × 24', 'Juice', 11.50, 18, 7.60, 500, 40, 'case', 24, 'Frutomania', '0.2L'],
  ['PIJ-001', 'Coca-Cola kanaçe 0.33L × 24', 'Soft drinks', 14.40, 18, 10.10, 800, 60, 'case', 24, 'Coca-Cola', '0.33L'],
  ['PIJ-002', 'Fanta portokall 1.5L × 6', 'Soft drinks', 7.80, 18, 5.30, 600, 40, 'case', 6, 'Fanta', '1.5L'],
  ['PIJ-003', 'Ice tea pjeshkë 0.5L × 12', 'Soft drinks', 9.60, 18, 6.40, 12, 30, 'case', 12, '', '0.5L'],
  ['PIJ-004', 'Sprite 1.5L × 6', 'Soft drinks', 7.80, 18, 5.30, 500, 40, 'case', 6, 'Sprite', '1.5L'],
  ['PIJ-005', 'Pije energjike 0.25L × 24', 'Soft drinks', 21.60, 18, 15.10, 450, 30, 'case', 24, '', '0.25L'],
  ['PIJ-006', 'Tonik 0.25L × 24', 'Soft drinks', 13.20, 18, 9.00, 400, 30, 'case', 24, '', '0.25L'],
  ['VER-001', 'Verë e kuqe Vranac 0.75L × 6', 'Wine', 27.00, 18, 18.50, 450, 20, 'case', 6, 'Stone Castle', '0.75L'],
  ['VER-002', 'Verë e bardhë Smederevka 0.75L × 6', 'Wine', 22.80, 18, 15.20, 450, 20, 'case', 6, 'Stone Castle', '0.75L'],
  ['VER-003', 'Verë rozë 0.75L × 6', 'Wine', 25.20, 18, 17.10, 350, 20, 'case', 6, 'Stone Castle', '0.75L'],
  ['ALK-001', 'Raki rrushi 0.7L', 'Spirits', 9.50, 18, 6.10, 600, 24, 'bottle', 1, '', '0.7L'],
  ['ALK-002', 'Uiski 0.7L', 'Spirits', 18.90, 18, 13.20, 450, 12, 'bottle', 1, '', '0.7L'],
  ['ALK-003', 'Raki dardhe 0.7L', 'Spirits', 11.50, 18, 7.40, 400, 24, 'bottle', 1, '', '0.7L'],
  ['KAF-001', 'Kafe espresso kokërr 1kg', 'Coffee & Tea', 16.50, 18, 11.00, 600, 25, 'kg', 1, '', '1kg'],
  ['KAF-002', 'Çaj mali 50g × 20', 'Coffee & Tea', 12.00, 18, 7.80, 450, 15, 'box', 20, '', '50g'],
  ['KAF-003', 'Kafe turke e bluar 500g × 10', 'Coffee & Tea', 32.00, 18, 22.50, 350, 15, 'box', 10, '', '500g'],
  ['USH-001', 'Çips me kripë 150g × 20', 'Snacks', 19.00, 18, 12.80, 500, 20, 'box', 20, '', '150g'],
  ['USH-002', 'Kikirikë të pjekur 100g × 30', 'Snacks', 15.00, 18, 9.90, 450, 20, 'box', 30, '', '100g'],
  ['USH-003', 'Biskota me çokollatë 200g × 24', 'Snacks', 21.60, 18, 14.40, 400, 20, 'box', 24, '', '200g'],
  ['TJE-001', 'Qumësht 1L × 12', 'Other', 10.20, 8, 7.90, 500, 40, 'case', 12, 'Vita', '1L'],
  ['TJE-002', 'Sheqer 1kg × 10', 'Other', 9.00, 8, 6.80, 400, 30, 'case', 10, '', '1kg'],
  ['TJE-003', 'Vaj luledielli 1L × 12', 'Other', 24.00, 8, 18.20, 350, 20, 'case', 12, '', '1L'],
  ['TJE-004', 'Miell T-500 1kg × 10', 'Other', 7.50, 8, 5.60, 400, 30, 'case', 10, '', '1kg'],
]
// Kept out of everyday orders: two lines run low and one is sold out, so the stock alerts have something to show.
const SCARCE = ['BIR-004', 'PIJ-003', 'LEN-003']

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
const hoursAgo = (h: number) => plusHours(new Date(), -h)
const userId = (email: string) => (db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: string }).id

/** A valid Kosovo IBAN (XK + check digits + 16 digits). */
function kosovoIban(bban: string) {
  const digits = (bban + 'XK00').replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
  let rem = 0
  for (const ch of digits) rem = (rem * 10 + Number(ch)) % 97
  return `XK${String(98 - rem).padStart(2, '0')}${bban}`
}

// ── Reset (--reset): remove the old demo, keep nothing ────────────────────
if (RESET) {
  const workspaces = db.prepare(`SELECT DISTINCT wm.workspace_id AS id FROM workspace_members wm JOIN users u ON u.id = wm.user_id
    WHERE u.email = ? AND wm.member_type = 'owner'`).all(OWNER.email) as { id: string }[]
  tx(() => {
    for (const ws of workspaces) deleteWorkspaceAndLogins(ws.id)
    // Any demo login left without a workspace (a half-finished earlier run) goes too.
    const stray = db.prepare(`SELECT id FROM users u WHERE email LIKE ? AND NOT EXISTS (SELECT 1 FROM workspace_members wm WHERE wm.user_id = u.id)`).all(`%@${DOMAIN}`) as { id: string }[]
    for (const u of stray) db.prepare('DELETE FROM users WHERE id = ?').run(u.id)
  })
  console.log(`Removed the old demo (${workspaces.length} workspace${workspaces.length === 1 ? '' : 's'}).`)
}

// ── Build ─────────────────────────────────────────────────────────────────
if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(OWNER.email)) {
  console.log(`The Kosovo demo is already here. Sign in as ${OWNER.email} / ${PW}.`)
  console.log('To start it over with fresh data (same logins): npm run demo:kosovo -- --reset\n')
  printLogins()
  process.exit(0)
}

console.log(`Building "${COMPANY}"…`)
const owner = (await call('POST', '/auth/signup', undefined, { ...OWNER, password: PW, company: COMPANY })).token as string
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

const shops: { id: string; name: string; token: string | null; tier: string; login?: string }[] = []
for (const [i, s] of SHOPS.entries()) {
  const email = `${s.login ?? s.name.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}@${s.login ? DOMAIN : 'example.com'}`
  const b = (await call('POST', '/businesses', owner, {
    name: s.name, city: s.city, address: s.address, contactName: s.contact, tier: s.tier,
    vatId: String(810000100 + i * 1371), email, phone: `+383 49 ${300 + i} ${String(100 + i * 7).padStart(3, '0')}`,
    creditLimit: s.limit, paymentTermsDays: s.terms,
  })).business
  if (s.login) await call('POST', `/businesses/${b.id}/contacts`, owner, { name: s.contact, email, password: PW })
  shops.push({ id: b.id, name: s.name, token: s.login ? await login(email, 'client') : null, tier: s.tier, login: s.login })
}
const shopBy = (login: string) => shops.findIndex((s) => s.login === login)

const [manager, finance, warehouse, driver1, driver2] = await Promise.all(STAFF.map((s) => login(s.email, 'staff')))
const DRIVER1 = userId(STAFF[3].email), DRIVER2 = userId(STAFF[4].email)
const driverToken = (id: string) => (id === DRIVER1 ? driver1 : driver2)
const products = (await call('GET', '/products', owner)).products as { id: string; sku: string; category: string }[]
const bySku = (sku: string) => products.find((p) => p.sku === sku)!.id
// Glass-bottle beer comes in crates, and draught beer in kegs, that the shops give back (empties.ts). The deposits are demo figures.
for (const [sku, deposit] of [['BIR-001', 3], ['BIR-003', 3], ['BIR-005', 30]] as const) await call('PATCH', `/products/${bySku(sku)}`, owner, { returnable: true, deposit })
// Each shop has its usual range.
const favourites = (shop: number) => products.filter((p, i) => (i + shop) % 3 !== 0 && !SCARCE.includes(p.sku))

// ── Orders ────────────────────────────────────────────────────────────────
type Stop = 'pending' | 'approved' | 'picking' | 'delivery' | 'delivered'
const ORDER: Stop[] = ['pending', 'approved', 'picking', 'delivery', 'delivered']
interface Plan {
  shop: number
  t0: Date                       // when it was placed
  upTo: Stop                     // how far it got
  lines?: { sku: string; qty: number }[]
  notes?: string
  phone?: boolean                // taken by phone by the office (otherwise the shop's portal, if it has one)
  priority?: 'High'
  driver?: string | null         // null = out of the warehouse but nobody assigned yet
  returns?: { sku: string; qty: number; reason: string }[]
  cash?: boolean                 // the driver took the full amount in cash at the door
  cancel?: string                // cancelled while pending, with this reason
}

// One regular (Restorant Lisi) stopped ordering a month ago, so the dashboard's
// "shops that stopped ordering" signal has something to show (src/prototype/insights.ts).
const QUIET = shopBy('lisi')
const NOTES = ['Dërgojeni para orës 10:00, ju lutem.', 'Telefononi kur të arrini.', 'Hyrja nga oborri i pasmë.', 'Paguajmë me transfer bankar.', 'Shkarkoni te depoja, jo te lokali.']
const randomLines = (si: number) => {
  const range = favourites(si)
  return Array.from({ length: randomInt(2, 7) }, () => ({ sku: pick(range).sku, qty: randomInt(1, 9) }))
}

// Four months of history: one to three orders a day, none on Sundays.
const plan: Plan[] = []
for (let d = 120; d >= 2; d--) {
  if (at(d, 12).getUTCDay() === 0) continue
  for (let k = randomInt(1, 4); k > 0; k--) {
    let si = d >= 30 && randomInt(5) === 0 ? QUIET : randomInt(shops.length)
    if (d < 30 && si === QUIET) si = (si + 1) % shops.length
    const p: Plan = { shop: si, t0: at(d, randomInt(8, 16)), upTo: 'delivered', lines: randomLines(si) }
    if (randomInt(6) === 0) p.notes = pick(NOTES)
    if (randomInt(14) === 0) p.returns = [{ sku: p.lines![0].sku, qty: 1, reason: pick(['damaged', 'expired', 'wrong']) }]
    else if (randomInt(40) === 0) { p.upTo = 'pending'; p.cancel = pick(['Klienti e anuloi me telefon', 'Porosi e dyfishtë']) }
    plan.push(p)
  }
}

// Today's work: the same every time, so docs/TESTERS.md can say what each login finds waiting.
const L = (sku: string, qty: number) => ({ sku, qty })
const today: Plan[] = [
  // Driver Valon delivered yesterday: one order paid in cash at the door (Finance confirms the cash),
  // one where the shop handed back two broken cases (Warehouse checks the return).
  { shop: shopBy('sheshi'), t0: hoursAgo(30), upTo: 'delivered', driver: DRIVER1, cash: true, lines: [L('PIJ-001', 3), L('UJE-001', 6), L('KAF-001', 2)] },
  { shop: shopBy('ylli'), t0: hoursAgo(29), upTo: 'delivered', driver: DRIVER1, lines: [L('BIR-001', 8), L('LEN-001', 4), L('USH-001', 2)], returns: [{ sku: 'LEN-001', qty: 2, reason: 'damaged' }] },
  // Out for delivery (Drivers): two on Valon's run, one on Fatos's, one nobody has taken yet.
  { shop: shopBy('liria'), t0: hoursAgo(26), upTo: 'delivery', driver: DRIVER1, lines: [L('BIR-001', 10), L('UJE-002', 12), L('PIJ-002', 6), L('TJE-001', 4)], notes: NOTES[1] },
  { shop: SHOPS.findIndex((s) => s.name === 'Market Rinia'), t0: hoursAgo(25), upTo: 'delivery', driver: DRIVER1, phone: true, lines: [L('UJE-001', 10), L('PIJ-004', 4), L('USH-002', 2)] },
  { shop: shopBy('napoli'), t0: hoursAgo(24), upTo: 'delivery', driver: DRIVER2, lines: [L('PIJ-001', 4), L('BIR-003', 5), L('TJE-003', 2)], notes: NOTES[2] },
  { shop: SHOPS.findIndex((s) => s.name === 'Supermarket Dukagjini'), t0: hoursAgo(23), upTo: 'delivery', driver: null, phone: true, lines: [L('UJE-002', 20), L('LEN-002', 6), L('TJE-002', 8), L('TJE-004', 10)] },
  // Invoiced, waiting to be picked (Warehouse).
  { shop: shopBy('besa'), t0: hoursAgo(20), upTo: 'picking', lines: [L('BIR-002', 4), L('PIJ-005', 2), L('USH-003', 2)] },
  { shop: shopBy('teura'), t0: hoursAgo(6), upTo: 'picking', lines: [L('VER-001', 6), L('VER-002', 4), L('BIR-005', 3), L('KAF-001', 3)] },
  { shop: SHOPS.findIndex((s) => s.name === 'Restorant Kulla'), t0: hoursAgo(5), upTo: 'picking', phone: true, lines: [L('BIR-001', 6), L('ALK-001', 6), L('UJE-003', 3)] },
  // Approved, waiting for the invoice (Finance).
  { shop: shopBy('arberia'), t0: hoursAgo(5), upTo: 'approved', lines: [L('UJE-001', 15), L('LEN-004', 5), L('PIJ-002', 8), L('TJE-001', 6)] },
  { shop: shopBy('bjeshket'), t0: hoursAgo(4), upTo: 'approved', lines: [L('BIR-005', 4), L('VER-003', 3), L('ALK-002', 4), L('KAF-003', 2)] },
  { shop: SHOPS.findIndex((s) => s.name === 'Kafe Lounge Zana'), t0: hoursAgo(4), upTo: 'approved', phone: true, lines: [L('PIJ-006', 2), L('PIJ-001', 2), L('KAF-001', 1)] },
  // New, waiting for approval (General Manager). Kafe Diamond still owes on overdue invoices.
  { shop: shopBy('liria'), t0: hoursAgo(3), upTo: 'pending', lines: [L('BIR-001', 12), L('BIR-003', 6), L('UJE-001', 10), L('PIJ-001', 4)], notes: 'Porosia e zakonshme e javës' },
  { shop: shopBy('sheshi'), t0: hoursAgo(2), upTo: 'pending', lines: [L('KAF-001', 4), L('PIJ-006', 3), L('UJE-003', 2)], notes: NOTES[0] },
  { shop: shopBy('bjeshket'), t0: hoursAgo(2), upTo: 'pending', phone: true, priority: 'High', lines: [L('BIR-001', 15), L('UJE-002', 20), L('VER-001', 5), L('LEN-001', 6), L('KAF-002', 3)], notes: 'Kemi dasmë të shtunën, na duhet urgjent.' },
  { shop: shopBy('diamond'), t0: hoursAgo(1), upTo: 'pending', lines: [L('PIJ-005', 3), L('USH-001', 2), L('ALK-001', 4)] },
  { shop: shopBy('ylli'), t0: hoursAgo(1), upTo: 'pending', lines: [L('UJE-001', 8), L('TJE-002', 4), L('TJE-004', 6)] },
]

let n = 0
const returnedOrders: string[] = []
for (const p of [...plan, ...today]) {
  const shop = shops[p.shop]
  const lines = (p.lines ?? randomLines(p.shop)).map((l) => ({ productId: bySku(l.sku), qty: l.qty }))
  const body = { lines, notes: p.notes, priority: p.priority }
  const placed = shop.token && !p.phone && randomInt(4) > 0
    ? await call('POST', '/orders', shop.token, body)
    : await call('POST', '/orders', owner, { ...body, businessId: shop.id, channel: 'Phone' })
  const id = placed.order.id as string
  const t0 = p.t0
  const times: Partial<Record<Stop | 'cancelled', Date>> = { pending: t0 }
  const driver = p.driver === undefined ? pick([DRIVER1, DRIVER2]) : p.driver
  const recent = Date.now() - t0.getTime() < 2 * 86400_000
  const steps: [Stop, () => Promise<unknown>][] = [
    ['approved', () => call('POST', `/orders/${id}/approve`, manager)],
    ['picking', () => call('POST', `/orders/${id}/invoice`, finance)],
    ['delivery', async () => {
      await call('POST', `/orders/${id}/pick`, warehouse)
      if (driver) await call('POST', `/orders/${id}/assign-driver`, owner, { driverUserId: driver })
    }],
    ['delivered', () => call('POST', `/orders/${id}/deliver`, driverToken(driver ?? DRIVER1), {
      signedByName: SHOPS[p.shop].contact.split(' ')[0],
      emptiesReturned: emptiesBack(shop.id),
      returns: p.returns,
      ...(p.cash ? { cashCollected: placed.order.total, deliveredAt: plusHours(t0, 8).toISOString() } : {}),
      ...(p.returns && recent ? { notes: 'Dy arka me lëng ishin të thyera.', exception: 'partial' } : {}),
    })],
  ]
  let h = 0
  for (const [stage, run] of steps) {
    if (ORDER.indexOf(stage) > ORDER.indexOf(p.upTo)) break
    await run()
    h += stage === 'delivered' ? (recent ? 4 : randomInt(3, 20)) : randomInt(1, 3)
    times[stage] = plusHours(t0, h)
  }
  if (p.cancel) {
    await call('POST', `/orders/${id}/cancel`, manager, { reason: p.cancel })
    times.cancelled = plusHours(t0, randomInt(1, 5))
  }
  if (p.returns) returnedOrders.push(id)
  backdate(id, times)
  n++
}

// The warehouse checked the goods that came back, except yesterday's (left for the tester).
for (const orderId of returnedOrders.slice(0, -1)) {
  for (const r of db.prepare('SELECT id, recorded_at FROM order_returns WHERE order_id = ?').all(orderId) as { id: string; recorded_at: string }[]) {
    await call('POST', `/returns/${r.id}/receive`, warehouse, {})
    db.prepare(`UPDATE order_returns SET received_at = datetime(?, '+1 day') WHERE id = ?`).run(r.recorded_at, r.id)
    db.prepare(`UPDATE inventory_movements SET at = datetime(?, '+1 day') WHERE kind = 'return' AND ref_id = ?`).run(r.recorded_at, orderId)
    db.prepare(`UPDATE activity_log SET at = datetime(?, '+1 day') WHERE kind = 'return.checked' AND ref LIKE ?`).run(r.recorded_at, `%"${orderId}"%`)
  }
}

// Payments: older invoices are mostly paid; a few are partly paid or overdue.
// Kafe Diamond (7-day terms) has stopped paying, and Mini Market Besa pays half at a time.
const diamond = shops[shopBy('diamond')].id, besa = shops[shopBy('besa')].id
const invoices = db.prepare(`SELECT id, business_id, total, amount_paid, amount_credited, issue_date FROM invoices
  WHERE workspace_id = (SELECT workspace_id FROM businesses WHERE id = ?) AND status != 'void' ORDER BY issue_date`).all(diamond) as
  { id: string; business_id: string; total: number; amount_paid: number; amount_credited: number; issue_date: string }[]
for (const inv of invoices) {
  const due = Math.round((inv.total - inv.amount_paid - inv.amount_credited) * 100) / 100
  const age = (Date.now() - Date.parse(inv.issue_date)) / 86400_000
  if (due <= 0 || age < 10) continue                                     // paid at the door, or not due yet
  if (inv.business_id === diamond && age < 50) continue                  // overdue
  if (inv.business_id !== diamond && inv.business_id !== besa && randomInt(15) === 0) continue
  const amount = inv.business_id === besa && age < 50 ? Math.round(due * 50) / 100 : due
  await call('POST', `/invoices/${inv.id}/payments`, finance, { amount, method: pick(['transfer', 'transfer', 'cash', 'card']), reference: `PAG-${randomInt(10000, 99999)}` })
  const paidOn = new Date(Date.parse(inv.issue_date) + Math.min(age - 1, randomInt(3, 25)) * 86400_000)
  db.prepare('UPDATE payments SET received_on = ?, created_at = ? WHERE invoice_id = ?').run(sqlDate(paidOn), sqlTime(paidOn), inv.id)
  db.prepare("UPDATE activity_log SET at = ? WHERE kind = 'payment.recorded' AND ref LIKE ?").run(sqlTime(paidOn), `%"${inv.id}"%`)
}

// Volume discounts the shops see in their catalog (routes/promotions.ts).
await call('POST', '/promotions', owner, { name: 'Birra Peja 10+', productId: bySku('BIR-001'), minQty: 10, discountPct: 8 })
await call('POST', '/promotions', owner, { name: 'Ujë me shumicë', category: 'Water', minQty: 20, discountPct: 5 })
await call('POST', '/promotions', owner, { name: 'Klientët Gold & Platinum', minQty: 1, discountPct: 2, tiers: ['Gold', 'Platinum'] })

// Prices agreed with one shop (routes/shop-prices.ts).
await call('POST', '/shop-prices', owner, { businessId: shops[shopBy('bjeshket')].id, kind: 'pct', value: 5 })
await call('POST', '/shop-prices', owner, { businessId: shops[shopBy('teura')].id, productId: bySku('VER-001'), kind: 'price', value: 25.5 })

// Market Liria restocks every Monday and Thursday without asking (routes/standing.ts).
await call('POST', '/standing-orders', shops[shopBy('liria')].token!, {
  days: [1, 4], notes: 'Porosia e zakonshme e javës',
  lines: favourites(shopBy('liria')).filter((p) => ['Beer', 'Water', 'Soft drinks'].includes(p.category)).slice(0, 4).map((p) => ({ productId: p.id, qty: 4 })),
})

// The supplier invoices for the purchase book and the VAT return (routes/purchases.ts).
const SUPPLIERS = [['Birra Peja sh.a.', 600, 3], ['Ujërat e Rugovës sh.p.k.', 300, 1], ['Pije Freskuese Kosova sh.p.k.', 450, 2], ['Agro Ushqim sh.p.k.', 250, 1]] as const
let invoiceNo = 0
for (let m = 3; m >= 0; m--) {
  for (const [si, [supplier, base, per]] of SUPPLIERS.entries()) {
    for (let k = 0; k < per; k++) {
      const day = at(m * 30 + 3 + k * 9 + si, 12)
      if (day.getTime() > Date.now()) continue
      const net = base * 10 + randomInt(0, base * 4)
      const rates = supplier.startsWith('Agro') ? { 8: { net } } : { 18: { net } }
      const { purchase } = await call('POST', '/purchases', finance, { supplier, supplierNui: String(810500000 + si * 917), number: `F-${sqlDate(day).slice(2, 4)}-${String(++invoiceNo * 37 + si).padStart(4, '0')}`, date: sqlDate(day), rates })
      db.prepare("UPDATE activity_log SET at = ? WHERE kind = 'purchase.added' AND ref LIKE ?").run(sqlTime(day), `%"${purchase.id}"%`)
    }
  }
}

// The invoices and credit notes were backdated above, which the fiscal register
// rightly sees as "changed after issue". Demo data only: rebuild this workspace's
// register in issue order. (Real documents are sealed once, when issued, and never again.)
const wsId = (db.prepare('SELECT workspace_id FROM workspace_members wm JOIN users u ON u.id = wm.user_id WHERE u.email = ?').get(OWNER.email) as { workspace_id: string }).workspace_id

// The setting-up happened before the first order, so today's feed shows only today's work.
db.prepare(`UPDATE activity_log SET at = ? WHERE workspace_id = ? AND kind IN ('workspace.created', 'workspace.updated', 'team.invited', 'product.imported',
  'product.updated', 'business.created', 'business.contact_added', 'promotion.created', 'price.set', 'standing.created')`).run(sqlTime(at(121, 9)), wsId)
{
  db.exec('DROP TRIGGER IF EXISTS fiscal_journal_no_delete')
  db.prepare('DELETE FROM fiscal_journal WHERE workspace_id = ?').run(wsId)
  migrate() // puts the trigger back
  let prev = '0'.repeat(64)
  const lines = (orderId: string) => db.prepare('SELECT sku, name_at_purchase AS description, qty, unit_price, vat_rate, line_total, discount_pct FROM order_lines WHERE order_id = ?').all(orderId) as never[]
  const docs = [
    ...(db.prepare("SELECT 'invoice' AS type, * FROM invoices WHERE workspace_id = ?").all(wsId) as Json[]),
    ...(db.prepare("SELECT 'credit_note' AS type, cn.*, i.code AS invoice_code FROM credit_notes cn JOIN invoices i ON i.id = cn.invoice_id WHERE cn.workspace_id = ?").all(wsId) as Json[]),
  ].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.code.localeCompare(b.code))
  for (const d of docs) {
    const content = d.type === 'invoice'
      ? canonical({ kind: 'invoice', code: d.code, issue_date: d.issue_date, supply_date: d.supply_date, seller: JSON.parse(d.seller_json), buyer: JSON.parse(d.buyer_json), lines: lines(d.order_id), subtotal: d.subtotal, vat_total: d.vat_total, total: d.total })
      : canonical({ kind: 'credit_note', code: d.code, issue_date: d.issue_date, seller: JSON.parse(d.seller_json), buyer: JSON.parse(d.buyer_json), lines: JSON.parse(d.lines_json), subtotal: d.subtotal, vat_total: d.vat_total, total: d.total, ref: d.invoice_code })
    const hash = createHash('sha256').update(prev + content).digest('hex')
    db.prepare('INSERT INTO fiscal_journal (workspace_id, doc_type, doc_id, code, hash, prev_hash) VALUES (?, ?, ?, ?, ?, ?)').run(wsId, d.type, d.id, d.code, hash, prev)
    db.prepare(`UPDATE ${d.type === 'invoice' ? 'invoices' : 'credit_notes'} SET hash = ? WHERE id = ?`).run(hash, d.id)
    prev = hash
  }
}

await app.close()
const count = (sql: string) => (db.prepare(sql).get(wsId) as { n: number }).n
console.log(`Done: ${STAFF.length} staff, ${SHOPS.length} shops (${LOGIN_SHOPS.length} with a login), ${PRODUCTS.length} products, ${n} orders, `
  + `${count('SELECT COUNT(*) n FROM invoices WHERE workspace_id = ?')} invoices, ${count('SELECT COUNT(*) n FROM credit_notes WHERE workspace_id = ?')} credit notes.\n`)
printLogins()

// Most of the crates a shop holds come back with the next delivery.
function emptiesBack(businessId: string) {
  const held = db.prepare('SELECT product_id, SUM(qty) AS qty FROM empties_movements WHERE business_id = ? GROUP BY product_id').all(businessId) as { product_id: string; qty: number }[]
  return Object.fromEntries(held.filter((h) => h.qty > 0).map((h) => [h.product_id, Math.floor(h.qty * (0.6 + Math.random() * 0.4))]))
}

// ── Spread one order's timeline over the past weeks ───────────────────────
function backdate(orderId: string, t: Partial<Record<Stop | 'cancelled', Date>>) {
  const s = (st: Stop | 'cancelled') => (t[st] ? sqlTime(t[st]!) : null)
  db.prepare(`UPDATE orders SET placed_at = ?, approved_at = COALESCE(?, approved_at), invoiced_at = COALESCE(?, invoiced_at),
    picked_at = COALESCE(?, picked_at), delivered_at = COALESCE(?, delivered_at), cancelled_at = COALESCE(?, cancelled_at) WHERE id = ?`)
    .run(s('pending'), s('approved'), s('picking'), s('delivery'), s('delivered'), s('cancelled'), orderId)
  // Delivered orders were due the day they arrived; open ones keep the date they were given.
  if (t.delivered) db.prepare('UPDATE orders SET delivery_date = ? WHERE id = ?').run(sqlDate(t.delivered), orderId)
  if (t.delivered) db.prepare('UPDATE empties_movements SET at = ? WHERE order_id = ?').run(sqlTime(t.delivered), orderId)
  if (t.delivered) db.prepare('UPDATE deliveries SET delivered_at = ? WHERE order_id = ?').run(sqlTime(t.delivered), orderId)
  if (t.delivered) db.prepare('UPDATE order_returns SET recorded_at = ? WHERE order_id = ?').run(sqlTime(t.delivered), orderId)
  // Stock history: reserved when placed, out of the warehouse when picked, released when cancelled.
  const moves: [string, Stop | 'cancelled'][] = [['reserve', 'pending'], ['pick', 'delivery'], ['release', 'cancelled']]
  for (const [kind, st] of moves) if (t[st]) db.prepare("UPDATE inventory_movements SET at = ? WHERE ref_type = 'order' AND ref_id = ? AND kind = ?").run(sqlTime(t[st]!), orderId, kind)
  const byKind: Record<string, Stop | 'cancelled'> = { placed: 'pending', approved: 'approved', invoiced: 'picking', picked: 'delivery', driver_assigned: 'delivery', delivered: 'delivered', returned: 'delivered', cancelled: 'cancelled' }
  for (const [kind, st] of Object.entries(byKind)) if (t[st]) db.prepare('UPDATE order_events SET at = ? WHERE order_id = ? AND kind = ?').run(sqlTime(t[st]!), orderId, kind)
  const inv = db.prepare('SELECT i.id, i.code, b.payment_terms_days AS terms FROM invoices i JOIN businesses b ON b.id = i.business_id WHERE i.order_id = ?').get(orderId) as { id: string; code: string; terms: number } | undefined
  if (inv && t.picking) {
    const due = new Date(t.picking.getTime() + inv.terms * 86400_000)
    const supply = t.delivered && sqlDate(t.delivered) !== sqlDate(t.picking) ? sqlDate(t.delivered) : null
    db.prepare('UPDATE invoices SET issue_date = ?, due_date = ?, supply_date = ?, created_at = ? WHERE id = ?').run(sqlDate(t.picking), sqlDate(due), supply, sqlTime(t.picking), inv.id)
  }
  // A credit note for goods handed back is dated the day of the delivery.
  if (inv && t.delivered) db.prepare('UPDATE credit_notes SET issue_date = ?, created_at = ? WHERE invoice_id = ?').run(sqlDate(t.delivered), sqlTime(t.delivered), inv.id)
  // The activity feed follows the same timeline.
  const code = (db.prepare('SELECT code FROM orders WHERE id = ?').get(orderId) as { code: string }).code
  const feed: [string, Stop | 'cancelled'][] = [['order.placed', 'pending'], ['order.approved', 'approved'], ['order.invoiced', 'picking'], ['order.picked', 'delivery'],
    ['order.dispatched', 'delivery'], ['order.delivered', 'delivered'], ['order.returned', 'delivered'], ['invoice.credited', 'delivered'], ['payment.recorded', 'delivered'], ['order.cancelled', 'cancelled']]
  for (const [kind, st] of feed) {
    if (!t[st]) continue
    db.prepare(`UPDATE activity_log SET at = ? WHERE kind = ? AND (ref LIKE ? OR message LIKE ?)`)
      .run(sqlTime(t[st]!), kind, `%"${orderId}"%`, `%${inv?.code ?? code}%`)
  }
}

function printLogins() {
  console.log(`Password for every login: ${PW}\n`)
  console.log(`  Owner        ${OWNER.email}`)
  for (const s of STAFF) console.log(`  ${s.role.padEnd(12)} ${s.email}`)
  for (const s of LOGIN_SHOPS) console.log(`  shop         ${s.login}@${DOMAIN}  (${s.name}, ${s.city})`)
  console.log('\nWhat each login finds waiting today: docs/TESTERS.md')
}
