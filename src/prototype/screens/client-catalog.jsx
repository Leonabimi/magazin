// screens/client-catalog.jsx — overhauled catalog with modern category selector, better cards, product detail drawer

import * as React from 'react'
import { Icon } from '../ui.jsx'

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

function ClientCatalog({ products, addToCart, cart, biz, onOpenProduct }) {
  const [q, setQ] = React.useState("");
  const [cat, setCat] = React.useState("All");
  const [sort, setSort] = React.useState("popular");
  const [showFilters, setShowFilters] = React.useState({ inStock: false, onOffer: false, fav: false });
  const [favs, setFavs] = React.useState(new Set());

  const cats = ["All", ...Array.from(new Set(products.map(p => p.cat)))];
  const counts = Object.fromEntries(cats.map(c => [c, c === "All" ? products.length : products.filter(p => p.cat === c).length]));

  let filtered = products.filter(p => (cat === "All" || p.cat === cat) && (!q || p.name.toLowerCase().includes(q.toLowerCase()) || p.sku.toLowerCase().includes(q.toLowerCase())));
  if (showFilters.inStock) filtered = filtered.filter(p => (p.stock ?? 50) > 0);
  if (showFilters.onOffer) filtered = filtered.filter((_, i) => i % 4 === 0);
  if (showFilters.fav) filtered = filtered.filter(p => favs.has(p.sku));

  if (sort === "popular") {} // default
  else if (sort === "price-asc") filtered = [...filtered].sort((a,b) => a.price - b.price);
  else if (sort === "price-desc") filtered = [...filtered].sort((a,b) => b.price - a.price);
  else if (sort === "name") filtered = [...filtered].sort((a,b) => a.name.localeCompare(b.name));

  const toggleFav = (sku) => setFavs(f => { const n = new Set(f); n.has(sku) ? n.delete(sku) : n.add(sku); return n; });

  return (
    <>
      <header className="port-hd">
        <div><h1>Catalog</h1><div className="sub">{products.length} products · Tier {biz.tier} pricing · {filtered.length} showing</div></div>
      </header>

      <div className="cat-toolbar">
        <div className="cat-search">
          <Icon name="search" size={14} />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search products, SKUs, brands…" />
          {q && <button className="cat-search-clear" onClick={() => setQ("")}><Icon name="x" size={11} /></button>}
        </div>
        <div className="cat-toolbar-right">
          <div className="cat-filter-chips">
            <button className={`cat-chip ${showFilters.inStock ? "on" : ""}`} onClick={() => setShowFilters(f => ({ ...f, inStock: !f.inStock }))}>
              <span className="dot" style={{ background: "var(--ok)" }} />In stock
            </button>
            <button className={`cat-chip ${showFilters.onOffer ? "on" : ""}`} onClick={() => setShowFilters(f => ({ ...f, onOffer: !f.onOffer }))}>
              <Icon name="tag" size={11} />On offer
            </button>
            <button className={`cat-chip ${showFilters.fav ? "on" : ""}`} onClick={() => setShowFilters(f => ({ ...f, fav: !f.fav }))}>
              <Icon name="heart" size={11} />Favorites {favs.size > 0 && <span className="mono" style={{ marginLeft: 4, opacity: 0.7 }}>{favs.size}</span>}
            </button>
          </div>
          <div className="cat-sort">
            <select value={sort} onChange={e => setSort(e.target.value)}>
              <option value="popular">Most popular</option>
              <option value="name">Name A→Z</option>
              <option value="price-asc">Price low→high</option>
              <option value="price-desc">Price high→low</option>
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
              <span>{c}</span>
              <span className="cat-tab-n mono">{counts[c]}</span>
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-hero" style={{ marginTop: 8 }}><div className="empty-glow" /><div className="empty-ic"><Icon name="search" size={28} /></div><h3>Nothing matches</h3><p>Try clearing filters or searching for something else.</p></div>
      ) : (
        <div className="cat-grid">
          {filtered.map((p, i) => {
            const inCart = cart.find(l => l.sku === p.sku);
            const fav = favs.has(p.sku);
            const stock = p.stock ?? 50;
            const outOfStock = stock <= 0;
            const lowStock = !outOfStock && stock < 20;
            const onOffer = i % 4 === 0;
            const hue = (i * 53 + 200) % 360;
            return (
              <div key={p.sku} className="cat-card" onClick={() => onOpenProduct(p)}>
                <div className="cat-card-img" style={{ background: `radial-gradient(120% 90% at 20% 20%, hsl(${hue}deg 70% 70% / 0.95), hsl(${hue}deg 55% 45%) 60%, hsl(${(hue+30)%360}deg 60% 30%))` }}>
                  <div className="cat-card-grain" />
                  <div className="cat-card-cat">{p.cat}</div>
                  {outOfStock && <div className="stock-badge out">Out of stock</div>}
                  {lowStock && <div className="stock-badge low">Low · {stock} left</div>}
                  <button className={`cat-card-fav ${fav ? "on" : ""}`} onClick={e => { e.stopPropagation(); toggleFav(p.sku); }} aria-label="Favorite">
                    <Icon name="heart" size={13} />
                  </button>
                  <div className="cat-card-glyph">{p.name[0]}</div>
                  {onOffer && <div className="cat-card-offer"><Icon name="tag" size={9} />−10%</div>}
                  {inCart && <div className="cat-card-incart"><Icon name="check" size={10} />{inCart.qty} in cart</div>}
                  <div className="cat-card-overlay">
                    <span>View details</span>
                  </div>
                </div>
                <div className="cat-card-body">
                  <div className="cat-card-name">{p.name}</div>
                  <div className="cat-card-meta">
                    <span className="mono">{p.sku}</span>
                    <span className={`cat-card-stock ${lowStock ? "low" : ""}`}>
                      <span className="dot" />
                      {lowStock ? "Low stock" : "In stock"}
                    </span>
                  </div>
                  <div className="cat-card-foot">
                    <div className="cat-card-price">
                      <div className="big">€{p.price.toFixed(2)}</div>
                      <div className="sub">per unit{onOffer && <span className="cat-card-savings"> · Save €{(p.price * 0.1).toFixed(2)}</span>}</div>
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
                      <button className="cat-card-add" onClick={e => { e.stopPropagation(); addToCart(p.sku, 1); }} aria-label="Add to cart">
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
  const stock = product.stock ?? 50;
  const lowStock = stock < 20;
  const hue = ((product.sku.charCodeAt(product.sku.length - 1)) * 53 + 200) % 360;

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
        <button className="pdrawer-close" onClick={onClose}><Icon name="x" size={14} /></button>

        <div className="pdrawer-hero" style={{ background: `radial-gradient(120% 90% at 20% 20%, hsl(${hue}deg 70% 70% / 0.95), hsl(${hue}deg 55% 45%) 55%, hsl(${(hue+30)%360}deg 60% 30%))` }}>
          <div className="pdrawer-hero-grain" />
          <div className="pdrawer-hero-cat">{product.cat}</div>
          <div className="pdrawer-hero-glyph">{product.name[0]}</div>
          {timesOrdered > 0 && (
            <div className="pdrawer-hero-badge">
              <Icon name="check" size={11} />Ordered {timesOrdered}× before
            </div>
          )}
        </div>

        <div className="pdrawer-body">
          <div className="pdrawer-eyebrow mono">{product.sku} · {product.cat}</div>
          <h2 className="pdrawer-title">{product.name}</h2>

          <div className="pdrawer-pricing">
            <div>
              <div className="pdrawer-price">€{product.price.toFixed(2)}</div>
              <div className="pdrawer-unit">per unit · Tier {biz.tier} pricing</div>
            </div>
            <div className={`pdrawer-stock ${lowStock ? "low" : ""}`}>
              <span className="dot" />
              <div>
                <div className="lbl">{lowStock ? "Low stock" : "In stock"}</div>
                <div className="val mono">{stock} avail.</div>
              </div>
            </div>
          </div>

          <p className="pdrawer-desc">
            Premium {product.cat.toLowerCase()} from a curated supplier. Sold by the unit; case pricing available on bulk orders over 24 units. Shelf life and storage info on request.
          </p>

          <div className="pdrawer-specs">
            <div><div className="lbl">Pack size</div><div className="val">1 unit</div></div>
            <div><div className="lbl">Case</div><div className="val">12 units</div></div>
            <div><div className="lbl">Min order</div><div className="val">1 unit</div></div>
            <div><div className="lbl">Delivery</div><div className="val">Next day</div></div>
          </div>

          {orderHistory.length > 0 && (
            <div className="pdrawer-history">
              <div className="pdrawer-history-hd">
                <Icon name="history" size={12} />
                <span>Your order history</span>
              </div>
              <div className="pdrawer-history-stats">
                <div><div className="lbl">Times ordered</div><div className="val mono">{orderHistory.length}</div></div>
                <div><div className="lbl">Units bought</div><div className="val mono">{timesOrdered}</div></div>
                <div><div className="lbl">Last ordered</div><div className="val">{lastOrdered || "—"}</div></div>
              </div>
            </div>
          )}

          {pairings.length > 0 && (
            <div className="pdrawer-pair">
              <div className="pdrawer-pair-hd">Frequently bought together</div>
              <div className="pdrawer-pair-grid">
                {pairings.map((pp, i) => {
                  const ph = ((pp.sku.charCodeAt(pp.sku.length - 1)) * 67 + 200) % 360;
                  return (
                    <div key={pp.sku} className="pdrawer-pair-card" onClick={() => onOpenProduct(pp)}>
                      <div className="img" style={{ background: `radial-gradient(120% 90% at 20% 20%, hsl(${ph}deg 70% 70% / 0.95), hsl(${ph}deg 55% 45%) 60%, hsl(${(ph+30)%360}deg 60% 30%))` }}><span>{pp.name[0]}</span></div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="name">{pp.name}</div>
                        <div className="mono" style={{ fontSize: 10, color: "var(--ink-3)" }}>€{pp.price.toFixed(2)}</div>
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
          <div className="pdrawer-foot-total mono">€{(product.price * qty).toFixed(2)}</div>
          <button className="btn-accent btn btn-lg" onClick={() => { addToCart(product.sku, qty); onClose(); }}>
            <Icon name="cart" size={13} />{inCart ? "Update cart" : "Add to cart"}
          </button>
        </div>
      </div>
    </div>
  );
}

export { ClientCatalog, ProductDrawer };
