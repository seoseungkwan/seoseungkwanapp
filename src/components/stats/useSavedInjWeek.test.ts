// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readInjWeeks } from '@/lib/storage/injWeeks'
import type { InjCell, InjWeekMonth, InjWeekSaved } from '@/types/injWeek'
import { useSavedInjWeek } from './useSavedInjWeek'

// 주사치료 현황 저장본 읽기 훅 (inj-save REQ-8205 AC-8205.1, design.md §3 '읽기'). 저장소는 가짜다. 원장님 이름·숫자는 모두 지어낸 값이다.
// 답은 잡아 두었다(deferred) 푼다. '언제 읽고 어느 답을 쓰는가'만 본다(그리기는 InjWeekSection의 일)

vi.mock('@/lib/storage/injWeeks', () => ({ readInjWeeks: vi.fn(), saveInjWeeks: vi.fn(), readInjWeekMarks: vi.fn() }))

const cell = (n: number): InjCell => ({ days: n, fresh: 2 * n, freshInj: n, again: 8 * n, againInj: 4 * n, amount: 100_000 * n })
// 2026년 10월(1일 목요일): 주차 다섯
const WEEKS = [
  ['2026-10-01', '2026-10-03'],
  ['2026-10-04', '2026-10-10'],
  ['2026-10-11', '2026-10-17'],
  ['2026-10-18', '2026-10-24'],
  ['2026-10-25', '2026-10-31'],
].map(([from, to]) => ({ from: from!, to: to!, loaded: true }))
const OCT: InjWeekMonth = {
  month: '2026-10',
  from: '2026-10-01',
  to: '2026-10-31',
  last: '2026-10-31',
  weeks: WEEKS,
  doctors: [{ name: '가짜원장', weeks: WEEKS.map(() => cell(1)), total: cell(5) }],
  total: cell(5),
}
const ROW: InjWeekSaved = { month: '2026-10', grp: 't0123456789abcdef', group: '가짜 주사 묶음', savedAt: '2026-11-12T09:30:00+00:00', page: { month: OCT, previous: null, fates: [], fees: null } }
const OTHER: InjWeekSaved = { ...ROW, savedAt: '2026-11-13T00:05:00+00:00' }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const draw = (enabled: boolean) => renderHook((p: { enabled: boolean }) => useSavedInjWeek(p.enabled), { initialProps: { enabled } })
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done))))

beforeEach(() => {
  vi.mocked(readInjWeeks).mockReset()
})

afterEach(() => {
  cleanup()
})

describe('useSavedInjWeek (AC-8205.1)', () => {
  it('AC-8205.1: 꺼져 있으면 읽지 않고 null이다', async () => {
    const view = draw(false)
    await settle()
    expect(readInjWeeks).not.toHaveBeenCalled()
    expect(view.result.current).toBeNull()
  })

  it('AC-8205.1: 켜지면 저장본을 한 번 읽고, 읽는 동안은 null이며, 다 읽으면 { ready, rows }다', async () => {
    const answer = deferred<InjWeekSaved[]>()
    vi.mocked(readInjWeeks).mockReturnValue(answer.promise)
    const view = draw(true)
    expect(readInjWeeks).toHaveBeenCalledTimes(1)
    expect(readInjWeeks).toHaveBeenCalledWith()
    expect(view.result.current).toBeNull()
    await act(async () => answer.resolve([ROW]))
    expect(view.result.current).toEqual({ kind: 'ready', rows: [ROW] })
  })

  it('AC-8205.1: 저장본이 하나도 없으면 빈 rows의 ready다', async () => {
    vi.mocked(readInjWeeks).mockResolvedValue([])
    const view = draw(true)
    await waitFor(() => expect(view.result.current).toEqual({ kind: 'ready', rows: [] }))
  })

  it('AC-8205.1: 꺼진 채 시작해 켜지면 그때 한 번 읽는다', async () => {
    vi.mocked(readInjWeeks).mockResolvedValue([ROW])
    const view = draw(false)
    await settle()
    expect(readInjWeeks).not.toHaveBeenCalled()
    view.rerender({ enabled: true })
    await waitFor(() => expect(view.result.current).toEqual({ kind: 'ready', rows: [ROW] }))
    expect(readInjWeeks).toHaveBeenCalledTimes(1)
  })

  it('AC-8205.1: 켜진 채 다시 그려도 다시 읽지 않고 같은 답이다', async () => {
    vi.mocked(readInjWeeks).mockResolvedValue([ROW])
    const view = draw(true)
    await waitFor(() => expect(view.result.current).not.toBeNull())
    const first = view.result.current
    view.rerender({ enabled: true })
    view.rerender({ enabled: true })
    await settle()
    expect(readInjWeeks).toHaveBeenCalledTimes(1)
    expect(view.result.current).toBe(first)
  })

  it('AC-8205.1: 꺼지면 읽은 답이 있어도 null이고, 다시 켜지면 한 번 더 읽어 새 답이 올 때까지 null이다', async () => {
    vi.mocked(readInjWeeks).mockResolvedValueOnce([ROW])
    const view = draw(true)
    await waitFor(() => expect(view.result.current).toEqual({ kind: 'ready', rows: [ROW] }))
    view.rerender({ enabled: false })
    expect(view.result.current).toBeNull()
    await settle()
    expect(readInjWeeks).toHaveBeenCalledTimes(1)
    const again = deferred<InjWeekSaved[]>()
    vi.mocked(readInjWeeks).mockReturnValueOnce(again.promise)
    view.rerender({ enabled: true })
    expect(readInjWeeks).toHaveBeenCalledTimes(2)
    expect(view.result.current).toBeNull()
    await act(async () => again.resolve([OTHER]))
    expect(view.result.current).toEqual({ kind: 'ready', rows: [OTHER] })
  })

  it('AC-8205.1: 꺼졌다 켜지는 사이 늦게 온 앞 답은 쓰지 않는다(앞 답이 뒤 답보다 늦게 와도)', async () => {
    const first = deferred<InjWeekSaved[]>()
    const second = deferred<InjWeekSaved[]>()
    vi.mocked(readInjWeeks).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const view = draw(true)
    view.rerender({ enabled: false })
    view.rerender({ enabled: true })
    expect(readInjWeeks).toHaveBeenCalledTimes(2)
    await act(async () => second.resolve([OTHER]))
    expect(view.result.current).toEqual({ kind: 'ready', rows: [OTHER] })
    await act(async () => first.resolve([ROW]))
    expect(view.result.current).toEqual({ kind: 'ready', rows: [OTHER] })
  })

  it('AC-8205.1: 꺼진 뒤 온 답은 쓰지 않는다(꺼진 동안 null)', async () => {
    const answer = deferred<InjWeekSaved[]>()
    vi.mocked(readInjWeeks).mockReturnValueOnce(answer.promise)
    const view = draw(true)
    view.rerender({ enabled: false })
    await act(async () => answer.resolve([ROW]))
    expect(view.result.current).toBeNull()
  })

  it('AC-8205.1: 읽기에 실패하면 { failed, 오류 번호 }다(저장소가 던진 E-STATS-READ-FAILED 그대로)', async () => {
    vi.mocked(readInjWeeks).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-READ-FAILED' }))
    const view = draw(true)
    await waitFor(() => expect(view.result.current).toEqual({ kind: 'failed', code: 'E-STATS-READ-FAILED' }))
    expect(readInjWeeks).toHaveBeenCalledTimes(1)
  })
})
