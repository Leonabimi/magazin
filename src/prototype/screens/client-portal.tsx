// screens/client-portal.tsx — sidebar layout with Products / Orders / Invoices / Tracking

import * as React from 'react'
import { useScrollTopOn } from '../use-scroll-top.ts'
import api from '../../api.ts'
import { ClientCatalog, ProductDrawer } from './client-catalog.tsx'
import { ClientDashboard } from './client-dashboard.tsx'
import { OrderDetail } from './order-detail.tsx'
import { ChangePasswordModal, DeleteAccountModal } from './account.tsx'
import { Avatar, Icon, Pill, Pipeline, StagePill } from '../ui.tsx'
import { mzApp, toast as notify } from '../runtime.ts'
import { printInvoice } from '../invoice-print.ts'
import { BrandMark, MobileBar, NavScrim, TabBar } from './shared.tsx'
import { DeliveryDay } from './order-cards.tsx'
import { RepeatPicker, StandingOrdersList } from './standing.tsx'
import { discounted, nextPromo } from '../promotions.ts'
import { linePriceFor } from '../shop-prices.ts'
import { availableOf } from '../stock.ts'
import type { Promotion, ShopPriceRow } from '../../api.ts'
import { lazyScreen } from '../lazy.ts'
import { EmptiesList } from './empties.tsx'
import { StatementDialog } from './statement.tsx'
import { ShopCreditPanel } from './shop-credit.tsx'
import { useEmpties } from '../empties.ts'

const NewOrderModal = lazyScreen(() => import('./new-order.tsx'), 'NewOrderModal')
import { dayLabel, eur, eur0, fmtDate, hm, localDay, promoLabel, weekdayNames as weekdays } from '../format.ts'
import { t, tChannel, tn } from '../../i18n.ts'
import { useOrderFromPush } from '../../native-push.ts'

function ClientPortal({ user, businesses, setBusinesses, products, setProducts, orders, setOrders, onSignOut }) {
  const biz = user.biz || businesses[0];
  const [navOpen, setNavOpen] = React.useState(false);
  const [pwOpen, setPwOpen] = React.useState(false);
  const [delOpen, setDelOpen] = React.useState(false);
  const [route, setRoute] = React.useState("dashboard");
  useScrollTopOn(route);
  // The cart and note survive the phone closing the app in the background.
  const cartKey = `mz_cart_${biz?.id}`;
  const [cart, setCart] = React.useState(() => { try { return JSON.parse(localStorage.getItem(cartKey) || "{}").lines || []; } catch { return []; } });
  const [note, setNote] = React.useState(() => { try { return JSON.parse(localStorage.getItem(cartKey) || "{}").note || ""; } catch { return ""; } });
  React.useEffect(() => {
    try { if (cart.length || note) localStorage.setItem(cartKey, JSON.stringify({ lines: cart, note })); else localStorage.removeItem(cartKey); } catch { /* storage unavailable */ }
  }, [cartKey, cart, note]);
  const [cartOpen, setCartOpen] = React.useState(false);
  const [toast, setToast] = React.useState(null);
  // One message at a time: a new one cancels the old one's timer, which would otherwise hide it early.
  const toastTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const flash = (text, ms) => { clearTimeout(toastTimer.current); setToast(text); toastTimer.current = setTimeout(() => setToast(null), ms); };
  React.useEffect(() => () => clearTimeout(toastTimer.current), []);
  const [openOrder, setOpenOrder] = React.useState(null);
  const [editing, setEditing] = React.useState(null);
  useOrderFromPush(orders, setOpenOrder);
  const [openProduct, setOpenProduct] = React.useState(null);
  const [placing, setPlacing] = React.useState(false);
  // The supplier's delivery schedule: which days an order can arrive, and the
  // minimum order (Workspace settings → Deliveries; backend/src/delivery.ts).
  const [sched, setSched] = React.useState<{ dates: string[]; minOrder: number; cutoff: string; days: number[] } | null>(null);
  const [repeat, setRepeat] = React.useState<number[]>([]);
  const [standingKey, setStandingKey] = React.useState(0);
  const [deliveryDate, setDeliveryDate] = React.useState<string | null>(null);
  const live = !!mzApp.current?.live;
  React.useEffect(() => {
    if (!live || !cartOpen) return;
    let alive = true;
    api.workspace().then(w => { if (alive) setSched({ dates: w.deliveryDates || [], minOrder: Number(w.minOrder) || 0, cutoff: w.orderCutoff || "", days: w.deliveryDays || [] }); }).catch(() => {});
    return () => { alive = false; };
  }, [live, cartOpen]);
  // Volume discounts that apply to this shop (the server prices the order the same way).
  const [promos, setPromos] = React.useState<Promotion[]>([]);
  React.useEffect(() => { if (live) api.promotions().then(setPromos).catch(() => {}); }, [live]);
  const todayLocal = `${localDay()}`;   // a plain string, so the memo below can depend on it
  const promoCtx = { tier: biz?.tier, date: todayLocal };
  // Prices agreed with this shop (Businesses → Prices); the cheaper of those and a promotion wins.
  const [shopRules, setShopRules] = React.useState<ShopPriceRow[]>([]);
  React.useEffect(() => { if (live) api.shopPrices().then(setShopRules).catch(() => {}); }, [live]);
  // One calculation for the cart, the catalog and the server (prototype/shop-prices.ts → linePriceFor).
  const linePrice = (p, qty) => {
    if (!p) return { unit: 0, promo: null, own: false };
    const lp = linePriceFor(promos, shopRules, { productId: p.id, category: p.cat, list: p.price, qty }, promoCtx);
    return { unit: lp.unit, promo: lp.promo, own: lp.by === "shop" };
  };
  // The catalog shows what one unit costs this shop when its own price sets it,
  // exactly as the cart will charge it (a cheaper promotion for 1 unit wins there too).
  const tier = biz?.tier;
  const shopProducts = React.useMemo(() => !shopRules.length ? products : products.map(p => {
    const lp = linePriceFor(promos, shopRules, { productId: p.id, category: p.cat, list: p.price, qty: 1 }, { tier, date: todayLocal });
    return lp.by === "shop" ? { ...p, ownPrice: lp.unit } : p;
  }), [products, promos, shopRules, tier, todayLocal]);
  const chosenDate = sched && deliveryDate && sched.dates.includes(deliveryDate) ? deliveryDate : sched?.dates[0] || null;
  const placingRef = React.useRef(false);   // synchronous double-submit guard
  const idemKeyRef = React.useRef(null);     // stable across retries of one checkout
  const myOrders = orders.filter(o => o.clientId === biz.id);
  const active = myOrders.filter(o => o.stage !== "delivered" && o.stage !== "cancelled");
  const onTheWay = active.filter(o => o.stage === "delivery").length;
  const delivered = myOrders.filter(o => o.stage === "delivered");

  // What can be ordered: on hand minus reserved. The cart may hold up to that much, and
  // `roomFor` is what is left to add once the cart's own quantity is counted.
  const stockOf = (sku) => { const p = products.find(p => p.sku === sku); return p ? availableOf(p) : 0; };
  const roomFor = (sku) => Math.max(0, stockOf(sku) - (cart.find(l => l.sku === sku)?.qty || 0));

  const addToCart = (sku, qty = 1) => {
    if (qty > 0) {
      const avail = roomFor(sku);
      if (avail <= 0) {
        const p = products.find(p => p.sku === sku);
        flash(t("{name} is out of stock", { name: p?.name || t("Item") }), 1800);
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
    if (qty > 0) { flash(t("Added to cart"), 1400); }
  };

  const updateQty = (sku, qty) => setCart(c => qty <= 0 ? c.filter(x => x.sku !== sku) : c.map(x => x.sku === sku ? { ...x, qty } : x));
  const cartTotal = cart.reduce((s, l) => { const p = products.find(p => p.sku === l.sku); return s + linePrice(p, l.qty).unit * l.qty; }, 0);
  const cartSavings = cart.reduce((s, l) => { const p = products.find(p => p.sku === l.sku); return s + (p ? (p.price - linePrice(p, l.qty).unit) * l.qty : 0); }, 0);
  const cartCount = cart.reduce((s, l) => s + l.qty, 0);
  const shortOfMin = sched && sched.minOrder > 0 ? Math.max(0, Math.round((sched.minOrder - cartTotal) * 100) / 100) : 0;

  const placeOrder = async () => {
    if (placingRef.current) return;            // synchronous guard vs. double-tap
    // A saved cart can hold a product the supplier has since taken out of the catalog.
    const gone = cart.find(l => !products.some(p => p.sku === l.sku));
    if (gone) {
      flash(t("{sku} is no longer in the catalog — remove it from your cart.", { sku: gone.sku }), 2600);
      return;
    }
    // Final stock check
    const shortage = cart.find(l => l.qty > stockOf(l.sku));
    if (shortage) {
      const p = products.find(p => p.sku === shortage.sku);
      flash(t("Only {n} left of {name}", { n: stockOf(shortage.sku), name: p.name }), 2600);
      return;
    }
    if (mzApp.current?.live) {
      placingRef.current = true;
      setPlacing(true);
      try {
        const apiLines = cart.map(l => ({ productId: products.find(p => p.sku === l.sku)?.id, qty: l.qty }))
          .filter(l => l.productId);
        if (apiLines.length === 0) {
          flash(t("These items aren't available to order right now."), 2600);
          return;
        }
        // Stable idempotency key for this checkout — a retry of the same cart
        // replays the original response instead of creating a duplicate order.
        if (!idemKeyRef.current) {
          idemKeyRef.current = window.crypto?.randomUUID?.() || `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        }
        const r = await api.placeOrder(biz.id, apiLines, idemKeyRef.current, note.trim(), { deliveryDate: chosenDate || undefined });
        idemKeyRef.current = null;
        // "Repeat every…": the same lines become a standing order for the following weeks.
        let repeatMsg = "";
        if (repeat.length) {
          try { await api.createStanding({ days: repeat, lines: apiLines, notes: note.trim() || undefined }); repeatMsg = ` · ${t("repeats every {days}", { days: weekdays(repeat) })}`; setStandingKey(k => k + 1); setRepeat([]); }
          catch (ex) { notify(t("The order was placed, but the repeat couldn't be saved: {reason}", { reason: t(ex.message || "error") }), { kind: "warn" }); }
        }
        await mzApp.current.reload();
        setCart([]); setNote(""); setCartOpen(false); setRoute("orders");
        const when = r.order?.delivery_date ? dayLabel(r.order.delivery_date) : "";
        flash((when ? t("Order {code} placed — delivery {when}", { code: r.order?.code || "", when }) : t("Order {code} placed — stock reserved", { code: r.order?.code || "" })) + repeatMsg, 3200);
      } catch (ex) {
        if (ex.code === "STOCK_SHORTAGE") { flash(t("Some items are out of stock — adjust your cart."), 2800); idemKeyRef.current = null; }
        else if (ex.code === "BELOW_MINIMUM" || ex.code === "DELIVERY_DATE") {
          // The supplier changed the schedule since the cart opened: show the new one.
          idemKeyRef.current = null;
          api.workspace().then(w => setSched({ dates: w.deliveryDates || [], minOrder: Number(w.minOrder) || 0, cutoff: w.orderCutoff || "", days: w.deliveryDays || [] })).catch(() => {});
          flash(ex.code === "BELOW_MINIMUM" ? t("This order is below the supplier's minimum.") : t("That delivery day is no longer available — pick another."), 2800);
        }
        else flash(ex?.status === 0 ? t("Can't reach the server — try again when you're online.") : t(ex.message || "Could not place the order"), 2800);
      } finally {
        placingRef.current = false;
        setPlacing(false);
      }
      return;
    }
    const id = `ORD-${30200 + orders.length + 1}`;
    const lines = cart.map(l => ({ ...l, name: products.find(p => p.sku === l.sku)?.name, price: products.find(p => p.sku === l.sku)?.price }));
    const total = lines.reduce((s,l)=>s+l.price*l.qty,0);
    setOrders(prev => [...prev, {
      id, clientId: biz.id, client: biz, total: Math.round(total*100)/100, items: lines.reduce((s,l)=>s+l.qty,0),
      placed: hm(new Date()),
      channel: "Portal", priority: "Normal", stage: "pending", driver: null, lines, notes: note.trim(),
    }]);
    // Reserve stock immediately (decrements available, leaves on-hand until pick)
    setProducts(prev => prev.map(p => {
      const line = cart.find(l => l.sku === p.sku);
      if (!line) return p;
      return { ...p, reserved: (p.reserved || 0) + line.qty };
    }));
    setCart([]); setNote(""); setCartOpen(false); setRoute("orders");
    flash(t("Order {code} placed — stock reserved", { code: id }), 2600);
  };

  const NAV = [
    { id: "dashboard",label: t("Dashboard"),    short: t("Home"), icon: "chart" },
    { id: "catalog",  label: t("Catalog"),      icon: "boxes",   badge: products.length },
    { id: "orders",   label: t("My orders"),    short: t("Orders"), icon: "cart",    badge: myOrders.length || null },
    { id: "tracking", label: t("Live tracking"), short: t("Tracking"), icon: "truck",   badge: onTheWay || null },
    { id: "invoices", label: t("Invoices"),     icon: "invoice", badge: delivered.length || null },
    { id: "account",  label: t("Account"),      icon: "user" },
  ];

  return (
    <div className="port-shell" data-nav={navOpen ? "open" : undefined}>
      <aside className="port-side">
        <div className="port-brand">
          <BrandMark size={34} />
          <div style={{ minWidth: 0 }}><div style={{ fontWeight: 650, fontSize: 15 }}>Magazin</div><div style={{ fontSize: 12, color: "var(--ink-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{user.company ? t("Ordering from {company}", { company: user.company }) : t("Client portal")}</div></div>
        </div>

        <div className="port-biz">
          <Avatar name={biz.name} color={biz.color} size={34} />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{biz.name}</div>
            <div style={{ fontSize: 11, color: "var(--ink-3)" }}>{biz.city} · {t(biz.tier)}</div>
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
            <div style={{ fontWeight: 600, fontSize: 12.5 }}>{t("Cart")}</div>
            <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{tn(cartCount, "1 item", "{n} items")} · {eur(cartTotal)}</div>
          </div>
          <Icon name="chevron" size={12} />
        </div>

        <div className="port-side-foot">
          {user.live && <button className="port-foot-btn" onClick={() => { setPwOpen(true); setNavOpen(false); }}><Icon name="lock" size={13} />{t("Change password")}</button>}
          <button className="port-foot-btn" onClick={onSignOut}><Icon name="return" size={13} />{t("Sign out")}</button>
        </div>
      </aside>

      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
      {delOpen && <DeleteAccountModal onClose={() => setDelOpen(false)} />}
      <NavScrim open={navOpen} onClose={() => setNavOpen(false)} />
      <TabBar items={NAV} badges={["tracking"]} active={route} onSelect={id => { setRoute(id); setNavOpen(false); }} onMore={() => setNavOpen(true)} />
      <main className="port-main port-main-hubfit">
        <MobileBar title={NAV.find(n => n.id === route)?.label} onMenu={() => setNavOpen(true)} right={<button type="button" className="iconbtn mbar-cart" onClick={() => setCartOpen(true)} aria-label={t("Cart, {n} items", { n: cartCount })}><Icon name="cart" size={16} />{cartCount > 0 && <span className="port-badge">{cartCount}</span>}</button>} />
        {route === "dashboard" && <ClientDashboard biz={biz} products={shopProducts} orders={orders} addToCart={addToCart} cart={cart} onNavigate={setRoute} onOpenProduct={setOpenProduct} />}
        {route === "catalog" && <ClientCatalog products={shopProducts} addToCart={addToCart} cart={cart} biz={biz} onOpenProduct={setOpenProduct} promos={promos} />}
        {route === "orders" && <MyOrdersView orders={myOrders} onOpen={setOpenOrder} standing={live ? <StandingOrdersList key={standingKey} /> : null} />}
        {route === "tracking" && <TrackingView orders={active} onOpen={setOpenOrder} />}
        {route === "invoices" && <ClientInvoicesView biz={biz} supplier={user.company} />}
        {route === "account" && <ClientAccountView biz={biz} orders={myOrders} user={user} onChangePassword={() => setPwOpen(true)} onDeleteAccount={() => setDelOpen(true)} />}
      </main>

      {cartOpen && (
        <div className="modal-bg" onClick={() => setCartOpen(false)}>
          <div className="cp-cart-pnl" onClick={e => e.stopPropagation()}>
            <div className="modal-hd"><div><h2>{t("Your cart")}</h2><div className="sub">{cart.length === 0 ? t("Empty — add products from the catalog.") : tn(cart.length, "1 line", "{n} lines")}</div></div><button className="iconbtn" onClick={() => setCartOpen(false)}><Icon name="x" size={13} /></button></div>
            <div className="cp-cart-body">
              {cart.length === 0 ? (
                <div style={{ padding: "32px 16px", textAlign: "center", color: "var(--ink-3)" }}><Icon name="cart" size={28} /><div style={{ marginTop: 8, fontSize: 13 }}>{t("Your cart is empty.")}</div></div>
              ) : cart.map(l => {
                const p = products.find(x => x.sku === l.sku);
                const { unit, promo, own } = linePrice(p, l.qty);
                const step = p ? nextPromo(promos, { productId: p.id, category: p.cat, qty: l.qty }, promoCtx) : null;
                const next = step && discounted(p.price, step.promo.discountPct) < unit ? step : null;
                return (
                  <div key={l.sku} className="cp-cart-row">
                    <div className="cp-cart-sw" style={{ background: `linear-gradient(135deg, ${biz.color}, color-mix(in srgb, ${biz.color} 40%, #000))` }}>{p?.cat?.[0] || "·"}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 500, fontSize: 13 }}>{p ? p.name : t("No longer in the catalog")}</div>
                      <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{l.sku}{p && <> · {promo || own ? <><s>{eur(p.price)}</s> {eur(unit)}</> : eur(p.price)}/u</>}</div>
                      {own && <div className="cart-save">{t("Your price · you save {amount}", { amount: eur((p.price - unit) * l.qty) })}</div>}
                      {promo && <div className="cart-save">{t("{rule} · you save {amount}", { rule: promoLabel(promo), amount: eur((p.price - unit) * l.qty) })}</div>}
                      {next && <button type="button" className="linkbtn cart-next" onClick={() => updateQty(l.sku, l.qty + next.more)}>{t("Add {n} more for −{pct}%", { n: next.more, pct: next.promo.discountPct })}</button>}
                    </div>
                    {p
                      ? <div className="qty"><button onClick={() => updateQty(l.sku, l.qty - 1)}>−</button><span>{l.qty}</span><button onClick={() => updateQty(l.sku, l.qty + 1)}>+</button></div>
                      : <button type="button" className="btn btn-sm" onClick={() => updateQty(l.sku, 0)}>{t("Remove")}</button>}
                    <div className="mono" style={{ width: 70, textAlign: "right", fontWeight: 600 }}>{eur(unit * l.qty)}</div>
                  </div>
                );
              })}
              {cart.length > 0 && (
                <label className="cp-cart-note">
                  <span>{t("Note for your supplier")}</span>
                  <textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder={t("Optional — e.g. deliver before 10:00, call on arrival")} />
                </label>
              )}
              {cart.length > 0 && sched && sched.dates.length > 0 && (
                <div className="cp-cart-when" role="radiogroup" aria-label={t("Delivery day")}>
                  <span>{t("Delivery day")}{sched.cutoff && <small>{t("Orders after {time} go one day later", { time: sched.cutoff })}</small>}</span>
                  <div className="cp-cart-days">
                    {sched.dates.slice(0, 5).map(d => (
                      <button key={d} type="button" role="radio" aria-checked={d === chosenDate} onClick={() => setDeliveryDate(d)}>{dayLabel(d)}</button>
                    ))}
                  </div>
                </div>
              )}
              {cart.length > 0 && sched && sched.days.length > 0 && live && (
                <div className="cp-cart-repeat"><RepeatPicker allowed={sched.days} value={repeat} onChange={setRepeat} /></div>
              )}
              {cart.length > 0 && shortOfMin > 0 && (
                <div className="cp-cart-min">
                  <div>{t("Add {amount} more to reach the {min} minimum order", { amount: eur(shortOfMin), min: eur(sched!.minOrder) })}</div>
                  <div className="cp-cart-min-bar"><span style={{ width: `${Math.min(100, (cartTotal / sched!.minOrder) * 100)}%` }} /></div>
                </div>
              )}
            </div>
            <div className="cp-cart-foot">
              <div><div className="lbl">{t("Credit limit")}</div><div className="val mono">{eur0(biz.limit||0)}</div></div>
              <div><div className="lbl">{t("Order total")}</div><div className="val mono">{eur(cartTotal)}</div>{cartSavings > 0.004 && <div className="cart-save">{t("You save {amount}", { amount: eur(cartSavings) })}</div>}</div>
              <button className="btn-accent btn btn-lg" disabled={cart.length === 0 || placing || shortOfMin > 0} onClick={placeOrder}><Icon name="check" size={13} />{placing ? t("Placing…") : t("Place order")}</button>
            </div>
          </div>
        </div>
      )}

      {openOrder && <OrderDetail order={orders.find(o => o.id === openOrder.id) || openOrder} role="client" products={products} businesses={[biz]} onClose={() => setOpenOrder(null)} onEdit={mzApp.current?.live ? setEditing : null} />}
      {editing && <React.Suspense fallback={null}><NewOrderModal products={products} businesses={[biz]} editing={editing} asShop onClose={() => setEditing(null)} /></React.Suspense>}
      {openProduct && <ProductDrawer product={openProduct} onClose={() => setOpenProduct(null)} addToCart={addToCart} cart={cart} products={shopProducts} orders={orders} biz={biz} onOpenProduct={setOpenProduct} />}
      {toast && <div className="cp-toast"><Icon name="check" size={13} />{toast}</div>}
    </div>
  );
}

function MyOrdersView({ orders, onOpen, standing = null }) {
  if (orders.length === 0) return <>{standing}<PortEmpty icon="cart" title={t("No orders yet")} body={t("Your orders will appear here. Add products from the catalog and place your first order.")} /></>;
  return (
    <>
      <PortHeader title={t("My orders")} sub={`${tn(orders.length, "1 order", "{n} orders")} · ${t("{n} active", { n: orders.filter(o => o.stage !== 'delivered' && o.stage !== 'cancelled').length })}`} />
      {standing}
      <div className="ocards only-phone">
        {orders.slice().reverse().map(o => (
          <div key={o.id} className="ocard" role="button" tabIndex={0} onClick={() => onOpen(o)} onKeyDown={e => { if (e.key === "Enter") onOpen(o); }}>
            <div className="ocard-top">
              <div className="ocard-who"><b className="mono">{o.id}</b><small>{o.placed} · {tn(o.items, "1 item", "{n} items")}</small></div>
              <div className="ocard-total tnum">{eur(o.total)}</div>
            </div>
            <div className="ocard-meta">
              <span>{o.stage === "delivered" ? t("Delivered") : trackLine(o)}</span>
              <DeliveryDay order={o} />
              <StagePill stage={o.stage} />
            </div>
          </div>
        ))}
      </div>
      <div className="tbl-scroll only-wide"><table className="port-table">
        <thead><tr><th>{t("Order")}</th><th>{t("Placed")}</th><th>{t("Delivery")}</th><th>{t("Items")}</th><th>{t("Total")}</th><th>{t("Stage")}</th><th></th></tr></thead>
        <tbody>
          {orders.slice().reverse().map(o => (
            <tr key={o.id} className="emp-row" onClick={() => onOpen(o)}>
              <td className="mono"><b>{o.id}</b></td>
              <td>{o.placed}</td>
              <td>{o.stage === "delivered" ? (o.deliveredAt ? fmtDate(o.deliveredAt, { year: false }) : "✓") : o.deliveryDate ? <DeliveryDay order={o} /> : "—"}</td>
              <td>{o.items}</td>
              <td className="mono"><b>{eur(o.total)}</b></td>
              <td><StagePill stage={o.stage} /></td>
              <td style={{ textAlign: "right" }}><button className="btn btn-sm" onClick={e => { e.stopPropagation(); onOpen(o); }}><Icon name="eye" size={11} />{t("Details")}</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}

function trackLine(o) {
  if (o.stage === "delivery") return `${o.driver ? t("On the way with {driver}", { driver: o.driver }) : t("On the way")}${o.pickedAt ? ` · ${t("left the warehouse {when}", { when: `${fmtDate(o.pickedAt, { year: false })} ${hm(o.pickedAt)}` })}` : ""}`;
  if (o.stage === "picking") return `${t("Invoiced")}${o.invoicedAt ? ` ${fmtDate(o.invoicedAt, { year: false })}` : ""} · ${t("being picked in the warehouse")}`;
  if (o.stage === "approved") return `${t("Approved")}${o.approvedAt ? ` ${fmtDate(o.approvedAt, { year: false })} ${hm(o.approvedAt)}` : ""} · ${t("invoicing next")}`;
  if (o.stage === "cancelled") return t("Cancelled");
  return t("Waiting for your supplier to approve");
}

function TrackingView({ orders, onOpen }) {
  if (orders.length === 0) return <PortEmpty icon="truck" title={t("Nothing in transit")} body={t("When orders are out for delivery you'll see live progress here.")} />;
  return (
    <>
      <PortHeader title={t("Live tracking")} sub={tn(orders.length, "1 order in progress", "{n} orders in progress")} />
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {orders.map(o => (
          <div key={o.id} className="port-track" onClick={() => onOpen(o)}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 16, alignItems: "flex-start" }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="mono" style={{ fontWeight: 700, fontSize: 14 }}>{o.id}</span>
                  <Pill kind="accent">{tChannel(o.channel)}</Pill>
                  {o.priority === "High" && <Pill kind="warn">{t("High")}</Pill>}
                </div>
                <div style={{ fontSize: 12.5, color: "var(--ink-3)", marginTop: 4 }}>{t("Placed {when}", { when: o.placed })} · {tn(o.items, "1 item", "{n} items")}{o.deliveryDate ? ` · ${t("Delivery {day}", { day: dayLabel(o.deliveryDate) })}` : ""}{o.driver ? ` · ${t("driver {name}", { name: o.driver })}` : ""}</div>
              </div>
              <div className="mono" style={{ fontSize: 20, fontWeight: 700, whiteSpace: "nowrap" }}>{eur(o.total)}</div>
            </div>
            <Pipeline stage={o.stage} />
            <div className="port-track-foot">
              <span><Icon name="clock" size={11} />{trackLine(o)}</span>
              <span>{t("View details")}<Icon name="chevron" size={11} /></span>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function ClientInvoicesView({ biz, supplier }) {
  const [rows, setRows] = React.useState(null);
  const [err, setErr] = React.useState(null);
  React.useEffect(() => {
    let alive = true;
    api.invoices().then(r => { if (alive) setRows(r.filter(i => i.status !== "void")); }).catch(ex => { if (alive) setErr(t(ex.message || "Could not load invoices")); });
    return () => { alive = false; };
  }, []);
  const pdf = async (inv) => { try { await printInvoice(inv.id, supplier || t("Your supplier")); } catch (ex) { notify(t(ex.message || "Could not print the invoice"), { kind: "danger" }); } };
  if (err) return <PortEmpty icon="alert" title={t("Couldn't load invoices")} body={err} />;
  if (!rows) return <PortHeader title={t("Invoices")} sub={t("Loading…")} />;
  if (rows.length === 0) return <PortEmpty icon="invoice" title={t("No invoices yet")} body={t("An invoice is issued when your supplier's finance team processes an approved order.")} />;
  const invStatus = (i) => i.status === "paid" ? <Pill kind="ok" dot>{t("Paid")}</Pill> : i.overdue ? <Pill kind="danger" dot>{t("Overdue")}</Pill> : Number(i.amount_paid) > 0 ? <Pill kind="warn" dot>{t("Part paid")}</Pill> : <Pill kind="warn" dot>{t("Open")}</Pill>;
  const open = rows.filter(i => i.status !== "paid");
  const due = open.reduce((s, i) => s + Number(i.balance || 0), 0);
  const overdue = open.filter(i => i.overdue);
  return (
    <>
      <PortHeader title={t("Invoices")} sub={`${tn(rows.length, "1 invoice", "{n} invoices")} · ${t("{amount} outstanding", { amount: eur(due) })}${overdue.length ? ` · ${t("{n} overdue", { n: overdue.length })}` : ""} · ${t("pay within {n} days", { n: biz.terms || 30 })}`} />
      <div className="ocards only-phone">
        {rows.map(i => (
          <div key={i.id} className="ocard" role="button" tabIndex={0} onClick={() => pdf(i)} onKeyDown={e => { if (e.key === "Enter") pdf(i); }}>
            <div className="ocard-top">
              <div className="ocard-who"><b className="mono">{i.code}</b><small>{t("Order {code}", { code: i.order_code || "—" })} · {t("due {date}", { date: fmtDate(i.due_date) })}</small></div>
              <div className="ocard-total tnum">{eur(i.total)}</div>
            </div>
            <div className="ocard-meta">
              <span>{t("Balance")} <b className="mono">{eur(i.balance)}</b></span>
              {invStatus(i)}
            </div>
            <button className="btn ocard-cta" onClick={e => { e.stopPropagation(); pdf(i); }}><Icon name="download" size={14} />{t("Print / PDF")}</button>
          </div>
        ))}
      </div>
      <div className="tbl-scroll only-wide"><table className="port-table">
        <thead><tr><th>{t("Invoice")}</th><th>{t("Order")}</th><th>{t("Issued")}</th><th>{t("Due")}</th><th>{t("Total")}</th><th>{t("Balance")}</th><th>{t("Status")}</th><th></th></tr></thead>
        <tbody>
          {rows.map(i => (
            <tr key={i.id} className="emp-row">
              <td className="mono"><b>{i.code}</b></td>
              <td className="mono">{i.order_code || "—"}</td>
              <td>{fmtDate(i.issue_date)}</td>
              <td style={i.overdue ? { color: "var(--danger)", fontWeight: 600 } : undefined}>{fmtDate(i.due_date)}</td>
              <td className="mono"><b>{eur(i.total)}</b></td>
              <td className="mono">{eur(i.balance)}</td>
              <td>{invStatus(i)}</td>
              <td style={{ textAlign: "right" }}><button className="btn btn-sm" onClick={() => pdf(i)}><Icon name="download" size={11} />PDF</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}

function ClientAccountView({ biz, orders: allOrders, user, onChangePassword, onDeleteAccount }) {
  const { balances } = useEmpties(user?.live ? biz.id : undefined);
  const [stmtOpen, setStmtOpen] = React.useState(false);
  const orders = allOrders.filter(o => o.stage !== "cancelled");   // a cancelled order is not spend
  return (
    <>
      <PortHeader title={t("Account")} sub={biz.name} actions={user?.live ? <>
        <button className="btn" onClick={() => setStmtOpen(true)}><Icon name="book" size={13} />{t("Account statement")}</button>
        <button className="btn" onClick={onChangePassword}><Icon name="lock" size={13} />{t("Change password")}</button>
        <button className="btn btn-danger-soft" onClick={onDeleteAccount}><Icon name="trash" size={13} />{t("Delete account")}</button>
      </> : null} />
      {user?.email && <div className="fmeta" style={{ margin: "0 0 12px" }}>{t("Signed in as")} <b>{user.email}</b></div>}
      <div className="od-grid-2">
        <div className="od-section"><h3>{t("Business")}</h3><div className="od-kv">
          <div><div className="lbl">{t("Name")}</div><div className="val">{biz.name}</div></div>
          <div><div className="lbl">{t("City")}</div><div className="val">{biz.city}</div></div>
          <div><div className="lbl">{t("Tier")}</div><div className="val">{t(biz.tier)}</div></div>
          <div><div className="lbl">{t("Credit limit")}</div><div className="val mono">{eur0(biz.limit||0)}</div></div>
          <div><div className="lbl">{t("Contact")}</div><div className="val">{biz.contact || "—"}</div></div>
          <div><div className="lbl">{t("Email")}</div><div className="val">{biz.email || "—"}</div></div>
        </div></div>
        <div className="od-section"><h3>{t("Activity")}</h3><div className="od-kv">
          <div><div className="lbl">{t("Orders")}</div><div className="val">{orders.length}</div></div>
          <div><div className="lbl">{t("Total spent")}</div><div className="val mono">{eur0(orders.reduce((s,o)=>s+o.total,0))}</div></div>
          <div><div className="lbl">{t("Last order")}</div><div className="val">{orders[orders.length-1]?.placed || "—"}</div></div>
          <div><div className="lbl">{t("Avg basket")}</div><div className="val mono">{eur0(orders.length ? orders.reduce((s,o)=>s+o.total,0)/orders.length : 0)}</div></div>
        </div></div>
        {balances.length > 0 && <div className="od-section"><h3>{t("Empties to give back")}</h3><EmptiesList balances={balances} /></div>}
        {user?.live && <ShopCreditPanel businessId={biz.id} />}
      </div>
      {stmtOpen && <StatementDialog biz={biz} supplier={user?.company || ""} onClose={() => setStmtOpen(false)} />}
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
