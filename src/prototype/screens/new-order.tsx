// screens/new-order.tsx — an order the team enters for a shop: taken on the
// phone, or pasted from a WhatsApp / Viber / SMS / email message, which
// order-parse.ts turns into lines. Lines it is unsure about are marked for a
// person to check before the order is created (POST /orders with the shop's
// businessId; staff may promise any delivery day, see backend/src/delivery.ts).
//
// With `editing`, the same screen changes an existing order before it is
// invoiced (PATCH /orders/:id): the shop is fixed, and `asShop` hides what
// only staff choose (channel, same-day delivery).

import * as React from 'react'
import api from '../../api.ts'
import type { Business, Order, Product, Promotion, ShopPriceRow } from '../../api.ts'
import { bestPromo } from '../promotions.ts'
import { priceLine, shopPriceFor } from '../shop-prices.ts'
import { findBusiness, parseOrderMessage } from '../order-parse.ts'
import { Modal, FormField, SearchBox } from './shared.tsx'
import { RepeatPicker } from './standing.tsx'
import { Icon } from '../ui.tsx'
import { dayLabel, eur, matches, promoLabel, weekdayNames as weekdays } from '../format.ts'
import { mzApp, toast } from '../runtime.ts'
import { t, tn } from '../../i18n.ts'

interface Line { key: string; productId: string | null; qty: number; raw?: string; confidence?: 'high' | 'low' | 'none'; alternatives?: Product[] }

const CHANNELS = [
  { id: "Phone", label: t("Phone or message") },
  { id: "Email", label: t("Email") },
  { id: "Manual", label: t("In person") },
];

const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
let seq = 0;
const key = () => `l${++seq}`;

export function NewOrderModal({ products, businesses, onClose, onPlaced, editing = null, asShop = false }: {
  products: Product[]; businesses: Business[]; onClose: () => void; onPlaced?: (code: string) => void
  editing?: Order | null; asShop?: boolean
}) {
  const sellable = React.useMemo(() => products.filter(p => p.active !== false), [products]);
  const shops = React.useMemo(() => businesses.filter(b => (b as Business & { status?: string }).status !== "archived").slice().sort((a, b) => a.name.localeCompare(b.name)), [businesses]);
  const [bizId, setBizId] = React.useState(editing?.clientId || "");
  const [message, setMessage] = React.useState("");
  // Units this order already holds: they count as available when editing it.
  const held = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const l of editing?.lines || []) { const p = products.find(x => x.sku === l.sku); if (p) m.set(p.id, (m.get(p.id) || 0) + l.qty); }
    return m;
  }, [editing, products]);
  const [lines, setLines] = React.useState<Line[]>(() => (editing?.lines || []).flatMap(l => {
    const p = products.find(x => x.sku === l.sku);
    return p ? [{ key: key(), productId: p.id, qty: l.qty, confidence: "high" as const }] : [];
  }));
  const [q, setQ] = React.useState("");
  const [channel, setChannel] = React.useState("Phone");
  const [note, setNote] = React.useState(editing?.notes || "");
  const [dates, setDates] = React.useState<string[]>([]);
  const [allowedDays, setAllowedDays] = React.useState<number[]>([]);
  const [repeat, setRepeat] = React.useState<number[]>([]);
  const [promos, setPromos] = React.useState<Promotion[]>([]);
  const [shopRules, setShopRules] = React.useState<ShopPriceRow[]>([]);
  const [date, setDate] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const idem = React.useRef<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    api.workspace().then(w => { if (alive) { setDates(w.deliveryDates || []); setAllowedDays(w.deliveryDays || []); } }).catch(() => {});
    api.promotions().then(p => { if (alive) setPromos(p); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  // Staff can also promise today (a rush order) on top of the shop's choices.
  const dayOptions = [...new Set([...(asShop ? [] : [localToday()]), ...(editing?.deliveryDate && editing.deliveryDate >= localToday() ? [editing.deliveryDate] : []), ...dates.slice(0, 5)])].sort();
  const chosenDate = date && dayOptions.includes(date) ? date : editing?.deliveryDate && dayOptions.includes(editing.deliveryDate) ? editing.deliveryDate : dates[0] || localToday();
  const availableOf = (p: Product) => p.available + (held.get(p.id) || 0);

  const byId = React.useMemo(() => new Map(sellable.map(p => [p.id, p])), [sellable]);
  const biz = shops.find(b => b.id === bizId) || null;
  // The chosen shop's own prices (a shop changing its order gets its own).
  React.useEffect(() => {
    if (!bizId || !mzApp.current?.live) return;
    let alive = true;
    api.shopPrices(asShop ? undefined : bizId).then(r => { if (alive) setShopRules(r); }).catch(() => {});
    return () => { alive = false; };
  }, [bizId, asShop]);

  const addLines = (incoming: Line[]) => setLines(cur => {
    const next = [...cur];
    for (const l of incoming) {
      const same = l.productId ? next.findIndex(x => x.productId === l.productId) : -1;
      if (same >= 0) next[same] = { ...next[same], qty: next[same].qty + l.qty };
      else next.push(l);
    }
    return next;
  });

  const readMessage = () => {
    const parsed = parseOrderMessage(message, sellable);
    if (!parsed.length) { setErr(t("No products found in that message. Add them below instead.")); return; }
    addLines(parsed.map(p => ({ key: key(), productId: p.product?.id || null, qty: p.qty, raw: p.raw, confidence: p.confidence, alternatives: p.alternatives })));
    if (!bizId) { const found = findBusiness(message, shops); if (found) setBizId(found.id); }
    setMessage(""); setErr(null);
  };

  const update = (k: string, patch: Partial<Line>) => setLines(cur => cur.map(l => l.key === k ? { ...l, ...patch, confidence: patch.productId !== undefined ? "high" : l.confidence } : l));
  const remove = (k: string) => setLines(cur => cur.filter(l => l.key !== k));

  const hits = q.trim() ? sellable.filter(p => matches(q, p.name, p.sku, p.brand, p.cat)).slice(0, 6) : [];
  const ready = lines.filter(l => l.productId && l.qty > 0);
  const unresolved = lines.filter(l => !l.productId).length;
  const toCheck = lines.filter(l => l.productId && l.confidence === "low").length;
  // Same prices the server will charge: the best promotion, or this shop's own
  // price when that is cheaper (prototype/promotions.ts, prototype/shop-prices.ts).
  const today = localToday();
  const priced = (p: Product, qty: number) => {
    const pr = bestPromo(promos, { productId: p.id, category: p.cat, qty }, { tier: biz?.tier, date: today });
    const lp = priceLine(p.price, pr?.discountPct ?? null, shopPriceFor(shopRules.filter(r => r.businessId === biz?.id), p.id, today));
    return { unit: lp.unit, promo: lp.by === "promo" ? pr : null, own: lp.by === "shop" };
  };
  const total = ready.reduce((s, l) => { const p = byId.get(l.productId!); return s + (p ? priced(p, l.qty).unit * l.qty : 0); }, 0);
  const short = ready.filter(l => { const p = byId.get(l.productId!); return !p || l.qty > availableOf(p); });
  const overCredit = !asShop && biz && biz.limit > 0 && biz.balance + total - (editing?.total || 0) > biz.limit;

  const submit = async () => {
    if (!biz || !ready.length || busy) return;
    setBusy(true); setErr(null);
    idem.current ||= window.crypto?.randomUUID?.() || `idem-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      const apiLines = ready.map(l => ({ productId: l.productId!, qty: l.qty }));
      if (editing) {
        await api.editOrder(editing.apiId, { lines: apiLines, deliveryDate: chosenDate, notes: note.trim() });
        await mzApp.current?.reload?.();
        toast(t("Order {code} updated", { code: editing.id }), { kind: "ok" });
        onClose();
        return;
      }
      const r = await api.placeOrder(biz.id, apiLines, idem.current, note.trim(), { deliveryDate: chosenDate, channel });
      idem.current = null;
      let repeatMsg = "";
      if (repeat.length) {
        try { await api.createStanding({ businessId: biz.id, days: repeat, lines: apiLines, notes: note.trim() || undefined }); repeatMsg = ` · ${t("repeats every {days}", { days: weekdays(repeat) })}`; }
        catch (ex) { toast(t("The order was placed, but the repeat couldn't be saved: {reason}", { reason: t(ex?.message || "error") }), { kind: "warn" }); }
      }
      await mzApp.current?.reload?.();
      toast(t("Order {code} created for {shop} — delivery {day}", { code: r.order?.code || "", shop: biz.name, day: dayLabel(r.order?.delivery_date || chosenDate) }) + repeatMsg, { kind: "ok" });
      onPlaced?.(r.order?.code || "");
      onClose();
    } catch (ex) {
      if (ex?.code === "STOCK_SHORTAGE") idem.current = null;
      setErr(ex?.status === 0 ? t("Can't reach the server — try again when you're online.") : ex?.code === "STOCK_SHORTAGE" ? t("Not enough stock for some lines — lower the quantities marked in red.") : ex?.code === "BELOW_MINIMUM" ? t("This order is below the supplier's minimum.") : t(ex?.message || (editing ? "Could not change the order" : "Could not create the order")));
    } finally { setBusy(false); }
  };

  return (
    <Modal title={editing ? t("Change order {code}", { code: editing.id }) : t("New order")} sub={editing ? `${editing.client.name}${editing.stage === "approved" ? ` · ${t("already approved")}` : ""}` : t("Taken by phone, or pasted from WhatsApp, Viber or email")} onClose={onClose}>
      <div className="nord">
        {!editing && (
          <FormField label={t("Shop")}>
            <select value={bizId} onChange={e => setBizId(e.target.value)} required>
              <option value="">{t("Choose a shop…")}</option>
              {shops.map(b => <option key={b.id} value={b.id}>{b.name}{b.city ? ` · ${b.city}` : ""}</option>)}
            </select>
          </FormField>
        )}

        {!asShop && <div className="nord-paste">
          <FormField label={t("Paste the message")}>
            <textarea rows={4} value={message} onChange={e => setMessage(e.target.value)}
              placeholder={t("e.g.\n20 arka peja\nuje rugove 0.5 x 10, 5 coca cola")} />
          </FormField>
          <button type="button" className="btn" disabled={!message.trim()} onClick={readMessage}><Icon name="sparkle" size={13} />{t("Read message")}</button>
        </div>}

        {lines.length > 0 && (
          <div className="nord-lines" aria-label={t("Order lines")}>
            {lines.map(l => {
              const p = l.productId ? byId.get(l.productId) : null;
              const over = p && l.qty > availableOf(p);
              const price = p ? priced(p, l.qty) : null;
              return (
                <div key={l.key} className={`nord-line${!p ? " miss" : l.confidence === "low" ? " check" : ""}`}>
                  <div className="nord-line-main">
                    <select value={l.productId || ""} onChange={e => update(l.key, { productId: e.target.value || null })} aria-label={t("Product")}>
                      <option value="">{t("Pick the product…")}</option>
                      {l.alternatives?.length ? (
                        <optgroup label={t("Suggested")}>
                          {[...(p ? [p] : []), ...l.alternatives.filter(a => a.id !== p?.id)].map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                        </optgroup>
                      ) : null}
                      <optgroup label={t("All products")}>
                        {sellable.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </optgroup>
                    </select>
                    {l.raw && <small className="nord-raw">“{l.raw}”{!p ? ` · ${t("not found")}` : l.confidence === "low" ? ` · ${t("check this match")}` : ""}</small>}
                  </div>
                  <input type="number" inputMode="numeric" min={1} value={l.qty} onChange={e => update(l.key, { qty: Math.max(0, Math.round(Number(e.target.value) || 0)) })} aria-label={t("Quantity")} className={over ? "bad" : undefined} />
                  <div className="nord-line-total mono">{price ? eur(price.unit * l.qty) : "—"}{price?.promo && <small className="cart-save">{promoLabel(price.promo)}</small>}{price?.own && <small className="cart-save">{t("Shop price")}</small>}{over && <small>{t("{n} left", { n: availableOf(p) })}</small>}</div>
                  <button type="button" className="iconbtn" onClick={() => remove(l.key)} aria-label={t("Remove line")}><Icon name="x" size={12} /></button>
                </div>
              );
            })}
          </div>
        )}

        <div className="nord-add">
          <SearchBox value={q} onChange={setQ} placeholder={t("Add a product: name, SKU or brand")} />
          {hits.length > 0 && (
            <div className="nord-hits">
              {hits.map(p => (
                <button key={p.id} type="button" onClick={() => { addLines([{ key: key(), productId: p.id, qty: Math.max(1, p.minOrder || 1), confidence: "high" }]); setQ(""); }}>
                  <span>{p.name}</span><span className="mono">{eur(p.price)}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="form-field">
          <span className="form-lbl">{t("Delivery day")}</span>
          <div className="cp-cart-days" role="radiogroup" aria-label={t("Delivery day")}>
            {dayOptions.map(d => <button key={d} type="button" role="radio" aria-checked={d === chosenDate} onClick={() => setDate(d)}>{dayLabel(d)}</button>)}
          </div>
        </div>
        {!editing && <RepeatPicker allowed={allowedDays} value={repeat} onChange={setRepeat} />}
        <div className="settings-pair">
          {!editing && <FormField label={t("Came in by")}>
            <select value={channel} onChange={e => setChannel(e.target.value)}>{CHANNELS.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
          </FormField>}
          <FormField label={t("Note (shown to the warehouse and driver)")}><input value={note} onChange={e => setNote(e.target.value)} maxLength={500} placeholder={t("Optional — e.g. deliver before 10:00")} /></FormField>
        </div>

        {(unresolved > 0 || toCheck > 0 || overCredit) && (
          <div className="hint-box">
            <Icon name="alert" size={14} />
            <div style={{ fontSize: 13 }}>
              {unresolved > 0 && <div>{tn(unresolved, "1 line has no product — pick one or remove it.", "{n} lines have no product — pick one or remove them.")}</div>}
              {toCheck > 0 && <div>{tn(toCheck, "1 line is a best guess — check it.", "{n} lines are best guesses — check them.")}</div>}
              {overCredit && <div>{t("This order takes {shop} over its credit limit of {limit}.", { shop: biz!.name, limit: eur(biz!.limit) })}</div>}
            </div>
          </div>
        )}
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}

        <div className="nord-foot">
          <div><div className="lbl">{tn(ready.length, "1 line", "{n} lines")}</div><div className="val mono">{eur(total)}</div></div>
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button type="button" className="btn-accent btn" disabled={!biz || !ready.length || busy || short.length > 0 || unresolved > 0} onClick={submit}>
            <Icon name="check" size={13} />{busy ? (editing ? t("Saving…") : t("Creating…")) : editing ? t("Save changes") : t("Create order")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
