import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { loadBitUse } from '@/lib/storage/inventoryBit'
import { openTestDemo, TEST_TODAY } from '../../helper/kit.test.data'
import { makeWorld } from '../../world'
import { pack } from './index'

// 체험판 재고 비트 처방(specs/inv-bit-out): 지어낸 진료의 처방 줄로 inventory_bit_days · inventory_bit_use를 흉내 낸다

const held = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => held.client }))

const world = makeWorld(TEST_TODAY)
beforeEach(() => {
  held.client = openTestDemo({ world, packs: [pack] }).client
})

describe('체험판 재고 비트 처방', () => {
  it('AC-17703.1 AC-17703.2 올라온 날은 어제까지 날마다, 총투여량은 이어진 물품 코드만 그날 처방 양 × 일수의 합이다', async () => {
    const to = addDays(TEST_TODAY, -1)
    const from = addDays(TEST_TODAY, -30)
    const use = await loadBitUse({ from, to: TEST_TODAY })
    if (use === 'failed') throw new Error('읽기 실패')
    expect(use.days[0]).toBe(from)
    expect(use.days.at(-1)).toBe(to)
    expect(use.days).toHaveLength(30)
    const expected = new Map<string, number>()
    for (let day = from; day <= to; day = addDays(day, 1)) {
      for (const visit of world.visitsOn(day)) {
        for (const order of visit.orders) {
          if (order.code !== 'A15') continue
          expected.set(day, (expected.get(day) ?? 0) + order.qty * Math.max(order.days, 1))
        }
      }
    }
    const lido = use.rows.filter((row) => row.code === 'A15')
    expect(lido.length).toBeGreaterThan(0)
    expect(new Map(lido.map((row) => [row.day, row.qty]))).toEqual(expected)
    expect(use.rows.every((row) => row.qty > 0)).toBe(true)
  })

  it('AC-17703.1 400일이 넘는 기간은 막는다', async () => {
    expect(await loadBitUse({ from: addDays(TEST_TODAY, -400), to: TEST_TODAY })).toBe('failed')
  })
})
