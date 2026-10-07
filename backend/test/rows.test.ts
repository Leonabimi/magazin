// rows.test.ts — the generated row types must match schema.sql and the real DB.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, test, expect } from 'vitest'
import { generate, OUT } from '../scripts/gen-row-types.ts'
import { db } from '../src/db.ts'

const SCHEMA = fileURLToPath(new URL('../src/schema.sql', import.meta.url))
const generated = readFileSync(OUT, 'utf8')

describe('generated row types (src/rows.gen.ts)', () => {
  test('are up to date with schema.sql — run `npm run gen:rows` if this fails', () => {
    expect(generated).toBe(generate(readFileSync(SCHEMA, 'utf8')))
  })

  test('list exactly the columns SQLite reports for every table', () => {
    const tables = db.prepare<[], { name: string }>(
      `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    ).all().map((t) => t.name)
    for (const table of tables) {
      const body = new RegExp(`/\\*\\* Row of \`${table}\`\\. \\*/\\nexport interface \\w+ \\{\\n([\\s\\S]*?)\\n\\}`).exec(generated)
      expect(body, `no interface generated for table ${table}`).not.toBeNull()
      const typed = body![1].split('\n').map((l) => l.trim().split(':')[0])
      const actual = db.prepare<[], { name: string }>(`PRAGMA table_info("${table}")`).all().map((c) => c.name)
      expect(typed, `columns of ${table}`).toEqual(actual)
    }
  })
})
