import { describe, expect, it } from 'vitest'
import type { CashCare, CashCode, CashGroup, CashItem, CashRecipe } from '@/types/cashbook'
import { careRows, caresOf, careTotals, cleanQty, editCare, hideCare, oneCost, useCost, type CareInput } from './care'
import { SAMPLE_TODAY, sampleCodes, sampleData } from './fixture'
import { monthSum } from './month'

// 치료별 재료비 셈 (spec cashbook REQ-13507 · AC-13511.3 쓰는 수, design.md 5절)

const group = (id: string, codes: string[], sortOrder: number): CashGroup => ({ id, name: `${id} 치료`, codes, sortOrder })
const code = (name: string, count: number, amount: number | null): CashCode => ({ code: name, count, amount })
const items: CashItem[] = [
  { id: 'hyal', name: '관절 주사약', unit: '개', price: 18_250, hidden: false },
  { id: 'anes', name: '국소마취제', unit: '개', price: 1_199, hidden: true },
  { id: 'gauze', name: '거즈', unit: '장', price: null, hidden: false },
]
const input = (groups: CashGroup[], recipes: CashRecipe[] = [], goal = 30): CareInput => ({ groups, cares: [], recipes, items, goal })
const own = (price: number, qty = 1) => ({ src: 'own' as const, name: '직접 적은 재료', price, qty })
const inv = (itemId: string, qty = 1) => ({ src: 'inv' as const, itemId, qty })

describe('건수와 받은 돈', () => {
  it('AC-13507.1: 한 코드는 앞 묶음에서만 세고 대소문자를 가리지 않으며 0건 묶음은 빠진다', () => {
    const groups = [group('b', ['X1', 'y1'], 2), group('a', ['x1', 'Z1'], 1), group('c', ['NONE'], 3)]
    const codes = [code('X1', 3, 300), code('Y1', 2, 100), code('z1', 1, 50), code('_REST', 9, 900), code('W', 5, 5)]
    expect(careRows(codes, input(groups)).map((r) => [r.groupId, r.name, r.count, r.amount, r.amountMissing])).toEqual([
      ['a', 'a 치료', 4, 350, false],
      ['b', 'b 치료', 2, 100, false],
    ])
  })

  it('AC-13507.1: 금액을 모르는 코드가 있으면 표시하고 비율을 셈하지 않는다', () => {
    const rows = careRows([code('A', 2, 100_000), code('B', 1, null)], input([group('g', ['A', 'B'], 1)], [{ groupId: 'g', uses: [inv('hyal')] }]))
    expect(rows[0]).toMatchObject({ count: 3, amount: 100_000, amountMissing: true, one: 18_250, cost: 54_750, ratio: null, over: false, rest: null })
  })
})

describe('재료값', () => {
  it('AC-13507.2: 재고는 지금 단가, 직접 적은 것은 적은 단가 × 쓰는 수이고 재료마다 원 미만을 버린다', () => {
    expect(useCost(inv('hyal', 2), items)).toBe(36_500)
    expect(useCost(inv('anes', 0.5), items)).toBe(599) // 599.5
    expect(useCost(own(1_333, 0.33), items)).toBe(439) // 439.89
    expect(oneCost([inv('anes', 0.5), own(1_333, 0.33)], items)).toEqual({ one: 1_038, priceMissing: false })
  })

  it('AC-13507.2: 소수 쓰는 수도 부동소수 오차 없이 셈한다', () => {
    expect(useCost(own(100, 1.15), items)).toBe(115) // 100 × 1.15 = 114.99999999999999
    expect(useCost(own(100, 0.29), items)).toBe(29) // 28.999999999999996
    expect(useCost(own(1_000_000, 8.2), items)).toBe(8_200_000)
    expect(useCost(own(100_000_000, 99), items)).toBe(9_900_000_000)
    expect(useCost(own(3, 0.01), items)).toBe(0)
  })

  it('AC-13507.2: 재료비 · 비율 · 재료 빼고 남는 돈 · 목표 넘음', () => {
    const groups = [group('low', ['A'], 1), group('high', ['B'], 2), group('edge', ['C'], 3)]
    const recipes: CashRecipe[] = [
      { groupId: 'low', uses: [own(1_000)] },
      { groupId: 'high', uses: [own(4_199)] },
      { groupId: 'edge', uses: [own(3_000)] },
    ]
    const codes = [code('A', 10, 100_000), code('B', 10, 100_000), code('C', 10, 100_000)]
    expect(careRows(codes, input(groups, recipes)).map((r) => [r.groupId, r.one, r.cost, r.ratio, r.over, r.rest])).toEqual([
      ['high', 4_199, 41_990, 419, true, 58_010],
      ['edge', 3_000, 30_000, 300, false, 70_000], // 목표와 같으면 넘은 것이 아니다
      ['low', 1_000, 10_000, 100, false, 90_000],
    ])
    expect(careRows([codes[0]], input(groups, recipes, 9))[0].over).toBe(true)
  })

  it('AC-13507.2: 받은 돈이 0원이면 비율은 모름이다', () => {
    const rows = careRows([code('A', 2, 0)], input([group('g', ['A'], 1)], [{ groupId: 'g', uses: [own(100)] }]))
    expect(rows[0]).toMatchObject({ cost: 200, ratio: null, over: false, rest: null }) // 0원 표시 처방이라 손해 본 것이 아니다(AC-13513.3)
  })

  it('AC-13507.3: 재료를 안 적은 묶음은 비율이 모름이고 맨 뒤, 빈 채로 저장했으면 0%다', () => {
    const groups = [group('none', ['A'], 1), group('empty', ['B'], 2), group('some', ['C'], 3)]
    const recipes: CashRecipe[] = [
      { groupId: 'empty', uses: [] },
      { groupId: 'some', uses: [own(100)] },
    ]
    const rows = careRows([code('A', 1, 1_000), code('B', 1, 1_000), code('C', 1, 1_000)], input(groups, recipes))
    expect(rows.map((r) => r.groupId)).toEqual(['some', 'empty', 'none'])
    expect(rows[1]).toMatchObject({ uses: [], one: 0, cost: 0, ratio: 0, over: false, rest: 1_000, priceMissing: false })
    expect(rows[2]).toMatchObject({ uses: null, one: null, cost: null, ratio: null, over: false, rest: null, priceMissing: false })
  })

  it('AC-13507.3: 비율을 모르는 줄끼리도 재료를 적은 묶음이 안 적은 묶음보다 앞이다', () => {
    const groups = [group('none', ['A'], 1), group('unknown', ['B'], 2)]
    const rows = careRows([code('A', 1, 1_000), code('B', 1, null)], input(groups, [{ groupId: 'unknown', uses: [own(100)] }]))
    expect(rows.map((r) => r.groupId)).toEqual(['unknown', 'none'])
  })

  it('AC-13507.4: 단가가 없는 재고 물품이 있으면 아는 것만 더하고 표시한다', () => {
    const uses = [inv('hyal'), inv('gauze', 2), inv('gone')]
    expect(useCost(uses[1], items)).toBeNull()
    expect(useCost(uses[2], items)).toBeNull() // 재고에서 없어진 물품
    expect(oneCost(uses, items)).toEqual({ one: 18_250, priceMissing: true })
    const rows = careRows([code('A', 2, 100_000)], input([group('g', ['A'], 1)], [{ groupId: 'g', uses }]))
    expect(rows[0]).toMatchObject({ one: 18_250, priceMissing: true, cost: 36_500, ratio: 365 })
  })

  it('AC-13507.4: 아는 단가가 하나도 없으면 0원이 아니라 모름이다', () => {
    expect(oneCost([inv('gauze')], items)).toEqual({ one: null, priceMissing: true })
    const rows = careRows([code('A', 2, 100_000)], input([group('g', ['A'], 1)], [{ groupId: 'g', uses: [inv('gauze')] }]))
    expect(rows[0]).toMatchObject({ one: null, priceMissing: true, cost: null, ratio: null, over: false, rest: null })
    expect(rows[0].uses).toHaveLength(1)
  })
})

// ── 치료 줄 추가 · 고치기 · 지우기(REQ-13513) ──────────────────

const GROUPS = [group('block', ['LA1', 'LA2'], 2), group('sono', ['SONO1', 'la2'], 1), group('pt', ['MM1'], 3)]
const care = (id: string, over: Partial<CashCare> = {}): CashCare => ({ id, name: null, codes: null, pay: null, hidden: false, ...over })
const listOf = (cares: CashCare[], groups = GROUPS) => caresOf({ groups, cares }).list.map((c) => [c.id, c.name, c.codes, c.pay])
/** 저장한 뒤의 치료 줄들(훅이 하는 일) */
const after = (cares: readonly CashCare[], saved: readonly CashCare[]) => [...cares.map((c) => saved.find((s) => s.id === c.id) ?? c), ...saved.filter((s) => !cares.some((c) => c.id === s.id))]
const BEFORE = [
  ['sono', 'sono 치료', ['SONO1', 'la2'], null],
  ['block', 'block 치료', ['LA1'], null],
  ['pt', 'pt 치료', ['MM1'], null],
]

describe('치료 목록(caresOf)', () => {
  it('AC-13513.2: 바꾼 것이 없으면 통계 묶음 차례 그대로이고, 겹친 처방은 앞 묶음에만 든다(대소문자 안 가림)', () => {
    expect(listOf([])).toEqual(BEFORE)
    expect(caresOf({ groups: GROUPS, cares: [] }).gone).toEqual([])
  })

  it('AC-13513.2: 고친 이름 · 처방 · 돈만 여기 것을 쓰고 나머지는 통계 묶음을 따라간다', () => {
    const cares = [care('sono', { pay: 70_000 }), care('pt', { name: '물리치료' })]
    expect(listOf(cares)).toEqual([['sono', 'sono 치료', ['SONO1', 'la2'], 70_000], BEFORE[1], ['pt', '물리치료', ['MM1'], null]])
    const moved = [group('sono', ['SONO1', 'SONO9'], 1), { ...group('pt', ['MM1', 'MM2'], 3), name: '새 이름' }]
    expect(listOf(cares, moved)).toEqual([['sono', 'sono 치료', ['SONO1', 'SONO9'], 70_000], ['pt', '물리치료', ['MM1', 'MM2'], null]])
  })

  it('AC-13513.2: 여기서 추가한 치료는 뒤에 붙고, 직접 고른 처방이 통계 묶음보다 먼저다', () => {
    expect(listOf([care('new', { name: '냉각치료', codes: ['CRY1', 'sono1', 'CRY1'] })])).toEqual([['sono', 'sono 치료', ['la2'], null], BEFORE[1], BEFORE[2], ['new', '냉각치료', ['CRY1', 'sono1'], null]])
  })

  it('AC-13513.2: 지운 치료는 빠지고 그 처방은 그다음 묶음으로 간다. 묶음이 사라져 이름이나 처방을 알 수 없는 줄은 어디에도 없다', () => {
    const cares = [care('sono', { hidden: true }), care('gone', { pay: 5 }), care('gone2', { name: '옛 묶음', hidden: true }), care('new', { name: '냉각', codes: ['CRY1'], hidden: true })]
    expect(listOf(cares)).toEqual([['block', 'block 치료', ['LA1', 'LA2'], null], BEFORE[2]])
    expect(caresOf({ groups: GROUPS, cares }).gone.map((c) => c.id)).toEqual(['sono', 'new'])
  })
})

describe('고치기 · 지우기가 저장할 줄(editCare · hideCare)', () => {
  it('AC-13513.4: 1건 받는 돈만 고치면 이름 · 처방은 적어 두지 않는다(통계 묶음을 계속 따라간다)', () => {
    expect(editCare({ groups: GROUPS, cares: [] }, { id: 'sono', name: 'sono 치료', codes: ['SONO1', 'la2'], pay: 70_000 })).toEqual([care('sono', { pay: 70_000 })])
    expect(editCare({ groups: GROUPS, cares: [] }, { id: 'block', name: 'block 치료', codes: ['LA1'], pay: null })).toEqual([care('block')]) // LA2는 앞 묶음 것이라 세지 않던 그대로다
  })

  it('AC-13513.4: 이름 · 처방을 바꾸면 적어 두고, 통계 묶음에서 옮겨 온 처방은 그 묶음에서 저절로 빠진다. 다시 빼면 돌아간다', () => {
    const first = editCare({ groups: GROUPS, cares: [] }, { id: 'pt', name: '물리치료', codes: ['MM1', 'LA1'], pay: null })
    expect(first).toEqual([care('pt', { name: '물리치료', codes: ['MM1', 'LA1'] })])
    expect(listOf(first)).toEqual([BEFORE[0], ['block', 'block 치료', [], null], ['pt', '물리치료', ['MM1', 'LA1'], null]])
    const second = editCare({ groups: GROUPS, cares: first }, { id: 'pt', name: 'pt 치료', codes: ['MM1'], pay: null })
    expect(second).toEqual([care('pt')])
    expect(listOf(after(first, second))).toEqual(BEFORE)
  })

  it('AC-13513.4: 겹친 처방을 뒤 묶음으로 옮겨 넣으면 묶음의 처방과 글자가 같아도 적어 둔다(안 적으면 앞 묶음으로 돌아간다)', () => {
    const saved = editCare({ groups: GROUPS, cares: [] }, { id: 'block', name: 'block 치료', codes: ['LA1', 'LA2'], pay: null })
    expect(saved).toEqual([care('block', { codes: ['LA1', 'LA2'] })])
    expect(listOf(saved)[0]).toEqual(['sono', 'sono 치료', ['SONO1'], null])
  })

  it('AC-13513.4: 옮겨 온 처방을 직접 고른 처방으로 갖고 있던 치료 줄도 함께 나온다(지운 줄도)', () => {
    const cares = [care('a', { name: 'A', codes: ['X1', 'X2'], pay: 9 }), care('b', { name: 'B', codes: ['x3'], hidden: true }), care('c', { name: 'C', codes: ['X4'] })]
    const saved = editCare({ groups: [], cares }, { id: 'new', name: 'D', codes: ['x1', 'X3'], pay: null })
    expect(saved).toEqual([care('new', { name: 'D', codes: ['x1', 'X3'] }), care('a', { name: 'A', codes: ['X2'], pay: 9 }), care('b', { name: 'B', codes: [], hidden: true })])
    expect(listOf(after(cares, saved), [])).toEqual([['a', 'A', ['X2'], 9], ['c', 'C', ['X4'], null], ['new', 'D', ['x1', 'X3'], null]])
  })

  it('AC-13513.4: 옮겨 간 처방을 원래 치료에서 되찾아 와도 두 치료 모두 다시 통계 묶음을 따라간다(나중에 묶음에 더한 처방도 세어진다)', () => {
    const groups = [group('a', ['A'], 1), group('b', ['B'], 2)]
    const moved = editCare({ groups, cares: [] }, { id: 'b', name: 'b 치료', codes: ['B', 'A'], pay: 9 })
    const back = editCare({ groups, cares: moved }, { id: 'a', name: 'a 치료', codes: ['A'], pay: null })
    expect(back).toEqual([care('a'), care('b', { pay: 9 })])
    expect(listOf(after(moved, back), [groups[0], group('b', ['B', 'C'], 2)])).toEqual([['a', 'a 치료', ['A'], null], ['b', 'b 치료', ['B', 'C'], 9]])
  })

  it('AC-13513.8: 처방을 옮기지 않고 돈이나 이름만 고치면 지운 치료의 처방은 그대로다(다시 넣으면 처방까지 돌아온다)', () => {
    const gone = care('x', { name: 'X', codes: ['LA1'], hidden: true })
    const saved = editCare({ groups: GROUPS, cares: [gone] }, { id: 'block', name: 'block 치료', codes: ['LA1'], pay: 500 })
    expect(saved).toEqual([care('block', { pay: 500 })])
    expect(listOf([{ ...gone, hidden: false }, ...saved])).toEqual([BEFORE[0], ['block', 'block 치료', [], 500], BEFORE[2], ['x', 'X', ['LA1'], null]])
  })

  it('AC-13513.4: 지우기는 고친 것을 그대로 둔 채 숨기고, 다시 넣으면 지우기 전 그대로다', () => {
    const was = care('sono', { name: '초음파 유도', codes: ['SONO1'], pay: 70_000 })
    expect(hideCare({ cares: [was] }, 'sono')).toEqual({ ...was, hidden: true })
    expect(hideCare({ cares: [] }, 'pt')).toEqual(care('pt', { hidden: true }))
    const gone = caresOf({ groups: GROUPS, cares: [{ ...was, hidden: true }] }).gone
    expect(listOf(gone.map((c) => ({ ...c, hidden: false })))).toEqual(listOf([was]))
  })
})

describe('1건 받는 돈 · 건수 0', () => {
  const sono = (over: Partial<CashCare> = {}) => ({ ...input([group('sono', ['SONO1'], 1)], [{ groupId: 'sono', uses: [own(5_000)] }]), cares: [care('sono', over)] })

  it('AC-13513.3: 직접 적으면 받은 돈 = 적은 돈 × 건수이고 금액을 모르던 처방도 셈한다', () => {
    expect(careRows([code('SONO1', 600, 0)], sono({ pay: 70_000 }))[0]).toMatchObject({ pay: 70_000, amount: 42_000_000, amountMissing: false, cost: 3_000_000, ratio: 71, rest: 39_000_000 })
    expect(careRows([code('SONO1', 2, null)], sono({ pay: 10_000 }))[0]).toMatchObject({ amount: 20_000, amountMissing: false, ratio: 500, over: true, rest: 10_000 })
  })

  it('AC-13513.3: 처방 금액대로인데 받은 돈이 0원이면 비율 · 남는 돈은 모름이고, 재료가 없는 치료는 0%다', () => {
    expect(careRows([code('SONO1', 600, 0)], sono())[0]).toMatchObject({ pay: null, amount: 0, cost: 3_000_000, ratio: null, over: false, rest: null })
    expect(careRows([code('SONO1', 600, 0)], { ...sono(), recipes: [{ groupId: 'sono', uses: [] }] })[0]).toMatchObject({ cost: 0, ratio: 0, rest: 0 })
  })

  it('AC-13513.6: 건수가 0인 치료는 withEmpty일 때만 맨 뒤에 나온다. 1건 받는 돈을 적었으면 비율은 1건끼리 견준다', () => {
    const data = { ...input(GROUPS, [{ groupId: 'block', uses: [own(1_000)] }]), cares: [care('block', { pay: 10_000 })] }
    const codes = [code('MM1', 5, 500)]
    expect(careRows(codes, data).map((r) => r.groupId)).toEqual(['pt'])
    const all = careRows(codes, data, { withEmpty: true })
    expect(all.map((r) => [r.groupId, r.count, r.codes])).toEqual([['pt', 5, ['MM1']], ['sono', 0, ['SONO1', 'la2']], ['block', 0, ['LA1']]])
    expect(all[2]).toMatchObject({ amount: 0, cost: 0, one: 1_000, ratio: 100 })
  })
})

describe('위 세 칸', () => {
  it('AC-13507.5: 산 재료비 · 들어간 재료값 합 · 차이, 산 재료비를 모르면 차이도 모름이다', () => {
    expect(careTotals([{ cost: 100 }, { cost: null }, { cost: 250 }], 1_000)).toEqual({ bought: 1_000, used: 350, gap: 650 })
    expect(careTotals([{ cost: 1_200 }], 1_000)).toEqual({ bought: 1_000, used: 1_200, gap: -200 })
    expect(careTotals([{ cost: 100 }], null)).toEqual({ bought: null, used: 100, gap: null })
  })
})

describe('쓰는 수 글', () => {
  it('AC-13511.3: 0.01~99, 소수 둘째 자리까지이고 못 읽으면 null이다', () => {
    expect(cleanQty('1')).toBe(1)
    expect(cleanQty(' 0.5 ')).toBe(0.5)
    expect(cleanQty('.25')).toBe(0.25)
    expect(cleanQty('2.')).toBe(2)
    expect(cleanQty('1.159')).toBe(1.15)
    expect(cleanQty('0.29')).toBe(0.29)
    expect(cleanQty('0.01')).toBe(0.01)
    expect(cleanQty('100')).toBe(99)
    expect(cleanQty('99.5')).toBe(99)
    for (const bad of ['', '.', '0', '0.00', '0.001', '-1', '1e3', '두 개', '1,5']) expect(cleanQty(bad), bad).toBeNull()
  })
})

describe('보기 자료', () => {
  it('AC-13507.1: 치료 묶음 여덟 개에 재고 · 직접 · 빈 배열 · 안 적음 · 단가 없는 물품이 다 있다', () => {
    const sample = sampleData()
    const rows = careRows(sampleCodes(), sample)
    expect(sample.groups).toHaveLength(8)
    expect(rows).toHaveLength(8)
    expect(rows.at(-1)).toMatchObject({ uses: null, ratio: null })
    expect(rows.some((r) => r.uses?.length === 0)).toBe(true)
    expect(rows.some((r) => r.priceMissing && r.one !== null)).toBe(true)
    expect(new Set(rows.flatMap((r) => r.uses ?? []).map((u) => u.src))).toEqual(new Set(['inv', 'own']))
    expect(rows.filter((r) => r.over)).toHaveLength(1)
    const totals = careTotals(rows, monthSum(sample, '2026-11', SAMPLE_TODAY).material)
    expect(totals.gap).toBeGreaterThan(0)
  })
})
