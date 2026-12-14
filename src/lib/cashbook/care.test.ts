import { describe, expect, it } from 'vitest'
import type { CashCode, CashGroup, CashItem, CashRecipe } from '@/types/cashbook'
import { careRows, careTotals, cleanQty, oneCost, useCost, type CareInput } from './care'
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
const input = (groups: CashGroup[], recipes: CashRecipe[] = [], goal = 30): CareInput => ({ groups, recipes, items, goal })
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
    expect(rows[0]).toMatchObject({ cost: 200, ratio: null, over: false, rest: -200 })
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
