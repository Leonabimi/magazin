// routes/db-viewer.ts — a tiny built-in web DB browser at /_db
//
// Dev convenience only. Disabled when NODE_ENV=production or DB_VIEWER=off.
// Rejects non-local requests unless DB_VIEWER=all. Redacts secret columns.
// Free-form queries run on a separate read-only connection, so "read-only" holds
// even for SQL like `WITH x AS (…) DELETE …`, and a secret stays redacted when the
// query renames it (`password_hash AS p`).
import Database from 'better-sqlite3'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { JsonBody, PageQuery, Row } from '../types.ts'
import { db, DB_PATH } from '../db.ts'

const REDACT = new Set(['password_hash', 'mfa_secret', 'fiscal_key'])
const SECRET_NAMED = new RegExp([...REDACT].join('|'), 'i')

let readonlyDb: Database.Database | null = null
const reader = () => (readonlyDb ??= new Database(DB_PATH, { readonly: true, fileMustExist: true }))

const listTables = () =>
  db.prepare<[], { name: string }>(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`)
    .all().map((r) => r.name)

const isTable = (n: string) => listTables().includes(n)
const countOf = (t: string): number => db.prepare<[], { c: number }>(`SELECT COUNT(*) c FROM "${t}"`).get()!.c

function orderClause(table: string) {
  const cols = db.prepare<[], { name: string }>(`PRAGMA table_info("${table}")`).all().map((c) => c.name)
  for (const c of ['at', 'created_at', 'placed_at', 'invited_at', 'received_on']) {
    if (cols.includes(c)) return `ORDER BY "${c}" DESC`
  }
  return 'ORDER BY rowid DESC'
}

const redact = (rows: Row[]) =>
  rows.map((r) => {
    const o = { ...r }
    for (const k of Object.keys(o)) if (REDACT.has(k) && o[k] != null) o[k] = '••• redacted •••'
    return o
  })

function localOnly(req: FastifyRequest, reply: FastifyReply) {
  if (process.env.DB_VIEWER === 'all') return true
  // The socket's own address: req.ip follows X-Forwarded-For when TRUST_PROXY is
  // on, and a client can send that header itself.
  const ip = (req.socket.remoteAddress || '').replace('::ffff:', '')
  if (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost') return true
  reply.code(403).send({ error: { code: 'FORBIDDEN', message: 'DB viewer is local-only; set DB_VIEWER=all to override' } })
  return false
}

export default async function dbViewerRoutes(app: FastifyInstance) {
  if (process.env.NODE_ENV === 'production' || process.env.DB_VIEWER === 'off') return

  app.get('/_db', async (req, reply) => {
    if (!localOnly(req, reply)) return
    reply.type('text/html').send(PAGE)
  })

  app.get('/_db/api/tables', async (req, reply) => {
    if (!localOnly(req, reply)) return
    return { db: DB_PATH, tables: listTables().map((name) => ({ name, count: countOf(name) })) }
  })

  app.get<{ Params: { name: string }; Querystring: PageQuery }>('/_db/api/table/:name', async (req, reply) => {
    if (!localOnly(req, reply)) return
    const { name } = req.params
    if (!isTable(name)) return reply.code(404).send({ error: { code: 'NOT_FOUND', message: `no table ${name}` } })
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100))
    const offset = Math.max(0, Number(req.query.offset) || 0)
    const columns = db.prepare(`PRAGMA table_info("${name}")`).all().map((c) => c.name)
    const rows = db.prepare(`SELECT * FROM "${name}" ${orderClause(name)} LIMIT ? OFFSET ?`).all(limit, offset)
    return { name, columns, total: countOf(name), limit, offset, rows: redact(rows) }
  })

  app.post<{ Body: JsonBody }>('/_db/api/query', async (req, reply) => {
    if (!localOnly(req, reply)) return
    const sql = String(req.body?.sql || '')
    if (!/^\s*(select|with|pragma|explain)\b/i.test(sql)) {
      return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'read-only queries only (SELECT / WITH / PRAGMA / EXPLAIN)' } })
    }
    try {
      const stmt = reader().prepare(sql)
      if (!stmt.reader) return reply.code(400).send({ error: { code: 'BAD_REQUEST', message: 'read-only queries only (SELECT / WITH / PRAGMA / EXPLAIN)' } })
      const rows = stmt.all() as Row[]
      const cols = stmt.columns()
      // Redact by where a value comes from, not by what the query calls it; a value
      // computed from a secret (substr(password_hash, 1)) has no source column.
      const secret = new Set(cols.filter((c) => (c.column && REDACT.has(c.column)) || (!c.column && SECRET_NAMED.test(sql))).map((c) => c.name))
      for (const r of rows) for (const k of secret) if (r[k] != null) r[k] = '••• redacted •••'
      return { columns: cols.map((c) => c.name), rows: redact(rows), rowCount: rows.length }
    } catch (err) {
      return reply.code(400).send({ error: { code: 'SQL_ERROR', message: (err as Error).message } })
    }
  })
}

const PAGE = /* html */ `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Magazin DB</title>
<style>
  :root{color-scheme:dark;--bg:#14161a;--panel:#1c1f26;--line:#2b2f3a;--ink:#e7e9ee;--ink-3:#9aa1b0;--accent:#5aa9ff;--pos:#3ecf8e}
  *{box-sizing:border-box}
  body{margin:0;font:13px/1.5 ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
  .wrap{display:flex;min-height:100vh}
  aside{width:230px;flex:none;border-right:1px solid var(--line);padding:14px 10px;position:sticky;top:0;height:100vh;overflow:auto;background:var(--panel)}
  aside h1{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:var(--ink-3);margin:0 6px 10px}
  aside .path{font:11px/1.4 ui-monospace,Menlo,monospace;color:var(--ink-3);word-break:break-all;margin:0 6px 12px}
  aside button{display:flex;justify-content:space-between;width:100%;gap:8px;background:none;border:0;color:var(--ink);
    padding:6px 8px;border-radius:6px;cursor:pointer;font:inherit;text-align:left}
  aside button:hover{background:#242833}
  aside button.on{background:#2a3550;color:#fff}
  aside button .n{color:var(--ink-3);font:11px ui-monospace,monospace}
  aside button.on .n{color:#cfe0ff}
  main{flex:1;min-width:0;padding:16px 18px}
  .bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px}
  .bar h2{margin:0;font-size:16px}
  .bar .muted{color:var(--ink-3)}
  label.auto{display:flex;gap:6px;align-items:center;color:var(--ink-3);cursor:pointer;margin-left:auto}
  .qbox{display:flex;gap:8px;margin-bottom:12px}
  .qbox textarea{flex:1;min-height:38px;background:var(--panel);border:1px solid var(--line);color:var(--ink);
    border-radius:8px;padding:8px 10px;font:12px/1.5 ui-monospace,Menlo,monospace;resize:vertical}
  button.run{background:var(--accent);border:0;color:#04203f;font-weight:700;border-radius:8px;padding:0 16px;cursor:pointer}
  button.pg{background:var(--panel);border:1px solid var(--line);color:var(--ink);border-radius:7px;padding:4px 10px;cursor:pointer}
  button.pg:disabled{opacity:.4;cursor:default}
  .scroll{overflow:auto;border:1px solid var(--line);border-radius:10px;max-height:calc(100vh - 150px)}
  table{border-collapse:collapse;width:100%;font:12px/1.4 ui-monospace,Menlo,monospace}
  th,td{border-bottom:1px solid var(--line);padding:6px 10px;text-align:left;white-space:nowrap;vertical-align:top}
  th{position:sticky;top:0;background:#20242e;color:var(--ink-3);font-weight:600}
  tr:hover td{background:#1a1d24}
  td.null{color:#5b6270;font-style:italic}
  td .num{color:#7fd4ff}
  .err{color:#ff8f8f;font:12px ui-monospace,monospace;padding:10px;border:1px solid #5a2b2b;border-radius:8px;background:#2a1a1a}
  .foot{color:var(--ink-3);margin-top:8px;font-size:12px}
</style></head><body>
<div class="wrap">
  <aside>
    <h1>Magazin DB</h1>
    <div class="path" id="path"></div>
    <div id="tables"></div>
  </aside>
  <main>
    <div class="bar">
      <h2 id="title">—</h2><span class="muted" id="sub"></span>
      <label class="auto"><input type="checkbox" id="auto"> auto-refresh 2s</label>
    </div>
    <div class="qbox">
      <textarea id="sql" placeholder="SELECT code, stage, total FROM orders ORDER BY placed_at DESC LIMIT 20   —   Ctrl+Enter to run"></textarea>
      <button class="run" id="run">Run</button>
    </div>
    <div id="out"></div>
    <div class="foot" id="foot"></div>
  </main>
</div>
<script>
const $=s=>document.querySelector(s), out=$('#out'), foot=$('#foot');
let cur=null, offset=0, limit=100, timer=null;

function cell(v){
  if(v===null||v===undefined) return '<td class="null">null</td>';
  if(typeof v==='number') return '<td><span class="num">'+v+'</span></td>';
  let s=String(v); if(s.length>200) s=s.slice(0,200)+'…';
  return '<td>'+s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))+'</td>';
}
function renderRows(cols,rows){
  if(!rows.length){ out.innerHTML='<div class="foot">no rows</div>'; return; }
  out.innerHTML='<div class="scroll"><table><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(r=>'<tr>'+cols.map(c=>cell(r[c])).join('')+'</tr>').join('')+'</tbody></table></div>';
}
async function loadTables(){
  const d=await (await fetch('/_db/api/tables')).json();
  $('#path').textContent=d.db;
  $('#tables').innerHTML=d.tables.map(t=>
    '<button data-t="'+t.name+'"><span>'+t.name+'</span><span class="n">'+t.count+'</span></button>').join('');
  document.querySelectorAll('#tables button').forEach(b=>b.onclick=()=>openTable(b.dataset.t));
}
async function openTable(name){
  cur={type:'table',name}; offset=0;
  document.querySelectorAll('#tables button').forEach(b=>b.classList.toggle('on',b.dataset.t===name));
  await refresh();
}
async function refresh(){
  if(!cur) return;
  try{
    if(cur.type==='table'){
      const d=await (await fetch('/_db/api/table/'+cur.name+'?limit='+limit+'&offset='+offset)).json();
      $('#title').textContent=cur.name;
      $('#sub').textContent=d.total+' rows · newest first';
      renderRows(d.columns,d.rows);
      foot.innerHTML='<button class="pg" id="prev" '+(offset<=0?'disabled':'')+'>‹ newer</button> '+
        '<button class="pg" id="next" '+(offset+limit>=d.total?'disabled':'')+'>older ›</button> &nbsp; '+
        (offset+1)+'–'+Math.min(offset+limit,d.total)+' of '+d.total;
      $('#prev')&&($('#prev').onclick=()=>{offset=Math.max(0,offset-limit);refresh()});
      $('#next')&&($('#next').onclick=()=>{offset+=limit;refresh()});
    }else{
      const r=await fetch('/_db/api/query',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({sql:cur.sql})});
      const d=await r.json();
      $('#title').textContent='query';
      if(!r.ok){ out.innerHTML='<div class="err">'+(d.error?.message||'error')+'</div>'; $('#sub').textContent=''; foot.textContent=''; return; }
      $('#sub').textContent=d.rowCount+' rows';
      renderRows(d.columns,d.rows); foot.textContent='';
    }
    loadTables();
  }catch(e){ out.innerHTML='<div class="err">'+e.message+'</div>'; }
}
function runQuery(){
  const sql=$('#sql').value.trim(); if(!sql) return;
  cur={type:'query',sql};
  document.querySelectorAll('#tables button').forEach(b=>b.classList.remove('on'));
  refresh();
}
$('#run').onclick=runQuery;
$('#sql').addEventListener('keydown',e=>{ if((e.ctrlKey||e.metaKey)&&e.key==='Enter') runQuery(); });
$('#auto').onchange=e=>{ clearInterval(timer); if(e.target.checked) timer=setInterval(refresh,2000); };
loadTables().then(()=>openTable('orders'));
</script>
</body></html>`
