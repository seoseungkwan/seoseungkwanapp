'use client'

import { useEffect, useMemo, useState } from 'react'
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
import type { BoardAppt, BoardTotals } from '@/lib/analytics/board'
import { docLabel } from '@/lib/analytics/board/docKey'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
import { compareVersions } from '@/lib/bridge/handshake'
import { BOARD_HELPER } from '@/lib/bridge/versions'
import { laborCost } from '@/lib/staff/pay'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians, type PeerKey } from '@/lib/storage/boardTables'
import { listAppts } from '@/lib/storage/calendar'
import { loadInventory } from '@/lib/storage/inventory'
import { createRevenueStore } from '@/lib/storage/revenue'
import { readSnapshots } from '@/lib/storage/snapshots'
import { createStaffStore } from '@/lib/storage/staff'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { SavedRevenueDay } from '@/types/revenue'
import type { SavedReport, SavedSnapshotRow, SnapshotBitBody, SnapshotWideBody } from '@/types/snapshot'
import type { PayMonth } from '@/types/staff'
import type { BitSectionsView, DoctorLines, RxSplitView, StatsChecks } from '@/types/stats'
import type { BoardPeriod } from '@/types/statsBoard'
import { toBoardAppts } from '@/workers/statsClient'
import { collectAll, type BoardData, type BoardSources, type StaffMonth } from './collect'
import { collectSummary, type SummarySlice } from './collect/summary'
import { boardPeriod, monthPeriodKey, statsChoiceOf, type PeriodPick } from './periods'

// 통계 탭 화면 자료(spec stats-board TASK-21, design.md §2 · §6): 통계 화면이 이미 부른 훅들의 값(useStatsData 날 숫자 · useStatsRevenue ·
// useStatsCalendar · useStatsGoals · useStatsSunap · useWideDays · useSavedSnapshot · useStatsRxGroups · useClinicProfile · 비트 섹션 답)과
// 이 훅이 읽는 것(새 표 넷 boardTables · Worker board 합계와 그 예약 여섯 칸 · 직원 급여 · 근무표 · 재고 · 89 올해 누적 매출)을
// BoardSources 하나로 모은다. 모양 바꾸기는 순수 함수(boardSources · reportSources)에만 두어 시험이 바로 본다.
// 환자 줄(예약 차트번호)은 Worker로만 가고 화면 자료 · 서버로는 합계만 간다(Worker 답이 합계뿐이다). 원장님 목표는 이름 열쇠 · 묶음 주 목표는
// 통계 탭 묶음 열쇠(groupKey) 그대로 넘긴다. 관리자 보는 중(own 거짓)이면 직원 · 근무표 · 재고는 읽지 않는다(그 의원 화면에서만 본다)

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
    sunap: parts.sunap,
    rxGroups: groups.state === 'ready' ? groups.groups : [],
    doctors: doctorsOf(totals, bit),
    clinic: { name: parts.hospitalName, emr: emrOf(profile), hours: profile.state === 'ready' ? profile.profile.hours : null },
    staff: extras.staff,
    schedule: extras.schedule,
    inventory: extras.inventory,
    server: extras.server,
    helper: { version, board: version !== null && compareVersions(version, BOARD_HELPER) >= 0 },
    uis: parts.uis ?? null,
  }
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

const sameSpan = (a: DateRange | null, b: DateRange | null) => (a === null || b === null ? a === b : a.from === b.from && a.to === b.to)

/**
 * 보고 기간 자료(AC-10021.6): 보는 기간과 같으면 그대로. 다르면 기간 · 합계 · 매출을 보고 기간 것으로 바꾸고,
 * 보는 기간에만 맞는 비트 칸(세 칸 · 처방별 신환·재진 · 원장님별 진료)은 비운다(그 기간 숫자가 아니다). 날 숫자 · 12달 · 서버 표는 그대로다.
 * 합친 의사랑 자료(uis)도 보는 기간 것이라 다르면 보고 기간 것(own.uis, 없으면 null — 의사랑 글 그대로)으로 바꾼다(AC-11110.9)
 */
export function reportSources(
  main: BoardSources,
  period: BoardPeriod,
  own: { totals: BoardTotals | null; revenue: RevenueInput | null; uis?: BoardSources['uis'] },
): BoardSources {
  if (sameSpan(main.period.range, period.range) && sameSpan(main.period.prev, period.prev)) return main
  return { ...main, period, totals: own.totals, revenue: own.revenue, bit: null, split: null, doctorRx: null, lines: null, uis: own.uis ?? null }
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
  const lastDay = addDays(today, -1)
  const list: BoardSources[] = [main, ...extra]
  for (const one of saved) {
    const period = boardPeriod(one.pick, { today, savedAt: one.savedAt })
    const range = rangeOf(today, statsChoiceOf(one.pick, today), false)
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

/** 누를 때 한 번 읽어 받는 HTML 기간 목록을 만든다: 저장본(최근 30일 · 올해 누적 + 달마다 board 줄)과 그 기간들의 저장 매출. 읽기가 실패하면 그 부분 없이 */
export async function readExportSources(main: BoardSources, extra: readonly BoardSources[]): Promise<BoardSources[]> {
  let rows: SavedSnapshotRow[] = []
  try {
    rows = await readSnapshots(['q30d', 'ytd'])
  } catch {
    rows = []
  }
  const saved = savedExports(rows)
  const today = main.period.today
  const firsts = saved.map((one) => readSpan(rangeOf(today, statsChoiceOf(one.pick, today), false)).from)
  if (firsts.length === 0) return exportSources(main, extra, saved, null)
  const from = firsts.reduce((a, b) => earlier(a, b))
  let days: SavedRevenueDay[] | null = null
  try {
    days = await createRevenueStore(supabaseBrowser()).loadDays({ from, to: addDays(today, -1) })
  } catch {
    days = null
  }
  return exportSources(main, extra, saved, days === null ? null : { days, groups: main.revenue?.groups ?? [] })
}

// ── 훅 ──────────────────────────────────────────────────

type BoardAsk = (ask: DateRange & { previous?: DateRange | null; today: string; appts?: readonly BoardAppt[] }) => Promise<BoardTotals | null>

export type BoardSourcesInput = Omit<BoardSourceParts, 'totals'> & {
  /** 저장본 board 합계(고른 열쇠). 이 기기에서 불러왔으면 Worker 답이 null일 때만 쓴다(AC-10027.3) */
  snapTotals: BoardTotals | null
  /** 이 창에서 비트를 불러온 횟수(0이면 Worker 메모리에 진료 줄이 없다) */
  loads: number
  board: BoardAsk | null
  /** 내 병원 화면(관리자 보는 중이 아님) */
  own: boolean
  /** 비슷한 병원 가운데값 열쇠(저장본 열쇠와 같다). 직접 고른 기간이면 null */
  peerKey: PeerKey | null
}

type Tables = Omit<BoardSources['server'], 'peers'>
const NO_TABLES: Tables = { adCosts: [], doctorGoals: [], groupGoals: [] }
type Own = Pick<BoardSources, 'staff' | 'schedule' | 'inventory'>
const NO_OWN: Own = { staff: null, schedule: null, inventory: null }

const later = <T,>(run: () => T | Promise<T>): Promise<T> => Promise.resolve().then(run)
const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const valueOf = <T>(result: PromiseSettledResult<T>): T | null => (result.status === 'fulfilled' ? result.value : null)

// 견줄 기간 첫날(없으면 기간 첫날) ~ 기간 끝: 예약 · 바뀐 날 · 휴가 · 급여 달을 이 범위로 읽는다
function spanOf(period: BoardPeriod): DateRange {
  return { from: period.prev === null ? period.range.from : earlier(period.prev.from, period.range.from), to: period.range.to }
}

/**
 * Worker board에 기간 · 견줄 기간 · 오늘과 그 기간 + 견줄 기간 예약 여섯 칸(toBoardAppts)을 실어 묻는다(AC-10007.4 · AC-10027.9 — 통계 탭 · 보고 미리 보기 같은 길).
 * 예약을 못 읽으면 예약 없이 묻는다(예약 칸만 빈다). 환자 줄(예약 차트번호)은 Worker로만 간다
 */
export async function boardWithAppts(board: BoardAsk, ask: DateRange & { previous: DateRange | null; today: string }): Promise<BoardTotals | null> {
  const first = ask.previous === null ? ask.from : earlier(ask.previous.from, ask.from)
  let appts: BoardAppt[] = []
  try {
    appts = toBoardAppts(await listAppts(supabaseBrowser(), first, ask.to))
  } catch {
    appts = [] // 예약을 못 읽으면 예약 칸만 빈다
  }
  return board({ from: ask.from, to: ask.to, previous: ask.previous, today: ask.today, appts })
}

// 그달 급여 줄이 있는 달마다 저장된 달 줄(없으면 빈 줄) + 인건비 셈(laborCost)
function staffMonths(months: readonly PayMonth[], lines: Parameters<typeof laborCost>[0], items: Parameters<typeof laborCost>[1]): StaffMonth[] {
  const keys = [...new Set([...months.map((row) => row.month), ...lines.map((line) => line.month)])].sort()
  return keys.flatMap((month) => {
    const row = months.find((one) => one.month === month) ?? { month, employerCost: null, costSavedOn: null, copiedOn: null }
    const cost = laborCost(lines, items, month, row.employerCost)
    return cost.count === 0 ? [] : [{ ...row, ...cost }]
  })
}

// 89: 작년 1월 1일 ~ 어제 저장된 매출(올해 1/1~어제 · 작년 같은 때를 견준다)
function ytdSpan(today: string): DateRange {
  const yesterday = addDays(today, -1)
  return { from: `${Number(yesterday.slice(0, 4)) - 1}-01-01`, to: yesterday }
}

function ytdOf(sources: BoardSources, days: readonly SavedRevenueDay[]): SummarySlice['ytd'] {
  const yesterday = addDays(sources.period.today, -1)
  const range = rangeOf(sources.period.today, { kind: 'custom', unit: 'month', from: `${yesterday.slice(0, 4)}-01-01`, to: yesterday }, false)
  const revenue: RevenueInput = { range, lastDay: yesterday, days, codes: [], monthCodes: [], groups: [], noDayCodes: false }
  return collectSummary({ ...sources, revenue, goals: null }).ytd
}

/** sources · data와 출처: fromSaved = 이 창에서 불러왔지만 Worker board 답이 null이라(불러온 범위 밖) 저장본 합계로 그림(기간 줄 칩은 저장본 칩, AC-10027.3) */
export function useBoardSources(input: BoardSourcesInput): { sources: BoardSources; data: BoardData; fromSaved: boolean } {
  const { period, loads, board, own, peerKey, snapTotals } = input
  const { today } = period
  const span = spanOf(period)

  // 새 표 셋: 처음 한 번. 실패한 표는 빈 목록(그 카드는 까닭 한 줄)
  const [tables, setTables] = useState<Tables>(NO_TABLES)
  useEffect(() => {
    let alive = true
    const client = supabaseBrowser()
    void Promise.allSettled([later(() => loadAdCosts(client)), later(() => loadDoctorGoals(client)), later(() => loadGroupGoals(client))]).then(([ad, doctor, group]) => {
      if (alive) setTables({ adCosts: valueOf(ad) ?? [], doctorGoals: valueOf(doctor) ?? [], groupGoals: valueOf(group) ?? [] })
    })
    return () => {
      alive = false
    }
  }, [])

  // 비슷한 병원 가운데값: 기간 열쇠마다. 열쇠가 없거나 실패면 null
  const [peers, setPeers] = useState<{ key: PeerKey; rows: BoardSources['server']['peers'] } | null>(null)
  useEffect(() => {
    if (peerKey === null) return
    let alive = true
    later(() => readPeerMedians(supabaseBrowser(), peerKey)).then(
      (rows) => alive && setPeers({ key: peerKey, rows }),
      () => alive && setPeers({ key: peerKey, rows: null }),
    )
    return () => {
      alive = false
    }
  }, [peerKey])
  const peerRows = peerKey !== null && peers?.key === peerKey ? peers.rows : null

  // 이 기기 Worker 합계: 불러온 뒤 기간 · 견줄 기간이 바뀔 때마다. 예약 여섯 칸(toBoardAppts)만 Worker로 간다
  const prevFrom = period.prev?.from ?? null
  const prevTo = period.prev?.to ?? null
  const ask = `${loads}|${period.range.from}|${period.range.to}|${prevFrom}|${prevTo}|${today}`
  const [worker, setWorker] = useState<{ ask: string; totals: BoardTotals | null } | null>(null)
  useEffect(() => {
    if (loads === 0 || board === null) return
    let alive = true
    const previous = prevFrom === null || prevTo === null ? null : { from: prevFrom, to: prevTo }
    boardWithAppts(board, { from: period.range.from, to: period.range.to, previous, today }).then(
      (totals) => alive && setWorker({ ask, totals }),
      () => alive && setWorker({ ask, totals: null }),
    )
    return () => {
      alive = false
    }
  }, [ask, loads, board, period.range.from, period.range.to, prevFrom, prevTo, today])
  // 불러왔으면 Worker 답, 그 답이 null(불러온 범위 밖 · 못 셈)이면 그 기간 저장본 합계(AC-10027.3). 안 불러왔으면 저장본 합계
  const answered = loads > 0 && worker?.ask === ask ? worker : null
  const fromSaved = answered !== null && answered.totals === null && snapTotals !== null
  const totals = loads > 0 ? (answered === null ? null : (answered.totals ?? snapTotals)) : snapTotals

  // 직원 급여 · 근무표 · 재고: 내 병원 화면만, 견줄 기간 첫날 ~ 기간 끝
  const spanKey = `${span.from}|${span.to}`
  const [mine, setMine] = useState<{ key: string } & Own>({ key: '', ...NO_OWN })
  useEffect(() => {
    if (!own) return
    let alive = true
    const [from, to] = spanKey.split('|') as [string, string]
    const fromMonth = monthOf(from)
    const toMonth = monthOf(to)
    // 저장소 만들기 · 부르기가 바로 던져도(가짜 · 연결 없음) 그 칸만 null이 되게 늘 약속으로 감싼다
    const store = later(() => createStaffStore(supabaseBrowser()))
    void Promise.allSettled([
      store.then((one) => one.loadSettings()),
      store.then((one) => one.listPayMonths(fromMonth, toMonth)),
      store.then((one) => one.listPayLines(fromMonth, toMonth)),
      store.then((one) => one.listMembers()),
      store.then((one) => one.listPlans()),
      store.then((one) => one.listChanges({ from, to })),
      store.then((one) => one.listLeaves({ from, to })),
      later(() => loadInventory({ seed: false })),
    ]).then(([settings, payMonths, payLines, members, plans, changes, leaves, inventory]) => {
      if (!alive) return
      const s = valueOf(settings)
      const m = valueOf(payMonths)
      const l = valueOf(payLines)
      const mem = valueOf(members)
      const p = valueOf(plans)
      const c = valueOf(changes)
      const lv = valueOf(leaves)
      const inv = valueOf(inventory)
      setMine({
        key: spanKey,
        staff: s === null || m === null || l === null ? null : staffMonths(m, l, s.payItems),
        schedule: mem === null || p === null || c === null || lv === null ? null : { members: mem, plans: p, changes: c, leaves: lv },
        inventory: inv === null || inv === 'failed' ? null : inv.items,
      })
    })
    return () => {
      alive = false
    }
  }, [own, spanKey])
  const shownMine: Own = own && mine.key === spanKey ? mine : NO_OWN

  // 89 올해 누적 매출: 오늘마다 한 번
  const ytdRead = ytdSpan(today)
  const [ytdDays, setYtdDays] = useState<{ key: string; days: SavedRevenueDay[] } | null>(null)
  useEffect(() => {
    let alive = true
    const key = `${ytdRead.from}|${ytdRead.to}`
    later(() => createRevenueStore(supabaseBrowser()).loadDays({ from: ytdRead.from, to: ytdRead.to })).then(
        (days) => alive && setYtdDays({ key, days }),
        () => alive && setYtdDays(null),
      )
    return () => {
      alive = false
    }
  }, [ytdRead.from, ytdRead.to])

  const {
    hospitalName,
    profile,
    days,
    wide,
    revenue,
    range,
    lastDay,
    groups,
    sunap,
    calendar,
    goals,
    bit,
    checks,
    split,
    lines,
    report,
    months,
    helperVersion,
    uis,
  } = input
  const sources = useMemo(
    () =>
      boardSources(
        { period, hospitalName, profile, days, wide, revenue, range, lastDay, groups, sunap, calendar, goals, bit, checks, split, lines, report, totals, months, helperVersion, uis },
        { server: { ...tables, peers: peerRows }, ...shownMine },
      ),
    [period, hospitalName, profile, days, wide, revenue, range, lastDay, groups, sunap, calendar, goals, bit, checks, split, lines, report, totals, months, helperVersion, uis, tables, peerRows, shownMine],
  )
  const ytdKey = `${ytdRead.from}|${ytdRead.to}`
  const ytdShown = ytdDays !== null && ytdDays.key === ytdKey ? ytdDays.days : null
  const data = useMemo(() => withYtd(collectAll(sources), ytdShown === null ? null : ytdOf(sources, ytdShown)), [sources, ytdShown])
  return { sources, data, fromSaved }
}
