// @vitest-environment jsdom
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { BridgeError } from '@/lib/bridge/protocol'
import type { InjectionsPlan, PatientsWorkerMessage } from '@/types/patients'
import { INJECTION_DEFAULTS } from '@/lib/patients/injections'
import { createHandler } from '@/workers/patients/handler'
import type { StoreFile, TargetsFile, TargetsReply } from '../../../fixtures/patients/make-fake-patients'
import { usePatientsWorker, usePatientsWorkerObject, type PatientsBridge, type PatientsWorkerHandle } from './usePatientsWorker'

// 화면 쪽 흐름(design.md '데이터 흐름', AC-604.3·604.8, AC-610). 가짜 통로·가짜 Worker로 부르는 순서를 보고,
// 옛 흐름 막기는 진짜 handler에 이어서도 본다(handler는 옛 흐름을 가려내지 못한다). 자료는 fixtures의 지어낸 값뿐이다

const R1 = { from: '2026-07-06', to: '2026-08-05' }
const R2 = { from: '2026-08-06', to: '2026-09-05' }
const M1 = { from: '2026-10-01', to: '2026-10-31' }
const M2 = { from: '2026-11-01', to: '2026-11-02' }
const FOLLOWUP_VIEW = { read: R1, base: '2026-11-02', rows: [], undecided: [], phoneLoaded: true, marksLoaded: true }
const RECALL_VIEW = { rows: [], coverage: { records: 0, from: null, short: [], trimmed: 0 } }

type Call = { cmd: string; args: Record<string, unknown>; ok(id: string): void; fail(code: string): void }

function fakeBridge() {
  const calls: Call[] = []
  const stream = vi.fn(
    (cmd: string, args: Record<string, unknown>) =>
      new Promise((resolve, reject) => {
        calls.push({
          cmd,
          args,
          ok: (id) => resolve({ id, count: 1 }),
          fail: (code) => reject(new BridgeError(code)),
        })
      }),
  )
  return { calls, stream: stream as unknown as PatientsBridge['stream'], spy: stream }
}

type Listener = (event: Event) => void
type WorkerEvent = 'message' | 'error' | 'messageerror'

/** 듣는 함수를 종류(message·error·messageerror)마다 따로 둔다. message가 error 듣기에 가면 안 된다 */
function listenerMap() {
  const byType = new Map<string, Set<Listener>>()
  const of = (type: string) => {
    let set = byType.get(type)
    if (!set) byType.set(type, (set = new Set()))
    return set
  }
  /** error는 취소할 수 있는 Event로 보낸다(preventDefault를 불렀는지 본다) */
  const fire = (type: WorkerEvent, data?: unknown) => {
    const event = type === 'message' ? new MessageEvent('message', { data }) : new Event(type, { cancelable: true })
    const preventDefault = vi.spyOn(event, 'preventDefault')
    for (const listener of [...of(type)]) listener(event)
    return { event, preventDefault }
  }
  const count = () => [...byType.values()].reduce((n, set) => n + set.size, 0)
  return {
    add: (type: string, listener: Listener) => void of(type).add(listener),
    remove: (type: string, listener: Listener) => void of(type).delete(listener),
    fire,
    count,
  }
}

function fakeWorker() {
  const posted: { type: string; [key: string]: unknown }[] = []
  const listeners = listenerMap()
  const worker: PatientsWorkerHandle = {
    postMessage: (message) => void posted.push(message as (typeof posted)[number]),
    addEventListener: listeners.add,
    removeEventListener: listeners.remove,
  }
  const emit = (message: PatientsWorkerMessage) => void listeners.fire('message', message)
  const emitError = () => listeners.fire('error')
  const emitMessageError = () => listeners.fire('messageerror')
  return { worker, posted, emit, emitError, emitMessageError, listenerCount: listeners.count }
}

/** act 안에서 부르고 그 값을 돌려준다(act는 값을 돌려주지 않는다) */
function inAct<T>(fn: () => T): T {
  let value: T | undefined
  act(() => {
    value = fn()
  })
  return value as T
}

// 다음 일로 넘어갈 때까지(약속이 다 풀릴 때까지) 기다린다
const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

function setup(wrapper?: typeof StrictMode, injections?: InjectionsPlan | null) {
  const bridge = fakeBridge()
  const worker = fakeWorker()
  const hook = renderHook((given: InjectionsPlan | null | undefined) => usePatientsWorker({ stream: bridge.stream }, worker.worker, given), { wrapper, initialProps: injections })
  const answer = async (call: Call, id: string) => {
    call.ok(id)
    await flush()
  }
  const refuse = async (call: Call, code: string) => {
    call.fail(code)
    await flush()
  }
  const reply = async (message: PatientsWorkerMessage) => {
    worker.emit(message)
    await flush()
  }
  const types = () => worker.posted.map((m) => m.type)
  const lastCall = () => bridge.calls[bridge.calls.length - 1]!
  const storeLoads = () => bridge.calls.filter((c) => c.cmd === 'store.load').length
  // store.load → stored → plan까지
  const toPlan = async (plan: { followup: { from: string; to: string }[]; recall: { from: string; to: string }[] | null; past?: { from: string; to: string }[]; code?: string }) => {
    await answer(lastCall(), 'store-1')
    await reply({ type: 'stored', ok: true, recall: plan.recall ?? [] })
    await reply({ type: 'plan', ...plan })
  }
  return { ...hook, bridge, worker, answer, refuse, reply, types, lastCall, storeLoads, toPlan }
}

const TODAY = '2026-11-02'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${TODAY}T09:00:00+09:00`) })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('usePatientsWorker: 부르는 순서 · 진행', () => {
  it('AC-610.4: 들어오면 store.load {contact:true} → stored → plan → F/U 조각 차례로 → 정기 주사 조각 → build → views', async () => {
    const t = setup()
    expect(t.bridge.calls.map((c) => [c.cmd, c.args])).toEqual([['store.load', { contact: true }]])
    expect(t.worker.posted).toEqual([])
    expect(t.result.current.status).toBe('loading')

    await t.answer(t.bridge.calls[0]!, 'store-1')
    expect(t.worker.posted).toEqual([{ type: 'stored', id: 'store-1' }])

    await t.reply({ type: 'stored', ok: true, recall: [M1, M2] })
    expect(t.worker.posted[1]).toEqual({ type: 'plan', today: TODAY })

    await t.reply({ type: 'plan', followup: [R1, R2], recall: [M1, M2] })
    expect(t.result.current.progress).toEqual({ followup: { done: 0, total: 2 }, recall: { done: 0, total: 2 } })
    // 조각은 차례로: 앞 조각의 답이 오기 전에는 다음 조각을 부르지 않는다
    expect(t.bridge.calls.slice(1).map((c) => c.args)).toEqual([{ kind: 'followup', ...R1 }])

    await t.answer(t.lastCall(), 'f1')
    expect(t.worker.posted[2]).toEqual({ type: 'piece', id: 'f1', kind: 'followup', ...R1 })
    expect(t.bridge.calls).toHaveLength(2)

    await t.reply({ type: 'piece', id: 'f1', ok: true })
    expect(t.result.current.progress.followup).toEqual({ done: 1, total: 2 })
    expect(t.lastCall().args).toEqual({ kind: 'followup', ...R2 })

    await t.answer(t.lastCall(), 'f2')
    await t.reply({ type: 'piece', id: 'f2', ok: true })
    expect(t.result.current.progress.followup).toEqual({ done: 2, total: 2 })
    expect(t.lastCall().args).toEqual({ kind: 'injection', ...M1 })

    await t.answer(t.lastCall(), 'r1')
    expect(t.worker.posted[t.worker.posted.length - 1]).toEqual({ type: 'piece', id: 'r1', kind: 'injection', ...M1 })
    await t.reply({ type: 'piece', id: 'r1', ok: true })
    expect(t.result.current.progress.recall).toEqual({ done: 1, total: 2 })
    expect(t.lastCall().args).toEqual({ kind: 'injection', ...M2 })

    await t.answer(t.lastCall(), 'r2')
    expect(t.types().includes('build')).toBe(false)
    await t.reply({ type: 'piece', id: 'r2', ok: true })
    expect(t.worker.posted[t.worker.posted.length - 1]).toEqual({ type: 'build', today: TODAY })
    expect(t.result.current.status).toBe('loading')

    const codes = {}
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: { followup_left: 1, injection_left: 2 }, codes })
    expect(t.result.current.status).toBe('done')
    expect(t.result.current.views).toEqual({ followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, codes })
    expect(t.result.current.counts).toEqual({ followup_left: 1, injection_left: 2 })
    expect(t.bridge.calls).toHaveLength(5)
  })

  it('AC-610.4: plan과 build는 같은 날로 보낸다(읽는 사이 자정이 지나도)', async () => {
    const t = setup()
    await t.toPlan({ followup: [], recall: [] })
    expect(t.worker.posted.find((m) => m.type === 'build')).toEqual({ type: 'build', today: TODAY })

    const u = setup()
    await u.answer(u.lastCall(), 'store-1')
    vi.setSystemTime(new Date(`${addDays(TODAY, 1)}T00:00:01+09:00`))
    await u.reply({ type: 'stored', ok: true, recall: [] })
    await u.reply({ type: 'plan', followup: [], recall: [] })
    expect(u.worker.posted.filter((m) => m.type === 'plan' || m.type === 'build').map((m) => m.today)).toEqual([TODAY, TODAY])
    expect(todayInKorea()).toBe(addDays(TODAY, 1))
  })

  it('AC-610.4: plan이 번호로 끝나면 읽지 않고 build로 간다(번호는 views로 온다)', async () => {
    const t = setup()
    await t.toPlan({ followup: [], recall: null, code: 'E-BRIDGE-BAD-REPLY' })
    expect(t.bridge.calls.map((c) => c.cmd)).toEqual(['store.load'])
    expect(t.types()).toEqual(['stored', 'plan', 'build'])
  })
})

describe('usePatientsWorker: 종류마다 따로 (AC-604.3)', () => {
  it('AC-604.3: F/U 조각의 통로가 거절되면 번호를 알리고 F/U만 멈춘다. 정기 주사는 끝까지 읽고 build', async () => {
    const t = setup()
    await t.toPlan({ followup: [R1, R2], recall: [M1] })
    await t.refuse(t.lastCall(), 'E-BIT-READ-FAILED')
    expect(t.worker.posted[t.worker.posted.length - 1]).toEqual({ type: 'piece', kind: 'followup', ...R1, code: 'E-BIT-READ-FAILED' })
    // 다음 F/U 조각(R2)은 부르지 않고 정기 주사로
    expect(t.bridge.calls.slice(1).map((c) => c.args)).toEqual([{ kind: 'followup', ...R1 }, { kind: 'injection', ...M1 }])
    await t.answer(t.lastCall(), 'r1')
    await t.reply({ type: 'piece', id: 'r1', ok: true })
    expect(t.types()).toContain('build')
    await t.reply({ type: 'views', followup: null, recall: RECALL_VIEW, counts: null, codes: { followup: 'E-BIT-READ-FAILED' } })
    expect(t.result.current.views).toEqual({ followup: null, recall: RECALL_VIEW, codes: { followup: 'E-BIT-READ-FAILED' } })
    expect(t.result.current.counts).toBeNull()
  })

  it('AC-604.3: Worker가 F/U 조각을 못 쓴다고 답해도(ok:false) F/U만 멈춘다', async () => {
    const t = setup()
    await t.toPlan({ followup: [R1, R2], recall: [M1] })
    await t.answer(t.lastCall(), 'f1')
    await t.reply({ type: 'piece', id: 'f1', ok: false, code: 'E-BRIDGE-BAD-REPLY' })
    expect(t.lastCall().args).toEqual({ kind: 'injection', ...M1 })
    expect(t.result.current.progress.followup).toEqual({ done: 0, total: 2 })
  })

  it('AC-604.3: 반대도 같다 — 정기 주사가 실패해도 F/U는 다 읽었고 build가 나간다', async () => {
    const t = setup()
    await t.toPlan({ followup: [R1], recall: [M1, M2] })
    await t.answer(t.lastCall(), 'f1')
    await t.reply({ type: 'piece', id: 'f1', ok: true })
    await t.refuse(t.lastCall(), 'E-BIT-READ-FAILED')
    expect(t.worker.posted[t.worker.posted.length - 2]).toEqual({ type: 'piece', kind: 'injection', ...M1, code: 'E-BIT-READ-FAILED' })
    expect(t.worker.posted[t.worker.posted.length - 1]).toEqual({ type: 'build', today: TODAY })
    // 다음 정기 주사 조각(M2)은 부르지 않는다
    expect(t.bridge.calls.map((c) => c.args)).toEqual([{ contact: true }, { kind: 'followup', ...R1 }, { kind: 'injection', ...M1 }])
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: null, counts: null, codes: { recall: 'E-BIT-READ-FAILED' } })
    expect(t.result.current.views?.codes).toEqual({ recall: 'E-BIT-READ-FAILED' })
    expect(t.result.current.views?.followup).toEqual(FOLLOWUP_VIEW)
  })

  it('AC-604.8: store.load가 거절되면 번호를 알리고 F/U만 읽어 build한다(정기 주사 조각 없음)', async () => {
    const t = setup()
    await t.refuse(t.bridge.calls[0]!, 'E-STORE-BROKEN')
    expect(t.worker.posted).toEqual([{ type: 'stored', code: 'E-STORE-BROKEN' }])
    await t.reply({ type: 'stored', ok: false, code: 'E-STORE-BROKEN', recall: [] })
    await t.reply({ type: 'plan', followup: [R1], recall: null })
    await t.answer(t.lastCall(), 'f1')
    await t.reply({ type: 'piece', id: 'f1', ok: true })
    expect(t.bridge.calls.map((c) => c.cmd)).toEqual(['store.load', 'contact.targets'])
    expect(t.types()).toContain('build')
    expect(t.result.current.progress.recall).toEqual({ done: 0, total: 0 })
  })

  it('AC-604.8: 저장을 못 불러와도 Worker가 준 그대로 — F/U는 연락 표시 없이 있고 정기 주사만 번호다', async () => {
    const t = setup()
    await t.refuse(t.bridge.calls[0]!, 'E-STORE-BROKEN')
    await t.reply({ type: 'stored', ok: false, code: 'E-STORE-BROKEN', recall: [] })
    await t.reply({ type: 'plan', followup: [], recall: null })
    const followup = { ...FOLLOWUP_VIEW, marksLoaded: false }
    await t.reply({ type: 'views', followup, recall: null, counts: null, codes: { recall: 'E-STORE-BROKEN' } })
    expect(t.result.current.views).toEqual({ followup, recall: null, codes: { recall: 'E-STORE-BROKEN' } })
    expect(t.result.current.counts).toBeNull()
  })

  it('AC-604.3: 통로 오류가 번호 없는 값이면 번호 하나(E-BRIDGE-REJECTED)로 알리고 글자는 싣지 않는다', async () => {
    const stream = vi.fn(() => Promise.reject(new Error('가상환자01 010-0000-0101')))
    const worker = fakeWorker()
    renderHook(() => usePatientsWorker({ stream: stream as unknown as PatientsBridge['stream'] }, worker.worker))
    await flush()
    expect(worker.posted).toEqual([{ type: 'stored', code: 'E-BRIDGE-REJECTED' }])
  })
})

describe('usePatientsWorker: store.load는 저절로 다시 부르지 않는다 (E-STORE-BROKEN 뒤 다음 읽기는 빈 값이다)', () => {
  it('AC-604.8: 한 번 들어오면 store.load는 한 번이다 — 다시 그려도, 통로 객체가 바뀌어도', async () => {
    const bridge = fakeBridge()
    const worker = fakeWorker()
    const { rerender } = renderHook((props: { stream: PatientsBridge['stream'] }) => usePatientsWorker(props, worker.worker), {
      initialProps: { stream: bridge.stream },
    })
    expect(bridge.calls.filter((c) => c.cmd === 'store.load')).toHaveLength(1)
    for (let i = 0; i < 3; i++) rerender({ stream: bridge.stream })
    // effect가 다시 돌게(deps가 바뀌게) 다른 함수를 줘도 부르지 않는다
    const another = vi.fn(() => new Promise(() => {}))
    rerender({ stream: another as unknown as PatientsBridge['stream'] })
    await flush()
    expect(another).not.toHaveBeenCalled()
    expect(bridge.calls.filter((c) => c.cmd === 'store.load')).toHaveLength(1)
  })

  it('AC-604.8: effect를 두 번 돌리는 StrictMode에서도 store.load는 한 번이고 흐름은 살아 있다', async () => {
    const t = setup(StrictMode)
    expect(t.storeLoads()).toBe(1)
    await t.answer(t.bridge.calls[0]!, 'store-1')
    expect(t.worker.posted).toEqual([{ type: 'stored', id: 'store-1' }])
    await t.reply({ type: 'stored', ok: true, recall: [] })
    expect(t.types()).toEqual(['stored', 'plan'])
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-604.8: E-STORE-BROKEN이 나도 다시 부르지 않고 번호를 그대로 둔다. reload를 불러야만 두 번째 store.load가 나간다', async () => {
    const t = setup()
    await t.refuse(t.bridge.calls[0]!, 'E-STORE-BROKEN')
    await t.reply({ type: 'stored', ok: false, code: 'E-STORE-BROKEN', recall: [] })
    await t.reply({ type: 'plan', followup: [], recall: null })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: null, counts: null, codes: { recall: 'E-STORE-BROKEN' } })
    t.rerender()
    t.rerender()
    await flush()
    expect(t.storeLoads()).toBe(1)
    expect(t.result.current.views?.codes.recall).toBe('E-STORE-BROKEN')

    act(() => t.result.current.reload())
    expect(t.storeLoads()).toBe(2)
    await flush()
    expect(t.storeLoads()).toBe(2)
  })

  it('AC-604.8: 조각·저장이 실패해도 store.load를 다시 부르지 않는다', async () => {
    const t = setup()
    await t.toPlan({ followup: [R1], recall: [M1] })
    await t.refuse(t.lastCall(), 'E-BIT-READ-FAILED')
    await t.refuse(t.lastCall(), 'E-BIT-READ-FAILED')
    await t.reply({ type: 'views', followup: null, recall: null, counts: null, codes: { followup: 'E-BIT-READ-FAILED', recall: 'E-BIT-READ-FAILED', store: 'E-STORE-FAILED' } })
    await flush()
    expect(t.storeLoads()).toBe(1)
    expect(t.bridge.calls).toHaveLength(3)
  })
})

describe('usePatientsWorker: [다시 불러오기] (AC-604.8, 옛 흐름 막기)', () => {
  it('AC-604.8: reload는 Worker에 {type:"reload"}를 먼저 보낸 뒤 새 store.load를 부르고, 보던 것을 비운다', async () => {
    const t = setup()
    await t.toPlan({ followup: [], recall: [] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: { followup_left: 1, injection_left: 1 }, codes: {} })
    expect(t.result.current.status).toBe('done')
    t.worker.posted.length = 0
    const order: string[] = []
    const post = t.worker.worker.postMessage
    t.worker.worker.postMessage = (message, transfer) => {
      order.push(`post:${(message as { type: string }).type}`)
      post(message, transfer)
    }
    t.bridge.spy.mockImplementationOnce(((cmd: string) => {
      order.push(`stream:${cmd}`)
      return new Promise(() => {})
    }) as never)

    act(() => t.result.current.reload())
    expect(order).toEqual(['post:reload', 'stream:store.load'])
    expect(t.result.current.status).toBe('loading')
    expect(t.result.current.views).toBeNull()
    expect(t.result.current.counts).toBeNull()
    expect(t.result.current.progress).toEqual({ followup: { done: 0, total: 0 }, recall: { done: 0, total: 0 } })
  })

  it('AC-604.8: reload 뒤에 끝난 옛 조각 스트림은 Worker에 보내지 않고, 옛 흐름의 다음 조각도 부르지 않는다', async () => {
    const t = setup()
    await t.toPlan({ followup: [R1, R2], recall: [M1] })
    const oldPiece = t.lastCall()
    act(() => t.result.current.reload())
    const callsAfterReload = t.bridge.calls.length
    t.worker.posted.length = 0

    await t.answer(oldPiece, 'old-f1')
    expect(t.worker.posted).toEqual([])
    expect(t.bridge.calls).toHaveLength(callsAfterReload)
  })

  it('AC-604.8: reload 뒤에 거절된 옛 조각 스트림도 번호를 보내지 않는다', async () => {
    const t = setup()
    await t.toPlan({ followup: [R1], recall: [] })
    const oldPiece = t.lastCall()
    act(() => t.result.current.reload())
    t.worker.posted.length = 0
    await t.refuse(oldPiece, 'E-BRIDGE-DISCONNECTED')
    expect(t.worker.posted).toEqual([])
  })

  it('AC-604.8: reload 뒤에 끝나거나 거절된 옛 store.load는 Worker에 보내지 않는다', async () => {
    for (const end of ['ok', 'fail'] as const) {
      const t = setup()
      const oldLoad = t.bridge.calls[0]!
      act(() => t.result.current.reload())
      t.worker.posted.length = 0
      if (end === 'ok') await t.answer(oldLoad, 'old-store')
      else await t.refuse(oldLoad, 'E-BRIDGE-DISCONNECTED')
      expect(t.worker.posted).toEqual([])
      cleanup()
    }
  })

  it('AC-604.8: reload 뒤에 오는 옛 답(piece·stored·plan·views)은 새 흐름을 움직이지 않는다', async () => {
    const t = setup()
    await t.toPlan({ followup: [R1], recall: [M1] })
    await t.answer(t.lastCall(), 'old-f1')
    act(() => t.result.current.reload())
    t.worker.posted.length = 0
    const calls = t.bridge.calls.length

    await t.reply({ type: 'piece', id: 'old-f1', ok: true })
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await t.reply({ type: 'plan', followup: [R2], recall: [] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: { followup_left: 9, injection_left: 9 }, codes: {} })

    expect(t.worker.posted).toEqual([])
    expect(t.bridge.calls).toHaveLength(calls)
    expect(t.result.current.status).toBe('loading')
    expect(t.result.current.views).toBeNull()
    expect(t.result.current.counts).toBeNull()
    expect(t.result.current.progress).toEqual({ followup: { done: 0, total: 0 }, recall: { done: 0, total: 0 } })
  })

  it('AC-604.8: 새 흐름은 처음부터 끝까지 그대로 돈다', async () => {
    const t = setup()
    await t.toPlan({ followup: [R1], recall: [] })
    act(() => t.result.current.reload())
    await t.answer(t.lastCall(), 'store-2')
    expect(t.worker.posted[t.worker.posted.length - 1]).toEqual({ type: 'stored', id: 'store-2' })
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await t.reply({ type: 'plan', followup: [R2], recall: [] })
    await t.answer(t.lastCall(), 'f2')
    await t.reply({ type: 'piece', id: 'f2', ok: true })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} })
    expect(t.result.current.status).toBe('done')
  })
})

describe('usePatientsWorker: 진짜 handler에 이어서 (옛 흐름이 새 읽기를 망치지 않는다)', () => {
  const ROOT = process.cwd()
  const fake = <T>(name: string): T => JSON.parse(readFileSync(join(ROOT, 'fixtures/patients/fake', name), 'utf8')) as T
  const FOLLOWUP = fake<TargetsFile>('targets-followup.json')
  const INJECTION = fake<TargetsFile>('targets-injection.json')
  const FIRST = fake<StoreFile>('store-first.json').contact

  type Held = { cmd: string; id: string; deliver(): void; resolve(): void }

  // 진짜 handler를 Worker 자리에, 조각은 진짜처럼 포트로 넣는다. shouldHold가 true인 스트림은 release 때까지 끝나지 않는다
  function realSetup(shouldHold: (cmd: string, nth: number) => boolean) {
    const listeners = listenerMap()
    const toWorker: { type: string; id?: string }[] = []
    const saves: unknown[] = []
    const handler = createHandler({
      post: (message) => void listeners.fire('message', message),
    })
    handler.setPort({
      postMessage: (message) => {
        const sent = message as { ticket: number }
        saves.push(message)
        setTimeout(() => handler.onPort({ type: 'sent', ticket: sent.ticket, ok: true }), 0)
      },
    })
    const worker: PatientsWorkerHandle = {
      postMessage: (message) => {
        toWorker.push(message as (typeof toWorker)[number])
        handler.onScreen(message)
      },
      addEventListener: listeners.add,
      removeEventListener: listeners.remove,
    }
    const deliver = (id: string, value: unknown) => {
      const text = JSON.stringify(value)
      handler.onPort({ type: 'chunk', id, seq: 0, data: text })
      handler.onPort({ type: 'end', id, count: 1, bytes: Buffer.byteLength(text, 'utf8'), sha256: createHash('sha256').update(text, 'utf8').digest('hex') })
    }
    const pieceFor = (args: { kind?: string; from?: string; to?: string }): TargetsReply => {
      const file = args.kind === 'followup' ? FOLLOWUP : INJECTION
      const found = file.pieces.find((p) => p.from === args.from && p.to === args.to)
      if (!found) throw new Error(`fixtures에 없는 조각 ${args.kind} ${args.from}`)
      return found
    }
    const held: Held[] = []
    let n = 0
    const counts = new Map<string, number>()
    const stream = (cmd: string, args: Record<string, unknown>) =>
      new Promise((resolve) => {
        const id = `req-${++n}`
        const nth = (counts.get(cmd) ?? 0) + 1
        counts.set(cmd, nth)
        const value = cmd === 'store.load' ? { contact: FIRST } : pieceFor(args)
        const finish = () => resolve({ id, count: 1 })
        if (shouldHold(cmd, nth)) held.push({ cmd, id, deliver: () => deliver(id, value), resolve: finish })
        else {
          deliver(id, value)
          finish()
        }
      })
    return { worker, toWorker, saves, held, stream: stream as unknown as PatientsBridge['stream'], counts }
  }

  // 큰 자료의 SHA-256은 스레드에서 돈다. 진짜 시계로 기다린다
  const settled = (check: () => void) => waitFor(check, { timeout: 15_000, interval: 5 })

  it('AC-604.3·AC-604.8: reload 전 F/U 스트림이 다음 plan 뒤에 끝나도 Worker에 가지 않아 F/U가 E-BRIDGE-BAD-REPLY로 실패하지 않는다', { timeout: 30_000 }, async () => {
    // 첫 F/U 조각(옛 흐름)과 reload 뒤 첫 F/U 조각(새 흐름, plan이 지난 시점)을 잡아 둔다
    const r = realSetup((cmd, nth) => cmd === 'contact.targets' && (nth === 1 || nth === 2))
    const { result } = renderHook(() => usePatientsWorker({ stream: r.stream }, r.worker))
    await settled(() => expect(r.held).toHaveLength(1))
    const old = r.held[0]!

    act(() => result.current.reload())
    await settled(() => expect(r.held).toHaveLength(2))
    const fresh = r.held[1]!

    // 옛 답이 지금(다음 plan 뒤) 도착한다
    old.deliver()
    old.resolve()
    await flush()
    expect(r.toWorker.filter((m) => m.type === 'piece' && m.id === old.id)).toEqual([])

    fresh.deliver()
    fresh.resolve()
    await settled(() => expect(result.current.status).toBe('done'))
    expect(result.current.views?.codes.followup).toBeUndefined()
    expect(result.current.views?.followup).not.toBeNull()
    expect(result.current.views?.recall).not.toBeNull()
    expect(result.current.counts).not.toBeNull()
  })

  it('AC-604.8: reload 전 store.load가 새 읽기 도중에 끝나도 Worker에 가지 않아 저장이 막히지 않는다([연락함]이 저장된다)', { timeout: 30_000 }, async () => {
    // 첫 store.load(옛 흐름)와 새 흐름의 첫 F/U 조각을 잡아 둔다
    const r = realSetup((cmd, nth) => (cmd === 'store.load' && nth === 1) || (cmd === 'contact.targets' && nth === 1))
    const { result } = renderHook(() => usePatientsWorker({ stream: r.stream }, r.worker))
    await settled(() => expect(r.held).toHaveLength(1))
    const old = r.held[0]!

    act(() => result.current.reload())
    await settled(() => expect(r.held).toHaveLength(2))
    const piece = r.held[1]!

    old.deliver()
    old.resolve()
    await flush()
    expect(r.toWorker.filter((m) => m.type === 'stored').map((m) => m.id)).toEqual(['req-2'])

    piece.deliver()
    piece.resolve()
    await settled(() => expect(result.current.status).toBe('done'))
    const views = result.current.views!
    expect(views.codes).toEqual({})
    expect(views.followup?.marksLoaded).toBe(true)

    const replies: unknown[] = []
    result.current.listen((message) => replies.push(message))
    const key = views.followup!.rows[0]!.key
    const savesBefore = r.saves.length
    act(() => result.current.post({ type: 'mark', key, on: true, today: TODAY }))
    await settled(() => expect(replies).toContainEqual(expect.objectContaining({ type: 'marked', key, ok: true })))
    expect(r.saves.length).toBe(savesBefore + 1)
  })
})

describe('usePatientsWorker: 도구로 가는 길(TASK-11~14가 쓴다)', () => {
  it('AC-610.4: post는 filter·mark를 Worker에 보내고, listen은 filtered·marked를 받는다. 그만 받기도 된다', async () => {
    const t = setup()
    const filters = { kind: '' as const, includeCond: false, includePast: false }
    act(() => t.result.current.post({ type: 'filter', tool: 'followup', filters }))
    expect(t.worker.posted[t.worker.posted.length - 1]).toEqual({ type: 'filter', tool: 'followup', filters })

    const got: unknown[] = []
    const stop = t.result.current.listen((message) => got.push(message))
    const filtered = { type: 'filtered' as const, tool: 'followup' as const, rows: [], undecided: [], copy: { list: '', listWithDate: '' } }
    const marked = { type: 'marked' as const, key: 'f|a', ok: true, counts: { followup_left: 3, injection_left: 4 } }
    await t.reply(filtered)
    await t.reply(marked)
    expect(got).toEqual([filtered, marked])
    stop()
    await t.reply(filtered)
    expect(got).toHaveLength(2)
  })

  it('AC-610.4: 건수는 views와 marked의 것 중 나중 것이다', async () => {
    const t = setup()
    await t.toPlan({ followup: [], recall: [] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: { followup_left: 1, injection_left: 1 }, codes: {} })
    await t.reply({ type: 'marked', key: 'f|a', ok: true, counts: { followup_left: 0, injection_left: 1 } })
    expect(t.result.current.counts).toEqual({ followup_left: 0, injection_left: 1 })
  })

  it('AC-610.4: 다 읽은 뒤 연락함으로 바뀐 views는 그대로 받는다', async () => {
    const t = setup()
    await t.toPlan({ followup: [], recall: [] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} })
    const changed = { ...FOLLOWUP_VIEW, base: '2026-11-03' }
    await t.reply({ type: 'views', followup: changed, recall: RECALL_VIEW, counts: null, codes: {} })
    expect(t.result.current.views?.followup).toEqual(changed)
  })

  it('AC-610.4: 화면을 떠나면 Worker 듣기를 멈추고, 끝난 스트림으로 다음 일을 하지 않는다', async () => {
    const t = setup()
    const load = t.bridge.calls[0]!
    t.unmount()
    expect(t.worker.listenerCount()).toBe(0)
    load.ok('store-1')
    await flush()
    expect(t.worker.posted).toEqual([])
  })
})

/**
 * 전역 Worker 자리의 가짜. 스크립트를 못 불러온 Worker처럼 받은 메시지에는 아무것도 답하지 않는다.
 * fire로 error·messageerror를 낸다(진짜 Worker처럼 두 번째 오류는 저절로 나지 않는다)
 */
function stubWorker() {
  const made: FakeWorker[] = []
  class FakeWorker {
    terminate = vi.fn()
    posted: unknown[] = []
    private listeners = listenerMap()
    addEventListener = this.listeners.add
    removeEventListener = this.listeners.remove
    fire = (type: 'error' | 'messageerror') => inAct(() => this.listeners.fire(type))
    listenerCount = () => this.listeners.count()
    constructor(
      public url: unknown,
      public options: unknown,
    ) {
      made.push(this)
    }
    postMessage(message: unknown) {
      this.posted.push(message)
    }
  }
  vi.stubGlobal('Worker', FakeWorker)
  return made
}

const handleOf = (worker: Worker | null) => worker as unknown as PatientsWorkerHandle

describe('usePatientsWorker: 엑셀 길 (spec patients-excel TASK-7)', () => {
  const EXCEL_DONE = {
    type: 'excel' as const,
    ask: 1,
    tool: 'followup' as const,
    ok: true as const,
    bytes: new Uint8Array([1, 2]).buffer,
    fileName: 'F-U명단_2026-11-03_2026-11-03.xlsx',
    count: 2,
  }
  const EXCEL_FAILED = { type: 'excel' as const, ask: 2, tool: 'revisit-recall' as const, ok: false as const, code: 'E-PATIENTS-EXCEL' }

  it('AC-9601.3·AC-8603.7 post는 excel·revisit-excel(넣을 날짜 day, 줄마다 7칸)·revisit-mark를 그대로 Worker에 보낸다', () => {
    const t = setup()
    const excel = { type: 'excel' as const, ask: 1, tool: 'followup' as const, filters: { kind: '' as const, includeCond: false, includePast: false } }
    const revisitExcel = { type: 'revisit-excel' as const, ask: 2, tool: 'recall' as const, day: addDays(TODAY, 1), rows: [['가상인', '01000000000', '', '1', '', '연골주사', '']] }
    const revisitMark = { type: 'revisit-mark' as const, keys: ['v|r|cart|1|2026-11-03'], on: true, today: TODAY }
    act(() => {
      t.result.current.post(excel)
      t.result.current.post(revisitExcel)
      t.result.current.post(revisitMark)
    })
    expect(t.worker.posted.slice(-3)).toEqual([excel, revisitExcel, revisitMark])
  })

  it('AC-9601.3 listen은 excel 답(바이트 그대로)을 받는다. 그만 받기도 된다', async () => {
    const t = setup()
    const got: unknown[] = []
    const stop = t.result.current.listen((message) => got.push(message))
    await t.reply(EXCEL_DONE)
    await t.reply(EXCEL_FAILED)
    expect(got).toEqual([EXCEL_DONE, EXCEL_FAILED])
    expect((got[0] as typeof EXCEL_DONE).bytes).toBe(EXCEL_DONE.bytes)
    stop()
    await t.reply(EXCEL_DONE)
    expect(got).toHaveLength(2)
  })

  it('AC-9601.3 excel 답은 읽는 중에도 듣는 쪽에 가고 보기 모양·건수·읽는 중을 바꾸지 않는다', async () => {
    const t = setup()
    const got: unknown[] = []
    t.result.current.listen((message) => got.push(message))
    await t.reply(EXCEL_DONE)
    expect(got).toEqual([EXCEL_DONE])
    expect(t.result.current.status).toBe('loading')
    expect(t.result.current.views).toBeNull()
    expect(t.result.current.counts).toBeNull()
  })
})

describe('usePatientsWorker: 구글 예약 명단 길 (spec revisit-gcal TASK-4)', () => {
  // 지어낸 예약 줄·보기 모양
  const DAY = addDays(TODAY, 1)
  const GCAL_LIST = {
    type: 'gcal-list' as const,
    ask: 3,
    day: DAY,
    appts: [
      { id: 'ap-1', start: 600, len: 50, name: '가상인', chart: '1001', kindName: '도수', staffMark: '김', cancelled: false },
      { id: 'ap-2', start: 630, len: 20, name: '가상인', chart: '1001', kindName: '충격파', staffMark: null, cancelled: true },
    ],
  }
  const GCAL_VIEW = {
    type: 'gcal-view' as const,
    ask: 3,
    ok: true as const,
    view: {
      day: DAY,
      rows: [{ key: 'g|20261103|1001', name: '가상인', chart: '1001', phone: '010-0000-0000', time: '10:00', items: '도수', note: '10:00 도수 50분 (김)', fu: true, revisit: false }],
      cancelled: 1,
      marksLoaded: true,
    },
  }
  const GCAL_REJECTED = { type: 'gcal-view' as const, ask: 4, ok: false as const, code: 'E-BRIDGE-REJECTED' }

  it('AC-9007.6: post는 gcal-list를 바꾸지 않고 그대로 Worker에 보낸다', () => {
    const t = setup()
    act(() => t.result.current.post(GCAL_LIST))
    const last = t.worker.posted[t.worker.posted.length - 1]
    expect(last).toEqual(GCAL_LIST)
    expect(last).toBe(GCAL_LIST)
  })

  it('AC-9007.6: listen은 gcal-view(ok·거절)를 그대로 받는다. 그만 받기도 된다', async () => {
    const t = setup()
    const got: unknown[] = []
    const stop = t.result.current.listen((message) => got.push(message))
    await t.reply(GCAL_VIEW)
    await t.reply(GCAL_REJECTED)
    expect(got).toEqual([GCAL_VIEW, GCAL_REJECTED])
    expect(got[0]).toBe(GCAL_VIEW)
    stop()
    await t.reply(GCAL_VIEW)
    expect(got).toHaveLength(2)
  })

  it('AC-9007.6: gcal-view는 읽는 중에도 듣는 쪽에 가고 보기 모양·건수·읽는 중을 바꾸지 않는다', async () => {
    const t = setup()
    const got: unknown[] = []
    t.result.current.listen((message) => got.push(message))
    await t.reply(GCAL_VIEW)
    expect(got).toEqual([GCAL_VIEW])
    expect(t.result.current.status).toBe('loading')
    expect(t.result.current.views).toBeNull()
    expect(t.result.current.counts).toBeNull()
  })

  it('AC-9007.6: 다 읽은 뒤 gcal-view가 와도 views·counts는 그대로다(같은 객체)', async () => {
    const t = setup()
    await t.toPlan({ followup: [], recall: [] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: { followup_left: 2, injection_left: 5 }, codes: {} })
    const views = t.result.current.views
    const counts = t.result.current.counts
    const got: unknown[] = []
    t.result.current.listen((message) => got.push(message))
    await t.reply(GCAL_VIEW)
    await t.reply(GCAL_REJECTED)
    expect(got).toEqual([GCAL_VIEW, GCAL_REJECTED])
    expect(t.result.current.status).toBe('done')
    expect(t.result.current.views).toBe(views)
    expect(t.result.current.counts).toBe(counts)
    expect(t.result.current.counts).toEqual({ followup_left: 2, injection_left: 5 })
  })
})

describe('usePatientsWorker: Worker 오류 (AC-610.6)', () => {
  const FAILED_VIEWS = { followup: null, recall: null, codes: { followup: 'E-ANALYZE-FAILED', recall: 'E-ANALYZE-FAILED' } }
  const expectFailed = (api: { status: string; views: unknown; counts: unknown }) => {
    expect(api.status).toBe('done')
    expect(api.views).toEqual(FAILED_VIEWS)
    expect(api.counts).toBeNull()
  }

  // 들어온 직후(store.load 기다림) · 조각 읽는 중 · build 뒤 views 기다림
  const STAGES = {
    'store.load를 기다리는 중': async () => setup(),
    '조각을 읽는 중': async () => {
      const t = setup()
      await t.toPlan({ followup: [R1, R2], recall: [M1] })
      await t.answer(t.lastCall(), 'f1')
      return t
    },
    'build 뒤 views를 기다리는 중': async () => {
      const t = setup()
      await t.toPlan({ followup: [], recall: [] })
      expect(t.types()).toContain('build')
      return t
    },
  }

  it.each(Object.keys(STAGES) as (keyof typeof STAGES)[])('AC-610.6: %s error가 나면 읽는 중에 머물지 않는다 — 두 도구 모두 E-ANALYZE-FAILED, 건수 null, preventDefault로 콘솔에 남기지 않는다', async (stage) => {
    const t = await STAGES[stage]()
    expect(t.result.current.status).toBe('loading')
    const { preventDefault } = inAct(() => t.worker.emitError())
    expectFailed(t.result.current)
    expect(preventDefault).toHaveBeenCalled()
  })

  it('AC-610.6: 다 읽은 뒤에 error가 나도 보던 명단을 버리고 두 도구 모두 카드다(건수 null)', async () => {
    const t = setup()
    await t.toPlan({ followup: [], recall: [] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: { followup_left: 1, injection_left: 2 }, codes: {} })
    expect(t.result.current.status).toBe('done')
    act(() => void t.worker.emitError())
    expectFailed(t.result.current)
  })

  it.each(['읽는 중', '다 읽은 뒤'])('AC-610.6: %s messageerror도 같다', async (when) => {
    const t = setup()
    if (when === '다 읽은 뒤') {
      await t.toPlan({ followup: [], recall: [] })
      await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: { followup_left: 1, injection_left: 2 }, codes: {} })
    } else await t.toPlan({ followup: [R1], recall: [M1] })
    act(() => void t.worker.emitMessageError())
    expectFailed(t.result.current)
  })

  it('AC-610.6: 그 흐름을 버린다 — 오류 뒤에 끝난 스트림은 Worker에 보내지 않고, 늦게 온 답(piece·stored·plan·views·marked)은 아무것도 바꾸지 않는다', async () => {
    const t = setup()
    await t.toPlan({ followup: [R1, R2], recall: [M1] })
    const pending = t.lastCall()
    act(() => void t.worker.emitError())
    t.worker.posted.length = 0
    const calls = t.bridge.calls.length

    await t.answer(pending, 'late-f1')
    await t.reply({ type: 'piece', id: 'late-f1', ok: true })
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await t.reply({ type: 'plan', followup: [R2], recall: [] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: { followup_left: 9, injection_left: 9 }, codes: {} })
    await t.reply({ type: 'marked', key: 'f|a', ok: true, counts: { followup_left: 8, injection_left: 9 } })

    expect(t.worker.posted).toEqual([])
    expect(t.bridge.calls).toHaveLength(calls)
    expectFailed(t.result.current)
  })

  it('AC-610.6: 오류를 낸 Worker로는 새 흐름을 시작하지 않는다 — [다시 불러오기]도 그 Worker에 reload·store.load를 보내지 않는다', async () => {
    const t = setup()
    act(() => void t.worker.emitError())
    t.worker.posted.length = 0
    act(() => t.result.current.reload())
    await flush()
    expect(t.worker.posted).toEqual([])
    expect(t.storeLoads()).toBe(1)
    expectFailed(t.result.current)
  })

  it('AC-610.6: 통로가 열리기 전에(명단 훅을 붙이기 전에) 오류를 낸 Worker — preventDefault, 붙이면 바로 카드이고 store.load를 부르지 않는다', () => {
    const made = stubWorker()
    const object = renderHook(() => usePatientsWorkerObject())
    const { preventDefault } = made[0]!.fire('error')

    const bridge = fakeBridge()
    const list = renderHook(() => usePatientsWorker({ stream: bridge.stream }, handleOf(object.result.current)))
    expectFailed(list.result.current)
    expect(bridge.spy).not.toHaveBeenCalled()
    expect(made[0]!.posted).toEqual([])
    expect(preventDefault).toHaveBeenCalled()
  })

  it('AC-610.6: messageerror를 낸 Worker도 붙이면 바로 카드이고 store.load를 부르지 않는다', () => {
    const made = stubWorker()
    const object = renderHook(() => usePatientsWorkerObject())
    made[0]!.fire('messageerror')
    const bridge = fakeBridge()
    const list = renderHook(() => usePatientsWorker({ stream: bridge.stream }, handleOf(object.result.current)))
    expectFailed(list.result.current)
    expect(bridge.spy).not.toHaveBeenCalled()
  })

  it('AC-610.6: 명단 자리를 다시 그려도(훅을 새로 붙여도) 오류를 낸 Worker에는 store.load를 부르지 않고 카드다', async () => {
    const t = setup()
    act(() => void t.worker.emitError())
    t.unmount()
    const bridge = fakeBridge()
    const again = renderHook(() => usePatientsWorker({ stream: bridge.stream }, t.worker.worker))
    await flush()
    expectFailed(again.result.current)
    expect(bridge.spy).not.toHaveBeenCalled()
  })

  it('AC-610.6: [다시 불러오기]는 오류를 낸 Worker를 끝내고 새 Worker를 만든다. 새 Worker로 붙으면 store.load부터 읽고(읽는 중), 새 Worker도 오류면 다시 카드다', async () => {
    const made = stubWorker()
    const object = renderHook(() => usePatientsWorkerObject())
    const dead = made[0]!
    const bridge = fakeBridge()
    const first = renderHook(() => usePatientsWorker({ stream: bridge.stream }, handleOf(object.result.current)))
    expect(first.result.current.status).toBe('loading')
    // 스크립트를 못 불러온 Worker: 오류 하나만 내고 무엇을 보내도 답하지 않는다(stored를 보내도 답이 없다)
    bridge.calls[0]!.ok('store-1')
    await flush()
    expect(dead.posted).toEqual([{ type: 'stored', id: 'store-1' }])
    dead.fire('error')
    expectFailed(first.result.current)
    dead.posted.length = 0

    act(() => first.result.current.reload())
    expect(dead.terminate).toHaveBeenCalledTimes(1)
    expect(made).toHaveLength(2)
    const fresh = made[1]!
    expect(object.result.current).toBe(fresh)
    expect(fresh.terminate).not.toHaveBeenCalled()
    expect(dead.posted).toEqual([])
    expect(fresh.posted).toEqual([])
    expect(bridge.calls.filter((c) => c.cmd === 'store.load')).toHaveLength(1)

    // 통로가 새 Worker로 다시 붙어 ready가 되면 명단 자리를 새로 그린다(PatientsEntry)
    first.unmount()
    expect(dead.listenerCount()).toBe(0)
    const second = renderHook(() => usePatientsWorker({ stream: bridge.stream }, handleOf(object.result.current)))
    expect(second.result.current.status).toBe('loading')
    expect(bridge.calls.map((c) => c.cmd)).toEqual(['store.load', 'store.load'])

    fresh.fire('error')
    expectFailed(second.result.current)
  })

  it('AC-610.6: Worker 오류가 없으면 [다시 불러오기]는 지금처럼 같은 Worker에 reload를 먼저 보내고 새 Worker를 만들지 않는다', async () => {
    const made = stubWorker()
    const object = renderHook(() => usePatientsWorkerObject())
    const bridge = fakeBridge()
    const list = renderHook(() => usePatientsWorker({ stream: bridge.stream }, handleOf(object.result.current)))
    act(() => list.result.current.reload())
    expect(made).toHaveLength(1)
    expect(made[0]!.terminate).not.toHaveBeenCalled()
    expect(made[0]!.posted).toEqual([{ type: 'reload' }])
    expect(bridge.calls.map((c) => c.cmd)).toEqual(['store.load', 'store.load'])
    expect(list.result.current.status).toBe('loading')
  })
})

describe('usePatientsWorkerObject: Worker 한 개 (AC-610.4)', () => {
  it('AC-610.4: 한 번 만들고 다시 그려도 그대로이며, 화면을 떠나면 끝내고 듣기를 멈춘다', async () => {
    const made = stubWorker()
    const { result, rerender, unmount } = renderHook(() => usePatientsWorkerObject())
    expect(made).toHaveLength(1)
    expect(String(made[0]!.url)).toMatch(/workers\/patients\.worker\.ts/)
    const first = result.current
    expect(first).not.toBeNull()
    rerender()
    expect(result.current).toBe(first)
    expect(made).toHaveLength(1)
    unmount()
    expect(made[0]!.terminate).toHaveBeenCalledTimes(1)
    expect(made[0]!.listenerCount()).toBe(0)
  })

  it('AC-610.4: StrictMode의 두 번째 effect 뒤에는 끝내지 않은 Worker 하나만 쓴다', () => {
    const made = stubWorker()
    const { result } = renderHook(() => usePatientsWorkerObject(), { wrapper: StrictMode })
    expect(made).toHaveLength(2)
    expect(made[0]!.terminate).toHaveBeenCalledTimes(1)
    expect(made[1]!.terminate).not.toHaveBeenCalled()
    expect((result.current as unknown as { terminate: unknown }).terminate).toBe(made[1]!.terminate)
  })
})

describe('usePatientsWorker: 병원이 정한 정기 주사 (spec plan-count AC-14904.1)', () => {
  const SAVED: InjectionsPlan = { ok: true, items: [...INJECTION_DEFAULTS] }
  const CHANGED: InjectionsPlan = { ok: true, items: [{ ...INJECTION_DEFAULTS[0]!, codes: [{ code: 'B77', name: '' }] }] }
  const plans = (t: ReturnType<typeof setup>) => t.worker.posted.filter((m) => m.type === 'plan')
  const toViews = async (t: ReturnType<typeof setup>) => {
    await t.reply({ type: 'plan', followup: [], recall: [] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} })
  }

  it('AC-14904.1: 설정을 plan에 싣는다', async () => {
    const t = setup(undefined, SAVED)
    await t.answer(t.lastCall(), 'store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    expect(plans(t)).toEqual([{ type: 'plan', today: TODAY, injections: SAVED }])
  })

  it('AC-14904.1: 설정을 읽는 중이면 plan을 보내지 않고 기다린다(기본값으로 먼저 읽지 않는다)', async () => {
    const t = setup(undefined, null)
    await t.answer(t.lastCall(), 'store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    expect(t.types()).toEqual(['stored'])
    t.rerender(CHANGED)
    await flush()
    expect(plans(t)).toEqual([{ type: 'plan', today: TODAY, injections: CHANGED }])
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-14904.2: 못 읽었으면 그 번호를 싣는다', async () => {
    const failed: InjectionsPlan = { ok: false, code: 'E-PATIENTS-SETTINGS-READ' }
    const t = setup(undefined, failed)
    await t.answer(t.lastCall(), 'store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    expect(plans(t)).toEqual([{ type: 'plan', today: TODAY, injections: failed }])
  })

  it('AC-14904.1: 저장해서 값이 바뀌면 한 번만 다시 읽고 새 값을 싣는다. 같은 값이면 다시 읽지 않는다', async () => {
    const t = setup(undefined, SAVED)
    await t.answer(t.lastCall(), 'store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await toViews(t)
    t.rerender({ ok: true, items: structuredClone([...INJECTION_DEFAULTS]) })
    await flush()
    expect(t.storeLoads()).toBe(1)

    t.rerender(CHANGED)
    await flush()
    expect(t.storeLoads()).toBe(2)
    expect(t.types().at(-1)).toBe('reload')
    expect(t.result.current.status).toBe('loading')
    await t.answer(t.lastCall(), 'store-2')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    expect(plans(t).at(-1)).toEqual({ type: 'plan', today: TODAY, injections: CHANGED })
  })

  it('AC-14904.2: 못 읽은 설정을 다시 읽는 동안(null)에는 그대로이고, 읽히면 명단을 다시 읽는다. 또 못 읽으면 다시 읽지 않는다', async () => {
    const t = setup(undefined, { ok: false, code: 'E-PATIENTS-SETTINGS-READ' })
    await t.answer(t.lastCall(), 'store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await toViews(t)
    t.rerender(null)
    t.rerender({ ok: false, code: 'E-PATIENTS-SETTINGS-READ' })
    await flush()
    expect(t.storeLoads()).toBe(1)
    expect(t.result.current.status).toBe('done')
    t.rerender(null)
    t.rerender(SAVED)
    await flush()
    expect(t.storeLoads()).toBe(2)
  })
})

describe('usePatientsWorker: 명단을 보인 뒤 더 읽기 (spec plan-count REQ-14905 · 14906)', () => {
  const P1 = { from: '2026-09-03', to: '2026-10-03' }
  const P2 = { from: '2026-08-03', to: '2026-09-02' }
  const P3 = { from: '2026-07-03', to: '2026-08-02' }
  const VIEWS = { type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} } as const
  const DAY = { day: '2026-11-03', visit: 2, inject: 1, therapy: 0, due: 0, came: 0, missed: 0, late: 0 }
  const pieces = (t: ReturnType<typeof setup>) => t.bridge.calls.filter((c) => c.cmd === 'contact.targets').map((c) => c.args)
  const last = (t: ReturnType<typeof setup>) => t.worker.posted.at(-1)!

  async function shown(past: { from: string; to: string }[]) {
    const t = setup()
    await t.toPlan({ followup: [], recall: [], past })
    expect(pieces(t)).toEqual([])
    await t.reply(VIEWS)
    return t
  }
  /** 지금 부른 조각을 다 읽는다 */
  async function readPast(t: ReturnType<typeof setup>, id: string, range: { from: string; to: string }) {
    expect(t.lastCall().args).toEqual({ kind: 'followup', ...range })
    await t.answer(t.lastCall(), id)
    expect(last(t)).toEqual({ type: 'past', id, ...range })
    await t.reply({ type: 'past', id, ...range, ok: true })
  }
  const answerMonth = (t: ReturnType<typeof setup>, month: string, need: { from: string; to: string }[], days = [DAY]) => {
    const { ask, months } = last(t) as unknown as { ask: number; months: string[] }
    expect(last(t).type).toBe('expect')
    expect(months).toEqual([month])
    return t.reply({ type: 'expected', ask, ok: true, today: TODAY, months: need.length ? [] : [{ month, days }], need })
  }

  it('AC-14905.1: views가 온 뒤에야 지난 조각을 최근 것부터 하나씩 읽는다. 명단은 그동안 이미 다 읽음이다', async () => {
    const t = await shown([P1, P2])
    expect(t.result.current.status).toBe('done')
    expect(t.result.current.later.past).toEqual({ state: 'reading' })
    expect(pieces(t)).toEqual([{ kind: 'followup', ...P1 }])
    await readPast(t, 'p1', P1)
    expect(t.result.current.later.past).toEqual({ state: 'reading' })
    await readPast(t, 'p2', P2)
    expect(t.result.current.later.past).toEqual({ state: 'done' })
    expect(t.types().filter((type) => type === 'build')).toHaveLength(1)
    // 92일로 다시 만든 views가 또 와도 다시 읽지 않는다
    await t.reply({ ...VIEWS, followup: { ...FOLLOWUP_VIEW, full: true } })
    expect(t.result.current.views?.followup?.full).toBe(true)
    expect(pieces(t)).toHaveLength(2)
  })

  it('AC-14905.1: F/U 명단을 못 만들었으면 더 읽지 않는다', async () => {
    const t = setup()
    await t.toPlan({ followup: [], recall: [], past: [P1] })
    await t.reply({ type: 'views', followup: null, recall: RECALL_VIEW, counts: null, codes: { followup: 'E-PATIENTS-SOURCE' } })
    expect(pieces(t)).toEqual([])
    expect(t.result.current.later.past).toEqual({ state: 'done' })
  })

  it('AC-14905.3: 지난 조각을 못 읽으면 명단은 그대로이고 번호가 남는다. 저절로 다시 읽지 않고 retryLater에서 그 조각부터 읽는다', async () => {
    const t = await shown([P1, P2])
    await readPast(t, 'p1', P1)
    await t.refuse(t.lastCall(), 'E-BIT-READ-FAILED')
    expect(t.result.current.later.past).toEqual({ state: 'failed', code: 'E-BIT-READ-FAILED' })
    expect(t.result.current.views?.followup).toEqual(FOLLOWUP_VIEW)
    await t.reply(VIEWS)
    expect(pieces(t)).toHaveLength(2)

    act(() => t.result.current.retryLater())
    await flush()
    expect(t.result.current.later.past).toEqual({ state: 'reading' })
    await readPast(t, 'p2', P2)
    expect(t.result.current.later.past).toEqual({ state: 'done' })
    expect(pieces(t)).toHaveLength(3)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-14905.3: Worker가 조각을 못 쓴다고 답해도 같다', async () => {
    const t = await shown([P1])
    await t.answer(t.lastCall(), 'p1')
    await t.reply({ type: 'past', id: 'p1', ...P1, ok: false, code: 'E-PATIENTS-SOURCE' })
    expect(t.result.current.later.past).toEqual({ state: 'failed', code: 'E-PATIENTS-SOURCE' })
  })

  it('AC-14906.5: 보려는 달을 묻고 모자란 조각을 오래된 것부터 읽은 뒤 다시 묻는다. 명단이 쓸 조각과 겹치면 두 번 읽지 않는다', async () => {
    const t = await shown([P1, P2])
    act(() => t.result.current.wantMonths(['2026-11']))
    await readPast(t, 'p1', P1)
    await answerMonth(t, '2026-11', [P3, P2])
    expect(t.result.current.later.reading).toEqual({ done: 0, total: 2 })
    expect(t.result.current.later.months.size).toBe(0)
    await readPast(t, 'p3', P3)
    expect(t.result.current.later.reading).toEqual({ done: 1, total: 2 })
    await readPast(t, 'p2', P2)
    await answerMonth(t, '2026-11', [])
    expect(t.result.current.later.months).toEqual(new Map([['2026-11', [DAY]]]))
    expect(t.result.current.later).toMatchObject({ reading: null, errors: new Map(), past: { state: 'done' } })
    expect(pieces(t)).toHaveLength(3)
  })

  it('AC-14907.5: 앞에 준 달부터 세고, 다 센 달은 다시 묻지 않는다. 예정이 없는 달도 다 센 달이다', async () => {
    const t = await shown([])
    act(() => t.result.current.wantMonths(['2026-11', '2026-10']))
    await flush()
    await answerMonth(t, '2026-11', [])
    expect([...t.result.current.later.months.keys()]).toEqual(['2026-11'])
    await answerMonth(t, '2026-10', [], [])
    expect(t.result.current.later.months.get('2026-10')).toEqual([])
    const before = t.worker.posted.length
    act(() => t.result.current.wantMonths(['2026-10', '2026-11']))
    await flush()
    expect(t.worker.posted).toHaveLength(before)
  })

  it('AC-14907.5: 못 읽은 조각이 있어야 하는 달만 번호로 멈추고, 나머지 달은 마저 센다. retryLater에서 다시 읽는다', async () => {
    const t = await shown([])
    act(() => t.result.current.wantMonths(['2026-11', '2026-09']))
    await flush()
    await answerMonth(t, '2026-11', [P2])
    await answerMonth(t, '2026-09', [P3])
    expect(t.result.current.later.reading).toEqual({ done: 0, total: 2 })
    await t.refuse(t.lastCall(), 'E-BIT-READ-FAILED')
    expect([...t.result.current.later.errors.values()]).toContain('E-BIT-READ-FAILED')
    await readPast(t, 'p3', P3)
    await answerMonth(t, '2026-09', [])
    expect([...t.result.current.later.months.keys()]).toEqual(['2026-09'])
    expect(t.result.current.later.reading).toBeNull()
    expect([...t.result.current.later.errors.values()]).toEqual(['E-BIT-READ-FAILED'])

    act(() => t.result.current.retryLater())
    await flush()
    expect(t.result.current.later.errors.size).toBe(0)
    await readPast(t, 'p2', P2)
    await answerMonth(t, '2026-11', [])
    expect(t.result.current.later.months.has('2026-11')).toBe(true)
  })

  it('AC-14907.5: Worker가 셀 수 없다고 하거나, 다 읽었는데도 모자라다고 하면 번호로 멈춘다(끝없이 묻지 않는다)', async () => {
    const t = await shown([])
    act(() => t.result.current.wantMonths(['2020-01']))
    await flush()
    await t.reply({ type: 'expected', ask: last(t).ask as number, ok: false, code: 'E-BRIDGE-REJECTED' })
    expect([...t.result.current.later.errors.values()]).toContain('E-BRIDGE-REJECTED')

    act(() => t.result.current.wantMonths(['2026-11']))
    await flush()
    await answerMonth(t, '2026-11', [P2])
    await readPast(t, 'p2', P2)
    await answerMonth(t, '2026-11', [P2])
    expect([...t.result.current.later.errors.values()]).toContain('E-BRIDGE-BAD-REPLY')
    expect(pieces(t)).toHaveLength(1)
  })

  // 그 달은 셌는데 늦게 오셨는지는 아직 모름(late 없음): 숫자는 먼저 싣고 뒤 조각을 마저 읽는다(spec fu-late)
  const RAW = { day: '2026-11-03', visit: 2, inject: 1, therapy: 0, due: 0, came: 0, missed: 2 }
  const answerRaw = (t: ReturnType<typeof setup>, month: string, need: { from: string; to: string }[]) => {
    const { ask } = last(t) as unknown as { ask: number }
    return t.reply({ type: 'expected', ask, ok: true, today: TODAY, months: [{ month, days: [RAW] }], need })
  }

  it('AC-15801.3: 늦게 오셨는지 모르는 달은 숫자를 먼저 싣고, 뒤 조각을 읽은 뒤 다시 물어 늦게 오신 분까지 센 달로 바꾼다', async () => {
    const t = await shown([])
    act(() => t.result.current.wantMonths(['2026-11']))
    await flush()
    await answerRaw(t, '2026-11', [P2])
    expect(t.result.current.later.months).toEqual(new Map([['2026-11', [RAW]]]))
    expect(t.result.current.later.reading).toEqual({ done: 0, total: 1 })
    await readPast(t, 'p2', P2)
    const settled = { ...RAW, late: 1 }
    await answerMonth(t, '2026-11', [], [settled])
    expect(t.result.current.later.months).toEqual(new Map([['2026-11', [settled]]]))
    expect(t.result.current.later).toMatchObject({ reading: null, errors: new Map() })
    const before = t.worker.posted.length
    act(() => t.result.current.wantMonths(['2026-11']))
    await flush()
    expect(t.worker.posted).toHaveLength(before)
  })

  it('AC-15801.3: 뒤 조각을 못 읽으면 그 달에 번호가 남고 숫자는 그대로다. 더 읽을 조각 없이 모른다고 하면 번호로 멈춘다', async () => {
    const t = await shown([])
    act(() => t.result.current.wantMonths(['2026-11']))
    await flush()
    await answerRaw(t, '2026-11', [P2])
    await t.refuse(t.lastCall(), 'E-BIT-READ-FAILED')
    expect(t.result.current.later.errors).toEqual(new Map([['2026-11', 'E-BIT-READ-FAILED']]))
    expect(t.result.current.later.months.get('2026-11')).toEqual([RAW])

    act(() => t.result.current.wantMonths(['2026-10']))
    await flush()
    await answerRaw(t, '2026-10', [])
    expect(t.result.current.later.errors.get('2026-10')).toBe('E-BRIDGE-BAD-REPLY')
    expect(t.result.current.later.months.get('2026-10')).toEqual([RAW])
  })

  it('AC-14905.1: 다시 불러오면 옛 흐름의 조각 · 답은 버리고 처음부터 다시 읽는다', async () => {
    const t = await shown([P1])
    const old = t.lastCall()
    act(() => t.result.current.wantMonths(['2026-11']))
    act(() => t.result.current.reload())
    expect(t.result.current.later).toEqual({ past: { state: 'done' }, months: new Map(), reading: null, errors: new Map() })
    const before = t.worker.posted.length
    await t.answer(old, 'old')
    expect(t.worker.posted).toHaveLength(before)
    await t.toPlan({ followup: [], recall: [], past: [P1] })
    await t.reply(VIEWS)
    await readPast(t, 'p1', P1)
    expect(t.result.current.later.past).toEqual({ state: 'done' })
  })
})
