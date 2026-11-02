// screens/promotions.tsx — volume discounts the supplier runs: "10+ cases of
// Peja → 8% off", for one product, a category or everything, optionally only
// for some tiers and between two dates (backend/src/routes/promotions.ts).
// Shops see them as badges in the catalog and as savings in the cart.

import * as React from 'react'
import api from '../../api.ts'
import type { Product, Promotion, PromotionInput } from '../../api.ts'
import { EmptyState, FormField, Modal, PageHead } from './shared.tsx'
import { Icon, Pill } from '../ui.tsx'
import { eur, fmtDate, promoLabel } from '../format.ts'
import { discounted } from '../promotions.ts'
import { toast } from '../runtime.ts'
import { ShopPriceReport } from './shop-prices.tsx'
import { t } from '../../i18n.ts'

const TIERS = ['Bronze', 'Silver', 'Gold', 'Platinum'];


function target(p: Promotion) {
  if (p.productId) return p.productName || t("a product");
  if (p.category) return t("All {category}", { category: t(p.category) });
  return t("Whole catalog");
}

export function PromotionsScreen({ products, live }: { products: Product[]; live: boolean }) {
  const [list, setList] = React.useState<Promotion[] | null>(null);
  const [editing, setEditing] = React.useState<Promotion | "new" | null>(null);
  const load = React.useCallback(() => api.promotions().then(setList).catch(() => setList([])), []);
  React.useEffect(() => { if (live) load(); }, [live, load]);

  if (!live) return (<>
    <PageHead title={t("Promotions")} />
    <div className="page-body"><EmptyState icon="tag" title={t("Sign in to a live workspace")} body={t("Promotions are stored on your Magazin server.")} /></div>
  </>);

  const toggle = async (p: Promotion) => {
    try { await api.updatePromotion(p.id, { active: !p.active }); await load(); toast(p.active ? t("Promotion paused") : t("Promotion resumed"), { kind: "ok" }); }
    catch (ex) { toast(t(ex?.message || "Could not save"), { kind: "danger" }); }
  };
  const remove = async (p: Promotion) => {
    if (!window.confirm(t("Remove the promotion \"{name}\"? Orders already placed keep their price.", { name: p.name }))) return;
    try { await api.deletePromotion(p.id); await load(); toast(t("Promotion removed"), { kind: "ok" }); }
    catch (ex) { toast(t(ex?.message || "Could not save"), { kind: "danger" }); }
  };

  return (<>
    <PageHead title={t("Promotions")} sub={t("Volume discounts shops see in their catalog and get automatically on their orders")}
      actions={<button className="btn-accent btn" onClick={() => setEditing("new")}><Icon name="plus" size={13} />{t("New promotion")}</button>} />
    <div className="page-body">
      {list && list.length === 0 && (
        <EmptyState icon="tag" title={t("No promotions yet")} body={t("Reward bigger orders: for example 10 or more cases of a beer at 8% off.")} cta={t("New promotion")} onCta={() => setEditing("new")} />
      )}
      {list && list.length > 0 && (
        <div className="promo-list">
          {list.map(p => (
            <div key={p.id} className={`promo-row${p.active ? "" : " paused"}`}>
              <span className="promo-badge">{promoLabel(p)}</span>
              <div className="promo-main">
                <b>{p.name}</b>
                <small>{target(p)}{p.tiers.length ? ` · ${p.tiers.map(x => t(x)).join(", ")}` : ` · ${t("every shop")}`}{p.startsOn || p.endsOn ? ` · ${p.startsOn ? fmtDate(p.startsOn, { year: false }) : "…"} – ${p.endsOn ? fmtDate(p.endsOn, { year: false }) : "…"}` : ""}</small>
              </div>
              {!p.active && <Pill>{t("Paused")}</Pill>}
              <div className="promo-actions">
                <button className="btn btn-sm" onClick={() => setEditing(p)}><Icon name="edit" size={11} />{t("Edit")}</button>
                <button className="btn btn-sm" onClick={() => toggle(p)}><Icon name={p.active ? "clock" : "check"} size={11} />{p.active ? t("Pause") : t("Resume")}</button>
                <button className="btn btn-sm" onClick={() => remove(p)} aria-label={t("Remove")}><Icon name="trash" size={11} /></button>
              </div>
            </div>
          ))}
        </div>
      )}
      <ShopPriceReport />
    </div>
    {editing && <PromotionForm initial={editing === "new" ? null : editing} products={products} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
  </>);
}

function PromotionForm({ initial, products, onClose, onSaved }: { initial: Promotion | null; products: Product[]; onClose: () => void; onSaved: () => void }) {
  const cats = [...new Set(products.map(p => p.cat))].sort();
  const [name, setName] = React.useState(initial?.name || "");
  // A saved promotion with neither a product nor a category is for the whole catalog.
  const [scope, setScope] = React.useState<"product" | "category" | "all">(initial?.productId ? "product" : initial?.category ? "category" : initial ? "all" : "product");
  const [productId, setProductId] = React.useState(initial?.productId || "");
  const [category, setCategory] = React.useState(initial?.category || cats[0] || "");
  const [minQty, setMinQty] = React.useState(String(initial?.minQty ?? 10));
  const [pct, setPct] = React.useState(String(initial?.discountPct ?? 5));
  const [tiers, setTiers] = React.useState<string[]>(initial?.tiers || []);
  const [startsOn, setStartsOn] = React.useState(initial?.startsOn || "");
  const [endsOn, setEndsOn] = React.useState(initial?.endsOn || "");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  const example = scope === "product" ? products.find(p => p.id === productId) : scope === "category" ? products.find(p => p.cat === category) : products[0];
  const pctN = Number(pct.replace(",", "."));
  const ok = name.trim() && Number(minQty) >= 1 && pctN > 0 && pctN <= 90 && (scope !== "product" || productId);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true); setErr(null);
    const body: PromotionInput = {
      name: name.trim(), productId: scope === "product" ? productId : null, category: scope === "category" ? category : null,
      minQty: Number(minQty), discountPct: pctN, tiers, startsOn: startsOn || null, endsOn: endsOn || null,
    };
    try {
      if (initial) await api.updatePromotion(initial.id, body); else await api.createPromotion(body);
      toast(t("Promotion saved"), { kind: "ok" });
      onSaved();
    } catch (ex) { setErr(t(ex?.message || "Could not save")); }
    finally { setBusy(false); }
  };

  return (
    <Modal title={initial ? t("Edit promotion") : t("New promotion")} sub={t("The best promotion a line qualifies for is applied; they don't add up.")} onClose={onClose}>
      <form className="promo-form" onSubmit={save}>
        <FormField label={t("Name")}><input value={name} onChange={e => setName(e.target.value)} placeholder={t("e.g. Summer beer deal")} maxLength={80} required /></FormField>
        <div className="form-field">
          <span className="form-lbl">{t("Applies to")}</span>
          <div className="seg" role="group" aria-label={t("Applies to")}>
            {([["product", t("One product")], ["category", t("A category")], ["all", t("Whole catalog")]] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={scope === id} onClick={() => setScope(id)}>{label}</button>
            ))}
          </div>
        </div>
        {scope === "product" && (
          <FormField label={t("Product")}>
            <select value={productId} onChange={e => setProductId(e.target.value)} required>
              <option value="">{t("Pick the product…")}</option>
              {products.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </FormField>
        )}
        {scope === "category" && (
          <FormField label={t("Category")}><select value={category} onChange={e => setCategory(e.target.value)}>{cats.map(c => <option key={c} value={c}>{t(c)}</option>)}</select></FormField>
        )}
        <div className="settings-pair">
          <FormField label={t("From quantity")}><input type="number" inputMode="numeric" min={1} value={minQty} onChange={e => setMinQty(e.target.value)} /></FormField>
          <FormField label={t("Discount (%)")}><input inputMode="decimal" value={pct} onChange={e => setPct(e.target.value)} /></FormField>
        </div>
        <div className="form-field">
          <span className="form-lbl">{t("For shops in tier")}<small className="repeat-hint">{tiers.length ? "" : t("Every shop")}</small></span>
          <div className="settings-days" role="group" aria-label={t("For shops in tier")}>
            {TIERS.map(x => <button key={x} type="button" aria-pressed={tiers.includes(x)} onClick={() => setTiers(tiers.includes(x) ? tiers.filter(y => y !== x) : [...tiers, x])}>{t(x)}</button>)}
          </div>
        </div>
        <div className="settings-pair">
          <FormField label={t("Starts (optional)")}><input type="date" value={startsOn} onChange={e => setStartsOn(e.target.value)} /></FormField>
          <FormField label={t("Ends (optional)")}><input type="date" value={endsOn} onChange={e => setEndsOn(e.target.value)} /></FormField>
        </div>
        {example && pctN > 0 && pctN <= 90 && (
          <div className="hint-box"><Icon name="tag" size={14} /><div style={{ fontSize: 13 }}>
            {t("{product}: {from} → {to} from {n} units", { product: example.name, from: eur(example.price), to: eur(discounted(example.price, pctN)), n: Number(minQty) || 1 })}
          </div></div>
        )}
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button type="submit" className="btn-accent btn" disabled={!ok || busy}><Icon name="check" size={13} />{busy ? t("Saving…") : t("Save")}</button>
        </div>
      </form>
    </Modal>
  );
}
