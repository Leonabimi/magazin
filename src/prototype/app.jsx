// app.jsx — Login (Owner or Client) → workspace or client portal

import * as React from 'react'
import api from '../api.js'
import { ROLE_OPTIONS, SEED_CLIENTS, SEED_EMPLOYEES, SEED_ORDERS, SEED_PRODUCTS, applyOrderTransition } from './data.jsx'
import { ActivityFeedDrawer, CommandPalette, ToastHost, WeeklyRecap } from './improvements.jsx'
import { AnalyticsScreen } from './screens/analytics.jsx'
import { BusinessesScreen } from './screens/businesses.jsx'
import { ClientPortal } from './screens/client-portal.jsx'
import { DeliveriesScreen } from './screens/deliveries.jsx'
import { DemoTour } from './screens/demo-tour.jsx'
import { EmployeeShell } from './screens/employee-shell.jsx'
import { EmployeesScreen } from './screens/employees.jsx'
import { InvoicesScreen } from './screens/invoices.jsx'
import { LoginScreen } from './screens/login.jsx'
import { OrderDetail } from './screens/order-detail.jsx'
import { PermissionsScreen } from './screens/permissions.jsx'
import { EmptyState, FormField, Modal, PageHead } from './screens/shared.jsx'
import { TweakButton, TweakColor, TweakRadio, TweakSection, TweakToggle, TweaksPanel, useTweaks } from './tweaks-panel.jsx'
import { Avatar, Icon, Pill, Pipeline } from './ui.jsx'
import { claude, current, mzApp, registerCommandPalette, toast } from './runtime.js'

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "dark": false,
  "density": "regular",
  "accent": "#2563EB",
  "sidebar": "wide",
  "showAI": true
}/*EDITMODE-END*/;

function App() {
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
  const [user, setUser] = React.useState(null);
  const [route, setRoute] = React.useState("dashboard");
  const [employees, setEmployees] = React.useState(SEED_EMPLOYEES || []);
  const [businesses, setBusinesses] = React.useState(SEED_CLIENTS || []);
  const [products, setProducts] = React.useState(SEED_PRODUCTS || []);
  const [orders, setOrders] = React.useState(SEED_ORDERS || []);
  const [invoices, setInvoices] = React.useState([]);
  const [aiOpen, setAiOpen] = React.useState(false);
  const [addProdOpen, setAddProdOpen] = React.useState(false);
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
    const ROLE_COLOR = { manager: ROLE_OPTIONS?.[0]?.color, finance: ROLE_OPTIONS?.[1]?.color, warehouse: ROLE_OPTIONS?.[2]?.color, driver: ROLE_OPTIONS?.[3]?.color };
    const fmtJoined = (iso) => {
      if (!iso) return "";
      const d = new Date(iso);
      return isNaN(d) ? "" : d.toLocaleDateString([], { month: "short", year: "numeric" });
    };
    await Promise.all([
      api.products().then(setProducts).catch(() => {}),
      api.businesses().then(setBusinesses).catch(() => {}),
      api.orders().then(setOrders).catch(() => {}),
      (user.type === "client" ? Promise.resolve() :
        api.team().then(rows => setEmployees(
          rows.filter(m => m.member_type === "employee" && m.status !== "disabled").map(m => ({
            id: m.id, userId: m.user_id, name: m.name, email: m.email, role: m.role_key,
            phone: m.phone || "", joined: fmtJoined(m.joined_at || m.invited_at),
            color: ROLE_COLOR[m.role_key] || ROLE_OPTIONS?.[0]?.color,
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
    return () => { if (mzApp.current && mzApp.current.reload === reload) delete mzApp.current; };
  }, [live, reload]);

  React.useEffect(() => {
    document.documentElement.setAttribute("data-theme", t.dark ? "dark" : "light");
    document.documentElement.setAttribute("data-density", t.density);
    document.documentElement.style.setProperty("--accent", t.accent);
    const map = {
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
        <TweakButton onClick={() => setUser(null)}>Sign out</TweakButton>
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
        <TweakButton onClick={() => setUser(null)}>Sign out</TweakButton>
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
    { id: "settings",    label: "Workspace settings",  icon: "settings" },
  ];
  const routeLabel = ([...NAV, ...NAV2].find(n => n.id === route))?.label || "Dashboard";

  return (
    <div className="shell" data-sidebar={t.sidebar}>
      <aside className="sidebar">
        <div className="sb-brand">
          <div className="sb-mark">M</div>
          <div className="sb-name">Magazin<small>v3.2</small></div>
        </div>

        <div className="sb-org">
          <div className="av">{(user.company[0] + (user.company.split(" ")[1]?.[0] || "")).toUpperCase()}</div>
          <div className="sb-org-meta">
            <b>{user.company}</b>
            <small>OWNER WORKSPACE</small>
          </div>
          <Icon name="chevDown" size={14} />
        </div>

        <nav className="sb-nav">
          {NAV.map(n => (
            <div key={n.id} className="sb-item" aria-current={route === n.id ? "page" : undefined} onClick={() => setRoute(n.id)}>
              <Icon name={n.icon} size={15} />
              <span className="lbl">{n.label}</span>
              {n.badge ? <span className="badge">{n.badge}</span> : null}
            </div>
          ))}
          <div className="sb-section">Owner</div>
          {NAV2.map(n => (
            <div key={n.id} className="sb-item owner-item" aria-current={route === n.id ? "page" : undefined} onClick={() => setRoute(n.id)}>
              <Icon name={n.icon} size={15} />
              <span className="lbl">{n.label}</span>
              <span className="badge owner-badge">★</span>
            </div>
          ))}
        </nav>

        <div className="sb-foot">
          <div className="sb-user-av" style={{ background: "linear-gradient(135deg, #2E3B6B, #6B7AB8)" }}>{user.name.split(" ").map(s => s[0]).slice(0,2).join("")}</div>
          <div className="sb-user-meta">
            <b>{user.name}</b>
            <small>Owner · Super admin</small>
          </div>
          <button className="iconbtn" style={{ width: 28, height: 28 }} onClick={() => setUser(null)}><Icon name="return" size={13} /></button>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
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
          <button className="iconbtn" onClick={() => setRecapOpen(true)} title="Weekly recap"><Icon name="chart" size={14} /></button>
          <button className="iconbtn" onClick={() => setActOpen(true)} title="Activity feed"><Icon name="history" size={14} /></button>
          <button className="iconbtn" onClick={() => setAiOpen(true)} title="Assistant"><Icon name="sparkle" size={14} /></button>
          <button className="iconbtn" title="Notifications"><Icon name="bell" size={14} /></button>
        </div>

        <div className="page">
          {route === "dashboard"  && <OwnerDashboard user={user} businesses={businesses} employees={employees} products={products} orders={orders} onNav={setRoute} />}
          {route === "businesses" && <BusinessesScreen businesses={businesses} setBusinesses={setBusinesses} />}
          {route === "employees"  && <EmployeesScreen employees={employees} setEmployees={setEmployees} />}
          {route === "inventory"  && <ProductsScreen products={products} setProducts={setProducts} open={addProdOpen} setOpen={setAddProdOpen} />}
          {route === "orders"     && <SupplierOrdersScreen orders={orders} setOrders={setOrders} products={products} setProducts={setProducts} />}
          {route === "deliveries" && <DeliveriesScreen orders={orders} setOrders={setOrders} employees={employees} />}
          {route === "invoices"   && <InvoicesScreen orders={orders} setOrders={setOrders} invoices={invoices} live={live} onRefresh={reload} />}
          {route === "analytics"  && <AnalyticsScreen orders={orders} products={products} businesses={businesses} employees={employees} />}
          {route === "permissions" && <PermissionsScreen />}
          {["audit","settings"].includes(route) && <SoftEmpty title={routeLabel} body="Module placeholder." icon="settings" />}
        </div>
      </main>

      {t.showAI && <AIAssistant open={aiOpen} setOpen={setAiOpen} ctx={{ employees, businesses, products, orders, company: user.company }} />}
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} businesses={businesses} products={products} orders={orders} employees={employees} onNavigate={setRoute} />
      <ActivityFeedDrawer open={actOpen} onClose={() => setActOpen(false)} />
      <WeeklyRecap open={recapOpen} onClose={() => setRecapOpen(false)} businesses={businesses} products={products} orders={orders} />

      {user.tour && (
        <DemoTour
          route={route}
          setRoute={setRoute}
          onExit={() => { try { api?.logout?.(); } catch { /* noop */ } setUser(null); }}
          onEnter={() => setUser(u => ({ ...u, tour: false }))}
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
        <TweakButton onClick={() => setUser(null)}>Sign out</TweakButton>
      </TweaksPanel>
    </div>
  );
}

function ProductsScreen({ products, setProducts, open, setOpen }) {
  // open: false | true (new) | product object (edit)
  const editing = open && typeof open === "object" ? open : null;

  const save = async (p) => {
    if (mzApp.current?.live) {
      try {
        if (editing) await api.updateProduct(editing.id, p);
        else await api.createProduct(p);
        await mzApp.current.reload();
      } catch (ex) { toast(ex.message || "Save failed", { kind: "danger" }); }
      setOpen(false);
      return;
    }
    if (editing) {
      // preserve original sku + reserved
      setProducts(prev => prev.map(x => x.sku === editing.sku ? { ...x, ...p, sku: editing.sku, reserved: x.reserved || 0 } : x));
    } else {
      const sku = p.sku || `SKU-${String(1000 + products.length + 1)}`;
      setProducts(prev => [...prev, { ...p, sku, stock: +p.stock || 0, reserved: 0, par: +p.par || 100 }]);
    }
    setOpen(false);
  };
  const remove = async (sku, e) => {
    e?.stopPropagation();
    if (mzApp.current?.live) {
      const prod = products.find(p => p.sku === sku);
      if (prod) { try { await api.deleteProduct(prod.id); await mzApp.current.reload(); } catch (ex) { toast(ex.message, { kind: "danger" }); } }
      return;
    }
    setProducts(prev => prev.filter(p => p.sku !== sku));
  };

  if (products.length === 0) {
    return (<>
      <PageHead title={<>Product <em>catalog</em></>} sub="No products yet" actions={<button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Add product</button>} />
      <div className="page-body">
        <EmptyState icon="boxes" title="Build your catalog" body="Add the SKUs you stock. They'll appear in your clients' portal so they can browse and order." cta="Add first product" onCta={() => setOpen(true)} />
      </div>
      {open && <ProductForm initial={editing} onSubmit={save} onClose={() => setOpen(false)} />}
    </>);
  }

  return (<>
    <PageHead title={<>Product <em>catalog</em></>} sub={`${products.length} SKU${products.length === 1 ? "" : "s"} · click a card to edit`} actions={<>
      <button className="btn"><Icon name="download" />Export</button>
      <button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Add product</button>
    </>} />
    <div className="page-body">
      <div className="biz-grid">
        {products.map(p => {
          const low = p.par && p.stock <= p.par;
          return (
            <div className="biz-card prod-card" key={p.sku} onClick={() => setOpen(p)} role="button" tabIndex={0} title="Click to edit">
              <div className="biz-card-hd">
                <div className="prod-thumb" style={p.image ? { backgroundImage: `url(${p.image})` } : {}}>
                  {!p.image && <span>{p.cat?.[0] || "·"}</span>}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 14, display: "flex", alignItems: "center", gap: 6 }}>
                    {p.name}
                    {p.featured && <span title="Featured" style={{ color: "var(--accent)", fontSize: 12 }}>★</span>}
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{p.sku} · {p.cat}{p.volume ? ` · ${p.volume}` : ""}</div>
                </div>
                <div style={{ display: "flex", gap: 4 }}>
                  <button className="iconbtn" style={{ width: 26, height: 26 }} onClick={(e) => { e.stopPropagation(); setOpen(p); }} title="Edit"><Icon name="edit" size={12} /></button>
                  <button className="iconbtn" style={{ width: 26, height: 26 }} onClick={(e) => remove(p.sku, e)} title="Remove"><Icon name="x" size={12} /></button>
                </div>
              </div>
              <div className="biz-stats">
                <div><div className="lbl">PRICE</div><div className="val">€{Number(p.price).toFixed(2)}</div></div>
                <div><div className="lbl">STOCK</div><div className="val" style={low ? { color: "var(--danger)" } : null}>{p.stock}{low ? " ⚠" : ""}</div></div>
                <div><div className="lbl">RESERVED</div><div className="val">{p.reserved || 0}</div></div>
              </div>
              {p.active === false && <div className="prod-inactive">Inactive — hidden from clients</div>}
            </div>
          );
        })}
        <div className="biz-card emp-add" onClick={() => setOpen(true)}>
          <Icon name="plus" size={22} />
          <div style={{ marginTop: 6, fontSize: 13, fontWeight: 500 }}>Add product</div>
        </div>
      </div>
    </div>
    {open && <ProductForm initial={editing} onSubmit={save} onClose={() => setOpen(false)} />}
  </>);
}

const PROD_CATS = ["Beer", "Wine", "Spirits", "Soft drinks", "Water", "Juice", "Coffee & Tea", "Mixers", "Snacks", "Other"];
const PROD_UNITS = ["bottle", "can", "case", "keg", "carton", "pallet", "box", "kg", "L"];
const PROD_VATS = [
  { v: 0, label: "0% — Zero-rated" },
  { v: 4, label: "4% — Super-reduced" },
  { v: 10, label: "10% — Reduced" },
  { v: 21, label: "21% — Standard" },
];

function ProductForm({ initial, onSubmit, onClose }) {
  const isEdit = !!initial;
  const [f, setF] = React.useState(() => ({
    name: "", brand: "", sku: "", barcode: "",
    cat: "Beer", unit: "bottle", unitsPerCase: 24, volume: "33cl",
    abv: "", supplier: "",
    cost: "", price: "", vat: 21,
    stock: 100, par: 50, minOrder: 1, reorderQty: 50,
    weight: "", width: "", height: "", depth: "",
    description: "", image: "",
    active: true, featured: false, perishable: false, requiresAge: false,
    ...(initial || {}),
  }));
  const set = (k, v) => setF(s => ({ ...s, [k]: v }));
  const margin = +f.price && +f.cost ? (((+f.price - +f.cost) / +f.price) * 100) : 0;
  const priceIncVat = +f.price ? (+f.price * (1 + (+f.vat / 100))) : 0;

  const ok = f.name.trim() && +f.price > 0 && f.cat;

  return (
    <Modal onClose={onClose} title={isEdit ? `Edit ${initial.name}` : "Add product"} sub={isEdit ? `${initial.sku} · changes apply immediately across the platform.` : "Catalog entry will be visible to your clients immediately after saving."}>
      <div className="pf-grid">
        {/* LEFT — image + preview */}
        <aside className="pf-aside">
          <div className="pf-image" style={f.image ? { backgroundImage: `url(${f.image})` } : {}}>
            {!f.image && <div className="pf-img-empty"><Icon name="image" size={24} /><span>Product image</span></div>}
          </div>
          <FormField label="Image URL"><input value={f.image} onChange={e => set("image", e.target.value)} placeholder="https://…" /></FormField>
          <div className="pf-prev">
            <div className="pf-prev-row"><span>Margin</span><b className="mono">{margin ? `${margin.toFixed(1)}%` : "—"}</b></div>
            <div className="pf-prev-row"><span>Price inc. VAT</span><b className="mono">{priceIncVat ? `€${priceIncVat.toFixed(2)}` : "—"}</b></div>
            <div className="pf-prev-row"><span>Case price</span><b className="mono">{(+f.price && +f.unitsPerCase) ? `€${(+f.price * +f.unitsPerCase).toFixed(2)}` : "—"}</b></div>
            <div className="pf-prev-row"><span>Stock value</span><b className="mono">{(+f.cost && +f.stock) ? `€${(+f.cost * +f.stock).toFixed(0)}` : "—"}</b></div>
          </div>
        </aside>

        {/* RIGHT — sectioned fields */}
        <div className="pf-main">
          <div className="pf-sec">
            <div className="pf-sec-hd">Basic info</div>
            <FormField label="Product name *"><input autoFocus value={f.name} onChange={e => set("name", e.target.value)} placeholder="Estrella Damm 33cl × 24" /></FormField>
            <div className="pf-row-2">
              <FormField label="Brand"><input value={f.brand} onChange={e => set("brand", e.target.value)} placeholder="Estrella Damm" /></FormField>
              <FormField label="Supplier"><input value={f.supplier} onChange={e => set("supplier", e.target.value)} placeholder="Distribuciones Iberia" /></FormField>
            </div>
            <div className="pf-row-2">
              <FormField label="Category *">
                <select value={f.cat} onChange={e => set("cat", e.target.value)}>
                  {PROD_CATS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </FormField>
              <FormField label="Volume / size"><input value={f.volume} onChange={e => set("volume", e.target.value)} placeholder="33cl, 75cl, 5L keg" /></FormField>
            </div>
            <FormField label="Description"><textarea rows={2} value={f.description} onChange={e => set("description", e.target.value)} placeholder="Optional — appears in product drawer on the client portal." /></FormField>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Identifiers & packaging</div>
            <div className="pf-row-3">
              <FormField label="SKU"><input value={f.sku} onChange={e => set("sku", e.target.value)} placeholder="Auto" /></FormField>
              <FormField label="Barcode (EAN/UPC)"><input value={f.barcode} onChange={e => set("barcode", e.target.value)} placeholder="8410793000216" /></FormField>
              <FormField label="ABV %"><input type="number" min="0" max="100" step="0.1" value={f.abv} onChange={e => set("abv", e.target.value)} placeholder="5.4" /></FormField>
            </div>
            <div className="pf-row-3">
              <FormField label="Unit">
                <select value={f.unit} onChange={e => set("unit", e.target.value)}>
                  {PROD_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                </select>
              </FormField>
              <FormField label="Units per case"><input type="number" min="1" value={f.unitsPerCase} onChange={e => set("unitsPerCase", e.target.value)} /></FormField>
              <FormField label="Min. order qty"><input type="number" min="1" value={f.minOrder} onChange={e => set("minOrder", e.target.value)} /></FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Pricing</div>
            <div className="pf-row-3">
              <FormField label="Cost price (€)"><input type="number" min="0" step="0.01" value={f.cost} onChange={e => set("cost", e.target.value)} placeholder="11.20" /></FormField>
              <FormField label="Sale price (€) *"><input type="number" min="0" step="0.01" value={f.price} onChange={e => set("price", e.target.value)} placeholder="18.40" /></FormField>
              <FormField label="VAT rate">
                <select value={f.vat} onChange={e => set("vat", +e.target.value)}>
                  {PROD_VATS.map(v => <option key={v.v} value={v.v}>{v.label}</option>)}
                </select>
              </FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Inventory</div>
            <div className="pf-row-3">
              <FormField label="Stock on hand"><input type="number" min="0" value={f.stock} onChange={e => set("stock", e.target.value)} /></FormField>
              <FormField label="Par (low-stock alert)"><input type="number" min="0" value={f.par} onChange={e => set("par", e.target.value)} /></FormField>
              <FormField label="Reorder qty"><input type="number" min="0" value={f.reorderQty} onChange={e => set("reorderQty", e.target.value)} /></FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Dimensions & logistics</div>
            <div className="pf-row-4">
              <FormField label="Weight (kg)"><input type="number" min="0" step="0.01" value={f.weight} onChange={e => set("weight", e.target.value)} placeholder="0.5" /></FormField>
              <FormField label="W (cm)"><input type="number" min="0" value={f.width} onChange={e => set("width", e.target.value)} /></FormField>
              <FormField label="H (cm)"><input type="number" min="0" value={f.height} onChange={e => set("height", e.target.value)} /></FormField>
              <FormField label="D (cm)"><input type="number" min="0" value={f.depth} onChange={e => set("depth", e.target.value)} /></FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Flags</div>
            <div className="pf-flags">
              <PfToggle on={f.active}      onChange={v => set("active", v)}      label="Active in catalog"   sub="Visible to clients" />
              <PfToggle on={f.featured}    onChange={v => set("featured", v)}    label="Feature on dashboard" sub="Promotes on client homepage" />
              <PfToggle on={f.perishable}  onChange={v => set("perishable", v)}  label="Perishable"          sub="Flag for FEFO picking" />
              <PfToggle on={f.requiresAge} onChange={v => set("requiresAge", v)} label="Age restricted (18+)" sub="Driver verifies ID on delivery" />
            </div>
          </div>
        </div>
      </div>
      <div className="modal-foot">
        <span style={{ marginRight: "auto", fontSize: 12, color: "var(--ink-3)" }}>{ok ? "Ready to save" : "Name, sale price and category are required"}</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn-accent btn" disabled={!ok} onClick={() => onSubmit({
          ...f,
          price: +f.price, cost: +f.cost || 0, stock: +f.stock || 0, par: +f.par || 0,
          minOrder: +f.minOrder || 1, reorderQty: +f.reorderQty || 0,
          unitsPerCase: +f.unitsPerCase || 1, abv: +f.abv || 0, vat: +f.vat || 0,
          weight: +f.weight || 0, width: +f.width || 0, height: +f.height || 0, depth: +f.depth || 0,
        })}><Icon name="check" size={13} />{isEdit ? "Save changes" : "Save product"}</button>
      </div>
    </Modal>
  );
}

function PfToggle({ on, onChange, label, sub }) {
  return (
    <button type="button" className={"pf-tog" + (on ? " on" : "")} onClick={() => onChange(!on)}>
      <span className={"toggle" + (on ? " on" : "")} aria-hidden="true"><span className="thumb" /></span>
      <span style={{ display: "flex", flexDirection: "column", textAlign: "left", gap: 1 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)" }}>{label}</span>
        <span style={{ fontSize: 11, color: "var(--ink-3)" }}>{sub}</span>
      </span>
    </button>
  );
}

const SAVED_VIEWS = [
  { id: "all", label: "All", fn: () => true },
  { id: "pending", label: "Awaiting approval", fn: o => o.stage === "pending" },
  { id: "high", label: "High priority", fn: o => o.priority === "High" },
  { id: "in-flight", label: "In flight", fn: o => ["approved","picking","delivery"].includes(o.stage) },
  { id: "delivered", label: "Delivered", fn: o => o.stage === "delivered" },
];

function SupplierOrdersScreen({ orders, setOrders, products, setProducts }) {
  const [view, setView] = React.useState("all");
  const [sel, setSel] = React.useState(new Set());
  const [openOrder, setOpenOrder] = React.useState(null);
  const fn = SAVED_VIEWS.find(v => v.id === view)?.fn || (() => true);
  const visible = orders.filter(fn);

  // Keep the open drawer in sync with refreshed order data after a mutation.
  const openLive = openOrder ? (orders.find(o => o.id === openOrder.id) || null) : null;

  const advance = async (id) => {
    if (mzApp.current?.live) {
      const order = orders.find(o => o.id === id);
      if (!order) return;
      try { await api.advanceOrder(order); await mzApp.current.reload(); }
      catch (ex) { toast(ex.message || "Advance failed", { kind: "danger" }); }
      return;
    }
    setOrders(prev => prev.map(o => {
      if (o.id !== id) return o;
      const updates = applyOrderTransition({ order: o, products, setProducts });
      return { ...o, ...updates };
    }));
  };
  const cancel = async (id) => {
    const order = orders.find(o => o.id === id);
    if (!order) return;
    if (mzApp.current?.live) {
      try { await api.cancel(order.apiId, "cancelled by owner"); await mzApp.current.reload(); toast(`${order.id} cancelled`, { kind: "warn" }); }
      catch (ex) { toast(ex.message || "Cancel failed", { kind: "danger" }); }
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
  const bulkExport = () => toast(`Exporting ${sel.size} orders…`, { kind: "info" });

  if (orders.length === 0) return <SoftEmpty title="Orders" body="When a client places an order from the portal it'll appear here." icon="cart" />;

  return (<>
    <PageHead title={<>Incoming <em>orders</em></>} sub={`${orders.length} total · ${orders.filter(o => o.stage === "pending").length} pending`} actions={null} />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="saved-views" style={{ marginBottom: 4 }}>
        {SAVED_VIEWS.map(v => (
          <button key={v.id} className="chip" aria-selected={view === v.id} onClick={() => { setView(v.id); setSel(new Set()); }}>
            {v.label} <span className="count">{orders.filter(v.fn).length}</span>
          </button>
        ))}
      </div>
      {visible.length === 0 ? (
        <div className="empty-hero" style={{ marginTop: 8 }}><div className="empty-glow" /><div className="empty-ic"><Icon name="search" size={28} /></div><h3>No orders in this view</h3><p>Try "All" to see everything, or pick another saved view.</p><button className="btn btn-sm" style={{ marginTop: 12 }} onClick={() => setView("all")}>Clear view</button></div>
      ) : visible.slice().reverse().map(o => (
        <div key={o.id} className="cp-order" role="button" tabIndex={0} style={{ cursor: "pointer" }}
             onClick={() => setOpenOrder(o)}
             onKeyDown={e => { if (e.key === "Enter") setOpenOrder(o); }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16 }}>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              {o.stage !== "delivered" && o.stage !== "cancelled"
                ? <input type="checkbox" checked={sel.has(o.id)} onChange={e => { const n = new Set(sel); e.target.checked ? n.add(o.id) : n.delete(o.id); setSel(n); }} onClick={e => e.stopPropagation()} />
                : <span style={{ width: 13, display: "inline-block" }} />}
              <Avatar name={o.client.name} color={o.client.color} size={36} />
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="mono" style={{ fontWeight: 600, fontSize: 14 }}>{o.id}</span>
                  <Pill kind="accent">{o.channel}</Pill>
                  {o.stage === "cancelled" && <Pill kind="danger">Cancelled</Pill>}
                </div>
                <div style={{ fontSize: 13, fontWeight: 500, marginTop: 2 }}>{o.client.name}</div>
                <div style={{ fontSize: 11.5, color: "var(--ink-3)" }}>{o.client.city} · {o.items} items · placed {o.placed}</div>
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <div className="mono" style={{ fontSize: 20, fontWeight: 600 }}>€{o.total.toFixed(2)}</div>
              {o.stage !== "delivered" && o.stage !== "cancelled" && <button className="btn btn-sm btn-accent" style={{ marginTop: 6 }} onClick={e => { e.stopPropagation(); advance(o.id); }}>Advance →</button>}
            </div>
          </div>
          <Pipeline stage={o.stage} />
        </div>
      ))}
      {sel.size > 0 && (
        <div className="bulk-bar">
          <span className="count">{sel.size} selected</span>
          <button className="btn btn-sm" onClick={bulkExport}><Icon name="download" size={11} />Export</button>
          <button className="btn btn-sm" onClick={bulkAdvance}><Icon name="check" size={11} />Advance all</button>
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

function OwnerDashboard({ user, businesses, employees, products, orders, onNav }) {
  const revenue = orders.reduce((s, o) => s + o.total, 0);
  const pending = orders.filter(o => o.stage === "pending").length;
  // cost basis: sum of (product.cost × qty) across all order lines
  const cogs = orders.reduce((s, o) => s + o.lines.reduce((a, l) => {
    const p = products.find(p => p.sku === l.sku);
    return a + (p?.cost || l.price * 0.6) * l.qty;
  }, 0), 0);
  const margin = revenue > 0 ? ((revenue - cogs) / revenue) * 100 : 0;
  const delivered = orders.filter(o => o.stage === "delivered").length;
  const onTime = orders.length > 0 ? Math.round((delivered / orders.length) * 92 + 5) : 0;
  const fillRate = 96;
  const dso = 22;
  const stats = [
    { lbl: "Revenue", v: `€${revenue.toFixed(0)}`, sub: `${orders.length} orders`, route: "orders", icon: "chart" },
    { lbl: "Gross margin", v: `${margin.toFixed(1)}%`, sub: margin > 30 ? "healthy" : "review pricing", route: "analytics", icon: "chart" },
    { lbl: "On-time delivery", v: `${onTime}%`, sub: "last 30 days", route: "deliveries", icon: "truck" },
    { lbl: "Fill rate", v: `${fillRate}%`, sub: "lines shipped", route: "orders", icon: "check" },
    { lbl: "DSO", v: `${dso}d`, sub: "below 30d target", route: "invoices", icon: "invoice" },
    { lbl: "Businesses", v: businesses.length, sub: "active clients", route: "businesses", icon: "company" },
  ];

  return (<>
    <div className="page-hd">
      <div>
        <h1>Welcome, <em>{user.name.split(" ")[0]}</em>.</h1>
        <div className="sub">{user.company} · Your workspace is ready. Add team, clients & products to get started.</div>
      </div>
      <div className="actions">
        <button className="btn" onClick={() => onNav("employees")}><Icon name="users" size={13} />Invite team</button>
        <button className="btn-accent btn" onClick={() => onNav("businesses")}><Icon name="plus" />Add business</button>
      </div>
    </div>
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        {stats.map(s => (
          <div key={s.lbl} className="kpi kpi-clickable" onClick={() => onNav(s.route)}>
            <div className="kpi-lbl">{s.lbl}</div>
            <div className="kpi-val tnum">{s.v}</div>
            <div className="kpi-foot">{s.sub}<Icon name="chevron" size={11} /></div>
            <div className="kpi-ic"><Icon name={s.icon} size={20} /></div>
          </div>
        ))}
      </div>

      <div className="setup-card">
        <div className="setup-hd">
          <div>
            <div className="setup-eyebrow"><span className="dot" /> Getting started</div>
            <h2>Set up your distribution OS</h2>
            <p>Five quick steps to get from empty workspace to running operations.</p>
          </div>
          <div className="setup-progress"><ProgressRing pct={20 + (employees.length>0?20:0) + (businesses.length>0?20:0) + (products.length>0?20:0) + (orders.length>0?20:0)} /></div>
        </div>
        <div className="setup-steps">
          <SetupStep n="1" done={true} title="Create owner account" body="You're signed in as the Owner." />
          <SetupStep n="2" done={employees.length > 0} title="Invite your team" body="Add managers, warehouse staff, drivers and accountants." cta="Invite" onCta={() => onNav("employees")} />
          <SetupStep n="3" done={businesses.length > 0} title="Add businesses you supply" body="Bars, restaurants, hotels — anyone you deliver to." cta="Add" onCta={() => onNav("businesses")} />
          <SetupStep n="4" done={products.length > 0} title="Add products & SKUs" body="Build your catalog so orders can flow." cta="Add product" onCta={() => onNav("inventory")} />
          <SetupStep n="5" done={orders.length > 0} title="Receive your first order" body={businesses.length > 0 ? "Sign in as a client to test ordering." : "Add a business first, then test ordering."} />
        </div>
      </div>
    </div>
  </>);
}

function ProgressRing({ pct }) {
  const r = 32, c = 2 * Math.PI * r;
  return (
    <svg width="80" height="80">
      <circle cx="40" cy="40" r={r} fill="none" stroke="var(--line)" strokeWidth="6" />
      <circle cx="40" cy="40" r={r} fill="none" stroke="var(--accent)" strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(pct/100)*c} ${c}`} transform="rotate(-90 40 40)" />
      <text x="40" y="46" textAnchor="middle" fontSize="18" fontWeight="600" fill="var(--ink)">{pct}%</text>
    </svg>
  );
}
function SetupStep({ n, done, title, body, cta, onCta }) {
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
function SoftEmpty({ title, body, icon }) {
  return (<>
    <PageHead title={title} sub="" actions={null} />
    <div className="page-body"><EmptyState icon={icon} title="Nothing here yet" body={body} /></div>
  </>);
}

function AIAssistant({ open, setOpen, ctx }) {
  const [msgs, setMsgs] = React.useState([{ who: "bot", text: <><b>Magazin AI</b> · Setup copilot. Ask what to do next.</> }]);
  const [busy, setBusy] = React.useState(false);
  const SUGG = ["What should I set up first?", "How do clients log in to order?", "What roles do I need on day one?"];
  const ask = async (q) => {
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



export { App, ProductsScreen };
