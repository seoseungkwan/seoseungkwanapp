// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { deleteItems, itemRecords, lastCountDay, loadInventory } from '@/lib/storage/inventory'
import type { InvCategory, InvInventory, InvItem, InvRecordCounts, InvRecordsRead } from '@/types/inventory'
import { ItemsTool } from './ItemsTool'

// 재고 물품 지우기 (spec inv-item-delete REQ-18403 AC-18403.1~.8, 승인 시안 docs/mockups/inv-item-delete).
// 목록(ItemsTool)에서 고르기 → 확인 창(DeleteItems)까지 진짜로 누른다. 저장 모듈은 가짜다(Supabase에 닿지 않는다). 물품 · 숫자는 지어낸 예시
vi.mock('@/lib/storage/inventory', () => ({
  loadInventory: vi.fn(),
  lastCountDay: vi.fn(),
  saveOrder: vi.fn(),
  updateItem: vi.fn(),
  listAliases: vi.fn(async () => []),
  itemRecords: vi.fn(),
  deleteItems: vi.fn(),
}))
const load = vi.mocked(loadInventory)
const records = vi.mocked(itemRecords)
const remove = vi.mocked(deleteItems)

const CATS: InvCategory[] = [
  { id: 'c-med', name: '약품', sortOrder: 0 },
  { id: 'c-sup', name: '치료 소모품', sortOrder: 1 },
]
const make = (over: Pick<InvItem, 'id' | 'categoryId' | 'name' | 'sortOrder'> & Partial<InvItem>): InvItem => ({
  unit: '개', minQty: null, qty: 0, lastCountQty: null, lastCountedAt: null, expiry: null, vendor: null, unitPrice: null, bitCode: null, hidden: false, orderedAt: null, ...over,
})
const HA = make({ id: 'i-ha', categoryId: 'c-med', name: '히알루론산 주사', sortOrder: 0, qty: 4 })
const COTTON = make({ id: 'i-cot', categoryId: 'c-sup', name: '알코올 솜', unit: '통', sortOrder: 0, qty: 3 })
const COPY = make({ id: 'i-copy', categoryId: 'c-sup', name: '주사기 3cc(중복)', sortOrder: 1 })
const TEST = make({ id: 'i-test', categoryId: 'c-sup', name: '테스트', sortOrder: 2 })
const OLD = make({ id: 'i-old', categoryId: 'c-sup', name: '주사기 5cc', sortOrder: 3, hidden: true })
const DATA: InvInventory = { categories: CATS, items: [HA, COTTON, COPY, TEST, OLD] }

const ZERO: InvRecordCounts = { counts: 0, receipts: 0, amount: 0, cares: 0 }
const read = (items: Record<string, Partial<InvRecordCounts>>, total: Partial<InvRecordCounts> = Object.values(items)[0] ?? {}): InvRecordsRead => ({
  items: Object.entries(items).map(([itemId, counts]) => ({ itemId, ...ZERO, ...counts })),
  total: { ...ZERO, ...total },
})
const COTTON_RECORDS = { counts: 8, receipts: 1, amount: 15000 }
const total = (over: Partial<InvRecordCounts> = {}): InvRecordCounts => ({ ...ZERO, ...over })

beforeEach(() => {
  load.mockResolvedValue(DATA)
  vi.mocked(lastCountDay).mockResolvedValue('2026-12-15')
  records.mockResolvedValue(read({}))
  remove.mockResolvedValue({ deleted: 1, hidden: 0 })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function open(readOnly = false) {
  const onChanged = vi.fn()
  const tool = <ItemsTool today="2026-12-22" alerts={<div data-testid="alerts" />} onChanged={onChanged} />
  render(readOnly ? <ViewingProvider viewing={{ hospitalId: 'h', name: '가짜의원' }}>{tool}</ViewingProvider> : tool)
  await screen.findByRole('heading', { name: '물품 목록' })
  return { onChanged, user: userEvent.setup() }
}
const button = (name: string) => screen.getByRole('button', { name })
const box = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement
const rowNames = () => [...document.querySelectorAll('tr[data-item]')].map((tr) => tr.getAttribute('data-item'))
const checked = () => (screen.getAllByRole('checkbox') as HTMLInputElement[]).filter((one) => one.checked).map((one) => one.getAttribute('aria-label'))

/** [물품 지우기] → 이름마다 고르기 */
async function pick(...names: string[]) {
  const view = await open()
  await view.user.click(button('물품 지우기'))
  for (const name of names) await view.user.click(box(`${name} 고르기`))
  return view
}
/** 고른 뒤 [n개 지우기]로 확인 창까지 */
async function ask(...names: string[]) {
  const view = await pick(...names)
  await view.user.click(button(`${names.length}개 지우기`))
  return { ...view, dialog: await screen.findByRole('alertdialog') }
}
const inside = (dialog: HTMLElement, name: string) => within(dialog).getByRole('button', { name })
const lines = (dialog: HTMLElement) => within(dialog).getAllByRole('listitem').map((li) => [...li.children].map((one) => one.textContent))

describe('AC-18403.1 [물품 지우기] 단추', () => {
  it('AC-18403.1: [물품 더하기] 바로 왼쪽에 있고, 다른 의원을 보는 중이면 없다', async () => {
    await open()
    expect(button('물품 지우기').nextElementSibling).toBe(button('물품 더하기'))
    cleanup()
    await open(true)
    expect(screen.queryByRole('button', { name: '물품 지우기' })).toBeNull()
  })
})

describe('AC-18403.2 고르는 모양', () => {
  it('AC-18403.2: 제목 · 안내 · [취소] · 꺼진 [지우기], 줄과 분류마다 네모 칸, 안 쓰는 물품도 보이고 챙길 것 · 고치기 · 숨긴 물품 줄은 없다', async () => {
    const { user } = await open()
    expect(rowNames()).not.toContain('i-old')
    await user.click(button('물품 지우기'))
    expect(screen.getByRole('heading', { name: '물품 지우기' })).toBeTruthy()
    expect(screen.getByText('지울 물품을 모두 고르세요. 안 쓰는 물품도 함께 보여요. 지우기 전에 한 번 더 물어요.')).toBeTruthy()
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['취소', '지우기'])
    expect((button('지우기') as HTMLButtonElement).disabled).toBe(true)
    expect(rowNames()).toEqual(['i-ha', 'i-cot', 'i-copy', 'i-test', 'i-old'])
    expect(screen.getAllByRole('checkbox').map((one) => one.getAttribute('aria-label'))).toEqual([
      '약품 모두', '히알루론산 주사 고르기', '치료 소모품 모두', '알코올 솜 고르기', '주사기 3cc(중복) 고르기', '테스트 고르기', '주사기 5cc 고르기',
    ])
    expect(checked()).toEqual([])
    expect(screen.queryByTestId('alerts')).toBeNull()
    expect(screen.queryByText(/안 쓰는 물품 1개/)).toBeNull()
    // 머리 칸 수 = 줄 칸 수
    const table = screen.getByRole('table')
    expect(table.querySelectorAll('thead th')).toHaveLength(table.querySelectorAll('tr[data-item]')[0]!.children.length)
    expect(table.querySelector('th[scope="rowgroup"]')!.getAttribute('colspan')).toBe(String(table.querySelectorAll('thead th').length))
  })

  it('AC-18403.2: 네모 칸 · 줄을 누르면 하나씩, 분류 네모는 그 분류 모두를 고르고 풀며, 단추에 개수가 보인다', async () => {
    const { user } = await open()
    await user.click(button('물품 지우기'))
    await user.click(box('알코올 솜 고르기'))
    await user.click(screen.getByText('테스트'))
    expect(checked()).toEqual(['알코올 솜 고르기', '테스트 고르기'])
    expect((button('2개 지우기') as HTMLButtonElement).disabled).toBe(false)
    await user.click(screen.getByText('테스트'))
    expect(checked()).toEqual(['알코올 솜 고르기'])
    await user.click(box('치료 소모품 모두'))
    expect(checked()).toEqual(['치료 소모품 모두', '알코올 솜 고르기', '주사기 3cc(중복) 고르기', '테스트 고르기', '주사기 5cc 고르기'])
    await user.click(box('치료 소모품 모두'))
    expect(checked()).toEqual([])
  })

  it('AC-18403.2: [취소]는 고른 것을 버리고 목록으로 돌아가며, 다시 열면 아무것도 안 골라져 있다', async () => {
    const { user, onChanged } = await pick('알코올 솜')
    await user.click(button('취소'))
    expect(screen.getByRole('heading', { name: '물품 목록' })).toBeTruthy()
    expect(screen.queryAllByRole('checkbox')).toEqual([])
    expect(rowNames()).not.toContain('i-old')
    await user.click(button('물품 지우기'))
    expect(checked()).toEqual([])
    expect(records).not.toHaveBeenCalled()
    expect(onChanged).not.toHaveBeenCalled()
  })
})

describe('AC-18403.3 확인 창', () => {
  it('AC-18403.3: 고른 물품의 기록을 읽어 물품마다 있는 것만 보이고, 초점은 [취소]다', async () => {
    records.mockResolvedValue(read({ 'i-cot': COTTON_RECORDS, 'i-ha': { cares: 2 } }, { ...COTTON_RECORDS, cares: 2 }))
    const { dialog } = await ask('히알루론산 주사', '알코올 솜', '테스트')
    expect(records).toHaveBeenCalledExactlyOnceWith(['i-ha', 'i-cot', 'i-test'])
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(within(dialog).getByRole('heading', { name: '물품 3개를 지울까요?' })).toBeTruthy()
    expect(lines(dialog)).toEqual([
      ['히알루론산 주사', '치료 재료 2곳'],
      ['알코올 솜', '센 기록 8번 · 들어온 기록 1건 15,000원'],
      ['테스트', '기록 없음'],
    ])
    expect(document.activeElement).toBe(inside(dialog, '취소'))
    expect(remove).not.toHaveBeenCalled()
  })

  it('AC-18403.3: 하나만 고르면 제목에 이름이 있고, [취소] · Esc로 닫으면 고른 것은 그대로다', async () => {
    const { user, dialog } = await ask('테스트')
    expect(within(dialog).getByRole('heading', { name: "'테스트' 물품을 지울까요?" })).toBeTruthy()
    await user.click(inside(dialog, '취소'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(checked()).toEqual(['테스트 고르기'])
    await user.click(button('1개 지우기'))
    await screen.findByRole('alertdialog')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(checked()).toEqual(['테스트 고르기'])
    expect(remove).not.toHaveBeenCalled()
  })

  it('AC-18403.3: 기록 읽기가 실패하면 창을 열지 않고 오류 카드이고, 다시 누르면 카드가 사라지고 창이 열린다', async () => {
    records.mockResolvedValueOnce('failed')
    const { user } = await pick('테스트')
    await user.click(button('1개 지우기'))
    expect(await screen.findByText(/물품을 지우지 못했어요/)).toBeTruthy()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await user.click(button('1개 지우기'))
    await screen.findByRole('alertdialog')
    expect(screen.queryByText(/물품을 지우지 못했어요/)).toBeNull()
  })

  it('AC-18403.3: 기록을 읽는 동안 [n개 지우기]는 aria-busy이고 다시 눌러도 한 번만 읽으며, 그사이 [취소]하면 창이 뜨지 않는다', async () => {
    let answer: (value: InvRecordsRead) => void = () => {}
    records.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { user } = await pick('테스트')
    await user.click(button('1개 지우기'))
    expect(button('1개 지우기').getAttribute('aria-busy')).toBe('true')
    await user.click(button('1개 지우기'))
    expect(records).toHaveBeenCalledTimes(1)
    await user.click(button('취소'))
    await act(async () => answer(read({})))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('AC-18403.3 · AC-18403.2 창에 보인 물품만 지운다', () => {
  it('AC-18403.2 · AC-18403.3: 기록을 읽는 동안에는 줄 · 네모 · 분류를 눌러도 고른 것이 바뀌지 않고, 읽은 물품만 창에 보이고 보낸다', async () => {
    let answer: (value: InvRecordsRead) => void = () => {}
    records.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { user } = await pick('주사기 5cc')
    await user.click(button('1개 지우기'))
    await user.click(screen.getByText('알코올 솜'))
    await user.click(box('테스트 고르기'))
    await user.click(box('약품 모두'))
    expect(checked()).toEqual(['주사기 5cc 고르기'])
    await act(async () => answer(read({ 'i-old': COTTON_RECORDS })))
    const dialog = screen.getByRole('alertdialog')
    expect(lines(dialog).map(([name]) => name)).toEqual(['주사기 5cc'])
    await user.click(inside(dialog, '지우기'))
    expect(records).toHaveBeenCalledExactlyOnceWith(['i-old'])
    expect(remove).toHaveBeenCalledExactlyOnceWith(['i-old'], 'all', total(COTTON_RECORDS))
  })
})

describe('AC-18403.4 기록이 없는 물품', () => {
  it("AC-18403.4: 고르기 없이 '지우면 되돌릴 수 없어요.'만 있고, 그사이 생긴 기록을 지우지 않게 'keep'으로 보낸다", async () => {
    const { user, dialog } = await ask('주사기 3cc(중복)', '테스트')
    expect(within(dialog).getByText('지우면 되돌릴 수 없어요.')).toBeTruthy()
    expect(within(dialog).queryAllByRole('radio')).toEqual([])
    await user.click(inside(dialog, '지우기'))
    expect(remove).toHaveBeenCalledExactlyOnceWith(['i-copy', 'i-test'], 'keep', total())
  })
})

describe('AC-18403.5 기록이 있는 물품', () => {
  const radios = (dialog: HTMLElement) => within(dialog).getAllByRole('radio') as HTMLInputElement[]
  const texts = (dialog: HTMLElement) => radios(dialog).map((one) => one.closest('label')!.textContent)

  it("AC-18403.5: 두 가지에서 고르고 처음은 '지난 기록은 남기기'다. 그대로 누르면 'keep'", async () => {
    records.mockResolvedValue(read({ 'i-cot': COTTON_RECORDS }))
    const { user, dialog } = await ask('알코올 솜', '주사기 3cc(중복)', '테스트')
    expect(texts(dialog)).toEqual([
      '지난 기록은 남기기기록이 있는 1개는 목록에서만 빠져요. 지난 구입비와 쓴 양은 그대로이고, 나중에 [다시 쓰기]로 되돌릴 수 있어요.',
      '기록까지 모두 지우기센 기록 8번, 들어온 기록 1건(15,000원)도 지워져요. [달별] 구입비와 [수입지출] 재료비가 그만큼 줄고, 되돌릴 수 없어요.',
    ])
    expect(radios(dialog).map((one) => one.checked)).toEqual([true, false])
    await user.click(inside(dialog, '지우기'))
    expect(remove).toHaveBeenCalledExactlyOnceWith(['i-cot', 'i-copy', 'i-test'], 'keep', total(COTTON_RECORDS))
  })

  it("AC-18403.5: '기록까지 모두 지우기'를 고르면 'all'로 보낸다", async () => {
    records.mockResolvedValue(read({ 'i-cot': COTTON_RECORDS }))
    const { user, dialog } = await ask('알코올 솜')
    expect(texts(dialog)[0]).toContain('이 물품은 목록에서만 빠져요.')
    await user.click(radios(dialog)[1]!)
    expect(radios(dialog).map((one) => one.checked)).toEqual([false, true])
    await user.click(inside(dialog, '지우기'))
    expect(remove).toHaveBeenCalledExactlyOnceWith(['i-cot'], 'all', total(COTTON_RECORDS))
  })

  it.each<[string, Partial<InvRecordCounts>, string]>([
    ['센 기록만', { counts: 2 }, '센 기록 2번도 지워져요. 되돌릴 수 없어요.'],
    ['치료 재료만', { cares: 1 }, "[수입지출] 치료 재료 1곳에서는 '없어진 재료'로 보여요. 되돌릴 수 없어요."],
    [
      '모두',
      { counts: 2, receipts: 3, amount: 1234567, cares: 4 },
      "센 기록 2번, 들어온 기록 3건(1,234,567원)도 지워져요. [수입지출] 치료 재료 4곳에서는 '없어진 재료'로 보여요. [달별] 구입비와 [수입지출] 재료비가 그만큼 줄고, 되돌릴 수 없어요.",
    ],
  ])('AC-18403.5: 모두 지우기 글은 있는 기록만 말한다 — %s', async (_label, counts, text) => {
    records.mockResolvedValue(read({ 'i-cot': counts }))
    const { dialog } = await ask('알코올 솜')
    expect(texts(dialog)[1]).toBe(`기록까지 모두 지우기${text}`)
  })

  it("AC-18403.5: 기록 있는 물품이 모두 이미 '안 씀'이면 고르기 없이 모두 지운다는 글만 있고 'all'로 보낸다", async () => {
    records.mockResolvedValue(read({ 'i-old': COTTON_RECORDS }))
    const { user, dialog } = await ask('테스트', '주사기 5cc')
    expect(within(dialog).queryAllByRole('radio')).toEqual([])
    expect(within(dialog).getByText('센 기록 8번, 들어온 기록 1건(15,000원)도 지워져요. [달별] 구입비와 [수입지출] 재료비가 그만큼 줄고, 되돌릴 수 없어요.')).toBeTruthy()
    await user.click(inside(dialog, '지우기'))
    expect(remove).toHaveBeenCalledExactlyOnceWith(['i-test', 'i-old'], 'all', total(COTTON_RECORDS))
  })
})

describe('AC-18403.6 지운 뒤', () => {
  it.each([
    [{ deleted: 2, hidden: 0 }, '물품 2개를 지웠어요.'],
    [{ deleted: 2, hidden: 1 }, "물품 2개를 지웠어요. 기록이 있는 1개는 '안 씀'으로 옮겼어요."],
    [{ deleted: 0, hidden: 1 }, "기록이 있는 1개는 '안 씀'으로 옮겼어요."],
    [{ deleted: 0, hidden: 0 }, '이미 지워진 물품이에요.'],
  ])('AC-18403.6: %o이면 창이 닫히고 목록 모양에서 "%s"를 보이며 다시 읽고 화면에 알린다', async (answer, text) => {
    remove.mockResolvedValue(answer)
    const { user, dialog, onChanged } = await ask('테스트')
    load.mockResolvedValue({ categories: CATS, items: [HA, COTTON] })
    await user.click(inside(dialog, '지우기'))
    await waitFor(() => expect(rowNames()).toEqual(['i-ha', 'i-cot']))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByRole('heading', { name: '물품 목록' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(text)
    expect(load).toHaveBeenCalledTimes(2)
    expect(onChanged).toHaveBeenCalledTimes(1)
  })

  it('AC-18403.6: 물품을 모두 지우면 빈 상태 화면이고 그 위에 알림이 있다', async () => {
    const { user, dialog } = await ask('테스트')
    load.mockResolvedValue({ categories: CATS, items: [] })
    await user.click(inside(dialog, '지우기'))
    const heading = await screen.findByRole('heading', { name: '아직 물품이 없어요' })
    expect(screen.getByRole('status').textContent).toBe('물품 1개를 지웠어요.')
    expect(screen.getByRole('status').compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('AC-18403.7 지우기 실패 · 보내는 동안', () => {
  it('AC-18403.7: 실패하면 창은 열린 채 알림 글이고 목록은 그대로이며, 다시 눌러 성공하면 닫힌다', async () => {
    remove.mockResolvedValueOnce('failed')
    const { user, dialog, onChanged } = await ask('테스트')
    await user.click(inside(dialog, '지우기'))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('지우지 못했어요. 다시 눌러 주세요')
    expect(load).toHaveBeenCalledTimes(1)
    expect(onChanged).not.toHaveBeenCalled()
    await user.click(inside(dialog, '지우기'))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(remove).toHaveBeenCalledTimes(2)
  })

  it('AC-18403.7: 보내는 동안 [지우기]는 aria-busy이고 한 번만 보내며, [취소] · Esc로 닫히지 않는다', async () => {
    let answer: (value: { deleted: number; hidden: number }) => void = () => {}
    remove.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    const { user, dialog } = await ask('테스트')
    await user.click(inside(dialog, '지우기'))
    expect(inside(dialog, '지우기').getAttribute('aria-busy')).toBe('true')
    await user.click(inside(dialog, '지우기'))
    await user.keyboard('{Escape}')
    expect((inside(dialog, '취소') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('alertdialog')).toBe(dialog)
    expect(remove).toHaveBeenCalledTimes(1)
    await act(async () => answer({ deleted: 1, hidden: 0 }))
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('AC-18403.8 그사이 기록이 바뀜', () => {
  const NEW_RECORDS = { counts: 9, receipts: 2, amount: 20000 }
  const CHANGED = '그사이 기록이 바뀌었어요. 바뀐 기록을 보고 다시 눌러 주세요'

  it('AC-18403.8: 지우지 않고 다시 읽은 기록과 안내를 보이며, 다시 누르면 새 기록으로 보낸다', async () => {
    records.mockResolvedValueOnce(read({ 'i-cot': COTTON_RECORDS })).mockResolvedValueOnce(read({ 'i-cot': NEW_RECORDS }))
    remove.mockResolvedValueOnce('changed')
    const { user, dialog, onChanged } = await ask('알코올 솜')
    await user.click(within(dialog).getAllByRole('radio')[1]!)
    await user.click(inside(dialog, '지우기'))
    expect((await within(dialog).findByRole('alert')).textContent).toBe(CHANGED)
    expect(lines(dialog)).toEqual([['알코올 솜', '센 기록 9번 · 들어온 기록 2건 20,000원']])
    expect(within(dialog).getByText(/센 기록 9번, 들어온 기록 2건\(20,000원\)도 지워져요/)).toBeTruthy()
    expect((within(dialog).getAllByRole('radio')[1] as HTMLInputElement).checked).toBe(true)
    expect(onChanged).not.toHaveBeenCalled()
    await user.click(inside(dialog, '지우기'))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    expect(records.mock.calls).toEqual([[['i-cot']], [['i-cot']]])
    expect(remove.mock.calls).toEqual([[['i-cot'], 'all', total(COTTON_RECORDS)], [['i-cot'], 'all', total(NEW_RECORDS)]])
  })

  it("AC-18403.8: 고르기 없이 모두 지우기였는데 쓰는 물품에 기록이 생겼으면 고르기가 나오고 처음은 '지난 기록은 남기기'다", async () => {
    records
      .mockResolvedValueOnce(read({ 'i-old': COTTON_RECORDS }))
      .mockResolvedValueOnce(read({ 'i-old': COTTON_RECORDS, 'i-test': { counts: 1 } }, NEW_RECORDS))
    remove.mockResolvedValueOnce('changed')
    const { user, dialog } = await ask('테스트', '주사기 5cc')
    await user.click(inside(dialog, '지우기'))
    await within(dialog).findByText(CHANGED)
    expect((within(dialog).getAllByRole('radio') as HTMLInputElement[]).map((one) => one.checked)).toEqual([true, false])
    await user.click(inside(dialog, '지우기'))
    expect(remove).toHaveBeenLastCalledWith(['i-test', 'i-old'], 'keep', total(NEW_RECORDS))
  })

  it('AC-18403.8: 다시 읽기가 실패하면 창은 열린 채 실패 글이고, 다시 누르면 옛 합계로 보내 DB가 또 막는다', async () => {
    records.mockResolvedValueOnce(read({ 'i-old': COTTON_RECORDS })).mockResolvedValueOnce('failed')
    remove.mockResolvedValueOnce('changed')
    const { user, dialog } = await ask('주사기 5cc')
    await user.click(inside(dialog, '지우기'))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('지우지 못했어요. 다시 눌러 주세요')
    expect(lines(dialog)).toEqual([['주사기 5cc', '센 기록 8번 · 들어온 기록 1건 15,000원']])
    await user.click(inside(dialog, '지우기'))
    expect(remove).toHaveBeenLastCalledWith(['i-old'], 'all', total(COTTON_RECORDS))
  })
})
