// @vitest-environment jsdom
import { Blob as NodeBlob } from 'node:buffer'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { OFF_PULL, PullContext, type PullHook } from '@/components/uispull/PullContext'
import { OFF_LINK } from '@/components/uispull/UisDoorContext'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { addBitItems, lastCountDay, listBitCodeMonths, listCountLines, listReceiptLines, loadInventory } from '@/lib/storage/inventory'
import { loadBitDays, loadBitUse } from '@/lib/storage/inventoryBit'
import { packBlob } from '@/lib/uispull/blob'
import { localMonths } from '@/lib/uispull/localTest'
import type { InvItem } from '@/types/inventory'
import type { UisIndexBlob } from '@/types/uisPull'
import { createUisLocal } from '@/workers/patients/uisLocal'
import type { UisLocalRequest } from '@/workers/patients/uisMessages'
import { clinicOf, fakeDoor, type FakePort } from '@/workers/uispull/testDoor'
import { InventoryScreen } from './InventoryScreen'

// 의사랑 병원의 재고 '처방으로 나간 양'(spec uis-helper AC-18115.5 · .6): 이 PC 덩이 → Worker → 화면까지 잇는다.
// 도우미 · 서버는 가짜이고 물품 · 코드 · 차트번호는 지어낸 값이다

const TODAY = '2026-12-18'
const nav = vi.hoisted(() => ({ query: '' }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), useSearchParams: () => new URLSearchParams(nav.query) }))
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: vi.fn() }))
vi.mock('@/lib/storage/inventory', () => ({
  loadInventory: vi.fn(), lastCountDay: vi.fn(), listCountLines: vi.fn(), listReceiptLines: vi.fn(), listBitCodeMonths: vi.fn(), addBitItems: vi.fn(), setOrdered: vi.fn(),
}))
vi.mock('@/lib/storage/inventoryBit', () => ({ loadBitUse: vi.fn(), loadBitDays: vi.fn() }))

const item = (over: Partial<InvItem> & Pick<InvItem, 'id' | 'name'>): InvItem => ({
  categoryId: 'c1', unit: '개', sortOrder: 0, minQty: null, qty: 10, lastCountQty: 10, lastCountedAt: '2026-12-12T09:00:00.000Z', expiry: null, vendor: null, unitPrice: null, bitCode: null, hidden: false, orderedAt: null, ...over,
})
const KNEE = item({ id: 'i1', name: '무릎 주사약', bitCode: ' in03 ' })
/** 센 뒤에 자료가 빠진 날(12일)이 있다 */
const PATCH = item({ id: 'i2', name: '파스', bitCode: 'PT01', lastCountedAt: '2026-12-09T09:00:00.000Z', minQty: 20 })
const TAPE = item({ id: 'i3', name: '테이프' })

const made: FakeWorker[] = []
/** 전역 Worker 자리: 메시지를 진짜 처리기로 넘기고 답은 다음 차례에 준다 */
class FakeWorker {
  given = false
  terminate = vi.fn()
  private listeners = new Map<string, Set<(event: Event) => void>>()
  private local = createUisLocal({
    post: (message) => {
      const data = structuredClone(message)
      setTimeout(() => act(() => this.tell('message', new MessageEvent('message', { data }))))
    },
  })
  constructor() {
    made.push(this)
  }
  private tell(type: string, event: Event) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }
  postMessage(message: UisLocalRequest | { type: 'uis-port' }, ports: FakePort[] = []) {
    if (message.type === 'uis-port') this.local.port(ports[0]!)
    else this.local.receive(structuredClone(message))
  }
  addEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener))
  }
  removeEventListener(type: string, listener: (event: Event) => void) {
    this.listeners.get(type)?.delete(listener)
  }
}

let door = fakeDoor({ clinic: clinicOf(TODAY, TODAY) })
let index: UisIndexBlob
const pullOf = (over: Partial<PullHook> = {}): PullHook => ({
  ...OFF_PULL,
  on: true,
  today: TODAY,
  hospitalId: 'h1',
  link: { ...OFF_LINK, state: 'ready' },
  index,
  epoch: 1,
  // 앱 틀(UisPullProvider)처럼 같은 Worker에 같은 통로를 다시 주지 않는다
  attach: (worker) => {
    const one = worker as unknown as FakeWorker
    if (!one.given) one.postMessage({ type: 'uis-port' }, [door.port])
    one.given = true
    return true
  },
  ...over,
})
function show(query: string, pull: PullHook = pullOf()) {
  nav.query = query
  return render(
    <PullContext.Provider value={pull}>
      <InventoryScreen today={TODAY} />
    </PullContext.Provider>,
  )
}
const rowOf = async (name: string) => {
  const cell = (await screen.findAllByText(name)).find((node) => node.closest('tr') !== null)
  return within(cell!.closest('tr')!)
}

beforeEach(async () => {
  vi.stubGlobal('Blob', NodeBlob)
  vi.stubGlobal('Worker', FakeWorker)
  made.length = 0
  const months = localMonths({
    from: '2026-12-01',
    to: '2026-12-17',
    today: TODAY,
    missing: [{ from: '2026-12-12', to: '2026-12-12' }],
    came: { '2026-12-10': [{ chart: '000101', rx: { IN03: 1, PT01: 2 } }], '2026-12-15': [{ chart: '000101', rx: { IN03: 3, PT01: 1 } }] },
  })
  index = { v: 1, at: '2026-12-18 09:10', months: Object.fromEntries(months.map((m) => [m.month, { done: m.done, worked: [] }])) }
  const store = new Map<string, string>([['index', await packBlob(index)]])
  for (const month of months) store.set(`m-${month.month}`, await packBlob(month))
  door = fakeDoor({ clinic: clinicOf(TODAY, TODAY), store })
  vi.mocked(useClinicProfile).mockReturnValue({
    state: 'ready', profile: { ...defaultProfile(), emr: 'uisarang' }, saved: true, signupName: '가짜의원', signupPhone: null, name: '가짜의원', logoDataUrl: null, reload: vi.fn(),
  })
  vi.mocked(loadInventory).mockReset().mockResolvedValue({ categories: [{ id: 'c1', name: '약품', sortOrder: 0 }], items: [KNEE, PATCH, TAPE] })
  vi.mocked(lastCountDay).mockReset().mockResolvedValue('2026-12-12')
  vi.mocked(listCountLines).mockReset().mockResolvedValue([])
  vi.mocked(listReceiptLines).mockReset().mockResolvedValue([])
  vi.mocked(listBitCodeMonths).mockReset().mockResolvedValue([])
  vi.mocked(addBitItems).mockReset().mockResolvedValue('ok')
  vi.mocked(loadBitUse).mockReset()
  vi.mocked(loadBitDays).mockReset()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('AC-18115.5 처방으로 나간 양', () => {
  it("AC-18115.5: 목록에 이 PC 자료로 센 '처방으로 나간 양'과 남았을 수량이 나오고, 빠진 날이 낀 물품은 0이 아니라 모름이다", async () => {
    show('')
    expect(await screen.findByRole('columnheader', { name: '처방으로 나간 양' })).toBeTruthy()
    const knee = await rowOf('무릎 주사약')
    expect(knee.getByText(/−3/)).toBeTruthy()
    expect(knee.getByText('약 7')).toBeTruthy()
    const patch = await rowOf('파스')
    expect(patch.getAllByText('모름')).toHaveLength(2)
    expect((await rowOf('테이프')).queryByText('모름')).toBeNull()
    expect(screen.getByText(/12월 17일까지 불러옴/)).toBeTruthy()
    // 챙길 것(최소 20): 나간 양을 몰라 지금 수량으로 견준 것이라고 말한다
    expect(screen.getByText(/지금 수량 10개 · 처방으로 나간 양 모름/)).toBeTruthy()
    expect(document.body.textContent).not.toContain('비트')
    expect(loadBitUse).not.toHaveBeenCalled()
    expect(loadBitDays).not.toHaveBeenCalled()
  })

  it('AC-18115.5: 소모량 표에서 안 불러온 날은 모름이고, 합계는 아는 만큼 이상이다', async () => {
    show('tool=use')
    const row = await rowOf('무릎 주사약')
    const cells = row.getAllByRole('cell').map((cell) => cell.textContent)
    // 12월 4일 ~ 17일: 10일 1, 12일 모름, 15일 3
    expect(cells.slice(1)).toEqual(['–', '–', '–', '–', '–', '–', '1', '–', '모름', '–', '–', '3', '–', '–', '4 이상'])
    expect(screen.getByText(/모름 = /)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/비트|\?/)
    expect(loadBitUse).not.toHaveBeenCalled()
  })

  it('AC-18115.5: 물품에 이을 코드도 이 PC 자료에서 고른다', async () => {
    const user = userEvent.setup()
    show('')
    await screen.findByRole('columnheader', { name: '처방으로 나간 양' })
    vi.mocked(loadInventory).mockResolvedValue({ categories: [{ id: 'c1', name: '약품', sortOrder: 0 }], items: [TAPE] })
    await user.click(screen.getAllByRole('button', { name: '의사랑 코드에서 고르기' })[0]!)
    const dialog = await screen.findByRole('dialog')
    await user.click(await within(dialog).findByRole('checkbox', { name: '관절강내주사' }))
    await user.click(within(dialog).getByRole('button', { name: '1개 더하기' }))
    await waitFor(() => expect(addBitItems).toHaveBeenCalledWith('c1', [{ code: 'IN03', name: '관절강내주사' }]))
    expect(listBitCodeMonths).not.toHaveBeenCalled()
  })
})

describe('AC-18115.6 의사랑 PC가 아닌 곳의 재고', () => {
  it('AC-18115.6: 나간 양 칸 대신 의사랑 PC에서만 보인다고 알린다. Worker도 서버 읽기도 없다', async () => {
    show('', pullOf({ on: false, epoch: 0, index: null, link: OFF_LINK }))
    expect(await screen.findByText(/처방으로 나간 양은 의사랑 PC에서만 보여요/)).toBeTruthy()
    expect(screen.queryByRole('columnheader', { name: '처방으로 나간 양' })).toBeNull()
    cleanup()
    show('tool=use', pullOf({ epoch: 0, index: null, link: { ...OFF_LINK, state: 'no-helper' } }))
    expect(await screen.findByText(/처방으로 나간 양은 의사랑 PC에서만 보여요/)).toBeTruthy()
    expect(made).toHaveLength(0)
    expect(loadBitUse).not.toHaveBeenCalled()
    expect(loadBitDays).not.toHaveBeenCalled()
  })

  it('AC-18115.5: 아직 불러온 자료가 없으면 자료 불러오기로 안내한다', async () => {
    show('tool=use', pullOf({ epoch: 0, index: { v: 1, at: '', months: {} } }))
    expect(await screen.findByText(/자료 불러오기/)).toBeTruthy()
    expect(made).toHaveLength(0)
  })
})
