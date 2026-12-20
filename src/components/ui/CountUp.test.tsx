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

// 프레임이 제때(16ms마다) 오는 동안 ms만큼 돌린다
function run(ms: number) {
  for (let t = 0; t < ms; t += 16) frame(16)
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

it('AC-17108.4 · AC-17403.1: 프레임이 제때(16ms) 오면 0에서 감속하며 올라가 700ms에 정확한 끝값에서 멈춘다', () => {
  motion('no-preference')
  render(<CountUp value={12_000} />)
  expect(shown()).toBe('0')
  expect(requestAnimationFrame).toHaveBeenCalled()
  frame(0)
  run(176)
  const first = shownNumber()
  expect(first).toBeGreaterThan(0)
  run(176)
  const halfway = shownNumber()
  expect(halfway).toBeGreaterThan(first)
  expect(halfway).toBeGreaterThan(6_000)
  expect(halfway).toBeLessThan(12_000)
  run(336)
  expect(shownNumber()).toBeLessThan(12_000)
  run(16)
  expect(shown()).toBe('12,000')
  expect(pending.size).toBe(0)
  frame(700)
  expect(shown()).toBe('12,000')
})

it('AC-17108.4: 값이 바뀌면 직전 끝값에서 다시 세어 새 끝값에 멈춘다', () => {
  motion('no-preference')
  const { rerender } = render(<CountUp value={2_000} />)
  frame(0)
  run(704)
  expect(shown()).toBe('2,000')

  rerender(<CountUp value={7_000} />)
  expect(shown()).toBe('2,000')
  frame(0)
  run(352)
  expect(shownNumber()).toBeGreaterThan(2_000)
  expect(shownNumber()).toBeLessThan(7_000)
  run(352)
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
  run(352)
  expect(shown()).toMatch(/^\d+건$/)
  expect(shown()).not.toBe('0건')
  expect(shown()).not.toBe('800건')
  expectRead('800건')
  run(352)
  expect(shown()).toBe('800건')
  expectRead('800건')

  rerender(headline(1_600))
  expect(shown()).toBe('800건')
  expectRead('1600건')
})

// 움직임 끊김 줄이기 (motion-smooth REQ-17403, design.md §3): 늦은 프레임은 34ms만큼만 나아간다
const step34 = (end: number) => Math.round(end * (1 - (1 - 34 / 700) ** 2.2))

it('AC-17403.1: 화면이 바빠 프레임이 500ms 늦게 와도 그 프레임에는 34ms만큼만 나아가 숫자가 한 번에 뛰지 않는다', () => {
  motion('no-preference')
  render(<CountUp value={12_000} />)
  frame(0)
  run(160)
  const before = shownNumber()
  frame(500)
  const after = shownNumber()
  // 34ms 몫보다 더 뛰지 않는다(시계만 보면 500ms 몫 ≈ 끝값의 절반이 한 번에 뛴다)
  expect(after - before).toBeGreaterThan(0)
  expect(after - before).toBeLessThanOrEqual(step34(12_000))
  // 그 뒤 제때 오는 프레임으로 이어서 세어 정확한 끝값에서 멈춘다
  run(560)
  expect(shown()).toBe('12,000')
  expect(pending.size).toBe(0)
})

it('AC-17403.1: 세기 첫 프레임이 늦게(그리기 뒤 긴 일 600ms) 와도 처음이 건너뛰지 않는다', () => {
  motion('no-preference')
  render(<CountUp value={12_000} />)
  expect(shown()).toBe('0')
  frame(600)
  expect(shownNumber()).toBeGreaterThan(0)
  expect(shownNumber()).toBeLessThanOrEqual(step34(12_000))
})

it('AC-17403.1: 프레임이 늘 늦게(100ms마다) 오면 늦은 만큼 천천히 세되 한 프레임에 34ms 몫을 넘지 않고, 끝값에서 멈춘다', () => {
  motion('no-preference')
  render(<CountUp value={7_000} />)
  frame(0)
  let last = shownNumber()
  let frames = 0
  while (shown() !== '7,000' && frames < 40) {
    frame(100)
    frames++
    const now = shownNumber()
    expect(now - last).toBeLessThanOrEqual(step34(7_000))
    last = now
  }
  expect(shown()).toBe('7,000')
  // 700ms를 34ms씩: 21번째 프레임에 끝난다
  expect(frames).toBe(Math.ceil(700 / 34))
})

it('AC-17403.2: 세는 중 값이 바뀌면 바로 전 값에서 다시 세고, 움직임 줄이기면 곧바로 끝값이다(지금과 같다)', () => {
  motion('no-preference')
  const { rerender } = render(<CountUp value={4_000} />)
  frame(0)
  run(160)
  const mid = shownNumber()
  expect(mid).toBeGreaterThan(0)
  expect(mid).toBeLessThan(4_000)
  rerender(<CountUp value={9_000} />)
  expect(shownNumber()).toBe(mid)
  frame(0)
  run(704)
  expect(shown()).toBe('9,000')
  motion('reduce')
  rerender(<CountUp value={1_000} />)
  expect(shown()).toBe('1,000')
})
