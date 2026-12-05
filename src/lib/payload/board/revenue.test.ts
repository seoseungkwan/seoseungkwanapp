// 매출 탭 board 합계 모양 검사(spec stats-board TASK-12, AC-10007.2 · AC-10024.1). 숫자는 모두 지어낸 값이다
import { describe, expect, it } from 'vitest'
import type { RevenueMain, RevenueScope, RevenueTotals } from '@/lib/analytics/board/revenue'
import { validateBoardTotals } from './index'
import { checkRevenueTotals } from './revenue'

const zeros = (n: number) => Array.from({ length: n }, () => 0)

function scope(over: Partial<RevenueScope> = {}): RevenueScope {
  return {
    rev: 100_000,
    visits: 3,
    days: 2,
    wdDays: [1, 1, 0, 0, 0, 0, 0],
    wdRev: [60_000, 40_000, 0, 0, 0, 0, 0],
    wdVisits: [2, 1, 0, 0, 0, 0, 0],
    hourRev: zeros(24),
    trend: [60_000, 40_000],
    prev: { rev: 80_000, visits: 2, days: 2, wdDays: [1, 0, 1, 0, 0, 0, 0] },
    ...over,
  }
}

function main(over: Partial<RevenueMain> = {}): RevenueMain {
  return {
    ...scope(),
    bands: { counts: [1, 1, 1, 0], amounts: [5_000, 20_000, 75_000, 0] },
    nonPay: 30_000,
    mix: { t0123456789abcdef: [2, 70_000], none: [1, 30_000] },
    prevMix: null,
    ...over,
  }
}

function totals(over: Partial<RevenueTotals> = {}): RevenueTotals {
  return {
    unit: 'day',
    labels: ['11/2', '11/3'],
    all: main(),
    byRx: { t0123456789abcdef: scope(), 'code:641900010': scope({ prev: null }) },
    byDoc: { 'd:D1': main({ nonPay: null }) },
    byDocRx: { 'd:D1': { t0123456789abcdef: scope() } },
    spread: { patients: 3, total: 100_000, top: [60_000, 60_000, 90_000] },
    ...over,
  }
}

const board = (revenue: unknown) => ({ v: 1, summary: null, revenue, patients: null, retention: null, rx: null, people: null, ops: null })

describe('AC-10007.2 checkRevenueTotals', () => {
  it('AC-10007.2: null(그 탭을 세지 못함)과 맞는 모양을 받는다', () => {
    expect(checkRevenueTotals(null)).toBe(true)
    expect(checkRevenueTotals(totals())).toBe(true)
    expect(checkRevenueTotals(totals({ unit: 'month', labels: ['2026-10', '2026-11'], spread: null }))).toBe(true)
    expect(validateBoardTotals(board(totals()))).not.toBeNull()
  })

  it.each([
    ['정해 둔 열쇠 밖', { ...totals(), extra: 1 }],
    ['열쇠 빠짐', Object.fromEntries(Object.entries(totals()).filter(([key]) => key !== 'spread'))],
    ['칸 단위가 셋 밖', totals({ unit: 'year' as never })],
    ['칸 이름이 M/D · YYYY-MM 아님', totals({ labels: ['11월 2일', '11/3'] })],
    ['추이 길이가 칸 수와 다름', totals({ all: main({ trend: [1] }) })],
    ['요일 칸이 일곱이 아님', totals({ all: main({ wdRev: [1, 2, 3] }) })],
    ['시 칸이 스물넷이 아님', totals({ byRx: { g: scope({ hourRev: zeros(10) }) } })],
    ['내원이 음수', totals({ all: main({ visits: -1 }) })],
    ['내원이 정수 아님', totals({ all: main({ visits: 1.5 }) })],
    ['금액이 정수 아님', totals({ all: main({ rev: 10.5 }) })],
    ['구간이 넷이 아님', totals({ all: main({ bands: { counts: [1, 1], amounts: [1, 1] } }) })],
    ['구간 칸 이름이 옛 꼴 visits', totals({ all: main({ bands: { visits: [1, 1, 1, 0], amounts: [1, 1, 1, 0] } as never }) })],
    ['원장님 열쇠가 d: 앞말 없는 맨 코드(옛 꼴)', totals({ byDoc: { D1: main() } })],
    ['원장님 × 처방 열쇠가 d: 앞말 없는 맨 코드(옛 꼴)', totals({ byDocRx: { D1: { t0123456789abcdef: scope() } } })],
    ['구성 칸이 [내원, 매출] 아님', totals({ all: main({ mix: { none: [1] as never } }) })],
    ['원장님 × 처방이 이중 객체 아님', totals({ byDocRx: { 'd:D1': scope() as never } })],
    ['쏠림 위 몫이 셋이 아님', totals({ spread: { patients: 1, total: 1, top: [1] } })],
    ['앞 기간 칸 모자람', totals({ byRx: { g: scope({ prev: { rev: 1, visits: 1 } as never }) } })],
  ])('AC-10007.2: %s이면 거절한다', (_name, value) => {
    expect(checkRevenueTotals(value)).toBe(false)
    expect(validateBoardTotals(board(value))).toBeNull()
  })

  it("AC-10026.1: 숫자만 5자리 넘는 원장님 코드도 'd:' 열쇠면 받는다", () => {
    const value = totals({ byDoc: { 'd:1234567': main() }, byDocRx: { 'd:1234567': { t0123456789abcdef: scope() } } })
    expect(checkRevenueTotals(value)).toBe(true)
    expect(validateBoardTotals(board(value))).not.toBeNull()
  })

  it('AC-10024.1: 차트번호 모양 원장님 열쇠·날짜 줄은 공통 검사가 막는다', () => {
    expect(validateBoardTotals(board(totals({ byDoc: { '1234567': main() } })))).toBeNull()
    expect(validateBoardTotals(board(totals({ labels: ['2026-11-02', '2026-11-03'] })))).toBeNull()
  })
})
