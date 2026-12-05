import { onceDoctorsView } from '@/components/stats/onceDoctorsView'
import { rxCatalog } from '@/components/stats/rxPickView'
import { groupKey } from '@/components/stats/treatmentView'
import type { RxLine } from '@/components/stats/view'
import type { PeopleTotals } from '@/lib/analytics/board'
import type { PeopleDocTotal, PeopleRxDoc } from '@/lib/analytics/board/people'
import { addDays, addMonths, compareYmd, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { monthTrend, NO_STAFF_ID, NO_STAFF_LABEL, rateSummary } from '@/lib/calendar/counts'
import { occupancy, type Occupancy } from '@/lib/calendar/occupancy'
import { rebookRates, type RebookRate } from '@/lib/calendar/rebook'
import type { RateSummary } from '@/lib/calendar/shapes'
import { validateRxPick } from '@/lib/payload/validate'
import { shiftOn } from '@/lib/staff/schedule'
import type { CalCountRow, CalSlotRow } from '@/types/calendar'
import type { InjWeekMonth } from '@/types/injWeek'
import type { DoctorLines, DoctorRxView, DoctorTable } from '@/types/stats'
import type { DoctorRates, SunapRates } from '@/types/sunap'
import type { BoardSources, WorkSchedule } from './index'

// 원장님·치료사 탭 모으기(spec stats-board REQ-10015, design.md §2). 화면 자료 → 카드 모델이 읽는 합계 조각.
// 원장님 표(50 · 24)는 저장본 bit doctors(TASK-3이 고친 doctorStats), 예약·전환(51)은 bit sunapDoctors, 53a~53d는 doctorRx(저장본 rx 칸),
// 새 합계(처방별 원장님 · 진료일 · 비급여 · 시간대 · 오래 다니는 환자 · 1회 신환 · 주사 · 시행자)는 Worker 합계(totals.people · months),
// 예약 카드(61~64)는 예약 탭 줄을 지금 lib/calendar 셈에 이 기간으로 넣은 값, 67 근무 시간은 근무표(lib/staff/schedule shiftOn)다.
// 받는 HTML이 그대로 담으므로 합계만이다: 원장님 · 시행자 이름, 묶음 열쇠, 코드, 'YYYY-MM' 달, 숫자(차트번호 · 환자별 날짜 줄 없음)

/** 1회 신환 한 달(52): 코드 보기(onceDoctorsView)는 모르는 칸이 null */
export type PeopleOnceRow = { month: string; settled: boolean; docs: { name: string; newPatients: number | null; once: number | null }[] }
/** 묶음 하나의 주사 셈(54 · 55): name = 통계 묶음 이름 */
export type PeopleInjGroup = { key: string; name: string; sum: InjWeekMonth; weeks: InjWeekMonth[] }
/** 원장님 목표 한 줄(60): 목표의 원장님 이름으로 그 달 합계를 잇는다(코드 아님). cur = 그 달 합계를 모르면 null */
export type PeopleGoalRow = {
  name: string
  goal: { visits: number | null; newPatients: number | null; revenue: number | null }
  cur: { visits: number; newPatients: number; amount: number | null } | null
}
/** 시행자 한 줄(65 · 66). prevAmount = 지난달 저장본의 담당 매출 */
export type PeopleStaffRow = { id: string; name: string; n: number; amount: number | null; groups: Record<string, number>; prevAmount: number | null }
export type PeopleCalendar =
  | { state: 'none' | 'reading' | 'failed' }
  | {
      state: 'ready'
      staff: { id: string; name: string }[]
      rates: RateSummary
      prevRates: RateSummary | null
      rebook: RebookRate[] | null
      prevRebook: RebookRate[] | null
      trend: { months: string[]; rows: { id: string; name: string; values: number[] }[] }
      occupancy: Occupancy | null
    }
export type PeopleSunap = { state: 'ready'; rows: DoctorRates[]; total: SunapRates } | { state: 'nogroups' | 'none' | 'missing' }

export type PeopleSlice = {
  single: boolean // 원장님 한 분(AC-10015.2)
  doctors: DoctorTable | null // 저장본 bit doctors 표
  byRx: Record<string, PeopleRxDoc[]> // 묶음 열쇠 · 'code:' 코드 → 원장님 줄
  docs: PeopleDocTotal[] | null // Worker 원장님 합계(진료일 · 비급여). null = 이 기간 새 합계 없음
  prevDocs: PeopleDocTotal[] | null // 앞 기간이 한 달이면 그 달 저장본 원장님 합계
  nonPay: boolean // 비급여 금액을 아는 답(도우미 0.18.0 이상)
  long: PeopleTotals['long'] // null = 최근 6달 첫날을 덮지 못함(docs가 null이면 자료 없음)
  hours: PeopleTotals['hours'] | null
  once: { months: string[]; all: PeopleOnceRow[]; byRx: Record<string, PeopleOnceRow[]> } | null
  doctorRx: { view: Extract<DoctorRxView, { kind: 'ready' }>; lines: DoctorLines } | null
  inj: PeopleInjGroup[] | null
  sunap: PeopleSunap
  goals: { month: string; rows: PeopleGoalRow[] }
  calendar: PeopleCalendar
  staff: PeopleStaffRow[] | null
  pt: { count: number | null; minutes: number | null } // 67: 물리치료 건수(bit sunap pt_n) · 물리치료사 근무 분
  catalog: RxLine[] // 원장님 줄 만들기 코드 찾기 목록(코드 · 이름)
}

const ONCE_MONTHS = 6
const REBOOK_DAYS = 14
const PT_JOB = '물리치료사'
const NO_LINES: DoctorLines = { fresh: [], dose: [] }

const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const inRange = (day: string, from: string, to: string) => compareYmd(day, from) >= 0 && compareYmd(day, to) <= 0
const monthsEnding = (end: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(end, i - (n - 1)))

/** 그 기간이 꼭 한 달이면 그 달('YYYY-MM') */
function wholeMonth(range: { from: string; to: string } | null): string | null {
  if (range === null) return null
  const month = monthOf(range.from)
  const whole = monthRange(month)
  return whole.from === range.from && whole.to === range.to ? month : null
}

function sunapOf(src: BoardSources): PeopleSunap {
  if (src.sunap?.groups === 'none') return { state: 'nogroups' }
  if (src.bit === null) return { state: 'none' }
  const breakdown = src.bit.sunapDoctors
  return breakdown ? { state: 'ready', rows: breakdown.rows, total: breakdown.total } : { state: 'missing' }
}

// 1회 신환(52) 최근 6달: 처방 전체 · 묶음은 달마다 저장본 months, 없으면 이 기간 합계. 코드는 날 저장 줄의 지금 셈(onceDoctorsView)
function onceOf(src: BoardSources, people: PeopleTotals | null): PeopleSlice['once'] {
  const months = monthsEnding(monthOf(src.period.range.to), ONCE_MONTHS)
  const savedOf = (month: string) => src.months[month]?.people?.once ?? null
  const pick = (month: string, list: (once: PeopleTotals['once']) => PeopleTotals['once']['all'] | undefined) =>
    [savedOf(month), people?.once ?? null].map((once) => (once === null ? undefined : list(once)?.find((row) => row.month === month))).find((row) => row !== undefined)
  const all = months.flatMap((month) => pick(month, (once) => once.all) ?? [])
  const byRx: Record<string, PeopleOnceRow[]> = {}
  const groupIds = new Set([...months.flatMap((month) => Object.keys(savedOf(month)?.rx ?? {})), ...Object.keys(people?.once.rx ?? {})])
  for (const id of groupIds) byRx[id] = months.flatMap((month) => pick(month, (once) => once.rx[id]) ?? [])

  const days = src.days ?? []
  const range = { from: monthRange(months[0]!).from, to: src.period.range.to }
  const order = src.doctors.map((doctor) => doctor.name)
  const codes = new Map<string, string>()
  for (const row of days) {
    if (!inRange(row.day, range.from, range.to)) continue
    for (const line of row.rx) if (line.newPatients > 0) codes.set(line.code.toUpperCase(), line.code)
  }
  for (const [key, code] of codes) {
    const view = onceDoctorsView(days, { kind: 'rx', code }, range, src.period.today, order)
    if (view.kind !== 'ready') continue
    byRx[`code:${key}`] = view.rows.map((row) => ({
      month: row.month,
      settled: !row.counting,
      docs: view.doctors.map((name, at) => ({ name, newPatients: row.cells[at]!.newPatients, once: row.cells[at]!.once })),
    }))
  }
  if (people === null && all.length === 0 && Object.keys(byRx).length === 0) return null
  return { months, all, byRx }
}

function groupNames(src: BoardSources): Map<string, string> {
  const names = new Map<string, string>()
  for (const group of [...src.rxGroups].sort((a, b) => a.sortOrder - b.sortOrder)) {
    if (group.codes.length === 0) continue
    const key = groupKey(group.codes, group)
    if (!names.has(key)) names.set(key, group.name)
  }
  return names
}

// 주사 셈(54 · 55): 기간 합은 이 기간 합계, 주차는 기간 끝 달 · 앞 달을 저장본 months에서(없으면 이 기간 합계)
function injOf(src: BoardSources, people: PeopleTotals | null): PeopleInjGroup[] | null {
  if (people === null) return null
  const names = groupNames(src)
  const end = monthOf(src.period.range.to)
  const recent = [addMonths(end, -1), end]
  return people.inj.map((row) => ({
    key: row.group,
    name: names.get(row.group) ?? row.group,
    sum: row.sum,
    weeks: recent.flatMap((month) => {
      const saved = src.months[month]?.people?.inj.find((item) => item.group === row.group)?.weeks.find((week) => week.month === month)
      const here = row.weeks.find((week) => week.month === month)
      const found = saved ?? here
      return found === undefined ? [] : [found]
    }),
  }))
}

function goalsOf(src: BoardSources, people: PeopleTotals | null): PeopleSlice['goals'] {
  const month = monthOf(src.period.range.to)
  const { from } = monthRange(month)
  // 그 달 합계: 저장본 m 열쇠, 없고 보는 기간이 그 달 안이면 이 기간 합계
  const docs = src.months[month]?.people?.docs ?? (compareYmd(src.period.range.from, from) >= 0 ? (people?.docs ?? null) : null)
  const rows = src.server.doctorGoals
    .filter((goal) => goal.month === month)
    .map((goal): PeopleGoalRow => {
      const doc = docs?.find((row) => row.name === goal.doctor)
      return {
        name: goal.doctor,
        goal: { visits: goal.visits, newPatients: goal.newPatients, revenue: goal.revenue },
        cur: doc === undefined ? null : { visits: doc.visits, newPatients: doc.newPatients, amount: doc.amount },
      }
    })
  return { month, rows }
}

function calendarOf(src: BoardSources): PeopleCalendar {
  const calendar = src.calendar
  if (calendar === null) return { state: 'none' }
  if (calendar.rows === 'reading' || calendar.rows === 'failed') return { state: calendar.rows }
  const rows: readonly CalCountRow[] = calendar.rows
  const { range, prev, today } = src.period
  const within = (r: { from: string; to: string }) => rows.filter((row) => inRange(row.day, r.from, r.to))
  const slots = typeof calendar.slots === 'object' ? calendar.slots : null
  // 다시 예약(62): 기간 안 예약이 대상, 기간 끝 + 14일까지의 예약을 다음 예약으로 본다(지금 rebookRates 그대로)
  const rebookOf = (r: { from: string; to: string }) => {
    if (slots === null) return null
    const end = addDays(r.to, REBOOK_DAYS)
    return rebookRates(
      slots.rows.filter((row: CalSlotRow) => inRange(row.day, r.from, end)),
      earlier(end, today),
    )
  }
  // 시행자 차례: 예약 설정 차례 → 설정에 없는(지운) 시행자 · 시행자 없음은 예약 많은 차례
  const settingsStaff = calendar.settings?.staff ?? []
  const known = new Set(settingsStaff.map((person) => person.id))
  const others = rateSummary(rows).byStaff.filter((row) => !known.has(row.id))
  const staff = [
    ...settingsStaff.map((person) => ({ id: person.id, name: person.name })),
    ...others.map((row) => ({ id: row.id, name: row.id === NO_STAFF_ID ? NO_STAFF_LABEL : row.label })),
  ]
  const months = monthsEnding(monthOf(range.to), 12)
  const next = addDays(range.to, 1)
  return {
    state: 'ready',
    staff,
    rates: rateSummary(within(range)),
    prevRates: prev === null ? null : rateSummary(within(prev)),
    rebook: rebookOf(range),
    prevRebook: prev === null ? null : rebookOf(prev),
    trend: {
      months,
      rows: staff.map(({ id, name }) => ({
        id,
        name,
        values: monthTrend(
          rows.filter((row) => (row.staffId ?? NO_STAFF_ID) === id),
          months,
        ).map((m) => m.total),
      })),
    },
    // 빈자리(64): 지금 셈의 '오늘 앞 56일'을 기간 끝 다음 날(오늘보다 늦으면 오늘) 앞 56일로
    occupancy:
      slots === null || calendar.settings === undefined
        ? null
        : occupancy({ rows: slots.rows, offs: slots.offs, settings: calendar.settings, today: earlier(next, today), staffId: null }),
  }
}

function staffOf(src: BoardSources, people: PeopleTotals | null): PeopleStaffRow[] | null {
  if (people === null) return null
  const calendar = src.calendar
  const names = new Map<string, string>()
  if (calendar !== null && Array.isArray(calendar.rows)) {
    for (const row of calendar.rows as readonly CalCountRow[]) if (row.staffId !== null && row.staffName) names.set(row.staffId, row.staffName)
  }
  for (const person of calendar?.settings?.staff ?? []) names.set(person.id, person.name)
  const prevMonth = addMonths(monthOf(src.period.range.from), -1)
  const before = src.months[prevMonth]?.people?.staff ?? null
  return people.staff.map((row) => ({
    id: row.staff,
    name: names.get(row.staff) ?? '이름 없는 시행자',
    n: row.n,
    amount: row.amount,
    groups: row.groups,
    prevAmount: before?.find((item) => item.staff === row.staff)?.amount ?? null,
  }))
}

// 물리치료사 근무 분(67): 기간 첫날 ~ 기간 끝(오늘 앞까지), 근무표 물리치료사마다 그날 근무 − 점심. 하루 휴가는 0, 반차는 반
function ptMinutes(schedule: WorkSchedule | null, range: { from: string; to: string }, today: string): number | null {
  if (schedule === null) return null
  const to = earlier(range.to, addDays(today, -1))
  if (compareYmd(range.from, to) > 0) return 0
  const days = eachDay({ from: range.from, to })
  let minutes = 0
  for (const member of schedule.members) {
    if (member.job !== PT_JOB) continue
    for (const day of days) {
      const shift = shiftOn({ member, plans: schedule.plans, changes: schedule.changes, day })
      if (shift === null) continue
      const lunch = shift.lunchFrom !== null && shift.lunchTo !== null ? shift.lunchTo - shift.lunchFrom : 0
      const work = Math.max(0, shift.end - shift.start - lunch)
      const leaves = schedule.leaves.filter((item) => item.staffId === member.id && item.day === day)
      if (leaves.some((item) => item.kind !== 'half' && item.part === null)) continue
      minutes += leaves.length > 0 ? Math.trunc(work / 2) : work
    }
  }
  return minutes
}

function singleOf(src: BoardSources, people: PeopleTotals | null): boolean {
  if (src.bit !== null) return src.bit.doctors.kind === 'single'
  if (src.doctorRx?.kind === 'one') return true
  if (people === null || people.docs.length === 0) return false
  return people.docs.filter((doc) => doc.name !== '진료의 미지정').length <= 1
}

export function collectPeople(src: BoardSources): PeopleSlice {
  const people = src.totals?.people ?? null
  const prevMonth = wholeMonth(src.period.prev)
  const doctors = src.bit?.doctors
  return {
    single: singleOf(src, people),
    doctors: doctors?.kind === 'table' ? doctors : null,
    byRx: people?.rx ?? {},
    docs: people?.docs ?? null,
    prevDocs: prevMonth === null ? null : (src.months[prevMonth]?.people?.docs ?? null),
    nonPay: people !== null && people.docs.some((doc) => doc.nonPay !== null),
    long: people?.long ?? null,
    hours: people?.hours ?? null,
    once: onceOf(src, people),
    doctorRx: src.doctorRx?.kind === 'ready' ? { view: src.doctorRx, lines: src.lines ?? NO_LINES } : null,
    inj: injOf(src, people),
    sunap: sunapOf(src),
    goals: goalsOf(src, people),
    calendar: calendarOf(src),
    staff: staffOf(src, people),
    pt: { count: src.bit?.sunap?.pt_n ?? null, minutes: ptMinutes(src.schedule, src.period.range, src.period.today) },
    catalog: rxCatalog(src.days ?? [], [], (line) => validateRxPick(line) !== null),
  }
}
