// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type FunctionComponent, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { INJECTION_DEFAULTS } from '@/lib/patients/injections'
import type { RevisitCounts, RevisitPlan, RevisitRun, RevisitTagDraft } from '@/types/revisit'

// 넣기 화면 훅(spec revisit-sync design.md 3-8 useRevisitSync, TASK-15): 계획 · 기록 · 묶음 읽기, 30초마다 다시 읽기,
// 이 PC hello · revisit.status, 열쇠 넣기(revisit.link) · 연결 시험(revisit.ping), 넣기 차례(runRevisit) · 진행, 처음 1년 멈추기 · 이어 넣기,
// 카드 저장, 꼬리표 편집기 미리 세기. 저장 층 · 통로 · 넣기 차례는 가짜다(실제 Supabase · 확장 · 도우미에 붙지 않음). 값은 모두 지어낸 것이다

const store = vi.hoisted(() => ({
  loadRevisitPlan: vi.fn(),
  listRevisitRuns: vi.fn(),
  saveRevisitSchedule: vi.fn(),
  linkRevisit: vi.fn(),
  noteRevisitTest: vi.fn(),
  claimRevisitRun: vi.fn(),
  reportRevisitRun: vi.fn(),
}))
vi.mock('@/lib/storage/revisitSync', () => store)
const rx = vi.hoisted(() => ({ listStatsRxGroups: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => rx)
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/injectionSettings', () => ({ loadInjectionSettings: vi.fn(async () => INJECTION_DEFAULTS) }))
const lanes = vi.hoisted(() => ({ takeScreenTurn: vi.fn(), openScreenBridge: vi.fn(), openRunLane: vi.fn() }))
vi.mock('./push/lane', () => lanes)
const runner = vi.hoisted(() => ({ runRevisit: vi.fn() }))
vi.mock('@/components/revisit/run/runRevisit', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/components/revisit/run/runRevisit')>()),
  runRevisit: runner.runRevisit,
}))
const pre = vi.hoisted(() => ({ openRevisitPreview: vi.fn() }))
vi.mock('@/components/revisit/run/preview', () => pre)

import { useRevisitSync } from './useRevisitSync'

const T = '2026-12-01'
const PC = 'a1b2c3d4e5f60718'
const OTHER = '0f0e0d0c0b0a0918'
const RUN_ID = '00000000-0000-4000-8000-000000000001'
const ZERO: RevisitCounts = { picked: 0, created: 0, updated: 0, same: 0, noPhone: 0, rejected: 0, duplicate: 0, tagOnly: 0 }
const VIEWING: Viewing = { hospitalId: '22222222-2222-4222-8222-222222222222', name: '가짜다른의원' }
const SOURCE = readFileSync(join(process.cwd(), 'src/components/revisit/settings/useRevisitSync.ts'), 'utf8')
// .ts 파일이라 JSX 없이 감싼다(children은 셋째 인자로)
const Provider = ViewingProvider as FunctionComponent<{ viewing: Viewing | null; children?: ReactNode }>

function plan(over: Partial<RevisitPlan> = {}): RevisitPlan {
  return {
    enabled: true,
    autoOn: true,
    firstOpenOn: true,
    eveningOn: true,
    eveningAt: '19:30',
    pcTag: PC,
    revisitHospital: 123,
    testedAt: '2026-12-01T08:46:00+09:00',
    stopError: null,
    stopAt: null,
    throughDay: '2026-11-30',
    firstFrom: '2025-11-29',
    firstTo: '2026-11-28',
    firstState: 'done',
    firstPausedOn: null,
    firstFinishedAt: '2026-11-28T13:10:00+09:00',
    today: T,
    tags: [],
    ...over,
  }
}

function run(over: Partial<RevisitRun> = {}): RevisitRun {
  return {
    id: RUN_ID,
    kind: 'open',
    from: '2026-11-30',
    to: '2026-11-30',
    startedAt: '2026-12-01T08:46:00+09:00',
    beatAt: '2026-12-01T08:47:00+09:00',
    finishedAt: '2026-12-01T08:47:00+09:00',
    stopped: false,
    error: null,
    planned: 64,
    plannedVisit: 43,
    plannedTagOnly: 21,
    batchesTotal: 1,
    batchesDone: 1,
    counts: { ...ZERO, picked: 64, created: 9, updated: 52, noPhone: 2, rejected: 1, tagOnly: 21 },
    tagCounts: {},
    ...over,
  }
}

const READY_HELLO = { state: 'ready', helperVersion: '0.16.0', extensionVersion: '0.6.0', helperUpdateAvailable: false }
const STATUS = { v: 1, hasKey: true, hospital: 123, pcTag: PC, testedAt: '2026-12-01T08:46:00+09:00' }

type Turn = { ready: Promise<void>; release: ReturnType<typeof vi.fn>; free?: () => void }
let turns: Turn[] = []
let bridge: {
  hello: ReturnType<typeof vi.fn>
  call: ReturnType<typeof vi.fn>
  stream: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
}
let replies: Record<string, unknown>

function deferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

const bridgeError = (code: string) => Object.assign(new Error(code), { code })

beforeEach(() => {
  vi.clearAllMocks()
  turns = []
  replies = { 'revisit.status': STATUS }
  store.loadRevisitPlan.mockResolvedValue(plan())
  store.listRevisitRuns.mockResolvedValue([run()])
  store.saveRevisitSchedule.mockResolvedValue(undefined)
  store.linkRevisit.mockResolvedValue(undefined)
  store.noteRevisitTest.mockResolvedValue(undefined)
  store.reportRevisitRun.mockResolvedValue(undefined)
  rx.listStatsRxGroups.mockResolvedValue([{ id: 'g1', name: '도수치료', codes: ['MM105'], out: [], cond: null, sortOrder: 0 }])
  lanes.takeScreenTurn.mockImplementation(() => {
    const turn: Turn = { ready: Promise.resolve(), release: vi.fn() }
    turns.push(turn)
    return turn
  })
  bridge = {
    hello: vi.fn(async () => READY_HELLO),
    call: vi.fn(async (cmd: string) => {
      const reply = replies[cmd]
      if (reply instanceof Error) throw reply
      return reply
    }),
    stream: vi.fn(),
    close: vi.fn(),
  }
  lanes.openScreenBridge.mockImplementation(() => bridge)
  lanes.openRunLane.mockImplementation(() => ({ bridge, worker: {}, yielding: () => false }))
  runner.runRevisit.mockResolvedValue({ state: 'done', run: RUN_ID, error: null, stopped: false, counts: ZERO })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function mount(viewing: Viewing | null = null) {
  const wrapper = ({ children }: { children: ReactNode }) => createElement(Provider, { viewing }, children)
  return renderHook(() => useRevisitSync(), { wrapper })
}

async function ready(viewing: Viewing | null = null) {
  const hook = mount(viewing)
  await waitFor(() => expect(hook.result.current.load).toBe('ready'))
  if (viewing === null) await waitFor(() => expect(hook.result.current.pc.state).not.toBe('checking'))
  return hook
}

describe('읽기 (AC-9705.1 · AC-9706.2 · 9절)', () => {
  it('AC-9705.1: 처음에 계획 · 최근 기록 10개 · 처방 묶음을 읽는다(묶음은 id · 이름 · 코드만)', async () => {
    const { result } = mount()
    expect(result.current.load).toBe('loading')
    await waitFor(() => expect(result.current.load).toBe('ready'))
    expect(store.listRevisitRuns).toHaveBeenCalledWith(10)
    expect(result.current.plan).toEqual(plan())
    expect(result.current.runs).toEqual([run()])
    await waitFor(() => expect(result.current.groups).toEqual([{ id: 'g1', name: '도수치료', codes: ['MM105'] }]))
  })

  it('9절: 계획 · 기록 읽기가 안 되면 failed이고 reload로 다시 읽는다', async () => {
    store.loadRevisitPlan.mockRejectedValueOnce(new Error('E-REVISIT-READ'))
    const { result } = mount()
    await waitFor(() => expect(result.current.load).toBe('failed'))
    await act(() => result.current.reload())
    expect(result.current.load).toBe('ready')
  })

  it('9절 · AC-9706.2: 30초마다 계획 · 기록을 조용히 다시 읽고, 다시 읽기가 안 되면 있던 값을 둔다', async () => {
    vi.useFakeTimers()
    const { result } = mount()
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(result.current.load).toBe('ready')
    expect(store.loadRevisitPlan).toHaveBeenCalledTimes(1)
    store.listRevisitRuns.mockResolvedValueOnce([run({ kind: 'evening' }), run()])
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(store.loadRevisitPlan).toHaveBeenCalledTimes(2)
    expect(result.current.runs.map((r) => r.kind)).toEqual(['evening', 'open'])
    store.loadRevisitPlan.mockRejectedValueOnce(new Error('E-REVISIT-READ'))
    await act(() => vi.advanceTimersByTimeAsync(30_000))
    expect(result.current.load).toBe('ready')
    expect(result.current.runs.map((r) => r.kind)).toEqual(['evening', 'open'])
  })

  it('9절: 화면을 떠나면 다시 읽기를 멈춘다', async () => {
    vi.useFakeTimers()
    const { unmount } = mount()
    await act(() => vi.advanceTimersByTimeAsync(0))
    unmount()
    await vi.advanceTimersByTimeAsync(90_000)
    expect(store.loadRevisitPlan).toHaveBeenCalledTimes(1)
  })
})

describe('이 PC 묻기 — hello · revisit.status (AC-9704.1 · AC-9704.4 · AC-9704.7 · AC-9703.4)', () => {
  it('AC-9704.1: 화면 차례를 잡고 hello → revisit.status를 묻고 통로를 닫고 차례를 놓는다', async () => {
    const { result } = await ready()
    expect(result.current.pc).toEqual({ state: 'ready', status: STATUS })
    expect(bridge.call).toHaveBeenCalledWith('revisit.status', {})
    expect(bridge.close).toHaveBeenCalled()
    expect(turns).toHaveLength(1)
    expect(turns[0].release).toHaveBeenCalled()
  })

  it('AC-9704.4: 도우미 · 확장이 옛 판이면 old(hello 판 글자)이고 revisit.*를 하나도 부르지 않는다', async () => {
    bridge.hello.mockResolvedValue({ state: 'ready', helperVersion: '0.15.0', extensionVersion: '0.5.0', helperUpdateAvailable: true })
    const { result } = await ready()
    expect(result.current.pc).toEqual({ state: 'old', helper: true, extension: true, helperVersion: '0.15.0', extensionVersion: '0.5.0' })
    expect(bridge.call).not.toHaveBeenCalled()
  })

  it('AC-9704.4: 도우미만 새것이고 확장이 옛 판(update-extension)이어도 old', async () => {
    bridge.hello.mockResolvedValue({ state: 'update-extension', helperVersion: '0.16.0', extensionVersion: '0.5.9', helperUpdateAvailable: false })
    const { result } = await ready()
    expect(result.current.pc).toMatchObject({ state: 'old', helper: false, extension: true })
    expect(bridge.call).not.toHaveBeenCalled()
  })

  it('AC-9703.4 · AC-9704.7: 확장 · 도우미가 없거나 revisit.status가 안 되면 none(다른 PC)', async () => {
    bridge.hello.mockResolvedValue({ state: 'no-extension', helperUpdateAvailable: false })
    const first = await ready()
    expect(first.result.current.pc).toEqual({ state: 'none' })
    first.unmount()
    bridge.hello.mockResolvedValue(READY_HELLO)
    replies['revisit.status'] = bridgeError('E-BRIDGE-DISCONNECTED')
    const second = await ready()
    expect(second.result.current.pc).toEqual({ state: 'none' })
  })

  it('AC-9704.7: 다른 PC의 열쇠(pcTag 다름)도 ready로 받아 둔다 — 넣는 PC 판단은 화면이 서버 pc_tag와 견준다', async () => {
    replies['revisit.status'] = { ...STATUS, pcTag: OTHER }
    const { result } = await ready()
    expect(result.current.pc).toEqual({ state: 'ready', status: { ...STATUS, pcTag: OTHER } })
  })
})

describe('열쇠 넣기 — revisit.link (AC-9703.2 · AC-9703.3 · AC-9704.6)', () => {
  const SAVED = { v: 1, saved: true, hospital: 123, pcTag: PC, testedAt: '2026-12-01T14:21:00+09:00' }

  it('AC-9703.2 · AC-9703.3: 기다리는 동안 busy=link, saved면 revisit_link(pcTag, 병원 번호) → 다시 읽기 → 처음 1년을 이 화면에서 시작(manual)', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ pcTag: null, revisitHospital: null, firstState: 'none', firstFrom: null, firstTo: null, firstFinishedAt: null }))
    const { result } = await ready()
    const reply = deferred<unknown>()
    bridge.call.mockImplementation(async (cmd: string) => (cmd === 'revisit.link' ? reply.promise : STATUS))
    let done!: Promise<void>
    act(() => {
      done = result.current.link()
    })
    await waitFor(() => expect(bridge.call).toHaveBeenCalledWith('revisit.link', {}))
    expect(result.current.busy).toBe('link')
    store.loadRevisitPlan.mockResolvedValue(plan({ firstState: 'none', firstFrom: null, firstTo: null, firstFinishedAt: null }))
    await act(async () => {
      reply.resolve(SAVED)
      await done
    })
    expect(store.linkRevisit).toHaveBeenCalledWith(PC, 123)
    expect(result.current.pc).toEqual({ state: 'ready', status: { v: 1, hasKey: true, hospital: 123, pcTag: PC, testedAt: SAVED.testedAt } })
    await waitFor(() => expect(runner.runRevisit).toHaveBeenCalledWith(expect.anything(), { kind: 'first', manual: true }))
  })

  it('AC-9703.3: 답이 saved:false(취소 · 창 닫힘)면 아무것도 저장하지 않고 넣기도 하지 않는다', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ pcTag: null, firstState: 'none' }))
    replies['revisit.link'] = { v: 1, saved: false }
    const { result } = await ready()
    await act(() => result.current.link())
    expect(store.linkRevisit).not.toHaveBeenCalled()
    expect(runner.runRevisit).not.toHaveBeenCalled()
    expect(result.current.busy).toBeNull()
    expect(turns.every((t) => t.release.mock.calls.length > 0)).toBe(true)
  })

  it('AC-9704.6: 열쇠 바꾸기로 저장해도 처음 1년이 이미 끝났으면(서버가 그대로 둠) 처음 1년을 다시 하지 않는다', async () => {
    replies['revisit.link'] = SAVED
    const { result } = await ready()
    await act(() => result.current.link())
    expect(store.linkRevisit).toHaveBeenCalledWith(PC, 123)
    expect(runner.runRevisit).not.toHaveBeenCalled()
  })

  it('AC-9703.2: 도우미가 오류 번호로 끝나면 그 번호를 actionError로 두고 저장하지 않는다', async () => {
    replies['revisit.link'] = bridgeError('E-HELPER-MISSING')
    const { result } = await ready()
    await act(() => result.current.link())
    expect(result.current.actionError).toBe('E-HELPER-MISSING')
    expect(store.linkRevisit).not.toHaveBeenCalled()
  })

  it('AC-9704.4: 옛 판이면 revisit.link를 부르지 않는다', async () => {
    bridge.hello.mockResolvedValue({ state: 'update-helper', helperVersion: '0.15.0', extensionVersion: '0.6.0', helperUpdateAvailable: true })
    const { result } = await ready()
    await act(() => result.current.link())
    expect(bridge.call).not.toHaveBeenCalled()
    expect(result.current.pc.state).toBe('old')
  })
})

describe('연결 시험 — revisit.ping (AC-9704.5)', () => {
  it('AC-9704.5: 되면 revisit_test(pc, null)로 적고 다시 읽는다(기다리는 동안 busy=ping)', async () => {
    const { result } = await ready()
    const reply = deferred<unknown>()
    bridge.call.mockImplementation(async (cmd: string) => (cmd === 'revisit.ping' ? reply.promise : STATUS))
    let done!: Promise<void>
    act(() => {
      done = result.current.ping()
    })
    await waitFor(() => expect(bridge.call).toHaveBeenCalledWith('revisit.ping', {}))
    expect(result.current.busy).toBe('ping')
    const reads = store.loadRevisitPlan.mock.calls.length
    await act(async () => {
      reply.resolve({ v: 1, ok: true, hospital: 123, testedAt: '2026-12-01T14:21:00+09:00' })
      await done
    })
    expect(store.noteRevisitTest).toHaveBeenCalledWith(PC, null)
    expect(store.loadRevisitPlan.mock.calls.length).toBeGreaterThan(reads)
    expect(result.current.busy).toBeNull()
    expect(result.current.actionError).toBeNull()
  })

  it.each(['E-REVISIT-KEY', 'E-REVISIT-IP', 'E-REVISIT-HOSPITAL'])('AC-9704.5: 멈춤 번호 %s면 revisit_test(pc, 번호)로 적고 띠 · 상자는 서버 값으로 그린다(actionError 없음)', async (code) => {
    replies['revisit.ping'] = bridgeError(code)
    const { result } = await ready()
    await act(() => result.current.ping())
    expect(store.noteRevisitTest).toHaveBeenCalledWith(PC, code)
    expect(result.current.actionError).toBeNull()
  })

  it('AC-9704.5: 그 밖의 번호는 적고 actionError로 보인다', async () => {
    replies['revisit.ping'] = bridgeError('E-REVISIT-NET')
    const { result } = await ready()
    await act(() => result.current.ping())
    expect(store.noteRevisitTest).toHaveBeenCalledWith(PC, 'E-REVISIT-NET')
    expect(result.current.actionError).toBe('E-REVISIT-NET')
  })
})

describe('[지금 넣기] · 처음 1년 (AC-9705.4 · AC-9706.2 · AC-9706.3)', () => {
  it('AC-9705.4: runRevisit({kind: manual, manual: true}) — 저장 층 · 묶음 · 화면 통로를 넘기고, 진행 숫자를 받아 local에 둔다', async () => {
    const { result } = await ready()
    const finished = deferred<unknown>()
    runner.runRevisit.mockReturnValueOnce(finished.promise)
    let done!: Promise<void>
    act(() => {
      done = result.current.runNow()
    })
    await waitFor(() => expect(runner.runRevisit).toHaveBeenCalledTimes(1))
    const [deps, req] = runner.runRevisit.mock.calls[0]
    expect(req).toEqual({ kind: 'manual', manual: true })
    expect(result.current.busy).toBe('run')
    expect(result.current.local).toMatchObject({ kind: 'manual', progress: null, stopping: false })
    await deps.claim({ kind: 'manual', from: T, to: T, pcTag: PC, manual: true })
    expect(store.claimRevisitRun).toHaveBeenCalledWith({ kind: 'manual', from: T, to: T, pcTag: PC, manual: true })
    await deps.report({ run: RUN_ID, done: false, stopped: false, error: null, counts: {} })
    expect(store.reportRevisitRun).toHaveBeenCalled()
    expect(await deps.rxGroups()).toEqual([{ id: 'g1', name: '도수치료', codes: ['MM105'] }])
    expect(await deps.injections()).toEqual(INJECTION_DEFAULTS)
    expect(deps.stopRequested()).toBe(false)
    const lane = deps.openLane()
    expect(lanes.openRunLane).toHaveBeenCalledTimes(1)
    expect(lane.yielding()).toBe(false)
    const progress = { phase: 'push', visit: 37, tagOnly: 15, planned: 52, batchesDone: 0, batchesTotal: 1, counts: ZERO }
    act(() => deps.onProgress(progress))
    expect(result.current.local?.progress).toEqual(progress)
    const counts = { ...ZERO, created: 7, updated: 44, noPhone: 1 }
    await act(async () => {
      finished.resolve({ state: 'done', run: RUN_ID, error: null, stopped: false, counts })
      await done
    })
    expect(result.current.local).toBeNull()
    expect(result.current.busy).toBeNull()
    expect(result.current.line).toEqual({ kind: 'done', at: expect.any(String), counts })
    expect(turns.every((t) => t.release.mock.calls.length > 0)).toBe(true)
  })

  it('9절: 잡기를 못 하면(서버 null) "다른 넣기가 돌고 있어요" 줄, 실패면 그 번호 줄', async () => {
    const { result } = await ready()
    runner.runRevisit.mockResolvedValueOnce({ state: 'busy' })
    await act(() => result.current.runNow())
    expect(result.current.line).toEqual({ kind: 'busy' })
    runner.runRevisit.mockResolvedValueOnce({ state: 'done', run: RUN_ID, error: 'E-REVISIT-NET', stopped: false, counts: ZERO })
    await act(() => result.current.runNow())
    expect(result.current.line).toEqual({ kind: 'fail', code: 'E-REVISIT-NET' })
  })

  it('AC-9704.7: 넣는 중 이 PC가 넣는 PC가 아니라고 나오면(other-pc · nokey) 이 PC를 다시 묻는다', async () => {
    const { result } = await ready()
    runner.runRevisit.mockResolvedValueOnce({ state: 'other-pc' })
    replies['revisit.status'] = { ...STATUS, pcTag: OTHER }
    await act(() => result.current.runNow())
    await waitFor(() => expect(result.current.pc).toEqual({ state: 'ready', status: { ...STATUS, pcTag: OTHER } }))
  })

  it('AC-9706.3: 이 화면이 넣는 처음 1년을 [멈추기]하면 stopRequested가 참이 되고 local.stopping', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ firstState: 'running', firstFrom: '2025-12-02', firstTo: T, firstFinishedAt: null }))
    const { result } = await ready()
    const finished = deferred<unknown>()
    runner.runRevisit.mockReturnValueOnce(finished.promise)
    let done!: Promise<void>
    act(() => {
      done = result.current.resumeFirst()
    })
    await waitFor(() => expect(runner.runRevisit).toHaveBeenCalledWith(expect.anything(), { kind: 'first', manual: true }))
    const [deps] = runner.runRevisit.mock.calls[0]
    expect(result.current.local).toMatchObject({ kind: 'first', stopping: false })
    await act(() => result.current.stopFirst())
    expect(deps.stopRequested()).toBe(true)
    expect(result.current.local?.stopping).toBe(true)
    expect(store.reportRevisitRun).not.toHaveBeenCalled()
    await act(async () => {
      finished.resolve({ state: 'done', run: RUN_ID, error: null, stopped: true, counts: ZERO })
      await done
    })
    expect(result.current.line).toBeNull()
  })

  it('AC-9706.3: 뒤에서 도는 처음 1년을 [멈추기]하면 화면 차례를 잡아(묶음 사이에서 비킴) 끝나지 않은 처음 1년 기록을 stopped로 끝 보고한다', async () => {
    const live = run({ kind: 'first', from: '2025-12-02', to: T, finishedAt: null, planned: 6214, batchesTotal: 13, batchesDone: 5 })
    store.loadRevisitPlan.mockResolvedValue(plan({ firstState: 'running', firstFrom: '2025-12-02', firstTo: T, firstFinishedAt: null }))
    store.listRevisitRuns.mockResolvedValue([live])
    const { result } = await ready()
    let free!: () => void
    lanes.takeScreenTurn.mockImplementationOnce(() => {
      const turn: Turn = { ready: new Promise<void>((resolve) => (free = resolve)), release: vi.fn() }
      turns.push(turn)
      return turn
    })
    let done!: Promise<void>
    act(() => {
      done = result.current.stopFirst()
    })
    await waitFor(() => expect(result.current.busy).toBe('stop'))
    expect(store.reportRevisitRun).not.toHaveBeenCalled()
    await act(async () => {
      free()
      await done
    })
    expect(store.reportRevisitRun).toHaveBeenCalledWith({ run: live.id, done: true, stopped: true, error: null, counts: {} })
    expect(turns.at(-1)?.release).toHaveBeenCalled()
    expect(result.current.busy).toBeNull()
  })

  it('AC-9706.3 · 9절: [이어 넣기]는 runRevisit({kind: first, manual: true})', async () => {
    store.loadRevisitPlan.mockResolvedValue(plan({ firstState: 'running', firstPausedOn: T, firstFinishedAt: null }))
    const { result } = await ready()
    await act(() => result.current.resumeFirst())
    expect(runner.runRevisit).toHaveBeenCalledWith(expect.anything(), { kind: 'first', manual: true })
  })

  it('AC-9706.4: 화면을 떠나면 이 화면이 넣던 넣기의 통로는 비킨다(yielding 참 — 처음 1년은 3분 뒤 이어 넣기)', async () => {
    const { result, unmount } = await ready()
    runner.runRevisit.mockReturnValueOnce(new Promise(() => undefined))
    act(() => {
      void result.current.runNow()
    })
    await waitFor(() => expect(runner.runRevisit).toHaveBeenCalledTimes(1))
    const [deps] = runner.runRevisit.mock.calls[0]
    const lane = deps.openLane()
    expect(lane.yielding()).toBe(false)
    unmount()
    expect(lane.yielding()).toBe(true)
    expect(turns.every((t) => t.release.mock.calls.length > 0)).toBe(true)
  })
})

describe('카드 저장 (AC-9707.3)', () => {
  it('AC-9707.3: 네 값만 저장하고 되면 참 · 계획에 바로 반영, 안 되면 거짓', async () => {
    const { result } = await ready()
    const v = { autoOn: false, firstOpenOn: true, eveningOn: false, eveningAt: '20:00' }
    let ok = false
    await act(async () => {
      ok = await result.current.saveSchedule(v)
    })
    expect(ok).toBe(true)
    expect(store.saveRevisitSchedule).toHaveBeenCalledWith(v)
    expect(result.current.plan).toMatchObject(v)
    store.saveRevisitSchedule.mockRejectedValueOnce(new Error('E-REVISIT-SAVE'))
    await act(async () => {
      ok = await result.current.saveSchedule(v)
    })
    expect(ok).toBe(false)
  })
})

describe('꼬리표 편집기 미리 세기 — countFor (AC-9708.6 자리, TASK-14가 씀)', () => {
  const RULE: RevisitTagDraft = { id: null, name: '도수', enabled: true, kind: 'rx', params: { group: 'g1' } }

  it('처음 셀 때 화면 차례를 잡고 미리 세기를 연다(한 번만). closePreview로 닫고 차례를 놓는다', async () => {
    const preview = { count: vi.fn(async () => 42), close: vi.fn() }
    pre.openRevisitPreview.mockReturnValue(preview)
    const { result } = await ready()
    const before = turns.length
    expect(await result.current.countFor(RULE)).toBe(42)
    expect(await result.current.countFor(RULE)).toBe(42)
    expect(pre.openRevisitPreview).toHaveBeenCalledTimes(1)
    expect(turns.length).toBe(before + 1)
    const deps = pre.openRevisitPreview.mock.calls[0][0]
    expect(deps.today()).toBe(T)
    deps.openLane()
    expect(lanes.openRunLane).toHaveBeenCalled()
    act(() => result.current.closePreview())
    expect(preview.close).toHaveBeenCalled()
    expect(turns.at(-1)?.release).toHaveBeenCalled()
  })

  it('넣기 · 열쇠 · 시험 앞에서는 미리 세기를 닫는다', async () => {
    const preview = { count: vi.fn(async () => 42), close: vi.fn() }
    pre.openRevisitPreview.mockReturnValue(preview)
    const { result } = await ready()
    await result.current.countFor(RULE)
    await act(() => result.current.runNow())
    expect(preview.close).toHaveBeenCalled()
  })
})

describe('보는 중 · 환자 값 (AC-9701.3 · AC-9719.2)', () => {
  it('AC-9701.3: 보는 중이면 이 PC를 묻지 않고(none) 열쇠 · 시험 · 넣기 · 저장 · 미리 세기를 하지 않는다', async () => {
    const { result } = await ready(VIEWING)
    expect(result.current.readOnly).toBe(true)
    expect(result.current.pc).toEqual({ state: 'none' })
    await act(async () => {
      await result.current.link()
      await result.current.ping()
      await result.current.runNow()
      await result.current.resumeFirst()
      await result.current.stopFirst()
      expect(await result.current.saveSchedule({ autoOn: false, firstOpenOn: false, eveningOn: false, eveningAt: '19:30' })).toBe(false)
      expect(await result.current.countFor({ id: null } as RevisitTagDraft)).toBeNull()
    })
    expect(lanes.takeScreenTurn).not.toHaveBeenCalled()
    expect(runner.runRevisit).not.toHaveBeenCalled()
    expect(store.saveRevisitSchedule).not.toHaveBeenCalled()
    expect(store.reportRevisitRun).not.toHaveBeenCalled()
  })

  it('AC-9719.2: 훅은 브라우저 저장소 · console에 쓰지 않고, Worker 몸통 · 통로 send · 차트번호 표를 다루지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m))
    const { result } = await ready()
    await act(() => result.current.runNow())
    expect(setItem).not.toHaveBeenCalled()
    for (const spy of logs) expect(spy).not.toHaveBeenCalled()
    expect(SOURCE).not.toMatch(/localStorage|sessionStorage|indexedDB|console\.|\.send\(|postMessage/)
  })
})
