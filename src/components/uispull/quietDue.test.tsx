// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { hashUploadKey, issueUploadKey, uploadKeyAlive } from '@/lib/storage/uploadKey'
import { listUisBooks } from '@/lib/storage/uisBooks'
import type { UisState } from '@/types/uisDoor'
import type { UisIndexBlob, UisPullEnd, UisPullMessage } from '@/types/uisPull'
import { useUisPull, type PullHook } from './PullContext'
import { publishUis } from './publish'
import { UisPullProvider } from './UisPullProvider'
import { useUisDoor, type UisDoorHook } from './useUisDoor'

// 열려 있는 웹앱이 저절로 불러오기 · 열쇠 맡기기 · 밀린 새 엑셀 올리기(spec uis-helper AC-18118.4 · .6 · .7). 도우미 · Worker · 서버는 가짜, 숫자는 합성

const TODAY = '2026-12-18'
const HOSPITAL = '00000000-0000-4000-8000-000000000009'
vi.mock('@/components/clinic/useClinicProfile', () => ({
  useClinicProfile: () => ({ state: 'ready', profile: { ...defaultProfile(), emr: 'uisarang' }, saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }),
}))
vi.mock('./useUisDoor', () => ({ useUisDoor: vi.fn() }))
vi.mock('./publish', () => ({ publishUis: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn(async () => []) }))
vi.mock('@/lib/storage/sunap', () => ({ loadSunapSettings: vi.fn(async () => ({ blockGroup: null, ptGroup: null, kinds: [] })) }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(async () => []) }))
vi.mock('@/lib/storage/doctorLines', () => ({ readDoctorLines: vi.fn(async () => []) }))
vi.mock('@/lib/storage/stayCodes', () => ({ readStayCodes: vi.fn(async () => []) }))
vi.mock('@/lib/storage/injectionSettings', () => ({ loadInjectionSettings: vi.fn(async () => []) }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn(async () => ({ categories: [], items: [] })) }))
vi.mock('@/lib/storage/uisBooks', () => ({ listUisBooks: vi.fn(), saveUisBook: vi.fn() }))
vi.mock('@/lib/storage/uploadKey', async (original) => ({ ...(await original<object>()), uploadKeyAlive: vi.fn(), issueUploadKey: vi.fn() }))

const workers = vi.hoisted(() => ({ made: [] as Array<{ onMessage: (message: unknown) => void; start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }> }))
vi.mock('@/workers/uisPullClient', () => ({
  createUisPullClient: ({ onMessage }: { onMessage: (message: unknown) => void }) => {
    const current = { postMessage: vi.fn() }
    const client = { onMessage, worker: () => current, start: vi.fn(), stop: vi.fn(), index: vi.fn(), close: vi.fn() }
    workers.made.push(client)
    return client
  },
}))

const helper = { held: '' }
const call = vi.fn(async (cmd: string, args: { key?: string }) => {
  if (cmd !== 'uis.key') return {}
  if (args.key !== 'state') helper.held = await hashUploadKey(args.key!)
  return { key: helper.held }
})
const door = { attach: () => () => {}, call } as unknown as NonNullable<UisDoorHook['door']>
const stateOf = (due: boolean): UisState => ({ v: 1, quiet: { on: true, due } }) as unknown as UisState
let status: UisState
const INDEX: UisIndexBlob = { v: 1, at: '2026-12-17 20:10', months: { '2026-11': { done: ['2026-11-30'], worked: ['2026-11-30'] }, '2026-12': { done: ['2026-12-17'], worked: ['2026-12-17'] } } }
const endOf = (over: Partial<UisPullEnd> = {}): UisPullEnd => ({ end: 'done', code: null, days: ['2026-12-17'], files: 9, left: null, gaps: { rx: [], sheets: [] }, rsv: true, ...over })

let hook: PullHook
function Probe() {
  hook = useUisPull()
  return null
}
const tree = () => <UisPullProvider hospitalId={HOSPITAL}><Probe /></UisPullProvider>
const client = () => workers.made[workers.made.length - 1]!
const say = (message: UisPullMessage) => act(async () => client().onMessage(message))
const callsOf = (cmd: string) => call.mock.calls.filter(([name]) => name === cmd).map(([, args]) => args)
const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)))

// 누를 때 나눠 읽는 파일을 미리 읽어 둔다. 바쁜 PC에서는 첫 읽기가 waitFor의 1초를 넘는다
beforeAll(async () => {
  await import('./pullInputs')
}, 60_000)
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(`${TODAY}T11:00:00Z`))
  workers.made.length = 0
  helper.held = ''
  status = stateOf(true)
  vi.mocked(useUisDoor).mockImplementation(() => ({ state: 'ready', door, version: '1.1.0', status, canAsk: false, connect: vi.fn(), refresh: vi.fn() }))
  vi.mocked(publishUis).mockResolvedValue({ failed: [], cards: null })
  vi.mocked(uploadKeyAlive).mockResolvedValue(true)
  vi.mocked(issueUploadKey).mockResolvedValue(true)
  vi.mocked(listUisBooks).mockResolvedValue([
    { month: '2026-12', savedAt: '2026-12-17T11:30:00Z', size: 1 },
    { month: '2026-11', savedAt: '2026-12-17T11:30:00Z', size: 1 },
  ])
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('저절로 불러오기(웹앱이 열려 있음)', () => {
  it('AC-18118.4: 때가 되면 지난 31일부터 오늘까지 조용히 불러와 올리고, 끝 상자 없이 · 고른 기간 그대로 도우미에 끝을 알린다', async () => {
    render(tree())
    await waitFor(() => expect(client().start).toHaveBeenCalledOnce())
    expect(client().start.mock.calls[0]![0]).toMatchObject({ type: 'pull', span: { from: '2026-11-17', to: TODAY }, again: false, quiet: true })
    await say({ type: 'end', result: endOf() })
    await waitFor(() => expect(callsOf('uis.quiet.done')).toEqual([{ ok: true }]))
    expect(vi.mocked(publishUis).mock.calls[0]![0]).toMatchObject({ months: ['2026-11', '2026-12'], parts: ['days', 'books', 'quick'] })
    await waitFor(() => expect(hook.view).toEqual({ kind: 'idle' }))
    expect(hook).toMatchObject({ picked: null, pickedAt: 0, published: 1 })
  })

  it('AC-18118.4: 끝난 바로 뒤 옛 상태가 와도 다시 시작하지 않고, 1분이 지나도 때라고 하면 한 번 더 한다', async () => {
    const view = render(tree())
    await waitFor(() => expect(client().start).toHaveBeenCalledOnce())
    await say({ type: 'end', result: endOf({ end: 'failed', code: 'E-UIS-LOGIN', days: [], rsv: false }) })
    await waitFor(() => expect(callsOf('uis.quiet.done')).toEqual([{ ok: false }]))
    expect(publishUis).not.toHaveBeenCalled()
    expect(hook.view).toEqual({ kind: 'idle' })
    status = stateOf(true)
    view.rerender(tree())
    await settle()
    expect(client().start).toHaveBeenCalledOnce()
    vi.setSystemTime(new Date(`${TODAY}T11:01:30Z`))
    status = stateOf(true)
    view.rerender(tree())
    await waitFor(() => expect(client().start).toHaveBeenCalledTimes(2))
  })

  it('AC-18118.4: 사람이 누른 불러오기가 도는 중이거나 때가 아니면 시작하지 않는다', async () => {
    status = stateOf(false)
    const view = render(tree())
    await settle()
    expect(client().start).not.toHaveBeenCalled()
    act(() => hook.start({ from: '2026-12-14', to: '2026-12-17' }, false))
    status = stateOf(true)
    view.rerender(tree())
    await waitFor(() => expect(client().start).toHaveBeenCalled())
    await settle()
    expect(client().start.mock.calls.map(([ask]) => (ask as { quiet: boolean }).quiet)).toEqual([false])
  })
})

describe('버튼 불러오기 뒤', () => {
  const byHand = async () => {
    status = stateOf(false)
    render(tree())
    act(() => hook.start({ from: '2026-12-14', to: '2026-12-17' }, false))
    await waitFor(() => expect(client().start).toHaveBeenCalled())
    await say({ type: 'end', result: endOf() })
    await waitFor(() => expect(hook.view.kind).toBe('done'))
  }

  it('AC-18118.7: 올리기까지 끝나면 저절로 하기를 켜고, 살아 있는 열쇠가 없으면 새로 만들어 서버에는 SHA-256만 · 도우미에는 원문을 맡긴다', async () => {
    await byHand()
    await waitFor(() => expect(callsOf('uis.key')).toHaveLength(2))
    expect(callsOf('uis.quiet.done')).toEqual([{ ok: true }])
    const key = callsOf('uis.key')[1]!.key!
    expect(key).toMatch(/^[0-9a-f]{64}$/)
    expect(issueUploadKey).toHaveBeenCalledExactlyOnceWith('uis', await hashUploadKey(key), null)
    expect(helper.held).toBe(await hashUploadKey(key))
  })

  it('AC-18118.7: 살아 있는 열쇠가 있으면 만들지 않고, 서버가 거절하면 맡기지 않는다', async () => {
    helper.held = 'b'.repeat(64)
    await byHand()
    await settle()
    expect(uploadKeyAlive).toHaveBeenCalledWith('uis', 'b'.repeat(64))
    expect(issueUploadKey).not.toHaveBeenCalled()
    cleanup()
    call.mockClear()
    helper.held = ''
    vi.mocked(issueUploadKey).mockRejectedValue(new Error('x'))
    await byHand()
    await settle()
    expect(callsOf('uis.key')).toEqual([{ key: 'state' }])
    expect(hook.view).toMatchObject({ kind: 'done', publish: 'ok' })
  })

  it('AC-18118.5: 올리기가 실패하면 저절로 하기를 켜지 않는다', async () => {
    vi.mocked(publishUis).mockResolvedValue({ failed: ['days'], cards: null })
    await byHand()
    await settle()
    expect(callsOf('uis.quiet.done')).toEqual([])
    expect(callsOf('uis.key')).toEqual([])
  })
})

describe('밀린 새 엑셀', () => {
  beforeEach(() => {
    status = stateOf(false)
  })

  it('AC-18118.6: 이 PC 자료가 올린 파일보다 새것인 달만 뒤에서 하루 한 번 올린다', async () => {
    vi.mocked(listUisBooks).mockResolvedValue([{ month: '2026-12', savedAt: '2026-12-17T10:00:00Z', size: 1 }, { month: '2026-11', savedAt: '2026-12-17T11:30:00Z', size: 1 }])
    render(tree())
    await say({ type: 'index', index: INDEX })
    await waitFor(() => expect(publishUis).toHaveBeenCalledOnce())
    expect(vi.mocked(publishUis).mock.calls[0]![0]).toMatchObject({ months: ['2026-12'], parts: ['books'] })
    expect(hook.view).toEqual({ kind: 'idle' })
    await say({ type: 'index', index: { ...INDEX } })
    await settle()
    expect(listUisBooks).toHaveBeenCalledOnce()
    expect(publishUis).toHaveBeenCalledOnce()
  })

  it('AC-18118.6: 다 올라가 있거나 목록을 못 읽으면 올리지 않는다', async () => {
    render(tree())
    await say({ type: 'index', index: INDEX })
    await waitFor(() => expect(listUisBooks).toHaveBeenCalledOnce())
    cleanup()
    vi.mocked(listUisBooks).mockRejectedValue(new Error('x'))
    render(tree())
    await say({ type: 'index', index: INDEX })
    await settle()
    expect(publishUis).not.toHaveBeenCalled()
  })
})
