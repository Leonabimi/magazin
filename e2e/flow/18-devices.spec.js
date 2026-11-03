// flow/18-devices.spec.js — the parts that need a device: push notifications
// to phones (Android through Firebase, iPhone through Apple, answered by
// flow/push-sink.mjs: who is told what at each step, in their phone's
// language, a dead token forgotten, a new deal announced), the camera scanner
// (Chromium's fake camera filming a real EAN-13 barcode: receiving stock and
// the shop's Scan), and printing (the invoice, credit note and receipt as PDF).
import { chromium } from '@playwright/test'
import { join } from 'node:path'
import { test, expect, api, list, state, signIn, nav, watch, modal, pushes, pushTo, sql1, WEB, coverPage, uncoverPage } from './lib.js'
import { COVERAGE } from './coverage.js'
import { writeBarcodeVideo } from './barcode-video.js'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
const TOKENS = {
  manager: 'android-manager-0000000001', owner: 'ios-owner-000000000000001', finance: 'android-finance-000000001',
  warehouse: 'ios-warehouse-00000000001', driver2: 'android-driver2-00000001', shop: 'ios-teura-shop-000000001', stale: 'gone-android-kujtim-00001',
}

test('push: each step tells whoever acts next, on their phone, in its language', async () => {
  const { owner, staff, shopLogins, shops, products, deliveryDates } = state()
  const tok = {
    owner: await login(owner, 'owner'), manager: await login(staff.manager), finance: await login(staff.finance),
    warehouse: await login(staff.warehouse), driver: await login(staff.driver), driver2: await login(staff.driver2), shop: await login(shopLogins.teura[0], 'client'),
  }
  // The server says which phones it can reach.
  expect((await api(tok.manager, 'GET', '/me')).body.push).toEqual(expect.arrayContaining(['android', 'ios']))
  const reg = async (t, token, platform, lang) => expect((await api(t, 'POST', '/push/devices', { token, platform, lang })).status).toBe(200)
  await reg(tok.manager, TOKENS.manager, 'android', 'sq')
  await reg(tok.owner, TOKENS.owner, 'ios', 'en')
  await reg(tok.finance, TOKENS.finance, 'android', 'en')
  await reg(tok.warehouse, TOKENS.warehouse, 'ios', 'sq')
  await reg(tok.driver2, TOKENS.driver2, 'android', 'sq')
  await reg(tok.shop, TOKENS.shop, 'ios', 'en')
  await reg(tok.driver, TOKENS.stale, 'android', 'sq')
  // Bad registrations are refused.
  expect((await api(tok.manager, 'POST', '/push/devices', { token: 'short', platform: 'android' })).status).toBe(400)
  expect((await api(tok.manager, 'POST', '/push/devices', { token: TOKENS.manager, platform: 'windows' })).status).toBe(400)
  expect((await api(null, 'POST', '/push/devices', { token: TOKENS.manager, platform: 'android' })).status).toBe(401)

  // The shop orders: the Owner (iPhone, English) and the manager (Android, Albanian) hear of it.
  let n = (await pushes()).length
  const o = (await api(tok.shop, 'POST', '/orders', { businessId: shops.teura.id, lines: [{ productId: products['COCA-33'].id, qty: 3 }], deliveryDate: deliveryDates[0] })).body.order
  const gm = await pushTo(TOKENS.manager, 'Porosi e re për miratim', { after: n })
  expect(gm).toMatchObject({ platform: 'android', channel: 'orders', authorized: true, data: { orderId: o.id, code: o.code, stage: 'pending' } })
  expect(gm.body).toBe(`${o.code} · Restorant Te Ura · ${o.total.toFixed(2).replace('.', ',')} €`)
  const ow = await pushTo(TOKENS.owner, 'New order to approve', { after: n })
  expect(ow).toMatchObject({ platform: 'ios', topic: 'com.magazin.app', authorized: true })
  expect(ow.host).toContain('sandbox')
  expect(ow.body).toBe(`${o.code} · Restorant Te Ura · €${o.total.toFixed(2)}`)

  // Approved by the manager: Finance, not the manager who did it.
  n = (await pushes()).length
  expect((await api(tok.manager, 'POST', `/orders/${o.id}/approve`)).status).toBe(200)
  await pushTo(TOKENS.finance, 'Order ready to invoice', { after: n })
  // Invoiced: the warehouse, in Albanian.
  expect((await api(tok.finance, 'POST', `/orders/${o.id}/invoice`)).status).toBe(200)
  await pushTo(TOKENS.warehouse, 'Porosi gati për përgatitje', { after: n })
  // Picked: Valon (Prizren) gets the stop; the shop hears it is on its way.
  expect((await api(tok.warehouse, 'POST', `/orders/${o.id}/pick`)).status).toBe(200)
  await pushTo(TOKENS.driver2, 'Ndalesë e re dërgimi', { after: n })
  const onWay = await pushTo(TOKENS.shop, `Order ${o.code} is on its way`, { after: n })
  expect(onWay.body).toBe('Track it under Live tracking.')
  const sofar = (await pushes()).slice(n)
  expect(sofar.filter((p) => p.token === TOKENS.manager)).toHaveLength(0)

  // Moved to Kujtim, whose phone no longer has the app: the dead token is forgotten.
  const team = await list(tok.owner, '/team')
  const kujtim = team.find((m) => m.email === staff.driver.email).user_id
  const valon = team.find((m) => m.email === staff.driver2.email).user_id
  expect(sql1('SELECT COUNT(*) n FROM push_devices WHERE token = ?', TOKENS.stale).n).toBe(1)
  expect((await api(tok.owner, 'POST', `/orders/${o.id}/assign-driver`, { driverUserId: kujtim })).status).toBe(200)
  await expect.poll(() => sql1('SELECT COUNT(*) n FROM push_devices WHERE token = ?', TOKENS.stale).n, { timeout: 10_000 }).toBe(0)
  n = (await pushes()).length
  expect((await api(tok.owner, 'POST', `/orders/${o.id}/assign-driver`, { driverUserId: valon })).status).toBe(200)
  await pushTo(TOKENS.driver2, 'Ndalesë e re dërgimi', { after: n })

  // Delivered: the shop is thanked.
  n = (await pushes()).length
  expect((await api(tok.driver2, 'POST', `/orders/${o.id}/deliver`, { signedByName: 'Arta Krasniqi', cashCollected: o.total })).status).toBe(200)
  const done = await pushTo(TOKENS.shop, `Order ${o.code} was delivered`, { after: n })
  expect(done.body).toBe('Thank you! The invoice is under Invoices.')

  // A new deal is announced once to the shops it is for (Silver: Te Ura), in English here.
  n = (await pushes()).length
  const promo = await api(tok.owner, 'POST', '/promotions', { name: 'Fanta 100+', productId: products['FANTA-33'].id, minQty: 100, discountPct: 2, tiers: ['Silver'] })
  expect(promo.status).toBe(200)
  const deal = await pushTo(TOKENS.shop, 'New deal: Fanta 100+', { after: n })
  expect(deal.body).toBe('2% off Fanta Portokall 0.33L × 24 from 100 units')
  await new Promise((r) => setTimeout(r, 1500))
  expect((await pushes()).slice(n).filter((p) => p.title.includes('Fanta 100+'))).toHaveLength(1)
  expect((await api(tok.owner, 'DELETE', `/promotions/${promo.body.promotion?.id ?? promo.body.id}`)).status).toBe(200)

  // Signing out on a phone forgets it; nothing more reaches it.
  expect((await api(tok.finance, 'POST', '/push/devices/forget', { token: TOKENS.finance })).status).toBe(200)
  n = (await pushes()).length
  const o2 = (await api(tok.shop, 'POST', '/orders', { businessId: shops.teura.id, lines: [{ productId: products['COCA-33'].id, qty: 3 }], deliveryDate: deliveryDates[0] })).body.order
  expect((await api(tok.manager, 'POST', `/orders/${o2.id}/approve`)).status).toBe(200)
  await new Promise((r) => setTimeout(r, 1500))
  expect((await pushes()).slice(n).filter((p) => p.token === TOKENS.finance)).toHaveLength(0)
  // A password change signs the phone out too.
  const t2 = await login(staff.warehouse)
  expect((await api(t2, 'POST', '/auth/password', { currentPassword: staff.warehouse.password, newPassword: 'Magazina-2026-c' })).status).toBe(200)
  expect(sql1('SELECT COUNT(*) n FROM push_devices WHERE token = ?', TOKENS.warehouse).n).toBe(0)
  const t3 = await login({ ...staff.warehouse, password: 'Magazina-2026-c' })
  expect((await api(t3, 'POST', '/auth/password', { currentPassword: 'Magazina-2026-c', newPassword: staff.warehouse.password })).status).toBe(200)
  // Close the open order so the day's numbers stay whole.
  expect((await api(tok.owner, 'POST', `/orders/${o2.id}/cancel`, { reason: 'provë' })).status).toBe(200)
})

/** A Chromium of its own: a fake camera filming `code`, as a phone held over a box would. */
async function cameraBrowser(code) {
  const video = writeBarcodeVideo(join(import.meta.dirname, '../report/flow', `barcode-${code}.y4m`), code)
  const browser = await chromium.launch({ args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] })
  const context = await browser.newContext({ baseURL: WEB, viewport: { width: 1280, height: 900 }, permissions: ['camera'] })
  const page = await context.newPage()
  if (COVERAGE) await coverPage(page)
  return { browser, page }
}

test('the camera reads a barcode: stock received, and a shop scans into its cart', async () => {
  const { owner, shopLogins } = state()
  const before = (await list(await login(owner, 'owner'), '/products')).find((p) => p.sku === 'RUG-05').on_hand
  // Receiving stock: the camera sees Ujë Rugove's code (2000000000022).
  let { browser, page } = await cameraBrowser('2000000000022')
  let w = watch(page)
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Products')
  await page.getByRole('button', { name: 'Receive stock' }).click()
  const m = modal(page)
  await expect(m.locator('.scan-cam.on')).toBeVisible({ timeout: 20_000 })
  await expect(m.getByText('Ujë Rugove 0.5L × 12')).toBeVisible({ timeout: 30_000 })
  await m.getByRole('button', { name: 'Add to stock' }).click()
  await expect(m.getByLabel('Received')).toContainText('× Ujë Rugove 0.5L × 12 added')
  const added = Number((await m.getByLabel('Received').innerText()).match(/(\d+) × Ujë/)[1])
  expect((await list(await login(owner, 'owner'), '/products')).find((p) => p.sku === 'RUG-05').on_hand).toBe(before + added)
  w.check()
  await uncoverPage(page)
  await browser.close()

  // The shop's catalog Scan: the camera sees Birra Peja's crate (2000000000015).
  ;({ browser, page } = await cameraBrowser('2000000000015'))
  w = watch(page)
  await signIn(page, 'client', shopLogins.liria[0].email, shopLogins.liria[0].password)
  await nav(page, 'Catalog')
  await page.getByRole('button', { name: 'Scan barcodes' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Birra Peja 0.5L × 20 — added to the cart' }).first()).toBeVisible({ timeout: 30_000 })
  await page.locator('.modal-bg .modal').last().getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('.cat-card', { hasText: 'PEJA-50' }).locator('.cat-card-incart')).toBeVisible()
  w.check()
  await uncoverPage(page)
  await browser.close()
})

test('printing: the invoice, a credit note and a receipt come out as PDF pages', async () => {
  const { owner, invoices: inv, orders: o } = state()
  const browser = await chromium.launch({ args: ['--no-sandbox'] })
  const context = await browser.newContext({ baseURL: WEB, viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  if (COVERAGE) await coverPage(page)
  const w = watch(page)
  // Keep what each Print button hands to the printer: printHtml writes it into a hidden frame.
  await page.addInitScript(() => {
    window.__printed = []
    new MutationObserver((changes) => {
      for (const c of changes) for (const f of c.addedNodes) {
        if (f.tagName !== 'IFRAME') continue
        let at = -1
        const grab = setInterval(() => {
          let html = ''
          try { html = f.contentDocument?.body?.innerText ? f.contentDocument.documentElement.outerHTML : '' } catch { /* not ours */ }
          if (html.length > 200) { if (at < 0) at = window.__printed.push(html) - 1; else window.__printed[at] = html }
          if (!f.isConnected) clearInterval(grab)
        }, 30)
      }
    }).observe(document, { childList: true, subtree: true })
  })
  await signIn(page, 'owner', owner.email, owner.password)
  const printed = async (click) => {
    const n = await page.evaluate(() => window.__printed.length)
    await click()
    await expect.poll(() => page.evaluate(() => window.__printed.length), { timeout: 10_000 }).toBeGreaterThan(n)
    return page.evaluate(() => window.__printed.at(-1))
  }
  const toPdf = async (html) => {
    const p = await context.newPage()
    await p.setContent(html, { waitUntil: 'load' })
    const pdf = await p.pdf({ format: 'A4', printBackground: true })
    const text = await p.evaluate(() => document.body.innerText)
    await p.close()
    return { pdf, text }
  }
  await nav(page, 'Invoices')
  // The invoice with a returned crate: its credit note prints too.
  await page.locator('tr.emp-row', { hasText: inv.o2.code }).filter({ visible: true }).click()
  const doc = page.locator('.inv-doc')
  const invoice = await toPdf(await printed(() => doc.getByRole('button', { name: 'Print / PDF' }).click()))
  expect(invoice.pdf.subarray(0, 5).toString()).toBe('%PDF-')
  expect(invoice.pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g).length).toBeGreaterThanOrEqual(1)
  expect(invoice.text).toContain(inv.o2.code)
  const cn = await toPdf(await printed(() => doc.locator('.inv-credit button').first().click()))
  expect(cn.pdf.subarray(0, 5).toString()).toBe('%PDF-')
  expect(cn.text).toMatch(/CN-\d{4}-\d{5}/)
  expect(cn.text).toContain(inv.o2.code)
  await doc.getByRole('button', { name: 'Close' }).click()

  // The fiscal receipt of the individual, on 80 mm paper.
  await nav(page, 'Orders')
  await page.getByRole('textbox', { name: 'Search order, business or city' }).fill(o.o6.code)
  await page.locator('tr', { hasText: o.o6.code }).filter({ visible: true }).click()
  const receipt = await printed(() => page.locator('.od-receipt').first().getByRole('button', { name: 'Print' }).click())
  const r = await toPdf(receipt)
  expect(r.pdf.subarray(0, 5).toString()).toBe('%PDF-')
  expect(r.text).toContain('TEST')
  expect(r.text).toContain(state().company.nui)
  w.check()
  await uncoverPage(page)
  await browser.close()
})
