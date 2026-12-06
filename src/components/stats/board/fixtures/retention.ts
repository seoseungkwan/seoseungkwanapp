import { computeRetention } from '@/lib/analytics/board/retention'
import type { BoardAppt, BoardComputeInput, BoardTotals } from '@/lib/analytics/board'
import { addDays, addMonths, compareYmd, monthRange } from '@/lib/analytics/dates'
import type { DropoffRow } from '@/lib/analytics/dropoff'
import type { InjMoreInput } from '@/lib/analytics/injWeekMore'
import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { DropoffLine } from '@/types/stats'
import type { BoardPeriod } from '@/types/statsBoard'
import type { StatsRowsData } from '@/workers/stats/helperData'
import { blankSources, type BoardData, type BoardRxGroup, type BoardSlices, type BoardSources } from '../collect'
import { collectRetention } from '../collect/retention'

// 재방문·이탈 탭 시험 자료(stats-board TASK-14). 모두 지어낸 값이다 — 실제 환자 · 실제 비트 자료가 아니다.
// 오늘 12/5, 불러온 자료 끝 12/4. 10월이 보는 기간, 9월이 비교 기간. 환자 열두 명(차트번호도 지어낸 5자리):
// - 10월 신환 다섯: A(원장 A · 도수+물리, 3일 뒤 원장 B 도수, 11/3 진찰) · C(원장 A · 물리, 18일 뒤 물리) · D(원장 A · 도수, 49일 뒤 도수)
//   · E(원장 B · 주사, 10일 뒤 주사+물리) · F(원장 B · 진찰만, 다시 안 옴)
// - 예전 환자: B(3월 신환, 10월 원장 B 도수 하루) · L(5월 진찰, 10/2부터 원장 B 도수 다섯 번 — 간격 3 · 7 · 14 · 11일)
// - 끊긴 환자: G(7/1 신환 · 7/15 원장 A 주사가 마지막) · H(6/20 · 7/2 원장 B 도수가 마지막)
// - S(9/10 신환 원장 A 물리, 9/14 다시, 10/20 진찰) · 11월 신환 N1(11/10 · 11/17 도수) · N2(11/20 물리)
// 예약: L 10/12 옴 · E 10/24 옴 · C 10/13 안 옴 · D 10/24 안 옴 · A 10/20 취소 · B 10/15 변경 · S 9/14 옴

export const TODAY = '2026-12-05'
export const END = '2026-12-04'
const FROM = '2025-12-01'
export const OCT: DateRange = { from: '2026-10-01', to: '2026-10-31' }
export const SEP: DateRange = { from: '2026-09-01', to: '2026-09-30' }

// 묶음 열쇠는 통계 탭 groupKey 모양('t' + 16자리)
export const DS = 't000000000000000a'
export const INJ = 't000000000000000b'
export const PT = 't000000000000000c'
export const GROUPS: RxGroupDef[] = [
  { id: DS, codes: ['DS060'] },
  { id: INJ, codes: ['INJ1', 'INJ2'] },
  { id: PT, codes: ['PT01'] },
]
const BOARD_GROUPS: BoardRxGroup[] = [
  { key: DS, name: '도수치료', codes: ['DS060'] },
  { key: INJ, name: '주사', codes: ['INJ1', 'INJ2'] },
  { key: PT, name: '물리치료', codes: ['PT01'] },
]
const CODE_NAMES: Record<string, string> = { DS060: '도수치료 60분', INJ1: '주사 하나', INJ2: '주사 둘', PT01: '물리치료', AA157: '진찰료' }
export const DOCTORS = [
  { code: 'D1', name: '원장 A' },
  { code: 'D2', name: '원장 B' },
]
/** 원장님 체크 칸 시험(원장님 셋): 셋째 원장님 원장 C와 그 환자 둘(THIRD_PATIENTS)을 더한 판 */
export const DOCTORS3 = [...DOCTORS, { code: 'D3', name: '원장 C' }]

export const CHART = {
  A: '10001',
  B: '10002',
  C: '10003',
  D: '10004',
  E: '10005',
  F: '10006',
  G: '10007',
  H: '10008',
  L: '10012',
  S: '10019',
  N1: '10021',
  N2: '10022',
} as const

export type FakeVisit = { d: string; doc: string | null; codes: string[]; fresh?: true }
export type FakePatient = { chart: string; visits: FakeVisit[] }

const at = (d: string, doc: string | null, codes: string[], fresh = false): FakeVisit => (fresh ? { d, doc, codes, fresh: true } : { d, doc, codes })

export function retentionPatients(): FakePatient[] {
  return [
    { chart: CHART.A, visits: [at('2026-10-12', 'D1', ['DS060', 'PT01'], true), at('2026-10-15', 'D2', ['DS060']), at('2026-11-03', 'D1', ['AA157'])] },
    { chart: CHART.B, visits: [at('2026-03-02', 'D2', ['AA157'], true), at('2026-10-08', 'D2', ['DS060'])] },
    { chart: CHART.C, visits: [at('2026-10-05', 'D1', ['PT01'], true), at('2026-10-23', 'D1', ['PT01'])] },
    { chart: CHART.D, visits: [at('2026-10-10', 'D1', ['DS060'], true), at('2026-11-28', 'D1', ['DS060'])] },
    { chart: CHART.E, visits: [at('2026-10-14', 'D2', ['INJ1'], true), at('2026-10-24', 'D2', ['INJ1', 'PT01'])] },
    { chart: CHART.F, visits: [at('2026-10-20', 'D2', ['AA157'], true)] },
    { chart: CHART.G, visits: [at('2026-07-01', 'D1', ['INJ1'], true), at('2026-07-15', 'D1', ['INJ1'])] },
    { chart: CHART.H, visits: [at('2026-06-20', 'D2', ['DS060']), at('2026-07-02', 'D2', ['DS060'])] },
    {
      chart: CHART.L,
      visits: [
        at('2026-05-11', 'D2', ['AA157']),
        ...['2026-10-02', '2026-10-05', '2026-10-12', '2026-10-26', '2026-11-06'].map((d) => at(d, 'D2', ['DS060'])),
      ],
    },
    { chart: CHART.S, visits: [at('2026-09-10', 'D1', ['PT01'], true), at('2026-09-14', 'D1', ['PT01']), at('2026-10-20', 'D1', ['AA157'])] },
    { chart: CHART.N1, visits: [at('2026-11-10', 'D1', ['DS060'], true), at('2026-11-17', 'D1', ['DS060'])] },
    { chart: CHART.N2, visits: [at('2026-11-20', 'D2', ['PT01'], true)] },
  ]
}

/** 셋째 원장님(D3) 환자: 10월 신환 둘(하나는 같은 원장님께, 하나는 다른 원장님께 다시 옴) — DOCTORS3 판에만 넣는다 */
export const THIRD_PATIENTS: FakePatient[] = [
  { chart: '10031', visits: [at('2026-10-06', 'D3', ['PT01'], true), at('2026-10-09', 'D3', ['PT01'])] },
  { chart: '10032', visits: [at('2026-10-16', 'D3', ['DS060'], true), at('2026-10-21', 'D1', ['DS060'])] },
]

const appt = (chart: string, day: string, state: BoardAppt['state']): BoardAppt => ({ chart, day, staff: null, kind: null, state, made: null })
// 예약은 그 판 환자 것만 넣는다(fakeInput이 거른다) — 셋째 원장님 환자 예약은 DOCTORS3 판에만 들어간다
const APPTS: BoardAppt[] = [
  appt(CHART.L, '2026-10-12', 'came'),
  appt(CHART.E, '2026-10-24', 'came'),
  appt(CHART.C, '2026-10-13', 'noshow'),
  appt(CHART.D, '2026-10-24', 'noshow'),
  appt(CHART.A, '2026-10-20', 'cancel'),
  appt(CHART.B, '2026-10-15', 'change'),
  appt(CHART.S, '2026-09-14', 'came'),
  appt('10031', '2026-10-09', 'came'),
  appt('10032', '2026-10-20', 'noshow'),
]

const compact = (d: string) => d.replaceAll('-', '')

/** 지어낸 환자 → 도우미 v5 답 모양(신환 표시 = fresh 날) */
export function fakeRows(patients: readonly FakePatient[], doctors: readonly { code: string; name: string }[] = DOCTORS): StatsRowsData {
  const visits = patients.flatMap((p) => p.visits.map((v) => ({ chart: p.chart, ...v })))
  const firstOf = new Map(patients.map((p) => [p.chart, p.visits.find((v) => v.fresh === true)?.d ?? null]))
  const days = new Map<string, { visits: number; fresh: number; people: Set<string> }>()
  for (const v of visits) {
    const day = days.get(v.d) ?? { visits: 0, fresh: 0, people: new Set<string>() }
    day.visits++
    if (v.fresh === true) day.fresh++
    day.people.add(v.chart)
    days.set(v.d, day)
  }
  const first = (chart: string) => {
    const d = firstOf.get(chart) ?? null
    return d === null ? null : compact(d)
  }
  return {
    v: 5,
    from: FROM,
    to: END,
    summary: { visits: visits.length, patients: patients.length, newPatients: visits.filter((v) => v.fresh === true).length, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [...days.entries()].sort(([a], [b]) => compareYmd(a, b)).map(([d, x]) => [compact(d), x.visits, x.people.size, x.fresh]),
    patientDays: visits.map((v) => [v.chart, compact(v.d), 1, first(v.chart), 0, v.fresh === true ? 1 : 0]),
    codes: Object.entries(CODE_NAMES),
    rows: visits.flatMap((v) => v.codes.map((code): [string, string, string, string | null] => [v.chart, compact(v.d), code, first(v.chart)])),
    report: { daily: [], monthly: [] },
    extra: {
      visits: visits.map((v): [string, string, string, string, string | null] => [v.chart, compact(v.d), '0930', '건강보험', v.doc]),
      people: [],
      doctors: doctors.map(({ code, name }): [string, string] => [code, name]),
      doctorDays: [],
    },
  }
}

/** Worker 'board' 일 입력(그 환자들의 예약만) */
export function fakeInput(
  patients: readonly FakePatient[],
  { range, prev }: { range: DateRange; prev: DateRange | null },
  doctors: readonly { code: string; name: string }[] = DOCTORS,
): BoardComputeInput {
  const charts = new Set(patients.map((p) => p.chart))
  return {
    range,
    prev,
    today: TODAY,
    rows: fakeRows(patients, doctors),
    groups: GROUPS,
    codeNames: CODE_NAMES,
    appts: APPTS.filter((a) => charts.has(a.chart)),
  }
}

/** 지금 셈(dropoff)에 넣을 모양 — 환자 번호 = 목록 자리 */
export function toDropoffInput(patients: readonly FakePatient[], range: DateRange) {
  const rows: DropoffRow[] = patients.flatMap((p, i) => p.visits.flatMap((v) => v.codes.map((rxCode) => ({ patient: i, date: v.d, rxCode }))))
  const first = new Map<number, string>()
  patients.forEach((p, i) => {
    const fresh = p.visits.find((v) => v.fresh === true)
    if (fresh !== undefined) first.set(i, fresh.d)
  })
  return { rows, first, range, asOf: END }
}

/** 지금 셈(injWeekMore)에 넣을 모양 — 묶음은 주사, 원장님 차례는 원장 A · 원장 B */
export function toInjMoreInput(patients: readonly FakePatient[], month: string): InjMoreInput {
  return {
    range: { from: FROM, to: END },
    month,
    rows: patients.flatMap((p, i) => p.visits.flatMap((v) => v.codes.map((rxCode) => ({ patient: i, date: v.d, rxCode })))),
    visits: patients.flatMap((p, i) => p.visits.map((v) => ({ p: i, d: v.d, doc: v.doc }))),
    days: patients.flatMap((p, i) => p.visits.map((v) => ({ patient: i, date: v.d, firstVisit: v.fresh === true }))),
    doctors: new Map(DOCTORS.map(({ code, name }) => [code, name])),
    group: GROUPS[1]!,
    pays: null,
    order: DOCTORS.map((d) => d.name),
  }
}

/** 저장된 날 숫자(지어낸 값). 그 날수가 아직 다 지나지 않은 칸은 null */
export function retentionDays(): DayPayload[] {
  const days: DayPayload[] = []
  for (let d = '2025-11-01', i = 0; compareYmd(d, END) <= 0; d = addDays(d, 1), i++) {
    const cohort = 1 + (i % 3)
    const w7 = i % 2 === 0 ? 1 : 0
    const w14 = Math.min(cohort, w7 + (i % 3 === 1 ? 1 : 0))
    const w30 = Math.min(cohort, w14 + (i % 5 === 0 ? 1 : 0))
    const a30 = Math.min(cohort - w30, i % 4 === 0 ? 1 : 0)
    const done = (n: number) => compareYmd(addDays(d, n), END) <= 0
    const patients = 20 + (i % 7)
    days.push({
      schemaVersion: 2,
      quality: 'valid',
      day: d,
      partial: false,
      totals: { patients, newPatients: cohort, returning: patients - cohort, unknown: 0 },
      rx: [],
      groups: [],
      revisit: { cohort, within7: done(7) ? w7 : null, within14: done(14) ? w14 : null, within30: done(30) ? w30 : null, after30: done(30) ? a30 : null },
    })
  }
  return days
}

/** 저장본 wide의 몇 번까지 받나 줄(지어낸 값, 도수 · 주사) */
export const WIDE_DROPOFF: DropoffLine[] = [
  { group: DS, n: 10, atLeast: [10, 6, 4, 3, 2, 2], ten: 1, once: 4, average: 3.2, drop: 1 },
  { group: INJ, n: 5, atLeast: [5, 4, 2, 1, 1, 0], ten: 0, once: 1, average: 2.4, drop: 2 },
]

export const Q30: BoardPeriod = {
  key: 'q30d',
  name: '최근 30일',
  range: { from: '2026-11-05', to: '2026-12-04' },
  prev: { from: '2026-10-06', to: '2026-11-04' },
  prevName: '지난 30일',
  yoy: null,
  partial: false,
  savedAt: null,
  today: TODAY,
}
export const OCT_PERIOD: BoardPeriod = {
  key: 'm10',
  name: '2026년 10월',
  range: OCT,
  prev: SEP,
  prevName: '9월',
  yoy: { from: '2025-10-01', to: '2025-10-31' },
  partial: false,
  savedAt: null,
  today: TODAY,
}
export const Q12: BoardPeriod = {
  key: 'q12m',
  name: '최근 12개월',
  range: { from: '2026-01-01', to: '2026-12-31' },
  prev: { from: '2025-01-01', to: '2025-12-31' },
  prevName: '작년',
  yoy: null,
  partial: true,
  savedAt: null,
  today: TODAY,
}

const boardOf = (range: DateRange, prev: DateRange | null, third = false): BoardTotals => ({
  v: 1,
  summary: null,
  revenue: null,
  patients: null,
  retention: computeRetention(
    third ? fakeInput([...retentionPatients(), ...THIRD_PATIENTS], { range, prev }, DOCTORS3) : fakeInput(retentionPatients(), { range, prev }),
  ),
  rx: null,
  people: null,
  ops: null,
})

let months: Partial<Record<string, BoardTotals>> | null = null
/** 저장본 달 열쇠 board(25/12 ~ 26/11, 이번 달은 아직 저장 안 됨) */
export function monthTotals(): Partial<Record<string, BoardTotals>> {
  if (months === null) {
    const built: Partial<Record<string, BoardTotals>> = {}
    for (let month = '2025-12'; compareYmd(month, '2026-11') <= 0; month = addMonths(month, 1)) {
      built[month] = boardOf(monthRange(month), monthRange(addMonths(month, -1)))
    }
    months = built
  }
  return months
}

const sourceCache = new Map<string, BoardSources>()
/**
 * 그 기간을 본 화면이 가진 자료(이 기간 board · 달 board · 날 숫자 · 저장본 wide).
 * third = 원장님 셋 판(DOCTORS3 · THIRD_PATIENTS) — 이 기간 board만 바뀌고 달 board · 날 숫자는 그대로다
 */
export function retentionSources(period: BoardPeriod, opts: { third?: boolean } = {}): BoardSources {
  const third = opts.third === true
  const key = JSON.stringify([period, third])
  let src = sourceCache.get(key)
  if (src === undefined) {
    src = {
      ...blankSources(period),
      totals: boardOf(period.range, period.prev, third),
      months: monthTotals(),
      wide: { v: 1, dropoff: WIDE_DROPOFF, values: null },
      days: retentionDays(),
      doctors: third ? DOCTORS3 : DOCTORS,
      clinic: { name: '샘플정형외과의원', emr: 'bit', hours: null },
    }
    sourceCache.set(key, src)
  }
  return src
}

const boardCache = new Map<string, BoardData>()
/** 카드 모델 입력. empty = 자료가 하나도 없음, uisarang = 의사랑 의원 */
export function retentionBoard(period: BoardPeriod, opts: { empty?: boolean; uisarang?: boolean } = {}): BoardData {
  const key = JSON.stringify([period, opts])
  let data = boardCache.get(key)
  if (data === undefined) {
    const src = opts.empty === true ? blankSources(period) : retentionSources(period)
    data = {
      period,
      clinic: { name: '샘플정형외과의원', doctors: DOCTORS, groups: BOARD_GROUPS },
      slices: { retention: collectRetention(src) } as unknown as BoardSlices,
      notes: { helperOld: false, uisarang: opts.uisarang === true },
    }
    boardCache.set(key, data)
  }
  return data
}
