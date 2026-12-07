// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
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
import { readCoverage, readDays, readMonths, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups, saveStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods } from '@/lib/storage/uisarang'
import type { BoardTotals } from '@/lib/analytics/board'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { DayPayload } from '@/types/payload'
import type { RxGroup } from '@/types/rxGroups'
import type { StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import type { GroupPicks } from '@/types/statsBoard'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import type { BoardData } from './board/collect'
import { ReportView } from './board/export/ReportView'
import { skipBoard } from './board/fixtures/skip'
import { GROUP_PICK_KEY } from './board/groupPick'
import { BOARD_TABS, BOARD_TEMPLATES } from './board/registry'
import { StatsScreen } from './StatsScreen'
import { statsRange } from './view'

// 원장님 탭 묶음 고르기 화면 잇기 (spec stats-board TASK-66, REQ-10053 AC-10053.10 · AC-10053.11 · AC-10053.13 · AC-10053.15, design.md §33 '잇기').
// 통계 화면 전체로 본다: 저장소 기억(ssk-stats-group-pick)을 그린 뒤 읽어 원장님 탭 c55 · c54 탭 이름이 고른 묶음이고, 카드 안 `묶음 고르기`로 체크를 바꾸면
// 탭을 다시 열지 않아도 그 자리에서 다시 그리고 기억이 nextPicks 규칙으로 바뀌며, 보고 탭 미리 보기 카드 · [HTML로 받기]도 같은 고름을 따른다.
// 받은 HTML 보기(ReportView)는 파일 자료 picks로 같은 탭 이름을 그리고 고르기 단추가 없다. board 자료는 원장님 체크 칸 시험 자료(skipBoard —
// 원장님 셋, 처방 묶음 주사 · 도수 · 충격파 · 물리치료)로 바꿔 끼운다(collectAll 가짜). 가짜 Worker · 가짜 저장은 docSkipWiring.test를 본떴다.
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
// [HTML로 받기]는 받는 글 대신 넘긴 값만 본다
const exportFake = vi.hoisted(() => ({ downloadHtml: vi.fn<(args: { skip?: readonly string[]; picks?: GroupPicks }) => Promise<string | null>>(async () => null) }))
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
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const INJWEEK = BOARD_TEMPLATES.find((tpl) => tpl.id === 'injweek')!
const PICK_BUTTON = /^묶음 고르기/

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

/** 원장님 셋 시험 자료에서 그 묶음만 이 기간 신환 + 재진 0(고르기 목록 '이 기간 없음' 줄) */
function noneBoard(name: string): BoardData {
  const data = skipBoard()
  const people = data.slices.people
  const inj = people.inj!.map((group) => (group.name === name ? { ...group, sum: { ...group.sum, total: { ...group.sum.total, fresh: 0, again: 0 } } } : group))
  return { ...data, slices: { ...data.slices, people: { ...people, inj } } }
}

// 답을 바로 주는 가짜 Worker(board 합계는 빈 것 — 묶음 자료는 가짜 모으기가 준다)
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
const card = (mode: 'stats' | 'preview', id: string) => document.getElementById(`${mode}-${id}`)
/** 카드 안 탭 줄 탭 이름(aria-pressed 단추) */
const tabNames = (el: Element | null) => [...(el?.querySelectorAll('button[aria-pressed]') ?? [])].map((button) => button.textContent)
const pickButton = (el: HTMLElement) => within(el).queryByRole('button', { name: PICK_BUTTON })
const popup = (el: HTMLElement) => within(el).getByRole('group', { name: '보여 줄 묶음' })
const stored = () => JSON.parse(localStorage.getItem(GROUP_PICK_KEY) ?? 'null') as unknown
const tplSelect = () => screen.getByRole('combobox', { name: '보고 틀' }) as HTMLSelectElement

beforeEach(() => {
  localStorage.clear()
  board.data = skipBoard()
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

describe('AC-10053.13 · AC-10053.11 통계 화면 — 기억한 고름 · 그 자리에서 고르기', () => {
  it('AC-10053.13: 저장소에 고른 묶음이 있으면 그린 뒤 읽어 원장님 탭 c55 · c54 탭 이름이 고른 묶음(목록 차례)이다', async () => {
    localStorage.setItem(GROUP_PICK_KEY, JSON.stringify({ c55: ['물리치료', '충격파'], c54: ['물리치료'] }))
    draw()
    await ready()
    showTab(tabName('people'))
    await waitFor(() => expect(tabNames(card('stats', 'c55'))).toEqual(['충격파', '물리치료']))
    expect(tabNames(card('stats', 'c54'))).toEqual(['물리치료'])
    expect(pickButton(card('stats', 'c55')!)).not.toBeNull()
    expect(pickButton(card('stats', 'c54')!)).not.toBeNull()
  }, 30_000)

  it('AC-10053.13 · AC-10053.11: 체크를 바꾸면 그 자리에서 다시 그리고(창은 열린 채) 기억이 nextPicks 규칙으로 바뀌며(이 기간 없음 · 다른 의원 이름은 남음), 보고 미리 보기 · [HTML로 받기]도 같은 고름이다', async () => {
    board.data = noneBoard('물리치료')
    localStorage.setItem(GROUP_PICK_KEY, JSON.stringify({ c55: ['다른 의원 묶음', '물리치료', '충격파'], c54: ['도수'] }))
    draw()
    await ready()
    showTab(tabName('people'))
    await waitFor(() => expect(tabNames(card('stats', 'c55'))).toEqual(['충격파']))
    expect(tabNames(card('stats', 'c54'))).toEqual(['도수'])
    const before = card('stats', 'c55')!
    const tab = selectedTab()
    fireEvent.click(pickButton(before)!)
    const none = within(popup(before)).getByRole('checkbox', { name: /^물리치료/ }) as HTMLInputElement
    expect(none.disabled).toBe(true)
    fireEvent.click(within(popup(before)).getByRole('checkbox', { name: '도수' }))
    await waitFor(() => expect(tabNames(card('stats', 'c55'))).toEqual(['도수', '충격파']))
    // 탭 · 카드 자리는 그대로, 창은 열린 채 새 고름으로 체크가 다시 그려진다
    expect(selectedTab()).toBe(tab)
    expect(card('stats', 'c55')).toBe(before)
    expect(pickButton(before)!.getAttribute('aria-expanded')).toBe('true')
    expect((within(popup(before)).getByRole('checkbox', { name: '도수' }) as HTMLInputElement).checked).toBe(true)
    // 기억: 그 카드 = (저장된 이름 가운데 고를 수 있는 이름에 없는 것, 저장 차례) + 새 고름, 다른 카드 칸 그대로
    const remembered = { c54: ['도수'], c55: ['다른 의원 묶음', '물리치료', '도수', '충격파'] }
    expect(stored()).toEqual(remembered)
    expect(tabNames(card('stats', 'c54'))).toEqual(['도수'])
    // 보고 탭 미리 보기 카드도 같은 고름(주차별 치료 현황 틀 — c54 · c55가 든 틀)
    showTab('보고')
    fireEvent.change(tplSelect(), { target: { value: INJWEEK.id } })
    await waitFor(() => expect(tabNames(card('preview', 'c55'))).toEqual(['도수', '충격파']))
    expect(tabNames(card('preview', 'c54'))).toEqual(['도수'])
    expect(pickButton(card('preview', 'c55')!)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'HTML로 받기' }))
    await waitFor(() => expect(exportFake.downloadHtml).toHaveBeenCalledTimes(1))
    expect(exportFake.downloadHtml.mock.calls[0]![0].picks).toEqual(remembered)
  }, 30_000)

  it('AC-10053.13: 저장소가 비면 지금 모양(c55 앞 3 · c54 앞 2)이고 기억에 아무것도 쓰지 않는다', async () => {
    draw()
    await ready()
    showTab(tabName('people'))
    await waitFor(() => expect(tabNames(card('stats', 'c55'))).toEqual(['주사', '도수', '충격파']))
    expect(tabNames(card('stats', 'c54'))).toEqual(['주사', '도수'])
    expect(localStorage.getItem(GROUP_PICK_KEY)).toBeNull()
  }, 30_000)
})

describe('AC-10053.15 받은 HTML 보기', () => {
  it('AC-10053.15: 파일 자료 picks가 있으면 c55 · c54 탭 이름이 고른 묶음이고 `묶음 고르기` 단추가 없다', () => {
    const data = skipBoard()
    const { container } = render(
      <ReportView
        payload={{
          v: 1,
          template: { id: INJWEEK.id, name: INJWEEK.name, items: [...INJWEEK.items] },
          start: data.period.key,
          periods: [data],
          codeNames: {},
          keep: null,
          skip: [],
          picks: { c55: ['물리치료', '충격파'], c54: ['물리치료'] },
        }}
      />,
    )
    const reportCard = (id: string) => container.querySelector<HTMLElement>(`article[data-id="${id}"]`)
    expect(tabNames(reportCard('c55'))).toEqual(['충격파', '물리치료'])
    expect(tabNames(reportCard('c54'))).toEqual(['물리치료'])
    expect([...container.querySelectorAll('button')].filter((button) => button.textContent?.includes('묶음 고르기'))).toEqual([])
  })
})
