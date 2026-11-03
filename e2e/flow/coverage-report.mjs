// flow/coverage-report.mjs — after a run with FLOW_COVERAGE=1 (npm run flow:coverage):
// how much of the app's code (src/, in the browser) and of the API's code
// (backend/src/) the full flow ran, then the same together with the unit
// tests, when their istanbul JSON is there (npm run test:coverage --
// --coverage.reporter=json, in the repo and in backend/). Line coverage,
// counted per source line, so the two tools' numbers can be added up. The
// files the unit tests leave out of their own coverage (i18n-sq.ts, main.tsx,
// the hand-run scripts) are left out here too.
//
//   node flow/coverage-report.mjs          tables, and the least-covered files
//   TOP=40 node flow/coverage-report.mjs   more of them
//   LINES=1 node flow/coverage-report.mjs  with the numbers of the lines not run
import MCR from 'monocart-coverage-reports'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { mergeProcessCovs } from '@bcoe/v8-coverage'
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
const api = MCR({
  name: 'Magazin API (full flow)', outputDir: resolve(OUT, 'api'), logging: 'error',
  reports: [['json', { file: 'coverage-final.json' }], 'console-summary'],
  entryFilter: (e) => e.url.includes('/backend/src/') && !e.url.includes('node_modules'),
  sourceFilter: (p) => p.includes('backend/src/') && !SCRIPTS.test(p),
  sourcePath: (p) => resolve(ROOT, p.replace(/^.*?(?=backend\/src\/)/, '')),
})
if (existsSync(API_V8)) {
  // The server and the scripts the specs run (backup, the standing-order runner) are separate
  // processes. V8 leaves out a block that ran as often as its function, so one process's data
  // can lack a block another has at 0: merge them into one the way c8 does before the report.
  const merged = resolve(OUT, 'api-v8-merged')
  rmSync(merged, { recursive: true, force: true })
  mkdirSync(merged, { recursive: true })
  const processes = readdirSync(API_V8).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(resolve(API_V8, f), 'utf8')))
  const result = mergeProcessCovs(processes).result
  writeFileSync(resolve(merged, 'coverage-merged.json'), JSON.stringify({ result }))
  await api.addFromDir(merged)
  await api.generate()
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

writeFileSync(resolve(OUT, 'summary.json'), JSON.stringify(Object.fromEntries(rows.map(([a, b, m], i) => [`${a || rows[i - (i % 3)][0]} · ${b}`, pct(m)])), null, 2))
