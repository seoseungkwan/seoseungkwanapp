// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, BoardItem, BoardViewId, CardModel, GroupPicks, OnGroupPick } from '@/types/statsBoard'
import type { BoardData } from './collect'
import { FOLD_KEY } from './fold'
import { cardDomId, groupDomId } from './GroupBlock'
import { cardModel } from './models'
import { boardPeriod } from './periods'
import { StatsBoard, boardItems, type CardHooks, type RenderCard, type RenderValue } from './StatsBoard'

// 통계 탭 틀(spec stats-board REQ-10002 · AC-10005.2, 시안 index.html stabs · statsHTML).
// 탭 줄(붙음 · 오른쪽 기간 글) → 관점 탭: 차례 + 탭 머리 + 위 4칸 + 처방 띠 + 묶음들 / 보고 탭: 받은 보고 화면.
// 카드는 renderCard(item, ctx, 'stats', hooks)로 받고, 모델은 가짜로 바꾼다(탭 모델은 Phase 2 다른 TASK)

vi.mock('./models', () => ({ cardModel: vi.fn() }))
const model = vi.mocked(cardModel)
const NOT_READY: CardModel = { kind: 'empty', note: { title: '', text: '준비 중' } }

const DATA: BoardData = {
  period: boardPeriod({ key: 'q30d' }, { today: '2026-12-05', savedAt: null }),
  clinic: {
    name: '샘플정형외과의원',
    doctors: [{ code: 'D1', name: '원장 A' }],
    groups: [
      { key: 'tPT', name: '물리치료', codes: ['PT101'] },
      { key: 'tDS', name: '도수치료', codes: ['DS060'] },
    ],
  },
  slices: {} as BoardData['slices'],
  notes: { helperOld: false, uisarang: false },
}
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const renderValue: RenderValue = (value) => <b>{value.num === null ? value.phrase : `${value.num.value}${value.num.unit}`}</b>
const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

type Docs = { names: readonly string[]; skip: readonly string[]; onToggle: (name: string) => void }
type GroupPick = { picks: GroupPicks; onPick: OnGroupPick }
type Over = { view?: BoardViewId; items?: string[]; lead?: Partial<Record<string, ReactNode>>; docs?: Docs; data?: BoardData; groupPick?: GroupPick; deep?: ReactNode; deepCount?: number }
function draw(over: Over = {}) {
  const onView = vi.fn()
  const onNotice = vi.fn()
  const renderCard = vi.fn<RenderCard>((item: BoardItem, ctx: BoardCtx) => (
    <article data-rx={ctx.rx.kind === 'all' ? 'all' : ctx.rx.kind === 'group' ? ctx.rx.key : ctx.rx.code}>{item.title}</article>
  ))
  const props = (view: BoardViewId) => ({
    view,
    onView,
    data: over.data ?? DATA,
    items: over.items ?? ['c1', 'c2', 'c18'],
    renderCard,
    renderValue,
    report: <div>보고 탭 안</div>,
    onNotice,
    lead: over.lead ?? {},
    docs: over.docs,
    groupPick: over.groupPick,
    deep: over.deep,
    deepCount: over.deepCount,
  })
  const view = render(<StatsBoard {...props(over.view ?? 'summary')} />)
  const rerender = (next: BoardViewId) => view.rerender(<StatsBoard {...props(next)} />)
  return { onView, onNotice, renderCard, rerender }
}
const lastHooks = (renderCard: ReturnType<typeof draw>['renderCard']) => renderCard.mock.calls.at(-1)![3] as CardHooks
const foldButtons = () => screen.queryAllByRole('button', { name: /^(접기|펼치기)$/ })
// 관점 탭 본문 글(앞의 묶음 차례 글을 뺀다 — 차례에도 묶음 이름이 있어서)
const mainText = (panel: HTMLElement) => (panel.textContent ?? '').replace(within(panel).getByRole('navigation').textContent ?? '', '')

beforeEach(() => {
  model.mockReset()
  model.mockReturnValue(NOT_READY)
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('AC-10002.1 탭 줄', () => {
  it('AC-10002.1 · AC-10032.1 · AC-10034.4 · AC-10905.1: 탭 줄은 요약 8 · 매출 16 · 환자 15 · 재방문·끊김 14 · 진료·처방 9 · 원장님 15 · 운영·예약 12 · 보고 {고른 수} 차례다', () => {
    draw({ items: ['c1', 'c2', 'c18'] })
    const bar = screen.getByRole('tablist', { name: '통계 탭' })
    expect(within(bar).getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      '요약 8',
      '매출 16',
      '환자 15',
      '재방문·끊김 14',
      '진료·처방 9',
      '원장님 15',
      '운영·예약 12',
      '보고 3',
    ])
    expect(within(bar).getByRole('tab', { name: '요약 8' }).getAttribute('aria-selected')).toBe('true')
    expect(within(bar).getByRole('tab', { name: '보고 3' }).getAttribute('aria-selected')).toBe('false')
  })

  it('AC-20901.1: 깊이 보기 칸을 받으면 운영·예약 뒤 · 보고 앞에 깊이 보기 9가 있고 나머지는 그대로다. 누르면 그 탭을 고른다', () => {
    const { onView } = draw({ items: ['c1', 'c2', 'c18'], deep: <div>깊이 보기 안</div> })
    const bar = screen.getByRole('tablist', { name: '통계 탭' })
    expect(within(bar).getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      '요약 8',
      '매출 16',
      '환자 15',
      '재방문·끊김 14',
      '진료·처방 9',
      '원장님 15',
      '운영·예약 12',
      '깊이 보기 9',
      '보고 3',
    ])
    fireEvent.click(within(bar).getByRole('tab', { name: '깊이 보기 9' }))
    expect(onView).toHaveBeenCalledWith('deep')
  })

  it('AC-21101.1 · AC-21401.1: 화면이 처방 칸까지 있다고 하면 그 수가 탭에 보인다', () => {
    draw({ deep: <div>깊이 보기 안</div>, deepCount: 33 })
    expect(screen.getByRole('tab', { name: '깊이 보기 33' })).toBeTruthy()
  })

  it('AC-20901.3: 깊이 보기 탭은 받은 칸만 그리고, 오른쪽 글은 고른 기간과 상관없다는 말이며 원장님 체크 줄 · 카드가 없다', () => {
    const { renderCard } = draw({ view: 'deep', deep: <div>깊이 보기 안</div>, docs: { names: ['원장 A', '원장 B'], skip: [], onToggle: vi.fn() } })
    const bar = screen.getByRole('tablist', { name: '통계 탭' })
    expect(bar.nextElementSibling!.textContent).toBe('위에서 고른 기간과 상관없이 봐요')
    expect(screen.getByRole('tabpanel').textContent).toBe('깊이 보기 안')
    expect(screen.queryAllByRole('checkbox')).toEqual([])
    expect(document.body.textContent).not.toContain('원장 A')
    expect(renderCard).not.toHaveBeenCalled()
  })

  it('AC-10002.1·AC-17202.1: 화면을 내려도 머리 묶음(117px, 보는 중 띠가 있으면 162px) 바로 아래 붙어 있고(sticky) 오른쪽에 기간 글이 있다', () => {
    draw()
    const bar = screen.getByRole('tablist', { name: '통계 탭' })
    const strip = bar.parentElement!
    expect(tokens(strip)).toEqual(expect.arrayContaining(['sticky', 'top-29.25', 'group-has-[[data-view-band]]/app:top-40.5']))
    expect(tokens(strip)).not.toContain('top-25.5')
    // 본문 안쪽 감싸개에 좌우 여백이 없으므로(시안 .wrap · .subtabs) 띠를 그 밖으로 넓히지 않는다 — 넓히면 양쪽 24px이 본문 폭 밖으로 나간다
    expect(tokens(strip).filter((t) => /^-?m[xlr]-|^p[xlr]-/.test(t))).toEqual([])
    // 기간 이름만 굵게(시안 .plabel b) — 글 전체는 한 칸 안에 있다
    const label = within(strip).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '최근 30일 · 11/5–12/4 · 지난 30일과 비교')
    expect(label.parentElement).toBe(strip)
    expect(label.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy() // 탭 줄 오른쪽(뒤)
  })

  it('AC-10002.1: 좁은 PC(1024px)에서도 탭 줄은 줄지 않고(보고 탭까지 다 보임) 오른쪽 기간 글이 남는 자리에서 두 줄까지 줄을 바꾼다', () => {
    draw()
    const bar = screen.getByRole('tablist', { name: '통계 탭' })
    const label = within(bar.parentElement!).getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '최근 30일 · 11/5–12/4 · 지난 30일과 비교')
    // 탭 줄: 늘지 않고 제 폭(자리가 모자랄 때만 줄어 옆으로 밀림)
    expect(tokens(bar)).toEqual(expect.arrayContaining(['min-w-0', 'flex-[0_1_auto]']))
    expect(tokens(bar)).not.toContain('flex-auto')
    // 기간 글: 남는 자리만(바탕 폭 0), 낱말 단위 줄바꿈 · 두 줄까지
    expect(tokens(label)).toEqual(expect.arrayContaining(['min-w-0', 'flex-[1_1_0%]', 'text-right', 'break-keep', 'line-clamp-2']))
    expect(tokens(label)).not.toContain('shrink-0')
    expect(tokens(label)).not.toContain('whitespace-nowrap')
  })

  it('AC-10002.1: 탭을 누르면 onView로 그 탭을 고른다', () => {
    const { onView } = draw()
    fireEvent.click(screen.getByRole('tab', { name: '매출 16' }))
    expect(onView).toHaveBeenCalledWith('revenue')
    fireEvent.click(screen.getByRole('tab', { name: '보고 3' }))
    expect(onView).toHaveBeenLastCalledWith('report')
  })

  it('AC-10002.1: 보고 탭은 받은 보고 화면을 그리고 차례 · 위 4칸 · 묶음이 없다', () => {
    const { renderCard } = draw({ view: 'report' })
    expect(screen.getByRole('tabpanel', { name: '보고 3' }).textContent).toBe('보고 탭 안')
    expect(screen.queryByRole('navigation')).toBeNull()
    expect(renderCard).not.toHaveBeenCalled()
  })
})

describe('AC-10002.2 관점 탭 안 차례', () => {
  it('AC-10002.2: 탭 머리 → 위 4칸 → 묶음마다 제목 줄 · 카드 차례이고 처음엔 모두 펼쳐져 있다', () => {
    const { renderCard } = draw()
    const panel = screen.getByRole('tabpanel', { name: '요약 8' })
    expect(within(panel).getByRole('heading', { level: 2, name: '요약' })).toBeTruthy()
    expect(within(panel).getByText('카드 8개 · 묶음 2개')).toBeTruthy()
    const text = mainText(panel)
    const order = ['요약 위 4칸', '알림·목표', '평소와 다른 것', '치료별 이번 주 목표', '흐름·비교·자료 확인', '올해 매출 합계', '다른 정형외과와 견주면?']
    const seen = order.map((name) => (name === '요약 위 4칸' ? text.indexOf('내원') : text.indexOf(name)))
    expect(seen.every((at) => at >= 0)).toBe(true)
    expect([...seen].sort((a, b) => a - b)).toEqual(seen)
    expect(foldButtons().map((button) => button.textContent)).toEqual(['접기', '접기'])
    expect(renderCard.mock.calls.map(([item]) => item.id)).toEqual(['c72', 'c85', 'c91', 'c89', 'c101', 'c87', 'c88', 'c92'])
    expect(renderCard.mock.calls[0]!.slice(1, 3)).toEqual([ALL, 'stats'])
  })

  it('AC-10002.2: 탭마다 첫 묶음 앞 자리(lead)가 있다(의사랑 엑셀 카드 등)', () => {
    draw({ view: 'patients', lead: { patients: <div>의사랑 엑셀 카드</div> } })
    const text = mainText(screen.getByRole('tabpanel', { name: '환자 15' }))
    expect(text.indexOf('의사랑 엑셀 카드')).toBeGreaterThan(-1)
    expect(text.indexOf('의사랑 엑셀 카드')).toBeLessThan(text.indexOf('신환·내원'))
  })
})

describe('AC-10002.3 차례 자리', () => {
  // 옆 막대를 없애고 요약 줄 오른쪽 한 줄(ui-mockb AC-17205.2, 시안 B .summary-nav). 탭 칸은 한 칸이다
  it('AC-10002.3 · AC-17205.2: 차례는 옆 200px 칸이 아니라 탭 머리 줄(탭 이름 + 수) 오른쪽에 있고 탭 칸은 한 칸이다', () => {
    draw({ view: 'revenue' })
    const nav = screen.getByRole('navigation', { name: '매출 묶음' })
    const line = nav.parentElement!
    expect(within(line).getByRole('heading', { level: 2 }).textContent).toBe('매출')
    expect(tokens(line)).toEqual(expect.arrayContaining(['flex', 'justify-between']))
    expect(screen.getByRole('tabpanel').className).not.toContain('lg:grid-cols-[200px_minmax(0,1fr)]')
  })
})

describe('AC-10002.4 모두 접기 · 묶음 접기', () => {
  it('AC-10002.4: [모두 접기]는 모든 묶음을 접어 핵심 숫자 줄만 남기고 단추가 [모두 펼치기]가 된다', () => {
    const { renderCard } = draw({ view: 'revenue' })
    renderCard.mockClear()
    fireEvent.click(screen.getByRole('button', { name: '모두 접기' }))
    expect(renderCard).not.toHaveBeenCalled()
    expect(screen.getAllByRole('list', { name: /핵심 숫자$/ })).toHaveLength(4)
    expect(foldButtons().map((button) => button.textContent)).toEqual(['펼치기', '펼치기', '펼치기', '펼치기'])
    fireEvent.click(screen.getByRole('button', { name: '모두 펼치기' }))
    expect(foldButtons().map((button) => button.textContent)).toEqual(['접기', '접기', '접기', '접기'])
  })

  it('AC-10002.4: 묶음 [접기]/[펼치기]는 그 묶음만 바꾼다', () => {
    draw({ view: 'revenue' })
    fireEvent.click(foldButtons()[1]!)
    expect(foldButtons().map((button) => button.textContent)).toEqual(['접기', '펼치기', '접기', '접기'])
    expect(screen.getByRole('button', { name: '모두 접기' })).toBeTruthy()
    fireEvent.click(foldButtons()[1]!)
    expect(foldButtons().map((button) => button.textContent)).toEqual(['접기', '접기', '접기', '접기'])
  })
})

describe('AC-10002.5 접은 상태 기억', () => {
  it('AC-10002.5: 이 기기에서 접은 묶음은 다시 열어도 접혀 있다', () => {
    draw({ view: 'revenue' })
    fireEvent.click(foldButtons()[0]!)
    expect(JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]')).toEqual(['r1'])
    cleanup()
    draw({ view: 'revenue' })
    expect(foldButtons().map((button) => button.textContent)).toEqual(['펼치기', '접기', '접기', '접기'])
  })

  it('AC-10002.5: 저장소 읽기가 막히면 다 펼친 채다', () => {
    localStorage.setItem(FOLD_KEY, JSON.stringify(['r1', 'r2']))
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    draw({ view: 'revenue' })
    expect(foldButtons().map((button) => button.textContent)).toEqual(['접기', '접기', '접기', '접기'])
  })
})

describe('AC-10005.2 처방 띠 · 모든 처방별 카드가 그 처방으로', () => {
  it('AC-10005.2: 처방별 한눈에 줄 누르기(onRxPick)면 띠와 알림이 뜨고 카드 거르기가 그 처방이 된다', () => {
    const { renderCard, onNotice } = draw({ view: 'rx' })
    expect(screen.queryByText(/보는 중이에요/)).toBeNull()
    act(() => lastHooks(renderCard).onRxPick({ kind: 'group', key: 'tDS' }))
    expect(screen.getByText(/보는 중이에요/).closest('[role="status"]')!.textContent).toBe(
      '처방 도수치료로 보는 중이에요 · 처방으로 나눌 수 있는 카드만 바뀌어요처방 전체로',
    )
    expect(onNotice).toHaveBeenCalledWith('처방 도수치료로 봐요 · 처방으로 나눌 수 있는 카드가 모두 바뀌었어요')
    expect(renderCard.mock.calls.at(-1)![1]).toEqual({ doc: null, rx: { kind: 'group', key: 'tDS' }, cmp: 'prev' })
    expect(screen.getAllByRole('article').every((card) => card.getAttribute('data-rx') === 'tDS')).toBe(true)
  })

  it('AC-10005.2: 띠는 다른 관점 탭에도 남고 [처방 전체로]는 띠를 없애고 모두 처방 전체로 돌린다', () => {
    const { renderCard, rerender } = draw({ view: 'rx' })
    act(() => lastHooks(renderCard).onRxPick({ kind: 'code', code: 'DS060' }))
    rerender('revenue')
    expect(screen.getByRole('status').textContent).toContain('처방 DS060으로 보는 중이에요')
    fireEvent.click(screen.getByRole('button', { name: '처방 전체로' }))
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getAllByRole('article').every((card) => card.getAttribute('data-rx') === 'all')).toBe(true)
  })

  it('AC-10005.2: 같은 처방 줄을 다시 누르면 처방 전체로 돌아간다(알림 없음)', () => {
    const { renderCard, onNotice } = draw({ view: 'rx' })
    act(() => lastHooks(renderCard).onRxPick({ kind: 'group', key: 'tPT' }))
    act(() => lastHooks(renderCard).onRxPick({ kind: 'group', key: 'tPT' }))
    expect(screen.queryByRole('status')).toBeNull()
    expect(onNotice).toHaveBeenCalledTimes(1)
  })
})

describe('AC-10002.7 위 4칸 누르기 → 그 카드로', () => {
  it('AC-10002.7: 다른 탭 카드 칸이면 그 탭을 고르고, 그려지면 그 카드 자리로 간다(접힌 묶음은 펼친다)', () => {
    localStorage.setItem(FOLD_KEY, JSON.stringify(['p1']))
    const { onView, rerender } = draw()
    fireEvent.click(within(screen.getByRole('group', { name: '요약 위 4칸' })).getAllByRole('button')[0]!) // 내원 → c19(환자 탭)
    expect(onView).toHaveBeenCalledWith('patients')
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    rerender('patients')
    expect(document.getElementById(cardDomId('c19'))).not.toBeNull()
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(scroll.mock.contexts[0]).toBe(document.getElementById(cardDomId('c19')))
    expect(document.getElementById(groupDomId('p1'))).not.toBeNull()
  })
})

// 원장님 체크 칸(spec stats-board REQ-10044, design.md §28): 화면이 docs(이름 · 뺀 목록 · 바꾸기)를 넘기면 탭 줄 바로 아래(모든 탭 · 보고 탭) 체크 줄을 그리고,
// 카드 · 위 4칸 · 접힌 줄에 넘기는 ctx에 skip을 싣는다 — 뺀 이름이 없으면 skip 칸을 넣지 않는다(지금 ctx 모양 그대로)
describe('AC-10044.1 · AC-10044.4 원장님 체크 줄', () => {
  const NAMES = ['원장 A', '원장 B', '원장 C']
  const docs = (skip: readonly string[] = [], names: readonly string[] = NAMES): Docs => ({ names, skip, onToggle: vi.fn() })
  const ctxOf = (renderCard: ReturnType<typeof draw>['renderCard']) => renderCard.mock.calls.at(-1)![1]

  it('AC-10044.1: docs가 없으면 체크 줄이 없고 카드 ctx에 skip 칸이 없다', () => {
    const { renderCard } = draw()
    expect(screen.queryByRole('group', { name: '원장님 체크' })).toBeNull()
    expect('skip' in ctxOf(renderCard)).toBe(false)
  })

  it('AC-10044.1: 이름이 둘 이상이면 관점 탭 줄 바로 아래 · 탭 안 앞에 체크 줄을 그린다(처음 모두 체크)', () => {
    const { renderCard } = draw({ view: 'people', docs: docs() })
    const row = screen.getByRole('group', { name: '원장님 체크' })
    const strip = screen.getByRole('tablist', { name: '통계 탭' }).parentElement!
    const panel = screen.getByRole('tabpanel', { name: '원장님 15' })
    expect(strip.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(strip.contains(row)).toBe(false)
    expect(row.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(panel.contains(row)).toBe(false)
    expect((within(row).getAllByRole('checkbox') as HTMLInputElement[]).map((box) => box.checked)).toEqual([true, true, true])
    // 뺀 이름이 없으면 ctx 모양은 지금 그대로
    expect('skip' in ctxOf(renderCard)).toBe(false)
    expect(ctxOf(renderCard)).toEqual(ALL)
  })

  it('AC-10044.1: 보고 탭에서도 탭 줄 아래 · 보고 화면 앞에 체크 줄이 있다', () => {
    draw({ view: 'report', docs: docs(['원장 B']) })
    const row = screen.getByRole('group', { name: '원장님 체크' })
    const panel = screen.getByRole('tabpanel', { name: '보고 3' })
    expect(row.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('원장 B 빼고 보기')).toBeTruthy()
  })

  it('AC-10044.1: 이름이 하나 이하면 줄이 없고 아무도 빼지 않는다', () => {
    const { renderCard } = draw({ view: 'people', docs: docs([], ['원장 A']) })
    expect(screen.queryByRole('group', { name: '원장님 체크' })).toBeNull()
    expect('skip' in ctxOf(renderCard)).toBe(false)
  })

  it('AC-10044.2: 상자를 누르면 docs.onToggle(그 이름)을 부른다', () => {
    const one = docs()
    draw({ view: 'people', docs: one })
    fireEvent.click(screen.getByRole('checkbox', { name: '원장 B' }))
    expect(one.onToggle).toHaveBeenCalledExactlyOnceWith('원장 B')
  })

  it('AC-10044.4: 뺀 이름이 있으면 카드 · 위 4칸 · 접힌 줄 모델에 넘기는 ctx에 skip(뺀 이름 목록)을 싣는다', () => {
    localStorage.setItem(FOLD_KEY, JSON.stringify(['d2']))
    const { renderCard } = draw({ view: 'people', docs: docs(['원장 C']) })
    expect(ctxOf(renderCard)).toEqual({ ...ALL, skip: ['원장 C'] })
    // 위 4칸(SummaryRow) · 접힌 묶음 줄(GroupBlock)은 cardModel을 이 ctx로 부른다
    const calls = model.mock.calls.map(([item, , ctx]) => [item.id, ctx.skip] as const)
    expect(calls.some(([id, skip]) => id === 'c50' && skip?.join() === '원장 C')).toBe(true)
    expect(calls.every(([, skip]) => skip?.join() === '원장 C')).toBe(true)
  })

  it('AC-10044.9: 체크를 바꿔 docs가 바뀌면 탭을 다시 열지 않아도 새 skip으로 다시 그린다', () => {
    const onView = vi.fn()
    const renderCard = vi.fn<RenderCard>((item: BoardItem) => <article>{item.title}</article>)
    const props = (skip: readonly string[]) => ({
      view: 'people' as BoardViewId,
      onView,
      data: DATA,
      items: [],
      renderCard,
      renderValue,
      report: null,
      onNotice: vi.fn(),
      docs: docs(skip),
    })
    const view = render(<StatsBoard {...props([])} />)
    expect('skip' in renderCard.mock.calls.at(-1)![1]).toBe(false)
    view.rerender(<StatsBoard {...props(['원장 A', '원장 C'])} />)
    expect(renderCard.mock.calls.at(-1)![1].skip).toEqual(['원장 A', '원장 C'])
    expect(screen.getByText('원장 A · 원장 C 빼고 보기')).toBeTruthy()
    view.rerender(<StatsBoard {...props([])} />)
    expect('skip' in renderCard.mock.calls.at(-1)![1]).toBe(false)
  })
})

// 원장님 한 분이면 원장님 탭 접기(spec stats-board REQ-10052 · AC-10052.1 · AC-10052.2, design.md §32 '화면', 시안 board-many-doctors ?n=1 · notes.md 정한 것 11).
// 한 분 판단은 병원 자료 data.slices.people?.single === true로만 한다(people 조각이 없으면 한 분 아님 — 위 시험 자료 slices: {}가 그대로 지난다)
describe('AC-10052.1 · AC-10052.2 원장님 한 분이면 원장님 탭 접기', () => {
  const ONE_NOTE = '원장님이 한 분이라 원장님별로 나눠 보는 카드는 접어 두었어요. 원장님이 두 분 이상이면 보여요.'
  const THREE = [
    { code: 'D1', name: '원장 A' },
    { code: 'D2', name: '원장 B' },
    { code: 'D3', name: '원장 C' },
  ]
  const withPeople = (single: boolean, doctors: BoardData['clinic']['doctors'] = DATA.clinic.doctors): BoardData => ({
    ...DATA,
    clinic: { ...DATA.clinic, doctors },
    slices: { people: { single } } as unknown as BoardData['slices'],
  })
  const SINGLE = withPeople(true)
  const tabTexts = () => within(screen.getByRole('tablist', { name: '통계 탭' })).getAllByRole('tab').map((tab) => tab.textContent)

  it('AC-10052.1 · AC-17706.4: 원장님 탭 숫자는 그린 카드 수(2)이고 다른 탭 숫자 · 보고 탭 수는 그대로다', () => {
    draw({ data: SINGLE, items: ['c1', 'c2', 'c18'] })
    expect(tabTexts()).toEqual(['요약 8', '매출 16', '환자 15', '재방문·끊김 14', '진료·처방 9', '원장님 2', '운영·예약 12', '보고 3'])
  })

  it('AC-10052.1 · AC-17706.4: 탭 머리는 카드 2개 · 묶음 1개, 왼쪽 묶음 목록은 환자·매출 하나(2), 그린 카드는 원장님별 Block(c51) · 목표(c60) 둘이다', () => {
    const { renderCard } = draw({ view: 'people', data: SINGLE })
    const panel = screen.getByRole('tabpanel', { name: '원장님 2' })
    expect(within(panel).getByText('카드 2개 · 묶음 1개')).toBeTruthy()
    const nav = within(panel).getByRole('navigation', { name: '원장님 묶음' })
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['환자·매출 2'])
    expect(within(panel).getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['원장님', '환자·매출'])
    expect(mainText(panel)).not.toContain('진료·치료')
    expect([...new Set(renderCard.mock.calls.map(([item]) => item.id))]).toEqual(['c51', 'c60'])
    expect(foldButtons().map((button) => button.textContent)).toEqual(['접기'])
  })

  it('AC-10052.1: 위 칸 자리에 안내 카드(정보 아이콘은 화면 읽기에서 숨김 + 글)를 두고 위 칸은 그리지 않는다', () => {
    draw({ view: 'people', data: SINGLE })
    const panel = screen.getByRole('tabpanel', { name: '원장님 2' })
    expect(within(panel).queryByRole('group', { name: /^원장님 위/ })).toBeNull()
    expect(model.mock.calls.some(([item]) => item.id === 'c50')).toBe(false)
    const text = within(panel).getByText(ONE_NOTE)
    const box = text.parentElement!
    expect(box.textContent).toBe(ONE_NOTE)
    expect(tokens(box)).toEqual(expect.arrayContaining(['rounded-st', 'bg-surface', 'shadow-st-card']))
    const icon = box.querySelector('svg')!
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    // 탭 머리 → 안내 카드 → 첫 묶음 차례
    const main = mainText(panel)
    expect(main.indexOf('카드 2개 · 묶음 1개')).toBeLessThan(main.indexOf(ONE_NOTE))
    expect(main.indexOf(ONE_NOTE)).toBeLessThan(main.indexOf('환자·매출'))
  })

  it('AC-10052.1: [모두 접기]는 그린 묶음 하나만 접고 [모두 펼치기]가 된다', () => {
    draw({ view: 'people', data: SINGLE })
    fireEvent.click(screen.getByRole('button', { name: '모두 접기' }))
    expect(foldButtons().map((button) => button.textContent)).toEqual(['펼치기'])
    expect(screen.getByRole('button', { name: '모두 펼치기' })).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(FOLD_KEY) ?? '[]')).toEqual(['d1'])
  })

  it('AC-10052.1: 다른 탭은 그대로다(매출 탭 카드 16장 · 위 4칸 · 안내 카드 없음, 보고 탭 화면)', () => {
    const { renderCard, rerender } = draw({ view: 'revenue', data: SINGLE })
    const panel = screen.getByRole('tabpanel', { name: '매출 16' })
    expect(within(panel).getByText('카드 16개 · 묶음 4개')).toBeTruthy()
    expect(within(panel).getByRole('group', { name: '매출 위 4칸' })).toBeTruthy()
    expect(within(panel).queryByText(ONE_NOTE)).toBeNull()
    expect(new Set(renderCard.mock.calls.map(([item]) => item.id)).size).toBe(16)
    rerender('report')
    expect(screen.getByRole('tabpanel', { name: '보고 3' }).textContent).toBe('보고 탭 안')
  })

  it('AC-10052.2: 원장님 두 분 이상(single 거짓)이면 체크로 한 분만 남겨도 카드 15장 · 묶음 둘 · 위 칸(남은 한 분 매출 한 칸)이 그대로다', () => {
    const docs: Docs = { names: THREE.map((one) => one.name), skip: ['원장 B', '원장 C'], onToggle: vi.fn() }
    const { renderCard } = draw({ view: 'people', data: withPeople(false, THREE), docs })
    const panel = screen.getByRole('tabpanel', { name: '원장님 15' })
    expect(within(panel).getByText('카드 15개 · 묶음 2개')).toBeTruthy()
    const row = within(panel).getByRole('group', { name: '원장님 위 1칸' })
    expect(within(row).getAllByRole('button').map((cell) => cell.firstElementChild?.textContent)).toEqual(['원장 A 매출'])
    expect(within(panel).queryByText(ONE_NOTE)).toBeNull()
    expect(new Set(renderCard.mock.calls.map(([item]) => item.id)).size).toBe(15)
    expect(foldButtons()).toHaveLength(2)
  })

  it('AC-10052.1 · AC-10052.2 · AC-17706.4: boardItems — single이면 원장님 탭은 c51 · c60(목록 차례), single 거짓 · people 조각 없음 · 다른 탭은 itemsOf 그대로다', () => {
    expect(boardItems('people', SINGLE).map((item) => item.id)).toEqual(['c51', 'c60'])
    expect(boardItems('people', withPeople(false))).toHaveLength(15)
    expect(boardItems('people', DATA)).toHaveLength(15)
    expect(boardItems('revenue', SINGLE)).toHaveLength(16)
    expect(boardItems('retention', SINGLE)).toHaveLength(14)
  })
})

// 원장님 탭 묶음 고르기(spec stats-board REQ-10053 · AC-10053.10 · AC-10053.11, design.md §33 '잇기'): 화면이 groupPick(picks · onPick)을 주면
// 카드 · 위 4칸 · 접힌 줄에 넘기는 ctx에 picks를 싣고(카드 칸이 하나라도 있을 때만 — skip과 같은 방식) hooks.onPick = 받은 onPick이다
describe('AC-10053.10 · AC-10053.11 묶음 고르기 잇기', () => {
  const ctxOf = (renderCard: ReturnType<typeof draw>['renderCard']) => renderCard.mock.calls.at(-1)![1]
  const pickOf = (picks: GroupPicks = {}): GroupPick => ({ picks, onPick: vi.fn<OnGroupPick>() })

  it('AC-10053.11: groupPick이 없으면 카드 ctx에 picks 칸이 없고(지금 ctx 그대로) hooks에 onPick이 없다', () => {
    const { renderCard } = draw({ view: 'people' })
    expect('picks' in ctxOf(renderCard)).toBe(false)
    expect(ctxOf(renderCard)).toEqual(ALL)
    expect('onPick' in lastHooks(renderCard)).toBe(false)
  })

  it('AC-10053.11 · AC-10053.10: 빈 picks면 ctx에 picks 칸이 없고(지금 ctx 그대로) hooks.onPick = 받은 onPick이다', () => {
    const one = pickOf()
    const { renderCard } = draw({ view: 'people', groupPick: one })
    expect('picks' in ctxOf(renderCard)).toBe(false)
    expect(ctxOf(renderCard)).toEqual(ALL)
    expect(lastHooks(renderCard).onPick).toBe(one.onPick)
    expect(model.mock.calls.every(([, , ctx]) => !('picks' in ctx))).toBe(true)
  })

  it('AC-10053.11: picks에 카드 칸이 있으면 카드 · 위 4칸 · 접힌 줄 모델에 넘기는 ctx에 picks(받은 객체 그대로)를 싣는다 — skip과 함께', () => {
    localStorage.setItem(FOLD_KEY, JSON.stringify(['d2']))
    const picks: GroupPicks = { c55: ['도수치료'], c54: ['물리치료', '도수치료'] }
    const docs: Docs = { names: ['원장 A', '원장 B'], skip: ['원장 B'], onToggle: vi.fn() }
    const { renderCard } = draw({ view: 'people', groupPick: pickOf(picks), docs })
    expect(ctxOf(renderCard)).toEqual({ ...ALL, skip: ['원장 B'], picks })
    expect(ctxOf(renderCard).picks).toBe(picks)
    const calls = model.mock.calls.map(([item, , ctx]) => [item.id, ctx.picks] as const)
    expect(calls.some(([id]) => id === 'c50')).toBe(true)
    expect(calls.every(([, one]) => one === picks)).toBe(true)
  })

  it('AC-10053.11: 체크를 바꿔 picks가 바뀌면 탭을 다시 열지 않아도 새 picks로 다시 그리고, 비면 picks 칸이 빠진다', () => {
    const renderCard = vi.fn<RenderCard>((item: BoardItem) => <article>{item.title}</article>)
    const onPick = vi.fn<OnGroupPick>()
    const props = (picks: GroupPicks) => ({
      view: 'people' as BoardViewId,
      onView: vi.fn(),
      data: DATA,
      items: [],
      renderCard,
      renderValue,
      report: null,
      onNotice: vi.fn(),
      groupPick: { picks, onPick },
    })
    const view = render(<StatsBoard {...props({})} />)
    expect('picks' in renderCard.mock.calls.at(-1)![1]).toBe(false)
    const next: GroupPicks = { c55: ['물리치료'] }
    view.rerender(<StatsBoard {...props(next)} />)
    expect(renderCard.mock.calls.at(-1)![1].picks).toBe(next)
    expect((renderCard.mock.calls.at(-1)![3] as CardHooks).onPick).toBe(onPick)
    view.rerender(<StatsBoard {...props({})} />)
    expect('picks' in renderCard.mock.calls.at(-1)![1]).toBe(false)
  })
})
