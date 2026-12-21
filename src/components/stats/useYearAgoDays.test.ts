// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readDays } from '@/lib/storage/stats'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import { useYearAgoDays, withYearAgo, withYearAgoDays } from './useYearAgoDays'
import type { WideDays } from './useWideDays'

// 작년 같은 날들 저장된 숫자 읽기(rx-pick-yoy REQ-17603). 저장은 가짜이고 날 줄은 지어낸 값이다

vi.mock('@/lib/storage/stats', () => ({ readDays: vi.fn() }))

function day(ymd: string, patients = 10): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients: 1, returning: patients - 1, unknown: 0 },
    rx: [],
    groups: [],
    revisit: { cohort: 1, within7: null, within14: null },
  }
}

type Read = Awaited<ReturnType<typeof readDays>>
const read = (rows: DayPayload[]): Read => ({ rows, dropped: 0, latest: null, fromFile: false })
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

const NOV: DateRange = { from: '2025-11-01', to: '2025-11-30' }
const OCT: DateRange = { from: '2025-10-01', to: '2025-10-31' }
const ROWS = [day('2025-11-03'), day('2025-11-04')]

type Props = { range: DateRange | null; revision: number }
const draw = (props: Partial<Props> = {}, wrapper?: typeof StrictMode) =>
  renderHook((p: Props) => useYearAgoDays(p.range, p.revision), { initialProps: { range: NOV, revision: 0, ...props }, wrapper })
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done))))
const reads = () => vi.mocked(readDays).mock.calls.map(([range]) => range)

beforeEach(() => {
  vi.mocked(readDays).mockReset().mockResolvedValue(read(ROWS))
})
afterEach(() => cleanup())

describe('AC-17603.1 작년 같은 날들만 한 번 읽는다', () => {
  it('AC-17603.1: 범위가 있으면 그 날들을 읽어 준다', async () => {
    const { result } = draw()
    expect(result.current).toEqual([])
    await settle()
    expect(reads()).toEqual([NOV])
    expect(result.current).toEqual(ROWS)
  })

  it('AC-17603.1: 범위가 없으면(달 하나를 바로 앞과 견주지 않음) 읽지 않는다', async () => {
    const { result } = draw({ range: null })
    await settle()
    expect(readDays).not.toHaveBeenCalled()
    expect(result.current).toEqual([])
  })

  it('AC-17603.1: 넓은 하루 읽기에 더할 때 같은 날은 뒤(넓은 읽기)가 이긴다 — 줄이 없으면 같은 객체', () => {
    const wide: WideDays = { state: 'ready', days: [day('2025-12-01')], retry: () => {} }
    expect(withYearAgo(wide, [])).toBe(wide)
    const merged = withYearAgo(wide, ROWS)
    expect(merged.state).toBe('ready')
    expect(merged.retry).toBe(wide.retry)
    expect(merged.days).toEqual([...ROWS, day('2025-12-01')])
  })
})

describe('AC-17603.2 같은 열쇠는 다시 읽지 않는다', () => {
  it('AC-17603.2: StrictMode · 다시 그리기에서도 한 번만 읽는다', async () => {
    const { rerender } = draw({}, StrictMode)
    await settle()
    rerender({ range: { ...NOV }, revision: 0 })
    await settle()
    expect(reads()).toEqual([NOV])
  })

  it('AC-17603.2: 다시 읽기 번호가 늘면 다시 읽고, 그동안 같은 날들의 앞 숫자를 그대로 준다', async () => {
    const { result, rerender } = draw()
    await settle()
    const next = deferred<Read>()
    vi.mocked(readDays).mockReturnValueOnce(next.promise)
    rerender({ range: NOV, revision: 1 })
    expect(result.current).toEqual(ROWS)
    const fresh = [day('2025-11-05', 20)]
    await act(async () => next.resolve(read(fresh)))
    expect(reads()).toEqual([NOV, NOV])
    expect(result.current).toEqual(fresh)
  })

  it('AC-17603.2: 범위가 바뀌면 다시 읽고, 늦게 온 앞 답은 버린다', async () => {
    const late = deferred<Read>()
    vi.mocked(readDays).mockReturnValueOnce(late.promise)
    const { result, rerender } = draw()
    const octRows = [day('2025-10-02')]
    vi.mocked(readDays).mockResolvedValueOnce(read(octRows))
    rerender({ range: OCT, revision: 0 })
    await settle()
    await act(async () => late.resolve(read(ROWS)))
    expect(reads()).toEqual([NOV, OCT])
    expect(result.current).toEqual(octRows)
  })
})

describe('AC-17603.2 같은 범위로 돌아와도 마지막 읽기만', () => {
  it('AC-17603.2: 11월 → 10월 → 11월로 바꾸고 첫 11월 답이 가장 늦게 오면 버린다', async () => {
    const first = deferred<Read>()
    const third = deferred<Read>()
    vi.mocked(readDays).mockReturnValueOnce(first.promise).mockResolvedValueOnce(read([day('2025-10-02')])).mockReturnValueOnce(third.promise)
    const { result, rerender } = draw()
    rerender({ range: OCT, revision: 0 })
    await settle()
    rerender({ range: NOV, revision: 0 })
    const fresh = [day('2025-11-20', 30)]
    await act(async () => third.resolve(read(fresh)))
    await act(async () => first.resolve(read(ROWS)))
    expect(reads()).toEqual([NOV, OCT, NOV])
    expect(result.current).toEqual(fresh)
  })

  it('AC-17603.2: 첫 11월 읽기가 늦게 실패해도 마지막 답을 지우지 않는다', async () => {
    const first = deferred<Read>()
    vi.mocked(readDays).mockReturnValueOnce(first.promise).mockResolvedValueOnce(read([day('2025-10-02')])).mockResolvedValueOnce(read(ROWS))
    const { result, rerender } = draw()
    rerender({ range: OCT, revision: 0 })
    await settle()
    rerender({ range: NOV, revision: 0 })
    await settle()
    await act(async () => first.reject(new Error('E-STATS-READ-FAILED')))
    expect(result.current).toEqual(ROWS)
  })
})

describe('AC-17603.4 보고 자료 날 숫자에 더하기', () => {
  it('AC-17603.4: 날 숫자가 없으면(null) 그대로 null, 줄이 없으면 같은 배열, 있으면 같은 날은 원래 날 숫자가 이기고 날 차례다', () => {
    const days = [day('2025-11-04', 99), day('2026-11-02')]
    expect(withYearAgoDays(null, ROWS)).toBeNull()
    expect(withYearAgoDays(days, [])).toBe(days)
    expect(withYearAgoDays(days, ROWS)).toEqual([day('2025-11-03'), day('2025-11-04', 99), day('2026-11-02')])
  })
})

describe('AC-17603.3 읽는 중 · 실패면 더하는 날이 없다', () => {
  it('AC-17603.3: 읽기가 실패하면 빈 줄이다', async () => {
    vi.mocked(readDays).mockRejectedValueOnce(new Error('E-STATS-READ-FAILED'))
    const { result } = draw()
    await settle()
    expect(result.current).toEqual([])
  })
})
