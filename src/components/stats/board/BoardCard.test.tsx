// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, BoardItem, BoardPeriod, CardModel, Viz } from '@/types/statsBoard'
import { statsRange } from '@/components/stats/view'
import { BoardCard, type BoardCardProps } from './BoardCard'
import type { BoardRxGroup } from './collect'
import { DaysContext, type DaysView } from './days/context'
import { opsData } from './fixtures/ops'
import { MODELS } from './models/ops'
import { itemById } from './registry'
import { StayCodesContext } from './stay/context'
import type { StayCodesView } from './stay/useStayCodes'

// 카드 틀 하나(stats-board REQ-10004 · REQ-10005, design.md §8, 시안 index.html cardHTML): 제목 줄(제목 · 기간 꼬리표 · 상태 꼬리표 · [?] · […]) →
// 큰 숫자(또는 한 줄 글) + 변화 → 그림 → 비교 한 줄. [?] 펼치기, […] 표로 보기 · 표 복사 · 보고에 넣기, 처방 고르기(중간·큰 = 처방 전체 ▾, 작은 = 깔때기),
// 흐린 카드 꼬리표, 자료 없는 카드의 까닭 한 줄. 숫자 · 이름은 모두 지어낸 값이다

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const PERIOD: BoardPeriod = {
  key: 'q30d',
  name: '최근 30일',
  range: { from: '2026-11-05', to: '2026-12-04' },
  prev: { from: '2026-10-06', to: '2026-11-04' },
  prevName: '지난 30일',
  yoy: null,
  partial: false,
  savedAt: null,
  today: '2026-12-05',
}
const GROUPS: BoardRxGroup[] = [
  { key: 'tDS', name: '도수치료', codes: ['DS030', 'DS060'] },
  { key: 'tIJ', name: '주사', codes: ['IJ201'] },
]
const CODE_NAMES = { DS060: '도수치료 60분' }
const item = (id: string): BoardItem => {
  const found = itemById(id)
  if (found === undefined) throw new Error(id)
  return found
}
const BAD = /NaN|undefined|Infinity/

const TABLE = { head: ['구분', '금액'], rows: [['급여', '7,570만원'], ['비급여', '4,710만원']], lefts: [0] }
const BARS: Viz = { kind: 'bars', labels: ['10월', '11월', '12월'], values: [1210, 1284, 210], unit: '건', partialLast: true }
const ok = (over: Partial<Extract<CardModel, { kind: 'ok' }>> = {}): CardModel => ({
  kind: 'ok',
  num: { value: 12345, unit: '만원', digits: 0 },
  phrase: null,
  delta: { abs: 345, pct: 2.87, unit: '만원', rate: false, better: 'up' },
  viz: { kind: 'spark', values: [10, 12, 11, 14], partialLast: false },
  alt: null,
  compare: '지난 30일 1억 2,000만원 → 이번 1억 2,345만원',
  table: TABLE,
  tags: [],
  ...over,
})

function card(props: Partial<BoardCardProps> & { id?: string } = {}) {
  const { id = 'c3', ...rest } = props
  return render(
    <BoardCard
      item={item(id)}
      model={ok()}
      mode="stats"
      ctx={ALL}
      period={PERIOD}
      groups={GROUPS}
      codeNames={CODE_NAMES}
      onCtx={() => {}}
      onReport={() => {}}
      onToast={() => {}}
      {...rest}
    />,
  )
}
const article = (container: HTMLElement) => container.querySelector('article')!
const part = (container: HTMLElement, name: string) => container.querySelector(`[data-part="${name}"]`)

describe('AC-10004.1: 카드 틀 — 제목 줄 → 큰 숫자 + 변화 → 그림 → 비교 한 줄', () => {
  it('AC-10004.1: 제목 줄은 제목 · 기간 꼬리표 · 상태 꼬리표 · [?] · […] 차례다', () => {
    const { container } = card({ model: ok({ viz: BARS }) })
    const head = part(container, 'head')!
    const order = [...head.querySelectorAll('h3, [data-tag], button')].map((el) => (el.tagName === 'BUTTON' ? `[${el.getAttribute('aria-label')}]` : el.textContent))
    expect(order).toEqual(['급여·비급여·기타', '최근 30일', '아직 세는 중', '[어떻게 세나요?]', '[더 보기]'])
  })

  it('AC-10004.1: 본문은 제목 줄 → 큰 숫자 + 변화 → 그림 → 비교 한 줄 차례다', () => {
    const { container } = card()
    const parts = [...article(container).children].map((el) => el.getAttribute('data-part'))
    expect(parts).toEqual(['head', 'headline', 'viz', 'compare'])
    const headline = part(container, 'headline')!
    expect(headline.textContent).toContain('1억 2,345만원')
    expect(headline.textContent).toContain('▲ 345만원 +2.8%')
    expect(part(container, 'compare')!.textContent).toBe('지난 30일 1억 2,000만원 → 이번 1억 2,345만원')
  })

  it('AC-10004.1: 큰 숫자는 숫자가 오르는 움직임 자리(.cnt)이고 단위는 작게 따로다', () => {
    const { container } = card()
    const big = container.querySelector('.cnt')!
    expect(big.textContent).toBe('1억 2,345')
    expect(big.getAttribute('data-to')).toBe('12345')
    expect(big.nextElementSibling?.textContent).toBe('만원')
  })

  it('AC-10034.6: 비율 카드의 변화는 큰 숫자를 이번 값으로 써서 앞%→이번%다(%p 없음)', () => {
    const { container } = card({ model: ok({ num: { value: 42.1, unit: '%', digits: 1 }, delta: { abs: -2.4, pct: null, unit: '%', rate: true, better: 'up' } }) })
    expect(part(container, 'headline')!.textContent).toContain('44.5%→42.1%')
    expect(part(container, 'headline')!.textContent).not.toMatch(/%p/)
  })

  it('AC-10004.1: 숫자 대신 한 줄 글(phrase)도 같은 자리에 그린다', () => {
    const { container } = card({ model: ok({ num: null, delta: null, phrase: '도수치료가 가장 많이 늘었어요 (▲ 14.1%)' }) })
    expect(part(container, 'headline')!.textContent).toBe('도수치료가 가장 많이 늘었어요 (▲ 14.1%)')
  })

  it('AC-10004.1: 작은 카드 그림 자리는 48px, 중간 카드 그래프는 220px 안이다', () => {
    const small = card({ id: 'c1' })
    expect(part(small.container, 'viz')!.className).toContain('h-12')
    expect(small.container.querySelector('[data-part="viz"] svg')!.getAttribute('height')).toBe('48')
    cleanup()
    const mid = card({ model: ok({ viz: BARS }) })
    expect(Number(mid.container.querySelector('[data-part="viz"] svg')!.getAttribute('height'))).toBeLessThanOrEqual(220)
  })

  it('AC-10004.1: 단추는 제목 줄 오른쪽 위 한 덩이(.acts)이고, 자리가 모자라면 단추 줄이 위 · 제목 줄이 아래로 내려간다(제목을 덮거나 한 낱말씩 쪼개지 않음)', () => {
    const { container } = card()
    const head = part(container, 'head') as HTMLElement
    expect(head.style.paddingRight).toBe('')
    const acts = head.querySelector('.acts')!
    const top = acts.parentElement!
    const tokens = (el: Element) => el.className.split(/\s+/)
    expect(tokens(top)).toEqual(expect.arrayContaining(['flex', 'flex-wrap-reverse']))
    expect(tokens(acts)).toEqual(expect.arrayContaining(['relative', 'flex-none', '-mr-2']))
    expect(tokens(acts)).not.toContain('absolute')
    // 제목 칸: 적어도 6rem은 두고(그보다 좁으면 단추 아래 줄로), 남는 자리를 채운다
    const titleBox = container.querySelector('h3')!.parentElement!
    expect(titleBox.parentElement).toBe(top)
    expect(tokens(titleBox)).toEqual(expect.arrayContaining(['flex-[1_1_6rem]', 'min-w-0']))
    expect(titleBox.compareDocumentPosition(acts) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-10004.1: 제목은 낱말 단위로만 줄을 바꾼다(break-keep — "신환 1명당 매출"이 "신환 / 1명당 / 매출"로 쪼개지지 않게 제목 칸 최소 폭과 함께)', () => {
    card({ id: 'c23' })
    expect(screen.getByRole('heading', { name: '다음 예약 잡고 간 신환' }).className.split(/\s+/)).toContain('break-keep')
  })

  it('AC-10004.2: 작은 카드는 꼬리표가 늘 제목 아래 한 줄이고 단추 자리를 단추 수와 상관없이 90px로 같게 둔다(옆 카드와 제목 줄 모양이 같다)', () => {
    const three = card({ id: 'c1' })
    const row3 = three.container.querySelector('[data-row="tags"]')!
    expect(row3).not.toBeNull()
    expect(row3.textContent).toBe('최근 30일')
    expect(three.container.querySelector('h3')!.parentElement!.querySelector('[data-tag]')).toBeNull()
    expect(three.container.querySelector('.acts')!.className).toContain('min-w-[90px]')
    cleanup()
    const two = card({ id: 'c23' })
    expect(two.container.querySelectorAll('.acts button').length).toBe(2)
    expect(two.container.querySelector('.acts')!.className).toContain('min-w-[90px]')
    expect(two.container.querySelector('[data-row="tags"]')!.textContent).toBe('최근 30일')
  })

  it('AC-10004.2: 중간 · 큰 카드는 꼬리표가 제목 바로 옆(같은 칸)이다', () => {
    const { container } = card({ model: ok({ viz: BARS }) })
    const titleBox = container.querySelector('h3')!.parentElement!
    expect([...titleBox.querySelectorAll('[data-tag]')].map((el) => el.textContent)).toEqual(['최근 30일', '아직 세는 중'])
    expect(container.querySelector('[data-row="tags"]')).toBeNull()
  })
})

describe('AC-10004.2: 기간 꼬리표', () => {
  it('AC-10004.2: 보는 기간을 따르는 카드는 회색 기간 이름이다', () => {
    const { container } = card({ period: { ...PERIOD, key: 'last', name: '11월' } })
    const tag = container.querySelector('[data-tag="period"]')!
    expect(tag.textContent).toBe('11월')
    expect(tag.className).toContain('bg-st-h0')
  })

  it('AC-10004.2: 기간이 정해진 카드는 노란 꼬리표(최근 12달)다', () => {
    const { container } = card({ id: 'c88' })
    const tag = container.querySelector('[data-tag="fixed"]')!
    expect(tag.textContent).toBe('최근 12달')
    expect(tag.className).toContain('bg-warning-soft')
    expect(container.querySelector('[data-tag="period"]')).toBeNull()
  })
})

describe('AC-10003.4: 집계 중 꼬리표', () => {
  it('AC-10003.4 · AC-10034.1: 막대 마지막 칸이 집계 중이면 기간 꼬리표 옆에 쉬운 말 `아직 세는 중`이 붙고 그 막대는 빗금이다', () => {
    const { container } = card({ id: 'c88', model: ok({ viz: BARS }) })
    const tags = [...container.querySelectorAll('[data-tag]')].map((el) => `${el.getAttribute('data-tag')}:${el.textContent}`)
    expect(tags).toEqual(['fixed:최근 12달', 'partial:아직 세는 중'])
    expect(container.querySelector('rect[data-partial="true"]')).not.toBeNull()
  })

  it('AC-10003.4 · AC-10034.1: 모델 꼬리표에 집계 중(또는 아직 세는 중)이 있어도 쉬운 말 한 번만 붙는다', () => {
    for (const tag of ['집계 중', '아직 세는 중']) {
      const { container } = card({ model: ok({ viz: BARS, tags: [tag] }) })
      expect([...container.querySelectorAll('[data-tag]')].map((el) => el.textContent)).not.toContain('집계 중')
      expect([...container.querySelectorAll('[data-tag="partial"]')].map((el) => el.textContent)).toEqual(['아직 세는 중'])
      cleanup()
    }
  })

  it('AC-10003.4: 집계 중이 아닌 그림이면 꼬리표가 없다', () => {
    const { container } = card({ model: ok({ viz: { ...BARS, partialLast: false } }) })
    expect(container.querySelector('[data-tag="partial"]')).toBeNull()
  })
})

describe('AC-10004.4: [?] 어떻게 세나요?', () => {
  it('AC-10004.4: 누르면 `어떻게 세나요?` 아래 그 카드 [?] 글이 펼쳐지고 다시 누르면 접힌다', () => {
    const { container } = card()
    const button = screen.getByRole('button', { name: '어떻게 세나요?' })
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(part(container, 'how')).toBeNull()
    fireEvent.click(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    const how = part(container, 'how')!
    expect(how.textContent).toBe(`어떻게 세나요?${item('c3').how}`)
    expect(how.id).toBe(button.getAttribute('aria-controls'))
    fireEvent.click(button)
    expect(part(container, 'how')).toBeNull()
  })

  it('AC-10004.4: 바꿔 쓸 글(how)을 주면 그 글을 보인다(92 병원 수 채움)', () => {
    const { container } = card({ id: 'c92', how: '이 웹앱을 쓰는 정형외과 7곳의 가운데값이에요. 다른 병원 이름은 보이지 않아요.' })
    fireEvent.click(screen.getByRole('button', { name: '어떻게 세나요?' }))
    expect(part(container, 'how')!.textContent).toContain('정형외과 7곳의')
  })
})

describe('AC-10004.5: […] 표로 보기 · 표 복사 · 보고에 넣기', () => {
  const openMenu = () => {
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
    return screen.getByRole('menu')
  }

  it('AC-10004.5: 누르면 표로 보기 · 표 복사 · 보고에 넣기가 나오고 Esc로 닫힌다', () => {
    card()
    const menu = openMenu()
    expect(within(menu).getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['표로 보기', '표 복사', '보고에 넣기'])
    fireEvent.keyDown(menu, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('AC-10004.5: 표로 보기를 누르면 그림 대신 카드 표가 보이고 메뉴 글은 그래프로 보기가 된다', () => {
    const { container } = card()
    fireEvent.click(within(openMenu()).getByRole('menuitem', { name: '표로 보기' }))
    expect(screen.queryByRole('menu')).toBeNull()
    const viz = part(container, 'viz')!
    expect(viz.querySelector('svg')).toBeNull()
    expect(viz.querySelector('table')!.textContent).toContain('비급여')
    fireEvent.click(within(openMenu()).getByRole('menuitem', { name: '그래프로 보기' }))
    expect(part(container, 'viz')!.querySelector('svg')).not.toBeNull()
  })

  it('AC-10004.5: 표 복사는 탭으로 나눈 표 글을 클립보드에 넣고 알림을 띄운다', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const onToast = vi.fn()
    card({ onToast })
    const menu = openMenu()
    await act(async () => {
      fireEvent.click(within(menu).getByRole('menuitem', { name: '표 복사' }))
    })
    expect(writeText).toHaveBeenCalledWith('구분\t금액\n급여\t7,570만원\n비급여\t4,710만원')
    expect(onToast).toHaveBeenCalledWith('표를 복사했어요 · 엑셀에 붙여 넣을 수 있어요')
  })

  it('AC-10004.5: 클립보드에 넣지 못하면 직접 복사 안내를 띄운다', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(async () => Promise.reject(new Error('막힘'))) } })
    const onToast = vi.fn()
    card({ onToast })
    const menu = openMenu()
    await act(async () => {
      fireEvent.click(within(menu).getByRole('menuitem', { name: '표 복사' }))
    })
    expect(onToast).toHaveBeenCalledWith('복사하지 못했어요. 표를 길게 눌러 직접 복사해 주세요.')
  })

  it("AC-10004.5: 보고에 넣기는 onReport(id, true)와 `'{카드 이름}' 카드를 보고에 넣었어요` 알림이다", () => {
    const onReport = vi.fn()
    const onToast = vi.fn()
    card({ onReport, onToast })
    fireEvent.click(within(openMenu()).getByRole('menuitem', { name: '보고에 넣기' }))
    expect(onReport).toHaveBeenCalledWith('c3', true)
    expect(onToast).toHaveBeenCalledWith("'급여·비급여·기타' 카드를 보고에 넣었어요")
  })

  it('AC-10004.5: 이미 넣은 카드는 보고에서 빼기이고 onReport(id, false) · 뺐어요 알림이다', () => {
    const onReport = vi.fn()
    const onToast = vi.fn()
    card({ onReport, onToast, inReport: true })
    fireEvent.click(within(openMenu()).getByRole('menuitem', { name: '보고에서 빼기' }))
    expect(onReport).toHaveBeenCalledWith('c3', false)
    expect(onToast).toHaveBeenCalledWith("'급여·비급여·기타' 카드를 보고에서 뺐어요")
  })

  it('AC-10004.5: 메뉴 밖을 누르면 닫힌다', () => {
    card()
    openMenu()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

describe('AC-10004.6: 자료가 없는 카드는 큰 숫자 자리에 까닭 한 줄만', () => {
  it('AC-10004.6: 옛 도우미면 `도우미를 업데이트하면 보여요`만 보이고 그림 · 비교 줄이 없다', () => {
    const { container } = card({ model: { kind: 'empty', note: { title: '', text: '도우미를 업데이트하면 보여요' } } })
    const parts = [...article(container).children].map((el) => el.getAttribute('data-part'))
    expect(parts).toEqual(['head', 'headline'])
    expect(part(container, 'headline')!.textContent).toBe('도우미를 업데이트하면 보여요')
    expect(container.querySelector('svg:not([aria-hidden="true"][width="16"])')).toBeNull()
  })

  it('AC-10004.6: 제목이 있는 까닭(BitEmpty 글)은 제목 · 글을 한 줄에 둔다', () => {
    const { container } = card({ model: { kind: 'empty', note: { title: '비트 PC에서 불러와야 보여요', text: '이 기간 저장본에 이 칸이 없어요.' } } })
    const line = part(container, 'headline')!
    expect(line.querySelector('b')!.textContent).toBe('비트 PC에서 불러와야 보여요')
    expect(line.textContent).toBe('비트 PC에서 불러와야 보여요이 기간 저장본에 이 칸이 없어요.')
  })

  it('AC-10004.6: 의사랑 의원 글도 그대로 보인다', () => {
    const { container } = card({ model: { kind: 'empty', note: { title: '', text: '의사랑 의원은 셀 수 없어요' } } })
    expect(part(container, 'headline')!.textContent).toBe('의사랑 의원은 셀 수 없어요')
  })

  it('AC-10004.6: 자료 없는 카드의 […]에는 보고에 넣기만 있다', () => {
    card({ model: { kind: 'empty', note: { title: '', text: '준비 중' } } })
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
    expect(screen.getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['보고에 넣기'])
  })
})

describe('AC-11110.3 · AC-11110.4: 모자란 파일 글(tone need)은 노란 글 상자', () => {
  const NEED: CardModel = { kind: 'empty', note: { tone: 'need', title: '환자별 수납 엑셀을 넣으면 보여요', text: '11월 한 달 일일수입통계 아래쪽 표가 없어요.' } }

  it('AC-11110.3: 노란 상자(warning-soft 바탕) 안에 제목(warning 색, 한 줄) · 글이고 그림 · 비교 줄이 없다', () => {
    const { container } = card({ id: 'c14', model: NEED })
    const parts = [...article(container).children].map((el) => el.getAttribute('data-part'))
    expect(parts).toEqual(['head', 'headline'])
    const box = part(container, 'headline')!
    expect(box.getAttribute('data-tone')).toBe('need')
    expect(box.className).toContain('bg-warning-soft')
    expect(box.className).toContain('rounded-st-sm')
    const title = box.querySelector('b')!
    expect(title.textContent).toBe('환자별 수납 엑셀을 넣으면 보여요')
    expect(title.className).toContain('text-warning')
    expect(title.className).toContain('block')
    expect(box.textContent).toBe('환자별 수납 엑셀을 넣으면 보여요11월 한 달 일일수입통계 아래쪽 표가 없어요.')
  })

  it('AC-11110.4: 처방량 글도 같은 노란 상자다', () => {
    const { container } = card({ id: 'c4', model: { kind: 'empty', note: { tone: 'need', title: '처방량 엑셀을 넣으면 보여요', text: '처방마다 금액은 기간별처방통계에만 있어요. 11월 치가 없어요.' } } })
    const box = part(container, 'headline')!
    expect(box.className).toContain('bg-warning-soft')
    expect(box.querySelector('b')!.textContent).toBe('처방량 엑셀을 넣으면 보여요')
  })

  it('AC-11110.1: tone이 없는 덮개 글(셀 수 없어요)은 지금 까닭 한 줄 모양 그대로다(노란 상자 아님)', () => {
    const { container } = card({ id: 'c74', model: { kind: 'empty', note: { title: '의사랑 엑셀로는 셀 수 없어요', text: '접수 시각이 의사랑 엑셀에 없어요.' } } })
    const line = part(container, 'headline')!
    expect(line.getAttribute('data-tone')).toBeNull()
    expect(line.className).not.toContain('bg-warning-soft')
    expect(line.querySelector('b')!.className).not.toContain('text-warning')
    expect(line.textContent).toBe('의사랑 엑셀로는 셀 수 없어요접수 시각이 의사랑 엑셀에 없어요.')
  })

  it('AC-11110.3: 노란 상자에 폰 전용 변형(max-md: · md: 등)이 없다', () => {
    const { container } = card({ id: 'c14', model: NEED })
    const box = part(container, 'headline')!
    for (const el of [box, ...box.querySelectorAll('*')]) expect(el.className.toString()).not.toMatch(/(?:^|\s)(?:max-)?(?:sm|md|lg|xl):/)
  })
})

describe('AC-10004.7: 카드 어디에도 NaN · undefined · Infinity 글자가 없다', () => {
  const NAN = Number.NaN
  const INF = Number.POSITIVE_INFINITY
  const VIZ: Viz[] = [
    { kind: 'spark', values: [NAN, 3, INF, null], partialLast: true },
    { kind: 'bars', labels: ['a', 'b'], values: [NAN, INF], unit: '만원', partialLast: true },
    { kind: 'hbars', rows: [{ label: 'a', value: NAN, text: '–' }] },
    { kind: 'lines', labels: ['a', 'b'], series: [{ name: 'x', values: [NAN, INF] }], unit: '%' },
    { kind: 'stack', labels: ['a'], series: [{ name: 'x', values: [NAN] }] },
    { kind: 'donut', parts: [{ name: 'x', value: INF }] },
    { kind: 'heat', rows: ['a'], cols: ['b'], cells: [[NAN]], unit: '건' },
    { kind: 'table', table: { head: ['a', 'b'], rows: [['x', NAN]], lefts: [0], rowKeys: ['k'] }, sortable: true, expandable: true, clickRows: true },
    { kind: 'progress', rows: [{ label: 'a', value: NAN, goal: 0, unit: '원' }] },
    { kind: 'waterfall', steps: [{ label: 'a', value: NAN }, { label: 'b', value: INF }] },
    { kind: 'stat4', cells: [{ label: 'a', num: { value: NAN, unit: '%', digits: 1 }, delta: { abs: NAN, pct: INF, unit: '%', rate: true, better: 'down' } }] },
    { kind: 'list', rows: [{ dir: 'up', text: 'a', pct: NAN }], foot: '' },
    { kind: 'tabs', tabs: [{ name: 'a', viz: { kind: 'spark', values: [NAN], partialLast: false } }] },
    { kind: 'custom', key: '없는 부품', data: null, fallback: { head: ['a'], rows: [[NAN]], lefts: [] } },
  ]

  it('AC-10004.7: 모든 그림 종류 × 작은 · 중간 · 큰 카드 × 거르기 셋(전체 · 처방 · 원장님)', () => {
    const models: CardModel[] = VIZ.map((viz) =>
      ok({ num: { value: NAN, unit: '건', digits: 0 }, delta: { abs: INF, pct: NAN, unit: '건', rate: false, better: 'up' }, viz, alt: viz, table: { head: ['a', 'b'], rows: [['x', INF]], lefts: [0] } }),
    )
    const ctxs: BoardCtx[] = [ALL, { ...ALL, rx: { kind: 'group', key: 'tDS' } }, { ...ALL, doc: '01' }]
    for (const id of ['c1', 'c3', 'c2']) {
      for (const model of models) {
        for (const ctx of ctxs) {
          for (const mode of ['stats', 'preview', 'report'] as const) {
            const { container } = card({ id, model, ctx, mode, onRemove: () => {} })
            expect(container.innerHTML, `${id} ${mode} ${JSON.stringify(model)}`).not.toMatch(BAD)
            cleanup()
          }
        }
      }
    }
  }, 60_000) // 카드 378번을 그린다 — 바쁜 PC에서도 5초 기본 한도에 걸리지 않게

  it('AC-10004.7: 표로 보기로 바꿔도 NaN이 없다', () => {
    const { container } = card({ model: ok({ table: { head: ['a', 'b'], rows: [['x', Number.NaN], ['y', 3]], lefts: [0] } }) })
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '표로 보기' }))
    expect(container.innerHTML).not.toMatch(BAD)
  })
})

describe('AC-10005.1: 처방 고르기(통계 탭)', () => {
  it('AC-10005.1: 처방별 ○ 중간 카드는 제목 줄 오른쪽에 `처방 전체 ▾`(처방 전체 / 묶음 / 코드)가 있다', () => {
    card({ id: 'c88' })
    const select = screen.getByRole('combobox', { name: '처방' }) as HTMLSelectElement
    expect(select.closest('[data-part="head"]')).not.toBeNull()
    expect(select.selectedOptions[0]!.textContent).toBe('처방 전체')
    expect([...select.querySelectorAll('optgroup')].map((g) => g.getAttribute('label'))).toEqual(['묶음', '코드'])
    expect([...select.options].map((o) => o.textContent)).toEqual(['처방 전체', '도수치료', '주사', 'DS030', 'DS060 도수치료 60분', 'IJ201'])
  })

  it('AC-10005.1: 묶음 · 코드를 고르면 onCtx로 그 카드 거르기를 넘긴다', () => {
    const onCtx = vi.fn()
    card({ id: 'c88', onCtx })
    const select = screen.getByRole('combobox', { name: '처방' })
    fireEvent.change(select, { target: { value: 'g:tDS' } })
    expect(onCtx).toHaveBeenLastCalledWith({ ...ALL, rx: { kind: 'group', key: 'tDS' } })
    fireEvent.change(select, { target: { value: 'c:DS060' } })
    expect(onCtx).toHaveBeenLastCalledWith({ ...ALL, rx: { kind: 'code', code: 'DS060' } })
    fireEvent.change(select, { target: { value: 'all' } })
    expect(onCtx).toHaveBeenLastCalledWith(ALL)
  })

  it('AC-10005.1: 고르면 그 카드만 그 처방 숫자로 바뀐다', () => {
    const modelFor = (ctx: BoardCtx) => ok({ num: { value: ctx.rx.kind === 'group' ? 412 : 2471, unit: '건', digits: 0 }, delta: null })
    function Two() {
      const [a, setA] = useState<BoardCtx>(ALL)
      const [b, setB] = useState<BoardCtx>(ALL)
      return (
        <>
          <BoardCard item={item('c88')} model={modelFor(a)} mode="stats" ctx={a} period={PERIOD} groups={GROUPS} onCtx={setA} />
          <BoardCard item={item('c45')} model={modelFor(b)} mode="stats" ctx={b} period={PERIOD} groups={GROUPS} onCtx={setB} />
        </>
      )
    }
    const { container } = render(<Two />)
    fireEvent.change(screen.getAllByRole('combobox', { name: '처방' })[0]!, { target: { value: 'g:tDS' } })
    const bigs = [...container.querySelectorAll('.cnt')].map((el) => el.textContent)
    expect(bigs).toEqual(['412', '2,471'])
  })

  it('AC-10005.1: 고른 처방은 고르기 칸이 파랗게(on) 보인다', () => {
    card({ id: 'c88', ctx: { ...ALL, rx: { kind: 'group', key: 'tDS' } } })
    const select = screen.getByRole('combobox', { name: '처방' }) as HTMLSelectElement
    expect(select.value).toBe('g:tDS')
    expect(select.className).toContain('bg-accent-soft')
  })

  it('AC-10005.1: 작은 카드는 깔때기 단추(`처방으로 나눠 보기`)이고 고르면 제목 옆에 파란 꼬리표(처방 이름)가 붙는다', () => {
    const plain = card({ id: 'c1' })
    const funnel = screen.getByRole('combobox', { name: '처방으로 나눠 보기' })
    expect(funnel.closest('.acts')).not.toBeNull()
    expect(plain.container.querySelector('[data-tag="rx"]')).toBeNull()
    expect(funnel.closest('.acts')!.className).toContain('min-w-[90px]')
    cleanup()
    const picked = card({ id: 'c1', ctx: { ...ALL, rx: { kind: 'code', code: 'DS060' } } })
    const tag = picked.container.querySelector('[data-tag="rx"]')!
    expect(tag.textContent).toBe('DS060 도수치료 60분')
    expect(tag.className).toContain('bg-accent-soft')
    const order = [...part(picked.container, 'head')!.querySelectorAll('h3, [data-tag]')].map((el) => el.textContent)
    expect(order).toEqual(['총매출·하루 평균', '최근 30일', 'DS060 도수치료 60분'])
  })

  it('AC-10005.1: 처방별이 아닌 카드 · 보고 미리 보기 · 받는 HTML · 처방 묶음이 없을 때는 고르기가 없다', () => {
    card({ id: 'c3' })
    expect(screen.queryByRole('combobox')).toBeNull()
    cleanup()
    card({ id: 'c88', mode: 'preview', onRemove: () => {} })
    expect(screen.queryByRole('combobox')).toBeNull()
    cleanup()
    card({ id: 'c88', mode: 'report' })
    expect(screen.queryByRole('combobox')).toBeNull()
    cleanup()
    card({ id: 'c88', groups: [] })
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('AC-10005.1: 줄을 누르는 처방 표 카드(처방별 한눈에)는 표가 곧 고르기라 고르기 칸이 없고 줄 누르기를 onRow로 넘긴다', () => {
    const onRow = vi.fn()
    const rxTable: Viz = { kind: 'table', table: { head: ['처방', '환자'], rows: [['도수치료', 129], ['주사', 361]], lefts: [0], rowKeys: ['tDS', 'tIJ'] }, sortable: true, expandable: true, clickRows: true }
    const { container } = card({ id: 'cRX', model: ok({ num: null, delta: null, viz: rxTable }), onRow })
    expect(screen.queryByRole('combobox')).toBeNull()
    fireEvent.click(container.querySelector('tbody tr')!)
    expect(onRow).toHaveBeenCalledWith('tDS')
  })
})

describe('AC-10005.3: 처방 · 원장님으로 나눌 수 없는 카드는 흐리게 + 꼬리표', () => {
  it('AC-10005.3: 처방 거르기가 켜지면 숨기지 않고 흐리게 하며 `처방별로 나눌 수 없는 항목` 꼬리표를 단다', () => {
    const { container } = card({ model: { kind: 'dim', why: 'rx' }, base: ok(), ctx: { ...ALL, rx: { kind: 'group', key: 'tDS' } } })
    expect(article(container).getAttribute('data-dim')).toBe('rx')
    expect(container.querySelector('[data-tag="dim"]')!.textContent).toBe('처방별로 나눌 수 없는 항목')
    expect(part(container, 'headline')!.className).toContain('opacity-40')
    expect(part(container, 'headline')!.textContent).toContain('1억 2,345만원')
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('AC-10005.3: 원장님 거르기면 `원장님별로 나눌 수 없는 항목`이다', () => {
    const { container } = card({ id: 'c88', model: { kind: 'dim', why: 'doc' }, ctx: { ...ALL, doc: '01' } })
    expect(container.querySelector('[data-tag="dim"]')!.textContent).toBe('원장님별로 나눌 수 없는 항목')
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  it('AC-10005.3: 거르기 없는 모델(base)이 없으면 제목 줄과 꼬리표만 남는다', () => {
    const { container } = card({ model: { kind: 'dim', why: 'rx' } })
    expect([...article(container).children].map((el) => el.getAttribute('data-part'))).toEqual(['head'])
  })
})

describe('AC-10005.4: 표 안 처방 줄은 고른 처방이면 파랗게', () => {
  it('AC-10005.4: 카드 거르기가 그 처방이면 표의 그 줄은 hi, 나머지는 fade다', () => {
    const viz: Viz = { kind: 'table', table: { head: ['묶음', '몫'], rows: [['도수치료', '12.0%'], ['주사', '20.0%']], lefts: [0], rowKeys: ['tDS', 'tIJ'] }, sortable: false, expandable: false, clickRows: false }
    const { container } = card({ id: 'c88', model: ok({ viz }), ctx: { ...ALL, rx: { kind: 'group', key: 'tIJ' } } })
    expect([...container.querySelectorAll('tbody tr')].map((tr) => tr.getAttribute('data-state'))).toEqual(['fade', 'hi'])
  })
})

// 72 알림 줄 → 그 카드로(AC-10027.5): 카드 틀이 받은 onJump를 특수 부품(CustomProps.onJump)으로 넘긴다
describe('AC-10027.5: 카드 틀 → 특수 부품 onJump', () => {
  const ALERTS: Viz = {
    kind: 'custom',
    key: 'c72',
    data: { rows: [{ kind: 'down', name: '내원', text: '내원 120건 · 평소보다 25% 적어요', range: '11/30~12/4' }] },
    fallback: { head: ['알림', '기간'], rows: [['내원 120건 · 평소보다 25% 적어요', '11/30~12/4']], lefts: [0] },
  }

  it('AC-10027.5: 통계 탭 카드에 onJump를 주면 특수 부품 알림 줄을 눌러 그 줄 카드 id로 onJump를 부른다', () => {
    const onJump = vi.fn()
    card({ id: 'c72', model: ok({ num: null, phrase: '1가지가 평소와 달라요', delta: null, viz: ALERTS }), onJump })
    fireEvent.click(screen.getByRole('button', { name: /내원 120건/ }))
    expect(onJump).toHaveBeenCalledExactlyOnceWith('c19')
  })

  it('AC-10027.5: onJump가 없으면(보고 미리 보기) 알림 줄은 단추가 아니다', () => {
    card({ id: 'c72', mode: 'preview', model: ok({ num: null, phrase: '1가지가 평소와 달라요', delta: null, viz: ALERTS }) })
    expect(screen.queryByRole('button', { name: /내원 120건/ })).toBeNull()
    expect(screen.getByText('내원 120건 · 평소보다 25% 적어요')).toBeTruthy()
  })
})

// new-stay 102 환자가 머문 시간: 카드 틀 알림(onToast)을 특수 부품으로 넘기고(통계 탭 카드만), 꼬리 두 줄을 차례로 그린다
describe('AC-10905.5 · AC-10905.11 · AC-10907.2: 카드 틀 → 102 부품 알림 · 꼬리 두 줄', () => {
  const STAY = (() => {
    const model = MODELS.c102!(opsData(), ALL)
    if (model.kind !== 'ok') throw new Error('c102')
    return model
  })()
  const TAIL1 = '환자 내원 120건 가운데 110건을 셌어요 · 수납 기록이 없거나 다른 날 수납한 10건은 뺐어요'
  const TAIL2 = '접수부터 수납이 끝날 때까지예요. 수납 뒤 받는 물리치료 시간은 들어가지 않아요.'
  const codes = (over: Partial<StayCodesView> = {}): StayCodesView => ({
    state: 'ready',
    view: [],
    skip: [],
    error: null,
    busy: false,
    add: vi.fn(async () => true),
    remove: vi.fn(async () => true),
    retry: vi.fn(),
    ...over,
  })
  const stayCard = (props: Partial<BoardCardProps>, value: StayCodesView = codes()) =>
    render(
      <StayCodesContext.Provider value={value}>
        <BoardCard item={item('c102')} model={STAY} mode="stats" ctx={ALL} period={PERIOD} onCtx={() => {}} onReport={() => {}} {...props} />
      </StayCodesContext.Provider>,
    )

  it('AC-10905.5: 통계 탭 카드(onJump 있음)는 카드 틀 onToast를 부품으로 넘겨 넣기 알림을 띄운다', async () => {
    const onToast = vi.fn()
    const value = codes()
    stayCard({ onToast, onJump: vi.fn() }, value)
    fireEvent.change(screen.getByRole('searchbox', { name: '코드 찾기' }), { target: { value: '물리' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '뺄 코드에 넣기' }))
    })
    expect(value.add).toHaveBeenCalledWith('skip', 'MM042')
    expect(onToast).toHaveBeenCalledWith('MM042 표층열 치료를 뺄 코드에 넣었어요 · 병원 설정에 저장했어요')
  })

  it('AC-10905.6: 보고 미리 보기 카드는 부품을 그리되 쓰기(찾기 줄)가 없다', () => {
    stayCard({ mode: 'preview', onToast: vi.fn() }, codes({ view: ['MM042'] }))
    expect(screen.getByRole('group', { name: '처방 코드 고르기' })).toBeTruthy()
    expect(screen.queryByRole('searchbox', { name: '코드 찾기' })).toBeNull()
  })

  it('AC-10905.11: 비교 글의 줄바꿈은 꼬리 줄 여럿 — 첫 줄은 아래로 붙고 다음 줄은 바로 아래에 차례로 그린다', () => {
    const { container } = stayCard({ onJump: vi.fn() })
    const lines = [...container.querySelectorAll('[data-part="compare"]')]
    expect(lines.map((line) => line.textContent)).toEqual([TAIL1, TAIL2])
    expect(lines[0]!.className).toContain('mt-auto')
    expect(lines[1]!.className).not.toContain('mt-auto')
    expect(container.querySelector('[data-part="viz"]')!.compareDocumentPosition(lines[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-10907.2: 받는 HTML 카드는 대체 표(머리 · 종류 네 줄)와 꼬리 첫 줄을 담고 코드 띠 · 고르기 · 그림은 담지 않는다', () => {
    const { container } = stayCard({ mode: 'report' })
    const table = screen.getByRole('table')
    expect([...table.querySelectorAll('th')].map((th) => th.textContent)).toEqual(['환자', '가운데값(분)', '평균(분)', '건수', '1시간 넘게(%)'])
    expect(container.textContent).toContain(TAIL1)
    expect(screen.queryByRole('group', { name: '처방 코드 고르기' })).toBeNull()
    expect(screen.queryByRole('group', { name: '환자 종류' })).toBeNull()
    expect(container.querySelector('[data-part="charts"]')).toBeNull()
  })
})

describe('AC-10021.3 · AC-10022.5 바탕: 보고 미리 보기 · 받는 HTML 카드', () => {
  it('보고 미리 보기 카드는 [×](보고에서 빼기)만 있고 누르면 onRemove(id)다', () => {
    const onRemove = vi.fn()
    card({ mode: 'preview', onRemove })
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '어떻게 세나요?' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '보고에서 빼기' }))
    expect(onRemove).toHaveBeenCalledWith('c3')
  })

  it('보고 미리 보기 카드는 제목 줄 오른쪽 28px를 늘 비우고, onRemove가 없으면 [×]를 그리지 않는다(보고 탭이 틀 밖에 그린다)', () => {
    const own = card({ mode: 'preview', onRemove: () => {} })
    expect(part(own.container, 'head')!.querySelector('.acts')!.className).toContain('min-w-7')
    cleanup()
    const outside = card({ mode: 'preview' })
    const acts = part(outside.container, 'head')!.querySelector('.acts')!
    expect(acts.className).toContain('min-w-7')
    expect(acts.querySelector('button')).toBeNull()
    expect(screen.queryByRole('button', { name: '보고에서 빼기' })).toBeNull()
  })

  it('받는 HTML 카드는 표로 보기 ↔ 그래프로 보기 · 선으로 보기 ↔ 막대로 보기 · [?]이고 […]가 없다', () => {
    const lines: Viz = { kind: 'lines', labels: ['10월', '11월', '12월'], series: [{ name: '내원', values: [1210, 1284, 210] }], unit: '건' }
    const { container } = card({ id: 'c88', mode: 'report', model: ok({ viz: BARS, alt: lines }) })
    expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull()
    expect(screen.getByRole('button', { name: '어떻게 세나요?' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '선으로 보기' }))
    expect(container.querySelector('[data-part="viz"] path.gl')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '막대로 보기' }))
    expect(container.querySelector('[data-part="viz"] rect.gb')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '표로 보기' }))
    expect(part(container, 'viz')!.querySelector('table')).not.toBeNull()
    expect(screen.getByRole('button', { name: '그래프로 보기' })).toBeTruthy()
  })

  it('받는 HTML 카드는 바꿀 그림(alt)이 없으면 선 · 막대 단추가 없다', () => {
    card({ mode: 'report' })
    expect(screen.queryByRole('button', { name: '선으로 보기' })).toBeNull()
    expect(screen.queryByRole('button', { name: '막대로 보기' })).toBeNull()
  })
})

// ── 원장님 탭 묶음 고르기(REQ-10053 · AC-10053.10, design.md §33 '고르기 부품'): 카드 틀이 onPick을 그림(CardViz → Viz → Tabs)에 넘긴다 ──
// 손으로 만든 pick 칸 탭 그림(cardModel 아님 — c55 · c54 모델의 pick은 TASK-63). 묶음 이름은 지어낸 값이다
describe('AC-10053.10: 카드 틀 → 탭 그림 `묶음 고르기`', () => {
  const PICK_TABS: Viz = {
    kind: 'tabs',
    tabs: [
      { name: '주사', viz: BARS },
      { name: '도수치료', viz: BARS },
    ],
    pick: {
      card: 'c54',
      items: [
        { name: '주사', none: false },
        { name: '도수치료', none: false },
        { name: '체외충격파', none: false },
      ],
      chosen: ['주사', '도수치료'],
    },
  }
  const picked = () => ok({ num: null, phrase: '11/30~12/4 김하늘 환자 가운데 주사 받은 비율 31%', delta: null, viz: PICK_TABS })
  const PICK_BUTTON = '묶음 고르기'

  it('AC-10053.10: 통계 탭 카드에 onPick을 주면 `묶음 고르기`가 있고 누른 체크가 onPick(card, 새 이름, 고를 수 있는 이름)에 닿는다', () => {
    const onPick = vi.fn()
    card({ id: 'c54', model: picked(), onPick })
    fireEvent.click(screen.getByRole('button', { name: PICK_BUTTON }))
    fireEvent.click(screen.getByRole('checkbox', { name: '체외충격파' }))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('c54', ['주사', '도수치료', '체외충격파'], ['주사', '도수치료', '체외충격파'])
  })

  it('AC-10053.10: onPick이 없으면(통계 탭 · 보고 미리 보기 · 받은 HTML) 단추가 없다', () => {
    for (const mode of ['stats', 'preview', 'report'] as const) {
      card({ id: 'c54', mode, model: picked() })
      expect(screen.getByRole('button', { name: '주사' })).toBeTruthy()
      expect(screen.queryByRole('button', { name: PICK_BUTTON }), mode).toBeNull()
      cleanup()
    }
  })

  it('AC-10053.10: 흐린 카드(dim)는 onPick을 줘도 단추가 없다', () => {
    card({ id: 'c54', model: { kind: 'dim', why: 'rx' }, base: picked(), ctx: { ...ALL, rx: { kind: 'group', key: 'tDS' } }, onPick: () => {} })
    expect(screen.getByRole('button', { name: '주사' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: PICK_BUTTON })).toBeNull()
  })

  it('AC-10053.10: [표로 보기] 중에는 탭 그림이 없어 단추도 없고, 그래프로 돌아오면 다시 있다', () => {
    card({ id: 'c54', model: picked(), onPick: () => {} })
    expect(screen.getByRole('button', { name: PICK_BUTTON })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '표로 보기' }))
    expect(screen.queryByRole('button', { name: PICK_BUTTON })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '그래프로 보기' }))
    expect(screen.getByRole('button', { name: PICK_BUTTON })).toBeTruthy()
  })
})

describe('AC-17702.7 날 줄 문맥이 있으면 처방 골라 보기 […] 메뉴에 표 복사가 없다', () => {
  const DAYS: DaysView = { input: { days: [], covered: [], range: statsRange('2026-12-05', '30d') }, hospitalName: '샘플정형외과의원', revision: 0, grain: 'day' }
  // 부품 자료가 아닌 그림(data null)이라 부품은 fallback 표만 그린다 — 저장을 읽지 않는다
  const C43 = ok({ num: null, delta: null, compare: null, viz: { kind: 'custom', key: 'c43', data: null, fallback: TABLE } })
  const menuNames = () => {
    fireEvent.click(screen.getByRole('button', { name: '더 보기' }))
    return within(screen.getByRole('menu')).getAllByRole('menuitem').map((el) => el.textContent)
  }
  const inDays = (props: Partial<BoardCardProps> & { id: string }) =>
    render(
      <DaysContext.Provider value={DAYS}>
        <BoardCard item={item(props.id)} model={props.model ?? ok()} mode={props.mode ?? 'stats'} ctx={ALL} period={PERIOD} groups={GROUPS} codeNames={CODE_NAMES} onCtx={() => {}} onReport={() => {}} onToast={() => {}} />
      </DaysContext.Provider>,
    )

  it('AC-17702.7: 문맥이 있고 그림이 처방 골라 보기 부품(c43)이면 표 복사가 빠진다(부품 [표 복사] 하나뿐)', () => {
    inDays({ id: 'c43', model: C43 })
    expect(menuNames()).toEqual(['표로 보기', '보고에 넣기'])
  })

  it('AC-17702.7: 문맥이 없으면(의원 비교 등) 표 복사가 그대로다', () => {
    card({ id: 'c43', model: C43 })
    expect(menuNames()).toEqual(['표로 보기', '표 복사', '보고에 넣기'])
  })

  it('AC-17702.7: 문맥이 있어도 다른 카드의 표 복사는 그대로다', () => {
    inDays({ id: 'c3' })
    expect(menuNames()).toEqual(['표로 보기', '표 복사', '보고에 넣기'])
  })
})

// stats-restore AC-17706.1(시안 ⑥ .hl .sub): 23 다음 예약 잡고 간 신환은 큰 숫자 · 증감 옆에 '신환 예약률' 글이 있다
describe('AC-17706.1 23 큰 숫자 옆 글', () => {
  const RSV = ok({ num: { value: 63.5, unit: '%', digits: 1 }, phrase: '신환 예약률', delta: null, viz: null })

  it('AC-17706.1: 23은 큰 숫자 63.5% 옆(증감 뒤)에 `신환 예약률` 글이 보인다', () => {
    const { container } = card({ id: 'c23', model: RSV })
    const headline = part(container, 'headline')!
    expect(headline.textContent).toContain('63.5')
    expect(headline.lastElementChild?.textContent).toBe('신환 예약률')
  })

  it('AC-10004.1 · AC-17706.1: 다른 카드는 지금처럼 큰 숫자가 있으면 한 줄 글을 그리지 않는다', () => {
    const { container } = card({ model: ok({ phrase: '하루 평균 412만원' }) })
    expect(part(container, 'headline')!.textContent).not.toContain('하루 평균 412만원')
  })
})
