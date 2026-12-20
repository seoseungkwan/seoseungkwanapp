import { assert, describe, expect, it } from 'vitest'
import type { DayPayload } from '@/types/payload'
import * as view from './view'

const TODAY = '2026-12-05'
const week = view.statsRange(TODAY, '7d') // 11/28~12/4

function day(date: string, patients: number, partial = false): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: date,
    partial,
    totals: { patients, newPatients: 0, returning: patients, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
  }
}

function visits(input: view.StatsInput) {
  assert('periodVisits' in view && typeof view.periodVisits === 'function', 'stats/view.ts에 periodVisits(input) 구현이 필요합니다')
  return view.periodVisits(input)
}

describe('AC-17113.2 통계 머리말의 기간 내원 수', () => {
  it('AC-17113.2 고른 기간 첫날과 끝날의 합은 하루 평균과 다르고 앞뒤 기간은 빠진다', () => {
    const first = day(week.current.from, 17)
    const last = day(week.current.to, 29)
    const input = { range: week, days: [day(week.previous.to, 90), first, last, day(TODAY, 51)], covered: [week.current] }
    const average = view.summaryCells(input).find((cell) => cell.key === 'average')
    expect(average).toMatchObject({ label: '하루 평균 내원', value: 23 })
    const total = visits(input)
    expect(total).toBe(first.totals.patients + last.totals.patients)
    expect(total).not.toBe(average?.value)
  })

  it('AC-17113.2 덜 끝난 날도 읽은 만큼 더하고 평균 칸은 끝난 날만 센다', () => {
    const days = [day('2026-12-03', 40), day('2026-12-04', 7, true)]
    const input = { range: week, days, covered: [{ from: '2026-12-03', to: '2026-12-03' }] }
    expect(view.summaryCells(input).find((cell) => cell.key === 'average')?.value).toBe(40)
    expect(visits(input)).toBe(47)
  })

  it('AC-17113.2 고른 날이 아직 읽는 중인 오늘 한 칸뿐이어도 그 수를 쓴다', () => {
    const range = view.rangeOf(TODAY, { kind: 'custom', unit: 'day', from: TODAY, to: TODAY }, false)
    expect(visits({ range, days: [day(TODAY, 13, true)], covered: [] })).toBe(13)
  })

  it('AC-17113.2 최근 12달은 같은 달의 여러 날과 덜 끝난 이번 달을 모두 더한다', () => {
    const range = view.statsRange(TODAY, '12m')
    const days = [day('2025-12-31', 100), day('2026-11-02', 11), day('2026-11-30', 21), day(TODAY, 5, true)]
    expect(visits({ range, days, covered: [{ from: '2026-11-01', to: '2026-11-30' }] })).toBe(37)
  })

  it('AC-17113.2 내원이 0건인 칸이 있으면 0이다', () => {
    expect(visits({ range: week, days: [day(week.current.to, 0)], covered: [week.current] })).toBe(0)
  })

  it('AC-17113.2 자료가 한 칸도 없으면 null이다', () => {
    expect(visits({ range: week, days: [], covered: [] })).toBeNull()
  })

  it('AC-17113.2 비교 기간에만 자료가 있으면 고른 기간을 모두 읽었어도 null이다', () => {
    expect(visits({ range: week, days: [day(week.previous.to, 64)], covered: [week.previous, week.current] })).toBeNull()
  })
})
