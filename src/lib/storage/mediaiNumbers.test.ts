import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import type { Ask, AskHospital } from '@/lib/mediai/numbers/types'
import { REVENUE_DAY_KEYS, type RevenueDayRow } from '@/types/revenue'
import { loadNumbers } from './mediaiNumbers'

// MediAi 숫자 읽기(spec mediai-numbers REQ-13402). 숫자와 병원 id는 모두 지어낸 것이다

const OWN: AskHospital = { id: null, name: '하이튼튼의원', mine: true }
const A: AskHospital = { id: 'h-a', name: '하이튼튼의원', mine: true }
const B: AskHospital = { id: 'h-b', name: '물금바른의원', mine: false }
const RANGE = { from: '2026-12-01', to: '2026-12-03' }
const ask = (hospitals: AskHospital[], metrics: Ask['metrics']): Ask => ({ kind: 'ask', hospitals, range: RANGE, metrics })

const TOTALS = { patients: 87, newPatients: 9, first90: 4, returning: 74, unknown: 0 }
const DAY = { day: '2026-12-03', partial: false, totals: TOTALS }
const COVERED = { from_day: '2026-11-01', to_day: '2026-12-12' }
const SALE: RevenueDayRow = {
  date: '2026-12-03',
  visits: 87,
  newPatients: 9,
  returnVisits: 78,
  total: 4_512_300,
  insurer: 3_000_000,
  noncovered: 1_000_000,
  copay: 512_300,
  otherTotal: 0,
  cash: 12_300,
  card: 4_500_000,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
}
const snake = (key: string) => (key === 'date' ? 'day' : key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`))
const DB_SALE: Record<string, unknown> = { ...Object.fromEntries(REVENUE_DAY_KEYS.map((key) => [snake(key), SALE[key]])), rough_total: null, day_codes: true }

type Call = { name: string; args?: unknown; select?: string; filters: string[] }
/** 부른 표 · 함수와 칸을 적어 두고 정해 둔 줄을 쪽만큼 잘라 주는 가짜 */
function fake(tables: Record<string, unknown[] | Error>) {
  const calls: Call[] = []
  const query = (name: string, key: string, args?: unknown) => {
    const call: Call = { name, args, filters: [] }
    calls.push(call)
    const chain = {
      select: (columns: string) => ((call.select = columns), chain),
      gte: (column: string, value: string) => (call.filters.push(`${column}>=${value}`), chain),
      lte: (column: string, value: string) => (call.filters.push(`${column}<=${value}`), chain),
      order: () => chain,
      range: async (from: number, to: number) => {
        const rows = tables[key] ?? []
        return rows instanceof Error ? { data: null, error: rows } : { data: rows.slice(from, to + 1), error: null }
      },
    }
    return chain
  }
  const client = {
    from: (table: string) => query(table, table),
    rpc: (name: string, args: { p_kind: string }) => query(name, args.p_kind, args),
  }
  return { calls, client: client as unknown as SupabaseClient }
}
const named = (id: string, row: unknown) => ({ hospital_id: id, row })

describe('AC-13402.1: 원장은 자기 병원을 RLS로 읽는다', () => {
  it('AC-13402.1: 날 합계 · 덮은 기간 · 매출 날 줄만 읽고 병원 id와 이름 칸은 없다', async () => {
    const { calls, client } = fake({ stats_days: [DAY], stats_coverage: [COVERED], sales_days: [DB_SALE] })
    const rows = (await loadNumbers(ask([OWN], ['visits', 'revenue']), { client })).get(OWN)
    expect(rows?.stats).toEqual({ days: [DAY], covered: [{ from: '2026-11-01', to: '2026-12-12' }] })
    expect(rows?.sales).toEqual([expect.objectContaining(SALE)])
    expect([...new Set(calls.map(({ name }) => name))].sort()).toEqual(['sales_days', 'stats_coverage', 'stats_days'])
    const days = calls.find(({ name }) => name === 'stats_days')
    expect(days?.select).toBe('day, partial, totals:payload->totals')
    expect(days?.filters).toEqual(['day>=2026-12-01', 'day<=2026-12-03'])
  })
  it('AC-13402.1: 90일초진을 모르는 날은 없는 칸 그대로다', async () => {
    const old = { ...DAY, totals: { patients: 87, newPatients: 9, returning: 78, unknown: 0 } }
    const { client } = fake({ stats_days: [old], stats_coverage: [] })
    expect((await loadNumbers(ask([OWN], ['first90']), { client })).get(OWN)?.stats).toEqual({ days: [old], covered: [] })
  })
})

describe('AC-13402.1: 관리자는 병원 id로 admin_rows를 읽는다', () => {
  it('AC-13402.1: 병원마다 제 줄만 나눠 준다', async () => {
    const { calls, client } = fake({
      stats_day_totals: [named('h-a', DAY), named('h-b', { ...DAY, day: '2026-12-02', partial: true })],
      stats_coverage: [named('h-a', { from_day: '2026-12-01', to_day: '2026-12-02' }), named('h-a', { from_day: '2026-12-03', to_day: '2026-12-05' })],
      sales_days: [named('h-b', DB_SALE)],
    })
    const rows = await loadNumbers(ask([A, B], ['new', 'revenue']), { client })
    expect(rows.get(A)).toEqual({ stats: { days: [DAY], covered: [{ from: '2026-12-01', to: '2026-12-05' }] }, sales: [] })
    expect(rows.get(B)?.stats).toEqual({ days: [{ ...DAY, day: '2026-12-02', partial: true }], covered: [] })
    expect(rows.get(B)?.sales).toEqual([expect.objectContaining(SALE)])
    expect(calls.map(({ name }) => name)).toEqual(['admin_rows', 'admin_rows', 'admin_rows'])
    for (const { args } of calls) expect(args).toMatchObject({ p_hospital_ids: ['h-a', 'h-b'], p_from: '2026-12-01', p_to: '2026-12-03' })
  })
})

describe('AC-13402.2: 물은 것만 읽고 모양이 틀리면 실패다', () => {
  it.each([
    ['원장', OWN, 'stats_days', 'sales_days'],
    ['관리자', A, 'stats_day_totals', 'sales_days'],
  ] as const)('AC-13402.2: %s이 묻지 않은 것은 읽지 않고 null이다', async (_who, hospital, statsKind, salesKind) => {
    const kinds = (calls: Call[]) => [...new Set(calls.map(({ name, args }) => (args as { p_kind: string } | undefined)?.p_kind ?? name))].sort()
    const visits = fake({})
    expect((await loadNumbers(ask([hospital], ['visits', 'returning']), visits)).get(hospital)).toEqual({ stats: { days: [], covered: [] }, sales: null })
    expect(kinds(visits.calls)).toEqual(['stats_coverage', statsKind])
    const revenue = fake({})
    expect((await loadNumbers(ask([hospital], ['revenue']), revenue)).get(hospital)).toEqual({ stats: null, sales: [] })
    expect(kinds(revenue.calls)).toEqual([salesKind])
  })

  const BAD_DAYS: [string, unknown][] = [
    ['합이 안 맞음', { ...DAY, totals: { ...TOTALS, patients: 88 } }],
    ['음수', { ...DAY, totals: { ...TOTALS, returning: -1, patients: 12 } }],
    ['소수', { ...DAY, totals: { ...TOTALS, returning: 74.5, patients: 87.5 } }],
    ['글자', { ...DAY, totals: { ...TOTALS, unknown: '0' } }],
    ['합계 없음', { ...DAY, totals: null }],
    ['날짜 아님', { ...DAY, day: '2026-13-01' }],
    ['덜 찬 표시 없음', { day: DAY.day, totals: TOTALS }],
  ]
  it.each(BAD_DAYS)('AC-13402.2: 날 합계 줄이 틀리면(%s) 반쪽 숫자 대신 실패다', async (_why, bad) => {
    const good = { ...DAY, day: '2026-12-02' }
    await expect(loadNumbers(ask([OWN], ['visits']), fake({ stats_days: [good, bad] }))).rejects.toMatchObject({ code: 'E-STATS-READ-FAILED' })
    await expect(loadNumbers(ask([A], ['visits']), fake({ stats_day_totals: [named('h-a', good), named('h-a', bad)] }))).rejects.toMatchObject({ code: 'E-STATS-READ-FAILED' })
  })
  it.each([
    ['금액이 글자', { ...DB_SALE, total: '4512300' }],
    ['참고 금액이 소수', { ...DB_SALE, rough_total: 1.5 }],
    ['표시가 빠짐', { ...DB_SALE, unconfirmed: null }],
    ['날짜 아님', { ...DB_SALE, day: null }],
  ])('AC-13402.2: 매출 줄이 틀리면(%s) 실패다', async (_why, bad) => {
    await expect(loadNumbers(ask([OWN], ['revenue']), fake({ sales_days: [bad] }))).rejects.toMatchObject({ code: 'E-STATS-READ-FAILED' })
    await expect(loadNumbers(ask([A], ['revenue']), fake({ sales_days: [named('h-a', bad)] }))).rejects.toMatchObject({ code: 'E-STATS-READ-FAILED' })
  })
  it('AC-13402.2: 덮은 기간 줄이 틀려도 실패다', async () => {
    await expect(loadNumbers(ask([A], ['visits']), fake({ stats_coverage: [named('h-a', { from_day: '2026-12-01', to_day: null })] }))).rejects.toMatchObject({ code: 'E-STATS-READ-FAILED' })
  })
  it('AC-13402.2: 하나라도 못 읽으면 실패이고 원래 오류는 옮기지 않는다', async () => {
    const secret = new Error('서버 속 글')
    for (const [hospital, table] of [[OWN, 'stats_days'], [OWN, 'stats_coverage'], [OWN, 'sales_days'], [A, 'stats_day_totals'], [A, 'stats_coverage'], [A, 'sales_days']] as const) {
      const error = await loadNumbers(ask([hospital], ['visits', 'revenue']), fake({ [table]: secret })).catch((e: unknown) => e)
      expect(error).toMatchObject({ name: 'StorageError', code: 'E-STATS-READ-FAILED' })
      expect((error as Error).cause).toBeUndefined()
      expect((error as Error).message).not.toContain('서버 속 글')
    }
  })
})
