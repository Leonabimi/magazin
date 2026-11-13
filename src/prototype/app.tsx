// app.tsx — Login (Owner or Client) → workspace or client portal

import * as React from 'react'
import { useScrollTopOn } from './use-scroll-top.ts'
import api from '../api.ts'
import type { Order } from '../api.ts'
import { ROLE_OPTIONS, SEED_CLIENTS, SEED_EMPLOYEES, SEED_INVOICES, SEED_ORDERS, SEED_PRODUCTS, applyOrderTransition } from './data.tsx'
import { ActivityFeedDrawer, CommandPalette, WeeklyRecap } from './improvements.tsx'
import { LoginScreen } from './screens/login.tsx'
import { OrderDetail } from './screens/order-detail.tsx'
import { ChangePasswordModal } from './screens/account.tsx'
import { DeliveryDay, OrderCards } from './screens/order-cards.tsx'
import { atRiskShops } from './insights.ts'
import { StandingOrdersList } from './screens/standing.tsx'
import { delta, displayName, eur, eur0, fmtDate, hm, initials, int, lastDays, matches, pct1, sevTone } from './format.ts'
import { BrandMark, EmptyState, FilterChips, NavScrim, PageHead, SearchBox, TabBar } from './screens/shared.tsx'
import { TweakButton, TweakColor, TweakRadio, TweakSection, TweakToggle, TweaksPanel } from './tweaks-panel.tsx'
import { useTweaks } from './use-tweaks.ts'
import { Avatar, Icon, Pill } from './ui.tsx'
import { claude, current, mzApp, registerCommandPalette, toast } from './runtime.ts'
import { DEMO_ACCOUNTS, DEMO_MODE, DEMO_PASSWORD, cacheGet, cachePut, clearLinkFromUrl, clearSession, linkFromUrl, loadSession, saveSession, sessionUser } from './session.ts'
import type { SessionUser } from './session.ts'
import { modKey } from '../platform.ts'
import { setCountryFrom, standardVat } from './country.ts'
import { grossMargin, lineNet, marginHealth, orderNet, soldLines } from './margin.ts'
import { monthYear } from './format.ts'
import { t as tr, tActor, tChannel, tMsg, tn } from '../i18n.ts'
import { announce, askForNotifications, needsMe, setBadge, startLivePolling } from './live.ts'
import { lazyScreen, preload } from './lazy.ts'
import { loadFeatures, useFeatures } from './features.ts'
import { DeletionBanner, SubscriptionBanner } from './app-chrome.tsx'
import { forgetPush, setupPush, useOrderFromPush } from '../native-push.ts'

// Each portal and owner screen loads on first use (see lazy.ts).
const ClientPortal = lazyScreen(() => import('./screens/client-portal.tsx'), 'ClientPortal')
const EmployeeShell = lazyScreen(() => import('./screens/employee-shell.tsx'), 'EmployeeShell')
const AnalyticsScreen = lazyScreen(() => import('./screens/analytics.tsx'), 'AnalyticsScreen')
const BusinessesScreen = lazyScreen(() => import('./screens/businesses.tsx'), 'BusinessesScreen')
const DeliveriesScreen = lazyScreen(() => import('./screens/deliveries.tsx'), 'DeliveriesScreen')
const DemoTour = lazyScreen(() => import('./screens/demo-tour.tsx'), 'DemoTour')
const EmployeesScreen = lazyScreen(() => import('./screens/employees.tsx'), 'EmployeesScreen')
const InvoicesScreen = lazyScreen(() => import('./screens/invoices.tsx'), 'InvoicesScreen')
const PermissionsScreen = lazyScreen(() => import('./screens/permissions.tsx'), 'PermissionsScreen')
const ProductsScreen = lazyScreen(() => import('./screens/products.tsx'), 'ProductsScreen')
const NewOrderModal = lazyScreen(() => import('./screens/new-order.tsx'), 'NewOrderModal')
const PromotionsScreen = lazyScreen(() => import('./screens/promotions.tsx'), 'PromotionsScreen')
const ReturnsScreen = lazyScreen(() => import('./screens/returns.tsx'), 'ReturnsScreen')
const VansScreen = lazyScreen(() => import('./screens/van.tsx'), 'VansScreen')
const AuditLogScreen = lazyScreen(() => import('./screens/audit.tsx'), 'AuditLogScreen')
const SetPasswordScreen = lazyScreen(() => import('./screens/set-password.tsx'), 'SetPasswordScreen')
const PlatformScreen = lazyScreen(() => import('./screens/platform.tsx'), 'PlatformScreen')
const TermsGate = lazyScreen(() => import('./screens/terms-gate.tsx'), 'TermsGate')
const WorkspaceSettingsScreen = lazyScreen(() => import('./screens/settings.tsx'), 'WorkspaceSettingsScreen')
const OWNER_SCREENS = [AnalyticsScreen, BusinessesScreen, DeliveriesScreen, EmployeesScreen, InvoicesScreen, PermissionsScreen, ProductsScreen, AuditLogScreen, WorkspaceSettingsScreen]

const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
  "dark": false,
  "density": "regular",
  "accent": "#2563EB",
  "sidebar": "wide",
  "showAI": true
}/*EDITMODE-END*/;

// Shown for the moment it takes to restore a saved session.
function BootSplash() {
  return (
    <div className="boot-splash" role="status" aria-label={tr("Loading Magazin")}>
      <BrandMark size={52} />
      <div className="boot-word">{tr("Magazin")}</div>
      <div className="boot-bar"><span /></div>
    </div>
  );
}

function App() {
  const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
  // A saved session opens straight into the workspace with the last-synced
  // data; GET /me then confirms the token in the background.
  const [restored] = React.useState(loadSession);
  const [user, setUserState] = React.useState<SessionUser | null>(restored);
  const [booting, setBooting] = React.useState(() => !restored && !!api.token);
  const cached = <T,>(kind: string, fallback: T): T => restored ? (cacheGet<T>(restored.email, kind) ?? ([] as T)) : fallback;
  const [route, setRoute] = React.useState("dashboard");
  const { vanSales } = useFeatures();
  const [link, setLink] = React.useState(linkFromUrl);
  useScrollTopOn(route);
  const [navOpen, setNavOpen] = React.useState(false);
  const [pwOpen, setPwOpen] = React.useState(false);
  const go = (id: string) => { setRoute(id); setNavOpen(false); };
  const [employees, setEmployees] = React.useState(() => cached("employees", SEED_EMPLOYEES || []));
  const [businesses, setBusinesses] = React.useState(() => cached("businesses", SEED_CLIENTS || []));
  const [products, setProducts] = React.useState(() => cached("products", SEED_PRODUCTS || []));
  // Seed orders (offline demo) and API orders (live) share the fields the screens read.
  const [orders, setOrders] = React.useState<Array<Order | (typeof SEED_ORDERS)[number]>>(() => cached("orders", SEED_ORDERS));
  const [invoices, setInvoices] = React.useState<unknown[]>(() => cached("invoices", SEED_INVOICES));

  // Signing in swaps the demo seed data for this user's cached (or empty) data.
  const setUser = React.useCallback((u) => {
    if (u?.live) {
      setEmployees(cacheGet(u.email, "employees") ?? []);
      setBusinesses(cacheGet(u.email, "businesses") ?? []);
      setProducts(cacheGet(u.email, "products") ?? []);
      setOrders(cacheGet(u.email, "orders") ?? []);
      setInvoices(cacheGet(u.email, "invoices") ?? []);
    }
    saveSession(u);
    setUserState(u);
  }, []);

  React.useEffect(() => {
    if (!api.token) return;
    let alive = true;
    sessionUser()
      .then(u => { if (alive) { saveSession(u); setUserState(u); } })
      .catch(ex => {
        if (!alive) return;
        // Revoked/expired token → back to sign-in. Offline → keep the saved session.
        if (ex?.status === 401 || ex?.status === 403) { api.logout(); clearSession(); setUserState(null); }
      })
      .finally(() => { if (alive) setBooting(false); });
    return () => { alive = false; };
  }, []);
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
  const ordersRef = React.useRef(orders);
  React.useEffect(() => { ordersRef.current = orders; });
  const reload = React.useCallback(async () => {
    if (!live) return;
    const ROLE_COLOR = { manager: ROLE_OPTIONS?.[0]?.color, finance: ROLE_OPTIONS?.[1]?.color, warehouse: ROLE_OPTIONS?.[2]?.color, driver: ROLE_OPTIONS?.[3]?.color };
    const fmtJoined = (iso: string | null | undefined) => {
      if (!iso) return "";
      const d = new Date(iso);
      return isNaN(d.getTime()) ? "" : monthYear(d);
    };
    // Each fresh list is shown and also saved on the device for offline opens.
    const keep = <T,>(kind: string, set: (v: T) => void) => (v: T) => { cachePut(user.email, kind, v); set(v); };
    let fresh: Order[] | null = null;
    await Promise.all([
      loadFeatures().catch(() => {}),
      // Drivers have no inv.view grant; /products would 403 for them.
      (user.type === "owner" || user.permissions?.includes("inv.view")
        ? api.products().then(keep("products", setProducts)).catch(() => {})
        : Promise.resolve()),
      api.businesses().then(keep("businesses", setBusinesses)).catch(() => {}),
      // Only what changed since the last reload (see api.syncOrders).
      api.syncOrders(live && ordersRef.current.every(o => "apiId" in o) ? ordersRef.current as Order[] : null)
        .then(o => { fresh = o; if (o !== ordersRef.current) keep("orders", setOrders)(o); }).catch(() => {}),
      (user.type === "client" ? Promise.resolve() :
        api.team().then(rows => keep("employees", setEmployees)(
          rows.filter(m => m.member_type === "employee" && m.status !== "disabled").map(m => ({
            id: m.id, userId: m.user_id, name: m.name, email: m.email, role: m.role_key, status: m.status,
            phone: m.phone || "", joined: fmtJoined(m.joined_at || m.invited_at), zones: m.zones || [],
            color: ROLE_COLOR[m.role_key] || ROLE_OPTIONS?.[0]?.color,
          }))
        )).catch(() => {})),
      // Only the owner has an Invoices screen + the fin.view grant; staff roles
      // (warehouse/driver) would 403 on /invoices.
      (user.type === "owner"
        ? api.invoices().then(keep("invoices", setInvoices)).catch(() => {})
        : Promise.resolve()),
    ]);
    return fresh;
  }, [live, user]);

  // Keep an open app current (GET /pulse every 30 s) and announce new work for
  // this person: toast, system notification in the background, icon badge.
  React.useEffect(() => {
    if (!live) return;
    askForNotifications();
    return startLivePolling(async () => {
      const before = ordersRef.current;
      const after = await reload();
      if (after) announce(user, before, after);
    });
  }, [live, reload, user]);
  // Notifications with the app closed (phone app, when the server has push keys).
  React.useEffect(() => { if (live) setupPush(user); }, [live, user]);
  // A tapped notification on the owner's phone: go to Orders, which opens it.
  React.useEffect(() => {
    const toOrders = () => setRoute("orders");
    window.addEventListener("mz:open-order", toOrders);
    return () => window.removeEventListener("mz:open-order", toOrders);
  }, []);
  const waiting = needsMe(user, orders).length;
  React.useEffect(() => { setBadge(live ? waiting : 0); }, [live, waiting]);

  // Back from the background (phone app or a long-hidden tab) → pull fresh data.
  React.useEffect(() => {
    if (!live) return;
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 60000) { reload(); setupPush(user); }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [live, reload, user]);

  React.useEffect(() => {
    mzApp.current = { get live() { return live; }, reload, user };
    setCountryFrom(user);
    if (live) reload();
    return () => { if (mzApp.current && mzApp.current.reload === reload) delete mzApp.current; };
  }, [live, reload, user]);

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

  // Fetch this person's screens in the background, so they open instantly
  // and the installed web app has them offline.
  const userType = user?.type;
  React.useEffect(() => {
    if (userType === "client") preload(ClientPortal);
    else if (userType === "staff") preload(EmployeeShell);
    else if (userType) preload(...OWNER_SCREENS);
  }, [userType]);
  React.useEffect(() => { current.CLIENTS = businesses; current.PRODUCTS = products; current.ORDERS = orders; }, [businesses, products, orders]);

  // Guided demo — flags the session so <DemoTour> overlays the owner workspace.
  // Demo builds sign in as the demo owner (live if reachable); production
  // builds use the built-in sample data and never sign in to the server.
  const startDemo = React.useCallback(async () => {
    setRoute("dashboard");
    const sample = () => setUser({ type: "owner", tour: true, email: DEMO_ACCOUNTS.owner[0].email, name: DEMO_ACCOUNTS.owner[0].name, company: "Dardania Pije sh.p.k." });
    if (!DEMO_MODE) { sample(); return; }
    try {
      const { email } = DEMO_ACCOUNTS.owner[0];
      await api.login(email, DEMO_PASSWORD, "owner");
      const me = await api.me();
      setUser({ type: "owner", live: true, tour: true, email,
                name: me.user?.name || DEMO_ACCOUNTS.owner[0].name, company: me.workspace?.name || "Dardania Pije sh.p.k.",
                permissions: me.permissions || [] });
    } catch {
      sample();
    }
  }, [setUser]);

  // Sign-out forgets the token and this user's data, then returns to sign-in.
  function signOut() {
    api.logout(forgetPush());   // forgetPush reads the session token before logout() clears it
    clearSession();
    setEmployees(SEED_EMPLOYEES || []); setBusinesses(SEED_CLIENTS || []); setProducts(SEED_PRODUCTS || []);
    setOrders(SEED_ORDERS); setInvoices(SEED_INVOICES); setRoute("dashboard");
    setUser(null);
  }

  // The server ended this session (see api.request) — sign out once, and say why.
  React.useEffect(() => {
    const onEnded = (e: Event) => {
      if (!api.token) return;
      const d = (e as CustomEvent<string | { message: string; kind: "ok" | "danger" }>).detail;
      const msg = typeof d === "string" ? d : d?.message;
      toast(tr(msg || "Your session ended — sign in again"), { kind: typeof d === "object" && d?.kind ? d.kind : "danger" });
      signOut();
    };
    window.addEventListener("mz:session-ended", onEnded);
    return () => window.removeEventListener("mz:session-ended", onEnded);
  });
  // The Owner asked for the workspace to be deleted, or kept it after all (DeletionBanner).
  React.useEffect(() => {
    const onDeletion = (e: Event) => { if (user) setUser({ ...user, deletion: (e as CustomEvent<{ on: string } | null>).detail }); };
    window.addEventListener("mz:deletion", onDeletion);
    return () => window.removeEventListener("mz:deletion", onDeletion);
  });

  // A link from an email (?link=…): set a password, then sign in as that person.
  if (link) {
    const leave = () => { clearLinkFromUrl(); setLink(null); };
    return (
      <React.Suspense fallback={<BootSplash />}>
        <SetPasswordScreen token={link} onCancel={leave} onDone={u => { leave(); setUser(u); }} />
      </React.Suspense>
    );
  }

  if (booting && !user) return <BootSplash />;

  if (!user) {
    return (<>
      <LoginScreen onLogin={setUser} onDemo={startDemo} businesses={businesses} employees={employees} />
      <TweaksPanel>
        <TweakSection label={tr("Appearance")} />
        <TweakToggle label={tr("Dark mode")} value={t.dark} onChange={v => setTweak("dark", v)} />
        <TweakColor  label={tr("Accent")} value={t.accent} options={["#B8541C","#2E5BB8","#2F7A3D","#6E3FB8"]} onChange={v => setTweak("accent", v)} />
      </TweaksPanel>
    </>);
  }

  if (user.type === "staff") {
    return (<>
      <SubscriptionBanner billing={user.billing} owner={false} />
      <React.Suspense fallback={<BootSplash />}>
        <EmployeeShell user={user} orders={orders} setOrders={setOrders} products={products} setProducts={setProducts} businesses={businesses} onSignOut={signOut} />
      </React.Suspense>
      <TweaksPanel>
        <TweakSection label={tr("Appearance")} />
        <TweakToggle label={tr("Dark mode")} value={t.dark} onChange={v => setTweak("dark", v)} />
        <TweakColor  label={tr("Accent")} value={t.accent} options={["#B8541C","#2E5BB8","#2F7A3D","#6E3FB8"]} onChange={v => setTweak("accent", v)} />
        <TweakButton label={tr("Sign out")} onClick={signOut} />
      </TweaksPanel>
    </>);
  }

  if (user.type === "client") {
    return (<>
      <SubscriptionBanner billing={user.billing} owner={false} />
      <React.Suspense fallback={<BootSplash />}>
        <ClientPortal
          user={user}
          businesses={businesses}
          setBusinesses={setBusinesses}
          products={products}
          setProducts={setProducts}
          orders={orders}
          setOrders={setOrders}
          onSignOut={signOut}
        />
      </React.Suspense>
      <TweaksPanel>
        <TweakSection label={tr("Appearance")} />
        <TweakToggle label={tr("Dark mode")} value={t.dark} onChange={v => setTweak("dark", v)} />
        <TweakColor  label={tr("Accent")} value={t.accent} options={["#B8541C","#2E5BB8","#2F7A3D","#6E3FB8"]} onChange={v => setTweak("accent", v)} />
        <TweakButton label={tr("Sign out")} onClick={signOut} />
      </TweaksPanel>
    </>);
  }

  const NAV = [
    { id: "dashboard", label: tr("Dashboard"),  icon: "grid" },
    { id: "businesses",label: tr("Businesses"), icon: "company", badge: businesses.length || null },
    { id: "employees", label: tr("Team"),       icon: "users", badge: employees.length || null },
    { id: "inventory", label: tr("Products"),   icon: "boxes", badge: products.length || null },
    { id: "orders",    label: tr("Orders"),     icon: "cart", badge: orders.length || null },
    { id: "promotions", label: tr("Promotions"), icon: "tag" },
    { id: "deliveries",label: tr("Dispatch"),   icon: "truck" },
    { id: "returns",   label: tr("Returns"),    icon: "return" },
    ...(vanSales ? [{ id: "vans", label: tr("Vans"), icon: "truck" }] : []),
    { id: "invoices",  label: tr("Invoices"),   icon: "invoice" },
    { id: "analytics", label: tr("Analytics"),  icon: "chart" },
  ];
  const NAV2 = [
    { id: "permissions", label: tr("Roles & permissions"), icon: "lock" },
    { id: "audit",       label: tr("Audit log"),           icon: "history" },
    { id: "settings",    label: tr("Workspace settings"),  icon: "settings" },
    // Whoever runs this server (OPERATOR_EMAILS): errors, clients and billing.
    ...(user.operator ? [{ id: "platform", label: tr("Platform"), icon: "layers" }] : []),
  ];
  const routeLabel = ([...NAV, ...NAV2].find(n => n.id === route))?.label || "Dashboard";

  return (
    <div className="shell" data-sidebar={t.sidebar} data-nav={navOpen ? "open" : undefined}>
      <aside className="sidebar">
        <div className="sb-brand">
          <BrandMark size={30} />
          <div className="sb-name">{tr("Magazin")}</div>
        </div>

        <div className="sb-org">
          <div className="av">{initials(user.company)}</div>
          <div className="sb-org-meta">
            <b>{user.company}</b>
            <small>{tr("Owner workspace")}</small>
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
          <div className="sb-section">{tr("Owner")}</div>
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
            <small>{tr("Owner · Super admin")}</small>
          </div>
          {live && <button className="iconbtn" onClick={() => { setPwOpen(true); setNavOpen(false); }} aria-label={tr("Change password")} title={tr("Change password")}><Icon name="lock" size={13} /></button>}
          <button className="iconbtn" onClick={signOut} aria-label={tr("Sign out")} title={tr("Sign out")}><Icon name="return" size={13} /></button>
        </div>
      </aside>

      <main className="main">
        <div className="topbar">
          <button className="iconbtn topbar-menu" onClick={() => setNavOpen(true)} aria-label={tr("Open menu")}><Icon name="menu" size={18} /></button>
          <div className="crumb">
            <Icon name="company" size={13} />
            <span>{user.company}</span>
            <span className="sep">/</span>
            <b>{routeLabel}</b>
          </div>
          <div className="topbar-spacer" />
          <div className="search" onClick={() => setCmdOpen(true)} role="button" title={tr("Search ({key})", { key: `${modKey()}K` })}>
            <Icon name="search" size={13} />
            <input placeholder={tr("Search orders, businesses, SKUs…")} readOnly style={{ cursor: "pointer" }} />
            <span className="kbd">{modKey()}K</span>
          </div>
          <button className="iconbtn" onClick={() => setRecapOpen(true)} title={tr("Weekly recap")} aria-label={tr("Weekly recap")}><Icon name="chart" size={14} /></button>
          <button className="iconbtn" onClick={() => setActOpen(true)} title={tr("Activity feed")} aria-label={tr("Activity feed")}><Icon name="history" size={14} /></button>
          <button className="iconbtn" onClick={() => setAiOpen(true)} title={tr("Assistant")} aria-label={tr("Assistant")}><Icon name="sparkle" size={14} /></button>
        </div>

        <div className="page">
          <SubscriptionBanner billing={live ? user.billing : null} owner onOpen={() => go("settings")} />
          <DeletionBanner deletion={live ? user.deletion : null} />
          <React.Suspense fallback={<div className="page-loading" aria-busy="true" />}>
          {route === "dashboard"  && <OwnerDashboard isLive={live} user={user} businesses={businesses} employees={employees} products={products} orders={orders} invoices={invoices} onNav={setRoute} />}
          {route === "businesses" && <BusinessesScreen businesses={businesses} setBusinesses={setBusinesses} products={products} />}
          {route === "employees"  && <EmployeesScreen employees={employees} setEmployees={setEmployees} businesses={businesses} />}
          {route === "promotions" && <PromotionsScreen products={products} live={live} />}
          {route === "inventory"  && <ProductsScreen products={products} setProducts={setProducts} open={addProdOpen} setOpen={setAddProdOpen} />}
          {route === "orders"     && <SupplierOrdersScreen orders={orders} setOrders={setOrders} products={products} setProducts={setProducts} businesses={businesses} invoices={invoices} />}
          {route === "returns"    && <ReturnsScreen canCheck />}
          {route === "vans" && vanSales && <VansScreen products={products} canLoad canCheck />}
          {route === "deliveries" && <DeliveriesScreen orders={orders} setOrders={setOrders} employees={employees} businesses={businesses} />}
          {route === "invoices"   && <InvoicesScreen orders={orders} setOrders={setOrders} invoices={invoices} live={live} onRefresh={reload} />}
          {route === "analytics"  && <AnalyticsScreen orders={orders} products={products} businesses={businesses} />}
          {route === "permissions" && <PermissionsScreen onNav={setRoute} />}
          {route === "audit" && <AuditLogScreen />}
          {route === "platform" && user.operator && <PlatformScreen />}
          {route === "settings" && <WorkspaceSettingsScreen live={live} onSaved={w => setUser({ ...user, company: w.name, companyAddress: w.address || "", country: w.country, vatRates: w.vatRates, standardVat: w.standardVat, taxIdLabel: w.taxIdLabel })} />}
          </React.Suspense>
        </div>
      </main>
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
      {/* The Owner accepts the Terms and Privacy Policy once for the company (routes/legal.ts). */}
      {live && user.terms && !user.terms.accepted && (
        <React.Suspense fallback={null}>
          <TermsGate version={user.terms.version} company={user.company} onAccepted={terms => setUser({ ...user, terms })} />
        </React.Suspense>
      )}
      <NavScrim open={navOpen} onClose={() => setNavOpen(false)} />
      <TabBar
        items={["dashboard", "orders", "deliveries", "inventory", "businesses"].map(id => NAV.find(n => n.id === id)).map(n => ({ ...n, short: n.id === "dashboard" ? tr("Home") : n.label, badge: n.id === "orders" ? orders.filter(o => o.stage === "pending").length || null : null }))}
        badges={["orders"]} active={route} onSelect={go} onMore={() => setNavOpen(true)} max={4} />

      {/* Canned replies unless the host provides window.claude — demo builds only. */}
      {t.showAI && (DEMO_MODE || window.claude) && <AIAssistant open={aiOpen} setOpen={setAiOpen} ctx={{ employees, businesses, products, orders, company: user.company }} />}
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} businesses={businesses} products={products} orders={orders} employees={employees} onNavigate={setRoute} />
      <ActivityFeedDrawer open={actOpen} onClose={() => setActOpen(false)} />
      <WeeklyRecap open={recapOpen} onClose={() => setRecapOpen(false)} businesses={businesses} products={products} orders={orders} />

      <React.Suspense fallback={null}>
        {user.tour && (
          <DemoTour
            route={route}
            setRoute={setRoute}
            onExit={signOut}
            onEnter={() => setUserState(u => ({ ...u, tour: false }))}
          />
        )}
      </React.Suspense>

      <TweaksPanel>
        <TweakSection label={tr("Appearance")} />
        <TweakToggle label={tr("Dark mode")} value={t.dark} onChange={v => setTweak("dark", v)} />
        <TweakRadio  label={tr("Density")} value={t.density} options={["compact","regular","comfy"]} onChange={v => setTweak("density", v)} />
        <TweakColor  label={tr("Accent")} value={t.accent} options={["#B8541C","#2E5BB8","#2F7A3D","#6E3FB8"]} onChange={v => setTweak("accent", v)} />
        <TweakRadio  label={tr("Sidebar")} value={t.sidebar} options={["wide","narrow"]} onChange={v => setTweak("sidebar", v)} />
        <TweakSection label={tr("Workspace")} />
        <TweakToggle label={tr("AI assistant")} value={t.showAI} onChange={v => setTweak("showAI", v)} />
        <TweakButton label={tr("Sign out")} onClick={signOut} />
      </TweaksPanel>
    </div>
  );
}

const SAVED_VIEWS = [
  { id: "all", label: tr("All"), fn: () => true },
  { id: "pending", label: tr("Awaiting approval"), fn: o => o.stage === "pending" },
  { id: "high", label: tr("High priority"), fn: o => o.priority === "High" },
  { id: "in-flight", label: tr("In flight"), fn: o => ["approved","picking","delivery"].includes(o.stage) },
  { id: "delivered", label: tr("Delivered"), fn: o => o.stage === "delivered" },
];

const NEXT_ACTION = { pending: tr("Approve"), approved: tr("Generate invoice"), picking: tr("Mark picked"), delivery: tr("Confirm delivery") };
const STAGE_ORDER = ["pending", "approved", "picking", "delivery", "delivered"];
const STAGE_NAME = { pending: tr("Pending"), approved: tr("Approved"), picking: tr("Picking"), delivery: tr("Out for delivery"), delivered: tr("Delivered"), cancelled: tr("Cancelled") };
function StageDots({ stage }: { stage: string }) {
  if (stage === "cancelled") return <Pill kind="danger">{tr("Cancelled")}</Pill>;
  const idx = STAGE_ORDER.indexOf(stage);
  return (
    <span className="stage-dots" title={STAGE_NAME[stage]}>
      <span className="stage-dots-row" aria-hidden="true">{STAGE_ORDER.map((s, i) => <i key={s} className={i < idx ? "done" : i === idx ? "now" : ""} />)}</span>
      <span className="stage-dots-lbl">{STAGE_NAME[stage]}</span>
    </span>
  );
}

function SupplierOrdersScreen({ orders, setOrders, products, setProducts, businesses = [], invoices = [] }) {
  const [view, setView] = React.useState("all");
  const [q, setQ] = React.useState("");
  const [biz, setBiz] = React.useState("all");
  const [sel, setSel] = React.useState(new Set());
  const [openOrder, setOpenOrder] = React.useState(null);
  const [newOpen, setNewOpen] = React.useState(false);
  const [editing, setEditing] = React.useState(null);
  useOrderFromPush(orders, setOpenOrder);
  const fn = SAVED_VIEWS.find(v => v.id === view)?.fn || (() => true);
  const visible = orders.filter(fn);

  // Keep the open drawer in sync with refreshed order data after a mutation.
  const openLive = openOrder ? (orders.find(o => o.id === openOrder.id) || null) : null;

  const advance = async (id, proof?) => {
    if (mzApp.current?.live) {
      const order = orders.find(o => o.id === id);
      if (!order) return;
      try { await api.advanceOrder(order, proof); await mzApp.current.reload(); toast(tr("{code} moved to the next step", { code: order.id }), { kind: "ok" }); }
      catch (ex) { toast(tr(ex.message || "Could not move the order on"), { kind: "danger" }); }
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
      try {
        const r = await api.cancel(order.apiId, "cancelled by owner"); await mzApp.current.reload();
        // What was already paid becomes the shop's credit (backend/src/shop-credit.ts).
        toast(r?.credited > 0 ? tr("{code} cancelled — {amount} paid goes to the shop's credit", { code: order.id, amount: eur(r.credited) }) : tr("{code} cancelled", { code: order.id }), { kind: "warn" });
      }
      catch (ex) { toast(tr(ex.message || "Could not cancel the order"), { kind: "danger" }); }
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
      tn(advanceable.length, "1 order moved on", "{n} orders moved on") +
      (skipped ? ` · ${tr("{n} skipped (already closed)", { n: skipped })}` : ""),
      { kind: advanceable.length ? "ok" : "info" }
    );
    setSel(new Set());
  };

  const newOrder = mzApp.current?.live ? <button className="btn-accent btn" onClick={() => setNewOpen(true)}><Icon name="plus" size={13} />{tr("New order")}</button> : null;
  const newModal = (newOpen || editing) && <React.Suspense fallback={null}><NewOrderModal products={products} businesses={businesses} editing={editing} onClose={() => { setNewOpen(false); setEditing(null); }} /></React.Suspense>;
  if (orders.length === 0) return <>{newModal}<SoftEmpty title={tr("Orders")} body={tr("When a client places an order from the portal it'll appear here.")} icon="cart" />{newOrder && <div className="page-body">{newOrder}</div>}</>;

  const ql = q.trim().toLowerCase();
  const bizNames = [...new Set<string>(orders.map(o => o.client.name))].sort((x, y) => x.localeCompare(y));
  const rows = visible
    .filter(o => biz === "all" || o.client.name === biz)
    .filter(o => matches(ql, o.id, o.client.name, o.client.city))
    .slice().reverse();
  const openRows = rows.filter(o => o.stage !== "delivered" && o.stage !== "cancelled");
  const pendingCount = orders.filter(o => o.stage === "pending").length;

  return (<>
    {newModal}
    <PageHead title={tr("Orders")} sub={`${tr("{n} total", { n: orders.length })} · ${tr("{n} awaiting approval", { n: pendingCount })}`} actions={newOrder} />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div className="fbar" style={{ marginBottom: 0 }}>
        <SearchBox value={q} onChange={setQ} placeholder={tr("Search order, business or city")} width={260} />
        <label className="fselect"><span>{tr("Business")}</span>
          <select value={biz} onChange={e => setBiz(e.target.value)}>
            <option value="all">{tr("All businesses")}</option>
            {bizNames.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>
      <FilterChips label={tr("Order views")} options={SAVED_VIEWS.map(v => ({ id: v.id, label: v.label, count: orders.filter(v.fn).length }))} value={view} onChange={(v) => { setView(v); setSel(new Set()); }} />
      {mzApp.current?.live && view === "all" && !q && biz === "all" && <StandingOrdersList showShop key={orders.length} />}
      {rows.length === 0 ? (
        <div className="fempty">{tr("No orders match.")} <button type="button" className="linkbtn" onClick={() => { setView("all"); setQ(""); setBiz("all"); }}>{tr("Clear filters")}</button></div>
      ) : (
        <>
        <OrderCards orders={rows} onOpen={setOpenOrder} showStage
          actionLabel={o => o.stage === "delivered" || o.stage === "cancelled" ? "" : NEXT_ACTION[o.stage]}
          onAction={o => advance(o.id)} />
        <div className="card only-wide" style={{ overflow: "hidden" }}>
          <table className="emp-table ord-table">
            <thead><tr>
              <th style={{ width: 36 }}><label className="row-check"><input type="checkbox" aria-label={tr("Select all open orders")} checked={openRows.length > 0 && openRows.every(o => sel.has(o.id))} onChange={e => setSel(e.target.checked ? new Set(openRows.map(o => o.id)) : new Set())} /></label></th>
              <th>{tr("Order")}</th><th>{tr("Business")}</th><th>{tr("Placed")}</th><th className="num">{tr("Items")}</th><th className="num">{tr("Total")}</th><th>{tr("Stage")}</th><th style={{ width: 170 }}></th>
            </tr></thead>
            <tbody>{rows.map(o => {
              const closed = o.stage === "delivered" || o.stage === "cancelled";
              return (
                <tr key={o.id} className="emp-row" onClick={() => setOpenOrder(o)}>
                  <td onClick={e => e.stopPropagation()}>{!closed && <label className="row-check"><input type="checkbox" aria-label={tr("Select {code}", { code: o.id })} checked={sel.has(o.id)} onChange={e => { const n = new Set(sel); if (e.target.checked) n.add(o.id); else n.delete(o.id); setSel(n); }} /></label>}</td>
                  <td><b className="mono">{o.id}</b><div className="prod-sub">{o.standingOrderId ? tr("Standing order") : tChannel(o.channel)}{o.priority === "High" ? ` · ${tr("High priority")}` : ""}</div></td>
                  <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={28} /><div><div style={{ fontWeight: 500 }}>{o.client.name}</div><div className="prod-sub">{o.client.city}</div></div></div></td>
                  <td style={{ color: "var(--ink-2)" }}>{o.placed}<div className="prod-sub"><DeliveryDay order={o} /></div></td>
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
        </>
      )}
      {sel.size > 0 && (
        <div className="bulk-bar">
          <span className="count">{tr("{n} selected", { n: sel.size })}</span>
          <button className="btn btn-sm" onClick={bulkAdvance}><Icon name="check" size={11} />{tr("Move to next step")}</button>
          <button className="btn btn-sm" onClick={() => setSel(new Set())}>{tr("Clear")}</button>
        </div>
      )}
    </div>
    {openLive && (
      <OrderDetail
        order={openLive}
        role="manager"
        products={products}
        businesses={businesses}
        invoices={invoices}
        onClose={() => setOpenOrder(null)}
        onAdvance={(id, proof) => advance(id, proof)}
        onCancel={["pending", "approved", "picking"].includes(openLive.stage) ? (() => cancel(openLive.id)) : null}
        onEdit={mzApp.current?.live ? setEditing : null}
      />
    )}
  </>);
}

function OwnerDashboard({ user, businesses, employees, products, orders, invoices = [], isLive = false, onNav }) {
  // Everything below is computed from live data; tone turns amber/red when it needs action.
  const [now] = React.useState(() => Date.now());
  const DAY = 86400000;
  const live = orders.filter(o => o.stage !== "cancelled");
  const placedTs = (o) => o.placedAt ? new Date(o.placedAt).getTime() : null;
  const last30 = live.filter(o => placedTs(o) != null && now - placedTs(o) < 30 * DAY);
  const prev30 = live.filter(o => placedTs(o) != null && now - placedTs(o) >= 30 * DAY && now - placedTs(o) < 60 * DAY);
  // Revenue is shown without VAT (margin.ts → orderNet). What is owed, such as the open orders and receivables below, keeps it.
  const vat = standardVat();
  const net = (o) => orderNet(o, vat);
  const rev30 = last30.reduce((s, o) => s + net(o), 0);
  const revPrev = prev30.reduce((s, o) => s + net(o), 0);
  const revenue = live.reduce((s, o) => s + net(o), 0);
  // Costs are entered without VAT, so the margin is on sales without VAT too (margin.ts).
  const { pct: margin, estimated: missingCost } = grossMargin(live, products, vat);
  const health = marginHealth(margin);
  const byStage = (id) => orders.filter(o => o.stage === id);
  const pendingOrders = byStage("pending");
  const unassigned = orders.filter(o => o.stage === "delivery" && !o.driver);
  const overdueInv = invoices.filter(i => i.overdue && i.status !== "paid" && i.status !== "void");
  const due = (i) => Number(i.total) - Number(i.amount_paid || 0) - Number(i.amount_credited || 0);
  const overdueAmt = overdueInv.reduce((s, i) => s + due(i), 0);
  const openAR = invoices.filter(i => i.status !== "paid" && i.status !== "void").reduce((s, i) => s + due(i), 0);
  const low = products.filter(p => p.par && p.stock <= p.par).sort((a, b) => a.stock / (a.par || 1) - b.stock / (b.par || 1));
  const d = revPrev > 0 ? delta(rev30, revPrev) : null;

  const stats = [
    { lbl: tr("Revenue excl. VAT · 30 days"), v: eur0(rev30), sub: d ? tr("{change} vs previous 30 days", { change: d.label }) : tn(last30.length, "1 order", "{n} orders"), route: "analytics", icon: "chart", tone: d && !d.flat && !d.up ? "warn" : "" },
    revenue > 0
      ? { lbl: missingCost ? tr("Gross margin (est.)") : tr("Gross margin"), v: pct1(margin), sub: missingCost ? tr("some products have no cost price") : health === "healthy" ? tr("healthy") : tr("review pricing"), route: "analytics", icon: "chart", tone: health === "low" ? "warn" : "" }
      : { lbl: tr("Gross margin"), v: "—", sub: tr("shows after the first order"), route: "analytics", icon: "chart", tone: "" },
    { lbl: tr("Awaiting approval"), v: int(pendingOrders.length), sub: pendingOrders.length ? tr("{amount} waiting", { amount: eur0(pendingOrders.reduce((s, o) => s + o.total, 0)) }) : tr("nothing waiting"), route: "orders", icon: "cart", tone: pendingOrders.length ? "warn" : "" },
    { lbl: tr("Receivables"), v: eur0(openAR), sub: overdueInv.length ? tr("{amount} overdue", { amount: eur0(overdueAmt) }) : tr("nothing overdue"), route: "invoices", icon: "invoice", tone: overdueInv.length ? "bad" : "" },
  ];

  // Daily revenue for the last 30 local calendar days, today last. Each day runs from one local midnight to the
  // next, so the 23- and 25-hour days when the clocks change are neither counted twice nor skipped.
  const series = lastDays(30, now).map(({ start, end }) =>
    ({ day: start, v: live.filter(o => placedTs(o) != null && placedTs(o) >= start.getTime() && placedTs(o) < end).reduce((s, o) => s + net(o), 0) }));

  const PIPE = [
    { id: "pending", label: tr("Pending"), hint: tr("manager approves") },
    { id: "approved", label: tr("Approved"), hint: tr("finance invoices") },
    { id: "picking", label: tr("Picking"), hint: tr("warehouse picks") },
    { id: "delivery", label: tr("Out for delivery"), hint: tr("driver delivers") },
    { id: "delivered", label: tr("Delivered"), hint: tr("done") },
  ].map(s => ({ ...s, n: byStage(s.id).length, v: byStage(s.id).reduce((a, o) => a + o.total, 0) }));
  const pipeMax = Math.max(1, ...PIPE.map(s => s.n));

  const attention = [
    ...pendingOrders.slice(0, 3).map(o => ({ key: o.id, tone: "warn", icon: "cart", title: tr("Approve {code}", { code: o.id }), sub: `${displayName(o.client.name)} · ${eur(o.total)}`, route: "orders" })),
    ...overdueInv.slice(0, 3).map(i => ({ key: i.id, tone: "bad", icon: "invoice", title: tr("{code} overdue", { code: i.code }), sub: `${displayName(i.business_name)} · ${tr("{amount} due {date}", { amount: eur(due(i)), date: fmtDate(i.due_date) })}`, route: "invoices" })),
    ...(unassigned.length ? [{ key: "dispatch", tone: "warn", icon: "truck", title: tn(unassigned.length, "1 order needs a driver", "{n} orders need a driver"), sub: unassigned.map(o => o.client.city).filter((c, i, a) => a.indexOf(c) === i).join(", "), route: "deliveries" }] : []),
    ...low.slice(0, 3).map(p => ({ key: p.id ?? p.sku, tone: p.stock === 0 ? "bad" : "warn", icon: "alert", title: `${displayName(p.name)} · ${p.stock === 0 ? tr("out of stock") : tr("low stock")}`, sub: tr("{n} on hand · par {par}", { n: p.stock, par: p.par }), route: "inventory" })),
  ];
  // Shops that stopped ordering (insights.ts): worth a call before they buy elsewhere.
  const quiet = atRiskShops(orders, now).flatMap(r => { const b = businesses.find(x => x.id === r.clientId); return b ? [{ ...r, b }] : []; });

  const custTotals = new Map();
  live.forEach(o => custTotals.set(o.client.name, { name: o.client.name, color: o.client.color, city: o.client.city, v: (custTotals.get(o.client.name)?.v || 0) + net(o), n: (custTotals.get(o.client.name)?.n || 0) + 1 }));
  const topCust = [...custTotals.values()].sort((a, b) => b.v - a.v).slice(0, 5);
  const prodTotals = new Map();
  live.forEach(o => soldLines(o).forEach(l => prodTotals.set(l.sku, { sku: l.sku, name: l.name, units: (prodTotals.get(l.sku)?.units || 0) + l.qty, v: (prodTotals.get(l.sku)?.v || 0) + lineNet(l, vat) })));
  const topProd = [...prodTotals.values()].sort((a, b) => b.v - a.v).slice(0, 5);
  const topMax = Math.max(1, ...topProd.map(p => p.v));

  // Invoices need the company's tax ID and address (Workspace settings).
  const [companyReady, setCompanyReady] = React.useState(!isLive);
  React.useEffect(() => {
    if (!isLive) return;
    let alive = true;
    api.workspace().then(w => { if (alive) setCompanyReady(!!(w.vat_id && w.address)); }).catch(() => {});
    return () => { alive = false; };
  }, [isLive]);
  const steps = [true, companyReady, employees.length > 0, businesses.length > 0, products.length > 0, orders.length > 0];
  const setupPct = Math.round(steps.filter(Boolean).length / steps.length * 100);
  const hour = new Date(now).getHours();
  const greet = hour < 12 ? tr("Good morning") : hour < 19 ? tr("Good afternoon") : tr("Good evening");

  return (<>
    <div className="page-hd">
      <div>
        <h1>{greet}, {(user.name || "").split(" ")[0]}</h1>
        <div className="sub">{user.company} · {setupPct < 100 && !orders.length ? tr("Finish setting up to start taking orders.") : attention.length ? tn(attention.length, "1 thing needs your attention", "{n} things need your attention") : tr("Everything is on track")}</div>
      </div>
      <div className="actions">
        <button className="btn" onClick={() => onNav("employees")}><Icon name="users" size={13} />{tr("Invite team")}</button>
        <button className="btn-accent btn" onClick={() => onNav("businesses")}><Icon name="plus" />{tr("Add business")}</button>
      </div>
    </div>
    <div className="page-body dash">
      <div className="kpi-grid">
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
            <div className="setup-eyebrow"><span className="dot" /> {tr("Getting started")}</div>
            <h2>{tr("Set up your workspace")}</h2>
            <p>{tr("Six steps from an empty workspace to taking orders.")}</p>
          </div>
          <div className="setup-progress"><ProgressRing pct={setupPct} /></div>
        </div>
        <div className="setup-steps">
          <SetupStep n="1" done={true} title={tr("Create owner account")} body={tr("You're signed in as the Owner.")} />
          <SetupStep n="2" done={companyReady} title={tr("Add your company details")} body={tr("Tax ID, address and IBAN — printed on every invoice.")} cta={tr("Open settings")} onCta={() => onNav("settings")} />
          <SetupStep n="3" done={employees.length > 0} title={tr("Invite your team")} body={tr("Add managers, warehouse staff, drivers and accountants.")} cta={tr("Invite")} onCta={() => onNav("employees")} />
          <SetupStep n="4" done={businesses.length > 0} title={tr("Add businesses you supply")} body={tr("Bars, restaurants, hotels — anyone you deliver to.")} cta={tr("Add")} onCta={() => onNav("businesses")} />
          <SetupStep n="5" done={products.length > 0} title={tr("Add products & SKUs")} body={tr("Build your catalog so orders can flow.")} cta={tr("Add product")} onCta={() => onNav("inventory")} />
          <SetupStep n="6" done={orders.length > 0} title={tr("Receive your first order")} body={businesses.length > 0 ? tr("Give a business a portal login (Businesses → Portal logins) and place a test order.") : tr("Add a business first, then test ordering.")} />
        </div>
      </div>
      )}

      <div className="dash-row dash-row-2-1">
        <section className="dcard">
          <header className="dcard-hd"><div><h3>{tr("Revenue excl. VAT")}</h3><p>{tr("Per day · last 30 days")}</p></div><div className="dcard-big tnum">{eur0(rev30)}</div></header>
          <AreaChart series={series} />
        </section>
        <section className="dcard">
          <header className="dcard-hd"><div><h3>{tr("Order pipeline")}</h3><p>{tr("{n} open", { n: orders.filter(o => !["delivered", "cancelled"].includes(o.stage)).length })} · {eur0(PIPE.slice(0, 4).reduce((s, x) => s + x.v, 0))}</p></div></header>
          <div className="pipe-list">
            {PIPE.map(s => (
              <button type="button" key={s.id} className="pipe-row" onClick={() => onNav(s.id === "delivery" ? "deliveries" : "orders")}>
                <div className="pipe-row-top"><span>{s.label}</span><b className="tnum">{s.n}</b></div>
                <div className="pipe-bar"><i style={{ width: `${(s.n / pipeMax) * 100}%` }} data-stage={s.id} /></div>
                <div className="pipe-row-sub"><span>{s.hint}</span><span className="tnum">{eur0(s.v)}</span></div>
              </button>
            ))}
          </div>
        </section>
      </div>

      <div className="dash-row dash-row-1-1">
        <section className="dcard">
          <header className="dcard-hd"><div><h3>{tr("Needs attention")}</h3><p>{attention.length ? tr("Oldest and most urgent first") : tr("Nothing waiting on you")}</p></div></header>
          {attention.length === 0 ? <div className="dcard-empty"><Icon name="check" size={18} />{tr("All clear — approvals, invoices, dispatch and stock are on track.")}</div> : (
            <div className="att-list">
              {attention.slice(0, 7).map(a => (
                <button type="button" key={a.key} className={`att-row is-${a.tone}`} onClick={() => onNav(a.route)}>
                  <span className="att-ic"><Icon name={a.icon} size={14} /></span>
                  <span className="att-txt"><b>{a.title}</b><small>{a.sub}</small></span>
                  <Icon name="chevron" size={12} />
                </button>
              ))}
            </div>
          )}
        </section>
        <section className="dcard">
          <header className="dcard-hd"><div><h3>{tr("Recent activity")}</h3><p>{tr("Across your whole team")}</p></div><button className="btn btn-sm" onClick={() => onNav("audit")}>{tr("View all")}</button></header>
          <RecentActivity live={isLive} />
        </section>
      </div>

      {quiet.length > 0 && (
        <section className="dcard">
          <header className="dcard-hd"><div><h3>{tr("Shops to call")}</h3><p>{tr("Regular customers who stopped ordering — a call now wins most of them back")}</p></div><div className="dcard-big tnum is-warn">{eur0(quiet.reduce((s, r) => s + r.missed, 0))}</div></header>
          <div className="rank-list">
            {quiet.slice(0, 5).map(r => (
              <div key={r.clientId} className="rank-item quiet-item">
                <Avatar name={r.b.name} color={r.b.color} size={30} />
                <span className="rank-txt"><b>{displayName(r.b.name)}</b><small>{tr("Orders every {n} days · nothing for {d} days · ≈{amount} missed", { n: r.everyDays, d: r.silentDays, amount: eur0(r.missed) })}</small></span>
                {r.b.phone && <a className="btn btn-sm" href={`tel:${String(r.b.phone).replace(/[^\d+]/g, "")}`}><Icon name="phone" size={11} />{tr("Call")}</a>}
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="dash-row dash-row-1-1">
        <section className="dcard">
          <header className="dcard-hd"><div><h3>{tr("Top customers")}</h3><p>{tr("By revenue excl. VAT, all time")}</p></div><button className="btn btn-sm" onClick={() => onNav("businesses")}>{tr("All businesses")}</button></header>
          {topCust.length === 0 ? <div className="dcard-empty">{tr("No orders yet.")}</div> : (
            <div className="rank-list">
              {topCust.map((c, i) => (
                <div key={c.name} className="rank-item">
                  <span className="rank-n">{i + 1}</span>
                  <Avatar name={c.name} color={c.color} size={30} />
                  <span className="rank-txt"><b>{displayName(c.name)}</b><small>{c.city} · {tn(c.n, "1 order", "{n} orders")}</small></span>
                  <b className="tnum">{eur0(c.v)}</b>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="dcard">
          <header className="dcard-hd"><div><h3>{tr("Top products")}</h3><p>{tr("By revenue excl. VAT, all time")}</p></div><button className="btn btn-sm" onClick={() => onNav("inventory")}>{tr("Catalog")}</button></header>
          {topProd.length === 0 ? <div className="dcard-empty">{tr("No orders yet.")}</div> : (
            <div className="rank-list">
              {topProd.map(p => (
                <div key={p.sku} className="rank-item rank-bar-item">
                  <span className="rank-txt"><b>{displayName(p.name)}</b><small>{tn(p.units, "1 unit", "{n} units")}</small><span className="pbar"><i style={{ width: `${(p.v / topMax) * 100}%` }} /></span></span>
                  <b className="tnum">{eur0(p.v)}</b>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  </>);
}

// Smooth area chart (plain SVG) for a daily series.
function AreaChart({ series }) {
  const W = 640, H = 200, P = { l: 8, r: 8, t: 12, b: 4 };
  const max = Math.max(1, ...series.map(s => s.v));
  const x = (i) => P.l + (i / (series.length - 1)) * (W - P.l - P.r);
  const y = (v) => P.t + (1 - v / max) * (H - P.t - P.b);
  const pts = series.map((s, i) => [x(i), y(s.v)]);
  const line = pts.map(([px, py], i) => {
    if (i === 0) return `M${px},${py}`;
    const [qx, qy] = pts[i - 1]; const cx = (qx + px) / 2;
    return `C${cx},${qy} ${cx},${py} ${px},${py}`;
  }).join(" ");
  const area = `${line} L${x(series.length - 1)},${H - P.b} L${x(0)},${H - P.b} Z`;
  const ticks = [0, 7, 14, 21, 29];
  return (<div className="area-wrap">
    <svg className="area-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={tr("Revenue excl. VAT per day, last 30 days")}>
      <defs>
        <linearGradient id="ac-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity=".22" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75, 1].map(f => <line key={f} x1={P.l} x2={W - P.r} y1={y(max * f)} y2={y(max * f)} className="ac-grid" />)}
      <path d={area} fill="url(#ac-fill)" />
      <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2.25" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
    <div className="ac-ticks">{ticks.map(i => <span key={i}>{fmtDate(series[i].day, { year: false })}</span>)}</div>
  </div>);
}

function RecentActivity({ live }) {
  const [rows, setRows] = React.useState(null);
  React.useEffect(() => {
    if (!live) return;
    let alive = true;
    api.activity(8).then(r => { if (alive) setRows(r); }).catch(() => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [live]);
  if (!live) return <div className="dcard-empty">{tr("Activity needs the live backend.")}</div>;
  if (!rows) return <div className="dcard-empty">{tr("Loading…")}</div>;
  if (!rows.length) return <div className="dcard-empty">{tr("No activity yet.")}</div>;
  return (
    <div className="act-list">
      {rows.map(r => (
        <div key={r.id} className={`act-row sev-${sevTone(r.severity)}`}>
          <span className="act-dot" />
          <span className="act-txt"><span>{tMsg(r.message)}</span><small>{tActor(r.actor_name)} · {fmtDate(r.at, { year: false })}, {hm(r.at)}</small></span>
        </div>
      ))}
    </div>
  );
}

function ProgressRing({ pct }) {
  const r = 32, c = 2 * Math.PI * r;
  return (
    <svg width="80" height="80" viewBox="0 0 80 80">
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
    <div className="page-body"><EmptyState icon={icon} title={tr("Nothing here yet")} body={body} /></div>
  </>);
}

function AIAssistant({ open, setOpen, ctx }) {
  const [msgs, setMsgs] = React.useState<{ who: string; text: React.ReactNode }[]>([{ who: "bot", text: <><b>{tr("Magazin AI")}</b> {tr("· Setup copilot. Ask what to do next.")}</> }]);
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
          <div><b>{tr("Magazin AI")}</b><div style={{ fontSize: 10.5, color: "var(--ink-3)", fontFamily: "var(--mono)" }}>{tr("Setup copilot")}</div></div>
          <button className="iconbtn x" style={{ width: 28, height: 28 }} onClick={() => setOpen(false)}><Icon name="x" size={13} /></button>
        </div>
        <div className="ai-msgs">
          {msgs.map((m, i) => <div key={i} className={`ai-msg ${m.who}`}>{m.text}</div>)}
          {!busy && msgs.length === 1 && (<div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>{SUGG.map(s => <div key={s} className="ai-q" onClick={() => ask(s)}>{s}</div>)}</div>)}
        </div>
        <form className="ai-ipt" onSubmit={e => { e.preventDefault(); const v = e.target.q.value.trim(); if (v && !busy) { ask(v); e.target.q.value = ""; } }}>
          <input name="q" placeholder={tr("Ask Magazin AI…")} disabled={busy} />
          <button className="btn-primary btn" type="submit" disabled={busy}><Icon name="play" size={12} /></button>
        </form>
      </div>
    </div>
  );
}



export { App, OwnerDashboard };
