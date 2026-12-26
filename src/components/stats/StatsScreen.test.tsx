// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardTotals } from '@/lib/analytics/board'
import { addDays, eachDay } from '@/lib/analytics/dates'
import { MIN_HELPER } from '@/lib/bridge/versions'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians } from '@/lib/storage/boardTables'
import { listAllDay, listAppts, listCalendarCounts, listCalendarSlots, loadCalendarSettings } from '@/lib/storage/calendar'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { loadGoal, saveGoal } from '@/lib/storage/goals'
import { readInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { loadInventory } from '@/lib/storage/inventory'
import { tellSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import { readReportTemplates } from '@/lib/storage/reportTemplates'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { readSnapshotMarks, readSnapshots, saveSnapshots } from '@/lib/storage/snapshots'
import { readStayCodes, removeStayCode } from '@/lib/storage/stayCodes'
import { createStaffStore } from '@/lib/storage/staff'
import { readCoverage, readDays, readMonths, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods } from '@/lib/storage/uisarang'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { DayPayload } from '@/types/payload'
import type { RxGroup } from '@/types/rxGroups'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { MixRow, PatientMix, RxSplit, RxSplitView, StatsBoardRequest, StatsLoaded, StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { setExportSource } from './board/export/download'
import { cardDomId } from './board/GroupBlock'
import { boardPeriod, DEFAULT_PICK, monthPeriodKey } from './board/periods'
import { OPS_PREV_STAYS, OPS_SLICE, OPS_STAYS } from './board/fixtures/ops'
import { BOARD_TABS, DEEP_BIT_COUNT, DEEP_TAB, itemById, itemsOf, SUMMARY_CELLS } from './board/registry'
import { startReport } from './board/report/templates'
import { StatsScreen } from './StatsScreen'
import { statsRange } from './view'

// 통계 화면 = 새 탭 틀(spec stats-board TASK-21, REQ-10025, design.md §4). 가짜 Worker · 가짜 chrome.runtime · 가짜 저장으로 시험한다.
// 탭 · 카드 수는 registry(BOARD_TABS · itemsOf)에서 읽는다 — 숫자를 박지 않는다. 숫자 · 이름은 모두 지어낸 값이고 이 파일 안에서만 만든다.
// 진짜 Supabase · 비트에 붙지 않는다. 카드 하나하나의 숫자는 모델 · 모으기 시험이 보고, 여기서는 화면이 자료를 잇는 길을 본다

vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn(), readMonths: vi.fn(), readCoverage: vi.fn(), saveStats: vi.fn() }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(), addRxPick: vi.fn(), removeRxPick: vi.fn(), clearRxPicks: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn(), saveStatsRxGroups: vi.fn(), StatsRxGroupStoreError: class extends Error {} }))
vi.mock('@/workers/statsClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/workers/statsClient')>()), createStatsWorker: vi.fn() }))
const revenueStore = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), monthCodes: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => revenueStore) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
vi.mock('@/lib/storage/sunap', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/sunap')>()), loadSunapSettings: vi.fn(), listSunapDays: vi.fn() }))
vi.mock('@/lib/storage/calendar', () => ({ listCalendarCounts: vi.fn(), loadCalendarSettings: vi.fn(), listCalendarSlots: vi.fn(), listAllDay: vi.fn(), listAppts: vi.fn() }))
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
// 102 환자가 머문 시간 고른 코드(new-stay): 기본은 고른 코드 없음
vi.mock('@/lib/storage/stayCodes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/stayCodes')>()),
  readStayCodes: vi.fn(),
  addStayCode: vi.fn(),
  removeStayCode: vi.fn(),
}))
// 새 표 넷 · 직원 · 재고 저장소(useBoardSources가 읽는다). 기본은 빈 표 · 가운데값 없음
vi.mock('@/lib/storage/boardTables', () => ({ loadAdCosts: vi.fn(), loadDoctorGoals: vi.fn(), loadGroupGoals: vi.fn(), readPeerMedians: vi.fn() }))
vi.mock('@/lib/storage/staff', () => ({ createStaffStore: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))
// 받는 HTML 기간 함수(AC-10027.2): 화면이 건 함수를 시험이 받아 바로 부른다(받기 길 자체는 download 시험 몫)
vi.mock('./board/export/download', async (importOriginal) => ({ ...(await importOriginal<typeof import('./board/export/download')>()), setExportSource: vi.fn() }))
// 병원 정보 훅은 진짜를 돌리고(가짜 Supabase라 읽기 실패 = 비트 그대로), 시험이 clinicOverride.view를 주면 그 값이다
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
const R30 = statsRange(TODAY, '30d')
const SHA = '0'.repeat(64)
const HELLO = { helperVersion: MIN_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const LOAD = '이 기간 불러오기'
const SAVED_GROUP: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const PERIOD = boardPeriod(DEFAULT_PICK, { today: TODAY, savedAt: null })
const BIT_VIEW = { state: 'ready' as const, profile: defaultProfile(), saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
const UIS_VIEW = { ...BIT_VIEW, profile: { ...defaultProfile(), emr: 'uisarang' as const } }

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
  split: { from: R30.current.from, to: R30.current.to, visits: 3, patients: 2, newPatients: 1, returning: 1, lines: [{ code: 'R01', label: '가짜처방', newPatients: 1, returning: 1, total: 2 }], invalidCodes: 0 },
  days: [],
  text: '',
  headline: '가짜 머리 글',
}
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }

class FakePort implements PortLike {
  sent: Record<string, unknown>[] = []
  private messageFns: ((m: unknown) => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  onDisconnect = { addListener: () => undefined }
  postMessage(m: unknown) {
    this.sent.push(m as Record<string, unknown>)
    const { id, cmd, args } = m as { id?: unknown; cmd?: unknown; args?: { from: string; to: string } }
    if (cmd !== 'revenue.days' || args === undefined) return
    // 매출 빈 날 읽기: 쉬는 날 없이 빈 답(이 시험은 매출 숫자를 보지 않는다)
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
// 답을 바로 주는 가짜 Worker(불러오기 · 처방별 · board 합계). 세 칸 묻기는 답하지 않는다(이 시험은 비트 칸 숫자를 보지 않는다).
// board 답은 기본 빈 합계, o.board = null이면 '못 셈'(불러온 범위 밖, AC-10027.3)
function fakeWorker(o: { board?: BoardTotals | null; view?: (asked: { from: string; to: string; keep?: boolean }) => StatsLoaded } = {}) {
  const sent: StatsWorkerRequest[] = []
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: StatsWorkerRequest) => {
      sent.push(message)
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'load') reply({ type: 'loaded', streamId: message.streamId, view: o.view === undefined ? LOADED : o.view(message) })
      if (message.type === 'split') reply({ type: 'split-result', streamId: message.streamId, view: SPLIT_VIEW })
      if (message.type === 'board') reply({ type: 'board-result', streamId: message.streamId, totals: o.board === undefined ? EMPTY_TOTALS : o.board })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
  return { worker, sent }
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = []): Read => ({ rows, dropped: 0, latest: null, fromFile: false })

const draw = () => render(<StatsScreen hospitalName={HOSPITAL} today={TODAY} />)
const pageText = () => document.body.textContent ?? ''
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const tabNames = () => within(tabBar()).getAllByRole('tab').map((tab) => (tab.textContent ?? '').replace(/\s+/g, ' ').trim())
const selectedTab = () => within(tabBar()).getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')!
const tabOf = (name: string) => within(tabBar()).getAllByRole('tab').find((tab) => (tab.textContent ?? '').startsWith(`${name} `))!
const showTab = (name: string) => fireEvent.click(tabOf(name))
const periodSelect = () => screen.getByRole('combobox', { name: '보는 기간' }) as HTMLSelectElement
const loadButton = () => within(screen.getByRole('region', { name: '불러오기' })).getByRole('button', { name: LOAD })
// 탭 틀 패널(카드 안에도 탭 패널이 있어 고른 탭이 가리키는 것만)
const boardPanel = () => screen.getAllByRole('tabpanel').find((panel) => panel.getAttribute('aria-labelledby') === selectedTab().id)!
const ready = () => waitFor(() => expect(boardPanel()).toBeTruthy())

function sayHello(port: FakePort) {
  act(() => port.reply({ v: 1, id: port.last().id, type: 'result', data: HELLO }))
}
function finishStream(port: FakePort) {
  const request = port.last()
  expect(request.cmd).toBe('stats.rows')
  act(() => port.reply({ v: 1, id: request.id, type: 'end', count: 0, bytes: 0, sha256: SHA }))
}

beforeEach(() => {
  vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP])
  vi.mocked(saveStatsRxGroups).mockResolvedValue([SAVED_GROUP])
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
  vi.mocked(readStayCodes).mockResolvedValue([])
  vi.mocked(removeStayCode).mockResolvedValue(undefined)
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
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('AC-10025.1 통계 화면 = 새 탭 틀', () => {
  it('AC-10025.1·AC-17113.1·AC-17113.3: 제목 · 보는 기간 고르기(처음 최근 30일) · 탭 줄(일곱 탭 + 깊이 보기 + 보고)이고 탭별 카드 수는 registry에서 읽는다', async () => {
    draw()
    expect(screen.getByRole('heading', { name: '통계', level: 1 })).toBeTruthy()
    await ready()
    await waitFor(() => {
      const title = screen.getByRole('heading', { level: 1 })
      expect(title.previousElementSibling?.textContent).toBe('통계　·　최근 30일')
      const visible = title.cloneNode(true) as HTMLElement
      visible.querySelector('.sr-only')?.remove() // CountUp의 읽기용 끝값은 한 번 더 세지 않는다.
      expect(visible.textContent).toBe('내원은 총 20건이에요.')
    })
    expect(periodSelect().value).toBe('q30d')
    const report = startReport({}).items.length
    expect(tabNames()).toEqual([...BOARD_TABS.map((tab) => `${tab.name} ${itemsOf(tab.id).length}`), `${DEEP_TAB.name} ${DEEP_BIT_COUNT}`, `보고 ${report}`])
    expect(selectedTab().textContent).toContain(BOARD_TABS[0]!.name)
    // 지금 탭 틀(옛 '통계 나눠 보기' 탭 줄 · 기간 카드)은 없다
    expect(screen.queryByRole('tablist', { name: '통계 나눠 보기' })).toBeNull()
    expect(screen.queryByRole('region', { name: '보는 기간과 불러오기' })).toBeNull()
  })

  it('AC-10025.1: 탭마다 그 탭 registry 항목이 모두 카드(BoardCard, 항목 자리 board-card-{항목})로 그려지고 준비 중 카드가 없다', async () => {
    draw()
    await ready()
    for (const tab of BOARD_TABS) {
      showTab(tab.name)
      await waitFor(() => expect(selectedTab().textContent).toContain(tab.name))
      const missing = itemsOf(tab.id).filter((item) => document.getElementById(cardDomId(item.id)) === null)
      expect({ tab: tab.id, missing: missing.map((item) => item.id) }).toEqual({ tab: tab.id, missing: [] })
      for (const item of itemsOf(tab.id)) expect(document.getElementById(`stats-${item.id}`)?.getAttribute('data-id')).toBe(item.id)
    }
    expect(pageText()).not.toContain('준비 중')
  }, 60_000)

  it('AC-10025.4: 위 4칸 한 칸을 누르면 그 카드가 든 탭으로 가고 그 카드 자리로 간다', async () => {
    const scrolled: Element[] = []
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled.push(this)
    }
    draw()
    await ready()
    const cell = SUMMARY_CELLS.summary[0]!
    const target = itemById(cell.item)!
    const summaryName = BOARD_TABS.find((tab) => tab.id === 'summary')!.name
    fireEvent.click(within(screen.getByRole('group', { name: `${summaryName} 위 4칸` })).getAllByRole('button')[0]!)
    const targetName = BOARD_TABS.find((tab) => tab.id === target.tab)!.name
    await waitFor(() => expect(selectedTab().textContent).toContain(targetName))
    await waitFor(() => expect(scrolled.map((el) => el.id)).toContain(cardDomId(target.id)))
  })

  it('AC-10025.1: 보고 탭은 보고 고르기 · 미리 보기이고 미리 보기 카드는 preview-{항목}이다', async () => {
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(selectedTab().textContent).toContain('보고'))
    const first = startReport({}).items[0]!
    await waitFor(() => expect(document.getElementById(`preview-${first}`)).not.toBeNull())
    expect(document.getElementById(`stats-${first}`)).toBeNull()
  })
})

describe('AC-10003.3 · AC-10007.4 이 기기에서 불러오기', () => {
  it('AC-10003.3·AC-10007.4·AC-10027.3: 불러오면 기간 줄 칩이 "이 창에 불러왔어요 · 오늘 HH:MM"이고 Worker board에 보는 기간 · 견줄 기간 · 오늘 · 예약 여섯 칸을 묻는다', async () => {
    const port = fakeChrome()
    const { sent } = fakeWorker()
    draw()
    sayHello(port)
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    expect(pageText()).not.toContain('이 창에 불러왔어요')
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요 · 오늘 \d\d:\d\d/))
    await waitFor(() => expect(sent.some((message) => message.type === 'board')).toBe(true))
    const ask = sent.find((message): message is StatsBoardRequest => message.type === 'board')!
    expect({ from: ask.from, to: ask.to, previous: ask.previous, today: ask.today, appts: ask.appts }).toEqual({
      from: PERIOD.range.from,
      to: PERIOD.range.to,
      previous: PERIOD.prev,
      today: TODAY,
      appts: [],
    })
    expect(listAppts).toHaveBeenCalledWith(expect.anything(), PERIOD.prev!.from, PERIOD.range.to)
    // 불러온 뒤에도 저장본 12달 board 줄(고른 열쇠 + all과 함께 오는 m01~m12)을 읽는다(AC-10027.3). 저장 · 저장 표시 읽기는 없다
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    expect(saveSnapshots).not.toHaveBeenCalled()
  }, 30_000)
})

// new-stay 102 환자가 머문 시간: 화면이 고른 코드를 한 번 읽어 Worker board 묻기에 싣고(읽기 전 · 실패면 빈 코드), 코드가 바뀌면 다시 묻는다
describe('AC-10905.5 · AC-10906.5 고른 코드 → Worker board 묻기', () => {
  const stayOf = (message: StatsBoardRequest) => message.stay
  const boards = (sent: StatsWorkerRequest[]) => sent.filter((message): message is StatsBoardRequest => message.type === 'board')
  async function loaded(sent: StatsWorkerRequest[]) {
    const port = fakeChrome()
    draw()
    sayHello(port)
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(boards(sent).length).toBeGreaterThan(0))
  }

  it('AC-10905.5: 읽은 고른 코드(볼 · 뺄)를 board 묻기 stay에 싣는다', async () => {
    vi.mocked(readStayCodes).mockResolvedValue([
      { kind: 'view', code: 'IJ201' },
      { kind: 'skip', code: 'PT101' },
    ])
    const { sent } = fakeWorker()
    await loaded(sent)
    await waitFor(() => expect(boards(sent).map(stayOf)).toContainEqual({ view: ['IJ201'], skip: ['PT101'] }))
    expect(readStayCodes).toHaveBeenCalledTimes(1)
  }, 30_000)

  it('AC-10905.5: 코드 읽기가 실패하면 숫자는 코드 없이 센다(stay 빈 코드)', async () => {
    vi.mocked(readStayCodes).mockRejectedValue(new Error('읽기 실패'))
    const { sent } = fakeWorker()
    await loaded(sent)
    await waitFor(() => expect(boards(sent).length).toBeGreaterThan(0))
    expect(boards(sent).every((message) => JSON.stringify(stayOf(message)) === JSON.stringify({ view: [], skip: [] }))).toBe(true)
  }, 30_000)

  it('AC-10905.5 · AC-10906.5: 운영·예약 102 카드 띠에 고른 코드가 보이고, 칩 ×로 지우면 저장 뒤 다시 읽어 새 코드로 다시 묻는다', async () => {
    vi.mocked(readStayCodes).mockResolvedValueOnce([{ kind: 'view', code: 'IJ201' }]).mockResolvedValue([])
    const totals: BoardTotals = {
      ...EMPTY_TOTALS,
      ops: { arrivals: OPS_SLICE.visits!, prevArrivals: null, appts: OPS_SLICE.appts!, prevAppts: null, stays: OPS_STAYS, prevStays: OPS_PREV_STAYS },
    }
    const { sent } = fakeWorker({ board: totals })
    await loaded(sent)
    await waitFor(() => expect(boards(sent).map(stayOf)).toContainEqual({ view: ['IJ201'], skip: [] }))
    showTab('운영·예약')
    const card = await waitFor(() => {
      const found = document.getElementById('stats-c102')
      expect(found).not.toBeNull()
      return found!
    })
    const chip = await waitFor(() => within(card).getByRole('button', { name: 'IJ201 볼 코드에서 지우기' }))
    const before = boards(sent).length
    fireEvent.click(chip)
    await waitFor(() => expect(removeStayCode).toHaveBeenCalledWith('IJ201'))
    await waitFor(() => expect(boards(sent).slice(before).map(stayOf)).toContainEqual({ view: [], skip: [] }))
    await waitFor(() => expect(within(card).getByText('고르지 않았어요 · 모든 내원을 봐요')).toBeTruthy())
  }, 30_000)
})

// 저장본(stats-board REQ-10006): 우리 병원 원장이 비트를 불러올 수 없는 곳(chrome 없음)에서 비트 의원 화면을 연다
describe('AC-10006.2 · AC-10003.3 · AC-10007.4 내 병원 저장본', () => {
  const SAVED_AT = '2026-11-12T23:52:00Z' // 한국 11월 13일 08:52
  const SIG = 's0123456789abcdef'
  const SPAN = { from: R30.current.from, to: '2026-11-12', prevFrom: R30.previous.from, prevTo: R30.previous.to }
  const mixRow = (label: string, people: number): MixRow => ({ label, people, visits: people * 2, share: people / 30, kind: 'row', previous: null })
  const MIX: PatientMix = { total: { people: 30, visits: 60 }, compared: false, age: [mixRow('가짜40대', 30)], insurance: [mixRow('가짜보험', 30)], city: [mixRow('가짜시', 30)], town: [mixRow('가짜동', 30)] }
  const SPLIT: RxSplit = { from: SPAN.from, to: SPAN.to, visits: 60, patients: 30, newPatients: 6, returning: 24, lines: [], invalidCodes: 0 }
  const rows = (checks = { noChart: 0, duplicate: 0, noFirst: 0 }): SavedSnapshotRow[] => [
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

  it("AC-10006.2: 저장본이 없으면 비트 칸 빈 자리 상자이고 글은 내 병원 글('의원 비트 PC가 웹앱을 처음 여는 날 저장돼요')이다", async () => {
    draw()
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    await waitFor(() => expect(pageText()).toContain('의원 비트 PC가 웹앱을 처음 여는 날 저장돼요.'))
    expect(pageText()).toContain('아직 저장된 비트 숫자가 없어요')
    expect(pageText()).not.toContain('그 병원 비트 PC')
    // 이 기기에서 불러올 수 없으면 불러오기 단추는 쓰지 않는다(저장 · 저장본 쓰기도 없다)
    expect(saveSnapshots).not.toHaveBeenCalled()
    expect(readSnapshotMarks).not.toHaveBeenCalled()
  })

  it('AC-10006.2·AC-10003.3: 저장본이 있으면 그것으로 그리고 기간 줄 칩이 "비트 PC 저장본 M/D HH:MM"이다. 확인할 기록 경고는 내 병원 글이다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue(rows({ noChart: 2, duplicate: 0, noFirst: 0 }))
    draw()
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본 11/13 08:52'))
    expect(pageText()).not.toContain('아직 저장된 비트 숫자가 없어요')
    expect(pageText()).toContain('의원 비트 자료에 확인할 기록이 있어요')
    expect(pageText()).not.toContain('그 병원 비트')
  })

  it("AC-10007.4: 보는 기간에서 '올해 누적'을 고르면 저장본 ytd 열쇠를 읽는다", async () => {
    draw()
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    fireEvent.change(periodSelect(), { target: { value: 'ytd' } })
    await waitFor(() => expect(readSnapshots).toHaveBeenLastCalledWith(['ytd', 'all']))
    expect(periodSelect().value).toBe('ytd')
  })

  // ── 비트 PC 저장본 돌아가기(AC-10027.3) ── 이 창에서 불러온 뒤에도 저장본 12달 board 줄을 읽고, Worker board 답이 null이면 저장본 합계 · 저장본 칩
  const SEP = '2026-09' // 이번 달 · 지난달이 아닌 저장된 달(오늘 11월 13일)
  const SEP_SPAN = { from: '2026-09-01', to: '2026-09-30', prevFrom: '2026-08-01', prevTo: '2026-08-31' }
  const board = (key: SavedSnapshotRow['key'], span: SavedSnapshotRow['span'], asOf = span.to): SavedSnapshotRow =>
    ({ key, part: 'board', asOf, span, sig: SIG, body: { v: 1, totals: EMPTY_TOTALS }, updatedAt: SAVED_AT }) as SavedSnapshotRow
  const loadHere = async (port: FakePort) => {
    sayHello(port)
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(readSnapshots).toHaveBeenCalled())
  }

  it("AC-10027.3·AC-10040.4: 비트 PC는 연결 확인 전에는 저장본을 읽지 않고, 도우미가 준비되면 불러오기 전에 한 번 읽으며, 불러온 뒤 그 줄로 기간 고르기 '저장본에 있는 달'이 채워진다", async () => {
    vi.mocked(readSnapshots).mockResolvedValue([board('m09', SEP_SPAN)])
    const port = fakeChrome()
    draw()
    expect(readSnapshots).not.toHaveBeenCalled() // 연결 확인 중(connecting)은 이 기기에서 불러올 수 있는지 아직 모른다
    sayHello(port)
    // 불러오기 전(이 기기에서 불러올 수 있음)에도 읽고, 모든 탭에 바로 쓴다(saved-first AC-12701.1)
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    await waitFor(() => expect(periodSelect().querySelector('optgroup[label="저장본에 있는 달"]')).not.toBeNull())
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(periodSelect().querySelector('optgroup[label="저장본에 있는 달"]')).not.toBeNull())
    const months = [...periodSelect().querySelectorAll('optgroup[label="저장본에 있는 달"] option')].map((option) => (option as HTMLOptionElement).value)
    expect(months).toEqual([monthPeriodKey(SEP)])
    // 불러온 뒤 다시 읽지 않고 이미 읽은 줄을 쓴다(AC-10040.3)
    expect(readSnapshots).toHaveBeenCalledTimes(1)
    // 이 기기 자료로 그리므로 칩은 이 창 칩이다(Worker 답이 있음)
    await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요 · 오늘 \d\d:\d\d/))
    expect(saveSnapshots).not.toHaveBeenCalled()
  }, 30_000)

  it('AC-10027.3: 불러왔어도 Worker board 답이 null이면(불러온 범위 밖) 그 기간 저장본 합계로 그리고 칩은 저장본 칩이다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue([...rows(), board('q30d', SPAN)])
    fakeWorker({ board: null })
    const port = fakeChrome()
    draw()
    await loadHere(port)
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본 11/13 08:52'))
    expect(pageText()).not.toContain('이 창에 불러왔어요')
    // 저장본 상자 · 확인 필요 경고(보는 중 · 다른 PC 화면 몫)는 비트 PC에 없다
    expect(pageText()).not.toContain('아직 저장된 비트 숫자가 없어요')
  }, 30_000)

  it('AC-10027.3: 불러온 범위 밖이고 저장본 합계도 없으면 저장본 칩 없이 이 창 칩이다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue(rows())
    fakeWorker({ board: null })
    const port = fakeChrome()
    draw()
    await loadHere(port)
    await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요 · 오늘 \d\d:\d\d/))
    expect(pageText()).not.toContain('비트 PC 저장본')
  }, 30_000)
})

// ── 기간 줄 [이 기간 불러오기](AC-10027.7) ── 저장본 칩 뒤 단추가 지금 불러오기 줄과 같은 일(지금 보는 기간)을 한다. 불러오기 줄은 그대로 남는다
describe('AC-10027.7 기간 줄 [이 기간 불러오기]', () => {
  const lineButtons = () => screen.queryAllByRole('button', { name: /^(이 기간 불러오기|불러오는 중…)$/ }).filter((button) => button.closest('section[aria-label="불러오기"]') === null)

  it('AC-10027.7: 비트 PC(도우미 준비)면 기간 줄에 단추가 있고 누르면 불러오며 그동안 `불러오는 중…`으로 막힌다. 불러오기 줄 단추도 남는다', async () => {
    const port = fakeChrome()
    draw()
    sayHello(port)
    await waitFor(() => expect(lineButtons()).toHaveLength(1))
    expect(lineButtons()[0]!.textContent).toBe(LOAD)
    expect(loadButton()).toBeTruthy()
    fireEvent.click(lineButtons()[0]!)
    await waitFor(() => expect(port.last().cmd).toBe('stats.rows'))
    expect(lineButtons()[0]!.textContent).toBe('불러오는 중…')
    expect(lineButtons()[0]!.getAttribute('aria-disabled')).toBe('true')
    const asked = port.sent.filter((message) => message.cmd === 'stats.rows').length
    fireEvent.click(lineButtons()[0]!)
    expect(port.sent.filter((message) => message.cmd === 'stats.rows')).toHaveLength(asked)
    finishStream(port)
    await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요 · 오늘 \d\d:\d\d/))
    await waitFor(() => expect(lineButtons()[0]!.textContent).toBe(LOAD))
  }, 30_000)

  it('AC-10027.7: 비트 PC가 아니면(도우미 없음) 기간 줄에 단추가 없다', async () => {
    draw()
    await ready()
    expect(lineButtons()).toEqual([])
  })
})

// ── 받는 HTML 기간(AC-10027.2) ── 화면이 setExportSource로 저장본 기간(최근 30일 · 저장된 달 · 올해 누적)의 BoardSources와 코드 이름을 건다
describe('AC-10027.2 [HTML로 받기] 기간', () => {
  const SAVED_AT = '2026-11-12T23:52:00Z'
  const SIG = 's0123456789abcdef'
  const row = (key: SavedSnapshotRow['key'], span: SavedSnapshotRow['span']): SavedSnapshotRow =>
    ({ key, part: 'board', asOf: span.to, span, sig: SIG, body: { v: 1, totals: EMPTY_TOTALS }, updatedAt: SAVED_AT }) as SavedSnapshotRow
  const exportFn = () => {
    const calls = vi.mocked(setExportSource).mock.calls
    const fn = calls[calls.length - 1]?.[0]
    if (typeof fn !== 'function') throw new Error('받는 HTML 기간 함수가 없다')
    return fn
  }

  it('AC-10027.2: 화면이 그려지면 기간 함수를 걸고, 부르면 보는 기간(q30d) · 저장된 달 · 올해 누적 BoardSources와 코드 이름을 준다. 내려가면 null로 푼다', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readSnapshots).mockResolvedValue([
      row('q30d', { from: R30.current.from, to: '2026-11-12', prevFrom: R30.previous.from, prevTo: R30.previous.to }),
      row('m08', { from: '2026-08-01', to: '2026-08-31', prevFrom: '2026-07-01', prevTo: '2026-07-31' }),
      row('m09', { from: '2026-09-01', to: '2026-09-30', prevFrom: '2026-08-01', prevTo: '2026-08-31' }),
      row('ytd', { from: '2026-01-01', to: '2026-10-31', prevFrom: '2025-01-01', prevTo: '2025-10-31' }),
    ])
    const view = draw()
    await ready()
    await waitFor(() => expect(setExportSource).toHaveBeenCalled())
    vi.mocked(readSnapshots).mockClear()
    const set = await exportFn()()
    const keys = set.periods.map((one) => one.period.key)
    expect(keys[0]).toBe('q30d')
    expect(keys).toEqual(expect.arrayContaining(['q30d', monthPeriodKey('2026-08'), monthPeriodKey('2026-09'), 'ytd']))
    expect(new Set(keys).size).toBe(keys.length)
    // 저장본 기간은 저장된 합계를 싣고, 보는 기간에만 맞는 비트 칸은 비운다(합계만, 환자 줄 없음)
    const september = set.periods.find((one) => one.period.key === monthPeriodKey('2026-09'))!
    expect(september.totals).toEqual(EMPTY_TOTALS)
    expect(september.period.range).toEqual({ from: '2026-09-01', to: '2026-09-30' })
    expect(september.bit).toBeNull()
    expect(set.codeNames).toEqual(expect.any(Object))
    // 누를 때 저장본(최근 30일 · 올해 누적 + 달마다 board 줄)을 읽는다
    expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'ytd'])
    view.unmount()
    const calls = vi.mocked(setExportSource).mock.calls
    expect(calls[calls.length - 1]![0]).toBeNull()
  }, 30_000)

  it('AC-10027.2: 저장본을 읽지 못해도 보는 기간 하나로 준다(E-STATS-READ-FAILED가 아니다)', async () => {
    vi.mocked(readSnapshots).mockRejectedValue(new Error('가짜 읽기 실패'))
    draw()
    await ready()
    await waitFor(() => expect(setExportSource).toHaveBeenCalled())
    const set = await exportFn()()
    expect(set.periods.map((one) => one.period.key)).toEqual(['q30d'])
  })
})

// ── 보고 탭 미리 보기 예약(AC-10027.9) ── 보는 기간과 다른 보고 기간을 Worker에 물을 때 그 기간 + 비교 기간 예약 여섯 칸을 함께 싣는다
describe('AC-10027.9 보고 미리 보기 board 요청의 예약', () => {
  it('AC-10027.9: 불러온 뒤 보고 탭을 열면 보고 기간 + 비교 기간 예약을 listAppts로 읽어 board 요청에 싣는다', async () => {
    const report = boardPeriod({ key: startReport({}).per === 'this' ? 'this' : 'last' }, { today: TODAY, savedAt: null })
    vi.mocked(listAppts).mockResolvedValue([
      { chart: '99999', day: report.range.from, staffId: 's1', kindId: 'k1', status: 'done', auto: false, origDay: null, gMoved: false, createdAt: '2026-08-01T00:00:00Z' } as never,
    ])
    const port = fakeChrome()
    const { sent } = fakeWorker()
    draw()
    sayHello(port)
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요/))
    showTab('보고')
    await waitFor(() => expect(sent.some((message) => message.type === 'board' && message.from === report.range.from)).toBe(true))
    expect(listAppts).toHaveBeenCalledWith(expect.anything(), report.prev!.from, report.range.to)
    const ask = sent.find((message): message is StatsBoardRequest => message.type === 'board' && message.from === report.range.from)!
    expect(ask.appts).toHaveLength(1)
    expect(Object.keys(ask.appts![0]!).sort()).toEqual(['chart', 'day', 'kind', 'made', 'staff', 'state'])
  }, 30_000)
})

// ── 보고 탭 다른 달(REQ-10028) ── 비트 PC가 아닌 곳(chrome 없음)에서 저장본 m 열쇠 board 줄이 있는 달을 고르면 그 달 board로 미리 보기를 그린다.
// 오늘 11월 13일 → 고르기 목록은 2026-09 … 2025-12. 9월만 저장(운영 칸 예약 합계 — 96 미리 잡는 날수 카드가 그 숫자로 머리 글을 만든다)
describe('AC-10028.3 · AC-10028.4 보고 탭 다른 달', () => {
  const SAVED_AT = '2026-11-12T23:52:00Z'
  const SEP_SPAN = { from: '2026-09-01', to: '2026-09-30', prevFrom: '2026-08-01', prevTo: '2026-08-31' }
  const SEP_TOTALS: BoardTotals = {
    ...EMPTY_TOTALS,
    ops: { arrivals: null, prevArrivals: null, appts: { visits: 40, booked: 8, noshow: 1, lost: null, lead: [0, 1, 7, 0, 0] }, prevAppts: null },
  }
  const sepRow = { key: 'm09', part: 'board', asOf: SEP_SPAN.to, span: SEP_SPAN, sig: 's0123456789abcdef', body: { v: 1, totals: SEP_TOTALS }, updatedAt: SAVED_AT } as SavedSnapshotRow
  const LEAD_TOP = '2–3일 전에 잡는 예약이 가장 많아요'

  beforeEach(() => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readSnapshots).mockResolvedValue([sepRow])
    vi.mocked(readReportTemplates).mockResolvedValue([{ tpl: 'monthly', items: ['c96'] }])
  })

  it('AC-10028.1·AC-10028.3: 고르기 칸은 저장본에 있는 달만 고를 수 있고, 고른 달의 미리 보기는 저장본 그 달 board로 그린다', async () => {
    draw()
    await waitFor(() => expect(readSnapshots).toHaveBeenCalled())
    showTab('보고')
    const select = await screen.findByRole('combobox', { name: '다른 달 고르기' })
    const options = () => [...(select as HTMLSelectElement).options]
    await waitFor(() => expect(options().find((option) => option.value === '2026-09')?.disabled).toBe(false))
    expect(options().map((option) => option.value)).toEqual(['', '2026-09', '2026-08', '2026-07', '2026-06', '2026-05', '2026-04', '2026-03', '2026-02', '2026-01', '2025-12'])
    expect(options().find((option) => option.value === '2026-08')!.textContent).toBe('2026년 8월 · 저장 안 됨')
    // 지난달(10월)은 저장본 board가 없어 그 숫자가 없다
    await waitFor(() => expect(document.getElementById('preview-c96')).not.toBeNull())
    expect(document.getElementById('preview-c96')!.textContent).not.toContain(LEAD_TOP)
    fireEvent.change(select, { target: { value: '2026-09' } })
    await waitFor(() => expect(document.getElementById('preview-c96')!.textContent).toContain(`${LEAD_TOP} (전체 예약의 87.5%)`))
    const paper = screen.getByRole('region', { name: '보고 미리 보기' })
    expect(paper.textContent).toContain('9/1–9/30 · 비교 8/1–8/31')
  })

  it('AC-10028.4: 고른 달이면 [PDF로 받기] 파일 이름은 {병원이름}_{틀이름}_{그 달}이다', async () => {
    vi.stubGlobal('print', vi.fn())
    draw()
    await waitFor(() => expect(readSnapshots).toHaveBeenCalled())
    showTab('보고')
    const select = await screen.findByRole('combobox', { name: '다른 달 고르기' })
    await waitFor(() => expect([...(select as HTMLSelectElement).options].find((option) => option.value === '2026-09')?.disabled).toBe(false))
    fireEvent.change(select, { target: { value: '2026-09' } })
    fireEvent.click(screen.getByRole('button', { name: 'PDF로 받기' }))
    expect(window.print).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(pageText()).toContain(`${HOSPITAL}_월말원장님보고_2026-09.pdf로 저장돼요`))
  })
})

// ── 비트 PC 불러오기 전 저장본(REQ-10040 · saved-first REQ-12701) ── 도우미가 준비된 비트 PC(이 창에서 아직 안 불러옴)도 저장본을 읽어 모든 탭에 쓴다.
// 오늘 11월 13일 → 지난달 10월, 다른 달 고르기 2026-09 … 2025-12. 8월 · 9월 · 10월 board 줄이 저장돼 있다. 숫자는 모두 지어낸 값이다
describe('AC-10040 비트 PC 불러오기 전 보고 탭 저장본', () => {
  const SAVED_AT = '2026-11-12T23:52:00Z' // 한국 11월 13일 08:52
  const SIG = 's0123456789abcdef'
  const AUG_SPAN = { from: '2026-08-01', to: '2026-08-31', prevFrom: '2026-07-01', prevTo: '2026-07-31' }
  const SEP_SPAN = { from: '2026-09-01', to: '2026-09-30', prevFrom: '2026-08-01', prevTo: '2026-08-31' }
  const OCT_SPAN = { from: '2026-10-01', to: '2026-10-31', prevFrom: '2026-09-01', prevTo: '2026-09-30' }
  const Q30_SPAN = { from: R30.current.from, to: '2026-11-12', prevFrom: R30.previous.from, prevTo: R30.previous.to }
  // 96 '예약을 며칠 전에 잡나요?' 카드가 머리 글을 만드는 예약 합계(그 기간 board)
  const withLead = (lead: [number, number, number, number, number]): BoardTotals => ({
    ...EMPTY_TOTALS,
    ops: { arrivals: null, prevArrivals: null, appts: { visits: 40, booked: 8, noshow: 1, lost: null, lead }, prevAppts: null },
  })
  // 8월 board: 36 '달마다 새로 온·돌아온·끊긴 환자'(12달 선)가 읽는 그 달 흐름만
  const AUG_TOTALS = {
    ...EMPTY_TOTALS,
    retention: { follow: {}, flow: { '2026-08': { active: 30, fresh: 5, back: 3, stay: 22, lost: 4, partial: false } }, cohort: {} },
  } as unknown as BoardTotals
  const boardRow = (key: SavedSnapshotRow['key'], span: SavedSnapshotRow['span'], totals: BoardTotals): SavedSnapshotRow =>
    ({ key, part: 'board', asOf: span.to, span, sig: SIG, body: { v: 1, totals }, updatedAt: SAVED_AT }) as SavedSnapshotRow
  const MONTH_ROWS = [boardRow('m08', AUG_SPAN, AUG_TOTALS), boardRow('m09', SEP_SPAN, withLead([0, 1, 7, 0, 0])), boardRow('m10', OCT_SPAN, withLead([0, 0, 0, 6, 2]))]
  const SEP_TOP = '2–3일 전에 잡는 예약이 가장 많아요 (전체 예약의 87.5%)'
  const OCT_TOP = '4–7일 전에 잡는 예약이 가장 많아요 (전체 예약의 75.0%)'
  const LEAD_ANY = '잡는 예약이 가장 많아요'
  const FLOW = '새로 오거나 돌아온 환자 8명' // 36 12달 선의 8월 점(새로 온 5 + 돌아온 3)
  // 최근 30일 열쇠 저장본(비트 칸 · 확인 필요 · 저장본 합계): 저장 시각 칩 · 확인 필요 경고 · 96 머리 글로 보인다
  const mixRow = (label: string, people: number): MixRow => ({ label, people, visits: people * 2, share: people / 30, kind: 'row', previous: null })
  const MIX: PatientMix = { total: { people: 30, visits: 60 }, compared: false, age: [mixRow('가짜40대', 30)], insurance: [mixRow('가짜보험', 30)], city: [mixRow('가짜시', 30)], town: [mixRow('가짜동', 30)] }
  const Q30_ROWS: SavedSnapshotRow[] = [
    {
      key: 'q30d',
      part: 'bit',
      asOf: Q30_SPAN.to,
      span: Q30_SPAN,
      sig: SIG,
      body: {
        v: 1,
        mix: { all: MIX, new: MIX },
        hours: { hours: [9], rows: [{ weekday: 1, openDays: 4, cells: [8] }], unknown: 0, peak: { weekday: 1, hour: 9, average: 2 } },
        doctors: { kind: 'single' },
        sunap: null,
        sunapDoctors: null,
        period: null,
        checks: { noChart: 2, duplicate: 0, noFirst: 0 },
      },
      updatedAt: SAVED_AT,
    },
    boardRow('q30d', Q30_SPAN, withLead([5, 0, 0, 0, 0])),
  ]
  const monthSelect = () => screen.findByRole('combobox', { name: '다른 달 고르기' }) as Promise<HTMLSelectElement>
  const optionOf = (select: HTMLSelectElement, month: string) => [...select.options].find((option) => option.value === month)!
  const savedGroup = () => periodSelect().querySelector('optgroup[label="저장본에 있는 달"]')
  // 도우미가 준비된 비트 PC(불러오기 전): 연결 ready까지 가서 저장본을 한 번 읽는다
  const openBitPc = async () => {
    const port = fakeChrome()
    draw()
    sayHello(port)
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all']))
    return port
  }

  beforeEach(() => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readSnapshots).mockResolvedValue(MONTH_ROWS)
    vi.mocked(readReportTemplates).mockResolvedValue([{ tpl: 'monthly', items: ['c36', 'c96'] }])
  })

  it('AC-10040.1·AC-10028.1: 불러오기 전에도 보고 탭 다른 달 고르기에서 저장된 달을 고를 수 있고, 지난달 · 고른 달 미리 보기와 여러 달 카드는 저장본으로 그린다', async () => {
    const port = await openBitPc()
    showTab('보고')
    const select = await monthSelect()
    await waitFor(() => expect(optionOf(select, '2026-09').disabled).toBe(false))
    expect(optionOf(select, '2026-09').textContent).toBe('2026년 9월')
    expect(optionOf(select, '2026-08').textContent).toBe('2026년 8월')
    expect(optionOf(select, '2026-08').disabled).toBe(false)
    expect(optionOf(select, '2026-07').textContent).toBe('2026년 7월 · 저장 안 됨')
    expect(optionOf(select, '2026-07').disabled).toBe(true)
    // 지난달(틀 기본 기간, 10월) 미리 보기 = 저장본 10월 합계 · 여러 달 카드(36 12달 선) = 저장본 12달
    await waitFor(() => expect(document.getElementById('preview-c96')!.textContent).toContain(OCT_TOP))
    await waitFor(() => expect(document.getElementById('preview-c36')!.textContent).toContain(FLOW))
    // 고른 달 미리 보기 = 저장본 그 달 합계
    fireEvent.change(select, { target: { value: '2026-09' } })
    await waitFor(() => expect(document.getElementById('preview-c96')!.textContent).toContain(SEP_TOP))
    expect(screen.getByRole('region', { name: '보고 미리 보기' }).textContent).toContain('9/1–9/30 · 비교 8/1–8/31')
    // 불러오기를 누르지 않았다. 화면 글자는 그대로다(저장본 상자 없음)
    expect(port.sent.some((message) => message.cmd === 'stats.rows')).toBe(false)
    expect(pageText()).not.toContain('아직 저장된 비트 숫자가 없어요')
  }, 30_000)

  it('AC-10040.1: 위 보는 기간도 지난달이면(보고 기간 = 보는 기간) 보고 지난달 미리 보기가 비지 않고 저장본 그 달 합계 · 12달로 그린다', async () => {
    await openBitPc()
    fireEvent.change(periodSelect(), { target: { value: 'last' } })
    await waitFor(() => expect(readSnapshots).toHaveBeenLastCalledWith(['m10', 'all']))
    showTab('보고')
    await waitFor(() => expect(document.getElementById('preview-c96')!.textContent).toContain(OCT_TOP))
    await waitFor(() => expect(document.getElementById('preview-c36')!.textContent).toContain(FLOW))
  }, 30_000)

  it('AC-12701.1 (AC-10040.2를 대신함): 불러오기를 누르지 않아도 모든 탭을 저장본으로 그린다 — 저장 시각 칩 · 확인 필요 경고 · 저장본에 있는 달 · 12달 그림(36) · 저장본 합계(96)', async () => {
    vi.mocked(readSnapshots).mockResolvedValue([...Q30_ROWS, ...MONTH_ROWS])
    const port = await openBitPc()
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본 11/13 08:52'))
    expect(pageText()).toContain('의원 비트 자료에 확인할 기록이 있어요')
    expect(savedGroup()).not.toBeNull()
    showTab(BOARD_TABS.find((tab) => tab.id === 'retention')!.name)
    await waitFor(() => expect(document.getElementById('stats-c36')!.textContent).toContain(FLOW))
    showTab(BOARD_TABS.find((tab) => tab.id === 'ops')!.name)
    await waitFor(() => expect(document.getElementById('stats-c96')!.textContent).toContain(LEAD_ANY))
    // 비트를 읽지도 저장하지도 않았고, 불러오기 단추는 남아 있다
    expect(port.sent.some((message) => message.cmd === 'stats.rows')).toBe(false)
    expect(saveSnapshots).not.toHaveBeenCalled()
    expect(loadButton()).toBeTruthy()
  }, 30_000)

  it('AC-12701.2: 고른 기간 저장본이 없으면 저장본 상자 · 칩 없이 지금 그대로이고 [이 기간 불러오기]가 남는다', async () => {
    await openBitPc()
    await waitFor(() => expect(savedGroup()).not.toBeNull()) // 저장본을 다 읽었다(달 줄만 있고 최근 30일 줄은 없음)
    expect(pageText()).not.toContain('비트 PC 저장본')
    expect(pageText()).not.toContain('아직 저장된 비트 숫자가 없어요')
    expect(pageText()).not.toContain('처음 여는 날 저장돼요')
    expect(loadButton()).toBeTruthy()
  }, 30_000)

  it('AC-12701.3: 저장본으로 그린 뒤 [이 기간 불러오기]를 누르면 이 창 자료로 바뀐다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue([...Q30_ROWS, ...MONTH_ROWS])
    const port = await openBitPc()
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본 11/13 08:52'))
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요 · 오늘 \d\d:\d\d/))
    expect(pageText()).not.toContain('비트 PC 저장본')
    expect(pageText()).not.toContain('확인할 기록이 있어요')
  }, 30_000)

  it('AC-12701.4: 저장본이 오래됐으면 날짜까지만 알리고, 이미 그 PC라 "웹앱을 열면 새로 저장돼요"는 쓰지 않는다', async () => {
    const old = Q30_ROWS.map((row) => ({ ...row, asOf: '2026-11-11', span: { ...row.span, to: '2026-11-11' } }) as SavedSnapshotRow)
    vi.mocked(readSnapshots).mockResolvedValue(old)
    await openBitPc()
    await waitFor(() => expect(pageText()).toContain('11월 11일까지 숫자'))
    expect(pageText()).not.toContain('웹앱을 열면 새로 저장돼요')
  }, 30_000)

  // 하루 100만 원씩 어제(11/12)까지 저장된 매출
  const salesRow = (date: string) => ({
    date, visits: 10, newPatients: 1, returnVisits: 9, total: 1_000_000, insurer: 700_000, noncovered: 0, copay: 300_000, otherTotal: 0, cash: 0, card: 300_000, transfer: 0,
    receivableIn: 0, unconfirmed: false, splitUnconfirmed: false, payUnconfirmed: false, dayCodes: true,
  })
  const savedSalesDays = () =>
    revenueStore.loadDays.mockImplementation(async (span: { from: string; to: string }) => eachDay(span).filter((day) => day <= '2026-11-12').map(salesRow))
  const savedRows = (key: SavedSnapshotRow['key'], span: SavedSnapshotRow['span']): SavedSnapshotRow[] => [
    { ...Q30_ROWS[0]!, key, asOf: span.to, span } as SavedSnapshotRow,
    boardRow(key, span, EMPTY_TOTALS),
  ]

  const savedPeriods = [
    ['ytd', 'ytd', { from: '2026-01-01', to: '2026-10-31', prevFrom: '2025-01-01', prevTo: '2025-10-31' }, '1/1–10/31', '3억 400만'], // 304일
    ['q12m', 'q12m', { from: '2025-12-01', to: '2026-10-31', prevFrom: '2024-12-01', prevTo: '2025-11-30' }, '12/1–10/31', '3억 3,500만'], // 335일
  ] as const

  describe.each(savedPeriods)('저장본 %s 머리말', (pick, key, span, text) => {
    async function openSaved(days: DayPayload[]) {
      vi.mocked(readDays).mockImplementation(async ({ from, to }) => read(days.filter(({ day }) => from <= day && day <= to)))
      vi.mocked(readSnapshots).mockResolvedValue(savedRows(key, span))
      await openBitPc()
      fireEvent.change(periodSelect(), { target: { value: pick } })
      await waitFor(() => expect(pageText()).toContain(text))
      return screen.getByRole('heading', { level: 1 })
    }

    it('AC-17113.2 기간 줄의 첫날과 지난달 말일은 세고 이번 달 내원은 뺀다', async () => {
      const heading = await openSaved([day(span.from, 7), day(span.to, 13), day('2026-11-01', 32)])
      expect(heading.querySelector('.sr-only')?.textContent).toBe('20')
    }, 30_000)

    it('AC-17113.3 이번 달에만 내원이 있으면 통계만 보인다', async () => {
      const heading = await openSaved([day('2026-11-01', 32)])
      expect(heading.textContent).toBe('통계')
    }, 30_000)
  })

  it.each(savedPeriods)('AC-12701.5: 저장본으로 그린 %s는 기간 글과 매출이 같은 날(지난달 말일)까지다', async (pick, key, span, text, total) => {
    savedSalesDays()
    vi.mocked(readSnapshots).mockResolvedValue(savedRows(key, span))
    await openBitPc()
    fireEvent.change(periodSelect(), { target: { value: pick } })
    await waitFor(() => expect(readSnapshots).toHaveBeenLastCalledWith([key, 'all']))
    await waitFor(() => expect(pageText()).toContain(text))
    await waitFor(() => expect(revenueStore.codeTotals).toHaveBeenLastCalledWith({ from: span.from, to: span.to }))
    showTab('매출')
    await waitFor(() => expect(document.getElementById('stats-c1')!.textContent).toContain(total))
  }, 30_000)

  it('AC-12702.3: 저장본으로 그리는 중 신호가 오면 날 숫자와 매출도 다시 읽고, 이 창에서 불러온 뒤에는 다시 읽지 않는다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue([...Q30_ROWS, ...MONTH_ROWS])
    const port = await openBitPc()
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본 11/13 08:52'))
    const counts = () => [vi.mocked(readSnapshots).mock.calls.length, vi.mocked(readCoverage).mock.calls.length, revenueStore.codeTotals.mock.calls.length] as const
    await waitFor(() => expect(Math.min(...counts())).toBeGreaterThan(0))
    const [snaps, days, sales] = counts()
    act(() => tellSnapshotsSaved())
    await waitFor(() => expect(counts()).toEqual([snaps + 1, days + 1, sales + 1]))
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요 · 오늘 \d\d:\d\d/))
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))))
    const loaded = counts()
    act(() => tellSnapshotsSaved())
    await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 50))))
    expect(counts().slice(1)).toEqual(loaded.slice(1))
  }, 30_000)

  it('AC-10040.3: [이 기간 불러오기]로 불러와도 저장본을 다시 읽지 않고 이미 읽은 줄로 기간 고르기 저장본에 있는 달을 채운다', async () => {
    const port = await openBitPc()
    await waitFor(() => expect(readSnapshots).toHaveBeenCalledTimes(1))
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요 · 오늘 \d\d:\d\d/))
    await waitFor(() => expect(savedGroup()).not.toBeNull())
    const months = [...periodSelect().querySelectorAll('optgroup[label="저장본에 있는 달"] option')].map((option) => (option as HTMLOptionElement).value)
    expect(months).toEqual([monthPeriodKey('2026-09'), monthPeriodKey('2026-08')])
    expect(readSnapshots).toHaveBeenCalledTimes(1)
  }, 30_000)

  it("AC-10040.3: 저장본 읽기가 실패하면 '다른 달'은 모두 저장 안 됨이고 다른 화면은 그대로다(저장본 상자 · 오류 없음)", async () => {
    vi.mocked(readSnapshots).mockRejectedValue(new Error('가짜 읽기 실패'))
    await openBitPc()
    showTab('보고')
    const select = await monthSelect()
    const months = [...select.options].filter((option) => option.value !== '')
    expect(months).toHaveLength(10)
    expect(months.every((option) => option.disabled && option.textContent!.endsWith(' · 저장 안 됨'))).toBe(true)
    expect(pageText()).not.toContain('저장된 비트 숫자를 읽지 못했어요')
    expect(pageText()).not.toContain('E-STATS-READ-FAILED')
    expect(savedGroup()).toBeNull()
  }, 30_000)
})

describe('AC-10025.3 의사랑 의원', () => {
  beforeEach(() => {
    clinicOverride.view = UIS_VIEW
  })

  it("AC-10025.3: 비트 칸 카드는 '의사랑 의원은 셀 수 없어요'이고, 의사랑 엑셀 칸은 환자 탭 첫 묶음 앞이다. 비트 불러오기 줄 · 저장본 읽기는 없다", async () => {
    draw()
    await ready()
    expect(screen.queryByRole('region', { name: '불러오기' })).toBeNull()
    showTab(BOARD_TABS.find((tab) => tab.id === 'patients')!.name)
    const lead = await screen.findByRole('region', { name: '의사랑 엑셀' })
    const panel = boardPanel()
    const firstGroup = panel.querySelector('section[aria-labelledby]')!
    expect(firstGroup).not.toBeNull()
    expect(lead.compareDocumentPosition(firstGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await waitFor(() => expect(panel.textContent).toContain('의사랑 의원은 셀 수 없어요'))
    expect(readSnapshots).not.toHaveBeenCalled()
  })
})

describe('placement — 의사랑 올리기 칸 · 통계 바탕 표시(소스 글)', () => {
  const source = readFileSync(join(__dirname, 'StatsScreen.tsx'), 'utf8')
  it('AC-10025.3·AC-11109.3: 통계 탭 칸은 합치기 칸(UisMergeBox, 저장되면 날 숫자 · 매출 다시 읽기)이고 옛 올리기 칸은 없으며, 맨 바깥 표시는 data-st-canvas 하나다', () => {
    expect(source).toMatch(/useUisMerge\(\{[\s\S]*?onSaved: \(\) => \{\s*data\.reread\(\)\s*revenue\.reread\(\)\s*\}/)
    expect(source).toContain('<UisMergeBox')
    expect(source).not.toContain('useUisUpload(')
    expect(source).not.toContain('<UisUpload')
    expect(source.match(/data-st-canvas/g)).toHaveLength(1)
  })
})

describe("AC-21510.1 첫 30일의 '시작한 분' 바로잡기", () => {
  const { from } = R30.load
  const again = (ymd: string, starts: number): DayPayload => ({
    ...day(ymd, 30),
    rx: [{ code: 'MT030', name: '가짜 도수', type: '', patients: 12, newPatients: 0, returning: 12 }],
    again: { ready: [true, true, true], rx: [{ code: 'MT030', starts, back: [1, 1, 1], more: [1, 1, 1] }] },
  })
  const startsSaved = () => vi.mocked(saveStats).mock.calls[0]![0].days.map(({ day: ymd, again: one }) => [ymd, one?.rx[0]?.starts ?? null])
  const start = async () => {
    const { sent } = fakeWorker({ view: (asked) => ({ ...LOADED, days: asked.from === from ? [again(from, 12), again('2026-11-05', 4)] : [again(from, 3)] }) })
    const port = fakeChrome()
    draw()
    sayHello(port)
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    fireEvent.click(loadButton())
    await waitFor(() => expect(port.last().cmd).toBe('stats.rows'))
    finishStream(port)
    await waitFor(() => expect(port.sent.filter(({ cmd }) => cmd === 'stats.rows')).toHaveLength(2))
    return { port, sent }
  }

  it('AC-21510.1 불러온 뒤 저장하기 전에 첫 30일의 앞뒤만 한 번 더 읽어 그 칸만 바꿔 저장하고, 화면에 남는 자료는 바꾸지 않는다', async () => {
    const { port, sent } = await start()
    expect(port.last().args).toEqual({ from: addDays(from, -30), to: [addDays(from, 59), TODAY].sort()[0] })
    expect(saveStats).not.toHaveBeenCalled()
    finishStream(port)
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(startsSaved()).toEqual([[from, 3], ['2026-11-05', 4]])
    const loads = sent.filter((message) => message.type === 'load')
    expect(loads.map((message) => !('keep' in message) || message.keep !== false)).toEqual([true, false]) // 두 번째는 Worker에 남기지 않는다
  }, 30_000)

  it('AC-21510.3 한 번 더 읽기에 실패하면 그 칸만 빼고 저장한다', async () => {
    const { port } = await start()
    act(() => port.reply({ v: 1, id: port.last().id, type: 'error', code: 'E-BIT-READ-FAILED' }))
    await waitFor(() => expect(saveStats).toHaveBeenCalledTimes(1))
    expect(startsSaved()).toEqual([[from, null], ['2026-11-05', 4]])
  }, 30_000)
})
