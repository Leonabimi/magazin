// screens/client-portal.jsx — sidebar layout with Products / Orders / Invoices / Tracking

import * as React from 'react'
import api, { ApiError } from '../../api.ts'
import { STAGES } from '../data.tsx'
import { ClientCatalog, ProductDrawer } from './client-catalog.tsx'
import { ClientDashboard } from './client-dashboard.tsx'
import { OrderDetail } from './order-detail.tsx'
import { Avatar, Icon, Pill, Pipeline } from '../ui.tsx'
import { mzApp } from '../runtime.ts'
import { BrandMark, MobileBar, NavScrim } from './shared.tsx'
import type { CartLine, SessionUser, Setter, UIBusiness, UIOrder, UIProduct } from '../types.ts'
import { errorMessage } from '../types.ts'

type ClientBiz = NonNullable<SessionUser['biz']>

interface ClientPortalProps {
  user: SessionUser
  businesses: UIBusiness[]
  setBusinesses: Setter<UIBusiness[]>
  products: UIProduct[]
  setProducts: Setter<UIProduct[]>
  orders: UIOrder[]
  setOrders: Setter<UIOrder[]>
  onSignOut: () => void
}

function ClientPortal({ user, businesses, setBusinesses, products, setProducts, orders, setOrders, onSignOut }: ClientPortalProps) {
  // A client session always carries its business (see login); the seed list is the offline fallback.
  const biz = (user.biz ?? businesses[0])!;
  const [navOpen, setNavOpen] = React.useState(false);
  const [route, setRoute] = React.useState("dashboard");
  const [cart, setCart] = React.useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = React.useState(false);
  const [toast, setToast] = React.useState<string | null>(null);
  const [openOrder, setOpenOrder] = React.useState<UIOrder | null>(null);
  const [openProduct, setOpenProduct] = React.useState<UIProduct | null>(null);
  const [placing, setPlacing] = React.useState(false);
  const placingRef = React.useRef(false);   // synchronous double-submit guard
  const idemKeyRef = React.useRef<string | null>(null);     // stable across retries of one checkout
  const myOrders = orders.filter(o => o.clientId === biz.id);
  const active = myOrders.filter(o => o.stage !== "delivered");
  const delivered = myOrders.filter(o => o.stage === "delivered");

  // Available = stock - reserved. Block cart additions past available.
  const availableOf = (sku: string) => {
    const p = products.find(p => p.sku === sku);
    if (!p) return 0;
    const inCart = cart.find(l => l.sku === sku)?.qty || 0;
    return Math.max(0, (p.stock || 0) - (p.reserved || 0) - inCart);
  };

  const addToCart = (sku: string, qty = 1) => {
    if (qty > 0) {
      const avail = availableOf(sku);
      if (avail <= 0) {
        const p = products.find(p => p.sku === sku);
        setToast(`${p?.name || "Item"} out of stock`); setTimeout(() => setToast(null), 1800);
        return;
      }
      qty = Math.min(qty, avail);
    }
    setCart(c => {
      const i = c.findIndex(x => x.sku === sku);
      if (i >= 0) {
        const n = [...c];
        const nextQty = Math.max(0, n[i].qty + qty);
        if (nextQty === 0) return n.filter(x => x.sku !== sku);
        n[i] = { ...n[i], qty: nextQty };
        return n;
      }
      if (qty <= 0) return c;
      return [...c, { sku, qty }];
    });
    if (qty > 0) { setToast("Added to cart"); setTimeout(() => setToast(null), 1400); }
  };

  const updateQty = (sku: string, qty: number) => setCart(c => qty <= 0 ? c.filter(x => x.sku !== sku) : c.map(x => x.sku === sku ? { ...x, qty } : x));
  const cartTotal = cart.reduce((s, l) => { const p = products.find(p => p.sku === l.sku); return s + (p ? p.price * l.qty : 0); }, 0);
  const cartCount = cart.reduce((s, l) => s + l.qty, 0);

  const placeOrder = async () => {
    if (placingRef.current) return;            // synchronous guard vs. double-tap
    // Final stock check
    const shortage = cart.find(l => l.qty > availableOf(l.sku));
    if (shortage) {
      const p = products.find(p => p.sku === shortage.sku);
      setToast(`Only ${availableOf(shortage.sku)} left of ${p?.name}`);
      setTimeout(() => setToast(null), 2600);
      return;
    }
    if (mzApp.current?.live) {
      placingRef.current = true;
      setPlacing(true);
      try {
        const apiLines = cart.map(l => ({ productId: products.find(p => p.sku === l.sku)?.id, qty: l.qty }))
          .filter((l): l is { productId: string; qty: number } => !!l.productId);
        if (apiLines.length === 0) {
          setToast("These items aren't available to order right now.");
          setTimeout(() => setToast(null), 2600);
          return;
        }
        // Stable idempotency key for this checkout — a retry of the same cart
        // replays the original response instead of creating a duplicate order.
        if (!idemKeyRef.current) {
          idemKeyRef.current = window.crypto?.randomUUID?.() || `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        }
        const r = await api.placeOrder(biz.id, apiLines, idemKeyRef.current);
        idemKeyRef.current = null;
        await mzApp.current.reload();
        setCart([]); setCartOpen(false); setRoute("orders");
        setToast(`Order ${r.order?.code || ""} placed — stock reserved`); setTimeout(() => setToast(null), 2600);
      } catch (ex) {
        if (ex instanceof ApiError && ex.code === "STOCK_SHORTAGE") { setToast("Some items are out of stock — adjust your cart."); idemKeyRef.current = null; }
        else setToast(errorMessage(ex, "Could not place order"));
        setTimeout(() => setToast(null), 2800);
      } finally {
        placingRef.current = false;
        setPlacing(false);
      }
      return;
    }
    const id = `ORD-${30200 + orders.length + 1}`;
    const lines = cart.map(l => ({ ...l, name: products.find(p => p.sku === l.sku)?.name, price: products.find(p => p.sku === l.sku)?.price ?? 0 }));
    const total = lines.reduce((s,l)=>s+l.price*l.qty,0);
    setOrders(prev => [...prev, {
      id, clientId: biz.id, client: biz, total: Math.round(total*100)/100, items: lines.reduce((s,l)=>s+l.qty,0),
      placed: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      channel: "Portal", priority: "Normal", stage: "pending", driver: null, lines,
    }]);
    // Reserve stock immediately (decrements available, leaves on-hand until pick)
    setProducts(prev => prev.map(p => {
      const line = cart.find(l => l.sku === p.sku);
      if (!line) return p;
      return { ...p, reserved: (p.reserved || 0) + line.qty };
    }));
    setCart([]); setCartOpen(false); setRoute("orders");
    setToast(`Order ${id} placed — stock reserved`); setTimeout(() => setToast(null), 2600);
  };

  const NAV = [
    { id: "dashboard",label: "Dashboard",    icon: "chart" },
    { id: "catalog",  label: "Catalog",      icon: "boxes",   badge: products.length },
    { id: "orders",   label: "My orders",    icon: "cart",    badge: myOrders.length || null },
    { id: "tracking", label: "Live tracking",icon: "truck",   badge: active.length || null },
    { id: "invoices", label: "Invoices",     icon: "invoice", badge: delivered.length || null },
    { id: "account",  label: "Account",      icon: "user" },
  ];

  return (
    <div className="port-shell" data-nav={navOpen ? "open" : undefined}>
      <aside className="port-side">
        <div className="port-brand">
          <BrandMark size={34} />
          <div style={{ minWidth: 0 }}><div style={{ fontWeight: 650, fontSize: 15 }}>Magazin</div><div style={{ fontSize: 12, color: "var(--ink-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{user.company ? `Ordering from ${user.company}` : "Client portal"}</div></div>
        </div>

        <div className="port-biz">
          <Avatar name={biz.name} color={biz.color} size={34} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{biz.name}</div>
            <div style={{ fontSize: 11, color: "var(--ink-3)" }}>{biz.city} · {biz.tier}</div>
          </div>
        </div>

        <nav className="port-nav">
          {NAV.map(n => (
            <button key={n.id} className="port-nav-item" aria-current={route === n.id ? "page" : undefined} onClick={() => { setRoute(n.id); setNavOpen(false); }}>
              <Icon name={n.icon} size={15} />
              <span>{n.label}</span>
              {n.badge ? <span className="port-badge">{n.badge}</span> : null}
            </button>
          ))}
        </nav>

        <div className="port-cart-mini" onClick={() => setCartOpen(true)}>
          <div className="port-cart-ic"><Icon name="cart" size={16} /></div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 12.5 }}>Cart</div>
            <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{cartCount} item{cartCount === 1 ? "" : "s"} · €{cartTotal.toFixed(2)}</div>
          </div>
          <Icon name="chevron" size={12} />
        </div>

        <div className="port-side-foot">
          <button className="port-foot-btn" onClick={onSignOut}><Icon name="return" size={13} />Sign out</button>
        </div>
      </aside>

      <NavScrim open={navOpen} onClose={() => setNavOpen(false)} />
      <main className="port-main port-main-hubfit">
        <MobileBar title={NAV.find(n => n.id === route)?.label} onMenu={() => setNavOpen(true)} right={<button type="button" className="iconbtn mbar-cart" onClick={() => setCartOpen(true)} aria-label={`Cart, ${cartCount} items`}><Icon name="cart" size={16} />{cartCount > 0 && <span className="port-badge">{cartCount}</span>}</button>} />
        {route === "dashboard" && <ClientDashboard biz={biz} products={products} orders={orders} addToCart={addToCart} cart={cart} onNavigate={setRoute} onOpenProduct={setOpenProduct} />}
        {route === "catalog" && <ClientCatalog products={products} addToCart={addToCart} cart={cart} biz={biz} onOpenProduct={setOpenProduct} />}
        {route === "orders" && <MyOrdersView orders={myOrders} onOpen={setOpenOrder} />}
        {route === "tracking" && <TrackingView orders={active} onOpen={setOpenOrder} />}
        {route === "invoices" && <ClientInvoicesView orders={delivered} biz={biz} />}
        {route === "account" && <ClientAccountView biz={biz} orders={myOrders} />}
      </main>

      {cartOpen && (
        <div className="modal-bg" onClick={() => setCartOpen(false)}>
          <div className="cp-cart-pnl" onClick={e => e.stopPropagation()}>
            <div className="modal-hd"><div><h2>Your cart</h2><div className="sub">{cart.length === 0 ? "Empty — add products from the catalog." : `${cart.length} line${cart.length === 1 ? "" : "s"}`}</div></div><button className="iconbtn" onClick={() => setCartOpen(false)}><Icon name="x" size={13} /></button></div>
            <div className="cp-cart-body">
              {cart.length === 0 ? (
                <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--ink-3)" }}><Icon name="cart" size={28} /><div style={{ marginTop: 8, fontSize: 13 }}>Your cart is empty.</div></div>
              ) : cart.map(l => {
                const p = products.find(x => x.sku === l.sku);
                return (
                  <div key={l.sku} className="cp-cart-row">
                    <div className="cp-cart-sw" style={{ background: `linear-gradient(135deg, ${biz.color}, color-mix(in srgb, ${biz.color} 40%, #000))` }}>{p?.cat?.[0] || "·"}</div>
                    <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontWeight: 500, fontSize: 13 }}>{p?.name}</div><div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{l.sku} · €{p?.price?.toFixed(2)}/u</div></div>
                    <div className="qty"><button onClick={() => updateQty(l.sku, l.qty - 1)}>−</button><span>{l.qty}</span><button onClick={() => updateQty(l.sku, l.qty + 1)}>+</button></div>
                    <div className="mono" style={{ width: 70, textAlign: "right", fontWeight: 600 }}>€{((p?.price ?? 0) * l.qty).toFixed(2)}</div>
                  </div>
                );
              })}
            </div>
            <div className="cp-cart-foot">
              <div><div className="lbl">Credit limit</div><div className="val mono">€{(biz.limit||0).toLocaleString()}</div></div>
              <div><div className="lbl">Order total</div><div className="val mono">€{cartTotal.toFixed(2)}</div></div>
              <button className="btn-accent btn btn-lg" disabled={cart.length === 0 || placing} onClick={placeOrder}><Icon name="check" size={13} />{placing ? "Placing…" : "Place order"}</button>
            </div>
          </div>
        </div>
      )}

      {openOrder && <OrderDetail order={openOrder} role="client" products={products} onClose={() => setOpenOrder(null)} />}
      {openProduct && <ProductDrawer product={openProduct} onClose={() => setOpenProduct(null)} addToCart={addToCart} cart={cart} products={products} orders={orders} biz={biz} onOpenProduct={setOpenProduct} />}
      {toast && <div className="cp-toast"><Icon name="check" size={13} />{toast}</div>}
    </div>
  );
}

function MyOrdersView({ orders, onOpen }: { orders: UIOrder[]; onOpen: (o: UIOrder) => void }) {
  if (orders.length === 0) return <PortEmpty icon="cart" title="No orders yet" body="Your orders will appear here. Add products from the catalog and place your first order." />;
  return (
    <>
      <PortHeader title="My orders" sub={`${orders.length} order${orders.length === 1 ? "" : "s"} · ${orders.filter(o=>o.stage!=='delivered').length} active`} />
      <div className="tbl-scroll"><table className="port-table">
        <thead><tr><th>Order</th><th>Placed</th><th>Items</th><th>Total</th><th>Stage</th><th></th></tr></thead>
        <tbody>
          {orders.slice().reverse().map(o => (
            <tr key={o.id} className="emp-row" onClick={() => onOpen(o)}>
              <td className="mono"><b>{o.id}</b></td>
              <td>{o.placed}</td>
              <td>{o.items}</td>
              <td className="mono"><b>€{o.total.toFixed(2)}</b></td>
              <td><Pill kind={o.stage === "delivered" ? "ok" : o.stage === "pending" ? "warn" : "accent"} dot>{STAGES.find(s => s.id === o.stage)?.label}</Pill></td>
              <td style={{ textAlign: "right" }}><button className="btn btn-sm" onClick={e => { e.stopPropagation(); onOpen(o); }}><Icon name="eye" size={11} />Details</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}

function TrackingView({ orders, onOpen }: { orders: UIOrder[]; onOpen: (o: UIOrder) => void }) {
  if (orders.length === 0) return <PortEmpty icon="truck" title="Nothing in transit" body="When orders are out for delivery you'll see live progress here." />;
  return (
    <>
      <PortHeader title="Live tracking" sub={`${orders.length} order${orders.length === 1 ? "" : "s"} in progress`} />
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {orders.map(o => (
          <div key={o.id} className="port-track" onClick={() => onOpen(o)}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="mono" style={{ fontWeight: 700, fontSize: 14 }}>{o.id}</span>
                  <Pill kind="accent">{o.channel}</Pill>
                  {o.priority === "High" && <Pill kind="warn">High</Pill>}
                </div>
                <div style={{ fontSize: 12.5, color: "var(--ink-3)", marginTop: 4 }}>Placed {o.placed} · {o.items} items{o.driver ? ` · driver ${o.driver}` : ""}</div>
              </div>
              <div className="mono" style={{ fontSize: 20, fontWeight: 700 }}>€{o.total.toFixed(2)}</div>
            </div>
            <Pipeline stage={o.stage} />
            <div className="port-track-foot">
              <span><Icon name="clock" size={11} />{o.stage === "delivery" ? "ETA 23 min" : o.stage === "picking" ? "Picking now" : o.stage === "approved" ? "Approved · dispatch shortly" : "Waiting for approval"}</span>
              <span>View details<Icon name="chevron" size={11} /></span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function ClientInvoicesView({ orders, biz }: { orders: UIOrder[]; biz: ClientBiz }) {
  if (orders.length === 0) return <PortEmpty icon="invoice" title="No invoices yet" body="Invoices appear after delivery is confirmed." />;
  return (
    <>
      <PortHeader title="Invoices" sub={`${orders.length} invoice${orders.length === 1 ? "" : "s"} · NET 30 terms`} />
      <div className="tbl-scroll"><table className="port-table">
        <thead><tr><th>Invoice</th><th>Order</th><th>Issued</th><th>Due</th><th>Amount</th><th>Status</th><th></th></tr></thead>
        <tbody>
          {orders.map((o, i) => (
            <tr key={o.id} className="emp-row">
              <td className="mono"><b>INV-{o.id.replace("ORD-","")}</b></td>
              <td className="mono">{o.id}</td>
              <td>{["Today","Today","Yesterday","Yesterday","2 days ago"][i % 5]}</td>
              <td>{["+30d","+29d","+28d","+28d","+27d"][i % 5]}</td>
              <td className="mono"><b>€{o.total.toFixed(2)}</b></td>
              <td>{i === 0 ? <Pill kind="warn" dot>Open</Pill> : <Pill kind="ok" dot>Paid</Pill>}</td>
              <td style={{ textAlign: "right" }}><button className="btn btn-sm"><Icon name="download" size={11} />PDF</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}

function ClientAccountView({ biz, orders }: { biz: ClientBiz; orders: UIOrder[] }) {
  return (
    <>
      <PortHeader title="Account" sub={biz.name} />
      <div className="od-grid-2">
        <div className="od-section"><h3>Business</h3><div className="od-kv">
          <div><div className="lbl">Name</div><div className="val">{biz.name}</div></div>
          <div><div className="lbl">City</div><div className="val">{biz.city}</div></div>
          <div><div className="lbl">Tier</div><div className="val">{biz.tier}</div></div>
          <div><div className="lbl">Credit limit</div><div className="val mono">€{(biz.limit||0).toLocaleString()}</div></div>
          <div><div className="lbl">Contact</div><div className="val">{biz.contact || "—"}</div></div>
          <div><div className="lbl">Email</div><div className="val">{biz.email || "—"}</div></div>
        </div></div>
        <div className="od-section"><h3>Activity</h3><div className="od-kv">
          <div><div className="lbl">Lifetime orders</div><div className="val">{orders.length}</div></div>
          <div><div className="lbl">Lifetime value</div><div className="val mono">€{orders.reduce((s,o)=>s+o.total,0).toFixed(0)}</div></div>
          <div><div className="lbl">Last order</div><div className="val">{orders[orders.length-1]?.placed || "—"}</div></div>
          <div><div className="lbl">Avg basket</div><div className="val mono">€{orders.length ? (orders.reduce((s,o)=>s+o.total,0)/orders.length).toFixed(0) : 0}</div></div>
        </div></div>
      </div>
    </>
  );
}

function PortHeader({ title, sub, actions }: { title: React.ReactNode; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="port-hd">
      <div><h1>{title}</h1>{sub && <div className="sub">{sub}</div>}</div>
      {actions && <div className="port-hd-actions">{actions}</div>}
    </header>
  );
}
function PortEmpty({ icon, title, body }: { icon: string; title: React.ReactNode; body?: React.ReactNode }) {
  return <div className="empty-hero" style={{ marginTop: 8 }}><div className="empty-glow" /><div className="empty-ic"><Icon name={icon} size={28} /></div><h3>{title}</h3><p>{body}</p></div>;
}

export { ClientPortal };
