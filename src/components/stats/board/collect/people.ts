import { onceDoctorsView } from '@/components/stats/onceDoctorsView'
import { rxCatalog } from '@/components/stats/rxPickView'
import { groupKey } from '@/components/stats/treatmentView'
import type { RxLine } from '@/components/stats/view'
import type { PeopleTotals } from '@/lib/analytics/board'
import type { PeopleDocTotal, PeopleRxDoc } from '@/lib/analytics/board/people'
import { addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { validateRxPick } from '@/lib/payload/validate'
import type { InjWeekMonth } from '@/types/injWeek'
import type { DoctorLines, DoctorRxView, DoctorTable } from '@/types/stats'
import type { DoctorRates, SunapRates } from '@/types/sunap'
import type { BoardSources } from './index'

// 원장님 탭 모으기(spec stats-board REQ-10015 · REQ-10032, design.md §2 · §17). 화면 자료 → 카드 모델이 읽는 합계 조각.
// 원장님 표(50 · 24)는 저장본 bit doctors(TASK-3이 고친 doctorStats), Block·물리치료(51)는 bit sunapDoctors, 53a~53d는 doctorRx(저장본 rx 칸),
// 새 합계(처방별 원장님 · 진료일 · 비급여 · 시간대 · 오래 다니는 환자 · 1회 신환 · 주사)는 Worker 합계(totals.people · months)다.
// 치료사 카드(61~67)는 뺐다(REQ-10032): 예약 · 시행자 · 근무표 칸은 모으지 않는다(Worker 시행자 합계 · 저장본 검사는 그대로, AC-10032.4).
// 받는 HTML이 그대로 담으므로 합계만이다: 원장님 이름, 묶음 열쇠, 코드, 'YYYY-MM' 달, 숫자(차트번호 · 환자별 날짜 줄 없음)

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
  catalog: RxLine[] // 원장님 줄 만들기 코드 찾기 목록(코드 · 이름)
}

const ONCE_MONTHS = 6
const NO_LINES: DoctorLines = { fresh: [], dose: [] }

const inRange = (day: string, from: string, to: string) => compareYmd(day, from) >= 0 && compareYmd(day, to) <= 0
const monthsEnding = (end: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(end, i - (n - 1)))

/** 그 기간이 꼭 한 달이면 그 달('YYYY-MM') */
function wholeMonth(range: { from: string; to: string } | null): string | null {
  if (range === null) return null
  const month = monthOf(range.from)
  const whole = monthRange(month)
  return whole.from === range.from && whole.to === range.to ? month : null
}

// 51 수납일지 Block 전환 수: 원장님 한 분 병원은 병원 전체(bit.sunap) 하나 — 원장님 줄 없이(stats-restore AC-17706.3, design.md §6)
function sunapOf(src: BoardSources, single: boolean): PeopleSunap {
  if (src.sunap?.groups === 'none') return { state: 'nogroups' }
  if (src.bit === null) return { state: 'none' }
  if (single) return src.bit.sunap ? { state: 'ready', rows: [], total: src.bit.sunap } : { state: 'missing' }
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
  const single = singleOf(src, people)
  return {
    single,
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
    sunap: sunapOf(src, single),
    goals: goalsOf(src, people),
    catalog: rxCatalog(src.days ?? [], [], (line) => validateRxPick(line) !== null),
  }
}
