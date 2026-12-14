import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { errorInfo, isErrorCode } from '@/lib/errors'
import { CASH_AMOUNT_MAX, CASH_CARE_CODES_MAX, CASH_GOAL_DEFAULT, CASH_MEMO_MAX, CASH_NAME_MAX, CASH_OWN_NAME_MAX, CASH_PRICE_MAX, CASH_STEPS_MAX, CASH_USES_MAX } from '@/types/cashbook'
import type { CashCare, CashFixedInput, CashLineInput, CashRecipe, CashSkip, CashUse } from '@/types/cashbook'
import { CashbookStoreError, createCashbookStore } from './cashbook'

// 수입지출 읽기 · 저장 (specs/cashbook REQ-13503, design.md §4). 실제 Supabase에 붙지 않는다.
// 가짜 서버는 표마다 정해 둔 줄을 거르고(eq · gte · lte) 쪽(range)으로 잘라 준다. 권한은 supabase/cashbook.rls.test.ts가 진짜 Postgres로 본다.
// 병원 · 사람 · 금액 · 코드는 모두 지어낸 것이다

const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser })) // 재고 읽기(lib/storage/inventory.ts)는 브라우저 클라이언트를 스스로 부른다

type Row = Record<string, unknown>
type Call = { table: string; op: string; body?: unknown; options?: unknown; columns?: string; filters: [string, string, unknown][]; orders: string[]; range?: [number, number] }
type Reply = { data?: unknown; error?: unknown }

const SECRET = 'secret detail'
const DB_ERROR = { code: '42501', message: `permission denied (${SECRET})`, details: SECRET }

/** tables = 표(또는 함수) 이름 → 줄들. answer가 무엇을 돌려주면 그것이 답이다(던지면 네트워크 예외와 같다) */
function fakeServer(tables: Record<string, readonly unknown[]> = {}, answer: (call: Call) => Reply | undefined = () => undefined) {
  const calls: Call[] = []
  const query = (start: Omit<Call, 'filters' | 'orders'>) => {
    const call: Call = { ...start, filters: [], orders: [] }
    calls.push(call)
    let one = false
    const filter = (op: string) => (column: string, value: unknown) => {
      call.filters.push([op, column, value])
      return q
    }
    const reply = (): Reply => {
      const given = answer(call)
      if (given !== undefined) return given
      if (call.op === 'insert' || call.op === 'update' || call.op === 'upsert') {
        if (call.columns === undefined) return { data: null }
        return { data: Array.isArray(call.body) ? call.body : { id: 'new-id', ...(call.body as Row) } }
      }
      if (call.op === 'delete') return { data: null }
      const found = (tables[call.table] ?? []).filter((row) =>
        call.filters.every(([op, column, value]) => {
          const cell = (row as Row)[column] as string
          return op === 'eq' ? cell === value : op === 'gte' ? cell >= (value as string) : cell <= (value as string)
        }),
      )
      if (one) return { data: found[0] ?? null }
      return { data: call.range === undefined ? found : found.slice(call.range[0], call.range[1] + 1) }
    }
    const q = {
      select: (columns: string) => ((call.columns = columns.replace(/\s+/g, '')), q),
      eq: filter('eq'),
      gte: filter('gte'),
      lte: filter('lte'),
      order: (column: string, options?: { ascending?: boolean }) => (call.orders.push(options?.ascending === false ? `-${column}` : column), q),
      range: (first: number, last: number) => ((call.range = [first, last]), q),
      single: () => ((one = true), q),
      maybeSingle: () => ((one = true), q),
      then: (ok: (value: unknown) => unknown, bad: (reason: unknown) => unknown) =>
        Promise.resolve()
          .then(reply)
          .then((r) => ({ data: r.data ?? null, error: r.error ?? null }))
          .then(ok, bad),
    }
    return q
  }
  const client = {
    from: (table: string) => ({
      select: (columns: string) => query({ table, op: 'select' }).select(columns),
      insert: (body: unknown) => query({ table, op: 'insert', body }),
      update: (body: unknown) => query({ table, op: 'update', body }),
      upsert: (body: unknown, options: unknown) => query({ table, op: 'upsert', body, options }),
      delete: () => query({ table, op: 'delete' }),
    }),
    rpc: (fn: string, body: unknown) => query({ table: fn, op: 'rpc', body }),
  } as unknown as SupabaseClient
  supabaseBrowser.mockReturnValue(client)
  return { store: createCashbookStore(client), calls }
}

async function caught(run: Promise<unknown>): Promise<CashbookStoreError> {
  const error = await run.then(
    (value) => expect.fail(`던져야 하는데 ${JSON.stringify(value)}를 돌려줬어요`),
    (reason: unknown) => reason,
  )
  expect(error).toBeInstanceOf(CashbookStoreError)
  // DB 글은 cause에만 있다(화면에 보이는 글에는 없다)
  expect((error as CashbookStoreError).message).toBe((error as CashbookStoreError).code)
  expect(String(error)).not.toContain(SECRET)
  return error as CashbookStoreError
}

beforeEach(() => supabaseBrowser.mockReset())

// ── 심는 줄(2026-10 ~ 2026-11) ────────────────────────────────

const day = (date: string, over: Row = {}): Row => ({
  day: date,
  visits: 10,
  new_patients: 1,
  return_visits: 9,
  total: 1000,
  insurer: 600,
  noncovered: 250,
  copay: 150,
  other_total: 0,
  cash: 100,
  card: 300,
  transfer: 0,
  receivable_in: 0,
  unconfirmed: false,
  split_unconfirmed: false,
  rough_total: null,
  day_codes: true,
  ...over,
})
const payLine = (id: string, month: string, over: Row = {}): Row => ({
  id,
  month,
  staff_id: `staff-${id}`,
  amounts: { base: 2_000_000, meal: 200_000 },
  incentives: [],
  adjust: 0,
  adjust_reason: null,
  adjust_memo: null,
  ...over,
})
const item = (id: string, category: string, over: Row = {}): Row => ({
  id,
  category_id: category,
  name: `물품 ${id}`,
  unit: '개',
  min_qty: null,
  qty: 3,
  last_count_qty: null,
  last_counted_at: null,
  expiry: null,
  vendor: null,
  unit_price: 1200,
  bit_code: null,
  sort_order: 0,
  hidden: false,
  ordered_at: null,
  ...over,
})
const receiptLine = (itemId: string, amount: number): Row => ({ item_id: itemId, qty: 1, unit_price: amount, amount })
const receipt = (id: string, received_on: string, lines: Row[], vendor: string | null = '가짜상사'): Row => ({
  id,
  received_on,
  vendor,
  photo_path: null,
  created_at: `${received_on}T01:00:00Z`,
  inventory_receipt_lines: lines,
})
const spend = (id: string, work_date: string, over: Row = {}): Row => ({ id, work_date, kind: 'cash', memo: '소모품', amount: 5000, ...over })
const line = (id: string, date: string, over: Row = {}): Row => ({ id, day: date, kind: 'out', item: '월세', memo: '', amount: 3_000_000, ...over })

const SEED: Record<string, Row[]> = {
  sales_days: [
    day('2026-09-30'),
    day('2026-10-05'),
    day('2026-11-03', { total: null, insurer: null, noncovered: null, copay: null, other_total: null, unconfirmed: true, rough_total: 777 }),
    day('2026-12-01'),
  ],
  staff_pay_lines: [
    payLine('p1', '2026-11'),
    payLine('p2', '2026-11', { adjust: -50_000, adjust_reason: 'deduct', adjust_memo: '가짜메모' }),
    payLine('p3', '2026-12'),
  ],
  staff_pay_months: [
    { month: '2026-10', employer_cost: 999, cost_saved_on: null, copied_on: null },
    { month: '2026-11', employer_cost: 400_000, cost_saved_on: '2026-12-01', copied_on: null },
  ],
  inventory_categories: [
    { id: 'c-drug', name: '약품', sort_order: 0 },
    { id: 'c-office', name: '사무·생활', sort_order: 1 },
  ],
  inventory_items: [item('i1', 'c-drug'), item('i2', 'c-office', { unit_price: null }), item('i3', 'c-drug', { hidden: true })],
  inventory_receipts: [
    receipt('r1', '2026-11-10', [receiptLine('i1', 30_000), receiptLine('i2', 7_000), receiptLine('i3', 500)]),
    receipt('r0', '2026-09-10', [receiptLine('i1', 1)]),
  ],
  sunap_spends: [spend('s1', '2026-11-04'), spend('s2', '2026-11-05', { kind: 'parking', memo: '주차', amount: 0 }), spend('s3', '2026-12-05')],
  stats_rx_groups: [{ id: 'g1', name: '충격파', codes: ['FK1', 'FK2'], out_codes: ['X'], cond: null, sort_order: 1 }],
  cashbook_lines: [line('l1', '2026-11-30'), line('l2', '2026-10-01', { kind: 'in', item: '이자 수입', memo: '10월', amount: 10 }), line('l3', '2026-12-01')],
  cashbook_fixed: [
    { id: 'f1', name: '월세', pay_day: 31, memo: '1층', until_month: null, steps: [{ from: '2026-06', amount: 3_300_000 }, { from: '2026-01', amount: 3_000_000 }] },
    { id: 'f2', name: '청소', pay_day: 5, memo: '', until_month: '2026-10', steps: [{ from: '2026-01', amount: 100_000 }] },
  ],
  cashbook_skips: [
    { month: '2026-11', key: 'sunap:s1' },
    { month: '2026-12', key: 'fix:f1' },
  ],
  cashbook_recipes: [
    { group_id: 'g1', uses: [{ src: 'inv', itemId: 'i1', qty: 0.5 }, { src: 'own', name: '가짜 바늘', price: 100, qty: 2 }] },
    { group_id: 'g2', uses: [] },
  ],
  cashbook_settings: [{ goal: 25 }],
  cashbook_cares: [
    { id: 'g1', name: null, codes: null, pay: 70_000, hidden: false },
    { id: 'c1', name: '냉각치료', codes: ['CRY1'], pay: null, hidden: true },
  ],
}

describe('AC-13503.1 한 번에 읽기(load)', () => {
  it('AC-13503.1: 달 범위의 자료 열두 가지를 정해 둔 모양(CashData)으로 준다', async () => {
    const { store } = fakeServer(SEED)
    expect(await store.load('2026-10', '2026-11')).toEqual({
      from: '2026-10',
      to: '2026-11',
      days: [
        { date: '2026-10-05', total: 1000, roughTotal: null, noncovered: 250, copay: 150, insurer: 600 },
        { date: '2026-11-03', total: null, roughTotal: 777, noncovered: null, copay: null, insurer: null },
      ],
      // 10월은 병원 부담분만 있고 급여 줄이 없어 나오지 않는다. 11월 = 2,200,000 + 2,150,000 + 부담분 400,000
      pay: [{ month: '2026-11', cost: 4_750_000, count: 2 }],
      receipts: [{ id: 'r1', day: '2026-11-10', vendor: '가짜상사', material: { amount: 30_500, lines: 2 }, office: { amount: 7_000, lines: 1 } }],
      spends: [
        { id: 's1', day: '2026-11-04', kind: 'cash', memo: '소모품', amount: 5000 },
        { id: 's2', day: '2026-11-05', kind: 'parking', memo: '주차', amount: 0 },
      ],
      fixed: [
        { id: 'f1', name: '월세', payDay: 31, memo: '1층', until: null, steps: [{ from: '2026-01', amount: 3_000_000 }, { from: '2026-06', amount: 3_300_000 }] },
        { id: 'f2', name: '청소', payDay: 5, memo: '', until: '2026-10', steps: [{ from: '2026-01', amount: 100_000 }] },
      ],
      lines: [
        { id: 'l1', day: '2026-11-30', kind: 'out', item: '월세', memo: '', amount: 3_000_000 },
        { id: 'l2', day: '2026-10-01', kind: 'in', item: '이자 수입', memo: '10월', amount: 10 },
      ],
      skips: [{ month: '2026-11', key: 'sunap:s1' }],
      recipes: [
        { groupId: 'g1', uses: [{ src: 'inv', itemId: 'i1', qty: 0.5 }, { src: 'own', name: '가짜 바늘', price: 100, qty: 2 }] },
        { groupId: 'g2', uses: [] },
      ],
      items: [
        { id: 'i1', name: '물품 i1', unit: '개', price: 1200, hidden: false },
        { id: 'i3', name: '물품 i3', unit: '개', price: 1200, hidden: true },
        { id: 'i2', name: '물품 i2', unit: '개', price: null, hidden: false },
      ],
      groups: [{ id: 'g1', name: '충격파', codes: ['FK1', 'FK2'], sortOrder: 1 }],
      cares: [
        { id: 'g1', name: null, codes: null, pay: 70_000, hidden: false },
        { id: 'c1', name: '냉각치료', codes: ['CRY1'], pay: null, hidden: true },
      ],
      goal: 25,
    })
  })

  it('AC-13503.1: 직원 줄 번호 · 조정 메모 · 직원 표는 담지도 읽지도 않는다', async () => {
    const { store, calls } = fakeServer(SEED)
    expect(JSON.stringify(await store.load('2026-10', '2026-11'))).not.toMatch(/staff-p|가짜메모|adjust/)
    expect(calls.map((call) => call.table)).not.toContain('staff_members')
  })

  it('AC-13503.1: 읽기만 한다 — 정해 둔 칸 · 기간 · 빠짐없는 차례로 부르고, 병원은 거르지 않으며, 재고 분류를 새로 넣지 않는다', async () => {
    const { store, calls } = fakeServer()
    await store.load('2026-02', '2026-02')
    expect(calls.every((call) => call.op === 'select')).toBe(true)
    expect(calls.some((call) => call.filters.some(([, column]) => column === 'hospital_id'))).toBe(false)
    const first = (table: string) => calls.find((call) => call.table === table)
    const span = (column: string, from: string, to: string) => [
      ['gte', column, from],
      ['lte', column, to],
    ]
    expect(first('cashbook_lines')).toMatchObject({ columns: 'id,day,kind,item,memo,amount', filters: span('day', '2026-02-01', '2026-02-28'), orders: ['day', 'id'], range: [0, 999] })
    expect(first('cashbook_fixed')).toMatchObject({ columns: 'id,name,pay_day,memo,until_month,steps', filters: [], orders: ['created_at', 'id'], range: [0, 999] })
    expect(first('cashbook_skips')).toMatchObject({ columns: 'month,key', filters: span('month', '2026-02', '2026-02'), orders: ['month', 'key'], range: [0, 999] })
    expect(first('cashbook_recipes')).toMatchObject({ columns: 'group_id,uses', filters: [], orders: ['group_id'], range: [0, 999] })
    expect(first('cashbook_settings')).toMatchObject({ columns: 'goal', filters: [] })
    expect(first('cashbook_cares')).toMatchObject({ columns: 'id,name,codes,pay,hidden', filters: [], orders: ['created_at', 'id'], range: [0, 999] })
    expect(first('sunap_spends')).toMatchObject({ columns: 'id,work_date,kind,memo,amount', filters: span('work_date', '2026-02-01', '2026-02-28'), orders: ['work_date', 'created_at', 'id'], range: [0, 999] })
    expect(first('sales_days')?.filters).toEqual(span('day', '2026-02-01', '2026-02-28'))
    expect(first('inventory_receipts')?.filters).toEqual(span('received_on', '2026-02-01', '2026-02-28'))
  })

  it('AC-13503.1: 아무것도 없으면 빈 목록이고 목표는 30이다', async () => {
    const { store } = fakeServer()
    expect(await store.load('2026-11', '2026-11')).toEqual({
      from: '2026-11', to: '2026-11', days: [], pay: [], receipts: [], spends: [], fixed: [], lines: [], skips: [], recipes: [], items: [], groups: [], cares: [], goal: CASH_GOAL_DEFAULT,
    })
  })

  it('AC-13503.1: 1,000줄이 넘어도 끝까지 읽는다(직접 적은 줄 · 수납일지 지출)', async () => {
    const lines = Array.from({ length: 2300 }, (_, i) => line(`l${i}`, '2026-11-01'))
    const spends = Array.from({ length: 1000 }, (_, i) => spend(`s${i}`, '2026-11-01'))
    const { store } = fakeServer({ cashbook_lines: lines, sunap_spends: spends })
    const data = await store.load('2026-11', '2026-11')
    expect(data.lines.map((row) => row.id)).toEqual(lines.map((row) => row.id))
    expect(data.spends).toHaveLength(1000)
  })

  it('AC-13503.1: 급여 줄이 있고 병원 부담분을 안 적은 달은 급여 합만이다', async () => {
    const { store } = fakeServer({ staff_pay_lines: [payLine('p1', '2026-10'), payLine('p2', '2026-11'), payLine('p3', '2026-11')] })
    expect((await store.load('2026-10', '2026-11')).pay).toEqual([
      { month: '2026-10', cost: 2_200_000, count: 1 },
      { month: '2026-11', cost: 4_400_000, count: 2 },
    ])
  })
})

describe('AC-13503.1 그달 처방 코드 합(loadCodes)', () => {
  it('AC-13503.1: sales_code_totals를 그달 첫날 ~ 말일로 부르고 코드 · 건수 · 금액을 준다. 금액을 하나도 모르는 코드만 모름이다', async () => {
    const { store, calls } = fakeServer({
      sales_code_totals: [
        { code: 'FK1', count: 7, amount: 3500, missing: false },
        { code: 'FK2', count: 2, amount: 0, missing: true },
        { code: 'FK3', count: 4, amount: 900, missing: true },
        { code: 'FK4', count: 1, amount: 0, missing: false },
      ],
    })
    expect(await store.loadCodes('2026-02')).toEqual([
      { code: 'FK1', count: 7, amount: 3500 },
      { code: 'FK2', count: 2, amount: null },
      { code: 'FK3', count: 4, amount: 900 },
      { code: 'FK4', count: 1, amount: 0 },
    ])
    expect(calls[0]).toMatchObject({ table: 'sales_code_totals', op: 'rpc', body: { p_from: '2026-02-01', p_to: '2026-02-28' } })
  })

  const TOTALS = ['SONO1', 'la358', 'CRY1', 'X9'].map((code) => ({ code, count: 1, amount: 10, missing: false }))
  it('AC-13513.5: 그달 통계에 저장된 처방 이름을 붙인다(대소문자 안 가림). 이름이 없거나 빈 처방은 이름 칸이 없다. 통계는 rx 칸만 읽는다', async () => {
    const rx = [{ code: 'SONO1', name: '초음파 유도' }, { code: 'LA358', name: ' 신경차단술\n(대) ' }, { code: 'CRY1', name: ' ' }, { code: 'X9' }, null, 3]
    const { store, calls } = fakeServer({ sales_code_totals: TOTALS, stats_months: [{ month: '2026-02', rx }, { month: '2026-03', rx: [{ code: 'CRY1', name: '다른 달' }] }] })
    expect(await store.loadCodes('2026-02')).toEqual([
      { code: 'SONO1', count: 1, amount: 10, name: '초음파 유도' },
      { code: 'la358', count: 1, amount: 10, name: '신경차단술 (대)' },
      { code: 'CRY1', count: 1, amount: 10 },
      { code: 'X9', count: 1, amount: 10 },
    ])
    expect(calls.find((call) => call.table === 'stats_months')).toMatchObject({ op: 'select', columns: 'rx:payload->rx', filters: [['eq', 'month', '2026-02']] })
  })

  it('AC-13513.5: 처방 이름을 못 읽어도 처방 자료는 이름 없이 나온다(오류 답 · 네트워크 예외 · 이상한 모양)', async () => {
    const plain = TOTALS.map(({ code, count, amount }) => ({ code, count, amount }))
    const answers: (() => Reply)[] = [
      () => ({ error: DB_ERROR }),
      () => {
        throw new TypeError(SECRET)
      },
      () => ({ data: { rx: 'x' } }),
      () => ({ data: [] }),
    ]
    for (const answer of answers) {
      const { store } = fakeServer({ sales_code_totals: TOTALS }, (call) => (call.table === 'stats_months' ? answer() : undefined))
      expect(await store.loadCodes('2026-02')).toEqual(plain)
    }
  })

  it('AC-13503.3: 처방 합을 못 읽으면 이름이 있어도 E-CASH-READ다', async () => {
    const { store } = fakeServer({}, (call) => (call.table === 'sales_code_totals' ? { error: DB_ERROR } : undefined))
    expect((await caught(store.loadCodes('2026-02'))).code).toBe('E-CASH-READ')
  })
})

describe('AC-13503.2 입고 나눔', () => {
  it("AC-13503.2: 분류 이름에 '사무'나 '생활'이 들면 사무 · 생활용품, 나머지와 분류를 못 찾은 줄은 재료비다", async () => {
    const { store } = fakeServer({
      inventory_categories: ['사무 비품', '직원 생활용품', '생활·사무', '치료 소모품'].map((name, i) => ({ id: `c${i}`, name, sort_order: i })),
      inventory_items: [item('a', 'c0'), item('b', 'c1'), item('c', 'c2'), item('d', 'c3'), item('e', 'c-gone')],
      inventory_receipts: [
        receipt('r1', '2026-11-20', [receiptLine('a', 1), receiptLine('b', 10), receiptLine('c', 100), receiptLine('d', 1000), receiptLine('e', 10_000), receiptLine('gone', 100_000)], null),
        receipt('r2', '2026-11-19', [receiptLine('a', 5)]),
      ],
    })
    expect((await store.load('2026-11', '2026-11')).receipts).toEqual([
      { id: 'r1', day: '2026-11-20', vendor: null, material: { amount: 111_000, lines: 3 }, office: { amount: 111, lines: 3 } },
      { id: 'r2', day: '2026-11-19', vendor: '가짜상사', material: { amount: 0, lines: 0 }, office: { amount: 5, lines: 1 } },
    ])
  })
})

describe('AC-13503.3 실패는 번호로', () => {
  const READS = [
    'sales_days', 'staff_pay_lines', 'staff_pay_months', 'staff_settings', 'inventory_categories', 'inventory_items', 'inventory_receipts', 'sunap_spends', 'stats_rx_groups',
    'cashbook_lines', 'cashbook_fixed', 'cashbook_skips', 'cashbook_recipes', 'cashbook_settings', 'cashbook_cares',
  ] // prettier-ignore

  it.each(READS)('AC-13503.3: %s 하나만 못 읽어도 빈 값으로 바꾸지 않고 E-CASH-READ다(오류 답 · 네트워크 예외)', async (table) => {
    const refused = fakeServer(SEED, (call) => (call.table === table ? { error: DB_ERROR } : undefined))
    expect((await caught(refused.store.load('2026-10', '2026-11'))).code).toBe('E-CASH-READ')
    const broken = fakeServer(SEED, (call) => {
      if (call.table === table) throw new TypeError(SECRET)
      return undefined
    })
    expect((await caught(broken.store.load('2026-10', '2026-11'))).code).toBe('E-CASH-READ')
  })

  it('AC-13503.3: 둘째 쪽에서 실패하거나 목록이 아닌 답이어도 반쪽 목록 대신 E-CASH-READ다', async () => {
    const many = { cashbook_lines: Array.from({ length: 1500 }, (_, i) => line(`l${i}`, '2026-11-01')) }
    const half = fakeServer(many, (call) => (call.table === 'cashbook_lines' && call.range?.[0] !== 0 ? { error: DB_ERROR } : undefined))
    expect((await caught(half.store.load('2026-11', '2026-11'))).code).toBe('E-CASH-READ')
    const odd = fakeServer({}, (call) => (call.table === 'cashbook_skips' ? { data: { month: '2026-11' } } : undefined))
    expect((await caught(odd.store.load('2026-11', '2026-11'))).code).toBe('E-CASH-READ')
  })

  it('AC-13503.3: 표가 내 것이면 DB 오류를 cause에 남긴다', async () => {
    const { store } = fakeServer({}, (call) => (call.table === 'cashbook_fixed' ? { error: DB_ERROR } : undefined))
    expect((await caught(store.load('2026-11', '2026-11'))).cause).toBe(DB_ERROR)
  })

  it('AC-13503.3: 달 모양이 틀리거나 거꾸로면 부르지 않고 E-CASH-READ다', async () => {
    const { store, calls } = fakeServer()
    for (const [from, to] of [['2026-13', '2026-13'], ['2026-11-01', '2026-11'], ['2026-12', '2026-11'], ['', '']]) {
      expect((await caught(store.load(from, to))).code).toBe('E-CASH-READ')
    }
    expect((await caught(store.loadCodes('2026-1'))).code).toBe('E-CASH-READ')
    expect(calls).toEqual([])
  })

  it('AC-13503.3: 처방 코드 합을 못 읽으면 E-CASH-READ다', async () => {
    const { store } = fakeServer({}, () => ({ error: DB_ERROR }))
    expect((await caught(store.loadCodes('2026-11'))).code).toBe('E-CASH-READ')
  })

  const WRITES: [string, (store: ReturnType<typeof createCashbookStore>) => Promise<unknown>][] = [
    ['saveLine 넣기', (store) => store.saveLine(LINE)],
    ['saveLine 고치기', (store) => store.saveLine(LINE, 'l1')],
    ['deleteLine', (store) => store.deleteLine('l1')],
    ['saveFixed 넣기', (store) => store.saveFixed(FIXED)],
    ['saveFixed 고치기', (store) => store.saveFixed(FIXED, 'f1')],
    ['deleteFixed', (store) => store.deleteFixed('f1')],
    ['setSkip 빼기', (store) => store.setSkip(SKIP, true)],
    ['setSkip 다시 넣기', (store) => store.setSkip(SKIP, false)],
    ['saveRecipe', (store) => store.saveRecipe(RECIPE)],
    ['saveGoal', (store) => store.saveGoal(30)],
    ['saveCares', (store) => store.saveCares([CARE])],
  ]
  it.each(WRITES)('AC-13503.3: %s 실패는 E-CASH-SAVE이고 DB 글은 cause에만 있다', async (_name, write) => {
    const refused = await caught(write(fakeServer({}, () => ({ error: DB_ERROR })).store))
    expect(refused).toMatchObject({ code: 'E-CASH-SAVE', cause: DB_ERROR })
    const broken = fakeServer({}, () => {
      throw new TypeError(SECRET)
    })
    expect((await caught(write(broken.store))).code).toBe('E-CASH-SAVE')
  })

  it('AC-13503.3: 돌아온 줄이 없거나 모양이 틀리면 저장됐다고 하지 않는다', async () => {
    const odd = () => fakeServer({}, () => ({ data: { id: 'x' } })).store
    for (const run of [odd().saveLine(LINE), odd().saveFixed(FIXED), odd().saveRecipe(RECIPE), odd().saveGoal(30), odd().saveCares([CARE])]) expect((await caught(run)).code).toBe('E-CASH-SAVE')
  })

  it('AC-13503.3: 두 번호에 무엇이 · 어떻게 고치나가 있다', () => {
    expect(errorInfo('E-CASH-READ')).toEqual({ what: '수입지출 자료를 불러오지 못했어요', fix: '인터넷을 확인하고 [다시 불러오기]를 눌러 주세요.' })
    expect(errorInfo('E-CASH-SAVE')).toEqual({ what: '수입지출을 저장하지 못했어요', fix: '인터넷을 확인하고 다시 눌러 주세요. 적은 내용은 그대로 있어요.' })
    expect(isErrorCode('E-CASH-READ') && isErrorCode('E-CASH-SAVE')).toBe(true)
  })
})

// ── 저장 ──────────────────────────────────────────────────────

const LINE: CashLineInput = { day: '2026-11-05', kind: 'out', item: '월세', memo: '11월분', amount: 3_000_000 }
const FIXED: CashFixedInput = { name: '월세', payDay: 31, memo: '1층', until: null, steps: [{ from: '2026-01', amount: 3_000_000 }] }
const SKIP: CashSkip = { month: '2026-11', key: 'inv:r1:office' }
const USES: CashUse[] = [
  { src: 'inv', itemId: 'i1', qty: 0.5 },
  { src: 'own', name: '가짜 바늘', price: 100, qty: 2 },
]
const RECIPE: CashRecipe = { groupId: 'g1', uses: USES }
const CARE: CashCare = { id: 'g1', name: '초음파 유도 주사', codes: ['SONO1', 'LA358'], pay: 70_000, hidden: false }
const FOLLOW: CashCare = { id: 'g2', name: null, codes: null, pay: null, hidden: true }
/** 화면 모양에 딸려 온 다른 칸(보내면 안 된다) */
const EXTRA = { hospital_id: 'h-other', created_at: 'x', updated_at: 'x', id: 'sneaky' }

describe('AC-13503.1 · AC-13503.3 저장 · 지우기가 보내는 것', () => {
  it('AC-13503.1: saveLine은 정해 둔 다섯 칸만 보내고(앞뒤 빈칸은 뗌) 저장된 줄을 준다. id가 있으면 그 줄만 고친다', async () => {
    const { store, calls } = fakeServer()
    const body = { day: '2026-11-05', kind: 'out', item: '월세', memo: '11월분', amount: 3_000_000 }
    expect(await store.saveLine({ ...LINE, ...EXTRA, item: ' 월세 ', memo: ' 11월분 ' } as CashLineInput)).toEqual({ id: 'new-id', ...LINE })
    expect(calls[0]).toMatchObject({ table: 'cashbook_lines', op: 'insert', columns: 'id,day,kind,item,memo,amount', filters: [] })
    expect(calls[0].body).toStrictEqual(body)
    await store.saveLine({ ...LINE, ...EXTRA } as CashLineInput, 'l1')
    expect(calls[1]).toMatchObject({ table: 'cashbook_lines', op: 'update', filters: [['eq', 'id', 'l1']] })
    expect(calls[1].body).toStrictEqual(body)
  })

  it('AC-13503.1: saveFixed는 정해 둔 다섯 칸만 보내고 단계는 달 차례로 새로 만든다. id가 있으면 그 줄만 고친다', async () => {
    const { store, calls } = fakeServer()
    const steps = [{ from: '2026-06', amount: 2, hospital_id: 'x' }, { from: '2026-01', amount: 1 }]
    const body = { name: '월세', pay_day: 31, memo: '', until_month: '2026-12', steps: [{ from: '2026-01', amount: 1 }, { from: '2026-06', amount: 2 }] }
    const saved = { id: 'new-id', name: '월세', payDay: 31, memo: '', until: '2026-12', steps: body.steps }
    expect(await store.saveFixed({ ...FIXED, ...EXTRA, memo: ' ', until: '2026-12', steps } as CashFixedInput)).toEqual(saved)
    expect(calls[0]).toMatchObject({ table: 'cashbook_fixed', op: 'insert', columns: 'id,name,pay_day,memo,until_month,steps' })
    expect(calls[0].body).toStrictEqual(body)
    await store.saveFixed(FIXED, 'f1')
    expect(calls[1]).toMatchObject({ table: 'cashbook_fixed', op: 'update', filters: [['eq', 'id', 'f1']] })
    expect(Object.keys(calls[1].body as Row)).toEqual(Object.keys(body))
  })

  it('AC-13503.1: setSkip은 켜면 있으면 건너뛰는 넣기, 끄면 그 달 그 열쇠 줄만 지운다', async () => {
    const { store, calls } = fakeServer()
    await store.setSkip({ ...SKIP, ...EXTRA } as CashSkip, true)
    expect(calls[0]).toMatchObject({ table: 'cashbook_skips', op: 'upsert', options: { onConflict: 'hospital_id,month,key', ignoreDuplicates: true } })
    expect(calls[0].body).toStrictEqual(SKIP)
    expect(calls[0].columns).toBeUndefined()
    await store.setSkip(SKIP, false)
    expect(calls[1]).toMatchObject({ table: 'cashbook_skips', op: 'delete', filters: [['eq', 'month', SKIP.month], ['eq', 'key', SKIP.key]] })
  })

  it('AC-13503.1: saveRecipe는 묶음과 재료만 보낸다(재료마다 정해 둔 칸만). 빈 재료도 저장한다', async () => {
    const { store, calls } = fakeServer()
    const uses = [{ ...USES[0], name: '물품 이름', price: 9 }, { ...USES[1], name: ' 가짜 바늘 ', itemId: 'x' }] as CashUse[]
    expect(await store.saveRecipe({ ...RECIPE, ...EXTRA, uses } as CashRecipe)).toEqual(RECIPE)
    expect(calls[0]).toMatchObject({ table: 'cashbook_recipes', op: 'upsert', options: { onConflict: 'hospital_id,group_id' }, columns: 'group_id,uses' })
    expect(calls[0].body).toStrictEqual({ group_id: 'g1', uses: USES })
    expect(await store.saveRecipe({ groupId: 'g1', uses: [] })).toEqual({ groupId: 'g1', uses: [] })
  })

  it('AC-13503.1: saveGoal은 목표 칸만 보내고 저장된 목표를 준다', async () => {
    const { store, calls } = fakeServer()
    expect(await store.saveGoal(28)).toBe(28)
    expect(calls[0]).toMatchObject({ table: 'cashbook_settings', op: 'upsert', options: { onConflict: 'hospital_id' }, columns: 'goal' })
    expect(calls[0].body).toStrictEqual({ goal: 28 })
  })

  it('AC-13513.5: saveCares는 여러 줄을 한 번의 요청으로 보내고(줄마다 정해 둔 다섯 칸만, 이름 앞뒤 빈칸은 뗌) 저장된 줄들을 준다', async () => {
    const { store, calls } = fakeServer()
    expect(await store.saveCares([{ ...CARE, ...EXTRA, id: 'g1', name: ' 초음파 유도 주사 ' } as CashCare, FOLLOW])).toEqual([CARE, FOLLOW])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ table: 'cashbook_cares', op: 'upsert', options: { onConflict: 'hospital_id,id' }, columns: 'id,name,codes,pay,hidden' })
    expect(calls[0].body).toStrictEqual([CARE, FOLLOW])
  })

  it('AC-13513.5: saveCares — 일부 줄만 돌아오면 저장됐다고 하지 않는다', async () => {
    const { store } = fakeServer({}, () => ({ data: [CARE] }))
    expect((await caught(store.saveCares([CARE, FOLLOW]))).code).toBe('E-CASH-SAVE')
  })

  it('AC-13513.5: saveCares — 이름이 개인정보 모양이면 보내지 않고 blocked다', async () => {
    const { store, calls } = fakeServer()
    expect(await store.saveCares([FOLLOW, { ...CARE, name: '010-1234-5678' }])).toBe('blocked')
    expect(calls).toEqual([])
  })

  const BAD_CARES: [string, unknown][] = [
    ['목록이 아님', null], ['빈 목록', []], ['id 없음', [{ ...CARE, id: '' }]], ['빈 이름', [{ ...CARE, name: ' ' }]], ['31자 이름', [{ ...CARE, name: '가'.repeat(CASH_NAME_MAX + 1) }]],
    ['빈 처방 코드', [{ ...CARE, codes: ['A1', ''] }]], ['글자가 아닌 처방 코드', [{ ...CARE, codes: [1] }]], ['1,001개 처방', [{ ...CARE, codes: Array.from({ length: CASH_CARE_CODES_MAX + 1 }, (_, i) => `A${i}`) }]],
    ['1건 받는 돈 0', [{ ...CARE, pay: 0 }]], ['소수 1건 받는 돈', [{ ...CARE, pay: 1.5 }]], ['1억 넘는 1건 받는 돈', [{ ...CARE, pay: CASH_PRICE_MAX + 1 }]], ['숨김이 참 · 거짓이 아님', [{ ...CARE, hidden: null }]],
    ['여러 줄 가운데 하나만 틀림', [FOLLOW, { ...CARE, pay: -1 }]],
  ] // prettier-ignore
  it.each(BAD_CARES)('AC-13513.5: saveCares — %s이면 하나도 보내지 않고 E-CASH-SAVE다', async (_what, cares) => {
    const { store, calls } = fakeServer()
    expect((await caught(store.saveCares(cares as CashCare[]))).code).toBe('E-CASH-SAVE')
    expect(calls).toEqual([])
  })

  it('AC-13503.1: 지우기는 그 id 줄만이다. id가 비면 보내지 않고 E-CASH-SAVE다(조건 없는 지우기 · 고치기 없음)', async () => {
    const { store, calls } = fakeServer()
    await store.deleteLine('l1')
    await store.deleteFixed('f1')
    expect(calls.map(({ table, op, filters }) => [table, op, filters])).toEqual([
      ['cashbook_lines', 'delete', [['eq', 'id', 'l1']]],
      ['cashbook_fixed', 'delete', [['eq', 'id', 'f1']]],
    ])
    for (const run of [store.deleteLine(''), store.deleteFixed(''), store.deleteLine(undefined as unknown as string), store.saveLine(LINE, ''), store.saveFixed(FIXED, '')]) {
      expect((await caught(run)).code).toBe('E-CASH-SAVE')
    }
    expect(calls).toHaveLength(2)
  })

  it('AC-13503.1: 진짜 supabase-js로도 요청 모양이 같다(덮어쓰기 열쇠 · 건너뛰기 · 병원 칸 없음)', async () => {
    const sent: { url: URL; init?: RequestInit }[] = []
    const replies = [null, { group_id: 'g1', uses: USES }, { goal: 28 }, [CARE, FOLLOW]]
    const fakeFetch: typeof fetch = async (input, init) => {
      sent.push({ url: new URL(String(input)), init })
      const body = replies[sent.length - 1]
      return new Response(body === null ? null : JSON.stringify(body), { status: 201, headers: { 'Content-Type': 'application/json' } })
    }
    const store = createCashbookStore(createClient('http://localhost:54321', 'fake-anon-key', { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: fakeFetch } }))
    await store.setSkip(SKIP, true)
    await store.saveRecipe(RECIPE)
    await store.saveGoal(28)
    await store.saveCares([CARE, FOLLOW])
    const prefer = sent.map(({ init }) => new Headers(init?.headers).get('Prefer') ?? '')
    expect(sent.map(({ url }) => [url.pathname, url.searchParams.get('on_conflict')])).toEqual([
      ['/rest/v1/cashbook_skips', 'hospital_id,month,key'],
      ['/rest/v1/cashbook_recipes', 'hospital_id,group_id'],
      ['/rest/v1/cashbook_settings', 'hospital_id'],
      ['/rest/v1/cashbook_cares', 'hospital_id,id'],
    ])
    expect(prefer[0]).toContain('resolution=ignore-duplicates')
    for (const text of prefer.slice(1)) expect(text).toContain('resolution=merge-duplicates')
    expect(sent.map(({ init }) => JSON.parse(String(init?.body)))).toEqual([SKIP, { group_id: 'g1', uses: USES }, { goal: 28 }, [CARE, FOLLOW]])
  })

  const BAD_LINES: [string, Row][] = [
    ['금액 0', { amount: 0 }], ['음수 금액', { amount: -1 }], ['소수 금액', { amount: 1.5 }], ['100억 넘는 금액', { amount: CASH_AMOUNT_MAX + 1 }], ['금액 없음', { amount: null }],
    ['빈 항목', { item: ' ' }], ['31자 항목', { item: '가'.repeat(CASH_NAME_MAX + 1) }], ['51자 내용', { memo: '가'.repeat(CASH_MEMO_MAX + 1) }], ['줄바꿈이 든 내용', { memo: '가\n나' }],
    ['없는 날짜', { day: '2026-02-30' }], ['1999년', { day: '1999-12-31' }], ['2101년', { day: '2101-01-01' }], ['모르는 구분', { kind: 'both' }],
  ] // prettier-ignore
  it.each(BAD_LINES)('AC-13503.3: saveLine — %s이면 보내지 않고 E-CASH-SAVE다', async (_what, wrong) => {
    const { store, calls } = fakeServer()
    expect((await caught(store.saveLine({ ...LINE, ...wrong } as CashLineInput))).code).toBe('E-CASH-SAVE')
    expect(calls).toEqual([])
  })

  const BAD_FIXED: [string, Row][] = [
    ['빈 이름', { name: '' }], ['31자 이름', { name: '가'.repeat(CASH_NAME_MAX + 1) }], ['51자 메모', { memo: '가'.repeat(CASH_MEMO_MAX + 1) }],
    ['나가는 날 0', { payDay: 0 }], ['나가는 날 32', { payDay: 32 }], ['틀린 끝 달', { until: '2026-13' }], ['단계 없음', { steps: [] }], ['단계 금액 0', { steps: [{ from: '2026-01', amount: 0 }] }],
    ['틀린 단계 달', { steps: [{ from: '2026-1', amount: 1 }] }], ['같은 달 단계 둘', { steps: [{ from: '2026-01', amount: 1 }, { from: '2026-01', amount: 2 }] }],
    ['121단계', { steps: Array.from({ length: CASH_STEPS_MAX + 1 }, (_, i) => ({ from: `${2000 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`, amount: 1 })) }],
  ] // prettier-ignore
  it.each(BAD_FIXED)('AC-13503.3: saveFixed — %s이면 보내지 않고 E-CASH-SAVE다', async (_what, wrong) => {
    const { store, calls } = fakeServer()
    expect((await caught(store.saveFixed({ ...FIXED, ...wrong } as CashFixedInput))).code).toBe('E-CASH-SAVE')
    expect(calls).toEqual([])
  })

  const own = (over: Row = {}) => ({ src: 'own', name: '가짜 바늘', price: 100, qty: 1, ...over })
  const BAD_USES: [string, unknown][] = [
    ['목록이 아님', null], ['모르는 종류', [{ ...own(), src: 'x' }]], ['물품 없음', [{ src: 'inv', itemId: '', qty: 1 }]], ['빈 이름', [own({ name: ' ' })]],
    ['41자 이름', [own({ name: '가'.repeat(CASH_OWN_NAME_MAX + 1) })]], ['음수 단가', [own({ price: -1 })]], ['1억 넘는 단가', [own({ price: CASH_PRICE_MAX + 1 })]], ['소수 단가', [own({ price: 1.5 })]],
    ['쓰는 수 0', [own({ qty: 0 })]], ['쓰는 수 99 넘음', [own({ qty: 99.01 })]], ['쓰는 수 소수 셋째 자리', [own({ qty: 0.125 })]], ['재료 51개', Array.from({ length: CASH_USES_MAX + 1 }, () => own())],
  ] // prettier-ignore
  it.each(BAD_USES)('AC-13503.3: saveRecipe — %s이면 보내지 않고 E-CASH-SAVE다', async (_what, uses) => {
    const { store, calls } = fakeServer()
    expect((await caught(store.saveRecipe({ groupId: 'g1', uses: uses as CashUse[] }))).code).toBe('E-CASH-SAVE')
    expect(calls).toEqual([])
  })

  it('AC-13503.3: 묶음 id가 비거나, 뺀 줄의 달 · 열쇠가 틀리거나, 목표가 1~99 정수가 아니면 보내지 않고 E-CASH-SAVE다', async () => {
    const { store, calls } = fakeServer()
    const runs = [
      store.saveRecipe({ groupId: '', uses: [] }),
      ...[{ ...SKIP, month: '2026-11-01' }, { ...SKIP, key: '' }, { ...SKIP, key: 'x'.repeat(81) }].flatMap((skip) => [store.setSkip(skip, true), store.setSkip(skip, false)]),
      ...[0, 100, 30.5, Number.NaN].map((goal) => store.saveGoal(goal)),
    ]
    for (const run of runs) expect((await caught(run)).code).toBe('E-CASH-SAVE')
    expect(calls).toEqual([])
  })

  it('AC-13503.3: 한도 끝 값은 보낸다(코드포인트로 셈 — 그림 글자도 한 글자)', async () => {
    const { store, calls } = fakeServer()
    await store.saveLine({ ...LINE, item: '😀'.repeat(CASH_NAME_MAX), memo: '가'.repeat(CASH_MEMO_MAX), amount: CASH_AMOUNT_MAX, day: '2100-12-31' })
    await store.saveRecipe({ groupId: 'g1', uses: [0.01, 0.07, 1.1, 8.29, 99].map((qty) => ({ src: 'own', name: '가'.repeat(CASH_OWN_NAME_MAX), price: CASH_PRICE_MAX, qty })) })
    await store.saveGoal(1)
    await store.saveGoal(99)
    expect(calls).toHaveLength(4)
  })
})

describe('AC-13503.4 개인정보 모양이면 보내지 않는다', () => {
  it.each(['010-0000-1234', '930101-1234567', 'fake@fake.test', '홍길동 ０１０-００００-１２３４'])("AC-13503.4: 항목 · 내용 · 이름 · 메모 · 재료 이름이 %s 모양이면 'blocked'다", async (text) => {
    const { store, calls } = fakeServer()
    expect(await store.saveLine({ ...LINE, memo: text })).toBe('blocked')
    expect(await store.saveLine({ ...LINE, item: text }, 'l1')).toBe('blocked')
    expect(await store.saveFixed({ ...FIXED, name: text })).toBe('blocked')
    expect(await store.saveFixed({ ...FIXED, memo: text }, 'f1')).toBe('blocked')
    expect(await store.saveRecipe({ groupId: 'g1', uses: [USES[0], { src: 'own', name: text, price: 1, qty: 1 }] })).toBe('blocked')
    expect(calls).toEqual([])
  })
})

describe('AC-13503.5 모양이 틀린 저장 값', () => {
  const load = (tables: Record<string, readonly unknown[]>) => fakeServer(tables).store.load('2026-11', '2026-11')

  it('AC-13503.5: 틀린 단계만 버리고 달 차례로 준다. 맞는 단계가 하나도 없는 항목은 버린다', async () => {
    const row = (id: string, steps: unknown) => ({ id, name: '월세', pay_day: 5, memo: '', until_month: null, steps })
    const good = { from: '2026-03', amount: 30 }
    const { fixed } = await load({
      cashbook_fixed: [
        row('f1', [good, null, '2026-01', { from: '2026-1', amount: 1 }, { from: '2026-02', amount: '2' }, { from: '2026-02', amount: 0 }, { from: '2026-02', amount: 2.5 }, { from: '2026-01', amount: 10, memo: 'x' }]),
        row('f2', [{ from: '2026-13', amount: 1 }]),
        row('f3', { from: '2026-01', amount: 1 }),
      ],
    })
    expect(fixed).toEqual([{ id: 'f1', name: '월세', payDay: 5, memo: '', until: null, steps: [{ from: '2026-01', amount: 10 }, good] }])
  })

  it("AC-13503.5: 틀린 재료만 버린다. 적은 재료가 모두 틀렸으면 '재료 없음(0%)'으로 보이지 않게 줄을 버린다", async () => {
    const { recipes } = await load({
      cashbook_recipes: [
        { group_id: 'g1', uses: [USES[0], null, { src: 'inv', qty: 1 }, { src: 'own', name: '', price: 1, qty: 1 }, { src: 'own', name: '바늘', price: null, qty: 1 }, { src: 'inv', itemId: 'i1', qty: '1' }, { ...USES[1], itemId: 'x' }] },
        { group_id: 'g2', uses: [{ src: '?' }] },
        { group_id: 'g3', uses: 'x' },
        { group_id: 'g4', uses: [] },
        { group_id: null, uses: [] },
      ],
    })
    expect(recipes).toEqual([
      { groupId: 'g1', uses: USES },
      { groupId: 'g4', uses: [] },
    ])
  })

  it('AC-13513.5: 틀린 치료 줄은 그 줄만 버린다(없는 것처럼 통계 묶음을 따라간다)', async () => {
    const good = [CARE, { ...CARE, id: 'c2', codes: [] }, FOLLOW]
    const bad = [{ id: '' }, { name: '' }, { name: 3 }, { codes: 'SONO1' }, { codes: ['A', null] }, { pay: 0 }, { pay: '5' }, { hidden: null }].map((wrong, i) => ({ ...CARE, id: `bad${i}`, ...wrong }))
    const { store } = fakeServer({ cashbook_cares: [...good, ...bad, null] })
    expect((await store.load('2026-11', '2026-11')).cares).toEqual(good)
  })

  it('AC-13503.5: 줄 칸이 틀린 직접 적은 줄 · 달마다 항목 · 뺀 줄 · 지출은 그 줄만 버리고, 틀린 목표는 30이다', async () => {
    const data = await load({
      cashbook_lines: [line('l1', '2026-11-01'), line('l2', '2026-11-01', { amount: Number.MAX_SAFE_INTEGER + 1 }), line('l3', '2026-11-01', { amount: '5' }), line('l4', '2026-11-01', { kind: 'x' }), line('', '2026-11-01')],
      cashbook_fixed: [{ id: 'f1', name: '월세', pay_day: 40, memo: '', until_month: null, steps: [{ from: '2026-01', amount: 1 }] }],
      cashbook_skips: [{ month: '2026-11', key: 'pay:2026-11' }, { month: '2026-11', key: null }],
      sunap_spends: [spend('s1', '2026-11-01'), spend('s2', '2026-11-01', { kind: 'x' }), spend('s3', '2026-11-01', { amount: null })],
      cashbook_settings: [{ goal: 0 }],
    })
    expect(data.lines.map((row) => row.id)).toEqual(['l1'])
    expect(data.fixed).toEqual([])
    expect(data.skips).toEqual([{ month: '2026-11', key: 'pay:2026-11' }])
    expect(data.spends.map((row) => row.id)).toEqual(['s1'])
    expect(data.goal).toBe(CASH_GOAL_DEFAULT)
  })
})
