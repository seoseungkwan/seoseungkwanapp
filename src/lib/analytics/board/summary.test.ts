import { describe, expect, it } from 'vitest'
import type { RxGroupDef } from '@/types/analysis'
import type { StatsRowsData } from '@/workers/stats/helperData'
import { validateBoardTotals } from '@/lib/payload/board'
import type { BoardComputeInput } from './input'
import { computeRetention } from './retention'
import { PEER_METRICS, computeSummary } from './summary'

// 요약 탭 합계 셈(stats-board design.md §3, 환자 자료 구역): 비슷한 병원 지표 여섯(peer) · 이번 주 묶음 건수(week) ·
// 접수 원장님별 내원·신환·매출(docs). 차트번호 · 환자별 날짜 줄은 내지 않는다. 차트번호 · 이름 · 금액은 모두 지어낸 값이다.
// 2026-12-05는 토요일이다(어제 12/4 금, 이번 주 월요일 11/30)

const TODAY = '2026-12-05'
const A = '200001' // 11/2 신환 → 11/10 다시 옴 → 12/3
const B = '200002' // 11/3 신환(접수 2건) → 다시 안 옴
const C = '200003' // 옛 환자: 10/15 · 11/5 · 11/30 · 12/1
const D = '200004' // 11/20 신환(30일이 아직 안 지남)
const E = '200005' // 10/5 신환 → 10/20 다시 옴

// [차트번호, 진료일, 접수 수, 첫 내원, 90일초진, 신환 표시]
const PATIENT_DAYS: StatsRowsData['patientDays'] = [
  [E, '20261005', 1, '20261005', 0, 1],
  [C, '20261015', 1, '20200101', 0, 0],
  [E, '20261020', 1, '20261005', 0, 0],
  [A, '20261102', 1, '20261102', 0, 1],
  [B, '20261103', 2, '20261103', 0, 1],
  [C, '20261105', 1, '20200101', 0, 0],
  [A, '20261110', 1, '20261102', 0, 0],
  [D, '20261120', 1, '20261120', 0, 1],
  [C, '20261130', 1, '20200101', 0, 0],
  [C, '20261201', 1, '20200101', 0, 0],
  [A, '20261203', 1, '20261102', 0, 0],
]
// 처방 줄 [차트번호, 진료일, 코드, 첫 내원]
const ROWS: StatsRowsData['rows'] = [
  [C, '20261130', 'MM042', '20200101'],
  [C, '20261130', 'DS060', '20200101'],
  [C, '20261201', 'MM042', '20200101'],
  [C, '20261201', 'INJ1', '20200101'],
  [A, '20261203', 'DS060', '20261102'],
  [A, '20261203', 'MM042', '20261102'],
  [A, '20261203', 'XOUT', '20261102'],
  [A, '20261102', 'DS060', '20261102'],
]
// 접수 줄 [차트번호, 진료일, 접수 시각, 보험, 진료의]
const VISITS: NonNullable<StatsRowsData['extra']>['visits'] = [
  [E, '20261005', '0900', '건강보험', 'D01'],
  [C, '20261015', '1000', '건강보험', 'D02'],
  [E, '20261020', '0900', '건강보험', 'D01'],
  [A, '20261102', '0900', '건강보험', 'D01'],
  [B, '20261103', '0900', '건강보험', 'D02'],
  [B, '20261103', '1400', '건강보험', 'D02'],
  [C, '20261105', '1000', '건강보험', 'D01'],
  [A, '20261110', '1100', '건강보험', 'D01'],
  [D, '20261120', '1500', '자동차보험', 'D02'],
  [C, '20261130', '0930', '건강보험', 'D01'],
  [C, '20261201', '0930', '건강보험', 'D01'],
  [A, '20261203', '1000', '건강보험', 'D02'],
]
// 환자·날 진료비 총액(원)
const PAYS: [string, string, number][] = [
  [E, '20261005', 25_000],
  [C, '20261015', 7_000],
  [E, '20261020', 5_000],
  [A, '20261102', 30_000],
  [B, '20261103', 50_000],
  [C, '20261105', 20_000],
  [A, '20261110', 15_000],
  [D, '20261120', 40_000],
  [C, '20261130', 10_001],
  [C, '20261201', 9_000],
  [A, '20261203', 12_000],
]

const DATA: StatsRowsData = {
  v: 6,
  from: '2026-10-01',
  to: '2026-12-05',
  summary: { visits: 12, patients: 5, newPatients: 4, noChart: 0, duplicate: 0, noFirst: 0 },
  days: [],
  patientDays: PATIENT_DAYS,
  codes: [],
  rows: ROWS,
  report: { daily: [], monthly: [] },
  extra: {
    visits: VISITS,
    people: [],
    doctors: [
      ['D01', '원장 A'],
      ['D02', '원장 B'],
    ],
    doctorDays: [],
    pays: PAYS,
    doses: [],
  },
}

// 묶음 셋(열쇠 = 통계 탭 묶음 열쇠): 도수 · 주사 · 물리(XOUT을 받은 날은 세지 않음)
const G1 = 't1111111111111111'
const G2 = 't2222222222222222'
const G3 = 't3333333333333333'
const GROUPS: RxGroupDef[] = [
  { id: G1, codes: ['DS060'] },
  { id: G2, codes: ['INJ1', 'INJ2'] },
  { id: G3, codes: ['MM042'], out: ['XOUT'] },
]

function input(over: Partial<BoardComputeInput> = {}): BoardComputeInput {
  return {
    range: { from: '2026-11-01', to: '2026-11-30' },
    prev: { from: '2026-10-01', to: '2026-10-31' },
    today: TODAY,
    rows: DATA,
    groups: GROUPS,
    codeNames: {},
    appts: [],
    ...over,
  }
}

const CHART_LIKE = /^\d{5,}$/
const DAY_LIKE = /^\d{4}-\d{2}-\d{2}$/
function strings(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(strings)
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => [key, ...strings(item)])
  return []
}

describe('AC-10010.6 computeSummary: 비슷한 병원과 견줄 지표 여섯(peer, 칸 이름은 SQL 함수와 같음)', () => {
  it('AC-10010.6: 지표 이름은 stats_peer_medians가 읽는 여섯 칸 그대로다', () => {
    expect(PEER_METRICS).toEqual(['visits', 'newPatients', 'revenuePerVisit', 'revisit30', 'onceRate', 'perDay'])
    expect(Object.keys(computeSummary(input())!.peer)).toEqual([...PEER_METRICS])
  })

  it('AC-10010.6·AC-10026.5: 11월 — 내원(접수 건수) 7 · 신환 3 · 건당 진료비 23,571원(버림) · 하루 평균 1.1건 · 30일 재방문율 50.0% · 1회 신환은 다음 달 말(12/31)이 아직 안 와 null', () => {
    const { peer } = computeSummary(input())!
    // 내원 = 11월 접수 1+2+1+1+1+1, 진료한 날 6일 → 7 ÷ 6 = 1.16… → 1.1
    // 매출 30,000+50,000+20,000+15,000+40,000+10,001 = 165,001 → ÷ 7 = 23,571.57… → 23,571
    // 30일 재방문: 자료 끝 12/4 − 30일 = 11/4까지 온 신환 A · B 가운데 A만 30일 안에 다시 옴 → 50.0 (D는 아직 30일이 안 지나 빠짐)
    // 1회 신환(32와 같은 정의): 첫 내원 뒤 다음 달 말까지 — 11월 신환은 12/31까지 봐야 해 자료 끝(12/4) 안에 다 지난 사람이 없다 → null
    expect(peer).toEqual({ visits: 7, newPatients: 3, revenuePerVisit: 23_571, revisit30: 50, onceRate: null, perDay: 1.1 })
  })

  it('AC-10010.6·AC-10026.5: 10월 — 신환 E가 10/20에 다시 와 30일 재방문율 100.0% · 1회 신환 0.0%(다음 달 말 11/30이 자료 끝 안)', () => {
    const { peer } = computeSummary(input({ range: { from: '2026-10-01', to: '2026-10-31' }, prev: null }))!
    expect(peer).toEqual({ visits: 3, newPatients: 1, revenuePerVisit: 12_333, revisit30: 100, onceRate: 0, perDay: 1 })
  })

  it('AC-10010.6: 금액 줄이 없는 옛 답이면 건당 진료비만 null이고 원장님 줄은 없다', () => {
    const old: StatsRowsData = { ...DATA, v: 2, extra: undefined }
    const totals = computeSummary(input({ rows: old }))!
    expect(totals.peer.revenuePerVisit).toBeNull()
    expect(totals.peer.visits).toBe(7)
    expect(totals.docs).toEqual([])
  })
})

describe('AC-10010.2 computeSummary: 이번 주(월~어제) 묶음 건수(week)', () => {
  it('AC-10010.2: 11/30(월)~12/4(금) 환자·날마다 묶음 규칙(빼는 처방 포함)으로 센다 — 같은 날 같은 환자는 1건', () => {
    const { week } = computeSummary(input())!
    // 도수: C 11/30 · A 12/3 → 2, 주사: C 12/1 → 1, 물리: C 11/30 · C 12/1 (A 12/3은 XOUT이라 빠짐) → 2. 11/2 줄은 이번 주 밖
    expect(week).toEqual({ from: '11/30', to: '12/4', groups: { [G1]: 2, [G2]: 1, [G3]: 2 } })
  })

  it('AC-10010.2: 불러온 줄이 이번 주를 덮지 않으면 null', () => {
    expect(computeSummary(input({ rows: { ...DATA, to: '2026-12-02' } }))!.week).toBeNull()
    expect(computeSummary(input({ rows: { ...DATA, from: '2026-12-01' } }))!.week).toBeNull()
  })

  it('AC-10010.6·AC-10026.5: 다음 달 말이 자료 끝 뒤인 신환은 1회 신환을 셀 수 없다(null)', () => {
    const { peer } = computeSummary(input({ range: { from: '2026-11-05', to: '2026-12-04' }, prev: null }))!
    // 11/5~12/4 신환은 D(11/20) 하나 — 다음 달 말 12/31이 자료 끝(12/4) 뒤라 아직 셀 수 없다. 12월 신환은 없다
    expect(peer.onceRate).toBeNull()
    const dec = computeSummary(input({ range: { from: '2026-12-01', to: '2026-12-04' }, prev: null }))!
    expect(dec.peer.onceRate).toBeNull()
    expect(dec.peer.revisit30).toBeNull()
  })
})

describe('AC-10010.1 computeSummary: 접수 원장님별 내원 · 신환 · 매출(원장님 거르기용, 지금 기간 · 비교 기간)', () => {
  it("AC-10010.1·AC-10026.1: 매출은 환자·날 진료비를 그날 접수 원장님에게, 신환은 첫 내원 날 접수 원장님에게 센다(열쇠 = 'd:' + 코드)", () => {
    expect(computeSummary(input())!.docs).toEqual([
      { key: 'd:D01', now: { visits: 4, newPatients: 1, revenue: 75_001 }, prev: { visits: 2, newPatients: 1, revenue: 30_000 } },
      { key: 'd:D02', now: { visits: 3, newPatients: 2, revenue: 90_000 }, prev: { visits: 1, newPatients: 0, revenue: 7_000 } },
    ])
  })

  it("AC-10026.1: 숫자만 5자리 넘는 원장님 코드도 빼지 않고 'd:' 열쇠로 내며 저장본 검사가 board 줄을 버리지 않는다", () => {
    const odd: StatsRowsData = {
      ...DATA,
      extra: { ...DATA.extra!, visits: [...VISITS, [A, '20261111', '0900', '건강보험', '123456']] },
    }
    const summary = computeSummary(input({ rows: odd }))!
    expect(summary.docs.map((doc) => doc.key)).toEqual(['d:123456', 'd:D01', 'd:D02'])
    expect(summary.docs[0]!.now.visits).toBe(1)
    const board = validateBoardTotals({ v: 1, summary, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null })
    expect(board?.summary?.docs.map((doc) => doc.key)).toEqual(['d:123456', 'd:D01', 'd:D02'])
  })

  it('AC-10010.1: 비교 기간이 없으면 prev는 null이다', () => {
    const docs = computeSummary(input({ prev: null }))!.docs
    expect(docs.map((doc) => doc.prev)).toEqual([null, null])
  })
})

describe('AC-10010.1 computeSummary: 합계만 낸다(차트번호 · 날짜 줄 없음)', () => {
  it('AC-10010.1: 답의 어느 글에도 숫자만 5자리 넘는 글 · YYYY-MM-DD 글이 없다', () => {
    for (const text of strings(computeSummary(input()))) {
      expect(text).not.toMatch(CHART_LIKE)
      expect(text).not.toMatch(DAY_LIKE)
    }
  })
})

describe('AC-10026.5 요약 탭 1회 신환 = 32 1회 신환(한 정의)', () => {
  // 그 기간 신환 가운데 첫 내원 뒤 다음 달 말까지 다시 오지 않은 몫. 32는 재방문·이탈 합계의 달 칸(follow)으로 센다.
  // 자료 끝을 2027-01-04로 늘려 11월 신환도 다음 달 말(12/31)까지 다 지나게 한다
  const later = input({ today: '2027-01-05', rows: { ...DATA, to: '2027-01-04' } })
  const followRate = (month: string, at: BoardComputeInput) => {
    const cell = computeRetention({ ...at, range: { from: `${month}-01`, to: `${month}-${month.endsWith('10') ? '31' : '30'}` } })!.follow[month]!.all
    expect(cell.partial).toBe(false)
    return Math.floor(((cell.fresh - cell.back) * 1000) / cell.fresh) / 10
  }

  it('AC-10026.5: 11월 — 신환 A · B · D 가운데 다음 달 말까지 다시 안 온 B · D → 66.6%, 32의 11월 칸과 같다', () => {
    const summary = computeSummary({ ...later, range: { from: '2026-11-01', to: '2026-11-30' } })!
    expect(summary.peer.onceRate).toBe(66.6)
    expect(summary.peer.onceRate).toBe(followRate('2026-11', later))
  })

  it('AC-10026.5: 10월 — 신환 E가 10/20에 다시 와 0.0%, 32의 10월 칸과 같다', () => {
    const summary = computeSummary({ ...later, range: { from: '2026-10-01', to: '2026-10-31' } })!
    expect(summary.peer.onceRate).toBe(0)
    expect(summary.peer.onceRate).toBe(followRate('2026-10', later))
  })

  it('AC-10026.5: 그 달 안에는 안 왔지만 다음 달에 다시 온 신환은 1회 신환이 아니다(옛 그 달 1회 정의와 다른 곳)', () => {
    // B가 12/10에 다시 옴 → 11월 신환 가운데 1회는 D 하나 → 33.3%
    const back: StatsRowsData = { ...later.rows, patientDays: [...PATIENT_DAYS, [B, '20261210', 1, '20261103', 0, 0]] }
    const at = { ...later, rows: back }
    const summary = computeSummary({ ...at, range: { from: '2026-11-01', to: '2026-11-30' } })!
    expect(summary.peer.onceRate).toBe(33.3)
    expect(summary.peer.onceRate).toBe(followRate('2026-11', at))
  })
})
