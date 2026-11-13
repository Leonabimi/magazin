// android-smoke.mjs — drives the real Android app on an emulator.
// Playwright attaches to the app's WebView over adb, signs in as the owner and
// a driver, opens real screens, presses the hardware back button, and saves
// device screenshots (status bar included) to e2e/android-shots/.
//
// Expects: an emulator/device on adb with the debug APK installed, and the API
// reachable from it (CI: http://10.0.2.2:3001 with the test fixture loaded).
import { _android as android } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'

const PKG = 'app.magazin.distribution'
const OUT = new URL('./android-shots/', import.meta.url).pathname
mkdirSync(OUT, { recursive: true })

const [device] = await android.devices()
if (!device) throw new Error('no adb device')
console.log('device:', device.model(), device.serial())

let n = 0
const shot = async (name) => {
  const file = `${OUT}${String(++n).padStart(2, '0')}-${name}.png`
  writeFileSync(file, await device.screenshot())
  console.log('  shot', file)
}
const step = (s) => console.log(`\n▶ ${s}`)
// A slow emulator sometimes shows an "isn't responding" dialog for its own
// launcher; it takes the focus and swallows the back key. Close system
// dialogs first so BACK reaches the app.
const back = async () => {
  await device.shell('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS')
  await device.shell('input keyevent KEYCODE_BACK')
}
const failures = []
const check = (cond, label) => { console.log(`  ${cond ? '✓' : '✗'} ${label}`); if (!cond) failures.push(label) }

try {
  step('launch')
  await device.shell(`am force-stop ${PKG}`)
  // As a new install: no session or language left by an earlier run (repeatable locally).
  await device.shell(`pm clear ${PKG}`)
  await device.shell('logcat -c')
  await device.shell(`am start -n ${PKG}/.MainActivity`)
  const webview = await device.webView({ pkg: PKG }, { timeout: 60000 })
  const page = await webview.page()
  await page.waitForSelector('.login-card', { timeout: 60000 })
  await page.waitForTimeout(1500)
  check(await page.evaluate(() => document.documentElement.getAttribute('data-platform')) === 'android', 'runs as the native Android app')
  // The app follows the phone's language; this test reads English, so pick it as a person would.
  if ((await page.getAttribute('html', 'lang').catch(() => 'en')) !== 'en' || !(await page.locator('.portal-card', { hasText: 'Owner' }).count())) {
    await page.locator('button[lang="en"]').filter({ visible: true }).first().click()
    await page.waitForSelector('.portal-card:has-text("Owner")', { timeout: 30000 })
    check(true, 'switched the app to English (the phone is in another language)')
  }
  await shot('sign-in')

  const signIn = async (pg, portal, email) => {
    await pg.click(`.portal-card:has-text("${portal}")`)
    await pg.fill('input[type=email]', email)
    await pg.fill('input[type=password]', 'demo1234')
    await pg.click('.login-cta')
    // Report a sign-in error shown in the form instead of timing out blind.
    await pg.waitForTimeout(1500)
    const err = await pg.locator('.login-card .hint-box').innerText().catch(() => '')
    if (err) console.log('  sign-in message:', err)
  }
  const signOut = async (pg) => {
    const menu = pg.locator('.topbar-menu, .mbar button').first()
    if (await menu.isVisible().catch(() => false)) { await menu.click(); await pg.waitForTimeout(400) }
    await pg.locator('[aria-label="Sign out"], button:has-text("Sign out")').first().click()
    await pg.waitForSelector('.login-card', { timeout: 15000 })
  }

  step('owner signs in')
  await signIn(page, 'Owner', 'owner@leon.es')
  await page.waitForSelector('.main', { timeout: 30000 })
  // An Owner who hasn't accepted the current Terms is asked first (terms-gate.tsx).
  const gate = page.locator('[aria-labelledby="terms-title"]')
  if (await gate.isVisible({ timeout: 3000 }).catch(() => false)) {
    check(await gate.locator('button.btn-accent').isDisabled(), 'the terms must be ticked before continuing')
    await gate.locator('.terms-check input').check()
    await gate.locator('button.btn-accent').click()
    await gate.waitFor({ state: 'hidden', timeout: 10000 })
    check(true, 'the Owner accepts the terms')
  }
  await page.waitForTimeout(2500)
  check(await page.locator('.kpi, .dcard').count() > 0, 'owner dashboard renders')
  await shot('owner-dashboard')
  // Typing the password opened the keyboard; once signed in it is gone, and the tab bar is back.
  const bar = await page.evaluate(() => ({ keyboard: document.documentElement.hasAttribute('data-keyboard'), tabbar: getComputedStyle(document.querySelector('.tabbar')).display }))
  console.log('  after sign-in:', JSON.stringify(bar))
  check(bar.tabbar !== 'none', 'the bottom tab bar shows after signing in')

  step('owner opens orders and an order')
  await page.locator('.topbar-menu, .mbar button').first().click()
  await page.waitForTimeout(400)
  await shot('owner-drawer')
  // Hardware back closes the drawer (and must not leave the app).
  await back()
  await page.waitForTimeout(600)
  check(await page.locator('.nav-scrim').count() === 0, 'back button closed the menu drawer')
  await page.locator('.tab:has-text("Orders")').click()
  await page.waitForTimeout(1500)
  await shot('owner-orders')
  const row = page.locator('.ocard').first()
  if (await row.count()) {
    await row.click()
    await page.waitForSelector('.od-drawer, .modal', { timeout: 10000 })
    await page.waitForTimeout(800)
    await shot('order-detail')
    step('hardware back closes the order')
    await back()
    await page.waitForTimeout(800)
    check(await page.locator('.od-drawer').count() === 0, 'back button closed the order sheet')
    check(await page.locator('.main').count() === 1, 'app still open after back')
  }

  step('owner exports the catalog (Android share sheet)')
  await page.locator('.tab:has-text("Products")').click()
  await page.waitForTimeout(1500)
  await page.locator('button:has-text("Export")').first().click()
  let sharing = false
  for (let i = 0; i < 10 && !sharing; i++) {
    await page.waitForTimeout(1000)
    const ui = String(await device.shell('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml'))
    sharing = /com\.android\.intentresolver|chooser|resolver_list/i.test(ui) || /products-\d{4}-\d\d-\d\d\.csv/.test(ui)
  }
  check(sharing, "Export opened Android's share sheet")
  await shot('owner-export-share')
  await back()
  await page.waitForTimeout(800)

  step('session survives an app restart')
  await device.shell(`am force-stop ${PKG}`)
  await device.shell(`am start -n ${PKG}/.MainActivity`)
  const wv2 = await device.webView({ pkg: PKG }, { timeout: 60000 })
  const page2 = await wv2.page()
  await page2.waitForSelector('.main, .login-card', { timeout: 60000 })
  check(await page2.locator('.main').count() === 1, 'reopened straight into the workspace')
  await page2.waitForTimeout(1500)
  await shot('after-restart')

  step('driver signs in and opens the route')
  const p = page2
  await signOut(p)
  await signIn(p, 'Staff', 'andreu@leon.es')
  await p.waitForSelector('.port-main, .emp-shell, .port-nav', { timeout: 30000 })
  await p.waitForTimeout(2000)
  await shot('driver-tasks')
  check(await p.locator('.tabbar').isVisible(), 'phone tab bar shown')
  await p.locator('.tab:has-text("Route")').click()
  await p.waitForTimeout(6000)
  check(await p.locator('.rm-map, .leaflet-container').count() > 0, 'route map renders')
  await shot('driver-route')

  step('client signs in')
  await signOut(p)
  await signIn(p, 'Client', 'orders@barcremat.com')
  await p.waitForSelector('.tabbar', { timeout: 30000 })
  await p.waitForTimeout(2500)
  await shot('client-portal')

  step('client browses the catalog and places an order')
  await p.locator('.tab:has-text("Catalog")').click()
  await p.waitForSelector('.cat-card-add[aria-label="Add to cart"]', { timeout: 15000 })
  await p.locator('.cat-card-add[aria-label="Add to cart"]').first().click()
  await p.waitForTimeout(500)
  await shot('client-catalog')
  await p.locator('.mbar-cart').click()
  await p.waitForSelector('.cp-cart-pnl')
  await shot('client-cart')
  await p.click('button:has-text("Place order")')
  await p.waitForSelector('.mbar-title:has-text("My orders")', { timeout: 20000 })
  check(await p.locator('.ocard').count() > 0, 'order placed and listed')
  await p.waitForTimeout(800)
  await shot('client-order-placed')

  step('client prints an invoice (native print service)')
  await p.locator('.tab:has-text("More")').click()
  await p.waitForTimeout(400)
  await p.locator('.port-nav-item:has-text("Invoices")').first().click()
  await p.waitForSelector('.ocard-cta:has-text("Print")', { timeout: 15000 })
  await shot('client-invoices')
  await p.locator('.ocard-cta:has-text("Print")').first().click()
  // The system print screen is drawn by com.android.printspooler; wait until
  // its own UI (printer picker / "Save as PDF") is on screen, not just focused.
  let printing = false
  for (let i = 0; i < 15 && !printing; i++) {
    await p.waitForTimeout(1000)
    const ui = String(await device.shell('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml'))
    printing = /package="com\.android\.printspooler"/.test(ui) && /Save as PDF|Select a printer|All printers|Copies/i.test(ui)
  }
  check(printing, "Android's print screen is showing (Save as PDF)")
  await shot('client-invoice-print')
  await back()
  await p.waitForTimeout(1000)

  step('the app in Albanian (shqip)')
  await p.evaluate(() => localStorage.setItem('mz_lang', 'sq'))
  await p.reload()
  await p.waitForSelector('.tabbar', { timeout: 30000 })
  await p.waitForTimeout(1500)
  const tabs = await p.locator('.tab .tab-lbl').allInnerTexts()
  check(tabs.includes('Katalogu') && tabs.includes('Porositë'), `tab bar in Albanian (${tabs.join(', ')})`)
  await shot('client-albanian')
  await p.evaluate(() => localStorage.setItem('mz_lang', 'en'))
} catch (e) {
  failures.push(String(e?.message || e).split('\n')[0])
  console.error(e)
  await shot('failure').catch(() => {})
} finally {
  // Native-side log for crashes the WebView can't report (renderer gone, etc.).
  try {
    writeFileSync(`${OUT}logcat.txt`, String(await device.shell('logcat -d -v time -t 3000')))
    console.log('\n── logcat (crash-related) ──')
    console.log(String(await device.shell("logcat -d -v brief -t 3000 | grep -iE 'FATAL|AndroidRuntime|chromium.*(crash|renderer)|Capacitor|cr_|ActivityManager: .*magazin|DEBUG' | tail -60")))
  } catch { /* device gone */ }
  await device.close()
}

console.log(failures.length ? `\n✗ ${failures.length} failure(s):\n - ${failures.join('\n - ')}` : '\n✓ Android smoke test passed')
process.exit(failures.length ? 1 : 0)
