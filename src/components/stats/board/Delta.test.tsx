// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Delta as DeltaValue } from '@/types/statsBoard'
import { Delta } from './Delta'

// 증감 한 모양(stats-board REQ-10004 AC-10004.3, design.md §8 'Delta: 하나만 남긴다'): ▲/▼/– 화살표(꾸밈) + 화면 읽기 글 + '절대값 +비율%'.
// 좋아진 쪽 초록(positive) · 나빠진 쪽 주황(negative) · 같음은 st-ink-2. 줄면 좋은 카드(better down)는 반대

afterEach(cleanup)

const d = (abs: number, pct: number | null, rate = false, better: 'up' | 'down' = 'up'): DeltaValue => ({ abs, pct, unit: rate ? '%' : '명', rate, better })
// 화면 읽기 글(sr-only)을 뺀 보이는 글
const visible = (el: Element) =>
  [...el.childNodes]
    .filter((node) => !(node instanceof HTMLElement && node.classList.contains('sr-only')))
    .map((node) => node.textContent)
    .join('')

describe('AC-10004.3: Delta — 변화 한 모양', () => {
  it('AC-10004.3: 늘었고 좋아짐 — ▲ 50명 +23.5% · 초록, 화살표는 꾸밈이고 화면 읽기 글은 "늘어남"', () => {
    const { container } = render(<Delta delta={d(50, 23.5)} />)
    const el = container.firstElementChild!
    expect(visible(el)).toBe('▲ 50명 +23.5%')
    expect(el.className).toContain('text-positive')
    expect(el.querySelector('[aria-hidden="true"]')?.textContent).toBe('▲')
    expect(el.querySelector('.sr-only')?.textContent).toBe('늘어남')
  })

  it('AC-10004.3: 줄었고 나빠짐 — ▼ 50명 −23.5% · 주황, 화면 읽기 글은 "줄어듦"', () => {
    const { container } = render(<Delta delta={d(-50, -23.5)} />)
    const el = container.firstElementChild!
    expect(visible(el)).toBe('▼ 50명 −23.5%')
    expect(el.className).toContain('text-negative')
    expect(el.querySelector('.sr-only')?.textContent).toBe('줄어듦')
  })

  it('AC-10034.6: 줄면 좋은 카드(안 옴률 · 인건비율 · 한 번만 온 신환 · 진료만 온 비율)는 줄면 초록 · 늘면 주황이고 앞%→이번%다', () => {
    const down = render(<Delta delta={d(-2.1, null, true, 'down')} now={10.5} />).container.firstElementChild!
    expect(visible(down)).toBe('▼ 12.6%→10.5%')
    expect(down.className).toContain('text-positive')
    cleanup()
    const up = render(<Delta delta={d(2.1, null, true, 'down')} now={10.5} />).container.firstElementChild!
    expect(visible(up)).toBe('▲ 8.4%→10.5%')
    expect(up.className).toContain('text-negative')
    expect(up.textContent).not.toMatch(/%p/)
  })

  it('AC-10034.6: 이번 값을 안 주면 화살표 뒤 변화 크기만', () => {
    const { container } = render(<Delta delta={d(2.1, null, true)} />)
    expect(visible(container.firstElementChild!)).toBe('▲ 2.1')
  })

  it('AC-10004.3: 같으면 – 0이고 색은 st-ink-2, 화면 읽기 글이 없다', () => {
    const { container } = render(<Delta delta={d(0, 0)} />)
    const el = container.firstElementChild!
    expect(visible(el)).toBe('– 0')
    expect(el.className).toContain('text-st-ink-2')
    expect(el.querySelector('.sr-only')).toBeNull()
  })

  it('AC-10034.6: 비율 카드가 같으면 – 그대로이고 화살표 · 화면 읽기 글이 없다', () => {
    const { container } = render(<Delta delta={d(0.03, null, true)} now={42.1} />)
    const el = container.firstElementChild!
    expect(visible(el)).toBe('– 그대로')
    expect(el.textContent).not.toMatch(/[▲▼]/)
    expect(el.className).toContain('text-st-ink-2')
    expect(el.querySelector('.sr-only')).toBeNull()
  })

  it('AC-10004.3: 앞 값이 0이면 비율 없이 절대값만', () => {
    const { container } = render(<Delta delta={d(12, null)} />)
    expect(visible(container.firstElementChild!)).toBe('▲ 12명')
  })

  it('AC-10004.7: 변화가 없거나 끝나지 않는 수면 아무것도 그리지 않는다', () => {
    expect(render(<Delta delta={null} />).container.innerHTML).toBe('')
    cleanup()
    expect(render(<Delta delta={d(Number.NaN, 1)} />).container.innerHTML).toBe('')
  })

  it('AC-10004.3: 놓는 자리가 글자 모양(className)을 더할 수 있다', () => {
    const { container } = render(<Delta delta={d(5, 1)} className="text-caption" />)
    expect(container.firstElementChild!.className).toContain('text-caption')
  })
})
