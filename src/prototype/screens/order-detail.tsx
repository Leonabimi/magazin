// screens/order-detail.jsx — shared order drawer, used by every role

import * as React from 'react'
import { STAGES, computeOrderTotals } from '../data.tsx'
import { FormField } from './shared.tsx'
import { Avatar, Icon, Pill, Pipeline } from '../ui.tsx'
import type { UIOrder, UIOrderLine, UIProduct } from '../types.ts'

interface OrderDetailProps {
  order: UIOrder | null
  role?: string
  products?: UIProduct[]
  onClose: () => void
  onAdvance?: (id: string) => void
  onAction?: (id: string) => void
  onCancel?: ((id: string) => void) | null
}

function OrderDetail(props: OrderDetailProps) {
  return props.order ? <OrderDrawer {...props} order={props.order} /> : null;
}

// Split from OrderDetail so the hooks below always run in the same order.
function OrderDrawer({ order, role = "manager", onClose, onAdvance, onAction, onCancel, products = [] }: OrderDetailProps & { order: UIOrder }) {
  const stageIdx = STAGES.findIndex(s => s.id === order.stage);
  const slaMinutes = 45;
  const placedHM = order.placed || "—";
  const stockOk = order.lines.every(l => {
    const p = products.find(x => x.sku === l.sku);
    return !p || (p.stock || 0) >= l.qty;
  });
  const creditUsed = (order.client.usedCredit || 0) + order.total;
  const overCredit = creditUsed > (order.client.limit || Infinity);

  const RoleTabs = {
    manager:   ["Overview", "Lines", "Checks", "Notes"],
    finance:   ["Overview", "Lines", "Invoice", "Customer"],
    warehouse: ["Pick list", "Lines", "Layout", "Notes"],
    driver:    ["Route", "Lines", "Customer", "Proof"],
  }[role] || ["Overview", "Lines"];

  const [tab, setTab] = React.useState(RoleTabs[0]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="od-drawer" onClick={e => e.stopPropagation()}>
        <header className="od-hd">
          <div className="od-hd-l">
            <button className="iconbtn" onClick={onClose}><Icon name="return" size={13} /></button>
            <div className="od-id">
              <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", letterSpacing: "0.06em" }}>ORDER</div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em" }}>{order.id}</h2>
                <Pill kind="accent">{order.channel}</Pill>
                {order.priority === "High" && <Pill kind="warn">High priority</Pill>}
                <span className={`od-sla ${stageIdx >= 2 ? "ok" : "warn"}`}><Icon name="clock" size={11} />SLA · {slaMinutes}m</span>
              </div>
            </div>
          </div>
          <div className="od-hd-r">
            <div className="od-total">
              <div className="lbl">Order total</div>
              <div className="val">€{order.total.toFixed(2)}</div>
            </div>
            {onCancel && order.stage !== "delivered" && order.stage !== "cancelled" && (
              <button className="btn" onClick={() => { if (window.confirm(`Cancel order ${order.id}? Reserved stock is released.`)) onCancel(order.id); }}>
                <Icon name="x" size={13} />Cancel order
              </button>
            )}
            {onAdvance && order.stage !== "delivered" && order.stage !== "cancelled" && (
              <button className="btn-accent btn" onClick={() => onAdvance(order.id)}>
                <Icon name="check" size={13} />{actionLabel(role, order.stage)}
              </button>
            )}
          </div>
        </header>

        <div className="od-pipe-wrap">
          <Pipeline stage={order.stage} />
          <div className="od-meta">
            <span><Icon name="clock" size={11} />Placed {placedHM}</span>
            <span><Icon name="user" size={11} />{order.client.contact || order.client.name}</span>
            <span><Icon name="pin" size={11} />{order.client.city}</span>
            {order.driver && <span><Icon name="truck" size={11} />{order.driver}</span>}
          </div>
        </div>

        <nav className="od-tabs">
          {RoleTabs.map(t => <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>{t}</button>)}
        </nav>

        <div className="od-body">
          {tab === "Overview" && <OverviewTab order={order} products={products} stockOk={stockOk} overCredit={overCredit} creditUsed={creditUsed} />}
          {tab === "Lines"    && <LinesTab    order={order} products={products} />}
          {tab === "Checks"   && <ChecksTab   order={order} stockOk={stockOk} overCredit={overCredit} />}
          {tab === "Notes"    && <NotesTab    order={order} />}
          {tab === "Invoice"  && <InvoiceTab  order={order} products={products} />}
          {tab === "Customer" && <CustomerTab order={order} />}
          {tab === "Pick list"&& <PickTab     order={order} />}
          {tab === "Layout"   && <LayoutTab   order={order} />}
          {tab === "Route"    && <RouteTab    order={order} />}
          {tab === "Proof"    && <ProofTab    order={order} />}
        </div>
      </div>
    </div>
  );
}

interface TabProps { order: UIOrder; products: UIProduct[] }

function actionLabel(role: string, stage: string) {
  if (role === "manager" && stage === "pending") return "Approve order";
  if (role === "finance" && stage === "approved") return "Generate invoice";
  if (role === "warehouse" && stage === "picking") return "Mark picked";
  if (role === "driver" && stage === "delivery") return "Confirm delivery";
  return "Advance →";
}

function OverviewTab({ order, products, stockOk, overCredit, creditUsed }: TabProps & { stockOk: boolean; overCredit: boolean; creditUsed: number }) {
  const totals = computeOrderTotals(order, products);
  return (
    <div className="od-grid-2">
      <div className="od-section">
        <h3>Customer</h3>
        <div className="od-kv">
          <div><div className="lbl">Business</div><div className="val">{order.client.name}</div></div>
          <div><div className="lbl">Tier</div><div className="val">{order.client.tier}</div></div>
          <div><div className="lbl">City</div><div className="val">{order.client.city}</div></div>
          <div><div className="lbl">Credit limit</div><div className="val mono">€{(order.client.limit||0).toLocaleString()}</div></div>
        </div>
      </div>
      <div className="od-section">
        <h3>Order</h3>
        <div className="od-kv">
          <div><div className="lbl">Items</div><div className="val">{order.items}</div></div>
          <div><div className="lbl">Subtotal</div><div className="val mono">€{totals.subtotal.toFixed(2)}</div></div>
          <div><div className="lbl">VAT</div><div className="val mono">€{totals.vatTotal.toFixed(2)}</div></div>
          <div><div className="lbl">Total</div><div className="val mono" style={{ fontSize: 18, fontWeight: 700 }}>€{totals.total.toFixed(2)}</div></div>
        </div>
      </div>
      <div className="od-section" style={{ gridColumn: "1 / -1" }}>
        <h3>Pre-flight</h3>
        <div className="od-checks">
          <CheckRow ok={stockOk} ok_text="All items in stock" warn_text="One or more items below requested quantity" />
          <CheckRow ok={!overCredit} ok_text={`Credit OK · €${creditUsed.toFixed(0)} of €${(order.client.limit||0).toLocaleString()}`} warn_text="Order would exceed credit limit" />
          <CheckRow ok={true} ok_text="No outstanding invoices > 30 days" />
          <CheckRow ok={true} ok_text="Delivery zone covered" />
        </div>
      </div>
    </div>
  );
}

function LinesTab({ order, products }: TabProps) {
  return (
    <table className="od-table">
      <thead>
        <tr><th>SKU</th><th>Item</th><th style={{textAlign:"right"}}>Qty</th><th style={{textAlign:"right"}}>Unit</th><th style={{textAlign:"right"}}>Subtotal</th><th>Stock</th></tr>
      </thead>
      <tbody>
        {order.lines.map(l => {
          const p = products.find(x => x.sku === l.sku);
          const stock = p?.stock ?? 999;
          const lowStock = stock < l.qty;
          return (
            <tr key={l.sku}>
              <td className="mono">{l.sku}</td>
              <td>{l.name}</td>
              <td style={{textAlign:"right"}} className="mono">{l.qty}</td>
              <td style={{textAlign:"right"}} className="mono">€{l.price.toFixed(2)}</td>
              <td style={{textAlign:"right"}} className="mono"><b>€{(l.price * l.qty).toFixed(2)}</b></td>
              <td>{lowStock ? <Pill kind="warn" dot>Low · {stock}</Pill> : <Pill kind="ok" dot>{stock}</Pill>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ChecksTab({ order, stockOk, overCredit }: { order: UIOrder; stockOk: boolean; overCredit: boolean }) {
  return (
    <div className="od-checks">
      <CheckRow ok={stockOk}     ok_text="Inventory verified — FEFO lots assigned" warn_text="Some lines under requested qty" detail="Reorder triggered automatically for any SKU < par level." />
      <CheckRow ok={!overCredit} ok_text="Credit & receivables within terms"      warn_text="Credit limit would be exceeded" detail={`Outstanding: €0 · NET 30 terms · Last payment 8 days ago.`} />
      <CheckRow ok={true}        ok_text="Delivery slot available"                detail={`${order.client.city} · next-day standard route 09:00 – 14:00.`} />
      <CheckRow ok={true}        ok_text="Customer status: active"                detail="No active disputes. Account opened 14 months ago." />
      <CheckRow ok={true}        ok_text="Pricing matches contract tier"          detail={`Tier ${order.client.tier} — auto-discount of 6% applied across catalog.`} />
    </div>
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

function NotesTab({ order }: { order: UIOrder }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="od-note">
        <Avatar name="System" color="#3F5A8C" size={26} />
        <div><b>System</b> · placed via Client Portal at {order.placed}<div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 4 }}>Order auto-routed to manager queue. Stock check passed.</div></div>
      </div>
      <textarea className="od-textarea" placeholder="Add an internal note for your team…" rows={4}></textarea>
      <button className="btn btn-sm" style={{ width: "fit-content" }}><Icon name="plus" size={11} />Post note</button>
    </div>
  );
}

function InvoiceTab({ order, products }: TabProps) {
  const [now] = React.useState(() => Date.now());
  const totals = computeOrderTotals(order, products);
  // Group VAT by rate so a multi-rate order shows the breakdown correctly.
  const byRate: Record<string, number> = {};
  for (const l of order.lines) {
    const p = (products || []).find(p => p.sku === l.sku);
    const rate = p?.vat ?? 21;
    const lineTotal = l.price * l.qty;
    const sub = lineTotal / (1 + rate / 100);
    byRate[rate] = (byRate[rate] || 0) + (lineTotal - sub);
  }
  return (
    <div className="inv-preview">
      <div className="inv-hd">
        <div>
          <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", letterSpacing: "0.06em", textTransform: "uppercase" }}>Invoice draft</div>
          <div style={{ fontSize: 22, fontWeight: 700 }}>INV-{order.id.replace("ORD-","")}</div>
          <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 4 }}>For {order.client.name} · NET 30 · per-line VAT</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div className="mono" style={{ fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em" }}>€{totals.total.toFixed(2)}</div>
          <div style={{ fontSize: 12, color: "var(--ink-3)" }}>Due {new Date(now + 30 * 86400000).toLocaleDateString()}</div>
        </div>
      </div>
      <div className="inv-lines">
        {order.lines.map(l => (
          <div key={l.sku} className="inv-line"><span>{l.name}</span><span className="mono">×{l.qty}</span><span className="mono">€{(l.price * l.qty).toFixed(2)}</span></div>
        ))}
        <div className="inv-totals">
          <div><span>Subtotal</span><span className="mono">€{totals.subtotal.toFixed(2)}</span></div>
          {Object.entries(byRate).sort((a,b) => +a[0] - +b[0]).map(([rate, val]) => (
            <div key={rate}><span>VAT {rate}%</span><span className="mono">€{val.toFixed(2)}</span></div>
          ))}
          <div className="inv-grand"><span>Total</span><span className="mono">€{totals.total.toFixed(2)}</span></div>
        </div>
      </div>
    </div>
  );
}

function CustomerTab({ order }: { order: UIOrder }) {
  return (
    <div className="od-grid-2">
      <div className="od-section">
        <h3>Profile</h3>
        <div className="od-kv">
          <div><div className="lbl">Business</div><div className="val">{order.client.name}</div></div>
          <div><div className="lbl">Tier</div><div className="val">{order.client.tier}</div></div>
          <div><div className="lbl">City</div><div className="val">{order.client.city}</div></div>
          <div><div className="lbl">Contact</div><div className="val">{order.client.contact || "—"}</div></div>
          <div><div className="lbl">Email</div><div className="val">{order.client.email || "—"}</div></div>
          <div><div className="lbl">Credit limit</div><div className="val mono">€{(order.client.limit||0).toLocaleString()}</div></div>
        </div>
      </div>
      <div className="od-section">
        <h3>Receivables</h3>
        <div className="od-kv">
          <div><div className="lbl">Outstanding</div><div className="val mono">€0.00</div></div>
          <div><div className="lbl">Overdue</div><div className="val mono">€0.00</div></div>
          <div><div className="lbl">YTD sales</div><div className="val mono">€{(order.total * 12).toFixed(0)}</div></div>
          <div><div className="lbl">Avg payment</div><div className="val">22 days</div></div>
        </div>
      </div>
    </div>
  );
}

function PickTab({ order }: { order: UIOrder }) {
  return (
    <div className="pick-list">
      <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", marginBottom: 8 }}>PICK LIST · FEFO order · {order.lines.length} stops</div>
      {order.lines.map((l, i) => (
        <label key={l.sku} className="pick-row">
          <input type="checkbox" defaultChecked={false} />
          <div className="pick-bay mono">A-{(i % 8) + 1}</div>
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 500, fontSize: 13 }}>{l.name}</div>
            <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{l.sku} · Lot L{2400 + i}</div>
          </div>
          <span className="mono" style={{ fontWeight: 600 }}>×{l.qty}</span>
        </label>
      ))}
    </div>
  );
}
function LayoutTab({ order }: { order: UIOrder }) {
  return (
    <div className="wh-layout">
      <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", marginBottom: 8 }}>WAREHOUSE LAYOUT · optimized walk path</div>
      <div className="wh-map">
        {[..."ABCD"].map(row => (
          <div key={row} className="wh-row"><span className="wh-row-l">{row}</span>
            {[1,2,3,4,5,6,7,8].map(col => {
              const hit = order.lines.some((_: UIOrderLine, i: number) => (`${["A","B","C","D"][i%4]}-${(i%8)+1}` === `${row}-${col}`));
              return <div key={col} className={`wh-bay ${hit ? "hit" : ""}`}>{hit ? <Icon name="pin" size={10} /> : col}</div>;
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function RouteTab({ order }: { order: UIOrder }) {
  return (
    <div className="pod">
      <div className="pod-map pod-map-x">
        <div className="pod-pin" />
        <div className="pod-route" />
        <div className="pod-eta"><Icon name="clock" size={11} />ETA 23 min</div>
      </div>
      <div className="od-grid-2">
        <div className="od-section"><h3>Stops on this route</h3><div className="od-kv"><div><div className="lbl">This stop</div><div className="val">{order.client.name}</div></div><div><div className="lbl">Position</div><div className="val">3 of 7</div></div><div><div className="lbl">Distance left</div><div className="val">14.2 km</div></div><div><div className="lbl">Window</div><div className="val">10:30–11:30</div></div></div></div>
        <div className="od-section"><h3>Vehicle</h3><div className="od-kv"><div><div className="lbl">Plate</div><div className="val mono">7842-MGZ</div></div><div><div className="lbl">Temp</div><div className="val">4.2°C</div></div><div><div className="lbl">Load</div><div className="val">68%</div></div><div><div className="lbl">Cooler</div><div className="val">ON</div></div></div></div>
      </div>
    </div>
  );
}
function ProofTab({ order }: { order: UIOrder }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="pod-photo"><Icon name="scan" size={28} /><span>Tap to capture delivery photo</span></div>
      <div className="od-grid-2">
        <FormField label="Signed by"><input placeholder="Recipient name" defaultValue={order.client.contact || order.client.name.split(" ")[0]} /></FormField>
        <FormField label="Notes"><input placeholder="Optional — temperature, missing items, etc." /></FormField>
      </div>
    </div>
  );
}

export { OrderDetail };
