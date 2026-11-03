// screens/order-detail.tsx — shared order drawer, used by every role.
// Everything shown here comes from the order, its customer record, the catalog
// and its invoices (given, or loaded here for the Invoice tab) — no placeholder
// figures, and never an invoice number the server didn't issue.

import * as React from 'react'
import { STAGES, computeOrderTotals } from '../data.tsx'
import { DecimalInput, FormField } from './shared.tsx'
import { Icon, Pill, Pipeline } from '../ui.tsx'
import { dayLabel, eur, fmtDate, hm, km } from '../format.ts'
import { RouteMap } from './route-map.tsx'
import { depotCity, fmtDuration, googleMapsStopUrl, orderStop, usePlannedRoute } from './route-plan.ts'
import { walkOrder, warehouseLayout } from './warehouse-layout.ts'
import { ScanDialog } from './scanner.tsx'
import { findByCode, useScannerWedge } from '../barcode.ts'
import { haptic } from '../../native.ts'
import { standardVat } from '../country.ts'
import { t, tn } from '../../i18n.ts'
import api from '../../api.ts'
import type { FiscalReceipt } from '../../api.ts'
import { mzApp, toast } from '../runtime.ts'
import { can } from '../session.ts'
import type { SessionUser } from '../session.ts'
import { printReceipt } from '../receipt-print.ts'
import { REASONS, cashAtDoor, overReturned, returnsValue } from '../returns.ts'

function OrderDetail(props) {
  return props.order ? <OrderDrawer {...props} /> : null;
}

// "3h", "2d" — how long ago a timestamp was.
function ago(iso, now) {
  if (!iso) return null;
  const m = Math.max(0, (now - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${Math.round(m)}m`;
  if (m < 48 * 60) return `${Math.round(m / 60)}h`;
  return `${Math.round(m / 1440)}d`;
}
const STATUS_LABEL = { open: "Open", paid: "Paid", void: "Void", draft: "Draft" };
const when = (iso) => iso ? `${fmtDate(iso)} · ${hm(iso)}` : null;

// Split from OrderDetail so the hooks below always run in the same order.
function OrderDrawer({ order, role = "manager", onClose, onAdvance, onCancel, onEdit = null, products = [], businesses = [], invoices: given = null, busy = false }) {
  // The order row only carries the customer's name/city; the business record has the rest.
  const biz = businesses.find(b => b.id === (order.clientId || order.client.id)) || {};
  const client = { ...order.client, ...biz, name: order.client.name || biz.name, city: order.client.city || biz.city, tier: biz.tier || order.client.tier };
  // Screens that don't keep the invoice list (staff, Dispatch) get it here, for the
  // Invoice tab and the customer's open and overdue invoices.
  const wantsInvoices = !given && (role === "finance" || role === "manager") && !!order.apiId && !!mzApp.current?.live && can(mzApp.current?.user as SessionUser, "fin.view");
  const [loaded, setLoaded] = React.useState(null);
  React.useEffect(() => {
    if (!wantsInvoices) return;
    let alive = true;
    api.invoices().then(r => { if (alive) setLoaded(r); }).catch(() => {});
    return () => { alive = false; };
  }, [wantsInvoices, order.apiId]);
  const invoices = given || loaded;
  const myInvoices = invoices ? invoices.filter(i => i.business_id === client.id && i.status !== "void") : null;
  // This order's own invoice; a cancelled one still shows, as void.
  const ownInvoices = invoices ? invoices.filter(i => i.order_id && i.order_id === order.apiId) : [];
  const orderInvoice = ownInvoices.find(i => i.status !== "void") || ownInvoices[0];
  const overdue = myInvoices ? myInvoices.filter(i => i.overdue) : null;

  const shortLines = order.lines.filter(l => {
    const p = products.find(x => x.sku === l.sku);
    if (!p) return false;
    // Before picking, this order's own units are already in `reserved`.
    const avail = ["pending", "approved", "picking"].includes(order.stage) ? (p.stock || 0) : (p.available ?? p.stock ?? 0);
    return avail < l.qty;
  });
  const stockOk = shortLines.length === 0;
  // A shop's credit limit, balance and terms are for the Owner, the General Manager and Finance
  // (fin.view); the server leaves them out for Warehouse and Drivers, so nothing is shown as 0 there.
  const seesMoney = can(mzApp.current?.user as SessionUser, "fin.view");
  const limit = Number(client.limit) || 0;
  const balance = Number(client.balance) || 0;
  const exposure = balance + (order.stage === "pending" || order.stage === "approved" ? order.total : 0);
  const overCredit = limit > 0 && exposure > limit;

  const tabs = [
    role === "warehouse" ? "Pick list" : "Overview",
    ...(role === "warehouse" || order.stage === "picking" ? ["Layout"] : []),
    "Lines",
    ...(role === "driver" || order.stage === "delivery" ? ["Route"] : []),
    ...(role === "driver" && order.stage === "delivery" ? ["Proof"] : []),
    ...(role === "finance" || role === "manager" ? ["Invoice"] : []),
    "Customer",
    "Timeline",
  ];
  const [tab, setTab] = React.useState(tabs[0]);
  const [now] = React.useState(() => Date.now());
  const [proof, setProof] = React.useState({ signedByName: client.contact || "", notes: "", cash: "", empties: {}, returns: {} });
  const tooMany = overReturned(order.lines, proof.returns).length > 0;

  React.useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const age = ago(order.placedAt, now);
  const stale = order.stage === "pending" && order.placedAt && now - new Date(order.placedAt).getTime() > 24 * 3600 * 1000;
  const canAct = onAdvance && order.stage !== "delivered" && order.stage !== "cancelled";
  // Lines and delivery day can change until the order is invoiced; a shop only until it is approved.
  const canEdit = onEdit && (role === "client" ? order.stage === "pending" : order.stage === "pending" || order.stage === "approved");

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="od-drawer" onClick={e => e.stopPropagation()}>
        <header className="od-hd">
          <div className="od-hd-l">
            <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><Icon name="return" size={13} /></button>
            <div className="od-id">
              <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", letterSpacing: "0.06em", textTransform: "uppercase" }}>{t("Order")}</div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em" }}>{order.id}</h2>
                <Pill kind="accent">{order.channel}</Pill>
                {order.priority === "High" && <Pill kind="warn">{t("High priority")}</Pill>}
                {age && order.stage !== "delivered" && <span className={`od-sla ${stale ? "warn" : "ok"}`}><Icon name="clock" size={11} />{t("Open {age}", { age })}</span>}
              </div>
            </div>
          </div>
          <div className="od-hd-r">
            <div className="od-total">
              <div className="lbl">{t("Order total")}</div>
              <div className="val">{eur(order.total)}</div>
            </div>
            {canEdit && <button className="btn" onClick={() => onEdit(order)}><Icon name="edit" size={13} />{t("Change order")}</button>}
            {onCancel && order.stage !== "delivered" && order.stage !== "cancelled" && (
              <button className="btn" onClick={() => { if (window.confirm(t("Cancel order {code}? Reserved stock is released.", { code: order.id }))) onCancel(order.id); }}>
                <Icon name="x" size={13} />{t("Cancel order")}
              </button>
            )}
            {canAct && (
              <button className="btn-accent btn" disabled={busy || (order.stage === "delivery" && tooMany)} onClick={() => onAdvance(order.id, order.stage === "delivery" ? proof : undefined)}>
                <Icon name="check" size={13} />{actionLabel(role, order.stage)}
              </button>
            )}
          </div>
        </header>

        <div className="od-pipe-wrap">
          <Pipeline stage={order.stage} />
          <div className="od-meta">
            <span><Icon name="clock" size={11} />{t("Placed {when}", { when: order.placedAt ? when(order.placedAt) : order.placed })}</span>
            {order.deliveryDate && order.stage !== "delivered" && order.stage !== "cancelled" && <span><Icon name="truck" size={11} />{t("Delivery {day}", { day: dayLabel(order.deliveryDate) })}</span>}
            <span><Icon name="user" size={11} />{client.contact || client.name}</span>
            <span><Icon name="pin" size={11} />{client.city}</span>
            {order.driver && <span><Icon name="truck" size={11} />{order.driver}</span>}
          </div>
        </div>

        <nav className="od-tabs">
          {tabs.map(tb => <button key={tb} aria-pressed={tab === tb} onClick={() => setTab(tb)}>{t(tb)}</button>)}
        </nav>

        <div className="od-body">
          {/* Receipts are for fin.view and the shop itself (the server refuses everyone else). */}
          {order.stage === "delivered" && order.apiId && (seesMoney || role === "client") && <OrderReceipts order={order} canCancel={role === "finance" || mzApp.current?.user?.type === "owner"} />}
          {tab === "Overview" && <OverviewTab order={order} client={client} products={products} stockOk={stockOk} shortLines={shortLines} overCredit={overCredit} exposure={exposure} limit={limit} overdue={overdue} seesMoney={seesMoney} />}
          {tab === "Lines"    && <LinesTab order={order} products={products} />}
          {tab === "Pick list"&& <PickTab order={order} products={products} />}
          {tab === "Layout"   && <LayoutTab order={order} products={products} />}
          {tab === "Invoice"  && <InvoiceTab order={order} client={client} products={products} invoice={orderInvoice} known={!!invoices} />}
          {tab === "Customer" && <CustomerTab client={client} invoices={myInvoices} overdue={overdue} seesMoney={seesMoney} />}
          {tab === "Route"    && <RouteTab order={order} businesses={businesses} />}
          {tab === "Proof"    && <ProofTab proof={proof} setProof={setProof} order={order} products={products} />}
          {tab === "Timeline" && <TimelineTab order={order} />}
        </div>
      </div>
    </div>
  );
}

function actionLabel(role, stage) {
  if (stage === "pending") return t("Approve order");
  if (stage === "approved") return t("Generate invoice");
  if (stage === "picking") return t("Mark picked");
  if (stage === "delivery") return role === "driver" ? t("Confirm delivery") : t("Mark delivered");
  return t("Next step →");
}

function OverviewTab({ order, client, products, stockOk, shortLines, overCredit, exposure, limit, overdue, seesMoney }) {
  const totals = computeOrderTotals(order, products);
  return (
    <div className="od-grid-2">
      <div className="od-section">
        <h3>{t("Customer")}</h3>
        <div className="od-kv">
          <div><div className="lbl">{t("Business")}</div><div className="val">{client.name}</div></div>
          <div><div className="lbl">{t("Tier")}</div><div className="val">{client.tier ? t(client.tier) : "—"}</div></div>
          <div><div className="lbl">{t("City")}</div><div className="val">{client.city || "—"}</div></div>
          {seesMoney && <div><div className="lbl">{t("Credit limit")}</div><div className="val mono">{limit ? eur(limit) : "—"}</div></div>}
        </div>
      </div>
      <div className="od-section">
        <h3>{t("Order")}</h3>
        <div className="od-kv">
          <div><div className="lbl">{t("Items")}</div><div className="val">{order.items}</div></div>
          <div><div className="lbl">{t("Subtotal")}</div><div className="val mono">{eur(totals.subtotal)}</div></div>
          <div><div className="lbl">{t("VAT")}</div><div className="val mono">{eur(totals.vatTotal)}</div></div>
          <div><div className="lbl">{t("Total")}</div><div className="val mono" style={{ fontSize: 18, fontWeight: 700 }}>{eur(order.total)}</div></div>
        </div>
      </div>
      <div className="od-section" style={{ gridColumn: "1 / -1" }}>
        <h3>{t("Checks")}</h3>
        <div className="od-checks">
          <CheckRow ok={stockOk} ok_text={t("Every line is in stock")} warn_text={tn(shortLines.length, "Short on 1 line", "Short on {n} lines")} detail={stockOk ? null : shortLines.map(l => `${l.name} ×${l.qty}`).join(", ")} />
          {seesMoney && <CheckRow ok={!overCredit} ok_text={limit ? t("Within credit · {used} of {limit}", { used: eur(exposure), limit: eur(limit) }) : t("No credit limit set")} warn_text={t("Over credit limit · {used} of {limit}", { used: eur(exposure), limit: eur(limit) })} />}
          {overdue && <CheckRow ok={overdue.length === 0} ok_text={t("No overdue invoices")} warn_text={tn(overdue.length, "1 overdue invoice", "{n} overdue invoices")} detail={overdue.length ? overdue.map(i => i.code).join(", ") : null} />}
          {order.notes && <CheckRow ok={true} ok_text={t("Customer note")} detail={order.notes} />}
        </div>
      </div>
    </div>
  );
}

function LinesTab({ order, products }) {
  return (
    <div className="tbl-scroll">
      <table className="od-table">
        <thead>
          <tr><th>{t("SKU")}</th><th>{t("Item")}</th><th style={{textAlign:"right"}}>{t("Qty")}</th><th style={{textAlign:"right"}}>{t("Unit price")}</th><th style={{textAlign:"right"}}>{t("Subtotal")}</th><th>{t("On hand")}</th></tr>
        </thead>
        <tbody>
          {order.lines.map(l => {
            const p = products.find(x => x.sku === l.sku);
            const low = p && (p.stock || 0) < l.qty;
            return (
              <tr key={l.sku}>
                <td className="mono">{l.sku}</td>
                <td>{l.name}</td>
                <td style={{textAlign:"right"}} className="mono">{l.qty}</td>
                <td style={{textAlign:"right"}} className="mono">{l.discountPct ? <><s style={{ color: "var(--ink-3)" }}>{eur(l.listPrice)}</s> {eur(l.price)}<div className="cart-save">−{l.discountPct}%</div></> : eur(l.price)}</td>
                <td style={{textAlign:"right"}} className="mono"><b>{eur(l.price * l.qty)}</b></td>
                <td>{!p ? "—" : low ? <Pill kind="warn" dot>{t("Low · {n} left", { n: p.stock })}</Pill> : <Pill kind="ok" dot>{p.stock}</Pill>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PickTab({ order, products }) {
  const { bySku } = warehouseLayout(products);
  const lines = walkOrder<PickLine>(order.lines, bySku);
  // Units picked per SKU: ticking a line takes all of it; each scan takes one.
  const [picked, setPicked] = React.useState<Map<string, number>>(() => new Map());
  const [scanOpen, setScanOpen] = React.useState(false);
  const [last, setLast] = React.useState<{ kind: "ok" | "warn"; text: string } | null>(null);
  const qtyOf = (sku) => order.lines.find(l => l.sku === sku)?.qty || 0;
  const toggle = (sku) => setPicked(prev => { const n = new Map(prev); if ((n.get(sku) || 0) >= qtyOf(sku)) n.delete(sku); else n.set(sku, qtyOf(sku)); return n; });
  const scan = (code) => {
    const p = findByCode<{ sku: string; name: string; barcode?: string }>(products, code);
    const line = p && order.lines.find(l => l.sku === p.sku);
    if (!line) { haptic("warn"); setLast({ kind: "warn", text: p ? t("{name} is not in this order", { name: p.name }) : t("Unknown code {code}", { code }) }); return; }
    const have = picked.get(line.sku) || 0;
    if (have >= line.qty) { haptic("warn"); setLast({ kind: "warn", text: t("{name}: all {n} already picked", { name: line.name, n: line.qty }) }); return; }
    haptic(have + 1 === line.qty ? "ok" : "tap");
    setPicked(prev => new Map(prev).set(line.sku, have + 1));
    setLast({ kind: "ok", text: t("{name}: {have} of {n}", { name: line.name, have: have + 1, n: line.qty }) });
  };
  useScannerWedge(scan, !scanOpen);
  const doneLines = order.lines.filter(l => (picked.get(l.sku) || 0) >= l.qty).length;
  return (
    <div className="pick-list">
      <div className="pick-hd">
        <span className="fmeta" style={{ margin: 0 }}>{t("{done} of {n} lines picked · {units} units · sorted in walking order", { done: doneLines, n: order.lines.length, units: order.items })}</span>
        <button type="button" className="btn btn-sm" onClick={() => setScanOpen(true)}><Icon name="scan" size={12} />{t("Scan to pick")}</button>
      </div>
      {last && <div className={`pick-last ${last.kind}`} role="status"><Icon name={last.kind === "ok" ? "check" : "alert"} size={12} />{last.text}</div>}
      {doneLines === order.lines.length && <div className="pick-last ok" role="status"><Icon name="check" size={12} />{t("Everything is picked — mark the order picked.")}</div>}
      {lines.map(l => {
        const p = products.find(x => x.sku === l.sku);
        const have = picked.get(l.sku) || 0;
        const full = have >= l.qty;
        return (
          <label key={l.sku} className="pick-row" data-done={full || undefined}>
            <input type="checkbox" checked={full} onChange={() => toggle(l.sku)} />
            <span className="pick-bay mono">{l.slot?.code || "—"}</span>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 500, fontSize: 13.5 }}>{l.name}</div>
              <div className="mono" style={{ fontSize: 11.5, color: "var(--ink-3)" }}>{l.sku}{p ? ` · ${t("{n} on hand", { n: p.stock })}` : ""}{p?.unitsPerCase > 1 ? ` · ${t("{n}/case", { n: p.unitsPerCase })}` : ""}</div>
            </div>
            <span className="mono" style={{ fontWeight: 650, fontSize: 15 }}>{have > 0 && !full ? `${have}/` : ""}×{l.qty}</span>
          </label>
        );
      })}
      {scanOpen && (
        <ScanDialog title={t("Scan to pick")} sub={order.id} onCode={scan} onClose={() => setScanOpen(false)}>
          {last && <div className={`pick-last ${last.kind}`} role="status"><Icon name={last.kind === "ok" ? "check" : "alert"} size={12} />{last.text}</div>}
          <div className="fmeta" style={{ margin: 0 }}>{t("{done} of {n} lines picked", { done: doneLines, n: order.lines.length })}</div>
        </ScanDialog>
      )}
    </div>
  );
}

type PickLine = { sku: string; name: string; qty: number };

// Warehouse floor plan: every aisle/bay, with this order's items pinned in pick order.
function LayoutTab({ order, products }) {
  const { aisles, bySku } = warehouseLayout(products);
  const walk = walkOrder<PickLine>(order.lines, bySku).filter(l => l.slot);
  const stopOf = new Map(walk.map((l, i) => [l.sku, i + 1]));
  const qtyOf = new Map<string, number>(order.lines.map(l => [l.sku, l.qty]));
  const usedAisles = new Set(walk.map(l => l.slot.aisle));
  const missing = order.lines.filter(l => !bySku.has(l.sku));
  return (
    <div className="wh-layout">
      <div className="wh-hd">
        <div><b>{t("Warehouse layout")}</b><div className="fmeta" style={{ margin: 0 }}>{t("{picks} picks across {aisles} aisles · numbers show the walking order", { picks: walk.length, aisles: usedAisles.size })}</div></div>
        <div className="wh-legend"><span><i className="wh-swatch hit" />{t("In this order")}</span><span><i className="wh-swatch" />{t("Other products")}</span></div>
      </div>
      <div className="wh-map">
        <div className="wh-dock"><span>{t("Packing & dispatch")}</span></div>
        {aisles.map((a, ai) => (
          <div key={a.letter} className="wh-row" data-used={usedAisles.has(a.letter) || undefined}>
            <span className="wh-row-l" title={a.name}>{a.letter}<small>{a.name}</small></span>
            <div className="wh-bays" data-dir={ai % 2 ? "rev" : undefined}>
              {a.slots.map(sl => {
                const n = stopOf.get(sl.sku);
                return (
                  <div key={sl.sku} className={`wh-bay ${n ? "hit" : ""}`} title={`${sl.code} · ${sl.name}${n ? ` · pick ×${qtyOf.get(sl.sku)}` : ""}`}>
                    {n ? <><b>{n}</b><small>×{qtyOf.get(sl.sku)}</small></> : sl.bay}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <ol className="wh-route">
        {walk.map((l, i) => (
          <li key={l.sku}><span className="wh-stop">{i + 1}</span><span className="mono wh-code">{l.slot.code}</span><span className="wh-name">{l.name}</span><b className="mono">×{l.qty}</b></li>
        ))}
      </ol>
      {missing.length > 0 && <div className="fmeta">{t("Not in the current catalog: {names}", { names: missing.map(l => l.name).join(", ") })}</div>}
    </div>
  );
}

/** `known`: the invoice list is at hand, so no `invoice` means the order has none yet. */
function InvoiceTab({ order, client, products, invoice, known }) {
  const totals = computeOrderTotals(order, products);
  const terms = client.terms || 30;
  const byRate: Record<string, number> = {};
  for (const l of order.lines) {
    const p = (products || []).find(p => p.sku === l.sku);
    const rate = p?.vat ?? standardVat();
    const lineTotal = l.price * l.qty;
    byRate[rate] = (byRate[rate] || 0) + (lineTotal - lineTotal / (1 + rate / 100));
  }
  const issued = invoice?.issue_date || order.invoicedAt;
  const due = invoice?.due_date || (issued ? new Date(new Date(issued).getTime() + terms * 86400000).toISOString() : null);
  return (
    <div className="inv-preview">
      <div className="inv-hd">
        <div>
          <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", letterSpacing: "0.06em", textTransform: "uppercase" }}>{issued ? t("Invoice") : t("Invoice preview")}</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>{invoice?.code || (known || !issued ? t("No invoice yet") : "…")}</div>
          <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 4 }}>{t("For {name}", { name: client.name })} · {t("pay within {n} days", { n: terms })}{invoice ? ` · ${t(STATUS_LABEL[invoice.status] || invoice.status)}` : ""}</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="mono" style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em" }}>{eur(order.total)}</div>
          <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{due ? t("due {date}", { date: fmtDate(due) }) : t("Due {n} days after invoicing", { n: terms })}</div>
        </div>
      </div>
      <div className="inv-lines">
        {order.lines.map(l => (
          <div key={l.sku} className="inv-line"><span>{l.name}</span><span className="mono">×{l.qty}</span><span className="mono">{eur(l.price * l.qty)}</span></div>
        ))}
        <div className="inv-totals">
          <div><span>{t("Subtotal")}</span><span className="mono">{eur(totals.subtotal)}</span></div>
          {Object.entries(byRate).sort((a, b) => +a[0] - +b[0]).map(([rate, val]) => (
            <div key={rate}><span>{t("VAT")} {rate}%</span><span className="mono">{eur(val)}</span></div>
          ))}
          <div className="inv-grand"><span>{t("Total")}</span><span className="mono">{eur(totals.total)}</span></div>
        </div>
      </div>
    </div>
  );
}

function CustomerTab({ client, invoices, overdue, seesMoney }) {
  const open = invoices ? invoices.filter(i => i.status !== "paid") : null;
  const sum = (list, k) => list.reduce((s, i) => s + (Number(i[k]) || 0), 0);
  return (
    <div className="od-grid-2">
      <div className="od-section">
        <h3>{t("Profile")}</h3>
        <div className="od-kv">
          <div><div className="lbl">{t("Business")}</div><div className="val">{client.name}</div></div>
          <div><div className="lbl">{t("Tier")}</div><div className="val">{client.tier ? t(client.tier) : "—"}</div></div>
          <div><div className="lbl">{t("City")}</div><div className="val">{client.city || "—"}</div></div>
          <div><div className="lbl">{t("Contact")}</div><div className="val">{client.contact || "—"}</div></div>
          <div><div className="lbl">{t("Email")}</div><div className="val">{client.email || "—"}</div></div>
          <div><div className="lbl">{t("Phone")}</div><div className="val">{client.phone || "—"}</div></div>
        </div>
      </div>
      {seesMoney && <div className="od-section">
        <h3>{t("Account")}</h3>
        <div className="od-kv">
          <div><div className="lbl">{t("Credit limit")}</div><div className="val mono">{client.limit ? eur(client.limit) : "—"}</div></div>
          <div><div className="lbl">{t("Balance")}</div><div className="val mono">{eur(client.balance || 0)}</div></div>
          <div><div className="lbl">{t("Payment terms")}</div><div className="val">{t("pay within {n} days", { n: client.terms || 30 })}</div></div>
          {open && <div><div className="lbl">{t("Open invoices")}</div><div className="val mono">{open.length} · {eur(sum(open, "balance"))}</div></div>}
          {overdue && <div><div className="lbl">{t("Overdue")}</div><div className="val mono" style={overdue.length ? { color: "var(--danger)" } : undefined}>{overdue.length ? eur(sum(overdue, "balance")) : t("None")}</div></div>}
        </div>
      </div>}
    </div>
  );
}

function RouteTab({ order, businesses }) {
  const depot = depotCity(businesses.map(b => b.city).concat([order.client.city]));
  const route = usePlannedRoute([orderStop(order, businesses)], depot);
  const stop = route?.stops[0];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <RouteMap route={route} height={260} />
      <div className="od-grid-2">
        <div className="od-section"><h3>{t("Stop")}</h3><div className="od-kv">
          <div><div className="lbl">{t("Customer")}</div><div className="val">{order.client.name}</div></div>
          <div><div className="lbl">{t("Address")}</div><div className="val">{[orderStop(order, businesses).address, order.client.city].filter(Boolean).join(", ")}</div></div>
          <div><div className="lbl">{t("Driver")}</div><div className="val">{order.driver || t("Not assigned")}</div></div>
          <div><div className="lbl">{t("Picked")}</div><div className="val">{order.pickedAt ? when(order.pickedAt) : "—"}</div></div>
        </div></div>
        <div className="od-section"><h3>{t("From warehouse")}</h3><div className="od-kv">
          <div><div className="lbl">{t("Depot")}</div><div className="val">{depot}</div></div>
          <div><div className="lbl">{t("Round trip")}</div><div className="val">{route ? km(route.km) : "…"}</div></div>
          <div><div className="lbl">{t("Drive + stop")}</div><div className="val">{route ? fmtDuration(route.minutes) : "…"}</div></div>
          <div><div className="lbl">{t("Directions")}</div><div className="val">{stop ? <a href={googleMapsStopUrl(stop)} target="_blank" rel="noreferrer">{t("Open in Google Maps")}</a> : "…"}</div></div>
        </div></div>
      </div>
    </div>
  );
}

/** Crates and kegs: what this delivery brings, what the shop already holds, and how many it gives back. */
function EmptiesReturned({ order, products, value, onChange }) {
  const [held, setHeld] = React.useState([]);
  React.useEffect(() => {
    if (!mzApp.current?.live || !order.clientId) return;
    let live = true;
    api.empties(order.clientId).then(r => { if (live) setHeld(r.balances); }).catch(() => { /* offline: the order's own lines still show */ });
    return () => { live = false; };
  }, [order.clientId]);
  const bySku = new Map<string, { id: string; name: string; returnable?: boolean }>((products || []).map(p => [p.sku, p]));
  const rows = new Map();
  for (const l of order.lines || []) {
    // The line says it is a crate or keg too: drivers don't get the catalog.
    const p = bySku.get(l.sku);
    const id = p?.id ?? l.productId;
    if (id && (p?.returnable || l.returnable)) rows.set(id, { id, name: p?.name ?? l.name, held: 0, now: (rows.get(id)?.now || 0) + l.qty });
  }
  for (const b of held) rows.set(b.product_id, { id: b.product_id, name: b.name, now: 0, ...rows.get(b.product_id), held: b.qty });
  if (!rows.size) return null;
  return (
    <div className="od-section">
      <h3>{t("Empties")}</h3>
      <div className="fmeta">{t("Count the empty crates and kegs the shop gives back.")}</div>
      {[...rows.values()].map(r => (
        <div key={r.id} className="od-grid-2" style={{ alignItems: "end" }}>
          <div>
            <div style={{ fontWeight: 600 }}>{r.name}</div>
            <div className="fmeta">{t("Shop holds {n}", { n: r.held })}{r.now ? ` · ${t("+{n} with this delivery", { n: r.now })}` : ""}</div>
          </div>
          <FormField label={t("Empties returned")}>
            <input type="number" inputMode="numeric" min="0" step="1" value={value?.[r.id] ?? ""} placeholder="0"
              onChange={e => onChange({ ...value, [r.id]: e.target.value })} aria-label={t("Empties returned: {name}", { name: r.name })} />
          </FormField>
        </div>
      ))}
    </div>
  );
}

/** Goods the shop gives back: a count and a reason per line. A credit note covers them when the delivery is confirmed. */
function ReturnsEntry({ order, value, onChange }) {
  const credit = returnsValue(order.lines, value);
  const over = new Set(overReturned(order.lines, value));
  const set = (sku, patch) => onChange({ ...value, [sku]: { qty: "", reason: "refused", ...value?.[sku], ...patch } });
  return (
    <div className="od-section">
      <h3>{t("Returns")}</h3>
      <div className="fmeta">{t("Anything the shop gives back. The invoice is credited for it; refused or wrong goods go back into stock once the warehouse checks them.")}</div>
      {order.lines.map(l => {
        const v = value?.[l.sku];
        return (
          <div key={l.sku} className="od-grid-2" style={{ alignItems: "end" }}>
            <div>
              <div style={{ fontWeight: 600 }}>{l.name}</div>
              <div className="fmeta">{t("Delivered {n}", { n: l.qty })} · {eur(l.price)}</div>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <FormField label={t("Returned")}>
                <input type="number" inputMode="numeric" min="0" max={l.qty} step="1" value={v?.qty ?? ""} placeholder="0" aria-invalid={over.has(l.sku) || undefined}
                  onChange={e => set(l.sku, { qty: e.target.value })} aria-label={t("Returned: {name}", { name: l.name })} />
              </FormField>
              <FormField label={t("Reason")}>
                <select value={v?.reason || "refused"} onChange={e => set(l.sku, { reason: e.target.value })} aria-label={t("Reason: {name}", { name: l.name })}>
                  {REASONS.map(r => <option key={r.id} value={r.id}>{t(r.label)}</option>)}
                </select>
              </FormField>
            </div>
          </div>
        );
      })}
      {over.size > 0 && <div className="fmeta" role="alert" style={{ color: "var(--danger)" }}>{t("More returned than delivered.")}</div>}
      {credit > 0 && (
        <div className="od-kv">
          <div><div className="lbl">{t("Invoice")}</div><div className="val tnum">{eur(order.total)}</div></div>
          {order.amountDue != null && order.amountDue < order.total - 0.004 && <div><div className="lbl">{t("Paid")}</div><div className="val tnum">−{eur(order.total - order.amountDue)}</div></div>}
          <div><div className="lbl">{t("Returns")}</div><div className="val tnum">−{eur(credit)}</div></div>
          <div><div className="lbl">{t("To pay")}</div><div className="val tnum"><b>{eur(Math.max(0, (order.amountDue ?? order.total) - credit))}</b></div></div>
        </div>
      )}
    </div>
  );
}

function ProofTab({ proof, setProof, order, products }) {
  // What is still due after the returns; cash typed above that goes to the shop's credit.
  const { due, extra } = cashAtDoor(order.lines, order.amountDue ?? order.total, proof.cash, proof.returns);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="fmeta">{t("Saved with the delivery when you press")} <b>{t("Confirm delivery")}</b>.</div>
      <div className="od-grid-2">
        <FormField label={t("Signed by")}><input placeholder={t("Recipient name")} value={proof.signedByName} onChange={e => setProof(p => ({ ...p, signedByName: e.target.value }))} /></FormField>
        <FormField label={t("Delivery notes")}><input placeholder={t("Optional — missing items, left at back door…")} value={proof.notes} onChange={e => setProof(p => ({ ...p, notes: e.target.value }))} /></FormField>
        <FormField label={t("Cash received (€)")}><DecimalInput value={proof.cash} onChange={v => setProof(p => ({ ...p, cash: v }))} placeholder={t("Only if paid in cash")} /></FormField>
      </div>
      <div className="fmeta">{order.amountDue != null && <>{t("To collect: {amount}", { amount: eur(due) })} · </>}{t("Cash is recorded as a payment on this order's invoice.")}</div>
      {extra > 0 && <div className="hint-box cash-extra" role="status"><Icon name="alert" size={14} /><div>{t("{amount} more than due — goes to the shop's credit", { amount: eur(extra) })}</div></div>}
      <ReturnsEntry order={order} value={proof.returns} onChange={v => setProof(p => ({ ...p, returns: v }))} />
      <EmptiesReturned order={order} products={products} value={proof.empties} onChange={v => setProof(p => ({ ...p, empties: v }))} />
    </div>
  );
}

function TimelineTab({ order }) {
  const steps = [
    { id: "pending", label: t("Placed"), at: order.placedAt },
    { id: "approved", label: t("Approved"), at: order.approvedAt },
    { id: "picking", label: t("Invoiced"), at: order.invoicedAt },
    { id: "delivery", label: t("Picked"), at: order.pickedAt },
    { id: "delivered", label: order.driver ? t("Delivered by {name}", { name: order.driver }) : t("Delivered"), at: order.deliveredAt },
  ];
  const cur = STAGES.findIndex(s => s.id === order.stage);
  return (
    <ol className="od-timeline">
      {steps.map((s, i) => {
        const reached = order.stage === "cancelled" ? !!s.at : i <= cur;
        return (
          <li key={s.id} data-on={reached || undefined}>
            <span className="od-tl-dot">{reached ? <Icon name="check" size={10} /> : null}</span>
            <div><b>{s.label}</b><div className="od-tl-when">{s.at ? when(s.at) : reached ? "—" : t("Not yet")}</div></div>
          </li>
        );
      })}
      {order.stage === "cancelled" && <li data-on><span className="od-tl-dot"><Icon name="x" size={10} /></span><div><b>{t("Cancelled")}</b></div></li>}
    </ol>
  );
}

function CheckRow({ ok, ok_text, warn_text, detail }: { ok: boolean; ok_text: React.ReactNode; warn_text?: React.ReactNode; detail?: React.ReactNode }) {
  return (
    <div className={`od-check ${ok ? "ok" : "warn"}`}>
      <div className="od-check-dot"><Icon name={ok ? "check" : "alert"} size={12} /></div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 500, fontSize: 13.5 }}>{ok ? ok_text : (warn_text || ok_text)}</div>
        {detail && <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 3 }}>{detail}</div>}
      </div>
    </div>
  );
}

export { OrderDetail };

/** Fiscal receipts of a delivery to a final consumer (backend/src/fiscal-receipts.ts). */
function OrderReceipts({ order, canCancel }) {
  const [list, setList] = React.useState<FiscalReceipt[]>([]);
  const load = React.useCallback(() => api.fiscalReceipts(order.apiId).then(setList).catch(() => {}), [order.apiId]);
  React.useEffect(() => { if (mzApp.current?.live) load(); }, [load]);
  if (!list.length) return null;
  const cancel = async (r: FiscalReceipt) => {
    const reason = window.prompt(t("Why is receipt {code} being cancelled?", { code: r.code }));
    if (!reason || reason.trim().length < 3) return;
    try { await api.cancelReceipt(r.id, reason.trim()); await load(); toast(t("Receipt {code} cancelled", { code: r.code }), { kind: "warn" }); }
    catch (ex) { toast(t(ex?.message || "Could not cancel the receipt"), { kind: "danger" }); }
  };
  return (
    <div className="od-receipts">
      {list.map(r => (
        <div key={r.id} className="od-receipt">
          <Icon name="invoice" size={14} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <b>{r.kind === "cancellation" ? t("Cancellation receipt") : t("Fiscal receipt")} {r.code}</b>
            <small>{t("No. {n} of the day", { n: r.daily_no })} · {eur(r.total)}{r.nuikf ? ` · NUIKF ${r.nuikf}` : ""}</small>
          </div>
          {r.mode === "test" && <Pill kind="warn">TEST</Pill>}
          {r.status !== "fiscalized" && <Pill kind="danger">OFFLINE</Pill>}
          {r.cancelled_by && <Pill>{t("Cancelled")}</Pill>}
          <button type="button" className="btn btn-sm" onClick={() => printReceipt(r).catch(ex => toast(t(ex?.message || "Could not print"), { kind: "danger" }))}><Icon name="download" size={11} />{t("Print")}</button>
          {canCancel && r.kind === "regular" && !r.cancelled_by && <button type="button" className="btn btn-sm" onClick={() => cancel(r)}><Icon name="x" size={11} />{t("Cancel")}</button>}
        </div>
      ))}
    </div>
  );
}

