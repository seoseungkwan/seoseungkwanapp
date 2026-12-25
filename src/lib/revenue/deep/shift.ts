import { addDays, addMonths, monthOf, monthRange, weekStartOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { DeepDay, Measure } from './days'
import { known, measureOf, sumDeep, type DeepSum } from './sum'

// 언제부터 달라졌나 · 계절을 뺀 흐름(spec stats-deep REQ-20905).
// 주마다 값 = 하루 평균(그 주 합 ÷ 진료한 날), 한 번 평균 진료비는 그 주 매출 ÷ 내원. 어느 주를 사이로 앞뒤가 가장 뚜렷하게 갈리는지(두 무리 t값) 찾고,
// 10% 이상이면서 흔들림보다 충분히 클 때만 말한다. 보이는 앞뒤 값은 주 평균의 평균이 아니라 실제 합으로 다시 센 값이다

const WEEKS = 52
const MIN_WEEKS = 12
const MIN_SIDE = 4
const MIN_PCT = 10
const MIN_T = 4

export type WeekPoint = { start: string; value: number | null }
export type Shift = { week: string; before: number; after: number; pct: number }
export type ShiftView = { weeks: WeekPoint[]; found: Shift; why: null } | { weeks: WeekPoint[]; found: null; why: 'none' | 'short' }

/** 하루 평균(한 번 평균 진료비는 매출 ÷ 내원). 빠진 날 · 모르는 날이 있거나 진료한 날이 없으면 null */
function levelOf(sum: DeepSum, measure: Measure): number | null {
  if (!known(sum, measure)) return null
  if (measure === 'fee') return sum.feeVisits === 0 ? null : sum.feeWon / sum.feeVisits
  const value = sum[measure]
  return value === null ? null : value / sum.workDays
}

const mean = (values: readonly number[]) => values.reduce((s, v) => s + v, 0) / values.length
const spread = (values: readonly number[]) => {
  const middle = mean(values)
  return values.reduce((s, v) => s + (v - middle) ** 2, 0)
}

function tOf(before: readonly number[], after: readonly number[]): number {
  const gap = Math.abs(mean(after) - mean(before))
  const wobble = Math.sqrt(((spread(before) + spread(after)) / (before.length + after.length - 2)) * (1 / before.length + 1 / after.length))
  return gap === 0 ? 0 : gap / wobble // 흔들림이 0이면 Infinity
}

/** 끝난 주(월~일) 가운데 마지막 주의 월요일 */
function lastWeekOf(end: string): string {
  const start = weekStartOf(end)
  return addDays(start, 6) === end ? start : addDays(start, -7)
}

export function shiftOf(days: readonly DeepDay[], end: string, measure: Measure, gaps: boolean): ShiftView {
  const last = lastWeekOf(end)
  const all = Array.from({ length: WEEKS }, (_, i) => {
    const start = addDays(last, -7 * (WEEKS - 1 - i))
    const sum = sumDeep(days, { from: start, to: addDays(start, 6) }, gaps)
    return { start, sum, value: levelOf(sum, measure) }
  })
  const weeks = all.map(({ start, value }) => ({ start, value }))
  const usable = all.flatMap(({ start, sum, value }) => (value === null ? [] : [{ start, sum, value }]))
  if (usable.length < MIN_WEEKS) return { weeks, found: null, why: 'short' }

  const values = usable.map(({ value }) => value)
  let best = { at: 0, t: 0 }
  for (let at = MIN_SIDE; at <= values.length - MIN_SIDE; at++) {
    const t = tOf(values.slice(0, at), values.slice(at))
    if (t > best.t) best = { at, t }
  }
  if (best.t < MIN_T) return { weeks, found: null, why: 'none' }
  const real = (part: typeof usable) => {
    const total = (pick: (sum: DeepSum) => number) => part.reduce((s, { sum }) => s + pick(sum), 0)
    return measure === 'fee' ? total((s) => s.feeWon) / total((s) => s.feeVisits) : total((s) => s[measure] ?? 0) / total((s) => s.workDays)
  }
  const before = real(usable.slice(0, best.at))
  const after = real(usable.slice(best.at))
  const pct = before === 0 ? 0 : ((after - before) / before) * 100
  if (Math.abs(pct) < MIN_PCT) return { weeks, found: null, why: 'none' }
  return { weeks, found: { week: usable[best.at]!.start, before, after, pct }, why: null }
}

export type RollPoint = { month: string; value: number | null }
export type RollChange = { fromMonth: string; toMonth: string; from: number; to: number; pct: number | null }
export type RollView = { points: RollPoint[]; change: RollChange | null }

const twelve = (month: string): DateRange => ({ from: monthRange(addMonths(month, -11)).from, to: monthRange(month).to })

/** 끝난 달마다 그 달까지 12달 합 13점. 빠진 날이 들면 그 점은 없다. 점이 둘보다 적으면 change가 null */
export function rollOf(days: readonly DeepDay[], end: string, measure: Measure, gaps: boolean): RollView {
  const last = monthRange(monthOf(end)).to === end ? monthOf(end) : addMonths(monthOf(end), -1)
  const points = Array.from({ length: 13 }, (_, i): RollPoint => {
    const month = addMonths(last, i - 12)
    const sum = sumDeep(days, twelve(month), gaps)
    return { month, value: known(sum, measure) ? measureOf(sum, measure) : null }
  })
  const real = points.flatMap(({ month, value }) => (value === null ? [] : [{ month, value }]))
  if (real.length < 2) return { points, change: null }
  const first = real[0]!
  const final = real[real.length - 1]!
  const pct = first.value === 0 ? null : ((final.value - first.value) / first.value) * 100
  return { points, change: { fromMonth: first.month, toMonth: final.month, from: first.value, to: final.value, pct } }
}
