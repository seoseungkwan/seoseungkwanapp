import { describe, expect, it } from 'vitest'
import { METRIC_IDS } from '@/types/consulting'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { changeOf, costAt, costMonth, doctorCount, fairChange, fmtMetric, laborOfMonth, METRICS, metricOf, unfair, wonShort } from './metrics'
import { makeCost, makeFacts, makeInput, makeMonth, makeSeries } from './fixtures'

const NOV = { from: '2026-11-01', to: '2026-11-30' }
const value = (v: ReturnType<typeof metricOf>) => v.value

describe('지표(metrics)', () => {
  const series = makeSeries({ from: '2026-10-01', to: '2026-11-30', day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000, insured: 3_000_000, nonPay: 2_000_000, cohort: 10, back7: 3, back14: 4, back30: 5 }) })
  const input = makeInput({ series, today: '2026-12-31' })
  const open = value(metricOf('openDays', input, NOV)) ?? 0

  it('AC-13205.1: 목록의 모든 지표에 이름·단위·쉬운 설명이 있다', () => {
    for (const id of METRIC_IDS) {
      expect(METRICS[id].name.length).toBeGreaterThan(1)
      expect(METRICS[id].plain).toMatch(/요$/)
    }
  })
  it('AC-13205.3: 빠진 날이 있으면 합계의 증감은 말하지 않고 까닭을 주며, 하루 평균은 그대로 견준다', () => {
    const OCT = { from: '2026-10-01', to: '2026-10-31' }
    const hole = makeInput({ series: { ...series, days: series.days.filter((d) => d.day > '2026-10-15') }, today: '2026-12-31' })
    const both = (id: Parameters<typeof metricOf>[0], i = hole) => [metricOf(id, i, NOV), metricOf(id, i, OCT)] as const
    for (const id of ['revenue', 'visits', 'fresh', 'back', 'openDays'] as const) {
      expect(fairChange(id, ...both(id)), id).toBeNull()
      expect(unfair(id, ...both(id))).toContain('빠진 날')
      expect(unfair(id, ...both(id, input))).toBeNull()
    }
    expect(fairChange('revenuePerDay', ...both('revenuePerDay'))).toMatchObject({ value: 0 })
    expect(fairChange('revenue', ...both('revenue', input))).not.toBeNull()
  })
  it('AC-13205.1: 회사 부담금이 든 달과 안 든 달의 인건비율은 견주지 않는다', () => {
    const OCT = { from: '2026-10-01', to: '2026-10-31' }
    const pay = (before: number | null) => makeInput({ series, today: '2026-12-31', facts: makeFacts({ pay: [{ month: '2026-10', staff: 30_000_000, employer: before, byJob: {} }, { month: '2026-11', staff: 30_000_000, employer: 3_000_000, byJob: {} }] }) })
    const both = (i: ReturnType<typeof pay>) => [metricOf('laborRatio', i, NOV), metricOf('laborRatio', i, OCT)] as const
    expect(unfair('laborRatio', ...both(pay(null)))).toContain('회사 부담금')
    expect(unfair('laborRatio', ...both(pay(3_000_000)))).toBeNull()
  })
  it('AC-13217.8: 비용을 적는 첫 달은 다 찬 지난달이고, 더 새 줄이 있으면 그 줄의 달이다', () => {
    const row = (month: string) => makeCost(month)
    expect(costMonth([], '2026-12-13')).toBe('2026-11')
    expect(costMonth([row('2026-08')], '2026-12-13')).toBe('2026-11')
    expect(costMonth([row('2026-12')], '2026-12-13')).toBe('2026-12')
    expect(costMonth([row('2027-02')], '2026-12-13')).toBe('2026-11')
  })
  it('AC-13205.1: 매출·내원·1회 진료비·신환 비율', () => {
    expect(open).toBe(25) // 11월 월~토, 공휴일 없음
    expect(value(metricOf('revenue', input, NOV))).toBe(open * 5_000_000)
    expect(value(metricOf('revenuePerDay', input, NOV))).toBe(5_000_000)
    expect(value(metricOf('visitsPerDay', input, NOV))).toBe(100)
    expect(value(metricOf('perVisit', input, NOV))).toBe(50_000)
    expect(value(metricOf('freshShare', input, NOV))).toBe(10)
    expect(value(metricOf('nonPayShare', input, NOV))).toBe(40)
  })
  it('AC-13205.1: 재방문율은 그 날수가 다 지난 날만 센다', () => {
    const late = makeSeries({ from: '2026-11-02', to: '2026-11-30', day: (d) => ({ visits: 10, fresh: 10, revenue: 1, cohort: 10, back7: 4, back14: null, back30: d < '2026-11-10' ? 6 : null }) })
    const v = metricOf('revisit30', makeInput({ series: late, today: '2026-12-10' }), NOV)
    expect(v).toMatchObject({ value: 60, days: 7 })
    expect(metricOf('revisit14', makeInput({ series: late, today: '2026-12-10' }), NOV)).toMatchObject({ value: null })
  })
  it('AC-13205.1: 셀 자료가 없으면 null과 까닭을 준다(0이 아니다)', () => {
    const none = makeInput({ series: makeSeries({ from: '2026-11-02', to: '2026-11-01', day: () => null }) })
    for (const id of METRIC_IDS) {
      const v = metricOf(id, none, NOV)
      expect(v.value, id).toBeNull()
      if (v.value === null) expect(v.why, id).toMatch(/요/)
    }
  })
  it('AC-13205.1: 안 옴·취소는 오늘 전 예약만, 수납일지 비율은 수납일지 내원으로 나눈다', () => {
    const appts = [
      { day: '2026-11-10', kindId: 'k', kind: '도수치료', n: 20, came: 15, noshow: 2, cancel: 3, moved: 0 },
      { day: '2026-12-31', kindId: 'k', kind: '도수치료', n: 20, came: 0, noshow: 0, cancel: 20, moved: 0 },
    ]
    const sunap = { visits: 50, fresh: 10, first90: 0, back: 40, block: 20, pt: 30, rsvFresh: 6, rsvFirst90: 0, blockFresh: 5, blockFirst90: 0, blockBack: 15 }
    const s = makeSeries({ from: '2026-11-10', to: '2026-11-10', day: () => ({ visits: 50, fresh: 10, revenue: 1, sunap }) })
    const i = makeInput({ series: { ...s, appts }, today: '2026-12-31' })
    const all = { from: '2026-11-01', to: '2026-12-31' }
    expect(value(metricOf('noshowRate', i, all))).toBe(10)
    expect(value(metricOf('cancelRate', i, all))).toBe(15)
    expect(value(metricOf('blockRate', i, all))).toBe(40)
    expect(value(metricOf('ptRate', i, all))).toBe(60)
    expect(value(metricOf('rsvFresh', i, all))).toBe(60)
  })
  it('AC-13211.5: 인건비는 직원 탭 급여(+회사 부담금)가 먼저, 없으면 적은 비용, 둘 다 없으면 까닭', () => {
    const facts = makeFacts({ pay: [{ month: '2026-11', staff: 30_000_000, employer: 3_000_000, byJob: {} }], members: [
      { id: 'a', job: '물리치료사', employment: 'regular', weeklyHours: 40, hiredOn: '2024-01-01', leftOn: null },
      { id: 'b', job: '원무', employment: 'contract', weeklyHours: 40, hiredOn: '2024-01-01', leftOn: null },
      { id: 'c', job: '원무', employment: 'part', weeklyHours: 10, hiredOn: '2024-01-01', leftOn: null },
      { id: 'd', job: '원무', employment: 'regular', weeklyHours: 40, hiredOn: '2024-01-01', leftOn: '2026-11-15' },
    ] })
    const i = makeInput({ series, facts, today: '2026-12-31', months: [makeMonth('2026-11', [{ name: '가' }, { name: '나' }])] })
    expect(value(metricOf('laborCost', i, NOV))).toBe(33_000_000)
    expect(value(metricOf('laborRatio', i, NOV))).toBeCloseTo((33 / 125) * 100, 5)
    expect(value(metricOf('revenuePerStaff', i, NOV))).toBe(62_500_000) // 정규·계약 재직 두 명
    expect(value(metricOf('revenuePerDoctor', i, NOV))).toBe(62_500_000)
    const typed = makeInput({ series, today: '2026-12-31', costs: [{ id: 'c1', month: '2026-09', note: null, rent: null, mgmt: null, interest: null, lease: null, material: null, outsourcing: null, other: null, doctorPay: null, staffPay: 20_000_000 }] })
    expect(laborOfMonth(typed, '2026-11')).toEqual({ won: 20_000_000, from: 'typed', burden: false })
    expect(laborOfMonth(typed, '2026-08')).toBeNull()
    expect(metricOf('laborRatio', input, NOV)).toMatchObject({ value: null })
    expect(metricOf('laborCost', i, { from: '2026-11-05', to: '2026-11-20' })).toMatchObject({ value: null })
  })
  it('AC-13215.5: 비용은 그 달부터 다음 줄까지 이어지고 앞 달은 모른다', () => {
    const row = (month: string, rent: number) => ({ id: 'c1', month, note: null, rent, mgmt: null, interest: null, lease: null, material: null, outsourcing: null, other: null, doctorPay: null, staffPay: null })
    const costs = [row('2026-03', 5), row('2026-07', 7)]
    expect(costAt(costs, '2026-02')).toBeNull()
    expect(costAt(costs, '2026-06')?.rent).toBe(5)
    expect(costAt(costs, '2026-12')?.rent).toBe(7)
  })
  it('AC-13209.3: 숫자 글은 버리고, 값이 없으면 –', () => {
    expect(wonShort(123_456_789)).toBe('1억 2,345만 원')
    expect(wonShort(-39_999)).toBe('−3만 원')
    expect(wonShort(9_999)).toBe('9,999원')
    expect(fmtMetric('revisit30', 45.69)).toBe('45.6%')
    expect(fmtMetric('visitsPerDay', 101.97)).toBe('101.9명')
    expect(fmtMetric('perVisit', 48_512.7)).toBe('48,512원') // 만 원으로 자르면 4만 원이 돼 차이가 안 보인다
    expect(fmtMetric('adPerFresh', 123_456)).toBe('123,456원')
    expect(fmtMetric('revenue', null)).toBe('–')
  })
  it('AC-13205.2: 바뀐 정도 — 비율 지표는 %p, 나머지는 %', () => {
    expect(changeOf('revenue', 90, 100)).toEqual({ kind: 'rate', value: -10, good: false })
    expect(changeOf('revisit30', 50, 45)).toEqual({ kind: 'point', value: 5, good: true })
    expect(changeOf('laborRatio', 30, 25)?.good).toBe(false)
    expect(changeOf('openDays', 25, 24)?.good).toBeNull()
    expect(changeOf('revenue', 90, 0)).toBeNull()
    expect(changeOf('revenue', null, 100)).toBeNull()
  })
  it('AC-13216.1: 원장님 수에 진료의 미지정 줄과 하루 대진은 세지 않는다', () => {
    const months = [makeMonth('2026-11', [{ name: '김가나' }, { name: '이다라' }, { name: NO_DOCTOR }, { name: '대진', days: 2 }])]
    expect(doctorCount({ facts: makeFacts(), info: null, months }, '2026-11')).toBe(2)
  })
})
