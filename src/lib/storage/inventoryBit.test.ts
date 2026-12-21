// 재고 비트 처방 읽기 (spec inv-bit-out REQ-17703 AC-17703.3·AC-17703.4, design.md §4 · §5-1). 실제 Supabase에 붙지 않는다.
// 가짜 클라이언트가 rpc 이름 · 인자 · range 쪽을 적고 정해 둔 줄을 준다. 함수 안 거르기 · 권한은 supabase/invBitOut.rls.test.ts(TASK-3)가 본다.
// 날짜 · 코드 · 숫자는 모두 지어낸 값이다
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { loadBitDays, loadBitUse } from './inventoryBit'

const { rpc, supabaseBrowser } = vi.hoisted(() => {
  const rpc = vi.fn()
  return { rpc, supabaseBrowser: vi.fn(() => ({ rpc })) }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

const SECRET = 'permission denied (secret detail)'
const RANGE = { from: '2026-11-08', to: '2026-11-21' }
const ARGS = { p_from: RANGE.from, p_to: RANGE.to }
type Page = { data: unknown; error: unknown }
type Calls = { fn: string; args: unknown; order: string[]; first: number; last: number }[]

/** fn마다 줄 목록(또는 오류)을 두고, range(first, last)대로 잘라 준다 */
function serve(table: Record<string, unknown[] | Page | Error>): Calls {
  const calls: Calls = []
  rpc.mockImplementation((fn: string, args: unknown) => {
    const order: string[] = []
    const query = {
      order: (column: string) => {
        order.push(column)
        return query
      },
      range: (first: number, last: number) => {
        calls.push({ fn, args, order, first, last })
        const answer = table[fn]
        if (answer instanceof Error) return Promise.reject(answer)
        if (!Array.isArray(answer)) return Promise.resolve(answer ?? { data: [], error: null })
        return Promise.resolve({ data: answer.slice(first, last + 1), error: null })
      },
    }
    return query
  })
  return calls
}

const useRows = (count: number) =>
  Array.from({ length: count }, (_, i) => ({ day: `2026-11-${String(8 + (i % 14)).padStart(2, '0')}`, code: `C${i % 7}`, qty: (i % 5) + 0.5 }))
const dayRows = (list: string[]) => list.map((day) => ({ day }))

const consoleSpies: ReturnType<typeof vi.spyOn>[] = []
beforeEach(() => {
  rpc.mockReset()
  supabaseBrowser.mockClear()
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) consoleSpies.push(vi.spyOn(console, method).mockImplementation(() => {}))
})
afterEach(() => {
  for (const spy of consoleSpies) expect(spy).not.toHaveBeenCalled()
  consoleSpies.splice(0).forEach((spy) => spy.mockRestore())
})

describe('AC-17703.3 loadBitUse: 두 함수를 1,000줄씩 나눠 끝까지 읽는다', () => {
  it('AC-17703.3: inventory_bit_use 2,345줄 → range 0~999 · 1000~1999 · 2000~2999 세 번, 모두 받는다', async () => {
    const calls = serve({ inventory_bit_use: useRows(2345), inventory_bit_days: dayRows(['2026-11-19', '2026-11-20']) })
    const got = await loadBitUse(RANGE)
    if (got === 'failed') throw new Error('읽어야 한다')
    expect(got.rows).toHaveLength(2345)
    expect(got.rows[0]).toEqual({ day: '2026-11-08', code: 'C0', qty: 0.5 })
    expect(got.days).toEqual(['2026-11-19', '2026-11-20'])
    expect(calls.filter((c) => c.fn === 'inventory_bit_use').map((c) => [c.first, c.last])).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ])
    expect(calls.filter((c) => c.fn === 'inventory_bit_days').map((c) => [c.first, c.last])).toEqual([[0, 999]])
    for (const call of calls) expect(call.args).toEqual(ARGS)
  })

  it('AC-17703.3: 쪽마다 줄 차례를 못 박는다(함수 안 order by에 기대지 않음) — 총투여량은 날 · 코드, 올라온 날은 날', async () => {
    const calls = serve({ inventory_bit_use: useRows(1200), inventory_bit_days: dayRows(['2026-11-20']) })
    await loadBitUse(RANGE)
    expect(calls.filter((c) => c.fn === 'inventory_bit_use').map((c) => c.order)).toEqual([['day', 'code'], ['day', 'code']])
    expect(calls.filter((c) => c.fn === 'inventory_bit_days').map((c) => c.order)).toEqual([['day']])
  })

  it('AC-17703.3: 꼭 1,000줄이면 한 번 더 읽어 빈 쪽을 받고 멈춘다', async () => {
    const calls = serve({ inventory_bit_use: useRows(1000), inventory_bit_days: dayRows(['2026-11-20']) })
    const got = await loadBitUse(RANGE)
    expect(got === 'failed' ? -1 : got.rows.length).toBe(1000)
    expect(calls.filter((c) => c.fn === 'inventory_bit_use')).toHaveLength(2)
  })

  it('AC-17703.3: 날 줄도 1,000줄을 넘으면 나눠 읽는다(loadBitDays)', async () => {
    const many = Array.from({ length: 1200 }, (_, i) => ({ day: addDays('2023-01-01', i) }))
    const calls = serve({ inventory_bit_days: many })
    const got = await loadBitDays({ from: '2026-01-01', to: '2026-11-21' })
    expect(got === 'failed' ? -1 : got.length).toBe(1200)
    expect(calls.map((c) => [c.fn, c.first, c.last])).toEqual([
      ['inventory_bit_days', 0, 999],
      ['inventory_bit_days', 1000, 1999],
    ])
    expect(calls[0]!.args).toEqual({ p_from: '2026-01-01', p_to: '2026-11-21' })
  })

  it('AC-17703.3: 모양이 틀린 줄은 뺀다 — 총투여량은 Number로 바꿔 유한한 0 이상만, 코드 · 날짜가 있어야 한다', async () => {
    serve({
      inventory_bit_use: [
        { day: '2026-11-09', code: 'XH0201', qty: 2 },
        { day: '2026-11-09', code: 'LIDO', qty: '0.4' },
        { day: '2026-11-09', code: 'NEG', qty: -1 },
        { day: '2026-11-09', code: 'NAN', qty: 'abc' },
        { day: '2026-11-09', code: 'NUL', qty: null },
        { day: '2026-11-09', code: '', qty: 1 },
        { day: '11월 9일', code: 'BADDAY', qty: 1 },
        'not a row',
      ],
      inventory_bit_days: [{ day: '2026-11-09' }, { day: 20261110 }, null],
    })
    expect(await loadBitUse(RANGE)).toEqual({
      days: ['2026-11-09'],
      rows: [
        { day: '2026-11-09', code: 'XH0201', qty: 2 },
        { day: '2026-11-09', code: 'LIDO', qty: 0.4 },
      ],
    })
  })
})

describe('AC-17703.4 loadBitUse: 실패 · 함수 없음은 failed', () => {
  it.each([
    ['함수 없음(PGRST202)', { inventory_bit_use: { data: null, error: { code: 'PGRST202', message: SECRET } } }],
    ['권한 오류', { inventory_bit_days: { data: null, error: { code: '42501', message: SECRET } } }],
    ['목록이 아닌 답', { inventory_bit_use: { data: { day: '2026-11-09' }, error: null } }],
    ['네트워크 예외', { inventory_bit_days: new Error(SECRET) }],
  ])('AC-17703.4: %s → failed(오류 글은 밖으로 내지 않는다)', async (_name, table) => {
    serve(table as Record<string, Page | Error>)
    expect(await loadBitUse(RANGE)).toBe('failed')
  })

  it('AC-17703.4: 클라이언트를 만들지 못해도 failed', async () => {
    supabaseBrowser.mockImplementationOnce(() => {
      throw new Error(SECRET)
    })
    expect(await loadBitUse(RANGE)).toBe('failed')
  })

  it('AC-17703.4: 기간이 틀리면(날짜 모양 아님 · 거꾸로) 부르지 않고 failed', async () => {
    serve({})
    expect(await loadBitUse({ from: '2026-11-21', to: '2026-11-08' })).toBe('failed')
    expect(await loadBitUse({ from: '2026-11', to: '2026-11-21' })).toBe('failed')
    expect(await loadBitDays({ from: '2026-11-21', to: '2026-11-20' })).toBe('failed')
    expect(rpc).not.toHaveBeenCalled()
  })
})
