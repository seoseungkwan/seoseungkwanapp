import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'

const helper = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('@/lib/helperLink/connect', () => ({ openHelper: helper.open }))
import { enterBackground } from '@/components/claim/bitLane'
import { askHelper, LaneMiss } from './samLane'

const worker = {} as Worker
const go = () => new AbortController()
function lane(hello: object = { state: 'ready', helperVersion: '0.24.0' }) {
  const made = {
    hello: vi.fn(async () => hello),
    stream: vi.fn(async (_: string, args: { pick?: string }) => ({ id: `s-${args.pick ?? 'list'}`, count: 1 })),
    close: vi.fn(),
  }
  helper.open.mockReturnValue(made)
  return made
}
const whyOf = (run: Promise<unknown>) => run.then(() => 'ok', (error: unknown) => (error instanceof LaneMiss ? error.why : 'other'))
/** 다른 일(저절로 올리기)이 통로를 잡을 수 있나 */
const laneIsFree = () => {
  const free = enterBackground(() => undefined)
  free?.()
  return free !== null
}
beforeEach(() => helper.open.mockReset())
afterEach(() => vi.useRealTimers())

describe('SAM점검이 도우미에 묻는 길', () => {
  it('AC-13007.5 · AC-13007.8: 조각은 점검 Worker로 가게 열고, 일이 끝날 때까지 쥐었다가 바로 닫는다', async () => {
    const made = lane()
    const answer = await askHelper(worker, go().signal, async (stream) => {
      const ids = [await stream(), await stream('0123456789abcdef')]
      expect(made.close).not.toHaveBeenCalled()
      return ids
    })
    expect(answer).toEqual(['s-list', 's-0123456789abcdef'])
    expect(helper.open).toHaveBeenCalledWith({ allowPrompt: false, worker })
    expect(made.stream.mock.calls).toEqual([['sam.latest', {}], ['sam.latest', { pick: '0123456789abcdef' }]])
    expect(made.close).toHaveBeenCalledTimes(1)
    expect(laneIsFree()).toBe(true)
  })

  it('AC-13007.7 · AC-13007.9: 0.24.0보다 낮은 도우미에는 부르지 않는다', async () => {
    const made = lane({ state: 'ready', helperVersion: '0.23.0' })
    expect(await whyOf(askHelper(worker, go().signal, (stream) => stream()))).toBe('old')
    expect(made.stream).not.toHaveBeenCalled()
    expect(made.close).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['E-HELPER-MISSING', 'none'],
    ['E-EXT-MISSING', 'none'],
    ['E-BRIDGE-DISCONNECTED', 'none'],
    ['E-BRIDGE-BUSY', 'busy'],
    ['E-HELPER-OLD', 'old'],
    ['E-EXT-OLD', 'old'],
    ['E-SAM-GONE', 'other'],
  ])('AC-13007.7: %s이면 까닭은 %s이고 통로는 닫힌다', async (code, why) => {
    const made = lane({ state: 'no-helper' })
    made.stream.mockRejectedValue(new BridgeError(code))
    expect(await whyOf(askHelper(worker, go().signal, (stream) => stream()))).toBe(why)
    expect(made.close).toHaveBeenCalledTimes(1)
    expect(laneIsFree()).toBe(true)
  })

  it('AC-13007.8: 화면을 떠나면 하던 중이라도 바로 닫고, 열기 전이면 열지 않는다', async () => {
    const made = lane()
    const left = go()
    void askHelper(worker, left.signal, () => new Promise(() => undefined)).catch(() => undefined)
    await vi.waitFor(() => expect(made.hello).toHaveBeenCalled())
    left.abort()
    expect(made.close).toHaveBeenCalled()
    expect(laneIsFree()).toBe(true)

    helper.open.mockClear()
    const early = go()
    const asked = askHelper(worker, early.signal, (stream) => stream())
    early.abort()
    expect(await whyOf(asked)).toBe('none')
    expect(helper.open).not.toHaveBeenCalled()
  })

  it('AC-13007.7: 도우미가 60초 동안 답이 없으면 통로를 닫고 닿지 않는 것으로 친다', async () => {
    vi.useFakeTimers()
    const made = lane()
    let cut: (error: Error) => void = () => undefined
    made.stream.mockReturnValue(new Promise((_, reject) => (cut = reject)))
    made.close.mockImplementation(() => cut(new BridgeError('E-BRIDGE-DISCONNECTED')))
    const asked = whyOf(askHelper(worker, go().signal, (stream) => stream()))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(await asked).toBe('none')
    expect(laneIsFree()).toBe(true)
  })
})
