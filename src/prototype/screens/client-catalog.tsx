// screens/client-catalog.tsx — overhauled catalog with modern category selector, better cards, product detail drawer

import * as React from 'react'
import { Icon } from '../ui.tsx'
import { CatIcon } from './products.tsx'
import { eur, localDay, matches, productArt, promoLabel } from '../format.ts'
import { discounted, promosFor } from '../promotions.ts'
import { availableOf } from '../stock.ts'
import { findByCode } from '../barcode.ts'
import { ScanDialog } from './scanner.tsx'
import { t, tn } from '../../i18n.ts'

const CAT_ICONS = {
  "All": "boxes",
  "Beer": "pkg",
  "Wine": "glass",
  "Spirits": "bottle",
  "Water": "drop",
  "Soft drinks": "glass",
  "Coffee": "cup",
  "Snacks": "cookie",
  "Default": "pkg",
};

function ClientCatalog({ products, addToCart, cart, biz, onOpenProduct, promos = [] }) {
  // The shop's own calendar day, as in the cart: a deal that starts or ends today follows it.
  const today = localDay();
  // The best deal on each product for this shop, shown as a badge.
  // Walk the shelves and scan what is running low: each scan adds one to the cart.
  const [scanOpen, setScanOpen] = React.useState(false);
  const [scanned, setScanned] = React.useState<{ ok: boolean; text: string } | null>(null);
  const onScan = (code) => {
    const p = findByCode<{ sku: string; name: string; barcode?: string }>(products, code);
    if (!p) { setScanned({ ok: false, text: t("No product with the code {code}", { code }) }); return; }
    addToCart(p.sku, 1);
    setScanned({ ok: true, text: t("{name} — added to the cart", { name: p.name }) });
  };
  // A deal is only worth a badge when it beats the price this shop already pays.
  const dealOf = (p) => promosFor(promos, { productId: p.id, category: p.cat }, { tier: biz?.tier, date: today })
    .filter(d => p.ownPrice == null || discounted(p.price, d.discountPct) < p.ownPrice)
    .sort((a, b) => b.discountPct - a.discountPct)[0];
  const [q, setQ] = React.useState("");
  const [cat, setCat] = React.useState("All");
  const [sort, setSort] = React.useState("popular");
  const [showFilters, setShowFilters] = React.useState({ inStock: false, fav: false });
  const [favs, setFavs] = React.useState(new Set());

  const cats = ["All", ...Array.from(new Set<string>(products.map(p => p.cat)))];
  const counts = Object.fromEntries(cats.map(c => [c, c === "All" ? products.length : products.filter(p => p.cat === c).length]));

  let filtered = products.filter(p => (cat === "All" || p.cat === cat) && matches(q, p.name, p.sku, p.brand, p.cat, t(p.cat)));
  if (showFilters.inStock) filtered = filtered.filter(p => availableOf(p) > 0);
  if (showFilters.fav) filtered = filtered.filter(p => favs.has(p.sku));

  // "popular" keeps the default order.
  // Sorted by what this shop pays (its own price where it has one).
  const pay = (p) => p.ownPrice ?? p.price;
  if (sort === "price-asc") filtered = [...filtered].sort((a,b) => pay(a) - pay(b));
  else if (sort === "price-desc") filtered = [...filtered].sort((a,b) => pay(b) - pay(a));
  else if (sort === "name") filtered = [...filtered].sort((a,b) => a.name.localeCompare(b.name));

  const toggleFav = (sku) => setFavs(f => { const n = new Set(f); if (n.has(sku)) n.delete(sku); else n.add(sku); return n; });

  return (
    <>
      <header className="port-hd">
        <div><h1>{t("Catalog")}</h1><div className="sub">{tn(products.length, "1 product", "{n} products")} · {t("{n} showing", { n: filtered.length })}</div></div>
      </header>

      <div className="cat-toolbar">
        <div className="cat-search">
          <Icon name="search" size={14} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={t("Search products, SKUs, brands…")} />
          {q && <button className="cat-search-clear" onClick={() => setQ("")}><Icon name="x" size={11} /></button>}
        </div>
        <button type="button" className="btn cat-scan" onClick={() => { setScanned(null); setScanOpen(true); }} aria-label={t("Scan barcodes")}><Icon name="scan" size={14} /><span>{t("Scan")}</span></button>
        {scanOpen && (
          <ScanDialog title={t("Scan to order")} sub={t("Each scan adds one to your cart")} onCode={onScan} onClose={() => setScanOpen(false)}>
            {scanned && <div className={`pick-last ${scanned.ok ? "ok" : "warn"}`} role="status"><Icon name={scanned.ok ? "check" : "alert"} size={12} />{scanned.text}</div>}
          </ScanDialog>
        )}
        <div className="cat-toolbar-right">
          <div className="cat-filter-chips">
            <button className={`cat-chip ${showFilters.inStock ? "on" : ""}`} onClick={() => setShowFilters(f => ({ ...f, inStock: !f.inStock }))}>
              <span className="dot" style={{ background: "var(--ok)" }} />{t("In stock")}
            </button>
            <button className={`cat-chip ${showFilters.fav ? "on" : ""}`} onClick={() => setShowFilters(f => ({ ...f, fav: !f.fav }))}>
              <Icon name="heart" size={11} />{t("Favorites")} {favs.size > 0 && <span className="mono" style={{ marginLeft: 4, opacity: 0.7 }}>{favs.size}</span>}
            </button>
          </div>
          <div className="cat-sort">
            <select value={sort} onChange={e => setSort(e.target.value)}>
              <option value="popular">{t("Most popular")}</option>
              <option value="name">{t("Name A→Z")}</option>
              <option value="price-asc">{t("Price low→high")}</option>
              <option value="price-desc">{t("Price high→low")}</option>
            </select>
            <Icon name="chevron" size={11} />
          </div>
        </div>
      </div>

      <div className="cat-tabs">
        <div className="cat-tabs-scroll">
          {cats.map(c => (
            <button key={c} className={`cat-tab ${cat === c ? "on" : ""}`} onClick={() => setCat(c)}>
              <div className="cat-tab-ic"><Icon name={CAT_ICONS[c] || CAT_ICONS.Default} size={14} /></div>
              <span>{t(c)}</span>
              <span className="cat-tab-n mono">{counts[c]}</span>
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-hero" style={{ marginTop: 8 }}><div className="empty-glow" /><div className="empty-ic"><Icon name="search" size={28} /></div><h3>{t("Nothing matches")}</h3><p>{t("Try clearing filters or searching for something else.")}</p></div>
      ) : (
        <div className="cat-grid">
          {filtered.map((p, i) => {
            const inCart = cart.find(l => l.sku === p.sku);
            const fav = favs.has(p.sku);
            const stock = availableOf(p);
            const outOfStock = stock <= 0;
            const lowStock = !outOfStock && stock < 20;
            return (
              <div key={p.sku} className="cat-card" onClick={() => onOpenProduct(p)}>
                <div className="cat-card-img" style={productArt(p)}>
                  <div className="cat-card-grain" />
                  <div className="cat-card-cat">{t(p.cat)}</div>
                  {outOfStock && <div className="stock-badge out">{t("Out of stock")}</div>}
                  {lowStock && <div className="stock-badge low">{t("Low · {n} left", { n: stock })}</div>}
                  <button className={`cat-card-fav ${fav ? "on" : ""}`} onClick={e => { e.stopPropagation(); toggleFav(p.sku); }} aria-label={t("Favorite")}>
                    <Icon name="heart" size={13} />
                  </button>
                  {!p.image && <div className="cat-card-glyph"><CatIcon cat={p.cat} size={56} /></div>}
                  {dealOf(p) && <span className="promo-badge cat-card-promo">{promoLabel(dealOf(p))}</span>}
                  {inCart && <div className="cat-card-incart"><Icon name="check" size={10} />{t("{n} in cart", { n: inCart.qty })}</div>}
                  <div className="cat-card-overlay">
                    <span>{t("View details")}</span>
                  </div>
                </div>
                <div className="cat-card-body">
                  <div className="cat-card-name">{p.name}</div>
                  <div className="cat-card-meta">
                    <span className="mono">{p.sku}</span>
                    <span className={`cat-card-stock ${lowStock || outOfStock ? "low" : ""}`}>
                      <span className="dot" />
                      {outOfStock ? t("Out of stock") : lowStock ? t("Low stock") : t("In stock")}
                    </span>
                  </div>
                  <div className="cat-card-foot">
                    <div className="cat-card-price">
                      {p.ownPrice != null
                        ? <><div className="big">{eur(p.ownPrice)} <s className="cat-card-was">{eur(p.price)}</s></div><div className="sub own-price">{t("Your price")}</div></>
                        : <><div className="big">{eur(p.price)}</div><div className="sub">{t("per unit")}</div></>}
                    </div>
                    {outOfStock ? (
                      <button className="cat-card-add" disabled style={{ opacity: 0.4, cursor: "not-allowed" }} onClick={e => e.stopPropagation()}>—</button>
                    ) : inCart ? (
                      <div className="cat-stepper" onClick={e => e.stopPropagation()}>
                        <button onClick={() => addToCart(p.sku, -1)}>−</button>
                        <span className="mono">{inCart.qty}</span>
                        <button onClick={() => addToCart(p.sku, 1)}>+</button>
                      </div>
                    ) : (
                      <button className="cat-card-add" onClick={e => { e.stopPropagation(); addToCart(p.sku, 1); }} aria-label={t("Add to cart")}>
                        <Icon name="plus" size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function ProductDrawer({ product, onClose, addToCart, cart, products, orders, biz, onOpenProduct }) {
  const [qty, setQty] = React.useState(1);
  const myOrders = orders.filter(o => o.clientId === biz.id);
  const orderHistory = myOrders.filter(o => o.lines.some(l => l.sku === product.sku));
  const timesOrdered = orderHistory.reduce((s, o) => s + (o.lines.find(l => l.sku === product.sku)?.qty || 0), 0);
  const lastOrdered = orderHistory[orderHistory.length - 1]?.placed;
  const inCart = cart.find(l => l.sku === product.sku);
  const stock = availableOf(product);
  const outOfStock = stock <= 0;
  const lowStock = !outOfStock && stock < 20;

  // suggested pairings — other products in same category
  const pairings = products.filter(p => p.cat === product.cat && p.sku !== product.sku).slice(0, 4);

  React.useEffect(() => {
    const esc = (e) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="pdrawer" onClick={e => e.stopPropagation()}>
        <button className="pdrawer-close" onClick={onClose} aria-label={t("Close")}><Icon name="x" size={14} /></button>

        <div className="pdrawer-hero" style={productArt(product)}>
          <div className="pdrawer-hero-grain" />
          <div className="pdrawer-hero-cat">{product.cat}</div>
          {!product.image && <div className="pdrawer-hero-glyph"><CatIcon cat={product.cat} size={80} /></div>}
          {timesOrdered > 0 && (
            <div className="pdrawer-hero-badge">
              <Icon name="check" size={11} />{t("Ordered {n}× before", { n: timesOrdered })}
            </div>
          )}
        </div>

        <div className="pdrawer-body">
          <div className="pdrawer-eyebrow mono">{product.sku} · {product.cat}</div>
          <h2 className="pdrawer-title">{product.name}</h2>

          <div className="pdrawer-pricing">
            <div>
              <div className="pdrawer-price">{eur(product.ownPrice ?? product.price)}{product.ownPrice != null && <s className="cat-card-was">{eur(product.price)}</s>}</div>
              <div className="pdrawer-unit">{product.ownPrice != null ? t("Your price") : t("per unit")}{product.vat != null ? ` · ${t("incl. {n}% VAT", { n: product.vat })}` : ""}</div>
            </div>
            <div className={`pdrawer-stock ${lowStock || outOfStock ? "low" : ""}`}>
              <span className="dot" />
              <div>
                <div className="lbl">{outOfStock ? t("Out of stock") : lowStock ? t("Low stock") : t("In stock")}</div>
                <div className="val mono">{t("{n} available", { n: stock })}</div>
              </div>
            </div>
          </div>

          {product.description && <p className="pdrawer-desc">{product.description}</p>}

          <div className="pdrawer-specs">
            <div><div className="lbl">{t("Sold as")}</div><div className="val">{[product.unit && t(product.unit), product.volume].filter(Boolean).join(" · ") || "—"}</div></div>
            <div><div className="lbl">{t("Case")}</div><div className="val">{product.unitsPerCase > 1 ? tn(product.unitsPerCase, "1 unit", "{n} units") : "—"}</div></div>
            <div><div className="lbl">{t("Min order")}</div><div className="val">{tn(product.minOrder || 1, "1 unit", "{n} units")}</div></div>
            <div><div className="lbl">{t("Brand")}</div><div className="val">{product.brand || "—"}</div></div>
          </div>

          {orderHistory.length > 0 && (
            <div className="pdrawer-history">
              <div className="pdrawer-history-hd">
                <Icon name="history" size={12} />
                <span>{t("Your order history")}</span>
              </div>
              <div className="pdrawer-history-stats">
                <div><div className="lbl">{t("Times ordered")}</div><div className="val mono">{orderHistory.length}</div></div>
                <div><div className="lbl">{t("Units bought")}</div><div className="val mono">{timesOrdered}</div></div>
                <div><div className="lbl">{t("Last ordered")}</div><div className="val">{lastOrdered || "—"}</div></div>
              </div>
            </div>
          )}

          {pairings.length > 0 && (
            <div className="pdrawer-pair">
              <div className="pdrawer-pair-hd">{t("More in {category}", { category: product.cat })}</div>
              <div className="pdrawer-pair-grid">
                {pairings.map((pp, i) => {
                  return (
                    <div key={pp.sku} className="pdrawer-pair-card" onClick={() => onOpenProduct(pp)}>
                      <div className="img" style={productArt(pp)}>{!pp.image && <span><CatIcon cat={pp.cat} size={18} /></span>}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="name">{pp.name}</div>
                        <div className="mono" style={{ fontSize: 10, color: "var(--ink-3)" }}>{eur(pp.ownPrice ?? pp.price)}</div>
                      </div>
                      <button className="add" onClick={e => { e.stopPropagation(); addToCart(pp.sku, 1); }}><Icon name="plus" size={12} /></button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="pdrawer-foot">
          <div className="pdrawer-stepper">
            <button onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
            <span className="mono">{qty}</span>
            <button onClick={() => setQty(qty + 1)}>+</button>
          </div>
          <div className="pdrawer-foot-total mono">{eur((product.ownPrice ?? product.price) * qty)}</div>
          <button className="btn-accent btn btn-lg" onClick={() => { addToCart(product.sku, qty); onClose(); }}>
            <Icon name="cart" size={13} />{inCart ? t("Update cart") : t("Add to cart")}
          </button>
        </div>
      </div>
    </div>
  );
}

export { ClientCatalog, ProductDrawer };
