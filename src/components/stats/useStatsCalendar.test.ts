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
import type { CalCountRow } from '@/types/calendar'
import { useStatsCalendar } from './useStatsCalendar'

// 통계 '예약' 칸 읽기 훅 (spec clinic-calendar REQ-5907 AC-5907.3, design.md '화면' 통계 칸, tasks.md TASK-9).
// 통계 화면은 예약 수 줄만 쓴다: 예약 줄 · 휴무 · 예약 설정 · 병원 정보는 읽지 않는다(spec stats-appt-read REQ-19501).
// 저장 코드는 가짜다. 예약 줄·시행자 이름은 모두 지어낸 값이다(이름·차트번호·메모 칸은 원래 없다)

vi.mock('@/lib/storage/calendar', () => ({
  listCalendarCounts: vi.fn(),
  listCalendarSlots: vi.fn(),
  listAllDay: vi.fn(),
  loadCalendarSettings: vi.fn(),
}))
vi.mock('@/lib/storage/clinicProfile', () => ({ loadClinicProfile: vi.fn() }))
// 보는 중 읽기(admin_rows)는 가짜. AdminRowsError는 진짜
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

// 통계 화면이 쓰지 않는 읽기 넷. 부르면 영영 답하지 않는다(예약 수가 이것을 기다리면 시험이 끝나지 않는다)
const UNUSED = { listCalendarSlots, listAllDay, loadCalendarSettings, loadClinicProfile }
const never = () => new Promise<never>(() => {})
const expectUnusedUntouched = () => {
  for (const [name, read] of Object.entries(UNUSED)) expect(read, name).not.toHaveBeenCalled()
}

beforeEach(() => {
  vi.mocked(listCalendarCounts).mockReset().mockResolvedValue(ROWS_A)
  for (const read of Object.values(UNUSED)) vi.mocked(read).mockReset().mockImplementation(never)
})

afterEach(cleanup)

describe('AC-5907.3: 통계 예약 칸 읽기 useStatsCalendar', () => {
  it('AC-5907.3·AC-19501.1: 이번 달 1일 −11달 ~ 오늘을 listCalendarCounts로 한 번 읽고, 안 쓰는 읽기 넷은 부르지 않으며, 줄·오늘·다시 읽기만 준다', async () => {
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    expect(result.current.rows).toBe('reading')
    expect(result.current.today).toBe(TODAY)
    await waitFor(() => expect(result.current.rows).toEqual(ROWS_A))
    expect(listCalendarCounts).toHaveBeenCalledTimes(1)
    expect(listCalendarCounts).toHaveBeenCalledWith(expect.anything(), '2025-12-01', TODAY)
    expect(result.current.today).toBe(TODAY)
    expectUnusedUntouched()
    expect(Object.keys(result.current).sort()).toEqual(['onReread', 'rows', 'today'])
  })

  it('AC-5907.3: 해를 넘는 기간도 이번 달을 넣은 12달의 첫날부터다(1월 31일 → 지난해 2월 1일, 12월 1일 → 1월 1일)', async () => {
    const { rerender } = renderHook(({ today }) => useStatsCalendar(today), { initialProps: { today: '2027-01-31' } })
    await waitFor(() => expect(listCalendarCounts).toHaveBeenLastCalledWith(expect.anything(), '2026-02-01', '2027-01-31'))
    rerender({ today: '2026-12-01' })
    await waitFor(() => expect(listCalendarCounts).toHaveBeenLastCalledWith(expect.anything(), '2026-01-01', '2026-12-01'))
  })

  it('AC-5907.3·AC-19501.4: 예약 줄을 읽지 못하면 failed이고, [다시 읽기](onReread)를 누르면 다시 읽는다', async () => {
    vi.mocked(listCalendarCounts).mockRejectedValueOnce(new Error('가짜 실패'))
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.rows).toBe('failed'))
    vi.mocked(listCalendarCounts).mockResolvedValueOnce(ROWS_B)
    act(() => result.current.onReread())
    expect(result.current.rows).toBe('reading')
    await waitFor(() => expect(result.current.rows).toEqual(ROWS_B))
    expect(listCalendarCounts).toHaveBeenCalledTimes(2)
    expectUnusedUntouched()
  })

  it('AC-5907.3: 서버 클라이언트를 만들다 던져도 failed다', async () => {
    const { supabaseBrowser } = await import('@/lib/supabase/browser')
    vi.mocked(supabaseBrowser).mockImplementationOnce(() => {
      throw new Error('가짜 설정 없음')
    })
    const { result } = renderHook(() => useStatsCalendar(TODAY))
    await waitFor(() => expect(result.current.rows).toBe('failed'))
  })

  it('AC-5907.3·AC-19501.4: [다시 읽기] 뒤 늦게 온 앞 답은 버린다(앞 답이 먼저 와도, 나중에 와도)', async () => {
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

  it('AC-5907.3·AC-19501.4: 오늘이 바뀌면 새 기간을 읽고 앞 기간의 늦은 답은 버린다', async () => {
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

// ── 보는 중(관리자가 다른 의원을 봄): admin_rows('calendar_counts')만 읽는다. 의원·시행자·값은 모두 지어낸 것이다 ──
describe('AC-19501.2: 보는 중 통계 예약 읽기', () => {
  const VIEWING: Viewing = { hospitalId: '00000000-0000-4000-8000-0000000000d2', name: '가짜다라정형외과의원' }
  const props = { viewing: VIEWING } as ComponentProps<typeof ViewingProvider>
  const wrapper = ({ children }: { children: ReactNode }) => createElement(ViewingProvider, props, children)
  const COUNT_DB = { day: '2026-10-02', staff_id: 'ga', staff_name: '가짜○○', kind_id: 'dosu', kind_name: '도수', status: 'auto', auto: null, orig_day: null }
  const answerOf = (kind: AdminRowKind) => (kind === 'calendar_counts' ? Promise.resolve([{ hospitalId: VIEWING.hospitalId, row: { ...COUNT_DB } }]) : never())
  const callsOf = () => vi.mocked(readAdminRows).mock.calls.map((call) => call.slice(0, 4))
  const COUNTS_CALL = ['calendar_counts', [VIEWING.hospitalId], '2025-12-01', TODAY]

  beforeEach(() => {
    vi.mocked(readAdminRows).mockReset().mockImplementation(answerOf)
  })

  it('AC-19501.2: 보는 의원의 12달 calendar_counts만 읽고, calendar_slots·calendar_allday와 calendar_appts 읽기는 부르지 않는다', async () => {
    const { result } = renderHook(() => useStatsCalendar(TODAY), { wrapper })
    expect(result.current.rows).toBe('reading')
    await waitFor(() => expect(result.current.rows).toEqual([row('2026-10-02')]))
    expect(callsOf()).toEqual([COUNTS_CALL])
    expect(listCalendarCounts).not.toHaveBeenCalled()
    expectUnusedUntouched()
    expect(Object.keys(result.current).sort()).toEqual(['onReread', 'rows', 'today'])
  })

  it('AC-19501.2·AC-19501.4: 읽지 못하면 failed이고, [다시 읽기]는 calendar_counts만 다시 읽는다', async () => {
    vi.mocked(readAdminRows).mockRejectedValueOnce(new AdminRowsError('가짜 실패'))
    const { result } = renderHook(() => useStatsCalendar(TODAY), { wrapper })
    await waitFor(() => expect(result.current.rows).toBe('failed'))
    act(() => result.current.onReread())
    expect(result.current.rows).toBe('reading')
    await waitFor(() => expect(result.current.rows).toEqual([row('2026-10-02')]))
    expect(callsOf()).toEqual([COUNTS_CALL, COUNTS_CALL])
  })
})
