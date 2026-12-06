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
import type { InjCell, InjWeekMonth, InjWeekPage, InjWeekSpan, InjWeekView } from '@/types/injWeek'
import type { DayPayload } from '@/types/payload'
import type { RxGroup } from '@/types/rxGroups'
import type { RxSplitView, StatsLoaded, StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { groupDomId } from './board/GroupBlock'
import { BOARD_TABS } from './board/registry'
import { StatsScreen } from './StatsScreen'
import { statsRange } from './view'

// 진료·처방 탭 처방 묶음 카드 화면 잇기 (spec stats-board TASK-53, REQ-10045 AC-10045.1 · AC-10045.3 · AC-10045.4 · AC-10045.5, design.md §29).
// 통계 화면 전체로 본다: 진료·처방 탭 첫 묶음 앞(lead.rx)의 카드 · 의사랑 · 보는 중 · 화면 묶음 훅으로 저장 · 보고 탭 종이 [묶음 고치기]에서 올 때 한 번만 초점.
// 가짜 Worker · 가짜 chrome.runtime · 가짜 저장은 injPaper.test · docSkipWiring.test를 본떴다. 카드 안 글 · 고치기 화면은 GroupEditCard 시험 몫이다.
// 의원 · 처방 이름과 숫자는 모두 지어낸 값이다. 진짜 Supabase · 비트에 붙지 않는다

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

const TODAY = '2026-11-13'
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

// 카드 글(GroupEditCard 시험과 같은 문장)
const CARD_TITLE = '처방 묶음'
const EDIT_TITLE = '처방 묶음 · 묶음 고치기'
const SAVED = '저장했어요. 바뀐 묶음 숫자는 [이 기간 불러오기]를 다시 누르면 나와요.'
// 종이(InjWeekSection) 글
const PAPER_TITLE = '주차별 치료 현황'
const NO_GROUP_TITLE = '처방 묶음이 없어요'

function day(ymd: string, patients = 10): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients: 2, returning: patients - 2, unknown: 0 },
    rx: [{ code: 'A100', name: '가짜 처방', type: '', patients: 7, newPatients: 1, returning: 6 }],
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

// ── 가짜 장(InjWeekPage, injPaper 시험 본뜸) ──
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
// 답을 바로 주는 가짜 Worker(불러오기 · 처방별 · board 합계 · 주차별 묻기)
function fakeWorker() {
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: StatsWorkerRequest) => {
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'load') reply({ type: 'loaded', streamId: message.streamId, view: LOADED })
      if (message.type === 'split') reply({ type: 'split-result', streamId: message.streamId, view: SPLIT_VIEW })
      if (message.type === 'board') reply({ type: 'board-result', streamId: message.streamId, totals: EMPTY_TOTALS })
      if (message.type === 'inj-week') reply({ type: 'inj-week-result', streamId: message.streamId, view: injAnswer(message.months) })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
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
const RX = tabName('rx')
const openRx = async () => {
  showTab(RX)
  await waitFor(() => expect(selectedTab().textContent).toContain(RX))
}
// 카드(GroupEditCard): 진료·처방 탭 안 h3 제목의 section
const cardHeading = () => screen.queryByRole('heading', { name: CARD_TITLE, level: 3 })
const shownCard = async () => {
  await waitFor(() => expect(cardHeading()).not.toBeNull())
  return cardHeading()!.closest('section')!
}
// 종이 칸(InjWeekSection): 카드 밖이라 h2 제목의 section
const paperPart = () => screen.queryByRole('heading', { name: PAPER_TITLE, level: 2 })?.closest('section') ?? null
const shownPaper = async () => {
  await waitFor(() => expect(paperPart()).not.toBeNull())
  return paperPart()!
}
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}
const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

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

// scrollIntoView(jsdom에 없음): 부른 요소와 값을 모은다
let scrolls: { el: Element; arg: unknown }[]

beforeEach(() => {
  scrolls = []
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    value: function (this: Element, arg?: unknown) {
      scrolls.push({ el: this, arg })
    },
    configurable: true,
    writable: true,
  })
  vi.mocked(listStatsRxGroups).mockResolvedValue([PLAIN, JUSA])
  vi.mocked(saveStatsRxGroups).mockImplementation(async (groups) => groups.map((group, i) => ({ ...group, id: group.id ?? `saved${i}` })))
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
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

describe('AC-10045.1 진료·처방 탭 첫 묶음 앞 카드', () => {
  it('AC-10045.1: 의사랑이 아니면 진료·처방 탭 위 칸 아래 · 첫 묶음 앞에 처방 묶음 카드(묶음 이름 줄)를 그리고, 다른 탭에는 없다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    await waitFor(() => expect(listStatsRxGroups).toHaveBeenCalled())
    await settle()
    expect(cardHeading()).toBeNull()
    await openRx()
    const card = await shownCard()
    expect(boardPanel().contains(card)).toBe(true)
    await waitFor(() => expect(card.textContent).toContain('가짜 묶음 · 가짜 주사'))
    expect(within(card).getByRole('button', { name: '묶음 고치기' })).toBeTruthy()
    // 위 칸 다음 · 첫 묶음(처방별) 제목 앞
    const summary = within(boardPanel()).getByRole('group', { name: new RegExp(`^${RX} 위 \\d칸$`) })
    expect(follows(summary, card)).toBe(true)
    const firstGroup = document.getElementById(groupDomId('x0'))!
    expect(follows(card, firstGroup)).toBe(true)
    showTab(tabName('summary'))
    await waitFor(() => expect(selectedTab().textContent).toContain(tabName('summary')))
    expect(cardHeading()).toBeNull()
  })

  it('AC-10045.1: 병원 정보를 아직 못 읽었을 때(의사랑인지 모름)도 비트처럼 카드가 있다', async () => {
    draw()
    await ready()
    await openRx()
    await shownCard()
  })

  it('AC-10045.1: 의사랑 의원은 진료·처방 탭에 처방 묶음 카드를 그리지 않는다', async () => {
    clinicOverride.view = UIS_VIEW
    draw()
    await ready()
    await openRx()
    await settle()
    expect(cardHeading()).toBeNull()
  })

  it('AC-10045.1: 다른 의원을 보는 중이면 카드는 있고 [묶음 고치기]가 없다', async () => {
    clinicOverride.view = BIT_VIEW
    silentChrome()
    draw(VIEWING)
    await ready()
    await openRx()
    const card = await shownCard()
    await waitFor(() => expect(card.textContent).toContain('가짜 묶음 · 가짜 주사'))
    expect(within(card).queryByRole('button', { name: '묶음 고치기' })).toBeNull()
  })
})

describe('AC-10045.3 · AC-10045.4 화면 묶음 훅으로 고치기 · 저장', () => {
  it('AC-10045.3·AC-10045.4: [묶음 고치기] → 불러온 기간 건수로 고치기가 열리고, [저장]은 화면 묶음 훅으로 저장한 뒤 닫고 초록 글을 둔다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    await openRx()
    const card = await shownCard()
    const edit = within(card).getByRole('button', { name: '묶음 고치기' })
    await waitFor(() => expect(edit.getAttribute('aria-disabled')).toBeNull())
    fireEvent.click(edit)
    await waitFor(() => expect(screen.getByRole('heading', { name: EDIT_TITLE, level: 3 })).toBeTruthy())
    const fields = screen.getAllByRole('textbox', { name: '묶음 이름' }) as HTMLInputElement[]
    expect(fields.map((field) => field.value)).toEqual([PLAIN.name, JUSA.name])
    // 불러온 기간(data.input) 건수: 11-01 · 11-02 각 7건
    expect(within(fields[0]!.closest('li')!).getByText('최근 30일 14건')).toBeTruthy()
    fireEvent.change(fields[0]!, { target: { value: '바꾼 묶음' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(() => expect(saveStatsRxGroups).toHaveBeenCalledTimes(1))
    expect(vi.mocked(saveStatsRxGroups).mock.calls[0]![0].map((group) => group.name)).toEqual(['바꾼 묶음', JUSA.name])
    const note = await screen.findByText(SAVED)
    expect(note.getAttribute('role')).toBe('status')
    expect(screen.queryByRole('heading', { name: EDIT_TITLE, level: 3 })).toBeNull()
    await waitFor(() => expect(cardHeading()!.closest('section')!.textContent).toContain('바꾼 묶음 · 가짜 주사'))
  })
})

describe('AC-10045.5 종이에서 올 때만 초점', () => {
  it('AC-10045.5: 보고 탭 종이 [묶음 고치기] → 진료·처방 탭 카드 제목에 초점 + 그 자리로 옮김(고치기는 안 엶). 다른 탭에 갔다가 진료·처방 탭을 누르면 초점을 옮기지 않는다', async () => {
    vi.mocked(listStatsRxGroups).mockResolvedValue([EMPTY_GROUP])
    const port = fakeChrome()
    draw()
    await loadHere(port)
    showTab('보고')
    const paper = await shownPaper()
    await waitFor(() => expect(paper.textContent).toContain(NO_GROUP_TITLE))
    fireEvent.click(within(paper).getByRole('button', { name: '묶음 고치기' }))
    await waitFor(() => expect(selectedTab().textContent).toContain(RX))
    await shownCard()
    await waitFor(() => expect(document.activeElement).toBe(cardHeading()))
    expect(cardHeading()!.tabIndex).toBe(-1)
    expect(scrolls.filter((call) => call.el === cardHeading())).toEqual([{ el: cardHeading(), arg: { block: 'start' } }])
    expect(screen.queryAllByRole('textbox', { name: '묶음 이름' })).toHaveLength(0)
    expect(screen.queryByRole('heading', { name: EDIT_TITLE, level: 3 })).toBeNull()

    // 한 번 쓰는 표시: 다른 탭 → 진료·처방 탭을 다시 누르면 새로 그린 카드 제목에 초점이 가지 않는다
    showTab(tabName('summary'))
    await waitFor(() => expect(selectedTab().textContent).toContain(tabName('summary')))
    expect(cardHeading()).toBeNull()
    await openRx()
    await shownCard()
    await settle()
    expect(document.activeElement).not.toBe(cardHeading())
    expect(scrolls.filter((call) => call.el === cardHeading())).toEqual([])
  }, 30_000)

  it('AC-10045.5: 진료·처방 탭을 그냥 누르면 카드 제목에 초점을 두지 않고 스크롤도 옮기지 않는다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    await openRx()
    await shownCard()
    await settle()
    expect(document.activeElement).not.toBe(cardHeading())
    expect(scrolls.filter((call) => call.el === cardHeading())).toEqual([])
  })
})
