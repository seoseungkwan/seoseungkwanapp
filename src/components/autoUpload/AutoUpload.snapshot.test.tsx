// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import type { DateRange } from '@/types/dates'
import type { DayPayload, MonthPayload } from '@/types/payload'
import type { SnapshotRow } from '@/types/snapshot'
import type { StatsLoaded } from '@/types/stats'
import { AutoUpload, START_DELAY_MS } from './AutoUpload'

// 저절로 올리기 — 통째 저장 길(spec stats-snapshot REQ-4203 AC-4203.6, design.md §3 '길').
// 진짜 Supabase·도우미·Worker에 붙지 않는다: supabaseBrowser·connectScreenBridge·Worker 요청을 가짜로 바꾸고
// 통째 저장 저장소(lib/storage/snapshots — 원장·데스크 부르기 모양은 그 파일 시험이 본다)와 만든 줄 읽기(lib/storage/doctorLines)는
// 어떤 인자로 불렀는지만 본다. 저장 줄 만들기(keyRows·reportRow·wideRow)도 가짜다(줄 모양은 forSave 시험 몫). 날짜·숫자·번호는 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

type Sent = { kind: 'rpc'; name: string; args: unknown } | { kind: 'from'; name: string; op: string }

const h = vi.hoisted(() => {
  const world = { role: 'owner' as 'owner' | 'desk', sent: [] as Sent[] }
  const PLAN = [{ months: 2, through_day: null }]
  const rpcData = (name: string): unknown => {
    if (name === 'my_auto_upload_plan') return world.role === 'owner' ? PLAN : []
    if (name === 'desk_upload_plan') return world.role === 'desk' ? PLAN : []
    if (name === 'claim_auto_upload' || name === 'desk_claim_upload') return true
    if (name.startsWith('desk_') && name.includes('marks')) return []
    if (name === 'desk_stats_coverage') return []
    return null
  }
  const chain = (reply: () => unknown) => {
    const query: Record<string, unknown> = {}
    for (const method of ['select', 'gte', 'lte', 'order', 'range', 'eq']) query[method] = () => query
    query.maybeSingle = () => Promise.resolve({ data: null, error: null, status: 200 })
    query.then = (ok: (value: unknown) => unknown, bad: (reason: unknown) => unknown) =>
      Promise.resolve({ data: reply(), error: null, status: 200 }).then(ok, bad)
    return query
  }
  const client = {
    rpc: (name: string, args?: unknown) => {
      world.sent.push({ kind: 'rpc', name, args })
      return chain(() => rpcData(name))
    },
    from: (name: string) => ({
      select: () => (world.sent.push({ kind: 'from', name, op: 'select' }), chain(() => [])),
      upsert: () => (world.sent.push({ kind: 'from', name, op: 'upsert' }), chain(() => null)),
      insert: () => (world.sent.push({ kind: 'from', name, op: 'insert' }), chain(() => null)),
    }),
  }
  const bridge = () => ({
    hello: vi.fn(async () => ({ state: 'ready', helperVersion: '0.13.2', extensionVersion: '0.1.0', helperUpdateAvailable: false })),
    call: vi.fn(async (command: string, args: { from: string; to: string }) => {
      if (command === 'bit.check') return { steps: [{ name: 'find', ok: true }], registered: true, institutionCode: '19990001' }
      return { days: [{ date: args.to, unconfirmed: false }], codes: [], dayCodes: [] }
    }),
    stream: vi.fn(async () => ({ id: 's-1', count: 1 })),
    close: vi.fn(),
  })
  return {
    world,
    supabaseBrowser: vi.fn(() => client),
    connectScreenBridge: vi.fn(bridge),
    createStatsWorker: vi.fn(() => ({ postMessage: vi.fn(), terminate: vi.fn() })),
    requestLoad: vi.fn(),
    requestInjWeek: vi.fn(async () => ({ kind: 'none' })),
    requestSections: vi.fn(async () => ({ kind: 'ready' })),
    requestSplit: vi.fn(async () => ({ kind: 'none' })),
    requestBoard: vi.fn(async () => null),
    readSnapshotMarks: vi.fn(),
    saveSnapshots: vi.fn(),
    readDoctorLines: vi.fn(),
    readStayCodes: vi.fn(),
  }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: h.supabaseBrowser }))
vi.mock('@/lib/bridge/workerSink', () => ({ connectScreenBridge: h.connectScreenBridge }))
vi.mock('@/workers/statsClient', () => ({
  createStatsWorker: h.createStatsWorker,
  requestLoad: h.requestLoad,
  requestInjWeek: h.requestInjWeek,
  requestSections: h.requestSections,
  requestSplit: h.requestSplit,
  requestBoard: h.requestBoard,
}))
vi.mock('@/lib/storage/injWeeks', () => ({ readInjWeekMarks: vi.fn(async () => []), saveInjWeeks: vi.fn(async () => ({ saved: 0 })), readInjWeeks: vi.fn() }))
vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice: vi.fn(async () => null), saveInjGroupChoice: vi.fn() }))
vi.mock('@/lib/storage/snapshots', () => ({ readSnapshotMarks: h.readSnapshotMarks, saveSnapshots: h.saveSnapshots, readSnapshots: vi.fn() }))
vi.mock('@/lib/storage/doctorLines', () => ({ readDoctorLines: h.readDoctorLines, addDoctorLine: vi.fn(), removeDoctorLine: vi.fn() }))
// 고른 처방 코드 읽기(spec new-stay AC-10906.3)는 어떤 인자로 불렀는지만 본다(stats_stay_codes 읽기 모양은 lib/storage/stayCodes 시험이 본다)
vi.mock('@/lib/storage/stayCodes', () => ({ readStayCodes: h.readStayCodes, addStayCode: vi.fn(), removeStayCode: vi.fn() }))
vi.mock('@/components/stats/snapshot/forSave', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/stats/snapshot/forSave')>()
  const row = (key: string, part: string, asOf: string) => ({ key, part, asOf, span: { from: asOf, to: asOf, prevFrom: null, prevTo: null }, sig: 's0123456789abcdef', body: { v: 1 } })
  return {
    ...real,
    keyRows: vi.fn((a: { job: { key: string }; asOf: string }) => [row(a.job.key, 'bit', a.asOf)]),
    reportRow: vi.fn((a: { read: DateRange }) => row('all', 'report', a.read.to)),
    wideRow: vi.fn((a: { read: DateRange }) => row('all', 'wide', a.read.to)),
  }
})

// 비트 답(가짜): 읽은 기간의 끝 날 줄과 10월 달 줄 하나(AutoUpload.test.tsx와 같은 가장 작은 값)
const payload = { schemaVersion: 2, quality: 'valid', partial: false, totals: { patients: 1, newPatients: 1, returning: 0, unknown: 0 }, rx: [], groups: [] }
const revisit = { cohort: 0, within7: 0, within14: 0, within30: 0, after30: 0 }
const view = (_worker: unknown, req: DateRange): StatsLoaded => ({
  range: { from: req.from, to: req.to },
  covered: { from: req.from, to: req.to },
  quality: 'valid',
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  months: [{ ...payload, month: '2026-10', revisit, regions: [] } as unknown as MonthPayload],
  days: [{ ...payload, day: req.to, revisit } as unknown as DayPayload],
  report: { daily: [], monthly: [] },
})

let cookie = ''

async function opened(ui = <AutoUpload />) {
  const result = render(ui)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(START_DELAY_MS)
  })
  return result
}
async function untilDone() {
  await vi.waitFor(
    () => {
      const reports = h.world.sent.filter((call) => call.kind === 'rpc' && (call.name === 'report_auto_upload' || call.name === 'desk_report_upload'))
      expect(reports.some((call) => (call as { args: { p_done: boolean } }).args.p_done === true)).toBe(true)
    },
    { timeout: 30_000, interval: 10 },
  )
}
async function settled() {
  await act(async () => {
    for (let i = 0; i < 50; i++) await Promise.resolve()
    await vi.advanceTimersByTimeAsync(0)
    for (let i = 0; i < 50; i++) await Promise.resolve()
  })
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  h.world.sent = []
  h.world.role = 'owner'
  cookie = ''
  Object.defineProperty(document, 'cookie', { configurable: true, get: () => cookie, set: () => {} })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  ;(globalThis as { chrome?: unknown }).chrome = { runtime: {} }
  h.requestLoad.mockReset()
  h.requestLoad.mockImplementation(async (worker: unknown, req: DateRange) => view(worker, req))
  h.readSnapshotMarks.mockReset()
  h.readSnapshotMarks.mockResolvedValue([])
  h.saveSnapshots.mockReset()
  h.saveSnapshots.mockImplementation(async (rows: readonly SnapshotRow[]) => ({ saved: rows.length }))
  h.readDoctorLines.mockReset()
  h.readDoctorLines.mockResolvedValue([])
  h.readStayCodes.mockReset()
  h.readStayCodes.mockResolvedValue([])
  h.requestSections.mockClear()
  h.requestBoard.mockClear()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.useRealTimers()
  delete (globalThis as { chrome?: unknown }).chrome
})

describe('AC-4203.6 AutoUpload — 원장 길 · 데스크 길의 통째 저장 세 칸', () => {
  it('AC-4203.6 원장 길은 readSnapshotMarks()·readDoctorLines()·saveSnapshots(rows)를 쓴다(데스크 함수 아님)', async () => {
    await opened()
    await untilDone()
    expect(h.readSnapshotMarks).toHaveBeenCalledTimes(1)
    expect(h.readSnapshotMarks).toHaveBeenCalledWith()
    expect(h.readDoctorLines).toHaveBeenCalledWith()
    expect(h.requestSections).toHaveBeenCalled()
    expect(h.saveSnapshots.mock.calls.length).toBeGreaterThan(0)
    for (const call of h.saveSnapshots.mock.calls) {
      expect(call).toHaveLength(1)
      expect(Array.isArray(call[0])).toBe(true)
    }
  })

  it('AC-4203.6 데스크 길은 readSnapshotMarks({ desk: true })·readDoctorLines()·saveSnapshots(rows, { desk: true })를 쓴다', async () => {
    h.world.role = 'desk'
    await opened()
    await untilDone()
    expect(h.readSnapshotMarks).toHaveBeenCalledTimes(1)
    expect(h.readSnapshotMarks).toHaveBeenCalledWith({ desk: true })
    expect(h.readDoctorLines).toHaveBeenCalledWith()
    expect(h.saveSnapshots.mock.calls.length).toBeGreaterThan(0)
    for (const call of h.saveSnapshots.mock.calls) expect(call).toEqual([expect.any(Array), { desk: true }])
  })

  it('AC-4203.6 표시 읽기가 실패하면 통째 저장 일만 빠지고 지금 일은 그대로 돈다', async () => {
    h.readSnapshotMarks.mockRejectedValue(new Error('표 없음'))
    await opened()
    await untilDone()
    expect(h.saveSnapshots).not.toHaveBeenCalled()
    expect(h.requestSections).not.toHaveBeenCalled()
    expect(h.world.sent.filter((call) => call.kind === 'rpc' && call.name === 'save_revenue_range').length).toBeGreaterThan(0)
  })

  it.each<[string, () => void, boolean]>([
    ['보는 중(useReadOnly 참)', () => {}, true],
    ['보기 쿠키가 있음', () => void (cookie = 'ssk_view=33333333-3333-4333-8333-333333333333'), false],
    ['확장 통로가 없음', () => void delete (globalThis as { chrome?: unknown }).chrome, false],
  ])('AC-4203.6 %s이면 통째 저장 세 칸도 부르지 않는다', async (_name, arrange, viewing) => {
    arrange()
    await opened(
      viewing ? (
        <ViewingProvider viewing={{ hospitalId: '22222222-2222-4222-8222-222222222222', name: '다라 정형외과의원' }}>
          <AutoUpload />
        </ViewingProvider>
      ) : (
        <AutoUpload />
      ),
    )
    await settled()
    expect(h.readSnapshotMarks).not.toHaveBeenCalled()
    expect(h.readDoctorLines).not.toHaveBeenCalled()
    expect(h.readStayCodes).not.toHaveBeenCalled()
    expect(h.saveSnapshots).not.toHaveBeenCalled()
    expect(h.world.sent).toEqual([])
  })
})

// 환자가 머문 시간 카드의 고른 처방 코드(spec new-stay AC-10906.3): 원장 · 데스크 길 모두 같은 읽기(readStayCodes — 데스크는 읽기 정책)로
// 고른 코드를 읽어 board 묻기에 싣는다. 읽기가 실패하면 통째 저장 일만 빠진다. 코드는 지어낸 값이다
describe('AC-10906.3 AutoUpload — 원장 길 · 데스크 길의 고른 처방 코드', () => {
  it.each<['owner' | 'desk']>([['owner'], ['desk']])('AC-10906.3 %s 길은 readStayCodes()로 고른 코드를 읽어 board 묻기마다 볼 · 뺄 코드로 싣는다', async (role) => {
    h.world.role = role
    h.readStayCodes.mockResolvedValue([
      { kind: 'view', code: 'PT101' },
      { kind: 'skip', code: 'MT20' },
    ])
    await opened()
    await untilDone()
    expect(h.readStayCodes).toHaveBeenCalledTimes(1)
    expect(h.readStayCodes).toHaveBeenCalledWith()
    expect(h.requestBoard).toHaveBeenCalled()
    for (const call of h.requestBoard.mock.calls as unknown as [unknown, { stay?: unknown }][]) {
      expect(call[1].stay).toEqual({ view: ['PT101'], skip: ['MT20'] })
    }
  })

  it('AC-10906.3 고른 코드 읽기가 실패하면 통째 저장 일만 빠지고 지금 일은 그대로 돈다', async () => {
    h.readStayCodes.mockRejectedValue(new Error('표 없음'))
    await opened()
    await untilDone()
    expect(h.readStayCodes).toHaveBeenCalledTimes(1)
    expect(h.saveSnapshots).not.toHaveBeenCalled()
    expect(h.requestSections).not.toHaveBeenCalled()
    expect(h.requestBoard).not.toHaveBeenCalled()
    expect(h.world.sent.filter((call) => call.kind === 'rpc' && call.name === 'save_revenue_range').length).toBeGreaterThan(0)
  })
})
