// screens/standing.tsx — standing orders in the app: the "Repeat every…"
// weekday picker used by the cart and New order, and the list of a shop's
// standing orders with pause / resume / stop (backend/src/routes/standing.ts).

import * as React from 'react'
import api from '../../api.ts'
import type { StandingOrder } from '../../api.ts'
import { Icon, Pill } from '../ui.tsx'
import { dayLabel, eur, weekdayNames as weekdays } from '../format.ts'
import { toast } from '../runtime.ts'
import { t, tn } from '../../i18n.ts'

const WEEKDAY: Record<number, string> = { 1: t("Mon"), 2: t("Tue"), 3: t("Wed"), 4: t("Thu"), 5: t("Fri"), 6: t("Sat"), 7: t("Sun") };

/** Toggle buttons for the supplier's delivery weekdays. Empty = order once. */
export function RepeatPicker({ allowed, value, onChange }: { allowed: number[]; value: number[]; onChange: (days: number[]) => void }) {
  if (!allowed.length) return null;
  const toggle = (d: number) => onChange(value.includes(d) ? value.filter(x => x !== d) : [...value, d].sort());
  return (
    <div className="form-field">
      <span className="form-lbl">{t("Repeat every")}<small className="repeat-hint">{value.length ? t("A new order is placed for each of these delivery days") : t("Optional — order once")}</small></span>
      <div className="settings-days" role="group" aria-label={t("Repeat every")}>
        {allowed.map(d => <button key={d} type="button" aria-pressed={value.includes(d)} onClick={() => toggle(d)}>{WEEKDAY[d]}</button>)}
      </div>
    </div>
  );
}

/** A shop's standing orders (all shops' for staff when businessId is omitted). */
export function StandingOrdersList({ businessId, showShop = false }: { businessId?: string; showShop?: boolean }) {
  const [list, setList] = React.useState<StandingOrder[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const load = React.useCallback(() => api.standingOrders(businessId).then(setList).catch(() => setList([])), [businessId]);
  React.useEffect(() => { load(); }, [load]);
  if (!list || list.length === 0) return null;

  const act = async (so: StandingOrder, fn: () => Promise<unknown>, done: string) => {
    setBusy(so.id);
    try { await fn(); await load(); toast(done, { kind: "ok" }); }
    catch (ex) { toast(t(ex?.message || "Could not save"), { kind: "danger" }); }
    finally { setBusy(null); }
  };

  return (
    <section className="standing">
      <header><h3><Icon name="reorder" size={14} />{t("Standing orders")}</h3><small>{t("Placed automatically for each delivery day — you can still change each order before the cut-off.")}</small></header>
      {list.map(so => {
        const total = so.lines.reduce((s, l) => s + l.price * l.qty, 0);
        return (
          <div key={so.id} className={`standing-row${so.active ? "" : " paused"}`}>
            <div className="standing-main">
              <b>{showShop ? `${so.business_name} · ` : ""}{t("Every {days}", { days: weekdays(so.days) })}</b>
              <small>{so.lines.map(l => `${l.qty} × ${l.name}`).join(", ")}</small>
              <small>
                {so.active ? (so.next_delivery ? t("Next: delivery {day}", { day: dayLabel(so.next_delivery) }) : "") : t("Paused")}
                {so.last_run?.status === "partial" && <> · <Pill kind="warn">{t("Last one was short on stock")}</Pill></>}
                {so.last_run?.status === "skipped" && <> · <Pill kind="warn">{t("Last one was skipped")}</Pill></>}
              </small>
            </div>
            <div className="standing-total mono">{eur(total)}<small>{tn(so.lines.length, "1 line", "{n} lines")}</small></div>
            <div className="standing-actions">
              <button className="btn btn-sm" disabled={busy === so.id} onClick={() => act(so, () => api.updateStanding(so.id, { active: !so.active }), so.active ? t("Standing order paused") : t("Standing order resumed"))}>
                <Icon name={so.active ? "clock" : "check"} size={11} />{so.active ? t("Pause") : t("Resume")}
              </button>
              <button className="btn btn-sm" disabled={busy === so.id} onClick={() => { if (window.confirm(t("Stop this standing order? Orders already placed stay."))) act(so, () => api.deleteStanding(so.id), t("Standing order stopped")); }}>
                <Icon name="x" size={11} />{t("Stop")}
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
}
