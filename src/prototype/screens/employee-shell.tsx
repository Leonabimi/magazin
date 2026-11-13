// screens/employee-shell.tsx — sidebar workspace with Tasks / Done / role-specific tools

import * as React from 'react'
import { useScrollTopOn } from '../use-scroll-top.ts'
import api from '../../api.ts'
import type { Order } from '../../api.ts'
import { ProductsScreen } from './products.tsx'
import { STAGES, applyOrderTransition } from '../data.tsx'
import { OrderDetail } from './order-detail.tsx'
import { DeliveryDay, OrderCards } from './order-cards.tsx'
import { NewOrderModal } from './new-order.tsx'
import { ReceiveStockDialog } from './scanner.tsx'
import { atRiskShops } from '../insights.ts'
import { ChangePasswordModal } from './account.tsx'
import { Avatar, Icon, Pill } from '../ui.tsx'
import { mzApp, toast } from '../runtime.ts'
import { can } from '../session.ts'
import { keepUnsent, onOutboxChange, queueDelivery, withOutbox } from '../outbox.ts'
import { BrandMark, FilterChips, MobileBar, NavScrim, SearchBox, TabBar } from './shared.tsx'
import { CatIcon } from './products.tsx'
import { AuditLogScreen } from './audit.tsx'
import { lazyScreen } from '../lazy.ts'
import { useFeatures } from '../features.ts'
import { PaymentModal } from './invoices.tsx'
import { RouteMap } from './route-map.tsx'
import { depotCity, fmtDuration, googleMapsStopUrl, googleMapsUrl, groupStops, orderStop, usePlannedRoute } from './route-plan.ts'
import type { RouteStop } from './route-plan.ts'
import { displayName, eur, eur0, fmtDate, initials, int, km, localDay, matches } from '../format.ts'
import { timeZone } from '../country.ts'
import { t, tn } from '../../i18n.ts'
import { useOrderFromPush } from '../../native-push.ts'

const ROLE_THEME = {
  manager:   { name: t("General Manager"), glyph: "★", color: "linear-gradient(135deg,#3B82F6,#1E3A8A)", action: t("Approve"),          done: t("approved"),  from: "pending",   to: "approved" },
  finance:   { name: t("Finance"),         glyph: "€", color: "linear-gradient(135deg,#10B981,#065F46)", action: t("Generate invoice"), done: t("invoiced"),  from: "approved",  to: "picking"  },
  warehouse: { name: t("Warehouse"),       glyph: "▦", color: "linear-gradient(135deg,#A855F7,#581C87)", action: t("Mark picked"),      done: t("picked"),    from: "picking",   to: "delivery" },
  driver:    { name: t("Driver"),          glyph: "↗", color: "linear-gradient(135deg,#F59E0B,#92400E)", action: t("Confirm delivery"), done: t("delivered"), from: "delivery",  to: "delivered"},
};
// When each role's step happened on an order, for "Today's progress".
const STEP_AT = { manager: "approvedAt", finance: "invoicedAt", warehouse: "pickedAt", driver: "deliveredAt" };

function EmployeeShell({ user, orders: rawOrders, setOrders, products, setProducts, businesses, onSignOut }) {
  const me = user.emp;
  // Deliveries saved offline count as delivered here until they sync.
  const [outboxVer, setOutboxVer] = React.useState(0);
  React.useEffect(() => onOutboxChange(() => setOutboxVer(v => v + 1)), []);
  const orders = withOutbox<typeof rawOrders[number]>(rawOrders, outboxVer);
  const theme = ROLE_THEME[me.role] || ROLE_THEME.manager;
  const [newOpen, setNewOpen] = React.useState(false);
  const [editing, setEditing] = React.useState(null);
  // Drivers see their own stops plus ones dispatch hasn't assigned yet. By login,
  // since two drivers can share a name; the offline demo has names only.
  const drivenByMe = (o) => me.id && o.driverId ? o.driverId === me.id : o.driver === me.name;
  const mine = (o) => me.role !== "driver" || !(o.driverId || o.driver) || drivenByMe(o);
  const myQueue = orders.filter(o => o.stage === theme.from && mine(o));
  const myDone  = orders.filter(o => STAGES.findIndex(s => s.id === o.stage) > STAGES.findIndex(s => s.id === theme.from) && (me.role !== "driver" || drivenByMe(o)));
  // Today's progress: this step done today (the workspace's day), against what still waits.
  const today = localDay(new Date(), timeZone());
  const doneToday = myDone.filter(o => o.pendingSync || localDay(o[STEP_AT[me.role] || "approvedAt"], timeZone()) === today);
  const [navOpen, setNavOpen] = React.useState(false);
  const [pwOpen, setPwOpen] = React.useState(false);
  const [route, setRoute] = React.useState("tasks");
  const { vanSales } = useFeatures();
  useScrollTopOn(route);
  const [open, setOpen] = React.useState(null);
  useOrderFromPush(rawOrders, setOpen);

  const [sel, setSel] = React.useState(new Set());
  const [filter, setFilter] = React.useState("all");
  const [q, setQ] = React.useState("");

  // One request per order at a time: a double press must not send a step twice.
  const inFlight = React.useRef(new Set<string>());
  const [busy, setBusy] = React.useState<ReadonlySet<string>>(() => new Set());
  const mark = (id: string, on: boolean) => { if (on) inFlight.current.add(id); else inFlight.current.delete(id); setBusy(new Set(inFlight.current)); };
  const advance = async (id, proof?) => {
    const order = orders.find(o => o.id === id);
    if (!order || inFlight.current.has(id)) return;
    if (mzApp.current?.live) {
      // A delivery carries the moment it was confirmed, offline or not: sent again
      // (its answer lost on a bad connection), the server knows it as the same one.
      const at = new Date().toISOString();
      const kept = order.stage === "delivery" ? {
        apiId: order.apiId, code: order.id, shop: order.client?.name, at,
        names: Object.fromEntries([...(order.lines || []).map(l => [l.sku, l.name]), ...(order.lines || []).filter(l => l.productId).map(l => [l.productId, l.name]), ...(products || []).filter(p => p.id && proof?.empties?.[p.id] != null).map(p => [p.id, p.name])]),
        signedByName: proof?.signedByName || order.client?.contact, notes: proof?.notes, cash: Number(proof?.cash) || 0, empties: proof?.empties, returns: proof?.returns,
      } : null;
      mark(id, true);
      let notSaved = false;
      try { await api.advanceOrder(order, kept ? { ...proof, at } : proof); await mzApp.current.reload(); toast(`${order.id} · ${theme.done}`, { kind: "ok" }); }
      catch (ex) {
        if ((ex?.status === 0 || ex?.status >= 500) && kept) {
          // No signal at the door, or the server can't be reached: keep the delivery
          // on the phone and sync it later.
          if (queueDelivery(kept)) toast(t("{code} saved on this phone — it will sync when you're back online", { code: order.id }), { kind: "ok", ttl: 7000 });
          else {
            // The phone is full: say so, and leave the delivery open with what was typed.
            notSaved = true;
            toast(t("No signal, and this phone's storage is full: {code} was not saved. Confirm it again where there is signal.", { code: order.id }), { kind: "danger", ttl: 15000 });
          }
        } else if (ex?.status === 0) {
          toast(t("You're offline — try again when you have a connection"), { kind: "warn" });
        } else if (ex?.code === "WRONG_STAGE") {
          // Someone moved it on first. A delivery that held cash, returns or empties
          // is kept on the phone (outbox.ts) so they still reach Finance.
          const holds = kept && (kept.cash > 0 || Object.values(kept.returns || {}).some((r: { qty?: unknown }) => Number(r?.qty) > 0) || Object.values(kept.empties || {}).some(n => Number(n) > 0));
          if (holds) keepUnsent(kept, ex);
          else toast(t("This order has already moved on."), { kind: "warn" });
          mzApp.current?.reload?.();
        } else {
          toast(ex.code === "FORBIDDEN" ? t("Your role can't perform this step") : t(ex.message || "Action failed"), { kind: "danger" });
        }
      } finally { mark(id, false); }
      if (!notSaved) { setOpen(null); setSel(new Set()); }
      return;
    }
    const actorName = me.role === "driver" ? me.name : null;
    const updates = applyOrderTransition({ order, toStage: theme.to, products, setProducts, actorName });
    setOrders(prev => prev.map(o => o.id === id ? { ...o, ...updates, [STEP_AT[me.role] || "approvedAt"]: new Date().toISOString() } : o));
    setOpen(null);
    setSel(new Set());
  };
  const bulkAdvance = () => { sel.forEach(advance); };
  // The General Manager approves and cancels (ord.approve), until the order leaves the warehouse.
  const cancelOrder = async (id: string) => {
    const order = orders.find(o => o.id === id);
    if (!order?.apiId) return;
    try {
      const r = await api.cancel(order.apiId, "cancelled by the general manager");
      await mzApp.current?.reload();
      toast(r?.credited > 0 ? t("{code} cancelled — {amount} paid goes to the shop's credit", { code: order.id, amount: eur(r.credited) }) : t("{code} cancelled", { code: order.id }), { kind: "warn" });
    } catch (ex) { toast(t(ex.message || "Could not cancel the order"), { kind: "danger" }); }
    setOpen(null);
  };
  const cancellable = (o) => me.role === "manager" && !!mzApp.current?.live && can(user, "ord.approve") && ["pending", "approved", "picking"].includes(o.stage);

  const filteredQueue = myQueue.filter(o => {
    if (filter === "high" && o.priority !== "High") return false;
    if (!matches(q, o.id, o.client.name, o.client.city)) return false;
    return true;
  });
  const doneList = myDone.filter(o => matches(q, o.id, o.client.name, o.client.city)).reverse();
  // The header search filters these screens; the others have their own search or none.
  const searchable = route === "tasks" || route === "done" || route === "ar";

  const [addProdOpen, setAddProdOpen] = React.useState(false);
  const NAV = [
    { id: "tasks",     label: t("My tasks"),       short: t("Tasks"), icon: tabIcon(me.role), badge: myQueue.length || null },
    { id: "done",      label: t("Completed"),      short: t("Finished"), icon: "check", badge: myDone.length || null },
    ...(me.role === "manager"   ? [
      { id: "team",    label: t("Team load"),      short: t("Team"), icon: "users" },
      { id: "catalog", label: t("Product catalog"), short: t("Catalog"), icon: "boxes", badge: products.length },
      { id: "prices",  label: t("Shop prices"),    short: t("Prices"), icon: "tag" },
      { id: "alerts",  label: t("Alerts"),         icon: "alert", badge: managerAlerts(orders, products, businesses).filter(a => a.kind !== "ok").length || null },
    ] : []),
    ...(me.role === "warehouse" ? [{ id: "inventory", label: t("Inventory"),     icon: "boxes", badge: products.length }] : []),
    ...(me.role === "warehouse" || me.role === "manager" ? [{ id: "returns", label: t("Returns"), icon: "return" }] : []),
    ...(me.role === "finance"   ? [{ id: "ar",        label: t("Receivables"),   short: t("Receivables"), icon: "invoice" }] : []),
    ...(me.role === "driver"    ? [{ id: "route",     label: t("Today's route"), short: t("Route"), icon: "truck" }, { id: "cash", label: t("My cash"), short: t("Cash"), icon: "invoice" }] : []),
    // Van sales (screens/van.tsx): the driver sells from the van; the warehouse loads it and counts it back.
    // Only where the server has it on (features.ts).
    ...(vanSales && me.role === "driver" && can(user, "log.van") ? [{ id: "van", label: t("My van"), short: t("Van"), icon: "boxes" }] : []),
    ...(vanSales && me.role !== "driver" && can(user, "inv.adjust", "inv.receive") ? [{ id: "vans", label: t("Vans"), icon: "truck" }] : []),
    ...(me.role === "finance"   ? [{ id: "drivercash", label: t("Driver cash"), short: t("Cash"), icon: "truck" }] : []),
    // Shops: the General Manager adds them and their logins, Finance sets payment terms (backend/src/routes/businesses.ts).
    ...(can(user, "adm.users", "ord.approve", "fin.credit") ? [{ id: "shops", label: t("Businesses"), icon: "company" }] : []),
    { id: "history", label: t("Activity"), icon: "history" },
  ];

  const kpis = roleKpis(me.role, myQueue, myDone, products);
  const routeLabel = NAV.find(n => n.id === route)?.label || t("Tasks");

  return (
    <div className="port-shell emp-shell-x" data-role={me.role} data-nav={navOpen ? "open" : undefined}>
      <aside className="port-side emp-side">
        <div className="port-brand">
          <BrandMark size={34} />
          <div style={{ minWidth: 0 }}><div style={{ fontWeight: 650, fontSize: 15 }}>Magazin</div><div style={{ fontSize: 12, color: "var(--ink-3)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{user.company || t("Staff workspace")}</div></div>
        </div>

        <div className="emp-side-me">
          <div className="role-av" style={{ background: theme.color, width: 36, height: 36, borderRadius: 10, fontSize: 12 }}>{initials(me.name)}</div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{me.name}</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{theme.name}</div>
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

        <div className="emp-side-stat">
          <div className="lbl">{t("Today's progress")}</div>
          <div className="emp-side-ring">
            <ProgressRing pct={Math.round((doneToday.length / Math.max(1, doneToday.length + myQueue.length)) * 100)} small />
            <div><div className="mono" style={{ fontSize: 22, fontWeight: 700, lineHeight: 1 }}>{doneToday.length}<span style={{ fontSize: 13, color: "var(--ink-3)", fontWeight: 500 }}> / {doneToday.length + myQueue.length}</span></div><div style={{ fontSize: 11, color: "var(--ink-3)" }}>{t("tasks done")}</div></div>
          </div>
        </div>

        <div className="port-side-foot">
          {user.live && <button className="port-foot-btn" onClick={() => { setPwOpen(true); setNavOpen(false); }}><Icon name="lock" size={13} />{t("Change password")}</button>}
          <button className="port-foot-btn" onClick={onSignOut}><Icon name="return" size={13} />{t("Sign out")}</button>
        </div>
      </aside>

      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
      {(newOpen || editing) && <NewOrderModal products={products} businesses={businesses} editing={editing} onClose={() => { setNewOpen(false); setEditing(null); }} />}
      <NavScrim open={navOpen} onClose={() => setNavOpen(false)} />
      <TabBar items={NAV} badges={["tasks"]} active={route} onSelect={id => { setRoute(id); setNavOpen(false); }} onMore={() => setNavOpen(true)} />
      <main className="port-main emp-main-x">
        <MobileBar title={routeLabel} onMenu={() => setNavOpen(true)} />
        <header className="port-hd">
          <div><h1>{routeLabel}</h1><div className="sub">{routeSub(route, me.role, myQueue, myDone)}</div></div>
          <div className="port-hd-actions">
            {searchable && <div className="search" style={{ maxWidth: 260 }}><Icon name="search" size={13} /><input value={q} onChange={e => setQ(e.target.value)} placeholder={t("Search orders or businesses")} aria-label={t("Search orders or businesses")} /></div>}
            {me.role === "manager" && route === "tasks" && mzApp.current?.live && <button className="btn-accent btn" onClick={() => setNewOpen(true)}><Icon name="plus" size={13} />{t("New order")}</button>}
          </div>
        </header>

        {route === "tasks" && (
          <>
            {me.role === "manager" && <ManagerAttention orders={orders} products={products} onJump={(o) => setOpen(o)} />}
            <section className="emp-kpi-grid" style={{ gridTemplateColumns: `repeat(${kpis.length}, 1fr)` }}>
              {kpis.map((k, i) => (
                <div key={i} className="emp-kpi">
                  <div className="emp-kpi-hd"><div className="emp-kpi-ic" style={{ background: "var(--accent-soft)", color: "var(--accent)" }}><Icon name={k.icon} size={14} /></div><span>{k.label}</span></div>
                  <div className="emp-kpi-val">{k.value}</div>
                  <div className="emp-kpi-foot">{k.sub}</div>
                </div>
              ))}
            </section>

            <div className="emp-toolbar">
              <div className="seg seg-pill">
                <button aria-pressed={filter === "all"}  onClick={() => setFilter("all")}>{t("All")} ({myQueue.length})</button>
                <button aria-pressed={filter === "high"} onClick={() => setFilter("high")}>{t("High priority")}</button>
              </div>
              {sel.size > 0 && <button className="btn-accent btn" onClick={bulkAdvance}><Icon name="check" size={13} />{theme.action} ({sel.size})</button>}
            </div>

            {filteredQueue.length === 0 ? (
              <PortEmpty icon="check" title={t("All done")} body={t("Nothing is waiting on you right now.")} />
            ) : (
              <>
              <OrderCards orders={filteredQueue} onOpen={setOpen} actionLabel={theme.action} onAction={o => advance(o.id)} />
              <div className="tbl-scroll only-wide"><table className="emp-table">
                <thead><tr>
                  <th style={{ width: 36 }}><label className="row-check"><input type="checkbox" aria-label={t("Select all")} onChange={e => setSel(e.target.checked ? new Set(filteredQueue.map(o => o.id)) : new Set())} /></label></th>
                  <th>{t("Order")}</th><th>{t("Business")}</th><th className="num">{t("Items")}</th><th className="num">{t("Total")}</th><th>{t("Priority")}</th><th style={{ width: 170 }}></th>
                </tr></thead>
                <tbody>
                  {filteredQueue.map(o => (
                    <tr key={o.id} onClick={() => setOpen(o)} className="emp-row">
                      <td onClick={e => e.stopPropagation()}><label className="row-check"><input type="checkbox" aria-label={t("Select {code}", { code: o.id })} checked={sel.has(o.id)} onChange={e => { const n = new Set(sel); if (e.target.checked) n.add(o.id); else n.delete(o.id); setSel(n); }} /></label></td>
                      <td><b className="mono">{o.id}</b><div style={{ fontSize: 12, color: "var(--ink-3)", display: "flex", gap: 8, alignItems: "center" }}>{o.placed}<DeliveryDay order={o} /></div></td>
                      <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={26} /><div><div style={{ fontWeight: 500, fontSize: 13 }}>{o.client.name}</div><div style={{ fontSize: 12, color: "var(--ink-3)" }}>{[o.client.city].filter(Boolean).join(" · ")}</div></div></div></td>
                      <td className="num">{o.items}</td>
                      <td className="num"><b>{eur(o.total)}</b></td>
                      <td>{o.priority === "High" ? <Pill kind="warn">{t("High")}</Pill> : <Pill>{t("Normal")}</Pill>}</td>
                      <td style={{ textAlign: "right" }}><button className="btn-accent btn btn-sm" disabled={busy.has(o.id)} onClick={e => { e.stopPropagation(); advance(o.id); }}><Icon name="check" size={11} />{theme.action}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
              </>
            )}
          </>
        )}

        {route === "done" && (
          myDone.length === 0 ? <PortEmpty icon="check" title={t("Nothing completed yet")} body={t("Orders you move on show up here.")} />
          : doneList.length === 0 ? <div className="fempty">{t("Nothing matches these filters.")}</div> : (
            <>
            <OrderCards orders={doneList} onOpen={setOpen} />
            <div className="tbl-scroll only-wide"><table className="emp-table">
              <thead><tr><th>{t("Order")}</th><th>{t("Business")}</th><th>{t("Total")}</th><th>{t("Stage")}</th><th>{t("When")}</th><th></th></tr></thead>
              <tbody>
                {doneList.map(o => (
                  <tr key={o.id} className="emp-row" onClick={() => setOpen(o)}>
                    <td className="mono"><b>{o.id}</b></td>
                    <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={24} /><span>{o.client.name}</span></div></td>
                    <td className="num"><b>{eur(o.total)}</b></td>
                    <td><Pill kind="ok" dot>{STAGES.find(s => s.id === o.stage)?.label}</Pill></td>
                    <td style={{ fontSize: 13, color: "var(--ink-3)" }}>{o.placed}</td>
                    <td style={{ textAlign: "right" }}><button className="btn btn-sm" onClick={e => { e.stopPropagation(); setOpen(o); }}><Icon name="eye" size={11} />{t("Open")}</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            </>
          )
        )}

        {route === "team" && me.role === "manager" && <ManagerTeamLoad orders={orders} />}
        {route === "catalog" && me.role === "manager" && <ProductsScreen products={products} setProducts={setProducts} open={addProdOpen} setOpen={setAddProdOpen} />}
        {route === "alerts" && me.role === "manager" && <ManagerAlerts orders={orders} products={products} businesses={businesses} />}
        {route === "inventory" && me.role === "warehouse" && <WarehouseInventory products={products} />}
        {route === "ar" && me.role === "finance" && <FinanceAR q={q} businesses={businesses} />}
        {route === "route" && me.role === "driver" && <DriverRoute orders={myQueue} me={me} businesses={businesses} busy={busy} onOpen={setOpen} onDeliver={advance} />}
        {route === "returns" && (me.role === "warehouse" || me.role === "manager") && <React.Suspense fallback={null}><ReturnsScreen canCheck embedded /></React.Suspense>}
        {route === "prices" && me.role === "manager" && <React.Suspense fallback={null}><ShopPricesPanel businesses={businesses} products={products} /></React.Suspense>}
        {route === "cash" && me.role === "driver" && <React.Suspense fallback={null}><MyCash /></React.Suspense>}
        {route === "van" && vanSales && me.role === "driver" && <React.Suspense fallback={null}><MyVan businesses={businesses} orders={rawOrders} driverName={me.name} /></React.Suspense>}
        {route === "vans" && vanSales && me.role !== "driver" && <React.Suspense fallback={null}><VansScreen embedded products={products} canLoad={can(user, "inv.adjust")} canCheck={can(user, "inv.receive")} /></React.Suspense>}
        {route === "drivercash" && me.role === "finance" && <React.Suspense fallback={null}><DriverCash canConfirm /></React.Suspense>}
        {route === "shops" && <React.Suspense fallback={null}><BusinessesScreen embedded businesses={businesses} setBusinesses={() => {}} products={products} /></React.Suspense>}
        {route === "history" && <AuditLogScreen embedded />}
      </main>

      {open && <OrderDetail order={orders.find(o => o.id === open.id) || open} role={me.role} products={products} businesses={businesses} busy={busy.has(open.id)} onClose={() => setOpen(null)} onAdvance={advance} onEdit={me.role === "manager" && mzApp.current?.live ? setEditing : null}
        onCancel={cancellable(orders.find(o => o.id === open.id) || open) ? (() => cancelOrder(open.id)) : null} />}
    </div>
  );
}

const ReturnsScreen = lazyScreen(() => import('./returns.tsx'), 'ReturnsScreen');
const ShopPricesPanel = lazyScreen(() => import('./shop-prices.tsx'), 'ShopPricesPanel');
const MyCash = lazyScreen(() => import('./cash.tsx'), 'MyCash');
const DriverCash = lazyScreen(() => import('./cash.tsx'), 'DriverCash');
const MyVan = lazyScreen(() => import('./van.tsx'), 'MyVan');
const VansScreen = lazyScreen(() => import('./van.tsx'), 'VansScreen');
const StatementDialog = lazyScreen(() => import('./statement.tsx'), 'StatementDialog');
const ShopsInCredit = lazyScreen(() => import('./shop-credit.tsx'), 'ShopsInCredit');
const ShopCreditDialog = lazyScreen(() => import('./shop-credit.tsx'), 'ShopCreditDialog');
const BusinessesScreen = lazyScreen(() => import('./businesses.tsx'), 'BusinessesScreen');

function routeSub(r, role, q, d) {
  if (r === "tasks") return `${tn(q.length, "1 waiting", "{n} waiting")} · ${t("{n} completed", { n: d.length })}`;
  if (r === "done") return t("{n} completed", { n: d.length });
  if (r === "team") return t("Orders at each step, live");
  if (r === "catalog") return t("What your shops see and order from");
  if (r === "prices") return t("Prices agreed with each shop");
  if (r === "alerts") return t("What needs a look today");
  if (r === "inventory") return t("Stock against par levels, lowest first");
  if (r === "ar") return t("Unpaid invoices by days past due");
  if (r === "cash") return t("Cash you took at the door, to hand over at the end of the day");
  if (r === "van") return t("What is in your van, and selling from it at the shop");
  if (r === "vans") return t("Load drivers' vans in the morning, count what comes back in the evening");
  if (r === "drivercash") return t("Count each driver's cash against what they took at the door");
  if (r === "shops") return role === "finance" ? t("Payment terms of the shops you supply") : t("The shops you supply, and their portal logins");
  if (r === "returns") return t("Goods shops gave back: count them, and refused goods go back into stock");
  if (r === "route") return t("Shortest loop from the warehouse, with live road directions");
  // Without the audit log (adm.audit) the server sends only the role's own areas.
  if (role === "driver") return t("Order updates, newest first");
  if (role === "warehouse") return t("Order and stock updates, newest first");
  return t("Every change in this workspace, newest first");
}

// Every number here is computed from live orders/products. No sample values.
function roleKpis(role, queue, done, products) {
  const totalIn = queue.reduce((s, o) => s + o.total, 0);
  const high = queue.filter(o => o.priority === "High").length;
  if (role === "manager") return [
    { label: t("Value awaiting approval"), value: eur0(totalIn), sub: tn(queue.length, "1 order in your queue", "{n} orders in your queue"), icon: "chart" },
    { label: t("High priority"), value: high, sub: high ? t("approve these first") : t("none waiting"), icon: "flag" },
    { label: t("Approved so far"), value: done.length, sub: t("orders past approval"), icon: "check" },
  ];
  if (role === "finance") return [
    { label: t("To invoice"), value: queue.length, sub: t("{amount} waiting", { amount: eur0(totalIn) }), icon: "invoice" },
    { label: t("High priority"), value: high, sub: high ? t("invoice these first") : t("none waiting"), icon: "flag" },
    { label: t("Invoiced so far"), value: done.length, sub: t("orders past invoicing"), icon: "check" },
  ];
  if (role === "warehouse") {
    const low = (products || []).filter(p => p.par && p.stock <= p.par);
    return [
      { label: t("To pick"), value: queue.length, sub: tn(queue.reduce((s, o) => s + o.items, 0), "1 item", "{n} items"), icon: "boxes" },
      { label: t("Low stock products"), value: low.length, sub: low.length ? low.slice(0, 2).map(p => displayName(p.name)).join(", ") : t("all at or above par"), icon: "alert" },
      { label: t("Picked so far"), value: done.length, sub: t("orders past picking"), icon: "check" },
    ];
  }
  if (role === "driver") return [
    { label: t("Stops today"), value: queue.length, sub: t("on your route"), icon: "truck" },
    { label: t("Next stop"), value: queue[0]?.client.city || "—", sub: queue[0] ? displayName(queue[0].client.name) : t("no upcoming stops"), icon: "pin" },
    { label: t("Delivered so far"), value: done.length, sub: t("orders completed"), icon: "check" },
  ];
  return [];
}
function tabIcon(role) { return role === "driver" ? "truck" : role === "warehouse" ? "boxes" : role === "finance" ? "invoice" : "cart"; }

function ManagerAttention({ orders, products, onJump }) {
  const pending = orders.filter(o => o.stage === "pending");
  const inFlight = orders.filter(o => o.stage === "delivery");
  const lowStock = products.filter(p => p.par && p.stock <= p.par);

  const tiles = [
    { kind: pending.length > 3 ? "danger" : pending.length > 0 ? "warn" : "", icon: "cart", label: t("Awaiting approval"), val: pending.length, sub: pending.length ? t("Next: {name} · {amount}", { name: displayName(pending[0].client?.name || "—"), amount: eur0(pending[0].total || 0) }) : t("All clear"), onClick: () => pending[0] && onJump(pending[0]) },
    { kind: lowStock.length ? "warn" : "", icon: "alert", label: t("Low stock products"), val: lowStock.length, sub: lowStock.length ? lowStock.slice(0, 2).map(p => displayName(p.name)).join(", ") : t("all at or above par") },
    { kind: "", icon: "truck", label: t("Out for delivery"), val: inFlight.length, sub: inFlight.length ? tn(inFlight.length, "1 active stop", "{n} active stops") : t("No active routes") },
  ];

  if (tiles.every(tile => !tile.val)) return null;

  return (
    <section style={{ marginBottom: 16 }}>
      <div className="attn-hd" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, fontSize: 13, fontWeight: 600, color: "var(--ink-2)" }}>
        <Icon name="sparkle" size={12} />{t("Needs your attention")}
      </div>
      <div className="attn-grid">
        {tiles.map((tile, i) => (
          <div key={i} className={`attn-tile ${tile.kind}`} onClick={tile.onClick}>
            <div className="attn-hd"><Icon name={tile.icon} size={12} />{tile.label}</div>
            <div className="attn-val">{tile.val}</div>
            <div className="attn-sub">{tile.sub}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ManagerTeamLoad({ orders }) {
  const byStage = STAGES.map(s => ({ ...s, count: orders.filter(o => o.stage === s.id).length, value: orders.filter(o => o.stage === s.id).reduce((a,o)=>a+o.total,0) }));
  return (
    <div className="emp-load-grid">
      {byStage.map(s => (
        <div key={s.id} className="emp-load">
          <div className="emp-load-hd"><span className="emp-load-dot" style={{ background: s.dot }} /><span>{s.label}</span><span className="mono" style={{ marginLeft: "auto", fontWeight: 700 }}>{s.count}</span></div>
          <div className="emp-load-bar"><i style={{ width: `${Math.min(100, s.count * 18)}%`, background: s.dot }} /></div>
          <div className="emp-load-foot">{eur0(s.value)} · {tn(s.count, "1 order", "{n} orders")}</div>
        </div>
      ))}
    </div>
  );
}
// Alerts computed from the live data (orders, stock, client balances).
function managerAlerts(orders, products, businesses) {
  const names = (list, max = 3) => list.slice(0, max).map(x => displayName(x.name)).join(", ") + (list.length > max ? ` +${list.length - max}` : "");
  const alerts = [];
  const pending = orders.filter(o => o.stage === "pending").length;
  if (pending) alerts.push({ kind: pending > 3 ? "warn" : "info", title: t("Orders awaiting approval"), body: tn(pending, "1 order is waiting for approval.", "{n} orders are waiting for approval.") });
  const unassigned = orders.filter(o => o.stage === "delivery" && !o.driver).length;
  if (unassigned) alerts.push({ kind: "warn", title: t("Deliveries without a driver"), body: tn(unassigned, "1 picked order has no driver yet — the owner assigns one in Dispatch.", "{n} picked orders have no driver yet — the owner assigns them in Dispatch.") });
  const out = products.filter(p => p.stock <= 0);
  if (out.length) alerts.push({ kind: "warn", title: t("Out of stock"), body: names(out) });
  const low = products.filter(p => p.stock > 0 && p.par && p.stock <= p.par);
  if (low.length) alerts.push({ kind: "info", title: t("Low stock — reorder soon"), body: names(low) });
  const quiet = atRiskShops(orders).map(r => ({ ...r, b: (businesses || []).find(x => x.id === r.clientId) })).filter(r => r.b);
  if (quiet.length) alerts.push({ kind: "warn", title: t("Shops that stopped ordering"), body: quiet.slice(0, 3).map(r => t("{shop}: usually every {n} days, nothing for {d}", { shop: displayName(r.b.name), n: r.everyDays, d: r.silentDays })).join(" · ") + (quiet.length > 3 ? ` +${quiet.length - 3}` : "") });
  if (!alerts.length) alerts.push({ kind: "ok", title: t("All clear"), body: t("Nothing needs your attention right now.") });
  return alerts;
}
function ManagerAlerts({ orders, products, businesses }) {
  const alerts = managerAlerts(orders, products, businesses);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {alerts.map((a, i) => (
        <div key={i} className={`emp-alert ${a.kind}`}>
          <Icon name={a.kind === "warn" ? "alert" : a.kind === "ok" ? "check" : "bell"} size={14} />
          <div><b>{a.title}</b><div style={{ fontSize: 12.5, color: "var(--ink-2)", marginTop: 2 }}>{a.body}</div></div>
        </div>
      ))}
    </div>
  );
}
function WarehouseInventory({ products }) {
  const [receiveOpen, setReceiveOpen] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [cat, setCat] = React.useState("All");
  const [status, setStatus] = React.useState("all");
  const state = (p) => p.stock <= 0 ? "out" : p.par && p.stock <= p.par ? "low" : "ok";
  const cats = [...new Set<string>(products.map(p => p.cat))].sort((x, y) => x.localeCompare(y));
  const inCat = products.filter(p => cat === "All" || p.cat === cat);
  const ql = q.trim().toLowerCase();
  const list = inCat
    .filter(p => status === "all" || state(p) === status)
    .filter(p => matches(ql, p.name, p.sku, p.brand, p.barcode))
    .sort((x, y) => (x.stock / (x.par || 1)) - (y.stock / (y.par || 1)));
  return (<>
    {receiveOpen && <ReceiveStockDialog products={products} onClose={() => setReceiveOpen(false)} />}
    <div className="fbar">
      <SearchBox value={q} onChange={setQ} placeholder={t("Search name or SKU")} width={240} />
      {mzApp.current?.live && <button className="btn-accent btn" onClick={() => setReceiveOpen(true)}><Icon name="scan" size={13} />{t("Receive stock")}</button>}
      <div className="fseg" role="group" aria-label={t("Stock status")}>
        {[["all", t("All")], ["low", t("Low")], ["out", t("Out of stock")], ["ok", t("Healthy")]].map(([id, label]) => (
          <button key={id} type="button" aria-pressed={status === id} onClick={() => setStatus(id)}>{label}{id !== "all" && <span className="fchip-n">{inCat.filter(p => state(p) === id).length}</span>}</button>
        ))}
      </div>
    </div>
    <FilterChips label={t("Category")} options={[{ id: "All", label: t("All"), count: products.length }, ...cats.map(c => ({ id: c, label: t(c), count: products.filter(p => p.cat === c).length }))]} value={cat} onChange={setCat} />
    <div className="fmeta" style={{ marginTop: 12 }}><span>{t("{n} of {total} products · lowest stock first", { n: list.length, total: products.length })}</span></div>
    {list.length === 0 ? <div className="fempty">{t("No products match these filters.")}</div> : (
      <div className="tbl-scroll"><table className="emp-table">
        <thead><tr><th style={{ width: 44 }}></th><th>{t("Item")}</th><th>{t("Category")}</th><th style={{ width: 200 }}>{t("Stock vs par")}</th><th className="num">{t("Stock")}</th><th className="num">{t("Par")}</th><th className="num">{t("Reserved")}</th><th>{t("Status")}</th></tr></thead>
        <tbody>{list.map(p => {
          const st = state(p);
          return (
            <tr key={p.sku}>
              <td><div className="prod-ic sm"><CatIcon cat={p.cat} size={15} /></div></td>
              <td><div style={{ fontWeight: 500 }}>{p.name}</div><div className="prod-sub mono">{p.sku}</div></td>
              <td>{t(p.cat)}</td>
              <td><div className="pbar"><i className={st === "out" ? "is-bad" : st === "low" ? "is-warn" : ""} style={{ width: `${Math.min(100, (p.stock / ((p.par || 1) * 3)) * 100)}%` }} /></div></td>
              <td className="num"><b>{int(p.stock)}</b></td>
              <td className="num">{int(p.par)}</td>
              <td className="num">{int(p.reserved || 0)}</td>
              <td>{st === "out" ? <Pill kind="danger" dot>{t("Out of stock")}</Pill> : st === "low" ? <Pill kind="warn" dot>{t("Reorder")}</Pill> : <Pill kind="ok" dot>{t("Healthy")}</Pill>}</td>
            </tr>
          );
        })}</tbody>
      </table></div>
    )}
  </>);
}
// Receivables from real invoices (finance has fin.view). Buckets by days past due.
// Below them, the shops we owe money to (shop credit).
function FinanceAR({ q = "", businesses = [] }) {
  const [rows, setRows] = React.useState(null);
  const [err, setErr] = React.useState(null);
  const [now] = React.useState(() => Date.now());
  const [version, setVersion] = React.useState(0);
  const [payFor, setPayFor] = React.useState(null);
  const [stmtFor, setStmtFor] = React.useState(null);
  const [creditFor, setCreditFor] = React.useState(null);
  React.useEffect(() => {
    if (!mzApp.current?.live) return;
    let alive = true;
    api.invoices().then(r => { if (alive) setRows(r); }).catch(ex => { if (alive) setErr(t(ex.message || "Could not load invoices")); });
    return () => { alive = false; };
  }, [version]);
  const pay = async (amount, method, reference) => {
    try {
      await api.payInvoice(payFor.id, amount, method, reference);
      toast(method === "credit" ? t("{amount} of shop credit used on {code}", { amount: eur(Number(amount)), code: payFor.code }) : t("Payment of {amount} recorded", { amount: eur(Number(amount)) }), { kind: "ok" });
      setPayFor(null); setVersion(v => v + 1); mzApp.current?.reload?.();
    } catch (ex) { toast(ex?.status === 0 ? t("Can't reach the server — try again when you're online.") : t(ex.message || "Payment failed"), { kind: "danger" }); }
  };
  if (!mzApp.current?.live) return <PortEmpty icon="invoice" title={t("Receivables need the server")} body={t("Sign in to your Magazin server to see real invoice ageing.")} />;
  if (err) return <PortEmpty icon="alert" title={t("Couldn't load receivables")} body={err} />;
  if (!rows) return <div className="fmeta">{t("Loading invoices…")}</div>;
  const open = rows.filter(i => i.status !== "paid" && i.status !== "void").map(i => ({
    ...i, bal: Number(i.total) - Number(i.amount_paid || 0) - Number(i.amount_credited || 0),
    late: i.due_date ? Math.max(0, Math.floor((now - Date.parse(i.due_date + "T00:00:00")) / 86400000)) : 0,
  })).filter(i => matches(q, i.code, i.business_name)).sort((x, y) => y.late - x.late);   // most overdue first
  const buckets = [[t("Current & 0–30 days"), 0, 30], [t("31–60 days"), 31, 60], [t("61–90 days"), 61, 90], [t("90+ days"), 91, Infinity]].map(([label, lo, hi]) => {
    const inB = open.filter(i => i.late >= lo && i.late <= hi);
    return { label, amt: inB.reduce((s, i) => s + i.bal, 0), n: inB.length };
  });
  const total = buckets.reduce((s, b) => s + b.amt, 0);
  return (<>
    <div className="emp-ar">
      {buckets.map((b, i) => (
        <div key={b.label} className="emp-ar-bucket">
          <div className="lbl">{b.label}</div>
          <div className="val" style={i > 0 && b.amt > 0 ? { color: "var(--danger)" } : null}>{eur0(b.amt)}</div>
          <div className="bar"><i style={{ width: `${total ? (b.amt / total) * 100 : 0}%` }} /></div>
          <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 6 }}>{tn(b.n, "1 invoice", "{n} invoices")}</div>
        </div>
      ))}
    </div>
    <div className="ocards only-phone" style={{ marginTop: 16 }}>
      {open.map(i => (
        <div key={i.id} className="ocard">
          <div className="ocard-top">
            <div className="ocard-who"><button type="button" className="linkbtn" onClick={() => setStmtFor({ id: i.business_id, name: i.business_name, email: i.business_email })}><b>{i.business_name}</b></button><small className="mono">{i.code}</small></div>
            <div className="ocard-total tnum">{eur(i.bal)}</div>
          </div>
          <div className="ocard-meta">
            <span>{t("Due")} {fmtDate(i.due_date)}</span>
            {i.late > 0 && <span className="inv-late">{tn(i.late, "1 day late", "{n} days late")}</span>}
            {i.overdue ? <Pill kind="danger" dot>{t("Overdue")}</Pill> : <Pill kind="warn" dot>{t("Open")}</Pill>}
          </div>
          <button className="btn-accent btn ocard-cta" onClick={() => setPayFor(i)}><Icon name="check" size={14} />{t("Record payment")}</button>
        </div>
      ))}
    </div>
    <div className="tbl-scroll only-wide"><table className="emp-table" style={{ marginTop: 16 }}>
      <thead><tr><th>{t("Invoice")}</th><th>{t("Customer")}</th><th>{t("Due")}</th><th className="num">{t("Balance")}</th><th>{t("Status")}</th><th></th></tr></thead>
      <tbody>{open.map(i => (
        <tr key={i.id}>
          <td><b className="mono">{i.code}</b></td>
          <td><button type="button" className="linkbtn" onClick={() => setStmtFor({ id: i.business_id, name: i.business_name, email: i.business_email })} title={t("Account statement")}>{i.business_name}</button></td>
          <td>{fmtDate(i.due_date)}{i.late > 0 && <div className="inv-late">{tn(i.late, "1 day late", "{n} days late")}</div>}</td>
          <td className="num"><b>{eur(i.bal)}</b></td>
          <td>{i.overdue ? <Pill kind="danger" dot>{t("Overdue")}</Pill> : <Pill kind="warn" dot>{t("Open")}</Pill>}</td>
          <td style={{ textAlign: "right" }}><button className={`btn btn-sm${i.overdue ? " btn-accent" : ""}`} onClick={() => setPayFor(i)}><Icon name="check" size={11} />{t("Record payment")}</button></td>
        </tr>
      ))}</tbody>
    </table></div>
    <React.Suspense fallback={null}><ShopsInCredit businesses={businesses} onOpen={setCreditFor} /></React.Suspense>
    {payFor && <PaymentModal inv={{ code: payFor.code, customer: payFor.business_name, balance: payFor.bal, businessId: payFor.business_id }} onClose={() => setPayFor(null)} onDone={pay} />}
    {stmtFor && <React.Suspense fallback={null}><StatementDialog biz={stmtFor} email={stmtFor.email} supplier={mzApp.current?.user?.company || ""} onClose={() => setStmtFor(null)} /></React.Suspense>}
    {creditFor && <React.Suspense fallback={null}><ShopCreditDialog biz={creditFor} onClose={() => setCreditFor(null)} onChanged={() => setVersion(v => v + 1)} /></React.Suspense>}
  </>);
}
function DriverRoute({ orders, me, businesses, busy = new Set<string>() as ReadonlySet<string>, onOpen, onDeliver }) {
  const stops = orders.map(o => orderStop(o, businesses));
  const depot = depotCity((businesses || []).map(b => b.city).concat(orders.map(o => o.client.city)));
  const route = usePlannedRoute(stops, depot);
  const byId = new Map<string, Order>(orders.map(o => [o.id, o]));
  const items = orders.reduce((n, o) => n + o.items, 0);
  const groups: RouteStop[] = route ? route.stops : groupStops(stops);

  if (orders.length === 0) return <PortEmpty icon="truck" title={t("No stops right now")} body={t("Picked orders assigned to you (or not yet assigned) show up here as a route.")} />;
  return (
    <div className="drv-route">
      <div className="drv-summary">
        <div><span className="lbl">{t("Stops")}</span><b className="tnum">{groups.length}</b></div>
        <div><span className="lbl">{t("Items")}</span><b className="tnum">{items}</b></div>
        <div><span className="lbl">{t("Distance")}</span><b className="tnum">{route ? km(route.km) : "…"}</b></div>
        <div><span className="lbl">{t("Drive + stops")}</span><b className="tnum">{route ? fmtDuration(route.minutes) : "…"}</b></div>
        <div className="drv-summary-cta">
          {route && <a className="btn-accent btn" href={googleMapsUrl(route)} target="_blank" rel="noreferrer"><Icon name="truck" size={13} />{t("Start navigation")}</a>}
        </div>
      </div>
      <RouteMap route={route} height={340} />
      {route && !route.road && <div className="fmeta">{t("Road routing unavailable — showing straight-line estimate.")}</div>}
      <ol className="drv-stops">
        <li className="drv-stop drv-depot"><span className="route-stop-n"><Icon name="boxes" size={12} /></span><div style={{ flex: 1 }}><b>{t("Warehouse")}</b><div className="drv-sub">{t("Start")} · {depot}</div></div></li>
        {groups.map((s, i) => {
          const os = (s.ids || [s.id]).map(id => byId.get(id)).filter(Boolean) as Order[];
          if (!os.length) return null;
          const o = os[0], one = os.length === 1;
          const phone = businesses?.find(b => b.id === o.clientId || b.name === o.client.name)?.phone;
          return (
            <li key={s.id} className="drv-stop">
              <span className="route-stop-n">{i + 1}</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div onClick={() => one && onOpen(o)} role={one ? "button" : undefined}>
                  <b>{o.client.name}</b>
                  {s.address && <div className="drv-sub">{s.address}</div>}
                  <div className="drv-sub">{o.client.city}{one ? <> · <span className="mono">{o.id}</span> · {tn(o.items, "1 item", "{n} items")} · {eur(o.total)}</> : <> · {tn(os.length, "1 order", "{n} orders")} · {eur(os.reduce((n, x) => n + x.total, 0))}</>}</div>
                </div>
                {os.map(x => (
                  <div key={x.id} className={one ? undefined : "drv-order"}>
                    {!one && <div className="drv-order-row" onClick={() => onOpen(x)} role="button"><span className="mono">{x.id}</span> · {tn(x.items, "1 item", "{n} items")} · {eur(x.total)}
                      <button className="btn-accent btn btn-sm" disabled={busy.has(x.id)} onClick={e => { e.stopPropagation(); onDeliver(x.id); }}><Icon name="check" size={11} />{t("Delivered")}</button></div>}
                    {x.notes && <div className="ocard-note"><Icon name="book" size={12} /><span>{x.notes}</span></div>}
                    {!x.driver && <Pill kind="warn">{t("Unassigned")}</Pill>}
                  </div>
                ))}
              </div>
              <div className="drv-actions">
                {phone && <a className="btn btn-sm" href={`tel:${phone.replace(/[^\d+]/g, "")}`} aria-label={t("Call {name}", { name: o.client.name })}><Icon name="phone" size={11} />{t("Call")}</a>}
                {"at" in s && <a className="btn btn-sm" href={googleMapsStopUrl(s as RouteStop & { at: [number, number] })} target="_blank" rel="noreferrer"><Icon name="chevron" size={11} />{t("Directions")}</a>}
                {one && <button className="btn-accent btn btn-sm" disabled={busy.has(o.id)} onClick={() => onDeliver(o.id)}><Icon name="check" size={11} />{t("Delivered")}</button>}
              </div>
            </li>
          );
        })}
        <li className="drv-stop drv-depot"><span className="route-stop-n"><Icon name="return" size={12} /></span><div style={{ flex: 1 }}><b>{t("Back to warehouse")}</b><div className="drv-sub">{me.name} · {t("end of route")}</div></div></li>
      </ol>
    </div>
  );
}

function ProgressRing({ pct, small }) {
  const sz = small ? 56 : 80, r = small ? 22 : 32, c = 2 * Math.PI * r;
  return (
    <svg width={sz} height={sz}>
      <circle cx={sz/2} cy={sz/2} r={r} fill="none" stroke="var(--line)" strokeWidth={small ? 4 : 6} />
      <circle cx={sz/2} cy={sz/2} r={r} fill="none" stroke="var(--accent)" strokeWidth={small ? 4 : 6} strokeLinecap="round" strokeDasharray={`${(pct/100)*c} ${c}`} transform={`rotate(-90 ${sz/2} ${sz/2})`} />
    </svg>
  );
}

function PortEmpty({ icon, title, body }) { return <div className="empty-hero" style={{ marginTop: 8 }}><div className="empty-glow" /><div className="empty-ic"><Icon name={icon} size={28} /></div><h3>{title}</h3><p>{body}</p></div>; }

export { EmployeeShell };
