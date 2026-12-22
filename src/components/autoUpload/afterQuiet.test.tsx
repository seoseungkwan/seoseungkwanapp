// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runQuiet } from '@/components/quiet/quietRun'
import { eachDay, monthRange } from '@/lib/analytics/dates'
import { snapshotTasks } from '@/lib/autoUpload/plan'
import { BridgeError } from '@/lib/bridge/protocol'
import type { SavedSalesMark, UploadReport } from '@/lib/storage/autoUpload'
import type { SaveInput } from '@/components/stats/useStatsData'
import type { BridgeState } from '@/types/bridge'
import type { DateRange } from '@/types/dates'
import type { InjWeekMark, InjWeekSaveRow } from '@/types/injWeek'
import type { DayPayload, MonthPayload } from '@/types/payload'
import type { RevenueDaysResult } from '@/types/revenue'
import type { SnapshotKey, SnapshotMark, SnapshotPart, SnapshotRow } from '@/types/snapshot'
import type { StatsLoaded } from '@/types/stats'
import { AutoUpload, START_DELAY_MS } from './AutoUpload'

// 조용한 쪽이 먼저 돈 날의 로그인한 PC (specs/quiet-upload AC-18204.4·AC-18204.5).
// 진짜 runQuiet · AutoUpload · runUpload를 서버 한 벌(기억 속 표)에 이어 돌린다. 저장소 함수 · 도우미 통로 · Worker 답 · 저장 줄 만들기만 가짜다.
// 날짜 · 숫자 · 열쇠 · 요양기관번호는 모두 지어낸 값이다
vi.setConfig({ testTimeout: 60_000 })

const TODAY = '2026-12-22'
const Y = '2026-12-21'
const KEY = 'f'.repeat(64)

// ── 서버 한 벌: 두 길(열쇠 · 로그인)이 같은 표를 읽고 쓴다
const server = vi.hoisted(() => ({
  through: null as string | null,
  lease: null as string | null,
  sales: new Map<string, unknown>(),
  covered: [] as { from: string; to: string }[],
  inj: new Map<string, unknown>(),
  snaps: new Map<string, unknown>(),
  reports: [] as { error: string | null; done: boolean }[],
  apptReads: 0,
}))
const { marksOf, openHelper, requestLoad, requestInjWeek } = vi.hoisted(() => ({
  marksOf: vi.fn(),
  openHelper: vi.fn(),
  requestLoad: vi.fn(),
  requestInjWeek: vi.fn(),
}))
const upload = vi.hoisted(() => ({
  plan: async () => ({ months: 2, throughDay: server.through }),
  claim: async (tab: string) => {
    if (server.lease !== null && server.lease !== tab) return false
    server.lease = tab
    return true
  },
  report: async (tab: string, report: UploadReport) => {
    if (server.lease !== tab) return
    if (report.through !== null) server.through = report.through
    if (report.done) server.lease = null
    server.reports.push({ error: report.error, done: report.done })
  },
  sales: async () => [...server.sales.values()],
  coverage: async () => [...server.covered],
  marks: async () => ({ days: [], months: [] }),
}))
vi.mock('@/lib/storage/autoUpload', async (real) => ({
  ...(await real<typeof import('@/lib/storage/autoUpload')>()),
  readMyUploadPlan: upload.plan,
  claimUpload: upload.claim,
  reportUpload: upload.report,
  readSavedSalesDays: upload.sales,
  readStatsMarks: upload.marks,
  withDeskQty: (read: unknown) => read,
}))
vi.mock('@/lib/storage/deskUpload', () => ({
  readDeskUploadPlan: upload.plan,
  deskClaimUpload: upload.claim,
  deskReportUpload: upload.report,
  readDeskSalesMarks: upload.sales,
  readDeskCoverage: upload.coverage,
  readDeskStatsMarks: upload.marks,
}))
vi.mock('@/lib/storage/stats', async (real) => ({
  ...(await real<typeof import('@/lib/storage/stats')>()),
  readCoverage: upload.coverage,
  saveStats: async (input: SaveInput) => {
    if (input.covered !== null) server.covered.push(input.covered)
    return { saved: 1 }
  },
}))
vi.mock('@/lib/storage/revenue', () => ({
  createRevenueStore: () => ({
    saveRange: async (_range: DateRange, result: RevenueDaysResult) => {
      for (const mark of marksOf(result) as SavedSalesMark[]) server.sales.set(mark.date, mark)
    },
  }),
}))
vi.mock('@/lib/storage/injWeeks', () => ({
  readInjWeekMarks: async () => [...server.inj.values()],
  saveInjWeeks: async (rows: readonly InjWeekSaveRow[]) => {
    for (const row of rows) server.inj.set(`${row.month}|${row.grp}`, { month: row.month, grp: row.grp, loadedTo: row.loaded_to } satisfies InjWeekMark)
    return { saved: rows.length }
  },
}))
vi.mock('@/lib/storage/snapshots', () => ({
  readSnapshotMarks: async () => [...server.snaps.values()],
  saveSnapshots: async (rows: readonly SnapshotRow[]) => {
    for (const { key, part, asOf, sig, span } of rows) server.snaps.set(`${key}|${part}`, { key, part, asOf, sig, span, updatedAt: new Date().toISOString() } satisfies SnapshotMark)
    return { saved: rows.length }
  },
}))
vi.mock('@/lib/storage/doctorLines', () => ({ readDoctorLines: async () => [] }))
vi.mock('@/lib/storage/stayCodes', () => ({ readStayCodes: async () => [] }))
vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice: async () => null }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: async () => [] }))
vi.mock('@/lib/storage/sunap', () => ({ loadSunapSettings: async () => ({ blockGroup: null, ptGroup: null }) }))
vi.mock('@/lib/storage/statsRxGroups', () => ({
  listStatsRxGroups: async () => [{ id: '44444444-4444-4444-8444-444444444444', name: '가짜 주사', codes: ['IN100'], sortOrder: 0 }],
}))
vi.mock('@/lib/storage/calendar', () => ({
  listAppts: async () => {
    server.apptReads += 1
    return []
  },
}))
// 예약 탭을 쓰는 병원(조용한 쪽은 통째 저장을 하지 않는다, AC-18205.6). 오늘 줄은 방금 저장된 것으로 둔다
vi.mock('@/lib/storage/keyClient', () => ({ keyClient: () => ({ flags: async () => ({ hasAppts: true, todayFresh: true }) }) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { getSession: async () => ({ data: { session: null } }) } }) }))
vi.mock('@/lib/helperLink/connect', () => ({ openHelper, canReachHelper: async () => true }))
vi.mock('./keyIssue', () => ({ giveUploadKey: async () => {} }))
vi.mock('@/workers/statsClient', () => ({
  createStatsWorker: () => ({ postMessage: vi.fn(), terminate: vi.fn() }),
  requestLoad,
  requestInjWeek,
  requestSections: async () => ({ kind: 'ready' }),
  requestSplit: async () => ({ kind: 'none' }),
  requestBoard: async () => ({ v: 1 }),
  toBoardAppts: () => [],
}))
vi.mock('@/components/stats/snapshot/forSave', async (real) => {
  const row = (key: string, part: string, asOf: string, span: object, sig: string) => ({ key, part, asOf, span, sig, body: { v: 1 } })
  type Args = { job: { key: string; span: object }; asOf: string; sig: string; read: DateRange }
  const whole = (read: DateRange) => ({ ...read, prevFrom: null, prevTo: null })
  return {
    ...(await real<typeof import('@/components/stats/snapshot/forSave')>()),
    keyRows: ({ job, asOf, sig }: Args) => [row(job.key, 'bit', asOf, job.span, sig)],
    boardRow: ({ job, asOf, sig }: Args) => row(job.key, 'board', asOf, job.span, sig),
    reportRow: ({ read, sig }: Args) => row('all', 'report', read.to, whole(read), sig),
    wideRow: ({ read, sig }: Args) => row('all', 'wide', read.to, whole(read), sig),
  }
})

// ── 도우미(0.29.0): 통로를 열 때마다 센다. drop = 도우미가 끊음(비킴)
type Lane = { opts: { allowPrompt: boolean; onState?: (state: BridgeState) => void }; reads: DateRange[]; drop(): void }
let lanes: Lane[] = []
let onStream: (lane: Lane, range: DateRange) => 'answer' | 'hold' = () => 'answer'
const quietLanes = () => lanes.filter((lane) => lane.opts.allowPrompt)
const personLanes = () => lanes.filter((lane) => !lane.opts.allowPrompt)
const readsOf = (list: readonly Lane[]) => list.flatMap((lane) => lane.reads)

function helper(opts: Lane['opts']) {
  const waiting = new Set<(error: Error) => void>()
  let gone = false
  const lane: Lane = {
    opts,
    reads: [],
    drop() {
      gone = true
      opts.onState?.('disconnected')
      for (const reject of [...waiting]) reject(new BridgeError('E-BRIDGE-DISCONNECTED'))
    },
  }
  lanes.push(lane)
  const answer = <T,>(value: T): Promise<T> => (gone ? Promise.reject(new BridgeError('E-BRIDGE-DISCONNECTED')) : Promise.resolve(value))
  return {
    hello: () => answer({ state: 'ready', helperVersion: '0.29.0' }),
    call: (cmd: string, args: { uploadKey?: string; from: string; to: string }) =>
      answer(
        cmd === 'bit.check'
          ? { steps: [], registered: true, institutionCode: '19990001', ...(args.uploadKey === undefined ? {} : { uploadKey: KEY }) }
          : { days: eachDay({ from: args.from, to: args.to }).map((date) => ({ date, unconfirmed: false })), codes: [], dayCodes: [] },
      ),
    stream: (_cmd: string, range: DateRange) => {
      lane.reads.push({ from: range.from, to: range.to })
      if (onStream(lane, range) === 'hold') return new Promise((_, reject) => waiting.add(reject))
      return answer({ id: `s-${range.from}`, count: 1 })
    },
    close: () => {
      gone = true
    },
  }
}

const payload = { schemaVersion: 2, quality: 'valid', partial: false, totals: { patients: 1, newPatients: 1, returning: 0, unknown: 0 }, rx: [], groups: [], revisit: { cohort: 0, within7: 0, within14: 0, within30: 0, after30: 0 } }
const loaded = (req: DateRange, quality = 'valid') =>
  ({
    range: { from: req.from, to: req.to },
    covered: { from: req.from, to: req.to },
    quality,
    checks: { noChart: 0, duplicate: 0, noFirst: 0 },
    months: [{ ...payload, month: req.to.slice(0, 7), regions: [] } as unknown as MonthPayload],
    days: [{ ...payload, day: req.to } as unknown as DayPayload],
    report: { daily: [], monthly: [] },
  }) as StatsLoaded
const CELL = { days: 1, fresh: 1, freshInj: 1, again: 0, againInj: 0, amount: 1000 }
const injPage = (month: string) => {
  const last = monthRange(month).to
  const to = last < Y ? last : Y
  return { month: { month, from: `${month}-01`, to, last, weeks: [], doctors: [{ name: '가짜 원장', weeks: [], total: CELL }], total: CELL }, previous: null, fates: [], fees: null }
}

const snapKeys = (part: SnapshotPart) => [...server.snaps.values()].map((mark) => mark as SnapshotMark).filter((mark) => mark.part === part).map((mark) => mark.key)
const ALL_KEYS: SnapshotKey[] = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12', 'q12m', 'q30d', 'q7d', 'q90d', 'ytd']

/** 로그인한 PC에서 웹앱을 연다(탭 하나). 15초 뒤부터 저절로 올리기가 돈다 */
async function openApp() {
  const view = render(<AutoUpload />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(START_DELAY_MS)
  })
  await act(async () => {
    for (let i = 0; i < 2_000; i++) await Promise.resolve()
  })
  return view
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(new Date(`${TODAY}T01:00:00Z`)) // 한국 10:00
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  sessionStorage.clear()
  localStorage.clear()
  // 그제까지는 다 올라와 있고, 주사 현황 · 통째 저장은 아직 없다
  const { marksOfResult } = await import('@/lib/autoUpload/plan')
  marksOf.mockImplementation(marksOfResult)
  Object.assign(server, { through: '2026-12-20', lease: null, covered: [{ from: '2026-10-01', to: '2026-12-20' }], reports: [], apptReads: 0 })
  server.sales = new Map(eachDay({ from: '2026-10-01', to: '2026-12-20' }).map((date) => [date, { date, dayCodes: true, unconfirmed: false, roughTotal: null }]))
  server.inj = new Map()
  server.snaps = new Map()
  lanes = []
  onStream = () => 'answer'
  openHelper.mockImplementation(helper)
  requestLoad.mockReset().mockImplementation(async (_worker: unknown, req: DateRange) => loaded(req))
  requestInjWeek.mockReset().mockImplementation(async (_worker: unknown, req: { months: string[] }) => ({ kind: 'ready', range: { from: '2026-09-01', to: Y }, available: [...req.months], pages: req.months.map(injPage) }))
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  delete (document as { visibilityState?: unknown }).visibilityState
})

describe('AC-18204.4 조용한 쪽이 먼저 돈 날의 로그인한 PC', () => {
  it('AC-18204.4 조용한 쪽이 어제까지 다 올린 뒤에도 그날 로그인한 PC가 예약까지 읽어 통째 저장을 한다', async () => {
    await runQuiet()
    expect(server.through).toBe(Y)
    expect(server.lease).toBeNull()
    expect(server.inj.size).toBe(3)
    expect(server.snaps.size).toBe(0)
    expect(server.apptReads).toBe(0)

    await openApp()
    expect(server.apptReads).toBe(2)
    expect(snapKeys('bit').sort()).toEqual(ALL_KEYS)
    expect(snapKeys('board').sort()).toEqual(ALL_KEYS)
    expect(server.reports.at(-1)).toEqual({ error: null, done: true })
    // 조용한 쪽이 이미 한 일(매출 · 통계 · 주사 현황)은 다시 읽지 않는다: 6달 · 2년 읽기 둘뿐
    expect(readsOf(personLanes()).map((read) => read.to)).toEqual([Y, '2026-11-30'])
  })

  it('AC-18204.4 조용한 쪽이 주사 현황 도중 사람에게 비키면 잡음을 놓고, 로그인한 PC가 그 일을 이어서 한다', async () => {
    onStream = (lane) => {
      // 조용한 쪽의 두 번째 읽기(첫 읽기 = 통계 조각)가 주사 현황이다. 읽는 도중 도우미가 끊는다
      if (!lane.opts.allowPrompt || readsOf(quietLanes()).length < 2) return 'answer'
      queueMicrotask(() => lane.drop())
      return 'hold'
    }
    await runQuiet()
    expect(server.through).toBe(Y)
    expect(server.inj.size).toBe(0)
    expect(server.lease).toBeNull()
    expect(server.reports.at(-1)).toEqual({ error: null, done: true })
    const before = quietLanes().length

    await openApp()
    expect([...server.inj.keys()].sort()).toEqual(['2026-10', '2026-11', '2026-12'].map((month) => expect.stringContaining(month)))
    expect(snapKeys('bit')).toHaveLength(ALL_KEYS.length)
    expect(quietLanes()).toHaveLength(before)
  })
})

describe('AC-18204.5 이미 새것이면 도우미에 붙지 않는다', () => {
  it('AC-18204.5 새 도우미로 다 저장한 뒤 다른 탭에서 처음 열면 서버 표시만 읽고 통로를 열지 않는다', async () => {
    await runQuiet()
    await openApp()
    cleanup()
    const before = lanes.length
    sessionStorage.clear() // 다른 탭이다
    await openApp()
    expect(lanes).toHaveLength(before)
    // 저장 표시가 새 도우미 서명이라 할 일이 없는 것이지, 표시가 없어서가 아니다
    const sig = (server.snaps.get('q7d|bit') as SnapshotMark).sig
    expect(snapshotTasks(TODAY, { sig, marks: [...server.snaps.values()] as SnapshotMark[] })).toEqual([])
  })

  it('AC-18204.5 새것이 되지 않는 병원(비트 자료 확인 필요)도 같은 탭에서는 그날 한 번만 무거운 읽기를 한다. 다음 날은 다시 한다', async () => {
    await runQuiet()
    server.inj = new Map()
    requestLoad.mockImplementation(async (_worker: unknown, req: DateRange) => loaded(req, 'incomplete'))
    await openApp()
    const first = readsOf(personLanes()).length
    expect(first).toBeGreaterThan(0)
    cleanup()
    await openApp() // 새로 고침
    expect(readsOf(personLanes())).toHaveLength(first)

    cleanup()
    vi.setSystemTime(new Date('2026-12-23T01:00:00Z'))
    await openApp()
    expect(readsOf(personLanes()).length).toBeGreaterThan(first)
  })

  it('AC-18204.5 도우미가 도중에 꺼져 못 끝낸 날은 끝까지 돈 것이 아니다: 새로 고치면 남은 일을 한다', async () => {
    await runQuiet()
    onStream = (lane) => {
      queueMicrotask(() => lane.drop())
      return 'hold'
    }
    await openApp()
    expect(server.reports.at(-1)).toEqual({ error: 'E-BRIDGE-DISCONNECTED', done: true })
    expect(server.snaps.size).toBe(0)
    cleanup()
    onStream = () => 'answer'
    await openApp() // 새로 고침
    expect(snapKeys('bit')).toHaveLength(ALL_KEYS.length)
  })
})
