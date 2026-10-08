// screens/product-import.tsx — bring a whole catalog in from a spreadsheet
// (POST /products/import), and take it out again in the same format.
// Flow: pick a CSV → it is checked on the server without saving (dry run) →
// "Import N products" saves everything, or nothing if a row is wrong.

import * as React from 'react'
import api from '../../api.ts'
import type { Product } from '../../api.ts'
import { Modal } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { mzApp, toast } from '../runtime.ts'
import { parseCsv, rowsByHeader } from '../csv.ts'
import { downloadCsv } from '../invoice-print.ts'

// Field → accepted column headings (English and Spanish, any case or accents).
const COLUMNS = {
  sku: ['sku', 'code', 'ref', 'reference', 'referencia', 'codigo'],
  name: ['name', 'product', 'nombre', 'producto', 'descripcion', 'description'],
  category: ['category', 'categoria', 'familia'],
  salePrice: ['price', 'sale price', 'precio', 'pvp', 'precio venta'],
  vatRate: ['vat', 'vat rate', 'iva', 'tax'],
  costPrice: ['cost', 'cost price', 'coste', 'precio coste'],
  openingStock: ['stock', 'opening stock', 'qty', 'quantity', 'cantidad', 'existencias'],
  parLevel: ['par', 'par level', 'minimo', 'stock minimo'],
  unit: ['unit', 'unidad'],
  unitsPerCase: ['units per case', 'case', 'per case', 'caja', 'unidades por caja'],
  brand: ['brand', 'marca'],
  barcode: ['barcode', 'ean', 'codigo de barras'],
  volume: ['volume', 'volumen', 'size', 'formato'],
}
const TEMPLATE_HEAD = ['sku', 'name', 'category', 'price', 'vat', 'cost', 'stock', 'par', 'unit', 'units per case', 'brand', 'barcode', 'volume']

type Check = { applied: boolean; created: number; updated: number; errors: { row: number; message: string }[] }

export function ExportProductsButton({ products }: { products: Product[] }) {
  const run = () => downloadCsv(`products-${new Date().toISOString().slice(0, 10)}.csv`, [
    TEMPLATE_HEAD,
    ...products.map(p => [p.sku, p.name, p.cat, p.price, p.vat, p.cost ?? "", p.stock, p.par, p.unit, p.unitsPerCase, p.brand, (p as { barcode?: string }).barcode ?? "", p.volume]),
  ]);
  return <button className="btn" onClick={run} disabled={!products.length}><Icon name="download" size={14} />Export</button>;
}

export function ImportProductsModal({ onClose }: { onClose: () => void }) {
  const [file, setFile] = React.useState<string>("");
  const [rows, setRows] = React.useState<Record<string, string>[] | null>(null);
  const [check, setCheck] = React.useState<Check | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const template = () => downloadCsv("magazin-products-template.csv", [
    TEMPLATE_HEAD,
    ["BEV-1001", "Estrella Damm 33cl × 24", "Beer", "21.60", "21", "14.20", "48", "12", "case", "24", "Damm", "8410793001223", "33cl"],
    ["WAT-2001", "Font Vella 50cl × 24", "Water", "6.90", "10", "", "100", "20", "case", "24", "Font Vella", "", "50cl"],
  ]);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setFile(f.name); setRows(null); setCheck(null); setErr(null);
    if (f.size > 5_000_000) { setErr("That file is over 5 MB — split it into smaller files."); return; }
    const { records, found } = rowsByHeader(parseCsv(await f.text()), COLUMNS);
    if (!found.includes("sku")) { setErr("No SKU column found. The first row must hold the column names — download the template to see them."); return; }
    if (!records.length) { setErr("The file has a header row but no products."); return; }
    setRows(records);
    setBusy(true);
    try { setCheck(await api.importProducts(records, true)); }
    catch (ex) { setErr(ex.message || "Could not check the file"); }
    finally { setBusy(false); }
  };

  const run = async () => {
    if (!rows) return;
    setBusy(true); setErr(null);
    try {
      const r: Check = await api.importProducts(rows, false);
      if (!r.applied) { setCheck(r); return; }
      await mzApp.current?.reload();
      toast(`Catalog imported: ${r.created} new, ${r.updated} updated`, { kind: "ok" });
      onClose();
    } catch (ex) { setErr(ex?.status === 0 ? "Can't reach the server — try again when you're online." : ex.message || "Import failed"); }
    finally { setBusy(false); }
  };

  const total = check ? check.created + check.updated : 0;
  return (
    <Modal title="Import products" sub="From Excel, Google Sheets or your old system — saved as CSV" onClose={onClose}>
      <div style={{ display: "grid", gap: 12 }}>
        <div className="hint-box">
          <Icon name="book" size={14} />
          <div style={{ fontSize: 13, lineHeight: 1.5 }}>
            One product per row, column names in the first row: <b>sku</b>, <b>name</b>, <b>price</b> are needed for new products;
            category, vat, cost, stock, par, unit, units per case, brand, barcode and volume are optional. Products whose SKU already
            exists are updated (their stock is left as it is).{" "}
            <button type="button" className="login-link" style={{ padding: 0 }} onClick={template}>Download the template</button>
          </div>
        </div>
        <label className="btn import-pick">
          <Icon name="upload" size={14} />{file ? `${file} — choose another` : "Choose a CSV file"}
          <input type="file" accept=".csv,text/csv,.txt" onChange={pick} hidden />
        </label>
        {busy && !check && <div className="fmeta">Checking {rows?.length ?? ""} rows…</div>}
        {check && check.errors.length === 0 && (
          <div className="hint-box" style={{ borderColor: "var(--ok, #12B76A)" }}>
            <Icon name="check" size={14} />
            <div style={{ fontSize: 13 }}>Ready: <b>{check.created}</b> new product{check.created === 1 ? "" : "s"} and <b>{check.updated}</b> update{check.updated === 1 ? "" : "s"}.</div>
          </div>
        )}
        {check && check.errors.length > 0 && (
          <div className="hint-box" style={{ borderColor: "var(--danger)" }}>
            <Icon name="alert" size={14} />
            <div style={{ fontSize: 13, lineHeight: 1.5 }}>
              Fix these rows and choose the file again — nothing has been saved:
              <ul className="import-errors">
                {check.errors.slice(0, 50).map(e => <li key={e.row}>Row {e.row}: {e.message}</li>)}
              </ul>
              {check.errors.length > 50 && <div>…and {check.errors.length - 50} more.</div>}
            </div>
          </div>
        )}
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn-accent btn" disabled={busy || !check || check.errors.length > 0 || total === 0} onClick={run}>
            <Icon name="check" size={13} />{busy && check ? "Importing…" : `Import ${total || ""} product${total === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
