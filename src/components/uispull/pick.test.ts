import { describe, expect, it } from 'vitest'
import type { UisIndexBlob } from '@/types/uisPull'
import { bookSpan, filledTo, missesOf, quickSpans, spanProblem } from './pick'

// 기간 고르기 셈(spec uis-helper AC-18112.2 · AC-18108.8). 글은 승인 시안 그대로

const TODAY = '2026-12-18'
const index: UisIndexBlob = {
  v: 1,
  at: '2026-12-17 19:40',
  months: { '2026-11': { done: ['2026-11-28', '2026-11-29', '2026-11-30'], worked: ['2026-11-28', '2026-11-30'] }, '2026-12': { done: ['2026-12-01', '2026-12-03'], worked: ['2026-12-01', '2026-12-03'] } },
}

describe('AC-18112.2 날짜 검사 글 네 가지', () => {
  it.each([
    [{ from: '', to: TODAY }, '날짜를 두 칸 모두 골라 주세요.'],
    [{ from: '2019-12-31', to: TODAY }, '2020년 1월 1일부터 고를 수 있어요.'],
    [{ from: '2026-12-01', to: '2026-12-19' }, '오늘(12월 18일)까지만 고를 수 있어요.'],
    [{ from: '2026-12-10', to: '2026-12-09' }, '끝 날짜가 시작 날짜보다 앞이에요.'],
    [{ from: '2020-01-01', to: TODAY }, null],
  ])('AC-18112.2 %o → %s', (span, text) => {
    expect(spanProblem(span, TODAY)).toBe(text)
  })
})

describe('AC-18112.2 빠른 버튼', () => {
  it('AC-18112.2 통계는 지금 보는 기간부터, 빠진 날만은 가진 날 뒤 처음 빠진 날부터 오늘까지', () => {
    expect(quickSpans({ today: TODAY, view: { from: '2026-11-19', to: TODAY }, index })).toEqual([
      ['지금 보는 기간', { from: '2026-11-19', to: TODAY }],
      ['빠진 날만', { from: '2026-12-02', to: TODAY }],
      ['이번 달', { from: '2026-12-01', to: TODAY }],
      ['지난달', { from: '2026-11-01', to: '2026-11-30' }],
      ['최근 3달', { from: '2026-09-19', to: TODAY }],
      ['올해', { from: '2026-01-01', to: TODAY }],
    ])
  })

  it('AC-18112.2 대시보드(보는 기간 없음)에는 지금 보는 기간이 없고, 자료가 하나도 없으면 빠진 날만도 없다', () => {
    const names = (rows: ReturnType<typeof quickSpans>) => rows.map(([name]) => name)
    expect(names(quickSpans({ today: TODAY, view: null, index }))).toEqual(['빠진 날만', '이번 달', '지난달', '최근 3달', '올해'])
    expect(names(quickSpans({ today: TODAY, view: null, index: null }))).toEqual(['이번 달', '지난달', '최근 3달', '올해'])
  })

  it('AC-18112.2 다 가진 PC의 빠진 날만은 오늘 하루다(오늘은 늘 다시 받음)', () => {
    const all: UisIndexBlob = { v: 1, at: '', months: { '2026-12': { done: ['2026-12-17', TODAY], worked: ['2026-12-17', TODAY] } } }
    expect(quickSpans({ today: TODAY, view: null, index: all })[0]).toEqual(['빠진 날만', { from: TODAY, to: TODAY }])
  })
})

describe('AC-18112.5 못 받은 것의 이름', () => {
  it('AC-18112.5 처방 줄 · 처방량은 한 이름으로 알리고, 같은 이름은 한 번만 · 개인정보 모양은 뺀다', () => {
    const sheets = [{ day: '2026-12-03', kind: 'rxlog' as const }, { day: '2026-12-03', kind: 'rxqty' as const }, { day: '2026-12-04', kind: 'dayppl' as const }]
    expect(missesOf({ rx: [{ code: 'A1', name: '가짜 주사' }, { code: 'B2', name: '010-0000-0000' }], sheets })).toEqual(['가짜 주사', '12월 3일 처방', '12월 4일 환자 목록'])
  })
})

describe('AC-18111.4 올린 엑셀에 든 날', () => {
  const covered = [{ from: '2026-10-20', to: '2026-11-10' }, { from: '2026-11-20', to: '2026-12-17' }]
  it('AC-18111.4 그 달에 받은 첫날 ~ 끝날. 엑셀을 올린 뒤에 받은 날은 넣지 않고, 받은 날이 없으면 없다', () => {
    const at = (month: string, savedAt: string) => bookSpan({ month, savedAt }, covered)
    expect(at('2026-11', '2026-12-18T03:00:00Z')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(at('2026-10', '2026-12-18T03:00:00Z')).toEqual({ from: '2026-10-20', to: '2026-10-31' })
    // 한국 시각으로 12월 10일 새벽에 올렸다
    expect(at('2026-12', '2026-12-09T16:00:00Z')).toEqual({ from: '2026-12-01', to: '2026-12-10' })
    expect(at('2026-09', '2026-12-18T03:00:00Z')).toBeNull()
  })
})

describe('AC-18108.8 어디까지 채웠나', () => {
  it('AC-18108.8 남은 날 앞날까지, 처음부터 남았으면 없다', () => {
    const span = { from: '2026-11-19', to: TODAY }
    expect(filledTo(span, { from: '2026-12-10', to: TODAY })).toBe('2026-12-09')
    expect(filledTo(span, { from: '2026-11-19', to: TODAY })).toBeNull()
    expect(filledTo(span, null)).toBeNull()
  })
})
