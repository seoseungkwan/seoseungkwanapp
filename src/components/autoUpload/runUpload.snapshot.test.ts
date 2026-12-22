import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createBitLane } from '@/components/claim/bitLane'
import { boardRow, keyRows, linesOfSaved, reportRow, snapshotSig, wideRow } from '@/components/stats/snapshot/forSave'
import { snapshotJobs, type SnapshotJob } from '@/components/stats/snapshot/spans'
import { eachDay } from '@/lib/analytics/dates'
import { BridgeError } from '@/lib/bridge/protocol'
import type { MyUploadPlan, SavedSalesMark, StatsMarks } from '@/lib/storage/autoUpload'
import { listAppts } from '@/lib/storage/calendar'
import { SnapshotStoreError } from '@/lib/storage/snapshots'
import { StayCodeStoreError } from '@/lib/storage/stayCodes'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { BoardTotals } from '@/lib/analytics/board'
import type { RxGroupDef } from '@/types/analysis'
import type { HelloResult, ResultOf, StreamResult } from '@/types/bridge'
import type { SavedDoctorLine, SavedStayCode } from '@/types/db'
import type { DateRange } from '@/types/dates'
import type { InjGroup, InjWeekView } from '@/types/injWeek'
import type { RevenueDayRow, RevenueDaysResult } from '@/types/revenue'
import type { SnapshotKey, SnapshotMark, SnapshotPart, SnapshotRow } from '@/types/snapshot'
import type { BitSectionsView, RxSplitView, StatsLoaded, StatsSunapGroups } from '@/types/stats'
import { AnalyzeError } from '@/workers/runAnalysis'
import { requestBoard, requestInjWeek, requestLoad, requestSections, requestSplit, toBoardAppts, type BoardApptSource } from '@/workers/statsClient'
import { runUpload, RUN_MS, type RunDeps, type UploadAccess, type UploadGroups } from './runUpload'
import type { SnapMode, SnapMonthMode } from './snapMode'
import { splitReads } from '@/lib/snapshot/split'

// 저절로 올리기 — 통째 저장 할 일 돌리기(spec stats-snapshot REQ-4203 AC-4203.3~4203.6, design.md §3 '읽기'·'일'·'오류').
// 통로·Worker·저장소·시계·잠금·화면 숨김을 모두 가짜로 넣는다(진짜 Supabase·도우미에 붙지 않는다). 통로 차례는 진짜 createBitLane이다.
// Worker 요청(requestLoad·requestSections·requestSplit·requestInjWeek)과 저장 줄 만들기(keyRows·reportRow·wideRow)만 가짜로 바꿔
// 무엇을 실었는지·차례·건너뛰기를 본다(줄 모양 검사는 forSave 시험 몫). 기간은 진짜 snapshotJobs, 서명은 진짜 snapshotSig·linesOfSaved로 센다.
// 날짜·숫자·이름·요양기관번호는 모두 지어낸 값이다. 오늘 2026-12-03 — 어제 12월 2일, 지난달 말일 11월 30일, 채울 기간 2달 = 10월 1일 ~ 12월 2일

vi.mock('@/workers/statsClient', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/workers/statsClient')>()
  return { ...real, requestLoad: vi.fn(), requestInjWeek: vi.fn(), requestSections: vi.fn(), requestSplit: vi.fn(), requestBoard: vi.fn() }
})
vi.mock('@/components/stats/snapshot/forSave', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/stats/snapshot/forSave')>()
  return { ...real, keyRows: vi.fn(), reportRow: vi.fn(), wideRow: vi.fn(), boardRow: vi.fn() }
})
// 예약 읽기 기본 길(UploadAccess에 readAppts가 없는 옛 호출): 지금 예약 탭 읽기 함수 listAppts를 브라우저 클라이언트로 부른다(spec stats-board AC-10007.3)
vi.mock('@/lib/storage/calendar', () => ({ listAppts: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))

const load = vi.mocked(requestLoad)
const injAsk = vi.mocked(requestInjWeek)
const sectionsAsk = vi.mocked(requestSections)
const splitAsk = vi.mocked(requestSplit)
const keyRowsFn = vi.mocked(keyRows)
const reportRowFn = vi.mocked(reportRow)
const wideRowFn = vi.mocked(wideRow)
const boardAsk = vi.mocked(requestBoard)
const boardRowFn = vi.mocked(boardRow)

const TODAY = '2026-12-03'
const Y = '2026-12-02'
const LAST_END = '2026-11-30'
const FILL = { from: '2026-10-01', to: Y }
const DAY_READ = { from: '2026-06-01', to: Y }
const MONTH_READ = { from: '2025-01-01', to: LAST_END }
const TAB = '30000000-0000-4000-8000-000000000001'
const CODE = '19990001' // 지어낸 요양기관번호
const FIRST_OPEN: MyUploadPlan = { months: 2, throughDay: '2026-12-01' }
const G1: RxGroupDef = { id: 't0123456789abcdef', codes: ['AA154'] }
const SUNAP_DEFS: StatsSunapGroups = { block: { id: 't1111111111111111', codes: ['BB100'] }, pt: { id: 't2222222222222222', codes: ['PT100'] } }
const GROUPS: UploadGroups = { rx: [G1], sunap: SUNAP_DEFS, inj: null }
const INJ: InjGroup = { key: 't0123456789abcdef', name: '가짜 주사' }
const SAVED_LINES: SavedDoctorLine[] = [
  { id: '40000000-0000-4000-8000-000000000001', kind: 'fresh', name: '가짜 신환 줄', codes: ['AA154'] },
  { id: '40000000-0000-4000-8000-000000000002', kind: 'dose', name: '가짜 양 줄', codes: ['BB100'] },
]
const LINES = linesOfSaved(SAVED_LINES)
const SIG = snapshotSig([G1], SUNAP_DEFS, LINES)
const HELLO_OK: HelloResult = { state: 'ready', helperVersion: '0.13.2', extensionVersion: '0.1.0', helperUpdateAvailable: false }
const CHECK_OK: ResultOf<'bit.check'> = { steps: [{ name: 'find', ok: true }], registered: true, institutionCode: CODE }
const MINUTE = 60_000
const CHECKS = { noChart: 2, duplicate: 1, noFirst: 3 }

const DAY_JOBS = snapshotJobs(TODAY, 'day')
const MONTH_JOBS = snapshotJobs(TODAY, 'month')
const jobOf = (key: SnapshotKey): SnapshotJob => [...DAY_JOBS, ...MONTH_JOBS].find((job) => job.key === key)!
// 열쇠 차례: 매일 = 이번 달 m → q90d → q30d → (all report) → q7d, 달마다 = 지난 11달 m(옛 달부터) → (all wide) → q12m
const DAY_ORDER: SnapshotKey[] = ['m12', 'q90d', 'q30d']
// 올해(ytd = 1월 1일 ~ 지난달 말일, spec stats-board AC-10007.3)는 달 열쇠 다음, q12m 앞이다(1월이면 없다)
const MONTH_ORDER: SnapshotKey[] = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'ytd']

type Entry = [string, ...unknown[]]
type LoadReq = Parameters<typeof requestLoad>[1]
type SectionsReq = Parameters<typeof requestSections>[1]

const revenueOk = (range: DateRange): RevenueDaysResult => ({
  days: eachDay(range).map((date) => ({ date, unconfirmed: false }) as RevenueDayRow),
  codes: [],
  dayCodes: [],
})
// Worker 답(지어낸 값). 통째 저장 일은 quality를 보지 않는다
const viewOk = (req: LoadReq): StatsLoaded => ({
  range: { from: req.from, to: req.to },
  covered: { from: req.from, to: req.to },
  quality: 'valid',
  checks: CHECKS,
  months: [],
  days: [],
  report: { daily: [], monthly: [] },
})
const viewUnsure = (req: LoadReq): StatsLoaded => ({ ...viewOk(req), quality: 'incomplete', months: null, days: null })
// 섹션 답: 칸 모양은 저장 줄 만들기를 가짜로 바꿔 보지 않는다(기간 꼬리표만)
const readyOf = (req: SectionsReq): BitSectionsView => ({ kind: 'ready', tag: `${req.from}~${req.to}` }) as unknown as BitSectionsView
const SPLIT_NONE: RxSplitView = { kind: 'none' }

const span = (read: DateRange) => ({ from: read.from, to: read.to, prevFrom: null, prevTo: null })
const fakeRow = (key: SnapshotKey, part: SnapshotPart, asOf: string, rowSpan: SnapshotRow['span']): SnapshotRow =>
  ({ key, part, asOf, span: rowSpan, sig: SIG, body: { v: 1 } }) as unknown as SnapshotRow
const rowsOf = (key: SnapshotKey, asOf: string) => [fakeRow(key, 'bit', asOf, jobOf(key).span), fakeRow(key, 'split', asOf, jobOf(key).span)]
const REPORT_ROW = fakeRow('all', 'report', Y, span(DAY_READ))
const WIDE_ROW = fakeRow('all', 'wide', LAST_END, span(MONTH_READ))

const sectionsReq = (key: SnapshotKey) => {
  const { span: s } = jobOf(key)
  return { from: s.from, to: s.to, previous: s.prevFrom === null || s.prevTo === null ? null : { from: s.prevFrom, to: s.prevTo }, sunap: SUNAP_DEFS, lines: LINES }
}
const splitReq = (key: SnapshotKey) => ({ from: jobOf(key).span.from, to: jobOf(key).span.to })
// 예약 탭 예약(지어낸 값): 이름·메모가 섞여 와도 Worker에는 여섯 칸만 간다. 날은 열쇠마다 걸러 싣는다(그 열쇠 기간 + 견줄 기간)
const chartLike = (n: number) => ['2', String(n).padStart(5, '0')].join('')
const apptRow = (n: number, day: string, over: Partial<BoardApptSource> = {}) => ({
  chart: chartLike(n),
  day,
  staffId: 's1',
  kindId: 'k1',
  status: 'auto' as const,
  auto: 'came' as const,
  origDay: null,
  gMoved: false,
  createdAt: '2025-01-02T01:00:00+00:00',
  name: '가짜 환자',
  memo: '가짜 메모',
  ...over,
})
const RAW_APPTS = [apptRow(1, '2025-02-10'), apptRow(2, '2026-09-20', { status: 'cancel' }), apptRow(3, '2026-11-20', { auto: 'noshow' }), apptRow(4, '2026-12-02', { origDay: '2026-12-01' })]
const BOARD_APPTS = toBoardAppts(RAW_APPTS)
const TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const apptsFor = (key: SnapshotKey) => {
  const { span: s } = jobOf(key)
  return BOARD_APPTS.filter((appt) => appt.day >= (s.prevFrom ?? s.from) && appt.day <= s.to)
}
// 고른 처방 코드(spec new-stay AC-10906.3): 코드가 없으면 빈 볼 · 뺄 목록을 싣는다
const NO_STAY = { view: [] as string[], skip: [] as string[] }
const boardReq = (key: SnapshotKey, stay = NO_STAY) => {
  const { from, to, previous } = sectionsReq(key)
  return { from, to, previous, today: TODAY, appts: apptsFor(key), stay }
}
const boardRowOf = (key: SnapshotKey, asOf: string) => fakeRow(key, 'board', asOf, jobOf(key).span)
const boardSteps = (key: SnapshotKey, asOf: string): Entry[] => [
  ['board', boardReq(key)],
  ['saveSnapshots', [boardRowOf(key, asOf)]],
]
const keySteps = (key: SnapshotKey, asOf: string): Entry[] => [
  ['sections', sectionsReq(key)],
  ['split', splitReq(key)],
  ['saveSnapshots', rowsOf(key, asOf)],
  ...boardSteps(key, asOf),
]
// 12월에는 ytd와 q12m의 기간 · 견줄 기간이 다 같다(1월 1일 ~ 11월 30일, spec year-compare AC-12901.2) — 요청만으로는 가르지 못해 ytd로 부른다
const keyOfReq = (req: { from: string; to: string; previous?: DateRange | null }) =>
  [...DAY_JOBS, ...MONTH_JOBS].find(
    (job) =>
      job.span.from === req.from &&
      job.span.to === req.to &&
      (req.previous === undefined || ((req.previous?.from ?? null) === job.span.prevFrom && (req.previous?.to ?? null) === job.span.prevTo)),
  )?.key

// 물은 차례의 열쇠들: 늘 ytd 다음이 q12m이라 같은 기간을 두 번째 물은 것은 q12m이다
const keysOfReqs = (reqs: readonly { from: string; to: string; previous?: DateRange | null }[]) => {
  const keys = reqs.map(keyOfReq)
  return keys.map((key, i) => (key === 'ytd' && keys.indexOf('ytd') < i ? 'q12m' : key))
}

// 최근 12달 표시는 견줄 기간 끝(작년 같은 날)도 본다(AC-12901.3)
const markSpan = (key: SnapshotKey, asOf: string) => (key === 'q12m' ? { ...jobOf(key).span, to: asOf } : span({ from: '2026-01-01', to: asOf }))
const markOf = (key: SnapshotKey, asOf: string): SnapshotMark => ({ key, part: 'bit', asOf, sig: SIG, span: markSpan(key, asOf), updatedAt: '2026-12-02T00:10:00.000Z' })
const boardMarkOf = (key: SnapshotKey, asOf: string, over: Partial<SnapshotMark> = {}): SnapshotMark => ({ ...markOf(key, asOf), part: 'board', ...over })
// 새 판으로 다 저장된 열쇠 = bit + board 표시(spec stats-board AC-10036.2 — board 없는 배포 전 bit 표시만이면 그 일을 한 번 더 한다)
const savedOf = (key: SnapshotKey, asOf: string): SnapshotMark[] => [markOf(key, asOf), boardMarkOf(key, asOf)]
const ONLY_DAY = savedOf('q12m', LAST_END) // 달마다 표시는 지금 것 → snap-day만
const ONLY_MONTH = savedOf('q7d', Y) // 매일 표시는 지금 것 → snap-month만

type Options = {
  plan?: MyUploadPlan
  sales?: SavedSalesMark[]
  coverage?: DateRange[]
  marks?: StatsMarks
  groups?: UploadGroups | Error
  injMarks?: []
  view?: (req: LoadReq) => StatsLoaded
  sections?: (req: SectionsReq) => BitSectionsView | Promise<BitSectionsView>
  stream?: (range: DateRange) => Promise<StreamResult>
  emptyKeys?: SnapshotKey[]
  noReport?: boolean
  /** Worker board 답(기본 TOTALS) */
  board?: (req: Parameters<typeof requestBoard>[1]) => BoardTotals | null | Promise<BoardTotals | null>
  /** 예약 탭 읽기 답(기본 RAW_APPTS) */
  appts?: BoardApptSource[] | Error
  today?: string
  saveSnap?: (rows: readonly SnapshotRow[]) => Promise<void>
  snapMarks?: SnapshotMark[] | Error
  savedLines?: SavedDoctorLine[] | Error
  /** 옛 호출: 통째 저장 세 칸이 없는 UploadAccess(없앨 칸 이름) */
  without?: ('readSnapshotMarks' | 'readDoctorLines' | 'saveSnapshots' | 'readAppts' | 'readStayCodes')[]
  /** 고른 처방 코드 읽기 답(기본 없음 [], spec new-stay AC-10906.3) */
  stayCodes?: SavedStayCode[] | Error
  /** 도우미 hello 답(기본 HELLO_OK — 0.13.2) */
  hello?: HelloResult
  /** 이 브라우저의 달마다 일 방식 기억(spec snap-split REQ-10302). 쓰기는 log에 ['mode', 달, 방식]으로 남긴다. 없으면 옛 호출 */
  snapMode?: SnapMode
}

const savedRows = (range: DateRange): SavedSalesMark[] => eachDay(range).map((date) => ({ date, dayCodes: true, unconfirmed: false, roughTotal: null }))
// 다 올라온 2달(10·11·12월): 그날 처음 열면 어제 매출 다시 읽기 하나만 남는다
const doneMarks = (): StatsMarks => ({
  days: eachDay(FILL).map((day) => ({ day, partial: false, hasSunap: true })),
  months: [
    { month: '2026-10', partial: false, dropoffAsOf: Y },
    { month: '2026-11', partial: false, dropoffAsOf: Y },
    { month: '2026-12', partial: true, dropoffAsOf: null },
  ],
})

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
  const page = fakePage()
  const controller = new AbortController()
  const pending = new Set<(reason: unknown) => void>()
  const tracked = <T>(work: () => Promise<T>) =>
    new Promise<T>((resolve, reject) => {
      pending.add(reject)
      work()
        .then(resolve, reject)
        .finally(() => pending.delete(reject))
    })
  const bridge = {
    hello: vi.fn(() => tracked(async () => (log.push(['hello']), o.hello ?? HELLO_OK))),
    call: vi.fn((cmd: string, args: unknown) =>
      tracked(async () => {
        log.push([cmd, args])
        return cmd === 'bit.check' ? CHECK_OK : revenueOk(args as DateRange)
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

  load.mockImplementation(async (_worker, req) => (log.push(['load', req]), (o.view ?? viewOk)(req)))
  injAsk.mockImplementation(async (_worker, req) => (log.push(['inj', req]), { kind: 'none' } as InjWeekView))
  sectionsAsk.mockImplementation(async (_worker, req) => (log.push(['sections', req]), (o.sections ?? readyOf)(req)))
  splitAsk.mockImplementation(async (_worker, req) => (log.push(['split', req]), SPLIT_NONE))
  keyRowsFn.mockImplementation((a) => (o.emptyKeys?.includes(a.job.key) ? [] : rowsOf(a.job.key, a.asOf)))
  reportRowFn.mockImplementation((a) => (o.noReport ? null : fakeRow('all', 'report', a.read.to, span(a.read))))
  wideRowFn.mockImplementation((a) => fakeRow('all', 'wide', a.read.to, span(a.read)))
  boardAsk.mockImplementation(async (_worker, req) => (log.push(['board', req]), (o.board ?? (() => TOTALS))(req)))
  boardRowFn.mockImplementation((a) => (a.totals === null ? null : fakeRow(a.job.key, 'board', a.asOf, a.job.span)))

  const full: Required<UploadAccess> = {
    readPlan: vi.fn(async () => o.plan ?? FIRST_OPEN),
    claim: vi.fn(async (tab: string, mark: string | null) => (log.push(['claim', tab, mark]), true)),
    report: vi.fn(async (tab, report) => void log.push(['report', tab, report])),
    readSalesMarks: vi.fn(async (from: string, to: string) => (log.push(['readSalesMarks', from, to]), o.sales ?? savedRows(FILL))),
    readCoverage: vi.fn(async (range: DateRange) => (log.push(['readCoverage', range]), o.coverage ?? [FILL])),
    readStatsMarks: vi.fn(async (from: string, to: string) => (log.push(['readStatsMarks', from, to]), o.marks ?? doneMarks())),
    saveRevenue: vi.fn(async (range: DateRange) => void log.push(['saveRevenue', range])),
    saveStats: vi.fn(async (input) => (log.push(['saveStats', input]), { saved: 0 })),
    readInjMarks: vi.fn(async (from: string, to: string) => (log.push(['readInjMarks', from, to]), o.injMarks ?? [])),
    saveInjWeeks: vi.fn(async (rows) => (log.push(['saveInjWeeks', rows]), { saved: rows.length })),
    readSnapshotMarks: vi.fn(async () => {
      log.push(['readSnapshotMarks'])
      if (o.snapMarks instanceof Error) throw o.snapMarks
      return o.snapMarks ?? []
    }),
    readDoctorLines: vi.fn(async () => {
      log.push(['readDoctorLines'])
      if (o.savedLines instanceof Error) throw o.savedLines
      return o.savedLines ?? SAVED_LINES
    }),
    readStayCodes: vi.fn(async () => {
      log.push(['readStayCodes'])
      if (o.stayCodes instanceof Error) throw o.stayCodes
      return o.stayCodes ?? []
    }),
    saveSnapshots: vi.fn(async (rows: readonly SnapshotRow[]) => {
      log.push(['saveSnapshots', rows])
      await o.saveSnap?.(rows)
      return { saved: rows.length }
    }),
    readAppts: vi.fn(async (from: string, to: string) => {
      log.push(['readAppts', from, to])
      if (o.appts instanceof Error) throw o.appts
      return o.appts ?? RAW_APPTS
    }),
  }
  const access: UploadAccess = { ...full }
  for (const name of o.without ?? []) delete access[name]

  const readGroups = vi.fn(async () => {
    log.push(['readGroups'])
    const groups = o.groups ?? GROUPS
    if (groups instanceof Error) throw groups
    return groups
  })
  const locks = {
    request: vi.fn(async (name: string, options: unknown, callback: (lock: unknown) => Promise<unknown>) => {
      log.push(['lock', name, options])
      return callback({ name, mode: 'exclusive' })
    }),
  }
  const deps = {
    access,
    plan: o.plan ?? FIRST_OPEN,
    readGroups,
    open: vi.fn(() => (log.push(['open']), { bridge, worker })),
    lane: createBitLane(),
    locks,
    subtle: globalThis.crypto.subtle,
    now: () => clock.now,
    today: o.today ?? TODAY,
    tab: TAB,
    page,
    signal: controller.signal,
    ...(o.snapMode === undefined
      ? {}
      : {
          snapMode: {
            read: (month: string) => o.snapMode!.read(month),
            write: (month: string, mode: SnapMonthMode | null) => {
              log.push(['mode', month, mode])
              o.snapMode!.write(month, mode)
            },
          },
        }),
  } as unknown as RunDeps

  return { deps, log, worker, page, clock, controller, access: full, run: () => runUpload(deps) }
}

const names = (log: Entry[]) => log.map((entry) => entry[0])
const afterLock = (log: Entry[]) => log.slice(log.findIndex((entry) => entry[0] === 'lock') + 1)
const fromStream = (log: Entry[]) => log.slice(log.findIndex((entry) => entry[0] === 'stats.rows'))
const reports = (log: Entry[]) => log.filter((entry) => entry[0] === 'report').map((entry) => entry[2])
// 열쇠 줄 저장(board 줄 저장은 따로 — boardSaves)
const allSaves = (log: Entry[]) => log.filter((entry) => entry[0] === 'saveSnapshots').map((entry) => entry[1] as SnapshotRow[])
const saves = (log: Entry[]) => allSaves(log).filter((rows) => rows[0]!.part !== 'board')
const boardSaves = (log: Entry[]) => allSaves(log).filter((rows) => rows[0]!.part === 'board')
const boardKeys = (log: Entry[]) => boardSaves(log).map((rows) => rows[0]!.key)
const boardAsked = (log: Entry[]) => keysOfReqs(log.filter((entry) => entry[0] === 'board').map((entry) => entry[1] as SectionsReq))
const savedKeys = (log: Entry[]) => saves(log).map((rows) => rows[0]!.key)
const askedKeys = (log: Entry[]) => keysOfReqs(log.filter((entry) => entry[0] === 'sections').map((entry) => entry[1] as SectionsReq))
const report = (through: string | null, filledFrom: string | null, error: string | null, done: boolean) => ({ through, filledFrom, error, done })
const DONE = report(Y, '2026-10-01', null, false)
const loadReq = (read: DateRange) => ({ streamId: `s-${read.from}`, from: read.from, to: read.to, today: TODAY, closeToday: false, keep: true, groups: [G1], sunap: SUNAP_DEFS })

beforeEach(() => {
  for (const fn of [load, injAsk, sectionsAsk, splitAsk, keyRowsFn, reportRowFn, wideRowFn, boardAsk, boardRowFn]) fn.mockReset()
  vi.mocked(listAppts).mockReset()
  vi.mocked(supabaseBrowser).mockReset()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('AC-4203.3 snap-day — 6달 읽기를 Worker에 남기고 열쇠마다 물어 한 번씩 저장', () => {
  it('AC-4203.3·AC-10007.3 stats.rows(dayRead) → requestLoad(keep·처방·Block 묶음) → 예약 읽기 → 이번 달 m → q90d → q30d → all report → q7d 차례로, 열쇠마다 sections·split을 물어 저장 한 번 + board 일 · board 줄 저장', async () => {
    const { log, run } = setup({ snapMarks: ONLY_DAY })
    await run()
    expect(afterLock(log)).toEqual([
      ['open'],
      ['hello'],
      ['bit.check', {}],
      ['claim', TAB, expect.any(String)],
      ['revenue.days', { from: Y, to: Y }],
      ['saveRevenue', { from: Y, to: Y }],
      ['report', TAB, DONE],
      ['stats.rows', DAY_READ],
      ['load', loadReq(DAY_READ)],
      ['readAppts', DAY_READ.from, DAY_READ.to],
      ...DAY_ORDER.flatMap((key) => keySteps(key, Y)),
      ['saveSnapshots', [REPORT_ROW]],
      ...keySteps('q7d', Y),
      ['report', TAB, DONE],
      ['report', TAB, { ...DONE, done: true }],
      ['close'],
      ['terminate'],
    ])
  })

  it('AC-4203.3 keyRows에 열쇠 기간·자료 끝 날(= 읽은 끝)·서명·섹션·split 답·Worker checks·만든 줄을, reportRow에 읽은 기간·서명·보고 숫자를 넘긴다', async () => {
    const report = { daily: [], monthly: [] }
    const { run } = setup({ snapMarks: ONLY_DAY, view: (req) => ({ ...viewOk(req), report }) })
    await run()
    expect(keyRowsFn.mock.calls.map(([a]) => a.job.key)).toEqual([...DAY_ORDER, 'q7d'])
    for (const [a] of keyRowsFn.mock.calls) {
      expect(a).toEqual({ job: jobOf(a.job.key), asOf: Y, sig: SIG, sections: readyOf(splitReq(a.job.key) as SectionsReq), split: SPLIT_NONE, checks: CHECKS, lines: LINES })
    }
    expect(reportRowFn).toHaveBeenCalledExactlyOnceWith({ read: DAY_READ, sig: SIG, report })
    expect(wideRowFn).not.toHaveBeenCalled()
  })

  it('AC-4203.3 확인 필요(quality incomplete)여도 멈추지 않고 저장하며 bit 줄 checks에 그 건수를 싣는다', async () => {
    const { log, run } = setup({ snapMarks: ONLY_DAY, view: viewUnsure })
    await run()
    expect(savedKeys(log)).toEqual([...DAY_ORDER, 'all', 'q7d'])
    expect(keyRowsFn.mock.calls.map(([a]) => a.checks)).toEqual([CHECKS, CHECKS, CHECKS, CHECKS])
    expect(reports(log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-4203.3·AC-4203.5 섹션 답이 ready가 아님·줄이 검사에 걸림·저장 실패·보고 벌 모자람인 열쇠는 건너뛰고 q7d는 그래도 맨 끝에 저장한다', async () => {
    const { log, run } = setup({
      snapMarks: ONLY_DAY,
      sections: (req) => (keyOfReq(req) === 'm12' ? { kind: 'none' } : readyOf(req)),
      saveSnap: async (rows) => {
        if (rows[0]!.key === 'q90d') throw new SnapshotStoreError('E-STATS-SAVE-FAILED')
      },
      emptyKeys: ['q30d'],
      noReport: true,
    })
    await run()
    expect(askedKeys(log)).toEqual([...DAY_ORDER, 'q7d'])
    // m12는 ready가 아니라 split도 묻지 않는다
    expect(log.filter((entry) => entry[0] === 'split').map((entry) => keyOfReq(entry[1] as SectionsReq))).toEqual(['q90d', 'q30d', 'q7d'])
    expect(savedKeys(log)).toEqual(['q90d', 'q7d'])
    expect(saves(log).at(-1)).toEqual(rowsOf('q7d', Y))
    // 저장 실패 번호는 조각 오류로 남는다
    expect(reports(log)).toEqual([DONE, { ...DONE, error: 'E-STATS-SAVE-FAILED' }, { ...DONE, error: 'E-STATS-SAVE-FAILED', done: true }])
  })
})

describe('AC-4203.4 snap-month — 2년 읽기로 지난 11달 · all wide · q12m', () => {
  it('AC-4203.4·AC-10007.3 stats.rows(monthRead) → requestLoad → 지난 11달 m(옛 달부터) → ytd → q12m 섹션 답의 wideRow(all/wide) → q12m 차례로 저장', async () => {
    const { log, run } = setup({ snapMarks: ONLY_MONTH })
    await run()
    expect(fromStream(log)).toEqual([
      ['stats.rows', MONTH_READ],
      ['load', loadReq(MONTH_READ)],
      ['readAppts', MONTH_READ.from, MONTH_READ.to],
      ...MONTH_ORDER.flatMap((key) => keySteps(key, LAST_END)),
      ['sections', sectionsReq('q12m')],
      ['split', splitReq('q12m')],
      ['saveSnapshots', [WIDE_ROW]],
      ['saveSnapshots', rowsOf('q12m', LAST_END)],
      ...boardSteps('q12m', LAST_END),
      ['report', TAB, DONE],
      ['report', TAB, { ...DONE, done: true }],
      ['close'],
      ['terminate'],
    ])
    expect(wideRowFn).toHaveBeenCalledExactlyOnceWith({ read: MONTH_READ, sig: SIG, sections: readyOf(splitReq('q12m') as SectionsReq) })
    expect(reportRowFn).not.toHaveBeenCalled()
  })

  it('AC-4203.4 표시가 둘 다 없으면 snap-day 다음에 snap-month가 돈다(통로·Worker는 한 벌)', async () => {
    const { log, run, deps } = setup()
    await run()
    expect(log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1])).toEqual([DAY_READ, MONTH_READ])
    expect(savedKeys(log)).toEqual([...DAY_ORDER, 'all', 'q7d', ...MONTH_ORDER, 'all', 'q12m'])
    expect(deps.open).toHaveBeenCalledTimes(1)
  })

  it('AC-4203.4·AC-4203.5 가운데 달이 저장 실패·검사 걸림·ready 아님이어도 이어 하고 wide·q12m은 맨 끝에 저장한다', async () => {
    const { log, run } = setup({
      snapMarks: ONLY_MONTH,
      sections: (req) => (keyOfReq(req) === 'm07' ? { kind: 'none' } : readyOf(req)),
      saveSnap: async (rows) => {
        if (rows[0]!.key === 'm03') throw new SnapshotStoreError('E-STATS-SAVE-FAILED')
      },
      emptyKeys: ['m05'],
    })
    await run()
    expect(askedKeys(log)).toEqual([...MONTH_ORDER, 'q12m'])
    expect(savedKeys(log)).toEqual(MONTH_ORDER.filter((key) => key !== 'm05' && key !== 'm07').concat(['all', 'q12m']))
    expect(saves(log).slice(-2)).toEqual([[WIDE_ROW], rowsOf('q12m', LAST_END)])
    expect(reports(log).at(-1)).toEqual({ ...DONE, error: 'E-STATS-SAVE-FAILED', done: true })
  })

  it('AC-4203.4 q12m 섹션 답이 ready가 아니면 wide·q12m 둘 다 저장하지 않는다(다음 날 다시)', async () => {
    let sameSpan = 0 // 같은 기간을 두 번째 묻는 것이 q12m이다(첫 번째는 ytd)
    const { log, run } = setup({ snapMarks: ONLY_MONTH, sections: (req) => (keyOfReq(req) === 'ytd' && ++sameSpan === 2 ? { kind: 'none' } : readyOf(req)) })
    await run()
    expect(savedKeys(log)).toEqual(MONTH_ORDER)
    expect(wideRowFn).not.toHaveBeenCalled()
    expect(reports(log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-4203.4 열쇠 사이마다 5분 한도를 보고 넘었으면 남은 열쇠(wide·q12m 포함)는 두고 끝낸다', async () => {
    const env = setup({
      snapMarks: ONLY_MONTH,
      sections: (req) => {
        env.clock.now += MINUTE
        return readyOf(req)
      },
    })
    await env.run()
    // 1·2·3·4·5분 — 다섯째 달 뒤 5분이 차서 여섯째 달부터는 묻지 않는다
    expect(RUN_MS).toBe(5 * MINUTE)
    expect(askedKeys(env.log)).toEqual(['m01', 'm02', 'm03', 'm04', 'm05'])
    expect(savedKeys(env.log)).toEqual(['m01', 'm02', 'm03', 'm04', 'm05'])
    expect(wideRowFn).not.toHaveBeenCalled()
    expect(reports(env.log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-4203.4 매일 일에서 5분이 지나면 남은 열쇠(q7d 포함)를 두고, 달마다 일은 시작하지 않는다', async () => {
    const env = setup({
      sections: (req) => {
        env.clock.now += 2 * MINUTE
        return readyOf(req)
      },
    })
    await env.run()
    // m12(2분) → q90d(4분) → q30d(6분) → 보고·q7d 전에 멈춤
    expect(askedKeys(env.log)).toEqual(DAY_ORDER)
    expect(savedKeys(env.log)).toEqual(DAY_ORDER)
    expect(reportRowFn).not.toHaveBeenCalled()
    expect(env.log.filter((entry) => entry[0] === 'stats.rows')).toHaveLength(1)
  })

  it("AC-4203.4 섹션 답이 'old-helper'면 그 일을 끝내고(표시 줄도 안 함) 남은 snap 일의 비트 읽기도 하지 않는다", async () => {
    const { log, run } = setup({ sections: (req) => (keyOfReq(req) === 'q90d' ? { kind: 'old-helper' } : readyOf(req)) })
    await run()
    expect(askedKeys(log)).toEqual(['m12', 'q90d'])
    expect(savedKeys(log)).toEqual(['m12'])
    expect(log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1])).toEqual([DAY_READ])
    expect(reports(log)).toEqual([DONE, DONE, { ...DONE, done: true }])
  })

  it.each<[string, (env: ReturnType<typeof setup>) => void]>([
    ['탭이 숨으면', (env) => env.page.hide()],
    ['앱 틀을 떠나면', (env) => env.controller.abort()],
  ])('AC-4203.4 묻는 중 %s 그 자리에서 끊고 저장하지 않고 남은 열쇠·일도 하지 않는다', async (_name, interrupt) => {
    const env = setup({ snapMarks: ONLY_DAY, sections: () => new Promise<BitSectionsView>(() => {}) })
    const done = env.run()
    await vi.waitFor(() => expect(names(env.log)).toContain('sections'))
    interrupt(env)
    await done
    expect(names(env.log)).not.toContain('saveSnapshots')
    expect(names(env.log).filter((name) => name === 'sections')).toHaveLength(1)
    expect(names(env.log).slice(-3)).toEqual(['close', 'terminate', 'report'])
    expect(reports(env.log).at(-1)).toEqual({ ...DONE, done: true })
  })
})

describe('AC-4203.5 오류 — 조각 오류 · 확인 필요 뒤에도 통째 저장', () => {
  it('AC-4203.5 앞 통계 일이 E-BIT-DATA-UNSURE로 멈춰도 남은 일 가운데 통째 저장 일만 하고(매출·주사치료 현황은 건너뜀) 마지막 오류는 E-BIT-DATA-UNSURE 그대로다', async () => {
    const { log, run } = setup({
      plan: { months: 2, throughDay: null },
      sales: [],
      coverage: [],
      marks: { days: [], months: [] },
      groups: { ...GROUPS, inj: INJ },
      view: viewUnsure,
    })
    await run()
    // 매출(어제 덩어리) → 통계 조각(확인 필요로 멈춤) → [옛 매출 둘·inj-week 건너뜀] → snap-day → snap-month
    expect(names(log).filter((name) => name === 'revenue.days' || name === 'stats.rows' || name === 'inj')).toEqual([
      'revenue.days',
      'stats.rows',
      'stats.rows',
      'stats.rows',
    ])
    expect(log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1]).slice(1)).toEqual([DAY_READ, MONTH_READ])
    expect(names(log)).not.toContain('saveStats')
    expect(savedKeys(log)).toEqual([...DAY_ORDER, 'all', 'q7d', ...MONTH_ORDER, 'all', 'q12m'])
    expect((reports(log).at(-1) as { error: string; done: boolean }).error).toBe('E-BIT-DATA-UNSURE')
    expect((reports(log).at(-1) as { done: boolean }).done).toBe(true)
  })

  it('AC-4203.5 확인 필요로 멈춘 뒤 통째 저장 일이 조각 오류가 아닌 번호로 실패해도 거기서 멈추고 마지막 오류는 E-BIT-DATA-UNSURE 그대로다', async () => {
    const { log, run } = setup({
      plan: { months: 2, throughDay: null },
      sales: [],
      coverage: [],
      marks: { days: [], months: [] },
      view: viewUnsure,
      // 번호 없는 저장 실패(E-AUTO-UPLOAD) — 조각 오류가 아니라 그 자리에서 멈춘다
      saveSnap: async () => {
        throw new Error('저장 실패')
      },
    })
    await run()
    // snap-day의 첫 저장에서 멈추고 snap-month는 하지 않는다
    expect(log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1]).slice(1)).toEqual([DAY_READ])
    expect(savedKeys(log)).toEqual(['m12'])
    const last = reports(log).at(-1) as { error: string; done: boolean }
    expect(last.error).toBe('E-BIT-DATA-UNSURE')
    expect(last.done).toBe(true)
  })

  it('AC-4203.5 통째 저장 일의 비트 읽기 실패(E-BIT-READ-FAILED)는 조각 오류로 남기고 다음 snap 일을 한다', async () => {
    const { log, run } = setup({
      stream: async (range) => {
        if (range.from === DAY_READ.from) throw new BridgeError('E-BIT-READ-FAILED')
        return { id: `s-${range.from}`, count: 1 }
      },
    })
    await run()
    expect(log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1])).toEqual([DAY_READ, MONTH_READ])
    expect(savedKeys(log)).toEqual([...MONTH_ORDER, 'all', 'q12m'])
    expect(reports(log).at(-1)).toEqual({ ...DONE, error: 'E-BIT-READ-FAILED', done: true })
  })
})

describe('AC-4203.6 읽기 — 표시·만든 줄을 다른 읽기와 함께, 없거나 실패면 통째 저장 일만 빠진다', () => {
  it('AC-4203.6 잠금 전에 표시·만든 줄을 다른 읽기 다섯과 함께 읽는다', async () => {
    const { log, run, access } = setup({ snapMarks: [...ONLY_MONTH, ...ONLY_DAY] })
    await run()
    const reads = log.slice(0, log.findIndex((entry) => entry[0] === 'lock')).map((entry) => entry[0])
    expect([...reads].sort()).toEqual(['readCoverage', 'readDoctorLines', 'readGroups', 'readInjMarks', 'readSalesMarks', 'readSnapshotMarks', 'readStatsMarks', 'readStayCodes'])
    expect(access.readSnapshotMarks).toHaveBeenCalledWith()
    expect(access.readDoctorLines).toHaveBeenCalledWith()
    // 두 표시 줄이 지금 것이면 통째 저장 일이 없다
    expect(names(log)).not.toContain('stats.rows')
  })

  it.each<[string, Options, string | null]>([
    ['옛 호출(세 칸이 다 없음)', { without: ['readSnapshotMarks', 'readDoctorLines', 'saveSnapshots'] }, null],
    ['저장 칸만 없음', { without: ['saveSnapshots'] }, null],
    ['표시 읽기 실패(표가 아직 없음 포함)', { snapMarks: new SnapshotStoreError('E-STATS-READ-FAILED') }, null],
    ['만든 줄 읽기 실패', { savedLines: new Error('줄 읽기 실패') }, null],
    ['묶음 읽기 실패', { groups: new Error('묶음 읽기 실패') }, 'E-STATS-GROUP-READ-FAILED'],
  ])('AC-4203.6 %s면 통째 저장 일만 없고 다른 일·알리기는 그대로 돈다', async (_name, options, error) => {
    const { log, run } = setup(options)
    await run()
    expect(names(log).filter((name) => name === 'revenue.days' || name === 'stats.rows')).toEqual(['revenue.days'])
    expect(names(log)).not.toContain('saveSnapshots')
    expect(sectionsAsk).not.toHaveBeenCalled()
    expect(reports(log).at(-1)).toEqual({ ...DONE, error, done: true })
  })
})

// ── 통계 카드 board 칸 · ytd 열쇠(spec stats-board AC-10007.3·AC-10024.1, design.md §4 '저장본 넓히기') ──
// 열쇠마다 섹션 답 · 열쇠 줄 저장 뒤 Worker 'board' 일을 부르고 boardRow를 따로 저장한다(board 저장만 실패해도 열쇠 줄은 남게).
// 예약은 통째 저장 일마다 한 번 그 읽은 범위만 읽어 Worker에 넘기고(여섯 칸만), 서버로 다시 보내지 않는다
describe('AC-10007.3 통째 저장 — board 줄 · ytd 열쇠', () => {
  it('AC-10007.3·AC-10024.1: board 일에는 열쇠 기간·견줄 기간·오늘과 그 기간의 예약 여섯 칸만 가고, boardRow에 열쇠·자료 끝 날·서명·합계를 넘긴다', async () => {
    const { log, run } = setup({ snapMarks: ONLY_DAY })
    await run()
    expect(boardAsked(log)).toEqual([...DAY_ORDER, 'q7d'])
    for (const [, req] of boardAsk.mock.calls) {
      const key = keyOfReq(req)!
      expect(req).toEqual(boardReq(key))
      expect(JSON.stringify(req)).not.toContain('가짜')
    }
    const keys: SnapshotKey[] = [...DAY_ORDER, 'q7d']
    expect(boardRowFn.mock.calls.map(([a]) => a)).toEqual(keys.map((key) => ({ job: jobOf(key), asOf: Y, sig: SIG, totals: TOTALS })))
    expect(boardKeys(log)).toEqual([...DAY_ORDER, 'q7d'])
    // 열쇠 기간 밖 예약은 싣지 않는다(q7d = 11월 19일 ~ 12월 2일 → 11월 20일 · 12월 2일만)
    expect(apptsFor('q7d').map((appt) => appt.day)).toEqual(['2026-11-20', '2026-12-02'])
  })

  it('AC-10007.3: 달마다 일은 ytd 열쇠(1월 1일 ~ 지난달 말일)도 bit·split·board 줄로 저장한다', async () => {
    const { log, run } = setup({ snapMarks: ONLY_MONTH })
    await run()
    expect(savedKeys(log)).toContain('ytd')
    expect(boardKeys(log)).toEqual([...MONTH_ORDER, 'q12m'])
    expect(jobOf('ytd').span).toEqual({ from: '2026-01-01', to: LAST_END, prevFrom: '2025-01-01', prevTo: '2025-11-30' })
    expect(boardAsk.mock.calls.find(([, req]) => keyOfReq(req) === 'ytd')![1]).toEqual(boardReq('ytd'))
  })

  it('AC-10007.3: 1월이면 달마다 일에 ytd가 없다', async () => {
    const today = '2027-01-04'
    const fill = { from: '2026-11-01', to: '2027-01-03' }
    const { run } = setup({
      today,
      plan: { months: 2, throughDay: '2027-01-02' },
      sales: savedRows(fill),
      coverage: [fill],
      marks: {
        days: eachDay(fill).map((day) => ({ day, partial: false, hasSunap: true })),
        months: [
          { month: '2026-11', partial: false, dropoffAsOf: fill.to },
          { month: '2026-12', partial: false, dropoffAsOf: fill.to },
          { month: '2027-01', partial: true, dropoffAsOf: null },
        ],
      },
      snapMarks: savedOf('q7d', fill.to),
    })
    await run()
    const keys = keyRowsFn.mock.calls.map(([a]) => a.job.key)
    expect(keys).toContain('q12m')
    expect(keys).not.toContain('ytd')
    expect(boardRowFn.mock.calls.map(([a]) => a.job.key)).not.toContain('ytd')
  })

  it('AC-10007.3: Worker board 답이 null이면(세지 못함) board 줄을 저장하지 않고, board 일이 실패해도 그 열쇠 board만 건너뛰고 이어 한다(오류 번호 없음)', async () => {
    const { log, run } = setup({
      snapMarks: ONLY_DAY,
      board: (req) => {
        const key = keyOfReq(req)
        if (key === 'q90d') return null
        if (key === 'q30d') throw new AnalyzeError('E-ANALYZE-FAILED')
        return TOTALS
      },
    })
    await run()
    expect(savedKeys(log)).toEqual([...DAY_ORDER, 'all', 'q7d'])
    expect(boardKeys(log)).toEqual(['m12', 'q7d'])
    expect(reports(log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-10007.3: board 줄 저장만 실패하면 열쇠 줄은 그대로 남고 조각 오류(E-STATS-SAVE-FAILED)로 알린다', async () => {
    const { log, run } = setup({
      snapMarks: ONLY_DAY,
      saveSnap: async (rows) => {
        if (rows[0]!.part === 'board') throw new SnapshotStoreError('E-STATS-SAVE-FAILED')
      },
    })
    await run()
    expect(savedKeys(log)).toEqual([...DAY_ORDER, 'all', 'q7d'])
    expect(reports(log).at(-1)).toEqual({ ...DONE, error: 'E-STATS-SAVE-FAILED', done: true })
  })

  it('AC-10007.3: 열쇠 줄이 검사에 걸려 비면(bit 없음) 그 열쇠 board도 묻지 않는다', async () => {
    const { log, run } = setup({ snapMarks: ONLY_DAY, emptyKeys: ['q30d'] })
    await run()
    expect(boardAsked(log)).toEqual(['m12', 'q90d', 'q7d'])
  })

  // stats-board AC-10027.10이 바꿈: 예약 읽기가 실패해도 board는 건너뛰지 않고 예약 없이(appts: []) 세어 저장한다(예약 카드만 빈 값)
  it('AC-10007.3·AC-10027.10: 예약 읽기가 실패하면 그 일의 board는 예약 없이(appts: []) 묻고 저장하며, 열쇠 줄 저장·알리기는 그대로다', async () => {
    const { log, run } = setup({ snapMarks: ONLY_DAY, appts: new Error('예약 읽기 실패') })
    await run()
    expect(boardAsked(log)).toEqual([...DAY_ORDER, 'q7d'])
    expect(boardAsk.mock.calls.map(([, req]) => req.appts)).toEqual([[], [], [], []])
    expect(boardKeys(log)).toEqual([...DAY_ORDER, 'q7d'])
    expect(savedKeys(log)).toEqual([...DAY_ORDER, 'all', 'q7d'])
    expect(reports(log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-10007.3: board를 묻는 중 탭이 숨으면 그 자리에서 끊고 board 줄을 저장하지 않는다', async () => {
    const env = setup({ snapMarks: ONLY_DAY, board: () => new Promise<BoardTotals | null>(() => {}) })
    const done = env.run()
    await vi.waitFor(() => expect(names(env.log)).toContain('board'))
    env.page.hide()
    await done
    expect(boardSaves(env.log)).toEqual([])
    expect(boardAsked(env.log)).toEqual(['m12'])
    expect(names(env.log).slice(-3)).toEqual(['close', 'terminate', 'report'])
  })

  it('AC-10007.3: UploadAccess에 readAppts가 없으면 지금 예약 탭 읽기 함수 listAppts(브라우저 클라이언트, 읽은 첫날, 끝 날)로 읽는다', async () => {
    const client = { from: vi.fn(), rpc: vi.fn() }
    vi.mocked(supabaseBrowser).mockReturnValue(client as never)
    vi.mocked(listAppts).mockResolvedValue(RAW_APPTS as never)
    const { log, run } = setup({ snapMarks: ONLY_DAY, without: ['readAppts'] })
    await run()
    expect(listAppts).toHaveBeenCalledExactlyOnceWith(client, DAY_READ.from, DAY_READ.to)
    expect(boardAsk.mock.calls[0]![1]).toEqual(boardReq('m12'))
    expect(boardKeys(log)).toEqual([...DAY_ORDER, 'q7d'])
  })
})

// ── 통째 저장 이어 하기(spec stats-board REQ-10036 AC-10036.1~10036.3, design.md §21) ──
// 할 일을 정할 때 읽은 표시(snap.marks)에 그 열쇠의 bit 줄이 같은 서명 · 끝 날 ≥ 이번 읽기 끝이고 board 줄도 그렇게 있으면
// 그 열쇠는 섹션 · split · board를 묻지 않고 건너뛴다(다음 열쇠부터 이어 한다). 서버 읽기는 늘지 않고 비트 읽기 범위도 그대로다
const OTHER_SIG = 's1111111111111111'
// 앞 돌기에서 저장한 줄 → 다음 돌기가 읽는 표시(저장 시각은 앞 돌기 시각, 배포 뒤)
const marksOfSaves = (log: Entry[]): SnapshotMark[] =>
  allSaves(log)
    .flat()
    .map((row) => ({ key: row.key, part: row.part, asOf: row.asOf, sig: row.sig, span: row.span, updatedAt: '2026-12-06T00:20:00.000Z' }))
// split 요청에는 견줄 기간이 없어 12월의 ytd · q12m을 가르지 못한다 — 요청 그대로 견준다
const splitAsked = (log: Entry[]) => log.filter((entry) => entry[0] === 'split').map((entry) => entry[1])

describe('AC-10036.1 통째 저장 이어 하기 — bit · board가 다 저장된 열쇠는 건너뛴다', () => {
  it('AC-10036.1 5분 한도로 멈춘 snap-month를 같은 날 다시 돌리면 앞에서 저장한 m01~m05는 묻지 않고 m06부터 이어 해 q12m까지 마친다', async () => {
    const first = setup({
      snapMarks: ONLY_MONTH,
      sections: (req) => {
        first.clock.now += MINUTE
        return readyOf(req)
      },
    })
    await first.run()
    expect(savedKeys(first.log)).toEqual(['m01', 'm02', 'm03', 'm04', 'm05'])
    expect(boardKeys(first.log)).toEqual(['m01', 'm02', 'm03', 'm04', 'm05'])

    const again = setup({ snapMarks: [...ONLY_MONTH, ...marksOfSaves(first.log)] })
    await again.run()
    const rest: SnapshotKey[] = ['m06', 'm07', 'm08', 'm09', 'm10', 'm11', 'ytd']
    expect(askedKeys(again.log)).toEqual([...rest, 'q12m'])
    expect(splitAsked(again.log)).toEqual([...rest, 'q12m'].map((key) => splitReq(key as SnapshotKey)))
    expect(boardAsked(again.log)).toEqual([...rest, 'q12m'])
    expect(savedKeys(again.log)).toEqual([...rest, 'all', 'q12m'])
    expect(boardKeys(again.log)).toEqual([...rest, 'q12m'])
    expect(reports(again.log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-12901.3 고치기 전(작년 12달 통째)에 저장한 최근 12달만 다시 저장하고, 다 저장된 m01~m11 · ytd는 묻지 않는다', async () => {
    const others = MONTH_ORDER.flatMap((key) => savedOf(key, LAST_END))
    const old = savedOf('q12m', LAST_END).map((row) => ({ ...row, span: { ...row.span, prevTo: '2025-12-31' } }))
    const { log, run } = setup({ snapMarks: [...ONLY_MONTH, ...others, ...old] })
    await run()
    expect(sectionsAsk).toHaveBeenCalledTimes(1)
    expect(savedKeys(log)).toEqual(['all', 'q12m'])
    expect(boardKeys(log)).toEqual(['q12m'])
    expect(keyRowsFn.mock.calls.map(([a]) => a.job.span.prevTo)).toEqual(['2025-11-30'])

    const again = setup({ snapMarks: [...ONLY_MONTH, ...others, ...marksOfSaves(log)] })
    await again.run()
    expect(names(again.log)).not.toContain('stats.rows')
  })

  it('AC-10036.1 snap-day도 같다 — 표시에 bit · board가 다 있는 m12 · q90d는 섹션 · split · board를 묻지 않고 q30d부터, all report는 그대로 저장한다', async () => {
    const { log, run } = setup({ snapMarks: [...ONLY_DAY, ...savedOf('m12', Y), ...savedOf('q90d', Y)] })
    await run()
    expect(askedKeys(log)).toEqual(['q30d', 'q7d'])
    expect(splitAsked(log)).toEqual([splitReq('q30d'), splitReq('q7d')])
    expect(boardAsked(log)).toEqual(['q30d', 'q7d'])
    expect(savedKeys(log)).toEqual(['q30d', 'all', 'q7d'])
    expect(boardKeys(log)).toEqual(['q30d', 'q7d'])
    expect(keyRowsFn.mock.calls.map(([a]) => a.job.key)).toEqual(['q30d', 'q7d'])
  })

  it('AC-10036.1 bit 줄만 있고 board 줄이 없거나, bit 서명이 다르거나, bit 끝 날 < 이번 읽기 끝이면 건너뛰지 않는다', async () => {
    const { log, run } = setup({
      snapMarks: [
        ...ONLY_DAY,
        markOf('m12', Y),
        { ...markOf('q90d', Y), sig: OTHER_SIG },
        boardMarkOf('q90d', Y, { sig: OTHER_SIG }),
        markOf('q30d', '2026-12-01'),
        boardMarkOf('q30d', '2026-12-01'),
      ],
    })
    await run()
    expect(askedKeys(log)).toEqual([...DAY_ORDER, 'q7d'])
    expect(boardKeys(log)).toEqual([...DAY_ORDER, 'q7d'])
  })

  it('AC-10036.1 board 줄이 그 bit 줄과 같은 저장이 아니면(서명이 다름 · 끝 날 < 이번 읽기 끝) 건너뛰지 않는다', async () => {
    const { log, run } = setup({
      snapMarks: [...ONLY_DAY, markOf('m12', Y), boardMarkOf('m12', Y, { sig: OTHER_SIG }), markOf('q90d', Y), boardMarkOf('q90d', '2026-12-01')],
    })
    await run()
    expect(askedKeys(log)).toEqual([...DAY_ORDER, 'q7d'])
    expect(boardKeys(log)).toEqual([...DAY_ORDER, 'q7d'])
  })

  it('AC-10036.1 건너뛴 열쇠는 5분 한도 셈에 들지 않는다 — 이어 한 첫 열쇠부터 한도를 본다', async () => {
    const env = setup({
      snapMarks: [...ONLY_MONTH, ...(['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08'] as SnapshotKey[]).flatMap((key) => savedOf(key, LAST_END))],
      sections: (req) => {
        env.clock.now += 2 * MINUTE
        return readyOf(req)
      },
    })
    await env.run()
    // m09(2분) → m10(4분) → m11(6분) 뒤 멈춤
    expect(askedKeys(env.log)).toEqual(['m09', 'm10', 'm11'])
    expect(savedKeys(env.log)).toEqual(['m09', 'm10', 'm11'])
  })
})

describe('AC-10036.2 새 판 배포 전 bit 표시만 있는 날 — 통째 저장 일을 한 번 더 돌려 board를 채운다', () => {
  it('AC-10036.2 (q7d, bit)가 지금 것이지만 board 줄이 없고 배포 전에 썼으면 snap-day를 돌려 열쇠마다 board를 저장하고, 다시 쓴 뒤(배포 뒤 시각)에는 돌지 않는다', async () => {
    const oldDay = (['m12', 'q90d', 'q30d', 'q7d'] as SnapshotKey[]).map((key) => markOf(key, Y))
    const { log, run } = setup({ snapMarks: [...ONLY_DAY, ...oldDay] })
    await run()
    expect(log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1])).toEqual([DAY_READ])
    expect(askedKeys(log)).toEqual([...DAY_ORDER, 'q7d'])
    expect(boardKeys(log)).toEqual([...DAY_ORDER, 'q7d'])

    // 그 일이 bit 줄을 다시 써 저장 시각이 배포 뒤면(board 줄을 세지 못해 없어도) 다시 돌지 않는다
    const rewritten = oldDay.map((mark) => ({ ...mark, updatedAt: '2026-12-05T10:30:00.000Z' }))
    const after = setup({ snapMarks: [...ONLY_DAY, ...rewritten] })
    await after.run()
    expect(names(after.log)).not.toContain('stats.rows')
    expect(sectionsAsk).toHaveBeenCalledTimes(4)
  })
})

describe('AC-10036.3 이어 하기 — 서버 읽기 · 비트 읽기 범위는 늘지 않는다', () => {
  it('AC-10036.3 건너뛰어도 표시는 할 일을 정할 때 한 번만 읽고, 비트 읽기(2년) · Worker 남기기 · 예약 읽기는 한 번씩 그대로이며, 보내는 줄은 건너뛰지 않은 열쇠의 집계 줄뿐이다', async () => {
    const done11 = (['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11'] as SnapshotKey[]).flatMap((key) => savedOf(key, LAST_END))
    const { log, run, access } = setup({ snapMarks: [...ONLY_MONTH, ...done11] })
    await run()
    expect(access.readSnapshotMarks).toHaveBeenCalledTimes(1)
    expect(access.readDoctorLines).toHaveBeenCalledTimes(1)
    const reads = log.slice(0, log.findIndex((entry) => entry[0] === 'lock')).map((entry) => entry[0])
    expect([...reads].sort()).toEqual(['readCoverage', 'readDoctorLines', 'readGroups', 'readInjMarks', 'readSalesMarks', 'readSnapshotMarks', 'readStatsMarks', 'readStayCodes'])
    expect(names(afterLock(log)).filter((name) => name.startsWith('read'))).toEqual(['readAppts'])
    expect(log.filter((entry) => entry[0] === 'readAppts')).toEqual([['readAppts', MONTH_READ.from, MONTH_READ.to]])
    expect(log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1])).toEqual([MONTH_READ])
    expect(log.filter((entry) => entry[0] === 'load').map((entry) => entry[1])).toEqual([loadReq(MONTH_READ)])
    expect(askedKeys(log)).toEqual(['ytd', 'q12m'])
    expect(allSaves(log).flat().map((row) => `${row.key}/${row.part}`)).toEqual([
      'ytd/bit',
      'ytd/split',
      'ytd/board',
      'all/wide',
      'q12m/bit',
      'q12m/split',
      'q12m/board',
    ])
  })
})

// 큰 의원의 달마다 통째 저장 — 2년이 너무 많으면 달 열쇠마다 나눠 읽기(spec snap-split REQ-10304, design.md 흐름).
// 오늘 2026-12-03 → 이 달(읽은 끝의 달) = 2026-11. 기억은 가짜(달 · 방식 한 칸), 쓰기 차례는 log의 ['mode', 달, 방식]으로 본다
describe('AC-10304 snap-month 나눠 읽기', () => {
  const MONTH = '2026-11'
  const SPLIT_ORDER: SnapshotKey[] = ['m11', 'm10', 'm09', 'm08', 'm07', 'm06', 'm05', 'm04', 'm03', 'm02', 'm01']
  const windowsOf = (key: SnapshotKey) => splitReads(jobOf(key).span.from.slice(0, 7), LAST_END)
  const wideOf = (key: SnapshotKey) => windowsOf(key)[0]
  const narrowOf = (key: SnapshotKey) => windowsOf(key)[1]
  const TOO_BIG = () => new BridgeError('E-STATS-TOO-BIG')
  const fakeMode = (initial: SnapMonthMode | null = null, month = MONTH): SnapMode & { state: { month: string; mode: SnapMonthMode | null } } => {
    const state = { month, mode: initial }
    return {
      state,
      read: (asked) => (asked === state.month ? state.mode : null),
      write: (m, mode) => {
        state.month = m
        state.mode = mode
      },
    }
  }
  const modeWrites = (log: Entry[]) => log.filter((entry) => entry[0] === 'mode')
  const streamed = (log: Entry[]) => log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1])
  // 2년 읽기만 TOO-BIG, 그 밖 창은 tooBig에 든 창만 TOO-BIG
  const bigStream =
    (tooBig: DateRange[] = []) =>
    async (range: DateRange) => {
      if ((range.from === MONTH_READ.from && range.to === MONTH_READ.to) || tooBig.some((r) => r.from === range.from && r.to === range.to)) throw TOO_BIG()
      return { id: `s-${range.from}`, count: 1 }
    }
  const splitSteps = (key: SnapshotKey): Entry[] => [['stats.rows', wideOf(key)], ['load', loadReq(wideOf(key))], ...keySteps(key, LAST_END)]
  const MONTH_KEYS: SnapshotKey[] = [...SPLIT_ORDER].reverse()

  it("AC-10304.1 기억이 없으면 'trying'을 쓰고 2년을 읽고, 2년 load를 마치면 기억을 지운 뒤 지금처럼 m01~m11 · ytd · wide · q12m을 저장한다", async () => {
    const mode = fakeMode()
    const { log, run } = setup({ snapMarks: ONLY_MONTH, snapMode: mode })
    await run()
    expect(log.filter((entry) => ['mode', 'stats.rows', 'load', 'readAppts'].includes(entry[0]))).toEqual([
      ['mode', MONTH, 'trying'],
      ['stats.rows', MONTH_READ],
      ['load', loadReq(MONTH_READ)],
      ['mode', MONTH, null],
      ['readAppts', MONTH_READ.from, MONTH_READ.to],
    ])
    expect(savedKeys(log)).toEqual([...MONTH_ORDER, 'all', 'q12m'])
    expect(mode.state.mode).toBeNull()
  })

  it("AC-10304.2·AC-10304.4·AC-10304.6·AC-10301.1 2년 읽기가 E-STATS-TOO-BIG이면 'split'을 쓰고 같은 일 안에서 예약을 2년 범위로 한 번 읽은 뒤 새 달부터 넓은 창마다 읽어 열쇠 줄 · board를 저장한다(ytd · q12m · wide 없음, 오류 아님)", async () => {
    const mode = fakeMode()
    const { log, run } = setup({ snapMarks: ONLY_MONTH, snapMode: mode, stream: bigStream() })
    await run()
    expect(log.slice(log.findIndex((entry) => entry[0] === 'mode'))).toEqual([
      ['mode', MONTH, 'trying'],
      ['stats.rows', MONTH_READ],
      ['mode', MONTH, 'split'],
      ['readAppts', MONTH_READ.from, MONTH_READ.to],
      ...SPLIT_ORDER.flatMap(splitSteps),
      ['report', TAB, DONE],
      ['report', TAB, { ...DONE, done: true }],
      ['close'],
      ['terminate'],
    ])
    expect(wideOf('m11')).toEqual({ from: '2026-05-01', to: LAST_END })
    expect(wideOf('m01')).toEqual({ from: '2025-07-01', to: LAST_END })
    expect(askedKeys(log)).not.toContain('ytd')
    expect(askedKeys(log)).not.toContain('q12m')
    expect(wideRowFn).not.toHaveBeenCalled()
    expect(mode.state.mode).toBe('split')
  })

  it("AC-10304.3 기억이 'trying'(앞 run이 2년 읽기를 마치지 못함)이면 2년을 읽지 않고 'split'을 쓰고 나눠 읽기만 한다", async () => {
    const mode = fakeMode('trying')
    const { log, run } = setup({ snapMarks: ONLY_MONTH, snapMode: mode })
    await run()
    expect(modeWrites(log)).toEqual([['mode', MONTH, 'split']])
    expect(streamed(log)).toEqual(SPLIT_ORDER.map(wideOf))
    expect(savedKeys(log)).toEqual(SPLIT_ORDER)
  })

  it("AC-10304.3·AC-10304.4 기억이 'split'이면 2년을 읽지 않고, 이미 bit · board가 저장된 달(m11~m06)은 건너뛰어 m05부터 새 달 차례로 한다", async () => {
    const mode = fakeMode('split')
    const saved = (['m11', 'm10', 'm09', 'm08', 'm07', 'm06'] as SnapshotKey[]).flatMap((key) => savedOf(key, LAST_END))
    const { log, run } = setup({ snapMarks: [...ONLY_MONTH, ...saved], snapMode: mode })
    await run()
    expect(streamed(log)).toEqual(['m05', 'm04', 'm03', 'm02', 'm01'].map((key) => wideOf(key as SnapshotKey)))
    expect(savedKeys(log)).toEqual(['m05', 'm04', 'm03', 'm02', 'm01'])
    expect(boardKeys(log)).toEqual(['m05', 'm04', 'm03', 'm02', 'm01'])
  })

  it("AC-10304.3·AC-10303.1 기억이 'split'이고 지난 11달 달 열쇠가 다 저장됐으면 계획이 달마다 일을 넣지 않는다(q12m 표시가 없어도)", async () => {
    const all = MONTH_KEYS.flatMap((key) => savedOf(key, LAST_END))
    const { log, run } = setup({ snapMarks: [...ONLY_MONTH, ...all], snapMode: fakeMode('split') })
    await run()
    expect(streamed(log)).toEqual([])
    expect(modeWrites(log)).toEqual([])
    // 기억이 없으면(지금 규칙) q12m 표시가 없어 달마다 일이 돌고, 다 저장된 달 열쇠는 건너뛰어 ytd · q12m만 한다
    const plain = setup({ snapMarks: [...ONLY_MONTH, ...all], snapMode: fakeMode() })
    await plain.run()
    expect(streamed(plain.log)).toEqual([MONTH_READ])
    expect(askedKeys(plain.log)).toEqual(['ytd', 'q12m'])
  })

  it("AC-10304.3 2년 읽기가 TOO-BIG이 아닌 오류(E-BIT-READ-FAILED)면 지금처럼 그 오류로 다루고 기억은 'trying'으로 남는다", async () => {
    const mode = fakeMode()
    const { log, run } = setup({
      snapMarks: ONLY_MONTH,
      snapMode: mode,
      stream: async (range) => {
        if (range.from === MONTH_READ.from) throw new BridgeError('E-BIT-READ-FAILED')
        return { id: `s-${range.from}`, count: 1 }
      },
    })
    await run()
    expect(modeWrites(log)).toEqual([['mode', MONTH, 'trying']])
    expect(streamed(log)).toEqual([MONTH_READ])
    expect(savedKeys(log)).toEqual([])
    expect(reports(log).at(-1)).toEqual({ ...DONE, error: 'E-BIT-READ-FAILED', done: true })
    expect(mode.state.mode).toBe('trying')
  })

  it("AC-10304.3 2년 load 도중 탭이 숨어 끊기면 기억은 'trying'으로 남는다(다음 run이 나눠 읽음)", async () => {
    const mode = fakeMode()
    const env = setup({
      snapMarks: ONLY_MONTH,
      snapMode: mode,
      view: (req) => {
        if (req.from === MONTH_READ.from) env.page.hide()
        return viewOk(req)
      },
    })
    await env.run()
    expect(modeWrites(env.log)).toEqual([['mode', MONTH, 'trying']])
    expect(savedKeys(env.log)).toEqual([])
    expect(mode.state.mode).toBe('trying')
  })

  it('AC-10304.4 열쇠 줄의 asOf는 지난달 말일, checks는 그 창 load 답의 것이고, 예약 읽기는 한 번뿐이다', async () => {
    const checksOf = (from: string) => ({ noChart: Number(from.slice(5, 7)), duplicate: 0, noFirst: 0 })
    const { log, run } = setup({ snapMarks: ONLY_MONTH, snapMode: fakeMode('split'), view: (req) => ({ ...viewOk(req), checks: checksOf(req.from) }) })
    await run()
    const m11 = keyRowsFn.mock.calls.map(([a]) => a).find((a) => a.job.key === 'm11')!
    expect(m11.asOf).toBe(LAST_END)
    expect(m11.checks).toEqual(checksOf(wideOf('m11').from))
    const m01 = keyRowsFn.mock.calls.map(([a]) => a).find((a) => a.job.key === 'm01')!
    expect(m01.checks).toEqual(checksOf(wideOf('m01').from))
    expect(log.filter((entry) => entry[0] === 'readAppts')).toEqual([['readAppts', MONTH_READ.from, MONTH_READ.to]])
  })

  it('AC-10304.5 넓은 창이 TOO-BIG이면 좁은 창으로 다시, 좁은 창도 TOO-BIG이면 그 달은 건너뛰고 다음 달로 가며 끝에 E-STATS-TOO-BIG을 알린다', async () => {
    const { log, run } = setup({
      snapMarks: ONLY_MONTH,
      snapMode: fakeMode('split'),
      stream: bigStream([wideOf('m02'), wideOf('m01'), narrowOf('m01')]),
    })
    await run()
    expect(narrowOf('m02')).toEqual({ from: '2025-11-01', to: '2026-05-31' })
    expect(streamed(log)).toEqual([...SPLIT_ORDER.slice(0, 9).map(wideOf), wideOf('m02'), narrowOf('m02'), wideOf('m01'), narrowOf('m01')])
    expect(log.filter((entry) => entry[0] === 'load').map((entry) => (entry[1] as LoadReq).from)).toEqual([
      ...SPLIT_ORDER.slice(0, 9).map((key) => wideOf(key).from),
      narrowOf('m02').from,
    ])
    expect(savedKeys(log)).toEqual(SPLIT_ORDER.slice(0, 10))
    expect(reports(log).at(-1)).toEqual({ ...DONE, error: 'E-STATS-TOO-BIG', done: true })
  })

  it('AC-10304.5 좁은 창으로 된 달은 오류가 아니다', async () => {
    const { log, run } = setup({ snapMarks: ONLY_MONTH, snapMode: fakeMode('split'), stream: bigStream([wideOf('m01')]) })
    await run()
    expect(savedKeys(log)).toEqual(SPLIT_ORDER)
    expect(reports(log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it('AC-10304.7 열쇠 사이마다 5분 한도를 보고 넘었으면 남은 달은 두고 끝낸다(기억은 split 그대로)', async () => {
    const mode = fakeMode('split')
    const env = setup({
      snapMarks: ONLY_MONTH,
      snapMode: mode,
      sections: (req) => {
        env.clock.now += MINUTE
        return readyOf(req)
      },
    })
    const end = await env.run()
    expect(savedKeys(env.log)).toEqual(['m11', 'm10', 'm09', 'm08', 'm07'])
    expect(streamed(env.log)).toEqual(['m11', 'm10', 'm09', 'm08', 'm07'].map((key) => wideOf(key as SnapshotKey)))
    expect(end).toBe('more')
    expect(mode.state.mode).toBe('split')
  })

  it('AC-10304.7 나눠 읽는 중 탭이 숨으면 그 자리에서 멈춘다', async () => {
    const env = setup({
      snapMarks: ONLY_MONTH,
      snapMode: fakeMode('split'),
      view: (req) => {
        if (req.from === wideOf('m09').from) env.page.hide()
        return viewOk(req)
      },
    })
    await env.run()
    expect(savedKeys(env.log)).toEqual(['m11', 'm10'])
    expect(streamed(env.log)).toEqual([wideOf('m11'), wideOf('m10'), wideOf('m09')])
  })

  it('AC-10304.8 snapMode가 없는 옛 호출도 2년 읽기가 TOO-BIG이면 같은 일 안에서 나눠 읽는다(기억 쓰기 없음)', async () => {
    const { log, run } = setup({ snapMarks: ONLY_MONTH, stream: bigStream() })
    await run()
    expect(modeWrites(log)).toEqual([])
    expect(streamed(log)).toEqual([MONTH_READ, ...SPLIT_ORDER.map(wideOf)])
    expect(savedKeys(log)).toEqual(SPLIT_ORDER)
    expect(reports(log).at(-1)).toEqual({ ...DONE, done: true })
  })

  it("AC-10304.9 매일 일은 기억이 'split'이어도 지금과 같다(기억을 쓰지 않음)", async () => {
    const { log, run } = setup({ snapMarks: ONLY_DAY, snapMode: fakeMode('split') })
    await run()
    expect(streamed(log)).toEqual([DAY_READ])
    expect(savedKeys(log)).toEqual([...DAY_ORDER, 'all', 'q7d'])
    expect(modeWrites(log)).toEqual([])
  })
})

// 환자가 머문 시간 카드의 고른 처방 코드(spec new-stay REQ-10906 AC-10906.3·AC-10906.4, design.md '저절로 올리기').
// 통째 저장 일은 병원이 고른 볼 · 뺄 코드를 읽어 board 묻기에 싣고, 서명에 (볼 코드 · 뺄 코드 · 새 도우미 여부)를 넣는다.
// 코드가 없고 도우미가 옛 판이면 서명은 지금과 같다. 코드는 지어낸 값이다
describe('AC-10906.3·AC-10906.4 통째 저장 — 고른 처방 코드로 센 합계 · 서명', () => {
  const STAY_SAVED: SavedStayCode[] = [
    { kind: 'view', code: 'PT101' },
    { kind: 'skip', code: 'MT20' },
    { kind: 'view', code: 'AA154' },
  ]
  const STAY = { view: ['PT101', 'AA154'], skip: ['MT20'] }
  const CODE_SIG = snapshotSig([G1], SUNAP_DEFS, LINES, { ...STAY, on: false })
  const NEW_SIG = snapshotSig([G1], SUNAP_DEFS, LINES, { ...NO_STAY, on: true })
  const helloOf = (helperVersion: string): HelloResult => ({ ...HELLO_OK, helperVersion })
  const withSig = (marks: readonly SnapshotMark[], sig: string) => marks.map((mark) => ({ ...mark, sig }))
  const streamedReads = (log: Entry[]) => log.filter((entry) => entry[0] === 'stats.rows').map((entry) => entry[1])
  const ALL_SAVED: SnapshotKey[] = [...DAY_ORDER, 'all', 'q7d', ...MONTH_ORDER, 'all', 'q12m']

  it('AC-10906.3 잠금 전에 만든 줄을 읽은 다음 고른 코드를 한 번 읽는다(원장 · 데스크 같은 모양, 인자 없음)', async () => {
    const { log, run, access } = setup({ stayCodes: STAY_SAVED, snapMarks: ONLY_DAY })
    await run()
    const reads = names(log.slice(0, log.findIndex((entry) => entry[0] === 'lock')))
    expect(reads).toContain('readStayCodes')
    expect(reads.indexOf('readStayCodes')).toBeGreaterThan(reads.indexOf('readDoctorLines'))
    expect(access.readStayCodes).toHaveBeenCalledExactlyOnceWith()
    expect(names(afterLock(log))).not.toContain('readStayCodes')
  })

  it('AC-10906.3 고른 코드를 볼 · 뺄로 나눠 모든 board 묻기에 싣고, 그 코드가 든 서명으로 열쇠 줄 · board 줄을 만든다', async () => {
    expect(CODE_SIG).not.toBe(SIG)
    const { run } = setup({ stayCodes: STAY_SAVED })
    await run()
    expect(boardAsk).toHaveBeenCalled()
    for (const [, req] of boardAsk.mock.calls) {
      expect(req).toEqual(boardReq(keyOfReq(req)!, STAY))
      expect(JSON.stringify(req.stay)).toBe(JSON.stringify(STAY))
    }
    expect(keyRowsFn.mock.calls.length).toBeGreaterThan(0)
    for (const [a] of keyRowsFn.mock.calls) expect(a.sig).toBe(CODE_SIG)
    for (const [a] of boardRowFn.mock.calls) expect(a.sig).toBe(CODE_SIG)
    expect(reportRowFn.mock.calls.map(([a]) => a.sig)).toEqual([CODE_SIG])
    expect(wideRowFn.mock.calls.map(([a]) => a.sig)).toEqual([CODE_SIG])
  })

  it('AC-10906.3 코드 읽기가 실패하면 이번 열기의 통째 저장 일만 없고 다른 일 · 알리기는 그대로 돈다(만든 줄 읽기 실패와 같음)', async () => {
    const { log, run } = setup({ stayCodes: new StayCodeStoreError('E-STATS-STAY-READ-FAILED') })
    await run()
    expect(names(log)).toContain('readStayCodes')
    expect(names(log).filter((name) => name === 'revenue.days' || name === 'stats.rows')).toEqual(['revenue.days'])
    expect(names(log)).not.toContain('saveSnapshots')
    expect(sectionsAsk).not.toHaveBeenCalled()
    expect(boardAsk).not.toHaveBeenCalled()
    expect(reports(log).at(-1)).toEqual({ ...DONE, error: null, done: true })
  })

  it('AC-10906.3 고른 코드 읽기 칸이 없는 옛 호출이면 코드 없이(빈 볼 · 뺄) 묻고 서명은 지금과 같다', async () => {
    const { log, run } = setup({ without: ['readStayCodes'], snapMarks: ONLY_DAY })
    await run()
    expect(boardAsk).toHaveBeenCalledTimes(4)
    for (const [, req] of boardAsk.mock.calls) expect(req).toEqual(boardReq(keyOfReq(req)!))
    expect(keyRowsFn.mock.calls.map(([a]) => a.sig)).toEqual([SIG, SIG, SIG, SIG])
    expect(savedKeys(log)).toEqual([...DAY_ORDER, 'all', 'q7d'])
  })

  it.each(['0.13.2', '0.19.0'])('AC-10906.4 코드가 없고 도우미가 옛 판(%s)이면 서명이 지금과 같아 지금 표시 그대로다 — 배포만으로 다시 저장하지 않는다', async (version) => {
    expect(snapshotSig([G1], SUNAP_DEFS, LINES, { ...NO_STAY, on: false })).toBe(SIG)
    const { log, run } = setup({ stayCodes: [], hello: helloOf(version), snapMarks: [...ONLY_MONTH, ...ONLY_DAY] })
    await run()
    expect(names(log)).toContain('readStayCodes')
    expect(names(log)).toContain('hello')
    expect(names(log)).not.toContain('stats.rows')
    expect(sectionsAsk).not.toHaveBeenCalled()
  })

  it('AC-10906.4 고른 코드를 바꾸면 서명이 달라져 첫 통째 저장 때 매일 · 달마다 일이 모든 열쇠를 한 번 다시 저장한다', async () => {
    expect(CODE_SIG).not.toBe(SIG)
    const { log, run } = setup({ stayCodes: STAY_SAVED, snapMarks: [...ONLY_MONTH, ...ONLY_DAY] })
    await run()
    expect(streamedReads(log)).toEqual([DAY_READ, MONTH_READ])
    expect(savedKeys(log)).toEqual(ALL_SAVED)
  })

  it('AC-10906.4 그 코드로 이미 저장한 표시면(같은 서명) 다시 저장하지 않는다', async () => {
    expect(CODE_SIG).not.toBe(SIG)
    const { log, run } = setup({ stayCodes: STAY_SAVED, snapMarks: withSig([...ONLY_MONTH, ...ONLY_DAY], CODE_SIG) })
    await run()
    expect(names(log)).not.toContain('stats.rows')
  })

  it.each(['0.20.0', '0.21.0', '1.0.0'])(
    'AC-10906.4 도우미가 STAY_HELPER 이상(%s)이면 코드가 없어도 서명에 새 도우미가 들어가 첫 통째 저장 때 모든 열쇠를 한 번 다시 저장한다',
    async (version) => {
      expect(NEW_SIG).not.toBe(SIG)
      const { log, run } = setup({ stayCodes: [], hello: helloOf(version), snapMarks: [...ONLY_MONTH, ...ONLY_DAY] })
      await run()
      expect(streamedReads(log)).toEqual([DAY_READ, MONTH_READ])
      expect(savedKeys(log)).toEqual(ALL_SAVED)
      for (const [a] of keyRowsFn.mock.calls) expect(a.sig).toBe(NEW_SIG)
      for (const [a] of boardRowFn.mock.calls) expect(a.sig).toBe(NEW_SIG)
      for (const [, req] of boardAsk.mock.calls) expect(req.stay).toEqual(NO_STAY)
    },
  )

  it('AC-10906.4 판을 모르는 초안은 저장 표시에 있는 서명으로 세고(AC-18204.5) hello 뒤 그 판으로 다시 세어 할 일을 정한다 — 새 도우미로 이미 저장한 달 열쇠는 다시 하지 않는다', async () => {
    expect(NEW_SIG).not.toBe(SIG)
    const { log, run } = setup({ stayCodes: [], hello: helloOf('0.20.0'), snapMarks: withSig(ONLY_DAY, NEW_SIG) })
    await run()
    expect(streamedReads(log)).toEqual([DAY_READ])
    expect(savedKeys(log)).toEqual([...DAY_ORDER, 'all', 'q7d'])
    expect(keyRowsFn.mock.calls.map(([a]) => a.sig)).toEqual([NEW_SIG, NEW_SIG, NEW_SIG, NEW_SIG])
    expect(reportRowFn.mock.calls.map(([a]) => a.sig)).toEqual([NEW_SIG])
  })

  it('AC-10906.4 이어 하기도 hello 뒤 판의 서명으로 본다 — 새 도우미 서명으로 다 저장된 달 열쇠는 건너뛴다', async () => {
    const done11 = (['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11'] as SnapshotKey[]).flatMap((key) => savedOf(key, LAST_END))
    const { log, run } = setup({ stayCodes: [], hello: helloOf('0.20.0'), snapMarks: withSig([...ONLY_MONTH, ...done11], NEW_SIG) })
    await run()
    expect(streamedReads(log)).toEqual([MONTH_READ])
    expect(askedKeys(log)).toEqual(['ytd', 'q12m'])
  })
})
