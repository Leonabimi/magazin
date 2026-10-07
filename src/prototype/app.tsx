// app.jsx — Login (Owner or Client) → workspace or client portal

import * as React from 'react'
import api from '../api.ts'
import { ROLE_OPTIONS, SEED_CLIENTS, SEED_EMPLOYEES, SEED_ORDERS, SEED_PRODUCTS, applyOrderTransition } from './data.tsx'
import { ActivityFeedDrawer, CommandPalette, WeeklyRecap } from './improvements.tsx'
import { AnalyticsScreen } from './screens/analytics.tsx'
import { BusinessesScreen } from './screens/businesses.tsx'
import { ClientPortal } from './screens/client-portal.tsx'
import { DeliveriesScreen } from './screens/deliveries.tsx'
import { DemoTour } from './screens/demo-tour.tsx'
import { EmployeeShell } from './screens/employee-shell.tsx'
import { EmployeesScreen } from './screens/employees.tsx'
import { InvoicesScreen } from './screens/invoices.tsx'
import { LoginScreen } from './screens/login.tsx'
import { OrderDetail } from './screens/order-detail.tsx'
import { PermissionsScreen } from './screens/permissions.tsx'
import { ProductsScreen } from './screens/products.tsx'
import { AuditLogScreen } from './screens/audit.tsx'
import { eur, eur0, int } from './format.ts'
import { BrandMark, EmptyState, FilterChips, NavScrim, PageHead, SearchBox } from './screens/shared.tsx'
import { TweakButton, TweakColor, TweakRadio, TweakSection, TweakToggle, TweaksPanel } from './tweaks-panel.tsx'
import { useTweaks } from './use-tweaks.ts'
import { Avatar, Icon, Pill } from './ui.tsx'
import { claude, current, mzApp, registerCommandPalette, toast } from './runtime.ts'
import type { Employee, SessionUser, Setter, UIBusiness, UIOrder, UIProduct } from './types.ts'
import { errorMessage } from './types.ts'
import { initials } from './format.ts'
import type { InvoiceApiRow } from '../api.ts'

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "dark": false,
  "density": "regular",
  "accent": "#2563EB",
  "sidebar": "wide",
  "showAI": true
}/*EDITMODE-END*/;

function App() {
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const [user, setUser] = React.useState<SessionUser | null>(null);
  const [route, setRoute] = React.useState("dashboard");
  const [navOpen, setNavOpen] = React.useState(false);
  const go = (id: string) => { setRoute(id); setNavOpen(false); };
  const [employees, setEmployees] = React.useState<Employee[]>(SEED_EMPLOYEES);
  const [businesses, setBusinesses] = React.useState<UIBusiness[]>(SEED_CLIENTS);
  const [products, setProducts] = React.useState<UIProduct[]>(SEED_PRODUCTS);
  const [orders, setOrders] = React.useState<UIOrder[]>(SEED_ORDERS);
  const [invoices, setInvoices] = React.useState<InvoiceApiRow[]>([]);
  const [aiOpen, setAiOpen] = React.useState(false);
  // false: closed · true: new product · a product: editing it
  const [addProdOpen, setAddProdOpen] = React.useState<boolean | UIProduct>(false);
  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [actOpen, setActOpen] = React.useState(false);
  const [recapOpen, setRecapOpen] = React.useState(false);

  React.useEffect(() => registerCommandPalette(() => setCmdOpen(true)), []);

  // ── Live backend wiring ───────────────────────────────────────────────
  // When the user signed in against the real API (user.live), pull live data
  // and expose a reload() so any screen's mutation handler can refetch after a
  // write. Offline/demo sign-ins keep the seed data and a no-op reload.
  const live = !!(user && user.live);
  const reload = React.useCallback(async () => {
    if (!live) return;
    const ROLE_COLOR: Record<string, string | undefined> = { manager: ROLE_OPTIONS?.[0]?.color, finance: ROLE_OPTIONS?.[1]?.color, warehouse: ROLE_OPTIONS?.[2]?.color, driver: ROLE_OPTIONS?.[3]?.color };
    const fmtJoined = (iso: string | null | undefined) => {
      if (!iso) return "";
      const d = new Date(iso);
      return isNaN(d.getTime()) ? "" : d.toLocaleDateString([], { month: "short", year: "numeric" });
    };
    await Promise.all([
      // Drivers have no inv.view grant; /products would 403 for them.
      (user.type === "owner" || user.permissions?.includes("inv.view")
        ? api.products().then(setProducts).catch(() => {})
        : Promise.resolve()),
      api.businesses().then(setBusinesses).catch(() => {}),
      api.orders().then(setOrders).catch(() => {}),
      (user.type === "client" ? Promise.resolve() :
        api.team().then(rows => setEmployees(
          rows.filter(m => m.member_type === "employee" && m.status !== "disabled").map(m => ({
            id: m.id, userId: m.user_id, name: m.name, email: m.email, role: m.role_key ?? "",
            phone: m.phone || "", joined: fmtJoined(m.joined_at || m.invited_at),
            color: ROLE_COLOR[m.role_key ?? ""] || ROLE_OPTIONS?.[0]?.color,
          }))
        )).catch(() => {})),
      // Only the owner has an Invoices screen + the fin.view grant; staff roles
      // (warehouse/driver) would 403 on /invoices.
      (user.type === "owner"
        ? api.invoices().then(setInvoices).catch(() => {})
        : Promise.resolve()),
    ]);
  }, [live, user]);

  React.useEffect(() => {
    mzApp.current = { get live() { return live; }, reload, user };
    if (live) reload();
    return () => { if (mzApp.current && mzApp.current.reload === reload) mzApp.current = null; };
  }, [live, reload, user]);

  React.useEffect(() => {
    document.documentElement.setAttribute("data-theme", t.dark ? "dark" : "light");
    document.documentElement.setAttribute("data-density", t.density);
    document.documentElement.style.setProperty("--accent", t.accent);
    const map: Record<string, { ink: string; soft: string }> = {
      "#B8541C": { ink: "#6E3110", soft: "#FBE9D9" },
      "#2E5BB8": { ink: "#143376", soft: "#DCE5F8" },
      "#2F7A3D": { ink: "#16451E", soft: "#DDEFE0" },
      "#6E3FB8": { ink: "#3A1E72", soft: "#E6DAF6" },
    };
    const m = map[t.accent] || map["#B8541C"];
    if (!t.dark) {
      document.documentElement.style.setProperty("--accent-ink", m.ink);
      document.documentElement.style.setProperty("--accent-soft", m.soft);
    }
  }, [t.dark, t.density, t.accent]);

  React.useEffect(() => { current.CLIENTS = businesses; current.PRODUCTS = products; current.ORDERS = orders; }, [businesses, products, orders]);

  // Guided demo — signs in as the demo owner (live if reachable, else offline)
  // and flags the session so <DemoTour> overlays the owner workspace.
  const startDemo = React.useCallback(async () => {
    setRoute("dashboard");
    try {
      await api.login("owner@northwind.test", "NW-pass-2026", "owner");
      const me = await api.me();
      setUser({ type: "owner", live: true, tour: true, email: "owner@northwind.test",
                name: me.user?.name || "Owner", company: me.workspace?.name || "Leon Distribució SL",
                permissions: me.permissions || [] });
    } catch {
      setUser({ type: "owner", tour: true, email: "owner@leon.es", name: "Pere Solà", company: "Leon Distribució SL" });
    }
  }, []);

  if (!user) {
    return (<>
      <LoginScreen onLogin={setUser} onDemo={startDemo} businesses={businesses} employees={employees} />
      <TweaksPanel>
        <TweakSection label="Appearance" />
        <TweakToggle label="Dark mode" value={t.dark} onChange={v => setTweak("dark", v)} />
        <TweakColor  label="Accent" value={t.accent} options={["#B8541C","#2E5BB8","#2F7A3D","#6E3FB8"]} onChange={v => setTweak("accent", v)} />
      </TweaksPanel>
    </>);
  }

  if (user.type === "staff") {
    return (<>
      <EmployeeShell user={user} orders={orders} setOrders={setOrders} products={products} setProducts={setProducts} businesses={businesses} onSignOut={() => setUser(null)} />
      <TweaksPanel>
        <TweakSection label="Appearance" />
        <TweakToggle label="Dark mode" value={t.dark} onChange={v => setTweak("dark", v)} />
        <TweakColor  label="Accent" value={t.accent} options={["#B8541C","#2E5BB8","#2F7A3D","#6E3FB8"]} onChange={v => setTweak("accent", v)} />
        <TweakButton label="Sign out" onClick={() => setUser(null)} />
      </TweaksPanel>
    </>);
  }

  if (user.type === "client") {
    return (<>
      <ClientPortal
        user={user}
        businesses={businesses}
        setBusinesses={setBusinesses}
        products={products}
        setProducts={setProducts}
        orders={orders}
        setOrders={setOrders}
        onSignOut={() => setUser(null)}
      />
      <TweaksPanel>
        <TweakSection label="Appearance" />
        <TweakToggle label="Dark mode" value={t.dark} onChange={v => setTweak("dark", v)} />
        <TweakColor  label="Accent" value={t.accent} options={["#B8541C","#2E5BB8","#2F7A3D","#6E3FB8"]} onChange={v => setTweak("accent", v)} />
        <TweakButton label="Sign out" onClick={() => setUser(null)} />
      </TweaksPanel>
    </>);
  }

  const NAV = [
    { id: "dashboard", label: "Dashboard",  icon: "grid" },
    { id: "businesses",label: "Businesses", icon: "company", badge: businesses.length || null },
    { id: "employees", label: "Team",       icon: "users", badge: employees.length || null },
    { id: "inventory", label: "Products",   icon: "boxes", badge: products.length || null },
    { id: "orders",    label: "Orders",     icon: "cart", badge: orders.length || null },
    { id: "deliveries",label: "Dispatch",   icon: "truck" },
    { id: "invoices",  label: "Invoices",   icon: "invoice" },
    { id: "analytics", label: "Analytics",  icon: "chart" },
  ];
  const NAV2 = [
    { id: "permissions", label: "Roles & permissions", icon: "settings" },
    { id: "audit",       label: "Audit log",           icon: "history" },
  ];
  const routeLabel = ([...NAV, ...NAV2].find(n => n.id === route))?.label || "Dashboard";

  return (
    <div className="shell" data-sidebar={t.sidebar} data-nav={navOpen ? "open" : undefined}>
      <aside className="sidebar">
        <div className="sb-brand">
          <BrandMark size={30} />
          <div className="sb-name">Magazin</div>
        </div>

        <div className="sb-org">
          <div className="av">{initials(user.company)}</div>
          <div className="sb-org-meta">
            <b>{user.company}</b>
            <small>Owner workspace</small>
          </div>
          <Icon name="chevDown" size={14} />
        </div>

        <nav className="sb-nav">
          {NAV.map(n => (
            <div key={n.id} className="sb-item" aria-current={route === n.id ? "page" : undefined} onClick={() => go(n.id)}>
              <Icon name={n.icon} size={15} />
              <span className="lbl">{n.label}</span>
              {n.badge ? <span className="badge">{n.badge}</span> : null}
            </div>
          ))}
          <div className="sb-section">Owner</div>
          {NAV2.map(n => (
            <div key={n.id} className="sb-item owner-item" aria-current={route === n.id ? "page" : undefined} onClick={() => go(n.id)}>
              <Icon name={n.icon} size={15} />
              <span className="lbl">{n.label}</span>
              <span className="badge owner-badge">★</span>
            </div>
          ))}
        </nav>

        <div className="sb-foot">
          <div className="sb-user-av" style={{ background: "linear-gradient(135deg, #2E3B6B, #6B7AB8)" }}>{initials(user.name)}</div>
          <div className="sb-user-meta">
            <b>{user.name}</b>
            <small>Owner · Super admin</small>
          </div>
          <button className="iconbtn" onClick={() => setUser(null)} aria-label="Sign out" title="Sign out"><Icon name="return" size={13} /></button>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <button className="iconbtn topbar-menu" onClick={() => setNavOpen(true)} aria-label="Open menu"><Icon name="menu" size={18} /></button>
          <div className="crumb">
            <Icon name="company" size={13} />
            <span>{user.company}</span>
            <span className="sep">/</span>
            <b>{routeLabel}</b>
          </div>
          <div className="topbar-spacer" />
          <div className="search" onClick={() => setCmdOpen(true)} role="button" title="Search (⌘K)">
            <Icon name="search" size={13} />
            <input placeholder="Search orders, businesses, SKUs…" readOnly style={{ cursor: "pointer" }} />
            <span className="kbd">⌘K</span>
          </div>
          <button className="iconbtn" onClick={() => setRecapOpen(true)} title="Weekly recap" aria-label="Weekly recap"><Icon name="chart" size={14} /></button>
          <button className="iconbtn" onClick={() => setActOpen(true)} title="Activity feed" aria-label="Activity feed"><Icon name="history" size={14} /></button>
          <button className="iconbtn" onClick={() => setAiOpen(true)} title="Assistant" aria-label="Assistant"><Icon name="sparkle" size={14} /></button>
        </div>

        <div className="page">
          {route === "dashboard"  && <OwnerDashboard user={user} businesses={businesses} employees={employees} products={products} orders={orders} invoices={invoices} onNav={setRoute} />}
          {route === "businesses" && <BusinessesScreen businesses={businesses} setBusinesses={setBusinesses} />}
          {route === "employees"  && <EmployeesScreen employees={employees} setEmployees={setEmployees} />}
          {route === "inventory"  && <ProductsScreen products={products} setProducts={setProducts} open={addProdOpen} setOpen={setAddProdOpen} />}
          {route === "orders"     && <SupplierOrdersScreen orders={orders} setOrders={setOrders} products={products} setProducts={setProducts} />}
          {route === "deliveries" && <DeliveriesScreen orders={orders} setOrders={setOrders} employees={employees} />}
          {route === "invoices"   && <InvoicesScreen orders={orders} setOrders={setOrders} invoices={invoices} live={live} onRefresh={reload} />}
          {route === "analytics"  && <AnalyticsScreen orders={orders} products={products} businesses={businesses} />}
          {route === "permissions" && <PermissionsScreen />}
          {route === "audit" && <AuditLogScreen />}
        </div>
      </main>
      <NavScrim open={navOpen} onClose={() => setNavOpen(false)} />

      {t.showAI && <AIAssistant open={aiOpen} setOpen={setAiOpen} ctx={{ employees, businesses, products, orders, company: user.company }} />}
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} businesses={businesses} products={products} orders={orders} employees={employees} onNavigate={setRoute} />
      <ActivityFeedDrawer open={actOpen} onClose={() => setActOpen(false)} />
      <WeeklyRecap open={recapOpen} onClose={() => setRecapOpen(false)} businesses={businesses} products={products} orders={orders} />

      {user.tour && (
        <DemoTour
          route={route}
          setRoute={setRoute}
          onExit={() => { try { api?.logout?.(); } catch { /* noop */ } setUser(null); }}
          onEnter={() => setUser(u => u && { ...u, tour: false })}
        />
      )}

      <TweaksPanel>
        <TweakSection label="Appearance" />
        <TweakToggle label="Dark mode" value={t.dark} onChange={v => setTweak("dark", v)} />
        <TweakRadio  label="Density" value={t.density} options={["compact","regular","comfy"]} onChange={v => setTweak("density", v)} />
        <TweakColor  label="Accent" value={t.accent} options={["#B8541C","#2E5BB8","#2F7A3D","#6E3FB8"]} onChange={v => setTweak("accent", v)} />
        <TweakRadio  label="Sidebar" value={t.sidebar} options={["wide","narrow"]} onChange={v => setTweak("sidebar", v)} />
        <TweakSection label="Workspace" />
        <TweakToggle label="AI assistant" value={t.showAI} onChange={v => setTweak("showAI", v)} />
        <TweakButton label="Sign out" onClick={() => setUser(null)} />
      </TweaksPanel>
    </div>
  );
}

const SAVED_VIEWS: { id: string; label: string; fn: (o: UIOrder) => boolean }[] = [
  { id: "all", label: "All", fn: () => true },
  { id: "pending", label: "Awaiting approval", fn: o => o.stage === "pending" },
  { id: "high", label: "High priority", fn: o => o.priority === "High" },
  { id: "in-flight", label: "In flight", fn: o => ["approved","picking","delivery"].includes(o.stage) },
  { id: "delivered", label: "Delivered", fn: o => o.stage === "delivered" },
];

const NEXT_ACTION: Record<string, string> = { pending: "Approve", approved: "Generate invoice", picking: "Mark picked", delivery: "Confirm delivery" };
const STAGE_ORDER = ["pending", "approved", "picking", "delivery", "delivered"];
const STAGE_NAME: Record<string, string> = { pending: "Pending", approved: "Approved", picking: "Picking", delivery: "Out for delivery", delivered: "Delivered", cancelled: "Cancelled" };
function StageDots({ stage }: { stage: string }) {
  if (stage === "cancelled") return <Pill kind="danger">Cancelled</Pill>;
  const idx = STAGE_ORDER.indexOf(stage);
  return (
    <span className="stage-dots" title={STAGE_NAME[stage]}>
      <span className="stage-dots-row" aria-hidden="true">{STAGE_ORDER.map((s, i) => <i key={s} className={i < idx ? "done" : i === idx ? "now" : ""} />)}</span>
      <span className="stage-dots-lbl">{STAGE_NAME[stage]}</span>
    </span>
  );
}

function SupplierOrdersScreen({ orders, setOrders, products, setProducts }: { orders: UIOrder[]; setOrders: Setter<UIOrder[]>; products: UIProduct[]; setProducts: Setter<UIProduct[]> }) {
  const [view, setView] = React.useState("all");
  const [q, setQ] = React.useState("");
  const [biz, setBiz] = React.useState("all");
  const [sel, setSel] = React.useState(() => new Set<string>());
  const [openOrder, setOpenOrder] = React.useState<UIOrder | null>(null);
  const fn = SAVED_VIEWS.find(v => v.id === view)?.fn || (() => true);
  const visible = orders.filter(fn);

  // Keep the open drawer in sync with refreshed order data after a mutation.
  const openLive = openOrder ? (orders.find(o => o.id === openOrder.id) || null) : null;

  const advance = async (id: string) => {
    if (mzApp.current?.live) {
      const order = orders.find(o => o.id === id);
      if (!order) return;
      try { await api.advanceOrder(order); await mzApp.current.reload(); }
      catch (ex) { toast(errorMessage(ex, "Advance failed"), { kind: "danger" }); }
      return;
    }
    setOrders(prev => prev.map(o => {
      if (o.id !== id) return o;
      const updates = applyOrderTransition({ order: o, products, setProducts });
      return { ...o, ...updates };
    }));
  };
  const cancel = async (id: string) => {
    const order = orders.find(o => o.id === id);
    if (!order) return;
    if (mzApp.current?.live) {
      try { await api.cancel(order.apiId!, "cancelled by owner"); await mzApp.current.reload(); toast(`${order.id} cancelled`, { kind: "warn" }); }
      catch (ex) { toast(errorMessage(ex, "Cancel failed"), { kind: "danger" }); }
      setOpenOrder(null);
      return;
    }
    setOrders(prev => prev.map(o => o.id === id ? { ...o, stage: "cancelled" } : o));
    setOpenOrder(null);
  };
  const bulkAdvance = () => {
    // Skip terminal orders — advancing a delivered/cancelled order errors.
    const advanceable = [...sel].filter(id => {
      const o = orders.find(x => x.id === id);
      return o && o.stage !== "delivered" && o.stage !== "cancelled";
    });
    advanceable.forEach(advance);
    const skipped = sel.size - advanceable.length;
    toast(
      `${advanceable.length} order${advanceable.length === 1 ? "" : "s"} advanced` +
      (skipped ? ` · ${skipped} skipped (already closed)` : ""),
      { kind: advanceable.length ? "ok" : "info" }
    );
    setSel(new Set());
  };

  if (orders.length === 0) return <SoftEmpty title="Orders" body="When a client places an order from the portal it'll appear here." icon="cart" />;

  const ql = q.trim().toLowerCase();
  const bizNames = [...new Set<string>(orders.map(o => o.client.name))].sort((x, y) => x.localeCompare(y));
  const rows = visible
    .filter(o => biz === "all" || o.client.name === biz)
    .filter(o => !ql || o.id.toLowerCase().includes(ql) || o.client.name.toLowerCase().includes(ql) || String(o.client.city || "").toLowerCase().includes(ql))
    .slice().reverse();
  const openRows = rows.filter(o => o.stage !== "delivered" && o.stage !== "cancelled");
  const pendingCount = orders.filter(o => o.stage === "pending").length;

  return (<>
    <PageHead title="Orders" sub={`${orders.length} total · ${pendingCount} awaiting approval`} actions={null} />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="fbar" style={{ marginBottom: 0 }}>
        <SearchBox value={q} onChange={setQ} placeholder="Search order, business or city" width={260} />
        <label className="fselect"><span>Business</span>
          <select value={biz} onChange={e => setBiz(e.target.value)}>
            <option value="all">All businesses</option>
            {bizNames.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <FilterChips label="Order views" options={SAVED_VIEWS.map(v => ({ id: v.id, label: v.label, count: orders.filter(v.fn).length }))} value={view} onChange={(v) => { setView(v); setSel(new Set()); }} />
      {rows.length === 0 ? (
        <div className="fempty">No orders match. <button type="button" className="linkbtn" onClick={() => { setView("all"); setQ(""); setBiz("all"); }}>Clear filters</button></div>
      ) : (
        <div className="card" style={{ overflow: "hidden" }}>
          <table className="emp-table ord-table">
            <thead><tr>
              <th style={{ width: 36 }}><input type="checkbox" aria-label="Select all open orders" checked={openRows.length > 0 && openRows.every(o => sel.has(o.id))} onChange={e => setSel(e.target.checked ? new Set(openRows.map(o => o.id)) : new Set())} /></th>
              <th>Order</th><th>Business</th><th>Placed</th><th className="num">Items</th><th className="num">Total</th><th>Stage</th><th style={{ width: 170 }}></th>
            </tr></thead>
            <tbody>{rows.map(o => {
              const closed = o.stage === "delivered" || o.stage === "cancelled";
              return (
                <tr key={o.id} className="emp-row" onClick={() => setOpenOrder(o)}>
                  <td onClick={e => e.stopPropagation()}>{!closed && <input type="checkbox" aria-label={`Select ${o.id}`} checked={sel.has(o.id)} onChange={e => { const n = new Set(sel); if (e.target.checked) n.add(o.id); else n.delete(o.id); setSel(n); }} />}</td>
                  <td><b className="mono">{o.id}</b><div className="prod-sub">{o.channel}{o.priority === "High" ? " · High priority" : ""}</div></td>
                  <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={28} /><div><div style={{ fontWeight: 500 }}>{o.client.name}</div><div className="prod-sub">{o.client.city}</div></div></div></td>
                  <td style={{ color: "var(--ink-2)" }}>{o.placed}</td>
                  <td className="num">{o.items}</td>
                  <td className="num"><b>{eur(o.total)}</b></td>
                  <td><StageDots stage={o.stage} /></td>
                  <td style={{ textAlign: "right" }} onClick={e => e.stopPropagation()}>
                    {!closed && <button className={`btn btn-sm${o.stage === "pending" ? " btn-accent" : ""}`} onClick={() => advance(o.id)}><Icon name="check" size={11} />{NEXT_ACTION[o.stage]}</button>}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
      {sel.size > 0 && (
        <div className="bulk-bar">
          <span className="count">{sel.size} selected</span>
          <button className="btn btn-sm" onClick={bulkAdvance}><Icon name="check" size={11} />Move to next step</button>
          <button className="btn btn-sm" onClick={() => setSel(new Set())}>Clear</button>
        </div>
      )}
    </div>
    {openLive && (
      <OrderDetail
        order={openLive}
        role="manager"
        products={products}
        onClose={() => setOpenOrder(null)}
        onAdvance={(id) => advance(id)}
        onCancel={["pending", "approved", "picking"].includes(openLive.stage) ? (() => cancel(openLive.id)) : null}
      />
    )}
  </>);
}

interface OwnerDashboardProps { user: SessionUser; businesses: UIBusiness[]; employees: Employee[]; products: UIProduct[]; orders: UIOrder[]; invoices?: InvoiceApiRow[]; onNav: (route: string) => void }
function OwnerDashboard({ user, businesses, employees, products, orders, invoices = [], onNav }: OwnerDashboardProps) {
  // Every tile is computed from live data; tone turns amber/red when it needs action.
  const revenue = orders.reduce((s, o) => s + o.total, 0);
  const missingCost = orders.some(o => o.lines.some(l => !products.find(p => p.sku === l.sku)?.cost));
  const cogs = orders.reduce((s, o) => s + o.lines.reduce((a, l) => {
    const p = products.find(p => p.sku === l.sku);
    return a + (p?.cost || l.price * 0.6) * l.qty;
  }, 0), 0);
  const margin = revenue > 0 ? ((revenue - cogs) / revenue) * 100 : 0;
  const pending = orders.filter(o => o.stage === "pending").length;
  const inFlight = orders.filter(o => ["approved", "picking", "delivery"].includes(o.stage)).length;
  const delivered = orders.filter(o => o.stage === "delivered").length;
  const overdueInv = invoices.filter(i => i.overdue && i.status !== "paid" && i.status !== "void");
  const overdueAmt = overdueInv.reduce((s, i) => s + (Number(i.total) - Number(i.amount_paid || 0)), 0);
  const low = products.filter(p => p.par && p.stock <= p.par);
  const stats = [
    { lbl: "Order value", v: eur0(revenue), sub: `${orders.length} orders`, route: "orders", icon: "chart" },
    { lbl: missingCost ? "Gross margin (est.)" : "Gross margin", v: `${margin.toFixed(1)}%`, sub: missingCost ? "some products have no cost price" : margin > 30 ? "healthy" : "review pricing", route: "analytics", icon: "chart", tone: margin < 20 ? "warn" : "" },
    { lbl: "Awaiting approval", v: int(pending), sub: pending ? "orders to approve" : "nothing waiting", route: "orders", icon: "cart", tone: pending ? "warn" : "" },
    { lbl: "In progress", v: int(inFlight), sub: "approved, picking or out", route: "deliveries", icon: "truck" },
    { lbl: "Delivered", v: int(delivered), sub: orders.length ? `${Math.round((delivered / orders.length) * 100)}% of all orders` : "no orders yet", route: "orders", icon: "check" },
    { lbl: "Overdue invoices", v: eur0(overdueAmt), sub: overdueInv.length ? `${overdueInv.length} invoice${overdueInv.length === 1 ? "" : "s"} past due` : "none overdue", route: "invoices", icon: "invoice", tone: overdueInv.length ? "bad" : "" },
    { lbl: "Low stock", v: int(low.length), sub: low.length ? `SKUs at or below par` : "all at or above par", route: "inventory", icon: "alert", tone: low.length ? "warn" : "" },
    { lbl: "Businesses", v: int(businesses.length), sub: "clients you supply", route: "businesses", icon: "company" },
  ];
  const setupPct = 20 + (employees.length > 0 ? 20 : 0) + (businesses.length > 0 ? 20 : 0) + (products.length > 0 ? 20 : 0) + (orders.length > 0 ? 20 : 0);

  return (<>
    <div className="page-hd">
      <div>
        <h1>Welcome, {(user.name ?? "").split(" ")[0] || "there"}</h1>
        <div className="sub">{user.company} · {setupPct < 100 ? "Finish setting up to start taking orders." : `${pending} order${pending === 1 ? "" : "s"} awaiting approval · ${inFlight} in progress`}</div>
      </div>
      <div className="actions">
        <button className="btn" onClick={() => onNav("employees")}><Icon name="users" size={13} />Invite team</button>
        <button className="btn-accent btn" onClick={() => onNav("businesses")}><Icon name="plus" />Add business</button>
      </div>
    </div>
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid" style={{ gridTemplateColumns: "repeat(4, 1fr)" }}>
        {stats.map(s => (
          <button type="button" key={s.lbl} className="kpi kpi-clickable" onClick={() => onNav(s.route)}>
            <div className="kpi-lbl">{s.lbl}</div>
            <div className={`kpi-val tnum${s.tone ? ` is-${s.tone}` : ""}`}>{s.v}</div>
            <div className="kpi-foot">{s.sub}<Icon name="chevron" size={11} /></div>
            <div className="kpi-ic"><Icon name={s.icon} size={20} /></div>
          </button>
        ))}
      </div>

      {setupPct < 100 && (
      <div className="setup-card">
        <div className="setup-hd">
          <div>
            <div className="setup-eyebrow"><span className="dot" /> Getting started</div>
            <h2>Set up your workspace</h2>
            <p>Five steps from an empty workspace to taking orders.</p>
          </div>
          <div className="setup-progress"><ProgressRing pct={setupPct} /></div>
        </div>
        <div className="setup-steps">
          <SetupStep n="1" done={true} title="Create owner account" body="You're signed in as the Owner." />
          <SetupStep n="2" done={employees.length > 0} title="Invite your team" body="Add managers, warehouse staff, drivers and accountants." cta="Invite" onCta={() => onNav("employees")} />
          <SetupStep n="3" done={businesses.length > 0} title="Add businesses you supply" body="Bars, restaurants, hotels — anyone you deliver to." cta="Add" onCta={() => onNav("businesses")} />
          <SetupStep n="4" done={products.length > 0} title="Add products & SKUs" body="Build your catalog so orders can flow." cta="Add product" onCta={() => onNav("inventory")} />
          <SetupStep n="5" done={orders.length > 0} title="Receive your first order" body={businesses.length > 0 ? "Sign in as a client to test ordering." : "Add a business first, then test ordering."} />
        </div>
      </div>
      )}
    </div>
  </>);
}

function ProgressRing({ pct }: { pct: number }) {
  const r = 32, c = 2 * Math.PI * r;
  return (
    <svg width="80" height="80">
      <circle cx="40" cy="40" r={r} fill="none" stroke="var(--line)" strokeWidth="6" />
      <circle cx="40" cy="40" r={r} fill="none" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(pct/100)*c} ${c}`} transform="rotate(-90 40 40)" />
      <text x="40" y="46" textAnchor="middle" fontSize="18" fontWeight="600" fill="var(--ink)">{pct}%</text>
    </svg>
  );
}
function SetupStep({ n, done, title, body, cta, onCta }: { n: string; done: boolean; title: React.ReactNode; body: React.ReactNode; cta?: React.ReactNode; onCta?: () => void }) {
  return (
    <div className={`setup-step ${done ? "done" : ""}`}>
      <div className="step-n">{done ? <Icon name="check" size={14} /> : n}</div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 500, fontSize: 13.5 }}>{title}</div>
        <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 2 }}>{body}</div>
      </div>
      {!done && cta && <button className="btn btn-sm" onClick={onCta}>{cta}<Icon name="chevron" size={11} /></button>}
    </div>
  );
}
function SoftEmpty({ title, body, icon }: { title: React.ReactNode; body?: React.ReactNode; icon: string }) {
  return (<>
    <PageHead title={title} sub="" actions={null} />
    <div className="page-body"><EmptyState icon={icon} title="Nothing here yet" body={body} /></div>
  </>);
}

interface AIContext { employees: Employee[]; businesses: UIBusiness[]; products: UIProduct[]; orders: UIOrder[]; company?: string }
function AIAssistant({ open, setOpen, ctx }: { open: boolean; setOpen: (v: boolean) => void; ctx: AIContext }) {
  const [msgs, setMsgs] = React.useState<{ who: string; text: React.ReactNode }[]>([{ who: "bot", text: <><b>Magazin AI</b> · Setup copilot. Ask what to do next.</> }]);
  const [busy, setBusy] = React.useState(false);
  const SUGG = ["What should I set up first?", "How do clients log in to order?", "What roles do I need on day one?"];
  const ask = async (q: string) => {
    setMsgs(prev => [...prev, { who: "user", text: q }, { who: "bot", text: "Thinking…" }]);
    setBusy(true);
    try {
      const sys = `You are Magazin AI, helping an Owner set up their distribution OS. State: ${ctx.employees.length} team, ${ctx.businesses.length} clients, ${ctx.products.length} products, ${ctx.orders.length} orders. Reply briefly (40-70 words), practical.`;
      const ans = await claude().complete({ messages: [{ role: "user", content: `${sys}\n\nUser: ${q}` }] });
      setMsgs(prev => [...prev.slice(0, -1), { who: "bot", text: ans }]);
    } catch (e) {
      setMsgs(prev => [...prev.slice(0, -1), { who: "bot", text: "Add a business under Businesses, then a couple of products, then sign out and sign back in as Client — pick the business and place a test order." }]);
    }
    setBusy(false);
  };
  if (!open) return <div className="ai"><button className="ai-fab" onClick={() => setOpen(true)}><Icon name="sparkle" size={20} /></button></div>;
  return (
    <div className="ai">
      <div className="ai-pnl">
        <div className="ai-hd">
          <div style={{ width: 24, height: 24, borderRadius: 6, background: "var(--ink)", color: "var(--bg)", display: "grid", placeItems: "center" }}><Icon name="sparkle" size={12} /></div>
          <div><b>Magazin AI</b><div style={{ fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--mono)" }}>Setup copilot</div></div>
          <button className="iconbtn x" style={{ width: 28, height: 28 }} onClick={() => setOpen(false)}><Icon name="x" size={13} /></button>
        </div>
        <div className="ai-msgs">
          {msgs.map((m, i) => <div key={i} className={`ai-msg ${m.who}`}>{m.text}</div>)}
          {!busy && msgs.length === 1 && (<div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>{SUGG.map(s => <div key={s} className="ai-q" onClick={() => ask(s)}>{s}</div>)}</div>)}
        </div>
        <form className="ai-ipt" onSubmit={e => { e.preventDefault(); const v = e.target.q.value.trim(); if (v && !busy) { ask(v); e.target.q.value = ""; } }}>
          <input name="q" placeholder="Ask Magazin AI…" disabled={busy} />
          <button className="btn-primary btn" type="submit" disabled={busy}><Icon name="play" size={12} /></button>
        </form>
      </div>
    </div>
  );
}



export { App };
