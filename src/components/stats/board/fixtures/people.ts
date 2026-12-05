import type { StatsCalendarShown } from '@/components/stats/sections/CalendarSection'
import { groupKey } from '@/components/stats/treatmentView'
import { BOARD_TOTALS_TABS, type BoardTotals } from '@/lib/analytics/board'
import type { BoardAppt, BoardComputeInput } from '@/lib/analytics/board/input'
import { computePeople } from '@/lib/analytics/board/people'
import { addDays, addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { doctorRx } from '@/lib/analytics/doctorRx'
import { doctorStats } from '@/lib/analytics/doctorStats'
import { visitHours } from '@/lib/analytics/visitHours'
import { createPatientIds } from '@/lib/parsers/bit'
import type { RxGroupDef } from '@/types/analysis'
import type { CalCountRow, CalSettings, CalSlotRow } from '@/types/calendar'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { SnapshotBitBody } from '@/types/snapshot'
import type { Leave, StaffMember, WeekPlan } from '@/types/staff'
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
import { blankSources, type BoardSources, type WorkSchedule } from '../collect'

// 원장님·치료사 탭 시험 자료(spec stats-board design.md 파일 지도 'fixtures/<탭>.ts'). 차트번호 · 이름 · 금액 · 일정은 모두 지어낸 값이다.
// 도우미 답(2026-05-01 ~ 2026-12-04, 환자 30명, 원장님 둘)을 지금 셈(doctorStats · doctorRx · computePeople)에 넣어 BoardSources를 만든다

export const PEOPLE_TODAY = '2026-12-05'
const DATA_FROM = '2026-05-01'
const DATA_TO = '2026-12-04'
const PATIENTS = 30

export const PEOPLE_DOCTORS = [
  { code: '01', name: '원장 A' },
  { code: '02', name: '원장 B' },
]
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

const DAYS: Day[] = Array.from({ length: PATIENTS }, (_, n) => n + 1).flatMap((i) =>
  visitDaysOf(i).map((day) => ({ chart: PEOPLE_CHARTS[i - 1]!, i, day, doc: i % 2 === 0 ? '01' : '02', codes: codesOf(i, day) })),
)
const amountOf = ({ i, codes }: Day) => 10000 + i * 1000 + (codes.includes('DS060') ? 60000 : 0) + (codes.includes('INJ1') ? 20000 : 0)
const nonPayOf = ({ codes }: Day) => (codes.includes('DS060') ? 60000 : 0) + (codes.includes('ESW1') ? 30000 : 0)

function rowsData(over: { from?: string; nonPays?: boolean } = {}): StatsRowsData {
  const visits: [string | null, string, string | null, string, string | null][] = []
  for (const day of DAYS) {
    visits.push([day.chart, ymd(day.day), `${pad(8 + ((day.i + Number(day.day.slice(8))) % 12))}30`, '건강보험', day.doc])
    if (day.i % 7 === 0) visits.push([day.chart, ymd(day.day), `${pad(9 + (day.i % 9))}10`, '건강보험', day.doc === '01' ? '02' : '01'])
  }
  for (let m = 0; m < 7; m++) visits.push([null, ymd(`${addMonths('2026-05', m)}-15`), '1100', '건강보험', '02'])
  const nonPays = over.nonPays ?? true
  return {
    v: nonPays ? 7 : 6,
    from: over.from ?? DATA_FROM,
    to: DATA_TO,
    summary: { visits: visits.length, patients: PATIENTS, newPatients: 20, noChart: 7, duplicate: 0, noFirst: 0 },
    days: [],
    patientDays: DAYS.map((day) => {
      const first = firstOf(day.i)
      return [day.chart, ymd(day.day), day.i % 7 === 0 ? 2 : 1, ymd(first), 0, first === day.day ? 1 : 0]
    }),
    codes: CODE_NAMES,
    rows: DAYS.flatMap((day) => day.codes.map((code): [string, string, string, string] => [day.chart, ymd(day.day), code, ymd(firstOf(day.i))])),
    report: { daily: [], monthly: [] },
    extra: {
      visits,
      people: PEOPLE_CHARTS.map((chart) => [chart, null, null]),
      doctors: PEOPLE_DOCTORS.map(({ code, name }) => [code, name]),
      doctorDays: DAYS.map((day) => [ymd(day.day), day.doc, amountOf(day)]),
      pays: DAYS.map((day) => [day.chart, ymd(day.day), amountOf(day)]),
      doses: [],
      ...(nonPays ? { sexes: [], dx: [], nonPays: DAYS.map((day): [string, string, number] => [day.chart, ymd(day.day), nonPayOf(day)]) } : {}),
    },
  }
}

// 예약: 도수 받은 날은 치료사 1, 충격파 받은 날은 치료사 2(환자 9는 안 옴 한 번), 시행자 없는 예약 하나
const APPTS: BoardAppt[] = [
  ...DAYS.filter((day) => day.codes.includes('DS060')).map((day): BoardAppt => ({ chart: day.chart, day: day.day, staff: 's1', kind: 'dosu', state: 'came', made: null })),
  ...DAYS.filter((day) => day.codes.includes('ESW1')).map((day): BoardAppt => ({ chart: day.chart, day: day.day, staff: 's2', kind: 'shock', state: 'came', made: null })),
  { chart: PEOPLE_CHARTS[8]!, day: '2026-11-20', staff: 's1', kind: 'dosu', state: 'noshow', made: null },
  { chart: PEOPLE_CHARTS[1]!, day: '2026-11-21', staff: 's2', kind: 'shock', state: 'cancel', made: null },
  { chart: PEOPLE_CHARTS[2]!, day: '2026-11-25', staff: null, kind: 'dosu', state: 'came', made: null },
]

export function peopleInput(range: { from: string; to: string }, over: { from?: string; nonPays?: boolean } = {}): BoardComputeInput {
  return { range, prev: null, today: PEOPLE_TODAY, rows: rowsData(over), groups: DEFS, codeNames: {}, appts: APPTS }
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

/** 비트 칸 환자층(21) — 원장님·치료사 탭은 쓰지 않지만 저장본 모양을 다 채워 다른 탭 모으기도 던지지 않게 한다(AC-10026.3) */
const mixOf = (people: number, visits: number): PatientMix => ({
  total: { people, visits },
  compared: false,
  age: [{ label: '40대', people, visits, share: 1, kind: 'row', previous: null }],
  insurance: [{ label: '건강보험', people, visits, share: 1, kind: 'row', previous: null }],
  city: [],
  town: [],
})

function bitOf(range: { from: string; to: string }): SnapshotBitBody {
  const data = rowsData()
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
      rows: [
        { code: '01', label: '원장 A', rates: RATES(700, 18) },
        { code: '02', label: '원장 B', rates: RATES(500, 12) },
      ],
      total: RATES(1200, 30),
    },
    period: null,
    checks: { noChart: 7, duplicate: 0, noFirst: 0 },
  }
}

function doctorRxOf(range: { from: string; to: string }) {
  const data = rowsData()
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
function savedDays(): DayPayload[] {
  return DAYS.filter((day) => day.codes.includes('DS060') && day.day === firstOf(day.i) && compareYmd(day.day, '2026-05-01') >= 0).map((day) => {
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
        { code: 'DS060', name: '도수치료 60분', type: '', patients: 1, newPatients: 1, returning: 0, monthOnce: once, onceDoctors: [{ name: day.doc === '01' ? '원장 A' : '원장 B', newPatients: 1, once }] },
        { code: 'PT1', name: '물리치료', type: '', patients: 3, newPatients: 0, returning: 3 },
      ],
      groups: [],
      revisit: { cohort: 1, within7: null, within14: null },
      monthOnceTo: compareYmd(end, DATA_TO) < 0 ? end : DATA_TO,
    }
  })
}

const STAFF: CalSettings['staff'] = [
  { id: 's1', name: '치료사 1', mark: '1', color: 'sage' },
  { id: 's2', name: '치료사 2', mark: '2', color: 'grape' },
]
const SETTINGS: CalSettings = {
  kinds: [
    { id: 'dosu', name: '도수', len: 30, color: null, words: ['도수'] },
    { id: 'shock', name: '충격파', len: 15, color: 'sage', words: ['충격파'] },
  ],
  staff: STAFF,
  openHour: 9,
  closeHour: 18,
  sunday: false,
}

function calendar(): StatsCalendarShown {
  const status = (state: BoardAppt['state']) => (state === 'came' ? 'came' : state === 'noshow' ? 'noshow' : 'cancel')
  const named = (staff: string | null) => STAFF.find((s) => s.id === staff)?.name ?? null
  const kindName = (kind: string | null) => (kind === 'shock' ? '충격파' : '도수')
  const rows: CalCountRow[] = APPTS.map((appt) => ({
    day: appt.day,
    staffId: appt.staff,
    staffName: named(appt.staff),
    kindId: appt.kind ?? 'dosu',
    kindName: kindName(appt.kind),
    status: status(appt.state),
    auto: null,
    origDay: appt.state === 'change' ? addDays(appt.day, -1) : null,
    gMoved: false,
  }))
  const slots: CalSlotRow[] = APPTS.map((appt, n) => ({
    day: appt.day,
    staffId: appt.staff,
    staffName: named(appt.staff),
    kindId: appt.kind ?? 'dosu',
    kindName: kindName(appt.kind),
    status: status(appt.state),
    auto: null,
    start: (9 + (n % 8)) * 60,
    len: 30,
    chart: appt.chart,
  }))
  return { rows, today: PEOPLE_TODAY, onReread: () => {}, settings: SETTINGS, slots: { rows: slots, offs: [] } }
}

const member = (id: string, name: string, job: StaffMember['job']): StaffMember => ({
  id,
  name,
  job,
  jobOther: null,
  employment: 'regular',
  weeklyHours: 40,
  hiredOn: '2025-01-01',
  leftOn: null,
  phone: null,
  birthday: null,
  address: null,
  bank: null,
  accountNo: null,
  calendarStaffId: null,
  memo: null,
  usedBefore: 0,
  usedBeforeFrom: null,
  carryStart: 0,
  registeredOn: '2025-01-01',
})
const weekday = (shift: WeekPlan['week'][number]): WeekPlan['week'] => [shift, shift, shift, shift, shift, null, null]
const leave = (n: number, staffId: string, day: string, kind: Leave['kind'], part: Leave['part']): Leave => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
  groupId: `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`,
  staffId,
  day,
  kind,
  part,
  paid: true,
  memo: null,
})
// 치료사 1: 월~금 9~18시(점심 13~14시) · 11/10 하루 휴가, 치료사 2: 월~금 10~19시(점심 없음) · 11/12 오전 반차, 간호사는 물리치료사가 아님
export const PEOPLE_SCHEDULE: WorkSchedule = {
  members: [member('m1', '치료사 1', '물리치료사'), member('m2', '치료사 2', '물리치료사'), member('m3', '간호사 1', '간호사')],
  plans: [
    { id: 'p1', staffId: 'm1', from: '2025-01-01', week: weekday({ start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 }), sat: 'every' },
    { id: 'p2', staffId: 'm2', from: '2025-01-01', week: weekday({ start: 600, end: 1140, lunchFrom: null, lunchTo: null }), sat: 'every' },
    { id: 'p3', staffId: 'm3', from: '2025-01-01', week: weekday({ start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 }), sat: 'every' },
  ],
  changes: [],
  leaves: [leave(1, 'm1', '2026-11-10', 'annual', null), leave(2, 'm2', '2026-11-12', 'half', 'am'), leave(3, 'm3', '2026-11-11', 'annual', null)],
}

const GOALS: DoctorGoal[] = [
  { month: '2026-11', doctor: '원장 A', visits: 60, newPatients: 8, revenue: 3000000 },
  { month: '2026-11', doctor: '원장 B', visits: 50, newPatients: null, revenue: 2500000 },
  { month: '2026-12', doctor: '원장 A', visits: 10, newPatients: 2, revenue: 500000 },
]

/** 저장본 m 열쇠마다(그 달 전체, 끝은 자료 끝 날까지) 원장님·치료사 합계 */
function monthTotals(): Partial<Record<string, BoardTotals>> {
  const months: Partial<Record<string, BoardTotals>> = {}
  for (let month = monthOf(DATA_FROM); compareYmd(`${month}-01`, DATA_TO) <= 0; month = addMonths(month, 1)) {
    const { from, to } = monthRange(month)
    months[month] = board(computePeople(peopleInput({ from, to: compareYmd(to, DATA_TO) < 0 ? to : DATA_TO })))
  }
  return months
}

/**
 * 원장님·치료사 탭 BoardSources. longShort = 최근 6달 첫날을 덮지 못한 답(58 빈 자리),
 * noNonPay = 비급여 줄 없는 답(도우미 0.18.0 미만, 59 빈 자리)
 */
export function peopleSources(p: BoardPeriod = PEOPLE_PERIODS.last, opts: { longShort?: boolean; noNonPay?: boolean } = {}): BoardSources {
  const to = compareYmd(p.range.to, DATA_TO) < 0 ? p.range.to : DATA_TO
  const range = { from: p.range.from, to }
  const people = computePeople(peopleInput(range, { ...(opts.longShort ? { from: '2026-08-01' } : {}), ...(opts.noNonPay ? { nonPays: false } : {}) }))
  return {
    ...blankSources(p),
    totals: board(people),
    months: monthTotals(),
    bit: bitOf(range),
    doctorRx: doctorRxOf(range),
    lines: PEOPLE_LINES,
    days: savedDays(),
    calendar: calendar(),
    sunap: { closed: [], groups: 'chosen', onReread: () => {} },
    rxGroups: PEOPLE_RX_GROUPS,
    doctors: PEOPLE_DOCTORS,
    clinic: { name: '시험 의원', emr: 'bit', hours: null },
    schedule: PEOPLE_SCHEDULE,
    server: { adCosts: [], doctorGoals: GOALS, groupGoals: [], peers: null },
    helper: { version: '0.18.0', board: true },
  }
}
