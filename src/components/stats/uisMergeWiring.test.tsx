// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveFile } from '@/components/patients/saveFile'
import { formatManWon } from '@/components/revenue/money'
import { RoleProvider } from '@/components/shell/role'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import type { BoardTotals } from '@/lib/analytics/board'
import { compareYmd, eachDay, weekdayOf } from '@/lib/analytics/dates'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians } from '@/lib/storage/boardTables'
import { listAllDay, listAppts, listCalendarCounts, listCalendarSlots, loadCalendarSettings } from '@/lib/storage/calendar'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { loadGoal } from '@/lib/storage/goals'
import { readInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { loadInventory } from '@/lib/storage/inventory'
import { readReportTemplates } from '@/lib/storage/reportTemplates'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { readSnapshots, saveSnapshots } from '@/lib/storage/snapshots'
import { createStaffStore } from '@/lib/storage/staff'
import { readCoverage, readDays, readMonths, saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { readUisHave, readUisPeriods, saveUisPlan } from '@/lib/storage/uisarang'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import type { DateRange } from '@/types/dates'
import type { InjWeekView } from '@/types/injWeek'
import type { RxGroup } from '@/types/rxGroups'
import type { RxSplitView, StatsLoaded, StatsWorkerMessage, StatsWorkerRequest } from '@/types/stats'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import type { UisPlan } from '@/types/uisarang'
import type { UisCoverage, UisMergeReply } from '@/types/uisMerge'
import { createStatsWorker } from '@/workers/statsClient'
import { BOARD_TABS } from './board/registry'
import { StatsScreen } from './StatsScreen'
import { UIS_EMPTY_BODY, UIS_EMPTY_TITLE } from './uisarang/texts'
import { UM_COPY, UM_HAP_BUTTON, UM_HELP_OPEN, UM_RETRY_SAVE, umAllHave, umCopied, umHapDone } from './uismerge/texts'

// 통계 탭 의사랑 합치기 잇기(spec uis-merge TASK-16, design.md §6-2~§6-4). 진짜 StatsScreen에 가짜 Worker(합치기 · 합본 · board · 주차별 답)를 붙여
// 칸이 놓이는 자리 · 접기 규칙 · 기간 줄 상태 · loads 문(보드 · 주사치료 현황) · 저장 · 합본 받기 · 처방 코드 복사가 이어졌는지 본다.
// 저장 · 내려받기 · 클립보드는 가짜이고, 의원 · 코드 · 숫자 · 파일 이름은 모두 이 파일에서 지어낸 값이다. 진짜 Supabase · 의사랑에 붙지 않는다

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
vi.mock('@/components/patients/saveFile', () => ({ saveFile: vi.fn() }))
vi.mock('./board/export/download', async (importOriginal) => ({ ...(await importOriginal<typeof import('./board/export/download')>()), setExportSource: vi.fn() }))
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

const TODAY = '2026-12-05' // 토요일. 지난달 = 11월
const HOSPITAL = '가짜의사랑정형외과의원'
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000e1', name: '가짜다른의사랑의원' }
const UIS_VIEW = {
  state: 'ready' as const,
  profile: { ...defaultProfile(), emr: 'uisarang' as const },
  saved: true,
  signupName: '',
  signupPhone: null,
  name: '',
  logoDataUrl: null,
  reload: () => undefined,
}
const JUSA: RxGroup = { id: 'g1', name: '가짜 주사', codes: ['B200'], sortOrder: 0 }
const NOV: DateRange = { from: '2026-11-01', to: '2026-11-30' }
const WORKED = eachDay(NOV).filter((day) => weekdayOf(day) !== 7)
const FULL: UisCoverage = {
  kinds: { rxlog: [NOV], paid: [NOV], dayppl: [NOV], daysum: [NOV], paysum: [] },
  rxPeriods: [NOV],
  codes: 2,
  worked: WORKED,
  range: NOV,
}
const PLAN = { stats: [{ files: [0], covered: NOV, days: [] }], revenue: [], periods: [], refused: [] } as unknown as UisPlan
const LOADED = { range: NOV, covered: NOV, quality: 'valid', checks: { noChart: 0, duplicate: 0, noFirst: 0 }, months: [], days: [] } as unknown as StatsLoaded
const MERGED: UisMergeReply = {
  files: [{ status: 'hapbon', from: NOV.from, to: NOV.to }],
  notices: [],
  coverage: FULL,
  codes: ['A100', 'B200'],
  range: NOV,
  save: PLAN,
  rxPeriods: [{ ...NOV, payload: { v: 1, rows: [{ code: 'B200', name: '가짜 주사약', qty: 5, amount: 50_000 }], total: 50_000 } }],
  codeDays: [['2026-11-03', 'B200', 5]],
  view: LOADED,
}
// 처방 목록 하나만 넣음: 덮은 날이 없어 통계 메모리는 그대로(view null)
const CODES_ONLY: UisMergeReply = {
  ...MERGED,
  files: [{ status: 'read', kind: 'codes', count: 2 }],
  coverage: { kinds: { rxlog: [], paid: [], dayppl: [], daysum: [], paysum: [] }, rxPeriods: [], codes: 2, worked: [], range: null },
  range: null,
  save: { stats: [], revenue: [], periods: [], refused: [] },
  rxPeriods: [],
  codeDays: [],
  view: null,
}
const HAPBON_NAME = '의사랑합본_20261101-20261130.xlsx'
const SPLIT_VIEW: RxSplitView = { kind: 'none' } as unknown as RxSplitView
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const INJ_READY: InjWeekView = { kind: 'ready', range: NOV, available: ['2026-11'], pages: [] }
const UIS_OLD_NOTE = '의사랑 의원은 셀 수 없어요'

const inside = (outer: DateRange, inner: { from: string; to: string }) => compareYmd(outer.from, inner.from) <= 0 && compareYmd(inner.to, outer.to) <= 0

// 답을 바로 주는 가짜 Worker. board는 진짜 boardJob처럼 합친 범위 안일 때만 합계를 준다(밖이면 null)
function fakeWorker(answer: UisMergeReply = MERGED) {
  const sent: StatsWorkerRequest[] = []
  let held: DateRange | null = null
  const worker = {
    onmessage: null as ((event: MessageEvent<StatsWorkerMessage>) => void) | null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn(),
    postMessage: vi.fn((message: StatsWorkerRequest) => {
      sent.push(message)
      const reply = (data: StatsWorkerMessage) => queueMicrotask(() => worker.onmessage?.({ data } as MessageEvent<StatsWorkerMessage>))
      if (message.type === 'uis-merge') {
        if (answer.view !== null) held = answer.range
        reply({ type: 'uis-merged', streamId: message.streamId, reply: answer })
      }
      if (message.type === 'uis-hapbon') reply({ type: 'uis-hapbon-result', streamId: message.streamId, bytes: new Uint8Array([1, 2, 3]).buffer, fileName: HAPBON_NAME })
      if (message.type === 'board') reply({ type: 'board-result', streamId: message.streamId, totals: held !== null && inside(held, message) ? EMPTY_TOTALS : null })
      if (message.type === 'split') reply({ type: 'split-result', streamId: message.streamId, view: SPLIT_VIEW })
      if (message.type === 'inj-week') reply({ type: 'inj-week-result', streamId: message.streamId, view: INJ_READY })
    }),
  }
  vi.mocked(createStatsWorker).mockReturnValue(worker as unknown as Worker)
  return { worker, sent }
}

const draw = (wrap: (node: ReactNode) => ReactNode = (node) => node) => render(<>{wrap(<StatsScreen hospitalName={HOSPITAL} today={TODAY} />)}</>)
const pageText = () => document.body.textContent ?? ''
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const selectedTab = () => within(tabBar()).getAllByRole('tab').find((tab) => tab.getAttribute('aria-selected') === 'true')!
const showTab = (name: string) => fireEvent.click(within(tabBar()).getAllByRole('tab').find((tab) => (tab.textContent ?? '').startsWith(`${name} `))!)
const boardPanel = () => screen.getAllByRole('tabpanel').find((panel) => panel.getAttribute('aria-labelledby') === selectedTab().id)!
const ready = () =>
  waitFor(() => {
    expect(boardPanel()).toBeTruthy()
    expect(screen.queryByText('불러오는 중')).toBeNull()
  })
const BOX_NAME = '의사랑 엑셀 올리기'
const box = () => screen.getByRole('region', { name: BOX_NAME })
const noBox = () => expect(screen.queryByRole('region', { name: BOX_NAME })).toBeNull()
const periodSelect = () => screen.getByRole('combobox', { name: '보는 기간' }) as HTMLSelectElement
// 기간 줄 상자(stats-compare: 보는 쪽 줄 · 비교할 쪽 줄 두 줄을 싼다)
const periodLine = () => periodSelect().parentElement!.parentElement!
const lookOf = (region: HTMLElement) => (within(region).queryByRole('button', { name: UM_HELP_OPEN }) !== null ? 'folded' : 'open')
const file = (name: string) => new File([new Uint8Array([7, 7])], name)
const drop = (files: File[]) => fireEvent.drop(box(), { dataTransfer: { files } })
const pickLastMonth = () => fireEvent.change(periodSelect(), { target: { value: 'last' } })
const settle = async () => {
  for (let i = 0; i < 5; i++) await act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)))
}
const paperHeading = () => screen.queryByRole('heading', { name: '주차별 치료 현황', level: 2 })

beforeEach(() => {
  clinicOverride.view = UIS_VIEW
  vi.mocked(listStatsRxGroups).mockResolvedValue([JUSA])
  vi.mocked(readDays).mockResolvedValue({ rows: [], dropped: 0, latest: null, fromFile: false })
  vi.mocked(readMonths).mockResolvedValue([] as never)
  vi.mocked(readCoverage).mockResolvedValue([])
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
  for (const fn of Object.values(revenueStore)) fn.mockReset()
  revenueStore.loadDays.mockResolvedValue([])
  revenueStore.codeTotals.mockResolvedValue([])
  revenueStore.monthCodes.mockResolvedValue([])
  vi.mocked(saveInjWeeks).mockResolvedValue({ saved: 0 })
  vi.mocked(readInjWeeks).mockResolvedValue([])
  vi.mocked(readInjGroupChoice).mockResolvedValue(null)
  vi.mocked(readSnapshots).mockResolvedValue([])
  vi.mocked(readReportTemplates).mockResolvedValue([])
  vi.mocked(readUisPeriods).mockResolvedValue([])
  vi.mocked(readUisHave).mockResolvedValue({ covered: [], worked: [], income: [], rx: [], age: [] })
  vi.mocked(saveUisPlan).mockResolvedValue({ failed: [] })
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
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

describe('합치기 전 (AC-11111.1 · AC-11102.6 · AC-11116.2 · AC-11101.8)', () => {
  it('AC-11111.1·AC-11116.2: 기간 줄에 의사랑 합친 자료 상태(아직 넣지 않았어요)가 있고 비트 칩은 없으며, 펼친 합치기 칸이 기간 줄 바로 아래 · 빈 글 앞에 있다', async () => {
    fakeWorker()
    draw()
    await ready()
    expect(within(periodLine()).getByText('의사랑 합친 자료')).toBeTruthy()
    expect(periodLine().textContent).toContain('아직 넣지 않았어요')
    expect(pageText()).not.toContain('이 창에 불러왔어요')
    expect(screen.getAllByRole('region', { name: BOX_NAME })).toHaveLength(1)
    expect(lookOf(box())).toBe('open')
    expect(periodLine().nextElementSibling!.contains(box())).toBe(true)
    const empty = await screen.findByText(UIS_EMPTY_TITLE)
    expect(box().compareDocumentPosition(empty) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(pageText()).toContain(UIS_EMPTY_BODY)
    expect(UIS_EMPTY_BODY).toBe('위 칸에 의사랑 엑셀을 넣으면 숫자가 채워져요.')
    expect(screen.queryByRole('region', { name: '불러오기' })).toBeNull()
  })

  it('AC-11101.8: 관리자가 다른 의원을 보는 중이면 합치기 칸이 없다(기간 줄 상태는 있다)', async () => {
    fakeWorker()
    draw((node) => <ViewingProvider viewing={VIEWING}>{node}</ViewingProvider>)
    await ready()
    await settle()
    noBox()
    // 보는 중에는 의사랑 PC가 올린 숫자를 본다(uis-helper AC-18113.1): 칸 이름이 '의사랑 자료'다
    expect(within(periodLine()).getByText('의사랑 자료')).toBeTruthy()
  })

  it('AC-11101.8: 데스크 계정이면 합치기 칸이 없다(지금 의사랑 칸과 같음)', async () => {
    fakeWorker()
    draw((node) => <RoleProvider desk>{node}</RoleProvider>)
    await ready()
    await settle()
    noBox()
  })
})

describe('합친 뒤 — 보는 범위가 합친 범위 안 (AC-11109.3 · AC-11111.1 · AC-11102.6 · AC-11116.1 · AC-11112.1)', () => {
  it('AC-11109.3·AC-11111.1·AC-11102.6: 지난달을 덮는 합본을 넣으면 loads 길로 보드를 묻고, 기간 줄은 이 창에 합쳤어요 · 오늘 HH:MM, 칸은 접히고, 비트 칩 · 스냅숏 · 비트 저장은 없다', async () => {
    const { sent } = fakeWorker()
    draw()
    await ready()
    pickLastMonth()
    await waitFor(() => expect(periodSelect().value).toBe('last'))
    expect(sent.some((message) => message.type === 'board')).toBe(false)
    drop([file('가짜_합본.xlsx')])
    await waitFor(() => expect(periodLine().textContent).toMatch(/이 창에 합쳤어요 · 오늘 \d\d:\d\d/))
    expect(sent.filter((message) => message.type === 'uis-merge')).toHaveLength(1)
    // 파일 이름은 Worker로 가지 않는다
    expect(JSON.stringify(sent.find((message) => message.type === 'uis-merge'))).not.toContain('가짜_합본')
    await waitFor(() => expect(sent.some((message) => message.type === 'board' && message.from === NOV.from && message.to === NOV.to)).toBe(true))
    expect(sent.some((message) => message.type === 'split')).toBe(true)
    expect(pageText()).not.toContain('이 창에 불러왔어요')
    await waitFor(() => expect(lookOf(box())).toBe('folded'))
    expect(box().textContent).toContain(umAllHave('지난달'))
    expect(saveUisPlan).toHaveBeenCalledWith(PLAN)
    await settle()
    expect(readSnapshots).not.toHaveBeenCalled()
    expect(saveSnapshots).not.toHaveBeenCalled()
    expect(saveStats).not.toHaveBeenCalled()
    expect(saveInjWeeks).not.toHaveBeenCalled()
    // 저장 뒤 저장 숫자를 다시 읽는다(날 숫자 · 매출)
    await waitFor(() => expect(revenueStore.loadDays.mock.calls.length).toBeGreaterThan(1))
    // 합친 자료로 채우니 빈 글은 없다
    expect(screen.queryByText(UIS_EMPTY_TITLE)).toBeNull()
  })

  it('AC-11110.7·AC-11109.4: 보드가 답하면 카드는 옛 의사랑 글이 아니다(합친 자료 덮개)', async () => {
    fakeWorker()
    draw()
    await ready()
    pickLastMonth()
    await waitFor(() => expect(periodSelect().value).toBe('last'))
    showTab(BOARD_TABS.find((tab) => tab.id === 'patients')!.name)
    await waitFor(() => expect(boardPanel().textContent).toContain(UIS_OLD_NOTE))
    drop([file('가짜_합본.xlsx')])
    await waitFor(() => expect(periodLine().textContent).toContain('이 창에 합쳤어요'))
    await waitFor(() => expect(boardPanel().textContent).not.toContain(UIS_OLD_NOTE))
  })

  it('AC-11116.1: 합친 뒤 보고 탭에 주차별 치료 현황 종이가 보이고 Worker 주차별 묻기를 쓴다', async () => {
    const { sent } = fakeWorker()
    draw()
    await ready()
    pickLastMonth()
    await waitFor(() => expect(periodSelect().value).toBe('last'))
    showTab('보고')
    await settle()
    expect(paperHeading()).toBeNull()
    drop([file('가짜_합본.xlsx')])
    await waitFor(() => expect(paperHeading()).not.toBeNull())
    await waitFor(() => expect(sent.some((message) => message.type === 'inj-week')).toBe(true))
    expect(readInjWeeks).not.toHaveBeenCalled()
  })
})

describe('합친 뒤 — 보는 범위가 합친 범위와 걸침 (AC-11109.4 · AC-11110.7 · AC-11102.6)', () => {
  it('AC-11109.4·AC-11110.7·AC-11102.6: 기본 최근 30일이 11월 합본과 걸치면 일부만 있어요 · 칸은 펼친 채 · 카드는 지금 의사랑 글이다', async () => {
    fakeWorker()
    draw()
    await ready()
    drop([file('가짜_합본.xlsx')])
    await waitFor(() => expect(periodLine().textContent).toContain('일부만 있어요'))
    expect(periodLine().textContent).not.toContain('이 창에 합쳤어요')
    expect(lookOf(box())).toBe('open')
    showTab(BOARD_TABS.find((tab) => tab.id === 'patients')!.name)
    await settle()
    await waitFor(() => expect(boardPanel().textContent).toContain(UIS_OLD_NOTE))
  })
})

// 보고 탭(AC-11110.9): 보고 기간이 보는 기간과 다르면 보고 칸이 그 기간을 Worker에 따로 묻는다. 그 기간이 합친 범위 안이면 위 탭과 같은 합친 자료 모델로 그린다
describe('보고 탭 — 보고 기간이 보는 기간과 다름 (AC-11110.9 · AC-11110.7)', () => {
  const TIME_NOTE = '접수 시각이 의사랑 엑셀에 없어요.'
  const TOP_RX = '가장 많은 치료는 가짜 주사'
  const partOf = (mode: 'preview' | 'stats', id: string, part: 'headline' | 'viz') =>
    document.getElementById(`${mode}-${id}`)?.querySelector(`[data-part="${part}"]`)?.textContent ?? ''
  const reportPer = (name: string) => within(screen.getByRole('group', { name: '보고 기간' })).getByRole('button', { name })

  it('AC-11110.9·AC-11110.7: 보는 기간(최근 30일)이 합친 범위와 걸쳐도 보고 기간(지난달)이 합친 범위 안이면 보고 미리 보기 카드는 위 탭과 같은 합친 자료 모델(덮개 글 · 처방 금액 한 번)이고, 합친 범위 밖 보고 기간은 지금 의사랑 글이다', async () => {
    vi.mocked(readReportTemplates).mockResolvedValue([{ tpl: 'monthly', items: ['c4', 'c74'] }])
    const { sent } = fakeWorker()
    draw()
    await ready()
    showTab('보고')
    await waitFor(() => expect(partOf('preview', 'c74', 'headline')).toContain(UIS_OLD_NOTE))
    drop([file('가짜_합본.xlsx')])
    // 보는 기간은 걸침(지금 의사랑 길), 보고 기간 11월은 Worker에 따로 묻는다
    await waitFor(() => expect(periodLine().textContent).toContain('일부만 있어요'))
    await waitFor(() => expect(sent.some((message) => message.type === 'board' && message.from === NOV.from && message.to === NOV.to)).toBe(true))
    await waitFor(() => expect(partOf('preview', 'c74', 'headline')).toContain(TIME_NOTE))
    expect(partOf('preview', 'c74', 'headline')).not.toContain(UIS_OLD_NOTE)
    await waitFor(() => expect(partOf('preview', 'c4', 'headline')).toContain(TOP_RX))
    // 처방 금액은 처방량 기간 합 한 번(달 합계를 한 번 더 더하지 않음)
    expect(partOf('preview', 'c4', 'viz')).toContain(formatManWon(50_000))
    expect(partOf('preview', 'c4', 'viz')).not.toContain(formatManWon(100_000))
    const shown = { c4: partOf('preview', 'c4', 'headline'), c74: partOf('preview', 'c74', 'headline') }
    // 합친 범위 밖 보고 기간(이번 달 12월)은 지금 의사랑 글 그대로
    fireEvent.click(reportPer('이번 달'))
    await waitFor(() => expect(partOf('preview', 'c74', 'headline')).toContain(UIS_OLD_NOTE))
    // 위 탭을 지난달로 보면 같은 카드 글이다(같은 카드 모델, 새 글 없음)
    pickLastMonth()
    await waitFor(() => expect(periodLine().textContent).toContain('이 창에 합쳤어요'))
    showTab(BOARD_TABS.find((tab) => tab.id === 'revenue')!.name)
    await waitFor(() => expect(partOf('stats', 'c74', 'headline')).toBe(shown.c74))
    await waitFor(() => expect(partOf('stats', 'c4', 'headline')).toBe(shown.c4))
  })
})

describe('저장 실패 · 합본 받기 · 처방 코드 복사 (AC-11112.5 · AC-11113.2 · AC-11101.5)', () => {
  it('AC-11112.5: 저장이 실패하면 그 파일 칩이 저장 못 함 · [다시 저장]이고 합친 상태는 그대로다', async () => {
    fakeWorker()
    vi.mocked(saveUisPlan).mockResolvedValueOnce({ failed: [0] })
    draw()
    await ready()
    pickLastMonth()
    await waitFor(() => expect(periodSelect().value).toBe('last'))
    drop([file('가짜_합본.xlsx')])
    await waitFor(() => expect(box().textContent).toContain('저장 못 함'))
    expect(periodLine().textContent).toContain('이 창에 합쳤어요')
    fireEvent.click(within(box()).getByRole('button', { name: UM_RETRY_SAVE }))
    await waitFor(() => expect(box().textContent).not.toContain('저장 못 함'))
    expect(saveUisPlan).toHaveBeenCalledTimes(2)
  })

  it('AC-11113.2: [의사랑 합본 받기]는 Worker가 만든 바이트를 saveFile에만 넘기고 받은 줄을 보인다(서버 저장 없음)', async () => {
    const { sent } = fakeWorker()
    draw()
    await ready()
    drop([file('가짜_합본.xlsx')])
    await waitFor(() => expect(within(box()).getByRole('button', { name: UM_HAP_BUTTON }).hasAttribute('disabled')).toBe(false))
    vi.mocked(saveUisPlan).mockClear()
    fireEvent.click(within(box()).getByRole('button', { name: UM_HAP_BUTTON }))
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1))
    const [bytes, name] = vi.mocked(saveFile).mock.calls[0]!
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([1, 2, 3]))
    expect(name).toBe(HAPBON_NAME)
    await waitFor(() => expect(box().textContent).toContain(umHapDone(HAPBON_NAME)))
    const asked = sent.find((message) => message.type === 'uis-hapbon') as Extract<StatsWorkerRequest, { type: 'uis-hapbon' }>
    expect(asked.today).toMatch(/^\d{4}-\d\d-\d\d$/)
    expect(asked.nowHm).toMatch(/^\d\d:\d\d$/)
    expect(saveUisPlan).not.toHaveBeenCalled()
  })

  it('AC-11101.5: 처방 목록을 넣은 뒤 [처방 코드 복사]는 코드를 클립보드에 쓰고 통계 탭 알림을 띄운다(처방 목록만이면 통계 메모리 · 보드는 그대로)', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText }, configurable: true })
    const { sent } = fakeWorker(CODES_ONLY)
    draw()
    await ready()
    drop([file('가짜_처방목록.xls')])
    const copy = within(box()).getByRole('button', { name: UM_COPY })
    await waitFor(() => expect(copy.hasAttribute('disabled')).toBe(false))
    fireEvent.click(copy)
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('A100,B200'))
    expect(await screen.findByText(umCopied(2))).toBeTruthy()
    await settle()
    expect(sent.some((message) => message.type === 'board')).toBe(false)
    expect(periodLine().textContent).toContain('아직 넣지 않았어요')
    Reflect.deleteProperty(window.navigator, 'clipboard')
  })

  it('AC-11101.5: 클립보드 쓰기가 거절되면 실패 알림이다', async () => {
    Object.defineProperty(window.navigator, 'clipboard', { value: { writeText: vi.fn(async () => Promise.reject(new Error('막힘'))) }, configurable: true })
    fakeWorker(CODES_ONLY)
    draw()
    await ready()
    drop([file('가짜_처방목록.xls')])
    const copy = within(box()).getByRole('button', { name: UM_COPY })
    await waitFor(() => expect(copy.hasAttribute('disabled')).toBe(false))
    fireEvent.click(copy)
    expect(await screen.findByText('복사하지 못했어요. 다시 눌러 주세요.')).toBeTruthy()
    Reflect.deleteProperty(window.navigator, 'clipboard')
  })
})
