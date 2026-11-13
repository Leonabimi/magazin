// flow/coverage.js — code coverage of the full-flow run (FLOW_COVERAGE=1,
// `npm run flow:coverage`): what the app's code in the browser (Chromium's
// V8 coverage, mapped back to src/ through Vite's source maps) and the API's
// code (NODE_V8_COVERAGE) actually ran. coverage-report.mjs turns both into
// istanbul JSON and adds the unit tests' coverage.
import { readdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import MCR from 'monocart-coverage-reports'

export const COVERAGE = process.env.FLOW_COVERAGE === '1'
export const ROOT = resolve(import.meta.dirname, '../..')
export const OUT = resolve(import.meta.dirname, '../report/flow/coverage')
export const API_V8 = resolve(OUT, 'api-v8')

/** Vite's source maps name each module by its file name only; every name in src/ is unique. */
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((d) => d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)])
let byName = null
const fileOf = (p) => {
  byName ??= new Map(walk(resolve(ROOT, 'src')).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => [basename(f), f]))
  return byName.get(basename(p))
}

/** The app's own files, as absolute paths (the unit tests' coverage uses the same). */
export const appOptions = () => ({
  name: 'Magazin app (full flow)',
  outputDir: resolve(OUT, 'app'),
  reports: [['json', { file: 'coverage-final.json' }], 'console-summary'],
  cleanCache: false,
  logging: 'error',
  entryFilter: (entry) => /\/src\//.test(entry.url) && !entry.url.includes('/node_modules/') && !/\.css(\?|$)/.test(entry.url),
  sourceFilter: (sourcePath) => !!fileOf(sourcePath),
  sourcePath: (p) => fileOf(p) || p,
})

let mcr = null
/** Adds one page's coverage (Chromium only); kept on disk until the report. */
export async function addBrowserCoverage(entries) {
  if (!entries?.length) return
  mcr ??= MCR(appOptions())
  await mcr.add(entries)
}
