import { addDays, addMonthsToDay, isYmd } from '@/lib/analytics/dates'
import { compareVersions, extensionOk } from '@/lib/bridge/handshake'
import { REVISIT_EXTENSION, REVISIT_HELPER } from '@/lib/bridge/versions'
import type { ScreenBridge } from '@/lib/bridge/workerSink'
import { readPushReply, readStatus } from '@/lib/revisit/reply'
import { windowFor } from '@/lib/revisit/schedule'
import type { RevisitClaim, RevisitReport, RevisitReportCounts } from '@/lib/storage/revisitSync'
import type { HelloResult, StreamResult } from '@/types/bridge'
import type { InjectionItem } from '@/types/patients'
import type {
  RevisitCounts,
  RevisitDryReply,
  RevisitPlan,
  RevisitPushReply,
  RevisitRunKind,
  RevisitRxGroup,
  RevisitScreenMessage,
  RevisitTagRule,
  RevisitWorkerMessage,
} from '@/types/revisit'

// 리비짓 넣기 차례 한 번(spec revisit-sync design.md 2절 · 3-6, AC-9706.1 · 9706.3 · 9706.4 · 9710.3 · 9710.4 · 9705.4 · 9719.2, TASK-12).
// 훅이 아니다(본보기 components/autoUpload/runUpload.ts). 저장 층 함수 · 통로 · Worker · 멈추기를 deps로 받는다 — 앱 틀 RevisitAuto(TASK-13)와
// 설정 화면(TASK-15)이 같이 쓴다. 차례: 계획 → hello(판) → revisit.status(열쇠 · 넣는 PC) → 기간 → 잡기 → Worker 싣기(store.load → plan →
// 조각 → lastvisit → tags) → 미리 세기(dry) → 묶음마다 push · 더하기 보고 → 끝 보고.
// 환자 자료 구역 밖이다: 비트 조각은 통로 포트로 Worker에 바로 가고, 차트 → 꼬리표 표와 보낼 글자는 Worker · 도우미 사이에만 있다.
// 여기에 오는 것은 스트림 id · 숫자 · 참거짓 · 오류 번호뿐이다(AC-9719.2). 서버에는 숫자 · 날짜 · 오류 번호 · pc_tag만 보낸다.
// Worker 답에는 id가 없어 하나 보내고 그 답을 받은 뒤 다음을 보낸다. 어디서 실패해도 던지지 않고, 연 Worker · 통로는 끝에 닫는다.
// 묶음 사이마다 계획을 다시 읽는다 — 다른 탭 · 창의 [멈추기]는 서버 기록만 닫으므로 넣던 쪽은 여기서 알고 멈춘다(3-6)

/** 한 묶음에 담는 가장 많은 분(도우미 RevisitBatch.MaxUsers) */
export const BATCH_USERS = 500
/** 오래 걸리는 묶음(리비짓 상태를 5분까지 봄) 동안 서버 기록이 '소식 끊김'(3분)으로 보이지 않게 이 간격으로 빈 보고를 한다 */
export const BEAT_MS = 60_000
/** 마지막 내원 줄은 오늘에서 24달 전 다음 날부터(장기 미방문 경계 · 마지막 진료, AC-9709.4 · 9709.5) */
const LAST_VISIT_MONTHS = 24

const TAGS_FAILED = 'E-REVISIT-TAGS'
const READ_FAILED = 'E-REVISIT-READ'
const SAVE_FAILED = 'E-REVISIT-SAVE'
const SHOTS_FAILED = 'E-PATIENTS-SETTINGS-READ'
const PUSH_FAILED = 'E-REVISIT-FAILED'
const BAD_REPLY = 'E-BRIDGE-BAD-REPLY'
const REJECTED = 'E-BRIDGE-REJECTED'
// 서버 revisit_runs · revisit_report가 받는 번호 꼴. 아니면 기본 번호로 바꾼다(틀린 번호로 끝 보고가 거절되지 않게)
const ERROR_CODE = /^E-[A-Z0-9-]{1,40}$/

/** 넣기 통로가 쓰는 것(connectScreenBridge의 hello · call · stream · close). 보내기(send)는 Worker만 한다 */
export type RevisitLaneBridge = Pick<ScreenBridge, 'hello' | 'call' | 'stream' | 'close'>
type WorkerEventType = 'message' | 'error' | 'messageerror'
/** 새 revisit Worker(workers/revisit.worker.ts). 진짜 Worker가 이 모양에 맞는다 */
export type RevisitWorkerHandle = {
  postMessage(message: RevisitScreenMessage, transfer: Transferable[]): void
  addEventListener(type: WorkerEventType, listener: (event: Event) => void): void
  removeEventListener(type: WorkerEventType, listener: (event: Event) => void): void
  terminate(): void
}
/**
 * 넣기 한 번의 통로 · Worker. bridge는 connectScreenBridge({runtime, worker})로 이 worker에 조각을 넘기도록 함께 만든 것이다
 * (확장은 연결 하나만 받아서 통로와 Worker를 따로 열 수 없다). yielding = 화면이 통로를 달라 함(bitLane.enterBackground의 stop) — 화면 통로면 늘 거짓
 */
export type RevisitLane = { bridge: RevisitLaneBridge; worker: RevisitWorkerHandle; yielding(): boolean }

/** 넣는 동안 화면에 주는 숫자(AC-9705.4 · 9706.2). read = 미리 세기 전(비트에서 읽는 중). visit · tagOnly · planned는 이번 미리 세기 숫자 */
export type RunProgress = {
  phase: 'read' | 'push'
  visit: number
  tagOnly: number
  planned: number
  batchesDone: number
  batchesTotal: number
  /** 이번 넣기에서 쌓인 숫자 */
  counts: RevisitCounts
}

export type RunDeps = {
  /** 저장 층 loadRevisitPlan */
  loadPlan(): Promise<RevisitPlan | null>
  /** 저장 층 claimRevisitRun — null = 다른 넣기가 돌거나 지금 할 때가 아님 */
  claim(a: RevisitClaim): Promise<string | null>
  /** 저장 층 reportRevisitRun */
  report(a: RevisitReport): Promise<void>
  /** 처방 묶음(통계 탭 처방 추세 묶음 id · 이름 · 코드) */
  rxGroups(): Promise<RevisitRxGroup[]>
  /** 병원이 정한 정기 주사(storage/injectionSettings). 못 읽으면 던진다: 기본값으로 바꾸면 다른 약으로 꼬리표가 붙는다(spec plan-count AC-14904.4) */
  injections(): Promise<InjectionItem[]>
  /** 통로 차례를 잡은 뒤에만 부른다(뒤에서는 enterBackground, 화면에서는 화면 통로) */
  openLane(): RevisitLane
  /** [멈추기]. 참이면 지금 묶음 답을 받은 뒤 stopped로 끝낸다 */
  stopRequested(): boolean
  onProgress?(p: RunProgress): void
}
export type RunRequest = { kind: RevisitRunKind; manual: boolean }

export type StopError = NonNullable<RevisitPlan['stopError']>
/**
 * 한 번 돈 끝. 잡기 전에 끝난 것(off ~ error)은 서버 기록이 없다.
 * - off: 계획 없음 · 리비짓 꺼짐 · 넣는 PC 없음 / halted: 멈춤 오류 — 둘 다 통로를 열지 않음
 * - no-helper: 확장 · 도우미 없음 / old: 도우미 < REVISIT_HELPER 또는 확장 < REVISIT_EXTENSION(revisit.*를 부르지 않음)
 * - nokey: 이 PC에 열쇠 없음 / other-pc: 이 PC가 넣는 PC가 아님 / lane-busy: 다른 탭이 통로를 쥠 · 끊김 · 잡기 전에 화면에 비킴
 * - busy: 서버가 잡기를 주지 않음(null — 다른 넣기가 도는 중이거나 지금 할 때가 아님). 부르는 쪽이 쉬었다 다시 본다
 * - error: 잡기 전 실패(계획 읽기 · 잡기 · 도우미 부르기)의 번호
 * - yielded: 잡은 뒤 화면이 통로를 달라 해 묶음 사이에서 놓음(처음 1년은 끝 보고 없이 — 3분 뒤 이어 넣기, 나머지는 stopped로 끝 보고)
 * - done: 끝 보고까지 함. error는 그 넣기의 오류 번호(끝 보고 실패면 E-REVISIT-SAVE), counts는 이번에 쌓인 숫자
 */
export type RunOutcome =
  | { state: 'off' }
  | { state: 'halted'; code: StopError }
  | { state: 'no-helper' }
  | { state: 'old'; helper: boolean; extension: boolean }
  | { state: 'nokey' }
  | { state: 'other-pc' }
  | { state: 'lane-busy' }
  | { state: 'busy' }
  | { state: 'error'; code: string }
  | { state: 'yielded'; run: string }
  | { state: 'done'; run: string; error: string | null; stopped: boolean; counts: RevisitCounts }

type Rec = Record<string, unknown>
const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 1_000_000
const noop = () => undefined

/** 번호 꼴이면 그 번호, 아니면 기본 번호(오류 글은 싣지 않는다 — 환자 값이 섞일 수 있다) */
function codeOf(x: unknown, fallback: string): string {
  const code = isRecord(x) || x instanceof Error ? (x as { code?: unknown }).code : x
  return typeof code === 'string' && ERROR_CODE.test(code) ? code : fallback
}

const zeroCounts = (): RevisitCounts => ({ picked: 0, created: 0, updated: 0, same: 0, noPhone: 0, rejected: 0, duplicate: 0, tagOnly: 0 })
const isOld = (version: string | undefined, min: string) => typeof version !== 'string' || compareVersions(version, min) < 0

/** hello → 넣을 수 있으면 null, 아니면 그 끝(AC-9710.3 · AC-9704.4). 판 글자를 모르면 옛 판으로 친다 */
export function helloGate(hello: HelloResult): RunOutcome | null {
  const helper = isOld(hello.helperVersion, REVISIT_HELPER)
  // 바로 잇기(확장 없음)면 확장 판은 보지 않는다(spec helper-direct AC-10806.1)
  const extension = !extensionOk(hello, REVISIT_EXTENSION)
  switch (hello.state) {
    case 'ready':
      return helper || extension ? { state: 'old', helper, extension } : null
    case 'update-helper':
      return { state: 'old', helper: true, extension }
    case 'update-extension':
      return { state: 'old', helper, extension: true }
    case 'no-extension':
    case 'no-helper':
    case 'not-allowed': // 크롬에서 막힘(바로 잇기) — 도우미 없음과 같다
      return { state: 'no-helper' }
    default:
      return { state: 'lane-busy' }
  }
}

// ── Worker 말하기 ──────────────────────────────────────────

type ReplyType = RevisitWorkerMessage['type']
// 답 모양 가운데 type에 T가 든 것(stored · piece · lastvisit는 한 모양을 같이 쓴다)
type ReplyOf<T extends ReplyType> = RevisitWorkerMessage extends infer M ? (M extends { type: infer K } ? (T extends K ? M : never) : never) : never
/** Worker가 죽었다(error · messageerror) 또는 닫았다 */
class WorkerDown extends Error {
  constructor() {
    super(TAGS_FAILED)
    this.name = 'WorkerDown'
  }
}

export type WorkerTalk = {
  /** 하나 보내고 그 종류의 답 하나를 기다린다(답에는 id가 없다 — 한 번에 하나만) */
  ask<T extends ReplyType>(message: RevisitScreenMessage, reply: T): Promise<ReplyOf<T>>
  /** 듣기를 떼고 기다리던 것은 실패로 끝낸다 */
  dispose(): void
}

export function workerTalk(worker: RevisitWorkerHandle): WorkerTalk {
  let waiting: { type: ReplyType; resolve(message: RevisitWorkerMessage): void; reject(error: Error): void } | null = null
  let down = false
  const fail = () => {
    down = true
    const current = waiting
    waiting = null
    current?.reject(new WorkerDown())
  }
  const onMessage = (event: Event) => {
    const data: unknown = (event as MessageEvent).data
    const current = waiting
    if (!current || !isRecord(data) || data.type !== current.type) return
    waiting = null
    current.resolve(data as RevisitWorkerMessage)
  }
  const onError = (event: Event) => {
    // 콘솔에 남지 않게 막는다(오류 글에는 환자 값이 섞일 수 있다)
    event.preventDefault?.()
    fail()
  }
  worker.addEventListener('message', onMessage)
  worker.addEventListener('error', onError)
  worker.addEventListener('messageerror', onError)
  return {
    ask<T extends ReplyType>(message: RevisitScreenMessage, reply: T): Promise<ReplyOf<T>> {
      if (down) return Promise.reject(new WorkerDown())
      return new Promise<ReplyOf<T>>((resolve, reject) => {
        waiting = { type: reply, resolve: resolve as (message: RevisitWorkerMessage) => void, reject }
        try {
          worker.postMessage(message, [])
        } catch {
          waiting = null
          reject(new WorkerDown())
        }
      })
    },
    dispose() {
      worker.removeEventListener('message', onMessage)
      worker.removeEventListener('error', onError)
      worker.removeEventListener('messageerror', onError)
      fail()
    },
  }
}

// ── Worker 싣기(넣기 · 미리 세기 같이) ─────────────────────

type Range = { from: string; to: string }
const isRange = (x: unknown): x is Range => isRecord(x) && typeof x.from === 'string' && isYmd(x.from) && typeof x.to === 'string' && isYmd(x.to)
const readRanges = (x: unknown): Range[] | null => (Array.isArray(x) && x.every(isRange) ? x.map(({ from, to }) => ({ from, to })) : null)

/** 스트림을 열어 {id} 또는 번호만 */
const opened = (stream: Promise<StreamResult>): Promise<{ id: string } | { code: string }> =>
  stream.then(
    ({ id }) => ({ id }),
    (error: unknown) => ({ code: codeOf(error, REJECTED) }),
  )

/** 마지막 내원 줄 기간: 24달 전 다음 날 ~ 오늘 */
export function lastVisitRange(today: string): Range {
  return { from: addDays(addMonthsToDay(today, -LAST_VISIT_MONTHS), 1), to: today }
}

/**
 * Worker 싣기(2절): store.load → stored → plan → F/U 조각 → 정기 주사 조각 → lastvisit. 넣기(push)는 하지 않는다.
 * 'ok' · 'failed'(조각 하나라도 실패 — 반쪽 자료로 판정하지 않음) · 'halted'(halted()가 참이 되어 그침). store.load 거절은 번호만 알리고 이어 간다
 */
export async function loadRevisitWorker(
  bridge: RevisitLaneBridge,
  talk: WorkerTalk,
  today: string,
  injections: InjectionItem[],
  halted: () => boolean,
): Promise<'ok' | 'failed' | 'halted'> {
  try {
    const load = await opened(bridge.stream('store.load', { contact: true }))
    await talk.ask('id' in load ? { type: 'stored', id: load.id } : { type: 'stored', code: load.code }, 'stored')
    if (halted()) return 'halted'
    const plan = await talk.ask({ type: 'plan', today, injections: { ok: true, items: injections } }, 'plan')
    const followup = readRanges(plan.followup)
    const recall = readRanges(plan.recall)
    if (followup === null || recall === null) return 'failed'
    const pieces: [kind: 'followup' | 'injection', ranges: Range[]][] = [
      ['followup', followup],
      ['injection', recall],
    ]
    for (const [kind, ranges] of pieces) {
      for (const range of ranges) {
        if (halted()) return 'halted'
        const piece = await opened(bridge.stream('contact.targets', { kind, ...range }))
        if ('code' in piece) return 'failed'
        const reply = await talk.ask({ type: 'piece', kind, ...range, id: piece.id }, 'piece')
        if (!reply.ok) return 'failed'
      }
    }
    if (halted()) return 'halted'
    const range = lastVisitRange(today)
    const last = await opened(bridge.stream('contact.targets', { kind: 'lastvisit', ...range }))
    if ('code' in last) return 'failed'
    const reply = await talk.ask({ type: 'lastvisit', ...range, id: last.id }, 'lastvisit')
    if (!reply.ok) return 'failed'
    return halted() ? 'halted' : 'ok'
  } catch {
    return 'failed'
  }
}

// ── 넣기 ──────────────────────────────────────────────────

/** 꼬리표 id별 붙은 분 수: 계획에 있는 꼬리표 id · 숫자 꼴인 칸만 새로 만든다(서버가 틀린 칸으로 끝 보고를 거절하지 않게) */
function tagCountsOf(counts: unknown, rules: readonly RevisitTagRule[]): Record<string, number> {
  const out: Record<string, number> = {}
  if (!isRecord(counts)) return out
  for (const { id } of rules) {
    const n = Object.hasOwn(counts, id) ? counts[id] : undefined
    if (isCount(n)) out[id] = n
  }
  return out
}

/** 묶음 답 → 그 묶음 더하기 보고 숫자 */
const batchCounts = (r: RevisitPushReply): RevisitReportCounts => ({
  picked: r.picked,
  created: r.created,
  updated: r.updated,
  same: r.same,
  noPhone: r.noPhone,
  rejected: r.rejected,
  duplicate: r.duplicate,
  tagOnly: r.tagOnly,
  batches: 1,
})

function addCounts(total: RevisitCounts, r: RevisitPushReply): void {
  total.picked += r.picked
  total.created += r.created
  total.updated += r.updated
  total.same += r.same
  total.noPhone += r.noPhone
  total.rejected += r.rejected
  total.duplicate += r.duplicate
  total.tagOnly += r.tagOnly
}

type Halt = 'stop' | 'yield'

/**
 * 묶음 사이 계획 다시 읽기(design.md 3-6): 꺼짐(계획 없음 · 리비짓 꺼짐 · 넣는 PC 없음) · 멈춤 오류, 처음 1년이면 오늘 멈춤
 * (다른 탭 · 창에서 누른 [멈추기])이면 참. 다시 읽기가 안 되면 거짓(그대로 이어 간다)
 */
async function planSaysStop(deps: RunDeps, kind: RevisitRunKind): Promise<boolean> {
  let next: RevisitPlan | null
  try {
    next = await deps.loadPlan()
  } catch {
    return false
  }
  if (next === null || !next.enabled || next.pcTag === null || next.stopError !== null) return true
  return kind === 'first' && next.firstPausedOn === next.today
}

/** 한 번 돈다. 무엇이 실패해도 던지지 않는다 */
export async function runRevisit(deps: RunDeps, req: RunRequest): Promise<RunOutcome> {
  let plan: RevisitPlan | null
  try {
    plan = await deps.loadPlan()
  } catch (error) {
    return { state: 'error', code: codeOf(error, READ_FAILED) }
  }
  if (plan === null || !plan.enabled || plan.pcTag === null) return { state: 'off' }
  // 멈춤 오류면 통로를 건드리지 않는다(AC-9710.1 · 9710.5). [지금 넣기]는 화면이 막는다
  if (plan.stopError !== null) return { state: 'halted', code: plan.stopError }

  let lane: RevisitLane
  try {
    lane = deps.openLane()
  } catch (error) {
    return { state: 'error', code: codeOf(error, REJECTED) }
  }
  let talk: WorkerTalk | null = null
  try {
    talk = workerTalk(lane.worker)
    return await session(deps, req, plan, plan.pcTag, lane, talk)
  } catch (error) {
    return { state: 'error', code: codeOf(error, REJECTED) }
  } finally {
    talk?.dispose()
    try {
      lane.bridge.close()
    } catch {
      // 닫기 실패는 무시한다
    }
    try {
      lane.worker.terminate()
    } catch {
      // 닫기 실패는 무시한다
    }
  }
}

// hello → revisit.status → 기간 → 잡기. 잡으면 넣기
async function session(deps: RunDeps, req: RunRequest, plan: RevisitPlan, pcTag: string, lane: RevisitLane, talk: WorkerTalk): Promise<RunOutcome> {
  const gate = helloGate(await lane.bridge.hello())
  if (gate !== null) return gate

  let raw: unknown
  try {
    raw = await lane.bridge.call('revisit.status', {})
  } catch (error) {
    return { state: 'error', code: codeOf(error, REJECTED) }
  }
  const status = readStatus(raw)
  if (status === null) return { state: 'error', code: BAD_REPLY }
  if (!status.hasKey) return { state: 'nokey' }
  if (status.pcTag !== pcTag) return { state: 'other-pc' }
  if (lane.yielding()) return { state: 'lane-busy' }

  const window = windowFor(req.kind, plan, plan.today)
  const from = window?.from ?? null
  const to = window?.to ?? null
  let run: string | null
  try {
    run = await deps.claim({ kind: req.kind, from, to, pcTag, manual: req.manual })
  } catch (error) {
    return { state: 'error', code: codeOf(error, SAVE_FAILED) }
  }
  if (run === null) return { state: 'busy' }

  const beat = setInterval(() => {
    void deps.report({ run, done: false, stopped: false, error: null, counts: {} }).catch(noop)
  }, BEAT_MS)
  try {
    return await claimed(deps, req, plan, lane, talk, { run, from, to })
  } finally {
    clearInterval(beat)
  }
}

// 잡은 넣기: 싣기 → 꼬리표 → 미리 세기 → 묶음들 → 끝 보고
async function claimed(
  deps: RunDeps,
  req: RunRequest,
  plan: RevisitPlan,
  lane: RevisitLane,
  talk: WorkerTalk,
  at: { run: string; from: string | null; to: string | null },
): Promise<RunOutcome> {
  const { run, from, to } = at
  const today = plan.today
  const total = zeroCounts()
  let tagCounts: Record<string, number> | null = null

  const progress = (p: Omit<RunProgress, 'counts'>) => {
    try {
      deps.onProgress?.({ ...p, counts: { ...total } })
    } catch {
      // 화면 그리기 실패로 넣기를 멈추지 않는다
    }
  }
  const halt = (): Halt | null => (deps.stopRequested() ? 'stop' : lane.yielding() ? 'yield' : null)

  /** 끝 보고. 보고가 실패하면 E-REVISIT-SAVE(그 넣기의 오류가 먼저) */
  const end = async (o: { error: string | null; stopped: boolean; counts?: RevisitReportCounts }): Promise<RunOutcome> => {
    let error = o.error
    try {
      await deps.report({ run, done: true, stopped: o.stopped, error, counts: o.counts ?? {}, ...(tagCounts ? { tagCounts } : {}) })
    } catch {
      error ??= SAVE_FAILED
    }
    return { state: 'done', run, error, stopped: o.stopped, counts: { ...total } }
  }
  /** 멈추기는 stopped로 끝 보고. 비키기는 처음 1년이면 끝 보고 없이(멈춘 날 표시를 하지 않게), 나머지는 stopped로 끝 보고 */
  const onHalt = async (h: Halt, counts?: RevisitReportCounts): Promise<RunOutcome> => {
    if (h === 'stop') return end({ error: null, stopped: true, counts })
    if (req.kind === 'first') {
      if (counts) await deps.report({ run, done: false, stopped: false, error: null, counts }).catch(noop)
    } else {
      await end({ error: null, stopped: true, counts })
    }
    return { state: 'yielded', run }
  }

  // 1. 싣기 · 꼬리표
  progress({ phase: 'read', visit: 0, tagOnly: 0, planned: 0, batchesDone: 0, batchesTotal: 0 })
  let injections: InjectionItem[]
  try {
    injections = await deps.injections()
  } catch (error) {
    return end({ error: codeOf(error, SHOTS_FAILED), stopped: false })
  }
  const loaded = await loadRevisitWorker(lane.bridge, talk, today, injections, () => halt() !== null)
  if (loaded === 'halted') return onHalt(halt() ?? 'stop')
  if (loaded === 'failed') return end({ error: TAGS_FAILED, stopped: false })
  let groups: RevisitRxGroup[]
  try {
    groups = await deps.rxGroups()
  } catch {
    return end({ error: TAGS_FAILED, stopped: false })
  }
  try {
    const tags = await talk.ask({ type: 'tags', today, rules: plan.tags, groups }, 'tags')
    if (!tags.ok) return end({ error: TAGS_FAILED, stopped: false })
    tagCounts = tagCountsOf(tags.counts, plan.tags)
  } catch {
    return end({ error: TAGS_FAILED, stopped: false })
  }
  const before = halt()
  if (before !== null) return onHalt(before)

  // 2. 미리 세기
  const push = async (dry: boolean): Promise<{ ok: true; reply: RevisitDryReply | RevisitPushReply } | { ok: false; code: string }> => {
    try {
      const pushed = await talk.ask({ type: 'push', run: req.kind, from, to, dry }, 'pushed')
      if (!pushed.ok) return { ok: false, code: codeOf(pushed.code, BAD_REPLY) }
      const reply = readPushReply(pushed.reply)
      return reply === null || reply.dry !== dry ? { ok: false, code: BAD_REPLY } : { ok: true, reply }
    } catch {
      return { ok: false, code: TAGS_FAILED }
    }
  }
  const counted = await push(true)
  if (!counted.ok) return end({ error: counted.code, stopped: false })
  const plannedReply = counted.reply as RevisitDryReply
  const plannedCounts: RevisitReportCounts = {
    planned: plannedReply.picked,
    plannedVisit: plannedReply.visit,
    plannedTagOnly: plannedReply.tagOnly,
    batchesLeft: plannedReply.batches,
  }
  if (plannedReply.picked === 0) return end({ error: null, stopped: false, counts: plannedCounts })
  try {
    await deps.report({ run, done: false, stopped: false, error: null, counts: plannedCounts })
  } catch {
    return end({ error: SAVE_FAILED, stopped: false })
  }
  const head = { visit: plannedReply.visit, tagOnly: plannedReply.tagOnly, planned: plannedReply.picked }
  let batchesDone = 0
  let batchesTotal = plannedReply.batches
  progress({ phase: 'push', ...head, batchesDone, batchesTotal })
  const first = halt()
  if (first !== null) return onHalt(first)

  // 3. 묶음마다(한 부르기 = 한 묶음, 도우미가 후보를 다시 고른다)
  let lastLeft = plannedReply.picked
  for (;;) {
    const pushed = await push(false)
    if (!pushed.ok) return end({ error: pushed.code, stopped: false })
    const reply = pushed.reply as RevisitPushReply
    const counts = batchCounts(reply)
    addCounts(total, reply)
    batchesDone += 1
    batchesTotal = Math.max(batchesTotal, batchesDone + Math.ceil(reply.left / BATCH_USERS))
    progress({ phase: 'push', ...head, batchesDone, batchesTotal })
    // 남은 후보가 줄지 않으면 같은 묶음을 되풀이하지 않는다
    const stuck = reply.more && reply.left >= lastLeft
    lastLeft = reply.left
    if (stuck) return end({ error: PUSH_FAILED, stopped: false, counts })
    if (!reply.more) return end({ error: null, stopped: false, counts })
    const h = halt()
    if (h !== null) return onHalt(h, counts)
    // 다른 탭 · 창에서 멈췄거나 꺼졌으면 지금 묶음 숫자로 stopped 끝 보고(서버가 이미 닫은 기록이면 무시된다)
    if (await planSaysStop(deps, req.kind)) return end({ error: null, stopped: true, counts })
    try {
      await deps.report({ run, done: false, stopped: false, error: null, counts })
    } catch {
      return end({ error: SAVE_FAILED, stopped: false })
    }
  }
}
