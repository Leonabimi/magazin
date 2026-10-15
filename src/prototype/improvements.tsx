// improvements.tsx — cross-cutting features:
//   - ToastHost: global toast + undo notifications
//   - CommandPalette: ⌘K global jump to anything
//   - ActivityFeed: live event log drawer
//   - hooks: useToast(), pushActivity()
//
// Mounted once in <App>. Other code calls toast(...) / activity(...) from runtime.ts.

import * as React from 'react'
import { haptic } from '../native.ts'
import api from '../api.ts'
import { Modal } from './screens/shared.tsx'
import { Icon } from './ui.tsx'
import { mzApp, openCommandPalette, registerActivity, registerToast } from './runtime.ts'
import { modKey } from '../platform.ts'
import { t, tActor, tMsg } from '../i18n.ts'
import { ROLE_OPTIONS, STAGES } from './data.tsx'
import { eur, eur0, fmtDate, matches } from './format.ts'
import { standardVat } from './country.ts'
import { orderNet } from './margin.ts'

// ============================================================
// Toast + Undo
// ============================================================

function ToastHost() {
  const [toasts, setToasts] = React.useState([]);
  const idRef = React.useRef(1);

  React.useEffect(() => registerToast((msg, opts = {}) => {
      const id = idRef.current++;
      if (opts.kind && opts.kind !== "info") haptic(opts.kind);
      const item = { id, msg, kind: opts.kind || "info", undo: opts.undo || null, action: opts.action || null };
      setToasts(prev => [...prev, item]);
      const ttl = opts.ttl ?? 5000;
      setTimeout(() => setToasts(prev => prev.filter(x => x.id !== id)), ttl);
      return id;
    }), []);

  const dismiss = (id) => setToasts(prev => prev.filter(x => x.id !== id));

  return (
    <div className="toast-host" aria-live="polite">
      {toasts.map(it => (
        <div key={it.id} className={`toast toast-${it.kind}`}>
          <Icon name={it.kind === "ok" ? "check" : it.kind === "warn" ? "alert" : it.kind === "danger" ? "alert" : "bell"} size={14} />
          <span className="toast-msg">{it.msg}</span>
          {it.undo && (
            <button className="toast-action" onClick={() => { it.undo(); dismiss(it.id); }}>{t("Undo")}</button>
          )}
          {it.action && (
            <button className="toast-action" onClick={() => { it.action.fn(); dismiss(it.id); }}>{it.action.label}</button>
          )}
          <button className="toast-x" onClick={() => dismiss(it.id)} aria-label={t("Dismiss")}><Icon name="x" size={12} /></button>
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
          msg: tMsg(r.message) || r.kind,
          kind: sev[r.severity] || "info",
          who: tActor(r.actor_name),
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
    if (mins < 1) return t("just now");
    if (mins < 60) return t("{n} min ago", { n: mins });
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return t("{n} h ago", { n: hrs });
    return fmtDate(d);
  };

  return (
    <div className="drw-back" onClick={onClose}>
      <div className="drw-card" onClick={e => e.stopPropagation()} style={{ width: 380 }}>
        <div className="drw-hd">
          <h2>{t("Activity feed")}</h2>
          <button className="iconbtn" onClick={onClose}><Icon name="x" size={13} /></button>
        </div>
        <div className="drw-body" style={{ padding: 0 }}>
          {shown.length === 0 ? (
            <div style={{ padding: 32, textAlign: "center", color: "var(--ink-3)" }}>{loading ? t("Loading activity…") : t("No activity yet")}</div>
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
    const timer = setTimeout(() => inputRef.current?.focus(), 10);
    return () => clearTimeout(timer);
  }, []);

  const items = React.useMemo(() => {
    const term = q.trim().toLowerCase();
    const nav: PaletteItem[] = [
      { type: t("Go to"), label: t("Dashboard"), route: "dashboard", icon: "grid" },
      { type: t("Go to"), label: t("Orders"), route: "orders", icon: "cart" },
      { type: t("Go to"), label: t("Inventory"), route: "inventory", icon: "boxes" },
      { type: t("Go to"), label: t("Deliveries"), route: "deliveries", icon: "truck" },
      { type: t("Go to"), label: t("Businesses"), route: "businesses", icon: "company" },
      { type: t("Go to"), label: t("Employees"), route: "employees", icon: "users" },
      { type: t("Go to"), label: t("Invoices"), route: "invoices", icon: "invoice" },
      { type: t("Go to"), label: t("Analytics"), route: "analytics", icon: "chart" },
      { type: t("Go to"), label: t("Alerts"), route: "alerts", icon: "alert" },
      { type: t("Go to"), label: t("Team load"), route: "teamload", icon: "users" },
      { type: t("Go to"), label: t("Stock levels"), route: "stock", icon: "boxes" },
      { type: t("Go to"), label: t("Shop prices"), route: "prices", icon: "tag" },
      { type: t("Go to"), label: t("Receivables"), route: "receivables", icon: "invoice" },
      { type: t("Go to"), label: t("Driver cash"), route: "drivercash", icon: "truck" },
      { type: t("Go to"), label: t("Roles & permissions"), route: "permissions", icon: "lock" },
      { type: t("Go to"), label: t("Workspace settings"), route: "settings", icon: "settings" },
    ];
    const biz = businesses.map(b => ({ type: t("Business"), label: b.name, sub: `${b.city} · ${t(b.tier)}`, route: "businesses", icon: "company" }));
    const prod = products.map(p => ({ type: t("Product"), label: p.name, sub: `${p.sku} · ${eur(p.price)}`, route: "inventory", icon: "box" }));
    const ord = orders.map(o => ({ type: t("Order"), label: o.id, sub: `${o.client?.name || "—"} · ${STAGES.find(s => s.id === o.stage)?.label || t(o.stage === "cancelled" ? "Cancelled" : o.stage)}`, route: "orders", icon: "invoice" }));
    const emp = employees.map(e => ({ type: t("Employee"), label: e.name, sub: `${ROLE_OPTIONS.find(r => r.id === e.role)?.name || e.role} · ${e.email || ""}`, route: "employees", icon: "user" }));
    let all: PaletteItem[] = [...nav, ...biz, ...prod, ...ord, ...emp];
    if (term) {
      all = all.filter(x => matches(term, x.label, x.sub, x.type));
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
          <input ref={inputRef} value={q} onChange={e => { setQ(e.target.value); setIdx(0); }} onKeyDown={onKey} placeholder={t("Search orders, businesses, SKUs, employees, or jump to…")} />
          <span className="kbd">{t("ESC")}</span>
        </div>
        <div className="cmd-list" role="listbox">
          {items.length === 0 ? (
            <div className="cmd-empty">{t("No matches for “{q}”", { q })}</div>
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
          <span><span className="kbd">↑↓</span> {t("navigate")}</span>
          <span><span className="kbd">↵</span> {t("open")}</span>
          <span><span className="kbd">{modKey()}K</span> {t("toggle")}</span>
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
  // Revenue is shown without VAT (margin.ts → orderNet), the top client's too.
  const vat = standardVat();
  const total = week.reduce((s, o) => s + orderNet(o, vat), 0);
  const byClient = new Map();
  week.forEach(o => byClient.set(o.client.name, (byClient.get(o.client.name) || 0) + orderNet(o, vat)));
  const top = [...byClient.entries()].sort((a, b) => b[1] - a[1])[0];
  const lastOrder = new Map();
  orders.forEach(o => { const id = o.clientId || o.client.id; lastOrder.set(id, Math.max(lastOrder.get(id) || 0, at(o))); });
  const quiet = businesses.filter(b => now - (lastOrder.get(b.id) || 0) > 14 * DAY).slice(0, 5);
  const lowStock = products.filter(p => p.par && p.stock <= p.par).slice(0, 5);
  const stuck = orders.filter(o => ["approved", "picking", "delivery"].includes(o.stage) && now - at(o) > 2 * DAY).slice(0, 5);
  const from = fmtDate(new Date(now - 6 * DAY), { year: false });
  const to = fmtDate(new Date(now), { year: false });

  return (
    <Modal onClose={onClose} title={t("Weekly recap")} sub={`${from} – ${to} · ${t("last 7 days")}`}>
      <div className="recap">
        <div className="recap-kpis">
          <div className="recap-kpi"><span className="lbl">{t("Revenue excl. VAT (7d)")}</span><span className="val">{eur0(total)}</span></div>
          <div className="recap-kpi"><span className="lbl">{t("Orders (7d)")}</span><span className="val">{week.length}</span></div>
          <div className="recap-kpi"><span className="lbl">{t("Ordering clients")}</span><span className="val">{byClient.size}<small style={{ fontSize: 13, color: "var(--ink-3)" }}> / {businesses.length}</small></span></div>
          <div className="recap-kpi"><span className="lbl">{t("Low-stock SKUs")}</span><span className="val" style={{ color: lowStock.length ? "var(--danger)" : "inherit" }}>{lowStock.length}</span></div>
        </div>
        <div className="recap-sec">
          <h4>{t("Top client this week")}</h4>
          {top ? <p>{t("{name} — {amount} excl. VAT", { name: top[0], amount: eur0(top[1]) })}</p> : <p className="muted">{t("No orders in the last 7 days.")}</p>}
        </div>
        <div className="recap-sec">
          <h4>{t("Needs attention")}</h4>
          {lowStock.length === 0 && stuck.length === 0 ? <p className="muted">{t("All clear this week.")}</p> : (
            <ul>
              {lowStock.map(p => <li key={p.sku}><b>{t("Low stock:")}</b> {p.name} — {t("{n} on hand · par {par}", { n: p.stock, par: p.par })}</li>)}
              {stuck.map(o => <li key={o.id}><b>{t("Open 2+ days:")}</b> {o.id} — {o.client.name}, {STAGES.find(s => s.id === o.stage)?.label || o.stage}</li>)}
            </ul>
          )}
        </div>
        <div className="recap-sec">
          <h4>{t("Clients gone quiet (14+ days)")}</h4>
          {quiet.length ? <ul>{quiet.map(b => <li key={b.id}>{b.name} · {b.city}{b.phone ? ` · ${b.phone}` : ""}</li>)}</ul> : <p className="muted">{t("Every client has ordered in the last two weeks.")}</p>}
        </div>
      </div>
      <div className="modal-foot">
        <button className="btn-accent btn" onClick={onClose}>{t("Done")}</button>
      </div>
    </Modal>
  );
}

export { ToastHost, ActivityFeedDrawer, CommandPalette, WeeklyRecap };
