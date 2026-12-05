// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { BoardCtx, Viz as VizModel } from '@/types/statsBoard'
import { Viz } from './Viz'

// 문장 그림(stats-board REQ-10035, design.md §20): 줄마다 앞 점(좋음 · 나쁨 · 없음 색) + 글, 아래 작은 글.
// S 크기는 첫 줄 글만, 줄이 없으면 그리지 않는다

afterEach(cleanup)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const SENT: Extract<VizModel, { kind: 'sentences' }> = {
  kind: 'sentences',
  rows: [
    { text: '내원이 2,086건에서 1,828건으로 258건 줄었어요.', tone: 'bad', sub: null },
    { text: '한 번에 낸 돈은 평균 137,296원에서 145,913원으로 올랐어요.', tone: 'good', sub: '비싼 치료를 받은 내원이 많아져서 +1,105만 원이에요.' },
    { text: '모두 합쳐 1,967만 원 줄었어요.', tone: null, sub: null },
  ],
}

const draw = (viz: VizModel, size: 'S' | 'M' | 'L' = 'M') =>
  render(<Viz viz={viz} size={size} ctx={ALL} mode="stats" readOnly={false} />)

describe('AC-10035.1: 문장 그림', () => {
  it('AC-10035.1: 줄 글과 작은 글을 차례로 그린다', () => {
    draw(SENT)
    const rows = screen.getAllByTestId('sentence-row')
    expect(rows.map((row) => row.querySelector('[data-part="text"]')?.textContent)).toEqual(SENT.rows.map((row) => row.text))
    expect(screen.getByText('비싼 치료를 받은 내원이 많아져서 +1,105만 원이에요.').className).toMatch(/text-caption/)
    expect(screen.getByText('비싼 치료를 받은 내원이 많아져서 +1,105만 원이에요.').className).toMatch(/text-st-muted/)
    expect(rows[0]!.querySelector('[data-part="text"]')!.className).toMatch(/text-small/)
    expect(rows[0]!.querySelector('[data-part="text"]')!.className).toMatch(/text-st-ink-2/)
  })

  it('AC-10035.1: 앞 점 색은 good = positive · bad = negative · null = muted', () => {
    draw(SENT)
    const dots = screen.getAllByTestId('sentence-row').map((row) => row.querySelector('[data-part="dot"]')!.className)
    expect(dots[0]).toMatch(/bg-negative/)
    expect(dots[1]).toMatch(/bg-positive/)
    expect(dots[2]).toMatch(/bg-st-muted/)
    for (const row of screen.getAllByTestId('sentence-row')) expect(row.querySelector('[data-part="dot"]')!.getAttribute('aria-hidden')).toBe('true')
  })

  it('AC-10035.1: S 크기는 첫 줄 글만(작은 글 없음)', () => {
    draw(SENT, 'S')
    const rows = screen.getAllByTestId('sentence-row')
    expect(rows).toHaveLength(1)
    expect(rows[0]!.textContent).toBe(SENT.rows[0]!.text)
    expect(screen.queryByText('비싼 치료를 받은 내원이 많아져서 +1,105만 원이에요.')).toBeNull()
  })

  it('AC-10035.1: 줄이 없으면 그리지 않는다', () => {
    const { container } = draw({ kind: 'sentences', rows: [] })
    expect(container.innerHTML).toBe('')
  })

  it('AC-10035.1: 받은 HTML · 미리 보기도 같은 부품이다', () => {
    render(<Viz viz={SENT} size="L" ctx={ALL} mode="report" readOnly />)
    expect(screen.getAllByTestId('sentence-row')).toHaveLength(3)
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/)
  })
})
