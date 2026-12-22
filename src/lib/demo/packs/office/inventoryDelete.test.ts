import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  addItem,
  deleteItems,
  itemRecords,
  listAliases,
  listCountLines,
  listReceipts,
  loadInventory,
  saveAliases,
} from '@/lib/storage/inventory'
import type { InvDeleteMode, InvInventory } from '@/types/inventory'
import { openTestDemo, TEST_TODAY } from '../../helper/kit.test.data'
import { makeWorld } from '../../world'
import { pack } from './index'

// 체험판 재고 물품 지우기(specs/inv-item-delete AC-18402.3): 화면이 쓰는 진짜 저장 함수로 부르고 운영 DB 함수와 같은 결과인지 본다

const held = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => held.client }))

const world = makeWorld(TEST_TODAY)
beforeEach(() => {
  held.client = openTestDemo({ world, packs: [pack] }).client
})

const ALL = { from: '2024-01-01', to: TEST_TODAY }
const ok = <T>(value: T | 'failed'): T => {
  if (value === 'failed') throw new Error('못 읽었다')
  return value
}
const read = async (): Promise<InvInventory> => ok(await loadInventory())
const linesOf = async () => ({ counts: ok(await listCountLines(ALL)), receipts: ok(await listReceipts(ALL)) })
async function addTypo(): Promise<string> {
  const inventory = await read()
  const added = await addItem({ categoryId: inventory.categories[0]!.id, name: '잘못 넣은 물품', unit: '개', minQty: null, expiry: null, vendor: null, unitPrice: null }, null, TEST_TODAY)
  if (typeof added === 'string') throw new Error(added)
  return added.id
}
/** 화면처럼: 기록을 먼저 읽고 그 합계를 함께 보낸다 */
const remove = async (ids: string[], mode: InvDeleteMode) => deleteItems(ids, mode, ok(await itemRecords(ids)).total)
/** 세기와 입고 기록이 모두 있는 물품 */
async function busyItem() {
  const { counts, receipts } = await linesOf()
  const item = (await read()).items.find((one) => !one.hidden && counts.some((line) => line.itemId === one.id) && receipts.some((r) => r.lines.some((line) => line.itemId === one.id)))
  if (!item) throw new Error('기록이 있는 물품이 없다')
  return { item, counts, receipts }
}

describe('AC-18402.3 체험판 물품 지우기', () => {
  it('AC-18402.3: 물품마다 기록 수와 합계가 지어낸 기록과 맞다', async () => {
    const { item, counts, receipts } = await busyItem()
    const typo = await addTypo()
    const got = ok(await itemRecords([item.id, typo]))
    const mine = receipts.flatMap((r) => r.lines.filter((line) => line.itemId === item.id))
    const expected = {
      counts: new Set(counts.filter((line) => line.itemId === item.id).map((line) => line.day)).size,
      receipts: receipts.filter((r) => r.lines.some((line) => line.itemId === item.id)).length,
      amount: mine.reduce((sum, line) => sum + line.amount, 0),
      cares: 0,
    }
    expect(got).toEqual({ items: [{ itemId: item.id, ...expected }], total: expected })
  })

  it('AC-18402.3: 기록 남기기 — 기록 없는 물품만 별칭과 함께 지워지고, 기록 있는 물품은 안 씀이 되며 기록은 그대로다', async () => {
    const { item, counts, receipts } = await busyItem()
    const typo = await addTypo()
    await saveAliases([{ alias: '잘못 읽은 이름', itemId: typo }])
    expect(await remove([typo, item.id], 'keep')).toEqual({ deleted: 1, hidden: 1 })
    const after = (await read()).items
    expect(after.some((one) => one.id === typo)).toBe(false)
    expect(after.find((one) => one.id === item.id)).toEqual({ ...item, hidden: true })
    expect(ok(await listAliases()).some((alias) => alias.itemId === typo)).toBe(false)
    expect(await linesOf()).toEqual({ counts, receipts })
  })

  it('AC-18402.3: 모두 지우기 — 그 물품 줄과 빈 입고만 없어지고 다른 물품 줄은 그대로다', async () => {
    const { item, counts, receipts } = await busyItem()
    expect(await remove([item.id], 'all')).toEqual({ deleted: 1, hidden: 0 })
    const now = await linesOf()
    expect(now.counts).toEqual(counts.filter((line) => line.itemId !== item.id))
    expect(now.receipts).toEqual(receipts.map((r) => ({ ...r, lines: r.lines.filter((line) => line.itemId !== item.id) })).filter((r) => r.lines.length > 0))
    expect((await read()).items.some((one) => one.id === item.id)).toBe(false)
  })

  it('AC-18402.3: 물품을 모두 지우면 세기 날 · 입고 · 별칭도 남지 않고, 없는 번호는 무시한다', async () => {
    const items = (await read()).items.map((one) => one.id)
    expect(await remove([...items, 'no-such-item'], 'all')).toEqual({ deleted: items.length, hidden: 0 })
    expect((await read()).items).toEqual([])
    expect(await linesOf()).toEqual({ counts: [], receipts: [] })
    expect(ok(await listAliases())).toEqual([])
    expect(await remove(items, 'all')).toEqual({ deleted: 0, hidden: 0 })
  })

  it("AC-18402.3: 모두 지우기 때 말한 기록 합계가 지금과 다르면 'changed'이고 아무것도 안 바뀐다", async () => {
    const { item, counts, receipts } = await busyItem()
    const { total } = ok(await itemRecords([item.id]))
    for (const wrong of [{ counts: total.counts - 1 }, { receipts: total.receipts + 1 }, { amount: total.amount + 1 }]) {
      expect(await deleteItems([item.id], 'all', { ...total, ...wrong })).toBe('changed')
    }
    expect(await linesOf()).toEqual({ counts, receipts })
    expect((await read()).items.some((one) => one.id === item.id)).toBe(true)
    expect(await deleteItems([item.id], 'all', total)).toEqual({ deleted: 1, hidden: 0 })
  })
})
