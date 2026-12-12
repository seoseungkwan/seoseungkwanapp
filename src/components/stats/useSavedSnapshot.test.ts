// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readSnapshots } from '@/lib/storage/snapshots'
import type { ClinicReportNumbers } from '@/types/clinicReport'
import type { SavedSnapshotRow, SnapshotWant } from '@/types/snapshot'
import { tellSnapshotsSaved } from '@/lib/snapshot/savedSignal'
import { composeSnapshot } from './snapshot/compose'
import { useSavedSnapshot } from './useSavedSnapshot'

// 보는 의원 통째 저장본 읽기 훅 (stats-snapshot REQ-4204 AC-4204.1, design.md §4 '읽기', useSavedInjWeek 꼴).
// 저장소는 가짜다. 답은 잡아 두었다(deferred) 푼다. '언제 무슨 열쇠로 읽고 어느 답을 쓰는가'만 본다(합치기는 composeSnapshot 그대로).
// 숫자·날짜는 모두 지어낸 값이다

vi.mock('@/lib/storage/snapshots', () => ({
  readSnapshots: vi.fn(),
  saveSnapshots: vi.fn(),
  readSnapshotMarks: vi.fn(),
  SnapshotStoreError: class extends Error {},
}))

const TODAY = '2026-12-03'
const Q30: SnapshotWant = { kind: 'key', key: 'q30d', month: null }
const Q7: SnapshotWant = { kind: 'key', key: 'q7d', month: null }
const NOV: SnapshotWant = { kind: 'key', key: 'm11', month: '2026-11' }
const CUSTOM: SnapshotWant = { kind: 'custom' }
const OLD: SnapshotWant = { kind: 'old' }

const set = (period: string): ClinicReportNumbers => ({
  ok: true,
  period,
  totalVisits: 10,
  newPatients: 2,
  returnPatients: 8,
  totalAmount: 100_000,
  insurerAmount: 70_000,
  noncoveredAmount: 30_000,
  cashAmount: 10_000,
  cardAmount: 20_000,
  transferAmount: 0,
  treatments: { manual: 1, eswt: 0, carm: 0, sono: 0, cryo: 0 },
  laCodes: [],
  financeUnconfirmed: false,
  notes: [],
})
// all의 report 줄 하나(합치면 report가 생긴다)
const REPORT_ROW: SavedSnapshotRow = {
  key: 'all',
  part: 'report',
  asOf: '2026-12-02',
  span: { from: '2025-01-01', to: '2026-12-02', prevFrom: null, prevTo: null },
  sig: 's0123456789abcdef',
  body: { v: 1, daily: [set('2026-12-02')], monthly: [set('2026-12'), set('2026-11')] },
  updatedAt: '2026-12-02T23:52:00Z',
}
const OTHER_ROW: SavedSnapshotRow = { ...REPORT_ROW, asOf: '2026-12-01', updatedAt: '2026-12-01T23:10:00Z' }

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

type P = { enabled: boolean; want: SnapshotWant; today: string }
const draw = (enabled: boolean, want: SnapshotWant = Q30, today = TODAY) =>
  renderHook((p: P) => useSavedSnapshot(p.enabled, p.want, p.today), { initialProps: { enabled, want, today } })
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done))))
const doneOf = (rows: SavedSnapshotRow[], want: SnapshotWant, today = TODAY) => ({ kind: 'done', ...composeSnapshot(rows, want, today) })

beforeEach(() => {
  vi.mocked(readSnapshots).mockReset()
})

afterEach(cleanup)

describe('useSavedSnapshot (AC-4204.1)', () => {
  it("AC-4204.1: 꺼져 있으면(그 병원 화면·보는 중 아님·의사랑·불러옴) 읽지 않고 'off'다", async () => {
    const view = draw(false)
    await settle()
    expect(readSnapshots).not.toHaveBeenCalled()
    expect(view.result.current).toEqual({ kind: 'off' })
  })

  it("AC-4204.1: 빠른 단추면 [그 열쇠, 'all']을 한 번 읽고, 읽는 동안 'reading', 다 읽으면 composeSnapshot을 합친 'done'이다", async () => {
    const answer = deferred<SavedSnapshotRow[]>()
    vi.mocked(readSnapshots).mockReturnValue(answer.promise)
    const view = draw(true, Q30)
    expect(readSnapshots).toHaveBeenCalledTimes(1)
    expect(readSnapshots).toHaveBeenCalledWith(['q30d', 'all'])
    expect(view.result.current).toEqual({ kind: 'reading' })
    await act(async () => answer.resolve([REPORT_ROW]))
    expect(view.result.current).toEqual(doneOf([REPORT_ROW], Q30))
    expect(view.result.current).toMatchObject({ kind: 'done', key: { kind: 'none' }, report: { asOf: '2026-12-02' } })
  })

  it("AC-4204.1: 고리 안 달이면 [그 m 열쇠, 'all'], custom·old면 ['all']만 읽는다", async () => {
    vi.mocked(readSnapshots).mockResolvedValue([])
    const month = draw(true, NOV)
    await waitFor(() => expect(month.result.current.kind).toBe('done'))
    expect(readSnapshots).toHaveBeenLastCalledWith(['m11', 'all'])
    month.unmount()
    const custom = draw(true, CUSTOM)
    await waitFor(() => expect(custom.result.current).toEqual(doneOf([], CUSTOM)))
    expect(readSnapshots).toHaveBeenLastCalledWith(['all'])
    custom.unmount()
    const old = draw(true, OLD)
    await waitFor(() => expect(old.result.current).toEqual(doneOf([], OLD)))
    expect(readSnapshots).toHaveBeenLastCalledWith(['all'])
    expect(readSnapshots).toHaveBeenCalledTimes(3)
  })

  it('AC-4204.1: 기간을 바꿔 열쇠가 바뀌면 새 열쇠로 다시 읽고, 늦게 온 앞 답은 버린다(앞 답이 뒤 답보다 늦게 와도)', async () => {
    const first = deferred<SavedSnapshotRow[]>()
    const second = deferred<SavedSnapshotRow[]>()
    vi.mocked(readSnapshots).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const view = draw(true, Q30)
    view.rerender({ enabled: true, want: Q7, today: TODAY })
    expect(readSnapshots).toHaveBeenCalledTimes(2)
    expect(readSnapshots).toHaveBeenLastCalledWith(['q7d', 'all'])
    expect(view.result.current).toEqual({ kind: 'reading' })
    await act(async () => second.resolve([OTHER_ROW]))
    expect(view.result.current).toEqual(doneOf([OTHER_ROW], Q7))
    await act(async () => first.resolve([REPORT_ROW]))
    expect(view.result.current).toEqual(doneOf([OTHER_ROW], Q7))
  })

  it('AC-4204.1: 앞 열쇠의 답이 기간을 바꾼 뒤 와도(새 답 전) 쓰지 않고 읽는 중이다', async () => {
    const first = deferred<SavedSnapshotRow[]>()
    const second = deferred<SavedSnapshotRow[]>()
    vi.mocked(readSnapshots).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const view = draw(true, Q30)
    view.rerender({ enabled: true, want: Q7, today: TODAY })
    await act(async () => first.resolve([REPORT_ROW]))
    expect(view.result.current).toEqual({ kind: 'reading' })
  })

  it('AC-4204.1: 열쇠가 같으면(custom ↔ old) 다시 읽지 않고 같은 줄을 새 기간으로 합친다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue([REPORT_ROW])
    const view = draw(true, CUSTOM)
    await waitFor(() => expect(view.result.current).toEqual(doneOf([REPORT_ROW], CUSTOM)))
    view.rerender({ enabled: true, want: OLD, today: TODAY })
    expect(view.result.current).toEqual(doneOf([REPORT_ROW], OLD))
    await settle()
    expect(readSnapshots).toHaveBeenCalledTimes(1)
  })

  it('AC-4204.1: 오늘이 바뀌면 다시 읽는다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue([REPORT_ROW])
    const view = draw(true, Q30)
    await waitFor(() => expect(view.result.current.kind).toBe('done'))
    view.rerender({ enabled: true, want: Q30, today: '2026-12-04' })
    expect(readSnapshots).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(view.result.current).toEqual(doneOf([REPORT_ROW], Q30, '2026-12-04')))
  })

  it('AC-4204.1: 같은 값으로 다시 그려도 다시 읽지 않고 같은 답(같은 값)이다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue([REPORT_ROW])
    const view = draw(true, Q30)
    await waitFor(() => expect(view.result.current.kind).toBe('done'))
    const first = view.result.current
    view.rerender({ enabled: true, want: Q30, today: TODAY })
    view.rerender({ enabled: true, want: Q30, today: TODAY })
    await settle()
    expect(readSnapshots).toHaveBeenCalledTimes(1)
    expect(view.result.current).toBe(first)
  })

  it("AC-4204.1: 꺼지면 'off'이고 늦게 온 답은 쓰지 않으며, 다시 켜지면 한 번 더 읽는다", async () => {
    const first = deferred<SavedSnapshotRow[]>()
    vi.mocked(readSnapshots).mockReturnValueOnce(first.promise).mockResolvedValueOnce([OTHER_ROW])
    const view = draw(true, Q30)
    view.rerender({ enabled: false, want: Q30, today: TODAY })
    expect(view.result.current).toEqual({ kind: 'off' })
    await act(async () => first.resolve([REPORT_ROW]))
    expect(view.result.current).toEqual({ kind: 'off' })
    view.rerender({ enabled: true, want: Q30, today: TODAY })
    expect(readSnapshots).toHaveBeenCalledTimes(2)
    expect(view.result.current).toEqual({ kind: 'reading' })
    await waitFor(() => expect(view.result.current).toEqual(doneOf([OTHER_ROW], Q30)))
  })

  it("AC-4204.1: 읽기에 실패하면 'fail'이다", async () => {
    vi.mocked(readSnapshots).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-READ-FAILED' }))
    const view = draw(true, Q30)
    await waitFor(() => expect(view.result.current).toEqual({ kind: 'fail' }))
    expect(readSnapshots).toHaveBeenCalledTimes(1)
  })
})

// 통계 카드 board 칸(spec stats-board AC-10007.4). 읽기 함수(readSnapshots)는 고른 열쇠 · all과 함께 m01~m12의 board 줄도 준다
// (저장소 시험 snapshots.test.ts). 훅은 같은 열쇠로 한 번 읽고, 합친 답에 고른 열쇠 board(SnapshotReady.board)와 달마다 board(months)가 든다
describe('useSavedSnapshot — board · months (AC-10007.4)', () => {
  const TOTALS = { v: 1 as const, summary: null, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null }
  const boardOf = (key: 'q30d' | 'm10' | 'm11', from: string, to: string): SavedSnapshotRow => ({
    key,
    part: 'board',
    asOf: to,
    span: { from, to, prevFrom: '2026-01-01', prevTo: '2026-01-30' },
    sig: 's0123456789abcdef',
    body: { v: 1, totals: TOTALS },
    updatedAt: '2026-12-02T23:52:00Z',
  })

  it('AC-10007.4: m 열쇠 board 줄은 고른 기간(custom)과 상관없이 months에 든다 — 읽기는 한 번, 열쇠는 그대로', async () => {
    const rows = [REPORT_ROW, boardOf('m10', '2026-10-01', '2026-10-31'), boardOf('m11', '2026-11-01', '2026-11-30')]
    vi.mocked(readSnapshots).mockResolvedValue(rows)
    const view = draw(true, CUSTOM)
    await waitFor(() => expect(view.result.current.kind).toBe('done'))
    expect(readSnapshots).toHaveBeenCalledTimes(1)
    expect(readSnapshots).toHaveBeenCalledWith(['all'])
    expect(view.result.current).toEqual(doneOf(rows, CUSTOM))
    expect(view.result.current).toMatchObject({ kind: 'done', months: { '2026-10': TOTALS, '2026-11': TOTALS } })
  })
})

// 저절로 올리기가 끝난 신호(spec saved-first REQ-12702): 앞 저장본을 보인 채 한 번 더 읽는다
describe('useSavedSnapshot — 다시 읽기 신호 (AC-12702.2)', () => {
  it('AC-12702.2: 신호가 오면 같은 열쇠를 한 번 더 읽고, 그동안 앞 저장본을 그대로 보이다가 새 값으로 바꾼다', async () => {
    const next = deferred<SavedSnapshotRow[]>()
    vi.mocked(readSnapshots).mockResolvedValueOnce([OTHER_ROW]).mockReturnValueOnce(next.promise)
    const view = draw(true, Q30)
    await waitFor(() => expect(view.result.current).toEqual(doneOf([OTHER_ROW], Q30)))
    act(() => tellSnapshotsSaved())
    expect(readSnapshots).toHaveBeenCalledTimes(2)
    expect(readSnapshots).toHaveBeenLastCalledWith(['q30d', 'all'])
    expect(view.result.current).toEqual(doneOf([OTHER_ROW], Q30))
    await act(async () => next.resolve([REPORT_ROW]))
    expect(view.result.current).toEqual(doneOf([REPORT_ROW], Q30))
  })

  it('AC-12702.2: 다시 읽기가 실패하면 앞 저장본을 그대로 둔다', async () => {
    vi.mocked(readSnapshots).mockResolvedValueOnce([REPORT_ROW]).mockRejectedValueOnce(new Error('가짜 실패'))
    const view = draw(true, Q30)
    await waitFor(() => expect(view.result.current.kind).toBe('done'))
    act(() => tellSnapshotsSaved())
    await settle()
    expect(readSnapshots).toHaveBeenCalledTimes(2)
    expect(view.result.current).toEqual(doneOf([REPORT_ROW], Q30))
  })

  it('AC-12702.2: 처음 읽기가 실패한 뒤 신호가 오면 다시 읽어 저장본을 보인다', async () => {
    vi.mocked(readSnapshots).mockRejectedValueOnce(new Error('가짜 실패')).mockResolvedValueOnce([REPORT_ROW])
    const view = draw(true, Q30)
    await waitFor(() => expect(view.result.current).toEqual({ kind: 'fail' }))
    act(() => tellSnapshotsSaved())
    await waitFor(() => expect(view.result.current).toEqual(doneOf([REPORT_ROW], Q30)))
  })

  it('AC-12702.2: 꺼져 있거나 화면을 떠난 뒤에는 신호가 와도 읽지 않는다', async () => {
    vi.mocked(readSnapshots).mockResolvedValue([REPORT_ROW])
    const off = draw(false, Q30)
    act(() => tellSnapshotsSaved())
    await settle()
    expect(readSnapshots).not.toHaveBeenCalled()
    off.unmount()
    const on = draw(true, Q30)
    await waitFor(() => expect(on.result.current.kind).toBe('done'))
    on.unmount()
    act(() => tellSnapshotsSaved())
    await settle()
    expect(readSnapshots).toHaveBeenCalledTimes(1)
  })
})
