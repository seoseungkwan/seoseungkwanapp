import { describe, expect, it } from 'vitest'
import type { CareKind, IncentiveEntry } from '@/types/staff'
import { createStaffStore, StaffStoreError, type StaffClient } from './staff'

// 인센티브 치료 항목 저장(spec incentive-items REQ-13803, design.md 3절). 가짜 Supabase — 부른 차례와 값만 본다. 사람 · 금액은 지어낸 것이다

const M1 = '00000000-0000-4000-8000-00000000000a'
const M2 = '00000000-0000-4000-8000-00000000000b'
const KINDS: CareKind[] = [{ id: 'k1', name: '충격파', staff: [M1], items: [{ id: 'i1', name: '2000타', price: 50_000, rates: { [M1]: 10, [M2]: 7.25 } }] }]
const priced = (over: Partial<IncentiveEntry> = {}): IncentiveEntry => ({
  ruleId: null,
  name: '2000타',
  method: 'priced',
  unitAmount: 50_000,
  percent: 10,
  count: null,
  sales: null,
  itemId: 'i1',
  group: '충격파',
  ...over,
})
const FIXED: IncentiveEntry = { ruleId: 'r1', name: '고정 수당', method: 'fixed', unitAmount: 100_000, percent: null, count: null, sales: null }
const lineRow = (id: string, month: string, staffId: string | null, incentives: unknown[]) => ({
  id,
  month,
  staff_id: staffId,
  amounts: { base: 100 },
  incentives,
  adjust: 0,
  adjust_reason: null,
  adjust_memo: null,
})

type Step = [string, ...unknown[]]
type Reply = { data?: unknown; error?: unknown }
/** 보낸 것마다 한 묶음. answer가 그 묶음을 보고 답한다 */
function fake(answer: (steps: Step[]) => Reply) {
  const sent: Step[][] = []
  const client = {
    from: (table: string) => {
      const steps: Step[] = [['from', table]]
      sent.push(steps)
      const query: Record<string, unknown> = {}
      for (const name of ['select', 'insert', 'update', 'upsert', 'delete', 'eq', 'in', 'gte', 'lte', 'neq', 'order', 'range', 'single', 'maybeSingle']) {
        query[name] = (...args: unknown[]) => {
          steps.push([name, ...args])
          return query
        }
      }
      query.then = (resolve: (value: Reply) => unknown) => Promise.resolve({ data: null, error: null, ...answer(steps) }).then(resolve)
      return query
    },
  }
  return { store: createStaffStore(client as unknown as StaffClient), sent }
}
const has = (steps: Step[], name: string) => steps.some((step) => step[0] === name)
const argOf = (steps: Step[], name: string) => steps.find((step) => step[0] === name)?.[1]
const failsWith = async (run: Promise<unknown>) => {
  const error = await run.then(() => null, (reason: unknown) => reason)
  expect(error).toBeInstanceOf(StaffStoreError)
  expect((error as StaffStoreError).code).toBe('E-STAFF-SAVE-FAILED')
}

describe('AC-13803.1: 항목 표 읽기', () => {
  it('AC-13803.1: 정해 둔 칸만 담은 새 객체로 준다', async () => {
    const row = { care_items: [{ ...KINDS[0], extra: 1, items: [{ ...KINDS[0]!.items[0], memo: 'x' }] }] }
    const { store, sent } = fake(() => ({ data: row }))
    await expect(store.listCare()).resolves.toEqual(KINDS)
    expect(sent).toEqual([[['from', 'staff_settings'], ['select', 'care_items'], ['maybeSingle']]])
  })
  it.each<[string, unknown]>([
    ['설정 줄 없음', null],
    ['빈 목록', { care_items: [] }],
    ['배열 아님', { care_items: {} }],
    ['이름 없는 종류', { care_items: [{ ...KINDS[0], name: '' }] }],
    ['가격이 글자', { care_items: [{ ...KINDS[0], items: [{ ...KINDS[0]!.items[0], price: '50000' }] }] }],
    ['%가 글자', { care_items: [{ ...KINDS[0], items: [{ ...KINDS[0]!.items[0], rates: { [M1]: '10' } }] }] }],
    ['사람 목록 아님', { care_items: [{ ...KINDS[0], staff: 'a' }] }],
  ])('AC-13803.1: %s이면 빈 목록이다', async (_, data) => {
    await expect(fake(() => ({ data })).store.listCare()).resolves.toEqual([])
  })
  it('AC-13803.1: 읽기가 실패하면 E-STAFF-READ-FAILED다', async () => {
    const error = await fake(() => ({ error: { code: 'x' } })).store.listCare().then(() => null, (reason: unknown) => reason)
    expect((error as StaffStoreError).code).toBe('E-STAFF-READ-FAILED')
  })
})

describe('AC-13803.2: 항목 표 저장', () => {
  it('AC-13803.2: care_items만 보내고, 보는 달부터의 줄 가운데 앞 표와 같던 줄만 새 표로 고친다(건수 그대로 · 지워진 직원 줄과 이미 다르던 줄은 그대로)', async () => {
    const lines = [
      lineRow('l0', '2026-10', M1, [priced({ unitAmount: 40_000, count: 5 })]), // DB가 잘못 주더라도 앞 달은 건드리지 않는다
      lineRow('l1', '2026-11', M1, [priced({ unitAmount: 40_000, count: 24 }), FIXED]),
      lineRow('l2', '2026-11', M2, [priced({ unitAmount: 40_000, count: 3 }), FIXED]), // 하는 사람에서 빠짐
      lineRow('l3', '2026-12', null, [priced({ unitAmount: 40_000, count: 7 })]),
      lineRow('l4', '2026-12', M1, [priced()]),
      lineRow('l5', '2026-12', 'other', [FIXED]),
      lineRow('l6', '2026-11', M1, [priced({ unitAmount: 30_000, count: 9 }), priced({ itemId: 'gone', name: '4000타', count: 2 })]), // 이미 다르던 줄
    ]
    const before: CareKind[][] = [[{ ...KINDS[0]!, staff: [M1, M2], items: [{ ...KINDS[0]!.items[0]!, price: 40_000, rates: { [M1]: 10, [M2]: 10 } }] }], KINDS]
    const { store, sent } = fake((steps) => (has(steps, 'gte') ? { data: lines } : {}))
    await expect(store.saveCare(KINDS, '2026-11', before)).resolves.toEqual(KINDS)
    expect(sent[0]).toEqual([['from', 'staff_settings'], ['upsert', { care_items: KINDS }, { onConflict: 'hospital_id' }]])
    expect(sent[1]).toContainEqual(['gte', 'month', '2026-11'])
    const updates = sent.slice(2).map((steps) => [steps.find((step) => step[0] === 'eq')?.[2], argOf(steps, 'update')])
    expect(updates).toEqual([
      ['l1', { incentives: [priced({ count: 24 }), FIXED] }],
      ['l2', { incentives: [FIXED] }],
    ])
  })
  it('AC-13803.2: 빈 표도 저장된다(치료 줄이 빠진다)', async () => {
    const { store, sent } = fake((steps) => (has(steps, 'gte') ? { data: [lineRow('l1', '2026-11', M1, [priced({ count: 2 })])] } : {}))
    await expect(store.saveCare([], '2026-11', [KINDS])).resolves.toEqual([])
    expect(argOf(sent[2]!, 'update')).toEqual({ incentives: [] })
  })
})

describe('AC-13803.3: 틀린 표는 보내지 않는다', () => {
  it('AC-13803.3: 검사에 걸리는 표 · 틀린 달이면 아무것도 보내지 않고 E-STAFF-SAVE-FAILED다', async () => {
    const { store, sent } = fake(() => ({}))
    await failsWith(store.saveCare([{ ...KINDS[0]!, name: '' }], '2026-11', []))
    await failsWith(store.saveCare([KINDS[0]!, KINDS[0]!], '2026-11', []))
    await failsWith(store.saveCare(KINDS, '2026-1', []))
    expect(sent).toEqual([])
  })
  it('AC-13803.3: 표 저장이 실패하면 급여 줄을 건드리지 않는다', async () => {
    const { store, sent } = fake(() => ({ error: { code: '23514' } }))
    await failsWith(store.saveCare(KINDS, '2026-11', [KINDS]))
    expect(sent).toHaveLength(1)
  })
})

describe('AC-13803.4: 치료 줄이 든 급여 줄', () => {
  const line = (incentives: IncentiveEntry[]) => ({ id: 'l1', month: '2026-11', staffId: M1, amounts: { base: 100 }, incentives, adjust: 0, adjustReason: null, adjustMemo: null })
  it('AC-13803.4: 저장하고 읽으면 종류 · 항목 id · 가격 · % · 건수가 그대로이고 안 적은 %도 된다', async () => {
    const entries = [priced({ count: 24 }), priced({ itemId: 'i2', name: '서비스', percent: null }), FIXED]
    const { store, sent } = fake(() => ({ data: lineRow('l1', '2026-11', M1, entries) }))
    await expect(store.savePayLine(line(entries))).resolves.toEqual(line(entries))
    expect((argOf(sent[0]!, 'update') as { incentives: unknown }).incentives).toEqual(entries)
    const read = fake(() => ({ data: [lineRow('l1', '2026-11', M1, entries)] }))
    await expect(read.store.listPayLines('2026-11', '2026-11')).resolves.toEqual([line(entries)])
  })
  it('AC-13803.4: 종류 이름 · 항목 id · 가격이 빠지거나 규칙 id가 붙은 치료 줄은 틀린 값이다. 다른 방식 줄에는 두 칸을 붙이지 않는다', async () => {
    for (const bad of [{ itemId: undefined }, { group: undefined }, { group: '' }, { unitAmount: null }, { ruleId: 'r1' }, { sales: 5 }]) {
      const { store, sent } = fake(() => ({}))
      await failsWith(store.savePayLine(line([priced(bad)])))
      expect(sent).toEqual([])
    }
    const { store, sent } = fake(() => ({ data: lineRow('l1', '2026-11', M1, [FIXED]) }))
    await store.savePayLine(line([{ ...FIXED, itemId: 'i1', group: '충격파' }]))
    expect((argOf(sent[0]!, 'update') as { incentives: unknown }).incentives).toStrictEqual([FIXED])
  })
  it("AC-13803.4: 인센티브 규칙에는 '가격의 %' 방식을 저장할 수 없다", async () => {
    const { store, sent } = fake(() => ({}))
    await failsWith(store.saveRules(M1, [{ id: null, name: '2000타', method: 'priced' as never, unitAmount: 50_000, percent: null, sort: 0 }], '2026-11'))
    expect(sent).toEqual([])
  })
  it('AC-13802.3: 규칙을 고쳐도 급여 줄의 치료 줄은 남는다', async () => {
    const { store, sent } = fake((steps) => {
      if (has(steps, 'gte')) return { data: [lineRow('l1', '2026-11', M1, [priced({ count: 24 }), FIXED])] }
      return { data: [] } // 규칙을 모두 뺐다
    })
    await store.saveRules(M1, [], '2026-11')
    expect(argOf(sent.at(-1)!, 'update')).toEqual({ incentives: [priced({ count: 24 })] })
  })
})
