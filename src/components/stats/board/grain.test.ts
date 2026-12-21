import { describe, expect, it } from 'vitest'
import { patientBuckets } from '@/lib/analytics/board/patients'
import type { BoardPeriod } from '@/types/statsBoard'
import { grainBuckets, graphGrain } from './grain'

// 그래프 칸 규칙(stats-restore AC-17705.5, design.md §2): 42 묶음 그래프 · 43 처방 그래프 칸. 순수 함수. 날짜는 모두 지어낸 기간이다

const NOV = { from: '2026-11-01', to: '2026-11-30' }
const periodOf = (range: { from: string; to: string }, grain?: BoardPeriod['grain']): BoardPeriod => ({
  key: 'custom',
  name: '고른 기간',
  range,
  prev: null,
  prevName: '비교 기간',
  yoy: null,
  partial: false,
  savedAt: null,
  today: '2026-12-21',
  ...(grain === undefined ? {} : { grain }),
})

describe('AC-17705.5 그래프 칸 정하기(graphGrain)', () => {
  it('AC-17705.5: period.grain이 없으면 31일 이하 일별 · 92일 이하 주별 · 그 밖 월별이다', () => {
    expect(graphGrain(periodOf(NOV))).toBe('day')
    expect(graphGrain(periodOf({ from: '2026-01-01', to: '2026-01-31' }))).toBe('day') // 31일
    expect(graphGrain(periodOf({ from: '2026-01-01', to: '2026-02-01' }))).toBe('week') // 32일
    expect(graphGrain(periodOf({ from: '2026-01-01', to: '2026-04-02' }))).toBe('week') // 92일
    expect(graphGrain(periodOf({ from: '2026-01-01', to: '2026-04-03' }))).toBe('month') // 93일
    expect(graphGrain(periodOf({ from: '2026-12-21', to: '2026-12-21' }))).toBe('day') // 하루
  })

  it('AC-17705.5: period.grain이 있으면 기간 길이와 상관없이 그것이다', () => {
    expect(graphGrain(periodOf(NOV, 'week'))).toBe('week')
    expect(graphGrain(periodOf(NOV, 'month'))).toBe('month')
    expect(graphGrain(periodOf({ from: '2026-01-01', to: '2026-12-20' }, 'day'))).toBe('day')
  })
})

describe('AC-17705.5 그래프 칸 나누기(grainBuckets)', () => {
  it('AC-17705.5: 일별 칸 이름은 M/D, 긴 이름은 요일까지, 기간 밖 날은 -1, 일부 칸이 없다', () => {
    const b = grainBuckets({ from: '2026-11-01', to: '2026-11-03' }, 'day')
    expect(b.grain).toBe('day')
    expect(b.labels).toEqual(['11/1', '11/2', '11/3'])
    expect(b.longs).toEqual(['11월 1일 (일)', '11월 2일 (월)', '11월 3일 (화)'])
    expect(b.indexOf('2026-11-01')).toBe(0)
    expect(b.indexOf('2026-11-03')).toBe(2)
    expect(b.indexOf('2026-10-31')).toBe(-1)
    expect(b.indexOf('2026-11-04')).toBe(-1)
    expect([0, 1, 2].map((i) => b.partial(i))).toEqual([false, false, false])
  })

  it('AC-17705.5: 주별은 월요일 시작이고 첫 칸 이름은 기간 첫날, 기간 밖 날이 걸친 칸은 일부다', () => {
    const b = grainBuckets(NOV, 'week') // 2026-11-01은 일요일
    expect(b.labels).toEqual(['11/1', '11/2', '11/9', '11/16', '11/23', '11/30'])
    expect(b.longs).toEqual(['11월 1일', '11월 2일 – 11월 8일', '11월 9일 – 11월 15일', '11월 16일 – 11월 22일', '11월 23일 – 11월 29일', '11월 30일'])
    expect(b.indexOf('2026-11-01')).toBe(0)
    expect(b.indexOf('2026-11-02')).toBe(1)
    expect(b.indexOf('2026-11-08')).toBe(1)
    expect(b.indexOf('2026-11-30')).toBe(5)
    expect(b.indexOf('2026-12-01')).toBe(-1)
    expect(b.labels.map((_, i) => b.partial(i))).toEqual([true, false, false, false, false, true])
  })

  it('AC-17705.5: 월별 칸 이름은 M월, 긴 이름은 해까지, 달 처음 · 끝이 잘린 칸은 일부다', () => {
    const year = grainBuckets({ from: '2026-01-01', to: '2026-12-20' }, 'month')
    expect(year.labels).toEqual(['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'])
    expect(year.longs[0]).toBe('2026년 1월')
    expect(year.indexOf('2026-03-15')).toBe(2)
    expect(year.labels.map((_, i) => year.partial(i))).toEqual([...Array(11).fill(false), true])
    const cross = grainBuckets({ from: '2025-12-15', to: '2026-02-10' }, 'month')
    expect(cross.labels).toEqual(['12월', '1월', '2월'])
    expect(cross.longs).toEqual(['2025년 12월', '2026년 1월', '2026년 2월'])
    expect([0, 1, 2].map((i) => cross.partial(i))).toEqual([true, false, true])
    expect(cross.indexOf('2026-01-31')).toBe(1)
  })

  it('AC-17705.5: 기간 길이로 고른 칸은 patientBuckets와 같은 나눔이다', () => {
    for (const range of [NOV, { from: '2026-01-01', to: '2026-03-31' }, { from: '2025-12-21', to: '2026-12-20' }, { from: '2026-09-03', to: '2026-12-02' }]) {
      const mine = grainBuckets(range, graphGrain(periodOf(range)))
      const theirs = patientBuckets(range)
      expect(mine.grain).toBe(theirs.bucket)
      expect(mine.labels).toEqual(theirs.labels)
      for (const day of ['2025-12-31', '2026-01-05', '2026-02-28', '2026-11-15', '2026-12-01']) expect(mine.indexOf(day)).toBe(theirs.indexOf(day))
    }
  })
})
