// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, BoardItem, GroupPicks, OnGroupPick } from '@/types/statsBoard'
import { opsData } from './fixtures/ops'
import { skipBoard } from './fixtures/skip'
import { cardModel, MODELS, NOT_READY } from './models'
import { BOARD_ITEMS, BOARD_TABS, itemById, itemsOf } from './registry'
import { codeNamesOf, makeRenderCard, renderValue, rxPickOf, type CardEnv } from './renderCard'
import type { CardHooks } from './StatsBoard'

// 카드 잇기(spec stats-board TASK-21, design.md §4): renderCard가 registry 항목 · 모으기 결과(BoardData) · MODELS를 BoardCard에 잇는다.
// 카드 수 · 탭별 수는 registry(BOARD_ITEMS · BOARD_TABS · itemsOf)에서 읽는다 — 숫자를 박지 않는다

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DATA = opsData()

function env(over: Partial<CardEnv> = {}): CardEnv {
  return { data: DATA, items: [], onReport: vi.fn(), readOnly: false, onToast: vi.fn(), ...over }
}
function hooks(): CardHooks {
  return { onRxPick: vi.fn(), onJump: vi.fn() }
}
// 이 시험 자료(opsData)로 숫자가 나오는 운영·예약 카드 하나 · 처방으로 나눌 수 없는 카드 하나
const okItem = (): BoardItem => itemsOf('ops').find((item) => cardModel(item, DATA, ALL).kind === 'ok')!
// 큰 숫자 줄(headline)이 있는 카드여야 하므로 숫자를 카드 안 부품이 그리는 카드(c102 등 viz custom)는 건너뛴다
const plainItem = (): BoardItem =>
  itemsOf('ops').find((item) => {
    const model = cardModel(item, DATA, ALL)
    return !item.rx && model.kind === 'ok' && model.viz?.kind !== 'custom'
  })!

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AC-10025.1 모델 없는 카드 0개', () => {
  it('AC-10025.1: registry의 모든 항목(BOARD_ITEMS)이 MODELS에 모델을 갖고, 어느 카드도 준비 중 자리가 아니다', () => {
    const missing = BOARD_ITEMS.filter((item) => MODELS[item.id] === undefined).map((item) => item.id)
    expect(missing).toEqual([])
    const notReady = BOARD_ITEMS.filter((item) => {
      try {
        return cardModel(item, DATA, ALL) === NOT_READY
      } catch {
        return false // 던지는 모델은 모으기 · 모델 쪽 시험이 본다 — 여기서는 '준비 중'만 센다
      }
    })
    expect(notReady.map((item) => item.id)).toEqual([])
  })

  it('AC-10025.1: 탭별 카드 수의 합은 registry 항목 수와 같다(카드 수는 registry에서만 읽는다)', () => {
    const sum = BOARD_TABS.reduce((total, tab) => total + itemsOf(tab.id).length, 0)
    expect(sum).toBe(BOARD_ITEMS.length)
  })
})

describe('AC-10025.1 renderCard — 통계 탭 카드', () => {
  it('AC-10025.1: 통계 탭 카드는 그 항목 모델로 그린 BoardCard(id stats-{항목}, 제목)다', () => {
    const item = okItem()
    render(<>{makeRenderCard(env())(item, ALL, 'stats', hooks())}</>)
    const card = document.getElementById(`stats-${item.id}`)!
    expect(card).not.toBeNull()
    expect(card.getAttribute('data-id')).toBe(item.id)
    expect(within(card).getByRole('heading', { name: item.title })).toBeTruthy()
    expect(card.textContent).not.toContain('준비 중')
  })

  it('AC-10025.1: [더 보기] › 보고에 넣기는 보고 고르기(toggle)를 그 항목으로 부르고 알림 글을 띄운다. 이미 넣었으면 보고에서 빼기다', () => {
    const item = okItem()
    const one = env()
    const view = render(<>{makeRenderCard(one)(item, ALL, 'stats', hooks())}</>)
    fireEvent.click(within(document.getElementById(`stats-${item.id}`)!).getByRole('button', { name: '더 보기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '보고에 넣기' }))
    expect(one.onReport).toHaveBeenCalledWith(item.id)
    expect(one.onToast).toHaveBeenCalledWith(`'${item.title}' 카드를 보고에 넣었어요`)
    view.unmount()

    render(<>{makeRenderCard(env({ items: [item.id] }))(item, ALL, 'stats', hooks())}</>)
    fireEvent.click(within(document.getElementById(`stats-${item.id}`)!).getByRole('button', { name: '더 보기' }))
    expect(screen.getByRole('menuitem', { name: '보고에서 빼기' })).toBeTruthy()
  })

  it('AC-10025.2: 관리자 보는 중(readOnly)이면 카드에 보고에 넣기 · 빼기가 없다', () => {
    const item = okItem()
    render(<>{makeRenderCard(env({ readOnly: true, onReport: undefined }))(item, ALL, 'stats', hooks())}</>)
    const card = document.getElementById(`stats-${item.id}`)!
    const more = within(card).queryByRole('button', { name: '더 보기' })
    if (more !== null) fireEvent.click(more)
    expect(screen.queryByRole('menuitem', { name: /보고에/ })).toBeNull()
  })

  it('AC-10025.1: 처방으로 나눌 수 없는 카드에 처방 거르기가 걸리면 흐린 카드(data-dim)이고 거르기 없는 모델(base)을 흐리게 그린다', () => {
    const item = plainItem()
    const group = DATA.clinic.groups[0]!
    render(<>{makeRenderCard(env())(item, { ...ALL, rx: { kind: 'group', key: group.key } }, 'stats', hooks())}</>)
    const card = document.getElementById(`stats-${item.id}`)!
    expect(card.getAttribute('data-dim')).not.toBeNull()
    expect(card.querySelector('[data-part="headline"]')).not.toBeNull()
  })

  it("AC-10025.1: 92 [?] 글의 '{n}곳'은 받은 병원 수로 채운다(받은 가운데값이 없으면 '여러 곳')", () => {
    const item = itemById('c92')!
    render(<>{makeRenderCard(env())(item, ALL, 'stats', hooks())}</>)
    fireEvent.click(within(document.getElementById('stats-c92')!).getByRole('button', { name: '어떻게 세나요?' }))
    expect(document.getElementById('stats-c92')!.textContent).toContain('여러 곳')
    expect(document.getElementById('stats-c92')!.textContent).not.toContain('{n}')
  })

  it('AC-10025.1: 보고 미리 보기 카드(preview)는 id preview-{항목}이고 [더 보기] 메뉴가 없다', () => {
    const item = okItem()
    render(<>{makeRenderCard(env())(item, ALL, 'preview')}</>)
    const card = document.getElementById(`preview-${item.id}`)!
    expect(card).not.toBeNull()
    expect(within(card).queryByRole('button', { name: '더 보기' })).toBeNull()
  })
})

// 72 알림 줄 누르기(AC-10027.5): 통계 탭 카드는 hooks.onJump를 카드 틀 → 특수 부품으로 넘기고, 보고 미리 보기는 넘기지 않는다
describe('AC-10027.5 renderCard — 72 알림 줄 → hooks.onJump', () => {
  const withAlerts = {
    ...DATA,
    slices: {
      ...DATA.slices,
      summary: {
        ...DATA.slices.summary,
        alerts: { kind: 'ok' as const, range: '11/30~12/4', rows: [{ kind: 'up' as const, name: '신환', text: '신환 30명 · 평소보다 30% 많아요', range: '11/30~12/4' }] },
      },
    },
  }

  it('AC-10027.5: 통계 탭 72 카드의 알림 줄을 누르면 hooks.onJump(그 줄 카드 id)다', () => {
    const item = itemById('c72')!
    const one = hooks()
    render(<>{makeRenderCard(env({ data: withAlerts }))(item, ALL, 'stats', one)}</>)
    fireEvent.click(screen.getByRole('button', { name: /신환 30명/ }))
    expect(one.onJump).toHaveBeenCalledExactlyOnceWith('c18')
  })

  it('AC-10027.5: 보고 미리 보기 72 카드의 알림 줄은 단추가 아니다', () => {
    const item = itemById('c72')!
    render(<>{makeRenderCard(env({ data: withAlerts }))(item, ALL, 'preview')}</>)
    expect(screen.queryByRole('button', { name: /신환 30명/ })).toBeNull()
    expect(screen.getByText('신환 30명 · 평소보다 30% 많아요')).toBeTruthy()
  })
})

describe('AC-10025.4 표 줄 → 처방 거르기', () => {
  const groups = DATA.clinic.groups

  it('AC-10025.4: 묶음 줄 열쇠(묶음 열쇠 그대로 · group:열쇠)는 그 묶음, code:코드는 그 코드, 모르는 열쇠는 null이다', () => {
    const key = groups[0]!.key
    expect(rxPickOf(key, groups)).toEqual({ kind: 'group', key })
    expect(rxPickOf(`group:${key}`, groups)).toEqual({ kind: 'group', key })
    expect(rxPickOf('code:MM042', groups)).toEqual({ kind: 'code', code: 'MM042' })
    expect(rxPickOf('t9999999999999999', groups)).toBeNull()
    expect(rxPickOf('', groups)).toBeNull()
  })

  it("AC-10025.4: 코드 이름은 진료·처방 모으기의 'code:' 열쇠 이름표에서 코드만 남겨 넘긴다", () => {
    const data = { ...DATA, slices: { ...DATA.slices, rx: { ...DATA.slices.rx, names: { 'code:MM042': '물리치료 기본', 'code:DS060': '도수' } } } }
    expect(codeNamesOf(data)).toEqual({ MM042: '물리치료 기본', DS060: '도수' })
  })
})

describe('AC-10025.4 renderValue — 위 4칸 · 접힌 줄 값', () => {
  it('AC-10025.4: 큰 숫자는 카드 틀 숫자 모양(만 단위 · 단위 글)과 변화 글이다', () => {
    render(<>{renderValue({ num: { value: 1234, unit: '건', digits: 0 }, phrase: null, delta: { abs: 34, pct: 2.8, unit: '건', rate: false, better: 'up' } }, 'summary')}</>)
    expect(document.body.textContent).toContain('1,234')
    expect(document.body.textContent).toContain('건')
    expect(document.body.textContent).toContain('▲')
  })

  it('AC-10034.6: 위 칸 비율 변화도 앞%→이번%다', () => {
    render(<>{renderValue({ num: { value: 30.5, unit: '%', digits: 1 }, phrase: null, delta: { abs: 1.5, pct: null, unit: '%', rate: true, better: 'up' } }, 'summary')}</>)
    expect(document.body.textContent).toContain('29.0%→30.5%')
    expect(document.body.textContent).not.toMatch(/%p/)
  })

  it('AC-10025.4: 숫자가 없으면 한 줄 글을 그린다', () => {
    render(<>{renderValue({ num: null, phrase: '목표 82%', delta: null }, 'fold')}</>)
    expect(document.body.textContent).toBe('목표 82%')
  })
})

// 원장님 체크 칸(spec stats-board AC-10044.9, design.md §28): 카드 자리(CardSlot)는 처음 받은 ctx를 쥐지만(카드마다 처방 고르기),
// 뺀 원장님(skip)은 늘 지금 받은 ctx 값으로 모델을 그린다 — 체크를 바꾸면 탭을 다시 열지 않아도 그 자리에서 다시 그린다
describe('AC-10044.9 renderCard — 체크를 바꾸면 그 자리에서 다시 그림', () => {
  it('AC-10044.9: 같은 카드 자리에 skip이 달라진 ctx가 오면 새 skip으로 다시 그리고, skip이 빠지면 다시 모두 그린다', () => {
    const data = skipBoard()
    const item = itemById('c50')!
    const draw = makeRenderCard(env({ data }))
    const view = render(<>{draw(item, ALL, 'stats', hooks())}</>)
    const card = () => document.getElementById('stats-c50')!
    const first = card()
    expect(first.textContent).toContain('원장 C')
    view.rerender(<>{draw(item, { ...ALL, skip: ['원장 C'] }, 'stats', hooks())}</>)
    expect(card()).toBe(first) // 새 자리가 아니라 같은 자리
    expect(card().textContent).not.toContain('원장 C')
    expect(card().textContent).toContain('원장 A')
    view.rerender(<>{draw(item, ALL, 'stats', hooks())}</>)
    expect(card().textContent).toContain('원장 C')
  })

  it('AC-10044.9: 보고 미리 보기 카드도 지금 ctx의 skip을 따른다', () => {
    const data = skipBoard()
    const item = itemById('c56')!
    const draw = makeRenderCard(env({ data }))
    const view = render(<>{draw(item, ALL, 'preview')}</>)
    expect(document.getElementById('preview-c56')!.textContent).toContain('원장 C')
    view.rerender(<>{draw(item, { ...ALL, skip: ['원장 C'] }, 'preview')}</>)
    expect(document.getElementById('preview-c56')!.textContent).not.toContain('원장 C')
  })
})

// 원장님 탭 묶음 고르기(spec stats-board AC-10053.10 · AC-10053.11 · AC-10053.13, design.md §33 '잇기'): 카드 자리(CardSlot)는 처음 받은 ctx를 쥐어도
// 고른 묶음(picks)은 skip처럼 늘 지금 받은 ctx 값으로 모델을 그린다. 카드 열쇠는 그대로라 카드 안 탭 줄의 `묶음 고르기` 창이 열린 채 남는다.
// `묶음 고르기` 단추는 통계 탭 카드(mode stats · hooks 있음)에만 — 보는 중(readOnly · 보고에 넣기 없음)에도 있다. 시험 자료는 원장님 셋(skipBoard,
// 처방 묶음 주사 · 도수 · 충격파 · 물리치료 — 고르기 목록 차례 주사 → 도수 → 충격파 → 물리치료)
describe('AC-10053.10 · AC-10053.11 · AC-10053.13 renderCard — 묶음 고르기', () => {
  const PICK_BUTTON = /^묶음 고르기/
  const card = (mode: 'stats' | 'preview', id: string) => document.getElementById(`${mode}-${id}`)!
  /** 카드 안 탭 줄 탭 이름(aria-pressed 단추) */
  const tabNames = (el: HTMLElement) => [...el.querySelectorAll('button[aria-pressed]')].map((button) => button.textContent)
  const pickButton = (el: HTMLElement) => within(el).queryByRole('button', { name: PICK_BUTTON })
  const popup = (el: HTMLElement) => within(el).getByRole('group', { name: '보여 줄 묶음' })
  const pickHooks = (onPick: OnGroupPick): CardHooks => ({ ...hooks(), onPick })

  /** 통계 화면 흉내: 고른 묶음을 쥐고 picks가 있으면 ctx에 싣는다(StatsBoard와 같은 꼴) */
  function Board({ item, env: one, onPick }: { item: BoardItem; env: CardEnv; onPick: (card: string, chosen: string[], all: string[]) => void }) {
    const [picks, setPicks] = useState<GroupPicks>({})
    const [draw] = useState(() => makeRenderCard(one))
    const ctx: BoardCtx = Object.keys(picks).length === 0 ? ALL : { ...ALL, picks }
    return (
      <>
        {draw(item, ctx, 'stats', {
          ...hooks(),
          onPick: (id, chosen, all) => {
            onPick(id, chosen, all)
            setPicks((now) => ({ ...now, [id]: chosen }))
          },
        })}
      </>
    )
  }

  it('AC-10053.11: 같은 카드 자리에 picks가 달라진 ctx가 오면 새 picks로 그 자리에서 다시 그리고, picks가 빠지면 처음 고름으로 돌아간다', () => {
    const data = skipBoard()
    const item = itemById('c55')!
    const draw = makeRenderCard(env({ data }))
    const view = render(<>{draw(item, ALL, 'stats', hooks())}</>)
    const first = card('stats', 'c55')
    expect(tabNames(first)).toEqual(['주사', '도수', '충격파'])
    view.rerender(<>{draw(item, { ...ALL, picks: { c55: ['물리치료', '충격파'] } }, 'stats', hooks())}</>)
    expect(card('stats', 'c55')).toBe(first) // 새 자리가 아니라 같은 자리
    expect(tabNames(first)).toEqual(['충격파', '물리치료'])
    view.rerender(<>{draw(item, ALL, 'stats', hooks())}</>)
    expect(tabNames(card('stats', 'c55'))).toEqual(['주사', '도수', '충격파'])
  })

  it('AC-10053.11: 보고 미리 보기 카드도 지금 ctx의 picks를 따른다(단추는 없음)', () => {
    const data = skipBoard()
    const item = itemById('c54')!
    const draw = makeRenderCard(env({ data }))
    const view = render(<>{draw(item, ALL, 'preview')}</>)
    expect(tabNames(card('preview', 'c54'))).toEqual(['주사', '도수'])
    view.rerender(<>{draw(item, { ...ALL, picks: { c54: ['도수', '충격파'] } }, 'preview')}</>)
    expect(tabNames(card('preview', 'c54'))).toEqual(['도수', '충격파'])
    expect(pickButton(card('preview', 'c54'))).toBeNull()
  })

  it('AC-10053.10 · AC-10053.11: 통계 탭 카드의 `묶음 고르기`로 체크를 바꾸면 onPick이 불리고, 그 자리에서 다시 그리며 창은 열린 채다', () => {
    const data = skipBoard()
    const onPick = vi.fn<OnGroupPick>()
    render(<Board item={itemById('c55')!} env={env({ data })} onPick={onPick} />)
    const el = card('stats', 'c55')
    fireEvent.click(pickButton(el)!)
    fireEvent.click(within(popup(el)).getByRole('checkbox', { name: '물리치료' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('c55', ['주사', '도수', '충격파', '물리치료'], ['주사', '도수', '충격파', '물리치료'])
    expect(card('stats', 'c55')).toBe(el)
    expect(tabNames(el)).toEqual(['주사', '도수', '충격파', '물리치료'])
    // 창은 열린 채이고 새 고름으로 체크가 다시 그려진다
    expect(pickButton(el)!.getAttribute('aria-expanded')).toBe('true')
    expect((within(popup(el)).getByRole('checkbox', { name: '물리치료' }) as HTMLInputElement).checked).toBe(true)
    fireEvent.click(within(popup(el)).getByRole('checkbox', { name: '주사' }))
    expect(onPick).toHaveBeenLastCalledWith('c55', ['도수', '충격파', '물리치료'], ['주사', '도수', '충격파', '물리치료'])
    expect(tabNames(el)).toEqual(['도수', '충격파', '물리치료'])
    expect(popup(el)).toBeTruthy()
  })

  it('AC-10053.10: `묶음 고르기` 단추는 mode stats + hooks(onPick)일 때만 — hooks 없음 · onPick 없는 hooks · 보고 미리 보기는 단추가 없다', () => {
    const data = skipBoard()
    const item = itemById('c55')!
    const draw = makeRenderCard(env({ data }))
    const view = render(<>{draw(item, ALL, 'stats', pickHooks(vi.fn()))}</>)
    expect(pickButton(card('stats', 'c55'))).not.toBeNull()
    view.rerender(<>{draw(item, ALL, 'stats')}</>)
    expect(pickButton(card('stats', 'c55'))).toBeNull()
    view.rerender(<>{draw(item, ALL, 'stats', hooks())}</>)
    expect(pickButton(card('stats', 'c55'))).toBeNull()
    view.unmount()
    render(<>{draw(item, ALL, 'preview', pickHooks(vi.fn()))}</>)
    expect(pickButton(card('preview', 'c55'))).toBeNull()
  })

  it('AC-10053.13: 보는 중 카드(readOnly · 보고에 넣기 없음)도 mode stats · hooks.onPick이면 `묶음 고르기` 단추가 있고 체크를 바꾸면 onPick이 불린다', () => {
    const data = skipBoard()
    const onPick = vi.fn<OnGroupPick>()
    render(<>{makeRenderCard(env({ data, readOnly: true, onReport: undefined }))(itemById('c54')!, ALL, 'stats', pickHooks(onPick))}</>)
    const el = card('stats', 'c54')
    expect(within(el).queryByRole('button', { name: /보고에/ })).toBeNull()
    fireEvent.click(pickButton(el)!)
    fireEvent.click(within(popup(el)).getByRole('checkbox', { name: '충격파' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('c54', ['주사', '도수', '충격파'], ['주사', '도수', '충격파', '물리치료'])
  })
})
