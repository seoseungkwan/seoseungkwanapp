import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunDeps, RunEnd } from '@/components/autoUpload/runUpload'
import { todayInKorea } from '@/lib/analytics/dates'
import { QUIET_HELPER } from '@/lib/bridge/versions'
import type { UploadReport } from '@/lib/storage/autoUpload'
import type { BridgeState } from '@/types/bridge'
import { runQuiet } from './quietRun'

// 조용한 쪽 차례 (specs/quiet-upload REQ-18205). 올리기 · 비트 읽기 · 저장은 가짜로 바꿔 무엇을 언제 부르는지만 본다. 처음부터 끝까지는 QuietUpload.test.tsx
const { keyAccess, keyClient, runUpload, readBitDays, saveBitDays, openHelper, claimKey, noteQuietHelper } = vi.hoisted(() => ({
  noteQuietHelper: vi.fn(),
  claimKey: vi.fn(),
  keyAccess: vi.fn(),
  keyClient: vi.fn(),
  runUpload: vi.fn(),
  readBitDays: vi.fn(),
  saveBitDays: vi.fn(),
  openHelper: vi.fn(),
}))
vi.mock('./keyAccess', () => ({ keyAccess }))
vi.mock('./claimKey', () => ({ claimKey }))
vi.mock('@/lib/storage/keyClient', () => ({ keyClient }))
vi.mock('@/lib/storage/helperSeen', () => ({ noteQuietHelper }))
vi.mock('@/components/autoUpload/runUpload', () => ({ runUpload }))
vi.mock('@/components/dashboard/live/readBitDays', () => ({ readBitDays }))
vi.mock('@/components/dashboard/live/saveBitDays', () => ({ saveBitDays }))
vi.mock('@/lib/helperLink/connect', () => ({ openHelper }))
vi.mock('@/workers/statsClient', () => ({ createStatsWorker: () => ({ postMessage: vi.fn(), terminate: vi.fn() }) }))

const KEY = 'f'.repeat(64)
const RX = [{ id: 'rx' }]
const client = { flags: vi.fn() }
const access = { readPlan: vi.fn(), claim: vi.fn(), report: vi.fn(), readCoverage: vi.fn() }
const readGroups = vi.fn()
let bridge: { hello: ReturnType<typeof vi.fn>; call: ReturnType<typeof vi.fn>; stream: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }
type Opened = { allowPrompt: boolean; route: string; retryBusy: boolean; onState(state: BridgeState): void }
const REPORT: UploadReport = { through: '2026-12-21', filledFrom: null, error: null, done: true }
/** 진짜 runUpload처럼 통로를 열고 잡고 알린 뒤 닫는다 */
const uploads = (end: RunEnd = 'ended', error: string | null = null) => async (deps: RunDeps): Promise<RunEnd> => {
  const { bridge: lane } = deps.open()
  if (await deps.access.claim(deps.tab, null)) await deps.access.report(deps.tab, { ...REPORT, error })
  lane.close()
  return end
}
const ends = (...list: RunEnd[]) => runUpload.mockImplementation(async (deps: RunDeps) => uploads(list.shift() ?? 'ended')(deps))
const ran = () => runUpload.mock.calls.map(([deps]) => deps as RunDeps)
const opened = () => openHelper.mock.calls.map(([opts]) => opts as Opened)
const asks = () => bridge.call.mock.calls.filter(([cmd]) => cmd === 'bit.check').map(([, args]) => (args as { uploadKey?: string }).uploadKey)

beforeEach(() => {
  vi.resetAllMocks()
  bridge = {
    hello: vi.fn(async () => ({ state: 'ready', helperVersion: '0.30.0' })),
    call: vi.fn(async () => ({ steps: [], registered: true, institutionCode: '1', uploadKey: KEY })),
    stream: vi.fn(),
    close: vi.fn(),
  }
  openHelper.mockImplementation(() => bridge)
  keyClient.mockReturnValue(client)
  keyAccess.mockResolvedValue({ access, readGroups })
  client.flags.mockResolvedValue({ hasAppts: false, todayFresh: false, todayNew: false })
  access.readPlan.mockResolvedValue({ months: 1, throughDay: null })
  access.claim.mockResolvedValue(true)
  readGroups.mockResolvedValue({ rx: RX, sunap: null, inj: null })
  readBitDays.mockImplementation(async ({ onDays, onSales }) => {
    onDays([{ day: '2026-12-22' }], '19990001')
    onSales(null, '19990001')
    return { kind: 'days', days: [] }
  })
  saveBitDays.mockResolvedValue(true)
  ends('ended')
})

describe('runQuiet', () => {
  it('AC-18205.9: 도우미 판이 적어도 조용한 올리기 판임을 올리기에 알린다(이어 하기도) — 총투여량이 빈 지난날을 놓치지 않게', async () => {
    ends('more', 'ended')
    await runQuiet()
    expect(ran().map((deps) => deps.minHelper)).toEqual([QUIET_HELPER, QUIET_HELPER])
  })

  it('AC-18205.2: 늘 보이는 쪽으로 무거운 일까지(again) 올리고, 5분 한도로 남으면 이어 하기로 한 번만 더 한다', async () => {
    ends('more', 'more', 'more')
    await runQuiet()
    expect(ran().map((deps) => [deps.again, deps.page.visibilityState, deps.injFill])).toEqual([
      [true, 'visible', undefined],
      [true, 'visible', undefined],
    ])
    expect(ran()[0]!.lane.enterBackground(() => {})).toBeTypeOf('function')
    expect(new Set(ran().map((deps) => deps.tab)).size).toBe(2)
    expect(readBitDays).toHaveBeenCalledTimes(1)
  })

  it('AC-18205.2: 날 줄은 묶음 정의를 실어 읽고, 읽은 줄과 번호를 열쇠 클라이언트로 저장한 뒤 도우미에 끝을 알린다', async () => {
    await runQuiet()
    const [asked] = readBitDays.mock.calls[0]!
    expect(asked).toMatchObject({ runtime: undefined, groups: RX, signal: ran()[0]!.signal })
    expect(saveBitDays.mock.calls).toEqual([[{ today: asked.today, days: [{ day: '2026-12-22' }], institutionCode: '19990001', client }]])
    expect(asks()).toEqual(['read', 'done'])
    expect(saveBitDays.mock.invocationCallOrder[0]!).toBeLessThan(bridge.call.mock.invocationCallOrder.at(-1)!)
    // 연 통로는 모두 닫는다: 열쇠 · 올리기 · 끝 알림(날 줄은 가짜라 열지 않았다)
    expect(bridge.close).toHaveBeenCalledTimes(openHelper.mock.calls.length)
  })

  it('AC-18205.5: 조용한 연결은 모두(열쇠 · 올리기 · 날 줄 · 끝 알림) 창구로 바로 붙고 바쁨에 다시 붙어 보지 않는다', async () => {
    readBitDays.mockImplementation(async ({ open, onDays, onSales }) => {
      open({ postMessage: vi.fn() }).close()
      onDays([], null)
      onSales(null, null)
      return { kind: 'days', days: [] }
    })
    await runQuiet()
    expect(opened()).toHaveLength(4)
    for (const opts of opened()) expect(opts).toMatchObject({ allowPrompt: true, route: 'direct', retryBusy: false, onState: expect.any(Function) })
  })

  it('AC-18205.2: 묶음을 읽지 못하면 묶음 없는 날 줄로 덮지 않게 저장하지 않고, 끝도 알리지 않는다', async () => {
    readGroups.mockRejectedValue(new Error('끊김'))
    await expect(runQuiet()).resolves.toBeUndefined()
    expect(readBitDays).not.toHaveBeenCalled()
    expect(asks()).toEqual(['read'])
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
    expect(asks()).not.toContain('done')
  })

  it('AC-18205.4: 죽은 열쇠(설정 · 계획 거절)거나 계획이 없으면 올리지 않고 끝도 알리지 않는다', async () => {
    keyAccess.mockRejectedValueOnce(new Error('거절'))
    await expect(runQuiet()).resolves.toBeUndefined()
    access.readPlan.mockResolvedValueOnce(null)
    await runQuiet()
    expect(runUpload).not.toHaveBeenCalled()
    expect(readBitDays).not.toHaveBeenCalled()
    expect(asks()).toEqual(['read', 'read'])
  })

  it.each(['disconnected', 'no-helper', 'busy'] as const)('AC-18205.5: 도우미에 묻는 중이 아니어도(계산 · 저장 중) 통로가 %s가 되면 그 자리에서 멈춤을 알리고 더 붙지 않는다', async (state) => {
    runUpload.mockImplementation(async (deps: RunDeps) => {
      deps.open()
      expect(deps.signal!.aborted).toBe(false)
      opened().at(-1)!.onState('ready')
      expect(deps.signal!.aborted).toBe(false)
      opened().at(-1)!.onState(state)
      expect(deps.signal!.aborted).toBe(true)
      return 'more'
    })
    await runQuiet()
    expect(runUpload).toHaveBeenCalledTimes(1)
    expect(readBitDays).not.toHaveBeenCalled()
    expect(openHelper).toHaveBeenCalledTimes(2)
    expect(asks()).toEqual(['read'])
  })

  it('AC-18205.5: 우리가 닫아서 온 끊김 알림은 끊김으로 보지 않는다', async () => {
    runUpload.mockImplementation(async (deps: RunDeps) => {
      const end = await uploads()(deps)
      opened().at(-1)!.onState('disconnected')
      expect(deps.signal!.aborted).toBe(false)
      return end
    })
    await runQuiet()
    expect(asks()).toEqual(['read', 'done'])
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

    bridge.hello.mockResolvedValue({ state: 'ready', helperVersion: '0.30.0' })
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

  it('AC-18205.5: 날 줄을 읽는 중에 끊겨도 멈추고 끝을 알리지 않는다', async () => {
    readBitDays.mockImplementation(async ({ open, signal }) => {
      open({ postMessage: vi.fn() })
      opened().at(-1)!.onState('disconnected')
      expect(signal.aborted).toBe(true)
      return { kind: 'not-ready' }
    })
    await runQuiet()
    expect(openHelper).toHaveBeenCalledTimes(3)
    expect(asks()).toEqual(['read'])
  })

  // runUpload는 실패해도 'ended'로 끝난다. 무엇이 실패했는지는 부른 함수의 결과와 마지막 보고로만 안다
  it.each<[string, () => void]>([
    ['읽기 실패(할 일을 못 셈)', () => {
      access.readCoverage.mockRejectedValue(new Error('끊김'))
      runUpload.mockImplementation(async (deps: RunDeps) => {
        await deps.access.readCoverage({ from: '2026-12-01', to: '2026-12-21' }).catch(() => undefined)
        return 'ended'
      })
    }],
    ['마지막 보고에 오류 번호', () => runUpload.mockImplementation(uploads('ended', 'E-BIT-READ-FAILED'))],
    ['보고 실패', () => access.report.mockRejectedValue(new Error('끊김')) && runUpload.mockImplementation(async (deps: RunDeps) => uploads()(deps).catch(() => 'ended' as const))],
    ['잡기 거절(다른 PC가 올리는 중)', () => access.claim.mockResolvedValue(false)],
    ['열었는데 잡기까지 못 감(비트에 못 붙음)', () => runUpload.mockImplementation(async (deps: RunDeps) => (deps.open().bridge.close(), 'ended'))],
    ['이어 하고도 남음', () => ends('more', 'more')],
    ['통로 차례를 못 받음', () => ends('lane-busy')],
    ['날 줄 읽기 실패', () => readBitDays.mockResolvedValue({ kind: 'failed', code: 'E-BIT-READ-FAILED' })],
    ['날 줄을 읽을 수 없음', () => readBitDays.mockResolvedValue({ kind: 'not-ready' })],
    ['날 줄 저장 실패', () => saveBitDays.mockResolvedValue(false)],
  ])('AC-18205.8: %s이면 끝을 알리지 않는다', async (_, fail) => {
    fail()
    await expect(runQuiet()).resolves.toBeUndefined()
    expect(runUpload).toHaveBeenCalled()
    expect(asks()).toEqual(['read'])
  })

  it.each<[string, () => void]>([
    ['할 일이 없어 통로를 열지 않음', () => runUpload.mockResolvedValue('ended')],
    ['5분 한도로 남았다가 이어서 다 함', () => ends('more', 'ended')],
    ['다시 읽어도 같은 확인 필요한 자료(올리기)', () => runUpload.mockImplementation(uploads('ended', 'E-BIT-DATA-UNSURE'))],
    ['다시 읽어도 같은 확인 필요한 자료(날 줄)', () => readBitDays.mockResolvedValue({ kind: 'failed', code: 'E-BIT-DATA-UNSURE' })],
    ['다른 PC가 방금 날 줄을 저장함', () => client.flags.mockResolvedValue({ hasAppts: false, todayFresh: true, todayNew: false })],
  ])('AC-18205.8: %s이면 끝까지 한 것이다', async (_, set) => {
    set()
    await runQuiet()
    expect(asks()).toEqual(['read', 'done'])
  })

  describe('REQ-18207 열쇠가 없는 도우미', () => {
    const NEW_KEY = '9'.repeat(64)
    beforeEach(() => {
      bridge.call.mockResolvedValue({ steps: [], registered: true, institutionCode: '1', uploadKey: 'none' })
    })

    it('AC-18207.6: 병원을 알아보고 받은 열쇠로 그대로 올리기까지 하고 끝을 알린다', async () => {
      claimKey.mockResolvedValue(NEW_KEY)
      await runQuiet()
      expect(claimKey).toHaveBeenCalledTimes(1)
      const [{ today, signal }] = claimKey.mock.calls[0]!
      expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(signal).toBe(ran()[0]!.signal)
      expect(keyClient.mock.calls).toEqual([[NEW_KEY]])
      expect(runUpload).toHaveBeenCalled()
      expect(asks()).toEqual(['read', 'done'])
      expect(bridge.close).toHaveBeenCalledTimes(openHelper.mock.calls.length)
    })

    it('AC-18207.6: 끝내 모르는 병원이면 올리지 않고 끝만 알려 그 때는 다시 열지 않게 한다', async () => {
      claimKey.mockResolvedValue(null)
      await runQuiet()
      expect(keyClient).not.toHaveBeenCalled()
      expect(asks()).toEqual(['read', 'done'])
    })

    it('AC-18207.6: 비트 · 서버에 못 닿으면 끝을 알리지 않는다(도우미가 10분 뒤 다시 연다)', async () => {
      claimKey.mockRejectedValue(new Error('끊김'))
      await expect(runQuiet()).resolves.toBeUndefined()
      expect(keyClient).not.toHaveBeenCalled()
      expect(asks()).toEqual(['read'])
      expect(bridge.close).toHaveBeenCalledTimes(openHelper.mock.calls.length)
    })

    it('AC-18207.6: 사람이 직접 연 쪽(빈 글자)과 오늘만 올리는 쪽은 병원을 알아보지 않는다', async () => {
      await runQuiet({ onlyToday: true })
      bridge.call.mockResolvedValue({ steps: [], registered: true, uploadKey: '' })
      await runQuiet()
      expect(claimKey).not.toHaveBeenCalled()
      expect(asks()).toEqual(['read', 'read'])
    })
  })

  describe('도우미 판 적기 (specs/helper-status REQ-18402)', () => {
    it('AC-18402.1: 열쇠가 있으면 인사로 안 판을 올리기 전에 한 번 적는다. 오늘만 올리는 쪽 · 방금 받은 열쇠도 같다', async () => {
      await runQuiet()
      expect(noteQuietHelper.mock.calls).toEqual([[client, '0.30.0']])
      expect(noteQuietHelper.mock.invocationCallOrder[0]!).toBeLessThan(runUpload.mock.invocationCallOrder[0]!)
      noteQuietHelper.mockClear()
      client.flags.mockResolvedValue({ hasAppts: false, todayFresh: true, todayNew: true })
      await runQuiet({ onlyToday: true })
      expect(noteQuietHelper.mock.calls).toEqual([[client, '0.30.0']])
      noteQuietHelper.mockClear()
      bridge.call.mockResolvedValue({ steps: [], registered: true, institutionCode: '1', uploadKey: 'none' })
      claimKey.mockResolvedValue('9'.repeat(64))
      await runQuiet()
      expect(noteQuietHelper.mock.calls).toEqual([[client, '0.30.0']])
    })

    it('AC-18402.1: 끝 알림은 적기가 끝난 뒤다(도우미가 끝 알림 뒤 창을 닫는다)', async () => {
      let noted = () => {}
      noteQuietHelper.mockImplementationOnce(() => new Promise<void>((resolve) => (noted = resolve)))
      client.flags.mockResolvedValue({ hasAppts: false, todayFresh: true, todayNew: true })
      const running = runQuiet({ onlyToday: true })
      await vi.waitFor(() => expect(noteQuietHelper).toHaveBeenCalled())
      await new Promise((resolve) => setTimeout(resolve, 20))
      expect(asks()).toEqual(['read'])
      noted()
      await running
      expect(asks()).toEqual(['read', 'done'])
    })

    it('AC-18402.1: 열쇠가 없거나 판을 모르면 적지 않고, 판을 몰라도 올리기는 한다', async () => {
      bridge.call.mockResolvedValueOnce({ steps: [], registered: true, uploadKey: '' })
      await runQuiet()
      bridge.hello.mockResolvedValue({ state: 'ready' })
      await runQuiet()
      expect(noteQuietHelper).not.toHaveBeenCalled()
      expect(runUpload).toHaveBeenCalledTimes(1)
    })
  })

  describe('REQ-18208 오늘만 올리기', () => {
    it('AC-18208.2: 비트에서 오늘 하루만 읽어 오늘 줄만 저장하고 끝을 알린다. 통계 · 통계 매출은 올리지 않는다', async () => {
      await runQuiet({ onlyToday: true })
      expect(runUpload).not.toHaveBeenCalled()
      expect(access.readPlan).not.toHaveBeenCalled()
      expect(readBitDays).toHaveBeenCalledTimes(1)
      expect(readBitDays.mock.calls[0]![0]).toMatchObject({ onlyToday: true, groups: RX })
      expect(saveBitDays).toHaveBeenCalledTimes(1)
      expect(asks()).toEqual(['read', 'done'])
    })

    it('AC-18208.3: 다른 PC가 8분 안에 저장했으면 비트를 읽지 않고 끝을 알린다. 60분 표시는 보지 않는다', async () => {
      client.flags.mockResolvedValue({ hasAppts: false, todayFresh: true, todayNew: true })
      await runQuiet({ onlyToday: true })
      expect(readBitDays).not.toHaveBeenCalled()
      expect(asks()).toEqual(['read', 'done'])
      client.flags.mockResolvedValue({ hasAppts: false, todayFresh: true, todayNew: false })
      await runQuiet({ onlyToday: true })
      expect(readBitDays).toHaveBeenCalledTimes(1)
    })

    it('AC-18208.2: 읽지 못했거나 저장하지 못했으면 끝을 알리지 않는다', async () => {
      saveBitDays.mockResolvedValueOnce(false)
      await runQuiet({ onlyToday: true })
      readBitDays.mockResolvedValueOnce({ kind: 'failed', code: 'E-BIT-READ-FAILED' })
      await runQuiet({ onlyToday: true })
      expect(asks()).toEqual(['read', 'read'])
    })

    describe.each([true, false])('AC-18702.1 오늘 매출 합계 (onlyToday %s)', (onlyToday) => {
      const TODAY = todayInKorea()
      const DAYS = [{ day: '2026-12-01' }, { day: TODAY }]
      const SALES = { total: 7_290_000, pay: 4_060_000, non: 3_230_000 }
      /** 진짜처럼 답을 먼저 주고 매출은 뒤에 온다 */
      const later = (sales: typeof SALES | null) =>
        readBitDays.mockImplementation(async ({ onDays, onSales }) => {
          onDays(DAYS, '19990001')
          setTimeout(() => onSales(sales, '19990001'), 20)
          return { kind: 'days', days: DAYS }
        })

      it('AC-18702.3: 날 줄을 먼저 저장하고, 매출이 오면 오늘 줄에 실어 한 번 더 저장한 뒤 끝을 알린다', async () => {
        later(SALES)
        await runQuiet({ onlyToday })
        expect(saveBitDays.mock.calls.map(([args]) => args)).toEqual([
          { today: TODAY, days: DAYS, institutionCode: '19990001', client },
          { today: TODAY, days: [{ day: TODAY }], institutionCode: '19990001', client, sales: SALES },
        ])
        expect(asks()).toEqual(['read', 'done'])
        expect(saveBitDays.mock.invocationCallOrder[1]!).toBeLessThan(bridge.call.mock.invocationCallOrder.at(-1)!)
      })

      it('AC-18702.2: 매출을 못 읽었거나 매출 저장만 실패하면 날 줄은 저장된 채로 끝을 알린다', async () => {
        later(null)
        await runQuiet({ onlyToday })
        expect(saveBitDays).toHaveBeenCalledTimes(1)
        later(SALES)
        saveBitDays.mockReset().mockResolvedValueOnce(true).mockResolvedValueOnce(false)
        await runQuiet({ onlyToday })
        expect(saveBitDays).toHaveBeenCalledTimes(2)
        expect(asks()).toEqual(['read', 'done', 'read', 'done'])
      })
    })

    it('AC-18208.2: 하루 네 때의 쪽은 지금처럼 100일을 읽는다', async () => {
      await runQuiet()
      expect(readBitDays.mock.calls[0]![0].onlyToday).toBe(false)
    })
  })
})
