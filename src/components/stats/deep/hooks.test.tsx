// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { madeCame, madeDayRows } from '@/lib/revenue/deep/again/fixture'
import { madeCounts, madeDaily } from '@/lib/revenue/deep/daily/fixture'
import { madeYears } from '@/lib/revenue/deep/fixture'
import { madeDayCodes, madeSaved, madeTotals } from '@/lib/revenue/deep/rx/fixture'
import { madeGiven, madePayloads } from '@/lib/revenue/deep/treated/fixture'
import { madeMonths } from '@/lib/revenue/deep/who/fixture'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import type { RevenueDayCodeRow, RevenueDayRow, RevenueDaysResult } from '@/types/revenue'
import { useBitCheck } from './useBitCheck'
import { useDeepDays } from './useDeepDays'
import { useDeepAgain } from './again/useDeepAgain'
import { useDeepDaily } from './daily/useDeepDaily'
import { useDeepRx } from './rx/useDeepRx'
import { useDeepTreated } from './treated/useDeepTreated'
import { useDeepWho } from './who/useDeepWho'

// 깊이 보기 읽기 · 비트와 맞춰 보기 훅(specs/stats-deep TASK-2). 저장소와 비트 답은 가짜이고 숫자는 모두 지어낸 값이다

const store = vi.hoisted(() => ({ saveRange: vi.fn(), loadDays: vi.fn(), codeTotals: vi.fn(), dayCodes: vi.fn(), dayCounts: vi.fn(), monthCodes: vi.fn() }))
vi.mock('@/lib/storage/revenue', () => ({ createRevenueStore: vi.fn(() => store) }))
const { readDays, readOtherDays, readMonths, readMonthSections } = vi.hoisted(() => ({ readDays: vi.fn(), readOtherDays: vi.fn(), readMonths: vi.fn(), readMonthSections: vi.fn() }))
vi.mock('@/lib/storage/stats', () => ({ readDays, readOtherDays, readMonths, readMonthSections }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn(() => ({})) }))

const LAST = '2026-12-24'
const YEARS = madeYears()
const inside = (rows: readonly RevenueDayRow[], { from, to }: DateRange) => rows.filter((row) => row.date >= from && row.date <= to)
const answerOf = (rows: readonly RevenueDayRow[], range: DateRange): RevenueDaysResult => ({ days: inside(rows, range).map((row) => ({ ...row })), codes: [], dayCodes: [] })
const failWith = (code: string) => Object.assign(new Error(code), { code })

beforeEach(() => {
  store.saveRange.mockReset().mockResolvedValue(undefined)
  store.loadDays.mockReset().mockResolvedValue([])
  store.dayCodes.mockReset().mockResolvedValue([])
  store.codeTotals.mockReset().mockResolvedValue([])
  store.dayCounts.mockReset().mockResolvedValue([])
  readMonths.mockReset().mockResolvedValue({ rows: [], dropped: 0, latest: null })
  readMonthSections.mockReset().mockResolvedValue([])
  readDays.mockReset().mockResolvedValue({ rows: [], dropped: 0, latest: null, fromFile: false })
  readOtherDays.mockReset().mockResolvedValue([])
})

describe('useDeepDays (REQ-20901)', () => {
  const read = (props: { on: boolean; revision: number; uis?: boolean }) =>
    renderHook(({ on, revision, uis = false }: { on: boolean; revision: number; uis?: boolean }) => useDeepDays({ on, lastDay: LAST, revision, uis }), { initialProps: props })

  it('AC-20901.2 탭을 열기 전에는 읽지 않고, 열면 25달치를 한 번 읽고, 다시 와도 또 읽지 않는다', async () => {
    store.loadDays.mockResolvedValue(YEARS)
    const { result, rerender } = read({ on: false, revision: 0 })
    expect(store.loadDays).not.toHaveBeenCalled()
    rerender({ on: true, revision: 0 })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(store.loadDays).toHaveBeenCalledExactlyOnceWith({ from: '2024-12-01', to: LAST })
    expect(result.current.sales).toHaveLength(YEARS.length)
    expect(readDays).not.toHaveBeenCalled()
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

  it('AC-20902.2 의사랑은 통계 날 숫자도 25달을 함께 읽고, 하나라도 실패하면 failed다', async () => {
    const stat = { day: '2025-01-02' } as unknown as DayPayload
    store.loadDays.mockResolvedValue(YEARS)
    readDays.mockRejectedValueOnce(failWith('E-STATS-READ-FAILED')).mockResolvedValueOnce({ rows: [stat], dropped: 0, latest: null, fromFile: false })
    const { result } = read({ on: true, revision: 0, uis: true })
    await waitFor(() => expect(result.current.state).toBe('failed'))
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(readDays).toHaveBeenLastCalledWith({ from: '2024-12-01', to: LAST })
    expect(result.current.stats).toEqual([stat])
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

describe('useDeepRx (REQ-21101)', () => {
  const SALES = madeSaved(YEARS)
  const CODES = madeDayCodes(YEARS)
  const month = (id: string, name: string) => ({ month: id, rx: [{ code: 'mt030', name }] })
  const read = (props: { on: boolean; sales?: typeof SALES }) =>
    renderHook(({ on, sales = SALES }: { on: boolean; sales?: typeof SALES }) => useDeepRx({ on, sales, lastDay: LAST }), { initialProps: props })

  it('AC-21101.2 [처방]을 누르기 전에는 읽지 않고, 누르면 달마다 합과 견줄 두 합을 한 번 읽고 다시 와도 또 읽지 않는다', async () => {
    let now = 0
    let most = 0
    store.codeTotals.mockImplementation(async (range: DateRange) => {
      most = Math.max(most, ++now)
      await Promise.resolve()
      now--
      return madeTotals(CODES, range)
    })
    readMonths.mockResolvedValue({ rows: [month('2026-10', '옛 이름'), month('2026-12', '도수치료 30분')], dropped: 0, latest: null })
    const { result, rerender } = read({ on: false })
    expect(store.codeTotals).not.toHaveBeenCalled()
    rerender({ on: true })
    expect(result.current.state).toBe('reading')
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(store.codeTotals).toHaveBeenCalledTimes(27)
    expect(most).toBeLessThanOrEqual(6)
    expect(readMonths).toHaveBeenCalledExactlyOnceWith({ from: '2024-12', to: '2026-12' })
    expect(result.current.names.get('MT030')).toBe('도수치료 30분')
    expect(result.current.book!.months).toHaveLength(25)
    rerender({ on: false })
    rerender({ on: true })
    expect(store.codeTotals).toHaveBeenCalledTimes(27)
  })

  it('AC-21101.2 날 줄을 새로 읽었으면 앞 숫자를 보인 채 다시 읽고, 늦게 온 앞 답은 버린다', async () => {
    store.codeTotals.mockImplementation(async (range: DateRange) => madeTotals(CODES, range))
    const { result, rerender } = read({ on: true })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    const before = result.current.book
    const late: (() => void)[] = []
    store.codeTotals.mockImplementation((range: DateRange) => new Promise((ok) => late.push(() => ok(madeTotals(CODES, range)))))
    rerender({ on: true, sales: [...SALES] })
    expect(result.current).toMatchObject({ state: 'ready', book: before })
    store.codeTotals.mockImplementation(async () => [])
    rerender({ on: true, sales: SALES.slice(-3) })
    await waitFor(() => expect(result.current.book!.months).toEqual(['2026-12']))
    const last = result.current.book
    await act(async () => late.forEach((ok) => ok()))
    expect(result.current.book).toBe(last)
  })

  it('AC-21101.3 합을 하나라도 못 읽으면 failed이고 [다시 읽기]로 다시 읽는다. 이름만 못 읽으면 넘어간다', async () => {
    store.codeTotals.mockImplementation(async (range: DateRange) => madeTotals(CODES, range)).mockRejectedValueOnce(failWith('E-STATS-READ-FAILED'))
    readMonths.mockRejectedValue(failWith('E-STATS-READ-FAILED'))
    const { result } = read({ on: true })
    await waitFor(() => expect(result.current.state).toBe('failed'))
    expect(result.current.book).toBeNull()
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(result.current.names.size).toBe(0)
  })

  it('AC-21101.3 저장된 날이 없으면 읽지 않는다', () => {
    const { result } = read({ on: true, sales: [] })
    expect(store.codeTotals).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ state: 'ready', book: null })
  })
})

describe('useDeepDaily (REQ-21301)', () => {
  const SALES = madeSaved(YEARS)
  const CODES = madeDaily(YEARS)
  const COUNTS = madeCounts(CODES)
  const read = (props: { on: boolean; sales?: typeof SALES }) =>
    renderHook(({ on, sales = SALES }: { on: boolean; sales?: typeof SALES }) => useDeepDaily({ on, sales, lastDay: LAST }), { initialProps: props })

  it('AC-21301.2 [하루 치료량]을 누르기 전에는 읽지 않고, 누르면 25달치 건수와 13달 금액을 한 번씩 읽고 다시 와도 또 읽지 않는다', async () => {
    store.dayCounts.mockResolvedValue(COUNTS)
    store.codeTotals.mockImplementation(async (range: DateRange) => madeTotals(CODES, range))
    readMonths.mockResolvedValue({ rows: [{ month: '2026-12', rx: [{ code: 'mt030', name: '도수치료 30분' }] }], dropped: 0, latest: null })
    const { result, rerender } = read({ on: false })
    expect(store.dayCounts).not.toHaveBeenCalled()
    rerender({ on: true })
    expect(result.current.state).toBe('reading')
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(store.dayCounts).toHaveBeenCalledExactlyOnceWith({ from: '2024-12-01', to: LAST })
    expect(store.codeTotals).toHaveBeenCalledExactlyOnceWith({ from: '2025-12-01', to: LAST })
    expect(result.current.names.get('MT030')).toBe('도수치료 30분')
    expect(result.current.book!.days).toHaveLength(YEARS.filter(({ visits }) => visits !== 0).length)
    rerender({ on: false })
    rerender({ on: true })
    expect(store.dayCounts).toHaveBeenCalledTimes(1)
  })

  it('AC-21301.2 날 줄을 새로 읽었으면 앞 숫자를 보인 채 다시 읽는다', async () => {
    store.dayCounts.mockResolvedValue(COUNTS)
    const { result, rerender } = read({ on: true })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    const before = result.current.book
    rerender({ on: true, sales: SALES.slice(-3) })
    expect(result.current).toMatchObject({ state: 'ready', book: before })
    await waitFor(() => expect(result.current.book!.months).toEqual(['2026-12']))
  })

  it.each(['dayCounts', 'codeTotals'] as const)('AC-21301.3 %s를 못 읽으면 failed이고 [다시 읽기]로 다시 읽는다. 이름만 못 읽으면 넘어간다', async (which) => {
    store[which].mockRejectedValueOnce(failWith('E-STATS-READ-FAILED'))
    readMonths.mockRejectedValue(failWith('E-STATS-READ-FAILED'))
    const { result } = read({ on: true })
    await waitFor(() => expect(result.current.state).toBe('failed'))
    expect(result.current.book).toBeNull()
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(result.current.names.size).toBe(0)
  })

  it('AC-21301.3 저장된 날이 없으면 읽지 않는다', () => {
    const { result } = read({ on: true, sales: [] })
    expect(store.dayCounts).not.toHaveBeenCalled()
    expect(result.current).toMatchObject({ state: 'ready', book: null })
  })
})

describe('useDeepTreated (REQ-21401)', () => {
  const SALES = madeSaved(YEARS)
  const CODES = madeDaily(YEARS)
  const PAYLOADS = madePayloads(YEARS, madeGiven(YEARS, CODES), [])
  const read = (props: { on: boolean; sales?: typeof SALES }) =>
    renderHook(({ on, sales = SALES }: { on: boolean; sales?: typeof SALES }) => useDeepTreated({ on, sales, lastDay: LAST }), { initialProps: props })
  const answer = () => {
    readMonthSections.mockResolvedValue(madeMonths(YEARS))
    readMonths.mockResolvedValue({ rows: PAYLOADS, dropped: 0, latest: null })
    store.dayCounts.mockResolvedValue(madeCounts(CODES))
  }

  it('AC-21401.2 [치료받은 분]을 누르기 전에는 읽지 않고, 누르면 끝난 25달치를 한 번씩 읽고 다시 와도 또 읽지 않는다', async () => {
    answer()
    const early = madeYears({ from: '2024-11-01', to: '2024-11-30' })
    store.loadDays.mockResolvedValue(madeSaved(early))
    readMonthSections.mockResolvedValue([...madeMonths(early), ...madeMonths(YEARS)])
    readMonths.mockResolvedValue({ rows: [...madePayloads(early, madeGiven(early, []), []), ...PAYLOADS], dropped: 0, latest: null })
    const { result, rerender } = read({ on: false })
    expect(readMonths).not.toHaveBeenCalled()
    rerender({ on: true })
    expect(result.current.state).toBe('reading')
    await waitFor(() => expect(result.current.state).toBe('ready'))
    const months = { from: '2024-11', to: '2026-11' }
    expect(readMonths).toHaveBeenCalledExactlyOnceWith(months)
    expect(readMonthSections).toHaveBeenCalledExactlyOnceWith(months)
    expect(store.dayCounts).toHaveBeenCalledExactlyOnceWith({ from: '2024-11-01', to: '2026-11-30' })
    expect(store.loadDays).toHaveBeenCalledExactlyOnceWith({ from: '2024-11-01', to: '2024-11-30' })
    expect(result.current.book!.months).toHaveLength(25)
    expect(result.current.book!.months.every(({ state, counts }) => state === 'ok' && counts !== null)).toBe(true)
    expect(result.current.book!.running).toBe('2026-12')
    rerender({ on: false })
    rerender({ on: true })
    expect(readMonths).toHaveBeenCalledTimes(1)
  })

  it('AC-21401.2 날 줄을 새로 읽었으면 앞 숫자를 보인 채 다시 읽는다', async () => {
    answer()
    const { result, rerender } = read({ on: true })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    const before = result.current.book
    readMonths.mockResolvedValue({ rows: [], dropped: 0, latest: null })
    rerender({ on: true, sales: [...SALES] })
    expect(result.current).toMatchObject({ state: 'ready', book: before })
    await waitFor(() => expect(result.current.book).not.toBe(before))
    expect(result.current.book!.months.every(({ state }) => state === 'none')).toBe(true)
  })

  it('AC-21401.3 넷 가운데 하나라도 못 읽으면 failed이고 [다시 읽기]로 다시 읽는다. 저장된 날이 없으면 읽지 않는다', async () => {
    for (const fail of [readMonths, readMonthSections, store.dayCounts, store.loadDays]) {
      answer()
      fail.mockRejectedValueOnce(failWith('E-STATS-READ-FAILED'))
      const { result, unmount } = read({ on: true })
      await waitFor(() => expect(result.current.state).toBe('failed'))
      expect(result.current.book).toBeNull()
      act(() => result.current.retry())
      await waitFor(() => expect(result.current.state).toBe('ready'))
      unmount()
    }
    readMonths.mockClear()
    const { result } = read({ on: true, sales: [] })
    expect(result.current).toMatchObject({ state: 'ready', book: null })
    expect(readMonths).not.toHaveBeenCalled()
  })
})

describe('useDeepWho (REQ-21201)', () => {
  const SALES = madeSaved(YEARS)
  const read = (props: { on: boolean; sales?: typeof SALES }) =>
    renderHook(({ on, sales = SALES }: { on: boolean; sales?: typeof SALES }) => useDeepWho({ on, sales, lastDay: LAST }), { initialProps: props })

  it('AC-21201.2 [환자]를 누르기 전에는 읽지 않고, 누르면 끝난 25달치를 한 번 읽고 다시 와도 또 읽지 않는다', async () => {
    const early = madeYears({ from: '2024-11-01', to: '2024-11-30' })
    store.loadDays.mockResolvedValue(madeSaved(early))
    readMonthSections.mockResolvedValue([...madeMonths(early), ...madeMonths(YEARS)])
    const { result, rerender } = read({ on: false })
    expect(readMonthSections).not.toHaveBeenCalled()
    rerender({ on: true })
    expect(result.current.state).toBe('reading')
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(readMonthSections).toHaveBeenCalledExactlyOnceWith({ from: '2024-11', to: '2026-11' })
    // 날 줄은 깊이 보기가 읽은 것보다 앞선 한 달만 더 읽는다
    expect(store.loadDays).toHaveBeenCalledExactlyOnceWith({ from: '2024-11-01', to: '2024-11-30' })
    expect(result.current.book!.months).toHaveLength(25)
    expect(result.current.book!.months.every(({ state }) => state === 'ok')).toBe(true)
    rerender({ on: false })
    rerender({ on: true })
    expect(readMonthSections).toHaveBeenCalledTimes(1)
  })

  it('AC-21201.2 날 줄을 새로 읽었으면 앞 숫자를 보인 채 다시 읽는다', async () => {
    readMonthSections.mockResolvedValue(madeMonths(YEARS))
    const { result, rerender } = read({ on: true })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    const before = result.current.book
    readMonthSections.mockResolvedValue([])
    rerender({ on: true, sales: [...SALES] })
    expect(result.current).toMatchObject({ state: 'ready', book: before })
    await waitFor(() => expect(result.current.book).not.toBe(before))
    expect(result.current.book!.months.every(({ state }) => state === 'none')).toBe(true)
  })

  it('AC-21201.3 못 읽으면 failed이고 [다시 읽기]로 다시 읽는다. 저장된 날이 없으면 읽지 않는다', async () => {
    readMonthSections.mockRejectedValueOnce(failWith('E-STATS-READ-FAILED'))
    const { result } = read({ on: true })
    await waitFor(() => expect(result.current.state).toBe('failed'))
    expect(result.current.book).toBeNull()
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state).toBe('ready'))
    readMonthSections.mockClear()
    const empty = read({ on: true, sales: [] })
    expect(empty.result.current).toMatchObject({ state: 'ready', book: null })
    expect(readMonthSections).not.toHaveBeenCalled()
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
    expect(result.current.view).toMatchObject({ kind: 'done', days: 54, diffs: [], left: 0, unread: [], unsure: [], stop: null })
    expect(store.saveRange).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
  })

  it('AC-20908.3 다른 날 · 저장 안 된 날만 비트 값으로 저장하고, 다시 읽어 같은지 본 뒤 알린다', async () => {
    const saved = YEARS.filter((row) => row.date !== '2026-12-03').map((row) => (row.date === '2026-12-04' ? { ...row, total: row.total! - 1, insurer: row.insurer! - 1 } : row))
    const { onSaved, result, table } = setup(saved)
    await act(() => result.current.check(RANGE))
    expect(store.saveRange).toHaveBeenCalledTimes(1)
    expect(store.saveRange.mock.calls[0]![0]).toEqual({ from: '2026-12-03', to: '2026-12-04' })
    expect(store.saveRange.mock.calls[0]![1].days.map((row: RevenueDayRow) => row.date)).toEqual(['2026-12-03', '2026-12-04'])
    const real = YEARS.find((row) => row.date === '2026-12-04')!
    expect(result.current.view).toMatchObject({
      kind: 'done', days: 54, left: 0, stop: null,
      diffs: [
        { day: '2026-12-03', missing: true },
        { day: '2026-12-04', missing: false, changes: [{ name: '매출', from: real.total! - 1, to: real.total }, { name: '공단부담', from: real.insurer! - 1, to: real.insurer }] },
      ],
    })
    expect(table.get('2026-12-04')).toMatchObject({ total: real.total })
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-20908.3 저장한 뒤에도 비트와 다르면 고쳤다고 말하지 않는다', async () => {
    const { result } = setup(YEARS.filter((row) => row.date !== '2026-12-03'))
    store.saveRange.mockImplementation(async () => undefined)
    await act(() => result.current.check({ from: '2026-12-01', to: LAST }))
    expect(result.current.view).toMatchObject({ kind: 'done', days: 24, diffs: [], left: 1, stop: { code: 'E-REVENUE-SAVE-FAILED' } })
  })

  it('AC-20908.3 고치는 날의 처방 줄만 함께 저장하고, 비트가 모르는 날에서는 끊어 그날을 건드리지 않는다', async () => {
    const { call, result } = setup(YEARS.map((row) => (['2026-12-02', '2026-12-09'].includes(row.date) ? { ...row, visits: row.visits! + 1 } : row)))
    const codes: RevenueDayCodeRow[] = ['2026-12-01', '2026-12-02', '2026-12-09'].map((date) => [date, 'A1', 1, 100, 2])
    const bit = YEARS.map((row) => (row.date === '2026-12-04' ? { ...row, visits: null, newPatients: null, returnVisits: null } : row))
    call.mockImplementation(async (range) => ({ ...answerOf(bit, range), dayCodes: codes }))
    store.dayCodes.mockImplementation(async ({ from, to }: DateRange) => codes.filter(([day]) => day >= from && day <= to).map(([day, code, count, amount]) => [day, code, count, amount]))
    await act(() => result.current.check({ from: '2026-12-01', to: LAST }))
    expect(store.saveRange.mock.calls.map(([range, answer]) => [range, answer.dayCodes])).toEqual([
      [{ from: '2026-12-02', to: '2026-12-02' }, [codes[1]]],
      [{ from: '2026-12-09', to: '2026-12-09' }, [codes[2]]],
    ])
  })

  it('AC-21109.1 접수 · 금액이 같아도 처방 줄이 다르면 그날을 비트 값으로 고치고, 처방 줄까지 다시 읽어 확인한다', async () => {
    const { call, onSaved, result } = setup(madeSaved(YEARS))
    const range = { from: '2026-12-01', to: LAST }
    const bit: RevenueDayCodeRow[] = [['2026-12-02', 'A1', 2, 200, 2], ['2026-12-03', 'A1', 1, 100, 1]]
    call.mockImplementation(async (span) => ({ ...answerOf(YEARS, span), dayCodes: bit }))
    const table: RevenueDayCodeRow[] = [['2026-12-02', 'A1', 2, 199], ['2026-12-03', 'A1', 1, 100]]
    store.dayCodes.mockImplementation(async ({ from, to }: DateRange) => table.filter(([day]) => day >= from && day <= to))
    const save = store.saveRange.getMockImplementation()!
    store.saveRange.mockImplementation(async (span: DateRange, answer: RevenueDaysResult) => {
      await save(span, answer)
      table[0] = ['2026-12-02', 'A1', 2, 200]
    })
    await act(() => result.current.check(range))
    expect(store.dayCodes.mock.calls.map(([span]) => span)).toEqual([range, { from: '2026-12-02', to: '2026-12-02' }])
    expect(store.saveRange.mock.calls.map(([span, answer]) => [span, answer.dayCodes])).toEqual([[{ from: '2026-12-02', to: '2026-12-02' }, [bit[0]]]])
    expect(result.current.view).toMatchObject({ kind: 'done', days: 24, left: 0, stop: null, diffs: [{ day: '2026-12-02', changes: [{ name: '처방', to: 1, rx: 'differ' }] }] })
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-21109.1 고친 뒤에도 처방 줄이 비트와 다르면 고쳤다고 말하지 않는다', async () => {
    const { call, result } = setup(madeSaved(YEARS))
    call.mockImplementation(async (span) => ({ ...answerOf(YEARS, span), dayCodes: [['2026-12-02', 'A1', 2, 200, 2]] }))
    await act(() => result.current.check({ from: '2026-12-01', to: LAST }))
    expect(store.saveRange).toHaveBeenCalledTimes(1)
    expect(result.current.view).toMatchObject({ kind: 'done', diffs: [], left: 1, stop: { code: 'E-REVENUE-SAVE-FAILED' } })
  })

  it('AC-21109.2 처방 줄 없이 저장된 진료한 날은 비트 처방으로 채운다', async () => {
    const { call, result, table } = setup(madeSaved(YEARS, ['2026-12-02']))
    const bit: RevenueDayCodeRow[] = [['2026-12-02', 'A1', 2, 200, 2], ['2026-12-02', 'B1', 1, 50, 1]]
    call.mockImplementation(async (span) => ({ ...answerOf(YEARS, span), dayCodes: bit }))
    let filled = false
    store.dayCodes.mockImplementation(async () => (filled ? bit : []))
    store.saveRange.mockImplementation(async (_span: DateRange, answer: RevenueDaysResult) => {
      filled = true
      for (const row of answer.days) table.set(row.date, { ...row, dayCodes: true } as RevenueDayRow)
    })
    await act(() => result.current.check({ from: '2026-12-01', to: LAST }))
    expect(result.current.view).toMatchObject({ kind: 'done', left: 0, stop: null, diffs: [{ day: '2026-12-02', changes: [{ name: '처방', to: 2, rx: 'fill' }] }] })
  })

  it('AC-20908.3 고치다가 멈추면 고친 날과 못 고친 날을 가른다', async () => {
    const { onSaved, result, table } = setup(YEARS.map((row) => (['2026-11-10', '2026-12-02'].includes(row.date) ? { ...row, visits: row.visits! + 1 } : row)))
    const save = store.saveRange.getMockImplementation()!
    store.saveRange.mockImplementationOnce(save).mockRejectedValueOnce(failWith('E-REVENUE-SAVE-FAILED'))
    await act(() => result.current.check(RANGE))
    expect(result.current.view).toMatchObject({ kind: 'done', days: 54, diffs: [{ day: '2026-12-02' }], left: 1, stop: { code: 'E-REVENUE-SAVE-FAILED' } })
    expect(table.get('2026-12-02')!.visits).toBe(YEARS.find((row) => row.date === '2026-12-02')!.visits)
    expect(onSaved).toHaveBeenCalledTimes(1)
  })

  it('AC-20908.4 비트가 숫자를 정하지 못한 날은 저장된 숫자를 지우지 않고 같다고 세지도 않는다', async () => {
    const bit = YEARS.map((row) => (row.date === '2026-12-02' ? { ...row, visits: null, newPatients: null, returnVisits: null } : row))
    const { onSaved, result } = setup(YEARS, bit)
    await act(() => result.current.check({ from: '2026-12-01', to: LAST }))
    expect(store.saveRange).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(result.current.view).toMatchObject({ kind: 'done', days: 23, diffs: [], left: 0, unsure: ['2026-12-02'], stop: null })
  })

  it('AC-20908.4 다시 이어진 도우미가 옛 판이라 총투여량 없는 답이 오면 저장하지 않고 업데이트하라고 한다', async () => {
    const { call, result } = setup(YEARS.slice(0, -3))
    const old: RevenueDayCodeRow[] = [['2026-12-02', 'A1', 1, 100]]
    for (const dayCodes of [old, undefined]) {
      call.mockImplementationOnce(async (range) => ({ ...answerOf(YEARS, range), dayCodes }))
      await act(() => result.current.check({ from: '2026-12-01', to: LAST }))
      expect(result.current.view).toMatchObject({ kind: 'done', days: 0, stop: { code: 'E-HELPER-OLD' } })
    }
    expect(store.saveRange).not.toHaveBeenCalled()
  })

  it('AC-20908.4 읽다가 실패하면 거기까지 견준 결과와 오류 번호를 주고 아무것도 저장하지 않는다', async () => {
    const { call, onSaved, result } = setup(YEARS.map((row) => (row.date === '2026-12-02' ? { ...row, visits: row.visits! + 1 } : row)))
    call.mockImplementationOnce(async (range) => answerOf(YEARS, range)).mockRejectedValueOnce(failWith('E-BRIDGE-DISCONNECTED'))
    await act(() => result.current.check(RANGE))
    expect(result.current.view).toMatchObject({ kind: 'done', days: 31, checkedFrom: '2026-11-24', diffs: [], left: 1, stop: { code: 'E-BRIDGE-DISCONNECTED' } })
    expect(store.saveRange).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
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

  it('AC-20908.4 고치기 전에 화면을 떠나면 저장하지 않는다', async () => {
    const { call, result, unmount } = setup(YEARS.slice(0, -3))
    const range = { from: '2026-12-01', to: LAST }
    call.mockImplementationOnce(async (span) => {
      unmount()
      return answerOf(YEARS, span)
    })
    await result.current.check(range)
    expect(store.saveRange).not.toHaveBeenCalled()
  })

  it('AC-20908.6 새 덩어리에 저장된 날이 없어도, 뒤 덩어리에서 다른 의원 비트로 보이면 앞 덩어리도 저장하지 않는다', async () => {
    const { call, onSaved, result } = setup(YEARS.filter((row) => row.date < '2026-11-24'), madeYears({ seed: 99, dip: 0.5 }))
    await act(() => result.current.check(RANGE))
    expect(call).toHaveBeenCalledTimes(2)
    expect(store.saveRange).not.toHaveBeenCalled()
    expect(onSaved).not.toHaveBeenCalled()
    expect(result.current.view).toMatchObject({ kind: 'done', diffs: [], left: 0, stop: { stranger: expect.any(Number) } })
  })

  it('AC-20908.6 고른 기간에 저장된 날이 다섯보다 적으면 바로 앞 31일을 먼저 견줘 본다', async () => {
    const range = { from: '2026-12-22', to: LAST }
    const other = setup(YEARS.filter((row) => row.date < '2026-12-22'), madeYears({ seed: 99, dip: 0.5 }))
    await act(() => other.result.current.check(range))
    expect(other.call.mock.calls.map(([span]) => span)).toEqual([range, { from: '2026-11-21', to: '2026-12-21' }])
    expect(other.result.current.view).toMatchObject({ diffs: [], stop: { stranger: expect.any(Number) } })
    expect(store.saveRange).not.toHaveBeenCalled()
    // 같은 의원이면 고친다. 앞 31일은 견주기만 하고 고치지 않는다
    const same = setup(YEARS.filter((row) => row.date < '2026-12-22').map((row) => (row.date === '2026-12-02' ? { ...row, visits: row.visits! + 1 } : row)))
    await act(() => same.result.current.check(range))
    expect(store.saveRange.mock.calls.map(([span]) => span)).toEqual([range])
    expect(same.result.current.view).toMatchObject({ days: 3, left: 0, stop: null })
    // 처음 저장하는 의원(앞에도 저장된 날이 없음)은 견줄 것이 없어 그대로 넣는다
    store.saveRange.mockClear()
    const fresh = setup([])
    await act(() => fresh.result.current.check(range))
    expect(store.saveRange).toHaveBeenCalledTimes(1)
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

describe('useDeepAgain (REQ-21501)', () => {
  const ALL = madeYears({ from: '2024-10-01' })
  const CAME = madeDayRows(madeCame(ALL), LAST)
  const SALES = madeSaved(ALL.filter(({ date }) => date >= '2024-12-01'))
  const read = (props: { on: boolean; sales?: typeof SALES }) =>
    renderHook(({ on, sales = SALES }: { on: boolean; sales?: typeof SALES }) => useDeepAgain({ on, sales, lastDay: LAST }), { initialProps: props })
  const answer = () => {
    store.loadDays.mockResolvedValue(madeSaved(ALL.filter(({ date }) => date < '2024-12-01')))
    readDays.mockResolvedValue({ rows: CAME, dropped: 0, latest: null, fromFile: false })
  }

  it('AC-21501.2 [재방문]을 누르기 전에는 읽지 않고, 누르면 끝난 26달과 그 앞 30일치를 한 번씩 읽고 다시 와도 또 읽지 않는다', async () => {
    answer()
    const { result, rerender } = read({ on: false })
    expect(readDays).not.toHaveBeenCalled()
    rerender({ on: true })
    expect(result.current.state).toBe('reading')
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(readDays).toHaveBeenCalledExactlyOnceWith({ from: '2024-09-01', to: LAST })
    expect(readOtherDays).toHaveBeenCalledExactlyOnceWith({ from: '2024-09-01', to: LAST })
    expect(store.loadDays).toHaveBeenCalledExactlyOnceWith({ from: '2024-09-01', to: '2024-11-30' })
    expect(result.current.book!.months).toHaveLength(26)
    expect(result.current.book!.months.slice(1).every(({ states }) => states.every((state) => state === 'ok'))).toBe(true)
    rerender({ on: false })
    rerender({ on: true })
    expect(readDays).toHaveBeenCalledTimes(1)
  })

  it('AC-21501.2 날 줄을 새로 읽었으면 앞 숫자를 보인 채 다시 읽는다', async () => {
    answer()
    const { result, rerender } = read({ on: true })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    const before = result.current.book
    readDays.mockResolvedValue({ rows: [], dropped: 0, latest: null, fromFile: false })
    rerender({ on: true, sales: [...SALES] })
    expect(result.current).toMatchObject({ state: 'ready', book: before })
    await waitFor(() => expect(result.current.book).not.toBe(before))
    expect(result.current.book!.months[1]!.states).toEqual(['none', 'none', 'none'])
  })

  it('AC-21502.5 파일로 저장한 날이 든 달은 다시 불러올 달이다', async () => {
    answer()
    readOtherDays.mockResolvedValue(['2026-10-15'])
    const { result } = read({ on: true })
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(result.current.book!.months.slice(1, 3).map(({ month, states }) => [month, ...states])).toEqual([['2026-10', 'stale', 'stale', 'stale'], ['2026-09', 'ok', 'ok', 'ok']])
  })

  it('AC-21501.3 셋 가운데 하나라도 못 읽으면 failed이고 [다시 읽기]로 다시 읽는다. 저장된 날이 없으면 읽지 않는다', async () => {
    for (const fail of [readDays, readOtherDays, store.loadDays]) {
      answer()
      fail.mockRejectedValueOnce(failWith('E-STATS-READ-FAILED'))
      const { result, unmount } = read({ on: true })
      await waitFor(() => expect(result.current.state).toBe('failed'))
      expect(result.current.book).toBeNull()
      act(() => result.current.retry())
      await waitFor(() => expect(result.current.state).toBe('ready'))
      unmount()
    }
    readDays.mockClear()
    const { result } = read({ on: true, sales: [] })
    expect(result.current).toMatchObject({ state: 'ready', book: null })
    expect(readDays).not.toHaveBeenCalled()
  })
})
