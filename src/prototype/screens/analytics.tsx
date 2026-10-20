// screens/analytics.tsx — business analytics from real order data

import * as React from 'react'
import { PageHead } from './shared.tsx'
import { Avatar, Icon } from '../ui.tsx'
import { delta, eur0, fmtDate, num1 } from '../format.ts'
import { standardVat } from '../country.ts'
import { lineNet, orderNet, soldLines } from '../margin.ts'
import { t, tn } from '../../i18n.ts'

const PERIODS = [{ id: "14", label: "14d", days: 14 }, { id: "30", label: "30d", days: 30 }, { id: "90", label: "90d", days: 90 }, { id: "ytd", label: t("YTD") }];
const DAY = 86400000;
const ts = (o) => o.placedAt ? Date.parse(String(o.placedAt).replace(" ", "T") + (String(o.placedAt).endsWith("Z") ? "" : "Z")) : null;

function AnalyticsScreen({ orders: allOrders, products, businesses }) {
  const [period, setPeriod] = React.useState("30");
  const [now] = React.useState(() => Date.now());
  const chartBox = React.useRef<HTMLDivElement>(null);
  const [chartW, setChartW] = React.useState(700);
  React.useEffect(() => {
    const el = chartBox.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setChartW(Math.max(260, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const P = PERIODS.find(x => x.id === period);
  // Year to date starts at midnight on 1 January on this device's clock, not in UTC.
  const start = P.id === "ytd" ? new Date(new Date(now).getFullYear(), 0, 1).getTime() : now - P.days * DAY;
  const span = now - start;
  const dated = allOrders.some(o => ts(o) != null);
  const live = allOrders.filter(o => o.stage !== "cancelled");
  const orders = dated ? live.filter(o => { const at = ts(o); return at != null && at >= start && at <= now; }) : live;
  const prevOrders = dated ? live.filter(o => { const at = ts(o); return at != null && at >= start - span && at < start; }) : [];

  // Revenue is shown without VAT (margin.ts → orderNet), and so is everything worked out from it below.
  const vat = standardVat();
  const totalRev = orders.reduce((s,o)=>s+orderNet(o, vat),0);
  const prevRev = prevOrders.reduce((s,o)=>s+orderNet(o, vat),0);
  const growth = delta(totalRev, prevRev);
  const delivered = orders.filter(o => o.stage === "delivered");
  const avgBasket = orders.length ? totalRev / orders.length : 0;

  // Revenue per bucket (days; weeks for YTD/90d) from real order dates.
  const bucketDays = P.id === "ytd" || P.id === "90" ? 7 : 1;
  const nB = Math.max(1, Math.ceil(span / (bucketDays * DAY)));
  const buckets = Array.from({ length: nB }, (_, i) => ({ t: start + i * bucketDays * DAY, rev: 0 }));
  orders.forEach(o => { const at = ts(o); if (at == null) return; const i = Math.min(nB - 1, Math.floor((at - start) / (bucketDays * DAY))); buckets[i].rev += orderNet(o, vat); });
  const maxRev = Math.max(1, ...buckets.map(d => d.rev));
  const niceMax = Math.ceil(maxRev / 50) * 50 || 50;
  // The chart is drawn at its real width (not a 700-wide drawing squeezed onto a phone),
  // so labels keep their size; the left margin fits the longest axis label.
  const yLabels = [0, 0.5, 1].map(f => eur0(niceMax * f));
  const left = 10 + Math.max(...yLabels.map(l => l.length)) * 6.5;
  const right = chartW - 12;
  const X = (i) => left + (nB === 1 ? 0 : (i / (nB - 1)) * (right - left));
  const Y = (v) => 180 - (v / niceMax) * 150;
  const tickIdx = [0, Math.floor((nB - 1) / 2), nB - 1].filter((v, i, arr) => arr.indexOf(v) === i);
  // top products
  const skuTotals: Record<string, number> = {};
  orders.forEach(o => soldLines(o).forEach(l => { skuTotals[l.sku] = (skuTotals[l.sku] || 0) + lineNet(l, vat); }));
  const topSkus = Object.entries(skuTotals).sort((a,b)=>b[1]-a[1]).slice(0, 6).map(([sku, val]) => ({ sku, val, p: products.find(p=>p.sku===sku) }));
  const topVal = topSkus[0]?.val || 1;

  // top customers
  const custTotals: Record<string, { client: { id: string; name: string; city?: string; color?: string }; total: number; count: number }> = {};
  orders.forEach(o => { custTotals[o.client.id] = { client: o.client, total: (custTotals[o.client.id]?.total || 0) + orderNet(o, vat), count: (custTotals[o.client.id]?.count || 0) + 1 }; });
  const topCust = Object.values(custTotals).sort((a,b)=>b.total-a.total).slice(0, 6);

  // category mix
  const catTotals: Record<string, number> = {};
  orders.forEach(o => soldLines(o).forEach(l => { const p = products.find(p=>p.sku===l.sku); const cat = p?.cat || "Other"; catTotals[cat] = (catTotals[cat] || 0) + lineNet(l, vat); }));
  const catEntries = Object.entries(catTotals).sort((a,b)=>b[1]-a[1]);
  const catTotal = catEntries.reduce((s,[,v])=>s+v,0);
  const catColors = ["var(--accent)", "#10B981", "#A855F7", "#F59E0B", "#EF4444", "#06B6D4", "#EC4899"];
  const cancelled = allOrders.filter(o => o.stage === "cancelled" && (!dated || (ts(o) >= start && ts(o) <= now))).length;
  const avgItems = orders.length ? orders.reduce((s, o) => s + o.items, 0) / orders.length : 0;
  const ops = [
    { lbl: t("Delivered"), val: orders.length ? (delivered.length / orders.length) * 100 : 0, fmt: v => `${v.toFixed(0)}%`, sub: t("{n} of {total} orders", { n: delivered.length, total: orders.length }) },
    { lbl: t("Cancelled"), val: (orders.length + cancelled) ? (cancelled / (orders.length + cancelled)) * 100 : 0, fmt: v => `${v.toFixed(0)}%`, sub: tn(cancelled, "1 order", "{n} orders"), bad: true },
    { lbl: t("Items per order"), val: avgItems, fmt: num1, sub: t("average"), noBar: true },
    { lbl: t("Active customers"), val: businesses.length ? (Object.keys(custTotals).length / businesses.length) * 100 : 0, fmt: v => `${v.toFixed(0)}%`, sub: t("{n} of {total} ordered", { n: Object.keys(custTotals).length, total: businesses.length }) },
  ];

  return (<>
    <PageHead title={t("Analytics")} sub={`${fmtDate(start)} – ${fmtDate(now)} · ${t("cancelled orders excluded")}`} actions={
      <div className="seg seg-pill" role="group" aria-label={t("Period")}>{PERIODS.map(x => <button key={x.id} aria-pressed={period === x.id} onClick={() => setPeriod(x.id)}>{x.label}</button>)}</div>
    } />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">{t("Revenue excl. VAT")}</div><div className="kpi-val tnum">{eur0(totalRev)}</div><div className={`kpi-foot${growth.flat ? " delta-flat" : ""}`} style={growth.flat ? null : { color: growth.up ? "var(--ok)" : "var(--danger)" }}>{growth.label}{dated && !growth.flat ? ` ${t("vs previous period")}` : growth.label === "—" ? ` ${t("no earlier data")}` : ""}</div><div className="kpi-ic"><Icon name="chart" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Orders")}</div><div className="kpi-val tnum">{orders.length}</div><div className="kpi-foot">{t("{n} delivered", { n: delivered.length })}</div><div className="kpi-ic"><Icon name="cart" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Avg basket excl. VAT")}</div><div className="kpi-val tnum">{eur0(avgBasket)}</div><div className="kpi-foot">{t("across all customers")}</div><div className="kpi-ic"><Icon name="boxes" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Active customers")}</div><div className="kpi-val tnum">{Object.keys(custTotals).length}</div><div className="kpi-foot">{t("of {n} total", { n: businesses.length })}</div><div className="kpi-ic"><Icon name="company" size={20} /></div></div>
      </div>

      <div className="analytics-grid">
        <div className="card-x analytics-wide">
          <div className="card-x-hd"><h3>{bucketDays === 7 ? t("Revenue excl. VAT per week") : t("Revenue excl. VAT per day")}</h3><span style={{ fontSize: 13, color: "var(--ink-3)" }}>{dated ? tn(orders.length, "1 order", "{n} orders") : t("order dates unavailable")}</span></div>
          <div className="rev-chart" ref={chartBox}>
            <svg width="100%" height="230" viewBox={`0 0 ${chartW} 230`} role="img" aria-label={t("Revenue chart")}>
              <defs>
                <linearGradient id="revFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                </linearGradient>
              </defs>
              {[0, 0.5, 1].map((f, k) => <g key={f}><line x1={left} x2={right} y1={Y(niceMax * f)} y2={Y(niceMax * f)} stroke="var(--line)" strokeDasharray="3 5" /><text x={left - 6} y={Y(niceMax * f) + 4} textAnchor="end" fontSize="11" fill="var(--ink-3)">{yLabels[k]}</text></g>)}
              <path d={`M ${X(0)},${Y(buckets[0].rev)} ${buckets.map((d,i) => `L ${X(i)},${Y(d.rev)}`).join(" ")} L ${X(nB - 1)},180 L ${X(0)},180 Z`} fill="url(#revFill)" />
              <path d={`M ${X(0)},${Y(buckets[0].rev)} ${buckets.map((d,i) => `L ${X(i)},${Y(d.rev)}`).join(" ")}`} stroke="var(--accent)" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              {buckets.map((d,i) => d.rev > 0 && <circle key={i} cx={X(i)} cy={Y(d.rev)} r="3.5" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />)}
              {tickIdx.map(i => <text key={i} x={X(i)} y="210" textAnchor={i === 0 ? "start" : i === nB - 1 ? "end" : "middle"} fontSize="11" fill="var(--ink-3)">{fmtDate(buckets[i].t, { year: false })}</text>)}
            </svg>
          </div>
        </div>

        <div className="card-x">
          <div className="card-x-hd"><h3>{t("Category mix")}</h3><span style={{ fontSize: 13, color: "var(--ink-3)" }}>{t("excl. VAT")}</span></div>
          <div className="cat-mix">
            <svg viewBox="0 0 36 36" width="140" height="140" role="img" aria-label={t("Category mix")}>
              {catEntries.map(([cat, val], i) => {
                const pct = (val / catTotal) * 100;
                const before = catEntries.slice(0, i).reduce((a, [, v]) => a + (v / catTotal) * 100, 0);
                return <circle key={cat} cx="18" cy="18" r="14" fill="none" stroke={catColors[i % catColors.length]} strokeWidth="5" pathLength="100" strokeDasharray={`${pct} ${100 - pct}`} strokeDashoffset={25 - before} transform="rotate(-90 18 18)" />;
              })}
              <text x="18" y="20" textAnchor="middle" fontSize="4.5" fontWeight="700" fill="var(--ink)">{eur0(catTotal)}</text>
            </svg>
            <div className="cat-list">
              {catEntries.map(([cat, val], i) => (
                <div key={cat} className="cat-row"><span className="dot" style={{ background: catColors[i % catColors.length] }} /><span style={{ flex: 1 }}>{t(cat)}</span><span className="tnum">{((val/catTotal)*100).toFixed(0)}%</span></div>
              ))}
            </div>
          </div>
        </div>

        <div className="card-x">
          <div className="card-x-hd"><h3>{t("Top products")}</h3><span style={{ fontSize: 13, color: "var(--ink-3)" }}>{t("by revenue excl. VAT")}</span></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {topSkus.map(({sku, val, p}) => (
              <div key={sku} className="rank-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{p?.name || sku}</div>
                  <div className="rank-bar"><i style={{ width: `${(val/topVal)*100}%` }} /></div>
                </div>
                <div className="tnum" style={{ fontWeight: 600, minWidth: 70, textAlign: "right" }}>{eur0(val)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card-x">
          <div className="card-x-hd"><h3>{t("Top customers")}</h3><span style={{ fontSize: 13, color: "var(--ink-3)" }}>{t("by revenue excl. VAT")}</span></div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {topCust.map(({client, total, count}) => (
              <div key={client.id} className="rank-row">
                <Avatar name={client.name} color={client.color} size={28} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{client.name}</div>
                  <div style={{ fontSize: 11, color: "var(--ink-3)" }}>{tn(count, "1 order", "{n} orders")} · {client.city}</div>
                </div>
                <div className="tnum" style={{ fontWeight: 600, minWidth: 70, textAlign: "right" }}>{eur0(total)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card-x">
          <div className="card-x-hd"><h3>{t("Operations")}</h3></div>
          <div className="op-stats">
            {ops.map(o => (
              <div key={o.lbl}><div className="lbl">{o.lbl}</div><div className="val">{o.fmt(o.val)} <small style={{ fontSize: 12, fontWeight: 400, color: "var(--ink-3)" }}>{o.sub}</small></div>{!o.noBar && <div className="bar"><i style={{ width: `${Math.min(100, o.val)}%`, background: o.bad && o.val > 0 ? "var(--danger)" : undefined }} /></div>}</div>
            ))}
          </div>
        </div>
      </div>
    </div>
  </>);
}

export { AnalyticsScreen };
