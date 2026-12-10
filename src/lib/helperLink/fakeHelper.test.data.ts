// 시험용 가짜 도우미 창구(바로 잇기, spec helper-direct)와 가짜 크롬 허용 상태. 진짜 127.0.0.1에 붙지 않는다.
// - installFakeHelper: 전역 WebSocket 자리에 FakeHelperSocket을 넣는다(vi.stubGlobal). 웹이 보낸 봉투를 모으고, 답은 시험이 준 함수가 만든다.
//   열기는 open(열림) · fail(도우미 없음 — 열리기 전 error·close) · hold(크롬이 묻는 중 — 열리지도 실패하지도 않음) 중 하나다.
// - fakeLoopback: navigator.permissions.query를 가짜로 둔다('loopback-network' · 'local-network-access'). 'unsupported'면 그 이름을 모르는 크롬처럼 던진다.
// 답·판 번호는 모두 지어낸 값이다
import { vi } from 'vitest'

export type HelperEnvelope = { v: number; id: string; cmd: string; args: Record<string, unknown> }
/** 봉투 하나에 대한 답들(v·id는 붙여 준다) 또는 답하지 않음 */
export type HelperReplies = Record<string, unknown>[] | 'hold'
export type HelperScript = {
  connect?: 'open' | 'fail' | 'hold'
  answer?: (envelope: HelperEnvelope) => HelperReplies
}

/** 창구 모드 도우미의 hello 답(정확히 세 칸) */
export const DIRECT_HELLO = { helperVersion: '0.19.0', protocol: 1, link: 'direct' }

export class FakeHelperSocket {
  static made: FakeHelperSocket[] = []
  static script: HelperScript = {}
  readonly url: string
  sent: HelperEnvelope[] = []
  phase: 'connecting' | 'open' | 'closed' = 'connecting'
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  onclose: (() => void) | null = null

  constructor(url: string) {
    this.url = url
    FakeHelperSocket.made.push(this)
    const how = FakeHelperSocket.script.connect ?? 'open'
    if (how === 'open') setTimeout(() => this.open(), 0)
    else if (how === 'fail') setTimeout(() => this.fail(), 0)
  }

  /** 크롬이 허용해 열렸다 */
  open() {
    if (this.phase !== 'connecting') return
    this.phase = 'open'
    this.onopen?.()
  }

  /** 열리기 전에 끝났다(도우미 없음·크롬이 막음) */
  fail() {
    if (this.phase !== 'connecting') return
    this.phase = 'closed'
    this.onerror?.()
    this.onclose?.()
  }

  /** 열린 뒤 끊겼다 */
  drop() {
    if (this.phase === 'closed') return
    this.phase = 'closed'
    this.onclose?.()
  }

  send(text: string) {
    if (this.phase !== 'open') throw new Error('가짜: 열리지 않은 창구')
    const envelope = JSON.parse(text) as HelperEnvelope
    this.sent.push(envelope)
    const replies = (FakeHelperSocket.script.answer ?? (() => 'hold'))(envelope)
    if (replies === 'hold') return
    for (const reply of replies) setTimeout(() => this.reply({ v: 1, id: envelope.id, ...reply }), 0)
  }

  reply(message: unknown) {
    if (this.phase === 'open') this.onmessage?.({ data: JSON.stringify(message) })
  }

  close() {
    this.phase = 'closed'
  }
}

/** 가짜 창구를 전역 WebSocket 자리에 넣는다. 시험 뒤 vi.unstubAllGlobals()로 뗀다 */
export function installFakeHelper(script: HelperScript = {}) {
  FakeHelperSocket.made = []
  FakeHelperSocket.script = script
  vi.stubGlobal('WebSocket', FakeHelperSocket)
  return {
    sockets: FakeHelperSocket.made,
    last: () => FakeHelperSocket.made[FakeHelperSocket.made.length - 1],
    /** 모든 창구에 보낸 명령 이름(차례대로) */
    cmds: () => FakeHelperSocket.made.flatMap((s) => s.sent.map((e) => e.cmd)),
    /** 다음에 열 창구의 답을 바꾼다 */
    script(next: HelperScript) {
      FakeHelperSocket.script = next
    },
  }
}

/** 명령 이름 → 답들. 표에 없는 명령은 답하지 않는다 */
export function answerBy(table: Record<string, HelperReplies | ((envelope: HelperEnvelope) => HelperReplies)>) {
  return (envelope: HelperEnvelope): HelperReplies => {
    const entry = table[envelope.cmd]
    if (entry === undefined) return 'hold'
    return typeof entry === 'function' ? entry(envelope) : entry
  }
}

export type LoopbackState = 'granted' | 'prompt' | 'denied' | 'unsupported'
export const LOOPBACK_NAMES = ['loopback-network', 'local-network-access'] as const

/**
 * navigator.permissions를 가짜로 둔다. state는 'loopback-network' 이름의 답이고, local은 'local-network-access'의 답이다(없으면 state와 같음).
 * 'unsupported'면 그 이름을 모르는 크롬처럼 TypeError로 거절한다. set으로 나중에 바꾼다. restore로 뗀다
 */
export function fakeLoopback(state: LoopbackState, local?: LoopbackState) {
  const box = { loopback: state, local: local ?? state }
  const query = vi.fn(async (descriptor: { name: string }) => {
    const value = descriptor.name === 'loopback-network' ? box.loopback : descriptor.name === 'local-network-access' ? box.local : 'unsupported'
    if (value === 'unsupported') throw new TypeError(`가짜: 모르는 권한 이름 ${descriptor.name}`)
    return { state: value, name: descriptor.name }
  })
  const request = vi.fn()
  Object.defineProperty(globalThis.navigator, 'permissions', { configurable: true, value: { query, request } })
  return {
    query,
    request,
    set(next: LoopbackState, nextLocal?: LoopbackState) {
      box.loopback = next
      box.local = nextLocal ?? next
    },
    restore() {
      Reflect.deleteProperty(globalThis.navigator, 'permissions')
    },
  }
}
