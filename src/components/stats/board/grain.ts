import { addDays, compareYmd, diffDays, eachDay, monthOf, monthRange, weekdayOf, weekStartOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { BoardGrain, BoardPeriod } from '@/types/statsBoard'

// 그래프 칸(stats-restore AC-17705.5, design.md §2). 42 묶음 그래프 · 43 처방 그래프가 같은 칸을 쓴다. 순수 함수다.
// 나눔은 환자 탭 칸(patientBuckets)과 같다: 31일 이하 일별, 92일 이하 월요일 시작 주별(첫 칸 이름은 기간 첫날), 그 밖 월별.
// 다른 점은 칸을 골라 받을 수 있고(period.grain), 숫자 표 · 풍선에 쓸 긴 이름과 기간 밖 날이 걸친 칸(일부)을 함께 준다

const WEEKDAYS = '월화수목금토일'
const DAY_MAX = 31
const WEEK_MAX = 92

const monthNumber = (ymd: string) => Number(ymd.slice(5, 7))
const dayNumber = (ymd: string) => Number(ymd.slice(8, 10))
const md = (ymd: string) => `${monthNumber(ymd)}/${dayNumber(ymd)}`
const longDate = (ymd: string) => `${monthNumber(ymd)}월 ${dayNumber(ymd)}일`
const later = (a: string, b: string) => (compareYmd(a, b) >= 0 ? a : b)
const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const monthIndex = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1
const monthAt = (index: number) => `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`

/** 보는 기간의 그래프 칸: 고른 칸(period.grain)이 있으면 그것, 없으면 기간 길이로 */
export function graphGrain(period: Pick<BoardPeriod, 'range' | 'grain'>): BoardGrain {
  if (period.grain !== undefined) return period.grain
  const length = diffDays(period.range.from, period.range.to) + 1
  return length <= DAY_MAX ? 'day' : length <= WEEK_MAX ? 'week' : 'month'
}

/**
 * labels = 아래 칸 이름(일 `M/D` · 주 그 주 첫날 `M/D` · 달 `M월`), longs = 긴 이름(일 `11월 2일 (월)` · 주 기간 안으로 자른 `11월 2일 – 11월 8일` · 달 `2026년 11월`),
 * indexOf = 그날의 칸 차례(기간 밖 -1), partial = 그 칸이 기간 밖 날에 걸침(주 · 달이 기간 처음 · 끝에서 잘림)
 */
export type GrainBuckets = { grain: BoardGrain; labels: string[]; longs: string[]; indexOf(day: string): number; partial(i: number): boolean }

export function grainBuckets(range: DateRange, grain: BoardGrain): GrainBuckets {
  const { from, to } = range
  const inside = (day: string) => compareYmd(day, from) >= 0 && compareYmd(day, to) <= 0
  if (grain === 'day') {
    const days = eachDay(range)
    return {
      grain,
      labels: days.map(md),
      longs: days.map((day) => `${longDate(day)} (${WEEKDAYS[weekdayOf(day) - 1]})`),
      indexOf: (day) => (inside(day) ? diffDays(from, day) : -1),
      partial: () => false,
    }
  }
  if (grain === 'week') {
    const head = weekStartOf(from)
    const spans: DateRange[] = []
    for (let start = head; compareYmd(start, to) <= 0; start = addDays(start, 7)) spans.push({ from: start, to: addDays(start, 6) })
    return {
      grain,
      labels: spans.map((span) => md(later(span.from, from))),
      longs: spans.map((span) => {
        const a = later(span.from, from)
        const b = earlier(span.to, to)
        return a === b ? longDate(a) : `${longDate(a)} – ${longDate(b)}`
      }),
      indexOf: (day) => (inside(day) ? diffDays(head, weekStartOf(day)) / 7 : -1),
      partial: (i) => {
        const span = spans[i]
        return span !== undefined && (compareYmd(span.from, from) < 0 || compareYmd(span.to, to) > 0)
      },
    }
  }
  const first = monthIndex(monthOf(from))
  const months: string[] = []
  for (let at = first; at <= monthIndex(monthOf(to)); at++) months.push(monthAt(at))
  return {
    grain,
    labels: months.map((month) => `${Number(month.slice(5, 7))}월`),
    longs: months.map((month) => `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`),
    indexOf: (day) => (inside(day) ? monthIndex(monthOf(day)) - first : -1),
    partial: (i) => {
      const month = months[i]
      if (month === undefined) return false
      const span = monthRange(month)
      return compareYmd(span.from, from) < 0 || compareYmd(span.to, to) > 0
    },
  }
}
