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
import { rangeOf, type StatsRange } from '@/components/stats/view'
import { addDays, compareYmd, monthOf } from '@/lib/analytics/dates'
import type { BoardAppt, BoardTotals } from '@/lib/analytics/board'
import { compareVersions } from '@/lib/bridge/handshake'
import { BOARD_HELPER } from '@/lib/bridge/versions'
import { laborCost } from '@/lib/staff/pay'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians, type PeerKey } from '@/lib/storage/boardTables'
import { listAppts } from '@/lib/storage/calendar'
import { loadInventory } from '@/lib/storage/inventory'
import { createRevenueStore } from '@/lib/storage/revenue'
import { createStaffStore } from '@/lib/storage/staff'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { SavedRevenueDay } from '@/types/revenue'
import type { SavedReport, SnapshotBitBody, SnapshotWideBody } from '@/types/snapshot'
import type { PayMonth } from '@/types/staff'
import type { BitSectionsView, DoctorLines, RxSplitView, StatsChecks } from '@/types/stats'
import type { BoardPeriod } from '@/types/statsBoard'
import { toBoardAppts } from '@/workers/statsClient'
import { collectAll, type BoardData, type BoardSources, type StaffMonth } from './collect'
import { collectSummary, type SummarySlice } from './collect/summary'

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
    doctors: doctorsOf(totals),
    clinic: { name: parts.hospitalName, emr: emrOf(profile), hours: profile.state === 'ready' ? profile.profile.hours : null },
    staff: extras.staff,
    schedule: extras.schedule,
    inventory: extras.inventory,
    server: extras.server,
    helper: { version, board: version !== null && compareVersions(version, BOARD_HELPER) >= 0 },
  }
}

// 원장님 고르기 목록(AC-10026.1): board 합계 원장님 줄의 접수 원장님 코드. 코드 ↔ 이름 표는 board 합계에 없어 이름 자리에도 코드를 두고,
// 숫자만 5자리 넘는 코드는 앞말을 붙여 차트번호 모양이 아니게 한다(docLabel과 같은 규칙). 줄 열쇠는 'd:' + 코드(TASK-22 docKey) — 합치기 전 판(code 칸)도 읽는다
const DOC_PREFIX = 'd:'
const CHART_LIKE = /^\d{5,}$/
function doctorsOf(totals: BoardTotals | null): BoardSources['doctors'] {
  const rows = (totals?.summary?.docs ?? []) as readonly unknown[]
  const codes = rows.flatMap((row) => {
    const { key, code } = row as { key?: unknown; code?: unknown }
    if (typeof key === 'string' && key.startsWith(DOC_PREFIX)) return [key.slice(DOC_PREFIX.length)]
    return typeof code === 'string' ? [code] : []
  })
  return [...new Set(codes)].filter((code) => code !== '').map((code) => ({ code, name: CHART_LIKE.test(code) ? `원장님 ${code}` : code }))
}

const sameSpan = (a: DateRange | null, b: DateRange | null) => (a === null || b === null ? a === b : a.from === b.from && a.to === b.to)

/**
 * 보고 기간 자료(AC-10021.6): 보는 기간과 같으면 그대로. 다르면 기간 · 합계 · 매출을 보고 기간 것으로 바꾸고,
 * 보는 기간에만 맞는 비트 칸(세 칸 · 처방별 신환·재진 · 원장님별 진료)은 비운다(그 기간 숫자가 아니다). 날 숫자 · 12달 · 서버 표는 그대로다
 */
export function reportSources(main: BoardSources, period: BoardPeriod, own: { totals: BoardTotals | null; revenue: RevenueInput | null }): BoardSources {
  if (sameSpan(main.period.range, period.range) && sameSpan(main.period.prev, period.prev)) return main
  return { ...main, period, totals: own.totals, revenue: own.revenue, bit: null, split: null, doctorRx: null, lines: null }
}

/** 89 올해 누적 칸만 바꿔 끼운다(보고 기간 자료도 같은 값을 쓴다) */
export function withYtd(data: BoardData, ytd: SummarySlice['ytd'] | null): BoardData {
  if (ytd === null) return data
  return { ...data, slices: { ...data.slices, summary: { ...data.slices.summary, ytd } } }
}

// ── 훅 ──────────────────────────────────────────────────

export type BoardSourcesInput = Omit<BoardSourceParts, 'totals'> & {
  /** 저장본 board 합계(고른 열쇠). 이 기기에서 불러왔으면 쓰지 않는다 */
  snapTotals: BoardTotals | null
  /** 이 창에서 비트를 불러온 횟수(0이면 Worker 메모리에 진료 줄이 없다) */
  loads: number
  board: ((ask: DateRange & { previous?: DateRange | null; today: string; appts?: readonly BoardAppt[] }) => Promise<BoardTotals | null>) | null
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

export function useBoardSources(input: BoardSourcesInput): { sources: BoardSources; data: BoardData } {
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
    const from = previous === null ? period.range.from : earlier(previous.from, period.range.from)
    void (async () => {
      let appts: BoardAppt[] = []
      try {
        appts = toBoardAppts(await listAppts(supabaseBrowser(), from, period.range.to))
      } catch {
        appts = [] // 예약을 못 읽으면 예약 칸만 빈다
      }
      try {
        const totals = await board({ from: period.range.from, to: period.range.to, previous, today, appts })
        if (alive) setWorker({ ask, totals })
      } catch {
        if (alive) setWorker({ ask, totals: null })
      }
    })()
    return () => {
      alive = false
    }
  }, [ask, loads, board, period.range.from, period.range.to, prevFrom, prevTo, today])
  const totals = loads > 0 ? (worker?.ask === ask ? worker.totals : null) : snapTotals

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
  } = input
  const sources = useMemo(
    () =>
      boardSources(
        { period, hospitalName, profile, days, wide, revenue, range, lastDay, groups, sunap, calendar, goals, bit, checks, split, lines, report, totals, months, helperVersion },
        { server: { ...tables, peers: peerRows }, ...shownMine },
      ),
    [period, hospitalName, profile, days, wide, revenue, range, lastDay, groups, sunap, calendar, goals, bit, checks, split, lines, report, totals, months, helperVersion, tables, peerRows, shownMine],
  )
  const ytdKey = `${ytdRead.from}|${ytdRead.to}`
  const ytdShown = ytdDays !== null && ytdDays.key === ytdKey ? ytdDays.days : null
  const data = useMemo(() => withYtd(collectAll(sources), ytdShown === null ? null : ytdOf(sources, ytdShown)), [sources, ytdShown])
  return { sources, data }
}
