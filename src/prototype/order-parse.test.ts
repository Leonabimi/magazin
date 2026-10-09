// order-parse.test.ts — reading orders that shops send as messages.
//   npm test
import { test } from 'vitest'
import assert from 'node:assert/strict'
import { findBusiness, parseOrderMessage, splitMessage } from './order-parse.ts'

// The Kosovo demo catalog (backend/src/demo-kosovo.ts), trimmed.
const P = [
  ['BIR-001', 'Birra Peja 0.5L × 20', 'Birra Peja', '0.5L'],
  ['BIR-002', 'Birra Peja kanaçe 0.5L × 24', 'Birra Peja', '0.5L'],
  ['BIR-003', 'Birra Prishtina 0.5L × 20', 'Birra Prishtina', '0.5L'],
  ['BIR-004', 'Birra Peja Dark 0.33L × 24', 'Birra Peja', '0.33L'],
  ['UJE-001', 'Ujë Rugove 0.5L × 12', 'Rugove', '0.5L'],
  ['UJE-002', 'Ujë Rugove 1.5L × 6', 'Rugove', '1.5L'],
  ['LEN-001', 'Lëng molle 1L × 12', 'Frutomania', '1L'],
  ['PIJ-001', 'Coca-Cola kanaçe 0.33L × 24', 'Coca-Cola', '0.33L'],
  ['PIJ-002', 'Fanta portokall 1.5L × 6', 'Fanta', '1.5L'],
  ['VER-001', 'Verë e kuqe Vranac 0.75L × 6', 'Stone Castle', '0.75L'],
  ['ALK-001', 'Raki rrushi 0.7L', '', '0.7L'],
].map(([sku, name, brand, volume]) => ({ id: sku, sku, name, brand, volume }))

const read = (text: string) => parseOrderMessage(text, P).map((l) => [l.qty, l.product?.sku ?? null, l.confidence])

test('a typical WhatsApp order in Albanian', () => {
  const msg = `Përshëndetje, për nesër:
20 arka peja
uje rugove 0.5 x 10, 5 coca cola
dy raki
Faleminderit!`
  assert.deepEqual(read(msg).map(([q, s]) => [q, s]), [[20, 'BIR-001'], [10, 'UJE-001'], [5, 'PIJ-001'], [2, 'ALK-001']])
})

test('the same order in Serbian (Latin)', () => {
  const msg = `Zdravo, za sutra:
20 gajbi peja
rugove 0.5 x 10, 5 komada coca cola
dve rakije
Hvala!`
  assert.deepEqual(read(msg).map(([q, s]) => [q, s]), [[20, 'BIR-001'], [10, 'UJE-001'], [5, 'PIJ-001'], [2, 'ALK-001']])
})

test('the volume picks the right size', () => {
  assert.equal(read('6 rugove 1,5L')[0][1], 'UJE-002')
  assert.equal(read('6 rugove 0.5')[0][1], 'UJE-001')
  assert.equal(read('peja dark 33cl 3')[0][1], 'BIR-004')
})

test('typos and missing accents still match', () => {
  assert.equal(String(read('10 rugova')[0][1]).slice(0, 3), 'UJE')
  assert.equal(read('4 prishtna')[0][1], 'BIR-003')
  assert.equal(read('3 vere vranac')[0][1], 'VER-001')
  assert.equal(read('2 leng molle')[0][1], 'LEN-001')
})

test('quantity before, after, or with x', () => {
  assert.equal(read('fanta x 7')[0][0], 7)
  assert.equal(read('7x fanta')[0][0], 7)
  assert.equal(read('fanta 7 cope')[0][0], 7)
  assert.equal(read('fanta')[0][0], 1)
})

test('a pack size in the text is not the quantity', () => {
  assert.deepEqual(read('3 Birra Peja 0.5L × 20')[0].slice(0, 2), [3, 'BIR-001'])
})

test('greetings and chatter are skipped; an unknown item with a number is kept to fix', () => {
  assert.deepEqual(read('Mirëdita\nme thirr kur të niseni'), [])
  const r = parseOrderMessage('5 kafe turke', P)
  assert.equal(r.length, 1)
  assert.equal(r[0].product, null)
  assert.equal(r[0].confidence, 'none')
})

test('a word shared by several products is a guess, not a certainty', () => {
  const [line] = parseOrderMessage('10 peja', P)
  assert.equal(line.product?.sku, 'BIR-001')
  assert.ok(line.alternatives.some((p) => p.sku === 'BIR-002'))
})

test('splits on new lines, commas, semicolons and "dhe"/"and" but not decimal commas', () => {
  assert.deepEqual(splitMessage('2 peja, 3 fanta; 1,5 rugove dhe 4 raki'), ['2 peja', '3 fanta', '1,5 rugove', '4 raki'])
})

test('finds the shop named in the message', () => {
  const shops = [{ id: 'a', name: 'Market Liria' }, { id: 'b', name: 'Kafe Bar Sheshi' }, { id: 'c', name: 'Market Ylli' }]
  assert.equal(findBusiness('Porosi nga Liria: 5 peja', shops)?.id, 'a')
  assert.equal(findBusiness('5 peja', shops), null)
})
