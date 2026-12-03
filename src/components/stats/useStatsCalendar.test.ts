// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider, type Viewing } from '@/components/shell/viewing'
import { AdminRowsError, readAdminRows, type AdminRowKind } from '@/lib/storage/adminRows'
import { listAllDay, listCalendarCounts, listCalendarSlots, loadCalendarSettings } from '@/lib/storage/calendar'
import { loadClinicProfile } from '@/lib/storage/clinicProfile'
import { DEFAULT_CAL_SETTINGS, type CalAllDay, type CalCountRow, type CalSettings, type CalSlotRow } from '@/types/calendar'
import type { ClinicProfile, DayHours } from '@/types/clinicProfile'
import { useStatsCalendar } from './useStatsCalendar'

// 통계 '예약' 칸 읽기 훅 (spec clinic-calendar REQ-5907 AC-5907.3, design.md '화면' 통계 칸, tasks.md TASK-9).
// 설정은 예약 화면과 같이 병원 정보와 합친다(spec clinic-profile AC-6603.5, mergeClinic).
// 저장 코드는 가짜다. 예약 줄·시행자 이름은 모두 지어낸 값이다(이름·차트번호·메모 칸은 원래 없다)

vi.mock('@/lib/storage/calendar', () => ({
  listCalendarCounts: vi.fn(),
  listCalendarSlots: vi.fn(),
  listAllDay: vi.fn(),
  loadCalendarSettings: vi.fn(),
}))
vi.mock('@/lib/storage/clinicProfile', () => ({ loadClinicProfile: vi.fn() }))
// 보는 중 읽기(admin_rows·admin_calendar_rows)는 가짜. AdminRowsError는 진짜(missing 표시를 본다)
vi.mock('@/lib/storage/adminRows', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/adminRows')>()), readAdminRows: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))

const TODAY = '2026-11-17'
const row = (day: string, over: Partial<CalCountRow> = {}): CalCountRow => ({
  day,
  staffId: 'ga',
  staffName: '가짜○○',
  kindId: 'dosu',
  kindName: '도수',
  status: 'auto',
  auto: null,
  origDay: null,
  gMoved: false,
  ...over,
})
const ROWS_A = [row('2026-10-02'), row('2026-11-03', { status: 'cancel' })]
const ROWS_B = [row('2026-09-10')]
const SETTINGS: CalSettings = { ...DEFAULT_CAL_SETTINGS, staff: [{ id: 'ga', name: '가짜○○', mark: '가', color: 'blueberry' }] }
// 병원 정보가 없을 때 합친 설정: 예약 설정 그대로 + 월~토 08:00~20:00·휴진일 없음
const EIGHT_TO_EIGHT: DayHours = { open: 480, close: 1200, lunchFrom: null, lunchTo: null }
const MERGED: CalSettings = { ...SETTINGS, days: [...Array<DayHours>(6).fill(EIGHT_TO_EIGHT), null], closedDates: [] }
const WEEKDAY: DayHours = { open: 540, close: 1080, lunchFrom: 780, lunchTo: 840 }
const PROFILE: ClinicProfile = {
  displayName: null,
  phone: null,
  address: null,
  honorific: '원장님',
  hours: [WEEKDAY, WEEKDAY, WEEKDAY, WEEKDAY, WEEKDAY, null, { open: 600, close: 780, lunchFrom: null, lunchTo: null }],
  closedDates: ['2026-11-20'],
  staff: [
    { id: 'na', name: '윤○○', role: 'staff', mark: '나', color: 'basil', calendar: true },
    { id: 'won', name: '원장님', role: 'doctor', mark: '원', color: 'graphite', calendar: false },
    { id: 'ga', name: '가짜○○', role: 'staff', mark: '가', color: 'blueberry', calendar: true },
  ],
  logoPath: null,
  emr: 'bit',
}
// 다시 예약·빈자리 줄(stats-insights AC-6104.1·AC-6105.1, 이름·메모 칸 없음)과 휴무
const SLOTS: CalSlotRow[] = [
  { day: '2026-10-02', staffId: 'ga', staffName: '가짜○○', kindId: 'dosu', kindName: '도수', status: 'came', auto: null, start: 600, len: 30, chart: '90001' },
]
const OFFS: CalAllDay[] = [{ id: 'off-1', day: '2026-11-02', type: 'off', memo: null, staffId: 'ga', staffName: '가짜○○' }]

// 다음 예약 줄 읽기의 답을 잡아 둔다(열 때까지 끝나지 않음)
type Gate = { resolve(rows: CalCountRow[]): void; reject(): void }
function hold(): Gate {
  let resolve!: (rows: CalCountRow[]) => void
  let reject!: () => void
  const wait = new Promise<CalCountRow[]>((yes, no) => {
    resolve = yes
    reject = () => no(new Error('가짜 실패'))
  })
  vi.mocked(listCalendarCounts).mockImplementationOnce(() => wait)
  return { resolve, reject }
}

beforeEach(() => {
  vi.mocked(listCalendarCounts).mockReset()
  vi.mocked(listCalendarSlots).mockReset()
  vi.mocked(listAllDay).mockReset()
  vi.mocked(loadCalendarSettings).mockReset()
  vi.mocked(listCalendarCounts).mockResolvedValue(ROWS_A)
  vi.mocked(listCalendarSlots).mockResolvedValue(SLOTS)
  vi.mocked(listAllDay).mockResolvedValue(OFFS)
  vi.mocked(loadCalendarSettings).mockResolvedValue(SETTINGS)
  vi.mocked(loadClinicProfile).mockReset().mockResolvedValue(null)
})

afterEach(cleanup)

describe('AC-6603.5: 통계 예약 칸의 시행자 목록·차례는 예약 화면과 같다(병원 정보)', () => {
  it('AC-6603.5: 병원 정보가 있으면 설정의 시행자는 예약에 보이기인 사람(병원 정보 차례)이고 시간·요일·휴진일도 병원 정보다', async () => {
    vi.mocked(loadClinicProfile).mockResolvedValue(PROFILE)
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.settings).toBeDefined())
    expect(loadClinicProfile).toHaveBeenCalledTimes(1)
    expect(result.current.settings).toEqual({
      kinds: SETTINGS.kinds,
      staff: [
        { id: 'na', name: '윤○○', mark: '나', color: 'basil' },
        { id: 'ga', name: '가짜○○', mark: '가', color: 'blueberry' },
      ],
      openHour: 9,
      closeHour: 18,
      sunday: true,
      days: PROFILE.hours,
      closedDates: ['2026-11-20'],
    })
  })

  it.each<[string, () => void]>([
    ['줄 없음', () => vi.mocked(loadClinicProfile).mockResolvedValue(null)],
    ['읽기 실패', () => vi.mocked(loadClinicProfile).mockResolvedValue('failed')],
    ['던짐', () => vi.mocked(loadClinicProfile).mockRejectedValue(new Error('가짜 실패'))],
  ])('AC-6603.5: 병원 정보가 %s이면 예약 설정 시행자 그대로이고 예약 줄은 그대로 그린다', async (_name, arrange) => {
    arrange()
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.rows).toEqual(ROWS_A))
    expect(result.current.settings).toEqual(MERGED)
  })

  it('AC-6603.5: [다시 읽기]는 병원 정보도 다시 읽는다', async () => {
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.rows).toEqual(ROWS_A))
    act(() => result.current.onReread())
    await waitFor(() => expect(loadClinicProfile).toHaveBeenCalledTimes(2))
  })
})

describe('AC-5907.3: 통계 예약 칸 읽기 useStatsCalendar', () => {
  it('AC-5907.3: 이번 달 1일 −11달 ~ 오늘을 listCalendarCounts로 읽고, 읽는 동안은 reading, 다 읽으면 줄·오늘·설정을 준다', async () => {
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    expect(result.current.rows).toBe('reading')
    expect(result.current.today).toBe(TODAY)
    await waitFor(() => expect(result.current.rows).toEqual(ROWS_A))
    expect(listCalendarCounts).toHaveBeenCalledTimes(1)
    expect(listCalendarCounts).toHaveBeenCalledWith(expect.anything(), '2025-12-01', TODAY)
    expect(result.current.settings).toEqual(MERGED)
    expect(result.current.today).toBe(TODAY)
  })

  it('AC-5907.3: 해를 넘는 기간도 이번 달을 넣은 12달의 첫날부터다(1월 31일 → 지난해 2월 1일, 12월 1일 → 1월 1일)', async () => {
    const { rerender } = renderHook(({ today }) => useStatsCalendar(today), { initialProps: { today: '2027-01-31' } })
    await waitFor(() => expect(listCalendarCounts).toHaveBeenLastCalledWith(expect.anything(), '2026-02-01', '2027-01-31'))
    rerender({ today: '2026-12-01' })
    await waitFor(() => expect(listCalendarCounts).toHaveBeenLastCalledWith(expect.anything(), '2026-01-01', '2026-12-01'))
  })

  it('AC-5907.3: 예약 줄을 읽지 못하면 failed이고, [다시 읽기](onReread)를 누르면 다시 읽는다', async () => {
    vi.mocked(listCalendarCounts).mockRejectedValueOnce(new Error('가짜 실패'))
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.rows).toBe('failed'))
    vi.mocked(listCalendarCounts).mockResolvedValueOnce(ROWS_B)
    act(() => result.current.onReread())
    expect(result.current.rows).toBe('reading')
    await waitFor(() => expect(result.current.rows).toEqual(ROWS_B))
    expect(listCalendarCounts).toHaveBeenCalledTimes(2)
    expect(loadCalendarSettings).toHaveBeenCalledTimes(2)
  })

  it('AC-5907.3: 설정을 읽지 못해도 예약 줄은 그대로 그리고 설정만 없다(나눠 보기는 저장된 이름 차례)', async () => {
    vi.mocked(loadCalendarSettings).mockRejectedValueOnce(new Error('가짜 실패'))
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.rows).toEqual(ROWS_A))
    expect(result.current.settings).toBeUndefined()
    expect('settings' in result.current).toBe(false)
  })

  it('AC-5907.3: 서버 클라이언트를 만들다 던져도 failed다', async () => {
    const { supabaseBrowser } = await import('@/lib/supabase/browser')
    vi.mocked(supabaseBrowser).mockImplementationOnce(() => {
      throw new Error('가짜 설정 없음')
    })
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.rows).toBe('failed'))
  })

  it('AC-5907.3: [다시 읽기] 뒤 늦게 온 앞 답은 버린다(앞 답이 먼저 와도, 나중에 와도)', async () => {
    const first = hold()
    const second = hold()
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(listCalendarCounts).toHaveBeenCalledTimes(1))
    act(() => result.current.onReread())
    await waitFor(() => expect(listCalendarCounts).toHaveBeenCalledTimes(2))

    await act(async () => first.resolve(ROWS_A))
    expect(result.current.rows).toBe('reading')
    await act(async () => second.resolve(ROWS_B))
    await waitFor(() => expect(result.current.rows).toEqual(ROWS_B))

    // 셋째 읽기가 실패로 끝난 뒤 앞 답이 와도 실패 그대로다
    const third = hold()
    const fourth = hold()
    act(() => result.current.onReread())
    await waitFor(() => expect(listCalendarCounts).toHaveBeenCalledTimes(3))
    act(() => result.current.onReread())
    await waitFor(() => expect(listCalendarCounts).toHaveBeenCalledTimes(4))
    await act(async () => fourth.reject())
    await waitFor(() => expect(result.current.rows).toBe('failed'))
    await act(async () => third.resolve(ROWS_A))
    expect(result.current.rows).toBe('failed')
  })

  it('AC-5907.3: 오늘이 바뀌면 새 기간을 읽고 앞 기간의 늦은 답은 버린다', async () => {
    const old = hold()
    const { result, rerender } = renderHook(({ today }) => useStatsCalendar(today), { initialProps: { today: TODAY } })
    await waitFor(() => expect(listCalendarCounts).toHaveBeenCalledTimes(1))
    vi.mocked(listCalendarCounts).mockResolvedValueOnce(ROWS_B)
    rerender({ today: '2026-12-01' })
    await waitFor(() => expect(result.current.rows).toEqual(ROWS_B))
    expect(result.current.today).toBe('2026-12-01')
    await act(async () => old.resolve(ROWS_A))
    expect(result.current.rows).toEqual(ROWS_B)
  })

  it('AC-5907.3: 읽은 줄은 React 상태에만 둔다 — 브라우저 저장소·주소·네트워크 직접 호출이 없다', () => {
    const text = readFileSync(join(process.cwd(), 'src/components/stats/useStatsCalendar.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1')
    for (const word of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'history.', 'location.', 'fetch(', 'console.', 'listAppts']) {
      expect(text, word).not.toContain(word)
    }
  })
})

describe('AC-6104.1·AC-6105.1: 다시 예약·빈자리 줄 읽기', () => {
  it('AC-6104.1·AC-6105.1: 같은 12달을 listCalendarSlots로, 휴무를 오늘 앞 56일(어제까지) listAllDay로 읽어 slots로 준다. 읽는 동안은 reading', async () => {
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    expect(result.current.slots).toBe('reading')
    await waitFor(() => expect(result.current.slots).toEqual({ rows: SLOTS, offs: OFFS }))
    expect(listCalendarSlots).toHaveBeenCalledTimes(1)
    expect(listCalendarSlots).toHaveBeenCalledWith(expect.anything(), '2025-12-01', TODAY)
    expect(listAllDay).toHaveBeenCalledTimes(1)
    expect(listAllDay).toHaveBeenCalledWith(expect.anything(), '2026-09-22', '2026-11-16')
    expect(result.current.rows).toEqual(ROWS_A)
  })

  it.each<[string, () => void]>([
    ['예약 줄', () => vi.mocked(listCalendarSlots).mockRejectedValueOnce(new Error('가짜 실패'))],
    ['휴무', () => vi.mocked(listAllDay).mockRejectedValueOnce(new Error('가짜 실패'))],
    [
      '없는 읽기(던짐)',
      () =>
        vi.mocked(listCalendarSlots).mockImplementationOnce(() => {
          throw new Error('가짜 던짐')
        }),
    ],
  ])('AC-6104.1·AC-6105.1: %s를 읽지 못하면 slots만 failed이고 예약 수 줄·설정은 그대로다', async (_name, fail) => {
    fail()
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.slots).toBe('failed'))
    expect(result.current.rows).toEqual(ROWS_A)
    expect(result.current.settings).toEqual(MERGED)
  })

  it('AC-6104.1·AC-6105.1: [다시 읽기]는 slots도 다시 읽고, 예약 수 줄을 읽지 못하면 slots도 failed다', async () => {
    vi.mocked(listCalendarCounts).mockRejectedValueOnce(new Error('가짜 실패'))
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.rows).toBe('failed'))
    expect(result.current.slots).toBe('failed')
    act(() => result.current.onReread())
    expect(result.current.slots).toBe('reading')
    await waitFor(() => expect(result.current.slots).toEqual({ rows: SLOTS, offs: OFFS }))
    expect(listCalendarSlots).toHaveBeenCalledTimes(2)
    expect(listAllDay).toHaveBeenCalledTimes(2)
  })

  it('AC-6105.1: 오늘이 바뀌면 휴무 기간도 새 오늘 앞 56일이다', async () => {
    const { rerender } = renderHook(({ today }) => useStatsCalendar(today), { initialProps: { today: TODAY } })
    await waitFor(() => expect(listAllDay).toHaveBeenCalledTimes(1))
    rerender({ today: '2027-01-01' })
    await waitFor(() => expect(listAllDay).toHaveBeenLastCalledWith(expect.anything(), '2026-11-06', '2026-12-31'))
    expect(listCalendarSlots).toHaveBeenLastCalledWith(expect.anything(), '2026-02-01', '2027-01-01')
  })
})

// ── stats-snapshot REQ-4206 AC-4206.5: 보는 중 다시 예약·빈자리 줄 ──
// admin_calendar_rows('calendar_slots')(이름·차트번호·메모 없음 + DB가 센 charted·rebook)와 admin_rows('calendar_allday')를 readAdminRows로 읽는다.
// 의원·시행자·값은 모두 지어낸 것이다
describe('AC-4206.5: 보는 중 다시 예약·빈자리 줄 읽기', () => {
  const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
  const props = { viewing: VIEWING } as ComponentProps<typeof ViewingProvider>
  const wrapper = ({ children }: { children: ReactNode }) => createElement(ViewingProvider, props, children)
  const viewed = (today = TODAY) => renderHook(({ day }) => useStatsCalendar(day), { wrapper, initialProps: { day: today } })
  const COUNT_DB = [{ day: '2026-10-02', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'auto', auto: null, orig_day: null }]
  const SLOT_DB = [
    { day: '2026-10-02', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'came', auto: null, start_min: 600, len_min: 30, charted: true, rebook: true },
    { day: '2026-10-03', staff_id: null, staff_name: null, kind_id: 'dosu', kind_name: '도수', status: 'auto', auto: 'came', start_min: 610, len_min: 20, charted: false, rebook: false },
    { day: '2026-10-04', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'came', auto: null, start_min: 600, len_min: 30, charted: 'yes', rebook: true }, // 틀린 줄
  ]
  const ALLDAY_DB = [
    { id: 'off-1', day: '2026-11-02', type: 'off', memo: null, staff_id: 'ga', staff_name: '가짜○○', part: null },
    { id: 'memo-1', day: '2026-11-03', type: 'memo', memo: '가짜 종일 메모', staff_id: null, staff_name: null, part: null },
  ]
  const VIEWED_SLOTS = {
    rows: [
      { day: '2026-10-02', staffId: 'ga', staffName: '가짜○○', kindId: 'dosu', kindName: '도수', status: 'came', auto: null, start: 600, len: 30, chart: null, mark: { charted: true, rebook: true } },
      { day: '2026-10-03', staffId: null, staffName: null, kindId: 'dosu', kindName: '도수', status: 'auto', auto: 'came', start: 610, len: 20, chart: null, mark: { charted: false, rebook: false } },
    ],
    offs: [{ id: 'off-1', day: '2026-11-02', type: 'off', memo: null, staffId: 'ga', staffName: '가짜○○' }],
  }
  const DB: Partial<Record<AdminRowKind, readonly Record<string, unknown>[]>> = { calendar_counts: COUNT_DB, calendar_slots: SLOT_DB, calendar_allday: ALLDAY_DB }
  const answerOf = (kind: AdminRowKind) => (DB[kind] ?? []).map((row) => ({ hospitalId: VIEWING.hospitalId, row: { ...row } }))
  /** 그 종류만 실패시키는 가짜(나머지는 DB 칸 모양 답) */
  const failing = (kind: AdminRowKind, error: unknown) =>
    vi.mocked(readAdminRows).mockImplementation(async (k) => {
      if (k === kind) throw error
      return answerOf(k)
    })
  const callsOf = () => vi.mocked(readAdminRows).mock.calls.map((call) => call.slice(0, 4)).sort((a, b) => String(a[0]).localeCompare(String(b[0])))

  beforeEach(() => {
    vi.mocked(readAdminRows).mockReset()
    vi.mocked(readAdminRows).mockImplementation(async (kind) => answerOf(kind))
  })

  it("AC-4206.5: 같은 12달 calendar_counts·calendar_slots와 빈자리 기간(오늘 앞 56일) calendar_allday를 보는 의원으로 읽고, calendar_appts 읽기(listCalendarCounts·listCalendarSlots·listAllDay)는 부르지 않는다", async () => {
    const { result } = viewed()
    expect(result.current.slots).toBe('reading')
    await waitFor(() => expect(result.current.slots).toEqual(VIEWED_SLOTS))
    expect(callsOf()).toEqual([
      ['calendar_allday', [VIEWING.hospitalId], '2026-09-22', '2026-11-16'],
      ['calendar_counts', [VIEWING.hospitalId], '2025-12-01', TODAY],
      ['calendar_slots', [VIEWING.hospitalId], '2025-12-01', TODAY],
    ])
    expect(listCalendarCounts).not.toHaveBeenCalled()
    expect(listCalendarSlots).not.toHaveBeenCalled()
    expect(listAllDay).not.toHaveBeenCalled()
    expect(result.current.rows).toEqual([row('2026-10-02')])
    expect(result.current.settings).toEqual(MERGED)
  })

  it('AC-4206.5: 틀린 줄은 빼고, 차트번호·메모는 slots 어디에도 없다', async () => {
    const { result } = viewed()
    await waitFor(() => expect(result.current.slots).not.toBe('reading'))
    const slots = result.current.slots as { rows: CalSlotRow[]; offs: CalAllDay[] }
    expect(slots.rows).toHaveLength(2)
    expect(slots.rows.every((r) => r.chart === null)).toBe(true)
    expect(slots.offs.every((o) => o.memo === null)).toBe(true)
    expect(JSON.stringify(slots)).not.toContain('메모')
  })

  it.each<[string, AdminRowKind]>([
    ['다시 예약 줄', 'calendar_slots'],
    ['휴무', 'calendar_allday'],
  ])('AC-4206.5: %s 함수가 DB에 없으면(missing) slots를 주지 않고(칸 없음) 예약 수 줄·설정은 그대로다', async (_name, kind) => {
    failing(kind, new AdminRowsError('가짜 없음', { missing: true }))
    const { result } = viewed()
    await waitFor(() => expect(result.current.rows).toEqual([row('2026-10-02')]))
    expect('slots' in result.current).toBe(false)
    expect(result.current.settings).toEqual(MERGED)
  })

  it.each<[string, AdminRowKind, unknown]>([
    ['다시 예약 줄 권한 오류', 'calendar_slots', new AdminRowsError('가짜 실패')],
    ['다시 예약 줄 던짐', 'calendar_slots', new Error('가짜 실패')],
    ['휴무 오류', 'calendar_allday', new AdminRowsError('가짜 실패')],
  ])('AC-4206.5: 그 밖 실패(%s)는 slots만 failed이고 예약 수 줄·설정은 그대로다', async (_name, kind, error) => {
    failing(kind, error)
    const { result } = viewed()
    await waitFor(() => expect(result.current.slots).toBe('failed'))
    expect(result.current.rows).toEqual([row('2026-10-02')])
    expect(result.current.settings).toEqual(MERGED)
  })

  it('AC-4206.5: 예약 수 줄을 읽지 못하면 rows·slots 모두 failed이고, [다시 읽기]는 세 종류를 다시 읽는다', async () => {
    failing('calendar_counts', new AdminRowsError('가짜 실패'))
    const { result } = viewed()
    await waitFor(() => expect(result.current.rows).toBe('failed'))
    expect(result.current.slots).toBe('failed')
    vi.mocked(readAdminRows).mockImplementation(async (kind) => answerOf(kind))
    act(() => result.current.onReread())
    expect(result.current.slots).toBe('reading')
    await waitFor(() => expect(result.current.slots).toEqual(VIEWED_SLOTS))
    expect(vi.mocked(readAdminRows).mock.calls.map((call) => call[0]).sort()).toEqual([
      'calendar_allday',
      'calendar_allday',
      'calendar_counts',
      'calendar_counts',
      'calendar_slots',
      'calendar_slots',
    ])
  })
})
