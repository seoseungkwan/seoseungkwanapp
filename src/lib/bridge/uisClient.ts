// 의사랑 도우미 통로(spec uis-helper design.md 4절, ADR-096) [환자 자료 구역]. 소켓 하나로 hello → uis.pair를 맞춘 뒤(ready) 명령을 보낸다.
// - 화면(call · saveCodes)이 받는 것은 uisProtocol.ts가 검사한 상태 · 숫자 · 날짜 · 번호뿐이다
// - 환자 자료 답(uis.pull.next · uis.store.load)은 attach한 Worker의 MessageChannel 포트로만 간다. 조각은 풀지 않고 순서만 본다
// - 이어졌던 통로가 끊기면(도우미가 새 판으로 바뀜 등) 스스로 다시 붙는다. Worker 포트는 그대로다. 처음부터 없으면 다시 붙지 않는다
// lib/bridge 밖에서는 이 파일을 import할 수 없다(ESLint). 화면은 uisDoor.ts를 쓴다
import type { DirectPermission } from '@/types/bridge'
import type { UisArgs, UisReplies } from '@/types/uisDoor'
import type { ErpUisCodesFile } from '@/types/uisPull'
import { BUSY_RETRY_MS } from './busyRetry'
import { compareVersions } from './handshake'
import { BridgeError, isRecord, PROTOCOL, readReply } from './protocol'
import { checkUisReply, isUisHello, isUisKey, isUisPaired, isUisSaved, uisReplyKind, type UisCallCommand } from './uisProtocol'
import { UIS_HELPER_URL } from './uisUrl'
import { MIN_UIS_HELPER } from './uisVersions'

/** asking = 크롬이 허용을 묻는 중 · not-allowed = 크롬에서 막음 · old-helper = 판이 낮음 · other-clinic = 다른 병원과 짝 · busy = 다른 창이 씀 */
export type UisDoorState = 'connecting' | 'asking' | 'ready' | 'no-helper' | 'not-allowed' | 'old-helper' | 'other-clinic' | 'busy' | 'disconnected'
export type UisWorkerLike = { postMessage(message: unknown, transfer: Transferable[]): void }
export type UisDoor = {
  state(): UisDoorState
  onState(fn: (state: UisDoorState) => void): () => void
  /** 이어진 도우미의 판. 아직 모르면 null */
  version(): string | null
  call<C extends UisCallCommand>(cmd: C, args: UisArgs[C]): Promise<UisReplies[C]>
  saveCodes(codes: ErpUisCodesFile): Promise<{ saved: true }>
  /** 병원 확인(clinic: null로 연 통로만): 이 PC와 짝인 병원이면 끝나고, 아니면 번호로 거절된다. 통로는 그대로다. 다시 붙으면 다시 불러야 한다 */
  pair(clinic: string): Promise<void>
  /** Worker에 포트를 하나 준다({type:'uis-port'}). 돌려준 함수로 뗀다 */
  attach(worker: UisWorkerLike): () => void
  close(): void
}

const BAD_REPLY = 'E-BRIDGE-BAD-REPLY'
const DISCONNECTED = 'E-BRIDGE-DISCONNECTED'
const REJECTED = 'E-BRIDGE-REJECTED'
const BUSY = 'E-BRIDGE-BUSY'
const HELPER_OLD = 'E-HELPER-OLD'
const OTHER_CLINIC = 'E-UIS-OTHER-CLINIC'
/** 이어졌던 통로가 끊긴 뒤 다시 붙는 차례(다 쓰면 마지막 값으로 계속) */
const AGAIN_MS = [2_000, 5_000, 15_000, 30_000, 60_000] as const
/** 판이 낮으면 창구를 놓고(도우미가 새 판으로 바뀔 수 있게) 이만큼 뒤에 다시 본다 */
const OLD_AGAIN_MS = 60_000
/** 다른 창이 쓰면 이만큼마다 다시 본다 */
const BUSY_AGAIN_MS = 30_000

/** ready가 아닐 때 명령을 거절하는 번호 */
const STATE_CODE: Record<Exclude<UisDoorState, 'ready'>, string> = {
  connecting: REJECTED,
  asking: REJECTED,
  'no-helper': 'E-HELPER-MISSING',
  'not-allowed': 'E-HELPER-MISSING',
  'old-helper': HELPER_OLD,
  'other-clinic': OTHER_CLINIC,
  busy: BUSY,
  disconnected: DISCONNECTED,
}

/** 기다리는 답 하나. chunk가 없으면 조각을 받지 않는 명령이다 */
type Wait = {
  /** 다음에 올 조각 번호 */
  next: number
  /** 답을 받아들였으면 참(모양이 다르면 거짓 → 거절) */
  result?: (data: unknown) => boolean
  chunk?: (seq: number, data: string) => void
  end?: (count: number, bytes: number, sha256: string) => void
  fail: (code: string) => void
}

/** 창구를 여는 단 한 자리(AC-18107.1) */
const dial = () => new WebSocket(UIS_HELPER_URL)
type Socket = ReturnType<typeof dial>

const isTicket = (x: unknown): x is string | number => (typeof x === 'string' && x.length >= 1 && x.length <= 64) || Number.isSafeInteger(x)

function startState(direct: DirectPermission | null, allowPrompt: boolean): UisDoorState {
  if (direct === 'denied') return 'not-allowed'
  if (direct === null || (direct === 'prompt' && !allowPrompt)) return 'no-helper'
  return direct === 'prompt' ? 'asking' : 'connecting'
}

export function connectUis(deps: {
  /**
   * 병원 짝 값(uisDoor.ts uisPairOf). 조용한 쪽은 로그인이 없어 병원을 모르므로 함수를 준다(AC-18118.2):
   * hello 뒤 도우미에서 올리기 열쇠를 받아 넘기면 짝 값(모르면 null)을 준다. 열쇠가 없거나 null이면 other-clinic으로 끝난다.
   * null = 폰을 이어 주는 쪽(spec phone-erp-uis design.md 5절): hello만 하고 ready이고, 로그인을 안 뒤 pair로 병원을 확인한다
   */
  clinic: string | ((key: string) => Promise<string | null>) | null
  /** 크롬 허용 상태. 물을 길이 없는 브라우저면 null(붙지 않는다) */
  direct: DirectPermission | null
  /** 크롬이 허용을 묻게 해도 되나(사용자가 단추를 눌렀을 때만 참, AC-18107.4) */
  allowPrompt: boolean
  newId?: () => string
}): UisDoor {
  const newId = deps.newId ?? (() => crypto.randomUUID())
  const waits = new Map<string, Wait>()
  const stateFns = new Set<(state: UisDoorState) => void>()
  const ports = new Set<MessagePort>()
  /** Worker마다 열어 둔 불러오기. 떼면 도우미에 닫아 ERP 자동 마감이 기다리지 않게 한다(AC-18105.3) */
  const pulls = new Map<MessagePort, string>()
  let current = startState(deps.direct, deps.allowPrompt)
  let version: string | null = null
  let socket: Socket | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let closed = false
  /** 한 번이라도 ready였나(그 뒤 끊김만 스스로 다시 붙는다) */
  let wasReady = false
  let tries = 0
  let busyTries = 0

  function setState(next: UisDoorState) {
    if (next === current) return
    current = next
    for (const fn of [...stateFns]) fn(next)
  }

  function failAll(code: string) {
    const all = [...waits.values()]
    waits.clear()
    for (const wait of all) wait.fail(code)
  }

  function later(ms: number) {
    clearTimeout(timer)
    if (!closed) timer = setTimeout(open, ms)
  }

  /** 이쪽에서 창구를 놓는다 */
  function drop(next: UisDoorState, code: string) {
    const old = socket
    socket = null
    old?.close()
    failAll(code)
    setState(next)
  }

  /** 저쪽이 끊겼다 */
  function lost(wasOpen: boolean) {
    socket = null
    failAll(DISCONNECTED)
    if (!wasReady) return setState(wasOpen ? 'disconnected' : 'no-helper')
    setState('disconnected')
    later(AGAIN_MS[Math.min(tries++, AGAIN_MS.length - 1)])
  }

  /** 다른 창이 쓰는 중: 붙자마자면 비트 통로와 같은 차례로 다시 붙고, 다 쓰면 busy로 두고 가끔 본다 */
  function refused() {
    const again = busyTries < BUSY_RETRY_MS.length
    drop(again ? current : 'busy', BUSY)
    later(again ? BUSY_RETRY_MS[busyTries++] : BUSY_AGAIN_MS)
  }

  function post(cmd: string, args: Record<string, unknown>, wait: Omit<Wait, 'next'>) {
    const id = newId()
    waits.set(id, { ...wait, next: 0 })
    try {
      socket!.send(JSON.stringify({ v: PROTOCOL, id, cmd, args }))
    } catch {
      waits.delete(id)
      wait.fail(DISCONNECTED)
    }
  }

  /** 맞추기 가운데 실패: 끊김 · 다른 창은 그 자리에서 이미 처리했다 */
  function shakeFailed(code: string) {
    if (code === DISCONNECTED || code === BUSY || code === HELPER_OLD) return
    if (code === OTHER_CLINIC) drop('other-clinic', OTHER_CLINIC)
    else drop('disconnected', BAD_REPLY)
  }

  function pair(clinic: string) {
    post('uis.pair', { clinic }, {
      result(data) {
        if (!isUisPaired(data)) return false
        linked()
        return true
      },
      fail: shakeFailed,
    })
  }

  function linked() {
    wasReady = true
    tries = 0
    busyTries = 0
    setState('ready')
  }

  /** 짝 값을 알아 와 짝짓기. 답을 기다리는 사이 통로가 바뀌었으면 그만둔다 */
  function identify() {
    const { clinic } = deps
    if (clinic === null) return linked()
    if (typeof clinic === 'string') return pair(clinic)
    const mine = socket
    post('uis.key', { key: 'read' }, {
      result(data) {
        if (!isUisKey(data)) return false
        void (data.key === '' ? Promise.resolve(null) : clinic(data.key).catch(() => null)).then((found) => {
          if (socket !== mine) return
          if (found === null) drop('other-clinic', OTHER_CLINIC)
          else pair(found)
        })
        return true
      },
      fail: shakeFailed,
    })
  }

  function handshake() {
    post('hello', {}, {
      result(data) {
        if (!isUisHello(data)) return false
        version = data.helperVersion
        if (compareVersions(data.helperVersion, MIN_UIS_HELPER) < 0) {
          drop('old-helper', HELPER_OLD)
          later(OLD_AGAIN_MS)
        } else identify()
        return true
      },
      fail: shakeFailed,
    })
  }

  function receive(text: unknown) {
    if (typeof text !== 'string') return
    let msg: unknown
    try {
      msg = JSON.parse(text)
    } catch {
      return
    }
    if (!isRecord(msg) || typeof msg.id !== 'string') return
    const id = msg.id
    // 이 연결을 받지 않았다(다른 창이 쓰는 중). id를 모르니 빈 글자로 온다
    if (id === '') {
      if (msg.type === 'error' && msg.code === BUSY) refused()
      return
    }
    const wait = waits.get(id)
    if (!wait) return
    const refuse = () => {
      waits.delete(id)
      wait.fail(BAD_REPLY)
    }
    const reply = readReply(msg)
    if (!reply) return refuse()
    switch (reply.type) {
      case 'error':
        waits.delete(id)
        return wait.fail(reply.code)
      case 'result':
        waits.delete(id)
        if (!wait.result?.(reply.data)) wait.fail(BAD_REPLY)
        return
      case 'chunk':
        if (!wait.chunk || reply.seq !== wait.next) return refuse()
        wait.next++
        return wait.chunk(reply.seq, reply.data)
      case 'end':
        if (!wait.end || reply.count !== wait.next) return refuse()
        waits.delete(id)
        return wait.end(reply.count, reply.bytes, reply.sha256)
      default:
        return refuse()
    }
  }

  function open() {
    if (closed) return
    if (current !== 'asking') setState('connecting')
    let mine: Socket
    try {
      mine = dial()
    } catch {
      return lost(false)
    }
    socket = mine
    let opened = false
    let over = false
    const end = () => {
      if (over) return
      over = true
      if (socket === mine) lost(opened)
    }
    mine.onopen = () => {
      if (socket !== mine) return
      opened = true
      setState('connecting')
      handshake()
    }
    mine.onmessage = (event) => {
      if (socket === mine) receive(event.data)
    }
    mine.onerror = end
    mine.onclose = end
  }

  const gate = () => (current === 'ready' ? null : STATE_CODE[current])

  function request<T>(cmd: string, args: Record<string, unknown>, check: (data: unknown) => boolean): Promise<T> {
    const code = gate()
    if (code !== null) return Promise.reject(new BridgeError(code))
    return new Promise<T>((resolve, reject) => {
      post(cmd, args, {
        result(data) {
          if (!check(data)) return false
          resolve(data as T)
          return true
        },
        fail: (why) => reject(new BridgeError(why)),
      })
    })
  }

  /** 주인 없는 불러오기 닫기. 답은 보지 않는다(끊겼으면 도우미가 스스로 닫는다) */
  function closePull(pull: string) {
    if (current === 'ready') post('uis.pull.close', { pull }, { result: () => true, fail: () => {} })
  }

  /** Worker가 포트로 보낸 부탁 하나: {type:'ask', ticket, cmd, args | payload} */
  function fromWorker(port: MessagePort, ask: unknown) {
    if (!isRecord(ask) || ask.type !== 'ask' || !isTicket(ask.ticket)) return
    const { ticket, cmd, args, payload } = ask
    const tell = (message: Record<string, unknown>) => {
      if (ports.has(port)) port.postMessage({ ...message, ticket })
    }
    const fail = (code: string) => tell({ type: 'error', code })
    const kind = uisReplyKind(cmd)
    // 올리기 열쇠는 화면 쪽 일이다. Worker에는 주지 않는다
    if (kind === null || kind === 'handshake' || cmd === 'uis.key' || (kind === 'send' ? typeof payload !== 'string' : !isRecord(args))) return fail(REJECTED)
    const code = gate()
    if (code !== null) return fail(code)
    if (kind === 'stream') {
      return post(cmd as string, args as Record<string, unknown>, {
        chunk: (seq, data) => tell({ type: 'chunk', seq, data }),
        end: (count, bytes, sha256) => tell({ type: 'end', count, bytes, sha256 }),
        fail,
      })
    }
    if (cmd === 'uis.pull.close') pulls.delete(port)
    post(cmd as string, kind === 'send' ? { payload } : (args as Record<string, unknown>), {
      result(data) {
        if (!(kind === 'send' ? isUisSaved(data) : checkUisReply(cmd as UisCallCommand, data))) return false
        if (cmd === 'uis.pull.start') {
          const { pull } = data as { pull: string }
          if (ports.has(port)) pulls.set(port, pull)
          else closePull(pull) // 답이 오기 전에 뗐다
        }
        tell({ type: 'result', data })
        return true
      },
      fail,
    })
  }

  if (current === 'connecting' || current === 'asking') open()

  return {
    state: () => current,
    onState(fn) {
      stateFns.add(fn)
      return () => void stateFns.delete(fn)
    },
    version: () => version,
    call(cmd, args) {
      if (uisReplyKind(cmd) !== 'call' || !isRecord(args)) return Promise.reject(new BridgeError(REJECTED))
      return request(cmd, args, (data) => checkUisReply(cmd, data))
    },
    pair: (clinic) => (deps.clinic === null ? request('uis.pair', { clinic }, isUisPaired).then(() => undefined) : Promise.reject(new BridgeError(REJECTED))),
    saveCodes: (codes) => request('uis.erp.codes.save', { payload: JSON.stringify({ codes }) }, isUisSaved),
    attach(worker) {
      const channel = new MessageChannel()
      const port = channel.port1
      ports.add(port)
      port.onmessage = (event) => fromWorker(port, event.data)
      worker.postMessage({ type: 'uis-port' }, [channel.port2])
      return () => {
        ports.delete(port)
        port.close()
        const pull = pulls.get(port)
        pulls.delete(port)
        if (pull !== undefined) closePull(pull)
      }
    },
    close() {
      if (closed) return
      closed = true
      clearTimeout(timer)
      drop('disconnected', DISCONNECTED)
      for (const port of ports) port.close()
      ports.clear()
      pulls.clear()
    },
  }
}
