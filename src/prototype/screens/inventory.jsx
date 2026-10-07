// screens/inventory.jsx

function InventoryScreen() {
  const [q, setQ] = React.useState("");
  const [cat, setCat] = React.useState("All");
  const [selected, setSelected] = React.useState(null);
  const cats = ["All", ...new Set(window.PRODUCTS.map(p => p.cat))];
  const filtered = window.PRODUCTS.filter(p =>
    (cat === "All" || p.cat === cat) &&
    (q === "" || p.name.toLowerCase().includes(q.toLowerCase()) || p.sku.toLowerCase().includes(q.toLowerCase()))
  );

  return (
    <>
      <div className="page-hd">
        <div>
          <h1>Inventory</h1>
          <div className="sub">{window.PRODUCTS.length} active SKUs · BCN-Central · Last cycle count 4 days ago</div>
        </div>
        <div className="actions">
          <button className="btn"><Icon name="scan" size={13} />Scan</button>
          <button className="btn"><Icon name="upload" />Receive stock</button>
          <button className="btn-primary btn"><Icon name="plus" />New product</button>
        </div>
      </div>
      <div className="page-body">
        <div className="kpi-grid" style={{ marginBottom: 16, gridTemplateColumns: "repeat(4,1fr)" }}>
          <Mini label="Total value" v="€482,140" sub="all warehouses" />
          <Mini label="Available units" v="6,442" sub="across 12 SKUs" />
          <Mini label="Reserved" v="906" sub="for open orders" />
          <Mini label="Below par" v="3 SKUs" sub="reorder suggested" tone="warn" />
        </div>

        <div className="filterbar">
          <div className="search" style={{ width: 320 }}>
            <Icon name="search" size={14} />
            <input placeholder="Search SKU, product, batch…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          {cats.map(c => (
            <button key={c} className="chip" aria-selected={cat === c} onClick={() => setCat(c)}>{c}{cat !== c && c !== "All" && <span className="count">{window.PRODUCTS.filter(p => p.cat === c).length}</span>}</button>
          ))}
          <span style={{ flex: 1 }} />
          <button className="btn btn-sm"><Icon name="sort" size={12} />Sort</button>
          <button className="btn btn-sm"><Icon name="filter" size={12} />Filters</button>
        </div>

        <div className="card" style={{ overflow: "hidden" }}>
          <table className="tbl">
            <thead><tr>
              <th style={{ width: 100 }}>SKU</th>
              <th>Product</th>
              <th style={{ width: 80 }}>Category</th>
              <th style={{ width: 160 }}>Stock</th>
              <th className="num" style={{ width: 90 }}>Reserved</th>
              <th style={{ width: 120 }}>Batch · Exp</th>
              <th className="num" style={{ width: 80 }}>Price</th>
              <th style={{ width: 50 }}></th>
            </tr></thead>
            <tbody>
              {filtered.map(p => {
                const ratio = p.stock / p.par;
                const tone = ratio < 0.25 ? "danger" : ratio < 0.6 ? "warn" : "ok";
                const days = Math.round((new Date(p.exp) - new Date("2026-05-11")) / 86400000);
                return (
                  <tr key={p.sku} className={selected === p.sku ? "selected" : ""} onClick={() => setSelected(p.sku)}>
                    <td className="mono muted">{p.sku}</td>
                    <td><div style={{ fontWeight: 500 }}>{p.name}</div></td>
                    <td><Pill>{p.cat}</Pill></td>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <StockBar qty={p.stock} par={p.par} />
                        <span className="mono tnum" style={{ fontSize: 12.5, minWidth: 50 }}>{fmtInt(p.stock)}</span>
                        <span className="muted mono" style={{ fontSize: 11 }}>/ {p.par}</span>
                      </div>
                    </td>
                    <td className="num mono">{p.reserved}</td>
                    <td>
                      <div className="mono" style={{ fontSize: 11.5 }}>{p.batch}</div>
                      <div className="mono" style={{ fontSize: 10.5, color: days < 30 ? "var(--danger)" : days < 90 ? "var(--warn)" : "var(--ink-3)" }}>
                        {p.exp} {days < 90 && `· ${days}d`}
                      </div>
                    </td>
                    <td className="num">{fmtMoney(p.price)}</td>
                    <td><button className="iconbtn" style={{ width: 26, height: 26 }}><Icon name="chevron" size={12} /></button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Mini({ label, v, sub, tone }) {
  return (
    <div className="kpi">
      <div className="kpi-lbl">{label}</div>
      <div className="kpi-val" style={{ color: tone === "warn" ? "var(--warn)" : undefined }}>{v}</div>
      <div className="kpi-foot"><span>{sub}</span></div>
    </div>
  );
}

window.InventoryScreen = InventoryScreen;
window.Mini = Mini;
