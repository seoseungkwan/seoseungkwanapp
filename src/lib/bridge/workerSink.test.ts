import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { Bridge, ChromeRuntimeLike, PortLike } from '@/types/bridge'
import { connectScreenBridge, type ScreenBridge, type WokeResult, type WorkerLike } from './workerSink'

// 확장 쪽 가짜 Port(client.test.ts와 같은 모양)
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
  last() {
    return this.sent[this.sent.length - 1]
  }
}

const SHA = 'b'.repeat(64)
const HELLO_DATA = { helperVersion: '0.3.0', protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const FAKE_NAME = '가상환자01'
const CHUNK_0 = `{"visits":[{"chart":"000123","name":"${FAKE_NAME.slice(0, 3)}`
const CHUNK_1 = `${FAKE_NAME.slice(3)}","memo":"가짜"}]}`
const SAVE_PAYLOAD = `{"month":"2026-10","drafts":{"v1":{"name":"${FAKE_NAME}","memo":"가짜 메모"}}}`
const INPUT_PAYLOAD = `{"items":[{"visitKey":"v1","chart":"000123","name":"${FAKE_NAME}","date":"2026-10-01","memo":"가짜"}]}`

const opened: MessagePort[] = []

afterEach(() => {
  for (const port of opened.splice(0)) port.close()
})

// 가짜 Worker: workerSink가 넘긴 포트를 시험이 쥐고, Worker 쪽에 온 메시지를 모은다
function fakeWorker() {
  const posted: { message: unknown; transfer: Transferable[] }[] = []
  const inbox: Record<string, unknown>[] = []
  let port: MessagePort | undefined
  const worker: WorkerLike = {
    postMessage(message, transfer) {
      posted.push({ message, transfer })
      port = transfer[0] as MessagePort
      opened.push(port)
      port.onmessage = (e: MessageEvent) => void inbox.push(e.data as Record<string, unknown>)
    },
  }
  const toBridge = (m: unknown) => port!.postMessage(m)
  return { worker, posted, inbox, toBridge }
}

function setup(withWorker = true) {
  const ports: FakePort[] = []
  const runtime: ChromeRuntimeLike = {
    connect() {
      const p = new FakePort()
      ports.push(p)
      return p
    },
  }
  const w = fakeWorker()
  let n = 0
  const screen = connectScreenBridge({ runtime, worker: withWorker ? w.worker : undefined, newId: () => `req-${++n}` })
  // 화면 쪽에 온 것은 모두 여기에 모은다(콜백 인자·약속 값·거절 값)
  const seenByScreen: unknown[] = []
  screen.onState((s) => seenByScreen.push(s))
  screen.onProgress((p) => seenByScreen.push(p))
  const track = <T>(p: Promise<T>) =>
    p.then(
      (v) => {
        seenByScreen.push(v)
        return v
      },
      (e: unknown) => {
        seenByScreen.push(e, (e as { code?: unknown }).code, (e as { message?: unknown }).message)
        throw e
      },
    )
  return { screen, port: ports[0], ...w, seenByScreen, track }
}

async function ready(withWorker = true) {
  const t = setup(withWorker)
  const hello = t.track(t.screen.hello())
  t.port.reply({ v: 1, id: 'req-1', type: 'result', data: HELLO_DATA })
  await hello
  return t
}

describe('AC-004.11 화면 입구 connectScreenBridge: 조각·보낼 글자는 Worker 전용 포트로만', () => {
  it('AC-004.11 MessageChannel 포트 하나를 Worker에 한 번 넘긴다({type: bridge-port})', async () => {
    const t = await ready()
    expect(t.posted).toHaveLength(1)
    expect(t.posted[0].message).toEqual({ type: 'bridge-port' })
    expect(t.posted[0].transfer).toHaveLength(1)
    expect(t.posted[0].transfer[0]).toBeInstanceOf(MessagePort)
  })

  it('AC-004.11 환자 자료 조각·end는 포트로만 가고 화면에는 {id, count}만 간다', async () => {
    const t = await ready()
    const p = t.track(t.screen.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' }))
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: CHUNK_0 })
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 1, data: CHUNK_1 })
    t.port.reply({ v: 1, id: 'req-2', type: 'end', count: 2, bytes: 90, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-2', count: 2 })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(3))
    expect(t.inbox).toEqual([
      { type: 'chunk', id: 'req-2', seq: 0, data: CHUNK_0 },
      { type: 'chunk', id: 'req-2', seq: 1, data: CHUNK_1 },
      { type: 'end', id: 'req-2', count: 2, bytes: 90, sha256: SHA },
    ])
    expect(JSON.stringify(t.seenByScreen)).not.toContain(FAKE_NAME)
    expect(JSON.stringify(t.seenByScreen)).not.toContain(CHUNK_0)
  })

  it('AC-004.11 도우미 오류·끊김이면 포트로 {type: abort, id, code}를 보내고 화면에는 번호만', async () => {
    const t = await ready()
    const p = t.track(t.screen.stream('claim.memos', { from: '2026-10-01', to: '2026-10-31' }))
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: CHUNK_0 })
    t.port.reply({ v: 1, id: 'req-2', type: 'error', code: 'E-BIT-READ-FAILED' })
    await expect(p).rejects.toMatchObject({ code: 'E-BIT-READ-FAILED' })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(2))
    expect(t.inbox[1]).toEqual({ type: 'abort', id: 'req-2', code: 'E-BIT-READ-FAILED' })
    expect(JSON.stringify(t.seenByScreen)).not.toContain(FAKE_NAME)
  })

  it('AC-004.11·AC-004.9 Worker가 보낸 store.save 글자는 봉투 args.payload에 글자 그대로, 결과는 포트로 sent', async () => {
    const t = await ready()
    t.toBridge({ type: 'send', ticket: 't1', cmd: 'store.save', payload: SAVE_PAYLOAD })
    await vi.waitFor(() => expect(t.port.sent).toHaveLength(2))
    const sent = t.port.last()
    expect(sent).toEqual({ v: 1, id: 'req-2', cmd: 'store.save', args: { payload: SAVE_PAYLOAD } })
    expect((sent.args as { payload: string }).payload).toBe(SAVE_PAYLOAD)
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: { saved: true } })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(1))
    expect(t.inbox[0]).toEqual({ type: 'sent', ticket: 't1', ok: true })
    expect(JSON.stringify(t.seenByScreen)).not.toContain(FAKE_NAME)
  })

  it('AC-004.11·AC-004.10 Worker가 보낸 bit.input: 진행 숫자는 화면에, 결과 조각은 포트로, 끝은 sent {id, count}', async () => {
    const t = await ready()
    t.toBridge({ type: 'send', ticket: 7, cmd: 'bit.input', payload: INPUT_PAYLOAD })
    await vi.waitFor(() => expect(t.port.sent).toHaveLength(2))
    expect(t.port.last()).toEqual({ v: 1, id: 'req-2', cmd: 'bit.input', args: { payload: INPUT_PAYLOAD } })
    const result = `[{"visitKey":"v1","name":"${FAKE_NAME}","result":"입력함"}]`
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 0, total: 1 })
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: result })
    t.port.reply({ v: 1, id: 'req-2', type: 'progress', done: 1, total: 1 })
    t.port.reply({ v: 1, id: 'req-2', type: 'end', count: 1, bytes: 60, sha256: SHA })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(3))
    expect(t.inbox).toEqual([
      { type: 'chunk', id: 'req-2', seq: 0, data: result },
      { type: 'end', id: 'req-2', count: 1, bytes: 60, sha256: SHA },
      { type: 'sent', ticket: 7, ok: true, id: 'req-2', count: 1 },
    ])
    expect(t.seenByScreen).toContainEqual({ id: 'req-2', done: 0, total: 1 })
    expect(t.seenByScreen).toContainEqual({ id: 'req-2', done: 1, total: 1 })
    expect(JSON.stringify(t.seenByScreen)).not.toContain(FAKE_NAME)
  })

  it.each([
    { type: 'send', ticket: 't2', cmd: 'claim.month', payload: '{}' },
    { type: 'send', ticket: 't2', cmd: 'hello', payload: '{}' },
    { type: 'send', ticket: 't2', cmd: 'store.save', payload: { name: FAKE_NAME } },
  ])('AC-004.11·AC-004.9 Worker의 틀린 send %j는 보내지 않고 sent {ok: false, E-BRIDGE-REJECTED}', async (msg) => {
    const t = await ready()
    t.toBridge(msg)
    await vi.waitFor(() => expect(t.inbox).toHaveLength(1))
    expect(t.inbox[0]).toEqual({ type: 'sent', ticket: 't2', ok: false, code: 'E-BRIDGE-REJECTED' })
    expect(t.port.sent).toHaveLength(1)
  })

  it('AC-004.11 store.save가 실패하면 sent {ok: false, code}로 번호만 돌려준다', async () => {
    const t = await ready()
    t.toBridge({ type: 'send', ticket: 't3', cmd: 'store.save', payload: SAVE_PAYLOAD })
    await vi.waitFor(() => expect(t.port.sent).toHaveLength(2))
    t.port.reply({ v: 1, id: 'req-2', type: 'error', code: 'E-STORE-FAILED' })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(1))
    expect(t.inbox[0]).toEqual({ type: 'sent', ticket: 't3', ok: false, code: 'E-STORE-FAILED' })
  })

  it('AC-004.11 표 모양이 아닌 Worker 메시지(ticket 없음 등)는 버린다', async () => {
    const t = await ready()
    t.toBridge({ type: 'send', cmd: 'store.save', payload: SAVE_PAYLOAD })
    t.toBridge({ type: 'other' })
    t.toBridge('x')
    // 뒤에 보낸 맞는 요청만 처리된다(메시지 순서는 지켜진다)
    t.toBridge({ type: 'send', ticket: 't4', cmd: 'store.save', payload: SAVE_PAYLOAD })
    await vi.waitFor(() => expect(t.port.sent).toHaveLength(2))
    expect(t.inbox).toEqual([])
  })

  it('AC-004.11 화면 쪽 ScreenBridge에는 send가 없다(타입·값 모두)', async () => {
    const t = await ready()
    expect('send' in t.screen).toBe(false)
    expectTypeOf<ScreenBridge>().not.toHaveProperty('send')
    expectTypeOf<ScreenBridge>().toEqualTypeOf<Omit<Bridge, 'send'>>()
  })

  it('AC-004.11 화면이 받는 숫자·상태 명령 답은 검사한 답이다', async () => {
    const t = await ready()
    const p = t.track(t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' }))
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: { days: [{ date: '2026-10-01', visits: 3, memoInBit: 1 }] } })
    await expect(p).resolves.toEqual({ days: [{ date: '2026-10-01', visits: 3, memoInBit: 1 }] })
    const bad = t.track(t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' }))
    t.port.reply({ v: 1, id: 'req-3', type: 'result', data: { days: [{ date: '2026-10-01', visits: 3, memoInBit: 1, name: FAKE_NAME }] } })
    await expect(bad).rejects.toMatchObject({ code: 'E-BRIDGE-BAD-REPLY' })
    expect(JSON.stringify(t.seenByScreen)).not.toContain(FAKE_NAME)
  })

  it('AC-004.11 worker가 없으면(설치 화면) 조각은 울타리 안에서 버리고 화면에는 {id, count}만', async () => {
    const t = await ready(false)
    expect(t.posted).toEqual([])
    const p = t.track(t.screen.stream('sam.latest', {}))
    t.port.reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: CHUNK_0 })
    t.port.reply({ v: 1, id: 'req-2', type: 'end', count: 1, bytes: 10, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-2', count: 1 })
    expect(JSON.stringify(t.seenByScreen)).not.toContain(FAKE_NAME)
  })

  it('AC-004.11 close()는 확장 연결과 Worker 포트를 함께 닫는다', async () => {
    const t = await ready()
    t.screen.close()
    expect(t.port.disconnected).toBe(true)
    expect(t.screen.state()).toBe('disconnected')
  })
})

// ── stats-board: 쉬는 화면은 통로를 비켜 줌(REQ-10039, design.md 24절) ──
// Worker 포트(MessageChannel)는 ScreenBridge 하나가 사는 동안 하나다. park()는 확장 연결만 닫고, 쉬는 동안 온 call·stream·Worker send는
// 줄에 넣고 deps.wake(차례 잡기만)를 한 번 부른다. 참이면 같은 sink로 새 확장 연결을 열어 hello를 먼저 묻고 ready면 줄을 온 차례대로 보낸다
function setupParking(over: { wake?: () => Promise<boolean>; onWoke?: (result: WokeResult) => void } = {}) {
  const ports: FakePort[] = []
  const runtime: ChromeRuntimeLike = {
    connect() {
      const p = new FakePort()
      ports.push(p)
      return p
    },
  }
  const w = fakeWorker()
  let n = 0
  const clock = { now: 1_000 }
  const wake = vi.fn(over.wake ?? (async () => true))
  const onWoke = vi.fn(over.onWoke)
  const screen = connectScreenBridge({
    runtime,
    worker: w.worker,
    newId: () => `req-${++n}`,
    wake,
    onWoke,
    now: () => clock.now,
  })
  const states: unknown[] = []
  screen.onState((s) => states.push(s))
  return { screen, ports, port: () => ports[ports.length - 1], ...w, clock, wake, onWoke, states }
}

async function readyParking(over: { wake?: () => Promise<boolean>; onWoke?: (result: WokeResult) => void } = {}) {
  const t = setupParking(over)
  const hello = t.screen.hello()
  t.port().reply({ v: 1, id: 'req-1', type: 'result', data: HELLO_DATA })
  await hello
  return t
}

/** 약속 사슬(깸 → 새 연결 → hello)을 다 돌린다 */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('AC-10039.7 activity(): 보내는 중인 수와 마지막 일 시각', () => {
  it('AC-10039.7: 연 때가 마지막 시각이고, hello 답을 받은 때로 바뀐다', async () => {
    const t = setupParking()
    expect(t.screen.activity()).toEqual({ pending: 0, lastAt: 1_000 })
    t.clock.now = 2_000
    const hello = t.screen.hello()
    expect(t.screen.activity().pending).toBe(1)
    t.clock.now = 3_000
    t.port().reply({ v: 1, id: 'req-1', type: 'result', data: HELLO_DATA })
    await hello
    expect(t.screen.activity()).toEqual({ pending: 0, lastAt: 3_000 })
  })

  it('AC-10039.7: call은 답이 올 때까지 보내는 중으로 세고, 보낸 때·답 온 때를 마지막 시각으로 남긴다', async () => {
    const t = await readyParking()
    t.clock.now = 10_000
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    expect(t.screen.activity()).toEqual({ pending: 1, lastAt: 10_000 })
    t.clock.now = 12_000
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: { days: [] } })
    await p
    expect(t.screen.activity()).toEqual({ pending: 0, lastAt: 12_000 })
  })

  it('AC-10039.7: 오류로 끝난 stream도 끝으로 센다(보내는 중 0, 끝난 때가 마지막 시각)', async () => {
    const t = await readyParking()
    t.clock.now = 20_000
    const p = t.screen.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    expect(t.screen.activity().pending).toBe(1)
    t.clock.now = 25_000
    t.port().reply({ v: 1, id: 'req-2', type: 'error', code: 'E-BIT-READ-FAILED' })
    await expect(p).rejects.toMatchObject({ code: 'E-BIT-READ-FAILED' })
    expect(t.screen.activity()).toEqual({ pending: 0, lastAt: 25_000 })
  })

  it('AC-10039.7: Worker가 보낸 send도 세고, 진행 숫자가 오면 마지막 시각이 바뀐다', async () => {
    const t = await readyParking()
    t.clock.now = 30_000
    t.toBridge({ type: 'send', ticket: 1, cmd: 'bit.input', payload: INPUT_PAYLOAD })
    await vi.waitFor(() => expect(t.port().sent).toHaveLength(2))
    expect(t.screen.activity()).toEqual({ pending: 1, lastAt: 30_000 })
    t.clock.now = 40_000
    t.port().reply({ v: 1, id: 'req-2', type: 'progress', done: 0, total: 1 })
    expect(t.screen.activity()).toEqual({ pending: 1, lastAt: 40_000 })
    t.clock.now = 50_000
    t.port().reply({ v: 1, id: 'req-2', type: 'end', count: 0, bytes: 0, sha256: SHA })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(2))
    expect(t.screen.activity()).toEqual({ pending: 0, lastAt: 50_000 })
  })
})

describe('AC-10039.1 park(): 확장 연결만 닫고 Worker 포트는 그대로', () => {
  it('AC-10039.1: park()는 확장 연결을 닫고 parked()가 참이다. Worker에는 bridge-port를 다시 보내지 않는다', async () => {
    const t = await readyParking()
    expect(t.screen.parked()).toBe(false)
    t.screen.park()
    expect(t.port().disconnected).toBe(true)
    expect(t.screen.parked()).toBe(true)
    expect(t.posted).toHaveLength(1)
    expect(t.ports).toHaveLength(1)
    expect(t.wake).not.toHaveBeenCalled()
  })

  it('AC-10039.2: 쉬어도 state()는 쉬기 전(ready) 그대로이고 onState로 끊김을 알리지 않는다', async () => {
    const t = await readyParking()
    const before = [...t.states]
    t.screen.park()
    expect(t.screen.state()).toBe('ready')
    expect(t.states).toEqual(before)
  })

  it('AC-10039.3: 쉬지 않을 때 wake()는 아무것도 하지 않는다', async () => {
    const t = await readyParking()
    t.screen.wake()
    await settle()
    expect(t.wake).not.toHaveBeenCalled()
    expect(t.ports).toHaveLength(1)
  })
})

describe('AC-10039.3 쉬는 동안 온 일은 깨어 hello 뒤 온 차례대로', () => {
  it('AC-10039.3: 쉬는 동안 call이 오면 deps.wake를 한 번 부르고, 새 연결로 hello를 먼저 물은 뒤 ready면 그 call을 보낸다', async () => {
    const t = await readyParking()
    t.screen.park()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    expect(t.wake).toHaveBeenCalledTimes(1)
    await settle()
    expect(t.ports).toHaveLength(2)
    expect(t.port().sent).toEqual([{ v: 1, id: 'req-2', cmd: 'hello', args: {} }])
    // 깨는 중에도 state()는 그대로
    expect(t.screen.state()).toBe('ready')
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: HELLO_DATA })
    await settle()
    expect(t.port().sent[1]).toEqual({ v: 1, id: 'req-3', cmd: 'claim.dates', args: { from: '2026-10-01', to: '2026-10-02' } })
    t.port().reply({ v: 1, id: 'req-3', type: 'result', data: { days: [] } })
    await expect(p).resolves.toEqual({ days: [] })
    expect(t.screen.parked()).toBe(false)
    expect(t.onWoke).toHaveBeenCalledTimes(1)
    expect(t.onWoke).toHaveBeenCalledWith({
      hello: expect.objectContaining({ state: 'ready', helperVersion: '0.3.0', extensionVersion: '0.1.0' }),
    })
    expect(t.posted).toHaveLength(1)
  })

  it('AC-10039.3: 쉬는 동안 여럿이 오면 wake는 한 번, ready 뒤 온 차례대로 보낸다', async () => {
    const t = await readyParking()
    t.screen.park()
    void t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    void t.screen.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    t.screen.wake()
    expect(t.wake).toHaveBeenCalledTimes(1)
    await settle()
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: HELLO_DATA })
    await settle()
    expect(t.port().sent.map((m) => m.cmd)).toEqual(['hello', 'claim.dates', 'claim.month'])
  })

  it('AC-10039.3: 깬 연결의 stream 조각은 같은 Worker 포트로 간다', async () => {
    const t = await readyParking()
    t.screen.park()
    const p = t.screen.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    await settle()
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: HELLO_DATA })
    await settle()
    t.port().reply({ v: 1, id: 'req-3', type: 'chunk', seq: 0, data: CHUNK_0 })
    t.port().reply({ v: 1, id: 'req-3', type: 'end', count: 1, bytes: 40, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-3', count: 1 })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(2))
    expect(t.inbox).toEqual([
      { type: 'chunk', id: 'req-3', seq: 0, data: CHUNK_0 },
      { type: 'end', id: 'req-3', count: 1, bytes: 40, sha256: SHA },
    ])
  })

  it('AC-10039.3: 쉬는 동안 Worker가 보낸 send는 깨어 보내고 같은 포트로 sent를 돌려준다', async () => {
    const t = await readyParking()
    t.screen.park()
    t.toBridge({ type: 'send', ticket: 't9', cmd: 'store.save', payload: SAVE_PAYLOAD })
    await vi.waitFor(() => expect(t.wake).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(t.ports).toHaveLength(2))
    expect(t.port().sent).toEqual([{ v: 1, id: 'req-2', cmd: 'hello', args: {} }])
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: HELLO_DATA })
    await settle()
    expect(t.port().last()).toEqual({ v: 1, id: 'req-3', cmd: 'store.save', args: { payload: SAVE_PAYLOAD } })
    t.port().reply({ v: 1, id: 'req-3', type: 'result', data: { saved: true } })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(1))
    expect(t.inbox[0]).toEqual({ type: 'sent', ticket: 't9', ok: true })
    expect(t.posted).toHaveLength(1)
  })

  it('AC-10039.3: wake()는 빈 줄로 깬다(새 연결 → hello → onWoke)', async () => {
    const t = await readyParking()
    t.screen.park()
    t.screen.wake()
    t.screen.wake()
    expect(t.wake).toHaveBeenCalledTimes(1)
    await settle()
    expect(t.ports).toHaveLength(2)
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: { ...HELLO_DATA, helperVersion: '0.4.0' } })
    await settle()
    expect(t.onWoke).toHaveBeenCalledWith({ hello: expect.objectContaining({ state: 'ready', helperVersion: '0.4.0' }) })
    expect(t.screen.parked()).toBe(false)
    expect(t.port().sent).toHaveLength(1)
  })

  it('AC-10039.3: deps.wake가 차례를 잡기 전에는 새 연결을 열지 않는다', async () => {
    let grant: (ok: boolean) => void = () => {}
    const t = await readyParking({ wake: () => new Promise<boolean>((resolve) => (grant = resolve)) })
    t.screen.park()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    await settle()
    expect(t.ports).toHaveLength(1)
    expect(t.screen.state()).toBe('ready')
    grant(true)
    await settle()
    expect(t.ports).toHaveLength(2)
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: HELLO_DATA })
    await settle()
    t.port().reply({ v: 1, id: 'req-3', type: 'result', data: { days: [] } })
    await expect(p).resolves.toEqual({ days: [] })
  })

  it('AC-10039.3: 새 hello가 오류면 onWoke에 번호를 주고, 기다리던 call은 그 번호로, Worker send는 sent ok:false + 번호로 끝난다', async () => {
    const t = await readyParking()
    t.screen.park()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    t.toBridge({ type: 'send', ticket: 't5', cmd: 'store.save', payload: SAVE_PAYLOAD })
    await vi.waitFor(() => expect(t.ports).toHaveLength(2))
    await settle()
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: { ...HELLO_DATA, extra: 'x' } })
    await expect(p).rejects.toMatchObject({ code: 'E-BRIDGE-BAD-REPLY' })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(1))
    expect(t.inbox[0]).toEqual({ type: 'sent', ticket: 't5', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(t.onWoke).toHaveBeenCalledWith({ code: 'E-BRIDGE-BAD-REPLY' })
    expect(t.port().sent).toHaveLength(1)
    expect(t.screen.parked()).toBe(false)
  })

  it('AC-10039.3: 새 hello가 ready가 아니면(도우미 없음) 그 hello를 onWoke로 주고 기다리던 것은 E-BRIDGE-DISCONNECTED로 끝난다', async () => {
    const t = await readyParking()
    t.screen.park()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    await settle()
    t.port().reply({ v: 1, id: 'req-2', type: 'error', code: 'E-HELPER-MISSING' })
    await expect(p).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
    expect(t.onWoke).toHaveBeenCalledWith({ hello: { state: 'no-helper', helperUpdateAvailable: false } })
    expect(t.screen.state()).toBe('no-helper')
    expect(t.port().sent).toHaveLength(1)
  })

  it('AC-10039.3: deps.wake가 거짓이면(정리됨) 새 연결을 열지 않고 기다리던 것은 E-BRIDGE-DISCONNECTED로 끝난다', async () => {
    const t = await readyParking({ wake: async () => false })
    t.screen.park()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    await expect(p).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
    expect(t.ports).toHaveLength(1)
    expect(t.onWoke).not.toHaveBeenCalled()
  })
})

describe('AC-10039.4 진행 듣기는 깬 연결에서도 이어진다', () => {
  it('AC-10039.4: 쉬기 전에 건 onProgress가 깬 연결의 진행 숫자를 받고, 돌려준 함수로 끊는다', async () => {
    const t = await readyParking()
    const seen: unknown[] = []
    const off = t.screen.onProgress((p) => seen.push(p))
    t.screen.park()
    t.toBridge({ type: 'send', ticket: 2, cmd: 'bit.input', payload: INPUT_PAYLOAD })
    await vi.waitFor(() => expect(t.ports).toHaveLength(2))
    await settle()
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: HELLO_DATA })
    await settle()
    expect(t.port().last()).toMatchObject({ id: 'req-3', cmd: 'bit.input' })
    t.port().reply({ v: 1, id: 'req-3', type: 'progress', done: 1, total: 2 })
    expect(seen).toEqual([{ id: 'req-3', done: 1, total: 2 }])
    off()
    t.port().reply({ v: 1, id: 'req-3', type: 'progress', done: 2, total: 2 })
    expect(seen).toHaveLength(1)
  })
})

describe('AC-10039.5 쉬는 중·깨는 중 close()', () => {
  it('AC-10039.5: 쉬는 중 close()는 Worker 포트를 닫고 상태는 disconnected다', async () => {
    const closing = vi.spyOn(MessagePort.prototype, 'close')
    try {
      const t = await readyParking()
      t.screen.park()
      closing.mockClear()
      t.screen.close()
      expect(closing).toHaveBeenCalledTimes(1)
      expect(t.screen.state()).toBe('disconnected')
      expect(t.states.at(-1)).toBe('disconnected')
    } finally {
      closing.mockRestore()
    }
  })

  it('AC-10039.5: 차례를 기다리는 중에 close()하면 기다리던 것은 E-BRIDGE-DISCONNECTED로 끝나고, 뒤에 차례가 와도 붙지 않는다', async () => {
    let grant: (ok: boolean) => void = () => {}
    const t = await readyParking({ wake: () => new Promise<boolean>((resolve) => (grant = resolve)) })
    t.screen.park()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    t.screen.close()
    await expect(p).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
    grant(true)
    await settle()
    expect(t.ports).toHaveLength(1)
    expect(t.onWoke).not.toHaveBeenCalled()
  })

  it('AC-10039.5: hello를 기다리는 중에 close()하면 기다리던 것은 E-BRIDGE-DISCONNECTED로 끝나고 onWoke는 없다', async () => {
    const t = await readyParking()
    t.screen.park()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    await settle()
    expect(t.ports).toHaveLength(2)
    t.screen.close()
    await expect(p).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
    expect(t.port().disconnected).toBe(true)
    await settle()
    expect(t.onWoke).not.toHaveBeenCalled()
  })
})

// 마지막 검토 뒤 고침(TASK-47): 깸 뒤 hello 결과를 듣는 쪽(상태 듣기 함수·onWoke)이 던져도 기다리던 줄은 다 보내거나 오류로 끝나고
// 보내는 중 수가 남지 않는다
describe('AC-10039.14 깸 뒤 듣는 쪽이 던져도 기다리던 것은 다 끝난다', () => {
  const boom = () => {
    throw new Error('듣는 쪽 오류')
  }

  it('AC-10039.14: onWoke가 던져도 ready면 기다리던 Worker send·call을 온 차례대로 보내고, 답이 오면 한 번씩 끝나며 보내는 중 수가 0이다', async () => {
    const t = await readyParking({ onWoke: boom })
    t.screen.park()
    t.toBridge({ type: 'send', ticket: 't1', cmd: 'store.save', payload: SAVE_PAYLOAD })
    await vi.waitFor(() => expect(t.wake).toHaveBeenCalledTimes(1))
    const settled = vi.fn()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    p.then(settled, settled)
    await vi.waitFor(() => expect(t.ports).toHaveLength(2))
    await settle()
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: HELLO_DATA })
    await settle()
    expect(t.onWoke).toHaveBeenCalledTimes(1)
    expect(t.port().sent.map((m) => m.cmd)).toEqual(['hello', 'store.save', 'claim.dates'])
    t.port().reply({ v: 1, id: 'req-3', type: 'result', data: { saved: true } })
    t.port().reply({ v: 1, id: 'req-4', type: 'result', data: { days: [] } })
    await expect(p).resolves.toEqual({ days: [] })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(1))
    await settle()
    expect(t.inbox).toEqual([{ type: 'sent', ticket: 't1', ok: true }])
    expect(settled).toHaveBeenCalledTimes(1)
    expect(t.screen.parked()).toBe(false)
    expect(t.screen.activity().pending).toBe(0)
  })

  it('AC-10039.14: onWoke가 던져도 hello 오류면 기다리던 call·Worker send는 그 번호로 한 번씩 끝나고 보내는 중 수가 0이다', async () => {
    const t = await readyParking({ onWoke: boom })
    t.screen.park()
    t.toBridge({ type: 'send', ticket: 't2', cmd: 'store.save', payload: SAVE_PAYLOAD })
    await vi.waitFor(() => expect(t.wake).toHaveBeenCalledTimes(1))
    const settled = vi.fn()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    p.then(settled, settled)
    await vi.waitFor(() => expect(t.ports).toHaveLength(2))
    await settle()
    t.port().reply({ v: 1, id: 'req-2', type: 'result', data: { ...HELLO_DATA, extra: 'x' } })
    await settle()
    expect(settled).toHaveBeenCalledTimes(1)
    await expect(p).rejects.toMatchObject({ code: 'E-BRIDGE-BAD-REPLY' })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(1))
    await settle()
    expect(t.inbox).toEqual([{ type: 'sent', ticket: 't2', ok: false, code: 'E-BRIDGE-BAD-REPLY' }])
    expect(t.onWoke).toHaveBeenCalledWith({ code: 'E-BRIDGE-BAD-REPLY' })
    expect(t.port().sent).toHaveLength(1)
    expect(t.screen.activity().pending).toBe(0)
  })

  it('AC-10039.14: 상태 듣기 함수가 던져도(깨어 ready 아님) 기다리던 call·Worker send는 E-BRIDGE-DISCONNECTED로 한 번씩 끝나고 onWoke도 받으며 보내는 중 수가 0이다', async () => {
    const t = await readyParking()
    t.screen.onState(boom)
    t.screen.park()
    t.toBridge({ type: 'send', ticket: 't3', cmd: 'store.save', payload: SAVE_PAYLOAD })
    await vi.waitFor(() => expect(t.wake).toHaveBeenCalledTimes(1))
    const settled = vi.fn()
    const p = t.screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    p.then(settled, settled)
    await vi.waitFor(() => expect(t.ports).toHaveLength(2))
    await settle()
    t.port().reply({ v: 1, id: 'req-2', type: 'error', code: 'E-HELPER-MISSING' })
    await settle()
    expect(settled).toHaveBeenCalledTimes(1)
    await expect(p).rejects.toMatchObject({ code: 'E-BRIDGE-DISCONNECTED' })
    await vi.waitFor(() => expect(t.inbox).toHaveLength(1))
    await settle()
    expect(t.inbox).toEqual([{ type: 'sent', ticket: 't3', ok: false, code: 'E-BRIDGE-DISCONNECTED' }])
    expect(t.onWoke).toHaveBeenCalledWith({ hello: { state: 'no-helper', helperUpdateAvailable: false } })
    expect(t.states.at(-1)).toBe('no-helper')
    expect(t.screen.state()).toBe('no-helper')
    expect(t.screen.activity().pending).toBe(0)
  })
})

// ── 바로 잇기(spec helper-direct REQ-10804): 화면 입구가 바로 잇기 옵션을 통로에 그대로 넘긴다(처음·깰 때) ──────────

// 가짜 웹소켓(client.test.ts와 같은 모양): 전역 WebSocket 자리에 넣는다
class FakeSocket {
  static made: FakeSocket[] = []
  readonly url: unknown
  sent: string[] = []
  closed = false
  private isOpen = false
  onopen: ((event: unknown) => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  onclose: ((event: unknown) => void) | null = null

  constructor(url: unknown) {
    this.url = url
    FakeSocket.made.push(this)
  }
  send(text: unknown) {
    if (!this.isOpen) throw new Error('InvalidStateError')
    this.sent.push(text as string)
  }
  close() {
    this.closed = true
  }
  open() {
    this.isOpen = true
    this.onopen?.({})
  }
  reply(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) })
  }
  last() {
    return JSON.parse(this.sent[this.sent.length - 1]) as Record<string, unknown>
  }
}

const DIRECT_HELLO = { helperVersion: '0.3.0', protocol: 1, link: 'direct' }
const lastSocket = () => FakeSocket.made[FakeSocket.made.length - 1]

describe('REQ-10804 connectScreenBridge가 바로 잇기 옵션을 통로에 넘긴다', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  const stub = () => {
    FakeSocket.made = []
    vi.stubGlobal('WebSocket', FakeSocket)
  }

  it('AC-10804.2: 확장이 없고 허용됨이면 HELPER_URL 웹소켓으로 잇고, 조각은 Worker 포트로만 간다(화면에는 {id, count})', async () => {
    stub()
    const w = fakeWorker()
    let n = 0
    const screen = connectScreenBridge({ runtime: undefined, worker: w.worker, newId: () => `req-${++n}`, direct: 'granted' })
    expect(FakeSocket.made).toHaveLength(1)
    expect(lastSocket().url).toBe('ws://127.0.0.1:47613')
    const hello = screen.hello()
    lastSocket().open()
    lastSocket().reply({ v: 1, id: 'req-1', type: 'result', data: DIRECT_HELLO })
    expect((await hello).state).toBe('ready')
    const p = screen.stream('claim.month', { from: '2026-10-01', to: '2026-10-31' })
    lastSocket().reply({ v: 1, id: 'req-2', type: 'chunk', seq: 0, data: CHUNK_0 })
    lastSocket().reply({ v: 1, id: 'req-2', type: 'end', count: 1, bytes: 10, sha256: SHA })
    await expect(p).resolves.toEqual({ id: 'req-2', count: 1 })
    await vi.waitFor(() => expect(w.inbox).toHaveLength(2))
    expect(w.inbox[0]).toEqual({ type: 'chunk', id: 'req-2', seq: 0, data: CHUNK_0 })
  })

  it('AC-10804.5: 뒤에서 도는 화면(allowPrompt 없음)은 prompt면 웹소켓을 열지 않고 no-helper, denied면 not-allowed', () => {
    stub()
    expect(connectScreenBridge({ runtime: undefined, direct: 'prompt' }).state()).toBe('no-helper')
    expect(connectScreenBridge({ runtime: undefined, direct: 'denied' }).state()).toBe('not-allowed')
    expect(connectScreenBridge({ runtime: undefined }).state()).toBe('no-extension')
    expect(FakeSocket.made).toEqual([])
  })

  it('AC-10804.6: 연결 화면(allowPrompt)은 prompt여도 열고 묻는 동안 asking이다', () => {
    stub()
    const screen = connectScreenBridge({ runtime: undefined, direct: 'prompt', allowPrompt: true })
    expect(FakeSocket.made).toHaveLength(1)
    expect(screen.state()).toBe('asking')
  })

  it('AC-10804.2·AC-10804.6: 쉬었다 깰 때도 같은 옵션으로 새 웹소켓을 열고 hello 먼저, ready면 기다리던 call을 보낸다', async () => {
    stub()
    const w = fakeWorker()
    let n = 0
    const wake = vi.fn(async () => true)
    const screen = connectScreenBridge({
      runtime: undefined,
      worker: w.worker,
      newId: () => `req-${++n}`,
      wake,
      direct: 'prompt',
      allowPrompt: true,
    })
    const hello = screen.hello()
    lastSocket().open()
    lastSocket().reply({ v: 1, id: 'req-1', type: 'result', data: DIRECT_HELLO })
    await hello
    screen.park()
    expect(FakeSocket.made[0].closed).toBe(true)
    const p = screen.call('claim.dates', { from: '2026-10-01', to: '2026-10-02' })
    await vi.waitFor(() => expect(FakeSocket.made).toHaveLength(2))
    expect(lastSocket().url).toBe('ws://127.0.0.1:47613')
    lastSocket().open()
    expect(lastSocket().last()).toEqual({ v: 1, id: 'req-2', cmd: 'hello', args: {} })
    lastSocket().reply({ v: 1, id: 'req-2', type: 'result', data: DIRECT_HELLO })
    await vi.waitFor(() => expect(lastSocket().sent).toHaveLength(2))
    expect(lastSocket().last()).toEqual({ v: 1, id: 'req-3', cmd: 'claim.dates', args: { from: '2026-10-01', to: '2026-10-02' } })
    lastSocket().reply({ v: 1, id: 'req-3', type: 'result', data: { days: [] } })
    await expect(p).resolves.toEqual({ days: [] })
    expect(wake).toHaveBeenCalledTimes(1)
    expect(w.posted).toHaveLength(1)
  })
})
