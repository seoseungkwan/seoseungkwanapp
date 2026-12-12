'use client'

import { useEffect, useMemo, useState } from 'react'
import { rangeOf, readSpan } from '@/components/stats/view'
import { addDays, monthOf } from '@/lib/analytics/dates'
import type { BoardAppt, BoardTotals } from '@/lib/analytics/board'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians, type PeerKey } from '@/lib/storage/boardTables'
import { listAppts } from '@/lib/storage/calendar'
import { loadInventory } from '@/lib/storage/inventory'
import { createRevenueStore } from '@/lib/storage/revenue'
import { readSnapshots } from '@/lib/storage/snapshots'
import { createStaffStore } from '@/lib/storage/staff'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { SavedRevenueDay } from '@/types/revenue'
import type { SavedSnapshotRow } from '@/types/snapshot'
import { toBoardAppts } from '@/workers/statsClient'
import { collectAll, type BoardData, type BoardSources } from './collect'
import { statsChoiceOf } from './periods'
import { boardSources, earlier, exportSources, savedExports, spanOf, staffMonths, withYtd, ytdOf, ytdSpan, type BoardSourceParts } from './sources'

// 통계 탭 화면 자료(spec stats-board TASK-21, design.md §2 · §6): 통계 화면이 이미 부른 훅들의 값(useStatsData 날 숫자 · useStatsRevenue ·
// useStatsCalendar · useStatsGoals · useStatsSunap · useWideDays · useSavedSnapshot · useStatsRxGroups · useClinicProfile · 비트 섹션 답)과
// 이 훅이 읽는 것(새 표 넷 boardTables · Worker board 합계와 그 예약 여섯 칸 · 직원 급여 · 근무표 · 재고 · 89 올해 누적 매출)을
// BoardSources 하나로 모은다. 모양 바꾸기는 순수 함수(boardSources · reportSources)에만 두어 시험이 바로 본다 — sources.ts(의원 비교와 함께 씀)에 있고 여기서 다시 내보낸다.
// 환자 줄(예약 차트번호)은 Worker로만 가고 화면 자료 · 서버로는 합계만 간다(Worker 답이 합계뿐이다). 원장님 목표는 이름 열쇠 · 묶음 주 목표는
// 통계 탭 묶음 열쇠(groupKey) 그대로 넘긴다. 관리자 보는 중(own 거짓)이면 직원 · 근무표 · 재고는 읽지 않는다(그 의원 화면에서만 본다)

export { boardSources, exportSources, reportSources, savedExports, withYtd } from './sources'
export type { BoardExtras, BoardSourceParts, SavedExport } from './sources'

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
const valueOf = <T>(result: PromiseSettledResult<T>): T | null => (result.status === 'fulfilled' ? result.value : null)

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
