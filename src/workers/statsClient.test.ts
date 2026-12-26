import { afterEach, describe, expect, it, vi } from 'vitest'
import type { InjWeekView, StatsInjWeekRequest } from '@/types/injWeek'
import type {
  BitSectionsView,
  DoctorLines,
  PatientMix,
  RxSplitView,
  StatsLoaded,
  StatsLoadRequest,
  StatsSectionsRequest,
  StatsSplitRequest,
  StatsWorkerMessage,
} from '@/types/stats'
import { MAX_BYTES } from '@/lib/parsers/common'
import type { UisMergeReply } from '@/types/uisMerge'
import { AnalyzeError } from './runAnalysis'
import { UIS_MAX_FILES, UIS_TIMEOUT_MS, UIS_TIMEOUT_PER_FILE_MS } from './runUisarang'
import {
  createStatsWorker,
  requestBoard,
  requestInjWeek,
  requestLoad,
  requestSections,
  requestSplit,
  requestUisHapbon,
  requestUisMerge,
  STATS_TIMEOUT_MS,
  UIS_HAPBON_TIMEOUT_MS,
  toBoardAppts,
  type WorkerLike,
} from './statsClient'

const REQ = { streamId: 'stream-1', from: '2026-09-01', to: '2026-11-01', today: '2026-11-01', closeToday: true }
const VIEW: StatsLoaded = {
  range: { from: REQ.from, to: REQ.to },
  covered: { from: REQ.from, to: REQ.to },
  quality: 'valid',
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  months: [],
  days: [],
  report: { daily: [], monthly: [] },
}

// 진짜 Worker 대신. 받은 것을 적어 두고, 시험이 reply로 답을 흘려보낸다
function fakeWorker() {
  const sent: unknown[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null as ((event: Event) => void) | null,
    onmessageerror: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn((message: unknown) => {
      sent.push(message)
    }),
    terminate: vi.fn(),
  }
  return {
    worker,
    sent,
    like: worker as unknown as WorkerLike,
    reply: (data: StatsWorkerMessage) => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>),
  }
}

async function failureOf(promise: Promise<unknown>): Promise<AnalyzeError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(AnalyzeError)
  return error as AnalyzeError
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('AC-505.7 statsClient — 가짜 Worker', () => {
  it('Worker에는 기간·오늘·오늘 진료 끝·통로 요청 id만 간다(다른 칸을 넘겨도)', () => {
    const fake = fakeWorker()
    const req = { ...REQ, rows: [['가짜']], hospitalName: '가짜의원' }
    void requestLoad(fake.like, req)
    expect(fake.sent).toEqual([
      { type: 'load', streamId: REQ.streamId, from: REQ.from, to: REQ.to, today: REQ.today, closeToday: REQ.closeToday, groups: [] },
    ])
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-21803.1: course를 주면 시작한 날을 셀 기간의 from · to만 새로 만들어 싣고, 없으면 열쇠가 없다', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, keep: false, course: { from: '2025-10-01', to: '2026-09-30', name: '가짜' } as { from: string; to: string } })
    expect(fake.sent).toEqual([
      { type: 'load', streamId: REQ.streamId, from: REQ.from, to: REQ.to, today: REQ.today, closeToday: REQ.closeToday, groups: [], keep: false, course: { from: '2025-10-01', to: '2026-09-30' } },
    ])
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-21902.8: year를 주면 스물네 달과 몇 번째 조각인지만 새로 만들어 싣고, 없으면 열쇠가 없다', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, keep: false, year: { from: '2024-12', to: '2026-11', part: 2, name: '가짜' } as { from: string; to: string; part: number } })
    expect(fake.sent).toEqual([
      { type: 'load', streamId: REQ.streamId, from: REQ.from, to: REQ.to, today: REQ.today, closeToday: REQ.closeToday, groups: [], keep: false, year: { from: '2024-12', to: '2026-11', part: 2 } },
    ])
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('loaded → 받은 모양으로 resolve. Worker는 끝내지 않는다(메모리가 Worker에 남는다)', async () => {
    const fake = fakeWorker()
    const running = requestLoad(fake.like, REQ)
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
    await expect(running).resolves.toEqual(VIEW)
    expect(fake.worker.terminate).not.toHaveBeenCalled()
    expect(fake.worker.onmessage).toBeNull() // 끝나면 듣기를 뗀다
  })

  it('정해 둔 시간은 120초다: 그 전에는 기다리고, 넘으면 E-ANALYZE-TIMEOUT', async () => {
    vi.useFakeTimers()
    expect(STATS_TIMEOUT_MS).toBe(120_000)
    const fake = fakeWorker()
    const failure = failureOf(requestLoad(fake.like, REQ))
    let settled = false
    void failure.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(STATS_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')
    expect(fake.worker.onmessage).toBeNull()
  })

  it('timeoutMs를 받는다', async () => {
    vi.useFakeTimers()
    const failure = failureOf(requestLoad(fakeWorker().like, REQ, { timeoutMs: 50 }))
    await vi.advanceTimersByTimeAsync(50)
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')
  })

  it('시간이 지나 포기한 앞 일의 늦은 답을 다음 일의 답으로 받지 않는다', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    const first = failureOf(requestLoad(fake.like, REQ, { timeoutMs: 50 }))
    await vi.advanceTimersByTimeAsync(50)
    await first

    const next = requestLoad(fake.like, { ...REQ, streamId: 'stream-2' })
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: { ...VIEW, quality: 'incomplete' } })
    fake.reply({ type: 'failed', streamId: REQ.streamId, code: 'E-BRIDGE-BAD-REPLY' })
    fake.reply({ type: 'loaded', streamId: 'stream-2', view: VIEW })
    await expect(next).resolves.toEqual(VIEW)
  })

  it.each([
    ['E-BRIDGE-BAD-REPLY', 'E-BRIDGE-BAD-REPLY'],
    ['E-ANALYZE-FAILED', 'E-ANALYZE-FAILED'],
    ['E-STATS-TOO-BIG', 'E-STATS-TOO-BIG'],
  ])('failed %s → 그 번호로 reject', async (code, expected) => {
    const fake = fakeWorker()
    const failure = failureOf(requestLoad(fake.like, REQ))
    fake.reply({ type: 'failed', streamId: REQ.streamId, code })
    expect((await failure).code).toBe(expected)
  })

  it('failed의 번호가 표에 없으면 옮기지 않고 E-ANALYZE-FAILED', async () => {
    const fake = fakeWorker()
    const failure = failureOf(requestLoad(fake.like, REQ))
    const leak = `차트 ${'9'}${'00001'}`
    fake.reply({ type: 'failed', streamId: REQ.streamId, code: leak })
    const error = await failure
    expect(error.code).toBe('E-ANALYZE-FAILED')
    expect(error.message).not.toContain(leak)
  })

  it('Worker 오류(스크립트·잡히지 않은 예외) → E-ANALYZE-FAILED, 내용이 콘솔에 찍히지 않게 막고 옮기지 않는다', async () => {
    const fake = fakeWorker()
    const failure = failureOf(requestLoad(fake.like, REQ))
    const preventDefault = vi.fn()
    fake.worker.onerror?.({ preventDefault, message: `차트 ${'9'}${'00001'}` } as unknown as Event)
    const error = await failure
    expect(error.code).toBe('E-ANALYZE-FAILED')
    expect(error.message).toBe('E-ANALYZE-FAILED')
    expect(preventDefault).toHaveBeenCalled()
  })

  it('답을 못 푼 경우(messageerror) → E-ANALYZE-FAILED', async () => {
    const fake = fakeWorker()
    const failure = failureOf(requestLoad(fake.like, REQ))
    fake.worker.onmessageerror?.({} as MessageEvent)
    expect((await failure).code).toBe('E-ANALYZE-FAILED')
  })

  it('보내기가 실패해도 예외 내용 없이 E-ANALYZE-FAILED, 시간 재기도 멈춘다', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    fake.worker.postMessage.mockImplementation(() => {
      throw new Error(`차트 ${'9'}${'00001'}`)
    })
    const error = await failureOf(requestLoad(fake.like, REQ))
    expect(error.code).toBe('E-ANALYZE-FAILED')
    expect(error.message).toBe('E-ANALYZE-FAILED')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('createStatsWorker: stats.worker.ts를 모듈 Worker로 만든다', () => {
    const made: { url: unknown; options: unknown }[] = []
    vi.stubGlobal(
      'Worker',
      class {
        constructor(url: unknown, options: unknown) {
          made.push({ url, options })
        }
      },
    )
    createStatsWorker()
    expect(made).toHaveLength(1)
    expect(String(made[0].url)).toMatch(/\/stats\.worker\.ts$/)
    expect(made[0].options).toEqual({ type: 'module' })
  })
})

describe('AC-1205.4·AC-1213.3 requestLoad — 묶음은 열쇠와 코드만 간다', () => {
  // 가짜 묶음 열쇠·코드. 이름·차례는 화면에만 있는 칸이다
  const GROUPS = [
    { id: 't00000000000000a1', codes: ['MM042', 'mm043'], name: '가짜 물리치료', sortOrder: 0 },
    { id: 't00000000000000b2', codes: ['B4001'], name: '가짜 검사', sortOrder: 1 },
  ]
  const loadIn = (fake: ReturnType<typeof fakeWorker>) => fake.sent.find((message) => (message as { type?: string }).type === 'load') as Record<string, unknown>

  it('AC-1205.4: 묶음을 주면 load 메시지에 groups 배열 [{ id, codes }]이 있고 이름 등 다른 칸은 없다', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, groups: GROUPS })
    expect(fake.sent).toEqual([
      {
        type: 'load',
        streamId: REQ.streamId,
        from: REQ.from,
        to: REQ.to,
        today: REQ.today,
        closeToday: REQ.closeToday,
        groups: [
          { id: 't00000000000000a1', codes: ['MM042', 'mm043'] },
          { id: 't00000000000000b2', codes: ['B4001'] },
        ],
      },
    ])
    const groups = loadIn(fake).groups as { id: string; codes: string[] }[]
    for (const group of groups) expect(Object.keys(group).sort()).toEqual(['codes', 'id'])
    expect(JSON.stringify(fake.sent)).not.toContain('가짜 물리치료')
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-1205.4: 묶음과 코드 목록은 새로 만든다(넘긴 배열을 그대로 보내지 않는다)', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, groups: GROUPS })
    const groups = loadIn(fake).groups as { id: string; codes: string[] }[]
    expect(groups).not.toBe(GROUPS)
    expect(groups[0]).not.toBe(GROUPS[0])
    expect(groups[0].codes).not.toBe(GROUPS[0].codes)
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-1205.4: 묶음을 주지 않으면 groups: []를 보낸다(늘 배열)', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, REQ)
    expect(loadIn(fake).groups).toEqual([])
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })
})

describe('AC-3705.1 requestLoad — 빼는 처방·조건도 묶음 항목에 실려 간다', () => {
  // 가짜 묶음 열쇠·코드(spec group-exclude). 이름·차례·조건 메모는 화면에만 있는 칸이다
  const PT = 't00000000000000c3'
  const COND = 't00000000000000d4'
  const PLAIN = 't00000000000000e5'
  const GROUPS = [
    { id: PT, codes: ['MM010', 'MM015'], out: ['ESWT7', 'eswt1'], name: '가짜 기본 PT', sortOrder: 0 },
    { id: COND, codes: ['MM010', 'MM080'], cond: [{ code: 'MM080', unless: ['MM020', 'TENS'], note: '가짜 메모' }], name: '가짜 조건 묶음', sortOrder: 1 },
    { id: PLAIN, codes: ['B4001'], out: [], cond: [], name: '가짜 검사', sortOrder: 2 },
  ]
  const groupsIn = (fake: ReturnType<typeof fakeWorker>) => (fake.sent[0] as StatsLoadRequest).groups ?? []

  it('AC-3705.1: 빼는 처방·조건이 있는 묶음은 { id, codes }와 함께 out·cond({ code, unless }만)가 가고, 빈 out·cond 묶음은 { id, codes }뿐이다', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, groups: GROUPS })
    expect(groupsIn(fake)).toStrictEqual([
      { id: PT, codes: ['MM010', 'MM015'], out: ['ESWT7', 'eswt1'] },
      { id: COND, codes: ['MM010', 'MM080'], cond: [{ code: 'MM080', unless: ['MM020', 'TENS'] }] },
      { id: PLAIN, codes: ['B4001'] },
    ])
    expect(groupsIn(fake).map((group) => Object.keys(group))).toEqual([['id', 'codes', 'out'], ['id', 'codes', 'cond'], ['id', 'codes']])
    expect(JSON.stringify(fake.sent)).not.toMatch(/가짜 기본 PT|가짜 조건 묶음|가짜 검사|가짜 메모|sortOrder|name|note/)
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-3705.1: out·cond와 조건의 unless도 새로 만든다(넘긴 배열을 그대로 보내지 않는다)', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, groups: GROUPS })
    const [pt, cond] = groupsIn(fake)
    expect(pt.out).not.toBe(GROUPS[0].out)
    expect(cond.cond).not.toBe(GROUPS[1].cond)
    expect(cond.cond?.[0]).not.toBe(GROUPS[1].cond?.[0])
    expect(cond.cond?.[0].unless).not.toBe(GROUPS[1].cond?.[0].unless)
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-3705.1: 빼는 처방·조건이 없는 묶음만 주면 메시지는 지금 모양과 글자까지 같다', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, groups: [{ id: PLAIN, codes: ['B4001'] }] })
    expect(JSON.stringify(groupsIn(fake))).toBe(`[{"id":"${PLAIN}","codes":["B4001"]}]`)
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })
})

describe('AC-3304.2 requestLoad — keep: false만 메시지에 싣는다', () => {
  const NOW = { type: 'load', streamId: REQ.streamId, from: REQ.from, to: REQ.to, today: REQ.today, closeToday: REQ.closeToday, groups: [] }

  it('AC-3304.2: keep: false를 주면 load 메시지에 keep: false가 있다', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, keep: false })
    expect(fake.sent).toEqual([{ ...NOW, keep: false }])
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it.each([
    ['keep: true', { keep: true }],
    ['keep 없음', {}],
  ])('AC-3304.2: %s이면 keep 칸이 없다(지금 메시지 모양 그대로)', (_name, over) => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, ...over })
    expect(fake.sent).toEqual([NOW])
    expect('keep' in (fake.sent[0] as Record<string, unknown>)).toBe(false)
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })
})

const RANGE = { from: '2026-10-01', to: '2026-10-31' }
const SPLIT_VIEW: RxSplitView = {
  kind: 'split',
  split: {
    from: RANGE.from,
    to: RANGE.to,
    visits: 2,
    patients: 2,
    newPatients: 1,
    returning: 1,
    invalidCodes: 0,
    lines: [{ code: 'MM042', label: '표층열치료', newPatients: 1, returning: 1, total: 2 }],
  },
  days: [],
  text: '가짜 글',
  headline: '가짜 머리',
}

// requestSplit이 정한 번호. 답은 이 번호로 돌아와야 받는다
const splitIdOf = (fake: ReturnType<typeof fakeWorker>, index = fake.sent.length - 1) => (fake.sent[index] as StatsSplitRequest).streamId

describe('AC-509.4 requestSplit — 가짜 Worker', () => {
  it('Worker에는 기간과 일 번호만 간다(다른 칸을 넘겨도)', () => {
    const fake = fakeWorker()
    void requestSplit(fake.like, { ...RANGE, rows: [['가짜']], hospitalName: '가짜의원' } as typeof RANGE)
    const streamId = splitIdOf(fake)
    expect(streamId).not.toBe('')
    expect(fake.sent).toEqual([{ type: 'split', streamId, ...RANGE }])
    fake.reply({ type: 'split-result', streamId, view: { kind: 'none' } })
  })

  it('부를 때마다 번호가 다르다', () => {
    const fake = fakeWorker()
    void requestSplit(fake.like, RANGE)
    void requestSplit(fake.like, RANGE)
    expect(splitIdOf(fake, 0)).not.toBe(splitIdOf(fake, 1))
    fake.reply({ type: 'split-result', streamId: splitIdOf(fake, 0), view: { kind: 'none' } })
    fake.reply({ type: 'split-result', streamId: splitIdOf(fake, 1), view: { kind: 'none' } })
  })

  it.each([
    ['결과', SPLIT_VIEW],
    ['none', { kind: 'none' } as RxSplitView],
  ])('split-result(%s) → 받은 모양으로 resolve, 듣기를 떼고 Worker는 끝내지 않는다', async (_name, view) => {
    const fake = fakeWorker()
    const running = requestSplit(fake.like, RANGE)
    fake.reply({ type: 'split-result', streamId: splitIdOf(fake), view })
    await expect(running).resolves.toEqual(view)
    expect(fake.worker.terminate).not.toHaveBeenCalled()
    expect(fake.worker.onmessage).toBeNull()
    expect(fake.worker.onerror).toBeNull()
    expect(fake.worker.onmessageerror).toBeNull()
  })

  it('정해 둔 시간은 120초다: 그 전에는 기다리고, 넘으면 E-ANALYZE-TIMEOUT', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    const failure = failureOf(requestSplit(fake.like, RANGE))
    let settled = false
    void failure.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(STATS_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')
    expect(fake.worker.onmessage).toBeNull()
  })

  it('timeoutMs를 받는다', async () => {
    vi.useFakeTimers()
    const failure = failureOf(requestSplit(fakeWorker().like, RANGE, { timeoutMs: 50 }))
    await vi.advanceTimersByTimeAsync(50)
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')
  })

  it('failed의 번호를 그대로 reject, 표에 없는 글자는 옮기지 않고 E-ANALYZE-FAILED', async () => {
    const fake = fakeWorker()
    const known = failureOf(requestSplit(fake.like, RANGE))
    fake.reply({ type: 'failed', streamId: splitIdOf(fake), code: 'E-BRIDGE-BAD-REPLY' })
    expect((await known).code).toBe('E-BRIDGE-BAD-REPLY')

    const leak = `차트 ${'9'}${'00001'}`
    const unknown = failureOf(requestSplit(fake.like, RANGE))
    fake.reply({ type: 'failed', streamId: splitIdOf(fake), code: leak })
    const error = await unknown
    expect(error.code).toBe('E-ANALYZE-FAILED')
    expect(error.message).not.toContain(leak)
  })

  it('Worker 오류·못 푼 답·보내기 실패 → E-ANALYZE-FAILED, 내용을 옮기지 않는다', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    const crashed = failureOf(requestSplit(fake.like, RANGE))
    const preventDefault = vi.fn()
    fake.worker.onerror?.({ preventDefault, message: `차트 ${'9'}${'00001'}` } as unknown as Event)
    expect((await crashed).message).toBe('E-ANALYZE-FAILED')
    expect(preventDefault).toHaveBeenCalled()

    const garbled = failureOf(requestSplit(fake.like, RANGE))
    fake.worker.onmessageerror?.({} as MessageEvent)
    expect((await garbled).code).toBe('E-ANALYZE-FAILED')

    fake.worker.postMessage.mockImplementation(() => {
      throw new Error(`차트 ${'9'}${'00001'}`)
    })
    const error = await failureOf(requestSplit(fake.like, RANGE))
    expect(error.message).toBe('E-ANALYZE-FAILED')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('시간이 지나 포기한 앞 일의 늦은 답을 다음 일의 답으로 받지 않는다', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    const first = failureOf(requestSplit(fake.like, RANGE, { timeoutMs: 50 }))
    const firstId = splitIdOf(fake)
    await vi.advanceTimersByTimeAsync(50)
    await first

    const next = requestSplit(fake.like, RANGE)
    fake.reply({ type: 'split-result', streamId: firstId, view: { kind: 'none' } })
    fake.reply({ type: 'failed', streamId: firstId, code: 'E-BRIDGE-BAD-REPLY' })
    fake.reply({ type: 'split-result', streamId: splitIdOf(fake), view: SPLIT_VIEW })
    await expect(next).resolves.toEqual(SPLIT_VIEW)
  })

  // 한 Worker를 불러오기와 기간 바꿈이 같이 쓴다. 듣는 자리가 하나라 겹치면 먼저 부른 일의 답이 사라지면 안 된다
  it('기간을 빨리 두 번 바꿔도 둘 다 제 답을 받는다', async () => {
    const fake = fakeWorker()
    const first = requestSplit(fake.like, RANGE)
    const firstId = splitIdOf(fake)
    const second = requestSplit(fake.like, RANGE)
    fake.reply({ type: 'split-result', streamId: firstId, view: { kind: 'none' } })
    fake.reply({ type: 'split-result', streamId: splitIdOf(fake), view: SPLIT_VIEW })
    await expect(first).resolves.toEqual({ kind: 'none' })
    await expect(second).resolves.toEqual(SPLIT_VIEW)
    expect(fake.worker.onmessage).toBeNull()
  })

  it('불러오는 동안 기간을 바꿔도 불러오기 답을 잃지 않는다', async () => {
    const fake = fakeWorker()
    const loading = requestLoad(fake.like, REQ)
    const splitting = requestSplit(fake.like, RANGE)
    fake.reply({ type: 'split-result', streamId: splitIdOf(fake), view: { kind: 'none' } })
    await expect(splitting).resolves.toEqual({ kind: 'none' })
    expect(fake.worker.onmessage).not.toBeNull()
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
    await expect(loading).resolves.toEqual(VIEW)
    expect(fake.worker.onmessage).toBeNull()
  })

  it('앞 일이 시간 초과로 끝나도 도는 일의 듣기를 떼지 않는다', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    const stale = failureOf(requestSplit(fake.like, RANGE, { timeoutMs: 50 }))
    const running = requestLoad(fake.like, REQ)
    await vi.advanceTimersByTimeAsync(50)
    expect((await stale).code).toBe('E-ANALYZE-TIMEOUT')
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
    await expect(running).resolves.toEqual(VIEW)
  })

  it('Worker 오류는 도는 일 모두를 끝낸다', async () => {
    const fake = fakeWorker()
    const loading = failureOf(requestLoad(fake.like, REQ))
    const splitting = failureOf(requestSplit(fake.like, RANGE))
    fake.worker.onerror?.({ preventDefault: vi.fn() } as unknown as Event)
    expect((await loading).code).toBe('E-ANALYZE-FAILED')
    expect((await splitting).code).toBe('E-ANALYZE-FAILED')
    expect(fake.worker.onmessage).toBeNull()
  })
})

// ── 비트 전용 세 칸(stats-bit-sections) ──
const PREVIOUS = { from: '2026-09-01', to: '2026-09-30' }
const EMPTY_MIX: PatientMix = { total: { people: 0, visits: 0 }, compared: false, age: [], insurance: [], city: [], town: [] }
const SECTIONS_VIEW: BitSectionsView = {
  kind: 'ready',
  mix: { all: EMPTY_MIX, new: { ...EMPTY_MIX, compared: true } },
  hours: { hours: [8, 9], rows: [], unknown: 0, peak: null },
  doctors: { kind: 'single' },
}

// requestSections가 정한 번호. 답은 이 번호로 돌아와야 받는다
const sectionsIdOf = (fake: ReturnType<typeof fakeWorker>, index = fake.sent.length - 1) => (fake.sent[index] as StatsSectionsRequest).streamId

describe('AC-2702.3 requestSections — 가짜 Worker', () => {
  it('AC-4906.3: Block·물리치료 묶음을 주면 sunap에 열쇠·코드(빼는 처방·조건)만 새로 만들어 싣고, 주지 않거나 null이면 sunap 열쇠가 없다', () => {
    const fake = fakeWorker()
    const block = { id: 't00000000000000a1', codes: ['MM042'], out: ['ZZ999'], cond: [{ code: 'MM042', unless: ['B4001'] }], name: '가짜 묶음', sortOrder: 3 }
    const pt = { id: 't00000000000000a2', codes: ['B4001'], out: [], cond: [] }
    void requestSections(fake.like, { ...RANGE, previous: PREVIOUS, sunap: { block, pt } })
    void requestSections(fake.like, { ...RANGE, sunap: null })
    void requestSections(fake.like, RANGE)
    expect(fake.sent).toEqual([
      {
        type: 'sections',
        streamId: sectionsIdOf(fake, 0),
        ...RANGE,
        previous: PREVIOUS,
        sunap: { block: { id: block.id, codes: ['MM042'], out: ['ZZ999'], cond: [{ code: 'MM042', unless: ['B4001'] }] }, pt: { id: pt.id, codes: ['B4001'] } },
      },
      { type: 'sections', streamId: sectionsIdOf(fake, 1), ...RANGE, previous: null },
      { type: 'sections', streamId: sectionsIdOf(fake, 2), ...RANGE, previous: null },
    ])
    const sent = fake.sent[0] as StatsSectionsRequest
    expect(sent.sunap?.block.codes).not.toBe(block.codes)
    expect(JSON.stringify(fake.sent)).not.toContain('가짜 묶음')
  })

  it('AC-2702.3: Worker에는 기간·견줄 기간(from·to만)·일 번호만 간다(다른 칸을 넘겨도)', () => {
    const fake = fakeWorker()
    const previous = { ...PREVIOUS, name: '지난 30일', why: '지난 30일', label: '9월 1일 ~ 9월 30일' }
    void requestSections(fake.like, { ...RANGE, previous, rows: [['가짜']], hospitalName: '가짜의원' } as typeof RANGE)
    const streamId = sectionsIdOf(fake)
    expect(streamId).not.toBe('')
    expect(fake.sent).toEqual([{ type: 'sections', streamId, ...RANGE, previous: PREVIOUS }])
    fake.reply({ type: 'sections-result', streamId, view: { kind: 'none' } })
  })

  it('AC-2702.3: 견줄 기간을 주지 않거나 null이면 previous: null을 보낸다(늘 있는 칸)', () => {
    const fake = fakeWorker()
    void requestSections(fake.like, RANGE)
    void requestSections(fake.like, { ...RANGE, previous: null })
    expect(fake.sent).toEqual([
      { type: 'sections', streamId: sectionsIdOf(fake, 0), ...RANGE, previous: null },
      { type: 'sections', streamId: sectionsIdOf(fake, 1), ...RANGE, previous: null },
    ])
  })

  it('AC-2702.3: 부를 때마다 번호가 다르고 처방별(split) 번호와도 겹치지 않는다', () => {
    const fake = fakeWorker()
    void requestSections(fake.like, RANGE)
    void requestSplit(fake.like, RANGE)
    void requestSections(fake.like, RANGE)
    const ids = fake.sent.map((message) => (message as { streamId: string }).streamId)
    expect(new Set(ids).size).toBe(3)
  })

  it.each([
    ['ready', SECTIONS_VIEW],
    ['none', { kind: 'none' } as BitSectionsView],
    ['old-helper', { kind: 'old-helper' } as BitSectionsView],
  ])('AC-2702.3: sections-result(%s) → 받은 모양으로 resolve, 듣기를 떼고 Worker는 끝내지 않는다', async (_name, view) => {
    const fake = fakeWorker()
    const running = requestSections(fake.like, { ...RANGE, previous: PREVIOUS })
    fake.reply({ type: 'sections-result', streamId: sectionsIdOf(fake), view })
    await expect(running).resolves.toEqual(view)
    expect(fake.worker.terminate).not.toHaveBeenCalled()
    expect(fake.worker.onmessage).toBeNull()
    expect(fake.worker.onerror).toBeNull()
    expect(fake.worker.onmessageerror).toBeNull()
  })

  it('AC-2702.3: 같은 번호라도 다른 종류의 답(split-result)은 세 칸 답으로 받지 않는다', async () => {
    const fake = fakeWorker()
    const running = requestSections(fake.like, RANGE)
    const streamId = sectionsIdOf(fake)
    fake.reply({ type: 'split-result', streamId, view: { kind: 'none' } })
    expect(fake.worker.onmessage).not.toBeNull()
    fake.reply({ type: 'sections-result', streamId, view: SECTIONS_VIEW })
    await expect(running).resolves.toEqual(SECTIONS_VIEW)
  })

  it('AC-2702.3: 정해 둔 시간은 120초다. timeoutMs도 받는다', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    const failure = failureOf(requestSections(fake.like, RANGE))
    let settled = false
    void failure.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(STATS_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')

    const short = failureOf(requestSections(fakeWorker().like, RANGE, { timeoutMs: 50 }))
    await vi.advanceTimersByTimeAsync(50)
    expect((await short).code).toBe('E-ANALYZE-TIMEOUT')
  })

  it('AC-2702.4: failed의 번호를 그대로 reject, 표에 없는 글자는 옮기지 않고 E-ANALYZE-FAILED', async () => {
    const fake = fakeWorker()
    const known = failureOf(requestSections(fake.like, RANGE))
    fake.reply({ type: 'failed', streamId: sectionsIdOf(fake), code: 'E-ANALYZE-FAILED' })
    expect((await known).code).toBe('E-ANALYZE-FAILED')

    const leak = `차트 ${'9'}${'00001'}`
    const unknown = failureOf(requestSections(fake.like, RANGE))
    fake.reply({ type: 'failed', streamId: sectionsIdOf(fake), code: leak })
    const error = await unknown
    expect(error.code).toBe('E-ANALYZE-FAILED')
    expect(error.message).not.toContain(leak)
  })

  it('AC-2702.3: 불러오기·처방별·세 칸을 함께 물어도 저마다 제 답을 받는다', async () => {
    const fake = fakeWorker()
    const loading = requestLoad(fake.like, REQ)
    const splitting = requestSplit(fake.like, RANGE)
    const splitId = splitIdOf(fake)
    const sectioning = requestSections(fake.like, RANGE)
    fake.reply({ type: 'sections-result', streamId: sectionsIdOf(fake), view: SECTIONS_VIEW })
    fake.reply({ type: 'split-result', streamId: splitId, view: SPLIT_VIEW })
    await expect(sectioning).resolves.toEqual(SECTIONS_VIEW)
    await expect(splitting).resolves.toEqual(SPLIT_VIEW)
    expect(fake.worker.onmessage).not.toBeNull()
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
    await expect(loading).resolves.toEqual(VIEW)
    expect(fake.worker.onmessage).toBeNull()
  })

  it('AC-2702.4: Worker 오류·보내기 실패 → E-ANALYZE-FAILED, 내용을 옮기지 않는다', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    const crashed = failureOf(requestSections(fake.like, RANGE))
    fake.worker.onerror?.({ preventDefault: vi.fn(), message: `차트 ${'9'}${'00001'}` } as unknown as Event)
    expect((await crashed).message).toBe('E-ANALYZE-FAILED')

    fake.worker.postMessage.mockImplementation(() => {
      throw new Error(`차트 ${'9'}${'00001'}`)
    })
    const error = await failureOf(requestSections(fake.like, RANGE))
    expect(error.message).toBe('E-ANALYZE-FAILED')
    expect(vi.getTimerCount()).toBe(0)
  })
})

// 통계 합계 저장(admin-view REQ-8018 AC-8018.4): 불러오기에도 수납일지 Block·물리치료 묶음 정의를 실어 Worker가 날 줄마다 sunap을 센다
describe('AC-8018.4 requestLoad — Block·물리치료 묶음 정의는 열쇠·코드만 sunap으로 간다', () => {
  const NOW = { type: 'load', streamId: REQ.streamId, from: REQ.from, to: REQ.to, today: REQ.today, closeToday: REQ.closeToday, groups: [] }

  it('AC-8018.4: sunap을 주면 copyGroupDef로 열쇠·코드(빼는 처방·조건)만 새로 만들어 싣는다(이름·차례는 안 감)', () => {
    const fake = fakeWorker()
    const block = { id: 't00000000000000a1', codes: ['MM042'], out: ['ZZ999'], cond: [{ code: 'MM042', unless: ['B4001'] }], name: '가짜 묶음', sortOrder: 3 }
    const pt = { id: 't00000000000000a2', codes: ['B4001'], out: [], cond: [] }
    void requestLoad(fake.like, { ...REQ, sunap: { block, pt } })
    expect(fake.sent).toEqual([
      {
        ...NOW,
        sunap: { block: { id: block.id, codes: ['MM042'], out: ['ZZ999'], cond: [{ code: 'MM042', unless: ['B4001'] }] }, pt: { id: pt.id, codes: ['B4001'] } },
      },
    ])
    const sent = fake.sent[0] as StatsLoadRequest
    expect(sent.sunap?.block.codes).not.toBe(block.codes)
    expect(JSON.stringify(fake.sent)).not.toContain('가짜 묶음')
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it.each([
    ['sunap: null', { sunap: null }],
    ['sunap 없음', {}],
  ])('AC-8018.4: %s이면 sunap 칸이 없다(지금 메시지 모양 그대로)', (_name, over) => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, ...over })
    expect(fake.sent).toEqual([NOW])
    expect('sunap' in (fake.sent[0] as Record<string, unknown>)).toBe(false)
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-8018.4: 묶음·keep과 함께 주어도 각 칸은 지금 규칙 그대로다', () => {
    const fake = fakeWorker()
    const groups = [{ id: 't00000000000000b1', codes: ['MM042'] }]
    const sunap = { block: { id: 't00000000000000a1', codes: ['MM042'] }, pt: { id: 't00000000000000a2', codes: ['B4001'] } }
    void requestLoad(fake.like, { ...REQ, groups, keep: false, sunap })
    expect(fake.sent).toEqual([{ ...NOW, groups, keep: false, sunap }])
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })
})

// '그 달 1회 신환' 셈 요청(rx-month-once AC-4301.4). 고른 처방 열쇠·코드·이름은 지어낸 값이다
describe('AC-4301.4 requestLoad — 고른 처방 묶음은 열쇠·코드만 monthOnce로 간다', () => {
  const NOW = { type: 'load', streamId: REQ.streamId, from: REQ.from, to: REQ.to, today: REQ.today, closeToday: REQ.closeToday, groups: [] }
  const PICKS = { key: 't0123456789abcdef', codes: ['B4001', 'MM042'] }

  it('AC-4301.4: picks가 있으면 monthOnce: { picks: { key, codes } }를 새로 만들어 싣는다(화면이 준 다른 열쇠는 안 감)', () => {
    const fake = fakeWorker()
    const picks = { ...PICKS, name: '가짜 고르기', sortOrder: 1 }
    const monthOnce = { picks, note: '가짜 메모' }
    void requestLoad(fake.like, { ...REQ, monthOnce })
    expect(fake.sent).toEqual([{ ...NOW, monthOnce: { picks: PICKS } }])
    const sent = fake.sent[0] as StatsLoadRequest
    expect(Object.keys(sent.monthOnce ?? {})).toEqual(['picks'])
    expect(Object.keys(sent.monthOnce?.picks ?? {}).sort()).toEqual(['codes', 'key'])
    expect(sent.monthOnce).not.toBe(monthOnce)
    expect(sent.monthOnce?.picks).not.toBe(picks)
    expect(sent.monthOnce?.picks?.codes).not.toBe(picks.codes)
    expect(JSON.stringify(fake.sent)).not.toContain('가짜')
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-4301.4: picks가 null이면 monthOnce: { picks: null }을 싣는다', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ, monthOnce: { picks: null } })
    expect(fake.sent).toEqual([{ ...NOW, monthOnce: { picks: null } }])
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-4301.4: monthOnce를 주지 않으면 메시지에 열쇠가 없다(지금 모양 그대로)', () => {
    const fake = fakeWorker()
    void requestLoad(fake.like, { ...REQ })
    expect(fake.sent).toEqual([NOW])
    expect('monthOnce' in (fake.sent[0] as Record<string, unknown>)).toBe(false)
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })

  it('AC-4301.4: 묶음·keep·sunap과 함께 주어도 각 칸은 지금 규칙 그대로다', () => {
    const fake = fakeWorker()
    const groups = [{ id: 't00000000000000b1', codes: ['MM042'] }]
    const sunap = { block: { id: 't00000000000000a1', codes: ['MM042'] }, pt: { id: 't00000000000000a2', codes: ['B4001'] } }
    void requestLoad(fake.like, { ...REQ, groups, keep: false, sunap, monthOnce: { picks: PICKS } })
    expect(fake.sent).toEqual([{ ...NOW, groups, keep: false, sunap, monthOnce: { picks: PICKS } }])
    fake.reply({ type: 'loaded', streamId: REQ.streamId, view: VIEW })
  })
})

// 원장님별 진료(room-rx AC-9903.2): 세 칸 보기 묻기에 병원이 만든 줄(신환 재방문 fresh · 총투여량 dose)을 이름·코드만 실어 보낸다.
// 줄 이름·코드·저장 id는 모두 지어낸 값이다
describe('AC-9903.2 requestSections — 만든 줄은 이름·코드만 lines로 간다', () => {
  const SAVED = {
    fresh: [{ id: 'u-fake-1', kind: 'fresh', name: '열치료 신환', codes: ['MM042'] }],
    dose: [
      { id: 'u-fake-2', kind: 'dose', name: '주사 양', codes: ['ZZ001', 'ZZ002'], lineOrder: 3 },
      { id: 'u-fake-3', kind: 'dose', name: 'ZZ003', codes: ['ZZ003'] },
    ],
    hospitalId: 'u-fake-hospital',
  }
  const CLEAN: DoctorLines = {
    fresh: [{ name: '열치료 신환', codes: ['MM042'] }],
    dose: [
      { name: '주사 양', codes: ['ZZ001', 'ZZ002'] },
      { name: 'ZZ003', codes: ['ZZ003'] },
    ],
  }

  it('AC-9903.2: 줄을 주면 { fresh, dose } 줄마다 이름·코드만 새로 만들어 싣는다(저장 id·종류·차례 등 다른 칸은 안 감)', () => {
    const fake = fakeWorker()
    void requestSections(fake.like, { ...RANGE, lines: SAVED as unknown as DoctorLines })
    expect(fake.sent).toEqual([{ type: 'sections', streamId: sectionsIdOf(fake), ...RANGE, previous: null, lines: CLEAN }])
    const sent = fake.sent[0] as StatsSectionsRequest
    expect(sent.lines?.fresh).not.toBe(SAVED.fresh)
    expect(sent.lines?.dose[0]).not.toBe(SAVED.dose[0])
    expect(sent.lines?.dose[0]?.codes).not.toBe(SAVED.dose[0]!.codes)
    expect(JSON.stringify(fake.sent)).not.toContain('u-fake')
  })

  it.each([
    ['lines: null', { lines: null }],
    ['lines 없음', {}],
  ])('AC-9903.2: %s이면 lines 칸이 없다(지금 메시지 모양 그대로, Worker가 빈 줄로 센다)', (_name, over) => {
    const fake = fakeWorker()
    void requestSections(fake.like, { ...RANGE, ...over })
    expect(fake.sent).toEqual([{ type: 'sections', streamId: sectionsIdOf(fake), ...RANGE, previous: null }])
    expect('lines' in (fake.sent[0] as Record<string, unknown>)).toBe(false)
  })

  it('AC-9903.2: 빈 줄도 그대로 싣는다', () => {
    const fake = fakeWorker()
    void requestSections(fake.like, { ...RANGE, lines: { fresh: [], dose: [] } })
    expect(fake.sent).toEqual([{ type: 'sections', streamId: sectionsIdOf(fake), ...RANGE, previous: null, lines: { fresh: [], dose: [] } }])
  })

  it('AC-9903.2: 견줄 기간·Block 묶음과 함께 주어도 각 칸은 지금 규칙 그대로다', () => {
    const fake = fakeWorker()
    const sunap = { block: { id: 't00000000000000a1', codes: ['MM042'] }, pt: { id: 't00000000000000a2', codes: ['B4001'] } }
    void requestSections(fake.like, { ...RANGE, previous: PREVIOUS, sunap, lines: CLEAN })
    expect(fake.sent).toEqual([{ type: 'sections', streamId: sectionsIdOf(fake), ...RANGE, previous: PREVIOUS, sunap, lines: CLEAN }])
  })
})

// 주차별 주사치료 현황(inj-week AC-8401.1): [보고] 탭 카드가 달 목록·묶음 열쇠로 묻는다. 묶음 열쇠·달은 모두 지어낸 값이다
describe('AC-8401.1 requestInjWeek — 가짜 Worker', () => {
  const GROUP = 't00000000000000e1'
  const INJ_VIEW: InjWeekView = { kind: 'ready', range: { from: '2026-09-01', to: '2026-11-01' }, available: ['2026-09', '2026-10'], pages: [] }
  const injIdOf = (fake: ReturnType<typeof fakeWorker>, index = fake.sent.length - 1) => (fake.sent[index] as StatsInjWeekRequest).streamId

  it('AC-8401.1: Worker에는 달 글자·묶음 열쇠·일 번호(inj-week-N)만 간다(다른 칸을 넘겨도). 달 목록은 새로 만든다', () => {
    const fake = fakeWorker()
    const months = ['2026-09', '2026-10']
    const asked = { months, group: GROUP, name: '가짜 묶음', codes: ['MM042'], hospitalName: '가짜의원' }
    void requestInjWeek(fake.like, asked)
    const streamId = injIdOf(fake)
    expect(streamId).toMatch(/^inj-week-\d+$/)
    expect(fake.sent).toEqual([{ type: 'inj-week', streamId, months: ['2026-09', '2026-10'], group: GROUP }])
    expect((fake.sent[0] as StatsInjWeekRequest).months).not.toBe(months)
    expect(JSON.stringify(fake.sent)).not.toContain('가짜')
    expect(JSON.stringify(fake.sent)).not.toContain('MM042')
  })

  it('AC-8401.1: 빈 달 목록도 그대로 싣는다(Worker가 기본 달로 센다)', () => {
    const fake = fakeWorker()
    void requestInjWeek(fake.like, { months: [], group: GROUP })
    expect(fake.sent).toEqual([{ type: 'inj-week', streamId: injIdOf(fake), months: [], group: GROUP }])
  })

  it('AC-8401.1: 부를 때마다 번호가 다르고 처방별·세 칸 번호와도 겹치지 않는다', () => {
    const fake = fakeWorker()
    void requestInjWeek(fake.like, { months: [], group: GROUP })
    void requestSections(fake.like, RANGE)
    void requestSplit(fake.like, RANGE)
    void requestInjWeek(fake.like, { months: [], group: GROUP })
    const ids = fake.sent.map((message) => (message as { streamId: string }).streamId)
    expect(new Set(ids).size).toBe(4)
  })

  it.each([
    ['ready', INJ_VIEW],
    ['none', { kind: 'none' } as InjWeekView],
    ['old-helper', { kind: 'old-helper' } as InjWeekView],
    ['no-group', { kind: 'no-group' } as InjWeekView],
  ])('AC-8401.1·AC-8401.8: inj-week-result(%s) → 받은 모양으로 resolve, 듣기를 떼고 Worker는 끝내지 않는다', async (_name, view) => {
    const fake = fakeWorker()
    const running = requestInjWeek(fake.like, { months: ['2026-10'], group: GROUP })
    fake.reply({ type: 'inj-week-result', streamId: injIdOf(fake), view })
    await expect(running).resolves.toEqual(view)
    expect(fake.worker.terminate).not.toHaveBeenCalled()
    expect(fake.worker.onmessage).toBeNull()
    expect(fake.worker.onerror).toBeNull()
    expect(fake.worker.onmessageerror).toBeNull()
  })

  it('AC-8401.1: 같은 번호라도 다른 종류의 답(sections-result)은 주차별 답으로 받지 않는다', async () => {
    const fake = fakeWorker()
    const running = requestInjWeek(fake.like, { months: [], group: GROUP })
    const streamId = injIdOf(fake)
    fake.reply({ type: 'sections-result', streamId, view: { kind: 'none' } })
    expect(fake.worker.onmessage).not.toBeNull()
    fake.reply({ type: 'inj-week-result', streamId, view: INJ_VIEW })
    await expect(running).resolves.toEqual(INJ_VIEW)
  })

  it('AC-8401.1: 정해 둔 시간은 120초다. timeoutMs도 받는다', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    const failure = failureOf(requestInjWeek(fake.like, { months: [], group: GROUP }))
    let settled = false
    void failure.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(STATS_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')

    const short = failureOf(requestInjWeek(fakeWorker().like, { months: [], group: GROUP }, { timeoutMs: 50 }))
    await vi.advanceTimersByTimeAsync(50)
    expect((await short).code).toBe('E-ANALYZE-TIMEOUT')
  })

  it('AC-8401.8: failed의 번호를 그대로 reject, 표에 없는 글자는 옮기지 않고 E-ANALYZE-FAILED', async () => {
    const fake = fakeWorker()
    const known = failureOf(requestInjWeek(fake.like, { months: [], group: GROUP }))
    fake.reply({ type: 'failed', streamId: injIdOf(fake), code: 'E-ANALYZE-FAILED' })
    expect((await known).code).toBe('E-ANALYZE-FAILED')

    const leak = `차트 ${'9'}${'00001'}`
    const unknown = failureOf(requestInjWeek(fake.like, { months: [], group: GROUP }))
    fake.reply({ type: 'failed', streamId: injIdOf(fake), code: leak })
    const error = await unknown
    expect(error.code).toBe('E-ANALYZE-FAILED')
    expect(error.message).not.toContain(leak)
  })
})

// 통계 카드 새 합계(spec stats-board AC-10007.1·AC-10024.1, design.md §4). Worker 'board' 일에는 기간·견줄 기간·오늘과
// 예약 탭 예약의 여섯 칸(차트·날·시행자·종류·상태·만든 날)만 간다. 답은 합계(BoardTotals)뿐이다. 차트번호 모양 글은 소스에 통째로 쓰지 않고 이어 만든다
describe('AC-10007.1 requestBoard — 가짜 Worker', () => {
  const chartLike = () => ['6', '00004'].join('')
  const APPT = { chart: chartLike(), day: '2026-10-20', staff: 's1', kind: 'k1', state: 'noshow' as const, made: null }
  const ASKED = { from: '2026-10-01', to: '2026-10-31', previous: { from: '2026-09-01', to: '2026-09-30' }, today: '2026-11-01', appts: [APPT] }
  const TOTALS = { v: 1 as const, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
  const boardIdOf = (fake: ReturnType<typeof fakeWorker>) => (fake.sent.at(-1) as { streamId: string }).streamId

  it('AC-10007.1·AC-10024.1: Worker에는 기간·견줄 기간·오늘·예약 여섯 칸·일 번호(board-N)만 새로 만들어 간다', () => {
    const fake = fakeWorker()
    const appt = { ...APPT, name: '가짜 환자', memo: '가짜 메모', phone: '가짜' }
    void requestBoard(fake.like, { ...ASKED, appts: [appt], previous: { ...ASKED.previous, name: '가짜 이름' } as never, hospitalName: '가짜의원' } as never)
    const streamId = boardIdOf(fake)
    expect(streamId).toMatch(/^board-\d+$/)
    expect(fake.sent).toEqual([{ type: 'board', streamId, from: ASKED.from, to: ASKED.to, previous: ASKED.previous, today: ASKED.today, appts: [APPT], stay: { view: [], skip: [] } }])
    const sent = fake.sent[0] as { appts: unknown[] }
    expect(sent.appts[0]).not.toBe(appt)
    expect(JSON.stringify(fake.sent)).not.toContain('가짜')
  })

  it('AC-10007.1: 견줄 기간·예약이 없으면 previous null · appts []', () => {
    const fake = fakeWorker()
    void requestBoard(fake.like, { from: ASKED.from, to: ASKED.to, today: ASKED.today })
    expect(fake.sent).toEqual([{ type: 'board', streamId: boardIdOf(fake), from: ASKED.from, to: ASKED.to, previous: null, today: ASKED.today, appts: [], stay: { view: [], skip: [] } }])
  })

  // 환자가 머문 시간(spec new-stay AC-10903.2 · design.md '묻기 잇기'): 고른 처방 코드(볼 · 뺄)도 새로 만들어 싣는다. 처방 코드 글자만 간다
  it('AC-10903.2: 고른 처방 코드는 볼 · 뺄 두 목록의 글자만 새로 만들어 가고, 주지 않으면 빈 목록이다', () => {
    const fake = fakeWorker()
    const view = ['MM042']
    const stay = { view, skip: ['DS060', 7, null], name: '가짜 이름' }
    void requestBoard(fake.like, { ...ASKED, stay } as never)
    const sent = fake.sent[0] as { stay: { view: string[]; skip: string[] } }
    expect(sent.stay).toEqual({ view: ['MM042'], skip: ['DS060'] })
    expect(sent.stay.view).not.toBe(view)
    expect(JSON.stringify(fake.sent)).not.toContain('가짜')
    void requestBoard(fake.like, { ...ASKED, stay: { view: 'MM042' } } as never)
    expect((fake.sent[1] as { stay: unknown }).stay).toEqual({ view: [], skip: [] })
  })

  it('AC-10007.1: board-result의 합계로 resolve(못 센 답 null도), 듣기를 떼고 Worker는 끝내지 않는다. 번호는 다른 일과 겹치지 않는다', async () => {
    const fake = fakeWorker()
    const running = requestBoard(fake.like, ASKED)
    const streamId = boardIdOf(fake)
    fake.reply({ type: 'sections-result', streamId, view: { kind: 'none' } }) // 다른 종류의 답은 받지 않는다
    fake.reply({ type: 'board-result', streamId, totals: TOTALS })
    await expect(running).resolves.toEqual(TOTALS)
    expect(fake.worker.terminate).not.toHaveBeenCalled()
    expect(fake.worker.onmessage).toBeNull()
    const none = requestBoard(fake.like, ASKED)
    fake.reply({ type: 'board-result', streamId: boardIdOf(fake), totals: null })
    await expect(none).resolves.toBeNull()
    void requestSections(fake.like, RANGE)
    void requestBoard(fake.like, ASKED)
    const ids = fake.sent.map((message) => (message as { streamId: string }).streamId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('AC-10007.1: 정해 둔 시간은 120초이고 failed 번호는 표에 있는 것만 옮긴다', async () => {
    vi.useFakeTimers()
    const fake = fakeWorker()
    const failure = failureOf(requestBoard(fake.like, ASKED))
    await vi.advanceTimersByTimeAsync(STATS_TIMEOUT_MS)
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')
    const leak = failureOf(requestBoard(fake.like, ASKED))
    fake.reply({ type: 'failed', streamId: boardIdOf(fake), code: `차트 ${chartLike()}` })
    expect((await leak).code).toBe('E-ANALYZE-FAILED')
  })
})

// 예약 탭 예약 → Worker 예약 여섯 칸(spec stats-board AC-10007.3). 이름·메모·전화 등 다른 칸은 버린다.
// 상태: 취소 → cancel, 안 옴(직접 또는 비트 도착 표시) → noshow, 처음 자리가 있거나 구글에서 변경 색 → change, 그 밖 → came. 만든 날 = 한국 날짜
describe('AC-10007.3 toBoardAppts', () => {
  const chartLike = () => ['5', '00005'].join('')
  type Row = Parameters<typeof toBoardAppts>[0][number]
  const row = (over: Partial<Row> = {}): Row => ({
    chart: chartLike(),
    day: '2026-11-20',
    staffId: 's1',
    kindId: 'k1',
    status: 'auto',
    auto: null,
    origDay: null,
    gMoved: false,
    createdAt: '2026-11-18T15:30:00+00:00', // 한국 11월 19일 0시 30분
    ...over,
  })

  it('AC-10007.3: 여섯 칸만 새로 만든다 — 만든 날은 한국 날짜, 차트번호 없음은 빈 글, 시행자 없음은 null', () => {
    const extra = { ...row(), name: '가짜 환자', memo: '가짜 메모' }
    expect(toBoardAppts([extra])).toEqual([{ chart: chartLike(), day: '2026-11-20', staff: 's1', kind: 'k1', state: 'came', made: '2026-11-19' }])
    expect(toBoardAppts([row({ chart: null, staffId: null })])[0]).toMatchObject({ chart: '', staff: null })
    expect(JSON.stringify(toBoardAppts([extra]))).not.toContain('가짜')
  })

  it.each<[string, Partial<Row>, string]>([
    ['취소', { status: 'cancel', auto: 'came', origDay: '2026-11-19' }, 'cancel'],
    ['직접 안 옴', { status: 'noshow', origDay: '2026-11-19' }, 'noshow'],
    ['비트 도착 표시 안 옴', { status: 'auto', auto: 'noshow' }, 'noshow'],
    ['처음 자리가 있음(옮긴 예약)', { origDay: '2026-11-19' }, 'change'],
    ['구글 변경 색', { gMoved: true }, 'change'],
    ['직접 왔음', { status: 'came' }, 'came'],
    ['비트 도착 표시 왔음', { auto: 'came' }, 'came'],
    ['표시 없음', {}, 'came'],
  ])('AC-10007.3: %s → %s', (_name, over, state) => {
    expect(toBoardAppts([row(over)])[0]!.state).toBe(state)
  })

  it('AC-10007.3: 만든 시각이 날짜 모양이 아니면 made null', () => {
    expect(toBoardAppts([row({ createdAt: '' }), row({ createdAt: '가짜' })]).map((appt) => appt.made)).toEqual([null, null])
  })
})

// ── 의사랑 합치기(specs/uis-merge design.md §9, TASK-15) ──────────────────────
// 화면 → Worker: 파일 바이트(transfer, 이름 없이) · 오늘 · 오늘 진료 끝 · 묶음 열쇠와 코드. 답은 숫자뿐인 UisMergeReply다. 값은 모두 지어낸 것이다

// 받은 transfer 목록도 적는 가짜 Worker
function transferWorker() {
  const sent: Record<string, unknown>[] = []
  const transfers: Transferable[][] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null as ((event: Event) => void) | null,
    onmessageerror: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn((message: Record<string, unknown>, transfer: Transferable[] = []) => {
      sent.push(message)
      transfers.push(transfer)
    }),
    terminate: vi.fn(),
  }
  return {
    worker,
    sent,
    transfers,
    like: worker as unknown as WorkerLike,
    reply: (data: StatsWorkerMessage) => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>),
  }
}

const UIS_TODAY = '2026-12-10'
const REPLY: UisMergeReply = {
  files: [{ status: 'read', kind: 'codes', count: 2 }],
  notices: [],
  coverage: { kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 2, worked: [], range: null },
  codes: ['PT01', 'IN03'],
  range: null,
  save: { stats: [], revenue: [], periods: [], refused: [] },
  rxPeriods: [],
  codeDays: [],
  view: null,
}
const fileOf = (bytes: number[], name = '가짜환자_처방기록.xls') => new File([new Uint8Array(bytes)], name)
/** 바이트를 꺼내면 안 되는 파일(크기만 있음) */
const untouchable = (size: number) => ({ name: '가짜.xls', size, arrayBuffer: vi.fn(() => Promise.reject(new Error('가짜 내용'))) }) as unknown as File & { arrayBuffer: ReturnType<typeof vi.fn> }

async function sentUisMerge(fake: ReturnType<typeof transferWorker>) {
  await vi.waitFor(() => expect(fake.sent).toHaveLength(1))
  return fake.sent[0] as Record<string, unknown> & { streamId: string; files: unknown[] }
}

describe('AC-11109.1 requestUisMerge — 파일 바이트만(이름 없이) transfer로 uis-merge', () => {
  it('AC-11109.1: 바이트 · 오늘 · 오늘 진료 끝 · 묶음 열쇠와 코드만 간다. 바이트는 transfer, 파일 이름 · 묶음 이름은 가지 않는다', async () => {
    const fake = transferWorker()
    const groups = [{ id: 't00000000000000a1', codes: ['MM042'], name: '가짜 물리치료', sortOrder: 0 }]
    const running = requestUisMerge(fake.like, { files: [fileOf([1, 2, 3]), fileOf([4, 5], '가짜환자_수납.xls')], today: UIS_TODAY, closeToday: true, groups })
    const message = await sentUisMerge(fake)
    expect(Object.keys(message).sort()).toEqual(['closeToday', 'files', 'groups', 'streamId', 'today', 'type'])
    expect(message).toMatchObject({ type: 'uis-merge', today: UIS_TODAY, closeToday: true, groups: [{ id: 't00000000000000a1', codes: ['MM042'] }] })
    expect(message.streamId).toMatch(/^uis-merge-\d+$/)
    expect(message.files.map((buffer) => [...new Uint8Array(buffer as ArrayBuffer)])).toEqual([
      [1, 2, 3],
      [4, 5],
    ])
    expect(fake.transfers[0]).toHaveLength(2)
    fake.transfers[0].forEach((buffer, i) => expect(buffer).toBe(message.files[i]))
    expect(JSON.stringify(message)).not.toContain('가짜')
    fake.reply({ type: 'uis-merged', streamId: message.streamId, reply: REPLY })
    await expect(running).resolves.toEqual(REPLY)
    expect(fake.worker.terminate).not.toHaveBeenCalled() // 창 메모리가 Worker에 남는다
  })

  it('AC-11109.1: 50MB 넘는 파일은 바이트를 꺼내지 않고 E-UIS-TOO-BIG, 못 꺼낸 파일은 E-UIS-UNREADABLE 자리로 간다(내용 · 이름 없음)', async () => {
    const fake = transferWorker()
    const big = untouchable(MAX_BYTES + 1)
    const locked = untouchable(10)
    void requestUisMerge(fake.like, { files: [big, fileOf([7]), locked], today: UIS_TODAY, closeToday: false }).catch(() => undefined)
    const message = await sentUisMerge(fake)
    expect(big.arrayBuffer).not.toHaveBeenCalled()
    expect(message.files[0]).toBe('E-UIS-TOO-BIG')
    expect(message.files[2]).toBe('E-UIS-UNREADABLE')
    expect(fake.transfers[0]).toEqual([message.files[1]])
    expect(message.groups).toEqual([])
    expect(JSON.stringify(message)).not.toContain('가짜')
  })

  it('AC-11109.1: sunap · monthOnce는 열쇠 · 코드만 새로 만들어 싣고, 없으면 열쇠가 없다', async () => {
    const fake = transferWorker()
    const def = (id: string) => ({ id, codes: ['MM042'], name: '가짜 이름', sortOrder: 3 })
    void requestUisMerge(fake.like, {
      files: [fileOf([1])],
      today: UIS_TODAY,
      closeToday: false,
      sunap: { block: def('t00000000000000b1'), pt: def('t00000000000000b2') },
      monthOnce: { picks: { key: 'k1', codes: ['MM042'] } },
    }).catch(() => undefined)
    const message = await sentUisMerge(fake)
    expect(message.sunap).toEqual({ block: { id: 't00000000000000b1', codes: ['MM042'] }, pt: { id: 't00000000000000b2', codes: ['MM042'] } })
    expect(message.monthOnce).toEqual({ picks: { key: 'k1', codes: ['MM042'] } })
    expect(JSON.stringify(message)).not.toContain('가짜')
  })
})

describe('AC-11109.6 한 번에 100개 넘는 파일은 읽지 않는다', () => {
  it('AC-11109.6: 101개면 바이트를 꺼내지 않고 Worker에 보내지 않고 E-UIS-TOO-MANY', async () => {
    expect(UIS_MAX_FILES).toBe(100)
    const fake = transferWorker()
    const files = Array.from({ length: UIS_MAX_FILES + 1 }, () => untouchable(10))
    const error = await failureOf(requestUisMerge(fake.like, { files, today: UIS_TODAY, closeToday: false }))
    expect(error.code).toBe('E-UIS-TOO-MANY')
    expect(fake.sent).toEqual([])
    for (const file of files) expect(file.arrayBuffer).not.toHaveBeenCalled()
  })

  it('AC-11109.6: 딱 100개는 보낸다', async () => {
    const fake = transferWorker()
    void requestUisMerge(fake.like, { files: Array.from({ length: UIS_MAX_FILES }, (_, i) => fileOf([i])), today: UIS_TODAY, closeToday: false }).catch(() => undefined)
    const message = await sentUisMerge(fake)
    expect(message.files).toHaveLength(UIS_MAX_FILES)
  })
})

describe('AC-11109.5 requestUisMerge — 시간 한도 · 실패 번호', () => {
  it('AC-11109.5: 시간 한도는 30초 + 파일마다 3초다: 그 전에는 기다리고, 넘으면 E-ANALYZE-TIMEOUT', async () => {
    expect([UIS_TIMEOUT_MS, UIS_TIMEOUT_PER_FILE_MS]).toEqual([30_000, 3_000])
    vi.useFakeTimers()
    // 바로 바이트를 주는 파일 둘(시계와 상관없이 꺼내진다)
    const quick = () => ({ name: '가짜.xls', size: 1, arrayBuffer: () => Promise.resolve(new Uint8Array([1]).buffer) }) as unknown as File
    const fake = transferWorker()
    const failure = failureOf(requestUisMerge(fake.like, { files: [quick(), quick()], today: UIS_TODAY, closeToday: false }))
    await vi.advanceTimersByTimeAsync(0)
    expect(fake.sent).toHaveLength(1)
    let settled = false
    void failure.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(UIS_TIMEOUT_MS + 2 * UIS_TIMEOUT_PER_FILE_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')
  })

  it.each(['E-UIS-MERGE-BIG', 'E-ANALYZE-FAILED'])('AC-11109.5·AC-11108.10: failed %s → 그 번호로 reject', async (code) => {
    const fake = transferWorker()
    const failure = failureOf(requestUisMerge(fake.like, { files: [fileOf([1])], today: UIS_TODAY, closeToday: false }))
    const message = await sentUisMerge(fake)
    fake.reply({ type: 'failed', streamId: message.streamId, code })
    expect((await failure).code).toBe(code)
  })

  it('AC-11109.5: 다른 일의 답(loaded 등)은 합치기 답으로 받지 않는다', async () => {
    const fake = transferWorker()
    let answer: unknown = 'none'
    void requestUisMerge(fake.like, { files: [fileOf([1])], today: UIS_TODAY, closeToday: false }).then((reply) => (answer = reply))
    const message = await sentUisMerge(fake)
    fake.reply({ type: 'loaded', streamId: message.streamId, view: VIEW })
    await Promise.resolve()
    expect(answer).toBe('none')
    fake.reply({ type: 'uis-merged', streamId: message.streamId, reply: REPLY })
    await vi.waitFor(() => expect(answer).toEqual(REPLY))
  })
})

describe('AC-11109.5 requestUisMerge — 받았는지 Worker에 알린다(uis-settle, 답 없음)', () => {
  const settleOf = (fake: ReturnType<typeof transferWorker>) => fake.sent.filter((message) => message.type === 'uis-settle')

  it('AC-11109.5: 답을 받으면 그 번호로 uis-settle took true를 보내고 답을 돌려준다', async () => {
    const fake = transferWorker()
    const running = requestUisMerge(fake.like, { files: [fileOf([1])], today: UIS_TODAY, closeToday: false })
    const message = await sentUisMerge(fake)
    expect(settleOf(fake)).toEqual([])
    fake.reply({ type: 'uis-merged', streamId: message.streamId, reply: REPLY })
    await expect(running).resolves.toEqual(REPLY)
    expect(settleOf(fake)).toEqual([{ type: 'uis-settle', streamId: message.streamId, took: true }])
  })

  it('AC-11109.5: 시간 한도를 넘기면 E-ANALYZE-TIMEOUT과 함께 uis-settle took false를 보내고, 늦게 온 답은 받지 않는다', async () => {
    const fake = transferWorker()
    const failure = failureOf(requestUisMerge(fake.like, { files: [fileOf([1])], today: UIS_TODAY, closeToday: false }, { timeoutMs: 5 }))
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')
    const message = fake.sent[0] as { type: string; streamId: string }
    expect(message.type).toBe('uis-merge')
    expect(settleOf(fake)).toEqual([{ type: 'uis-settle', streamId: message.streamId, took: false }])
    fake.reply({ type: 'uis-merged', streamId: message.streamId, reply: REPLY })
    expect(settleOf(fake)).toHaveLength(1)
  })

  it('AC-11109.5: Worker가 failed로 답해도 took false를 보낸다(되돌릴 것이 없으면 Worker가 그대로 둔다)', async () => {
    const fake = transferWorker()
    const failure = failureOf(requestUisMerge(fake.like, { files: [fileOf([1])], today: UIS_TODAY, closeToday: false }))
    const message = await sentUisMerge(fake)
    fake.reply({ type: 'failed', streamId: message.streamId, code: 'E-UIS-MERGE-BIG' })
    expect((await failure).code).toBe('E-UIS-MERGE-BIG')
    expect(settleOf(fake)).toEqual([{ type: 'uis-settle', streamId: message.streamId, took: false }])
  })
})

describe('AC-11113.2 requestUisHapbon — 합본 바이트 · 이름 받기', () => {
  it('AC-11113.2: 오늘 · 지금 시각만 가고 uis-hapbon-result의 바이트 · 이름으로 resolve', async () => {
    const fake = transferWorker()
    const running = requestUisHapbon(fake.like, { today: UIS_TODAY, nowHm: '09:30' })
    const [message] = fake.sent as Array<Record<string, unknown> & { streamId: string }>
    expect(Object.keys(message).sort()).toEqual(['nowHm', 'streamId', 'today', 'type'])
    expect(message).toMatchObject({ type: 'uis-hapbon', today: UIS_TODAY, nowHm: '09:30' })
    expect(message.streamId).toMatch(/^uis-hapbon-\d+$/)
    const bytes = new Uint8Array([80, 75]).buffer
    fake.reply({ type: 'uis-hapbon-result', streamId: message.streamId, bytes, fileName: '의사랑합본_20261101-20261130.xlsx' })
    await expect(running).resolves.toEqual({ bytes, fileName: '의사랑합본_20261101-20261130.xlsx' })
  })

  it('AC-11113.2: 시간 한도는 60초다', async () => {
    vi.useFakeTimers()
    expect(UIS_HAPBON_TIMEOUT_MS).toBe(60_000)
    const failure = failureOf(requestUisHapbon(transferWorker().like, { today: UIS_TODAY, nowHm: '09:30' }))
    let settled = false
    void failure.then(() => (settled = true))
    await vi.advanceTimersByTimeAsync(UIS_HAPBON_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect((await failure).code).toBe('E-ANALYZE-TIMEOUT')
  })

  it('AC-11113.2: failed면 그 번호로 reject', async () => {
    const fake = transferWorker()
    const failure = failureOf(requestUisHapbon(fake.like, { today: UIS_TODAY, nowHm: '09:30' }))
    const [message] = fake.sent as Array<{ streamId: string }>
    fake.reply({ type: 'failed', streamId: message.streamId, code: 'E-ANALYZE-FAILED' })
    expect((await failure).code).toBe('E-ANALYZE-FAILED')
  })
})
