import { addMonths, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { REVENUE_MONEY_KEYS, REVENUE_REST_CODE, type RevenueCodeTotal, type SavedRevenueDay } from '@/types/revenue'
import type { RxGroup } from '@/types/rxGroups'
import { matchRange, monthPart } from '../days'

// 처방 보기의 바탕(spec stats-deep-rx REQ-21102, design.md 1절). 순수 함수: 저장된 달마다 처방 합 + 날 줄 → 범위마다 처방 한 줄씩.
// 처방 금액은 처방한 날 기준(단가 × 양 × 일수)이라 매출과 조금 다르다. 숫자를 지어내지 않는다: 처방을 모르는 날이 든 기간은 견주지 않는다

const MONTHS_READ = 25
export const REST_CODE_NAME = '코드가 특이해 합친 처방'
const NO_GROUP_NAME = '묶음에 없는 처방'

/** count = 건수 모두, won = 금액을 아는 처방의 금액, priced = 그 금액에 든 건수(한 건 값은 이것으로 나눈다). blind = 금액을 몰라 쓰지 않는다(건수는 쓴다) */
export type RxSum = { count: number; won: number; priced: number; blind: boolean }
export type RxLines = ReadonlyMap<string, RxSum>
export type RxSpan = { end: string; /** 저장된 첫 달 */ first: string }
export type RxBook = {
  end: string
  /** 새 달부터, 저장된 첫 달까지(25달까지) */
  months: readonly string[]
  /** 범위 열쇠 → 처방(대문자 코드)마다 합 */
  sums: ReadonlyMap<string, RxLines>
  /** 처방을 아는 날 → 그날 내원 수 */
  known: ReadonlyMap<string, number | null>
}
export type RxItem = { key: string; month: string; count: number; won: number | null }

export const NO_SUM: RxSum = { count: 0, won: 0, priced: 0, blind: false }
const keyOfRange = ({ from, to }: DateRange) => `${from}|${to}`

/** 같은 처방끼리 더하기(달 · 대소문자): 한 줄이라도 금액을 모르면 그 처방의 금액은 모른다 */
function add(a: RxSum, b: RxSum): RxSum {
  const blind = a.blind || b.blind
  return { count: a.count + b.count, won: blind ? 0 : a.won + b.won, priced: blind ? 0 : a.priced + b.priced, blind }
}

/** 다른 처방끼리 더하기(묶음 · 그 밖 · 모두): 금액을 모르는 처방은 금액에서만 뺀다(AC-21102.4). 그래야 어떻게 나눠 보아도 모두 더한 금액이 같다 */
export function pool(list: Iterable<RxSum>): RxSum {
  const sum = { count: 0, won: 0, priced: 0 }
  for (const { count, won, priced } of list) {
    sum.count += count
    sum.won += won
    sum.priced += priced
  }
  return { ...sum, blind: sum.count > 0 && sum.priced === 0 }
}

/** 여러 줄 묶음을 열쇠마다 더한다 */
function gather(list: Iterable<readonly [string, RxSum]>): RxLines {
  const lines = new Map<string, RxSum>()
  for (const [key, sum] of list) lines.set(key, add(lines.get(key) ?? NO_SUM, sum))
  return lines
}

/** 끝 날 = 저장된 마지막 날과 끝난 날 가운데 이른 날. 저장된 날이 없으면 null */
export function rxSpanOf(sales: readonly SavedRevenueDay[], lastDay: string): RxSpan | null {
  let end: string | null = null
  let start: string | null = null
  for (const { date } of sales) {
    if (date > lastDay) continue
    if (end === null || date > end) end = date
    if (start === null || date < start) start = date
  }
  return end === null || start === null ? null : { end, first: monthOf(start) }
}

/** 저장된 첫 달까지, 새 달부터 25달까지 */
export const monthsOf = ({ end, first }: RxSpan) => Array.from({ length: MONTHS_READ }, (_, i) => addMonths(monthOf(end), -i)).filter((month) => month >= first)

/** 읽을 범위: 달마다 하나 + 덜 끝난 달을 견줄 작년 같은 달 · 지난달의 같은 날까지(AC-21101.2) */
export function rxRanges(span: RxSpan): DateRange[] {
  const { end } = span
  const months = monthsOf(span)
  const month = months[0]!
  const ranges = [...months.map((one) => monthPart(one, end)), ...[12, 1].map((back) => addMonths(month, -back)).filter((other) => other >= months.at(-1)!).map((other) => matchRange(month, other, end))]
  const seen = new Set<string>()
  return ranges.filter((range) => !seen.has(keyOfRange(range)) && seen.add(keyOfRange(range)))
}

/** 쉰 날은 처방 줄이 없는 것이 맞다 */
export const isClosed = (row: SavedRevenueDay) => row.visits === 0 && REVENUE_MONEY_KEYS.every((key) => row[key] === 0)

export function makeBook(sales: readonly SavedRevenueDay[], span: RxSpan, totals: ReadonlyMap<DateRange, readonly RevenueCodeTotal[]>): RxBook {
  const sums = new Map<string, RxLines>()
  for (const [range, rows] of totals)
    sums.set(keyOfRange(range), gather(rows.map(({ code, count, amount, missing }) => [code.toUpperCase(), missing ? { count, won: 0, priced: 0, blind: true } : { count, won: amount, priced: count, blind: false }] as const)))
  return {
    end: span.end,
    months: monthsOf(span),
    sums,
    known: new Map(sales.filter((row) => row.date <= span.end && (row.dayCodes || isClosed(row))).map(({ date, visits }) => [date, visits])),
  }
}

/** 처방을 모르는 날 수(날 줄이 없거나 처방 줄 없이 저장된 진료한 날, AC-21102.3) */
export const lackOf = ({ known }: RxBook, range: DateRange) => eachDay(range).filter((day) => !known.has(day)).length

/** 그 범위의 처방마다 합. 읽지 않은 범위(저장된 첫 달보다 앞)는 빈 것이다 */
export const linesIn = ({ sums }: RxBook, range: DateRange): RxLines => sums.get(keyOfRange(range)) ?? new Map()

/** 처방을 아는 날들의 내원 합. 내원을 모르는 날이 들면 null */
export function visitsIn({ known }: RxBook, range: DateRange): number | null {
  let sum = 0
  for (const day of eachDay(range)) {
    const visits = known.get(day)
    if (visits === undefined) continue
    if (visits === null) return null
    sum += visits
  }
  return sum
}

export const isWhole = (month: string, end: string) => monthRange(month).to <= end

/** 달들을 통째로 더한 것. 모르는 날이 하나라도 있으면 null */
export function sumMonths(book: RxBook, months: readonly string[]): RxLines | null {
  const ranges = months.map((month) => monthPart(month, book.end))
  return ranges.some((range) => lackOf(book, range) > 0) ? null : gather(ranges.flatMap((range) => [...linesIn(book, range)]))
}

/** 줄을 나누는 법. aside = '묶음에 없는 처방' 줄의 열쇠(처방 하나씩 볼 때는 없음) */
export type RxUnit = { by: 'code' | 'group'; aside: string | null; keyOf: (code: string) => string; nameOf: (key: string) => string }

/** names = 대문자 코드 → 처방 이름. 이름을 모르면 코드만 */
export const codeUnit = (names: ReadonlyMap<string, string>): RxUnit => ({
  by: 'code',
  aside: null,
  keyOf: (code) => code,
  nameOf(code) {
    if (code === REVENUE_REST_CODE) return REST_CODE_NAME
    const name = names.get(code)
    return name === undefined ? code : `${name} (${code})`
  },
})

const NO_GROUP = 'none'

/** 묶음마다: 처방 하나는 차례가 가장 앞선 묶음에만 든다(lib/revenue/treatments.ts groupTreatments와 같은 규칙) */
export function groupUnit(groups: readonly RxGroup[]): RxUnit {
  const ordered = [...groups].sort((a, b) => a.sortOrder - b.sortOrder)
  const owner = new Map<string, string>()
  ordered.forEach(({ codes }, i) => {
    for (const code of codes) if (!owner.has(code.toUpperCase())) owner.set(code.toUpperCase(), String(i))
  })
  return {
    by: 'group',
    aside: NO_GROUP,
    keyOf: (code) => (code === REVENUE_REST_CODE ? NO_GROUP : (owner.get(code) ?? NO_GROUP)),
    nameOf: (key) => (key === NO_GROUP ? NO_GROUP_NAME : ordered[Number(key)]!.name),
  }
}

export function regroup(lines: RxLines, unit: RxUnit): RxLines {
  const parts = new Map<string, RxSum[]>()
  for (const [code, sum] of lines) parts.set(unit.keyOf(code), [...(parts.get(unit.keyOf(code)) ?? []), sum])
  return new Map([...parts].map(([key, sums]) => [key, pool(sums)]))
}

/** 금액을 모르는 줄이 든 처방 코드 */
export const blindCodes = (list: readonly RxLines[]): ReadonlySet<string> => new Set(list.flatMap((lines) => [...lines].flatMap(([code, { blind }]) => (blind ? [code] : []))))

/** 도우미가 코드 모양이 특이해 하나로 합친 줄은 처방 하나가 아니다 */
export const isOneRx = (code: string) => code !== REVENUE_REST_CODE

/** 큰 금액 차례(모르는 금액은 맨 뒤), 같으면 건수 · 열쇠 차례 */
export const byWon = (a: RxItem, b: RxItem) => (b.won ?? -1) - (a.won ?? -1) || b.count - a.count || (a.key < b.key ? -1 : 1)
