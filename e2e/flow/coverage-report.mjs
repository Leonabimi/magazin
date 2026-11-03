// flow/coverage-report.mjs — after a run with FLOW_COVERAGE=1 (npm run flow:coverage):
// how much of the app's code (src/, in the browser) and of the API's code
// (backend/src/) the full flow ran, then the same together with the unit
// tests, when their istanbul JSON is there (npm run test:coverage:source in the
// repo, npm run test:coverage -- --coverage.reporter=json in backend/). Lines, counted per
// source line, and branches (each path of each condition), matched between the
// two tools by line, so their numbers can be added up. The
// files the unit tests leave out of their own coverage (i18n-sq.ts, main.tsx,
// the hand-run scripts) are left out here too.
//
//   node flow/coverage-report.mjs          tables, and the least-covered files
//   TOP=40 node flow/coverage-report.mjs   more of them
//   LINES=1 node flow/coverage-report.mjs  with the numbers of the lines not run
import MCR from 'monocart-coverage-reports'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mergeProcessCovs } from '@bcoe/v8-coverage'
import v8ToIstanbul from 'ast-v8-to-istanbul'
import { parse as parseJs } from 'acorn'
import { stripTypeScriptTypes } from 'node:module'
import { fileURLToPath } from 'node:url'
import { relative, resolve } from 'node:path'
import { appOptions, OUT, API_V8, ROOT } from './coverage.js'

import libCoverage from 'istanbul-lib-coverage'   // comes with monocart-coverage-reports

const { createCoverageMap } = libCoverage
const SCRIPTS = /backend\/src\/(server|migrate|seed|demo-kosovo|create-owner|reset-password|db-view|db-check)\.ts$|backend\/src\/routes\/db-viewer\.ts$/
const APP_LEFT_OUT = /src\/(i18n-sq\.ts|main\.tsx)$/

// The full flow: the browser's coverage (kept during the run) and the API's.
// monocart deletes its raw data after a report: keep a copy, so this can run again.
const cache = resolve(OUT, 'app/.cache'), kept = resolve(OUT, 'app-raw')
if (existsSync(cache)) cpSync(cache, kept, { recursive: true })
else if (existsSync(kept)) cpSync(kept, cache, { recursive: true })
await MCR(appOptions()).generate()
if (existsSync(API_V8)) {
  // The server and the scripts the specs run (backup, the standing-order runner) are separate
  // processes. V8 leaves out a block that ran as often as its function, so one process's data
  // can lack a block another has at 0: merge them into one the way c8 does.
  const processes = readdirSync(API_V8).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(resolve(API_V8, f), 'utf8')))
  const scripts = mergeProcessCovs(processes).result.filter((s) => /\/backend\/src\/.*\.ts$/.test(s.url) && !s.url.includes('node_modules') && !SCRIPTS.test(s.url))
  // Then each file as the unit tests' converter (vitest's) reads it: Node ran the source with
  // its types blanked out, which keeps every position, so no source map is needed.
  const out = {}
  for (const s of scripts) {
    const file = fileURLToPath(s.url)
    const code = stripTypeScriptTypes(readFileSync(file, 'utf8'))
    const ast = parseJs(code, { ecmaVersion: 'latest', sourceType: 'module' })
    Object.assign(out, await v8ToIstanbul({ code, ast, coverage: { url: s.url, functions: s.functions } }))
  }
  mkdirSync(resolve(OUT, 'api'), { recursive: true })
  writeFileSync(resolve(OUT, 'api/coverage-final.json'), JSON.stringify(out))
} else console.log('no API coverage: the API did not stop cleanly')

/** Per file: the set of lines that have code, and those that ran. */
function lines(file, keep) {
  const out = new Map()
  if (!existsSync(file)) return out
  const map = createCoverageMap(JSON.parse(readFileSync(file, 'utf8')))
  for (const f of map.files()) {
    const abs = resolve(f)
    if (!keep(abs)) continue
    const lc = map.fileCoverageFor(f).getLineCoverage()
    const all = new Set(Object.keys(lc).map(Number))
    const ran = new Set(Object.entries(lc).filter(([, n]) => n > 0).map(([l]) => Number(l)))
    out.set(abs, { all, ran })
  }
  return out
}
/** Both together: a line ran if either ran it. Where both measured a file, only the
 *  lines both count as code are counted (the two tools differ on a few). */
function union(a, b) {
  const out = new Map()
  for (const f of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(f), y = b.get(f)
    const all = x && y ? new Set([...x.all].filter((l) => y.all.has(l))) : new Set((x || y).all)
    const ran = new Set([...(x?.ran || []), ...(y?.ran || [])].filter((l) => all.has(l)))
    out.set(f, { all, ran })
  }
  return out
}
const pct = (m) => { let a = 0, r = 0; for (const { all, ran } of m.values()) { a += all.size; r += [...ran].filter((l) => all.has(l)).length } return { lines: a, ran: r, pct: a ? (100 * r) / a : 0 } }
const fmt = (x) => `${x.pct.toFixed(1).padStart(5)}%  (${x.ran} of ${x.lines} lines)`

const isApp = (f) => f.startsWith(resolve(ROOT, 'src') + '/') && !/\.test\.tsx?$/.test(f) && !APP_LEFT_OUT.test(f)
const isApi = (f) => f.startsWith(resolve(ROOT, 'backend/src') + '/') && !SCRIPTS.test(f)
const appFlow = lines(resolve(OUT, 'app/coverage-final.json'), isApp)
const appUnit = lines(resolve(ROOT, 'coverage/coverage-final.json'), isApp)
const apiFlow = lines(resolve(OUT, 'api/coverage-final.json'), isApi)
const apiUnit = lines(resolve(ROOT, 'backend/coverage/coverage-final.json'), isApi)
const appBoth = union(appFlow, appUnit)
const apiBoth = union(apiFlow, apiUnit)

const rows = [
  ['app (src/)', 'full flow', appFlow], ['', 'unit tests', appUnit], ['', 'together', appBoth],
  ['API (backend/src/)', 'full flow', apiFlow], ['', 'unit tests', apiUnit], ['', 'together', apiBoth],
]
console.log('\nLine coverage')
for (const [area, by, m] of rows) console.log(`  ${area.padEnd(20)} ${by.padEnd(11)} ${m.size ? fmt(pct(m)) : '—  (no data)'}`)

const top = Number(process.env.TOP) || 25
const least = [...appBoth, ...apiBoth]
  .map(([f, { all, ran }]) => ({ f: relative(ROOT, f), missed: [...all].filter((l) => !ran.has(l)).length, p: all.size ? (100 * [...ran].filter((l) => all.has(l)).length) / all.size : 100 }))
  .filter((x) => x.missed > 0).sort((a, b) => b.missed - a.missed).slice(0, top)
console.log(`\nMost lines not run by either (top ${top})`)
const both = new Map([...appBoth, ...apiBoth])
const ranges = (ls) => ls.sort((a, b) => a - b).reduce((r, l) => { const last = r.at(-1); if (last && l === last[1] + 1) last[1] = l; else r.push([l, l]); return r }, []).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(' ')
for (const x of least) {
  console.log(`  ${String(x.missed).padStart(5)} lines  ${x.p.toFixed(0).padStart(3)}%  ${x.f}`)
  // LINES=1: which lines, to write the missing tests.
  if (process.env.LINES === '1') { const { all, ran } = both.get(resolve(ROOT, x.f)); console.log('         ' + ranges([...all].filter((l) => !ran.has(l)))) }
}

// ── Branches: each side of an if, ?:, && / ||, and each default argument ──
// The unit tests (istanbul via vitest) and monocart name the same branch differently and
// start it at a different column (the `if` keyword vs its condition), so a branch is
// matched by its line, its kind and its place among that line's branches of that kind.
// It is counted as the unit tests describe it, and ran if either side ran it.
const KIND = { 'cond-expr': '?:', ConditionalExpression: '?:', 'binary-expr': '&&', LogicalExpression: '&&', if: 'if', IfStatement: 'if', 'default-arg': '=', AssignmentPattern: '=', switch: 'sw', SwitchStatement: 'sw' }
/** Per file: its branches as [key, hits per path] (key = line, kind, place in the line). */
function branches(file, keep) {
  const out = new Map()
  if (!existsSync(file)) return out
  for (const [f, cov] of Object.entries(JSON.parse(readFileSync(file, 'utf8')))) {
    const abs = resolve(cov.path || f)
    if (!keep(abs)) continue
    const list = Object.entries(cov.branchMap).map(([id, b]) => {
      const at = b.locations?.[0]?.start?.line != null ? b.locations[0].start : b.loc.start
      return { line: at.line, col: at.column ?? 0, kind: KIND[b.type] || b.type, hits: cov.b[id] || [] }
    }).sort((x, y) => x.line - y.line || x.col - y.col)
    const seen = new Map()
    out.set(abs, new Map(list.map((b) => {
      const k = `${b.line}|${b.kind}`
      const n = seen.get(k) || 0
      seen.set(k, n + 1)
      return [`${k}|${n}`, b.hits]
    })))
  }
  return out
}
/** Paths of branches, and those taken, in the unit tests' terms (the flow's own when only it measured the file). */
function branchUnion(unit, flow) {
  const out = new Map()
  for (const f of new Set([...unit.keys(), ...flow.keys()])) {
    const u = unit.get(f), fl = flow.get(f)
    const base = u || fl
    let all = 0, ran = 0
    const missed = []
    for (const [k, hits] of base) {
      const other = u && fl ? fl.get(k) : null
      // missed: "line kind:path", e.g. "27 if:1" is the else of the if on line 27.
      hits.forEach((h, i) => { all++; if (h > 0 || (other?.[i] ?? 0) > 0) ran++; else missed.push(`${k.split('|')[0]} ${k.split('|')[1]}:${i}`) })
    }
    out.set(f, { all, ran, missed })
  }
  return out
}
const bpct = (m) => { let a = 0, r = 0; for (const x of m.values()) { a += x.all; r += x.ran } return { lines: a, ran: r, pct: a ? (100 * r) / a : 0 } }
const bOnly = (m) => new Map([...m].map(([f, b]) => { let all = 0, ran = 0; for (const hits of b.values()) for (const h of hits) { all++; if (h > 0) ran++ } return [f, { all, ran }] }))
const appB = [branches(resolve(ROOT, 'coverage/coverage-final.json'), isApp), branches(resolve(OUT, 'app/coverage-final.json'), isApp)]
const apiB = [branches(resolve(ROOT, 'backend/coverage/coverage-final.json'), isApi), branches(resolve(OUT, 'api/coverage-final.json'), isApi)]
const appBBoth = branchUnion(...appB), apiBBoth = branchUnion(...apiB)
const brows = [
  ['app (src/)', 'full flow', bOnly(appB[1])], ['', 'unit tests', bOnly(appB[0])], ['', 'together', appBBoth],
  ['API (backend/src/)', 'full flow', bOnly(apiB[1])], ['', 'unit tests', bOnly(apiB[0])], ['', 'together', apiBBoth],
]
const bfmt = (x) => `${x.pct.toFixed(1).padStart(5)}%  (${x.ran} of ${x.lines} paths)`
console.log('\nBranch coverage (each path of each if, ?:, && / ||, default argument)')
for (const [area, by, m] of brows) console.log(`  ${area.padEnd(20)} ${by.padEnd(11)} ${m.size ? bfmt(bpct(m)) : '—  (no data)'}`)
const bleast = [...appBBoth, ...apiBBoth].map(([f, x]) => ({ f: relative(ROOT, f), ...x })).filter((x) => x.all > x.ran)
  .sort((a, b) => (b.all - b.ran) - (a.all - a.ran)).slice(0, top)
console.log(`\nMost branch paths not taken by either (top ${top})`)
for (const x of bleast) {
  console.log(`  ${String(x.all - x.ran).padStart(5)} paths  ${((100 * x.ran) / x.all).toFixed(0).padStart(3)}%  ${x.f}`)
  if (process.env.LINES === '1') console.log('         ' + x.missed.join(', '))
}

writeFileSync(resolve(OUT, 'summary.json'), JSON.stringify({
  lines: Object.fromEntries(rows.map(([a, b, m], i) => [`${a || rows[i - (i % 3)][0]} · ${b}`, pct(m)])),
  branches: Object.fromEntries(brows.map(([a, b, m], i) => [`${a || brows[i - (i % 3)][0]} · ${b}`, bpct(m)])),
}, null, 2))
