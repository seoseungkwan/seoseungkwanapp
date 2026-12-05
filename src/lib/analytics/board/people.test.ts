import { describe, expect, it } from 'vitest'
import { doctorStats } from '@/lib/analytics/doctorStats'
import { injWeekMonth } from '@/lib/analytics/injWeek'
import { createPatientIds } from '@/lib/parsers/bit'
import { validateBoardTotals } from '@/lib/payload/board'
import type { RxGroupDef } from '@/types/analysis'
import { toConsumptionRows, toFirstVisits, toPatientDays, toPatientPays, toStatsExtra, type StatsRowsData } from '@/workers/stats/helperData'
import type { BoardAppt, BoardComputeInput } from './input'
import { computePeople, PEOPLE_HOURS, type PeopleTotals } from './people'

// 원장님·치료사 탭 합계 셈(spec stats-board REQ-10015, design.md §3) — Worker 안 환자 줄 → 합계만.
// 차트번호 · 이름 · 금액은 모두 지어낸 값이다. 원장님 01 = 원장 A, 02 = 원장 B

type Visit = [chart: string | null, day: string, time: string | null, doctor: string | null]
type Rx = [chart: string, day: string, code: string]
type Pay = [chart: string, day: string, amount: number]

const GROUPS: RxGroupDef[] = [
  { id: 'tDS', codes: ['DS060'] },
  { id: 'tINJ', codes: ['INJ1'] },
  { id: 'tESW', codes: ['ESW1'] },
  { id: 'tPT', codes: ['PT1'] },
]

// 첫 내원일(비트 칸) — 신환 표시(newMark)는 첫 내원일과 같은 날 접수에만
const FIRST: Record<string, string> = { '100001': '20261102', '100002': '20261103', '100003': '20250105', '100004': '20240210' }

const NOV_VISITS: Visit[] = [
  ['100001', '20261102', '0930', '01'],
  ['100001', '20261109', '1015', '01'],
  ['100002', '20261103', '1405', '02'],
  ['100003', '20261104', '0840', '01'],
  ['100003', '20261104', '0845', '02'],
  ['100004', '20261105', '1910', '02'],
  [null, '20261106', '1100', '02'],
]
const NOV_RX: Rx[] = [
  ['100001', '20261102', 'DS060'],
  ['100001', '20261102', 'PT1'],
  ['100001', '20261109', 'PT1'],
  ['100002', '20261103', 'INJ1'],
  ['100003', '20261104', 'INJ1'],
  ['100003', '20261104', 'PT1'],
  ['100004', '20261105', 'ESW1'],
]
const NOV_PAYS: Pay[] = [
  ['100001', '20261102', 50000],
  ['100001', '20261109', 15000],
  ['100002', '20261103', 40000],
  ['100003', '20261104', 60000],
  ['100004', '20261105', 30000],
]
const NOV_NON_PAYS: Pay[] = [
  ['100001', '20261102', 30000],
  ['100001', '20261109', 0],
  ['100002', '20261103', 10000],
  ['100003', '20261104', 20000],
  ['100004', '20261105', 30000],
]

function rowsData(opts: {
  from: string
  to: string
  visits: Visit[]
  rx: Rx[]
  pays?: Pay[] | null
  nonPays?: Pay[] | null
  first?: Record<string, string>
}): StatsRowsData {
  const first = opts.first ?? FIRST
  const charted = opts.visits.filter((visit): visit is [string, string, string | null, string | null] => visit[0] !== null)
  const dayKeys = [...new Set(charted.map(([chart, day]) => `${chart}|${day}`))]
  const patientDays = dayKeys.map((key) => {
    const [chart, day] = key.split('|') as [string, string]
    const receptions = charted.filter(([c, d]) => c === chart && d === day).length
    const f = first[chart] ?? null
    return [chart, day, receptions, f, 0, f === day ? 1 : 0] as [string, string, number, string | null, number, number]
  })
  const data: StatsRowsData = {
    v: opts.nonPays === null ? 6 : 7,
    from: opts.from,
    to: opts.to,
    summary: { visits: opts.visits.length, patients: new Set(charted.map(([c]) => c)).size, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [],
    patientDays,
    codes: [
      ['DS060', '도수치료 60분'],
      ['INJ1', '주사 A'],
      ['ESW1', '체외충격파'],
      ['PT1', '물리치료'],
    ],
    rows: opts.rx.map(([chart, day, code]) => [chart, day, code, first[chart] ?? null]),
    report: { daily: [], monthly: [] },
    extra: {
      visits: opts.visits.map(([chart, day, time, doctor]) => [chart, day, time, '건강보험', doctor]),
      people: [...new Set(charted.map(([c]) => c))].map((chart) => [chart, null, null]),
      doctors: [
        ['01', '원장 A'],
        ['02', '원장 B'],
      ],
      doctorDays: (opts.pays ?? []).map(([chart, day, amount]) => [day, charted.find(([c, d]) => c === chart && d === day)?.[3] ?? '01', amount]),
      ...(opts.pays === null ? {} : { pays: opts.pays ?? [] }),
      doses: [],
      ...(opts.nonPays === null ? {} : { sexes: [], dx: [], nonPays: opts.nonPays ?? [] }),
    },
  }
  return data
}

const NOV = { from: '2026-11-01', to: '2026-11-30' }
const APPTS: BoardAppt[] = [
  { chart: '100001', day: '2026-11-09', staff: 's1', kind: 'k1', state: 'came', made: '2026-11-02' },
  { chart: '100001', day: '2026-11-09', staff: 's1', kind: 'k1', state: 'came', made: '2026-11-02' }, // 같은 시행자·환자·날은 한 번
  { chart: '100003', day: '2026-11-04', staff: 's2', kind: 'k1', state: 'came', made: null },
  { chart: '100004', day: '2026-11-05', staff: 's2', kind: 'k2', state: 'came', made: null },
  { chart: '100002', day: '2026-11-10', staff: 's1', kind: 'k1', state: 'noshow', made: null },
  { chart: '100002', day: '2026-11-03', staff: null, kind: 'k1', state: 'came', made: null },
]

function input(over: Partial<BoardComputeInput> & { rows?: StatsRowsData } = {}): BoardComputeInput {
  return {
    range: NOV,
    prev: null,
    today: '2026-12-05',
    rows: rowsData({ ...NOV, visits: NOV_VISITS, rx: NOV_RX, pays: NOV_PAYS, nonPays: NOV_NON_PAYS }),
    groups: GROUPS,
    codeNames: {},
    appts: APPTS,
    ...over,
  }
}

const docOf = (totals: PeopleTotals, name: string) => totals.docs.find((doc) => doc.name === name)

describe('AC-10015.1 원장님 합계는 지금 doctorStats(접수 원장님 기준)와 같다', () => {
  it('AC-10015.1: 원장님마다 내원 · 환자 · 신환 · 매출이 doctorStats 표와 같고, 진료한 날수를 더 센다', () => {
    const data = input().rows
    const ids = createPatientIds()
    const extra = toStatsExtra(data, ids)!
    toConsumptionRows(data, ids)
    toPatientDays(data, ids)
    const view = doctorStats({ ...NOV, visits: extra.visits, first: toFirstVisits(data, ids), doctors: extra.doctors, pays: toPatientPays(data, ids) })
    if (view.kind !== 'table') throw new Error('표가 아니다')
    const totals = computePeople(input())!
    for (const row of view.rows) {
      const doc = docOf(totals, row.label)!
      expect(doc, row.label).toMatchObject({ visits: row.visits, patients: row.patients, newPatients: row.newPatients, amount: row.amount })
    }
    expect(docOf(totals, '원장 A')).toMatchObject({ visits: 3, patients: 2, newPatients: 1, days: 3, amount: 125000 })
    expect(docOf(totals, '원장 B')).toMatchObject({ visits: 4, patients: 3, newPatients: 1, days: 4, amount: 70000 })
  })

  it('AC-10015.1: 금액 줄이 없는 답(pays 없음)이면 매출은 null(모름)이다', () => {
    const totals = computePeople(input({ rows: rowsData({ ...NOV, visits: NOV_VISITS, rx: NOV_RX, pays: null, nonPays: null }) }))!
    expect(totals.docs.every((doc) => doc.amount === null && doc.nonPay === null)).toBe(true)
    expect(totals.staff.every((row) => row.amount === null)).toBe(true)
  })

  it('AC-10015.1: v2 답(원장님 칸 없음)이면 셀 수 없어 null', () => {
    const rows = rowsData({ ...NOV, visits: NOV_VISITS, rx: NOV_RX })
    delete rows.extra
    expect(computePeople(input({ rows: { ...rows, v: 2 } }))).toBeNull()
  })

  it('AC-10015.1: 처방별(묶음 열쇠 · code:코드)로 원장님 내원 · 환자 · 신환 · 그날 매출을 나눈다', () => {
    const totals = computePeople(input())!
    const pt = totals.rx.tPT!
    expect(pt.find((row) => row.name === '원장 A')).toEqual({ name: '원장 A', visits: 3, patients: 2, newPatients: 1, amount: 125000 })
    expect(pt.find((row) => row.name === '원장 B')).toEqual({ name: '원장 B', visits: 1, patients: 1, newPatients: 0, amount: 0 })
    const inj = totals.rx['code:INJ1']!
    expect(inj.find((row) => row.name === '원장 A')).toEqual({ name: '원장 A', visits: 1, patients: 1, newPatients: 0, amount: 60000 })
    expect(inj.find((row) => row.name === '원장 B')).toEqual({ name: '원장 B', visits: 2, patients: 2, newPatients: 1, amount: 40000 })
  })

  it('AC-10015.1: 여러 묶음 치료율(55)의 기간 합은 지금 injWeekMonth 셈과 같다(한 달 전체 기간)', () => {
    const totals = computePeople(input())!
    const data = input().rows
    const ids = createPatientIds()
    const extra = toStatsExtra(data, ids)!
    const month = injWeekMonth({
      range: NOV,
      month: '2026-11',
      rows: toConsumptionRows(data, ids),
      visits: extra.visits,
      days: toPatientDays(data, ids),
      doctors: extra.doctors,
      doctorDays: extra.doctorDays,
      group: GROUPS[1]!,
    })
    const inj = totals.inj.find((row) => row.group === 'tINJ')!
    expect(inj.sum.total).toEqual(month.total)
    expect(inj.sum.doctors.map(({ name, total }) => ({ name, total }))).toEqual(month.doctors.map(({ name, total }) => ({ name, total })))
    // 주차(54)는 기간 끝 쪽 두 달까지 지금 injWeekMonth 그대로
    expect(inj.weeks).toEqual([month])
  })
})

describe('AC-10015.3 오래 다니는 환자(58) · 원장님별 시간대 부하(57)', () => {
  const LONG_VISITS: Visit[] = [
    ['200001', '20260610', '1000', '01'],
    ['200001', '20260710', '1000', '01'],
    ['200001', '20260810', '1000', '01'],
    ['200001', '20260910', '1000', '01'],
    ['200002', '20260610', '1000', '01'],
    ['200002', '20260710', '1000', '01'],
    ['200002', '20260810', '1000', '01'],
    ['200003', '20260705', '1000', '02'],
    ['200003', '20260805', '1000', '02'],
    ['200003', '20260905', '1000', '02'],
    ['200003', '20261005', '1000', '02'],
    ['200004', '20260715', '1000', '02'],
    ['200004', '20260815', '1000', '02'],
    ['200004', '20260915', '1000', '02'],
    ['200004', '20261015', '1000', '01'],
  ]
  const LONG_FIRST = { '200001': '20250101', '200002': '20250101', '200003': '20260705', '200004': '20250101' }
  const longInput = (from: string) =>
    input({
      range: { from, to: '2026-11-30' },
      rows: rowsData({ from, to: '2026-11-30', visits: LONG_VISITS, rx: [], first: LONG_FIRST }),
    })

  it('AC-10015.3: 58 = 첫 내원이 6달 넘게 전이고 최근 6달 중 4달 이상 온 환자를 내원이 가장 많은 원장님으로 나눈다', () => {
    const totals = computePeople(longInput('2026-06-01'))!
    expect(totals.long).toEqual({
      n: 2,
      docs: [
        { name: '원장 A', n: 1 },
        { name: '원장 B', n: 1 },
      ],
    })
  })

  it('AC-10015.3: 58 = 불러온 자료가 최근 6달 첫날을 덮지 못하면 셀 수 없어 null', () => {
    expect(computePeople(longInput('2026-07-01'))!.long).toBeNull()
  })

  it('AC-10015.3: 57 = 원장님마다 9~18시 칸 접수 수(밖은 가까운 칸)와 진료한 날수, 처방별은 그 처방 받은 날 접수만', () => {
    const totals = computePeople(input())!
    expect(PEOPLE_HOURS).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18])
    const a = totals.hours.docs.find((row) => row.name === '원장 A')!
    const b = totals.hours.docs.find((row) => row.name === '원장 B')!
    expect(a).toEqual({ name: '원장 A', days: 3, cells: [2, 1, 0, 0, 0, 0, 0, 0, 0, 0] })
    expect(b).toEqual({ name: '원장 B', days: 4, cells: [1, 0, 1, 0, 0, 1, 0, 0, 0, 1] })
    const pt = totals.hours.rx.tPT!
    expect(pt.find((row) => row.name === '원장 A')!.cells).toEqual([2, 1, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(pt.find((row) => row.name === '원장 B')!.cells).toEqual([1, 0, 0, 0, 0, 0, 0, 0, 0, 0])
  })

  it('AC-10015.3: 1회 신환 달 합(52 처방 전체·묶음) = 신환 가운데 그 달 말일까지 다시 안 온(그 묶음을 다시 안 받은) 사람', () => {
    const totals = computePeople(input())!
    expect(totals.once.all).toEqual([
      {
        month: '2026-11',
        settled: true,
        docs: [
          { name: '원장 A', newPatients: 1, once: 0 },
          { name: '원장 B', newPatients: 1, once: 1 },
        ],
      },
    ])
    expect(totals.once.rx.tDS).toEqual([{ month: '2026-11', settled: true, docs: [{ name: '원장 A', newPatients: 1, once: 1 }] }])
    expect(totals.once.rx.tPT).toEqual([{ month: '2026-11', settled: true, docs: [{ name: '원장 A', newPatients: 1, once: 0 }] }])
  })
})

describe('AC-10015.4 원장님별 비급여 몫(59)', () => {
  it('AC-10015.4: 비급여 금액을 접수 원장님 규칙(같은 날 둘이면 작은 코드)으로 원장님에게 더한다', () => {
    const totals = computePeople(input())!
    expect(docOf(totals, '원장 A')).toMatchObject({ amount: 125000, nonPay: 50000 })
    expect(docOf(totals, '원장 B')).toMatchObject({ amount: 70000, nonPay: 40000 })
  })

  it('AC-10015.4: 0.18.0 미만 도우미(v6, nonPays 없음)면 비급여는 null', () => {
    const totals = computePeople(input({ rows: rowsData({ ...NOV, visits: NOV_VISITS, rx: NOV_RX, pays: NOV_PAYS, nonPays: null }) }))!
    expect(totals.docs.every((doc) => doc.nonPay === null)).toBe(true)
    expect(docOf(totals, '원장 A')!.amount).toBe(125000)
  })
})

describe('AC-10015.6 시행자별 담당 매출(65) · 인센티브 실적(66)', () => {
  it('AC-10015.6: 65 = 시행자마다 그날 온 예약 환자의 그날 진료비 합(같은 시행자·환자·날은 한 번, 안 옴·시행자 없음은 뺌)', () => {
    const totals = computePeople(input())!
    expect(totals.staff).toEqual([
      { staff: 's2', n: 2, amount: 90000, groups: { tINJ: 1, tESW: 1, tPT: 1 } },
      { staff: 's1', n: 1, amount: 15000, groups: { tPT: 1 } },
    ])
  })

  it('AC-10015.6: 66 = 시행자마다 묶음(도수·충격파 등)을 받은 날 수 — 기간 밖 예약은 세지 않는다', () => {
    const totals = computePeople(input({ appts: [...APPTS, { chart: '100001', day: '2026-12-01', staff: 's1', kind: 'k1', state: 'came', made: null }] }))!
    expect(totals.staff.find((row) => row.staff === 's1')).toEqual({ staff: 's1', n: 1, amount: 15000, groups: { tPT: 1 } })
  })
})

describe('AC-10015.1 합계만 낸다(차트번호 · 환자별 날짜 줄 없음)', () => {
  it('AC-10015.1: 결과 JSON에 차트번호 모양 글 · YYYY-MM-DD 날짜 목록 · NaN이 없다', () => {
    const text = JSON.stringify(computePeople(input()))
    expect(text).not.toMatch(/"\d{5,}"/)
    for (const chart of ['100001', '100002', '100003', '100004']) expect(text).not.toContain(chart)
    expect(text).not.toMatch(/NaN|Infinity|undefined/)
  })
})

describe('AC-10026.1 이름 없는 원장님 코드도 빠지지 않는다', () => {
  it('AC-10026.1: 이름 표에 없는 숫자만 6자리 원장님 코드는 앞말을 붙인 이름 줄로 남고 저장본 검사가 board 줄을 버리지 않는다', () => {
    const visits: Visit[] = [...NOV_VISITS, ['100002', '20261112', '1000', '123456']]
    const totals = computePeople(input({ rows: rowsData({ ...NOV, visits, rx: NOV_RX, pays: NOV_PAYS, nonPays: NOV_NON_PAYS }) }))!
    expect(docOf(totals, '원장님 123456')).toMatchObject({ visits: 1, patients: 1, days: 1 })
    expect(JSON.stringify(totals)).not.toMatch(/"\d{5,}"/)
    const board = validateBoardTotals(JSON.parse(JSON.stringify({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: totals, ops: null })))
    expect(board?.people?.docs.map((doc) => doc.name)).toContain('원장님 123456')
  })
})
