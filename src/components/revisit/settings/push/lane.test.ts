import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// 넣기 화면의 통로 차례 · 통로 · Worker 열기(spec revisit-sync design.md 3-6 · 3-8, TASK-15).
// 확장은 웹 연결을 하나만 받는다 → 화면은 bitLane.enterScreen으로 차례를 잡고(뒤에서 도는 넣기가 쥐고 있으면 비킬 때까지 기다림),
// 끝나면 leaveScreen으로 놓는다. 통로는 connectScreenBridge(숫자 명령만), 넣기 · 미리 세기는 새 revisit Worker를 붙인 통로다

const lane = vi.hoisted(() => ({ enterScreen: vi.fn(), leaveScreen: vi.fn() }))
vi.mock('@/components/claim/bitLane', () => lane)
const sink = vi.hoisted(() => ({ connectScreenBridge: vi.fn() }))
vi.mock('@/lib/bridge/workerSink', () => sink)

import { fakeLoopback } from '@/lib/helperLink/fakeHelper.test.data'
import { openRunLane, openScreenBridge, takeScreenTurn } from './lane'

const RUNTIME = { connect: vi.fn() }
const BRIDGE = { hello: vi.fn(async () => ({ state: 'ready' })), call: vi.fn(async () => ({})), stream: vi.fn(), close: vi.fn() }

class FakeWorker {
  static made: { url: string; options: unknown }[] = []
  constructor(url: URL | string, options?: unknown) {
    FakeWorker.made.push({ url: String(url), options })
  }
  postMessage() {}
  addEventListener() {}
  removeEventListener() {}
  terminate() {}
}

beforeEach(() => {
  vi.clearAllMocks()
  FakeWorker.made = []
  sink.connectScreenBridge.mockReturnValue(BRIDGE)
  vi.stubGlobal('chrome', { runtime: RUNTIME })
  vi.stubGlobal('Worker', FakeWorker)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('takeScreenTurn — 화면 통로 차례 (AC-9703.2 · AC-9704.5 · AC-9705.4)', () => {
  it('AC-9703.2: 쥔 쪽이 없으면 바로 차례다(ready가 곧 풀림). release는 같은 onFree로 leaveScreen을 한 번만 부른다', async () => {
    lane.enterScreen.mockReturnValue(true)
    const turn = takeScreenTurn()
    await expect(turn.ready).resolves.toBeUndefined()
    const onFree = lane.enterScreen.mock.calls[0][0]
    turn.release()
    turn.release()
    expect(lane.leaveScreen).toHaveBeenCalledTimes(1)
    expect(lane.leaveScreen).toHaveBeenCalledWith(onFree)
  })

  it('AC-9706.3: 뒤에서 도는 넣기가 쥐고 있으면 그쪽이 놓을 때(onFree)까지 기다린다', async () => {
    lane.enterScreen.mockReturnValue(false)
    const turn = takeScreenTurn()
    let ready = false
    void turn.ready.then(() => {
      ready = true
    })
    await Promise.resolve()
    expect(ready).toBe(false)
    lane.enterScreen.mock.calls[0][0]()
    await turn.ready
    expect(ready).toBe(true)
    turn.release()
    expect(lane.leaveScreen).toHaveBeenCalledTimes(1)
  })
})

describe('openScreenBridge · openRunLane — 통로 · Worker (AC-9719.2 · helper-direct AC-10804.5)', () => {
  it('AC-9719.2·AC-10804.1: 숫자 명령 통로는 Worker 없이 이 PC chrome.runtime으로 그 자리에서 연다(크롬 허용은 묻지 않음, allowPrompt 거짓)', async () => {
    const bridge = openScreenBridge()
    expect(Object.keys(bridge).sort()).toEqual(['call', 'close', 'hello', 'stream'])
    expect(sink.connectScreenBridge).toHaveBeenCalledWith({ runtime: RUNTIME, allowPrompt: false })
    await expect(bridge.hello()).resolves.toEqual({ state: 'ready' })
    expect(BRIDGE.hello).toHaveBeenCalledTimes(1)
    bridge.close()
    expect(BRIDGE.close).toHaveBeenCalledTimes(1)
  })

  it('AC-9719.2: 확장도 크롬 허용을 알 길도 없으면 runtime undefined로 연다(통로가 no-extension을 준다)', () => {
    vi.stubGlobal('chrome', undefined)
    openScreenBridge()
    expect(sink.connectScreenBridge).toHaveBeenCalledWith({ runtime: undefined, allowPrompt: false })
  })

  it.each(['granted', 'prompt', 'denied'] as const)(
    'AC-10804.5: 확장이 없으면 크롬 허용(%s)을 묻기만 하고 direct로 넘긴다(넣기 화면도 크롬 묻는 창을 띄우지 않음, allowPrompt 거짓)',
    async (state) => {
      vi.stubGlobal('chrome', undefined)
      const loopback = fakeLoopback(state)
      try {
        const bridge = openScreenBridge()
        await bridge.hello()
        expect(sink.connectScreenBridge).toHaveBeenCalledTimes(1)
        expect(sink.connectScreenBridge).toHaveBeenCalledWith({ runtime: undefined, direct: state, allowPrompt: false })
        expect(loopback.request).not.toHaveBeenCalled()
      } finally {
        loopback.restore()
      }
    },
  )

  it('AC-9719.2: 넣기 통로는 새 revisit Worker(모듈)를 만들고 그 Worker를 붙인 통로를 준다. 화면 통로라 yielding은 준 함수를 따른다', async () => {
    let gone = false
    const opened = openRunLane(() => gone)
    expect(FakeWorker.made).toHaveLength(1)
    expect(FakeWorker.made[0].url).toMatch(/revisit\.worker/)
    expect(FakeWorker.made[0].options).toEqual({ type: 'module' })
    expect(sink.connectScreenBridge).toHaveBeenCalledWith({ runtime: RUNTIME, worker: opened.worker, allowPrompt: false })
    await opened.bridge.call('revisit.status', {})
    expect(BRIDGE.call).toHaveBeenCalledWith('revisit.status', {})
    expect(opened.yielding()).toBe(false)
    gone = true
    expect(opened.yielding()).toBe(true)
  })

  it('AC-10804.5: 확장이 없고 크롬 허용이 granted면 넣기 통로도 바로 잇기로 그 Worker를 붙여 연다', async () => {
    vi.stubGlobal('chrome', undefined)
    const loopback = fakeLoopback('granted')
    try {
      const opened = openRunLane(() => false)
      await opened.bridge.hello()
      expect(sink.connectScreenBridge).toHaveBeenCalledWith({ runtime: undefined, worker: opened.worker, direct: 'granted', allowPrompt: false })
    } finally {
      loopback.restore()
    }
  })
})
