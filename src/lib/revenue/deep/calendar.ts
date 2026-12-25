import { addDays, weekStartOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { valueOf, type DeepDay, type Measure } from './days'

// 1년 달력 · 가장 많았던 날과 적었던 날(spec stats-deep REQ-20904)

export const CALENDAR_WEEKS = 53

export type CalendarLevel = 0 | 1 | 2 | 3 | 4 | 5
/** work 진료한 날 · off 쉰 날 · none 저장된 줄이 없는 날 · future 끝 날 뒤 */
export type CalendarCell = { day: string; kind: 'work' | 'off' | 'none' | 'future'; level: CalendarLevel; value: number | null; data: DeepDay | null }
export type YearCalendar = {
  weeks: { start: string; cells: CalendarCell[] }[]
  /** 단계 2~5가 시작하는 값 */
  steps: number[]
}

/** 고르게 나눈 경계(같은 값은 늘 같은 쪽). 값이 없으면 빈 목록 */
export function cutsOf(values: readonly number[], parts: number): number[] {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length === 0 ? [] : Array.from({ length: parts - 1 }, (_, k) => sorted[Math.floor((sorted.length * (k + 1)) / parts)]!)
}
export const stepOf = (value: number, cuts: readonly number[]) => cuts.filter((cut) => value >= cut).length

/** 끝 날이 든 주까지 53주(월~일). 의사랑(gaps 거짓)은 저장된 첫 날부터 줄이 없는 날을 쉰 날로 본다 */
export function calendarOf(days: readonly DeepDay[], end: string, measure: Measure, gaps = true): YearCalendar {
  const byDay = new Map(days.map((day) => [day.day, day]))
  const since = days[0]?.day ?? end
  const first = addDays(weekStartOf(end), -7 * (CALENDAR_WEEKS - 1))
  const list = days.filter(({ day, work }) => work && day >= first && day <= end)
  const steps = cutsOf(
    list.flatMap((day) => valueOf(day, measure) ?? []),
    5,
  )
  const cellOf = (day: string): CalendarCell => {
    const data = byDay.get(day) ?? null
    if (day > end) return { day, kind: 'future', level: 0, value: null, data: null }
    if (data === null) return { day, kind: gaps || day < since ? 'none' : 'off', level: 0, value: null, data }
    if (!data.work) return { day, kind: 'off', level: 0, value: null, data }
    const value = valueOf(data, measure)
    return { day, kind: 'work', level: value === null ? 0 : ((stepOf(value, steps) + 1) as CalendarLevel), value, data }
  }
  const weeks = Array.from({ length: CALENDAR_WEEKS }, (_, i) => {
    const start = addDays(first, 7 * i)
    return { start, cells: Array.from({ length: 7 }, (_d, k) => cellOf(addDays(start, k))) }
  })
  return { weeks, steps }
}

export type RankedDay = { day: DeepDay; value: number }

/** 진료한 날 가운데 큰 n날 · 작은 n날. 같은 값이면 새 날이 먼저다 */
export function rankOf(days: readonly DeepDay[], range: DateRange, measure: Measure, n: number): { top: RankedDay[]; bottom: RankedDay[] } {
  const list = days.flatMap((day): RankedDay[] => {
    const value = day.work && day.day >= range.from && day.day <= range.to ? valueOf(day, measure) : null
    return value === null ? [] : [{ day, value }]
  })
  const newer = (a: RankedDay, b: RankedDay) => (a.day.day < b.day.day ? 1 : -1)
  const pick = (sign: 1 | -1) => [...list].sort((a, b) => sign * (b.value - a.value) || newer(a, b)).slice(0, n)
  return { top: pick(1), bottom: pick(-1) }
}
