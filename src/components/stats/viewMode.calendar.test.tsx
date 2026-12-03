// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { AdminRowsError, readAdminRows, type AdminRowKind } from '@/lib/storage/adminRows'
import { listAllDay, listCalendarCounts, listCalendarSlots, loadCalendarSettings } from '@/lib/storage/calendar'
import { loadGoal, saveGoal } from '@/lib/storage/goals'
import { readInjGroupChoice, saveInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeeks, saveInjWeeks } from '@/lib/storage/injWeeks'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { readCoverage, readDays } from '@/lib/storage/stats'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import type { ChromeRuntimeLike } from '@/types/bridge'
import { DEFAULT_CAL_SETTINGS, type CalAllDay, type CalCountRow, type CalSettings, type CalSlotRow } from '@/types/calendar'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import { createStatsWorker } from '@/workers/statsClient'
import { StatsScreen } from './StatsScreen'

// 다른 의원 보는 중 통계 '예약' 칸의 다시 예약·예약 빈자리 (spec stats-snapshot REQ-4206 AC-4206.5·AC-4206.6, design.md '5. 예약 탭', ADR-046 바뀜).
// viewMode.test.tsx의 준비 코드를 옮겨 왔다(그 파일의 보는 중 예약 시험은 TASK-4가 고친다). 화면을 ViewingProvider viewing={가짜 의원} 안에서 그려
// 예약 칸이 readAdminRows('calendar_counts'·'calendar_slots'·'calendar_allday')만 부르고, 다시 예약 칸·그 설명·예약 빈자리가 그 병원 화면(viewing={null},
// 차트번호 있는 줄)과 같은 값으로 보이는지 본다. 저장 코드·Worker·chrome.runtime은 모두 가짜다. 의원·시행자·차트번호는 모두 지어낸 값이다

vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn(), readMonths: vi.fn(), readCoverage: vi.fn(), saveStats: vi.fn() }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(), addRxPick: vi.fn(), removeRxPick: vi.fn(), clearRxPicks: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn(), saveStatsRxGroups: vi.fn(), StatsRxGroupStoreError: class extends Error {} }))
vi.mock('@/workers/statsClient', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/workers/statsClient')>()), createStatsWorker: vi.fn() }))
const revenueStore = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), monthCodes: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => revenueStore) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
vi.mock('@/lib/storage/sunap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/sunap')>()),
  loadSunapSettings: vi.fn(),
  listSunapDays: vi.fn(),
}))
vi.mock('@/lib/storage/calendar', () => ({ listCalendarCounts: vi.fn(), loadCalendarSettings: vi.fn(), listCalendarSlots: vi.fn(), listAllDay: vi.fn() }))
vi.mock('@/lib/storage/adminRows', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/adminRows')>()), readAdminRows: vi.fn() }))
vi.mock('@/lib/storage/goals', () => ({ loadGoal: vi.fn(), saveGoal: vi.fn() }))
vi.mock('@/lib/storage/injWeeks', () => ({ readInjWeeks: vi.fn(), saveInjWeeks: vi.fn(), readInjWeekMarks: vi.fn() }))
vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice: vi.fn(), saveInjGroupChoice: vi.fn() }))

const TODAY = '2026-11-13' // 대상 = 10-30까지 · 빈자리 기간 = 09-18 ~ 11-12
const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
const CAL_FROM = '2025-12-01' // 이번 달을 넣은 최근 12달 첫날
const OCC_FROM = '2026-09-18'
const OCC_TO = '2026-11-12'
const REBOOK_NOTE = '다시 예약 = 와서 치료받은 환자 가운데 14일 안에 같은 시행자 예약이 또 잡힌 비율(최근 12달)'
const SETTINGS: CalSettings = {
  ...DEFAULT_CAL_SETTINGS,
  staff: [
    { id: 'ga', name: '가짜○○', mark: '가', color: 'blueberry' },
    { id: 'na', name: '가짜△△', mark: '나', color: 'basil' },
  ],
}

// 예약 수: admin_rows('calendar_counts')가 주는 DB 칸 모양과 같은 줄의 CalCountRow(viewMode.test.tsx와 같다)
const COUNT_DB = [
  { day: '2026-10-02', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'auto', auto: 'came', orig_day: null },
  { day: '2026-10-05', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'cancel', auto: null, orig_day: '2026-10-03' },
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

// 그 병원 화면이 읽는 다시 예약·빈자리 줄(차트번호 있음). 가짜○○: 다섯 명이 와서 셋이 14일 안에 다시 잡음 → 60%, 가짜△△: 둘만 와서 '—'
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
  slot('2026-10-01', '91001', 'ga', 'came'),
  slot('2026-10-05', '91001', 'ga', 'auto', 660),
  slot('2026-10-02', '91002', 'ga', 'came'),
  slot('2026-10-09', '91002', 'ga', 'auto', 720),
  slot('2026-10-03', '91003', 'ga', 'came'),
  slot('2026-10-10', '91003', 'ga', 'auto', 780),
  slot('2026-10-06', '91004', 'ga', 'came'),
  slot('2026-10-07', '91005', 'ga', 'came', 840),
  slot('2026-10-07', '92001', 'na', 'came'),
  slot('2026-10-08', '92002', 'na', 'came'),
  slot('2026-11-02', '92003', 'na', 'came', 900),
]
const REBOOKED = new Set(['91001', '91002', '91003'])
// 같은 줄을 admin_calendar_rows가 주는 모양으로(차트번호 대신 DB가 센 charted·rebook)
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
  rebook: s.status === 'came' && REBOOKED.has(s.chart ?? ''),
}))
// 휴무: 그 병원 화면 줄과 admin_rows('calendar_allday') 줄(메모 줄은 버린다)
const OFFS: CalAllDay[] = [{ id: 'off-1', day: '2026-10-20', type: 'off', memo: null, staffId: 'na', staffName: '가짜△△' }]
const ALLDAY_DB = [
  { id: 'off-1', day: '2026-10-20', type: 'off', memo: null, staff_id: 'na', staff_name: '가짜△△', part: null },
  { id: 'memo-1', day: '2026-10-21', type: 'memo', memo: '가짜 종일 메모', staff_id: null, staff_name: null, part: null },
]
const DB: Partial<Record<AdminRowKind, readonly Record<string, unknown>[]>> = { calendar_counts: COUNT_DB, calendar_slots: SLOT_DB, calendar_allday: ALLDAY_DB }
const answerOf = (kind: AdminRowKind) => (DB[kind] ?? []).map((row) => ({ hospitalId: VIEWING.hospitalId, row: { ...row } }))
/** 그 종류만 실패시킨다(나머지는 DB 칸 모양 답) */
const failing = (kind: AdminRowKind, error: unknown) =>
  vi.mocked(readAdminRows).mockImplementation(async (k) => {
    if (k === kind) throw error
    return answerOf(k)
  })

/** chrome.runtime을 가짜로(그 병원 화면은 통로를 찾는다) */
function stubChrome() {
  const connect = vi.fn(() => ({
    postMessage: vi.fn(),
    disconnect: vi.fn(),
    onMessage: { addListener: vi.fn() },
    onDisconnect: { addListener: vi.fn() },
  }))
  vi.stubGlobal('chrome', { runtime: { connect } as unknown as ChromeRuntimeLike })
}

const draw = (viewing: Viewing | null) =>
  render(
    <ViewingProvider viewing={viewing}>
      <StatsScreen hospitalName="가짜내의원" today={TODAY} />
    </ViewingProvider>,
  )
const TABS_NAME = '통계 나눠 보기'
const tabNamed = (name: string) => (accessible: string) => accessible === name || accessible.startsWith(`${name}, `)
/** '예약' 탭을 고르고 예약 카드 */
function calendarCard() {
  const bar = screen.queryByRole('tablist', { name: TABS_NAME })
  if (bar !== null) {
    const tab = within(bar).getByRole('tab', { name: tabNamed('예약') })
    if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab)
  }
  return document.getElementById('stats-calendar')!
}
const calendarShown = () => waitFor(() => expect(within(calendarCard()).queryByText(/나눠 보기$/)).toBeTruthy())
const values = (tr: Element) => [...tr.querySelectorAll('th, td')].map((cell) => (cell.querySelector('[data-n]') ?? cell).textContent?.trim())
/** 시행자별 표 줄(머리 줄 포함) */
const staffRows = () => [...within(calendarCard()).getByText('시행자별').parentElement!.querySelector('table')!.querySelectorAll('tr')].map(values)
const occupancySection = () => within(calendarCard()).queryByRole('heading', { name: '예약 빈자리' })?.closest('section') ?? null

beforeEach(() => {
  for (const fn of [readDays, readCoverage, readRxPicks, listStatsRxGroups, createStatsWorker]) vi.mocked(fn).mockReset()
  vi.mocked(readDays).mockResolvedValue({ rows: [], dropped: 0, latest: null, fromFile: false })
  vi.mocked(readCoverage).mockResolvedValue([])
  vi.mocked(readRxPicks).mockResolvedValue([])
  vi.mocked(listStatsRxGroups).mockResolvedValue([])
  vi.mocked(loadSunapSettings).mockReset().mockResolvedValue({ blockGroup: null, ptGroup: null, kinds: DEFAULT_RSV_KINDS })
  vi.mocked(listSunapDays).mockReset().mockResolvedValue([])
  for (const fn of [listCalendarCounts, loadCalendarSettings, listCalendarSlots, listAllDay, readAdminRows]) vi.mocked(fn).mockReset()
  vi.mocked(listCalendarCounts).mockResolvedValue(COUNT_ROWS)
  vi.mocked(loadCalendarSettings).mockResolvedValue(SETTINGS)
  vi.mocked(listCalendarSlots).mockResolvedValue(CHART_SLOTS)
  vi.mocked(listAllDay).mockResolvedValue(OFFS)
  vi.mocked(readAdminRows).mockImplementation(async (kind) => answerOf(kind))
  vi.mocked(loadGoal).mockReset().mockResolvedValue({ visits: null, newPatients: null, revenue: null })
  vi.mocked(saveGoal).mockReset()
  for (const fn of Object.values(revenueStore)) fn.mockReset()
  revenueStore.loadDays.mockResolvedValue([])
  revenueStore.codeTotals.mockResolvedValue([])
  revenueStore.monthCodes.mockResolvedValue([])
  vi.mocked(readInjWeeks).mockReset().mockResolvedValue([])
  vi.mocked(saveInjWeeks).mockReset()
  vi.mocked(readInjGroupChoice).mockReset().mockResolvedValue(null)
  vi.mocked(saveInjGroupChoice).mockReset().mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('통계: 보는 중 예약 칸 다시 예약·빈자리 읽기 (AC-4206.5)', () => {
  it("AC-4206.5: 예약 칸은 readAdminRows로 같은 12달 'calendar_counts'·'calendar_slots'와 빈자리 기간 'calendar_allday'를 보는 의원으로 읽고 calendar_appts 읽기는 부르지 않는다", async () => {
    stubChrome()
    draw(VIEWING)
    await calendarShown()
    await waitFor(() => expect(occupancySection()).not.toBeNull())
    const calls = vi.mocked(readAdminRows).mock.calls.map((call) => call.slice(0, 4))
    expect(calls.sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([
      ['calendar_allday', [VIEWING.hospitalId], OCC_FROM, OCC_TO],
      ['calendar_counts', [VIEWING.hospitalId], CAL_FROM, TODAY],
      ['calendar_slots', [VIEWING.hospitalId], CAL_FROM, TODAY],
    ])
    expect(listCalendarCounts).not.toHaveBeenCalled()
    expect(listCalendarSlots).not.toHaveBeenCalled()
    expect(listAllDay).not.toHaveBeenCalled()
  })

  it("AC-4206.5: 'calendar_slots' 함수가 DB에 없으면(missing) 예약 빈자리 칸이 없고 다시 예약은 '—'이며 예약 수 표는 그대로다", async () => {
    stubChrome()
    failing('calendar_slots', new AdminRowsError('가짜 없음', { missing: true }))
    draw(VIEWING)
    await calendarShown()
    expect(occupancySection()).toBeNull()
    expect(staffRows().map((r) => [r[0], r[1], r[8]])).toEqual([
      ['시행자', '예약', '다시 예약'],
      ['(가) 가짜○○', '2', '—'],
      ['(나) 가짜△△', '0', '—'],
      ['합계', '2', ''],
    ])
  })

  it('AC-4206.5: 다시 예약·빈자리 줄의 그 밖 실패는 예약 빈자리만 오류 카드이고 다시 예약은 —, 예약 수 표는 그대로다', async () => {
    stubChrome()
    failing('calendar_allday', new AdminRowsError('가짜 실패'))
    draw(VIEWING)
    await calendarShown()
    await waitFor(() => expect(occupancySection()).not.toBeNull())
    expect(within(occupancySection()!).getByRole('alert')).toBeTruthy()
    expect(staffRows().map((r) => r[8])).toEqual(['다시 예약', '—', '—', ''])
  })
})

describe('통계: 보는 중에도 다시 예약·예약 빈자리가 그 병원 화면과 같다 (AC-4206.6)', () => {
  it("AC-4206.6: 시행자 표 '다시 예약' 칸과 그 설명, '예약 빈자리' 카드가 보이고 값이 그 병원 화면(차트번호 줄)과 같다", async () => {
    stubChrome()
    draw(null)
    await calendarShown()
    await waitFor(() => expect(occupancySection()).not.toBeNull())
    const ownTable = staffRows()
    const ownOccupancy = occupancySection()!.textContent
    expect(readAdminRows).not.toHaveBeenCalled()
    cleanup()

    draw(VIEWING)
    await calendarShown()
    await waitFor(() => expect(occupancySection()).not.toBeNull())
    const table = staffRows()
    expect(table[0]!.slice(-3)).toEqual(['안 옴율', '다시 예약', '12달 예약 수'])
    expect(table.slice(1).map((r) => [r[0], r[8]])).toEqual([
      ['(가) 가짜○○', '60%'],
      ['(나) 가짜△△', '—'],
      ['합계', ''],
    ])
    expect(table).toEqual(ownTable)
    expect(within(calendarCard()).getByText(REBOOK_NOTE)).toBeTruthy()
    expect(occupancySection()!.textContent).toBe(ownOccupancy)
    expect(within(occupancySection()!).getByRole('group', { name: '시행자' })).toBeTruthy()
  })

  it('AC-4206.6: 보는 중 예약 칸 글에 차트번호·메모가 없다', async () => {
    stubChrome()
    draw(VIEWING)
    await calendarShown()
    await waitFor(() => expect(occupancySection()).not.toBeNull())
    const text = calendarCard().textContent ?? ''
    for (const word of ['91001', '92001', '가짜 종일 메모']) expect(text, word).not.toContain(word)
  })
})
