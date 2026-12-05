import { describe, expect, it } from 'vitest'
import { doctorRx } from '@/lib/analytics/doctorRx'
import { createPatientIds } from '@/lib/parsers/bit'
import { validateBoardTotals } from '@/lib/payload/board'
import type { RxGroupDef } from '@/types/analysis'
import { toConsumptionRows, toPatientDays, toStatsExtra, type StatsRowsData, type StatsRowsExtra } from '@/workers/stats/helperData'
import type { BoardComputeInput } from './input'
import { computeRx, type RxSet, type RxTotals } from './rx'

// 진료·처방 탭 합계 셈(stats-board design.md §3 · §7, 환자 자료 구역). 도우미 답(v7 모양)을 Worker 안에서 세어
// 처방별 한눈에(cRX) · 진료만 온 비율(46) · 함께 받은 치료(44) · 치료 넘어감(47) · 상병 부위(48 · 49) 합계만 낸다.
// 차트번호 · 이름 · 진료비 · 상병 코드는 모두 지어낸 값이다

const PT = 't0000000000000001'
const DS = 't0000000000000002'
const IJ = 't0000000000000003'
const GROUPS: RxGroupDef[] = [
  { id: PT, codes: ['PT01'] },
  { id: DS, codes: ['DS030', 'DS060'] },
  { id: IJ, codes: ['IJ201'] },
]

const compact = (ymd: string) => ymd.replaceAll('-', '')

type Visit = { chart: string; day: string; doc: string | null; codes: string[]; isNew?: boolean; first: string | null; pay?: number; dx?: [string, 0 | 1][] }

// 접수 줄 · 진료 줄 · 접수 원장님 · 진료비 · 상병을 한 벌로 만든다(v7 답 모양, 검사는 지난 것으로 본다)
function rowsOf(visits: Visit[], over: Partial<StatsRowsExtra> = {}, range = { from: '2026-10-01', to: '2026-12-04' }): StatsRowsData {
  const extra: StatsRowsExtra = {
    visits: visits.map((v) => [v.chart, compact(v.day), '0930', null, v.doc]),
    people: [...new Set(visits.map((v) => v.chart))].map((chart) => [chart, null, null]),
    doctors: [
      ['01', '원장 A'],
      ['02', '원장 B'],
    ],
    doctorDays: [],
    pays: visits.flatMap((v) => (v.pay === undefined ? [] : [[v.chart, compact(v.day), v.pay] as [string, string, number]])),
    doses: [],
    sexes: [],
    dx: visits.flatMap((v) => (v.dx ?? []).map(([code, main]) => [v.chart, compact(v.day), code, main] as [string, string, string, 0 | 1])),
    nonPays: [],
    ...over,
  }
  return {
    v: 7,
    from: range.from,
    to: range.to,
    summary: { visits: visits.length, patients: 0, newPatients: 0, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [],
    patientDays: visits.map((v) => [v.chart, compact(v.day), 1, v.first === null ? null : compact(v.first), 0, v.isNew ? 1 : 0]),
    codes: [
      ['PT01', '물리치료'],
      ['DS030', '도수치료 30분'],
      ['DS060', '도수치료 60분'],
      ['IJ201', '관절강 주사'],
    ],
    rows: visits.flatMap((v) => v.codes.map((code) => [v.chart, compact(v.day), code, v.first === null ? null : compact(v.first)] as [string, string, string, string | null])),
    report: { daily: [], monthly: [] },
    extra,
  }
}

// 지어낸 다섯 환자(11월 = 보는 기간, 10월 = 비교 기간). A1 · A2 · A4는 11월 신환, A3 · A5는 예전 환자
const VISITS: Visit[] = [
  { chart: 'A1', day: '2026-11-02', doc: '01', codes: ['PT01', 'DS030'], isNew: true, first: '2026-11-02', pay: 30000, dx: [['M545', 1], ['M17', 0]] },
  { chart: 'A1', day: '2026-11-05', doc: '01', codes: ['DS060'], first: '2026-11-02', pay: 20000, dx: [['M54.5'.replace('.', ''), 1]] },
  { chart: 'A1', day: '2026-11-20', doc: '02', codes: ['PT01'], first: '2026-11-02', pay: 15000, dx: [['M170', 1]] },
  { chart: 'A2', day: '2026-11-03', doc: '02', codes: ['IJ201'], isNew: true, first: '2026-11-03', pay: 50000, dx: [['S8301', 1]] },
  { chart: 'A2', day: '2026-11-25', doc: '02', codes: ['PT01'], first: '2026-11-03', pay: 10000, dx: [['S8301', 1]] },
  { chart: 'A3', day: '2026-10-15', doc: '01', codes: ['PT01'], first: '2026-05-01', pay: 9000, dx: [['M7966', 1]] },
  { chart: 'A3', day: '2026-11-10', doc: '01', codes: ['PT01'], first: '2026-05-01', pay: 8000, dx: [['M7966', 1]] },
  { chart: 'A4', day: '2026-11-15', doc: '01', codes: ['DS060'], isNew: true, first: '2026-11-15', pay: 40000, dx: [['M7966', 1]] },
  { chart: 'A4', day: '2026-11-16', doc: '01', codes: [], first: '2026-11-15', pay: 5000, dx: [['J00', 1]] },
  { chart: 'A5', day: '2026-11-20', doc: '02', codes: [], first: '2026-03-01', pay: 7000 },
]

function input(rows: StatsRowsData, over: Partial<BoardComputeInput> = {}): BoardComputeInput {
  return {
    range: { from: '2026-11-01', to: '2026-11-30' },
    prev: { from: '2026-10-01', to: '2026-10-31' },
    today: '2026-12-05',
    rows,
    groups: GROUPS,
    codeNames: {},
    appts: [],
    ...over,
  }
}

function totals(rows = rowsOf(VISITS), over: Partial<BoardComputeInput> = {}): RxTotals {
  const result = computeRx(input(rows, over))
  if (result === null) throw new Error('셈이 null')
  return result
}

const all = (t: RxTotals): RxSet => t.all
const doc = (t: RxTotals, code: string): RxSet => {
  const found = t.byDoc[`d:${code}`]
  if (found === undefined) throw new Error(code)
  return found
}

describe('AC-10014.3 처방별 한눈에: 묶음 · 코드 줄마다 환자 · 신환 · 재진 · 내원 · 재방문 · 1회', () => {
  it('AC-10014.3: 환자 = 받은 서로 다른 환자, 신환 = 기간 신환 날에 받은 환자, 재진 = 내원 − 신환 첫 내원, 내원 = 받은 환자·날', () => {
    const t = totals()
    expect(all(t).lines[PT]).toMatchObject({ patients: 3, newPatients: 1, visits: 4, returning: 3, prevVisits: 1 })
    expect(all(t).lines[DS]).toMatchObject({ patients: 2, newPatients: 2, visits: 3, returning: 1, prevVisits: 0 })
    expect(all(t).lines[IJ]).toMatchObject({ patients: 1, newPatients: 1, visits: 1, returning: 0, prevVisits: 0 })
    expect(all(t).lines['code:PT01']).toMatchObject({ patients: 3, newPatients: 1, visits: 4, returning: 3, prevVisits: 1 })
    expect(all(t).lines['code:DS030']).toMatchObject({ patients: 1, newPatients: 1, visits: 1, returning: 0 })
    expect(all(t).lines['code:DS060']).toMatchObject({ patients: 2, newPatients: 1, visits: 2, returning: 1 })
  })

  it('AC-10014.3: 7 · 14 · 30일 = 30일이 지난 그 처방 신환(같은 무리)이 그 처방을 다시 받은 수, 1회 = 무리 가운데 다시 안 받은 수', () => {
    const t = totals()
    expect(t.cohort).toEqual({ from: '2026-11-01', to: '2026-11-04' })
    expect(all(t).lines[PT]).toMatchObject({ cohort: 1, back7: 0, back14: 0, back30: 1, once: 0 }) // A1 11/2 → 11/20(18일)
    expect(all(t).lines[DS]).toMatchObject({ cohort: 1, back7: 1, back14: 1, back30: 1, once: 0 }) // A1 11/2 → 11/5(3일). A4 11/15는 30일이 안 지남
    expect(all(t).lines[IJ]).toMatchObject({ cohort: 1, back7: 0, back14: 0, back30: 0, once: 1 }) // A2 11/3 → 다시 안 받음
    expect(all(t).lines['code:DS030']).toMatchObject({ cohort: 1, back30: 0, once: 1 })
    expect(all(t).lines['code:DS060']).toMatchObject({ cohort: 0, back7: 0, once: 0 })
  })

  it('AC-10014.3: 기간 안에 30일이 다 지난 신환 날이 없으면 같은 길이만큼 앞으로 옮긴 무리로 센다', () => {
    const t = totals(rowsOf(VISITS), { range: { from: '2026-11-15', to: '2026-12-04' }, prev: { from: '2026-10-26', to: '2026-11-14' } })
    // 끝 날 12/4 − 30일 = 11/4 → 기간(20일)을 11/4에 끝나게 옮김: 10/16–11/4
    expect(t.cohort).toEqual({ from: '2026-10-16', to: '2026-11-04' })
    expect(all(t).lines[IJ]).toMatchObject({ visits: 0, cohort: 1, once: 1 })
  })

  it('AC-10014.3: 비교 기간이 불러온 범위 밖이면 비교 내원은 null이다', () => {
    const t = totals(rowsOf(VISITS), { prev: { from: '2026-09-01', to: '2026-09-30' } })
    expect(all(t).lines[PT]?.prevVisits).toBeNull()
  })

  it("AC-10014.3·AC-10026.1: 원장님별은 그날 접수 원장님(같은 날 여럿이면 가장 작은 코드)으로 나누고 열쇠는 'd:' + 코드다", () => {
    const t = totals()
    expect(Object.keys(t.byDoc).sort()).toEqual(['d:01', 'd:02'])
    expect(doc(t, '01').lines[PT]).toMatchObject({ patients: 2, newPatients: 1, visits: 2, returning: 1, prevVisits: 1, cohort: 1, back30: 1 })
    expect(doc(t, '02').lines[PT]).toMatchObject({ patients: 2, newPatients: 0, visits: 2, returning: 2, prevVisits: 0, cohort: 0 })
    expect(doc(t, '02').lines[IJ]).toMatchObject({ visits: 1, newPatients: 1, cohort: 1, once: 1 })
    const twoDoctors = rowsOf([{ chart: 'B1', day: '2026-11-10', doc: '02', codes: ['PT01'], first: '2026-01-01' }])
    twoDoctors.extra!.visits.push(['B1', '20261110', '1100', null, '01'])
    twoDoctors.patientDays[0]![2] = 2
    expect(Object.keys(totals(twoDoctors).byDoc)).toEqual(['d:01'])
  })

  it("AC-10026.1: 숫자만 5자리 넘는 원장님 코드도 빠지지 않고 'd:' 열쇠로 나뉘며 저장본 검사가 board 줄을 버리지 않는다", () => {
    const numeric = VISITS.map((v) => ({ ...v, doc: v.doc === '01' ? '123456' : v.doc === '02' ? '234567' : v.doc }))
    const t = totals(rowsOf(numeric))
    expect(Object.keys(t.byDoc).sort()).toEqual(['d:123456', 'd:234567'])
    expect(t.byDoc['d:123456']).toEqual(doc(totals(), '01'))
    const board = validateBoardTotals(JSON.parse(JSON.stringify({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: t, people: null, ops: null })))
    expect(board?.rx?.byDoc['d:234567']).toEqual(doc(totals(), '02'))
  })
})

describe('AC-10014.4 진료만 온 비율(46) · 치료 넘어감 흐름(47)', () => {
  it('AC-10014.4: 46 = 치료 묶음 코드 없는 내원 ÷ 내원(접수 줄 기준, 처방 없는 접수 포함)', () => {
    const t = totals()
    expect(all(t).plain).toEqual({ visits: 9, plain: 2 })
    expect(doc(t, '01').plain).toEqual({ visits: 5, plain: 1 })
    expect(doc(t, '02').plain).toEqual({ visits: 4, plain: 1 })
  })

  it('AC-10014.4: 47 = 신환 첫 내원 묶음(base)과 다음 내원에 새로 받은 다른 묶음 짝 수', () => {
    const t = totals()
    expect(all(t).flow).toEqual({ base: { [PT]: 1, [DS]: 2, [IJ]: 1 }, pairs: { [`${IJ}>${PT}`]: 1 } })
    expect(doc(t, '02').flow).toEqual({ base: { [IJ]: 1 }, pairs: { [`${IJ}>${PT}`]: 1 } })
  })
})

describe('AC-10014.1 함께 받은 치료(44)는 지금 doctorRx 셈과 같다', () => {
  it('AC-10014.1: 기준 묶음 날 수 · 함께 받은 날 수가 doctorRx base · withCounts(원장님 합)와 같다', () => {
    const rows = rowsOf(VISITS)
    const t = totals(rows)
    expect(all(t).together).toEqual({ base: { [PT]: 4, [DS]: 3, [IJ]: 1 }, pairs: { [`${PT}>${DS}`]: 1, [`${DS}>${PT}`]: 1 } })
    const ids = createPatientIds()
    const extra = toStatsExtra(rows, ids)!
    const view = doctorRx({
      from: '2026-11-01',
      to: '2026-11-30',
      end: '2026-12-04',
      rows: toConsumptionRows(rows, ids).map(({ patient, date, rxCode }) => ({ patient, date, rxCode })),
      visits: extra.visits,
      days: toPatientDays(rows, ids),
      doctors: extra.doctors,
      groups: GROUPS,
      doses: null,
      lines: { fresh: [], dose: [] },
    })
    if (view.kind !== 'ready') throw new Error('원장님 둘')
    const sum = (per: number[]) => per.reduce((a, b) => a + b, 0)
    for (const base of view.bases) {
      expect(all(t).together.base[base.key] ?? 0).toBe(sum(base.base.sum))
      base.with.forEach((other, j) => expect(all(t).together.pairs[`${base.key}>${other}`] ?? 0).toBe(sum(base.withCounts[j]!.sum)))
    }
  })
})

describe('AC-10014.5 상병 부위(48 · 49): 주상병 → 아홉 부위, 기타 코드는 5명 미만 묶음', () => {
  it('AC-10014.5: 49 = 내원마다 주상병 부위(표 밖은 기타)와 그 내원의 묶음 수', () => {
    const dx = all(totals()).dx!
    expect(dx.parts.map((p) => p.part)).toEqual(['neck', 'shoulder', 'elbow', 'hand', 'back', 'hip', 'knee', 'foot', 'other'])
    const part = (id: string) => dx.parts.find((p) => p.part === id)!
    expect(part('back')).toMatchObject({ visits: 2, groups: { [PT]: 1, [DS]: 2 } })
    expect(part('knee')).toMatchObject({ visits: 3, groups: { [PT]: 2, [IJ]: 1 } })
    expect(part('other')).toMatchObject({ visits: 3, groups: { [PT]: 1, [DS]: 1 } })
    expect(part('neck')).toMatchObject({ visits: 0, patients: 0, amount: 0, groups: {} })
  })

  it('AC-10014.5: 48 = 환자마다 가장 많이 온 부위 하나(부위 합 = 전체 환자 · 매출), 매출은 주상병 있는 날 진료비 합', () => {
    const dx = all(totals()).dx!
    const part = (id: string) => dx.parts.find((p) => p.part === id)!
    expect(part('back')).toMatchObject({ patients: 1, amount: 65000 })
    expect(part('knee')).toMatchObject({ patients: 1, amount: 60000 })
    expect(part('other')).toMatchObject({ patients: 2, amount: 53000 })
    expect(dx.parts.reduce((n, p) => n + p.patients, 0)).toBe(4) // 주상병 있는 환자 A1~A4(A5는 상병 없음)
    expect(dx.parts.reduce((n, p) => n + p.amount, 0)).toBe(178000)
    expect(dx.parts.reduce((n, p) => n + p.visits, 0)).toBe(8)
  })

  it('AC-10014.5: 부위 날 수가 같으면 먼저 온 부위다', () => {
    const rows = rowsOf([
      { chart: 'C1', day: '2026-11-03', doc: '01', codes: [], first: '2026-01-01', dx: [['M170', 1]] },
      { chart: 'C1', day: '2026-11-09', doc: '01', codes: [], first: '2026-01-01', dx: [['M545', 1]] },
    ])
    const parts = all(totals(rows)).dx!.parts
    expect(parts.find((p) => p.part === 'knee')?.patients).toBe(1)
    expect(parts.find((p) => p.part === 'back')?.patients).toBe(0)
  })

  it('AC-10014.5: 기타 코드는 환자 5명 이상만 많은 차례로 10개까지, 나머지는 그 밖 코드 수 · 서로 다른 환자 수', () => {
    expect(all(totals()).dx!.other).toEqual({ codes: [], restCodes: 2, restPatients: 2 })
    const many: Visit[] = []
    // 기타 코드 열두 개(R10~R21)를 코드마다 5명 + 앞 번호일수록 더 많이, 그리고 3명뿐인 Z00
    for (let c = 0; c < 12; c += 1) {
      for (let p = 0; p < 5 + (11 - c); p += 1) many.push({ chart: `R${c}-${p}`, day: '2026-11-10', doc: '01', codes: [], first: '2026-01-01', dx: [[`R${10 + c}`, 1]] })
    }
    for (let p = 0; p < 3; p += 1) many.push({ chart: `Z-${p}`, day: '2026-11-11', doc: '01', codes: [], first: '2026-01-01', dx: [['Z00', 1]] })
    const other = all(totals(rowsOf(many))).dx!.other
    expect(other.codes).toHaveLength(10)
    expect(other.codes[0]).toEqual({ code: 'R10', patients: 16 })
    expect(other.codes[9]).toEqual({ code: 'R19', patients: 7 })
    expect(other.codes.every((c) => c.patients >= 5)).toBe(true)
    expect(other).toMatchObject({ restCodes: 3, restPatients: 6 + 5 + 3 }) // R20(6명) · R21(5명) · Z00(3명)
  })

  it('AC-10014.5: 상병 줄이 없는 답(0.18.0 미만 도우미)이면 dx는 null이다', () => {
    const rows = rowsOf(VISITS)
    delete rows.extra!.dx
    expect(all(totals(rows)).dx).toBeNull()
  })
})

describe('AC-10024.1 합계만: board 검사를 지나고 차트번호 · 환자별 날짜 줄이 없다', () => {
  it('AC-10024.1: 차트번호(숫자 다섯 자리 이상) 환자로 세어도 합계 글에 차트번호가 없고 검사를 지난다', () => {
    const numeric = VISITS.map((v) => ({ ...v, chart: `90${v.chart.slice(1)}12345` }))
    const t = totals(rowsOf(numeric))
    const text = JSON.stringify(t)
    for (const v of numeric) expect(text).not.toContain(v.chart)
    expect(text).not.toMatch(/\[[^\]]*"\d{4}-\d{2}-\d{2}"/) // 날짜 글이 줄 목록으로 들어가지 않는다(무리 범위는 글 하나씩)
    const board = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: t, people: null, ops: null }
    expect(validateBoardTotals(board)).not.toBeNull()
  })

  it('AC-10024.1: 접수 원장님이 없는 답(v2)이면 원장님별은 비고 셈은 그대로 된다', () => {
    const rows = rowsOf(VISITS)
    rows.v = 2
    delete rows.extra
    const t = totals(rows)
    expect(t.byDoc).toEqual({})
    expect(all(t).lines[PT]?.visits).toBe(4)
    expect(all(t).dx).toBeNull()
  })
})
