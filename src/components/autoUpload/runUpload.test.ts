import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBitLane } from '@/components/claim/bitLane'
import { partSave } from '@/components/stats/loadPlan'
import { boardRow, keyRows, reportRow, snapshotSig, wideRow } from '@/components/stats/snapshot/forSave'
import { defaultInjGroup, saveInjGroup } from '@/components/stats/report/injWeekSaved'
import { groupDefs, groupKey } from '@/components/stats/treatmentView'
import { compareYmd, eachDay, monthRange } from '@/lib/analytics/dates'
import { uploadPlan } from '@/lib/autoUpload/plan'
import { BridgeError } from '@/lib/bridge/protocol'
import { QUIET_HELPER } from '@/lib/bridge/versions'
import { AutoUploadError, type MyUploadPlan, type SavedSalesMark, type StatsMarks } from '@/lib/storage/autoUpload'
import { RevenueStoreError } from '@/lib/storage/revenue'
import { StorageError } from '@/lib/storage/stats'
import type { RxGroupDef } from '@/types/analysis'
import type { HelloResult, ResultOf, StreamResult } from '@/types/bridge'
import type { DateRange } from '@/types/dates'
import type { InjGroup, InjWeekMark, InjWeekPage, InjWeekView } from '@/types/injWeek'
import type { DayPayload, MonthPayload } from '@/types/payload'
import type { RevenueDayRow, RevenueDaysResult } from '@/types/revenue'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { BoardTotals } from '@/lib/analytics/board'
import type { SnapshotRow } from '@/types/snapshot'
import type { BitSectionsView, StatsLoaded, StatsSunapGroups } from '@/types/stats'
import { AnalyzeError } from '@/workers/runAnalysis'
import { requestBoard, requestInjWeek, requestLoad, requestSections, requestSplit } from '@/workers/statsClient'
import { pickAccess, runUpload, uploadGroupsOf, type RunDeps, type UploadAccess, type UploadGroups } from './runUpload'

// 저절로 올리기 — 돌리기(spec admin-view REQ-8021 AC-8021.3~8021.7·AC-8021.11, design.md '저절로 올리기 — 돌리기',
// spec inj-save REQ-8204 AC-8204.2~8204.6 — 마지막 할 일 최근 3달 주사치료 현황, spec inj-group AC-8303.2·AC-8303.3 — 고른 저장 묶음,
// spec treat-week REQ-1906 AC-1906.4·AC-1906.5 — 처방이 든 묶음마다 최근 3달 저장).
// 통로·Worker·저장소·시계·통로 차례·잠금·화면 숨김을 모두 가짜로 넣는다(진짜 Supabase·도우미에 붙지 않는다). 통로 차례는 진짜 createBitLane이다.
// requestLoad·requestInjWeek만 가짜로 바꿔 무엇을 실었는지 본다. 날짜·숫자·요양기관번호는 모두 지어낸 값이다. 오늘 2026-11-24, 채울 기간 2달 = 9월 1일 ~ 11월 23일

vi.mock('@/workers/statsClient', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/workers/statsClient')>()
  return { ...real, requestLoad: vi.fn(), requestInjWeek: vi.fn(), requestSections: vi.fn(), requestSplit: vi.fn(), requestBoard: vi.fn() }
})
// 통째 저장 일(AC-10027.10 시험만 쓴다): 저장 줄 만들기는 가짜로 바꿔 board 줄을 저장했는지만 본다(줄 모양은 forSave 시험 몫)
vi.mock('@/components/stats/snapshot/forSave', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/stats/snapshot/forSave')>()
  return { ...real, keyRows: vi.fn(), reportRow: vi.fn(), wideRow: vi.fn(), boardRow: vi.fn() }
})
// AC-8021.3 둘째 줄(빈 목록인데 through_day < 어제)은 지금 셈으로는 나오지 않아(그날 처음이면 어제 매출을 늘 다시 읽음) 그 시험에서만 빈 목록을 준다
vi.mock('@/lib/autoUpload/plan', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/autoUpload/plan')>()
  return { ...real, uploadPlan: vi.fn(real.uploadPlan) }
})

const load = vi.mocked(requestLoad)
const injAsk = vi.mocked(requestInjWeek)

const TODAY = '2026-11-24'
const Y = '2026-11-23'
const FILL = { from: '2026-09-01', to: Y }
const TAB = '30000000-0000-4000-8000-000000000001'
const CODE = '19990001' // 지어낸 요양기관번호
const MARK = createHash('sha256').update(CODE, 'utf8').digest('hex')
const PLAN: MyUploadPlan = { months: 2, throughDay: null }
const G1: RxGroupDef = { id: 't0123456789abcdef', codes: ['AA154'] }
const SUNAP_DEFS: StatsSunapGroups = { block: { id: 't1111111111111111', codes: ['BB100'] }, pt: { id: 't2222222222222222', codes: ['PT100'] } }
const GROUPS: UploadGroups = { rx: [G1], sunap: null, inj: null }
// 기본 주사 묶음(지어낸 이름·열쇠)
const INJ: InjGroup = { key: 't0123456789abcdef', name: '가짜 주사' }
const NO_MARKS: StatsMarks = { days: [], months: [] }
const HELLO_OK: HelloResult = { state: 'ready', helperVersion: '0.13.2', extensionVersion: '0.1.0', helperUpdateAvailable: false }
const CHECK_OK: ResultOf<'bit.check'> = {
  steps: [
    { name: 'find', ok: true },
    { name: 'db', ok: true },
    { name: 'registration', ok: true },
  ],
  registered: true,
  institutionCode: CODE,
}
const MINUTE = 60_000

// 처음 2달: 어제 매출 덩어리 → 통계 새 조각 → 옛 매출 덩어리 둘(lib/autoUpload/plan.test.ts와 같은 셈)
const R1 = { from: '2026-10-24', to: Y }
const R2 = { from: '2026-09-23', to: '2026-10-23' }
const R3 = { from: '2026-09-01', to: '2026-09-22' }
const PART = { save: { from: '2026-09-01', to: Y }, read: { from: '2026-08-01', to: Y } }

type Entry = [string, ...unknown[]]
type LoadReq = Parameters<typeof requestLoad>[1]
type InjReq = Parameters<typeof requestInjWeek>[1]

const revenueOk = (range: DateRange): RevenueDaysResult => ({
  days: eachDay(range).map((date) => ({ date, unconfirmed: false }) as RevenueDayRow),
  codes: [],
  dayCodes: [],
})
const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
// Worker 답: 읽기 첫날(저장 밖)·저장 첫날의 날 줄과 그 두 달 줄. partSave가 저장 밖 줄을 거른다
function viewOk(req: LoadReq): StatsLoaded {
  const day = (ymd: string) => ({ day: ymd, partial: false, revisit: { after30: 1 }, rx: [] }) as unknown as DayPayload
  const month = (ymd: string) => ({ month: ymd.slice(0, 7), partial: false, revisit: { after30: 1 } }) as unknown as MonthPayload
  return {
    range: { from: req.from, to: req.to },
    covered: { from: req.from, to: earlier(req.to, Y) },
    quality: 'valid',
    checks: { noChart: 0, duplicate: 0, noFirst: 0 },
    months: [month(req.from), month(Y)],
    days: [day(req.from), day(Y)],
    report: { daily: [], monthly: [] },
  }
}
// 주사치료 현황 장(원장님 이름·숫자만, 지어낸 값). 그 달 안 불러온 끝 날 = min(말일, 어제)
const CELL = { days: 1, fresh: 1, freshInj: 1, again: 2, againInj: 1, amount: 12_000 }
function pageOf(month: string): InjWeekPage {
  const span = monthRange(month)
  const to = earlier(span.to, Y)
  return {
    month: { month, from: span.from, to, last: span.to, weeks: [{ from: span.from, to, loaded: true }], doctors: [{ name: '가짜 원장', weeks: [CELL], total: CELL }], total: CELL },
    previous: null,
    fates: [],
    fees: null,
  }
}
const injReady = (req: InjReq): InjWeekView => ({
  kind: 'ready',
  range: { from: '2026-08-01', to: Y },
  available: ['2026-08', '2026-09', '2026-10', '2026-11'],
  pages: req.months.map(pageOf),
})

type Options = {
  plan?: MyUploadPlan
  sales?: SavedSalesMark[]
  coverage?: DateRange[]
  marks?: StatsMarks
  groups?: UploadGroups | Error | Promise<UploadGroups>
  hello?: HelloResult
  check?: ResultOf<'bit.check'> | Error
  claim?: boolean | Error
  revenue?: (range: DateRange) => Promise<RevenueDaysResult>
  stream?: (range: DateRange) => Promise<StreamResult>
  view?: (req: LoadReq) => StatsLoaded | Promise<StatsLoaded>
  saveRevenue?: (range: DateRange) => Promise<void>
  saveStats?: () => Promise<void>
  locks?: 'free' | 'held' | 'none'
  readFail?: boolean
  injMarks?: InjWeekMark[] | Error
  injWeek?: (req: InjReq) => InjWeekView | Promise<InjWeekView>
  saveInj?: () => Promise<void>
}

function fakePage() {
  const listeners = new Set<() => void>()
  const page = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (type: string, fn: () => void) => {
      if (type === 'visibilitychange') listeners.add(fn)
    },
    removeEventListener: (type: string, fn: () => void) => {
      if (type === 'visibilitychange') listeners.delete(fn)
    },
    hide() {
      page.visibilityState = 'hidden'
      for (const fn of [...listeners]) fn()
    },
    listeners,
  }
  return page
}

function setup(o: Options = {}) {
  const log: Entry[] = []
  const clock = { now: 0 }
  const lane = createBitLane()
  const page = fakePage()
  const controller = new AbortController()
  const pending = new Set<(reason: unknown) => void>()
  // 통로 요청: 닫으면(close) 기다리던 요청이 진짜 통로처럼 E-BRIDGE-DISCONNECTED로 끝난다
  const tracked = <T>(work: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      pending.add(reject)
      work()
        .then(resolve, reject)
        .finally(() => pending.delete(reject))
    })

  const bridge = {
    hello: vi.fn(() =>
      tracked(async () => {
        log.push(['hello'])
        return o.hello ?? HELLO_OK
      }),
    ),
    call: vi.fn((cmd: string, args: unknown) =>
      tracked(async () => {
        log.push([cmd, args])
        if (cmd === 'bit.check') {
          if (o.check instanceof Error) throw o.check
          return o.check ?? CHECK_OK
        }
        return (o.revenue ?? (async (range: DateRange) => revenueOk(range)))(args as DateRange)
      }),
    ),
    stream: vi.fn((cmd: string, args: DateRange) =>
      tracked(async () => {
        log.push([cmd, args])
        return (o.stream ?? (async (range: DateRange) => ({ id: `s-${range.from}`, count: 1 })))(args)
      }),
    ),
    close: vi.fn(() => {
      log.push(['close'])
      for (const reject of [...pending]) reject(new BridgeError('E-BRIDGE-DISCONNECTED'))
      pending.clear()
    }),
  }
  const worker = { postMessage: vi.fn(), terminate: vi.fn(() => log.push(['terminate'])), onmessage: null, onerror: null, onmessageerror: null }

  load.mockImplementation(async (_worker, req) => {
    log.push(['load', req])
    return (o.view ?? viewOk)(req)
  })
  injAsk.mockImplementation(async (_worker, req) => {
    log.push(['inj', req])
    return (o.injWeek ?? injReady)(req)
  })

  const access: UploadAccess = {
    readPlan: vi.fn(async () => o.plan ?? PLAN),
    claim: vi.fn(async (tab: string, mark: string | null) => {
      log.push(['claim', tab, mark])
      if (o.claim instanceof Error) throw o.claim
      return o.claim ?? true
    }),
    report: vi.fn(async (tab, report) => {
      log.push(['report', tab, report])
    }),
    readSalesMarks: vi.fn(async (from: string, to: string) => {
      log.push(['readSalesMarks', from, to])
      if (o.readFail) throw new AutoUploadError()
      return o.sales ?? []
    }),
    readCoverage: vi.fn(async (range: DateRange) => {
      log.push(['readCoverage', range])
      return o.coverage ?? []
    }),
    readStatsMarks: vi.fn(async (from: string, to: string) => {
      log.push(['readStatsMarks', from, to])
      return o.marks ?? NO_MARKS
    }),
    saveRevenue: vi.fn(async (range: DateRange) => {
      log.push(['saveRevenue', range])
      await o.saveRevenue?.(range)
    }),
    saveStats: vi.fn(async (input) => {
      log.push(['saveStats', input])
      await o.saveStats?.()
      return { saved: 0 }
    }),
    readInjMarks: vi.fn(async (from: string, to: string) => {
      log.push(['readInjMarks', from, to])
      if (o.injMarks instanceof Error) throw o.injMarks
      return o.injMarks ?? []
    }),
    saveInjWeeks: vi.fn(async (rows) => {
      log.push(['saveInjWeeks', rows])
      await o.saveInj?.()
      return { saved: rows.length }
    }),
  }

  const readGroups = vi.fn(async () => {
    log.push(['readGroups'])
    const groups = await (o.groups ?? GROUPS)
    if (groups instanceof Error) throw groups
    return groups
  })
  const open = vi.fn(() => {
    log.push(['open'])
    return { bridge, worker }
  })
  const locks =
    o.locks === 'none'
      ? undefined
      : {
          request: vi.fn(async (name: string, options: unknown, callback: (lock: unknown) => Promise<unknown>) => {
            log.push(['lock', name, options])
            return callback(o.locks === 'held' ? null : { name, mode: 'exclusive' })
          }),
        }

  const deps = {
    access,
    plan: o.plan ?? PLAN,
    readGroups,
    open,
    lane,
    locks,
    subtle: globalThis.crypto.subtle,
    now: () => clock.now,
    today: TODAY,
    tab: TAB,
    page,
    signal: controller.signal,
  } as unknown as RunDeps

  return { deps, log, bridge, worker, lane, page, clock, controller, access, run: () => runUpload(deps) }
}

const names = (log: Entry[]) => log.map((entry) => entry[0])
const READS = ['readCoverage', 'readGroups', 'readInjMarks', 'readSalesMarks', 'readStatsMarks']
const afterReads = (log: Entry[]) => {
  expect(names(log.slice(0, READS.length)).sort()).toEqual(READS)
  return log.slice(READS.length)
}
const reports = (log: Entry[]) => log.filter((entry) => entry[0] === 'report').map((entry) => entry[2])
const report = (through: string | null, filledFrom: string | null, error: string | null, done: boolean) => ({ through, filledFrom, error, done })
const LOCK: Entry = ['lock', 'ssk-auto-upload', { ifAvailable: true }]
const loadReq = (read: DateRange, groups: readonly RxGroupDef[] = [G1], sunap: StatsSunapGroups | null = null) => ({
  streamId: `s-${read.from}`,
  from: read.from,
  to: read.to,
  today: TODAY,
  closeToday: false,
  keep: true,
  groups,
  sunap,
  monthOnce: { picks: null },
})
const savedRows = (range: DateRange): SavedSalesMark[] => eachDay(range).map((date) => ({ date, dayCodes: true, unconfirmed: false, roughTotal: null }))
const doneMarks = (): StatsMarks => ({
  days: eachDay(FILL).map((day) => ({ day, partial: false, hasSunap: true })),
  months: [
    { month: '2026-09', partial: false, dropoffAsOf: Y },
    { month: '2026-10', partial: false, dropoffAsOf: Y },
    { month: '2026-11', partial: true, dropoffAsOf: null },
  ],
})

let consoleSpies: ReturnType<typeof vi.spyOn>[] = []
beforeEach(() => {
  load.mockReset()
  injAsk.mockReset()
  consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) => vi.spyOn(console, name))
})
afterEach(() => {
  // 확인 창·알림·console은 없다(design.md '저절로 올리기 — 돌리기')
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled()
  vi.restoreAllMocks()
})

describe('AC-8021.5 일을 하나씩 차례로 통계 탭과 같은 함수로 하고, 일마다 진행을 알린다', () => {
  it('AC-8021.5·AC-8021.9·AC-4304.3 처음 2달: 읽기 넷 → 잠금 → 통로(hello·bit.check) → 잡기 → 매출·통계·매출·매출을 하나씩, 일마다 report(done 거짓) → report(done 참) → 닫기', async () => {
    const { log, run, worker } = setup()
    await run()
    expect(afterReads(log)).toEqual([
      LOCK,
      ['open'],
      ['hello'],
      ['bit.check', {}],
      ['claim', TAB, MARK],
      ['revenue.days', R1],
      ['saveRevenue', R1],
      ['report', TAB, report(null, null, null, false)],
      ['stats.rows', PART.read],
      ['load', loadReq(PART.read)],
      ['saveStats', partSave(viewOk(loadReq(PART.read)), PART)],
      ['report', TAB, report(Y, '2026-11-01', null, false)],
      ['revenue.days', R2],
      ['saveRevenue', R2],
      ['report', TAB, report(Y, '2026-10-01', null, false)],
      ['revenue.days', R3],
      ['saveRevenue', R3],
      ['report', TAB, report(Y, '2026-09-01', null, false)],
      ['report', TAB, report(Y, '2026-09-01', null, true)],
      ['close'],
      ['terminate'],
    ])
    expect(load.mock.calls[0][0]).toBe(worker)
    expect(log.slice(0, 4)).toEqual(
      expect.arrayContaining([
        ['readSalesMarks', FILL.from, FILL.to],
        ['readCoverage', FILL],
        ['readStatsMarks', FILL.from, FILL.to],
      ]),
    )
  })

  it('AC-8021.5 partSave로 저장 밖 줄을 거른 값을 saveStats에 넘긴다(통계 탭 저장 길 그대로)', async () => {
    const { log, run } = setup()
    await run()
    const saved = log.find((entry) => entry[0] === 'saveStats')![1] as ReturnType<typeof partSave>
    expect(saved.days.map((row) => row.day)).toEqual([Y])
    expect(saved.months.map((row) => row.month)).toEqual(['2026-11'])
    expect(saved.covered).toEqual(PART.save)
    expect(saved.source).toBe('bit')
  })

  it('AC-8021.5 일은 동시에 둘이 없다: 앞 일의 저장이 끝나기 전에는 다음 도우미 요청을 보내지 않는다', async () => {
    let release = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const { log, run } = setup({ saveRevenue: (range) => (range.to === Y ? gate : Promise.resolve()) })
    const done = run()
    await vi.waitFor(() => expect(names(log)).toContain('saveRevenue'))
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(names(log).filter((name) => name === 'stats.rows' || name === 'revenue.days')).toEqual(['revenue.days'])
    release()
    await done
    expect(names(log).filter((name) => name === 'stats.rows')).toHaveLength(1)
  })

  it('AC-8021.5 잠금 기능이 없는 브라우저면 잠금 없이 돈다(다른 PC와는 DB 잡음이 막는다)', async () => {
    const { log, run } = setup({ locks: 'none' })
    await run()
    expect(names(afterReads(log)).slice(0, 2)).toEqual(['open', 'hello'])
    expect(reports(log).at(-1)).toEqual(report(Y, '2026-09-01', null, true))
  })
})

describe('AC-8021.3 할 일이 없으면 도우미에 붙지 않는다', () => {
  it('AC-8021.3 빈 목록이고 through_day ≥ 어제면 읽기 넷 뒤에 아무것도 하지 않는다(잠금·통로·잡기·알림 없음)', async () => {
    const { log, run, deps } = setup({ plan: { months: 2, throughDay: Y }, sales: savedRows(FILL), coverage: [FILL], marks: doneMarks() })
    await run()
    expect(afterReads(log)).toEqual([])
    expect(deps.open).not.toHaveBeenCalled()
  })

  it('AC-8021.3 빈 목록인데 through_day < 어제면 잠금 → 잡기(표시 없음) → 상태만 알리고 통로에는 붙지 않는다', async () => {
    vi.mocked(uploadPlan).mockReturnValueOnce([])
    const { log, run, deps } = setup({ plan: { months: 2, throughDay: '2026-11-20' }, sales: savedRows(FILL), coverage: [FILL], marks: doneMarks() })
    await run()
    expect(afterReads(log)).toEqual([LOCK, ['claim', TAB, null], ['report', TAB, report(Y, '2026-09-01', null, true)]])
    expect(deps.open).not.toHaveBeenCalled()
  })

  it('AC-18205.9 조용한 쪽(minHelper)은 어제까지 올라왔어도 총투여량이 빈 날이 있으면 붙어서 그 날들만 다시 읽는다', async () => {
    const empty = { from: '2026-09-01', to: '2026-10-05' }
    const sales = savedRows(FILL).map((row) => ({ ...row, dayQty: compareYmd(row.date, empty.to) > 0 }))
    const { log, run, deps } = setup({ plan: { months: 2, throughDay: Y }, sales, coverage: [FILL], marks: doneMarks(), hello: { ...HELLO_OK, helperVersion: QUIET_HELPER } })
    deps.minHelper = QUIET_HELPER
    expect(await run()).toBe('ended')
    const read = log.filter(([name]) => name === 'revenue.days').map(([, range]) => range as DateRange)
    expect(read.flatMap(eachDay).sort()).toEqual(eachDay(empty))
    expect(log.filter(([name]) => name === 'saveRevenue')).toHaveLength(read.length)
  })

  it.each([
    ['빈 날이 없으면(자료 확인 필요만 남음) 조용한 쪽도 붙지 않는다', true, true],
    ['총투여량 표시를 모르면(옛 DB) 조용한 쪽도 붙지 않는다', true, undefined],
    ['로그인한 쪽(minHelper 없음)은 빈 날이 있어도 지금처럼 붙지 않는다', false, false],
  ])('AC-18205.9 %s', async (_name, quiet, dayQty) => {
    const sales = savedRows(FILL).map((row, i) => ({ ...row, unconfirmed: i === 3, roughTotal: i === 3 ? 1000 : null, ...(dayQty === undefined ? {} : { dayQty }) }))
    const { log, run, deps } = setup({ plan: { months: 2, throughDay: Y }, sales, coverage: [FILL], marks: doneMarks() })
    if (quiet) deps.minHelper = QUIET_HELPER
    await run()
    expect(afterReads(log)).toEqual([])
    expect(deps.open).not.toHaveBeenCalled()
  })

  it('AC-8021.3 저장 표시 읽기가 실패하면 알리지 않고 멈춘다(잡지 않았으니 상태를 쓸 수 없다)', async () => {
    const { log, run, deps } = setup({ readFail: true })
    await run()
    expect(names(log).filter((name) => !READS.includes(name))).toEqual([])
    expect(deps.open).not.toHaveBeenCalled()
  })
})

describe('AC-8021.4 한 곳만 돈다 · 통로는 스스로 붙는다 · 비트 표시', () => {
  it('AC-8021.4 같은 브라우저 다른 탭이 잠금을 쥐고 있으면(ifAvailable → null) 아무것도 하지 않는다', async () => {
    const { log, run, deps } = setup({ locks: 'held' })
    await run()
    expect(afterReads(log)).toEqual([LOCK])
    expect(deps.open).not.toHaveBeenCalled()
  })

  it('AC-8021.4 비트 화면이 통로를 쓰는 중이면(bitLane) 붙지 않는다', async () => {
    const { log, run, lane } = setup()
    lane.enterScreen(() => {})
    await run()
    expect(afterReads(log)).toEqual([LOCK])
  })

  it('AC-8021.4 탭이 숨어 있으면 붙지 않고, 통로 차례를 놓는다', async () => {
    const { log, run, lane, page } = setup()
    page.visibilityState = 'hidden'
    await run()
    expect(afterReads(log)).toEqual([LOCK])
    const free = lane.enterBackground(() => {})
    expect(free).not.toBeNull()
    free!()
  })

  it.each<HelloResult['state']>(['no-extension', 'no-helper', 'busy', 'disconnected', 'update-extension'])(
    'AC-8021.4 hello가 %s이면(비트 PC가 아님) 알리지 않고 멈춘다 — 잡지 않고 통로·Worker를 닫고 차례를 놓는다',
    async (state) => {
      const { log, run, lane } = setup({ hello: { state, helperUpdateAvailable: false } })
      await run()
      expect(afterReads(log)).toEqual([LOCK, ['open'], ['hello'], ['close'], ['terminate']])
      const free = lane.enterBackground(() => {})
      expect(free).not.toBeNull()
      free!()
    },
  )

  it.each<[string, ResultOf<'bit.check'> | Error]>([
    ['등록 안 됨', { ...CHECK_OK, registered: false }],
    ['단계 실패', { ...CHECK_OK, steps: [{ name: 'find', ok: false, code: 'E-BIT-NOT-FOUND' }] }],
    ['bit.check 실패', new BridgeError('E-BIT-DB-FAILED')],
  ])('AC-8021.4 bit.check가 %s이면 알리지 않고 멈춘다', async (_name, check) => {
    const { log, run } = setup({ check })
    await run()
    expect(afterReads(log)).toEqual([LOCK, ['open'], ['hello'], ['bit.check', {}], ['close'], ['terminate']])
  })

  it('AC-8021.4 hello가 판 오류(E-HELPER-OLD)면 bit.check 없이 표시 없이 잡고 그 번호만 알리고 끝낸다', async () => {
    const { log, run } = setup({ hello: { state: 'update-helper', helperVersion: '0.2.0', extensionVersion: '0.1.0', helperUpdateAvailable: false } })
    await run()
    expect(afterReads(log)).toEqual([
      LOCK,
      ['open'],
      ['hello'],
      ['claim', TAB, null],
      ['report', TAB, report(null, null, 'E-HELPER-OLD', true)],
      ['close'],
      ['terminate'],
    ])
  })

  it('AC-8021.4 비트 표시 = 요양기관번호의 SHA-256 16진 64자, 번호를 못 찾은 PC는 표시 null로 잡고 그대로 올린다', async () => {
    const withCode = setup()
    await withCode.run()
    expect(withCode.log.find((entry) => entry[0] === 'claim')).toEqual(['claim', TAB, MARK])
    expect(MARK).toMatch(/^[0-9a-f]{64}$/)

    const noCode = setup({ check: { steps: CHECK_OK.steps, registered: true } })
    await noCode.run()
    expect(noCode.log.find((entry) => entry[0] === 'claim')).toEqual(['claim', TAB, null])
    expect(names(noCode.log).filter((name) => name === 'revenue.days')).toHaveLength(3)
    expect(reports(noCode.log).at(-1)).toEqual(report(Y, '2026-09-01', null, true))
    // 번호 글자는 어디로도 보내지 않는다(표시만)
    expect(JSON.stringify(withCode.log)).not.toContain(CODE)
  })

  it('AC-8021.4 잡지 못하면(다른 PC가 돌거나 다른 의원 비트) 아무 일도 알리지도 않고 닫는다', async () => {
    const { log, run } = setup({ claim: false })
    await run()
    expect(afterReads(log)).toEqual([LOCK, ['open'], ['hello'], ['bit.check', {}], ['claim', TAB, MARK], ['close'], ['terminate']])
  })

  it('AC-8021.4 잡기 부르기가 실패해도 알리지 않고 닫는다', async () => {
    const { log, run } = setup({ claim: new AutoUploadError() })
    await run()
    expect(names(afterReads(log))).toEqual(['lock', 'open', 'hello', 'bit.check', 'claim', 'close', 'terminate'])
  })

  it('AC-8021.4 번호를 못 찾은 PC(표시 null)가 이미 표시가 묶인 의원이라 잡지 못하면(false) 다른 잡기 실패처럼 아무것도 알리지 않고 닫는다', async () => {
    const { log, run } = setup({ check: { steps: CHECK_OK.steps, registered: true }, claim: false })
    expect(await run()).toBe('ended')
    expect(afterReads(log)).toEqual([LOCK, ['open'], ['hello'], ['bit.check', {}], ['claim', TAB, null], ['close'], ['terminate']])
  })

  it('AC-8021.4 판 오류(E-HELPER-OLD)로 표시 없이 잡다가 false면(묶인 의원) 그 번호도 알리지 않는다', async () => {
    const { log, run } = setup({ hello: { state: 'update-helper', helperVersion: '0.2.0', extensionVersion: '0.1.0', helperUpdateAvailable: false }, claim: false })
    expect(await run()).toBe('ended')
    expect(afterReads(log)).toEqual([LOCK, ['open'], ['hello'], ['claim', TAB, null], ['close'], ['terminate']])
  })

  it('AC-8021.4 할 일 없는 그날 처음 열기에 표시 없이 잡다가 false면(묶인 의원) 상태를 알리지 않는다', async () => {
    vi.mocked(uploadPlan).mockReturnValueOnce([])
    const { log, run, deps } = setup({ plan: { months: 2, throughDay: '2026-11-20' }, sales: savedRows(FILL), coverage: [FILL], marks: doneMarks(), claim: false })
    expect(await run()).toBe('ended')
    expect(afterReads(log)).toEqual([LOCK, ['claim', TAB, null]])
    expect(deps.open).not.toHaveBeenCalled()
  })
})

describe('AC-8021.8 통로를 못 잡았거나 화면에게 비켰으면 lane-busy를 돌려준다(통로가 풀리면 다시 해 볼 일)', () => {
  it("AC-8021.8 비트 화면이 통로를 쓰는 중이면 붙지 않고 'lane-busy'다", async () => {
    const { log, run, lane } = setup()
    lane.enterScreen(() => {})
    expect(await run()).toBe('lane-busy')
    expect(afterReads(log)).toEqual([LOCK])
  })

  it("AC-8021.8 도는 중 비트 화면이 붙으려 해 끊었으면 'lane-busy'다", async () => {
    const env = setup({ stream: () => new Promise<StreamResult>(() => {}) })
    const done = env.run()
    await vi.waitFor(() => expect(names(env.log)).toContain('stats.rows'))
    env.lane.enterScreen(() => {})
    expect(await done).toBe('lane-busy')
  })

  it.each<[string, Options, ((env: ReturnType<typeof setup>) => void) | null]>([
    ['다 돌았으면', {}, null],
    ['할 일이 없으면', { plan: { months: 2, throughDay: Y }, sales: savedRows(FILL), coverage: [FILL], marks: doneMarks() }, null],
    ['다른 탭이 잠금을 쥐고 있으면', { locks: 'held' }, null],
    ['비트 PC가 아니면', { hello: { state: 'no-helper', helperUpdateAvailable: false } }, null],
    ['잡지 못하면', { claim: false }, null],
    ['저장 표시 읽기가 실패하면', { readFail: true }, null],
    ['도는 중 탭이 숨으면', { stream: () => new Promise<StreamResult>(() => {}) }, (env) => env.page.hide()],
    ['도는 중 앱 틀을 떠나면', { stream: () => new Promise<StreamResult>(() => {}) }, (env) => env.controller.abort()],
  ])("AC-8021.8 %s 'ended'다(통로 때문에 멈춘 것이 아님)", async (_name, options, interrupt) => {
    const env = setup(options)
    const done = env.run()
    if (interrupt !== null) {
      await vi.waitFor(() => expect(names(env.log)).toContain('stats.rows'))
      interrupt(env)
    }
    expect(await done).toBe('ended')
  })

  it("AC-8021.8 탭이 숨어 있어 붙지 않았으면 'ended'다(보이면 다시 하는 것은 앱 틀 몫)", async () => {
    const { run, page } = setup()
    page.visibilityState = 'hidden'
    expect(await run()).toBe('ended')
  })
})

describe('AC-8021.6 5분 · 숨김 · 비트 화면 · 떠남', () => {
  it('AC-8021.6 첫 도우미 일에서 5분이 지나면 새 일을 시작하지 않는다(하던 일은 끝낸다) → report(done 참)', async () => {
    const clock = { now: 0 }
    const env = setup({
      revenue: async (range) => ((clock.now += 3 * MINUTE), revenueOk(range)),
      stream: async (range) => ((clock.now += 3 * MINUTE), { id: `s-${range.from}`, count: 1 }),
    })
    env.deps.now = () => clock.now
    await env.run()
    expect(names(env.log).filter((name) => name === 'revenue.days' || name === 'stats.rows')).toEqual(['revenue.days', 'stats.rows'])
    expect(names(env.log)).toContain('saveStats')
    expect(reports(env.log).at(-1)).toEqual(report(Y, '2026-11-01', null, true))
  })

  it("AC-2502.1 5분 한도로 남은 일을 두고 멈추면 'more'다(알리기는 지금 그대로 done 참)", async () => {
    const clock = { now: 0 }
    const env = setup({
      revenue: async (range) => ((clock.now += 3 * MINUTE), revenueOk(range)),
      stream: async (range) => ((clock.now += 3 * MINUTE), { id: `s-${range.from}`, count: 1 }),
    })
    env.deps.now = () => clock.now
    expect(await env.run()).toBe('more')
    expect(reports(env.log).at(-1)).toEqual(report(Y, '2026-11-01', null, true))
  })

  it("AC-2502.1 마지막 일이 5분 한도를 넘겨 끝나도 'more'이고, 한도 안에 다 돌면 'ended'다", async () => {
    const late = { now: 0 }
    const over = setup({ stream: async (range) => ((late.now += 6 * MINUTE), { id: `s-${range.from}`, count: 1 }) })
    over.deps.now = () => late.now
    const first = await over.run()
    expect(names(over.log)).toContain('saveStats')
    expect(first).toBe('more')
    const inTime = setup()
    expect(await inTime.run()).toBe('ended')
  })

  it.each<[string, (env: ReturnType<typeof setup>) => void]>([
    ['탭이 숨으면(visibilitychange)', (env) => env.page.hide()],
    ['비트 화면이 붙으려 하면(bitLane)', (env) => void env.lane.enterScreen(() => {})],
    ['앱 틀을 떠나면(abort)', (env) => env.controller.abort()],
  ])('AC-8021.6 %s 하던 요청을 그 자리에서 끊고(통로·Worker 닫음, 그 일은 저장 안 함) 오류 없이 마친다', async (_name, interrupt) => {
    const env = setup({ stream: () => new Promise<StreamResult>(() => {}) })
    const done = env.run()
    await vi.waitFor(() => expect(names(env.log)).toContain('stats.rows'))
    interrupt(env)
    await done
    expect(names(env.log)).not.toContain('saveStats')
    expect(names(env.log).filter((name) => name === 'revenue.days')).toHaveLength(1)
    expect(names(env.log).slice(-3)).toEqual(['close', 'terminate', 'report'])
    expect(reports(env.log).at(-1)).toEqual(report(null, null, null, true))
    expect(env.page.listeners.size).toBe(0)
  })

  it('AC-8021.6·AC-8021.8 비트 화면이 붙으려 하면 끊은 뒤 차례를 놓아 그 화면이 붙는다', async () => {
    const env = setup({ stream: () => new Promise<StreamResult>(() => {}) })
    const done = env.run()
    await vi.waitFor(() => expect(names(env.log)).toContain('stats.rows'))
    const onFree = vi.fn()
    expect(env.lane.enterScreen(onFree)).toBe(false)
    await done
    expect(onFree).toHaveBeenCalledTimes(1)
  })
})

describe('AC-8021.7 실패 번호', () => {
  it.each<[string, Options]>([
    ['E-BIT-READ-FAILED', { revenue: async (range) => (range.to === Y ? Promise.reject(new BridgeError('E-BIT-READ-FAILED')) : revenueOk(range)) }],
    ['E-BRIDGE-BAD-REPLY', { revenue: async (range) => (range.to === Y ? Promise.reject(new BridgeError('E-BRIDGE-BAD-REPLY')) : revenueOk(range)) }],
    ['E-REVENUE-SAVE-FAILED', { saveRevenue: async (range) => (range.to === Y ? Promise.reject(new RevenueStoreError('E-REVENUE-SAVE-FAILED')) : undefined) }],
  ])('AC-8021.7 매출 덩어리만 실패로 치는 번호(%s)면 다음 일을 계속하고 마지막에 그 번호를 알린다', async (code, options) => {
    const { log, run } = setup(options)
    await run()
    expect(names(log).filter((name) => name === 'revenue.days' || name === 'stats.rows')).toEqual(['revenue.days', 'stats.rows', 'revenue.days', 'revenue.days'])
    // 어제 덩어리(10-24 ~ 11-23)가 빠져 through는 10-23, 끊김 없는 날이 9-23부터면 10월 1일, 9-01부터면 9월 1일
    expect(reports(log)).toEqual([
      report(null, null, code, false),
      report(null, null, code, false),
      report('2026-10-23', '2026-10-01', code, false),
      report('2026-10-23', '2026-09-01', code, false),
      report('2026-10-23', '2026-09-01', code, true),
    ])
  })

  it.each<[string, Options]>([
    ['E-BRIDGE-BAD-REPLY', { stream: () => Promise.reject(new BridgeError('E-BRIDGE-BAD-REPLY')) }],
    ['E-STATS-SAVE-FAILED', { saveStats: () => Promise.reject(new StorageError('E-STATS-SAVE-FAILED')) }],
  ])('AC-8021.7 통계 덩어리만 실패로 치는 번호(%s)면 매출 일을 계속하고 마지막에 그 번호를 알린다', async (code, options) => {
    const { log, run } = setup(options)
    await run()
    expect(names(log).filter((name) => name === 'revenue.days')).toHaveLength(3)
    expect(reports(log).at(-1)).toEqual(report(null, null, code, true))
  })

  it.each<[string, Options, string]>([
    ['그 밖 번호', { stream: () => Promise.reject(new BridgeError('E-HELPER-UNKNOWN-COMMAND')) }, 'E-HELPER-UNKNOWN-COMMAND'],
    ['Worker 계산 시간 넘김', { view: () => Promise.reject(new AnalyzeError('E-ANALYZE-TIMEOUT')) }, 'E-ANALYZE-TIMEOUT'],
    ['확인 필요(불완전한 답)', { view: (req) => ({ ...viewOk(req), quality: 'incomplete', months: null, days: null }) }, 'E-BIT-DATA-UNSURE'],
    ['번호 없는 오류(글은 보내지 않음)', { view: () => Promise.reject(new Error('가짜환자 홍길동 차트 12345')) }, 'E-AUTO-UPLOAD'],
  ])('AC-8021.7 %s면 거기서 멈추고 그 번호를 알린다', async (_name, options, code) => {
    const { log, run } = setup(options)
    await run()
    expect(names(log).filter((name) => name === 'revenue.days')).toHaveLength(1)
    expect(names(log)).not.toContain('saveStats')
    expect(reports(log)).toEqual([report(null, null, null, false), report(null, null, code, true)])
    expect(JSON.stringify(log)).not.toContain('홍길동')
  })

  it('AC-8021.7 다 되면 오류 칸을 비운다(마지막 report의 error null)', async () => {
    const { log, run } = setup()
    await run()
    expect(reports(log).every((entry) => (entry as { error: unknown }).error === null)).toBe(true)
  })
})

describe('AC-8021.11 묶음 정의를 다 읽은 뒤 모든 통계 요청에 싣는다', () => {
  it('AC-8021.11 묶음 정의를 다 읽기 전에는 잠금·통로·도우미 요청을 시작하지 않는다', async () => {
    let resolve: (groups: UploadGroups) => void = () => {}
    const groups = new Promise<UploadGroups>((done) => (resolve = done))
    const { log, run } = setup({ groups })
    const done = run()
    await vi.waitFor(() => expect(names(log)).toContain('readGroups'))
    await new Promise((wait) => setTimeout(wait, 10))
    expect(names(log).filter((name) => !READS.includes(name))).toEqual([])
    resolve(GROUPS)
    await done
    expect(names(log)).toContain('stats.rows')
  })

  it('AC-8021.11 처방 묶음과 Block·물리치료 묶음 정의를 모든 통계 요청(옛 조각 포함)에 같이 싣는다', async () => {
    const { run } = setup({ plan: { months: 36, throughDay: null }, groups: { rx: [G1], sunap: SUNAP_DEFS, inj: null } })
    await run()
    expect(load.mock.calls.length).toBeGreaterThan(1)
    for (const [, req] of load.mock.calls) {
      expect(req.groups).toEqual([G1])
      expect(req.sunap).toEqual(SUNAP_DEFS)
      expect(req.closeToday).toBe(false)
      expect(req.today).toBe(TODAY)
    }
  })

  it('AC-8021.11 묶음 정의 읽기가 실패하면 통계 일은 하지 않고(매출 일은 한다) 그 번호를 알린다', async () => {
    const { log, run } = setup({ groups: new Error('묶음 읽기 실패') })
    await run()
    expect(load).not.toHaveBeenCalled()
    expect(names(log)).not.toContain('stats.rows')
    expect(names(log).filter((name) => name === 'revenue.days')).toHaveLength(3)
    expect(reports(log).at(-1)).toEqual(report(null, null, 'E-STATS-GROUP-READ-FAILED', true))
  })

  it('AC-8021.11·AC-8204.6·AC-1906.4 uploadGroupsOf: 처방 묶음은 groupDefs 그대로, 수납일지 Block·물리치료 둘 다 고른 묶음이 있을 때만 sunap, 기본 주사 묶음은 defaultInjGroup, injOthers = 나머지 처방 든 묶음', () => {
    const rows: StatsRxGroup[] = [
      { id: 'g-b', name: '가짜 블록', codes: ['BB100'], sortOrder: 1 },
      { id: 'g-a', name: '가짜 처치', codes: ['AA154'], sortOrder: 0 },
      { id: 'g-p', name: '가짜 물리', codes: ['PT100'], sortOrder: 2, out: ['PT900'] },
    ]
    const defs = groupDefs(rows)
    const inj = defaultInjGroup(rows)
    const injOthers = [
      { key: groupKey(['AA154'], rows[1]), name: '가짜 처치' },
      { key: groupKey(['PT100'], rows[2]), name: '가짜 물리' },
    ]
    expect(uploadGroupsOf(rows, { blockGroup: 'g-b', ptGroup: 'g-p' })).toEqual({ rx: defs, sunap: { block: defs[1], pt: defs[2] }, inj, injOthers })
    expect(uploadGroupsOf(rows, { blockGroup: 'g-b', ptGroup: null })).toEqual({ rx: defs, sunap: null, inj, injOthers })
    expect(uploadGroupsOf(rows, { blockGroup: 'g-b', ptGroup: 'gone' })).toEqual({ rx: defs, sunap: null, inj, injOthers })
    expect(uploadGroupsOf([], { blockGroup: null, ptGroup: null })).toEqual({ rx: [], sunap: null, inj: null, injOthers: [] })
  })

  it('AC-8204.6 uploadGroupsOf의 inj: 처방이 든 묶음 가운데 이름에 주사가 든 첫 묶음 → 없으면 처방이 든 첫 묶음 → 없으면 null({ key: groupKey(codes, 묶음), name })', () => {
    const rows: StatsRxGroup[] = [
      { id: 'g-a', name: '가짜 처치', codes: ['AA154'], sortOrder: 0 },
      { id: 'g-e', name: '빈 주사', codes: [], sortOrder: 1 },
      { id: 'g-i', name: '가짜 주사', codes: ['IN100'], sortOrder: 2, out: ['IN900'] },
    ]
    const none = { blockGroup: null, ptGroup: null }
    expect(uploadGroupsOf(rows, none).inj).toEqual({ key: groupKey(['IN100'], rows[2]), name: '가짜 주사' })
    expect(uploadGroupsOf(rows.slice(0, 2), none).inj).toEqual({ key: groupKey(['AA154'], rows[0]), name: '가짜 처치' })
    expect(uploadGroupsOf([rows[1]], none).inj).toBeNull()
  })
})

// 고른 처방 싣기(spec rx-month-once AC-4304.3, design.md '5. 저절로 올리기'). 고른 처방 묶음·열쇠는 지어낸 값이다
describe('AC-4304.3 고른 처방을 모든 통계 요청에 싣고 uploadPlan에 열쇠를 준다', () => {
  const PICKS = { key: groupKey(['AA154', 'BB100']), codes: ['AA154', 'BB100'] }
  const OLD_PICK = 't1111111111111111'
  const WITH_INJ: UploadGroups = { rx: [G1], sunap: null, inj: INJ }
  const planned = vi.mocked(uploadPlan)
  beforeEach(() => {
    planned.mockClear()
  })

  it.each<[string, UploadGroups, unknown]>([
    ['고른 처방 있음 → 그 묶음', { ...WITH_INJ, picks: PICKS }, PICKS],
    ['고른 처방 없음(null) → null', { ...WITH_INJ, picks: null }, null],
    ['고른 처방 못 읽음(열쇠 없음) → null', WITH_INJ, null],
  ])('AC-4304.3 %s: 통계 조각·주사치료 현황의 requestLoad 둘 다에 monthOnce: { picks }를 늘 싣는다', async (_name, groups, picks) => {
    const { log, run } = setup({ groups, injMarks: [] })
    await run()
    expect(names(log).filter((name) => name === 'stats.rows')).toHaveLength(2)
    expect(load).toHaveBeenCalledTimes(2)
    for (const [, req] of load.mock.calls) expect(req.monthOnce).toEqual({ picks })
    expect(names(log)).toContain('inj')
  })

  it.each<[string, boolean | undefined]>([
    ['again 참', true],
    ['again 거짓', false],
    ['again 없음', undefined],
  ])('AC-2502.3 %s: deps.again을 uploadPlan에 그대로 넘긴다(초안과 도우미 판을 안 뒤 둘 다)', async (_name, again) => {
    const env = setup()
    if (again !== undefined) (env.deps as { again?: boolean }).again = again
    await env.run()
    expect(planned.mock.calls.length).toBeGreaterThanOrEqual(2)
    for (const [input] of planned.mock.calls) expect(input.again).toBe(again)
  })

  it('AC-2502.3 again 참이어도 남은 일이 없으면(그날 두 번째 열기·다 저장) 서버 읽기만 하고 도우미에 붙지 않는다', async () => {
    const env = setup({ plan: { months: 2, throughDay: Y }, sales: savedRows(FILL), coverage: [FILL], marks: doneMarks() })
    ;(env.deps as { again?: boolean }).again = true
    expect(await env.run()).toBe('ended')
    expect(afterReads(env.log)).toEqual([])
    expect(env.deps.open).not.toHaveBeenCalled()
  })

  it.each<[string, UploadGroups | Error, string | null | undefined]>([
    ['고른 처방 있음 → 그 열쇠', { ...GROUPS, picks: PICKS }, PICKS.key],
    ['고른 처방 없음 → null', { ...GROUPS, picks: null }, null],
    ['고른 처방 못 읽음 → undefined', GROUPS, undefined],
    ['묶음 정의 못 읽음 → undefined', new Error('묶음 읽기 실패'), undefined],
  ])('AC-4304.3 %s: uploadPlan에 pickKey를 준다(초안과 도우미 판을 안 뒤 둘 다)', async (_name, groups, pickKey) => {
    const { run } = setup({ groups })
    await run()
    expect(planned.mock.calls.length).toBeGreaterThanOrEqual(2)
    for (const [input] of planned.mock.calls) {
      expect(input.pickKey).toBe(pickKey)
      if (pickKey !== undefined) expect('pickKey' in input).toBe(true)
    }
  })

  it('AC-4304.3 고른 처방 열쇠가 저장 표시 열쇠와 다르면 그날 처음 열기에 통계 새 조각을 다시 저장한다 — 고른 처방을 못 읽으면 고르기 조건을 보지 않는다', async () => {
    const done = doneMarks()
    const marks: StatsMarks = { ...done, days: done.days.map((row) => ({ ...row, onceTo: earlier(monthRange(row.day.slice(0, 7)).to, Y), pickKey: OLD_PICK })) }
    const base: Options = { plan: { months: 2, throughDay: '2026-11-22' }, sales: savedRows(FILL), coverage: [FILL], marks }
    const changed = setup({ ...base, groups: { ...GROUPS, picks: PICKS } })
    await changed.run()
    expect(changed.log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1])).toEqual([PART.read])
    expect(changed.log.find((entry) => entry[0] === 'load')![1]).toEqual({ ...loadReq(PART.read), monthOnce: { picks: PICKS } })
    expect(names(changed.log)).toContain('saveStats')
    const unread = setup({ ...base, groups: GROUPS })
    await unread.run()
    expect(names(unread.log)).not.toContain('stats.rows')
    const same = setup({ ...base, groups: { ...GROUPS, picks: { ...PICKS, key: OLD_PICK } } })
    await same.run()
    expect(names(same.log)).not.toContain('stats.rows')
  })
})

describe('AC-8021.1·AC-8024.7 원장 길 · 데스크 길 고르기', () => {
  const accessWith = (plan: MyUploadPlan | null | Error) =>
    ({ readPlan: vi.fn(async () => (plan instanceof Error ? Promise.reject(plan) : plan)) }) as unknown as UploadAccess

  it('AC-8021.1 원장 계획이 줄을 주면 원장 길이고 데스크 계획은 읽지 않는다', async () => {
    const owner = accessWith(PLAN)
    const desk = accessWith(PLAN)
    expect(await pickAccess([owner, desk])).toEqual({ access: owner, plan: PLAN })
    expect(desk.readPlan).not.toHaveBeenCalled()
  })

  it('AC-8024.7 원장 계획이 없고 데스크 계획이 줄을 주면 데스크 길이다', async () => {
    const owner = accessWith(null)
    const desk = accessWith({ months: 12, throughDay: '2026-11-20' })
    expect(await pickAccess([owner, desk])).toEqual({ access: desk, plan: { months: 12, throughDay: '2026-11-20' } })
  })

  it('AC-8021.1 둘 다 없으면 null(승인 전·다른 계정·보는 중), 읽기가 실패하면 거절한다', async () => {
    expect(await pickAccess([accessWith(null), accessWith(null)])).toBeNull()
    await expect(pickAccess([accessWith(new AutoUploadError()), accessWith(PLAN)])).rejects.toBeInstanceOf(AutoUploadError)
  })
})

describe('AC-8204 저절로 올리기 마지막 할 일 — 최근 3달 주사치료 현황 저장', () => {
  const INJ_READ = { from: '2026-08-01', to: Y }
  const INJ_MONTHS = ['2026-09', '2026-10', '2026-11']
  const GROUPS_INJ: UploadGroups = { rx: [G1], sunap: SUNAP_DEFS, inj: INJ }
  // 그날 처음 열기(through_day < 어제), 매출·통계는 다 올라옴 → 할 일 = 어제 매출 다시 읽기 + inj-week
  const ONLY_INJ: Options = {
    plan: { months: 2, throughDay: '2026-11-22' },
    sales: savedRows(FILL),
    coverage: [FILL],
    marks: doneMarks(),
    groups: GROUPS_INJ,
    injMarks: [],
  }
  const YY = { from: Y, to: Y }
  const ask = (month: string) => ({ months: [month], group: INJ.key })
  const rowOf = (month: string) => {
    const page = pageOf(month)
    return { month, grp: INJ.key, loaded_to: page.month.to, page: { v: 1, group: INJ.name, ...page } }
  }
  const DONE = report(Y, '2026-09-01', null, false)
  const tasksRun = (log: Entry[]) => names(log).filter((name) => name === 'revenue.days' || name === 'stats.rows' || name === 'inj')

  it('AC-8204.4·AC-4304.3 stats.rows(read) → requestLoad(keep, 처방·수납 묶음 그대로) → 세 달을 requestInjWeek로 한 달씩 → ready 장만 saveInjWeeks — 통계 줄·덮은 기간은 저장하지 않는다', async () => {
    const { log, run, worker } = setup(ONLY_INJ)
    await run()
    expect(log.slice(0, READS.length)).toEqual(expect.arrayContaining([['readInjMarks', '2026-09-01', Y]]))
    expect(afterReads(log)).toEqual([
      LOCK,
      ['open'],
      ['hello'],
      ['bit.check', {}],
      ['claim', TAB, MARK],
      ['revenue.days', YY],
      ['saveRevenue', YY],
      ['report', TAB, DONE],
      ['stats.rows', INJ_READ],
      ['load', loadReq(INJ_READ, [G1], SUNAP_DEFS)],
      ['inj', ask('2026-09')],
      ['inj', ask('2026-10')],
      ['inj', ask('2026-11')],
      ['saveInjWeeks', INJ_MONTHS.map(rowOf)],
      ['report', TAB, DONE],
      ['report', TAB, { ...DONE, done: true }],
      ['close'],
      ['terminate'],
    ])
    expect(injAsk.mock.calls.every(([target]) => target === worker)).toBe(true)
    expect(names(log)).not.toContain('saveStats')
  })

  it('AC-8204.4 inj-week는 다른 모든 할 일 뒤에 돈다(처음 2달: 매출·통계·매출·매출 → inj-week)', async () => {
    const { log, run } = setup({ groups: GROUPS_INJ, injMarks: [] })
    await run()
    expect(tasksRun(log)).toEqual(['revenue.days', 'stats.rows', 'revenue.days', 'revenue.days', 'stats.rows', 'inj', 'inj', 'inj'])
    expect(names(log).filter((name) => name === 'saveInjWeeks')).toHaveLength(1)
    expect(reports(log).at(-1)).toEqual(report(Y, '2026-09-01', null, true))
  })

  it('AC-8204.4 첫 도우미 일에서 5분이 지났으면 inj-week를 시작하지 않는다', async () => {
    const clock = { now: 0 }
    const env = setup({ ...ONLY_INJ, revenue: async (range) => ((clock.now += 6 * MINUTE), revenueOk(range)) })
    env.deps.now = () => clock.now
    await env.run()
    expect(tasksRun(env.log)).toEqual(['revenue.days'])
    expect(names(env.log)).not.toContain('saveInjWeeks')
    expect(reports(env.log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it.each<[string, (env: ReturnType<typeof setup>) => void]>([
    ['탭이 숨으면', (env) => env.page.hide()],
    ['비트 화면이 붙으려 하면', (env) => void env.lane.enterScreen(() => {})],
    ['앱 틀을 떠나면', (env) => env.controller.abort()],
  ])('AC-8204.4 묻는 중 %s 그 자리에서 끊고(통로·Worker 닫음) 저장하지 않고 오류 없이 마친다', async (_name, interrupt) => {
    const env = setup({ ...ONLY_INJ, injWeek: () => new Promise<InjWeekView>(() => {}) })
    const done = env.run()
    await vi.waitFor(() => expect(names(env.log)).toContain('inj'))
    interrupt(env)
    await done
    expect(names(env.log)).not.toContain('saveInjWeeks')
    expect(names(env.log).filter((name) => name === 'inj')).toHaveLength(1)
    expect(names(env.log).slice(-3)).toEqual(['close', 'terminate', 'report'])
    expect(reports(env.log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-8204.4 확인 필요(quality가 valid 아님)면 묻지 않고 E-BIT-DATA-UNSURE로 멈춘다', async () => {
    const { log, run } = setup({ ...ONLY_INJ, view: (req) => ({ ...viewOk(req), quality: 'incomplete', months: null, days: null }) })
    await run()
    expect(names(log)).not.toContain('inj')
    expect(names(log)).not.toContain('saveInjWeeks')
    expect(reports(log)).toEqual([DONE, report(Y, '2026-09-01', 'E-BIT-DATA-UNSURE', true)])
  })

  it.each<InjWeekView['kind']>(['none', 'old-helper', 'no-group'])('AC-8204.5 Worker 답이 %s이면 저장 없이 오류 번호도 없다', async (kind) => {
    const { log, run } = setup({ ...ONLY_INJ, injWeek: () => ({ kind }) as InjWeekView })
    await run()
    expect(names(log)).toContain('inj')
    expect(names(log)).not.toContain('saveInjWeeks')
    expect(reports(log)).toEqual([DONE, DONE, { ...DONE, done: true }])
  })

  it('AC-8204.4 ready 답의 장만 저장한다(ready가 아닌 달은 뺌)', async () => {
    const { log, run } = setup({ ...ONLY_INJ, injWeek: (req) => (req.months[0] === '2026-10' ? { kind: 'none' } : injReady(req)) })
    await run()
    expect(log.find((entry) => entry[0] === 'saveInjWeeks')).toEqual(['saveInjWeeks', [rowOf('2026-09'), rowOf('2026-11')]])
  })

  it.each<[string, Options]>([
    ['E-BIT-READ-FAILED', { stream: () => Promise.reject(new BridgeError('E-BIT-READ-FAILED')) }],
    ['E-BRIDGE-BAD-REPLY', { stream: () => Promise.reject(new BridgeError('E-BRIDGE-BAD-REPLY')) }],
    ['E-STATS-SAVE-FAILED', { saveInj: () => Promise.reject(new StorageError('E-STATS-SAVE-FAILED')) }],
  ])('AC-8204.5 읽기·저장 실패(%s)는 덩어리 실패 번호로 알린다(통계 할 일과 같은 규칙)', async (code, options) => {
    const { log, run } = setup({ ...ONLY_INJ, ...options })
    await run()
    expect(reports(log)).toEqual([DONE, { ...DONE, error: code }, { ...DONE, error: code, done: true }])
  })

  it.each<[string, Options, string]>([
    ['Worker 계산 시간 넘김', { injWeek: () => Promise.reject(new AnalyzeError('E-ANALYZE-TIMEOUT')) }, 'E-ANALYZE-TIMEOUT'],
    ['그 밖 번호', { stream: () => Promise.reject(new BridgeError('E-HELPER-UNKNOWN-COMMAND')) }, 'E-HELPER-UNKNOWN-COMMAND'],
    ['번호 없는 오류(글은 보내지 않음)', { injWeek: () => Promise.reject(new Error('가짜환자 홍길동 차트 12345')) }, 'E-AUTO-UPLOAD'],
  ])('AC-8204.5 %s면 거기서 멈추고 그 번호를 알린다', async (_name, options, code) => {
    const { log, run } = setup({ ...ONLY_INJ, ...options })
    await run()
    expect(names(log)).not.toContain('saveInjWeeks')
    expect(reports(log)).toEqual([DONE, report(Y, '2026-09-01', code, true)])
    expect(JSON.stringify(log)).not.toContain('홍길동')
  })

  it.each<[string, Options, string | null]>([
    ['저장 표시 읽기 실패(표가 아직 없음 포함)', { injMarks: new StorageError('E-STATS-READ-FAILED') }, null],
    ['기본 주사 묶음 없음', { groups: { ...GROUPS_INJ, inj: null } }, null],
    ['묶음 읽기 실패', { groups: new Error('묶음 읽기 실패') }, 'E-STATS-GROUP-READ-FAILED'],
  ])('AC-8204.2 %s면 inj-week 할 일만 없고 다른 할 일·알리기는 그대로 돈다', async (_name, options, error) => {
    const { log, run } = setup({ ...ONLY_INJ, ...options })
    await run()
    expect(tasksRun(log)).toEqual(['revenue.days'])
    expect(names(log)).not.toContain('saveInjWeeks')
    expect(reports(log).at(-1)).toEqual(report(Y, '2026-09-01', error, true))
  })

  it('AC-8204.3 같은 날 두 번째 열기(through_day = Y)면 표시가 옛것이어도 inj-week가 없어 서버 읽기만 하고 도우미에 붙지 않는다(readAll null)', async () => {
    const stale: InjWeekMark[] = INJ_MONTHS.map((month) => ({ month, grp: 't1111111111111111', loadedTo: monthRange(month).from }))
    const { log, run, deps } = setup({ ...ONLY_INJ, plan: { months: 2, throughDay: Y }, injMarks: stale })
    expect(await run()).toBe('ended')
    expect(afterReads(log)).toEqual([])
    expect(deps.open).not.toHaveBeenCalled()
  })
})

// 저장 묶음 병원마다 고르기(spec inj-group AC-8303.2·AC-8303.3, design.md §4). 묶음 이름·id·처방은 지어낸 값이다
describe('AC-8303 저절로 올리기 — 고른 묶음으로 저장 묶음', () => {
  const ROWS: StatsRxGroup[] = [
    { id: 'g-i', name: '가짜 C-arm 주사', codes: ['IN100'], sortOrder: 0 },
    { id: 'g-k', name: '가짜 block', codes: ['BK100', 'BK200'], sortOrder: 1, out: ['BK900'] },
    { id: 'g-e', name: '빈 묶음', codes: [], sortOrder: 2 },
  ]
  const NONE = { blockGroup: null, ptGroup: null }
  const OLD_KEY = groupKey(['IN100'], ROWS[0]!)
  const NEW_KEY = groupKey(['BK100', 'BK200'], ROWS[1]!)

  it('AC-8303.2 uploadGroupsOf의 inj = saveInjGroup(rows, 셋째 인자): 고른 묶음이 처방이 든 묶음이면 그 묶음 { key, name }', () => {
    expect(uploadGroupsOf(ROWS, NONE, 'g-k').inj).toEqual({ key: NEW_KEY, name: '가짜 block' })
    expect(uploadGroupsOf(ROWS, NONE, 'g-k').inj).toEqual(saveInjGroup(ROWS, 'g-k'))
    // 처방·수납 묶음은 셋째 인자와 상관없다
    expect(uploadGroupsOf(ROWS, { blockGroup: 'g-k', ptGroup: 'g-i' }, 'g-k')).toEqual({
      rx: groupDefs(ROWS),
      sunap: { block: groupDefs(ROWS)[1], pt: groupDefs(ROWS)[0] },
      inj: { key: NEW_KEY, name: '가짜 block' },
      injOthers: [{ key: OLD_KEY, name: '가짜 C-arm 주사' }],
    })
  })

  it('AC-8303.2 고른 묶음이 null·지워짐(목록에 없음)·처방이 빔이면 기본 규칙(이름에 주사 → 처방이 든 첫 묶음)', () => {
    const fallback = { key: OLD_KEY, name: '가짜 C-arm 주사' }
    expect(uploadGroupsOf(ROWS, NONE, null).inj).toEqual(fallback)
    expect(uploadGroupsOf(ROWS, NONE, 'gone').inj).toEqual(fallback)
    expect(uploadGroupsOf(ROWS, NONE, 'g-e').inj).toEqual(fallback)
    expect(uploadGroupsOf([ROWS[2]!], NONE, 'g-e').inj).toBeNull()
  })

  it('AC-8303.2 셋째 인자가 없으면 지금 그대로(defaultInjGroup)', () => {
    expect(uploadGroupsOf(ROWS, NONE).inj).toEqual(defaultInjGroup(ROWS))
    expect(uploadGroupsOf(ROWS, NONE)).toEqual(uploadGroupsOf(ROWS, NONE, null))
  })

  it('AC-8303.3 고른 묶음이 바뀌면 같은 최근 3달 저장 표시(앞 묶음 열쇠·다 불러옴)로 uploadPlan에 inj-week 할 일이 생긴다(고르기 전에는 없음)', () => {
    const months = ['2026-09', '2026-10', '2026-11']
    const marks: InjWeekMark[] = months.map((month) => ({ month, grp: OLD_KEY, loadedTo: earlier(monthRange(month).to, Y) }))
    const base = { today: TODAY, months: 2, throughDay: '2026-11-22', sales: savedRows(FILL), coverage: [FILL], marks: doneMarks(), groups: { rx: true, sunap: false }, helperVersion: null }
    const planFor = (chosen: string | null) => {
      const inj = uploadGroupsOf(ROWS, NONE, chosen).inj!
      return uploadPlan({ ...base, inj: { key: inj.key, marks } }).filter((task) => task.kind === 'inj-week')
    }
    expect(planFor(null)).toEqual([])
    expect(planFor('g-k')).toEqual([{ kind: 'inj-week', months, read: { from: '2026-08-01', to: Y }, jobs: [{ key: NEW_KEY, months }] }])
  })

  it('AC-8303.3 그 할 일은 새 저장 묶음 열쇠로 세 달을 물어 새 묶음 장으로 덮어 저장한다(grp·묶음 이름이 새 묶음)', async () => {
    const months = ['2026-09', '2026-10', '2026-11']
    const marks: InjWeekMark[] = months.map((month) => ({ month, grp: OLD_KEY, loadedTo: earlier(monthRange(month).to, Y) }))
    const groups = uploadGroupsOf(ROWS, NONE, 'g-k')
    const { log, run } = setup({ plan: { months: 2, throughDay: '2026-11-22' }, sales: savedRows(FILL), coverage: [FILL], marks: doneMarks(), groups, injMarks: marks })
    await run()
    const asked = log.filter((entry) => entry[0] === 'inj').map((entry) => entry[1])
    expect(asked).toEqual(months.map((month) => ({ months: [month], group: NEW_KEY })))
    const saved = log.find((entry) => entry[0] === 'saveInjWeeks')![1] as { month: string; grp: string; page: { group: string } }[]
    expect(saved.map((row) => [row.month, row.grp, row.page.group])).toEqual(months.map((month) => [month, NEW_KEY, '가짜 block']))
  })
})

// 처방이 든 묶음마다 최근 3달 저장(spec treat-week REQ-1906 AC-1906.4·AC-1906.5, design.md §8). 묶음 이름·열쇠는 지어낸 값이다
describe('AC-1906.4·AC-1906.5 저절로 올리기 — 처방이 든 묶음마다 할 달만 묻고 묶음마다 저장', () => {
  const INJ_READ = { from: '2026-08-01', to: Y }
  const M = ['2026-09', '2026-10', '2026-11']
  const A: InjGroup = { key: 't3333333333333333', name: '가짜 block' }
  const B: InjGroup = { key: 't4444444444444444', name: '가짜 도수' }
  const WITH_OTHERS: UploadGroups = { rx: [G1], sunap: SUNAP_DEFS, inj: INJ, injOthers: [A, B] }
  const done = (key: string): InjWeekMark[] => M.map((month) => ({ month, grp: key, loadedTo: earlier(monthRange(month).to, Y) }))
  // 그날 처음 열기, 매출·통계는 다 올라옴 → 할 일 = 어제 매출 다시 읽기 + inj-week
  const FIRST: Options = { plan: { months: 2, throughDay: '2026-11-22' }, sales: savedRows(FILL), coverage: [FILL], marks: doneMarks(), groups: WITH_OTHERS }
  const ask = (group: InjGroup, month: string) => ['inj', { months: [month], group: group.key }]
  const rowOf = (group: InjGroup, month: string) => {
    const page = pageOf(month)
    return { month, grp: group.key, loaded_to: page.month.to, page: { v: 1, group: group.name, ...page } }
  }
  const DONE = report(Y, '2026-09-01', null, false)
  const injLog = (log: Entry[]) => log.filter((entry) => ['stats.rows', 'load', 'inj', 'saveInjWeeks'].includes(entry[0]))
  const planned = vi.mocked(uploadPlan)
  beforeEach(() => {
    planned.mockClear()
  })

  it('AC-1906.4 uploadGroupsOf의 injOthers = 저장 묶음 밖 처방 든 묶음(목록 차례, 겹친 열쇠는 처음 것만, 처방 빈 묶음 뺌) — 고른 묶음을 바꾸면 그 묶음이 빠진다', () => {
    const rows: StatsRxGroup[] = [
      { id: 'g-a', name: '가짜 처치', codes: ['AA154'], sortOrder: 0 },
      { id: 'g-i', name: '가짜 주사', codes: ['IN100'], sortOrder: 1 },
      { id: 'g-e', name: '빈 묶음', codes: [], sortOrder: 2 },
      { id: 'g-d', name: '가짜 처치 둘', codes: ['AA154'], sortOrder: 3 },
      { id: 'g-k', name: '가짜 block', codes: ['BK100'], sortOrder: 4 },
    ]
    const none = { blockGroup: null, ptGroup: null }
    const keyOf = (index: number) => groupKey(rows[index]!.codes, rows[index]!)
    expect(uploadGroupsOf(rows, none).inj).toEqual({ key: keyOf(1), name: '가짜 주사' })
    expect(uploadGroupsOf(rows, none).injOthers).toEqual([
      { key: keyOf(0), name: '가짜 처치' },
      { key: keyOf(4), name: '가짜 block' },
    ])
    expect(uploadGroupsOf(rows, none, 'g-k').injOthers).toEqual([
      { key: keyOf(0), name: '가짜 처치' },
      { key: keyOf(1), name: '가짜 주사' },
    ])
    expect(uploadGroupsOf([rows[2]!], none).injOthers).toEqual([])
  })

  it('AC-1906.4 할 일 짜기에 { key: 저장 묶음 열쇠, others: injOthers의 열쇠, marks }를 넘긴다(injOthers가 없으면 빈 목록)', async () => {
    const marks = done(INJ.key)
    const env = setup({ ...FIRST, injMarks: marks })
    await env.run()
    expect(planned.mock.calls.length).toBeGreaterThanOrEqual(2)
    // all = 신환 따라가기 한 번 채우기(treat-cohort AC-2573.2) — injFill이 없으면 거짓
    for (const [input] of planned.mock.calls) expect(input.inj).toEqual({ key: INJ.key, others: [A.key, B.key], marks, all: false })
    planned.mockClear()
    const one = setup({ ...FIRST, groups: { rx: [G1], sunap: SUNAP_DEFS, inj: INJ }, injMarks: [] })
    await one.run()
    for (const [input] of planned.mock.calls) expect(input.inj).toEqual({ key: INJ.key, others: [], marks: [], all: false })
  })

  it.each<[string, Options]>([
    ['저장 묶음 없음(inj null)', { groups: { ...WITH_OTHERS, inj: null } }],
    ['표시 읽기 실패', { injMarks: new StorageError('E-STATS-READ-FAILED') }],
  ])('AC-1906.4 %s이면 다른 묶음이 있어도 inj-week 할 일이 없다', async (_name, options) => {
    const { log, run } = setup({ ...FIRST, ...options })
    await run()
    for (const [input] of planned.mock.calls) expect(input.inj).toBeNull()
    expect(names(log)).not.toContain('inj')
    expect(names(log)).not.toContain('saveInjWeeks')
  })

  it('AC-1906.5 비트 읽기·Worker 남김은 한 번이고, jobs 차례로 묶음마다 그 할 달만 한 달씩 물어 그 묶음 이름·열쇠로 저장한다(묶음마다 저장 한 번)', async () => {
    // 저장 묶음은 다 됨 · A는 10월만 모자람(그래서 9월도 할 달 — treat-cohort AC-2573.1 바로 다음 달이 모자라면) · B는 표시 없음
    const marks = [...done(INJ.key), ...done(A.key).filter((mark) => mark.month !== '2026-10')]
    const { log, run, worker } = setup({ ...FIRST, injMarks: marks })
    await run()
    expect(injLog(log)).toEqual([
      ['stats.rows', INJ_READ],
      ['load', loadReq(INJ_READ, [G1], SUNAP_DEFS)],
      ask(A, '2026-09'),
      ask(A, '2026-10'),
      ['saveInjWeeks', [rowOf(A, '2026-09'), rowOf(A, '2026-10')]],
      ask(B, '2026-09'),
      ask(B, '2026-10'),
      ask(B, '2026-11'),
      ['saveInjWeeks', M.map((month) => rowOf(B, month))],
    ])
    expect(injAsk.mock.calls.every(([target]) => target === worker)).toBe(true)
    expect(names(log)).not.toContain('saveStats')
    expect(reports(log)).toEqual([DONE, DONE, { ...DONE, done: true }])
  })

  it('AC-1906.5 표시가 하나도 없으면 저장 묶음 → A → B 차례로 세 달씩 묻고 셋을 따로 저장한다', async () => {
    const { log, run } = setup({ ...FIRST, injMarks: [] })
    await run()
    expect(injLog(log).filter((entry) => entry[0] === 'inj' || entry[0] === 'saveInjWeeks')).toEqual(
      [INJ, A, B].flatMap((group) => [...M.map((month) => ask(group, month)), ['saveInjWeeks', M.map((month) => rowOf(group, month))]]),
    )
  })

  it('AC-1906.5 한 묶음에서 ready 장이 없으면 그 묶음은 저장하지 않고 다음 묶음을 이어 한다', async () => {
    const { log, run } = setup({ ...FIRST, injMarks: [], injWeek: (req) => (req.group === A.key ? { kind: 'none' } : injReady(req)) })
    await run()
    const saved = log.filter((entry) => entry[0] === 'saveInjWeeks').map((entry) => (entry[1] as { grp: string }[])[0]!.grp)
    expect(saved).toEqual([INJ.key, B.key])
    expect(names(log).filter((name) => name === 'inj')).toHaveLength(9)
    expect(reports(log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-1906.5 묶음 사이마다 5분 한도를 보고 넘었으면 남은 묶음은 묻지 않는다(저장한 묶음은 남고 오류 번호 없음)', async () => {
    const clock = { now: 0 }
    const env = setup({ ...FIRST, injMarks: [], saveInj: async () => void (clock.now += 6 * MINUTE) })
    env.deps.now = () => clock.now
    await env.run()
    const asked = env.log.filter((entry) => entry[0] === 'inj').map((entry) => (entry[1] as { group: string }).group)
    expect(asked).toEqual([INJ.key, INJ.key, INJ.key])
    expect(names(env.log).filter((name) => name === 'saveInjWeeks')).toHaveLength(1)
    expect(reports(env.log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-1906.5 묶음 사이에 탭이 숨으면(저장은 끝까지) 남은 묶음은 묻지 않고 오류 없이 마친다', async () => {
    let hide = () => {}
    const env = setup({ ...FIRST, injMarks: [], saveInj: async () => hide() })
    hide = () => env.page.hide()
    await env.run()
    expect(names(env.log).filter((name) => name === 'saveInjWeeks')).toHaveLength(1)
    expect(names(env.log).filter((name) => name === 'inj')).toHaveLength(3)
    expect(reports(env.log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-1906.5 저장 실패(E-STATS-SAVE-FAILED)는 그 할 일의 실패 — 남은 묶음은 하지 않고 덩어리 실패 번호로 알린다', async () => {
    const { log, run } = setup({ ...FIRST, injMarks: [], saveInj: () => Promise.reject(new StorageError('E-STATS-SAVE-FAILED')) })
    await run()
    expect(names(log).filter((name) => name === 'saveInjWeeks')).toHaveLength(1)
    expect(names(log).filter((name) => name === 'inj')).toHaveLength(3)
    expect(reports(log)).toEqual([DONE, { ...DONE, error: 'E-STATS-SAVE-FAILED' }, { ...DONE, error: 'E-STATS-SAVE-FAILED', done: true }])
  })

  it('AC-1906.5 묻기 실패(Worker 계산 시간 넘김)면 거기서 멈추고 그 번호를 알린다(앞 묶음 저장은 남음)', async () => {
    const { log, run } = setup({
      ...FIRST,
      injMarks: [],
      injWeek: (req) => (req.group === A.key ? Promise.reject(new AnalyzeError('E-ANALYZE-TIMEOUT')) : injReady(req)),
    })
    await run()
    const saved = log.filter((entry) => entry[0] === 'saveInjWeeks').map((entry) => (entry[1] as { grp: string }[])[0]!.grp)
    expect(saved).toEqual([INJ.key])
    expect(reports(log)).toEqual([DONE, report(Y, '2026-09-01', 'E-ANALYZE-TIMEOUT', true)])
  })
})

// 신환 따라가기 한 번 채우기(spec treat-cohort REQ-2573 AC-2573.2, design.md §5). injFill = { due, done }을 가짜로 넣고 done()을 부른 때를 log에 남긴다.
// 묶음 이름·열쇠는 지어낸 값이다
describe('AC-2573.2 저절로 올리기 — 신환 따라가기 한 번 채우기(injFill)', () => {
  const M = ['2026-09', '2026-10', '2026-11']
  const A: InjGroup = { key: 't3333333333333333', name: '가짜 block' }
  const B: InjGroup = { key: 't4444444444444444', name: '가짜 도수' }
  const WITH_OTHERS: UploadGroups = { rx: [G1], sunap: SUNAP_DEFS, inj: INJ, injOthers: [A, B] }
  const done = (key: string): InjWeekMark[] => M.map((month) => ({ month, grp: key, loadedTo: earlier(monthRange(month).to, Y) }))
  const FULL = [...done(INJ.key), ...done(A.key), ...done(B.key)]
  // 그날 처음 열기, 매출·통계·세 묶음 세 달 표시가 다 됨 → 할 일 = 어제 매출 다시 읽기(+ all이면 inj-week)
  const FIRST: Options = { plan: { months: 2, throughDay: '2026-11-22' }, sales: savedRows(FILL), coverage: [FILL], marks: doneMarks(), groups: WITH_OTHERS, injMarks: FULL }
  const DONE = report(Y, '2026-09-01', null, false)
  const planned = vi.mocked(uploadPlan)
  const withFill = (env: ReturnType<typeof setup>, due: boolean) => {
    const fill = { due, done: vi.fn(() => void env.log.push(['fillDone'])) }
    env.deps.injFill = fill
    return fill
  }
  const count = (log: Entry[], name: string) => names(log).filter((item) => item === name).length
  const savedKeys = (log: Entry[]) =>
    log.filter((entry) => entry[0] === 'saveInjWeeks').map((entry) => (entry[1] as { grp: string; month: string }[]).map((row) => `${row.grp}|${row.month}`))
  beforeEach(() => {
    planned.mockClear()
  })

  it('AC-2573.2 due 참이면 할 일 짜기에 inj.all 참을 넘겨, 표시가 다 찼어도 묶음마다 세 달을 묻고 저장한 뒤 done()을 한 번 부른다(마지막 저장 뒤 · 알리기 앞)', async () => {
    const env = setup(FIRST)
    const fill = withFill(env, true)
    expect(await env.run()).toBe('ended')
    expect(planned.mock.calls.length).toBeGreaterThanOrEqual(2)
    for (const [input] of planned.mock.calls) expect(input.inj).toEqual({ key: INJ.key, others: [A.key, B.key], marks: FULL, all: true })
    expect(savedKeys(env.log)).toEqual([INJ, A, B].map((group) => M.map((month) => `${group.key}|${month}`)))
    expect(fill.done).toHaveBeenCalledTimes(1)
    const order = names(env.log)
    expect(order.slice(order.lastIndexOf('saveInjWeeks'))).toEqual(['saveInjWeeks', 'fillDone', 'report', 'report', 'close', 'terminate'])
    expect(reports(env.log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-2573.2 같은 날 이어 하기(again 참)에도 due 참이면 세 달 × 묶음 모두 하고 done()을 부른다', async () => {
    const env = setup({ ...FIRST, plan: { months: 2, throughDay: Y } })
    env.deps.again = true
    const fill = withFill(env, true)
    await env.run()
    expect(count(env.log, 'inj')).toBe(9)
    expect(count(env.log, 'saveInjWeeks')).toBe(3)
    expect(fill.done).toHaveBeenCalledTimes(1)
  })

  it('AC-2573.2 due 거짓이거나 injFill이 없으면 inj.all 거짓이고 done()을 부르지 않는다 — 표시가 다 찼으면 inj-week 할 일이 없다', async () => {
    const env = setup(FIRST)
    const fill = withFill(env, false)
    await env.run()
    for (const [input] of planned.mock.calls) expect(input.inj).toEqual({ key: INJ.key, others: [A.key, B.key], marks: FULL, all: false })
    expect(count(env.log, 'inj')).toBe(0)
    expect(fill.done).not.toHaveBeenCalled()
    planned.mockClear()
    const none = setup(FIRST)
    await none.run()
    for (const [input] of planned.mock.calls) expect(input.inj).toEqual({ key: INJ.key, others: [A.key, B.key], marks: FULL, all: false })
    expect(count(none.log, 'inj')).toBe(0)
  })

  it('AC-2573.2 due 거짓이면 지금 규칙의 inj-week 할 일을 다 마쳐도 done()을 부르지 않는다', async () => {
    const env = setup({ ...FIRST, injMarks: [] })
    const fill = withFill(env, false)
    await env.run()
    expect(count(env.log, 'saveInjWeeks')).toBe(3)
    expect(fill.done).not.toHaveBeenCalled()
  })

  it('AC-2573.2 묶음 사이에 5분 한도를 넘어 남은 묶음을 두면 done()을 부르지 않는다', async () => {
    const clock = { now: 0 }
    const env = setup({ ...FIRST, saveInj: async () => void (clock.now += 6 * MINUTE) })
    env.deps.now = () => clock.now
    const fill = withFill(env, true)
    expect(await env.run()).toBe('more')
    expect(count(env.log, 'saveInjWeeks')).toBe(1)
    expect(fill.done).not.toHaveBeenCalled()
  })

  it('AC-2573.2 마지막 묶음 저장 중에 5분 한도를 넘겨도 묶음을 다 마쳤으면 done()을 부른다', async () => {
    const clock = { now: 0 }
    let saves = 0
    const env = setup({ ...FIRST, saveInj: async () => void ((saves += 1) === 3 && (clock.now += 6 * MINUTE)) })
    env.deps.now = () => clock.now
    const fill = withFill(env, true)
    await env.run()
    expect(count(env.log, 'saveInjWeeks')).toBe(3)
    expect(fill.done).toHaveBeenCalledTimes(1)
  })

  it('AC-2573.2 첫 도우미 일에서 5분이 지나 inj-week를 시작하지 않았으면 done()을 부르지 않는다', async () => {
    const clock = { now: 0 }
    const env = setup({ ...FIRST, revenue: async (range) => ((clock.now += 6 * MINUTE), revenueOk(range)) })
    env.deps.now = () => clock.now
    const fill = withFill(env, true)
    await env.run()
    expect(count(env.log, 'inj')).toBe(0)
    expect(fill.done).not.toHaveBeenCalled()
  })

  it('AC-2573.2 묶음 사이에 탭이 숨으면(저장은 끝까지) 남은 묶음을 두고 done()을 부르지 않는다', async () => {
    let hide = () => {}
    const env = setup({ ...FIRST, saveInj: async () => hide() })
    hide = () => env.page.hide()
    const fill = withFill(env, true)
    await env.run()
    expect(count(env.log, 'saveInjWeeks')).toBe(1)
    expect(fill.done).not.toHaveBeenCalled()
  })

  it('AC-2573.2 묻는 중 탭이 숨어 끊기면 done()을 부르지 않는다', async () => {
    const env = setup({ ...FIRST, injWeek: () => new Promise<InjWeekView>(() => {}) })
    const fill = withFill(env, true)
    const running = env.run()
    await vi.waitFor(() => expect(names(env.log)).toContain('inj'))
    env.page.hide()
    await running
    expect(count(env.log, 'saveInjWeeks')).toBe(0)
    expect(fill.done).not.toHaveBeenCalled()
  })

  it.each<[string, Options]>([
    ['저장 실패(E-STATS-SAVE-FAILED)', { saveInj: () => Promise.reject(new StorageError('E-STATS-SAVE-FAILED')) }],
    ['묻기 실패(Worker 계산 시간 넘김)', { injWeek: (req) => (req.group === B.key ? Promise.reject(new AnalyzeError('E-ANALYZE-TIMEOUT')) : injReady(req)) }],
    ['확인 필요(quality가 valid 아님)', { view: (req) => ({ ...viewOk(req), quality: 'incomplete', months: null, days: null }) }],
    ['비트 읽기 실패(E-BIT-READ-FAILED)', { stream: () => Promise.reject(new BridgeError('E-BIT-READ-FAILED')) }],
  ])('AC-2573.2 inj-week 할 일이 %s로 끝나면 done()을 부르지 않는다', async (_name, options) => {
    const env = setup({ ...FIRST, ...options })
    const fill = withFill(env, true)
    await env.run()
    expect(fill.done).not.toHaveBeenCalled()
  })

  it.each<[string, Options]>([
    ['저장 묶음 없음(inj null)', { groups: { ...WITH_OTHERS, inj: null } }],
    ['표시 읽기 실패', { injMarks: new StorageError('E-STATS-READ-FAILED') }],
    ['묶음 읽기 실패', { groups: new Error('묶음 읽기 실패') }],
    ['그날 두 번째 열기(이어 하기 아님)', { plan: { months: 2, throughDay: Y } }],
  ])('AC-2573.2 %s이면 inj-week 할 일이 없어 done()을 부르지 않는다', async (_name, options) => {
    const env = setup({ ...FIRST, ...options })
    const fill = withFill(env, true)
    await env.run()
    expect(count(env.log, 'inj')).toBe(0)
    expect(fill.done).not.toHaveBeenCalled()
  })
})

// ── 통째 저장 board 줄 · 예약 읽기 실패(spec stats-board AC-10027.10, design.md §12 '자동 올리기') ──
// 예약 탭 예약을 읽지 못해도 그 일의 board를 건너뛰지 않고 예약 없이(appts: []) 세어 저장한다 — 예약 카드만 빈 값이다
describe('AC-10027.10 통째 저장 — 예약 읽기가 실패해도 board 줄을 저장한다', () => {
  const TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
  const fakeRow = (key: string, part: string) => ({ key, part, asOf: Y, span: { from: Y, to: Y, prevFrom: null, prevTo: null }, sig: 's0123456789abcdef', body: { v: 1 } }) as unknown as SnapshotRow

  it('AC-10027.10: 예약 읽기가 던지면 board 일에 예약 없이(appts: []) 묻고 board 줄을 저장한다', async () => {
    vi.mocked(requestSections).mockImplementation(async () => ({ kind: 'ready' }) as unknown as BitSectionsView)
    vi.mocked(requestSplit).mockResolvedValue({ kind: 'none' })
    vi.mocked(requestBoard).mockResolvedValue(TOTALS)
    vi.mocked(keyRows).mockImplementation((a) => [fakeRow(a.job.key, 'bit')])
    vi.mocked(boardRow).mockImplementation((a) => (a.totals === null ? null : fakeRow(a.job.key, 'board')))
    vi.mocked(reportRow).mockReturnValue(null)
    vi.mocked(wideRow).mockReturnValue(null)
    const env = setup()
    const saveSnapshots = vi.fn(async (rows: readonly SnapshotRow[]) => ({ saved: rows.length }))
    const readAppts = vi.fn(async () => {
      throw new Error('예약 읽기 실패')
    })
    Object.assign(env.access, { readSnapshotMarks: async () => [], readDoctorLines: async () => [], saveSnapshots, readAppts })
    await env.run()
    expect(readAppts).toHaveBeenCalled()
    expect(requestBoard).toHaveBeenCalled()
    for (const [, req] of vi.mocked(requestBoard).mock.calls) expect(req.appts).toEqual([])
    expect(saveSnapshots.mock.calls.some(([rows]) => rows[0]?.part === 'board')).toBe(true)
  })
})

// ── 통째 저장 · 고른 처방 코드(spec new-stay AC-10906.3·AC-10906.4, design.md '저절로 올리기') ──
// 고른 코드 읽기 칸(readStayCodes)이 없는 옛 호출은 코드 없이 세고 서명은 지금과 같다. 있으면 그 코드를 볼 · 뺄로 나눠 board 묻기에 싣고 서명에 넣는다.
// 코드는 지어낸 값이다
describe('AC-10906.3·AC-10906.4 통째 저장 — 고른 처방 코드(옛 호출 · 새 호출)', () => {
  const TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
  const fakeRow = (key: string, part: string) => ({ key, part, asOf: Y, span: { from: Y, to: Y, prevFrom: null, prevTo: null }, sig: 's0123456789abcdef', body: { v: 1 } }) as unknown as SnapshotRow
  const NO_LINES = { fresh: [], dose: [] }
  const arrange = () => {
    for (const fn of [requestSections, requestSplit, requestBoard, keyRows, boardRow, reportRow, wideRow]) vi.mocked(fn).mockReset()
    vi.mocked(requestSections).mockImplementation(async () => ({ kind: 'ready' }) as unknown as BitSectionsView)
    vi.mocked(requestSplit).mockResolvedValue({ kind: 'none' })
    vi.mocked(requestBoard).mockResolvedValue(TOTALS)
    vi.mocked(keyRows).mockImplementation((a) => [fakeRow(a.job.key, 'bit')])
    vi.mocked(boardRow).mockImplementation((a) => (a.totals === null ? null : fakeRow(a.job.key, 'board')))
    vi.mocked(reportRow).mockReturnValue(null)
    vi.mocked(wideRow).mockReturnValue(null)
    const env = setup()
    const saveSnapshots = vi.fn(async (rows: readonly SnapshotRow[]) => ({ saved: rows.length }))
    Object.assign(env.access, { readSnapshotMarks: async () => [], readDoctorLines: async () => [], saveSnapshots, readAppts: async () => [] })
    return env
  }

  it('AC-10906.3·AC-10906.4: 고른 코드 읽기 칸이 없는 옛 호출이면 코드 없이(빈 볼 · 뺄) board를 묻고 서명은 지금과 같다', async () => {
    const env = arrange()
    await env.run()
    expect(requestBoard).toHaveBeenCalled()
    for (const [, req] of vi.mocked(requestBoard).mock.calls) expect(req.stay).toEqual({ view: [], skip: [] })
    const sig = snapshotSig([G1], null, NO_LINES)
    expect(vi.mocked(keyRows).mock.calls.length).toBeGreaterThan(0)
    for (const [a] of vi.mocked(keyRows).mock.calls) expect(a.sig).toBe(sig)
  })

  it('AC-10906.3·AC-10906.4: readStayCodes가 준 코드를 볼 · 뺄로 나눠(만든 차례) board 묻기에 싣고 서명에 넣는다(도우미 0.13.2 = 새 도우미 아님)', async () => {
    const env = arrange()
    const readStayCodes = vi.fn(async () => [
      { kind: 'skip' as const, code: 'MT20' },
      { kind: 'view' as const, code: 'PT101' },
      { kind: 'skip' as const, code: 'PT102' },
    ])
    Object.assign(env.access, { readStayCodes })
    await env.run()
    expect(readStayCodes).toHaveBeenCalledExactlyOnceWith()
    const stay = { view: ['PT101'], skip: ['MT20', 'PT102'] }
    expect(requestBoard).toHaveBeenCalled()
    for (const [, req] of vi.mocked(requestBoard).mock.calls) expect(req.stay).toEqual(stay)
    const sig = snapshotSig([G1], null, NO_LINES, { ...stay, on: false })
    expect(sig).not.toBe(snapshotSig([G1], null, NO_LINES))
    for (const [a] of vi.mocked(keyRows).mock.calls) expect(a.sig).toBe(sig)
    for (const [a] of vi.mocked(boardRow).mock.calls) expect(a.sig).toBe(sig)
  })
})
