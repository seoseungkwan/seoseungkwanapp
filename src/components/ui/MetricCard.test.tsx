// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ds } from './classes'
import { darkBreaks } from './darkRules'
import { MetricCard } from './MetricCard'

// 숫자 카드 (ui-mockb REQ-17201 AC-17201.7, design.md §4 'MetricCard.tsx', 시안 .metric). 예시 숫자 없음 — 받은 값만 그린다
afterEach(cleanup)

const words = (element: Element) => [...element.classList]
const card = (container: HTMLElement) => container.firstElementChild as HTMLElement

describe('AC-17201.7: MetricCard — 시안 숫자 칸 모양', () => {
  it('AC-17201.7: 이름 · 값(CountUp 끝값) · 단위를 그리고, ds.metric 카드에 data-track · data-rise가 있다', () => {
    const { container } = render(<MetricCard label="신환" value={1234} unit="명" />)
    const root = card(container)
    expect(root.hasAttribute('data-track')).toBe(true)
    expect(root.hasAttribute('data-rise')).toBe(true)
    expect(words(root)).toEqual(expect.arrayContaining([...ds.metric.card.split(' '), ...ds.metric.plain.split(' ')]))
    expect(screen.getByText('신환')).not.toBeNull()
    // CountUp은 읽기 프로그램용 끝값을 따로 둔다
    expect(root.textContent).toContain('1,234')
    expect(screen.getByText('명').tagName).toBe('SMALL')
    expect(darkBreaks(root.className)).toEqual([])
  })

  it('AC-17201.7: 숫자는 --text-metric 크기(ds.metric.number)이고, 늦게 나올 때는 --rise-delay(ms)를 준다', () => {
    const { container } = render(<MetricCard label="재진" value={88} delay={243} />)
    const root = card(container)
    expect(root.style.getPropertyValue('--rise-delay')).toBe('243ms')
    const number = root.querySelector('[data-number]')!
    expect(words(number)).toEqual(expect.arrayContaining(ds.metric.number.split(' ')))
    // 보통 카드 숫자는 ink 글자 하나(강조색과 겹치지 않는다)
    expect(words(number)).toContain('text-ink')
    expect(words(number)).not.toContain('text-accent')
  })

  it('AC-17201.7: featured는 accent-rim 테두리 + 숫자 강조색이고 바탕 빛은 data-featured가 준다', () => {
    const { container } = render(<MetricCard label="오늘 내원" value={52} featured />)
    const root = card(container)
    expect(root.hasAttribute('data-featured')).toBe(true)
    expect(words(root)).toContain('border-accent-rim')
    expect(words(root)).not.toContain('border-line')
    expect(words(root.querySelector('[data-number]')!)).toContain('text-accent')
    // 같은 글자색 클래스 둘이 겹치지 않는다(어느 쪽이 이길지 모른다)
    expect(words(root.querySelector('[data-number]')!)).not.toContain('text-ink')
  })

  it('AC-17201.7: 테두리 뜻(edge)은 좋음 · 나쁨 · 주의 테두리 토큰이다', () => {
    for (const [edge, cls] of [
      ['positive', 'border-positive-edge'],
      ['negative', 'border-negative-edge'],
      ['attention', 'border-warning-edge'],
    ] as const) {
      const { container, unmount } = render(<MetricCard label="x" value={1} edge={edge} />)
      expect(words(card(container)), edge).toContain(cls)
      expect(words(card(container)), edge).not.toContain('border-line')
      unmount()
    }
  })

  it('AC-17201.7: 늘고 준 것(delta)은 그 뜻 글자색으로 보이고, 보조 글(sub)은 muted다', () => {
    const { container } = render(<MetricCard label="신환" value={10} delta={{ text: '+3', tone: 'positive' }} sub="지난주보다" />)
    expect(words(screen.getByText('+3'))).toContain('text-positive')
    expect(words(screen.getByText('지난주보다'))).toContain('text-muted')
    expect(card(container).querySelector('svg')).toBeNull()
  })

  it('AC-17201.7: 작은 선 자료가 두 점 이상이면 오른쪽 11% · 아래 21px · 너비 36% · 높이 30px에 굵기 2 선을 data-draw로 긋는다', () => {
    const { container } = render(<MetricCard label="신환" value={10} spark={[3, 5, 4, 8, 6]} />)
    const svg = card(container).querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(words(svg)).toEqual(expect.arrayContaining(['absolute', 'right-[11%]', 'bottom-5.25', 'w-[36%]', 'h-7.5']))
    const line = svg.querySelector('polyline')!
    expect(line.hasAttribute('data-draw')).toBe(true)
    expect(line.getAttribute('pathLength')).toBe('1')
    expect(line.getAttribute('stroke-width')).toBe('2')
    expect(line.getAttribute('points')!.split(' ')).toHaveLength(5)
  })

  it('AC-17201.7: 작은 선 자료가 없거나 한 점뿐이면 작은 선을 그리지 않는다(지어낸 선 없음)', () => {
    for (const spark of [undefined, [], [7]]) {
      const { container, unmount } = render(<MetricCard label="신환" value={10} spark={spark} />)
      expect(card(container).querySelector('svg'), JSON.stringify(spark)).toBeNull()
      unmount()
    }
  })
})
