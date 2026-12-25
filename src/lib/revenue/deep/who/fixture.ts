import { monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { MonthSections } from '@/types/payload'
import type { RevenueDayRow } from '@/types/revenue'
import { dayRevenue } from '../../summary'
import type { SavedSections } from './book'

// 환자 보기 시험 · 화면 사진 자료(specs/stats-deep-who). 모두 지어낸 숫자다: 달마다 접수 합은 그 달 하루 줄(madeYears)과 맞춘다

const AGES = ['10세 미만', '10대', '20대', '30대', '40대', '50대', '60대', '70대', '80세 이상', '생년월일 없음'] as const
/** 나이대마다 차지하는 무게. 요즘(2026-08부터)은 40대가 줄고 60대 · 70대가 늘었다 */
const WEIGHTS = [2, 5, 8, 12, 20, 22, 18, 10, 4, 0]
const LATE_WEIGHTS = [2, 5, 7, 11, 14, 21, 23, 14, 5, 0]
/** 8시 ~ 20시 접수 무게 */
const HOURS = [2, 16, 13, 11, 3, 8, 11, 10, 9, 7, 5, 0, 0]
const LATE_HOURS = [2, 13, 11, 10, 4, 8, 10, 10, 10, 11, 8, 0, 0]
const LATE = '2026-08'
/** 이 달부터 두 분이 진료했다 */
export const DUO_FROM = '2026-02'
export const [DOC_A, DOC_B] = ['가나다', '라마바']
export const SAVED_AT = '2026-12-24T11:20:00+00:00'

/** 합을 무게대로 나누고 나머지는 무게가 가장 큰 칸에 */
function split(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0)
  const parts = weights.map((weight) => Math.floor((total * weight) / sum))
  const top = weights.indexOf(Math.max(...weights))
  parts[top]! += total - parts.reduce((a, b) => a + b, 0)
  return parts
}

export function madeSections(rows: readonly RevenueDayRow[], month: string, partial = false): MonthSections {
  const { from, to } = monthRange(month)
  const days = rows.filter(({ date }) => date >= from && date <= to)
  const late = month >= LATE
  const weekdays = Array.from({ length: 7 }, () => 0)
  const openDays = [...weekdays]
  for (const { date, visits } of days) {
    if (!visits) continue
    weekdays[weekdayOf(date) - 1]! += visits
    openDays[weekdayOf(date) - 1]!++
  }
  const visits = weekdays.reduce((a, b) => a + b, 0)
  // 한 분이 온 횟수가 조금씩 달라지게(2.1 ~ 2.5번)
  const people = Math.floor((visits * 10) / (21 + (Number(month.slice(5)) % 5)))
  const won = days.reduce((sum, row) => sum + (dayRevenue(row) ?? 0), 0)
  const [share, fresh] = [late ? 40 : 30, days.reduce((sum, row) => sum + (row.newPatients ?? 0), 0)]
  const part = (total: number) => Math.floor((total * share) / 100)
  return {
    v: 1,
    month,
    partial,
    mix: { people, age: split(people, late ? LATE_WEIGHTS : WEIGHTS).map((n, i) => ({ name: AGES[i]!, people: n })), insurance: [], town: [] },
    hours: { openDays, weekdays, hours: split(visits, late ? LATE_HOURS : HOURS), unknown: 0 },
    doctors:
      month < DUO_FROM
        ? []
        : [
            { name: DOC_A, patients: people - part(people) + 12, newPatients: fresh - part(fresh), amount: won - part(won) },
            { name: DOC_B, patients: part(people), newPatients: part(fresh), amount: part(won) },
          ],
  }
}

/** 하루 줄에 든 달마다 하나(마지막 달은 덜 끝난 달) */
export function madeMonths(rows: readonly RevenueDayRow[], savedAt = SAVED_AT): SavedSections[] {
  const last = rows.at(-1)!.date
  return [...new Set(rows.map(({ date }) => date.slice(0, 7)))].map((month) => ({ month, savedAt, sections: madeSections(rows, month, monthRange(month).to > last) }))
}
