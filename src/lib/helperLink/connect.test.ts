import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import { fakeLoopback, type LoopbackState } from './fakeHelper.test.data'

// 화면 · 뒤에서 도는 부품이 도우미 통로를 여는 한 입구 (spec helper-direct design.md 5.1, AC-10804.1·AC-10804.5·AC-10804.6).
// 확장이 있으면 지금 길(확장)이고 허용은 묻지 않는다. 없으면 크롬 허용 상태를 묻기만 해서 connectScreenBridge에 direct·allowPrompt로 넘긴다.
// 통로(connectScreenBridge)는 가짜로 바꾸고 무엇을 넘겼는지만 본다. 진짜 127.0.0.1에 붙지 않는다
const sink = vi.hoisted(() => ({ connectScreenBridge: vi.fn() }))
vi.mock('@/lib/bridge/workerSink', () => sink)

import { canReachHelper, connectHelper, helperLinkKind, helperReach, openHelper } from './connect'

const RUNTIME = { connect: vi.fn() }
function fakeBridge() {
  return {
    state: vi.fn(() => 'connecting'),
    onState: vi.fn(() => () => {}),
    onProgress: vi.fn(() => () => {}),
    hello: vi.fn(async () => ({ state: 'ready', helperVersion: '0.19.0', link: 'direct', helperUpdateAvailable: false })),
    call: vi.fn(async (cmd: string) => ({ cmd })),
    stream: vi.fn(async () => ({ id: 's-1', count: 2 })),
    close: vi.fn(),
    park: vi.fn(),
    parked: vi.fn(() => false),
    wake: vi.fn(),
    activity: vi.fn(() => ({ pending: 0, lastAt: 0 })),
  }
}
type FakeBridge = ReturnType<typeof fakeBridge>
let made: FakeBridge[] = []
let restore = () => {}
const loopback = (state: LoopbackState, local?: LoopbackState) => {
  const fake = fakeLoopback(state, local)
  restore = fake.restore
  return fake
}

beforeEach(() => {
  made = []
  sink.connectScreenBridge.mockReset().mockImplementation(() => {
    const bridge = fakeBridge()
    made.push(bridge)
    return bridge
  })
})
afterEach(() => {
  restore()
  restore = () => {}
  vi.unstubAllGlobals()
})

describe('통로 상태 듣기(onState)', () => {
  it('AC-18205.5: onState를 주면 연 통로의 상태가 바뀔 때마다 알린다(묻는 것이 없는 동안의 끊김도). 통로에는 넘기지 않는다', async () => {
    loopback('granted')
    const onState = vi.fn()
    const lane = openHelper({ allowPrompt: true, route: 'direct', onState })
    await lane.hello()
    expect(made[0]!.onState.mock.calls).toEqual([[onState]])
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: undefined, direct: 'granted', allowPrompt: true })
  })
})

describe('connectHelper (AC-10804.1·AC-10804.5·AC-10804.6)', () => {
  it('AC-10804.1: 크롬에 우리 확장이 있으면(chrome.runtime) 허용은 묻지 않고 지금 길(확장)로 연다', async () => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    const fake = loopback('granted')
    const opened = await connectHelper({ allowPrompt: false })
    expect(fake.query).not.toHaveBeenCalled()
    expect(sink.connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: RUNTIME, allowPrompt: false })
    expect(opened).toEqual({ bridge: made[0], link: 'extension' })
  })

  it.each(['granted', 'prompt', 'denied', 'unsupported'] as const)(
    'AC-10804.5: 확장이 없으면 크롬 허용(%s)을 묻기만 하고 direct로 넘긴다. 뒤에서 도는 화면은 allowPrompt 거짓',
    async (state) => {
      vi.stubGlobal('chrome', undefined)
      const fake = loopback(state)
      const opened = await connectHelper({ allowPrompt: false })
      expect(fake.request).not.toHaveBeenCalled()
      expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({
        runtime: undefined,
        direct: state === 'unsupported' ? 'unknown' : state,
        allowPrompt: false,
      })
      expect(opened?.link).toBe('direct')
    },
  )

  it('AC-10804.6: 비트 PC 연결 화면은 allowPrompt 참으로 넘긴다(prompt면 통로가 웹소켓을 열어 크롬이 묻는다)', async () => {
    loopback('prompt')
    await connectHelper({ allowPrompt: true })
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: undefined, direct: 'prompt', allowPrompt: true })
  })

  it('AC-10804.6: 열 때마다 허용 상태를 새로 묻는다([다시 확인] 때 바뀐 허용이 보인다)', async () => {
    const fake = loopback('denied')
    await connectHelper({ allowPrompt: true })
    fake.set('granted')
    await connectHelper({ allowPrompt: true })
    expect(sink.connectScreenBridge.mock.calls.map(([deps]) => deps.direct)).toEqual(['denied', 'granted'])
    expect(fake.query).toHaveBeenCalledTimes(2)
  })

  it('AC-10804.5: Worker · 깸(wake·onWoke)은 그대로 넘긴다', async () => {
    loopback('granted')
    const worker = { postMessage: vi.fn() }
    const wake = vi.fn(async () => true)
    const onWoke = vi.fn()
    await connectHelper({ allowPrompt: false, worker, wake, onWoke })
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: undefined, worker, wake, onWoke, direct: 'granted', allowPrompt: false })
  })

  it('AC-10804.1: runtime을 주면 전역 chrome.runtime 대신 그것으로 확장 길을 연다', async () => {
    vi.stubGlobal('chrome', undefined)
    const fake = loopback('prompt')
    const opened = await connectHelper({ allowPrompt: false, runtime: RUNTIME })
    expect(fake.query).not.toHaveBeenCalled()
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: RUNTIME, allowPrompt: false })
    expect(opened?.link).toBe('extension')
  })

  it('AC-10804.5: Permissions API가 없는 브라우저는 direct 없이 연다(지금처럼 no-extension, 웹소켓을 열지 않음)', async () => {
    const opened = await connectHelper({ allowPrompt: true })
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: undefined, allowPrompt: true })
    expect(opened?.link).toBe('extension')
  })

  it('AC-10804.6: 허용을 묻는 사이에 멈췄으면(화면을 떠남) 통로를 열지 않고 null이다', async () => {
    loopback('prompt')
    const leaving = new AbortController()
    const opening = connectHelper({ allowPrompt: true, signal: leaving.signal })
    leaving.abort()
    await expect(opening).resolves.toBeNull()
    expect(sink.connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-10804.1: helperLinkKind는 확장이 있거나 허용을 물을 길이 없으면 extension, 아니면 direct(묻지 않고 바로 안다)', () => {
    expect(helperLinkKind()).toBe('extension')
    const fake = loopback('prompt')
    expect(helperLinkKind()).toBe('direct')
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    expect(helperLinkKind()).toBe('extension')
    expect(fake.query).not.toHaveBeenCalled()
  })
})

// spec erp-tab AC-11402.4: ERP 마감 탭은 늘 바로 잇기. 청구 확장의 명령 표에는 새 명령이 없어 확장 길로는 못 보낸다
describe("route: 'direct' — 확장이 있어도 도우미 창구로 (AC-11402.4)", () => {
  it.each(['granted', 'prompt', 'denied', 'unsupported'] as const)(
    'AC-11402.4: 크롬에 청구 확장이 있어도 확장을 쓰지 않고 허용(%s)을 물어 direct로 넘긴다(runtime 없음, link direct)',
    async (state) => {
      vi.stubGlobal('chrome', { runtime: RUNTIME })
      const fake = loopback(state)
      const opened = await connectHelper({ allowPrompt: false, route: 'direct' })
      expect(fake.query).toHaveBeenCalled()
      expect(fake.request).not.toHaveBeenCalled()
      expect(sink.connectScreenBridge).toHaveBeenCalledTimes(1)
      expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({
        runtime: undefined,
        direct: state === 'unsupported' ? 'unknown' : state,
        allowPrompt: false,
      })
      expect(opened).toEqual({ bridge: made[0], link: 'direct' })
      expect(RUNTIME.connect).not.toHaveBeenCalled()
    },
  )

  it('AC-11402.4: 허용 묻기(allowPrompt)·Worker·깸은 바로 잇기 길 그대로 넘긴다', async () => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    loopback('prompt')
    const worker = { postMessage: vi.fn() }
    const wake = vi.fn(async () => true)
    const onWoke = vi.fn()
    await connectHelper({ allowPrompt: true, route: 'direct', worker, wake, onWoke })
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: undefined, worker, wake, onWoke, direct: 'prompt', allowPrompt: true })
  })

  it.each([[undefined], ['auto']] as const)('AC-11402.4: route가 %s면 전과 같다 — 확장이 있으면 허용을 묻지 않고 확장 길', async (route) => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    const fake = loopback('granted')
    const opened = await connectHelper({ allowPrompt: false, route })
    expect(fake.query).not.toHaveBeenCalled()
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: RUNTIME, allowPrompt: false })
    expect(opened?.link).toBe('extension')
  })

  it('AC-11402.4: 확장이 없으면 direct는 auto와 같은 길이다', async () => {
    vi.stubGlobal('chrome', undefined)
    loopback('granted')
    await connectHelper({ allowPrompt: false })
    await connectHelper({ allowPrompt: false, route: 'direct' })
    const [auto, direct] = sink.connectScreenBridge.mock.calls.map(([deps]) => deps)
    expect(direct).toEqual(auto)
    expect(direct).toEqual({ runtime: undefined, direct: 'granted', allowPrompt: false })
  })

  it('AC-11402.4: 허용을 물을 길이 없는 브라우저(Permissions API 없음)는 direct여도 지금처럼 연다(확장이 있으면 확장, 없으면 no-extension 길)', async () => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    const withExtension = await connectHelper({ allowPrompt: false, route: 'direct' })
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: RUNTIME, allowPrompt: false })
    expect(withExtension?.link).toBe('extension')
    vi.stubGlobal('chrome', undefined)
    const without = await connectHelper({ allowPrompt: false, route: 'direct' })
    expect(sink.connectScreenBridge.mock.calls[1][0]).toEqual({ runtime: undefined, allowPrompt: false })
    expect(without?.link).toBe('extension')
  })

  it('AC-11402.4: 허용을 묻는 사이에 멈추면 확장이 있어도 통로를 열지 않는다', async () => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    loopback('granted')
    const leaving = new AbortController()
    const opening = connectHelper({ allowPrompt: false, route: 'direct', signal: leaving.signal })
    leaving.abort()
    await expect(opening).resolves.toBeNull()
    expect(sink.connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-11402.4: helperLinkKind(길 알아보기)도 direct면 확장이 있어도 direct, 물을 길이 없으면 extension이다(묻지 않고 바로 안다)', () => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    expect(helperLinkKind(undefined, 'direct')).toBe('extension')
    const fake = loopback('prompt')
    expect(helperLinkKind(undefined, 'direct')).toBe('direct')
    expect(helperLinkKind(undefined, 'auto')).toBe('extension')
    expect(helperLinkKind()).toBe('extension')
    expect(fake.query).not.toHaveBeenCalled()
  })

  it('AC-11402.4: openHelper도 route direct면 확장 대신 창구로 보낸다', async () => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    loopback('granted')
    const lane = openHelper({ allowPrompt: false, route: 'direct' })
    await expect(lane.call('closing.codes', {})).resolves.toEqual({ cmd: 'closing.codes' })
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: undefined, direct: 'granted', allowPrompt: false })
  })
})

describe('openHelper — 뒤에서 도는 부품의 통로 (AC-10804.5)', () => {
  it('AC-10804.5: 곧바로 hello·call·stream·close를 주고, 부르면 허용을 물은 뒤 연 통로로 보낸다(allowPrompt 거짓)', async () => {
    loopback('granted')
    const worker = { postMessage: vi.fn() }
    const lane = openHelper({ allowPrompt: false, worker })
    expect(Object.keys(lane).sort()).toEqual(['call', 'close', 'hello', 'stream'])
    await expect(lane.hello()).resolves.toMatchObject({ state: 'ready', link: 'direct' })
    await expect(lane.call('bit.check', {})).resolves.toEqual({ cmd: 'bit.check' })
    await expect(lane.stream('stats.rows', { from: '2026-12-01', to: '2026-12-09' })).resolves.toEqual({ id: 's-1', count: 2 })
    expect(sink.connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: undefined, worker, direct: 'granted', allowPrompt: false })
    expect(made[0].call).toHaveBeenCalledWith('bit.check', {})
    expect(made[0].stream).toHaveBeenCalledWith('stats.rows', { from: '2026-12-01', to: '2026-12-09' })
  })

  it('AC-10804.5: 열기 전에 닫으면 통로를 만들지 않고(Worker에 포트도 안 감) 부르기는 E-BRIDGE-DISCONNECTED로 끝난다', async () => {
    loopback('granted')
    const lane = openHelper({ allowPrompt: false })
    lane.close()
    const error = await lane.hello().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(BridgeError)
    expect((error as BridgeError).code).toBe('E-BRIDGE-DISCONNECTED')
    await Promise.resolve()
    expect(sink.connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-10804.5: 연 뒤 닫으면 그 자리에서 통로를 닫는다', async () => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    const lane = openHelper({ allowPrompt: false })
    await lane.hello()
    lane.close()
    expect(made[0].close).toHaveBeenCalledTimes(1)
    lane.close()
    expect(made[0].close).toHaveBeenCalledTimes(1)
  })

  it('AC-16102.2: retryBusy를 주면 확장 길 · 창구 길 모두 그 값을 통로(connectScreenBridge)에 넘기고, 안 주면 넘기지 않는다', async () => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    await openHelper({ allowPrompt: false, retryBusy: false }).hello()
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: RUNTIME, allowPrompt: false, retryBusy: false })
    vi.stubGlobal('chrome', undefined)
    loopback('granted')
    await openHelper({ allowPrompt: false, retryBusy: false }).hello()
    expect(sink.connectScreenBridge.mock.calls[1][0]).toEqual({ runtime: undefined, direct: 'granted', allowPrompt: false, retryBusy: false })
    await openHelper({ allowPrompt: false }).hello()
    expect(sink.connectScreenBridge.mock.calls[2][0]).toEqual({ runtime: undefined, direct: 'granted', allowPrompt: false })
  })

  it('AC-10804.1: runtime을 주면 그 확장으로 연다', async () => {
    vi.stubGlobal('chrome', undefined)
    const lane = openHelper({ allowPrompt: false, runtime: RUNTIME })
    await lane.hello()
    expect(sink.connectScreenBridge.mock.calls[0][0]).toEqual({ runtime: RUNTIME, allowPrompt: false })
  })
})

describe('canReachHelper · helperReach — 묻는 창 없이 닿을 수 있나 (AC-10804.5)', () => {
  it.each<[string, () => void, boolean]>([
    ['확장 있음', () => vi.stubGlobal('chrome', { runtime: RUNTIME }), true],
    ['허용됨(granted)', () => loopback('granted'), true],
    ['옛 크롬(이름 모름, unknown)', () => loopback('unsupported'), true],
    ['아직 안 물음(prompt)', () => loopback('prompt'), false],
    ['막힘(denied)', () => loopback('denied'), false],
    ['Permissions API 없음', () => {}, false],
  ])('AC-10804.5: %s → %s', async (_name, arrange, reach) => {
    arrange()
    await expect(canReachHelper()).resolves.toBe(reach)
  })

  it('AC-10804.5: helperReach는 만들 때 한 번 알아 오고, 물을 때마다 마지막 값을 주며 다음을 위해 다시 알아 온다', async () => {
    const fake = loopback('prompt')
    const reach = helperReach()
    expect(fake.query).toHaveBeenCalledTimes(1)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(reach()).toBe(false)
    fake.set('granted')
    // 물을 때마다 다시 알아 오므로 몇 번 안에 새 값(참)이 보인다
    await vi.waitFor(() => expect(reach()).toBe(true))
    expect(fake.query.mock.calls.length).toBeGreaterThanOrEqual(2)
    expect(fake.request).not.toHaveBeenCalled()
  })

  it('AC-10804.1: 확장이 있으면 helperReach는 늘 참이다', () => {
    vi.stubGlobal('chrome', { runtime: RUNTIME })
    expect(helperReach()()).toBe(true)
  })
})
