'use client'

import { useEffect } from 'react'
import { enterBackground, waitBackground, wantBackground } from '@/components/claim/bitLane'
import { useReadOnly } from '@/components/shell/viewing'
import { pickSetOf } from '@/components/stats/pickSet'
import { todayInKorea } from '@/lib/analytics/dates'
import { canReachHelper, openHelper } from '@/lib/helperLink/connect'
import { tellSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import { claimUpload, readMyUploadPlan, readSavedSalesDays, readStatsMarks, reportUpload, withDeskQty } from '@/lib/storage/autoUpload'
import { deskClaimUpload, deskReportUpload, readDeskCoverage, readDeskSalesMarks, readDeskStatsMarks, readDeskUploadPlan } from '@/lib/storage/deskUpload'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { readInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeekMarks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { createRevenueStore } from '@/lib/storage/revenue'
import { readSnapshotMarks, saveSnapshots } from '@/lib/storage/snapshots'
import { readStayCodes } from '@/lib/storage/stayCodes'
import { readCoverage, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { loadSunapSettings } from '@/lib/storage/sunap'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { readViewKey } from '@/lib/supabase/viewKey'
import { createStatsWorker } from '@/workers/statsClient'
import { cohortFillOf } from './cohortFill'
import { giveUploadKey } from './keyIssue'
import { pickAccess, runUpload, uploadGroupsOf, type RunEnd, type UploadAccess, type UploadGroups } from './runUpload'
import { snapModeOf } from './snapMode'

// 저절로 올리기 자리(spec admin-view REQ-8021 AC-8021.1·AC-8024.7, design.md '저절로 올리기 — 돌리기'). 앱 틀(AppShell)이 늘 그린다.
// 아무것도 그리지 않는다(올리는 중 표시·완료 알림·오류 모두 없음). 쪽을 연 뒤 15초(첫 화면·대시보드 비트 읽기가 먼저) 기다리고,
// 탭이 보이는 중이 아니면 보일 때까지 기다렸다가 runUpload를 한 번 부른다(탭 사이를 옮겨도 앱 틀이 남아 다시 부르지 않는다).
// 단 비트 화면이 통로를 쥐고 있어 못 잡았거나 화면에게 비켜 끊었으면('lane-busy') 그만두지 않고, 이 쪽이 열려 있는 동안
// 통로가 풀리면(쥔 화면이 모두 떠나면, bitLane.waitBackground) 다시 15초 · 보이는 중을 기다려 그날 할 일을 다시 해 본다
// (AC-8021.8, 마지막 검토 뒤 고침). 한 번에 하나만 돌고, 같은 날에는 다 끝난 뒤('ended') 다시 돌지 않는다.
// 켜 둔 탭(spec upload-new-day REQ-2501): 5분마다 한국 날짜를 보고, 마지막으로 시작한 날과 다르면 다시 15초 · 보이는 중을 기다려 돈다.
// 도는 중에 탭이 숨어 끊겼거나(끝날 때 보이는 중이 아님) 5분 한도로 남은 일이 있으면('more') 같은 날 다음 날짜 확인에서 다시 해 본다
// (하루 CUT_RETRIES번까지, AC-2501.8).
// 치료 현황 · 통째 저장(무거운 일, AC-2502.2 · AC-10038.1)은 이 탭이 그날 끝까지 돌기 전이면 어제까지 이미 다 올라와 있어도 넣는다(again 참, spec quiet-upload
// AC-18204.4) — 도우미의 조용한 쪽이 먼저 돌아도 예약 쓰는 병원의 통째 저장과 비켜 남긴 치료 현황이 빠지지 않는다. 할지 말지는 저장 표시가 정한다.
// 끝까지 돌았으면 그날 새로 고쳐도 되풀이하지 않는다(표시가 새것이 되지 않는 병원이 새로 고칠 때마다 비트를 길게 읽지 않게, AC-18204.5)
// 시작할 때 기다리던 다른 시작 길(15초 시계·보이기 기다림·통로 풀림 기다림)은 모두 지운다(같은 날 두 번 돌지 않게, AC-2501.2).
// 보는 중(useReadOnly·보기 쿠키)이거나 확장 통로가 없는 PC면 아무것도 하지 않는다. 원장 계획 → 데스크 계획 차례로 길을 고른다.
// 신환 따라가기 한 번 채우기(spec treat-cohort AC-2573.3): 로그인 사용자 id(이 브라우저 세션)의 브라우저 저장소 표시를 injFill로 넘긴다
// 달마다 통째 저장 방식 기억(spec snap-split AC-10305.1)도 같은 사용자 id로 만들어 snapMode로 넘긴다(큰 의원은 그 달 나눠 읽기)
// 올리기가 끝나면 이 PC 도우미에 올리기 열쇠를 맡긴다(spec quiet-upload REQ-18204) — 그 뒤로는 웹앱을 안 열어도 도우미가 스스로 올린다

export const START_DELAY_MS = 15_000
// 날짜 확인 사이(AC-2501.1)와 숨어서 끊긴 뒤 같은 날 다시 해 보는 수(AC-2501.8)
export const DAY_CHECK_MS = 5 * 60_000
export const CUT_RETRIES = 3
/** 탭 저장소 칸: 이 탭이 무거운 일까지 끝까지 돌린 한국 날짜(AC-18204.5) */
export const HEAVY_DAY = 'ssk-upload-heavy-day'

// 원장 길: TASK-17 함수 + 통계 탭과 같은 읽기·저장(RLS 내 병원). 주사치료 현황 표시·저장은 표(spec inj-save AC-8204.6),
// 통계 통째 저장 표시·저장도 표, 만든 줄 · 고른 처방 코드는 통계 탭과 같은 읽기(spec stats-snapshot AC-4203.6, new-stay AC-10906.3)
const OWNER: UploadAccess = {
  readPlan: readMyUploadPlan,
  claim: claimUpload,
  report: reportUpload,
  readSalesMarks: readSavedSalesDays,
  readCoverage: (range) => readCoverage(range),
  readStatsMarks,
  saveRevenue: (range, result) => createRevenueStore(supabaseBrowser()).saveRange(range, result),
  saveStats: (input) => saveStats(input),
  readInjMarks: (from, to) => readInjWeekMarks(from, to),
  saveInjWeeks: (rows) => saveInjWeeks(rows),
  readSnapshotMarks: () => readSnapshotMarks(),
  readDoctorLines: () => readDoctorLines(),
  readStayCodes: () => readStayCodes(),
  saveSnapshots: (rows) => saveSnapshots(rows),
}

// 데스크 길: 정의자 함수만(데스크는 매출·통계·주사치료 현황 값을 읽지 못하고 표에 바로 쓰지 않는다, REQ-8024·AC-8204.6).
// 통계 통째 저장도 정의자 함수 둘(표시·쓰기), 만든 줄 · 고른 처방 코드만 데스크 읽기 정책으로 표를 읽는다(spec stats-snapshot AC-4201.6·AC-4203.6, new-stay AC-10906.3)
const DESK: UploadAccess = {
  readPlan: readDeskUploadPlan,
  claim: deskClaimUpload,
  report: deskReportUpload,
  // 날마다 총투여량 저장 표시도(spec inv-bit-out AC-17702.5, desk_sales_qty_marks — 실패하면 표시 없이 지금처럼)
  readSalesMarks: withDeskQty(readDeskSalesMarks),
  readCoverage: readDeskCoverage,
  readStatsMarks: readDeskStatsMarks,
  saveRevenue: (range, result) => createRevenueStore(supabaseBrowser(), { desk: true }).saveRange(range, result),
  saveStats: (input) => saveStats(input, { desk: true }),
  readInjMarks: (from, to) => readInjWeekMarks(from, to, { desk: true }),
  saveInjWeeks: (rows) => saveInjWeeks(rows, { desk: true }),
  readSnapshotMarks: () => readSnapshotMarks({ desk: true }),
  readDoctorLines: () => readDoctorLines(),
  readStayCodes: () => readStayCodes(),
  saveSnapshots: (rows) => saveSnapshots(rows, { desk: true }),
}

// 처방 묶음(stats_rx_groups)과 수납일지 설정(sunap_settings)을 다 읽는다. 데스크도 이 두 표는 읽을 수 있다.
// 고른 저장 묶음(inj-group AC-8303.2)도 함께 읽는다(원장·데스크 같은 함수). 그 읽기만 실패하면 inj = null — 이번 열기 inj-week 할 일만 없다
const readGroups = (): Promise<UploadGroups> =>
  Promise.all([
    listStatsRxGroups(),
    loadSunapSettings(supabaseBrowser()),
    readInjGroupChoice().then(
      (id) => ({ ok: true as const, id }),
      () => ({ ok: false as const }),
    ),
  ]).then(([rows, settings, pick]) => {
    const groups = uploadGroupsOf(rows, settings, pick.ok ? pick.id : null)
    return pick.ok ? groups : { ...groups, inj: null }
  })

// 고른 처방(stats_rx_picks, spec rx-month-once AC-4304.4)을 묶음 정의와 함께 읽어 pickSetOf로 picks를 채운다(원장·데스크 같은 함수).
// 그 읽기만 실패하면 picks 열쇠가 없다(= 못 읽음 — 통계 요청에는 null, (라)는 고르기 조건을 보지 않음). 다른 묶음·통계 일은 그대로다
const readGroupsWithPicks = (): Promise<UploadGroups> =>
  Promise.all([
    readGroups(),
    readRxPicks()
      .then(pickSetOf)
      .then(
        (picks) => ({ ok: true as const, picks }),
        () => ({ ok: false as const }),
      ),
  ]).then(([groups, pick]) => (pick.ok ? { ...groups, picks: pick.picks } : groups))

// 로그인 사용자 id(이 브라우저 세션). 세션 없음·읽기 실패(던짐)면 null — 한 번 채우기 표시를 보지 않는다(AC-2573.3)
async function sessionUserId(): Promise<string | null> {
  try {
    const { data } = await supabaseBrowser().auth.getSession()
    const id = data.session?.user.id
    return typeof id === 'string' && id !== '' ? id : null
  } catch {
    return null
  }
}

/** 저장 함수 넷 가운데 하나라도 성공하면 saved를 부른다(spec saved-first AC-12702.1). 나머지는 그대로다 */
function noting(access: UploadAccess, saved: () => void): UploadAccess {
  const note = async <T,>(work: Promise<T>): Promise<T> => {
    const done = await work
    saved()
    return done
  }
  const { saveSnapshots } = access
  return {
    ...access,
    saveRevenue: (range, result) => note(access.saveRevenue(range, result)),
    saveStats: (input) => note(access.saveStats(input)),
    saveInjWeeks: (rows) => note(access.saveInjWeeks(rows)),
    ...(saveSnapshots === undefined ? {} : { saveSnapshots: (rows) => note(saveSnapshots(rows)) }),
  }
}

// 탭 저장소가 막힌 브라우저면 늘 '아직'이다
function heavyDone(today: string): boolean {
  try {
    return sessionStorage.getItem(HEAVY_DAY) === today
  } catch {
    return false
  }
}
function markHeavy(today: string): void {
  try {
    sessionStorage.setItem(HEAVY_DAY, today)
  } catch {
    // 적지 못하면 다음 새로 고침 때 표시를 보고 한 번 더 한다
  }
}

async function startUpload(signal: AbortSignal, today: string, saved: () => void): Promise<RunEnd> {
  if (readViewKey(document.cookie) !== null) return 'ended'
  // 확장이 있거나 크롬 허용이 이미 된(granted) PC만 돈다. 뒤에서는 크롬 묻는 창을 띄우지 않는다(spec helper-direct AC-10804.5)
  if (!(await canReachHelper())) return 'ended'
  const picked = await pickAccess([OWNER, DESK])
  if (picked === null || signal.aborted) return 'ended'
  // 같은 세션 사용자 id로 한 번 채우기 표시와 달마다 통째 저장 방식 기억(spec snap-split AC-10305.1)을 만든다
  const userId = await sessionUserId()
  const injFill = cohortFillOf(userId)
  const snapMode = snapModeOf(userId)
  if (signal.aborted) return 'ended'
  const access = noting(picked.access, saved)
  let finished = false
  const end = await runUpload({
    access: {
      ...access,
      report: (tab, report) => {
        // 도우미가 꺼졌거나 옛 판이라 못 한 것은 끝까지 돈 것이 아니다
        finished = report.done && !/^E-(BRIDGE|HELPER)-/.test(report.error ?? '')
        return access.report(tab, report)
      },
    },
    plan: picked.plan,
    readGroups: readGroupsWithPicks,
    open: () => {
      const worker = createStatsWorker()
      // 다른 창이 쥐었으면 다시 붙지 않고 다음 차례에 한다(specs/bridge-busy AC-16102.3)
      return { worker, bridge: openHelper({ allowPrompt: false, worker, retryBusy: false }) }
    },
    lane: { enterBackground },
    locks: typeof navigator !== 'undefined' ? navigator.locks : undefined,
    subtle: globalThis.crypto?.subtle,
    now: Date.now,
    today,
    tab: crypto.randomUUID(),
    page: document,
    signal,
    again: !heavyDone(today),
    injFill,
    snapMode,
  })
  if (end === 'ended' && finished && !signal.aborted && document.visibilityState === 'visible') markHeavy(today)
  if (end !== 'lane-busy' && userId !== null) {
    await giveUploadKey({ userId, today, signal, lane: { enterBackground }, open: () => openHelper({ allowPrompt: false, retryBusy: false }) })
  }
  return end
}

export function AutoUpload(): null {
  const readOnly = useReadOnly()
  useEffect(() => {
    if (readOnly) return
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let dayTimer: ReturnType<typeof setTimeout> | undefined
    let stopWaiting = () => {}
    let running = false
    // 마지막으로 시작한 한국 날짜(아직 시작 전이면 null) · 그 run이 숨어서 끊겼나 · 그 날 끊긴 뒤 다시 해 본 수
    let ranDay: string | null = null
    let cut = false
    let retries = 0
    // 통로 바람(AC-10039.9): 화면에 밀린 뒤부터 다음 run이 lane-busy가 아닌 끝으로 끝날 때까지 쥔다(쉬는 화면 · 예약 60초가 본다)
    let dropWant: (() => void) | null = null
    const releaseWant = () => {
      dropWant?.()
      dropWant = null
    }
    const start = () => {
      if (running || controller.signal.aborted) return
      // 기다리던 다른 시작 길은 이 시작으로 끝난다(AC-2501.2)
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
      stopWaiting()
      stopWaiting = () => {}
      const today = todayInKorea()
      // 새 날짜면 다시 3번
      if (today !== ranDay) retries = 0
      ranDay = today
      cut = false
      running = true
      let wrote = false
      startUpload(controller.signal, today, () => {
        wrote = true
      })
        .catch((): RunEnd => 'ended')
        .then((end) => {
          running = false
          if (controller.signal.aborted) return
          // 저장한 것이 있으면 열려 있는 통계 화면이 방금 저장한 숫자로 바뀌게 한다(spec saved-first AC-12702.1)
          if (wrote) tellSnapshotsSaved()
          if (end !== 'lane-busy') {
            releaseWant()
            cut = end === 'more' || document.visibilityState !== 'visible'
            return
          }
          // 화면에 비켜 끝난 run은 풀리면 다시 한다. 같은 날 다시 하기 수(retries)에는 들지 않는다
          if (dropWant === null) dropWant = wantBackground()
          stopWaiting = waitBackground(later)
        })
    }
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      document.removeEventListener('visibilitychange', onVisible)
      start()
    }
    const whenVisible = () => {
      if (document.visibilityState === 'visible') start()
      else document.addEventListener('visibilitychange', onVisible)
    }
    // 연 뒤(또는 통로가 풀린 뒤) 15초를 기다리고 보이는 중이면 돈다
    function later() {
      clearTimeout(timer)
      timer = setTimeout(whenVisible, START_DELAY_MS)
    }
    // 5분마다: 날짜가 바뀌었거나(AC-2501.1) 같은 날 끝까지 못 했으면(AC-2501.8) 15초 뒤 다시. 도는 중·첫 시작 전이면 넘어간다
    const checkDay = () => {
      if (!running && ranDay !== null) {
        if (todayInKorea() !== ranDay) {
          later()
        } else if (cut && retries < CUT_RETRIES) {
          cut = false
          retries += 1
          later()
        }
      }
      dayTimer = setTimeout(checkDay, DAY_CHECK_MS)
    }
    later()
    dayTimer = setTimeout(checkDay, DAY_CHECK_MS)
    return () => {
      clearTimeout(timer)
      clearTimeout(dayTimer)
      stopWaiting()
      releaseWant()
      document.removeEventListener('visibilitychange', onVisible)
      controller.abort()
    }
  }, [readOnly])
  return null
}
