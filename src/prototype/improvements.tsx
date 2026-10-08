// improvements.jsx — cross-cutting features:
//   - ToastHost: global toast + undo notifications
//   - CommandPalette: ⌘K global jump to anything
//   - ActivityFeed: live event log drawer
//   - hooks: useToast(), pushActivity()
//
// Mounted once in <App>. Other code calls toast(...) / activity(...) from runtime.js.

import * as React from 'react'
import { haptic } from '../native.ts'
import api from '../api.ts'
import { Modal } from './screens/shared.tsx'
import { Icon } from './ui.tsx'
import { mzApp, openCommandPalette, registerActivity, registerToast } from './runtime.ts'
import { modKey } from '../platform.ts'

// ============================================================
// Toast + Undo
// ============================================================

function ToastHost() {
  const [toasts, setToasts] = React.useState([]);
  const idRef = React.useRef(1);

  React.useEffect(() => registerToast((msg, opts = {}) => {
      const id = idRef.current++;
      if (opts.kind && opts.kind !== "info") haptic(opts.kind);
      const t = { id, msg, kind: opts.kind || "info", undo: opts.undo || null, action: opts.action || null };
      setToasts(prev => [...prev, t]);
      const ttl = opts.ttl ?? 5000;
      setTimeout(() => setToasts(prev => prev.filter(x => x.id !== id)), ttl);
      return id;
    }), []);

  const dismiss = (id) => setToasts(prev => prev.filter(x => x.id !== id));

  return (
    <div className="toast-host" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <Icon name={t.kind === "ok" ? "check" : t.kind === "warn" ? "alert" : t.kind === "danger" ? "alert" : "bell"} size={14} />
          <span className="toast-msg">{t.msg}</span>
          {t.undo && (
            <button className="toast-action" onClick={() => { t.undo(); dismiss(t.id); }}>Undo</button>
          )}
          {t.action && (
            <button className="toast-action" onClick={() => { t.action.fn(); dismiss(t.id); }}>{t.action.label}</button>
          )}
          <button className="toast-x" onClick={() => dismiss(t.id)} aria-label="Dismiss"><Icon name="x" size={12} /></button>
        </div>
      ))}
    </div>
  );
}

// ============================================================
// Activity Feed (live event log)
// ============================================================
function ActivityFeedDrawer({ open, onClose }) {
  const [events, setEvents] = React.useState([]);

  React.useEffect(() => registerActivity((msg, kind = "info", who = null) => {
      setEvents(prev => [{ id: Date.now() + Math.random(), msg, kind, who, t: new Date() }, ...prev].slice(0, 80));
    }), []);

  return open ? <ActivityFeedPanel events={events} setEvents={setEvents} onClose={onClose} /> : null;
}

// Offline demo — a few baseline events so the drawer isn't empty.
const OFFLINE_ACTIVITY = [
  { msg: "Order #4231 picked", kind: "ok", who: "Maria Vidal" },
  { msg: "Invoice INV-2024-118 issued to Vinoteca Mar", kind: "info", who: "Jordi Llopis" },
  { msg: "Low stock alert: Estrella Damm 33cl × 24", kind: "warn", who: "System" },
  { msg: "Delivery POD signed — El Quinze", kind: "ok", who: "Joan Soler" },
  { msg: "New business added: Restaurant Brisa", kind: "info", who: "Marc Puig" },
];

// Mounted each time the drawer opens; when live, pulls the real workspace activity log.
function ActivityFeedPanel({ events, setEvents, onClose }) {
  const [live] = React.useState(() => !!mzApp.current?.live);
  const [loading, setLoading] = React.useState(live);
  const [now] = React.useState(() => Date.now());

  React.useEffect(() => {
    if (!live) return;
    api.activity(60).then(rows => {
        const sev = { warning: "warn", error: "danger", critical: "danger" };
        setEvents(rows.map(r => ({
          id: r.id,
          msg: r.message || r.kind,
          kind: sev[r.severity] || "info",
          who: r.actor_name || "System",
          t: new Date(r.at),
        })));
      }).catch(() => {}).finally(() => setLoading(false));
  }, [live, setEvents]);

  const shown = live ? events : [
    ...events,
    ...OFFLINE_ACTIVITY.map((s, i) => ({ id: `seed-${i}`, ...s, t: new Date(now - i * 1000 * 60 * 17) })),
  ].slice(0, 80);

  const fmt = (d) => {
    const mins = Math.floor((now - d.getTime()) / 60000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${hrs}h ago`;
    return d.toLocaleDateString();
  };

  return (
    <div className="drw-back" onClick={onClose}>
      <div className="drw-card" onClick={e => e.stopPropagation()} style={{ width: 380 }}>
        <div className="drw-hd">
          <h2>Activity feed</h2>
          <button className="iconbtn" onClick={onClose}><Icon name="x" size={13} /></button>
        </div>
        <div className="drw-body" style={{ padding: 0 }}>
          {shown.length === 0 ? (
            <div style={{ padding: 32, textAlign: "center", color: "var(--ink-3)" }}>{loading ? "Loading activity…" : "No activity yet"}</div>
          ) : (
            <div className="act-list">
              {shown.map(e => (
                <div className="act-item" key={e.id}>
                  <div className={`act-dot act-${e.kind}`} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="act-msg">{e.msg}</div>
                    <div className="act-meta">{e.who ? `${e.who} · ` : ""}{fmt(e.t)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Command Palette (⌘K)
// ============================================================
interface PaletteProps { onClose: () => void; onNavigate?: (route: string) => void; businesses?: any[]; products?: any[]; orders?: any[]; employees?: any[] }
function CommandPalette({ open, ...props }: PaletteProps & { open: boolean }) {
  React.useEffect(() => {
    const fn = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openCommandPalette(); }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);

  return open ? <CommandPaletteDialog {...props} /> : null;
}

// Mounted only while open, so the query and selection start fresh every time.
interface PaletteItem { type: string; label: string; sub?: string; route: string; icon: string }
function CommandPaletteDialog({ onClose, businesses = [], products = [], orders = [], employees = [], onNavigate }: PaletteProps) {
  const [q, setQ] = React.useState("");
  const [idx, setIdx] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 10);
    return () => clearTimeout(t);
  }, []);

  const items = React.useMemo(() => {
    const term = q.trim().toLowerCase();
    const nav: PaletteItem[] = [
      { type: "Go to", label: "Dashboard", route: "dashboard", icon: "grid" },
      { type: "Go to", label: "Orders", route: "orders", icon: "cart" },
      { type: "Go to", label: "Inventory", route: "inventory", icon: "boxes" },
      { type: "Go to", label: "Deliveries", route: "deliveries", icon: "truck" },
      { type: "Go to", label: "Businesses", route: "businesses", icon: "company" },
      { type: "Go to", label: "Employees", route: "employees", icon: "users" },
      { type: "Go to", label: "Invoices", route: "invoices", icon: "invoice" },
      { type: "Go to", label: "Analytics", route: "analytics", icon: "chart" },
      { type: "Go to", label: "Roles & permissions", route: "permissions", icon: "settings" },
    ];
    const biz = businesses.map(b => ({ type: "Business", label: b.name, sub: `${b.city} · ${b.tier}`, route: "businesses", icon: "company" }));
    const prod = products.map(p => ({ type: "Product", label: p.name, sub: `${p.sku} · €${Number(p.price).toFixed(2)}`, route: "inventory", icon: "box" }));
    const ord = orders.map(o => ({ type: "Order", label: `#${o.id}`, sub: `${o.business || o.client || "—"} · ${o.stage}`, route: "orders", icon: "invoice" }));
    const emp = employees.map(e => ({ type: "Employee", label: e.name, sub: `${e.role} · ${e.email || ""}`, route: "employees", icon: "user" }));
    let all: PaletteItem[] = [...nav, ...biz, ...prod, ...ord, ...emp];
    if (term) {
      all = all.filter(x => (x.label + " " + (x.sub || "") + " " + x.type).toLowerCase().includes(term));
    }
    return all.slice(0, 16);
  }, [q, businesses, products, orders, employees]);

  const go = (it) => {
    if (it?.route && onNavigate) onNavigate(it.route);
    onClose();
  };

  const onKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setIdx(i => Math.min(items.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setIdx(i => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); go(items[idx]); }
    else if (e.key === "Escape") onClose();
  };

  return (
    <div className="cmd-back" onClick={onClose}>
      <div className="cmd-card" onClick={e => e.stopPropagation()}>
        <div className="cmd-input-wrap">
          <Icon name="search" size={15} />
          <input ref={inputRef} value={q} onChange={e => { setQ(e.target.value); setIdx(0); }} onKeyDown={onKey} placeholder="Search orders, businesses, SKUs, employees, or jump to…" />
          <span className="kbd">ESC</span>
        </div>
        <div className="cmd-list" role="listbox">
          {items.length === 0 ? (
            <div className="cmd-empty">No matches for "{q}"</div>
          ) : items.map((it, i) => (
            <div key={i} className="cmd-row" aria-selected={i === idx} onMouseEnter={() => setIdx(i)} onClick={() => go(it)}>
              <div className="cmd-ic"><Icon name={it.icon} size={14} /></div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="cmd-lbl">{it.label}</div>
                {it.sub && <div className="cmd-sub">{it.sub}</div>}
              </div>
              <span className="cmd-type">{it.type}</span>
            </div>
          ))}
        </div>
        <div className="cmd-foot">
          <span><span className="kbd">↑↓</span> navigate</span>
          <span><span className="kbd">↵</span> open</span>
          <span><span className="kbd">{modKey()}K</span> toggle</span>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Weekly Recap modal — Owner snapshot
// ============================================================
function WeeklyRecap({ open, onClose, businesses, products, orders }) {
  return open ? <WeeklyRecapBody onClose={onClose} businesses={businesses} products={products} orders={orders} /> : null;
}
function WeeklyRecapBody({ onClose, businesses, products, orders }) {
  const [now] = React.useState(() => Date.now());
  const DAY = 86400000;
  const at = (o) => o.placedAt ? new Date(o.placedAt).getTime() : 0;
  const week = orders.filter(o => o.stage !== "cancelled" && now - at(o) < 7 * DAY);
  const total = week.reduce((s, o) => s + (o.total || 0), 0);
  const byClient = new Map();
  week.forEach(o => byClient.set(o.client.name, (byClient.get(o.client.name) || 0) + o.total));
  const top = [...byClient.entries()].sort((a, b) => b[1] - a[1])[0];
  const lastOrder = new Map();
  orders.forEach(o => { const id = o.clientId || o.client.id; lastOrder.set(id, Math.max(lastOrder.get(id) || 0, at(o))); });
  const quiet = businesses.filter(b => now - (lastOrder.get(b.id) || 0) > 14 * DAY).slice(0, 5);
  const lowStock = products.filter(p => p.par && p.stock <= p.par).slice(0, 5);
  const stuck = orders.filter(o => ["approved", "picking", "delivery"].includes(o.stage) && now - at(o) > 2 * DAY).slice(0, 5);
  const from = new Date(now - 6 * DAY).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const to = new Date(now).toLocaleDateString(undefined, { day: "numeric", month: "short" });

  return (
    <Modal onClose={onClose} title="Weekly recap" sub={`${from} – ${to} · last 7 days`}>
      <div className="recap">
        <div className="recap-kpis">
          <div className="recap-kpi"><span className="lbl">Revenue (7d)</span><span className="val">€{Math.round(total).toLocaleString()}</span></div>
          <div className="recap-kpi"><span className="lbl">Orders (7d)</span><span className="val">{week.length}</span></div>
          <div className="recap-kpi"><span className="lbl">Ordering clients</span><span className="val">{byClient.size}<small style={{ fontSize: 13, color: "var(--ink-3)" }}> / {businesses.length}</small></span></div>
          <div className="recap-kpi"><span className="lbl">Low-stock SKUs</span><span className="val" style={{ color: lowStock.length ? "var(--danger)" : "inherit" }}>{lowStock.length}</span></div>
        </div>
        <div className="recap-sec">
          <h4>Top client this week</h4>
          {top ? <p>{top[0]} — €{Math.round(top[1]).toLocaleString()} ordered</p> : <p className="muted">No orders in the last 7 days.</p>}
        </div>
        <div className="recap-sec">
          <h4>Needs attention</h4>
          {lowStock.length === 0 && stuck.length === 0 ? <p className="muted">All clear this week.</p> : (
            <ul>
              {lowStock.map(p => <li key={p.sku}><b>Low stock:</b> {p.name} — {p.stock} on hand (par {p.par})</li>)}
              {stuck.map(o => <li key={o.id}><b>Open 2+ days:</b> {o.id} — {o.client.name}, {o.stage}</li>)}
            </ul>
          )}
        </div>
        <div className="recap-sec">
          <h4>Clients gone quiet (14+ days)</h4>
          {quiet.length ? <ul>{quiet.map(b => <li key={b.id}>{b.name} · {b.city}{b.phone ? ` · ${b.phone}` : ""}</li>)}</ul> : <p className="muted">Every client has ordered in the last two weeks.</p>}
        </div>
      </div>
      <div className="modal-foot">
        <button className="btn-accent btn" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}

export { ToastHost, ActivityFeedDrawer, CommandPalette, WeeklyRecap };
