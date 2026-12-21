// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { eachDay } from '@/lib/analytics/dates'
import type { BitUse, BitUseRow } from '@/lib/inventory/bitUse'
import { loadInventory } from '@/lib/storage/inventory'
import { loadBitDays, loadBitUse } from '@/lib/storage/inventoryBit'
import type { InvCategory, InvInventory, InvItem } from '@/types/inventory'
import { INVENTORY_TOOLS, InventoryScreen, inventoryToolFrom, inventoryToolHref } from './InventoryScreen'
import { UseTool, unitFrom, unitHref, type PeriodUnit } from './UseTool'

// 재고 [소모량] 도구 (spec inv-bit-out REQ-17705 AC-17705.1~.7, design.md §5-2 · §6, 시안 docs/mockups/inv-bit-out/new-use-day · week · month).
// 저장 모듈(재고 · 비트 처방 읽기)만 가짜다(Supabase에 닿지 않는다). 셈은 진짜 lib/inventory/bitUse다.
// 물품 · 코드 · 숫자는 모두 지어낸 값이다. 오늘은 2026-11-21(토), 비트 처방은 2025-11-01 ~ 2026-11-20이 올라와 있다

const nav = vi.hoisted(() => {
  let search = ''
  const listeners = new Set<() => void>()
  return {
    get: () => search,
    set(next: string) {
      search = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    replace: vi.fn(),
  }
})
vi.mock('next/navigation', async () => {
  const { useSyncExternalStore } = await import('react')
  return {
    useSearchParams: () => new URLSearchParams(useSyncExternalStore(nav.subscribe, nav.get, nav.get)),
    useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  }
})
vi.mock('@/lib/storage/inventory', () => ({ loadInventory: vi.fn(), lastCountDay: vi.fn(), listCountLines: vi.fn(), listReceiptLines: vi.fn() }))
vi.mock('@/lib/storage/inventoryBit', () => ({ loadBitUse: vi.fn(), loadBitDays: vi.fn() }))

const load = vi.mocked(loadInventory)
const bitDays = vi.mocked(loadBitDays)
const bitUse = vi.mocked(loadBitUse)

const TODAY = '2026-11-21'
const UP = '2026-11-20'
const DASH = '\u2013'

const CATS: InvCategory[] = [
  { id: 'c-ort', name: '보조기·깁스', sortOrder: 2 },
  { id: 'c-med', name: '약품', sortOrder: 0 },
  { id: 'c-sup', name: '치료 소모품', sortOrder: 1 },
]
type Need = Pick<InvItem, 'id' | 'categoryId' | 'name' | 'unit' | 'sortOrder'>
const make = (over: Need & Partial<InvItem>): InvItem => ({
  minQty: null,
  qty: 10,
  lastCountQty: 10,
  lastCountedAt: '2026-11-14T01:00:00.000Z',
  expiry: null,
  vendor: null,
  unitPrice: null,
  bitCode: null,
  hidden: false,
  orderedAt: null,
  ...over,
})
const ITEMS: InvItem[] = [
  make({ id: 'ha', categoryId: 'c-med', name: '히알루론산 주사 2mL', unit: '개', sortOrder: 0, bitCode: 'XH0201' }),
  make({ id: 'lido', categoryId: 'c-med', name: '리도카인 주사 2% 20mL', unit: '병', sortOrder: 1, bitCode: ' lido20' }),
  make({ id: 'keto', categoryId: 'c-med', name: '케토프로펜 패치', unit: '봉', sortOrder: 2, bitCode: 'KETO' }),
  make({ id: 'syr', categoryId: 'c-sup', name: '주사기 3cc', unit: '개', sortOrder: 0 }),
  make({ id: 'gel', categoryId: 'c-sup', name: '초음파 젤', unit: '통', sortOrder: 1 }),
  make({ id: 'band', categoryId: 'c-ort', name: '압박 붕대 3인치', unit: '개', sortOrder: 0, bitCode: 'BAND3' }),
  make({ id: 'old', categoryId: 'c-ort', name: '옛 패치', unit: '봉', sortOrder: 1, bitCode: 'OLD', hidden: true }),
]
const DATA: InvInventory = { categories: CATS, items: ITEMS }

const row = (day: string, code: string, qty: number): BitUseRow => ({ day, code, qty })
const ROWS: BitUseRow[] = [
  // 11/7 ~ 11/20(보이는 14일)
  row('2026-11-09', 'XH0201', 2),
  row('2026-11-11', 'XH0201', 1),
  row('2026-11-12', 'XH0201', 3),
  row('2026-11-13', 'xh0201', 2),
  row('2026-11-07', 'LIDO20', 0.2),
  row('2026-11-09', 'LIDO20', 0.4),
  row('2026-11-12', 'LIDO20', 0.6),
  row('2026-11-11', 'KETO', 2),
  row('2026-11-12', 'KETO', 2),
  row('2026-11-13', 'KETO', 1),
  ...['2026-11-09:2', '2026-11-10:1', '2026-11-11:1', '2026-11-12:1', '2026-11-13:1', '2026-11-14:1', '2026-11-16:1', '2026-11-17:2', '2026-11-18:1', '2026-11-19:1', '2026-11-20:3'].map((s) => {
    const [day, qty] = s.split(':')
    return row(day!, 'BAND3', Number(qty))
  }),
  row('2026-11-10', 'OLD', 9), // 숨긴 물품
  // 앞 14일(10/24 ~ 11/6): 히알루론산 6 · 리도카인 1.6 · 케토프로펜 2 · 압박 붕대 13
  row('2026-10-28', 'XH0201', 6),
  row('2026-10-30', 'LIDO20', 1.6),
  row('2026-10-27', 'KETO', 1),
  row('2026-10-28', 'KETO', 1),
  row('2026-10-26', 'BAND3', 5),
  row('2026-10-30', 'BAND3', 4),
  row('2026-11-03', 'BAND3', 4),
]
const ALL_DAYS = eachDay({ from: '2025-11-01', to: UP })

/** 받은 기간 안의 날 · 줄만 준다 */
function serve(days: string[] = ALL_DAYS, rows: BitUseRow[] = ROWS) {
  const inside = (day: string, span: { from: string; to: string }) => day >= span.from && day <= span.to
  bitDays.mockImplementation(async (span) => days.filter((d) => inside(d, span)))
  bitUse.mockImplementation(async (span): Promise<BitUse> => ({ days: days.filter((d) => inside(d, span)), rows: rows.filter((r) => inside(r.day, span)) }))
}

beforeEach(() => {
  load.mockReset().mockResolvedValue(DATA)
  bitDays.mockReset()
  bitUse.mockReset()
  serve()
  nav.replace.mockReset()
})
afterEach(() => {
  cleanup()
})

const onUnit = vi.fn<(unit: PeriodUnit) => void>()
async function open(unit: PeriodUnit = 'day') {
  onUnit.mockReset()
  const view = render(<UseTool today={TODAY} unit={unit} onUnit={onUnit} />)
  await screen.findByRole('table')
  return { ...view, user: userEvent.setup() }
}
const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const table = () => screen.getByRole('table')
const heads = () => within(table().querySelector('thead')!).getAllByRole('columnheader').map((th) => th.textContent)
const rowOf = (name: string) => screen.getByText(name, { selector: 'td > span' }).closest('tr')!
const cells = (name: string) => within(rowOf(name)).getAllByRole('cell').map((td) => td.textContent)
const period = () => screen.getByRole('group', { name: '기간' }).querySelector('output')!.textContent
const card = (label: string) => {
  const box = screen.getByText(label).closest('[data-track]')!
  const [, number, sub] = box.querySelectorAll('p')
  return [number!.textContent, sub!.textContent]
}

describe('AC-17705.1 재고 도구 줄 끝의 [소모량]', () => {
  it('AC-17705.1: INVENTORY_TOOLS 끝에 소모량(chart), 주소는 ?tool=use', () => {
    expect(INVENTORY_TOOLS.at(-1)).toEqual({ id: 'use', label: '소모량', icon: 'chart' })
    expect(inventoryToolFrom(['use'])).toBe('use')
    expect(inventoryToolHref('use')).toBe('/inventory?tool=use')
  })

  it('AC-17705.1: 재고 화면 도구 줄 끝 [소모량]을 고르면 소모량 도구가 보인다', async () => {
    nav.set('?tool=use')
    render(<InventoryScreen today={TODAY} />)
    const links = within(screen.getByRole('navigation', { name: '재고 도구' })).getAllByRole('link')
    expect(links.map((a) => [a.textContent, a.getAttribute('href')]).at(-1)).toEqual(['소모량', '/inventory?tool=use'])
    expect(links.at(-1)!.getAttribute('aria-current')).toBe('page')
    expect(await screen.findByRole('heading', { name: '소모량' })).toBeTruthy()
  })

  it('AC-17705.2: 단위는 주소 ?u=(기본 day) — 주소의 단위로 그리고, 단위를 바꾸면 주소를 바꾼다', async () => {
    expect(unitFrom([])).toBe('day')
    expect(unitFrom(['week'])).toBe('week')
    expect(unitFrom(['x'])).toBe('day')
    expect(unitFrom(['week', 'month'])).toBe('day')
    expect(unitHref('month')).toBe('/inventory?tool=use&u=month')
    nav.set('?tool=use&u=week')
    render(<InventoryScreen today={TODAY} />)
    await screen.findByRole('table')
    expect(screen.getByRole('button', { name: '주별' }).getAttribute('aria-pressed')).toBe('true')
    await userEvent.setup().click(screen.getByRole('button', { name: '월별' }))
    expect(nav.replace).toHaveBeenCalledExactlyOnceWith('/inventory?tool=use&u=month', { scroll: false })
  })
})

describe('AC-17705.2 일 · 주 · 월 칸 (시안 new-use-day · week · month)', () => {
  it('AC-17705.2: 머리 — 제목 · 설명 · [일별 주별 월별] · ‹ 기간 › · 올라온 날 글', async () => {
    await open()
    expect(screen.getByRole('heading', { name: '소모량' })).toBeTruthy()
    expect(screen.getByText('비트 처방 총투여량(1회 양 × 횟수 × 일수)으로 센 양이에요. 원외처방은 빼요. 비트 코드가 이어진 물품만 나와요.')).toBeTruthy()
    const units = within(screen.getByRole('group', { name: '묶는 단위' })).getAllByRole('button')
    expect(units.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['일별', 'true'],
      ['주별', 'false'],
      ['월별', 'false'],
    ])
    expect(period()).toBe('11월 7일 ~ 20일')
    expect(screen.getByText('비트 처방은 11월 20일까지 올라왔어요.')).toBeTruthy()
    expect(bitDays).toHaveBeenCalledExactlyOnceWith({ from: '2025-10-18', to: TODAY })
    expect(bitUse).toHaveBeenCalledExactlyOnceWith({ from: '2026-10-24', to: UP })
  })

  it('AC-17705.2: 일별 = 마지막 올라온 날로 끝나는 14일(작은 줄 요일, 일요일 머리는 흐린 글) + 합계, 이어진 물품마다 분류별로', async () => {
    await open()
    expect(heads()).toEqual([
      '물품 이름',
      '11/7토', '11/8일', '11/9월', '11/10화', '11/11수', '11/12목', '11/13금', '11/14토', '11/15일', '11/16월', '11/17화', '11/18수', '11/19목', '11/20금',
      '합계',
    ])
    const sunday = within(table()).getByRole('columnheader', { name: '11/8일' })
    expect(tokens(sunday)).toContain('text-muted')
    expect(tokens(within(table()).getByRole('columnheader', { name: '11/9월' }))).not.toContain('text-muted')
    // 분류 줄은 이어진 물품이 있는 분류만 — 숨긴 물품 · 이어지지 않은 물품은 없다
    expect(within(table()).getAllByRole('rowheader').map((th) => th.textContent)).toEqual(['약품3개', '보조기·깁스1개'])
    expect(screen.queryByText('옛 패치')).toBeNull()
    expect(screen.queryByText('주사기 3cc')).toBeNull()
    expect(cells('히알루론산 주사 2mL')).toEqual(['히알루론산 주사 2mL개', DASH, DASH, '2', DASH, '1', '3', '2', DASH, DASH, DASH, DASH, DASH, DASH, DASH, '8'])
    expect(cells('리도카인 주사 2% 20mL')).toEqual(['리도카인 주사 2% 20mL병', '0.2', DASH, '0.4', DASH, DASH, '0.6', DASH, DASH, DASH, DASH, DASH, DASH, DASH, DASH, '1.2'])
    expect(cells('압박 붕대 3인치').at(-1)).toBe('15')
    const unit = within(rowOf('리도카인 주사 2% 20mL')).getByText('병')
    expect(tokens(unit)).toEqual(expect.arrayContaining(['text-caption', 'text-muted']))
  })

  it('AC-17705.2: 주별 = 월~일 8주(끝 주는 마지막 올라온 날까지, 이번 주) + 합계', async () => {
    await open('week')
    expect(heads()).toEqual([
      '물품 이름',
      '9/28~10/4까지', '10/5~10/11까지', '10/12~10/18까지', '10/19~10/25까지', '10/26~11/1까지', '11/2~11/8까지', '11/9~11/15까지', '11/16~이번 주',
      '합계',
    ])
    expect(cells('압박 붕대 3인치').slice(1)).toEqual([DASH, DASH, DASH, DASH, '9', '4', '7', '8', '28'])
    expect(period()).toBe('9월 28일 ~ 11월 20일')
    expect(bitUse).toHaveBeenLastCalledWith({ from: '2026-08-05', to: UP })
  })

  it('AC-17705.2: 월별 = 6달(끝 달은 작은 줄 d일까지) + 합계', async () => {
    await open('month')
    expect(heads()).toEqual(['물품 이름', '6월', '7월', '8월', '9월', '10월', '11월20일까지', '합계'])
    expect(cells('압박 붕대 3인치').slice(1)).toEqual([DASH, DASH, DASH, DASH, '9', '19', '28'])
    expect(period()).toBe('6월 ~ 11월')
  })

  it('AC-17705.2: 해가 다르면 월 기간 글에 해를 붙이고, 달이 다른 일 기간은 달을 둘 다 쓴다', async () => {
    serve(eachDay({ from: '2025-06-01', to: '2026-02-10' }), [row('2026-02-02', 'BAND3', 1)])
    const view = await open('month')
    expect(period()).toBe('2025년 9월 ~ 2026년 2월')
    expect(heads()).toEqual(['물품 이름', '9월', '10월', '11월', '12월', '1월', '2월10일까지', '합계'])
    view.unmount()
    await open('day')
    expect(period()).toBe('1월 28일 ~ 2월 10일')
  })

  it('AC-17705.2: 단위 단추를 누르면 onUnit으로 알리고, 새 단위를 받으면 그 단위의 최근 기간으로 그린다', async () => {
    const { user, rerender } = await open()
    await user.click(screen.getByRole('button', { name: '앞 기간' }))
    await waitFor(() => expect(period()).toBe('10월 24일 ~ 11월 6일'))
    await user.click(screen.getByRole('button', { name: '주별' }))
    expect(onUnit).toHaveBeenCalledExactlyOnceWith('week')
    rerender(<UseTool today={TODAY} unit="week" onUnit={onUnit} />)
    await waitFor(() => expect(period()).toBe('9월 28일 ~ 11월 20일'))
  })
})

describe('AC-17705.3 앞 · 뒤 기간', () => {
  it('AC-17705.3: [‹]는 같은 길이만큼 앞 기간, [›]는 앞으로 — 마지막 올라온 날이 든 기간에서는 누를 수 없다', async () => {
    const { user } = await open()
    const next = screen.getByRole('button', { name: '뒤 기간' }) as HTMLButtonElement
    expect(next.disabled).toBe(true)
    await user.click(screen.getByRole('button', { name: '앞 기간' }))
    await waitFor(() => expect(period()).toBe('10월 24일 ~ 11월 6일'))
    expect(bitUse).toHaveBeenLastCalledWith({ from: '2026-10-10', to: '2026-11-06' })
    await screen.findByRole('table')
    expect(heads()[1]).toBe('10/24토')
    expect(cells('압박 붕대 3인치').at(-1)).toBe('13')
    expect(next.disabled).toBe(false)
    await user.click(next)
    await waitFor(() => expect(period()).toBe('11월 7일 ~ 20일'))
    expect(next.disabled).toBe(true)
  })

  it('AC-17705.3: 앞 주 · 앞 달 기간은 다 찬 주 · 달이고 이번 주 · d일까지가 없다', async () => {
    const { user, unmount } = await open('week')
    await user.click(screen.getByRole('button', { name: '앞 기간' }))
    await waitFor(() => expect(period()).toBe('8월 3일 ~ 9월 27일'))
    await screen.findByRole('table')
    expect(heads().at(-2)).toBe('9/21~9/27까지')
    unmount()
    const again = await open('month')
    await again.user.click(screen.getByRole('button', { name: '앞 기간' }))
    await waitFor(() => expect(period()).toBe('2025년 12월 ~ 2026년 5월'))
    await screen.findByRole('table')
    expect(heads()).toEqual(['물품 이름', '12월', '1월', '2월', '3월', '4월', '5월', '합계'])
  })
})

describe('AC-17705.4·AC-17705.5 빠진 날 · 0 · 줄 최댓값', () => {
  it('AC-17705.4: 칸 날 가운데 올라오지 않은 날이 있으면 그 칸은 모두 ?, 표 아래 설명, 합계는 아는 칸만', async () => {
    serve(ALL_DAYS.filter((d) => d !== '2026-11-12'))
    await open()
    expect(cells('히알루론산 주사 2mL')[6]).toBe('?')
    expect(cells('리도카인 주사 2% 20mL')[6]).toBe('?')
    expect(cells('압박 붕대 3인치')[6]).toBe('?')
    expect(cells('히알루론산 주사 2mL').at(-1)).toBe('5')
    const note = screen.getByText('? = 그 칸에 비트 처방이 아직 다 안 올라온 날이 있어요.')
    const foot = screen.getByText(/^파란 숫자 = /)
    expect(note.compareDocumentPosition(foot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // 아는 칸 가운데 가장 큰 2가 둘 다 파랑
    const [, , , nine, , , , thirteen] = within(rowOf('히알루론산 주사 2mL')).getAllByRole('cell')
    for (const td of [nine!, thirteen!]) expect(tokens(td)).toEqual(expect.arrayContaining(['text-accent', 'font-semibold']))
  })

  it('AC-17705.4: 빠진 칸이 없으면 ? 설명이 없다', async () => {
    await open()
    expect(screen.queryByText(/^\? = /)).toBeNull()
  })

  it('AC-17705.5: 0은 – (흐린 글), 그 줄에서 가장 큰 값은 파랑 굵은 글, 합계는 굵은 글', async () => {
    await open()
    const tds = within(rowOf('히알루론산 주사 2mL')).getAllByRole('cell')
    const [, zero, , two, , one, three] = tds
    expect(tokens(zero!)).toContain('text-muted')
    expect(tokens(zero!)).not.toContain('text-ink')
    expect(tokens(three!)).toEqual(expect.arrayContaining(['text-accent', 'font-semibold']))
    expect(tokens(three!)).not.toContain('text-ink')
    for (const td of [two!, one!]) {
      expect(tokens(td)).toContain('text-ink')
      expect(tokens(td)).not.toContain('text-accent')
    }
    expect(tokens(tds.at(-1)!)).toContain('font-semibold')
  })

  it('AC-17705.5: 표 아래 설명의 단위 말은 일 · 주 · 월', async () => {
    const expected: [PeriodUnit, string][] = [
      ['day', '일'],
      ['week', '주'],
      ['month', '월'],
    ]
    for (const [unit, word] of expected) {
      const view = await open(unit)
      expect(
        screen.getByText(
          `파란 숫자 = 그 물품을 가장 많이 쓴 ${word}. 비트 처방 단위(병 · 장 등)가 물품 단위와 같을 때 맞는 숫자예요. 물품에 비트 코드를 이으려면 [목록] → [비트 코드에서 고르기].`,
        ),
      ).toBeTruthy()
      view.unmount()
    }
  })
})

describe('AC-17705.6 카드 셋', () => {
  it('AC-17705.6: 가장 많이 쓴 것 · 앞 기간보다 가장 는 것 · 비트 코드가 이어진 물품', async () => {
    await open()
    expect(card('가장 많이 쓴 것')).toEqual(['15개', '압박 붕대 3인치 · 11월 7일 ~ 20일'])
    // 는 양 ÷ max(앞 기간, 3): 케토프로펜 3 ÷ 3 = 1 · 히알루론산 2 ÷ 6 · 압박 붕대 2 ÷ 13
    expect(card('앞 기간보다 가장 는 것')).toEqual(['+3봉', '케토프로펜 패치 · 앞 기간 2봉'])
    expect(card('비트 코드가 이어진 물품')).toEqual(['4개', '나머지 2개는 세기로만 알 수 있어요'])
    const first = screen.getByText('가장 많이 쓴 것').closest('[data-track]')!
    expect(first.hasAttribute('data-featured')).toBe(true)
  })

  it('AC-17705.6: 모두 0이면 – / 이 기간에 비트 처방이 없어요, 는 것이 없으면 – / 앞 기간보다 는 물품이 없어요', async () => {
    serve(ALL_DAYS, [row('2026-10-30', 'BAND3', 4)])
    await open()
    expect(card('가장 많이 쓴 것')).toEqual([DASH, '이 기간에 비트 처방이 없어요'])
    expect(card('앞 기간보다 가장 는 것')).toEqual([DASH, '앞 기간보다 는 물품이 없어요'])
  })

  it('AC-17705.6: 앞 기간에 빠진 날이 있으면 – / 앞 기간 자료가 아직 다 안 올라왔어요', async () => {
    serve(ALL_DAYS.filter((d) => d !== '2026-10-30'))
    await open()
    expect(card('앞 기간보다 가장 는 것')).toEqual([DASH, '앞 기간 자료가 아직 다 안 올라왔어요'])
  })

  it('AC-17705.6: 이어지지 않은 물품이 없으면 모든 물품이 이어졌어요', async () => {
    load.mockResolvedValue({ categories: CATS, items: ITEMS.filter((it) => it.bitCode !== null) })
    await open()
    expect(card('비트 코드가 이어진 물품')).toEqual(['4개', '모든 물품이 이어졌어요'])
  })
})

describe('AC-17705.7 안내 글 하나만', () => {
  async function message(text: string) {
    render(<UseTool today={TODAY} unit="day" onUnit={onUnit} />)
    expect(await screen.findByText(text)).toBeTruthy()
    await act(async () => {})
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('group', { name: '묶는 단위' })).toBeNull()
    expect(screen.queryByText('가장 많이 쓴 것')).toBeNull()
  }

  it('AC-17705.7: 이어진 물품이 없으면(숨긴 물품만 이어짐) 이어 달라는 글, 비트 처방은 읽지 않는다', async () => {
    load.mockResolvedValue({ categories: CATS, items: ITEMS.map((it) => (it.hidden ? it : { ...it, bitCode: null })) })
    await message('비트 코드가 이어진 물품이 없어요. [목록] → [비트 코드에서 고르기]로 물품에 비트 코드를 이어 주세요.')
    expect(bitUse).not.toHaveBeenCalled()
  })

  it('AC-17705.7: 올라온 날이 없으면 새 판(0.28.0) 글', async () => {
    serve([], [])
    await message('비트 처방 총투여량이 아직 안 올라왔어요. 비트 PC의 도우미가 새 판(0.28.0)으로 바뀐 뒤 저절로 올리기가 돌면 보여요.')
  })

  it.each([
    ['재고 읽기 실패', () => load.mockResolvedValue('failed')],
    ['올라온 날 읽기 실패', () => bitDays.mockResolvedValue('failed')],
    ['비트 처방 읽기 실패', () => bitUse.mockResolvedValue('failed')],
  ])('AC-17705.7: %s → 못 읽음 글', async (_name, fail) => {
    fail()
    await message('소모량을 읽지 못했어요. 새로고침해 주세요.')
  })
})
