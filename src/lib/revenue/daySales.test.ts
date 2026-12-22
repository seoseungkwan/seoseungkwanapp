import { describe, expect, it } from 'vitest'
import type { RevenueDayRow } from '@/types/revenue'
import { daySalesOf, readDaySales } from './daySales'

// 하루 매출 합계 세 숫자 (specs/dash-money REQ-18702, design.md 2절). 금액은 모두 지어낸 값이다
const row = (over: Partial<RevenueDayRow> = {}): RevenueDayRow => ({
  date: '2026-12-22',
  visits: 81,
  newPatients: 10,
  returnVisits: 71,
  total: 7_290_000,
  insurer: 3_000_000,
  copay: 1_060_000,
  noncovered: 3_200_000,
  otherTotal: 30_000,
  cash: 100_000,
  card: 4_000_000,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
  ...over,
})
const NO_SPLIT = { insurer: null, copay: null, noncovered: null, otherTotal: null }

describe('daySalesOf', () => {
  it('AC-18702.1: 총액 · 급여(청구액 + 본인부담) · 비급여 세 숫자만 남긴다', () => {
    expect(daySalesOf(row())).toEqual({ total: 7_290_000, pay: 4_060_000, non: 3_200_000 })
  })

  it('AC-18702.1: 나눔을 모르거나 합이 안 맞는 날은 급여 · 비급여가 null이다', () => {
    const only = { total: 7_290_000, pay: null, non: null }
    expect(daySalesOf(row({ ...NO_SPLIT, splitUnconfirmed: true }))).toEqual(only)
    expect(daySalesOf(row({ noncovered: 1 }))).toEqual(only)
  })

  it('AC-18702.1: 확인 필요인 날은 참고 금액이 총액이고, 그것도 모르면 매출이 없는 것이다', () => {
    const unsure = row({ ...NO_SPLIT, total: null, cash: null, card: null, transfer: null, receivableIn: null, unconfirmed: true })
    expect(daySalesOf({ ...unsure, roughTotal: -50_000 })).toEqual({ total: -50_000, pay: null, non: null })
    expect(daySalesOf(unsure)).toBeNull()
    expect(daySalesOf({ ...unsure, roughTotal: null })).toBeNull()
  })

  it('AC-18702.1: 쉬는 날의 0원도 그대로 0이다', () => {
    expect(daySalesOf(row({ total: 0, insurer: 0, copay: 0, noncovered: 0, otherTotal: 0 }))).toEqual({ total: 0, pay: 0, non: 0 })
  })
})

describe('readDaySales', () => {
  it('AC-18703.1: 서버에서 온 값이 정해 둔 모양이면 새 객체로 준다', () => {
    expect(readDaySales({ total: 1, pay: 2, non: null })).toEqual({ total: 1, pay: 2, non: null })
  })

  it.each([null, undefined, [], 'x', 3, {}, { total: 1 }, { total: null, pay: 1, non: 1 }, { total: '1', pay: 1, non: 1 }, { total: 1.5, pay: 1, non: 1 }, { total: 1, pay: '2', non: 1 }, { total: 1, pay: 1 }])(
    'AC-18703.1: 모양이 다르면 없는 것으로 본다: %j',
    (value) => {
      expect(readDaySales(value)).toBeNull()
    },
  )
})
