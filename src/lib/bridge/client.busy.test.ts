import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BridgeState, ChromeRuntimeLike, ChunkSink, PortLike } from '@/types/bridge'
import { BUSY_RETRY_MS } from './busyRetry'
import { connectBridge } from './client'
import { BridgeError } from './protocol'
import { LATEST_HELPER } from './versions'
import { connectScreenBridge } from './workerSink'

// 붙자마자 받은 '다른 창'(E-BRIDGE-BUSY)은 잠깐 쉬고 다시 붙어 본다 (specs/bridge-busy REQ-16101).
// 도우미 · 확장은 하던 명령을 마쳐야 앞 연결 자리를 놓아서, 앞 연결을 닫자마자 붙으면 다른 창이 없어도 바쁨이 온다

class FakePort implements PortLike {
  sent: Record<string, unknown>[] = []
  disconnected = false
  private messageFns: ((m: unknown) => void)[] = []
  private disconnectFns: (() => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  onDisconnect = { addListener: (fn: () => void) => void this.disconnectFns.push(fn) }
  postMessage(m: unknown) {
    if (this.disconnected) throw new Error('Attempting to use a disconnected port object')
    this.sent.push(m as Record<string, unknown>)
  }
  disconnect() {
    this.disconnected = true
  }
  reply(m: unknown) {
    for (const fn of this.messageFns) fn(m)
  }
  fireDisconnect() {
    this.disconnected = true
    for (const fn of this.disconnectFns) fn()
  }
}

function fakeRuntime(opts: { throwAfter?: number } = {}) {
  const ports: FakePort[] = []
  const runtime: ChromeRuntimeLike = {
    lastError: undefined,
    connect() {
      if (opts.throwAfter !== undefined && ports.length >= opts.throwAfter) throw new Error('Invalid extension id')
      const port = new FakePort()
      ports.push(port)
      return port
    },
  }
  return { runtime, ports }
}

class FakeSocket {
  static made: FakeSocket[] = []
  sent: string[] = []
  closed = false
  private isOpen = false
  onopen: ((event: unknown) => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onclose: ((event: unknown) => void) | null = null
  constructor() {
    FakeSocket.made.push(this)
  }
  send(text: unknown) {
    if (!this.isOpen) throw new Error('InvalidStateError: Still in CONNECTING state.')
    this.sent.push(text as string)
  }
  close() {
    this.closed = true
  }
  open() {
    this.isOpen = true
    this.onopen?.({})
  }
  fail() {
    this.onerror?.({})
    this.onclose?.({ code: 1006 })
  }
  reply(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) })
  }
  drop() {
    this.isOpen = false
    this.onclose?.({ code: 1013 })
  }
  sentJson() {
    return this.sent.map((s) => JSON.parse(s) as Record<string, unknown>)
  }
}

const sink: ChunkSink = { chunk: () => {}, end: () => {}, abort: () => {} }
const BUSY = { v: 1, id: '', type: 'error', code: 'E-BRIDGE-BUSY' }
const EXT_HELLO = { helperVersion: LATEST_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const DIRECT_HELLO = { helperVersion: LATEST_HELPER, protocol: 1, link: 'direct' }

function setupExt(opts: { throwAfter?: number } = {}) {
  const fake = fakeRuntime(opts)
  let n = 0
  const bridge = connectBridge({ runtime: fake.runtime, sink, newId: () => `req-${++n}` })
  const states: BridgeState[] = []
  bridge.onState((s) => states.push(s))
  return { ...fake, bridge, states, last: () => fake.ports[fake.ports.length - 1] }
}

function setupDirect() {
  FakeSocket.made = []
  vi.stubGlobal('WebSocket', FakeSocket)
  let n = 0
  const bridge = connectBridge({ runtime: undefined, sink, newId: () => `req-${++n}`, direct: 'granted' })
  const states: BridgeState[] = []
  bridge.onState((s) => states.push(s))
  return { bridge, states, socket: () => FakeSocket.made[FakeSocket.made.length - 1] }
}

/** 약속이 이미 끝났나(끝났으면 그 값, 아니면 'pending') */
async function peek<T>(p: Promise<T>): Promise<T | 'pending' | { rejected: string }> {
  const tag = Symbol('pending')
  const out = await Promise.race([
    p.then(
      (v) => v,
      (e: unknown) => ({ rejected: e instanceof BridgeError ? e.code : String(e) }),
    ),
    Promise.resolve(tag),
  ])
  return out === tag ? 'pending' : (out as T | { rejected: string })
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('AC-16101.1 붙자마자 받은 바쁨은 쉬고 같은 길로 다시 붙는다', () => {
  it('AC-16101.1 다시 붙기 차례는 300 · 700 · 1000 · 1000 · 2000 · 2000 · 2000 · 3000ms(모두 12초)다', () => {
    expect([...BUSY_RETRY_MS]).toEqual([300, 700, 1000, 1000, 2000, 2000, 2000, 3000])
    expect(BUSY_RETRY_MS.reduce((a, b) => a + b, 0)).toBe(12_000)
  })

  it('AC-16101.1 확장 길: 바쁨이면 connecting 그대로 · hello는 기다리고, 그 포트를 닫고 300ms 뒤 새 포트로 같은 hello를 다시 보낸다', async () => {
    const t = setupExt()
    const hello = t.bridge.hello()
    t.ports[0].reply(BUSY)
    expect(t.bridge.state()).toBe('connecting')
    expect(t.states).toEqual([])
    expect(await peek(hello)).toBe('pending')
    expect(t.ports[0].disconnected).toBe(true)
    // 확장이 뒤이어 그 포트를 끊어도(늦은 알림) 상태는 그대로다
    t.ports[0].fireDisconnect()
    expect(t.bridge.state()).toBe('connecting')

    await vi.advanceTimersByTimeAsync(299)
    expect(t.ports).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(t.ports).toHaveLength(2)
    expect(t.ports[1].sent).toEqual([{ v: 1, id: 'req-1', cmd: 'hello', args: {} }])
  })

  it('AC-16101.1 닫은 관에서 늦게 온 답(hello 결과)은 버린다: connecting 그대로이고 hello는 새 관의 답으로 끝난다', async () => {
    const t = setupExt()
    const hello = t.bridge.hello()
    t.ports[0].reply(BUSY)
    t.ports[0].reply({ v: 1, id: 'req-1', type: 'result', data: EXT_HELLO })
    expect(t.bridge.state()).toBe('connecting')
    expect(await peek(hello)).toBe('pending')
    await vi.advanceTimersByTimeAsync(300)
    t.ports[1].reply({ v: 1, id: 'req-1', type: 'result', data: { ...EXT_HELLO, extensionVersion: '0.2.0' } })
    await expect(hello).resolves.toMatchObject({ state: 'ready', extensionVersion: '0.2.0' })
  })

  it('AC-16101.1 바로 잇기: 창구가 바쁨을 주고 닫아도 connecting이고, 300ms 뒤 새 웹소켓이 열리면 같은 hello를 보낸다', async () => {
    const t = setupDirect()
    const hello = t.bridge.hello()
    t.socket().open()
    t.socket().reply(BUSY)
    t.socket().drop()
    expect(t.bridge.state()).toBe('connecting')
    expect(await peek(hello)).toBe('pending')
    expect(FakeSocket.made[0].closed).toBe(true)

    await vi.advanceTimersByTimeAsync(300)
    expect(FakeSocket.made).toHaveLength(2)
    t.socket().open()
    expect(t.socket().sentJson()).toEqual([{ v: 1, id: 'req-1', cmd: 'hello', args: {} }])
  })
})

describe('AC-16101.2 다시 붙은 관에서 hello 답이 오면 지금처럼 ready', () => {
  it('AC-16101.2 확장 길: 두 번 바쁜 뒤 세 번째 포트에서 답하면 ready, hello도 ready로 끝난다', async () => {
    const t = setupExt()
    const hello = t.bridge.hello()
    t.ports[0].reply(BUSY)
    await vi.advanceTimersByTimeAsync(300)
    t.ports[1].reply(BUSY)
    await vi.advanceTimersByTimeAsync(700)
    expect(t.ports).toHaveLength(3)
    t.ports[2].reply({ v: 1, id: 'req-1', type: 'result', data: EXT_HELLO })
    await expect(hello).resolves.toMatchObject({ state: 'ready', helperVersion: LATEST_HELPER })
    expect(t.bridge.state()).toBe('ready')
    expect(t.states).toEqual(['ready'])
  })

  it('AC-16101.2 바로 잇기: 다시 붙은 창구가 답하면 ready이고 그 뒤 명령은 새 관으로 간다', async () => {
    const t = setupDirect()
    const hello = t.bridge.hello()
    t.socket().open()
    t.socket().reply(BUSY)
    t.socket().drop()
    await vi.advanceTimersByTimeAsync(300)
    t.socket().open()
    t.socket().reply({ v: 1, id: 'req-1', type: 'result', data: DIRECT_HELLO })
    await expect(hello).resolves.toMatchObject({ state: 'ready', link: 'direct' })
    void t.bridge.call('bit.check', {}).catch(() => {})
    expect(t.socket().sentJson().map((m) => m.cmd)).toEqual(['hello', 'bit.check'])
    expect(FakeSocket.made[0].sent).toEqual([JSON.stringify({ v: 1, id: 'req-1', cmd: 'hello', args: {} })])
  })
})

describe('AC-16101.3 차례를 다 써도 바쁘면 지금처럼 busy', () => {
  it('AC-16101.3 아홉 번 모두 바쁨이면 12초 뒤 busy, hello는 {state: busy}, 그 뒤 명령은 E-BRIDGE-BUSY', async () => {
    const t = setupExt()
    const hello = t.bridge.hello()
    for (let i = 0; i < BUSY_RETRY_MS.length; i++) {
      t.last().reply(BUSY)
      expect(t.bridge.state()).toBe('connecting')
      await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS[i])
    }
    expect(t.ports).toHaveLength(BUSY_RETRY_MS.length + 1)
    expect(await peek(hello)).toBe('pending')
    t.last().reply(BUSY)
    await expect(hello).resolves.toEqual({ state: 'busy', helperUpdateAvailable: false })
    expect(t.bridge.state()).toBe('busy')
    expect(t.states).toEqual(['busy'])
    await expect(t.bridge.call('bit.check', {})).rejects.toMatchObject({ code: 'E-BRIDGE-BUSY' })
    // 더 붙지 않는다
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.ports).toHaveLength(BUSY_RETRY_MS.length + 1)
  })

  it('AC-16101.3 붙은 뒤(ready)에 온 바쁨은 다시 붙지 않고 곧바로 busy다(지금 그대로)', async () => {
    const t = setupExt()
    const hello = t.bridge.hello()
    t.ports[0].reply({ v: 1, id: 'req-1', type: 'result', data: EXT_HELLO })
    await hello
    t.ports[0].reply(BUSY)
    expect(t.bridge.state()).toBe('busy')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.ports).toHaveLength(1)
  })
})

describe('AC-16101.4 기다리는 중 close() · hello', () => {
  it('AC-16101.4 기다리는 중 close()면 새 관을 붙이지 않고 hello는 E-BRIDGE-DISCONNECTED, 상태는 disconnected', async () => {
    const t = setupExt()
    const hello = t.bridge.hello()
    t.ports[0].reply(BUSY)
    t.bridge.close()
    await expect(hello).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
    expect(t.bridge.state()).toBe('disconnected')
    await vi.advanceTimersByTimeAsync(60_000)
    expect(t.ports).toHaveLength(1)
  })

  it('AC-16101.4 바로 잇기도 기다리는 중 close()면 새 웹소켓을 열지 않는다', async () => {
    const t = setupDirect()
    const hello = t.bridge.hello()
    t.socket().open()
    t.socket().reply(BUSY)
    t.bridge.close()
    await expect(hello).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(FakeSocket.made).toHaveLength(1)
  })

  it('AC-16101.4 기다리는 중에 부른 hello도 새 관이 붙으면 함께 보내고 같은 답으로 끝난다', async () => {
    const t = setupExt()
    const first = t.bridge.hello()
    t.ports[0].reply(BUSY)
    const second = t.bridge.hello()
    expect(await peek(second)).toBe('pending')
    await vi.advanceTimersByTimeAsync(300)
    expect(t.ports[1].sent.map((m) => m.id)).toEqual(['req-1', 'req-2'])
    t.ports[1].reply({ v: 1, id: 'req-1', type: 'result', data: EXT_HELLO })
    t.ports[1].reply({ v: 1, id: 'req-2', type: 'result', data: EXT_HELLO })
    await expect(first).resolves.toMatchObject({ state: 'ready' })
    await expect(second).resolves.toMatchObject({ state: 'ready' })
  })
})

describe('AC-16102.1·AC-16102.2 뒤에서 도는 일(retryBusy: false)은 다시 붙지 않는다', () => {
  it('AC-16102.1 확장 길: retryBusy false면 첫 바쁨에 곧바로 busy이고 hello도 busy, 더 붙지 않는다', async () => {
    const fake = fakeRuntime()
    const bridge = connectBridge({ runtime: fake.runtime, sink, newId: () => 'req-1', retryBusy: false })
    const hello = bridge.hello()
    fake.ports[0].reply(BUSY)
    expect(bridge.state()).toBe('busy')
    await expect(hello).resolves.toEqual({ state: 'busy', helperUpdateAvailable: false })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fake.ports).toHaveLength(1)
  })

  it('AC-16102.1 바로 잇기: retryBusy false면 창구의 첫 바쁨에 곧바로 busy이고 새 웹소켓을 열지 않는다', async () => {
    FakeSocket.made = []
    vi.stubGlobal('WebSocket', FakeSocket)
    const bridge = connectBridge({ runtime: undefined, sink, newId: () => 'req-1', direct: 'granted', retryBusy: false })
    const hello = bridge.hello()
    FakeSocket.made[0].open()
    FakeSocket.made[0].reply(BUSY)
    FakeSocket.made[0].drop()
    await expect(hello).resolves.toEqual({ state: 'busy', helperUpdateAvailable: false })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(FakeSocket.made).toHaveLength(1)
  })

  it('AC-16102.2 connectScreenBridge도 retryBusy false를 connectBridge까지 넘긴다(안 주면 다시 붙는다)', async () => {
    const quiet = fakeRuntime()
    const screen = connectScreenBridge({ runtime: quiet.runtime, retryBusy: false })
    const hello = screen.hello()
    quiet.ports[0].reply(BUSY)
    await expect(hello).resolves.toMatchObject({ state: 'busy' })
    expect(quiet.ports).toHaveLength(1)

    const retrying = fakeRuntime()
    const again = connectScreenBridge({ runtime: retrying.runtime })
    void again.hello()
    retrying.ports[0].reply(BUSY)
    expect(again.state()).toBe('connecting')
    await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS[0])
    expect(retrying.ports).toHaveLength(2)
    again.close()
  })
})

describe('AC-16101.5 다시 붙기가 안 되면 지금 규칙대로', () => {
  it('AC-16101.5 확장 연결이 다시 붙을 때 던지면 busy로 끝낸다', async () => {
    const t = setupExt({ throwAfter: 1 })
    const hello = t.bridge.hello()
    t.ports[0].reply(BUSY)
    await vi.advanceTimersByTimeAsync(300)
    await expect(hello).resolves.toEqual({ state: 'busy', helperUpdateAvailable: false })
    expect(t.bridge.state()).toBe('busy')
  })

  it('AC-16101.5 바로 잇기: 다시 연 웹소켓이 열리지 못하면 no-helper, hello도 no-helper', async () => {
    const t = setupDirect()
    const hello = t.bridge.hello()
    t.socket().open()
    t.socket().reply(BUSY)
    await vi.advanceTimersByTimeAsync(300)
    t.socket().fail()
    await expect(hello).resolves.toEqual({ state: 'no-helper', helperUpdateAvailable: false })
    expect(t.bridge.state()).toBe('no-helper')
  })
})
