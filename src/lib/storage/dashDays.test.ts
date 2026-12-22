import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DayPayload } from '@/types/payload'
import { saveDashDays, withDashDays } from './dashDays'
import type { readDays } from './stats'

// 대시보드 날 줄 저장 · 합쳐 읽기 (spec dash-save AC-13702.5 · REQ-13704, design.md 3절).
// Supabase 클라이언트만 가짜다 — 무엇을 부르고 어떻게 합치는지 본다. 권한은 supabase/dashDays.rls.test.ts가 증명한다. 숫자는 지어낸 값이다
type Reply = { data: unknown; error: unknown }
const server = vi.hoisted(() => ({ rpc: vi.fn(), range: vi.fn(), asked: [] as unknown[][] }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    rpc: server.rpc,
    from: (table: string) => {
      const query: Record<string, unknown> = { range: server.range }
      for (const method of ['select', 'gte', 'lte', 'order'])
        query[method] = (...args: unknown[]) => {
          server.asked.push([table, method, ...args])
          return query
        }
      return query
    },
  }),
}))

const MARK = 'a'.repeat(64)
const RANGE = { from: '2026-12-01', to: '2026-12-14' }
const day = (ymd: string, patients: number, partial = false): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial,
  totals: { patients, newPatients: 1, returning: patients - 1, unknown: 0 },
  rx: [],
  groups: [],
  revisit: { cohort: 1, within7: null, within14: null, within30: null, after30: null },
})
const stored = (payload: unknown, at = '2026-12-14T05:00:00+00:00') => ({ day: (payload as DayPayload).day, partial: (payload as DayPayload).partial, payload, updated_at: at })
type Saved = Awaited<ReturnType<typeof readDays>>
const savedOf = (rows: DayPayload[], at: string | null = null): Saved => ({ rows, dropped: 0, latest: at === null ? null : { at, source: 'bit' }, fromFile: false })
const dashHas = (...rows: unknown[]) => server.range.mockResolvedValue({ data: rows, error: null } satisfies Reply)
const shown = (saved: Saved | null) => saved?.rows.map((row) => [row.day, row.totals.patients, row.partial])

beforeEach(() => {
  server.rpc.mockReset().mockResolvedValue({ data: true, error: null })
  server.range.mockReset().mockResolvedValue({ data: [], error: null })
  server.asked.length = 0
})
afterEach(() => {
  vi.useRealTimers()
})

describe('saveDashDays', () => {
  it('AC-13702.1: 비트 표시와 날 · partial · 검사한 날 줄만 save_dash_days로 보내고 답을 준다', async () => {
    await expect(saveDashDays(MARK, [day('2026-12-13', 20), day('2026-12-14', 5, true)])).resolves.toBe(true)
    expect(server.rpc).toHaveBeenCalledExactlyOnceWith('save_dash_days', {
      p_bit_mark: MARK,
      p_rows: [
        { day: '2026-12-13', partial: false, payload: day('2026-12-13', 20) },
        { day: '2026-12-14', partial: true, payload: day('2026-12-14', 5, true) },
      ],
    })
  })

  it('AC-13702.1: 20줄씩 나눠 보내고, 이 병원 비트가 아니라는 답(거짓)이 오면 거기서 멈춘다', async () => {
    const many = Array.from({ length: 45 }, (_, i) => day(new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10), 10))
    await expect(saveDashDays(MARK, many)).resolves.toBe(true)
    expect(server.rpc.mock.calls.map(([, args]) => (args as { p_rows: unknown[] }).p_rows.length)).toEqual([20, 20, 5])
    server.rpc.mockReset().mockResolvedValue({ data: false, error: null })
    await expect(saveDashDays(MARK, many)).resolves.toBe(false)
    expect(server.rpc).toHaveBeenCalledTimes(1)
  })

  it('AC-13702.1: 대시보드가 쓰지 않는 같은 처방 재방문(again) 칸은 빼고 보낸다(받은 줄은 그대로 둔다)', async () => {
    const given: DayPayload = { ...day('2026-12-13', 20), again: { ready: [false, false, false], rx: [] } }
    await expect(saveDashDays(MARK, [given])).resolves.toBe(true)
    expect((server.rpc.mock.calls[0]![1] as { p_rows: { payload: unknown }[] }).p_rows[0]!.payload).toEqual(day('2026-12-13', 20))
    expect(given.again).toBeDefined()
  })

  it('AC-18702.3: 매출을 주면 그 날 줄에만 합계 세 숫자를 싣고 다른 날 줄에는 칸이 없다', async () => {
    const sales = { day: '2026-12-14', value: { total: 7_290_000, pay: 4_060_000, non: null, name: '지어낸이름' } }
    await expect(saveDashDays(MARK, [day('2026-12-13', 20), day('2026-12-14', 5, true)], undefined, sales)).resolves.toBe(true)
    expect((server.rpc.mock.calls[0]![1] as { p_rows: unknown[] }).p_rows).toEqual([
      { day: '2026-12-13', partial: false, payload: day('2026-12-13', 20) },
      { day: '2026-12-14', partial: true, payload: day('2026-12-14', 5, true), sales: { total: 7_290_000, pay: 4_060_000, non: null } },
    ])
  })

  it('AC-13702.5: 정해 둔 칸 밖이 든 줄이 하나라도 있으면 거절하고 아무것도 보내지 않는다', async () => {
    const extra = { ...day('2026-12-14', 5, true), chart: '000123' } as unknown as DayPayload
    await expect(saveDashDays(MARK, [day('2026-12-13', 20), extra])).rejects.toThrow()
    expect(server.rpc).not.toHaveBeenCalled()
  })

  it.each<[string, Reply]>([
    ['오류 답', { data: null, error: { message: 'secret detail' } }],
    ['참 · 거짓이 아닌 답', { data: null, error: null }],
  ])('AC-13702.4: %s이면 서버 글 없이 거절한다', async (_, reply) => {
    server.rpc.mockResolvedValue(reply)
    const error = await saveDashDays(MARK, [day('2026-12-13', 20)]).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(Error)
    expect(String(error)).not.toContain('secret')
  })
})

describe('withDashDays', () => {
  it('AC-13704.1: 통계 날 줄이 없는 날에만 대시보드 날 줄을 넣어 날 차례로 준다(끝난 통계 날 줄은 그대로)', async () => {
    dashHas(stored(day('2026-12-09', 99)), stored(day('2026-12-10', 21)), stored(day('2026-12-14', 5, true)))
    const merged = await withDashDays(RANGE, Promise.resolve(savedOf([day('2026-12-08', 18), day('2026-12-09', 19), day('2026-12-11', 22)])))
    expect(shown(merged)).toEqual([
      ['2026-12-08', 18, false],
      ['2026-12-09', 19, false],
      ['2026-12-10', 21, false],
      ['2026-12-11', 22, false],
      ['2026-12-14', 5, true],
    ])
    expect(server.asked).toEqual(
      expect.arrayContaining([
        ['dash_days', 'gte', 'day', RANGE.from],
        ['dash_days', 'lte', 'day', RANGE.to],
      ]),
    )
  })

  it.each<[string, DayPayload, DayPayload, 'stats' | 'dash']>([
    ['통계만 끝남', day('2026-12-13', 10), day('2026-12-13', 12, true), 'stats'],
    ['대시보드만 끝남', day('2026-12-13', 12, true), day('2026-12-13', 10), 'dash'],
    ['둘 다 덜 끝남 · 통계가 많음', day('2026-12-13', 12, true), day('2026-12-13', 10, true), 'stats'],
    ['둘 다 덜 끝남 · 대시보드가 많음', day('2026-12-13', 10, true), day('2026-12-13', 12, true), 'dash'],
  ])('AC-13704.1: 둘 다 있는 날 — %s', async (_, stats, dash, winner) => {
    dashHas(stored(dash))
    const merged = await withDashDays(RANGE, Promise.resolve(savedOf([stats])))
    expect(merged?.rows).toEqual([winner === 'stats' ? stats : dash])
  })

  it('AC-13704.1: 마지막 저장 시각은 쓴 줄 가운데 늦은 쪽이고, 쓰지 않은 대시보드 날 줄의 시각은 보지 않는다', async () => {
    const stats = savedOf([day('2026-12-13', 20)], '2026-12-14T01:00:00+00:00')
    dashHas(stored(day('2026-12-14', 5, true), '2026-12-14T05:00:00+00:00'))
    expect((await withDashDays(RANGE, Promise.resolve(stats)))?.latest).toEqual({ at: '2026-12-14T05:00:00+00:00', source: 'bit' })
    dashHas(stored(day('2026-12-12', 5), '2026-12-13T05:00:00+00:00'))
    expect((await withDashDays(RANGE, Promise.resolve(stats)))?.latest).toEqual(stats.latest)
    dashHas(stored(day('2026-12-13', 20), '2026-12-14T05:00:00+00:00'))
    expect(await withDashDays(RANGE, Promise.resolve(stats))).toEqual(stats)
    dashHas(stored(day('2026-12-14', 5, true), '2026-12-14T05:00:00+00:00'))
    expect((await withDashDays(RANGE, Promise.resolve(savedOf([]))))?.latest).toEqual({ at: '2026-12-14T05:00:00+00:00', source: 'bit' })
  })

  it('AC-13704.2: 검사에 걸리거나 칸이 어긋난 대시보드 날 줄은 버린다', async () => {
    dashHas(stored({ ...day('2026-12-12', 5), chart: '000123' }), { ...stored(day('2026-12-13', 5)), day: '2026-12-11' }, { ...stored(day('2026-12-14', 5, true)), partial: false })
    expect(shown(await withDashDays(RANGE, Promise.resolve(savedOf([day('2026-12-08', 18)]))))).toEqual([['2026-12-08', 18, false]])
  })

  it('AC-13704.2: 대시보드 날 줄 읽기가 실패하면 통계 날 줄 그대로, 통계 날 줄 읽기가 실패하면 그 실패다', async () => {
    const stats = savedOf([day('2026-12-13', 20)], '2026-12-14T01:00:00+00:00')
    server.range.mockResolvedValue({ data: null, error: { code: '42P01' } })
    await expect(withDashDays(RANGE, Promise.resolve(stats))).resolves.toEqual(stats)
    server.range.mockRejectedValue(new Error('network'))
    await expect(withDashDays(RANGE, Promise.resolve(stats))).resolves.toEqual(stats)
    const broken = new Error('통계 읽기 실패')
    dashHas(stored(day('2026-12-14', 5, true)))
    await expect(withDashDays(RANGE, Promise.reject(broken))).rejects.toBe(broken)
  })

  it('AC-13704.2: 통계 날 줄이 실패 · 한도(null)면 대시보드 날 줄이 있어도 기다리지 않고 null이다', async () => {
    dashHas(stored(day('2026-12-14', 5, true)))
    await expect(withDashDays(RANGE, Promise.resolve(null))).resolves.toBeNull()
    server.range.mockReturnValue(new Promise<Reply>(() => {}))
    await expect(withDashDays(RANGE, Promise.resolve(null))).resolves.toBeNull()
  })

  it('AC-13704.2: 통계 날 줄이 온 뒤 2초 안에 대시보드 날 줄이 오지 않으면 기다리지 않는다', async () => {
    vi.useFakeTimers()
    server.range.mockReturnValue(new Promise<Reply>(() => {}))
    const stats = savedOf([day('2026-12-13', 20)])
    const done = vi.fn()
    void withDashDays(RANGE, Promise.resolve(stats)).then(done)
    await vi.advanceTimersByTimeAsync(1_999)
    expect(done).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toHaveBeenCalledExactlyOnceWith(stats)
  })
})
