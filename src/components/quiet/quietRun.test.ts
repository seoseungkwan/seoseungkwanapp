import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunDeps, RunEnd } from '@/components/autoUpload/runUpload'
import { runQuiet } from './quietRun'

// 조용한 쪽 차례 (specs/quiet-upload REQ-18205). 올리기 · 비트 읽기 · 저장은 가짜로 바꿔 무엇을 언제 부르는지만 본다. 처음부터 끝까지는 QuietUpload.test.tsx
const { keyAccess, keyClient, runUpload, readBitDays, saveBitDays, openHelper } = vi.hoisted(() => ({
  keyAccess: vi.fn(),
  keyClient: vi.fn(),
  runUpload: vi.fn(),
  readBitDays: vi.fn(),
  saveBitDays: vi.fn(),
  openHelper: vi.fn(),
}))
vi.mock('./keyAccess', () => ({ keyAccess }))
vi.mock('@/lib/storage/keyClient', () => ({ keyClient }))
vi.mock('@/components/autoUpload/runUpload', () => ({ runUpload }))
vi.mock('@/components/dashboard/live/readBitDays', () => ({ readBitDays }))
vi.mock('@/components/dashboard/live/saveBitDays', () => ({ saveBitDays }))
vi.mock('@/lib/helperLink/connect', () => ({ openHelper }))
vi.mock('@/workers/statsClient', () => ({ createStatsWorker: () => ({ postMessage: vi.fn(), terminate: vi.fn() }) }))

const KEY = 'f'.repeat(64)
const RX = [{ id: 'rx' }]
const client = { flags: vi.fn() }
const access = { readPlan: vi.fn() }
const readGroups = vi.fn()
let bridge: { hello: ReturnType<typeof vi.fn>; call: ReturnType<typeof vi.fn>; stream: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }
const ends = (...list: RunEnd[]) => runUpload.mockImplementation(async () => list.shift() ?? 'ended')
const ran = () => runUpload.mock.calls.map(([deps]) => deps as RunDeps)

beforeEach(() => {
  vi.resetAllMocks()
  bridge = {
    hello: vi.fn(async () => ({ state: 'ready', helperVersion: '0.29.0' })),
    call: vi.fn(async () => ({ steps: [], registered: true, institutionCode: '1', uploadKey: KEY })),
    stream: vi.fn(),
    close: vi.fn(),
  }
  openHelper.mockImplementation(() => bridge)
  keyClient.mockReturnValue(client)
  keyAccess.mockResolvedValue({ access, readGroups })
  client.flags.mockResolvedValue({ hasAppts: false, todayFresh: false })
  access.readPlan.mockResolvedValue({ months: 1, throughDay: null })
  readGroups.mockResolvedValue({ rx: RX, sunap: null, inj: null })
  ends('ended')
})

describe('runQuiet', () => {
  it('AC-18205.2: 늘 보이는 쪽으로 한 번 올리고, 5분 한도로 남으면 이어 하기로 한 번만 더 한다', async () => {
    ends('more', 'more', 'more')
    await runQuiet()
    expect(ran().map((deps) => [deps.again, deps.page.visibilityState, deps.injFill])).toEqual([
      [false, 'visible', undefined],
      [true, 'visible', undefined],
    ])
    expect(ran()[0]!.lane.enterBackground(() => {})).toBeTypeOf('function')
    expect(new Set(ran().map((deps) => deps.tab)).size).toBe(2)
    expect(readBitDays).toHaveBeenCalledTimes(1)
  })

  it('AC-18205.2: 날 줄은 묶음 정의를 실어 읽고, 읽은 줄과 번호를 열쇠 클라이언트로 저장한다', async () => {
    readBitDays.mockImplementation(async ({ onDays }) => onDays([{ day: '2026-12-22' }], '19990001'))
    await runQuiet()
    const [asked] = readBitDays.mock.calls[0]!
    expect(asked).toMatchObject({ runtime: undefined, allowPrompt: true, groups: RX })
    expect(saveBitDays.mock.calls).toEqual([[{ today: asked.today, days: [{ day: '2026-12-22' }], institutionCode: '19990001', client }]])
  })

  it('AC-18205.2: 묶음을 읽지 못하면 묶음 없는 날 줄로 덮지 않게 저장하지 않는다', async () => {
    readGroups.mockRejectedValue(new Error('끊김'))
    await expect(runQuiet()).resolves.toBeUndefined()
    expect(readBitDays).not.toHaveBeenCalled()
  })

  it('AC-18205.3: 도우미에 닿지 못함 · 열쇠 없음 · 이상한 열쇠 · 던짐이면 아무것도 하지 않고 통로를 닫는다', async () => {
    const starts: (() => void)[] = [
      () => bridge.hello.mockResolvedValue({ state: 'no-helper' }),
      () => bridge.call.mockResolvedValue({ steps: [], registered: true, uploadKey: '' }),
      () => bridge.call.mockResolvedValue({ steps: [], registered: true }),
      () => bridge.call.mockResolvedValue({ steps: [], registered: true, uploadKey: 'read' }),
      () => bridge.call.mockRejectedValue(new Error('끊김')),
    ]
    for (const start of starts) {
      start()
      await expect(runQuiet()).resolves.toBeUndefined()
      expect(bridge.close).toHaveBeenCalled()
      bridge.close.mockClear()
    }
    expect(keyClient).not.toHaveBeenCalled()
    expect(runUpload).not.toHaveBeenCalled()
  })

  it('AC-18205.4: 죽은 열쇠(설정 · 계획 거절)거나 계획이 없으면 올리지 않는다', async () => {
    keyAccess.mockRejectedValueOnce(new Error('거절'))
    await expect(runQuiet()).resolves.toBeUndefined()
    access.readPlan.mockResolvedValueOnce(null)
    await runQuiet()
    expect(runUpload).not.toHaveBeenCalled()
    expect(readBitDays).not.toHaveBeenCalled()
  })

  it.each(['E-HELPER-MISSING', 'E-BRIDGE-DISCONNECTED', 'E-BRIDGE-BUSY'])('AC-18205.5: 통로가 %s로 끝나면 그 오류가 전해지기 전에 멈춤을 알리고 더 붙지 않는다', async (code) => {
    const failure = Object.assign(new Error(code), { code })
    runUpload.mockImplementation(async (deps: RunDeps) => {
      const { bridge: lane } = deps.open()
      bridge.call.mockRejectedValue(failure)
      const seen: boolean[] = []
      deps.signal!.addEventListener('abort', () => seen.push(true))
      await expect(lane.call('revenue.days', { from: '2026-12-01', to: '2026-12-01' })).rejects.toBe(failure)
      expect(seen).toEqual([true])
      return 'more'
    })
    await runQuiet()
    expect(runUpload).toHaveBeenCalledTimes(1)
    expect(readBitDays).not.toHaveBeenCalled()
  })

  it('AC-18205.5: hello가 붙지 못한 상태로 끝나도 멈추고, 비트 읽기 실패 같은 답은 끊김으로 보지 않는다', async () => {
    runUpload.mockImplementationOnce(async (deps: RunDeps) => {
      const { bridge: lane } = deps.open()
      bridge.hello.mockResolvedValue({ state: 'busy' })
      await lane.hello()
      expect(deps.signal!.aborted).toBe(true)
      return 'ended'
    })
    await runQuiet()
    expect(readBitDays).not.toHaveBeenCalled()

    bridge.hello.mockResolvedValue({ state: 'ready', helperVersion: '0.29.0' })
    runUpload.mockImplementationOnce(async (deps: RunDeps) => {
      const { bridge: lane } = deps.open()
      bridge.stream.mockRejectedValue(Object.assign(new Error('x'), { code: 'E-BIT-READ-FAILED' }))
      await expect(lane.stream('stats.rows', { from: '2026-12-01', to: '2026-12-01' })).rejects.toThrow()
      expect(deps.signal!.aborted).toBe(false)
      return 'ended'
    })
    await runQuiet()
    expect(readBitDays).toHaveBeenCalledTimes(1)
  })
})
