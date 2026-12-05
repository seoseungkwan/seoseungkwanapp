import { describe, expect, it } from 'vitest'
import type { BoardTotals, PeopleTotals } from '@/lib/analytics/board'
import { computePeople } from '@/lib/analytics/board/people'
import type { StatsRowsData } from '@/workers/stats/helperData'
import { validateBoardTotals } from './index'
import { checkPeopleTotals } from './people'

// 원장님·치료사 탭 합계 몸 검사(spec stats-board AC-10007.2 · REQ-10015). 이름 · 숫자는 모두 지어낸 값이다

const CELL = { days: 2, fresh: 1, freshInj: 1, again: 3, againInj: 1, amount: 50000, once: 0 }
const MONTH = {
  month: '2026-11',
  from: '2026-11-01',
  to: '2026-11-30',
  last: '2026-11-30',
  weeks: [{ from: '2026-11-01', to: '2026-11-07', loaded: true }],
  doctors: [{ name: '원장 A', weeks: [CELL], total: CELL }],
  total: CELL,
}

function valid(): PeopleTotals {
  return {
    docs: [
      { name: '원장 A', patients: 12, newPatients: 3, visits: 20, days: 8, amount: 1200000, nonPay: 300000 },
      { name: '원장 B', patients: 9, newPatients: 2, visits: 14, days: 7, amount: null, nonPay: null },
    ],
    rx: { tPT: [{ name: '원장 A', patients: 5, newPatients: 1, visits: 6, amount: 400000 }], 'code:INJ1': [] },
    long: { n: 3, docs: [{ name: '원장 A', n: 3 }] },
    hours: { docs: [{ name: '원장 A', days: 8, cells: [1, 2, 0, 0, 0, 0, 0, 0, 0, 3] }], rx: { tPT: [{ name: '원장 A', days: 4, cells: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0] }] } },
    once: {
      all: [{ month: '2026-11', settled: true, docs: [{ name: '원장 A', newPatients: 3, once: 1 }] }],
      rx: { tPT: [{ month: '2026-11', settled: false, docs: [] }] },
    },
    inj: [{ group: 'tINJ', sum: MONTH, weeks: [MONTH] }],
    staff: [{ staff: 's1', n: 4, amount: 200000, groups: { tPT: 2 } }],
  }
}

const board = (people: unknown): unknown => ({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people, ops: null })

describe('AC-10015.1 원장님·치료사 합계 모양 검사', () => {
  it('AC-10015.1: 정해 둔 모양 · null은 받는다', () => {
    expect(checkPeopleTotals(valid())).toBe(true)
    expect(checkPeopleTotals(null)).toBe(true)
    expect(validateBoardTotals(board(valid()))).not.toBeNull()
  })

  it('AC-10015.1: Worker 셈(computePeople) 결과가 그대로 검사를 지난다', () => {
    const rows: StatsRowsData = {
      v: 7,
      from: '2026-11-01',
      to: '2026-11-30',
      summary: { visits: 2, patients: 1, newPatients: 1, noChart: 0, duplicate: 0, noFirst: 0 },
      days: [],
      patientDays: [
        ['100001', '20261102', 1, '20261102', 0, 1],
        ['100001', '20261109', 1, '20261102', 0, 0],
      ],
      codes: [['PT1', '물리치료']],
      rows: [['100001', '20261102', 'PT1', '20261102']],
      report: { daily: [], monthly: [] },
      extra: {
        visits: [
          ['100001', '20261102', '0930', '건강보험', '01'],
          ['100001', '20261109', '1530', '건강보험', '02'],
        ],
        people: [['100001', null, null]],
        doctors: [
          ['01', '원장 A'],
          ['02', '원장 B'],
        ],
        doctorDays: [['20261102', '01', 10000]],
        pays: [['100001', '20261102', 10000]],
        doses: [],
        sexes: [],
        dx: [],
        nonPays: [['100001', '20261102', 2000]],
      },
    }
    const totals = computePeople({
      range: { from: '2026-11-01', to: '2026-11-30' },
      prev: null,
      today: '2026-12-05',
      rows,
      groups: [{ id: 'tPT', codes: ['PT1'] }],
      codeNames: {},
      appts: [{ chart: '100001', day: '2026-11-02', staff: 's1', kind: null, state: 'came', made: null }],
    })
    expect(totals).not.toBeNull()
    expect(checkPeopleTotals(totals)).toBe(true)
    expect(validateBoardTotals(board(totals))).not.toBeNull()
  })

  it.each([
    ['배열', []],
    ['글', 'people'],
    ['docs 없음', Object.fromEntries(Object.entries(valid()).filter(([key]) => key !== 'docs'))],
    ['모르는 열쇠', { ...valid(), chart: 1 }],
    ['원장님 이름이 수', { ...valid(), docs: [{ ...valid().docs[0]!, name: 1 }] }],
    ['매출이 글', { ...valid(), docs: [{ ...valid().docs[0]!, amount: '1200000' }] }],
    ['내원이 소수', { ...valid(), docs: [{ ...valid().docs[0]!, visits: 1.5 }] }],
    ['처방별이 배열', { ...valid(), rx: [] }],
    ['시간 칸이 10개 아님', { ...valid(), hours: { docs: [{ name: '원장 A', days: 1, cells: [1, 2] }], rx: {} } }],
    ['1회 settled가 글', { ...valid(), once: { all: [{ month: '2026-11', settled: 'yes', docs: [] }], rx: {} } }],
    ['달 글 모양이 다름', { ...valid(), once: { all: [{ month: '11월', settled: true, docs: [] }], rx: {} } }],
    ['주사 칸 없음', { ...valid(), inj: [{ group: 'tINJ', sum: { ...MONTH, total: null }, weeks: [] }] }],
    ['시행자 묶음 값이 글', { ...valid(), staff: [{ staff: 's1', n: 1, amount: 0, groups: { tPT: '1' } }] }],
    ['오래 다니는 환자 n 없음', { ...valid(), long: { docs: [] } }],
  ])('AC-10015.1: %s → 거절', (_name, value) => {
    expect(checkPeopleTotals(value)).toBe(false)
    expect(validateBoardTotals(board(value))).toBeNull()
  })
})

describe('AC-10004.7 숫자가 아닌 값 · 환자 자료 모양은 통째로 버린다', () => {
  it('AC-10004.7: NaN · Infinity가 든 합계는 받지 않는다', () => {
    const nan = valid()
    nan.docs[0]!.amount = Number.NaN
    expect(validateBoardTotals(board(nan))).toBeNull()
    const inf = valid()
    inf.hours.docs[0]!.cells[0] = Number.POSITIVE_INFINITY
    expect(validateBoardTotals(board(inf))).toBeNull()
  })

  it('AC-10004.7: 차트번호 모양 글(숫자만 5자리 넘음)이 이름 · 열쇠에 있으면 버린다', () => {
    expect(validateBoardTotals(board({ ...valid(), docs: [{ ...valid().docs[0]!, name: '100001' }] }))).toBeNull()
    expect(validateBoardTotals(board({ ...valid(), staff: [{ staff: '123456', n: 1, amount: 0, groups: {} }] }))).toBeNull()
    const totals = validateBoardTotals(board(valid())) as BoardTotals
    expect(totals.people?.docs).toHaveLength(2)
  })
})
