// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardTotals } from '@/lib/analytics/board'
import { addDays, eachDay, weekdayOf } from '@/lib/analytics/dates'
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
import { readSnapshots, saveSnapshots } from '@/lib/storage/snapshots'
import { readStayCodes, removeStayCode } from '@/lib/storage/stayCodes'
import { createStaffStore } from '@/lib/storage/staff'
import { readCoverage, readDays, readMonths, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods } from '@/lib/storage/uisarang'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { DayPayload } from '@/types/payload'
import type { RxGroup } from '@/types/rxGroups'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { MixRow, PatientMix, StatsBoardRequest, StatsLoaded, StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { setExportSource } from './board/export/download'
import { BOARD_TABS, itemsOf } from './board/registry'
import { StatsScreen } from './StatsScreen'
import { statsRange } from './view'

// 통계 화면에서 고른 하루 · 한 주 · 한 달 견주기(spec stats-compare TASK-8, design.md §5 · §7 · §8). 가짜 Worker · 가짜 저장이고 숫자 · 이름은 모두 지어낸 값이다.
// 카드마다의 짝짓기 · 글은 pairCard · viewPick 시험이 보고, 여기서는 화면이 두 쪽 자료를 읽어 잇는 길을 본다. 가짜 준비는 StatsScreen.test.tsx와 같다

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
const YESTERDAY = '2026-11-12'
const HOSPITAL = '가짜정형외과의원'
const R30 = statsRange(TODAY, '30d')
const SHA = '0'.repeat(64)
const HELLO = { helperVersion: MIN_HELPER, protocol: 1, extensionVersion: '0.1.0', extensionProtocol: 1 }
const LOAD = '이 기간 불러오기'
const SAVED_GROUP: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const BIT_VIEW = { state: 'ready' as const, profile: defaultProfile(), saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }

// 날 숫자: 8월 1일 ~ 어제, 일요일은 쉰다. 신환은 11/12 아홉 명 · 11/5 네 명 · 그 밖 두 명
const NEW: Readonly<Record<string, number>> = { '2026-11-12': 9, '2026-11-05': 4 }
const dayRow = (ymd: string): DayPayload => {
  const newPatients = NEW[ymd] ?? 2
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients: 30, newPatients, returning: 30 - newPatients, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: newPatients, within7: 1, within14: 1 },
  }
}
const DAYS = eachDay({ from: '2026-08-01', to: YESTERDAY }).filter((ymd) => weekdayOf(ymd) !== 7).map(dayRow)

const LOADED: StatsLoaded = {
  range: { from: '2026-11-01', to: TODAY },
  covered: { from: '2026-11-01', to: YESTERDAY },
  quality: 'valid',
  checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  months: [],
  days: [],
  report: { daily: [], monthly: [] },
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
      if (message.type === 'board') reply({ type: 'board-result', streamId: message.streamId, totals: EMPTY_TOTALS })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
  return { worker, sent }
}
const boardAsks = (sent: readonly StatsWorkerRequest[]) => sent.filter((message): message is StatsBoardRequest => message.type === 'board')

const draw = () => render(<StatsScreen hospitalName={HOSPITAL} today={TODAY} />)
const pageText = () => document.body.textContent ?? ''
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed')
const card = (id: string) => document.getElementById(`board-card-${id}`)!
/** 두 줄 막대의 줄 글(비교할 쪽 · 보는 쪽) */
const pairRows = (id: string) => [...card(id).querySelectorAll('[title]')].map((row) => row.getAttribute('title')).filter((title) => title?.includes(' · '))
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const showTab = (name: string) => fireEvent.click(within(tabBar()).getAllByRole('tab').find((tab) => (tab.textContent ?? '').startsWith(`${name} `))!)
const ready = () => waitFor(() => expect(card('c18')?.textContent).toContain('신환'))
const loadButton = () => within(screen.getByRole('region', { name: '불러오기' })).getByRole('button', { name: LOAD })
/** 기간 줄의 [이 기간 불러오기](불러오기 줄 것 말고) */
const lineButton = () => screen.getAllByRole('button', { name: LOAD }).find((button) => button.closest('section[aria-label="불러오기"]') === null)!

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
  vi.mocked(readDays).mockImplementation(async ({ from, to }) => ({ rows: DAYS.filter((row) => row.day >= from && row.day <= to), dropped: 0, latest: null, fromFile: false }))
  vi.mocked(readMonths).mockResolvedValue([] as never)
  vi.mocked(readCoverage).mockResolvedValue([{ from: '2026-09-01', to: YESTERDAY }])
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

describe('AC-12607.1 하루끼리 견주기(저장된 날 숫자)', () => {
  it('AC-12601.1 · AC-12601.2 · AC-12607.1: 처음은 여러 날이고, [하루]를 누르면 어제와 지난주 같은 요일의 카드 값을 나란히 보인다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    showTab('환자')
    await ready()
    expect(pressed('여러 날')).toBe('true')
    expect(pressed('바로 앞')).toBe('true')
    expect(pairRows('c18')).toEqual([])
    press('하루')
    await waitFor(() => expect(pairRows('c18')).toEqual(['11/5 (목) · 4명', '11/12 (목) · 9명']))
    expect(card('c18').textContent).toContain('▲ 5명')
    expect(tabBar().parentElement!.textContent).toContain('11/12 (목) · 11/5 (목)과 비교')
    // 전날을 고르면 비교할 쪽만 바뀐다
    press('전날')
    await waitFor(() => expect(pairRows('c18')).toEqual(['11/11 (수) · 2명', '11/12 (목) · 9명']))
    // 여러 날로 돌아오면 두 줄 막대가 없다
    press('여러 날')
    await waitFor(() => expect(pairRows('c18')).toEqual([]))
  }, 30_000)

  it('AC-12608.5: 환자 탭 위 칸 신환도 카드와 같은 ▲▼다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    showTab('환자')
    await ready()
    press('하루')
    await waitFor(() => expect(within(screen.getByRole('group', { name: '환자 위 4칸' })).getAllByRole('button')[0]!.textContent).toContain('▲ 5명'))
  }, 30_000)

  it('AC-12604.3: 불러올 수 없는 컴퓨터면 이 탭에서 비어 있는 카드 수를 세어 적고, 탭을 바꾸면 그 탭 수로 바뀐다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    showTab('환자')
    await ready()
    press('하루')
    const note = () => /이 탭 카드 (\d+)개 가운데 (\d+)개는 비어/.exec(pageText())?.slice(1).map(Number)
    for (const name of ['환자', '매출']) {
      showTab(name)
      const all = itemsOf(BOARD_TABS.find((tab) => tab.name === name)!.id).length
      await waitFor(() => expect(note()?.[0]).toBe(all))
      // 빈 카드 = 머리 글이 안내 글(단락)뿐이고 그림이 없는 카드
      const bare = itemsOf(BOARD_TABS.find((tab) => tab.name === name)!.id).filter((item) => card(item.id).querySelector('p[data-part="headline"]') !== null).length
      expect(bare).toBeGreaterThan(0)
      expect(note()![1]).toBe(bare)
    }
  }, 30_000)
})

describe('AC-12603.4 비트 PC', () => {
  const openBitPc = async () => {
    clinicOverride.view = BIT_VIEW
    const port = fakeChrome()
    const { sent } = fakeWorker()
    draw()
    sayHello(port)
    await waitFor(() => expect(loadButton().getAttribute('aria-disabled')).toBeNull())
    showTab('환자')
    await ready()
    return { port, sent }
  }

  // 시안 B(ui-mockb AC-17205.1): 기간 줄 단추는 머리말 주 단추로 옮겨 늘 파란 단추다(이 창에 없을 때도 · 불러온 뒤에도)
  it('AC-12603.4 · AC-12604.2 · AC-12605.2 · AC-17205.1 · AC-21510.1: 이 창에 없으면 파란 단추와 어림 시간이 있고, 불러오면 앞 쪽이 든 달보다 한 달 앞부터 읽어 두 쪽을 따로 세고 안내가 사라진다', async () => {
    const { port, sent } = await openBitPc()
    const plain = lineButton().className
    expect(plain).toContain('bg-action ')
    press('하루')
    await waitFor(() => expect(pageText()).toContain('보는 날은 아직 이 창에 없어요. [이 기간 불러오기]를 누르면 나머지 비교까지 다 보여요'))
    expect(lineButton().className).toContain('bg-action ')
    fireEvent.click(lineButton())
    await waitFor(() => expect(port.last().cmd).toBe('stats.rows'))
    expect((port.last().args as { from: string }).from).toBe('2026-10-01')
    finishStream(port)
    await waitFor(() => expect(boardAsks(sent).length).toBeGreaterThanOrEqual(2))
    const asked = boardAsks(sent).map(({ from, to, previous }) => [from, to, previous?.from ?? null])
    expect(asked).toContainEqual(['2026-11-12', '2026-11-12', '2026-11-05'])
    expect(asked.some(([from, to]) => from === '2026-11-05' && to === '2026-11-05')).toBe(true)
    await waitFor(() => expect(pageText()).not.toContain('아직 이 창에 없어요'))
    expect(lineButton().className).toBe(plain)
  }, 60_000)

  it('AC-12605.3: 여러 날 · 바로 앞이면 board를 한 기간만 묻고 안내 줄이 없다', async () => {
    const { port, sent } = await openBitPc()
    fireEvent.click(loadButton())
    finishStream(port)
    await waitFor(() => expect(pageText()).toMatch(/이 창에 불러왔어요/))
    await waitFor(() => expect(boardAsks(sent).length).toBeGreaterThan(0))
    expect(new Set(boardAsks(sent).map(({ from, to }) => `${from}|${to}`))).toEqual(new Set([`${R30.current.from}|${YESTERDAY}`]))
    expect(pageText()).not.toContain('아직 이 창에 없어요')
  }, 60_000)
})

describe('AC-12607.2 한 달끼리 저장본으로 견주기', () => {
  const SIG = 's0123456789abcdef'
  const withLead = (lead: [number, number, number, number, number]): BoardTotals => ({
    ...EMPTY_TOTALS,
    ops: { arrivals: null, prevArrivals: null, appts: { visits: 40, booked: 8, noshow: 1, lost: null, lead }, prevAppts: null },
  })
  const mixRow = (label: string): MixRow => ({ label, people: 30, visits: 60, share: 1, kind: 'row', previous: null })
  const MIX: PatientMix = { total: { people: 30, visits: 60 }, compared: false, age: [mixRow('가짜40대')], insurance: [mixRow('가짜보험')], city: [mixRow('가짜시')], town: [mixRow('가짜동')] }
  const BIT = { v: 1, mix: { all: MIX, new: MIX }, hours: { hours: [9], rows: [{ weekday: 1, openDays: 4, cells: [8] }], unknown: 0, peak: null }, doctors: { kind: 'single' }, sunap: null, sunapDoctors: null, period: null, checks: { noChart: 0, duplicate: 0, noFirst: 0 } }
  /** 저장된 한 달: 비트 칸 줄 + 합계 줄 */
  const savedMonth = (key: SavedSnapshotRow['key'], from: string, to: string, totals: BoardTotals): SavedSnapshotRow[] => {
    const at = { key, asOf: to, span: { from, to, prevFrom: addDays(from, -28), prevTo: addDays(from, -1) }, sig: SIG, updatedAt: '2026-11-12T23:52:00Z' }
    return [{ ...at, part: 'bit', body: BIT }, { ...at, part: 'board', body: { v: 1, totals } }] as unknown as SavedSnapshotRow[]
  }

  it('AC-12607.2: 불러올 수 없는 컴퓨터도 저장된 두 달이면 합계 카드까지 견준다', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readSnapshots).mockResolvedValue([
      ...savedMonth('m09', '2026-09-01', '2026-09-30', withLead([0, 1, 7, 0, 0])),
      ...savedMonth('m10', '2026-10-01', '2026-10-31', withLead([0, 0, 0, 6, 2])),
    ])
    draw()
    showTab('환자')
    await ready()
    press('한 달')
    fireEvent.click(screen.getByRole('button', { name: '보는 달 하나 앞으로' }))
    showTab('운영·예약')
    await waitFor(() => expect(card('c96').textContent).toContain('4–7일 전에 잡는 예약이 가장 많아요'))
    expect(card('c96').textContent).toContain('9월: 2–3일 전에 잡는 예약이 가장 많아요')
    expect(tabBar().parentElement!.textContent).toContain('10월 · 9월과 비교')
  }, 30_000)
})

describe('AC-12611 보고 · 받는 HTML · 개인정보', () => {
  it('AC-12611.1: 하루로 보고 있어도 보고 탭 카드에는 두 줄 막대가 없고 보고 기간은 달이다', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readReportTemplates).mockResolvedValue([{ tpl: 'monthly', items: ['c18'] }])
    draw()
    showTab('환자')
    await ready()
    press('하루')
    showTab('보고')
    await waitFor(() => expect(document.getElementById('preview-c18')?.textContent).toContain('신환'))
    const titles = [...document.getElementById('preview-c18')!.querySelectorAll('[title]')].map((row) => row.getAttribute('title'))
    expect(titles.filter((title) => title?.includes('11/5 (목)'))).toEqual([])
    expect(screen.getByRole('region', { name: '보고 미리 보기' }).textContent).toContain('10/1–10/31 · 비교 9/1–9/30')
  }, 30_000)

  it('AC-12611.2: 받는 HTML에 주는 자료에는 비교할 쪽이 붙지 않는다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    showTab('환자')
    await ready()
    press('하루')
    await waitFor(() => expect(pairRows('c18')).toHaveLength(2))
    const calls = vi.mocked(setExportSource).mock.calls
    const source = calls[calls.length - 1]![0]!
    const set = await source()
    expect(set.periods[0]!.period.name).toBe('11/12 (목)')
    expect(set.periods.filter((one) => 'base' in one)).toEqual([])
  }, 30_000)

  it('AC-12612.1: 고른 날을 브라우저 저장소에 적지 않고 서버로 새로 보내는 값이 없다', async () => {
    clinicOverride.view = BIT_VIEW
    const kept = vi.spyOn(Storage.prototype, 'setItem')
    draw()
    showTab('환자')
    await ready()
    press('하루')
    await waitFor(() => expect(pairRows('c18')).toHaveLength(2))
    press('한 주')
    await waitFor(() => expect(tabBar().parentElement!.textContent).toContain('비교'))
    expect(kept).not.toHaveBeenCalled()
    for (const save of [saveStats, saveSnapshots, saveInjWeeks, saveGoal, saveStatsRxGroups, revenueStore.saveRange]) expect(save).not.toHaveBeenCalled()
    kept.mockRestore()
  }, 30_000)
})
