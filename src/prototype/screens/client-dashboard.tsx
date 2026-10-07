// screens/client-dashboard.jsx — business statistics dashboard for clients

import * as React from 'react'
import { STAGES } from '../data.tsx'
import { Icon, Pill } from '../ui.tsx'
import { toast } from '../runtime.ts'
import { CatIcon } from './products.tsx'
import { delta, displayName, eur0, fmtDate, productArt } from '../format.ts'
import type { CartLine, SessionUser, UIOrder, UIProduct } from '../types.ts'

interface ClientDashboardProps {
  biz: NonNullable<SessionUser['biz']>
  products: UIProduct[]
  orders: UIOrder[]
  addToCart: (sku: string, qty?: number) => void
  cart: CartLine[]
  onNavigate: (route: string) => void
  onOpenProduct: (p: UIProduct) => void
}

function ClientDashboard({ biz, products, orders, addToCart, cart, onNavigate, onOpenProduct }: ClientDashboardProps) {
  const [now] = React.useState(() => Date.now());
  const myOrders = orders.filter(o => o.clientId === biz.id);
  const active = myOrders.filter(o => o.stage !== "delivered");
  const delivered = myOrders.filter(o => o.stage === "delivered");
  const totalSpend = myOrders.reduce((s, o) => s + o.total, 0);
  const avgBasket = myOrders.length ? totalSpend / myOrders.length : 0;
  const tierSavings = ({ Silver: 0.04, Gold: 0.08, Platinum: 0.12 } as Record<string, number>)[biz.tier ?? ""] || 0.04;
  const savings = totalSpend * tierSavings;

  // 12-week spend trend from real order dates (oldest → newest week).
  const WEEK = 7 * 86400000;
  const placedTs = (o: UIOrder): number | null => o.placedAt ? Date.parse(String(o.placedAt).replace(" ", "T") + (String(o.placedAt).endsWith("Z") ? "" : "Z")) : null;
  const weeks = Array.from({ length: 12 }, (_, i) => ({ w: i, val: 0, n: 0, start: now - (12 - i) * WEEK }));
  myOrders.forEach(o => {
    const t = placedTs(o); if (t == null) return;
    const i = 11 - Math.floor((now - t) / WEEK);
    if (i >= 0 && i < 12) { weeks[i].val += o.total; weeks[i].n += 1; }
  });
  const maxW = Math.max(1, ...weeks.map(w => w.val));
  const spend12 = weeks.reduce((s, w) => s + w.val, 0);
  const last4 = weeks.slice(-4).reduce((s, w) => s + w.val, 0);
  const prev4 = weeks.slice(-8, -4).reduce((s, w) => s + w.val, 0);
  const trend = delta(last4, prev4);

  // top categories ordered (from this biz's orders)
  const catTotals: Record<string, number> = {};
  myOrders.forEach(o => o.lines.forEach(l => {
    const p = products.find(p => p.sku === l.sku);
    const c = p?.cat || "Other";
    catTotals[c] = (catTotals[c] || 0) + l.price * l.qty;
  }));
  const catEntries = Object.entries(catTotals).sort((a,b)=>b[1]-a[1]).slice(0, 5);
  const catSum = catEntries.reduce((s,[,v])=>s+v,0) || 1;
  const catColors = ["var(--accent)", "#10B981", "#A855F7", "#F59E0B", "#EC4899"];

  // reorder predictions — find SKUs ordered 3+ times and compute cadence
  const skuOrders: Record<string, { date: Date; qty: number }[]> = {};
  myOrders.forEach(o => o.lines.forEach(l => {
    if (!skuOrders[l.sku]) skuOrders[l.sku] = [];
    skuOrders[l.sku].push({ date: new Date(o.placed), qty: l.qty });
  }));
  const predictions = Object.entries(skuOrders)
    .map(([sku, hits]) => {
      if (hits.length < 2) return null;
      const sorted = hits.sort((a, b) => a.date.getTime() - b.date.getTime());
      const gaps: number[] = [];
      for (let i = 1; i < sorted.length; i++) gaps.push((sorted[i].date.getTime() - sorted[i - 1].date.getTime()) / (1000 * 60 * 60 * 24));
      const avgGap = gaps.reduce((s, g) => s + g, 0) / gaps.length;
      const last = sorted[sorted.length - 1].date;
      const daysSince = Math.floor((now - last.getTime()) / (1000 * 60 * 60 * 24));
      const avgQty = Math.round(sorted.reduce((s, h) => s + h.qty, 0) / sorted.length);
      const product = products.find(p => p.sku === sku);
      if (!product) return null;
      return { sku, product, avgGap: Math.round(avgGap), daysSince, avgQty, due: daysSince >= avgGap * 0.85 };
    })
    .filter((p): p is NonNullable<typeof p> => !!p && p.due)
    .sort((a, b) => b.daysSince / b.avgGap - a.daysSince / a.avgGap)
    .slice(0, 3);

  // most-ordered SKUs (from this biz's orders) — for reorder
  const skuTotals: Record<string, { count: number; last: string }> = {};
  myOrders.forEach(o => o.lines.forEach(l => {
    skuTotals[l.sku] = { count: (skuTotals[l.sku]?.count || 0) + l.qty, last: o.placed };
  }));
  const topSkus = Object.entries(skuTotals).sort((a,b)=>b[1].count-a[1].count).slice(0, 6)
    .map(([sku, d]) => ({ ...d, sku, product: products.find(p => p.sku === sku) }))
    .filter((x): x is typeof x & { product: UIProduct } => !!x.product);

  // if no order history yet, suggest popular products
  const suggestions = topSkus.length === 0 ? products.slice(0, 6).map(p => ({ sku: p.sku, count: 0, product: p })) : topSkus;

  // last 3 orders for quick reorder
  const recent = myOrders.slice(-3).reverse();

  const nextDelivery = active.find(o => o.stage === "delivery" || o.stage === "picking");
  const monthLabel = new Date().toLocaleString("en", { month: "long", year: "numeric" });

  return (
    <>
      <header className="cdash-hero">
        <div className="cdash-hero-bg">
          <div className="cdash-hero-orb o1" />
          <div className="cdash-hero-orb o2" />
          <div className="cdash-hero-grid" />
        </div>
        <div className="cdash-hero-body">
          <div className="cdash-hero-eyebrow"><span className="dot" />{monthLabel} · {biz.tier} tier</div>
          <h1>Hello, {displayName(biz.name)}</h1>
          <p>{myOrders.length} order{myOrders.length === 1 ? "" : "s"} · {eur0(totalSpend)} spent · {eur0(savings)} saved with {biz.tier} pricing</p>
          <div className="cdash-hero-cta">
            <button className="btn-accent btn btn-lg" onClick={() => onNavigate("catalog")}><Icon name="cart" size={13} />Browse catalog</button>
            {recent[0] && <button className="btn btn-lg btn-glass" onClick={() => addToCart && recent[0].lines.forEach(l => addToCart(l.sku, l.qty))}><Icon name="reorder" size={13} />Reorder last</button>}
          </div>
        </div>
        {nextDelivery && (
          <div className="cdash-hero-side">
            <div className="cdash-hero-side-eyebrow">Next delivery</div>
            <div className="cdash-hero-side-id mono">{nextDelivery.id}</div>
            <div className="cdash-hero-side-eta">
              <div className="big">{({ delivery: "On the way", picking: "Picking", approved: "Approved", pending: "Received" } as Record<string, string>)[nextDelivery.stage] || "Soon"}</div>
              <div className="lbl">{({ delivery: "The driver is on the way", picking: "Being picked at the warehouse", approved: "Approved, waiting for invoice", pending: "Waiting for approval" } as Record<string, string>)[nextDelivery.stage] || ""}</div>
            </div>
            <div className="cdash-hero-side-bar"><div className="seg" style={{ width: `${["pending","approved","picking","delivery","delivered"].indexOf(nextDelivery.stage) * 25 + 25}%` }} /></div>
            <button className="btn btn-sm btn-glass" onClick={() => onNavigate("tracking")}>Track live<Icon name="chevron" size={11} /></button>
          </div>
        )}
      </header>

      {predictions.length > 0 && (
        <section className="cdash-predict">
          <div className="cdash-predict-hd">
            <Icon name="sparkle" size={14} />
            <span>Time to reorder</span>
            <span className="mono" style={{ color: "var(--ink-3)", fontSize: 11 }}>Based on your order pattern</span>
          </div>
          <div className="cdash-predict-grid">
            {predictions.map(p => (
              <div key={p.sku} className="reorder-card" onClick={() => onOpenProduct(p.product)}>
                <div className="ic-tile"><Icon name="refresh" size={16} /></div>
                <div className="body">
                  <div className="title">{p.product.name}</div>
                  <div className="sub">You usually order every {p.avgGap}d · last: {p.daysSince}d ago · ×{p.avgQty}</div>
                </div>
                <button className="btn-accent btn btn-sm" onClick={e => { e.stopPropagation(); addToCart(p.sku, p.avgQty); toast(`${p.avgQty}× ${p.product.name} added to cart`, { kind: "ok" }); }}>
                  <Icon name="plus" size={11} />Reorder
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="cdash-kpis">
        <div className="cdash-kpi">
          <div className="hd"><div className="ic"><Icon name="cart" size={14} /></div><span>Spend · last 4 weeks</span></div>
          <div className="val">{eur0(last4)}</div>
          <div className={`foot${trend.flat ? " delta-flat" : ""}`} style={trend.flat ? undefined : { color: trend.up ? "var(--ok)" : "var(--ink-2)" }}>{trend.label === "—" ? "no earlier orders to compare" : `${trend.label} vs previous 4 weeks`}</div>
          <Sparkline data={weeks.map(w => w.val)} color="var(--accent)" />
        </div>
        <div className="cdash-kpi">
          <div className="hd"><div className="ic"><Icon name="boxes" size={14} /></div><span>Orders placed</span></div>
          <div className="val">{myOrders.length}</div>
          <div className="foot">{active.length} active · {delivered.length} delivered</div>
          <Sparkline data={weeks.map(w => w.n)} color="var(--accent)" />
        </div>
        <div className="cdash-kpi">
          <div className="hd"><div className="ic"><Icon name="chart" size={14} /></div><span>Average order</span></div>
          <div className="val">{eur0(avgBasket)}</div>
          <div className="foot">across all orders</div>
          <Sparkline data={weeks.map(w => w.n ? w.val / w.n : 0)} color="var(--accent)" />
        </div>
        <div className="cdash-kpi">
          <div className="hd"><div className="ic"><Icon name="tag" size={14} /></div><span>{biz.tier} savings</span></div>
          <div className="val">{eur0(savings)}</div>
          <div className="foot">{(tierSavings * 100).toFixed(0)}% vs retail pricing</div>
          <Sparkline data={weeks.map(w => w.val * tierSavings)} color="var(--accent)" />
        </div>
      </section>

      <section className="cdash-grid">
        <div className="card-x cdash-trend">
          <div className="card-x-hd">
            <div><h3>Spend trend</h3><div className="card-x-sub">Last 12 weeks · weekly total · {fmtDate(weeks[0].start, { year: false })} – today</div></div>
            <div className="tnum" style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" }}>{eur0(spend12)}</div>
          </div>
          <div className="cdash-trend-chart">
            <svg width="100%" height="180" viewBox="0 0 600 180" preserveAspectRatio="none">
              <defs>
                <linearGradient id="spendFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
                </linearGradient>
              </defs>
              {[0,1,2,3].map(i => <line key={i} x1="0" x2="600" y1={20 + i * 40} y2={20 + i * 40} stroke="var(--line)" strokeDasharray="3 4" />)}
              <path d={`M 0,${160 - (weeks[0].val/maxW)*130} ${weeks.map((d,i) => `L ${(i/(weeks.length-1))*600},${160 - (d.val/maxW)*130}`).join(" ")} L 600,180 L 0,180 Z`} fill="url(#spendFill)" />
              <path d={`M 0,${160 - (weeks[0].val/maxW)*130} ${weeks.map((d,i) => `L ${(i/(weeks.length-1))*600},${160 - (d.val/maxW)*130}`).join(" ")}`} stroke="var(--accent)" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              {weeks.map((d,i) => <circle key={i} cx={(i/(weeks.length-1))*600} cy={160 - (d.val/maxW)*130} r={i === weeks.length-1 ? 5 : 3} fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />)}
            </svg>
          </div>
        </div>

        <div className="card-x">
          <div className="card-x-hd"><div><h3>Top categories</h3><div className="card-x-sub">Where you spend most</div></div></div>
          {catEntries.length === 0 ? (
            <div className="cdash-empty"><Icon name="chart" size={20} />No category data yet</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {catEntries.map(([cat, val], i) => (
                <div key={cat} className="cdash-cat-row">
                  <div className="cdash-cat-dot" style={{ background: catColors[i] }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                      <span style={{ fontWeight: 500 }}>{cat}</span>
                      <span className="tnum">{eur0(val)}</span>
                    </div>
                    <div className="cdash-cat-bar"><i style={{ width: `${(val/catSum)*100}%`, background: catColors[i] }} /></div>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", width: 38, textAlign: "right" }}>{((val/catSum)*100).toFixed(0)}%</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="card-x">
        <div className="card-x-hd"><div><h3>{topSkus.length === 0 ? "Suggested for you" : "Frequently ordered"}</h3><div className="card-x-sub">{topSkus.length === 0 ? "Popular with similar businesses" : "Reorder in one tap"}</div></div><button className="btn btn-sm" onClick={() => onNavigate("catalog")}>Browse all<Icon name="chevron" size={11} /></button></div>
        <div className="cdash-freq-grid">
          {suggestions.map((s, i) => {
            const inCart = cart.find(l => l.sku === s.sku);
            return (
              <div key={s.sku} className="cdash-freq" onClick={() => onOpenProduct(s.product)}>
                <div className="cdash-freq-img" style={productArt(s.product)}>
                  {!s.product.image && <span><CatIcon cat={s.product.cat} size={20} /></span>}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{s.product.name}</div>
                  <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", marginTop: 2 }}>{s.count > 0 ? `Ordered ${s.count}× · €${s.product.price.toFixed(2)}` : `€${s.product.price.toFixed(2)} per unit`}</div>
                </div>
                <button className="cdash-freq-add" onClick={e => { e.stopPropagation(); addToCart(s.sku, 1); }}>
                  {inCart ? <><Icon name="check" size={11} />{inCart.qty}</> : <><Icon name="plus" size={12} />Add</>}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {recent.length > 0 && (
        <section className="card-x">
          <div className="card-x-hd"><div><h3>Recent orders</h3><div className="card-x-sub">Tap to view or reorder</div></div><button className="btn btn-sm" onClick={() => onNavigate("orders")}>View all<Icon name="chevron" size={11} /></button></div>
          <div className="cdash-recent-grid">
            {recent.map(o => (
              <div key={o.id} className="cdash-recent">
                <div className="cdash-recent-hd">
                  <span className="mono" style={{ fontWeight: 700 }}>{o.id}</span>
                  <Pill kind={o.stage === "delivered" ? "ok" : o.stage === "pending" ? "warn" : "accent"} dot>{STAGES.find(s => s.id === o.stage)?.label}</Pill>
                </div>
                <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.placed} · {o.items} items</div>
                <div className="cdash-recent-total mono">€{o.total.toFixed(2)}</div>
                <div className="cdash-recent-foot">
                  <button className="btn btn-sm" onClick={() => onNavigate("orders")}><Icon name="eye" size={11} />View</button>
                  <button className="btn-accent btn btn-sm" onClick={() => o.lines.forEach(l => addToCart(l.sku, l.qty))}><Icon name="reorder" size={11} />Reorder</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Sparkline({ data, color }: { data: number[]; color: string }) {
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  return (
    <svg className="cdash-spark" viewBox="0 0 100 24" preserveAspectRatio="none">
      <path d={data.map((v, i) => `${i === 0 ? "M" : "L"} ${(i/(data.length-1))*100},${22 - ((v - min)/range)*20}`).join(" ")} stroke={color} strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export { ClientDashboard };
