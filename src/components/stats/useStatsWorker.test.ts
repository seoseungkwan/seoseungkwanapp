// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBridge } from '@/components/claim/useBridge'
import { MIN_HELPER } from '@/lib/bridge/versions'
import { createStatsWorker } from '@/workers/statsClient'
import type { RxGroupDef } from '@/types/analysis'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import type { DateRange } from '@/types/dates'
import type { InjWeekView } from '@/types/injWeek'
import type { PickSet } from '@/types/monthOnce'
import type { RevenueDaysResult } from '@/types/revenue'
import type { BitSectionsView, RxSplitView, StatsLoaded, StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import type { UisMergeReply } from '@/types/uisMerge'
import { errorCodeOf, useStatsWorker } from './useStatsWorker'

// Worker 하나 + 통로 (stats REQ-514 AC-514.3·514.8, design.md TASK-14). 진짜 useBridge·requestLoad에 가짜 chrome.runtime·가짜 Worker만 넣는다.
// 넘기는 값은 모두 가짜다

vi.mock('@/workers/statsClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/workers/statsClient')>()),
  createStatsWorker: vi.fn(),
}))
// 진짜 useBridge를 그대로 돌리고 몇 번 불렸는지만 센다(stats-revenue AC-4108.2: 연결은 하나)
vi.mock('@/components/claim/useBridge', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/claim/useBridge')>()
  return { ...real, useBridge: vi.fn(real.useBridge) }
})

const RANGE = { from: '2026-09-01', to: '2026-11-13' }
const TODAY = '2026-11-13'
const SHA = '0'.repeat(64)
const HELLO = { helperVersion: MIN_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const VIEW: StatsLoaded = {
  range: RANGE,
  covered: { from: RANGE.from, to: '2026-11-12' },
  quality: 'valid',
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  months: [],
  days: [],
  report: { daily: [], monthly: [] },
}
const SPLIT: RxSplitView = { kind: 'none' }

class FakePort implements PortLike {
  sent: Record<string, unknown>[] = []
  disconnected = false
  private messageFns: ((m: unknown) => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  onDisconnect = { addListener: () => undefined }
  postMessage(m: unknown) {
    this.sent.push(m as Record<string, unknown>)
  }
  disconnect() {
    this.disconnected = true
  }
  reply(m: unknown) {
    for (const fn of this.messageFns) fn(m)
  }
  last() {
    return this.sent[this.sent.length - 1]!
  }
}

function fakeChrome() {
  const ports: FakePort[] = []
  const runtime: ChromeRuntimeLike = {
    connect() {
      const port = new FakePort()
      ports.push(port)
      return port
    },
  }
  vi.stubGlobal('chrome', { runtime })
  return { ports, port: () => ports[ports.length - 1]! }
}

function fakeWorker() {
  const sent: StatsWorkerRequest[] = []
  const transfers: Transferable[][] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: StatsWorkerRequest, transfer: Transferable[] = []) => {
      sent.push(message)
      transfers.push(transfer)
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
  return {
    worker,
    sent,
    transfers,
    reply: (data: StatsWorkerMessage) => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>),
  }
}

function drawReady() {
  const chrome = fakeChrome()
  const fake = fakeWorker()
  const view = renderHook(() => useStatsWorker())
  const port = chrome.port()
  act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: HELLO }))
  return { chrome, fake, view, port }
}

// 중괄호를 지우지 않는다: beforeEach가 함수를 돌려주면 시험 뒤 정리 함수로 불린다
beforeEach(() => {
  vi.mocked(createStatsWorker).mockReset()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AC-514.3 Worker 하나와 통로', () => {
  it('AC-514.3 Worker를 하나만 만들어 통로 포트를 넘기고, 통로는 한 번만 붙는다(다시 붙으면 다른 창으로 보일 수 있다)', async () => {
    const { chrome, fake, view } = drawReady()
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
    expect(fake.sent[0]).toEqual({ type: 'bridge-port' })
    expect(fake.transfers[0]).toHaveLength(1)
    expect(chrome.ports).toHaveLength(1)
    await waitFor(() => expect(view.result.current.state).toBe('ready'))
    view.rerender()
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
    expect(chrome.ports).toHaveLength(1)
  })

  it('AC-514.3 화면을 떠나면 Worker를 끝내고 통로를 닫는다', () => {
    const { fake, view, port } = drawReady()
    expect(fake.worker.terminate).not.toHaveBeenCalled()
    view.unmount()
    expect(fake.worker.terminate).toHaveBeenCalledTimes(1)
    expect(port.disconnected).toBe(true)
  })

  it('AC-514.3 엄격 모드로 한 번 내렸다 다시 올려도 살아 있는 새 Worker에 포트가 간다', () => {
    const chrome = fakeChrome()
    const fake = fakeWorker()
    const view = renderHook(() => useStatsWorker(), { wrapper: StrictMode })
    expect(createStatsWorker).toHaveBeenCalledTimes(2)
    expect(fake.worker.terminate).toHaveBeenCalledTimes(1)
    expect(fake.sent.filter((message) => message.type === 'bridge-port')).toHaveLength(2)
    expect(chrome.ports).toHaveLength(2)
    view.unmount()
    expect(fake.worker.terminate).toHaveBeenCalledTimes(2)
  })

  it('AC-514.3 불러오기와 기간 바꿈이 통로 포트를 받은 그 Worker 하나를 쓴다', async () => {
    const { fake, view, port } = drawReady()
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false })
    })
    const request = port.last()
    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await waitFor(() => expect(fake.sent.some((message) => message.type === 'load')).toBe(true))
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })

    act(() => {
      void view.result.current.split({ from: '2026-10-14', to: '2026-11-12' })
    })
    expect(fake.sent.map((message) => message.type)).toEqual(['bridge-port', 'load', 'split'])
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
  })

  it('AC-514.3 Worker를 못 만들어도 화면이 죽지 않고, 불러오기·기간 바꿈이 오류 번호로 끝나며 떠날 때 문제없다', async () => {
    const chrome = fakeChrome()
    vi.mocked(createStatsWorker).mockImplementation(() => {
      throw new Error('가짜 내용')
    })
    const view = renderHook(() => useStatsWorker())
    const port = chrome.port()
    act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: HELLO }))
    await waitFor(() => expect(view.result.current.state).toBe('ready'))

    let failure: unknown = null
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false }).catch((e: unknown) => (failure = e))
    })
    const request = port.last()
    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await waitFor(() => expect(failure).not.toBeNull())
    expect(errorCodeOf(failure)).toBe('E-ANALYZE-FAILED')

    const splitFailure: unknown = await view.result.current.split({ from: '2026-10-14', to: '2026-11-12' }).then(
      () => null,
      (e: unknown) => e,
    )
    expect(errorCodeOf(splitFailure)).toBe('E-ANALYZE-FAILED')
    view.unmount()
  })

  it('AC-514.5 확장이 없는 곳은 상태가 no-extension이다', async () => {
    fakeWorker()
    const view = renderHook(() => useStatsWorker())
    await waitFor(() => expect(view.result.current.state).toBe('no-extension'))
  })

  it('AC-514.3 불러오기 = stream(stats.rows) 끝난 뒤 그 요청 id로 Worker load, 답은 저장 모양뿐이다', async () => {
    const { fake, view, port } = drawReady()
    let answer: StatsLoaded | null = null
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false }).then((loaded) => (answer = loaded))
    })
    const request = port.last()
    expect(request.cmd).toBe('stats.rows')
    expect(request.args).toEqual(RANGE)
    expect(fake.sent.some((message) => message.type === 'load')).toBe(false)

    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await waitFor(() => expect(fake.sent.some((message) => message.type === 'load')).toBe(true))
    const streamId = request.id as string
    expect(fake.sent.at(-1)).toEqual({ type: 'load', streamId, from: RANGE.from, to: RANGE.to, today: TODAY, closeToday: false, groups: [] })

    fake.reply({ type: 'loaded', streamId, view: VIEW })
    await waitFor(() => expect(answer).toEqual(VIEW))
  })

  it('AC-514.8 오늘 진료 끝 표시가 Worker load의 closeToday로 간다', async () => {
    const { fake, view, port } = drawReady()
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: true })
    })
    const request = port.last()
    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await waitFor(() => expect(fake.sent.at(-1)).toMatchObject({ type: 'load', closeToday: true }))
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
  })

  it('AC-514.3 조각은 Worker 포트로만 가고 화면 쪽 값에는 통로 명령이 없다', async () => {
    const { fake, view, port } = drawReady()
    const workerPort = fake.transfers[0]![0] as MessagePort
    const atWorker: unknown[] = []
    workerPort.onmessage = (event) => atWorker.push(event.data)

    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false }).catch(() => undefined)
    })
    const request = port.last()
    act(() => port.reply({ v: 1, id: request.id, type: 'chunk', seq: 0, data: '가짜-차트번호-0001' }))
    await waitFor(() => expect(atWorker).toEqual([{ type: 'chunk', id: request.id, seq: 0, data: '가짜-차트번호-0001' }]))

    for (const name of ['stream', 'call', 'send', 'onProgress']) expect(view.result.current).not.toHaveProperty(name)
    expect(JSON.stringify(view.result.current)).not.toContain('가짜-차트번호')
    workerPort.close()
  })

  it('AC-514.2 기간 바꿈의 처방별 셈은 기간만 Worker로 보낸다', async () => {
    const { fake, view } = drawReady()
    let answer: RxSplitView | null = null
    act(() => {
      void view.result.current.split({ from: '2026-10-14', to: '2026-11-12' }).then((result) => (answer = result))
    })
    const message = fake.sent.at(-1)
    expect(message).toMatchObject({ type: 'split', from: '2026-10-14', to: '2026-11-12' })
    expect(Object.keys(message!).sort()).toEqual(['from', 'streamId', 'to', 'type'])
    fake.reply({ type: 'split-result', streamId: (message as { streamId: string }).streamId, view: SPLIT })
    await waitFor(() => expect(answer).toEqual(SPLIT))
  })
})

// treatment-trend TASK-14: load의 groups는 선택 Promise다. 비트 요청은 그것을 기다리지 않고, Worker load는 풀린 묶음을 싣는다(거절이면 [])
describe('AC-1205.4·AC-1205.7 묶음 넘기기', () => {
  const GROUPS: RxGroupDef[] = [
    { id: 't0123456789abcdef', codes: ['MM101', 'MM102'] },
    { id: 'tfedcba9876543210', codes: ['ESWT1'] },
  ]
  const end = (id: unknown) => ({ v: 1, id, type: 'end', count: 0, bytes: 0, sha256: SHA })
  // 진짜 시계로 한 번 쉬어, 이어 달린 약속을 모두 돌린다
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

  function deferred<T>() {
    let resolve!: (value: T) => void
    let reject!: (reason: unknown) => void
    const promise = new Promise<T>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  const loads = (sent: StatsWorkerRequest[]) => sent.filter((message) => message.type === 'load')

  const unhandled = vi.fn()
  beforeEach(() => {
    unhandled.mockReset()
    process.on('unhandledRejection', unhandled)
  })
  afterEach(() => {
    process.off('unhandledRejection', unhandled)
  })

  it('AC-1205.7 묶음이 풀리기 전에 stats.rows 요청이 바로 나가고, Worker load는 비트 요청이 끝나고 묶음이 풀린 뒤에 그 묶음을 싣고 간다', async () => {
    const { fake, view, port } = drawReady()
    const groups = deferred<readonly RxGroupDef[]>()
    let answer: StatsLoaded | null = null
    const sentBefore = port.sent.length
    act(() => {
      void view.result.current
        .load({ range: RANGE, today: TODAY, closeToday: false, groups: groups.promise })
        .then((loaded) => (answer = loaded))
    })
    expect(port.sent).toHaveLength(sentBefore + 1)
    const request = port.last()
    expect(request.cmd).toBe('stats.rows')
    expect(request.args).toEqual(RANGE)

    act(() => port.reply(end(request.id)))
    await settle()
    expect(loads(fake.sent)).toEqual([]) // 비트 요청은 끝났지만 묶음이 아직이다

    groups.resolve(GROUPS)
    await waitFor(() => expect(loads(fake.sent)).toHaveLength(1))
    const streamId = request.id as string
    expect(fake.sent.at(-1)).toEqual({ type: 'load', streamId, from: RANGE.from, to: RANGE.to, today: TODAY, closeToday: false, groups: GROUPS })

    fake.reply({ type: 'loaded', streamId, view: VIEW })
    await waitFor(() => expect(answer).toEqual(VIEW))
  })

  it('AC-1205.4 묶음이 비트 요청보다 먼저 풀려도 Worker load에는 비트 요청이 끝난 뒤 [{ id, codes }]만 간다(이름 등 다른 칸 없음)', async () => {
    const { fake, view, port } = drawReady()
    const named = GROUPS.map((group) => ({ ...group, name: '가짜 묶음 이름', sortOrder: 0 })) as RxGroupDef[]
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: true, groups: Promise.resolve(named) }).catch(() => undefined)
    })
    const request = port.last()
    expect(request.cmd).toBe('stats.rows')
    await settle()
    expect(loads(fake.sent)).toEqual([]) // 묶음은 풀렸지만 비트 요청이 아직이다

    act(() => port.reply(end(request.id)))
    await waitFor(() => expect(loads(fake.sent)).toHaveLength(1))
    const message = fake.sent.at(-1)!
    expect(message).toEqual({ type: 'load', streamId: request.id, from: RANGE.from, to: RANGE.to, today: TODAY, closeToday: true, groups: GROUPS })
    expect(JSON.stringify(message)).not.toContain('가짜 묶음 이름')
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
  })

  it('AC-1205.7 비트 요청이 끝난 뒤 묶음 읽기가 거절되면 groups: []로 불러오기가 이어진다', async () => {
    const { fake, view, port } = drawReady()
    const groups = deferred<readonly RxGroupDef[]>()
    let answer: StatsLoaded | null = null
    act(() => {
      void view.result.current
        .load({ range: RANGE, today: TODAY, closeToday: false, groups: groups.promise })
        .then((loaded) => (answer = loaded))
    })
    const request = port.last()
    act(() => port.reply(end(request.id)))
    await settle()

    groups.reject(new Error('가짜 내용'))
    await waitFor(() => expect(loads(fake.sent)).toHaveLength(1))
    expect(fake.sent.at(-1)).toEqual({ type: 'load', streamId: request.id, from: RANGE.from, to: RANGE.to, today: TODAY, closeToday: false, groups: [] })
    expect(JSON.stringify(fake.sent)).not.toContain('가짜 내용')

    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
    await waitFor(() => expect(answer).toEqual(VIEW))
    expect(unhandled).not.toHaveBeenCalled()
  })

  it('AC-1205.7 비트 요청이 끝나기 전에 묶음 읽기가 거절돼도 처리되지 않은 거절이 남지 않고, 비트 요청이 끝나면 groups: []로 간다', async () => {
    const { fake, view, port } = drawReady()
    const groups = deferred<readonly RxGroupDef[]>()
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false, groups: groups.promise }).catch(() => undefined)
    })
    const request = port.last()
    expect(request.cmd).toBe('stats.rows')

    groups.reject(new Error('가짜 내용'))
    await settle()
    expect(unhandled).not.toHaveBeenCalled()
    expect(loads(fake.sent)).toEqual([])

    act(() => port.reply(end(request.id)))
    await waitFor(() => expect(loads(fake.sent)).toHaveLength(1))
    expect(fake.sent.at(-1)).toMatchObject({ type: 'load', streamId: request.id, groups: [] })
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
  })

  it('AC-1205.7 비트 요청이 오류로 끝나면 묶음을 기다리지 않고 그 오류 번호로 끝나며, 묶음 거절도 남지 않는다', async () => {
    const { fake, view, port } = drawReady()
    const groups = deferred<readonly RxGroupDef[]>()
    let failure: unknown = null
    act(() => {
      void view.result.current
        .load({ range: RANGE, today: TODAY, closeToday: false, groups: groups.promise })
        .catch((e: unknown) => (failure = e))
    })
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-STATS-TOO-BIG' }))
    await waitFor(() => expect(failure).not.toBeNull())
    expect(errorCodeOf(failure)).toBe('E-STATS-TOO-BIG')

    groups.reject(new Error('가짜 내용'))
    await settle()
    expect(unhandled).not.toHaveBeenCalled()
    expect(loads(fake.sent)).toEqual([])
  })
})

// stats-load-range: 나눠 읽기의 다른 조각은 keep: false로 Worker 메모리를 바꾸지 않는다(AC-3304.1). 입구는 false일 때만 칸을 싣는다
describe('AC-3304.2 load의 keep', () => {
  const NOW = { type: 'load', from: RANGE.from, to: RANGE.to, today: TODAY, closeToday: false, groups: [] }

  async function loadMessage(over: { keep?: boolean; course?: { from: string; to: string }; year?: { from: string; to: string; part: number } }) {
    const { fake, view, port } = drawReady()
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false, ...over })
    })
    const request = port.last()
    expect(request.cmd).toBe('stats.rows')
    expect(request.args).toEqual(RANGE) // 도우미 요청에는 keep이 가지 않는다
    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await waitFor(() => expect(fake.sent.some((message) => message.type === 'load')).toBe(true))
    const message = fake.sent.at(-1)
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
    return { message, streamId: request.id as string }
  }

  it('AC-3304.2: keep: false를 주면 Worker load 메시지에 keep: false가 있다', async () => {
    const { message, streamId } = await loadMessage({ keep: false })
    expect(message).toEqual({ ...NOW, streamId, keep: false })
  })

  it('AC-21803.1: course를 주면 Worker load 메시지에만 실리고 도우미 요청은 그대로다', async () => {
    const course = { from: '2025-10-01', to: '2026-09-30' }
    const { message, streamId } = await loadMessage({ keep: false, course })
    expect(message).toEqual({ ...NOW, streamId, keep: false, course })
  })

  it('AC-21902.8: year를 주면 Worker load 메시지에만 실리고 도우미 요청은 그대로다', async () => {
    const year = { from: '2024-12', to: '2026-11', part: 0 }
    const { message, streamId } = await loadMessage({ keep: false, year })
    expect(message).toEqual({ ...NOW, streamId, keep: false, year })
  })

  it.each([
    ['keep: true', { keep: true }],
    ['keep 없음', {}],
  ])('AC-3304.2: %s이면 Worker load 메시지에 keep 칸이 없다(지금 모양 그대로)', async (_name, over) => {
    const { message, streamId } = await loadMessage(over)
    expect(message).toEqual({ ...NOW, streamId })
    expect('keep' in message!).toBe(false)
  })
})

describe('AC-514.12 답 없이 멈춘 불러오기', () => {
  const LIMIT_MS = 1_200_000
  const CHART = '가짜-차트번호-0001'

  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })

  async function drawReadyWithClock() {
    const drawn = drawReady()
    await advance(0)
    expect(drawn.view.result.current.state).toBe('ready')
    return drawn
  }

  function startLoad(view: ReturnType<typeof drawReady>['view']) {
    const outcome: { answer: StatsLoaded | null; failure: unknown } = { answer: null, failure: null }
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false }).then(
        (loaded) => {
          outcome.answer = loaded
        },
        (error: unknown) => {
          outcome.failure = error
        },
      )
    })
    return outcome
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('AC-514.12 1,199,999ms까지는 포트가 열려 있고 load가 끝나지 않는다. 1,200,000ms에 포트가 닫히고 load가 E-BRIDGE-DISCONNECTED로 거절되며 상태가 disconnected다', async () => {
    const { view, port } = await drawReadyWithClock()
    const outcome = startLoad(view)

    await advance(LIMIT_MS - 1)
    expect(port.disconnected).toBe(false)
    expect(outcome.answer).toBeNull()
    expect(outcome.failure).toBeNull()
    expect(view.result.current.state).toBe('ready')

    await advance(1)
    expect(port.disconnected).toBe(true)
    expect(outcome.answer).toBeNull()
    expect(errorCodeOf(outcome.failure)).toBe('E-BRIDGE-DISCONNECTED')
    expect(view.result.current.state).toBe('disconnected')
  })

  it('AC-21510.3 limitMs를 주면 그때 닫힌다', async () => {
    const { view, port } = await drawReadyWithClock()
    let failure: unknown = null
    act(() => {
      view.result.current.load({ range: RANGE, today: TODAY, closeToday: false, keep: false, limitMs: 180_000 }).catch((error: unknown) => {
        failure = error
      })
    })
    await advance(179_999)
    expect(port.disconnected).toBe(false)
    await advance(1)
    expect(port.disconnected).toBe(true)
    expect(errorCodeOf(failure)).toBe('E-BRIDGE-DISCONNECTED')
  })

  it('AC-514.12 조각이 와도 시계는 stream을 부른 때부터다', async () => {
    const { view, port } = await drawReadyWithClock()
    startLoad(view)
    const request = port.last()
    await advance(LIMIT_MS - 1)
    act(() => port.reply({ v: 1, id: request.id, type: 'chunk', seq: 0, data: CHART }))
    await advance(1)
    expect(port.disconnected).toBe(true)
  })

  it('AC-514.12 닫으면 Worker 포트에 abort가 가서 모으던 조각을 버린다', async () => {
    const { fake, view, port } = await drawReadyWithClock()
    const workerPort = fake.transfers[0]![0] as MessagePort
    const atWorker: unknown[] = []
    workerPort.onmessage = (event) => atWorker.push(event.data)
    startLoad(view)
    const request = port.last()

    await advance(LIMIT_MS)
    vi.useRealTimers()
    await waitFor(() => expect(atWorker).toContainEqual({ type: 'abort', id: request.id, code: 'E-BRIDGE-DISCONNECTED' }))
    workerPort.close()
  })

  it('AC-514.12 그 뒤 옛 포트로 chunk·end가 와도 Worker에 load 일이 가지 않는다', async () => {
    const { fake, view, port } = await drawReadyWithClock()
    const outcome = startLoad(view)
    const request = port.last()
    await advance(LIMIT_MS)
    expect(port.disconnected).toBe(true)

    act(() => {
      port.reply({ v: 1, id: request.id, type: 'chunk', seq: 0, data: CHART })
      port.reply({ v: 1, id: request.id, type: 'end', count: 1, bytes: 0, sha256: SHA })
    })
    await advance(0)

    expect(fake.sent.some((message) => message.type === 'load')).toBe(false)
    expect(outcome.answer).toBeNull()
    expect(errorCodeOf(outcome.failure)).toBe('E-BRIDGE-DISCONNECTED')
  })

  it('AC-514.12 한도 전에 end가 오면 시계가 멈춰 1,200,000ms가 지나도 포트가 닫히지 않는다', async () => {
    const { fake, view, port } = await drawReadyWithClock()
    const outcome = startLoad(view)
    const request = port.last()
    expect(vi.getTimerCount()).toBe(1)
    await advance(LIMIT_MS - 1)

    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await advance(0)
    expect(fake.sent.at(-1)).toMatchObject({ type: 'load', streamId: request.id })
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
    await advance(0)
    expect(outcome.answer).toEqual(VIEW)
    expect(vi.getTimerCount()).toBe(0)

    await advance(LIMIT_MS)
    expect(port.disconnected).toBe(false)
    expect(view.result.current.state).toBe('ready')
  })

  it('AC-514.12 한도 전에 요청이 오류로 끝나면 시계가 멈춰, 다음 불러오기가 앞 시계에 닫히지 않는다', async () => {
    const { view, port } = await drawReadyWithClock()
    const first = startLoad(view)
    expect(vi.getTimerCount()).toBe(1)
    await advance(600_000)
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-STATS-TOO-BIG' }))
    await advance(0)
    expect(errorCodeOf(first.failure)).toBe('E-STATS-TOO-BIG')
    expect(vi.getTimerCount()).toBe(0)

    startLoad(view)
    await advance(600_000) // 앞 시계가 남았다면 여기서 닫힌다
    expect(port.disconnected).toBe(false)
    await advance(599_999)
    expect(port.disconnected).toBe(false)
    await advance(1) // 다음 불러오기의 20분
    expect(port.disconnected).toBe(true)
  })

  it('AC-514.12 화면을 떠나면 20분 시계가 남지 않는다', async () => {
    const { view } = await drawReadyWithClock()
    startLoad(view)
    expect(vi.getTimerCount()).toBe(1)

    view.unmount()
    await advance(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('AC-514.12 [다시 확인] → 포트가 하나 더 생기고 Worker는 그대로 하나다', async () => {
    const { chrome, fake, view, port } = await drawReadyWithClock()
    startLoad(view)
    await advance(LIMIT_MS)
    expect(view.result.current.state).toBe('disconnected')

    act(() => view.result.current.retry())

    expect(chrome.ports).toHaveLength(2)
    const second = chrome.port()
    expect(second).not.toBe(port)
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
    expect(fake.worker.terminate).not.toHaveBeenCalled()
    expect(fake.sent.filter((message) => message.type === 'bridge-port')).toHaveLength(2)

    act(() => second.reply({ v: 1, id: second.last().id, type: 'result', data: HELLO }))
    await advance(0)
    expect(view.result.current.state).toBe('ready')
  })

  it('AC-514.12 한도로 닫힌 뒤 [다시 확인]하고 다시 불러오면 새 시계다', async () => {
    const { chrome, view, port } = await drawReadyWithClock()
    startLoad(view)
    await advance(LIMIT_MS)
    expect(port.disconnected).toBe(true)

    act(() => view.result.current.retry())
    const second = chrome.port()
    expect(second).not.toBe(port)
    act(() => second.reply({ v: 1, id: second.last().id, type: 'result', data: HELLO }))
    await advance(0)
    expect(view.result.current.state).toBe('ready')
    expect(vi.getTimerCount()).toBe(0) // 앞 시계가 남아 있지 않다

    const outcome = startLoad(view)
    expect(second.last().cmd).toBe('stats.rows')
    await advance(LIMIT_MS - 1)
    expect(second.disconnected).toBe(false)
    expect(outcome.failure).toBeNull()

    await advance(1)
    expect(second.disconnected).toBe(true)
    expect(errorCodeOf(outcome.failure)).toBe('E-BRIDGE-DISCONNECTED')
    expect(view.result.current.state).toBe('disconnected')
  })
})

describe('오류 번호', () => {
  it('AC-514.3 통로·Worker 오류의 번호를 그대로 쓴다', async () => {
    const { view, port } = drawReady()
    let failure: unknown = null
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false }).catch((e: unknown) => (failure = e))
    })
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-STATS-TOO-BIG' }))
    await waitFor(() => expect(failure).not.toBeNull())
    expect(errorCodeOf(failure)).toBe('E-STATS-TOO-BIG')
  })

  it('AC-514.3 표에 없는 글자나 다른 예외의 내용은 옮기지 않는다', () => {
    expect(errorCodeOf(new Error('가짜 내용'))).toBe('E-ANALYZE-FAILED')
    expect(errorCodeOf({ code: '가짜 내용' })).toBe('E-ANALYZE-FAILED')
    expect(errorCodeOf(null)).toBe('E-ANALYZE-FAILED')
  })
})

// stats-bit-sections: 고른 기간의 세 칸 보기(환자 구성·시간대별 접수·원장님별)는 Worker 메모리의 접수 줄로 센다
describe('AC-2702.3 세 칸 보기 묻기', () => {
  const PERIOD = { from: '2026-10-14', to: '2026-11-12' }
  const PREVIOUS = { from: '2026-09-14', to: '2026-10-13' }

  it('AC-2702.3 기간 바꿈의 세 칸 보기는 기간과 견줄 기간(from·to)만 Worker로 보내고 받은 보기를 돌려준다', async () => {
    const { fake, view } = drawReady()
    let answer: BitSectionsView | null = null
    const previous = { ...PREVIOUS, name: '지난 30일', why: '지난 30일', label: '가짜' }
    act(() => {
      void view.result.current.sections({ ...PERIOD, previous }).then((result) => (answer = result))
    })
    const message = fake.sent.at(-1)
    expect(message).toMatchObject({ type: 'sections', ...PERIOD, previous: PREVIOUS })
    expect(Object.keys(message!).sort()).toEqual(['from', 'previous', 'streamId', 'to', 'type'])
    fake.reply({ type: 'sections-result', streamId: (message as { streamId: string }).streamId, view: { kind: 'old-helper' } })
    await waitFor(() => expect(answer).toEqual({ kind: 'old-helper' }))
  })

  it('AC-2702.3 견줄 기간 없이 물으면 previous: null이 간다', () => {
    const { fake, view } = drawReady()
    act(() => {
      void view.result.current.sections(PERIOD).catch(() => undefined)
    })
    expect(fake.sent.at(-1)).toMatchObject({ type: 'sections', ...PERIOD, previous: null })
  })

  it('AC-2702.3 불러오기·처방별·세 칸이 통로 포트를 받은 그 Worker 하나를 쓴다', async () => {
    const { fake, view, port } = drawReady()
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false })
    })
    const request = port.last()
    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await waitFor(() => expect(fake.sent.some((message) => message.type === 'load')).toBe(true))
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
    act(() => {
      void view.result.current.split(PERIOD)
      void view.result.current.sections({ ...PERIOD, previous: PREVIOUS })
    })
    expect(fake.sent.map((message) => message.type)).toEqual(['bridge-port', 'load', 'split', 'sections'])
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
  })

  it('AC-2702.3 Worker를 못 만들어도 세 칸 묻기가 오류 번호로 끝난다', async () => {
    const chrome = fakeChrome()
    vi.mocked(createStatsWorker).mockImplementation(() => {
      throw new Error('가짜 내용')
    })
    const view = renderHook(() => useStatsWorker())
    const port = chrome.port()
    act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: HELLO }))
    await waitFor(() => expect(view.result.current.state).toBe('ready'))
    const failure: unknown = await view.result.current.sections(PERIOD).then(
      () => null,
      (e: unknown) => e,
    )
    expect(errorCodeOf(failure)).toBe('E-ANALYZE-FAILED')
    view.unmount()
  })

  it('AC-2702.3 sections는 다시 그려도 같은 함수다(화면 effect가 기간이 바뀔 때만 다시 묻게)', () => {
    const { view } = drawReady()
    const first = view.result.current.sections
    view.rerender()
    expect(view.result.current.sections).toBe(first)
  })
})

// stats-revenue TASK-6: 매출 빈 날 읽기(revenue.days)는 통계가 쥔 같은 useBridge 연결의 call로 묻는다.
// 매출을 따로 useBridge로 붙이면 확장이 다른 창(E-BRIDGE-BUSY)으로 본다(design.md 위험 4). 답은 모두 지어낸 값이다
describe('AC-4108.2 매출은 같은 비트 연결로', () => {
  const DAY = '2026-11-12'
  const ANSWER: RevenueDaysResult = {
    days: [
      {
        date: DAY,
        visits: 80,
        newPatients: 6,
        returnVisits: 74,
        total: 4_100_000,
        insurer: 2_000_000,
        noncovered: 1_300_000,
        copay: 600_000,
        otherTotal: 200_000,
        cash: 300_000,
        card: 1_700_000,
        transfer: 100_000,
        receivableIn: 0,
        unconfirmed: false,
        splitUnconfirmed: false,
      },
    ],
    codes: [{ code: 'MM101', name: '가짜처방', count: 12, amount: 540_000 }],
    dayCodes: [[DAY, 'MM101', 12, 540_000]],
  }

  it('AC-4108.2: revenueDays는 통계 불러오기와 같은 포트로 revenue.days {from, to}만 묻고 검사한 답을 돌려준다(두 번째 연결 없음)', async () => {
    const { chrome, fake, view, port } = drawReady()
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false })
    })
    const rows = port.last()
    expect(rows.cmd).toBe('stats.rows')
    act(() => port.reply({ v: 1, id: rows.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await waitFor(() => expect(fake.sent.some((message) => message.type === 'load')).toBe(true))
    fake.reply({ type: 'loaded', streamId: rows.id as string, view: VIEW })

    // 화면이 넘기는 범위 객체에 다른 칸이 붙어 있어도 도우미에는 from·to만 간다
    const range = { from: DAY, to: DAY, name: '가짜 이름' } as DateRange
    let answer: RevenueDaysResult | null = null
    act(() => {
      void view.result.current.revenueDays(range).then((result) => (answer = result))
    })
    const request = port.last()
    expect(request.cmd).toBe('revenue.days')
    expect(request.args).toEqual({ from: DAY, to: DAY })
    act(() => port.reply({ v: 1, id: request.id, type: 'result', data: ANSWER }))
    await waitFor(() => expect(answer).toEqual(ANSWER))

    expect(chrome.ports).toHaveLength(1)
    expect(port.disconnected).toBe(false)
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
    // 매출 답은 화면 쪽 call 답이라 Worker로 가지 않는다
    expect(fake.sent.map((message) => message.type)).toEqual(['bridge-port', 'load'])
  })

  it('AC-4108.2: 도우미가 오류 번호로 답하면 revenueDays는 그 번호로 거절한다(매출 읽기 차례가 번호로 가른다)', async () => {
    const { view, port } = drawReady()
    let failure: unknown = null
    act(() => {
      void view.result.current.revenueDays({ from: DAY, to: DAY }).catch((e: unknown) => (failure = e))
    })
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-BIT-READ-FAILED' }))
    await waitFor(() => expect(failure).not.toBeNull())
    expect(errorCodeOf(failure)).toBe('E-BIT-READ-FAILED')
  })

  it('AC-4108.2: 답 모양이 틀리면(넷째 열쇠) E-BRIDGE-BAD-REPLY로 거절하고 받은 글자는 거절에 담지 않는다', async () => {
    const { view, port } = drawReady()
    let failure: unknown = null
    act(() => {
      void view.result.current.revenueDays({ from: DAY, to: DAY }).catch((e: unknown) => (failure = e))
    })
    act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: { ...ANSWER, chart: '가짜-차트번호-0001' } }))
    await waitFor(() => expect(failure).not.toBeNull())
    expect(errorCodeOf(failure)).toBe('E-BRIDGE-BAD-REPLY')
    expect(JSON.stringify(failure)).not.toContain('가짜-차트번호')
  })

  it('AC-4108.2: useBridge는 그릴 때마다 한 번만 불린다(매출이 따로 연결을 붙이지 않는다)', async () => {
    vi.mocked(useBridge).mockClear()
    const chrome = fakeChrome()
    fakeWorker()
    let renders = 0
    const view = renderHook(() => {
      renders++
      return useStatsWorker()
    })
    const port = chrome.port()
    act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: HELLO }))
    await waitFor(() => expect(view.result.current.state).toBe('ready'))
    act(() => {
      void view.result.current.revenueDays({ from: DAY, to: DAY }).catch(() => undefined)
    })
    expect(vi.mocked(useBridge).mock.calls).toHaveLength(renders)
    expect(chrome.ports).toHaveLength(1)
  })

  it('AC-4108.2: revenueDays는 다시 그려도 같은 함수다(화면이 매출 훅에 넘겨도 다시 읽지 않게)', () => {
    const { view } = drawReady()
    const first = view.result.current.revenueDays
    view.rerender()
    expect(view.result.current.revenueDays).toBe(first)
  })

  it('AC-4108.2: 통계 훅 소스에서 useBridge 부르기는 한 곳뿐이다', () => {
    const text = readFileSync(join(process.cwd(), 'src/components/stats/useStatsWorker.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1')
    expect(text.match(/useBridge\(/g)).toHaveLength(1)
    expect(text).toContain("'revenue.days'")
  })
})

describe('first90 AC-4407.1 도우미 판', () => {
  it('AC-4407.1 연결 전에는 helperVersion이 null이고, hello 뒤에는 hello의 도우미 판이다', async () => {
    const chrome = fakeChrome()
    fakeWorker()
    const view = renderHook(() => useStatsWorker())
    expect(view.result.current.helperVersion).toBeNull()
    const port = chrome.port()
    act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: { ...HELLO, helperVersion: '0.7.0' } }))
    await waitFor(() => expect(view.result.current.helperVersion).toBe('0.7.0'))
  })
})

// 통계 합계 저장(admin-view REQ-8018 AC-8018.4): 불러오기에 수납일지 Block·물리치료 묶음 정의를 실으면 Worker load 메시지의 sunap으로 간다(도우미 요청에는 안 감)
describe('AC-8018.4 load의 sunap', () => {
  const NOW = { type: 'load', from: RANGE.from, to: RANGE.to, today: TODAY, closeToday: false, groups: [] }
  const SUNAP = {
    block: { id: 't00000000000000a1', codes: ['MM042'], name: '가짜 블록', sortOrder: 0 },
    pt: { id: 't00000000000000a2', codes: ['B4001'], out: ['ZZ999'], name: '가짜 물리치료', sortOrder: 1 },
  }

  async function loadMessage(over: { sunap?: typeof SUNAP | null }) {
    const { fake, view, port } = drawReady()
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false, ...over })
    })
    const request = port.last()
    expect(request.cmd).toBe('stats.rows')
    expect(request.args).toEqual(RANGE) // 도우미 요청에는 묶음 정의가 가지 않는다
    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await waitFor(() => expect(fake.sent.some((message) => message.type === 'load')).toBe(true))
    const message = fake.sent.at(-1)
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
    return { message, streamId: request.id as string }
  }

  it('AC-8018.4: sunap을 주면 Worker load 메시지에 열쇠·코드(빼는 처방)만 실린다(이름·차례 없음)', async () => {
    const { message, streamId } = await loadMessage({ sunap: SUNAP })
    expect(message).toEqual({
      ...NOW,
      streamId,
      sunap: { block: { id: SUNAP.block.id, codes: ['MM042'] }, pt: { id: SUNAP.pt.id, codes: ['B4001'], out: ['ZZ999'] } },
    })
    expect(JSON.stringify(message)).not.toContain('가짜')
  })

  it.each([
    ['sunap: null', { sunap: null }],
    ['sunap 없음', {}],
  ])('AC-8018.4: %s이면 Worker load 메시지에 sunap 칸이 없다(지금 모양 그대로)', async (_name, over) => {
    const { message, streamId } = await loadMessage(over)
    expect(message).toEqual({ ...NOW, streamId })
    expect('sunap' in message!).toBe(false)
  })
})

// 1회 신환 환자(rx-month-once AC-4303.2): 통계 화면이 누를 때 읽은 고른 처방 묶음(picks, 거절하지 않는 약속)을 load에 넘기면
// Worker load에 monthOnce: { picks }가 간다. 비트 요청(stats.rows)은 picks를 기다리지 않고 도우미에는 아무것도 더하지 않는다. 열쇠·코드는 지어낸 값이다
describe('AC-4303.2 load의 picks', () => {
  const NOW = { type: 'load', from: RANGE.from, to: RANGE.to, today: TODAY, closeToday: false, groups: [] }
  const SET: PickSet = { key: 't0123456789abcdef', codes: ['A100', 'B200'] }
  const loads = (sent: StatsWorkerRequest[]) => sent.filter((message) => message.type === 'load')
  // 진짜 시계로 한 번 쉬어, 이어 달린 약속을 모두 돌린다
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })

  async function loadMessage(over: { picks?: Promise<PickSet | null> }) {
    const { fake, view, port } = drawReady()
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false, ...over })
    })
    const request = port.last()
    expect(request.cmd).toBe('stats.rows')
    expect(request.args).toEqual(RANGE) // 도우미 요청에는 고른 처방이 가지 않는다
    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await waitFor(() => expect(loads(fake.sent)).toHaveLength(1))
    const message = fake.sent.at(-1)
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
    return { message, streamId: request.id as string }
  }

  it('AC-4303.2: picks가 고른 처방 묶음으로 풀리면 Worker load 메시지에 monthOnce: { picks: { key, codes } }가 있다', async () => {
    const { message, streamId } = await loadMessage({ picks: Promise.resolve(SET) })
    expect(message).toEqual({ ...NOW, streamId, monthOnce: { picks: SET } })
  })

  it('AC-4303.2: picks가 null(고른 처방 없음·못 읽음)로 풀리면 monthOnce: { picks: null }이다', async () => {
    const { message, streamId } = await loadMessage({ picks: Promise.resolve(null) })
    expect(message).toEqual({ ...NOW, streamId, monthOnce: { picks: null } })
  })

  it('AC-4303.2: picks를 주지 않으면 Worker load 메시지에 monthOnce 칸이 없다(지금 모양 그대로)', async () => {
    const { message, streamId } = await loadMessage({})
    expect(message).toEqual({ ...NOW, streamId })
    expect('monthOnce' in message!).toBe(false)
  })

  it('AC-4303.2: picks가 풀리기 전에 stats.rows 요청이 바로 나가고, Worker load는 비트 요청이 끝나고 picks가 풀린 뒤에 간다', async () => {
    const { fake, view, port } = drawReady()
    let resolvePicks!: (set: PickSet | null) => void
    const picks = new Promise<PickSet | null>((resolve) => (resolvePicks = resolve))
    let answer: StatsLoaded | null = null
    const sentBefore = port.sent.length
    act(() => {
      void view.result.current.load({ range: RANGE, today: TODAY, closeToday: false, picks }).then((loaded) => (answer = loaded))
    })
    expect(port.sent).toHaveLength(sentBefore + 1)
    const request = port.last()
    expect(request.cmd).toBe('stats.rows')
    act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
    await settle()
    expect(loads(fake.sent)).toEqual([]) // 비트 요청은 끝났지만 고른 처방이 아직이다

    resolvePicks(SET)
    await waitFor(() => expect(loads(fake.sent)).toHaveLength(1))
    expect(fake.sent.at(-1)).toEqual({ ...NOW, streamId: request.id, monthOnce: { picks: SET } })
    fake.reply({ type: 'loaded', streamId: request.id as string, view: VIEW })
    await waitFor(() => expect(answer).toEqual(VIEW))
  })
})

// 주차별 주사치료 현황(inj-week AC-8401.1): [보고] 탭 카드가 달 목록·묶음 열쇠로 묻는다. 답은 원장님 이름·달·숫자뿐이다. 묶음 열쇠·이름은 지어낸 값이다
describe('AC-8401.1 주차별 주사치료 현황 묻기', () => {
  const ASKED = { months: ['2026-09', '2026-10'], group: 't00000000000000e1' }

  it('AC-8401.1 injWeek는 달 목록·묶음 열쇠만 Worker로 보내고 받은 보기를 돌려준다', async () => {
    const { fake, view } = drawReady()
    let answer: InjWeekView | null = null
    const extra = { ...ASKED, name: '가짜 주사 묶음', codes: ['MM042'] }
    act(() => {
      void view.result.current.injWeek(extra).then((result) => (answer = result))
    })
    const message = fake.sent.at(-1)
    expect(message).toMatchObject({ type: 'inj-week', ...ASKED })
    expect(Object.keys(message!).sort()).toEqual(['group', 'months', 'streamId', 'type'])
    expect(JSON.stringify(message)).not.toContain('가짜')
    fake.reply({ type: 'inj-week-result', streamId: (message as { streamId: string }).streamId, view: { kind: 'no-group' } })
    await waitFor(() => expect(answer).toEqual({ kind: 'no-group' }))
  })

  it('AC-8401.1 불러오기·세 칸·주차별이 통로 포트를 받은 그 Worker 하나를 쓴다', async () => {
    const { fake, view } = drawReady()
    act(() => {
      void view.result.current.sections(RANGE).catch(() => undefined)
      void view.result.current.injWeek(ASKED).catch(() => undefined)
    })
    expect(fake.sent.map((message) => message.type)).toEqual(['bridge-port', 'sections', 'inj-week'])
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
  })

  it('AC-8401.8 Worker를 못 만들어도 주차별 묻기가 오류 번호로 끝난다', async () => {
    const chrome = fakeChrome()
    vi.mocked(createStatsWorker).mockImplementation(() => {
      throw new Error('가짜 내용')
    })
    const view = renderHook(() => useStatsWorker())
    const port = chrome.port()
    act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: HELLO }))
    await waitFor(() => expect(view.result.current.state).toBe('ready'))
    const failure: unknown = await view.result.current.injWeek(ASKED).then(
      () => null,
      (e: unknown) => e,
    )
    expect(errorCodeOf(failure)).toBe('E-ANALYZE-FAILED')
    view.unmount()
  })

  it('AC-8401.1 injWeek는 다시 그려도 같은 함수다(화면 effect가 달·묶음이 바뀔 때만 다시 묻게)', () => {
    const { view } = drawReady()
    const first = view.result.current.injWeek
    view.rerender()
    expect(view.result.current.injWeek).toBe(first)
  })
})

// 통계 카드 새 합계(spec stats-board AC-10007.1·AC-10024.1, design.md §4): 화면이 기간·견줄 기간·오늘·예약(차트·날·시행자·종류·상태·만든 날)을
// Worker 'board' 일에 넘기고 합계(BoardTotals)만 받는다. 예약은 Worker로만 가고 화면 다른 칸(이름·메모)은 가지 않는다. 값은 모두 지어낸 것이다
describe('AC-10007.1 통계 카드 합계 묻기(board)', () => {
  const chartLike = () => ['7', '00003'].join('')
  const APPT = { chart: chartLike(), day: '2026-11-02', staff: 's1', kind: 'k1', state: 'came' as const, made: '2026-10-30' }
  const ASKED = { from: '2026-10-14', to: '2026-11-12', previous: { from: '2026-09-14', to: '2026-10-13' }, today: TODAY, appts: [APPT] }
  const TOTALS = { v: 1 as const, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }

  it('AC-10007.1·AC-10024.1: board는 기간·견줄 기간·오늘·예약 여섯 칸만 Worker로 보내고 받은 합계를 돌려준다', async () => {
    const { fake, view } = drawReady()
    let answer: unknown = 'none'
    const extra = { ...ASKED, name: '가짜 이름', appts: [{ ...APPT, name: '가짜 환자', memo: '가짜 메모' }] }
    act(() => {
      void view.result.current.board(extra).then((result) => (answer = result))
    })
    const message = fake.sent.at(-1) as Record<string, unknown>
    expect(message).toMatchObject({ type: 'board', ...ASKED })
    expect(Object.keys(message).sort()).toEqual(['appts', 'from', 'previous', 'stay', 'streamId', 'to', 'today', 'type'])
    expect(JSON.stringify(message)).not.toContain('가짜')
    fake.reply({ type: 'board-result', streamId: message.streamId as string, totals: TOTALS })
    await waitFor(() => expect(answer).toEqual(TOTALS))
  })

  it('AC-10007.1: 견줄 기간을 주지 않으면 previous null, 예약을 주지 않으면 빈 목록이다', async () => {
    const { fake, view } = drawReady()
    act(() => {
      void view.result.current.board({ from: ASKED.from, to: ASKED.to, today: TODAY }).catch(() => undefined)
    })
    expect(fake.sent.at(-1)).toMatchObject({ type: 'board', previous: null, appts: [] })
  })

  // 환자가 머문 시간(spec new-stay AC-10903.2 · design.md '묻기 잇기'): board 손잡이는 고른 처방 코드(볼 · 뺄)를 그대로 Worker 묻기에 싣는다
  it('AC-10903.2: board에 준 고른 처방 코드가 Worker 묻기의 stay로 가고, 주지 않으면 빈 코드다', () => {
    const { fake, view } = drawReady()
    act(() => {
      void view.result.current.board({ ...ASKED, stay: { view: ['MM042'], skip: ['DS060'] } }).catch(() => undefined)
    })
    expect(fake.sent.at(-1)).toMatchObject({ type: 'board', stay: { view: ['MM042'], skip: ['DS060'] } })
    act(() => {
      void view.result.current.board(ASKED).catch(() => undefined)
    })
    expect(fake.sent.at(-1)).toMatchObject({ type: 'board', stay: { view: [], skip: [] } })
  })

  it('AC-10007.1: 세 칸·board가 통로 포트를 받은 그 Worker 하나를 쓰고, 다시 그려도 같은 함수다', () => {
    const { fake, view } = drawReady()
    const first = view.result.current.board
    act(() => {
      void view.result.current.sections(RANGE).catch(() => undefined)
      void view.result.current.board(ASKED).catch(() => undefined)
    })
    expect(fake.sent.map((message) => message.type)).toEqual(['bridge-port', 'sections', 'board'])
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
    view.rerender()
    expect(view.result.current.board).toBe(first)
  })
})

// 의사랑 합치기(specs/uis-merge design.md §1 · §9, TASK-15): 통계 탭이 파일 바이트만(이름 없이) 같은 통계 Worker에 uis-merge로 보내고
// 숫자뿐인 답을 받는다. [의사랑 합본 받기]는 uis-hapbon으로 바이트 · 이름을 받는다. 값은 모두 지어낸 것이다
describe('AC-11109.1·AC-11113.2 의사랑 합치기 · 합본 받기(uisMerge · uisHapbon)', () => {
  const REPLY: UisMergeReply = {
    files: [{ status: 'read', kind: 'codes', count: 1 }],
    notices: [],
    coverage: { kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 1, worked: [], range: null },
    codes: ['PT01'],
    range: null,
    save: { stats: [], revenue: [], periods: [], refused: [] },
    rxPeriods: [],
    codeDays: [],
    view: null,
  }
  const file = (bytes: number[]) => new File([new Uint8Array(bytes)], '가짜환자_처방기록.xls')
  const lastOf = (fake: ReturnType<typeof fakeWorker>, type: string) => {
    const at = fake.sent.findLastIndex((message) => message.type === type)
    return { message: fake.sent[at] as Record<string, unknown> & { streamId: string; files?: unknown[] }, transfer: fake.transfers[at] }
  }

  it('AC-11109.1: uisMerge는 같은 통계 Worker에 바이트(transfer) · 오늘 · 오늘 진료 끝 · 묶음만 보내고(파일 이름 없음) 받은 답을 돌려준다', async () => {
    const { fake, view } = drawReady()
    const groups: RxGroupDef[] = [{ id: 't00000000000000a1', codes: ['MM042'] }]
    let answer: unknown = 'none'
    act(() => {
      void view.result.current.uisMerge({ files: [file([1, 2]), file([3])], today: TODAY, closeToday: true, groups: Promise.resolve(groups) }).then((reply) => (answer = reply))
    })
    await waitFor(() => expect(fake.sent.some((message) => message.type === 'uis-merge')).toBe(true))
    const { message, transfer } = lastOf(fake, 'uis-merge')
    expect(message).toMatchObject({ type: 'uis-merge', today: TODAY, closeToday: true, groups })
    expect(message.files).toHaveLength(2)
    expect(transfer).toHaveLength(2)
    expect(JSON.stringify(message)).not.toContain('가짜')
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
    fake.reply({ type: 'uis-merged', streamId: message.streamId, reply: REPLY })
    await waitFor(() => expect(answer).toEqual(REPLY))
  })

  it('AC-11109.1: 고른 처방(picks)을 주면 monthOnce로 싣고, 묶음 · 고른 처방 읽기가 거절이면 없이 센다', async () => {
    const { fake, view } = drawReady()
    const picks: PickSet = { key: 'k1', codes: ['MM042'] }
    act(() => {
      void view.result.current.uisMerge({ files: [file([1])], today: TODAY, closeToday: false, groups: Promise.reject(new Error('가짜')), picks: Promise.resolve(picks) }).catch(() => undefined)
    })
    await waitFor(() => expect(fake.sent.some((message) => message.type === 'uis-merge')).toBe(true))
    expect(lastOf(fake, 'uis-merge').message).toMatchObject({ groups: [], monthOnce: { picks } })
    act(() => {
      void view.result.current.uisMerge({ files: [file([1])], today: TODAY, closeToday: false, picks: Promise.reject(new Error('가짜')) }).catch(() => undefined)
    })
    await waitFor(() => expect(fake.sent.filter((message) => message.type === 'uis-merge')).toHaveLength(2))
    expect(lastOf(fake, 'uis-merge').message).toMatchObject({ monthOnce: { picks: null } })
  })

  it('AC-11109.6: 100개 넘는 파일이면 Worker에 보내지 않고 E-UIS-TOO-MANY', async () => {
    const { fake, view } = drawReady()
    const files = Array.from({ length: 101 }, () => file([1]))
    const failure: unknown = await view.result.current.uisMerge({ files, today: TODAY, closeToday: false }).then(
      () => null,
      (e: unknown) => e,
    )
    expect(errorCodeOf(failure)).toBe('E-UIS-TOO-MANY')
    expect(fake.sent.some((message) => message.type === 'uis-merge')).toBe(false)
  })

  it('AC-11113.2: uisHapbon은 오늘 · 지금 시각만 보내고 바이트 · 이름을 돌려준다', async () => {
    const { fake, view } = drawReady()
    let answer: unknown = 'none'
    act(() => {
      void view.result.current.uisHapbon({ today: TODAY, nowHm: '09:30' }).then((made) => (answer = made))
    })
    const { message } = lastOf(fake, 'uis-hapbon')
    expect(message).toMatchObject({ type: 'uis-hapbon', today: TODAY, nowHm: '09:30' })
    const bytes = new Uint8Array([80, 75]).buffer
    fake.reply({ type: 'uis-hapbon-result', streamId: message.streamId, bytes, fileName: '의사랑합본_20261101-20261130.xlsx' })
    await waitFor(() => expect(answer).toEqual({ bytes, fileName: '의사랑합본_20261101-20261130.xlsx' }))
  })

  it('AC-11109.1: uisMerge · uisHapbon은 다시 그려도 같은 함수다', () => {
    const { view } = drawReady()
    const { uisMerge, uisHapbon } = view.result.current
    view.rerender()
    expect(view.result.current.uisMerge).toBe(uisMerge)
    expect(view.result.current.uisHapbon).toBe(uisHapbon)
  })
})
