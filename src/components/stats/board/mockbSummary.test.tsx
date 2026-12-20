// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import type { BoardCtx, CardModel, Delta, ItemId } from '@/types/statsBoard'
import type { BoardData } from './collect'
import { cardModel } from './models'
import { boardPeriod } from './periods'
import type { RenderValue } from './StatsBoard'
import { SummaryRow } from './SummaryRow'

// 요약 숫자 카드 넷(ui-mockb REQ-17205 AC-17205.3, design.md §5 통계 5, 시안 .stats-cards): 한 카드에 나눔선이던 위 4칸이 떨어진 숫자 카드 넷(사이 14px)이고,
// 카드마다 숫자 카드 모양(ds.metric.card) · 마우스 빛(data-track) · 등장(data-rise, 160 + i·94ms) · 늘고 준 뜻 테두리(좋아짐 positive · 나빠짐 negative · 없음 plain) ·
// 그 칸 카드 그림의 값으로 그린 작은 선(값이 두 점보다 적으면 없음 — 지어낸 선 없음). 누르면 그 카드로 간다(지금 그대로). 모델은 가짜이고 숫자는 지어낸 것이다

vi.mock('./models', () => ({ cardModel: vi.fn() }))
const model = vi.mocked(cardModel)

afterEach(cleanup)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const EMPTY_TABLE = { head: [], rows: [], lefts: [] }
const ok = (over: Partial<Extract<CardModel, { kind: 'ok' }>>): CardModel => ({
  kind: 'ok',
  num: null,
  phrase: null,
  delta: null,
  viz: null,
  alt: null,
  compare: null,
  table: EMPTY_TABLE,
  tags: [],
  ...over,
})
const count = (abs: number, better: 'up' | 'down' = 'up'): Delta => ({ abs, pct: 4.2, unit: '건', rate: false, better })

const DATA: BoardData = {
  period: boardPeriod({ key: 'q30d' }, { today: '2026-12-05', savedAt: null }),
  clinic: { name: '가상 의원', doctors: [{ code: 'D1', name: '원장 A' }], groups: [] },
  slices: {} as BoardData['slices'],
  notes: { helperOld: false, uisarang: false },
}

const renderValue: RenderValue = (value) => <b>{value.num === null ? value.phrase : `${value.num.value}${value.num.unit}`}</b>

// 요약 탭 위 4칸 = c19 내원 · c18 신환 · c1 총매출 · c5 한 번 평균 진료비(registry SUMMARY_CELLS)
const MODELS: Partial<Record<ItemId, CardModel>> = {
  c19: ok({ num: { value: 1200, unit: '건', digits: 0 }, delta: count(80), viz: { kind: 'spark', values: [30, 42, null, 38, 51], partialLast: false } }),
  c18: ok({ num: { value: 64, unit: '명', digits: 0 }, delta: count(-6) }),
  c1: ok({ num: { value: 3_400, unit: '만원', digits: 0 }, delta: null, viz: { kind: 'lines', labels: ['9월', '10월'], series: [{ name: '매출', values: [3100, 3400] }], unit: '만원' } }),
  c5: ok({ phrase: '아직 셀 수 없어요', viz: { kind: 'spark', values: [5], partialLast: false } }),
}

function draw() {
  model.mockImplementation((item) => MODELS[item.id] ?? { kind: 'empty', note: { title: '', text: '' } })
  const onJump = vi.fn()
  render(<SummaryRow tab="summary" data={DATA} ctx={ALL} renderValue={renderValue} onJump={onJump} />)
  const row = screen.getByRole('group', { name: '요약 위 4칸' })
  return { onJump, row, cards: within(row).getAllByRole('button') }
}

const tokens = (el: Element | null | undefined) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const hasAll = (el: Element | null | undefined, cls: string) => expect(tokens(el)).toEqual(expect.arrayContaining(cls.split(/\s+/).filter(Boolean)))
const hasNone = (el: Element | null | undefined, cls: string) => {
  for (const one of cls.split(/\s+/).filter(Boolean)) expect(tokens(el)).not.toContain(one)
}

describe('AC-17205.3 요약 숫자 카드 넷', () => {
  it('AC-17205.3: 줄은 카드 하나가 아니라 사이 14px 네 칸 격자이고, 칸마다 떨어진 숫자 카드(ds.metric.card · data-track · data-rise)다', () => {
    const { row, cards } = draw()
    hasAll(row, 'grid grid-cols-4 gap-3.5')
    hasNone(row, 'bg-surface shadow-st-card rounded-st')
    expect(cards).toHaveLength(4)
    for (const card of cards) {
      hasAll(card, ds.metric.card)
      expect(card.hasAttribute('data-track')).toBe(true)
      expect(card.hasAttribute('data-rise')).toBe(true)
    }
    expect(cards.map((card) => card.style.getPropertyValue('--rise-delay'))).toEqual(['160ms', '254ms', '348ms', '442ms'])
  })

  it('AC-17205.3: 테두리는 늘고 준 뜻 — 좋아짐 positive · 나빠짐 negative · 변화 없음 plain이다', () => {
    const { cards } = draw()
    hasAll(cards[0], ds.edge.positive)
    hasAll(cards[1], ds.edge.negative)
    hasAll(cards[2], ds.metric.plain)
    hasAll(cards[3], ds.metric.plain)
  })

  it('AC-17205.3: 작은 선은 그 칸 카드 그림의 유한한 값이 두 점 이상일 때만 그린다(선 긋기 data-draw, 늘고 준 색)', () => {
    const { cards } = draw()
    const lines = cards.map((card) => card.querySelector('svg[aria-hidden="true"] path[data-draw]'))
    expect(lines[0]).not.toBeNull()
    expect(lines[0]!.getAttribute('pathLength')).toBe('1')
    hasAll(lines[0], 'stroke-positive')
    expect(lines[1]).toBeNull() // 그림 없음
    expect(lines[2]).not.toBeNull() // 여러 줄 선의 첫 줄
    hasAll(lines[2], 'stroke-accent')
    expect(lines[3]).toBeNull() // 한 점뿐
  })

  it('AC-17205.3: 이름 · 값 글과 누르기는 지금 그대로다', () => {
    const { cards, onJump } = draw()
    expect(cards.map((card) => card.firstElementChild?.textContent)).toEqual(['내원', '신환', '총매출', '한 번 평균 진료비'])
    expect(cards.map((card) => card.querySelector('b')?.textContent)).toEqual(['1200건', '64명', '3400만원', '아직 셀 수 없어요'])
    fireEvent.click(cards[2]!)
    expect(onJump).toHaveBeenCalledWith('c1')
  })
})
