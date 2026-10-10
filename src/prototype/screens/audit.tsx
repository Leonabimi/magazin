// screens/audit.tsx — Owner audit log: every recorded change in the workspace,
// from GET /activity. Filter by area and search by text or person.

import * as React from 'react'
import api from '../../api.ts'
import { EmptyState, FilterChips, PageHead, SearchBox } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { mzApp } from '../runtime.ts'
import { fmtDate, hm, matches, sevTone } from '../format.ts'
import { t, tActor, tMsg } from '../../i18n.ts'

const AREAS = [
  { id: "all", label: t("Everything") },
  { id: "order", label: t("Orders") },
  { id: "invoice", label: t("Invoices") },
  { id: "payment", label: t("Payments") },
  { id: "product", label: t("Products") },
  { id: "business", label: t("Businesses") },
  { id: "team", label: t("Team") },
];
const area = (kind) => String(kind || "").split(".")[0];
// Entries drawn at a time: 200 at once made a very long, slow page on phones.
const PAGE = 50;
const SEV_ICON = { ok: "check", warn: "alert", danger: "alert", info: "history" };

// `embedded` drops the page header (and the event codes) so staff portals can show the same feed.
function AuditLogScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const live = !!mzApp.current?.live;
  const [rows, setRows] = React.useState(null);
  const [err, setErr] = React.useState(null);
  const [q, setQ] = React.useState("");
  const [f, setF] = React.useState("all");
  const [shown, setShown] = React.useState(PAGE);
  const refilter = (set) => (v) => { set(v); setShown(PAGE); };

  React.useEffect(() => {
    if (!live) return;
    let alive = true;
    api.activity(200).then(r => { if (alive) setRows(r); }).catch(ex => { if (alive) setErr(t(ex.message || "Could not load the audit log")); });
    return () => { alive = false; };
  }, [live]);

  const head = embedded ? null : <PageHead title={t("Audit log")} sub={t("Every change recorded in this workspace, newest first")} />;
  if (!live) return (<>{head}<div className="page-body"><EmptyState icon="history" title={t("The audit log needs the server")} body={t("Sign in to your Magazin server to see who changed what.")} /></div></>);
  if (err) return (<>{head}<div className="page-body"><EmptyState icon="alert" title={t("Couldn't load the audit log")} body={err} /></div></>);
  if (!rows) return (<>{head}<div className="page-body"><div className="fmeta">{t("Loading…")}</div></div></>);

  const ql = q.trim().toLowerCase();
  const opts = AREAS.map(a => ({ ...a, count: a.id === "all" ? rows.length : rows.filter(r => area(r.kind) === a.id).length })).filter(a => a.id === "all" || a.count > 0);
  const list = rows
    .filter(r => f === "all" || area(r.kind) === f)
    .filter(r => matches(ql, tMsg(r.message), r.message, r.actor_name));

  // group by day
  const groups = [];
  for (const r of list.slice(0, shown)) {
    const day = fmtDate(r.at);
    if (!groups.length || groups[groups.length - 1].day !== day) groups.push({ day, items: [] });
    groups[groups.length - 1].items.push(r);
  }

  return (<>
    {head}
    <div className={embedded ? "" : "page-body"}>
      <div className="fbar">
        <SearchBox value={q} onChange={refilter(setQ)} placeholder={t("Search changes or people")} />
        <FilterChips label={t("Area")} options={opts} value={f} onChange={refilter(setF)} />
      </div>
      <div className="fmeta"><span>{t("{n} of {total} entries", { n: list.length, total: rows.length })}</span></div>
      {list.length === 0 ? <div className="fempty">{t("Nothing matches these filters.")}</div> : groups.map(g => (
        <section key={g.day} className="audit-day">
          <h3>{g.day}</h3>
          <div className="card" style={{ overflow: "hidden" }}>
            {g.items.map(r => (
              <div key={r.id} className={`audit-row sev-${sevTone(r.severity)}`}>
                <span className="audit-ic"><Icon name={SEV_ICON[sevTone(r.severity)] || "history"} size={13} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="audit-msg">{tMsg(r.message)}</div>
                  <div className="audit-meta">{tActor(r.actor_name)}{!embedded && <> · <span className="mono">{r.kind}</span></>}</div>
                </div>
                <time className="audit-time tnum" dateTime={r.at}>{hm(r.at)}</time>
              </div>
            ))}
          </div>
        </section>
      ))}
      {list.length > shown && <button type="button" className="btn audit-more" onClick={() => setShown(n => n + PAGE)}>{t("Show {n} more", { n: Math.min(PAGE, list.length - shown) })}</button>}
    </div>
  </>);
}

export { AuditLogScreen };
