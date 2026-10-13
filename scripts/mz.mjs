// mz.mjs — quick lookups so people and AI agents find code without reading
// whole files (i18n-sq.ts is ~100 KB, app.tsx ~57 KB, api.ts ~40 KB).
// No dependencies; prints file:line so you can Read just that range.
//
//   node scripts/mz.mjs routes [text]        every endpoint: METHOD path  guard  shop  file:line ("shop" = a shop login passes the guard)
//   node scripts/mz.mjs api [text]           client methods in src/api.ts
//   node scripts/mz.mjs table <name>         CREATE TABLE block + later addColumn(...) lines
//   node scripts/mz.mjs tables               every table with its line in schema.sql
//   node scripts/mz.mjs perm [id]            which roles have a permission, and the routes that need it
//   node scripts/mz.mjs code <ERROR_CODE>    where the server throws it and where the app reads it
//   node scripts/mz.mjs outline <file>       top-level declarations (and describe/test) with line numbers
//   node scripts/mz.mjs find <name>          where a function, const, type or component is defined
//   node scripts/mz.mjs tests <file|name>    the test files that import or name a module
//   node scripts/mz.mjs big [n]              the largest source files (read these by range, never whole)
//   node scripts/mz.mjs i18n <text>          Albanian entries whose English or Albanian contains text
//   node scripts/mz.mjs i18n-add <json>      add {"English": "Albanian", …} to src/i18n-sq.ts (skips existing)
//   node scripts/mz.mjs i18n-add -           same, JSON read from stdin
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
const lines = (p) => read(p).split('\n')
const walk = (dir, keep) => readdirSync(join(ROOT, dir)).flatMap((f) => {
  const p = join(dir, f)
  if (['node_modules', 'dist', 'coverage', 'data'].includes(f)) return []
  return statSync(join(ROOT, p)).isDirectory() ? walk(p, keep) : keep(p) ? [p] : []
})
const has = (s, q) => !q || s.toLowerCase().includes(q.toLowerCase())
const [cmd, ...args] = process.argv.slice(2)
const arg = args.join(' ')

const SHOP_PERMS = new Set((read('backend/src/permissions.ts').match(/^ {2}client:\s*\[([^\]]*)\]/m)?.[1] ?? '').match(/[\w.]+/g) ?? [])

function routes(q) {
  const out = []
  for (const f of walk('backend/src/routes', (p) => p.endsWith('.ts'))) {
    // named guards: const canWrite = requirePerm(…) / const guard = { preHandler: requirePerm(…) }
    const named = Object.fromEntries([...read(f).matchAll(/const (\w+) = (?:\{ preHandler: )?(require\w+\([^)]*\))/g)].map((m) => [m[1], m[2]]))
    lines(f).forEach((l, i) => {
      const m = l.match(/app\.(get|post|patch|put|delete)\s*(?:<.*?>)?\s*\(\s*'([^']+)'\s*,\s*(.*)$/)
      if (!m) return
      const g = m[3].match(/preHandler:\s*(\w+(?:\('[^)]*'\))?)/) || m[3].match(/^(\w+)\s*,/)
      const guard = !g || g[1] === 'async' ? '(none)' : named[g[1]] ? `${g[1]}=${named[g[1]]}` : g[1]
      // shop: a shop login gets through the guard, so the handler must pin it to its business
      const perms = (named[g?.[1]] || guard).match(/'[\w.]+'/g)?.map((x) => x.slice(1, -1)) || []
      const resolved = named[g?.[1]] || guard
      const shop = resolved === 'requireAuth' || perms.some((x) => SHOP_PERMS.has(x)) ? 'shop'
        : /^(requirePerm|requireStaff)/.test(resolved) || guard === '(none)' ? '' : 'shop?'   // a custom guard: read it
      const row = `${m[1].toUpperCase().padEnd(6)} ${m[2].padEnd(40)} ${guard.padEnd(32)} ${shop.padEnd(5)} ${f}:${i + 1}`
      if (has(row, q)) out.push(row)
    })
  }
  console.log(out.join('\n') || 'no route matches')
}

function apiMethods(q) {
  const out = []
  const all = lines('src/api.ts')
  all.forEach((l, i) => {
    const m = l.match(/^ {2}(?:async )?(\w+)\(([^)]*)\)/)
    if (m && !['constructor', 'if', 'for'].includes(m[1])) {
      const body = l.endsWith('{') ? all.slice(i, i + 4).join(' ') : l   // a body on the next lines
      const path = (body.match(/this\.(?:get|post|patch|put|del|request)\(\s*['`]([^'`]+)/) || [])[1] || ''
      const params = m[2].length > 70 ? m[2].slice(0, 70) + '…' : m[2]
      const row = `src/api.ts:${i + 1}  ${m[1]}(${params})${path ? '  → ' + path : ''}`
      if (has(row, q)) out.push(row)
    }
  })
  console.log(out.join('\n') || 'no client method matches')
}

function tables() {
  lines('backend/src/schema.sql').forEach((l, i) => {
    const m = l.match(/CREATE TABLE IF NOT EXISTS (\w+)/)
    if (m) console.log(`backend/src/schema.sql:${i + 1}  ${m[1]}`)
  })
}

function table(name) {
  if (!name) return tables()
  const sql = lines('backend/src/schema.sql')
  const start = sql.findIndex((l) => new RegExp(`CREATE TABLE IF NOT EXISTS ${name}\\b`).test(l))
  if (start < 0) { console.log(`no table ${name}; run: node scripts/mz.mjs tables`); process.exit(1) }
  let end = start
  while (end < sql.length && !/^\);/.test(sql[end])) end++
  console.log(`backend/src/schema.sql:${start + 1}-${end + 1}`)
  console.log(sql.slice(start, end + 1).join('\n'))
  const idx = sql.slice(end + 1).map((l, i) => [l, end + 2 + i]).filter(([l]) => new RegExp(`\\bON ${name}\\b|TRIGGER.*\\b${name}\\b`).test(l))
  for (const [l, n] of idx) console.log(`schema.sql:${n}  ${l.trim()}`)
  lines('backend/src/db.ts').forEach((l, i) => {
    if (new RegExp(`addColumn\\('${name}'`).test(l)) console.log(`backend/src/db.ts:${i + 1}  ${l.trim()}`)
  })
}

function perm(id) {
  const src = read('backend/src/permissions.ts')
  const grants = src.slice(src.indexOf('ROLE_GRANTS'))
  const roles = [...grants.matchAll(/^ {2}(\w+):\s*(ALL|\[[\s\S]*?\])/gm)]
  if (!id) {
    for (const m of src.matchAll(/\{ id: '([\w.]+)', group: '([^']+)', name: '([^']+)' \}/g)) console.log(`${m[1].padEnd(13)} ${m[2].padEnd(15)} ${m[3]}`)
    for (const [, role, list] of roles) console.log(`${role}: ${list === 'ALL' ? 'all' : list.match(/'[\w.]+'/g).join(' ').replace(/'/g, '')}`)
    return
  }
  console.log(`granted to: ${roles.filter(([, , list]) => list === 'ALL' || list.includes(`'${id}'`)).map(([, r]) => r).join(', ') || 'nobody'}`)
  console.log('routes:'); routes(id)
}

function code(c) {
  if (!c) { console.log('usage: code <ERROR_CODE>'); process.exit(1) }
  const files = [...walk('backend/src', (p) => p.endsWith('.ts')), ...walk('src', (p) => /\.tsx?$/.test(p) && !p.includes('i18n-'))]
  for (const f of files) lines(f).forEach((l, i) => { if (l.includes(c)) console.log(`${f}:${i + 1}  ${l.trim().slice(0, 160)}`) })
}

function outline(file) {
  if (!file) { console.log('usage: outline <file>'); process.exit(1) }
  const p = relative(ROOT, resolve(process.cwd(), file))
  lines(p).forEach((l, i) => {
    if (/^(export |async function|function |const |let |class |type |interface |describe\(|  (test|it|describe)\()/.test(l)
      || /^ {2}app\.(get|post|patch|put|delete)/.test(l))
      console.log(`${String(i + 1).padStart(5)}  ${l.trim().slice(0, 140)}`)
  })
}

const SOURCES = () => [...walk('src', (p) => /\.tsx?$/.test(p)), ...walk('backend/src', (p) => p.endsWith('.ts')), ...walk('backend/test', (p) => p.endsWith('.ts'))]

function find(name) {
  if (!name) { console.log('usage: find <name>'); process.exit(1) }
  const def = new RegExp(`^\\s*(export\\s+)?(default\\s+)?(async\\s+)?(function\\*?|const|let|class|interface|type)\\s+${name}\\b|^\\s{2}(async\\s+)?${name}\\s*\\([^)]*\\)\\s*(:[^=]*)?\\{`)
  let hits = 0
  for (const f of SOURCES()) lines(f).forEach((l, i) => { if (def.test(l)) { hits++; console.log(`${f}:${i + 1}  ${l.trim().slice(0, 140)}`) } })
  if (!hits) console.log(`no definition of ${name}; try: Grep "${name}"`)
}

function tests(target) {
  if (!target) { console.log('usage: tests <file|name>'); process.exit(1) }
  const base = target.replace(/^.*\//, '').replace(/\.(test\.)?tsx?$/, '')
  const re = new RegExp(`from '[^']*\\b${base}(\\.tsx?)?'|\\b${base}\\.test\\.`)
  const files = [...walk('src', (p) => /\.test\.tsx?$/.test(p)), ...walk('backend/test', (p) => p.endsWith('.test.ts'))]
  const hits = files.filter((f) => f.replace(/^.*\//, '').startsWith(base + '.') || re.test(read(f)))
  console.log(hits.length ? hits.map((f) => f.startsWith('backend/') ? `cd backend && npx vitest run ${f.slice(8)}` : `npx vitest run ${f}`).join('\n') : `no test mentions ${base}`)
}

function big(n) {
  const all = [...walk('src', (p) => /\.(tsx?|css)$/.test(p)), ...walk('backend', (p) => /\.(ts|sql)$/.test(p)), ...walk('e2e', (p) => /\.m?js$/.test(p) && !p.includes('report')), 'ARCHITECTURE.md', 'docs/APP-GUIDE.md']
  all.map((f) => [statSync(join(ROOT, f)).size, f]).sort((a, b) => b[0] - a[0]).slice(0, Number(n) || 20)
    .forEach(([size, f]) => console.log(`${String(Math.round(size / 1024)).padStart(4)} KB  ${f}`))
}

const DICT = 'src/i18n-sq.ts'
// Same key parsing as scripts/i18n-check.mjs: a string literal at the start of a line, then ':'.
const STR = String.raw`("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\`[^\`$]*\`)`
const unq = (s) => JSON.parse('"' + s.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"').replace(/\\\\"/g, '\\"') + '"')
const dictKeys = (src) => new Set([...src.matchAll(new RegExp(String.raw`^\s*` + STR + String.raw`\s*:`, 'gm'))].map((m) => unq(m[1])))
function i18n(q) {
  if (!q) { console.log('usage: i18n <text>'); process.exit(1) }
  lines(DICT).forEach((l, i) => { if (/^\s*["'`]/.test(l) && has(l, q)) console.log(`${DICT}:${i + 1}  ${l.trim()}`) })
}

function i18nAdd(json) {
  const raw = json === '-' ? readFileSync(0, 'utf8') : json
  let entries
  try { entries = JSON.parse(raw) } catch { console.log('expected JSON: {"English text": "Albanian text", …}'); process.exit(1) }
  const src = read(DICT)
  const keys = dictKeys(src)
  const close = src.lastIndexOf('\n}')
  const added = [], skipped = []
  let block = ''
  for (const [en, sq] of Object.entries(entries)) {
    if (keys.has(en)) { skipped.push(en); continue }
    block += `\n  ${JSON.stringify(en)}: ${JSON.stringify(sq)},`
    added.push(en)
  }
  if (block) writeFileSync(join(ROOT, DICT), src.slice(0, close) + block + src.slice(close))
  console.log(`added ${added.length}, already there ${skipped.length}${skipped.length ? ': ' + skipped.join(' | ') : ''}`)
}

const COMMANDS = { routes, api: apiMethods, table, tables, perm, code, outline, find, tests, big, i18n, 'i18n-add': i18nAdd }
if (!COMMANDS[cmd]) {
  console.log(read('scripts/mz.mjs').split('\n').filter((l) => l.startsWith('//   node')).map((l) => l.slice(5)).join('\n'))
  process.exit(cmd ? 1 : 0)
}
COMMANDS[cmd](['i18n-add', 'outline', 'find', 'tests', 'big'].includes(cmd) ? args[0] : arg)
