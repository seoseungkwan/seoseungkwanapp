'use client'

import { useEffect } from 'react'
import { enterBackground } from '@/components/claim/bitLane'
import {
  runRevisit,
  type RevisitLaneBridge,
  type RevisitWorkerHandle,
  type RunDeps,
  type RunOutcome,
  type RunRequest,
} from '@/components/revisit/run/runRevisit'
import { useReadOnly } from '@/components/shell/viewing'
import { helperReach, openHelper } from '@/lib/helperLink/connect'
import { RETRY_AFTER_MS, dueKind } from '@/lib/revisit/schedule'
import { loadInjectionSettings } from '@/lib/storage/injectionSettings'
import { claimRevisitRun, listRevisitRuns, loadRevisitPlan, reportRevisitRun, type RevisitClaim, type RevisitReport } from '@/lib/storage/revisitSync'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { readViewKey } from '@/lib/supabase/viewKey'
import type { InjectionItem } from '@/types/patients'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { RevisitPlan, RevisitRun, RevisitRxGroup } from '@/types/revisit'

// 리비짓 저절로 넣기(spec revisit-sync REQ-9710 AC-9710.1 · 9710.3 · 9710.5 · 9710.6, design.md 3-7 · 5절 · 9절, TASK-13).
// 한 파일에 둔 까닭: design.md 3-7은 차례 판단을 revisitAuto.ts, 부품을 RevisitAuto.tsx로 나눴지만 두 이름은 대소문자만 달라
// 윈도우(대소문자를 가리지 않는 파일 시스템)에서 '…/RevisitAuto'가 revisitAuto.ts로 풀린다(tsc TS1149 · 시험이 다른 파일을 읽음).
// 그래서 같은 이름의 .ts 파일을 두지 않고 차례 판단(createRevisitAuto · startRevisitAuto, 시험 revisitAuto.test.ts)과 부품(RevisitAuto, 시험 RevisitAuto.test.tsx)을 여기 함께 둔다.
//
// ── 한 차례(createRevisitAuto().tick, 15초 뒤 · 30초마다, 본보기 gsheet/auto/sheetAuto.ts · autoUpload/AutoUpload.tsx) ──
//   1. 보는 중(보기 쿠키) · 확장 통로가 없는 브라우저(비트 PC 아님)면 끝 — 서버도 읽지 않는다.
//   2. 서버 계획(revisit_plan, 원장 · 데스크 둘 다). 꺼짐 · 넣는 PC 없음 · 저절로 꺼짐 · 멈춤 오류 · 할 일 없음이면 끝(통로를 건드리지 않음).
//      넣는 PC 아님 · 옛 판으로 정한 뒤 10분(PROBE_MS)이 안 됐고 서버 pc_tag가 그대로면 끝.
//   3. 최근 기록(revisit_runs, 원장만 보임 — 데스크는 빈 목록)으로 lib/revisit/schedule dueKind → 할 일(first → open → evening).
//      이 탭이 쉬기로 한 종류(아래)는 건너뛰고 다음 종류를 본다.
//   4. 통로 차례 bitLane.enterBackground(같은 쪽 화면이 쥐었으면 다음 차례) → navigator.locks 'ssk-revisit'(ifAvailable — 다른 탭이 넣는 중이면 건너뜀)
//      → runRevisit({kind, manual: false}). 통로 · Worker는 넣기 차례가 openLane을 부를 때 처음 연다. 끝나면 차례를 놓는다.
// 쉬기(서버를 두드리지 않게 — 서버 revisit_claim이 늘 다시 본다):
//   - 넣는 PC 아님(other-pc) · 열쇠 없음(nokey) · 옛 판(old) · 도우미 없음(no-helper): 10분(PROBE_MS) 동안 묻지 않음. 서버 pc_tag가 바뀌면 바로 다시 묻는다.
//   - 실패 · 멈춤으로 끝남(done error/stopped), 날마다 넣기가 화면에 비킴(yielded — 서버에 멈춤으로 적힘): 그 종류 30분(RETRY_AFTER_MS, AC-9710.5 다시 하기와 같음).
//   - 성공으로 끝남: 그 종류는 그날 다시 하지 않음(데스크는 기록을 못 봐 dueKind가 아직 할 일로 본다).
//   - 서버가 잡기를 주지 않음(busy — 이미 그날 넣음 · 실패 30분 안 · 그날 실패 3번 · 다른 넣기가 도는 중. 데스크는 어느 것인지 모른다):
//     날마다 넣기는 그날 그 종류를 다시 잡지 않는다(다음 차례 = 저녁 · 다음 날). 처음 1년은 3분(ALIVE_MS) 뒤 — 끊긴 처음 1년은 3분 뒤 이어 넣기다.
//   - 처음 1년이 화면에 비킴(끝 보고 없음 — 3분 뒤 이어 넣기), 잡기 전 오류(error), 다른 탭이 확장 연결을 쥠(lane-busy): 그 종류 3분(ALIVE_MS).
//   쉬기는 이 탭 메모리에만 있고, 서버 날짜(plan.today)가 바뀌면 지난 날 쉬기는 없어진다.
// 멈추면(앱 틀을 떠남) 새 일을 시작하지 않고 연 통로를 닫고 Worker를 끝내며 통로 차례를 바로 놓는다. 그 뒤로는 서버에 잡기 · 보고를 보내지 않는다
// (탭을 닫은 것과 같다 — 서버 기록은 3분 뒤 소식 끊김으로 닫히거나 처음 1년이면 이어 넣는다). [멈추기]는 쓰지 않는다(처음 1년이 '오늘 멈춤'이 되지 않게).
// 탭이 숨어도 돈다(9절). 무엇이 실패해도 던지지 않는다. 화면 쪽이라 환자 값은 오지 않는다(runRevisit · Worker가 숫자만 준다)
//
// ── 부품(RevisitAuto) ── 앱 틀(AppShell)이 props 없이 늘 그린다. 아무것도 그리지 않는다(넣는 중 표시 · 알림 · 소리 · 오류 모두 없음 —
// 결과는 서버 기록으로만 보인다). 진짜 deps(저장 층 · 처방 묶음 · bitLane · 확장 통로 + 새 revisit Worker · navigator.locks)만 잇는다.
// 보는 중(useReadOnly)이면 시작하지 않고, 앱 틀 뿌리라 ViewingProvider 밖이어도 차례마다 보기 쿠키를 본다(GoogleSheetAuto와 같음).
// 떠날 때(앱 틀을 벗어남 · 로그아웃) 멈추고 연 통로 · Worker를 닫는다
// 통로(spec helper-direct AC-10804.5): 확장이 있으면 확장으로, 없으면 크롬 허용이 이미 된(granted) PC만 바로 잇기로 붙는다(뒤에서는 크롬 묻는 창 없음)

export const START_DELAY_MS = 15_000
export const TICK_MS = 30_000
/** 넣는 PC 아님 · 옛 판으로 정한 뒤 다시 묻는 때(도우미를 새로 깔았거나 열쇠를 이 PC로 옮긴 경우) */
export const PROBE_MS = 10 * 60_000
/** 서버가 '살아 있는 넣기'로 보는 때(소식 3분). 처음 1년 잡기 · 잡기 전 오류 · 확장 연결이 바쁠 때 이만큼 쉰다 */
export const ALIVE_MS = 3 * 60_000
export const LOCK = 'ssk-revisit'
/** 할 일을 고를 때 읽는 최근 기록 줄 수(그날 성공 · 실패 3번 · 마지막 실패를 보기에 넉넉하게) */
export const RUNS_READ = 20

type AutoKind = 'first' | 'open' | 'evening'

export type RevisitLocks = {
  request(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => unknown): Promise<unknown>
}

export type RevisitAutoDeps = {
  /** 보는 중(관리자 보기 쿠키) */
  viewing(): boolean
  /** 이 브라우저에 확장 통로(chrome.runtime)가 있나 */
  canConnect(): boolean
  /** 저장 층 loadRevisitPlan */
  loadPlan(): Promise<RevisitPlan | null>
  /** 저장 층 listRevisitRuns(RUNS_READ) — 데스크는 빈 목록 */
  listRuns(): Promise<RevisitRun[]>
  /** 저장 층 claimRevisitRun */
  claim(a: RevisitClaim): Promise<string | null>
  /** 저장 층 reportRevisitRun */
  report(a: RevisitReport): Promise<void>
  /** 처방 묶음(통계 처방 추세 묶음 → revisitGroupsOf) */
  rxGroups(): Promise<RevisitRxGroup[]>
  /** 병원이 정한 정기 주사(loadInjectionSettings — 데스크도 읽는다) */
  injections(): Promise<InjectionItem[]>
  /** bitLane.enterBackground */
  enterBackground(stop: () => void): (() => void) | null
  /** 새 revisit Worker + 그 Worker를 붙인 통로(connectScreenBridge({runtime, worker})). 차례를 잡은 뒤 넣기 차례가 부를 때만 */
  open(): { bridge: RevisitLaneBridge; worker: RevisitWorkerHandle }
  locks: RevisitLocks | null
  now(): Date
  /** 넣기 차례(시험만 바꾼다). 없으면 runRevisit */
  run?: (deps: RunDeps, req: RunRequest) => Promise<RunOutcome>
}

/** 통계 처방 추세 묶음 → 꼬리표 판정 묶음(저장된 묶음의 id · 이름 · 코드만 새로) */
export function revisitGroupsOf(rows: readonly StatsRxGroup[]): RevisitRxGroup[] {
  return rows.flatMap((row) => (row.id === null ? [] : [{ id: row.id, name: row.name, codes: [...row.codes] }]))
}

const noop = () => {}

const once = (fn: () => void): (() => void) => {
  let called = false
  return () => {
    if (called) return
    called = true
    fn()
  }
}

/** 멈출 때 끝낼 수 있는 Worker: 끝내고 'error'를 들은 쪽에 알려 기다리던 답을 실패로 끝낸다(넣기 차례가 멈춰 서지 않게) */
function killable(worker: RevisitWorkerHandle): { worker: RevisitWorkerHandle; kill(): void } {
  const errorListeners = new Set<(event: Event) => void>()
  let dead = false
  const end = () => {
    dead = true
    try {
      worker.terminate()
    } catch {
      // 끝내기 실패는 무시한다
    }
  }
  return {
    worker: {
      postMessage: (message, transfer) => worker.postMessage(message, transfer),
      addEventListener: (type, listener) => {
        if (type === 'error') errorListeners.add(listener)
        worker.addEventListener(type, listener)
      },
      removeEventListener: (type, listener) => {
        if (type === 'error') errorListeners.delete(listener)
        worker.removeEventListener(type, listener)
      },
      terminate: end,
    },
    kill() {
      if (dead) return
      end()
      const event = { type: 'error', preventDefault: noop } as unknown as Event
      for (const listener of [...errorListeners]) {
        try {
          listener(event)
        } catch {
          // 다른 듣는 쪽은 그대로 부른다
        }
      }
    },
  }
}

/** 이번 차례가 쥔 것: 통로 차례 놓기 · 연 통로 · Worker 끝내기 */
type Session = { free(): void; opened: { bridge: RevisitLaneBridge; kill(): void } | null; asked: boolean }

export function createRevisitAuto(deps: RevisitAutoDeps): { tick(): Promise<void>; stop(): void } {
  const run = deps.run ?? runRevisit
  let stopped = false
  /** 넣는 PC 아님 · 옛 판으로 정한 때와 그때 서버 pc_tag */
  let probe: { at: number; pcTag: string | null } | null = null
  /** 종류마다 쉬는 날(서버 날짜)과 끝(ms) */
  const rests = new Map<AutoKind, { day: string; until: number }>()
  let current: Session | null = null

  const resting = (kind: AutoKind, today: string, at: number) => {
    const rest = rests.get(kind)
    return rest !== undefined && rest.day === today && at < rest.until
  }
  const restFor = (kind: AutoKind, today: string, ms: number) => {
    rests.set(kind, { day: today, until: ms === Number.POSITIVE_INFINITY ? ms : deps.now().getTime() + ms })
  }
  const probing = (plan: RevisitPlan, at: number) => probe !== null && probe.pcTag === plan.pcTag && at - probe.at < PROBE_MS

  /** dueKind 차례대로 고르되 쉬는 종류는 건너뛴다(처음 1년이 쉬면 날마다 넣기도 없다) */
  function pick(plan: RevisitPlan, now: Date, runs: readonly RevisitRun[]): AutoKind | null {
    let view = plan
    for (let i = 0; i < 3; i += 1) {
      const kind = dueKind(view, now, runs)
      if (kind === null || !resting(kind, plan.today, now.getTime())) return kind
      if (kind === 'first') return null
      view = kind === 'open' ? { ...view, firstOpenOn: false } : { ...view, eveningOn: false }
    }
    return null
  }

  /** 넣기 차례의 끝 → 이 PC · 그 종류를 얼마나 쉴지 */
  function settle(kind: AutoKind, plan: RevisitPlan, outcome: RunOutcome): void {
    const today = plan.today
    const daily = kind !== 'first'
    switch (outcome.state) {
      case 'other-pc':
      case 'nokey':
      case 'old':
      case 'no-helper':
        probe = { at: deps.now().getTime(), pcTag: plan.pcTag }
        return
      case 'busy':
        restFor(kind, today, daily ? Number.POSITIVE_INFINITY : ALIVE_MS)
        return
      case 'done':
        if (outcome.error !== null || outcome.stopped) restFor(kind, today, RETRY_AFTER_MS)
        else if (daily) restFor(kind, today, Number.POSITIVE_INFINITY)
        return
      case 'yielded':
        restFor(kind, today, daily ? RETRY_AFTER_MS : ALIVE_MS)
        return
      case 'error':
      case 'lane-busy':
        restFor(kind, today, ALIVE_MS)
        return
      default:
        // off · halted: 다음 차례 계획에 보인다
        return
    }
  }

  /** 이번 차례에 넘기는 넣기 차례 deps. 멈춘 뒤에는 잡기 · 보고가 서버에 가지 않는다 */
  function runDeps(plan: RevisitPlan, session: Session): RunDeps {
    return {
      loadPlan: () => Promise.resolve(plan),
      claim: (a) => (stopped ? Promise.resolve(null) : deps.claim(a)),
      report: (a) => (stopped ? Promise.resolve() : deps.report(a)),
      rxGroups: () => deps.rxGroups(),
      injections: () => deps.injections(),
      openLane: () => {
        if (stopped) throw Object.assign(new Error('E-BRIDGE-DISCONNECTED'), { code: 'E-BRIDGE-DISCONNECTED' })
        const opened = deps.open()
        const guarded = killable(opened.worker)
        session.opened = { bridge: opened.bridge, kill: guarded.kill }
        return { bridge: opened.bridge, worker: guarded.worker, yielding: () => stopped || session.asked }
      },
      stopRequested: () => false,
    }
  }

  /** 통로 차례 → 잠금 → 넣기 차례 → 차례 놓기 */
  async function inBackground(plan: RevisitPlan, kind: AutoKind): Promise<void> {
    const session: Session = { free: noop, opened: null, asked: false }
    const free = deps.enterBackground(() => {
      session.asked = true
    })
    if (free === null) return
    session.free = once(free)
    current = session
    try {
      const work = async () => {
        if (stopped || session.asked) return
        const outcome = await run(runDeps(plan, session), { kind, manual: false })
        if (!stopped) settle(kind, plan, outcome)
      }
      if (deps.locks === null) await work()
      else await deps.locks.request(LOCK, { ifAvailable: true }, (lock) => (lock ? work() : undefined))
    } finally {
      if (current === session) current = null
      session.free()
    }
  }

  async function tick(): Promise<void> {
    try {
      if (stopped || deps.viewing() || !deps.canConnect()) return
      const plan = await deps.loadPlan()
      if (stopped || plan === null) return
      const now = deps.now()
      if (probing(plan, now.getTime()) || pick(plan, now, []) === null) return
      const runs = await deps.listRuns()
      if (stopped) return
      const kind = pick(plan, now, runs)
      if (kind === null) return
      await inBackground(plan, kind)
    } catch {
      // 서버 · 통로 · 잠금 오류는 다음 차례에 다시
    }
  }

  function stop(): void {
    if (stopped) return
    stopped = true
    const session = current
    current = null
    if (session === null) return
    const opened = session.opened
    session.opened = null
    if (opened !== null) {
      try {
        opened.bridge.close()
      } catch {
        // 닫기 실패는 무시한다
      }
      opened.kill()
    }
    session.free()
  }

  return { tick, stop }
}

/** 시작 뒤 START_DELAY_MS에 처음, 그 뒤 TICK_MS마다 한 차례(앞 차례가 끝나지 않았으면 건너뜀). 돌려준 함수로 멈춘다 */
export function startRevisitAuto(deps: RevisitAutoDeps): () => void {
  const auto = createRevisitAuto(deps)
  let running = false
  let stopped = false
  const wake = () => {
    if (running || stopped) return
    running = true
    auto
      .tick()
      .catch(noop)
      .finally(() => {
        running = false
      })
  }
  let interval: ReturnType<typeof setInterval> | undefined
  const first = setTimeout(() => {
    wake()
    interval = setInterval(wake, TICK_MS)
  }, START_DELAY_MS)
  return () => {
    if (stopped) return
    stopped = true
    clearTimeout(first)
    clearInterval(interval)
    auto.stop()
  }
}

// ── 부품 ──────────────────────────────────────────────────

function browserDeps(): RevisitAutoDeps {
  const locks = typeof navigator !== 'undefined' ? (navigator as Navigator & { locks?: RevisitLocks }).locks : undefined
  return {
    viewing: () => readViewKey(document.cookie) !== null,
    canConnect: helperReach(),
    loadPlan: loadRevisitPlan,
    listRuns: () => listRevisitRuns(RUNS_READ),
    claim: claimRevisitRun,
    report: reportRevisitRun,
    rxGroups: () => listStatsRxGroups().then(revisitGroupsOf),
    injections: () => loadInjectionSettings(supabaseBrowser()),
    enterBackground,
    open: () => {
      // 확장은 연결을 하나만 받으므로 통로와 Worker를 함께 만든다(비트 조각은 통로 포트로 이 Worker에 바로 간다)
      const worker = new Worker(new URL('@/workers/revisit.worker.ts', import.meta.url), { type: 'module' })
      // 다른 창이 쥐었으면 다시 붙지 않고 다음 차례에 한다(specs/bridge-busy AC-16102.3)
      return { worker, bridge: openHelper({ allowPrompt: false, worker, retryBusy: false }) }
    },
    locks: locks ?? null,
    now: () => new Date(),
  }
}

export function RevisitAuto(): null {
  const readOnly = useReadOnly()
  useEffect(() => {
    if (readOnly) return
    return startRevisitAuto(browserDeps())
  }, [readOnly])
  return null
}
