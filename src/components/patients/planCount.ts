import { formatCount } from '@/components/charts/format'
import { addDays, addMonths, compareYmd, eachDay, monthOf, monthRange, weekdayOf, weekRange, weekStartOf } from '@/lib/analytics/dates'
import { HOLIDAY_NAMES } from '@/lib/analytics/holidays'
import type { DateRange } from '@/types/dates'
import type { DayExpect, PlanCounts } from '@/types/patients'
import { lateKnown } from './laterReads'
import { dayLabel } from './periods'

// 예정 인원(spec plan-count REQ-14907, 시안 docs/mockups/plan-count)의 날짜 셈. 순수 모듈이고 오늘은 인자로 받는다.
// 보는 쪽(a)과 비교할 쪽(b)의 값은 그 쪽의 첫날이다: 하루는 그날, 한 주는 월요일, 한 달은 1일.
// 읽지 않은 달은 모름(null)이고 읽은 달에서 빠진 날은 0이다(PlanCounts.months). 모름을 0으로 바꾸지 않는다

export type PlanUnit = 'day' | 'week' | 'month'
export type PlanSide = 'a' | 'b'
/** 빠른 고르기: last 지난주 같은 요일 · 지난주 · 지난달, eve 바로 전날(하루만), year 작년 같은 때 */
export type PlanRel = 'last' | 'eve' | 'year'
/** rel = 눌린 빠른 고르기(비교할 쪽을 직접 골랐으면 null), cal = 달력에 보이는 달(YYYY-MM) */
export type PlanPick = { unit: PlanUnit; a: string; b: string; rel: PlanRel | null; cal: string }
export type PlanSum = Omit<DayExpect, 'day'>

export const PLAN_UNITS: readonly (readonly [PlanUnit, string])[] = [
  ['day', '하루'],
  ['week', '한 주'],
  ['month', '한 달'],
]
export const PLAN_RELS: Record<PlanUnit, readonly (readonly [PlanRel, string])[]> = {
  day: [
    ['last', '지난주 같은 요일'],
    ['eve', '바로 전날'],
    ['year', '작년 같은 요일'],
  ],
  week: [
    ['last', '지난주'],
    ['year', '작년 같은 주'],
  ],
  month: [
    ['last', '지난달'],
    ['year', '작년 같은 달'],
  ],
}

const MONTHS_BACK = 36
const MONTHS_AHEAD = 12
const YEAR_DAYS = 364 // 같은 요일이 되게 52주
const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']

// ── 한 쪽의 범위와 한도 ─────────────────────────────────────

/** 쉬는 날(일요일 · 공휴일)이면 이름(이름 없는 일요일은 빈 글), 아니면 null */
export const restOf = (day: string): string | null => HOLIDAY_NAMES[day] ?? (weekdayOf(day) === 7 ? '' : null)

const firstOf = (unit: PlanUnit, day: string) => (unit === 'day' ? day : unit === 'week' ? weekStartOf(day) : `${monthOf(day)}-01`)

export const spanOf = (unit: PlanUnit, first: string): DateRange => (unit === 'day' ? { from: first, to: first } : unit === 'week' ? weekRange(first) : monthRange(monthOf(first)))

/** 그날이 든 쪽(둘 다면 보는 쪽). 달력 두 곳이 같이 쓴다 */
export function markOf({ unit, a, b }: Pick<PlanPick, 'unit' | 'a' | 'b'>, day: string): PlanSide | null {
  const holds = (first: string) => {
    const { from, to } = spanOf(unit, first)
    return compareYmd(day, from) >= 0 && compareYmd(day, to) <= 0
  }
  return holds(a) ? 'a' : holds(b) ? 'b' : null
}

/** 물을 수 있는 달: 오늘에서 36달 앞 ~ 12달 뒤 */
export function planLimits(today: string): DateRange {
  const month = monthOf(today)
  return { from: monthRange(addMonths(month, -MONTHS_BACK)).from, to: monthRange(addMonths(month, MONTHS_AHEAD)).to }
}

/** 그 쪽의 날이 다 한도 안인가(주는 일곱 날 모두) */
export function within(unit: PlanUnit, first: string, today: string): boolean {
  const limits = planLimits(today)
  const { from, to } = spanOf(unit, first)
  return compareYmd(from, limits.from) >= 0 && compareYmd(to, limits.to) <= 0
}

const shift = (unit: PlanUnit, first: string, n: number) => (unit === 'month' ? `${addMonths(monthOf(first), n)}-01` : addDays(first, unit === 'week' ? 7 * n : n))

/** ◀ ▶ 한 칸. 하루는 쉬는 날을 건너뛴다. 한도 밖이면 null */
export function stepFrom(unit: PlanUnit, first: string, dir: -1 | 1, today: string): string | null {
  for (let next = shift(unit, first, dir); within(unit, next, today); next = shift(unit, next, dir)) {
    if (unit !== 'day' || restOf(next) === null) return next
  }
  return null
}

/** 빠른 고르기가 가리키는 비교할 쪽. 한도 밖이면 null */
export function relFrom(unit: PlanUnit, a: string, rel: PlanRel, today: string): string | null {
  if (rel === 'eve') return stepFrom('day', a, -1, today)
  const b = unit === 'month' ? shift('month', a, rel === 'year' ? -12 : -1) : addDays(a, rel === 'year' ? -YEAR_DAYS : -7)
  return within(unit, b, today) ? b : null
}

// ── 고른 것 바꾸기(AC-14907.2 · AC-14907.3) ─────────────────

/** 바로 가기 [어제] · [오늘] · [내일]처럼. 값은 그 쪽이 든 날이다. 어제가 쉬는 날이면 그 앞 진료일이다(spec fu-missed AC-15504.4) */
export function jumpsOf(unit: PlanUnit, today: string): [string, string][] {
  if (unit === 'day') {
    const before = stepFrom('day', today, -1, today) ?? today
    return [[before === addDays(today, -1) ? '어제' : '지난 진료일', before], ['오늘', today], ['내일', addDays(today, 1)]]
  }
  if (unit === 'week') return [['지난주', addDays(today, -7)], ['이번 주', today], ['다음 주', addDays(weekStartOf(today), 7)]]
  return [['지난달', `${addMonths(monthOf(today), -1)}-01`], ['이번 달', today], ['다음 달', `${addMonths(monthOf(today), 1)}-01`]]
}

/** 처음 보는 쪽: 내일 · 이번 주 · 이번 달, 비교할 쪽은 지난주 같은 요일 · 지난주 · 지난달 */
export function startPick(unit: PlanUnit, today: string): PlanPick {
  const day = unit === 'day' ? addDays(today, 1) : today
  const a = firstOf(unit, day)
  return { unit, a, b: relFrom(unit, a, 'last', today) ?? a, rel: 'last', cal: monthOf(day) }
}

/** 보는 쪽 고르기(날은 그 쪽이 든 아무 날). 빠른 고르기가 켜져 있으면 비교할 쪽이 따라온다. 따라갈 곳이 한도 밖이면 비교할 쪽은 두고 풀린다 */
export function pickA(pick: PlanPick, day: string, today: string): PlanPick {
  const a = firstOf(pick.unit, day)
  const b = pick.rel === null ? null : relFrom(pick.unit, a, pick.rel, today)
  return { ...pick, a, cal: monthOf(day), ...(b === null ? { rel: null } : { b }) }
}

/** 비교할 쪽을 직접 고르면 빠른 고르기가 풀린다 */
export const pickB = (pick: PlanPick, day: string): PlanPick => ({ ...pick, b: firstOf(pick.unit, day), rel: null })

export function pickRel(pick: PlanPick, rel: PlanRel, today: string): PlanPick {
  const b = relFrom(pick.unit, pick.a, rel, today)
  return b === null ? pick : { ...pick, b, rel }
}

/** 달력에서 날 누르기: 보는 쪽이 그 날(주)이 된다. 한 달을 보던 중이면 하루로 바뀐다. 달력은 그대로다 */
export const openDay = (pick: PlanPick, day: string, today: string): PlanPick => ({
  ...pickA(pick.unit === 'month' ? { ...pick, unit: 'day', rel: 'last' } : pick, day, today),
  cal: pick.cal,
})

export const turnCal = (pick: PlanPick, month: string): PlanPick => ({ ...pick, cal: month })

/** 이 화면을 그리는 데 필요한 달: 보는 쪽 → 달력 → 비교할 쪽(읽을 차례) */
export function monthsOf({ unit, a, b, cal }: PlanPick): string[] {
  const ends = (first: string) => {
    const { from, to } = spanOf(unit, first)
    return [monthOf(from), monthOf(to)]
  }
  return [...new Set([...ends(a), cal, ...ends(b)])]
}

// ── 이름 ──────────────────────────────────────────────────

const yearOf = (day: string, today: string) => (day.slice(0, 4) === today.slice(0, 4) ? '' : `${day.slice(0, 4)}년 `)
const monthNumber = (day: string) => Number(day.slice(5, 7))
const dayNumber = (day: string) => Number(day.slice(8, 10))
const slashDay = (day: string) => `${monthNumber(day)}/${dayNumber(day)}`

export const monthTitle = (month: string) => `${month.slice(0, 4)}년 ${monthNumber(month)}월`

/** 날짜 단추 글: 12월 15일 (화) · 12월 14일 ~ 20일 · 2026년 12월 */
export function longName(unit: PlanUnit, first: string, today: string): string {
  if (unit === 'month') return monthTitle(first)
  if (unit === 'day') return `${yearOf(first, today)}${dayLabel(first)}`
  const { to } = spanOf('week', first)
  const month = monthOf(to) === monthOf(first) ? '' : `${monthNumber(to)}월 `
  return `${yearOf(first, today)}${monthNumber(first)}월 ${dayNumber(first)}일 ~ ${month}${dayNumber(to)}일`
}

/** 숫자 옆 · 범례 글: 12월 8일 (화) · 12/7 주 · 11월 */
export function shortName(unit: PlanUnit, first: string, today: string): string {
  if (unit === 'day') return longName('day', first, today)
  return `${yearOf(first, today)}${unit === 'week' ? `${slashDay(first)} 주` : `${monthNumber(first)}월`}`
}

/** 달력 줄: 월~일 일곱 날씩, 그 달이 든 주만 */
export function calendarWeeks(month: string): string[][] {
  const { from, to } = monthRange(month)
  const weeks: string[][] = []
  for (let monday = weekStartOf(from); compareYmd(monday, to) <= 0; monday = addDays(monday, 7)) weeks.push(eachDay(weekRange(monday)))
  return weeks
}

// ── 세기 ──────────────────────────────────────────────────

type Months = PlanCounts['months']

/** 그날의 수. 읽지 않은 달이면 null */
export function countOf(months: Months, day: string): DayExpect | null {
  const days = months.get(monthOf(day))
  if (days === undefined) return null
  // 늦게 오신 분까지 센 달이면 빠진 날도 늦게 오신 분 0이다(spec fu-late)
  return days.find((one) => one.day === day) ?? { day, visit: 0, inject: 0, therapy: 0, due: 0, came: 0, missed: 0, ...(lateKnown(days) ? { late: 0 } : {}) }
}

/** 날마다 센 수의 합. 하루라도 모르면 null. 늦게 오신 분은 하루라도 모르면 없다 */
export function sumOf(months: Months, range: DateRange): PlanSum | null {
  const sum: PlanSum = { visit: 0, inject: 0, therapy: 0, due: 0, came: 0, missed: 0 }
  let late: number | undefined = 0
  for (const day of eachDay(range)) {
    const count = countOf(months, day)
    if (count === null) return null
    sum.visit += count.visit
    sum.inject += count.inject
    sum.therapy += count.therapy
    sum.due += count.due
    sum.came += count.came
    sum.missed += count.missed
    late = late === undefined || count.late === undefined ? undefined : late + count.late
  }
  return late === undefined ? sum : { ...sum, late }
}

/** 안 오신 분(그 뒤로도 아직 안 오신 분) = 그날 안 오신 분 - 늦게 오신 분. 늦게 왔는지 모르면 null */
export const stillMissed = (count: { missed: number; late?: number } | null): number | null => (count === null || count.late === undefined ? null : count.missed - count.late)

/** 쉬는 날로 보일 날인가: 일요일 · 공휴일이고 진료 · 주사 예정이 보이지 않을 때. 예정이 있으면 수를 보인다(AC-14907.4) */
export function isClosed(months: Months, day: string): boolean {
  const count = countOf(months, day)
  return restOf(day) !== null && (count === null || count.visit + count.inject === 0)
}

export const deltaText = (a: number, b: number) => (a === b ? '같음' : `${a > b ? '▲' : '▼'} ${formatCount(Math.abs(a - b))}`)

// ── 견줌 줄 ────────────────────────────────────────────────

/** rest 쉬는 날 · none 그 달에 없는 날(2월의 29일 뒤) · null 모름 */
export type PairValue = { visit: number; inject: number } | 'rest' | 'none' | null
export type PairRow = { name: string; sub: string; a: PairValue; b: PairValue }

const pairOf = (sum: PlanSum | null): PairValue => sum && { visit: sum.visit, inject: sum.inject }

export function pairRows({ unit, a, b }: PlanPick, months: Months): PairRow[] {
  if (unit === 'day') {
    const [x, y] = [a, b].map((day) => countOf(months, day))
    const row = (name: string, visit: 0 | 1, inject: 0 | 1): PairRow => {
      const part = (count: DayExpect | null) => count && { visit: count.visit * visit, inject: count.inject * inject }
      return { name, sub: '', a: part(x), b: part(y) }
    }
    return [row('오실 분', 1, 1), row('진료', 1, 0), row('주사', 0, 1)]
  }
  if (unit === 'week') {
    const value = (day: string): PairValue => (isClosed(months, day) ? 'rest' : pairOf(countOf(months, day)))
    return WEEKDAYS.map((weekday, i) => {
      const [x, y] = [addDays(a, i), addDays(b, i)]
      return { name: `${weekday}요일`, sub: `${slashDay(x)} · ${slashDay(y)}`, a: value(x), b: value(y) }
    }).filter((row, i) => i < 6 || row.a !== 'rest' || row.b !== 'rest')
  }
  return [0, 7, 14, 21, 28]
    .map((start) => {
      const value = (first: string): PairValue => {
        const { to } = spanOf('month', first)
        const from = addDays(first, start)
        if (compareYmd(from, to) > 0) return 'none'
        return pairOf(sumOf(months, { from, to: start === 28 ? to : addDays(from, 6) }))
      }
      return { name: `${start + 1}일~${start === 28 ? '끝' : `${start + 7}일`}`, sub: '', a: value(a), b: value(b) }
    })
    .filter((row) => row.a !== 'none' || row.b !== 'none')
}

// ── 명단으로 가기(AC-14907.6) ───────────────────────────────

/** F/U 명단으로 열 기간(오늘부터). 다 지난 기간이면 null */
export function listRange({ from, to }: DateRange, today: string): DateRange | null {
  if (compareYmd(to, today) < 0) return null
  return { from: compareYmd(from, today) < 0 ? today : from, to }
}
