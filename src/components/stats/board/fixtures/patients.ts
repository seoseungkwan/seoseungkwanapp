import type { SunapClosedDay } from '@/components/stats/sections/SunapSection'
import { foldRegions } from '@/components/stats/snapshot/forSave'
import { groupDefs } from '@/components/stats/treatmentView'
import type { BoardComputeInput, BoardTotals } from '@/lib/analytics/board'
import { computePatients } from '@/lib/analytics/board/patients'
import { addDays } from '@/lib/analytics/dates'
import { patientMix } from '@/lib/analytics/patientMix'
import { monthValues, periodValue } from '@/lib/analytics/patientValue'
import { rxVisitSplit } from '@/lib/analytics/rxVisitSplit'
import { visitHours } from '@/lib/analytics/visitHours'
import { createPatientIds } from '@/lib/parsers/bit/patientIds'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { SnapshotBitBody } from '@/types/snapshot'
import type { RxSplit } from '@/types/stats'
import type { BoardPeriod } from '@/types/statsBoard'
import {
  toConsumptionRows,
  toFirstVisits,
  toPatientDays,
  toPatientPays,
  toStatsExtra,
  toVisitRows,
  type StatsRowsData,
} from '@/workers/stats/helperData'
import type { BoardData, BoardSlices, BoardSources } from '../collect'
import { collectPatients } from '../collect/patients'

// 환자 탭 시험 자료(spec stats-board TASK-13). 이름 · 차트번호 · 생년월일 · 주소 · 금액은 모두 지어낸 값이다.
// 차트번호는 일부러 숫자 6자리(차트번호 모양)로 둬 합계 · slice에 새지 않는지 시험이 본다. 오늘은 2026-12-05(토)로 고정

export const PT_TODAY = '2026-12-05'
/** 최근 30일(11/5–12/4)과 지난 30일(10/6–11/4) · 불러온 범위(10/1–12/4) */
export const PT_RANGE: DateRange = { from: '2026-11-05', to: '2026-12-04' }
export const PT_PREV: DateRange = { from: '2026-10-06', to: '2026-11-04' }
export const PT_LOADED: DateRange = { from: '2026-10-01', to: '2026-12-04' }

export const PT_GROUPS: StatsRxGroup[] = [
  { id: 'g1', name: '물리치료', codes: ['PT01', 'PT02'], sortOrder: 1 },
  { id: 'g2', name: '도수치료', codes: ['MT01'], sortOrder: 2 },
  { id: 'g3', name: '주사', codes: ['IJ01', '645300120'], sortOrder: 3 },
]
export const PT_GROUP_DEFS: RxGroupDef[] = groupDefs(PT_GROUPS)
export const PT_DOCTORS = [
  { code: 'D1', name: '원장 A' },
  { code: 'D2', name: '원장 B' },
]
export const PT_CODE_NAMES: Record<string, string> = {
  PT01: '물리치료 기본',
  PT02: '물리치료 추가',
  MT01: '도수치료 30분',
  IJ01: '관절 주사',
  '645300120': '주사약 가',
}

export type FakePerson = { chart: string; birth: string | null; area: string | null; sex: 'M' | 'F' | null }
/** 접수 한 줄. day = 'YYYY-MM-DD', time = 'HHmm'. isNew = 비트 신환 표시, f90 = 90일초진 접수, pay = 그 접수의 진료비(환자·날로 더함) */
export type FakeLine = {
  chart: string
  day: string
  time?: string | null
  ins?: string | null
  doc?: string | null
  codes?: string[]
  pay?: number
  isNew?: boolean
  f90?: boolean
}

const compact = (day: string) => day.replaceAll('-', '')

/** 접수 줄 → 도우미 stats.rows 답 모양(v6 · v7). pays: false면 금액 줄이 없는 답 */
export function fakeRows(people: readonly FakePerson[], lines: readonly FakeLine[], opts: { from: string; to: string; v?: 6 | 7; pays?: boolean }): StatsRowsData {
  const v = opts.v ?? 7
  const byDay = new Map<string, FakeLine[]>()
  const firstOf = new Map<string, string>()
  for (const line of lines) {
    const key = `${line.chart}|${line.day}`
    byDay.set(key, [...(byDay.get(key) ?? []), line])
    const seen = firstOf.get(line.chart)
    if (seen === undefined || line.day < seen) firstOf.set(line.chart, line.day)
  }
  const groups = [...byDay.values()]
  const patientDays: StatsRowsData['patientDays'] = groups.map((group) => {
    const { chart, day } = group[0]
    const first = compact(firstOf.get(chart) ?? day)
    return [chart, compact(day), group.length, first, group.filter((line) => line.f90).length, group.filter((line) => line.isNew).length]
  })
  const rows: StatsRowsData['rows'] = groups.flatMap((group) => {
    const { chart, day } = group[0]
    const codes = [...new Set(group.flatMap((line) => line.codes ?? []))]
    return codes.map((code): [string, string, string, string | null] => [chart, compact(day), code, compact(firstOf.get(chart) ?? day)])
  })
  const dayTotals = new Map<string, { visits: number; charts: Set<string>; newPatients: number }>()
  for (const group of groups) {
    const day = compact(group[0].day)
    const one = dayTotals.get(day) ?? { visits: 0, charts: new Set<string>(), newPatients: 0 }
    one.visits += group.length
    one.charts.add(group[0].chart)
    if (group.some((line) => line.isNew)) one.newPatients++
    dayTotals.set(day, one)
  }
  const usedCodes = [...new Set(rows.map((row) => row[2]))].sort()
  const doctorCodes = [...new Set([...PT_DOCTORS.map((one) => one.code), ...lines.flatMap((line) => (line.doc == null ? [] : [line.doc]))])]
  const charts = new Set(lines.map((line) => line.chart))
  const pays = groups
    .map((group): [string, string, number] => [group[0].chart, compact(group[0].day), group.reduce((sum, line) => sum + (line.pay ?? 0), 0)])
    .filter(([, , amount]) => amount !== 0)
  const extra: NonNullable<StatsRowsData['extra']> = {
    visits: lines.map((line) => [line.chart, compact(line.day), line.time ?? null, line.ins ?? null, line.doc ?? null]),
    people: people.map((one) => [one.chart, one.birth === null ? null : compact(one.birth), one.area]),
    doctors: doctorCodes.map((code) => [code, PT_DOCTORS.find((one) => one.code === code)?.name ?? null]),
    doctorDays: [],
    ...(opts.pays === false ? {} : { pays }),
    doses: [],
    ...(v === 7 ? { sexes: people.filter((one) => charts.has(one.chart)).map((one): [string, 'M' | 'F' | null] => [one.chart, one.sex]), dx: [], nonPays: [] } : {}),
  }
  return {
    v,
    from: opts.from,
    to: opts.to,
    summary: { visits: lines.length, patients: charts.size, newPatients: [...dayTotals.values()].reduce((n, one) => n + one.newPatients, 0), noChart: 0, duplicate: 0, noFirst: 0 },
    days: [...dayTotals].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, one]) => [day, one.visits, one.charts.size, one.newPatients]),
    patientDays,
    codes: usedCodes.map((code) => [code, PT_CODE_NAMES[code] ?? code]),
    rows,
    report: { daily: [], monthly: [] },
    extra,
  }
}

export function ptInput(rows: StatsRowsData, range: DateRange, prev: DateRange | null, groups: readonly RxGroupDef[] = PT_GROUP_DEFS): BoardComputeInput {
  return { range, prev, today: PT_TODAY, rows, groups, codeNames: PT_CODE_NAMES, appts: [] }
}

// ── 지어낸 의원 하나: 48명, 10/1–12/4 ──

const BIRTHS = ['1999-03-02', '1988-07-15', '1980-01-20', '1970-11-30', '1962-05-05', '1948-09-09']
const AREAS = ['경기 가나시 중앙동 1-2', '경기 가나시 남산동 3', '경기 가나시 강변동 5', null]
const SEXES: FakePerson['sex'][] = ['F', 'M', 'F', null]
const TIMES = ['0830', '1015', '1340', '1720', '1900', null]
const INS = ['건강보험', '건강보험', '자동차보험', '의료급여 1종', '산재보험', '건강보험', '일반']
const CODE_SETS = [['PT01', 'MT01'], ['PT02', 'IJ01'], ['PT01'], ['MT01', '645300120'], []]

export const PT_PEOPLE: FakePerson[] = Array.from({ length: 48 }, (_, i) => ({
  chart: String(100100 + i),
  birth: i % 13 === 12 ? null : BIRTHS[i % 6],
  area: AREAS[i % 4],
  sex: SEXES[i % 4],
}))

function linesOf(i: number): FakeLine[] {
  const { chart } = PT_PEOPLE[i]
  const isNew = i % 3 === 0
  const doctor = i % 10 === 9 ? null : i % 2 === 0 ? 'D1' : 'D2'
  const out: FakeLine[] = []
  if (!isNew) out.push({ chart, day: addDays(PT_PREV.from, (i * 7) % 28), time: TIMES[i % 6], ins: INS[i % 7], doc: doctor, codes: CODE_SETS[i % 5], pay: 12_000, isNew: i % 6 === 1 })
  const start = addDays(PT_RANGE.from, (i * 5) % 28)
  for (let k = 0; k < 1 + (i % 4); k++) {
    const day = addDays(start, k * 4)
    if (day > PT_RANGE.to) break
    out.push({
      chart,
      day,
      time: TIMES[(i + k) % 6],
      ins: INS[i % 7],
      doc: doctor,
      codes: CODE_SETS[(i + k) % 5],
      pay: 10_000 + ((i + k) % 5) * 15_000,
      isNew: isNew && k === 0,
      f90: !isNew && i % 7 === 1 && k === 0,
    })
    // 같은 날 두 번째 접수(다른 원장님)
    if (i % 11 === 5 && k === 0) out.push({ chart, day, time: '1600', ins: INS[i % 7], doc: 'D2', codes: ['PT02'], pay: 3_000 })
  }
  return out
}

export const PT_LINES: FakeLine[] = [
  ...PT_PEOPLE.flatMap((_, i) => linesOf(i)),
  // 많이 오는 환자 하나(이틀마다)
  ...Array.from({ length: 33 }, (_, k) => ({ chart: PT_PEOPLE[47].chart, day: addDays(PT_LOADED.from, k * 2), time: '0930', ins: '건강보험', doc: 'D1', codes: ['PT01'], pay: 8_000 })),
]

export const PT_ROWS: StatsRowsData = fakeRows(PT_PEOPLE, PT_LINES, { ...PT_LOADED, v: 7 })

// ── 기간 셋(최근 30일 · 11월 · 최근 12달) ──

export type PtPeriodKey = 'q30d' | 'm11' | 'q12m'
const PERIODS: Record<PtPeriodKey, BoardPeriod> = {
  q30d: { key: 'q30d', name: '최근 30일', range: PT_RANGE, prev: PT_PREV, prevName: '지난 30일', yoy: { from: '2025-11-05', to: '2025-12-04' }, partial: false, savedAt: null, today: PT_TODAY },
  m11: {
    key: 'm11',
    name: '11월',
    range: { from: '2026-11-01', to: '2026-11-30' },
    prev: { from: '2026-10-01', to: '2026-10-31' },
    prevName: '10월',
    yoy: { from: '2025-11-01', to: '2025-11-30' },
    partial: false,
    savedAt: '2026-12-05T08:55:00+09:00',
    today: PT_TODAY,
  },
  q12m: { key: 'q12m', name: '최근 12달', range: { from: '2026-01-01', to: '2026-12-04' }, prev: null, prevName: '작년 같은 12달', yoy: null, partial: true, savedAt: null, today: PT_TODAY },
}
export const ptPeriod = (key: PtPeriodKey): BoardPeriod => PERIODS[key]

// ── 저장된 숫자(지금 셈으로 만든 것) ──

function savedDays(lines: readonly FakeLine[]): DayPayload[] {
  const byDay = new Map<string, FakeLine[]>()
  for (const line of lines) byDay.set(line.day, [...(byDay.get(line.day) ?? []), line])
  return [...byDay]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([day, dayLines]) => {
      const newDays = new Set(dayLines.filter((line) => line.isNew).map((line) => line.chart))
      const first90 = dayLines.filter((line) => line.f90 && !newDays.has(line.chart)).length
      const patients = dayLines.length
      return {
        schemaVersion: 2,
        quality: 'valid',
        day,
        partial: false,
        totals: { patients, newPatients: newDays.size, returning: patients - newDays.size - first90, unknown: 0, first90 },
        rx: [],
        groups: [],
        revisit: { cohort: 0, within7: null, within14: null },
      }
    })
}
export const PT_DAYS: DayPayload[] = savedDays(PT_LINES)

/** 그 기간 비트 칸(저장본 bit 몸) · 처방별 신환·재진 — 지금 Worker 셈 그대로 */
export function ptSaved(range: DateRange, previous: DateRange | null): { bit: SnapshotBitBody; split: RxSplit; values: ReturnType<typeof monthValues> } {
  const ids = createPatientIds()
  const consumption = toConsumptionRows(PT_ROWS, ids)
  const days = toPatientDays(PT_ROWS, ids)
  const extra = toStatsExtra(PT_ROWS, ids)
  if (extra === null) throw new Error('시험 자료에 접수 줄이 없어요')
  const first = toFirstVisits(PT_ROWS, ids)
  const pays = toPatientPays(PT_ROWS, ids) ?? []
  const mixInput = { from: range.from, to: range.to, previous, visits: extra.visits, people: extra.people, first }
  const bit: SnapshotBitBody = {
    v: 1,
    mix: { all: foldRegions(patientMix(mixInput, 'all')), new: foldRegions(patientMix(mixInput, 'new')) },
    hours: visitHours(extra.visits, range.from, range.to),
    doctors: { kind: 'single' },
    sunap: null,
    sunapDoctors: null,
    period: periodValue({ days, rows: consumption, pays, groups: PT_GROUP_DEFS, span: range }),
    checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  }
  const visitRows = toVisitRows(PT_ROWS, ids).filter((row) => row.d >= range.from && row.d <= range.to)
  const names = new Map(PT_ROWS.codes)
  const whole = rxVisitSplit(visitRows, { visits: 0, patients: 0, newPatients: 0 }, [...new Set(visitRows.map((row) => row.c))], range, names)
  const split: RxSplit = { ...whole, lines: whole.lines.filter((line) => line.code !== '').sort((a, b) => b.total - a.total || (a.code < b.code ? -1 : 1)) }
  const values = monthValues({ days, rows: consumption, pays, groups: PT_GROUP_DEFS, range: PT_LOADED })
  return { bit, split, values }
}

/** 수납일지 마감한 날(지어낸 값). 12/1은 늦은 마감 */
export const PT_CLOSED: SunapClosedDay[] = [
  { day: '2026-11-06', late: false, totals: { first_n: 3, rsv_first: 2, d90_n: 1, rsv_d90: 1 } },
  { day: '2026-11-20', late: false, totals: { first_n: 4, rsv_first: 3, d90_n: 0, rsv_d90: 0 } },
  { day: '2026-12-01', late: true, totals: { first_n: 2, rsv_first: 0, d90_n: 1, rsv_d90: 0 } },
  { day: '2026-10-30', late: false, totals: { first_n: 5, rsv_first: 5, d90_n: 0, rsv_d90: 0 } }, // 최근 30일 밖
]

/** 설정에 적은 광고비(9월 없음) */
export const PT_AD_COSTS = [
  { month: '2026-07', amount: 1_000_000 },
  { month: '2026-08', amount: 1_200_000 },
  { month: '2026-10', amount: 900_000 },
  { month: '2026-11', amount: 1_500_000 },
  { month: '2026-12', amount: 300_000 },
]

export type PtSourceOpts = { totals?: boolean; saved?: boolean; emr?: 'bit' | 'uisarang'; helper?: string | null; v?: 6 | 7 }

/** 화면 자료(BoardSources). totals = 이 기기 Worker 'board' 답(환자 탭만), saved = 비트 칸 · 처방별 · 날 숫자 · 마감한 날 */
export function ptSources(period: BoardPeriod, opts: PtSourceOpts = {}): BoardSources {
  const { totals = true, saved = true, emr = 'bit', helper = '0.18.0', v = 7 } = opts
  const rows = v === 7 ? PT_ROWS : fakeRows(PT_PEOPLE, PT_LINES, { ...PT_LOADED, v: 6 })
  const patients = totals ? computePatients(ptInput(rows, period.range, period.prev)) : null
  const board: BoardTotals | null = patients === null ? null : { v: 1, summary: null, revenue: null, patients, retention: null, rx: null, people: null, ops: null }
  const kept = saved ? ptSaved(period.range, period.prev) : null
  // collect/index(blankSources)는 부르지 않는다 — 환자 자료 구역 시험도 이 파일을 불러서, 다른 탭 모으기까지 끌어오지 않게 칸을 다 적는다
  return {
    period,
    totals: board,
    months: {},
    bit: kept?.bit ?? null,
    split: kept?.split ?? null,
    doctorRx: null,
    lines: null,
    wide: kept === null ? null : { v: 1, dropoff: null, values: kept.values },
    report: null,
    days: saved ? PT_DAYS : null,
    revenue: null,
    calendar: null,
    goals: null,
    sunap: saved ? { closed: PT_CLOSED, groups: 'chosen', onReread: () => {} } : null,
    rxGroups: PT_GROUPS,
    doctors: PT_DOCTORS,
    clinic: { name: '샘플정형외과의원', emr, hours: null },
    staff: null,
    schedule: null,
    inventory: null,
    server: { adCosts: PT_AD_COSTS, doctorGoals: [], groupGoals: [], peers: null },
    helper: { version: helper, board: helper !== null && helper >= '0.18.0' },
  }
}

/** 모델 시험용 BoardData(환자 탭 slice만 채운다 — 다른 탭 모으기와 상관없이) */
export function ptData(period: BoardPeriod, opts: PtSourceOpts = {}): BoardData {
  const src = ptSources(period, opts)
  return {
    period,
    clinic: {
      name: src.clinic.name,
      doctors: PT_DOCTORS.map((one) => ({ ...one })),
      groups: PT_GROUPS.map((group, i) => ({ key: PT_GROUP_DEFS[i].id, name: group.name, codes: [...group.codes] })),
    },
    slices: { patients: collectPatients(src) } as unknown as BoardSlices,
    notes: { helperOld: src.helper.version !== null && !src.helper.board, uisarang: src.clinic.emr === 'uisarang' },
  }
}
