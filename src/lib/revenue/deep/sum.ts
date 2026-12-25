import { addDays, diffDays } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { compare } from '../summary'
import type { DeepDay, DeepSplit, Measure } from './days'

// 깊이 보기 기간 합(spec stats-deep REQ-20902). 합 · 진료한 날 · 한 번 평균 진료비는 summary.ts의 sumPeriod · perVisit과 같은 값이다(시험이 견준다).
// 다른 것 하나: 매출을 모르는 날도 접수 · 신환은 센다. 대신 모르는 날 수를 함께 줘 그 숫자를 쓰는 견줌만 막는다(known, AC-20902.5)

export type DeepSum = {
  workDays: number
  /** 진료한 날 가운데 접수를 아는 날 · 신환을 아는 날 · 매출을 아는 날(하루 평균을 나누는 수) */
  visitDays: number
  freshDays: number
  wonDays: number
  visits: number | null
  fresh: number | null
  /** 재진 = 내원 − 신환. 둘 가운데 하나라도 모르는 날이 있으면 null */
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
  /** 의사랑에서 쉰 날이라고 보기 어려운 빈 자리가 걸침: 열흘 넘게 이어서 줄이 없음 · 저장된 첫 날보다 앞이 사흘 넘게 듦 */
  thin: boolean
  noRevenue: number
  noVisits: number
  noFresh: number
  /** 매출은 알지만 급여 · 비급여로 못 나눈 날 · 카드 · 현금을 모르는 날 */
  noSplit: number
  noPaid: number
}

const LONG_GAP = 10
const LATE_START = 3
const EPSILON = 1e-9

/** 소수 첫째 자리에서 버린 글자(components/charts/format.ts truncatedOne과 같은 규칙, 부호 없음) */
export const one = (n: number) => (Math.trunc(Math.abs(n) * 10 + EPSILON) / 10).toFixed(1)

const add = (sum: number | null, value: number | null) => (value === null ? sum : (sum ?? 0) + value)

/** 고른 날들의 합(빠진 날은 세지 않음). strict = 쉰 날 줄도 매출을 알아야 하는가(비트) */
export function addUp(list: readonly DeepDay[], strict = true): DeepSum {
  const sum: DeepSum = {
    workDays: 0,
    visitDays: 0,
    freshDays: 0,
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
    noFresh: 0,
    noSplit: 0,
    noPaid: 0,
  }
  const split: DeepSplit = { insurer: 0, selfPay: 0, noncovered: 0, other: 0, total: 0 }
  for (const day of list) {
    if (day.work) {
      sum.workDays++
      if (day.visits !== null) sum.visitDays++
      if (day.fresh !== null) sum.freshDays++
      if (day.revenue !== null) sum.wonDays++
    }
    sum.visits = add(sum.visits, day.visits)
    sum.fresh = add(sum.fresh, day.fresh)
    sum.revenue = add(sum.revenue, day.revenue)
    sum.card = add(sum.card, day.card)
    sum.transfer = add(sum.transfer, day.transfer)
    sum.cash = add(sum.cash, day.cash)
    sum.receivable = add(sum.receivable, day.receivable)
    if (day.work || strict) {
      if (day.revenue === null) sum.noRevenue++
      if (day.visits === null) sum.noVisits++
      if (day.fresh === null) sum.noFresh++
    }
    if (day.revenue !== null && day.card === null) sum.noPaid++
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
  sum.back = sum.visits === null || sum.fresh === null || sum.noVisits > 0 || sum.noFresh > 0 ? null : sum.visits - sum.fresh
  return sum
}

/** 의사랑: 기간에 걸친 빈 자리가 쉰 날로 보기에 너무 긴가. 빈 자리는 기간 밖까지 이어서 잰다(AC-20902.3) */
function isThin(days: readonly DeepDay[], { from, to }: DateRange): boolean {
  const first = days[0]?.day
  if (first === undefined || diffDays(from, first) > LATE_START) return true
  return days.some(({ day }, i) => {
    const next = days[i + 1]?.day ?? addDays(to, 1)
    return day < to && next > from && diffDays(day, next) - 1 > LONG_GAP && addDays(next, -1) >= from
  })
}

/** days는 저장된 날 전부(날짜 차례). gaps = 줄이 없는 날을 빠진 날로 세는가(비트 참 · 의사랑 거짓, AC-20902.3) */
export function sumDeep(days: readonly DeepDay[], range: DateRange, gaps: boolean): DeepSum {
  const list = days.filter(({ day }) => day >= range.from && day <= range.to)
  const sum = addUp(list, gaps)
  if (gaps) sum.holes = diffDays(range.from, range.to) + 1 - list.length
  else sum.thin = isThin(days, range)
  return sum
}

/** 한 번 평균 진료비(perVisit과 같음, 원 미만 버림) */
export const feeOf = ({ feeWon, feeVisits }: Pick<DeepSum, 'feeWon' | 'feeVisits'>): number | null => (feeVisits === 0 ? null : Math.floor(feeWon / feeVisits))

export const measureOf = (sum: DeepSum, measure: Measure): number | null => (measure === 'fee' ? feeOf(sum) : sum[measure])

/** 진료한 날 하루 평균(실수). 그 숫자를 아는 날로만 나눠, 모르는 날이 평균을 낮추지 않는다. 아는 날이 없으면 null */
export function perDay(sum: DeepSum, what: 'visits' | 'fresh' | 'revenue'): number | null {
  const days = what === 'revenue' ? sum.wonDays : what === 'fresh' ? sum.freshDays : sum.visitDays
  const value = sum[what]
  return value === null || days === 0 ? null : value / days
}

/** 비율 %(실수). 나눌 값이 0 · 모름이면 null */
export const rateOf = (part: number | null, whole: number | null): number | null => (part === null || whole === null || whole === 0 ? null : (part / whole) * 100)

/** 비급여 비율: 나눔이 있는 날의 비급여 ÷ 그 날들의 매출 */
export const nonPayRate = ({ split }: DeepSum): number | null => (split === null ? null : rateOf(split.noncovered, split.total))

/** 견주려면 빠짐없이 알아야 하는 것: 볼 숫자 넷 · back 재진(내원과 신환) · split 급여 나눔 · paid 카드 · 현금 */
export type Need = Measure | 'back' | 'split' | 'paid'

/** 그 기간 그 숫자를 빠짐없이 아는가. 아니면 그 숫자는 견주지 않는다(다른 숫자를 모르는 것은 상관없다) */
export function known(sum: DeepSum, need: Need): boolean {
  if (sum.holes > 0 || sum.thin || sum.workDays === 0) return false
  if (need === 'visits') return sum.noVisits === 0
  if (need === 'fresh') return sum.noFresh === 0
  if (need === 'back') return sum.noVisits === 0 && sum.noFresh === 0
  if (sum.noRevenue > 0) return false
  if (need === 'fee') return sum.noVisits === 0
  return need === 'revenue' || (need === 'split' ? sum.noSplit : sum.noPaid) === 0
}

/** 앞 기간보다 몇 %(소수 첫째 자리 버림). 어느 쪽이든 빠진 날 · 모르는 날이 있거나 앞 값이 0 · 음수(환불)면 null */
export function changeOf(now: DeepSum, before: DeepSum, measure: Measure): number | null {
  if (!known(now, measure) || !known(before, measure)) return null
  const base = measureOf(before, measure)
  return base === null || base <= 0 ? null : (compare(measureOf(now, measure), base)?.rate ?? null)
}
