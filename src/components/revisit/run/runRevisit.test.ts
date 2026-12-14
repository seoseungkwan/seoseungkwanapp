import { afterEach, describe, expect, it, vi } from 'vitest'
import { BridgeError } from '@/lib/bridge/protocol'
import type { ScreenBridge } from '@/lib/bridge/workerSink'
import { PatientsStorageError } from '@/lib/storage/messageTemplates'
import { RevisitStorageError, type RevisitReport } from '@/lib/storage/revisitSync'
import type { HelloResult } from '@/types/bridge'
import type { InjectionItem } from '@/types/patients'
import type {
  RevisitDryReply,
  RevisitPlan,
  RevisitPushReply,
  RevisitRxGroup,
  RevisitScreenMessage,
  RevisitStatus,
  RevisitTagRule,
  RevisitWorkerMessage,
} from '@/types/revisit'
import { BEAT_MS, runRevisit, type RevisitLane, type RevisitLaneBridge, type RunDeps, type RunProgress } from './runRevisit'

// 넣기 차례 runRevisit(spec revisit-sync design.md 3-6 · 2절, TASK-12). 저장 층 · 통로 · Worker를 모두 가짜로 넣는다(진짜 Supabase · 도우미 ·
// 리비짓에 붙지 않는다). Worker 답에는 id가 없으므로 runRevisit은 하나 보내고 그 답을 기다린 뒤 다음을 보낸다 — 가짜 Worker도 그렇게 답한다.
// 날짜 · 번호 · 숫자는 모두 지어낸 값이다. 오늘 T = 2026-12-01, 24달 전 다음 날 = 2024-12-02

const T = '2026-12-01'
const PC = 'a1b2c3d4e5f60718'
const RUN = '5f0c3e2a-1b2c-4d3e-8f40-123456789abc'
const ID_FU = '11111111-1111-4111-8111-111111111111'
const ID_RC = '22222222-2222-4222-8222-222222222222'
const ID_LP = '33333333-3333-4333-8333-333333333333'
const RULES: RevisitTagRule[] = [
  { id: ID_FU, name: 'F/U', enabled: true, sort: 0, kind: 'fu', params: { split: 'all', days: 30, cond: false } },
  { id: ID_RC, name: '정기주사', enabled: false, sort: 1, kind: 'recall', params: { rule: 'all', days: 30, past: false } },
  { id: ID_LP, name: '장기미방문', enabled: true, sort: 2, kind: 'lapsed', params: { months: 6 } },
]
const GROUPS: RevisitRxGroup[] = [{ id: 'g-1', name: '충격파', codes: ['MM100'] }]
const SHOTS: InjectionItem[] = [{ id: 'inj-1', enabled: true, label: '지어낸 주사', codes: [{ code: 'FAKE1', name: '' }], words: [], times: 1, gapDays: 7, months: 2 }]
const F1 = { from: '2026-11-01', to: '2026-11-30' }
const F2 = { from: '2026-12-01', to: '2026-12-31' }
const R1 = { from: '2025-12-02', to: '2026-12-01' }
const LAST = { from: '2024-12-02', to: T }

const HELLO_OK: HelloResult = { state: 'ready', helperVersion: '0.16.0', extensionVersion: '0.6.0', helperUpdateAvailable: false }
const STATUS_OK: RevisitStatus = { v: 1, hasKey: true, hospital: 4321, pcTag: PC, testedAt: '2026-12-01T08:40:00+09:00' }

function plan(over: Partial<RevisitPlan> = {}): RevisitPlan {
  return {
    enabled: true,
    autoOn: true,
    firstOpenOn: true,
    eveningOn: true,
    eveningAt: '19:30',
    pcTag: PC,
    revisitHospital: 4321,
    testedAt: '2026-12-01T08:40:00+09:00',
    stopError: null,
    stopAt: null,
    throughDay: '2026-11-28',
    firstFrom: '2025-11-29',
    firstTo: '2026-11-28',
    firstState: 'done',
    firstPausedOn: null,
    firstFinishedAt: '2026-11-28T10:00:00+09:00',
    today: T,
    tags: RULES,
    ...over,
  }
}

const dry = (picked: number, visit: number, tagOnly: number, batches: number): RevisitWorkerMessage => ({
  type: 'pushed',
  ok: true,
  reply: { v: 1, dry: true, picked, visit, tagOnly, batches } satisfies RevisitDryReply,
})
function batch(over: Partial<RevisitPushReply> = {}): RevisitWorkerMessage {
  const reply: RevisitPushReply = {
    v: 1,
    dry: false,
    picked: 500,
    visit: 450,
    tagOnly: 50,
    sent: 500,
    created: 300,
    updated: 150,
    same: 30,
    noPhone: 15,
    rejected: 5,
    duplicate: 2,
    left: 0,
    more: false,
    ...over,
  }
  return { type: 'pushed', ok: true, reply }
}
const pushFail = (code: string): RevisitWorkerMessage => ({ type: 'pushed', ok: false, code })

type Reply = RevisitWorkerMessage | undefined
/** 시험이 차례 가운데서 바꾸는 것: [멈추기] · 화면이 통로를 달라 함 · 늦게 답하기 */
type Controls = { setStop(v: boolean): void; setYield(v: boolean): void; reply(r: RevisitWorkerMessage): void }
type Answer = (m: RevisitScreenMessage, c: Controls) => Reply | Promise<Reply>
type Script = Partial<Record<RevisitScreenMessage['type'], Answer>>
type Listener = (event: Event) => void
type Opts = {
  plan?: RevisitPlan | null
  claim?: string | null
  hello?: HelloResult
  status?: unknown
  /** 넣기 답 차례(미리 세기 먼저). 함수면 그 자리에서 불러 답을 얻는다(undefined면 답하지 않음) */
  pushes?: (Reply | ((c: Controls) => Reply))[]
  script?: Script
  streamFail?: (cmd: string, args: Record<string, unknown>) => string | null
}

const DEFAULTS: Script = {
  stored: () => ({ type: 'stored', ok: true }),
  plan: () => ({ type: 'plan', followup: [F1, F2], recall: [R1] }),
  piece: () => ({ type: 'piece', ok: true }),
  lastvisit: () => ({ type: 'lastvisit', ok: true }),
  tags: () => ({ type: 'tags', ok: true, counts: { [ID_FU]: 120, [ID_LP]: 45 }, charts: 150 }),
  count: () => ({ type: 'count', ok: true, n: 7 }),
}

function setup(o: Opts = {}) {
  const log: string[] = []
  let streams = 0
  let yielding = false
  let stop = false
  const pushes = [...(o.pushes ?? [dry(500, 450, 50, 1), batch()])]

  const bridge = {
    hello: vi.fn(async () => {
      log.push('hello')
      return o.hello ?? HELLO_OK
    }),
    call: vi.fn(async (cmd: string) => {
      log.push(`call:${cmd}`)
      if (o.status instanceof Error) throw o.status
      return o.status === undefined ? STATUS_OK : o.status
    }),
    stream: vi.fn(async (cmd: string, args: Record<string, unknown>) => {
      log.push(`stream:${cmd}${typeof args.kind === 'string' ? `:${args.kind}` : ''}`)
      const code = o.streamFail?.(cmd, args) ?? null
      if (code !== null) throw new BridgeError(code)
      streams += 1
      return { id: `s${streams}`, count: 1 }
    }),
    close: vi.fn(() => {
      log.push('close')
    }),
  }

  const listeners: Record<string, Set<Listener>> = { message: new Set(), error: new Set(), messageerror: new Set() }
  const posted: RevisitScreenMessage[] = []
  const emit = (type: 'message' | 'error' | 'messageerror', event: object) => {
    for (const listener of [...listeners[type]]) listener(event as Event)
  }
  const controls: Controls = {
    setStop: (v) => {
      stop = v
    },
    setYield: (v) => {
      yielding = v
    },
    reply: (r) => emit('message', { data: r }),
  }
  const script: Script = {
    ...DEFAULTS,
    push: (_m, c) => {
      const next = pushes.shift()
      return typeof next === 'function' ? next(c) : next
    },
    ...o.script,
  }
  const worker = {
    postMessage: vi.fn((m: RevisitScreenMessage) => {
      posted.push(m)
      log.push(`post:${m.type}`)
      const answer = script[m.type]
      if (!answer) return
      void Promise.resolve(answer(m, controls)).then((reply) => {
        if (reply) emit('message', { data: reply })
      })
    }),
    addEventListener: vi.fn((type: string, listener: Listener) => listeners[type]?.add(listener)),
    removeEventListener: vi.fn((type: string, listener: Listener) => listeners[type]?.delete(listener)),
    terminate: vi.fn(() => {
      log.push('terminate')
    }),
  }

  const reports: RevisitReport[] = []
  const lane: RevisitLane = { bridge: bridge as unknown as RevisitLaneBridge, worker, yielding: () => yielding }
  const deps = {
    loadPlan: vi.fn(async (): Promise<RevisitPlan | null> => (o.plan === undefined ? plan() : o.plan)),
    claim: vi.fn<RunDeps['claim']>(async () => (o.claim === undefined ? RUN : o.claim)),
    report: vi.fn(async (r: RevisitReport) => {
      reports.push(structuredClone(r))
      log.push(`report:${r.done ? 'done' : 'part'}`)
    }),
    rxGroups: vi.fn(async () => GROUPS),
    injections: vi.fn(async (): Promise<InjectionItem[]> => SHOTS),
    openLane: vi.fn(() => lane),
    stopRequested: () => stop,
    onProgress: vi.fn<(p: RunProgress) => void>(),
  } satisfies RunDeps

  return { deps, bridge, worker, posted, emit, log, reports, ...controls }
}

const pushMessages = (posted: RevisitScreenMessage[]) => posted.filter((m) => m.type === 'push')
const closedOnce = (s: ReturnType<typeof setup>) => {
  expect(s.bridge.close).toHaveBeenCalledTimes(1)
  expect(s.worker.terminate).toHaveBeenCalledTimes(1)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('runRevisit — 통로 · 잡기 전에 끝(기록 없음)', () => {
  it.each([
    ['계획 없음', null],
    ['리비짓 꺼짐', plan({ enabled: false })],
    ['넣는 PC 없음', plan({ pcTag: null })],
  ])('AC-9710.3: %s이면 통로를 열지 않고 잡지 않는다', async (_name, p) => {
    const s = setup({ plan: p })
    await expect(runRevisit(s.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'off' })
    expect(s.deps.openLane).not.toHaveBeenCalled()
    expect(s.deps.claim).not.toHaveBeenCalled()
    expect(s.deps.report).not.toHaveBeenCalled()
  })

  it('AC-9710.3: 멈춤 오류(E-REVISIT-IP)면 통로를 열지 않고 halted', async () => {
    const s = setup({ plan: plan({ stopError: 'E-REVISIT-IP' }) })
    await expect(runRevisit(s.deps, { kind: 'evening', manual: false })).resolves.toEqual({ state: 'halted', code: 'E-REVISIT-IP' })
    expect(s.deps.openLane).not.toHaveBeenCalled()
    expect(s.deps.claim).not.toHaveBeenCalled()
  })

  it.each<[string, HelloResult, { helper: boolean; extension: boolean }]>([
    ['도우미 0.15.2', { ...HELLO_OK, helperVersion: '0.15.2' }, { helper: true, extension: false }],
    ['확장 0.5.0', { ...HELLO_OK, extensionVersion: '0.5.0' }, { helper: false, extension: true }],
    ['판 글자 없음', { state: 'ready', helperUpdateAvailable: false }, { helper: true, extension: true }],
    ['update-helper', { ...HELLO_OK, state: 'update-helper', helperVersion: '0.2.0' }, { helper: true, extension: false }],
    ['update-extension', { ...HELLO_OK, state: 'update-extension' }, { helper: false, extension: true }],
  ])('AC-9710.3: 옛 판(%s)이면 revisit.*를 부르지 않고 잡지 않는다 — old', async (_name, hello, old) => {
    const s = setup({ hello })
    await expect(runRevisit(s.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'old', ...old })
    expect(s.bridge.call).not.toHaveBeenCalled()
    expect(s.bridge.stream).not.toHaveBeenCalled()
    expect(s.deps.claim).not.toHaveBeenCalled()
    expect(s.deps.report).not.toHaveBeenCalled()
    closedOnce(s)
  })

  it.each<[HelloResult['state'], string]>([
    ['no-extension', 'no-helper'],
    ['no-helper', 'no-helper'],
    ['busy', 'lane-busy'],
    ['disconnected', 'lane-busy'],
  ])('AC-9710.3: hello %s → %s(잡지 않음)', async (state, outcome) => {
    const s = setup({ hello: { state, helperUpdateAvailable: false } })
    await expect(runRevisit(s.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: outcome })
    expect(s.deps.claim).not.toHaveBeenCalled()
    closedOnce(s)
  })

  it('AC-9710.3: 이 PC에 열쇠가 없으면 nokey(잡지 않음)', async () => {
    const s = setup({ status: { v: 1, hasKey: false, hospital: null, pcTag: null, testedAt: null } })
    await expect(runRevisit(s.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'nokey' })
    expect(s.log).toEqual(['hello', 'call:revisit.status', 'close', 'terminate'])
    expect(s.deps.claim).not.toHaveBeenCalled()
    expect(s.deps.report).not.toHaveBeenCalled()
  })

  it('AC-9710.3: 도우미 pcTag가 서버 pc_tag와 다르면 other-pc(잡지 않음)', async () => {
    const s = setup({ status: { ...STATUS_OK, pcTag: 'ffffffffffffffff' } })
    await expect(runRevisit(s.deps, { kind: 'evening', manual: false })).resolves.toEqual({ state: 'other-pc' })
    expect(s.deps.claim).not.toHaveBeenCalled()
    closedOnce(s)
  })

  it('AC-9710.3: revisit.status 실패 · 틀린 답이면 그 번호로 error(잡지 않음)', async () => {
    const failed = setup({ status: new BridgeError('E-HELPER-TIMEOUT') })
    await expect(runRevisit(failed.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'error', code: 'E-HELPER-TIMEOUT' })
    const bad = setup({ status: { v: 1, hasKey: true, pcTag: PC, name: '홍길동' } })
    await expect(runRevisit(bad.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'error', code: 'E-BRIDGE-BAD-REPLY' })
    expect(failed.deps.claim).not.toHaveBeenCalled()
    expect(bad.deps.claim).not.toHaveBeenCalled()
  })

  it('AC-9710.3: 화면이 통로를 달라 하면(yielding) 잡기 전에 놓는다 — lane-busy', async () => {
    const s = setup()
    s.setYield(true)
    await expect(runRevisit(s.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'lane-busy' })
    expect(s.deps.claim).not.toHaveBeenCalled()
    closedOnce(s)
  })

  it('AC-9706.4: 잡기가 null이면 busy — Worker에 아무것도 보내지 않고 보고하지 않는다', async () => {
    const s = setup({ claim: null })
    await expect(runRevisit(s.deps, { kind: 'first', manual: false })).resolves.toEqual({ state: 'busy' })
    expect(s.posted).toEqual([])
    expect(s.bridge.stream).not.toHaveBeenCalled()
    expect(s.deps.report).not.toHaveBeenCalled()
    closedOnce(s)
  })
})

describe('runRevisit — 잡기 인자(기간 · 넣는 PC · manual)', () => {
  it.each<[string, RevisitPlan, 'first' | 'open' | 'evening' | 'manual', boolean, string | null, string | null]>([
    ['처음 1년(서버 기간)', plan({ firstState: 'running', firstFrom: '2025-11-30', firstTo: '2026-11-29' }), 'first', false, '2025-11-30', '2026-11-29'],
    ['처음 1년(처음 정함 T−1년+1 ~ T)', plan({ firstState: 'none', firstFrom: null, firstTo: null, throughDay: null }), 'first', true, '2025-12-02', T],
    ['그날 처음 열 때', plan(), 'open', false, '2026-11-29', '2026-11-30'],
    ['그날 처음 열 때(어제까지 됨 → 꼬리표만)', plan({ throughDay: '2026-11-30' }), 'open', false, null, null],
    ['저녁', plan(), 'evening', false, '2026-11-29', T],
    ['지금 넣기', plan({ throughDay: '2026-11-30' }), 'manual', true, T, T],
  ])('AC-9706.1: %s', async (_name, p, kind, manual, from, to) => {
    const s = setup({ plan: p })
    await runRevisit(s.deps, { kind, manual })
    expect(s.deps.claim).toHaveBeenCalledWith({ kind, from, to, pcTag: PC, manual })
    for (const m of pushMessages(s.posted)) expect(m).toMatchObject({ run: kind, from, to })
  })

  it('AC-9710.4: 서버는 계획 · 잡기 · 보고 · 처방 묶음만 부른다(데스크 계정도 정의자 함수로 됨)', async () => {
    const s = setup()
    await runRevisit(s.deps, { kind: 'evening', manual: false })
    expect(s.deps.loadPlan).toHaveBeenCalledTimes(1)
    expect(s.deps.claim).toHaveBeenCalledTimes(1)
    expect(s.deps.rxGroups).toHaveBeenCalledTimes(1)
    expect(s.deps.report).toHaveBeenCalled()
    expect(Object.keys(s.deps).sort()).toEqual(['claim', 'injections', 'loadPlan', 'onProgress', 'openLane', 'report', 'rxGroups', 'stopRequested'])
  })
})

describe('runRevisit — Worker 싣기', () => {
  it('AC-9706.1: store.load → plan → F/U 조각 → 정기 주사 조각 → lastvisit(24달 전 다음 날 ~ 오늘) → tags → 미리 세기 차례', async () => {
    const s = setup()
    await runRevisit(s.deps, { kind: 'open', manual: false })
    expect(s.log.slice(0, 16)).toEqual([
      'hello',
      'call:revisit.status',
      'stream:store.load',
      'post:stored',
      'post:plan',
      'stream:contact.targets:followup',
      'post:piece',
      'stream:contact.targets:followup',
      'post:piece',
      'stream:contact.targets:injection',
      'post:piece',
      'stream:contact.targets:lastvisit',
      'post:lastvisit',
      'post:tags',
      'post:push',
      'report:part',
    ])
    expect(s.bridge.stream.mock.calls).toEqual([
      ['store.load', { contact: true }],
      ['contact.targets', { kind: 'followup', ...F1 }],
      ['contact.targets', { kind: 'followup', ...F2 }],
      ['contact.targets', { kind: 'injection', ...R1 }],
      ['contact.targets', { kind: 'lastvisit', ...LAST }],
    ])
    expect(s.posted.slice(0, 7)).toEqual([
      { type: 'stored', id: 's1' },
      { type: 'plan', today: T, injections: { ok: true, items: SHOTS } },
      { type: 'piece', kind: 'followup', ...F1, id: 's2' },
      { type: 'piece', kind: 'followup', ...F2, id: 's3' },
      { type: 'piece', kind: 'injection', ...R1, id: 's4' },
      { type: 'lastvisit', ...LAST, id: 's5' },
      { type: 'tags', today: T, rules: RULES, groups: GROUPS },
    ])
    expect(s.posted[7]).toEqual({ type: 'push', run: 'open', from: '2026-11-29', to: '2026-11-30', dry: true })
  })

  it('AC-9706.1: 하나 보내고 그 답을 받은 뒤에야 다음을 보낸다(Worker 답에는 id가 없다)', async () => {
    const gate: { release: (() => void) | null } = { release: null }
    const s = setup({
      script: {
        plan: () =>
          new Promise<Reply>((resolve) => {
            gate.release = () => resolve({ type: 'plan', followup: [F1], recall: [] })
          }),
      },
    })
    const done = runRevisit(s.deps, { kind: 'open', manual: false })
    await vi.waitFor(() => expect(gate.release).not.toBeNull())
    expect(s.posted.map((m) => m.type)).toEqual(['stored', 'plan'])
    expect(s.bridge.stream).toHaveBeenCalledTimes(1)
    gate.release?.()
    await done
    expect(s.posted.map((m) => m.type).slice(0, 4)).toEqual(['stored', 'plan', 'piece', 'lastvisit'])
  })

  it('AC-9706.1: store.load가 거절돼도 번호만 Worker에 알리고 이어 싣는다', async () => {
    const s = setup({ streamFail: (cmd) => (cmd === 'store.load' ? 'E-STORE-BROKEN' : null) })
    const out = await runRevisit(s.deps, { kind: 'open', manual: false })
    expect(s.posted[0]).toEqual({ type: 'stored', code: 'E-STORE-BROKEN' })
    expect(out).toMatchObject({ state: 'done', error: null })
  })

  it.each<[string, Opts]>([
    ['F/U 조각 답 실패', { script: { piece: () => ({ type: 'piece', ok: false, code: 'E-BIT-READ-FAILED' }) } }],
    ['조각 스트림 거절', { streamFail: (cmd, args) => (args.kind === 'injection' ? 'E-BIT-READ-FAILED' : null) }],
    ['lastvisit 실패', { script: { lastvisit: () => ({ type: 'lastvisit', ok: false, code: 'E-BRIDGE-BAD-REPLY' }) } }],
    ['lastvisit 스트림 거절', { streamFail: (_cmd, args) => (args.kind === 'lastvisit' ? 'E-HELPER-BAD-MESSAGE' : null) }],
    ['tags 실패', { script: { tags: () => ({ type: 'tags', ok: false, code: 'E-REVISIT-TAGS' }) } }],
    ['plan 답 꼴이 틀림', { script: { plan: () => ({ type: 'plan', followup: 'x', recall: [] }) as unknown as RevisitWorkerMessage } }],
  ])('AC-9706.1: %s → E-REVISIT-TAGS로 끝 보고(넣기 없음)', async (_name, o) => {
    const s = setup(o)
    const out = await runRevisit(s.deps, { kind: 'evening', manual: false })
    expect(pushMessages(s.posted)).toEqual([])
    expect(s.reports).toEqual([{ run: RUN, done: true, stopped: false, error: 'E-REVISIT-TAGS', counts: {} }])
    expect(out).toMatchObject({ state: 'done', run: RUN, error: 'E-REVISIT-TAGS', stopped: false })
    closedOnce(s)
  })

  it('AC-9706.1: 처방 묶음을 못 읽으면 E-REVISIT-TAGS(빈 묶음으로 꼬리표를 떼지 않는다)', async () => {
    const s = setup()
    s.deps.rxGroups.mockRejectedValueOnce(new RevisitStorageError('E-REVISIT-READ'))
    const out = await runRevisit(s.deps, { kind: 'open', manual: false })
    expect(s.posted.some((m) => m.type === 'tags')).toBe(false)
    expect(out).toMatchObject({ state: 'done', error: 'E-REVISIT-TAGS' })
  })

  it.each<[string, unknown, string]>([
    ['번호가 있는 실패', new PatientsStorageError('E-PATIENTS-SETTINGS-READ'), 'E-PATIENTS-SETTINGS-READ'],
    ['번호 없는 실패', new Error('환자 값이 섞일 수 있는 글'), 'E-PATIENTS-SETTINGS-READ'],
  ])('AC-14904.4: 정기 주사 설정을 못 읽으면(%s) 기본값으로 넣지 않고 그 번호로 끝 보고한다', async (_name, cause, code) => {
    const s = setup()
    s.deps.injections.mockRejectedValueOnce(cause)
    const out = await runRevisit(s.deps, { kind: 'open', manual: false })
    expect(s.posted).toEqual([])
    expect(s.bridge.stream).not.toHaveBeenCalled()
    expect(s.reports).toEqual([{ run: RUN, done: true, stopped: false, error: code, counts: {} }])
    expect(out).toMatchObject({ state: 'done', run: RUN, error: code, stopped: false })
    closedOnce(s)
  })

  it('AC-9706.1: Worker가 죽으면(error) E-REVISIT-TAGS로 끝 보고', async () => {
    const s = setup({ script: { lastvisit: () => undefined } })
    const done = runRevisit(s.deps, { kind: 'open', manual: false })
    await vi.waitFor(() => expect(s.posted.some((m) => m.type === 'lastvisit')).toBe(true))
    s.emit('error', { preventDefault: () => undefined })
    await expect(done).resolves.toMatchObject({ state: 'done', error: 'E-REVISIT-TAGS' })
    expect(s.reports.at(-1)).toMatchObject({ done: true, error: 'E-REVISIT-TAGS' })
    closedOnce(s)
  })
})

describe('runRevisit — 미리 세기 · 묶음 · 끝 보고', () => {
  it('AC-9706.1: 미리 세기 → planned · plannedVisit · plannedTagOnly · batchesLeft 보고(끝 아님)', async () => {
    const s = setup({ pushes: [dry(1203, 1100, 103, 3), batch({ left: 703, more: true }), batch({ left: 203, more: true }), batch({ picked: 203, left: 0 })] })
    await runRevisit(s.deps, { kind: 'first', manual: false })
    expect(s.reports[0]).toEqual({
      run: RUN,
      done: false,
      stopped: false,
      error: null,
      counts: { planned: 1203, plannedVisit: 1100, plannedTagOnly: 103, batchesLeft: 3 },
    })
  })

  it('AC-9706.1: 묶음마다 그 묶음 숫자를 더하기 보고 · more 거짓에서 끝 보고 + tagCounts(켜진 꼬리표 id만)', async () => {
    const b3 = batch({ picked: 203, visit: 180, tagOnly: 23, sent: 203, created: 100, updated: 80, same: 13, noPhone: 7, rejected: 3, duplicate: 0, left: 0 })
    const s = setup({
      pushes: [dry(1203, 1100, 103, 3), batch({ left: 703, more: true }), batch({ left: 203, more: true }), b3],
      script: { tags: () => ({ type: 'tags', ok: true, counts: { [ID_FU]: 120, [ID_LP]: 45, 'not-a-rule': 9 }, charts: 150 }) },
    })
    const out = await runRevisit(s.deps, { kind: 'first', manual: false })
    const per = { picked: 500, created: 300, updated: 150, same: 30, noPhone: 15, rejected: 5, duplicate: 2, tagOnly: 50, batches: 1 }
    expect(s.reports.slice(1)).toEqual([
      { run: RUN, done: false, stopped: false, error: null, counts: per },
      { run: RUN, done: false, stopped: false, error: null, counts: per },
      {
        run: RUN,
        done: true,
        stopped: false,
        error: null,
        counts: { picked: 203, created: 100, updated: 80, same: 13, noPhone: 7, rejected: 3, duplicate: 0, tagOnly: 23, batches: 1 },
        tagCounts: { [ID_FU]: 120, [ID_LP]: 45 },
      },
    ])
    expect(pushMessages(s.posted).map((m) => m.dry)).toEqual([true, false, false, false])
    expect(out).toEqual({
      state: 'done',
      run: RUN,
      error: null,
      stopped: false,
      counts: { picked: 1203, created: 700, updated: 380, same: 73, noPhone: 37, rejected: 13, duplicate: 4, tagOnly: 123 },
    })
    closedOnce(s)
  })

  it('AC-9706.1: 미리 센 수가 0이면 넣지 않고 바로 끝 보고(미리 세기 숫자 + tagCounts)', async () => {
    const s = setup({ pushes: [dry(0, 0, 0, 0)] })
    const out = await runRevisit(s.deps, { kind: 'open', manual: false })
    expect(pushMessages(s.posted)).toHaveLength(1)
    expect(s.reports).toEqual([
      {
        run: RUN,
        done: true,
        stopped: false,
        error: null,
        counts: { planned: 0, plannedVisit: 0, plannedTagOnly: 0, batchesLeft: 0 },
        tagCounts: { [ID_FU]: 120, [ID_LP]: 45 },
      },
    ])
    expect(out).toMatchObject({ state: 'done', error: null, stopped: false, counts: { picked: 0, created: 0 } })
  })

  it.each([
    ['미리 세기', [pushFail('E-REVISIT-NOKEY')]],
    ['둘째 묶음', [dry(900, 800, 100, 2), batch({ left: 400, more: true }), pushFail('E-REVISIT-KEY')]],
  ])('AC-9705.4: %s에서 도우미 오류 번호를 그대로 끝 보고', async (_name, pushes) => {
    const s = setup({ pushes })
    const out = await runRevisit(s.deps, { kind: 'manual', manual: true })
    const code = pushes.length === 1 ? 'E-REVISIT-NOKEY' : 'E-REVISIT-KEY'
    expect(s.reports.at(-1)).toEqual({ run: RUN, done: true, stopped: false, error: code, counts: {}, tagCounts: { [ID_FU]: 120, [ID_LP]: 45 } })
    expect(out).toMatchObject({ state: 'done', run: RUN, error: code, stopped: false })
    closedOnce(s)
  })

  it('AC-9705.4: 번호 꼴이 아닌 오류 · 미리 세기 자리에 묶음 답이면 E-BRIDGE-BAD-REPLY', async () => {
    const odd = setup({ pushes: [pushFail('boom: 홍길동')] })
    await expect(runRevisit(odd.deps, { kind: 'manual', manual: true })).resolves.toMatchObject({ error: 'E-BRIDGE-BAD-REPLY' })
    const swapped = setup({ pushes: [batch()] })
    await expect(runRevisit(swapped.deps, { kind: 'manual', manual: true })).resolves.toMatchObject({ error: 'E-BRIDGE-BAD-REPLY' })
  })

  it('AC-9705.4: 남은 후보가 줄지 않으면(more인데 left 그대로) 되풀이하지 않고 E-REVISIT-FAILED', async () => {
    const s = setup({ pushes: [dry(600, 600, 0, 2), batch({ left: 600, more: true, picked: 0, sent: 0, created: 0, updated: 0, same: 0, noPhone: 0, rejected: 0 })] })
    const out = await runRevisit(s.deps, { kind: 'manual', manual: true })
    expect(pushMessages(s.posted)).toHaveLength(2)
    expect(out).toMatchObject({ state: 'done', error: 'E-REVISIT-FAILED' })
    expect(s.reports.at(-1)).toMatchObject({ done: true, error: 'E-REVISIT-FAILED' })
  })
})

describe('runRevisit — 멈추기 · 비키기', () => {
  it('AC-9706.3: stopRequested면 지금 묶음 답을 받은 뒤 stopped로 끝 보고(묶음 숫자 포함, 다음 묶음 없음)', async () => {
    // 첫 묶음 답을 보내기 직전에 [멈추기]
    const s = setup({ pushes: [dry(1200, 1100, 100, 3), (c) => (c.setStop(true), batch({ left: 700, more: true }))] })
    const out = await runRevisit(s.deps, { kind: 'first', manual: true })
    expect(pushMessages(s.posted).map((m) => m.dry)).toEqual([true, false])
    expect(s.reports.at(-1)).toEqual({
      run: RUN,
      done: true,
      stopped: true,
      error: null,
      counts: { picked: 500, created: 300, updated: 150, same: 30, noPhone: 15, rejected: 5, duplicate: 2, tagOnly: 50, batches: 1 },
      tagCounts: { [ID_FU]: 120, [ID_LP]: 45 },
    })
    expect(s.reports).toHaveLength(2)
    expect(out).toMatchObject({ state: 'done', stopped: true, error: null })
    closedOnce(s)
  })

  it('AC-9706.3: 미리 세기 뒤 첫 묶음 전에 stopRequested면 넣지 않고 stopped로 끝 보고', async () => {
    const s = setup({ pushes: [(c) => (c.setStop(true), dry(1200, 1100, 100, 3))] })
    const out = await runRevisit(s.deps, { kind: 'first', manual: true })
    expect(pushMessages(s.posted).map((m) => m.dry)).toEqual([true])
    expect(s.reports.map((r) => [r.done, r.stopped])).toEqual([
      [false, false],
      [true, true],
    ])
    expect(out).toMatchObject({ state: 'done', stopped: true })
  })

  it('AC-9706.3: 싣는 동안 stopRequested면 넣지 않고 stopped로 끝 보고', async () => {
    const s = setup({ script: { lastvisit: (_m, c) => (c.setStop(true), { type: 'lastvisit', ok: true }) } })
    const out = await runRevisit(s.deps, { kind: 'first', manual: false })
    expect(pushMessages(s.posted)).toEqual([])
    expect(s.reports).toEqual([{ run: RUN, done: true, stopped: true, error: null, counts: {} }])
    expect(out).toMatchObject({ state: 'done', stopped: true })
  })

  it('AC-9706.4: 처음 1년에 화면이 통로를 달라 하면(yielding) 묶음 숫자만 보고하고 끝 보고 없이 닫는다(3분 뒤 이어 넣기)', async () => {
    const s = setup({ pushes: [dry(1200, 1100, 100, 3), (c) => (c.setYield(true), batch({ left: 700, more: true }))] })
    const out = await runRevisit(s.deps, { kind: 'first', manual: false })
    expect(pushMessages(s.posted)).toHaveLength(2)
    expect(s.reports.map((r) => r.done)).toEqual([false, false])
    expect(s.reports[1]).toMatchObject({ stopped: false, counts: { batches: 1, picked: 500 } })
    expect(out).toEqual({ state: 'yielded', run: RUN })
    closedOnce(s)
  })

  it('AC-9706.4: 처음 1년이 아니면 비킬 때 stopped로 끝 보고', async () => {
    const s = setup({ pushes: [dry(1200, 1100, 100, 3), (c) => (c.setYield(true), batch({ left: 700, more: true }))] })
    const out = await runRevisit(s.deps, { kind: 'evening', manual: false })
    expect(s.reports.at(-1)).toMatchObject({ done: true, stopped: true, error: null, counts: { batches: 1 } })
    expect(out).toEqual({ state: 'yielded', run: RUN })
  })

  // 다른 탭 · 창의 [멈추기]는 서버 기록만 닫는다 — 넣던 쪽은 묶음 사이에 계획을 다시 읽어 안다(design.md 3-6)
  const RUNNING_FIRST = { firstState: 'running' as const, firstFrom: '2025-12-02', firstTo: T, firstFinishedAt: null }
  const PER = { picked: 500, created: 300, updated: 150, same: 30, noPhone: 15, rejected: 5, duplicate: 2, tagOnly: 50, batches: 1 }
  const threeBatches = () => [dry(1200, 1100, 100, 3), batch({ left: 700, more: true }), batch({ left: 200, more: true }), batch({ picked: 200, left: 0 })]

  it('AC-9706.3: 처음 1년 — 묶음 사이에 다시 읽은 계획이 오늘 멈춤(다른 탭 · 창의 [멈추기])이면 지금 묶음 뒤 stopped로 끝 보고하고 다음 묶음을 보내지 않는다', async () => {
    const s = setup({ pushes: threeBatches() })
    s.deps.loadPlan.mockResolvedValueOnce(plan(RUNNING_FIRST)).mockResolvedValue(plan({ ...RUNNING_FIRST, firstPausedOn: T }))
    const out = await runRevisit(s.deps, { kind: 'first', manual: false })
    expect(pushMessages(s.posted).map((m) => m.dry)).toEqual([true, false])
    expect(s.deps.loadPlan).toHaveBeenCalledTimes(2)
    expect(s.reports).toHaveLength(2)
    expect(s.reports.at(-1)).toEqual({ run: RUN, done: true, stopped: true, error: null, counts: PER, tagCounts: { [ID_FU]: 120, [ID_LP]: 45 } })
    expect(out).toMatchObject({ state: 'done', run: RUN, stopped: true, error: null })
    closedOnce(s)
  })

  it('AC-9706.3: 처음 1년 — 멈춘 날이 오늘이 아니면(어제 멈춘 것을 이어 넣는 중) 다시 읽어도 끝까지 넣는다', async () => {
    const s = setup({ pushes: threeBatches() })
    s.deps.loadPlan.mockResolvedValue(plan({ ...RUNNING_FIRST, firstPausedOn: '2026-11-30' }))
    const out = await runRevisit(s.deps, { kind: 'first', manual: true })
    expect(pushMessages(s.posted)).toHaveLength(4)
    expect(s.deps.loadPlan).toHaveBeenCalledTimes(3)
    expect(out).toMatchObject({ state: 'done', stopped: false, error: null })
  })

  it.each<[string, RevisitPlan | null]>([
    ['리비짓 꺼짐', plan({ ...RUNNING_FIRST, enabled: false })],
    ['넣는 PC 없음', plan({ ...RUNNING_FIRST, pcTag: null })],
    ['계획 없음', null],
    ['멈춤 오류', plan({ ...RUNNING_FIRST, stopError: 'E-REVISIT-KEY' })],
  ])('AC-9706.3: 묶음 사이에 다시 읽은 계획이 %s이면 지금 묶음 뒤 stopped로 끝 보고(처음 1년 · 날마다 넣기 같다)', async (_name, next) => {
    for (const kind of ['first', 'evening'] as const) {
      const s = setup({ pushes: threeBatches() })
      s.deps.loadPlan.mockResolvedValueOnce(plan(kind === 'first' ? RUNNING_FIRST : {})).mockResolvedValue(next)
      const out = await runRevisit(s.deps, { kind, manual: false })
      expect(pushMessages(s.posted), kind).toHaveLength(2)
      expect(s.reports.at(-1), kind).toMatchObject({ done: true, stopped: true, error: null, counts: PER })
      expect(out, kind).toMatchObject({ state: 'done', stopped: true, error: null })
    }
  })

  it('AC-9706.3: 날마다 넣기는 처음 1년 멈춘 날을 보지 않는다', async () => {
    const s = setup({ pushes: threeBatches() })
    s.deps.loadPlan.mockResolvedValue(plan({ firstPausedOn: T }))
    const out = await runRevisit(s.deps, { kind: 'evening', manual: false })
    expect(pushMessages(s.posted)).toHaveLength(4)
    expect(out).toMatchObject({ state: 'done', stopped: false, error: null })
  })

  it('AC-9706.3: 묶음 사이 계획 다시 읽기가 실패하면 그대로 이어 간다', async () => {
    const s = setup({ pushes: threeBatches() })
    s.deps.loadPlan.mockResolvedValueOnce(plan(RUNNING_FIRST)).mockRejectedValue(new RevisitStorageError('E-REVISIT-READ'))
    const out = await runRevisit(s.deps, { kind: 'first', manual: false })
    expect(pushMessages(s.posted)).toHaveLength(4)
    expect(s.deps.loadPlan).toHaveBeenCalledTimes(3)
    expect(s.reports.at(-1)).toMatchObject({ done: true, stopped: false, error: null })
    expect(out).toMatchObject({ state: 'done', stopped: false, error: null })
  })

  it('AC-9706.4: 오래 걸리면 1분마다 빈 숫자로 소식을 보고하고 끝나면 그친다', async () => {
    vi.useFakeTimers()
    const held: { reply: ((r: RevisitWorkerMessage) => void) | null } = { reply: null }
    const s = setup({
      pushes: [
        dry(500, 500, 0, 1),
        (c) => {
          held.reply = c.reply
          return undefined
        },
      ],
    })
    const run = runRevisit(s.deps, { kind: 'first', manual: false })
    await vi.waitFor(() => expect(held.reply).not.toBeNull())
    const before = s.reports.length
    await vi.advanceTimersByTimeAsync(BEAT_MS)
    expect(s.reports.slice(before)).toEqual([{ run: RUN, done: false, stopped: false, error: null, counts: {} }])
    held.reply?.(batch())
    await run
    const after = s.reports.length
    await vi.advanceTimersByTimeAsync(BEAT_MS * 3)
    expect(s.reports.length).toBe(after)
  })
})

describe('runRevisit — 숫자만 · 닫기 · 던지지 않음', () => {
  it('AC-9705.4: onProgress는 숫자만 — 읽는 중 → 미리 세기 숫자 → 묶음마다 끝낸 수 · 쌓인 숫자', async () => {
    const s = setup({ pushes: [dry(700, 650, 50, 2), batch({ left: 200, more: true }), batch({ picked: 200, visit: 200, tagOnly: 0, left: 0 })] })
    await runRevisit(s.deps, { kind: 'manual', manual: true })
    const calls = s.deps.onProgress.mock.calls.map(([p]) => p)
    expect(calls[0]).toMatchObject({ phase: 'read' })
    expect(calls.slice(1).map((p) => [p.phase, p.visit, p.tagOnly, p.planned, p.batchesDone, p.batchesTotal])).toEqual([
      ['push', 650, 50, 700, 0, 2],
      ['push', 650, 50, 700, 1, 2],
      ['push', 650, 50, 700, 2, 2],
    ])
    expect(calls.at(-1)?.counts).toEqual({ picked: 700, created: 600, updated: 300, same: 60, noPhone: 30, rejected: 10, duplicate: 4, tagOnly: 50 })
    // AC-9719.2: 칸은 정한 이름뿐이고 값은 숫자(phase만 글자)
    for (const p of calls) {
      expect(Object.keys(p).sort()).toEqual(['batchesDone', 'batchesTotal', 'counts', 'phase', 'planned', 'tagOnly', 'visit'])
      for (const [k, v] of Object.entries(p)) {
        if (k === 'phase') continue
        if (k === 'counts') for (const n of Object.values(v as object)) expect(typeof n).toBe('number')
        else expect(typeof v).toBe('number')
      }
    }
  })

  it('AC-9719.2: 화면 쪽은 숫자만 쥔다 — Worker에 보내는 것은 날짜 · 규칙 · 묶음 · 스트림 id, 보고 · 결과는 숫자 · 번호뿐', async () => {
    const s = setup({ pushes: [dry(700, 650, 50, 2), batch({ left: 200, more: true }), batch({ picked: 200, left: 0 })] })
    const out = await runRevisit(s.deps, { kind: 'manual', manual: true })
    for (const m of s.posted) {
      const allowed: Record<RevisitScreenMessage['type'], string[]> = {
        stored: ['type', 'id', 'code'],
        plan: ['type', 'today', 'injections'],
        piece: ['type', 'kind', 'from', 'to', 'id', 'code'],
        lastvisit: ['type', 'from', 'to', 'id', 'code'],
        tags: ['type', 'today', 'rules', 'groups'],
        count: ['type', 'today', 'rule', 'groups'],
        push: ['type', 'run', 'from', 'to', 'dry'],
      }
      for (const k of Object.keys(m)) expect(allowed[m.type]).toContain(k)
    }
    expect('send' in s.bridge).toBe(false)
    for (const r of s.reports) for (const n of Object.values(r.counts)) expect(Number.isInteger(n)).toBe(true)
    expect(JSON.stringify([out, s.reports])).not.toMatch(/홍길동|010-|chart/)
  })

  it('AC-9719.2: 끝나면 Worker 듣기를 떼고 Worker · 통로를 닫는다', async () => {
    const s = setup()
    await runRevisit(s.deps, { kind: 'open', manual: false })
    closedOnce(s)
    for (const [type, listener] of s.worker.addEventListener.mock.calls) expect(s.worker.removeEventListener).toHaveBeenCalledWith(type, listener)
  })

  it('AC-9706.4: 던지지 않는다 — 계획 읽기 실패는 E-REVISIT-READ, 잡기 실패는 그 번호(기록 없음)', async () => {
    const read = setup()
    read.deps.loadPlan.mockRejectedValueOnce(new RevisitStorageError('E-REVISIT-READ'))
    await expect(runRevisit(read.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'error', code: 'E-REVISIT-READ' })
    expect(read.deps.openLane).not.toHaveBeenCalled()

    const claim = setup()
    claim.deps.claim.mockRejectedValueOnce(new RevisitStorageError('E-REVISIT-SAVE'))
    await expect(runRevisit(claim.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'error', code: 'E-REVISIT-SAVE' })
    expect(claim.deps.report).not.toHaveBeenCalled()
    closedOnce(claim)

    const hello = setup()
    hello.bridge.hello.mockRejectedValueOnce(new Error('홍길동 010-1234-5678'))
    await expect(runRevisit(hello.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'error', code: 'E-BRIDGE-REJECTED' })
    closedOnce(hello)

    const open = setup()
    open.deps.openLane.mockImplementationOnce(() => {
      throw new Error('no worker')
    })
    await expect(runRevisit(open.deps, { kind: 'open', manual: false })).resolves.toEqual({ state: 'error', code: 'E-BRIDGE-REJECTED' })
  })

  it('AC-9706.4: 보고가 실패하면 그 자리에서 그치고 E-REVISIT-SAVE(던지지 않음)', async () => {
    const s = setup({ pushes: [dry(900, 800, 100, 2), batch({ left: 400, more: true }), batch({ picked: 400, left: 0 })] })
    s.deps.report.mockImplementation(async (r: RevisitReport) => {
      s.reports.push(structuredClone(r))
      if (r.counts.batches === 1) throw new RevisitStorageError('E-REVISIT-SAVE')
    })
    const out = await runRevisit(s.deps, { kind: 'open', manual: false })
    expect(pushMessages(s.posted)).toHaveLength(2)
    expect(out).toMatchObject({ state: 'done', error: 'E-REVISIT-SAVE' })
    expect(s.reports.at(-1)).toMatchObject({ done: true, error: 'E-REVISIT-SAVE' })
    closedOnce(s)
  })

  it('AC-9719.2: 진짜 Worker · 화면 통로(connectScreenBridge)가 넣기 통로 모양에 맞는다(타입 시험)', () => {
    const fits = (worker: Worker, bridge: ScreenBridge): RevisitLane => ({ bridge, worker, yielding: () => false })
    expect(typeof fits).toBe('function')
  })

  it('AC-9706.4: onProgress가 던져도 넣기는 이어진다', async () => {
    const s = setup()
    s.deps.onProgress.mockImplementation(() => {
      throw new Error('draw')
    })
    await expect(runRevisit(s.deps, { kind: 'open', manual: false })).resolves.toMatchObject({ state: 'done', error: null })
  })
})
