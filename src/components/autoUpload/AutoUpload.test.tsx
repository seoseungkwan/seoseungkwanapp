// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enterScreen, leaveScreen, wantsLane } from '@/components/claim/bitLane'
import { ViewingProvider } from '@/components/shell/viewing'
import { pickKeyOf } from '@/components/stats/pickSet'
import { groupKey } from '@/components/stats/treatmentView'
import { addDays, addMonths, monthOf, monthRange, todayInKorea } from '@/lib/analytics/dates'
import { fakeLoopback } from '@/lib/helperLink/fakeHelper.test.data'
import { onSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import type { DateRange } from '@/types/dates'
import type { InjWeekView } from '@/types/injWeek'
import type { DayPayload, MonthPayload } from '@/types/payload'
import type { StatsLoaded } from '@/types/stats'
import { AutoUpload, CUT_RETRIES, DAY_CHECK_MS, START_DELAY_MS } from './AutoUpload'

// 저절로 올리기 — 앱 틀 자리(spec admin-view REQ-8021 AC-8021.1·AC-8024.7, design.md '저절로 올리기 — 돌리기', spec inj-save AC-8204.6, spec inj-group AC-8303.2).
// 진짜 Supabase·도우미·Worker에 붙지 않는다: supabaseBrowser·connectScreenBridge·createStatsWorker·requestLoad·requestInjWeek를 가짜로 바꾸고
// 주사치료 현황 저장소(lib/storage/injWeeks — 원장·데스크 부르기 모양은 그 파일 시험이 본다)와 고른 묶음 읽기(lib/storage/injGroup)는 어떤 인자로 불렀는지만 본다.
// 어느 함수·표를 불렀는지만 본다. 날짜·숫자·요양기관번호는 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

type Role = 'owner' | 'desk' | 'none'
type Sent = { kind: 'rpc'; name: string; args: unknown } | { kind: 'from'; name: string; op: string }

const { supabaseBrowser, getSession, connectScreenBridge, createStatsWorker, requestLoad, requestInjWeek, readInjWeekMarks, saveInjWeeks, readInjGroupChoice, world } = vi.hoisted(() => {
  // userId = 로그인 세션 사용자(기본 없음), sessionFail = 세션 읽기가 던짐(spec treat-cohort AC-2573.3)
  const world = { role: 'owner' as 'owner' | 'desk' | 'none', sent: [] as Sent[], bridges: 0, rxRows: [] as unknown[], throughDay: null as string | null, userId: null as string | null, sessionFail: false }
  const PLAN = () => [{ months: 2, through_day: world.throughDay }]
  const rpcData = (name: string): unknown => {
    if (name === 'my_auto_upload_plan') return world.role === 'owner' ? PLAN() : []
    if (name === 'desk_upload_plan') return world.role === 'desk' ? PLAN() : []
    if (name === 'claim_auto_upload' || name === 'desk_claim_upload') return true
    if (name.startsWith('desk_') && name.includes('marks')) return []
    if (name === 'desk_stats_coverage') return []
    return null
  }
  // 진짜 빌더처럼 사슬로 부르고 await할 때 답한다
  const chain = (reply: () => unknown) => {
    const query: Record<string, unknown> = {}
    for (const method of ['select', 'gte', 'lte', 'order', 'range', 'eq']) query[method] = () => query
    query.maybeSingle = () => Promise.resolve({ data: null, error: null, status: 200 })
    query.then = (ok: (value: unknown) => unknown, bad: (reason: unknown) => unknown) =>
      Promise.resolve({ data: reply(), error: null, status: 200 }).then(ok, bad)
    return query
  }
  const getSession = vi.fn(async () => {
    if (world.sessionFail) throw new Error('세션 읽기 실패')
    return { data: { session: world.userId === null ? null : { user: { id: world.userId } } }, error: null }
  })
  const client = {
    auth: { getSession },
    rpc: (name: string, args?: unknown) => {
      world.sent.push({ kind: 'rpc', name, args })
      return chain(() => rpcData(name))
    },
    from: (name: string) => ({
      select: () => {
        world.sent.push({ kind: 'from', name, op: 'select' })
        return chain(() => (name === 'stats_rx_groups' ? world.rxRows : []))
      },
      upsert: () => {
        world.sent.push({ kind: 'from', name, op: 'upsert' })
        return chain(() => null)
      },
      insert: () => {
        world.sent.push({ kind: 'from', name, op: 'insert' })
        return chain(() => null)
      },
    }),
  }
  const supabaseBrowser = vi.fn(() => client)
  const connectScreenBridge = vi.fn(() => {
    world.bridges += 1
    return {
      hello: vi.fn(async () => ({ state: 'ready', helperVersion: '0.13.2', extensionVersion: '0.1.0', helperUpdateAvailable: false })),
      call: vi.fn(async (command: string, args: { from: string; to: string }) => {
        if (command === 'bit.check') return { steps: [{ name: 'find', ok: true }], registered: true, institutionCode: '19990001' }
        const days: unknown[] = []
        for (let day = new Date(`${args.from}T00:00:00Z`); day <= new Date(`${args.to}T00:00:00Z`); day.setUTCDate(day.getUTCDate() + 1)) {
          days.push({ date: day.toISOString().slice(0, 10), unconfirmed: false })
        }
        return { days, codes: [], dayCodes: [] }
      }),
      stream: vi.fn(async () => ({ id: 's-1', count: 1 })),
      close: vi.fn(),
    }
  })
  const createStatsWorker = vi.fn(() => ({ postMessage: vi.fn(), terminate: vi.fn() }))
  const requestLoad = vi.fn()
  const requestInjWeek = vi.fn()
  const readInjWeekMarks = vi.fn()
  const saveInjWeeks = vi.fn()
  const readInjGroupChoice = vi.fn()
  return { supabaseBrowser, getSession, connectScreenBridge, createStatsWorker, requestLoad, requestInjWeek, readInjWeekMarks, saveInjWeeks, readInjGroupChoice, world }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))
vi.mock('@/lib/bridge/workerSink', () => ({ connectScreenBridge }))
vi.mock('@/workers/statsClient', () => ({ createStatsWorker, requestLoad, requestInjWeek }))
vi.mock('@/lib/storage/injWeeks', () => ({ readInjWeekMarks, saveInjWeeks, readInjWeeks: vi.fn() }))
vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice, saveInjGroupChoice: vi.fn() }))
vi.mock('@/lib/storage/snapshots', () => ({ readSnapshotMarks: vi.fn(() => Promise.reject(new Error('표 없음'))), readSnapshots: vi.fn(), saveSnapshots: vi.fn() })) // 통째 저장 일은 빠짐(AutoUpload.snapshot.test.tsx가 봄)
// 달마다 통째 저장 방식 기억(spec snap-split AC-10305.1): 진짜 snapModeOf를 감싸 어떤 사용자 id로 만들었는지 · 무슨 달을 읽었는지만 적는다
const { snapModeCalls } = vi.hoisted(() => ({ snapModeCalls: [] as { userId: string | null; reads: string[] }[] }))
vi.mock('./snapMode', async (importOriginal) => {
  const real = await importOriginal<typeof import('./snapMode')>()
  return {
    ...real,
    snapModeOf: (userId: string | null, storage?: Parameters<typeof real.snapModeOf>[1]) => {
      const mode = real.snapModeOf(userId, storage)
      const call = { userId, reads: [] as string[] }
      snapModeCalls.push(call)
      return { read: (month: string) => (call.reads.push(month), mode.read(month)), write: mode.write }
    },
  }
})
// 고른 처방 읽기(spec rx-month-once AC-4304.4)는 어떤 인자로 몇 번 불렀는지만 본다(stats_rx_picks 읽기 모양은 lib/storage/rxPicks 시험이 본다).
// 기본은 고른 처방 없음([])
const { readRxPicks } = vi.hoisted(() => ({ readRxPicks: vi.fn() }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks, addRxPick: vi.fn(), removeRxPick: vi.fn(), clearRxPicks: vi.fn() }))
const { giveUploadKey } = vi.hoisted(() => ({ giveUploadKey: vi.fn() }))
vi.mock('./keyIssue', () => ({ giveUploadKey }))
beforeEach(() => {
  giveUploadKey.mockReset().mockResolvedValue(undefined)
  readRxPicks.mockReset()
  readRxPicks.mockResolvedValue([])
})

const KEY = '33333333-3333-4333-8333-333333333333'
// 비트 답(가짜): 읽은 기간의 끝 날 줄과 10월 달 줄 하나. 숫자는 저장 검사를 지나는 가장 작은 값이다
const dayRow = (day: string) =>
  ({
    schemaVersion: 2,
    quality: 'valid',
    day,
    partial: false,
    totals: { patients: 1, newPatients: 1, returning: 0, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 0, within7: 0, within14: 0, within30: 0, after30: 0 },
  }) as unknown as DayPayload
const monthRow = (month: string) =>
  ({
    schemaVersion: 2,
    quality: 'valid',
    month,
    partial: false,
    totals: { patients: 1, newPatients: 1, returning: 0, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 0, within7: 0, within14: 0, within30: 0, after30: 0 },
    regions: [],
  }) as unknown as MonthPayload
const view = (_worker: unknown, req: DateRange): StatsLoaded => ({
  range: { from: req.from, to: req.to },
  covered: { from: req.from, to: req.to },
  quality: 'valid',
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  months: [monthRow('2026-10')],
  days: [dayRow(req.to)],
  report: { daily: [], monthly: [] },
})
// 주사치료 현황 답(가짜): 물은 달마다 장 하나(원장님 이름·숫자만)
const CELL = { days: 1, fresh: 1, freshInj: 1, again: 0, againInj: 0, amount: 1000 }
const injView = (_worker: unknown, req: { months: string[] }): InjWeekView => ({
  kind: 'ready',
  range: { from: '2026-01-01', to: '2026-12-31' },
  available: [...req.months],
  pages: req.months.map((month) => ({
    month: { month, from: `${month}-01`, to: `${month}-28`, last: `${month}-28`, weeks: [], doctors: [{ name: '가짜 원장', weeks: [], total: CELL }], total: CELL },
    previous: null,
    fates: [],
    fees: null,
  })),
})

let cookie = ''
let visibility: DocumentVisibilityState = 'visible'
let consoleSpies: ReturnType<typeof vi.spyOn>[] = []

function as(role: Role) {
  world.role = role
}
const rpcNames = () => world.sent.filter((call) => call.kind === 'rpc').map((call) => call.name)
const tablesTouched = () => world.sent.filter((call) => call.kind === 'from').map((call) => `${call.name}.${(call as { op: string }).op}`)

async function opened(ui = <AutoUpload />) {
  const result = render(ui)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(START_DELAY_MS)
  })
  return result
}
// 저절로 올리기는 기다리는 시계가 없다(가짜 통로·Worker는 바로 답한다). 남은 약속이 다 풀리게 몇 번 돌린다
async function settled() {
  await act(async () => {
    for (let i = 0; i < 50; i++) await Promise.resolve()
    await vi.advanceTimersByTimeAsync(0)
    for (let i = 0; i < 50; i++) await Promise.resolve()
  })
}
async function untilReport(done = true) {
  await vi.waitFor(
    () => {
      const reports = world.sent.filter((call) => call.kind === 'rpc' && (call.name === 'report_auto_upload' || call.name === 'desk_report_upload'))
      expect(reports.some((call) => (call as { args: { p_done: boolean } }).args.p_done === done)).toBe(true)
    },
    { timeout: 30_000, interval: 10 },
  )
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  world.sent = []
  world.bridges = 0
  as('owner')
  cookie = ''
  visibility = 'visible'
  Object.defineProperty(document, 'cookie', { configurable: true, get: () => cookie, set: () => {} })
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  ;(globalThis as { chrome?: unknown }).chrome = { runtime: {} }
  requestLoad.mockReset()
  requestLoad.mockImplementation(async (worker: unknown, req: DateRange) => view(worker, req))
  world.rxRows = []
  world.throughDay = null
  world.userId = null
  world.sessionFail = false
  getSession.mockClear()
  localStorage.clear()
  requestInjWeek.mockReset()
  requestInjWeek.mockImplementation(async (worker: unknown, req: { months: string[] }) => injView(worker, req))
  readInjWeekMarks.mockReset()
  readInjWeekMarks.mockResolvedValue([])
  saveInjWeeks.mockReset()
  saveInjWeeks.mockResolvedValue({ saved: 3 })
  readInjGroupChoice.mockReset()
  readInjGroupChoice.mockResolvedValue(null)
  connectScreenBridge.mockClear()
  createStatsWorker.mockClear()
  supabaseBrowser.mockClear()
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name))
})

afterEach(() => {
  cleanup()
  // 확인 창·알림·console은 없다
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  vi.useRealTimers()
  delete (globalThis as { chrome?: unknown }).chrome
})

describe('AC-8021.1 AutoUpload — 아무것도 그리지 않고, 조건이 다 참일 때만 돈다', () => {
  it('AC-8021.1 빈 자리를 그린다(글·요소 없음)', async () => {
    const { container } = await opened()
    expect(container.innerHTML).toBe('')
    await untilReport()
    expect(container.innerHTML).toBe('')
  })

  it('AC-8021.1 연 뒤 15초 전에는 아무것도 부르지 않고, 15초가 지나면 계획을 읽는다', async () => {
    render(<AutoUpload />)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_DELAY_MS - 1)
    })
    expect(world.sent).toEqual([])
    expect(supabaseBrowser).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1)
    })
    await vi.waitFor(() => expect(rpcNames()[0]).toBe('my_auto_upload_plan'))
    await untilReport()
  })

  it('AC-8021.1 15초 전에 앱 틀을 떠나면 아무것도 부르지 않는다', async () => {
    const { unmount } = render(<AutoUpload />)
    unmount()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_DELAY_MS * 2)
    })
    await settled()
    expect(world.sent).toEqual([])
  })

  it('AC-8021.1 보는 중(useReadOnly 참)이면 아무것도 부르지 않는다', async () => {
    await opened(
      <ViewingProvider viewing={{ hospitalId: '22222222-2222-4222-8222-222222222222', name: '다라 정형외과의원' }}>
        <AutoUpload />
      </ViewingProvider>,
    )
    await settled()
    expect(world.sent).toEqual([])
    expect(connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-8021.1 보기 쿠키가 있으면 아무것도 부르지 않는다', async () => {
    cookie = `ssk_view=${KEY}`
    await opened()
    await settled()
    expect(world.sent).toEqual([])
    expect(connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-8021.1 탭이 숨어 있으면 보일 때까지 기다린 뒤에 돈다', async () => {
    visibility = 'hidden'
    await opened()
    await settled()
    expect(world.sent).toEqual([])
    visibility = 'visible'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await vi.waitFor(() => expect(rpcNames()[0]).toBe('my_auto_upload_plan'))
    await untilReport()
  })

  it('AC-8021.1 확장 통로(chrome.runtime)가 없는 PC면 계획도 읽지 않는다', async () => {
    delete (globalThis as { chrome?: unknown }).chrome
    await opened()
    await settled()
    expect(world.sent).toEqual([])
    expect(connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-8021.1 원장 계획·데스크 계획이 둘 다 없으면(승인 전·다른 계정) 그 둘만 읽고 도우미에 붙지 않는다', async () => {
    as('none')
    await opened()
    await vi.waitFor(() => expect(rpcNames()).toEqual(['my_auto_upload_plan', 'desk_upload_plan']))
    await settled()
    expect(rpcNames()).toEqual(['my_auto_upload_plan', 'desk_upload_plan'])
    expect(tablesTouched()).toEqual([])
    expect(connectScreenBridge).not.toHaveBeenCalled()
  })
})

// 확장 없이 바로 잇기(spec helper-direct AC-10804.5): 뒤에서 도는 저절로 올리기는 크롬 허용을 묻지 않는다.
// 허용됨(granted)이면 바로 잇기로 열고, 아직 안 물음(prompt)·막힘(denied)이면 계획도 읽지 않는다(크롬 묻는 창이 뜨지 않게 창구를 열지 않음)
describe('AC-10804.5 확장 없이 바로 잇기', () => {
  it('AC-10804.5 확장이 없고 크롬 허용이 granted면 허용을 묻지 않은 채(allowPrompt 거짓) 바로 잇기로 열어 올린다', async () => {
    delete (globalThis as { chrome?: unknown }).chrome
    const loopback = fakeLoopback('granted')
    try {
      await opened()
      await untilReport()
      expect(connectScreenBridge).toHaveBeenCalledTimes(1)
      expect(connectScreenBridge.mock.calls[0]).toEqual([
        { runtime: undefined, worker: createStatsWorker.mock.results[0].value, direct: 'granted', allowPrompt: false, retryBusy: false },
      ])
      expect(loopback.request).not.toHaveBeenCalled()
    } finally {
      loopback.restore()
    }
  })

  it.each(['prompt', 'denied'] as const)('AC-10804.5 확장이 없고 크롬 허용이 %s면 계획도 읽지 않고 통로도 열지 않는다', async (state) => {
    delete (globalThis as { chrome?: unknown }).chrome
    const loopback = fakeLoopback(state)
    try {
      await opened()
      await settled()
      expect(world.sent).toEqual([])
      expect(connectScreenBridge).not.toHaveBeenCalled()
      expect(loopback.request).not.toHaveBeenCalled()
    } finally {
      loopback.restore()
    }
  })
})

describe('AC-8021.1·AC-8024.7 원장 길 · 데스크 길', () => {
  it('AC-8021.1 원장이면 지금 읽기·저장 길로 올린다(데스크 함수는 부르지 않는다)', async () => {
    await opened()
    await untilReport()
    const names = rpcNames()
    expect(names[0]).toBe('my_auto_upload_plan')
    expect(names).toContain('claim_auto_upload')
    expect(names.filter((name) => name === 'save_revenue_range')).toHaveLength(3)
    expect(names.some((name) => name.startsWith('desk_'))).toBe(false)
    expect(tablesTouched()).toEqual(expect.arrayContaining(['sales_days.select', 'stats_coverage.select', 'stats_days.select', 'stats_months.select']))
    expect(tablesTouched()).toEqual(expect.arrayContaining(['stats_months.upsert', 'stats_days.upsert', 'stats_coverage.insert']))
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(createStatsWorker).toHaveBeenCalledTimes(1)
    // 뒤에서 도는 일이라 '다른 창'이면 다시 붙지 않는다(specs/bridge-busy AC-16102.3)
    expect(connectScreenBridge.mock.calls[0]).toEqual([
      { runtime: {}, worker: createStatsWorker.mock.results[0].value, allowPrompt: false, retryBusy: false },
    ])
    // 받은 요양기관번호는 어디로도 보내지 않는다(표시만)
    expect(JSON.stringify(world.sent)).not.toContain('19990001')
  })

  it('AC-8024.7 데스크면 같은 차례를 데스크 함수로 하고, 매출·통계 값을 읽거나 표에 쓰는 부르기는 하나도 없다', async () => {
    as('desk')
    await opened()
    await untilReport()
    const names = rpcNames()
    expect(names.slice(0, 2)).toEqual(['my_auto_upload_plan', 'desk_upload_plan'])
    expect(names.slice(2, 7).sort()).toEqual(['desk_sales_marks', 'desk_sales_qty_marks', 'desk_stats_coverage', 'desk_stats_day_marks', 'desk_stats_month_marks'])
    expect(names).toContain('desk_claim_upload')
    expect(names.filter((name) => name === 'desk_save_revenue_range')).toHaveLength(3)
    expect(names).toEqual(expect.arrayContaining(['desk_upsert_stats_months', 'desk_upsert_stats_days', 'desk_add_stats_coverage', 'desk_report_upload']))
    for (const owner of ['claim_auto_upload', 'report_auto_upload', 'save_revenue_range']) expect(names).not.toContain(owner)
    // 표는 묶음 정의 둘(데스크가 지금도 읽는 표)만 읽는다
    expect([...new Set(tablesTouched())].sort()).toEqual(['stats_rx_groups.select', 'sunap_settings.select'])
  })
})

describe('AC-8204.6 원장 길 · 데스크 길 — 주사치료 현황 표시 읽기 · 저장', () => {
  // 처방 묶음 하나(이름에 주사, 지어낸 코드). 기본 주사 묶음 = 이 묶음
  const RX_ROW = { id: '44444444-4444-4444-8444-444444444444', name: '가짜 주사', codes: ['IN100'], out_codes: [], cond: [], sort_order: 0 }
  const KEY = groupKey(['IN100'], { out: [], cond: [] })
  // 표시 읽기 기간 = (어제의 달 − 2)의 1일 ~ 어제(한국 날짜)
  const yesterday = () => addDays(todayInKorea(), -1)
  const markFrom = () => `${addMonths(monthOf(yesterday()), -2)}-01`
  const savedRows = () => {
    expect(saveInjWeeks).toHaveBeenCalledTimes(1)
    return saveInjWeeks.mock.calls[0][0] as { month: string; grp: string; loaded_to: string; page: { v: number; group: string } }[]
  }

  it('AC-8204.6 원장이면 표시 읽기·저장을 원장 길(desk 없이)로 하고, 기본 주사 묶음으로 세 달을 물어 저장한다', async () => {
    world.rxRows = [RX_ROW]
    await opened()
    await untilReport()
    expect(readInjWeekMarks.mock.calls).toEqual([[markFrom(), yesterday()]])
    const rows = savedRows()
    expect(saveInjWeeks.mock.calls[0]).toHaveLength(1)
    expect(rows.map((row) => row.month)).toEqual([2, 1, 0].map((back) => addMonths(monthOf(yesterday()), -back)))
    for (const row of rows) expect(row).toMatchObject({ grp: KEY, page: { v: 1, group: '가짜 주사' } })
    expect(requestInjWeek.mock.calls.map(([, req]) => req)).toEqual(rows.map((row) => ({ months: [row.month], group: KEY })))
    expect(requestInjWeek.mock.calls.every(([worker]) => worker === createStatsWorker.mock.results[0].value)).toBe(true)
    expect(rpcNames().some((name) => name.startsWith('desk_'))).toBe(false)
  })

  it('AC-8204.6 데스크면 표시 읽기·저장을 데스크 길({ desk: true })로 하고, 그 밖 데스크 부르기는 그대로다', async () => {
    as('desk')
    world.rxRows = [RX_ROW]
    await opened()
    await untilReport()
    expect(readInjWeekMarks.mock.calls).toEqual([[markFrom(), yesterday(), { desk: true }]])
    const rows = savedRows()
    expect(saveInjWeeks.mock.calls[0]).toEqual([rows, { desk: true }])
    expect(rows).toHaveLength(3)
    for (const owner of ['claim_auto_upload', 'report_auto_upload', 'save_revenue_range']) expect(rpcNames()).not.toContain(owner)
    expect([...new Set(tablesTouched())].sort()).toEqual(['stats_rx_groups.select', 'sunap_settings.select'])
  })

  it('AC-8204.2 처방이 든 묶음이 없으면 표시는 읽어도 주사치료 현황을 묻거나 저장하지 않는다', async () => {
    await opened()
    await untilReport()
    expect(readInjWeekMarks).toHaveBeenCalledTimes(1)
    expect(requestInjWeek).not.toHaveBeenCalled()
    expect(saveInjWeeks).not.toHaveBeenCalled()
  })
})

// 신환 따라가기 한 번 채우기(spec treat-cohort AC-2573.3, design.md §5): 로그인 사용자 id(이 브라우저 세션)로 브라우저 저장소 칸
// ssk-inj-cohort-fill-v3:{사용자 id}를 읽어 runUpload에 injFill로 넘긴다. 최근 세 달 표시가 다 찬 의원이라 한 번 채우기가 아니면
// 치료 현황을 묻지 않는다. 이 쪽 메모리는 모듈에 남아 시험마다 다른 사용자 id를 쓴다(모두 지어낸 값)
describe('AC-2573.3 AutoUpload — 신환 따라가기 한 번 채우기 표시', () => {
  const RX_ROW = { id: '44444444-4444-4444-8444-444444444444', name: '가짜 주사', codes: ['IN100'], out_codes: [], cond: [], sort_order: 0 }
  const KEY = groupKey(['IN100'], { out: [], cond: [] })
  const yesterday = () => addDays(todayInKorea(), -1)
  // 세 달(어제의 달 − 2 ~ 어제의 달) 모두 끝 날 = min(말일, 어제)
  const fullMarks = () =>
    [2, 1, 0].map((back) => {
      const month = addMonths(monthOf(yesterday()), -back)
      const last = monthRange(month).to
      return { month, grp: KEY, loadedTo: last < yesterday() ? last : yesterday() }
    })
  const fillKey = (id: string) => `ssk-inj-cohort-fill-v3:${id}`
  beforeEach(() => {
    world.rxRows = [RX_ROW]
    readInjWeekMarks.mockResolvedValue(fullMarks())
  })

  it("AC-2573.3 세션 사용자 id의 칸이 없으면 한 번 채우기 — 표시가 다 찼어도 세 달을 물어 저장하고 그 칸에 '1'을 쓴다(다른 사용자 칸은 보지 않음)", async () => {
    world.userId = 'user-fill-a'
    localStorage.setItem(fillKey('user-fill-other'), '1')
    await opened()
    await untilReport()
    expect(getSession).toHaveBeenCalled()
    expect(requestInjWeek.mock.calls.map(([, req]) => req)).toEqual(fullMarks().map((mark) => ({ months: [mark.month], group: KEY })))
    expect(saveInjWeeks).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(fillKey('user-fill-a'))).toBe('1')
  })

  it("AC-2573.3 그 사용자 칸이 이미 '1'이면 한 번 채우기를 하지 않는다(다 찬 표시는 묻지 않음)", async () => {
    world.userId = 'user-fill-b'
    localStorage.setItem(fillKey('user-fill-b'), '1')
    await opened()
    await untilReport()
    expect(getSession).toHaveBeenCalled()
    expect(requestInjWeek).not.toHaveBeenCalled()
    expect(saveInjWeeks).not.toHaveBeenCalled()
  })

  it.each([
    ['세션 없음', false],
    ['세션 읽기가 던짐', true],
  ] as const)('AC-2573.3 %s이면 사용자 id를 몰라 한 번 채우기를 하지 않고 저장소에 쓰지 않는다 — 다른 할 일·알리기는 그대로다', async (_name, fail) => {
    world.sessionFail = fail
    await opened()
    await untilReport()
    expect(getSession).toHaveBeenCalled()
    expect(requestInjWeek).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
    expect(rpcNames()).toContain('save_revenue_range')
  })

  it('AC-2573.3 한 번 채운 사용자는 이 쪽 메모리에 적혀, 저장소 칸이 지워져도 다시 열 때 채우지 않는다', async () => {
    world.userId = 'user-fill-c'
    const first = await opened()
    await untilReport()
    expect(requestInjWeek).toHaveBeenCalledTimes(3)
    first.unmount()
    localStorage.clear()
    requestInjWeek.mockClear()
    world.sent = []
    await opened()
    await untilReport()
    expect(requestInjWeek).not.toHaveBeenCalled()
  })
})

// 저장 묶음 병원마다 고르기(spec inj-group AC-8303.2): 처방 묶음·수납 설정과 함께 고른 묶음을 읽어 그 묶음으로 센다.
// 처방이 든 다른 묶음도 이어 저장한다(spec treat-week AC-1906.4·AC-1906.5). 묶음 이름·id·처방은 지어낸 값이다
describe('AC-8303.2 원장 길 · 데스크 길 — 고른 묶음 읽기', () => {
  const INJ_ROW = { id: '44444444-4444-4444-8444-444444444444', name: '가짜 주사', codes: ['IN100'], out_codes: [], cond: [], sort_order: 0 }
  const BLOCK_ROW = { id: '55555555-5555-4555-8555-555555555555', name: '가짜 block', codes: ['BK100'], out_codes: [], cond: [], sort_order: 1 }
  const INJ_KEY = groupKey(['IN100'], { out: [], cond: [] })
  const BLOCK_KEY = groupKey(['BK100'], { out: [], cond: [] })
  // 묶음마다 저장 한 번(AC-1906.5): 첫 저장 = 저장 묶음, 둘째 = 다른 묶음
  const savedRows = (index = 0) => {
    expect(saveInjWeeks).toHaveBeenCalledTimes(2)
    return saveInjWeeks.mock.calls[index][0] as { month: string; grp: string; page: { v: number; group: string } }[]
  }
  const lastReport = () => {
    const reports = world.sent.filter((call) => call.kind === 'rpc' && (call.name === 'report_auto_upload' || call.name === 'desk_report_upload'))
    return (reports.at(-1) as { args: { p_error: string | null; p_done: boolean } }).args
  }

  it.each(['owner', 'desk'] as const)('AC-8303.2·AC-1906.5 %s: 고른 묶음을 인자 없이 한 번 읽고(원장·데스크 같은 함수) 그 묶음 열쇠·이름으로 세 달을 물어 먼저 저장하고, 다른 묶음을 이어 저장한다', async (role) => {
    as(role)
    world.rxRows = [INJ_ROW, BLOCK_ROW]
    readInjGroupChoice.mockResolvedValue(BLOCK_ROW.id)
    await opened()
    await untilReport()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    expect(readInjGroupChoice).toHaveBeenCalledWith()
    const rows = savedRows()
    expect(rows).toHaveLength(3)
    for (const row of rows) expect(row).toMatchObject({ grp: BLOCK_KEY, page: { v: 1, group: '가짜 block' } })
    const others = savedRows(1)
    expect(others.map((row) => row.month)).toEqual(rows.map((row) => row.month))
    for (const row of others) expect(row).toMatchObject({ grp: INJ_KEY, page: { v: 1, group: '가짜 주사' } })
    expect(requestInjWeek.mock.calls.map(([, req]) => req)).toEqual([
      ...rows.map((row) => ({ months: [row.month], group: BLOCK_KEY })),
      ...others.map((row) => ({ months: [row.month], group: INJ_KEY })),
    ])
    if (role === 'desk') for (const call of saveInjWeeks.mock.calls) expect(call[1]).toEqual({ desk: true })
  })

  it('AC-8303.2·AC-1906.5 고른 묶음이 없으면(null) 기본 규칙 묶음(이름에 주사)으로 먼저 세고, 다른 묶음은 그 뒤에 센다', async () => {
    world.rxRows = [BLOCK_ROW, INJ_ROW]
    await opened()
    await untilReport()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    for (const row of savedRows()) expect(row).toMatchObject({ grp: INJ_KEY, page: { group: '가짜 주사' } })
    for (const row of savedRows(1)) expect(row).toMatchObject({ grp: BLOCK_KEY, page: { group: '가짜 block' } })
  })

  it.each(['owner', 'desk'] as const)('AC-8303.2 %s: 고른 묶음 읽기가 실패하면 이번 열기에는 주사치료 현황을 묻거나 저장하지 않고, 매출·통계 할 일과 알리기는 그대로다(오류 번호 없음)', async (role) => {
    as(role)
    world.rxRows = [INJ_ROW, BLOCK_ROW]
    readInjGroupChoice.mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-READ-FAILED' }))
    await opened()
    await untilReport()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    expect(requestInjWeek).not.toHaveBeenCalled()
    expect(saveInjWeeks).not.toHaveBeenCalled()
    const save = role === 'owner' ? 'save_revenue_range' : 'desk_save_revenue_range'
    expect(rpcNames().filter((name) => name === save)).toHaveLength(3)
    expect(requestLoad).toHaveBeenCalled()
    expect(lastReport()).toMatchObject({ p_error: null, p_done: true })
  })
})

// 고른 처방 함께 읽기(spec rx-month-once AC-4304.4, design.md '5. 저절로 올리기'). 처방 코드·이름·묶음은 지어낸 값이다
describe('AC-4304.4 원장 길 · 데스크 길 — 고른 처방 함께 읽기', () => {
  const INJ_ROW = { id: '44444444-4444-4444-8444-444444444444', name: '가짜 주사', codes: ['IN100'], out_codes: [], cond: [], sort_order: 0 }
  // 고른 차례·대소문자·겹침이 달라도 codeKey·겹침 뺌·글자 차례 묶음 하나(pickSetOf)
  const PICKED = [
    { code: 'bb100', name: '가짜 처방 B' },
    { code: 'AA154', name: '가짜 처방 A' },
    { code: 'BB100', name: '가짜 처방 B' },
  ]
  // 열쇠는 판 2(pickKeyOf, spec rx-once-doctor AC-2303.3) — 이 기능 전 열쇠(groupKey(codes))와 달라 끝난 달을 한 번 다시 센다
  const picks = () => ({ key: pickKeyOf(['AA154', 'BB100']), codes: ['AA154', 'BB100'] })
  const monthOnces = () => requestLoad.mock.calls.map(([, req]) => (req as { monthOnce?: unknown }).monthOnce)
  const lastReport = () => {
    const reports = world.sent.filter((call) => call.kind === 'rpc' && (call.name === 'report_auto_upload' || call.name === 'desk_report_upload'))
    return (reports.at(-1) as { args: { p_error: string | null; p_done: boolean } }).args
  }

  it.each(['owner', 'desk'] as const)('AC-4304.4·AC-2303.3 %s: 고른 처방을 인자 없이 한 번 읽어 pickSetOf 묶음(열쇠 판 2)을 모든 통계 요청에 monthOnce로 싣는다', async (role) => {
    as(role)
    readRxPicks.mockResolvedValue(PICKED)
    await opened()
    await untilReport()
    expect(readRxPicks).toHaveBeenCalledTimes(1)
    expect(readRxPicks).toHaveBeenCalledWith()
    expect(requestLoad).toHaveBeenCalled()
    for (const monthOnce of monthOnces()) expect(monthOnce).toEqual({ picks: picks() })
    // 이 기능 전 열쇠(코드만의 groupKey)가 아니다 — 옛 열쇠로 저장한 끝난 달은 (라)가 다시 센다
    for (const monthOnce of monthOnces()) expect((monthOnce as { picks: { key: string } }).picks.key).not.toBe(groupKey(['AA154', 'BB100']))
  })

  it.each(['owner', 'desk'] as const)('AC-4304.4 %s: 고른 처방이 없으면 picks null로 싣는다', async (role) => {
    as(role)
    await opened()
    await untilReport()
    expect(readRxPicks).toHaveBeenCalledTimes(1)
    expect(requestLoad).toHaveBeenCalled()
    for (const monthOnce of monthOnces()) expect(monthOnce).toEqual({ picks: null })
  })

  it.each(['owner', 'desk'] as const)('AC-4304.4 %s: 고른 처방 읽기만 실패하면 picks 없음(요청엔 null) — 처방 묶음·주사치료 현황·매출·통계 일과 알리기는 그대로(오류 번호 없음)', async (role) => {
    as(role)
    world.rxRows = [INJ_ROW]
    readRxPicks.mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-PICK-READ-FAILED' }))
    await opened()
    await untilReport()
    expect(readRxPicks).toHaveBeenCalledTimes(1)
    expect(requestLoad).toHaveBeenCalled()
    for (const monthOnce of monthOnces()) expect(monthOnce).toEqual({ picks: null })
    // 처방 묶음이 그대로 실리고 주사치료 현황도 그대로 저장한다
    for (const [, req] of requestLoad.mock.calls) expect((req as { groups: { codes: string[] }[] }).groups.map((group) => group.codes)).toEqual([['IN100']])
    expect(saveInjWeeks).toHaveBeenCalledTimes(1)
    const save = role === 'owner' ? 'save_revenue_range' : 'desk_save_revenue_range'
    expect(rpcNames().filter((name) => name === save)).toHaveLength(3)
    expect(lastReport()).toMatchObject({ p_error: null, p_done: true })
  })
})

describe('AC-8021.8 비트 화면이 통로를 쥐고 있으면 그만두지 않고, 풀리면 다시 해 본다', () => {
  // 앱이 쓰는 진짜 차례 하나(bitLane 모듈)에 화면을 붙였다 뗀다. 시험마다 붙인 화면은 다 뗀다
  const screens: (() => void)[] = []
  const screenOn = () => {
    const onFree = () => {}
    expect(enterScreen(onFree)).toBe(true)
    screens.push(onFree)
    return () => {
      const at = screens.indexOf(onFree)
      if (at >= 0) screens.splice(at, 1)
      leaveScreen(onFree)
    }
  }
  afterEach(() => {
    for (const onFree of screens.splice(0)) leaveScreen(onFree)
  })
  const claims = () => rpcNames().filter((name) => name === 'claim_auto_upload').length
  const reportsDone = () =>
    world.sent.filter((call) => call.kind === 'rpc' && call.name === 'report_auto_upload' && (call as { args: { p_done: boolean } }).args.p_done).length
  const wait = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
    await settled()
  }

  it('AC-8021.8 15초에 화면이 통로를 쓰는 중이면 붙지 않고, 그 화면이 열려 있는 동안은 다시 하지 않는다', async () => {
    screenOn()
    await opened()
    await settled()
    expect(rpcNames()[0]).toBe('my_auto_upload_plan')
    expect(connectScreenBridge).not.toHaveBeenCalled()
    const sent = world.sent.length
    await wait(START_DELAY_MS * 10)
    expect(world.sent.length).toBe(sent)
    expect(connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-8021.8 그 화면이 떠나면 15초 뒤 그날 할 일을 다시 해 끝까지 올린다', async () => {
    const leave = screenOn()
    await opened()
    await settled()
    expect(connectScreenBridge).not.toHaveBeenCalled()
    leave()
    await wait(START_DELAY_MS - 1)
    expect(connectScreenBridge).not.toHaveBeenCalled()
    await wait(1)
    await untilReport()
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(claims()).toBe(1)
    expect(reportsDone()).toBe(1)
  })

  it('AC-8021.8 화면이 둘이면 둘 다 떠나야 다시 하고, 탭을 옮겨 한 화면이 떠나며 다른 화면이 붙으면 풀린 것이 아니다', async () => {
    const leaveA = screenOn()
    const leaveB = screenOn()
    await opened()
    await settled()
    leaveA()
    await wait(START_DELAY_MS * 2)
    expect(connectScreenBridge).not.toHaveBeenCalled()
    // 탭 옮김: B가 떠나는 같은 차례에 C가 붙는다
    leaveB()
    const leaveC = screenOn()
    await wait(START_DELAY_MS * 2)
    expect(connectScreenBridge).not.toHaveBeenCalled()
    leaveC()
    await wait(START_DELAY_MS)
    await untilReport()
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
  })

  it('AC-8021.8 풀릴 때 탭이 숨어 있으면 보일 때까지 기다린다(보이는 중 조건 그대로)', async () => {
    const leave = screenOn()
    await opened()
    await settled()
    visibility = 'hidden'
    leave()
    await wait(START_DELAY_MS * 3)
    expect(connectScreenBridge).not.toHaveBeenCalled()
    visibility = 'visible'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await untilReport()
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
  })

  it('AC-8021.8 15초를 기다리는 동안 다른 화면이 다시 쥐면 그때도 붙지 않고, 그 화면이 떠난 뒤 다시 해 본다', async () => {
    const leave = screenOn()
    await opened()
    await settled()
    leave()
    await wait(START_DELAY_MS / 2)
    const leaveAgain = screenOn()
    await wait(START_DELAY_MS)
    expect(connectScreenBridge).not.toHaveBeenCalled()
    leaveAgain()
    await wait(START_DELAY_MS)
    await untilReport()
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
  })

  it('AC-8021.8 기다리는 동안 앱 틀을 떠나면 화면이 떠나도 다시 하지 않는다', async () => {
    const leave = screenOn()
    const { unmount } = await opened()
    await settled()
    const sent = world.sent.length
    unmount()
    leave()
    await wait(START_DELAY_MS * 3)
    expect(world.sent.length).toBe(sent)
    expect(connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-8021.8 그날 일을 다 올린 뒤에는 화면이 붙었다 떠나도 다시 돌지 않는다(한 번에 하나, 끝난 날은 다시 안 함)', async () => {
    await opened()
    await untilReport()
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    const sent = world.sent.length
    const leave = screenOn()
    await wait(START_DELAY_MS)
    leave()
    await wait(START_DELAY_MS * 3)
    expect(world.sent.length).toBe(sent)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
  })

  it('AC-10039.9: 화면에 밀리기 전에는 바람이 없고, 밀리면 바람을 쥐어 15초 기다림 · 다시 도는 동안 wantsLane 참, 그 run이 끝나면 거둔다', async () => {
    let doneLoad = () => {}
    const leave = screenOn()
    expect(wantsLane()).toBe(false)
    await opened()
    await settled()
    expect(connectScreenBridge).not.toHaveBeenCalled()
    expect(wantsLane()).toBe(true)
    // 다시 도는 run의 첫 통계 읽기를 붙잡아 도는 동안을 본다
    requestLoad.mockImplementationOnce(
      (worker: unknown, req: DateRange) =>
        new Promise((resolve) => {
          doneLoad = () => resolve(view(worker, req))
        }),
    )
    leave()
    await wait(START_DELAY_MS - 1)
    expect(wantsLane()).toBe(true)
    await wait(1)
    await vi.waitFor(() => expect(requestLoad).toHaveBeenCalled(), { timeout: 30_000, interval: 10 })
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(wantsLane()).toBe(true)
    doneLoad()
    await untilReport()
    await settled()
    expect(wantsLane()).toBe(false)
  })

  it('AC-10039.9: 바람을 쥔 채 앱 틀을 떠나면 거둔다', async () => {
    screenOn()
    const { unmount } = await opened()
    await settled()
    expect(wantsLane()).toBe(true)
    unmount()
    expect(wantsLane()).toBe(false)
  })

  it('AC-10039.9: 화면에 밀리지 않고 끝난 run은 바람을 쥐지 않는다', async () => {
    await opened()
    await untilReport()
    await settled()
    expect(wantsLane()).toBe(false)
  })
})

describe('AC-2501 켜 둔 탭에서 한국 날짜가 바뀌면 다시 올린다', () => {
  // 한국 2026-12-03 23:50(UTC 14:50)에 쪽을 연다. 날짜 확인은 연 뒤 5분마다(23:55 · 00:00 · 00:05 …)
  const EVENING = new Date('2026-12-03T14:50:00Z')
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(EVENING)
  })
  // 앱이 쓰는 진짜 차례 하나(bitLane 모듈)에 화면을 붙였다 뗀다. 시험마다 붙인 화면은 다 뗀다
  const screens: (() => void)[] = []
  const screenOn = () => {
    const onFree = () => {}
    expect(enterScreen(onFree)).toBe(true)
    screens.push(onFree)
    return () => {
      const at = screens.indexOf(onFree)
      if (at >= 0) screens.splice(at, 1)
      leaveScreen(onFree)
    }
  }
  afterEach(() => {
    for (const onFree of screens.splice(0)) leaveScreen(onFree)
  })
  const claims = () => rpcNames().filter((name) => name === 'claim_auto_upload').length
  const reportsDone = () =>
    world.sent.filter((call) => call.kind === 'rpc' && call.name === 'report_auto_upload' && (call as { args: { p_done: boolean } }).args.p_done).length
  // runUpload가 Worker에 넘긴 오늘(한국 날짜)들
  const todays = () => new Set(requestLoad.mock.calls.map((call) => (call[1] as { today: string }).today))
  const wait = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
    await settled()
  }
  // vi.waitFor는 기다리며 가짜 시계를 함께 밀어 자정·15초 경계가 흐트러진다 — 진짜 차례(setImmediate)만 넘기며 기다린다
  const until = async (ok: () => boolean) => {
    for (let i = 0; i < 2000 && !ok(); i++) {
      await act(async () => {
        await new Promise<void>((resolve) => setImmediate(resolve))
      })
      await settled()
    }
    expect(ok(), `끝 알림 ${reportsDone()} · 잡기 ${claims()} · 통로 ${connectScreenBridge.mock.calls.length}`).toBe(true)
  }
  const untilDone = (count: number) => until(() => reportsDone() >= count).then(() => expect(reportsDone()).toBe(count))
  const show = async () => {
    visibility = 'visible'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
  }
  // 연 뒤 15초에 돈 첫 올리기가 끝난 때(23:50:15)
  const ranEvening = async () => {
    await opened()
    await untilDone(1)
    expect(claims()).toBe(1)
    expect(todays()).toEqual(new Set(['2026-12-03']))
  }

  it('AC-2501.1 그날 한 번 돈 뒤 한국 날짜가 바뀌면 15초 뒤 새 날짜로 한 번 더 돈다', async () => {
    await ranEvening()
    // 00:00:00 날짜 확인이 새 날짜를 본다
    await wait(2 * DAY_CHECK_MS - START_DELAY_MS)
    expect(claims()).toBe(1)
    await wait(START_DELAY_MS - 1)
    expect(claims()).toBe(1)
    await wait(1)
    await untilDone(2)
    expect(claims()).toBe(2)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
    expect(todays()).toEqual(new Set(['2026-12-03', '2026-12-04']))
    const last = requestLoad.mock.calls.at(-1)?.[1] as { today: string }
    expect(last.today).toBe('2026-12-04')
  })

  it('AC-2501.2 날짜가 바뀌기 전 날짜 확인은 다시 돌리지 않고, 새 날짜에 돈 뒤에도 그 날 안에서는 다시 돌지 않는다', async () => {
    await ranEvening()
    const sent = world.sent.length
    // 23:55 날짜 확인 — 같은 날
    await wait(DAY_CHECK_MS)
    expect(world.sent.length).toBe(sent)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    // 00:00 확인 → 00:00:15 새 날짜로 한 번
    await wait(DAY_CHECK_MS)
    await untilDone(2)
    // 그 뒤 한 시간(날짜 확인 12번) 동안 더 돌지 않는다
    await wait(12 * DAY_CHECK_MS)
    expect(claims()).toBe(2)
    expect(reportsDone()).toBe(2)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
  })

  it('AC-2501.2 어제부터 통로 풀림을 기다리던 것은 새 날짜 올리기가 시작할 때 지워져, 화면이 떠나도 또 돌지 않는다', async () => {
    const leave = screenOn()
    // 23:50:15 — 화면이 통로를 쥐어 비키고 풀림을 기다린다
    await opened()
    await settled()
    expect(connectScreenBridge).not.toHaveBeenCalled()
    // 새 날짜 올리기는 계획이 없어(승인 풀림 흉내) 통로 앞에서 끝난다
    as('none')
    await wait(2 * DAY_CHECK_MS)
    expect(rpcNames().filter((name) => name === 'my_auto_upload_plan').length).toBe(2)
    as('owner')
    leave()
    await wait(START_DELAY_MS * 3)
    expect(connectScreenBridge).not.toHaveBeenCalled()
    expect(claims()).toBe(0)
  })

  it('AC-2501.3·AC-2501.2 날짜가 바뀔 때 탭이 숨어 있으면 보일 때 한 번만 돈다(두 번째 날짜 확인이 건 15초 시계가 또 돌리지 않는다)', async () => {
    await ranEvening()
    visibility = 'hidden'
    // 00:05:05 — 00:00·00:05 날짜 확인이 지났고 00:05 확인의 15초 시계가 남아 있다
    await wait(3 * DAY_CHECK_MS - START_DELAY_MS + 5_000)
    expect(claims()).toBe(1)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    await show()
    await untilDone(2)
    expect(todays()).toEqual(new Set(['2026-12-03', '2026-12-04']))
    // 남아 있던 00:05:15 시계와 그 뒤 날짜 확인이 또 돌리지 않는다
    await wait(START_DELAY_MS)
    await wait(6 * DAY_CHECK_MS)
    expect(claims()).toBe(2)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
  })

  it('AC-2501.4 날짜가 바뀔 때 아직 도는 중이면 겹쳐 돌지 않고, 끝난 뒤의 날짜 확인에서 새 날짜로 한 번 돈다', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    requestLoad.mockImplementationOnce(async (worker: unknown, req: DateRange) => {
      await gate
      return view(worker, req)
    })
    await opened()
    await settled()
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    // 00:00:15 — 00:00 날짜 확인 때 아직 도는 중
    await wait(2 * DAY_CHECK_MS)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(claims()).toBe(1)
    release()
    await settled()
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    // 00:05 날짜 확인 → 00:05:15 새 날짜로
    await wait(DAY_CHECK_MS)
    await until(() => claims() === 2)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
    expect(todays().has('2026-12-04')).toBe(true)
  })

  it('AC-2501.5 날짜가 바뀔 때 비트 화면이 통로를 쥐고 있으면 붙지 않고, 그 화면이 떠난 뒤 15초 뒤에 새 날짜로 돈다', async () => {
    await ranEvening()
    const leave = screenOn()
    // 00:10:15 — 00:00 확인 뒤 다시 해 봤지만 통로를 못 잡았다
    await wait(4 * DAY_CHECK_MS)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(claims()).toBe(1)
    leave()
    await wait(START_DELAY_MS - 1)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    await wait(1)
    await untilDone(2)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
    expect(todays()).toEqual(new Set(['2026-12-03', '2026-12-04']))
  })

  it('AC-2501.6 앱 틀을 떠나면 날짜가 바뀌어도 아무것도 부르지 않는다', async () => {
    const { unmount } = await opened()
    await untilDone(1)
    const sent = world.sent.length
    unmount()
    expect(vi.getTimerCount()).toBe(0)
    await wait(6 * DAY_CHECK_MS)
    expect(world.sent.length).toBe(sent)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
  })

  it('AC-2501.6 보는 중(useReadOnly 참)이면 날짜가 바뀌어도 아무것도 부르지 않는다', async () => {
    await opened(
      <ViewingProvider viewing={{ hospitalId: '22222222-2222-4222-8222-222222222222', name: '다라 정형외과의원' }}>
        <AutoUpload />
      </ViewingProvider>,
    )
    expect(vi.getTimerCount()).toBe(0)
    await wait(6 * DAY_CHECK_MS)
    expect(world.sent).toEqual([])
    expect(connectScreenBridge).not.toHaveBeenCalled()
  })

  it('AC-2501.7 연 뒤로 내내 숨어 있다가 날짜가 바뀐 뒤 보이면 새 날짜로 한 번만 돈다', async () => {
    visibility = 'hidden'
    await opened()
    // 00:05:05까지 숨어 있다
    await wait(3 * DAY_CHECK_MS - START_DELAY_MS + 5_000)
    expect(world.sent).toEqual([])
    await show()
    await untilDone(1)
    expect(todays()).toEqual(new Set(['2026-12-04']))
    await wait(START_DELAY_MS)
    await wait(6 * DAY_CHECK_MS)
    expect(claims()).toBe(1)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
  })

  // 도는 중에 탭을 숨겨 끊고(runUpload가 하던 일을 끊는다) 다시 보이게 둔다(보이기 사건은 보내지 않는다 — 기다리는 길이 없다)
  // 끊긴 run이 끝 알림을 보내고 끝날 때까지(숨은 채) 기다린 뒤에 보이게 한다 — PC가 바빠도 '끝날 때 숨어 있음'이 같게
  const cutNow = async () => {
    const before = reportsDone()
    visibility = 'hidden'
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await until(() => reportsDone() > before)
    await settled()
    visibility = 'visible'
  }

  it('AC-2501.8 도는 중에 탭이 숨어 끊기면 같은 날 다음 날짜 확인에서 보일 때 다시 해 보고, 보이는 중에 끝나면 더 안 한다', async () => {
    vi.setSystemTime(new Date('2026-12-03T01:00:00Z')) // 한국 10:00
    requestLoad.mockImplementationOnce(() => new Promise(() => {}))
    await opened()
    await settled()
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    await cutNow()
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    // 10:05 날짜 확인 → 10:05:15 다시
    await wait(DAY_CHECK_MS - 1)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    await wait(1)
    // 끊긴 run도 끝 알림을 보내므로 다시 해 본 run까지 둘이다
    await untilDone(2)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
    expect(claims()).toBe(2)
    expect(todays()).toEqual(new Set(['2026-12-03']))
    await wait(6 * DAY_CHECK_MS)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
  })

  it('AC-2501.8 숨어서 끊긴 뒤 같은 날 다시 해 보는 것은 3번까지이고, 날짜가 바뀌면 다시 돈다', async () => {
    expect(CUT_RETRIES).toBe(3)
    vi.setSystemTime(new Date('2026-12-03T14:20:00Z')) // 한국 23:20
    requestLoad.mockImplementation(() => new Promise(() => {}))
    await opened()
    await settled()
    await cutNow()
    // 23:25:15 · 23:30:15 · 23:35:15 에 다시 해 보고 또 끊긴다
    for (let tries = 1; tries <= 3; tries++) {
      await wait(DAY_CHECK_MS)
      expect(connectScreenBridge).toHaveBeenCalledTimes(1 + tries)
      await cutNow()
    }
    // 23:40 ~ 23:55 날짜 확인은 더 하지 않는다
    await wait(4 * DAY_CHECK_MS)
    expect(connectScreenBridge).toHaveBeenCalledTimes(4)
    // 00:00 날짜 확인 → 00:00:15 새 날짜로 — 이 run도 끊긴다
    await wait(DAY_CHECK_MS)
    expect(connectScreenBridge).toHaveBeenCalledTimes(5)
    expect(todays().has('2026-12-04')).toBe(true)
    await cutNow()
    // 날짜가 바뀌면 다시 3번 — 00:05:15 이어 하기는 끝까지 돈다
    requestLoad.mockImplementation(async (worker: unknown, req: DateRange) => view(worker, req))
    await wait(DAY_CHECK_MS)
    // 끊긴 다섯 + 이어 한 하나
    await untilDone(6)
    expect(connectScreenBridge).toHaveBeenCalledTimes(6)
  })

  // 처방이 든 묶음 하나(지어낸 코드) — 치료 현황 일 후보. through_day를 '2026-12-03'으로 두면 12월 3일·4일 둘 다 어제까지 이미 올라온 날(조용한 쪽이 먼저 돈 날) 모양이다
  const RX_ROW = { id: '44444444-4444-4444-8444-444444444444', name: '가짜 주사', codes: ['IN100'], out_codes: [], cond: [], sort_order: 0 }
  // 첫 통계 읽기 안에서 시계를 ms만큼 밀어 5분 한도를 넘긴다(시계만 바꾸고 시계 일은 그대로)
  const slowFirstLoad = (ms: number) =>
    requestLoad.mockImplementationOnce(async (worker: unknown, req: DateRange) => {
      vi.setSystemTime(Date.now() + ms)
      return view(worker, req)
    })

  it('AC-2501.8 5분 한도로 남은 일을 두고 끝나면 같은 날 다음 날짜 확인에서 이어 하고, AC-18204.4 어제까지 이미 올라온 날이어도 치료 현황을 묻는다', async () => {
    vi.setSystemTime(new Date('2026-12-03T01:00:00Z')) // 한국 10:00
    world.throughDay = '2026-12-03'
    world.rxRows = [RX_ROW]
    slowFirstLoad(6 * 60_000)
    await opened()
    await untilDone(1)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(requestInjWeek).not.toHaveBeenCalled()
    // 다음 날짜 확인 → 15초 뒤 이어 하기
    await wait(DAY_CHECK_MS - 1)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    await wait(1)
    await untilDone(2)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
    expect(requestInjWeek).toHaveBeenCalled()
    expect(todays()).toEqual(new Set(['2026-12-03']))
    // 이어 한 run은 한도 안에 끝나 더 하지 않는다
    await wait(6 * DAY_CHECK_MS)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
  })

  it('AC-2501.8·AC-10038.2 같은 날 이어 하기로 건 run이 통로 비킴 뒤 날짜가 바뀐 다음에 시작해도(AC-18204.4) 그 run이 화면에 비켜 같은 날 다시 시작해도 AC-10038.1 치료 현황을 묻는다', async () => {
    vi.setSystemTime(new Date('2026-12-03T14:40:00Z')) // 한국 23:40 — 첫 run 안에서 시계가 7분 30초 앞선다
    world.throughDay = '2026-12-03'
    world.rxRows = [RX_ROW]
    slowFirstLoad(7.5 * 60_000)
    await opened()
    await untilDone(1)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    const leave = screenOn()
    // 연 뒤 5분 확인(한국 23:52:30) → 이어 하기 → 15초 뒤 시작했지만 화면이 통로를 쥐어 비킨다
    await wait(DAY_CHECK_MS - START_DELAY_MS)
    await wait(START_DELAY_MS)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    // 연 뒤 13분 — 한국 00:00:30(자정 뒤, 다음 날짜 확인 전)에 화면이 떠난다. 새 날짜 run은 첫 통계 읽기에서 붙잡힌다
    await wait(7 * 60_000 + 45_000)
    requestLoad.mockImplementationOnce(() => new Promise(() => {}))
    leave()
    await wait(START_DELAY_MS)
    expect(connectScreenBridge).toHaveBeenCalledTimes(2)
    expect(todays().has('2026-12-04')).toBe(true)
    // 비트 화면이 붙으려 해(저절로 올리기가 쥐고 있어 거짓) 그 run이 비킨다
    const busy = () => {}
    expect(enterScreen(busy)).toBe(false)
    screens.push(busy)
    await until(() => reportsDone() >= 2)
    // 화면이 떠나면 15초 뒤 다시 시작 — 다음 날짜 확인(연 뒤 15분) 전
    screens.splice(screens.indexOf(busy), 1)
    leaveScreen(busy)
    await wait(START_DELAY_MS)
    await untilDone(3)
    expect(connectScreenBridge).toHaveBeenCalledTimes(3)
    expect(requestInjWeek).toHaveBeenCalled()
  })

  it('AC-10038.1: 화면에 비켜(lane-busy) 끝난 run이 같은 날 통로가 풀려 다시 돌면 어제까지 이미 올라온 날이어도 치료 현황을 묻는다', async () => {
    vi.setSystemTime(new Date('2026-12-03T01:00:00Z')) // 한국 10:00
    world.throughDay = '2026-12-03'
    world.rxRows = [RX_ROW]
    const leave = screenOn()
    await opened()
    await settled()
    expect(connectScreenBridge).not.toHaveBeenCalled()
    leave()
    await wait(START_DELAY_MS)
    await untilDone(1)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(requestInjWeek).toHaveBeenCalled()
    expect(todays()).toEqual(new Set(['2026-12-03']))
  })

  it('AC-10038.2: 화면에 비켜 기다리던 중 한국 날짜가 바뀐 뒤 다시 돌아도 AC-18204.4 그날 첫 실행이라 치료 현황을 묻는다(앞서는 묻지 않았다 — 조용한 쪽이 먼저 돈 날에 빠지지 않게 바꿈)', async () => {
    vi.setSystemTime(new Date('2026-12-03T14:57:00Z')) // 한국 23:57 — 날짜 확인은 00:02부터라 그 사이 새 날짜 시작이 없다
    world.throughDay = '2026-12-03'
    world.rxRows = [RX_ROW]
    const leave = screenOn()
    await opened()
    await settled()
    expect(connectScreenBridge).not.toHaveBeenCalled()
    // 한국 23:57:15에 비킴 → 자정 넘어 00:00:30에 화면이 떠난다(다음 날짜 확인 00:02 전)
    await wait(3 * 60_000 + 15_000)
    expect(connectScreenBridge).not.toHaveBeenCalled()
    leave()
    await wait(START_DELAY_MS)
    await untilDone(1)
    expect(connectScreenBridge).toHaveBeenCalledTimes(1)
    expect(todays()).toEqual(new Set(['2026-12-04']))
    expect(requestInjWeek).toHaveBeenCalled()
  })
})

describe('AC-8021.1 앱 틀', () => {
  it('AC-8021.1 AppShell이 <AutoUpload />를 늘 한 번 그린다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/shell/AppShell.tsx'), 'utf8')
    expect(source.match(/<AutoUpload \/>/g)).toHaveLength(1)
    expect(source).toContain("import { AutoUpload } from '@/components/autoUpload/AutoUpload'")
  })
})

// 달마다 통째 저장 방식 기억(spec snap-split REQ-10305 AC-10305.1): 신환 따라가기 한 번 채우기와 같은 세션 사용자 id로 snapModeOf를 만들어
// runUpload에 snapMode로 넘긴다 — runUpload는 계획 읽기 처음에 지난달 말일의 달로 기억을 읽는다. 사용자 id는 지어낸 값이다
describe('AC-10305.1 AutoUpload — 달마다 일 방식 기억을 넘긴다', () => {
  const lastMonth = () => monthOf(addDays(`${monthOf(todayInKorea())}-01`, -1))
  beforeEach(() => {
    snapModeCalls.length = 0
  })

  it('AC-10305.1 세션 사용자 id로 snapModeOf를 만들고 runUpload가 지난달 말일의 달로 그 기억을 읽는다', async () => {
    world.userId = 'user-snap-a'
    await opened()
    await untilReport()
    expect(snapModeCalls.map((call) => call.userId)).toEqual(['user-snap-a'])
    expect(snapModeCalls[0]!.reads).toEqual([lastMonth()])
  })

  it('AC-10305.1 세션이 없으면 사용자 id null로 만든다(이 쪽 메모리 기억)', async () => {
    await opened()
    await untilReport()
    expect(snapModeCalls.map((call) => call.userId)).toEqual([null])
    expect(snapModeCalls[0]!.reads).toEqual([lastMonth()])
  })
})

describe('AC-12702.1 AutoUpload — 끝나면 저장본 다시 읽기 신호', () => {
  const stops: (() => void)[] = []
  const listen = () => {
    const heard = vi.fn()
    stops.push(onSnapshotsSaved(heard))
    return heard
  }
  afterEach(() => {
    for (const stop of stops.splice(0)) stop()
  })

  it('AC-12702.1 저장한 것이 있는 올리기가 끝나면 신호를 한 번 낸다(도는 동안은 없음)', async () => {
    const heard = listen()
    render(<AutoUpload />)
    await settled()
    expect(heard).not.toHaveBeenCalled()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(START_DELAY_MS)
    })
    await untilReport()
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1))
    await settled()
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('AC-12702.1 매출만 저장하고 통계에서 막혀 끝나도 저장한 것이 있어 신호를 낸다', async () => {
    requestLoad.mockRejectedValue(new Error('가짜 읽기 실패'))
    const heard = listen()
    await opened()
    await untilReport()
    expect(rpcNames()).toContain('save_revenue_range')
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1))
  })

  it('AC-12702.1 저장한 것이 없으면 내지 않는다 — 통로를 못 잡음(lane-busy) · 도우미 없는 기기', async () => {
    const heard = listen()
    const onFree = () => {}
    expect(enterScreen(onFree)).toBe(true)
    try {
      const { unmount } = await opened()
      await settled()
      unmount()
    } finally {
      leaveScreen(onFree)
    }
    delete (globalThis as { chrome?: unknown }).chrome
    await opened()
    await settled()
    expect(heard).not.toHaveBeenCalled()
  })

  it('AC-12702.1 도는 중에 앱 틀을 떠나면 신호를 내지 않는다', async () => {
    const heard = listen()
    // 매출을 저장한 뒤 통계를 읽는 중에 떠난다(끝나는 때를 시험이 쥔다 — 떠나기 전에 다 끝나지 않게)
    let finish = () => {}
    requestLoad.mockImplementation((worker: unknown, req: DateRange) => new Promise((resolve) => (finish = () => resolve(view(worker, req)))))
    const { unmount } = await opened()
    await vi.waitFor(() => expect(requestLoad).toHaveBeenCalled())
    unmount()
    finish()
    await settled()
    await settled()
    expect(heard).not.toHaveBeenCalled()
  })
})

// 올리기 열쇠 맡기(spec quiet-upload REQ-18204)는 언제 · 무엇을 주고 부르는지만 본다(일은 keyIssue.test.ts가 본다)
describe('AC-18204.1 AutoUpload — 올리기가 끝나면 올리기 열쇠를 맡긴다', () => {
  it('AC-18204.1 로그인한 사용자로 올리기를 마친 뒤 한 번 부르고 화면에는 아무것도 없다', async () => {
    world.userId = 'user-key-a'
    const { container } = await opened()
    await untilReport()
    await vi.waitFor(() => expect(giveUploadKey).toHaveBeenCalledTimes(1), { timeout: 30_000, interval: 10 })
    const [deps] = giveUploadKey.mock.calls[0] as [{ userId: string; today: string; open: () => unknown }]
    expect([deps.userId, deps.today]).toEqual(['user-key-a', todayInKorea()])
    const before = world.bridges
    deps.open()
    await settled()
    expect(world.bridges).toBe(before + 1)
    expect(connectScreenBridge.mock.lastCall).toMatchObject([{ allowPrompt: false, retryBusy: false }])
    expect(container.innerHTML).toBe('')
  })

  it('AC-18204.2 세션이 없거나 · 병원 계획이 없거나 · 보는 중이면 부르지 않는다', async () => {
    await opened()
    await untilReport()
    await settled()
    cleanup()
    world.userId = 'user-key-b'
    as('none')
    await opened()
    await settled()
    cleanup()
    as('owner')
    cookie = `ssk_view=${KEY}`
    await opened()
    await settled()
    expect(giveUploadKey).not.toHaveBeenCalled()
  })

  it('AC-18204.3 비트 화면이 통로를 쓰는 중이라 못 올렸으면 그때는 부르지 않는다', async () => {
    world.userId = 'user-key-c'
    const onFree = () => {}
    enterScreen(onFree)
    try {
      await opened()
      await settled()
      expect(giveUploadKey).not.toHaveBeenCalled()
    } finally {
      cleanup()
      leaveScreen()
    }
  })
})
