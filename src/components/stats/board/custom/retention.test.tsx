// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { BoardCtx, TableModel } from '@/types/statsBoard'
import { CUSTOM } from './retention'

// 재방문·이탈 탭 특수 부품(stats-board design.md §1 Viz 'custom'): 36 환자 흐름표의 위아래 막대(c36:flow).
// 위로 계속 다니는 · 돌아온 · 새로 온, 아래로 끊긴. 집계 중인 마지막 달은 흐리게 + 빗금이다

const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const FALLBACK: TableModel = { head: ['달'], rows: [], lefts: [0] }
const DATA = {
  labels: ['10월', '11월', '12월'],
  stay: [10, 12, 3],
  back: [2, 3, 1],
  fresh: [5, 4, 1],
  lost: [1, 2, 0],
  partialLast: true,
}

afterEach(cleanup)

describe('AC-10013.3 36 환자 흐름표 특수 부품', () => {
  it('AC-10013.3: 열쇠는 c36:flow 하나이고 탭 항목 id로 시작한다', () => {
    expect(Object.keys(CUSTOM)).toEqual(['c36:flow'])
  })

  it('AC-10013.3: 달마다 막대 묶음 하나, 이름표 넷, 숫자는 막대 제목에 있다', () => {
    const Part = CUSTOM['c36:flow']!
    const { container } = render(<Part data={DATA} fallback={FALLBACK} ctx={CTX} mode="stats" readOnly={false} />)
    expect(container.querySelectorAll('[data-month]')).toHaveLength(3)
    for (const name of ['계속 다니는', '돌아온', '새로 온', '끊긴']) expect(screen.getByText(name)).toBeTruthy()
    expect(container.querySelector('[data-month="11월"] title')?.textContent).toBe('11월: 새로 온 4명 · 돌아온 3명 · 계속 다니는 12명 · 끊긴 2명')
    // 집계 중 마지막 달만 흐리게
    expect(container.querySelector('[data-month="12월"]')?.getAttribute('data-partial')).toBe('true')
    expect(container.querySelector('[data-month="11월"]')?.getAttribute('data-partial')).toBeNull()
    expect(container.innerHTML).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('AC-10004.7: 모양이 틀린 자료나 빈 달이면 fallback 표 글로 그리고 NaN이 없다', () => {
    const Part = CUSTOM['c36:flow']!
    const { container } = render(
      <Part data={{ nope: 1 }} fallback={{ head: ['달', '끊긴'], rows: [['10월', 1]], lefts: [0] }} ctx={CTX} mode="report" readOnly />,
    )
    expect(container.textContent).toContain('10월')
    const zero = render(<Part data={{ ...DATA, stay: [0, 0, 0], back: [0, 0, 0], fresh: [0, 0, 0], lost: [0, 0, 0] }} fallback={FALLBACK} ctx={CTX} mode="stats" readOnly={false} />)
    expect(zero.container.innerHTML).not.toMatch(/NaN|undefined|Infinity/)
  })
})
