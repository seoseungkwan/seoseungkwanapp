import { collectAll, type BoardData, type BoardSources } from '@/components/stats/board/collect'
import { cardModel } from '@/components/stats/board/models'
import { boardPeriod, monthPeriodKey, statsChoiceOf, wantOf, type PeriodPick } from '@/components/stats/board/periods'
import { itemById } from '@/components/stats/board/registry'
import { boardSources, spanOf, staffMonths, withYtd, ytdOf, ytdSpan } from '@/components/stats/board/sources'
import { composeSnapshot } from '@/components/stats/snapshot/compose'
import { boardRow, keyRows, snapshotSig, wideRow } from '@/components/stats/snapshot/forSave'
import { snapshotJobs } from '@/components/stats/snapshot/spans'
import { sunapSpan } from '@/components/stats/sunapView'
import { groupDefs } from '@/components/stats/treatmentView'
import { wideSpan } from '@/components/stats/useWideDays'
import { rangeOf, readSpan } from '@/components/stats/view'
import type { BoardTotals } from '@/lib/analytics/board'
import { addDays, addMonths, compareYmd, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import { toUisDayPayload } from '@/lib/payload/uisarang'
import { revenueDayValues } from '@/lib/revenue/summary'
import { dayRead, monthRead } from '@/lib/snapshot/keys'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import type { CalCountRow } from '@/types/calendar'
import type { DayHours } from '@/types/clinicProfile'
import type { DateRange } from '@/types/dates'
import { NO_GOAL, type Goal } from '@/types/goals'
import type { InvItem } from '@/types/inventory'
import type { DayPayload } from '@/types/payload'
import type { RevenueCodeTotal, RevenueDayCodeRow, RevenueMonthCode, SavedRevenueDay } from '@/types/revenue'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { SavedSnapshotRow } from '@/types/snapshot'
import { DEFAULT_PAY_ITEMS, type DayChange, type Leave, type PayLine, type PayMonth, type StaffMember, type WeekPlan } from '@/types/staff'
import type { DoctorLines } from '@/types/stats'
import type { UisPeriodRow, UisRxPayload } from '@/types/uisarang'
import type { UisCaps } from '@/types/uisMerge'
import type { BoardCtx, BoardTabId, CardModel, DoctorGoal, ItemId, Viz } from '@/types/statsBoard'
import { SUNAP_TOTAL_KEYS, type SunapTotals } from '@/types/sunap'
import { boardJob } from '@/workers/stats/board'
import { loadJob, sectionsJob, splitJob } from '@/workers/stats/jobs'
import { toBoardAppts, type BoardApptSource } from '@/workers/statsClient'
import { compareRange, type AnySpan } from './period'
import { comparePlan, stepsOf, type ReadStep } from './plan'
import { compareReady, type CompareParts } from './source'
import type { CompareHospital, HospitalState } from './types'

// 의원 비교 시험 자료(spec compare-all TASK-8, 뒤 TASK도 함께 쓴다): 지어낸 의원 넷과 그 의원의 서버 줄.
// 의원 이름 · 원장님 · 환자 · 숫자는 모두 지어낸 값이다. 접수 줄을 지어내 진짜 Worker 일(loadJob · sectionsJob · splitJob · boardJob)로 저장본을 만들고,
// serve가 읽기 하나의 답(SQL이 주는 줄 모양)을, tabBoard가 같은 줄로 통계 탭이 그리는 자료를 준다.
// 통계 탭과 다른 카드는 TAB_EXCEPTIONS 여덟뿐이다(requirements.md AC-12506.1 — 여기서 늘리지 않는다)

export const TEST_TODAY = '2026-12-12'
/** 지어낸 자료의 첫날(저장본이 읽는 2025-01-01보다 앞 — 옛 달의 작년 같은 달이 있게) */
const FIRST_DAY = '2024-10-01'
const APPTS_FROM = '2025-01-01'
const YESTERDAY = addDays(TEST_TODAY, -1)
const LATE_DAY = '2026-12-08'

// ── 표(서버에 저장된 줄) ─────────────────────────────────────

export type FakeAppt = BoardApptSource & Pick<CalCountRow, 'staffName' | 'kindName'>
export type FakeSunapDay = { day: string; closedAt: string; late: boolean; totals: SunapTotals }
export type FakeClinic = {
  hospital: CompareHospital
  emr: 'bit' | 'uisarang'
  days: DayPayload[]
  sales: SavedRevenueDay[]
  dayCodes: RevenueDayCodeRow[]
  monthCodes: RevenueMonthCode[]
  groups: StatsRxGroup[]
  hours: DayHours[]
  goals: ({ month: string } & Goal)[]
  groupGoals: { grp: string; weekly: number }[]
  doctorGoals: DoctorGoal[]
  adCosts: { month: string; amount: number }[]
  picks: { code: string; name: string }[]
  appts: FakeAppt[]
  sunapGroups: { block: string | null; pt: string | null }
  sunapDays: FakeSunapDay[]
  members: StaffMember[]
  plans: WeekPlan[]
  changes: DayChange[]
  leaves: Leave[]
  payLines: PayLine[]
  payMonths: PayMonth[]
  items: InvItem[]
  /** 저장본 줄 통째(자르지 않은 몸) */
  snapshots: SavedSnapshotRow[]
  /** 의사랑 처방량(uis_periods의 rx 줄). 비트 의원은 없다 */
  periods?: Pick<UisPeriodRow<UisRxPayload>, 'from' | 'to' | 'payload'>[]
}

// ── 지어낸 접수 줄 ───────────────────────────────────────────

type Person = { chart: string; birth: string | null; area: string | null; sex: 'M' | 'F' | null; doc: number; ins: string; last: string }
type Visit = {
  chart: string
  day: string
  time: string
  stay: number | null
  ins: string
  doc: string
  codes: string[]
  pay: number
  nonPay: number
  fresh: boolean
  again90: boolean
}

/** 정해진 차례의 수(같은 씨앗이면 늘 같은 값) */
function seeded(seed: number): () => number {
  let x = seed
  return () => {
    x = (x * 48_271) % 2_147_483_647
    return x / 2_147_483_647
  }
}
const compact = (day: string) => day.replaceAll('-', '')
const codeKey = (code: string) => code.toUpperCase()
const pad = (n: number, size: number) => String(n).padStart(size, '0')
const byFirst = ([a]: [string, unknown], [b]: [string, unknown]) => (a < b ? -1 : a > b ? 1 : 0)

function groupBy<T>(rows: readonly T[], key: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const row of rows) {
    const list = groups.get(key(row))
    if (list === undefined) groups.set(key(row), [row])
    else list.push(row)
  }
  return groups
}

const DOCTORS = [
  { code: 'DA', name: '나래봄' },
  { code: 'DB', name: '도담결' },
  { code: 'DC', name: '마루솔' },
]
const CODES: Record<string, { name: string; price: number }> = {
  PT010: { name: '물리치료 기본', price: 9_000 },
  PT020: { name: '물리치료 추가', price: 12_000 },
  MT200: { name: '도수치료 30분', price: 80_000 },
  MT210: { name: '도수치료 20분', price: 60_000 },
  INJ10: { name: '관절 주사', price: 35_000 },
  INJ20: { name: '근육 주사', price: 22_000 },
  EW300: { name: '체외충격파', price: 50_000 },
  XR100: { name: '엑스레이', price: 15_000 },
  '645300120': { name: '주사약 가', price: 4_000 },
  OLD01: { name: '옛 처치', price: 7_000 },
}
/** 가끔 나오는 처방 스물여덟(처방 줄이 서른을 넘어 저장본 합계가 자르는 경우까지 견주게) */
const RARE = Array.from({ length: 28 }, (_, i) => `ETC${pad(i + 1, 2)}`)
for (const [i, code] of RARE.entries()) CODES[code] = { name: `드문 처방 ${i + 1}`, price: 1_000 + i * 100 }
const NONCOVERED = ['MT200', 'MT210', 'EW300']
const CODE_SETS = [['PT010', 'MT200'], ['PT020', 'INJ10', '645300120'], ['PT010'], ['MT210'], ['EW300', 'PT020'], ['XR100', 'INJ20'], ['INJ10', 'MT200'], []]
const BIRTHS = ['1999-03-02', '1988-07-15', '1980-01-20', '1971-11-30', '1962-05-05', '1948-09-09', '2012-04-18']
const AREAS = ['경기 가나시 중앙동 1-2', '경기 가나시 남산동 3', '경기 다라시 강변동 5', null]
const INS = ['건강보험', '건강보험', '자동차보험', '의료급여 1종', '건강보험']
const DX = ['M5450', 'M1711', 'M7500', 'S1340', 'M7660']
/** 이 날까지는 도수치료 코드가 소문자로 적혀 있다(코드는 대문자로 맞춰 이어야 같은 처방) */
const SMALL_UNTIL = '2026-10-31'

export const TEST_GROUPS: readonly StatsRxGroup[] = [
  { id: 'g-pt', name: '물리치료', codes: ['PT010', 'PT020'], out: [], cond: [], sortOrder: 1 },
  { id: 'g-mt', name: '도수치료', codes: ['MT200', 'MT210'], out: ['EW300'], cond: [], sortOrder: 2 },
  { id: 'g-inj', name: '주사', codes: ['INJ10', 'INJ20'], out: [], cond: [{ code: 'INJ20', unless: ['MT200'] }], sortOrder: 3 },
  { id: 'g-ew', name: '충격파', codes: ['EW300'], out: [], cond: [], sortOrder: 4 },
]
const LINES: DoctorLines = { fresh: [{ name: '도수 함께', codes: ['MT200', 'MT210'] }], dose: [{ name: '주사 양', codes: ['INJ10'] }] }
const STAY = { view: [], skip: ['PT020'] }

const closedDay = (day: string) => weekdayOf(day) === 7 || HOLIDAYS.includes(day)
const priceOf = (codes: readonly string[]) => codes.reduce((sum, code) => sum + CODES[codeKey(code)]!.price, 0)

/** 진료한 날마다 너덧 명. docs = 원장님 수, last = 자료 끝 날 */
function visitsOf(seed: number, docs: number, last: string): { people: Person[]; visits: Visit[] } {
  const next = seeded(seed)
  const upTo = (n: number) => Math.floor(next() * n)
  const pick = <T>(list: readonly T[]): T => list[upTo(list.length)]!
  const people: Person[] = []
  const visits: Visit[] = []
  for (const day of eachDay({ from: FIRST_DAY, to: last })) {
    if (closedDay(day)) continue
    const weekday = weekdayOf(day)
    const count = (weekday === 1 ? 5 : weekday === 6 ? 3 : 4) + upTo(2)
    const seen = new Set<string>()
    for (let i = 0; i < count; i++) {
      const fresh = people.length < 8 || next() < 0.27
      if (fresh) {
        const sex = next()
        people.push({ chart: `T${pad(people.length + 1, 5)}`, birth: next() < 0.06 ? null : pick(BIRTHS), area: pick(AREAS), sex: sex < 0.05 ? null : sex < 0.6 ? 'F' : 'M', doc: upTo(docs), ins: pick(INS), last: day })
      }
      // 다시 온 환자는 거의 요즘 서른 명 가운데, 가끔은 아주 오래 안 온 환자
      const back = next() < 0.12 ? upTo(people.length) : people.length - 1 - upTo(Math.min(30, people.length))
      const who = fresh ? people[people.length - 1]! : people[back]!
      if (seen.has(who.chart)) continue
      seen.add(who.chart)
      const codes = [...pick(CODE_SETS), ...(next() < 0.3 ? [pick(RARE)] : []), ...(day < '2025-06-01' && next() < 0.05 ? ['OLD01'] : [])].map((code) => (day <= SMALL_UNTIL && code.startsWith('MT') ? code.toLowerCase() : code))
      const minute = 540 + upTo(weekday === 6 ? 24 : 54) * 10
      visits.push({
        chart: who.chart,
        day,
        time: `${pad(Math.floor(minute / 60), 2)}${pad(minute % 60, 2)}`,
        stay: next() < 0.08 ? null : 12 + upTo(90),
        ins: who.ins,
        doc: DOCTORS[next() < 0.85 ? who.doc : upTo(docs)]!.code,
        codes,
        pay: 14_000 + priceOf(codes),
        nonPay: priceOf(codes.filter((code) => NONCOVERED.includes(codeKey(code)))),
        fresh,
        again90: !fresh && day > addDays(who.last, 90) && next() < 0.8,
      })
      who.last = day
    }
  }
  return { people, visits }
}

/** 도우미 stats.rows v8 답 글(접수 · 처방 · 금액 · 양 · 성별 · 상병 · 비급여 · 머문 시간) */
function helperText(people: readonly Person[], all: readonly Visit[], { from, to }: DateRange): string {
  const firstOf = new Map<string, string>()
  for (const line of all) if (!firstOf.has(line.chart)) firstOf.set(line.chart, compact(line.day))
  const visits = all.filter((line) => line.day >= from && line.day <= to)
  const charts = new Set(visits.map((line) => line.chart))
  const here = people.filter((one) => charts.has(one.chart))
  const missing = (period: string) => ({ ok: false, period, reason: '시험' })
  const month = monthOf(to)
  return JSON.stringify({
    v: 8,
    from,
    to,
    summary: { visits: visits.length, patients: charts.size, newPatients: visits.filter((line) => line.fresh).length, noChart: 0, duplicate: 0, noFirst: 0 },
    days: [...groupBy(visits, (line) => line.day)].map(([day, list]) => [compact(day), list.length, list.length, list.filter((line) => line.fresh).length]),
    patientDays: visits.map((line) => [line.chart, compact(line.day), 1, firstOf.get(line.chart)!, line.again90 ? 1 : 0, line.fresh ? 1 : 0]),
    codes: [...new Set(visits.flatMap((line) => line.codes))].sort().map((code) => [code, CODES[codeKey(code)]!.name]),
    rows: visits.flatMap((line) => line.codes.map((code) => [line.chart, compact(line.day), code, firstOf.get(line.chart)!])),
    report: { daily: [missing(to), missing(addDays(to, -1))], monthly: [missing(month), missing(addMonths(month, -1))] },
    visits: visits.map((line) => [line.chart, compact(line.day), line.time, line.ins, line.doc]),
    people: here.map((one) => [one.chart, one.birth === null ? null : compact(one.birth), one.area]),
    doctors: DOCTORS.map(({ code, name }) => [code, name]),
    doctorDays: [...groupBy(visits, (line) => `${compact(line.day)}|${line.doc}`)].map(([key, list]) => [...key.split('|'), list.reduce((sum, line) => sum + line.pay, 0)]),
    pays: visits.map((line) => [line.chart, compact(line.day), line.pay]),
    doses: visits.flatMap((line) => line.codes.map((code) => [line.chart, compact(line.day), code, codeKey(code) === 'INJ10' ? 2 : 1])),
    sexes: here.map((one) => [one.chart, one.sex]),
    dx: visits.map((line, i) => [line.chart, compact(line.day), DX[(Number(line.chart.slice(1)) + (i % 5 === 0 ? 1 : 0)) % DX.length]!, 1]),
    nonPays: visits.filter((line) => line.nonPay > 0).map((line) => [line.chart, compact(line.day), line.nonPay]),
    stays: visits.map((line) => [line.chart, compact(line.day), line.time, line.stay]),
  })
}

// ── 접수 줄 → 저장된 줄 ──────────────────────────────────────

const ZERO_SALE = { visits: 0, newPatients: 0, returnVisits: 0, total: 0, insurer: 0, noncovered: 0, copay: 0, otherTotal: 0, cash: 0, card: 0, transfer: 0, receivableIn: 0 }
const NO_SPLIT = { insurer: null, noncovered: null, copay: null, otherTotal: null }
/** 확인 필요로 저장된 날(참고 금액만) · 나눔을 못 한 날 */
const ROUGH_DAY = '2026-11-19'
const NO_SPLIT_DAY = '2026-10-21'

function salesOf(visits: readonly Visit[], last: string): Pick<FakeClinic, 'sales' | 'dayCodes' | 'monthCodes'> {
  const byDay = groupBy(visits, (line) => line.day)
  const sales = eachDay({ from: FIRST_DAY, to: last }).map((date, i): SavedRevenueDay => {
    const lines = byDay.get(date) ?? []
    const base = { date, unconfirmed: false, splitUnconfirmed: false, roughTotal: null, dayCodes: true }
    if (lines.length === 0) return { ...base, ...ZERO_SALE }
    const otherTotal = i % 17 === 0 ? 3_000 : 0
    const noncovered = lines.reduce((sum, line) => sum + line.nonPay, 0)
    const covered = lines.reduce((sum, line) => sum + line.pay, 0) - noncovered
    const insurer = Math.floor(covered * 0.7)
    const copay = covered - insurer
    const total = covered + noncovered + otherTotal
    const card = Math.floor((copay + noncovered) * 0.8)
    const transfer = i % 5 === 0 ? 2_000 : 0
    const fresh = lines.filter((line) => line.fresh).length
    const counts = { visits: lines.length, newPatients: fresh, returnVisits: lines.length - fresh }
    if (date === ROUGH_DAY) return { ...base, ...counts, ...NO_SPLIT, total: null, cash: null, card: null, transfer: null, receivableIn: null, unconfirmed: true, roughTotal: total }
    const row = { ...base, ...counts, total, insurer, noncovered, copay, otherTotal, cash: Math.max(0, copay + noncovered - card - transfer), card, transfer, receivableIn: i % 9 === 0 ? 5_000 : 0 }
    return date === NO_SPLIT_DAY ? { ...row, ...NO_SPLIT, splitUnconfirmed: true } : row
  })
  // 값은 2026년 3월에 천 원 오른다(한 건 값 흐름 카드). 금액을 모르는 줄도 하나 있다
  const dayCodes = [...byDay].flatMap(([day, lines]) =>
    [...groupBy(lines.flatMap((line) => line.codes.map(codeKey)), (code) => code)]
      .sort(byFirst)
      .map(([code, { length: count }]): RevenueDayCodeRow => [day, code, count, day === '2026-11-20' && code === 'PT010' ? null : count * (CODES[code]!.price + (day >= '2026-03-01' ? 1_000 : 0))]),
  )
  const monthCodes = [...groupBy(dayCodes, ([day, code]) => `${monthOf(day)}|${code}`)].sort(byFirst).map(([key, rows]): RevenueMonthCode => {
    const [month, code] = key.split('|') as [string, string]
    return { month, code, name: CODES[code]!.name, count: rows.reduce((sum, row) => sum + row[2], 0), amount: rows.reduce((sum, row) => sum + (row[3] ?? 0), 0) }
  })
  return { sales, dayCodes, monthCodes }
}

const KINDS = [
  { id: 'k-visit', name: '진료' },
  { id: 'k-mt', name: '도수' },
  { id: 'k-inj', name: '주사' },
] as const

function apptsOf(visits: readonly Visit[], seed: number): FakeAppt[] {
  const next = seeded(seed + 7)
  const stateOf = (roll: number): Pick<FakeAppt, 'status' | 'auto'> => {
    if (roll < 0.07) return { status: 'cancel', auto: null }
    if (roll < 0.13) return { status: 'noshow', auto: null }
    if (roll < 0.17) return { status: 'auto', auto: 'noshow' }
    return roll < 0.4 ? { status: 'came', auto: null } : { status: 'auto', auto: 'came' }
  }
  return visits
    .filter((line) => line.day >= APPTS_FROM && next() < 0.7)
    .map((line): FakeAppt => {
      const roll = next()
      const kind = roll < 0.6 ? KINDS[0] : roll < 0.9 ? KINDS[1] : KINDS[2]
      return {
        chart: next() < 0.95 ? line.chart : null,
        day: line.day,
        staffId: 's1',
        staffName: '가시행',
        kindId: kind.id,
        kindName: kind.name,
        ...stateOf(next()),
        origDay: next() < 0.1 ? addDays(line.day, -2) : null,
        gMoved: false,
        createdAt: `${addDays(line.day, -Math.floor(next() * 12))}T03:00:00.000Z`,
      }
    })
}

function sunapDaysOf(visits: readonly Visit[]): FakeSunapDay[] {
  const none = Object.fromEntries(SUNAP_TOTAL_KEYS.map((key) => [key, 0])) as SunapTotals
  return [...groupBy(visits.filter((line) => line.day >= '2025-06-01'), (line) => line.day)].flatMap(([day, lines], i): FakeSunapDay[] => {
    if (i % 9 === 4) return [] // 마감하지 않은 날
    const first = lines.filter((line) => line.fresh).length
    const d90 = lines.filter((line) => line.again90).length
    return [{ day, closedAt: `${day}T10:00:00.000Z`, late: i % 11 === 0, totals: { ...none, visits: lines.length, first_n: first, d90_n: d90, ret_n: lines.length - first - d90, rsv_first: Math.ceil(first / 2), rsv_d90: d90 } }]
  })
}

const HOURS: DayHours[] = [
  { open: 540, close: 1110, lunchFrom: 780, lunchTo: 840 },
  { open: 540, close: 1110, lunchFrom: 780, lunchTo: 840 },
  { open: 540, close: 780, lunchFrom: null, lunchTo: null },
  { open: 540, close: 1110, lunchFrom: 780, lunchTo: 840 },
  { open: 540, close: 1110, lunchFrom: 780, lunchTo: 840 },
  { open: 540, close: 780, lunchFrom: null, lunchTo: null },
  null,
]
const FULL = { start: 540, end: 1080, lunchFrom: 780, lunchTo: 840 }
const HALF = { start: 540, end: 780, lunchFrom: null, lunchTo: null }

/** 직원 · 급여 · 근무표 · 재고(통계 탭 길에는 이름 · 병원 부담분 · 반차 · 숨긴 물품까지 있다 — 비교 길에는 안 온다) */
function ownTables(): Pick<FakeClinic, 'members' | 'plans' | 'changes' | 'leaves' | 'payLines' | 'payMonths' | 'items'> {
  const member = (id: string, name: string, job: StaffMember['job'], hiredOn: string): StaffMember => ({
    id,
    name,
    job,
    jobOther: null,
    employment: 'regular',
    weeklyHours: 40,
    hiredOn,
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
    registeredOn: hiredOn,
  })
  const item = (id: string, bitCode: string | null, unitPrice: number | null, hidden = false): InvItem => ({
    id,
    categoryId: 'c1',
    name: `물품 ${id}`,
    unit: '개',
    minQty: null,
    qty: 10,
    lastCountQty: null,
    lastCountedAt: null,
    expiry: null,
    vendor: null,
    unitPrice,
    bitCode,
    sortOrder: 0,
    hidden,
    orderedAt: null,
  })
  const members = [member('p1', '직원하나', '물리치료사', '2023-03-01'), member('p2', '직원둘', '간호조무사', '2024-01-02'), member('p3', '직원셋', '원무', '2026-11-10')]
  const months = Array.from({ length: 26 }, (_, i) => addMonths('2024-10', i)) // 2024-10 ~ 2026-11
  return {
    members,
    plans: members.map((one): WeekPlan => ({ id: `w-${one.id}`, staffId: one.id, from: one.hiredOn, week: [FULL, FULL, HALF, FULL, FULL, HALF, null], sat: one.id === 'p2' ? '1-3' : 'every' })),
    changes: [
      { staffId: 'p1', day: '2026-11-18', shift: null, memo: '시험' },
      { staffId: 'p2', day: '2026-11-19', shift: HALF, memo: null },
    ],
    leaves: [
      { id: 'l1', groupId: 'l1', staffId: 'p2', day: '2026-11-20', kind: 'annual', part: null, paid: true, memo: null },
      { id: 'l2', groupId: 'l2', staffId: 'p1', day: '2026-11-24', kind: 'half', part: 'am', paid: true, memo: null },
    ],
    payLines: months.flatMap((month) =>
      members
        .filter((one) => one.hiredOn <= monthRange(month).to)
        .map((one, i): PayLine => ({ id: `${month}-${one.id}`, month, staffId: one.id, amounts: { base: 900_000 + i * 50_000, meal: 100_000 }, incentives: [], adjust: i === 0 ? -10_000 : 0, adjustReason: null, adjustMemo: null })),
    ),
    payMonths: months.map((month): PayMonth => ({ month, employerCost: 150_000, costSavedOn: null, copiedOn: null })),
    items: [item('i1', 'inj10', 3_500), item('i2', 'EW300', 800), item('i3', 'PT010', null), item('i4', 'MT200', 900, true), item('i5', null, 100)],
  }
}

/** 저장된 날 줄과 저장본: 통계 탭이 저장하는 그대로 — 달마다 일 · 매일 일을 자료 끝 다음 날(savedOn)에 한 번 */
function savedOf(people: readonly Person[], visits: readonly Visit[], appts: readonly FakeAppt[], savedOn: string): Pick<FakeClinic, 'days' | 'snapshots'> {
  const defs = groupDefs(TEST_GROUPS)
  const defOf = (id: string) => groupDefs(TEST_GROUPS.filter((group) => group.id === id))[0]!
  const sunap = { block: defOf('g-inj'), pt: defOf('g-pt') }
  const sig = snapshotSig(defs, sunap, LINES, { ...STAY, on: true })
  const boardAppts = toBoardAppts(appts)
  const load = (read: DateRange) => loadJob(helperText(people, visits, read), { ...read, today: savedOn, closeToday: false, groups: defs, sunap, monthOnce: { picks: null } })
  const days = new Map<string, DayPayload>()
  const keep = (rows: readonly DayPayload[] | null) => {
    for (const row of rows ?? []) days.set(row.day, row)
  }
  const snapshots: SavedSnapshotRow[] = []
  keep(load({ from: FIRST_DAY, to: '2024-12-31' }).view.days)
  for (const kind of ['month', 'day'] as const) {
    const read = kind === 'month' ? monthRead(savedOn) : dayRead(savedOn)
    const { view, memory, bit } = load(read)
    keep(view.days)
    for (const job of snapshotJobs(savedOn, kind)) {
      const { from, to, prevFrom, prevTo } = job.span
      const previous = prevFrom === null || prevTo === null ? null : { from: prevFrom, to: prevTo }
      const sections = sectionsJob(bit, { from, to, previous, sunap, lines: LINES })
      const own = boardAppts.filter((appt) => appt.day >= (prevFrom ?? from) && appt.day <= to)
      const rows = [
        ...keyRows({ job, asOf: read.to, sig, sections, split: splitJob(memory, { from, to }), checks: view.checks, lines: LINES }),
        boardRow({ job, asOf: read.to, sig, totals: boardJob(bit, { from, to, previous, today: savedOn, appts: own, stay: STAY }) }),
        job.key === 'q12m' ? wideRow({ read, sig, sections }) : null,
      ]
      for (const row of rows) if (row !== null) snapshots.push({ ...row, updatedAt: `${savedOn}T00:10:00.000Z` })
    }
  }
  return { days: [...days.values()].sort((a, b) => compareYmd(a.day, b.day)), snapshots }
}

function bitClinic(a: { hospital: CompareHospital; docs: number; seed: number; last: string }): FakeClinic {
  const { people, visits } = visitsOf(a.seed, a.docs, a.last)
  const appts = apptsOf(visits, a.seed)
  const [pt, mt] = groupDefs(TEST_GROUPS)
  return {
    hospital: a.hospital,
    emr: 'bit',
    ...savedOf(people, visits, appts, addDays(a.last, 1)),
    ...salesOf(visits, a.last),
    ...ownTables(),
    groups: [...TEST_GROUPS],
    hours: HOURS,
    goals: ['2026-10', '2026-11', '2026-12'].map((month, i) => ({ month, visits: 100 + i, newPatients: 30 + i, revenue: 9_000_000 + i * 100_000 })),
    groupGoals: [{ grp: pt!.id, weekly: 12 }, { grp: mt!.id, weekly: 8 }],
    doctorGoals: ['2025-10', '2026-10', '2026-11', '2026-12'].flatMap((month) =>
      DOCTORS.slice(0, a.docs).map((doc, i): DoctorGoal => ({ month, doctor: doc.name, visits: 40 + i, newPatients: 12, revenue: i === 1 ? null : 3_000_000 })),
    ),
    adCosts: ['2026-08', '2026-09', '2026-10', '2026-11'].map((month, i) => ({ month, amount: 300_000 + i * 50_000 })),
    picks: [{ code: 'inj10', name: '관절 주사' }, { code: 'EW300', name: '체외충격파' }],
    appts,
    sunapGroups: { block: 'g-inj', pt: 'g-pt' },
    sunapDays: sunapDaysOf(visits),
  }
}

/** 의사랑 의원: 처방 줄 · 묶음 · 수납일지 · 저장본이 없고 날 숫자 · 매출 · 예약 · 목표 · 광고비 · 직원은 있다 */
function uisClinic(): FakeClinic {
  const { visits } = visitsOf(905, 1, YESTERDAY)
  return {
    hospital: { id: 'h-uis', name: '지어낸 다온의원', own: false, region: '경남' },
    emr: 'uisarang',
    days: [...groupBy(visits, (line) => line.day)].map(([day, lines]) => toUisDayPayload({ day, patients: lines.length, newPatients: lines.filter((line) => line.fresh).length })),
    sales: salesOf(visits, YESTERDAY).sales.map((row) => ({ ...row, newPatients: null, returnVisits: null, roughTotal: null, dayCodes: false })),
    ...ownTables(),
    items: [],
    dayCodes: [],
    monthCodes: [],
    groups: [],
    hours: HOURS,
    goals: ['2026-11', '2026-12'].map((month) => ({ month, visits: 90, newPatients: 25, revenue: 8_000_000 })),
    groupGoals: [],
    doctorGoals: [],
    adCosts: ['2026-10', '2026-11'].map((month) => ({ month, amount: 200_000 })),
    picks: [],
    appts: apptsOf(visits, 905),
    sunapGroups: { block: null, pt: null },
    sunapDays: [],
    snapshots: [],
  }
}

const MAKERS = {
  /** 비트 · 원장님 셋 */
  many: () => bitClinic({ hospital: { id: 'h-many', name: '지어낸 가온의원', own: true, region: '부산' }, docs: 3, seed: 101, last: YESTERDAY }),
  /** 비트 · 원장님 한 분 */
  single: () => bitClinic({ hospital: { id: 'h-single', name: '지어낸 나루의원', own: false, region: '부산' }, docs: 1, seed: 202, last: YESTERDAY }),
  uis: uisClinic,
  /** 비트 · 12월 8일까지만 저장(센 기간도 저장한 때 것 — 최근 30일이 11/9 ~ 12/8) */
  late: () => bitClinic({ hospital: { id: 'h-late', name: '지어낸 라온의원', own: false, region: '경남' }, docs: 2, seed: 303, last: LATE_DAY }),
}
export type ClinicName = keyof typeof MAKERS
export const CLINIC_NAMES = Object.keys(MAKERS) as ClinicName[]

const made = new Map<ClinicName, FakeClinic>()
/** 지어낸 의원(처음 부를 때 한 번 만든다 — 바꿔 쓸 때는 펼쳐서 새로) */
export function testClinic(name: ClinicName): FakeClinic {
  const clinic = made.get(name) ?? MAKERS[name]()
  made.set(name, clinic)
  return clinic
}

/** 의사랑 자료가 다 있고 의사랑 예약은 안 쓰는 의원의 할 수 있는 것 표 */
export const TEST_CAPS: UisCaps = { time: false, dx: false, dose: true, stay: false, receivable: false, nextRsv: false, pay: true, rxAmount: true, payNote: '', rxMonths: [] }
/** 빠른 기간 저장본을 올린 의사랑 의원(specs/uis-helper): 비트 의원 'many'의 저장본에 할 수 있는 것 표를 붙인 것 */
export function sharedUis(caps: Partial<UisCaps> = {}): FakeClinic {
  const clinic = testClinic('many')
  return {
    ...clinic,
    hospital: { id: 'h-shared', name: '지어낸 바다의원', own: false, region: '경남' },
    emr: 'uisarang',
    snapshots: clinic.snapshots
      .filter((row) => row.part !== 'wide')
      .map((row) => (row.part === 'board' ? { ...row, body: { ...row.body, uis: { caps: { ...TEST_CAPS, ...caps }, asOf: row.asOf, misses: [] } } } : row)),
  }
}

// ── 읽기 하나의 답(SQL이 주는 줄 모양) ───────────────────────

type Json = Record<string, unknown>
type Span2 = Pick<DateRange, 'from' | 'to'>
const within = (day: string, { from, to }: Span2) => day >= from && day <= to
const inMonths = (month: string, { from, to }: Span2) => month >= monthOf(from) && month <= monthOf(to)
/** 앱 칸 이름 → 표 칸 이름(날짜 칸만 day) */
const toColumns = (row: object): Json => Object.fromEntries(Object.entries(row).map(([key, value]) => [key === 'date' ? 'day' : key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`), value]))

function dayRow(row: DayPayload, emr: FakeClinic['emr'], groups: boolean): Json {
  const payload: Json = { ...row, rx: [], ...(groups ? {} : { groups: [] }) }
  for (const key of ['again', 'sunap', 'monthOnceTo', 'pickOnce']) delete payload[key]
  return { day: row.day, partial: row.partial, source: emr, updated_at: '2026-12-12T00:00:00.000Z', payload }
}

function rxCodeRows(days: readonly DayPayload[]): Json[] {
  return [...groupBy(days.flatMap((day) => day.rx), (line) => codeKey(line.code))].sort(byFirst).map(([, lines]) => {
    const { code, name, type } = lines.at(-1)!
    const sum = (key: 'patients' | 'newPatients' | 'returning') => lines.reduce((all, line) => all + line[key], 0)
    return { code, name, type, patients: sum('patients'), new_patients: sum('newPatients'), returning: sum('returning') }
  })
}

function apptDayRows(appts: readonly FakeAppt[]): Json[] {
  const key = ({ day, kindId, kindName, status, auto, origDay }: FakeAppt) => JSON.stringify([day, kindId, kindName, status, auto, origDay !== null])
  return [...groupBy(appts, key)].sort(byFirst).map(([text, { length: n }]) => {
    const [day, kind_id, kind_name, status, auto, moved] = JSON.parse(text) as unknown[]
    return { day, kind_id, kind_name, status, auto, moved, n }
  })
}

function codeTotals(clinic: FakeClinic, span: Span2): RevenueCodeTotal[] {
  const rows = clinic.dayCodes.filter(([day]) => within(day, span))
  return [...groupBy(rows, ([, code]) => code)].sort(byFirst).map(([code, list]) => ({
    code,
    count: list.reduce((sum, row) => sum + row[2], 0),
    amount: list.reduce((sum, row) => sum + (row[3] ?? 0), 0),
    missing: list.some((row) => row[3] === null),
  }))
}

const NO_TABS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const BLANK_SUMMARY = { peer: { visits: null, newPatients: null, revenuePerVisit: null, revisit30: null, onceRate: null, perDay: null }, week: null }
const BLANK_PEOPLE = { inj: [], staff: [], rx: {}, long: null, hours: { docs: [], rx: {} }, once: { all: [], rx: {} } }
const BLANK_RETENTION = {
  fresh: { cur: { all: { n: 0, d7: 0, d14: 0, d30: 0, later: 0 }, byRx: {}, byDoc: {}, byDocRx: {} }, prev: null },
  again: { cur: { all: {}, byDoc: {} }, prev: null },
  gaps: { all: {}, byDoc: {} },
  dropoff: { all: [], byDoc: {} },
  fates: { cur: { all: [], byRx: {} }, prev: null },
  lost: { all: {}, byDoc: {} },
  keep: { cur: { all: { n: 0, kept: 0 }, byDoc: {}, byGrp: {} }, prev: null },
  comeBack: { cur: { n7: 0, k7: 0, n14: 0, k14: 0, n30: 0, k30: 0 }, prev: null },
}

/** 저장본 board 조각: 기간 조각 = 그 탭 통째, 이름 조각 = docs만, 달 조각 = 달마다 흐름 카드가 쓰는 칸만(design.md §4-3. 진짜 자르기 SQL은 TASK-18이 본다) */
function boardPiece(totals: BoardTotals, tab: BoardTabId | 'names', month: boolean): BoardTotals {
  const { summary, people, retention, rx, ops } = totals
  if (tab === 'names') return { ...NO_TABS, summary: summary && { ...BLANK_SUMMARY, docs: summary.docs }, people: people && { ...BLANK_PEOPLE, docs: people.docs } }
  if (!month) return { ...NO_TABS, [tab]: totals[tab] }
  switch (tab) {
    case 'retention':
      return { ...NO_TABS, retention: retention && ({ ...retention, ...BLANK_RETENTION } as typeof retention) }
    case 'rx':
      return { ...NO_TABS, rx: rx && { ...rx, all: { ...rx.all, lines: {}, together: { base: {}, pairs: {} }, flow: { base: {}, pairs: {} }, dx: null }, byDoc: {} } }
    case 'people':
      return { ...NO_TABS, people: people && { ...people, ...BLANK_PEOPLE, inj: people.inj, once: { ...people.once, rx: {} } } }
    default:
      return { ...NO_TABS, ops: ops && { arrivals: null, prevArrivals: null, appts: ops.appts, prevAppts: null } }
  }
}

function snapshotRows(clinic: FakeClinic, step: Extract<ReadStep, { fn: 'snapshot' }>): SavedSnapshotRow[] {
  const [part, tab] = step.part.split(':')
  const month = step.key === 'months'
  return clinic.snapshots
    .filter((row) => row.part === part && (month ? /^m\d\d$/.test(row.key) : row.key === step.key))
    .map((row) => (row.part === 'board' ? { ...row, body: { ...row.body, totals: boardPiece(row.body.totals, tab as BoardTabId, month) } } : row))
}

function tableRows(clinic: FakeClinic, step: Exclude<ReadStep, { fn: 'snapshot' }>): unknown[] {
  const inSpan = <T extends { day: string }>(rows: readonly T[]) => rows.filter((row) => within(row.day, step))
  const ofMonths = <T extends { month: string }>(rows: readonly T[]) => rows.filter((row) => inMonths(row.month, step))
  switch (step.kind) {
    case 'clinic_emr':
      return [{ emr: clinic.emr }]
    case 'clinic_profiles':
      return [{ display_name: null, honorific: '원장님', hours: clinic.hours, closed_dates: [], staff: [] }]
    case 'stats_rx_groups':
      return clinic.groups.map(({ id, name, codes, out, cond, sortOrder }) => ({ id, name, codes, out_codes: out, cond, sort_order: sortOrder }))
    case 'day_lite':
    case 'day_groups':
      return inSpan(clinic.days).map((row) => dayRow(row, clinic.emr, step.kind === 'day_groups'))
    case 'rx_codes':
      return rxCodeRows(inSpan(clinic.days))
    case 'sales_days':
      return clinic.sales.filter((row) => within(row.date, step)).map(toColumns)
    case 'sales_code_totals':
      return codeTotals(clinic, step)
    case 'sales_codes':
      return ofMonths(clinic.monthCodes).map((row) => ({ ...row, month: `${row.month}-01` }))
    case 'stats_goals':
      return ofMonths(clinic.goals).map(toColumns)
    case 'doctor_goals':
      return ofMonths(clinic.doctorGoals).map(toColumns)
    case 'group_goals':
      return clinic.groupGoals
    case 'ad_costs':
      return ofMonths(clinic.adCosts)
    case 'rx_picks':
      return clinic.picks
    case 'appt_days':
      return apptDayRows(inSpan(clinic.appts))
    case 'sunap_settings':
      return [{ block_group: clinic.sunapGroups.block, pt_group: clinic.sunapGroups.pt, rsv_words: [] }]
    case 'sunap_days':
      return inSpan(clinic.sunapDays).map(({ day, closedAt, late, totals }) => ({ work_date: day, closed_at: closedAt, late, ...totals }))
    case 'staff_members':
      return clinic.members.map(({ id, job, employment, hiredOn, leftOn }) => ({ id, job, employment, hired_on: hiredOn, left_on: leftOn }))
    case 'staff_pay':
      return ofMonths(clinic.payLines).map(({ month, staffId, amounts, incentives, adjust }) => ({ month, staff_id: staffId, amounts, incentives, adjust }))
    case 'staff_settings':
      return [] // 설정을 저장한 적 없음 = 기본 급여 항목
    case 'uis_periods':
      return (clinic.periods ?? []).filter(({ from, to }) => from <= step.to && to >= step.from).map(({ from, to, payload }) => ({ kind: 'rx', from_day: from, to_day: to, payload }))
    case 'material_costs':
      return clinic.items.filter((one) => !one.hidden && one.unitPrice !== null && one.bitCode !== null).map((one) => ({ bit_code: one.bitCode, unit_price: one.unitPrice }))
    case 'work_plans':
      return clinic.plans.map(({ staffId, from, week, sat }) => ({ staff_id: staffId, from_day: from, week, sat_rotation: sat }))
    case 'work_changes':
      return inSpan(clinic.changes).map(({ staffId, day, shift }) => ({ staff_id: staffId, day, start_min: shift?.start ?? null, end_min: shift?.end ?? null, lunch_from: shift?.lunchFrom ?? null, lunch_to: shift?.lunchTo ?? null }))
    case 'work_leaves':
      return inSpan(clinic.leaves).filter((row) => row.kind !== 'half').map(({ staffId, day }) => ({ staff_id: staffId, day }))
    default:
      throw new Error(`시험 자료에 없는 줄 종류: ${step.kind}`)
  }
}

/** 읽기 하나의 답(서버를 거친 것처럼 새 값) */
export function serve(clinic: FakeClinic, step: ReadStep): unknown[] {
  return JSON.parse(JSON.stringify(step.fn === 'snapshot' ? snapshotRows(clinic, step) : tableRows(clinic, step))) as unknown[]
}

/** 읽기 여럿의 답 → compareSources에 넣는 모양 */
export function partsOf(steps: readonly ReadStep[], read: (step: ReadStep) => unknown[]): CompareParts {
  const rows = new Map<ReadStep, unknown[]>()
  const saved = new Map<ReadStep, SavedSnapshotRow[]>()
  for (const step of steps) {
    if (step.fn === 'snapshot') saved.set(step, read(step) as SavedSnapshotRow[])
    else rows.set(step, read(step))
  }
  return { rows, saved }
}

/** 비교 길: 그 탭이 읽는 것만으로 만든 의원 하나의 자료. yoy = 작년 쪽 날까지 읽음(MediAi 통계 묻기) */
export function compareTab(clinic: FakeClinic, tab: BoardTabId, span: AnySpan, today = TEST_TODAY, opts: { yoy?: boolean } = {}): Extract<HospitalState, { kind: 'ready' }> {
  const steps = stepsOf(comparePlan(tab, span, today, opts), clinic.emr)
  return compareReady({ hospital: clinic.hospital, parts: partsOf(steps, (step) => serve(clinic, step)), span, today })
}

// ── 통계 탭 길 ───────────────────────────────────────────────

const pickOf = (span: AnySpan) =>
  (span.kind === 'range' ? { key: 'custom', from: span.from, to: span.to } : { key: span.kind === 'month' ? monthPeriodKey(span.month) : span.kind }) as PeriodPick
const nothing = () => undefined

/**
 * 같은 줄로 통계 탭이 그리는 자료(StatsScreen과 훅들이 하는 순서 그대로, 저장본으로 봄).
 * same = 비교와 같은 자료를 통계 탭 셈에 넣는다(AC-12506.5): 매출을 고른 기간 끝까지만 · 코드 매출을 열두 달.
 * today를 주면 그날 본 통계 탭이다(저장본은 TEST_TODAY에 만든 것이라 부르는 쪽이 빼거나 맞춘다)
 */
export function tabBoard(clinic: FakeClinic, span: AnySpan, opts: { same?: boolean; today?: string } = {}): { src: BoardSources; data: BoardData } {
  const today = opts.today ?? TEST_TODAY
  const yesterday = addDays(today, -1)
  const same = opts.same === true
  const pick = pickOf(span)
  const saved = composeSnapshot(clinic.snapshots, wantOf(pick, today), today)
  const ready = saved.key.kind === 'ready' ? saved.key : null
  const period = boardPeriod(pick, { today, savedAt: ready?.updatedAt ?? null })
  const { range, lastDay } = same ? compareRange(span, today) : { range: rangeOf(today, statsChoiceOf(pick, today), false), lastDay: yesterday }
  const read = readSpan(range)
  const view: DateRange = { from: range.current.from, to: range.current.to < lastDay ? range.current.to : lastDay }
  const yearBack: DateRange = { from: monthRange(addMonths(monthOf(today), -11)).from, to: today }
  const salesIn = (days: DateRange) => clinic.sales.filter((row) => within(row.date, days))
  const daysIn = (days: DateRange) => clinic.days.filter((row) => within(row.day, days))
  const both = spanOf(period)
  const src = boardSources(
    {
      period,
      hospitalName: clinic.hospital.name,
      profile: { state: 'ready', profile: { ...defaultProfile(), hours: clinic.hours, emr: clinic.emr }, saved: true, signupName: clinic.hospital.name, signupPhone: null, name: clinic.hospital.name, logoDataUrl: null, reload: nothing },
      days: daysIn(read),
      wide: { state: 'ready', days: daysIn(wideSpan(today)), retry: nothing },
      revenue: {
        state: 'ready',
        days: salesIn(same && read.to > lastDay ? { ...read, to: lastDay } : read),
        codes: codeTotals(clinic, view),
        monthCodes: clinic.monthCodes.filter((row) => inMonths(row.month, same ? { from: monthRange(addMonths(monthOf(lastDay), -11)).from, to: lastDay } : view)),
        noDayCodes: false,
      },
      range,
      lastDay,
      groups: { state: 'ready', groups: clinic.groups, suggested: false, saving: false, saveFailed: false, reread: nothing, save: async () => true, forLoad: async () => [] },
      sunap: {
        closed: clinic.sunapDays.filter((row) => within(row.day, sunapSpan(range))).map(({ day, late, totals }) => ({ day, late, totals })),
        groups: clinic.sunapGroups.block === null || clinic.sunapGroups.pt === null ? 'none' : 'chosen',
        onReread: nothing,
      },
      calendar: {
        rows: clinic.appts
          .filter((row) => within(row.day, yearBack))
          .map(({ day, staffId, staffName, kindId, kindName, status, auto, origDay, gMoved }) => ({ day, staffId, staffName, kindId, kindName, status, auto, origDay, gMoved })),
        today,
        onReread: nothing,
      },
      goals: {
        today,
        goal: clinic.goals.find((row) => row.month === monthOf(today)) ?? NO_GOAL,
        revenue: revenueDayValues(salesIn({ from: addDays(today, -56), to: yesterday })),
        onReread: nothing,
        onSave: async () => undefined,
      },
      bit: ready?.bit ?? null,
      checks: ready?.checks ?? null,
      split: ready?.split ?? null,
      lines: ready?.lines ?? null,
      report: saved.report,
      totals: ready?.board ?? null,
      months: saved.months ?? {},
      helperVersion: null,
    },
    {
      server: { adCosts: clinic.adCosts, doctorGoals: clinic.doctorGoals, groupGoals: clinic.groupGoals, peers: [{ metric: 'visits', median: 120, n: 5 }] },
      staff: staffMonths(clinic.payMonths.filter((row) => inMonths(row.month, both)), clinic.payLines.filter((row) => inMonths(row.month, both)), DEFAULT_PAY_ITEMS),
      schedule: { members: clinic.members, plans: clinic.plans, changes: clinic.changes.filter((row) => within(row.day, both)), leaves: clinic.leaves.filter((row) => within(row.day, both)) },
      inventory: clinic.items,
    },
  )
  return { src, data: withYtd(collectAll(src), ytdOf(src, salesIn(ytdSpan(today)))) }
}

// ── 카드 견주기 ──────────────────────────────────────────────

/** 비교가 카드를 만드는 거르기: 모든 원장님 · 모든 처방 · 앞 기간과 */
export const CARD_CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
export const cardOf = (id: ItemId, data: BoardData): CardModel => cardModel(itemById(id)!, data, CARD_CTX)

/**
 * 통계 탭과 다른 카드(AC-12506.1 '예외 여덟'). 이 표에 없는 카드가 다르면 시험이 실패한다 — 늘리지 않는다.
 * how: other = 값이 다름(source.test.ts가 무엇이 다른지 따로 봄) · same-data = 같은 자료를 통계 탭 셈에 넣으면 같음 ·
 * lines = 위 서른 줄만 견줌 · names = 처방 이름만 다를 수 있음 · fallback = 첫 그림을 표(fallback)로 견줌
 */
export type TabException = { no: number; ids: readonly ItemId[]; on: (span: AnySpan) => boolean; how: 'other' | 'same-data' | 'lines' | 'names' | 'fallback'; why: string }
const always = () => true
export const TAB_EXCEPTIONS: readonly TabException[] = [
  { no: 1, ids: ['c85'], on: (span) => span.kind === 'month', how: 'other', why: '끝난 달이면 그 달 목표 결과(통계 탭은 이번 달 목표만 읽음)' },
  { no: 2, ids: ['c77'], on: always, how: 'other', why: '통계 탭에서 비는 달이 찬다(작년 1월 1일부터 읽음)' },
  { no: 3, ids: ['c22'], on: always, how: 'lines', why: '처방 줄이 위에서 서른 줄(저장본 합계)' },
  { no: 4, ids: ['c92'], on: always, how: 'other', why: '비교에서 셈하지 않음' },
  { no: 5, ids: ['c9'], on: always, how: 'same-data', why: '코드 매출을 늘 열두 달 읽음(통계 탭은 보는 기간의 달만)' },
  { no: 6, ids: ['cRX'], on: always, how: 'names', why: '고른 기간 · 앞 기간 밖 날에만 있는 코드는 이름이 코드로 나올 수 있음' },
  { no: 7, ids: ['c102', 'c53b', 'c53d'], on: always, how: 'fallback', why: '그림 안 코드 찾기 목록이 짧음(숫자 표는 같음)' },
  { no: 8, ids: ['c1', 'c5', 'c15', 'c2', 'c3', 'c4', 'c7', 'c8', 'c10', 'c11', 'c16', 'cRX'], on: (span) => span.kind === 'q12m' || span.kind === 'ytd', how: 'same-data', why: '매출 카드 · 매출 칸을 지난달 말일까지만 셈(통계 탭은 어제까지)' },
]
export const exceptionsOf = (id: ItemId, span: AnySpan): TabException[] => TAB_EXCEPTIONS.filter((one) => one.ids.includes(id) && one.on(span))

const LINE_LIMIT = 30
const NAME_OF = new Map(Object.entries(CODES).map(([code, { name }]) => [name, code]))
/** 처방 이름 자리를 코드로 맞춘다(이름이 코드로 나와도 같은 처방이면 같게) */
const toCodes = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_key, one: unknown) => (typeof one === 'string' ? (NAME_OF.get(one) ?? one) : one)))

/** 카드 한 장의 견줄 얼굴: 종류 · 큰 숫자 · 글 · 변화 · 첫 그림(빈 카드는 까닭 글) */
export function faceOf(model: CardModel, hows: readonly TabException['how'][] = []): unknown {
  if (model.kind !== 'ok') return model
  let viz: Viz | unknown[] | null = model.viz
  if (hows.includes('fallback') && model.viz?.kind === 'custom') viz = model.viz.fallback.rows
  if (hows.includes('lines') && model.viz?.kind === 'table') viz = model.viz.table.rows.slice(0, LINE_LIMIT)
  const face = { kind: model.kind, num: model.num, phrase: model.phrase, delta: model.delta, viz }
  return hows.includes('names') ? toCodes(face) : face
}
