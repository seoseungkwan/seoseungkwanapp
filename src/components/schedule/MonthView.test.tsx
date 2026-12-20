// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { occurrences } from '@/lib/schedule/expand'
import { ev, EVENTS, TODAY } from '@/lib/schedule/schedule.test.data'
import { viewRange } from '@/lib/schedule/text'
import type { Occurrence, ScheduleEvent } from '@/types/schedule'
import { MonthView } from './MonthView'

// 일정 탭 월 보기(spec schedule REQ-10107, design.md 6절 MonthView·MorePopover·items, 시안 ?s=month·more·empty monthHtml·weekRowHtml·popHtml).
// 자료는 시안 BASE를 옮긴 지어낸 팀장 일정(오늘 2026-12-07 10:40)과 occurrences로 펼친 회차다. 누름은 콜백으로만 넘긴다

afterEach(cleanup)

function occsFor(anchor: string, events: readonly ScheduleEvent[] = EVENTS): Occurrence[] {
  const { from, to } = viewRange('month', anchor)
  return occurrences(events, from, to)
}

function draw(opts: { anchor?: string; events?: readonly ScheduleEvent[] } = {}) {
  const anchor = opts.anchor ?? TODAY
  const props = { onOpen: vi.fn(), onAdd: vi.fn(), onGoDay: vi.fn(), onAddButton: vi.fn() }
  const utils = render(<MonthView anchor={anchor} today={TODAY} occs={occsFor(anchor, opts.events)} {...props} />)
  return { ...props, ...utils }
}

const board = () => screen.getByRole('region', { name: '월 보기' })
const week = (start: string) => board().querySelector<HTMLElement>(`[data-week="${start}"]`)!
const num = (name: string) => screen.getByRole('button', { name })
const PHONE_PREFIX = /(^|\s)(sm|md|lg|xl|2xl|max-[a-z0-9]+):/

describe('MonthView — 판·머리·날짜 (AC-10107.1)', () => {
  it('AC-10107.1: 판 이름은 `월 보기`, 머리는 월~일이고 12월은 11월 30일~1월 3일 다섯 주 줄이다', () => {
    draw()
    const head = board().querySelector('[data-month-head]')!
    expect(Array.from(head.children).map((c) => c.textContent)).toEqual(['월', '화', '수', '목', '금', '토', '일'])
    const weeks = Array.from(board().querySelectorAll<HTMLElement>('[data-week]')).map((w) => w.dataset.week)
    expect(weeks).toEqual(['2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21', '2026-12-28'])
    expect(screen.getAllByRole('button', { name: /일정 추가$/ })).toHaveLength(35)
  })

  it('AC-10107.1: 날짜 숫자 단추의 화면 읽기는 `{M}월 {D}일 ({요일}) 일 보기`이고 오늘은 `오늘`이 붙고 aria-current="date"다', () => {
    draw()
    const today = num('12월 7일 (월) 오늘 일 보기')
    expect(today.getAttribute('aria-current')).toBe('date')
    expect(today.textContent).toBe('7')
    expect(today.className).toContain('bg-accent')
    expect(num('12월 8일 (화) 일 보기').getAttribute('aria-current')).toBeNull()
    expect(num('1월 3일 (일) 일 보기').textContent).toBe('3')
  })

  it('AC-10107.1: 그달 밖 날·일요일 숫자는 옅고(muted) 오늘·평일은 진하다', () => {
    draw()
    for (const name of ['11월 30일 (월) 일 보기', '1월 1일 (금) 일 보기', '12월 6일 (일) 일 보기', '12월 13일 (일) 일 보기']) {
      expect(num(name).className).toContain('text-muted')
    }
    for (const name of ['12월 1일 (화) 일 보기', '12월 31일 (목) 일 보기']) {
      expect(num(name).className).toContain('text-ink')
      expect(num(name).className).not.toContain('text-muted')
    }
    expect(num('12월 7일 (월) 오늘 일 보기').className).not.toContain('text-muted')
  })

  it('AC-10107.1: 그달 밖 날 칸은 옅은 바탕이다(data-out)', () => {
    draw()
    const out = (name: string) => screen.getByRole('button', { name }).dataset.out
    expect(out('11월 30일 (월) 일정 추가')).toBe('true')
    expect(out('1월 2일 (토) 일정 추가')).toBe('true')
    expect(out('12월 1일 (화) 일정 추가')).toBeUndefined()
    expect(screen.getByRole('button', { name: '11월 30일 (월) 일정 추가' }).className).toContain('bg-canvas/60')
  })

  it('AC-10107.1: 판 감싸개는 옆으로 밀리고(overflow-x-auto) 판은 최소 폭 900px이며 폭 앞말 클래스가 없다', () => {
    const { container } = draw()
    expect(board().parentElement!.className).toContain('overflow-x-auto')
    expect(board().className).toContain('min-w-225')
    for (const el of container.querySelectorAll('*')) expect(el.getAttribute('class') ?? '').not.toMatch(PHONE_PREFIX)
  })
})

describe('MonthView — 일정 줄·막대 (AC-10107.2)', () => {
  it('AC-10107.2: 시간 일정은 색 네모 + `{HH:MM}` + 제목이고 말풍선·화면 읽기는 `{제목} · {HH:MM}–{HH:MM}[ · 반복 글]`이다', () => {
    draw()
    const weekly = screen.getAllByRole('button', { name: '주간 회의 · 09:00–09:30 · 매주 월요일' })
    expect(weekly).toHaveLength(5) // 11-30·12-07·12-14·12-21·12-28
    const item = within(week('2026-12-07')).getByRole('button', { name: '주간 회의 · 09:00–09:30 · 매주 월요일' })
    expect(item.getAttribute('title')).toBe('주간 회의 · 09:00–09:30 · 매주 월요일')
    expect(item.textContent).toBe('09:00주간 회의')
    const square = item.querySelector<HTMLElement>('[data-square]')!
    expect(square.getAttribute('aria-hidden')).toBe('true')
    expect(square.style.background).toBe('var(--cal-peacock)')
    const once = screen.getByRole('button', { name: '의료기기 업체 미팅 · 15:00–16:00' })
    expect(once.textContent).toBe('15:00의료기기 업체 미팅')
  })

  it('AC-10107.2: 하루 종일 일정은 색으로 채운 막대이고 여러 날은 그 주 안에서 이어진다(말풍선 `{제목} · {날짜 범위} 하루 종일`)', () => {
    draw()
    const bar = screen.getByRole('button', { name: '직원 연말정산 서류 받기 · 12월 7일 (월) ~ 9일 (수) 하루 종일' })
    expect(bar.getAttribute('title')).toBe('직원 연말정산 서류 받기 · 12월 7일 (월) ~ 9일 (수) 하루 종일')
    expect(bar.textContent).toBe('직원 연말정산 서류 받기')
    expect(bar.style.background).toBe('var(--cal-banana-soft)')
    expect(bar.style.color).toBe('var(--cal-banana-on)')
    expect(bar.style.gridColumn).toBe('1 / 4')
    expect(bar.style.gridRow).toBe('2')
    const monthly = screen.getByRole('button', { name: '청구 마감 · 하루 종일 · 매달 10일' })
    expect(monthly.style.gridColumn).toBe('4 / 5')
    expect(monthly.style.background).toBe('var(--cal-tomato-soft)')
  })

  it('AC-10107.2: 주가 바뀌는 여러 날 막대는 다음 줄에서 이어지고 끊긴 쪽이 표시된다', () => {
    const trip = ev('x1', '연수 다녀오기', '2026-12-12', '2026-12-15', null, null, 'none', 'grape', '')
    draw({ events: [trip] })
    const label = '연수 다녀오기 · 12월 12일 (토) ~ 15일 (화) 하루 종일'
    const first = within(week('2026-12-07')).getByRole('button', { name: label })
    const second = within(week('2026-12-14')).getByRole('button', { name: label })
    expect(first.style.gridColumn).toBe('6 / 8')
    expect([first.dataset.cutLeft, first.dataset.cutRight]).toEqual([undefined, 'true'])
    expect(second.style.gridColumn).toBe('1 / 3')
    expect([second.dataset.cutLeft, second.dataset.cutRight]).toEqual(['true', undefined])
  })

  it('AC-10107.2: 칸 안 차례는 byDay·weekLanes — 하루 종일 먼저, 그다음 시작 시각 이른 차례로 줄(grid-row)에 놓인다', () => {
    draw()
    const row = week('2026-12-07')
    const rowOf = (name: string) => within(row).getByRole('button', { name }).style.gridRow
    expect(rowOf('직원 연말정산 서류 받기 · 12월 7일 (월) ~ 9일 (수) 하루 종일')).toBe('2')
    expect(rowOf('주간 회의 · 09:00–09:30 · 매주 월요일')).toBe('3')
    expect(rowOf('청구 점검 돌리기 · 10:30–11:30')).toBe('4')
    expect(within(row).queryByRole('button', { name: '세무사 통화 · 16:00–16:30' })).toBeNull() // 넷째 줄은 +1개 더
    expect(within(row).getByRole('button', { name: '12월 7일 (월) 일정 1개 더 보기' }).textContent).toBe('+1개 더')
  })
})

describe('MonthView — +N개 더 판 (AC-10107.3)', () => {
  const more = () => screen.getByRole('button', { name: '12월 14일 (월) 일정 2개 더 보기' })
  const pop = () => screen.queryByRole('dialog', { name: '12월 14일 (월) 일정' })

  it('AC-10107.3: 일정 다섯인 날은 3줄까지 보이고 넷째 줄 자리에 `+2개 더`다', () => {
    draw()
    const row = week('2026-12-14')
    const items = within(row)
      .getAllByRole('button')
      .filter((b) => b.style.gridColumn === '1 / 2' && b.title !== '')
    expect(items.map((b) => b.title)).toEqual(['주간 회의 · 09:00–09:30 · 매주 월요일', '물품 발주 · 10:00–10:30', '데스크 직원 면담 · 11:00–11:30'])
    expect(more().textContent).toBe('+2개 더')
    expect(more().style.gridRow).toBe('5')
    expect(more().getAttribute('aria-expanded')).toBe('false')
  })

  it('AC-10107.3: 누르면 그날 일정 모두가 byDay 차례로 든 판(h3·[닫기]·[이날 크게 보기]·[이날 일정 추가])이 열린다', () => {
    draw()
    fireEvent.click(more())
    const dialog = pop()!
    expect(more().getAttribute('aria-expanded')).toBe('true')
    expect(within(dialog).getByRole('heading', { level: 3 }).textContent).toBe('12월 14일 (월)')
    expect(within(dialog).getByRole('button', { name: '닫기' })).toBeTruthy()
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((li) => li.querySelector('button')!.title),
    ).toEqual([
      '주간 회의 · 09:00–09:30 · 매주 월요일',
      '물품 발주 · 10:00–10:30',
      '데스크 직원 면담 · 11:00–11:30',
      '인테리어 업체 미팅 · 14:00–15:00',
      '세무사 통화 · 16:00–16:30',
    ])
    expect(within(dialog).getByRole('button', { name: '이날 크게 보기' })).toBeTruthy()
    const add = within(dialog).getByRole('button', { name: '이날 일정 추가' })
    expect(add.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('AC-10107.3: [닫기]·Esc·판 밖 누름으로 닫히고 같은 `+N개 더`를 다시 누르면 닫힌다', () => {
    draw()
    fireEvent.click(more())
    fireEvent.click(within(pop()!).getByRole('button', { name: '닫기' }))
    expect(pop()).toBeNull()

    fireEvent.click(more())
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(pop()).toBeNull()

    fireEvent.click(more())
    fireEvent.click(within(pop()!).getByRole('heading', { level: 3 }))
    expect(pop()).not.toBeNull() // 판 안 누름은 그대로
    fireEvent.click(document.body)
    expect(pop()).toBeNull()

    fireEvent.click(more())
    fireEvent.click(more())
    expect(pop()).toBeNull()
  })

  it('AC-10107.3: 판이 열린 채 다른 칸을 누르면(키보드 Enter 포함) 판이 닫히고 그 칸의 일도 한다', () => {
    const props = draw()
    fireEvent.click(more())
    fireEvent.click(screen.getByRole('button', { name: '12월 16일 (수) 일정 추가' }))
    expect(pop()).toBeNull()
    expect(props.onAdd).toHaveBeenCalledWith('2026-12-16')
  })

  it('AC-10107.3: 다른 달로 옮기면 열린 판이 닫힌다', () => {
    const props = { onOpen: vi.fn(), onAdd: vi.fn(), onGoDay: vi.fn(), onAddButton: vi.fn() }
    const { rerender } = render(<MonthView anchor={TODAY} today={TODAY} occs={occsFor(TODAY)} {...props} />)
    fireEvent.click(more())
    expect(pop()).not.toBeNull()
    rerender(<MonthView anchor="2027-01-01" today={TODAY} occs={occsFor('2027-01-01')} {...props} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    rerender(<MonthView anchor={TODAY} today={TODAY} occs={occsFor(TODAY)} {...props} />)
    expect(pop()).toBeNull()
  })

  it('AC-10107.3: [이날 크게 보기]는 그날 일 보기, [이날 일정 추가]는 그날 추가 칸이고 판이 닫힌다', () => {
    const props = draw()
    fireEvent.click(more())
    fireEvent.click(within(pop()!).getByRole('button', { name: '이날 크게 보기' }))
    expect(props.onGoDay).toHaveBeenCalledWith('2026-12-14')
    expect(pop()).toBeNull()
    fireEvent.click(more())
    fireEvent.click(within(pop()!).getByRole('button', { name: '이날 일정 추가' }))
    expect(props.onAdd).toHaveBeenCalledWith('2026-12-14')
    expect(pop()).toBeNull()
  })

  it('AC-10107.3: 판 안 일정을 누르면 그 회차로 일정 보기(onOpen)를 열고 판이 닫힌다', () => {
    const props = draw()
    fireEvent.click(more())
    fireEvent.click(within(pop()!).getByRole('button', { name: '세무사 통화 · 16:00–16:30' }))
    expect(props.onOpen).toHaveBeenCalledTimes(1)
    expect((props.onOpen.mock.calls[0][0] as Occurrence).key).toBe('e18@2026-12-14')
    expect(pop()).toBeNull()
  })
})

describe('MonthView — 숫자·빈 곳·일정 누름 (AC-10107.4)', () => {
  it('AC-10107.4: 날짜 숫자를 누르면 그날 일 보기(onGoDay)이고 추가는 부르지 않는다', () => {
    const props = draw()
    fireEvent.click(num('12월 9일 (수) 일 보기'))
    expect(props.onGoDay).toHaveBeenCalledWith('2026-12-09')
    expect(props.onAdd).not.toHaveBeenCalled()
  })

  it('AC-10107.4: 칸 빈 곳(`{M}월 {D}일 ({요일}) 일정 추가`)을 누르면 그날로 onAdd를 부른다', () => {
    const props = draw()
    fireEvent.click(screen.getByRole('button', { name: '12월 9일 (수) 일정 추가' }))
    expect(props.onAdd).toHaveBeenCalledWith('2026-12-09')
    fireEvent.click(screen.getByRole('button', { name: '1월 2일 (토) 일정 추가' }))
    expect(props.onAdd).toHaveBeenLastCalledWith('2027-01-02')
  })

  it('AC-10107.4: 칸 안 일정을 누르면 그 회차로 onOpen을 부르고 추가는 부르지 않는다', () => {
    const props = draw()
    fireEvent.click(within(week('2026-12-21')).getByRole('button', { name: '주간 회의 · 09:00–09:30 · 매주 월요일' }))
    expect((props.onOpen.mock.calls[0][0] as Occurrence).key).toBe('e1@2026-12-21')
    expect(props.onAdd).not.toHaveBeenCalled()
  })
})

describe('MonthView — 빈 달 (AC-10107.5)', () => {
  it('AC-10107.5: 그달 날짜에 일정이 없으면 빈 달 카드(`{M}월 일정이 아직 없어요`·도움 글·[일정 추가])가 판 위에 뜬다', () => {
    const props = draw({ events: [] })
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('12월 일정이 아직 없어요')
    expect(screen.getByText('날짜 칸을 누르면 그날로 일정을 넣어요.')).toBeTruthy()
    const add = screen.getByRole('button', { name: '일정 추가' })
    expect(add.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(add)
    expect(props.onAddButton).toHaveBeenCalledTimes(1)
  })

  it('AC-10107.5: 빈 달이어도 날짜 칸·숫자는 그대로 눌린다', () => {
    const props = draw({ events: [] })
    fireEvent.click(screen.getByRole('button', { name: '12월 15일 (화) 일정 추가' }))
    expect(props.onAdd).toHaveBeenCalledWith('2026-12-15')
    fireEvent.click(num('12월 15일 (화) 일 보기'))
    expect(props.onGoDay).toHaveBeenCalledWith('2026-12-15')
  })

  it('AC-10107.5: 그달 밖 날(앞뒤 주)에만 일정이 있으면 빈 달이고, 그달에 하나라도 있으면 카드가 없다', () => {
    draw({ events: [ev('x1', '신정 휴진', '2027-01-01', null, null, null, 'none', 'graphite', '')] })
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('12월 일정이 아직 없어요')
    cleanup()
    draw({ anchor: '2027-01-05', events: [ev('x1', '신정 휴진', '2027-01-01', null, null, null, 'none', 'graphite', '')] })
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
    cleanup()
    draw()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
  })
})

// 기간을 옮겨 읽는 동안 화면은 앞 기간 일정을 새 달에 펼쳐 넘긴다(AC-10106.3 앞 그림 유지) — 그 달에 걸린 것이 없다고 빈 달이라 하지 않는다
describe('MonthView — 읽는 중 (AC-10106.3)', () => {
  it('AC-10106.3·AC-10107.5: 지금 달을 읽는 중(loading)이면 일정이 없어도 빈 달 카드를 띄우지 않고 판·날짜 칸은 그대로이며, 다 읽어 비었으면 띄운다', () => {
    const props = { onOpen: vi.fn(), onAdd: vi.fn(), onGoDay: vi.fn(), onAddButton: vi.fn() }
    const { rerender } = render(<MonthView anchor={TODAY} today={TODAY} occs={[]} loading {...props} />)
    expect(screen.queryByText('12월 일정이 아직 없어요')).toBeNull()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '12월 15일 (화) 일정 추가' }))
    expect(props.onAdd).toHaveBeenCalledWith('2026-12-15')
    rerender(<MonthView anchor={TODAY} today={TODAY} occs={[]} loading={false} {...props} />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('12월 일정이 아직 없어요')
  })
})
