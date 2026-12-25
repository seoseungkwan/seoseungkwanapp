import { eachDay } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { compare } from '../summary'
import type { DeepDay, DeepSplit, Measure } from './days'

// 깊이 보기 기간 합(spec stats-deep REQ-20902). 합 · 진료한 날 · 한 번 평균 진료비는 summary.ts의 sumPeriod · perVisit과 같은 값이다(시험이 견준다).
// 다른 것 하나: 매출을 모르는 날도 접수 · 신환은 센다. 대신 모르는 날 수를 함께 줘 견주는 글을 막는다(known)

export type DeepSum = {
  workDays: number
  /** 진료한 날 가운데 접수를 아는 날 · 매출을 아는 날(하루 평균을 나누는 수) */
  visitDays: number
  wonDays: number
  visits: number | null
  fresh: number | null
  /** 재진 = 내원 − 신환 */
  back: number | null
  revenue: number | null
  /** 매출과 접수를 둘 다 아는 날의 매출 · 접수(한 번 평균 진료비) */
  feeWon: number
  feeVisits: number
  /** 나눔이 있는 날만. total = 그 날들의 매출 */
  split: DeepSplit | null
  card: number | null
  transfer: number | null
  cash: number | null
  receivable: number | null
  /** 비트 병원에서 줄이 없는 날 수(의사랑은 늘 0) */
  holes: number
  /** 의사랑에서 열흘 넘게 이어서 줄이 없음(쉰 날이라고 보기 어려움) */
  thin: boolean
  noRevenue: number
  noVisits: number
  /** 매출은 알지만 급여 · 비급여로 못 나눈 날 */
  noSplit: number
}

const LONG_GAP = 10
const EPSILON = 1e-9

/** 소수 첫째 자리에서 버린 글자(components/charts/format.ts truncatedOne과 같은 규칙, 부호 없음) */
export const one = (n: number) => (Math.trunc(Math.abs(n) * 10 + EPSILON) / 10).toFixed(1)

const add = (sum: number | null, value: number | null) => (value === null ? sum : (sum ?? 0) + value)

/** 고른 날들의 합(빠진 날은 세지 않음). strict = 쉰 날 줄도 매출을 알아야 하는가(비트) */
export function addUp(list: readonly DeepDay[], strict = true): DeepSum {
  const sum: DeepSum = {
    workDays: 0,
    visitDays: 0,
    wonDays: 0,
    visits: null,
    fresh: null,
    back: null,
    revenue: null,
    feeWon: 0,
    feeVisits: 0,
    split: null,
    card: null,
    transfer: null,
    cash: null,
    receivable: null,
    holes: 0,
    thin: false,
    noRevenue: 0,
    noVisits: 0,
    noSplit: 0,
  }
  const split: DeepSplit = { insurer: 0, selfPay: 0, noncovered: 0, other: 0, total: 0 }
  for (const day of list) {
    if (day.work) {
      sum.workDays++
      if (day.visits !== null) sum.visitDays++
      if (day.revenue !== null) sum.wonDays++
    }
    sum.visits = add(sum.visits, day.visits)
    sum.fresh = add(sum.fresh, day.fresh)
    sum.revenue = add(sum.revenue, day.revenue)
    sum.card = add(sum.card, day.card)
    sum.transfer = add(sum.transfer, day.transfer)
    sum.cash = add(sum.cash, day.cash)
    sum.receivable = add(sum.receivable, day.receivable)
    if (day.revenue === null && (day.work || strict)) sum.noRevenue++
    if ((day.visits === null || day.fresh === null) && (day.work || strict)) sum.noVisits++
    if (day.revenue !== null && day.visits !== null) {
      sum.feeWon += day.revenue
      sum.feeVisits += day.visits
    }
    if (day.split === null) {
      if (day.revenue !== null) sum.noSplit++
      continue
    }
    split.insurer += day.split.insurer
    split.selfPay += day.split.selfPay
    split.noncovered += day.split.noncovered
    split.other += day.split.other
    split.total += day.split.total
  }
  sum.split = split.total === 0 ? null : split
  sum.back = sum.visits === null || sum.fresh === null ? null : sum.visits - sum.fresh
  return sum
}

/** gaps = 줄이 없는 날을 빠진 날로 세는가(비트 참 · 의사랑 거짓, AC-20902.3) */
export function sumDeep(days: readonly DeepDay[], range: DateRange, gaps: boolean): DeepSum {
  const list = days.filter(({ day }) => day >= range.from && day <= range.to)
  const sum = addUp(list, gaps)
  const have = new Set(list.map(({ day }) => day))
  let run = 0
  for (const day of eachDay(range)) {
    run = have.has(day) ? 0 : run + 1
    if (run > 0 && gaps) sum.holes++
    if (run > LONG_GAP && !gaps) sum.thin = true
  }
  return sum
}

/** 한 번 평균 진료비(perVisit과 같음, 원 미만 버림) */
export const feeOf = ({ feeWon, feeVisits }: Pick<DeepSum, 'feeWon' | 'feeVisits'>): number | null => (feeVisits === 0 ? null : Math.floor(feeWon / feeVisits))

export const measureOf = (sum: DeepSum, measure: Measure): number | null => (measure === 'fee' ? feeOf(sum) : sum[measure])

/** 진료한 날 하루 평균(실수). 그 숫자를 아는 날로만 나눠, 모르는 날이 평균을 낮추지 않는다. 아는 날이 없으면 null */
export function perDay(sum: DeepSum, what: 'visits' | 'fresh' | 'revenue'): number | null {
  const days = what === 'revenue' ? sum.wonDays : sum.visitDays
  const value = sum[what]
  return value === null || days === 0 ? null : value / days
}

/** 비율 %(실수). 나눌 값이 0 · 모름이면 null */
export const rateOf = (part: number | null, whole: number | null): number | null => (part === null || whole === null || whole === 0 ? null : (part / whole) * 100)

/** 비급여 비율: 나눔이 있는 날의 비급여 ÷ 그 날들의 매출 */
export const nonPayRate = ({ split }: DeepSum): number | null => (split === null ? null : rateOf(split.noncovered, split.total))

/** 그 기간 그 숫자를 빠짐없이 아는가. 아니면 견주지 않는다 */
export function known(sum: DeepSum, measure: Measure): boolean {
  if (sum.holes > 0 || sum.thin || sum.workDays === 0) return false
  if (measure !== 'revenue' && sum.noVisits > 0) return false
  return measure === 'visits' || measure === 'fresh' || sum.noRevenue === 0
}

/** 앞 기간보다 몇 %(소수 첫째 자리 버림). 어느 쪽이든 빠진 날 · 모르는 날이 있거나 앞 값이 0이면 null */
export function changeOf(now: DeepSum, before: DeepSum, measure: Measure): number | null {
  if (!known(now, measure) || !known(before, measure)) return null
  return compare(measureOf(now, measure), measureOf(before, measure))?.rate ?? null
}
