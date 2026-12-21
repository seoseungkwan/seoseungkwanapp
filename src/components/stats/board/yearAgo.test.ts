import { describe, expect, it } from 'vitest'
import { RX_PERIOD, RX_PERIOD_LAST } from '@/components/stats/board/fixtures/rx'
import type { BoardPeriod } from '@/types/statsBoard'
import { monthYearAgo, yearAgoOf } from './yearAgo'

// 처방 골라 보기 표에 '작년 같은 달보다' 칸을 붙일 때(rx-pick-yoy AC-17601.1 · AC-17601.3). 기간은 지어낸 값이다

const YOY = RX_PERIOD_LAST.yoy!
const with_ = (over: Partial<BoardPeriod>): BoardPeriod => ({ ...RX_PERIOD_LAST, ...over })

describe('AC-17601.1 · AC-17601.3 달 하나를 바로 앞과 견줄 때만', () => {
  it('AC-17601.1: 여러 날에서 지난달 · 이번 달 · 그 달(mYYYY-MM)을 고르면 작년 같은 날들이다', () => {
    expect(yearAgoOf(RX_PERIOD_LAST)).toEqual(YOY)
    expect(yearAgoOf(with_({ key: 'this' }))).toEqual(YOY)
    expect(yearAgoOf(with_({ key: 'm2026-11' }))).toEqual(YOY)
  })

  it('AC-17601.1: 한 달 보기(span month)도 작년 같은 날들이다', () => {
    expect(yearAgoOf(with_({ key: 'custom', span: 'month' }))).toEqual(YOY)
  })

  it('AC-17601.3: 달 하나가 아닌 기간 · 하루 · 한 주는 없다', () => {
    expect(yearAgoOf({ ...RX_PERIOD, yoy: { from: '2025-11-05', to: '2025-12-04' } })).toBeNull()
    for (const key of ['q7d', 'q90d', 'q12m', 'ytd', 'custom'] as const) expect(yearAgoOf(with_({ key })), key).toBeNull()
    expect(yearAgoOf(with_({ span: 'day' }))).toBeNull()
    expect(yearAgoOf(with_({ span: 'week' }))).toBeNull()
  })

  it('AC-17601.3: 이미 작년과 견주면(작년 같은 때 · 비교할 달이 작년 같은 날들) 없다', () => {
    expect(yearAgoOf(with_({ prev: YOY, prevName: '작년 같은 때', vs: 'year' }))).toBeNull()
    expect(yearAgoOf(with_({ key: 'custom', span: 'month', prev: { ...YOY }, prevName: '2025년 11월' }))).toBeNull()
    // 윤년 2월: 비교할 달(작년 2월 1–29일)과 열두 달 앞 같은 날들(2월 1–28일)은 끝날만 다르다 — 같은 달이다
    const feb = with_({ key: 'custom', span: 'month', range: { from: '2025-02-01', to: '2025-02-28' }, prev: { from: '2024-02-01', to: '2024-02-29' }, yoy: { from: '2024-02-01', to: '2024-02-28' } })
    expect(yearAgoOf(feb)).toBeNull()
  })

  it('AC-17601.3: 작년 같은 날들이 없으면 없다', () => {
    expect(yearAgoOf(with_({ yoy: null }))).toBeNull()
  })
})

// stats-restore AC-17701.7: 달 하나의 작년 같은 날들은 통계 탭 한 달 보기 · 달 고르기(매출 · 의원 비교)가 이 함수 하나로 정한다
describe('AC-17701.7 달 하나의 작년 같은 날들(monthYearAgo)', () => {
  it('AC-17701.7: 다 찬 달은 작년 그 달 통째다 — 윤년 2월이 끼면 29일 · 28일까지', () => {
    expect(monthYearAgo({ from: '2025-02-01', to: '2025-02-28' })).toEqual({ from: '2024-02-01', to: '2024-02-29' })
    expect(monthYearAgo({ from: '2024-02-01', to: '2024-02-29' })).toEqual({ from: '2023-02-01', to: '2023-02-28' })
    expect(monthYearAgo({ from: '2026-11-01', to: '2026-11-30' })).toEqual({ from: '2025-11-01', to: '2025-11-30' })
  })

  it('AC-17701.7: 끝나지 않은 달(1일 ~ 끝난 날)은 작년 그 달 1일 ~ 같은 날이다', () => {
    expect(monthYearAgo({ from: '2025-02-01', to: '2025-02-10' })).toEqual({ from: '2024-02-01', to: '2024-02-10' })
    expect(monthYearAgo({ from: '2026-12-01', to: '2026-12-20' })).toEqual({ from: '2025-12-01', to: '2025-12-20' })
  })
})
