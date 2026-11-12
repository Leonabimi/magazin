// screens/van.tsx — van sales (backend/src/van.ts; van.ts and van-queue.ts on the phone).
// MyVan (Driver → My van): what is in the van, Sell (VanSaleDialog), the sales
// still waiting for signal with their delivery notes, the day's van sales with
// their invoices, and "Back at the warehouse".
// VansScreen (Warehouse, Manager, Owner → Vans): load a driver's van (inv.adjust),
// and count what came back in the evening (inv.receive); missing goods show.

import * as React from 'react'
import api from '../../api.ts'
import type { Business, Order, Product, VanLoad, VanPricing } from '../../api.ts'
import { DecimalInput, EmptyState, FormField, Modal, PageHead, SearchBox } from './shared.tsx'
import { Icon, Pill } from '../ui.tsx'
import { eur, fmtDate, hm, localDay, matches } from '../format.ts'
import { timeZone } from '../country.ts'
import { mzApp, toast } from '../runtime.ts'
import { deliveryNoteHtml, inVanNow, priceSale, whyRefused } from '../van.ts'
import type { QueuedSale } from '../van.ts'
import { cacheVan, cachedVan, dismissUnsentSale, flushVanQueue, onVanChange, queuedSales, sell, unsentSales } from '../van-queue.ts'
import type { SellResult } from '../van-queue.ts'
import { invoiceHtml, printHtml } from '../invoice-print.ts'
import { t, tn } from '../../i18n.ts'

/** "2026-10-19 06:40:00" (UTC, from the server) → "08:40" here. */
const at = (s: string | null | undefined) => (s ? hm(s.replace(' ', 'T') + 'Z') : '')
const company = () => String(mzApp.current?.user?.company || '')
const newKey = () => window.crypto?.randomUUID?.() || `van-${Date.now()}-${Math.random().toString(36).slice(2)}`

async function printInvoiceData(data: { invoice: { code: string } }) {
  await printHtml(invoiceHtml(data, company()), `${t('Invoice')} ${data.invoice.code}`)
}
function printNote(s: QueuedSale, driver: string) {
  return printHtml(deliveryNoteHtml(s, company(), driver), `${t('Delivery note')} ${s.key.slice(0, 8).toUpperCase()}`)
}

function StatusPill({ load }: { load: VanLoad }) {
  if (load.status === 'checked') return load.missing > 0 ? <Pill kind="danger" dot>{t("{n} missing", { n: load.missing })}</Pill> : <Pill kind="ok" dot>{t("Counted")}</Pill>
  return load.status === 'back' ? <Pill kind="warn" dot>{t("Waiting for the count")}</Pill> : <Pill kind="accent" dot>{t("On the road")}</Pill>
}

// ── Driver: My van ──

export function MyVan({ businesses, orders, driverName }: { businesses: Business[]; orders: Order[]; driverName: string }) {
  const [van, setVan] = React.useState<{ load: VanLoad | null; pricing: VanPricing | null } | null>(null)
  const [offline, setOffline] = React.useState(false)
  const [ver, setVer] = React.useState(0)
  const [selling, setSelling] = React.useState(false)
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => onVanChange(() => setVer((v) => v + 1)), [])
  const refresh = React.useCallback(() => api.myVan()
    .then((v) => { cacheVan(v); setVan(v); setOffline(false) })
    .catch(() => {
      // No signal: the van as it was last loaded on this phone.
      const c = cachedVan()
      setVan(c ? { load: c.load, pricing: c.pricing } : { load: null, pricing: null })
      setOffline(true)
    }), [])
  React.useEffect(() => { refresh() }, [refresh])

  const queued = queuedSales(ver)
  const unsent = unsentSales(ver)
  const load = van?.load ?? null
  const left = load ? inVanNow(load, queued) : {}
  const units = Object.values(left).reduce((s, n) => s + n, 0)
  const sold = load ? orders.filter((o) => o.vanLoadId === load.id) : []

  const back = async () => {
    if (!window.confirm(t("Back at the warehouse? The warehouse then counts what is left in the van."))) return
    setBusy(true)
    try { await api.vanBack(); toast(t("The warehouse will count your van"), { kind: 'ok' }); await refresh() }
    catch (ex) { toast(t(ex?.message || 'Could not save'), { kind: 'danger' }) }
    setBusy(false)
  }
  const printInvoice = async (o: Order) => {
    try { await printInvoiceData(await api.vanSaleInvoice(o.apiId)) }
    catch (ex) { toast(t(ex?.message || 'Could not load the invoice'), { kind: 'danger' }) }
  }

  if (!van) return <div className="fmeta">{t("Loading…")}</div>
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {offline && <div className="hint-box"><Icon name="alert" size={14} /><div>{t("No signal: this is your van as last loaded on this phone. Sales are kept here and sent when the signal is back.")}</div></div>}

      {unsent.length > 0 && (
        <div className="sp-list" role="alert">
          {unsent.map((u) => (
            <div key={u.key} className="sp-row" style={{ flexWrap: 'wrap' }}>
              <div className="sp-main"><b>{t("Not sent: {shop} · {amount}", { shop: u.shopName, amount: eur(u.total) })}</b><small>{whyRefused(u)}{Number(u.cash) > 0 ? ` · ${t("Hand the {amount} you took to Finance.", { amount: eur(Number(u.cash)) })}` : ''}</small></div>
              <div className="ret-actions">
                <button className="btn btn-sm" onClick={() => printNote(u, driverName)}><Icon name="download" size={11} />{t("Delivery note")}</button>
                <button className="btn btn-sm" onClick={() => dismissUnsentSale(u.key)}><Icon name="check" size={11} />{t("Done")}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {queued.length > 0 && (
        <div className="sp-list">
          <div className="sp-row cash-total"><div className="sp-main"><b>{tn(queued.length, "1 sale waiting for signal", "{n} sales waiting for signal")}</b><small>{t("Their invoices are issued when they are sent.")}</small></div>
            <button className="btn btn-sm" onClick={() => flushVanQueue()}><Icon name="refresh" size={11} />{t("Send now")}</button></div>
          {queued.map((s) => (
            <div key={s.key} className="sp-row">
              <div className="sp-main"><b>{s.shopName}</b><small>{at(s.at.replace('T', ' ').slice(0, 19))} · {eur(s.total)}</small></div>
              <button className="btn btn-sm" onClick={() => printNote(s, driverName)}><Icon name="download" size={11} />{t("Delivery note")}</button>
            </div>
          ))}
        </div>
      )}

      {!load ? (
        <EmptyState icon="truck" title={t("Your van is empty")} body={t("The warehouse loads your van in the morning. What is in it, and what you sell from it, shows here.")} />
      ) : (<>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <StatusPill load={load} />
          <span className="fmeta">{t("Loaded at {time} · {n} items in the van", { time: at(load.loaded_at), n: units })}</span>
          <div style={{ flex: 1 }} />
          {load.status === 'open' && <button className="btn" disabled={busy || offline} onClick={back}><Icon name="return" size={13} />{t("Back at the warehouse")}</button>}
          <button className="btn-accent btn" disabled={load.status !== 'open' || units === 0} onClick={() => setSelling(true)}><Icon name="cart" size={13} />{t("Sell")}</button>
        </div>
        <div className="sp-list">
          {load.lines.map((l) => (
            <div key={l.product_id} className="sp-row">
              {/* Sold: on the server, plus sales still waiting on this phone. */}
              <div className="sp-main"><b>{l.name}</b><small>{t("loaded {n}", { n: l.loaded })} · {t("sold {n}", { n: l.sold + l.in_van - (left[l.product_id] ?? 0) })}</small></div>
              <b className="tnum">{t("{n} in the van", { n: left[l.product_id] ?? 0 })}</b>
            </div>
          ))}
        </div>
        {sold.length > 0 && (
          <div className="od-section">
            <h3>{t("Sold from this van")}</h3>
            <div className="sp-list">
              {sold.map((o) => (
                <div key={o.apiId} className="sp-row">
                  <div className="sp-main"><b>{o.client.name}</b><small><span className="mono">{o.id}</span> · {eur(o.total)}</small></div>
                  <button className="btn btn-sm" onClick={() => printInvoice(o)}><Icon name="download" size={11} />{t("Invoice")}</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </>)}
      {selling && load && <VanSaleDialog load={load} pricing={van.pricing} businesses={businesses} driverName={driverName} onClose={() => setSelling(false)} onSold={refresh} />}
    </div>
  )
}

/** One sale from the van: the shop, what it takes, the cash; sent now or kept on the phone. */
export function VanSaleDialog({ load, pricing, businesses, driverName, onClose, onSold }: {
  load: VanLoad; pricing: VanPricing | null; businesses: Business[]; driverName: string; onClose: () => void; onSold: () => unknown
}) {
  const [shopId, setShopId] = React.useState('')
  const [q, setQ] = React.useState('')
  const [cart, setCart] = React.useState<Record<string, string>>({})
  const [empties, setEmpties] = React.useState<Record<string, string>>({})
  const [cash, setCash] = React.useState('')
  const [signedBy, setSignedBy] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [done, setDone] = React.useState<{ result: SellResult; sale: QueuedSale } | null>(null)

  const shops = [...businesses].sort((a, b) => a.name.localeCompare(b.name)).filter((b) => b.id === shopId || matches(q, b.name, b.city))
  const shop = businesses.find((b) => b.id === shopId) || null
  const left = inVanNow(load, queuedSales())
  const lines = load.lines.filter((l) => (left[l.product_id] ?? 0) > 0)
  const qty = (id: string) => Math.floor(Number(cart[id]) || 0)
  const day = localDay(new Date(), timeZone())
  const priced = shop ? priceSale(load, pricing, shop, Object.fromEntries(lines.map((l) => [l.product_id, qty(l.product_id)])), day) : null
  const over = lines.some((l) => qty(l.product_id) > (left[l.product_id] ?? 0) || qty(l.product_id) < 0)
  const cashNum = cash === '' ? 0 : Number(cash)
  const badCash = !(cashNum >= 0)
  const total = priced?.total ?? 0
  const payLater = !!priced && total - (cashNum || 0) > 0.004
  const overLimit = !!shop && payLater && (pricing?.overLimit ?? []).includes(shop.id)
  const returnable = lines.filter((l) => l.returnable)

  const confirm = async () => {
    if (!shop || !priced || !priced.lines.length) return
    const emptiesReturned = Object.fromEntries(Object.entries(empties).map(([k, v]) => [k, Math.floor(Number(v) || 0)]).filter(([, n]) => (n as number) > 0))
    const sale: QueuedSale = {
      key: newKey(), at: new Date().toISOString(), loadId: load.id, businessId: shop.id, shopName: shop.name,
      lines: priced.lines.map((l) => ({ productId: l.productId, qty: l.qty })), priced: priced.lines, total: priced.total,
      cash: cashNum || 0, emptiesReturned: Object.keys(emptiesReturned).length ? emptiesReturned : undefined,
      signedByName: signedBy.trim() || undefined,
    }
    setBusy(true)
    try {
      const result = await sell(sale)
      setDone({ result, sale })
      if (result.sent) { toast(t("Sold to {shop}", { shop: shop.name }), { kind: 'ok' }); mzApp.current?.reload?.() }
      await onSold()
    } catch (ex) {
      if (ex?.code === 'VAN_SHORTAGE') { toast(t("There isn't that much in the van any more."), { kind: 'danger' }); await onSold() }
      else if (ex?.code === 'NOT_KEPT') toast(t("No signal, and this phone's storage is full: the sale was not saved. Try again where there is signal."), { kind: 'danger', ttl: 15000 })
      else toast(t(ex?.message || 'Could not save'), { kind: 'danger' })
    }
    setBusy(false)
  }

  if (done) {
    const r = done.result
    return (
      <Modal onClose={onClose} title={t("Sold to {shop}", { shop: done.sale.shopName })} sub={eur(done.sale.total)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {r.sent
            ? <div className="hint-box"><Icon name="check" size={14} /><div>{t("Order {code}, invoice {invoice}.", { code: r.order.id, invoice: (r.invoice as { invoice: { code: string } }).invoice.code })}</div></div>
            : <div className="hint-box"><Icon name="alert" size={14} /><div>{t("No signal: the sale is kept on this phone and sent when the signal is back. Give the shop the delivery note; the invoice follows.")}</div></div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {r.sent
              ? <button className="btn-accent btn" onClick={() => printInvoiceData(r.invoice as { invoice: { code: string } })}><Icon name="download" size={13} />{t("Print invoice")}</button>
              : <button className="btn-accent btn" onClick={() => printNote(done.sale, driverName)}><Icon name="download" size={13} />{t("Print delivery note")}</button>}
            <button className="btn" onClick={onClose}>{t("Done")}</button>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal onClose={onClose} title={t("Sell from the van")} sub={t("The shop's own prices; the invoice is issued when you confirm.")}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <SearchBox value={q} onChange={setQ} placeholder={t("Search shops")} />
        <FormField label={t("Shop")}>
          <select value={shopId} onChange={(e) => setShopId(e.target.value)} aria-label={t("Shop")}>
            <option value="">{t("Choose a shop")}</option>
            {shops.map((b) => <option key={b.id} value={b.id}>{b.name}{b.city ? ` · ${b.city}` : ''}</option>)}
          </select>
        </FormField>
        <div className="ret-list">
          {lines.map((l) => {
            const n = qty(l.product_id)
            const p = priced?.lines.find((x) => x.productId === l.product_id)
            const bad = n > (left[l.product_id] ?? 0)
            return (
              <div key={l.product_id} className="ret-row">
                <div className="ret-main"><b>{l.name}</b><small>{t("{n} in the van", { n: left[l.product_id] ?? 0 })}{p ? ` · ${eur(p.unit)}${p.discountPct > 0 ? ` (−${p.discountPct}%)` : ''} · ${eur(p.lineTotal)}` : ''}</small></div>
                <div className="ret-actions">
                  <input type="number" inputMode="numeric" min="0" max={left[l.product_id] ?? 0} step="1" value={cart[l.product_id] ?? ''} placeholder="0" aria-invalid={bad || undefined}
                    aria-label={t("Quantity: {name}", { name: l.name })} onChange={(e) => setCart((c) => ({ ...c, [l.product_id]: e.target.value }))} />
                </div>
              </div>
            )
          })}
        </div>
        {returnable.length > 0 && (
          <div className="od-section">
            <h3>{t("Empties given back")}</h3>
            <div className="ret-list">
              {returnable.map((l) => (
                <div key={l.product_id} className="ret-row">
                  <div className="ret-main"><b>{l.name}</b></div>
                  <div className="ret-actions"><input type="number" inputMode="numeric" min="0" step="1" value={empties[l.product_id] ?? ''} placeholder="0"
                    aria-label={t("Empties given back: {name}", { name: l.name })} onChange={(e) => setEmpties((x) => ({ ...x, [l.product_id]: e.target.value }))} /></div>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="od-kv">
          <div><div className="lbl">{t("Total")}</div><div className="val tnum"><b>{shop ? eur(total) : '—'}</b></div></div>
        </div>
        <FormField label={t("Cash taken")}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <DecimalInput value={cash} onChange={setCash} placeholder="0" aria-label={t("Cash taken")} aria-invalid={badCash || undefined} />
            <button type="button" className="btn btn-sm" disabled={!priced} onClick={() => setCash(String(total))}>{t("Paid in full")}</button>
            <button type="button" className="btn btn-sm" onClick={() => setCash('')}>{t("Pay later")}</button>
          </div>
        </FormField>
        {overLimit && <div className="hint-box"><Icon name="alert" size={14} /><div>{t("{shop} is over its credit limit: ask for cash if you can.", { shop: shop!.name })}</div></div>}
        <FormField label={t("Received by")}><input value={signedBy} onChange={(e) => setSignedBy(e.target.value)} placeholder={shop?.contact || ''} /></FormField>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn-accent btn" disabled={busy || !shop || !priced?.lines.length || over || badCash} onClick={confirm}><Icon name="check" size={13} />{t("Confirm sale")}</button>
        </div>
      </div>
    </Modal>
  )
}

// ── Warehouse: Vans ──

/** `canLoad`: inv.adjust (Warehouse, Owner). `canCheck`: inv.receive (Warehouse, Manager, Owner). `embedded` drops the page header (the staff portal has its own). */
export function VansScreen({ products, canLoad, canCheck, embedded = false }: { products: Product[]; canLoad: boolean; canCheck: boolean; embedded?: boolean }) {
  const [loads, setLoads] = React.useState<VanLoad[] | null>(null)
  const [loading, setLoading] = React.useState(false)
  const refresh = React.useCallback(() => api.vanLoads().then(setLoads).catch(() => setLoads([])), [])
  React.useEffect(() => { refresh() }, [refresh])
  const open = (loads || []).filter((l) => l.status !== 'checked')
  const counted = (loads || []).filter((l) => l.status === 'checked')
  return (<>
    {!embedded && <PageHead title={t("Vans")} sub={t("Load drivers' vans in the morning, count what comes back in the evening")} />}
    <div className={embedded ? '' : 'page-body'} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {canLoad && <div><button className="btn-accent btn" onClick={() => setLoading(true)}><Icon name="plus" size={13} />{t("Load a van")}</button></div>}
      {!loads && <div className="fmeta">{t("Loading…")}</div>}
      {loads && loads.length === 0 && <EmptyState icon="truck" title={t("No vans out")} body={t("Load a driver's van in the morning; in the evening count what came back.")} />}
      {open.map((l) => <VanCard key={l.id} load={l} canCheck={canCheck} onDone={refresh} />)}
      {counted.length > 0 && (
        <div className="od-section">
          <h3>{t("Counted in the last 14 days")}</h3>
          <div className="sp-list">
            {counted.map((l) => (
              <div key={l.id} className="sp-row" style={{ flexWrap: 'wrap' }}>
                <div className="sp-main"><b>{l.driver_name}</b><small>{fmtDate(l.loaded_at.slice(0, 10))} · {t("loaded {n}", { n: l.lines.reduce((s, x) => s + x.loaded, 0) })} · {t("sold {n}", { n: l.lines.reduce((s, x) => s + x.sold, 0) })} · {t("back {n}", { n: l.lines.reduce((s, x) => s + (x.counted ?? 0), 0) })}{l.checked_by_name ? ` · ${l.checked_by_name}` : ''}</small>
                  {l.missing > 0 && <small>{l.lines.filter((x) => x.missing > 0).map((x) => `${x.missing} × ${x.name}`).join(', ')}</small>}</div>
                <StatusPill load={l} />
              </div>
            ))}
          </div>
        </div>
      )}
      {loading && <LoadVanDialog products={products} onClose={() => setLoading(false)} onLoaded={() => { setLoading(false); refresh(); mzApp.current?.reload?.() }} />}
    </div>
  </>)
}

/** A van on the road or back: what was loaded and sold, and (canCheck) the evening count. */
function VanCard({ load, canCheck, onDone }: { load: VanLoad; canCheck: boolean; onDone: () => unknown }) {
  const [counts, setCounts] = React.useState<Record<string, string>>({})
  const [busy, setBusy] = React.useState(false)
  const n = (id: string, max: number) => { const v = counts[id]; return v == null || v === '' ? max : Number(v) }
  const bad = load.lines.some((l) => { const c = n(l.product_id, l.in_van); return !Number.isInteger(c) || c < 0 || c > l.in_van })
  const check = async () => {
    setBusy(true)
    try {
      const out = await api.checkVan(load.id, Object.fromEntries(load.lines.map((l) => [l.product_id, n(l.product_id, l.in_van)])))
      toast(out.missing > 0 ? t("Van counted: {n} missing", { n: out.missing }) : t("Van counted: everything is back in stock"), { kind: out.missing > 0 ? 'warn' : 'ok' })
      await onDone(); mzApp.current?.reload?.()
    } catch (ex) { toast(t(ex?.message || 'Could not save'), { kind: 'danger' }) }
    setBusy(false)
  }
  return (
    <div className="ret-list">
      <div className="ret-row">
        <div className="ret-main"><b>{load.driver_name}</b><small>{t("Loaded at {time} · {n} items in the van", { time: at(load.loaded_at), n: load.in_van })}{load.back_at ? ` · ${t("back at {time}", { time: at(load.back_at) })}` : ''}</small></div>
        <StatusPill load={load} />
      </div>
      {canCheck && <div className="fmeta">{t("Count what came back: it goes back into stock. What is short is recorded as missing.")}</div>}
      {load.lines.map((l) => {
        const v = counts[l.product_id] ?? ''
        const c = n(l.product_id, l.in_van)
        return (
          <div key={l.product_id} className="ret-row">
            <div className="ret-main"><b>{l.name}</b><small>{t("loaded {n}", { n: l.loaded })} · {t("sold {n}", { n: l.sold })} · {t("{n} in the van", { n: l.in_van })}</small></div>
            {canCheck && <div className="ret-actions">
              <input type="number" inputMode="numeric" min="0" max={l.in_van} step="1" value={v} placeholder={String(l.in_van)} aria-invalid={(!Number.isInteger(c) || c < 0 || c > l.in_van) || undefined}
                aria-label={t("Counted: {name}", { name: l.name })} onChange={(e) => setCounts((x) => ({ ...x, [l.product_id]: e.target.value }))} />
            </div>}
          </div>
        )
      })}
      {canCheck && <div className="ret-row"><div className="ret-main" /><div className="ret-actions"><button className="btn-accent btn btn-sm" disabled={busy || bad} onClick={check}><Icon name="check" size={11} />{t("Save the count")}</button></div></div>}
    </div>
  )
}

/** Load a driver's van from the warehouse's available stock. */
function LoadVanDialog({ products, onClose, onLoaded }: { products: Product[]; onClose: () => void; onLoaded: () => void }) {
  const [drivers, setDrivers] = React.useState<{ user_id: string; name: string }[] | null>(null)
  const [driver, setDriver] = React.useState('')
  const [q, setQ] = React.useState('')
  const [qty, setQty] = React.useState<Record<string, string>>({})
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => {
    api.team().then((m: { user_id: string; name: string; role_key: string; status: string }[]) => setDrivers(m.filter((x) => x.role_key === 'driver' && x.status !== 'disabled'))).catch(() => setDrivers([]))
  }, [])
  const stocked = products.filter((p) => p.active && p.available > 0)
  const shown = stocked.filter((p) => matches(q, p.name, p.sku) || Number(qty[p.id]) > 0)
  const lines = stocked.map((p) => ({ productId: p.id, qty: Math.floor(Number(qty[p.id]) || 0), max: p.available })).filter((l) => l.qty > 0)
  const bad = stocked.some((p) => { const v = Number(qty[p.id] || 0); return !Number.isInteger(v) || v < 0 || v > p.available })
  const submit = async () => {
    setBusy(true)
    try {
      const load = await api.loadVan(driver, lines.map(({ productId, qty: n }) => ({ productId, qty: n })))
      toast(t("Van of {name} loaded: {n} items", { name: load.driver_name, n: lines.reduce((s, l) => s + l.qty, 0) }), { kind: 'ok' })
      onLoaded()
    } catch (ex) {
      toast(ex?.code === 'VAN_NOT_COUNTED' ? t("Count what came back on this van before loading it again.") : t(ex?.message || 'Could not save'), { kind: 'danger' })
    }
    setBusy(false)
  }
  return (
    <Modal onClose={onClose} title={t("Load a van")} sub={t("The goods leave the warehouse stock until the van is counted in the evening.")}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <FormField label={t("Driver")}>
          <select value={driver} onChange={(e) => setDriver(e.target.value)} aria-label={t("Driver")}>
            <option value="">{drivers ? t("Choose a driver") : t("Loading…")}</option>
            {(drivers || []).map((d) => <option key={d.user_id} value={d.user_id}>{d.name}</option>)}
          </select>
        </FormField>
        <SearchBox value={q} onChange={setQ} placeholder={t("Search products")} />
        <div className="ret-list">
          {shown.length === 0 && <div className="fmeta" style={{ padding: 12 }}>{t("Nothing matches these filters.")}</div>}
          {shown.map((p) => (
            <div key={p.id} className="ret-row">
              <div className="ret-main"><b>{p.name}</b><small>{p.sku} · {t("{n} available", { n: p.available })}</small></div>
              <div className="ret-actions"><input type="number" inputMode="numeric" min="0" max={p.available} step="1" value={qty[p.id] ?? ''} placeholder="0"
                aria-invalid={(Number(qty[p.id] || 0) > p.available) || undefined} aria-label={t("Quantity: {name}", { name: p.name })}
                onChange={(e) => setQty((x) => ({ ...x, [p.id]: e.target.value }))} /></div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          <button className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button className="btn-accent btn" disabled={busy || !driver || !lines.length || bad} onClick={submit}><Icon name="truck" size={13} />{t("Load the van")}</button>
        </div>
      </div>
    </Modal>
  )
}
