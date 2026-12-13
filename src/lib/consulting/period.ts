import { addDays, addMonths, addMonthsToDay, compareYmd, diffDays, eachDay, monthOf, monthRange, weekdayOf, weekStartOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import type { ClinicFacts, ClinicSeries, Compare, DayRow, TimeUnit } from '@/types/consulting'
import type { DateRange } from '@/types/dates'

// 컨설팅 기간과 기간 합(spec consulting REQ-13205, design.md §5). 자료는 어제까지를 본다(오늘은 아직 덜 찼다)

const holidays: ReadonlySet<string> = new Set(HOLIDAYS)
const min = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const isFirst = (day: string) => day.endsWith('-01')
const isLast = (day: string) => monthRange(monthOf(day)).to === day

export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = []
  for (let m = monthOf(from); m <= monthOf(to); m = addMonths(m, 1)) months.push(m)
  return months
}

/** 아직 안 온 날을 자른다: 어제까지, 어제가 시작보다 앞이면 오늘까지 */
export function cutRange(range: DateRange, today: string): DateRange {
  const yesterday = addDays(today, -1)
  return { from: range.from, to: min(range.to, compareYmd(range.from, yesterday) <= 0 ? yesterday : today) }
}

/** 견줄 기간. 한 달(또는 달 첫날부터 그 달 어느 날까지)은 앞 달·작년 같은 달의 같은 날까지, 여러 달은 같은 달 수, 그 밖은 같은 날 수 */
export function compareRangeOf(range: DateRange, compare: Compare, today: string): DateRange {
  if (compare.kind === 'custom') return compare.range
  const now = cutRange(range, today)
  const yoy = compare.kind === 'yoy'
  if (isFirst(now.from)) {
    const months = monthsBetween(now.from, now.to)
    const shift = yoy ? 12 : months.length
    const from = `${addMonths(months[0], -shift)}-01`
    if (isLast(now.to)) return { from, to: monthRange(addMonths(months[months.length - 1], -shift)).to }
    if (months.length === 1 || yoy) return { from, to: addMonthsToDay(now.to, -shift) }
  }
  if (yoy) return { from: addMonthsToDay(now.from, -12), to: addMonthsToDay(now.to, -12) }
  const days = diffDays(now.from, now.to) + 1
  return { from: addDays(now.from, -days), to: addDays(now.from, -1) }
}

export function pairOf(range: DateRange, compare: Compare, today: string): { now: DateRange; prev: DateRange } {
  return { now: cutRange(range, today), prev: compareRangeOf(range, compare, today) }
}

export type Bucket = { key: string; label: string; range: DateRange }
const short = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8, 10))}`

function bucketKey(day: string, unit: TimeUnit): string {
  if (unit === 'day') return day
  if (unit === 'week') return weekStartOf(day)
  return unit === 'month' ? monthOf(day) : day.slice(0, 4)
}

function bucketLabel(key: string, day: string, unit: TimeUnit): string {
  if (unit === 'month') return `${Number(key.slice(5, 7))}월`
  return unit === 'year' ? `${key}년` : short(day)
}

/** 기간을 일 · 주(월~일) · 달 · 해 칸으로 나눈다. 기간 밖은 자른다 */
export function bucketsOf(range: DateRange, unit: TimeUnit): Bucket[] {
  const buckets: Bucket[] = []
  for (const day of eachDay(range)) {
    const key = bucketKey(day, unit)
    const last = buckets[buckets.length - 1]
    if (last?.key === key) last.range.to = day
    else buckets.push({ key, label: bucketLabel(key, day, unit), range: { from: day, to: day } })
  }
  return buckets
}

/** 기간 글: 한 달이면 '2026년 11월', 아니면 '2026.11.3 ~ 12.12' */
export function rangeText(range: DateRange): string {
  const month = monthOf(range.from)
  if (isFirst(range.from) && range.to === monthRange(month).to) return `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`
  const full = (day: string) => `${day.slice(0, 4)}.${short(day)}`
  if (range.from === range.to) return full(range.from)
  return `${full(range.from)} ~ ${range.from.slice(0, 4) === range.to.slice(0, 4) ? short(range.to) : full(range.to)}`
}

export type QuickRange = { id: 'thisMonth' | 'lastMonth' | 'd7' | 'd30' | 'd90' | 'm3' | 'm12' | 'ytd'; name: string; range: DateRange }

export function quickRanges(today: string): QuickRange[] {
  const month = monthOf(today)
  const lastEnd = monthRange(addMonths(month, -1)).to
  const days = (n: number): DateRange => ({ from: addDays(today, -n), to: addDays(today, -1) })
  return [
    { id: 'thisMonth', name: '이번 달', range: cutRange({ from: `${month}-01`, to: today }, today) },
    { id: 'lastMonth', name: '지난달', range: monthRange(addMonths(month, -1)) },
    { id: 'd7', name: '최근 7일', range: days(7) },
    { id: 'd30', name: '최근 30일', range: days(30) },
    { id: 'd90', name: '최근 90일', range: days(90) },
    { id: 'm3', name: '지난 3달', range: { from: `${addMonths(month, -3)}-01`, to: lastEnd } },
    { id: 'm12', name: '지난 12달', range: { from: `${addMonths(month, -12)}-01`, to: lastEnd } },
    { id: 'ytd', name: '올해', range: cutRange({ from: `${today.slice(0, 4)}-01-01`, to: today }, today) },
  ]
}

export type OpenRule = Pick<ClinicFacts, 'hours' | 'closedDates'>

/** 병원 정보로 보아 문 여는 날인가(공휴일 · 휴진일 · 진료 없는 요일은 아님). 병원 정보를 모르면 일요일만 쉰다고 본다 */
export function expectedOpen(day: string, rule: OpenRule | null): boolean {
  if (holidays.has(day)) return false
  if (rule === null) return weekdayOf(day) !== 7
  return rule.hours[weekdayOf(day) - 1] != null && !rule.closedDates.includes(day)
}

/** 문 연 날 = 내원이나 매출이 1 이상 */
export const isOpenRow = (row: DayRow) => (row.visits ?? 0) > 0 || (row.revenue ?? 0) > 0

const SUNAP_KEYS = ['visits', 'fresh', 'back', 'block', 'pt', 'rsvFresh', 'blockFresh', 'blockBack'] as const
export type SunapSum = { days: number } & Record<(typeof SUNAP_KEYS)[number], number>
export type CohortSum = { n: number; back: number; days: number }
export type KindSum = { id: string; name: string; n: number; came: number; noshow: number; cancel: number; moved: number }
/** 기간 합. null = 그 값을 아는 날이 하루도 없음 */
export type Sum = {
  range: DateRange
  openDays: number
  missing: number // 문 여는 날인데 숫자가 안 들어온 날
  roughDays: number // 참고 금액으로 센 날
  visits: number | null
  visitDays: number
  fresh: number | null
  freshDays: number
  back: number | null
  revenue: number | null
  revenueDays: number // 매출을 아는 문 연 날
  pair: { days: number; visits: number; revenue: number } // 내원과 매출을 둘 다 아는 날
  split: { days: number; insured: number; nonPay: number; other: number; revenue: number } | null
  cohort: Record<7 | 14 | 30, CohortSum>
  sunap: SunapSum | null
  kinds: KindSum[] // 오늘 전 예약만, 많은 차례
}

const within = <T extends { day: string }>(rows: readonly T[], { from, to }: DateRange) => rows.filter((r) => r.day >= from && r.day <= to)
const emptyCohort = (): CohortSum => ({ n: 0, back: 0, days: 0 })

function addRow(sum: Sum, row: DayRow, today: string): void {
  const open = isOpenRow(row)
  if (open) sum.openDays++
  if (row.rough) sum.roughDays++
  if (row.visits !== null) {
    sum.visits = (sum.visits ?? 0) + row.visits
    if (open) sum.visitDays++
  }
  if (row.fresh !== null) {
    sum.fresh = (sum.fresh ?? 0) + row.fresh
    if (open) sum.freshDays++
  }
  if (row.back !== null) sum.back = (sum.back ?? 0) + row.back
  if (row.revenue !== null) {
    sum.revenue = (sum.revenue ?? 0) + row.revenue
    if (open) sum.revenueDays++
  }
  if (open && row.visits !== null && row.revenue !== null) {
    sum.pair.days++
    sum.pair.visits += row.visits
    sum.pair.revenue += row.revenue
  }
  if (row.revenue !== null && row.insured !== null && row.nonPay !== null) {
    sum.split ??= { days: 0, insured: 0, nonPay: 0, other: 0, revenue: 0 }
    sum.split.days++
    sum.split.insured += row.insured
    sum.split.nonPay += row.nonPay
    sum.split.other += row.other ?? 0
    sum.split.revenue += row.revenue
  }
  // 재방문은 그 날수가 다 지난 날만(덜 지난 날을 넣으면 낮게 나온다)
  for (const [n, back] of [[7, row.back7], [14, row.back14], [30, row.back30]] as const) {
    if (row.cohort === null || back === null || compareYmd(addDays(row.day, n), today) >= 0) continue
    sum.cohort[n].n += row.cohort
    sum.cohort[n].back += back
    sum.cohort[n].days++
  }
  if (row.sunap !== null) {
    sum.sunap ??= { days: 0, visits: 0, fresh: 0, back: 0, block: 0, pt: 0, rsvFresh: 0, blockFresh: 0, blockBack: 0 }
    sum.sunap.days++
    for (const key of SUNAP_KEYS) sum.sunap[key] += row.sunap[key]
  }
}

function kindsOf(series: ClinicSeries, range: DateRange, today: string): KindSum[] {
  const kinds = new Map<string, KindSum>()
  for (const a of within(series.appts, range)) {
    if (compareYmd(a.day, today) >= 0) continue
    const k = kinds.get(a.kindId) ?? { id: a.kindId, name: a.kind, n: 0, came: 0, noshow: 0, cancel: 0, moved: 0 }
    k.name = a.kind
    for (const key of ['n', 'came', 'noshow', 'cancel', 'moved'] as const) k[key] += a[key]
    kinds.set(a.kindId, k)
  }
  return [...kinds.values()].sort((a, b) => b.n - a.n)
}

/** 문 여는 날인데 숫자가 안 들어온 날인가. 불러온 기간 안인데 줄이 없으면 쉰 날이다 */
export const isHole = (series: Pick<ClinicSeries, 'covers'>, known: ReadonlySet<string>, day: string, rule: OpenRule | null): boolean =>
  !known.has(day) && expectedOpen(day, rule) && !series.covers.some((c) => c.from <= day && day <= c.to)

/** 내원이나 매출을 아는 날 */
export const knownDays = (rows: readonly DayRow[]): ReadonlySet<string> => new Set(rows.filter((r) => r.visits !== null || r.revenue !== null).map((r) => r.day))

export function sumOf(series: ClinicSeries, range: DateRange, rule: OpenRule | null, today: string): Sum {
  const sum: Sum = {
    range, openDays: 0, missing: 0, roughDays: 0, visits: null, visitDays: 0, fresh: null, freshDays: 0, back: null, revenue: null, revenueDays: 0,
    pair: { days: 0, visits: 0, revenue: 0 }, split: null, cohort: { 7: emptyCohort(), 14: emptyCohort(), 30: emptyCohort() }, sunap: null,
    kinds: kindsOf(series, range, today),
  }
  const rows = within(series.days, range)
  for (const row of rows) addRow(sum, row, today)
  const known = knownDays(rows)
  for (const day of eachDay(range)) if (compareYmd(day, today) < 0 && isHole(series, known, day, rule)) sum.missing++
  return sum
}
