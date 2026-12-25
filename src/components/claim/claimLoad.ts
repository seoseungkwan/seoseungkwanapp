import { BridgeError } from '@/lib/bridge/protocol'
import type { SharePush } from '@/types/claimShare'
import type { ChromeRuntimeLike, DayCount as BitDay, PatientCommand, ArgsOf, StreamResult } from '@/types/bridge'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { CheckSettings, ClaimView, InputResultView, InputSelection, InputWhat, PrecheckFromScreen, PrecheckToScreen } from '@/types/precheck'
import { monthsIn, readRange } from './dateList'

// 화면이 Worker에 시키는 차례(AC-013.2·AC-013.10·AC-013.11·AC-013.12). 약속 전문은 types/precheck.ts PrecheckFromScreen 주석이고 design.md 6-2다.
// 번호(load·check)와 Worker는 여기 하나에 둔다. 컴포넌트 state에 두면 화면을 다시 그릴 때 번호가 되풀이되고, Worker는 같은지만 보므로 옛 답이 통과한다.
// 답은 번호로만 견준다. id나 partial로 판단하지 않는다. 비트 메모 다시 불러오기(run, AC-016.7)는 load와 같은 곳에서 번호를 받는다.
// 환자 글자는 여기서 다루지 않는다: 지나가는 것은 id·번호·오류 번호와 점검·메모 칸 답을 그대로 넘기는 것, 화면이 맡긴 결과(keep)를 쥐고 있는 것뿐이다. 입력 묶음 글자는 Worker가 만들어 통로 포트로 보낸다(AC-004.11)

/** 이 화면이 Worker에 쓰는 것. postMessage의 둘째 인자는 통로 포트를 넘길 때 쓴다(useBridge) */
export type ClaimWorker = {
  postMessage(message: unknown, transfer: Transferable[]): void
  addEventListener(type: 'message' | 'error' | 'messageerror', listener: (event: Event) => void): void
}

type CheckAnswer = Extract<PrecheckToScreen, { type: 'check' }>
type ExcelAnswer = Extract<PrecheckToScreen, { type: 'excel' }>
type Answer = Extract<PrecheckToScreen, { type: 'month' | 'loadPart' | 'check' | 'excel' | 'memoView' | 'notePreview' | 'inputStart' | 'inputDone' | 'inputExcel' | 'memoAutoBuild' | 'memoAutoTune' | 'phoneOpen' | 'phoneSeal' | 'shareKey' | 'sharePull' }>
type Asked = Extract<PrecheckFromScreen, { type: 'month' | 'check' | 'excel' | 'memoView' | 'notePreview' | 'inputExcel' | 'memoAutoBuild' | 'memoAutoTune' | 'phoneOpen' | 'phoneSeal' | 'shareKey' | 'sharePull' } | { type: 'loadPart' }>
/** 폰 입력 묶음 하나(specs/phone-memo design.md 4-3) */
export type InputPart = Extract<PrecheckToScreen, { type: 'inputPart' }>
export type MemoSaveAnswer = Extract<PrecheckToScreen, { type: 'memoSave' }>
export type MemoViewAnswer = Extract<PrecheckToScreen, { type: 'memoView' }>
export type NotePreviewAnswer = Extract<PrecheckToScreen, { type: 'notePreview' }>

/** 어느 물음의 답인지: 번호로 찾는다. 같은 load로 다시 불러오기(run)를 묻는 답은 run까지 본다 */
function askedKey(m: Asked): string {
  if (m.type === 'loadPart') return 'run' in m ? `${m.part}:${m.load}:${m.run}` : `${m.part}:${m.load}`
  if (m.type === 'month') return `month:${m.load}`
  if (m.type === 'memoView' || m.type === 'notePreview' || m.type === 'inputExcel' || m.type === 'memoAutoBuild' || m.type === 'memoAutoTune' || m.type === 'phoneOpen' || m.type === 'phoneSeal' || m.type === 'shareKey' || m.type === 'sharePull') return `${m.type}:${m.ask}`
  return `${m.type}:${m.check}`
}
function answerKey(m: PrecheckToScreen): string | null {
  if (m.type === 'month') return `month:${m.load}`
  if (m.type === 'loadPart') return m.run === undefined ? `${m.part}:${m.load}` : `${m.part}:${m.load}:${m.run}`
  if (m.type === 'check' || m.type === 'excel') return `${m.type}:${m.check}`
  if (m.type === 'memoView' || m.type === 'notePreview' || m.type === 'inputExcel' || m.type === 'memoAutoBuild' || m.type === 'memoAutoTune' || m.type === 'phoneOpen' || m.type === 'phoneSeal' || m.type === 'shareKey' || m.type === 'sharePull') return `${m.type}:${m.ask}`
  if (m.type === 'inputStart' || m.type === 'inputDone') return `${m.type}:${m.run}`
  return null
}

/** 이 결과가 누구 것인가: 로그인한 사람(계정당 병원 하나)과 도우미에 등록한 기관기호. 돌아올 때 지금과 견준다(AC-013.6) */
export type ClaimOwner = { user: string; institution: string }
/** 점검 결과. owner를 모르면(null) 떠날 때 남기지 않는다 */
export type CheckedClaim = { load: number; check: number; visible: DateRange; view: ClaimView; at: Date; used: CheckSettings | null; usedCopy: boolean; owner: ClaimOwner | null }
/** 다른 탭에 다녀올 동안 남기는 것: 결과·기간·단계·설정 변경 띠·달 칸 저장 막힘. 환자 글자가 있으므로 이 메모리에만 둔다(저장소·주소 금지). 전체 페이지 이동(로그아웃)이면 Worker와 함께 사라진다 */
/** brokenMonths: 저장 파일이 깨져 빈 채로 시작한 달(claim-learn AC-9315.2). 그 불러오기 동안 메모 단계 띠로 보인다 */
export type KeptClaim = { result: CheckedClaim; period: DateRange; page: ClaimPage; stale: boolean; storeStuck?: boolean; brokenMonths?: string[]; look?: Look }
/** 저절로 하던 점검이 끝나지 못하고 비키며 Worker에 남긴 것(저장하지 못한 고친 메모)의 주인과 읽던 기간(specs/claim-morning AC-20701.4). 다음에 쓰는 화면이 같은 사람 · 의원인지 본 뒤에만 쓴다 */
export type LeftEdits = { owner: ClaimOwner; visible: DateRange }
export type ClaimPage = 'dates' | 'result' | 'memo'
/** 저절로 한 점검의 결과를 보는 모양(specs/claim-morning): 고칠 환자만 · 전체 결과(돌아가는 단추 있음). 사람이 불러온 결과에는 없다 */
export type Look = 'fix' | 'all'
/** 비트 메모 읽기 상태(AC-018.24): 다녀와도 '한 번 받음'이 남는다. asked는 읽으려 한 적이 있는가(AC-018.27) */
export type BitReadState = { status: 'never' | 'ok' | 'failed'; at: string | null; code: string | null; received: boolean; asked: boolean }
/** 메모 칸이 다녀올 동안 남기는 것. 고친 글·승인·입력 기록은 Worker 메모리에 그대로 있어 여기 두지 않는다 */
export type KeptMemo = { bit: BitReadState | null; result: InputResultView | null }

export type ClaimChannel = {
  worker: ClaimWorker
  /** [자료 불러오기]를 누른 번호(AC-013.2). 불러오기 앞에 claim.dates 답을 기다리는 동안 다시 누르거나 멈추거나 떠나면 번호가 바뀌어 그 답을 버린다 */
  nextPress(): number
  lastPress(): number
  /** 답을 기다리는 불러오기를 버린다(화면을 떠날 때). loadStart를 보내지 않으므로 맡긴 결과가 남는다 */
  cancelPress(): void
  /** 새 불러오기: 새 번호로 loadStart를 보내고 그 번호를 돌려준다. Worker는 전에 불러온 달을 버린다. keepEdits는 아직 저장하지 못한 고친 메모를 남긴다(AC-018.2·AC-018.17). keepChoices는 폰이 부른 다시 읽기다: PC에서 고른 것과 떠 있던 입력 결과를 남긴다(phone-memo AC-19107.1) */
  startLoad(options?: { keepEdits?: boolean; keepChoices?: boolean }): number
  lastLoad(): number | null
  /** 새 점검 번호(1씩) */
  nextCheck(): number
  lastCheck(): number | null
  /** 비트 메모 다시 불러오기 번호(load와 같은 곳, AC-018.24). 화면을 다시 그려도 되풀이되지 않는다 */
  nextRun(): number
  lastRun(): number | null
  /** 메모 칸 물음 번호(memoView·입력 묶음·입력 엑셀·메모 설정 처음 만들기 · 다듬기) */
  nextAsk(): number
  /** 물음을 보내고 그 번호의 답을 기다린다 */
  ask<A extends Answer>(message: Asked): Promise<A>
  /** 입력 묶음을 시킨다. 시작 답과 끝 답을 함께 기다린다. phone(넣기를 시킨 짝 id)이면 그 폰이 승인한 사람만 5명씩 넣는다(specs/phone-memo). reread · planned는 늘 연결(specs/phone-always AC-19705.2 · .4) */
  startInput(run: number, what: InputWhat, selection: InputSelection, options?: { phone?: string; reread?: true; planned?: true }): { started: Promise<Extract<PrecheckToScreen, { type: 'inputStart' }>>; finished: Promise<Extract<PrecheckToScreen, { type: 'inputDone' }>> }
  /** 답이 없는 메시지(editMemo·memoApprove·memoSaveRetry·memoCopied·memoUndone·memoAutoOn·noteCodes·noteEdit·noteRemake·dxPick·storeVisits·inputPlan·phoneRefreshed·sharePushed) */
  tell(message: Extract<PrecheckFromScreen, { type: 'editMemo' | 'memoApprove' | 'memoSaveRetry' | 'memoCopied' | 'memoUndone' | 'memoAutoOn' | 'noteCodes' | 'noteEdit' | 'noteRemake' | 'dxPick' | 'phoneStop' | 'storeVisits' | 'inputPlan' | 'phoneRefreshed' | 'sharePushed' }>): void
  /** 폰 입력 묶음마다(inputPart)를 듣는다 */
  onPart(fn: (part: InputPart) => void): () => void
  /** 폰 입력의 다음 묶음 앞에 저장된 작업을 다시 읽어 달라는 말(phoneRefresh)을 듣는다. 다 읽으면 tell로 phoneRefreshed를 보낸다 */
  onRefresh(fn: (run: number) => void): () => void
  /** Worker가 스스로 내놓은 올릴 줄(sharePush, specs/claim-share)을 듣는다 */
  onShare(fn: (rows: SharePush[]) => void): () => void
  /** 저장 결과(memoSave)를 듣는다 */
  onSave(fn: (answer: MemoSaveAnswer) => void): () => void
  /** 입력 중인가. 입력하는 동안 떠나면 결과가 오지 않으므로 맡긴 결과를 버린다(AC-013.6) */
  inputBusy(): boolean
  setInputBusy(busy: boolean): void
  /** Worker의 달을 버리고 진행 중인 불러오기를 버린다([멈추기]·결과 없이 화면을 떠날 때). 맡긴 결과도 없어진다. keepEdits는 [멈추기]처럼 같은 사람·의원이 계속할 때 저장하지 못한 고친 메모를 남긴다 */
  drop(options?: { keepEdits?: boolean; keepChoices?: boolean }): void
  /** 맡긴 결과. 새 loadStart는 Worker의 달을 비우므로 함께 지운다 */
  kept(): KeptClaim | null
  keep(next: KeptClaim | null): void
  /** 비킨 점검이 남긴 것. 새 loadStart(drop도)를 보내면 없어진다 */
  left(): LeftEdits | null
  keepLeft(next: LeftEdits): void
  keptMemo(): KeptMemo | null
  keepMemo(next: KeptMemo | null): void
}

const channels = new WeakMap<object, ClaimChannel>()

/** 그 Worker의 번호 칸(Worker 하나에 하나, AC-013.12) */
export function claimChannel(worker: ClaimWorker): ClaimChannel {
  const known = channels.get(worker)
  if (known) return known
  let load = 0
  let check = 0
  let press = 0
  let latestLoad: number | null = null
  let latestCheck: number | null = null
  let keptClaim: KeptClaim | null = null
  let leftEdits: LeftEdits | null = null
  let keptMemoState: KeptMemo | null = null
  let run = 0
  let latestRun: number | null = null
  let askNumber = 0
  let busy = false
  const saveListeners = new Set<(answer: MemoSaveAnswer) => void>()
  const partListeners = new Set<(part: InputPart) => void>()
  const refreshListeners = new Set<(run: number) => void>()
  const shareListeners = new Set<(rows: SharePush[]) => void>()
  /** Worker가 시작하지 못했거나 죽었다. 이 뒤의 물음에는 답이 오지 않는다 */
  let dead = false
  const waiting = new Map<string, (answer: Answer) => void>()
  const FAILED = { ok: false, code: 'E-CLAIM-PARTIAL' } as Answer

  worker.addEventListener('message', (event) => {
    const data = (event as MessageEvent<PrecheckToScreen>).data
    if (data.type === 'memoSave') {
      for (const fn of [...saveListeners]) fn(data)
      return
    }
    if (data.type === 'inputPart') {
      for (const fn of [...partListeners]) fn(data)
      return
    }
    if (data.type === 'phoneRefresh') {
      for (const fn of [...refreshListeners]) fn(data.run)
      return
    }
    if (data.type === 'sharePush') {
      for (const fn of [...shareListeners]) fn(data.rows)
      return
    }
    const key = answerKey(data)
    const resolve = key === null ? undefined : waiting.get(key)
    if (!key || !resolve) return
    waiting.delete(key)
    resolve(data as Answer)
  })
  // Worker가 죽으면 답이 오지 않는다. 기다리는 쪽이 멈추지 않게 모두 실패로 끝낸다
  const failAll = () => {
    for (const [key, resolve] of [...waiting]) {
      waiting.delete(key)
      resolve(FAILED)
    }
  }
  worker.addEventListener('error', () => {
    dead = true
    failAll()
  })
  worker.addEventListener('messageerror', failAll) // 답 하나를 읽지 못한 것뿐이다. Worker는 살아 있다

  const channel: ClaimChannel = {
    worker,
    nextPress() {
      press += 1
      return press
    },
    lastPress: () => press,
    cancelPress() {
      press += 1
    },
    startLoad(options) {
      press += 1 // drop([멈추기])도 여기를 지난다
      load += 1
      latestLoad = load
      keptClaim = null
      leftEdits = null
      keptMemoState = options?.keepChoices && keptMemoState?.result ? { result: keptMemoState.result, bit: null } : null
      busy = false
      worker.postMessage({ type: 'loadStart', load, ...(options?.keepEdits ? { keepEdits: true as const } : {}), ...(options?.keepChoices ? { keepChoices: true as const } : {}) } satisfies PrecheckFromScreen, [])
      return load
    },
    lastLoad: () => latestLoad,
    nextCheck() {
      check += 1
      latestCheck = check
      return check
    },
    lastCheck: () => latestCheck,
    nextRun() {
      run += 1
      latestRun = run
      return run
    },
    lastRun: () => latestRun,
    nextAsk() {
      askNumber += 1
      return askNumber
    },
    startInput(number, what, selection, options) {
      const wait = <A extends Answer>(key: string) =>
        new Promise<A>((resolve) => {
          if (dead) return resolve(FAILED as A)
          waiting.set(key, resolve as (answer: Answer) => void)
        })
      const started = wait<Extract<PrecheckToScreen, { type: 'inputStart' }>>(`inputStart:${number}`)
      const finished = wait<Extract<PrecheckToScreen, { type: 'inputDone' }>>(`inputDone:${number}`)
      if (!dead) worker.postMessage({ type: 'buildInputBatch', run: number, what, selection, ...options } satisfies PrecheckFromScreen, [])
      return { started, finished }
    },
    tell(message) {
      if (!dead) worker.postMessage(message, [])
    },
    onSave(fn) {
      saveListeners.add(fn)
      return () => void saveListeners.delete(fn)
    },
    onPart(fn) {
      partListeners.add(fn)
      return () => void partListeners.delete(fn)
    },
    onRefresh(fn) {
      refreshListeners.add(fn)
      return () => void refreshListeners.delete(fn)
    },
    onShare(fn) {
      shareListeners.add(fn)
      return () => void shareListeners.delete(fn)
    },
    inputBusy: () => busy,
    setInputBusy(next) {
      busy = next
    },
    ask<A extends Answer>(message: Asked) {
      return new Promise<A>((resolve) => {
        if (dead) return resolve(FAILED as A) // error는 기다리는 답이 없을 때도 온다. 그냥 보내면 영영 답이 없다
        waiting.set(askedKey(message), resolve as (answer: Answer) => void)
        worker.postMessage(message, [])
      })
    },
    drop(options) {
      channel.startLoad(options)
    },
    kept: () => keptClaim,
    keep(next) {
      keptClaim = next
    },
    left: () => leftEdits,
    keepLeft(next) {
      leftEdits = next
    },
    keptMemo: () => keptMemoState,
    keepMemo(next) {
      keptMemoState = next
    },
  }
  channels.set(worker, channel)
  return channel
}

// ── Worker 하나(그 탭에 하나) ──────────

let sharedWorker: ClaimWorker | null = null

/**
 * 청구 화면의 Worker(그 탭에 하나). 화면을 다시 그려도 그대로라 번호가 되풀이되지 않는다(AC-013.12).
 * 확장이 있는 PC 크롬에서 만든다: 크롬은 우리 확장이 있을 때만 웹 페이지에 chrome.runtime을 준다. 휴대폰·확장 없는 곳·서버에서는 null이다(AC-013.8).
 * 확장이 없어도 크롬 허용이 된 PC(granted·옛 크롬 unknown)는 바로 잇기로 불러오므로 만든다(spec helper-direct AC-10813.2).
 * 허용은 물어야 알아(비동기) 부르는 쪽이 canReachHelper로 알아 와 reachable로 넘긴다. prompt·denied면 넘기지 않아 지금처럼 null이다
 */
export function openClaimChannel(options?: { reachable?: boolean }): ClaimChannel | null {
  const runtime = (globalThis as { chrome?: { runtime?: ChromeRuntimeLike } }).chrome?.runtime
  if ((!runtime && options?.reachable !== true) || typeof Worker === 'undefined') return null
  if (!sharedWorker) {
    try {
      sharedWorker = new Worker(new URL('../../workers/precheck.worker.ts', import.meta.url), { type: 'module' }) as ClaimWorker
    } catch {
      return null
    }
  }
  return claimChannel(sharedWorker)
}

// ── 차례 ──────────

const codeOf = (error: unknown) => (error instanceof BridgeError ? error.code : 'E-BRIDGE-REJECTED')

export type ClaimStream = <C extends PatientCommand>(cmd: C, args: ArgsOf<C>) => Promise<StreamResult>
/** 진행 표시: 달(이력 포함) → 비트 메모 → 저장한 작업 */
export type LoadStep = 'month' | 'memos' | 'store'
/** stuckMonth: 달 파일이 다른 병원 파일이다(AC-018.17). 멈추지 않고 저장한 작업 없이 점검을 계속하고 화면이 안내를 보인다 */
/** brokenMonths: 앞 불러오기가 E-STORE-BROKEN으로 멈춘 달 가운데 이번 기간에 든 달(AC-9315.2). 없으면 칸이 없다 */
export type LoadResult = { status: 'ok'; load: number; stuckMonth?: true; brokenMonths?: string[] } | { status: 'failed'; code: string } | { status: 'replaced' }

/** 일하는 중(불러오기·비트 메모 읽기·입력)에 온 도우미 없음은 도우미가 멈춘 것이다(claim-learn AC-9315.1): 연결 화면 글 대신 그 자리 안내 */
export const whileWorking = (code: string): string => (code === 'E-HELPER-MISSING' ? 'E-HELPER-STOPPED' : code)

/**
 * 달 칸 store.load가 E-STORE-BROKEN(이 PC 저장 파일이 깨짐)으로 멈춘 달(AC-9315.2). 도우미는 한 호출 전체를 같은 번호로 거절하므로 그 기간의 달을 모두 적는다.
 * 다음 불러오기가 성공하면 그 기간에 든 달을 알리고 잊는다. Worker(탭)마다 따로이고 이 탭 메모리에만 있다
 */
const brokenStore = new WeakMap<ClaimChannel, Set<string>>()
function rememberBroken(channel: ClaimChannel, months: readonly string[]) {
  const known = brokenStore.get(channel) ?? new Set<string>()
  for (const month of months) known.add(month)
  brokenStore.set(channel, known)
}
function takeBroken(channel: ClaimChannel, months: readonly string[]): string[] {
  const known = brokenStore.get(channel)
  const taken = months.filter((month) => known?.has(month))
  for (const month of taken) known?.delete(month)
  return taken
}

const STORE_BROKEN = 'E-STORE-BROKEN'

/** 그 자료 없이 계속해도 되는 거절 번호. 그 밖의 번호는 멈춘다(AC-013.11) */
const NO_HELPER_YET: readonly string[] = ['E-HELPER-UNKNOWN-COMMAND'] // Phase 3 전(AC-013.2)
const NO_COPY: readonly string[] = [...NO_HELPER_YET, 'E-BIT-HOSPITAL-MISMATCH'] // 다른 병원의 settings.dat는 사본 없음이다(AC-013.9)

/**
 * [자료 불러오기](AC-013.2·AC-013.10·AC-013.11). loadStart 바로 뒤 stream('claim.month')은 같은 차례에 부른다.
 * 앞쪽까지 읽는 것은 claim.month뿐이고 claim.memos·store.load는 고른 기간만이다(AC-013.13).
 * store.load는 달과 설정 사본을 따로 부른다(AC-013.9): 도우미는 파일 하나만 막혀도 호출 전체를 같은 번호로 거절해 어느 파일인지 알 수 없다.
 * 끝난 stream은 번호가 옛 번호여도 물어 Worker가 모아 둔 글자를 찾아 가게 한다. 답을 보기 전에 번호부터 본다: 옛 불러오기면 어떤 답이든 버린다
 */
export async function runClaimLoad(channel: ClaimChannel, stream: ClaimStream, visible: DateRange, onStep: (step: LoadStep) => void = () => {}, options?: { keepEdits?: boolean; keepChoices?: boolean; onStart?(load: number): void }): Promise<LoadResult> {
  const load = channel.startLoad(options)
  options?.onStart?.(load)
  const replaced = () => channel.lastLoad() !== load
  const REPLACED: LoadResult = { status: 'replaced' }

  onStep('month')
  let monthId: string
  try {
    ;({ id: monthId } = await stream('claim.month', readRange(visible)))
  } catch (error) {
    return replaced() ? REPLACED : { status: 'failed', code: codeOf(error) }
  }
  const month = await channel.ask<Extract<Answer, { type: 'month' }>>({ type: 'month', id: monthId, load })
  if (replaced()) return REPLACED
  if (!month.ok) return { status: 'failed', code: month.code }

  const parts: { part: 'memos' | 'store'; step?: LoadStep; run(): Promise<StreamResult>; goOn: readonly string[] }[] = [
    { part: 'memos', step: 'memos', run: () => stream('claim.memos', visible), goOn: NO_HELPER_YET },
    { part: 'store', step: 'store', run: () => stream('store.load', { months: monthsIn(visible) }), goOn: NO_HELPER_YET },
    { part: 'store', run: () => stream('store.load', { settings: true }), goOn: NO_COPY },
  ]
  let stuckMonth = false
  for (const { part, step, run, goOn } of parts) {
    if (step) onStep(step)
    let id: string
    try {
      ;({ id } = await run())
    } catch (error) {
      if (replaced()) return REPLACED
      const code = codeOf(error)
      if (goOn.includes(code)) continue // 그 자료 없이 계속한다
      // 달 파일이 다른 병원 파일이면 멈추지 않는다(AC-018.17): 저장한 작업 없이 점검을 계속해 메모 표와 안내를 함께 보이고, Worker는 달 칸 store.save를 보내지 않는다
      if (step === 'store' && code === 'E-BIT-HOSPITAL-MISMATCH') {
        stuckMonth = true
        channel.worker.postMessage({ type: 'storeBlock' } satisfies PrecheckFromScreen, [])
        continue
      }
      if (step === 'store' && code === STORE_BROKEN) rememberBroken(channel, monthsIn(visible))
      return { status: 'failed', code }
    }
    const answer = await channel.ask<Extract<Answer, { type: 'loadPart' }>>({ type: 'loadPart', part, id, load })
    if (replaced()) return REPLACED
    if (!answer.ok) {
      if (step === 'store' && answer.code === STORE_BROKEN) rememberBroken(channel, monthsIn(visible))
      return { status: 'failed', code: answer.code }
    }
  }
  const broken = takeBroken(channel, monthsIn(visible))
  return { status: 'ok', load, ...(stuckMonth ? { stuckMonth: true as const } : {}), ...(broken.length > 0 ? { brokenMonths: broken } : {}) }
}

/** 불러오기 앞에 물은 날짜별 진료 수. 묻지 못했으면 null(AC-019.3) */
export type HeldVisits = ReadonlyMap<string, number> | null
type DatesCall = (cmd: 'claim.dates', args: DateRange) => Promise<{ days: readonly BitDay[] }>

/**
 * [자료 불러오기]를 눌렀을 때(AC-013.2): 고른 기간의 claim.dates를 loadStart 앞에 묻고, 그 답을 받은 번호와 함께 둔 뒤 불러온다. 실패해도 불러오기를 막지 않는다.
 * 답을 기다리는 사이에 다시 눌렀거나 [멈추기]를 눌렀거나 화면을 떠났으면 그 답을 버리고 loadStart를 보내지 않는다: 그대로 이으면 멈춘 불러오기가 되살아나고 맡긴 결과가 지워진다
 */
export async function pressClaimLoad(
  channel: ClaimChannel,
  stream: ClaimStream,
  call: DatesCall,
  visible: DateRange,
  onStep: (step: LoadStep) => void,
  options: { keepEdits?: boolean; keepChoices?: boolean; hold(load: number, visits: HeldVisits): void },
): Promise<LoadResult> {
  const press = channel.nextPress()
  let visits: HeldVisits = null
  try {
    const { days } = await call('claim.dates', visible)
    visits = new Map(days.map((day) => [day.date, day.visits]))
  } catch {
    // 묻지 못한 불러오기다. 진료 수는 0이고 줄이 없는 날을 건드리지 않는다(AC-019.3·AC-019.4)
  }
  if (channel.lastPress() !== press) return { status: 'replaced' }
  return runClaimLoad(channel, stream, visible, onStep, { keepEdits: options.keepEdits, keepChoices: options.keepChoices, onStart: (load) => options.hold(load, visits) })
}

/**
 * 불러온 기간의 저장된 작업만 다시 읽는다(specs/phone-always AC-19705.2): 늘 연결이 넣기 앞에, 그새 청구 탭에서 고친 글 · 완료 표시를 받는다. 달과 점검 결과는 그대로다.
 * 저장 답을 못 받은 고친 글은 Worker가 다시 얹는다. 읽지 못했거나 그새 새로 불러왔으면 거짓이다
 */
export async function reloadStore(channel: ClaimChannel, stream: ClaimStream, visible: DateRange): Promise<boolean> {
  return (await rereadStore(channel, stream, visible)) === null
}
/** reloadStore와 같고, 되면 null, 아니면 화면에 보일 번호다(AC-19705.4) */
export async function rereadStore(channel: ClaimChannel, stream: ClaimStream, visible: DateRange): Promise<string | null> {
  const load = channel.lastLoad()
  if (load === null) return 'E-CLAIM-PARTIAL'
  let id: string
  try {
    ;({ id } = await stream('store.load', { months: monthsIn(visible) }))
  } catch (error) {
    return whileWorking(codeOf(error))
  }
  const answer = await channel.ask<Extract<Answer, { type: 'loadPart' }>>({ type: 'loadPart', part: 'store', id, load })
  if (!answer.ok) return answer.code
  return channel.lastLoad() === load ? null : 'E-CLAIM-PARTIAL'
}

export type MemoReloadResult = { status: 'ok' } | { status: 'failed'; code: string } | { status: 'replaced' }

/**
 * [비트 메모 전체 불러오기](AC-018.24·AC-016.7): claim.memos만 고른 기간으로 다시 읽는다. loadStart·month를 쓰지 않아 달과 점검 결과는 그대로다.
 * 끝난 stream은 그새 새 번호가 나왔어도 물어 Worker가 모아 둔 글자를 찾아 가게 한다. load나 run이 마지막 번호와 다른 답은 버린다
 */
export async function runMemoReload(channel: ClaimChannel, stream: ClaimStream, load: number, visible: DateRange): Promise<MemoReloadResult> {
  const run = channel.nextRun()
  const replaced = () => channel.lastRun() !== run || channel.lastLoad() !== load && channel.lastLoad() !== null
  channel.worker.postMessage({ type: 'memoReloadStart', run } satisfies PrecheckFromScreen, [])
  let id: string
  try {
    ;({ id } = await stream('claim.memos', visible))
  } catch (error) {
    // 읽는 중에 도우미가 사라지면 멈춤 안내다(AC-9315.1)
    return replaced() ? { status: 'replaced' } : { status: 'failed', code: whileWorking(codeOf(error)) }
  }
  const answer = await channel.ask<Extract<Answer, { type: 'loadPart' }>>({ type: 'loadPart', part: 'memos', id, load, run })
  if (replaced()) return { status: 'replaced' }
  return answer.ok ? { status: 'ok' } : { status: 'failed', code: answer.code }
}

export type CheckResult = { status: 'ok'; check: number; view: ClaimView; usedCopy: CheckSettings | null } | { status: 'failed'; code: ErrorCode } | { status: 'replaced' }

/** 점검(AC-013.14). settings는 서버 설정, 읽지 못했으면 null(AC-013.9). 그 불러오기가 마지막이고 이 점검이 마지막일 때만 답을 쓴다 */
export async function runClaimCheck(channel: ClaimChannel, load: number, visible: DateRange, settings: CheckSettings | null): Promise<CheckResult> {
  if (channel.lastLoad() !== load) return { status: 'replaced' }
  const check = channel.nextCheck()
  const answer = await channel.ask<CheckAnswer>({ type: 'check', check, load, visible, settings })
  if (channel.lastLoad() !== load || channel.lastCheck() !== check) return { status: 'replaced' }
  return answer.ok ? { status: 'ok', check, view: answer.view, usedCopy: answer.usedCopy } : { status: 'failed', code: answer.code }
}

/** 엑셀(AC-013.4): 그 점검 결과의 바이트를 Worker가 만든다 */
export const runClaimExcel = (channel: ClaimChannel, check: number): Promise<ExcelAnswer> => channel.ask<ExcelAnswer>({ type: 'excel', check })

/** [엑셀로 저장](AC-018.15): 누를 때만 Worker가 만든다 */
export const runInputExcel = (channel: ClaimChannel) => channel.ask<Extract<Answer, { type: 'inputExcel' }>>({ type: 'inputExcel', ask: channel.nextAsk() })

// ── 메모 설정 저절로 맞추기(specs/memo-auto design.md 7 · 11-1절) ──────────

type AutoBuildAnswer = Extract<PrecheckToScreen, { type: 'memoAutoBuild' }>
type AutoTuneAnswer = Extract<PrecheckToScreen, { type: 'memoAutoTune' }>
export type MemoAutoBuildAsk = Omit<Extract<PrecheckFromScreen, { type: 'memoAutoBuild' }>, 'type' | 'ask'>
export type MemoAutoTuneAsk = Omit<Extract<PrecheckFromScreen, { type: 'memoAutoTune' }>, 'type' | 'ask'>

/**
 * 화면이 답을 기다리는 가장 긴 시간(ms). Worker가 스스로 멈추는 시간(만들기 60초 · 다듬기 30초)에 표 읽기 몫을 더했다.
 * 점검은 처음 만들기 답 뒤에야 가므로, 어떤 까닭으로 답이 오지 않아도 불러오기가 거기서 멈추지 않게 한다(그때는 만들지 못한 것과 같다)
 */
export const MEMO_AUTO_WAIT = { build: 90_000, tune: 60_000 } as const

/** 켜고 끄기 표시(답 없음). 새 loadStart가 Worker의 표시를 지우므로 불러올 때마다 보낸다(AC-10711.1) */
export function sendMemoAutoOn(channel: ClaimChannel, on: boolean): void {
  channel.tell({ type: 'memoAutoOn', on })
}

/** 답 또는 시간 넘음(null). 답이 먼저 오면 시계를 거둔다 */
async function within<A>(answer: Promise<A>, waitMs: number): Promise<A | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), waitMs)
  })
  try {
    return await Promise.race([answer, late])
  } finally {
    clearTimeout(timer)
  }
}

/** 처음 만들기(memoAutoBuild, AC-10711.1). 결과에는 틀 글 · 숫자만 있다. 실패 · Worker 죽음 · 시간 넘음은 ok: false */
export async function askMemoAutoBuild(channel: ClaimChannel, payload: MemoAutoBuildAsk, waitMs: number = MEMO_AUTO_WAIT.build): Promise<AutoBuildAnswer> {
  const ask = channel.nextAsk()
  const answer = await within(channel.ask<AutoBuildAnswer>({ type: 'memoAutoBuild', ask, ...payload }), waitMs)
  return answer?.type === 'memoAutoBuild' && answer.ok ? answer : { type: 'memoAutoBuild', ask, load: payload.load, ok: false }
}

/** 다듬기 · 재기(memoAutoTune, AC-10711.1 · .3). 점검이 성공한 뒤에만 묻는다(Worker도 그때만 답한다). 실패 · 시간 넘음은 ok: false */
export async function askMemoAutoTune(channel: ClaimChannel, payload: MemoAutoTuneAsk, waitMs: number = MEMO_AUTO_WAIT.tune): Promise<AutoTuneAnswer> {
  const ask = channel.nextAsk()
  const answer = await within(channel.ask<AutoTuneAnswer>({ type: 'memoAutoTune', ask, ...payload }), waitMs)
  return answer?.type === 'memoAutoTune' && answer.ok ? answer : { type: 'memoAutoTune', ask, load: payload.load, ok: false }
}
