// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import type { BoardTotals } from '@/lib/analytics/board'
import { MIN_HELPER } from '@/lib/bridge/versions'
import { readAdminRows } from '@/lib/storage/adminRows'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians } from '@/lib/storage/boardTables'
import { listAllDay, listAppts, listCalendarCounts, listCalendarSlots, loadCalendarSettings } from '@/lib/storage/calendar'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { addDoctorLine, readDoctorLines, removeDoctorLine } from '@/lib/storage/doctorLines'
import { loadGoal, saveGoal } from '@/lib/storage/goals'
import { readInjGroupChoice, saveInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { loadInventory } from '@/lib/storage/inventory'
import { readReportTemplates, saveReportTemplate } from '@/lib/storage/reportTemplates'
import { addRxPick, clearRxPicks, readRxPicks, removeRxPick } from '@/lib/storage/rxPicks'
import { readSnapshotMarks, readSnapshots, saveSnapshots } from '@/lib/storage/snapshots'
import { createStaffStore } from '@/lib/storage/staff'
import { readCoverage, readDays, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import type { ChromeRuntimeLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { DayPayload } from '@/types/payload'
import type { RxGroup } from '@/types/rxGroups'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { MixRow, PatientMix, RxSplit, StatsChecks } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { BOARD_TABS, DEEP_RX_COUNT, DEEP_TAB, itemsOf } from './board/registry'
import { startReport } from './board/report/templates'
import { StatsScreen } from './StatsScreen'
import { statsRange } from './view'

// 다른 의원 보기 중 통계 탭 (admin-view REQ-8008 · stats-board REQ-10025 AC-10025.2 · REQ-10006 AC-10006.2, 시안 docs/mockups/stats-board).
// 화면을 ViewingProvider viewing={가짜 의원} 안에서 그려 같은 탭 틀 · 같은 카드를 그 의원 저장 숫자 · 통째 저장본으로 그리고, 쓰기 단추 · 칸이 없으며
// 저장 · 비트 읽기 흉내가 불리지 않는지, 저장본 글이 관리자 글('그 병원 비트 PC…')인지, viewing={null}이면 지금과 같은지 본다.
// 저장 코드 · Worker · chrome.runtime은 모두 가짜다. 의원 · 처방 이름은 모두 지어낸 값이다. 진짜 Supabase에 붙지 않는다

vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn(), readMonths: vi.fn(), readCoverage: vi.fn(), saveStats: vi.fn() }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(), addRxPick: vi.fn(), removeRxPick: vi.fn(), clearRxPicks: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn(), saveStatsRxGroups: vi.fn(), StatsRxGroupStoreError: class extends Error {} }))
vi.mock('@/workers/statsClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/workers/statsClient')>()), createStatsWorker: vi.fn() }))
const revenueStore = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), monthCodes: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => revenueStore) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
vi.mock('@/lib/storage/sunap', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/sunap')>()), loadSunapSettings: vi.fn(), listSunapDays: vi.fn() }))
vi.mock('@/lib/storage/calendar', () => ({ listCalendarCounts: vi.fn(), loadCalendarSettings: vi.fn(), listCalendarSlots: vi.fn(), listAllDay: vi.fn(), listAppts: vi.fn() }))
vi.mock('@/lib/storage/adminRows', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/adminRows')>()), readAdminRows: vi.fn() }))
vi.mock('@/lib/storage/goals', () => ({ loadGoal: vi.fn(), saveGoal: vi.fn() }))
vi.mock('@/lib/storage/injWeeks', () => ({ readInjWeeks: vi.fn(), saveInjWeeks: vi.fn(), readInjWeekMarks: vi.fn() }))
vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice: vi.fn(), saveInjGroupChoice: vi.fn() }))
vi.mock('@/lib/storage/snapshots', () => ({ readSnapshots: vi.fn(), saveSnapshots: vi.fn(), readSnapshotMarks: vi.fn(), SnapshotStoreError: class extends Error {} }))
vi.mock('@/lib/storage/reportTemplates', () => ({ readReportTemplates: vi.fn(), saveReportTemplate: vi.fn() }))
vi.mock('@/lib/storage/uisarang', () => ({ saveUisPlan: vi.fn(), readUisHave: vi.fn(), readUisPeriods: vi.fn() }))
vi.mock('@/lib/storage/doctorLines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/doctorLines')>()),
  readDoctorLines: vi.fn(),
  addDoctorLine: vi.fn(),
  removeDoctorLine: vi.fn(),
}))
vi.mock('@/lib/storage/boardTables', () => ({ loadAdCosts: vi.fn(), loadDoctorGoals: vi.fn(), loadGroupGoals: vi.fn(), readPeerMedians: vi.fn() }))
vi.mock('@/lib/storage/staff', () => ({ createStaffStore: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))
// 병원 정보 훅은 진짜를 돌리고(가짜 Supabase라 읽기 실패), 시험이 clinicOverride.view를 주면 그 값이다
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

const TODAY = '2026-11-13'
const MINE = '가짜내의원'
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
const R30 = statsRange(TODAY, '30d')
const SAVED_GROUP: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const BIT_VIEW = { state: 'ready' as const, profile: defaultProfile(), saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
// 쓰기 함수: 보는 중에는 하나도 부르지 않는다
const WRITES = [saveStats, saveStatsRxGroups, addRxPick, removeRxPick, clearRxPicks, saveGoal, saveInjWeeks, saveInjGroupChoice, saveSnapshots, saveReportTemplate, addDoctorLine, removeDoctorLine]

const day = (ymd: string, patients = 10): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial: false,
  totals: { patients, newPatients: 2, returning: patients - 2, unknown: 0 },
  rx: [{ code: 'A100', name: '가짜처방', type: '3', patients: 3, newPatients: 1, returning: 2 }],
  groups: [],
  revisit: { cohort: 2, within7: 1, within14: 1 },
})
type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = []): Read => ({ rows, dropped: 0, latest: rows.length > 0 ? { at: '2026-11-13T09:42:00Z', source: 'bit' } : null, fromFile: false })

/** chrome.runtime을 읽은 횟수를 센다 */
function countedChrome() {
  let touched = 0
  const connect = vi.fn(() => ({ postMessage: vi.fn(), disconnect: vi.fn(), onMessage: { addListener: vi.fn() }, onDisconnect: { addListener: vi.fn() } }))
  const runtime = { connect } as unknown as ChromeRuntimeLike
  vi.stubGlobal('chrome', {
    get runtime() {
      touched += 1
      return runtime
    },
  })
  return { connect, touched: () => touched }
}

const HELLO = { helperVersion: MIN_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
/** 도우미가 준비된 비트 PC: hello에 답해 연결이 ready가 되고, 매출 빈 날 읽기는 빈 답이다. 다른 명령에는 답하지 않는다 */
function helloChrome() {
  const fns: ((message: unknown) => void)[] = []
  const reply = (message: unknown) => queueMicrotask(() => fns.forEach((fn) => fn(message)))
  const port = {
    postMessage: vi.fn((message: unknown) => {
      const { id, cmd } = message as { id?: unknown; cmd?: unknown }
      if (cmd === 'hello') reply({ v: 1, id, type: 'result', data: HELLO })
      if (cmd === 'revenue.days') reply({ v: 1, id, type: 'result', data: { days: [], dayCodes: [] } })
    }),
    disconnect: vi.fn(),
    onMessage: { addListener: (fn: (message: unknown) => void) => void fns.push(fn) },
    onDisconnect: { addListener: vi.fn() },
  }
  vi.stubGlobal('chrome', { runtime: { connect: () => port } as unknown as ChromeRuntimeLike })
  return port
}

const draw = (viewing: Viewing | null) =>
  render(
    <ViewingProvider viewing={viewing}>
      <StatsScreen hospitalName={MINE} today={TODAY} />
    </ViewingProvider>,
  )
const pageText = () => document.body.textContent ?? ''
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const tabNames = () => within(tabBar()).getAllByRole('tab').map((tab) => (tab.textContent ?? '').replace(/\s+/g, ' ').trim())
const selectedTab = () => within(tabBar()).getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')!
const showTab = (name: string) => fireEvent.click(within(tabBar()).getAllByRole('tab').find((tab) => (tab.textContent ?? '').startsWith(`${name} `))!)
const boardPanel = () => screen.getAllByRole('tabpanel').find((panel) => panel.getAttribute('aria-labelledby') === selectedTab().id)!
const ready = () => waitFor(() => expect(boardPanel()).toBeTruthy())

beforeEach(() => {
  vi.mocked(readDays).mockImplementation(async (range) => (range.from === R30.current.from ? read([day('2026-11-01'), day('2026-11-02')]) : read()))
  vi.mocked(readCoverage).mockResolvedValue([])
  vi.mocked(readRxPicks).mockResolvedValue([{ code: 'A100', name: '가짜처방' }] as never)
  vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP])
  vi.mocked(readDoctorLines).mockResolvedValue([])
  vi.mocked(loadSunapSettings).mockResolvedValue({ blockGroup: null, ptGroup: null, kinds: DEFAULT_RSV_KINDS })
  vi.mocked(listSunapDays).mockResolvedValue([])
  vi.mocked(listCalendarCounts).mockResolvedValue([])
  vi.mocked(listCalendarSlots).mockResolvedValue([])
  vi.mocked(listAllDay).mockResolvedValue([])
  vi.mocked(loadCalendarSettings).mockResolvedValue(DEFAULT_CAL_SETTINGS)
  vi.mocked(listAppts).mockResolvedValue([])
  vi.mocked(readAdminRows).mockResolvedValue([])
  vi.mocked(loadGoal).mockResolvedValue({ visits: null, newPatients: null, revenue: null })
  for (const fn of Object.values(revenueStore)) fn.mockReset()
  revenueStore.loadDays.mockResolvedValue([])
  revenueStore.codeTotals.mockResolvedValue([])
  revenueStore.monthCodes.mockResolvedValue([])
  vi.mocked(readInjWeeks).mockResolvedValue([])
  vi.mocked(readInjGroupChoice).mockResolvedValue(null)
  vi.mocked(readSnapshots).mockResolvedValue([])
  vi.mocked(readReportTemplates).mockResolvedValue([])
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
})

afterEach(() => {
  clinicOverride.view = null
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('AC-10025.2 · AC-8008.1 보는 중 = 같은 탭 틀, 읽기만', () => {
  it('AC-10025.2·AC-8008.1: 보는 중이면 같은 탭 틀(일곱 탭 + 깊이 보기 + 보고, 카드 수는 registry)이고 불러오기 줄이 없으며 chrome.runtime을 건드리지 않고 Worker를 만들지 않는다', async () => {
    const chrome = countedChrome()
    draw(VIEWING)
    await ready()
    expect(tabNames()).toEqual([...BOARD_TABS.map((tab) => `${tab.name} ${itemsOf(tab.id).length}`), `${DEEP_TAB.name} ${DEEP_TAB.count + DEEP_RX_COUNT}`, `보고 ${startReport({}).items.length}`])
    expect(screen.getByRole('combobox', { name: '보는 기간' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: '불러오기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '이 기간 불러오기' })).toBeNull()
    expect(document.querySelector('input[type="file"]')).toBeNull()
    await waitFor(() => expect(readDays).toHaveBeenCalled())
    expect(chrome.touched()).toBe(0)
    expect(createStatsWorker).not.toHaveBeenCalled()
    for (const fn of WRITES) expect(fn).not.toHaveBeenCalled()
  })

  it('AC-10025.2: 보는 중 카드 [더 보기]에는 보고에 넣기 · 빼기가 없다(탭마다)', async () => {
    countedChrome()
    draw(VIEWING)
    await ready()
    for (const tab of BOARD_TABS) {
      showTab(tab.name)
      await waitFor(() => expect(selectedTab().textContent).toContain(tab.name))
      for (const more of within(boardPanel()).queryAllByRole('button', { name: '더 보기' })) fireEvent.click(more)
      expect(screen.queryByRole('menuitem', { name: /보고에/ })).toBeNull()
    }
    for (const fn of WRITES) expect(fn).not.toHaveBeenCalled()
  }, 60_000)

  it('AC-10025.2: 보는 중 보고 탭은 미리 보기에 보는 의원 이름이고 [틀로 저장]이 없다', async () => {
    countedChrome()
    draw(VIEWING)
    await ready()
    showTab('보고')
    await waitFor(() => expect(within(boardPanel()).getByText(VIEWING.name)).toBeTruthy())
    expect(within(boardPanel()).queryByText(MINE)).toBeNull()
    expect(within(boardPanel()).queryByRole('button', { name: /틀로 저장/ })).toBeNull()
  })

  it('AC-10025.2: 보는 중이면 직원 급여 · 근무표 · 재고를 읽지 않는다(그 의원 화면에서만)', async () => {
    countedChrome()
    draw(VIEWING)
    await ready()
    await waitFor(() => expect(loadAdCosts).toHaveBeenCalled())
    expect(createStaffStore).not.toHaveBeenCalled()
    expect(loadInventory).not.toHaveBeenCalled()
    expect(listAppts).not.toHaveBeenCalled()
  })

  it('AC-8008.1: viewing={null}이면 불러오기 줄이 있고 보고 미리 보기는 내 의원 이름이며 직원 · 재고를 읽는다', async () => {
    countedChrome()
    draw(null)
    await ready()
    expect(screen.getByRole('region', { name: '불러오기' })).toBeTruthy()
    showTab('보고')
    await waitFor(() => expect(within(boardPanel()).getByText(MINE)).toBeTruthy())
    await waitFor(() => expect(createStaffStore).toHaveBeenCalled())
    expect(loadInventory).toHaveBeenCalledWith({ seed: false })
  })
})

// 보는 중 통째 저장본(stats-snapshot REQ-4204 → stats-board AC-10006.2 · AC-10003.3). 이름 · 숫자 · 시각은 모두 지어낸 값이다
describe('AC-10006.2 · AC-10003.3 보는 중 통째 저장본', () => {
  const SIG = 's0123456789abcdef'
  const SAVED_AT = '2026-11-12T23:52:00Z' // 한국 11월 13일 08:52
  const SPAN = { from: R30.current.from, to: '2026-11-12', prevFrom: R30.previous.from, prevTo: R30.previous.to }
  const ZERO: StatsChecks = { noChart: 0, duplicate: 0, noFirst: 0 }
  const mixRow = (label: string, people: number): MixRow => ({ label, people, visits: people * 2, share: people / 30, kind: 'row', previous: null })
  const MIX: PatientMix = { total: { people: 30, visits: 60 }, compared: false, age: [mixRow('가짜40대', 30)], insurance: [mixRow('가짜보험', 30)], city: [mixRow('가짜시', 30)], town: [mixRow('가짜동', 30)] }
  const SPLIT: RxSplit = { from: SPAN.from, to: SPAN.to, visits: 60, patients: 30, newPatients: 6, returning: 24, lines: [], invalidCodes: 0 }
  const rows = (checks: StatsChecks = ZERO): SavedSnapshotRow[] => [
    {
      key: 'q30d',
      part: 'bit',
      asOf: SPAN.to,
      span: SPAN,
      sig: SIG,
      body: {
        v: 1,
        mix: { all: MIX, new: MIX },
        hours: { hours: [9], rows: [{ weekday: 1, openDays: 4, cells: [8] }], unknown: 0, peak: { weekday: 1, hour: 9, average: 2 } },
        doctors: { kind: 'single' },
        sunap: null,
        sunapDoctors: null,
        period: null,
        checks,
      },
      updatedAt: SAVED_AT,
    },
    { key: 'q30d', part: 'split', asOf: SPAN.to, span: SPAN, sig: SIG, body: { v: 1, split: SPLIT }, updatedAt: SAVED_AT },
    { key: 'q30d', part: 'rx', asOf: SPAN.to, span: SPAN, sig: SIG, body: { v: 1, doctorRx: { kind: 'one' }, lines: { fresh: [], dose: [] } }, updatedAt: SAVED_AT },
  ]

  beforeEach(() => {
    clinicOverride.view = BIT_VIEW
  })

  it("AC-10006.2·AC-4204.1: 보는 중 비트 의원이면 [고른 열쇠, 'all']을 읽고, 저장본이 없으면 비트 칸 빈 자리 상자가 관리자 글('그 병원 비트 PC…')이다. 저장 · 표시 읽기는 없다", async () => {
    const chrome = countedChrome()
    draw(VIEWING)
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    await waitFor(() => expect(pageText()).toContain('그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요.'))
    expect(pageText()).not.toContain('의원 비트 PC가 웹앱을 처음')
    expect(chrome.touched()).toBe(0)
    expect(saveSnapshots).not.toHaveBeenCalled()
    expect(readSnapshotMarks).not.toHaveBeenCalled()
  })

  it("AC-10006.2·AC-10003.3·AC-4204.5: 저장본이 있으면 같은 카드를 그것으로 그리고 칩이 '비트 PC 저장본 11/13 08:52'이며, 확인할 기록 경고는 관리자 글이다", async () => {
    countedChrome()
    vi.mocked(readSnapshots).mockResolvedValue(rows({ noChart: 3, duplicate: 1, noFirst: 0 }))
    draw(VIEWING)
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본 11/13 08:52'))
    expect(pageText()).toContain('그 병원 비트 자료에 확인할 기록이 있어요')
    expect(pageText()).not.toContain('아직 저장된 비트 숫자가 없어요')
    for (const fn of WRITES) expect(fn).not.toHaveBeenCalled()
  })

  it('AC-10006.2: 확인 건수가 0이면 경고가 없다', async () => {
    countedChrome()
    vi.mocked(readSnapshots).mockResolvedValue(rows())
    draw(VIEWING)
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본 11/13 08:52'))
    expect(pageText()).not.toContain('확인할 기록이 있어요')
  })

  it("AC-4204.1: 기간을 바꾸면 그 열쇠로 다시 읽는다(최근 7일 q7d · 지난달 m10 · 올해 누적 ytd · 직접 고른 기간은 'all'만)", async () => {
    countedChrome()
    draw(VIEWING)
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    const select = screen.getByRole('combobox', { name: '보는 기간' })
    fireEvent.change(select, { target: { value: 'q7d' } })
    await waitFor(() => expect(readSnapshots).toHaveBeenLastCalledWith(['q7d', 'all']))
    fireEvent.change(select, { target: { value: 'last' } })
    await waitFor(() => expect(readSnapshots).toHaveBeenLastCalledWith(['m10', 'all']))
    fireEvent.change(select, { target: { value: 'ytd' } })
    await waitFor(() => expect(readSnapshots).toHaveBeenLastCalledWith(['ytd', 'all']))
    for (const fn of WRITES) expect(fn).not.toHaveBeenCalled()
  })

  it('AC-12701.1·AC-10040.4·AC-4204.6: 그 병원 화면(보는 중 아님, 이 기기에서 불러올 수 있음)은 연결 ready에서 저장본을 읽어 바로 그리고, 보는 중인 의사랑 의원도 의사랑 PC가 올린 저장본을 읽는다(uis-helper AC-18113.1)', async () => {
    // 그 병원 화면: 도우미가 준비돼 불러오기 단추가 눌리는 비트 PC, 이 창에서 아직 안 불러옴
    const EMPTY: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
    const SEP_SPAN = { from: '2026-09-01', to: '2026-09-30', prevFrom: '2026-08-01', prevTo: '2026-08-31' }
    vi.mocked(readSnapshots).mockResolvedValue([
      ...rows({ noChart: 3, duplicate: 1, noFirst: 0 }),
      { key: 'm09', part: 'board', asOf: SEP_SPAN.to, span: SEP_SPAN, sig: SIG, body: { v: 1, totals: EMPTY }, updatedAt: SAVED_AT } as SavedSnapshotRow,
    ])
    helloChrome()
    const own = draw(null)
    await ready()
    await waitFor(() => expect(within(screen.getByRole('region', { name: '불러오기' })).getByRole('button', { name: '이 기간 불러오기' }).getAttribute('aria-disabled')).toBeNull())
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    // 보고 탭 '다른 달'은 읽은 저장본을 쓴다(AC-10040.1)
    showTab('보고')
    const months = (await screen.findByRole('combobox', { name: '다른 달 고르기' })) as HTMLSelectElement
    await waitFor(() => expect([...months.options].find((option) => option.value === '2026-09')?.disabled).toBe(false))
    // 보고 탭 밖도 누르기 전에 저장본으로 그린다(saved-first AC-12701.1): 저장 시각 칩 · 내 병원 글 확인 필요 경고 · 보는 기간의 저장본에 있는 달
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본'))
    expect(pageText()).toContain('의원 비트 자료에 확인할 기록이 있어요')
    expect(pageText()).not.toContain('그 병원 비트 자료에 확인할 기록이 있어요')
    expect(screen.getByRole('combobox', { name: '보는 기간' }).querySelector('optgroup[label="저장본에 있는 달"]')).not.toBeNull()
    for (const fn of WRITES) expect(fn).not.toHaveBeenCalled()
    own.unmount()
    vi.mocked(readSnapshots).mockClear()
    countedChrome()
    clinicOverride.view = { ...BIT_VIEW, profile: { ...defaultProfile(), emr: 'uisarang' } }
    draw(VIEWING)
    await ready()
    await waitFor(() => expect(readDays).toHaveBeenCalled())
    // 의사랑 의원을 보는 중이면 의사랑 PC가 올린 저장본을 읽는다(uis-helper AC-18113.1)
    await waitFor(() => expect(readSnapshots).toHaveBeenCalled())
  })
})
