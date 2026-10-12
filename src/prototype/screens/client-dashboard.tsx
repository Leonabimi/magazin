// screens/client-dashboard.tsx — business statistics dashboard for clients

import * as React from 'react'
import { Icon, StagePill } from '../ui.tsx'
import { toast } from '../runtime.ts'
import { CatIcon } from './products.tsx'
import { delta, displayName, eur, eur0, fmtDate, monthYear, productArt } from '../format.ts'
import { t, tn } from '../../i18n.ts'

function ClientDashboard({ biz, products, orders, addToCart, cart, onNavigate, onOpenProduct }) {
  const [now] = React.useState(() => Date.now());
  const myOrders = orders.filter(o => o.clientId === biz.id);
  // Cancelled orders are left out of every count, total and average (they stay in Recent orders, marked).
  const counted = myOrders.filter(o => o.stage !== "cancelled");
  const active = counted.filter(o => o.stage !== "delivered");
  const delivered = counted.filter(o => o.stage === "delivered");
  const totalSpend = counted.reduce((s, o) => s + o.total, 0);
  const avgBasket = counted.length ? totalSpend / counted.length : 0;

  // 12-week spend trend from real order dates (oldest → newest week).
  const WEEK = 7 * 86400000;
  const placedTs = (o) => o.placedAt ? Date.parse(String(o.placedAt).replace(" ", "T") + (String(o.placedAt).endsWith("Z") ? "" : "Z")) : null;
  const weeks = Array.from({ length: 12 }, (_, i) => ({ w: i, val: 0, n: 0, items: 0, start: now - (12 - i) * WEEK }));
  counted.forEach(o => {
    const ts = placedTs(o); if (ts == null) return;
    const i = 11 - Math.floor((now - ts) / WEEK);
    if (i >= 0 && i < 12) { weeks[i].val += o.total; weeks[i].n += 1; weeks[i].items += o.items || 0; }
  });
  const maxW = Math.max(1, ...weeks.map(w => w.val));
  const spend12 = weeks.reduce((s, w) => s + w.val, 0);
  const last4 = weeks.slice(-4).reduce((s, w) => s + w.val, 0);
  const prev4 = weeks.slice(-8, -4).reduce((s, w) => s + w.val, 0);
  const trend = delta(last4, prev4);

  // top categories ordered (from this biz's orders)
  const catTotals: Record<string, number> = {};
  counted.forEach(o => o.lines.forEach(l => {
    const p = products.find(p => p.sku === l.sku);
    const c = p?.cat || "Other";
    catTotals[c] = (catTotals[c] || 0) + l.price * l.qty;
  }));
  const catEntries = Object.entries(catTotals).sort((a,b)=>b[1]-a[1]).slice(0, 5);
  const catSum = catEntries.reduce((s,[,v])=>s+v,0) || 1;
  const catColors = ["var(--accent)", "#10B981", "#A855F7", "#F59E0B", "#EC4899"];

  // reorder predictions — find SKUs ordered 3+ times and compute cadence
  // The day each order was placed comes from its timestamp (placedAt); `placed` is only the label shown in lists.
  const skuOrders: Record<string, { at: number; qty: number }[]> = {};
  counted.forEach(o => {
    const at = placedTs(o);
    if (at == null) return;
    o.lines.forEach(l => {
      if (!skuOrders[l.sku]) skuOrders[l.sku] = [];
      skuOrders[l.sku].push({ at, qty: l.qty });
    });
  });
  const predictions = Object.entries(skuOrders)
    .map(([sku, hits]) => {
      if (hits.length < 2) return null;
      const sorted = hits.sort((a, b) => a.at - b.at);
      const gaps: number[] = [];
      for (let i = 1; i < sorted.length; i++) gaps.push((sorted[i].at - sorted[i - 1].at) / (1000 * 60 * 60 * 24));
      const avgGap = gaps.reduce((s, g) => s + g, 0) / gaps.length;
      if (avgGap < 1) return null;   // orders on the same day are not a rhythm
      const last = sorted[sorted.length - 1].at;
      const daysSince = Math.floor((now - last) / (1000 * 60 * 60 * 24));
      const avgQty = Math.round(sorted.reduce((s, h) => s + h.qty, 0) / sorted.length);
      const product = products.find(p => p.sku === sku);
      if (!product) return null;
      return { sku, product, avgGap: Math.round(avgGap), daysSince, avgQty, due: daysSince >= avgGap * 0.85 };
    })
    .filter(p => p && p.due)
    .sort((a, b) => b.daysSince / b.avgGap - a.daysSince / a.avgGap)
    .slice(0, 3);

  // most-ordered SKUs (from this biz's orders) — for reorder
  const skuTotals: Record<string, { count: number; last: string }> = {};
  counted.forEach(o => o.lines.forEach(l => {
    skuTotals[l.sku] = { count: (skuTotals[l.sku]?.count || 0) + l.qty, last: o.placed };
  }));
  const topSkus = Object.entries(skuTotals).sort((a,b)=>b[1].count-a[1].count).slice(0, 6)
    .map(([sku, d]) => ({ ...d, sku, product: products.find(p => p.sku === sku) }))
    .filter(x => x.product);

  // if no order history yet, suggest popular products
  const suggestions = topSkus.length === 0 ? products.slice(0, 6).map(p => ({ sku: p.sku, count: 0, product: p })) : topSkus;

  // last 3 orders for quick reorder
  const recent = myOrders.slice(-3).reverse();

  const nextDelivery = active.find(o => o.stage === "delivery" || o.stage === "picking");
  const monthLabel = monthYear();

  return (
    <>
      <header className="cdash-hero">
        <div className="cdash-hero-bg">
          <div className="cdash-hero-orb o1" />
          <div className="cdash-hero-orb o2" />
          <div className="cdash-hero-grid" />
        </div>
        <div className="cdash-hero-body">
          <div className="cdash-hero-eyebrow"><span className="dot" />{monthLabel} · {t("{tier} tier", { tier: t(biz.tier) })}</div>
          <h1>{t("Hello, {name}", { name: displayName(biz.name) })}</h1>
          <p>{tn(counted.length, "1 order", "{n} orders")} · {t("{amount} spent", { amount: eur0(totalSpend) })}</p>
          <div className="cdash-hero-cta">
            <button className="btn-accent btn btn-lg" onClick={() => onNavigate("catalog")}><Icon name="cart" size={13} />{t("Browse catalog")}</button>
            {recent[0] && <button className="btn btn-lg btn-glass" onClick={() => addToCart && recent[0].lines.forEach(l => addToCart(l.sku, l.qty))}><Icon name="reorder" size={13} />{t("Reorder last")}</button>}
          </div>
        </div>
        {nextDelivery && (
          <div className="cdash-hero-side">
            <div className="cdash-hero-side-eyebrow">{t("Next delivery")}</div>
            <div className="cdash-hero-side-id mono">{nextDelivery.id}</div>
            <div className="cdash-hero-side-eta">
              <div className="big">{{ delivery: t("On the way"), picking: t("Picking"), approved: t("Approved"), pending: t("Received") }[nextDelivery.stage] || t("Soon")}</div>
              <div className="lbl">{{ delivery: t("The driver is on the way"), picking: t("Being picked at the warehouse"), approved: t("Approved, waiting for invoice"), pending: t("Waiting for approval") }[nextDelivery.stage] || ""}</div>
            </div>
            <div className="cdash-hero-side-bar"><div className="seg" style={{ width: `${["pending","approved","picking","delivery","delivered"].indexOf(nextDelivery.stage) * 25 + 25}%` }} /></div>
            <button className="btn btn-sm btn-glass" onClick={() => onNavigate("tracking")}>{t("Track live")}<Icon name="chevron" size={11} /></button>
          </div>
        )}
      </header>

      {predictions.length > 0 && (
        <section className="cdash-predict">
          <div className="cdash-predict-hd">
            <Icon name="sparkle" size={14} />
            <span>{t("Time to reorder")}</span>
            <span className="mono" style={{ color: "var(--ink-3)", fontSize: 11 }}>{t("Based on your order pattern")}</span>
          </div>
          <div className="cdash-predict-grid">
            {predictions.map(p => (
              <div key={p.sku} className="reorder-card" onClick={() => onOpenProduct(p.product)}>
                <div className="ic-tile"><Icon name="refresh" size={16} /></div>
                <div className="body">
                  <div className="title">{p.product.name}</div>
                  <div className="sub">{t("You usually order every {n} days · last {d} days ago · ×{q}", { n: p.avgGap, d: p.daysSince, q: p.avgQty })}</div>
                </div>
                <button className="btn-accent btn btn-sm" onClick={e => { e.stopPropagation(); addToCart(p.sku, p.avgQty); toast(t("{n}× {name} added to cart", { n: p.avgQty, name: p.product.name }), { kind: "ok" }); }}>
                  <Icon name="plus" size={11} />{t("Reorder")}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="cdash-kpis">
        <div className="cdash-kpi">
          <div className="hd"><div className="ic"><Icon name="cart" size={14} /></div><span>{t("Spend · last 4 weeks")}</span></div>
          <div className="val">{eur0(last4)}</div>
          <div className={`foot${trend.flat ? " delta-flat" : ""}`} style={trend.flat ? null : { color: trend.up ? "var(--ok)" : "var(--ink-2)" }}>{trend.label === "—" ? t("no earlier orders to compare") : t("{change} vs previous 4 weeks", { change: trend.label })}</div>
          <Sparkline data={weeks.map(w => w.val)} color="var(--accent)" />
        </div>
        <div className="cdash-kpi">
          <div className="hd"><div className="ic"><Icon name="boxes" size={14} /></div><span>{t("Orders placed")}</span></div>
          <div className="val">{counted.length}</div>
          <div className="foot">{t("{n} active", { n: active.length })} · {t("{n} delivered", { n: delivered.length })}</div>
          <Sparkline data={weeks.map(w => w.n)} color="var(--accent)" />
        </div>
        <div className="cdash-kpi">
          <div className="hd"><div className="ic"><Icon name="chart" size={14} /></div><span>{t("Average order")}</span></div>
          <div className="val">{eur0(avgBasket)}</div>
          <div className="foot">{t("across all orders")}</div>
          <Sparkline data={weeks.map(w => w.n ? w.val / w.n : 0)} color="var(--accent)" />
        </div>
        <div className="cdash-kpi">
          <div className="hd"><div className="ic"><Icon name="tag" size={14} /></div><span>{t("Items · last 4 weeks")}</span></div>
          <div className="val">{weeks.slice(-4).reduce((s, w) => s + w.items, 0)}</div>
          <div className="foot">{t("units across your orders")}</div>
          <Sparkline data={weeks.map(w => w.items)} color="var(--accent)" />
        </div>
      </section>

      <section className="cdash-grid">
        <div className="card-x cdash-trend">
          <div className="card-x-hd">
            <div><h3>{t("Spend trend")}</h3><div className="card-x-sub">{t("Last 12 weeks · weekly total · {from} – today", { from: fmtDate(weeks[0].start, { year: false }) })}</div></div>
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
          <div className="card-x-hd"><div><h3>{t("Top categories")}</h3><div className="card-x-sub">{t("Where you spend most")}</div></div></div>
          {catEntries.length === 0 ? (
            <div className="cdash-empty"><Icon name="chart" size={20} />{t("No category data yet")}</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {catEntries.map(([cat, val], i) => (
                <div key={cat} className="cdash-cat-row">
                  <div className="cdash-cat-dot" style={{ background: catColors[i] }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5 }}>
                      <span style={{ fontWeight: 500 }}>{t(cat)}</span>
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
        <div className="card-x-hd"><div><h3>{topSkus.length === 0 ? t("From the catalog") : t("Frequently ordered")}</h3><div className="card-x-sub">{topSkus.length === 0 ? t("Add to your cart in one tap") : t("Reorder in one tap")}</div></div><button className="btn btn-sm" onClick={() => onNavigate("catalog")}>{t("Browse all")}<Icon name="chevron" size={11} /></button></div>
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
                  <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)", marginTop: 2 }}>{s.count > 0 ? `${t("Ordered {n}×", { n: s.count })} · ${eur(s.product.ownPrice ?? s.product.price)}` : `${eur(s.product.ownPrice ?? s.product.price)} ${t("per unit")}`}</div>
                </div>
                <button className="cdash-freq-add" onClick={e => { e.stopPropagation(); addToCart(s.sku, 1); }}>
                  {inCart ? <><Icon name="check" size={11} />{inCart.qty}</> : <><Icon name="plus" size={12} />{t("Add")}</>}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {recent.length > 0 && (
        <section className="card-x">
          <div className="card-x-hd"><div><h3>{t("Recent orders")}</h3><div className="card-x-sub">{t("Tap to view or reorder")}</div></div><button className="btn btn-sm" onClick={() => onNavigate("orders")}>{t("View all")}<Icon name="chevron" size={11} /></button></div>
          <div className="cdash-recent-grid">
            {recent.map(o => (
              <div key={o.id} className="cdash-recent">
                <div className="cdash-recent-hd">
                  <span className="mono" style={{ fontWeight: 700 }}>{o.id}</span>
                  <StagePill stage={o.stage} />
                </div>
                <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{o.placed} · {tn(o.items, "1 item", "{n} items")}</div>
                <div className="cdash-recent-total mono">{eur(o.total)}</div>
                <div className="cdash-recent-foot">
                  <button className="btn btn-sm" onClick={() => onNavigate("orders")}><Icon name="eye" size={11} />{t("View")}</button>
                  <button className="btn-accent btn btn-sm" onClick={() => o.lines.forEach(l => addToCart(l.sku, l.qty))}><Icon name="reorder" size={11} />{t("Reorder")}</button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Sparkline({ data, color }) {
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
