import { enterScreen, leaveScreen } from '@/components/claim/bitLane'
import { askLane } from '@/components/shell/openTabs'
import { addDays } from '@/lib/analytics/dates'
import { copyGroupDef } from '@/lib/analytics/groupDef'
import { BridgeError } from '@/lib/bridge/protocol'
import { canReachHelper, openHelper, type HelperLane } from '@/lib/helperLink/connect'
import { isErrorCode } from '@/lib/errors'
import { daySalesOf, type DaySales } from '@/lib/revenue/daySales'
import type { RxGroupDef } from '@/types/analysis'
import type { ChromeRuntimeLike } from '@/types/bridge'
import type { ErrorCode } from '@/types/errors'
import type { DayPayload } from '@/types/payload'
import { AnalyzeError } from '@/workers/runAnalysis'
import { requestLoad, type WorkerLike } from '@/workers/statsClient'

// 비트 읽기 한 번 (spec bit-dashboard design.md "### 읽기"). 환자 자료 구역 밖이다: 조각은 통로 포트로 Worker에 바로 가고,
// 여기에는 상태·기간·요청 id와 Worker가 만든 일 숫자만 온다. 읽는 동안만 통로를 쥔다(useBridge는 화면이 떠 있는 내내 쥔다)
// 비트 통로 차례(admin-view AC-8021.8, bitLane): 읽는 동안만 화면 차례에 든다. 저절로 올리기가 쥐고 있으면 끊기를 알리고 놓인 뒤에
// Worker·통로를 만든다(쥔 쪽이 없으면 지금과 같은 차례로 바로). 기다리는 시간도 읽기 전체 시간 안이고, 떠나면 그 자리에서 차례에서 빠진다
// 통로(spec helper-direct AC-10804.5): runtime(확장)을 주면 그 확장으로 지금처럼 그 자리에서 연다. 없으면 크롬 허용이 이미 된(granted) PC만
// 바로 잇기로 읽고(크롬 묻는 창을 띄우지 않음), 아니면 Worker도 만들지 않고 not-ready다

export const LOOKBACK_DAYS = 100
export const READ_TIMEOUT_MS = 180_000
/** 날 숫자 뒤에 오늘 매출을 기다리는 시간(spec dash-money AC-18702.2) */
const SALES_TIMEOUT_MS = 15_000

export type StatsWorkerLike = WorkerLike & Pick<Worker, 'terminate'>
export type ReadResult = { kind: 'days'; days: DayPayload[] } | { kind: 'not-ready' } | { kind: 'failed'; code: ErrorCode }

const NOT_READY: ReadResult = { kind: 'not-ready' }
const READ_FAILED: ErrorCode = 'E-BIT-READ-FAILED'
const IN_USE: ErrorCode = 'E-BIT-IN-USE'

function failureCode(e: unknown): ErrorCode {
  const code = e instanceof BridgeError || e instanceof AnalyzeError ? e.code : READ_FAILED
  if (code === 'E-BRIDGE-BUSY') return IN_USE // 그 문구는 청구 화면 것이다
  if (code === 'E-ANALYZE-TIMEOUT') return READ_FAILED // 그 문구("계산이 30초")는 여기 맞지 않는다
  return isErrorCode(code) ? code : READ_FAILED
}

async function readThroughBridge(
  bridge: HelperLane,
  worker: StatsWorkerLike,
  today: string,
  onlyToday: boolean,
  groups: readonly RxGroupDef[],
  deadline: number,
  onInstitution: (code: string | null) => void,
): Promise<ReadResult> {
  const { state } = await bridge.hello()
  if (state === 'busy') return { kind: 'failed', code: IN_USE }
  if (state !== 'ready') return NOT_READY

  const check = await bridge.call('bit.check', {})
  if (!check.registered || !check.steps.every((step) => step.ok)) return NOT_READY
  onInstitution(check.institutionCode ?? null)

  const range = { from: onlyToday ? today : addDays(today, -LOOKBACK_DAYS), to: today }
  const skip = onlyToday ? { report: false as const } : {}
  const { id } = await bridge.stream('stats.rows', { ...range, ...skip })
  const { days } = await requestLoad(worker, { streamId: id, ...range, today, closeToday: false, groups, ...skip }, { timeoutMs: deadline - Date.now() })
  return days === null ? { kind: 'failed', code: 'E-BIT-DATA-UNSURE' } : { kind: 'days', days }
}

/** 오늘 하루 매출 합계(spec dash-money AC-18702.1). 곁일이라 어떤 실패도 null이다 — 날 숫자는 이미 답했다 */
async function readTodaySales(bridge: HelperLane, today: string): Promise<DaySales | null> {
  try {
    const { days } = await bridge.call('revenue.days', { from: today, to: today })
    const row = days.find(({ date }) => date === today)
    return row === undefined ? null : daySalesOf(row)
  } catch {
    return null
  }
}

export async function readBitDays(deps: {
  /** 확장 통로. 없으면 크롬 허용이 된 PC만 바로 잇기로 읽는다 */
  runtime: ChromeRuntimeLike | undefined
  /** 도우미가 켠 조용한 쪽만 준다(spec quiet-upload AC-18205.2): 닿을 수 있는지 묻지 않고 이 함수로만 통로를 연다. 사람이 보는 화면은 주지 않는다 */
  open?: (worker: StatsWorkerLike) => HelperLane
  createWorker: () => StatsWorkerLike
  today: string
  /** 100일 대신 오늘 하루만, 보고 숫자도 빼고 읽는다(spec quiet-upload AC-18208.2: 오늘 줄의 숫자는 어느 쪽이든 같다). 0.30.0 이상의 도우미가 스스로 연 쪽만 준다 */
  onlyToday?: boolean
  timeoutMs?: number
  signal?: AbortSignal
  /** 통계 탭 묶음 정의(AC-606.7, groupDefs 결과). 주지 않으면 []. 열쇠·코드와 빼는 처방·조건(있을 때만, group-exclude AC-3705.5)을
   * copyGroupDef로 시작할 때 떠 두어 읽는 동안 바뀌어도 그대로 싣는다 */
  groups?: readonly RxGroupDef[]
  /** 읽기가 일 숫자로 끝날 때 한 번(spec dash-save AC-13702.1): 그 날 줄과 bit.check의 요양기관번호(없으면 null). 저장할 쪽에 넘기는 길이고,
   * 돌려주는 답(화면 상태에 들어감)에는 번호를 담지 않는다 */
  onDays?: (days: DayPayload[], institutionCode: string | null) => void
  /** 주면 날 숫자의 답을 먼저 돌려주고, 통로를 조금 더 쥔 채 오늘 매출 합계를 읽어 끝나면 한 번 부른다(spec dash-money REQ-18702, 못 읽으면 null).
   * 부를 때는 통로가 이미 닫혀 있다. 날 숫자를 읽지 못했으면 매출도 읽지 않고 부르지 않는다 */
  onSales?: (sales: DaySales | null, institutionCode: string | null) => void
}): Promise<ReadResult> {
  const { runtime, open, createWorker, today, onlyToday = false, timeoutMs = READ_TIMEOUT_MS, signal } = deps
  if (signal?.aborted) return NOT_READY
  if (!runtime && !open && (!(await canReachHelper()) || signal?.aborted)) return NOT_READY
  const groups = (deps.groups ?? []).map(copyGroupDef)

  let worker: StatsWorkerLike | undefined
  let bridge: HelperLane | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  let closed = false
  let entered = false
  let selling = false // 답은 돌려줬고 매출을 읽는 중: 통로는 그 읽기가 닫는다
  let institution: string | null = null
  let freed = () => {}
  const free = new Promise<void>((resolve) => {
    freed = () => resolve()
  })
  const onFree = () => freed()
  const close = () => {
    if (closed) return
    closed = true
    clearTimeout(timer)
    if (onAbort) signal?.removeEventListener('abort', onAbort)
    bridge?.close()
    worker?.terminate()
    if (entered) leaveScreen(onFree)
  }
  const start = (deadline: number): Promise<ReadResult> => {
    worker = createWorker()
    bridge = open ? open(worker) : openHelper({ allowPrompt: false, worker, runtime })
    return readThroughBridge(bridge, worker, today, onlyToday, groups, deadline, (code) => {
      institution = code
    })
  }
  try {
    const deadline = Date.now() + timeoutMs
    entered = true
    askLane() // 다른 창이 뒤에서 하던 저절로 점검이 있으면 비킨다(specs/claim-morning AC-20701.4)
    // 통로 차례가 비어 있으면 바로(지금 차례), 저절로 올리기가 쥐고 있으면 놓인 뒤에 Worker·통로를 만든다. 그 전에 끝났으면 만들지 않는다
    const reading = enterScreen(onFree) ? start(deadline) : free.then(() => (closed ? NOT_READY : start(deadline)))
    // hello·bit.check·stream에는 시간 제한이 없어 읽기 전체를 여기서 잰다. 다 되면 finally가 통로를 닫아 남은 단계도 끝난다
    const expired = new Promise<ReadResult>((resolve) => {
      timer = setTimeout(() => resolve({ kind: 'failed', code: READ_FAILED }), timeoutMs)
    })
    // 화면을 떠나면 그 자리에서 닫는다. 통로는 한 번에 한 화면만 쓰고, 다음 화면이 같은 순간에 통로를 열기 때문이다.
    // 먼저 답을 정해 두어야 닫으며 생긴 오류가 이 답을 이기지 않는다
    const left = new Promise<ReadResult>((resolve) => {
      onAbort = () => {
        resolve(NOT_READY)
        close()
      }
      signal?.addEventListener('abort', onAbort, { once: true })
    })
    const result = await Promise.race([reading, expired, left])
    if (result.kind === 'days') {
      deps.onDays?.(result.days, institution)
      const { onSales } = deps
      if (onSales && bridge) {
        selling = true
        clearTimeout(timer)
        const late = new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), SALES_TIMEOUT_MS)
        })
        // 떠나면 onAbort가 통로를 닫고, 닫힌 통로의 부름은 거절돼 null로 끝난다
        void Promise.race([readTodaySales(bridge, today), late]).then((sales) => {
          close()
          onSales(sales, institution)
        })
      }
    }
    return result
  } catch (e) {
    return { kind: 'failed', code: failureCode(e) }
  } finally {
    if (!selling) close()
  }
}
