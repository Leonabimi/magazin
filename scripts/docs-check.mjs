// docs-check.mjs — keeps the docs true to the code, so people and AI agents
// can trust them. Fails (exit 1) when:
//   1. a source file doesn't start with a "// <its name> — …" header comment
//   2. a source file isn't listed in src/README.md or backend/README.md
//   3. a relative link in a Markdown file points at a file that doesn't exist
//   4. an agent skill (.claude/skills/<name>/SKILL.md) lacks its name/description,
//      isn't listed in CLAUDE.md, or names a repo path, `scripts/mz.mjs`
//      command or npm script that doesn't exist — so skills can't go stale
//   5. scripts/mz.mjs stops finding what the skills rely on (routes, client
//      methods, tables, grants, definitions) — e.g. after a change in how routes are written
//
//   node scripts/docs-check.mjs        (CI runs it)
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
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

// 4: agent skills
const SKILLS = join(ROOT, '.claude/skills')
const skills = existsSync(SKILLS) ? readdirSync(SKILLS).filter((d) => existsSync(join(SKILLS, d, 'SKILL.md'))) : []
const claudeMd = readFileSync(join(ROOT, 'CLAUDE.md'), 'utf8')
const mzCommands = new Set([...readFileSync(join(ROOT, 'scripts/mz.mjs'), 'utf8').matchAll(/^\/\/ {3}node scripts\/mz\.mjs ([\w-]+)/gm)].map((m) => m[1]))
const scriptsOf = (dir) => Object.keys(JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8')).scripts || {})
const npmScripts = new Set(['', 'backend', 'e2e'].flatMap(scriptsOf))
for (const name of skills) {
  const file = join(SKILLS, name, 'SKILL.md')
  const text = readFileSync(file, 'utf8')
  const front = text.match(/^---\n([\s\S]*?)\n---\n/)
  const field = (k) => front?.[1].match(new RegExp(`^${k}: (.+)$`, 'm'))?.[1].trim()
  if (field('name') !== name) problems.push(`${rel(file)}: frontmatter "name: ${name}" missing or different`)
  const desc = field('description') || ''
  if (desc.length < 40 || desc.length > 1024) problems.push(`${rel(file)}: description must be 40–1024 characters (has ${desc.length})`)
  if (!claudeMd.includes(`\`${name}\``)) problems.push(`${rel(file)}: not listed in CLAUDE.md's skills table`)
  // Repo paths in `code`: a relative path with a slash and no placeholders. Generated
  // folders (report/, data/, coverage) and home/absolute paths are skipped.
  for (const [, tok] of text.matchAll(/`([^`\s]+)`/g)) {
    const path = tok.replace(/[:#].*$/, '').replace(/[),.]+$/, '')
    if (!path.includes('/') || /[<>{}$*~…|]|^\/|^https?|^\.\.?\//.test(path) || /(^|\/)(report|data|coverage|node_modules)\//.test(path)) continue
    if (!/\.[a-z]{1,5}$|\/$/.test(path)) continue
    // Skills shorten paths the way people say them: routes/x.ts, screens/x.tsx, test/x.test.ts.
    if (!['', 'backend', 'backend/src', 'src', 'src/prototype', 'e2e'].some((base) => existsSync(join(ROOT, base, path)))) problems.push(`${rel(file)}: names \`${tok}\`, which doesn't exist`)
  }
  for (const [, c] of text.matchAll(/scripts\/mz\.mjs ([\w-]+)/g)) if (!mzCommands.has(c)) problems.push(`${rel(file)}: unknown command "mz.mjs ${c}"`)
  for (const [, sc] of text.matchAll(/npm run ([\w:-]+)/g)) if (!npmScripts.has(sc)) problems.push(`${rel(file)}: no npm script "${sc}" in package.json, backend/ or e2e/`)
}

// 5: the lookups agents use instead of reading whole files
const mz = (...a) => { try { return execFileSync(process.execPath, [join(ROOT, 'scripts/mz.mjs'), ...a], { encoding: 'utf8' }) } catch (e) { return String(e.stdout || '') } }
const lineCount = (out) => out.split('\n').filter(Boolean).length
const expectations = [
  ['routes', mz('routes'), (o) => lineCount(o) >= 50 && /POST\s+\/orders\s+requirePerm\('ord\.create'\)\s+shop\s/.test(o)],
  ['api', mz('api'), (o) => lineCount(o) >= 50 && /placeOrder\(/.test(o)],
  ['tables', mz('tables'), (o) => lineCount(o) >= 20],
  ['table orders', mz('table', 'orders'), (o) => /CREATE TABLE IF NOT EXISTS orders/.test(o)],
  ['perm ord.view', mz('perm', 'ord.view'), (o) => /granted to: .*client/.test(o)],
  ['find linePriceFor', mz('find', 'linePriceFor'), (o) => lineCount(o) >= 2],
  ['tests cash', mz('tests', 'cash'), (o) => /vitest run/.test(o)],
  ['i18n Cancel', mz('i18n', '"Cancel"'), (o) => /Anulo/.test(o)],
]
for (const [name, out, ok] of expectations) if (!ok(out)) problems.push(`scripts/mz.mjs ${name}: no longer finds what it should (got ${lineCount(out)} lines)`)

if (problems.length) {
  console.log(problems.join('\n'))
  console.log(`\n${problems.length} problem(s). Fix the header, add the file to its README map, fix the link, or fix the skill.`)
  process.exit(1)
}
console.log(`docs OK: ${sources.length} source files with headers and map entries, ${docs.length} Markdown files with working links, ${skills.length} agent skills, mz.mjs lookups working`)
