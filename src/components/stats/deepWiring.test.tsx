// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RoleProvider } from '@/components/shell/role'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import type { BoardTotals } from '@/lib/analytics/board'
import { addDays, compareYmd, eachDay } from '@/lib/analytics/dates'
import { LATEST_HELPER } from '@/lib/bridge/versions'
import { madeYear } from '@/lib/analytics/freshYear/fixture'
import { madeCame, madeDayRows } from '@/lib/revenue/deep/again/fixture'
import { madeCounts, madeDaily } from '@/lib/revenue/deep/daily/fixture'
import { madeYears } from '@/lib/revenue/deep/fixture'
import { madeDayCodes, madeSaved, madeTotals } from '@/lib/revenue/deep/rx/fixture'
import { madeGiven, madePayloads } from '@/lib/revenue/deep/treated/fixture'
import { madeMonths } from '@/lib/revenue/deep/who/fixture'
import { tellSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import { readCourse, saveCourse } from '@/lib/storage/courses'
import { readFreshYear, saveFreshYear } from '@/lib/storage/freshYears'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians } from '@/lib/storage/boardTables'
import { listAllDay, listAppts, listCalendarCounts, listCalendarSlots, loadCalendarSettings } from '@/lib/storage/calendar'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { loadGoal, saveGoal } from '@/lib/storage/goals'
import { readInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { loadInventory } from '@/lib/storage/inventory'
import { readReportTemplates } from '@/lib/storage/reportTemplates'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { readSnapshots } from '@/lib/storage/snapshots'
import { createStaffStore } from '@/lib/storage/staff'
import { readCoverage, readDays, readMarkedDays, readMonths, readMonthSections, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods } from '@/lib/storage/uisarang'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { DateRange } from '@/types/dates'
import type { InjWeekView } from '@/types/injWeek'
import type { DayPayload } from '@/types/payload'
import type { RevenueDayRow } from '@/types/revenue'
import type { RxGroup } from '@/types/rxGroups'
import type { RxSplitView, StatsLoaded, StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { StatsScreen } from './StatsScreen'
import { groupDefs } from './treatmentView'
import { statsRange } from './view'

// 통계 탭 [깊이 보기] 잇기(specs/stats-deep TASK-3, REQ-20901 · AC-20908.1 · AC-20908.5 · specs/stats-deep-rx TASK-3, REQ-21101 · AC-21109.1): 탭을 열 때만 25달치를 읽고, 비트 PC에서는 같은 연결로 맞춰 본다.
// 가짜 Worker · 가짜 chrome.runtime · 가짜 저장은 reportWiring 시험을 본떴다. 의원 이름과 숫자는 모두 지어낸 값이다

vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn(), readMarkedDays: vi.fn(), readMonths: vi.fn(), readMonthSections: vi.fn(), readCoverage: vi.fn(), saveStats: vi.fn() }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(), addRxPick: vi.fn(), removeRxPick: vi.fn(), clearRxPicks: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn(), saveStatsRxGroups: vi.fn(), StatsRxGroupStoreError: class extends Error {} }))
vi.mock('@/workers/statsClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/workers/statsClient')>()), createStatsWorker: vi.fn() }))
const revenueStore = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), dayCodes: vi.fn(), dayCounts: vi.fn(), monthCodes: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => revenueStore) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
vi.mock('@/lib/storage/sunap', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/sunap')>()), loadSunapSettings: vi.fn(), listSunapDays: vi.fn() }))
vi.mock('@/lib/storage/calendar', () => ({ listCalendarCounts: vi.fn(), loadCalendarSettings: vi.fn(), listCalendarSlots: vi.fn(), listAllDay: vi.fn(), listAppts: vi.fn() }))
vi.mock('@/lib/storage/adminRows', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/adminRows')>()), readAdminRows: vi.fn(async () => []) }))
vi.mock('@/lib/storage/goals', () => ({ loadGoal: vi.fn(), saveGoal: vi.fn() }))
vi.mock('@/lib/storage/uisarang', () => ({ saveUisPlan: vi.fn(), readUisHave: vi.fn(), readUisPeriods: vi.fn() }))
vi.mock('@/lib/storage/doctorLines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/doctorLines')>()),
  readDoctorLines: vi.fn(),
  addDoctorLine: vi.fn(),
  removeDoctorLine: vi.fn(),
}))
vi.mock('@/lib/storage/injWeeks', () => ({ saveInjWeeks: vi.fn(), readInjWeeks: vi.fn(), readInjWeekMarks: vi.fn() }))
vi.mock('@/lib/storage/courses', () => ({ readCourse: vi.fn(), saveCourse: vi.fn() }))
vi.mock('@/lib/storage/freshYears', () => ({ readFreshYear: vi.fn(), saveFreshYear: vi.fn() }))
vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice: vi.fn(), saveInjGroupChoice: vi.fn() }))
vi.mock('@/lib/storage/snapshots', () => ({ readSnapshots: vi.fn(), saveSnapshots: vi.fn(), readSnapshotMarks: vi.fn(), SnapshotStoreError: class extends Error {} }))
vi.mock('@/lib/storage/reportTemplates', () => ({ readReportTemplates: vi.fn(), saveReportTemplate: vi.fn() }))
vi.mock('@/lib/storage/boardTables', () => ({ loadAdCosts: vi.fn(), loadDoctorGoals: vi.fn(), loadGroupGoals: vi.fn(), readPeerMedians: vi.fn() }))
vi.mock('@/lib/storage/staff', () => ({ createStaffStore: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))
vi.mock('./board/export/download', async (importOriginal) => ({ ...(await importOriginal<typeof import('./board/export/download')>()), setExportSource: vi.fn() }))
// 병원 정보 훅은 진짜를 돌리고(가짜 Supabase라 읽기 실패 = 비트 그대로, 'ready' 아님), 시험이 clinicOverride.view를 주면 그 값이다
const clinicOverride = vi.hoisted(() => ({ view: null as unknown }))
vi.mock('@/components/clinic/useClinicProfile', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/clinic/useClinicProfile')>()
  return {
    ...real,
    useClinicProfile: (options?: { logo?: boolean }) => {
      const view = real.useClinicProfile(options)
      return clinicOverride.view === null ? view : (clinicOverride.view as typeof view)
    },
  }
})

const TODAY = '2026-12-25'
const LAST = '2026-12-24'
const HOSPITAL = '가짜정형외과의원'
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
const R30 = statsRange(TODAY, '30d')
const HELLO = { helperVersion: LATEST_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const PLAIN: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const BIT_VIEW = { state: 'ready' as const, profile: { ...defaultProfile(), emr: 'bit' as const }, saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
const UIS_VIEW = { state: 'ready' as const, profile: { ...defaultProfile(), emr: 'uisarang' as const }, saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
const BIT_YEARS = madeYears()
const YEARS = madeSaved(BIT_YEARS)
const CODES = madeDayCodes(YEARS)
const DEEP_SPAN = { from: '2024-12-01', to: LAST }

const day = (ymd: string): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial: false,
  totals: { patients: 10, newPatients: 2, returning: 8, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: 2, within7: 1, within14: 1 },
})
const LOADED = { range: R30.load, covered: { from: R30.load.from, to: LAST }, quality: 'valid', checks: { noChart: 0, duplicate: 0, noFirst: 0 }, months: [], days: [], report: { daily: [], monthly: [] } } as StatsLoaded
const SPLIT_VIEW: RxSplitView = {
  kind: 'split',
  split: { from: R30.current.from, to: R30.current.to, visits: 3, patients: 2, newPatients: 1, returning: 1, lines: [], invalidCodes: 0 },
  days: [],
  text: '',
  headline: '가짜 머리 글',
}
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const COURSE_DX = { code: 'M75', n: 30, visits: [10, 20], weeks: [10, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], gap: 7, rx: [{ id: groupDefs([PLAIN])[0]!.id, people: 12, days: 2 }] }
const YEAR_TOTALS = (({ v: _v, names: _names, ...totals }) => ({ ...totals, first: [{ ...totals.first[0]!, id: groupDefs([PLAIN])[0]!.id }] }))(madeYear())
const INJ_EMPTY: InjWeekView = { kind: 'ready', range: { from: R30.load.from, to: LAST }, available: [], pages: [] }

// 도우미 답의 날 줄: 참고 금액 칸은 확인 필요한 날에만 있다
const wireRow = ({ roughTotal, ...row }: RevenueDayRow) => (row.unconfirmed ? { ...row, roughTotal } : row)

class FakePort implements PortLike {
  sent: Record<string, unknown>[] = []
  days: readonly RevenueDayRow[] = BIT_YEARS
  private messageFns: ((m: unknown) => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  private closeFns: (() => void)[] = []
  onDisconnect = { addListener: (fn: () => void) => void this.closeFns.push(fn) }
  drop() {
    for (const fn of this.closeFns) fn()
  }
  postMessage(m: unknown) {
    this.sent.push(m as Record<string, unknown>)
    const { id, cmd, args } = m as { id?: unknown; cmd?: unknown; args?: { from: string; to: string } }
    if (cmd !== 'revenue.days' || args === undefined) return
    queueMicrotask(() => this.reply({ v: 1, id, type: 'result', data: { days: this.days.filter((row) => row.date >= args.from && row.date <= args.to).map(wireRow), codes: [], dayCodes: [] } }))
  }
  disconnect() {}
  reply(m: unknown) {
    for (const fn of this.messageFns) fn(m)
  }
  last() {
    return this.sent[this.sent.length - 1]!
  }
}
function fakeChrome() {
  const port = new FakePort()
  const runtime: ChromeRuntimeLike = { connect: () => port }
  vi.stubGlobal('chrome', { runtime })
  return port
}
/** 보는 중: chrome.runtime은 있지만 아무 답도 하지 않는다 */
function silentChrome() {
  const connect = vi.fn(() => ({ postMessage: vi.fn(), disconnect: vi.fn(), onMessage: { addListener: vi.fn() }, onDisconnect: { addListener: vi.fn() } }))
  vi.stubGlobal('chrome', { runtime: { connect } as unknown as ChromeRuntimeLike })
}
// 답을 바로 주는 가짜 Worker(불러오기 · 처방별 · board 합계 · 주차별 묻기). 세 칸 묻기는 답하지 않는다
function fakeWorker() {
  const sent: StatsWorkerRequest[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: StatsWorkerRequest) => {
      sent.push(message)
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'load') reply({ type: 'loaded', streamId: message.streamId, view: { ...LOADED, ...(message.course === undefined ? {} : { course: { span: message.course, dx: [COURSE_DX] } }), ...(message.year === undefined ? {} : { year: message.year.part === 3 ? YEAR_TOTALS : 'more' }) } })
      if (message.type === 'split') reply({ type: 'split-result', streamId: message.streamId, view: SPLIT_VIEW })
      if (message.type === 'board') reply({ type: 'board-result', streamId: message.streamId, totals: EMPTY_TOTALS })
      if (message.type === 'inj-week') reply({ type: 'inj-week-result', streamId: message.streamId, view: INJ_EMPTY })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
  return { worker, sent }
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = []): Read => ({ rows, dropped: 0, latest: null, fromFile: false })
const daysIn = (range: DateRange) => {
  const to = compareYmd(range.to, addDays(TODAY, -1)) > 0 ? addDays(TODAY, -1) : range.to
  return compareYmd(range.from, to) > 0 ? [] : eachDay({ from: range.from, to }).map(day)
}

const draw = ({ viewing = null, desk = false, today = TODAY }: { viewing?: Viewing | null; desk?: boolean; today?: string } = {}) =>
  render(
    <ViewingProvider viewing={viewing}>
      <RoleProvider desk={desk}>
        <StatsScreen hospitalName={HOSPITAL} today={today} />
      </RoleProvider>
    </ViewingProvider>,
  )
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const showTab = (name: string) => fireEvent.click(within(tabBar()).getByRole('tab', { name: new RegExp(`^${name} `) }))
const panel = () => within(screen.getAllByRole('tabpanel').find((one) => one.getAttribute('aria-labelledby') === 'board-tab-deep')!)
/** 25달치를 읽은 횟수 */
const deepReads = () => revenueStore.loadDays.mock.calls.filter(([range]) => (range as DateRange).from === DEEP_SPAN.from && (range as DateRange).to === DEEP_SPAN.to).length
/** [처방]이 달마다 합을 읽은 횟수(25달치의 첫 달로 센다) */
const rxReads = () => revenueStore.codeTotals.mock.calls.filter(([range]) => (range as DateRange).from === DEEP_SPAN.from).length
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}
const sayHello = (port: FakePort) => act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: HELLO }))
const NOT_BIT = '비트 PC에서 열면 비트와 맞춰 볼 수 있어요'

beforeEach(() => {
  vi.mocked(listStatsRxGroups).mockResolvedValue([PLAIN])
  vi.mocked(saveStatsRxGroups).mockResolvedValue([PLAIN])
  vi.mocked(readDays).mockImplementation(async (range) => read(daysIn(range)))
  vi.mocked(readMonths).mockResolvedValue([] as never)
  vi.mocked(readMonthSections).mockResolvedValue([])
  vi.mocked(readCoverage).mockResolvedValue([{ from: '2024-01-01', to: '2026-11-12' }])
  vi.mocked(saveStats).mockResolvedValue({ saved: 1 })
  vi.mocked(readRxPicks).mockResolvedValue([])
  vi.mocked(readDoctorLines).mockResolvedValue([])
  vi.mocked(loadSunapSettings).mockResolvedValue({ blockGroup: null, ptGroup: null, kinds: DEFAULT_RSV_KINDS })
  vi.mocked(listSunapDays).mockResolvedValue([])
  vi.mocked(listCalendarCounts).mockResolvedValue([])
  vi.mocked(listCalendarSlots).mockResolvedValue([])
  vi.mocked(listAllDay).mockResolvedValue([])
  vi.mocked(loadCalendarSettings).mockResolvedValue(DEFAULT_CAL_SETTINGS)
  vi.mocked(listAppts).mockResolvedValue([])
  vi.mocked(loadGoal).mockResolvedValue({ visits: null, newPatients: null, revenue: null })
  vi.mocked(saveGoal).mockResolvedValue(undefined)
  for (const fn of Object.values(revenueStore)) fn.mockReset()
  revenueStore.loadDays.mockImplementation(async ({ from, to }: DateRange) => YEARS.filter((row) => row.date >= from && row.date <= to))
  revenueStore.codeTotals.mockResolvedValue([])
  revenueStore.dayCodes.mockResolvedValue([])
  revenueStore.dayCounts.mockResolvedValue([])
  revenueStore.monthCodes.mockResolvedValue([])
  revenueStore.saveRange.mockResolvedValue(undefined)
  vi.mocked(saveInjWeeks).mockResolvedValue({ saved: 0 })
  vi.mocked(readInjWeeks).mockResolvedValue([])
  vi.mocked(readInjGroupChoice).mockResolvedValue(null)
  vi.mocked(readCourse).mockResolvedValue(null)
  vi.mocked(readFreshYear).mockResolvedValue(null)
  vi.mocked(saveFreshYear).mockImplementation(async (body) => ({ body, savedAt: '2026-12-25T03:00:00Z', hospitalId: 'h-1' }))
  vi.mocked(saveCourse).mockImplementation(async (body) => ({ body, savedAt: '2026-12-25T03:00:00Z', hospitalId: 'h-1' }))
  vi.mocked(readSnapshots).mockResolvedValue([])
  vi.mocked(readReportTemplates).mockResolvedValue([])
  vi.mocked(readUisPeriods).mockResolvedValue([])
  vi.mocked(readUisHave).mockResolvedValue({ covered: [], worked: [], income: [], rx: [], age: [] })
  vi.mocked(loadAdCosts).mockResolvedValue([])
  vi.mocked(loadDoctorGoals).mockResolvedValue([])
  vi.mocked(loadGroupGoals).mockResolvedValue([])
  vi.mocked(readPeerMedians).mockResolvedValue([])
  vi.mocked(loadInventory).mockResolvedValue({ categories: [], items: [] })
  vi.mocked(createStaffStore).mockReturnValue({
    loadSettings: vi.fn(async () => ({ payItems: [] })),
    listPayMonths: vi.fn(async () => []),
    listPayLines: vi.fn(async () => []),
    listMembers: vi.fn(async () => []),
    listPlans: vi.fn(async () => []),
    listChanges: vi.fn(async () => []),
    listLeaves: vi.fn(async () => []),
  } as unknown as ReturnType<typeof createStaffStore>)
  clinicOverride.view = BIT_VIEW
  fakeWorker()
})

afterEach(() => {
  clinicOverride.view = null
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('AC-20901 탭 잇기', () => {
  it('AC-20901.1 · AC-20901.3 운영·예약 뒤 보고 앞에 깊이 보기가 있고, 열면 기간 글이 바뀌고 칸 아홉이 그려진다', async () => {
    silentChrome()
    draw()
    const names = within(tabBar()).getAllByRole('tab').map((tab) => tab.textContent!.replace(/ \d+$/, ''))
    expect(names).toEqual(['요약', '매출', '환자', '재방문·끊김', '진료·처방', '원장님', '운영·예약', '깊이 보기', '보고'])
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    expect(tabBar().parentElement!.textContent).toContain('위에서 고른 기간과 상관없이 봐요')
    expect(panel().getByText('2026년 12월 24일까지')).toBeTruthy()
  }, 30_000)

  it('AC-20901.2 열기 전에는 25달치를 읽지 않고, 한 번 읽은 뒤에는 새로 저장됐을 때만 다시 읽는다', async () => {
    silentChrome()
    draw()
    await settle()
    expect(deepReads()).toBe(0)
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    expect(deepReads()).toBe(1)
    showTab('요약')
    showTab('깊이 보기')
    await settle()
    expect(deepReads()).toBe(1)
    // 저절로 올리기가 새 숫자를 저장했다
    act(() => tellSnapshotsSaved())
    await waitFor(() => expect(deepReads()).toBe(2))
  }, 30_000)
})

describe('AC-21101 [처방] 잇기', () => {
  it('AC-21101.1 · AC-21101.2 · AC-21501.1 · AC-21801.1 · AC-21901.1 탭 줄은 깊이 보기 49이고, [처방]을 눌러야 달마다 합을 읽으며, 옮겼다 와도 그대로이고 새로 저장됐을 때만 다시 읽는다', async () => {
    silentChrome()
    revenueStore.codeTotals.mockImplementation(async (range: DateRange) => madeTotals(CODES, range))
    draw()
    expect(within(tabBar()).getByRole('tab', { name: '깊이 보기 49' })).toBeTruthy()
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    await settle()
    expect(rxReads()).toBe(0)
    fireEvent.click(panel().getByRole('button', { name: '처방' }))
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    expect(rxReads()).toBe(1)
    // 저장된 묶음(가짜 묶음)이 있어 묶음으로 시작한다
    expect(panel().getByRole('button', { name: '묶음' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(panel().getByRole('button', { name: '내원 · 매출' }))
    expect(panel().getAllByRole('region')).toHaveLength(9)
    fireEvent.click(panel().getByRole('button', { name: '처방' }))
    showTab('요약')
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    await settle()
    expect(rxReads()).toBe(1)
    act(() => tellSnapshotsSaved())
    await waitFor(() => expect(rxReads()).toBe(2))
    expect(panel().getAllByRole('region')).toHaveLength(6)
  }, 30_000)

  it('AC-21101.1 · AC-21501.1 · AC-21801.1 의사랑은 깊이 보기 9이고 [처방] · [하루 치료량] · [치료받은 분] · [재방문] · [환자] · [병마다 경과] 단추가 없다', async () => {
    silentChrome()
    clinicOverride.view = UIS_VIEW
    draw()
    expect(within(tabBar()).getByRole('tab', { name: '깊이 보기 9' })).toBeTruthy()
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    for (const name of ['처방', '하루 치료량', '치료받은 분', '재방문', '환자', '병마다 경과', '신환 1년']) expect(panel().queryByRole('button', { name })).toBeNull()
  }, 30_000)
})

describe('AC-21301 [하루 치료량] 잇기', () => {
  it('AC-21301.1 · AC-21301.2 단추는 처방 다음이고, 눌러야 날마다 건수를 읽으며, 옮겼다 와도 그대로이고 새로 저장됐을 때만 다시 읽는다', async () => {
    silentChrome()
    const codes = madeDaily(BIT_YEARS)
    revenueStore.dayCounts.mockResolvedValue(madeCounts(codes))
    revenueStore.codeTotals.mockImplementation(async (range: DateRange) => madeTotals(codes, range))
    vi.mocked(listStatsRxGroups).mockResolvedValue([{ id: 'g1', name: '가짜 도수', codes: ['mt030'], sortOrder: 0 }])
    draw()
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    expect(within(panel().getByRole('group', { name: '깊이 볼 것' })).getAllByRole('button').map((one) => one.textContent)).toEqual(['내원 · 매출', '처방', '하루 치료량', '치료받은 분', '재방문', '환자', '병마다 경과', '신환 1년'])
    await settle()
    expect(revenueStore.dayCounts).not.toHaveBeenCalled()
    fireEvent.click(panel().getByRole('button', { name: '하루 치료량' }))
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    expect(panel().getByRole('region', { name: '치료마다 하루 평균' })).toBeTruthy()
    expect((panel().getByRole('combobox', { name: '볼 치료' }) as HTMLSelectElement).selectedOptions[0]!.textContent).toBe('가짜 도수')
    expect(revenueStore.dayCounts).toHaveBeenCalledExactlyOnceWith(DEEP_SPAN)
    expect(readMonthSections).not.toHaveBeenCalled()
    showTab('요약')
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    await settle()
    expect(revenueStore.dayCounts).toHaveBeenCalledTimes(1)
    act(() => tellSnapshotsSaved())
    await waitFor(() => expect(revenueStore.dayCounts).toHaveBeenCalledTimes(2))
  }, 30_000)
})

describe('AC-21401 [치료받은 분] 잇기', () => {
  it('AC-21401.1 · AC-21401.2 눌러야 끝난 25달치를 읽고, 저장된 묶음으로 시작하며, 옮겼다 와도 그대로이고 새로 저장됐을 때만 다시 읽는다', async () => {
    silentChrome()
    const codes = madeDaily(BIT_YEARS)
    const groups: RxGroup[] = [{ id: 'g1', name: '가짜 도수', codes: ['mt030', 'MT060'], sortOrder: 0 }]
    vi.mocked(listStatsRxGroups).mockResolvedValue(groups)
    vi.mocked(readMonths).mockResolvedValue({ rows: madePayloads(BIT_YEARS, madeGiven(BIT_YEARS, codes), groupDefs(groups)), dropped: 0, latest: null })
    vi.mocked(readMonthSections).mockResolvedValue(madeMonths(BIT_YEARS))
    revenueStore.dayCounts.mockResolvedValue(madeCounts(codes))
    draw()
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    await settle()
    expect(readMonthSections).not.toHaveBeenCalled()
    expect(revenueStore.dayCounts).not.toHaveBeenCalled()
    fireEvent.click(panel().getByRole('button', { name: '치료받은 분' }))
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    expect(panel().getByRole('region', { name: '건수가 왜 달라졌나' })).toBeTruthy()
    expect((panel().getByRole('combobox', { name: '볼 치료' }) as HTMLSelectElement).selectedOptions[0]!.textContent).toBe('가짜 도수')
    // 저장된 묶음 열쇠와 맞아 모르는 달이 없다
    expect(panel().queryByText(/다시 불러오지 않은 달/)).toBeNull()
    expect(revenueStore.dayCounts).toHaveBeenCalledExactlyOnceWith({ from: '2024-11-01', to: '2026-11-30' })
    expect(readMonthSections).toHaveBeenCalledExactlyOnceWith({ from: '2024-11', to: '2026-11' })
    expect(rxReads()).toBe(0)
    showTab('요약')
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    await settle()
    expect(revenueStore.dayCounts).toHaveBeenCalledTimes(1)
    act(() => tellSnapshotsSaved())
    await waitFor(() => expect(revenueStore.dayCounts).toHaveBeenCalledTimes(2))
  }, 30_000)
})

describe('AC-21501 [재방문] 잇기', () => {
  /** [재방문]이 끝난 26달과 그 앞 30일치 날 줄을 읽은 때마다의 범위 */
  const againReads = () => vi.mocked(readMarkedDays).mock.calls.map(([range]) => range)

  it('AC-21501.1 · AC-21501.2 눌러야 끝난 26달과 그 앞 30일치를 읽고, 저장된 묶음에 든 처방으로 시작하며, 옮겼다 와도 그대로이고 새로 저장됐을 때만 다시 읽는다', async () => {
    silentChrome()
    const rows = madeDayRows(madeCame(BIT_YEARS), LAST)
    vi.mocked(listStatsRxGroups).mockResolvedValue([{ id: 'g1', name: '가짜 도수', codes: ['mt030', 'MT060'], sortOrder: 0 }])
    vi.mocked(readMarkedDays).mockResolvedValue({ rows, others: [] })
    draw()
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    await settle()
    expect(againReads()).toEqual([])
    fireEvent.click(panel().getByRole('button', { name: '재방문' }))
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    const table = within(panel().getByRole('region', { name: '처방을 시작한 분이 또 받았나' }))
    expect(table.getAllByRole('rowheader').map((one) => one.textContent).sort()).toEqual(['도수치료 30분 (MT030)', '도수치료 60분 (MT060)'])
    expect(againReads()).toEqual([{ from: '2024-09-01', to: LAST }])
    expect(readMonthSections).not.toHaveBeenCalled()
    showTab('요약')
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    await settle()
    expect(againReads()).toHaveLength(1)
    act(() => tellSnapshotsSaved())
    await waitFor(() => expect(againReads()).toHaveLength(2))
  }, 30_000)

  it('AC-21502.1 달 마지막 날 진료를 끝내고 저장해도 그 달을 끝난 달로 보지 않는다', async () => {
    silentChrome()
    vi.mocked(readCoverage).mockResolvedValue([{ from: '2024-01-01', to: '2026-11-30' }])
    draw({ today: '2026-11-30' })
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    fireEvent.click(panel().getByRole('button', { name: '재방문' }))
    await waitFor(() => expect(againReads()).toEqual([{ from: '2024-08-02', to: '2026-11-29' }]))
  }, 30_000)
})

describe('AC-21402.1 끝난 달은 어제까지', () => {
  it.each(['치료받은 분', '환자'])('AC-21402.1 달 마지막 날 진료를 끝내고 저장해도 [%s]은 그 달을 끝난 달로 보지 않는다', async (side) => {
    silentChrome()
    vi.mocked(readCoverage).mockResolvedValue([{ from: '2024-01-01', to: '2026-11-30' }])
    vi.mocked(readMonthSections).mockResolvedValue(madeMonths(BIT_YEARS))
    draw({ today: '2026-11-30' })
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    fireEvent.click(panel().getByRole('button', { name: side }))
    await waitFor(() => expect(readMonthSections).toHaveBeenCalled())
    expect(readMonthSections).toHaveBeenCalledExactlyOnceWith({ from: '2024-10', to: '2026-10' })
  }, 30_000)
})

describe('AC-21201 [환자] 잇기', () => {
  it('AC-21201.1 · AC-21201.2 [환자]를 눌러야 달 합계를 읽고, 옮겼다 와도 그대로이며, 새로 저장됐을 때만 다시 읽는다', async () => {
    silentChrome()
    vi.mocked(readMonthSections).mockResolvedValue(madeMonths(BIT_YEARS))
    draw()
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    await settle()
    expect(readMonthSections).not.toHaveBeenCalled()
    fireEvent.click(panel().getByRole('button', { name: '환자' }))
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    expect(panel().getByRole('region', { name: '환자 한 분' })).toBeTruthy()
    expect(readMonthSections).toHaveBeenCalledExactlyOnceWith({ from: '2024-11', to: '2026-11' })
    expect(rxReads()).toBe(0)
    showTab('요약')
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(6))
    await settle()
    expect(readMonthSections).toHaveBeenCalledTimes(1)
    act(() => tellSnapshotsSaved())
    await waitFor(() => expect(readMonthSections).toHaveBeenCalledTimes(2))
  }, 30_000)
})

describe('AC-20908 비트와 맞춰 보기 잇기', () => {
  it('AC-20908.1 · AC-20908.3 비트 PC에서는 통계가 쥔 연결로 읽어 다른 날만 고치고, 칸 숫자도 다시 읽는다', async () => {
    const port = fakeChrome()
    const table = new Map(YEARS.map((row) => [row.date, row.date === '2026-12-02' ? { ...row, visits: row.visits! - 1, returnVisits: row.returnVisits! - 1 } : row]))
    revenueStore.loadDays.mockImplementation(async ({ from, to }: DateRange) => [...table.values()].filter((row) => row.date >= from && row.date <= to))
    revenueStore.saveRange.mockImplementation(async (_range: DateRange, answer: { days: RevenueDayRow[] }) => {
      for (const row of answer.days) table.set(row.date, { ...row, dayCodes: true })
    })
    draw()
    sayHello(port)
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    const before = deepReads()
    fireEvent.click(panel().getByRole('button', { name: '비트와 맞춰 보기' }))
    await waitFor(() => expect(panel().getByRole('status').textContent).toContain('24일 가운데 1일이 달라서 비트 값으로 고쳤어요'))
    expect(port.sent.filter(({ cmd }) => cmd === 'revenue.days').map(({ args }) => args)).toEqual([{ from: '2026-12-01', to: LAST, qty: true }])
    expect(revenueStore.saveRange).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(deepReads()).toBe(before + 1))
  }, 30_000)

  it('AC-21109.1 저장된 처방 줄이 비트 답과 다르면 그날을 다른 날로 보인다', async () => {
    const port = fakeChrome()
    // 비트 답에는 처방 줄이 없는데 12월 2일에만 저장된 처방 한 줄이 남아 있다
    let left = [['2026-12-02', 'A100', 1, 1000]]
    revenueStore.dayCodes.mockImplementation(async () => left)
    revenueStore.saveRange.mockImplementation(async () => {
      left = []
    })
    draw()
    sayHello(port)
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    fireEvent.click(panel().getByRole('button', { name: '비트와 맞춰 보기' }))
    await waitFor(() => expect(panel().getByRole('status').textContent).toContain('24일 가운데 1일이 달라서 비트 값으로 고쳤어요'))
    expect(panel().getByRole('list', { name: '고친 날' }).textContent).toContain('처방 1가지')
  }, 30_000)

  it('AC-20908.4 맞춰 보다가 연결이 끊겨도 어디까지 봤는지와 오류가 남는다', async () => {
    const port = fakeChrome()
    draw()
    sayHello(port)
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    fireEvent.change(panel().getByRole('combobox', { name: '맞춰 볼 기간' }), { target: { value: '13' } })
    // 두 번째 덩어리를 물을 때 끊긴다
    const post = port.postMessage.bind(port)
    let asked = 0
    port.postMessage = (m) => {
      if ((m as { cmd?: unknown }).cmd === 'revenue.days' && ++asked === 2) queueMicrotask(() => port.drop())
      else post(m)
    }
    fireEvent.click(panel().getByRole('button', { name: '비트와 맞춰 보기' }))
    await waitFor(() => expect(panel().getByRole('status').textContent).toContain('2026년 11월 24일부터 12월 24일까지 31일만 맞춰 봤어요'))
    expect(panel().getByRole('alert')).toBeTruthy()
    expect(revenueStore.saveRange).not.toHaveBeenCalled()
  }, 30_000)

  it('AC-20908.1 병원 정보를 읽기 전에는 맞춰 볼 수 없다', async () => {
    const port = fakeChrome()
    clinicOverride.view = { ...BIT_VIEW, state: 'failed' }
    draw()
    sayHello(port)
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    expect((panel().getByRole('button', { name: '비트와 맞춰 보기' }) as HTMLButtonElement).disabled).toBe(true)
    expect(panel().getByText('병원 정보를 아직 읽지 못해 맞춰 볼 수 없어요.')).toBeTruthy()
  }, 30_000)

  it('AC-20908.5 비트가 없는 곳 · 관리자가 보는 중 · 데스크는 단추 대신 안내 글이고, 의사랑은 그 줄도 없다', async () => {
    // connected = 도우미가 답해 비트를 불러올 수 있는 PC
    const shown = async (over: Parameters<typeof draw>[0], connected: boolean) => {
      const port = connected ? fakeChrome() : null
      if (port === null) silentChrome()
      draw(over)
      // 관리자가 보는 중이면 화면이 아예 비트에 잇지 않는다(보낸 말이 없음)
      if (port !== null && port.sent.length > 0) sayHello(port)
      await settle()
      showTab('깊이 보기')
      await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
      const found = { button: panel().queryByRole('button', { name: '비트와 맞춰 보기' }) !== null, note: panel().queryByText(NOT_BIT) !== null }
      cleanup()
      return found
    }
    expect(await shown({}, true)).toEqual({ button: true, note: false })
    expect(await shown({}, false)).toEqual({ button: false, note: true })
    expect(await shown({ viewing: VIEWING }, true)).toEqual({ button: false, note: true })
    expect(await shown({ desk: true }, true)).toEqual({ button: false, note: true })
    clinicOverride.view = UIS_VIEW
    expect(await shown({}, true)).toEqual({ button: false, note: false })
  }, 60_000)
})

describe('AC-21901 [신환 1년] 잇기', () => {
  it('AC-21901.2 · AC-21903.1 · AC-21903.3 비트 PC: 눌러야 저장된 것을 읽고, [비트에서 세기]는 같은 연결로 여섯 달씩 네 번 읽어 저장하며 화면이 들고 있던 것은 그대로다', async () => {
    const { sent } = fakeWorker()
    const port = fakeChrome()
    draw()
    await sayHello(port)
    await settle()
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    expect(readFreshYear).not.toHaveBeenCalled()
    fireEvent.click(panel().getByRole('button', { name: '신환 1년' }))
    const start = await panel().findByRole('button', { name: '비트에서 세기' })
    const before = vi.mocked(saveStats).mock.calls.length
    fireEvent.click(start)
    const asked: { id: unknown; args: unknown }[] = []
    for (const at of [1, 2, 3, 4]) {
      await waitFor(() => expect(panel().getByRole('button', { name: `세는 중이에요 (${at}/4)` }).getAttribute('aria-busy')).toBe('true'))
      await waitFor(() => expect([port.last().cmd, port.last().id === asked.at(-1)?.id]).toEqual(['stats.rows', false]))
      const { id, args } = port.last()
      asked.push({ id, args })
      await act(async () => port.reply({ v: 1, id, type: 'end', count: 0, bytes: 0, sha256: '0'.repeat(64) }))
    }
    expect(asked.map(({ args }) => args)).toEqual([
      { from: '2024-12-01', to: '2025-05-31' },
      { from: '2025-06-01', to: '2025-11-30' },
      { from: '2025-12-01', to: '2026-05-31' },
      { from: '2026-06-01', to: '2026-11-30' },
    ])
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(7))
    const loads = sent.filter((message) => message.type === 'load')
    expect(loads.map(({ keep, year }) => [keep, year])).toEqual([0, 1, 2, 3].map((part) => [false, { from: '2024-12', to: '2026-11', part }]))
    expect(loads[0]!.groups).toEqual(groupDefs([PLAIN]))
    expect(saveFreshYear).toHaveBeenCalledExactlyOnceWith({ v: 1, ...YEAR_TOTALS, names: { [groupDefs([PLAIN])[0]!.id]: '가짜 묶음' } })
    expect(vi.mocked(saveStats).mock.calls.length).toBe(before)
    fireEvent.click(panel().getByRole('button', { name: '내원 · 매출' }))
    fireEvent.click(panel().getByRole('button', { name: '신환 1년' }))
    expect(panel().getAllByRole('region')).toHaveLength(7)
    expect(readFreshYear).toHaveBeenCalledTimes(1)
  }, 30_000)
})

describe('AC-21801 [병마다 경과] 잇기', () => {
  const open = async () => {
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(9))
    fireEvent.click(panel().getByRole('button', { name: '병마다 경과' }))
  }

  it('AC-21801.2 · AC-21803.1 · AC-21803.3 비트 PC: 눌러야 저장된 것을 읽고, [비트에서 세기]는 같은 연결로 한 번 읽어 저장하며 화면이 들고 있던 것은 그대로다', async () => {
    const { sent } = fakeWorker()
    const port = fakeChrome()
    draw()
    await sayHello(port)
    await settle()
    expect(readCourse).not.toHaveBeenCalled()
    await open()
    await waitFor(() => expect(readCourse).toHaveBeenCalledTimes(1))
    const start = await panel().findByRole('button', { name: '비트에서 세기' })
    const before = vi.mocked(saveStats).mock.calls.length
    fireEvent.click(start)
    await waitFor(() => expect(port.last().cmd).toBe('stats.rows'))
    // 12월 24일까지 끝났으니 9월에 시작한 분까지 12주가 다 지났다
    expect(port.last().args).toEqual({ from: '2025-07-03', to: '2026-12-22' })
    expect(panel().getByRole('button', { name: '세는 중이에요' }).getAttribute('aria-busy')).toBe('true')
    await act(async () => port.reply({ v: 1, id: port.last().id, type: 'end', count: 0, bytes: 0, sha256: '0'.repeat(64) }))
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(3))
    const loads = sent.filter((message) => message.type === 'load')
    expect(loads).toHaveLength(1)
    expect(loads[0]).toMatchObject({ keep: false, course: { from: '2025-10-01', to: '2026-09-30' }, groups: groupDefs([PLAIN]) })
    expect(saveCourse).toHaveBeenCalledExactlyOnceWith({ v: 1, span: { from: '2025-10-01', to: '2026-09-30' }, dx: [COURSE_DX], names: { [COURSE_DX.rx[0]!.id]: '가짜 묶음' } })
    expect(vi.mocked(saveStats).mock.calls.length).toBe(before)
    showTab('요약')
    showTab('깊이 보기')
    await waitFor(() => expect(panel().getAllByRole('region')).toHaveLength(3))
    expect(readCourse).toHaveBeenCalledTimes(1)
  }, 30_000)

  it('AC-21803.3 다른 기기에서 묶음을 고쳤어도 세는 일은 그 묶음으로 세되 화면의 묶음을 바꾸지 않는다', async () => {
    const { sent } = fakeWorker()
    const port = fakeChrome()
    const codes = madeDaily(BIT_YEARS)
    const mine: RxGroup[] = [{ id: 'g1', name: '가짜 도수', codes: ['mt030', 'MT060'], sortOrder: 0 }]
    const others: RxGroup[] = [{ id: 'g1', name: '다른 기기에서 고친 묶음', codes: ['mt030'], sortOrder: 0 }]
    vi.mocked(listStatsRxGroups).mockResolvedValue(mine)
    vi.mocked(readMonths).mockResolvedValue({ rows: madePayloads(BIT_YEARS, madeGiven(BIT_YEARS, codes), groupDefs(mine)), dropped: 0, latest: null })
    vi.mocked(readMonthSections).mockResolvedValue(madeMonths(BIT_YEARS))
    revenueStore.dayCounts.mockResolvedValue(madeCounts(codes))
    draw()
    await sayHello(port)
    await settle()
    await open()
    vi.mocked(listStatsRxGroups).mockResolvedValue(others)
    fireEvent.click(await panel().findByRole('button', { name: '비트에서 세기' }))
    await waitFor(() => expect(port.last().cmd).toBe('stats.rows'))
    await act(async () => port.reply({ v: 1, id: port.last().id, type: 'end', count: 0, bytes: 0, sha256: '0'.repeat(64) }))
    await waitFor(() => expect(sent.filter((message) => message.type === 'load')).toHaveLength(1))
    expect(sent.find((message) => message.type === 'load')).toMatchObject({ groups: groupDefs(others) })
    await settle()
    fireEvent.click(panel().getByRole('button', { name: '치료받은 분' }))
    expect(((await panel().findByRole('combobox', { name: '볼 치료' })) as HTMLSelectElement).selectedOptions[0]!.textContent).toBe('가짜 도수')
    expect(saveStatsRxGroups).not.toHaveBeenCalled()
  }, 30_000)

  it('AC-21803.2 비트 PC가 아니거나 다른 의원을 보는 중이면 단추 대신 안내가 있다', async () => {
    silentChrome()
    draw({ viewing: VIEWING })
    await open()
    expect(await panel().findByText('비트 PC에서 열면 셀 수 있어요')).toBeTruthy()
    expect(panel().queryByRole('button', { name: /세기/ })).toBeNull()
  }, 30_000)
})
