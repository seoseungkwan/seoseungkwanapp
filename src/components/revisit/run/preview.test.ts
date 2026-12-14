import { describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import type { HelloResult } from '@/types/bridge'
import type { InjectionItem } from '@/types/patients'
import type { RevisitRxGroup, RevisitScreenMessage, RevisitTagDraft, RevisitWorkerMessage } from '@/types/revisit'
import { openRevisitPreview, type PreviewDeps } from './preview'
import type { RevisitLane, RevisitLaneBridge } from './runRevisit'

// 편집기 '지금 이 조건에 맞는 분 n명'(spec revisit-sync AC-9708.6, design.md 3-6 preview.ts, TASK-12). 통로 · Worker를 가짜로 넣는다.
// 처음 count 때 한 번만 Worker를 싣고(store.load → plan → 조각 → lastvisit, 넣기 없음) 규칙마다 count 하나. 날짜 · 숫자는 지어낸 값이다

const T = '2026-12-01'
const GROUPS: RevisitRxGroup[] = [{ id: 'g-1', name: '충격파', codes: ['MM100'] }]
const SHOTS: InjectionItem[] = [{ id: 'inj-1', enabled: true, label: '지어낸 주사', codes: [{ code: 'FAKE1', name: '' }], words: [], times: 1, gapDays: 7, months: 2 }]
const FU: RevisitTagDraft = { id: null, name: '새꼬리표', enabled: true, kind: 'fu', params: { split: 'all', days: 30, cond: false } }
const LAPSED: RevisitTagDraft = { id: null, name: '장기', enabled: true, kind: 'lapsed', params: { months: 3 } }
const HELLO_OK: HelloResult = { state: 'ready', helperVersion: '0.18.0', extensionVersion: '0.6.0', helperUpdateAvailable: false }

type Reply = RevisitWorkerMessage | undefined
type Script = Partial<Record<RevisitScreenMessage['type'], (m: RevisitScreenMessage) => Reply | Promise<Reply>>>
type Listener = (event: Event) => void

const DEFAULTS: Script = {
  stored: () => ({ type: 'stored', ok: true }),
  plan: () => ({ type: 'plan', followup: [{ from: '2026-11-01', to: '2026-12-31' }], recall: [{ from: '2025-12-02', to: T }] }),
  piece: () => ({ type: 'piece', ok: true }),
  lastvisit: () => ({ type: 'lastvisit', ok: true }),
  count: (m) => ({ type: 'count', ok: true, n: m.type === 'count' && m.rule.kind === 'lapsed' ? 41 : 7 }),
}

function setup(o: { hello?: HelloResult; script?: Script; streamFail?: (args: Record<string, unknown>) => string | null } = {}) {
  let streams = 0
  const bridge = {
    hello: vi.fn(async () => o.hello ?? HELLO_OK),
    call: vi.fn(async () => ({})),
    stream: vi.fn(async (_cmd: string, args: Record<string, unknown>) => {
      const code = o.streamFail?.(args) ?? null
      if (code !== null) throw new BridgeError(code)
      streams += 1
      return { id: `s${streams}`, count: 1 }
    }),
    close: vi.fn(),
  }
  const listeners: Record<string, Set<Listener>> = { message: new Set(), error: new Set(), messageerror: new Set() }
  const posted: RevisitScreenMessage[] = []
  const script: Script = { ...DEFAULTS, ...o.script }
  const worker = {
    postMessage: vi.fn((m: RevisitScreenMessage) => {
      posted.push(m)
      const answer = script[m.type]
      if (!answer) return
      void Promise.resolve(answer(m)).then((reply) => {
        if (reply) for (const listener of [...listeners.message]) listener({ data: reply } as unknown as Event)
      })
    }),
    addEventListener: vi.fn((type: string, listener: Listener) => listeners[type]?.add(listener)),
    removeEventListener: vi.fn((type: string, listener: Listener) => listeners[type]?.delete(listener)),
    terminate: vi.fn(),
  }
  const lane: RevisitLane = { bridge: bridge as unknown as RevisitLaneBridge, worker, yielding: () => false }
  const deps = {
    openLane: vi.fn(() => lane),
    rxGroups: vi.fn(async () => GROUPS),
    injections: vi.fn(async (): Promise<InjectionItem[]> => SHOTS),
    today: vi.fn(() => T),
  } satisfies PreviewDeps
  return { deps, bridge, worker, posted }
}

const loads = (posted: RevisitScreenMessage[]) => posted.filter((m) => m.type !== 'count').map((m) => m.type)

describe('openRevisitPreview', () => {
  it('AC-9708.6: 부르기 전에는 통로를 열지 않는다', () => {
    const s = setup()
    openRevisitPreview(s.deps)
    expect(s.deps.openLane).not.toHaveBeenCalled()
  })

  it('AC-9708.6: 처음 count 때 한 번만 싣고(넣기 없음) 규칙마다 count 하나 — 맞는 분 수', async () => {
    const s = setup()
    const preview = openRevisitPreview(s.deps)
    await expect(preview.count(FU)).resolves.toBe(7)
    await expect(preview.count(LAPSED)).resolves.toBe(41)
    expect(s.deps.openLane).toHaveBeenCalledTimes(1)
    expect(loads(s.posted)).toEqual(['stored', 'plan', 'piece', 'piece', 'lastvisit'])
    expect(s.posted.filter((m) => m.type === 'count')).toEqual([
      { type: 'count', today: T, rule: FU, groups: GROUPS },
      { type: 'count', today: T, rule: LAPSED, groups: GROUPS },
    ])
    expect(s.posted.some((m) => m.type === 'push' || m.type === 'tags')).toBe(false)
    expect(s.bridge.stream.mock.calls.map(([cmd, args]) => [cmd, (args as { kind?: string }).kind])).toEqual([
      ['store.load', undefined],
      ['contact.targets', 'followup'],
      ['contact.targets', 'injection'],
      ['contact.targets', 'lastvisit'],
    ])
    expect(s.bridge.stream).toHaveBeenLastCalledWith('contact.targets', { kind: 'lastvisit', from: '2024-12-02', to: T })
    expect(s.bridge.call).not.toHaveBeenCalled()
  })

  it('AC-9708.6: 겹쳐 불러도 하나씩 보내고 제 답을 돌려준다', async () => {
    const s = setup()
    const preview = openRevisitPreview(s.deps)
    const [a, b] = await Promise.all([preview.count(FU), preview.count(LAPSED)])
    expect([a, b]).toEqual([7, 41])
    expect(loads(s.posted)).toEqual(['stored', 'plan', 'piece', 'piece', 'lastvisit'])
  })

  it.each<[string, HelloResult]>([
    ['도우미 없음', { state: 'no-helper', helperUpdateAvailable: false }],
    ['도우미 옛 판', { ...HELLO_OK, helperVersion: '0.15.9' }],
    ['확장 옛 판', { ...HELLO_OK, extensionVersion: '0.5.0' }],
    ['다른 탭이 쥠', { state: 'busy', helperUpdateAvailable: false }],
  ])('AC-9708.6: %s이면 null(싣지 않고 바로 닫음)', async (_name, hello) => {
    const s = setup({ hello })
    const preview = openRevisitPreview(s.deps)
    await expect(preview.count(FU)).resolves.toBeNull()
    expect(s.posted).toEqual([])
    expect(s.bridge.close).toHaveBeenCalledTimes(1)
    expect(s.worker.terminate).toHaveBeenCalledTimes(1)
  })

  it('AC-9708.6: 싣기가 실패하면 null이고 다시 싣지 않는다', async () => {
    const s = setup({ streamFail: (args) => (args.kind === 'lastvisit' ? 'E-BIT-READ-FAILED' : null) })
    const preview = openRevisitPreview(s.deps)
    await expect(preview.count(FU)).resolves.toBeNull()
    await expect(preview.count(LAPSED)).resolves.toBeNull()
    expect(s.deps.openLane).toHaveBeenCalledTimes(1)
    expect(s.bridge.stream).toHaveBeenCalledTimes(4)
    expect(s.posted.some((m) => m.type === 'count')).toBe(false)
    expect(s.bridge.close).toHaveBeenCalledTimes(1)
  })

  it('AC-9708.6: 처방 묶음을 못 읽으면 null', async () => {
    const s = setup()
    s.deps.rxGroups.mockRejectedValueOnce(new Error('read'))
    const preview = openRevisitPreview(s.deps)
    await expect(preview.count(FU)).resolves.toBeNull()
  })

  it('AC-14904.4: 정한 정기 주사를 plan에 싣고, 못 읽으면 기본값으로 세지 않고 null', async () => {
    const s = setup()
    await openRevisitPreview(s.deps).count(FU)
    expect(s.posted.find((m) => m.type === 'plan')).toEqual({ type: 'plan', today: T, injections: { ok: true, items: SHOTS } })
    const failed = setup()
    failed.deps.injections.mockRejectedValueOnce(new Error('read'))
    await expect(openRevisitPreview(failed.deps).count(FU)).resolves.toBeNull()
    expect(failed.posted).toEqual([])
  })

  it('AC-9708.6: count 답이 실패면 그 규칙만 null(다음 규칙은 센다)', async () => {
    let first = true
    const s = setup({
      script: {
        count: () => {
          const ok = !first
          first = false
          return ok ? { type: 'count', ok: true, n: 3 } : { type: 'count', ok: false, code: 'E-REVISIT-TAGS' }
        },
      },
    })
    const preview = openRevisitPreview(s.deps)
    await expect(preview.count(FU)).resolves.toBeNull()
    await expect(preview.count(FU)).resolves.toBe(3)
  })

  it('AC-9708.6: close()는 Worker · 통로를 닫고, 기다리던 count와 그 뒤 count는 null', async () => {
    const s = setup({ script: { count: () => undefined } })
    const preview = openRevisitPreview(s.deps)
    const waiting = preview.count(FU)
    await vi.waitFor(() => expect(s.posted.some((m) => m.type === 'count')).toBe(true))
    preview.close()
    await expect(waiting).resolves.toBeNull()
    await expect(preview.count(LAPSED)).resolves.toBeNull()
    expect(s.bridge.close).toHaveBeenCalledTimes(1)
    expect(s.worker.terminate).toHaveBeenCalledTimes(1)
    preview.close()
    expect(s.bridge.close).toHaveBeenCalledTimes(1)
  })

  it('AC-9719.2: 화면이 받는 것은 숫자 하나뿐이다', async () => {
    const s = setup({ script: { count: () => ({ type: 'count', ok: true, n: '홍길동' }) as unknown as RevisitWorkerMessage } })
    const preview = openRevisitPreview(s.deps)
    await expect(preview.count(FU)).resolves.toBeNull()
  })
})
