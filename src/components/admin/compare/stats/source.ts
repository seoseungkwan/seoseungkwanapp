import type { ClinicProfileView } from '@/components/clinic/useClinicProfile'
import { collectAll, type BoardSources, type WorkSchedule } from '@/components/stats/board/collect'
import { boardSources, spanOf, staffMonths, withYtd, ytdOf, ytdSpan, type BoardSourceParts } from '@/components/stats/board/sources'
import { yearAgoOf } from '@/components/stats/board/yearAgo'
import type { StatsCalendarShown } from '@/components/stats/sections/CalendarSection'
import type { StatsGoalsShown } from '@/components/stats/sections/GoalSection'
import type { StatsSunapShown, SunapClosedDay } from '@/components/stats/sections/SunapSection'
import { composeSnapshot } from '@/components/stats/snapshot/compose'
import { groupDefs } from '@/components/stats/treatmentView'
import { uisRevenueShown, uisSavedNumbers } from '@/components/stats/uismerge/savedNumbers'
import { readSpan } from '@/components/stats/view'
import { BOARD_TOTALS_TABS, type BoardTotals } from '@/lib/analytics/board'
import { addDays, isMonth, isYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { uisUnitOf, validateUisRxPayload } from '@/lib/payload/uisarang'
import { validateDayPayload } from '@/lib/payload/validate'
import { revenueDayValues } from '@/lib/revenue/summary'
import { checkWeek } from '@/lib/staff/schedule'
import { dayProblem, defaultProfile } from '@/lib/storage/clinicProfile'
import type { ApptAuto, ApptStatus, CalCountRow } from '@/types/calendar'
import type { DayHours } from '@/types/clinicProfile'
import type { DateRange } from '@/types/dates'
import { GOAL_COUNT_MAX, GOAL_REVENUE_MAX, NO_GOAL, type Goal } from '@/types/goals'
import type { InvItem } from '@/types/inventory'
import type { DayPayload } from '@/types/payload'
import { REVENUE_DAY_KEYS, type RevenueCodeTotal, type RevenueMonthCode, type SavedRevenueDay } from '@/types/revenue'
import type { RxCond, StatsRxGroup } from '@/types/rxGroups'
import type { SavedSnapshotRow } from '@/types/snapshot'
import { DEFAULT_PAY_ITEMS, EMPLOYMENTS, INCENTIVE_METHODS, SAT_ROTATIONS, STAFF_JOBS, type DayChange, type IncentiveEntry, type Leave, type PayItem, type PayLine, type StaffMember, type WeekPlan } from '@/types/staff'
import type { AdCost, DoctorGoal, GroupGoal, PeerMedian } from '@/types/statsBoard'
import { SUNAP_TOTAL_KEYS } from '@/types/sunap'
import type { UisPeriodRow, UisRxPayload } from '@/types/uisarang'
import { comparePeriod, compareRange, compareWant, goalMonth, type AnySpan } from './period'
import type { ReadStep } from './plan'
import type { CompareHospital, CompareSource, HospitalState, RxPickRow } from './types'

// 의원 하나의 읽은 줄 → 통계 탭 자료(spec compare-all design.md §6). 순수 모듈이다(네트워크 없음).
// 통계 탭 화면이 하는 순서를 그대로 밟아 BoardSourceParts를 채우고 지금 순수 함수(composeSnapshot · boardSources · collectAll)를 부른다 — 새 셈을 만들지 않는다.
// 같은 줄이면 카드 숫자가 통계 탭과 같다(source.test.ts가 89개를 견줌, 다른 것은 AC-12506.1 예외 여덟뿐).
// 줄은 서버 jsonb 그대로라 칸마다 본다: 모양이 틀린 줄은 그 줄만 뺀다(저장소 읽기 검사와 같은 뜻). 탭이 읽지 않은 것은 null이다 —
// 0이나 빈 목록으로 두면 카드가 '없음' 글을 잘못 낸다

/**
 * 탭 하나에 읽은 것. rows = 저장본 말고 다른 읽기의 줄(readAdminRows · readCompareRows가 준 row 안쪽),
 * saved = 저장본 조각마다 온 줄. 읽기마다 따로 둔다 — 한 달을 보면 기간 조각과 달 조각이 같은 열쇠(m11)로 와서 한 목록이면 가릴 수 없다
 */
export type CompareParts = {
  rows: ReadonlyMap<ReadStep, readonly unknown[]>
  saved: ReadonlyMap<ReadStep, readonly SavedSnapshotRow[]>
}
/** peers = 비슷한 병원 가운데값(c92). 의원 비교 화면은 주지 않는다(셈하지 않음) — MediAi 통계 묻기가 자기 병원일 때만 준다 */
type Ask = { hospital: CompareHospital; parts: CompareParts; span: AnySpan; today: string; peers?: PeerMedian[] | null }

type Row = Record<string, unknown>
type TableStep = Exclude<ReadStep, { fn: 'snapshot' }>
type Kind = TableStep['kind']

const AVERAGE_DAYS = 56 // 목표 월말 예상이 보는 앞 8주(useStatsGoals와 같다)
const ID_MAX = 40 // 예약 종류 id · 이름(lib/storage/calendar.ts 읽기와 같다)
const LABEL_MAX = 10
const DAY_SOURCES: readonly unknown[] = ['bit', 'file', 'uisarang']
const STATUSES: readonly ApptStatus[] = ['auto', 'came', 'noshow', 'cancel']
const AUTOS: readonly ApptAuto[] = ['came', 'noshow', null]
const nothing = () => undefined

const isRecord = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isFilled = (value: unknown): value is string => isText(value) && value !== ''
const isDay = (value: unknown): value is string => isText(value) && isYmd(value)
const isMonthText = (value: unknown): value is string => isText(value) && isMonth(value)
const isWhole = (value: unknown): value is number => Number.isSafeInteger(value)
const isCount = (value: unknown): value is number => isWhole(value) && value >= 0
const isCountOrNull = (value: unknown): value is number | null => value === null || isCount(value)
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const isOneOf = <T>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value)
const lengthIn = (value: unknown, max: number): value is string => isFilled(value) && [...value].length <= max
const inside = (day: string, { from, to }: DateRange) => day >= from && day <= to
const codeKey = (code: string) => code.toUpperCase()

// ── 읽은 줄 꺼내기 ───────────────────────────────────────────

type Tables = {
  /** 그 종류를 이 탭이 읽었나 */
  has(kind: Kind): boolean
  /** 그 종류의 줄 모두(나눠 읽은 것을 이어서) */
  of(kind: Kind): Row[]
  /** 읽기 하나하나(날 범위가 뜻을 가지는 rx_codes) */
  steps(kind: Kind): { step: TableStep; rows: Row[] }[]
}

function tablesOf(parts: CompareParts): Tables {
  const steps = (kind: Kind) =>
    [...parts.rows].flatMap(([step, rows]) => (step.fn !== 'snapshot' && step.kind === kind ? [{ step, rows: rows.filter(isRecord) }] : []))
  return {
    has: (kind) => steps(kind).length > 0,
    of: (kind) => steps(kind).flatMap((one) => one.rows),
    steps,
  }
}

// ── 저장본 조각 → 통계 탭이 아는 저장본 ──────────────────────

type RowOf<P extends SavedSnapshotRow['part']> = Extract<SavedSnapshotRow, { part: P }>
const isBoard = (row: SavedSnapshotRow): row is RowOf<'board'> => row.part === 'board'
const sameSave = (a: SavedSnapshotRow, b: SavedSnapshotRow) =>
  a.asOf === b.asOf && a.sig === b.sig && a.span.from === b.span.from && a.span.to === b.span.to && a.span.prevFrom === b.span.prevFrom && a.span.prevTo === b.span.prevTo

/**
 * 한 열쇠의 board 조각들 → 한 줄(design.md §6-1). 비트 줄과 같은 저장인 조각의 null 아닌 탭만 모은다(읽는 사이 새로 저장된 조각은 버림).
 * 이름 조각(board:names)은 그 탭 조각이 없으면 통째로, 있으면 원장님 표(docs)만 얹는다
 */
function boardOf(pieces: readonly { names: boolean; rows: readonly SavedSnapshotRow[] }[], bit: RowOf<'bit'>): RowOf<'board'> | null {
  const same = pieces.flatMap(({ names, rows }) => rows.filter(isBoard).filter((row) => sameSave(row, bit)).map((row) => ({ names, totals: row.body.totals, uis: row.body.uis })))
  if (same.length === 0) return null
  const totals: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
  for (const piece of same.filter((one) => !one.names)) {
    for (const tab of BOARD_TOTALS_TABS) if (piece.totals[tab] !== null) Object.assign(totals, { [tab]: piece.totals[tab] })
  }
  for (const { totals: names } of same.filter((one) => one.names)) {
    if (names.summary !== null) totals.summary = totals.summary === null ? names.summary : { ...totals.summary, docs: names.summary.docs }
    if (names.people !== null) totals.people = totals.people === null ? names.people : { ...totals.people, docs: names.people.docs }
  }
  const uis = same.find((piece) => piece.uis !== undefined)?.uis // 의사랑 저장본의 할 수 있는 것 표(조각마다 같다)
  return { key: bit.key, part: 'board', asOf: bit.asOf, span: bit.span, sig: bit.sig, updatedAt: bit.updatedAt, body: { v: 1, totals, ...(uis === undefined ? {} : { uis }) } }
}

type Saved = Pick<CompareSource, 'saved' | 'savedEnd' | 'monthsEnd'> & Pick<BoardSourceParts, 'bit' | 'checks' | 'lines' | 'totals' | 'months' | 'uis'> & { savedAt: string | null }
const NO_SAVED: Omit<Saved, 'saved'> = { savedEnd: null, savedAt: null, monthsEnd: null, bit: null, checks: null, lines: null, totals: null, months: {}, uis: null }

/** ofMonth = 달 조각('months')에 더해 달 숫자로 쓸 읽기(의사랑의 달마다 처방 조각) */
function savedOf(parts: CompareParts, span: AnySpan, today: string, ofMonth: (step: Extract<ReadStep, { fn: 'snapshot' }>) => boolean = () => false): Saved {
  const steps = [...parts.saved].flatMap(([step, rows]) => (step.fn === 'snapshot' ? [{ step, rows }] : []))
  const want = compareWant(span, today)
  const ofPeriod = steps.filter(({ step }) => step.key !== 'months')
  const single = ofPeriod.filter(({ step }) => !step.part.startsWith('board:')).flatMap(({ rows }) => rows)
  const bit = single.find((row): row is RowOf<'bit'> => row.part === 'bit' && want.kind === 'key' && row.key === want.key)
  const pieces = ofPeriod.filter(({ step }) => step.part.startsWith('board:')).map(({ step, rows }) => ({ names: step.part === 'board:names', rows }))
  const board = bit === undefined ? null : boardOf(pieces, bit)
  const { key } = composeSnapshot(board === null ? single : [...single, board], want, today)
  // 달 조각은 따로 합친다: 덜 남긴 달 조각이 같은 열쇠의 기간 조각을 가리지 않게
  const monthRows = steps.filter(({ step }) => step.key === 'months' || ofMonth(step)).flatMap(({ rows }) => rows).filter(isBoard)
  const full = monthRows.map((row) => ({ asOf: row.asOf, end: monthRange(monthOf(row.span.from)).to })).filter(({ asOf, end }) => asOf >= end)
  const months = {
    months: composeSnapshot(monthRows, want, today).months ?? {},
    monthsEnd: full.reduce<string | null>((last, { end }) => (last === null || end > last ? end : last), null),
  }
  if (key.kind !== 'ready') return { ...NO_SAVED, ...months, saved: key.kind === 'old' ? 'old' : 'none' }
  return { ...months, saved: 'ready', savedEnd: key.asOf, savedAt: key.updatedAt, bit: key.bit, checks: key.checks, lines: key.lines, totals: key.board ?? null, uis: key.uis ?? null }
}

/**
 * 의사랑 의원의 저장본(specs/uis-helper AC-18119.6): 할 수 있는 것 표(caps)가 함께 온 것만 쓴다. 표가 없으면(엑셀만 올린 의원 · 12달이 넘은 달 ·
 * 표를 안 주는 서버) 무엇을 못 세는지 몰라 0으로 보일 수 있으므로 저장본이 없는 의사랑 의원과 같다
 */
function uisSavedOf(parts: CompareParts, span: AnySpan, today: string): Saved {
  const saved = savedOf(parts, span, today, ({ key, part }) => part === 'board:rx' && key.startsWith('m'))
  return (saved.uis ?? null) === null ? { ...NO_SAVED, saved: 'uisarang' } : saved
}

// ── 날 숫자 ──────────────────────────────────────────────────

// 날 줄(lib/storage/stats.ts readDays와 같은 검사). 같은 날은 뒤 줄
function dayRows(rows: readonly Row[]): Map<string, DayPayload> {
  const days = new Map<string, DayPayload>()
  for (const row of rows) {
    const payload = validateDayPayload(row.payload)
    if (payload !== null && payload.day === row.day && payload.partial === row.partial && DAY_SOURCES.includes(row.source)) days.set(payload.day, payload)
  }
  return days
}

type RxLine = DayPayload['rx'][number]

// 처방 코드 합(나눠 읽었으면 코드마다 더함). 코드 글자의 크고 작음이 달라도 한 처방이다 — 글자 · 이름 · 종류는 뒤(새 날) 것
function rxSums(rows: readonly Row[]): RxLine[] {
  const sums = new Map<string, RxLine>()
  for (const { code, name, type, patients, new_patients: newPatients, returning } of rows) {
    if (!isFilled(code) || !isText(name) || !isText(type) || !isCount(patients) || !isCount(newPatients) || !isCount(returning)) continue
    const sum = sums.get(codeKey(code)) ?? { patients: 0, newPatients: 0, returning: 0 }
    sums.set(codeKey(code), { code, name, type, patients: sum.patients + patients, newPatients: sum.newPatients + newPatients, returning: sum.returning + returning })
  }
  return [...sums.values()]
}

/** 가벼운 날 줄 위에 묶음 줄(같은 날 groups)을 얹고, 기간 처방 합은 그 기간의 마지막 저장된 날 줄에 넣는다(처방 카드는 기간 합만 씀) */
function daysOf(tables: Tables, spans: readonly (DateRange | null)[]): DayPayload[] {
  const days = dayRows(tables.of('day_lite'))
  for (const [day, { groups }] of dayRows(tables.of('day_groups'))) {
    const row = days.get(day)
    if (row !== undefined) days.set(day, { ...row, groups })
  }
  const list = [...days.values()].sort((a, b) => (a.day < b.day ? -1 : 1))
  for (const span of spans) {
    if (span === null) continue
    const at = list.findLastIndex((row) => inside(row.day, span))
    const rx = rxSums(tables.steps('rx_codes').filter(({ step }) => inside(step.from, span) && inside(step.to, span)).flatMap(({ rows }) => rows))
    if (at >= 0 && rx.length > 0) list[at] = { ...list[at]!, rx }
  }
  return list
}

// ── 매출 ─────────────────────────────────────────────────────

const columnOf = (key: string) => (key === 'date' ? 'day' : key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`))
const FLAGS: readonly string[] = ['unconfirmed', 'splitUnconfirmed']

// sales_days(lib/storage/revenue.ts fromDbDay와 같은 칸), 날 차례
function salesOf(rows: readonly Row[]): SavedRevenueDay[] {
  const days = new Map<string, SavedRevenueDay>()
  for (const row of rows) {
    const rough = row.rough_total ?? null
    if (!isDay(row.day) || typeof row.day_codes !== 'boolean' || !(rough === null || isWhole(rough))) continue
    const cells = REVENUE_DAY_KEYS.map((key) => [key, row[columnOf(key)]] as const)
    if (!cells.every(([key, value]) => key === 'date' || (FLAGS.includes(key) ? typeof value === 'boolean' : value === null || isWhole(value)))) continue
    days.set(row.day, { ...Object.fromEntries(cells), dayCodes: row.day_codes, roughTotal: rough } as SavedRevenueDay)
  }
  return [...days.values()].sort((a, b) => (a.date < b.date ? -1 : 1))
}

function codeTotalsOf(rows: readonly Row[]): RevenueCodeTotal[] {
  const totals = new Map<string, RevenueCodeTotal>()
  for (const { code, count, amount, missing } of rows) {
    if (!isFilled(code) || !isCount(count) || !isWhole(amount) || typeof missing !== 'boolean') continue
    const sum = totals.get(code)
    totals.set(code, { code, count: count + (sum?.count ?? 0), amount: amount + (sum?.amount ?? 0), missing: missing || sum?.missing === true })
  }
  return [...totals.values()]
}

// sales_codes의 month는 그 달 첫날이다
const monthCodesOf = (rows: readonly Row[]): RevenueMonthCode[] =>
  rows.flatMap(({ month, code, name, count, amount }) =>
    isDay(month) && isFilled(code) && (name === null || isText(name)) && isCount(count) && (amount === null || isWhole(amount)) ? [{ month: monthOf(month), code, name, count, amount }] : [],
  )

/** 의사랑 처방량(admin_uis_rows uis_periods의 rx 줄, lib/admin/compare/uis.ts ageRows와 같은 검사). 나눠 읽어 두 번 온 기간은 한 번만 */
function rxPeriodsOf(rows: readonly Row[]): UisPeriodRow<UisRxPayload>[] {
  const periods = new Map<string, UisPeriodRow<UisRxPayload>>()
  for (const { kind, from_day: from, to_day: to, payload } of rows) {
    if (kind !== 'rx' || !isDay(from) || !isDay(to) || uisUnitOf(from, to) === null) continue
    const rx = validateUisRxPayload(payload)
    if (rx !== null) periods.set(`${from}|${to}`, { kind, from, to, payload: rx, updatedAt: '' })
  }
  return [...periods.values()]
}

// ── 병원 정보 · 묶음 · 목표 ──────────────────────────────────

const isHours = (value: unknown): value is DayHours[] => Array.isArray(value) && value.length === 7 && value.every((day: unknown) => dayProblem(day as DayHours) === null)

// 병원 정보 줄이 없거나 진료시간이 틀리면 통계 탭처럼 기본 진료시간이다
function profileOf(tables: Tables, name: string, emr: ClinicProfileView['profile']['emr']): ClinicProfileView {
  const row = tables.of('clinic_profiles').find((one) => 'hours' in one)
  const base = defaultProfile()
  const profile = { ...base, hours: isHours(row?.hours) ? row.hours : base.hours, closedDates: isTexts(row?.closed_dates) ? row.closed_dates.filter(isYmd) : [], emr }
  return { state: 'ready', profile, saved: row !== undefined, signupName: name, signupPhone: null, name, logoDataUrl: null, reload: nothing }
}

const isCond = (value: unknown): value is RxCond => isRecord(value) && isText(value.code) && isTexts(value.unless)

// stats_rx_groups(lib/storage/statsRxGroups.ts와 같은 칸), sortOrder 차례
function groupsOf(rows: readonly Row[]): StatsRxGroup[] {
  return rows
    .flatMap(({ id, name, codes, out_codes, cond, sort_order: sortOrder }): StatsRxGroup[] => {
      const out = out_codes ?? []
      const conds = cond ?? []
      if (!isText(id) || !isText(name) || !isTexts(codes) || !isWhole(sortOrder) || !isTexts(out) || !Array.isArray(conds) || !conds.every(isCond)) return []
      return [{ id, name, codes, out, cond: conds, sortOrder }]
    })
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

function goalOf(rows: readonly Row[], month: string): Goal {
  const row = rows.find((one) => one.month === month)
  const value = (cell: unknown, max: number) => (isCount(cell) && cell <= max ? cell : null)
  return row === undefined ? { ...NO_GOAL } : { visits: value(row.visits, GOAL_COUNT_MAX), newPatients: value(row.new_patients, GOAL_COUNT_MAX), revenue: value(row.revenue, GOAL_REVENUE_MAX) }
}

/**
 * 목표(design.md §6-6). 끝난 달을 보면 오늘을 그 달 말일로 두어 그 달 결과가 나오게 한다 — 하루 매출 창도 그 날 앞 56일이다
 * (모으기가 'goals.today 앞 56일은 다 읽었다'고 보아, 오늘 창을 넣으면 안 읽은 날이 0원이 된다)
 */
function goalsOf(tables: Tables, sales: readonly SavedRevenueDay[], span: AnySpan, today: string): StatsGoalsShown | null {
  if (!tables.has('stats_goals')) return null
  const month = goalMonth(span, today)
  const at = month === monthOf(today) ? today : monthRange(month).to
  const window = { from: addDays(at, -AVERAGE_DAYS), to: addDays(at, -1) }
  return { today: at, goal: goalOf(tables.of('stats_goals'), month), revenue: revenueDayValues(sales.filter((row) => inside(row.date, window))), onReread: nothing, onSave: async () => undefined }
}

// ── 수납일지 · 예약 ──────────────────────────────────────────

/** 마감한 날은 고른 기간만(통계 탭이 읽는 범위). Block · 물리치료 묶음은 둘 다 그 의원 묶음에 있어야 고른 것이다 */
function sunapOf(tables: Tables, groups: readonly StatsRxGroup[], range: DateRange): StatsSunapShown | null {
  if (!tables.has('sunap_settings')) return null
  const closed = tables.of('sunap_days').flatMap((row): SunapClosedDay[] => {
    const { work_date: day, closed_at: closedAt, late } = row
    if (!isDay(day) || !inside(day, range) || !isFilled(closedAt) || typeof late !== 'boolean' || !SUNAP_TOTAL_KEYS.every((key) => isCount(row[key]))) return []
    return [{ day, late, totals: { first_n: row.first_n as number, rsv_first: row.rsv_first as number, d90_n: row.d90_n as number, rsv_d90: row.rsv_d90 as number } }]
  })
  const settings = tables.of('sunap_settings').find((row) => 'block_group' in row)
  const found = (id: unknown) => isText(id) && groupDefs(groups.filter((group) => group.id === id)).length > 0
  return { closed, groups: found(settings?.block_group) && found(settings?.pt_group) ? 'chosen' : 'none', onReread: nothing }
}

/** 예약 건수 줄 → 한 건 한 줄(지금 셈 함수가 받는 모양). 시행자는 받지 않아 비우고, 옮긴 예약은 처음 자리에 그 날을 적어 '변경'으로 센다 */
function calendarOf(tables: Tables, today: string): StatsCalendarShown | null {
  if (!tables.has('appt_days')) return null
  const rows = tables.of('appt_days').flatMap(({ day, kind_id: kindId, kind_name: kindName, status, auto, moved, n }): CalCountRow[] => {
    if (!isDay(day) || !lengthIn(kindId, ID_MAX) || !lengthIn(kindName, LABEL_MAX) || !isOneOf(STATUSES, status) || !isOneOf(AUTOS, auto) || typeof moved !== 'boolean' || !isCount(n)) return []
    return Array.from({ length: n }, () => ({ day, staffId: null, staffName: null, kindId, kindName, status, auto, origDay: moved ? day : null, gMoved: false }))
  })
  return { rows, today, onReread: nothing }
}

// ── 직원 급여 · 근무표 · 재고 ────────────────────────────────

function entryOf(value: unknown): IncentiveEntry | null {
  if (!isRecord(value)) return null
  const { ruleId, name, method, unitAmount, percent, count, sales } = value
  if (!(ruleId === null || isFilled(ruleId)) || !isText(name) || !isOneOf(INCENTIVE_METHODS, method)) return null
  if (!isCountOrNull(unitAmount) || !(percent === null || (typeof percent === 'number' && percent >= 0 && percent <= 100))) return null
  return isCountOrNull(count) && isCountOrNull(sales) ? { ruleId, name, method, unitAmount, percent, count, sales } : null
}

const payLines = (rows: readonly Row[]): PayLine[] =>
  rows.flatMap(({ month, staff_id: staffId, amounts, incentives, adjust }): PayLine[] => {
    if (!isMonthText(month) || !(staffId === null || isFilled(staffId)) || !isRecord(amounts) || !Object.values(amounts).every(isCount) || !Array.isArray(incentives) || !isWhole(adjust)) return []
    const entries = incentives.flatMap((one: unknown) => entryOf(one) ?? [])
    if (entries.length !== incentives.length) return []
    return [{ id: null, month, staffId, amounts: amounts as Record<string, number>, incentives: entries, adjust, adjustReason: null, adjustMemo: null }]
  })

// 급여 항목: 설정 줄이 없거나 틀리면 직원 탭과 같은 기본 항목
function payItems(rows: readonly Row[]): PayItem[] {
  const value = rows.find((row) => 'pay_items' in row)?.pay_items
  const items = !Array.isArray(value)
    ? []
    : value.flatMap((item: unknown): PayItem[] => {
        if (!isRecord(item)) return []
        const { id, name, kind, base, removedFrom } = item
        const ok = isFilled(id) && isText(name) && (kind === 'amount' || kind === 'incentive') && typeof base === 'boolean' && (removedFrom === null || isMonthText(removedFrom))
        return ok ? [{ id, name, kind, base, removedFrom }] : []
      })
  return Array.isArray(value) && items.length === value.length ? items : DEFAULT_PAY_ITEMS.map((item) => ({ ...item }))
}

const membersOf = (rows: readonly Row[]): StaffMember[] =>
  rows.flatMap(({ id, job, employment, hired_on: hiredOn, left_on: leftOn }): StaffMember[] => {
    if (!isFilled(id) || !isOneOf(STAFF_JOBS, job) || !isOneOf(EMPLOYMENTS, employment) || !isDay(hiredOn) || !(leftOn === null || isDay(leftOn))) return []
    const blank = { jobOther: null, phone: null, birthday: null, address: null, bank: null, accountNo: null, calendarStaffId: null, memo: null, usedBeforeFrom: null }
    return [{ ...blank, id, name: '', job, employment, weeklyHours: 0, hiredOn, leftOn, usedBefore: 0, carryStart: 0, registeredOn: hiredOn }]
  })

/** 근무표(이름 칸은 빈 글 — 시간마다 몇 명인지만 쓰인다). 휴가 줄은 하루를 다 쉰 날만 온다 */
function scheduleOf(tables: Tables): WorkSchedule | null {
  if (!tables.has('work_plans')) return null
  const plans = tables.of('work_plans').flatMap(({ staff_id: staffId, from_day: from, week: value, sat_rotation: sat }): WeekPlan[] => {
    const week = checkWeek(value)
    return isFilled(staffId) && isDay(from) && week !== null && isOneOf(SAT_ROTATIONS, sat) ? [{ id: '', staffId, from, week, sat }] : []
  })
  const changes = tables.of('work_changes').flatMap((row): DayChange[] => {
    const { staff_id: staffId, day, start_min: start, end_min: end } = row
    const value = start === null && end === null ? null : { start, end, lunchFrom: row.lunch_from, lunchTo: row.lunch_to }
    const week = checkWeek([value, null, null, null, null, null, null]) // 하루 검사도 기본 근무 검사 그대로
    return isFilled(staffId) && isDay(day) && week !== null ? [{ staffId, day, shift: week[0]!, memo: null }] : []
  })
  const leaves = tables
    .of('work_leaves')
    .flatMap(({ staff_id: staffId, day }): Leave[] => (isFilled(staffId) && isDay(day) ? [{ id: '', groupId: '', staffId, day, kind: 'annual', part: null, paid: true, memo: null }] : []))
  return { members: membersOf(tables.of('staff_members')), plans, changes, leaves }
}

const inventoryOf = (rows: readonly Row[]): InvItem[] =>
  rows.flatMap(({ bit_code: bitCode, unit_price: unitPrice }): InvItem[] => {
    if (!isFilled(bitCode) || typeof unitPrice !== 'number' || !(unitPrice >= 0)) return []
    const blank = { minQty: null, lastCountQty: null, lastCountedAt: null, expiry: null, vendor: null, orderedAt: null }
    return [{ ...blank, id: '', categoryId: '', name: '', unit: '', qty: 0, unitPrice, bitCode, sortOrder: 0, hidden: false }]
  })

// ── 작은 서버 표 ─────────────────────────────────────────────

const adCostsOf = (rows: readonly Row[]): AdCost[] => rows.flatMap(({ month, amount }) => (isMonthText(month) && isCount(amount) ? [{ month, amount }] : []))
const groupGoalsOf = (rows: readonly Row[]): GroupGoal[] => rows.flatMap(({ grp, weekly }) => (isFilled(grp) && isCount(weekly) ? [{ grp, weekly }] : []))
const doctorGoalsOf = (rows: readonly Row[]): DoctorGoal[] =>
  rows.flatMap(({ month, doctor, visits, new_patients: newPatients, revenue }) =>
    isMonthText(month) && isFilled(doctor) && isCountOrNull(visits) && isCountOrNull(newPatients) && isCountOrNull(revenue) ? [{ month, doctor, visits, newPatients, revenue }] : [],
  )
const picksOf = (rows: readonly Row[]): RxPickRow[] => rows.flatMap(({ code, name }) => (isFilled(code) && isText(name) ? [{ code, name }] : []))

// ── 의원 하나 ────────────────────────────────────────────────

function build({ hospital, parts, span, today, peers = null }: Ask): { source: CompareSource; sales: SavedRevenueDay[] } {
  const tables = tablesOf(parts)
  const { range, lastDay } = compareRange(span, today)
  const kind = tables.of('clinic_emr').find((row) => 'emr' in row)?.emr
  const emr = kind === 'uisarang' ? 'uisarang' : kind === undefined || kind === null || kind === 'bit' ? 'bit' : 'other'
  const saved = (emr === 'uisarang' ? uisSavedOf : savedOf)(parts, span, today)
  // 범위는 늘 저장본으로 그릴 때 것. 저장 시각은 통계 탭처럼 그 기간 저장본이 있을 때만(빈 카드의 글이 이것으로 갈린다)
  const period = { ...comparePeriod(span, today), savedAt: saved.savedAt }
  const groups = groupsOf(tables.of('stats_rx_groups'))
  const sales = salesOf(tables.of('sales_days'))
  // 작년 같은 날들 처방 합도 넣는다 — 43이 통계 탭처럼 작년 같은 달과 견준다(rx-pick-yoy AC-17604.2)
  const days = daysOf(tables, [period.range, period.prev, yearAgoOf(period)])
  const both = spanOf(period)
  const read = readSpan(range)
  const inBoth = (month: string) => month >= monthOf(both.from) && month <= monthOf(both.to)

  const own = {
    state: 'ready' as const,
    // 세는 끝 날 뒤의 매출(최근 12달 · 올해 누적의 이번 달)은 넣지 않는다
    days: sales.filter((row) => inside(row.date, read) && row.date <= lastDay),
    codes: codeTotalsOf(tables.of('sales_code_totals')),
    monthCodes: monthCodesOf(tables.of('sales_codes')),
    noDayCodes: false,
  }
  // 저장본으로 그리는 의사랑 의원의 처방 금액은 통계 탭처럼 저장된 처방량으로
  const numbers = (saved.uis ?? null) === null ? null : uisSavedNumbers(rxPeriodsOf(tables.of('uis_periods')), days)

  const src: BoardSources = boardSources(
    {
      period,
      hospitalName: hospital.name,
      profile: profileOf(tables, hospital.name, emr),
      days,
      wide: { state: 'ready', days, retry: nothing },
      revenue: numbers === null ? own : uisRevenueShown(own, numbers, { view: period.range, lastDay }),
      range,
      lastDay,
      groups: { state: 'ready', groups, suggested: false, saving: false, saveFailed: false, reread: nothing, save: async () => false, forLoad: async () => [] },
      sunap: sunapOf(tables, groups, period.range),
      calendar: calendarOf(tables, today),
      goals: goalsOf(tables, sales, span, today),
      bit: saved.bit,
      checks: saved.checks,
      split: null, // c22는 저장본 합계(앞 서른 줄)로 그린다
      lines: saved.lines,
      report: null,
      totals: saved.totals,
      months: saved.months,
      helperVersion: null, // 관리자 '보는 의원'과 같다. 옛 도우미는 카드마다 '아는 답인지'로 드러난다
      uis: saved.uis,
    },
    {
      server: { adCosts: adCostsOf(tables.of('ad_costs')), doctorGoals: doctorGoalsOf(tables.of('doctor_goals')), groupGoals: groupGoalsOf(tables.of('group_goals')), peers },
      staff: tables.has('staff_pay') ? staffMonths([], payLines(tables.of('staff_pay')).filter((line) => inBoth(line.month)), payItems(tables.of('staff_settings'))) : null,
      schedule: scheduleOf(tables),
      inventory: tables.has('material_costs') ? inventoryOf(tables.of('material_costs')) : null,
    },
  )
  const { savedEnd, monthsEnd } = saved
  return { source: { src, picks: picksOf(tables.of('rx_picks')), saved: saved.saved, savedEnd, monthsEnd }, sales }
}

/** 의원 하나의 읽은 줄(탭 하나 · 기간 하나) → 통계 탭 자료 */
export function compareSources(ask: Ask): CompareSource {
  return build(ask).source
}

/** 위 자료에 카드 모델이 읽는 BoardData까지(통계 탭처럼 올해 누적 칸은 작년 1월 1일부터의 매출로 갈아 끼움) — 화면이 들고 있는 '다 읽은 의원' */
export function compareReady(ask: Ask): Extract<HospitalState, { kind: 'ready' }> {
  const { source, sales } = build(ask)
  const span = ytdSpan(ask.today)
  return { kind: 'ready', data: withYtd(collectAll(source.src), ytdOf(source.src, sales.filter((row) => inside(row.date, span)))), ...source }
}
