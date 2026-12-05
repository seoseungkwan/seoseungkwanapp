// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { AdminRowsError, readAdminRows, type AdminRowKind } from '@/lib/storage/adminRows'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians } from '@/lib/storage/boardTables'
import { listAllDay, listAppts, listCalendarCounts, listCalendarSlots, loadCalendarSettings } from '@/lib/storage/calendar'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { loadGoal } from '@/lib/storage/goals'
import { readInjGroupChoice, saveInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks } from '@/lib/storage/injWeeks'
import { loadInventory } from '@/lib/storage/inventory'
import { readReportTemplates } from '@/lib/storage/reportTemplates'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { readSnapshots } from '@/lib/storage/snapshots'
import { createStaffStore } from '@/lib/storage/staff'
import { readCoverage, readDays } from '@/lib/storage/stats'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import type { ChromeRuntimeLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS, type CalAllDay, type CalCountRow, type CalSettings, type CalSlotRow } from '@/types/calendar'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { BOARD_TABS, itemById } from './board/registry'
import { StatsScreen } from './StatsScreen'

// 다른 의원 보는 중 통계 예약 숫자(spec stats-snapshot REQ-4206 AC-4206.5·AC-4206.6 → stats-board TASK-21 새 탭 틀, ADR-046).
// 화면을 ViewingProvider viewing={가짜 의원} 안에서 그려 예약 숫자가 readAdminRows('calendar_counts'·'calendar_slots'·'calendar_allday')만 부르고,
// 예약을 쓰는 카드(사람 탭 61~64 · 진료 운영 탭 93 · 94)가 그 병원 화면(viewing={null}, 차트번호 있는 줄)과 같은 글이며 차트번호 · 메모가 없는지 본다.
// 저장 코드 · Worker · chrome.runtime은 모두 가짜다. 의원 · 시행자 · 차트번호는 모두 지어낸 값이다. 진짜 Supabase에 붙지 않는다

vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn(), readMonths: vi.fn(), readCoverage: vi.fn(), saveStats: vi.fn() }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(), addRxPick: vi.fn(), removeRxPick: vi.fn(), clearRxPicks: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn(), saveStatsRxGroups: vi.fn(), StatsRxGroupStoreError: class extends Error {} }))
vi.mock('@/workers/statsClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/workers/statsClient')>()), createStatsWorker: vi.fn() }))
const revenueStore = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), monthCodes: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => revenueStore) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
vi.mock('@/lib/storage/sunap', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/sunap')>()), loadSunapSettings: vi.fn(), listSunapDays: vi.fn() }))
vi.mock('@/lib/storage/calendar', () => ({ listCalendarCounts: vi.fn(), loadCalendarSettings: vi.fn(), listCalendarSlots: vi.fn(), listAllDay: vi.fn(), listAppts: vi.fn() }))
vi.mock('@/lib/storage/adminRows', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/adminRows')>()), readAdminRows: vi.fn() }))
vi.mock('@/lib/storage/goals', () => ({ loadGoal: vi.fn(), saveGoal: vi.fn() }))
vi.mock('@/lib/storage/injWeeks', () => ({ readInjWeeks: vi.fn(), saveInjWeeks: vi.fn(), readInjWeekMarks: vi.fn() }))
vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice: vi.fn(), saveInjGroupChoice: vi.fn() }))
vi.mock('@/lib/storage/snapshots', () => ({ readSnapshots: vi.fn(), saveSnapshots: vi.fn(), readSnapshotMarks: vi.fn(), SnapshotStoreError: class extends Error {} }))
vi.mock('@/lib/storage/reportTemplates', () => ({ readReportTemplates: vi.fn(), saveReportTemplate: vi.fn() }))
vi.mock('@/lib/storage/uisarang', () => ({ saveUisPlan: vi.fn(), readUisHave: vi.fn(), readUisPeriods: vi.fn() }))
vi.mock('@/lib/storage/doctorLines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/doctorLines')>()),
  readDoctorLines: vi.fn(),
  addDoctorLine: vi.fn(),
  removeDoctorLine: vi.fn(),
}))
vi.mock('@/lib/storage/boardTables', () => ({ loadAdCosts: vi.fn(), loadDoctorGoals: vi.fn(), loadGroupGoals: vi.fn(), readPeerMedians: vi.fn() }))
vi.mock('@/lib/storage/staff', () => ({ createStaffStore: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))

const TODAY = '2026-11-13' // 빈자리 기간 = 09-18 ~ 11-12
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
const CAL_FROM = '2025-12-01' // 이번 달을 넣은 최근 12달 첫날
const OCC_FROM = '2026-09-18'
const OCC_TO = '2026-11-12'
const SETTINGS: CalSettings = {
  ...DEFAULT_CAL_SETTINGS,
  staff: [
    { id: 'ga', name: '가짜○○', mark: '가', color: 'blueberry' },
    { id: 'na', name: '가짜△△', mark: '나', color: 'basil' },
  ],
}
// 예약을 쓰는 카드(사람 탭 61~64 · 진료 운영 탭 93 · 94)
// 치료사 카드 61~64는 뺐다(stats-board AC-10032.1) — 예약을 쓰는 카드는 93 · 94
const CAL_CARDS = ['c93', 'c94'] as const

// 예약 수: admin_rows('calendar_counts')가 주는 DB 칸 모양과 같은 줄의 CalCountRow
const COUNT_DB = [
  { day: '2026-10-20', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'auto', auto: 'came', orig_day: null },
  { day: '2026-10-25', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'cancel', auto: null, orig_day: '2026-10-23' },
  { day: '2026-11-03', staff_id: 'na', staff_name: '가짜△△', kind_id: 'eswt', kind_name: '충격파', status: 'noshow', auto: null, orig_day: null },
]
const COUNT_ROWS: CalCountRow[] = COUNT_DB.map((r) => ({
  day: r.day,
  staffId: r.staff_id,
  staffName: r.staff_name,
  kindId: r.kind_id,
  kindName: r.kind_name,
  status: r.status as CalCountRow['status'],
  auto: r.auto as CalCountRow['auto'],
  origDay: r.orig_day,
  gMoved: false,
}))
// 그 병원 화면이 읽는 다시 예약 · 빈자리 줄(차트번호 있음)
const slot = (day: string, chart: string, staffId: 'ga' | 'na', status: CalSlotRow['status'], start = 600): CalSlotRow => ({
  day,
  staffId,
  staffName: staffId === 'ga' ? '가짜○○' : '가짜△△',
  kindId: 'dosu',
  kindName: '도수',
  status,
  auto: null,
  start,
  len: 30,
  chart,
})
const CHART_SLOTS: CalSlotRow[] = [
  slot('2026-10-15', '91001', 'ga', 'came'),
  slot('2026-10-19', '91001', 'ga', 'auto', 660),
  slot('2026-10-16', '91002', 'ga', 'came'),
  slot('2026-10-23', '91002', 'ga', 'auto', 720),
  slot('2026-10-17', '91003', 'ga', 'came'),
  slot('2026-10-20', '91004', 'ga', 'came', 840),
  slot('2026-10-21', '92001', 'na', 'came'),
  slot('2026-11-02', '92003', 'na', 'came', 900),
]
const REBOOKED = new Set(['91001', '91002'])
// 같은 줄을 admin_calendar_rows가 주는 모양으로(차트번호 대신 DB가 센 charted · rebook)
const SLOT_DB = CHART_SLOTS.map((s) => ({
  day: s.day,
  staff_id: s.staffId,
  staff_name: s.staffName,
  kind_id: s.kindId,
  kind_name: s.kindName,
  status: s.status,
  auto: s.auto,
  start_min: s.start,
  len_min: s.len,
  charted: true,
  rebook: s.status === 'came' && REBOOKED.has(s.chart ?? '') && CHART_SLOTS.some((o) => o.chart === s.chart && o.day > s.day),
}))
const OFFS: CalAllDay[] = [{ id: 'off-1', day: '2026-10-20', type: 'off', memo: null, staffId: 'na', staffName: '가짜△△' }]
const ALLDAY_DB = [
  { id: 'off-1', day: '2026-10-20', type: 'off', memo: null, staff_id: 'na', staff_name: '가짜△△', part: null },
  { id: 'memo-1', day: '2026-10-21', type: 'memo', memo: '가짜 종일 메모', staff_id: null, staff_name: null, part: null },
]
const DB: Partial<Record<AdminRowKind, readonly Record<string, unknown>[]>> = { calendar_counts: COUNT_DB, calendar_slots: SLOT_DB, calendar_allday: ALLDAY_DB }
const answerOf = (kind: AdminRowKind) => (DB[kind] ?? []).map((row) => ({ hospitalId: VIEWING.hospitalId, row: { ...row } }))

function stubChrome() {
  const connect = vi.fn(() => ({ postMessage: vi.fn(), disconnect: vi.fn(), onMessage: { addListener: vi.fn() }, onDisconnect: { addListener: vi.fn() } }))
  vi.stubGlobal('chrome', { runtime: { connect } as unknown as ChromeRuntimeLike })
}

const draw = (viewing: Viewing | null) =>
  render(
    <ViewingProvider viewing={viewing}>
      <StatsScreen hospitalName="가짜내의원" today={TODAY} />
    </ViewingProvider>,
  )
const tabBar = () => screen.getByRole('tablist', { name: '통계 탭' })
const showTab = (id: string) => {
  const name = BOARD_TABS.find((tab) => tab.id === id)!.name
  const tab = within(tabBar()).getAllByRole('tab').find((one) => (one.textContent ?? '').startsWith(`${name} `))!
  if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab)
}
/** 예약 카드 글: 카드가 든 탭을 고르고 그 카드 글(읽는 중이 끝날 때까지 기다린다) */
async function cardTexts(): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  for (const id of CAL_CARDS) {
    showTab(itemById(id)!.tab)
    await waitFor(() => {
      const card = document.getElementById(`stats-${id}`)
      expect(card).not.toBeNull()
      expect(card!.textContent).not.toContain('읽는 중')
    })
    out[id] = document.getElementById(`stats-${id}`)!.textContent ?? ''
  }
  return out
}
const adminCalls = () =>
  vi
    .mocked(readAdminRows)
    .mock.calls.map((call) => call.slice(0, 4))
    .filter((call) => String(call[0]).startsWith('calendar_'))
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])))

beforeEach(() => {
  vi.mocked(readDays).mockResolvedValue({ rows: [], dropped: 0, latest: null, fromFile: false })
  vi.mocked(readCoverage).mockResolvedValue([])
  vi.mocked(readRxPicks).mockResolvedValue([])
  vi.mocked(listStatsRxGroups).mockResolvedValue([])
  vi.mocked(readDoctorLines).mockResolvedValue([])
  vi.mocked(loadSunapSettings).mockResolvedValue({ blockGroup: null, ptGroup: null, kinds: DEFAULT_RSV_KINDS })
  vi.mocked(listSunapDays).mockResolvedValue([])
  vi.mocked(listCalendarCounts).mockResolvedValue(COUNT_ROWS)
  vi.mocked(loadCalendarSettings).mockResolvedValue(SETTINGS)
  vi.mocked(listCalendarSlots).mockResolvedValue(CHART_SLOTS)
  vi.mocked(listAllDay).mockResolvedValue(OFFS)
  vi.mocked(listAppts).mockResolvedValue([])
  vi.mocked(readAdminRows).mockImplementation(async (kind) => answerOf(kind))
  vi.mocked(loadGoal).mockResolvedValue({ visits: null, newPatients: null, revenue: null })
  for (const fn of Object.values(revenueStore)) fn.mockReset()
  revenueStore.loadDays.mockResolvedValue([])
  revenueStore.codeTotals.mockResolvedValue([])
  revenueStore.monthCodes.mockResolvedValue([])
  vi.mocked(readInjWeeks).mockResolvedValue([])
  vi.mocked(readInjGroupChoice).mockResolvedValue(null)
  vi.mocked(saveInjGroupChoice).mockResolvedValue(undefined)
  vi.mocked(readSnapshots).mockResolvedValue([])
  vi.mocked(readReportTemplates).mockResolvedValue([])
  vi.mocked(loadAdCosts).mockResolvedValue([])
  vi.mocked(loadDoctorGoals).mockResolvedValue([])
  vi.mocked(loadGroupGoals).mockResolvedValue([])
  vi.mocked(readPeerMedians).mockResolvedValue([])
  // 직원 · 재고는 두 화면 모두 없음(보는 중은 읽지 않고, 그 병원 화면은 읽기 실패) — 예약 카드만 견준다
  vi.mocked(loadInventory).mockResolvedValue('failed')
  vi.mocked(createStaffStore).mockImplementation(() => {
    throw new Error('가짜 직원 저장소 없음')
  })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('통계: 보는 중 예약 숫자 읽기 (AC-4206.5 · AC-10025.2)', () => {
  it("AC-4206.5·AC-10025.2: 예약 숫자는 readAdminRows로 같은 12달 'calendar_counts'·'calendar_slots'와 빈자리 기간 'calendar_allday'를 보는 의원으로 읽고 calendar_appts 읽기(예약 줄 · board 예약 여섯 칸 포함)는 부르지 않는다", async () => {
    stubChrome()
    draw(VIEWING)
    await waitFor(() => expect(adminCalls()).toHaveLength(3))
    expect(adminCalls()).toEqual([
      ['calendar_allday', [VIEWING.hospitalId], OCC_FROM, OCC_TO],
      ['calendar_counts', [VIEWING.hospitalId], CAL_FROM, TODAY],
      ['calendar_slots', [VIEWING.hospitalId], CAL_FROM, TODAY],
    ])
    await cardTexts()
    expect(listCalendarCounts).not.toHaveBeenCalled()
    expect(listCalendarSlots).not.toHaveBeenCalled()
    expect(listAllDay).not.toHaveBeenCalled()
    expect(listAppts).not.toHaveBeenCalled()
    expect(createStatsWorker).not.toHaveBeenCalled()
  })

  it("AC-4206.5: 'calendar_slots' 함수가 DB에 없어도(missing) 예약 수 카드(93 · 94)는 그대로 그린다", async () => {
    stubChrome()
    vi.mocked(readAdminRows).mockImplementation(async (kind) => {
      if (kind === 'calendar_slots') throw new AdminRowsError('가짜 없음', { missing: true })
      return answerOf(kind)
    })
    draw(VIEWING)
    const texts = await cardTexts()
    cleanup()
    vi.mocked(readAdminRows).mockImplementation(async (kind) => answerOf(kind))
    draw(VIEWING)
    const whole = await cardTexts()
    expect(texts.c93).toBe(whole.c93)
    expect(texts.c94).toBe(whole.c94)
  })
})

describe('통계: 보는 중에도 예약 카드가 그 병원 화면과 같다 (AC-4206.6 · AC-10025.2)', () => {
  it('AC-4206.6·AC-10025.2·AC-10032.1: 예약을 쓰는 카드(93 · 94)의 글이 그 병원 화면(차트번호 줄)과 같다', async () => {
    stubChrome()
    draw(null)
    const own = await cardTexts()
    expect(readAdminRows).not.toHaveBeenCalled()
    cleanup()

    draw(VIEWING)
    const viewing = await cardTexts()
    expect(viewing).toEqual(own)
  })

  it('AC-4206.6: 보는 중 화면 글에 차트번호 · 종일 메모가 없다', async () => {
    stubChrome()
    draw(VIEWING)
    await cardTexts()
    const text = document.body.textContent ?? ''
    for (const word of ['91001', '92001', '가짜 종일 메모']) expect(text, word).not.toContain(word)
  })
})
