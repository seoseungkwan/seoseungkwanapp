import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTicker, type TickAsk } from '../tickClient'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/** 가짜 시계 Worker: 받은 부탁을 적고, ring()으로 tick을 보낸다 */
function fakeWorker() {
  const sent: TickAsk[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
    onerror: null as ((event: unknown) => void) | null,
    terminate: vi.fn(),
    postMessage(ask: TickAsk) {
      sent.push(ask)
    },
  }
  const ring = (data: unknown = { type: 'tick' }) => worker.onmessage?.({ data } as MessageEvent<unknown>)
  return { worker, sent, ring, make: () => worker as unknown as Worker }
}

describe('AC-19112.2 시계 Worker 입구', () => {
  it('AC-19112.2: 시계는 따로 도는 Worker에 간격을 맡기고, 그 Worker가 보낸 tick마다 부른다', () => {
    const { worker, sent, ring, make } = fakeWorker()
    const create = vi.fn(make)
    const ticker = createTicker(create)
    const cb = vi.fn()
    ticker.start(4000, cb)
    expect(sent).toEqual([{ type: 'start', ms: 4000 }])
    ring()
    ring()
    ring({ type: 'other' })
    expect(cb).toHaveBeenCalledTimes(2)
    // 간격을 바꿔도 같은 Worker에 다시 맡긴다
    const next = vi.fn()
    ticker.start(2000, next)
    expect(create).toHaveBeenCalledTimes(1)
    expect(sent).toEqual([
      { type: 'start', ms: 4000 },
      { type: 'start', ms: 2000 },
    ])
    ring()
    expect(next).toHaveBeenCalledTimes(1)
    expect(cb).toHaveBeenCalledTimes(2)
    // 멈추면 Worker를 끝내고, 늦게 온 tick은 버린다
    ticker.stop()
    expect(worker.terminate).toHaveBeenCalledTimes(1)
    ring()
    expect(next).toHaveBeenCalledTimes(1)
    ticker.start(5000, next)
    expect(create).toHaveBeenCalledTimes(2)
  })

  it('AC-19112.2: 간격은 0.25초 ~ 10분 안으로만 맡긴다', () => {
    const { sent, make } = fakeWorker()
    const ticker = createTicker(make)
    ticker.start(10, () => {})
    ticker.start(60 * 60_000, () => {})
    ticker.start(Number.NaN, () => {})
    expect(sent.map((ask) => (ask.type === 'start' ? ask.ms : null))).toEqual([250, 600_000, 4000])
  })

  it('AC-19112.2: Worker를 못 만들거나(없는 브라우저) Worker가 멈추면 화면 시계로 이어 간다', () => {
    vi.useFakeTimers()
    const plain = vi.fn()
    const none = createTicker(null)
    none.start(4000, plain)
    vi.advanceTimersByTime(12_000)
    expect(plain).toHaveBeenCalledTimes(3)
    none.stop()
    vi.advanceTimersByTime(12_000)
    expect(plain).toHaveBeenCalledTimes(3)

    const thrown = vi.fn()
    const failing = createTicker(() => {
      throw new Error('no worker')
    })
    failing.start(2000, thrown)
    vi.advanceTimersByTime(4000)
    expect(thrown).toHaveBeenCalledTimes(2)
    failing.stop()

    const { worker, make } = fakeWorker()
    const lost = vi.fn()
    const dying = createTicker(make)
    dying.start(5000, lost)
    worker.onerror?.({})
    expect(worker.terminate).toHaveBeenCalled()
    vi.advanceTimersByTime(10_000)
    expect(lost).toHaveBeenCalledTimes(2)
    dying.stop()
    vi.advanceTimersByTime(10_000)
    expect(lost).toHaveBeenCalledTimes(2)
  })

  it('AC-19112.2: 시계 Worker 안에서 setInterval로 {type: tick}만 보내고, 다시 맡기면 앞 시계를 끈다', async () => {
    vi.useFakeTimers()
    const posted: unknown[] = []
    const scope: { onmessage: ((event: MessageEvent<TickAsk>) => void) | null; postMessage(message: unknown): void } = {
      onmessage: null,
      postMessage: (message) => posted.push(message),
    }
    vi.stubGlobal('self', scope)
    await import('../tick.worker')
    const send = (data: TickAsk) => scope.onmessage?.({ data } as MessageEvent<TickAsk>)
    send({ type: 'start', ms: 4000 })
    vi.advanceTimersByTime(8000)
    expect(posted).toEqual([{ type: 'tick' }, { type: 'tick' }])
    send({ type: 'start', ms: 1000 })
    vi.advanceTimersByTime(3000)
    expect(posted).toHaveLength(5)
    send({ type: 'stop' })
    vi.advanceTimersByTime(10_000)
    expect(posted).toHaveLength(5)
    send({ type: 'start', ms: 1 })
    vi.advanceTimersByTime(1000)
    expect(posted).toHaveLength(9) // 0.25초보다 잦게는 울리지 않는다
    send({ type: 'stop' })
  })
})
