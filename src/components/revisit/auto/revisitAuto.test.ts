import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBitLane } from '@/components/claim/bitLane'
import type { RevisitLane, RevisitLaneBridge, RevisitWorkerHandle, RunDeps, RunOutcome, RunRequest } from '@/components/revisit/run/runRevisit'
import { RETRY_AFTER_MS } from '@/lib/revisit/schedule'
import type { RevisitClaim, RevisitReport } from '@/lib/storage/revisitSync'
import type { HelloResult } from '@/types/bridge'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { RevisitCounts, RevisitPlan, RevisitRun, RevisitRxGroup, RevisitScreenMessage, RevisitStatus, RevisitWorkerMessage } from '@/types/revisit'
import {
  ALIVE_MS,
  LOCK,
  PROBE_MS,
  RUNS_READ,
  START_DELAY_MS,
  TICK_MS,
  createRevisitAuto,
  revisitGroupsOf,
  startRevisitAuto,
  type RevisitAutoDeps,
} from './RevisitAuto'

// 저절로 넣기 한 차례(spec revisit-sync REQ-9710 · design.md 3-7 · 5절, TASK-13). 서버(계획 · 기록 · 잡기 · 보고) · 통로 차례(진짜 createBitLane) ·
// 통로 · Worker · 잠금 · 시각을 모두 가짜로 넣는다. 넣기 차례(runRevisit)는 대부분 가짜 run으로 바꿔 끝(RunOutcome)만 정하고,
// 몇 시험은 진짜 runRevisit에 가짜 통로 · Worker를 붙여 차례 전체(hello → revisit.status → 잡기 → 싣기 → 보고)를 본다.
// 진짜 Supabase · 도우미 · 리비짓에 붙지 않는다. 날짜 · 번호 · 차트 없는 숫자는 모두 지어낸 값이다

const T = '2026-12-01'
const NEXT_DAY = '2026-12-02'
const PC = 'a1b2c3d4e5f60718'
const OTHER_PC = '0f1e2d3c4b5a6978'
const RUN = '5f0c3e2a-1b2c-4d3e-8f40-123456789abc'
const MORNING = new Date('2026-12-01T09:00:00+09:00')
const EVENING = new Date('2026-12-01T19:45:00+09:00')
const NEXT_MORNING = new Date('2026-12-02T09:00:00+09:00')
const MINUTE = 60_000
const GROUPS: RevisitRxGroup[] = [{ id: 'g-1', name: '충격파', codes: ['MM100'] }]
const HELLO_OK: HelloResult = { state: 'ready', helperVersion: '0.16.0', extensionVersion: '0.6.0', helperUpdateAvailable: false }
const STATUS_OK: RevisitStatus = { v: 1, hasKey: true, hospital: 4321, pcTag: PC, testedAt: '2026-12-01T08:40:00+09:00' }
const ZERO: RevisitCounts = { picked: 0, created: 0, updated: 0, same: 0, noPhone: 0, rejected: 0, duplicate: 0, tagOnly: 0 }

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
    throughDay: '2026-11-29',
    firstFrom: '2025-11-29',
    firstTo: '2026-11-28',
    firstState: 'done',
    firstPausedOn: null,
    firstFinishedAt: '2026-11-28T10:00:00+09:00',
    today: T,
    tags: [],
    ...over,
  }
}

function record(over: Partial<RevisitRun> = {}): RevisitRun {
  return {
    id: RUN,
    kind: 'open',
    from: '2026-11-30',
    to: '2026-11-30',
    startedAt: '2026-12-01T08:30:00+09:00',
    beatAt: '2026-12-01T08:31:00+09:00',
    finishedAt: '2026-12-01T08:31:00+09:00',
    stopped: false,
    error: null,
    planned: 12,
    plannedVisit: 10,
    plannedTagOnly: 2,
    batchesTotal: 1,
    batchesDone: 1,
    counts: { ...ZERO },
    tagCounts: {},
    ...over,
  }
}

const done = (over: Partial<Extract<RunOutcome, { state: 'done' }>> = {}): RunOutcome => ({
  state: 'done',
  run: RUN,
  error: null,
  stopped: false,
  counts: { ...ZERO },
  ...over,
})

type Listener = (event: Event) => void
type Answer = (m: RevisitScreenMessage) => RevisitWorkerMessage | undefined

/** 가짜 통로(hello · revisit.status · 스트림 · 닫기) */
function fakeBridge(o: { hello?: HelloResult; status?: unknown } = {}) {
  let n = 0
  return {
    hello: vi.fn(async () => o.hello ?? HELLO_OK),
    call: vi.fn<(cmd: string, args: Record<string, unknown>) => Promise<unknown>>(async () => (o.status === undefined ? STATUS_OK : o.status)),
    stream: vi.fn(async () => {
      n += 1
      return { id: `s${n}`, count: 1 }
    }),
    close: vi.fn(),
  }
}

// 진짜 runRevisit이 쓰는 Worker 답(빈 계획 · 꼬리표 없음 · 미리 세기 0명 → 바로 끝 보고)
const QUIET: Partial<Record<RevisitScreenMessage['type'], Answer>> = {
  stored: () => ({ type: 'stored', ok: true }),
  plan: () => ({ type: 'plan', followup: [], recall: [] }),
  lastvisit: () => ({ type: 'lastvisit', ok: true }),
  tags: () => ({ type: 'tags', ok: true, counts: {}, charts: 0 }),
  push: () => ({ type: 'pushed', ok: true, reply: { v: 1, dry: true, picked: 0, visit: 0, tagOnly: 0, batches: 0 } }),
}

/** 가짜 revisit Worker. answers에 없는 메시지는 답하지 않는다(멈춘 Worker) */
function fakeWorker(answers: Partial<Record<RevisitScreenMessage['type'], Answer>> = QUIET) {
  const listeners: Record<string, Set<Listener>> = { message: new Set(), error: new Set(), messageerror: new Set() }
  const posted: RevisitScreenMessage[] = []
  const worker = {
    posted,
    listeners,
    postMessage: vi.fn((m: RevisitScreenMessage) => {
      posted.push(m)
      const reply = answers[m.type]?.(m)
      if (reply) queueMicrotask(() => listeners.message.forEach((l) => l({ data: reply } as unknown as Event)))
    }),
    addEventListener: vi.fn((type: string, l: Listener) => listeners[type]?.add(l)),
    removeEventListener: vi.fn((type: string, l: Listener) => listeners[type]?.delete(l)),
    terminate: vi.fn(),
  }
  return worker
}

type Over = {
  plan?: RevisitPlan | null
  runs?: RevisitRun[]
  /** 가짜 run이 차례대로 돌려줄 끝(없으면 성공) */
  outcomes?: RunOutcome[]
  /** 가짜 run 안에서 통로를 연 뒤 할 일 */
  during?: (d: RunDeps, lane: RevisitLane) => unknown
  /** 진짜 runRevisit을 쓴다 */
  real?: boolean
  hello?: HelloResult
  status?: unknown
  answers?: Partial<Record<RevisitScreenMessage['type'], Answer>>
  claim?: string | null
  viewing?: boolean
  noExtension?: boolean
  noLocks?: boolean
  now?: Date
}

/** 가짜 세상 하나 */
function world(o: Over = {}) {
  const lane = createBitLane()
  let clock = o.now ?? MORNING
  const box = { plan: o.plan === undefined ? plan() : o.plan, runs: [...(o.runs ?? [])] }
  const outcomes = [...(o.outcomes ?? [])]
  const opened: { bridge: ReturnType<typeof fakeBridge>; worker: ReturnType<typeof fakeWorker> }[] = []
  const lock = { held: false }
  const claims: RevisitClaim[] = []
  const reports: RevisitReport[] = []
  const run = vi.fn<(d: RunDeps, req: RunRequest) => Promise<RunOutcome>>(async (d) => {
    const opened = d.openLane()
    await o.during?.(d, opened)
    return outcomes.shift() ?? done()
  })
  const deps: RevisitAutoDeps = {
    viewing: vi.fn(() => o.viewing ?? false),
    canConnect: vi.fn(() => !o.noExtension),
    loadPlan: vi.fn(async () => box.plan),
    listRuns: vi.fn(async () => [...box.runs]),
    claim: vi.fn(async (a: RevisitClaim) => {
      claims.push(a)
      return o.claim === undefined ? RUN : o.claim
    }),
    report: vi.fn(async (r: RevisitReport) => {
      reports.push(r)
    }),
    rxGroups: vi.fn(async () => GROUPS),
    enterBackground: vi.fn((stop: () => void) => lane.enterBackground(stop)),
    open: vi.fn(() => {
      const made = { bridge: fakeBridge({ hello: o.hello, status: o.status }), worker: fakeWorker(o.answers) }
      opened.push(made)
      return { bridge: made.bridge as unknown as RevisitLaneBridge, worker: made.worker as unknown as RevisitWorkerHandle }
    }),
    locks: o.noLocks
      ? null
      : { request: vi.fn(async (_name: string, _options: { ifAvailable: true }, callback: (lock: unknown) => unknown) => callback(lock.held ? null : { name: LOCK })) },
    now: () => clock,
    ...(o.real ? {} : { run }),
  }
  return {
    deps,
    lane,
    box,
    opened,
    lock,
    claims,
    reports,
    run,
    setNow: (at: Date) => {
      clock = at
    },
    /** 가짜 run을 부른 종류 · manual */
    kinds: () => run.mock.calls.map(([, req]) => req.kind),
  }
}

const later = (from: Date, ms: number) => new Date(from.getTime() + ms)

afterEach(() => {
  vi.useRealTimers()
})

describe('저절로 넣기: 정한 값 (AC-9710.1 · AC-9710.3)', () => {
  it('AC-9710.1: 열고 15초 뒤 · 30초마다, 잠금 이름 ssk-revisit, 넣는 PC 아님 · 옛 판은 10분, 기록은 최근 20줄까지 읽는다', () => {
    expect(START_DELAY_MS).toBe(15_000)
    expect(TICK_MS).toBe(30_000)
    expect(LOCK).toBe('ssk-revisit')
    expect(PROBE_MS).toBe(10 * MINUTE)
    expect(ALIVE_MS).toBe(3 * MINUTE)
    expect(RUNS_READ).toBe(20)
  })
})

describe('저절로 넣기 한 차례: 쉴 때는 통로를 건드리지 않는다 (AC-9710.1)', () => {
  it('AC-9710.1: 보는 중(관리자 보기 쿠키)이면 서버 계획도 읽지 않는다', async () => {
    const w = world({ viewing: true })
    await createRevisitAuto(w.deps).tick()
    expect(w.deps.loadPlan).not.toHaveBeenCalled()
    expect(w.deps.enterBackground).not.toHaveBeenCalled()
    expect(w.run).not.toHaveBeenCalled()
  })

  it('AC-9710.1: 확장 통로가 없는 브라우저(비트 PC 아님)면 서버 계획도 읽지 않고 통로를 건드리지 않는다', async () => {
    const w = world({ noExtension: true })
    await createRevisitAuto(w.deps).tick()
    expect(w.deps.loadPlan).not.toHaveBeenCalled()
    expect(w.deps.enterBackground).not.toHaveBeenCalled()
    expect(w.deps.open).not.toHaveBeenCalled()
  })

  it.each([
    ['계획 없음(SQL 전 · 보는 중 · 줄 없음)', null],
    ['리비짓 꺼짐', plan({ enabled: false })],
    ['넣는 PC 없음(열쇠 아직)', plan({ pcTag: null })],
    ['저절로 넣기 꺼짐', plan({ autoOn: false })],
    ['멈춤 오류 E-REVISIT-KEY', plan({ stopError: 'E-REVISIT-KEY', stopAt: '2026-12-01T08:00:00+09:00' })],
    ['멈춤 오류 E-REVISIT-IP', plan({ stopError: 'E-REVISIT-IP', stopAt: '2026-12-01T08:00:00+09:00' })],
    ['멈춤 오류 E-REVISIT-HOSPITAL', plan({ stopError: 'E-REVISIT-HOSPITAL', stopAt: '2026-12-01T08:00:00+09:00' })],
  ])('AC-9710.1: %s이면 계획만 읽고 기록 · 통로 차례 · 통로 · 잡기를 건드리지 않는다', async (_name, p) => {
    const w = world({ plan: p })
    await createRevisitAuto(w.deps).tick()
    expect(w.deps.loadPlan).toHaveBeenCalledTimes(1)
    expect(w.deps.listRuns).not.toHaveBeenCalled()
    expect(w.deps.enterBackground).not.toHaveBeenCalled()
    expect(w.deps.open).not.toHaveBeenCalled()
    expect(w.deps.claim).not.toHaveBeenCalled()
    expect(w.run).not.toHaveBeenCalled()
  })

  it('AC-9710.1: 할 일이 없으면(오늘 처음 열 때 넣기 성공 · 저녁 시각 전) 통로를 건드리지 않는다', async () => {
    const w = world({ runs: [record({ kind: 'open' })] })
    await createRevisitAuto(w.deps).tick()
    expect(w.deps.listRuns).toHaveBeenCalledTimes(1)
    expect(w.deps.enterBackground).not.toHaveBeenCalled()
    expect(w.run).not.toHaveBeenCalled()
  })

  it('AC-9710.1: 그날 처음 열 때 · 저녁이 모두 꺼져 있으면 기록도 읽지 않는다', async () => {
    const w = world({ plan: plan({ firstOpenOn: false, eveningOn: false }), now: EVENING })
    await createRevisitAuto(w.deps).tick()
    expect(w.deps.listRuns).not.toHaveBeenCalled()
    expect(w.run).not.toHaveBeenCalled()
  })

  it('AC-9710.1: 처음 1년을 멈춘 날이 오늘이면 처음 1년도 날마다 넣기도 하지 않는다', async () => {
    const w = world({ plan: plan({ firstState: 'running', firstPausedOn: T }) })
    await createRevisitAuto(w.deps).tick()
    expect(w.deps.enterBackground).not.toHaveBeenCalled()
    expect(w.run).not.toHaveBeenCalled()
  })

  it('AC-9710.1: 계획 · 기록을 읽지 못하면 그 차례는 아무것도 하지 않는다', async () => {
    const w = world()
    vi.mocked(w.deps.loadPlan).mockRejectedValueOnce(new Error('offline'))
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    expect(w.deps.enterBackground).not.toHaveBeenCalled()
    vi.mocked(w.deps.listRuns).mockRejectedValueOnce(new Error('offline'))
    await auto.tick()
    expect(w.deps.enterBackground).not.toHaveBeenCalled()
    expect(w.run).not.toHaveBeenCalled()
  })
})

describe('저절로 넣기 한 차례: 할 일 고르기 · 넣기 부르기 (AC-9710.1 · AC-9710.3)', () => {
  it('AC-9710.3: 할 일이 있으면 통로 차례(enterBackground) → 잠금 ssk-revisit(ifAvailable) → runRevisit({kind, manual: false})이고, 끝나면 차례를 놓는다', async () => {
    const order: string[] = []
    const w = world({
      during: () => {
        order.push('run')
      },
    })
    vi.mocked(w.deps.enterBackground).mockImplementation((stop) => {
      order.push('enterBackground')
      return w.lane.enterBackground(stop)
    })
    const request = vi.mocked(w.deps.locks!.request)
    request.mockImplementation(async (name, options, callback) => {
      order.push(`lock:${name}`)
      return callback({ name })
    })
    await createRevisitAuto(w.deps).tick()
    expect(order).toEqual(['enterBackground', `lock:${LOCK}`, 'run'])
    expect(request).toHaveBeenCalledWith(LOCK, { ifAvailable: true }, expect.any(Function))
    expect(w.run).toHaveBeenCalledTimes(1)
    expect(w.run.mock.calls[0][1]).toEqual({ kind: 'open', manual: false })
    expect(w.deps.open).toHaveBeenCalledTimes(1)
    // 끝나면 차례를 놓아 화면이 바로 붙는다
    expect(w.lane.enterScreen(vi.fn())).toBe(true)
  })

  it('AC-9710.3: 넣기 차례에 넘기는 계획은 이번 차례에 읽은 계획이고(다시 읽지 않음), 잡기 · 보고 · 처방 묶음은 저장 층 그대로, [멈추기]는 늘 거짓이다', async () => {
    let seen: RevisitPlan | null = null
    const w = world({
      during: async (d) => {
        seen = await d.loadPlan()
        await d.claim({ kind: 'open', from: '2026-11-30', to: '2026-11-30', pcTag: PC, manual: false })
        await d.report({ run: RUN, done: true, stopped: false, error: null, counts: {} })
        expect(await d.rxGroups()).toEqual(GROUPS)
        expect(d.stopRequested()).toBe(false)
      },
    })
    await createRevisitAuto(w.deps).tick()
    expect(seen).toEqual(w.box.plan)
    expect(w.deps.loadPlan).toHaveBeenCalledTimes(1)
    expect(w.claims).toEqual([{ kind: 'open', from: '2026-11-30', to: '2026-11-30', pcTag: PC, manual: false }])
    expect(w.reports).toHaveLength(1)
  })

  it('AC-9710.1: 처음 1년이 끝나지 않았으면 처음 1년(first)을 넣는다', async () => {
    const w = world({ plan: plan({ firstState: 'running', throughDay: null }) })
    await createRevisitAuto(w.deps).tick()
    expect(w.run.mock.calls[0][1]).toEqual({ kind: 'first', manual: false })
  })

  it('AC-9710.1: 오늘 처음 열 때 넣기가 끝났고 저녁 시각이 지났으면 저녁(evening)을 넣는다', async () => {
    const w = world({ runs: [record({ kind: 'open' })], now: EVENING })
    await createRevisitAuto(w.deps).tick()
    expect(w.run.mock.calls[0][1]).toEqual({ kind: 'evening', manual: false })
  })

  it('AC-9710.3: 같은 쪽 화면이 통로를 쥐었으면(enterBackground null) 통로를 열지 않고, 화면이 떠난 뒤 다음 차례에 넣는다', async () => {
    const w = world()
    const onFree = vi.fn()
    expect(w.lane.enterScreen(onFree)).toBe(true)
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    expect(w.deps.enterBackground).toHaveBeenCalledTimes(1)
    expect(w.deps.open).not.toHaveBeenCalled()
    expect(w.run).not.toHaveBeenCalled()
    w.lane.leaveScreen()
    await auto.tick()
    expect(w.run).toHaveBeenCalledTimes(1)
  })

  it('AC-9710.3: 같은 브라우저의 다른 탭이 잠금을 쥐었으면 넣지 않고 차례를 놓으며, 잠금이 풀리면 다음 차례에 넣는다', async () => {
    const w = world()
    w.lock.held = true
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    expect(w.deps.open).not.toHaveBeenCalled()
    expect(w.run).not.toHaveBeenCalled()
    expect(w.lane.enterScreen(vi.fn())).toBe(true)
    w.lane.leaveScreen()
    w.lock.held = false
    await auto.tick()
    expect(w.run).toHaveBeenCalledTimes(1)
  })

  it('AC-9710.3: navigator.locks가 없는 브라우저면 잠금 없이 넣는다', async () => {
    const w = world({ noLocks: true })
    await createRevisitAuto(w.deps).tick()
    expect(w.run).toHaveBeenCalledTimes(1)
  })

  it('AC-9710.3: 넣는 동안 화면이 통로를 달라 하면 yielding()이 참이 되고, 넣기가 끝나면 차례를 놓아 기다리던 화면이 붙는다', async () => {
    const onFree = vi.fn()
    const w = world({
      outcomes: [{ state: 'yielded', run: RUN }],
      during: (_d, opened) => {
        expect(opened.yielding()).toBe(false)
        expect(w.lane.enterScreen(onFree)).toBe(false)
        expect(opened.yielding()).toBe(true)
        expect(onFree).not.toHaveBeenCalled()
      },
    })
    await createRevisitAuto(w.deps).tick()
    expect(onFree).toHaveBeenCalledTimes(1)
  })

  it('AC-9710.3: 통로는 넣기 차례가 openLane을 부를 때 처음 열고(bridge · worker를 함께 만든 것 그대로), 그 전에는 열지 않는다', async () => {
    const w = world({
      during: (_d, opened) => {
        expect(w.deps.open).toHaveBeenCalledTimes(1)
        expect(opened.bridge).toBe(w.opened[0].bridge)
      },
    })
    vi.mocked(w.deps.enterBackground).mockImplementation((stop) => {
      expect(w.deps.open).not.toHaveBeenCalled()
      return w.lane.enterBackground(stop)
    })
    await createRevisitAuto(w.deps).tick()
    expect(w.run).toHaveBeenCalledTimes(1)
  })
})

describe('저절로 넣기: 넣는 PC 아님 · 옛 판이면 10분 쉼 (AC-9710.3)', () => {
  it.each([
    ['넣는 PC 아님(other-pc)', { state: 'other-pc' } as RunOutcome],
    ['이 PC에 열쇠 없음(nokey)', { state: 'nokey' } as RunOutcome],
    ['옛 도우미(old)', { state: 'old', helper: true, extension: false } as RunOutcome],
    ['옛 확장(old)', { state: 'old', helper: false, extension: true } as RunOutcome],
    ['도우미 없음(no-helper)', { state: 'no-helper' } as RunOutcome],
  ])('AC-9710.3: %s이면 10분 동안 기록 · 통로 차례 · 통로를 다시 건드리지 않고, 10분 뒤 다시 묻는다', async (_name, outcome) => {
    const w = world({ outcomes: [outcome, outcome] })
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    expect(w.run).toHaveBeenCalledTimes(1)
    w.setNow(later(MORNING, PROBE_MS - 1))
    await auto.tick()
    expect(w.deps.listRuns).toHaveBeenCalledTimes(1)
    expect(w.deps.enterBackground).toHaveBeenCalledTimes(1)
    expect(w.run).toHaveBeenCalledTimes(1)
    w.setNow(later(MORNING, PROBE_MS))
    await auto.tick()
    expect(w.run).toHaveBeenCalledTimes(2)
  })

  it('AC-9710.3: 쉬는 중이라도 서버의 넣는 PC 표시(pc_tag)가 바뀌면(열쇠를 다시 넣음) 바로 다시 묻는다', async () => {
    const w = world({ outcomes: [{ state: 'other-pc' }] })
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    w.setNow(later(MORNING, MINUTE))
    w.box.plan = plan({ pcTag: OTHER_PC })
    await auto.tick()
    expect(w.run).toHaveBeenCalledTimes(2)
  })

  it('AC-9710.3: 진짜 넣기 차례 — revisit.status의 pcTag가 서버와 다르면 잡지 않고, 10분 동안 통로를 다시 열지 않는다', async () => {
    const w = world({ real: true, status: { ...STATUS_OK, pcTag: OTHER_PC } })
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    expect(w.opened).toHaveLength(1)
    expect(w.opened[0].bridge.call).toHaveBeenCalledWith('revisit.status', {})
    expect(w.deps.claim).not.toHaveBeenCalled()
    w.setNow(later(MORNING, 5 * MINUTE))
    await auto.tick()
    expect(w.opened).toHaveLength(1)
  })

  it('AC-9710.3: 진짜 넣기 차례 — 도우미 0.16.0 · 확장 0.6.0 아래면 revisit.*를 부르지 않고 잡지 않으며 통로 · Worker를 닫는다', async () => {
    const w = world({ real: true, hello: { state: 'ready', helperVersion: '0.15.2', extensionVersion: '0.6.0', helperUpdateAvailable: false } })
    await createRevisitAuto(w.deps).tick()
    expect(w.opened[0].bridge.call).not.toHaveBeenCalled()
    expect(w.deps.claim).not.toHaveBeenCalled()
    expect(w.opened[0].bridge.close).toHaveBeenCalled()
    expect(w.opened[0].worker.terminate).toHaveBeenCalled()
  })
})

describe('저절로 넣기: 다시 하기 · 잡지 못함 (AC-9710.5)', () => {
  it('AC-9710.5: 진짜 넣기 차례 — 잡기는 manual 거짓 · 그날 처음 열 때 기간(지난번 다음 날 ~ 어제) · 서버 넣는 PC로 하고, 끝 보고를 한다', async () => {
    const w = world({ real: true })
    await createRevisitAuto(w.deps).tick()
    expect(w.claims).toEqual([{ kind: 'open', from: '2026-11-30', to: '2026-11-30', pcTag: PC, manual: false }])
    expect(w.reports.at(-1)).toMatchObject({ run: RUN, done: true, stopped: false, error: null })
    expect(w.opened[0].bridge.close).toHaveBeenCalled()
    expect(w.opened[0].worker.terminate).toHaveBeenCalled()
  })

  it('AC-9710.5: 넣기가 실패로 끝나면(기록이 안 보이는 데스크 계정이어도) 그 종류는 30분 동안 다시 잡지 않고, 30분 뒤 다시 넣는다', async () => {
    const w = world({ outcomes: [done({ error: 'E-REVISIT-NET' }), done()] })
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    w.setNow(later(MORNING, RETRY_AFTER_MS - 1))
    await auto.tick()
    expect(w.run).toHaveBeenCalledTimes(1)
    w.setNow(later(MORNING, RETRY_AFTER_MS))
    await auto.tick()
    expect(w.kinds()).toEqual(['open', 'open'])
  })

  it('AC-9710.5: 넣기가 성공으로 끝나면 기록이 안 보여도(데스크) 그날 그 종류는 다시 잡지 않고, 저녁 시각이 되면 저녁을 넣는다', async () => {
    const w = world()
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    w.setNow(later(MORNING, 3 * 60 * MINUTE))
    await auto.tick()
    expect(w.kinds()).toEqual(['open'])
    w.setNow(EVENING)
    await auto.tick()
    w.setNow(later(EVENING, 60 * MINUTE))
    await auto.tick()
    expect(w.kinds()).toEqual(['open', 'evening'])
  })

  it('AC-9710.5: 서버가 잡기를 주지 않으면(busy — 데스크는 기록을 못 봐 이미 넣은 줄 모름) 그날 그 종류는 다시 잡지 않고(서버를 두드리지 않음), 저녁 · 다음 날 차례는 그대로 한다', async () => {
    const busy: RunOutcome = { state: 'busy' }
    const w = world({ outcomes: [busy, busy, busy] })
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    for (const minutes of [1, 30, 31, 120, 600]) {
      w.setNow(later(MORNING, minutes * MINUTE))
      await auto.tick()
    }
    expect(w.kinds()).toEqual(['open'])
    w.setNow(EVENING)
    await auto.tick()
    w.setNow(later(EVENING, 40 * MINUTE))
    await auto.tick()
    expect(w.kinds()).toEqual(['open', 'evening'])
    w.box.plan = plan({ today: NEXT_DAY })
    w.setNow(NEXT_MORNING)
    await auto.tick()
    expect(w.kinds()).toEqual(['open', 'evening', 'open'])
  })

  it('AC-9710.5: 진짜 넣기 차례 — 잡기가 null이면 Worker를 싣지 않고 통로를 닫으며, 다음 차례들에 다시 잡지 않는다', async () => {
    const w = world({ real: true, claim: null })
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    expect(w.opened[0].worker.posted).toEqual([])
    expect(w.opened[0].bridge.close).toHaveBeenCalled()
    w.setNow(later(MORNING, 31 * MINUTE))
    await auto.tick()
    expect(w.deps.claim).toHaveBeenCalledTimes(1)
  })

  it('AC-9710.5: 처음 1년을 잡지 못하면(살아 있는 넣기 · 오류 30분) 3분 뒤 다시 잡아 본다(끊긴 처음 1년은 3분 뒤 이어 넣기)', async () => {
    const w = world({ plan: plan({ firstState: 'running' }), outcomes: [{ state: 'busy' }, done()] })
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    w.setNow(later(MORNING, ALIVE_MS - 1))
    await auto.tick()
    expect(w.run).toHaveBeenCalledTimes(1)
    w.setNow(later(MORNING, ALIVE_MS))
    await auto.tick()
    expect(w.kinds()).toEqual(['first', 'first'])
  })

  it.each([
    ['처음 1년이 화면에 비킴(yielded)', 'first', { state: 'yielded', run: RUN } as RunOutcome, ALIVE_MS],
    ['그날 처음 열 때가 화면에 비킴(yielded — 서버에 멈춤으로 적힘)', 'open', { state: 'yielded', run: RUN } as RunOutcome, RETRY_AFTER_MS],
    ['처음 1년 오류', 'first', done({ error: 'E-REVISIT-TIMEOUT' }), RETRY_AFTER_MS],
    ['잡기 전 오류(error)', 'open', { state: 'error', code: 'E-BRIDGE-BUSY' } as RunOutcome, ALIVE_MS],
    ['다른 탭이 확장 연결을 쥠(lane-busy)', 'open', { state: 'lane-busy' } as RunOutcome, ALIVE_MS],
  ] as const)('AC-9710.5: %s이면 그 종류를 정한 동안 쉰 뒤 다시 한다', async (_name, kind, outcome, rest) => {
    const p = kind === 'first' ? plan({ firstState: 'running' }) : plan()
    const w = world({ plan: p, outcomes: [outcome, done()] })
    const auto = createRevisitAuto(w.deps)
    await auto.tick()
    w.setNow(later(MORNING, rest - 1))
    await auto.tick()
    expect(w.run).toHaveBeenCalledTimes(1)
    w.setNow(later(MORNING, rest))
    await auto.tick()
    expect(w.kinds()).toEqual([kind, kind])
  })

  it('AC-9710.5: 원장 계정은 기록을 보고 서버와 같은 규칙으로 고른다 — 오늘 실패 3번이면 그날 처음 열 때를 더 하지 않는다', async () => {
    const fail = (h: number) =>
      record({ kind: 'open', startedAt: `2026-12-01T0${h}:00:00+09:00`, finishedAt: `2026-12-01T0${h}:01:00+09:00`, error: 'E-REVISIT-NET' })
    const w = world({ runs: [fail(5), fail(6), fail(7)] })
    await createRevisitAuto(w.deps).tick()
    expect(w.deps.enterBackground).not.toHaveBeenCalled()
  })
})

describe('저절로 넣기: 던지지 않음 · 멈춤 (AC-9710.6)', () => {
  it('AC-9710.6: 통로 차례 · 잠금 · 넣기 차례가 던져도 tick은 던지지 않고 차례를 놓는다', async () => {
    const a = world()
    vi.mocked(a.deps.enterBackground).mockImplementation(() => {
      throw new Error('boom')
    })
    await expect(createRevisitAuto(a.deps).tick()).resolves.toBeUndefined()

    const b = world()
    vi.mocked(b.deps.locks!.request).mockRejectedValue(new Error('boom'))
    await expect(createRevisitAuto(b.deps).tick()).resolves.toBeUndefined()
    expect(b.lane.enterScreen(vi.fn())).toBe(true)

    const c = world()
    c.run.mockRejectedValue(new Error('boom'))
    await expect(createRevisitAuto(c.deps).tick()).resolves.toBeUndefined()
    expect(c.lane.enterScreen(vi.fn())).toBe(true)
  })

  it('AC-9710.6: 멈춘 뒤에는 새 차례가 아무것도 하지 않는다', async () => {
    const w = world()
    const auto = createRevisitAuto(w.deps)
    auto.stop()
    await auto.tick()
    expect(w.deps.loadPlan).not.toHaveBeenCalled()
    expect(w.run).not.toHaveBeenCalled()
  })

  it('AC-9710.6: 계획을 읽는 동안 멈추면 통로 차례를 잡지 않는다', async () => {
    let release: (p: RevisitPlan) => void = () => {}
    const w = world()
    vi.mocked(w.deps.loadPlan).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve
        }),
    )
    const auto = createRevisitAuto(w.deps)
    const ticking = auto.tick()
    auto.stop()
    release(plan())
    await ticking
    expect(w.deps.enterBackground).not.toHaveBeenCalled()
    expect(w.deps.open).not.toHaveBeenCalled()
  })

  it('AC-9710.6: 넣는 중에 멈추면(앱 틀을 떠남) 연 통로를 닫고 Worker를 끝내며 차례를 바로 놓고, 그 뒤로는 서버에 보고하지 않는다', async () => {
    // 진짜 넣기 차례: 잡은 뒤 Worker가 'stored'에 답하지 않고 멈춰 있다
    const w = world({ real: true, answers: {} })
    const auto = createRevisitAuto(w.deps)
    const ticking = auto.tick()
    await vi.waitFor(() => expect(w.opened[0]?.worker.posted.map((m) => m.type)).toEqual(['stored']))
    expect(w.deps.claim).toHaveBeenCalledTimes(1)
    auto.stop()
    expect(w.opened[0].bridge.close).toHaveBeenCalled()
    expect(w.opened[0].worker.terminate).toHaveBeenCalled()
    expect(w.lane.enterScreen(vi.fn())).toBe(true)
    await ticking
    expect(w.reports).toEqual([])
    expect(w.deps.claim).toHaveBeenCalledTimes(1)
  })

  it('AC-9710.6: 멈춘 뒤 넣기 차례가 잡기를 부르면 서버에 가지 않는다(null)', async () => {
    let auto: ReturnType<typeof createRevisitAuto> | null = null
    const w = world({
      during: async (d) => {
        auto!.stop()
        expect(await d.claim({ kind: 'open', from: null, to: null, pcTag: PC, manual: false })).toBeNull()
      },
    })
    auto = createRevisitAuto(w.deps)
    await auto.tick()
    expect(w.claims).toEqual([])
  })
})

describe('저절로 넣기 깨기: 15초 뒤 · 30초마다 (AC-9710.1)', () => {
  it(`AC-9710.1: 시작 뒤 ${START_DELAY_MS / 1000}초에 처음 깨고 그 뒤 ${TICK_MS / 1000}초마다 깨며, 멈추면 더 깨지 않는다`, async () => {
    vi.useFakeTimers({ now: MORNING })
    const w = world({ plan: null })
    const stop = startRevisitAuto(w.deps)
    await vi.advanceTimersByTimeAsync(START_DELAY_MS - 1)
    expect(w.deps.loadPlan).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(w.deps.loadPlan).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(TICK_MS)
    expect(w.deps.loadPlan).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(TICK_MS)
    expect(w.deps.loadPlan).toHaveBeenCalledTimes(3)
    stop()
    await vi.advanceTimersByTimeAsync(TICK_MS * 3)
    expect(w.deps.loadPlan).toHaveBeenCalledTimes(3)
  })

  it('AC-9710.1: 앞 차례가 끝나지 않았으면(넣는 중) 다음 깨기는 건너뛴다(겹치지 않음)', async () => {
    vi.useFakeTimers({ now: MORNING })
    const w = world()
    vi.mocked(w.deps.loadPlan).mockImplementationOnce(() => new Promise(() => {}))
    const stop = startRevisitAuto(w.deps)
    await vi.advanceTimersByTimeAsync(START_DELAY_MS + TICK_MS * 3)
    expect(w.deps.loadPlan).toHaveBeenCalledTimes(1)
    stop()
  })
})

describe('처방 묶음 → 꼬리표 판정 묶음', () => {
  it('AC-9710.3: 통계 처방 묶음에서 저장된 묶음(id 있음)의 id · 이름 · 코드만 새로 만든다', () => {
    const rows: StatsRxGroup[] = [
      { id: 'g-1', name: '충격파', codes: ['MM100', 'MM101'], sortOrder: 0, out: ['X1'], cond: [{ code: 'MM100', unless: ['Y'] }] },
      { id: null, name: '저장 전', codes: ['Z9'], sortOrder: 1 },
    ]
    const groups = revisitGroupsOf(rows)
    expect(groups).toEqual([{ id: 'g-1', name: '충격파', codes: ['MM100', 'MM101'] }])
    expect(groups[0].codes).not.toBe(rows[0].codes)
  })
})
