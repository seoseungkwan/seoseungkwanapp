import { describe, expect, it, vi } from 'vitest'
import * as XLSX from 'xlsx'
import { addDays, eachDay } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import type { UisPlan } from '@/types/uisarang'
import type { UisCoverage, UisMergeReply } from '@/types/uisMerge'
import { coversAll, publishUis, type PublishAsk, type PublishDeps } from './publish'

// 불러온 자료 올리기(spec uis-helper AC-18110.1 ~ .5 · AC-18111.1). 가짜 Worker가 합계만 답한다. 숫자 · 날짜는 지어낸 값이다

const TODAY = '2026-12-18'
const SPAN = { from: '2026-12-01', to: '2026-12-17' }
const HELD = { from: '2025-11-01', to: TODAY }

const coverageOf = (range: DateRange, holes: DateRange[] = [range]): UisCoverage => ({
  kinds: { rxlog: holes, paid: holes, dayppl: holes, daysum: holes, paysum: holes },
  rxPeriods: holes,
  codes: 3,
  worked: eachDay(range),
  range,
})
const day = (ymd: string) => ({ schemaVersion: 2, quality: 'valid', day: ymd, partial: false, totals: { patients: 30, newPatients: 4, returning: 26, unknown: 0 }, rx: [], groups: [], revisit: { cohort: 0, within7: null, within14: null } })
const money = (date: string) => ({ date, visits: 30, newPatients: 4, returnVisits: 26, total: 900_000, insurer: 400_000, copay: 100_000, noncovered: 400_000, otherTotal: 0, cash: 100_000, card: 400_000, transfer: 0, receivableIn: null, unconfirmed: false, splitUnconfirmed: false })
const replyOf = (coverage = coverageOf(HELD)): UisMergeReply =>
  ({
    files: [],
    notices: [],
    coverage,
    codes: ['A1'],
    range: coverage.range,
    save: { stats: [{ files: [0], covered: HELD, days: eachDay(HELD).map(day) }], revenue: eachDay(HELD).map((date) => ({ files: [0], row: money(date) })), periods: [], refused: [] },
    rxPeriods: eachDay(HELD).map((ymd) => ({ from: ymd, to: ymd, payload: { v: 1, rows: [{ code: 'A1', name: '가짜 도수', qty: 2, amount: 100_000 }], total: 100_000 } })),
    codeDays: [],
    view: { checks: { noChart: 0, duplicate: 0, noFirst: 0 } },
  }) as unknown as UisMergeReply

const mix = { total: { people: 9, visits: 9 }, compared: false, age: [{ label: '30대', people: 9, visits: 9, share: 1, kind: 'row', previous: null }], insurance: [], city: [], town: [{ label: '가나동', people: 6, visits: 6, share: 6 / 9, kind: 'row', previous: null }, { label: '다라동', people: 3, visits: 3, share: 3 / 9, kind: 'row', previous: null }] }
const SECTIONS = { kind: 'ready', mix: { all: mix, new: mix }, hours: { hours: [], rows: [], unknown: 9, peak: null }, doctors: { kind: 'single' }, doctorRx: { kind: 'one' } }
const TOTALS = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }

function setup(reply = replyOf(), over: Partial<PublishDeps> = {}) {
  const sent: StatsWorkerRequest[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: StatsWorkerRequest) => {
      sent.push(message)
      const answer = (data: unknown) => queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'uis-store') answer({ type: 'uis-merged', streamId: message.streamId, reply })
      if (message.type === 'sections') answer({ type: 'sections-result', streamId: message.streamId, view: SECTIONS })
      if (message.type === 'split') answer({ type: 'split-result', streamId: message.streamId, view: { kind: 'none' } })
      if (message.type === 'board') answer({ type: 'board-result', streamId: message.streamId, totals: TOTALS })
    }),
  }
  const deps = {
    makeWorker: () => worker as unknown as Worker,
    attach: vi.fn(() => true),
    readInputs: vi.fn(async () => ({ rx: [], sunap: null, picks: null, lines: { fresh: [], dose: [] }, stay: { view: [], skip: [] } })),
    savePlan: vi.fn(async () => ({ failed: [] as number[] })),
    saveSnapshots: vi.fn(async () => undefined),
    saveSpans: vi.fn(async () => undefined),
    saveBook: vi.fn(async () => undefined),
    ...over,
  }
  return { sent, worker, deps }
}
const ask = (over: Partial<PublishAsk> = {}): PublishAsk => ({ span: SPAN, today: TODAY, nowHm: '19:05', months: ['2026-12'], misses: [], ...over })
const calls = (fn: unknown) => vi.mocked(fn as (...args: never[]) => unknown).mock.calls as unknown[][]

describe('AC-18110.1 합계만 올리기', () => {
  it('AC-18110.1 날 숫자 · 빠른 기간 · 고른 기간 · 새 엑셀을 차례로 저장하고 Worker를 끝낸다', async () => {
    const { deps, worker } = setup()
    const steps: string[] = []
    const end = await publishUis(ask({ onStep: (step) => steps.push(step) }), deps)
    expect(end.failed).toEqual([])
    expect(end.cards).toMatchObject({ all: 89 })
    expect(end.cards!.filled + end.cards!.need).toBe(89)
    expect(deps.savePlan).toHaveBeenCalledOnce()
    const keys = calls(deps.saveSnapshots).map(([rows]) => (rows as { key: string }[])[0]!.key)
    expect(keys).toEqual(expect.arrayContaining(['m12', 'q90d', 'q30d', 'q7d']))
    const spans = calls(deps.saveSpans)[0]![0] as { span: DateRange; part: string; asOf: string }[]
    expect(spans.map((row) => row.part).sort()).toEqual(['bit', 'board', 'rx', 'split'])
    for (const row of spans) expect(row).toMatchObject({ span: SPAN, asOf: SPAN.to })
    expect(calls(deps.saveBook).map(([month]) => month)).toEqual(['2026-12'])
    expect(steps.indexOf('publish')).toBeGreaterThan(steps.lastIndexOf('book'))
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('AC-18110.2 board 줄에는 할 수 있는 것 표와 못 읽은 처방 이름이 함께 있고, 환자 칸은 어디에도 없다', async () => {
    const { deps } = setup()
    await publishUis(ask({ misses: ['가짜 주사'] }), deps)
    const rows = [...calls(deps.saveSpans)[0]![0] as { part: string; body: Record<string, unknown> }[]]
    expect(rows.find((row) => row.part === 'board')!.body.uis).toMatchObject({ caps: { pay: true, time: false }, asOf: SPAN.to, misses: ['가짜 주사'] })
    const sent = JSON.stringify([calls(deps.saveSpans), calls(deps.saveSnapshots), calls(deps.savePlan)])
    // checks.noChart(차트번호 없는 줄 수)는 숫자라 괜찮다. 칸 이름으로 본다
    expect(sent).not.toMatch(/"(chart|chartNo|patientName|phone|mobile|birth)"/i)
  })

  it('AC-18110.2 다섯 명이 안 되는 동네는 접어서 보낸다', async () => {
    const { deps } = setup()
    await publishUis(ask(), deps)
    expect(JSON.stringify(calls(deps.saveSpans))).not.toContain('다라동')
  })
})

describe('AC-18110.4 덜 받은 기간', () => {
  it('AC-18110.4 빈 날이 있는 기간은 올리지 않는다(적게 센 숫자를 다 센 것처럼 보이지 않게)', async () => {
    const held = [{ from: '2026-11-01', to: '2026-12-10' }, { from: '2026-12-12', to: TODAY }]
    const coverage = coverageOf({ from: '2026-11-01', to: TODAY }, held)
    expect(coversAll(coverage, SPAN)).toBe(false)
    expect(coversAll(coverage, { from: '2026-12-12', to: '2026-12-17' })).toBe(true)
    const { deps } = setup(replyOf(coverage))
    const end = await publishUis(ask(), deps)
    expect(end.failed).toEqual([])
    expect(deps.saveSpans).not.toHaveBeenCalled()
    expect(deps.saveSnapshots).not.toHaveBeenCalled()
    expect(deps.savePlan).toHaveBeenCalledOnce()
  })

  it('AC-18110.1 덜 끝난 오늘은 덮은 날 없이 줄만 보낸다', async () => {
    const reply = replyOf()
    const until = { from: HELD.from, to: SPAN.to }
    reply.save.stats = [{ files: [0], covered: until, days: eachDay(until).map(day) }, { files: [0], covered: null, days: [{ ...day(TODAY), partial: true }] }] as never
    const { deps } = setup(reply)
    await publishUis(ask(), deps)
    const plan = calls(deps.savePlan)[0]![0] as UisPlan
    expect(plan.stats.map(({ covered, days }) => [covered, days.length])).toEqual([[SPAN, 17], [null, 1]])
    expect(plan.stats[1]!.days[0]).toMatchObject({ day: TODAY, partial: true })
    // 앞 달만 새로 받았으면 오늘 줄도 보내지 않는다
    const before = setup(reply)
    await publishUis(ask({ months: ['2026-11'] }), before.deps)
    expect((calls(before.deps.savePlan)[0]![0] as UisPlan).stats.map(({ covered }) => covered)).toEqual([{ from: '2026-11-01', to: '2026-11-30' }])
  })

  it('AC-18113.1 자료보다 앞부터 다닌 분을 첫 내원을 못 찾은 분이라고 저장하지 않는다', async () => {
    const reply = replyOf()
    reply.view = { checks: { noChart: 0, duplicate: 0, noFirst: 1234 } } as never
    const { deps } = setup(reply)
    await publishUis(ask(), deps)
    const rows = [...calls(deps.saveSpans), ...calls(deps.saveSnapshots)].flatMap(([list]) => list as { part: string; body: { checks?: unknown } }[]).filter((row) => row.part === 'bit')
    expect(rows.length).toBeGreaterThan(1)
    for (const row of rows) expect(row.body.checks).toEqual({ noChart: 0, duplicate: 0, noFirst: 0 })
  })

  it('AC-18112.3 새로 받은 날이 없으면 고른 기간만 올린다', async () => {
    const { deps } = setup()
    await publishUis(ask({ months: [], parts: ['span'] }), deps)
    expect(deps.saveSpans).toHaveBeenCalledOnce()
    expect(deps.savePlan).not.toHaveBeenCalled()
    expect(deps.saveSnapshots).not.toHaveBeenCalled()
    expect(deps.saveBook).not.toHaveBeenCalled()
  })
})

describe('AC-18110.1 새로 받은 달의 날만', () => {
  it('AC-18110.1 날 숫자 · 매출 · 처방은 새로 받은 달 것만 보낸다. 덮은 기간도 그 달 안으로 자른다', async () => {
    const period = (from: string, to: string) => ({ files: [0], kind: 'rx' as const, from, to, payload: { v: 1, rows: [], total: 0 } })
    const reply = replyOf()
    reply.save.periods = [period('2026-10-31', '2026-10-31'), period('2026-11-29', '2026-12-05'), period('2026-12-10', '2026-12-10')] as never
    const { deps } = setup(reply)
    await publishUis(ask(), deps)
    const plan = calls(deps.savePlan)[0]![0] as UisPlan
    expect(plan.stats.map((part) => part.covered)).toEqual([{ from: '2026-12-01', to: TODAY }])
    expect(plan.stats[0]!.days.map((row) => row.day)).toEqual(eachDay({ from: '2026-12-01', to: TODAY }))
    expect(plan.revenue.map(({ row }) => row.date)).toEqual(eachDay({ from: '2026-12-01', to: TODAY }))
    expect(plan.periods.map((row) => row.from)).toEqual(['2026-11-29', '2026-12-10'])
  })
})

describe('AC-18110.5 실패한 것만 다시', () => {
  it('AC-18110.5 한 묶음이 실패해도 나머지는 올리고 이름을 알린다. 다시 할 때는 그것만 한다', async () => {
    const { deps } = setup(replyOf(), { saveSnapshots: vi.fn(async () => Promise.reject(new Error('x'))) })
    const end = await publishUis(ask(), deps)
    expect(end.failed).toEqual(['quick'])
    expect(deps.saveSpans).toHaveBeenCalledOnce()
    const again = setup()
    expect((await publishUis(ask({ parts: end.failed }), again.deps)).failed).toEqual([])
    expect(again.deps.saveSnapshots).toHaveBeenCalled()
    expect(again.deps.savePlan).not.toHaveBeenCalled()
    expect(again.deps.saveSpans).not.toHaveBeenCalled()
  })

  it('AC-18110.5 날 숫자 가운데 하나라도 못 저장하면 days가 실패다', async () => {
    const { deps } = setup(replyOf(), { savePlan: vi.fn(async () => ({ failed: [0] })) })
    expect((await publishUis(ask(), deps)).failed).toEqual(['days'])
  })

  it('AC-18110.5 도우미가 끊겼거나 자료를 못 읽으면 모두 실패이고 던지지 않는다', async () => {
    const { deps, worker } = setup(replyOf(), { attach: vi.fn(() => false) })
    expect(await publishUis(ask(), deps)).toEqual({ failed: ['days', 'books', 'quick', 'span'], cards: null })
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
})

describe('AC-18111.1 새 엑셀', () => {
  it('AC-18111.1 그 달의 날 합계 · 매출 · 처방 합계가 들고 동네는 접혀 있다', async () => {
    const { deps } = setup()
    await publishUis(ask(), deps)
    const [, bytes] = calls(deps.saveBook)[0]! as [string, ArrayBuffer]
    const book = JSON.stringify(XLSX.read(bytes, { type: 'array' }).Sheets)
    expect(book).toContain('2026-12-01')
    expect(book).toContain('가짜 도수')
    expect(book).toContain('가나동')
    expect(book).not.toContain('다라동')
    expect(book).not.toContain(addDays('2026-12-01', -1))
  })
})
