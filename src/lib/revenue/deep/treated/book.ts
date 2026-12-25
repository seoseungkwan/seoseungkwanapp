import { addMonths, monthRange } from '@/lib/analytics/dates'
import type { FollowUp } from '@/types/analysis'
import type { MonthPayload } from '@/types/payload'
import type { RevenueDayCounts } from '@/types/revenue'
import { lackOf, type DailyBook } from '../daily/book'
import type { RxSpan } from '../rx/book'
import { rateOf } from '../sum'
import { whoRange, type WhoBook, type WhoMonth } from '../who/book'

// 치료받은 분의 바탕(spec stats-deep-people REQ-21402, design.md 1절). 순수 함수: 저장된 달 줄(처방 · 묶음마다 서로 다른 사람 수) + 날마다 처방 건수 → 끝난 달마다 치료 한 줄씩.
// 어느 달을 쓸지는 [환자] 보기와 같은 규칙이다. 셀 수 없는 숫자는 0이 아니라 null이다. 환자 값은 없다

const MONTHS_SHOWN = 13

/** 사람 수 한 줄. days = 그 달에 받은 날이 하루 · 이틀 · 3~5일 · 6일 이상인 분 */
export type TreatedLine = { people: number; /** 신환으로 온 날 받은 분 */ fresh: number; days: FollowUp }
export type TreatedMonth = {
  month: string
  state: WhoMonth['state']
  /** 온 환자(서로 다른 사람) · 신환. ok일 때만 */
  people: number | null
  fresh: number | null
  /** 대문자 처방 코드 → 줄. 대소문자만 다른 줄이 둘이면 겹친 사람을 몰라 null */
  rx: ReadonlyMap<string, TreatedLine | null>
  /** 불러올 때의 묶음 열쇠 → 줄(받은 분이 있는 묶음만) */
  groups: ReadonlyMap<string, TreatedLine>
  /** 대문자 처방 코드 → 그 달 건수. 처방을 모르는 날이 하루라도 있으면 null */
  counts: ReadonlyMap<string, number> | null
}
export type TreatedBook = {
  /** 끝난 달만, 새 달부터 저장된 첫 달까지(25달까지) */
  months: readonly TreatedMonth[]
  /** 덜 끝나서 아직 안 보이는 달 */
  running: string | null
  /** 대문자 처방 코드 → 이름(새 달이 이김). 이름이 없으면 빈 글 */
  names: ReadonlyMap<string, string>
}

/** 한 줄에 볼 것: 처방 하나(group 없음)나 묶음 하나 */
export type TreatedItem = {
  key: string
  name: string
  codes: readonly string[]
  /** 달 줄에 저장된 묶음 열쇠 */
  group: string | null
  /** 건수와 사람 수의 바탕이 같은가. 빼는 처방 · 조건이 있는 묶음은 거짓 */
  plain: boolean
}

/** 날마다 건수를 읽을 범위: 다 끝난 25달 */
export function treatedSpan(lastDay: string): RxSpan {
  const { from, to } = whoRange(lastDay)
  return { first: from, end: monthRange(to).to }
}

const upper = (code: string) => code.toUpperCase()
const lineOf = ({ patients, newPatients, followup }: MonthPayload['groups'][number] | MonthPayload['rx'][number]): TreatedLine => ({ people: patients, fresh: newPatients, days: followup })

function rxLines({ rx }: MonthPayload): Map<string, TreatedLine | null> {
  const lines = new Map<string, TreatedLine | null>()
  for (const row of rx) lines.set(upper(row.code), lines.has(upper(row.code)) ? null : lineOf(row))
  return lines
}

/** 그 달 날마다 건수를 모두 더한다. 내원도 매출도 없던 날에 적힌 처방도 든다 */
function countsIn(daily: DailyBook, lines: readonly RevenueDayCounts[], month: string): ReadonlyMap<string, number> | null {
  const range = monthRange(month)
  if (lackOf(daily, range) > 0) return null
  const counts = new Map<string, number>()
  for (const line of lines) if (line.day >= range.from && line.day <= range.to) for (const [code, count] of Object.entries(line.counts)) counts.set(upper(code), (counts.get(upper(code)) ?? 0) + count)
  return counts
}

const NOTHING = { people: null, fresh: null, rx: new Map(), groups: new Map(), counts: null } as const

function monthOfBook({ month, state, sections, visits }: WhoMonth, saved: MonthPayload | undefined, countsOf: (month: string) => TreatedMonth['counts']): TreatedMonth {
  if (state !== 'ok') return { ...NOTHING, month, state }
  if (saved === undefined) return { ...NOTHING, month, state: 'none' }
  // [환자] 합계와 처방 줄을 따로 읽는 사이에 새로 저장됐으면 둘이 다른 때의 숫자다
  if (saved.partial || saved.totals.patients !== visits) return { ...NOTHING, month, state: 'stale' }
  return { month, state, people: sections!.mix.people, fresh: saved.totals.newPatients, rx: rxLines(saved), groups: new Map(saved.groups.map((row) => [row.id, lineOf(row)])), counts: countsOf(month) }
}

/** daily = 어느 날의 처방을 아는지, lines = 날마다 저장된 처방 건수 */
export function makeTreated(who: WhoBook, payloads: readonly MonthPayload[], daily: DailyBook, lines: readonly RevenueDayCounts[]): TreatedBook {
  const saved = new Map(payloads.map((row) => [row.month, row]))
  const names = new Map<string, string>()
  for (const { rx } of [...payloads].sort((a, b) => (a.month < b.month ? -1 : 1))) for (const { code, name } of rx) if (name.trim() !== '' || !names.has(upper(code))) names.set(upper(code), name.trim())
  return { months: who.months.map((month) => monthOfBook(month, saved.get(month.month), (one) => countsIn(daily, lines, one))), running: who.running, names }
}

/** 보이는 달: 최근 13달 */
export const treatedShown = ({ months }: TreatedBook): readonly TreatedMonth[] => months.slice(0, MONTHS_SHOWN)
export const monthIn = ({ months }: TreatedBook, month: string): TreatedMonth | null => months.find((one) => one.month === month) ?? null

/** 처방 하나씩: 저장된 처방마다 한 줄 */
export const codeItems = ({ names }: TreatedBook): TreatedItem[] =>
  [...names].map(([code, name]) => ({ key: code, name: name === '' ? code : `${name} (${code})`, codes: [code], group: null, plain: true })).sort((a, b) => (a.key < b.key ? -1 : 1))

const ZERO: TreatedLine = { people: 0, fresh: 0, days: [0, 0, 0, 0] }

/** 그 달 그 치료를 받은 분. 셀 수 없으면 null */
function lineIn(month: TreatedMonth, { codes, group, plain }: TreatedItem): TreatedLine | null {
  if (month.state !== 'ok') return null
  const keyed = group === null ? undefined : month.groups.get(group)
  if (keyed !== undefined) return keyed
  const list = [...new Set(codes.map(upper))].map((code) => month.rx.get(code))
  // 그 처방들을 받은 분이 한 분도 없으면 어떻게 묶어도 0명이다
  if (list.every((line) => line === undefined)) return ZERO
  // 처방 하나뿐인 보통 묶음은 그 처방 줄과 같다. 그 밖은 그 묶음으로 세어 저장한 적이 없는 달이다
  return plain && list.length === 1 ? list[0]! : null
}

/** 받은 날 수로 셀 수 있는 가장 적은 건수(하루에 적어도 1건) */
const leastOf = ([one, two, three, six]: FollowUp) => one + two * 2 + three * 3 + six * 6

/** 그 줄 사람들이 받은 건수로 볼 수 있는가 */
const fits = (count: number, { people, days }: TreatedLine) => (people === 0 ? count === 0 : count >= leastOf(days))

function countIn({ counts, rx }: TreatedMonth, { codes, plain }: TreatedItem, line: TreatedLine | null): number | null {
  if (!plain || counts === null || line === null) return null
  let sum = 0
  for (const code of new Set(codes.map(upper))) {
    const count = counts.get(code) ?? 0
    // 도우미가 코드 모양이 특이한 처방을 하나로 합치면 그 처방 건수가 빠져 있다 → 묶음 건수도 적게 센 숫자가 된다
    const mine = rx.get(code)
    if (mine !== null && !fits(count, mine ?? ZERO)) return null
    sum += count
  }
  return fits(sum, line) ? sum : null
}

export type Figures = {
  people: number | null
  fresh: number | null
  days: FollowUp | null
  /** 처방 건수 */
  count: number | null
  /** 온 환자 100명 가운데 · 신환 100명 가운데 받은 분 */
  per100: number | null
  fresh100: number | null
  /** 한 분당 건수. 받은 분이 없으면 null */
  each: number | null
  /** 두 번(이틀) 이상 받은 % */
  again: number | null
}
const UNKNOWN: Figures = { people: null, fresh: null, days: null, count: null, per100: null, fresh100: null, each: null, again: null }

export function figuresOf(month: TreatedMonth | null, item: TreatedItem): Figures {
  const line = month === null ? null : lineIn(month, item)
  if (month === null || line === null) return UNKNOWN
  const { people, fresh, days } = line
  const count = countIn(month, item, line)
  return {
    people,
    fresh,
    days,
    count,
    per100: rateOf(people, month.people),
    fresh100: rateOf(fresh, month.fresh),
    each: people === 0 || count === null ? null : count / people,
    again: rateOf(people - days[0], people),
  }
}

export type TreatedView = { book: TreatedBook; /** 보이는 달의 받은 분을 더해 많은 차례. 저장된 달에 받은 분이 한 분도 없는 치료는 없다 */ items: readonly TreatedItem[] }

export function treatedView(book: TreatedBook, items: readonly TreatedItem[]): TreatedView {
  const shown = treatedShown(book).length
  const list = items.flatMap((item) => {
    const people = book.months.map((month) => (month.state === 'ok' ? figuresOf(month, item).people : 0))
    // 셀 수 없는 달이 있으면 줄은 남기고 –로 보인다
    return people.every((n) => n === 0) ? [] : [{ item, sum: people.slice(0, shown).reduce<number>((sum, n) => sum + (n ?? 0), 0) }]
  })
  return { book, items: list.sort((a, b) => b.sum - a.sum || (a.item.name < b.item.name ? -1 : 1)).map(({ item }) => item) }
}

/** 보이는 달과 견줄 달 가운데 그 묶음으로 세어 둔 줄이 없어 못 세는 치료가 있는 달 수.
 *  maybeZero = 그 가운데 빼는 처방 · 조건이 있는 묶음이 있다: 0명인 묶음은 줄을 저장하지 않아, 정말 0명이던 달인지 묶음을 바꾼 달인지 가를 수 없다 */
export function staleMonths({ book, items }: TreatedView, other: TreatedMonth | null): { months: number; maybeZero: boolean } {
  const lost = [...new Set([...treatedShown(book), ...(other === null ? [] : [other])])].flatMap((month) => {
    const missing = month.state === 'ok' ? items.filter((item) => figuresOf(month, item).people === null) : []
    return missing.length === 0 ? [] : [missing]
  })
  return { months: lost.length, maybeZero: lost.some((missing) => missing.some(({ plain }) => !plain)) }
}

export type Against = 'year' | 'month'
export const AGAINST_NAMES: Readonly<Record<Against, string>> = { year: '작년 같은 달', month: '앞 달' }
/** 볼 달과 견줄 달. other = 저장된 첫 달보다 앞이면 null */
export type Pair = { month: TreatedMonth; otherMonth: string; other: TreatedMonth | null; against: Against }

export function pairOf(book: TreatedBook, month: string, against: Against): Pair {
  const otherMonth = addMonths(month, against === 'year' ? -12 : -1)
  return { month: monthIn(book, month)!, otherMonth, other: monthIn(book, otherMonth), against }
}

/** 견줄 달을 쓸 수 있는가 */
export const canCompare = ({ other }: Pair) => other !== null && other.state === 'ok'

/** 표에 줄을 둘까: 두 달 다 0명이면 없다. 견줄 달은 쓸 수 있는데 이 치료만 모르면, 그만둔 치료일 수 있어 남긴다 */
export const isSeen = (pair: Pair, now: number | null, ago: number | null) => now !== 0 || (ago === null ? canCompare(pair) : ago !== 0)
