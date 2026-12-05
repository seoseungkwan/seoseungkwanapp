// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BOARD_TEMPLATES } from '@/components/stats/board/registry'
import type { BoardCtx, BoardItem, BoardPeriod, ItemId } from '@/types/statsBoard'
import { Preview, type PreviewProps } from './Preview'

// 보고 탭 오른쪽 미리 보기(spec stats-board AC-10021.3, 시안 index.html?s=report, TASK-9).
// 카드는 부모가 준 renderCard(item, ctx, 'preview')로 그린다(카드 틀은 TASK-6, 잇기는 TASK-21). 이름·숫자는 지어낸 값이다. 2026-12-05는 토요일이다

afterEach(cleanup)

const MONTHLY = BOARD_TEMPLATES.find((tpl) => tpl.id === 'monthly')!.items
const LAST: BoardPeriod = {
  key: 'last',
  name: '지난달',
  range: { from: '2026-11-01', to: '2026-11-30' },
  prev: { from: '2026-10-01', to: '2026-10-31' },
  prevName: '10월',
  yoy: null,
  partial: false,
  savedAt: '2026-12-05T08:55:00+09:00',
  today: '2026-12-05',
}
const THIS: BoardPeriod = {
  ...LAST,
  key: 'this',
  name: '이번 달',
  range: { from: '2026-12-01', to: '2026-12-04' },
  prev: { from: '2026-11-01', to: '2026-11-04' },
  prevName: '11월',
  partial: true,
}

const card = vi.fn((item: BoardItem, ctx: BoardCtx, mode: 'preview') => (
  <article data-card={item.id} data-mode={mode} data-ctx={JSON.stringify(ctx)}>
    {item.title}
  </article>
))

function draw(over: Partial<PreviewProps> = {}) {
  const props: PreviewProps = {
    clinicName: '샘플정형외과의원',
    templateName: '월말 원장님 보고',
    changed: false,
    period: LAST,
    items: MONTHLY,
    renderCard: card,
    onRemove: vi.fn(),
    ...over,
  }
  render(<Preview {...props} />)
  return props
}

const paper = () => screen.getByRole('region', { name: '보고 미리 보기' })
const shown = () => [...document.querySelectorAll<HTMLElement>('[data-card]')].map((el) => el.dataset.card)

describe('AC-10021.3 Preview: 머리', () => {
  it('AC-10021.3: 머리는 {병원 이름} / {틀 이름} / {범위} · 비교 {비교 범위} · {M/D (요일)} 만듦 · {n}개 항목이다', () => {
    draw()
    const head = paper().querySelector('header')!
    expect(within(head).getByText('샘플정형외과의원')).toBeTruthy()
    expect(within(head).getByRole('heading', { level: 2 }).textContent).toBe('월말 원장님 보고')
    expect(within(head).getByText('11/1–11/30 · 비교 10/1–10/31 · 12/5 (토) 만듦 · 15개 항목')).toBeTruthy()
  })

  it('AC-10021.3 · AC-10037.5: 바뀐 틀이면 제목 옆에 · 바뀜, 아직 끝나지 않은 달이면 범위 뒤에 (아직 세는 중)이다', () => {
    draw({ changed: true, period: THIS, items: ['c1'] })
    const head = paper().querySelector('header')!
    expect(within(head).getByRole('heading', { level: 2 }).textContent).toBe('월말 원장님 보고· 바뀜')
    expect(within(head).getByText('· 바뀜').className).toContain('text-warning')
    expect(within(head).getByText('12/1–12/4 (아직 세는 중) · 비교 11/1–11/4 · 12/5 (토) 만듦 · 1개 항목')).toBeTruthy()
  })

  it('AC-10021.3: 비교 기간이 없으면 비교 글을 뺀다', () => {
    draw({ period: { ...LAST, prev: null } })
    expect(within(paper()).getByText('11/1–11/30 · 12/5 (토) 만듦 · 15개 항목')).toBeTruthy()
  })
})

describe('AC-10021.3 Preview: 고른 카드', () => {
  it('AC-10021.3: 고른 카드만 통계 탭 차례로, preview 모양 · 처방 전체 · 원장님 전체 · 지난 기간 비교로 그린다', () => {
    card.mockClear()
    draw({ items: ['c93', 'c18', 'c1'] })
    expect(shown()).toEqual(['c1', 'c18', 'c93'])
    expect(card).toHaveBeenCalledTimes(3)
    for (const [, ctx, mode] of card.mock.calls) {
      expect(mode).toBe('preview')
      expect(ctx).toEqual({ doc: null, rx: { kind: 'all' }, cmp: 'prev' })
    }
  })

  it('AC-10021.3: 고른 것이 있는 묶음만 {탭} · {묶음} 제목이 있다', () => {
    draw({ items: ['c93', 'c18', 'c1', 'c5'] })
    const titles = within(paper()).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(titles).toEqual(['매출 · 한눈에', '환자 · 신환·내원', '운영·예약 · 예약'])
  })

  it('AC-10021.3: 작은·중간 카드는 둘씩 한 줄, 큰 카드와 혼자 남은 카드는 한 줄 전체다', () => {
    draw()
    const rows = [...document.querySelectorAll<HTMLElement>('[data-cols]')].map((row) => ({
      cols: row.dataset.cols,
      cards: [...row.querySelectorAll<HTMLElement>('[data-card]')].map((el) => el.dataset.card),
    }))
    expect(rows).toEqual([
      { cols: '1', cards: ['c85'] },
      { cols: '1', cards: ['c87'] },
      { cols: '2', cards: ['c1', 'c5'] },
      { cols: '1', cards: ['c2'] },
      { cols: '2', cards: ['c3', 'c4'] },
      { cols: '1', cards: ['c7'] },
      { cols: '1', cards: ['c18'] },
      { cols: '1', cards: ['c19'] },
      { cols: '1', cards: ['c28'] },
      { cols: '1', cards: ['c31'] },
      { cols: '1', cards: ['c35'] },
      { cols: '1', cards: ['c50'] },
      { cols: '1', cards: ['c93'] },
    ])
    const pair = document.querySelector<HTMLElement>('[data-cols="2"]')!
    expect(pair.className).toContain('grid-cols-2')
  })

  it('AC-10021.3: 카드마다 [×] 보고에서 빼기가 있고 누르면 그 카드 id로 부른다', () => {
    const props = draw({ items: ['c1', 'c18'] })
    const buttons = within(paper()).getAllByRole('button', { name: '보고에서 빼기' })
    expect(buttons).toHaveLength(2)
    expect(buttons[1]!.getAttribute('title')).toBe('보고에서 빼기')
    fireEvent.click(buttons[1]!)
    expect(props.onRemove).toHaveBeenCalledWith('c18' satisfies ItemId)
  })

  it('AC-10021.3·AC-10023.1: 인쇄(print.ts · globals.css)가 찾는 표시 — 미리 보기 뿌리 · 카드마다 · 묶음 제목마다, 두 칸 줄은 화면 폭 접두사 없이 둘이다', () => {
    draw({ items: ['c1', 'c5', 'c2'] })
    expect(paper().hasAttribute('data-board-preview')).toBe(true)
    expect(document.querySelectorAll('[data-board-preview]')).toHaveLength(1)
    const cards = [...paper().querySelectorAll<HTMLElement>('[data-board-card]')]
    expect(cards.map((el) => el.querySelector<HTMLElement>('[data-card]')!.dataset.card)).toEqual(['c1', 'c5', 'c2'])
    expect([...paper().querySelectorAll('[data-board-group-title]')].map((el) => el.textContent)).toEqual(['매출 · 한눈에'])
    const pair = paper().querySelector<HTMLElement>('[data-cols="2"]')!
    expect(pair.className.split(/\s+/)).toContain('grid-cols-2')
    expect(pair.className).not.toMatch(/max-md:|md:grid-cols/)
  })

  it('AC-10021.3: 하나도 없으면 머리 아래 왼쪽에서 보고에 넣을 항목을 골라 주세요다', () => {
    draw({ items: [] })
    expect(within(paper()).getByText('왼쪽에서 보고에 넣을 항목을 골라 주세요')).toBeTruthy()
    expect(within(paper()).getByText('11/1–11/30 · 비교 10/1–10/31 · 12/5 (토) 만듦 · 0개 항목')).toBeTruthy()
    expect(shown()).toEqual([])
  })
})
