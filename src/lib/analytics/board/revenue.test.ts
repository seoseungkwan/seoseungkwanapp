// 매출 탭 합계 셈(spec stats-board TASK-12, AC-10011.2~AC-10011.5 · AC-10004.7, 환자 자료 구역). 차트번호·코드·금액은 모두 지어낸 값이다.
// 손으로 셀 수 있게 작은 자료: 이번 기간 11/2(월)–11/7(토), 앞 기간 10/26–10/31, 원장님 D1 · D2, 묶음 gMT(MT01) · gIJ(IJ01 · 641900010)
import { describe, expect, it } from 'vitest'
import { validateBoardTotals } from '@/lib/payload/board'
import type { StatsRowsData, StatsRowsExtra } from '@/workers/stats/helperData'
import type { BoardComputeInput } from './input'
import { computeRevenue, type RevenueTotals } from './revenue'

const P1 = '1000001'
const P2 = '1000002'
const P3 = '1000003'
const P4 = '1000004'
const CHARTS = [P1, P2, P3, P4]

const NOW = { from: '2026-11-02', to: '2026-11-07' }
const PREV = { from: '2026-10-26', to: '2026-10-31' }
const GROUPS = [
  { id: 'gMT', codes: ['MT01'] },
  { id: 'gIJ', codes: ['IJ01', '641900010'] },
]

function rows(over: Partial<StatsRowsExtra> = {}, top: Partial<StatsRowsData> = {}): StatsRowsData {
  const extra: StatsRowsExtra = {
    visits: [
      [P1, '20261102', '0930', '건강보험', 'D1'],
      [P2, '20261102', '1410', '건강보험', 'D2'],
      [null, '20261102', '1000', null, 'D1'],
      [P1, '20261104', '1005', '건강보험', 'D1'],
      [P3, '20261104', '0915', '건강보험', 'D2'],
      [P3, '20261104', '1530', '건강보험', 'D1'],
      [P3, '20261107', '0900', '자동차보험', 'D2'],
      [P1, '20261027', '1000', '건강보험', 'D1'],
      [P2, '20261029', '1100', '건강보험', 'D2'],
    ],
    people: [],
    doctors: [
      ['D1', '원장 A'],
      ['D2', '원장 B'],
    ],
    doctorDays: [],
    pays: [
      [P1, '20261102', 50_000],
      [P2, '20261102', 8_000],
      [P1, '20261104', 120_000],
      [P3, '20261104', 15_000],
      [P3, '20261107', 30_000],
      [P4, '20261105', 5_000],
      [P1, '20261027', 40_000],
      [P2, '20261029', 10_000],
    ],
    doses: [],
    sexes: [],
    dx: [],
    nonPays: [
      [P1, '20261102', 20_000],
      [P1, '20261104', 100_000],
    ],
    ...over,
  }
  return {
    v: 7,
    from: PREV.from,
    to: NOW.to,
    summary: { visits: 0, patients: 0, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [],
    patientDays: [],
    codes: [],
    rows: [
      [P1, '20261102', 'MT01', null],
      [P2, '20261102', 'IJ01', null],
      [P2, '20261102', '641900010', null],
      [P1, '20261104', 'MT01', null],
      [P1, '20261104', 'IJ01', null],
      [P3, '20261107', 'ij01', null],
      [P1, '20261027', 'MT01', null],
    ],
    report: { daily: [], monthly: [] },
    extra,
    ...top,
  }
}

function input(over: Partial<BoardComputeInput> = {}): BoardComputeInput {
  return { range: NOW, prev: PREV, today: '2026-12-05', rows: rows(), groups: GROUPS, codeNames: {}, appts: [], ...over }
}

const totals = (over: Partial<BoardComputeInput> = {}): RevenueTotals => {
  const result = computeRevenue(input(over))
  if (result === null) throw new Error('null이면 안 된다')
  return result
}

describe('computeRevenue 전체 · 기간 칸 (AC-10011.3 · AC-10011.5)', () => {
  it('AC-10011.3: 이번 기간 매출 = 환자·날 진료비 합, 내원 = 접수 줄 수, 진료한 날 = 접수 있는 날', () => {
    const { all } = totals()
    expect(all.rev).toBe(228_000)
    expect(all.visits).toBe(7)
    expect(all.days).toBe(3)
    expect(all.prev).toEqual({ rev: 50_000, visits: 2, days: 2, wdDays: [0, 1, 0, 1, 0, 0, 0] })
  })

  it('AC-10011.3: 8 요일별 매출·내원·진료한 날(월~일)', () => {
    const { all } = totals()
    expect(all.wdRev).toEqual([58_000, 0, 135_000, 5_000, 0, 30_000, 0])
    expect(all.wdVisits).toEqual([3, 0, 3, 0, 0, 1, 0])
    expect(all.wdDays).toEqual([1, 0, 1, 0, 0, 1, 0])
  })

  it('AC-10011.3: 74 환자·날 진료비를 그날 첫 접수 시각의 시에 더한다(접수 없는 수납 날은 빠짐)', () => {
    const { all } = totals()
    expect(all.hourRev).toHaveLength(24)
    expect(all.hourRev[9]).toBe(95_000)
    expect(all.hourRev[10]).toBe(120_000)
    expect(all.hourRev[14]).toBe(8_000)
    expect(all.hourRev.reduce((a, b) => a + b, 0)).toBe(223_000)
  })

  it('AC-10011.3: 2 매출 추이 칸 — 31일 이하는 하루씩(M/D)', () => {
    const result = totals()
    expect(result.unit).toBe('day')
    expect(result.labels).toEqual(['11/2', '11/3', '11/4', '11/5', '11/6', '11/7'])
    expect(result.all.trend).toEqual([58_000, 0, 135_000, 5_000, 0, 30_000])
  })

  it('AC-10011.3: 92일 이하는 주(월요일 M/D), 넘으면 달(YYYY-MM)', () => {
    const weeks = totals({ range: { from: '2026-09-03', to: '2026-11-07' }, prev: null })
    expect(weeks.unit).toBe('week')
    expect(weeks.labels[0]).toBe('9/3')
    expect(weeks.labels[1]).toBe('9/7')
    expect(weeks.labels.at(-1)).toBe('11/2')
    expect(weeks.all.trend.at(-1)).toBe(228_000)
    const months = totals({ range: { from: '2025-12-01', to: '2026-11-30' }, prev: null })
    expect(months.unit).toBe('month')
    expect(months.labels).toHaveLength(12)
    expect(months.labels.at(-1)).toBe('2026-11')
    expect(months.all.trend.at(-1)).toBe(228_000)
    expect(months.all.trend.at(-2)).toBe(50_000)
  })

  it('AC-10011.5·AC-10026.2: 14 1회 진료비 구간 = 접수 있는 환자·날의 진료비로 1만 미만 · 1~3만 · 3~10만 · 10만 넘게', () => {
    const { all } = totals()
    // 칸 이름 counts(내원 건수) — 'visits' 배열은 환자 줄처럼 보여 바꿨다(AC-10026.2)
    expect(all.bands).toEqual({ counts: [1, 1, 2, 1], amounts: [8_000, 15_000, 80_000, 120_000] })
  })

  it('AC-10011.5: 13 매출 쏠림 = 기간 진료비 합 순으로 위 10% · 20% · 50%(사람 수 올림)가 낸 매출', () => {
    expect(totals().spread).toEqual({ patients: 4, total: 228_000, top: [170_000, 170_000, 215_000] })
  })

  it('AC-10011.2: 7 구성 — 접수 있는 환자·날을 첫 번째 맞는 묶음(없으면 none)으로 나눈 내원·매출', () => {
    const { all } = totals()
    expect(all.mix).toEqual({ gMT: [2, 170_000], gIJ: [2, 38_000], none: [1, 15_000] })
    expect(all.prevMix).toEqual({ gMT: [1, 40_000], none: [1, 10_000] })
  })

  it('비급여 합(도우미 0.18.0 nonPays)', () => {
    expect(totals().all.nonPay).toBe(120_000)
  })
})

describe('computeRevenue 처방 · 원장님 나눔 (AC-10011.3)', () => {
  it("AC-10026.1: 원장님 = 그 환자 그날 접수 줄의 가장 작은 진료의 코드(열쇠 'd:' + 코드), 내원은 그 원장님 접수 줄 수", () => {
    const { byDoc } = totals()
    expect(Object.keys(byDoc).sort()).toEqual(['d:D1', 'd:D2'])
    expect(byDoc['d:D1']).toMatchObject({ rev: 185_000, visits: 4, days: 2, nonPay: 120_000 })
    expect(byDoc['d:D2']).toMatchObject({ rev: 38_000, visits: 3, days: 3, nonPay: 0 })
    expect(byDoc['d:D1'].prev).toEqual({ rev: 40_000, visits: 1, days: 1, wdDays: [0, 1, 0, 0, 0, 0, 0] })
    expect(byDoc['d:D2'].bands.counts).toEqual([1, 0, 1, 0])
  })

  it("AC-10026.1: 숫자만 5자리 넘는 원장님 코드도 빠지지 않고 'd:' 열쇠로 나뉘며 저장본 검사를 지난다", () => {
    const data = rows()
    // D1 → 123456 · D2 → 234567(차례는 그대로라 그날 원장님도 그대로)
    const code = (doc: string | null) => (doc === 'D1' ? '123456' : doc === 'D2' ? '234567' : doc)
    data.extra!.visits = data.extra!.visits.map(([chart, day, time, ins, doc]) => [chart, day, time, ins, code(doc)])
    const result = totals({ rows: data })
    expect(Object.keys(result.byDoc).sort()).toEqual(['d:123456', 'd:234567'])
    expect(result.byDoc['d:123456']).toMatchObject({ rev: 185_000, visits: 4 })
    expect(result.byDoc['d:234567']).toMatchObject({ rev: 38_000, visits: 3 })
    expect(Object.keys(result.byDocRx).sort()).toEqual(['d:123456', 'd:234567'])
    const board = validateBoardTotals(JSON.parse(JSON.stringify({ v: 1, summary: null, revenue: result, patients: null, retention: null, rx: null, people: null, ops: null })))
    expect(board?.revenue?.byDoc['d:234567']?.rev).toBe(38_000)
  })

  it('처방 묶음 · 코드(code: 앞말, 대문자) = 그 처방이 든 환자·날의 진료비', () => {
    const { byRx } = totals()
    expect(Object.keys(byRx).sort()).toEqual(['code:641900010', 'code:IJ01', 'code:MT01', 'gIJ', 'gMT'])
    expect(byRx.gMT).toMatchObject({ rev: 170_000, visits: 2, days: 2 })
    expect(byRx.gMT.prev).toMatchObject({ rev: 40_000, visits: 1 })
    expect(byRx.gIJ).toMatchObject({ rev: 158_000, visits: 3, days: 3 })
    expect(byRx['code:IJ01'].rev).toBe(158_000)
    expect(byRx['code:641900010'].rev).toBe(8_000)
    expect(byRx.gMT.hourRev[9]).toBe(50_000)
    expect(byRx.gMT.trend).toEqual([50_000, 0, 120_000, 0, 0, 0])
  })

  it('원장님 × 처방 묶음(코드는 나누지 않음)', () => {
    const { byDocRx } = totals()
    expect(byDocRx['d:D1'].gMT).toMatchObject({ rev: 170_000, visits: 2 })
    expect(byDocRx['d:D1'].gIJ).toMatchObject({ rev: 120_000, visits: 1 })
    expect(byDocRx['d:D2'].gIJ).toMatchObject({ rev: 38_000, visits: 2 })
    expect(Object.keys(byDocRx['d:D2'])).not.toContain('code:IJ01')
  })
})

describe('computeRevenue 자료 갈래', () => {
  it('금액 줄(pays)이 없는 답(도우미 0.11.0 전)이면 null', () => {
    const data = rows()
    delete data.extra!.pays
    expect(computeRevenue(input({ rows: data }))).toBeNull()
  })

  it('비급여 줄이 없는 답(v6)이면 비급여 합은 null', () => {
    const data = rows({}, { v: 6 })
    delete data.extra!.nonPays
    const result = totals({ rows: data })
    expect(result.all.nonPay).toBeNull()
    expect(result.byDoc['d:D1'].nonPay).toBeNull()
  })

  it('불러온 줄이 앞 기간을 덮지 않으면 앞 기간 값은 null', () => {
    const result = totals({ rows: rows({}, { from: '2026-10-28' }) })
    expect(result.all.prev).toBeNull()
    expect(result.all.prevMix).toBeNull()
    expect(result.byRx.gMT.prev).toBeNull()
  })
})

describe('AC-10004.7 · AC-10024.1 합계만 낸다', () => {
  it('AC-10004.7: 모든 숫자가 유한한 수이고 저장본 board 검사를 지난다', () => {
    const result = totals()
    const walk = (value: unknown): void => {
      if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true)
      else if (Array.isArray(value)) value.forEach(walk)
      else if (value !== null && typeof value === 'object') Object.values(value).forEach(walk)
      else expect(value === null || typeof value === 'string' || typeof value === 'boolean').toBe(true)
    }
    walk(result)
    const board = { v: 1, summary: null, revenue: result, patients: null, retention: null, rx: null, people: null, ops: null }
    expect(validateBoardTotals(JSON.parse(JSON.stringify(board)))).not.toBeNull()
  })

  it('AC-10024.1: 차트번호 · 환자별 날짜 줄이 합계에 없다', () => {
    const text = JSON.stringify(totals())
    for (const chart of CHARTS) expect(text).not.toContain(chart)
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(text).not.toMatch(/2026110\d/)
  })
})
