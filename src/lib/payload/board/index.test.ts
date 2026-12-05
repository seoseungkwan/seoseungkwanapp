import { describe, expect, it, vi } from 'vitest'
import { validateBoardTotals } from './index'

// board 몸 검사(stats-board AC-10007.2, 환자 자료 구역): 정해 둔 열쇠(v + 탭 일곱) 밖의 칸 · 차트번호 모양 글(숫자만 5자리 이상) ·
// 'YYYY-MM-DD' 날짜 줄 목록이 있으면 통째로 버린다(null). 탭마다 합계 모양 검사는 payload/board/<탭>.ts가 한다.
// 탭 검사는 Phase 2 탭 TASK가 채우므로 여기서는 '무엇이든 받음'(빈 자리는 null만 받음)으로 바꿔 공통 검사만 본다
const { reject, check } = vi.hoisted(() => {
  const reject = { tab: '' }
  return { reject, check: (tab: string) => (value: unknown) => reject.tab !== tab && value !== undefined }
})
vi.mock('./summary', () => ({ checkSummaryTotals: check('summary') }))
vi.mock('./revenue', () => ({ checkRevenueTotals: check('revenue') }))
vi.mock('./patients', () => ({ checkPatientsTotals: check('patients') }))
vi.mock('./retention', () => ({ checkRetentionTotals: check('retention') }))
vi.mock('./rx', () => ({ checkRxTotals: check('rx') }))
vi.mock('./people', () => ({ checkPeopleTotals: check('people') }))
vi.mock('./ops', () => ({ checkOpsTotals: check('ops') }))

const EMPTY = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const withSummary = (summary: unknown) => ({ ...EMPTY, summary })

describe('AC-10007.2 validateBoardTotals: 열쇠 모양', () => {
  it('AC-10007.2: v 1과 탭 일곱(값 null 포함)이면 그대로 받는다', () => {
    reject.tab = ''
    expect(validateBoardTotals(EMPTY)).toEqual(EMPTY)
    const full = withSummary({ visits: 2471, byRx: { t0123456789abcdef: 12, 'code:DS060': 4 }, byDoc: { '01': 3 }, months: ['2026-11'], days: ['11/5', '12/4'] })
    expect(validateBoardTotals(full)).toEqual(full)
  })

  it.each([
    ['객체가 아님', 'x'],
    ['null', null],
    ['배열', [EMPTY]],
    ['v가 1이 아님', { ...EMPTY, v: 2 }],
    ['탭 열쇠가 빠짐', { v: 1, summary: null }],
    ['정해 둔 열쇠 밖의 칸', { ...EMPTY, patientsList: null }],
  ])('AC-10007.2: %s → null', (_name, value) => {
    reject.tab = ''
    expect(validateBoardTotals(value)).toBeNull()
  })

  it('AC-10007.2: 탭 검사가 거절하면 통째로 null', () => {
    reject.tab = 'ops'
    expect(validateBoardTotals(EMPTY)).toBeNull()
    reject.tab = ''
  })
})

describe('AC-10007.2 validateBoardTotals: 환자 자료 모양이면 버린다', () => {
  it.each([
    ['차트번호 모양 글(숫자만 5자리)', withSummary({ top: ['12345'] })],
    ['차트번호 모양 글(숫자만 8자리, 깊은 곳)', withSummary({ a: { b: [{ c: '00012345' }] } })],
    ['차트번호 모양 열쇠', withSummary({ byPatient: { '1234567': 3 } })],
    ['날짜 줄 목록', withSummary({ rows: [['2026-11-02', 3]] })],
    ['날짜 목록', withSummary({ days: ['2026-11-02', '2026-11-03'] })],
    ['날짜 열쇠', withSummary({ byDay: { '2026-11-02': 3 } })],
    ['NaN', withSummary({ n: Number.NaN })],
    ['Infinity', withSummary({ n: Number.POSITIVE_INFINITY })],
    ['함수', withSummary({ f: () => 1 })],
    ['undefined 칸', withSummary({ u: undefined })],
  ])('AC-10007.2: %s → null', (_name, value) => {
    reject.tab = ''
    expect(validateBoardTotals(value)).toBeNull()
  })

  it('AC-10007.2: 너무 깊은 몸(12겹 넘음)은 버린다', () => {
    reject.tab = ''
    let deep: unknown = 1
    for (let i = 0; i < 20; i += 1) deep = { d: deep }
    expect(validateBoardTotals(withSummary(deep))).toBeNull()
  })

  it('AC-10007.2: 4자리 숫자 글 · 처방 코드 · 묶음 열쇠 · YYYY-MM · M/D · 하루 글자 하나는 받는다', () => {
    reject.tab = ''
    const ok = withSummary({ codes: ['1234', 'DS060', 'code:641900010', 't0123456789abcdef'], month: '2026-11', day: '12/5', range: '11/5–12/4', asOf: '2026-12-04' })
    expect(validateBoardTotals(ok)).toEqual(ok)
  })
})

describe('AC-10007.2 탭 검사 빈 자리(Phase 1)도 null은 받고 다른 값은 받지 않는다', () => {
  const TABS = [
    ['summary', 'checkSummaryTotals'],
    ['revenue', 'checkRevenueTotals'],
    ['patients', 'checkPatientsTotals'],
    ['retention', 'checkRetentionTotals'],
    ['rx', 'checkRxTotals'],
    ['people', 'checkPeopleTotals'],
    ['ops', 'checkOpsTotals'],
  ] as const

  it.each(TABS)('AC-10007.2: payload/board/%s.ts', async (tab, name) => {
    const real = await vi.importActual<Record<string, (value: unknown) => boolean>>(`./${tab}`)
    expect(real[name](null)).toBe(true)
    expect(real[name]('x')).toBe(false)
    expect(real[name](undefined)).toBe(false)
  })
})
