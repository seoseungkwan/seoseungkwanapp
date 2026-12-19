import type { IndexedSection } from '@/types/mediai'
import { numbersIn, sourceOf } from '../check'
import { askedItem, countUp, matchEvents, matchTimes, measuresIn, missing, nounsOf, otherCount, plainOf } from '../item'
import { findDays } from '../numbers/days'
import { amountsIn, amountsOf, isPlainAsk, ownSubject, priceAnswer, pricedExact } from '../price'
import { sentences } from '../text'
import { cellsOf, listedOf, MONEY, type Priced } from '../units'

// 계산 (specs/mediai-chat design.md 5-3절, AC-13905.1 · 13905.2 · 13905.3 · 13905.5).
// 숫자는 AI가 말하지 않는다. 셈만 있는 글은 코드가 셈하고, 메뉴얼 금액 계산은 AI가 고른 나눔을 원문 · 항목 이름 · 조건으로 다시 본 것만 쓴다.
// 금액은 원 단위 정수이고 원 미만은 버린다(plan.md §5)

/** 나눔 한 칸. shown은 근거 문장에 적힌 금액 모양 */
export type Part = { count: number; amount: number; shown: string }
/** 보일 계산. shown = '{식} = {값}', line = 메뉴얼 원문(셈만 있는 글이면 null) */
export type Calc = { shown: string; value: number; line: string | null }

const won = (n: number) => `${n.toLocaleString('en')}원`
const valueOf = (parts: readonly { count: number; amount: number }[]) => parts.reduce((n, p) => n + Math.trunc(p.count * p.amount), 0)

// ── 셈만 있는 글 ───────────────────────────────────────

const CALC_MAX = 120
const NUMBERS_MAX = 8
type Op = '+' | '-' | '×' | '÷'
type Token = { num: number; text: string } | { op: Op } | { paren: '(' | ')' }
/** 수 하나(3만5천원 · 2만 원 · 1,000 · 12), 셈 말, 괄호 */
const TOKEN = /\s*(?:(\d[\d,.]*(?:\s?[십백천만억]+(?:\s?\d[\d,.]*\s?[십백천만억]*)*)?(?:\s?원)?)|([+\-−×*xX÷/]|더하기|빼기|곱하기|나누기)|([()]))/y
const OPS: Record<string, Op> = { '+': '+', 더하기: '+', '-': '-', '−': '-', 빼기: '-', '×': '×', '*': '×', x: '×', X: '×', 곱하기: '×', '÷': '÷', '/': '÷', 나누기: '÷' }
/** 셈 뒤에 붙여도 되는 말: '12는 얼마야?' · '= ?' */
const TAIL = /\s*(?:[은는]|이면|면)?\s*=?\s*(?:얼마(?:야|예요|에요|지|냐|임|인가요?|일까요?)?)?\s*[?!.]*\s*$/

/** 글을 수 · 셈 말 · 괄호로 나눈다. 다른 말이 있거나 수 하나가 정수 하나로 읽히지 않으면 null */
function tokensOf(text: string): Token[] | null {
  const out: Token[] = []
  for (let at = 0; at < text.length; ) {
    TOKEN.lastIndex = at
    const m = TOKEN.exec(text)
    if (m === null) return null
    at = TOKEN.lastIndex
    if (m[1] !== undefined) {
      // 수 읽기는 price.ts amountsIn과 같은 뜻(check.ts numbersIn)
      const found = numbersIn(m[1])
      if (found.length !== 1 || !Number.isSafeInteger(found[0])) return null
      out.push({ num: found[0], text: m[1].trim() })
    } else if (m[2] !== undefined) out.push({ op: OPS[m[2]] })
    else out.push({ paren: m[3] === '(' ? '(' : ')' })
  }
  return out
}

/** 0으로 나눔 */
const ZERO = Symbol('zero')
/** 곱하기 · 나누기를 먼저 셈한다. 나눗셈은 원 미만을 버린다. 식이 깨졌으면 null, 0으로 나누면 ZERO */
function evaluate(tokens: readonly Token[]): number | null | typeof ZERO {
  let zero = false
  let at = 0
  const safe = (n: number) => (Number.isSafeInteger(n) ? n : null)
  const opAt = (ops: readonly Op[]) => {
    const t = tokens[at]
    return t !== undefined && 'op' in t && ops.includes(t.op) ? t.op : null
  }
  const factor = (): number | null => {
    const t = tokens[at++]
    if (t === undefined) return null
    if ('num' in t) return t.num
    if (!('paren' in t) || t.paren !== '(') return null
    const n = sum()
    const close = tokens[at++]
    return close !== undefined && 'paren' in close && close.paren === ')' ? n : null
  }
  const term = (): number | null => {
    let n = factor()
    for (let op = opAt(['×', '÷']); n !== null && op !== null; op = opAt(['×', '÷'])) {
      at++
      const m = factor()
      if (m === null) return null
      if (op === '÷' && m === 0) {
        zero = true
        return null
      }
      n = safe(op === '×' ? n * m : Math.trunc(n / m))
    }
    return n
  }
  const sum = (): number | null => {
    let n = term()
    for (let op = opAt(['+', '-']); n !== null && op !== null; op = opAt(['+', '-'])) {
      at++
      const m = term()
      if (m === null) return null
      n = safe(op === '+' ? n + m : n - m)
    }
    return n
  }
  const n = sum()
  if (zero) return ZERO
  return at === tokens.length ? n : null
}

/** 0으로 나누는 셈 글의 답(AC-13905.1) */
export const ZERO_DIVIDE = '0으로 나누는 셈은 하지 않아요.'

/** 셈만 있는 글의 수 · 셈 말과 값. 셈 글이 아니면 null */
function reckon(text: string, today: string): { tokens: Token[]; nums: { num: number; text: string }[]; value: number | null | typeof ZERO } | null {
  const plain = text.normalize('NFKC').trim()
  if (plain.length > CALC_MAX || findDays(plain, today).days !== null) return null
  const tokens = tokensOf(plain.replace(TAIL, ''))
  if (tokens === null) return null
  const nums = tokens.flatMap((t) => ('num' in t ? [t] : []))
  if (nums.length < 2 || nums.length > NUMBERS_MAX) return null
  return { tokens, nums, value: evaluate(tokens) }
}

/** 셈만 있는 글인데 0으로 나누는가. 그러면 셈하지 않고 ZERO_DIVIDE로 답한다 */
export const dividesByZero = (text: string, today: string): boolean => reckon(text, today)?.value === ZERO

/** 숫자 · 셈 말만 있는 글의 셈(AC-13905.1). 날짜로 읽히는 글(12/3 · 12.3 · 2026-12-03) · 0으로 나누기 · 다른 말이 든 글은 null */
export function plainCalc(text: string, today: string): Calc | null {
  const read = reckon(text, today)
  if (read === null || read.value === null || read.value === ZERO) return null
  const { tokens, nums, value } = read
  const formula = tokens.map((t) => ('num' in t ? t.text : 'op' in t ? ` ${t.op} ` : t.paren)).join('')
  // 원 · 만 · 천으로 적은 수가 있으면 금액이다
  const money = nums.some((t) => /원|[십백천만억]/.test(t.text))
  return { shown: `${formula} = ${money ? won(value) : value.toLocaleString('en')}`, value, line: null }
}

// ── 세는 개수 ──────────────────────────────────────────

/** 세는 단위(item.ts measuresIn이 맞춘 이름). 분 · 시간 · 개월 · 일 · 주는 길이 · 때라 개수가 아니다 */
const COUNTED = new Set(['회', '장', '부위', '개', '통', '쌍', '켤레', '명'])
/** countUp 뒤 글의 세는 개수 말과 거기 붙은 끝말(이면 · 면 · 에 · 씩 · 을 · 를 · 은 · 는 · 이랑) */
const COUNT_WORD = /(?<![\d.])\d+(?:\s?[~∼-]\s?\d+)?\s?(?:회|번(?!째)|차례|장|개(?!월)|통|부위|군데|곳|명|쌍|켤레)(?:짜리|권)?(?:이랑|이면|면|에|씩|을|를|은|는)*(?![가-힣])/g

/** 질문의 세는 개수 하나. '도수 60분 3번' → 3회. 없거나 둘 이상이거나 범위면 null */
export function countIn(question: string): { n: number; unit: string } | null {
  const found = measuresIn(question).filter((m) => COUNTED.has(m.unit))
  if (found.length !== 1) return null
  const [{ unit, from, to }] = found
  return from === to && Number.isInteger(from) && from >= 1 ? { n: from, unit } : null
}

/** 근거 줄에 바로 그 개수의 값이 적혔나(두 곳 · 10회 묶음). '6장부터' · '5장까지' 같은 범위는 아니다 */
export const pricedFor = (count: { n: number; unit: string }, lines: readonly string[]): boolean =>
  lines.some((line) => measuresIn(line).some((m) => m.unit === count.unit && m.from === count.n && m.to === count.n))

/** 개수 말과 거기 붙은 끝말을 뺀 질문. '도수 세 번이면 얼마야' → '도수 얼마야'. 개수가 하나가 아니면 그대로 */
export function withoutCount(question: string): string {
  if (countIn(question) === null) return question
  return countUp(question).replace(COUNT_WORD, ' ').replace(/\s+/g, ' ').replace(/\s+(?=[?!.,]|$)/g, '').trim()
}

// ── AI가 쓴 나눔 읽기 ───────────────────────────────────

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
/** 글로 온 답은 JSON으로 읽어 본다 */
const parsed = (raw: unknown): unknown => {
  if (typeof raw !== 'string') return raw
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}
/** AI가 적은 금액: 수(20000)나 글(2만 원). 원 단위 정수 하나가 아니면 null */
function amountOf(x: unknown): number | null {
  if (typeof x === 'number') return Number.isSafeInteger(x) && x >= 0 ? x : null
  if (typeof x !== 'string') return null
  if (/^\s*\d+\s*$/.test(x)) return amountOf(Number(x))
  const found = amountsIn(x)
  return found.length === 1 ? amountOf(found[0]) : null
}
/** { line, parts: [{ count, amount }] }. 모양이 깨졌으면 null */
function partsIn(raw: unknown): { line: string; parts: { count: number; amount: number }[] } | null {
  const got = parsed(raw)
  if (!isRecord(got) || typeof got.line !== 'string' || !Array.isArray(got.parts) || got.parts.length === 0) return null
  const parts: { count: number; amount: number }[] = []
  for (const part of got.parts as unknown[]) {
    const amount = isRecord(part) ? amountOf(part.amount) : null
    if (!isRecord(part) || typeof part.count !== 'number' || amount === null) return null
    parts.push({ count: part.count, amount })
  }
  return { line: got.line, parts }
}

// ── 나눔 검사 ①~⑤ ──────────────────────────────────────

/** 근거는 이어진 문장 1~4개, 원문 합 400자까지 */
const LINES_MAX = 4
const LINE_CHARS = 400
/** price.ts amountsIn이 금액으로 읽는 글 모양(원을 빼고 적은 130,000 · 8만도) */
const AMOUNT = new RegExp(`${MONEY.source}|\\d{1,3}(?:,\\d{3})+|\\d[\\d.]*\\s?만(?:\\s?\\d[\\d,.]*\\s?천?)?(?=이|은|을|에|\\s|$)`, 'g')

/** ① AI가 적은 근거의 원문: 고른 꼭지 한 곳 안에서 꼭지 문장 차례로 이어진 문장들. 끊김 · 다섯 문장 이상 · 두 꼭지 · 400자 넘음은 null */
function quotesOf(line: string, picked: readonly IndexedSection[]): { section: IndexedSection; quotes: string[] } | null {
  const said = sentences(line)
  if (said.length === 0 || said.length > LINES_MAX) return null
  const found = sourceOf(line, picked)
  const section = found === null ? undefined : picked.find((s) => s.id === found.id)
  if (found === null || section === undefined) return null
  const body = sentences(section.body)
  const at = found.quotes.map((q) => body.indexOf(q)).sort((a, b) => a - b)
  if (at[0] < 0 || at[at.length - 1] - at[0] + 1 !== at.length) return null
  const quotes = at.map((i) => body[i])
  return quotes.join('').length <= LINE_CHARS ? { section, quotes } : null
}

/** 금액 글 바로 앞의 범위 · 어림 표시: 8~ · 8만 원- · ~ · 8만 원에서 · 약 … */
const VAGUE_BEFORE = /(?:[\d십백천만원]\s?[~∼〜～–—-]|[~∼〜～]|원\s?에서|약|대략|최대|최소|최고|최저|평균)\s?$/
/** 금액 글 바로 뒤의 범위 · 어림 표시: 부터 · 내외 · ~ · + · -10만 원, 붙여 쓴 대 · 선 */
const VAGUE_AFTER = /^\s?(?:부터|이상|이하|미만|까지|이내|내외|안팎|전후|정도|쯤|가량|에서|[~∼〜～+]|[–—-]\s?\d)|^[대선]/
/** 그 금액이 line에 범위 · 어림 표시 없이 적힌 자리가 있나(mediai-chat-2 AC-16706.1) */
const plainlyTold = (line: string, amount: number) =>
  [...line.matchAll(AMOUNT)].some((m) => amountsIn(m[0])[0] === amount && !VAGUE_BEFORE.test(line.slice(0, m.index)) && !VAGUE_AFTER.test(line.slice(m.index + m[0].length)))

/** 그 금액이 원문에 적힌 모양(2만 원 · 100원) */
const shownIn = (line: string, amount: number) => [...line.matchAll(AMOUNT)].map(([m]) => m.trim()).find((m) => amountsIn(m)[0] === amount) ?? won(amount)
/** 표 줄(항목: … , …: …)인가 */
const isRow = (line: string) => (cellsOf(line) ?? listedOf(line)) !== null
/** 금액 글을 '0원'으로 바꾼 글. '1천 원이다'의 '원이다'를 이름 낱말로 읽지 않게 한다 */
const moneyless = (line: string) => line.replace(AMOUNT, '0원')
/** 문장의 주어(…은 · …는 앞 말) 이름 낱말. 쉼표로 나눈 마디마다 첫 주어 */
function subjectsOf(sentence: string): string[] {
  return sentence.split(/,\s*/).flatMap((clause) => {
    const words = clause.split(/\s+/)
    const end = words.findIndex((word) => ownSubject(`${word} `))
    return end < 0 ? [] : nounsOf(words.slice(0, end + 1).join(' '))
  })
}
/** 꼭지의 '값 주어': 제 주어와 금액이 함께 든 문장의 주어 낱말(엑스레이 영상 CD는 1만 원이다 → 엑스레이 · 영상 · cd) */
const valueSubjects = (body: readonly string[]) => new Set(body.filter((s) => ownSubject(s) && amountsIn(s).length > 0).flatMap(subjectsOf))

/** 이름 낱말이 모두 물은 이름 안에 있나(이름 낱말이 없으면 참) */
const within = (nouns: readonly string[], names: readonly string[]) => nouns.every((n) => missing([n], names.join(' | ')).length === 0)

/**
 * 그 금액이 가격 답(price.ts AC-13003.7)이 물은 항목 바로 그 값으로 읽는 마디 · 줄에 있나(exact만, 되묻는 close 자리는 아니다).
 * '진단서는 2만 원이고 소견서가 1만 원이다'의 1만 원 · '영문 진단서는 … 3만 원이다'의 3만 원은 진단서로 물으면 거짓이다
 */
const ownAmount = (home: string, amount: number, units: readonly Priced[]) =>
  // 표 줄은 가격 코드가 그 칸에서 읽은 값이어야 한다('(단위: 천원)' 표의 1,500은 1,500,000원이다, mediai-chat-2 AC-16706.2)
  units.some((u) => home.includes(u.quotes[0]!) && (u.row ? amountsOf(u) : amountsIn(u.quotes[0]!)).includes(amount))

/**
 * ④ 금액 줄이 물은 항목의 것인가. 표 줄 · 글 문장 안에 물은 이름이 모두 있으면 가격 답이 그 금액을 물은 항목 값으로 읽어야 한다.
 * 예외 하나(requirements 이미 정한 것 8): 제 주어가 없는 이어지는 문장은 근거 안 앞쪽에 이름이 모두 든 문장이 있고,
 * 그 사이 문장에 금액 · 값 주어가 없고, 그 문장에 물은 이름 밖의 이름 낱말이 없으면 그 항목의 값이다
 */
function named(home: string, amount: number, quotes: readonly string[], names: readonly string[], subjects: ReadonlySet<string>, units: readonly Priced[]): boolean {
  if (missing(names, home).length === 0) return ownAmount(home, amount, units)
  if (isRow(home) || ownSubject(home)) return false
  const at = quotes.indexOf(home)
  const from = quotes.slice(0, at).findLastIndex((q) => missing(names, q).length === 0)
  if (from < 0) return false
  if (quotes.slice(from + 1, at).some((q) => amountsIn(q).length > 0 || subjectsOf(q).some((w) => subjects.has(w)))) return false
  return within(nounsOf(moneyless(home)), names)
}

/** ⑤ 개수를 뺀 질문의 조건(60분 · 요일 · 나이 · 야간) · 일(재발급)이 금액 줄과 어긋나지 않고 줄이나 꼭지 제목에 적혔나. price.ts 줄 맞추기와 같은 기준 */
function fits(asked: string, home: string, title: string, year: number): boolean {
  const times = matchTimes(asked, [home, title], year)
  // 해(2025년)는 matchTimes가 본다
  const counts = askedItem(asked).counts.filter((c) => !/^20\d\d년$/.test(plainOf(c)))
  return !otherCount(asked, home) && times !== 'other' && times !== 'lacks' && matchEvents(asked, home, title) !== 'other' && missing(counts, `${home} | ${title}`).length === 0
}

/**
 * AI가 쓴 나눔({ line, parts: [{ count, amount }] })을 검사한다(AC-13905.2 ①~⑤). 지나면 원문이 든 꼭지와 그 이어진 원문 문장, 원문 금액 모양을 붙인 나눔.
 * 이 뒤의 계산 · 화면은 AI가 쓴 line이 아니라 이 원문(quotes)을 쓴다. 하나라도 어기면 null
 */
export function checkParts(raw: unknown, picked: readonly IndexedSection[], question: string, today: string): { section: IndexedSection; quotes: string[]; parts: Part[] } | null {
  const count = countIn(question)
  const got = partsIn(raw)
  // 개수 말은 항목 이름이 아니다(알아들은 질문은 '8 장이면'처럼 띄어 쓸 수 있다)
  const { names } = askedItem(withoutCount(question))
  if (count === null || got === null || names.length === 0) return null
  // ③ 개수는 1 이상 정수이고 합이 질문의 개수
  if (got.parts.some((p) => !Number.isInteger(p.count) || p.count < 1) || got.parts.reduce((n, p) => n + p.count, 0) !== count.n) return null
  // ①
  const found = quotesOf(got.line, picked)
  if (found === null) return null
  const { section, quotes } = found
  // ② 금액마다 그 금액이 범위 · 어림 표시 없이 적힌 원문 문장(8~10만 원 · 약 8만 원으로만 적힌 금액은 쓰지 않는다, mediai-chat-2 AC-16706.1)
  const homes = got.parts.map((p) => quotes.find((q) => amountsIn(q).includes(p.amount) && plainlyTold(q, p.amount)))
  if (homes.some((home) => home === undefined)) return null
  // ④ ⑤
  const subjects = valueSubjects(sentences(section.body))
  const asked = withoutCount(question)
  const year = Number(today.slice(0, 4))
  const units = pricedExact(asked, [section])
  if (!homes.every((home, i) => home !== undefined && named(home, got.parts[i]!.amount, quotes, names, subjects, units) && fits(asked, home, section.title, year))) return null
  return { section, quotes, parts: got.parts.map((p, i) => ({ ...p, shown: shownIn(homes[i] ?? '', p.amount) })) }
}

/** 따로 쓴 낱개 금액 목록({ units: [amount…] })이 나눔과 맞나(AC-13905.3): 모두 원문 금액이고, 수가 질문의 개수이고, 합이 나눔의 값과 같다 */
export function agree(parts: readonly Part[], units: unknown, line: string, count: number): boolean {
  const got = parsed(units)
  const list: unknown[] | null = Array.isArray(got) ? got : isRecord(got) && Array.isArray(got.units) ? (got.units as unknown[]) : null
  if (list === null || list.length !== count || parts.reduce((n, p) => n + p.count, 0) !== count) return false
  const here = amountsIn(line)
  const amounts = list.map(amountOf)
  if (amounts.some((n) => n === null || !here.includes(n))) return false
  return amounts.reduce((n: number, m) => n + (m ?? 0), 0) === valueOf(parts)
}

/** 나눔으로 식 · 값을 만든다(AC-13905.5). 금액은 근거 문장의 모양, 개수 1은 적지 않는다: '2만 원 + 1천 원 × 2 = 22,000원' */
export function showCalc(line: string, parts: readonly Part[]): Calc {
  const value = valueOf(parts)
  const formula = parts.map((p) => (p.count === 1 ? p.shown : `${p.shown} × ${p.count}`)).join(' + ')
  return { shown: `${formula} = ${won(value)}`, value, line }
}

// ── 표의 낱개 값은 코드가 바로 셈한다 (specs/mediai-chat-2 design.md 2-1절, AC-16701.1 · 16701.2 · 16701.3) ──
// 틀리게 셈할 수 있는 표 · 질문 모양은 모두 null로 돌려 1차의 길(AI 나눔 + 검사)에 둔다

/** 계산 질문에 붙는 움직임 말. 이 일곱 낱말뿐이다 */
export const TAKES = ['받으면', '맞으면', '하면', '사면', '떼면', '뽑으면', '끊으면'] as const
const PRICE_WORDS = '얼마|가격|비용|값'
/** countIn이 세는 단위 말 */
const UNIT_WORDS = '회|번|차례|장|개|통|부위|군데|곳|명|쌍|켤레'
/** 값 말 바로 앞에 따로 적힌 움직임 말. 바로 앞 낱말이 안 · 못 · 덜이면 아니다 */
const TAKE = new RegExp(`(?<!(?:^|\\s)(?:안|못|덜)\\s)(?<=\\s)(?:${TAKES.join('|')})(?=\\s+(?:${PRICE_WORDS}))`)
/** 따로 선 안 · 못 · 덜 */
const NOT = /(?:^|\s)(?:안|못|덜)(?=\s|$)/
/** 여럿을 뜻하는 말 */
const PEOPLE = /둘이|셋이|넷이|가족|부부|사람|각각|각자|같이|함께/
/** 표에 없는 묶음을 물은 개수 말(3회권 · 3회짜리) */
const PACKED = new RegExp(`(?:${UNIT_WORDS})(?:짜리|권)`)

/** 개수 말과, 값 말 바로 앞의 움직임 말 하나를 뺀 글. '도수 40분 5번 받으면 얼마' → '도수 40분 얼마' */
export const plainCount = (question: string): string => withoutCount(question).replace(TAKE, '').replace(/\s+/g, ' ').trim()

/** 짧은 계산 질문이면 그 항목 질문(plainCount), 아니면 null(AC-16701.3 ⓐ) */
export function shortAsk(question: string, sections: readonly IndexedSection[]): string | null {
  if (countIn(question) === null || question.includes('씩') || PACKED.test(countUp(question))) return null
  const plain = plainCount(question)
  // 늦으면 · 남으면 · 안 받으면 · 토요일이면처럼 뜻을 바꾸는 말
  if (/[가-힣]면(?![가-힣])/.test(plain) || NOT.test(plain) || PEOPLE.test(plain)) return null
  if (priceAnswer(plain, sections)?.kind !== 'answer') return null
  return isPlainAsk(plain, sections) ? plain : null
}

/** {물은 말} {값 말}{끝말} 꼴(follow.ts PRICE_END와 같은 꼴). 값 말 뒤에는 이 끝말만 올 수 있다 */
const ASKS = new RegExp(`^(.*?)\\s*(?:${PRICE_WORDS})(?:은|는|이|가)?\\s?(?:이에요|예요|에요|인가요|일까요|이야|야|이죠|죠|지|임|요|정도|나\\s?(?:해요?|하나요|돼요?))?\\s*[?？!.~]*$`)
const JOSA = /(?:으로|은|는|이|가|을|를|로|에|의)$/
/** 줄 이름에 있어도 되는 글자: 글자 · 숫자 · 빈칸 · 둥근 괄호 */
const NAME_RAW = /^[\p{L}\p{N}\s()（）]+$/u
const NAME_EVEN = /^[\p{L}\p{N}\s()]+$/u
/** 시간 길이(30분 · 1시간) */
const LENGTH = /^\d+(?:분|시간)$/
const even = (text: string) => text.normalize('NFKC').toLowerCase()

/**
 * 낱말 맞춤(AC-16701.3 ⓗ): 항목 질문과 줄 이름이 서로 다른 말을 하지 않는가.
 * ⓞ 값 말로 끝난 닫힌 꼴 ① 물은 낱말이 모두 줄 이름 · 꼭지 제목에 있다 ② 줄 이름의 낱말마다 물은 낱말이 들어 있다(시간 길이만 예외)
 */
function onlyNamed(plain: string, name: string, title: string): boolean {
  const said = ASKS.exec(even(plain).trim())?.[1]?.trim() ?? ''
  const line = even(name)
  if (said === '' || !NAME_RAW.test(name) || !NAME_EVEN.test(line)) return false
  const named = line.split(/[\s()]+/).filter(Boolean)
  const home = `${line}${even(title)}`.replace(/\s+/g, '')
  const words = said.split(/\s+/).map((w) => [w, w.replace(JOSA, '')].filter(Boolean))
  const within = (v: string, t: string) => (v.length >= 2 ? t.includes(v) : t === v)
  if (!named.every((t) => LENGTH.test(t) || words.some((w) => w.some((v) => within(v, t))))) return false
  return words.every((w) => w.some((v) => (v.length >= 2 ? home.includes(v) : named.includes(v))))
}

const ONE_HEAD = new RegExp(`^1\\s?(?:${UNIT_WORDS})(?:당|에)?$`)
const BUNDLE_HEAD = new RegExp(`^\\d+\\s?(?:${UNIT_WORDS})(?:\\s?(?:묶음|권|패키지))?$`)
/** 쉼표 없이 적거나 세 자리마다 쉼표를 찍은 수(앞자리 0 없음) */
const WON_INT = '(?:[1-9]\\d{0,2}(?:,\\d{3})+|[1-9]\\d*)'
const WON_PLAIN = new RegExp(`^${WON_INT}$`)
/** 8만 5천 · 3.5만 · 1천 5백: 가장 큰 단위에만 여러 자리 · 소수 한 자리(0이 아닌), 그 아래는 한 자리씩 */
const WON_UNITS = new RegExp(`^(${WON_INT}|0)(?:\\.([1-9]))?\\s?([만천백십])((?:\\s?[1-9]\\s?[천백십])*)$`)
const WON_SIZE: Record<string, number> = { 만: 10000, 천: 1000, 백: 100, 십: 10 }
const KO = '[일이삼사오육칠팔구]'
/** 한글로 적은 만 아래 수: 천 · 백 · 십 · 일 자리를 큰 것부터 한 번씩(오천 · 천오백 · 십이) */
const KO_BELOW = new RegExp(`^(?:(${KO})?(천))?(?:(${KO})?(백))?(?:(${KO})?(십))?(${KO})?$`)
const KO_DIGITS = '일이삼사오육칠팔구'

function koreanBelow(text: string): number | null {
  const m = KO_BELOW.exec(text)
  if (m === null || text === '') return null
  const digit = (d: string | undefined) => (d === undefined ? 1 : KO_DIGITS.indexOf(d) + 1)
  return (m[2] ? digit(m[1]) * 1000 : 0) + (m[4] ? digit(m[3]) * 100 : 0) + (m[6] ? digit(m[5]) * 10 : 0) + (m[7] ? digit(m[7]) : 0)
}

/**
 * 칸 글 전체가 바르게 적은 금액 글 하나일 때 그 값(원 단위 정수). 아니면 null.
 * 받는 꼴: `80,000원` · `80000원` · `12만 원` · `8만 5천 원` · `3.5만 원` · `팔만 원` · `만오천 원`.
 * 점 · 쉼표 · 빈칸을 잘못 쓴 글(`120.000원` · `8,0000원` · `120 000원` · `1.200만 원`), 금액이 둘인 글(`8만 10만 원`), 원 미만(`0.5원`)은 받지 않는다:
 * 가격 코드가 이런 글을 다른 수로 읽어도 코드가 그 수에 개수를 곱하지 않게 한다
 */
function wonOf(text: string): number | null {
  const body = /^(.*?)\s?원$/.exec(text.normalize('NFKC').trim())?.[1]
  if (body === undefined) return null
  if (WON_PLAIN.test(body)) return Number(body.replace(/,/g, ''))
  const units = WON_UNITS.exec(body)
  if (units !== null) {
    const [, whole, frac, top, rest] = units
    const size = WON_SIZE[top!]!
    let value = Number(whole!.replace(/,/g, '')) * size
    if (frac !== undefined) {
      // 소수는 만 · 천 바로 앞에서 한 자리만(3.5만 = 35,000). 여러 자리는 점을 쉼표 대신 찍은 글일 수 있다(1.200만)
      if (size < 1000 || rest !== '') return null
      value += Number(frac) * (size / 10)
    }
    let last = size
    for (const [, digit, unit] of rest!.matchAll(/([1-9])\s?([천백십])/g)) {
      if (WON_SIZE[unit!]! >= last) return null
      last = WON_SIZE[unit!]!
      value += Number(digit) * last
    }
    return value
  }
  const korean = /^(.*?)만\s?(.*)$/.exec(body)
  if (korean === null) return koreanBelow(body)
  const head = korean[1] === '' ? 1 : koreanBelow(korean[1]!)
  const tail = korean[2] === '' ? 0 : koreanBelow(korean[2]!)
  return head === null || tail === null ? null : head * 10000 + tail
}
/** 꼭지에 단위를 따로 적은 글((단위: 천원) · 단위: 만원) */
const UNIT_NOTE = /단위\s*[:：]?\s*[십백천만]\s?원/
/** 열 이름의 단위 괄호(units.ts pricedRow가 떼는 것과 같다) */
const headOf = (head: string) => head.replace(/\((?:단위[^)]*|[십백천만]?\s?원)\)/g, '').trim()
/** 비어 있다고 적은 덧칸 */
const BLANK = /^(?:없음|-)$/

/** calc = 낱개 값 × 개수로 셈할 수 있다 · bundle = 묶음이 걸려 셈하지 않는다(메뉴얼의 값을 그대로 보인다) */
export type Direct = { kind: 'calc'; section: IndexedSection; line: string; parts: Part[] } | { kind: 'bundle' }

/** 표 줄 하나의 낱개 값에 개수를 곱할 수 있나(AC-16701.1 · 16701.2). 그럴 수 없으면 null(1차의 길로, AC-16701.3) */
export function directCalc(question: string, sections: readonly IndexedSection[], today: string): Direct | null {
  const plain = shortAsk(question, sections)
  const count = countIn(question)
  if (plain === null || count === null || count.n < 2) return null
  if (askedItem(plain).names.length === 0) return null
  // 물은 항목 바로 그 값 자리가 모두 한 꼭지의 표 줄 하나
  const units = pricedExact(plain, sections)
  const first = units[0]
  if (first === undefined || first.row === undefined) return null
  const { section } = first
  const line = first.quotes[0]!
  const name = first.row.name
  if (units.some((u) => u.row === undefined || u.quotes[0] !== line || u.section.id !== section.id || u.row.name !== name)) return null
  if (UNIT_NOTE.test(`${section.title}\n${section.body}`)) return null
  const cells = cellsOf(line)
  if (cells === null || cells.some((c) => c.head === '')) return null
  // 금액 칸마다 가격 코드가 그 항목의 값으로 읽은 자리가 하나
  const money = cells.filter((c) => amountsIn(c.text).length > 0)
  const readOf = (head: string) => units.filter((u) => u.row?.head === headOf(head))
  if (money.some((c) => readOf(c.head).length !== 1)) return null
  // 낱개 칸(1회 · 한 번 · 1회당)과 묶음 칸(10회 묶음 · 5회권)
  const measure = (head: string) => {
    const found = measuresIn(head)
    return found.length === 1 && found[0]!.unit === count.unit ? found[0]! : null
  }
  const tidy = (head: string) => countUp(head.normalize('NFKC')).trim()
  const ones = money.filter((c) => ONE_HEAD.test(tidy(c.head)) && measure(c.head)?.from === 1)
  const bundles = money.filter((c) => {
    const m = measure(c.head)
    return !ones.includes(c) && BUNDLE_HEAD.test(tidy(c.head)) && m !== null && m.from === m.to && m.from >= 2
  })
  if (ones.length !== 1 || money.length !== 1 + bundles.length) return null
  // 칸 글 전체가 바르게 적은 금액 글 하나이고, 가격 코드가 읽은 값도 그 수다(범위 · 어림 · 덧말 · 무료 · 단위 표 · 잘못 적은 금액이 아니다)
  const amountOf = (c: { head: string; text: string }): number | null => {
    const value = wonOf(c.text)
    const written = amountsIn(c.text)
    const read = amountsIn(readOf(c.head)[0]!.value)
    return value !== null && value > 0 && Number.isSafeInteger(value) && written.length === 1 && written[0] === value && read.length === 1 && read[0] === value ? value : null
  }
  const one = ones[0]!
  const amount = amountOf(one)
  const packs = bundles.map((c) => ({ n: measure(c.head)!.from, price: amountOf(c) }))
  if (amount === null || packs.some((p) => p.price === null)) return null
  // 금액 없는 칸은 이름 칸이거나 비어 있다고 적은 덧칸
  const rest = cells.filter((c) => !money.includes(c) && !BLANK.test(c.text.trim()))
  if (rest.map((c) => c.text).join(' ') !== name) return null
  if (!onlyNamed(plain, name, section.title)) return null
  // 그 개수의 묶음 값은 1차의 가격 답 길
  if (packs.some((p) => p.n === count.n)) return null
  if (!fits(plain, line, section.title, Number(today.slice(0, 4)))) return null
  if (packs.some((p) => p.n < count.n || (p.price ?? 0) <= amount * count.n)) return { kind: 'bundle' }
  if (!Number.isSafeInteger(count.n) || !Number.isSafeInteger(amount * count.n)) return null
  return { kind: 'calc', section, line, parts: [{ count: count.n, amount, shown: one.text.trim() }] }
}
