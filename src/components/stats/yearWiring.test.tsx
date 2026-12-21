// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardTotals } from '@/lib/analytics/board'
import { eachDay, weekdayOf } from '@/lib/analytics/dates'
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
import { readStayCodes, removeStayCode } from '@/lib/storage/stayCodes'
import { createStaffStore } from '@/lib/storage/staff'
import { readCoverage, readDays, readMonths, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods } from '@/lib/storage/uisarang'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { DayPayload } from '@/types/payload'
import type { RxGroup } from '@/types/rxGroups'
import type { StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { StatsScreen } from './StatsScreen'

// 한 해 보기 · 그래프 칸 화면 잇기(spec stats-restore TASK-9, REQ-17704, design.md §5). 새 읽기 훅 없이 지금 날 숫자 읽기(useStatsData readSpans)와
// 매출 읽기(useStatsRevenue readSpan)가 보는 해 · 비교할 해를 읽는지 통계 화면 전체로 본다. 불러올 수 없는 컴퓨터(확장 없음)라 이 창에서 불러오지 않았다.
// 가짜 Worker · 가짜 저장은 StatsScreen.compare.test.tsx를 본떴다. 오늘은 시안 ④와 같은 2026-12-21(끝난 날 12-20)이고 숫자 · 이름은 모두 지어낸 값이다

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
vi.mock('@/lib/storage/stayCodes', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/stayCodes')>()),
  readStayCodes: vi.fn(),
  addStayCode: vi.fn(),
  removeStayCode: vi.fn(),
}))
vi.mock('@/lib/storage/boardTables', () => ({ loadAdCosts: vi.fn(), loadDoctorGoals: vi.fn(), loadGroupGoals: vi.fn(), readPeerMedians: vi.fn() }))
vi.mock('@/lib/storage/staff', () => ({ createStaffStore: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))
vi.mock('./board/export/download', async (importOriginal) => ({ ...(await importOriginal<typeof import('./board/export/download')>()), setExportSource: vi.fn() }))
// 병원 정보 훅은 진짜를 돌리고, 시험이 clinicOverride.view를 주면 그 값이다(비트 의원 · 병원 정보 다 읽음)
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

const TODAY = '2026-12-21'
const HOSPITAL = '가짜정형외과의원'
const SAVED_GROUP: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const BIT_VIEW = { state: 'ready' as const, profile: defaultProfile(), saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const YEAR_NOTE = '한 해 합계 카드는 비트 PC에서 [이 기간 불러오기]를 누르면 보여요.'
// 날 숫자: 2025-01-01 ~ 끝난 날(12-20), 일요일은 쉰다
const dayRow = (ymd: string): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial: false,
  totals: { patients: 30, newPatients: 3, returning: 27, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: 3, within7: 1, within14: 1 },
})
const DAYS = eachDay({ from: '2025-01-01', to: '2026-12-20' }).filter((ymd) => weekdayOf(ymd) !== 7).map(dayRow)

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

const draw = () => render(<StatsScreen hospitalName={HOSPITAL} today={TODAY} />)
const pageText = () => document.body.textContent ?? ''
const units = () => screen.getByRole('group', { name: '얼마씩 볼까요' })
const pressUnit = (name: string) => fireEvent.click(within(units()).getByRole('button', { name }))
const grainGroup = () => screen.queryByRole('group', { name: '그래프 칸' })
const pressedIn = (group: HTMLElement) =>
  within(group)
    .getAllByRole('button')
    .filter((one) => one.getAttribute('aria-pressed') === 'true')
    .map((one) => one.textContent)
const spansOf = (calls: readonly unknown[][]) => calls.map(([span]) => span as { from: string; to: string }).map(({ from, to }) => `${from}~${to}`)
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const ready = () => waitFor(() => expect(tabBar()).toBeTruthy())

beforeEach(() => {
  vi.mocked(listStatsRxGroups).mockResolvedValue([SAVED_GROUP])
  vi.mocked(saveStatsRxGroups).mockResolvedValue([SAVED_GROUP])
  vi.mocked(readDays).mockImplementation(async ({ from, to }) => ({ rows: DAYS.filter((row) => row.day >= from && row.day <= to), dropped: 0, latest: null, fromFile: false }))
  vi.mocked(readMonths).mockResolvedValue([] as never)
  vi.mocked(readCoverage).mockResolvedValue([{ from: '2025-01-01', to: '2026-12-20' }])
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

describe('REQ-17704 한 해 보기 화면 잇기(stats-restore)', () => {
  it('AC-17704.1 · AC-17704.3 · AC-17704.4: [한 해]를 누르면 보는 해 2026년(1/1–12/20) ↔ 2025년 같은 때이고, 날 숫자 · 매출은 지금 읽기 훅이 두 해를 읽는다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    pressUnit('한 해')
    expect(pressedIn(units())).toEqual(['한 해'])
    // 날 숫자(stats_days): 보는 해 · 비교할 해를 따로 읽는다(useStatsData readSpans)
    await waitFor(() => expect(spansOf(vi.mocked(readDays).mock.calls)).toEqual(expect.arrayContaining(['2026-01-01~2026-12-20', '2025-01-01~2025-12-20'])))
    // 매출(sales_days): 보는 쪽은 두 해를 한 번에(readSpan), 비교할 쪽은 그 해만(useStatsRevenue)
    await waitFor(() => expect(spansOf(revenueStore.loadDays.mock.calls)).toEqual(expect.arrayContaining(['2025-01-01~2026-12-20', '2025-01-01~2025-12-20'])))
    // 머리 · 기간 줄 · 탭 줄 글
    await waitFor(() => expect(pageText()).toContain('통계　·　2026년'))
    expect(pageText()).toContain('1/1–12/20')
    expect(pageText()).toContain('2025년 같은 때(1/1–12/20)와 비교')
    expect(tabBar().parentElement!.textContent).toContain('2026년 · 2025년과 비교')
    // 이 창에서 불러오지 않았으니 한 해 합계 카드 안내 글, 그래프 칸은 월별뿐
    expect(pageText()).toContain(YEAR_NOTE)
    expect(pressedIn(grainGroup()!)).toEqual(['월별'])
  }, 30_000)

  it('AC-17704.2: ◀로 다 찬 2025년을 보면 1/1–12/31 ↔ 2024년(1/1–12/31)이고 그 두 해를 읽는다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    pressUnit('한 해')
    fireEvent.click(screen.getByRole('button', { name: '보는 해 하나 앞으로' }))
    await waitFor(() => expect(pageText()).toContain('2024년(1/1–12/31)과 비교'))
    await waitFor(() => expect(spansOf(vi.mocked(readDays).mock.calls)).toEqual(expect.arrayContaining(['2025-01-01~2025-12-31', '2024-01-01~2024-12-31'])))
    expect(screen.getByRole('button', { name: '보는 해 고르기, 지금 2025년' })).toBeTruthy()
  }, 30_000)

  it('AC-17704.5 · AC-17704.6: 한 달 보기는 그래프 칸 [일별]이 처음이고 [주별]을 고를 수 있으며, 단위를 바꿨다 오면 [일별]로 돌아간다. 여러 날에는 줄이 없다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await ready()
    expect(grainGroup()).toBeNull()
    pressUnit('한 달')
    expect(pressedIn(grainGroup()!)).toEqual(['일별'])
    fireEvent.click(within(grainGroup()!).getByRole('button', { name: '주별' }))
    expect(pressedIn(grainGroup()!)).toEqual(['주별'])
    pressUnit('한 해')
    expect(pressedIn(grainGroup()!)).toEqual(['월별'])
    pressUnit('한 달')
    expect(pressedIn(grainGroup()!)).toEqual(['일별'])
    pressUnit('한 주')
    expect(grainGroup()).toBeNull()
    expect(pageText()).not.toContain(YEAR_NOTE)
  }, 30_000)
})
