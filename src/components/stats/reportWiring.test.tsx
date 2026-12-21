// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import type { BoardTotals } from '@/lib/analytics/board'
import { addDays, compareYmd, eachDay } from '@/lib/analytics/dates'
import { MIN_HELPER } from '@/lib/bridge/versions'
import { formatClinicReport } from '@/lib/clinicReport/reportText'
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
import { readCoverage, readDays, readMonths, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods } from '@/lib/storage/uisarang'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { InjWeekView } from '@/types/injWeek'
import type { DayPayload } from '@/types/payload'
import type { RxGroup } from '@/types/rxGroups'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { RxSplitView, StatsLoaded, StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { BOARD_TABS } from './board/registry'
import { startReport } from './board/report/templates'
import { savedReportNote } from './snapshot/viewTexts'
import { StatsScreen } from './StatsScreen'
import { stampOf } from './tabs/statsTabs'
import { groupKey } from './treatmentView'
import { UIS_WHY } from './uisarang/texts'
import { statsRange } from './view'

// 보고 탭 '원장님 보고 문장' 카드 되살리기 (spec stats-restore TASK-6, REQ-17703, design.md §4, 시안 docs/mockups/stats-restore ③).
// 12-05 개편 전(fafdaa36^ StatsScreen의 report 상태 · shownReport, StatsSections의 pickReport · ReportSection 자리)과 같은 입력 규칙으로
// 보고 칸(ReportPane) 아래 · 주차별 치료 현황 위에 ReportSection을 그리는지 화면 전체로 본다. 글 모양 · 단추 차례 셈은 ReportSection 시험 몫이고
// 여기서는 자리 · 제목(병원 호칭) · 이 창 불러오기 숫자 · 저장본 숫자 · 빈 자리 · 의사랑 · 지난 기간 · 고른 기간 보고 · [복사]만 본다.
// 가짜 Worker · 가짜 chrome.runtime · 가짜 저장은 injPaper 시험을 본떴다. 의원 · 처방 이름과 숫자는 모두 지어낸 값이다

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

const TODAY = '2026-11-13' // 금요일
const HOSPITAL = '가짜정형외과의원'
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
const R30 = statsRange(TODAY, '30d')
const SHA = '0'.repeat(64)
const HELLO = { helperVersion: MIN_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const LOAD = '이 기간 불러오기'
const PLAIN: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const BIT_VIEW = { state: 'ready' as const, profile: defaultProfile(), saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
const BOSS_VIEW = { ...BIT_VIEW, profile: { ...defaultProfile(), honorific: '대표원장님' as const } }
const UIS_VIEW = { ...BIT_VIEW, profile: { ...defaultProfile(), emr: 'uisarang' as const } }

// 카드 글(시안 ③ · ReportSection 글과 같은 문장)
const TITLE = '원장님 보고 문장'
const DESC = '비트 PC에서 불러온 숫자로 만든 보고 글'
const SAFE = '보고 문장은 숫자만 쓰고 환자 이름은 쓰지 않아요.'
const BIT_ONLY = '비트 PC에서 불러오면 보여요'
const PAST_REASON = '지난 기간을 볼 때는 불러와도 보고 문장이 바뀌지 않아요. 최근 기간을 골라 불러오면 보여요.'
const PAPER_TITLE = '주차별 치료 현황'
const BIT_PICKS = ['오늘 일일보고', '어제 일일보고', '이번 달 월말보고', '지난달 월말보고']

// 날마다 가짜 묶음 3건이 든 날 줄(묶음 줄 id = groupKey)
function day(ymd: string, patients = 10): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients: 2, returning: patients - 2, unknown: 0 },
    rx: [],
    groups: [{ id: groupKey(PLAIN.codes), patients: 3, newPatients: 1, returning: 2 }],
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
const INJ_EMPTY: InjWeekView = { kind: 'ready', range: { from: R30.load.from, to: '2026-11-12' }, available: [], pages: [] }
// 그 병원 비트 PC가 저장한 보고 숫자(all 열쇠 report 줄 하나): 자료 끝 날 11-12 → 보고 칸의 오늘은 11-13
const SAVED_AT = '2026-11-12T23:52:00Z'
const SAVED_REPORT = {
  key: 'all',
  part: 'report',
  asOf: '2026-11-12',
  span: { from: '2026-11-12', to: '2026-11-12', prevFrom: '2026-11-11', prevTo: '2026-11-11' },
  sig: 's0123456789abcdef',
  updatedAt: SAVED_AT,
  body: { v: 1, daily: [numbers('2026-11-12')], monthly: [numbers('2026-11'), numbers('2026-10')] },
} as unknown as SavedSnapshotRow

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
      if (message.type === 'inj-week') reply({ type: 'inj-week-result', streamId: message.streamId, view: INJ_EMPTY })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
  return { worker, sent }
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = []): Read => ({ rows, dropped: 0, latest: null, fromFile: false })
// 묻는 범위의 날마다 줄(어제까지)
const daysIn = (range: { from: string; to: string }) => {
  const to = compareYmd(range.to, addDays(TODAY, -1)) > 0 ? addDays(TODAY, -1) : range.to
  return compareYmd(range.from, to) > 0 ? [] : eachDay({ from: range.from, to }).map((ymd) => day(ymd))
}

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
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
// 보고 문장 카드(StatsCard: h2 제목의 section)
const reportCard = (title = TITLE) => screen.queryByRole('region', { name: title })
const shownCard = async (title = TITLE) => {
  await waitFor(() => expect(reportCard(title)).not.toBeNull())
  return reportCard(title)!
}
const pickGroup = (card: HTMLElement) => within(card).queryByRole('group', { name: '보고 고르기' })
const pickNames = (card: HTMLElement) => within(pickGroup(card)!).getAllByRole('button').map((button) => button.textContent)
const pressedName = (card: HTMLElement) => within(pickGroup(card)!).getAllByRole('button').find((button) => button.getAttribute('aria-pressed') === 'true')?.textContent
const paperHeading = () => screen.queryByRole('heading', { name: PAPER_TITLE, level: 2 })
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
/** 한 달 보기로 바꾸고 보는 달 고르기에서 그 달을 고른다(해는 '앞 해'로 넘긴다) */
function pickMonth(back: number, label: string) {
  press('한 달')
  fireEvent.click(screen.getByRole('button', { name: /^보는 달 고르기/ }))
  const dialog = screen.getByRole('dialog', { name: '보는 달 고르기' })
  for (let i = 0; i < back; i++) fireEvent.click(within(dialog).getByRole('button', { name: '앞 해' }))
  fireEvent.click(within(dialog).getByRole('button', { name: label }))
}

const clipboardOriginal = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
function fakeClipboard() {
  const writeText = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  return writeText
}

beforeEach(() => {
  vi.mocked(listStatsRxGroups).mockResolvedValue([PLAIN])
  vi.mocked(saveStatsRxGroups).mockResolvedValue([PLAIN])
  vi.mocked(readDays).mockImplementation(async (range) => read(daysIn(range)))
  vi.mocked(readMonths).mockResolvedValue([] as never)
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
  if (clipboardOriginal) Object.defineProperty(navigator, 'clipboard', clipboardOriginal)
  else Reflect.deleteProperty(navigator, 'clipboard')
})

describe('AC-17703.1 자리 · 제목 · 단추', () => {
  it('AC-17703.1: 보고 탭이면 보고 칸(미리 보기) 아래 · 주차별 치료 현황 위에 카드 `{호칭} 보고 문장`이 있고 설명 · 단추 넷 · 개인정보 줄이 있다. 다른 탭에는 없다', async () => {
    clinicOverride.view = BOSS_VIEW
    const port = fakeChrome()
    draw()
    await loadHere(port)
    expect(reportCard('대표원장님 보고 문장')).toBeNull()
    showTab('보고')
    const card = await shownCard('대표원장님 보고 문장')
    await previewShown()
    await waitFor(() => expect(paperHeading()).not.toBeNull())
    // 보고 칸(미리 보기) 다음 · 주차별 치료 현황 앞
    expect(firstPreview()!.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card.compareDocumentPosition(paperHeading()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(boardPanel().contains(card)).toBe(true)
    expect(within(card).getByRole('heading', { level: 2 }).textContent).toBe('대표원장님 보고 문장')
    expect(card.textContent).toContain(DESC)
    expect(pickNames(card)).toEqual(BIT_PICKS)
    expect(pressedName(card)).toBe('오늘 일일보고')
    expect(within(card).getByRole('button', { name: '복사' })).toBeTruthy()
    expect(card.textContent).toContain(SAFE)
    showTab(tabName('summary'))
    await waitFor(() => expect(selectedTab().textContent).toContain(tabName('summary')))
    expect(reportCard('대표원장님 보고 문장')).toBeNull()
  }, 30_000)
})

describe('AC-17703.2 보고 숫자: 이 창 불러오기 · 저장본 · 없음 · 지난 기간 · 의사랑', () => {
  it('AC-17703.2: 이 창에서 최근 기간을 불러오면 그 답의 보고 숫자 · 불러온 시각 · 오늘 진료 끝 여부로 글을 만든다', async () => {
    clinicOverride.view = BIT_VIEW
    const port = fakeChrome()
    draw()
    await loadHere(port)
    showTab('보고')
    const card = await shownCard()
    const expected = formatClinicReport({ mode: 'daily', numbers: numbers(TODAY), hospitalName: HOSPITAL }, TODAY)
    if (!('text' in expected)) throw new Error('가짜 숫자로 글을 만들지 못함')
    await waitFor(() => expect(card.textContent).toContain(expected.text.split('\n')[0]!))
    expect(card.textContent).toMatch(/11월 13일 금요일 · \d\d:\d\d까지 불러온 숫자예요\(오늘은 진료 중\)/)
    expect(card.textContent).not.toContain(BIT_ONLY)
    // 이번 달 월말보고도 같은 답의 숫자
    fireEvent.click(within(pickGroup(card)!).getByRole('button', { name: '이번 달 월말보고' }))
    expect(card.textContent).toContain('11월 1일 – 11월 13일 · 오늘까지 불러온 숫자예요')
  }, 30_000)

  it('AC-17703.2: 저장본으로 보는 PC(이 창에서 안 불러옴)는 저장본 보고 숫자로 그린다 — 오늘 일일보고 없음 · 처음 어제 일일보고 · 저장 안내 줄', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readSnapshots).mockResolvedValue([SAVED_REPORT])
    draw()
    await ready()
    showTab('보고')
    const card = await shownCard()
    await waitFor(() => expect(pickGroup(card)).not.toBeNull())
    expect(pickNames(card)).toEqual(['어제 일일보고', '이번 달 월말보고', '지난달 월말보고'])
    expect(pressedName(card)).toBe('어제 일일보고')
    expect(card.textContent).toContain('11월 12일 목요일')
    expect(card.textContent).toContain(savedReportNote(stampOf(SAVED_AT)))
  }, 30_000)

  it('AC-17703.2: 관리자 보는 중에도 그 병원 저장본 보고 숫자로 그린다', async () => {
    clinicOverride.view = BIT_VIEW
    silentChrome()
    vi.mocked(readSnapshots).mockResolvedValue([SAVED_REPORT])
    draw(VIEWING)
    await ready()
    showTab('보고')
    const card = await shownCard()
    await waitFor(() => expect(card.textContent).toContain(savedReportNote(stampOf(SAVED_AT))))
    const expected = formatClinicReport({ mode: 'daily', numbers: numbers('2026-11-12'), hospitalName: VIEWING.name }, '2026-11-13')
    if (!('text' in expected)) throw new Error('가짜 숫자로 글을 만들지 못함')
    expect(card.textContent).toContain(expected.text.split('\n')[0]!)
  }, 30_000)

  it('AC-17703.2: 불러온 숫자도 저장본 보고도 없으면 `비트 PC에서 불러오면 보여요` 자리다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    showTab('보고')
    const card = await shownCard()
    await waitFor(() => expect(readSnapshots).toHaveBeenCalled())
    await settle()
    // 옛 ReportSection 그대로: 고를 보고가 없으면 단추 줄 없이 빈 자리 상자 하나다
    expect(card.textContent).toContain(BIT_ONLY)
    expect(pickGroup(card)).toBeNull()
    expect(card.textContent).not.toContain(PAST_REASON)
  }, 30_000)

  it('AC-17703.2: 비트 PC에서 지난 기간을 보면(지난 기간 계획) 비트 보고 자리는 지난 기간 글이다', async () => {
    clinicOverride.view = BIT_VIEW
    const port = fakeChrome()
    draw()
    sayHello(port)
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    pickMonth(2, '2024년 6월')
    showTab('보고')
    const card = await shownCard()
    await waitFor(() => expect(pickGroup(card)).not.toBeNull())
    fireEvent.click(within(pickGroup(card)!).getByRole('button', { name: '오늘 일일보고' }))
    expect(card.textContent).toContain(PAST_REASON)
  }, 30_000)

  it('AC-17703.2: 의사랑 의원이면 비트 보고 자리가 옛 셀 수 없음 안내다', async () => {
    clinicOverride.view = UIS_VIEW
    draw()
    await ready()
    showTab('보고')
    const card = await shownCard()
    expect(card.textContent).toContain(UIS_WHY.report)
    expect(card.textContent).not.toContain(BIT_ONLY)
  }, 30_000)
})

describe('AC-17703.3 고른 기간 보고', () => {
  it('AC-17703.3: 한 달 보기(빠른 기간 아님)면 [고른 기간 보고]가 맨 앞이고 처음 눌려 있으며, 글은 저장된 숫자 · 처방 묶음 1위로 만든다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    pickMonth(0, '2026년 10월')
    showTab('보고')
    const card = await shownCard()
    await waitFor(() => expect(card.textContent).toContain('2026년 10월 1일 – 31일 · 저장된 숫자로 만든 글이에요'))
    expect(pickNames(card)).toEqual(['고른 기간 보고', ...BIT_PICKS])
    expect(pressedName(card)).toBe('고른 기간 보고')
    expect(card.textContent).toContain('2026년 10월 1일 – 31일 환자는 하루 평균 10명')
    expect(card.textContent).toContain('처방은 가짜 묶음 93건이 가장 많았습니다.')
  }, 30_000)

  it('AC-17703.3: 빠른 기간 ↔ 고른 기간으로 바뀌면 처음 눌린 단추도 다시 정한다(저장본 보고: 어제 일일보고 ↔ 고른 기간 보고)', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readSnapshots).mockResolvedValue([SAVED_REPORT])
    draw()
    await ready()
    showTab('보고')
    let card = await shownCard()
    await waitFor(() => expect(pickGroup(card)).not.toBeNull())
    expect(pickNames(card)).not.toContain('고른 기간 보고')
    expect(pressedName(card)).toBe('어제 일일보고')
    pickMonth(0, '2026년 10월')
    await waitFor(() => expect(pickNames(reportCard()!)).toContain('고른 기간 보고'))
    card = reportCard()!
    expect(pressedName(card)).toBe('고른 기간 보고')
    fireEvent.click(within(pickGroup(card)!).getByRole('button', { name: '지난달 월말보고' }))
    expect(pressedName(card)).toBe('지난달 월말보고')
    press('여러 날')
    await waitFor(() => expect(pickNames(reportCard()!)).not.toContain('고른 기간 보고'))
    expect(pressedName(reportCard()!)).toBe('어제 일일보고')
  }, 30_000)
})

describe('AC-17703.4 [복사]', () => {
  it('AC-17703.4: [복사]는 보이는 줄 수와 상관없이 글 전체를 복사하고, 글에는 숫자 · 병원 이름만 있다', async () => {
    clinicOverride.view = BIT_VIEW
    const writeText = fakeClipboard()
    const port = fakeChrome()
    draw()
    await loadHere(port)
    showTab('보고')
    const card = await shownCard()
    const expected = formatClinicReport({ mode: 'daily', numbers: numbers(TODAY), hospitalName: HOSPITAL }, TODAY)
    if (!('text' in expected)) throw new Error('가짜 숫자로 글을 만들지 못함')
    // 네 줄이 넘어 접혀 있어도(전체 보기) 복사는 글 전체다
    expect(expected.text.split('\n').length).toBeGreaterThan(4)
    await waitFor(() => expect(within(card).getByRole('button', { name: '전체 보기' })).toBeTruthy())
    fireEvent.click(within(card).getByRole('button', { name: '복사' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText).toHaveBeenCalledWith(expected.text)
    await waitFor(() => expect(card.textContent).toContain('복사했어요'))
  }, 30_000)
})
