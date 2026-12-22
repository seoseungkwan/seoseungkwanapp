import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listDaySales } from './daySales'

// 대시보드 매출 읽기 (specs/dash-money AC-18703.1, design.md 4절). Supabase 클라이언트만 가짜다. 권한은 supabase/dashSales.rls.test.ts가 증명한다. 금액은 지어낸 값이다
type Reply = { data: unknown; error: unknown }
const server = vi.hoisted(() => ({ tables: {} as Record<string, unknown>, asked: [] as unknown[][] }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {
        range: async () => {
          const reply = server.tables[table]
          if (reply instanceof Error) throw reply
          if (reply === 'silent') return new Promise(() => {})
          return reply
        },
      }
      for (const method of ['select', 'gte', 'lte', 'order'])
        query[method] = (...args: unknown[]) => {
          server.asked.push([table, method, ...args])
          return query
        }
      return query
    },
  }),
}))

const RANGE = { from: '2026-12-01', to: '2026-12-22' }
const ok = (...data: unknown[]): Reply => ({ data, error: null })
const stats = (day: string, total: number | null, at: string, over = {}) => ({
  day,
  total,
  insurer: total === null ? null : total,
  copay: total === null ? null : 0,
  noncovered: total === null ? null : 0,
  other_total: total === null ? null : 0,
  unconfirmed: total === null,
  split_unconfirmed: false,
  rough_total: null,
  fetched_at: at,
  ...over,
})
const dash = (day: string, total: number, at: string) => ({ day, sales: { total, pay: null, non: null }, sales_at: at })
const totals = (sales: ReadonlyMap<string, { total: number }>) => [...sales].map(([day, { total }]) => [day, total]).sort()

beforeEach(() => {
  server.tables = { sales_days: ok(), dash_days: ok() }
  server.asked.length = 0
})

afterEach(() => void vi.useRealTimers())

describe('listDaySales', () => {
  it('AC-18703.1: 통계 매출 날 줄과 대시보드 날 줄을 그 기간만 읽고, 한쪽에만 있는 날은 그 값이다', async () => {
    server.tables = { sales_days: ok(stats('2026-12-21', 5_000_000, '2026-12-22T00:00:00+00:00')), dash_days: ok(dash('2026-12-22', 7_290_000, '2026-12-22T06:00:00+00:00')) }
    const sales = await listDaySales(RANGE)
    expect(sales.get('2026-12-21')).toEqual({ total: 5_000_000, pay: 5_000_000, non: 0 })
    expect(sales.get('2026-12-22')).toEqual({ total: 7_290_000, pay: null, non: null })
    for (const table of ['sales_days', 'dash_days']) {
      expect(server.asked).toContainEqual([table, 'gte', 'day', RANGE.from])
      expect(server.asked).toContainEqual([table, 'lte', 'day', RANGE.to])
    }
  })

  it('AC-18703.1: 둘 다 있는 날은 나중에 저장된 쪽이다', async () => {
    server.tables = {
      sales_days: ok(stats('2026-12-21', 1, '2026-12-22T00:00:00+00:00'), stats('2026-12-22', 2, '2026-12-22T01:00:00+00:00')),
      dash_days: ok(dash('2026-12-21', 10, '2026-12-21T09:00:00+00:00'), dash('2026-12-22', 20, '2026-12-22T06:00:00+00:00')),
    }
    expect(totals(await listDaySales(RANGE))).toEqual([['2026-12-21', 1], ['2026-12-22', 20]])
  })

  it('AC-18703.1: 확인 필요인 날은 참고 금액이고, 금액을 모르는 통계 줄은 대시보드 쪽을 가리지 않는다', async () => {
    server.tables = {
      sales_days: ok(stats('2026-12-20', null, '2026-12-22T00:00:00+00:00', { rough_total: 300 }), stats('2026-12-21', null, '2026-12-22T00:00:00+00:00')),
      dash_days: ok(dash('2026-12-21', 10, '2026-12-21T09:00:00+00:00')),
    }
    expect(totals(await listDaySales(RANGE))).toEqual([['2026-12-20', 300], ['2026-12-21', 10]])
  })

  it('AC-18703.1: 매출 없는 대시보드 날 줄과 모양이 틀린 값은 건너뛴다', async () => {
    server.tables.dash_days = ok({ day: '2026-12-20', sales: null, sales_at: null }, { day: '2026-12-21' }, { day: '2026-12-22', sales: { total: '7' }, sales_at: '2026-12-22T06:00:00+00:00' })
    expect(totals(await listDaySales(RANGE))).toEqual([])
  })

  it('AC-18703.1: 대시보드 쪽만 못 읽으면 통계 매출만 쓴다', async () => {
    server.tables.sales_days = ok(stats('2026-12-21', 5, '2026-12-22T00:00:00+00:00'))
    for (const broken of [{ data: null, error: { code: '42703' } }, new Error('network')]) {
      server.tables.dash_days = broken
      expect(totals(await listDaySales(RANGE))).toEqual([['2026-12-21', 5]])
    }
  })

  it('AC-18703.1: 대시보드 쪽이 5초 안에 안 오면 기다리지 않고 통계 매출만 준다', async () => {
    vi.useFakeTimers()
    server.tables = { sales_days: ok(stats('2026-12-21', 5, '2026-12-22T00:00:00+00:00')), dash_days: 'silent' }
    let sales: ReadonlyMap<string, { total: number }> | undefined
    void listDaySales(RANGE).then((read) => (sales = read))
    await vi.advanceTimersByTimeAsync(4_900)
    expect(sales).toBeUndefined()
    await vi.advanceTimersByTimeAsync(200)
    expect(totals(sales!)).toEqual([['2026-12-21', 5]])
  })

  it('AC-18703.1: 통계 매출을 못 읽으면 거절한다', async () => {
    server.tables = { sales_days: { data: null, error: { code: '57014' } }, dash_days: ok(dash('2026-12-22', 1, '2026-12-22T06:00:00+00:00')) }
    await expect(listDaySales(RANGE)).rejects.toBeDefined()
  })
})
