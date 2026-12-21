// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { eachDay } from '@/lib/analytics/dates'
import type { BitUse, BitUseRow } from '@/lib/inventory/bitUse'
import { lastCountDay, listCountLines, listReceiptLines, loadInventory } from '@/lib/storage/inventory'
import { loadBitDays, loadBitUse } from '@/lib/storage/inventoryBit'
import type { InvCategory, InvCountLine, InvInventory, InvItem } from '@/types/inventory'
import { AlertBar } from './AlertBar'
import { CountTool } from './CountTool'
import { ItemsTool } from './ItemsTool'
import { MonthlyTool } from './MonthlyTool'

// 재고 목록 · 챙길 것 · 세기 · 달별의 비트 모양 (spec inv-bit-out REQ-17703 AC-17703.4 · REQ-17704 AC-17704.1~.6, design.md §5 · §6, 시안 docs/mockups/inv-bit-out/new-list · new-count · new-month).
// 화면 부품은 진짜, 저장 모듈(재고 · 비트 처방 읽기)만 가짜다(Supabase에 닿지 않는다). 셈은 진짜 lib/inventory/bitUse다.
// 물품 · 코드 · 숫자는 모두 지어낸 값이다. 오늘은 2026-11-21(토), 비트 처방은 11월 20일까지 올라왔다

vi.mock('@/lib/storage/inventory', () => ({
  loadInventory: vi.fn(),
  lastCountDay: vi.fn(),
  listCountLines: vi.fn(),
  listReceiptLines: vi.fn(),
  setOrdered: vi.fn(),
  saveCount: vi.fn(),
  saveOrder: vi.fn(),
  updateItem: vi.fn(),
}))
vi.mock('@/lib/storage/inventoryBit', () => ({ loadBitUse: vi.fn(), loadBitDays: vi.fn() }))
vi.mock('@/components/clinic/useClinicProfile', () => ({
  useClinicProfile: () => ({ state: 'ready', name: '가짜정형외과의원', logoDataUrl: null, reload: () => undefined }),
}))

const load = vi.mocked(loadInventory)
const bitUse = vi.mocked(loadBitUse)
const bitDays = vi.mocked(loadBitDays)

const TODAY = '2026-11-21'
const MINUS = '\u2212'
const DASH = '\u2013'
const COUNTED = '2026-11-14T01:00:00.000Z' // 한국 11월 14일(토) 10시

const CATS: InvCategory[] = [
  { id: 'c-ort', name: '보조기·깁스', sortOrder: 2 },
  { id: 'c-med', name: '약품', sortOrder: 0 },
  { id: 'c-sup', name: '치료 소모품', sortOrder: 1 },
]
type Need = Pick<InvItem, 'id' | 'categoryId' | 'name' | 'unit' | 'qty' | 'sortOrder'>
const make = (over: Need & Partial<InvItem>): InvItem => ({
  minQty: null,
  lastCountQty: over.qty,
  lastCountedAt: COUNTED,
  expiry: null,
  vendor: null,
  unitPrice: null,
  bitCode: null,
  hidden: false,
  orderedAt: null,
  ...over,
})
const ITEMS: InvItem[] = [
  make({ id: 'i-ha', categoryId: 'c-med', name: '히알루론산 주사 2mL', unit: '개', qty: 4, minQty: 10, sortOrder: 0, bitCode: 'XH0201', vendor: '한빛약품' }),
  make({ id: 'i-lido', categoryId: 'c-med', name: '리도카인 주사 2% 20mL', unit: '병', qty: 26, minQty: 10, sortOrder: 1, bitCode: ' lido20 ', expiry: '2026-12-05' }),
  make({ id: 'i-tri', categoryId: 'c-med', name: '트리암시놀론 주사 40mg', unit: '병', qty: 15, lastCountQty: 5, minQty: 5, sortOrder: 2, bitCode: 'TRI40' }),
  make({ id: 'i-syr', categoryId: 'c-sup', name: '주사기 3cc', unit: '개', qty: 40, minQty: 100, sortOrder: 0 }),
  make({ id: 'i-gel', categoryId: 'c-sup', name: '알코올 솜', unit: '통', qty: 3, minQty: 4, sortOrder: 1 }),
  make({ id: 'i-band', categoryId: 'c-ort', name: '압박 붕대 3인치', unit: '개', qty: 30, minQty: 20, sortOrder: 0, bitCode: 'BAND3' }),
  make({ id: 'i-wrist', categoryId: 'c-ort', name: '손목 보조기 M', unit: '개', qty: 6, lastCountQty: null, lastCountedAt: null, sortOrder: 1, bitCode: 'WRIST' }),
  make({ id: 'i-old', categoryId: 'c-ort', name: '옛 패치', unit: '봉', qty: 9, sortOrder: 2, bitCode: 'OLD', hidden: true }),
]
const DATA: InvInventory = { categories: CATS, items: ITEMS }
const PLAIN: InvInventory = { categories: CATS, items: ITEMS.map((it) => ({ ...it, bitCode: null })) }

const row = (day: string, code: string, qty: number): BitUseRow => ({ day, code, qty })
// 11/14 세기 뒤: 히알루론산 2 · 리도카인 3.4 · 압박 붕대 11 · 손목 보조기 2(센 적 없음) · 트리암시놀론 0
const LIST_USE: BitUse = {
  days: eachDay({ from: '2026-11-15', to: '2026-11-20' }),
  rows: [
    row('2026-11-15', 'XH0201', 1),
    row('2026-11-16', 'LIDO20', 1.4),
    row('2026-11-16', 'WRIST', 2),
    row('2026-11-17', 'BAND3', 5),
    row('2026-11-18', 'xh0201', 1),
    row('2026-11-19', 'LIDO20', 2),
    row('2026-11-20', 'BAND3', 6),
  ],
}

beforeEach(() => {
  load.mockReset().mockResolvedValue(DATA)
  vi.mocked(lastCountDay).mockReset().mockResolvedValue('2026-11-14')
  vi.mocked(listCountLines).mockReset().mockResolvedValue([])
  vi.mocked(listReceiptLines).mockReset().mockResolvedValue([])
  bitUse.mockReset().mockResolvedValue(LIST_USE)
  bitDays.mockReset().mockResolvedValue(LIST_USE.days)
})
afterEach(() => {
  cleanup()
})

const view = (node: ReactNode, readOnly = false) =>
  render(readOnly ? <ViewingProvider viewing={{ hospitalId: '00000000-0000-4000-8000-0000000000a1', name: '가짜하늘정형외과의원' }}>{node}</ViewingProvider> : node)
const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
// 머리 줄(thead)의 칸만 — 분류 머리(colgroup)는 빼고
const heads = (table: HTMLElement) => within(table.querySelector('thead')!).getAllByRole('columnheader').map((th) => th.textContent)
const rowOf = (name: string) => {
  const tr = screen.getByText(name, { selector: 'td' }).closest('tr')
  if (tr === null) throw new Error(`${name} 줄 없음`)
  return tr
}
const cells = (name: string) => within(rowOf(name)).getAllByRole('cell').map((td) => td.textContent)

async function openItems(readOnly = false) {
  view(<ItemsTool today={TODAY} />, readOnly)
  await screen.findByRole('heading', { name: '물품 목록' })
  return screen.getByRole('table')
}

describe('AC-17704.1·AC-17704.2 목록 표 (시안 new-list)', () => {
  it("AC-17704.1: '지금 수량' 자리에 '세기 + 들어옴' · '비트 처방' · '남았을 수량' 칸 셋이 있다", async () => {
    const table = await openItems()
    expect(heads(table)).toEqual(['물품 이름', '세기 + 들어옴', '비트 처방', '남았을 수량', '최소 수량', '가장 빠른 유통기한', '거래처', '단가', '상태', '고치기'])
    expect(bitUse).toHaveBeenCalledExactlyOnceWith({ from: '2026-11-15', to: TODAY })
  })

  it('AC-17704.1: 비트 처방은 이어진 물품만 −N단위(0이면 0), 남았을 수량은 비트 처방이 0보다 크면 약 N단위', async () => {
    await openItems()
    expect(cells('히알루론산 주사 2mL').slice(1, 4)).toEqual(['4개', `${MINUS}2개`, '약 2개'])
    expect(cells('리도카인 주사 2% 20mL').slice(1, 4)).toEqual(['26병', `${MINUS}3.4병`, '약 22병'])
    expect(cells('트리암시놀론 주사 40mg').slice(1, 4)).toEqual(['15병', '0', '15병'])
    expect(cells('압박 붕대 3인치').slice(1, 4)).toEqual(['30개', `${MINUS}11개`, '약 19개'])
    // 이어지지 않음 · 세기 날 없음은 –
    expect(cells('주사기 3cc').slice(1, 4)).toEqual(['40개', DASH, '40개'])
    expect(cells('손목 보조기 M').slice(1, 4)).toEqual(['6개', DASH, '6개'])
  })

  it('AC-17704.1: 비트 처방 칸은 오른쪽 맞춤 ink-2, 단위는 작은 흐린 글, 남았을 수량 숫자는 굵게', async () => {
    await openItems()
    const [, plus, out, left] = within(rowOf('리도카인 주사 2% 20mL')).getAllByRole('cell')
    for (const td of [plus!, out!]) {
      expect(tokens(td)).toEqual(expect.arrayContaining(['text-right', 'tabular-nums', 'text-ink-2']))
      expect(tokens(td)).not.toContain('text-ink')
    }
    expect(tokens(out!.querySelector('span')!)).toEqual(expect.arrayContaining(['text-caption', 'text-muted']))
    expect(tokens(within(left!).getByText('약 22'))).toContain('font-semibold')
  })

  it('AC-17704.2: 표 위 설명 = 지금 글 앞 두 마디 + 남았을 수량 식(마지막 올라온 날까지, 원외처방 뺌)', async () => {
    await openItems()
    expect(
      screen.getByText(`7개 · 마지막 세기 11월 14일(토) · 남았을 수량 = 마지막 세기 + 그 뒤 들어온 것 ${MINUS} 그 뒤 비트 처방 총투여량(11월 20일까지, 원외처방 뺌)`),
    ).toBeTruthy()
  })

  it('AC-17704.2: 이어진 물품을 모두 오늘 셌어도 마지막 올라온 날은 400일에서 찾아 11월 20일까지라고 보인다(읽는 기간에 올라온 날이 없음)', async () => {
    const inventory = await load()
    if (inventory === 'failed') throw new Error('가짜 재고')
    load.mockResolvedValue({ ...inventory, items: inventory.items.map((it) => (it.lastCountedAt === null ? it : { ...it, lastCountedAt: '2026-11-21T01:00:00.000Z' })) })
    bitUse.mockResolvedValue({ days: [], rows: [] })
    await openItems()
    expect(bitUse).toHaveBeenCalledExactlyOnceWith({ from: TODAY, to: TODAY })
    expect(bitDays).toHaveBeenCalledExactlyOnceWith({ from: '2025-10-18', to: TODAY })
    expect(screen.getByText(/그 뒤 비트 처방 총투여량\(11월 20일까지, 원외처방 뺌\)$/)).toBeTruthy()
    expect(cells('히알루론산 주사 2mL').slice(1, 4)).toEqual(['4개', '0', '4개'])
  })

  it('AC-17703.4: 올라온 날만 못 읽으면 비트 처방 칸은 모두 –, 남았을 수량은 지금 수량', async () => {
    bitDays.mockResolvedValue('failed')
    await openItems()
    expect(cells('히알루론산 주사 2mL').slice(1, 4)).toEqual(['4개', DASH, '4개'])
  })

  it("AC-17704.2: 올라온 날이 없으면 '(아직 안 올라옴, 원외처방 뺌)', 비트 처방은 0", async () => {
    bitUse.mockResolvedValue({ days: [], rows: [] })
    bitDays.mockResolvedValue([])
    await openItems()
    expect(screen.getByText(`7개 · 마지막 세기 11월 14일(토) · 남았을 수량 = 마지막 세기 + 그 뒤 들어온 것 ${MINUS} 그 뒤 비트 처방 총투여량(아직 안 올라옴, 원외처방 뺌)`)).toBeTruthy()
    expect(cells('히알루론산 주사 2mL').slice(1, 4)).toEqual(['4개', '0', '4개'])
  })

  it('AC-17704.3: 목록 상태 칩도 남았을 수량으로 주문하세요를 정한다', async () => {
    await openItems()
    expect(cells('압박 붕대 3인치')[8]).toBe('주문하세요')
    expect(cells('리도카인 주사 2% 20mL')[8]).toBe('기한 가까움')
  })

  it('AC-17704.1: 다른 의원을 보는 중(읽기만)에도 같은 함수로 읽어 같은 칸을 보인다', async () => {
    await openItems(true)
    expect(bitUse).toHaveBeenCalledExactlyOnceWith({ from: '2026-11-15', to: TODAY })
    expect(cells('리도카인 주사 2% 20mL').slice(1, 4)).toEqual(['26병', `${MINUS}3.4병`, '약 22병'])
  })
})

describe('AC-17704.3 챙길 것 (시안 new-list)', () => {
  async function openAlerts() {
    view(<AlertBar today={TODAY} />)
    await screen.findByText(/주문하세요 \d/)
    return within(screen.getByRole('list'))
      .getAllByRole('listitem')
      .map((li) => [...li.children].map((child) => child.textContent))
  }

  it('AC-17704.3: 지금 수량 대신 남았을 수량을 최소 수량과 견주고, 알림 글은 남았을 수량 · 뺀 비트 처방이다', async () => {
    const rows = await openAlerts()
    expect(rows.map(([chip, name, text]) => [chip, name, text])).toEqual([
      ['주문하세요', '히알루론산 주사 2mL', '남았을 수량 약 2개 · 비트 처방 2개 뺌 · 최소 10'],
      ['주문하세요', '주사기 3cc', '남았을 수량 40개 · 최소 100'],
      ['주문하세요', '알코올 솜', '남았을 수량 3통 · 최소 4'],
      ['주문하세요', '압박 붕대 3인치', '남았을 수량 약 19개 · 비트 처방 11개 뺌 · 최소 20'],
      ['기한 가까움', '리도카인 주사 2% 20mL', '기한 12월 5일 · 14일 남음 · 남았을 수량 약 22병 · 비트 처방 3.4병 뺌'],
    ])
    expect(screen.getByText('주문하세요 4')).toBeTruthy()
  })

  it('AC-17703.4: 못 읽으면 비트 모양이어도 남았을 수량 = 지금 수량(압박 붕대는 주문하세요가 아니다)', async () => {
    bitUse.mockResolvedValue('failed')
    const rows = await openAlerts()
    expect(rows.map(([, name, text]) => [name, text])).toEqual([
      ['히알루론산 주사 2mL', '남았을 수량 4개 · 최소 10'],
      ['주사기 3cc', '남았을 수량 40개 · 최소 100'],
      ['알코올 솜', '남았을 수량 3통 · 최소 4'],
      ['리도카인 주사 2% 20mL', '기한 12월 5일 · 14일 남음 · 남았을 수량 26병'],
    ])
  })

  it('AC-17704.6: 비트 모양이 아니면 지금 글 그대로이고 비트 처방을 읽지 않는다', async () => {
    load.mockResolvedValue(PLAIN)
    const rows = await openAlerts()
    expect(rows.map(([, name, text]) => [name, text])).toEqual([
      ['히알루론산 주사 2mL', '남은 4개 · 최소 10'],
      ['주사기 3cc', '남은 40개 · 최소 100'],
      ['알코올 솜', '남은 3통 · 최소 4'],
      ['리도카인 주사 2% 20mL', '기한 12월 5일 · 14일 남음 · 남은 26병'],
    ])
    expect(bitUse).not.toHaveBeenCalled()
  })
})

describe('AC-17704.4 세기 표 (시안 new-count)', () => {
  async function openCount() {
    view(<CountTool today={TODAY} />)
    await screen.findByRole('heading', { name: '수량 세기' })
    return screen.getByRole('table')
  }

  it("AC-17704.4: '그 뒤 들어옴' 뒤에 '비트 처방' · '남았을 수량' 칸, 값은 목록과 같다", async () => {
    const table = await openCount()
    expect(heads(table)).toEqual(['물품 이름', '단위', '지난 수량 (11/14)', '그 뒤 들어옴', '비트 처방', '남았을 수량', '센 수량', '가장 빠른 유통기한'])
    expect(cells('히알루론산 주사 2mL').slice(0, 6)).toEqual(['히알루론산 주사 2mL', '개', '4', DASH, `${MINUS}2개`, '약 2개'])
    expect(cells('트리암시놀론 주사 40mg').slice(2, 6)).toEqual(['5', '+10', '0', '15병'])
    expect(cells('주사기 3cc').slice(4, 6)).toEqual([DASH, '40개'])
    const group = within(table).getByRole('columnheader', { name: /^약품/ })
    expect(group.getAttribute('colspan')).toBe('8')
  })

  it("AC-17704.4: 빈 칸 '그대로'와 센 수량 칸은 그대로다", async () => {
    await openCount()
    const input = screen.getByRole('textbox', { name: '히알루론산 주사 2mL 센 수량' }) as HTMLInputElement
    expect(input.placeholder).toBe('그대로')
  })

  it('AC-17703.4: 못 읽으면 비트 처방 –, 남았을 수량 = 지금 수량', async () => {
    bitUse.mockResolvedValue('failed')
    await openCount()
    expect(cells('리도카인 주사 2% 20mL').slice(4, 6)).toEqual([DASH, '26병'])
  })
})

describe('AC-17704.5 달별 물품별 쓴 양 · 구입비 (시안 new-month)', () => {
  const count = (itemId: string, day: string, qty: number): InvCountLine => ({ itemId, day, savedAt: `${day}T01:00:00+00:00`, qty })
  // 11월 쓴 양: 히알루론산 14(40→33→26), 리도카인 8, 트리암시놀론 4, 주사기 20
  const COUNTS = [
    count('i-ha', '2026-10-31', 40),
    count('i-ha', '2026-11-07', 33),
    count('i-ha', '2026-11-14', 26),
    count('i-lido', '2026-10-31', 30),
    count('i-lido', '2026-11-14', 22),
    count('i-tri', '2026-11-07', 10),
    count('i-tri', '2026-11-14', 6),
    count('i-syr', '2026-11-07', 50),
    count('i-syr', '2026-11-14', 30),
  ]
  const MONTH_ROWS = [row('2026-10-31', 'XH0201', 99), row('2026-11-03', 'XH0201', 6), row('2026-11-10', 'XH0201', 7), row('2026-11-05', 'LIDO20', 6.2), row('2026-11-10', 'TRI40', 4)]
  const monthUse = (days = eachDay({ from: '2026-08-27', to: '2026-11-20' })): BitUse => ({ days, rows: MONTH_ROWS })

  async function openMonth() {
    vi.mocked(listCountLines).mockResolvedValue(COUNTS)
    view(<MonthlyTool today={TODAY} />)
    await screen.findByRole('heading', { name: '물품별 쓴 양 · 구입비' })
    return screen.getByRole('table', { name: '물품별 쓴 양 · 구입비' })
  }

  it("AC-17704.5: '11월 쓴 양' 뒤에 '비트 처방' 칸, 값은 그 달 쓴 양을 센 기간들의 총투여량 합", async () => {
    bitUse.mockResolvedValue(monthUse())
    const table = await openMonth()
    expect(heads(table).slice(0, 4)).toEqual(['이름', '11월 쓴 양', '비트 처방', '10월'])
    expect(bitUse).toHaveBeenCalledExactlyOnceWith({ from: '2026-08-27', to: TODAY })
    expect(cells('트리암시놀론 주사 40mg').slice(1, 3)).toEqual(['4병', '4'])
    expect(cells('주사기 3cc').slice(1, 3)).toEqual(['20개', DASH])
    expect(cells('알코올 솜')[2]).toBe(DASH)
    const group = within(table).getByRole('columnheader', { name: /^약품/ })
    expect(group.getAttribute('colspan')).toBe('5')
  })

  it('AC-17704.5: 쓴 양이 처방보다 1 이상 많으면 ▲차이 — 처방의 10% 이상이면 노란 글, 아니면 흐린 글', async () => {
    bitUse.mockResolvedValue(monthUse())
    await openMonth()
    expect(cells('히알루론산 주사 2mL')[2]).toBe('13 ▲1')
    expect(cells('리도카인 주사 2% 20mL')[2]).toBe('6.2 ▲1.8')
    const small = within(rowOf('히알루론산 주사 2mL')).getByText('▲1')
    const big = within(rowOf('리도카인 주사 2% 20mL')).getByText('▲1.8')
    expect(tokens(small)).toContain('text-muted')
    expect(tokens(small)).not.toContain('text-warning')
    expect(tokens(big)).toContain('text-warning')
    expect(tokens(big)).not.toContain('text-muted')
  })

  it('AC-17704.5: 설명 끝에 비트 처방 · ▲ 뜻을 붙인다', async () => {
    bitUse.mockResolvedValue(monthUse())
    await openMonth()
    expect(
      screen.getByText(
        `쓴 양 = 지난 세기 + 그 사이 들어온 것 ${MINUS} 이번 세기. 그 달에 끝난 주를 더해요(달을 걸친 주는 끝난 날의 달). 구입비 = 그 달 들어온 기록 금액의 합. 비트 처방 = 같은 기간 비트 처방 총투여량(비트 코드가 이어진 물품만). ▲ = 처방보다 더 쓴 양, 노란 ▲ = 10% 넘게 더 씀 \u2014 처방을 안 넣었거나 버린 것일 수 있어요.`,
      ),
    ).toBeTruthy()
  })

  it('AC-17704.5: 그 기간에 올라오지 않은 날이 있으면 –', async () => {
    bitUse.mockResolvedValue(monthUse(eachDay({ from: '2026-08-27', to: '2026-11-20' }).filter((d) => d !== '2026-11-03')))
    await openMonth()
    expect(cells('히알루론산 주사 2mL')[2]).toBe(DASH)
    expect(cells('리도카인 주사 2% 20mL')[2]).toBe(DASH)
    expect(cells('트리암시놀론 주사 40mg')[2]).toBe('4')
  })

  it('AC-17703.4: 못 읽으면 비트 처방 칸은 모두 –', async () => {
    bitUse.mockResolvedValue('failed')
    await openMonth()
    expect(cells('히알루론산 주사 2mL')[2]).toBe(DASH)
    expect(cells('트리암시놀론 주사 40mg')[2]).toBe(DASH)
  })
})

describe('AC-17703.4·AC-17704.6 못 읽음 · 비트 모양 아님', () => {
  it('AC-17703.4: 목록 — 못 읽으면 비트 처방 –, 남았을 수량 = 지금 수량, 나머지는 그대로', async () => {
    bitUse.mockResolvedValue('failed')
    await openItems()
    expect(cells('히알루론산 주사 2mL').slice(1, 5)).toEqual(['4개', DASH, '4개', '10'])
    expect(cells('압박 붕대 3인치').slice(1, 4)).toEqual(['30개', DASH, '30개'])
    expect(cells('압박 붕대 3인치')[8]).toBe('')
  })

  it('AC-17704.6: 목록 — 이어진 물품이 없으면(숨긴 물품만 이어짐) 지금 칸 · 글 그대로이고 비트 처방을 읽지 않는다', async () => {
    load.mockResolvedValue({ categories: CATS, items: PLAIN.items.map((it) => (it.id === 'i-old' ? { ...it, bitCode: 'OLD' } : it)) })
    const table = await openItems()
    expect(heads(table)).toEqual(['물품 이름', '지금 수량', '최소 수량', '가장 빠른 유통기한', '거래처', '단가', '상태', '고치기'])
    expect(screen.getByText('7개 · 마지막 세기 11월 14일(토) · 지금 수량 = 마지막 세기 + 그 뒤 들어온 것')).toBeTruthy()
    expect(cells('압박 붕대 3인치')[6]).toBe('')
    expect(bitUse).not.toHaveBeenCalled()
  })

  it('AC-17704.6: 세기 — 비트 모양이 아니면 칸 여섯 그대로', async () => {
    load.mockResolvedValue(PLAIN)
    view(<CountTool today={TODAY} />)
    await screen.findByRole('heading', { name: '수량 세기' })
    expect(heads(screen.getByRole('table'))).toEqual(['물품 이름', '단위', '지난 수량 (11/14)', '그 뒤 들어옴', '센 수량', '가장 빠른 유통기한'])
    expect(bitUse).not.toHaveBeenCalled()
  })

  it('AC-17704.6: 달별 — 비트 모양이 아니면 칸 · 설명 그대로', async () => {
    load.mockResolvedValue(PLAIN)
    view(<MonthlyTool today={TODAY} />)
    const table = await screen.findByRole('table', { name: '물품별 쓴 양 · 구입비' })
    expect(heads(table)).toEqual(['이름', '11월 쓴 양', '10월', '지난달보다', '11월 구입비', '10월'])
    expect(screen.queryByText(/비트 처방 = /)).toBeNull()
    await waitFor(() => expect(bitUse).not.toHaveBeenCalled())
  })
})
