// csv.test.ts — reading catalog spreadsheets the way Excel and Sheets save them.
import { describe, expect, test } from 'vitest'
import { parseCsv, rowsByHeader } from './csv.ts'

describe('parseCsv', () => {
  test('detects ";" (Excel in Europe), "," and tab', () => {
    expect(parseCsv('a;b\n1;2')).toEqual([['a', 'b'], ['1', '2']])
    expect(parseCsv('a,b\n1,2')).toEqual([['a', 'b'], ['1', '2']])
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']])
  })
  test('quotes: separators, doubled quotes and line breaks inside a field', () => {
    expect(parseCsv('name,note\n"Peja, 0.5L","say ""hi""\nthen go"')).toEqual([['name', 'note'], ['Peja, 0.5L', 'say "hi"\nthen go']])
  })
  test('BOM, CRLF and blank lines', () => {
    expect(parseCsv('﻿a;b\r\n1;2\r\n\r\n;\r\n')).toEqual([['a', 'b'], ['1', '2']])
  })
})

describe('rowsByHeader', () => {
  const aliases = { sku: ['SKU', 'Código'], name: ['Name', 'Emri', 'Nombre'], price: ['Price', 'Çmimi'] }
  test('matches headers ignoring case, accents and punctuation; reports what it found', () => {
    const { records, found } = rowsByHeader([['  sku ', 'EMRI', 'Other'], ['BIR-001', ' Peja ', 'x']], aliases)
    expect(found.sort()).toEqual(['name', 'sku'])
    expect(records).toEqual([{ sku: 'BIR-001', name: 'Peja' }])
  })
  test('accented header spellings ("Çmimi") and short rows', () => {
    const { records } = rowsByHeader([['Codigo', 'Cmimi'], ['A-1']], aliases)
    expect(records).toEqual([{ sku: 'A-1', price: '' }])
  })
  test('empty input', () => {
    expect(rowsByHeader([], aliases)).toEqual({ records: [], found: [] })
  })
})
