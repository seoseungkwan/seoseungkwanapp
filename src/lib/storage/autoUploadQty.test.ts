import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RevenueDayCodeRow, RevenueDayRow, RevenueDaysResult } from '@/types/revenue'
import { AutoUploadError, readDeskQtyMarks, readSavedSalesDays, withDeskQty, type SavedSalesMark } from './autoUpload'
import { createRevenueStore } from './revenue'

// 총투여량 저장 · 저장 표시(spec inv-bit-out TASK-3, REQ-17702 · AC-17702.3 · AC-17702.5). 실제 Supabase에 붙지 않는다.
// 저장 함수에 나가는 몸(칸 다섯이면 qty), 저장 표시 읽기(원장 sales_days.day_qty · 데스크 desk_sales_qty_marks)만 본다.
// DB 쪽 규칙(day_qty · 칸 권한 · 제약)은 supabase/invBitOut.rls.test.ts가 증명한다. 날짜 · 코드 · 숫자는 모두 지어낸 값이다
type Reply = { data: unknown; error: unknown }
type Log = [string, ...unknown[]][]

const { rpc, from, supabaseBrowser, tables, functions } = vi.hoisted(() => {
  const tables: Record<string, { log: [string, ...unknown[]][]; replies: (Reply | Error)[] }> = {}
  const functions: Record<string, { log: [string, ...unknown[]][]; replies: (Reply | Error)[] }> = {}
  // 쪽 하나 = select·gte·lte·order 사슬 끝의 range. 다 쓴 답 뒤는 빈 쪽
  const chain = (entry: { log: [string, ...unknown[]][]; replies: (Reply | Error)[] }) => {
    const query: Record<string, unknown> = {}
    for (const method of ['select', 'gte', 'lte', 'order']) {
      query[method] = (...args: unknown[]) => {
        entry.log.push([method, ...args])
        return query
      }
    }
    query.range = (first: number, last: number) => {
      entry.log.push(['range', first, last])
      const reply = entry.replies.shift() ?? { data: [], error: null }
      return reply instanceof Error ? Promise.reject(reply) : Promise.resolve(reply)
    }
    return query
  }
  const from = vi.fn((table: string) => {
    const entry = tables[table]
    if (!entry) throw new Error(`표 흉내 없음: ${table}`)
    return chain(entry)
  })
  const rpc = vi.fn((name: string, args: unknown) => {
    const entry = functions[name]
    if (!entry) throw new Error(`함수 흉내 없음: ${name}`)
    entry.log.push(['rpc', args])
    return chain(entry)
  })
  const supabaseBrowser = vi.fn(() => ({ rpc, from }))
  return { rpc, from, supabaseBrowser, tables, functions }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

const page = (data: unknown[]): Reply => ({ data, error: null })
const fakeTable = (name: string, replies: (Reply | Error)[]) => {
  tables[name] = { log: [], replies: [...replies] }
  return tables[name].log as Log
}
const fakeFunction = (name: string, replies: (Reply | Error)[]) => {
  functions[name] = { log: [], replies: [...replies] }
  return functions[name].log as Log
}

beforeEach(() => {
  rpc.mockClear()
  from.mockClear()
  supabaseBrowser.mockClear()
  for (const key of Object.keys(tables)) delete tables[key]
  for (const key of Object.keys(functions)) delete functions[key]
})

// ── 저장 몸(AC-17702.3): createRevenueStore에 부른 것을 적는 가짜 클라이언트를 넘긴다 ──

function recordingClient() {
  const calls: { fn: string; args: Record<string, unknown> }[] = []
  const client = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args })
      return Promise.resolve({ data: null, error: null })
    },
  }
  return { client: client as unknown as SupabaseClient, calls }
}

const day = (date: string): RevenueDayRow => ({
  date,
  visits: 4,
  newPatients: 1,
  returnVisits: 3,
  total: 400,
  insurer: 100,
  noncovered: 100,
  copay: 200,
  otherTotal: 0,
  cash: 400,
  card: 0,
  transfer: 0,
  receivableIn: 0,
  unconfirmed: false,
  splitUnconfirmed: false,
})
const RANGE = { from: '2026-12-01', to: '2026-12-02' }
const result = (dayCodes: RevenueDayCodeRow[] | undefined): RevenueDaysResult => ({
  days: [day('2026-12-01'), day('2026-12-02')],
  codes: [],
  ...(dayCodes === undefined ? {} : { dayCodes }),
})
const FIVE: RevenueDayCodeRow[] = [
  ['2026-12-01', 'INJ01', 3, 9000, 0.6],
  ['2026-12-01', 'PAT02', 2, null, null],
  ['2026-12-02', 'INJ01', 1, 3000, 0],
]

describe('AC-17702.3 저장 몸: 칸 다섯이면 qty를 함께 보낸다', () => {
  it.each([
    ['원장', {}, 'save_revenue_range'],
    ['데스크', { desk: true }, 'desk_save_revenue_range'],
  ] as const)('AC-17702.3 %s: 칸 다섯인 줄은 {day, code, count, amount, qty} 새 객체로 보낸다(null 그대로)', async (_label, options, fn) => {
    const { client, calls } = recordingClient()
    await createRevenueStore(client, options).saveRange(RANGE, result(FIVE))
    expect(calls).toHaveLength(1)
    expect(calls[0].fn).toBe(fn)
    expect(calls[0].args.p_day_codes).toEqual([
      { day: '2026-12-01', code: 'INJ01', count: 3, amount: 9000, qty: 0.6 },
      { day: '2026-12-01', code: 'PAT02', count: 2, amount: null, qty: null },
      { day: '2026-12-02', code: 'INJ01', count: 1, amount: 3000, qty: 0 },
    ])
    for (const row of calls[0].args.p_day_codes as Record<string, unknown>[]) expect(Object.keys(row).sort()).toEqual(['amount', 'code', 'count', 'day', 'qty'])
  })

  it('AC-17702.3 칸 넷인 줄은 지금처럼 네 칸(qty 열쇠 없음)이다 — 서버가 day_qty를 거짓으로 둔다', async () => {
    const { client, calls } = recordingClient()
    await createRevenueStore(client).saveRange(RANGE, result([['2026-12-01', 'INJ01', 3, 9000]]))
    expect(calls[0].args.p_day_codes).toEqual([{ day: '2026-12-01', code: 'INJ01', count: 3, amount: 9000 }])
    expect(Object.hasOwn((calls[0].args.p_day_codes as object[])[0], 'qty')).toBe(false)
  })

  it('AC-17702.3 다섯째 칸이 숫자 · null이 아니면(섞인 칸) qty를 보내지 않는다', async () => {
    const { client, calls } = recordingClient()
    const planted = ['2026-12-01', 'INJ01', 3, 9000, '900001'] as unknown as RevenueDayCodeRow
    await createRevenueStore(client).saveRange(RANGE, result([planted]))
    expect(calls[0].args.p_day_codes).toEqual([{ day: '2026-12-01', code: 'INJ01', count: 3, amount: 9000 }])
    expect(JSON.stringify(calls[0].args)).not.toContain('900001')
  })

  it('AC-17702.3 인자 열쇠 넷 · 날 줄 · dayCodes 없음(null)은 그대로다', async () => {
    const { client, calls } = recordingClient()
    await createRevenueStore(client).saveRange(RANGE, result(undefined))
    expect(Object.keys(calls[0].args).sort()).toEqual(['p_day_codes', 'p_days', 'p_from', 'p_to'])
    expect(calls[0].args.p_day_codes).toBeNull()
  })
})

// ── 통계 읽기(loadDays): sales_days.day_qty → dayQty ──

function selectClient(rows: Record<string, unknown>[]) {
  const seen: string[] = []
  const query = {
    select: (columns: string) => (seen.push(columns), query),
    gte: () => query,
    lte: () => query,
    order: () => query,
    range: (first: number) => Promise.resolve({ data: first === 0 ? rows : [], error: null }),
  }
  return { client: { from: () => query } as unknown as SupabaseClient, seen }
}

const savedDb = (date: string, extra: Record<string, unknown>) => ({
  day: date,
  visits: 4,
  new_patients: 1,
  return_visits: 3,
  total: 400,
  insurer: 100,
  noncovered: 100,
  copay: 200,
  other_total: 0,
  cash: 400,
  card: 0,
  transfer: 0,
  receivable_in: 0,
  unconfirmed: false,
  split_unconfirmed: false,
  rough_total: null,
  day_codes: true,
  ...extra,
})

describe('AC-17702.3·AC-17702.4 통계 저장 표시 읽기(loadDays)가 day_qty를 dayQty로', () => {
  it('AC-17702.3 sales_days에서 day_qty 칸도 고른다', async () => {
    const { client, seen } = selectClient([])
    await createRevenueStore(client).loadDays(RANGE)
    expect(seen[0].split(',').map((column) => column.trim())).toContain('day_qty')
  })

  it('AC-17702.3 day_qty 참 · 거짓은 dayQty로, 칸이 없거나 참거짓이 아니면 dayQty 열쇠를 두지 않는다(모름)', async () => {
    const { client } = selectClient([
      savedDb('2026-12-01', { day_qty: true }),
      savedDb('2026-12-02', { day_qty: false }),
      savedDb('2026-12-03', {}),
      savedDb('2026-12-04', { day_qty: null }),
    ])
    const days = await createRevenueStore(client).loadDays({ from: '2026-12-01', to: '2026-12-04' })
    expect(days.map((row) => row.dayQty)).toEqual([true, false, undefined, undefined])
    expect(Object.hasOwn(days[2], 'dayQty')).toBe(false)
    expect(Object.hasOwn(days[3], 'dayQty')).toBe(false)
    expect(days[0]).toMatchObject({ date: '2026-12-01', dayCodes: true, roughTotal: null, total: 400 })
  })
})

// ── 저절로 올리기 저장 표시(AC-17702.5): 원장 길 sales_days.day_qty, 데스크 길 desk_sales_qty_marks ──

const ownerRow = (day: string, extra: Record<string, unknown> = {}) => ({ day, day_codes: true, unconfirmed: false, rough_total: null, ...extra })

describe('AC-17702.5 원장 길 readSavedSalesDays가 day_qty도 읽는다', () => {
  it('AC-17702.5 sales_days에서 day · day_codes · unconfirmed · rough_total · day_qty를 고르고 dayQty로 준다', async () => {
    const log = fakeTable('sales_days', [page([ownerRow('2026-12-01', { day_qty: true }), ownerRow('2026-12-02', { day_qty: false })])])
    await expect(readSavedSalesDays('2026-12-01', '2026-12-02')).resolves.toEqual([
      { date: '2026-12-01', dayCodes: true, unconfirmed: false, roughTotal: null, dayQty: true },
      { date: '2026-12-02', dayCodes: true, unconfirmed: false, roughTotal: null, dayQty: false },
    ])
    expect(log[0]).toEqual(['select', 'day, day_codes, unconfirmed, rough_total, day_qty'])
    expect(rpc).not.toHaveBeenCalled()
  })

  it('AC-17702.5 day_qty 칸이 없거나 null이면 dayQty 열쇠를 두지 않는다(모름 — 체험판 · 흉내 표)', async () => {
    fakeTable('sales_days', [page([ownerRow('2026-12-01'), ownerRow('2026-12-02', { day_qty: null })])])
    const marks = await readSavedSalesDays('2026-12-01', '2026-12-02')
    for (const row of marks) expect(Object.hasOwn(row, 'dayQty')).toBe(false)
  })

  it.each([['글자', 'true'], ['숫자', 1], ['객체', {}]])('AC-17702.5 day_qty가 %s면 줄 모양이 틀린 것이라 AutoUploadError', async (_label, value) => {
    fakeTable('sales_days', [page([ownerRow('2026-12-01', { day_qty: value })])])
    await expect(readSavedSalesDays('2026-12-01', '2026-12-01')).rejects.toBeInstanceOf(AutoUploadError)
  })
})

describe('AC-17702.5 데스크 길: desk_sales_qty_marks로 날마다 dayQty를 붙인다', () => {
  const deskMarks = (dates: string[]): SavedSalesMark[] => dates.map((date) => ({ date, dayCodes: true, unconfirmed: false, roughTotal: null }))

  it('AC-17702.5 readDeskQtyMarks: desk_sales_qty_marks({p_from, p_to})를 day 차례로 1,000줄씩 읽어 날 → 참거짓', async () => {
    const all = Array.from({ length: 1001 }, (_, i) => ({ day: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), day_qty: i % 2 === 0 }))
    const log = fakeFunction('desk_sales_qty_marks', [page(all.slice(0, 1000)), page(all.slice(1000))])
    const map = await readDeskQtyMarks('2024-01-01', '2026-12-20')
    expect(map?.size).toBe(1001)
    expect(map?.get('2024-01-01')).toBe(true)
    expect(map?.get('2024-01-02')).toBe(false)
    expect(log).toEqual([
      ['rpc', { p_from: '2024-01-01', p_to: '2026-12-20' }],
      ['order', 'day'],
      ['range', 0, 999],
      ['rpc', { p_from: '2024-01-01', p_to: '2026-12-20' }],
      ['order', 'day'],
      ['range', 1000, 1999],
    ])
    expect(from).not.toHaveBeenCalled()
  })

  it('AC-17702.5 withDeskQty: 같은 기간으로 데스크 표시와 총투여량 표시를 읽어 날마다 dayQty를 붙인다(없는 날은 열쇠 없음)', async () => {
    fakeFunction('desk_sales_qty_marks', [page([{ day: '2026-12-01', day_qty: true }, { day: '2026-12-02', day_qty: false }])])
    const read = vi.fn(async () => deskMarks(['2026-12-01', '2026-12-02', '2026-12-03']))
    const marks = await withDeskQty(read)('2026-12-01', '2026-12-03')
    expect(read).toHaveBeenCalledExactlyOnceWith('2026-12-01', '2026-12-03')
    expect(functions.desk_sales_qty_marks.log[0]).toEqual(['rpc', { p_from: '2026-12-01', p_to: '2026-12-03' }])
    expect(marks).toEqual([
      { date: '2026-12-01', dayCodes: true, unconfirmed: false, roughTotal: null, dayQty: true },
      { date: '2026-12-02', dayCodes: true, unconfirmed: false, roughTotal: null, dayQty: false },
      { date: '2026-12-03', dayCodes: true, unconfirmed: false, roughTotal: null },
    ])
    expect(Object.hasOwn(marks[2], 'dayQty')).toBe(false)
  })

  it.each([
    ['오류 답(함수가 아직 없음)', [{ data: null, error: { message: 'function desk_sales_qty_marks does not exist (secret detail)' } }]],
    ['네트워크 예외', [new Error('fetch failed')]],
    ['목록 아님', [{ data: { day: '2026-12-01' }, error: null }]],
    ['날 모양 틀림', [page([{ day: '2026/12/01', day_qty: true }])]],
    ['참거짓 아님', [page([{ day: '2026-12-01', day_qty: 'yes' }])]],
    ['둘째 쪽 실패', [page(Array.from({ length: 1000 }, () => ({ day: '2026-12-01', day_qty: true }))), new Error('fetch failed')]],
  ] as const)('AC-17702.5 desk_sales_qty_marks가 실패하면(%s) dayQty 없이 지금처럼 표시를 준다(던지지 않음)', async (_label, replies) => {
    fakeFunction('desk_sales_qty_marks', [...replies])
    await expect(readDeskQtyMarks('2026-12-01', '2026-12-02')).resolves.toBeNull()
    fakeFunction('desk_sales_qty_marks', [...replies])
    const marks = await withDeskQty(async () => deskMarks(['2026-12-01', '2026-12-02']))('2026-12-01', '2026-12-02')
    expect(marks).toEqual(deskMarks(['2026-12-01', '2026-12-02']))
    for (const row of marks) expect(Object.hasOwn(row, 'dayQty')).toBe(false)
  })

  it('AC-17702.5 데스크 표시 읽기 자체가 실패하면 그 오류 그대로 막는다(반쪽 목록 없음)', async () => {
    fakeFunction('desk_sales_qty_marks', [page([{ day: '2026-12-01', day_qty: true }])])
    await expect(withDeskQty(() => Promise.reject(new AutoUploadError()))('2026-12-01', '2026-12-01')).rejects.toBeInstanceOf(AutoUploadError)
  })
})
