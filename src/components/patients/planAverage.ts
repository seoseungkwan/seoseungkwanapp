import { addDays, addMonths, eachDay, monthOf, monthRange, weekdayOf, weekStartOf } from '@/lib/analytics/dates'
import { peopleMonths } from '@/lib/patients/expect'
import type { PlanCounts } from '@/types/patients'
import { countOf } from './planCount'

// 안 오심 평균(spec fu-late REQ-15803)의 셈. 순수 모듈이고 날마다의 수(PlanCounts.months)만 쓴다. 오늘은 인자로 받는다.
// 오실 분 = 진료 + 주사, 안 오신 분 = 그날 안 오신 분 - 늦게 오신 분, 안 오신 비율 = 안 오신 분 ÷ 오실 분

export type AvgSpan = '3' | '6' | '12'
export const AVG_SPANS: readonly (readonly [AvgSpan, string])[] = [
  ['3', '최근 3달'],
  ['6', '최근 6달'],
  ['12', '최근 12달'],
]
export const AVG_HEADS = ['오실 분', '오신 분', '늦게 오신 분', '안 오신 분', '안 오신 비율'] as const
export const WEEKDAY_NAMES = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'] as const

/** 평균 한 줄. rate는 오실 분이 0이면 null */
export type AvgRow = { expected: number; came: number; late: number; missed: number; rate: number | null }
export type PlanAverage = { month: AvgRow; week: AvgRow | null; weekdays: { weekday: number; days: number; row: AvgRow }[] }

/** 평균 낼 달: 지난달까지 꽉 찬 n달(오래된 것부터) */
export function avgMonths(today: string, span: AvgSpan): string[] {
  const last = addMonths(monthOf(today), -1)
  return Array.from({ length: Number(span) }, (_, i) => addMonths(last, i + 1 - Number(span)))
}

/** 그 달들을 늦게 오신 분까지 세려고 바랄 달: 평균 달과 그 뒤 석 달(오늘 달까지) */
export function avgWanted(today: string, span: AvgSpan): string[] {
  const list = avgMonths(today, span)
  return peopleMonths(monthRange(list[0]!).from, monthRange(list.at(-1)!).to, today)
}

const monthName = (month: string, withYear: boolean) => `${withYear ? `${Number(month.slice(0, 4))}년 ` : ''}${Number(month.slice(5, 7))}월`
/** 2026년 9월 ~ 11월 안 오심 평균 · 2025년 12월 ~ 2026년 11월 안 오심 평균 */
export function avgTitle(list: readonly string[]): string {
  const first = list[0]!
  const last = list.at(-1)!
  return `${monthName(first, true)} ~ ${monthName(last, first.slice(0, 4) !== last.slice(0, 4))} 안 오심 평균`
}

type Sum = { expected: number; came: number; late: number; missed: number }
const ZERO: Sum = { expected: 0, came: 0, late: 0, missed: 0 }
const add = (a: Sum, b: Sum): Sum => ({ expected: a.expected + b.expected, came: a.came + b.came, late: a.late + b.late, missed: a.missed + b.missed })
const rowOf = (sum: Sum, n: number): AvgRow => ({
  expected: sum.expected / n,
  came: sum.came / n,
  late: sum.late / n,
  missed: sum.missed / n,
  rate: sum.expected > 0 ? sum.missed / sum.expected : null,
})

/** 그 달들의 평균. 한 달이라도 안 읽었거나 늦게 오셨는지 모르면 null */
export function planAverage(months: PlanCounts['months'], list: readonly string[]): PlanAverage | null {
  if (!list.length) return null
  const from = monthRange(list[0]!).from
  const to = monthRange(list.at(-1)!).to
  const days = new Map<string, Sum>()
  for (const day of eachDay({ from, to })) {
    const count = countOf(months, day)
    if (count === null || count.late === undefined) return null
    days.set(day, { expected: count.visit + count.inject, came: count.came, late: count.late, missed: count.missed - count.late })
  }
  const all = [...days.values()].reduce(add, ZERO)

  // 월요일부터 일요일까지 다 든 주만
  let weeks = 0
  let inWeeks = ZERO
  for (let monday = weekStartOf(from) < from ? addDays(weekStartOf(from), 7) : from; addDays(monday, 6) <= to; monday = addDays(monday, 7)) {
    weeks++
    for (const day of eachDay({ from: monday, to: addDays(monday, 6) })) inWeeks = add(inWeeks, days.get(day)!)
  }

  // 요일마다 오실 분이 있던 날만
  const weekdays: PlanAverage['weekdays'] = []
  for (let weekday = 1; weekday <= 7; weekday++) {
    const open = [...days].filter(([day, sum]) => weekdayOf(day) === weekday && sum.expected > 0).map(([, sum]) => sum)
    if (open.length) weekdays.push({ weekday, days: open.length, row: rowOf(open.reduce(add, ZERO), open.length) })
  }
  return { month: rowOf(all, list.length), week: weeks ? rowOf(inWeeks, weeks) : null, weekdays }
}

const ONE_PLACE = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 1 })
/** 소수 한 자리에서 반올림: 82.7명 · 30명 */
export const avgText = (n: number): string => `${ONE_PLACE.format(Math.round(n * 10) / 10)}명`
/** 소수 한 자리에서 반올림: 17.5% · 오실 분이 0이면 – */
export const rateText = (rate: number | null): string => (rate === null ? '–' : `${ONE_PLACE.format(Math.round(rate * 1000) / 10)}%`)
/** 표 한 줄의 칸 글(AVG_HEADS 차례) */
export const rowText = (row: AvgRow): string[] => [avgText(row.expected), avgText(row.came), avgText(row.late), avgText(row.missed), rateText(row.rate)]
