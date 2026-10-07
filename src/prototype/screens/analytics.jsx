// screens/analytics.jsx — business analytics

import { PageHead } from './shared.jsx'
import { Avatar, Icon } from '../ui.jsx'

function AnalyticsScreen({ orders, products, businesses, employees }) {
  const totalRev = orders.reduce((s,o)=>s+o.total,0);
  const delivered = orders.filter(o => o.stage === "delivered");
  const avgBasket = orders.length ? totalRev / orders.length : 0;

  // 14-day sparkline (synthetic but stable)
  const days = Array.from({ length: 14 }, (_, i) => ({
    day: i,
    rev: Math.round(800 + Math.sin(i * 0.6) * 400 + (i * 35) + (i % 3 === 0 ? 250 : 0)),
  }));
  const maxRev = Math.max(...days.map(d=>d.rev));
  const weekRev = days.slice(-7).reduce((s,d)=>s+d.rev,0);
  const prevWeekRev = days.slice(0, 7).reduce((s,d)=>s+d.rev,0);
  const growth = ((weekRev - prevWeekRev) / prevWeekRev) * 100;

  // top products
  const skuTotals = {};
  orders.forEach(o => o.lines.forEach(l => { skuTotals[l.sku] = (skuTotals[l.sku] || 0) + l.price * l.qty; }));
  const topSkus = Object.entries(skuTotals).sort((a,b)=>b[1]-a[1]).slice(0, 6).map(([sku, val]) => ({ sku, val, p: products.find(p=>p.sku===sku) }));
  const topVal = topSkus[0]?.val || 1;

  // top customers
  const custTotals = {};
  orders.forEach(o => { custTotals[o.client.id] = { client: o.client, total: (custTotals[o.client.id]?.total || 0) + o.total, count: (custTotals[o.client.id]?.count || 0) + 1 }; });
  const topCust = Object.values(custTotals).sort((a,b)=>b.total-a.total).slice(0, 6);

  // category mix
  const catTotals = {};
  orders.forEach(o => o.lines.forEach(l => { const p = products.find(p=>p.sku===l.sku); const cat = p?.cat || "Other"; catTotals[cat] = (catTotals[cat] || 0) + l.price * l.qty; }));
  const catEntries = Object.entries(catTotals).sort((a,b)=>b[1]-a[1]);
  const catTotal = catEntries.reduce((s,[,v])=>s+v,0);
  const catColors = ["#3B82F6","#10B981","#A855F7","#F59E0B","#EF4444","#06B6D4","#EC4899"];

  return (<>
    <PageHead title={<>Analytics <em>& insights</em></>} sub="Last 14 days · all channels" actions={
      <>
        <button className="btn"><Icon name="download" />Export</button>
        <div className="seg seg-pill"><button aria-pressed="true">14d</button><button>30d</button><button>90d</button><button>YTD</button></div>
      </>
    } />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">Revenue (14d)</div><div className="kpi-val tnum">€{totalRev.toFixed(0)}</div><div className="kpi-foot" style={{ color: growth >= 0 ? "var(--ok)" : "var(--danger)" }}>{growth >= 0 ? "▲" : "▼"} {Math.abs(growth).toFixed(1)}% vs prev</div><div className="kpi-ic"><Icon name="chart" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Orders</div><div className="kpi-val tnum">{orders.length}</div><div className="kpi-foot">{delivered.length} delivered</div><div className="kpi-ic"><Icon name="cart" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Avg basket</div><div className="kpi-val tnum">€{avgBasket.toFixed(0)}</div><div className="kpi-foot">across all customers</div><div className="kpi-ic"><Icon name="boxes" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Active customers</div><div className="kpi-val tnum">{Object.keys(custTotals).length}</div><div className="kpi-foot">of {businesses.length} total</div><div className="kpi-ic"><Icon name="company" size={20} /></div></div>
      </div>

      <div className="analytics-grid">
        <div className="card-x" style={{ gridColumn: "span 2" }}>
          <div className="card-x-hd"><h3>Revenue trend</h3><span className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>14 DAYS</span></div>
          <div className="rev-chart">
            <svg width="100%" height="220" viewBox="0 0 700 220" preserveAspectRatio="none">
              <defs>
                <linearGradient id="revFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                </linearGradient>
              </defs>
              {[0,1,2,3].map(i => <line key={i} x1="0" x2="700" y1={30 + i * 50} y2={30 + i * 50} stroke="var(--line)" strokeDasharray="3 5" />)}
              <path d={`M 0,${180 - (days[0].rev/maxRev)*150} ${days.map((d,i) => `L ${(i/(days.length-1))*700},${180 - (d.rev/maxRev)*150}`).join(" ")} L 700,200 L 0,200 Z`} fill="url(#revFill)" />
              <path d={`M 0,${180 - (days[0].rev/maxRev)*150} ${days.map((d,i) => `L ${(i/(days.length-1))*700},${180 - (d.rev/maxRev)*150}`).join(" ")}`} stroke="var(--accent)" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              {days.map((d,i) => <circle key={i} cx={(i/(days.length-1))*700} cy={180 - (d.rev/maxRev)*150} r="3.5" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />)}
            </svg>
          </div>
        </div>

        <div className="card-x">
          <div className="card-x-hd"><h3>Category mix</h3></div>
          <div className="cat-mix">
            <svg viewBox="0 0 36 36" width="140" height="140">
              {(() => {
                let acc = 0;
                return catEntries.map(([cat, val], i) => {
                  const pct = (val / catTotal) * 100;
                  const dash = `${pct} ${100 - pct}`;
                  const offset = 25 - acc;
                  acc += pct;
                  return <circle key={cat} cx="18" cy="18" r="15.9" fill="none" stroke={catColors[i % catColors.length]} strokeWidth="6" strokeDasharray={dash} strokeDashoffset={offset} transform="rotate(-90 18 18)" />;
                });
              })()}
              <text x="18" y="20" textAnchor="middle" fontSize="5" fontWeight="700" fill="var(--ink)">€{(catTotal/1000).toFixed(1)}k</text>
            </svg>
            <div className="cat-list">
              {catEntries.map(([cat, val], i) => (
                <div key={cat} className="cat-row"><span className="dot" style={{ background: catColors[i % catColors.length] }} /><span style={{ flex: 1 }}>{cat}</span><span className="mono">{((val/catTotal)*100).toFixed(0)}%</span></div>
              ))}
            </div>
          </div>
        </div>

        <div className="card-x">
          <div className="card-x-hd"><h3>Top products</h3></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {topSkus.map(({sku, val, p}) => (
              <div key={sku} className="rank-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p?.name || sku}</div>
                  <div className="rank-bar"><i style={{ width: `${(val/topVal)*100}%` }} /></div>
                </div>
                <div className="mono" style={{ fontWeight: 600, minWidth: 70, textAlign: "right" }}>€{val.toFixed(0)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card-x">
          <div className="card-x-hd"><h3>Top customers</h3></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {topCust.map(({client, total, count}) => (
              <div key={client.id} className="rank-row">
                <Avatar name={client.name} color={client.color} size={28} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{client.name}</div>
                  <div style={{ fontSize: 11, color: "var(--ink-3)" }}>{count} order{count===1?"":"s"} · {client.city}</div>
                </div>
                <div className="mono" style={{ fontWeight: 600, minWidth: 70, textAlign: "right" }}>€{total.toFixed(0)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card-x">
          <div className="card-x-hd"><h3>Operations</h3></div>
          <div className="op-stats">
            <div><div className="lbl">Fulfillment rate</div><div className="val">98%</div><div className="bar"><i style={{ width: "98%" }} /></div></div>
            <div><div className="lbl">On-time delivery</div><div className="val">96%</div><div className="bar"><i style={{ width: "96%" }} /></div></div>
            <div><div className="lbl">Order accuracy</div><div className="val">99.2%</div><div className="bar"><i style={{ width: "99%" }} /></div></div>
            <div><div className="lbl">First-pass invoice</div><div className="val">94%</div><div className="bar"><i style={{ width: "94%" }} /></div></div>
          </div>
        </div>
      </div>
    </div>
  </>);
}

export { AnalyticsScreen };
