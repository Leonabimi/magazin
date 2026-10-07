// screens/audit.jsx — Owner audit log: every recorded change in the workspace,
// from GET /activity. Filter by area and search by text or person.

import * as React from 'react'
import api from '../../api.ts'
import { EmptyState, FilterChips, PageHead, SearchBox } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { mzApp } from '../runtime.ts'
import { fmtDate } from '../format.ts'
import type { ActivityEntry } from '../../api.ts'
import { errorMessage } from '../types.ts'

const AREAS = [
  { id: "all", label: "Everything" },
  { id: "order", label: "Orders" },
  { id: "invoice", label: "Invoices" },
  { id: "payment", label: "Payments" },
  { id: "product", label: "Products" },
  { id: "business", label: "Businesses" },
  { id: "team", label: "Team" },
];
const area = (kind: string) => String(kind || "").split(".")[0];
// API severities → the UI tones the styles know (sev-ok / sev-warn / sev-danger / sev-info).
const TONE: Record<ActivityEntry["severity"], string> = { ok: "ok", info: "info", warning: "warn", error: "danger", critical: "danger" };
const SEV_ICON: Record<string, string> = { ok: "check", warn: "alert", danger: "alert", info: "history" };

function AuditLogScreen() {
  const live = !!mzApp.current?.live;
  const [rows, setRows] = React.useState<ActivityEntry[] | null>(null);
  const [err, setErr] = React.useState<string | null>(null);
  const [q, setQ] = React.useState("");
  const [f, setF] = React.useState("all");

  React.useEffect(() => {
    if (!live) return;
    let alive = true;
    api.activity(200).then(r => { if (alive) setRows(r); }).catch(ex => { if (alive) setErr(errorMessage(ex, "Could not load the audit log")); });
    return () => { alive = false; };
  }, [live]);

  const head = <PageHead title="Audit log" sub="Every change recorded in this workspace, newest first" />;
  if (!live) return (<>{head}<div className="page-body"><EmptyState icon="history" title="Audit log needs the live backend" body="Sign in against the server to see who changed what." /></div></>);
  if (err) return (<>{head}<div className="page-body"><EmptyState icon="alert" title="Couldn't load the audit log" body={err} /></div></>);
  if (!rows) return (<>{head}<div className="page-body"><div className="fmeta">Loading…</div></div></>);

  const ql = q.trim().toLowerCase();
  const opts = AREAS.map(a => ({ ...a, count: a.id === "all" ? rows.length : rows.filter(r => area(r.kind) === a.id).length })).filter(a => a.id === "all" || a.count > 0);
  const list = rows
    .filter(r => f === "all" || area(r.kind) === f)
    .filter(r => !ql || r.message.toLowerCase().includes(ql) || String(r.actor_name).toLowerCase().includes(ql));

  // group by day
  const groups: { day: string; items: ActivityEntry[] }[] = [];
  for (const r of list) {
    const day = fmtDate(r.at);
    if (!groups.length || groups[groups.length - 1].day !== day) groups.push({ day, items: [] });
    groups[groups.length - 1].items.push(r);
  }

  return (<>
    {head}
    <div className="page-body">
      <div className="fbar">
        <SearchBox value={q} onChange={setQ} placeholder="Search changes or people" />
        <FilterChips label="Area" options={opts} value={f} onChange={setF} />
      </div>
      <div className="fmeta"><span>{list.length} of {rows.length} entries</span></div>
      {list.length === 0 ? <div className="fempty">Nothing matches these filters.</div> : groups.map(g => (
        <section key={g.day} className="audit-day">
          <h3>{g.day}</h3>
          <div className="card" style={{ overflow: "hidden" }}>
            {g.items.map(r => (
              <div key={r.id} className={`audit-row sev-${TONE[r.severity] || "info"}`}>
                <span className="audit-ic"><Icon name={SEV_ICON[TONE[r.severity]] || "history"} size={13} /></span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="audit-msg">{r.message}</div>
                  <div className="audit-meta">{r.actor_name} · <span className="mono">{r.kind}</span></div>
                </div>
                <time className="audit-time tnum" dateTime={r.at}>{new Date(r.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  </>);
}

export { AuditLogScreen };
