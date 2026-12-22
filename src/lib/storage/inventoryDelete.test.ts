// 재고 물품 지우기 브라우저 저장 (specs/inv-item-delete TASK-2, REQ-18402 · AC-18402.1 · AC-18402.2, design.md 2절). 실제 Supabase에 붙지 않는다.
// 가짜 클라이언트가 DB 함수(rpc)와 사진 저장소에 무엇이 어떤 차례로 나갔는지 적어 둔다. DB 함수 셈은 supabase/invItemDelete.rls.test.ts가 본다
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DELETE_ITEMS_MAX, type InvDeleteMode } from '@/types/inventory'
import { deleteItems, itemRecords } from './inventory'

const { supabaseBrowser } = vi.hoisted(() => ({ supabaseBrowser: vi.fn() }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))

const SECRET = 'secret detail' // 서버 답에 섞여 온 글자. 밖으로 나가면 안 된다
const RAW_ERROR = { code: '42501', message: `boom (${SECRET})`, details: SECRET, hint: SECRET }
const CONSOLE_METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const
const ITEM_1 = '10000000-0000-4000-8000-000000000001'
const ITEM_2 = '10000000-0000-4000-8000-000000000002'
const HOSPITAL = '11111111-2222-4333-8444-555555555555'
const PHOTOS = ['eeeeeeee-0000-4000-8000-00000000000e', 'eeeeeeee-0000-4000-8000-00000000000f'].map((id) => `${HOSPITAL}/${id}.jpg`)

type Reply = { data?: unknown; error?: unknown }
type Call = { fn: string; args: unknown } | { bucket: string; paths: unknown }

function fakeClient(reply: () => Reply, storage: () => Reply = () => ({ data: [] })) {
  const calls: Call[] = []
  const answer = async (make: () => Reply) => {
    const { data = null, error = null } = make()
    return { data, error }
  }
  supabaseBrowser.mockReturnValue({
    rpc: (fn: string, args: unknown) => {
      calls.push({ fn, args })
      return answer(reply)
    },
    storage: {
      from: (bucket: string) => ({
        remove: (paths: unknown) => {
          calls.push({ bucket, paths })
          return answer(storage)
        },
      }),
    },
  })
  return calls
}
const throwing = (): Reply => {
  throw new Error(SECRET)
}

beforeEach(() => {
  for (const method of CONSOLE_METHODS) vi.spyOn(console, method).mockImplementation(() => {})
})
afterEach(() => {
  for (const method of CONSOLE_METHODS) expect(console[method], method).not.toHaveBeenCalled()
  vi.restoreAllMocks()
  supabaseBrowser.mockReset()
})

const LINE = { item_id: ITEM_1, counts: 8, receipts: 1, amount: 15000, cares: 2 }
const TOTAL = { item_id: null, counts: 8, receipts: 1, amount: 15000, cares: 2 }

describe('AC-18402.1 itemRecords', () => {
  it('AC-18402.1: inventory_item_records를 한 번 부르고 물품 줄과 합계를 앱 모양으로 준다(줄 차례와 상관없다)', async () => {
    const calls = fakeClient(() => ({ data: [TOTAL, LINE] }))
    expect(await itemRecords([ITEM_1, ITEM_2])).toEqual({
      items: [{ itemId: ITEM_1, counts: 8, receipts: 1, amount: 15000, cares: 2 }],
      total: { counts: 8, receipts: 1, amount: 15000, cares: 2 },
    })
    expect(calls).toEqual([{ fn: 'inventory_item_records', args: { p_ids: [ITEM_1, ITEM_2] } }])
  })

  it('AC-18402.1: 기록이 없으면 빈 목록과 0뿐인 합계다', async () => {
    const zero = { counts: 0, receipts: 0, amount: 0, cares: 0 }
    fakeClient(() => ({ data: [{ item_id: null, ...zero }] }))
    expect(await itemRecords([ITEM_1])).toEqual({ items: [], total: zero })
  })

  it.each<[string, unknown]>([
    ['목록이 아님', { ...TOTAL }],
    ['합계 줄이 없음', [LINE]],
    ['수가 글자', [TOTAL, { ...LINE, counts: '8' }]],
    ['금액이 없음', [TOTAL, { ...LINE, amount: null }]],
    ['음수', [{ ...TOTAL, receipts: -1 }, LINE]],
    ['치료 수가 없음', [TOTAL, { item_id: ITEM_1, counts: 8, receipts: 1, amount: 0 }]],
  ])("AC-18402.1: 답이 틀린 모양(%s)이면 'failed'다(기록이 없다고 잘못 말하지 않는다)", async (_label, data) => {
    fakeClient(() => ({ data }))
    expect(await itemRecords([ITEM_1])).toBe('failed')
  })
})

describe('AC-18402.2 deleteItems', () => {
  it('AC-18402.2: delete_inventory_items 한 번 → 돌려받은 사진 파일 지우기 → 수를 준다', async () => {
    const calls = fakeClient(() => ({ data: { deleted: 2, hidden: 1, photos: PHOTOS } }))
    expect(await deleteItems([ITEM_1, ITEM_2], 'all')).toEqual({ deleted: 2, hidden: 1 })
    expect(calls).toEqual([
      { fn: 'delete_inventory_items', args: { p_ids: [ITEM_1, ITEM_2], p_mode: 'all' } },
      { bucket: 'inventory-photos', paths: PHOTOS },
    ])
  })

  it('AC-18402.2: 지울 사진이 없으면 사진 저장소를 부르지 않는다', async () => {
    const calls = fakeClient(() => ({ data: { deleted: 1, hidden: 0, photos: [] } }))
    expect(await deleteItems([ITEM_1], 'keep')).toEqual({ deleted: 1, hidden: 0 })
    expect(calls).toHaveLength(1)
  })

  it('AC-18402.2: 사진 지우기가 실패해도(오류 답 · 예외) 성공이다', async () => {
    for (const storage of [() => ({ error: RAW_ERROR }), throwing]) {
      fakeClient(() => ({ data: { deleted: 1, hidden: 0, photos: PHOTOS } }), storage)
      expect(await deleteItems([ITEM_1], 'all')).toEqual({ deleted: 1, hidden: 0 })
    }
  })

  it.each<[string, unknown]>([
    ['null', null],
    ['수가 없음', { deleted: 1, photos: [] }],
    ['수가 글자', { deleted: '1', hidden: 0, photos: [] }],
  ])("AC-18402.2: 답이 틀린 모양(%s)이면 'failed'다", async (_label, data) => {
    fakeClient(() => ({ data }))
    expect(await deleteItems([ITEM_1], 'keep')).toBe('failed')
  })
})

describe('AC-18402.1 · AC-18402.2 보내지 않는 값 · 실패', () => {
  const many = Array.from({ length: DELETE_ITEMS_MAX + 1 }, (_, i) => `id-${i}`)
  it.each<[string, unknown]>([
    ['빈 목록', []],
    ['목록이 아님', ITEM_1],
    ['빈 번호', [ITEM_1, '']],
    ['5,000개 넘음', many],
  ])("AC-18402.1 · AC-18402.2: %s이면 보내지 않고 'failed'다", async (_label, ids) => {
    const calls = fakeClient(() => ({ data: null }))
    expect(await itemRecords(ids as string[])).toBe('failed')
    expect(await deleteItems(ids as string[], 'keep')).toBe('failed')
    expect(calls).toEqual([])
  })

  it("AC-18402.2: 모르는 방식이면 보내지 않고 'failed'다", async () => {
    const calls = fakeClient(() => ({ data: null }))
    expect(await deleteItems([ITEM_1], 'hide' as InvDeleteMode)).toBe('failed')
    expect(calls).toEqual([])
  })

  it("AC-18402.1 · AC-18402.2: 오류 답 · 예외 · 클라이언트 실패는 'failed'이고 서버 글을 내지 않는다", async () => {
    const broken = [
      () => void fakeClient(() => ({ data: { deleted: 1, hidden: 0, photos: [] }, error: RAW_ERROR })),
      () => void fakeClient(throwing),
      () =>
        void supabaseBrowser.mockImplementation(() => {
          throw new Error(SECRET)
        }),
    ]
    for (const setup of broken) {
      setup()
      expect(await itemRecords([ITEM_1])).toBe('failed')
      expect(await deleteItems([ITEM_1], 'all')).toBe('failed')
    }
  })
})
