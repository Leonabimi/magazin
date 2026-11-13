// @vitest-environment jsdom
// api.test.ts — the HTTP client: what it sends, how errors come back, the
// session-ended signal, signing out, server addresses, the wire → app adapters,
// and the order list's delta sync, optional parts sent only when given, storage
// that throws. fetch is faked; no server is needed.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import api, { ApiError, normalizeServer } from './api.ts'

type Call = { url: string; init: RequestInit }
let calls: Call[] = []
/** Answer each request with the next reply ({ status, body }), recording what was sent. */
function serve(...replies: { status?: number; body?: unknown }[]) {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const r = replies.shift() ?? { body: {} }
    const status = r.status ?? 200
    return { ok: status < 400, status, text: async () => (r.body === undefined ? '' : JSON.stringify(r.body)) }
  }))
}
const sent = (i = 0) => ({ url: calls[i].url, method: calls[i].init.method, headers: calls[i].init.headers as Record<string, string>, body: calls[i].init.body ? JSON.parse(String(calls[i].init.body)) : undefined })

beforeEach(() => { localStorage.clear(); api.logout() })
afterEach(() => vi.unstubAllGlobals())

describe('what each call sends', () => {
  // The calls the browser flow doesn't reach (phone push, corrections, the operator's void…): method, path, body.
  test.each([
    ['resendInvite', () => api.resendInvite('m1'), 'POST', '/members/m1/invite', undefined],
    ['voidSubscriptionInvoice', () => api.voidSubscriptionInvoice('i1', 'paid twice'), 'POST', '/ops/invoices/i1/void', { reason: 'paid twice' }],
    ['registerPush', () => api.registerPush('tok', 'android', 'sq'), 'POST', '/push/devices', { token: 'tok', platform: 'android', lang: 'sq' }],
    ['forgetPush', () => api.forgetPush('tok'), 'POST', '/push/devices/forget', { token: 'tok' }],
    ['deletePurchase', () => api.deletePurchase('p1'), 'DELETE', '/purchases/p1', undefined],
    ['cancelReceipt', () => api.cancelReceipt('r1', 'wrong amount'), 'POST', '/fiscal/receipts/r1/cancel', { reason: 'wrong amount' }],
    ['vanSaleInvoice', () => api.vanSaleInvoice('ORD 1'), 'GET', '/van/sales/ORD%201/invoice', undefined],
    ['correctCredit', () => api.correctCredit('b 1', { creditId: 'c1', amount: 5, note: 'typo' }), 'POST', '/businesses/b%201/credit/correct', { creditId: 'c1', amount: 5, note: 'typo' }],
    ['deleteShopPrice', () => api.deleteShopPrice('sp1'), 'DELETE', '/shop-prices/sp1', undefined],
    ['assignDriver', () => api.assignDriver('o1', 'u1'), 'POST', '/orders/o1/assign-driver', { driverUserId: 'u1' }],
  ] as const)('%s', async (_name, call, method, path, body) => {
    serve({ body: { receipt: {}, credit: { id: 'c2', amount: 5 } } })
    await call()
    expect(sent()).toMatchObject({ method, body })
    expect(new URL(sent().url, 'http://x').pathname.replace(/^\/api/, '')).toBe(path)
  })

  test('ping: a server that does not answer is not a Magazin server', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    expect(await api.ping('https://nowhere.test')).toBe(false)
  })
})

describe('what the forms send', () => {
  test('a product with every field, and one with only a name: blanks are not sent', async () => {
    serve({ body: { product: {} } }, { body: { product: {} } }, { body: { product: {} } })
    await api.createProduct({ name: 'Raki', sku: ' RAK-1 ', price: '9.5', vat: 18, stock: '12.4', cat: 'Spirits', supplier: 'Rrushi', description: 'Grape', unit: 'bottle',
      abv: 45, image: 'https://img/raki.png', cost: '7', unitsPerCase: 6, minOrder: 2, reorderQty: 0, active: false, featured: true, perishable: false, requiresAge: true, returnable: false } as never)
    expect(sent(0).body).toMatchObject({ name: 'Raki', sku: 'RAK-1', salePrice: 9.5, vatRate: 18, openingStock: 12, category: 'Spirits', supplier: 'Rrushi', description: 'Grape', unit: 'bottle',
      abv: 45, imageUrl: 'https://img/raki.png', costPrice: 7, unitsPerCase: 6, minOrderQty: 2, reorderQty: 0, active: false, featured: true, perishable: false, ageRestricted: true, returnable: false })
    await api.createProduct({ name: 'Ujë', price: '', stock: '-3', reorderQty: '' } as never)
    expect(sent(1).body).toEqual(expect.objectContaining({ name: 'Ujë', salePrice: 0, openingStock: 0 }))
    for (const k of ['vatRate', 'category', 'abv', 'costPrice', 'reorderQty', 'active']) expect(sent(1).body).not.toHaveProperty(k)
    await api.updateProduct('p1', { brand: 'Peja', supplier: '', volume: '0.5L', description: '', unit: 'case', barcode: '123', abv: 0, image: '' } as never)
    expect(sent(2).body).toMatchObject({ brand: 'Peja', supplier: '', volume: '0.5L', unit: 'case', barcode: '123', imageUrl: '' })
    expect(sent(2).body).not.toHaveProperty('abv')
  })

  test('a shop: created with what is filled in; updated, a blank box clears the field and a missing one is left alone', async () => {
    serve({ body: { business: {} } }, { body: { business: {} } }, { body: { business: {} } })
    await api.createBusiness({ name: 'Market Liria', city: '  ', contact: ' Besnik ', email: 'b@l.test', phone: '', address: 'Rr. 1', kind: 'consumer', notes: ' back door ', paymentTerms: 14, vatId: '811' } as never)
    expect(sent(0).body).toMatchObject({ name: 'Market Liria', city: '', contactName: 'Besnik', address: 'Rr. 1', kind: 'consumer', notes: 'back door', paymentTermsDays: 14 })
    for (const k of ['phone', 'tier', 'creditLimit']) expect(sent(0).body).not.toHaveProperty(k)
    await api.createBusiness({ name: 'Kiosk' } as never)
    expect(sent(1).body).toEqual({ name: 'Kiosk', city: '' })
    await api.updateBusiness('b1', { contact: '', email: ' x@y.test ', vatId: null, city: '' } as never)
    expect(sent(2).body).toEqual(expect.objectContaining({ contactName: '', email: 'x@y.test' }))
    expect(sent(2).body).not.toHaveProperty('city')
    expect(sent(2).body).not.toHaveProperty('vatId')
  })

  test('an invite with no role is a General Manager; a payment with no method is a transfer; the query strings', async () => {
    serve(...Array.from({ length: 12 }, () => ({ body: { receipts: [], days: [], returns: [], movements: [], standingOrders: [], member: {}, payment: {}, invoice: {} } })))
    await api.inviteEmployee({ name: 'Drita', email: 'd@x.test' } as never)
    expect(sent(0).body).toMatchObject({ memberType: 'employee', roleKey: 'manager' })
    await api.payInvoice('i1', '20')
    expect(sent(1).body).toMatchObject({ amount: 20, method: 'transfer' })
    await api.markInvoicePaid('s1')
    expect(sent(2).body).toEqual({})
    await api.fiscalReceipts()
    await api.myCash()
    await api.driverCash({ month: '2026-10' })
    await api.driverCash({})
    await api.standingOrders()
    await api.returns({ month: '2026-10' })
    await api.returns({})
    await api.emptiesHistory('b 1', 'p 1')
    await api.cancel('o1')
    const urls = calls.slice(3).map((c) => new URL(c.url, 'http://x').pathname + new URL(c.url, 'http://x').search)
    expect(urls.map((u) => u.replace(/^\/api/, ''))).toEqual([
      '/fiscal/receipts', '/cash/mine', '/cash/drivers?month=2026-10', '/cash/drivers?day=', '/standing-orders',
      '/returns?month=2026-10', '/returns', '/empties/history?businessId=b%201&productId=p%201', '/orders/o1/cancel',
    ])
    expect(sent(11).body).toEqual({ reason: 'cancelled' })
  })
})

describe('requests', () => {
  test('JSON body and content-type only when there is a body; bearer token once signed in', async () => {
    serve({ body: { token: 'tok-1', user: {} } }, { body: {} })
    await api.login('a@b.c', 'pw', 'owner')
    expect(sent(0)).toMatchObject({ method: 'POST', body: { email: 'a@b.c', password: 'pw', portal: 'owner' } })
    expect(sent(0).headers['content-type']).toBe('application/json')
    expect(api.token).toBe('tok-1')
    await api.approve('o1')
    expect(sent(1).url).toMatch(/\/orders\/o1\/approve$/)
    expect(sent(1).headers.authorization).toBe('Bearer tok-1')
    expect(sent(1).headers['content-type']).toBeUndefined()
  })

  test('server errors become ApiError with code and details', async () => {
    serve({ status: 409, body: { error: { code: 'STOCK_SHORTAGE', message: 'too many', details: { shortages: [1] } } } })
    const err = await api.post('/orders', {}).catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect([err.status, err.code, err.message, err.details]).toEqual([409, 'STOCK_SHORTAGE', 'too many', { shortages: [1] }])
  })

  test('a gateway or tunnel answering with its own page is an ApiError, not a JSON crash', async () => {
    const page = (status: number, text: string) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: status < 400, status, text: async () => text })))
    page(502, 'An error occurred with this application.\n\nDNS_HOSTNAME_NOT_FOUND')
    let err = await api.me().catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect([err.status, err.code, err.message]).toEqual([502, 'HTTP_502', 'the server is not reachable right now — try again in a moment'])
    page(404, '<html>Not Found</html>')
    err = await api.me().catch((e) => e)
    expect([err.status, err.code, err.message]).toEqual([404, 'HTTP_404', 'the server refused the request'])
    page(200, '<!doctype html><html>the web app, not the API</html>')
    err = await api.me().catch((e) => e)
    expect([err.status, err.code]).toEqual([502, 'BAD_RESPONSE'])
  })

  test('no connection is status 0 / NETWORK, so screens can say "offline"', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const err = await api.me().catch((e) => e)
    expect([err.status, err.code]).toEqual([0, 'NETWORK'])
  })

  test('a 401 on a signed-in request announces that the session ended', async () => {
    api.token = 'old'
    const heard = vi.fn()
    window.addEventListener('mz:session-ended', heard)
    serve({ status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'password changed' } } })
    await api.me().catch(() => {})
    expect(heard).toHaveBeenCalledOnce()
    // …but a wrong password at sign-in does not
    serve({ status: 401, body: { error: { code: 'BAD_CREDENTIALS' } } })
    await api.login('a@b.c', 'nope').catch(() => {})
    expect(heard).toHaveBeenCalledOnce()
    window.removeEventListener('mz:session-ended', heard)
  })

  test('signing out forgets the token at once, then ends the session on the server after the push token is forgotten', async () => {
    serve({ body: { ok: true } })
    api.token = 'tok-9'
    let pushForgotten: () => void = () => {}
    api.logout(new Promise<void>((resolve) => { pushForgotten = resolve }))
    expect(api.token).toBeNull()
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toHaveLength(0)
    pushForgotten()
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    expect(sent(0)).toMatchObject({ method: 'POST' })
    expect(sent(0).url).toMatch(/\/auth\/logout$/)
    expect(sent(0).headers.authorization).toBe('Bearer tok-9')
    // Offline, or nothing to end: signing out still works and nothing throws.
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    api.token = 'tok-10'
    expect(() => api.logout()).not.toThrow()
    expect(api.token).toBeNull()
    await new Promise((r) => setTimeout(r, 0))
    serve()
    api.logout()
    await new Promise((r) => setTimeout(r, 0))
    expect(calls).toHaveLength(0)
  })

  test('placeOrder sends the idempotency key, delivery day and channel', async () => {
    serve({ body: { order: {} } })
    await api.placeOrder('b1', [{ productId: 'p1', qty: 2 }], 'key-1', 'note', { deliveryDate: '2026-10-10', channel: 'Phone' })
    expect(sent().headers['idempotency-key']).toBe('key-1')
    expect(sent().body).toEqual({ businessId: 'b1', lines: [{ productId: 'p1', qty: 2 }], notes: 'note', deliveryDate: '2026-10-10', channel: 'Phone' })
  })

  test('advanceOrder calls the endpoint for the next pipeline step', async () => {
    const step = async (stage: string) => { serve({ body: {} }); await api.advanceOrder({ stage, apiId: 'o1' }, { signedByName: 'Besnik', cash: '12.5' }); return sent() }
    expect((await step('pending')).url).toMatch(/approve$/)
    expect((await step('approved')).url).toMatch(/invoice$/)
    expect((await step('picking')).url).toMatch(/pick$/)
    expect(await step('delivery')).toMatchObject({ body: { signedByName: 'Besnik', cashCollected: 12.5 } })
    expect((await step('delivery')).body.emptiesReturned).toBeUndefined()
    serve({ body: {} })
    await api.advanceOrder({ stage: 'delivery', apiId: 'o1' }, { empties: { crate: '4', keg: '', other: 0 } })
    expect(sent().body.emptiesReturned).toEqual({ crate: 4 })   // whole positive counts only
    await expect(api.advanceOrder({ stage: 'delivered', apiId: 'o1' })).rejects.toMatchObject({ code: 'WRONG_STAGE' })
  })
})

describe('catalog and business edits', () => {
  test('editing a product sends its reorder quantity', async () => {
    serve({ body: {} })
    await api.updateProduct('p1', { name: 'Ice tea', price: 9.6, par: 30, reorderQty: 99 })
    expect(sent()).toMatchObject({ method: 'PATCH', body: { parLevel: 30, reorderQty: 99 } })
    serve({ body: {} })
    await api.updateProduct('p1', { reorderQty: 0 })
    expect(sent().body.reorderQty).toBe(0)           // 0 is a quantity too
    serve({ body: {} })
    await api.updateProduct('p1', { reorderQty: '' })
    expect(sent().body).not.toHaveProperty('reorderQty')
  })

  test('clearing the cost price sends 0; leaving it out keeps it (a category rename sends no cost)', async () => {
    serve({ body: {} })
    await api.updateProduct('p1', { name: 'Ice tea', cost: 0 })
    expect(sent().body.costPrice).toBe(0)
    serve({ body: {} })
    await api.updateProduct('p1', { cost: '' })
    expect(sent().body.costPrice).toBe(0)
    serve({ body: {} })
    await api.updateProduct('p1', { cost: '6.4' })
    expect(sent().body.costPrice).toBe(6.4)
    serve({ body: {} })
    await api.updateProduct('p1', { cat: 'Water' })
    expect(sent().body).toEqual({ category: 'Water' })
  })

  test('the stock on hand is never sent when editing (it moves by receiving stock)', async () => {
    serve({ body: {} })
    await api.updateProduct('p1', { name: 'Ice tea', stock: 200 })
    expect(sent().body).not.toHaveProperty('stock')
    expect(sent().body).not.toHaveProperty('openingStock')
  })

  test('clearing a shop\'s email, phone, contact, address or notes clears them; the city stays', async () => {
    serve({ body: {} })
    await api.updateBusiness('b1', { name: 'Market Ylli', city: 'Gjilan', email: '', phone: '  ', contact: '', address: '', notes: '' })
    expect(sent()).toMatchObject({ method: 'PATCH', body: { name: 'Market Ylli', city: 'Gjilan', email: '', phone: '', contactName: '', address: '', notes: '' } })
    serve({ body: {} })
    await api.updateBusiness('b1', { city: '' })
    expect(sent().body).toEqual({})                  // a required field left blank is not sent
  })

  test('a field the form did not send is left alone', async () => {
    serve({ body: {} })
    await api.updateBusiness('b1', { paymentTerms: 30 })   // Finance's form
    expect(sent().body).toEqual({ paymentTermsDays: 30 })
  })
})

describe('server address', () => {
  test('normalizeServer adds the scheme people leave out', () => {
    expect(normalizeServer(' app.magazin.com/ ')).toBe('https://app.magazin.com')
    expect(normalizeServer('localhost:3001')).toBe('http://localhost:3001')
    expect(normalizeServer('192.168.1.5:3001')).toBe('http://192.168.1.5:3001')
    expect(normalizeServer('/api')).toBe('/api')
    expect(normalizeServer('')).toBe('')
    // A bare public address gets https: plain http is only for local servers.
    expect(normalizeServer('203.0.113.5:3001')).toBe('https://203.0.113.5:3001')
    expect(normalizeServer('10.0.2.2:3001/api')).toBe('http://10.0.2.2:3001/api')
    expect(normalizeServer('ftp://files.example.com')).toBe('ftp://files.example.com')   // left for the check to refuse
  })
  test('setServer refuses plain http to a public server', () => {
    api.setServer('')
    expect(() => api.setServer('http://app.magazin.com')).toThrow(/not a usable server address/)
    expect(api.base).toBe(api.defaultBase)
    expect(localStorage.getItem('mz_server')).toBeNull()
    api.setServer('http://192.168.1.20:3001')
    expect(api.base).toBe('http://192.168.1.20:3001')
    api.setServer('')
  })
  test('setServer is remembered and empty goes back to the default', () => {
    api.setServer('app.magazin.com')
    expect(api.base).toBe('https://app.magazin.com')
    expect(localStorage.getItem('mz_server')).toBe('https://app.magazin.com')
    api.setServer('')
    expect(api.base).toBe(api.defaultBase)
  })
})

describe('adapters', () => {
  const { adaptProduct, adaptBusiness, adaptOrder } = api.adapters
  test('product: numbers, availability and defaults', () => {
    const p = adaptProduct({ id: 'p', sku: 'S', name: 'N', sale_price: '14.4', on_hand: 10, reserved: 3, vat_rate: 18 })
    expect(p).toMatchObject({ price: 14.4, stock: 10, reserved: 3, available: 7, cat: 'Other', unit: 'bottle', minOrder: 1, active: true })
  })
  test('business: both API spellings, stable colour', () => {
    const b = adaptBusiness({ id: 'b1', name: 'Liria', contact_name: 'Besnik', payment_terms_days: 15 })
    expect(b).toMatchObject({ contact: 'Besnik', terms: 15 })
    expect(b.color).toBe(adaptBusiness({ id: 'b1' }).color)
  })
  test('business: the shop credit we owe it, 0 when the server sends none', () => {
    expect(adaptBusiness({ id: 'b1', balance: '12.5', credit: '20' })).toMatchObject({ balance: 12.5, credit: 20 })
    expect(adaptBusiness({ id: 'b1' }).credit).toBe(0)
  })
  test('order: what is still due on its invoice, null before invoicing', () => {
    expect(adaptOrder({ id: 'u', code: 'ORD-2', amount_due: '0', lines: [] }).amountDue).toBe(0)
    expect(adaptOrder({ id: 'u', code: 'ORD-2', lines: [] }).amountDue).toBeNull()
  })
  test('statement: numbers, and the shop credit used on a line', () => {
    const s = api.adapters.adaptStatement({ opening: '0', closing: '-20', totals: { debit: '10', credit: '30' }, lines: [
      { kind: 'credit_applied', debit: 0, credit: 0, amount: '15.5', balance: '-20' }, { kind: 'refund', debit: '5', credit: 0, balance: '-15' }] })
    expect(s).toMatchObject({ opening: 0, closing: -20, totals: { debit: 10, credit: 30 } })
    expect(s.lines[0]).toMatchObject({ kind: 'credit_applied', amount: 15.5, balance: -20 })
    expect(s.lines[1]).not.toHaveProperty('amount')
  })
  test('order: display code vs api id, delivery day, standing order', () => {
    const o = adaptOrder({ id: 'uuid', code: 'ORD-1', business_id: 'b1', business_name: 'Liria', total: '33.3', delivery_date: '2026-10-12', standing_order_id: 's1', lines: [{ sku: 'A', name: 'a', qty: '2', price: '1.5' }] })
    expect(o).toMatchObject({ id: 'ORD-1', apiId: 'uuid', clientId: 'b1', total: 33.3, items: 2, deliveryDate: '2026-10-12', standingOrderId: 's1' })
    expect(o.lines).toEqual([{ sku: 'A', name: 'a', qty: 2, price: 1.5 }])
  })
  test('order line: the VAT rate it was sold at (for margins on net prices)', () => {
    const o = adaptOrder({ id: 'u', code: 'ORD-2', lines: [{ sku: 'A', name: 'a', qty: 1, price: '14.4', vat_rate: 18 }, { sku: 'B', name: 'b', qty: 1, price: '2', vat_rate: 0 }] })
    expect(o.lines.map((l) => l.vat)).toEqual([18, 0])
  })
  test('order: units given back at delivery, and an invoice cancelled after it (what revenue leaves out)', () => {
    const o = adaptOrder({ id: 'u', code: 'ORD-3', invoice_cancelled: 1, lines: [{ sku: 'A', name: 'a', qty: 5, price: '2', returned: '2' }, { sku: 'B', name: 'b', qty: 1, price: '2', returned: 0 }] })
    expect(o.invoiceCancelled).toBe(true)
    expect(o.lines.map((l) => l.returned)).toEqual([2, undefined])
    expect(adaptOrder({ id: 'u', code: 'ORD-4', lines: [] }).invoiceCancelled).toBe(false)
  })
})

describe('shop credit', () => {
  test('reads a shop\'s credit and pays it back with the method and reference', async () => {
    serve({ body: { available: '12.5', movements: [{ id: 'm1', kind: 'return', amount: '12.5' }] } }, { body: { available: 2.5, movements: [] } })
    const c = await api.shopCredit('b 1')
    expect(sent(0)).toMatchObject({ method: 'GET' })
    expect(sent(0).url).toMatch(/\/businesses\/b%201\/credit$/)
    expect(c).toEqual({ available: 12.5, movements: [{ id: 'm1', kind: 'return', amount: 12.5 }] })
    const after = await api.refundCredit('b1', { amount: 10, method: 'cash', reference: '', note: 'at the office' })
    expect(sent(1)).toMatchObject({ method: 'POST', body: { amount: 10, method: 'cash', note: 'at the office' } })
    expect(sent(1).url).toMatch(/\/businesses\/b1\/credit\/refund$/)
    expect(sent(1).body).not.toHaveProperty('reference')
    expect(after.available).toBe(2.5)
  })
  test('using credit is a payment with method credit', async () => {
    serve({ body: { ok: true } })
    await api.payInvoice('i1', '7.50', 'credit')
    expect(sent()).toMatchObject({ method: 'POST', body: { amount: 7.5, method: 'credit' } })
  })
})

describe('syncOrders', () => {
  const row = (id: string, placed: string, stage = 'pending') => ({ id, code: id.toUpperCase(), business_id: 'b', placed_at: placed, stage, lines: [] })
  test('first call loads everything; later calls fetch only changes and merge them', async () => {
    serve({ body: { orders: [row('a', '2026-10-01'), row('b', '2026-10-02')], cursor: 'c1' } })
    const first = await api.syncOrders(null)
    expect(sent().url).toMatch(/\/orders$/)
    expect(first.map((o) => o.apiId)).toEqual(['a', 'b'])

    serve({ body: { orders: [row('b', '2026-10-02', 'approved'), row('c', '2026-10-03')], cursor: 'c2', delta: true } })
    const next = await api.syncOrders(first)
    expect(sent().url).toMatch(/\/orders\?since=c1$/)
    expect(next.map((o) => [o.apiId, o.stage])).toEqual([['a', 'pending'], ['b', 'approved'], ['c', 'pending']])

    serve({ body: { orders: [], cursor: 'c3', delta: true } })
    expect(await api.syncOrders(next)).toBe(next) // nothing changed: same list, no re-render
  })
})

describe('the client: what is left', () => {
  test('optional parts sent only when given: paid on a day, a standing order list for one shop, an empties note, an order with its date and channel and no key', async () => {
    serve({ body: {} }, { body: { standingOrders: [] } }, { body: { balances: [] } }, { body: { order: {} } })
    await api.markInvoicePaid('i1', '2026-11-01')
    expect(sent(0).body).toEqual({ paidOn: '2026-11-01' })
    await api.standingOrders('b 1')
    expect(sent(1).url).toContain('/standing-orders?businessId=b%201')
    await api.countEmpties('b1', 'p1', 4, 'counted at the door')
    expect(sent(2).body).toEqual({ businessId: 'b1', productId: 'p1', count: 4, note: 'counted at the door' })
    await api.placeOrder('b1', [{ productId: 'p1', qty: 1 }], undefined, 'back door', { deliveryDate: '2026-11-05', channel: 'Phone' })
    expect(sent(3).body).toEqual({ businessId: 'b1', lines: [{ productId: 'p1', qty: 1 }], notes: 'back door', deliveryDate: '2026-11-05', channel: 'Phone' })
    expect(sent(3).headers).not.toHaveProperty('idempotency-key')
  })

  test('an empty answer is an empty object; a refusal with no error body has no code', async () => {
    serve({ status: 200, body: undefined }, { status: 409, body: {} })
    expect(await api.get('/x')).toEqual({})
    const err = await api.get('/y').catch((e) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(409)
  })

  test('storage that throws: the token is kept in memory instead', () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    try {
      api._t = 'mem-token'
      expect(api.token).toBe('mem-token')
    } finally { get.mockRestore(); api._t = null }
  })

  test('ping: an empty address asks this site', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ name: 'magazin-api' }) }))
    vi.stubGlobal('fetch', fetch)
    expect(await api.ping('')).toBe(true)
    expect(fetch.mock.calls[0][0]).toBe('/health')
  })

  test('the order list answer without a cursor starts over next time', async () => {
    serve({ body: { orders: [] } })
    await api.syncOrders(null)
    serve({ body: { orders: [] } })
    await api.syncOrders([])
    expect(calls[0].url).not.toContain('since=')
  })

  test('adapters: a product with no availability works it out; an order with no lines; a line placed yesterday', () => {
    const { adaptProduct, adaptOrder } = api.adapters
    expect(adaptProduct({ id: 'p', on_hand: '9', reserved: '4' }).available).toBe(5)
    expect(adaptProduct({ id: 'p' }).available).toBe(0)
    expect(adaptOrder({ id: 'u', code: 'ORD-5' }).lines).toEqual([])
    const yesterday = new Date(Date.now() - 86_400_000).toISOString()
    expect(adaptOrder({ id: 'u', code: 'ORD-6', placed_at: yesterday, lines: [] }).placed).toBe('Yesterday')
  })
})
