// screens/shop-prices.tsx — prices agreed with one shop (backend/src/routes/shop-prices.ts,
// rules in ../shop-prices.ts). ShopPricesDialog (Businesses → Prices): a fixed
// price or a percent off for a product, or a percent off the whole catalog,
// optionally until a date; ShopPricesPanel is the same for the General Manager
// (staff portal → Shop prices, with a shop picker). ShopPriceReport (Promotions):
// the month's discount per shop.

import * as React from 'react'
import api from '../../api.ts'
import type { Business, Product, ShopPriceReport as Report, ShopPriceRow } from '../../api.ts'
import { DecimalInput, FormField, Modal } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { decimal, eur, fmtDate } from '../format.ts'
import { mzApp, toast } from '../runtime.ts'
import { shopUnit } from '../shop-prices.ts'
import { t, tn } from '../../i18n.ts'

const ALL = ''

/** "−3%" or "16,20 €", and what it makes of the list price. */
function describe(r: ShopPriceRow) {
  if (r.kind === 'pct') return `−${decimal(r.value)}%`
  return eur(r.value)
}

const SUB = "Prices agreed with this shop. Its orders get them automatically; if a promotion is cheaper, the promotion counts."

export function ShopPricesDialog({ biz, products, onClose }: { biz: Pick<Business, 'id' | 'name'>; products: Product[]; onClose: () => void }) {
  return (
    <Modal onClose={onClose} title={t("Prices · {name}", { name: biz.name })} sub={t(SUB)}>
      <ShopPricesEditor biz={biz} products={products} />
    </Modal>
  )
}

/** The General Manager's page (staff portal): pick a shop, then its prices. */
export function ShopPricesPanel({ businesses, products }: { businesses: Pick<Business, 'id' | 'name'>[]; products: Product[] }) {
  const [id, setId] = React.useState(businesses[0]?.id ?? '')
  const biz = businesses.find((b) => b.id === id) || null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <FormField label={t("Shop")}>
        <select value={id} onChange={(e) => setId(e.target.value)}>{businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      </FormField>
      <div className="fmeta">{t(SUB)}</div>
      {biz && <ShopPricesEditor key={biz.id} biz={biz} products={products} />}
    </div>
  )
}

function ShopPricesEditor({ biz, products }: { biz: Pick<Business, 'id' | 'name'>; products: Product[] }) {
  const [rows, setRows] = React.useState<ShopPriceRow[] | null>(null)
  const [productId, setProductId] = React.useState(ALL)
  const [kind, setKind] = React.useState<'price' | 'pct'>('pct')
  const [value, setValue] = React.useState('')
  const [endsOn, setEndsOn] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const load = React.useCallback(() => api.shopPrices(biz.id).then(setRows).catch(() => setRows([])), [biz.id])
  React.useEffect(() => { load() }, [load])

  const product = products.find((p) => p.id === productId) || null
  const pick = (id: string) => { setProductId(id); if (!id) setKind('pct') }
  const n = Number(value)
  // A fixed price at or above the catalog price would never be charged (the server refuses it too).
  const notBelow = kind === 'price' && !!product && n > 0 && n >= product.price
  const ok = n > 0 && (kind === 'pct' ? n <= 90 : !!product && !notBelow)
  const preview = product && ok ? shopUnit(product.price, { id: '', productId: product.id, kind, value: n, endsOn: null }) : null

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!ok || busy) return
    setBusy(true)
    try {
      await api.saveShopPrice({ businessId: biz.id, productId: productId || null, kind, value: n, endsOn: endsOn || null })
      toast(t("Price saved for {name}", { name: biz.name }), { kind: 'ok' })
      setValue(''); setEndsOn(''); await load(); mzApp.current?.reload?.()
    } catch (ex) { toast(t(ex?.message || 'Could not save'), { kind: 'danger' }) }
    setBusy(false)
  }
  const remove = async (r: ShopPriceRow) => {
    try { await api.deleteShopPrice(r.id); await load(); toast(t("Price removed"), { kind: 'ok' }) }
    catch (ex) { toast(t(ex?.message || 'Could not save'), { kind: 'danger' }) }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {!rows && <div className="fmeta">{t("Loading…")}</div>}
      {rows && rows.length === 0 && <div className="fmeta">{t("No special prices yet: this shop pays the catalog price.")}</div>}
      {rows && rows.length > 0 && (
        <div className="sp-list">
          {rows.map((r) => (
            <div key={r.id} className="sp-row">
              <div className="sp-main">
                <b>{r.productName || t("Whole catalog")}</b>
                <small>
                  {r.productId && r.listPrice != null ? t("catalog {price}", { price: eur(r.listPrice) }) : t("every product without its own price")}
                  {r.endsOn ? ` · ${t("until {date}", { date: fmtDate(r.endsOn) })}` : ''}
                </small>
              </div>
              <b className="tnum sp-val">{describe(r)}{r.kind === 'pct' && r.listPrice != null ? <small> · {eur(shopUnit(r.listPrice, r))}</small> : null}</b>
              <button className="btn btn-sm" onClick={() => remove(r)} aria-label={t("Remove the price for {name}", { name: r.productName || t("Whole catalog") })}><Icon name="trash" size={11} /></button>
            </div>
          ))}
        </div>
      )}
      <form className="od-section" onSubmit={save}>
        <h3>{t("Add or change a price")}</h3>
        <div className="od-grid-2">
          <FormField label={t("Product")}>
            <select value={productId} onChange={(e) => pick(e.target.value)}>
              <option value={ALL}>{t("Whole catalog")}</option>
              {products.filter((p) => p.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </FormField>
          <div className="form-field">
            <span className="form-lbl">{t("Price")}</span>
            <div className="fseg" role="group" aria-label={t("Price")}>
              <button type="button" aria-pressed={kind === 'pct'} onClick={() => setKind('pct')}>{t("% off")}</button>
              <button type="button" aria-pressed={kind === 'price'} disabled={!product} onClick={() => setKind('price')}>{t("Fixed price")}</button>
            </div>
          </div>
          <FormField label={kind === 'pct' ? t("Percent off") : t("Price per unit (€, incl. VAT)")}>
            <DecimalInput value={value} onChange={setValue} placeholder={kind === 'pct' ? '3' : product ? decimal(product.price) : ''} />
          </FormField>
          <FormField label={t("Until (optional)")}><input type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} /></FormField>
        </div>
        {notBelow && product && <div className="fmeta" role="alert" style={{ color: 'var(--danger)' }}>{t("A fixed price must be below the catalog price ({price}).", { price: eur(product.price) })}</div>}
        {preview != null && product && (
          <div className="fmeta">{t("{product}: {from} → {to}", { product: product.name, from: eur(product.price), to: eur(preview) })}</div>
        )}
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
          <button type="submit" className="btn-accent btn" disabled={!ok || busy}><Icon name="check" size={13} />{busy ? t("Saving…") : t("Save price")}</button>
        </div>
      </form>
    </div>
  )
}

/** This month's discount given through shop prices, per shop. */
export function ShopPriceReport() {
  // This month where the workspace is (the server counts it the same way).
  const now = new Date()
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const [r, setR] = React.useState<Report | null>(null)
  React.useEffect(() => { api.shopPriceReport(month).then(setR).catch(() => setR(null)) }, [month])
  if (!r || !r.shops.length) return null
  return (
    <div className="od-section">
      <h3>{t("Special prices this month")}</h3>
      <div className="fmeta">{t("Discount given through shop prices: {amount}", { amount: eur(r.total) })}</div>
      {r.shops.map((s) => (
        <div key={s.businessId} className="ret-top">
          <span>{s.businessName} <small className="fmeta">· {tn(s.prices, "1 price", "{n} prices")} · {tn(s.orders, "1 order", "{n} orders")}</small></span>
          <b className="tnum">{eur(s.discount)}</b>
        </div>
      ))}
    </div>
  )
}
