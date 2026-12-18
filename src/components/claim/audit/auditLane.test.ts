import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'

const helper = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('@/lib/helperLink/connect', () => ({ openHelper: helper.open }))
import { enterBackground } from '@/components/claim/bitLane'
import { withLane } from './auditLane'

const worker = {} as Worker
const NOV = { from: '2026-10-30', to: '2026-11-30' }
const OCT = { from: '2026-09-30', to: '2026-10-31' }
function lane() {
  const made = {
    hello: vi.fn(async () => ({ state: 'ready' })),
    call: vi.fn(async () => ({ days: [{ date: '2026-11-02', visits: 3, memoInBit: 0 }] })),
    stream: vi.fn(async (_: string, args: { to: string }) => ({ id: `s-${args.to}`, count: 1 })),
    close: vi.fn(),
  }
  helper.open.mockReturnValue(made)
  return made
}
const codeOf = (run: Promise<unknown>) => run.then(() => 'ok', (error: unknown) => (error instanceof BridgeError ? error.code : 'other'))
/** 다른 일(저절로 올리기)이 통로를 잡을 수 있나 */
const laneIsFree = () => {
  const free = enterBackground(() => undefined)
  free?.()
  return free !== null
}
beforeEach(() => helper.open.mockReset())
afterEach(() => vi.useRealTimers())

describe('살펴보기가 도우미에 묻는 길', () => {
  it('AC-15302.4: 달이 여럿이어도 통로를 한 번만 열고, 다 읽으면 한 번 닫고 놓는다', async () => {
    const made = lane()
    const ids = await withLane(worker, new AbortController().signal, async ({ days, month }) => {
      expect(await days({ from: '2026-10-01', to: '2026-11-30' })).toEqual([{ date: '2026-11-02', visits: 3, memoInBit: 0 }])
      const read = [await month(NOV), await month(OCT)]
      expect(made.close).not.toHaveBeenCalled()
      expect(laneIsFree()).toBe(false)
      return read
    })
    expect(ids).toEqual(['s-2026-11-30', 's-2026-10-31'])
    expect(helper.open.mock.calls).toEqual([[{ allowPrompt: false, worker }]])
    expect(made.call.mock.calls).toEqual([['claim.dates', { from: '2026-10-01', to: '2026-11-30' }]])
    expect(made.stream.mock.calls).toEqual([['claim.month', NOV], ['claim.month', OCT]])
    expect(made.close).toHaveBeenCalledTimes(1)
    expect(laneIsFree()).toBe(true)
  })

  it('AC-15302.3 · AC-15302.4: 멈추면 읽던 중이라도 바로 닫고 놓는다. 열기 전이면 열지 않는다', async () => {
    const made = lane()
    made.stream.mockReturnValue(new Promise(() => undefined))
    const stop = new AbortController()
    const run = codeOf(withLane(worker, stop.signal, ({ month }) => month(NOV)))
    await vi.waitFor(() => expect(made.stream).toHaveBeenCalled())
    stop.abort()
    expect(made.close).toHaveBeenCalledTimes(1)
    expect(laneIsFree()).toBe(true)
    expect(await run).toBe('E-BRIDGE-DISCONNECTED')

    helper.open.mockClear()
    const early = new AbortController()
    const asked = codeOf(withLane(worker, early.signal, ({ month }) => month(NOV)))
    early.abort()
    expect(await asked).toBe('E-BRIDGE-DISCONNECTED')
    expect(helper.open).not.toHaveBeenCalled()
  })

  it('AC-15302.4: 저절로 올리기가 쥐고 있으면 놓을 때까지 기다린다. 기다리다 멈추면 열지 않고 끝난다', async () => {
    lane()
    const free = enterBackground(() => undefined)!
    const run = withLane(worker, new AbortController().signal, ({ month }) => month(NOV))
    await Promise.resolve()
    expect(helper.open).not.toHaveBeenCalled()
    free()
    expect(await run).toBe('s-2026-11-30')

    helper.open.mockClear()
    const again = enterBackground(() => undefined)!
    const stop = new AbortController()
    const waiting = codeOf(withLane(worker, stop.signal, ({ month }) => month(NOV)))
    stop.abort()
    expect(await waiting).toBe('E-BRIDGE-DISCONNECTED')
    again()
    expect(helper.open).not.toHaveBeenCalled()
    expect(laneIsFree()).toBe(true)
  })

  it('AC-15302.3: 한 달이 10분을 넘으면 닫는다. 시간은 달마다 새로 잰다', async () => {
    vi.useFakeTimers()
    const made = lane()
    made.stream.mockImplementation((_, args) => new Promise((resolve) => setTimeout(() => resolve({ id: args.to, count: 1 }), args.to === NOV.to ? 9 * 60_000 : 11 * 60_000)))
    let read = ''
    const run = codeOf(
      withLane(worker, new AbortController().signal, async ({ month }) => {
        read = await month(NOV)
        await month(OCT)
      }),
    )
    await vi.advanceTimersByTimeAsync(9 * 60_000)
    expect(read).toBe(NOV.to)
    await vi.advanceTimersByTimeAsync(9 * 60_000)
    expect(made.close).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await run).toBe('E-BRIDGE-DISCONNECTED')
    expect(made.close).toHaveBeenCalledTimes(1)
  })

  it.each(['E-HELPER-MISSING', 'E-EXT-MISSING'])('AC-15302.6: 이어진 뒤에 온 %s는 비트가 없는 PC가 아니라 끊긴 것이다', async (code) => {
    const made = lane()
    made.stream.mockRejectedValue(new BridgeError(code))
    expect(await codeOf(withLane(worker, new AbortController().signal, ({ month }) => month(NOV)))).toBe('E-BRIDGE-DISCONNECTED')
    expect(made.close).toHaveBeenCalledTimes(1)
  })

  // 통로의 hello는 도우미가 없어도 거절하지 않고 그 상태로 답하고, 다음 물음이 번호로 거절된다(lib/bridge/client.ts finishAll)
  it.each([
    ['no-helper', 'E-HELPER-MISSING'],
    ['no-extension', 'E-EXT-MISSING'],
    ['busy', 'E-BRIDGE-BUSY'],
    ['ready', 'E-HELPER-OLD'],
    ['ready', 'E-CLAIM-PARTIAL'],
  ])('AC-15302.6: hello가 %s로 답하고 온 %s는 그 번호 그대로 알리고 통로를 닫는다', async (state, code) => {
    const made = lane()
    made.hello.mockResolvedValue({ state })
    made.call.mockRejectedValue(new BridgeError(code))
    expect(await codeOf(withLane(worker, new AbortController().signal, ({ days }) => days(NOV)))).toBe(code)
    expect(made.close).toHaveBeenCalledTimes(1)
    expect(laneIsFree()).toBe(true)
  })
})
