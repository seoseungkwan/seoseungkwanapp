import { beforeEach, describe, expect, it, vi } from 'vitest'
import { inventoryAlerts } from '@/lib/inventory/alerts'
import {
  addCategory,
  addItem,
  deleteCategory,
  deleteReceipt,
  importItems,
  lastCountDay,
  listAliases,
  listCountLines,
  listReceiptLines,
  listReceipts,
  loadInventory,
  readPhoto,
  saveAliases,
  saveCount,
  saveOrder,
  saveReceipt,
  setOrdered,
  updateItem,
  updateReceipt,
} from '@/lib/storage/inventory'
import type { InvInventory } from '@/types/inventory'
import { openTestDemo, TEST_TODAY } from '../../helper/kit.test.data'
import { makeWorld } from '../../world'
import { pack } from './index'

// 재고 묶음: 화면이 쓰는 진짜 저장 함수로 세고, 들여놓고, 고치고, 지운다(운영 DB 함수 다섯의 셈과 막음)

const held = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => held.client }))

const world = makeWorld(TEST_TODAY)
beforeEach(() => {
  held.client = openTestDemo({ world, packs: [pack] }).client
})

const read = async (): Promise<InvInventory> => {
  const inventory = await loadInventory()
  if (inventory === 'failed') throw new Error('재고를 못 읽었다')
  return inventory
}
const itemOf = async (id: string) => (await read()).items.find((item) => item.id === id)!
/** 자료가 있는 달 모두(수입지출 탭이 달마다 재료비를 읽는다) */
const ALL = { from: '2024-12-01', to: TEST_TODAY }

describe('AC-14004.1 재고', () => {
  it('AC-14004.1: 분류 · 물품 · 스물네 달 입고와 세기가 채워져 있고 알림이 몇 개 뜬다', async () => {
    const { categories, items } = await read()
    expect(categories.map((c) => c.name)).toEqual(['약품', '치료 소모품', '보조기·깁스', '사무·생활'])
    expect(items.length).toBeGreaterThan(30)
    for (const category of categories) expect(items.some((item) => item.categoryId === category.id)).toBe(true)
    const alerts = inventoryAlerts(items, TEST_TODAY)
    expect(alerts.low).toBeGreaterThan(1)
    expect(alerts.soon).toBeGreaterThan(0)
    expect(alerts.rows.some((row) => row.ordered)).toBe(true)
    expect(items.every((item) => item.qty >= 0)).toBe(true)
    const receipts = await listReceipts(ALL)
    if (receipts === 'failed') throw new Error('입고를 못 읽었다')
    expect(new Set(receipts.map((r) => r.day.slice(0, 7))).size).toBe(25)
    const spent = new Map<string, number>()
    for (const r of receipts) spent.set(r.day.slice(0, 7), (spent.get(r.day.slice(0, 7)) ?? 0) + r.lines.reduce((sum, line) => sum + line.amount!, 0))
    for (const [month, won] of spent) if (month !== '2026-12') expect(won, month).toBeGreaterThan(4_500_000)
    expect(Math.max(...spent.values())).toBeLessThan(8_500_000)
    expect(receipts.every((r) => r.lines.length > 0 && r.lines.every((line) => line.amount === line.qty * line.unitPrice!))).toBe(true)
    expect(await readPhoto(receipts.find((r) => r.photoPath !== null)!.photoPath!)).not.toBeNull()
    const counts = await listCountLines(ALL)
    if (counts === 'failed') throw new Error('세기를 못 읽었다')
    expect(new Set(counts.map((line) => line.day.slice(0, 7))).size).toBeGreaterThanOrEqual(12)
    expect(await lastCountDay()).toBe('2026-12-11')
    // 지금 수량 = 마지막 세기 + 그 뒤 입고
    const after = await listReceiptLines(ALL)
    if (after === 'failed') throw new Error('입고 줄을 못 읽었다')
    for (const item of items) {
      const came = after.filter((line) => line.itemId === item.id && line.savedAt > item.lastCountedAt!).reduce((sum, line) => sum + line.qty, 0)
      expect(item.qty, item.name).toBe(item.lastCountQty! + came)
    }
  })

  it('AC-14004.1: 입고하면 늘고, 고치면 차이만큼 바뀌고, 지우면 되돌아간다', async () => {
    const before = (await read()).items[0]
    await setOrdered(before.id, true)
    expect((await itemOf(before.id)).orderedAt).not.toBeNull()
    const line = { itemId: before.id, qty: 10, unitPrice: 700, amount: 7000 }
    const photo = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' })
    const saved = await saveReceipt({ day: TEST_TODAY, vendor: '가상상사', photo, lines: [line] })
    if (saved === 'failed') throw new Error('입고를 못 적었다')
    expect(await itemOf(before.id)).toMatchObject({ qty: before.qty + 10, unitPrice: 700, orderedAt: null })
    expect(await updateReceipt(saved.id, { day: TEST_TODAY, vendor: '가상상사', lines: [{ ...line, qty: 4, amount: 2800 }] })).toBe('ok')
    expect((await itemOf(before.id)).qty).toBe(before.qty + 4)
    expect(await deleteReceipt(saved.id)).toBe('ok')
    expect((await itemOf(before.id)).qty).toBe(before.qty)
    expect(await saveReceipt({ day: '2026-12-15', vendor: null, photo: null, lines: [line] })).toBe('failed')
  })

  it('AC-14004.1: 세면 그 수량이 되고, 세기 앞의 입고를 지워도 수량은 그대로다. 지난 날로는 못 센다', async () => {
    const item = (await read()).items[0]
    const old = await listReceipts(ALL)
    if (old === 'failed') throw new Error('입고를 못 읽었다')
    expect(await saveCount(TEST_TODAY, [{ itemId: item.id, qty: 77, expiry: '2028-01-01' }])).toBe('ok')
    expect(await itemOf(item.id)).toMatchObject({ qty: 77, lastCountQty: 77, expiry: '2028-01-01' })
    expect(await lastCountDay()).toBe(TEST_TODAY)
    expect(await deleteReceipt(old.find((r) => r.lines.some((line) => line.itemId === item.id))!.id)).toBe('ok')
    expect((await itemOf(item.id)).qty).toBe(77)
    expect(await saveCount('2026-12-01', [{ itemId: item.id, qty: 5 }])).toBe('failed')
  })

  it('AC-14004.1: 쓰는 분류는 못 지우고, 물품은 처음 수량까지 넣고 겹치면 막는다', async () => {
    const { categories, items } = await read()
    expect(await deleteCategory(categories[0].id)).toBe('in-use')
    expect(await addCategory('약품')).toBe('duplicate')
    const category = await addCategory('세탁물')
    if (typeof category === 'string') throw new Error(category)
    const fields = { categoryId: category.id, name: '새 수건', unit: '장', minQty: 10, expiry: null, vendor: null, unitPrice: 3000 }
    const added = await addItem(fields, 25, TEST_TODAY)
    if (typeof added === 'string') throw new Error(added)
    expect(added.countFailed).toBeUndefined()
    expect(await itemOf(added.id)).toMatchObject({ qty: 25, name: '새 수건' })
    expect(await addItem(fields, null, TEST_TODAY)).toBe('duplicate')
    expect(await updateItem(added.id, { hidden: true })).toBe('ok')
    expect(await saveOrder([items[1].id, items[0].id])).toBe('ok')
    expect((await itemOf(items[1].id)).sortOrder).toBe(0)
  })

  it('AC-14004.1: 맞춘 이름과 엑셀 넣기가 남는다', async () => {
    const { items } = await read()
    expect((await listAliases()).length).toBeGreaterThan(1)
    expect(await saveAliases([{ alias: '처음보는 이름', itemId: items[2].id }])).toBe('ok')
    expect(await listAliases()).toContainEqual({ alias: '처음보는 이름', itemId: items[2].id })
    const add = { categoryName: '세척 용품', name: '엑셀로 넣은 것', unit: '통', minQty: 2, expiry: null, vendor: null, unitPrice: 5000 }
    expect(await importItems({ newCategories: ['세척 용품'], adds: [add], updates: [], counts: [{ name: '엑셀로 넣은 것', qty: 6 }] }, TEST_TODAY)).toBe('ok')
    expect((await read()).items.find((item) => item.name === '엑셀로 넣은 것')).toMatchObject({ qty: 6, unit: '통' })
  })
})
