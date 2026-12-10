import { describe, expect, it } from 'vitest'
import { visitHours, VISIT_HOURS } from '@/lib/analytics/visitHours'
import { validateBoardTotals } from '@/lib/payload/board'
import type { StatsRowsData } from '@/workers/stats/helperData'
import type { BoardAppt, BoardComputeInput } from './input'
import { computeOps, LEAD_NAMES, OPS_TOP_CODES, type OpsTotals } from './ops'
import { stayTotals } from './stays'

// 운영·예약 탭 Worker 셈(spec stats-board REQ-10016, design.md §3). 차트번호 · 시각 · 원장님이 든 접수 줄과 예약 탭 예약을
// 합계(요일·10분 칸·시 칸 건수, 예약 있던 내원, 놓친 매출, 미리 잡은 날수)로만 바꾼다. 시험 자료의 차트번호·코드·금액은 지어낸 값이다.
// 2026-11-02는 월요일, 2026-10-27은 화요일, 2026-11-07은 토요일이다
const G1 = 't0000000000000001' // 물리: MM042
const G2 = 't0000000000000002' // 도수: DS060, 주사(INJ01)를 함께 받으면 빼는 처방

function rows(over: Partial<StatsRowsData> = {}): StatsRowsData {
  return {
    v: 6,
    from: '2026-10-26',
    to: '2026-11-08',
    summary: { visits: 0, patients: 0, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [],
    patientDays: [
      ['100001', '20261102', 2, null],
      ['100002', '20261102', 1, null],
      ['100003', '20261103', 1, null],
      ['100002', '20261107', 1, null],
      ['100004', '20261027', 1, null],
    ],
    codes: [],
    rows: [
      ['100001', '20261102', 'MM042', null],
      ['100001', '20261102', 'DS060', null],
      ['100002', '20261102', 'MM042', null],
      ['100003', '20261103', 'INJ01', null],
      ['100002', '20261107', 'DS060', null],
      ['100004', '20261027', 'MM042', null],
    ],
    report: { daily: [], monthly: [] },
    extra: {
      visits: [
        ['100001', '20261102', '0850', '건강보험', '01'], // 월 08:50 → 10분 칸 53 · 8시
        ['100001', '20261102', '1310', '건강보험', '01'], // 월 13:10 → 79 · 13시(같은 환자·날 두 번째 접수)
        ['100002', '20261102', '1745', '건강보험', '02'], // 월 17:45 → 106 · 17시
        ['100003', '20261103', '0930', '자동차보험', '01'], // 화 09:30 → 57 · 9시
        [null, '20261103', null, null, null], // 화 시각·차트번호·원장님 모름
        ['100002', '20261107', '0705', '건강보험', '02'], // 토 07:05 → 42 · 8시 칸으로(8시 전)
        ['100004', '20261027', '1000', '건강보험', '01'], // 비교 기간 화 10:00 → 60
        ['100009', '20261109', '1000', '건강보험', '01'], // 보는 기간 밖
      ],
      people: [],
      doctors: [
        ['01', '원장 A'],
        ['02', '원장 B'],
      ],
      doctorDays: [],
      pays: [
        ['100001', '20261102', 30000],
        ['100002', '20261102', 12000],
        ['100003', '20261103', 20000],
        ['100002', '20261107', 8000],
      ],
      doses: [],
    },
    ...over,
  }
}

const APPTS: BoardAppt[] = [
  { chart: '100001', day: '2026-11-02', staff: 's1', kind: 'k1', state: 'came', made: '2026-11-02' }, // 당일
  { chart: '100003', day: '2026-11-03', staff: 's1', kind: 'k1', state: 'came', made: '2026-11-01' }, // 2일 전
  { chart: '100005', day: '2026-11-04', staff: 's2', kind: 'k1', state: 'noshow', made: '2026-10-20' }, // 15일 전
  { chart: '100006', day: '2026-11-05', staff: 's2', kind: 'k2', state: 'noshow', made: '2026-11-04' }, // 1일 전
  { chart: '100002', day: '2026-11-07', staff: 's1', kind: 'k2', state: 'cancel', made: '2026-11-01' }, // 취소: 예약 있던 내원 · 날수에서 빠짐
  { chart: '', day: '2026-11-06', staff: null, kind: 'k2', state: 'noshow', made: null }, // 차트번호 없는 안 옴
  { chart: '0100002', day: '2026-11-02', staff: 's1', kind: 'k2', state: 'came', made: '2026-10-28' }, // 앞자리 0이 붙은 차트번호, 5일 전
  { chart: '100004', day: '2026-10-27', staff: 's1', kind: 'k1', state: 'came', made: '2026-10-27' }, // 비교 기간
]

function input(over: Partial<BoardComputeInput> = {}): BoardComputeInput {
  return {
    range: { from: '2026-11-02', to: '2026-11-08' },
    prev: { from: '2026-10-26', to: '2026-11-01' },
    today: '2026-11-09',
    rows: rows(),
    groups: [
      { id: G1, codes: ['MM042'] },
      { id: G2, codes: ['DS060'], out: ['INJ01'] },
    ],
    codeNames: {},
    appts: APPTS,
    ...over,
  }
}

function totals(over: Partial<BoardComputeInput> = {}): OpsTotals {
  const got = computeOps(input(over))
  if (got === null) throw new Error('합계가 없어요')
  return got
}

const WD = (mon: number, tue: number, sat: number) => [mon, tue, 0, 0, 0, sat, 0]

describe('AC-10016.2 진료시간 밖 접수 · AC-10016.1 시간대별 접수 · 요일별 내원: 접수를 요일 · 10분 칸 · 시 칸 건수로만 센다', () => {
  it('AC-10016.2: 전체 · 원장님마다 요일 건수와 [요일, 10분 칸, 건](건 있는 칸만)을 세고, 접수 있던 날을 요일마다 센다', () => {
    const { arrivals: visits } = totals()
    expect(visits).not.toBeNull()
    expect(visits!.open).toEqual(WD(1, 1, 1))
    expect(visits!.all).toEqual({
      n: 6,
      wd: WD(3, 2, 1),
      mn: [
        [1, 53, 1],
        [1, 79, 1],
        [1, 106, 1],
        [2, 57, 1],
        [6, 42, 1],
      ],
    })
    expect(visits!.byDoc).toEqual({
      'd:01': { n: 3, wd: WD(2, 1, 0), mn: [[1, 53, 1], [1, 79, 1], [2, 57, 1]] },
      'd:02': { n: 2, wd: WD(1, 0, 1), mn: [[1, 106, 1], [6, 42, 1]] },
    })
  })

  it('AC-10016.1: 처방 묶음(빼는 처방 규칙 그대로) · 코드마다 그 처방을 받은 환자·날의 접수를 시 칸(8~20시로 접음)으로 센다', () => {
    const { arrivals: visits } = totals()
    const g1 = { n: 3, wd: WD(3, 0, 0), hr: [[1, 8, 1], [1, 13, 1], [1, 17, 1]] }
    const g2 = { n: 3, wd: WD(2, 0, 1), hr: [[1, 8, 1], [1, 13, 1], [6, 8, 1]] }
    expect(visits!.byRx).toEqual({
      [G1]: g1,
      [G2]: g2,
      'code:MM042': g1,
      'code:DS060': g2,
      'code:INJ01': { n: 1, wd: WD(0, 1, 0), hr: [[2, 9, 1]] },
    })
    expect(visits!.byDocRx).toEqual({
      'd:01': {
        [G1]: { n: 2, wd: WD(2, 0, 0), hr: [[1, 8, 1], [1, 13, 1]] },
        [G2]: { n: 2, wd: WD(2, 0, 0), hr: [[1, 8, 1], [1, 13, 1]] },
        'code:MM042': { n: 2, wd: WD(2, 0, 0), hr: [[1, 8, 1], [1, 13, 1]] },
        'code:DS060': { n: 2, wd: WD(2, 0, 0), hr: [[1, 8, 1], [1, 13, 1]] },
        'code:INJ01': { n: 1, wd: WD(0, 1, 0), hr: [[2, 9, 1]] },
      },
      'd:02': {
        [G1]: { n: 1, wd: WD(1, 0, 0), hr: [[1, 17, 1]] },
        [G2]: { n: 1, wd: WD(0, 0, 1), hr: [[6, 8, 1]] },
        'code:MM042': { n: 1, wd: WD(1, 0, 0), hr: [[1, 17, 1]] },
        'code:DS060': { n: 1, wd: WD(0, 0, 1), hr: [[6, 8, 1]] },
      },
    })
  })

  it('AC-10016.1: 10분 칸을 시로 모아 8~20시로 접은 칸은 지금 시간대별 접수 셈(visitHours)의 칸과 같다', () => {
    const { arrivals: visits } = totals()
    const lines = rows()
      .extra!.visits.filter(([, day]) => day >= '20261102' && day <= '20261108')
      .map(([, day, time, , doc]) => ({ p: 0, d: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`, h: time === null ? null : Number(time.slice(0, 2)), ins: null, doc }))
    const want = visitHours(lines, '2026-11-02', '2026-11-08')
    const grid = want.rows.map(() => VISIT_HOURS.map(() => 0))
    for (const [w, bin, n] of visits!.all.mn) grid[w - 1][Math.min(20, Math.max(8, Math.floor(bin / 6))) - 8] += n
    expect(grid).toEqual(want.rows.map((row) => row.cells))
    expect(visits!.open.filter((_, i) => want.rows[i].openDays > 0).length).toBe(want.rows.filter((row) => row.openDays > 0).length)
  })

  it('AC-10016.1: 비교 기간을 도우미 답이 덮으면 같은 셈의 건수(처방은 보는 기간과 같은 열쇠, 건만)를 둔다', () => {
    const { prevArrivals: prevVisits } = totals()
    expect(prevVisits).toEqual({
      open: [0, 1, 0, 0, 0, 0, 0],
      all: { n: 1, wd: [0, 1, 0, 0, 0, 0, 0], mn: [[2, 60, 1]] },
      byDoc: { 'd:01': { n: 1, wd: [0, 1, 0, 0, 0, 0, 0], mn: [[2, 60, 1]] } },
      byRx: { [G1]: 1, [G2]: 0, 'code:MM042': 1, 'code:DS060': 0, 'code:INJ01': 0 },
      byDocRx: { 'd:01': { [G1]: 1, 'code:MM042': 1 } },
    })
    // 도우미 답이 비교 기간 앞을 덮지 않으면 비교 칸은 없다
    expect(totals({ rows: rows({ from: '2026-10-28' }) }).prevArrivals).toBeNull()
    expect(totals({ prev: null }).prevArrivals).toBeNull()
  })

  it('AC-10016.1: 코드 나눔은 묶음 코드와 접수 많은 코드 위 30개만 둔다(저장 몸 크기)', () => {
    const many = Array.from({ length: 35 }, (_, i) => `X${String(i).padStart(2, '0')}`)
    const extraRows: StatsRowsData['rows'] = []
    const extraVisits: NonNullable<StatsRowsData['extra']>['visits'] = []
    many.forEach((code, i) => {
      // 코드 Xnn은 nn+1명이 받음 → 많은 차례 X34 … X05가 위 30개
      for (let k = 0; k <= i; k++) {
        const chart = `2${String(i).padStart(2, '0')}${String(k).padStart(3, '0')}`
        extraRows.push([chart, '20261104', code, null])
        extraVisits.push([chart, '20261104', '1000', null, null])
      }
    })
    const base = rows()
    const got = totals({ rows: { ...base, rows: [...base.rows, ...extraRows], extra: { ...base.extra!, visits: [...base.extra!.visits, ...extraVisits] } } })
    const codeKeys = Object.keys(got.arrivals!.byRx).filter((key) => key.startsWith('code:'))
    expect(OPS_TOP_CODES).toBe(30)
    expect(codeKeys).toContain('code:MM042') // 묶음 코드는 늘 둔다
    expect(codeKeys).toContain('code:DS060')
    expect(codeKeys).toContain('code:X34')
    expect(codeKeys).toContain('code:X05')
    expect(codeKeys).not.toContain('code:X04')
    expect(codeKeys).not.toContain('code:X00')
  })

  it("AC-10016.1·AC-10026.1: 숫자만 5자리 넘는 원장님 코드도 빼지 않고 'd:' 열쇠로 나누고(저장본 검사 지남), 도우미 v2 답(접수 줄 없음)이면 접수 칸은 없다", () => {
    const base = rows()
    const odd = totals({ rows: { ...base, extra: { ...base.extra!, visits: [['100001', '20261102', '0850', null, '123456']] } } })
    expect(Object.keys(odd.arrivals!.byDoc)).toEqual(['d:123456'])
    expect(odd.arrivals!.byDoc['d:123456']!.n).toBe(1)
    const board = validateBoardTotals(JSON.parse(JSON.stringify({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: odd })))
    expect(board?.ops?.arrivals?.byDoc['d:123456']?.n).toBe(1)
    expect(odd.arrivals!.all.n).toBe(1)
    const old = totals({ rows: rows({ v: 2, extra: undefined }) })
    expect(old.arrivals).toBeNull()
    expect(old.prevArrivals).toBeNull()
  })
})

describe('AC-10016.4 예약 vs 그냥 온 환자 · 안 옴·취소로 놓친 매출 · 예약 미리 잡는 날수', () => {
  it('AC-10016.4: 97 = 내원 건(접수) 가운데 그날 그 환자 예약(취소 아님, 차트번호 앞자리 0 무시)이 있던 건', () => {
    const { appts } = totals()
    expect(appts!.visits).toBe(5)
    expect(appts!.booked).toBe(4) // 100001(2건) · 100003 · 0100002 = 100002의 11/2. 11/7 100002는 취소 예약이라 빠짐
  })

  it('AC-10016.4: 98 = 종류마다 안 온 예약 건수 × 그 종류 온 예약(그날 진료비가 있는 것)의 평균 진료비, 원 미만은 종류마다 버림', () => {
    const { appts } = totals()
    expect(appts!.noshow).toBe(3)
    // k1: 안 옴 1 × (30,000 + 20,000) ÷ 2 = 25,000 · k2: 안 옴 2 × 12,000 ÷ 1 = 24,000
    expect(appts!.lost).toBe(49000)
    const base = rows()
    expect(totals({ rows: { ...base, extra: { ...base.extra!, pays: undefined } } }).appts!.lost).toBeNull()
  })

  it('AC-10016.4: 96 = 예약 만든 날과 예약 날 사이 날수를 당일 · 1일 전 · 2–3일 전 · 4–7일 전 · 8일 넘게로 센다(취소·만든 날 모름은 뺀다)', () => {
    const { appts } = totals()
    expect(LEAD_NAMES).toEqual(['당일', '1일 전', '2–3일 전', '4–7일 전', '8일 넘게'])
    expect(appts!.lead).toEqual([1, 1, 1, 1, 1])
  })

  it('AC-10016.4: 비교 기간도 같은 셈이고, 보는 기간에 예약이 하나도 없으면 예약 칸은 없다', () => {
    const got = totals()
    expect(got.prevAppts).toEqual({ visits: 1, booked: 1, noshow: 0, lost: 0, lead: [1, 0, 0, 0, 0] })
    const none = totals({ appts: [] })
    expect(none.appts).toBeNull()
    expect(none.prevAppts).toBeNull()
  })
})

describe('AC-10016.1 합계만 낸다: 차트번호 · 환자별 날짜 줄이 없다', () => {
  it('AC-10016.1: 답 어디에도 차트번호 모양 글 · YYYY-MM-DD 글이 없다', () => {
    const text = JSON.stringify(totals())
    expect(text).not.toMatch(/"\d{5,}"/) // 숫자만 5자리 이상인 글(값 · 열쇠)
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    for (const chart of ['100001', '100002', '100003', '100004', '100005', '100006', '0100002']) expect(text).not.toContain(chart)
  })
})

describe('AC-10026.2 합계 칸 이름: 환자 줄처럼 보이는 visits 객체 칸은 arrivals', () => {
  it("AC-10026.2: 접수 합계는 arrivals · prevArrivals 칸에 두고 'visits' 열쇠는 숫자 칸(예약 있던 내원 수)에만 있다", () => {
    const got = totals()
    expect(Object.keys(got).sort()).toEqual(['appts', 'arrivals', 'prevAppts', 'prevArrivals', 'prevStays', 'stays'])
    expect(typeof got.appts!.visits).toBe('number')
  })
})

// 환자가 머문 시간(spec new-stay AC-10906.1 · AC-10903.6 · AC-10903.7): 운영 합계 네 칸 뒤에 stays · prevStays를 더한다.
// 셈은 stays.ts(stayTotals)가 하고 여기서는 붙는 자리 · 견줄 기간 · 고른 코드가 가는지만 본다
function withStays(over: Partial<StatsRowsData> = {}): StatsRowsData {
  const base = rows()
  return {
    ...base,
    v: 8,
    extra: {
      ...base.extra!,
      sexes: [],
      dx: [],
      nonPays: [],
      stays: [
        ['100001', '20261102', '0850', 40],
        ['100001', '20261102', '1310', null],
        ['100002', '20261102', '1745', 25],
        ['100003', '20261103', '0930', 70],
        ['100004', '20261027', '1000', 15],
      ],
    },
    ...over,
  }
}

describe('AC-10906.1 · AC-10903.6 · AC-10903.7 운영 합계에 머문 시간 두 칸', () => {
  it('AC-10906.1: 지금 네 칸 뒤에 stays · prevStays가 붙고 값은 그 기간 · 견줄 기간의 stayTotals다(고른 코드 그대로)', () => {
    const stay = { view: ['MM042'], skip: ['DS060'] }
    const got = totals({ rows: withStays(), stay })
    expect(Object.keys(got)).toEqual(['arrivals', 'prevArrivals', 'appts', 'prevAppts', 'stays', 'prevStays'])
    expect(got.stays).toEqual(stayTotals(withStays(), { from: '2026-11-02', to: '2026-11-08' }, stay))
    expect(got.prevStays).toEqual(stayTotals(withStays(), { from: '2026-10-26', to: '2026-11-01' }, stay))
    expect(got.stays!.all).toBe(4)
    expect(got.prevStays!.all).toBe(1)
  })

  it('AC-10906.1: 고른 코드가 없으면 빈 코드로 센다(모든 내원)', () => {
    const got = totals({ rows: withStays() })
    expect(got.stays).toEqual(stayTotals(withStays(), { from: '2026-11-02', to: '2026-11-08' }, { view: [], skip: [] }))
    expect(got.stays!.noView + got.stays!.withSkip).toBe(0)
  })

  it('AC-10903.6: 견줄 기간이 없거나 불러온 범위가 그 기간을 다 덮지 않으면 prevStays는 null이다', () => {
    expect(totals({ rows: withStays(), prev: null }).prevStays).toBeNull()
    expect(totals({ rows: withStays({ from: '2026-10-28' }) }).prevStays).toBeNull()
    expect(totals({ rows: withStays({ from: '2026-10-28' }) }).stays).not.toBeNull()
  })

  it('AC-10903.7: 머문 시간 줄이 모름인 답(v7 이하 · v2)이면 stays · prevStays는 null이다', () => {
    const v6 = totals()
    expect(v6.stays).toBeNull()
    expect(v6.prevStays).toBeNull()
    const old = totals({ rows: rows({ v: 2, extra: undefined }) })
    expect([old.stays, old.prevStays]).toEqual([null, null])
  })

  it('AC-10906.1: 머문 시간 두 칸이 붙은 합계도 저장본 board 검사를 지난다', () => {
    const got = totals({ rows: withStays(), stay: { view: [], skip: ['INJ01'] } })
    const board = validateBoardTotals(JSON.parse(JSON.stringify({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: got })))
    expect(board?.ops?.stays).toEqual(got.stays)
    expect(board?.ops?.prevStays).toEqual(got.prevStays)
  })
})
