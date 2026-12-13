import { addDays, addMonths, compareYmd, diffDays, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import { josa } from '@/lib/calendar/josa'
import type { ClinicInput, CostKey, DayRow } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import { costAt, laborOfMonth, wonShort } from './metrics'
import { isHole, isOpenRow, knownDays, sumOf } from './period'

// 앞으로 예상(spec consulting REQ-13208, design.md §8). 모두 추정이다.
// 하루 예상 = 지난 8주 같은 요일 가운데값 × 최근 흐름 × 작년 이맘때 흐름(둘 다 절반만 반영, 15% 넘게는 안 봄)

const BASE_DAYS = 56
const HALF = 28
const MIN_OPEN = 20
const CLIP = 0.15
const LEVEL_ERROR = 0.03 // 범위에 늘 넣는 최소 오차
const Z80 = 1.28 // 열 번 가운데 여덟 번쯤 들어오는 범위
const EPSILON = 1e-6

const holidays: ReadonlySet<string> = new Set(HOLIDAYS)
const KEYS = ['visits', 'fresh', 'revenue'] as const
type Key = (typeof KEYS)[number]
export type Figures = Record<Key, number>
/** sd = 그날 예상이 흔들리는 크기(같은 단위) */
export type ForecastDay = { day: string; low: Figures; high: Figures; sd: Figures } & Figures
export type Band = { mid: number; low: number; high: number }
export type Forecast = {
  days: ForecastDay[]
  total: Record<Key, Band>
  error: { visits: number | null; revenue: number | null } | null // 지난 30일에 맞춰 본 차이(%)
}
export type Why = { why: string }
const ZERO: Figures = { visits: 0, fresh: 0, revenue: 0 }

const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const at = sorted.length >> 1
  return sorted.length % 2 ? sorted[at] : (sorted[at - 1] + sorted[at]) / 2
}
const quantile = (values: readonly number[], q: number): number => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const at = (sorted.length - 1) * q
  const low = Math.floor(at)
  return sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low)
}
const damp = (ratio: number) => 1 + Math.max(-CLIP, Math.min(CLIP, ratio - 1)) / 2
const cut = (n: number) => Math.trunc(n + EPSILON)
const shift = ({ from, to }: DateRange, n: number): DateRange => ({ from: addDays(from, n), to: addDays(to, n) })
const span = (days: readonly DayRow[], { from, to }: DateRange) => days.filter((r) => r.day >= from && r.day <= to && isOpenRow(r))

type Profile = { open: Set<number>; mid: Record<Key, Map<number, number>>; noise: Record<Key, number[]>; rows: DayRow[] }

/** 요일마다 문 여는지(아는 날의 절반 넘게 열었는지)와 가운데값 · 그 값에서 벗어난 정도(비율). 숫자가 안 들어온 날은 쉰 날로 세지 않는다 */
function profileOf(input: ClinicInput, range: DateRange): Profile {
  const closed = new Set(input.facts?.closedDates ?? [])
  const usual = (day: string) => !holidays.has(day) && !closed.has(day)
  const first = input.series.days[0]?.day ?? range.to
  const rows = span(input.series.days, range).filter((r) => usual(r.day))
  const known = knownDays(input.series.days)
  const open = new Set<number>()
  const mid: Profile['mid'] = { visits: new Map(), fresh: new Map(), revenue: new Map() }
  const noise: Profile['noise'] = { visits: [], fresh: [], revenue: [] }
  for (let weekday = 1; weekday <= 7; weekday++) {
    const possible = eachDay({ from: first > range.from ? first : range.from, to: range.to }).filter((d) => weekdayOf(d) === weekday && usual(d) && !isHole(input.series, known, d, input.facts)).length
    const mine = rows.filter((r) => weekdayOf(r.day) === weekday)
    if (possible === 0 || mine.length * 2 < possible) continue
    open.add(weekday)
    for (const key of KEYS) {
      const values = mine.flatMap((r) => (r[key] === null ? [] : [r[key]]))
      const m = median(values)
      if (m === null) continue
      mid[key].set(weekday, m)
      if (m > 0) noise[key].push(...values.map((v) => v / m - 1))
    }
  }
  return { open, mid, noise, rows }
}

/** 지난 1년 공휴일(평소 여는 요일)에 절반 넘게 열었으면 공휴일에도 여는 의원이다 */
function opensOnHolidays(input: ClinicInput, today: string, open: ReadonlySet<number>): boolean {
  const first = input.series.days[0]?.day
  if (first === undefined) return false
  const from = compareYmd(first, addDays(today, -365)) > 0 ? first : addDays(today, -365)
  const days = eachDay({ from, to: addDays(today, -1) }).filter((d) => holidays.has(d) && open.has(weekdayOf(d)))
  const opened = new Set(input.series.days.filter(isOpenRow).map((r) => r.day))
  return days.length > 0 && days.filter((d) => opened.has(d)).length * 2 > days.length
}

/** 평소 값에 견준 크기: Σ실제 ÷ Σ같은 요일 가운데값 */
function levelOf(rows: readonly DayRow[], mids: ReadonlyMap<number, number>, key: Key): number | null {
  let top = 0
  let under = 0
  for (const row of rows) {
    const mid = mids.get(weekdayOf(row.day))
    if (mid === undefined || row[key] === null) continue
    top += row[key]
    under += mid
  }
  return under > 0 ? top / under : null
}

function perDay(rows: readonly DayRow[], key: Key): number | null {
  const known = rows.filter((r) => r[key] !== null)
  return known.length < 10 ? null : known.reduce((s, r) => s + (r[key] ?? 0), 0) / known.length
}

function core(input: ClinicInput, today: string, count: number): { days: ForecastDay[] } | Why {
  const base: DateRange = { from: addDays(today, -BASE_DAYS), to: addDays(today, -1) }
  const profile = profileOf(input, base)
  if (profile.rows.length < MIN_OPEN) return { why: `지난 8주에 숫자가 있는 날이 ${profile.rows.length}일이라 예상하지 않아요. 20일이 넘으면 보여 드려요` }
  const ahead: DateRange = { from: today, to: addDays(today, count - 1) }
  const last = { base: span(input.series.days, shift(base, -364)), ahead: span(input.series.days, shift(ahead, -364)) }
  const half = addDays(today, -HALF)
  const factor = Object.fromEntries(
    KEYS.map((key) => {
      const recent = levelOf(profile.rows.filter((r) => r.day >= half), profile.mid[key], key)
      const before = levelOf(profile.rows.filter((r) => r.day < half), profile.mid[key], key)
      const [was, next] = [perDay(last.base, key), perDay(last.ahead, key)]
      const trend = recent !== null && before ? damp(recent / before) : 1
      const season = was && next !== null ? damp(next / was) : 1
      return [key, trend * season]
    }),
  ) as Figures
  const closed = new Set(input.facts?.closedDates ?? [])
  const onHoliday = opensOnHolidays(input, today, profile.open)
  const days = eachDay(ahead).map((day): ForecastDay => {
    const weekday = weekdayOf(day)
    const open = profile.open.has(weekday) && !closed.has(day) && (!holidays.has(day) || onHoliday)
    const out: ForecastDay = { day, ...ZERO, low: { ...ZERO }, high: { ...ZERO }, sd: { ...ZERO } }
    if (!open) return out
    for (const key of KEYS) {
      const value = (profile.mid[key].get(weekday) ?? 0) * factor[key]
      const noise = profile.noise[key]
      out[key] = cut(value)
      out.low[key] = Math.min(out[key], cut(value * (1 + quantile(noise, 0.2))))
      out.high[key] = Math.max(out[key], cut(value * (1 + quantile(noise, 0.8))))
      out.sd[key] = value * Math.sqrt(noise.reduce((s, e) => s + e * e, 0) / Math.max(1, noise.length))
    }
    return out
  })
  return { days }
}

/** 지난 30일 앞까지만 보고 예상했다면 얼마나 달랐을지(%) */
function backtest(input: ClinicInput): Forecast['error'] {
  const from = addDays(input.today, -30)
  const out = core(input, from, 30)
  if ('why' in out) return null
  const actual = new Map(input.series.days.map((r) => [r.day, r]))
  const errorOf = (key: 'visits' | 'revenue') => {
    let guess = 0
    let real = 0
    for (const d of out.days) {
      const value = actual.get(d.day)?.[key] ?? null
      if (value === null) continue
      guess += d[key]
      real += value
    }
    return real > 0 ? (Math.abs(guess - real) / real) * 100 : null
  }
  return { visits: errorOf('visits'), revenue: errorOf('revenue') }
}

function bandOf(days: readonly ForecastDay[], key: Key, error: number | null): Band {
  const mid = days.reduce((s, d) => s + d[key], 0)
  const level = mid * Math.max(LEVEL_ERROR, (error ?? 0) / 100)
  const width = Z80 * Math.sqrt(days.reduce((s, d) => s + d.sd[key] ** 2, 0) + level * level)
  return { mid, low: Math.max(0, cut(mid - width)), high: cut(mid + width) }
}

/** 오늘부터 days일 예상 */
export function forecast(input: ClinicInput, days = 30): Forecast | Why {
  const out = core(input, input.today, days)
  if ('why' in out) return out
  const error = backtest(input)
  const total = {
    visits: bandOf(out.days, 'visits', error?.visits ?? null),
    fresh: bandOf(out.days, 'fresh', error?.visits ?? null),
    revenue: bandOf(out.days, 'revenue', error?.revenue ?? null),
  }
  return { days: out.days, total, error }
}

// ── 한 달 비용과 다음 달 위험 ─────────────────────────────────

export const COST_NAMES: Record<CostKey, string> = {
  rent: '월세', mgmt: '관리비', interest: '이자', lease: '리스', material: '재료비', outsourcing: '외주비', other: '그 밖의 비용', doctorPay: '원장님 급여', staffPay: '직원 급여',
}

export type MonthCost = {
  known: number // 아는 비용의 합
  parts: { key: CostKey; name: string; won: number }[]
  missing: string[] // 모르는 비용 이름
  ready: boolean // 월세와 직원 급여를 알아서 손익분기를 볼 만함
}

/** 그 달에 드는 비용. 직원 급여는 직원 탭 급여가 먼저(그 달이 없으면 가장 가까운 앞 달) */
export function monthlyCost(input: Pick<ClinicInput, 'facts' | 'costs'>, month: string): MonthCost {
  const row = costAt(input.costs, month)
  const paid = [...(input.facts?.pay ?? [])].filter((p) => p.month <= month && p.staff > 0).sort((a, b) => (a.month < b.month ? 1 : -1))[0]
  const labor = paid ? laborOfMonth(input, paid.month)?.won ?? null : (row?.staffPay ?? null)
  const parts: MonthCost['parts'] = []
  const missing: string[] = []
  for (const key of Object.keys(COST_NAMES) as CostKey[]) {
    const won = key === 'staffPay' ? labor : (row?.[key] ?? null)
    if (won === null) missing.push(COST_NAMES[key])
    else parts.push({ key, name: COST_NAMES[key], won })
  }
  return { known: parts.reduce((s, p) => s + p.won, 0), parts, missing, ready: labor !== null && (row?.rent ?? null) !== null }
}

export type Risk = {
  month: string
  level: 'low' | 'mid' | 'high'
  reasons: string[]
  notes: string[]
  revenue: Band
  goal: number | null
  breakeven: number | null
  lastYear: number | null
}

/** 다음 달 매출 예상을 목표 · 한 달 비용 · 작년 같은 달과 견준다 */
export function nextMonthRisk(input: ClinicInput): Risk | Why {
  const month = addMonths(monthOf(input.today), 1)
  const range = monthRange(month)
  const out = core(input, input.today, diffDays(input.today, range.to) + 1)
  if ('why' in out) return out
  const days = out.days.filter((d) => d.day >= range.from)
  const error = backtest(input)
  const revenue = bandOf(days, 'revenue', error?.revenue ?? null)
  const goal = input.facts?.goals.find((g) => g.month === month)?.revenue ?? null
  const cost = monthlyCost(input, month)
  const year = sumOf(input.series, monthRange(addMonths(month, -12)), input.facts, input.today)
  const lastYear = year.revenueDays >= 15 ? year.revenue : null
  const reasons: string[] = []
  const notes: string[] = []
  let points = 0
  const judge = (under: number, bad: number, worse: number, text: string) => {
    if (revenue.mid >= under * bad) return
    points += revenue.mid < under * worse ? 2 : 1
    reasons.push(text)
  }
  if (goal) judge(goal, 0.9, 0.75, `목표 ${wonShort(goal)}의 ${cut((revenue.mid / goal) * 100)}%로 예상돼요`)
  if (cost.ready) judge(cost.known, 1.05, 1, `한 달 비용 ${wonShort(cost.known)}과 거의 같거나 적어요`)
  else notes.push('비용을 넣으면 볼 수 있어요')
  if (cost.ready && cost.missing.length > 0) notes.push(`${cost.missing.join(' · ')}${josa(cost.missing.at(-1)!, '은/는')} 몰라서 빼고 봤어요`)
  if (lastYear) judge(lastYear, 0.9, 0.8, `작년 같은 달 ${wonShort(lastYear)}보다 ${cut((1 - revenue.mid / lastYear) * 100)}% 적어요`)
  return { month, level: points >= 2 ? 'high' : points === 1 ? 'mid' : 'low', reasons, notes, revenue, goal, breakeven: cost.ready ? cost.known : null, lastYear }
}
