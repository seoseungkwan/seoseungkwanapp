import { groupKey, keyedIn } from '@/components/stats/treatmentView'
import { readSpan } from '@/components/stats/view'
import type { BoardTotals } from '@/lib/analytics/board'
import type { SummaryDoc } from '@/lib/analytics/board/summary'
import { buildAlerts, type Alert } from '@/lib/analytics/alerts'
import { addDays, addMonths, addMonthsToDay, compareYmd, eachDay, monthOf, monthRange, weekStartOf, weekdayOf } from '@/lib/analytics/dates'
import { goalPace, statsDayValues, type DayValue } from '@/lib/analytics/goalPace'
import { dayRevenue } from '@/lib/revenue/summary'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { BoardSources } from './index'

// 요약 탭 모으기(spec stats-board design.md §2 · REQ-10010 · AC-10009.4): 화면 자료 → 요약 카드 아홉이 읽는 합계 조각.
// 지금 셈 함수를 그대로 부른다 — 72 = buildAlerts, 85 = goalPace(휴진 요일은 병원 정보 진료시간에서), 87 · 88 = 통계 보고(reportData)와 같은 셈.
// 조각은 받는 HTML에 그대로 실리므로 합계 · 묶음 열쇠 · 원장님 코드 · 'YYYY-MM' · 'M/D' 글만 둔다(차트번호 · 'YYYY-MM-DD' 줄 없음).
// 하루 매출은 매출 탭 저장된 날 줄(읽은 기간 = readSpan ~ 마지막 끝난 날)과 목표 칸 하루 매출(오늘 앞 56일 ~ 어제)을 합쳐 쓰고,
// 셀 기간을 읽은 기간이 다 덮을 때만 센다(덜 읽은 기간을 0으로 지어내지 않는다)

export type GoalKey = 'visits' | 'newPatients' | 'revenue'
/** 85 목표 한 줄. soFar = 지금까지(다 끝난 달이면 그 달 합), 자료가 없으면 null. 목표가 없으면 goal · donePct · forecastPct가 null */
export type GoalLine = { key: GoalKey; soFar: number | null; goal: number | null; forecast: number | null; donePct: number | null; forecastPct: number | null }
export type ChangeRow = { name: string; unit: '건' | '명' | '원'; now: number; before: number }
export type CheckDay = { day: string; has: 'both' | 'visits' | 'revenue' }
export type PeerRow = { metric: string; ours: number | null; median: number; n: number }

export type SummarySlice = {
  /** 72: 이번 주(월~어제) 알림 줄. range = 'M/D–M/D' */
  alerts: { kind: 'ok'; range: string; rows: Alert[] } | { kind: 'none'; range: string } | { kind: 'missing' }
  /** 85: pace = 이번 달(지금까지 · 월말 예상), done = 고른 다 끝난 달(그 달 합 ÷ 그 달 목표) */
  goal:
    | { kind: 'missing' }
    | { kind: 'pace'; month: string; from: string; to: string | null; passed: number; early: boolean; elapsed: number; lines: GoalLine[] }
    | { kind: 'done'; month: string; lines: GoalLine[] }
  /** 91: 주 목표가 있는 묶음(묶음 차례)의 이번 주 건수 */
  week: { kind: 'ok'; from: string; to: string; rows: { key: string; name: string; value: number; goal: number }[] } | { kind: 'noGoals' } | { kind: 'missing' } | { kind: 'uisarang' }
  /** 89: 1/1~어제 매출 · 작년 1/1~작년 같은 날 매출 · 올해 달마다 쌓은 값(앞으로 올 달은 null) */
  ytd: { kind: 'ok'; now: number; prev: number | null; to: string; cum: (number | null)[] } | { kind: 'missing' }
  /** 101: 보는 기간 진료한 날마다 하루 숫자 · 매출이 저장됐는지 */
  check: { kind: 'ok'; worked: number; complete: number; days: CheckDay[] } | { kind: 'missing' }
  /** 92: 받은 지표마다 우리 값(저장본 peer) · 가운데값 · 병원 수. n = 가장 큰 병원 수 */
  peers: { kind: 'ok'; n: number; rows: PeerRow[] } | { kind: 'few' } | { kind: 'missing' } | { kind: 'notLoaded' } | { kind: 'uisarang' }
  /** 88: 이번 달까지 12달 내원(저장된 날 숫자 합, 날이 없는 달은 null). byRx 열쇠 = 묶음 열쇠 · 'code:' + 대문자 코드 */
  monthly: { months: string[]; all: (number | null)[]; byRx: Record<string, (number | null)[]> } | null
  /** 88 · 89 원장님 거르기: 이번 달까지 12달 저장본 달 board의 원장님 내원 · 매출(그 달 board가 없으면 null). 열쇠 = docKey(코드) */
  docMonths: { months: string[]; visits: Record<string, (number | null)[]>; revenue: Record<string, (number | null)[]> }
  /** 87: 보는 기간 · 비교 기간 견줄 값(내원 · 신환 · 매출 · 묶음 건수) */
  changes: { kind: 'ok'; rows: ChangeRow[] } | { kind: 'missing' }
  /** 87 원장님 거르기: 이 기간 board의 원장님 줄 */
  docs: SummaryDoc[] | null
}

const MONTHS_SHORT = 12
const AVERAGE_DAYS = 56
const EARLY_DAY = 7
const GOAL_KEYS: readonly GoalKey[] = ['visits', 'newPatients', 'revenue']

export const md = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`
const inside = (day: string, range: DateRange) => compareYmd(day, range.from) >= 0 && compareYmd(day, range.to) <= 0
const minYmd = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const maxYmd = (a: string, b: string) => (compareYmd(a, b) >= 0 ? a : b)
const pctOf = (value: number, goal: number) => (goal > 0 ? Math.floor((value * 100) / goal) : 100)
// 의사랑 의원인데 합친 의사랑 자료(uis)가 없음 — 91 · 92는 의사랑 글, 87은 묶음 줄을 건너뛴다. 합친 자료가 있으면 비트 길(specs/uis-merge design.md §5-2).
// uis는 선택 칸이라 칸이 없는 시험 자료 · 저장본 길도 '없음'으로 본다
const uisOnly = (src: BoardSources) => src.clinic.emr === 'uisarang' && (src.uis ?? null) === null

/** 처방 든 묶음만, sortOrder 차례, 같은 열쇠는 처음 것(통계 탭 · 알림 칸과 같은 규칙) */
function namedGroups(groups: readonly StatsRxGroup[]): { key: string; name: string; codes: string[] }[] {
  const seen = new Set<string>()
  return [...groups]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((group) => {
      if (group.codes.length === 0) return []
      const key = groupKey(group.codes, group)
      if (seen.has(key)) return []
      seen.add(key)
      return [{ key, name: group.name, codes: [...group.codes] }]
    })
}

/** 기간의 저장된 날 줄(같은 날은 뒤의 것 — reportData daysIn과 같다) */
function daysIn(days: readonly DayPayload[], range: DateRange): DayPayload[] {
  const byDay = new Map<string, DayPayload>()
  for (const row of days) if (inside(row.day, range)) byDay.set(row.day, row)
  return [...byDay.values()]
}
const sumOf = <T>(rows: readonly T[], value: (row: T) => number) => rows.reduce((sum, row) => sum + value(row), 0)
const groupSum = (rows: readonly DayPayload[], key: string) => sumOf(rows, (row) => row.groups.find((line) => line.id === key)?.patients ?? 0)

// ── 하루 매출(읽은 기간과 함께) ─────────────────────────────

type Sales = { byDay: Map<string, number>; spans: DateRange[] }

function salesOf(src: BoardSources): Sales {
  const byDay = new Map<string, number>()
  const spans: DateRange[] = []
  if (src.revenue !== null) {
    const span = readSpan(src.revenue.range)
    spans.push({ from: span.from, to: minYmd(span.to, src.revenue.lastDay) })
    for (const row of src.revenue.days) {
      const value = dayRevenue(row)
      if (value !== null) byDay.set(row.date, value)
    }
  }
  const goals = src.goals
  if (goals !== null && Array.isArray(goals.revenue)) {
    spans.push({ from: addDays(goals.today, -AVERAGE_DAYS), to: addDays(goals.today, -1) })
    for (const { day, value } of goals.revenue as readonly DayValue[]) if (!byDay.has(day)) byDay.set(day, value)
  }
  return { byDay, spans }
}

/** 읽은 기간들이 range를 빈틈 없이 덮는지 */
function covers(spans: readonly DateRange[], range: DateRange): boolean {
  let reach = addDays(range.from, -1)
  for (const span of [...spans].sort((a, b) => compareYmd(a.from, b.from))) {
    if (compareYmd(span.from, addDays(reach, 1)) > 0) break
    reach = maxYmd(reach, span.to)
    if (compareYmd(reach, range.to) >= 0) return true
  }
  return compareYmd(reach, range.to) >= 0
}

function salesIn(sales: Sales, range: DateRange): number | null {
  if (compareYmd(range.from, range.to) > 0 || !covers(sales.spans, range)) return null
  let sum = 0
  for (const [day, value] of sales.byDay) if (inside(day, range)) sum += value
  return sum
}

// ── 72 평소와 다른 것 ─────────────────────────────────────

function alertsOf(src: BoardSources, groups: ReturnType<typeof namedGroups>): SummarySlice['alerts'] {
  if (src.days === null) return { kind: 'missing' }
  const today = src.period.today
  const yesterday = addDays(today, -1)
  const range = `${md(weekStartOf(yesterday))}–${md(yesterday)}`
  const cal = src.calendar !== null && Array.isArray(src.calendar.rows) ? src.calendar.rows : null
  const rows = buildAlerts({ today, days: [...src.days], groups: groups.map(({ key, name }) => ({ id: key, name })), cal })
  return rows === null ? { kind: 'none', range } : { kind: 'ok', range, rows }
}

// ── 85 목표 · 월말 예상 ───────────────────────────────────

/** 보는 기간이 다 끝난 한 달이면 그 달('YYYY-MM') */
function finishedMonth(src: BoardSources): string | null {
  const { range, today } = src.period
  const month = monthOf(range.from)
  const whole = monthRange(month)
  return range.from === whole.from && range.to === whole.to && compareYmd(whole.to, today) < 0 ? month : null
}

/** 병원 정보 진료시간에서 휴진 요일인 날(from~to) */
function closedDays(src: BoardSources, from: string, to: string): string[] {
  const hours = src.clinic.hours
  if (hours === null) return []
  return eachDay({ from, to }).filter((day) => hours[weekdayOf(day) - 1] === null)
}

function goalOf(src: BoardSources, sales: Sales): SummarySlice['goal'] {
  const goals = src.goals
  if (goals === null || goals.goal === 'reading' || goals.goal === 'failed') return { kind: 'missing' }
  const goal = goals.goal
  const done = finishedMonth(src)

  if (done !== null) {
    if (monthOf(goals.today) !== done) return { kind: 'missing' }
    const range = monthRange(done)
    const rows = src.days === null ? null : daysIn(src.days, range)
    const actual: Record<GoalKey, number | null> = {
      visits: rows === null ? null : sumOf(rows, (row) => row.totals.patients),
      newPatients: rows === null ? null : sumOf(rows, (row) => row.totals.newPatients),
      revenue: salesIn(sales, range),
    }
    const lines = GOAL_KEYS.map((key): GoalLine => {
      const target = goal[key]
      const soFar = actual[key]
      return { key, soFar, goal: target, forecast: null, donePct: target === null || soFar === null ? null : pctOf(soFar, target), forecastPct: null }
    })
    return { kind: 'done', month: done, lines }
  }

  const today = goals.today
  const month = monthOf(today)
  const passed = Number(today.slice(8, 10)) - 1
  const early = passed + 1 <= EARLY_DAY
  const closed = closedDays(src, addDays(today, -AVERAGE_DAYS), monthRange(month).to)
  const daysOf = (key: GoalKey): readonly DayValue[] | null => {
    if (key === 'revenue') return Array.isArray(goals.revenue) ? (goals.revenue as readonly DayValue[]) : null
    return src.days === null ? null : statsDayValues(src.days, key)
  }
  let elapsed = 0
  const lines = GOAL_KEYS.map((key): GoalLine => {
    const target = goal[key]
    const days = daysOf(key)
    const pace = days === null ? null : goalPace({ today, goal: target ?? 0, days, closed })
    if (pace !== null) elapsed = pace.elapsed
    const forecast = pace === null || early ? null : pace.forecast
    return {
      key,
      soFar: pace === null ? null : pace.soFar,
      goal: target,
      forecast,
      donePct: pace === null || target === null ? null : pace.donePct,
      forecastPct: forecast === null || target === null ? null : pace!.forecastPct,
    }
  })
  if (lines.every((line) => line.soFar === null)) elapsed = goalPace({ today, goal: 0, days: [] }).elapsed
  const first = monthRange(month).from
  return { kind: 'pace', month, from: md(first), to: passed > 0 ? md(addDays(today, -1)) : null, passed, early, elapsed, lines }
}

// ── 91 묶음 · 주 단위 목표 ─────────────────────────────────

function weekOf(src: BoardSources, groups: ReturnType<typeof namedGroups>): SummarySlice['week'] {
  if (uisOnly(src)) return { kind: 'uisarang' }
  const goals = new Map(src.server.groupGoals.map((row) => [row.grp, row.weekly]))
  const named = groups.filter((group) => goals.has(group.key))
  if (named.length === 0) return { kind: 'noGoals' }
  const week = src.totals?.summary?.week ?? null
  if (week === null) return { kind: 'missing' }
  return {
    kind: 'ok',
    from: week.from,
    to: week.to,
    rows: named.map(({ key, name }) => ({ key, name, value: week.groups[key] ?? 0, goal: goals.get(key)! })),
  }
}

// ── 89 올해 누적 매출 ─────────────────────────────────────

function ytdOf(src: BoardSources, sales: Sales): SummarySlice['ytd'] {
  const yesterday = addDays(src.period.today, -1)
  const year = yesterday.slice(0, 4)
  const now = salesIn(sales, { from: `${year}-01-01`, to: yesterday })
  if (now === null) return { kind: 'missing' }
  const lastYear = String(Number(year) - 1)
  const prev = salesIn(sales, { from: `${lastYear}-01-01`, to: addMonthsToDay(yesterday, -12) })
  const thisMonth = monthOf(yesterday)
  const cum = Array.from({ length: MONTHS_SHORT }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`
    if (compareYmd(month, thisMonth) > 0) return null
    return salesIn(sales, { from: `${year}-01-01`, to: minYmd(monthRange(month).to, yesterday) })
  })
  return { kind: 'ok', now, prev, to: md(yesterday), cum }
}

// ── 101 자료 점검 ─────────────────────────────────────────

function checkOf(src: BoardSources): SummarySlice['check'] {
  if (src.days === null || src.revenue === null) return { kind: 'missing' }
  const span = readSpan(src.revenue.range)
  const from = maxYmd(src.period.range.from, span.from)
  const to = minYmd(minYmd(src.period.range.to, addDays(src.period.today, -1)), minYmd(span.to, src.revenue.lastDay))
  if (compareYmd(from, to) > 0) return { kind: 'missing' }
  const range = { from, to }
  const visits = new Set(daysIn(src.days, range).filter((row) => row.totals.patients > 0).map((row) => row.day))
  const revenue = new Set(
    src.revenue.days
      .filter((row) => inside(row.date, range))
      .filter((row) => {
        const value = dayRevenue(row)
        return value !== null && value !== 0
      })
      .map((row) => row.date),
  )
  const days = eachDay(range).flatMap((day): CheckDay[] => {
    const v = visits.has(day)
    const r = revenue.has(day)
    if (!v && !r) return []
    return [{ day: md(day), has: v && r ? 'both' : v ? 'visits' : 'revenue' }]
  })
  return { kind: 'ok', worked: days.length, complete: days.filter((day) => day.has === 'both').length, days }
}

// ── 92 비슷한 병원 ────────────────────────────────────────

function peersOf(src: BoardSources): SummarySlice['peers'] {
  if (uisOnly(src)) return { kind: 'uisarang' }
  const peers = src.server.peers
  if (peers === null) return { kind: 'missing' }
  if (peers.length === 0) return { kind: 'few' }
  const ours = src.totals?.summary?.peer ?? null
  if (ours === null) return { kind: 'notLoaded' }
  const rows = peers
    .filter((row) => Object.hasOwn(ours, row.metric) && Number.isFinite(row.median) && Number.isFinite(row.n))
    .map((row) => ({ metric: row.metric, ours: ours[row.metric as keyof typeof ours], median: row.median, n: row.n }))
  if (rows.length === 0) return { kind: 'few' }
  return { kind: 'ok', n: Math.max(...rows.map((row) => row.n)), rows }
}

// ── 88 달마다 내원 ───────────────────────────────────

function monthlyOf(src: BoardSources, groups: ReturnType<typeof namedGroups>): SummarySlice['monthly'] {
  if (src.days === null) return null
  const days = src.days
  const thisMonth = monthOf(src.period.today)
  const months = Array.from({ length: MONTHS_SHORT }, (_, i) => addMonths(thisMonth, i - (MONTHS_SHORT - 1)))
  const byMonth = new Map<string, DayPayload[]>()
  for (const row of daysIn(days, { from: monthRange(months[0]!).from, to: monthRange(thisMonth).to })) {
    const month = monthOf(row.day)
    const list = byMonth.get(month)
    if (list === undefined) byMonth.set(month, [row])
    else list.push(row)
  }
  const series = (value: (rows: readonly DayPayload[]) => number) =>
    months.map((month) => {
      const rows = byMonth.get(month)
      return rows === undefined ? null : value(rows)
    })
  const codes = new Set<string>()
  for (const group of groups) for (const code of group.codes) codes.add(code.toUpperCase())
  for (const row of daysIn(days, src.period.range)) for (const line of row.rx) codes.add(line.code.toUpperCase())
  const byRx: Record<string, (number | null)[]> = {}
  // 의사랑 날 숫자에는 처방이 없다: 그 달 저장본 board의 내원 건으로, 없는 달은 0이 아니라 모름(specs/uis-helper REQ-18119)
  if (!uisOnly(src) && (src.uis ?? null) !== null && days.every((row) => row.groups.length === 0 && row.rx.length === 0)) {
    const linesOf = months.map((month) => src.months[month]?.rx?.all.lines)
    const keys = [...groups.map(({ key }) => key), ...[...codes].sort().map((code) => `code:${code}`)]
    for (const key of keys) byRx[key] = linesOf.map((lines) => (lines === undefined ? null : (lines[key]?.visits ?? 0)))
    return { months, all: series((rows) => sumOf(rows, (row) => row.totals.patients)), byRx }
  }
  for (const { key } of groups) byRx[key] = series((rows) => groupSum(rows, key))
  for (const code of [...codes].sort()) {
    byRx[`code:${code}`] = series((rows) => sumOf(rows, (row) => sumOf(row.rx, (line) => (line.code.toUpperCase() === code ? line.patients : 0))))
  }
  return { months, all: series((rows) => sumOf(rows, (row) => row.totals.patients)), byRx }
}

function docMonthsOf(src: BoardSources): SummarySlice['docMonths'] {
  const thisMonth = monthOf(src.period.today)
  const months = Array.from({ length: MONTHS_SHORT }, (_, i) => addMonths(thisMonth, i - (MONTHS_SHORT - 1)))
  const boards = months.map((month) => (src.months[month] as BoardTotals | undefined)?.summary ?? null)
  const keys = [...new Set(boards.flatMap((board) => board?.docs.map((doc) => doc.key) ?? []))].sort()
  const visits: Record<string, (number | null)[]> = {}
  const revenue: Record<string, (number | null)[]> = {}
  for (const key of keys) {
    visits[key] = boards.map((board) => (board === null ? null : (board.docs.find((doc) => doc.key === key)?.now.visits ?? 0)))
    revenue[key] = boards.map((board) => {
      if (board === null) return null
      const doc = board.docs.find((one) => one.key === key)
      return doc === undefined ? 0 : doc.now.revenue
    })
  }
  return { months, visits, revenue }
}

// ── 87 달라진 것 ──────────────────────────────────────────

function changesOf(src: BoardSources, groups: ReturnType<typeof namedGroups>, sales: Sales): SummarySlice['changes'] {
  const { range, prev } = src.period
  if (src.days === null || prev === null) return { kind: 'missing' }
  const days = src.days
  const now = daysIn(days, range)
  const before = daysIn(days, prev)
  if (now.length === 0 || before.length === 0) return { kind: 'missing' }
  const rows: ChangeRow[] = [
    { name: '내원', unit: '건', now: sumOf(now, (row) => row.totals.patients), before: sumOf(before, (row) => row.totals.patients) },
    { name: '신환', unit: '명', now: sumOf(now, (row) => row.totals.newPatients), before: sumOf(before, (row) => row.totals.newPatients) },
  ]
  const salesNow = salesIn(sales, range)
  const salesBefore = salesIn(sales, prev)
  if (salesNow !== null && salesBefore !== null) rows.push({ name: '매출', unit: '원', now: salesNow, before: salesBefore })
  if (!uisOnly(src)) {
    for (const { key, name } of groups) {
      if (!keyedIn(days, range, key) || !keyedIn(days, prev, key)) continue
      rows.push({ name, unit: '건', now: groupSum(now, key), before: groupSum(before, key) })
    }
  }
  return { kind: 'ok', rows }
}

export function collectSummary(src: BoardSources): SummarySlice {
  const groups = namedGroups(src.rxGroups)
  const sales = salesOf(src)
  return {
    alerts: alertsOf(src, groups),
    goal: goalOf(src, sales),
    week: weekOf(src, groups),
    ytd: ytdOf(src, sales),
    check: checkOf(src),
    peers: peersOf(src),
    monthly: monthlyOf(src, groups),
    docMonths: docMonthsOf(src),
    changes: changesOf(src, groups, sales),
    docs: src.totals?.summary?.docs.map((doc) => ({ key: doc.key, now: { ...doc.now }, prev: doc.prev === null ? null : { ...doc.prev } })) ?? null,
  }
}
