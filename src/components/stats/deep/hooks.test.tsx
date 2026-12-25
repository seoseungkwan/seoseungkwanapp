// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { madeYears } from '@/lib/revenue/deep/fixture'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow, RevenueDaysResult } from '@/types/revenue'
import { useBitCheck } from './useBitCheck'
import { useDeepDays } from './useDeepDays'

// 깊이 보기 읽기 · 비트와 맞춰 보기 훅(specs/stats-deep TASK-2). 저장소와 비트 답은 가짜이고 숫자는 모두 지어낸 값이다

const store = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), monthCodes: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => store) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))

const LAST = '2026-12-24'
const YEARS = madeYears()
const inside = (rows: readonly RevenueDayRow[], { from, to }: DateRange) => rows.filter((row) => row.date >= from && row.date <= to)
const answerOf = (rows: readonly RevenueDayRow[], range: DateRange): RevenueDaysResult => ({ days: inside(rows, range).map((row) => ({ ...row })), codes: [], dayCodes: [] })
const failWith = (code: string) => Object.assign(new Error(code), { code })

beforeEach(() => {
  store.saveRange.mockReset().mockResolvedValue(undefined)
  store.loadDays.mockReset()
})

describe('useDeepDays (REQ-20901)', () => {
  const read = (props: { on: boolean; revision: number }) =>
    renderHook(({ on, revision }: { on: boolean; revision: number }) => useDeepDays({ on, lastDay: LAST, revision }), { initialProps: props })

  it('AC-20901.2 탭을 열기 전에는 읽지 않고, 열면 25달치를 한 번 읽고, 다시 와도 또 읽지 않는다', async () => {
    store.loadDays.mockResolvedValue(YEARS)
    const { result, rerender } = read({ on: false, revision: 0 })
    expect(store.loadDays).not.toHaveBeenCalled()
    rerender({ on: true, revision: 0 })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(store.loadDays).toHaveBeenCalledExactlyOnceWith({ from: '2024-12-01', to: LAST })
    expect(result.current.sales).toHaveLength(YEARS.length)
    rerender({ on: false, revision: 0 })
    rerender({ on: true, revision: 0 })
    expect(store.loadDays).toHaveBeenCalledTimes(1)
  })

  it('AC-20901.2 새로 저장된 것이 있으면 앞 숫자를 보인 채 다시 읽는다', async () => {
    store.loadDays.mockResolvedValueOnce(YEARS.slice(0, 10)).mockResolvedValueOnce(YEARS)
    const { result, rerender } = read({ on: true, revision: 0 })
    await waitFor(() => expect(result.current.sales).toHaveLength(10))
    rerender({ on: true, revision: 1 })
    expect(result.current.state).toBe('ready')
    expect(result.current.sales).toHaveLength(10)
    await waitFor(() => expect(result.current.sales).toHaveLength(YEARS.length))
  })

  it('AC-20901.4 읽기에 실패하면 failed이고 [다시 읽기]로 다시 읽는다', async () => {
    store.loadDays.mockRejectedValueOnce(failWith('E-STATS-READ-FAILED')).mockResolvedValueOnce(YEARS)
    const { result } = read({ on: true, revision: 0 })
    expect(result.current.state).toBe('reading')
    await waitFor(() => expect(result.current.state).toBe('failed'))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state).toBe('ready'))
  })
})

describe('useBitCheck (REQ-20908)', () => {
  const RANGE = { from: '2026-11-01', to: LAST }
  function setup(saved: RevenueDayRow[], bit: readonly RevenueDayRow[] = YEARS, helperVersion: string | null = '0.34.1') {
    const table = new Map(saved.map((row) => [row.date, row]))
    store.loadDays.mockImplementation(async ({ from, to }: DateRange) => [...table.values()].filter((row) => row.date >= from && row.date <= to))
    store.saveRange.mockImplementation(async (_range: DateRange, answer: RevenueDaysResult) => {
      for (const row of answer.days) table.set(row.date, row)
    })
    const call = vi.fn(async (range: DateRange) => answerOf(bit, range))
    const onSaved = vi.fn()
    const hook = renderHook(() => useBitCheck({ call, helperVersion, onSaved }))
    return { call, onSaved, table, ...hook }
  }

  it('AC-20908.1 · AC-20908.2 비트를 31일씩 새것부터 차례로 읽고, 모두 같으면 아무것도 저장하지 않는다', async () => {
    const { call, onSaved, result } = setup(YEARS)
    await act(() => result.current.check(RANGE))
    expect(call.mock.calls.map(([range]) => range)).toEqual([{ from: '2026-11-24', to: LAST }, { from: '2026-11-01', to: '2026-11-23' }])
    expect(result.current.view).toMatchObject({ kind: 'done', days: 54, diffs: [], unread: [], stop: null })
    expect(store.saveRange).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-20908.3 다른 날 · 저장 안 된 날이 든 덩어리만 비트 값으로 저장하고, 다시 읽어 같은지 본 뒤 알린다', async () => {
    const saved = YEARS.filter((row) => row.date !== '2026-12-03').map((row) => (row.date === '2026-12-02' ? { ...row, total: row.total! - 1, insurer: row.insurer! - 1 } : row))
    const { onSaved, result, table } = setup(saved)
    await act(() => result.current.check(RANGE))
    expect(store.saveRange).toHaveBeenCalledTimes(1)
    expect(store.saveRange.mock.calls[0]![0]).toEqual({ from: '2026-11-24', to: LAST })
    const real = YEARS.find((row) => row.date === '2026-12-02')!
    expect(result.current.view).toMatchObject({
      kind: 'done', days: 54, stop: null,
      diffs: [
        { day: '2026-12-02', missing: false, changes: [{ name: '매출', from: real.total! - 1, to: real.total }, { name: '공단부담', from: real.insurer! - 1, to: real.insurer }] },
        { day: '2026-12-03', missing: true },
      ],
    })
    expect(table.get('2026-12-02')).toMatchObject({ total: real.total })
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-20908.3 저장한 뒤에도 비트와 다르면 고쳤다고 말하지 않는다', async () => {
    const { result } = setup(YEARS.filter((row) => row.date !== '2026-12-03'))
    store.saveRange.mockImplementation(async () => undefined)
    await act(() => result.current.check({ from: '2026-12-01', to: LAST }))
    expect(result.current.view).toMatchObject({ kind: 'done', days: 0, diffs: [], stop: { code: 'E-REVENUE-SAVE-FAILED' } })
  })

  it('AC-20908.4 중간에 실패하면 거기까지의 결과와 오류 번호를 준다', async () => {
    const { call, onSaved, result } = setup(YEARS.map((row) => (row.date === '2026-12-02' ? { ...row, visits: row.visits! + 1 } : row)))
    call.mockImplementationOnce(async (range) => answerOf(YEARS, range)).mockRejectedValueOnce(failWith('E-BRIDGE-DISCONNECTED'))
    await act(() => result.current.check(RANGE))
    expect(result.current.view).toMatchObject({ kind: 'done', days: 31, checkedFrom: '2026-11-24', stop: { code: 'E-BRIDGE-DISCONNECTED' } })
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-20908.4 비트 답에 줄이 없는 날은 맞춰 본 날로 세지 않는다', async () => {
    const { result } = setup(YEARS, YEARS.filter((row) => row.date !== '2026-12-05'))
    await act(() => result.current.check({ from: '2026-12-01', to: LAST }))
    expect(result.current.view).toMatchObject({ kind: 'done', days: 23, diffs: [], unread: ['2026-12-05'] })
  })

  it('AC-20908.4 총투여량을 모르는 옛 도우미면 읽지도 저장하지도 않고 업데이트하라고 한다', async () => {
    for (const version of ['0.27.0', null]) {
      const { call, result } = setup(YEARS.slice(0, -3), YEARS, version)
      await act(() => result.current.check(RANGE))
      expect(call).not.toHaveBeenCalled()
      expect(store.saveRange).not.toHaveBeenCalled()
      expect(result.current.view).toMatchObject({ kind: 'done', days: 0, checkedFrom: null, stop: { code: 'E-HELPER-OLD' } })
    }
  })

  it('AC-20908.4 화면을 떠나면 다음 덩어리를 읽지 않는다', async () => {
    const { call, result, unmount } = setup(YEARS)
    call.mockImplementationOnce(async (range) => {
      unmount()
      return answerOf(YEARS, range)
    })
    await result.current.check(RANGE)
    expect(call).toHaveBeenCalledTimes(1)
  })

  it('AC-20908.6 내원 수가 절반 넘는 날에 다르면 아무것도 고치지 않고 멈춘다', async () => {
    const other = madeYears({ seed: 99, dip: 0.5 })
    const { call, onSaved, result } = setup(YEARS, other)
    await act(() => result.current.check(RANGE))
    expect(store.saveRange).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(call).toHaveBeenCalledTimes(1)
    const view = result.current.view
    if (view?.kind !== 'done' || view.stop === null || !('stranger' in view.stop)) throw new Error('멈추지 않음')
    expect(view.stop.stranger).toBeGreaterThan(15)
    expect(view.diffs).toEqual([])
  })

  it('AC-20908.6 신환만 많이 다른 것(세는 법이 바뀐 옛 줄)은 다른 의원으로 보지 않는다', async () => {
    const { result } = setup(YEARS.map((row) => (row.visits! > 0 ? { ...row, newPatients: row.newPatients! + 1, returnVisits: row.returnVisits! - 1 } : row)))
    await act(() => result.current.check({ from: '2026-12-01', to: LAST }))
    expect(store.saveRange).toHaveBeenCalledTimes(1)
    expect(result.current.view).toMatchObject({ kind: 'done', stop: null })
  })
})
