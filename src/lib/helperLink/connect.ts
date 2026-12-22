import { BridgeError } from '@/lib/bridge/protocol'
import { connectScreenBridge, type ParkingBridge, type ScreenBridge, type WokeResult, type WorkerLike } from '@/lib/bridge/workerSink'
import type { BridgeState, ChromeRuntimeLike, DirectPermission } from '@/types/bridge'
import { canAskLoopback, queryLoopback } from './loopback'

// 화면·뒤에서 도는 부품이 도우미 통로를 여는 한 입구 (spec helper-direct design.md 5.1, AC-10804.1·AC-10804.5·AC-10804.6). 환자 자료 구역 밖이다.
// - 크롬에 우리 확장이 있으면(chrome.runtime) 지금 길(확장)이고 허용은 묻지 않는다. 그 자리에서(동기) 연다.
// - 확장이 없으면 크롬 허용 상태를 묻기만 하고(queryLoopback, 묻는 창 없음) connectScreenBridge에 direct·allowPrompt로 넘긴다.
//   granted·unknown이면 통로가 창구를 열고, prompt면 allowPrompt(비트 PC 연결 화면)일 때만 열어 크롬이 묻게 한다(아니면 no-helper),
//   denied면 열지 않고 not-allowed다. 상태 정하기는 통로(client.ts directStart)가 한다.
// - 허용을 물을 길(Permissions API)이 없는 브라우저는 direct 없이 연다 → 지금처럼 no-extension(창구를 열지 않는다)
// - route 'direct'(ERP 마감 탭, spec erp-tab AC-11402.4)면 확장이 있어도 쓰지 않고 확장이 없을 때와 같은 길로 연다. 지금 확장의 명령 표에는
//   closing.*·erp.open이 없어 확장 길로는 못 보내기 때문이다. 허용을 물을 길이 없으면 auto와 같다
// 열 때마다 새로 묻는다([다시 확인] 때 바뀐 허용이 보인다). 무엇이든 서버로 보내지 않는다

export type HelperLinkKind = 'extension' | 'direct'
/** auto = 확장이 있으면 확장(지금 화면들), direct = 확장이 있어도 도우미 창구 */
export type HelperRoute = 'auto' | 'direct'
export type HelperOptions = {
  /** 크롬이 허용을 묻게 해도 되나(비트 PC 연결 화면만 참) */
  allowPrompt: boolean
  worker?: WorkerLike
  /** 쉬는 화면 깸(useBridge만) */
  wake?: () => Promise<boolean>
  onWoke?: (result: WokeResult) => void
  /** 주면 전역 chrome.runtime 대신 이것(확장 길) */
  runtime?: ChromeRuntimeLike
  /** 안 주면 auto */
  route?: HelperRoute
  /** 붙자마자 받은 '다른 창'을 다시 붙어 보나(안 주면 참). 뒤에서 도는 일은 거짓 — 다음 차례에 다시 한다(specs/bridge-busy AC-16102.2) */
  retryBusy?: boolean
  /** 통로 상태가 바뀔 때마다(묻는 것이 없는 동안의 끊김도, specs/quiet-upload AC-18205.5). 이쪽에서 닫은 것도 disconnected로 온다 */
  onState?: (state: BridgeState) => void
}
export type OpenedHelper = { bridge: ParkingBridge; link: HelperLinkKind }
/** 뒤에서 도는 부품이 쓰는 통로: 곧바로 받고, 부르면 연 통로로 보낸다 */
export type HelperLane = Pick<ScreenBridge, 'hello' | 'call' | 'stream' | 'close'>

/** 크롬은 우리 확장(externally_connectable)이 있는 PC 크롬에서만 웹 페이지에 chrome.runtime을 준다 */
export function chromeRuntime(): ChromeRuntimeLike | undefined {
  return (globalThis as { chrome?: { runtime?: ChromeRuntimeLike } }).chrome?.runtime
}

/** 이 브라우저가 어느 길로 붙나. 확장이 있거나(route direct면 안 본다) 허용을 물을 길이 없으면 extension, 아니면 direct(묻지 않고 바로 안다) */
export function helperLinkKind(runtime: ChromeRuntimeLike | undefined = chromeRuntime(), route: HelperRoute = 'auto'): HelperLinkKind {
  return (runtime && route !== 'direct') || !canAskLoopback() ? 'extension' : 'direct'
}

function open(opts: HelperOptions, runtime: ChromeRuntimeLike | undefined, direct: DirectPermission | null): OpenedHelper {
  const { allowPrompt, worker, wake, onWoke, retryBusy, onState } = opts
  const bridge = connectScreenBridge({
    runtime,
    ...(worker ? { worker } : {}),
    ...(wake ? { wake } : {}),
    ...(onWoke ? { onWoke } : {}),
    ...(direct ? { direct } : {}),
    allowPrompt,
    ...(retryBusy === undefined ? {} : { retryBusy }),
  })
  if (onState) bridge.onState(onState)
  return { bridge, link: direct ? 'direct' : 'extension' }
}

/**
 * 통로를 연다. 확장 길(또는 허용을 물을 길 없음)이면 그 자리에서 onOpen을 부르고, 아니면 허용 상태를 물은 뒤 부른다.
 * 돌려준 함수로 그만두면(열기 전) 통로를 만들지 않는다(Worker에 포트도 가지 않는다)
 */
export function startHelper(opts: HelperOptions, onOpen: (opened: OpenedHelper) => void): () => void {
  const runtime = opts.runtime ?? chromeRuntime()
  if (helperLinkKind(runtime, opts.route) === 'extension') {
    onOpen(open(opts, runtime, null))
    return () => {}
  }
  let cancelled = false
  void queryLoopback()
    .catch(() => null)
    .then((direct) => {
      // 창구 길에는 확장을 넘기지 않는다(route direct면 확장이 있어도 이리 온다)
      if (!cancelled) onOpen(open(opts, undefined, direct))
    })
  return () => {
    cancelled = true
  }
}

/** 허용 상태를 물은 뒤 통로를 연다. signal로 멈추면(화면을 떠남) 열지 않고 null */
export function connectHelper(opts: HelperOptions & { signal?: AbortSignal }): Promise<OpenedHelper | null> {
  return new Promise((resolve) => {
    const { signal } = opts
    if (signal?.aborted) return resolve(null)
    const cancel = startHelper(opts, resolve)
    signal?.addEventListener(
      'abort',
      () => {
        cancel()
        resolve(null)
      },
      { once: true },
    )
  })
}

const disconnected = () => Promise.reject(new BridgeError('E-BRIDGE-DISCONNECTED'))

/**
 * 뒤에서 도는 부품의 통로(hello·call·stream·close). 곧바로 돌려주고, 부르면 통로가 열린 뒤 보낸다(확장 길은 그 자리에서 연다).
 * 열기 전에 닫으면 통로를 만들지 않고 부르기는 E-BRIDGE-DISCONNECTED로 끝난다. 닫기는 한 번만 한다
 */
export function openHelper(opts: HelperOptions): HelperLane {
  let bridge: ParkingBridge | null = null
  let closed = false
  let settle: (opened: ParkingBridge | null) => void = () => {}
  const ready = new Promise<ParkingBridge | null>((resolve) => {
    settle = resolve
  })
  const cancel = startHelper(opts, (opened) => {
    bridge = opened.bridge
    settle(opened.bridge)
  })
  const via = <T,>(fn: (b: ParkingBridge) => Promise<T>): Promise<T> => {
    if (bridge !== null) return fn(bridge)
    return ready.then((b) => (b === null ? disconnected() : fn(b)))
  }
  return {
    hello: () => via((b) => b.hello()),
    call: ((cmd, args) => via((b) => b.call(cmd, args))) as ScreenBridge['call'],
    stream: ((cmd, args) => via((b) => b.stream(cmd, args))) as ScreenBridge['stream'],
    close() {
      if (closed) return
      closed = true
      if (bridge !== null) {
        bridge.close()
        return
      }
      cancel()
      settle(null)
    },
  }
}

/** 크롬 묻는 창 없이 도우미에 닿을 수 있나: 확장이 있거나, 허용됨(granted)·옛 크롬(unknown) */
export async function canReachHelper(runtime: ChromeRuntimeLike | undefined = chromeRuntime()): Promise<boolean> {
  if (runtime) return true
  const state = await queryLoopback().catch(() => null)
  return state === 'granted' || state === 'unknown'
}

/**
 * canReachHelper의 동기 판(뒤에서 도는 부품의 canConnect). 만들 때 한 번 알아 오고, 물을 때마다 마지막으로 안 값을 주며
 * 다음 물음을 위해 다시 알아 온다(묻는 중이면 겹쳐 묻지 않는다). 확장이 있으면 늘 참이다
 */
export function helperReach(): () => boolean {
  let last = false
  let asking = false
  const refresh = () => {
    if (asking) return
    asking = true
    void canReachHelper()
      .then((reach) => {
        last = reach
      })
      .finally(() => {
        asking = false
      })
  }
  if (!chromeRuntime()) refresh()
  return () => {
    if (chromeRuntime()) return true
    const known = last
    refresh()
    return known
  }
}
