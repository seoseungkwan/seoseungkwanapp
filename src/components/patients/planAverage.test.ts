import { describe, expect, it } from 'vitest'
import { eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DayExpect, PlanCounts } from '@/types/patients'
import { avgMonths, avgTitle, avgWanted, planAverage, rowText } from './planAverage'

// 안 오심 평균의 셈(specs/fu-late REQ-15803). 수는 모두 지어낸 값이다. 오늘은 2026-12-14(월)

const TODAY = '2026-12-14'
const OFF = '2026-10-05' // 월요일인데 오실 분이 없던 날(쉰 날)
/** 9 ~ 11월 월 ~ 토마다 진료 2 · 주사 1, 그날 오심 1 · 늦게 1 · 안 오심 1. 일요일과 OFF는 없다 */
function monthOf(month: string, over: Partial<DayExpect> = {}): DayExpect[] {
  return eachDay(monthRange(month))
    .filter((day) => weekdayOf(day) !== 7 && day !== OFF)
    .map((day) => ({ day, visit: 2, inject: 1, therapy: 1, due: 0, came: 1, missed: 2, late: 1, ...over }))
}
const MONTHS: PlanCounts['months'] = new Map(['2026-09', '2026-10', '2026-11'].map((month) => [month, monthOf(month)] as const))
const LIST = avgMonths(TODAY, '3')

describe('AC-15803 평균 셈', () => {
  it('AC-15803.1 기간은 지난달까지 꽉 찬 달이고, 늦게 왔는지 보려고 그 뒤 달(오늘 달까지)도 바란다', () => {
    expect(LIST).toEqual(['2026-09', '2026-10', '2026-11'])
    expect(avgMonths(TODAY, '12')).toEqual(['2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'])
    expect(avgWanted(TODAY, '3')).toEqual(['2026-09', '2026-10', '2026-11', '2026-12'])
    expect(avgTitle(LIST)).toBe('2026년 9월 ~ 11월 안 오심 평균')
    expect(avgTitle(avgMonths(TODAY, '12'))).toBe('2025년 12월 ~ 2026년 11월 안 오심 평균')
  })

  it('AC-15803.1 한 달 평균은 기간의 합을 달 수로 나눈다. 안 오신 분은 늦게 오신 분을 뺀 수이고 비율은 안 오신 분 ÷ 오실 분이다', () => {
    const result = planAverage(MONTHS, LIST)!
    // 월 ~ 토 77일(9월 26 · 10월 26 · 11월 25)
    expect(result.month).toEqual({ expected: 77, came: 77 / 3, late: 77 / 3, missed: 77 / 3, rate: 1 / 3 })
    expect(rowText(result.month)).toEqual(['77명', '25.7명', '25.7명', '25.7명', '33.3%'])
  })

  it('AC-15803.3 한 주 평균은 월요일부터 일요일까지 7일이 모두 기간 안인 주만 센다', () => {
    // 9월 7일 주 ~ 11월 23일 주: 12주, 그 안의 오실 분이 있던 날 71일
    const { week } = planAverage(MONTHS, LIST)!
    expect(week).toEqual({ expected: (71 * 3) / 12, came: 71 / 12, late: 71 / 12, missed: 71 / 12, rate: 1 / 3 })
    expect(rowText(week!)).toEqual(['17.8명', '5.9명', '5.9명', '5.9명', '33.3%'])
  })

  it('AC-15803.2 요일별 하루 평균은 오실 분이 있던 날만 나눈다. 그런 날이 없는 요일은 줄이 없다', () => {
    const { weekdays } = planAverage(MONTHS, LIST)!
    expect(weekdays.map(({ weekday }) => weekday)).toEqual([1, 2, 3, 4, 5, 6])
    // 월요일은 13번 가운데 쉰 하루를 빼고 12일로 나눈다
    expect(weekdays[0]).toEqual({ weekday: 1, days: 12, row: { expected: 3, came: 1, late: 1, missed: 1, rate: 1 / 3 } })
    expect(rowText(weekdays[0]!.row)).toEqual(['3명', '1명', '1명', '1명', '33.3%'])
  })

  it('AC-15803.4 한 달이라도 안 읽었거나 늦게 오셨는지 모르면 평균이 없다. 오실 분이 0이면 비율은 –다', () => {
    expect(planAverage(new Map([...MONTHS].slice(1)), LIST)).toBeNull()
    expect(planAverage(new Map([...MONTHS, ['2026-10', monthOf('2026-10', { late: undefined })]]), LIST)).toBeNull()
    const empty = planAverage(new Map(LIST.map((month) => [month, []] as const)), LIST)!
    expect(rowText(empty.month)).toEqual(['0명', '0명', '0명', '0명', '–'])
    expect(empty.weekdays).toEqual([])
  })
})
