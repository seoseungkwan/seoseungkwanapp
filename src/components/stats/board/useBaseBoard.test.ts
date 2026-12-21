// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cardOf, tabBoard, testClinic } from '@/components/admin/compare/stats/testParts'
import type { BoardTotals } from '@/lib/analytics/board'
import { listAppts } from '@/lib/storage/calendar'
import { readSnapshots } from '@/lib/storage/snapshots'
import type { ItemId } from '@/types/statsBoard'
import type { BitSectionsView, DoctorLines, RxSplitView, StatsSunapGroups } from '@/types/stats'
import { composeSnapshot } from '../snapshot/compose'
import { rangeOf } from '../view'
import { collectAll } from './collect'
import { BOARD_ITEMS } from './registry'
import { baseSources, lackOf, tooFar, useBaseAnswers, withBase, workedDays, type BaseAsk } from './useBaseBoard'
import { START_VIEW, viewPlan, type SpanPick, type SpanUnit, type ViewPlan } from './viewPick'

// 비교할 쪽 자료(spec stats-compare REQ-12607, design.md §7). 의원 · 환자 · 숫자는 모두 지어낸 값이고 서버 · 비트는 가짜다

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/calendar', () => ({ listAppts: vi.fn() }))
vi.mock('@/lib/storage/snapshots', () => ({ readSnapshots: vi.fn(), saveSnapshots: vi.fn(), readSnapshotMarks: vi.fn(), SnapshotStoreError: class extends Error {} }))

const TODAY = '2026-12-12'
const CLOCK = { today: TODAY, open: () => true }
const planOf = (unit: SpanUnit, a: string, b: string): ViewPlan => {
  const pick: SpanPick = { a, rel: null, b }
  return viewPlan({ ...START_VIEW, unit, [unit]: pick }, CLOCK, null)
}
const MONTHS = planOf('month', '2026-11', '2026-10')
const DAYS = planOf('day', '2026-12-10', '2026-12-03')

const totalsOf = (tag: number): BoardTotals => ({ v: 1, summary: { tag } as never, revenue: null, patients: null, retention: null, rx: null, people: null, ops: null })
const READY = { kind: 'ready', mix: {}, hours: {}, doctors: { kind: 'single' } } as unknown as Extract<BitSectionsView, { kind: 'ready' }>
const SPLIT = { kind: 'split', split: {} } as unknown as RxSplitView
const SUNAP = { block: null, pt: null } as unknown as StatsSunapGroups
const LINES: DoctorLines = { fresh: [], dose: [] }

function askOf(over: Partial<BaseAsk> = {}): BaseAsk {
  return {
    base: DAYS.base,
    today: TODAY,
    loads: 1,
    board: vi.fn(async () => totalsOf(1)),
    sections: vi.fn(async () => READY),
    split: vi.fn(async () => SPLIT),
    sunapDefs: SUNAP,
    lines: LINES,
    snapOn: false,
    months: {},
    ...over,
  }
}

beforeEach(() => {
  vi.mocked(listAppts).mockResolvedValue([])
  vi.mocked(readSnapshots).mockResolvedValue([])
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

// 그림(표) · 글 안에 스스로 앞 기간과 견준 칸이 있는 카드: 비교할 쪽에는 그 칸이 비므로 큰 숫자만 본다
// (c21 동네 증감 칸 · 견줌 글은 바로 앞 기간과 견줄 때만 — 비교할 쪽에는 없다, stats-restore AC-17710.2)
const OWN_COMPARE: readonly ItemId[] = ['cRX', 'c42', 'c43', 'c102', 'c21']

describe('AC-12607.1 baseSources · withBase — 그 기간을 보는 쪽으로 골랐을 때와 같은 값', () => {
  const clinic = testClinic('many')
  const now = tabBoard(clinic, { kind: 'month', month: '2026-11' })
  // '보는 쪽으로 골랐을 때' = 화면처럼 단위를 실은 기간으로 모은 10월(31은 단위가 있으면 그 기간 합계로 센다, AC-12610.2)
  const seen = tabBoard(clinic, { kind: 'month', month: '2026-10' })
  const was = { src: seen.src, data: collectAll({ ...seen.src, period: { ...seen.src.period, span: 'month' } }) }
  const saved = composeSnapshot(clinic.snapshots, { kind: 'key', key: 'm10', month: '2026-10' }, TODAY)
  const ready = saved.key.kind === 'ready' ? saved.key : null
  const own = { totals: was.src.totals, revenue: was.src.revenue, uis: null, bit: ready!.bit, checks: ready!.checks, split: ready!.split, lines: ready!.lines }
  // 비교할 쪽을 고르면 수납일지 마감도 두 쪽을 읽는다(useStatsSunap)
  const src = { ...now.src, sunap: { ...now.src.sunap!, closed: [...(was.src.sunap!.closed as never[]), ...(now.src.sunap!.closed as never[])] } }
  const data = withBase(now.data, src, MONTHS, own, null)

  it('AC-12607.1: 비교할 달 카드의 큰 숫자 · 글 · 종류가 그 달을 보는 쪽으로 골랐을 때와 모두 같다', () => {
    expect(data.base).toMatchObject({ name: '10월', nowName: '11월', lack: null })
    const other: string[] = []
    let numbers = 0
    for (const { id } of BOARD_ITEMS) {
      const seen = cardOf(id, was.data)
      const mine = cardOf(id, data.base!.data!)
      const face = (card: typeof seen) => (card.kind !== 'ok' ? { kind: card.kind } : OWN_COMPARE.includes(id) ? { num: card.num } : { num: card.num, phrase: card.phrase, viz: card.viz })
      if (seen.kind === 'ok' && seen.num !== null) numbers += 1
      if (JSON.stringify(face(seen)) !== JSON.stringify(face(mine))) other.push(id)
    }
    expect(numbers).toBeGreaterThan(20)
    // c87은 '앞 기간과 달라진 숫자'라 비교할 쪽에는 없다(짝짓지 않는 카드). c89 올해 누적 · c77 작년과 달마다는 기간이 정해진 카드다
    expect(other.filter((id) => !['c87', 'c89', 'c77'].includes(id))).toEqual([])
  })

  it('AC-12607.1: 보는 쪽 자료는 그대로고, 원장님 차례는 두 쪽이 같다', () => {
    expect({ ...data, base: undefined }).toEqual({ ...now.data, base: undefined })
    expect(baseSources(now.src, MONTHS.base!, own).doctors).toBe(now.src.doctors)
  })

  it('AC-12607.3: 아직 읽는 중이면 자료 없이 까닭만, 여러 날 · 작년이면 붙이지 않는다', () => {
    expect(withBase(now.data, now.src, MONTHS, own, 'reading').base).toEqual({ data: null, name: '10월', nowName: '11월', lack: 'reading' })
    expect(withBase(now.data, now.src, viewPlan({ ...START_VIEW, cmp: 'year' }, CLOCK, null), own, null)).toBe(now.data)
    expect(withBase(now.data, now.src, viewPlan(START_VIEW, CLOCK, null), own, null)).toBe(now.data)
  })
})

describe('REQ-12607 useBaseAnswers', () => {
  it('AC-12607.1 · AC-12605.4: 이 창에서 불러왔으면 그 기간으로 합계 · 세 칸 · 처방별을 따로 묻고 예약은 그 기간만 읽는다', async () => {
    const ask = askOf()
    const { result } = renderHook(() => useBaseAnswers(ask))
    expect(result.current.settled).toBe(false)
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current).toEqual({ settled: true, totals: totalsOf(1), saved: false, bit: READY, checks: null, split: SPLIT, lines: LINES })
    const span = { from: '2026-12-03', to: '2026-12-03' }
    expect(ask.board).toHaveBeenCalledWith({ ...span, previous: null, today: TODAY, appts: [] })
    expect(ask.sections).toHaveBeenCalledWith({ ...span, previous: null, sunap: SUNAP, lines: LINES })
    expect(ask.split).toHaveBeenCalledWith(span)
    expect(vi.mocked(listAppts).mock.calls.map((call) => call.slice(1))).toEqual([['2026-12-03', '2026-12-03']])
  })

  it('AC-12607.3: 상대를 바꾸면 앞 상대의 늦은 답은 쓰지 않고 새 답을 기다린다', async () => {
    const gates: ((totals: BoardTotals) => void)[] = []
    const ask = askOf({ board: vi.fn(() => new Promise<BoardTotals>((yes) => gates.push(yes))) })
    const { result, rerender } = renderHook((props: BaseAsk) => useBaseAnswers(props), { initialProps: ask })
    await waitFor(() => expect(gates).toHaveLength(1))
    rerender({ ...ask, base: planOf('day', '2026-12-10', '2026-12-02').base })
    await waitFor(() => expect(gates).toHaveLength(2))
    await act(async () => gates[0]!(totalsOf(3)))
    expect(result.current).toMatchObject({ settled: false, totals: null })
    await act(async () => gates[1]!(totalsOf(2)))
    expect(result.current).toMatchObject({ settled: true, totals: totalsOf(2) })
  })

  it('AC-12606.2: 물음이 실패하거나 불러온 범위 밖이면 합계 · 비트 칸이 없다', async () => {
    const ask = askOf({ board: vi.fn(async () => null), sections: vi.fn(async () => ({ kind: 'none' }) as BitSectionsView), split: vi.fn(async () => Promise.reject(new Error('x'))) })
    const { result } = renderHook(() => useBaseAnswers(ask))
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current).toEqual({ settled: true, totals: null, saved: false, bit: null, checks: null, split: null, lines: null })
  })

  it('AC-12607.2: 불러온 범위 밖이어도 저장본 달이면 그 달 저장본 합계를 쓴다', async () => {
    const ask = askOf({ base: MONTHS.base, board: vi.fn(async () => null), months: { '2026-10': totalsOf(10) } })
    const { result } = renderHook(() => useBaseAnswers(ask))
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current).toMatchObject({ totals: totalsOf(10), saved: true })
  })

  it('AC-12607.2: 안 불러온 컴퓨터는 Worker에 묻지 않고 비교할 달 저장본(합계 · 비트 칸 · 처방별 · 만든 줄)을 읽는다', async () => {
    const clinic = testClinic('many')
    vi.mocked(readSnapshots).mockImplementation(async (keys) => clinic.snapshots.filter((row) => keys.includes(row.key)))
    const ask = askOf({ base: MONTHS.base, loads: 0, snapOn: true })
    const { result } = renderHook(() => useBaseAnswers(ask))
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(vi.mocked(readSnapshots).mock.calls[0]![0]).toEqual(['m10', 'all'])
    expect(result.current.saved).toBe(true)
    expect(result.current.totals).not.toBeNull()
    expect(result.current.bit?.kind).toBe('ready')
    expect(result.current.split).not.toBeNull()
    expect(ask.board).not.toHaveBeenCalled()
  })

  it('AC-12607.2: 안 불러온 컴퓨터의 하루 · 한 주는 합계가 없고 저장본을 따로 읽지 않는다', async () => {
    const { result } = renderHook(() => useBaseAnswers(askOf({ loads: 0, snapOn: true })))
    expect(result.current).toMatchObject({ settled: true, totals: null, bit: null })
    expect(readSnapshots).not.toHaveBeenCalled()
  })

  it('AC-12605.3: 비교할 쪽이 없으면 아무것도 묻지 않고, 여러 날 · 작년이면 합계만 묻는다', async () => {
    const none = askOf({ base: null })
    renderHook(() => useBaseAnswers(none))
    expect(none.board).not.toHaveBeenCalled()
    const year = askOf({ base: viewPlan({ ...START_VIEW, cmp: 'year' }, CLOCK, null).base })
    const { result } = renderHook(() => useBaseAnswers(year))
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(year.board).toHaveBeenCalledTimes(1)
    expect(year.sections).not.toHaveBeenCalled()
    expect(year.split).not.toHaveBeenCalled()
  })
})

describe('REQ-12607 까닭 · 거리 · 날 수', () => {
  const at = { closed: false, settled: true, has: false, far: false, source: 'load' } as const
  it('AC-12607.4: 까닭 차례는 쉰 날 → 읽는 중 → 있음 → 너무 멂 → 의사랑 합치기 · 불러오기 · 다른 컴퓨터다', () => {
    expect(lackOf({ ...at, closed: true, settled: false, has: true })).toBe('closed')
    expect(lackOf({ ...at, settled: false, has: true })).toBe('reading')
    expect(lackOf({ ...at, has: true, far: true })).toBeNull()
    expect(lackOf({ ...at, far: true })).toBe('far')
    expect(lackOf(at)).toBe('load')
    expect(lackOf({ ...at, source: 'merge', far: true })).toBe('merge')
    expect(lackOf({ ...at, source: 'away', far: true })).toBe('away')
  })

  it('AC-12605.2: 앞 쪽 달 1일부터 오늘까지 한 번에 읽는 길이를 넘으면 너무 멀다', () => {
    const far = planOf('day', '2026-12-10', '2023-12-11')
    expect(tooFar(TODAY, rangeOf(TODAY, far.choice, false), far)).toBe(true)
    const year = planOf('day', '2026-12-10', '2025-12-11')
    expect(tooFar(TODAY, rangeOf(TODAY, year.choice, false), year)).toBe(false)
    const plain = viewPlan(START_VIEW, CLOCK, null)
    expect(tooFar(TODAY, rangeOf(TODAY, plain.choice, false), plain)).toBe(false)
  })

  it('AC-17701.6: 한 달 보기는 작년 같은 달(lastYear)을 들고 있어도 그 쪽은 불러오지 않으므로 너무 멀다고 하지 않는다', () => {
    const range = rangeOf(TODAY, MONTHS.choice, false)
    expect(range.lastYear).toMatchObject({ from: '2025-11-01', to: '2025-11-30' })
    expect(tooFar(TODAY, range, MONTHS)).toBe(false)
    // 비교할 달이 몇 달 앞이어도 두 달이 한 번에 읽히면 그대로 멀지 않다
    const spring = planOf('month', '2026-11', '2026-03')
    expect(tooFar(TODAY, rangeOf(TODAY, spring.choice, false), spring)).toBe(false)
    // 두 달 자체가 한 번에 읽는 길이보다 떨어지면 지금처럼 멀다
    const far = planOf('month', '2026-11', '2023-11')
    expect(tooFar(TODAY, rangeOf(TODAY, far.choice, false), far)).toBe(true)
  })

  it('AC-12607.1: 진료한 날 수는 환자가 있던 날만 센다', () => {
    const day = (ymd: string, patients: number) => ({ day: ymd, totals: { patients } }) as never
    const days = [day('2026-12-01', 5), day('2026-12-02', 0), day('2026-12-03', 2), day('2026-12-09', 9)]
    expect(workedDays(days, { from: '2026-12-01', to: '2026-12-07' })).toBe(2)
    expect(workedDays(null, { from: '2026-12-01', to: '2026-12-07' })).toBe(0)
  })
})
