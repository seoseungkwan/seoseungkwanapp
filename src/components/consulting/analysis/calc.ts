import { groupKey } from '@/components/stats/treatmentView'
import { addDays, addMonths, monthOf, monthRange, weekdayOf, weekStartOf } from '@/lib/analytics/dates'
import type { Why } from '@/lib/consulting/decompose'
import { doctorCount, laborOfMonth, lastWholeMonth, metricOf, staffCountOn, wholeMonths } from '@/lib/consulting/metrics'
import { bucketsOf, compareRangeOf, rangeText, sumOf, type CohortSum, type Sum } from '@/lib/consulting/period'
import type { ClinicFacts, ClinicInput, Compare, MonthBoard, MonthDoctor, TimeUnit } from '@/types/consulting'
import type { DateRange } from '@/types/dates'

// 정밀분석 화면의 작은 셈(spec consulting TASK-8). 큰 셈은 lib/consulting에 있고 여기는 그 답을 칸에 놓기 좋게 모을 뿐이다. 순수 함수다.
// 모르는 값은 null이고 0으로 바꾸지 않는다

export const monthName = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`
export const sumIn = (input: ClinicInput, range: DateRange): Sum => sumOf(input.series, range, input.facts, input.today)

// ── 하루 평균으로 맞춤(보정) ─────────────────────────────────

/** 하루 평균 × 견준 기간의 문 연 날. 어느 쪽이든 아는 날이 없으면 null */
export function sameDays(id: 'revenue' | 'fresh' | 'back', now: Sum, prev: Sum | null): { value: number; days: number } | null {
  const daysOf = (sum: Sum) => (id === 'revenue' ? sum.revenueDays : sum.freshDays)
  const value = now[id]
  if (prev === null || value === null || daysOf(now) === 0 || daysOf(prev) === 0) return null
  return { value: Math.trunc((value / daysOf(now)) * daysOf(prev)), days: daysOf(prev) }
}

// ── 흐름 ─────────────────────────────────────────────────

/** 칸 하나. 문 연 날이 없거나 모르면 revenue · visits가 null */
export type FlowCell = { range: DateRange; revenue: number | null; visits: number | null; openDays: number; missing: number }
export type FlowPoint = { key: string; label: string; name: string; now: FlowCell; past: FlowCell; range: DateRange }
/** ongoing = 마지막 칸이 주 · 달 · 해 중간에서 끝남, holes = 숫자가 빠진 날이 든 칸 수 */
export type Flow = { points: FlowPoint[]; ongoing: boolean; holes: number }

const LEAST_DAYS = 28 // 고른 기간이 짧아도 이만큼은 보여 준다
const MOST_DAYS = 120
const LEAST_WEEKS = 13
const LEAST_MONTHS = 12
const YEAR_BACK = 2

function flowStart(range: DateRange, unit: TimeUnit): string {
  const early = (day: string) => (day < range.from ? day : range.from)
  switch (unit) {
    case 'day': {
      const from = early(addDays(range.to, 1 - LEAST_DAYS))
      const last = addDays(range.to, 1 - MOST_DAYS)
      return from < last ? last : from
    }
    case 'week':
      return weekStartOf(early(addDays(range.to, -7 * (LEAST_WEEKS - 1))))
    case 'month':
      return `${monthOf(early(`${addMonths(monthOf(range.to), 1 - LEAST_MONTHS)}-01`))}-01`
    case 'year':
      return `${Number(range.to.slice(0, 4)) - YEAR_BACK}-01-01`
  }
}

const isOver = (day: string, unit: TimeUnit) => unit === 'day' || (unit === 'week' ? weekdayOf(day) === 7 : unit === 'month' ? day === monthRange(monthOf(day)).to : day.endsWith('-12-31'))

/** 고른 기간 끝까지의 칸과 작년 같은 때(일 · 주는 요일이 맞게 364일 앞, 달 · 해는 작년 같은 달 · 같은 날까지). perDay = 하루 평균으로 */
export function flowOf(input: ClinicInput, range: DateRange, unit: TimeUnit, perDay: boolean): Flow {
  const cell = (at: DateRange): FlowCell => {
    const sum = sumIn(input, at)
    const of = (value: number | null, days: number, whole: (n: number) => number) => (value === null || sum.openDays === 0 || days === 0 ? null : perDay ? whole(value / days) : value)
    // 읽은 자료보다 앞에서 시작하는 칸은 덜 찬 합이라 쓰지 않는다
    const known = at.from >= input.series.from
    return { range: at, revenue: known ? of(sum.revenue, sum.revenueDays, Math.trunc) : null, visits: known ? of(sum.visits, sum.visitDays, (n) => n) : null, openDays: sum.openDays, missing: sum.missing }
  }
  const pastOf = (at: DateRange): DateRange => (unit === 'day' || unit === 'week' ? { from: addDays(at.from, -364), to: addDays(at.to, -364) } : compareRangeOf(at, { kind: 'yoy' }, input.today))
  const points = bucketsOf({ from: flowStart(range, unit), to: range.to }, unit)
    .filter((b) => b.range.from >= input.series.from)
    .map((b): FlowPoint => ({
      key: b.key, label: b.label, range: b.range, now: cell(b.range), past: cell(pastOf(b.range)),
      name: unit === 'month' ? monthName(b.key) : unit === 'year' ? `${b.key}년` : rangeText(b.range),
    }))
  const first = points.findIndex((p) => p.now.revenue !== null || p.now.visits !== null)
  const shown = first < 0 ? [] : points.slice(first)
  return { points: shown, ongoing: shown.length > 0 && !isOver(range.to, unit), holes: shown.filter((p) => p.now.missing > 0).length }
}

// ── 원장님별 · 치료별 차이에 쓸 달 저장본 ─────────────────────────

/** exact = 고른 두 기간 그대로의 달. 아니면 가장 가까운 다 찬 달 */
export type MonthPair = { now: MonthBoard; prev: MonthBoard; nowMonths: string[]; prevMonths: string[]; exact: boolean }

const exactMonths = (range: DateRange): string[] | null => {
  const months = wholeMonths(range)
  return months.length > 0 && range.from === `${months[0]}-01` && range.to === monthRange(months[months.length - 1]).to ? months : null
}

/** 더할 수 있는 것(금액 · 내원 · 신환 · 날 · 30일 무리)만 더한다. 환자 수는 달끼리 같은 분이 겹쳐 첫 달 값 그대로 둔다 — 쓰지 않는다 */
function mergeDoctor(a: MonthDoctor, b: MonthDoctor): MonthDoctor {
  const won = (x: number | null, y: number | null) => (x === null || y === null ? null : x + y) // 모르는 달이 섞이면 합도 모른다
  const revisit = a.revisit && b.revisit ? { n: a.revisit.n + b.revisit.n, d7: a.revisit.d7 + b.revisit.d7, d14: a.revisit.d14 + b.revisit.d14, d30: a.revisit.d30 + b.revisit.d30, later: a.revisit.later + b.revisit.later } : (a.revisit ?? b.revisit)
  return { ...a, name: b.name, visits: a.visits + b.visits, fresh: a.fresh + b.fresh, days: a.days + b.days, amount: won(a.amount, b.amount), nonPay: won(a.nonPay, b.nonPay), revisit }
}
function mergeMonths(boards: readonly MonthBoard[]): MonthBoard {
  const doctors = new Map<string, MonthDoctor>()
  const mix: MonthBoard['mix'] = {}
  for (const board of boards) {
    for (const d of board.doctors) {
      const key = d.key ?? `n:${d.name}`
      const one = doctors.get(key)
      doctors.set(key, one ? mergeDoctor(one, d) : d)
    }
    for (const [key, [visits, won]] of Object.entries(board.mix)) mix[key] = [(mix[key]?.[0] ?? 0) + visits, (mix[key]?.[1] ?? 0) + won]
  }
  return { ...boards[boards.length - 1], doctors: [...doctors.values()], mix }
}

export function monthPairOf(input: ClinicInput, now: DateRange, prev: DateRange, kind: Compare['kind']): MonthPair | Why {
  const full = new Map(input.months.filter((m) => m.full).map((m) => [m.month, m]))
  const pair = (nowMonths: string[], prevMonths: string[], exact: boolean): MonthPair | null => {
    const [a, b] = [nowMonths, prevMonths].map((months) => months.flatMap((m) => full.get(m) ?? []))
    return a.length === nowMonths.length && b.length === prevMonths.length ? { now: mergeMonths(a), prev: mergeMonths(b), nowMonths, prevMonths, exact } : null
  }
  const [a, b] = [exactMonths(now), exactMonths(prev)]
  const same = a && b ? pair(a, b, true) : null
  if (same) return same

  const last = [...full.keys()].filter((m) => m <= monthOf(now.to)).sort().at(-1)
  if (last === undefined) return { why: '달마다 저장한 통계가 아직 없어요. 그 의원에서 통계 탭을 열면 저장돼요' }
  const before = kind === 'yoy' ? addMonths(last, -12) : kind === 'custom' ? monthOf(prev.to) : addMonths(last, -1)
  if (kind === 'custom' && before === last) return { why: '견줄 때가 같은 달이라 원장님별 · 치료별로는 견줄 수 없어요' }
  const near = pair([last], [before], false)
  if (near) return near
  return { why: kind === 'yoy' ? '원장님별 · 치료별 통계는 최근 열두 달치만 저장돼서 작년과는 견줄 수 없어요. ‘바로 앞 기간과’로 바꾸면 보여요' : `${monthName(before)} 통계가 저장돼 있지 않아서 견줄 수 없어요` }
}

/** 묶음 열쇠 → 치료 이름(통계 탭 처방 묶음) */
export const treatmentNames = (facts: ClinicFacts | null): Map<string, string> => new Map((facts?.groups ?? []).filter((g) => g.codes.length > 0).map((g) => [groupKey(g.codes, g), g.name]))

// ── 사람과 돈 ─────────────────────────────────────────────

export type MoneyRow = { month: string; revenue: number | null; labor: { won: number; from: 'paid' | 'typed' } | null; ratio: number | null; staff: number | null; perStaff: number | null; doctors: number | null; perDoctor: number | null }

const MONEY_MONTHS = 12

/** 다 찬 최근 열두 달(옛 달 먼저). 매출도 인건비도 모르는 달은 뺀다 */
export function moneyRows(input: ClinicInput): MoneyRow[] {
  const last = lastWholeMonth(input.today)
  return Array.from({ length: MONEY_MONTHS }, (_, i) => addMonths(last, i - MONEY_MONTHS + 1)).flatMap((month): MoneyRow[] => {
    const range = monthRange(month)
    if (range.from < input.series.from) return []
    const of = (id: 'revenue' | 'laborRatio' | 'revenuePerStaff' | 'revenuePerDoctor') => metricOf(id, input, range).value
    const row = {
      month, revenue: of('revenue'), labor: laborOfMonth(input, month), ratio: of('laborRatio'),
      staff: staffCountOn(input, range.to), perStaff: of('revenuePerStaff'), doctors: doctorCount(input, month), perDoctor: of('revenuePerDoctor'),
    }
    return row.revenue === null && row.labor === null ? [] : [row]
  })
}

// ── 신환 ─────────────────────────────────────────────────

export type FreshMonth = { month: string; fresh: number | null; back: Record<7 | 14 | 30, CohortSum> }
const FRESH_MONTHS = 6

/** 이번 달까지 여섯 달(옛 달 먼저). 신환 숫자가 없는 달은 뺀다 */
export function freshMonths(input: ClinicInput): FreshMonth[] {
  const month = monthOf(input.today)
  return Array.from({ length: FRESH_MONTHS }, (_, i) => addMonths(month, i - FRESH_MONTHS + 1)).flatMap((m): FreshMonth[] => {
    const range = monthRange(m)
    if (range.from < input.series.from) return []
    const sum = sumIn(input, range)
    return sum.fresh === null ? [] : [{ month: m, fresh: sum.fresh, back: sum.cohort }]
  })
}
