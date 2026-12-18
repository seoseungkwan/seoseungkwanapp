import type { IndexedSection } from '@/types/mediai'
import { numbersIn, sourceOf } from '../check'
import { askedItem, countUp, matchEvents, matchTimes, measuresIn, missing, nounsOf, otherCount, plainOf } from '../item'
import { findDays } from '../numbers/days'
import { amountsIn, ownSubject, pricedExact } from '../price'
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
const ownAmount = (home: string, amount: number, units: readonly Priced[]) => units.some((u) => home.includes(u.quotes[0]!) && amountsIn(u.quotes[0]!).includes(amount))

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
  // ② 금액마다 그 금액이 적힌 원문 문장
  const homes = got.parts.map((p) => quotes.find((q) => amountsIn(q).includes(p.amount)))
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
