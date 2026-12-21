// 통로 코드(design.md 5절·6-1, REQ-004) [환자 자료 구역]. 관(transport)은 둘 중 하나다(spec helper-direct design.md 5절):
//   - 확장 길: 크롬에 우리 확장이 있으면(chrome.runtime) EXTENSION_ID로만 확장에 말한다(AC-10804.1). 받은 봉투는 크롬이 넘긴 값 그대로다.
//   - 바로 잇기: 확장이 없고 허용되면 helperUrl.ts의 HELPER_URL 하나로 이 PC 도우미 창구에 웹소켓을 연다(AC-10804.2). 받은 글 메시지는
//     봉투만 JSON.parse로 열고(조각의 data 글자는 풀지 않는다) 보낼 때는 JSON.stringify(봉투). 열지 말지는 DirectOptions가 정한다.
// 두 관은 같은 처리(조각 순서 검사·sink·hello 검사·끊김)를 쓴다. 환자 자료 조각은 풀지 않고 바로 sink(Worker 전용 포트)로 넘긴다.
// 부른 쪽에는 상태·숫자·검사한 답·{id, count}·오류 번호만 간다.
// lib/bridge 밖에서는 이 파일을 import할 수 없다(ESLint). 화면은 workerSink.ts의 connectScreenBridge를 쓴다
import type {
  ArgsOf,
  Bridge,
  BridgeState,
  CallCommand,
  ChromeRuntimeLike,
  ChunkSink,
  CommandName,
  DirectOptions,
  HelloResult,
  PatientCommand,
  PatientSendCommand,
  Progress,
  ResultOf,
  SendResult,
  StreamResult,
} from '@/types/bridge'
import { BUSY_RETRY_MS } from './busyRetry'
import { EXTENSION_ID } from './extensionId'
import { checkVersions, compareVersions } from './handshake'
import { HELPER_URL } from './helperUrl'
import {
  BridgeError,
  checkHello,
  checkResult,
  isPatientCommand,
  isRecord,
  isSaved,
  isSendCommand,
  isSmallCommand,
  PROTOCOL,
  readReply,
} from './protocol'
import { QTY_HELPER, WEB_VERSIONS } from './versions'

const BAD_REPLY = 'E-BRIDGE-BAD-REPLY'
const DISCONNECTED = 'E-BRIDGE-DISCONNECTED'
const REJECTED = 'E-BRIDGE-REJECTED'
const BUSY = 'E-BRIDGE-BUSY'
const HELPER_MISSING = 'E-HELPER-MISSING'

/** 답 모양: hello / 숫자·상태 result / 조각(chunk … end) / store.save result */
type Kind = 'hello' | 'small' | 'stream' | 'save'

type Pending = {
  cmd: CommandName
  kind: Kind
  /** 다음에 올 조각 번호(0부터). end의 count와 맞춰 본다 */
  next: number
  resolve(value: unknown): void
  reject(error: BridgeError): void
}

/** ready가 아닐 때 명령을 거절하는 번호 */
const STATE_CODE: Record<Exclude<BridgeState, 'ready'>, string> = {
  connecting: REJECTED, // hello로 버전을 맞추기 전
  asking: REJECTED, // 크롬이 허용을 묻는 중(연결 중과 같다)
  'no-extension': 'E-EXT-MISSING',
  'no-helper': HELPER_MISSING,
  'not-allowed': HELPER_MISSING, // 크롬에서 막혀 도우미에 닿지 못한다(도우미 없음과 같다)
  busy: BUSY,
  'update-helper': 'E-HELPER-OLD',
  'update-extension': 'E-EXT-OLD',
  disconnected: DISCONNECTED,
}

/** 관 없이(또는 관이 끝나며) 정해진 상태: hello는 이 상태로 답한다 */
const SETTLED: ReadonlySet<BridgeState> = new Set<BridgeState>(['no-extension', 'no-helper', 'not-allowed', 'busy'])

const helloState = (state: BridgeState): HelloResult => ({ state, helperUpdateAvailable: false })
const rejected = (code: string) => Promise.reject(new BridgeError(code))

/**
 * 총투여량(spec inv-bit-out AC-17702.1): 마지막 hello의 도우미 판이 QTY_HELPER 이상이면 revenue.days args에 qty: true를 더한 새 객체.
 * 낮거나 모르면(hello 전 · 읽을 수 없는 판) 받은 args 그대로 — 옛 도우미는 qty를 모르는 칸으로 거절한다. 부른 쪽 객체는 고치지 않는다
 */
function withQty(cmd: CallCommand, args: Record<string, unknown>, helperVersion: string | null): Record<string, unknown> {
  if (cmd !== 'revenue.days' || helperVersion === null || compareVersions(helperVersion, QTY_HELPER) < 0) return args
  return { ...args, qty: true }
}

/** 웹 → 도우미 봉투 */
type Envelope = { v: number; id: string; cmd: CommandName; args: Record<string, unknown> }

/** 관 하나(확장 포트 또는 도우미 웹소켓). 받은 것·열림·끊김은 Ends로만 알린다 */
type Link = {
  kind: 'extension' | 'direct'
  /** 봉투 하나를 보낸다. 이미 끊긴 관이면 던질 수 있다 */
  post(envelope: Envelope): void
  /** 이쪽에서 끊는다(그 뒤 끊김 알림은 버린다) */
  close(): void
}
/** 관 → 통로: 받은 봉투 · 열림(웹소켓만) · 끊김(그때 상태와 기다리던 요청을 끝낼 번호) */
type Ends = {
  message(msg: unknown): void
  opened(): void
  ended(next: BridgeState, code: string): void
}

/** 확장 길(지금 길): EXTENSION_ID로 연 크롬 포트. 한 번도 못 듣고 곧바로 끊기면(lastError) 확장 없음 */
function extensionLink(runtime: ChromeRuntimeLike, ends: Ends): Link {
  const port = runtime.connect(EXTENSION_ID)
  /** 확장에서 메시지를 한 번이라도 받았나(곧바로 끊김 = 확장 없음을 가린다) */
  let heard = false
  port.onMessage.addListener((m) => {
    heard = true
    ends.message(m)
  })
  port.onDisconnect.addListener(() => {
    // 크롬은 끊김 까닭을 lastError에 둔다. 읽어 두어야 '확인하지 않은 오류'로 남지 않는다
    const lastError = runtime.lastError
    ends.ended(lastError && !heard ? 'no-extension' : 'disconnected', DISCONNECTED)
  })
  return { kind: 'extension', post: (envelope) => port.postMessage(envelope), close: () => port.disconnect() }
}

/**
 * 바로 잇기(AC-10804.2~.4): HELPER_URL 하나로 연 도우미 창구 웹소켓. 열리기 전에 보낸 봉투는 열리면 차례대로 보낸다.
 * 열리기 전 끝(error·close) = 도우미 없음(no-helper), 열린 뒤 끝 = 끊김(disconnected). 기다리던 요청은 둘 다 E-HELPER-MISSING
 */
function directLink(ends: Ends): Link {
  const socket = new WebSocket(HELPER_URL)
  let open = false
  /** 끝났다(끊김을 알렸거나 이쪽에서 닫음). error 다음 close가 와도 한 번만 알린다 */
  let over = false
  const waiting: string[] = []
  const end = () => {
    if (over) return
    over = true
    ends.ended(open ? 'disconnected' : 'no-helper', HELPER_MISSING)
  }
  socket.onopen = () => {
    if (over) return
    open = true
    for (const text of waiting.splice(0)) socket.send(text)
    ends.opened()
  }
  socket.onmessage = (event) => {
    // 창구는 봉투 하나를 글 메시지 하나로 보낸다. 글이 아니거나 JSON이 아니면 버린다(확장 길의 모양 아닌 메시지와 같다)
    if (over || typeof event.data !== 'string') return
    let msg: unknown
    try {
      msg = JSON.parse(event.data)
    } catch {
      return
    }
    ends.message(msg)
  }
  socket.onerror = end
  socket.onclose = end
  return {
    kind: 'direct',
    post(envelope) {
      const text = JSON.stringify(envelope)
      if (open) socket.send(text)
      else waiting.push(text)
    },
    close() {
      over = true
      socket.close()
    },
  }
}

/**
 * 확장이 없을 때 처음 상태(AC-10804.5·.6). connecting·asking이면 웹소켓을 연다.
 * direct를 말하지 않은 화면(아직 바로 잇기를 잇지 않은 곳)은 열지 않고 지금처럼 no-extension이다
 */
function directStart({ direct, allowPrompt }: DirectOptions): BridgeState {
  switch (direct) {
    case undefined:
      return 'no-extension'
    case 'denied':
      return 'not-allowed'
    case 'prompt':
      // 뒤에서 도는 화면은 크롬 묻는 창을 띄우지 않는다. 비트 PC 연결 화면만 열어 크롬이 묻게 한다
      return allowPrompt === true ? 'asking' : 'no-helper'
    default:
      // granted · unknown(크롬이 허용 이름을 모른다 = 옛 크롬, 묻지 않고 열린다)
      return 'connecting'
  }
}

export function connectBridge(
  deps: {
    runtime: ChromeRuntimeLike | undefined
    sink: ChunkSink
    newId?: () => string
    /** 붙자마자 받은 '다른 창'을 다시 붙어 보나(기본 참, AC-16101.1). 뒤에서 도는 일은 거짓 — 지금처럼 곧바로 busy(AC-16102.1) */
    retryBusy?: boolean
  } & DirectOptions,
): Bridge {
  const { runtime, sink } = deps
  const newId = deps.newId ?? (() => crypto.randomUUID())
  const pending = new Map<string, Pending>()
  const stateFns = new Set<(s: BridgeState) => void>()
  const progressFns = new Set<(p: Progress) => void>()
  let current: BridgeState = 'connecting'
  let link: Link | null = null
  /** 처음 붙인 길로 새 관을 붙이고 기다리던 hello를 다시 보낸다(AC-16101.1). 관을 붙이지 않은 길이면 null */
  let reopen: (() => void) | null = null
  /** 쓴 다시 붙기 차례 수 */
  let retries = 0
  /** 다시 붙기를 기다리는 중의 시계(그동안 관은 없다) */
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  /** 마지막으로 모양이 맞은 hello의 도우미 판(withQty). 아직 없으면 null */
  let helperVersion: string | null = null

  function setState(next: BridgeState) {
    if (next === current) return
    current = next
    for (const fn of [...stateFns]) fn(next)
  }

  /** 그 요청을 끝낸다. 조각을 받던 요청이면 Worker가 모으던 조각을 버리게 한다 */
  function fail(id: string, req: Pending, code: string) {
    pending.delete(id)
    if (req.kind === 'stream') sink.abort(id, code)
    req.reject(new BridgeError(code))
  }

  /** 연결이 끝났다: 기다리던 요청을 모두 끝낸다. hello는 확장 없음·도우미 없음·다른 창이면 그 상태로 답한다 */
  function finishAll(next: BridgeState, code: string) {
    setState(next)
    for (const [id, req] of [...pending]) {
      if (req.kind === 'hello' && SETTLED.has(next)) {
        pending.delete(id)
        req.resolve(helloState(next))
      } else fail(id, req, code)
    }
  }

  /** 이쪽에서 관을 끊는다 */
  function dropLink(next: BridgeState, code: string) {
    const old = link
    link = null
    old?.close()
    finishAll(next, code)
  }

  /**
   * 다른 창(E-BRIDGE-BUSY)을 받았다. 붙자마자(connecting)면 그 관을 이쪽에서 닫고 차례만큼 쉰 뒤 다시 붙는다(AC-16101.1).
   * 차례를 다 썼거나 붙은 뒤면 지금처럼 busy다(AC-16101.3). 닫은 관의 늦은 끊김 알림은 attach가 버린다
   */
  function onBusy() {
    const again = deps.retryBusy === false ? null : reopen
    if (current !== 'connecting' || again === null || retries >= BUSY_RETRY_MS.length) return finishAll('busy', BUSY)
    const old = link
    link = null
    old?.close()
    retryTimer = setTimeout(() => {
      retryTimer = null
      again()
    }, BUSY_RETRY_MS[retries++])
  }

  /** 기다리던 hello를 새 관에 같은 번호로 다시 보낸다(AC-16101.1·AC-16101.4). 연결 중에는 hello만 기다린다 */
  function resendHellos() {
    for (const [id, req] of [...pending]) {
      if (req.kind !== 'hello') continue
      try {
        link!.post({ v: PROTOCOL, id, cmd: req.cmd, args: {} })
      } catch {
        return dropLink('disconnected', DISCONNECTED)
      }
    }
  }

  /** 관이 끊겼다. 다른 창(E-BRIDGE-BUSY)을 받은 뒤의 끊김이면 busy 그대로 */
  function onEnded(next: BridgeState, code: string) {
    link = null
    if (current === 'busy') finishAll('busy', BUSY)
    else finishAll(next, code)
  }

  function onHelloResult(id: string, req: Pending, data: unknown) {
    const hello = checkHello(data)
    // 그 길의 모양만 받는다: 확장 길은 네 칸, 바로 잇기는 세 칸(AC-10806.2)
    if (!hello || hello.link !== link?.kind) return fail(id, req, BAD_REPLY)
    pending.delete(id)
    helperVersion = hello.helperVersion
    const helper = { version: hello.helperVersion, protocol: hello.protocol }
    // 바로 잇기에는 확장이 없다: 확장 판은 보지 않는다(AC-10806.1)
    const check =
      hello.link === 'direct'
        ? checkVersions({ web: WEB_VERSIONS, link: 'direct', helper })
        : checkVersions({ web: WEB_VERSIONS, extension: { version: hello.extensionVersion, protocol: hello.extensionProtocol }, helper })
    const state: BridgeState = check.status === 'ok' ? 'ready' : check.status
    setState(state)
    const helperUpdateAvailable = check.status === 'ok' && check.helperUpdateAvailable
    const result: HelloResult =
      hello.link === 'direct'
        ? { state, helperVersion: hello.helperVersion, link: 'direct', helperUpdateAvailable }
        : { state, helperVersion: hello.helperVersion, extensionVersion: hello.extensionVersion, helperUpdateAvailable }
    req.resolve(result)
  }

  function onResult(id: string, req: Pending, data: unknown) {
    if (req.kind === 'hello') return onHelloResult(id, req, data)
    const ok = req.kind === 'small' ? checkResult(req.cmd as CallCommand, data) : req.kind === 'save' && isSaved(data)
    // 환자 자료 명령(store.save 말고)에는 result가 오지 않는다(AC-004.6)
    if (!ok) return fail(id, req, BAD_REPLY)
    pending.delete(id)
    req.resolve(data)
  }

  function onError(id: string, req: Pending, code: string) {
    if (code === HELPER_MISSING) setState('no-helper')
    if (req.kind === 'hello' && code === HELPER_MISSING) {
      pending.delete(id)
      req.resolve(helloState('no-helper'))
      return
    }
    fail(id, req, code)
  }

  function onMessage(msg: unknown) {
    if (!isRecord(msg) || typeof msg.id !== 'string') return
    // 확장·창구가 이 연결을 받지 않았다(다른 창이 쓰는 중). id를 모르니 빈 글자로 온다
    if (msg.id === '') {
      if (msg.type === 'error' && msg.code === BUSY) onBusy()
      return
    }
    const id = msg.id
    const req = pending.get(id)
    if (!req) return
    const reply = readReply(msg)
    if (!reply) return fail(id, req, BAD_REPLY)
    switch (reply.type) {
      case 'error':
        return onError(id, req, reply.code)
      case 'result':
        return onResult(id, req, reply.data)
      case 'chunk':
        if (req.kind !== 'stream' || reply.seq !== req.next) return fail(id, req, BAD_REPLY)
        req.next++
        sink.chunk(id, reply.seq, reply.data)
        return
      case 'end':
        if (req.kind !== 'stream' || reply.count !== req.next) return fail(id, req, BAD_REPLY)
        pending.delete(id)
        sink.end(id, reply.count, reply.bytes, reply.sha256)
        req.resolve({ id, count: reply.count })
        return
      case 'progress':
        // 진행 숫자는 bit.input에만 온다(AC-004.10). 칸·범위는 readReply가 검사했다
        if (req.cmd !== 'bit.input') return fail(id, req, BAD_REPLY)
        for (const fn of [...progressFns]) fn({ id, done: reply.done, total: reply.total })
        return
    }
  }

  function request<T>(cmd: CommandName, args: Record<string, unknown>, kind: Kind): Promise<T> {
    // 명령은 hello로 버전을 맞춘 뒤(ready)에만 보낸다. hello는 연결이 살아 있으면 언제든(다시 확인)
    const now = current
    // 다시 붙기를 기다리는 중(관 없음)에도 hello는 받아 두었다가 새 관이 붙으면 보낸다(AC-16101.4)
    const gate = kind === 'hello' ? (link || retryTimer !== null ? null : DISCONNECTED) : now === 'ready' ? null : STATE_CODE[now]
    if (gate) return rejected(gate)
    return new Promise<T>((resolve, reject) => {
      const id = newId()
      pending.set(id, { cmd, kind, next: 0, resolve: resolve as (v: unknown) => void, reject })
      if (!link) return
      try {
        link.post({ v: PROTOCOL, id, cmd, args })
      } catch {
        // 이미 끊긴 관. 크롬은 이때 onDisconnect를 다시 부르지 않는다
        dropLink('disconnected', DISCONNECTED)
      }
    })
  }

  /** 관을 붙인다. 지금 관일 때만 받은 것·열림·끊김을 처리한다(닫은 관의 늦은 알림은 버린다) */
  function attach(open: (ends: Ends) => Link) {
    let mine: Link | null = null
    const live = () => mine !== null && link === mine
    mine = open({
      message: (msg) => {
        if (live()) onMessage(msg)
      },
      opened: () => {
        // 크롬이 묻던 중이면 이제 hello를 기다린다
        if (live() && current === 'asking') setState('connecting')
      },
      ended: (next, code) => {
        if (live()) onEnded(next, code)
      },
    })
    link = mine
  }

  if (runtime && typeof runtime.connect === 'function') {
    // 확장 길: 확장이 있으면 바로 잇기는 하지 않는다(AC-10804.1)
    try {
      attach((ends) => extensionLink(runtime, ends))
    } catch {
      link = null
    }
    if (!link) current = 'no-extension'
    // 다시 붙기(AC-16101.1·AC-16101.5): 같은 EXTENSION_ID로. 이번에는 연결이 던지면 확장 없음이 아니라 바쁨 그대로 끝낸다
    else
      reopen = () => {
        try {
          attach((ends) => extensionLink(runtime, ends))
        } catch {
          link = null
          return finishAll('busy', BUSY)
        }
        resendHellos()
      }
  } else {
    current = directStart(deps)
    if (current === 'connecting' || current === 'asking') {
      try {
        attach(directLink)
      } catch {
        link = null
        current = 'no-helper'
      }
      // 다시 붙기: 같은 HELPER_URL 웹소켓(directLink). 열리지 못하면 지금 규칙대로 no-helper(AC-16101.5)
      if (link)
        reopen = () => {
          try {
            attach(directLink)
          } catch {
            link = null
            return finishAll('no-helper', HELPER_MISSING)
          }
          resendHellos()
        }
    }
  }

  return {
    state: () => current,
    onState(fn) {
      stateFns.add(fn)
      return () => void stateFns.delete(fn)
    },
    onProgress(fn) {
      progressFns.add(fn)
      return () => void progressFns.delete(fn)
    },
    hello() {
      // 관 없이 정해진 상태(확장 없음·도우미 없음·크롬에서 막힘·다른 창)는 그 상태로 답한다
      if (!link && SETTLED.has(current)) return Promise.resolve(helloState(current))
      return request<HelloResult>('hello', {}, 'hello')
    },
    call<C extends CallCommand>(cmd: C, args: ArgsOf<C>) {
      if (!isSmallCommand(cmd) || !isRecord(args)) return rejected(REJECTED)
      return request<ResultOf<C>>(cmd, withQty(cmd, args, helperVersion), 'small')
    },
    stream<C extends PatientCommand>(cmd: C, args: ArgsOf<C>) {
      if (!isPatientCommand(cmd) || !isRecord(args)) return rejected(REJECTED)
      return request<StreamResult>(cmd, args, 'stream')
    },
    send<C extends PatientSendCommand>(cmd: C, payload: string) {
      // payload는 Worker가 만든 JSON 글자. 풀지도 고치지도 않고 args.payload에 그대로 넣는다(AC-004.9)
      if (!isSendCommand(cmd) || typeof payload !== 'string') return rejected(REJECTED)
      return request<SendResult<C>>(cmd, { payload }, cmd === 'store.save' ? 'save' : 'stream')
    },
    close() {
      // 다시 붙기를 기다리는 중이면 거두고 새 관을 붙이지 않는다(AC-16101.4)
      if (retryTimer !== null) {
        clearTimeout(retryTimer)
        retryTimer = null
        finishAll('disconnected', DISCONNECTED)
        return
      }
      if (link) dropLink('disconnected', DISCONNECTED)
    },
  }
}
