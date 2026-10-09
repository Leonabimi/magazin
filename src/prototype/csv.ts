// csv.ts — reads a spreadsheet export (CSV) into rows keyed by column name.
// Handles what Excel and Google Sheets actually produce: a UTF-8 BOM, ";" as
// the separator (Excel in Spain) or "," or tab, quoted fields with commas,
// doubled quotes and line breaks inside them, and CRLF line ends.

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const firstLine = src.slice(0, src.search(/\r?\n|$/))
  const counts = [';', ',', '\t'].map(d => [d, firstLine.split(d).length] as const)
  const delim = counts.sort((a, b) => b[1] - a[1])[0][0]
  const rows: string[][] = []
  let row: string[] = [], field = '', quoted = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { field += '"'; i++ }
      else if (c === '"') quoted = false
      else field += c
    } else if (c === '"' && field === '') quoted = true
    else if (c === delim) { row.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field); field = ''
      if (row.some(f => f.trim() !== '')) rows.push(row)
      row = []
    } else field += c
  }
  row.push(field)
  if (row.some(f => f.trim() !== '')) rows.push(row)
  return rows
}

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Turns parsed rows into objects using the first row as headers. `aliases`
 * maps each field to the header spellings it accepts (compared without case,
 * accents, spaces or punctuation). Returns the fields that were found too.
 */
export function rowsByHeader<K extends string>(rows: string[][], aliases: Record<K, string[]>): { records: Record<K, string>[]; found: K[] } {
  const [head = [], ...body] = rows
  const col = new Map<K, number>()
  head.forEach((h, i) => {
    const f = fold(h)
    for (const k of Object.keys(aliases) as K[]) if (!col.has(k) && aliases[k].some(a => fold(a) === f)) col.set(k, i)
  })
  const records = body.map(r => Object.fromEntries([...col].map(([k, i]) => [k, (r[i] ?? '').trim()])) as Record<K, string>)
  return { records, found: [...col.keys()] }
}
