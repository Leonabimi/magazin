// i18n-check.mjs — lists the English texts passed to t() / tn() that have no
// entry in a language dictionary (src/i18n-sq.ts Albanian, src/i18n-sr.ts
// Serbian), so they would show in English.
//   node scripts/i18n-check.mjs          → prints missing keys, exits 1 if any
//   node scripts/i18n-check.mjs --json   → the missing keys as JSON ({ lang, text })
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('../src/', import.meta.url).pathname
const files = []
const walk = (d) => readdirSync(d).forEach(f => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(f) && files.push(p) })
walk(root)

// A JS string literal: "…", '…' or `…` without ${}.
const STR = String.raw`("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\`[^\`$]*\`)`
const unq = (s) => JSON.parse('"' + s.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"').replace(/\\\\"/g, '\\"') + '"')
const keys = new Map()
for (const f of files) {
  if (/i18n-\w+\.ts$/.test(f) || /\.test\.tsx?$/.test(f)) continue   // tests use made-up text on purpose
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|tr)\(\s*` + STR, 'g'))) keys.set(unq(m[1]), f)
  for (const m of src.matchAll(new RegExp(String.raw`\btn\([^,]+,\s*` + STR + String.raw`\s*,\s*` + STR, 'g'))) { keys.set(unq(m[1]), f); keys.set(unq(m[2]), f) }
}
const DICTS = { 'i18n-sq.ts': 'Albanian', 'i18n-sr.ts': 'Serbian' }
const missing = []
for (const [file, name] of Object.entries(DICTS)) {
  const dict = readFileSync(join(root, file), 'utf8')
  const have = new Set([...dict.matchAll(new RegExp(String.raw`^\s*` + STR + String.raw`\s*:`, 'gm'))].map(m => unq(m[1])))
  for (const [k, f] of keys) if (!have.has(k)) missing.push({ k, f, name })
}
if (process.argv.includes('--json')) console.log(JSON.stringify(missing.map(m => ({ lang: m.name, text: m.k })), null, 1))
else {
  for (const m of missing) console.log(`${m.f.replace(root, 'src/')} [${m.name}]: ${m.k}`)
  console.log(`\n${keys.size} texts; ` + Object.values(DICTS).map(n => `${missing.filter(m => m.name === n).length} without ${n}`).join(', '))
}
process.exit(missing.length ? 1 : 0)
