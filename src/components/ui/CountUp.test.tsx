// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CountUp } from './CountUp'

const pending = new Map<number, FrameRequestCallback>()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance', 'Date', 'setTimeout', 'clearTimeout'] })
  let id = 0
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
    pending.set(++id, callback)
    return id
  }))
  vi.stubGlobal('cancelAnimationFrame', (key: number) => pending.delete(key))
})

afterEach(() => {
  cleanup()
  pending.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function motion(preference: 'reduce' | 'no-preference') {
  vi.stubGlobal('matchMedia', (media: string) => ({
    media,
    matches: media.replace(/\s/g, '') === `(prefers-reduced-motion:${preference})`,
    addEventListener() {},
    removeEventListener() {},
  }))
}

// 16ms 간격으로는 700ms를 건너뛴다. 시계와 프레임 시각을 맞추고 새 예약은 다음 프레임에 부른다.
function frame(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms)
    const callbacks = [...pending.values()]
    pending.clear()
    for (const callback of callbacks) callback(performance.now())
  })
}

const shown = () => screen.getByText(/.+/, { selector: 'span[aria-hidden="true"]:not(.sr-only)' }).textContent!
const shownNumber = () => Number(shown().replace(/,/g, ''))

function expectRead(text: string) {
  const title = screen.getByRole('heading', { name: text })
  expect(title.querySelector('span.sr-only')?.textContent).toBe(text)
}

it('AC-17108.4: 움직임 줄이기면 첫 화면과 값 변경 때 모두 프레임 없이 쉼표를 넣은 끝값을 보인다', () => {
  motion('reduce')
  const { rerender } = render(<h1><CountUp value={1_234_567} /></h1>)
  expect(shown()).toBe('1,234,567')
  expectRead('1,234,567')
  rerender(<h1><CountUp value={4_321} /></h1>)
  expect(shown()).toBe('4,321')
  expectRead('4,321')
  expect(requestAnimationFrame).not.toHaveBeenCalled()
})

it('AC-17108.4: matchMedia가 없어도 움직임을 줄여 곧바로 끝값을 보인다', () => {
  vi.stubGlobal('matchMedia', undefined)
  render(<CountUp value={9_876} />)
  expect(shown()).toBe('9,876')
  expect(requestAnimationFrame).not.toHaveBeenCalled()
})

it('AC-17108.4: 0에서 감속하며 올라가 700ms 안에 정확한 끝값에서 멈춘다', () => {
  motion('no-preference')
  render(<CountUp value={12_000} />)
  expect(shown()).toBe('0')
  expect(requestAnimationFrame).toHaveBeenCalled()
  frame(0)
  frame(175)
  const first = shownNumber()
  expect(first).toBeGreaterThan(0)
  frame(175)
  const halfway = shownNumber()
  expect(halfway).toBeGreaterThan(first)
  expect(halfway).toBeGreaterThan(6_000)
  expect(halfway).toBeLessThan(12_000)
  frame(350)
  expect(shown()).toBe('12,000')
  expect(pending.size).toBe(0)
  frame(700)
  expect(shown()).toBe('12,000')
})

it('AC-17108.4: 값이 바뀌면 직전 끝값에서 다시 세어 새 끝값에 멈춘다', () => {
  motion('no-preference')
  const { rerender } = render(<CountUp value={2_000} />)
  frame(0)
  frame(700)
  expect(shown()).toBe('2,000')

  rerender(<CountUp value={7_000} />)
  expect(shown()).toBe('2,000')
  frame(0)
  frame(350)
  expect(shownNumber()).toBeGreaterThan(2_000)
  expect(shownNumber()).toBeLessThan(7_000)
  frame(350)
  expect(shown()).toBe('7,000')
  expect(pending.size).toBe(0)
})

it('AC-17108.5 · AC-17108.4: 직접 정한 형식으로 세는 동안에도 읽기 프로그램은 끝값만 한 번 읽는다', () => {
  motion('no-preference')
  const format = (n: number) => `${n}건`
  const headline = (value: number) => <h1><CountUp value={value} format={format} /></h1>
  const { rerender } = render(headline(800))

  expect(shown()).toBe('0건')
  expectRead('800건')
  frame(0)
  frame(350)
  expect(shown()).toMatch(/^\d+건$/)
  expect(shown()).not.toBe('0건')
  expect(shown()).not.toBe('800건')
  expectRead('800건')
  frame(350)
  expect(shown()).toBe('800건')
  expectRead('800건')

  rerender(headline(1_600))
  expect(shown()).toBe('800건')
  expectRead('1600건')
})
