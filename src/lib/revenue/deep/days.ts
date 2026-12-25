import { addDays, addMonths, addMonthsToDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { REVENUE_MONEY_KEYS, type RevenueDayRow } from '@/types/revenue'
import { dayRevenue, splitDay } from '../summary'

// 깊이 보기 하루 숫자(spec stats-deep REQ-20902, design.md 1절). 순수 함수: 저장된 날 줄 → 하루 한 칸.
// 매출 · 나눔 · 진료한 날은 지금 통계(lib/revenue/summary.ts)와 같은 규칙이다. 숫자를 지어내지 않는다: 모르는 것은 null

export type DeepSplit = { insurer: number; selfPay: number; noncovered: number; other: number; total: number }
export type DeepDay = {
  day: string
  visits: number | null
  fresh: number | null
  /** 그날 매출(dayRevenue). null = 매출 줄이 없거나 금액을 모르는 날(0원이 아니다) */
  revenue: number | null
  split: DeepSplit | null
  card: number | null
  transfer: number | null
  cash: number | null
  receivable: number | null
  /** 진료한 날: 접수나 금액이 하나라도 있는 날 */
  work: boolean
}
/** 통계 날 숫자(접수 · 신환): 매출 줄이 없는 날을 메우고, 의사랑은 매출 줄에 신환이 없어 이것을 짝으로 쓴다 */
export type VisitDay = { day: string; visits: number; fresh: number }

export type Measure = 'visits' | 'fresh' | 'revenue' | 'fee'

const byDay = (a: DeepDay, b: DeepDay) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)

/** pair = 접수 · 신환을 짝으로 가져올 통계 날 숫자(의사랑만). 한 칸씩 섞지 않는다 */
function fromSales(row: RevenueDayRow, pair: VisitDay | undefined): DeepDay {
  const { visits, fresh } = pair ?? { visits: row.visits, fresh: row.newPatients }
  const split = splitDay(row)
  return {
    day: row.date,
    visits,
    fresh,
    revenue: dayRevenue(row),
    split: split && { insurer: split.insurer, selfPay: split.selfPay, noncovered: split.noncovered, other: split.other, total: split.total },
    card: row.card,
    transfer: row.transfer,
    cash: row.cash,
    receivable: row.receivableIn,
    work: !(visits === 0 && REVENUE_MONEY_KEYS.every((key) => row[key] === 0)),
  }
}

const fromVisits = ({ day, visits, fresh }: VisitDay): DeepDay => ({
  day,
  visits,
  fresh,
  revenue: null,
  split: null,
  card: null,
  transfer: null,
  cash: null,
  receivable: null,
  work: visits > 0,
})

/** 날짜 차례. 매출 줄이 먼저이고, 매출 줄이 없는 날만 통계 날 숫자로 메운다. uis = 의사랑: 접수 · 신환은 통계 날 숫자가 먼저(AC-20902.2) */
export function toDeepDays(sales: readonly RevenueDayRow[], visits: readonly VisitDay[], uis = false): DeepDay[] {
  const pairs = new Map(uis ? visits.map((row) => [row.day, row]) : [])
  const days = new Map<string, DeepDay>()
  for (const row of visits) days.set(row.day, fromVisits(row))
  for (const row of sales) days.set(row.date, fromSales(row, pairs.get(row.date)))
  return [...days.values()].sort(byDay)
}

/** 그날 볼 숫자. 한 번 평균 진료비는 원 미만 버림, 접수를 모르거나 0건이면 null */
export function valueOf(day: DeepDay, measure: Measure): number | null {
  if (measure !== 'fee') return day[measure]
  return day.revenue === null || day.visits === null || day.visits === 0 ? null : Math.floor(day.revenue / day.visits)
}

/** 읽는 범위: 끝난 날이 든 달의 24달 전 1일 ~ 끝난 날 */
export const deepSpan = (lastDay: string): DateRange => ({ from: monthRange(addMonths(monthOf(lastDay), -24)).from, to: lastDay })

/** 끝 날 = 저장된 마지막 날과 끝난 날 가운데 이른 날. 저장된 날이 없으면 null */
export function deepEnd(days: readonly DeepDay[], lastDay: string): string | null {
  let end: string | null = null
  for (const { day } of days) if (day <= lastDay && (end === null || day > end)) end = day
  return end
}

/** 그 달 1일 ~ 말일과 끝 날 가운데 이른 날 */
export function monthPart(month: string, end: string): DateRange {
  const { from, to } = monthRange(month)
  return { from, to: to <= end ? to : end }
}

/** 견줄 달: 끝난 달은 달끼리, 덜 끝난 달은 1일부터 같은 날까지(그 날이 없으면 말일까지, AC-20902.4) */
export function matchRange(month: string, other: string, end: string): DateRange {
  const whole = monthRange(other)
  const part = monthPart(month, end)
  if (part.to === monthRange(month).to) return whole
  const same = `${other}${part.to.slice(7)}`
  return { from: whole.from, to: same <= whole.to ? same : whole.to }
}

/** 끝 날까지 1년(작년 같은 날 다음 날부터) */
export const yearOf = (end: string): DateRange => ({ from: addDays(addMonthsToDay(end, -12), 1), to: end })
