import { describe, expect, it } from 'vitest'
import { bucketsOf, compareRangeOf, cutRange, expectedOpen, pairOf, quickRanges, rangeText, sumOf } from './period'
import { makeFacts, makeSeries } from './fixtures'

const TODAY = '2026-12-13' // 일요일

describe('기간(period)', () => {
  it('AC-13205.2: 한 달은 앞 달·작년 같은 달과 견준다', () => {
    const nov = { from: '2026-11-01', to: '2026-11-30' }
    expect(compareRangeOf(nov, { kind: 'prev' }, TODAY)).toEqual({ from: '2026-10-01', to: '2026-10-31' })
    expect(compareRangeOf(nov, { kind: 'yoy' }, TODAY)).toEqual({ from: '2025-11-01', to: '2025-11-30' })
    // 2월(28일)도 앞 달 전체와 견준다
    expect(compareRangeOf({ from: '2026-02-01', to: '2026-02-28' }, { kind: 'prev' }, TODAY)).toEqual({ from: '2026-01-01', to: '2026-01-31' })
  })
  it('AC-13205.2: 끝나지 않은 달은 어제까지만, 견주는 달도 같은 날까지만', () => {
    const dec = { from: '2026-12-01', to: '2026-12-31' }
    expect(pairOf(dec, { kind: 'prev' }, TODAY)).toEqual({ now: { from: '2026-12-01', to: '2026-12-12' }, prev: { from: '2026-11-01', to: '2026-11-12' } })
    expect(pairOf(dec, { kind: 'yoy' }, TODAY).prev).toEqual({ from: '2025-12-01', to: '2025-12-12' })
    // 앞 달에 그 날이 없으면 앞 달 끝 날까지
    expect(compareRangeOf({ from: '2026-03-01', to: '2026-03-30' }, { kind: 'prev' }, TODAY)).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })
  it('AC-13205.2: 여러 달은 같은 달 수만큼, 그 밖은 바로 앞 같은 날 수', () => {
    expect(compareRangeOf({ from: '2026-09-01', to: '2026-11-30' }, { kind: 'prev' }, TODAY)).toEqual({ from: '2026-06-01', to: '2026-08-31' })
    expect(compareRangeOf({ from: '2026-11-10', to: '2026-11-19' }, { kind: 'prev' }, TODAY)).toEqual({ from: '2026-10-31', to: '2026-11-09' })
    expect(compareRangeOf({ from: '2026-11-10', to: '2026-11-19' }, { kind: 'yoy' }, TODAY)).toEqual({ from: '2025-11-10', to: '2025-11-19' })
  })
  it('AC-13205.2: 직접 고른 기간은 그대로 쓴다', () => {
    const range = { from: '2026-05-01', to: '2026-05-31' }
    expect(compareRangeOf({ from: '2026-11-01', to: '2026-11-30' }, { kind: 'custom', range }, TODAY)).toEqual(range)
  })
  it('AC-13205.2: 오늘 하루만 고르면 오늘을 쓰고, 앞날은 자른다', () => {
    expect(cutRange({ from: TODAY, to: TODAY }, TODAY)).toEqual({ from: TODAY, to: TODAY })
    expect(cutRange({ from: '2026-12-01', to: '2027-01-31' }, TODAY)).toEqual({ from: '2026-12-01', to: '2026-12-12' })
  })
  it('AC-13211.2: 일·주·월·연 칸으로 나누고 기간 밖은 자른다', () => {
    const range = { from: '2026-11-25', to: '2026-12-08' }
    expect(bucketsOf(range, 'day')).toHaveLength(14)
    expect(bucketsOf(range, 'week').map((b) => [b.key, b.range.from, b.range.to])).toEqual([
      ['2026-11-23', '2026-11-25', '2026-11-29'], ['2026-11-30', '2026-11-30', '2026-12-06'], ['2026-12-07', '2026-12-07', '2026-12-08'],
    ])
    expect(bucketsOf(range, 'month').map((b) => b.key)).toEqual(['2026-11', '2026-12'])
    expect(bucketsOf({ from: '2025-06-01', to: '2026-02-01' }, 'year').map((b) => [b.key, b.label])).toEqual([['2025', '2025년'], ['2026', '2026년']])
  })
  it('AC-13205.2: 빠른 기간은 어제까지이고 달 첫날에는 오늘을 쓴다', () => {
    const ranges = Object.fromEntries(quickRanges(TODAY).map((q) => [q.id, q.range]))
    expect(ranges.thisMonth).toEqual({ from: '2026-12-01', to: '2026-12-12' })
    expect(ranges.lastMonth).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(ranges.d30).toEqual({ from: '2026-11-13', to: '2026-12-12' })
    expect(ranges.m12).toEqual({ from: '2025-12-01', to: '2026-11-30' })
    expect(quickRanges('2026-12-01').find((q) => q.id === 'thisMonth')?.range).toEqual({ from: '2026-12-01', to: '2026-12-01' })
    expect(rangeText({ from: '2026-11-01', to: '2026-11-30' })).toBe('2026년 11월')
    expect(rangeText({ from: '2026-11-03', to: '2026-12-12' })).toBe('2026.11.3 ~ 12.12')
  })
})

describe('기간 합(sumOf)', () => {
  const facts = makeFacts()
  it('AC-13205.1: 합과 문 연 날·쓴 날을 세고, 모르는 값은 0이 아니라 null', () => {
    const series = makeSeries({ from: '2026-11-02', to: '2026-11-08', day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000 }) })
    const sum = sumOf(series, { from: '2026-11-02', to: '2026-11-08' }, facts, TODAY)
    expect(sum.openDays).toBe(6) // 일요일 휴진
    expect(sum.visits).toBe(600)
    expect(sum.back).toBe(540)
    expect(sum.revenue).toBe(30_000_000)
    expect(sum.missing).toBe(0)
    const empty = sumOf(makeSeries({ from: '2026-11-02', to: '2026-11-01', day: () => ({}) }), { from: '2026-11-02', to: '2026-11-08' }, facts, TODAY)
    expect(empty.visits).toBeNull()
    expect(empty.revenue).toBeNull()
    expect(empty.missing).toBe(6)
  })
  it('AC-13205.3: 문 여는 날인데 줄이 없으면 빠진 날, 불러온 기간 안의 빈 날은 휴진이다', () => {
    const series = makeSeries({ from: '2026-11-02', to: '2026-11-07', day: (d) => (d === '2026-11-04' ? null : { visits: 50, fresh: 5, revenue: 1_000_000 }) })
    expect(sumOf(series, { from: '2026-11-02', to: '2026-11-07' }, facts, TODAY).missing).toBe(1)
    const covered = { ...series, covers: [{ from: '2026-11-01', to: '2026-11-30' }] }
    expect(sumOf(covered, { from: '2026-11-02', to: '2026-11-07' }, facts, TODAY).missing).toBe(0)
  })
  it('AC-13205.3: 공휴일·휴진일·진료 없는 요일은 문 여는 날이 아니다', () => {
    expect(expectedOpen('2026-12-25', facts)).toBe(false)
    expect(expectedOpen('2026-12-13', facts)).toBe(false)
    expect(expectedOpen('2026-12-14', facts)).toBe(true)
    expect(expectedOpen('2026-12-14', { ...facts, closedDates: ['2026-12-14'] })).toBe(false)
  })
})
