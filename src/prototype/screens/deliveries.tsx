// screens/deliveries.jsx — Dispatch screen

import * as React from 'react'
import api from '../../api.ts'
import { OrderDetail } from './order-detail.tsx'
import { EmptyState, PageHead } from './shared.tsx'
import { Avatar, Icon, Pill } from '../ui.tsx'
import { current, mzApp, toast } from '../runtime.ts'
import { RouteMap } from './route-map.tsx'
import { depotCity, fmtDuration, googleMapsUrl, usePlannedRoute } from './route-plan.ts'
import { eur, fmtDate, initials } from '../format.ts'

// Average minutes between two timestamps across orders that have both.
function avgMinutes(list, from, to) {
  const d = list.filter(o => o[from] && o[to]).map(o => (new Date(o[to]).getTime() - new Date(o[from]).getTime()) / 60000).filter(m => m >= 0);
  return d.length ? d.reduce((a, b) => a + b, 0) / d.length : null;
}
const isToday = (iso) => !!iso && new Date(iso).toDateString() === new Date().toDateString();

function DeliveriesScreen({ orders, setOrders, employees, businesses = [] }) {
  const drivers = employees.filter(e => e.role === "driver");
  // "Ready to dispatch" = picked (stage=delivery) but no driver assigned yet.
  // "In transit" = stage=delivery and driver assigned.
  const readyToDispatch = orders.filter(o => o.stage === "delivery" && !o.driver);
  const inTransit = orders.filter(o => o.stage === "delivery" && o.driver);
  const delivered = orders.filter(o => o.stage === "delivered");
  const deliveredToday = delivered.filter(o => isToday(o.deliveredAt));
  const pickToDoor = avgMinutes(delivered, "pickedAt", "deliveredAt");
  const [tab, setTab] = React.useState(inTransit.length || !readyToDispatch.length ? "active" : "dispatch");
  const [openOrder, setOpenOrder] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const depot = depotCity(businesses.map(b => b.city).concat(orders.map(o => o.client.city)));

  // Dispatch only assigns a driver; stage stays at `delivery`. Stock decrement
  // already happened when the warehouse marked the order picked.
  const assign = async (pairs) => {
    if (mzApp.current?.live) {
      for (const [order, drv] of pairs) {
        if (!drv?.userId) { toast(`${drv?.name || "Driver"} has no login yet`, { kind: "danger" }); continue; }
        try { await api.assignDriver(order.apiId, drv.userId); }
        catch (ex) { toast(ex.message || "Assign failed", { kind: "danger" }); }
      }
      await mzApp.current.reload();
      return;
    }
    const names = new Map(pairs.map(([o, d]) => [o.id, d.name]));
    setOrders(prev => prev.map(o => names.has(o.id) ? { ...o, driver: names.get(o.id) } : o));
  };
  const dispatch = (id, driverName) => {
    const o = orders.find(x => x.id === id), d = drivers.find(x => x.name === driverName);
    if (o && d) assign([[o, d]]);
  };

  // Auto-assign: keep each city together and hand it to the least-loaded driver.
  const autoAssign = async () => {
    if (!drivers.length) { toast("Invite a driver first (Team → Invite employee)", { kind: "warn" }); return; }
    if (!readyToDispatch.length) { toast("Nothing waiting for a driver"); return; }
    const load = new Map<string, number>(drivers.map(d => [d.name, inTransit.filter(o => o.driver === d.name).length]));
    const byCity = new Map();
    readyToDispatch.forEach(o => byCity.set(o.client.city, [...(byCity.get(o.client.city) || []), o]));
    const pairs = [];
    [...byCity.values()].sort((a, b) => b.length - a.length).forEach(group => {
      const d = drivers.slice().sort((a, b) => load.get(a.name) - load.get(b.name))[0];
      group.forEach(o => pairs.push([o, d]));
      load.set(d.name, load.get(d.name) + group.length);
    });
    setBusy(true);
    try { await assign(pairs); toast(`${pairs.length} order${pairs.length === 1 ? "" : "s"} assigned to ${new Set(pairs.map(p => p[1].name)).size} driver${new Set(pairs.map(p => p[1].name)).size === 1 ? "" : "s"}`, { kind: "ok" }); setTab("active"); }
    finally { setBusy(false); }
  };

  const routes = drivers.map(d => ({ driver: d, stops: inTransit.filter(o => o.driver === d.name) })).filter(r => r.stops.length);

  return (<>
    <PageHead title={<>Dispatch <em>& routes</em></>} sub={`${inTransit.length} in transit · ${readyToDispatch.length} ready to dispatch · ${drivers.length} driver${drivers.length === 1 ? "" : "s"}`} actions={
      <button className="btn-accent btn" onClick={autoAssign} disabled={busy}><Icon name="bolt" />{busy ? "Assigning…" : "Auto-assign routes"}</button>
    } />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">In transit</div><div className="kpi-val tnum">{inTransit.length}</div><div className="kpi-foot">across {routes.length} route{routes.length === 1 ? "" : "s"}</div><div className="kpi-ic"><Icon name="truck" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Ready to dispatch</div><div className="kpi-val tnum" style={readyToDispatch.length ? { color: "var(--warn)" } : undefined}>{readyToDispatch.length}</div><div className="kpi-foot">{readyToDispatch.length ? "waiting on a driver" : "nothing waiting"}</div><div className="kpi-ic"><Icon name="pkg" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Delivered today</div><div className="kpi-val tnum">{deliveredToday.length}</div><div className="kpi-foot">{delivered.length} delivered in total</div><div className="kpi-ic"><Icon name="check" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Pick to door</div><div className="kpi-val tnum">{pickToDoor == null ? "—" : fmtDuration(pickToDoor)}</div><div className="kpi-foot">average, picked → delivered</div><div className="kpi-ic"><Icon name="clock" size={20} /></div></div>
      </div>

      <div className="seg seg-pill" style={{ width: "fit-content" }}>
        <button aria-pressed={tab==="active"} onClick={() => setTab("active")}>Active routes ({inTransit.length})</button>
        <button aria-pressed={tab==="dispatch"} onClick={() => setTab("dispatch")}>Awaiting dispatch ({readyToDispatch.length})</button>
        <button aria-pressed={tab==="done"} onClick={() => setTab("done")}>Completed ({delivered.length})</button>
      </div>

      {tab === "active" && (
        routes.length === 0
          ? <EmptyState icon="truck" title="No active routes" body={readyToDispatch.length ? `${readyToDispatch.length} picked order${readyToDispatch.length === 1 ? " is" : "s are"} waiting — use Auto-assign routes or pick a driver in the Awaiting tab.` : "Orders appear here once the warehouse has picked them and a driver is assigned."} />
          : <div className="dsp-routes">{routes.map(r => <DriverRouteCard key={r.driver.id} driver={r.driver} stops={r.stops} depot={depot} onOpen={setOpenOrder} />)}</div>
      )}

      {tab === "dispatch" && (
        readyToDispatch.length === 0 ? <EmptyState icon="pkg" title="No orders awaiting" body="Warehouse-picked orders will appear here ready for driver assignment." /> :
        <div className="tbl-scroll"><table className="emp-table">
          <thead><tr><th>Order</th><th>Business</th><th>Items</th><th>Total</th><th>Priority</th><th>Assign driver</th></tr></thead>
          <tbody>
            {readyToDispatch.map(o => (
              <tr key={o.id} className="emp-row">
                <td className="mono"><b>{o.id}</b></td>
                <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={26} /><div><div style={{ fontWeight: 500, fontSize: 13 }}>{o.client.name}</div><div style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.client.city}</div></div></div></td>
                <td>{o.items}</td>
                <td className="mono"><b>€{o.total.toFixed(2)}</b></td>
                <td>{o.priority === "High" ? <Pill kind="warn">High</Pill> : <Pill>Normal</Pill>}</td>
                <td>
                  <select className="mini-select" defaultValue="" onChange={e => e.target.value && dispatch(o.id, e.target.value)}>
                    <option value="">— Pick driver —</option>
                    {drivers.map(d => <option key={d.id} value={d.name}>{d.name}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {tab === "done" && (
        delivered.length === 0 ? <EmptyState icon="check" title="No deliveries yet" body="Completed deliveries will appear here." /> :
        <div className="tbl-scroll"><table className="emp-table">
          <thead><tr><th>Order</th><th>Business</th><th>Driver</th><th>Total</th><th>When</th><th></th></tr></thead>
          <tbody>{delivered.slice().reverse().map(o => (
            <tr key={o.id} className="emp-row" onClick={() => setOpenOrder(o)}>
              <td className="mono"><b>{o.id}</b></td>
              <td>{o.client.name}</td>
              <td>{o.driver || "—"}</td>
              <td className="mono"><b>€{o.total.toFixed(2)}</b></td>
              <td style={{ fontSize: 12.5, color: "var(--ink-3)" }}>{o.deliveredAt ? fmtDate(o.deliveredAt) : o.placed}</td>
              <td style={{ textAlign: "right" }}><Pill kind="ok" dot>Delivered</Pill></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>

    {openOrder && <OrderDetail order={openOrder} role="manager" products={current.PRODUCTS} businesses={businesses} onClose={() => setOpenOrder(null)} />}
  </>);
}

function DriverRouteCard({ driver, stops, depot, onOpen }) {
  const route = usePlannedRoute(stops.map(o => ({ id: o.id, name: o.client.name, city: o.client.city, seed: o.clientId || o.client.name })), depot);
  const ordered = route ? route.stops.map(s => stops.find(o => o.id === s.id)).filter(Boolean) : stops;
  return (
    <div className="dispatch-route dsp-card">
      <div className="dispatch-route-hd">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div className="role-av" style={{ background: driver.color, width: 38, height: 38, borderRadius: 10, fontSize: 12 }}>{initials(driver.name)}</div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{driver.name}</div>
            <div style={{ fontSize: 12.5, color: "var(--ink-3)" }}>{stops.length} stop{stops.length === 1 ? "" : "s"}{route ? ` · ${route.km.toFixed(1)} km · ${fmtDuration(route.minutes)}` : " · planning…"}</div>
          </div>
        </div>
        {route && <a className="btn btn-sm" href={googleMapsUrl(route)} target="_blank" rel="noreferrer"><Icon name="truck" size={11} />Open in Maps</a>}
      </div>
      <RouteMap route={route} height={240} />
      <div className="dispatch-stops">
        {ordered.map((o, i) => (
          <div key={o.id} className="route-stop" onClick={() => onOpen(o)} style={{ cursor: "pointer" }}>
            <div className="route-stop-n">{i + 1}</div>
            <div style={{ flex: 1 }}><div style={{ fontWeight: 500, fontSize: 13 }}>{o.client.name}</div><div style={{ fontSize: 12, color: "var(--ink-3)" }}>{o.client.city} · <span className="mono">{o.id}</span> · {eur(o.total)}</div></div>
            <Pill kind="accent" dot>On route</Pill>
          </div>
        ))}
      </div>
    </div>
  );
}

export { DeliveriesScreen };
