// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClinicProfileView } from '@/components/clinic/useClinicProfile'
import { BOARD_TABS } from '@/components/stats/board/registry'
import { StatsScreen } from '@/components/stats/StatsScreen'
import { statsRange } from '@/components/stats/view'
import { eachDay } from '@/lib/analytics/dates'
import { loadGoal } from '@/lib/storage/goals'
import { readCoverage, readDays } from '@/lib/storage/stats'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { listSunapDays, loadSunapSettings } from '@/lib/storage/sunap'
import { listCalendarCounts, loadCalendarSettings } from '@/lib/storage/calendar'
import { readUisPeriods } from '@/lib/storage/uisarang'
import { DEFAULT_CAL_SETTINGS } from '@/types/calendar'
import { DEFAULT_HOURS, type EmrKind } from '@/types/clinicProfile'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import { DEFAULT_RSV_KINDS } from '@/types/sunap'
import type { UisAgePayload, UisPeriodRow, UisRxPayload } from '@/types/uisarang'

// 통계 탭 의사랑 의원 화면 잇기(specs/uisarang-upload REQ-8812, 시안 docs/mockups/uisarang-upload ?s=stats·?s=stats-gap).
// 통계 화면(StatsScreen = 새 탭 틀, spec stats-board AC-10025.3 · AC-10027.4)을 그려 비트 불러오기 칸이 없음 · 의사랑 엑셀 칸이 환자 탭 첫 묶음 앞임 ·
// 빈 글을 본다. 옛 통계 틀(StatsSections) 칸 글은 틀을 지우며(AC-10027.8) 새 틀 카드 모델 시험이 본다.
// 비트 의원은 지금 그대로임(AC-8812.9)도 같은 그림으로 본다. 저장 읽기는 모두 가짜이고 숫자·이름·코드는 이 파일에서 지어낸 값이다

const clinic = vi.hoisted(() => ({ view: null as unknown }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: () => clinic.view }))
vi.mock('@/lib/storage/uisarang', () => ({ readUisPeriods: vi.fn() }))
vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn(), readMonths: vi.fn(), readCoverage: vi.fn(), saveStats: vi.fn() }))
vi.mock('@/lib/storage/rxPicks', () => ({ readRxPicks: vi.fn(() => new Promise(() => undefined)), addRxPick: vi.fn(), removeRxPick: vi.fn(), clearRxPicks: vi.fn() }))
vi.mock('@/lib/storage/statsRxGroups', () => ({ listStatsRxGroups: vi.fn(), saveStatsRxGroups: vi.fn(), StatsRxGroupStoreError: class extends Error {} }))
const revenueStore = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), monthCodes: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => revenueStore) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))
vi.mock('@/lib/storage/sunap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/storage/sunap')>()),
  loadSunapSettings: vi.fn(),
  listSunapDays: vi.fn(),
}))
vi.mock('@/lib/storage/calendar', () => ({
  listCalendarCounts: vi.fn(),
  loadCalendarSettings: vi.fn(),
  listCalendarSlots: vi.fn(async () => []),
  listAllDay: vi.fn(async () => []),
  listAppts: vi.fn(async () => []),
}))
vi.mock('@/lib/storage/goals', () => ({ loadGoal: vi.fn(), saveGoal: vi.fn() }))
vi.mock('@/workers/statsClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/workers/statsClient')>()),
  createStatsWorker: vi.fn(() => ({ postMessage: vi.fn(), terminate: vi.fn(), onmessage: null, onerror: null, onmessageerror: null })),
}))

const TODAY = '2026-11-27' // 금요일
const HOSPITAL = '가짜가나의원'
const R7 = statsRange(TODAY, '7d') // 11월 20일 ~ 11월 26일
const CLOSED = '2026-11-22' // 일요일 휴진
const WORKED = eachDay(R7.current).filter((ymd) => ymd !== CLOSED)
// 환자 카드 내원 구성의 옛 도우미 안내(REQ-8818 AC-8818.1) — 의사랑 날 줄은 first90이 없어 비트 길이면 늘 뜨는 글이다
const MIX_OLD_NOTE = '지금은 재진에 90일초진이 들어 있어요. 새 도우미(0.7.0)로 다시 불러오면 따로 보여요.'

// 의사랑 날 줄: 90일초진(first90)이 없다 — 비트 길이면 '확인 불가'와 도우미 안내가 뜨는 모양이다
const day = (ymd: string): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial: false,
  totals: { patients: 10, newPatients: 2, returning: 8, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: 0, within7: null, within14: null },
})

const rxRow = (ymd: string): UisPeriodRow<UisRxPayload> => ({
  kind: 'rx',
  from: ymd,
  to: ymd,
  payload: { v: 1, rows: [{ code: 'MT30', name: '가짜 도수 30분', qty: 2, amount: 160000 }], total: 160000 },
  updatedAt: '2026-11-26T10:05:00Z',
})
const ageRow = (ymd: string): UisPeriodRow<UisAgePayload> => ({
  kind: 'age',
  from: ymd,
  to: ymd,
  payload: { v: 1, patients: 10, newPatients: 2, bands: [0, 1, 1, 1, 1, 2, 2, 1, 1, 0], newBands: [0, 0, 0, 1, 0, 1, 0, 0, 0, 0] },
  updatedAt: '2026-11-26T10:05:00Z',
})

const profileView = (emr: EmrKind, state: ClinicProfileView['state'] = 'ready'): ClinicProfileView => ({
  state,
  profile: { displayName: null, phone: null, address: null, honorific: '원장님', hours: [...DEFAULT_HOURS], closedDates: [], staff: [], logoPath: null, emr },
  saved: true,
  signupName: HOSPITAL,
  signupPhone: null,
  name: HOSPITAL,
  logoDataUrl: null,
  reload: () => undefined,
})

beforeEach(() => {
  vi.mocked(readUisPeriods).mockReset()
  vi.mocked(readUisPeriods).mockImplementation((async (kind: 'rx' | 'age') => (kind === 'rx' ? WORKED.map(rxRow) : WORKED.map(ageRow))) as typeof readUisPeriods)
  vi.mocked(loadGoal).mockReset()
  vi.mocked(loadGoal).mockResolvedValue({ visits: null, newPatients: null, revenue: null })
  for (const fn of Object.values(revenueStore)) fn.mockReset()
  revenueStore.loadDays.mockResolvedValue([])
  revenueStore.codeTotals.mockResolvedValue([])
  revenueStore.monthCodes.mockResolvedValue([])
})

afterEach(() => {
  cleanup()
})

// ── 통계 화면(StatsScreen): 불러오기 칸 · 의사랑 엑셀 칸 자리 · 빈 글 (AC-8812.1·AC-8812.9 · stats-board AC-10025.3) ──
const SAVED_AT = { at: '2026-11-26T10:05:00Z', source: 'uisarang' as const } // 19:05
const R30 = statsRange(TODAY, '30d')
type Read = Awaited<ReturnType<typeof readDays>>
const readOf = (rows: DayPayload[], latest: Read['latest']): Read => ({ rows, dropped: 0, latest, fromFile: false })

function screenReads(saved: boolean, source: 'uisarang' | 'bit' = 'uisarang') {
  vi.mocked(readDays).mockReset()
  vi.mocked(readDays).mockImplementation(async (range: DateRange) => (saved && range.from === R30.current.from ? readOf(WORKED.map(day), { ...SAVED_AT, source }) : readOf([], null)))
  vi.mocked(readCoverage).mockReset()
  vi.mocked(readCoverage).mockResolvedValue(saved ? [{ from: '2026-11-01', to: '2026-11-26' }] : [])
  vi.mocked(listStatsRxGroups).mockReset()
  vi.mocked(listStatsRxGroups).mockResolvedValue([])
  vi.mocked(loadSunapSettings).mockReset()
  vi.mocked(loadSunapSettings).mockResolvedValue({ blockGroup: null, ptGroup: null, kinds: DEFAULT_RSV_KINDS })
  vi.mocked(listSunapDays).mockReset()
  vi.mocked(listSunapDays).mockResolvedValue([])
  vi.mocked(listCalendarCounts).mockReset()
  vi.mocked(listCalendarCounts).mockResolvedValue([])
  vi.mocked(loadCalendarSettings).mockReset()
  vi.mocked(loadCalendarSettings).mockResolvedValue(DEFAULT_CAL_SETTINGS)
}
const drawScreen = () => render(<StatsScreen hospitalName={HOSPITAL} today={TODAY} />)
// 새 탭 틀(탭 줄 '통계 탭')이 그려지고 날 숫자 읽기가 끝남
const shown = () =>
  waitFor(() => {
    expect(screen.getByRole('tablist', { name: '통계 탭' })).toBeTruthy()
    expect(screen.queryByText('불러오는 중')).toBeNull()
  })
// 비트·파일 불러오기 칸(불러오기 줄 · 파일 칸)이 있는지
const pickerShown = () => screen.queryByRole('region', { name: '불러오기' }) !== null || document.querySelector('input[type="file"]') !== null
const tabOf = (id: string) => {
  const name = BOARD_TABS.find((tab) => tab.id === id)!.name
  return within(screen.getByRole('tablist', { name: '통계 탭' }))
    .getAllByRole('tab')
    .find((tab) => (tab.textContent ?? '').startsWith(`${name} `))!
}
// 탭 틀 패널(고른 탭이 가리키는 것)
const boardPanel = () => {
  const selected = within(screen.getByRole('tablist', { name: '통계 탭' }))
    .getAllByRole('tab')
    .find((tab) => tab.getAttribute('aria-selected') === 'true')!
  return screen.getAllByRole('tabpanel').find((panel) => panel.getAttribute('aria-labelledby') === selected.id)!
}

describe('통계 화면 · 의사랑 의원 (AC-8812.1 · AC-10025.3)', () => {
  beforeEach(() => {
    clinic.view = profileView('uisarang')
  })

  it('AC-8812.1·AC-10025.3·AC-10027.4: 비트·파일 불러오기 칸과 [이 기간 불러오기]가 없고, 의사랑 엑셀 칸은 환자 탭 첫 묶음 앞이며 지금 기간으로 처방·나이대 줄을 읽는다', async () => {
    screenReads(true)
    drawScreen()
    await shown()
    expect(pickerShown()).toBe(false)
    expect(screen.queryByRole('button', { name: '이 기간 불러오기' })).toBeNull()
    expect(document.body.textContent).not.toContain('아직 올린 의사랑 엑셀이 없어요')
    fireEvent.click(tabOf('patients'))
    const lead = await screen.findByRole('region', { name: '의사랑 엑셀' })
    const firstGroup = boardPanel().querySelector('section[aria-labelledby]')
    expect(firstGroup).not.toBeNull()
    expect(lead.compareDocumentPosition(firstGroup!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 의사랑 엑셀 칸이 하는 일(나이대 · 묶음별 처방량)은 그대로: 지금 기간(최근 30일)의 처방·나이대 줄을 읽는다
    const span = { from: R30.current.from, to: R30.current.to }
    await waitFor(() => expect(readUisPeriods).toHaveBeenCalledWith('rx', span))
    expect(readUisPeriods).toHaveBeenCalledWith('age', span)
  })

  it('AC-8812.2·AC-8818.1·AC-10027.4: 저장된 의사랑 숫자로 그린 환자 탭에 내원 구성 옛 도우미 안내가 없다', async () => {
    screenReads(true)
    drawScreen()
    await shown()
    fireEvent.click(tabOf('patients'))
    await screen.findByRole('region', { name: '의사랑 엑셀' })
    expect(document.body.textContent).not.toContain(MIX_OLD_NOTE)
  })

  it('AC-8812.1·AC-11116.2: 저장된 숫자가 없으면 화면 글자 빈 글 둘(합치기 칸에 맞춘 새 글)이고 비트 빈 글은 없다', async () => {
    screenReads(false)
    drawScreen()
    await shown()
    await waitFor(() => expect(screen.getByText('아직 올린 의사랑 엑셀이 없어요')).toBeTruthy())
    expect(screen.getByText('위 칸에 의사랑 엑셀을 넣으면 숫자가 채워져요.')).toBeTruthy()
    expect(document.body.textContent).not.toContain('아직 저장된 통계가 없어요')
    expect(pickerShown()).toBe(false)
  })
})

describe('통계 화면 · 비트 의원은 지금 그대로 (AC-8812.9)', () => {
  it('AC-8812.9: 비트 의원은 고르기 칸이 있고 빈 글은 지금 글이며 의사랑 엑셀 칸 · 읽기가 없다', async () => {
    clinic.view = profileView('bit')
    screenReads(false)
    drawScreen()
    await shown()
    expect(pickerShown()).toBe(true)
    await waitFor(() => expect(screen.getByText('아직 저장된 통계가 없어요')).toBeTruthy())
    expect(document.body.textContent).not.toContain('아직 올린 의사랑 엑셀이 없어요')
    fireEvent.click(tabOf('patients'))
    expect(screen.queryByRole('region', { name: '의사랑 엑셀' })).toBeNull()
    expect(readUisPeriods).not.toHaveBeenCalled()
  })
})
