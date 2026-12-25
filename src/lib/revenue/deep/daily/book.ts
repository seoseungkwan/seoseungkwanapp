import { addMonths, eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { REVENUE_REST_CODE, type RevenueCodeTotal, type RevenueDayCounts, type SavedRevenueDay } from '@/types/revenue'
import { isClosed, isOneRx, isWhole, monthsOf, type RxSpan, type RxUnit } from '../rx/book'
import { one } from '../sum'

// 하루 치료량의 바탕(spec stats-deep-daily REQ-21302, design.md 3절). 순수 함수: 저장된 날마다 처방 건수 + 날 줄 → 치료마다 날 차례 숫자 줄.
// 진료한 날만 센다. 처방을 모르는 날(저장 안 됨 · 처방 없이 저장됨 · 처방이 너무 많아 일부가 합쳐짐)은 평균에서 빼고 며칠인지 함께 준다. 환자 값은 없다

export const MONTHS_SHOWN = 13
const ROWS_SHOWN = 15
/** 도우미가 하루에 주는 처방 줄 수 한도(RevenueDays.cs MaxDayCodesPerDay). 넘으면 금액이 작은 처방을 _REST 한 줄로 합쳐, 그날 어떤 처방이 0건인지 알 수 없다 */
const MOST_KINDS = 300

export type DailyDay = { day: string; weekday: number; visits: number | null; /** 대문자 처방 코드 → 건수 */ counts: ReadonlyMap<string, number> }
export type DailyBook = {
  end: string
  /** 새 달부터, 저장된 첫 달까지(25달까지) */
  months: readonly string[]
  /** 처방을 아는 날(쉰 날도) */
  known: ReadonlySet<string>
  /** 처방을 아는 진료한 날, 날 차례 */
  days: readonly DailyDay[]
  /** 대문자 처방 코드 → 처방 금액(줄 차례를 정하는 데만 쓴다) */
  won: ReadonlyMap<string, number>
}

const from = (month: string) => monthRange(month).from
/** 읽을 범위: 저장된 25달 */
export const dailyRange = (span: RxSpan): DateRange => ({ from: from(monthsOf(span).at(-1)!), to: span.end })
/** 줄 차례를 정할 금액을 읽을 범위: 성적표에 보이는 13달 */
export const orderRange = (span: RxSpan): DateRange => ({ from: from(monthsOf(span).slice(0, MONTHS_SHOWN).at(-1)!), to: span.end })

function addTo(map: Map<string, number>, key: string, n: number) {
  map.set(key, (map.get(key) ?? 0) + n)
}

const isMerged = (counts: RevenueDayCounts['counts']) => REVENUE_REST_CODE in counts && Object.keys(counts).length >= MOST_KINDS

export function makeDaily(sales: readonly SavedRevenueDay[], span: RxSpan, lines: readonly RevenueDayCounts[], totals: readonly RevenueCodeTotal[]): DailyBook {
  const counted = new Map(lines.map(({ day, counts }) => [day, counts]))
  const rows = sales.filter((row) => row.date <= span.end && (isClosed(row) || (row.dayCodes && !isMerged(counted.get(row.date) ?? {}))))
  const days = rows
    .filter((row) => !isClosed(row))
    .map(({ date, visits }): DailyDay => {
      // 대소문자만 다른 코드는 한 처방이다
      const counts = new Map<string, number>()
      for (const [code, count] of Object.entries(counted.get(date) ?? {})) addTo(counts, code.toUpperCase(), count)
      return { day: date, weekday: weekdayOf(date), visits, counts }
    })
    .sort((a, b) => (a.day < b.day ? -1 : 1))
  const won = new Map<string, number>()
  for (const { code, amount } of totals) addTo(won, code.toUpperCase(), amount)
  return { end: span.end, months: monthsOf(span), known: new Set(rows.map(({ date }) => date)), days, won }
}

/** 한 줄: values는 book.days와 같은 차례의 하루 숫자(내원을 모르는 날만 null) */
export type DailyRow = { key: string; name: string; values: readonly (number | null)[] }
export type DailyView = { book: DailyBook; /** 금액이 큰 차례 */ rows: readonly DailyRow[]; /** 견줄 바탕인 내원 줄 */ visits: DailyRow }

/** 치료마다 한 줄. 묶음에 없는 처방 · 코드가 특이해 합친 처방은 치료 하나가 아니라 줄이 없다(AC-21301.4) */
export function dailyView(book: DailyBook, unit: RxUnit): DailyView {
  const lines = new Map<string, number[]>()
  const won = new Map<string, number>()
  const seen = new Set<string>()
  book.days.forEach(({ counts }, i) => {
    for (const [code, count] of counts) {
      const key = unit.keyOf(code)
      if (key === unit.aside || !isOneRx(code)) continue
      const values = lines.get(key) ?? new Array<number>(book.days.length).fill(0)
      values[i]! += count
      lines.set(key, values)
      if (!seen.has(code)) addTo(won, key, book.won.get(code) ?? 0)
      seen.add(code)
    }
  })
  const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0)
  const order = [...lines].sort(([a, x], [b, y]) => won.get(b)! - won.get(a)! || sum(y) - sum(x) || (a < b ? -1 : 1))
  return {
    book,
    rows: order.map(([key, values]) => ({ key, name: unit.nameOf(key), values })),
    visits: { key: 'visits', name: '내원', values: book.days.map(({ visits }) => visits) },
  }
}

/** 처방을 모르는 날 수 */
export const lackOf = ({ known }: DailyBook, range: DateRange) => eachDay(range).filter((day) => !known.has(day)).length

/** 그 범위 진료한 날들의 자리(book.days 차례) */
export const daysAt = ({ days }: DailyBook, range: DateRange): number[] => days.flatMap(({ day }, i) => (day >= range.from && day <= range.to ? [i] : []))

export type DailySpan = { range: DateRange; /** 처방을 모르는 날 수 */ lack: number; at: readonly number[] }
export type PeriodSize = 1 | 3 | 12
/** months = 새 달부터. before = 달마다 열두 달 앞 */
export type DailyPeriod = DailySpan & { months: readonly string[]; before: DailySpan }

/** 끝난 달 size개(저장된 달이 모자라면 있는 만큼). 끝난 달이 없으면 null */
export function periodOf(book: DailyBook, size: PeriodSize): DailyPeriod | null {
  const months = book.months.filter((month) => isWhole(month, book.end)).slice(0, size)
  if (months.length === 0) return null
  const spanOf = (back: number): DailySpan => {
    const range = { from: from(addMonths(months.at(-1)!, -back)), to: monthRange(addMonths(months[0]!, -back)).to }
    return { range, lack: lackOf(book, range), at: daysAt(book, range) }
  }
  return { ...spanOf(0), months, before: spanOf(12) }
}

/** 하루도 빠짐없이 아는가(견줌 · 가장 높은 달은 이때만) */
export const isSure = ({ lack, at }: DailySpan) => lack === 0 && at.length > 0

export type DailyStat = { /** 숫자를 아는 진료한 날 수 */ days: number; sum: number; /** 0인 날 수 */ zero: number; /** 가장 많은 날의 자리(같으면 새 날). 모두 0이면 null */ best: number | null }

export function statOf(values: DailyRow['values'], at: readonly number[]): DailyStat {
  const stat: DailyStat = { days: 0, sum: 0, zero: 0, best: null }
  for (const i of at) {
    const value = values[i]!
    if (value === null) continue
    stat.days++
    stat.sum += value
    if (value === 0) stat.zero++
    else if (stat.best === null || value >= values[stat.best]!) stat.best = i
  }
  return stat
}

/** 하루 평균. 아는 날이 없으면 null */
export const avgOf = ({ days, sum }: DailyStat): number | null => (days === 0 ? null : sum / days)

/** 보이는 줄과 표 복사에만 들어가는 나머지 */
export const cut = <T>(rows: readonly T[]): { rows: readonly T[]; more: readonly T[] } => ({ rows: rows.slice(0, ROWS_SHOWN), more: rows.slice(ROWS_SHOWN) })

/** 화면에 같은 숫자로 보이는가(소수 첫째 자리까지) */
export const looksSame = (a: number, b: number) => one(a) === one(b)

/** 표 복사 글. 치료 이름 안의 줄바꿈 · 탭은 칸을 밀지 않게 빈칸으로 바꾼다 */
export const tableText = (lines: readonly (readonly string[])[]) => lines.map((line) => line.map((cell) => cell.replace(/\s+/g, ' ')).join('\t')).join('\n')

/** 새 달부터 준 달들: '2026년 11월' · '2026년 9월 ~ 11월' · '2025년 12월 ~ 2026년 11월' */
export function spanText(months: readonly string[]): string {
  const [to, since] = [months[0]!, months.at(-1)!]
  const text = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`
  if (to === since) return text(to)
  return `${text(since)} ~ ${since.slice(0, 4) === to.slice(0, 4) ? `${Number(to.slice(5))}월` : text(to)}`
}
