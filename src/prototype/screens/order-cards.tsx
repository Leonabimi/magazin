// screens/order-cards.tsx — the phone layout of an order list: one tappable
// card per order with an optional full-width action (tables stay on wider
// screens; the .only-phone / .only-wide classes switch between them).

import { STAGES } from '../data.tsx'
import { dayLabel, eur } from '../format.ts'
import { Avatar, Icon, Pill } from '../ui.tsx'
import { t, tn } from '../../i18n.ts'

type AnyOrder = any

const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** When an open order is due: "Delivery tomorrow", or a warning once the day has passed. */
export function DeliveryDay({ order }: { order: AnyOrder }) {
  if (!order.deliveryDate || order.stage === "delivered" || order.stage === "cancelled") return null;
  if (order.deliveryDate < todayIso()) return <Pill kind="danger">{t("Late · due {day}", { day: dayLabel(order.deliveryDate) })}</Pill>;
  return <span className="delivery-day"><Icon name="truck" size={11} />{dayLabel(order.deliveryDate)}</span>;
}

export function OrderCards({ orders, onOpen, actionLabel, onAction, showStage }: {
  orders: AnyOrder[]
  onOpen: (o: AnyOrder) => void
  /** Button text, or a function of the order; return "" to hide the button for that order. */
  actionLabel?: string | ((o: AnyOrder) => string)
  onAction?: (o: AnyOrder) => void
  /** Show the stage pill even when there's an action (the owner's list mixes stages). */
  showStage?: boolean
}) {
  return (
    <div className="ocards only-phone">
      {orders.map(o => {
        const label = typeof actionLabel === "function" ? actionLabel(o) : actionLabel;
        const stage = STAGES.find(s => s.id === o.stage)?.label || o.stage;
        return (
          <div key={o.id} className="ocard" role="button" tabIndex={0} onClick={() => onOpen(o)} onKeyDown={e => { if (e.key === "Enter") onOpen(o); }}>
            <div className="ocard-top">
              <Avatar name={o.client.name} color={o.client.color} size={36} />
              <div className="ocard-who">
                <b>{o.client.name}</b>
                <small>{[o.client.city, o.client.tier && t(o.client.tier)].filter(Boolean).join(" · ")}</small>
              </div>
              <div className="ocard-total tnum">{eur(o.total)}</div>
            </div>
            <div className="ocard-meta">
              <span className="mono">{o.id}</span>
              <span>{tn(o.items, "1 item", "{n} items")}</span>
              <span>{o.placed}</span>
              <DeliveryDay order={o} />
              {o.standingOrderId && <Pill kind="accent">{t("Repeats")}</Pill>}
              {o.priority === "High" && <Pill kind="warn">{t("High")}</Pill>}
              {(showStage || !onAction) && <Pill kind={o.stage === "delivered" ? "ok" : o.stage === "pending" ? "warn" : o.stage === "cancelled" ? "" : "accent"} dot>{stage}</Pill>}
            </div>
            {o.notes && <div className="ocard-note"><Icon name="book" size={12} /><span>{o.notes}</span></div>}
            {onAction && label && (
              <button className="btn-accent btn ocard-cta" onClick={e => { e.stopPropagation(); onAction(o); }}>
                <Icon name="check" size={14} />{label}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
