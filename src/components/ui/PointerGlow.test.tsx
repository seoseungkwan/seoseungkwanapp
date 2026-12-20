// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PointerGlow } from './PointerGlow'

// 마우스 빛 위치 (ui-mockb REQ-17201 AC-17201.6, design.md §4 'PointerGlow.tsx', 시안 .tracking).
// 문서에 pointermove 하나를 걸고, 마우스 아래 [data-track] 요소에 --mx · --my(px)를 rAF로 한 번에 적는다. 떠나면 지운다
let frames: FrameRequestCallback[] = []
beforeEach(() => {
  frames = []
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    frames.push(callback)
    return frames.length
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const runFrames = () => {
  const now = frames
  frames = []
  for (const callback of now) callback(0)
}
const move = (target: Element, clientX: number, clientY: number) => target.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX, clientY }))

function setup() {
  const view = render(
    <div>
      <PointerGlow />
      <section data-track="" data-testid="card">
        <span data-testid="inside">안</span>
      </section>
      <p data-testid="outside">밖</p>
    </div>,
  )
  const card = view.getByTestId('card')
  vi.spyOn(card, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 50, width: 200, height: 120, right: 300, bottom: 170, x: 100, y: 50, toJSON: () => ({}) })
  return { ...view, card }
}

describe('AC-17201.6: PointerGlow — [data-track] 위에서 --mx · --my를 적고 떠나면 지운다', () => {
  it('AC-17201.6: 안쪽 요소 위를 움직이면 가장 가까운 [data-track]에 요소 기준 px 자리를 적는다', () => {
    const { card, getByTestId } = setup()
    move(getByTestId('inside'), 130, 90)
    runFrames()
    expect(card.style.getPropertyValue('--mx')).toBe('30px')
    expect(card.style.getPropertyValue('--my')).toBe('40px')
  })

  it('AC-17201.6: 한 그림 사이 여러 번 움직이면 rAF 한 번으로 마지막 자리만 적는다', () => {
    const { card, getByTestId } = setup()
    const inside = getByTestId('inside')
    move(inside, 110, 60)
    move(inside, 150, 70)
    move(inside, 160, 80)
    expect(frames).toHaveLength(1)
    expect(card.style.getPropertyValue('--mx')).toBe('')
    runFrames()
    expect(card.style.getPropertyValue('--mx')).toBe('60px')
    expect(card.style.getPropertyValue('--my')).toBe('30px')
  })

  it('AC-17201.6: [data-track] 밖으로 나가면 그 요소의 --mx · --my를 지운다', () => {
    const { card, getByTestId } = setup()
    move(getByTestId('inside'), 130, 90)
    runFrames()
    move(getByTestId('outside'), 5, 5)
    runFrames()
    expect(card.style.getPropertyValue('--mx')).toBe('')
    expect(card.style.getPropertyValue('--my')).toBe('')
  })

  it('AC-17201.6: 사라지면 듣기를 떼고 적은 값을 지운다', () => {
    const { card, getByTestId, unmount } = setup()
    move(getByTestId('inside'), 130, 90)
    runFrames()
    const inside = getByTestId('inside')
    unmount()
    expect(card.style.getPropertyValue('--mx')).toBe('')
    document.body.appendChild(card)
    move(inside, 140, 95)
    runFrames()
    expect(card.style.getPropertyValue('--mx')).toBe('')
    card.remove()
  })

  it('AC-17201.6: 아무것도 그리지 않고(빈 조각), 소스는 저장소 · 네트워크 · console을 쓰지 않는다', () => {
    const { container } = render(<PointerGlow />)
    expect(container.innerHTML).toBe('')
    const source = readFileSync(join(process.cwd(), 'src/components/ui/PointerGlow.tsx'), 'utf8')
    expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(|XMLHttpRequest|WebSocket|sendBeacon|console\./)
    expect(source.match(/addEventListener\('pointermove'/g)).toHaveLength(1)
  })
})
