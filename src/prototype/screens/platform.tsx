// screens/platform.tsx — for whoever runs this Magazin server (OPERATOR_EMAILS):
// the errors the server and the apps reported (backend/src/errors.ts).

import * as React from 'react'
import api from '../../api.ts'
import type { ErrorReport } from '../../api.ts'
import { EmptyState, FilterChips, PageHead } from './shared.tsx'
import { Icon, Pill } from '../ui.tsx'
import { toast } from '../runtime.ts'
import { fmtDate, hm } from '../format.ts'
import { t, tn } from '../../i18n.ts'

/** The server writes UTC as "2026-10-20 09:15:00"; shown in this device's time. */
const utc = (s: string) => new Date(s.replace(" ", "T") + "Z");

export function PlatformScreen() {
  return (
    <>
      <PageHead title={t("Platform")} sub={t("Only you see this: the server's operator")} />
      <div className="page-body">
        <ErrorsPanel />
      </div>
    </>
  );
}

function ErrorsPanel() {
  const [all, setAll] = React.useState(false);
  const [rows, setRows] = React.useState<ErrorReport[] | null>(null);
  const [err, setErr] = React.useState("");
  const load = React.useCallback(() => {
    api.opsErrors(all).then(r => { setRows(r); setErr(""); }).catch(ex => setErr(t(ex.message || "Could not load the errors")));
  }, [all]);
  React.useEffect(() => { load(); }, [load]);

  const resolve = async (id: string) => {
    try { await api.resolveError(id); toast(t("Marked as fixed"), { kind: "ok" }); load(); }
    catch (ex) { toast(t(ex.message || "Could not save"), { kind: "danger" }); }
  };

  return (
    <section className="plat-card">
      <div className="plat-hd">
        <h3>{t("Errors")}</h3>
        <FilterChips label={t("Errors")} value={all ? "all" : "open"} onChange={v => setAll(v === "all")}
          options={[{ id: "open", label: t("Open") }, { id: "all", label: t("All") }]} />
      </div>
      <p className="plat-note">{t("Crashes on the server and in the apps. The same error is one line with a count; you get an email at most once an hour per error (ALERT_EMAIL).")}</p>
      {err && <div className="hint-box"><Icon name="alert" size={14} /><div>{err}</div></div>}
      {rows === null && !err && <div className="fmeta">{t("Loading…")}</div>}
      {rows?.length === 0 && <EmptyState icon="check" title={t("No errors")} body={t("Nothing has gone wrong since the last fix.")} />}
      <div className="plat-list">
        {rows?.map(r => (
          <div key={r.id} className={`plat-err ${r.resolved_at ? "fixed" : ""}`}>
            <div className="plat-err-top">
              <Pill kind={r.source === "server" ? "danger" : "warn"}>{r.source === "server" ? t("Server") : t("App")}</Pill>
              <b className="plat-err-msg">{r.message}</b>
              {!r.resolved_at
                ? <button type="button" className="btn btn-sm" onClick={() => resolve(r.id)}><Icon name="check" size={11} />{t("Mark fixed")}</button>
                : <Pill kind="ok">{t("Fixed")}</Pill>}
            </div>
            <div className="plat-meta">
              {tn(r.count, "1 time", "{n} times")} · {t("last {date} {time}", { date: fmtDate(utc(r.last_at)), time: hm(utc(r.last_at)) })}
              {r.workspace_name ? ` · ${r.workspace_name}` : ""}{r.user_email ? ` · ${r.user_email}` : ""}{r.path ? ` · ${r.path}` : ""}
              {r.version ? ` · ${r.version}` : ""}
            </div>
            {(r.stack || r.user_agent) && (
              <details>
                <summary>{t("Technical details")}</summary>
                <pre className="plat-stack">{[r.user_agent, r.stack].filter(Boolean).join("\n\n")}</pre>
              </details>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
