import type { SupabaseClient } from '@supabase/supabase-js'
import { GROUP_KEY, groupDefs } from '@/components/stats/treatmentView'
import { docKey, isDocKey } from '@/lib/analytics/board/docKey'
import type { FlowMonth, FreshCounts, KeepCounts } from '@/lib/analytics/board/retention'
import type { RxLineTotals } from '@/lib/analytics/board/rx'
import { isMonth, isYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { isEmrKind } from '@/lib/clinic/emrText'
import { validateInjWeekSave } from '@/lib/payload/validate'
import { dayRevenue, splitDay } from '@/lib/revenue/summary'
import { isSnapshotKey } from '@/lib/snapshot/keys'
import { lineTotal, type PayItem, type PayLine } from '@/lib/staff/pay'
import { checkWeek, type ScheduleWeekPlan } from '@/lib/staff/schedule'
import { DEFAULT_HOURS, type DayHours } from '@/types/clinicProfile'
import type { ApptRow, ClinicFacts, ClinicGoal, ClinicMember, ClinicSeries, DayRow, JobPay, MonthBoard, MonthDoctor, MonthPay, SunapRow } from '@/types/consulting'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import { GOAL_COUNT_MAX, GOAL_REVENUE_MAX } from '@/types/goals'
import type { InjWeekSaved } from '@/types/injWeek'
import type { RevenueDayRow } from '@/types/revenue'
import type { RxCond, StatsRxGroup } from '@/types/rxGroups'
import type { SavedSnapshotRow, SnapshotKey } from '@/types/snapshot'
import { DEFAULT_PAY_ITEMS, EMPLOYMENTS, INCENTIVE_METHODS, SAT_ROTATIONS, STAFF_JOBS, type IncentiveEntry, type StaffJob } from '@/types/staff'
import type { AdCost } from '@/types/statsBoard'
import { dayProblem } from './clinicProfile'
import { savedOf } from './snapshots'

// 컨설팅 탭 읽기(spec consulting REQ-13204 AC-13204.1 · AC-13204.2, design.md §3 · §4). 관리자만 부르는 정의자 함수 다섯
// (supabase/migrations/20261213300000_consulting.sql)의 답을 앱 모양(src/types/consulting.ts)으로 바꾼다. 관리자인지 · 승인된 의원 · 한도 · 주는 칸은
// 함수가 정한다. 줄은 서버 jsonb 그대로라 칸마다 보고, 모양이 틀린 줄은 그 줄만 뺀다(의원 비교 source.ts와 같은 규칙 — 그 파일의 줄 읽기는
// 내보내지 않아 여기에 옮겼다). 실패는 빈 값으로 바꾸지 않는다: 여러 의원 읽기는 failed, 하나 읽기는 ConsultStoreError다.
// 원래 오류는 cause에만 두고, 저절로 다시 부르지 않는다. null은 '모름'이다(0과 다르다)

/** 컨설팅 저장소 실패. 화면에는 번호의 글만 보인다(원래 오류는 cause에만) */
export class ConsultStoreError extends Error {
  readonly code: ErrorCode
  /** 부른 함수나 표가 DB에 없음(SQL을 아직 넣지 않음) */
  readonly missing: boolean
  constructor(code: ErrorCode, options?: ErrorOptions & { missing?: boolean }) {
    super(code, options)
    this.name = 'ConsultStoreError'
    this.code = code
    this.missing = options?.missing === true
  }
}

/** 여러 의원 읽기 답. failed = 못 읽은 의원(이것만 다시 부르면 된다), missing = 함수가 DB에 없어서 실패 */
export type ConsultRead<T> = { ok: Record<string, T>; failed: string[]; code: ErrorCode | null; missing: boolean }

type Client = Pick<SupabaseClient, 'rpc'>
type Reply = { data: unknown; error: unknown }
type Row = Record<string, unknown>
type Cells = readonly unknown[]

const READ: ErrorCode = 'E-CONSULT-READ'
const SERIES_BATCH = 6
const MONTHS_BATCH = 3
const AT_ONCE = 2
/** 없음: 함수(PostgREST PGRST202 · Postgres 42883), 표(PGRST205 · 42P01) */
const MISSING_CODES: readonly unknown[] = ['PGRST202', '42883', 'PGRST205', '42P01']
const MONTH_KEY = /^m(0[1-9]|1[0-2])$/
const LINE_KEY = /^(t[0-9a-f]{16}|code:\S{1,40})$/

const isRecord = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string'
const isFilled = (value: unknown): value is string => isText(value) && value !== ''
const isDay = (value: unknown): value is string => isText(value) && isYmd(value)
const isMonthText = (value: unknown): value is string => isText(value) && isMonth(value)
const isWhole = (value: unknown): value is number => Number.isSafeInteger(value)
const isCount = (value: unknown): value is number => isWhole(value) && value >= 0
const isCountOrNull = (value: unknown): value is number | null => value === null || isCount(value)
const isWonOrNull = (value: unknown): value is number | null => value === null || isWhole(value)
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(isText)
const isOneOf = <T>(list: readonly T[], value: unknown): value is T => (list as readonly unknown[]).includes(value)
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/** 부르고 실패(오류 답 · 던짐)를 번호 하나로 바꾼다. consultingNotes · consultingFiles도 쓴다 */
export async function askConsult(code: ErrorCode, run: () => PromiseLike<Reply>): Promise<unknown> {
  let reply: Reply
  try {
    reply = await run()
  } catch (cause) {
    throw new ConsultStoreError(code, { cause })
  }
  if (reply.error) throw new ConsultStoreError(code, { cause: reply.error, missing: isRecord(reply.error) && MISSING_CODES.includes(reply.error.code) })
  return reply.data
}

/** 함수 하나를 부른다. 답이 줄 목록이 아니면 실패다 */
async function askRows(client: Client, fn: string, args: Row): Promise<unknown[]> {
  const data = await askConsult(READ, () => client.rpc(fn, args))
  if (!Array.isArray(data)) throw new ConsultStoreError(READ)
  return data as unknown[]
}

/** 의원을 size곳씩 나눠 한꺼번에 두 묶음까지 읽는다. blank = 답에 줄이 없는 의원의 값(없으면 실패 — 빈 값으로 바꾸지 않는다) */
async function readMany<T>(client: Client, fn: string, ids: readonly string[], size: number, span: Row, toOne: (id: string, row: Row) => T | null, blank?: () => T): Promise<ConsultRead<T>> {
  const all = [...new Set(ids)]
  const batches = Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size))
  const read = new Map<string, T>()
  let missing = false

  async function readBatch(batch: string[]): Promise<void> {
    try {
      const rows = await askRows(client, fn, { p_hospital_ids: batch, ...span })
      const given = new Map(rows.flatMap((row): [unknown, unknown][] => (isRecord(row) ? [[row.hospital_id, row.row]] : [])))
      for (const id of batch) {
        const row = given.get(id)
        const one = !given.has(id) ? (blank?.() ?? null) : isRecord(row) ? toOne(id, row) : null
        if (one !== null) read.set(id, one)
      }
    } catch (error) {
      // 그 묶음의 의원은 아래에서 failed가 된다
      if (error instanceof ConsultStoreError && error.missing) missing = true
    }
  }

  let next = 0
  const work = async () => {
    while (next < batches.length) await readBatch(batches[next++]!)
  }
  await Promise.all(Array.from({ length: AT_ONCE }, work))

  const failed = all.filter((id) => !read.has(id))
  const ok = Object.fromEntries(all.flatMap((id) => (read.has(id) ? [[id, read.get(id)!]] : []))) as Record<string, T>
  return { ok, failed, code: failed.length === 0 ? null : READ, missing }
}

/** 있어야 할 목록이 모두 목록일 때만. 하나라도 아니면 null(함수 답이 약속과 다름 → 그 의원 실패) */
function listsOf<K extends string>(row: Row, keys: readonly K[]): Record<K, unknown[]> | null {
  return keys.every((key) => Array.isArray(row[key])) ? (row as Record<K, unknown[]>) : null
}

const recordsIn = (rows: readonly unknown[]): Row[] => rows.filter(isRecord)
const cellsIn = (rows: readonly unknown[], length: number): Cells[] => rows.filter((row): row is unknown[] => Array.isArray(row) && row.length === length)

// ── 날 숫자 ──────────────────────────────────────────────────

type SaleDay = Pick<DayRow, 'visits' | 'fresh' | 'revenue' | 'rough' | 'insured' | 'nonPay' | 'other'>
type StatDay = Pick<DayRow, 'first90' | 'cohort' | 'back7' | 'back14' | 'back30' | 'partial'> & { visits: number; fresh: number }
const NO_SALE: SaleDay = { visits: null, fresh: null, revenue: null, rough: false, insured: null, nonPay: null, other: null }
const NO_STAT = { first90: null, cohort: null, back7: null, back14: null, back30: null, partial: false }

/** [날, 내원, 신환, 재진, 총진료비, 공단, 비급여, 본인부담, 기타, 확인 필요, 나눔 확인 필요, 참고 금액]. 매출 · 나눔은 매출 탭 규칙(dayRevenue · splitDay) 그대로 */
function saleOf(cells: Cells): SaleDay | null {
  const [day, visits, newPatients, returnVisits, total, insurer, noncovered, copay, otherTotal, unconfirmed, splitUnconfirmed, roughTotal] = cells
  if (!isDay(day) || !isCountOrNull(visits) || !isCountOrNull(newPatients) || !isCountOrNull(returnVisits)) return null
  if (!isWonOrNull(total) || !isWonOrNull(insurer) || !isWonOrNull(noncovered) || !isWonOrNull(copay) || !isWonOrNull(otherTotal) || !isWonOrNull(roughTotal)) return null
  if (typeof unconfirmed !== 'boolean' || typeof splitUnconfirmed !== 'boolean') return null
  // 수납 네 칸(현금 · 카드 · 이체 · 미수)은 답에 없고 두 규칙도 보지 않는다
  const unused = { cash: null, card: null, transfer: null, receivableIn: null }
  const row: RevenueDayRow = { date: day, visits, newPatients, returnVisits, total, insurer, noncovered, copay, otherTotal, unconfirmed, splitUnconfirmed, roughTotal, ...unused }
  const split = splitDay(row)
  return {
    visits,
    fresh: newPatients,
    revenue: dayRevenue(row),
    rough: total === null && roughTotal !== null,
    insured: split?.covered ?? null,
    nonPay: split?.noncovered ?? null,
    other: split?.other ?? null,
  }
}

/** [날, 덜 참, 내원, 신환, 재진, 모름, 90일초진, 무리, 7일, 14일, 30일]. 90일초진 · 30일은 옛 저장값에 없을 수 있고, 재방문 null은 집계 중이다 */
function statOf(cells: Cells): StatDay | null {
  const [, partial, visits, fresh, returning, unknown, first90, cohort, back7, back14, back30] = cells
  if (typeof partial !== 'boolean' || !isCount(visits) || !isCount(fresh) || !isCount(returning) || !isCount(unknown) || !isCountOrNull(first90)) return null
  if (!isCount(cohort) || !isCountOrNull(back7) || !isCountOrNull(back14) || !isCountOrNull(back30)) return null
  if ([back7, back14, back30].some((back) => back !== null && back > cohort)) return null
  return { visits, fresh, first90, cohort, back7, back14, back30, partial }
}

/** [날, 내원, 신환, 90일초진, 재진, 블락, 물리치료, 신환 다음 예약, 90일초진 다음 예약, 신환 블락, 90일초진 블락, 재진 블락, 미수 건수, 미수 금액] */
function sunapOf(cells: Cells): SunapRow | null {
  const counts = cells.slice(1)
  if (!counts.every(isCount)) return null
  const [visits, fresh, first90, back, block, pt, rsvFresh, rsvFirst90, blockFresh, blockFirst90, blockBack] = counts as [number, number, number, number, number, number, number, number, number, number, number]
  return { visits, fresh, first90, back, block, pt, rsvFresh, rsvFirst90, blockFresh, blockFirst90, blockBack }
}

/** 날 → 값. 모양이 틀린 줄과 기간 밖 날은 뺀다 */
function byDay<T>(rows: readonly unknown[], length: number, { from, to }: DateRange, toOne: (cells: Cells) => T | null): Map<string, T> {
  const days = new Map<string, T>()
  for (const cells of cellsIn(rows, length)) {
    const [day] = cells
    const one = isDay(day) && day >= from && day <= to ? toOne(cells) : null
    if (one !== null) days.set(day as string, one)
  }
  return days
}

/** 내원 · 신환은 통계 저장값이 먼저, 없으면 매출 값(둘을 섞지 않는다) */
function dayOf(day: string, sale: SaleDay = NO_SALE, stat: StatDay | undefined, sunap: SunapRow | null): DayRow {
  const { visits, fresh } = stat ?? sale
  const back = visits === null || fresh === null ? null : Math.max(0, visits - fresh)
  return { day, ...NO_STAT, ...sale, ...stat, back, sunap }
}

const apptOf = (cells: Cells): ApptRow[] => {
  const [day, kindId, kind, n, came, noshow, cancel, moved] = cells
  const ok = isDay(day) && isFilled(kindId) && isFilled(kind) && isCount(n) && isCount(came) && isCount(noshow) && isCount(cancel) && isCount(moved)
  return ok ? [{ day, kindId, kind, n, came, noshow, cancel, moved }] : []
}

function seriesOf(id: string, row: Row, span: DateRange): ClinicSeries | null {
  const lists = listsOf(row, ['sales', 'stats', 'sunap', 'appts', 'covers'])
  if (lists === null) return null
  const sales = byDay(lists.sales, 12, span, saleOf)
  const stats = byDay(lists.stats, 11, span, statOf)
  const sunap = byDay(lists.sunap, 14, span, sunapOf)
  const days = [...new Set([...sales.keys(), ...stats.keys(), ...sunap.keys()])].sort().map((day) => dayOf(day, sales.get(day), stats.get(day), sunap.get(day) ?? null))
  return {
    id,
    ...span,
    days,
    appts: cellsIn(lists.appts, 8).flatMap(apptOf),
    // 읽은 날 안으로 자른다: 안 읽은 날을 '불러왔는데 줄이 없는 날 = 쉰 날'로 세지 않게
    covers: cellsIn(lists.covers, 2).flatMap(([a, b]) => {
      if (!isDay(a) || !isDay(b)) return []
      const [from, to] = [a > span.from ? a : span.from, b < span.to ? b : span.to]
      return from <= to ? [{ from, to }] : []
    }),
    lastDay: days.findLast(({ visits, revenue }) => (visits ?? 0) !== 0 || (revenue ?? 0) !== 0)?.day ?? null,
  }
}

/** 날 숫자(800일까지). 여섯 곳씩 나눠 부르고, 실패한 묶음의 의원만 failed다 */
export function readSeries(client: Client, ids: readonly string[], from: string, to: string): Promise<ConsultRead<ClinicSeries>> {
  return readMany(client, 'consulting_series', ids, SERIES_BATCH, { p_from: from, p_to: to }, (id, row) => seriesOf(id, row, { from, to }))
}

// ── 의원 정보 묶음 ───────────────────────────────────────────

const isHours = (value: unknown): value is DayHours[] => Array.isArray(value) && value.length === 7 && value.every((day: unknown) => dayProblem(day as DayHours) === null)
const isCond = (value: unknown): value is RxCond => isRecord(value) && isText(value.code) && isTexts(value.unless)

const memberOf = ({ id, job, employment, weekly_hours: weeklyHours, hired_on: hiredOn, left_on: leftOn }: Row): ClinicMember[] =>
  isFilled(id) && isOneOf(STAFF_JOBS, job) && isOneOf(EMPLOYMENTS, employment) && typeof weeklyHours === 'number' && weeklyHours >= 0 && isDay(hiredOn) && (leftOn === null || isDay(leftOn))
    ? [{ id, job, employment, weeklyHours, hiredOn, leftOn }]
    : []

function entryOf(value: unknown): IncentiveEntry | null {
  if (!isRecord(value)) return null
  const { ruleId, name, method, unitAmount, percent, count, sales } = value
  if (!(ruleId === null || isFilled(ruleId)) || !isText(name) || !isOneOf(INCENTIVE_METHODS, method)) return null
  if (!isCountOrNull(unitAmount) || !(percent === null || (typeof percent === 'number' && percent >= 0 && percent <= 100))) return null
  return isCountOrNull(count) && isCountOrNull(sales) ? { ruleId, name, method, unitAmount, percent, count, sales } : null
}

type Line = Pick<PayLine, 'month' | 'staffId' | 'amounts' | 'incentives' | 'adjust'>
function lineOf({ month, staff_id: staffId, amounts, incentives, adjust }: Row): Line[] {
  if (!isMonthText(month) || !(staffId === null || isFilled(staffId)) || !isRecord(amounts) || !Object.values(amounts).every(isCount) || !Array.isArray(incentives) || !isWhole(adjust)) return []
  const entries = incentives.flatMap((one: unknown) => entryOf(one) ?? [])
  return entries.length === incentives.length ? [{ month, staffId, amounts: amounts as Record<string, number>, incentives: entries, adjust }] : []
}

// 급여 항목: 설정 줄이 없거나 틀리면 직원 탭과 같은 기본 항목
function payItemsOf(value: unknown): PayItem[] {
  const list = Array.isArray(value) ? (value as unknown[]) : null
  const items = (list ?? []).flatMap((item): PayItem[] => {
    if (!isRecord(item)) return []
    const { id, name, kind, base, removedFrom } = item
    const ok = isFilled(id) && isText(name) && (kind === 'amount' || kind === 'incentive') && typeof base === 'boolean' && (removedFrom === null || isMonthText(removedFrom))
    return ok ? [{ id, name, kind, base, removedFrom }] : []
  })
  return items.length === list?.length ? items : DEFAULT_PAY_ITEMS.map((item) => ({ ...item }))
}

/**
 * 달마다 급여. staff는 그달 모든 줄의 합이다(직원 탭 laborCost와 같음 — 직원이 지워진 줄도, 0원 밑인 줄도 그대로 더한다).
 * byJob은 지금 직원 목록에서 직군을 아는 줄만이라 합이 staff보다 적을 수 있다. count = 그달 급여 줄이 있는 사람 수.
 * 급여 줄이 없는 달은 회사 부담금만 있어도 뺀다(부담금만으로는 그달 급여를 모른다)
 */
function payOf(rows: readonly unknown[], employer: readonly unknown[], items: readonly PayItem[], members: readonly ClinicMember[]): MonthPay[] {
  const jobs = new Map(members.map(({ id, job }) => [id, job]))
  const costs = new Map(cellsIn(employer, 2).flatMap(([month, won]): [string, number][] => (isMonthText(month) && isCount(won) ? [[month, won]] : [])))
  const months = new Map<string, Line[]>()
  for (const line of recordsIn(rows).flatMap(lineOf)) months.set(line.month, [...(months.get(line.month) ?? []), line])
  return [...months].sort(([a], [b]) => byText(a, b)).map(([month, lines]) => {
    const byJob: Partial<Record<StaffJob, JobPay>> = {}
    const counted = new Set<string>()
    let staff = 0
    for (const line of lines) {
      const { total } = lineTotal(line, items, month)
      staff += total
      const job = line.staffId === null ? undefined : jobs.get(line.staffId)
      if (job === undefined) continue
      const sum = byJob[job] ?? { count: 0, total: 0 }
      byJob[job] = { count: sum.count + (counted.has(line.staffId!) ? 0 : 1), total: sum.total + total }
      counted.add(line.staffId!)
    }
    return { month, staff, employer: costs.get(month) ?? null, byJob }
  })
}

const planOf = ({ staff_id: staffId, from_day: from, week: value, sat_rotation: sat }: Row): ScheduleWeekPlan[] => {
  const week = checkWeek(value)
  return isFilled(staffId) && isDay(from) && week !== null && isOneOf(SAT_ROTATIONS, sat) ? [{ staffId, from, week, sat }] : []
}

const groupOf = ({ id, name, codes, out_codes, cond, sort_order: sortOrder }: Row): StatsRxGroup[] => {
  const out = out_codes ?? []
  const conds = cond ?? []
  if (!isText(id) || !isText(name) || !isTexts(codes) || !isWhole(sortOrder) || !isTexts(out) || !Array.isArray(conds) || !conds.every(isCond)) return []
  return [{ id, name, codes, out, cond: conds, sortOrder }]
}

function goalOf({ month, visits, new_patients, revenue }: Row): ClinicGoal[] {
  const value = (cell: unknown, max: number) => (isCount(cell) && cell <= max ? cell : null)
  return isMonthText(month) ? [{ month, visits: value(visits, GOAL_COUNT_MAX), fresh: value(new_patients, GOAL_COUNT_MAX), revenue: value(revenue, GOAL_REVENUE_MAX) }] : []
}

const adOf = ({ month, amount }: Row): AdCost[] => (isMonthText(month) && isCount(amount) ? [{ month, amount }] : [])
const offOf = ([day, doctorId, part]: Cells): ClinicFacts['offs'] =>
  isDay(day) && isFilled(doctorId) && (part === null || part === 'am' || part === 'pm') ? [{ day, doctorId, part }] : []

function factsOf(id: string, row: Row): ClinicFacts | null {
  const lists = listsOf(row, ['doctors', 'members', 'pay', 'employer', 'plans', 'groups', 'goals', 'ads', 'offs', 'saves'])
  const { joined_on: joinedOn, emr, hours, closed_dates: closedDates, sunap } = row
  if (lists === null || !isDay(joinedOn)) return null
  const hoursSaved = isHours(hours)
  const members = recordsIn(lists.members).flatMap(memberOf)
  const groups = recordsIn(lists.groups).flatMap(groupOf).sort((a, b) => a.sortOrder - b.sortOrder)
  // 수납일지가 고른 묶음 id → 통계 저장본이 쓰는 묶음 열쇠. 지운 묶음이거나 처방이 없으면 null
  const keyOf = (groupId: unknown) => groupDefs(groups.filter((group) => group.id === groupId))[0]?.id ?? null
  return {
    id,
    joinedOn,
    emr: isEmrKind(emr) ? emr : null,
    hours: hoursSaved ? hours : [...DEFAULT_HOURS],
    hoursSaved,
    closedDates: Array.isArray(closedDates) ? closedDates.filter(isDay) : [],
    doctors: recordsIn(lists.doctors).flatMap(({ id: doctorId, name }) => (isFilled(doctorId) && isFilled(name) ? [{ id: doctorId, name }] : [])),
    members,
    pay: payOf(lists.pay, lists.employer, payItemsOf(row.pay_items), members),
    plans: recordsIn(lists.plans).flatMap(planOf),
    groups,
    blockKey: isRecord(sunap) ? keyOf(sunap.block_group) : null,
    ptKey: isRecord(sunap) ? keyOf(sunap.pt_group) : null,
    goals: recordsIn(lists.goals).flatMap(goalOf),
    ads: recordsIn(lists.ads).flatMap(adOf),
    offs: cellsIn(lists.offs, 3).flatMap(offOf),
    saves: Object.fromEntries(cellsIn(lists.saves, 2).filter(([key, asOf]) => isSnapshotKey(key) && isDay(asOf))) as Record<string, string>,
  }
}

/** 병원 정보 · 직원 수 · 급여 합 · 묶음 · 목표 · 광고비 · 근무표 · 휴무 · 저장본 날짜. 여섯 곳씩 나눠 부른다 */
export function readFacts(client: Client, ids: readonly string[], from: string, to: string): Promise<ConsultRead<ClinicFacts>> {
  return readMany(client, 'consulting_facts', ids, SERIES_BATCH, { p_from: from, p_to: to }, factsOf)
}

// ── 열두 달 저장본 ───────────────────────────────────────────
// 저장할 때 lib/payload/board 검사를 이미 지난 조각이라, 여기서는 쓰는 칸이 있는지만 본다. 그 탭을 세지 못한 저장본은 null이다

const hasCounts = (value: unknown, keys: readonly string[]): value is Row => isRecord(value) && keys.every((key) => isCount(value[key]))
const freshOf = (value: unknown): FreshCounts | null => (hasCounts(value, ['n', 'd7', 'd14', 'd30', 'later']) ? (value as FreshCounts) : null)
const keepOf = (value: unknown): KeepCounts | null => (hasCounts(value, ['n', 'kept']) ? (value as KeepCounts) : null)
const flowOf = (value: unknown): FlowMonth | null => (hasCounts(value, ['active', 'fresh', 'back', 'stay', 'lost']) && typeof value.partial === 'boolean' ? (value as FlowMonth) : null)
const isLine = (value: unknown): value is RxLineTotals =>
  hasCounts(value, ['patients', 'newPatients', 'visits', 'returning', 'cohort', 'back7', 'back14', 'back30', 'once']) && isCountOrNull(value.prevVisits)
const entriesOf = (value: unknown): [string, unknown][] => (isRecord(value) ? Object.entries(value) : [])

type Doctor = Omit<MonthDoctor, 'key' | 'revisit'>
const doctorOf = ({ name, patients, newPatients: fresh, visits, days, amount, nonPay }: Row): Doctor[] =>
  isText(name) && isCount(patients) && isCount(fresh) && isCount(visits) && isCount(days) && isWonOrNull(amount) && isWonOrNull(nonPay)
    ? [{ name, patients, fresh, visits, days, amount, nonPay }]
    : []

const countKey = (visits: number, fresh: number) => `${visits}|${fresh}`
/** 한 번만 나온 셈 글 → 그 줄. 둘 이상이면 어느 분인지 몰라 뺀다 */
function onlyOnes<T>(rows: readonly (readonly [string, T])[]): Map<string, T> {
  const seen = new Map<string, T | null>()
  for (const [key, row] of rows) seen.set(key, seen.has(key) ? null : row)
  return new Map([...seen].flatMap(([key, row]) => (row === null ? [] : [[key, row] as const])))
}

/**
 * 원장님 줄마다 통계 저장본의 열쇠('d:' + 접수 원장님 코드)를 잇는다. 저장본에는 코드와 이름의 짝이 없어서 내원 · 신환 수가
 * 양쪽에서 한 줄뿐일 때만 잇고, '진료의 미지정' · 빈 이름은 잇지 않으며, 한 이름은 한 원장님에게만 붙인다.
 * 근원: components/stats/board/sources.ts의 doctorsOf · namesByCount(내보내지 않는 함수, AC-10026.1 · AC-10027.6)
 */
function doctorsOf(docs: unknown, docKeys: unknown, byDoc: unknown): MonthDoctor[] {
  const doctors = Array.isArray(docs) ? recordsIn(docs).flatMap(doctorOf) : []
  const codes = new Map<string, string>()
  for (const { key, code, now } of Array.isArray(docKeys) ? recordsIn(docKeys) : []) {
    const id = isText(key) && isDocKey(key) ? key : isFilled(code) ? docKey(code) : null // 열쇠를 합치기 전 판은 code 칸
    if (id === null || codes.has(id) || !isRecord(now) || !isCount(now.visits) || !isCount(now.newPatients)) continue
    codes.set(id, countKey(now.visits, now.newPatients))
  }
  const keys = onlyOnes([...codes].map(([id, count]) => [count, id] as const))
  const named = onlyOnes(doctors.filter(({ name }) => name.trim() !== '' && name !== NO_DOCTOR).map((doctor) => [countKey(doctor.visits, doctor.fresh), doctor] as const))
  const keyOf = new Map<Doctor, string>()
  const used = new Set<string>()
  for (const [count, id] of keys) {
    const doctor = named.get(count)
    if (doctor === undefined || used.has(doctor.name)) continue
    used.add(doctor.name)
    keyOf.set(doctor, id)
  }
  return doctors.map((doctor) => {
    const key = keyOf.get(doctor) ?? null
    return { key, ...doctor, revisit: key !== null && isRecord(byDoc) ? freshOf(byDoc[key]) : null }
  })
}

function monthBoardOf(value: unknown): MonthBoard[] {
  if (!isRecord(value)) return []
  const { period_key: key, as_of: asOf, span, docs, doc_keys: docKeys, fresh, keep, flow, lines, mix } = value
  if (!isText(key) || !MONTH_KEY.test(key) || !isDay(asOf) || !isRecord(span) || !isDay(span.from)) return []
  // 열쇠 m01~m12는 해가 없다 → 실제 달은 센 기간의 첫날에서(의원 비교 source.ts와 같음)
  const month = monthOf(span.from)
  if (month.slice(5) !== key.slice(1)) return []
  const both = isRecord(fresh) ? fresh : {}
  return [
    {
      month,
      asOf,
      full: asOf >= monthRange(month).to,
      doctors: doctorsOf(docs, docKeys, both.byDoc),
      fresh: freshOf(both.all),
      keep: keepOf(keep),
      lines: Object.fromEntries(entriesOf(lines).filter((one): one is [string, RxLineTotals] => LINE_KEY.test(one[0]) && isLine(one[1]))),
      mix: Object.fromEntries(
        entriesOf(mix).flatMap(([line, cell]): [string, [number, number]][] => (Array.isArray(cell) && cell.length === 2 && isCount(cell[0]) && isWhole(cell[1]) ? [[line, [cell[0], cell[1]]]] : [])),
      ),
      flow: isRecord(flow) ? flowOf(flow[month]) : null,
    },
  ]
}

/** 열두 달 저장본에서 흐름에 쓰는 칸, 달 차례. 세 곳씩 나눠 부른다. 저장본이 없는 의원은 답에 줄이 없어 빈 목록이다(실패 아님) */
export function readMonths(client: Client, ids: readonly string[]): Promise<ConsultRead<MonthBoard[]>> {
  const toMonths = (_id: string, row: Row) => listsOf(row, ['months'])?.months.flatMap(monthBoardOf).sort((a, b) => byText(a.month, b.month)) ?? null
  return readMany(client, 'consulting_months', ids, MONTHS_BATCH, {}, toMonths, () => [])
}

// ── 저장본 하나 · 주차별 주사 ────────────────────────────────

/**
 * 의원 하나 · 기간 열쇠 하나의 board 저장본(많아야 한 줄). 의원 비교 readSnapshotPart와 같은 줄(검사 savedOf를 지난 것만)이라
 * useCompareStats의 snapshot 읽기 자리에 끼울 수 있다. 모양이 틀린 줄은 없는 저장본으로 본다. 실패 ConsultStoreError
 */
export async function readClinicBoard(client: Client, hospitalId: string, periodKey: SnapshotKey): Promise<SavedSnapshotRow[]> {
  if (!isSnapshotKey(periodKey) || periodKey === 'all') throw new ConsultStoreError(READ)
  const rows = await askRows(client, 'consulting_board', { p_hospital_id: hospitalId, p_key: periodKey })
  return rows
    .flatMap((value) => (isRecord(value) && value.hospital_id === hospitalId ? savedOf(value.row) : []))
    .filter((row) => row.part === 'board' && row.key === periodKey)
}

// 근원: lib/storage/injWeeks.ts의 savedOf(내보내지 않는 함수)와 같은 검사. consulting_inj 답에는 저장 시각이 없어 savedAt은 빈 글이다
function injOf(row: unknown): InjWeekSaved[] {
  if (!isRecord(row) || !isText(row.grp) || !GROUP_KEY.test(row.grp)) return []
  const body = validateInjWeekSave(row.page)
  if (body === null || body.month.month !== row.month || body.month.to !== row.loaded_to) return []
  const { group, month, previous, fates, fees, cohort } = body
  return [{ month: month.month, grp: row.grp, group, savedAt: isText(row.updated_at) ? row.updated_at : '', page: { month, previous, fates, fees, ...(cohort === undefined ? {} : { cohort }) } }]
}

/** 의원 하나의 주차별 주사 저장본, 달 차례(같은 달은 묶음 열쇠 차례). 실패 ConsultStoreError */
export async function readInjWeeks(client: Client, hospitalId: string): Promise<InjWeekSaved[]> {
  const rows = await askRows(client, 'consulting_inj', { p_hospital_id: hospitalId })
  return rows
    .flatMap((value) => (isRecord(value) && value.hospital_id === hospitalId ? injOf(value.row) : []))
    .sort((a, b) => byText(a.month, b.month) || byText(a.grp, b.grp))
}
