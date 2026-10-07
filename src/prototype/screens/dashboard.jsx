// screens/dashboard.jsx

function Dashboard({ onOpenOrder, onNav }) {
  const today = window.ORDERS;
  const pending = today.filter(o => o.stage === "pending").length;
  const onRoute = today.filter(o => o.stage === "delivery").length;
  const lowStock = window.PRODUCTS.filter(p => p.stock < p.par * 0.4);

  return (
    <>
      <div className="page-hd">
        <div>
          <h1>Operations · Today</h1>
          <div className="sub">Monday, 11 May 2026 · BCN-Central warehouse</div>
        </div>
        <div className="actions">
          <button className="btn"><Icon name="download" />Export</button>
          <button className="btn-primary btn"><Icon name="plus" />New order</button>
        </div>
      </div>
      <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>

        {/* KPIs */}
        <div className="kpi-grid">
          <Kpi label="Revenue today" value="€14,820" delta="+8.4%" up sub="vs. last Mon" spark={[6,8,7,9,11,10,14]} />
          <Kpi label="Orders processed" value="42" sub="22 still open" delta="+12" up spark={[3,5,4,6,8,9,7]} />
          <Kpi label="On-time delivery" value="96.4" suffix="%" delta="-0.6pp" sub="rolling 7d" spark={[97,96,98,97,96,97,96]} />
          <Kpi label="Stock health" value="83" suffix="%" delta="3 low" sub="4 SKUs below par" warn spark={[88,87,86,84,84,83,83]} />
        </div>

        {/* Hero row: Pipeline + AI insights */}
        <div style={{ display: "grid", gridTemplateColumns: "1.7fr 1fr", gap: 16 }}>
          <div className="card">
            <div className="card-hd">
              <h3>Order pipeline</h3>
              <span className="meta">Today · 11 May</span>
              <div className="actions">
                <button className="btn btn-sm btn-ghost" onClick={() => onNav("orders")}>Open board <Icon name="chevron" size={12} /></button>
              </div>
            </div>
            <div style={{ padding: 16 }}>
              <FunnelPipe />
            </div>
          </div>
          <div className="card">
            <div className="card-hd">
              <h3 style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <Icon name="sparkle" size={14} /> AI insights
              </h3>
              <span className="meta">Updated 2m ago</span>
            </div>
            <div style={{ padding: 4 }}>
              <Insight tone="warn" title="3 SKUs will stock-out in 5 days" body="Cava Brut, Préssec 1L, Voll-Damm — reorder by Wed. Suggested PO drafted." />
              <Insight tone="info"  title="Hotel Marítim trending +24%" body="Place a soft credit-limit review; auto-suggest case upsell on next visit." />
              <Insight tone="ok"    title="Route N is 18 min faster" body="Try the Maresme-coastal alternate Tue–Thu. Save ≈ €42/day on fuel." />
            </div>
          </div>
        </div>

        {/* Today's deliveries + recent orders */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: 16 }}>
          <div className="card">
            <div className="card-hd">
              <h3>Live deliveries</h3>
              <span className="meta">{onRoute} on route · 1 idle</span>
              <div className="actions">
                <button className="btn btn-sm btn-ghost" onClick={() => onNav("deliveries")}>Dispatch <Icon name="chevron" size={12} /></button>
              </div>
            </div>
            <div>
              {window.DRIVERS.map(d => (
                <div className="list-row" key={d.id}>
                  <Avatar name={d.name} color={d.color} size={28} />
                  <div className="grow">
                    <div className="title">{d.name} <span className="muted mono" style={{ fontWeight: 400, color: "var(--ink-3)", fontSize: 11.5, marginLeft: 4 }}>· {d.van}</span></div>
                    <div className="sub">{d.route}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <Pill kind={d.status === "Idle" ? "" : d.status === "Loading" ? "warn" : "info"} dot>{d.status}</Pill>
                    <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", marginTop: 4 }}>{d.load}/{d.cap} stops</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="card">
            <div className="card-hd">
              <h3>Awaiting approval</h3>
              <span className="meta tnum">{pending} orders · €2,841</span>
              <div className="actions">
                <button className="btn btn-sm btn-ghost" onClick={() => onNav("orders")}>All orders <Icon name="chevron" size={12} /></button>
              </div>
            </div>
            <table className="tbl">
              <thead><tr>
                <th style={{ width: 90 }}>Order</th>
                <th>Client</th>
                <th style={{ width: 70 }}>Items</th>
                <th className="num" style={{ width: 110 }}>Total</th>
                <th style={{ width: 90 }}>Priority</th>
                <th style={{ width: 70 }}></th>
              </tr></thead>
              <tbody>
                {today.filter(o => o.stage === "pending").map(o => (
                  <tr key={o.id} onClick={() => onOpenOrder(o.id)} style={{ cursor: "default" }}>
                    <td className="mono">{o.id}</td>
                    <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={o.client.name} color={o.client.color} size={22} />{o.client.name}</div></td>
                    <td className="num muted">{o.items}</td>
                    <td className="num">{fmtMoney(o.total)}</td>
                    <td>{o.priority === "High" ? <Pill kind="danger">High</Pill> : o.priority === "Low" ? <Pill>Low</Pill> : <Pill kind="info">Normal</Pill>}</td>
                    <td><button className="btn btn-sm">Review</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Charts row */}
        <div style={{ display: "grid", gridTemplateColumns: "1.4fr 1fr 1fr", gap: 16 }}>
          <div className="card">
            <div className="card-hd"><h3>Revenue · last 14 days</h3><span className="meta">€ thousand</span></div>
            <div style={{ padding: "16px 20px" }}>
              <BarChart data={[8,10,12,11,9,7,4, 9,11,13,12,15,10,14]} highlight={13} />
              <div className="bars-x">
                <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span>
                <span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Today</span>
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-hd"><h3>Top categories</h3><span className="meta">By revenue</span></div>
            <div style={{ padding: 16, display: "flex", gap: 18, alignItems: "center" }}>
              <div className="donut" style={{ "--seg1": "var(--accent)", "--seg2": "var(--info)", "--seg3": "var(--ok)", "--p1": "42%", "--p2": "68%" }}>
                <div className="donut-c"><div style={{ textAlign: "center" }}><div className="mono" style={{ fontSize: 18, fontWeight: 600 }}>€42K</div><div style={{ fontSize: 10, color: "var(--ink-3)", marginTop: 2 }}>WEEK</div></div></div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 12.5, flex: 1 }}>
                <LegRow color="var(--accent)" label="Beer" v="42%" />
                <LegRow color="var(--info)"   label="Wine & Cava" v="26%" />
                <LegRow color="var(--ok)"     label="Soft & Water" v="32%" />
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-hd"><h3>Activity</h3><span className="meta">Live</span></div>
            <div style={{ padding: "8px 16px 14px", maxHeight: 220, overflow: "auto" }}>
              {window.ACTIVITY.slice(0, 6).map((a, i) => (
                <div className="log-item" key={i}>
                  <div className="ts">{a.t}</div>
                  <div className="ic-ring" style={{ color: a.kind === "warn" ? "var(--warn)" : a.kind === "ok" ? "var(--ok)" : a.kind === "order" ? "var(--accent)" : "var(--info)" }}>
                    <Icon name={a.kind === "warn" ? "alert" : a.kind === "ok" ? "check" : a.kind === "order" ? "cart" : "bell"} size={11} />
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ color: "var(--ink-2)" }}>{a.msg}</div>
                    <div style={{ fontSize: 11, color: "var(--ink-3)" }}>{a.who}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

      </div>
    </>
  );
}

function Kpi({ label, value, suffix, delta, up, warn, sub, spark }) {
  return (
    <div className="kpi">
      <div className="kpi-lbl">{label}</div>
      <div className="kpi-val">{value}{suffix && <small>{suffix}</small>}</div>
      <div className="kpi-foot">
        {delta && <span className={`kpi-delta ${warn ? "" : up ? "up" : "down"}`}>{delta}</span>}
        <span>·</span>
        <span>{sub}</span>
      </div>
      {spark && <Spark data={spark} />}
    </div>
  );
}

function Spark({ data }) {
  const max = Math.max(...data); const min = Math.min(...data);
  const w = 84, h = 28;
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - ((v - min) / (max - min || 1)) * h}`).join(" ");
  return <svg className="kpi-spark" width={w} height={h}><polyline fill="none" stroke="var(--accent)" strokeWidth="1.5" points={pts} /></svg>;
}

function FunnelPipe() {
  const stages = window.STAGES;
  const counts = stages.map(s => window.ORDERS.filter(o => o.stage === s.id).length);
  const totals = stages.map(s => window.ORDERS.filter(o => o.stage === s.id).reduce((a, o) => a + o.total, 0));
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8 }}>
      {stages.map((s, i) => (
        <div key={s.id} style={{ background: "var(--surface-2)", border: "1px solid var(--line)", borderRadius: 8, padding: 14, position: "relative" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--mono)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
            <span style={{ width: 6, height: 6, borderRadius: "50%", background: s.dot }} />
            {s.label.split(" ")[0]}
          </div>
          <div style={{ fontSize: 24, fontWeight: 600, marginTop: 8, letterSpacing: "-0.02em", fontFamily: "var(--mono)" }}>{counts[i]}</div>
          <div style={{ fontSize: 11.5, color: "var(--ink-3)", marginTop: 2, fontFamily: "var(--mono)" }}>{fmtMoney(totals[i])}</div>
          {i < stages.length - 1 && (
            <Icon name="chevron" size={12} className="" />
          )}
        </div>
      ))}
    </div>
  );
}

function Insight({ tone, title, body }) {
  return (
    <div style={{ display: "flex", gap: 10, padding: "10px 14px", borderBottom: "1px dashed var(--line)" }}>
      <div style={{ width: 22, height: 22, borderRadius: 5, background: `var(--${tone}-soft)`, color: `var(--${tone})`, display: "grid", placeItems: "center", flexShrink: 0 }}>
        <Icon name={tone === "warn" ? "alert" : tone === "ok" ? "check" : "bolt"} size={12} />
      </div>
      <div>
        <div style={{ fontSize: 12.5, fontWeight: 500 }}>{title}</div>
        <div style={{ fontSize: 11.5, color: "var(--ink-3)", marginTop: 2, lineHeight: 1.45 }}>{body}</div>
      </div>
    </div>
  );
}

function BarChart({ data, highlight }) {
  const max = Math.max(...data);
  return (
    <div className="bars">
      {data.map((v, i) => (
        <div key={i} className={`bar ${i === highlight ? "accent" : ""}`} data-v={`€${v}K`} style={{ height: `${(v / max) * 100}%`, opacity: i < 7 ? 0.45 : 1 }} />
      ))}
    </div>
  );
}

function LegRow({ color, label, v }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
      <span style={{ width: 10, height: 10, borderRadius: 2, background: color }} />
      <span style={{ flex: 1 }}>{label}</span>
      <span className="mono" style={{ color: "var(--ink-3)" }}>{v}</span>
    </div>
  );
}

window.Dashboard = Dashboard;
