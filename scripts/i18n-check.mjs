// i18n-check.mjs — lists the English texts passed to t() / tn() that have no
// Albanian entry in src/i18n-sq.ts (they would show in English).
//   node scripts/i18n-check.mjs          → prints missing keys, exits 1 if any
//   node scripts/i18n-check.mjs --json   → the missing keys as a JSON array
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
  if (f.endsWith('i18n-sq.ts') || /\.test\.tsx?$/.test(f)) continue   // tests use made-up text on purpose
  const src = readFileSync(f, 'utf8')
  for (const m of src.matchAll(new RegExp(String.raw`\b(?:t|tr)\(\s*` + STR, 'g'))) keys.set(unq(m[1]), f)
  for (const m of src.matchAll(new RegExp(String.raw`\btn\([^,]+,\s*` + STR + String.raw`\s*,\s*` + STR, 'g'))) { keys.set(unq(m[1]), f); keys.set(unq(m[2]), f) }
}
const dict = readFileSync(join(root, 'i18n-sq.ts'), 'utf8')
const have = new Set([...dict.matchAll(new RegExp(String.raw`^\s*` + STR + String.raw`\s*:`, 'gm'))].map(m => unq(m[1])))
const missing = [...keys].filter(([k]) => !have.has(k))
if (process.argv.includes('--json')) console.log(JSON.stringify(missing.map(([k]) => k), null, 1))
else {
  for (const [k, f] of missing) console.log(`${f.replace(root, 'src/')}: ${k}`)
  console.log(`\n${keys.size} texts, ${missing.length} without Albanian`)
}
process.exit(missing.length ? 1 : 0)
