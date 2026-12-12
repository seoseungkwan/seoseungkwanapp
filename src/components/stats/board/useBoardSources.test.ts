// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClinicProfileView } from '@/components/clinic/useClinicProfile'
import type { StatsCalendarShown } from '@/components/stats/sections/CalendarSection'
import type { StatsGoalsShown } from '@/components/stats/sections/GoalSection'
import type { StatsSunapShown } from '@/components/stats/sections/SunapSection'
import type { StatsRxGroupsView } from '@/components/stats/useStatsRxGroups'
import type { WideDays } from '@/components/stats/useWideDays'
import { rangeOf } from '@/components/stats/view'
import { loadAdCosts, loadDoctorGoals, loadGroupGoals, readPeerMedians } from '@/lib/storage/boardTables'
import { listAppts } from '@/lib/storage/calendar'
import { loadInventory } from '@/lib/storage/inventory'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { createRevenueStore } from '@/lib/storage/revenue'
import { createStaffStore } from '@/lib/storage/staff'
import type { BoardTotals } from '@/lib/analytics/board'
import type { DayPayload } from '@/types/payload'
import type { SavedRevenueDay } from '@/types/revenue'
import type { StatsRxGroup } from '@/types/rxGroups'
import type { BitSectionsView, DoctorLines, RxSplitView } from '@/types/stats'
import type { UisCaps } from '@/types/uisMerge'
import { boardPeriod } from './periods'
import { boardSources, reportSources, useBoardSources, type BoardSourceParts, type BoardSourcesInput } from './useBoardSources'

// 화면 자료 모으기(spec stats-board TASK-21, design.md §2): 통계 화면이 이미 부른 훅들(useStatsData · useStatsRevenue · useStatsCalendar ·
// useStatsGoals · useStatsSunap · useWideDays · useSavedSnapshot · useStatsRxGroups · useClinicProfile)의 값과 새 표 넷(boardTables)을 BoardSources 하나로.
// 서버 · 비트는 모두 가짜다(진짜 서버에 묻지 않는다)

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/boardTables', () => ({
  loadAdCosts: vi.fn(),
  loadDoctorGoals: vi.fn(),
  loadGroupGoals: vi.fn(),
  readPeerMedians: vi.fn(),
}))
vi.mock('@/lib/storage/calendar', () => ({ listAppts: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn() }))
vi.mock('@/lib/storage/staff', () => ({ createStaffStore: vi.fn() }))

const TODAY = '2026-12-05'
const PERIOD = boardPeriod({ key: 'q30d' }, { today: TODAY, savedAt: null })
const RANGE = rangeOf(TODAY, '30d', false)
const GROUP: StatsRxGroup = { id: 'g1', name: '가짜도수', codes: ['DS060'], sortOrder: 0 }
const emptyBoardTotals = (): BoardTotals => ({ v: 1, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null })

function day(ymd: string, patients: number): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients: 1, returning: patients - 1, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 1, within7: 0, within14: 0 },
  }
}
function sale(date: string, total: number): SavedRevenueDay {
  return {
    date,
    visits: 1,
    newPatients: 0,
    returnVisits: 1,
    total,
    insurer: null,
    noncovered: null,
    copay: null,
    otherTotal: null,
    cash: null,
    card: null,
    transfer: null,
    receivableIn: null,
    unconfirmed: false,
    splitUnconfirmed: false,
    dayCodes: false,
  }
}

const BIT: Extract<BitSectionsView, { kind: 'ready' }> = {
  kind: 'ready',
  mix: { all: { kind: 'none' }, new: { kind: 'none' } } as never,
  hours: { kind: 'none' } as never,
  doctors: { kind: 'single' },
  sunap: undefined,
  dropoff: [],
  values: [],
  doctorRx: { kind: 'one' },
}
const LINES: DoctorLines = { fresh: [{ name: '가짜 만든 줄', codes: ['DS060'] }], dose: [] }
const SPLIT: RxSplitView = {
  kind: 'split',
  split: { from: '2026-11-05', to: '2026-12-04', visits: 3, patients: 2, newPatients: 1, returning: 1, lines: [], invalidCodes: 0 },
  days: [],
  text: '',
  headline: '',
}

const readyProfile = (emr: ClinicProfileView['profile']['emr']): ClinicProfileView =>
  ({ state: 'ready', profile: { ...defaultProfile(), emr }, saved: true, signupName: '', signupPhone: null, name: '', logoDataUrl: null, reload: () => undefined }) as ClinicProfileView
const GROUPS: StatsRxGroupsView = {
  state: 'ready',
  groups: [GROUP],
  suggested: false,
  saving: false,
  saveFailed: false,
  reread: () => undefined,
  save: async () => true,
  forLoad: async () => [],
}
const WIDE: WideDays = { state: 'ready', days: [day('2026-10-01', 5), day('2026-11-10', 6)], retry: () => undefined }
const CAL: StatsCalendarShown = { rows: [], today: TODAY, onReread: () => undefined }
const GOALS: StatsGoalsShown = { today: TODAY, goal: 'reading', revenue: 'reading', onReread: () => undefined, onSave: async () => undefined }
const SUNAP: StatsSunapShown = { closed: 'reading', groups: 'reading', onReread: () => undefined }

function parts(over: Partial<BoardSourceParts> = {}): BoardSourceParts {
  return {
    period: PERIOD,
    hospitalName: '가짜의원',
    profile: readyProfile('bit'),
    days: [day('2026-11-10', 9), day('2026-11-20', 7)],
    wide: WIDE,
    revenue: { state: 'ready', days: [sale('2026-11-10', 1000)], codes: [], monthCodes: [], noDayCodes: false },
    range: RANGE,
    lastDay: '2026-12-04',
    groups: GROUPS,
    sunap: SUNAP,
    calendar: CAL,
    goals: GOALS,
    bit: BIT,
    checks: { noChart: 1, duplicate: 0, noFirst: 0 },
    split: SPLIT,
    lines: LINES,
    report: null,
    totals: null,
    months: {},
    helperVersion: '0.18.0',
    ...over,
  }
}
const EXTRAS = { server: { adCosts: [], doctorGoals: [], groupGoals: [], peers: null }, staff: null, schedule: null, inventory: null }

describe('AC-10025.1 boardSources — 지금 훅 값 → BoardSources', () => {
  it('AC-10025.1: 기간 · 병원 이름 · 비트 칸(섹션 답 → 저장본 bit 몸 모양, 확인 건수 함께) · 처방별 신환·재진 · 원장님별 진료와 만든 줄 · 메모리 값(wide)을 옮긴다', () => {
    const src = boardSources(parts(), EXTRAS)
    expect(src.period).toBe(PERIOD)
    expect(src.clinic.name).toBe('가짜의원')
    expect(src.bit).toEqual({ v: 1, mix: BIT.mix, hours: BIT.hours, doctors: BIT.doctors, sunap: null, sunapDoctors: null, period: null, checks: { noChart: 1, duplicate: 0, noFirst: 0 } })
    expect(src.split).toEqual(SPLIT.kind === 'split' ? SPLIT.split : null)
    expect(src.doctorRx).toEqual({ kind: 'one' })
    expect(src.lines).toBe(LINES)
    expect(src.wide).toEqual({ v: 1, dropoff: [], values: [] })
  })

  it('AC-10025.1: 비트 답이 없으면 비트 칸 · wide · 원장님별 진료는 null이다', () => {
    const src = boardSources(parts({ bit: null, split: null, lines: null }), EXTRAS)
    expect(src.bit).toBeNull()
    expect(src.wide).toBeNull()
    expect(src.doctorRx).toBeNull()
    expect(src.split).toBeNull()
  })

  it('AC-10025.1: 날 숫자는 12달 저장된 날(useWideDays)과 보는 기간 날(useStatsData)을 날마다 하나로 합친다(같은 날은 보는 기간 값)', () => {
    const src = boardSources(parts(), EXTRAS)
    expect(src.days?.map((row) => [row.day, row.totals.patients])).toEqual([
      ['2026-10-01', 5],
      ['2026-11-10', 9],
      ['2026-11-20', 7],
    ])
  })

  it('AC-10025.1: 매출을 다 읽었으면 지금 매출 셈 입력(RevenueInput: 기간 · 끝난 날 · 처방 묶음)이고, 읽는 중 · 실패면 null이다', () => {
    const src = boardSources(parts(), EXTRAS)
    expect(src.revenue).toEqual({ range: RANGE, lastDay: '2026-12-04', days: [sale('2026-11-10', 1000)], codes: [], monthCodes: [], groups: [GROUP], noDayCodes: false })
    expect(boardSources(parts({ revenue: { state: 'reading', days: [], codes: [], monthCodes: [], noDayCodes: false } }), EXTRAS).revenue).toBeNull()
    expect(boardSources(parts({ revenue: null }), EXTRAS).revenue).toBeNull()
  })

  it('AC-10025.3: EMR은 비트 · 의사랑 그대로, 이지스 · 그 밖은 other이고, 진료시간은 병원 정보를 다 읽었을 때만이다', () => {
    expect(boardSources(parts({ profile: readyProfile('uisarang') }), EXTRAS).clinic.emr).toBe('uisarang')
    expect(boardSources(parts({ profile: readyProfile('egis') }), EXTRAS).clinic.emr).toBe('other')
    expect(boardSources(parts({ profile: readyProfile('bit') }), EXTRAS).clinic.hours).toEqual(defaultProfile().hours)
    const loading = { ...readyProfile('bit'), state: 'loading' } as ClinicProfileView
    expect(boardSources(parts({ profile: loading }), EXTRAS).clinic).toEqual({ name: '가짜의원', emr: 'bit', hours: null })
  })

  it('AC-10025.1: 처방 묶음은 다 읽었을 때만, 도우미 판은 0.18.0 이상이면 board 참이다', () => {
    expect(boardSources(parts(), EXTRAS).rxGroups).toEqual([GROUP])
    expect(boardSources(parts({ groups: { ...GROUPS, state: 'reading' } }), EXTRAS).rxGroups).toEqual([])
    expect(boardSources(parts({ helperVersion: '0.18.0' }), EXTRAS).helper).toEqual({ version: '0.18.0', board: true })
    expect(boardSources(parts({ helperVersion: '0.17.2' }), EXTRAS).helper).toEqual({ version: '0.17.2', board: false })
    expect(boardSources(parts({ helperVersion: null }), EXTRAS).helper).toEqual({ version: null, board: false })
  })

  it('AC-10007.4: 합계(이 기기 Worker 답 또는 저장본 board 줄)와 12달 m 열쇠 합계를 그대로 싣는다', () => {
    const totals: BoardTotals = emptyBoardTotals()
    const months = { '2026-11': totals }
    const src = boardSources(parts({ totals, months }), EXTRAS)
    expect(src.totals).toBe(totals)
    expect(src.months).toBe(months)
  })

  it('AC-10025.1: 서버 표 넷 · 직원 · 근무표 · 재고는 받은 그대로다', () => {
    const extras = {
      server: { adCosts: [{ month: '2026-11', amount: 10 }], doctorGoals: [], groupGoals: [{ grp: 't1', weekly: 3 }], peers: [] },
      staff: [],
      schedule: null,
      inventory: [],
    }
    const src = boardSources(parts(), extras)
    expect(src.server).toBe(extras.server)
    expect(src.staff).toEqual([])
    expect(src.inventory).toEqual([])
  })
})

// 원장님 고르기 목록(AC-10027.6): board 합계 원장님 줄('d:' + 코드)마다 같은 기간 같은 셈(접수 원장님 내원 · 신환)이 한 줄만 맞는 이름을
// 비트 칸 원장님 표 → board 합계 원장님 이름 표 차례로 찾고, 못 찾으면 docLabel(숫자만 5자리 넘는 코드는 '원장님 ' 앞말) 글이다
describe('AC-10027.6 원장님 고르기 목록 이름', () => {
  const doc = (code: string, visits: number, newPatients: number) => ({ key: `d:${code}`, now: { visits, newPatients, revenue: null }, prev: null })
  const row = (label: string, visits: number, newPatients: number) => ({ label, patients: visits, newPatients, visits, amount: 0, perVisit: null, share: null })
  const person = (name: string, visits: number, newPatients: number) => ({ name, patients: visits, newPatients, visits, days: 1, amount: null, nonPay: null })
  const totalsOf = (docs: ReturnType<typeof doc>[], people: ReturnType<typeof person>[] = []): BoardTotals =>
    ({
      ...emptyBoardTotals(),
      summary: { peer: null, week: null, docs },
      people: { docs: people, rx: {}, long: null, hours: { docs: [], rx: {} }, once: { all: [], rx: {} }, inj: [], staff: [] },
    }) as unknown as BoardTotals
  const tableBit = (rows: ReturnType<typeof row>[]): Extract<BitSectionsView, { kind: 'ready' }> => ({ ...BIT, doctors: { kind: 'table', rows, total: row('합계', 0, 0) } })

  it('AC-10027.6: 비트 칸 원장님 표에서 같은 내원 · 신환인 줄의 이름을 쓴다(코드만 보이지 않음)', () => {
    const totals = totalsOf([doc('01', 30, 5), doc('123456', 12, 2)])
    const bit = tableBit([row('가짜김원장', 30, 5), row('가짜이원장', 12, 2), row('진료의 미지정', 4, 0)])
    expect(boardSources(parts({ totals, bit }), EXTRAS).doctors).toEqual([
      { code: '01', name: '가짜김원장' },
      { code: '123456', name: '가짜이원장' },
    ])
  })

  it('AC-10027.6: 비트 칸 표에 없으면 board 합계 원장님 이름 표, 둘 다 없으면 docLabel 글이다', () => {
    const totals = totalsOf([doc('01', 30, 5), doc('07', 3, 0), doc('123456', 12, 2)], [person('가짜박원장', 3, 0), person('진료의 미지정', 30, 5)])
    const bit = tableBit([row('가짜김원장', 30, 5)])
    expect(boardSources(parts({ totals, bit }), EXTRAS).doctors).toEqual([
      { code: '01', name: '가짜김원장' },
      { code: '07', name: '가짜박원장' },
      { code: '123456', name: '원장님 123456' },
    ])
  })

  it('AC-10027.6: 같은 셈이 두 줄 이상이면(어느 분인지 모름) 이름을 붙이지 않고 docLabel 글이다', () => {
    const totals = totalsOf([doc('01', 10, 1), doc('02', 10, 1)])
    const bit = tableBit([row('가짜김원장', 10, 1), row('가짜이원장', 10, 1)])
    expect(boardSources(parts({ totals, bit }), EXTRAS).doctors).toEqual([
      { code: '01', name: '01' },
      { code: '02', name: '02' },
    ])
  })
})

describe('AC-10021 reportSources — 보고 기간 자료', () => {
  it('AC-10025.1: 보고 기간이 보는 기간과 같으면 그대로, 다르면 기간 · 합계 · 매출을 보고 기간 것으로 바꾸고 보는 기간에만 맞는 비트 칸은 비운다', () => {
    const main = boardSources(parts(), EXTRAS)
    expect(reportSources(main, PERIOD, { totals: null, revenue: null })).toBe(main)
    const last = boardPeriod({ key: 'last' }, { today: TODAY, savedAt: null })
    const totals = emptyBoardTotals()
    const src = reportSources(main, last, { totals, revenue: null })
    expect(src.period).toBe(last)
    expect(src.totals).toBe(totals)
    expect(src.revenue).toBeNull()
    expect(src.bit).toBeNull()
    expect(src.split).toBeNull()
    expect(src.doctorRx).toBeNull()
    expect(src.days).toBe(main.days)
  })
})

const CAPS: UisCaps = { time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false, pay: true, rxAmount: true, payNote: '', rxMonths: [] }

describe('AC-11110.1 · AC-11110.9 합친 의사랑 자료(uis)', () => {
  it('AC-11110.1: boardSources는 새 입력 uis를 그대로 BoardSources.uis로 넘기고, 없으면 null이다', () => {
    const uis = { caps: CAPS }
    expect(boardSources(parts({ profile: readyProfile('uisarang'), uis }), EXTRAS).uis).toBe(uis)
    expect(boardSources(parts({ profile: readyProfile('uisarang'), uis: null }), EXTRAS).uis).toBeNull()
    expect(boardSources(parts(), EXTRAS).uis).toBeNull()
  })

  it('AC-11110.9: 보고 기간이 보는 기간과 같으면 uis 그대로(위 탭과 같은 카드 모델), 다르면 그 기간 것(own.uis, 없으면 null)', () => {
    const uis = { caps: CAPS }
    const main = boardSources(parts({ profile: readyProfile('uisarang'), uis }), EXTRAS)
    expect(reportSources(main, PERIOD, { totals: null, revenue: null }).uis).toBe(uis)
    const last = boardPeriod({ key: 'last' }, { today: TODAY, savedAt: null })
    expect(reportSources(main, last, { totals: null, revenue: null }).uis).toBeNull()
    const own = { caps: { ...CAPS, pay: false } }
    expect(reportSources(main, last, { totals: null, revenue: null, uis: own }).uis).toBe(own)
  })
})

// ── 훅 ──────────────────────────────────────────────────

const staffStore = {
  listPayMonths: vi.fn(),
  listPayLines: vi.fn(),
  loadSettings: vi.fn(),
  listMembers: vi.fn(),
  listPlans: vi.fn(),
  listChanges: vi.fn(),
  listLeaves: vi.fn(),
}
const revenueStore = { loadDays: vi.fn() }

function input(over: Partial<BoardSourcesInput> = {}): BoardSourcesInput {
  // 훅 시험은 비트 칸과 상관없어 섹션 답 없이(모으기가 가짜 섹션 모양을 읽지 않게)
  return { ...parts({ bit: null, split: null, lines: null }), snapTotals: null, loads: 0, board: null, own: true, peerKey: 'q30d', ...over }
}

beforeEach(() => {
  vi.mocked(loadAdCosts).mockResolvedValue([{ month: '2026-11', amount: 500000 }])
  vi.mocked(loadDoctorGoals).mockResolvedValue([{ month: '2026-12', doctor: '가짜원장', visits: 100, newPatients: null, revenue: null }])
  vi.mocked(loadGroupGoals).mockResolvedValue([{ grp: 't0000000000000001', weekly: 40 }])
  vi.mocked(readPeerMedians).mockResolvedValue([{ metric: 'visits', median: 900, n: 7 }])
  vi.mocked(listAppts).mockResolvedValue([])
  vi.mocked(loadInventory).mockResolvedValue({ categories: [], items: [] })
  staffStore.listPayMonths.mockResolvedValue([])
  staffStore.listPayLines.mockResolvedValue([])
  staffStore.loadSettings.mockResolvedValue({ leaveBasis: 'hire', leftover: 'pay', payItems: [] })
  staffStore.listMembers.mockResolvedValue([])
  staffStore.listPlans.mockResolvedValue([])
  staffStore.listChanges.mockResolvedValue([])
  staffStore.listLeaves.mockResolvedValue([])
  vi.mocked(createStaffStore).mockReturnValue(staffStore as never)
  revenueStore.loadDays.mockResolvedValue([])
  vi.mocked(createRevenueStore).mockReturnValue(revenueStore as never)
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('AC-10025.1 useBoardSources — 새 표 넷 · Worker 합계 · 89', () => {
  it('AC-10025.1: 광고비 · 원장님 목표(이름 열쇠) · 묶음 주 목표(groupKey) · 기간 열쇠의 비슷한 병원 가운데값을 읽어 그대로 싣는다', async () => {
    const { result } = renderHook(() => useBoardSources(input()))
    await waitFor(() => expect(result.current.sources.server.peers).not.toBeNull())
    expect(result.current.sources.server).toEqual({
      adCosts: [{ month: '2026-11', amount: 500000 }],
      doctorGoals: [{ month: '2026-12', doctor: '가짜원장', visits: 100, newPatients: null, revenue: null }],
      groupGoals: [{ grp: 't0000000000000001', weekly: 40 }],
      peers: [{ metric: 'visits', median: 900, n: 7 }],
    })
    expect(readPeerMedians).toHaveBeenCalledWith(expect.anything(), 'q30d')
  })

  it('AC-10025.1: 기간 열쇠가 없으면(직접 고른 기간) 가운데값을 읽지 않고 null이다. 표 읽기가 실패하면 빈 목록이다', async () => {
    vi.mocked(loadAdCosts).mockRejectedValue(new Error('가짜 실패'))
    const { result } = renderHook(() => useBoardSources(input({ peerKey: null })))
    await waitFor(() => expect(result.current.sources.server.groupGoals).toHaveLength(1))
    expect(result.current.sources.server.adCosts).toEqual([])
    expect(result.current.sources.server.peers).toBeNull()
    expect(readPeerMedians).not.toHaveBeenCalled()
  })

  it('AC-10007.4: 이 기기에서 불러왔으면 Worker board에 기간 · 견줄 기간 · 오늘 · 예약 여섯 칸을 묻고 그 답이 합계다', async () => {
    const totals = emptyBoardTotals()
    const board = vi.fn().mockResolvedValue(totals)
    vi.mocked(listAppts).mockResolvedValue([
      { chart: '12345', day: '2026-11-20', staffId: 's1', kindId: 'k1', status: 'done', auto: false, origDay: null, gMoved: false, createdAt: '2026-11-01T00:00:00Z' } as never,
    ])
    const { result } = renderHook(() => useBoardSources(input({ loads: 1, board })))
    await waitFor(() => expect(result.current.sources.totals).toBe(totals))
    expect(listAppts).toHaveBeenCalledWith(expect.anything(), PERIOD.prev!.from, PERIOD.range.to)
    const asked = board.mock.calls[0]![0]
    expect(asked).toMatchObject({ from: PERIOD.range.from, to: PERIOD.range.to, previous: PERIOD.prev, today: TODAY })
    expect(asked.appts).toHaveLength(1)
    expect(Object.keys(asked.appts[0]).sort()).toEqual(['chart', 'day', 'kind', 'made', 'staff', 'state'])
  })

  it('AC-10007.4: 이 기기에서 안 불러왔으면 Worker에 묻지 않고 저장본 board 합계를 싣는다', async () => {
    const board = vi.fn()
    const snapTotals = emptyBoardTotals()
    const { result } = renderHook(() => useBoardSources(input({ loads: 0, board, snapTotals })))
    expect(result.current.sources.totals).toBe(snapTotals)
    await act(async () => {})
    expect(board).not.toHaveBeenCalled()
    expect(listAppts).not.toHaveBeenCalled()
  })

  it('AC-10027.3: 이 기기에서 불러왔어도 Worker board 답이 null이면(기간 · 비교 기간이 불러온 범위 밖) 그 기간 저장본 합계로 그리고 출처를 저장본으로 둔다', async () => {
    const board = vi.fn().mockResolvedValue(null)
    const snapTotals = emptyBoardTotals()
    const { result } = renderHook(() => useBoardSources(input({ loads: 1, board, snapTotals })))
    await waitFor(() => expect(board).toHaveBeenCalled())
    await waitFor(() => expect(result.current.sources.totals).toBe(snapTotals))
    expect(result.current.fromSaved).toBe(true)
  })

  it('AC-10027.3: Worker 답이 있으면 그 답이고 출처는 이 기기다. 저장본 합계도 없으면 null이다', async () => {
    const totals = emptyBoardTotals()
    const answer = vi.fn().mockResolvedValue(totals)
    const saved = emptyBoardTotals()
    const { result } = renderHook(() => useBoardSources(input({ loads: 1, board: answer, snapTotals: saved })))
    await waitFor(() => expect(result.current.sources.totals).toBe(totals))
    expect(result.current.fromSaved).toBe(false)
    const nothing = vi.fn().mockResolvedValue(null)
    const none = renderHook(() => useBoardSources(input({ loads: 1, board: nothing, snapTotals: null })))
    await waitFor(() => expect(nothing).toHaveBeenCalled())
    await act(async () => {})
    expect(none.result.current.sources.totals).toBeNull()
    expect(none.result.current.fromSaved).toBe(false)
  })

  it('AC-10025.1: 89 올해 누적은 작년 1월 1일 ~ 어제 저장된 매출을 따로 읽어 올해 · 작년 같은 때 합을 넘긴다', async () => {
    revenueStore.loadDays.mockResolvedValue([sale('2025-03-01', 300), sale('2025-12-10', 999), sale('2026-02-01', 1000), sale('2026-12-04', 50)])
    const { result } = renderHook(() => useBoardSources(input()))
    await waitFor(() => expect(result.current.data.slices.summary.ytd.kind).toBe('ok'))
    expect(revenueStore.loadDays).toHaveBeenCalledWith({ from: '2025-01-01', to: '2026-12-04' })
    const ytd = result.current.data.slices.summary.ytd
    if (ytd.kind !== 'ok') throw new Error('ytd 없음')
    expect(ytd.now).toBe(1050)
    expect(ytd.prev).toBe(300)
  })

  it('AC-10025.2: 관리자 보는 중(own 거짓)이면 직원 · 근무표 · 재고를 읽지 않고 null이다', async () => {
    const { result } = renderHook(() => useBoardSources(input({ own: false })))
    await waitFor(() => expect(result.current.sources.server.peers).not.toBeNull())
    expect(createStaffStore).not.toHaveBeenCalled()
    expect(loadInventory).not.toHaveBeenCalled()
    expect(result.current.sources.staff).toBeNull()
    expect(result.current.sources.inventory).toBeNull()
  })

  it('AC-11110.1: 훅은 새 입력 uis를 그대로 넘겨 모은 자료의 notes.uisCaps가 그 caps다(없으면 지금 그대로)', async () => {
    const uis = { caps: CAPS }
    const { result } = renderHook(() => useBoardSources(input({ profile: readyProfile('uisarang'), uis })))
    await act(async () => {})
    expect(result.current.sources.uis).toBe(uis)
    expect(result.current.data.notes).toEqual({ helperOld: false, uisarang: false, uisCaps: CAPS })
    const none = renderHook(() => useBoardSources(input({ profile: readyProfile('uisarang') })))
    await act(async () => {})
    expect(none.result.current.sources.uis).toBeNull()
    expect(none.result.current.data.notes).toEqual({ helperOld: false, uisarang: true })
  })

  it('AC-10025.1: 내 병원이면 재고 물품과 근무표(직원 · 기본 근무 · 바뀐 날 · 휴가)를 읽어 싣는다', async () => {
    vi.mocked(loadInventory).mockResolvedValue({ categories: [], items: [{ id: 'i1', name: '가짜물품', bitCode: 'DS060', unitPrice: 100, hidden: false } as never] })
    const { result } = renderHook(() => useBoardSources(input({ own: true })))
    await waitFor(() => expect(result.current.sources.inventory).toHaveLength(1))
    await waitFor(() => expect(result.current.sources.schedule).not.toBeNull())
    expect(result.current.sources.schedule).toEqual({ members: [], plans: [], changes: [], leaves: [] })
    expect(staffStore.listChanges).toHaveBeenCalledWith({ from: PERIOD.prev!.from, to: PERIOD.range.to })
    expect(result.current.sources.staff).toEqual([])
  })
})

describe('REQ-12606 · REQ-12607 useBoardSources — 고른 상대로 비교 칸', () => {
  // 비교 칸 바꾸기 자체는 rebase.test.ts가 본다. 여기서는 언제 누구로 바꾸는지만(원장님 줄의 앞 값으로) 본다
  const docs = (now: number, prev: number | null): BoardTotals => ({
    ...emptyBoardTotals(),
    summary: {
      docs: [{ key: 'd:1', now: { visits: now, newPatients: 0, revenue: null }, prev: prev === null ? null : { visits: prev, newPatients: 0, revenue: null } }],
      peer: { visits: null, newPatients: null, revenuePerVisit: null, revisit30: null, onceRate: null, perDay: null },
      week: null,
    } as never,
  })
  const prevOf = (totals: BoardTotals | null) => totals?.summary?.docs[0]?.prev?.visits ?? null
  const YEAR = { from: '2025-11-05', to: '2025-12-04' }
  const YEAR_PERIOD = { ...PERIOD, prev: YEAR, prevName: '작년 같은 때', vs: 'year' as const }

  it('AC-12605.3: 비교할 쪽을 주지 않으면 합계를 바꾸지 않는다(같은 값 그대로)', async () => {
    const totals = docs(10, 7)
    const ask = input({ loads: 1, board: vi.fn(async () => totals) })
    const { result } = renderHook(() => useBoardSources(ask))
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current.sources.totals).toBe(totals)
    expect(result.current.has).toBe(true)
  })

  it('AC-12606.1: Worker가 다른 기간과 견준 합계면 고른 상대 합계로 비교 칸을 바꾼다. 상대를 못 받았으면 비운다(AC-12606.2)', async () => {
    const board = vi.fn(async () => docs(10, 7))
    const against = { askPrev: PERIOD.prev, savedPrev: PERIOD.prev, totals: docs(4, null), saved: false }
    const { result, rerender } = renderHook((props: BoardSourcesInput) => useBoardSources(props), { initialProps: input({ period: YEAR_PERIOD, loads: 1, board, against }) })
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(board).toHaveBeenCalledWith(expect.objectContaining({ previous: PERIOD.prev }))
    expect(prevOf(result.current.sources.totals)).toBe(4)
    rerender(input({ period: YEAR_PERIOD, loads: 1, board, against: { ...against, totals: null } }))
    expect(prevOf(result.current.sources.totals)).toBeNull()
  })

  it('AC-12606.4: 이미 고른 상대와 견준 합계면 비교 칸을 그대로 쓴다(저장본 · Worker)', async () => {
    const saved = docs(10, 7)
    const against = { askPrev: PERIOD.prev, savedPrev: PERIOD.prev, totals: docs(4, null), saved: true }
    const { result } = renderHook(() => useBoardSources(input({ snapTotals: saved, against })))
    expect(result.current.sources.totals).toBe(saved)
    const worker = docs(20, 8)
    const ask = input({ loads: 1, board: vi.fn(async () => worker), against: { ...against, saved: false } })
    const live = renderHook(() => useBoardSources(ask))
    await waitFor(() => expect(live.result.current.settled).toBe(true))
    expect(live.result.current.sources.totals).toBe(worker)
  })

  it('AC-12606.1: 상대가 저장본이면(불러온 범위 밖) Worker 합계의 빈 비교 칸에 그 저장본을 넣는다', async () => {
    const against = { askPrev: PERIOD.prev, savedPrev: null, totals: docs(4, null), saved: true }
    const ask = input({ loads: 1, board: vi.fn(async () => docs(10, null)), against })
    const { result } = renderHook(() => useBoardSources(ask))
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(prevOf(result.current.sources.totals)).toBe(4)
  })

  it('AC-12605.4: 비교할 쪽을 골랐으면 예약을 쪽마다 제 기간만 읽는다(사이를 읽지 않음, 비교할 쪽이 뒤여도)', async () => {
    const later = { from: '2026-12-05', to: '2026-12-05' }
    const day = { ...PERIOD, range: { from: '2026-06-01', to: '2026-06-01' }, prev: later, span: 'day' as const }
    const against = { askPrev: later, savedPrev: null, totals: null, saved: false }
    const ask = input({ period: day, loads: 1, board: vi.fn(async () => docs(1, 2)), against })
    const { result } = renderHook(() => useBoardSources(ask))
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(vi.mocked(listAppts).mock.calls.map((call) => call.slice(1))).toEqual([['2026-12-05', '2026-12-05'], ['2026-06-01', '2026-06-01']])
  })
})
