// test-fixture.js — builds the "Leon Distribució SL" workspace used ONLY by the
// automated test suites (test-api.js / test-tenancy.js). It always wipes first.
// This is NOT app data — the app ships with an empty database; real data is
// created through the UI (see e2e/). Mirrors src/prototype/data.jsx.
import { db, migrate, tx } from '../src/db.ts'
import { uid, money, addDays } from '../src/util.ts'
import { hashPassword } from '../src/auth.ts'
import type { MemberRow, WorkspaceRow } from '../src/rows.gen.ts'

const RESET = true
const PW = 'demo1234'

const EMPLOYEES = [
  ['Marta Vidal', 'marta@leon.es', 'manager', '+34 612 884 201'],
  ['Jordi Romeu', 'jordi@leon.es', 'manager', '+34 612 884 202'],
  ['Núria Bosch', 'nuria@leon.es', 'finance', '+34 612 884 203'],
  ['Pau Castells', 'pau@leon.es', 'finance', '+34 612 884 204'],
  ['Sergi Domènech', 'sergi@leon.es', 'warehouse', '+34 612 884 205'],
  ['Lola Ferrer', 'lola@leon.es', 'warehouse', '+34 612 884 206'],
  ['Quim Roca', 'quim@leon.es', 'warehouse', '+34 612 884 207'],
  ['Andreu Mas', 'andreu@leon.es', 'driver', '+34 612 884 208'],
  ['Ivet Soler', 'ivet@leon.es', 'driver', '+34 612 884 209'],
  ['Marc Puigdellívol', 'marc@leon.es', 'driver', '+34 612 884 210'],
]

const PALETTE = ['#A8552B', '#3F5A8C', '#5C6B3D', '#7A4A6E', '#2E6B6B', '#B8541C', '#465A30', '#8B4A4A', '#3D6B5A']
const pc = (i: number) => PALETTE[i % PALETTE.length]

const CLIENTS: [name: string, city: string, tier: string, contact: string, email: string, creditLimit: number][] = [
  ['Bar Cremat', 'Barcelona', 'Gold', 'Aleix Marí', 'aleix@barcremat.com', 12000],
  ['El Xampanyet', 'Barcelona', 'Platinum', 'Rosa Casals', 'rosa@xampanyet.cat', 25000],
  ['Tapas del Born', 'Barcelona', 'Silver', 'Pol Aragó', 'pol@tapasborn.com', 8000],
  ['Hotel Casa Llotja', 'Barcelona', 'Platinum', 'Carla Vidal', 'carla@casallotja.com', 35000],
  ['Cervecería Lluna', 'Sabadell', 'Gold', 'Berta Tomàs', 'berta@lluna.es', 15000],
  ['Restaurant Mar i Cel', 'Sitges', 'Gold', 'Genís Roca', 'genis@maricel.cat', 14000],
  ['Bodega Sant Antoni', 'Barcelona', 'Silver', 'Ferran Llull', 'ferran@santantoni.es', 9000],
  ['Café Granada', 'Granollers', 'Bronze', 'Marina Vila', 'marina@cafegranada.es', 4500],
  ['Vermutería Reina', 'Badalona', 'Gold', 'Joana Riera', 'joana@vermutreina.com', 11000],
  ['Hotel Solana', 'Castelldefels', 'Gold', 'Èric Pons', 'eric@solana.com', 16000],
  ['Bar Cinquè', 'Terrassa', 'Bronze', 'Naia Ortiz', 'naia@cinque.cat', 3500],
  ['Marisquería Atún', 'Mataró', 'Silver', 'Toni Bargalló', 'toni@atun.es', 7500],
]

// [sku, name, category, sale_price, on_hand, par_level, vat_rate]
const PRODUCTS: [sku: string, name: string, category: string, price: number, stock: number, par: number, vat: number][] = [
  ['BEV-1001', 'Estrella Damm 33cl × 24', 'Beer', 18.40, 480, 200, 21],
  ['BEV-1002', 'Moritz Epidor 33cl × 24', 'Beer', 22.10, 312, 180, 21],
  ['BEV-1003', 'Inedit Damm 75cl × 6', 'Beer', 28.90, 96, 60, 21],
  ['BEV-1004', 'Voll Damm 33cl × 24', 'Beer', 24.60, 220, 120, 21],
  ['WIN-2001', 'Cava Recaredo Brut Nature', 'Wine', 16.50, 144, 80, 21],
  ['WIN-2002', 'Vi Negre Penedès 75cl', 'Wine', 11.20, 210, 100, 21],
  ['WIN-2003', 'Albariño Rías Baixas 75cl', 'Wine', 13.80, 168, 80, 21],
  ['WIN-2004', 'Rioja Crianza 75cl', 'Wine', 10.90, 252, 120, 21],
  ['SPR-3001', 'Aperol 70cl', 'Spirits', 14.20, 84, 40, 21],
  ['SPR-3002', 'Campari 70cl', 'Spirits', 16.80, 72, 40, 21],
  ['SPR-3003', 'Vermut Negre Yzaguirre 1L', 'Spirits', 9.40, 156, 80, 21],
  ['SPR-3004', 'Ginebra Beefeater 1L', 'Spirits', 19.80, 92, 50, 21],
  ['WAT-4001', 'Aigua Vichy Catalan 1L × 12', 'Water', 8.70, 540, 240, 10],
  ['WAT-4002', 'Aigua Veri 50cl × 24', 'Water', 6.20, 720, 300, 10],
  ['WAT-4003', 'Tònica Schweppes 20cl × 24', 'Water', 12.40, 432, 240, 21],
  ['SFT-5001', 'Coca-Cola 33cl × 24', 'Soft drinks', 14.80, 612, 320, 10],
  ['SFT-5002', 'Cacaolat 200ml × 24', 'Soft drinks', 11.40, 288, 160, 10],
  ['SFT-5003', 'Fanta Llimona 33cl × 24', 'Soft drinks', 13.20, 360, 200, 10],
  ['COF-6001', 'Cafè Saula molt 250g', 'Coffee', 5.60, 180, 100, 10],
  ['COF-6002', 'Cafè Saula gra 1kg', 'Coffee', 18.90, 96, 60, 10],
  ['SNK-7001', 'Patates Vicente Vidal 130g × 20', 'Snacks', 14.20, 240, 120, 21],
  ['SNK-7002', 'Olives Gordal Caixa 2.5kg', 'Snacks', 16.40, 48, 30, 21],
]

// [clientIdx, [[sku, qty], ...], stage, channel, priority, ageDays, driverIdx]
type Stage = 'pending' | 'approved' | 'picking' | 'delivery' | 'delivered'
const ORDERS: [client: number, lines: [sku: string, qty: number][], stage: Stage, channel: string, priority: string, ageDays: number, driverIdx?: number][] = [
  [0, [['BEV-1001', 4], ['WAT-4001', 2], ['SFT-5001', 3]], 'pending', 'Portal', 'Normal', 0],
  [3, [['BEV-1001', 12], ['WIN-2001', 6], ['SPR-3003', 4], ['WAT-4001', 8]], 'pending', 'Portal', 'High', 0],
  [1, [['WIN-2001', 10], ['WIN-2003', 8], ['SPR-3001', 4]], 'pending', 'Portal', 'Normal', 0],
  [4, [['BEV-1002', 6], ['SPR-3003', 6]], 'pending', 'Phone', 'Normal', 0],
  [2, [['BEV-1001', 3], ['WAT-4002', 4]], 'approved', 'Portal', 'Normal', 0],
  [8, [['SPR-3001', 4], ['SPR-3002', 4], ['WAT-4003', 6]], 'approved', 'Portal', 'High', 0],
  [5, [['WIN-2002', 8], ['BEV-1004', 4]], 'approved', 'Email', 'Normal', 0],
  [6, [['BEV-1001', 6], ['SFT-5001', 4], ['SNK-7001', 3]], 'picking', 'Portal', 'Normal', 0],
  [9, [['WIN-2004', 10], ['WIN-2001', 6], ['BEV-1003', 4]], 'picking', 'Portal', 'High', 0],
  [11, [['BEV-1001', 2], ['SFT-5003', 2]], 'picking', 'Phone', 'Normal', 0],
  [7, [['BEV-1001', 3], ['WAT-4001', 4], ['COF-6001', 2]], 'delivery', 'Portal', 'Normal', 0, 0],
  [10, [['BEV-1002', 4], ['SPR-3003', 3], ['SNK-7002', 2]], 'delivery', 'Portal', 'Normal', 0, 1],
  [0, [['WIN-2002', 6], ['BEV-1004', 3]], 'delivery', 'Portal', 'High', 0, 2],
  [1, [['BEV-1001', 8], ['WAT-4001', 4], ['SFT-5001', 6]], 'delivered', 'Portal', 'Normal', 1, 0],
  [3, [['WIN-2001', 12], ['SPR-3003', 6]], 'delivered', 'Portal', 'Normal', 1, 1],
  [4, [['BEV-1001', 6], ['BEV-1002', 4]], 'delivered', 'Email', 'Normal', 1, 2],
  [6, [['BEV-1003', 4], ['WIN-2001', 6]], 'delivered', 'Portal', 'Normal', 2, 0],
  [2, [['BEV-1001', 4], ['WAT-4002', 6]], 'delivered', 'Portal', 'Normal', 2, 1],
]

// --reset drops every table so schema changes take effect, then re-migrates.
function wipe() {
  const tables = db.prepare<[], { name: string }>(
    `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`,
  ).all().map((r) => r.name)
  db.pragma('foreign_keys = OFF')
  for (const t of tables) db.exec(`DROP TABLE IF EXISTS "${t}"`)
  db.pragma('foreign_keys = ON')
}

function run() {
  if (RESET) wipe()
  migrate()
  const existing = db.prepare<unknown[], Pick<WorkspaceRow, 'id'>>("SELECT id FROM workspaces WHERE name = 'Leon Distribució SL'").get()
  if (existing && !RESET) {
    console.log('seed: "Leon Distribució SL" already exists — nothing to do (use --reset to rebuild)')
    return
  }

  tx(() => {
    // ── workspace + owner ──
    const wsId = uid()
    const ownerId = uid()
    db.prepare("INSERT INTO users (id, email, password_hash, name, avatar_color, last_login_at) VALUES (?,?,?,?,?,datetime('now'))")
      .run(ownerId, 'owner@leon.es', hashPassword(PW), 'Pere Solà', '#2E3B6B')
    db.prepare('INSERT INTO workspaces (id, name, vat_id, address, iban, owner_user_id) VALUES (?,?,?,?,?,?)')
      .run(wsId, 'Leon Distribució SL', 'ESB66123456', 'C/ Industria 142, 08025 Barcelona', 'ES76 0081 0123 4500 0123 4567', ownerId)
    db.prepare("INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status, joined_at) VALUES (?,?,?,'owner','owner','active',datetime('now'))")
      .run(uid(), wsId, ownerId)

    // ── employees ──
    const insUser = db.prepare('INSERT INTO users (id, email, password_hash, name, phone, avatar_color) VALUES (?,?,?,?,?,?)')
    const insMember = db.prepare(`
      INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, business_id, status, phone, joined_at)
      VALUES (?,?,?,?,?,?,'active',?,datetime('now'))
    `)
    for (const [name, email, role, phone] of EMPLOYEES) {
      const id = uid()
      insUser.run(id, email, hashPassword(PW), name, phone, '#3F5A8C')
      insMember.run(uid(), wsId, id, 'employee', role, null, phone)
    }

    // ── businesses + client portal users ──
    const insBiz = db.prepare(`
      INSERT INTO businesses (id, workspace_id, code, name, city, contact_name, email, phone, tier, credit_limit, payment_terms_days, color)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
    `)
    const bizIds: string[] = []
    CLIENTS.forEach((c, i) => {
      const [name, city, tier, contact, email, limit] = c
      const id = uid()
      const code = `C-${String(i + 1).padStart(3, '0')}`
      insBiz.run(id, wsId, code, name, city, contact, email, '+34 93 000 00 0' + (i % 10), tier, limit, 30, pc(i))
      bizIds.push(id)
      // client user keyed on the business's contact email
      const uId = uid()
      insUser.run(uId, email, hashPassword(PW), contact, null, pc(i))
      insMember.run(uid(), wsId, uId, 'client_user', 'client', id, null)
    })
    // Extra portal login used by the login screen's default client email.
    {
      const uId = uid()
      insUser.run(uId, 'orders@barcremat.com', hashPassword(PW), 'Bar Cremat Orders', null, pc(0))
      insMember.run(uid(), wsId, uId, 'client_user', 'client', bizIds[0], null)
    }

    // ── products ──
    const insProd = db.prepare(`
      INSERT INTO products (id, workspace_id, sku, name, category, unit, units_per_case, cost_price, sale_price, vat_rate, par_level, reorder_qty, on_hand, reserved)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0)
    `)
    const prodBySku: Record<string, { id: string; sku: string; name: string; price: number; vat: number }> = {}
    for (const [sku, name, cat, price, stock, par, vat] of PRODUCTS) {
      const id = uid()
      const upc = Number((name.match(/×\s*(\d+)/) || [])[1]) || 1
      insProd.run(id, wsId, sku, name, cat, 'case', upc, money(price * 0.62), price, vat, par, par, stock)
      prodBySku[sku] = { id, sku, name, price, vat }
    }

    // ── orders — replay the lifecycle for consistent inventory ──
    const insOrder = db.prepare(`
      INSERT INTO orders (id, workspace_id, code, business_id, channel, priority, stage, subtotal, vat_total, total,
        placed_at, approved_by, approved_at, invoiced_by, invoiced_at, picked_by, picked_at, driver_user_id, delivered_at)
      VALUES (@id,@ws,@code,@bid,@channel,@priority,@stage,@subtotal,@vat,@total,
        @placed,@appby,@appat,@invby,@invat,@pkby,@pkat,@drv,@delat)
    `)
    const insLine = db.prepare(`
      INSERT INTO order_lines (id, order_id, product_id, sku, name_at_purchase, qty, unit_price, vat_rate, line_total)
      VALUES (?,?,?,?,?,?,?,?,?)
    `)
    const insEvent = db.prepare('INSERT INTO order_events (id, order_id, actor_user_id, kind, to_stage, at) VALUES (?,?,?,?,?,?)')
    const bumpReserved = db.prepare('UPDATE products SET reserved = reserved + ? WHERE id = ?')
    const pickStock = db.prepare('UPDATE products SET on_hand = on_hand - ?, reserved = MAX(0, reserved - ?) WHERE id = ?')
    const insInvoice = db.prepare(`
      INSERT INTO invoices (id, workspace_id, code, business_id, order_id, status, issue_date, due_date, subtotal, vat_total, total, amount_paid)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
    `)
    const bumpBalance = db.prepare('UPDATE businesses SET balance = balance + ? WHERE id = ?')

    const managers = db.prepare<unknown[], Pick<MemberRow, 'user_id'>>("SELECT user_id FROM workspace_members WHERE workspace_id=? AND role_key='manager'").all(wsId).map(r => r.user_id)
    const financeU = db.prepare<unknown[], Pick<MemberRow, 'user_id'>>("SELECT user_id FROM workspace_members WHERE workspace_id=? AND role_key='finance'").all(wsId).map(r => r.user_id)
    const whU = db.prepare<unknown[], Pick<MemberRow, 'user_id'>>("SELECT user_id FROM workspace_members WHERE workspace_id=? AND role_key='warehouse'").all(wsId).map(r => r.user_id)
    const drivers = db.prepare<unknown[], Pick<MemberRow, 'user_id'>>("SELECT user_id FROM workspace_members WHERE workspace_id=? AND role_key='driver'").all(wsId).map(r => r.user_id)
    const STAGE_RANK = { pending: 0, approved: 1, picking: 2, delivery: 3, delivered: 4 }

    ORDERS.forEach((row, i) => {
      const [ci, lines, stage, channel, priority, ageDays, driverIdx] = row
      const rank = STAGE_RANK[stage]
      const placedDate = new Date(Date.now() - (ageDays * 86400000) - (ORDERS.length - i) * 1500000)
      const placed = placedDate.toISOString().replace('T', ' ').slice(0, 19)
      const at = (offsetMin: number) => new Date(placedDate.getTime() + offsetMin * 60000).toISOString().replace('T', ' ').slice(0, 19)

      let subtotal = 0; let vatTotal = 0; let total = 0
      const lr = lines.map(([sku, qty]) => {
        const p = prodBySku[sku]
        const lineTotal = money(p.price * qty)
        const sub = lineTotal / (1 + p.vat / 100)
        subtotal += sub; vatTotal += lineTotal - sub; total += lineTotal
        return { id: uid(), p, qty, lineTotal }
      })

      const orderId = uid()
      const code = `ORD-${30101 + i}`
      const drv = rank >= STAGE_RANK.delivery && driverIdx != null ? drivers[driverIdx] : null
      insOrder.run({
        id: orderId, ws: wsId, code, bid: bizIds[ci], channel, priority, stage,
        subtotal: money(subtotal), vat: money(vatTotal), total: money(total),
        placed,
        appby: rank >= 1 ? managers[i % managers.length] : null, appat: rank >= 1 ? at(12) : null,
        invby: rank >= 2 ? financeU[i % financeU.length] : null, invat: rank >= 2 ? at(30) : null,
        pkby: rank >= 3 ? whU[i % whU.length] : null, pkat: rank >= 3 ? at(55) : null,
        drv, delat: rank >= 4 ? at(120) : null,
      })
      for (const l of lr) {
        insLine.run(l.id, orderId, l.p.id, l.p.sku, l.p.name, l.qty, l.p.price, l.p.vat, l.lineTotal)
        bumpReserved.run(l.qty, l.p.id)
        if (rank >= STAGE_RANK.delivery) pickStock.run(l.qty, l.qty, l.p.id)
      }
      insEvent.run(uid(), orderId, null, 'placed', 'pending', placed)
      if (rank >= 1) insEvent.run(uid(), orderId, null, 'approved', 'approved', at(12))
      if (rank >= 2) insEvent.run(uid(), orderId, null, 'invoiced', 'picking', at(30))
      if (rank >= 3) insEvent.run(uid(), orderId, null, 'picked', 'delivery', at(55))
      if (rank >= 4) insEvent.run(uid(), orderId, null, 'delivered', 'delivered', at(120))

      // Invoice exists once finance has run (stage >= picking).
      if (rank >= 2) {
        const issue = placedDate.toISOString().slice(0, 10)
        const due = addDays(issue, 30)
        const paid = stage === 'delivered' && i % 3 === 0
        insInvoice.run(
          uid(), wsId, `INV-${30101 + i}`, bizIds[ci], orderId,
          paid ? 'paid' : 'open', issue, due,
          money(subtotal), money(vatTotal), money(total), paid ? money(total) : 0,
        )
        if (!paid) bumpBalance.run(money(total), bizIds[ci])
      }
    })

    // order counter continues after the seeded orders
    db.prepare('INSERT INTO counters (workspace_id, name, value) VALUES (?, ?, ?)').run(wsId, 'order', 30100 + ORDERS.length)
    db.prepare('INSERT INTO counters (workspace_id, name, value) VALUES (?, ?, ?)').run(wsId, 'business', CLIENTS.length)

    // ── a few activity-log rows ──
    const insAct = db.prepare('INSERT INTO activity_log (id, workspace_id, actor_user_id, actor_name, kind, severity, message, at) VALUES (?,?,?,?,?,?,?,?)')
    const acts: [who: string, kind: string, severity: string, message: string, minsAgo: number][] = [
      ['Marta Vidal', 'order.approved', 'info', 'Order ORD-30105 approved', 9],
      ['Núria Bosch', 'order.invoiced', 'info', 'Invoice INV-30114 issued to Bar Cremat', 32],
      ['Sergi Domènech', 'order.picked', 'info', 'Order ORD-30108 picked & packed', 60],
      ['Andreu Mas', 'order.delivered', 'ok', 'Order ORD-30117 delivered', 180],
      ['System', 'stock.low', 'warning', 'Low stock: Olives Gordal Caixa 2.5kg', 240],
    ]
    for (const [who, kind, sev, msg, minsAgo] of acts) {
      insAct.run(uid(), wsId, null, who, kind, sev, msg, new Date(Date.now() - minsAgo * 60000).toISOString().replace('T', ' ').slice(0, 19))
    }
  })

  const counts = ['users', 'businesses', 'products', 'orders', 'order_lines', 'invoices']
    .map((t) => `${t}=${db.prepare<[], { c: number }>(`SELECT COUNT(*) c FROM ${t}`).get()!.c}`)
    .join('  ')
  console.log(`test-fixture: built Leon Distribució SL  (${counts})`)
}

run()
