// screens/employee-shell.jsx — sidebar workspace with Tasks / Done / role-specific tools

import * as React from 'react'
import api from '../../api.js'
import { ProductsScreen } from '../app.jsx'
import { STAGES, applyOrderTransition } from '../data.jsx'
import { OrderDetail } from './order-detail.jsx'
import { Avatar, Icon, Pill } from '../ui.jsx'
import { mzApp, toast } from '../runtime.js'

const ROLE_THEME = {
  manager:   { name: "General Manager", glyph: "★", color: "linear-gradient(135deg,#3B82F6,#1E3A8A)", action: "Approve",        from: "pending",   to: "approved" },
  finance:   { name: "Finance",         glyph: "€", color: "linear-gradient(135deg,#10B981,#065F46)", action: "Generate invoice", from: "approved",  to: "picking"  },
  warehouse: { name: "Warehouse",       glyph: "▦", color: "linear-gradient(135deg,#A855F7,#581C87)", action: "Mark picked",      from: "picking",   to: "delivery" },
  driver:    { name: "Driver",          glyph: "↗", color: "linear-gradient(135deg,#F59E0B,#92400E)", action: "Confirm delivery", from: "delivery",  to: "delivered"},
};

function EmployeeShell({ user, orders, setOrders, products, setProducts, businesses, onSignOut }) {
  const me = user.emp;
  const theme = ROLE_THEME[me.role] || ROLE_THEME.manager;
  const myQueue = orders.filter(o => o.stage === theme.from);
  const myDone  = orders.filter(o => STAGES.findIndex(s => s.id === o.stage) > STAGES.findIndex(s => s.id === theme.from));
  const [route, setRoute] = React.useState("tasks");
  const [open, setOpen] = React.useState(null);

  const [sel, setSel] = React.useState(new Set());
  const [filter, setFilter] = React.useState("all");
  const [q, setQ] = React.useState("");

  const advance = async (id) => {
    const order = orders.find(o => o.id === id);
    if (!order) return;
    if (mzApp.current?.live) {
      try { await api.advanceOrder(order); await mzApp.current.reload(); }
      catch (ex) { toast(ex.code === "FORBIDDEN" ? "Your role can't perform this step" : (ex.message || "Action failed"), { kind: "danger" }); }
      setOpen(null); setSel(new Set());
      return;
    }
    const actorName = me.role === "driver" ? me.name : null;
    const updates = applyOrderTransition({ order, toStage: theme.to, products, setProducts, actorName });
    setOrders(prev => prev.map(o => o.id === id ? { ...o, ...updates } : o));
    setOpen(null);
    setSel(new Set());
  };
  const bulkAdvance = () => { sel.forEach(advance); };

  const filteredQueue = myQueue.filter(o => {
    if (filter === "high" && o.priority !== "High") return false;
    if (q && !`${o.id} ${o.client.name}`.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });

  const [addProdOpen, setAddProdOpen] = React.useState(false);
  const NAV = [
    { id: "tasks",     label: "My tasks",       icon: tabIcon(me.role), badge: myQueue.length || null },
    { id: "done",      label: "Completed",      icon: "check", badge: myDone.length || null },
    ...(me.role === "manager"   ? [
      { id: "team",    label: "Team load",      icon: "users" },
      { id: "catalog", label: "Product catalog",icon: "boxes", badge: products.length },
      { id: "alerts",  label: "Alerts",         icon: "alert", badge: 1 },
    ] : []),
    ...(me.role === "warehouse" ? [{ id: "inventory", label: "Inventory",     icon: "boxes", badge: products.length }] : []),
    ...(me.role === "finance"   ? [{ id: "ar",        label: "Receivables",   icon: "invoice" }] : []),
    ...(me.role === "driver"    ? [{ id: "route",     label: "Today's route", icon: "truck" }] : []),
    { id: "history", label: "Activity", icon: "history" },
  ];

  const kpis = roleKpis(me.role, myQueue, myDone, orders);
  const routeLabel = NAV.find(n => n.id === route)?.label || "Tasks";

  return (
    <div className="port-shell emp-shell-x" data-role={me.role}>
      <aside className="port-side emp-side">
        <div className="port-brand">
          <div className="sb-mark" style={{ width: 34, height: 34, fontSize: 16, borderRadius: 9 }}>L</div>
          <div><div style={{ fontWeight: 700, fontSize: 14.5 }}>Leon</div><div className="mono" style={{ fontSize: 10, color: "var(--ink-3)", letterSpacing: "0.07em" }}>{theme.name.toUpperCase()}</div></div>
        </div>

        <div className="emp-side-me">
          <div className="role-av" style={{ background: theme.color, width: 36, height: 36, borderRadius: 10, fontSize: 12 }}>{me.name.split(" ").map(s => s[0]).slice(0,2).join("")}</div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 600, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{me.name}</div>
            <div style={{ fontSize: 11, color: "var(--ink-3)" }}>{theme.name}</div>
          </div>
        </div>

        <nav className="port-nav">
          {NAV.map(n => (
            <button key={n.id} className="port-nav-item" aria-current={route === n.id ? "page" : undefined} onClick={() => setRoute(n.id)}>
              <Icon name={n.icon} size={15} />
              <span>{n.label}</span>
              {n.badge ? <span className="port-badge">{n.badge}</span> : null}
            </button>
          ))}
        </nav>

        <div className="emp-side-stat">
          <div className="lbl">Today's progress</div>
          <div className="emp-side-ring">
            <ProgressRing pct={Math.round((myDone.length / Math.max(1, myDone.length + myQueue.length)) * 100)} small />
            <div><div className="mono" style={{ fontSize: 22, fontWeight: 700, lineHeight: 1 }}>{myDone.length}<span style={{ fontSize: 13, color: "var(--ink-3)", fontWeight: 500 }}> / {myDone.length + myQueue.length}</span></div><div style={{ fontSize: 11, color: "var(--ink-3)" }}>tasks done</div></div>
          </div>
        </div>

        <div className="port-side-foot">
          <button className="port-foot-btn" onClick={onSignOut}><Icon name="return" size={13} />Sign out</button>
        </div>
      </aside>

      <main className="port-main emp-main-x">
        <header className="port-hd">
          <div><h1>{routeLabel}</h1><div className="sub">{routeSub(route, me.role, myQueue, myDone)}</div></div>
          <div className="port-hd-actions">
            <div className="search" style={{ maxWidth: 240 }}><Icon name="search" size={13} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search…" /></div>
            <button className="iconbtn"><Icon name="bell" size={14} /></button>
          </div>
        </header>

        {route === "tasks" && (
          <>
            {me.role === "manager" && <ManagerAttention orders={orders} products={products} businesses={businesses} onJump={(o) => setOpen(o)} />}
            <section className="emp-kpi-grid">
              {kpis.map((k, i) => (
                <div key={i} className="emp-kpi">
                  <div className="emp-kpi-hd"><div className="emp-kpi-ic" style={{ background: k.color }}><Icon name={k.icon} size={14} /></div><span>{k.label}</span></div>
                  <div className="emp-kpi-val">{k.value}</div>
                  <div className="emp-kpi-foot">{k.sub}</div>
                </div>
              ))}
            </section>

            <div className="emp-toolbar">
              <div className="seg seg-pill">
                <button aria-pressed={filter === "all"}  onClick={() => setFilter("all")}>All ({myQueue.length})</button>
                <button aria-pressed={filter === "high"} onClick={() => setFilter("high")}>High priority</button>
              </div>
              {sel.size > 0 && <button className="btn-accent btn" onClick={bulkAdvance}><Icon name="check" size={13} />{theme.action} ({sel.size})</button>}
            </div>

            {filteredQueue.length === 0 ? (
              <PortEmpty icon="check" title="Inbox zero" body="No items waiting on you right now." />
            ) : (
              <table className="emp-table">
                <thead><tr>
                  <th style={{ width: 36 }}><input type="checkbox" onChange={e => setSel(e.target.checked ? new Set(filteredQueue.map(o => o.id)) : new Set())} /></th>
                  <th>Order</th><th>Business</th><th>Items</th><th>Total</th><th>SLA</th><th>Priority</th><th style={{ width: 110 }}></th>
                </tr></thead>
                <tbody>
                  {filteredQueue.map(o => (
                    <tr key={o.id} onClick={() => setOpen(o)} className="emp-row">
                      <td onClick={e => e.stopPropagation()}><input type="checkbox" checked={sel.has(o.id)} onChange={e => { const n = new Set(sel); e.target.checked ? n.add(o.id) : n.delete(o.id); setSel(n); }} /></td>
                      <td className="mono"><b>{o.id}</b><div style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.placed}</div></td>
                      <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={26} /><div><div style={{ fontWeight: 500, fontSize: 13 }}>{o.client.name}</div><div style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.client.city} · {o.client.tier}</div></div></div></td>
                      <td>{o.items}</td>
                      <td className="mono"><b>€{o.total.toFixed(2)}</b></td>
                      <td><span className="od-sla ok"><Icon name="clock" size={11} />On time</span></td>
                      <td>{o.priority === "High" ? <Pill kind="warn">High</Pill> : <Pill>Normal</Pill>}</td>
                      <td style={{ textAlign: "right" }}><button className="btn-accent btn btn-sm" onClick={e => { e.stopPropagation(); advance(o.id); }}><Icon name="check" size={11} />{theme.action}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}

        {route === "done" && (
          myDone.length === 0 ? <PortEmpty icon="check" title="Nothing completed yet" body="Items you action will show here." /> : (
            <table className="emp-table">
              <thead><tr><th>Order</th><th>Business</th><th>Total</th><th>Stage</th><th>When</th><th></th></tr></thead>
              <tbody>
                {myDone.slice().reverse().map(o => (
                  <tr key={o.id} className="emp-row" onClick={() => setOpen(o)}>
                    <td className="mono"><b>{o.id}</b></td>
                    <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={24} /><span>{o.client.name}</span></div></td>
                    <td className="mono"><b>€{o.total.toFixed(2)}</b></td>
                    <td><Pill kind="ok" dot>{STAGES.find(s => s.id === o.stage)?.label}</Pill></td>
                    <td className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.placed}</td>
                    <td style={{ textAlign: "right" }}><button className="btn btn-sm" onClick={e => { e.stopPropagation(); setOpen(o); }}><Icon name="eye" size={11} />Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {route === "team" && me.role === "manager" && <ManagerTeamLoad orders={orders} />}
        {route === "catalog" && me.role === "manager" && <ProductsScreen products={products} setProducts={setProducts} open={addProdOpen} setOpen={setAddProdOpen} />}
        {route === "alerts" && me.role === "manager" && <ManagerAlerts orders={orders} products={products} businesses={businesses} />}
        {route === "inventory" && me.role === "warehouse" && <WarehouseInventory products={products} />}
        {route === "ar" && me.role === "finance" && <FinanceAR orders={orders} />}
        {route === "route" && me.role === "driver" && <DriverRoute orders={myQueue} />}
        {route === "history" && <ActivityFeed orders={orders} />}
      </main>

      {open && <OrderDetail order={open} role={me.role} products={products} onClose={() => setOpen(null)} onAdvance={advance} />}
    </div>
  );
}

function routeSub(r, role, q, d) {
  if (r === "tasks") return `${q.length} item${q.length === 1 ? "" : "s"} awaiting · ${d.length} completed today`;
  if (r === "done") return `${d.length} task${d.length === 1 ? "" : "s"} completed`;
  if (r === "team") return "Live pipeline distribution";
  if (r === "alerts") return "Operational signals";
  if (r === "inventory") return "Stock & par levels";
  if (r === "ar") return "Receivables aging";
  if (r === "route") return "Optimized stop sequence";
  return "Activity timeline";
}

function roleKpis(role, queue, done, all) {
  const totalIn = queue.reduce((s, o) => s + o.total, 0);
  if (role === "manager") return [
    { label: "Pending approvals", value: queue.length, sub: queue.filter(o => o.priority === "High").length + " high priority", icon: "cart", color: "linear-gradient(135deg,#3B82F6,#1E40AF)" },
    { label: "Value awaiting",    value: `€${totalIn.toFixed(0)}`, sub: "across queue", icon: "chart", color: "linear-gradient(135deg,#10B981,#065F46)" },
    { label: "Today processed",   value: done.length, sub: "by your team", icon: "check", color: "linear-gradient(135deg,#A855F7,#6B21A8)" },
    { label: "Avg approval time", value: "8m", sub: "−12% vs last week", icon: "clock", color: "linear-gradient(135deg,#F59E0B,#92400E)" },
  ];
  if (role === "finance") return [
    { label: "To invoice",        value: queue.length, sub: `€${totalIn.toFixed(0)} pending`, icon: "invoice", color: "linear-gradient(135deg,#10B981,#065F46)" },
    { label: "Outstanding AR",    value: `€${(totalIn * 1.6).toFixed(0)}`, sub: "across customers", icon: "chart", color: "linear-gradient(135deg,#3B82F6,#1E40AF)" },
    { label: "Overdue > 30d",     value: "€0", sub: "no aged debt", icon: "alert", color: "linear-gradient(135deg,#EF4444,#7F1D1D)" },
    { label: "Avg DSO",           value: "22d", sub: "below 30d target", icon: "clock", color: "linear-gradient(135deg,#A855F7,#6B21A8)" },
  ];
  if (role === "warehouse") return [
    { label: "To pick",           value: queue.length, sub: `${queue.reduce((s,o)=>s+o.items,0)} line items`, icon: "boxes", color: "linear-gradient(135deg,#A855F7,#6B21A8)" },
    { label: "Walk distance",     value: `${queue.length * 38}m`, sub: "FEFO-optimized", icon: "pin", color: "linear-gradient(135deg,#3B82F6,#1E40AF)" },
    { label: "Low stock SKUs",    value: 0, sub: "all par-met", icon: "alert", color: "linear-gradient(135deg,#F59E0B,#92400E)" },
    { label: "Picks today",       value: done.length, sub: "by your shift", icon: "check", color: "linear-gradient(135deg,#10B981,#065F46)" },
  ];
  if (role === "driver") return [
    { label: "Stops today",       value: queue.length, sub: "in your route", icon: "truck", color: "linear-gradient(135deg,#F59E0B,#92400E)" },
    { label: "Next stop",         value: queue[0]?.client.city || "—", sub: queue[0] ? "ETA 23 min" : "no upcoming", icon: "pin", color: "linear-gradient(135deg,#3B82F6,#1E40AF)" },
    { label: "Distance",          value: `${queue.length * 6.4}km`, sub: "remaining", icon: "chart", color: "linear-gradient(135deg,#A855F7,#6B21A8)" },
    { label: "Delivered today",   value: done.length, sub: "100% on-time", icon: "check", color: "linear-gradient(135deg,#10B981,#065F46)" },
  ];
  return [];
}
function tabIcon(role) { return role === "driver" ? "truck" : role === "warehouse" ? "boxes" : role === "finance" ? "invoice" : "cart"; }

function ManagerAttention({ orders, products, businesses, onJump }) {
  const pending = orders.filter(o => o.stage === "pending");
  const inFlight = orders.filter(o => o.stage === "delivery");
  const lowStock = products.filter(p => p.par && p.stock <= p.par);
  const overdueBalance = businesses.filter(b => (b.balance || 0) > (b.limit || 99999) * 0.8);

  const tiles = [
    { kind: pending.length > 3 ? "danger" : pending.length > 0 ? "warn" : "", icon: "cart", label: "Awaiting approval", val: pending.length, sub: pending.length ? `Top: ${pending[0].client?.name || "—"} · €${(pending[0].total || 0).toFixed(0)}` : "All clear", onClick: () => pending[0] && onJump(pending[0]) },
    { kind: lowStock.length ? "warn" : "", icon: "alert", label: "Low stock SKUs", val: lowStock.length, sub: lowStock.length ? lowStock.slice(0, 2).map(p => p.name.split(" ")[0]).join(", ") : "All par-met" },
    { kind: inFlight.length ? "" : "", icon: "truck", label: "Out for delivery", val: inFlight.length, sub: inFlight.length ? `${inFlight.length} active stops· routes on time` : "No active routes" },
    { kind: overdueBalance.length ? "warn" : "", icon: "invoice", label: "Near credit limit", val: overdueBalance.length, sub: overdueBalance.length ? overdueBalance[0].name : "All clients in good standing" },
  ];

  if (tiles.every(t => !t.val)) return null;

  return (
    <section style={{ marginBottom: 16 }}>
      <div className="attn-hd" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, fontSize: 12, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--ink-3)", fontFamily: "var(--mono)" }}>
        <Icon name="sparkle" size={12} />Needs your attention
      </div>
      <div className="attn-grid">
        {tiles.map((t, i) => (
          <div key={i} className={`attn-tile ${t.kind}`} onClick={t.onClick}>
            <div className="attn-hd"><Icon name={t.icon} size={12} />{t.label}</div>
            <div className="attn-val">{t.val}</div>
            <div className="attn-sub">{t.sub}</div>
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
          <div className="emp-load-foot">€{s.value.toFixed(0)} · {s.count} order{s.count === 1 ? "" : "s"}</div>
        </div>
      ))}
    </div>
  );
}
function ManagerAlerts({ orders, products, businesses }) {
  const pending = orders.filter(o => o.stage === "pending").length;
  const alerts = [];
  if (pending > 3) alerts.push({ kind: "warn", title: "Approval backlog", body: `${pending} orders awaiting approval — average wait is climbing.` });
  alerts.push({ kind: "info", title: "Stock review due", body: "Aperol 70cl and Inedit Damm 75cl are within 30% of par — reorder soon." });
  alerts.push({ kind: "info", title: "Tier upgrade ready", body: "Bar Cremat hit Platinum threshold — manager review required." });
  alerts.push({ kind: "ok", title: "Routes on schedule", body: "All 3 active routes within ETA windows; cooler temps within range." });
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
  return (
    <table className="emp-table">
      <thead><tr><th>SKU</th><th>Item</th><th>Category</th><th>Stock</th><th>Par</th><th>Status</th></tr></thead>
      <tbody>{products.map(p => (<tr key={p.sku}><td className="mono">{p.sku}</td><td>{p.name}</td><td>{p.cat}</td><td className="mono"><b>{p.stock}</b></td><td className="mono">{p.par}</td><td>{p.stock < p.par * 0.4 ? <Pill kind="warn" dot>Reorder</Pill> : <Pill kind="ok" dot>Healthy</Pill>}</td></tr>))}</tbody>
    </table>
  );
}
function FinanceAR({ orders }) {
  return (
    <div className="emp-ar">
      {["0–30 days","31–60 days","61–90 days","90+ days"].map((b,i) => (
        <div key={b} className="emp-ar-bucket">
          <div className="lbl">{b}</div>
          <div className="val">€{(orders.length * (1100 - i * 240)).toLocaleString()}</div>
          <div className="bar"><i style={{ width: `${100 - i * 28}%` }} /></div>
        </div>
      ))}
    </div>
  );
}
function DriverRoute({ orders }) {
  return (
    <>
      <div className="pod-map pod-map-x" style={{ height: 240, marginBottom: 12 }}>
        <div className="pod-route" />
        {orders.slice(0, 7).map((o, i) => <div key={o.id} className="route-pin" style={{ left: `${10 + i * 12}%`, top: `${30 + (i % 3) * 18}%` }}><span>{i + 1}</span></div>)}
        <div className="pod-eta"><Icon name="clock" size={11} />6h 12m remaining</div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        {orders.map((o, i) => (
          <div key={o.id} className="route-stop">
            <div className="route-stop-n">{i + 1}</div>
            <div style={{ flex: 1 }}><div style={{ fontWeight: 500, fontSize: 13 }}>{o.client.name}</div><div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.client.city} · {o.id}</div></div>
            <div className="mono" style={{ fontSize: 12 }}>{i === 0 ? "ETA 23m" : `+${15 + i * 12}m`}</div>
          </div>
        ))}
      </div>
    </>
  );
}
function ActivityFeed({ orders }) {
  const events = orders.slice().reverse().slice(0, 12).map(o => ({ id: o.id, who: o.driver || "System", what: `set to ${o.stage}`, time: o.placed, total: o.total }));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {events.map((e, i) => (
        <div key={i} className="emp-alert info">
          <Icon name="history" size={13} />
          <div style={{ flex: 1 }}><b>{e.id}</b> <span style={{ color: "var(--ink-3)" }}>· {e.what}</span><div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 2 }}>by {e.who} · {e.time}</div></div>
          <div className="mono" style={{ fontWeight: 600 }}>€{e.total.toFixed(2)}</div>
        </div>
      ))}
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
