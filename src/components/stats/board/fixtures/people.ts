import { groupKey } from '@/components/stats/treatmentView'
import { BOARD_TOTALS_TABS, type BoardTotals } from '@/lib/analytics/board'
import type { BoardComputeInput } from '@/lib/analytics/board/input'
import { computePeople } from '@/lib/analytics/board/people'
import { addDays, addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { doctorRx } from '@/lib/analytics/doctorRx'
import { doctorStats } from '@/lib/analytics/doctorStats'
import { visitHours } from '@/lib/analytics/visitHours'
import { createPatientIds } from '@/lib/parsers/bit'
import type { RxGroupDef } from '@/types/analysis'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { SnapshotBitBody } from '@/types/snapshot'
import type { DoctorLines, PatientMix } from '@/types/stats'
import type { BoardPeriod, DoctorGoal } from '@/types/statsBoard'
import type { SunapRates } from '@/types/sunap'
import {
  toConsumptionRows,
  toFirstVisits,
  toPatientDays,
  toPatientPays,
  toStatsExtra,
  type StatsRowsData,
} from '@/workers/stats/helperData'
import { blankSources, type BoardSources } from '../collect'

// 원장님 탭 시험 자료(spec stats-board design.md 파일 지도 'fixtures/<탭>.ts'). 차트번호 · 이름 · 금액은 모두 지어낸 값이다.
// 도우미 답(2026-05-01 ~ 2026-12-04, 환자 30명, 원장님 둘)을 지금 셈(doctorStats · doctorRx · computePeople)에 넣어 BoardSources를 만든다.
// opts.doctors로 원장님 목록을 바꾸면(원장님 체크 칸 시험 — 셋 이상) 환자 i는 목록의 i % 원장님 수 번째 원장님이다(둘이면 지금 자료 그대로)
// 치료사 카드(61~67)를 뺐으므로(REQ-10032) 예약 · 근무표 · 시행자 예약 자료는 없다

export const PEOPLE_TODAY = '2026-12-05'
const DATA_FROM = '2026-05-01'
const DATA_TO = '2026-12-04'
const PATIENTS = 30

export type PeopleDoctor = { code: string; name: string }
export const PEOPLE_DOCTORS: PeopleDoctor[] = [
  { code: '01', name: '원장 A' },
  { code: '02', name: '원장 B' },
]
/** 원장님 열 분(원장님 많을 때 시험, REQ-10050) — 시안 board-many-doctors와 같은 지어낸 이름 */
export const PEOPLE_DOCTORS_10: PeopleDoctor[] = ['김하늘', '이바다', '박구름', '최노을', '정새벽', '한아침', '윤바람', '서이슬', '조달빛', '황보다온누리'].map(
  (name, k) => ({ code: `1${String(k).padStart(2, '0')}`, name }),
)
/** 원장님 다섯 분(앞 다섯) — c57 · c54 칸 색표 문턱(AC-10050.7 · AC-10050.8) */
export const PEOPLE_DOCTORS_5: PeopleDoctor[] = PEOPLE_DOCTORS_10.slice(0, 5)
export const PEOPLE_RX_GROUPS: StatsRxGroup[] = [
  { id: 'g-dosu', name: '도수', codes: ['DS060'], sortOrder: 1 },
  { id: 'g-inj', name: '주사', codes: ['INJ1'], sortOrder: 2 },
  { id: 'g-shock', name: '충격파', codes: ['ESW1'], sortOrder: 3 },
  { id: 'g-pt', name: '물리치료', codes: ['PT1'], sortOrder: 4 },
]
/** 묶음 이름 → 통계 탭 묶음 열쇠(groupKey) */
export const PEOPLE_KEYS = {
  도수: groupKey(['DS060']),
  주사: groupKey(['INJ1']),
  충격파: groupKey(['ESW1']),
  물리치료: groupKey(['PT1']),
}
const DEFS: RxGroupDef[] = PEOPLE_RX_GROUPS.map((group) => ({ id: groupKey(group.codes), codes: [...group.codes] }))
const CODE_NAMES: [string, string][] = [
  ['PT1', '물리치료'],
  ['DS060', '도수치료 60분'],
  ['INJ1', '주사 A'],
  ['ESW1', '체외충격파'],
]
export const PEOPLE_LINES: DoctorLines = { fresh: [{ name: '도수 첫날', codes: ['DS060'] }], dose: [{ name: '주사 A 합', codes: ['INJ1'] }] }

/** 지어낸 차트번호(사생활 시험이 slice에 없는지 훑는다) */
export const PEOPLE_CHARTS: string[] = Array.from({ length: PATIENTS }, (_, i) => `9${String(i + 1).padStart(5, '0')}`)

const period = (key: BoardPeriod['key'], name: string, from: string, to: string, prev: [string, string], prevName: string, partial: boolean): BoardPeriod => ({
  key,
  name,
  range: { from, to },
  prev: { from: prev[0], to: prev[1] },
  prevName,
  yoy: null,
  partial,
  savedAt: null,
  today: PEOPLE_TODAY,
})
export const PEOPLE_PERIODS = {
  last: period('last', '11월', '2026-11-01', '2026-11-30', ['2026-10-01', '2026-10-31'], '10월', false),
  q30d: period('q30d', '최근 30일', '2026-11-05', '2026-12-04', ['2026-10-06', '2026-11-04'], '앞 30일', false),
  this: period('this', '12월', '2026-12-01', '2026-12-04', ['2026-11-01', '2026-11-04'], '11월 같은 날', true),
} satisfies Record<string, BoardPeriod>

// ── 도우미 답 ──
const ymd = (d: string) => d.replaceAll('-', '')
const pad = (n: number) => String(n).padStart(2, '0')
type Day = { chart: string; i: number; day: string; doc: string; codes: string[] }

function firstOf(i: number): string {
  if (i <= 10) return '2025-01-10'
  return `2026-${pad(5 + ((i - 11) % 7))}-${pad(3 + (i % 20))}`
}

/** 환자 i가 온 날(YYYY-MM-DD) */
function visitDaysOf(i: number): string[] {
  const days: string[] = []
  if (i <= 10) {
    for (let m = 0; m < 8; m++) {
      if ((i + m) % 4 === 0) continue
      const day = `${addMonths('2026-05', m)}-${pad(2 + ((i * 3 + m) % 25))}`
      days.push(day)
      if (i % 3 === 0) days.push(addDays(day, 2))
    }
  } else {
    const first = firstOf(i)
    days.push(first)
    if (i % 3 !== 0) days.push(addDays(first, 7))
    if (i % 4 === 0) days.push(addDays(first, 40))
  }
  return days.filter((day) => compareYmd(day, DATA_FROM) >= 0 && compareYmd(day, DATA_TO) <= 0)
}

function codesOf(i: number, day: string): string[] {
  const codes = ['PT1']
  if (i % 3 === 0) codes.push('DS060')
  if (i % 4 === 0 || (i % 5 === 1 && day === firstOf(i))) codes.push('INJ1')
  if (i % 5 === 0) codes.push('ESW1')
  return codes
}

/** 환자 i의 원장님 = 목록의 i % 원장님 수 번째(둘이면 짝수 환자 '01' · 홀수 환자 '02') */
const daysOf = (doctors: readonly PeopleDoctor[]): Day[] =>
  Array.from({ length: PATIENTS }, (_, n) => n + 1).flatMap((i) =>
    visitDaysOf(i).map((day) => ({ chart: PEOPLE_CHARTS[i - 1]!, i, day, doc: doctors[i % doctors.length]!.code, codes: codesOf(i, day) })),
  )
/** 목록에서 그 원장님 다음 원장님(끝이면 처음) — 둘이면 서로 */
const nextDoc = (doctors: readonly PeopleDoctor[], code: string) => doctors[(doctors.findIndex((doctor) => doctor.code === code) + 1) % doctors.length]!.code
const amountOf = ({ i, codes }: Day) => 10000 + i * 1000 + (codes.includes('DS060') ? 60000 : 0) + (codes.includes('INJ1') ? 20000 : 0)
const nonPayOf = ({ codes }: Day) => (codes.includes('DS060') ? 60000 : 0) + (codes.includes('ESW1') ? 30000 : 0)

type RowsOver = { from?: string; nonPays?: boolean; doctors?: readonly PeopleDoctor[] }

function rowsData(over: RowsOver = {}): StatsRowsData {
  const doctors = over.doctors ?? PEOPLE_DOCTORS
  const days = daysOf(doctors)
  const visits: [string | null, string, string | null, string, string | null][] = []
  for (const day of days) {
    visits.push([day.chart, ymd(day.day), `${pad(8 + ((day.i + Number(day.day.slice(8))) % 12))}30`, '건강보험', day.doc])
    if (day.i % 7 === 0) visits.push([day.chart, ymd(day.day), `${pad(9 + (day.i % 9))}10`, '건강보험', nextDoc(doctors, day.doc)])
  }
  for (let m = 0; m < 7; m++) visits.push([null, ymd(`${addMonths('2026-05', m)}-15`), '1100', '건강보험', doctors[1]!.code])
  const nonPays = over.nonPays ?? true
  return {
    v: nonPays ? 7 : 6,
    from: over.from ?? DATA_FROM,
    to: DATA_TO,
    summary: { visits: visits.length, patients: PATIENTS, newPatients: 20, noChart: 7, duplicate: 0, noFirst: 0 },
    days: [],
    patientDays: days.map((day) => {
      const first = firstOf(day.i)
      return [day.chart, ymd(day.day), day.i % 7 === 0 ? 2 : 1, ymd(first), 0, first === day.day ? 1 : 0]
    }),
    codes: CODE_NAMES,
    rows: days.flatMap((day) => day.codes.map((code): [string, string, string, string] => [day.chart, ymd(day.day), code, ymd(firstOf(day.i))])),
    report: { daily: [], monthly: [] },
    extra: {
      visits,
      people: PEOPLE_CHARTS.map((chart) => [chart, null, null]),
      doctors: doctors.map(({ code, name }) => [code, name]),
      doctorDays: days.map((day) => [ymd(day.day), day.doc, amountOf(day)]),
      pays: days.map((day) => [day.chart, ymd(day.day), amountOf(day)]),
      doses: [],
      ...(nonPays ? { sexes: [], dx: [], nonPays: days.map((day): [string, string, number] => [day.chart, ymd(day.day), nonPayOf(day)]) } : {}),
    },
  }
}

export function peopleInput(range: { from: string; to: string }, over: RowsOver = {}): BoardComputeInput {
  return { range, prev: null, today: PEOPLE_TODAY, rows: rowsData(over), groups: DEFS, codeNames: {}, appts: [] }
}

const board = (people: BoardTotals['people']): BoardTotals => ({
  ...(Object.fromEntries(BOARD_TOTALS_TABS.map((tab) => [tab, null])) as Omit<BoardTotals, 'v'>),
  v: 1,
  people,
})

// ── 저장본 · 화면 자료 ──
const RATES = (visits: number, first: number): SunapRates => ({
  visits,
  first_n: first,
  d90_n: Math.trunc(first / 2),
  ret_n: visits - first,
  block_n: Math.trunc(visits / 4),
  pt_n: Math.trunc(visits / 3),
  first_block: Math.trunc(first / 3),
  d90_block: Math.trunc(first / 5),
  ret_block: Math.trunc(visits / 6),
})

/** 비트 칸 환자층(21) — 원장님 탭은 쓰지 않지만 저장본 모양을 다 채워 다른 탭 모으기도 던지지 않게 한다(AC-10026.3) */
const mixOf = (people: number, visits: number): PatientMix => ({
  total: { people, visits },
  compared: false,
  age: [{ label: '40대', people, visits, share: 1, kind: 'row', previous: null }],
  insurance: [{ label: '건강보험', people, visits, share: 1, kind: 'row', previous: null }],
  city: [],
  town: [],
})

// 원장님별 Block·물리치료(51) 줄 숫자: 원장님 차례대로(둘이면 지금 자료 그대로)
const SUNAP_SPLIT: [number, number][] = [
  [700, 18],
  [500, 12],
  [300, 9],
  [200, 6],
]

function bitOf(range: { from: string; to: string }, doctors: readonly PeopleDoctor[]): SnapshotBitBody {
  const data = rowsData({ doctors })
  const ids = createPatientIds()
  const extra = toStatsExtra(data, ids)!
  toConsumptionRows(data, ids)
  return {
    v: 1,
    mix: { all: mixOf(4, 9), new: mixOf(1, 1) },
    hours: visitHours([], range.from, range.to),
    doctors: doctorStats({ ...range, visits: extra.visits, first: toFirstVisits(data, ids), doctors: extra.doctors, pays: toPatientPays(data, ids) }),
    sunap: { ...RATES(1200, 30), pt_n: 410 },
    sunapDoctors: {
      rows: doctors.map((doctor, k) => {
        const [visits, first] = SUNAP_SPLIT[k % SUNAP_SPLIT.length]!
        return { code: doctor.code, label: doctor.name, rates: RATES(visits, first) }
      }),
      total: RATES(1200, 30),
    },
    period: null,
    checks: { noChart: 7, duplicate: 0, noFirst: 0 },
  }
}

function doctorRxOf(range: { from: string; to: string }, doctors: readonly PeopleDoctor[]) {
  const data = rowsData({ doctors })
  const ids = createPatientIds()
  const extra = toStatsExtra(data, ids)!
  return doctorRx({
    ...range,
    end: DATA_TO,
    rows: toConsumptionRows(data, ids),
    visits: extra.visits,
    days: toPatientDays(data, ids),
    doctors: extra.doctors,
    groups: DEFS,
    doses: null,
    lines: PEOPLE_LINES,
  })
}

// 날 저장 줄(1회 신환 코드 보기 onceDoctorsView · 코드 찾기 목록): 도수 신환이 있는 날만
function savedDays(doctors: readonly PeopleDoctor[]): DayPayload[] {
  const nameOf = (code: string) => doctors.find((doctor) => doctor.code === code)!.name
  return daysOf(doctors).filter((day) => day.codes.includes('DS060') && day.day === firstOf(day.i) && compareYmd(day.day, '2026-05-01') >= 0).map((day) => {
    const month = monthOf(day.day)
    const end = monthRange(month).to
    const once = day.i % 2
    return {
      schemaVersion: 2,
      quality: 'valid',
      day: day.day,
      partial: false,
      totals: { patients: 4, newPatients: 1, returning: 3, unknown: 0 },
      rx: [
        { code: 'DS060', name: '도수치료 60분', type: '', patients: 1, newPatients: 1, returning: 0, monthOnce: once, onceDoctors: [{ name: nameOf(day.doc), newPatients: 1, once }] },
        { code: 'PT1', name: '물리치료', type: '', patients: 3, newPatients: 0, returning: 3 },
      ],
      groups: [],
      revisit: { cohort: 1, within7: null, within14: null },
      monthOnceTo: compareYmd(end, DATA_TO) < 0 ? end : DATA_TO,
    }
  })
}

const GOALS: DoctorGoal[] = [
  { month: '2026-11', doctor: '원장 A', visits: 60, newPatients: 8, revenue: 3000000 },
  { month: '2026-11', doctor: '원장 B', visits: 50, newPatients: null, revenue: 2500000 },
  { month: '2026-12', doctor: '원장 A', visits: 10, newPatients: 2, revenue: 500000 },
]
/** 셋째 원장님부터는 11월 내원 · 매출 목표 하나씩 더한다(둘이면 지금 목표 그대로) */
const goalsOf = (doctors: readonly PeopleDoctor[]): DoctorGoal[] => [
  ...GOALS,
  ...doctors.slice(2).map((doctor): DoctorGoal => ({ month: '2026-11', doctor: doctor.name, visits: 40, newPatients: null, revenue: 2000000 })),
]

/** 저장본 m 열쇠마다(그 달 전체, 끝은 자료 끝 날까지) 원장님 탭 합계 */
function monthTotals(doctors: readonly PeopleDoctor[]): Partial<Record<string, BoardTotals>> {
  const months: Partial<Record<string, BoardTotals>> = {}
  for (let month = monthOf(DATA_FROM); compareYmd(`${month}-01`, DATA_TO) <= 0; month = addMonths(month, 1)) {
    const { from, to } = monthRange(month)
    months[month] = board(computePeople(peopleInput({ from, to: compareYmd(to, DATA_TO) < 0 ? to : DATA_TO }, { doctors })))
  }
  return months
}

/**
 * 원장님 탭 BoardSources. longShort = 최근 6달 첫날을 덮지 못한 답(58 빈 자리),
 * noNonPay = 비급여 줄 없는 답(도우미 0.18.0 미만, 59 빈 자리), doctors = 원장님 목록(없으면 원장 A · 원장 B)
 */
export function peopleSources(
  p: BoardPeriod = PEOPLE_PERIODS.last,
  opts: { longShort?: boolean; noNonPay?: boolean; doctors?: readonly PeopleDoctor[] } = {},
): BoardSources {
  const doctors = opts.doctors ?? PEOPLE_DOCTORS
  const to = compareYmd(p.range.to, DATA_TO) < 0 ? p.range.to : DATA_TO
  const range = { from: p.range.from, to }
  const people = computePeople(
    peopleInput(range, { ...(opts.longShort ? { from: '2026-08-01' } : {}), ...(opts.noNonPay ? { nonPays: false } : {}), ...(opts.doctors ? { doctors } : {}) }),
  )
  return {
    ...blankSources(p),
    totals: board(people),
    months: monthTotals(doctors),
    bit: bitOf(range, doctors),
    doctorRx: doctorRxOf(range, doctors),
    lines: PEOPLE_LINES,
    days: savedDays(doctors),
    sunap: { closed: [], groups: 'chosen', onReread: () => {} },
    rxGroups: PEOPLE_RX_GROUPS,
    doctors,
    clinic: { name: '시험 의원', emr: 'bit', hours: null },
    server: { adCosts: [], doctorGoals: goalsOf(doctors), groupGoals: [], peers: null },
    helper: { version: '0.18.0', board: true },
  }
}
