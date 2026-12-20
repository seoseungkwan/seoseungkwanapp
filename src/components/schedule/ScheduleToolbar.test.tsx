// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { TODAY } from '@/lib/schedule/schedule.test.data'
import type { ScheduleView } from '@/types/schedule'
import { ScheduleToolbar } from './ScheduleToolbar'

// 일정 탭 도구 줄(spec schedule AC-10106.2, design.md 6절 ScheduleToolbar, 시안 ?s=month·week·day toolbarHtml).
// 차례는 시안 B 예약 머리와 같이 기간 h1 [‹] [›] [오늘] | [일|주|월] [일정 추가](ui-mockb AC-17206.5). props·콜백만 받는다(보기 바꾸기·옮기기는 화면이 한다)

afterEach(cleanup)

function draw(view: ScheduleView = 'month', anchor = TODAY) {
  const props = { onToday: vi.fn(), onStep: vi.fn(), onView: vi.fn(), onAdd: vi.fn() }
  render(<ScheduleToolbar view={view} anchor={anchor} {...props} />)
  return props
}

const PHONE_PREFIX = /(^|\s)(sm|md|lg|xl|2xl|max-[a-z0-9]+):/

describe('ScheduleToolbar — 차례·글자 (AC-10106.2)', () => {
  it('AC-10106.2·AC-17206.5: 단추 차례는 [이전 달] [다음 달] [오늘] [일] [주] [월] [일정 추가]이고 기간 h1은 화살표 앞(바로 옆)이다', () => {
    draw('month')
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['이전 달', '다음 달', '오늘', '일', '주', '월', '일정 추가'])
    const h1 = screen.getByRole('heading', { level: 1 })
    expect(h1.textContent).toBe('2026년 12월')
    expect(h1.compareDocumentPosition(buttons[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(buttons[2].compareDocumentPosition(buttons[3]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-10106.2: 보기 묶음의 화면 읽기 이름은 `보기`이고 일·주·월 셋이 든다', () => {
    draw('month')
    const group = screen.getByRole('group', { name: '보기' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['일', '주', '월'])
  })

  it.each([
    ['month', '이전 달', '다음 달', '2026년 12월'],
    ['week', '이전 주', '다음 주', '2026년 12월 7일 – 13일'],
    ['day', '이전 날', '다음 날', '2026년 12월 7일 (월)'],
  ] as const)('AC-10106.2: %s 보기의 화살표 화면 읽기 이름은 %s·%s이고 기간은 %s다', (view, prev, next, period) => {
    draw(view)
    expect(screen.getByRole('button', { name: prev })).toBeTruthy()
    expect(screen.getByRole('button', { name: next })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(period)
  })

  it('AC-10106.2: 달·해가 걸친 주는 기간 글에 끝 달·해를 붙인다', () => {
    draw('week', '2026-12-30')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('2026년 12월 28일 – 2027년 1월 3일')
    cleanup()
    draw('week', '2026-11-04')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('2026년 11월 2일 – 8일')
    cleanup()
    draw('week', '2026-12-01')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('2026년 11월 30일 – 12월 6일')
  })

  it.each(['day', 'week', 'month'] as const)('AC-10106.2: %s 보기면 그 단추만 aria-pressed="true"다', (view) => {
    draw(view)
    const label = { day: '일', week: '주', month: '월' }
    for (const v of ['day', 'week', 'month'] as const) {
      expect(screen.getByRole('button', { name: label[v] }).getAttribute('aria-pressed')).toBe(v === view ? 'true' : 'false')
    }
  })

  it('AC-10106.2: [일정 추가]는 주 단추이고 앞에 더하기 그림(aria-hidden)이 있다', () => {
    draw('month')
    const add = screen.getByRole('button', { name: '일정 추가' })
    expect(add.className).toContain('bg-action')
    const svg = add.querySelector('svg')
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect(svg?.querySelector('path')?.getAttribute('d')).toBe('M8 3v10M3 8h10')
  })

  it('AC-10106.2: 화살표 단추에는 시안 그림(‹ ›)이 들고 글자는 없다', () => {
    draw('week')
    expect(screen.getByRole('button', { name: '이전 주' }).querySelector('path')?.getAttribute('d')).toBe('M10 3.5 5.5 8l4.5 4.5')
    expect(screen.getByRole('button', { name: '다음 주' }).querySelector('path')?.getAttribute('d')).toBe('M6 3.5 10.5 8 6 12.5')
    expect(screen.getByRole('button', { name: '이전 주' }).textContent).toBe('')
  })

  it('AC-10106.2: 폭 앞말 클래스(폰 전용 모양)가 없다', () => {
    const { container } = render(<ScheduleToolbar view="week" anchor={TODAY} onToday={vi.fn()} onStep={vi.fn()} onView={vi.fn()} onAdd={vi.fn()} />)
    for (const el of container.querySelectorAll('*')) {
      expect(el.getAttribute('class') ?? '').not.toMatch(PHONE_PREFIX)
    }
  })
})

describe('ScheduleToolbar — 누름 (AC-10106.2)', () => {
  it('AC-10106.2: [오늘]은 onToday, 화살표는 onStep(-1)·onStep(1), [일정 추가]는 onAdd를 부른다', () => {
    const props = draw('week')
    fireEvent.click(screen.getByRole('button', { name: '오늘' }))
    expect(props.onToday).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '이전 주' }))
    expect(props.onStep).toHaveBeenLastCalledWith(-1)
    fireEvent.click(screen.getByRole('button', { name: '다음 주' }))
    expect(props.onStep).toHaveBeenLastCalledWith(1)
    fireEvent.click(screen.getByRole('button', { name: '일정 추가' }))
    expect(props.onAdd).toHaveBeenCalledTimes(1)
  })

  it('AC-10106.2: [일]·[주]·[월]은 그 보기로 onView를 부른다', () => {
    const props = draw('month')
    fireEvent.click(screen.getByRole('button', { name: '일' }))
    fireEvent.click(screen.getByRole('button', { name: '주' }))
    fireEvent.click(screen.getByRole('button', { name: '월' }))
    expect(props.onView.mock.calls).toEqual([['day'], ['week'], ['month']])
  })
})
