// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { addDays, compareYmd, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { NO_DOCTOR } from '@/lib/analytics/doctorStats'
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
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { InjCell, InjWeekMonth, InjWeekPage, InjWeekSaved, InjWeekSpan } from '@/types/injWeek'
import type { DayPayload } from '@/types/payload'
import type { RxGroup } from '@/types/rxGroups'
import type { SavedRevenueDay } from '@/types/revenue'
import type { StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import type { BoardTotals } from '@/lib/analytics/board'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { DOC_SKIP_KEY } from './board/doctorSkip'
import { SKIP_DOCTORS, skipBoard } from './board/fixtures/skip'
import { BOARD_TABS } from './board/registry'
import { StatsScreen } from './StatsScreen'
import { groupKey } from './treatmentView'
import { statsRange } from './view'

// 원장님 체크 칸 화면 잇기 (spec stats-board TASK-52, REQ-10044 AC-10044.6 · AC-10044.7 · AC-10044.8 · AC-10044.9, design.md §28 화면 잇기).
// 통계 화면 전체로 본다: 위 체크 줄에서 원장님 한 분을 풀면 탭을 다시 열지 않아도 통계 탭 카드 · 보고 미리 보기 카드에서 그 이름이 빠지고,
// 미리 보기 머리에 꼬리표가 붙고, [HTML로 받기] · 주차별 치료 현황 종이에 같은 뺀 목록이 간다.
// 보고 탭 체크 줄에 종이 원장님도(TASK-67, REQ-10054 AC-10054.3 · AC-10054.4 · AC-10054.5, design.md §34): 보고 탭에서는 종이에만 있는 원장님이 줄 뒤에 붙고,
// 보고 칸에는 뺀 목록 ∩ 보는 기간 이름만 간다. 종이 자료는 이 파일 안에서 지어낸다(공용 자료 skipBoard는 그대로). 원장님 이름이 있는 board 자료는
// 원장님 체크 칸 시험 자료(skipBoard — 원장 A · 원장 B · 원장 C)로 바꿔 끼운다(collectAll 가짜). 가짜 Worker · 가짜 저장은 injPaper.test ·
// StatsScreen.test를 본떴다. 의원 · 처방 · 원장님 이름과 숫자는 모두 지어낸 값이다. 진짜 Supabase · 비트에 붙지 않는다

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
// [HTML로 받기]는 받는 글 대신 넘긴 값만 본다
const exportFake = vi.hoisted(() => ({ downloadHtml: vi.fn<(args: { skip?: readonly string[] }) => Promise<string | null>>(async () => null) }))
vi.mock('./board/export/download', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./board/export/download')>()),
  setExportSource: vi.fn(),
  downloadHtml: exportFake.downloadHtml,
}))
// board 자료: board.data가 있으면 모든 모으기가 그것을 돌려준다(원장님 셋 시험 자료). null이면 진짜 모으기(원장님 이름 없음)
const board = vi.hoisted(() => ({ data: null as unknown }))
vi.mock('./board/collect', async (importOriginal) => {
  const real = await importOriginal<typeof import('./board/collect')>()
  return {
    ...real,
    collectAll: (src: Parameters<typeof real.collectAll>[0]) => (board.data === null ? real.collectAll(src) : (board.data as ReturnType<typeof real.collectAll>)),
  }
})
// 원장님 체크 칸 상태 훅은 진짜를 돌리고, 그릴 때마다 받은 이름 목록을 적어 둔다(탭을 누르자마자 첫 그림의 줄 이름을 보려고 — AC-10054.3)
const docNamesSeen = vi.hoisted(() => [] as string[][])
vi.mock('./board/doctorSkip', async (importOriginal) => {
  const real = await importOriginal<typeof import('./board/doctorSkip')>()
  return {
    ...real,
    useDocSkip: (names: readonly string[]) => {
      docNamesSeen.push([...names])
      return real.useDocSkip(names)
    },
  }
})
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
const R30 = statsRange(TODAY, '30d')
const PLAIN: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const BIT_VIEW = { state: 'ready' as const, profile: defaultProfile(), saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
const NAMES = SKIP_DOCTORS.map((doctor) => doctor.name) // 원장 A · 원장 B · 원장 C
const [DOC_A, DOC_B, DOC_C] = NAMES as [string, string, string]
// 주차별 치료 현황 종이(10월)에만 있는 원장님(보는 기간 원장님 셋에는 없음)
const PAPER_ONLY = '원장 D'
const TITLE = '주차별 치료 현황'
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }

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

// ── 가짜 장(InjWeekPage, InjWeekSection 시험 본뜸): 원장님 이름을 정한 10월 장 ──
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
function namedPage(month: string, names: readonly string[]): InjWeekPage {
  const to = monthRange(month).to
  const weeks = spansOf(month, to)
  const doctors = names.map((name, k) => ({ name, weeks: weeks.map(() => cell(k + 1)), total: cell(k + 1) }))
  const n = (names.length * (names.length + 1)) / 2
  const total = cell(n)
  const one: InjWeekMonth = { month, from: `${month}-01`, to, last: to, weeks, doctors, total }
  return { month: one, previous: null, fates: [], fees: null }
}
const INJ_MONTH = '2026-10'
const savedRow = (names: readonly string[]): InjWeekSaved => ({ month: INJ_MONTH, grp: groupKey(PLAIN.codes), group: PLAIN.name, savedAt: '2026-11-12T23:52:00Z', page: namedPage(INJ_MONTH, names) })

// 답을 바로 주는 가짜 Worker(board 합계는 빈 것 — 원장님 이름은 가짜 모으기가 준다)
function fakeWorker() {
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: StatsWorkerRequest) => {
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'board') reply({ type: 'board-result', streamId: message.streamId, totals: EMPTY_TOTALS })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = []): Read => ({ rows, dropped: 0, latest: null, fromFile: false })

const draw = () =>
  render(
    <ViewingProvider viewing={null}>
      <StatsScreen hospitalName={HOSPITAL} today={TODAY} />
    </ViewingProvider>,
  )
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const selectedTab = () => within(tabBar()).getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')!
const showTab = (name: string) => fireEvent.click(within(tabBar()).getAllByRole('tab').find((tab) => (tab.textContent ?? '').startsWith(`${name} `))!)
const boardPanel = () => screen.getAllByRole('tabpanel').find((panel) => panel.getAttribute('aria-labelledby') === selectedTab().id)!
const ready = () => waitFor(() => expect(boardPanel()).toBeTruthy())
const tabName = (id: string) => BOARD_TABS.find((tab) => tab.id === id)!.name
// 위 체크 줄(StatsBoard · DoctorCheckRow)
const checkRow = () => screen.queryByRole('group', { name: '원장님 체크' })
const checkBox = (name: string) => within(checkRow()!).getByRole('checkbox', { name }) as HTMLInputElement
const toggle = (name: string) => fireEvent.click(checkBox(name))
const rowNames = () => within(checkRow()!).getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)
const card = (mode: 'stats' | 'preview', id: string) => document.getElementById(`${mode}-${id}`)
const previewHead = () => screen.getByRole('region', { name: '보고 미리 보기' }).querySelector('header')!
// 종이 칸(InjWeekSection): 카드 밖이라 h2 제목의 section
const paperPart = () => screen.queryByRole('heading', { name: TITLE, level: 2 })?.closest('section') ?? null
const papers = () => [...document.querySelectorAll('[data-print-inj]')]
const chipOf = (paper: Element) => [...paper.querySelectorAll('[data-part="chip"]')].map((chip) => chip.textContent)[2]
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}

function useSkipBoard() {
  board.data = null
  const data = skipBoard()
  board.data = data
}

beforeEach(() => {
  localStorage.clear()
  useSkipBoard()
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
  exportFake.downloadHtml.mockReset().mockResolvedValue(null)
  fakeWorker()
})

afterEach(() => {
  clinicOverride.view = null
  board.data = null
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('AC-10044.9 통계 탭 카드는 그 자리에서', () => {
  it('AC-10044.9: 원장님 탭에서 한 분을 풀면 탭을 다시 열지 않아도 그 카드(같은 자리)에서 이름이 빠지고, 다시 체크하면 돌아온다', async () => {
    draw()
    await ready()
    await waitFor(() => expect(checkRow()).not.toBeNull())
    expect(within(checkRow()!).getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)).toEqual(NAMES)
    showTab(tabName('people'))
    await waitFor(() => expect(card('stats', 'c50')?.textContent).toContain(DOC_C))
    const before = card('stats', 'c50')!
    const tab = selectedTab()
    toggle(DOC_C)
    await waitFor(() => expect(card('stats', 'c50')!.textContent).not.toContain(DOC_C))
    // 탭은 그대로 · 카드 자리도 그대로(다시 만들지 않음) · 남은 원장님은 그대로
    expect(selectedTab()).toBe(tab)
    expect(card('stats', 'c50')).toBe(before)
    expect(before.textContent).toContain(DOC_A)
    expect(within(checkRow()!).getByText(`${DOC_C} 빼고 보기`)).toBeTruthy()
    expect(localStorage.getItem(DOC_SKIP_KEY)).toBe(JSON.stringify([DOC_C]))
    toggle(DOC_C)
    await waitFor(() => expect(card('stats', 'c50')!.textContent).toContain(DOC_C))
    expect(card('stats', 'c50')).toBe(before)
  }, 30_000)
})

describe('AC-10044.6 · AC-10044.7 · AC-10044.9 보고 탭', () => {
  it('AC-10044.6 · AC-10044.9: 보고 탭에서 한 분을 풀면 미리 보기 카드(같은 자리)에서 이름이 빠지고 머리 아래 줄 뒤에 꼬리표가 붙는다', async () => {
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(card('preview', 'c50')?.textContent).toContain(DOC_C))
    expect(within(previewHead()).queryByText(/빼고 보기/)).toBeNull()
    // 체크 줄은 보고 탭에도 있다
    expect(checkRow()).not.toBeNull()
    const before = card('preview', 'c50')!
    toggle(DOC_C)
    await waitFor(() => expect(card('preview', 'c50')!.textContent).not.toContain(DOC_C))
    expect(card('preview', 'c50')).toBe(before)
    expect(before.textContent).toContain(DOC_A)
    const tag = within(previewHead()).getByText(`${DOC_C} 빼고 보기`)
    expect(tag.closest('p')!.firstChild?.textContent).toMatch(/개 항목$/)
    toggle(DOC_C)
    await waitFor(() => expect(card('preview', 'c50')!.textContent).toContain(DOC_C))
    expect(within(previewHead()).queryByText(/빼고 보기/)).toBeNull()
  }, 30_000)

  it('AC-10044.7: [HTML로 받기]는 받는 때의 뺀 목록을 넘긴다(이름 목록 차례)', async () => {
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(card('preview', 'c50')).not.toBeNull())
    toggle(DOC_C)
    toggle(DOC_A)
    await waitFor(() => expect(within(previewHead()).getByText(`${DOC_A} · ${DOC_C} 빼고 보기`)).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'HTML로 받기' }))
    await waitFor(() => expect(exportFake.downloadHtml).toHaveBeenCalledTimes(1))
    expect(exportFake.downloadHtml.mock.calls[0]![0].skip).toEqual([DOC_A, DOC_C])
  }, 30_000)

  it('AC-10044.3 · AC-10044.6: 저장된 뺀 목록은 그린 뒤 읽어 처음부터 미리 보기 · 꼬리표에 쓴다', async () => {
    localStorage.setItem(DOC_SKIP_KEY, JSON.stringify([DOC_C, '다른 의원 원장']))
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(within(previewHead()).getByText(`${DOC_C} 빼고 보기`)).toBeTruthy())
    expect(card('preview', 'c50')!.textContent).not.toContain(DOC_C)
    expect(checkBox(DOC_C).checked).toBe(false)
  }, 30_000)
})

describe('AC-10044.8 주차별 치료 현황 종이', () => {
  it('AC-10044.8: 위 체크 줄이 보이면 종이는 자기 원장님 체크 줄 없이 위 체크를 따른다 — 한 분을 풀면 그 자리에서 다시 그린다', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readInjWeeks).mockResolvedValue([savedRow([DOC_A, DOC_C])])
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(paperPart()).not.toBeNull())
    await waitFor(() => expect(papers().length).toBeGreaterThan(0))
    const part = paperPart()!
    expect(within(part).queryByRole('group', { name: '원장님' })).toBeNull()
    expect(within(part).queryAllByRole('checkbox')).toEqual([])
    expect(chipOf(papers()[0]!)).toBe('원장님 2명 통합')
    toggle(DOC_C)
    await waitFor(() => expect(chipOf(papers()[0]!)).toBe(`${DOC_A}만 보기`))
    // 종이에 없는 원장님(원장 B)을 더 풀어도 종이는 그대로
    toggle('원장 B')
    await settle()
    expect(chipOf(papers()[0]!)).toBe(`${DOC_A}만 보기`)
    // 원장 C를 다시 체크하면(원장 B만 뺌 — 종이에 없음) 종이는 모두 체크와 같고, 원장 A를 풀면 원장 C만 보기
    toggle(DOC_C)
    await waitFor(() => expect(chipOf(papers()[0]!)).toBe('원장님 2명 통합'))
    toggle(DOC_A)
    await waitFor(() => expect(chipOf(papers()[0]!)).toBe(`${DOC_C}만 보기`))
  }, 30_000)

  it('AC-10044.8 · AC-10054.3: 보는 기간 원장님이 없어도 종이 원장님을 더해 이름이 둘이면 위 체크 줄에 둘이 보이고 종이는 자기 원장님 체크 줄을 그리지 않는다', async () => {
    board.data = null
    clinicOverride.view = BIT_VIEW
    vi.mocked(readInjWeeks).mockResolvedValue([savedRow([DOC_A, DOC_C])])
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(paperPart()).not.toBeNull())
    await waitFor(() => expect(papers().length).toBeGreaterThan(0))
    await waitFor(() => expect(checkRow()).not.toBeNull())
    expect(rowNames()).toEqual([DOC_A, DOC_C])
    const part = paperPart()!
    expect(within(part).queryByRole('group', { name: '원장님' })).toBeNull()
    expect(within(part).queryAllByRole('checkbox')).toEqual([])
    expect(chipOf(papers()[0]!)).toBe('원장님 2명 통합')
    toggle(DOC_C)
    await waitFor(() => expect(chipOf(papers()[0]!)).toBe(`${DOC_A}만 보기`))
  }, 30_000)

  it('AC-10044.8 · AC-10054.3: 위 체크 줄이 없으면(종이 원장님을 더해도 이름 하나 이하 — 진료의 미지정은 넣지 않음) 종이에 skip을 넘기지 않아 종이는 지금처럼 자기 원장님 체크 줄을 그린다', async () => {
    board.data = null
    clinicOverride.view = BIT_VIEW
    vi.mocked(readInjWeeks).mockResolvedValue([savedRow([DOC_A, NO_DOCTOR])])
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(paperPart()).not.toBeNull())
    await waitFor(() => expect(papers().length).toBeGreaterThan(0))
    await settle()
    expect(checkRow()).toBeNull()
    const own = within(paperPart()!).getByRole('group', { name: '원장님' })
    expect(within(own).getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)).toEqual([DOC_A, NO_DOCTOR])
  }, 30_000)
})

describe('AC-10054.3 · AC-10054.4 · AC-10054.5 보고 탭 체크 줄에 종이 원장님도', () => {
  // 10월 종이: 보는 기간 원장님 셋 + 종이에만 있는 원장님 하나(종이 차례는 기간 차례와 다르다)
  const PAPER = [DOC_B, PAPER_ONLY, DOC_A, DOC_C]

  it('AC-10054.3 · AC-10054.4: 보고 탭 체크 줄은 기간 셋 뒤에 종이 이름 — 그 체크를 풀면 종이에서 빠지고 위 줄 꼬리표만 붙는다. 원장님 탭은 누르자마자 셋뿐이고 기억은 남아 돌아오면 풀린 채', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readInjWeeks).mockResolvedValue([savedRow(PAPER)])
    draw()
    await ready()
    await waitFor(() => expect(checkRow()).not.toBeNull())
    expect(rowNames()).toEqual(NAMES)
    showTab('보고')
    await waitFor(() => expect(card('preview', 'c50')).not.toBeNull())
    await waitFor(() => expect(papers().length).toBeGreaterThan(0))
    await waitFor(() => expect(rowNames()).toEqual([...NAMES, PAPER_ONLY]))
    expect(within(paperPart()!).queryAllByRole('checkbox')).toEqual([])
    expect(chipOf(papers()[0]!)).toBe('원장님 4명 통합')
    // 종이에만 있는 원장님을 풀면: 종이에서 빠지고 위 줄 꼬리표, 미리 보기 머리에는 없음(보는 기간에 없는 분)
    toggle(PAPER_ONLY)
    await waitFor(() => expect(chipOf(papers()[0]!)).toBe(`${PAPER_ONLY} 빼고 보기`))
    expect(within(checkRow()!).getByText(`${PAPER_ONLY} 빼고 보기`)).toBeTruthy()
    expect(within(previewHead()).queryByText(/빼고 보기/)).toBeNull()
    expect(localStorage.getItem(DOC_SKIP_KEY)).toBe(JSON.stringify([PAPER_ONLY]))
    // 원장님 탭: 누른 뒤 그린 모든 그림(첫 그림 포함)의 줄 이름에 종이 이름이 없다
    docNamesSeen.length = 0
    showTab(tabName('people'))
    expect(docNamesSeen.length).toBeGreaterThan(0)
    for (const names of docNamesSeen) expect(names).toEqual(NAMES)
    expect(rowNames()).toEqual(NAMES)
    expect(within(checkRow()!).queryByText(/빼고 보기/)).toBeNull()
    await settle()
    expect(rowNames()).toEqual(NAMES)
    // 기억은 지우지 않는다
    expect(localStorage.getItem(DOC_SKIP_KEY)).toBe(JSON.stringify([PAPER_ONLY]))
    // 보고 탭으로 돌아오면 그대로 풀려 있다
    showTab('보고')
    await waitFor(() => expect(rowNames()).toEqual([...NAMES, PAPER_ONLY]))
    expect(checkBox(PAPER_ONLY).checked).toBe(false)
    await waitFor(() => expect(chipOf(papers()[0]!)).toBe(`${PAPER_ONLY} 빼고 보기`))
    expect(within(checkRow()!).getByText(`${PAPER_ONLY} 빼고 보기`)).toBeTruthy()
  }, 30_000)

  it('AC-10054.5: 보고 탭에서 기간 원장님 셋을 모두 풀고 종이 원장님만 남기면 보고 칸(미리 보기 · [HTML로 받기])이 받은 skip은 [] — 종이 skip에는 셋이 그대로', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readInjWeeks).mockResolvedValue([savedRow(PAPER)])
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(card('preview', 'c50')).not.toBeNull())
    await waitFor(() => expect(rowNames()).toEqual([...NAMES, PAPER_ONLY]))
    for (const name of NAMES) toggle(name)
    // 종이: 셋이 빠져 종이에만 있는 원장님 한 분만 보기
    await waitFor(() => expect(chipOf(papers()[0]!)).toBe(`${PAPER_ONLY}만 보기`))
    expect(within(checkRow()!).getByText(`${NAMES.join(' · ')} 빼고 보기`)).toBeTruthy()
    expect(checkBox(PAPER_ONLY).disabled).toBe(true)
    // 보고 칸: 아무도 빼지 않은 미리 보기(꼬리표 없음 · 원장님 이름 그대로)
    await settle()
    expect(within(previewHead()).queryByText(/빼고 보기/)).toBeNull()
    expect(card('preview', 'c50')!.textContent).toContain(DOC_A)
    expect(card('preview', 'c50')!.textContent).toContain(DOC_C)
    fireEvent.click(screen.getByRole('button', { name: 'HTML로 받기' }))
    await waitFor(() => expect(exportFake.downloadHtml).toHaveBeenCalledTimes(1))
    expect(exportFake.downloadHtml.mock.calls[0]![0].skip).toEqual([])
  }, 30_000)
})

// 주차별 치료 현황 1장 맨 위 돈 세 칸 = 매출 탭(TASK-69, REQ-10056 AC-10056.5, design.md §36): 통계 화면은 매출 탭과 같은 저장소 읽기를 종이에 준다
describe('AC-10056.5 주차별 치료 현황 종이 맨 위 돈 세 칸 = 매출 탭', () => {
  // 10월 날마다 1,000,000원 · 접수 10건(쉬는 날 없음) → 하루 평균 1,000,000 · 한 번 평균 100,000 · 총 31,000,000
  function octoberSales(): SavedRevenueDay[] {
    const rows: SavedRevenueDay[] = []
    for (let date = '2026-10-01'; compareYmd(date, '2026-10-31') <= 0; date = addDays(date, 1)) {
      const money = { total: 1_000_000, insurer: 1_000_000, noncovered: 0, copay: 0, otherTotal: 0, cash: 0, card: 1_000_000, transfer: 0, receivableIn: 0 }
      rows.push({ date, visits: 10, newPatients: 0, returnVisits: 10, ...money, unconfirmed: false, splitUnconfirmed: false, dayCodes: true, roughTotal: null })
    }
    return rows
  }
  const moneyOf = (paper: Element) =>
    [...paper.querySelectorAll('[data-part="kpi"]')].slice(4).map((kpi) => [kpi.querySelector('[data-part="kpi-label"]')?.textContent, kpi.querySelector('[data-part="kpi-value"]')?.textContent])

  it('AC-10056.5: 종이가 보이면 매출 탭과 같은 저장소 loadDays를 종이 span(10/1 ~ 10/31)으로 부르고, 그 답이 1장 맨 위 돈 세 칸이 된다', async () => {
    clinicOverride.view = BIT_VIEW
    vi.mocked(readInjWeeks).mockResolvedValue([savedRow([DOC_A, DOC_C])])
    const october = octoberSales()
    revenueStore.loadDays.mockImplementation(async (range: { from: string; to: string }) => (range.from === '2026-10-01' && range.to === '2026-10-31' ? october : []))
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(papers().length).toBeGreaterThan(0))
    await waitFor(() => expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: '2026-10-01', to: '2026-10-31' }))
    const week = () => papers().find((paper) => paper.getAttribute('data-sheet') === 'week')!
    await waitFor(() =>
      expect(moneyOf(week())).toEqual([
        ['일평균 진료비', '1,000,000원'],
        ['1회 진료비', '100,000원'],
        ['병원 총 진료비', '31,000,000원'],
      ]),
    )
  }, 30_000)
})
