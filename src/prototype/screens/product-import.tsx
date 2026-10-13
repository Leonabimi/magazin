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
import { can } from '../session.ts'
import { parseCsv, rowsByHeader } from '../csv.ts'
import { downloadCsv } from '../invoice-print.ts'
import { lang, t, tn } from '../../i18n.ts'

// Field → accepted column headings (English, Albanian and Spanish; compared
// without case, accents, spaces or punctuation). The price includes VAT and the
// cost doesn't; the plain names ("price", "cost"…) of older files still work.
const COLUMNS = {
  sku: ['sku', 'code', 'ref', 'reference', 'kodi', 'kod', 'shifra', 'referencia', 'codigo'],
  name: ['name', 'product', 'description', 'emri', 'produkti', 'artikulli', 'pershkrimi', 'nombre', 'producto', 'descripcion'],
  category: ['category', 'kategoria', 'grupi', 'categoria', 'familia'],
  salePrice: ['price', 'sale price', 'price incl. vat', 'sale price incl. vat', 'çmimi', 'cmimi i shitjes', 'çmimi me tvsh', 'cmimi i shitjes me tvsh', 'precio', 'pvp', 'precio venta', 'precio con iva'],
  vatRate: ['vat', 'vat rate', 'tax', 'tvsh', 'iva'],
  costPrice: ['cost', 'cost price', 'cost excl. vat', 'cost price excl. vat', 'kosto', 'kostoja', 'kosto pa tvsh', 'kostoja pa tvsh', 'cmimi i blerjes', 'cmimi i blerjes pa tvsh', 'coste', 'precio coste', 'coste sin iva'],
  openingStock: ['stock', 'opening stock', 'qty', 'quantity', 'stoku', 'sasia', 'gjendja', 'cantidad', 'existencias'],
  parLevel: ['par', 'par level', 'minimumi', 'stoku minimal', 'minimo', 'stock minimo'],
  unit: ['unit', 'njësia', 'unidad'],
  unitsPerCase: ['units per case', 'case', 'per case', 'njësi për arkë', 'arka', 'pako', 'caja', 'unidades por caja'],
  brand: ['brand', 'marka', 'brendi'],
  barcode: ['barcode', 'ean', 'barkodi', 'barkod', 'codigo de barras'],
  volume: ['volume', 'size', 'vëllimi', 'volumi', 'madhësia', 'volumen', 'formato'],
}
// The template and the export use the column names of the current language.
const TEMPLATE_HEAD = {
  sq: ['kodi', 'emri', 'kategoria', 'çmimi me tvsh', 'tvsh', 'kosto pa tvsh', 'stoku', 'minimumi', 'njësia', 'njësi për arkë', 'marka', 'barkodi', 'vëllimi'],
  en: ['sku', 'name', 'category', 'price incl. vat', 'vat', 'cost excl. vat', 'stock', 'par', 'unit', 'units per case', 'brand', 'barcode', 'volume'],
}[lang]

const COST = 5   // the cost column; only those who see purchase prices (fin.view) get it
/** Purchase prices are for the Owner, the General Manager and Finance (the server refuses them from others). */
const seesCost = () => can(mzApp.current?.user, 'fin.view')
const withoutCost = <T,>(row: T[]): T[] => seesCost() ? row : row.filter((_, i) => i !== COST)

type Check = { applied: boolean; created: number; updated: number; errors: { row: number; message: string }[] }

export function ExportProductsButton({ products }: { products: Product[] }) {
  const run = () => downloadCsv(`products-${new Date().toISOString().slice(0, 10)}.csv`, [
    withoutCost(TEMPLATE_HEAD),
    ...products.map(p => withoutCost([p.sku, p.name, p.cat, p.price, p.vat, p.cost || "", p.stock, p.par, p.unit, p.unitsPerCase, p.brand, (p as { barcode?: string }).barcode ?? "", p.volume])),
  ]);
  return <button className="btn" onClick={run} disabled={!products.length}><Icon name="download" size={14} />{t("Export")}</button>;
}

export function ImportProductsModal({ onClose }: { onClose: () => void }) {
  const [file, setFile] = React.useState<string>("");
  const [rows, setRows] = React.useState<Record<string, string>[] | null>(null);
  const [check, setCheck] = React.useState<Check | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const template = () => downloadCsv("magazin-products-template.csv", [
    withoutCost(TEMPLATE_HEAD),
    withoutCost(["BEV-1001", "Birra Peja 33cl × 24", "Beer", "16.80", "18", "11.20", "48", "12", "case", "24", "Birra Peja", "3870000000017", "33cl"]),
    withoutCost(["WAT-2001", "Ujë Rugove 50cl × 24", "Water", "5.40", "8", "", "100", "20", "case", "24", "Rugove", "", "50cl"]),
  ]);

  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setFile(f.name); setRows(null); setCheck(null); setErr(null);
    if (f.size > 5_000_000) { setErr(t("That file is over 5 MB — split it into smaller files.")); return; }
    const { records, found } = rowsByHeader(parseCsv(await f.text()), COLUMNS);
    if (!found.includes("sku")) { setErr(t("No product code (SKU) column found. The first row must hold the column names — download the template to see them.")); return; }
    if (!records.length) { setErr(t("The file has a header row but no products.")); return; }
    if (!seesCost() && records.some(r => String(r.costPrice ?? "").trim() !== "")) { setErr(t("This file has purchase prices. Only the Owner, the General Manager or Finance can import them: empty that column or remove it.")); return; }
    setRows(records);
    setBusy(true);
    try { setCheck(await api.importProducts(records, true)); }
    catch (ex) { setErr(t(ex.message || "Could not check the file")); }
    finally { setBusy(false); }
  };

  const run = async () => {
    if (!rows) return;
    setBusy(true); setErr(null);
    try {
      const r: Check = await api.importProducts(rows, false);
      if (!r.applied) { setCheck(r); return; }
      await mzApp.current?.reload();
      toast(t("Catalog imported: {created} new, {updated} updated", { created: r.created, updated: r.updated }), { kind: "ok" });
      onClose();
    } catch (ex) { setErr(ex?.status === 0 ? t("Can't reach the server — try again when you're online.") : t(ex.message || "Import failed")); }
    finally { setBusy(false); }
  };

  const total = check ? check.created + check.updated : 0;
  return (
    <Modal title={t("Import products")} sub={t("From Excel, Google Sheets or your old system — saved as CSV")} onClose={onClose}>
      <div style={{ display: "grid", gap: 12 }}>
        <div className="hint-box">
          <Icon name="book" size={14} />
          <div style={{ fontSize: 13, lineHeight: 1.5 }}>
            {t("One product per row, column names in the first row. New products need {required}; the other columns are optional ({optional}). Products whose code already exists are updated, and their stock is left as it is.", { required: TEMPLATE_HEAD.slice(0, 2).concat(TEMPLATE_HEAD[3]).join(", "), optional: withoutCost(TEMPLATE_HEAD).filter((h) => h !== TEMPLATE_HEAD[0] && h !== TEMPLATE_HEAD[1] && h !== TEMPLATE_HEAD[3]).join(", ") })}{" "}
            <button type="button" className="login-link" style={{ padding: 0 }} onClick={template}>{t("Download the template")}</button>
          </div>
        </div>
        <label className="btn import-pick">
          <Icon name="upload" size={14} />{file ? t("{file} — choose another", { file }) : t("Choose a CSV file")}
          <input type="file" accept=".csv,text/csv,.txt" onChange={pick} hidden />
        </label>
        {busy && !check && <div className="fmeta">{t("Checking {n} rows…", { n: rows?.length ?? "" })}</div>}
        {check && check.errors.length === 0 && (
          <div className="hint-box" style={{ borderColor: "var(--ok, #12B76A)" }}>
            <Icon name="check" size={14} />
            <div style={{ fontSize: 13 }}>{t("Ready: {created} new products and {updated} updates.", { created: check.created, updated: check.updated })}</div>
          </div>
        )}
        {check && check.errors.length > 0 && (
          <div className="hint-box" style={{ borderColor: "var(--danger)" }}>
            <Icon name="alert" size={14} />
            <div style={{ fontSize: 13, lineHeight: 1.5 }}>
              {t("Fix these rows and choose the file again — nothing has been saved:")}
              <ul className="import-errors">
                {check.errors.slice(0, 50).map(e => <li key={e.row}>{t("Row {n}", { n: e.row })}: {e.message}</li>)}
              </ul>
              {check.errors.length > 50 && <div>{t("…and {n} more.", { n: check.errors.length - 50 })}</div>}
            </div>
          </div>
        )}
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button type="button" className="btn-accent btn" disabled={busy || !check || check.errors.length > 0 || total === 0} onClick={run}>
            <Icon name="check" size={13} />{busy && check ? t("Importing…") : tn(total, "Import 1 product", "Import {n} products")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
