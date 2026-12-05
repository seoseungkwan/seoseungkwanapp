import { describe, expect, it } from 'vitest'
import { RX_TOTALS, boardTotalsOf, rxSetOf } from '@/components/stats/board/fixtures/rx'
import type { RxTotals } from '@/lib/analytics/board/rx'
import { validateBoardTotals } from './index'
import { checkRxTotals } from './rx'

// 진료·처방 탭 board 합계 모양 검사(stats-board AC-10007.2 · AC-10024.1, 환자 자료 구역). 공통 검사(차트번호 모양 글 · 날짜 줄)는 index.ts가 먼저 하고,
// 여기는 탭 모양(열쇠 · 수 · 부위 · 5명 미만 기타 코드 금지)을 본다. 숫자는 모두 지어낸 값이다

const copy = (): RxTotals => structuredClone(RX_TOTALS)

describe('AC-10007.2 진료·처방 board 칸 모양 검사', () => {
  it('AC-10007.2: null(셀 수 없음)과 시험 자료 합계를 받고, 묶음 검사도 지난다', () => {
    expect(checkRxTotals(null)).toBe(true)
    expect(checkRxTotals(copy())).toBe(true)
    expect(validateBoardTotals(boardTotalsOf(copy()))).not.toBeNull()
    const noDx: RxTotals = { ...copy(), all: { ...rxSetOf(1), dx: null }, byDoc: {}, cohort: null }
    expect(checkRxTotals(noDx)).toBe(true)
  })

  it('AC-10007.2: 열쇠가 모자라거나 남으면 거절한다', () => {
    const noByDoc: Record<string, unknown> = { ...copy() }
    delete noByDoc.byDoc
    expect(checkRxTotals(noByDoc)).toBe(false)
    expect(checkRxTotals({ ...copy(), extra: 1 })).toBe(false)
    const lineExtra = copy()
    ;(lineExtra.all.lines[Object.keys(lineExtra.all.lines)[0]!] as unknown as Record<string, unknown>).chart = 'x'
    expect(checkRxTotals(lineExtra)).toBe(false)
    expect(checkRxTotals([])).toBe(false)
    expect(checkRxTotals('rx')).toBe(false)
  })

  it('AC-10007.2: 수는 0 이상 정수만(매출 금액만 음수 정수를 받는다)', () => {
    const negative = copy()
    negative.all.plain.visits = -1
    expect(checkRxTotals(negative)).toBe(false)
    const fraction = copy()
    fraction.all.together.base[Object.keys(fraction.all.together.base)[0]!] = 1.5
    expect(checkRxTotals(fraction)).toBe(false)
    const refund = copy()
    refund.all.dx!.parts[0]!.amount = -30000
    expect(checkRxTotals(refund)).toBe(true)
    const nullPrev = copy()
    Object.values(nullPrev.all.lines)[0]!.prevVisits = null
    expect(checkRxTotals(nullPrev)).toBe(true)
  })

  it("AC-10007.2·AC-10026.1: 줄 열쇠는 묶음 열쇠(t + 16자리) · code: 코드, 원장님 열쇠는 'd:' + 코드(옛 꼴 doc: · 맨 코드는 거절), 짝 열쇠는 묶음>묶음이다", () => {
    const badLine = copy()
    badLine.all.lines['PT01'] = Object.values(badLine.all.lines)[0]!
    expect(checkRxTotals(badLine)).toBe(false)
    const badDoc = copy()
    badDoc.byDoc['01'] = rxSetOf(0.1)
    expect(checkRxTotals(badDoc)).toBe(false)
    const oldDoc = copy()
    oldDoc.byDoc['doc:01'] = rxSetOf(0.1)
    expect(checkRxTotals(oldDoc)).toBe(false)
    expect(Object.keys(copy().byDoc).every((key) => key.startsWith('d:'))).toBe(true)
    const numeric = copy()
    numeric.byDoc = { 'd:123456': rxSetOf(0.1) }
    expect(checkRxTotals(numeric)).toBe(true)
    expect(validateBoardTotals(boardTotalsOf(numeric))).not.toBeNull()
    const badPair = copy()
    badPair.all.together.pairs['t0000000000000001'] = 1
    expect(checkRxTotals(badPair)).toBe(false)
  })

  it('AC-10007.2: 상병 부위는 아홉 칸이 표 차례 그대로다', () => {
    const shuffled = copy()
    shuffled.all.dx!.parts.reverse()
    expect(checkRxTotals(shuffled)).toBe(false)
    const missing = copy()
    missing.all.dx!.parts.pop()
    expect(checkRxTotals(missing)).toBe(false)
  })

  it('AC-10024.1: 기타 코드는 환자 5명 이상만 10개까지 담는다(그보다 적으면 그 밖으로 묶여야 한다)', () => {
    const few = copy()
    few.all.dx!.other.codes = [{ code: 'M7966', patients: 4 }]
    expect(checkRxTotals(few)).toBe(false)
    const eleven = copy()
    eleven.all.dx!.other.codes = Array.from({ length: 11 }, (_, i) => ({ code: `R${10 + i}`, patients: 20 - i }))
    expect(checkRxTotals(eleven)).toBe(false)
    const longCode = copy()
    longCode.all.dx!.other.codes = [{ code: 'X'.repeat(41), patients: 9 }]
    expect(checkRxTotals(longCode)).toBe(false)
  })

  it('AC-10024.1: 무리 범위는 YYYY-MM-DD 글 둘이거나 null이다', () => {
    expect(checkRxTotals({ ...copy(), cohort: { from: '2026-10-06', to: '2026-11-04' } })).toBe(true)
    expect(checkRxTotals({ ...copy(), cohort: { from: '10/6', to: '11/4' } })).toBe(false)
  })

  it('AC-10024.1: 차트번호 모양 글이 섞이면 묶음 검사가 통째로 거절한다', () => {
    const leaked = copy()
    leaked.all.dx!.other.codes = [{ code: '1234567', patients: 9 }]
    expect(validateBoardTotals(boardTotalsOf(leaked))).toBeNull()
  })
})
