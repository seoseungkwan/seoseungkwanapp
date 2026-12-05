// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, BoardItem, CardModel, ItemId } from '@/types/statsBoard'
import type { BoardData } from './collect'
import { GroupBlock, cardDomId, groupDomId } from './GroupBlock'
import { cardModel } from './models'
import { boardPeriod } from './periods'
import { BOARD_GROUPS, itemsOf } from './registry'
import type { CardHooks, RenderValue } from './StatsBoard'

// 묶음 한 칸(spec stats-board AC-10002.2 · AC-10002.4 · AC-10002.6, 시안 index.html groupHTML).
// 펼침: 제목 줄(`{묶음 이름}` · `카드 {n}개` · [접기]) → 카드(renderCard, 줄 짓기 pack). 접힘: 핵심 숫자 3개 + `외 {n}개` 한 줄.
// 핵심 숫자는 카드 모델에서 읽고(거르기를 못 따르는 카드는 처방 전체로 — 시안 keyLine), 모양은 renderValue가 준다

vi.mock('./models', () => ({ cardModel: vi.fn() }))
const model = vi.mocked(cardModel)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const NOT_READY: CardModel = { kind: 'empty', note: { title: '', text: '준비 중' } }
const ok = (over: Partial<Extract<CardModel, { kind: 'ok' }>>): CardModel => ({
  kind: 'ok',
  num: null,
  phrase: null,
  delta: null,
  viz: null,
  alt: null,
  compare: null,
  table: { head: [], rows: [], lefts: [] },
  tags: [],
  ...over,
})
const DATA: BoardData = {
  period: boardPeriod({ key: 'q30d' }, { today: '2026-12-05', savedAt: null }),
  clinic: { name: '샘플정형외과의원', doctors: [], groups: [] },
  slices: {} as BoardData['slices'],
  notes: { helperOld: false, uisarang: false },
}
const HOOKS: CardHooks = { onRxPick: () => {}, onJump: () => {} }
const renderValue: RenderValue = (value) => (
  <b>
    {value.num === null ? value.phrase : `${value.num.value}${value.num.unit}`}
    {value.delta === null ? '' : ` Δ${value.delta.abs}`}
  </b>
)
const group = (id: string) => BOARD_GROUPS.find((one) => one.id === id)!
const itemsIn = (id: string) => itemsOf(group(id).tab).filter((one) => one.group === id)

function draw(id: string, folded: boolean, ctx: BoardCtx = ALL) {
  const onFold = vi.fn()
  const renderCard = vi.fn((item: BoardItem) => <article>{item.title}</article>)
  render(
    <GroupBlock
      group={group(id)}
      items={itemsIn(id)}
      folded={folded}
      onFold={onFold}
      data={DATA}
      ctx={ctx}
      renderCard={renderCard}
      renderValue={renderValue}
      hooks={HOOKS}
    />,
  )
  return { onFold, renderCard, section: screen.getByRole('region', { name: group(id).name }) }
}

function useModels(map: Partial<Record<ItemId, CardModel>>) {
  model.mockImplementation((item) => map[item.id] ?? NOT_READY)
}

// 중괄호: beforeEach가 함수를 돌려주면 vitest가 끝날 때 부르는 정리 함수로 본다
beforeEach(() => {
  model.mockReset()
})
afterEach(cleanup)

describe('AC-10002.2 묶음 제목 줄 → 카드', () => {
  it('AC-10002.2 · AC-10034.1: 제목 줄은 `{묶음 이름}` · `카드 {n}개` · [접기]이고 그 아래 카드가 표 차례로 나온다', () => {
    useModels({})
    const { renderCard, section } = draw('r2', false)
    const heading = within(section).getByRole('heading', { level: 2, name: '매출 나눠 보기' })
    expect(heading.id).toBe(groupDomId('r2'))
    expect(within(section).getByText('카드 4개')).toBeTruthy()
    const button = within(section).getByRole('button', { name: '접기' })
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(renderCard.mock.calls.map(([item]) => item.id)).toEqual(['c3', 'c4', 'c9', 'c14'])
    expect(renderCard.mock.calls[0]!.slice(1)).toEqual([ALL, 'stats', HOOKS])
    expect(within(section).getAllByRole('article').map((card) => card.textContent)).toEqual(['급여·비급여·기타', '치료별 매출', '처방 한 건 값 흐름', '한 번에 낸 진료비별 내원'])
  })

  it('AC-10002.6: 카드는 줄 짓기(pack) 모양으로 놓이고 카드 자리마다 id가 있다', () => {
    useModels({})
    draw('s2', false)
    const spot = (id: ItemId) => document.getElementById(cardDomId(id))!
    expect(spot('c89').parentElement!.className).toContain('grid-cols-3')
    expect(spot('c87').parentElement!.className).toContain('grid-cols-2')
    expect(spot('c92').parentElement!.className).toContain('grid-cols-1')
    expect(spot('c89').parentElement).toBe(spot('c101').parentElement)
  })
})

describe('AC-10002.4 묶음 접기', () => {
  it('AC-10002.4: 접은 묶음은 카드 대신 핵심 숫자 3개와 `외 {n}개` 한 줄이고 단추는 [펼치기]다', () => {
    useModels({
      c3: ok({ phrase: '비급여가 늘었어요' }),
      c4: ok({ num: { value: 1940, unit: '만원', digits: 0 }, delta: { abs: 120, pct: 6.6, unit: '만원', rate: false, better: 'up' } }),
    })
    const { renderCard, section, onFold } = draw('r2', true)
    expect(renderCard).not.toHaveBeenCalled()
    const line = within(section).getByRole('list', { name: '매출 나눠 보기 핵심 숫자' })
    expect(within(line).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '급여·비급여·기타 비급여가 늘었어요',
      '치료별 매출 1940만원 Δ120',
      '처방 한 건 값 흐름',
      '외 1개',
    ])
    const button = within(section).getByRole('button', { name: '펼치기' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(button)
    expect(onFold).toHaveBeenCalledTimes(1)
  })

  it('AC-10002.4: 카드가 셋 이하면 `외 {n}개`가 없다', () => {
    useModels({})
    const { section } = draw('s1', true)
    expect(within(section).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['평소와 다른 것', '목표를 얼마나 채웠나요?', '치료별 이번 주 목표'])
  })

  it('AC-10002.4: 핵심 숫자는 거르기를 못 따르는 카드면 처방 전체 · 원장님 전체로 센다(시안 keyLine)', () => {
    useModels({})
    const pick: BoardCtx = { doc: 'D1', rx: { kind: 'group', key: 'tDS' }, cmp: 'prev' }
    draw('r2', true, pick)
    const ctxOf = (id: ItemId) => model.mock.calls.find(([item]) => item.id === id)![2]
    expect(ctxOf('c3')).toEqual({ doc: 'D1', rx: { kind: 'all' }, cmp: 'prev' }) // c3 처방별 ×, 원장님별 ○
    expect(ctxOf('c4')).toEqual(pick) // c4 처방별 ○ · 원장님별 ○
    expect(ctxOf('c9')).toEqual({ doc: null, rx: { kind: 'group', key: 'tDS' }, cmp: 'prev' }) // c9 처방별 ○, 원장님별 ×
  })
})
