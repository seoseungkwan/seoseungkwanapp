// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
import { readSnapshots } from '@/lib/storage/snapshots'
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
import { PullContext, OFF_PULL, type PullHook } from '@/components/uispull/PullContext'
import { listUisSpans, loadUisSpans } from '@/lib/storage/uisSpans'
import { StatsScreen } from './StatsScreen'

// 통계 탭 의사랑 자료 불러오기 잇기(spec uis-helper REQ-18112 · REQ-18113). 진짜 StatsScreen에 가짜 Worker와 가짜 불러오기 상태(PullContext)를 붙여
// 단추 자리 · 이 PC 자료로 그리기 · 저장본으로 그리기 · 다른 PC 안내를 본다. 의원 · 코드 · 숫자는 모두 이 파일에서 지어낸 값이다. 진짜 Supabase · 의사랑에 붙지 않는다

vi.mock('@/lib/storage/uisSpans', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/uisSpans')>()), loadUisSpans: vi.fn(), listUisSpans: vi.fn() }))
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
const HAPBON_NAME = '의사랑합본_20261101-20261130.xlsx'
const SPLIT_VIEW: RxSplitView = { kind: 'none' } as unknown as RxSplitView
const EMPTY_TOTALS: BoardTotals = { v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
const INJ_READY: InjWeekView = { kind: 'ready', range: NOV, available: ['2026-11'], pages: [] }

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
      if (message.type === 'uis-merge' || message.type === 'uis-store') {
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
const pickLastMonth = () => fireEvent.change(periodSelect(), { target: { value: 'last' } })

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
  vi.mocked(loadUisSpans).mockResolvedValue([])
  vi.mocked(listUisSpans).mockResolvedValue([])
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

const pullOf = (over: Partial<PullHook> = {}): PullHook => ({ ...OFF_PULL, on: true, today: TODAY, link: { ...OFF_PULL.link, state: 'ready', version: '1.1.0' }, attach: vi.fn(() => true), count: () => ({ all: 1, old: 0, fresh: 1 }), start: vi.fn(), ...over })
const withPull = (pull: PullHook) =>
  function Wrapped(node: ReactNode) {
    return <PullContext.Provider value={pull}>{node}</PullContext.Provider>
  }
const pullButtons = () => screen.queryAllByRole('button', { name: '자료 불러오기' })
const SAVED_AT = '2026-12-04T10:12:00Z'
const SAVED_DAY = { schemaVersion: 2, quality: 'valid', day: '2026-12-04', partial: false, totals: { patients: 30, newPatients: 4, returning: 26, unknown: 0 }, rx: [], groups: [], revisit: { cohort: 0, within7: null, within14: null } }
const savedRow = { periodKey: 'q30d', part: 'board', asOf: '2026-12-04', span: { from: '2026-11-05', to: '2026-12-04' }, sig: 's0000000000000000', body: { v: 1, totals: EMPTY_TOTALS }, updatedAt: SAVED_AT }

describe('AC-18112.1 단추 자리', () => {
  it('AC-18112.1 제목 오른쪽과 기간 칸에 [자료 불러오기]가 있고 누르면 지금 보는 기간으로 창이 열린다', async () => {
    fakeWorker()
    // 저장된 날 숫자가 있는 병원(하나도 없으면 가운데 큰 단추가 하나 더 있다)
    vi.mocked(readDays).mockResolvedValue({ rows: [SAVED_DAY], dropped: 0, latest: { at: SAVED_AT, day: SAVED_DAY.day }, fromFile: false } as never)
    const pull = pullOf()
    draw(withPull(pull))
    await ready()
    expect(pullButtons()).toHaveLength(2)
    fireEvent.click(pullButtons()[0]!)
    const dialog = screen.getByRole('dialog', { name: '어느 기간을 불러올까요?' })
    expect(within(dialog).getByRole('button', { name: '지금 보는 기간' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(dialog).getByRole('button', { name: /불러오기 시작/ }))
    expect(pull.start).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-18112.1 불러오기 칸은 시안 글 그대로이고, 이 PC에 불러온 날을 알린다(없으면 그 문장이 없다)', async () => {
    fakeWorker()
    const box = () => (screen.getByRole('region', { name: '불러오기' }).textContent ?? '').replace(/\s+/g, ' ')
    const { unmount } = draw(withPull(pullOf()))
    await ready()
    expect(box()).toContain('원하는 기간을 골라서 불러와요. 이미 불러온 날은 빼고 받아요.')
    expect(box()).not.toContain('불러온 날:')
    unmount()
    const days = (month: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${month}-${String(from + i).padStart(2, '0')}`)
    const index = { v: 1 as const, at: '', months: { '2026-11': { done: days('2026-11', 1, 30), worked: [] }, '2026-12': { done: days('2026-12', 1, 3), worked: [] } } }
    draw(withPull(pullOf({ index })))
    await ready()
    expect(box()).toContain('원하는 기간을 골라서 불러와요. 이미 불러온 날은 빼고 받아요. 불러온 날: 11월 1일 ~ 12월 3일')
  })

  it('AC-18112.1 비트 병원과 체험판(불러오기 꺼짐)은 화면이 그대로다', async () => {
    fakeWorker()
    clinicOverride.view = { ...UIS_VIEW, profile: defaultProfile() }
    draw(withPull(OFF_PULL))
    await ready()
    expect(pullButtons()).toHaveLength(0)
  })

  it('AC-18112.1 손으로 엑셀을 올리는 칸은 접어 두고 누르면 열린다', async () => {
    fakeWorker()
    draw(withPull(pullOf()))
    await ready()
    noBox()
    fireEvent.click(screen.getByRole('button', { name: '엑셀을 직접 올릴게요' }))
    expect(box()).toBeTruthy()
  })
})

describe('AC-18113.5 이 PC 자료로 그리기', () => {
  it('AC-18113.5 탭을 열면 의사랑을 누르지 않고 이 PC 자료를 통계 Worker에 넣어 그린다', async () => {
    const { sent, worker } = fakeWorker()
    const pull = pullOf({ epoch: 1 })
    draw(withPull(pull))
    await ready()
    await waitFor(() => expect(sent.some((message) => message.type === 'uis-store')).toBe(true))
    expect(pull.attach).toHaveBeenCalledWith(worker)
    expect(pull.start).not.toHaveBeenCalled()
    pickLastMonth()
    await waitFor(() => expect(sent.some((message) => message.type === 'board' && message.from === NOV.from)).toBe(true))
    expect(sent.filter((message) => message.type === 'uis-store')).toHaveLength(1)
    // 이 PC 자료는 불러오기가 이미 올렸다: 여기서 다시 저장하지 않는다
    expect(saveUisPlan).not.toHaveBeenCalled()
  })

  it('AC-18112.8 불러오기가 끝나면 고른 기간이 직접 고른 기간으로 보인다', async () => {
    fakeWorker()
    const { rerender } = render(<>{withPull(pullOf())(<StatsScreen hospitalName={HOSPITAL} today={TODAY} />)}</>)
    await ready()
    rerender(<>{withPull(pullOf({ epoch: 1, picked: { from: '2026-11-03', to: '2026-11-20' }, pickedAt: 1 }))(<StatsScreen hospitalName={HOSPITAL} today={TODAY} />)}</>)
    await waitFor(() => expect(periodSelect().value).toBe('custom'))
    expect(periodLine().textContent).toMatch(/11[.\/월 ]+ ?3/)
  })
})

describe('AC-18113.1 다른 PC에서 보기', () => {
  const far = () => pullOf({ link: { ...OFF_PULL.link, state: 'no-helper' } })

  it('AC-18113.1 · .3 도우미가 없는 원장 PC: 저장본을 읽고, 단추는 잠기고 띠가 보인다', async () => {
    fakeWorker()
    vi.mocked(readSnapshots).mockResolvedValue([savedRow] as never)
    draw(withPull(far()))
    await ready()
    await waitFor(() => expect(readSnapshots).toHaveBeenCalled())
    for (const button of pullButtons()) expect(button).toHaveProperty('disabled', true)
    const strip = screen.getByRole('region', { name: '의사랑 PC에서 올린 숫자를 보고 있어요' })
    expect(within(strip).getByRole('button', { name: '의사랑 도우미 받기' })).toBeTruthy()
  })

  it('AC-18113.1 · .2 고른 기간은 올린 기간이면 그리고, 아니면 0이 아니라 볼 수 있는 기간을 알린다', async () => {
    fakeWorker()
    vi.mocked(listUisSpans).mockResolvedValue([{ span: { from: '2026-10-01', to: '2026-10-20' }, savedAt: SAVED_AT }])
    draw(withPull({ ...far(), picked: { from: '2026-09-02', to: '2026-09-20' }, pickedAt: 1 }))
    await ready()
    await waitFor(() => expect(loadUisSpans).toHaveBeenCalledWith({ from: '2026-09-02', to: '2026-09-20' }, undefined))
    const note = await screen.findByText('이 기간은 아직 안 불러왔어요')
    const card = note.closest('section')!
    fireEvent.click(within(card).getByRole('button', { name: '10월 1일 ~ 10월 20일' }))
    await waitFor(() => expect(loadUisSpans).toHaveBeenCalledWith({ from: '2026-10-01', to: '2026-10-20' }, undefined))
  })

  // 의사랑 병원에 비트 안내 상자(저장된 비트 숫자 · 의원 비트 PC)가 뜨던 것
  const noBitText = () => expect(pageText()).not.toContain('비트')
  const span = { from: '2026-10-01', to: '2026-10-20' }
  const mix = { total: { people: 0, visits: 0 }, compared: false, age: [], insurance: [], city: [], town: [] }
  const BIT_BODY = { v: 1, mix: { all: mix, new: mix }, hours: { hours: [], rows: [], unknown: 0, peak: null }, doctors: { kind: 'single' }, sunap: null, sunapDoctors: null, period: null, checks: { noChart: 0, duplicate: 0, noFirst: 0 } }

  it('AC-18113.1 저장된 숫자가 아직 없어도 비트 안내 상자를 보이지 않는다', async () => {
    fakeWorker()
    draw(withPull(far()))
    await ready()
    await waitFor(() => expect(readSnapshots).toHaveBeenCalled())
    await ready()
    noBitText()
  })

  it('AC-18113.1 올려 둔 기간을 그릴 때도 비트 안내 상자가 없다', async () => {
    fakeWorker()
    vi.mocked(readDays).mockResolvedValue({ rows: [SAVED_DAY], dropped: 0, latest: { at: SAVED_AT, day: SAVED_DAY.day }, fromFile: false } as never)
    vi.mocked(listUisSpans).mockResolvedValue([{ span, savedAt: SAVED_AT }])
    vi.mocked(loadUisSpans).mockResolvedValue([
      { span, part: 'bit', asOf: span.to, sig: 's0000000000000000', body: BIT_BODY, updatedAt: SAVED_AT },
      { span, part: 'board', asOf: span.to, sig: 's0000000000000000', body: { v: 1, totals: EMPTY_TOTALS }, updatedAt: SAVED_AT },
    ] as never)
    draw(withPull({ ...far(), picked: span, pickedAt: 1 }))
    await ready()
    await waitFor(() => expect(loadUisSpans).toHaveBeenCalledWith(span, undefined))
    await ready()
    noBitText()
  })

  it('AC-18113.1 저장본이 오래됐거나 확인할 기록이 있어도 비트 글을 붙이지 않는다', async () => {
    fakeWorker()
    const quick = { key: 'q30d', asOf: '2026-12-01', span: { from: '2026-11-02', to: '2026-12-01', prevFrom: '2026-10-03', prevTo: '2026-11-01' }, sig: 's0000000000000000', updatedAt: '2026-12-01T10:12:00Z' }
    vi.mocked(readSnapshots).mockResolvedValue([
      { ...quick, part: 'bit', body: { ...BIT_BODY, checks: { noChart: 0, duplicate: 3, noFirst: 2 } } },
      { ...quick, part: 'board', body: { v: 1, totals: EMPTY_TOTALS } },
    ] as never)
    draw(withPull(far()))
    await ready()
    await waitFor(() => expect(pageText()).toContain('12월 1일'))
    noBitText()
  })

  it('AC-18113.4 카드 아래에 아직 채울 수 없는 카드를 실제 수와 까닭으로 모아 보인다. 비트 병원에는 없다', async () => {
    fakeWorker()
    const quick = { key: 'q30d', asOf: '2026-12-04', span: { from: '2026-11-05', to: '2026-12-04', prevFrom: '2026-10-06', prevTo: '2026-11-04' }, sig: 's0000000000000000', updatedAt: SAVED_AT }
    const caps = { time: false, dx: false, dose: true, stay: false, receivable: false, nextRsv: true, pay: true, rxAmount: true, payNote: '', rxMonths: [], rsvGap: 0 }
    vi.mocked(readSnapshots).mockResolvedValue([
      { ...quick, part: 'bit', body: BIT_BODY },
      { ...quick, part: 'board', body: { v: 1, totals: EMPTY_TOTALS, uis: { caps, asOf: '2026-12-04', misses: [] } } },
    ] as never)
    const { unmount } = draw(withPull(far()))
    const box = await screen.findByRole('region', { name: '아직 채울 수 없는 카드' })
    const text = (box.textContent ?? '').replace(/\s+/g, ' ')
    for (const part of ['12개', '0으로 보이지 않게 이렇게 따로 알려 드려요', '환자가 머문 시간', '접수·수납 시각이 의사랑 엑셀에 없어요.']) expect(text).toContain(part)
    expect(within(box).getAllByRole('listitem')).toHaveLength(6)
    unmount()
    clinicOverride.view = { ...UIS_VIEW, profile: defaultProfile() }
    draw(withPull(OFF_PULL))
    await ready()
    expect(screen.queryByRole('region', { name: '아직 채울 수 없는 카드' })).toBeNull()
  })

  it('AC-18113.1 저장본을 못 읽으면 의사랑 글 하나로만 알린다', async () => {
    fakeWorker()
    vi.mocked(readSnapshots).mockRejectedValue(new Error('x'))
    draw(withPull(far()))
    await ready()
    await waitFor(() => expect(pageText()).toContain('E-UIS-SPAN'))
    expect(pageText().split('E-UIS-SPAN')).toHaveLength(2)
    noBitText()
  })

  it('AC-18113.3 관리자가 보는 중이면 불러오기 단추와 도우미 받기가 없다', async () => {
    fakeWorker()
    draw((node) => <ViewingProvider viewing={VIEWING}>{withPull(OFF_PULL)(node)}</ViewingProvider>)
    await ready()
    expect(pullButtons()).toHaveLength(0)
    const strip = await screen.findByRole('region', { name: '의사랑 PC에서 올린 숫자를 보고 있어요' })
    expect(within(strip).queryByRole('button', { name: '의사랑 도우미 받기' })).toBeNull()
  })
})
