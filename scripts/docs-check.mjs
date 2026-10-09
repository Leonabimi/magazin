// docs-check.mjs — keeps the docs true to the code, so people and AI agents
// can trust them. Fails (exit 1) when:
//   1. a source file doesn't start with a "// <its name> — …" header comment
//   2. a source file isn't listed in src/README.md or backend/README.md
//   3. a relative link in a Markdown file points at a file that doesn't exist
//
//   node scripts/docs-check.mjs        (CI runs it)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []
const walk = (dir, keep) => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f)
  if (['node_modules', 'dist', 'coverage', 'android', 'ios', 'report', 'web', 'release', 'test-results'].includes(f)) return []
  return statSync(p).isDirectory() ? walk(p, keep) : keep(p) ? [p] : []
})
const rel = (p) => relative(ROOT, p)

// 1 + 2: headers and file maps
const sources = [
  ...walk(join(ROOT, 'src'), (p) => /\.(ts|tsx)$/.test(p) && !/\.test\.tsx?$/.test(p) && !p.endsWith('.d.ts')),
  ...walk(join(ROOT, 'backend/src'), (p) => p.endsWith('.ts')),
]
const maps = { src: readFileSync(join(ROOT, 'src/README.md'), 'utf8'), backend: readFileSync(join(ROOT, 'backend/README.md'), 'utf8') }
for (const file of sources) {
  const name = basename(file)
  const first = readFileSync(file, 'utf8').split('\n').find((l) => l.trim()) || ''
  if (!new RegExp(`^// (\\S+/)?${name.replace('.', '\\.')}\\b`).test(first))
    problems.push(`${rel(file)}: first line should be "// ${name} — what it is" (found: ${first.slice(0, 60) || 'nothing'})`)
  const map = rel(file).startsWith('backend/') ? maps.backend : maps.src
  if (!map.includes(name)) problems.push(`${rel(file)}: not listed in ${rel(file).startsWith('backend/') ? 'backend' : 'src'}/README.md`)
}

// 3: Markdown links
const docs = [...walk(ROOT, (p) => p.endsWith('.md') && !p.includes('/e2e/report/'))]
for (const doc of docs) {
  const text = readFileSync(doc, 'utf8').replace(/```[\s\S]*?```/g, '')
  for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue
    const path = decodeURIComponent(target.split('#')[0])
    if (!path) continue
    if (!existsSync(resolve(dirname(doc), path))) problems.push(`${rel(doc)}: broken link → ${target}`)
  }
}

if (problems.length) {
  console.log(problems.join('\n'))
  console.log(`\n${problems.length} problem(s). Fix the header, add the file to its README map, or fix the link.`)
  process.exit(1)
}
console.log(`docs OK: ${sources.length} source files with headers and map entries, ${docs.length} Markdown files with working links`)
