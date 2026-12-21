import type { ClinicProfileView } from '@/components/clinic/useClinicProfile'
import type { RevenueInput } from '@/components/stats/revenueView'
import type { StatsCalendarShown } from '@/components/stats/sections/CalendarSection'
import type { StatsGoalsShown } from '@/components/stats/sections/GoalSection'
import type { StatsSunapShown } from '@/components/stats/sections/SunapSection'
import type { StatsRevenue } from '@/components/stats/useStatsRevenue'
import type { StatsRxGroupsView } from '@/components/stats/useStatsRxGroups'
import type { WideDays } from '@/components/stats/useWideDays'
import { rangeOf, readSpan, type StatsRange } from '@/components/stats/view'
import { addDays, compareYmd, monthOf } from '@/lib/analytics/dates'
import type { BoardTotals } from '@/lib/analytics/board'
import { docLabel } from '@/lib/analytics/board/docKey'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { compareVersions } from '@/lib/bridge/handshake'
import { BOARD_HELPER } from '@/lib/bridge/versions'
import { laborCost } from '@/lib/staff/pay'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { SavedRevenueDay } from '@/types/revenue'
import type { SavedReport, SavedSnapshotRow, SnapshotBitBody, SnapshotWideBody } from '@/types/snapshot'
import type { PayMonth } from '@/types/staff'
import type { BitSectionsView, DoctorLines, RxSplitView, StatsChecks } from '@/types/stats'
import type { BoardPeriod } from '@/types/statsBoard'
import type { BoardData, BoardSources, StaffMonth } from './collect'
import { collectSummary, type SummarySlice } from './collect/summary'
import { goalDayOf } from './goalDay'
import { boardPeriod, monthPeriodKey, savedSales, type PeriodPick } from './periods'

// 통계 탭 자료 모으기의 순수 함수(spec stats-board TASK-21, compare-all TASK-2 design.md §2): 이미 읽은 값 → BoardSources 모양 바꾸기만.
// 통계 탭 훅(useBoardSources.ts, 여기 것을 다시 내보냄)과 의원 비교가 같은 함수를 함께 쓴다. React · Supabase · 저장소는 타입으로만 쓴다(읽기 없음) —
// 서버를 부르는 boardWithAppts · readExportSources는 훅 파일에 있다

/** 지금 훅 값(통계 화면이 들고 있는 것) */
export type BoardSourceParts = {
  period: BoardPeriod
  hospitalName: string
  profile: ClinicProfileView
  /** 보는 기간 날 숫자(useStatsData input.days, 저장하지 못한 숫자를 얹은 것) */
  days: readonly DayPayload[] | null
  wide: WideDays
  revenue: Pick<StatsRevenue, 'state' | 'days' | 'codes' | 'monthCodes' | 'noDayCodes'> | null
  range: StatsRange
  lastDay: string
  groups: StatsRxGroupsView
  sunap: StatsSunapShown | null
  calendar: StatsCalendarShown | null
  goals: StatsGoalsShown | null
  /** 오늘이 든 달 목표 — goals가 끝난 달 것일 때만 준다(goal-done-month AC-17801.4) */
  goalsNow?: StatsGoalsShown | null
  /** 이 기기 세 칸 답(ready) 또는 저장본 bit */
  bit: Extract<BitSectionsView, { kind: 'ready' }> | null
  checks: StatsChecks | null
  split: RxSplitView | null
  lines: DoctorLines | null
  report: SavedReport | null
  totals: BoardTotals | null
  months: Partial<Record<string, BoardTotals>>
  helperVersion: string | null
  /**
   * 합친 의사랑 자료(specs/uis-merge design.md §5-2): 화면이 Worker가 이 기간 보드를 답했을 때만 그 caps를 준다.
   * 없거나 null이면 합친 자료 없음(의사랑 의원은 지금 의사랑 글 그대로)
   */
  uis?: BoardSources['uis']
}
/** 이 훅이 읽는 것 */
export type BoardExtras = Pick<BoardSources, 'server' | 'staff' | 'schedule' | 'inventory'>

const NO_CHECKS: StatsChecks = { noChart: 0, duplicate: 0, noFirst: 0 }

function emrOf(profile: ClinicProfileView): BoardSources['clinic']['emr'] {
  const emr = profile.profile.emr
  return emr === 'bit' || emr === 'uisarang' ? emr : 'other'
}

// 12달 저장된 날 + 보는 기간 날(같은 날은 보는 기간 값 — 방금 불러와 저장하지 못한 숫자가 얹혀 있다), 날 차례
function mergeDays(wide: WideDays, days: readonly DayPayload[] | null): DayPayload[] | null {
  if (days === null && wide.state !== 'ready') return null
  const byDay = new Map<string, DayPayload>()
  for (const row of wide.days) byDay.set(row.day, row)
  for (const row of days ?? []) byDay.set(row.day, row)
  return [...byDay.values()].sort((a, b) => compareYmd(a.day, b.day))
}

function bitBody(bit: Extract<BitSectionsView, { kind: 'ready' }>, checks: StatsChecks | null): SnapshotBitBody {
  return {
    v: 1,
    mix: bit.mix,
    hours: bit.hours,
    doctors: bit.doctors,
    sunap: bit.sunap ?? null,
    sunapDoctors: bit.sunapDoctors ?? null,
    period: bit.period ?? null,
    checks: checks ?? NO_CHECKS,
  }
}

const wideBody = (bit: Extract<BitSectionsView, { kind: 'ready' }>): SnapshotWideBody => ({ v: 1, dropoff: bit.dropoff ?? null, values: bit.values ?? null })

/** 지금 훅 값 + 읽은 것 → BoardSources */
export function boardSources(parts: BoardSourceParts, extras: BoardExtras): BoardSources {
  const { groups, revenue, bit, profile, totals } = parts
  const revenueIn: RevenueInput | null =
    revenue === null || revenue.state !== 'ready'
      ? null
      : {
          range: parts.range,
          lastDay: parts.lastDay,
          days: revenue.days,
          codes: revenue.codes,
          monthCodes: revenue.monthCodes,
          groups: groups.state === 'ready' ? groups.groups : groups.state,
          noDayCodes: revenue.noDayCodes,
        }
  const version = parts.helperVersion
  return {
    period: parts.period,
    totals,
    months: parts.months,
    bit: bit === null ? null : bitBody(bit, parts.checks),
    split: parts.split?.kind === 'split' ? parts.split.split : null,
    doctorRx: bit?.doctorRx ?? null,
    lines: parts.lines,
    wide: bit === null ? null : wideBody(bit),
    report: parts.report,
    days: mergeDays(parts.wide, parts.days),
    revenue: revenueIn,
    calendar: parts.calendar,
    goals: parts.goals,
    ...(parts.goalsNow === undefined ? {} : { goalsNow: parts.goalsNow }),
    sunap: parts.sunap,
    rxGroups: groups.state === 'ready' ? groups.groups : [],
    doctors: doctorsOf(totals, bit),
    clinic: clinicOf(parts.hospitalName, profile),
    staff: extras.staff,
    schedule: extras.schedule,
    inventory: extras.inventory,
    server: extras.server,
    helper: { version, board: version !== null && compareVersions(version, BOARD_HELPER) >= 0 },
    uis: parts.uis ?? null,
  }
}

// 병원 정보: 진료시간 · 휴진일(stats-restore AC-17711.1)은 다 읽었을 때만(읽는 중 · 실패면 진료시간 null · 휴진일 칸 없음 = 공휴일만)
function clinicOf(name: string, profile: ClinicProfileView): BoardSources['clinic'] {
  if (profile.state !== 'ready') return { name, emr: emrOf(profile), hours: null }
  return { name, emr: emrOf(profile), hours: profile.profile.hours, closedDates: [...profile.profile.closedDates] }
}

// 원장님 고르기 목록(AC-10026.1 · AC-10027.6): board 합계 원장님 줄('d:' + 접수 원장님 코드, 합치기 전 판은 code 칸)마다 이름을 붙인다.
// 코드 ↔ 이름 짝은 화면에 없어서, 같은 기간 같은 셈(접수 원장님 내원 · 신환 — 비트 칸 원장님 표 · board 사람 탭 원장님 줄이 같은 규칙)이
// 양쪽에서 한 줄뿐일 때만 그 이름이다: 비트 칸 원장님 표 이름 → 없으면 board 합계 원장님 이름 표(사람 탭) → 없으면 docLabel 글(숫자만 5자리 넘는
// 코드는 앞말을 붙여 차트번호 모양이 아니게). '진료의 미지정' · 빈 이름은 쓰지 않고, 한 이름은 한 원장님에게만 붙인다
const DOC_PREFIX = 'd:'
type DocCount = { name: string; visits: number; newPatients: number }
const countKey = (visits: number, newPatients: number) => `${visits}|${newPatients}`
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

// 같은 셈인 줄이 하나뿐인 이름(셈 글 → 이름). 둘 이상이면 어느 분인지 몰라 넣지 않는다
function namesByCount(rows: readonly DocCount[]): Map<string, string> {
  const seen = new Map<string, string | null>()
  for (const row of rows) {
    if (row.name.trim() === '' || row.name === NO_DOCTOR) continue
    const key = countKey(row.visits, row.newPatients)
    seen.set(key, seen.has(key) ? null : row.name)
  }
  return new Map([...seen].flatMap(([key, name]) => (name === null ? [] : [[key, name] as const])))
}

function doctorsOf(totals: BoardTotals | null, bit: Extract<BitSectionsView, { kind: 'ready' }> | null): BoardSources['doctors'] {
  const rows = (totals?.summary?.docs ?? []) as readonly unknown[]
  const docs = rows.flatMap((row) => {
    const { key, code, now } = row as { key?: unknown; code?: unknown; now?: { visits?: unknown; newPatients?: unknown } | null }
    const id = typeof key === 'string' && key.startsWith(DOC_PREFIX) ? key.slice(DOC_PREFIX.length) : typeof code === 'string' ? code : ''
    if (id === '') return []
    return [{ code: id, count: isCount(now?.visits) && isCount(now?.newPatients) ? countKey(now.visits, now.newPatients) : null }]
  })
  const unique = docs.filter((doc, i) => docs.findIndex((other) => other.code === doc.code) === i)
  const docCounts = new Map<string, number>()
  for (const doc of unique) if (doc.count !== null) docCounts.set(doc.count, (docCounts.get(doc.count) ?? 0) + 1)
  const bitRows = bit?.doctors.kind === 'table' ? bit.doctors.rows : []
  const fromBit = namesByCount(bitRows.map((row) => ({ name: row.label, visits: row.visits, newPatients: row.newPatients })))
  const people = (totals?.people?.docs ?? []) as readonly { name?: unknown; visits?: unknown; newPatients?: unknown }[]
  const fromSaved = namesByCount(
    people.flatMap((row) => (typeof row.name === 'string' && isCount(row.visits) && isCount(row.newPatients) ? [{ name: row.name, visits: row.visits, newPatients: row.newPatients }] : [])),
  )
  const used = new Set<string>()
  return unique.map(({ code, count }) => {
    const key = count !== null && docCounts.get(count) === 1 ? count : null
    const name = key === null ? undefined : [fromBit.get(key), fromSaved.get(key)].find((one): one is string => one !== undefined && !used.has(one))
    if (name === undefined) return { code, name: docLabel(code) }
    used.add(name)
    return { code, name }
  })
}

export const sameSpan = (a: DateRange | null, b: DateRange | null) => (a === null || b === null ? a === b : a.from === b.from && a.to === b.to)

/**
 * 다른 기간 것으로 바꿀 값. bit · checks · split · lines = 그 기간 비트 세 칸 · 확인할 자료 · 처방별 신환·재진 · 만든 줄이 있을 때만
 * (비교할 쪽을 고르면 Worker에 그 기간으로 따로 묻는다, spec stats-compare design.md §7). 없으면 비운다
 */
export type OwnSources = Pick<BoardSources, 'totals' | 'revenue' | 'uis'> &
  Partial<Pick<BoardSourceParts, 'bit' | 'checks' | 'split' | 'lines'>> & {
    /** 보고 기간 목표를 따로 읽었으면 그것(판 · 오늘 목표 어느 날과도 다를 때, goal-done-month AC-17801.4) */
    goals?: StatsGoalsShown | null
  }

/** 보고 기간에 맞는 목표: 따로 읽은 것 → 그 기간 목표를 읽을 날이 판 목표의 날이면 판 것 → 오늘 목표의 날이면 오늘 것 → 못 읽음 */
function goalsFor(main: BoardSources, period: BoardPeriod, own: OwnSources): StatsGoalsShown | null {
  if (own.goals !== undefined) return own.goals
  const day = goalDayOf(period.range, period.today)
  if (main.goals === null || main.goals.today === day) return main.goals
  return main.goalsNow != null && main.goalsNow.today === day ? main.goalsNow : null
}

/**
 * 보고 기간 자료(AC-10021.6): 보는 기간과 같으면 그대로. 다르면 기간 · 합계 · 매출을 보고 기간 것으로 바꾸고,
 * 보는 기간에만 맞는 비트 칸(세 칸 · 처방별 신환·재진 · 원장님별 진료)은 비운다(그 기간 숫자가 아니다). 날 숫자 · 12달 · 서버 표는 그대로다.
 * 합친 의사랑 자료(uis)도 보는 기간 것이라 다르면 보고 기간 것(own.uis, 없으면 null — 의사랑 글 그대로)으로 바꾼다(AC-11110.9)
 */
export function reportSources(
  main: BoardSources,
  period: BoardPeriod,
  own: OwnSources,
): BoardSources {
  if (sameSpan(main.period.range, period.range) && sameSpan(main.period.prev, period.prev)) {
    // 비교할 쪽을 골라 그린 기간이면 이름 · 나란히 표시만 이 기간 것으로 바꾼다(보고는 지금 모양 그대로, stats-compare AC-12611.1)
    return main.period.span === undefined && main.period.vs === undefined ? main : { ...main, period }
  }
  // 같은 날들을 다른 상대와 견준 보고 기간(보는 달을 작년과 견주는 동안 보고 탭에서 같은 달): 비트 칸은 그 날들만 세어 그대로 맞는다
  const bits: Pick<BoardSources, 'bit' | 'split' | 'doctorRx' | 'lines'> =
    own.bit == null && sameSpan(main.period.range, period.range)
      ? { bit: main.bit, split: main.split, doctorRx: main.doctorRx, lines: main.lines }
      : {
          bit: own.bit == null ? null : bitBody(own.bit, own.checks ?? null),
          split: own.split?.kind === 'split' ? own.split.split : null,
          doctorRx: own.bit?.doctorRx ?? null,
          lines: own.lines ?? null,
        }
  return { ...main, period, totals: own.totals, revenue: own.revenue, ...bits, uis: own.uis ?? null, goals: goalsFor(main, period, own) }
}

/** 89 올해 누적 칸만 바꿔 끼운다(보고 기간 자료도 같은 값을 쓴다) */
export function withYtd(data: BoardData, ytd: SummarySlice['ytd'] | null): BoardData {
  if (ytd === null) return data
  return { ...data, slices: { ...data.slices, summary: { ...data.slices.summary, ytd } } }
}

// ── 받는 HTML 기간(AC-10027.2, design.md §12 'HTML 받기 연결') ──────────────

/** 저장본 board 줄 하나 = 받는 HTML 기간 하나(고르기 · 합계 · 저장 시각) */
export type SavedExport = { pick: PeriodPick; totals: BoardTotals; savedAt: string }

const MONTH_KEY = /^m\d{2}$/

/** 저장본 줄 → 받는 HTML 기간: 최근 30일 · 올해 누적(열쇠 board 줄) · 달마다(m01~m12 board 줄, 그 달 = 센 기간 첫날의 달, 새 달부터) */
export function savedExports(rows: readonly SavedSnapshotRow[]): SavedExport[] {
  const boards = rows.filter((row): row is Extract<SavedSnapshotRow, { part: 'board' }> => row.part === 'board')
  const one = (key: 'q30d' | 'ytd'): SavedExport[] => {
    const row = boards.find((board) => board.key === key)
    return row === undefined ? [] : [{ pick: { key }, totals: row.body.totals, savedAt: row.updatedAt }]
  }
  const months = boards
    .filter((row) => MONTH_KEY.test(row.key))
    .sort((a, b) => compareYmd(b.span.from, a.span.from))
    .map((row): SavedExport => ({ pick: { key: monthPeriodKey(monthOf(row.span.from)) } as PeriodPick, totals: row.body.totals, savedAt: row.updatedAt }))
  return [...one('q30d'), ...one('ytd'), ...months]
}

/**
 * 받는 HTML 기간 목록: 보는 기간 자료(main) → 더 줄 기간(보고 기간 등) → 저장본 기간마다 보고 기간 자료와 같은 길(reportSources: 그 기간 합계 · 그 기간 저장 매출,
 * 보는 기간에만 맞는 비트 칸은 비움). 같은 기간 열쇠는 앞의 것 하나. 합계 · 숫자만 담는다(환자 줄 없음)
 */
export function exportSources(
  main: BoardSources,
  extra: readonly BoardSources[],
  saved: readonly SavedExport[],
  revenue: { days: readonly SavedRevenueDay[]; groups: RevenueInput['groups'] } | null,
): BoardSources[] {
  const today = main.period.today
  const list: BoardSources[] = [main, ...extra]
  for (const one of saved) {
    const period = boardPeriod(one.pick, { today, savedAt: one.savedAt })
    // 매출도 기간 글과 같은 날까지만(spec saved-first AC-12701.5 — 올해 누적은 지난달 말일까지)
    const { range, lastDay } = savedSales(one.pick, period)
    const span = readSpan(range)
    const revenueIn: RevenueInput | null =
      revenue === null
        ? null
        : {
            range,
            lastDay,
            days: revenue.days.filter((day) => compareYmd(day.date, span.from) >= 0 && compareYmd(day.date, span.to) <= 0),
            codes: [],
            monthCodes: [],
            groups: revenue.groups,
            noDayCodes: false,
          }
    list.push(reportSources(main, period, { totals: one.totals, revenue: revenueIn }))
  }
  return list.filter((one, i) => list.findIndex((other) => other.period.key === one.period.key) === i)
}

// ── 읽을 범위 · 급여 · 89 올해 누적 ─────────────────────────

/** 두 날 가운데 앞선 날 */
export const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)

/** 두 날 가운데 뒤진 날 */
export const later = (a: string, b: string) => (compareYmd(a, b) >= 0 ? a : b)

// 견줄 기간 첫날(없으면 기간 첫날) ~ 기간 끝: 예약 · 바뀐 날 · 휴가 · 급여 달을 이 범위로 읽는다.
// 비교할 쪽을 고르면 상대가 뒤일 수도 있어 두 쪽 끝 가운데 뒤까지다(stats-compare AC-12605.1)
export function spanOf({ range, prev }: BoardPeriod): DateRange {
  return prev === null ? { from: range.from, to: range.to } : { from: earlier(prev.from, range.from), to: later(prev.to, range.to) }
}

// 그달 급여 줄이 있는 달마다 저장된 달 줄(없으면 빈 줄) + 인건비 셈(laborCost)
export function staffMonths(months: readonly PayMonth[], lines: Parameters<typeof laborCost>[0], items: Parameters<typeof laborCost>[1]): StaffMonth[] {
  const keys = [...new Set([...months.map((row) => row.month), ...lines.map((line) => line.month)])].sort()
  return keys.flatMap((month) => {
    const row = months.find((one) => one.month === month) ?? { month, employerCost: null, costSavedOn: null, copiedOn: null }
    const cost = laborCost(lines, items, month, row.employerCost)
    return cost.count === 0 ? [] : [{ ...row, ...cost }]
  })
}

// 89: 작년 1월 1일 ~ 어제 저장된 매출(올해 1/1~어제 · 작년 같은 때를 견준다)
export function ytdSpan(today: string): DateRange {
  const yesterday = addDays(today, -1)
  return { from: `${Number(yesterday.slice(0, 4)) - 1}-01-01`, to: yesterday }
}

export function ytdOf(sources: BoardSources, days: readonly SavedRevenueDay[]): SummarySlice['ytd'] {
  const yesterday = addDays(sources.period.today, -1)
  const range = rangeOf(sources.period.today, { kind: 'custom', unit: 'month', from: `${yesterday.slice(0, 4)}-01-01`, to: yesterday }, false)
  const revenue: RevenueInput = { range, lastDay: yesterday, days, codes: [], monthCodes: [], groups: [], noDayCodes: false }
  return collectSummary({ ...sources, revenue, goals: null }).ytd
}
