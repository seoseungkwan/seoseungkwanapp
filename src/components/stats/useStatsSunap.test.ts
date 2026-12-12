// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStatsSunap } from './useStatsSunap'
import type { StatsRxGroupsView } from './useStatsRxGroups'
import { rangeOf } from './view'

// 마감한 날 읽기(spec stats-compare AC-12605.1): 비교할 쪽을 고르면 그 범위도 따로 읽어 잇는다. 사이는 읽지 않는다. 숫자는 지어낸 값이다

const sunap = vi.hoisted(() => ({ listSunapDays: vi.fn(), loadSunapSettings: vi.fn() }))
vi.mock('@/lib/storage/sunap', () => sunap)
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))

const TODAY = '2026-12-12'
const GROUPS = { state: 'ready', groups: [], reread: () => undefined } as unknown as StatsRxGroupsView
const row = (day: string) => ({ day, closedAt: `${day}T10:00:00Z`, late: false, totals: { first_n: 1, rsv_first: 1 } })
const week = { kind: 'custom' as const, unit: 'day' as const, from: '2026-12-07', to: '2026-12-11' }

beforeEach(() => {
  sunap.loadSunapSettings.mockResolvedValue({ blockGroup: null, ptGroup: null })
  sunap.listSunapDays.mockImplementation(async (_client: unknown, from: string, to: string) => (from === to ? [row(from)] : [row(from), row(to)]))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const daysOf = (closed: unknown) => (Array.isArray(closed) ? closed.map((one: { day: string }) => one.day) : closed)

describe('AC-12605.1 마감한 날', () => {
  it('AC-12605.1: 비교할 쪽을 고른 기간이면 두 범위를 따로 읽어 날 차례로 잇는다', async () => {
    const range = rangeOf(TODAY, { kind: 'against', of: week, base: { from: '2026-10-19', to: '2026-10-23', name: '10/19 주' } }, false)
    const { result } = renderHook(() => useStatsSunap(range, GROUPS))
    await waitFor(() => expect(daysOf(result.current.closed)).toEqual(['2026-10-19', '2026-10-23', '2026-12-07', '2026-12-11']))
    expect(sunap.listSunapDays.mock.calls.map((call) => call.slice(1))).toEqual([['2026-12-07', '2026-12-11'], ['2026-10-19', '2026-10-23']])
  })

  it('AC-12605.1: 두 범위가 겹쳐도 같은 날은 하나다', async () => {
    const range = rangeOf(TODAY, { kind: 'against', of: week, base: { from: '2026-12-07', to: '2026-12-11', name: '12/7 주' } }, false)
    const { result } = renderHook(() => useStatsSunap(range, GROUPS))
    await waitFor(() => expect(daysOf(result.current.closed)).toEqual(['2026-12-07', '2026-12-11']))
  })

  it('AC-12605.3: 비교할 쪽을 고르지 않으면 지금처럼 보는 기간만 한 번 읽는다', async () => {
    const range = rangeOf(TODAY, week, false)
    const { result } = renderHook(() => useStatsSunap(range, GROUPS))
    await waitFor(() => expect(daysOf(result.current.closed)).toEqual(['2026-12-07', '2026-12-11']))
    expect(sunap.listSunapDays).toHaveBeenCalledTimes(1)
  })
})
