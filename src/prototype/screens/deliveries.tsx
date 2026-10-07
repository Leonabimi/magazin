// screens/deliveries.jsx — Dispatch screen

import * as React from 'react'
import api from '../../api.ts'
import { OrderDetail } from './order-detail.tsx'
import { EmptyState, PageHead } from './shared.tsx'
import { Avatar, Icon, Pill } from '../ui.tsx'
import { current, mzApp, toast } from '../runtime.ts'
import type { Employee, Setter, UIOrder } from '../types.ts'
import { errorMessage } from '../types.ts'

function DeliveriesScreen({ orders, setOrders, employees }: { orders: UIOrder[]; setOrders: Setter<UIOrder[]>; employees: Employee[] }) {
  const drivers = employees.filter(e => e.role === "driver");
  // "Ready to dispatch" = picked (stage=delivery) but no driver assigned yet.
  // "In transit" = stage=delivery and driver assigned.
  const readyToDispatch = orders.filter(o => o.stage === "delivery" && !o.driver);
  const inTransit = orders.filter(o => o.stage === "delivery" && o.driver);
  const delivered = orders.filter(o => o.stage === "delivered");
  const [tab, setTab] = React.useState("active");
  const [openOrder, setOpenOrder] = React.useState<UIOrder | null>(null);

  // Dispatch only assigns a driver; stage stays at `delivery`. Stock decrement
  // already happened when the warehouse marked the order picked.
  const dispatch = async (id: string, driverName: string) => {
    if (mzApp.current?.live) {
      const order = orders.find(o => o.id === id);
      const drv = drivers.find(d => d.name === driverName);
      if (order && drv?.userId) {
        try { await api.assignDriver(order.apiId!, drv.userId); await mzApp.current.reload(); }
        catch (ex) { toast(errorMessage(ex, "Assign failed"), { kind: "danger" }); }
      }
      return;
    }
    setOrders(prev => prev.map(o => o.id === id ? { ...o, driver: driverName } : o));
  };

  const routes = drivers.map((d, i) => {
    const stops = inTransit.filter(o => o.driver === d.name);
    return { driver: d, stops, distance: stops.length * 6.4, eta: stops.length * 28 };
  });

  return (<>
    <PageHead title={<>Dispatch <em>& routes</em></>} sub={`${inTransit.length} in transit · ${readyToDispatch.length} ready to dispatch`} actions={
      <button className="btn-accent btn"><Icon name="bolt" />Auto-assign routes</button>
    } />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">In transit</div><div className="kpi-val tnum">{inTransit.length}</div><div className="kpi-foot">across {routes.filter(r=>r.stops.length).length} routes</div><div className="kpi-ic"><Icon name="truck" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Ready to dispatch</div><div className="kpi-val tnum">{readyToDispatch.length}</div><div className="kpi-foot">waiting on driver</div><div className="kpi-ic"><Icon name="pkg" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Delivered today</div><div className="kpi-val tnum">{delivered.length}</div><div className="kpi-foot">100% on-time</div><div className="kpi-ic"><Icon name="check" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Avg delivery</div><div className="kpi-val tnum">42m</div><div className="kpi-foot">from dispatch to door</div><div className="kpi-ic"><Icon name="clock" size={20} /></div></div>
      </div>

      <div className="seg seg-pill" style={{ width: "fit-content" }}>
        <button aria-pressed={tab==="active"} onClick={() => setTab("active")}>Active routes ({inTransit.length})</button>
        <button aria-pressed={tab==="dispatch"} onClick={() => setTab("dispatch")}>Awaiting dispatch ({readyToDispatch.length})</button>
        <button aria-pressed={tab==="done"} onClick={() => setTab("done")}>Completed ({delivered.length})</button>
      </div>

      {tab === "active" && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          {routes.filter(r => r.stops.length > 0).map(r => (
            <div key={r.driver.id} className="dispatch-route">
              <div className="dispatch-route-hd">
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <div className="role-av" style={{ background: r.driver.color, width: 38, height: 38, borderRadius: 10, fontSize: 12 }}>{r.driver.name.split(" ").map(s=>s[0]).slice(0,2).join("")}</div>
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{r.driver.name}</div>
                    <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{r.stops.length} stops · {r.distance.toFixed(1)} km · {Math.floor(r.eta/60)}h {r.eta%60}m</div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  <Pill kind="accent" dot>Live</Pill>
                  <button className="btn btn-sm"><Icon name="msg" size={11} />Message</button>
                </div>
              </div>
              <div className="dispatch-route-map">
                <div className="pod-route" />
                {r.stops.map((o, i) => <div key={o.id} className="route-pin" style={{ left: `${15 + i * 18}%`, top: `${40 + (i%2)*20}%` }}><span>{i+1}</span></div>)}
                <div className="pod-eta"><Icon name="clock" size={11} />ETA {r.eta}m</div>
              </div>
              <div className="dispatch-stops">
                {r.stops.map((o, i) => (
                  <div key={o.id} className="route-stop" onClick={() => setOpenOrder(o)} style={{ cursor: "pointer" }}>
                    <div className="route-stop-n">{i+1}</div>
                    <div style={{ flex: 1 }}><div style={{ fontWeight: 500, fontSize: 13 }}>{o.client.name}</div><div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.client.city} · {o.id} · €{o.total.toFixed(2)}</div></div>
                    <Pill kind="accent" dot>In transit</Pill>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {routes.filter(r=>r.stops.length).length === 0 && <EmptyState icon="truck" title="No active routes" body="Dispatch orders from the awaiting tab." />}
        </div>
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
              <td className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.placed}</td>
              <td style={{ textAlign: "right" }}><Pill kind="ok" dot>Delivered</Pill></td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>

    {openOrder && <OrderDetail order={openOrder} role="manager" products={current.PRODUCTS} onClose={() => setOpenOrder(null)} />}
  </>);
}

export { DeliveriesScreen };
