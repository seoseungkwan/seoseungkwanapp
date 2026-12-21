// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { weekdayOf } from '@/lib/analytics/dates'
import { SpanPicker } from './SpanPicker'
import { START_VIEW, setUnit, spanPickOf, type Side, type SpanClock, type SpanUnit, type ViewPick } from './viewPick'

// 날짜 단추와 달력(spec stats-compare AC-12603.3, 시안 index.html .step · .pop · .cal). 오늘 12/12(토), 일요일은 쉰 날, 날짜는 모두 지어낸 값이다

const CLOCK: SpanClock = { today: '2026-12-12', open: (day) => weekdayOf(day) !== 7 }
afterEach(cleanup)

function draw(unit: SpanUnit, side: Side, start: ViewPick = setUnit(START_VIEW, unit, CLOCK)) {
  const onView = vi.fn()
  function Box() {
    const [view, setView] = useState(start)
    return (
      <>
        <SpanPicker view={view} unit={unit} side={side} clock={CLOCK} onView={(next) => (onView(next), setView(next))} />
        <button type="button">바깥</button>
      </>
    )
  }
  render(<Box />)
  const word = { day: '날', week: '주', month: '달', year: '해' }[unit]
  const name = `${side === 'a' ? '보는' : '비교할'} ${word}`
  const now = () => screen.getByRole('button', { name: new RegExp(`^${name} 고르기, 지금 `) })
  const open = () => (fireEvent.click(now()), screen.getByRole('dialog', { name: `${name} 고르기` }))
  const pickOf = () => spanPickOf(onView.mock.lastCall![0] as ViewPick, unit, CLOCK)
  return { onView, now, open, pickOf, name }
}

describe('AC-12603.3 날짜 단추와 달력', () => {
  it('AC-12602.2: ◀ ▶는 쉰 날을 건너뛰고 더 갈 곳이 없으면 막힌다', () => {
    const { now, pickOf, name } = draw('day', 'a')
    expect(now().textContent).toBe('12/11 (금)')
    expect((screen.getByRole('button', { name: `${name} 하나 뒤로` }) as HTMLButtonElement).disabled).toBe(true)
    for (let i = 0; i < 5; i += 1) fireEvent.click(screen.getByRole('button', { name: `${name} 하나 앞으로` }))
    expect(pickOf().a).toBe('2026-12-05') // 12/6 일요일을 건너뛴 토요일
    expect((screen.getByRole('button', { name: `${name} 하나 뒤로` }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('AC-12603.3: 누르면 달력이 열리고 보는 날은 파랑 · 비교할 날은 회색 · 쉰 날과 안 온 날은 막혀 있다', () => {
    const { open, now } = draw('day', 'a')
    expect(now().getAttribute('aria-expanded')).toBe('false')
    const pop = open()
    expect(now().getAttribute('aria-expanded')).toBe('true')
    expect(pop.textContent).toContain('2026년 12월')
    const cell = (label: string) => within(pop).getByRole('button', { name: label }) as HTMLButtonElement
    expect(cell('12/11 (금)').className).toContain('bg-accent')
    expect(cell('12/4 (금)').className).toContain('bg-st-line-2')
    expect([cell('12/6 (일)'), cell('12/12 (토)'), cell('12/14 (월)')].map((one) => one.disabled)).toEqual([true, true, true])
    expect(cell('12/7 (월)').disabled).toBe(false)
    expect(pop.textContent).toContain('보는 날비교할 날흐린 날은 쉰 날이에요')
    expect(document.activeElement).toBe(cell('12/11 (금)'))
  })

  it('AC-12603.3: 고르면 닫히고 초점이 날짜 단추로 돌아간다', () => {
    const { open, now, pickOf } = draw('day', 'b')
    const pop = open()
    expect((within(pop).getByRole('button', { name: '12/11 (금)' }) as HTMLButtonElement).disabled).toBe(true) // 보는 날과 같은 날은 못 고른다
    fireEvent.click(within(pop).getByRole('button', { name: '12/3 (목)' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(now())
    expect(now().textContent).toBe('12/3 (목)')
    expect(pickOf()).toEqual({ a: '2026-12-11', rel: null, b: '2026-12-03' })
  })

  it('AC-12603.3: Esc로 닫으면 초점이 돌아가고, 바깥을 누르면 닫히기만 한다', () => {
    const { open, now, onView } = draw('day', 'a')
    fireEvent.keyDown(open(), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(now())
    open()
    const out = screen.getByRole('button', { name: '바깥' })
    out.focus()
    fireEvent.mouseDown(out)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(out)
    expect(onView).not.toHaveBeenCalled()
  })

  it('AC-12603.3: 앞 달 · 뒤 달로 넘기고 이번 달 뒤로는 못 간다', () => {
    const pop = draw('day', 'b').open()
    expect((within(pop).getByRole('button', { name: '뒤 달' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(pop).getByRole('button', { name: '앞 달' }))
    expect(pop.textContent).toContain('2026년 11월')
    expect((within(pop).getByRole('button', { name: '뒤 달' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('AC-12603.3: 한 주는 줄 하나가 단추이고 날은 글이다', () => {
    const { open, pickOf } = draw('week', 'a')
    const pop = open()
    expect(within(pop).getByRole('button', { name: '12/7 주' }).className).toContain('bg-accent')
    expect(within(pop).getByRole('button', { name: '11/30 주' }).className).toContain('bg-st-line-2')
    expect(within(pop).queryByRole('button', { name: '12/9 (수)' })).toBeNull()
    expect(pop.textContent).toContain('흐린 날은 쉰 날 · 아직 안 온 날이에요')
    expect((within(pop).getByRole('button', { name: '12/14 주' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(pop).getByRole('button', { name: '11/30 주' }))
    expect(pickOf().a).toBe('2026-11-30')
  })

  it('AC-12603.3: 한 달은 열두 달 · 앞 해 · 뒤 해이고 아직 안 온 달은 막혀 있다', () => {
    const { open, now } = draw('month', 'b')
    expect(now().textContent).toBe('11월 (1–11일)')
    const pop = open()
    expect((within(pop).getByRole('button', { name: '뒤 해' }) as HTMLButtonElement).disabled).toBe(true)
    expect((within(pop).getByRole('button', { name: '2026년 12월' }) as HTMLButtonElement).disabled).toBe(true) // 보는 달
    fireEvent.click(within(pop).getByRole('button', { name: '앞 해' }))
    expect(pop.textContent).toContain('2025년')
    expect(pop.textContent).not.toContain('흐린 날')
    fireEvent.click(within(pop).getByRole('button', { name: '2025년 12월' }))
    expect(now().textContent).toBe('2025년 12월 (1–11일)')
  })
})

// stats-restore REQ-17704 한 해(시안 docs/mockups/stats-restore ④ ◀ 2026년 ▶). 오늘 12/12, 해 이름 · 날짜는 지어낸 값이다
describe('AC-17704.1 · AC-17704.2 한 해 단추', () => {
  it('AC-17704.2: ◀ ▶는 해 하나씩이고 올해에서 ▶ · 2020년에서 ◀는 막힌다', () => {
    const { now, pickOf, name } = draw('year', 'a')
    const arrow = (dir: '앞으로' | '뒤로') => screen.getByRole('button', { name: `${name} 하나 ${dir}` }) as HTMLButtonElement
    expect(now().textContent).toBe('2026년')
    expect(arrow('뒤로').disabled).toBe(true)
    fireEvent.click(arrow('앞으로'))
    expect(pickOf()).toEqual({ a: '2025', rel: 'year', b: null })
    expect(now().textContent).toBe('2025년')
    for (let i = 0; i < 5; i += 1) fireEvent.click(arrow('앞으로'))
    expect(now().textContent).toBe('2020년')
    expect(arrow('앞으로').disabled).toBe(true)
    expect(arrow('뒤로').disabled).toBe(false)
  })

  it('AC-17704.2: 누르면 2020년 ~ 올해 해 칸이 열리고 고르면 그 해를 본다', () => {
    const { open, now, pickOf } = draw('year', 'a')
    const pop = open()
    expect(within(pop).getAllByRole('button').filter((one) => one.dataset.cell !== undefined).map((one) => one.textContent)).toEqual(['2020년', '2021년', '2022년', '2023년', '2024년', '2025년', '2026년'])
    expect(within(pop).getByRole('button', { name: '2026년' }).className).toContain('bg-accent')
    expect(pop.textContent).toContain('보는 해비교할 해')
    fireEvent.click(within(pop).getByRole('button', { name: '2023년' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(now().textContent).toBe('2023년')
    expect(pickOf()).toEqual({ a: '2023', rel: 'year', b: null })
  })

  it('AC-17704.1: 비교할 해는 앞 해 하나뿐이라 ◀ · ▶ · 고르기가 막혀 있다', () => {
    const { now, onView, name } = draw('year', 'b')
    expect(now().textContent).toBe('2025년')
    expect((now() as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(now())
    expect(screen.queryByRole('dialog')).toBeNull()
    for (const dir of ['앞으로', '뒤로']) expect((screen.getByRole('button', { name: `${name} 하나 ${dir}` }) as HTMLButtonElement).disabled).toBe(true)
    expect(onView).not.toHaveBeenCalled()
  })
})
