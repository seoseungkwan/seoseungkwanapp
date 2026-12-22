import { revenueTabs, type RevenueInput } from '@/components/stats/revenueView'
import { groupKey } from '@/components/stats/treatmentView'
import type { StatsRange } from '@/components/stats/view'
import type { RevenueTotals } from '@/lib/analytics/board/revenue'
import { addMonths, compareYmd, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { dayRevenue, isWorkDay, perVisit, sumPeriod } from '@/lib/revenue/summary'
import { groupTreatments } from '@/lib/revenue/treatments'
import { monthRevenue } from '@/lib/staff/pay'
import type { DateRange } from '@/types/dates'
import type { RevenueCodeRow, RevenueDayRow } from '@/types/revenue'
import type { RxGroup, StatsRxGroup } from '@/types/rxGroups'
import type { BoardSources, ClinicHours, StaffMonth } from './index'

// 매출 탭 모으기(spec stats-board design.md §2, TASK-12): 화면 자료(BoardSources) → 이 탭 카드 모델이 읽는 합계 조각(slice). slice는 합계만이다(받는 HTML이 그대로 담는다).
// - days: 매출 날 줄(RevenueInput)의 기간 합. 셈은 지금 revenueView와 같다 — 보는 기간 = 기간 첫날 ~ 마지막 끝난 날, 그날 매출 = dayRevenue,
//   바로 전 기간 · 작년 같은 때는 두 기간을 모두 저장했고 진료한 날이 있을 때만(revenueView mainPair · comparedOf와 같은 규칙), 추이 칸은 revenueTabs 막대 그대로
// - treatments: 치료별 매출(revenueView 치료별 탭과 같은 groupTreatments 셈) + 묶음 열쇠(통계 탭 groupKey, 그 밖 처방 = 'rest')
// - codes · prices: 묶음에 든 처방 코드만 'code:' 앞말을 붙여 둔다(9자리 약 코드가 차트번호 모양으로 걸리지 않게)
// - labor · material · hours: 직원 탭 급여 · 재고 탭 단가 · 병원 정보 진료시간으로 브라우저가 센다
// - bit: 이 기기 Worker 'board' 답(또는 저장본 board)의 매출 탭 합계 그대로

/** 기간 합 하나. wd* = 요일(월~일) 일곱 칸: wdDays 진료한 날 · wdRev 매출 · wdVisits 접수 건수(아는 날만) · wdPvRev 그 날들의 매출(건당 분자) */
export type RevenueDaySums = {
  total: number
  workDays: number
  visits: number | null
  perVisit: number | null
  wdDays: number[]
  wdRev: number[]
  wdVisits: number[]
  wdPvRev: number[]
  split: { covered: number; insurer: number; selfPay: number; noncovered: number; other: number; splitTotal: number } | null
  /** 나눔을 못 한 날 수(있으면 나눔 몫을 견주지 않는다) */
  noSplit: number
  pay: { card: number; transfer: number; cash: number } | null
  receivable: number | null
}
export type RevenuePairSums = { now: RevenueDaySums; before: RevenueDaySums }
export type RevenueTrend = { unit: 'day' | 'week' | 'month'; labels: string[]; values: (number | null)[]; partialLast: boolean }
export type RevenueDays = {
  name: string // 보는 기간 이름('최근 30일' · '2026년 11월')
  now: RevenueDaySums
  main: (RevenuePairSums & { name: string }) | null // 바로 전 기간(name = 비교 이름)
  yoy: RevenuePairSums | null // 작년 같은 때(고른 기간만)
  trend: RevenueTrend // 매출 추이 칸(만 원, revenueTabs 매출 막대)
  perVisitTrend: (number | null)[] // 건당 진료비 칸(천 원, revenueTabs 건당 막대)
}
/** 치료별 매출 줄: key = 묶음 열쇠(그 밖 처방 'rest'), amount null = 금액을 모르는 코드뿐 */
export type RevenueTreatment = { key: string; name: string; amount: number | null; count: number; rest: boolean; missing: boolean }
export type RevenueCodeSum = { code: string; count: number; amount: number }
export type RevenuePrices = { months: string[]; partialLast: boolean; series: { code: string; name: string; values: (number | null)[] }[] }
export type RevenueLaborSide = { months: string[]; pay: number; rev: number }
export type RevenueMaterial = { key: string; name: string; amount: number; cost: number }

export type RevenueSlice = {
  days: RevenueDays | null
  treatments: RevenueTreatment[] | null
  codes: RevenueCodeSum[]
  prices: RevenuePrices | null
  labor: { now: RevenueLaborSide | null; before: RevenueLaborSide | null } | null
  material: RevenueMaterial[] | null
  hours: number[] | null // 요일(월~일)마다 진료 분(점심 빼고, 휴진 0)
  bit: RevenueTotals | null
}

const PRICE_MONTHS = 12
const REST_KEY = 'rest'
const MID_DAY = '15'
const WEEKDAYS = 7

type SavedDay = RevenueInput['days'][number]
type Unit = RevenueTrend['unit']

const upper = (code: string) => code.trim().toUpperCase()
const codeKey = (code: string) => `code:${upper(code)}`
const zeros = () => Array.from({ length: WEEKDAYS }, () => 0)
const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const shortDay = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`
const slotLabel = (key: string) => (key.length === 10 ? shortDay(key) : key)

// ── 매출 날 숫자(revenueView와 같은 셈) ──────────────────────

const rowsIn = (byDay: ReadonlyMap<string, SavedDay>, span: DateRange) => eachDay(span).flatMap((day) => byDay.get(day) ?? [])
const savedAll = (byDay: ReadonlyMap<string, SavedDay>, span: DateRange) => eachDay(span).every((day) => byDay.has(day))

const CLOSED_RUN = 10
/**
 * 의사랑 매출은 쉰 날 줄이 없다(비트는 0원 줄이 있다). 합친 자료로 셀 때 내원 줄도 매출 줄도 없는 날은 쉰 날로 본다 — 이어서 열흘을 넘으면
 * 안 불러온 것으로 보고 그 기간을 견주지 않는다(specs/uis-helper REQ-18119, 7 매출이 왜 늘고 줄었나)
 */
function savedOrClosed(byDay: ReadonlyMap<string, SavedDay>, span: DateRange, visited: ReadonlySet<string>): boolean {
  let run = 0
  for (const day of eachDay(span)) {
    if (byDay.has(day)) {
      run = 0
      continue
    }
    run += 1
    if (visited.has(day) || run > CLOSED_RUN) return false
  }
  return true
}
/** 의사랑 합친 자료일 때만: 환자가 온 날들 */
const visitedDays = (src: BoardSources) => ((src.uis ?? null) === null ? null : new Set((src.days ?? []).filter((row) => row.totals.patients > 0).map((row) => row.day)))

function daySums(byDay: ReadonlyMap<string, SavedDay>, span: DateRange): RevenueDaySums | null {
  const rows = rowsIn(byDay, span)
  const sum = sumPeriod(rows, span)
  if (sum === null) return null
  const wdDays = zeros()
  const wdRev = zeros()
  const wdVisits = zeros()
  const wdPvRev = zeros()
  const pay = { card: 0, transfer: 0, cash: 0 }
  let receivable = 0
  for (const row of rows) {
    const revenue = dayRevenue(row) ?? 0
    const wd = weekdayOf(row.date) - 1
    wdRev[wd] += revenue
    if (isWorkDay(row)) wdDays[wd] += 1
    if (row.visits !== null) {
      wdVisits[wd] += row.visits
      wdPvRev[wd] += revenue
    }
    pay.card += row.card ?? 0
    pay.transfer += row.transfer ?? 0
    pay.cash += row.cash ?? 0
    receivable += row.receivableIn ?? 0
  }
  const { covered, insurer, selfPay, noncovered, other, splitTotal } = sum
  return {
    total: sum.total,
    workDays: sum.workDays,
    visits: sum.visits,
    perVisit: perVisit(sum),
    wdDays,
    wdRev,
    wdVisits,
    wdPvRev,
    split:
      covered === null || insurer === null || selfPay === null || noncovered === null || other === null || splitTotal === null
        ? null
        : { covered, insurer, selfPay, noncovered, other, splitTotal },
    noSplit: sum.noSplitDays.length,
    pay: rows.length === 0 ? null : pay,
    receivable: rows.length === 0 ? null : receivable,
  }
}

// revenueView mainPair와 같은 규칙: 12개월은 끝나지 않은 달과 작년 같은 달을 양쪽에서 뺀다
function mainPair(range: StatsRange, lastDay: string, view: DateRange): { now: DateRange; before: DateRange; name: string } | null {
  if (range.period !== '12m') return { now: view, before: { from: range.previous.from, to: range.previous.to }, name: range.previous.name }
  const months = Array.from({ length: PRICE_MONTHS }, (_, i) => addMonths(monthOf(range.current.from), i))
  const kept = months.filter((month) => compareYmd(monthRange(month).to, lastDay) <= 0)
  const last = kept.at(-1)
  if (last === undefined) return null
  return {
    now: { from: range.current.from, to: monthRange(last).to },
    before: { from: range.previous.from, to: monthRange(addMonths(last, -PRICE_MONTHS)).to },
    name: kept.length === PRICE_MONTHS ? range.previous.name : `작년 같은 ${kept.length}달`,
  }
}

// revenueView comparedOf와 같은 규칙: 두 기간을 모두 저장했고 둘 다 진료한 날이 있어야 견준다
function pairSums(byDay: ReadonlyMap<string, SavedDay>, now: DateRange, before: DateRange, visited: ReadonlySet<string> | null): RevenuePairSums | null {
  const saved = (span: DateRange) => (visited === null ? savedAll(byDay, span) : savedOrClosed(byDay, span, visited))
  if (!saved(now) || !saved(before)) return null
  const a = daySums(byDay, now)
  const b = daySums(byDay, before)
  if (a === null || b === null || a.workDays === 0 || b.workDays === 0) return null
  return { now: a, before: b }
}

const unitOf = (range: StatsRange): Unit => (range.period === null ? range.bucket : range.period === '12m' ? 'month' : 'day')

function collectDays(input: RevenueInput, visited: ReadonlySet<string> | null): RevenueDays | null {
  const { range, lastDay } = input
  const view = { from: range.current.from, to: earlier(range.current.to, lastDay) }
  const byDay = new Map(input.days.filter((row) => dayRevenue(row) !== null).map((row) => [row.date, row]))
  const now = daySums(byDay, view)
  const tabs = revenueTabs(input)
  if (now === null || tabs.kind !== 'ready') return null
  const pair = mainPair(range, lastDay, view)
  const main = pair === null ? null : pairSums(byDay, pair.now, pair.before, visited)
  const shown = tabs.trend.buckets.filter((bucket) => bucket.blank !== 'future')
  const value = (bucket: (typeof shown)[number]) => (bucket.blank === 'no-data' ? null : (bucket.values[0] ?? null))
  return {
    name: range.name,
    now,
    main: main === null || pair === null ? null : { ...main, name: pair.name },
    yoy: range.lastYear === null ? null : pairSums(byDay, view, range.lastYear, visited),
    trend: { unit: unitOf(range), labels: shown.map((bucket) => slotLabel(bucket.key)), values: shown.map(value), partialLast: shown.at(-1)?.state === 'partial' },
    perVisitTrend: tabs.perVisit.buckets.filter((bucket) => bucket.blank !== 'future').map(value),
  }
}

// ── 치료별 매출 · 코드 ────────────────────────────────────

// revenueView oldMonthsOf와 같은 규칙: 보는 기간에 통째로 든 달 가운데 날 단위 처방 금액이 하루도 없고 옛 달 합계가 있는 달
function oldMonths(input: RevenueInput, view: DateRange): Set<string> {
  const withTotals = new Set(input.monthCodes.map((row) => row.month))
  const dayCodes = new Set(input.days.filter((row) => row.dayCodes).map((row) => row.date))
  const months = new Set<string>()
  for (let month = monthOf(view.from); compareYmd(`${month}-01`, view.to) <= 0; month = addMonths(month, 1)) {
    const whole = monthRange(month)
    const inside = compareYmd(whole.from, view.from) >= 0 && compareYmd(whole.to, view.to) <= 0
    if (inside && withTotals.has(month) && !eachDay(whole).some((day) => dayCodes.has(day))) months.add(month)
  }
  return months
}

// revenueView 치료별 탭이 groupTreatments에 넘기는 줄과 같다(금액이 빠진 줄이 섞인 코드는 아는 금액 + 금액 없는 빈 줄)
function treatmentRows(input: RevenueInput): RevenueCodeRow[] {
  const view = { from: input.range.current.from, to: earlier(input.range.current.to, input.lastDay) }
  const old = oldMonths(input, view)
  const day = input.codes.flatMap(({ code, count, amount, missing }): RevenueCodeRow[] => {
    const known: RevenueCodeRow = { code, name: null, count, amount }
    return missing ? [known, { code, name: null, count: 0, amount: null }] : [known]
  })
  return [...day, ...input.monthCodes.filter((row) => old.has(row.month))]
}

const ordered = <T extends RxGroup>(groups: readonly T[]): T[] => [...groups].sort((a, b) => a.sortOrder - b.sortOrder)

// 묶음 이름 → 통계 탭 묶음 열쇠(BoardData.clinic.groups와 같은 열쇠). 처방별 추세 묶음(rxGroups)을 먼저 본다
function keyOfName(src: BoardSources, groups: readonly StatsRxGroup[]): Map<string, string> {
  const keys = new Map<string, string>()
  for (const group of [...ordered(src.rxGroups), ...ordered(groups)]) {
    if (!keys.has(group.name) && group.codes.length > 0) keys.set(group.name, groupKey(group.codes, group))
  }
  return keys
}

function collectTreatments(src: BoardSources, input: RevenueInput): RevenueTreatment[] | null {
  const { groups } = input
  if (groups === 'reading' || groups === 'read-failed') return null
  const keys = keyOfName(src, groups)
  return groupTreatments(treatmentRows(input), groups).map((item) => ({
    key: item.rest ? REST_KEY : (keys.get(item.name) ?? REST_KEY),
    name: item.name,
    amount: item.missing && item.amount === 0 ? null : item.amount,
    count: item.count,
    rest: item.rest,
    missing: item.missing,
  }))
}

// 묶음에 든 코드(대문자). 묶음을 못 읽으면 처방별 추세 묶음만
function groupCodes(src: BoardSources, input: RevenueInput): Set<string> {
  const groups = input.groups === 'reading' || input.groups === 'read-failed' ? [] : input.groups
  return new Set([...src.rxGroups, ...groups].flatMap((group) => group.codes.map(upper)))
}

function collectCodes(input: RevenueInput, codes: ReadonlySet<string>): RevenueCodeSum[] {
  const sums = new Map<string, RevenueCodeSum>()
  for (const row of input.codes) {
    if (!codes.has(upper(row.code))) continue
    const key = codeKey(row.code)
    const sum = sums.get(key) ?? { code: key, count: 0, amount: 0 }
    sum.count += row.count
    sum.amount += row.amount
    sums.set(key, sum)
  }
  return [...sums.values()]
}

// 9 처방 단가: 마지막 끝난 날이 든 달까지 12달, 달마다 코드 금액 ÷ 건수(원 미만 버림). 금액을 모르는 줄은 빼고 센다
function collectPrices(input: RevenueInput, codes: ReadonlySet<string>): RevenuePrices {
  const last = monthOf(input.lastDay)
  const months = Array.from({ length: PRICE_MONTHS }, (_, i) => addMonths(last, i - PRICE_MONTHS + 1))
  const at = new Map(months.map((month, i) => [month, i]))
  const lines = new Map<string, { name: string | null; count: number[]; amount: number[] }>()
  for (const row of input.monthCodes) {
    const i = at.get(row.month)
    if (i === undefined || row.amount === null || !codes.has(upper(row.code))) continue
    const key = codeKey(row.code)
    const line = lines.get(key) ?? { name: null, count: months.map(() => 0), amount: months.map(() => 0) }
    if (row.name !== null && row.name.trim() !== '') line.name = row.name.trim()
    line.count[i] += row.count
    line.amount[i] += row.amount
    lines.set(key, line)
  }
  const series = [...lines].map(([code, line]) => ({
    code,
    name: line.name ?? `코드 ${code.slice('code:'.length)}`,
    values: line.count.map((count, i) => (count > 0 ? Math.floor(line.amount[i] / count) : null)),
  }))
  return { months, partialLast: compareYmd(monthRange(last).to, input.lastDay) > 0, series }
}

// ── 인건비 · 재료 원가 · 진료시간 ──────────────────────────

// 기간에 든 다 지난 달(그달 15일이 기간 안, 말일이 마지막 끝난 날 이전)마다 직원 탭 급여 합과 그달 매출. 급여 · 매출이 없는 달은 빠진다
function laborSide(span: DateRange, staff: readonly StaffMonth[], days: readonly RevenueDayRow[], lastDay: string): RevenueLaborSide | null {
  const side: RevenueLaborSide = { months: [], pay: 0, rev: 0 }
  for (let month = monthOf(span.from); compareYmd(`${month}-01`, span.to) <= 0; month = addMonths(month, 1)) {
    const mid = `${month}-${MID_DAY}`
    if (compareYmd(mid, span.from) < 0 || compareYmd(mid, span.to) > 0 || compareYmd(monthRange(month).to, lastDay) > 0) continue
    const pay = staff.find((row) => row.month === month)
    const rev = monthRevenue(days, month)
    if (pay === undefined || rev === null) continue
    side.months.push(month)
    side.pay += pay.pay
    side.rev += rev
  }
  return side.months.length === 0 ? null : side
}

// 16: 묶음마다 Σ(재고 단가 × 보는 기간 처방 건수). 총투여량(qty)을 아는 의사랑은 건수 대신 총투여량(원 미만 버림, 소수 셈 오차는 천분의 일에서 맞춘다). 코드는 sortOrder 순 첫 묶음에만 든다(groupTreatments와 같다). 단가 · 코드를 적은 물품이 있는 묶음만
function collectMaterial(input: RevenueInput, treatments: readonly RevenueTreatment[], src: BoardSources): RevenueMaterial[] | null {
  if (src.inventory === null) return null
  if (input.groups === 'reading' || input.groups === 'read-failed') return null
  const firstGroup = new Map<string, string>()
  for (const group of ordered(input.groups)) for (const code of group.codes) if (!firstGroup.has(upper(code))) firstGroup.set(upper(code), group.name)
  const counts = new Map<string, number>()
  for (const row of treatmentRows(input)) counts.set(upper(row.code), (counts.get(upper(row.code)) ?? 0) + row.count)
  const doses = new Map<string, number>()
  for (const { code, qty } of input.codes) if (qty !== undefined) doses.set(upper(code), (doses.get(upper(code)) ?? 0) + qty)
  const costs = new Map<string, number>()
  for (const item of src.inventory) {
    if (item.hidden || item.bitCode === null || item.unitPrice === null) continue
    const code = upper(item.bitCode)
    const name = firstGroup.get(code)
    if (name === undefined) continue
    const dose = doses.get(code)
    const cost = dose === undefined ? item.unitPrice * (counts.get(code) ?? 0) : Math.round(item.unitPrice * dose * 1000) / 1000
    costs.set(name, (costs.get(name) ?? 0) + Math.floor(cost))
  }
  const lines = treatments.flatMap((line): RevenueMaterial[] => {
    const cost = costs.get(line.name)
    return line.rest || cost === undefined || line.amount === null || line.amount <= 0 ? [] : [{ key: line.key, name: line.name, amount: line.amount, cost }]
  })
  return lines.sort((a, b) => b.cost / b.amount - a.cost / a.amount)
}

function dayMinutes(hours: ClinicHours[number]): number {
  if (hours === null) return 0
  const open = Math.max(0, hours.close - hours.open)
  if (hours.lunchFrom === null || hours.lunchTo === null) return open
  const lunch = Math.max(0, Math.min(hours.close, hours.lunchTo) - Math.max(hours.open, hours.lunchFrom))
  return open - lunch
}

/**
 * 의사랑 저장본으로 볼 때 처방 건수(specs/uis-helper AC-18113.4): 저장된 처방량에는 건수가 없어 금액만 온다. 저장된 board 합계의 그 처방 내원 건으로
 * 채운다(이 PC에서 센 처방 기록 건수와 같은 (환자, 날, 처방) 수). 합계에 없는 처방은 그대로 0
 */
function withUisCounts(src: BoardSources, input: RevenueInput): RevenueInput {
  if ((src.uis ?? null) === null || [...input.codes, ...input.monthCodes].some((row) => row.count > 0)) return input
  const visitsOf = (totals: BoardSources['totals'] | undefined, code: string) => totals?.rx?.all.lines[codeKey(code)]?.visits ?? 0
  return {
    ...input,
    codes: input.codes.map((row) => ({ ...row, count: visitsOf(src.totals, row.code) })),
    monthCodes: input.monthCodes.map((row) => ({ ...row, count: visitsOf(src.months[row.month], row.code) })),
  }
}

export function collectRevenue(src: BoardSources): RevenueSlice {
  const bit = src.totals?.revenue ?? null
  const hours = src.clinic.hours === null ? null : Array.from({ length: WEEKDAYS }, (_, i) => dayMinutes(src.clinic.hours?.[i] ?? null))
  const input = src.revenue === null ? null : withUisCounts(src, src.revenue)
  if (input === null) return { days: null, treatments: null, codes: [], prices: null, labor: null, material: null, hours, bit }
  const codes = groupCodes(src, input)
  const treatments = collectTreatments(src, input)
  const { range, lastDay } = input
  const labor =
    src.staff === null
      ? null
      : {
          now: laborSide(range.current, src.staff, input.days, lastDay),
          before: laborSide(range.previous, src.staff, input.days, lastDay),
        }
  return {
    days: collectDays(input, visitedDays(src)),
    treatments,
    codes: collectCodes(input, codes),
    prices: collectPrices(input, codes),
    labor,
    material: treatments === null ? null : collectMaterial(input, treatments, src),
    hours,
    bit,
  }
}
