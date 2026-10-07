// screens/products.jsx — product catalog for Owner (and Manager): filters by
// category, stock status and time; grid or table; category rename.

import * as React from 'react'
import api from '../../api.ts'
import { EmptyState, FilterChips, FormField, Modal, PageHead, SearchBox } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { mzApp, toast } from '../runtime.ts'
import { eur, int } from '../format.ts'
import { errorMessage } from '../types.ts'
import type { Setter, UIProduct } from '../types.ts'

// Category glyphs (24×24 stroke paths). Unknown categories fall back to a box.
const CAT_PATHS: Record<string, string> = {
  "Beer": "M7 4h8v3a4 4 0 0 1 2 3.5V20H5v-9.5A4 4 0 0 1 7 7z",
  "Wine": "M8 3h8l-1 6a3 3 0 0 1-6 0zM12 12v8M8 20h8",
  "Spirits": "M10 3h4v4l2 3v10H8V10l2-3z",
  "Coffee & Tea": "M5 8h11v6a5 5 0 0 1-11 0zM16 10h2a2 2 0 0 1 0 4h-2",
  "Mixers": "M8 3h8l-1 17H9zM8.5 9h7",
  "Soft drinks": "M9 3h6v3l1 2v12H8V8l1-2z",
  "Water": "M12 3s6 7 6 11a6 6 0 0 1-12 0c0-4 6-11 6-11z",
  "Juice": "M7 7h10l-1 13H8zM9 7l1-4h4",
  "Snacks": "M5 8h14l-2 12H7zM9 8V5h6v3",
};
function CatIcon({ cat, size = 18 }: { cat: string; size?: number }) {
  const d = CAT_PATHS[cat] || "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8";
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={d} /></svg>;
}

type Filter = { id: string; label: string; test: (p: UIProduct, now: number) => boolean }
const STOCK_FILTERS: Filter[] = [
  { id: "all", label: "All stock", test: () => true },
  { id: "low", label: "Low", test: p => p.par > 0 && p.stock > 0 && p.stock <= p.par },
  { id: "out", label: "Out", test: p => p.stock <= 0 },
  { id: "reserved", label: "Reserved", test: p => (p.reserved || 0) > 0 },
];
const DAY = 86400000;
const TIME_FILTERS: Filter[] = [
  { id: "any", label: "Any time", test: () => true },
  { id: "new", label: "Added in 30 days", test: (p, now) => !!p.createdAt && now - Date.parse(p.createdAt.replace(" ", "T") + "Z") <= 30 * DAY },
  { id: "updated", label: "Updated in 7 days", test: (p, now) => !!p.updatedAt && now - Date.parse(p.updatedAt.replace(" ", "T") + "Z") <= 7 * DAY },
];
type SortKey = 'name' | 'priceAsc' | 'priceDesc' | 'stockLow' | 'newest'
const SORTS: Record<SortKey, { label: string; fn: (a: UIProduct, b: UIProduct) => number }> = {
  name:       { label: "Name A–Z",            fn: (a, b) => a.name.localeCompare(b.name) },
  priceAsc:   { label: "Price: low to high",  fn: (a, b) => a.price - b.price },
  priceDesc:  { label: "Price: high to low",  fn: (a, b) => b.price - a.price },
  stockLow:   { label: "Stock vs par: lowest", fn: (a, b) => (a.stock / (a.par || 1)) - (b.stock / (b.par || 1)) },
  newest:     { label: "Newest first",        fn: (a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")) },
};

// Filters persist in the URL (?cat=Wine&stock=low…) so a view can be bookmarked.
interface Filters { q: string; cat: string; stock: string; time: string; sort: SortKey; view: 'grid' | 'table' }
const isSortKey = (k: string | null): k is SortKey => !!k && k in SORTS

function readParams(): Filters {
  const u = new URLSearchParams(window.location.search);
  return {
    q: u.get("q") || "", cat: u.get("cat") || "All", stock: u.get("stock") || "all",
    time: u.get("time") || "any", sort: isSortKey(u.get("sort")) ? u.get("sort") as SortKey : "name", view: u.get("view") === "table" ? "table" : "grid",
  };
}
function writeParams(f: Filters) {
  const u = new URLSearchParams(window.location.search);
  const def: Filters = { q: "", cat: "All", stock: "all", time: "any", sort: "name", view: "grid" };
  for (const k of Object.keys(def) as (keyof Filters)[]) { if (f[k] && f[k] !== def[k]) u.set(k, f[k]); else u.delete(k); }
  const qs = u.toString();
  window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash);
}

function stockTone(p: UIProduct) {
  if (p.stock <= 0) return "is-bad";
  if (p.par > 0 && p.stock <= p.par) return "is-warn";
  return "";
}

interface ProductsScreenProps {
  products: UIProduct[]
  setProducts: Setter<UIProduct[]>
  /** false: closed · true: new product · a product: editing it */
  open: boolean | UIProduct
  setOpen: (v: boolean | UIProduct) => void
}

function ProductsScreen({ products, setProducts, open, setOpen }: ProductsScreenProps) {
  // open: false | true (new) | product object (edit)
  const editing = open && typeof open === "object" ? open : null;
  const [f, setFilters] = React.useState(readParams);
  const [now] = React.useState(() => Date.now());
  const [confirmSku, setConfirmSku] = React.useState<string | null>(null);
  const [catsOpen, setCatsOpen] = React.useState(false);
  const setF = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters(prev => { const next = { ...prev, [k]: v }; writeParams(next); return next; });
  const clearAll = () => { const next = { ...readParams(), q: "", cat: "All", stock: "all", time: "any" }; writeParams(next); setFilters(next); };

  const save = async (p: ProductFormValues) => {
    if (mzApp.current?.live) {
      try {
        if (editing) await api.updateProduct(editing.id!, p);
        else await api.createProduct(p);
        await mzApp.current.reload();
        toast(editing ? `${p.name} updated` : `${p.name} added`, { kind: "ok" });
      } catch (ex) { toast(errorMessage(ex, "Save failed"), { kind: "danger" }); }
      setOpen(false);
      return;
    }
    if (editing) {
      setProducts(prev => prev.map(x => x.sku === editing.sku ? { ...x, ...offlineFields(p), sku: editing.sku, reserved: x.reserved || 0 } : x));
    } else {
      const sku = p.sku || `SKU-${String(1000 + products.length + 1)}`;
      setProducts(prev => [...prev, { ...offlineFields(p), sku, stock: +p.stock || 0, reserved: 0, par: +p.par || 100, createdAt: new Date().toISOString() }]);
    }
    setOpen(false);
  };
  const remove = async (p: UIProduct) => {
    setConfirmSku(null);
    if (mzApp.current?.live) {
      try { await api.deleteProduct(p.id!); await mzApp.current.reload(); toast(`${p.name} removed`, { kind: "warn" }); }
      catch (ex) { toast(errorMessage(ex, "Delete failed"), { kind: "danger" }); }
      return;
    }
    setProducts(prev => prev.filter(x => x.sku !== p.sku));
    toast(`${p.name} removed`, { kind: "warn", undo: () => setProducts(prev => [...prev, p]) });
  };
  const renameCategory = async (from: string, to: string) => {
    const affected = products.filter(p => p.cat === from);
    if (mzApp.current?.live) {
      try { await Promise.all(affected.map(p => api.updateProduct(p.id!, { cat: to }))); await mzApp.current.reload(); }
      catch (ex) { toast(errorMessage(ex, "Rename failed"), { kind: "danger" }); return; }
    } else {
      setProducts(prev => prev.map(p => p.cat === from ? { ...p, cat: to } : p));
    }
    if (f.cat === from) setF("cat", to);
    toast(`${from} renamed to ${to} on ${affected.length} product${affected.length === 1 ? "" : "s"}`, { kind: "ok" });
  };

  if (products.length === 0) {
    return (<>
      <PageHead title="Products" sub="No products yet" actions={<button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Add product</button>} />
      <div className="page-body">
        <EmptyState icon="boxes" title="Build your catalog" body="Add the SKUs you stock. They'll appear in your clients' portal so they can browse and order." cta="Add first product" onCta={() => setOpen(true)} />
      </div>
      {open && <ProductForm initial={editing} onSubmit={save} onClose={() => setOpen(false)} />}
    </>);
  }

  const cats = [...new Set<string>(products.map(p => p.cat))].sort((a, b) => a.localeCompare(b));
  const catOpts = [{ id: "All", label: "All", count: products.length }, ...cats.map(c => ({ id: c, label: c, count: products.filter(p => p.cat === c).length }))];
  const stockF = STOCK_FILTERS.find(s => s.id === f.stock) || STOCK_FILTERS[0];
  const timeF = TIME_FILTERS.find(t => t.id === f.time) || TIME_FILTERS[0];
  const ql = f.q.trim().toLowerCase();
  const inCat = products.filter(p => f.cat === "All" || p.cat === f.cat);
  const list = inCat
    .filter(p => stockF.test(p, now))
    .filter(p => timeF.test(p, now))
    .filter(p => !ql || [p.name, p.sku, p.brand, p.barcode].some(v => String(v || "").toLowerCase().includes(ql)))
    .sort(SORTS[f.sort].fn);
  const lowCount = products.filter(p => STOCK_FILTERS[1].test(p, now)).length + products.filter(p => STOCK_FILTERS[2].test(p, now)).length;
  const filtered = list.length !== products.length;

  const actions = (p: UIProduct) => (
    <div className="prod-acts" onClick={e => e.stopPropagation()}>
      {confirmSku === p.sku
        ? <><button className="btn btn-sm" onClick={() => setConfirmSku(null)}>Keep</button><button className="btn btn-sm btn-danger" onClick={() => remove(p)}>Remove</button></>
        : <><button className="iconbtn" onClick={() => setOpen(p)} aria-label={`Edit ${p.name}`} title="Edit"><Icon name="edit" size={13} /></button>
            <button className="iconbtn" onClick={() => setConfirmSku(p.sku)} aria-label={`Remove ${p.name}`} title="Remove"><Icon name="x" size={13} /></button></>}
    </div>
  );

  return (<>
    <PageHead title="Products" sub={`${products.length} SKU${products.length === 1 ? "" : "s"} · ${cats.length} categor${cats.length === 1 ? "y" : "ies"}${lowCount ? ` · ${lowCount} low or out of stock` : ""}`} actions={<>
      <button className="btn" onClick={() => setCatsOpen(true)}><Icon name="layers" size={14} />Categories</button>
      <button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Add product</button>
    </>} />
    <div className="page-body">
      <div className="fbar">
        <SearchBox value={f.q} onChange={(v: string) => setF("q", v)} placeholder="Search name, SKU or brand" width={260} />
        <div className="fseg" role="group" aria-label="Stock status">
          {STOCK_FILTERS.map(s => {
            const n = s.id === "all" ? null : inCat.filter(s.test).length;
            return <button key={s.id} type="button" aria-pressed={f.stock === s.id} onClick={() => setF("stock", s.id)}>{s.label}{n != null && <span className="fchip-n">{n}</span>}</button>;
          })}
        </div>
        <label className="fselect"><Icon name="clock" size={13} />
          <select value={f.time} onChange={e => setF("time", e.target.value)} aria-label="Time">
            {TIME_FILTERS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        <span style={{ flex: 1 }} />
        <label className="fselect"><span>Sort</span>
          <select value={f.sort} onChange={e => setF("sort", e.target.value as SortKey)}>
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <div className="fseg" role="group" aria-label="View">
          <button type="button" aria-pressed={f.view === "grid"} onClick={() => setF("view", "grid")} aria-label="Grid view"><Icon name="grid" size={14} /></button>
          <button type="button" aria-pressed={f.view === "table"} onClick={() => setF("view", "table")} aria-label="Table view"><Icon name="layers" size={14} /></button>
        </div>
      </div>
      <FilterChips label="Category" options={catOpts} value={f.cat} onChange={(v: string) => setF("cat", v)} />
      <div className="fmeta" style={{ marginTop: 12 }}>
        <span>{filtered ? `${list.length} of ${products.length} products` : `${products.length} products`}</span>
        {filtered && <button type="button" className="linkbtn" style={{ fontSize: 13 }} onClick={clearAll}>Clear filters</button>}
      </div>

      {list.length === 0 ? (
        <div className="fempty">No products match these filters. <button type="button" className="linkbtn" onClick={clearAll}>Clear filters</button></div>
      ) : f.view === "grid" ? (
        <div className="prod-grid">
          {list.map(p => {
            const tone = stockTone(p);
            const pct = p.par > 0 ? Math.min(100, (p.stock / (p.par * 3)) * 100) : 100;
            return (
              <div className="prod-tile" key={p.sku} onClick={() => setOpen(p)} onKeyDown={e => e.key === "Enter" && setOpen(p)} role="button" tabIndex={0}>
                <div className="prod-tile-hd">
                  <div className="prod-ic" style={p.image ? { backgroundImage: `url(${p.image})` } : undefined}>{!p.image && <CatIcon cat={p.cat} />}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="prod-name">{p.name}{p.featured && <span className="prod-star" title="Featured">★</span>}</div>
                    <div className="prod-sub"><span className="mono">{p.sku}</span> · {p.cat}{p.volume ? ` · ${p.volume}` : ""}</div>
                  </div>
                  {actions(p)}
                </div>
                <div className="prod-stats">
                  <div><small>Price</small><b>{eur(p.price)}</b></div>
                  <div><small>Stock</small><b className={tone ? `tone-${tone === "is-bad" ? "bad" : "warn"}` : ""}>{int(p.stock)}</b></div>
                  <div><small>Reserved</small><b>{int(p.reserved || 0)}</b></div>
                </div>
                <div className="pbar" title={`${p.stock} on hand · par ${p.par}`}><i className={tone} style={{ width: `${Math.max(pct, p.stock > 0 ? 3 : 0)}%` }} /></div>
                <div className="prod-foot">
                  <span>Par {int(p.par)}</span>
                  {p.stock <= 0 ? <span className="tone-bad">Out of stock</span> : tone ? <span className="tone-warn">Low stock</span> : <span>{(p.stock / (p.par || 1)).toFixed(1)}× par</span>}
                </div>
                {p.active === false && <div className="prod-inactive">Inactive · hidden from clients</div>}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card" style={{ overflow: "hidden" }}>
          <table className="emp-table prod-table">
            <thead><tr><th style={{ width: 44 }}></th><th>Product</th><th>Category</th><th className="num">Price</th><th className="num">Stock</th><th className="num">Par</th><th className="num">Reserved</th><th>Status</th><th></th></tr></thead>
            <tbody>{list.map(p => {
              const tone = stockTone(p);
              return (
                <tr key={p.sku} className="emp-row" onClick={() => setOpen(p)}>
                  <td><div className="prod-ic sm"><CatIcon cat={p.cat} size={15} /></div></td>
                  <td><div style={{ fontWeight: 500 }}>{p.name}</div><div className="prod-sub mono">{p.sku}</div></td>
                  <td>{p.cat}</td>
                  <td className="num">{eur(p.price)}</td>
                  <td className="num"><b className={tone ? `tone-${tone === "is-bad" ? "bad" : "warn"}` : ""}>{int(p.stock)}</b></td>
                  <td className="num">{int(p.par)}</td>
                  <td className="num">{int(p.reserved || 0)}</td>
                  <td>{p.stock <= 0 ? <span className="tone-bad">Out</span> : tone ? <span className="tone-warn">Low</span> : <span style={{ color: "var(--ok)" }}>OK</span>}</td>
                  <td style={{ textAlign: "right" }}>{actions(p)}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </div>
    {open && <ProductForm initial={editing} onSubmit={save} onClose={() => setOpen(false)} />}
    {catsOpen && <CategoryManager products={products} onRename={renameCategory} onClose={() => setCatsOpen(false)} />}
  </>);
}

function CategoryManager({ products, onRename, onClose }: { products: UIProduct[]; onRename: (from: string, to: string) => Promise<void>; onClose: () => void }) {
  const cats = [...new Set<string>(products.map(p => p.cat))].sort((a, b) => a.localeCompare(b));
  const [names, setNames] = React.useState<Record<string, string>>(() => Object.fromEntries(cats.map(c => [c, c])));
  const [busy, setBusy] = React.useState(false);
  const changed = cats.filter(c => names[c]?.trim() && names[c].trim() !== c);
  const apply = async () => {
    setBusy(true);
    for (const c of changed) await onRename(c, names[c].trim());
    setBusy(false); onClose();
  };
  return (
    <Modal onClose={onClose} title="Categories" sub="Renaming a category updates every product in it. Clients see the new name in their catalog.">
      <div className="catmgr">
        {cats.map(c => (
          <div key={c} className="catmgr-row">
            <div className="prod-ic sm"><CatIcon cat={names[c] || c} size={15} /></div>
            <FormField label={`${products.filter(p => p.cat === c).length} product${products.filter(p => p.cat === c).length === 1 ? "" : "s"}`}>
              <input value={names[c]} onChange={e => setNames(n => ({ ...n, [c]: e.target.value }))} aria-label={`Rename ${c}`} />
            </FormField>
          </div>
        ))}
      </div>
      <div className="modal-foot">
        <span style={{ marginRight: "auto", fontSize: 13, color: "var(--ink-3)" }}>{changed.length ? `${changed.length} change${changed.length === 1 ? "" : "s"}` : "No changes"}</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn-accent btn" disabled={!changed.length || busy} onClick={apply}>{busy ? "Saving…" : "Save"}</button>
      </div>
    </Modal>
  );
}

/** Product editor state: inputs hold strings until saved. */
interface ProductFormValues {
  name: string; brand: string; sku: string; barcode: string
  cat: string; unit: string; unitsPerCase: number | string; volume: string
  abv: number | string; supplier: string
  cost: number | string; price: number | string; vat: number | string
  stock: number | string; par: number | string; minOrder: number | string; reorderQty: number | string
  weight: number | string; width: number | string; height: number | string; depth: number | string
  description: string; image: string
  active: boolean; featured: boolean; perishable: boolean; requiresAge: boolean
}

// Offline demo: store numbers as numbers, so later arithmetic (totals, toFixed) works.
const num = (v: number | string) => Number(v) || 0
function offlineFields(p: ProductFormValues) {
  return {
    name: p.name, brand: p.brand, barcode: p.barcode, cat: p.cat, unit: p.unit, volume: p.volume,
    supplier: p.supplier, description: p.description, image: p.image,
    active: p.active, featured: p.featured, perishable: p.perishable, requiresAge: p.requiresAge,
    price: num(p.price), cost: num(p.cost), vat: Number(p.vat), abv: num(p.abv),
    unitsPerCase: num(p.unitsPerCase) || 1, minOrder: num(p.minOrder) || 1, reorderQty: num(p.reorderQty),
  }
}

const PROD_CATS = ["Beer", "Wine", "Spirits", "Soft drinks", "Water", "Juice", "Coffee & Tea", "Mixers", "Snacks", "Other"];
const PROD_UNITS = ["bottle", "can", "case", "keg", "carton", "pallet", "box", "kg", "L"];
const PROD_VATS = [
  { v: 0, label: "0% — Zero-rated" },
  { v: 4, label: "4% — Super-reduced" },
  { v: 10, label: "10% — Reduced" },
  { v: 21, label: "21% — Standard" },
];

function ProductForm({ initial, onSubmit, onClose }: { initial: UIProduct | null; onSubmit: (p: ProductFormValues) => void; onClose: () => void }) {
  const isEdit = !!initial;
  const [f, setF] = React.useState<ProductFormValues>(() => ({
    name: "", brand: "", sku: "", barcode: "",
    cat: "Beer", unit: "bottle", unitsPerCase: 24, volume: "33cl",
    abv: "", supplier: "",
    cost: "", price: "", vat: 21,
    stock: 100, par: 50, minOrder: 1, reorderQty: 50,
    weight: "", width: "", height: "", depth: "",
    description: "", image: "",
    active: true, featured: false, perishable: false, requiresAge: false,
    ...(initial || {}),
  }));
  const set = <K extends keyof ProductFormValues>(k: K, v: ProductFormValues[K]) => setF(s => ({ ...s, [k]: v }));
  const margin = +f.price && +f.cost ? (((+f.price - +f.cost) / +f.price) * 100) : 0;
  const priceIncVat = +f.price ? (+f.price * (1 + (+f.vat / 100))) : 0;

  const ok = f.name.trim() && +f.price > 0 && f.cat;

  return (
    <Modal onClose={onClose} title={isEdit ? `Edit ${initial.name}` : "Add product"} sub={isEdit ? `${initial.sku} · changes apply immediately across the platform.` : "Catalog entry will be visible to your clients immediately after saving."}>
      <div className="pf-grid">
        {/* LEFT — image + preview */}
        <aside className="pf-aside">
          <div className="pf-image" style={f.image ? { backgroundImage: `url(${f.image})` } : {}}>
            {!f.image && <div className="pf-img-empty"><Icon name="image" size={24} /><span>Product image</span></div>}
          </div>
          <FormField label="Image URL"><input value={f.image} onChange={e => set("image", e.target.value)} placeholder="https://…" /></FormField>
          <div className="pf-prev">
            <div className="pf-prev-row"><span>Margin</span><b className="mono">{margin ? `${margin.toFixed(1)}%` : "—"}</b></div>
            <div className="pf-prev-row"><span>Price inc. VAT</span><b className="mono">{priceIncVat ? `€${priceIncVat.toFixed(2)}` : "—"}</b></div>
            <div className="pf-prev-row"><span>Case price</span><b className="mono">{(+f.price && +f.unitsPerCase) ? `€${(+f.price * +f.unitsPerCase).toFixed(2)}` : "—"}</b></div>
            <div className="pf-prev-row"><span>Stock value</span><b className="mono">{(+f.cost && +f.stock) ? `€${(+f.cost * +f.stock).toFixed(0)}` : "—"}</b></div>
          </div>
        </aside>

        {/* RIGHT — sectioned fields */}
        <div className="pf-main">
          <div className="pf-sec">
            <div className="pf-sec-hd">Basic info</div>
            <FormField label="Product name *"><input autoFocus value={f.name} onChange={e => set("name", e.target.value)} placeholder="Estrella Damm 33cl × 24" /></FormField>
            <div className="pf-row-2">
              <FormField label="Brand"><input value={f.brand} onChange={e => set("brand", e.target.value)} placeholder="Estrella Damm" /></FormField>
              <FormField label="Supplier"><input value={f.supplier} onChange={e => set("supplier", e.target.value)} placeholder="Distribuciones Iberia" /></FormField>
            </div>
            <div className="pf-row-2">
              <FormField label="Category *">
                <select value={f.cat} onChange={e => set("cat", e.target.value)}>
                  {PROD_CATS.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </FormField>
              <FormField label="Volume / size"><input value={f.volume} onChange={e => set("volume", e.target.value)} placeholder="33cl, 75cl, 5L keg" /></FormField>
            </div>
            <FormField label="Description"><textarea rows={2} value={f.description} onChange={e => set("description", e.target.value)} placeholder="Optional — appears in product drawer on the client portal." /></FormField>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Identifiers & packaging</div>
            <div className="pf-row-3">
              <FormField label="SKU"><input value={f.sku} onChange={e => set("sku", e.target.value)} placeholder="Auto" /></FormField>
              <FormField label="Barcode (EAN/UPC)"><input value={f.barcode} onChange={e => set("barcode", e.target.value)} placeholder="8410793000216" /></FormField>
              <FormField label="ABV %"><input type="number" min="0" max="100" step="0.1" value={f.abv} onChange={e => set("abv", e.target.value)} placeholder="5.4" /></FormField>
            </div>
            <div className="pf-row-3">
              <FormField label="Unit">
                <select value={f.unit} onChange={e => set("unit", e.target.value)}>
                  {PROD_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                </select>
              </FormField>
              <FormField label="Units per case"><input type="number" min="1" value={f.unitsPerCase} onChange={e => set("unitsPerCase", e.target.value)} /></FormField>
              <FormField label="Min. order qty"><input type="number" min="1" value={f.minOrder} onChange={e => set("minOrder", e.target.value)} /></FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Pricing</div>
            <div className="pf-row-3">
              <FormField label="Cost price (€)"><input type="number" min="0" step="0.01" value={f.cost} onChange={e => set("cost", e.target.value)} placeholder="11.20" /></FormField>
              <FormField label="Sale price (€) *"><input type="number" min="0" step="0.01" value={f.price} onChange={e => set("price", e.target.value)} placeholder="18.40" /></FormField>
              <FormField label="VAT rate">
                <select value={f.vat} onChange={e => set("vat", +e.target.value)}>
                  {PROD_VATS.map(v => <option key={v.v} value={v.v}>{v.label}</option>)}
                </select>
              </FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Inventory</div>
            <div className="pf-row-3">
              <FormField label="Stock on hand"><input type="number" min="0" value={f.stock} onChange={e => set("stock", e.target.value)} /></FormField>
              <FormField label="Par (low-stock alert)"><input type="number" min="0" value={f.par} onChange={e => set("par", e.target.value)} /></FormField>
              <FormField label="Reorder qty"><input type="number" min="0" value={f.reorderQty} onChange={e => set("reorderQty", e.target.value)} /></FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Dimensions & logistics</div>
            <div className="pf-row-4">
              <FormField label="Weight (kg)"><input type="number" min="0" step="0.01" value={f.weight} onChange={e => set("weight", e.target.value)} placeholder="0.5" /></FormField>
              <FormField label="W (cm)"><input type="number" min="0" value={f.width} onChange={e => set("width", e.target.value)} /></FormField>
              <FormField label="H (cm)"><input type="number" min="0" value={f.height} onChange={e => set("height", e.target.value)} /></FormField>
              <FormField label="D (cm)"><input type="number" min="0" value={f.depth} onChange={e => set("depth", e.target.value)} /></FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">Flags</div>
            <div className="pf-flags">
              <PfToggle on={f.active}      onChange={v => set("active", v)}      label="Active in catalog"   sub="Visible to clients" />
              <PfToggle on={f.featured}    onChange={v => set("featured", v)}    label="Feature on dashboard" sub="Promotes on client homepage" />
              <PfToggle on={f.perishable}  onChange={v => set("perishable", v)}  label="Perishable"          sub="Flag for FEFO picking" />
              <PfToggle on={f.requiresAge} onChange={v => set("requiresAge", v)} label="Age restricted (18+)" sub="Driver verifies ID on delivery" />
            </div>
          </div>
        </div>
      </div>
      <div className="modal-foot">
        <span style={{ marginRight: "auto", fontSize: 12, color: "var(--ink-3)" }}>{ok ? "Ready to save" : "Name, sale price and category are required"}</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn-accent btn" disabled={!ok} onClick={() => onSubmit({
          ...f,
          price: +f.price, cost: +f.cost || 0, stock: +f.stock || 0, par: +f.par || 0,
          minOrder: +f.minOrder || 1, reorderQty: +f.reorderQty || 0,
          unitsPerCase: +f.unitsPerCase || 1, abv: +f.abv || 0, vat: +f.vat || 0,
          weight: +f.weight || 0, width: +f.width || 0, height: +f.height || 0, depth: +f.depth || 0,
        })}><Icon name="check" size={13} />{isEdit ? "Save changes" : "Save product"}</button>
      </div>
    </Modal>
  );
}

function PfToggle({ on, onChange, label, sub }: { on: boolean; onChange: (v: boolean) => void; label: string; sub: string }) {
  return (
    <button type="button" className={"pf-tog" + (on ? " on" : "")} onClick={() => onChange(!on)}>
      <span className={"toggle" + (on ? " on" : "")} aria-hidden="true"><span className="thumb" /></span>
      <span style={{ display: "flex", flexDirection: "column", textAlign: "left", gap: 1 }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)" }}>{label}</span>
        <span style={{ fontSize: 11, color: "var(--ink-3)" }}>{sub}</span>
      </span>
    </button>
  );
}


export { ProductsScreen, ProductForm, CatIcon };
