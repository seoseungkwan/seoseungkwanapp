import { beforeAll, describe, expect, it, vi } from 'vitest'
import { addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import { bookRows } from '@/lib/cashbook/book'
import { careRows } from '@/lib/cashbook/care'
import { activeFixed } from '@/lib/cashbook/fixed'
import { monthSum } from '@/lib/cashbook/month'
import { createCashbookStore, type CashbookStore } from '@/lib/storage/cashbook'
import { privacyProblem } from '@/lib/worklog/notes'
import type { CashData } from '@/types/cashbook'
import { openTestDemo, TEST_TODAY, type TestDemo } from '../../helper/kit.test.data'
import type { DemoPack, DemoWorld, Row } from '../../types'
import { makeWorld, sumVisits, visitsIn, worldMonths } from '../../world'
import { cashbookPack } from './index'
import { peers } from './peers.test.data'

// 수입지출 묶음(specs/demo TASK-11): 표 여섯의 처음 줄과 DB 규칙. 다른 탭의 표는 시험용 작은 묶음(peers)이 준다.
// 재고 읽기(lib/storage/inventory)는 클라이언트를 스스로 만들므로 체험 클라이언트로 바꿔 준다

const held = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', async (original) => ({ ...(await original<typeof import('@/lib/supabase/browser')>()), supabaseBrowser: () => held.client }))

const THIS = '2026-12'
const LAST = '2026-11'
const TABLES = ['cashbook_lines', 'cashbook_fixed', 'cashbook_skips', 'cashbook_recipes', 'cashbook_cares', 'cashbook_settings'] as const

const pack = cashbookPack({ stats: peers, office: peers })
let world: DemoWorld
let data: CashData
beforeAll(async () => {
  world = makeWorld(TEST_TODAY)
  data = await open().cash.load('2026-05', THIS)
}, 60_000)

function open(options: { storage?: Storage; packs?: readonly DemoPack[] } = {}): TestDemo & { cash: CashbookStore } {
  const demo = openTestDemo({ world, packs: [peers, pack], ...options })
  held.client = demo.client
  return { ...demo, cash: createCashbookStore(demo.client) }
}

function memory(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    key: (at) => [...map.keys()][at] ?? null,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
    clear: () => map.clear(),
  }
}

const tablesOf = (w: DemoWorld) => pack.tables!(w)
const rowsOf = (w: DemoWorld, table: (typeof TABLES)[number]): Row[] => tablesOf(w)[table]

describe('처음 줄', () => {
  it('AC-14004.1: 표 여섯만 등록하고, 처음 줄은 모두 DB 규칙(check)을 지킨다', () => {
    expect(Object.keys(tablesOf(world)).sort()).toEqual([...TABLES].sort())
    const { db } = open()
    for (const table of TABLES) {
      const rows = rowsOf(world, table)
      // 바꾼 치료(cashbook_cares)는 처음에 없다: 치료 목록이 통계의 치료 묶음을 그대로 따라간다
      if (table === 'cashbook_cares') expect(rows).toEqual([])
      else expect(rows.length, table).toBeGreaterThan(0)
      for (const row of rows) expect(() => pack.rules![table].before!(row, null, db, world), JSON.stringify(row)).not.toThrow()
    }
  })

  it('AC-14006.2: 세계의 달마다 직접 적은 줄이 있고, 오늘 뒤 줄은 없다. 같은 날이면 늘 같다', () => {
    const lines = rowsOf(world, 'cashbook_lines')
    const months = new Set(lines.map((row) => monthOf(String(row.day))))
    expect(worldMonths(world).filter((month) => !months.has(month))).toEqual([])
    expect(lines.filter((row) => String(row.day) > world.today || !world.isOpen(String(row.day)))).toEqual([])
    const again = tablesOf(makeWorld(TEST_TODAY))
    for (const table of TABLES) expect(again[table]).toEqual(rowsOf(world, table))
  })

  it('AC-14006.2: 달의 첫날 · 2월 · 말일에 열어도 줄이 오늘을 넘지 않고 규칙을 지킨다', () => {
    const { db } = open()
    for (const today of ['2027-01-01', '2027-02-28', '2027-03-31']) {
      const w: DemoWorld = { ...world, today, from: `${addMonths(monthOf(today), -24)}-01`, isOpen: () => true }
      const lines = rowsOf(w, 'cashbook_lines')
      expect(lines.length).toBeGreaterThan(40)
      expect(lines.filter((row) => String(row.day) > today || String(row.day) < w.from)).toEqual([])
      for (const table of TABLES) for (const row of rowsOf(w, table)) expect(() => pack.rules![table].before!(row, null, db, w), JSON.stringify(row)).not.toThrow()
    }
  })

  it('AC-14006.1: 글에 전화 · 주민번호 · 메일 모양과 병원 이름이 없다', () => {
    const texts = TABLES.flatMap((table) => rowsOf(world, table)).flatMap((row) => [row.item, row.name, row.memo, ...(Array.isArray(row.uses) ? (row.uses as Row[]).map((use) => use.name) : [])])
    const words = texts.filter((text): text is string => typeof text === 'string' && text !== '')
    expect(words.length).toBeGreaterThan(50)
    expect(words.filter((text) => privacyProblem(text) || /의원|병원|정형외과|\(주\)|주식회사/.test(text))).toEqual([])
  })
})

describe('화면이 읽는 자료', () => {
  it('AC-14006.3: 지난달 매출은 세계의 총진료비와 같고, 네 칸이 모두 셈해진다', () => {
    const sum = monthSum(data, LAST, TEST_TODAY)
    const range = monthRange(LAST)
    expect(sum.sales).toBe(sumVisits(visitsIn(world, range.from, range.to)).total)
    expect(sum.split.rest).toBe(0)
    expect(sum.staffKnown).toBe(true)
    expect(sum.left).toBeGreaterThan(0)
    expect(sum.ratio).toBeGreaterThan(0)
    const items = sum.costs.map((cost) => cost.item)
    for (const item of ['월세', '원장님 급여', '직원 급여', '재료비', '세금 · 4대보험', '광고비', '관리비', '장비 리스', '이자']) expect(items).toContain(item)
  })

  it('AC-14006.3: 우리가 적은 돈은 다 찬 달마다 그달 총진료비의 25~45%다(급여 · 재료비를 더해도 남는다)', () => {
    const ours: CashData = { ...data, days: [], pay: [], receipts: [], spends: [] }
    const lines = rowsOf(world, 'cashbook_lines') as CashData['lines']
    for (const month of worldMonths(world).slice(0, -1)) {
      const range = monthRange(month)
      const share = monthSum({ ...ours, lines }, month, TEST_TODAY).out / sumVisits(visitsIn(world, range.from, range.to)).total
      expect(share, month).toBeGreaterThan(0.25)
      expect(share, month).toBeLessThan(0.45)
    }
  })

  it('AC-14004.1: 장부에 직접 적은 줄 · 달마다 나가는 돈 · 뺀 줄이 있고, 끝난 항목과 다음 달에 바뀔 금액이 있다', () => {
    const rows = bookRows(data, LAST)
    expect(rows.filter((row) => row.source === 'own' && row.kind === 'out').length).toBeGreaterThanOrEqual(3)
    expect(rows.some((row) => row.source === 'own' && row.kind === 'in')).toBe(true)
    expect(rows.filter((row) => row.source === 'fixed').length).toBeGreaterThanOrEqual(7)
    expect(rows.filter((row) => row.skipped).map((row) => row.source)).toEqual(['fixed'])
    const shown = activeFixed(data.fixed, THIS)
    expect(data.fixed.length).toBe(shown.length + 1)
    expect(shown.find((row) => row.fixed.name === '월세')?.next?.from).toBe(addMonths(THIS, 1))
    expect(data.goal).toBe(30)
  })
})

describe('치료에 들어가는 재료', () => {
  it('AC-14004.1: 통계 묶음의 처방 코드로 묶음을 찾아 재료를 이어 두고, 모르는 묶음은 안 적은 채로 둔다', async () => {
    const codes = await open().cash.loadCodes(LAST)
    const rows = careRows(codes, data)
    expect(rows.map((row) => row.name).sort()).toEqual(['C-arm 주사', '관절주사', '도수치료', '물리치료', '신경차단술', '체외충격파'])
    const row = (name: string) => rows.find((one) => one.name === name)!
    expect(row('도수치료').uses).toEqual([])
    expect(row('C-arm 주사').uses).toBeNull()
    for (const name of ['체외충격파', '신경차단술', '관절주사', '물리치료']) {
      expect(row(name).ratio, name).toBeGreaterThan(0)
      expect(row(name).rest, name).toBeGreaterThan(0)
      expect(row(name).priceMissing, name).toBe(false)
    }
    expect(rows.filter((one) => one.over).map((one) => one.name)).toEqual(['관절주사']) // 목표를 넘은 치료가 하나는 보인다
  })

  it('AC-14004.1: 비트 코드나 이름이 맞는 재고 물품이 있으면 재고에서 고른 재료이고, 없으면 직접 적은 재료다', () => {
    const block = data.recipes.find((recipe) => recipe.groupId === '11111111-0000-4000-8000-000000000003')!.uses
    expect(block).toContainEqual(expect.objectContaining({ src: 'inv', itemId: 'i-lido' }))
    expect(block).toContainEqual(expect.objectContaining({ src: 'inv', itemId: 'i-syringe' }))
    expect(block.some((use) => use.src === 'own')).toBe(true)
  })

  it('AC-14004.1: 숨긴 물품 · 값이 없는 물품 · 상자째 값이 적힌 물품은 잇지 않는다(한 건 재료비가 부풀지 않게)', () => {
    const usesWith = (lido: Row) =>
      cashbookPack({ stats: peers, office: { tables: () => ({ inventory_items: [{ id: 'x', name: '리도카인주 2%', bit_code: 'A15', unit_price: 500, hidden: false, ...lido }] }) } })
        .tables!(world).cashbook_recipes.flatMap((row) => row.uses as Row[])
    expect(usesWith({}).some((use) => use.itemId === 'x')).toBe(true)
    for (const bad of [{ hidden: true }, { unit_price: null }, { unit_price: 24_000 }]) expect(usesWith(bad).some((use) => use.src === 'inv')).toBe(false)
  })

  it('AC-14004.1: 다른 묶음에 치료 묶음이나 재고 표가 없어도 던지지 않는다', () => {
    const alone = cashbookPack({ stats: {}, office: {} })
    expect(alone.tables!(world).cashbook_recipes).toEqual([])
    const noItems = cashbookPack({ stats: peers, office: {} }).tables!(world).cashbook_recipes
    expect(noItems.flatMap((row) => row.uses as Row[]).every((use) => use.src === 'own')).toBe(true)
    expect(noItems.length).toBeGreaterThan(3)
  })
})

describe('저장', () => {
  it('AC-14004.1 · AC-14004.2: 더하기 · 고치기 · 지우기 · 빼기 · 재료 · 목표가 되고, 창을 새로 고쳐도 남는다', async () => {
    const storage = memory()
    const { cash } = open({ storage })
    const { id: lineId } = data.lines.find((line) => monthOf(line.day) === LAST)!
    const added = await cash.saveLine({ day: '2026-12-11', kind: 'out', item: '수리 · 집기', memo: '대기실 전등', amount: 45_000 })
    const edited = await cash.saveLine({ day: '2026-12-11', kind: 'out', item: '수리 · 집기', memo: '대기실 전등 둘', amount: 90_000 }, (added as { id: string }).id)
    await cash.deleteLine(lineId)

    const rent = data.fixed.find((one) => one.name === '월세')!
    const { id: rentId, ...rentInput } = rent
    const insurance = await cash.saveFixed({ name: '화재보험', payDay: 5, memo: '', until: null, steps: [{ from: THIS, amount: 120_000 }] })
    await cash.saveFixed({ ...rentInput, memo: '건물주 바뀜' }, rentId)
    const interest = data.fixed.find((one) => one.name === '이자')!
    await cash.deleteFixed(interest.id)

    const skipped = data.skips.find((skip) => skip.month === LAST)!
    await cash.setSkip(skipped, false)
    await cash.setSkip({ month: LAST, key: `fix:${rentId}` }, true)
    await cash.setSkip({ month: LAST, key: `fix:${rentId}` }, true) // 이미 뺀 줄이면 그대로다
    const groupId = '11111111-0000-4000-8000-000000000006'
    await cash.saveRecipe({ groupId, uses: [{ src: 'own', name: '멸균 덮개', price: 1_200, qty: 1 }] })
    await cash.saveRecipe({ groupId: data.recipes[0].groupId, uses: [] })
    await cash.saveGoal(25)
    // 치료별 재료비에서 치료를 고치고(받는 돈) · 숨기고 · 새로 더한다
    const [first, second] = data.groups
    const cares = [
      { id: first.id, name: null, codes: null, pay: 50_000, hidden: false },
      { id: second.id, name: null, codes: null, pay: null, hidden: true },
      { id: '33333333-0000-4000-8000-000000000001', name: '새 치료', codes: ['ZZ001'], pay: 30_000, hidden: false },
    ]
    await cash.saveCares([cares[0], { ...cares[1], hidden: false }])
    expect(await cash.saveCares(cares)).toEqual(cares)

    for (const after of [await cash.load('2026-05', THIS), await open({ storage }).cash.load('2026-05', THIS)]) {
      expect(after.lines.find((line) => line.memo === '대기실 전등 둘')).toEqual(edited)
      expect(after.lines.some((line) => line.memo === '대기실 전등' || line.id === lineId)).toBe(false)
      expect(after.lines).toHaveLength(data.lines.length)
      expect(after.fixed.find((one) => one.name === '화재보험')).toEqual(insurance)
      expect(after.fixed.find((one) => one.id === rentId)).toEqual({ ...rent, memo: '건물주 바뀜' })
      expect(after.fixed.some((one) => one.id === interest.id)).toBe(false)
      expect(after.skips.filter((skip) => skip.month === LAST)).toEqual([{ month: LAST, key: `fix:${rentId}` }])
      expect(after.recipes.find((recipe) => recipe.groupId === groupId)?.uses).toHaveLength(1)
      expect(after.recipes.find((recipe) => recipe.groupId === data.recipes[0].groupId)?.uses).toEqual([])
      expect(after.recipes).toHaveLength(data.recipes.length + 1)
      expect(after.goal).toBe(25)
      expect(after.cares).toHaveLength(3)
      expect(after.cares).toEqual(expect.arrayContaining(cares))
    }
  })

  it('AC-14004.1: 빠진 칸은 DB 기본값으로 채운다', async () => {
    const { client } = open()
    const line = await client.from('cashbook_lines').insert({ day: '2026-12-01', kind: 'in', item: '임대 수입', amount: 1 }).select('memo').single()
    expect(line.data).toEqual({ memo: '' })
    const fixed = await client.from('cashbook_fixed').insert({ name: '보험', pay_day: 1, steps: [{ from: THIS, amount: 1 }] }).select('memo, until_month').single()
    expect(fixed.data).toEqual({ memo: '', until_month: null })
  })

  it.each([
    ['cashbook_lines', { amount: 0 }],
    ['cashbook_lines', { amount: 10_000_000_001 }],
    ['cashbook_lines', { amount: 1.5 }],
    ['cashbook_lines', { item: '' }],
    ['cashbook_lines', { item: ' 월세' }],
    ['cashbook_lines', { item: '가'.repeat(31) }],
    ['cashbook_lines', { memo: '가'.repeat(51) }],
    ['cashbook_lines', { memo: '탭\t글' }],
    ['cashbook_lines', { kind: 'both' }],
    ['cashbook_lines', { day: '1999-12-31' }],
    ['cashbook_lines', { day: '2101-01-01' }],
    ['cashbook_lines', { day: null }],
    ['cashbook_fixed', { pay_day: 0 }],
    ['cashbook_fixed', { pay_day: 32 }],
    ['cashbook_fixed', { name: '가'.repeat(31) }],
    ['cashbook_fixed', { until_month: '2026-13' }],
    ['cashbook_fixed', { steps: [] }],
    ['cashbook_fixed', { steps: {} }],
    ['cashbook_fixed', { steps: Array.from({ length: 121 }, () => ({ from: THIS, amount: 1 })) }],
    ['cashbook_skips', { month: '2026-00' }],
    ['cashbook_skips', { key: '' }],
    ['cashbook_skips', { key: '가'.repeat(81) }],
    ['cashbook_recipes', { uses: null }],
    ['cashbook_recipes', { uses: Array.from({ length: 51 }, () => ({})) }],
    ['cashbook_cares', { name: '' }],
    ['cashbook_cares', { name: '도수 ' }],
    ['cashbook_cares', { name: '가'.repeat(31) }],
    ['cashbook_cares', { codes: [''] }],
    ['cashbook_cares', { codes: ['가'.repeat(101)] }],
    ['cashbook_cares', { codes: ['MM\n302'] }],
    ['cashbook_cares', { codes: Array.from({ length: 1001 }, (_, n) => `C${n}`) }],
    ['cashbook_cares', { pay: 0 }],
    ['cashbook_cares', { pay: 100_000_001 }],
    ['cashbook_settings', { goal: 0 }],
    ['cashbook_settings', { goal: 100 }],
  ])('AC-14004.1: DB가 막는 값은 체험도 막는다 %s %o', async (table, wrong) => {
    const { client, db } = open()
    const good: Record<string, Row> = {
      cashbook_lines: { day: '2026-12-01', kind: 'out', item: '월세', memo: '', amount: 1 },
      cashbook_fixed: { name: '보험', pay_day: 1, memo: '', until_month: null, steps: [{ from: THIS, amount: 1 }] },
      cashbook_skips: { month: THIS, key: 'fix:1' },
      cashbook_recipes: { group_id: '22222222-0000-4000-8000-000000000001', uses: [] },
      cashbook_cares: { id: '22222222-0000-4000-8000-000000000001', name: null, codes: null, pay: null, hidden: true },
      cashbook_settings: { goal: 40 },
    }
    const before = JSON.stringify(db.rows(table))
    const { error } = await client.from(table).upsert({ ...good[table], ...wrong })
    expect(error?.code).toBe('23514')
    expect(JSON.stringify(db.rows(table))).toBe(before)
    expect((await client.from(table).upsert(good[table])).error).toBeNull()
  })
})
