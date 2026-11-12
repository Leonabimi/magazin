// screens/deliveries.tsx — Dispatch screen

import * as React from 'react'
import api from '../../api.ts'
import { OrderDetail } from './order-detail.tsx'
import { EmptyState, PageHead } from './shared.tsx'
import { Avatar, Icon, Pill } from '../ui.tsx'
import { current, mzApp, toast } from '../runtime.ts'
import { RouteMap } from './route-map.tsx'
import { depotCity, fmtDuration, googleMapsUrl, orderStop, usePlannedRoute } from './route-plan.ts'
import { eur, fmtDate, initials, km } from '../format.ts'
import { planDispatch } from '../dispatch.ts'
import { t, tn } from '../../i18n.ts'

// Average minutes between two timestamps across orders that have both.
function avgMinutes(list, from, to) {
  const d = list.filter(o => o[from] && o[to]).map(o => (new Date(o[to]).getTime() - new Date(o[from]).getTime()) / 60000).filter(m => m >= 0);
  return d.length ? d.reduce((a, b) => a + b, 0) / d.length : null;
}
const isToday = (iso) => !!iso && new Date(iso).toDateString() === new Date().toDateString();
// Whose stop an order is: by login, since two drivers can share a name. The offline demo has names only.
const drives = (d, o) => d.userId && o.driverId ? o.driverId === d.userId : o.driver === d.name;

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
  // Resolves with the pairs that were assigned and why the others were not.
  const assign = async (pairs) => {
    if (mzApp.current?.live) {
      const done = [], failed = [];
      for (const [order, drv] of pairs) {
        if (!drv?.userId) { failed.push(t("{name} has no login yet", { name: drv?.name || t("Driver") })); continue; }
        try { await api.assignDriver(order.apiId, drv.userId); done.push([order, drv]); }
        catch (ex) { failed.push(ex?.code === "WRONG_STAGE" ? t("This order has already moved on.") : t(ex?.message || "Assign failed")); }
      }
      await mzApp.current.reload();
      return { done, failed };
    }
    const names = new Map(pairs.map(([o, d]) => [o.id, d.name]));
    setOrders(prev => prev.map(o => names.has(o.id) ? { ...o, driver: names.get(o.id) } : o));
    return { done: pairs, failed: [] };
  };
  const dispatch = async (id, driverId) => {
    const o = orders.find(x => x.id === id), d = drivers.find(x => x.id === driverId);
    if (!o || !d) return;
    const { failed } = await assign([[o, d]]);
    if (failed.length) toast(failed[0], { kind: "danger" });
  };

  // Auto-assign what is still waiting (picked before any driver was active): the
  // same rule as the server applies at picking — the zone's driver, else the least busy.
  const autoAssign = async () => {
    if (!drivers.length) { toast(t("Invite a driver first (Team → Invite employee)"), { kind: "warn" }); return; }
    if (!readyToDispatch.length) { toast(t("Nothing waiting for a driver")); return; }
    // As on the server: a driver who hasn't joined yet can't take a delivery.
    const pairs = planDispatch(readyToDispatch, drivers.filter(d => d.status !== "invited"), d => inTransit.filter(o => drives(d, o)).length);
    setBusy(true);
    try {
      // Only what was really assigned is counted; the rest is reported with its reason.
      const { done, failed } = await assign(pairs);
      if (done.length) toast(tn(done.length, "1 order assigned to {drivers}", "{n} orders assigned to {drivers}", { drivers: tn(new Set(done.map(p => p[1].name)).size, "1 driver", "{n} drivers") }), { kind: "ok" });
      if (failed.length) toast(tn(failed.length, "1 order couldn't be assigned: {reason}", "{n} orders couldn't be assigned: {reason}", { reason: failed[0] }), { kind: "danger", ttl: 9000 });
      if (done.length) setTab("active");
    }
    finally { setBusy(false); }
  };

  const routes = drivers.map(d => ({ driver: d, stops: inTransit.filter(o => drives(d, o)) })).filter(r => r.stops.length);
  // Only the Owner sees Dispatch, and only the Owner may give a delivery to another driver.
  const move = async (id, driverId) => {
    const o = orders.find(x => x.id === id), d = drivers.find(x => x.id === driverId);
    if (!o || !d || drives(d, o)) return;
    const { done, failed } = await assign([[o, d]]);
    if (done.length) toast(t("{code} moved to {name}", { code: o.id, name: d.name }), { kind: "ok" });
    if (failed.length) toast(failed[0], { kind: "danger" });
  };

  return (<>
    <PageHead title={t("Dispatch & routes")} sub={`${t("{n} in transit", { n: inTransit.length })} · ${t("{n} ready to dispatch", { n: readyToDispatch.length })} · ${tn(drivers.length, "1 driver", "{n} drivers")}`} actions={
      <button className="btn-accent btn" onClick={autoAssign} disabled={busy}><Icon name="bolt" />{busy ? t("Assigning…") : t("Auto-assign routes")}</button>
    } />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">{t("In transit")}</div><div className="kpi-val tnum">{inTransit.length}</div><div className="kpi-foot">{tn(routes.length, "on 1 route", "across {n} routes")}</div><div className="kpi-ic"><Icon name="truck" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Ready to dispatch")}</div><div className="kpi-val tnum" style={readyToDispatch.length ? { color: "var(--warn)" } : undefined}>{readyToDispatch.length}</div><div className="kpi-foot">{readyToDispatch.length ? t("waiting on a driver") : t("nothing waiting")}</div><div className="kpi-ic"><Icon name="pkg" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Delivered today")}</div><div className="kpi-val tnum">{deliveredToday.length}</div><div className="kpi-foot">{t("{n} delivered in total", { n: delivered.length })}</div><div className="kpi-ic"><Icon name="check" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Pick to door")}</div><div className="kpi-val tnum">{pickToDoor == null ? "—" : fmtDuration(pickToDoor)}</div><div className="kpi-foot">{t("average, picked → delivered")}</div><div className="kpi-ic"><Icon name="clock" size={20} /></div></div>
      </div>

      <div className="seg seg-pill" style={{ width: "fit-content" }}>
        <button aria-pressed={tab==="active"} onClick={() => setTab("active")}>{t("Active routes")} ({inTransit.length})</button>
        <button aria-pressed={tab==="dispatch"} onClick={() => setTab("dispatch")}>{t("Awaiting dispatch")} ({readyToDispatch.length})</button>
        <button aria-pressed={tab==="done"} onClick={() => setTab("done")}>{t("Completed")} ({delivered.length})</button>
      </div>

      {tab === "active" && (
        routes.length === 0
          ? <EmptyState icon="truck" title={t("No active routes")} body={readyToDispatch.length ? tn(readyToDispatch.length, "1 picked order is waiting — use Auto-assign routes or pick a driver in the Awaiting tab.", "{n} picked orders are waiting — use Auto-assign routes or pick a driver in the Awaiting tab.") : t("Orders appear here once the warehouse has picked them and a driver is assigned.")} />
          : <div className="dsp-routes">{routes.map(r => <DriverRouteCard key={r.driver.id} driver={r.driver} drivers={drivers} stops={r.stops} depot={depot} businesses={businesses} onOpen={setOpenOrder} onMove={move} />)}</div>
      )}

      {tab === "dispatch" && (
        readyToDispatch.length === 0 ? <EmptyState icon="pkg" title={t("No orders awaiting")} body={t("Picked orders get a driver by themselves: the driver of the shop's zone, or the one with the fewest deliveries. They wait here only when no driver is active.")} /> :
        <div className="tbl-scroll"><table className="emp-table">
          <thead><tr><th>{t("Order")}</th><th>{t("Business")}</th><th>{t("Items")}</th><th>{t("Total")}</th><th>{t("Priority")}</th><th>{t("Assign driver")}</th></tr></thead>
          <tbody>
            {readyToDispatch.map(o => (
              <tr key={o.id} className="emp-row">
                <td className="mono"><b>{o.id}</b></td>
                <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={26} /><div><div style={{ fontWeight: 500, fontSize: 13 }}>{o.client.name}</div><div style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.client.city}</div></div></div></td>
                <td>{o.items}</td>
                <td className="mono"><b>{eur(o.total)}</b></td>
                <td>{o.priority === "High" ? <Pill kind="warn">{t("High")}</Pill> : <Pill>{t("Normal")}</Pill>}</td>
                <td>
                  <select className="mini-select" defaultValue="" onChange={e => e.target.value && dispatch(o.id, e.target.value)}>
                    <option value="">{t("— Pick driver —")}</option>
                    {drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}

      {tab === "done" && (
        delivered.length === 0 ? <EmptyState icon="check" title={t("No deliveries yet")} body={t("Completed deliveries will appear here.")} /> :
        <div className="tbl-scroll"><table className="emp-table">
          <thead><tr><th>{t("Order")}</th><th>{t("Business")}</th><th>{t("Driver")}</th><th>{t("Total")}</th><th>{t("When")}</th><th></th></tr></thead>
          <tbody>{delivered.slice().reverse().map(o => (
            <tr key={o.id} className="emp-row" onClick={() => setOpenOrder(o)}>
              <td className="mono"><b>{o.id}</b></td>
              <td>{o.client.name}</td>
              <td>{o.driver || "—"}</td>
              <td className="mono"><b>{eur(o.total)}</b></td>
              <td style={{ fontSize: 12.5, color: "var(--ink-3)" }}>{o.deliveredAt ? fmtDate(o.deliveredAt) : o.placed}</td>
              <td style={{ textAlign: "right" }}><Pill kind="ok" dot>{t("Delivered")}</Pill></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>

    {openOrder && <OrderDetail order={openOrder} role="manager" products={current.PRODUCTS} businesses={businesses} onClose={() => setOpenOrder(null)} />}
  </>);
}

function DriverRouteCard({ driver, drivers, stops, depot, businesses, onOpen, onMove }) {
  const route = usePlannedRoute(stops.map(o => orderStop(o, businesses)), depot);
  // Route order; a shop with several orders is one stop, its orders listed together.
  const ordered = route ? route.stops.flatMap(s => (s.ids || [s.id]).map(id => stops.find(o => o.id === id))).filter(Boolean) : stops;
  const shops = new Set(stops.map(o => o.clientId || o.client.name)).size;
  return (
    <div className="dispatch-route dsp-card">
      <div className="dispatch-route-hd">
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <div className="role-av" style={{ background: driver.color, width: 38, height: 38, borderRadius: 10, fontSize: 12 }}>{initials(driver.name)}</div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{driver.name}</div>
            <div style={{ fontSize: 12.5, color: "var(--ink-3)" }}>{tn(shops, "1 stop", "{n} stops")}{route ? ` · ${km(route.km)} · ${fmtDuration(route.minutes)}` : ` · ${t("planning…")}`}</div>
          </div>
        </div>
        {route && <a className="btn btn-sm" href={googleMapsUrl(route)} target="_blank" rel="noreferrer"><Icon name="truck" size={11} />{t("Open in Maps")}</a>}
      </div>
      <RouteMap route={route} height={240} />
      <div className="dispatch-stops">
        {ordered.map((o, i) => (
          <div key={o.id} className="route-stop" onClick={() => onOpen(o)} style={{ cursor: "pointer" }}>
            <div className="route-stop-n">{i + 1}</div>
            <div style={{ flex: 1 }}><div style={{ fontWeight: 500, fontSize: 13 }}>{o.client.name}</div><div style={{ fontSize: 12, color: "var(--ink-3)" }}>{o.client.city} · <span className="mono">{o.id}</span> · {eur(o.total)}</div></div>
            {drivers.length > 1
              ? <select className="mini-select dsp-move" aria-label={t("Driver for {code}", { code: o.id })} value={driver.id} onClick={e => e.stopPropagation()} onChange={e => onMove(o.id, e.target.value)}>
                  {drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              : <Pill kind="accent" dot>{t("On route")}</Pill>}
          </div>
        ))}
      </div>
    </div>
  );
}

export { DeliveriesScreen };
