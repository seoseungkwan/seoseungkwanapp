import { describe, expect, it } from 'vitest'
import type { SummaryTotals } from '@/lib/analytics/board/summary'
import { validateBoardTotals } from './index'
import { checkSummaryTotals } from './summary'

// 요약 탭 board 합계 모양 검사(stats-board AC-10007.2 · design.md §3, 환자 자료 구역). 정해 둔 열쇠 셋(peer · week · docs)과
// 그 안 모양만 받는다. 숫자는 유한한 수, 건수는 0 이상 정수, 날짜 글은 'M/D'뿐이다. 값은 모두 지어낸 값이다

const GOOD: SummaryTotals = {
  peer: { visits: 2471, newPatients: 263, revenuePerVisit: 49_940, revisit30: 62.4, onceRate: null, perDay: 98.8 },
  week: { from: '11/30', to: '12/4', groups: { t1111111111111111: 98, t2222222222222222: 0 } },
  docs: [
    { key: 'd:D01', now: { visits: 1200, newPatients: 140, revenue: 61_000_000 }, prev: { visits: 1100, newPatients: 120, revenue: null } },
    { key: 'd:D02', now: { visits: 900, newPatients: 90, revenue: -5_000 }, prev: null },
  ],
}
const clone = () => structuredClone(GOOD)

describe('AC-10010.6 checkSummaryTotals: 받는 모양', () => {
  it('AC-10010.6: null(세지 못함)과 정해 둔 모양은 받는다 — week null · docs 빈 목록 · 지표 null도 된다', () => {
    expect(checkSummaryTotals(null)).toBe(true)
    expect(checkSummaryTotals(GOOD)).toBe(true)
    const none: SummaryTotals = {
      peer: { visits: 0, newPatients: 0, revenuePerVisit: null, revisit30: null, onceRate: null, perDay: null },
      week: null,
      docs: [],
    }
    expect(checkSummaryTotals(none)).toBe(true)
  })

  it('AC-10010.6: 묶음 파일 검사(validateBoardTotals)를 지나 summary 칸에 그대로 실린다', () => {
    const body = { v: 1, summary: GOOD, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
    expect(validateBoardTotals(body)).toEqual(body)
  })
})

describe('AC-10010.6 checkSummaryTotals: 틀린 모양은 거절한다', () => {
  const cases: [string, (value: ReturnType<typeof clone>) => unknown][] = [
    ['객체가 아님', () => 'x'],
    ['배열', (v) => [v]],
    ['열쇠가 빠짐', (v) => ({ peer: v.peer, week: v.week })],
    ['정해 둔 열쇠 밖 칸', (v) => ({ ...v, charts: [] })],
    ['지표 하나가 빠짐', (v) => ({ ...v, peer: { ...v.peer, perDay: undefined } })],
    ['지표 밖 칸', (v) => ({ ...v, peer: { ...v.peer, extra: 1 } })],
    ['지표가 글', (v) => ({ ...v, peer: { ...v.peer, visits: '2471' } })],
    ['지표가 음수', (v) => ({ ...v, peer: { ...v.peer, visits: -1 } })],
    ['지표가 NaN', (v) => ({ ...v, peer: { ...v.peer, revisit30: Number.NaN } })],
    ['주 날짜가 M/D가 아님', (v) => ({ ...v, week: { ...v.week, from: '2026-11-30' } })],
    ['주 묶음 건수가 소수', (v) => ({ ...v, week: { ...v.week, groups: { t1111111111111111: 1.5 } } })],
    ['주 묶음 건수가 음수', (v) => ({ ...v, week: { ...v.week, groups: { t1111111111111111: -1 } } })],
    ['주 밖 칸', (v) => ({ ...v, week: { ...v.week, days: [] } })],
    ['원장님 줄이 배열이 아님', (v) => ({ ...v, docs: {} })],
    ['원장님 열쇠가 빈 글', (v) => ({ ...v, docs: [{ ...v.docs[0], key: '' }] })],
    ['원장님 열쇠가 d: 앞말 없는 맨 코드(옛 꼴)', (v) => ({ ...v, docs: [{ ...v.docs[0], key: 'D01' }] })],
    ['원장님 열쇠가 d:만', (v) => ({ ...v, docs: [{ ...v.docs[0], key: 'd:' }] })],
    ['옛 칸 이름 code', (v) => ({ ...v, docs: [{ code: 'D01', now: v.docs[0]!.now, prev: v.docs[0]!.prev }] })],
    ['원장님 숫자 칸이 빠짐', (v) => ({ ...v, docs: [{ ...v.docs[0], now: { visits: 1, newPatients: 1 } }] })],
    ['원장님 내원이 소수', (v) => ({ ...v, docs: [{ ...v.docs[0], now: { visits: 1.5, newPatients: 1, revenue: 1 } }] })],
    ['원장님 매출이 소수', (v) => ({ ...v, docs: [{ ...v.docs[0], now: { visits: 1, newPatients: 1, revenue: 1.5 } }] })],
    ['원장님 줄 밖 칸', (v) => ({ ...v, docs: [{ ...v.docs[0], name: '원장 A' }] })],
  ]
  it.each(cases)('AC-10010.6: %s → 거절', (_name, change) => {
    expect(checkSummaryTotals(change(clone()))).toBe(false)
  })

  it("AC-10026.1: 숫자만 5자리 넘는 원장님 코드도 'd:' 열쇠면 묶음 파일 검사를 지난다", () => {
    const body = { v: 1, summary: { ...clone(), docs: [{ ...GOOD.docs[0]!, key: 'd:123456' }] }, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
    expect(validateBoardTotals(body)).toEqual(body)
  })

  it('AC-10010.6: 차트번호 모양 글 · YYYY-MM-DD 날짜 줄은 묶음 파일 검사에서 통째로 버린다', () => {
    const chart = { ...clone(), docs: [{ ...GOOD.docs[0], key: '20000123' }] }
    const body = (summary: unknown) => ({ v: 1, summary, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null })
    expect(validateBoardTotals(body(chart))).toBeNull()
    const day = { ...clone(), week: { ...GOOD.week, groups: { '2026-12-01': 3 } } }
    expect(validateBoardTotals(body(day))).toBeNull()
  })
})
