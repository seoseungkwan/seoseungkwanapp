// 화면이 쓰는 통로 입구(design.md 5절·6-1, AC-004.11) [환자 자료 구역]. 화면은 Worker 객체만 넘긴다.
// 환자 자료 조각·end·abort와 Worker가 만든 보낼 글자(store.save·bit.input)는 여기서 만든 MessageChannel 포트로만
// Worker와 오간다. 화면이 받는 것은 상태·숫자·검사한 답·진행 숫자·{id, count}·오류 번호뿐이고 send는 없다
// 쉬는 화면(spec stats-board REQ-10039, design.md 24절): Worker 포트는 이 입구 하나가 사는 동안 하나다. 확장 연결(connectBridge)만
// park()로 닫고(포트 그대로, AC-10039.1), 쉬는 동안 온 call·stream·hello·Worker send는 줄에 넣고 deps.wake(차례 잡기만)를 한 번 부른다.
// 깸은 여기 한 곳이 맡는다: 참이면 같은 포트로 새 확장 연결을 열어 hello를 먼저 묻고(connectBridge는 ready 전 다른 명령을 거절), ready면
// 줄을 온 차례대로 보내고 아니면 오류 번호로 끝낸다(상태만 다르면 E-BRIDGE-DISCONNECTED). hello 결과는 deps.onWoke로 넘긴다(AC-10039.3).
// 쉬는 동안·깨는 동안 state()와 onState는 쉬기 전 값 그대로다(AC-10039.2). 진행 듣기는 연결이 바뀌어도 이어진다(AC-10039.4).
// activity() = 보내는 중인 수와 마지막 일 시각(AC-10039.7)
// 바로 잇기(spec helper-direct AC-10804.2·.5·.6): 확장이 없을 때 쓸 허용 상태·묻기 허용(DirectOptions)을 connectBridge에 그대로 넘긴다(처음·깰 때 모두)
import type { Bridge, BridgeState, ChromeRuntimeLike, ChunkSink, DirectOptions, HelloResult, PatientSendCommand, Progress } from '@/types/bridge'
import { connectBridge } from './client'
import { BridgeError, isRecord } from './protocol'

export type WorkerLike = { postMessage(message: unknown, transfer: Transferable[]): void }
/** 화면은 보낼 글자를 쥐지 않는다 */
export type ScreenBridge = Omit<Bridge, 'send'>
/** 이 통로의 일(AC-10039.7): 보내는 중인 수(답·끝·오류 전)와 마지막 일 시각(hello 답·보냄·답·진행 숫자, 없으면 연 때) */
export type BridgeActivity = { pending: number; lastAt: number }
/** 깨어 보낸 hello의 결과: 답 또는 오류 번호 */
export type WokeResult = { hello: HelloResult } | { code: string }
/** 쉬고 깨는 화면 입구(useBridge가 쓴다, AC-10039.1·AC-10039.3) */
export type ParkingBridge = ScreenBridge & {
  /** 확장 연결만 닫는다(Worker 포트 그대로) */
  park(): void
  /** 쉬는 중이거나 깨는 중(새 hello 답 전) */
  parked(): boolean
  /** 쉬는 중이면 빈 줄로 깸을 시작한다. 아니면 아무것도 안 한다 */
  wake(): void
  activity(): BridgeActivity
}

/** worker가 없으면(설치 화면) 조각은 울타리 안에서 버린다 */
const DISCARD: ChunkSink = { chunk() {}, end() {}, abort() {} }
const DISCONNECTED = 'E-BRIDGE-DISCONNECTED'

// 통로 → Worker: {type: 'chunk'|'end'|'abort', …}
function portSink(port: MessagePort): ChunkSink {
  return {
    chunk: (id, seq, data) => port.postMessage({ type: 'chunk', id, seq, data }),
    end: (id, count, bytes, sha256) => port.postMessage({ type: 'end', id, count, bytes, sha256 }),
    abort: (id, code) => port.postMessage({ type: 'abort', id, code }),
  }
}

/** Worker가 붙인 표(어느 보내기의 답인지). 글자(64자 이하) 또는 정수 */
const isTicket = (x: unknown): x is string | number =>
  (typeof x === 'string' && x.length >= 1 && x.length <= 64) || Number.isSafeInteger(x)
const codeOf = (e: unknown) => (e instanceof BridgeError ? e.code : 'E-BRIDGE-REJECTED')
/** 깸 뒤 듣는 쪽(상태 듣기·onWoke)이 던져도 깸을 끝까지 마친다(AC-10039.14) */
const quietly = (fn: () => void) => {
  try {
    fn()
  } catch {
    // 듣는 쪽 오류는 통로 일과 상관없다
  }
}

/** 깨기를 기다리는 일: 깨어 ready면 go, 아니면 fail(번호) */
type Queued = { go(bridge: Bridge): void; fail(code: string): void }

export function connectScreenBridge(deps: {
  runtime: ChromeRuntimeLike | undefined
  worker?: WorkerLike
  newId?: () => string
  /** 쉬는 동안 일이 오면 통로 차례를 잡는다. 잡으면 참, 정리되면 거짓(AC-10039.3) */
  wake?: () => Promise<boolean>
  /** 깨어 보낸 hello의 결과 */
  onWoke?: (result: WokeResult) => void
  now?: () => number
  /** 붙자마자 받은 '다른 창'을 다시 붙어 보나(connectBridge에 그대로, 뒤에서 도는 일은 거짓 — specs/bridge-busy AC-16102.2) */
  retryBusy?: boolean
} & DirectOptions): ParkingBridge {
  const now = deps.now ?? Date.now
  let port: MessagePort | null = null
  if (deps.worker) {
    const channel = new MessageChannel()
    port = channel.port1
    deps.worker.postMessage({ type: 'bridge-port' }, [channel.port2])
  }
  const sink = port ? portSink(port) : DISCARD
  const stateFns = new Set<(s: BridgeState) => void>()
  const progressFns = new Set<(p: Progress) => void>()
  let pending = 0
  let lastAt = now()
  const touch = () => {
    lastAt = now()
  }
  /** 듣는 쪽에 마지막으로 알린 상태. 쉬는 동안·깨는 동안 state()는 이 값이다 */
  let shown: BridgeState = 'connecting'
  /** 쉬는 중·깨는 중(AC-10039.2) */
  let resting = false
  /** 깸을 시작했다(차례 기다림·hello 기다림) */
  let waking = false
  let closed = false
  const queue: Queued[] = []

  const deliver = (s: BridgeState) => {
    if (s === shown) return
    shown = s
    for (const fn of [...stateFns]) fn(s)
  }

  // 통로 연결 하나를 연다(처음·깰 때, 확장 길 또는 바로 잇기). 같은 sink(Worker 포트)로 조각이 간다. 지금 연결의 상태·진행 숫자만 듣는 쪽에 넘긴다
  const open = (): Bridge => {
    const next = connectBridge({
      runtime: deps.runtime,
      sink,
      newId: deps.newId,
      direct: deps.direct,
      allowPrompt: deps.allowPrompt,
      retryBusy: deps.retryBusy,
    })
    next.onState((s) => {
      if (next === conn && !resting) deliver(s)
    })
    next.onProgress((p) => {
      if (next !== conn) return
      touch()
      for (const fn of [...progressFns]) fn(p)
    })
    return next
  }
  let conn = open()
  shown = conn.state()

  const failQueue = (code: string) => {
    for (const item of queue.splice(0)) item.fail(code)
  }

  // 깸(AC-10039.3): 차례 잡기 → 새 연결 → hello 먼저 → ready면 줄을 온 차례대로, 아니면 번호로 끝냄
  const startWake = () => {
    if (!resting || waking || closed) return
    waking = true
    let asked: Promise<boolean>
    try {
      asked = deps.wake ? deps.wake() : Promise.resolve(true)
    } catch {
      asked = Promise.resolve(false)
    }
    void asked
      .then(
        (ok) => ok === true,
        () => false,
      )
      .then((ok) => {
        if (closed) return
        if (!ok) {
          waking = false
          failQueue(DISCONNECTED)
          return
        }
        const next = open()
        conn = next
        // 줄을 먼저 보내거나 끝낸 뒤 듣는 쪽에 알린다. 듣는 쪽이 던져도 줄·보내는 중 수는 남지 않는다(AC-10039.14)
        counted(next.hello()).then(
          (hello) => {
            if (closed || conn !== next) return
            resting = false
            waking = false
            if (hello.state === 'ready') for (const item of queue.splice(0)) item.go(next)
            else failQueue(DISCONNECTED)
            quietly(() => deliver(next.state()))
            quietly(() => deps.onWoke?.({ hello }))
          },
          (e: unknown) => {
            if (closed || conn !== next) return
            resting = false
            waking = false
            const code = codeOf(e)
            failQueue(code)
            quietly(() => deliver(next.state()))
            quietly(() => deps.onWoke?.({ code }))
          },
        )
      })
  }

  // 보내는 중으로 센다(답·끝·오류 전). 보낸 때·끝난 때가 마지막 일 시각이다(AC-10039.7)
  function counted<T>(work: Promise<T>): Promise<T> {
    pending += 1
    touch()
    const done = () => {
      pending -= 1
      touch()
    }
    work.then(done, done)
    return work
  }

  /** 지금 연결로 보낸다. 쉬는 중이면 줄에 넣고 깬다 */
  const request = <T,>(run: (bridge: Bridge) => Promise<T>): Promise<T> => {
    if (!resting) return counted(run(conn))
    const work = new Promise<T>((resolve, reject) => {
      queue.push({ go: (bridge) => void run(bridge).then(resolve, reject), fail: (code) => reject(new BridgeError(code)) })
    })
    counted(work).catch(() => undefined)
    startWake()
    return work
  }

  if (port) {
    const toWorker = port
    // Worker → 통로: {type: 'send', ticket, cmd, payload} → 통로 → Worker: {type: 'sent', ticket, ok, …}
    toWorker.onmessage = (event: MessageEvent) => {
      const m: unknown = event.data
      if (!isRecord(m) || m.type !== 'send' || !isTicket(m.ticket)) return
      const ticket = m.ticket
      // cmd·payload는 bridge.send가 검사한다(store.save·bit.input, 글자만. 아니면 E-BRIDGE-REJECTED). 쉬는 중이면 깨어 같은 포트로 답한다
      request((bridge) => bridge.send(m.cmd as PatientSendCommand, m.payload as string)).then(
        (r) =>
          toWorker.postMessage(
            'id' in r ? { type: 'sent', ticket, ok: true, id: r.id, count: r.count } : { type: 'sent', ticket, ok: true },
          ),
        (e: unknown) => toWorker.postMessage({ type: 'sent', ticket, ok: false, code: codeOf(e) }),
      )
    }
  }

  return {
    state: () => (resting ? shown : conn.state()),
    onState(fn) {
      stateFns.add(fn)
      return () => void stateFns.delete(fn)
    },
    onProgress(fn) {
      progressFns.add(fn)
      return () => void progressFns.delete(fn)
    },
    hello: () => request((bridge) => bridge.hello()),
    call: (cmd, args) => request((bridge) => bridge.call(cmd, args)),
    stream: (cmd, args) => request((bridge) => bridge.stream(cmd, args)),
    close() {
      closed = true
      resting = false
      waking = false
      conn.close()
      port?.close()
      failQueue(DISCONNECTED)
      deliver(conn.state())
    },
    park() {
      if (resting || closed) return
      shown = conn.state()
      resting = true
      waking = false
      conn.close()
    },
    parked: () => resting,
    wake: startWake,
    activity: () => ({ pending, lastAt }),
  }
}
