// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { onSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import type { UisIndexBlob, UisPullEnd, UisPullMessage } from '@/types/uisPull'
import { useUisPull, type PullHook } from './PullContext'
import { publishUis } from './publish'
import { useUisLink } from './UisDoorContext'
import { UisPullProvider } from './UisPullProvider'
import { useUisDoor, type UisDoorHook } from './useUisDoor'

// 앱 틀의 불러오기 하나(spec uis-helper AC-18108.6 · AC-18110.1 · .4 · AC-18112.3 · .4 · .5 · .8 · AC-18113.5). 도우미 · Worker · 서버는 가짜, 숫자는 합성

const TODAY = '2026-12-18'
const HOSPITAL = '00000000-0000-4000-8000-000000000009'
const clinic = vi.hoisted(() => ({ emr: 'uisarang' as 'bit' | 'uisarang' }))
vi.mock('@/components/clinic/useClinicProfile', () => ({
  useClinicProfile: () => ({ state: 'ready', profile: { ...defaultProfile(), emr: clinic.emr }, saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }),
}))
vi.mock('./useUisDoor', () => ({ useUisDoor: vi.fn() }))
vi.mock('./publish', () => ({ publishUis: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/statsRxGroups', () => ({
  listStatsRxGroups: vi.fn(async () => [{ id: 'g1', name: '가짜 주사', codes: ['a1', 'B2'], out: [], cond: [], sort: 0 }]),
}))
vi.mock('@/lib/storage/sunap', () => ({ loadSunapSettings: vi.fn(async () => ({ blockGroup: null, ptGroup: null, kinds: [] })) }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(async () => [{ code: 'C3', name: '가짜 도수' }]) }))
vi.mock('@/lib/storage/doctorLines', () => ({ readDoctorLines: vi.fn(async () => []) }))
vi.mock('@/lib/storage/stayCodes', () => ({ readStayCodes: vi.fn(async () => []) }))
vi.mock('@/lib/storage/injectionSettings', () => ({ loadInjectionSettings: vi.fn(async () => [{ codes: [{ code: 'E5', name: '가짜 연골' }] }]) }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn(async () => ({ categories: [], items: [{ id: 'i1', bitCode: 'D4' }, { id: 'i2', bitCode: null }] })) }))

const workers = vi.hoisted(() => ({
  made: [] as Array<{ onMessage: (message: unknown) => void; onLost: (dead: object) => void; current: object; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn>; index: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }>,
}))
vi.mock('@/workers/uisPullClient', () => ({
  createUisPullClient: ({ onMessage, onLost }: { onMessage: (message: unknown) => void; onLost: (dead: object) => void }) => {
    const client = { onMessage, onLost, current: { postMessage: vi.fn() } as object, worker: () => client.current, start: vi.fn(), stop: vi.fn(), index: vi.fn(), close: vi.fn() }
    workers.made.push(client)
    return client
  },
}))

const attach = vi.fn(() => () => {})
const door = { attach, call: vi.fn(async () => ({ key: '' })) } as unknown as NonNullable<UisDoorHook['door']>
const doorHook = (over: Partial<UisDoorHook> = {}): UisDoorHook => ({ state: 'ready', door, version: '1.1.0', status: null, canAsk: false, connect: vi.fn(), refresh: vi.fn(), ...over })
const INDEX: UisIndexBlob = { v: 1, at: '2026-12-18 09:00', months: { '2026-12': { done: ['2026-12-16', '2026-12-17'], worked: ['2026-12-16', '2026-12-17'] } } }
const endOf = (over: Partial<UisPullEnd> = {}): UisPullEnd => ({ end: 'done', code: null, days: ['2026-12-14', '2026-12-15'], files: 9, left: null, gaps: { rx: [{ code: 'Z9', name: '가짜 주사 z' }], sheets: [{ day: '2026-12-15', kind: 'paid' }] }, rsv: true, ...over })
const CARDS = { all: 89, filled: 80, need: 9 }

let hook: PullHook
let link: UisDoorHook
function Probe() {
  hook = useUisPull()
  link = useUisLink()
  return null
}
const draw = () => render(<UisPullProvider hospitalId={HOSPITAL}><Probe /></UisPullProvider>)
const client = () => workers.made[workers.made.length - 1]!
const say = (message: UisPullMessage) => act(async () => client().onMessage(message))
const started = async (span = { from: '2026-12-14', to: '2026-12-17' }, again = false) => {
  act(() => hook.start(span, again))
  await waitFor(() => expect(client().start).toHaveBeenCalled())
}

// 누를 때 나눠 읽는 파일을 미리 읽어 둔다. 바쁜 PC에서는 첫 읽기가 waitFor의 1초를 넘는다
beforeAll(async () => {
  await import('./pullInputs')
}, 60_000)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T03:00:00Z`))
  clinic.emr = 'uisarang'
  workers.made.length = 0
  vi.mocked(useUisDoor).mockImplementation(({ on }) => (on ? doorHook() : doorHook({ state: 'off', door: null, version: null })))
  vi.mocked(publishUis).mockResolvedValue({ failed: [], cards: CARDS })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('켜지는 곳', () => {
  it('AC-18112.1 비트 병원이면 도우미에 붙지 않고 꺼져 있다', () => {
    clinic.emr = 'bit'
    draw()
    expect(hook.on).toBe(false)
    expect(vi.mocked(useUisDoor).mock.calls.every(([ask]) => !ask.on)).toBe(true)
    expect(workers.made).toHaveLength(0)
    expect(hook.attach({ postMessage: vi.fn() })).toBe(false)
  })

  it('AC-18113.5 이어지면 Worker에 통로를 주고 가진 날을 묻는다. 자료가 있으면 epoch이 오른다', async () => {
    draw()
    await waitFor(() => expect(client().index).toHaveBeenCalledOnce())
    expect(attach).toHaveBeenCalledExactlyOnceWith(client().current)
    expect(hook).toMatchObject({ on: true, today: TODAY, hospitalId: HOSPITAL, epoch: 0, index: null })
    expect(link.state).toBe('ready')
    await say({ type: 'index', index: INDEX })
    expect(hook.index).toEqual(INDEX)
    expect(hook.epoch).toBe(1)
  })

  it('AC-18113.5 가진 날이 하나도 없으면 읽을 자료가 없다', async () => {
    draw()
    await waitFor(() => expect(client().index).toHaveBeenCalled())
    await say({ type: 'index', index: { v: 1, at: '', months: {} } })
    expect(hook.epoch).toBe(0)
  })

  it('AC-18113.5 통로는 Worker마다 한 번만 주고, 안 이어졌으면 거짓이다', async () => {
    const view = draw()
    const worker = { postMessage: vi.fn() }
    expect(hook.attach(worker)).toBe(true)
    expect(hook.attach(worker)).toBe(true)
    expect(attach.mock.calls.filter(([target]: unknown[]) => target === worker)).toHaveLength(1)
    vi.mocked(useUisDoor).mockReturnValue(doorHook({ state: 'disconnected' }))
    view.rerender(<UisPullProvider hospitalId={HOSPITAL}><Probe /></UisPullProvider>)
    expect(hook.attach({ postMessage: vi.fn() })).toBe(false)
  })
})

describe('불러오기 한 번', () => {
  it('AC-18108.6 앱이 쓰는 코드만 모아 부탁한다(묶음 · 고른 처방 · 재고 · 정기 주사)', async () => {
    draw()
    await started()
    expect(client().start).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: 'pull', span: { from: '2026-12-14', to: '2026-12-17' }, again: false, today: TODAY, nowHm: '12:00', quiet: false }))
    expect(new Set((client().start.mock.calls[0]![0] as { codes: string[] }).codes)).toEqual(new Set(['A1', 'B2', 'C3', 'D4', 'E5']))
    expect(hook.view).toMatchObject({ kind: 'run', progress: null })
  })

  it('AC-18108.6 코드를 못 읽으면 처방이 빠진 채 받지 않고 알린다', async () => {
    const { listStatsRxGroups } = await import('@/lib/storage/statsRxGroups')
    vi.mocked(listStatsRxGroups).mockRejectedValueOnce(new Error('x'))
    draw()
    act(() => hook.start({ from: '2026-12-14', to: '2026-12-17' }, false))
    await waitFor(() => expect(hook.view).toMatchObject({ kind: 'stopped', code: 'E-UIS-PULL', left: { from: '2026-12-14', to: '2026-12-17' } }))
    expect(client().start).not.toHaveBeenCalled()
  })

  it('AC-18112.4 도는 중 진행이 보이고, 창을 닫으려 하면 크롬이 묻고, 겹쳐 시작하지 않는다', async () => {
    draw()
    const leave = () => {
      const event = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(leave()).toBe(false)
    await started()
    const progress = { step: 'income' as const, done: 1, total: 4, files: 3, filesTotal: 12 }
    await say({ type: 'progress', progress })
    expect(hook.view).toEqual({ kind: 'run', span: { from: '2026-12-14', to: '2026-12-17' }, progress })
    expect(leave()).toBe(true)
    act(() => hook.start({ from: '2026-12-01', to: '2026-12-02' }, false))
    expect(client().start).toHaveBeenCalledOnce()
    act(() => hook.stop())
    expect(client().stop).toHaveBeenCalledOnce()
  })

  it('AC-18110.1 · AC-18112.5 · .8 끝나면 합계를 올리고, 끝 상자 · 고른 기간 · 새 숫자 신호를 준다', async () => {
    const heard = vi.fn()
    const off = onSnapshotsSaved(heard)
    draw()
    await started()
    await say({ type: 'index', index: INDEX })
    await say({ type: 'end', result: endOf() })
    await waitFor(() => expect(hook.view.kind).toBe('done'))
    expect(publishUis).toHaveBeenCalledOnce()
    expect(vi.mocked(publishUis).mock.calls[0]![0]).toMatchObject({ span: { from: '2026-12-14', to: '2026-12-17' }, today: TODAY, months: ['2026-12'], misses: ['가짜 주사 z', '12월 15일 환자별 수납'] })
    expect(hook.view).toMatchObject({ days: 2, files: 9, cards: CARDS, rsv: true, publish: 'ok' })
    expect(hook).toMatchObject({ epoch: 1, published: 1, picked: { from: '2026-12-14', to: '2026-12-17' }, pickedAt: 1 })
    expect(heard).toHaveBeenCalled()
    off()
    act(() => hook.close())
    expect(hook.view.kind).toBe('idle')
  })

  it('AC-18112.3 새로 받을 날이 없으면 의사랑을 누르지 않고 그 기간을 보이고, 그 기간 저장본만 올린다', async () => {
    draw()
    await waitFor(() => expect(client().index).toHaveBeenCalled())
    await say({ type: 'index', index: INDEX })
    expect(hook.count({ from: '2026-12-16', to: '2026-12-17' }, false)).toEqual({ all: 2, old: 2, fresh: 0 })
    await act(async () => hook.start({ from: '2026-12-16', to: '2026-12-17' }, false))
    expect(client().start).not.toHaveBeenCalled()
    expect(hook).toMatchObject({ picked: { from: '2026-12-16', to: '2026-12-17' }, pickedAt: 1, view: { kind: 'idle' } })
    await waitFor(() => expect(publishUis).toHaveBeenCalledOnce())
    expect(vi.mocked(publishUis).mock.calls[0]![0]).toMatchObject({ parts: ['span'], months: [] })
  })

  it('AC-18112.6 로그인 전이면 멈춤 상자이고 다시 불러오기는 남은 날부터다. 받은 날이 있으면 그 숫자는 올린다', async () => {
    draw()
    await started()
    await say({ type: 'end', result: endOf({ end: 'failed', code: 'E-AUTO-UIS-LOGIN', left: { from: '2026-12-16', to: '2026-12-17' } }) })
    expect(hook.view).toEqual({ kind: 'stopped', span: { from: '2026-12-14', to: '2026-12-17' }, left: { from: '2026-12-16', to: '2026-12-17' }, code: 'E-AUTO-UIS-LOGIN' })
    await waitFor(() => expect(hook.published).toBe(1))
    expect(hook.pickedAt).toBe(0)
    act(() => hook.resume())
    await waitFor(() => expect(client().start).toHaveBeenCalledTimes(2))
    expect(client().start.mock.calls[1]![0]).toMatchObject({ span: { from: '2026-12-16', to: '2026-12-17' } })
  })

  it('AC-18112.5 · AC-18112.6 끝까지 돌았어도 못 받은 날이 남으면 다 된 것으로 보이지 않고 남은 날을 알린다. 받은 숫자는 올리고 이어 받기는 남은 날부터다', async () => {
    draw()
    await started()
    const left = { from: '2026-12-16', to: '2026-12-17' }
    await say({ type: 'end', result: endOf({ left }) })
    await waitFor(() => expect(hook.published).toBe(1))
    expect(hook.view).toEqual({ kind: 'stopped', span: { from: '2026-12-14', to: '2026-12-17' }, left, code: null })
    expect(hook.pickedAt).toBe(0)
    expect(vi.mocked(publishUis).mock.calls[0]![0]).toMatchObject({ months: ['2026-12'], misses: ['가짜 주사 z', '12월 15일 환자별 수납'] })
    act(() => hook.resume())
    await waitFor(() => expect(client().start).toHaveBeenCalledTimes(2))
    expect(client().start.mock.calls[1]![0]).toMatchObject({ span: left })
  })

  it('AC-18112.6 모두 다시 받다가 멈춘 뒤 이어 받으면 남은 날도 다시 받는다(옛 자료로 다 된 것이 되지 않게)', async () => {
    draw()
    await waitFor(() => expect(client().index).toHaveBeenCalled())
    await say({ type: 'index', index: INDEX })
    await started({ from: '2026-12-14', to: '2026-12-17' }, true)
    // 남은 이틀은 앞에서 받아 둔 날이다
    await say({ type: 'end', result: endOf({ end: 'stopped', days: ['2026-12-14', '2026-12-15'], left: { from: '2026-12-16', to: '2026-12-17' } }) })
    act(() => hook.resume())
    await waitFor(() => expect(client().start).toHaveBeenCalledTimes(2))
    expect(client().start.mock.calls[1]![0]).toMatchObject({ span: { from: '2026-12-16', to: '2026-12-17' }, again: true })
    // 새로 고른 기간은 그 창에서 고른 대로다
    await say({ type: 'end', result: endOf({ end: 'stopped', days: [], left: { from: '2026-12-16', to: '2026-12-17' } }) })
    act(() => hook.start({ from: '2026-12-10', to: '2026-12-12' }, false))
    await waitFor(() => expect(client().start).toHaveBeenCalledTimes(3))
    expect(client().start.mock.calls[2]![0]).toMatchObject({ again: false })
  })

  it('AC-18112.4 올리는 동안에도 받은 엑셀 수가 그대로 보인다(0으로 돌아가지 않는다)', async () => {
    let finish: (end: { failed: []; cards: typeof CARDS }) => void = () => undefined
    vi.mocked(publishUis).mockImplementationOnce((ask) => {
      ask.onStep?.('book', 0, 2)
      return new Promise((resolve) => (finish = resolve))
    })
    draw()
    await started()
    await say({ type: 'end', result: endOf() })
    await waitFor(() => expect(hook.view).toMatchObject({ kind: 'run', progress: { step: 'book', done: 0, total: 2, files: 9, filesTotal: 9 } }))
    await act(async () => finish({ failed: [], cards: CARDS }))
    await waitFor(() => expect(hook.view.kind).toBe('done'))
  })

  it('AC-18112.6 받은 날 없이 멈추면 올리지 않는다. 모르는 번호는 불러오기 실패다', async () => {
    draw()
    await started()
    await say({ type: 'end', result: endOf({ end: 'stopped', code: null, days: [], left: { from: '2026-12-14', to: '2026-12-17' } }) })
    expect(hook.view).toMatchObject({ kind: 'stopped', code: null })
    expect(publishUis).not.toHaveBeenCalled()
    act(() => hook.resume())
    await waitFor(() => expect(client().start).toHaveBeenCalledTimes(2))
    await say({ type: 'end', result: endOf({ end: 'failed', code: 'E-NO-SUCH', days: [], left: null }) })
    expect(hook.view).toMatchObject({ kind: 'stopped', code: 'E-UIS-PULL' })
  })

  it('AC-18110.4 올리기가 실패하면 알리고 [다시 올리기]는 실패한 것만 보낸다', async () => {
    vi.mocked(publishUis).mockResolvedValueOnce({ failed: ['quick'], cards: CARDS })
    draw()
    await started()
    await say({ type: 'end', result: endOf() })
    await waitFor(() => expect(hook.view).toMatchObject({ kind: 'done', publish: 'failed' }))
    let files: unknown = null
    vi.mocked(publishUis).mockImplementationOnce(async () => {
      files = hook.view.kind === 'run' ? hook.view.progress : null
      return { failed: [], cards: CARDS }
    })
    await act(async () => hook.retryPublish())
    expect(files).toMatchObject({ step: 'publish', files: 9, filesTotal: 9 })
    await waitFor(() => expect(hook.view).toMatchObject({ kind: 'done', publish: 'ok', files: 9, cards: CARDS }))
    expect(vi.mocked(publishUis).mock.calls[1]![0]).toMatchObject({ parts: ['quick'], months: ['2026-12'] })
    expect(client().start).toHaveBeenCalledOnce()
  })

  it('AC-18109.5 · AC-18105.3 Worker가 죽으면 멈춤이고 죽은 Worker의 통로를 떼며(도우미가 불러오기를 놓게), 다음에는 새 Worker에 통로를 다시 준다', async () => {
    const detach = vi.fn()
    attach.mockReturnValueOnce(detach)
    draw()
    await started()
    const dead = client().current
    expect(attach).toHaveBeenLastCalledWith(dead)
    expect(detach).not.toHaveBeenCalled()
    act(() => {
      client().current = { postMessage: vi.fn() }
      client().onLost(dead)
    })
    expect(detach).toHaveBeenCalledOnce()
    expect(hook.view).toMatchObject({ kind: 'stopped', code: 'E-UIS-PULL' })
    act(() => hook.resume())
    await waitFor(() => expect(client().start).toHaveBeenCalledTimes(2))
    expect(attach).toHaveBeenLastCalledWith(client().current)
  })
})
