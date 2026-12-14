import { describe, expect, it } from 'vitest'
import type { CareKind, IncentiveEntry, IncentiveRule, PayItem, PayLine } from '@/types/staff'
import { applyCare, careDiffers, careStart, careTables, checkCare, followCare, newCareId } from './care'
import { applyRules, copyPrev, incentiveAmount, laborCost, lineTotal, newLine } from './pay'
import { taxSheet } from './taxExcel'

// 인센티브 치료 항목 셈(spec incentive-items REQ-13802, design.md 2절). 사람 · 금액은 시안 incentive-items(지어낸 것)와 같다

const kinds = (): CareKind[] => [
  {
    id: 'k1',
    name: '충격파',
    staff: ['lee', 'park'],
    items: [
      { id: 'i1', name: '2000타', price: 50_000, rates: { lee: 10, park: 8 } },
      { id: 'i2', name: '3000타', price: 70_000, rates: { lee: 10, park: 8 } },
      { id: 'i3', name: '서비스', price: 0, rates: { lee: 0 } },
    ],
  },
  { id: 'k2', name: '도수치료', staff: ['lee', 'choi'], items: [{ id: 'i4', name: '30분', price: 80_000, rates: { lee: 10, choi: 7 } }] },
]
const priced = (group: string, itemId: string, name: string, unitAmount: number, percent: number | null, count: number | null = null): IncentiveEntry => ({
  ruleId: null,
  name,
  method: 'priced',
  unitAmount,
  percent,
  count,
  sales: null,
  itemId,
  group,
})
const FIXED: IncentiveEntry = { ruleId: 'r1', name: '고정 수당', method: 'fixed', unitAmount: 100_000, percent: null, count: null, sales: null }
const RULE: IncentiveRule = { id: 'r1', staffId: 'lee', name: '고정 수당', method: 'fixed', unitAmount: 100_000, percent: null, sort: 0 }
const ITEMS: PayItem[] = [
  { id: 'base', name: '기본급', kind: 'amount', base: true, removedFrom: null },
  { id: 'incentive', name: '인센티브', kind: 'incentive', base: true, removedFrom: null },
]
const lineWith = (incentives: IncentiveEntry[]): PayLine => ({ id: 'l1', month: '2026-11', staffId: 'lee', amounts: { base: 3_000_000 }, incentives, adjust: 0, adjustReason: null, adjustMemo: null })

describe('AC-13802.1: 치료 줄 셈', () => {
  it.each([
    [24, 50_000, 10, 120_000],
    [3, 33_333, 7.25, 7_249],
    [1, 100, 0.29, 0],
    [100, 10_000, 0.29, 2_900],
    [5, 0, 0, 0],
  ])('AC-13802.1: %i건 × %i원 × %f%% = %i원(원 미만 버림)', (count, price, percent, won) => {
    expect(incentiveAmount(priced('충격파', 'i1', '2000타', price, percent, count))).toBe(won)
  })
  it('AC-13802.1: 건수나 %가 비면 0이다', () => {
    expect(incentiveAmount(priced('충격파', 'i1', '2000타', 50_000, 10, null))).toBe(0)
    expect(incentiveAmount(priced('충격파', 'i1', '2000타', 50_000, null, 24))).toBe(0)
  })
})

describe('AC-13802.2: 항목 표로 그 사람 치료 줄 만들기', () => {
  it('AC-13802.2: 하는 사람에 든 종류의 항목만 표 차례대로, 그 사람 %로 나온다. 안 적은 %는 비어 있다', () => {
    expect(applyCare([], kinds(), 'park')).toEqual([
      priced('충격파', 'i1', '2000타', 50_000, 8),
      priced('충격파', 'i2', '3000타', 70_000, 8),
      priced('충격파', 'i3', '서비스', 0, null),
    ])
    expect(applyCare([], kinds(), 'choi')).toEqual([priced('도수치료', 'i4', '30분', 80_000, 7)])
    expect(applyCare([], kinds(), 'kim')).toEqual([])
  })
  it('AC-13802.2: 같은 항목의 건수는 그대로, 없어진 항목은 빠지고, 다른 방식 줄은 남는다. 넘긴 값은 바꾸지 않는다', () => {
    const entries = [priced('옛 이름', 'i1', '옛 이름', 40_000, 5, 24), priced('충격파', 'gone', '5000타', 110_000, 10, 3), FIXED]
    const frozen = structuredClone(entries)
    const next = applyCare(entries, kinds(), 'lee')
    expect(next.map((entry) => [entry.group ?? null, entry.name, entry.unitAmount, entry.percent, entry.count])).toEqual([
      ['충격파', '2000타', 50_000, 10, 24],
      ['충격파', '3000타', 70_000, 10, null],
      ['충격파', '서비스', 0, 0, null],
      ['도수치료', '30분', 80_000, 10, null],
      [null, '고정 수당', 100_000, null, null],
    ])
    expect(entries).toEqual(frozen)
  })
  it('AC-13802.2: 지금 표와 다른지 견준다 — 건수는 보지 않고, 다른 방식 줄도 보지 않는다', () => {
    const same = applyCare([FIXED], kinds(), 'lee').map((entry) => (entry.itemId === 'i1' ? { ...entry, count: 9 } : entry))
    expect(careDiffers(same, kinds(), 'lee')).toBe(false)
    expect(careDiffers([FIXED], kinds(), 'lee')).toBe(true)
    expect(careDiffers([FIXED], kinds(), 'kim')).toBe(false)
    expect(careDiffers(same, [], 'lee')).toBe(true)
    const raised = kinds()
    raised[0]!.items[0]!.rates.lee = 11
    expect(careDiffers(same, raised, 'lee')).toBe(true)
  })
})

describe('AC-13802.3: 인센티브 규칙을 고쳐도 치료 줄은 남는다', () => {
  it('AC-13802.3: applyRules는 치료 줄과 건수를 그대로 두고 규칙 줄만 다시 만든다', () => {
    const care = priced('충격파', 'i1', '2000타', 50_000, 10, 24)
    const old = { ...FIXED, unitAmount: 50_000 }
    expect(applyRules([care, old], [RULE])).toEqual([care, FIXED])
    expect(applyRules([care, old], [])).toEqual([care])
  })
})

describe('AC-13802.4: 새 줄', () => {
  it('AC-13802.4: 지금 규칙 줄과 지금 항목 표의 치료 줄(건수 빈칸)이 함께 들어간다. 표가 없으면 앞과 같다', () => {
    const made = newLine({ month: '2026-12', staffId: 'lee', rules: [RULE], care: kinds() })
    expect(made.incentives).toEqual([...applyCare([], kinds(), 'lee'), FIXED])
    expect(newLine({ month: '2026-12', staffId: 'lee', rules: [RULE] }).incentives).toEqual([FIXED])
  })
  it('AC-13802.4: 지난달 금액 가져오기는 건수를 가져오지 않는다', () => {
    const prev = lineWith([priced('충격파', 'i1', '2000타', 50_000, 10, 24)])
    const next = copyPrev(newLine({ month: '2026-12', staffId: 'lee', rules: [], care: kinds() }), prev, ITEMS, '2026-12')
    expect(next.amounts).toEqual({ base: 3_000_000 })
    expect(next.incentives.every((entry) => entry.count === null)).toBe(true)
  })
})

describe('AC-13802.5: 항목 표 검사', () => {
  const fix = (change: (list: CareKind[]) => void) => {
    const list = kinds()
    change(list)
    return checkCare(list)
  }
  it('AC-13802.5: 맞는 표와 빈 표, 처음 표는 null이다', () => {
    expect(checkCare(kinds())).toBeNull()
    expect(checkCare([])).toBeNull()
    expect(checkCare(careStart())).toBeNull()
    expect(careStart().map((kind) => [kind.name, kind.items.map((item) => [item.name, item.price])])).toEqual([
      ['충격파', [['2000타', 0], ['3000타', 0], ['4000타', 0], ['서비스', 0]]],
      ['도수치료', []],
    ])
  })
  it.each<[string, string, (list: CareKind[]) => void]>([
    ['종류 11개', '치료 종류는 10개까지 둘 수 있어요.', (l) => { for (let i = 0; i < 9; i += 1) l.push({ id: `x${i}`, name: `종류${i}`, staff: [], items: [] }) }],
    ['항목 21개', '항목은 종류마다 20개까지 둘 수 있어요.', (l) => { l[1]!.items = Array.from({ length: 21 }, (_, i) => ({ id: `x${i}`, name: `${i}분`, price: 0, rates: {} })) }],
    ['종류 이름 없음', '치료 종류 이름은 1~20자로 적어 주세요.', (l) => { l[0]!.name = '' }],
    ['종류 이름 21자', '치료 종류 이름은 1~20자로 적어 주세요.', (l) => { l[0]!.name = '가'.repeat(21) }],
    ['항목 이름 앞 빈칸', '항목 이름은 1~20자로 적어 주세요.', (l) => { l[0]!.items[0]!.name = ' 2000타' }],
    ['종류 이름 겹침', '같은 이름의 치료 종류가 있어요.', (l) => { l[1]!.name = '충격파' }],
    ['항목 이름 겹침', '같은 이름의 항목이 있어요.', (l) => { l[0]!.items[1]!.name = '2000타' }],
    ['가격 소수', '가격은 0 이상 1억 원 이하 숫자로 적어 주세요.', (l) => { l[0]!.items[0]!.price = 10.5 }],
    ['가격 1억 넘음', '가격은 0 이상 1억 원 이하 숫자로 적어 주세요.', (l) => { l[0]!.items[0]!.price = 100_000_001 }],
    ['% 100 넘음', '%는 0~100, 소수 둘째 자리까지 적어 주세요.', (l) => { l[0]!.items[0]!.rates.lee = 100.01 }],
    ['% 소수 셋째 자리', '%는 0~100, 소수 둘째 자리까지 적어 주세요.', (l) => { l[0]!.items[0]!.rates.lee = 7.255 }],
    ['id 겹침', '항목 목록이 맞지 않아요. 화면을 새로 고쳐 주세요.', (l) => { l[1]!.items[0]!.id = 'i1' }],
    ['빈 id', '항목 목록이 맞지 않아요. 화면을 새로 고쳐 주세요.', (l) => { l[0]!.id = '' }],
    ['너무 큼', '항목이 너무 많아 저장할 수 없어요. 안 쓰는 항목을 삭제해 주세요.', (l) => { l[0]!.staff = Array.from({ length: 1_500 }, (_, i) => `30000000-0000-4000-8000-${String(i).padStart(12, '0')}`) }],
  ])('AC-13802.5: %s → "%s"', (_, problem, change) => {
    expect(fix(change)).toBe(problem)
  })
  it('AC-13802.5: 다른 종류면 같은 항목 이름을 쓸 수 있고, 7.25%처럼 소수 둘째 자리는 된다', () => {
    expect(fix((l) => { l[1]!.items[0]!.name = '2000타' })).toBeNull()
    expect(fix((l) => { l[0]!.items[0]!.rates.lee = 7.25 })).toBeNull()
  })
  it('AC-13802.5: 새 id는 있는 id와 겹치지 않는다', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newCareId(kinds())))
    expect(ids.size).toBe(50)
    expect([...ids].some((id) => ['k1', 'k2', 'i1', 'i2', 'i3', 'i4', ''].includes(id))).toBe(false)
  })
})

describe('AC-13802.6: 합계에 들어간다', () => {
  it('AC-13802.6: 한 사람 합계 · 인건비 · 세무사 엑셀의 인센티브에 치료 줄이 들어간다', () => {
    const line = lineWith([priced('충격파', 'i1', '2000타', 50_000, 10, 24), priced('도수치료', 'i4', '30분', 80_000, 10, 14), FIXED])
    expect(lineTotal(line, ITEMS, '2026-11')).toEqual({ total: 3_332_000, incentive: 332_000, problem: null })
    expect(laborCost([line], ITEMS, '2026-11', 0)).toEqual({ pay: 3_332_000, cost: 3_332_000, count: 1 })
    const member = { id: 'lee', name: '이도윤', job: '물리치료사', jobOther: null, employment: 'regular' as const, hiredOn: '2023-07-17', leftOn: null, bank: null, accountNo: null }
    const person = { member, line, overtime: { extended: 0, night: 0, holiday: 0 }, holidayWork: [], leaves: [], remaining: null, settled: null }
    const sheet = taxSheet({ month: '2026-11', hospitalName: '○○정형외과', items: ITEMS, people: [person] })
    const row = sheet.rows.find((cells) => cells[0] === '이도윤')!
    const head = sheet.rows.find((cells) => cells.includes('인센티브'))!
    expect([row[head.indexOf('기본급')], row[head.indexOf('인센티브')], row[head.indexOf('지급 합계')]]).toEqual([3_000_000, 332_000, 3_332_000])
  })
})

describe('AC-13803.2: 고치기 앞 표와 같던 줄만 새 표를 따라간다', () => {
  const next = () => fixed((l) => { l[0]!.items[0]!.price = 60_000 })
  const fixed = (change: (list: CareKind[]) => void) => {
    const list = kinds()
    change(list)
    return list
  }
  it('AC-13803.2: 앞 표 가운데 하나와 같던 줄은 새 값이 되고 적은 건수는 그대로다', () => {
    const line = applyCare([FIXED], kinds(), 'lee').map((entry) => (entry.itemId === 'i1' ? { ...entry, count: 24 } : entry))
    const want = applyCare(line, next(), 'lee')
    expect(want[0]).toMatchObject({ unitAmount: 60_000, count: 24 })
    expect(followCare(line, [kinds()], next(), 'lee')).toEqual(want)
    expect(followCare(line, [fixed((l) => { l[0]!.name = '체외충격파' }), kinds()], next(), 'lee')).toEqual(want)
  })
  it('AC-13803.2: 이미 다르던 줄은 지운 항목과 건수까지 그대로다', () => {
    const past = [priced('충격파', 'i1', '2000타', 40_000, 5, 7), priced('충격파', 'gone', '4000타', 90_000, 10, 12), FIXED]
    expect(followCare(past, [kinds()], next(), 'lee')).toEqual(past)
    expect(followCare([FIXED], [kinds()], next(), 'lee')).toEqual([FIXED]) // 항목을 만들기 앞에 저장한 달
  })
  it('AC-13803.2: 치료 줄이 없던 사람이 하는 사람에 들면 줄이 생긴다', () => {
    const joined = fixed((l) => l[0]!.staff.push('kim'))
    expect(followCare([FIXED], [kinds()], joined, 'kim')).toEqual(applyCare([FIXED], joined, 'kim'))
    expect(followCare([], [[]], kinds(), 'lee')).toHaveLength(4)
  })
})

describe('AC-13804.1: 달 줄로 종류마다 표 만들기', () => {
  it('AC-13804.1: 줄에 든 값으로 만들고, 차례는 지금 표, 지금 없는 종류 · 항목은 뒤에 온다. 칸은 그 줄의 몇 번째인지다', () => {
    const lee = [FIXED, priced('주사', 'z1', '프롤로', 30_000, 5, 1), priced('충격파', 'gone', '5000타', 110_000, 10, 3), ...applyCare([], kinds(), 'lee')]
    const park = applyCare([], kinds(), 'park')
    const tables = careTables([{ staffId: 'kim', incentives: [FIXED] }, { staffId: 'lee', incentives: lee }, { staffId: 'park', incentives: park }], kinds())
    expect(tables.map((table) => [table.group, table.items.map((item) => `${item.name} ${item.price}`), table.rows])).toEqual([
      ['충격파', ['2000타 50000', '3000타 70000', '서비스 0', '5000타 110000'], [{ staffId: 'lee', cells: [3, 4, 5, 2] }, { staffId: 'park', cells: [0, 1, 2, null] }]],
      ['도수치료', ['30분 80000'], [{ staffId: 'lee', cells: [6] }]],
      ['주사', ['프롤로 30000'], [{ staffId: 'lee', cells: [1] }]],
    ])
    expect(careTables([{ staffId: 'kim', incentives: [FIXED] }], kinds())).toEqual([])
  })
})
