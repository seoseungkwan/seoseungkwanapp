// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import type { BoardTotals } from '@/lib/analytics/board'
import { addDays, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { MIN_HELPER } from '@/lib/bridge/versions'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians } from '@/lib/storage/boardTables'
import { listAllDay, listAppts, listCalendarCounts, listCalendarSlots, loadCalendarSettings } from '@/lib/storage/calendar'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { loadGoal, saveGoal } from '@/lib/storage/goals'
import { readInjGroupChoice, saveInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { loadInventory } from '@/lib/storage/inventory'
import { readReportTemplates } from '@/lib/storage/reportTemplates'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { readSnapshots } from '@/lib/storage/snapshots'
import { createStaffStore } from '@/lib/storage/staff'
import { readCoverage, readDays, readMonths, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods } from '@/lib/storage/uisarang'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { InjCell, InjWeekMonth, InjWeekPage, InjWeekSaved, InjWeekSpan, InjWeekView } from '@/types/injWeek'
import type { DayPayload } from '@/types/payload'
import type { RxGroup } from '@/types/rxGroups'
import type { RxSplitView, StatsLoaded, StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { BOARD_TABS } from './board/registry'
import { startReport } from './board/report/templates'
import { StatsScreen } from './StatsScreen'
import { groupKey } from './treatmentView'
import { statsRange } from './view'

// 보고 탭 주차별 치료 현황 종이 되살리기 (spec stats-board TASK-50, REQ-10043, design.md §27).
// 12-05 개편 전(fafdaa36^ StatsScreen의 injCard)과 같은 입력 규칙으로 보고 탭 칸(ReportPane) 아래에 InjWeekSection을 그리는지 화면 전체로 본다.
// 가짜 Worker · 가짜 chrome.runtime · 가짜 저장은 StatsScreen.test · viewMode.test를 본떴다. 종이 안 글자는 InjWeekSection · InjWeekPaper 시험 몫이고
// 여기서는 칸이 보이는 자리 · 저장본/살아 있는 입력 · 오류 · 관리자/그 병원 글 · [묶음 고치기] · '불러옴' 날짜만 본다.
// 의원 · 처방 · 원장님 이름과 숫자는 모두 지어낸 값이다. 진짜 Supabase · 비트에 붙지 않는다

vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn(), readMonths: vi.fn(), readCoverage: vi.fn(), saveStats: vi.fn() }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(), addRxPick: vi.fn(), removeRxPick: vi.fn(), clearRxPicks: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn(), saveStatsRxGroups: vi.fn(), StatsRxGroupStoreError: class extends Error {} }))
vi.mock('@/workers/statsClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/workers/statsClient')>()), createStatsWorker: vi.fn() }))
const revenueStore = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), monthCodes: vi.fn() }))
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

const TODAY = '2026-11-13' // 금요일 — 화면의 today prop. 종이 '불러옴' 날짜는 이것이 아니라 불러오기가 끝난 한국 날짜다
const HOSPITAL = '가짜정형외과의원'
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
const R30 = statsRange(TODAY, '30d')
const SHA = '0'.repeat(64)
const HELLO = { helperVersion: MIN_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const LOAD = '이 기간 불러오기'
const PLAIN: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const JUSA: RxGroup = { id: 'g1', name: '가짜 주사', codes: ['B200'], sortOrder: 1 }
const EMPTY_GROUP: RxGroup = { id: 'g9', name: '가짜 빈 묶음', codes: [], sortOrder: 0 }
const BIT_VIEW = { state: 'ready' as const, profile: defaultProfile(), saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
const UIS_VIEW = { ...BIT_VIEW, profile: { ...defaultProfile(), emr: 'uisarang' as const } }

// InjWeekSection 글(그 부품 시험과 같은 문장)
const TITLE = '주차별 치료 현황'
const EMPTY_CLINIC = '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.'
const EMPTY_ADMIN = '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.'
const NO_GROUP_TITLE = '처방 묶음이 없어요'

function day(ymd: string, patients = 10): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients: 2, returning: patients - 2, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 2, within7: 1, within14: 1 },
  }
}
function numbers(period: string): ClinicReportNumbers {
  return {
    ok: true,
    period,
    totalVisits: 120,
    newPatients: 20,
    returnPatients: 100,
    totalAmount: 1000000,
    insurerAmount: 700000,
    noncoveredAmount: 300000,
    cashAmount: 100000,
    cardAmount: 200000,
    transferAmount: 0,
    treatments: { manual: 10, eswt: 5, carm: 3, sono: 2, cryo: 1 },
    laCodes: [],
    financeUnconfirmed: false,
    notes: [],
  }
}
const LOADED: StatsLoaded = {
  range: R30.load,
  covered: { from: R30.load.from, to: '2026-11-12' },
  quality: 'valid',
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  months: [],
  days: [day('2026-11-05', 77)],
  report: { daily: [numbers(TODAY)], monthly: [numbers('2026-11')] },
}
const SPLIT_VIEW: RxSplitView = {
  kind: 'split',
  split: { from: R30.current.from, to: R30.current.to, visits: 3, patients: 2, newPatients: 1, returning: 1, lines: [], invalidCodes: 0 },
  days: [],
  text: '',
  headline: '가짜 머리 글',
}
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }

// ── 가짜 장(InjWeekPage, InjWeekSection 시험 본뜸) ──
const cell = (n: number): InjCell => ({ days: n, fresh: 10 * n, freshInj: 8 * n, again: 50 * n, againInj: 30 * n, amount: 1_000_000 * n })
function spansOf(month: string, to: string): InjWeekSpan[] {
  const { from, to: last } = monthRange(month)
  const spans: InjWeekSpan[] = []
  for (let start = from; compareYmd(start, last) <= 0; ) {
    let end = start
    while (weekdayOf(end) !== 6 && compareYmd(end, last) < 0) end = addDays(end, 1)
    spans.push({ from: start, to: end, loaded: compareYmd(start, to) <= 0 })
    start = addDays(end, 1)
  }
  return spans
}
function fakeMonth(month: string): InjWeekMonth {
  const to = monthRange(month).to
  const weeks = spansOf(month, to)
  const doctor = { name: '김가짜 원장', weeks: weeks.map(() => cell(1)), total: cell(weeks.length) }
  return { month, from: `${month}-01`, to, last: to, weeks, doctors: [doctor], total: cell(weeks.length) }
}
const fakePage = (month: string): InjWeekPage => ({ month: fakeMonth(month), previous: null, fates: [], fees: null })
const INJ_MONTH = '2026-10'
// 가짜 Worker 주차별 묻기 답: 달 목록이 비면 기본 달(10월), 있으면 그 가운데 10월만
const injAnswer = (months: readonly string[]): InjWeekView => {
  const asked = months.length === 0 ? [INJ_MONTH] : months
  return { kind: 'ready', range: { from: R30.load.from, to: '2026-11-12' }, available: [INJ_MONTH], pages: asked.filter((m) => m === INJ_MONTH).map(fakePage) }
}

class FakePort implements PortLike {
  sent: Record<string, unknown>[] = []
  private messageFns: ((m: unknown) => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  onDisconnect = { addListener: () => undefined }
  postMessage(m: unknown) {
    this.sent.push(m as Record<string, unknown>)
    const { id, cmd, args } = m as { id?: unknown; cmd?: unknown; args?: { from: string; to: string } }
    if (cmd !== 'revenue.days' || args === undefined) return
    queueMicrotask(() => this.reply({ v: 1, id, type: 'result', data: { days: [], dayCodes: [] } }))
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
      if (message.type === 'load') reply({ type: 'loaded', streamId: message.streamId, view: LOADED })
      if (message.type === 'split') reply({ type: 'split-result', streamId: message.streamId, view: SPLIT_VIEW })
      if (message.type === 'board') reply({ type: 'board-result', streamId: message.streamId, totals: EMPTY_TOTALS })
      if (message.type === 'inj-week') reply({ type: 'inj-week-result', streamId: message.streamId, view: injAnswer(message.months) })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
  return { worker, sent }
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = []): Read => ({ rows, dropped: 0, latest: null, fromFile: false })

const draw = (viewing: Viewing | null = null) =>
  render(
    <ViewingProvider viewing={viewing}>
      <StatsScreen hospitalName={HOSPITAL} today={TODAY} />
    </ViewingProvider>,
  )
const pageText = () => document.body.textContent ?? ''
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const selectedTab = () => within(tabBar()).getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')!
const showTab = (name: string) => fireEvent.click(within(tabBar()).getAllByRole('tab').find((tab) => (tab.textContent ?? '').startsWith(`${name} `))!)
const boardPanel = () => screen.getAllByRole('tabpanel').find((panel) => panel.getAttribute('aria-labelledby') === selectedTab().id)!
const ready = () => waitFor(() => expect(boardPanel()).toBeTruthy())
const loadButton = () => within(screen.getByRole('region', { name: '불러오기' })).getByRole('button', { name: LOAD })
const tabName = (id: string) => BOARD_TABS.find((tab) => tab.id === id)!.name
// 종이 칸(InjWeekSection): 카드 밖이라 h2 제목의 section
const paperHeading = () => screen.queryByRole('heading', { name: TITLE, level: 2 })
const paperPart = () => paperHeading()?.closest('section') ?? null
const shownPart = async () => {
  await waitFor(() => expect(paperPart()).not.toBeNull())
  return paperPart()!
}
const papers = () => [...document.querySelectorAll('[data-print-inj]')]
const firstPreview = () => document.getElementById(`preview-${startReport({}).items[0]!}`)
const previewShown = () => waitFor(() => expect(firstPreview()).not.toBeNull())
// 다른 일이 끝나도록 몇 번 쉰다(그리지 않음 · 부르지 않음을 볼 때)
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

function sayHello(port: FakePort) {
  act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: HELLO }))
}
function finishStream(port: FakePort) {
  const request = port.last()
  expect(request.cmd).toBe('stats.rows')
  act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
}
/** 이 창에서 비트를 불러온다(도우미 준비 → [이 기간 불러오기] → 끝) */
async function loadHere(port: FakePort) {
  sayHello(port)
  await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
  fireEvent.click(loadButton())
  finishStream(port)
  await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요 · 오늘 \d\d:\d\d/))
}

beforeEach(() => {
  vi.mocked(listStatsRxGroups).mockResolvedValue([PLAIN])
  vi.mocked(saveStatsRxGroups).mockResolvedValue([PLAIN])
  vi.mocked(readDays).mockImplementation(async (range) => (range.from === R30.current.from ? read([day('2026-11-01'), day('2026-11-02')]) : read()))
  vi.mocked(readMonths).mockResolvedValue([] as never)
  vi.mocked(readCoverage).mockResolvedValue([{ from: '2026-09-01', to: '2026-11-12' }])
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
  revenueStore.loadDays.mockResolvedValue([])
  revenueStore.codeTotals.mockResolvedValue([])
  revenueStore.monthCodes.mockResolvedValue([])
  revenueStore.saveRange.mockResolvedValue(undefined)
  vi.mocked(saveInjWeeks).mockResolvedValue({ saved: 0 })
  vi.mocked(readInjWeeks).mockResolvedValue([])
  vi.mocked(readInjGroupChoice).mockResolvedValue(null)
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
  fakeWorker()
})

afterEach(() => {
  clinicOverride.view = null
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('AC-10043.1 보고 탭에만 종이', () => {
  it('AC-10043.1: 보고 탭이면 보고 칸(ReportPane) 아래에 주차별 치료 현황 칸을 그리고, 다른 탭에서는 그리지 않는다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    await waitFor(() => expect(listStatsRxGroups).toHaveBeenCalled())
    await settle()
    expect(paperHeading()).toBeNull()
    showTab('보고')
    const part = await shownPart()
    await previewShown()
    // 보고 칸(미리 보기) 다음 자리
    expect(firstPreview()!.compareDocumentPosition(part) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(boardPanel().contains(part)).toBe(true)
    showTab(tabName('summary'))
    await waitFor(() => expect(selectedTab().textContent).toContain(tabName('summary')))
    expect(paperHeading()).toBeNull()
    showTab(tabName('rx'))
    await waitFor(() => expect(selectedTab().textContent).toContain(tabName('rx')))
    expect(paperHeading()).toBeNull()
  })

  it('AC-10043.1: 의사랑 의원이면 보고 탭에도 칸이 없고 저장본을 읽지 않는다', async () => {
    clinicOverride.view = UIS_VIEW
    draw()
    await ready()
    showTab('보고')
    await previewShown()
    await settle()
    expect(paperHeading()).toBeNull()
    expect(readInjWeeks).not.toHaveBeenCalled()
  })
})

describe('AC-10043.2 저장본 입력(이 창에서 안 불러옴)', () => {
  it('AC-10043.2: 저장본은 보고 탭을 열 때만 읽고(병원 정보를 다 읽었을 때), 그 병원이면 who=clinic 글 · 치료 묶음 칸 없음이다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    await settle()
    expect(readInjWeeks).not.toHaveBeenCalled()
    showTab('보고')
    const part = await shownPart()
    await waitFor(() => expect(part.textContent).toContain(EMPTY_CLINIC))
    expect(part.textContent).not.toContain(EMPTY_ADMIN)
    expect(within(part).queryByRole('combobox', { name: '치료 묶음' })).toBeNull()
    expect(readInjWeeks).toHaveBeenCalledTimes(1)
    expect(readInjGroupChoice).toHaveBeenCalled()
  })

  it('AC-10043.2: 병원 정보를 아직 못 읽었으면(ready 아님) 저장본을 읽지 않아 칸이 없다', async () => {
    draw()
    await ready()
    showTab('보고')
    await previewShown()
    await settle()
    expect(readInjWeeks).not.toHaveBeenCalled()
    expect(paperHeading()).toBeNull()
  })

  it('AC-10043.2: 관리자 보기면 who=admin(관리자 글 + 치료 묶음 칸)이고, 처음 묶음은 고른 묶음(readInjGroupChoice)이다. 쓰기는 없다', async () => {
    clinicOverride.view = BIT_VIEW
    silentChrome()
    vi.mocked(listStatsRxGroups).mockResolvedValue([PLAIN, JUSA])
    // 고른 묶음이 없으면 이름에 '주사'가 든 묶음이 처음이다 — 고른 묶음(g0)이 그것을 이기는지 본다
    vi.mocked(readInjGroupChoice).mockResolvedValue(PLAIN.id)
    draw(VIEWING)
    await ready()
    showTab('보고')
    const part = await shownPart()
    await waitFor(() => expect(part.textContent).toContain(EMPTY_ADMIN))
    const select = within(part).getByRole('combobox', { name: '치료 묶음' }) as HTMLSelectElement
    expect([...select.options].map((option) => option.textContent)).toEqual([PLAIN.name, JUSA.name])
    expect(select.selectedOptions[0]?.textContent).toBe(PLAIN.name)
    expect(saveInjWeeks).not.toHaveBeenCalled()
    expect(saveInjGroupChoice).not.toHaveBeenCalled()
  })

  it('AC-10043.2: 저장본 줄이 있으면 그 줄로 종이를 그리고(머리는 저장 시각 · 병원 이름) 저장본 묻기는 Worker로 가지 않는다', async () => {
    clinicOverride.view = BIT_VIEW
    const { sent } = fakeWorker()
    const row: InjWeekSaved = { month: INJ_MONTH, grp: groupKey(PLAIN.codes), group: PLAIN.name, savedAt: '2026-11-12T23:52:00Z', page: fakePage(INJ_MONTH) }
    vi.mocked(readInjWeeks).mockResolvedValue([row])
    draw()
    await ready()
    showTab('보고')
    await shownPart()
    await waitFor(() => expect(papers().length).toBeGreaterThan(0))
    const head = papers()[0]!.textContent ?? ''
    expect(head).toContain('2026-11-13 08:52 저장')
    expect(head).toContain(HOSPITAL)
    expect(head).not.toContain('불러옴')
    expect(sent.some((message) => message.type === 'inj-week')).toBe(false)
  })

  it('AC-10043.2: 저장본 읽기 실패면 그 오류 카드이고 [다시 읽기]가 없다', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readInjWeeks).mockRejectedValue({ code: 'E-STATS-READ-FAILED' })
    draw()
    await ready()
    showTab('보고')
    const part = await shownPart()
    await waitFor(() => expect(part.textContent).toContain('오류 번호 E-STATS-READ-FAILED'))
    expect(within(part).queryByRole('button', { name: '다시 읽기' })).toBeNull()
  })

  it('AC-10043.2: 처방 묶음 읽기 실패면 E-STATS-GROUP-READ-FAILED + [다시 읽기](처방 묶음을 다시 읽음)이다', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(listStatsRxGroups).mockRejectedValueOnce(new Error('가짜 실패'))
    draw()
    await ready()
    showTab('보고')
    const part = await shownPart()
    await waitFor(() => expect(part.textContent).toContain('오류 번호 E-STATS-GROUP-READ-FAILED'))
    const calls = vi.mocked(listStatsRxGroups).mock.calls.length
    fireEvent.click(within(part).getByRole('button', { name: '다시 읽기' }))
    await waitFor(() => expect(vi.mocked(listStatsRxGroups).mock.calls.length).toBeGreaterThan(calls))
    // 다시 읽어 묶음이 오면 저장본(빈 줄) 상자다
    await waitFor(() => expect(paperPart()?.textContent).toContain(EMPTY_CLINIC))
    expect(paperPart()!.textContent).not.toContain('E-STATS-GROUP-READ-FAILED')
  })

  it('AC-10043.2: 처방 묶음 · 저장본 읽기가 둘 다 실패면 저장본 읽기 실패가 이긴다([다시 읽기] 없음)', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(listStatsRxGroups).mockRejectedValue(new Error('가짜 실패'))
    vi.mocked(readInjWeeks).mockRejectedValue({ code: 'E-STATS-READ-FAILED' })
    draw()
    await ready()
    showTab('보고')
    const part = await shownPart()
    await waitFor(() => expect(part.textContent).toContain('오류 번호 E-STATS-READ-FAILED'))
    expect(part.textContent).not.toContain('E-STATS-GROUP-READ-FAILED')
    expect(within(part).queryByRole('button', { name: '다시 읽기' })).toBeNull()
  })

  it('AC-10043.2: 저장본 · 처음 묶음 · 처방 묶음을 읽는 중이면 칸을 그리지 않는다', async () => {
    clinicOverride.view = BIT_VIEW
    let giveRows: (rows: InjWeekSaved[]) => void = () => undefined
    let giveChoice: (id: string | null) => void = () => undefined
    let giveGroups: (rows: RxGroup[]) => void = () => undefined
    vi.mocked(readInjWeeks).mockReturnValue(new Promise((resolve) => (giveRows = resolve)))
    vi.mocked(readInjGroupChoice).mockReturnValue(new Promise((resolve) => (giveChoice = resolve)))
    vi.mocked(listStatsRxGroups).mockReturnValue(new Promise((resolve) => (giveGroups = resolve)))
    draw()
    await ready()
    showTab('보고')
    await previewShown()
    await waitFor(() => expect(readInjWeeks).toHaveBeenCalled())
    await settle()
    expect(paperHeading()).toBeNull()
    await act(async () => giveRows([]))
    await settle()
    expect(paperHeading()).toBeNull()
    await waitFor(() => expect(readInjGroupChoice).toHaveBeenCalled())
    await act(async () => giveChoice(null))
    await settle()
    expect(paperHeading()).toBeNull()
    await act(async () => giveGroups([PLAIN]))
    const part = await shownPart()
    await waitFor(() => expect(part.textContent).toContain(EMPTY_CLINIC))
  })
})

describe('AC-10043.2 · AC-10043.4 살아 있는 입력(이 창에서 불러옴)', () => {
  it("AC-10043.2: 이 창에서 불러왔으면 Worker 묻기로 종이를 그리고 머리는 불러오기가 끝난 한국 날짜(todayInKorea) '불러옴'이다. 저장본은 읽지 않는다", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    // 불러오는 때: 한국 11월 14일 00:30(today prop은 11월 13일) — loadedOn은 화면 today가 아니라 불러오기가 끝난 한국 날짜다
    vi.setSystemTime(new Date('2026-11-13T15:30:00Z'))
    clinicOverride.view = BIT_VIEW
    const { sent } = fakeWorker()
    const port = fakeChrome()
    draw()
    await loadHere(port)
    // 불러온 뒤 날이 바뀌어도 종이 머리는 불러온 날이다(그릴 때 다시 세지 않는다)
    vi.setSystemTime(new Date('2026-11-15T03:00:00Z'))
    showTab('보고')
    await shownPart()
    await waitFor(() => expect(papers().length).toBeGreaterThan(0))
    const text = papers()
      .map((paper) => paper.textContent ?? '')
      .join(' ')
    expect(text).toContain('2026-11-14 불러옴')
    expect(text).not.toContain('2026-11-15 불러옴')
    expect(text).not.toContain(`${TODAY} 불러옴`)
    expect(text).not.toMatch(/\d\d:\d\d 저장/)
    expect(sent.some((message) => message.type === 'inj-week')).toBe(true)
    expect(readInjWeeks).not.toHaveBeenCalled()
  }, 30_000)

  it('AC-10043.2: 보고 탭에서 저장본 칸을 보다가 이 창에서 불러오면 살아 있는 종이로 바뀐다', async () => {
    clinicOverride.view = BIT_VIEW
    const port = fakeChrome()
    draw()
    sayHello(port)
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    showTab('보고')
    const part = await shownPart()
    await waitFor(() => expect(part.textContent).toContain(EMPTY_CLINIC))
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(papers().length).toBeGreaterThan(0))
    expect(paperPart()!.textContent).not.toContain(EMPTY_CLINIC)
    expect(papers()[0]!.textContent).toContain('불러옴')
  }, 30_000)

  it('AC-10043.4: 불러오면 묶음마다 stats_inj_weeks 저장은 지금처럼 돌고, 보고 탭에서 종이를 그려도 더 저장하지 않는다', async () => {
    const port = fakeChrome()
    draw()
    await loadHere(port)
    await waitFor(() => expect(saveInjWeeks).toHaveBeenCalled())
    await settle()
    const saves = vi.mocked(saveInjWeeks).mock.calls.length
    const rows = vi.mocked(saveInjWeeks).mock.calls[0]![0]
    expect(rows.map((row) => ({ month: row.month, grp: row.grp, group: row.page.group }))).toEqual([{ month: INJ_MONTH, grp: groupKey(PLAIN.codes), group: PLAIN.name }])
    showTab('보고')
    await shownPart()
    await waitFor(() => expect(papers().length).toBeGreaterThan(0))
    await settle()
    expect(vi.mocked(saveInjWeeks).mock.calls.length).toBe(saves)
  }, 30_000)
})

describe('AC-10043.3 [묶음 고치기]', () => {
  it('AC-10043.3: 처방이 든 묶음이 없을 때 종이 상자의 [묶음 고치기]를 누르면 진료·처방 탭으로 옮긴다', async () => {
    vi.mocked(listStatsRxGroups).mockResolvedValue([EMPTY_GROUP])
    const port = fakeChrome()
    draw()
    await loadHere(port)
    showTab('보고')
    const part = await shownPart()
    await waitFor(() => expect(part.textContent).toContain(NO_GROUP_TITLE))
    fireEvent.click(within(part).getByRole('button', { name: '묶음 고치기' }))
    await waitFor(() => expect(selectedTab().textContent).toContain(tabName('rx')))
    expect(paperHeading()).toBeNull()
  }, 30_000)
})
