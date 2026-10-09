// order-parse.ts — turns an order a shop sent by WhatsApp, Viber, SMS or email
// into order lines. Shops in Kosovo write orders like
//
//   Përshëndetje, për nesër:
//   20 arka peja
//   uje rugove 0.5 x 10, 5 coca cola
//   dy raki
//   Faleminderit!
//
// Each line (or comma / "dhe" / "and" separated part) is read as a quantity
// plus words that name a product. Products are matched by their words —
// ignoring case, accents and small typos ("rugova" finds "Rugove") — with a
// volume in the text ("0.5", "1,5L", "33cl") preferring the product of that
// size. Greetings and anything else that names no product are skipped.
// Nothing is guessed silently: every line carries a confidence and the
// runner-up products, and the screen asks a person to confirm.

export interface ParseProduct { id: string; sku: string; name: string; brand?: string; volume?: string; cat?: string }
export interface ParsedLine<P extends ParseProduct = ParseProduct> {
  /** The text this line came from. */
  raw: string
  qty: number
  product: P | null
  /** high: one clear match; low: a guess worth checking; none: nothing matched. */
  confidence: 'high' | 'low' | 'none'
  /** Next-best products, for a one-tap fix. */
  alternatives: P[]
}

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

const NUMBER_WORDS: Record<string, number> = {
  // Albanian (with and without ë, plus the Gheg "nji")
  nje: 1, nji: 1, dy: 2, tre: 3, kater: 4, pese: 5, gjashte: 6, shtate: 7, tete: 8, nente: 9, dhjete: 10,
  njembedhjete: 11, dymbedhjete: 12, pesembedhjete: 15, njezet: 20, tridhjete: 30, dyzet: 40, pesedhjete: 50,
  // English
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, dozen: 12,
  // Serbian (Latin, accents folded; not "pet" = 5, which is also PET bottles)
  jedan: 1, jedna: 1, jedno: 1, dva: 2, dve: 2, tri: 3, cetiri: 4, sest: 6, sedam: 7, osam: 8, devet: 9, deset: 10,
  dvanaest: 12, petnaest: 15, dvadeset: 20, trideset: 30, cetrdeset: 40, pedeset: 50,
}
/** Words that say "how" rather than "what": packaging, filler, greetings. */
const NOISE = new Set([
  'x', 'arka', 'arke', 'arkat', 'kuti', 'kutia', 'pako', 'paketa', 'cope', 'cp', 'cop', 'pcs', 'pc', 'copa',
  'case', 'cases', 'box', 'boxes', 'crate', 'crates', 'pack', 'packs', 'bottle', 'bottles', 'shishe', 'shishet', 'pieces', 'piece',
  'me', 'nga', 'per', 'te', 'e', 'i', 'se', 'edhe', 'dhe', 'and', 'of', 'the', 'a', 'pls', 'please', 'ju', 'lutem', 'na', 'sjellni', 'dergoni',
  'sot', 'neser', 'today', 'tomorrow', 'order', 'porosi', 'porosia', 'mire', 'ok',
  // Serbian
  'gajba', 'gajbe', 'gajbi', 'kutija', 'kutije', 'paket', 'paketa', 'kom', 'komad', 'komada', 'flasa', 'flase', 'flasu',
  'za', 'sa', 'od', 'molim', 'vas', 'danas', 'sutra', 'porudzbina', 'narudzba', 'posaljite',
])
const GREETING = /^(pershendetje|pershendet|tung|tungjatjeta|mirdita|miredita|mirmengjes|miremengjes|hello|hi|hey|faleminderit|flm|rrofsh|thanks|thank you|ju faleminderit|kalofshi mire|good morning|zdravo|pozdrav|dobar dan|dobro jutro|hvala|hvala vam)\b/

/** "0.5", "0,5l", "1.5L", "33cl", "500ml" → litres; null when the token is not a volume. */
function volumeOf(token: string): number | null {
  const m = /^(\d+(?:[.,]\d+)?)(l|lt|cl|ml)?$/.exec(token)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  const unit = m[2]
  if (unit === 'cl') return n / 100
  if (unit === 'ml') return n / 1000
  if (unit === 'l' || unit === 'lt') return n
  // A bare decimal under 3 is a bottle size; a bare integer is a quantity.
  return m[1].match(/[.,]/) && n < 3 ? n : null
}

const tokenize = (s: string) => fold(s).replace(/[×*]/g, ' x ').replace(/(\d)\s*x\b/g, '$1 x').replace(/\bx\s*(\d)/g, 'x $1')
  .replace(/[^\p{L}\p{N}.,]+/gu, ' ').replace(/(?<!\d)[.,]|[.,](?!\d)/g, ' ').split(/\s+/).filter(Boolean)

/** Edit distance, stopping early once it exceeds `max`. */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let best = i
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      best = Math.min(best, cur[j])
    }
    if (best > max) return false
    prev = cur
  }
  return prev[b.length] <= max
}

/** How well one typed word names one product word: 1 exact, less for prefixes and typos. */
function wordScore(typed: string, word: string): number {
  if (typed === word) return 1
  if (typed.length >= 3 && word.startsWith(typed)) return 0.85
  if (word.length >= 4 && typed.startsWith(word)) return 0.8
  if (typed.length >= 4 && word.length >= 4 && within(typed, word, typed.length >= 7 ? 2 : 1)) return 0.75
  return 0
}

interface Indexed<P> { p: P; words: string[]; volume: number | null }

function index<P extends ParseProduct>(products: P[]): Indexed<P>[] {
  return products.map((p) => {
    const words = [...new Set(tokenize(`${p.name} ${p.brand || ''} ${p.sku}`).filter((w) => !volumeOf(w) && !/^\d+$/.test(w) && !NOISE.has(w)))]
    const vol = p.volume ? volumeOf(fold(p.volume).replace(/\s/g, '')) : null
    return { p, words, volume: vol ?? (tokenize(p.name).map(volumeOf).find((v) => v != null) ?? null) }
  })
}

function scoreProduct<P>(words: string[], volume: number | null, ix: Indexed<P>): number {
  if (!words.length) return 0
  let total = 0
  for (const w of words) total += Math.max(0, ...ix.words.map((pw) => wordScore(w, pw)))
  let s = total / words.length
  // Prefer the product the typed words cover most of ("peja" alone → the plain Peja, not "Peja Dark").
  s += 0.05 * (Math.min(words.length, ix.words.length) / ix.words.length)
  if (volume != null && ix.volume != null) s += Math.abs(volume - ix.volume) < 0.001 ? 0.25 : -0.2
  return s
}

/** Split a message into the parts that may each be one order line. */
export function splitMessage(text: string): string[] {
  return text.split(/\r?\n|;|,(?!\d)|\s+(?:dhe|edhe|and|&|\+)\s+/i).map((s) => s.trim()).filter(Boolean)
}

/** Read one part: its quantity and the words left to match a product with. */
function readPart(part: string): { qty: number | null; words: string[]; volume: number | null } {
  const tokens = tokenize(part)
  let qty: number | null = null
  let volume: number | null = null
  const words: string[] = []
  tokens.forEach((tok) => {
    const v = volumeOf(tok)
    if (v != null) { volume = v; return }
    if (/^\d+$/.test(tok)) {
      const n = Number(tok)
      // "× 20" inside a product name is a pack size, not the quantity, when a quantity came first.
      if (qty == null && n > 0 && n < 10000) qty = n
      return
    }
    if (NUMBER_WORDS[tok] != null && qty == null) { qty = NUMBER_WORDS[tok]; return }
    if (NOISE.has(tok) || tok.length < 2) return
    words.push(tok)
  })
  return { qty, words, volume }
}

export function parseOrderMessage<P extends ParseProduct>(text: string, products: P[]): ParsedLine<P>[] {
  const ix = index(products)
  const out: ParsedLine<P>[] = []
  for (const raw of splitMessage(text)) {
    if (GREETING.test(fold(raw)) && !/\d/.test(raw)) continue
    const { qty, words, volume } = readPart(raw)
    if (!words.length) continue
    const ranked = ix.map((x) => ({ p: x.p, s: scoreProduct(words, volume, x) })).filter((x) => x.s > 0.3).sort((a, b) => b.s - a.s)
    const best = ranked[0]
    // A part with no number and a weak match is chatter ("call me when you leave").
    if (!best || (qty == null && best.s < 0.7)) {
      if (qty != null) out.push({ raw, qty, product: null, confidence: 'none', alternatives: ranked.slice(0, 3).map((x) => x.p) })
      continue
    }
    const margin = best.s - (ranked[1]?.s ?? 0)
    const confidence = best.s >= 0.75 && margin >= 0.08 ? 'high' : 'low'
    out.push({ raw, qty: qty ?? 1, product: best.p, confidence, alternatives: ranked.slice(1, 4).map((x) => x.p) })
  }
  return out
}

/** A business named in the message ("Market Liria, porosia: …"), if exactly one is. */
export function findBusiness<B extends { id: string; name: string }>(text: string, businesses: B[]): B | null {
  const hay = ` ${tokenize(text).join(' ')} `
  const hits = businesses.filter((b) => {
    const words = tokenize(b.name.replace(/^\s*\[[^\]]*\]\s*/, '')).filter((w) => w.length >= 3 && !['market', 'kafe', 'bar', 'restorant', 'hotel', 'mini'].includes(w))
    return words.length > 0 && words.every((w) => hay.includes(` ${w} `))
  })
  return hits.length === 1 ? hits[0] : null
}
