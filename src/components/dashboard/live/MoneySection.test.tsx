// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { METRIC_ROW } from '@/components/dashboard/summary/DailySection'
import { ds } from '@/components/ui/classes'
import { METRIC_COMPACT, MetricCard } from '@/components/ui/MetricCard'
import type { DaySales } from '@/lib/revenue/daySales'
import type { DayPayload } from '@/types/payload'
import { MoneySection, type MoneySectionProps } from './MoneySection'

// '오늘 매출 · 처방 묶음' 줄 (specs/dash-money REQ-18704, 승인된 시안 docs/mockups/dash-money 1안). 숫자와 묶음 이름은 모두 지어낸 값이다
// 진짜 카드를 그대로 그리고, 카드에 넘긴 값만 본다
vi.mock('@/components/ui/MetricCard', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/ui/MetricCard')>()
  return { ...real, MetricCard: vi.fn(real.MetricCard) }
})
afterEach(cleanup)

const TODAY = '2026-12-22'
const GROUPS = [
  { name: '충격파', key: 'g1' },
  { name: '물리치료', key: 'pt' },
  { name: '도수치료', key: 'g2' },
  { name: '신경차단', key: 'g3' },
  { name: '관절주사', key: 'g4' },
  { name: '프롤로', key: 'g5' },
  { name: '영양수액', key: 'g6' },
]
const day = (ymd: string, counts: Record<string, number>): DayPayload => ({
  schemaVersion: 2,
  quality: 'valid',
  day: ymd,
  partial: ymd === TODAY,
  totals: { patients: 81, newPatients: 10, returning: 71, unknown: 0 },
  rx: [],
  groups: Object.entries(counts).map(([id, patients]) => ({ id, patients, newPatients: 0, returning: patients })),
  revisit: { cohort: 10, within7: 0, within14: 0 },
})
const ALL = { g1: 6, pt: 26, g2: 13, g3: 21, g4: 0, g5: 4, g6: 3 }
const DAYS = [day('2026-12-19', { ...ALL, g1: 8 }), day('2026-12-21', { ...ALL, g1: 9 }), day(TODAY, ALL)]
const SALES = new Map<string, DaySales>([
  ['2026-12-21', { total: 5_432_100, pay: null, non: null }],
  [TODAY, { total: 7_298_000, pay: 4_060_000, non: 3_238_000 }],
])
const draw = (over: Partial<MoneySectionProps> = {}) => {
  const view = render(<MoneySection today={TODAY} day={TODAY} days={DAYS} groups={GROUPS} ptKey="pt" sales={SALES} bitSales={null} waiting={false} showSales uis={false} {...over} />)
  return { ...view, row: () => view.container.querySelector('div.grid') as HTMLElement, cards: () => [...(view.container.querySelector('div.grid')?.children ?? [])] as HTMLElement[] }
}
/** 읽기 프로그램이 읽는 글(꾸밈 뺌) */
const spoken = (el: Element) => {
  const copy = el.cloneNode(true) as Element
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"]')) hidden.remove()
  return copy.textContent
}
const delays = (cards: HTMLElement[]) => cards.map((card) => card.style.getPropertyValue('--rise-delay'))

describe('MoneySection', () => {
  it('AC-18704.1: 매출 카드(대표) 다음에 묶음 카드가 통계 탭 차례로 있고 물리치료 묶음은 없다. 여섯을 넘으면 같은 격자의 다음 줄로 이어진다', () => {
    const { cards, row } = draw()
    expect(cards().map(spoken)).toEqual(['오늘 매출729만원급여 406 · 비급여 323', '충격파6건', '도수치료13건', '신경차단21건', '관절주사0건', '프롤로4건', '영양수액3건'])
    expect(cards().map((card) => card.hasAttribute('data-featured'))).toEqual([true, false, false, false, false, false, false])
    for (const name of [...METRIC_ROW.split(' '), 'auto-rows-fr']) expect(row().classList.contains(name)).toBe(true)
  })

  it('AC-18704.2: 제목과 오른쪽 글은 시안 그대로이고, 지난 날을 고르면 제목 · 매출 · 건수가 그 날 것이다', () => {
    draw()
    const section = screen.getByRole('region', { name: '오늘 매출 · 처방 묶음' })
    expect(within(section).getByText('위에서 고른 날짜를 따라가요 · 처방 묶음은 통계 탭에서 만든 것')).toBeTruthy()
    expect(within(section).getByRole('heading', { level: 2 }).className).toBe(ds.panelTitle)
    cleanup()
    const { cards } = draw({ day: '2026-12-21' })
    expect(screen.getByRole('region', { name: '12월 21일 매출 · 처방 묶음' })).toBeTruthy()
    // 나눔을 모르는 날은 급여 · 비급여 줄이 없다
    expect(cards().slice(0, 2).map(spoken)).toEqual(['매출543만원', '충격파9건'])
  })

  it('AC-18704.3: 위 여섯 칸과 같은 박자로 떠오르고(줄마다 왼쪽부터 160 + 칸·83ms) 묶음 카드에만 최근 진료일의 작은 선이 있다', () => {
    const { cards, container } = draw()
    expect(delays(cards())).toEqual(['160ms', '243ms', '326ms', '409ms', '492ms', '575ms', '160ms'])
    expect(container.querySelector('section')!.style.getPropertyValue('--rise-delay')).toBe('35ms')
    expect(cards().every((card) => card.hasAttribute('data-rise') && card.hasAttribute('data-track'))).toBe(true)
    expect(cards().map((card) => card.querySelector('polyline') !== null)).toEqual([false, true, true, true, true, true, true])
  })

  it('AC-18704.2·AC-18704.3: 카드에는 버린 만 원 값을 넘긴다 — 올라가던 숫자가 끝값을 넘었다가 내려오지 않는다', () => {
    const passed = (total: number) => {
      vi.mocked(MetricCard).mockClear()
      draw({ sales: new Map([[TODAY, { total, pay: null, non: null }]]) })
      cleanup()
      return vi.mocked(MetricCard).mock.calls.find(([props]) => props.label === '오늘 매출')![0].value
    }
    expect([7_298_000, 9_999, 0, -129_000].map(passed).map((value) => value + 0)).toEqual([729, 0, 0, -12])
  })

  it('AC-18704.3: 그 묶음을 모르는 날이 섞이면 작은 선이 없다', () => {
    const { cards } = draw({ days: [day('2026-12-19', { g2: 1 }), ...DAYS.slice(1)] })
    expect(cards()[1]!.querySelector('polyline')).toBeNull()
    expect(cards()[2]!.querySelector('polyline')).not.toBeNull()
  })

  it.each<[string, Partial<MoneySectionProps>, string]>([
    ['읽는 중', { sales: undefined }, '읽는 중'],
    ['못 읽음', { sales: null }, '읽지 못했어요'],
    ['오늘 것이 아직 없음', { sales: new Map() }, '아직 안 올라왔어요'],
    ['비트에서 읽는 중', { sales: new Map(), waiting: true }, '읽는 중'],
    ['지난 날 없음', { sales: new Map(), waiting: true, day: '2026-12-21' }, '자료 없음'],
  ])('AC-18704.4: 매출을 모르면(%s) 0이 아니라 "–"와 까닭 글이다', (_, over, text) => {
    const { cards } = draw(over)
    expect(cards()[0]!.textContent).toBe(`${over.day ? '매출' : '오늘 매출'}–${text}`)
    expect(cards()[0]!.hasAttribute('data-featured')).toBe(true)
    expect(cards()).toHaveLength(7)
  })

  it('AC-18703.3: 비트에서 방금 읽은 오늘 매출이 있으면 저장된 값 · 읽기 실패보다 먼저이고, 지난 날에는 쓰지 않는다', () => {
    const bitSales = { total: 8_000_000, pay: null, non: null }
    for (const sales of [SALES, null, undefined]) {
      expect(spoken(draw({ bitSales, sales }).cards()[0]!)).toBe('오늘 매출800만원')
      cleanup()
    }
    expect(spoken(draw({ bitSales, day: '2026-12-21' }).cards()[0]!)).toBe('매출543만원')
  })

  it('AC-18704.4: 그날 줄이 없으면 "자료 없음", 그날 줄에 그 묶음이 없으면 다시 불러오라는 글이다', () => {
    const { cards } = draw({ day: '2026-12-20' })
    expect(cards()[1]!.textContent).toBe('충격파–자료 없음')
    cleanup()
    const some = draw({ days: [day(TODAY, { g1: 6 })] })
    expect(some.cards().slice(1, 3).map(spoken)).toEqual(['충격파6건', '도수치료–통계 탭에서 다시 불러오면 나와요'])
    expect(delays(some.cards())[6]).toBe('160ms')
    expect(some.cards()[6]!.hasAttribute('data-featured')).toBe(false)
  })

  it.each<[string, MoneySectionProps['groups'], string]>([
    ['읽는 중', 'pending', '묶음을 읽는 중'],
    ['못 읽음', null, '통계 탭 묶음을 읽지 못했어요. 화면을 새로 열면 다시 읽어요.'],
    ['안 만듦', [], '통계 탭 처방별 추세에서 묶음을 만들면 여기에 보여요.'],
    ['주지 않음', undefined, '통계 탭 처방별 추세에서 묶음을 만들면 여기에 보여요.'],
  ])('AC-18704.4: 묶음을 모르면(%s) 남은 칸 너비의 카드 하나에 까닭 글이다', (_, groups, text) => {
    const { cards } = draw({ groups })
    expect(cards()).toHaveLength(2)
    expect(cards()[1]!.textContent).toBe(`처방 묶음–${text}`)
    expect(cards()[1]!.classList.contains('col-span-5')).toBe(true)
    cleanup()
    const only = draw({ groups, showSales: false })
    expect(only.cards()).toHaveLength(1)
    expect(only.cards()[0]!.classList.contains('col-span-6')).toBe(true)
    expect(only.cards()[0]!.hasAttribute('data-featured')).toBe(false)
  })

  it('AC-18704.5: 통계 탭이 숨겨진 계정에는 매출 카드가 없고 묶음만 있다', () => {
    const { cards, container } = draw({ showSales: false })
    expect(screen.getByRole('region', { name: '오늘 처방 묶음' })).toBeTruthy()
    expect(cards().map(spoken)[0]).toBe('충격파6건')
    expect(cards().some((card) => card.hasAttribute('data-featured'))).toBe(false)
    expect(container.textContent).not.toContain('매출')
    expect(delays(cards())[0]).toBe('160ms')
  })

  it('AC-18704.5: 의사랑 의원은 매출 카드만, 물리치료 묶음 하나뿐이어도 매출 카드만이고 제목도 매출이다', () => {
    for (const over of [{ uis: true }, { groups: [GROUPS[1]!] }]) {
      const { cards } = draw(over)
      const section = screen.getByRole('region', { name: '오늘 매출' })
      expect(cards()).toHaveLength(1)
      expect(within(section).getByText('위에서 고른 날짜를 따라가요')).toBeTruthy()
      cleanup()
    }
  })

  it('AC-18704.5: 그릴 카드가 하나도 없으면 줄 전체가 없다', () => {
    expect(draw({ uis: true, showSales: false }).container.innerHTML).toBe('')
    cleanup()
    expect(draw({ groups: [GROUPS[1]!], showSales: false }).container.innerHTML).toBe('')
  })
})

// 폰 맞춤(specs/mobile-ui AC-18701.5): 위 숫자 카드 줄과 같은 2열 · 같은 폰 카드, 넓은 빈 칸은 폰에서 남은 칸만. 768px 이상은 그대로
describe('MoneySection 폰 맞춤 (mobile-ui)', () => {
  const PHONE_CARD = METRIC_COMPACT.card.split(' ')

  it('AC-18701.5: 줄은 768px 미만 2열 · 사이 10px이고, 매출 · 묶음 숫자 카드는 모두 폰 좁은 카드(compact)다', () => {
    vi.mocked(MetricCard).mockClear()
    const { row, cards } = draw()
    for (const name of ['max-md:grid-cols-2', 'max-md:gap-2.5']) expect(row().classList.contains(name)).toBe(true)
    expect(vi.mocked(MetricCard).mock.calls.length).toBeGreaterThan(1)
    for (const [props] of vi.mocked(MetricCard).mock.calls) expect(props.compact).toBe(true)
    for (const card of cards()) for (const name of PHONE_CARD) expect(card.classList.contains(name)).toBe(true)
  })

  it('AC-18701.5: 매출 칸이 비었어도(빈 카드) 같은 폰 카드다', () => {
    const { cards } = draw({ sales: null, bitSales: null })
    for (const name of PHONE_CARD) expect(cards()[0]!.classList.contains(name)).toBe(true)
  })

  it('AC-18701.5: 묶음 없음 넓은 빈 칸은 폰에서 남은 칸만 — 매출 칸이 있으면 1칸, 없으면 2칸이고 768px 이상은 5칸 · 6칸 그대로다', () => {
    const { cards } = draw({ groups: [] })
    const wide = cards()[1]!
    expect(wide.classList.contains('col-span-5')).toBe(true)
    expect(wide.classList.contains('max-md:col-span-1')).toBe(true)
    cleanup()
    const only = draw({ groups: [], showSales: false }).cards()[0]!
    expect(only.classList.contains('col-span-6')).toBe(true)
    expect(only.classList.contains('max-md:col-span-2')).toBe(true)
  })
})
