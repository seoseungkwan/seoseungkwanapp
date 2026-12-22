import { describe, expect, it } from 'vitest'
import type { UisIndexBlob } from '@/types/uisPull'
import { countPullDays, isRxUnit, planPull, pullEstimate, rangesOf, rsvPieces, wantDays } from './plan'

// 무엇을 받을지 정하기(specs/uis-helper REQ-18108). 순수 함수 — 날짜만 있다

const TODAY = '2026-12-18'
const index = (months: UisIndexBlob['months']): UisIndexBlob => ({ v: 1, at: '2026-12-17 20:00', months })
const plan = (over: Partial<Parameters<typeof planPull>[0]> = {}) => planPull({ span: { from: '2026-12-01', to: '2026-12-10' }, index: null, again: false, today: TODAY, ...over })

describe('AC-18108.1 가진 날을 빼고 달마다 나눈다', () => {
  it('AC-18108.1 가진 날은 빼고, 달마다 한 조각씩 앞 달부터', () => {
    const chunks = plan({
      span: { from: '2026-11-28', to: '2026-12-04' },
      index: index({ '2026-11': { done: ['2026-11-28', '2026-11-29'], worked: ['2026-11-28'] }, '2026-12': { done: ['2026-12-02'], worked: ['2026-12-02'] } }),
    })
    expect(chunks).toEqual([
      { month: '2026-11', span: { from: '2026-11-30', to: '2026-11-30' }, want: ['2026-11-30'] },
      { month: '2026-12', span: { from: '2026-12-01', to: '2026-12-04' }, want: ['2026-12-01', '2026-12-03', '2026-12-04'] },
    ])
  })

  it('AC-18108.1 다 가진 달은 조각이 없다', () => {
    const done = ['2026-12-01', '2026-12-02', '2026-12-03']
    expect(plan({ span: { from: '2026-12-01', to: '2026-12-03' }, index: index({ '2026-12': { done, worked: done } }) })).toEqual([])
  })

  it('AC-18108.1 이미 불러온 날도 다시 받기면 모두 받는다', () => {
    const done = ['2026-12-01', '2026-12-02', '2026-12-03']
    const chunks = plan({ span: { from: '2026-12-01', to: '2026-12-03' }, index: index({ '2026-12': { done, worked: done } }), again: true })
    expect(wantDays(chunks)).toEqual(done)
  })

  it('AC-18108.1 오늘은 가진 날에 있어도 늘 다시 받는다', () => {
    const chunks = plan({ span: { from: '2026-12-17', to: TODAY }, index: index({ '2026-12': { done: ['2026-12-17', TODAY], worked: ['2026-12-17', TODAY] } }) })
    expect(wantDays(chunks)).toEqual([TODAY])
  })

  it('AC-18108.1 오늘 뒤 날과 거꾸로 된 기간은 받지 않는다', () => {
    expect(wantDays(plan({ span: { from: '2026-12-17', to: '2027-01-05' } }))).toEqual(['2026-12-17', '2026-12-18'])
    expect(plan({ span: { from: '2026-12-10', to: '2026-12-01' } })).toEqual([])
    expect(plan({ span: { from: '2027-01-01', to: '2027-01-05' } })).toEqual([])
  })

  it('AC-18108.1 열두 달도 달마다 하나씩 열두 조각이고 모두 한 달 안이다', () => {
    const chunks = plan({ span: { from: '2026-01-01', to: '2026-12-18' } })
    expect(chunks.map((c) => c.month)).toEqual(['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => `2026-${m}`))
    expect(chunks[1].span).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(chunks.every((c) => c.span.from.startsWith(c.month) && c.span.to.startsWith(c.month))).toBe(true)
  })
})

describe('AC-18108.1 화면에 보일 어림 수', () => {
  it('AC-18108.1 진료한 날 · 이미 불러온 날 · 새로 받을 날: 아는 날은 진료한 날만, 모르는 날은 일요일을 빼고 센다', () => {
    // 12-06은 일요일. 12-01 ~ 03은 가졌고 12-03은 쉰 날
    const have = index({ '2026-12': { done: ['2026-12-01', '2026-12-02', '2026-12-03'], worked: ['2026-12-01', '2026-12-02'] } })
    const o = { span: { from: '2026-12-01', to: '2026-12-08' }, index: have, today: TODAY }
    expect(countPullDays({ ...o, again: false })).toEqual({ all: 6, old: 2, fresh: 4 })
    expect(countPullDays({ ...o, again: true })).toEqual({ all: 6, old: 0, fresh: 6 })
  })

  it('AC-18112.2 일요일만 고르면 일요일도 새로 받을 날로 센다(일요일에 진료하는 병원). 쉰 날로 아는 일요일은 그대로 0이다', () => {
    const sunday = { from: '2026-12-13', to: '2026-12-13' }
    expect(countPullDays({ span: sunday, index: null, again: false, today: TODAY })).toEqual({ all: 1, old: 0, fresh: 1 })
    // 토요일은 쉰 날로 알고 일요일은 모른다
    const have = index({ '2026-12': { done: ['2026-12-12'], worked: [] } })
    expect(countPullDays({ span: { from: '2026-12-12', to: '2026-12-13' }, index: have, again: false, today: TODAY })).toEqual({ all: 1, old: 0, fresh: 1 })
    const rest = index({ '2026-12': { done: ['2026-12-13'], worked: [] } })
    expect(countPullDays({ span: sunday, index: rest, again: false, today: TODAY })).toEqual({ all: 0, old: 0, fresh: 0 })
    // 다른 날과 함께 고르면 지금처럼 빼고 센다
    expect(countPullDays({ span: { from: '2026-12-13', to: '2026-12-14' }, index: null, again: false, today: TODAY })).toEqual({ all: 1, old: 0, fresh: 1 })
  })

  it('AC-18108.4 어림 엑셀 수: 환자 수는 달마다 1 + 진료일, 매출은 진료일 × 2', () => {
    // 12-01(화) ~ 12-10(목), 일요일 하나 → 9일
    const est = pullEstimate({ chunks: plan(), codes: 5, rsv: 3, today: TODAY })
    expect(est.visits).toBe(1 + 9)
    expect(est.income).toBe(18)
    // 이번 달은 처방 위쪽 표를 진료일마다 하나씩 더 받는다: 위 표 1 + 코드 5 + 하루 9
    expect(est.rx).toBe(1 + 5 + 9)
    expect(est.rsv).toBe(6)
  })

  it('AC-18108.6 · .9 지난달보다 앞 달을 통째로 받으면 처방은 위쪽 표 하나 + 코드 수뿐이고, 지난달은 진료일마다 하나씩 더 받는다', () => {
    const rx = (span: { from: string; to: string }) => pullEstimate({ chunks: plan({ span }), codes: 5, rsv: 0, today: TODAY }).rx
    expect(rx({ from: '2026-10-01', to: '2026-10-31' })).toBe(6)
    expect(rx({ from: '2026-11-01', to: '2026-11-30' })).toBe(6 + 25) // 11월 일요일 다섯
    expect(pullEstimate({ chunks: [], codes: 5, rsv: 0, today: TODAY })).toEqual({ visits: 0, income: 0, rx: 0, rsv: 0 })
  })
})

describe('AC-18108.9 이번 달과 지난달 처방량은 하루씩', () => {
  it('AC-18108.9 최근 두 달은 하루만, 그보다 앞은 온 달 · 온 주 · 하루를 위쪽 표 하나로 쓴다(해가 바뀌어도)', () => {
    const unit = (from: string, to: string, today = TODAY) => isRxUnit({ from, to }, today)
    expect([unit('2026-12-07', '2026-12-13'), unit('2026-11-01', '2026-11-30'), unit('2026-11-02', '2026-11-08')]).toEqual([false, false, false])
    expect([unit('2026-12-07', '2026-12-07'), unit('2026-11-02', '2026-11-02')]).toEqual([true, true])
    expect([unit('2026-10-01', '2026-10-31'), unit('2026-10-05', '2026-10-11'), unit('2026-10-01', '2026-10-20')]).toEqual([true, true, false])
    expect([unit('2026-12-01', '2026-12-31', '2027-01-04'), unit('2026-11-01', '2026-11-30', '2027-01-04')]).toEqual([false, true])
  })
})

describe('AC-18108.7 예약은 고른 기간 + 오늘부터 60일 뒤까지', () => {
  const none = () => false
  it('AC-18108.7 달 조각으로 나누고 겹치는 날은 한 번만', () => {
    expect(rsvPieces({ span: { from: '2026-12-10', to: TODAY }, today: TODAY, again: false, has: none })).toEqual([
      { from: '2026-12-10', to: '2026-12-31' },
      { from: '2027-01-01', to: '2027-01-31' },
      { from: '2027-02-01', to: '2027-02-16' }, // 12-18 + 60일
    ])
  })

  it('AC-18108.7 지난 달을 고르면 그 기간과 앞으로 60일이 따로', () => {
    expect(rsvPieces({ span: { from: '2026-10-05', to: '2026-10-07' }, today: TODAY, again: false, has: none })[0]).toEqual({ from: '2026-10-05', to: '2026-10-07' })
  })

  it('AC-18108.7 이미 받은 지난 날은 빼고, 다시 받기면 넣는다. 오늘은 늘 받는다', () => {
    const has = (day: string) => day <= '2026-10-06' || day === TODAY
    const o = { span: { from: '2026-10-05', to: '2026-10-07' }, today: TODAY, has }
    expect(rsvPieces({ ...o, again: false })[0]).toEqual({ from: '2026-10-07', to: '2026-10-07' })
    expect(rsvPieces({ ...o, again: true })[0]).toEqual({ from: '2026-10-05', to: '2026-10-07' })
    expect(rsvPieces({ ...o, again: false })[1].from).toBe(TODAY)
  })
})

it('AC-18109.4 이어진 날 덩어리: 차례가 섞여도 · 달이 바뀌어도', () => {
  expect(rangesOf(['2026-12-01', '2026-11-30', '2026-12-03', '2026-12-01'])).toEqual([
    { from: '2026-11-30', to: '2026-12-01' },
    { from: '2026-12-03', to: '2026-12-03' },
  ])
  expect(rangesOf([])).toEqual([])
})
