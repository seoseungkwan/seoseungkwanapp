// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { occurrences } from '@/lib/schedule/expand'
import { ev, EVENTS, NOW_MIN, TODAY } from '@/lib/schedule/schedule.test.data'
import { viewRange } from '@/lib/schedule/text'
import type { Occurrence, ScheduleEvent } from '@/types/schedule'
import { TimeView, type TimeViewProps } from './TimeView'

// 일정 탭 주·일 보기(spec schedule REQ-10108, design.md 6절 TimeView·items, 시안 ?s=week·day·add·empty timeHtml·blockHtml).
// 자료는 시안 BASE를 옮긴 지어낸 팀장 일정(오늘 2026-12-07 10:40). 시간 표는 0~24시, 1시간 = 60px(= 1분 1px)

afterEach(cleanup)

type Opts = Partial<Pick<TimeViewProps, 'nowMin' | 'draftBox'>> & { mode?: 'week' | 'day'; anchor?: string; events?: readonly ScheduleEvent[] }

function daysOf(mode: 'week' | 'day', anchor: string): string[] {
  const { from } = viewRange(mode, anchor)
  return mode === 'day' ? [from] : Array.from({ length: 7 }, (_, i) => addDays(from, i))
}

function props(opts: Opts = {}): TimeViewProps {
  const mode = opts.mode ?? 'week'
  const anchor = opts.anchor ?? TODAY
  const { from, to } = viewRange(mode, anchor)
  return {
    mode,
    days: daysOf(mode, anchor),
    today: TODAY,
    nowMin: opts.nowMin === undefined ? NOW_MIN : opts.nowMin,
    occs: occurrences(opts.events ?? EVENTS, from, to),
    draftBox: opts.draftBox ?? null,
    onOpen: vi.fn(),
    onAdd: vi.fn(),
    onAddAllDay: vi.fn(),
    onGoDay: vi.fn(),
    onAddButton: vi.fn(),
  }
}

function draw(opts: Opts = {}) {
  const p = props(opts)
  const utils = render(<TimeView {...p} />)
  return { p, ...utils }
}

const col = (day: string) => document.querySelector<HTMLElement>(`[data-col="${day}"]`)!
const body = () => document.querySelector<HTMLElement>('[data-time-body]')!
const block = (name: string) => screen.getByRole('button', { name })
const PHONE_PREFIX = /(^|\s)(sm|md|lg|xl|2xl|max-[a-z0-9]+):/

describe('TimeView — 판·날짜 머리 (AC-10108.1)', () => {
  it('AC-10108.1: 주 보기는 판 이름 `주 보기`, 월~일 7열이고 머리 화면 읽기는 `{M}월 {D}일 ({요일})[ 오늘] 일정 {n}`이다', () => {
    draw()
    const board = screen.getByRole('region', { name: '주 보기' })
    expect(board.querySelectorAll('[data-col]')).toHaveLength(7)
    const heads = within(board.querySelector<HTMLElement>('[data-day-head]')!).getAllByRole('button')
    expect(heads.map((h) => h.getAttribute('aria-label'))).toEqual([
      '12월 7일 (월) 오늘 일정 4',
      '12월 8일 (화) 일정 3', // 여러 날 막대(7~9일)도 센다
      '12월 9일 (수) 일정 2',
      '12월 10일 (목) 일정 2',
      '12월 11일 (금) 일정 1',
      '12월 12일 (토) 일정 1',
      '12월 13일 (일) 일정 0',
    ])
  })

  it('AC-10108.1: 머리 글은 `{D}` · `{요일}`(오늘이면 `{요일} · 오늘`) · 일정이 있으면 `일정 {n}`이다', () => {
    draw()
    const today = screen.getByRole('button', { name: '12월 7일 (월) 오늘 일정 4' })
    expect(Array.from(today.children).map((c) => c.textContent)).toEqual(['7', '월 · 오늘', '일정 4'])
    expect(today.firstElementChild!.className).toContain('bg-accent')
    const sunday = screen.getByRole('button', { name: '12월 13일 (일) 일정 0' })
    expect(Array.from(sunday.children).map((c) => c.textContent)).toEqual(['13', '일'])
    expect(sunday.firstElementChild!.className).toContain('text-muted')
  })

  it('AC-10108.1: 오늘 열은 옅은 파랑 바탕이고 다른 열은 아니다', () => {
    draw()
    expect(col('2026-12-07').className).toContain('bg-accent-soft/40')
    expect(col('2026-12-08').className).not.toContain('bg-accent-soft')
  })

  it('AC-10108.1: 주 보기에서 머리를 누르면 그날 일 보기(onGoDay)다', () => {
    const { p } = draw()
    fireEvent.click(screen.getByRole('button', { name: '12월 10일 (목) 일정 2' }))
    expect(p.onGoDay).toHaveBeenCalledWith('2026-12-10')
  })

  it('AC-10108.1: 일 보기는 판 이름 `일 보기`, 1열이고 머리는 Tab 차례에서 빠진다', () => {
    draw({ mode: 'day' })
    const board = screen.getByRole('region', { name: '일 보기' })
    expect(board.querySelectorAll('[data-col]')).toHaveLength(1)
    expect(screen.getByRole('button', { name: '12월 7일 (월) 오늘 일정 4' }).getAttribute('tabindex')).toBe('-1')
  })

  it('AC-10108.1: 판 감싸개는 옆으로 밀리고(overflow-x-auto) 판은 최소 폭 900px이며 폭 앞말 클래스가 없다', () => {
    for (const mode of ['week', 'day'] as const) {
      const { container } = draw({ mode })
      const board = screen.getByRole('region', { name: mode === 'week' ? '주 보기' : '일 보기' })
      expect(board.parentElement!.className).toContain('overflow-x-auto')
      expect(board.className).toContain('min-w-225')
      for (const el of container.querySelectorAll('*')) expect(el.getAttribute('class') ?? '').not.toMatch(PHONE_PREFIX)
      cleanup()
    }
  })
})

describe('TimeView — 하루 종일 줄 (AC-10108.2)', () => {
  it('AC-10108.2: 이름은 `하루` `종일` 두 줄이고 여러 날 막대 끝에 `{D}~{D}일`이 붙는다', () => {
    draw()
    const label = document.querySelector<HTMLElement>('[data-allday-label]')!
    expect(label.innerHTML).toBe('하루<br>종일')
    const bar = block('직원 연말정산 서류 받기 · 12월 7일 (월) ~ 9일 (수) 하루 종일')
    expect(bar.textContent).toBe('직원 연말정산 서류 받기7~9일')
    expect(bar.style.gridColumn).toBe('1 / 4')
    expect(bar.style.gridRow).toBe('1')
    expect(bar.style.background).toBe('var(--cal-banana-soft)')
    const monthly = block('청구 마감 · 하루 종일 · 매달 10일')
    expect(monthly.textContent).toBe('청구 마감')
    expect(monthly.style.gridColumn).toBe('4 / 5')
  })

  it('AC-10108.2: 다른 달에 걸친 막대는 `{M}/{D}~{M}/{D}`이고 주 밖으로 이어진 쪽이 끊김 표시다', () => {
    draw({ anchor: '2026-12-01', events: [ev('x1', '연말 준비', '2026-11-28', '2026-12-02', null, null, 'none', 'sage', '')] })
    const bar = block('연말 준비 · 11월 28일 (토) ~ 12월 2일 (수) 하루 종일')
    expect(bar.textContent).toBe('연말 준비11/28~12/2')
    expect(bar.style.gridColumn).toBe('1 / 4')
    expect([bar.dataset.cutLeft, bar.dataset.cutRight]).toEqual(['true', undefined])
  })

  it('AC-10108.2: 줄 수 제한이 없다 — 한 날 하루 종일 넷이면 막대 넷이 1~4줄에 놓인다', () => {
    const four = ['가', '나', '다', '라'].map((t, i) => ev(`x${i}`, `종일 ${t}`, '2026-12-11', null, null, null, 'none', 'sage', ''))
    draw({ events: four })
    expect(['종일 가', '종일 나', '종일 다', '종일 라'].map((t) => block(`${t} · 하루 종일`).style.gridRow)).toEqual(['1', '2', '3', '4'])
  })

  it('AC-10108.2: 빈 `+ 하루 종일` 칸을 누르면 그날 하루 종일 추가(onAddAllDay)다', () => {
    const { p } = draw()
    const cell = screen.getByRole('button', { name: '12월 11일 (금) 하루 종일 일정 추가' })
    expect(cell.textContent).toBe('+ 하루 종일')
    fireEvent.click(cell)
    expect(p.onAddAllDay).toHaveBeenCalledWith('2026-12-11')
  })

  it('AC-10108.2: 일 보기의 여러 날 막대는 그날 칸 하나에 놓이고 범위 글은 회차 전체다', () => {
    draw({ mode: 'day', anchor: '2026-12-08' })
    const bar = block('직원 연말정산 서류 받기 · 12월 7일 (월) ~ 9일 (수) 하루 종일')
    expect(bar.style.gridColumn).toBe('1 / 2')
    expect(bar.textContent).toBe('직원 연말정산 서류 받기7~9일')
    expect([bar.dataset.cutLeft, bar.dataset.cutRight]).toEqual(['true', 'true'])
  })
})

describe('TimeView — 시간 표·일정 칸 (AC-10108.3)', () => {
  it('AC-10108.3: 시간 줄은 `00:00`~`23:00` 스물넷이고 표 높이는 1440px(1시간 60px)다', () => {
    draw()
    const labels = Array.from(document.querySelectorAll<HTMLElement>('[data-hour]')).map((h) => h.textContent)
    expect(labels).toHaveLength(24)
    expect(labels[0]).toBe('00:00')
    expect(labels[8]).toBe('08:00')
    expect(labels[23]).toBe('23:00')
    expect(document.querySelector<HTMLElement>('[data-time-inner]')!.className).toContain('h-360')
    expect(body().className).toContain('h-150')
    expect(body().className).toContain('overflow-y-auto')
  })

  it('AC-10108.3: 일정 칸은 시작 분만큼 아래(top), 길이 − 1px 높이(최소 16px)이고 색은 인라인 색 변수다', () => {
    draw({ events: [...EVENTS, ev('x1', '짧은 통화', '2026-12-11', null, '13:00', '13:05', 'none', 'graphite', '')] })
    const weekly = block('주간 회의 · 09:00–09:30 · 매주 월요일')
    expect([weekly.style.top, weekly.style.height]).toEqual(['540px', '29px'])
    expect(weekly.style.background).toBe('var(--cal-peacock-soft)')
    expect(weekly.style.color).toBe('var(--cal-peacock-on)')
    const claim = block('청구 점검 돌리기 · 10:30–11:30')
    expect([claim.style.top, claim.style.height]).toEqual(['630px', '59px'])
    const short = block('짧은 통화 · 13:00–13:05')
    expect([short.style.top, short.style.height]).toEqual(['780px', '16px'])
    expect(col('2026-12-07').contains(weekly)).toBe(true)
  })

  it('AC-10108.3: 겹치는 시간 일정은 timedPlaces대로 나란히 놓이고 오른쪽 12px은 비운다', () => {
    draw()
    const meet = block('의료기기 업체 미팅 · 15:00–16:00')
    const parcel = block('택배 반품 접수 · 15:30–16:00')
    expect(meet.style.width).toContain('0.5')
    expect(meet.style.width).toContain('12px')
    expect(parcel.style.left).toContain('0.5')
    expect(parcel.style.left).toContain('12px')
    const alone = block('물리치료실 직원 면담 · 11:00–11:30')
    expect(alone.style.width).toContain('12px')
    expect(alone.style.width).not.toContain('0.5')
  })

  it('AC-10108.3: 주 칸은 제목(굵게)·시각만, 일 칸은 반복 글·메모까지 붙는다', () => {
    draw()
    const weekly = block('주간 회의 · 09:00–09:30 · 매주 월요일')
    expect(weekly.querySelector('b')!.textContent).toBe('주간 회의')
    expect(weekly.textContent).toBe('주간 회의 09:00–09:30')
    cleanup()
    draw({ mode: 'day' })
    expect(block('주간 회의 · 09:00–09:30 · 매주 월요일').textContent).toBe('주간 회의 09:00–09:30 · 매주 월요일 · 지난주 할 일 확인, 이번 주 예약 수 보기')
    expect(block('청구 점검 돌리기 · 10:30–11:30').textContent).toBe('청구 점검 돌리기10:30–11:30 · 11월 진료분 마지막 점검') // 59px = 세 줄 → 시각은 다음 줄
    expect(block('세무사 통화 · 16:00–16:30').textContent).toBe('세무사 통화 16:00–16:30 · 12월 부가세 자료 물어보기')
  })

  it('AC-10108.3: 높이가 두 줄 이상이면 시각은 다음 줄로 내린다', () => {
    draw()
    const claim = block('청구 점검 돌리기 · 10:30–11:30') // 59px → 넷 줄
    expect(claim.querySelector('br')).not.toBeNull()
    expect(claim.textContent).toBe('청구 점검 돌리기10:30–11:30')
  })

  it('AC-10108.3: 일정 칸을 누르면 그 회차로 onOpen이고 추가는 부르지 않는다', () => {
    const { p } = draw()
    fireEvent.click(block('세무사 통화 · 16:00–16:30'))
    expect((vi.mocked(p.onOpen).mock.calls[0][0] as Occurrence).key).toBe('e7@2026-12-07')
    expect(p.onAdd).not.toHaveBeenCalled()
  })

  it('AC-10108.3: 처음 그릴 때 표 안을 08:00이 맨 위에 오게 내린다(472px = 8시 − 8px)', () => {
    draw()
    expect(body().scrollTop).toBe(472)
  })

  it('AC-10108.3: 다른 날·보기로 옮기면 다시 08:00으로 내리고, 같은 날에서 칸만 바뀌면 그대로 둔다', () => {
    const first = props()
    const { rerender } = render(<TimeView {...first} />)
    body().scrollTop = 0
    rerender(<TimeView {...first} draftBox={{ day: '2026-12-09', startMin: 840, endMin: 900, editing: false }} />)
    expect(body().scrollTop).toBe(0)
    const next = props({ anchor: '2026-12-14' })
    rerender(<TimeView {...next} />)
    expect(body().scrollTop).toBe(472)
    body().scrollTop = 100
    const day = props({ mode: 'day', anchor: '2026-12-14' })
    rerender(<TimeView {...day} />)
    expect(body().scrollTop).toBe(472)
  })
})

describe('TimeView — 지금 선·빈 시간 누름 (AC-10108.4)', () => {
  it('AC-10108.4: 오늘 열에만 빨간 지금 선(말풍선 `지금 {HH:MM}`)이 지금 분 자리에 있다', () => {
    draw()
    const now = col('2026-12-07').querySelector<HTMLElement>('[data-now]')!
    expect(now.getAttribute('title')).toBe('지금 10:40')
    expect(now.style.top).toBe('640px')
    expect(now.className).toContain('border-negative')
    expect(document.querySelectorAll('[data-now]')).toHaveLength(1)
  })

  it('AC-10108.4: 지금 분이 바뀌면 선이 옮기고, 오늘이 없는 주·nowMin null이면 선이 없다', () => {
    const p = props()
    const { rerender } = render(<TimeView {...p} />)
    rerender(<TimeView {...p} nowMin={641} />)
    expect(document.querySelector<HTMLElement>('[data-now]')!.style.top).toBe('641px')
    rerender(<TimeView {...p} nowMin={null} />)
    expect(document.querySelector('[data-now]')).toBeNull()
    cleanup()
    draw({ anchor: '2026-12-14' })
    expect(document.querySelector('[data-now]')).toBeNull()
  })

  it('AC-10108.4: 빈 시간을 누르면 그날·누른 30분 칸부터 onAdd(day, 분)이다(0:00~23:30)', () => {
    const { p } = draw()
    fireEvent.click(col('2026-12-09'), { clientY: 845 })
    expect(p.onAdd).toHaveBeenLastCalledWith('2026-12-09', 840)
    fireEvent.click(col('2026-12-09'), { clientY: 29 })
    expect(p.onAdd).toHaveBeenLastCalledWith('2026-12-09', 0)
    fireEvent.click(col('2026-12-13'), { clientY: 1439 })
    expect(p.onAdd).toHaveBeenLastCalledWith('2026-12-13', 1410)
    fireEvent.click(col('2026-12-13'), { clientY: 2000 })
    expect(p.onAdd).toHaveBeenLastCalledWith('2026-12-13', 1410)
  })

  it('AC-10108.4: 빈 시간에 마우스를 올리면 `+ {HH:MM}` 점선 칸이 그 30분 자리에 보이고 떠나면 사라진다', () => {
    draw()
    fireEvent.mouseMove(col('2026-12-09'), { clientY: 845 })
    const hover = col('2026-12-09').querySelector<HTMLElement>('[data-hover]')!
    expect(hover.textContent).toBe('+ 14:00')
    expect(hover.style.top).toBe('840px')
    fireEvent.mouseLeave(col('2026-12-09'))
    expect(document.querySelector('[data-hover]')).toBeNull()
  })

  it('AC-10108.4: 일정 칸 위에서는 `+ HH:MM` 칸이 없다', () => {
    draw()
    fireEvent.mouseMove(block('물리치료실 직원 면담 · 11:00–11:30'), { clientY: 665 })
    expect(document.querySelector('[data-hover]')).toBeNull()
  })
})

describe('TimeView — 고치는 자리 점선 (AC-10108.5)', () => {
  it('AC-10108.5: 추가 칸이 열려 있으면 그 날 열의 그 자리에 파란 점선 `새 일정 {HH:MM}–{HH:MM}`이 보인다', () => {
    draw({ draftBox: { day: '2026-12-09', startMin: 840, endMin: 900, editing: false } })
    const box = col('2026-12-09').querySelector<HTMLElement>('[data-draft]')!
    expect(box.textContent).toBe('새 일정 14:00–15:00')
    expect([box.style.top, box.style.height]).toEqual(['840px', '59px'])
    expect(box.className).toContain('border-dashed')
    expect(box.className).toContain('border-accent')
    expect(document.querySelectorAll('[data-draft]')).toHaveLength(1)
  })

  it('AC-10108.5: 고치기 칸이면 `고치는 중 {HH:MM}–{HH:MM}`이고 짧아도 18px 이상이다', () => {
    draw({ draftBox: { day: '2026-12-07', startMin: 540, endMin: 545, editing: true } })
    const box = col('2026-12-07').querySelector<HTMLElement>('[data-draft]')!
    expect(box.textContent).toBe('고치는 중 09:00–09:05')
    expect(box.style.height).toBe('18px')
  })

  it('AC-10108.5: 칸이 열려 있는 동안은 마우스 올림 `+ HH:MM`을 그리지 않고, 보이지 않는 날이면 점선도 없다', () => {
    draw({ draftBox: { day: '2026-12-09', startMin: 840, endMin: 900, editing: false } })
    fireEvent.mouseMove(col('2026-12-10'), { clientY: 600 })
    expect(document.querySelector('[data-hover]')).toBeNull()
    cleanup()
    draw({ draftBox: { day: '2026-12-20', startMin: 840, endMin: 900, editing: false } })
    expect(document.querySelector('[data-draft]')).toBeNull()
  })
})

describe('TimeView — 빈 주 (AC-10108.6)', () => {
  it('AC-10108.6: 주 보기에 일정이 없으면 빈 주 카드(`이 주 일정이 아직 없어요`·도움 글·[일정 추가])다', () => {
    const { p } = draw({ events: [] })
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('이 주 일정이 아직 없어요')
    expect(screen.getByText('빈 칸을 누르면 그 시간으로 일정을 넣어요.')).toBeTruthy()
    const add = screen.getByRole('button', { name: '일정 추가' })
    expect(add.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(add)
    expect(p.onAddButton).toHaveBeenCalledTimes(1)
  })

  it('AC-10108.6: 하루 종일 일정만 있어도 카드가 없고, 일 보기는 비어도 카드가 없다', () => {
    draw({ events: [ev('x1', '휴진', '2026-12-11', null, null, null, 'none', 'graphite', '')] })
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
    cleanup()
    draw({ mode: 'day', events: [] })
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
  })
})

// 기간을 옮겨 읽는 동안 화면은 앞 기간 일정을 새 주에 펼쳐 넘긴다(AC-10106.3 앞 그림 유지) — 그 주에 걸린 것이 없다고 빈 주라 하지 않는다
describe('TimeView — 읽는 중 (AC-10106.3)', () => {
  it('AC-10106.3·AC-10108.6: 지금 주를 읽는 중(loading)이면 일정이 없어도 빈 주 카드를 띄우지 않고 판은 그대로이며, 다 읽어 비었으면 띄운다', () => {
    const p = props({ events: [] })
    const { rerender } = render(<TimeView {...p} loading />)
    expect(screen.getByRole('region', { name: '주 보기' })).toBeTruthy()
    expect(screen.queryByText('이 주 일정이 아직 없어요')).toBeNull()
    expect(screen.queryByRole('heading', { level: 2 })).toBeNull()
    rerender(<TimeView {...p} loading={false} />)
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('이 주 일정이 아직 없어요')
  })
})
