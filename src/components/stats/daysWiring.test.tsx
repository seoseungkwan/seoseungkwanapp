// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import type { BoardTotals } from '@/lib/analytics/board'
import { addDays, compareYmd, eachDay } from '@/lib/analytics/dates'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians } from '@/lib/storage/boardTables'
import { listAllDay, listAppts, listCalendarCounts, listCalendarSlots, loadCalendarSettings } from '@/lib/storage/calendar'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { loadGoal, saveGoal } from '@/lib/storage/goals'
import { readInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { loadInventory } from '@/lib/storage/inventory'
import { readReportTemplates } from '@/lib/storage/reportTemplates'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { readSnapshots } from '@/lib/storage/snapshots'
import { createStaffStore } from '@/lib/storage/staff'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { readCoverage, readDays, readMonths, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods } from '@/lib/storage/uisarang'
import type { ChromeRuntimeLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { InjWeekView } from '@/types/injWeek'
import type { DayPayload } from '@/types/payload'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { MixRow, PatientMix } from '@/types/stats'
import type { RxGroup } from '@/types/rxGroups'
import type { StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { BOARD_TABS } from './board/registry'
import { StatsScreen } from './StatsScreen'
import { groupKey } from './treatmentView'
import { statsRange } from './view'

// 날 줄 문맥 잇기(spec stats-restore TASK-7, design.md §0 · §3): StatsScreen이 통계 판을 DaysContext로 감싸
// 진료·처방 탭 43 처방 골라 보기가 보는 기간 날 줄 · 병원 이름 · 그래프 칸을 받는지 화면 전체로 본다(줄 ▸ 그래프 · [표 복사] · […] 메뉴에 표 복사 없음).
// 부품 안 셈 · 글은 custom/rx 시험 몫이다. 가짜 저장 · Worker는 reportWiring 시험을 본떴다. 의원 · 처방 이름과 숫자는 모두 지어낸 값이다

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
// 병원 정보 훅은 진짜를 돌리고, 시험이 clinicOverride.view를 주면 그 값이다(StatsScreen 시험과 같다)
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
const PLAIN: RxGroup = { id: 'g0', name: '가짜 묶음', codes: ['A100'], sortOrder: 0 }
const PICK = { code: 'A100', name: '가짜 처방' }
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const INJ_EMPTY: InjWeekView = { kind: 'ready', range: { from: R30.load.from, to: '2026-11-12' }, available: [], pages: [] }

// 날마다 가짜 처방 3건(신환 1 · 재진 2)이 든 날 줄(묶음 줄 id = groupKey)
function day(ymd: string): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients: 10, newPatients: 2, returning: 8, unknown: 0 },
    rx: [{ ...PICK, patients: 3, newPatients: 1, returning: 2, type: '' }],
    groups: [{ id: groupKey(PLAIN.codes), patients: 3, newPatients: 1, returning: 2 }],
    revisit: { cohort: 2, within7: 1, within14: 1 },
  }
}

/** 보는 중이 아닌 이 PC: chrome.runtime은 있지만 아무 답도 하지 않는다(도우미 없음 — 저장된 날 숫자로만 그린다) */
function silentChrome() {
  const connect = vi.fn(() => ({ postMessage: vi.fn(), disconnect: vi.fn(), onMessage: { addListener: vi.fn() }, onDisconnect: { addListener: vi.fn() } }))
  vi.stubGlobal('chrome', { runtime: { connect } as unknown as ChromeRuntimeLike })
}
function fakeWorker() {
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: StatsWorkerRequest) => {
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'board') reply({ type: 'board-result', streamId: message.streamId, totals: EMPTY_TOTALS })
      if (message.type === 'inj-week') reply({ type: 'inj-week-result', streamId: message.streamId, view: INJ_EMPTY })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[] = []): Read => ({ rows, dropped: 0, latest: null, fromFile: false })
// 묻는 범위의 날마다 줄(어제까지)
const daysIn = (range: { from: string; to: string }) => {
  const to = compareYmd(range.to, addDays(TODAY, -1)) > 0 ? addDays(TODAY, -1) : range.to
  return compareYmd(range.from, to) > 0 ? [] : eachDay({ from: range.from, to }).map((ymd) => day(ymd))
}

const draw = () =>
  render(
    <ViewingProvider viewing={null}>
      <StatsScreen hospitalName={HOSPITAL} today={TODAY} />
    </ViewingProvider>,
  )
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const showTab = (name: string) => fireEvent.click(within(tabBar()).getAllByRole('tab').find((tab) => (tab.textContent ?? '').startsWith(`${name} `))!)
const tabName = (id: string) => BOARD_TABS.find((tab) => tab.id === id)!.name
const pickCard = () => document.getElementById('stats-c43')

const clipboardOriginal = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
function fakeClipboard() {
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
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
  vi.mocked(readRxPicks).mockResolvedValue([PICK])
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
  silentChrome()
})

afterEach(() => {
  cleanup()
  clinicOverride.view = null
  vi.unstubAllGlobals()
  vi.clearAllMocks()
  if (clipboardOriginal) Object.defineProperty(navigator, 'clipboard', clipboardOriginal)
  else Reflect.deleteProperty(navigator, 'clipboard')
})

describe('AC-17702.3 · AC-17702.7 통계 판은 날 줄 문맥으로 감싼다', () => {
  it('AC-17702.3: 진료·처방 탭 처방 골라 보기는 보는 기간 날 줄을 받아 고른 처방 줄 ▸가 그 처방 그래프를 연다', async () => {
    draw()
    await waitFor(() => expect(tabBar()).toBeTruthy())
    showTab(tabName('rx'))
    await waitFor(() => expect(pickCard()).not.toBeNull())
    const card = pickCard()!
    const button = await within(card).findByRole('button', { name: `${PICK.name} 그래프` })
    fireEvent.click(button)
    expect(within(card).getByText(`${PICK.name} · 일별 건수`)).toBeTruthy()
    expect(within(card).getByRole('region', { name: '같은 처방 재방문' })).toBeTruthy()
  }, 30_000)

  it('AC-17702.7: [표 복사]는 이 병원 이름으로 고른 처방 표 글을 복사하고, 카드 […] 메뉴에는 표 복사가 없다', async () => {
    const writeText = fakeClipboard()
    draw()
    await waitFor(() => expect(tabBar()).toBeTruthy())
    showTab(tabName('rx'))
    await waitFor(() => expect(pickCard()).not.toBeNull())
    const card = pickCard()!
    fireEvent.click(await within(card).findByRole('button', { name: '표 복사' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0]![0]).toMatch(new RegExp(`^${HOSPITAL} 처방 골라 보기\n`))
    fireEvent.click(within(card).getByRole('button', { name: '더 보기' }))
    const items = within(within(card).getByRole('menu')).getAllByRole('menuitem').map((el) => el.textContent)
    expect(items).toContain('표로 보기')
    expect(items).not.toContain('표 복사')
  }, 30_000)
})

// ── stats-restore TASK-14 ④ · ⑤ · ⑦: 날 줄 문맥 · 보고 문장은 카드와 같은 기간 · 오늘 진료 끝이면 한 해는 오늘까지 ──

const BIT_VIEW = { state: 'ready' as const, profile: defaultProfile(), saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }
const pageText = () => document.body.textContent ?? ''
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const periodSelect = () => screen.getByRole('combobox', { name: '보는 기간' }) as HTMLSelectElement

// 비트 PC 저장본(올해 누적 = 1/1 ~ 지난달 말일)
const SAVED_AT = '2026-11-12T23:52:00Z'
const SIG = 's0123456789abcdef'
const mixRow = (label: string, people: number): MixRow => ({ label, people, visits: people * 2, share: 1, kind: 'row', previous: null })
const MIX: PatientMix = { total: { people: 30, visits: 60 }, compared: false, age: [mixRow('가짜40대', 30)], insurance: [mixRow('가짜보험', 30)], city: [mixRow('가짜시', 30)], town: [mixRow('가짜동', 30)] }
function savedYtd(): SavedSnapshotRow[] {
  const span = { from: '2026-01-01', to: '2026-10-31', prevFrom: '2025-01-01', prevTo: '2025-10-31' }
  const at = { key: 'ytd', asOf: span.to, span, sig: SIG, updatedAt: SAVED_AT }
  const bit = {
    v: 1,
    mix: { all: MIX, new: MIX },
    hours: { hours: [9], rows: [{ weekday: 1, openDays: 4, cells: [8] }], unknown: 0, peak: { weekday: 1, hour: 9, average: 2 } },
    doctors: { kind: 'single' },
    sunap: null,
    sunapDoctors: null,
    period: null,
    checks: { noChart: 0, duplicate: 0, noFirst: 0 },
  }
  return [{ ...at, part: 'bit', body: bit }, { ...at, part: 'board', body: { v: 1, totals: EMPTY_TOTALS } }] as unknown as SavedSnapshotRow[]
}

describe('AC-17702.2 · AC-17702.7 · AC-17703.2 날 줄 문맥 · 보고 문장은 카드와 같은 기간이다', () => {
  it('AC-17702.2 · AC-17702.7: 저장본 올해 누적(지난달 말일까지)이면 43 표 건수와 [표 복사] 건수가 같은 날들(1/1–10/31)이다', async () => {
    clinicOverride.view = BIT_VIEW
    vi.unstubAllGlobals() // 비트를 불러올 수 없는 PC — 저장본으로 그린다
    vi.mocked(readSnapshots).mockResolvedValue(savedYtd())
    const writeText = fakeClipboard()
    draw()
    await waitFor(() => expect(tabBar()).toBeTruthy())
    fireEvent.change(periodSelect(), { target: { value: 'ytd' } })
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본'))
    showTab(tabName('rx'))
    await waitFor(() => expect(pickCard()).not.toBeNull())
    const card = pickCard()!
    // 1/1–10/31은 304일, 날마다 3건
    await waitFor(() => expect(within(card).getAllByRole('row')[1]?.textContent).toContain('912건'))
    fireEvent.click(await within(card).findByRole('button', { name: '표 복사' }))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const line = writeText.mock.calls[0]![0].split('\n').find((one) => one.startsWith(`${PICK.code}\t`))!
    expect(line.split('\t')[2]).toBe('912')
  }, 30_000)

  it('AC-17703.2: 저장본 올해 누적이면 고른 기간 보고 글도 카드와 같은 날들(1/1–10/31)이다', async () => {
    clinicOverride.view = BIT_VIEW
    vi.unstubAllGlobals()
    vi.mocked(readSnapshots).mockResolvedValue(savedYtd())
    draw()
    await waitFor(() => expect(tabBar()).toBeTruthy())
    fireEvent.change(periodSelect(), { target: { value: 'ytd' } })
    await waitFor(() => expect(pageText()).toContain('비트 PC 저장본'))
    showTab('보고')
    await waitFor(() => expect(pageText()).toContain('환자는 하루 평균'))
    expect(pageText()).toContain('10월 31일 환자는 하루 평균')
    expect(pageText()).not.toContain('11월 12일 환자는 하루 평균')
  }, 30_000)

  it('AC-17703.2: 새 기간 읽기가 실패하면 앞 기간 날 줄로 만든 고른 기간 보고 글을 보이지 않는다', async () => {
    clinicOverride.view = BIT_VIEW
    draw()
    await waitFor(() => expect(tabBar()).toBeTruthy())
    press('한 달')
    showTab('보고')
    await waitFor(() => expect(pageText()).toContain('환자는 하루 평균'))
    vi.mocked(readDays).mockRejectedValue(new Error('가짜 읽기 실패'))
    press('한 주')
    await screen.findByRole('button', { name: '다시 읽기' })
    expect(pageText()).not.toContain('환자는 하루 평균')
  }, 30_000)
})

describe('AC-17704.1 오늘 진료 끝이면 한 해 보기는 오늘까지', () => {
  it('AC-17704.1: 오늘이 덮였으면(오늘 진료 끝으로 저장) [한 해] 보는 해는 1/1–오늘(11/13)이다', async () => {
    vi.mocked(readCoverage).mockResolvedValue([{ from: '2024-01-01', to: TODAY }])
    draw()
    await waitFor(() => expect(tabBar()).toBeTruthy())
    press('한 해')
    // 앞에 숫자 · / 가 없는 '1/1–'(다른 칸의 '11/1–11/12'와 가른다)
    await waitFor(() => expect(pageText()).toMatch(/(?<![\d/])1\/1–11\/13/))
    expect(pageText()).not.toMatch(/(?<![\d/])1\/1–11\/12/)
  }, 30_000)
})
