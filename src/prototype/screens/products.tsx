// screens/products.tsx — product catalog for Owner (and Manager): filters by
// category, stock status and time; grid or table; category rename. What goods cost
// us (cost price, margin, stock value) shows only to people with fin.view.

import * as React from 'react'
import api from '../../api.ts'
import { DecimalInput, EmptyState, FilterChips, FormField, Modal, PageHead, SearchBox } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { mzApp, toast } from '../runtime.ts'
import { seesFinance } from '../session.ts'
import { eur, eur0, int, matches, num1, pct1 } from '../format.ts'
import { standardVat, vatChoices } from '../country.ts'
import { netOfVat, unitMargin } from '../margin.ts'
import { ExportProductsButton, ImportProductsModal } from './product-import.tsx'
import { ReceiveStockDialog } from './scanner.tsx'
import { decimalComma, t, tn } from '../../i18n.ts'

// Placeholder numbers with the language's decimal separator.
const dec = (s: string) => decimalComma ? s.replace('.', ',') : s

// Category glyphs (24×24 stroke paths). Unknown categories fall back to a box.
const CAT_PATHS = {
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
// Albanian category names share the English glyphs.
const CAT_ALIASES = { "Birrë": "Beer", "Verë": "Wine", "Pije alkoolike": "Spirits", "Kafe & Çaj": "Coffee & Tea", "Mikserë": "Mixers", "Pije freskuese": "Soft drinks", "Ujë": "Water", "Lëngje": "Juice", "Ushqime të lehta": "Snacks" };
function CatIcon({ cat, size = 18 }) {
  const d = CAT_PATHS[cat] || CAT_PATHS[CAT_ALIASES[cat]] || "M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8";
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={d} /></svg>;
}

const STOCK_FILTERS = [
  { id: "all", label: t("All stock"), test: () => true },
  { id: "low", label: t("Low"), test: p => p.par > 0 && p.stock > 0 && p.stock <= p.par },
  { id: "out", label: t("Out"), test: p => p.stock <= 0 },
  { id: "reserved", label: t("Reserved"), test: p => (p.reserved || 0) > 0 },
];
const DAY = 86400000;
const TIME_FILTERS = [
  { id: "any", label: t("Any time"), test: () => true },
  { id: "new", label: t("Added in 30 days"), test: (p, now) => p.createdAt && now - Date.parse(p.createdAt.replace(" ", "T") + "Z") <= 30 * DAY },
  { id: "updated", label: t("Updated in 7 days"), test: (p, now) => p.updatedAt && now - Date.parse(p.updatedAt.replace(" ", "T") + "Z") <= 7 * DAY },
];
const SORTS = {
  name:       { label: t("Name A–Z"),            fn: (a, b) => a.name.localeCompare(b.name) },
  priceAsc:   { label: t("Price: low to high"),  fn: (a, b) => a.price - b.price },
  priceDesc:  { label: t("Price: high to low"),  fn: (a, b) => b.price - a.price },
  stockLow:   { label: t("Stock vs par: lowest"), fn: (a, b) => (a.stock / (a.par || 1)) - (b.stock / (b.par || 1)) },
  newest:     { label: t("Newest first"),        fn: (a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")) },
};

// Filters persist in the URL (?cat=Wine&stock=low…) so a view can be bookmarked.
function readParams() {
  const u = new URLSearchParams(window.location.search);
  return {
    q: u.get("q") || "", cat: u.get("cat") || "All", stock: u.get("stock") || "all",
    time: u.get("time") || "any", sort: SORTS[u.get("sort")] ? u.get("sort") : "name", view: u.get("view") === "table" ? "table" : "grid",
  };
}
function writeParams(f) {
  const u = new URLSearchParams(window.location.search);
  const def = { q: "", cat: "All", stock: "all", time: "any", sort: "name", view: "grid" };
  for (const k of Object.keys(def)) { if (f[k] && f[k] !== def[k]) u.set(k, f[k]); else u.delete(k); }
  const qs = u.toString();
  window.history.replaceState(null, "", window.location.pathname + (qs ? `?${qs}` : "") + window.location.hash);
}

function stockTone(p) {
  if (p.stock <= 0) return "is-bad";
  if (p.par > 0 && p.stock <= p.par) return "is-warn";
  return "";
}

function ProductsScreen({ products, setProducts, open, setOpen }) {
  const live = !!mzApp.current?.live;
  const [importOpen, setImportOpen] = React.useState(false);
  const [receiveOpen, setReceiveOpen] = React.useState(false);
  // open: false | true (new) | product object (edit)
  const editing = open && typeof open === "object" ? open : null;
  const [f, setFilters] = React.useState(readParams);
  const [now] = React.useState(() => Date.now());
  const [confirmSku, setConfirmSku] = React.useState(null);
  const [catsOpen, setCatsOpen] = React.useState(false);
  const setF = (k, v) => setFilters(prev => { const next = { ...prev, [k]: v }; writeParams(next); return next; });
  const clearAll = () => { const next = { ...readParams(), q: "", cat: "All", stock: "all", time: "any" }; writeParams(next); setFilters(next); };

  const save = async (p) => {
    if (mzApp.current?.live) {
      try {
        if (editing) await api.updateProduct(editing.id, p);
        else await api.createProduct(p);
      } catch (ex) { toast(t(ex.message || "Save failed"), { kind: "danger" }); return; }   // refused: the form stays open with what was typed
      await mzApp.current.reload();
      toast(editing ? t("{name} updated", { name: p.name }) : t("{name} added", { name: p.name }), { kind: "ok" });
      setOpen(false);
      return;
    }
    if (editing) {
      setProducts(prev => prev.map(x => x.sku === editing.sku ? { ...x, ...p, sku: editing.sku, reserved: x.reserved || 0 } : x));
    } else {
      const sku = p.sku || `SKU-${String(1000 + products.length + 1)}`;
      setProducts(prev => [...prev, { ...p, sku, stock: +p.stock || 0, reserved: 0, par: +p.par || 100, createdAt: new Date().toISOString() }]);
    }
    setOpen(false);
  };
  const remove = async (p) => {
    setConfirmSku(null);
    if (mzApp.current?.live) {
      try { await api.deleteProduct(p.id); await mzApp.current.reload(); toast(t("{name} removed", { name: p.name }), { kind: "warn" }); }
      catch (ex) { toast(t(ex.message || "Delete failed"), { kind: "danger" }); }
      return;
    }
    setProducts(prev => prev.filter(x => x.sku !== p.sku));
    toast(t("{name} removed", { name: p.name }), { kind: "warn", undo: () => setProducts(prev => [...prev, p]) });
  };
  const renameCategory = async (from, to) => {
    const affected = products.filter(p => p.cat === from);
    if (mzApp.current?.live) {
      try { await Promise.all(affected.map(p => api.updateProduct(p.id, { cat: to }))); await mzApp.current.reload(); }
      catch (ex) { toast(t(ex.message || "Rename failed"), { kind: "danger" }); return; }
    } else {
      setProducts(prev => prev.map(p => p.cat === from ? { ...p, cat: to } : p));
    }
    if (f.cat === from) setF("cat", to);
    toast(t("{from} renamed to {to} on {n} products", { from, to, n: affected.length }), { kind: "ok" });
  };

  if (products.length === 0) {
    return (<>
      <PageHead title={t("Products")} sub={t("No products yet")} actions={<>
        {live && <button className="btn" onClick={() => setImportOpen(true)}><Icon name="upload" size={14} />{t("Import")}</button>}
        <button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />{t("Add product")}</button>
      </>} />
      <div className="page-body">
        <EmptyState icon="boxes" title={t("Build your catalog")} body={live ? t("Add the products you stock one by one, or import your whole catalog from a spreadsheet. They'll appear in your clients' portal so they can browse and order.") : t("Add the products you stock. They'll appear in your clients' portal so they can browse and order.")} cta={t("Add first product")} onCta={() => setOpen(true)} />
      </div>
      {importOpen && <ImportProductsModal onClose={() => setImportOpen(false)} />}
      {open && <ProductForm initial={editing} onSubmit={save} onClose={() => setOpen(false)} />}
    </>);
  }

  const cats = [...new Set<string>(products.map(p => p.cat))].sort((a, b) => a.localeCompare(b));
  const catOpts = [{ id: "All", label: t("All"), count: products.length }, ...cats.map(c => ({ id: c, label: t(c), count: products.filter(p => p.cat === c).length }))];
  const stockF = STOCK_FILTERS.find(s => s.id === f.stock) || STOCK_FILTERS[0];
  const timeF = TIME_FILTERS.find(tf => tf.id === f.time) || TIME_FILTERS[0];
  const ql = f.q.trim().toLowerCase();
  const inCat = products.filter(p => f.cat === "All" || p.cat === f.cat);
  const list = inCat
    .filter(p => stockF.test(p))
    .filter(p => timeF.test(p, now))
    .filter(p => matches(ql, p.name, p.sku, p.brand, p.barcode, p.cat, t(p.cat)))
    .sort(SORTS[f.sort].fn);
  const lowCount = products.filter(STOCK_FILTERS[1].test).length + products.filter(STOCK_FILTERS[2].test).length;
  const filtered = list.length !== products.length;

  const actions = (p) => (
    <div className="prod-acts" onClick={e => e.stopPropagation()}>
      {confirmSku === p.sku
        ? <><button className="btn btn-sm" onClick={() => setConfirmSku(null)}>{t("Keep")}</button><button className="btn btn-sm btn-danger" onClick={() => remove(p)}>{t("Remove")}</button></>
        : <><button className="iconbtn" onClick={() => setOpen(p)} aria-label={t("Edit {name}", { name: p.name })} title={t("Edit")}><Icon name="edit" size={13} /></button>
            <button className="iconbtn" onClick={() => setConfirmSku(p.sku)} aria-label={t("Remove {name}", { name: p.name })} title={t("Remove")}><Icon name="x" size={13} /></button></>}
    </div>
  );

  return (<>
    <PageHead title={t("Products")} sub={`${tn(products.length, "1 product", "{n} products")} · ${tn(cats.length, "1 category", "{n} categories")}${lowCount ? ` · ${t("{n} low or out of stock", { n: lowCount })}` : ""}`} actions={<>
      <button className="btn" onClick={() => setCatsOpen(true)}><Icon name="layers" size={14} />{t("Categories")}</button>
      {live && <button className="btn" onClick={() => setReceiveOpen(true)}><Icon name="scan" size={14} />{t("Receive stock")}</button>}
      {live && <button className="btn" onClick={() => setImportOpen(true)}><Icon name="upload" size={14} />{t("Import")}</button>}
      <ExportProductsButton products={products} />
      <button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />{t("Add product")}</button>
    </>} />
    {importOpen && <ImportProductsModal onClose={() => setImportOpen(false)} />}
    {receiveOpen && <ReceiveStockDialog products={products} onClose={() => setReceiveOpen(false)} />}
    <div className="page-body">
      <div className="fbar">
        <SearchBox value={f.q} onChange={v => setF("q", v)} placeholder={t("Search name, SKU or brand")} width={260} />
        <div className="fseg" role="group" aria-label={t("Stock status")}>
          {STOCK_FILTERS.map(s => {
            const n = s.id === "all" ? null : inCat.filter(s.test).length;
            return <button key={s.id} type="button" aria-pressed={f.stock === s.id} onClick={() => setF("stock", s.id)}>{s.label}{n != null && <span className="fchip-n">{n}</span>}</button>;
          })}
        </div>
        <label className="fselect"><Icon name="clock" size={13} />
          <select value={f.time} onChange={e => setF("time", e.target.value)} aria-label={t("Time")}>
            {TIME_FILTERS.map(tf => <option key={tf.id} value={tf.id}>{tf.label}</option>)}
          </select>
        </label>
        <span style={{ flex: 1 }} />
        <label className="fselect"><span>{t("Sort")}</span>
          <select value={f.sort} onChange={e => setF("sort", e.target.value)}>
            {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <div className="fseg" role="group" aria-label={t("View")}>
          <button type="button" aria-pressed={f.view === "grid"} onClick={() => setF("view", "grid")} aria-label={t("Grid view")}><Icon name="grid" size={14} /></button>
          <button type="button" aria-pressed={f.view === "table"} onClick={() => setF("view", "table")} aria-label={t("Table view")}><Icon name="layers" size={14} /></button>
        </div>
      </div>
      <FilterChips label={t("Category")} options={catOpts} value={f.cat} onChange={v => setF("cat", v)} />
      <div className="fmeta" style={{ marginTop: 12 }}>
        <span>{filtered ? t("{n} of {total} products", { n: list.length, total: products.length }) : tn(products.length, "1 product", "{n} products")}</span>
        {filtered && <button type="button" className="linkbtn" style={{ fontSize: 13 }} onClick={clearAll}>{t("Clear filters")}</button>}
      </div>

      {list.length === 0 ? (
        <div className="fempty">{t("No products match these filters.")} <button type="button" className="linkbtn" onClick={clearAll}>{t("Clear filters")}</button></div>
      ) : f.view === "grid" ? (
        <div className="prod-grid">
          {list.map(p => {
            const tone = stockTone(p);
            const pct = p.par > 0 ? Math.min(100, (p.stock / (p.par * 3)) * 100) : 100;
            return (
              <div className="prod-tile" key={p.sku} onClick={() => setOpen(p)} onKeyDown={e => e.key === "Enter" && setOpen(p)} role="button" tabIndex={0}>
                <div className="prod-tile-hd">
                  <div className="prod-ic" style={p.image ? { backgroundImage: `url(${p.image})` } : null}>{!p.image && <CatIcon cat={p.cat} />}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="prod-name">{p.name}{p.featured && <span className="prod-star" title={t("Featured")}>★</span>}</div>
                    <div className="prod-sub"><span className="mono">{p.sku}</span> · {t(p.cat)}{p.volume ? ` · ${p.volume}` : ""}</div>
                  </div>
                  {actions(p)}
                </div>
                <div className="prod-stats">
                  <div><small>{t("Price")}</small><b>{eur(p.price)}</b></div>
                  <div><small>{t("Stock")}</small><b className={tone ? `tone-${tone === "is-bad" ? "bad" : "warn"}` : ""}>{int(p.stock)}</b></div>
                  <div><small>{t("Reserved")}</small><b>{int(p.reserved || 0)}</b></div>
                </div>
                <div className="pbar" title={t("{n} on hand · par {par}", { n: p.stock, par: p.par })}><i className={tone} style={{ width: `${Math.max(pct, p.stock > 0 ? 3 : 0)}%` }} /></div>
                <div className="prod-foot">
                  <span>{t("Par")} {int(p.par)}</span>
                  {p.stock <= 0 ? <span className="tone-bad">{t("Out of stock")}</span> : tone ? <span className="tone-warn">{t("Low stock")}</span> : <span>{t("{x}× par", { x: num1(p.stock / (p.par || 1)) })}</span>}
                </div>
                {p.active === false && <div className="prod-inactive">{t("Inactive · hidden from clients")}</div>}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card" style={{ overflow: "hidden" }}>
          <table className="emp-table prod-table">
            <thead><tr><th style={{ width: 44 }}></th><th>{t("Product")}</th><th>{t("Category")}</th><th className="num">{t("Price")}</th><th className="num">{t("Stock")}</th><th className="num">{t("Par")}</th><th className="num">{t("Reserved")}</th><th>{t("Status")}</th><th></th></tr></thead>
            <tbody>{list.map(p => {
              const tone = stockTone(p);
              return (
                <tr key={p.sku} className="emp-row" onClick={() => setOpen(p)}>
                  <td><div className="prod-ic sm"><CatIcon cat={p.cat} size={15} /></div></td>
                  <td><div style={{ fontWeight: 500 }}>{p.name}</div><div className="prod-sub mono">{p.sku}</div></td>
                  <td>{t(p.cat)}</td>
                  <td className="num">{eur(p.price)}</td>
                  <td className="num"><b className={tone ? `tone-${tone === "is-bad" ? "bad" : "warn"}` : ""}>{int(p.stock)}</b></td>
                  <td className="num">{int(p.par)}</td>
                  <td className="num">{int(p.reserved || 0)}</td>
                  <td>{p.stock <= 0 ? <span className="tone-bad">{t("Out")}</span> : tone ? <span className="tone-warn">{t("Low")}</span> : <span style={{ color: "var(--ok)" }}>{t("OK")}</span>}</td>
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

function CategoryManager({ products, onRename, onClose }) {
  const cats = [...new Set<string>(products.map(p => p.cat))].sort((a, b) => a.localeCompare(b));
  const [names, setNames] = React.useState(() => Object.fromEntries(cats.map(c => [c, c])));
  const [busy, setBusy] = React.useState(false);
  const changed = cats.filter(c => names[c]?.trim() && names[c].trim() !== c);
  const apply = async () => {
    setBusy(true);
    for (const c of changed) await onRename(c, names[c].trim());
    setBusy(false); onClose();
  };
  return (
    <Modal onClose={onClose} title={t("Categories")} sub={t("Renaming a category updates every product in it. Clients see the new name in their catalog.")}>
      <div className="catmgr">
        {cats.map(c => (
          <div key={c} className="catmgr-row">
            <div className="prod-ic sm"><CatIcon cat={names[c] || c} size={15} /></div>
            <FormField label={tn(products.filter(p => p.cat === c).length, "1 product", "{n} products")}>
              <input value={names[c]} onChange={e => setNames(n => ({ ...n, [c]: e.target.value }))} aria-label={t("Rename {name}", { name: c })} />
            </FormField>
          </div>
        ))}
      </div>
      <div className="modal-foot">
        <span style={{ marginRight: "auto", fontSize: 13, color: "var(--ink-3)" }}>{changed.length ? tn(changed.length, "1 change", "{n} changes") : t("No changes")}</span>
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn-accent btn" disabled={!changed.length || busy} onClick={apply}>{busy ? t("Saving…") : t("Save")}</button>
      </div>
    </Modal>
  );
}

// Suggested categories, stored in English (as imports and the Kosovo demo do) and shown with t(). Any name works.
const PROD_CATS = ["Beer", "Wine", "Spirits", "Soft drinks", "Water", "Juice", "Coffee & Tea", "Mixers", "Snacks", "Other"];
const PROD_UNITS = ["bottle", "can", "case", "keg", "carton", "pallet", "box", "kg", "L"];
// Sold by the pack: the price is already for the whole case, carton, box or pallet, not for one bottle in it.
const PACK_UNITS = ["case", "carton", "box", "pallet"];

function ProductForm({ initial, onSubmit, onClose }) {
  const isEdit = !!initial;
  // On the server, stock moves by receiving, picking and delivering; it ignores a number typed into an edit.
  const stockByReceiving = isEdit && !!mzApp.current?.live;
  const [f, setF] = React.useState(() => ({
    name: "", brand: "", sku: "", barcode: "",
    cat: PROD_CATS[0], unit: "bottle", unitsPerCase: 24, volume: "33cl",
    abv: "", supplier: "",
    cost: "", price: "", vat: standardVat(),
    stock: 100, par: 50, minOrder: 1, reorderQty: 50,
    weight: "", width: "", height: "", depth: "",
    description: "", image: "",
    active: true, featured: false, perishable: false, requiresAge: false, returnable: false, deposit: "",
    ...(initial || {}),
  }));
  const set = (k, v) => setF(s => ({ ...s, [k]: v }));
  // Warehouse staff manage products without the cost: no cost field, margin or stock value, and none is sent.
  const money = seesFinance(mzApp.current?.user);
  // The sale price includes VAT and the cost doesn't: the margin compares them without VAT (margin.ts).
  const margin = unitMargin(+f.price, +f.cost, +f.vat);
  const priceExVat = +f.price ? netOfVat(+f.price, +f.vat) : 0;
  // A price per bottle or can makes a case of price × units per case; a price per pack is the case price already.
  const casePrice = !(+f.price > 0) ? 0 : PACK_UNITS.includes(f.unit) ? +f.price : +f.price * (+f.unitsPerCase || 0);

  const ok = f.name.trim() && +f.price > 0 && f.cat;

  return (
    <Modal onClose={onClose} title={isEdit ? t("Edit {name}", { name: initial.name }) : t("Add product")} sub={isEdit ? `${initial.sku} · ${t("changes apply immediately across the platform.")}` : t("Your clients see the product in their catalog as soon as you save.")}>
      <div className="pf-grid">
        {/* LEFT — image + preview */}
        <aside className="pf-aside">
          <div className="pf-image" style={f.image ? { backgroundImage: `url(${f.image})` } : {}}>
            {!f.image && <div className="pf-img-empty"><Icon name="image" size={24} /><span>{t("Product image")}</span></div>}
          </div>
          <FormField label={t("Image URL")}><input value={f.image} onChange={e => set("image", e.target.value)} placeholder={t("https://…")} /></FormField>
          <div className="pf-prev">
            {money && <div className="pf-prev-row"><span>{t("Margin")}</span><b className="mono">{margin != null ? pct1(margin) : "—"}</b></div>}
            <div className="pf-prev-row"><span>{t("Price excl. VAT")}</span><b className="mono">{priceExVat ? eur(priceExVat) : "—"}</b></div>
            <div className="pf-prev-row"><span>{t("Case price")}</span><b className="mono">{casePrice > 0 ? eur(casePrice) : "—"}</b></div>
            {money && <div className="pf-prev-row"><span>{t("Stock value")}</span><b className="mono">{(+f.cost && +f.stock) ? eur0(+f.cost * +f.stock) : "—"}</b></div>}
          </div>
        </aside>

        {/* RIGHT — sectioned fields */}
        <div className="pf-main">
          <div className="pf-sec">
            <div className="pf-sec-hd">{t("Basic info")}</div>
            <FormField label={t("Product name *")}><input autoFocus value={f.name} onChange={e => set("name", e.target.value)} placeholder={t("Birra Peja 33cl × 24")} /></FormField>
            <div className="pf-row-2">
              <FormField label={t("Brand")}><input value={f.brand} onChange={e => set("brand", e.target.value)} placeholder={t("Birra Peja")} /></FormField>
              <FormField label={t("Supplier")}><input value={f.supplier} onChange={e => set("supplier", e.target.value)} placeholder={t("Birra Peja SH.A.")} /></FormField>
            </div>
            <div className="pf-row-2">
              <FormField label={t("Category *")}>
                <select value={f.cat} onChange={e => set("cat", e.target.value)}>
                  {(PROD_CATS.includes(f.cat) || !f.cat ? PROD_CATS : [f.cat, ...PROD_CATS]).map(c => <option key={c} value={c}>{t(c)}</option>)}
                </select>
              </FormField>
              <FormField label={t("Volume / size")}><input value={f.volume} onChange={e => set("volume", e.target.value)} placeholder={t("33cl, 75cl, 5L keg")} /></FormField>
            </div>
            <FormField label={t("Description")}><textarea rows={2} value={f.description} onChange={e => set("description", e.target.value)} placeholder={t("Optional — appears in product drawer on the client portal.")} /></FormField>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">{t("Identifiers & packaging")}</div>
            <div className="pf-row-3">
              <FormField label={t("SKU")}><input value={f.sku} onChange={e => set("sku", e.target.value)} placeholder={t("Auto")} /></FormField>
              <FormField label={t("Barcode (EAN/UPC)")}><input value={f.barcode} onChange={e => set("barcode", e.target.value)} placeholder="8410793000216" /></FormField>
              <FormField label={t("ABV %")}><DecimalInput value={f.abv} onChange={v => set("abv", v)} placeholder={dec("5.4")} /></FormField>
            </div>
            <div className="pf-row-3">
              <FormField label={t("Unit")}>
                <select value={f.unit} onChange={e => set("unit", e.target.value)}>
                  {PROD_UNITS.map(u => <option key={u} value={u}>{t(u)}</option>)}
                </select>
              </FormField>
              <FormField label={t("Units per case")}><input type="number" min="1" value={f.unitsPerCase} onChange={e => set("unitsPerCase", e.target.value)} /></FormField>
              <FormField label={t("Min. order qty")}><input type="number" min="1" value={f.minOrder} onChange={e => set("minOrder", e.target.value)} /></FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">{t("Pricing")}</div>
            <div className={money ? "pf-row-3" : "pf-row-2"}>
              {money && <FormField label={t("Cost price excl. VAT (€)")}><DecimalInput value={f.cost} onChange={v => set("cost", v)} placeholder={dec("11.20")} /></FormField>}
              <FormField label={t("Sale price incl. VAT (€) *")}><DecimalInput value={f.price} onChange={v => set("price", v)} placeholder={dec("18.40")} /></FormField>
              <FormField label={t("VAT rate")}>
                <select value={f.vat} onChange={e => set("vat", +e.target.value)}>
                  {vatChoices(initial?.vat).map(v => <option key={v.v} value={v.v}>{v.label}</option>)}
                </select>
              </FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">{t("Inventory")}</div>
            <div className="pf-row-3">
              <FormField label={<>{t("Stock on hand")}{stockByReceiving && <small className="form-hint"> · {t("Receive stock to change it")}</small>}</>}><input type="number" min="0" value={f.stock} disabled={stockByReceiving} onChange={e => set("stock", e.target.value)} /></FormField>
              <FormField label={t("Par (low-stock alert)")}><input type="number" min="0" value={f.par} onChange={e => set("par", e.target.value)} /></FormField>
              <FormField label={t("Reorder qty")}><input type="number" min="0" value={f.reorderQty} onChange={e => set("reorderQty", e.target.value)} /></FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">{t("Dimensions & logistics")}</div>
            <div className="pf-row-4">
              <FormField label={t("Weight (kg)")}><DecimalInput value={f.weight} onChange={v => set("weight", v)} placeholder={dec("0.5")} /></FormField>
              <FormField label={t("W (cm)")}><input type="number" min="0" value={f.width} onChange={e => set("width", e.target.value)} /></FormField>
              <FormField label={t("H (cm)")}><input type="number" min="0" value={f.height} onChange={e => set("height", e.target.value)} /></FormField>
              <FormField label={t("D (cm)")}><input type="number" min="0" value={f.depth} onChange={e => set("depth", e.target.value)} /></FormField>
            </div>
          </div>

          <div className="pf-sec">
            <div className="pf-sec-hd">{t("Flags")}</div>
            <div className="pf-flags">
              <PfToggle on={f.active}      onChange={v => set("active", v)}      label={t("Active in catalog")}   sub={t("Visible to clients")} />
              <PfToggle on={f.featured}    onChange={v => set("featured", v)}    label={t("Feature on dashboard")} sub={t("Promotes on client homepage")} />
              <PfToggle on={f.perishable}  onChange={v => set("perishable", v)}  label={t("Perishable")}          sub={t("Flag for FEFO picking")} />
              <PfToggle on={f.requiresAge} onChange={v => set("requiresAge", v)} label={t("Age restricted (18+)")} sub={t("Driver verifies ID on delivery")} />
              <PfToggle on={f.returnable}  onChange={v => set("returnable", v)}  label={t("Returnable crate or keg")} sub={t("Counted as empties the shop gives back")} />
            </div>
            {f.returnable && <FormField label={t("Value of one crate or keg (€)")}><DecimalInput value={f.deposit || ""} onChange={v => set("deposit", v)} placeholder={dec("3.00")} /></FormField>}
          </div>
        </div>
      </div>
      <div className="modal-foot">
        <span style={{ marginRight: "auto", fontSize: 12, color: "var(--ink-3)" }}>{ok ? t("Ready to save") : t("Name, sale price and category are required")}</span>
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn-accent btn" disabled={!ok} onClick={() => onSubmit({
          ...f,
          price: +f.price, cost: money ? +f.cost || 0 : undefined, stock: +f.stock || 0, par: +f.par || 0,
          minOrder: +f.minOrder || 1, reorderQty: +f.reorderQty || 0,
          unitsPerCase: +f.unitsPerCase || 1, abv: +f.abv || 0, vat: +f.vat || 0,
          weight: +f.weight || 0, width: +f.width || 0, height: +f.height || 0, depth: +f.depth || 0,
        })}><Icon name="check" size={13} />{isEdit ? t("Save changes") : t("Save product")}</button>
      </div>
    </Modal>
  );
}

function PfToggle({ on, onChange, label, sub }) {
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
