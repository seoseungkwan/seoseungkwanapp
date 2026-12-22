// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { HiddenTabsProvider } from '@/components/shell/role'
import { DashboardSkeleton } from './DashboardSkeleton'

// 저장 숫자를 읽는 동안의 뼈대 (dashboard-ux REQ-2701 AC-2701.1, design.md §2, 시안 docs/mockups/dashboard-ux/index.html skeleton()).
// jsdom은 CSS를 계산하지 않는다 → 짜임(차례·aria-hidden)과 글자를 본다

afterEach(cleanup)

describe('AC-2701.1: 저장 숫자를 읽는 동안의 뼈대', () => {
  // ui-mockb(AC-17204.4): 실제 배치가 시안 B 차례(숫자 카드 → 두 칸[왼쪽 · 오른쪽] → AI 요약 → 나머지 그래프)라 뼈대도 같은 차례다
  it('AC-2701.1·AC-4404.1·AC-6302.4·AC-17204.4: 실제 배치와 같은 차례(머리 줄 · 숫자 칸 7 · 두 칸 · AI 요약 자리 · 그래프 자리)의 꾸밈은 모두 aria-hidden이고, 화면 읽기는 role=status 글 하나만 읽는다 — 숫자 글자·연결 전 화면·h1·단추·링크가 없다', () => {
    const { container } = render(<DashboardSkeleton />)
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('대시보드 숫자를 불러오고 있어요')
    expect(status.closest('[aria-hidden="true"]')).toBeNull()

    // 꾸밈 묶음 하나 안에 자리가 이 차례로 있다(두 칸 board 안에 왼쪽 main · 오른쪽 side)
    const parts = Array.from(container.querySelectorAll('[data-part]'))
    expect(parts.map((part) => part.getAttribute('data-part'))).toEqual(['header', 'numbers', 'board', 'main', 'side', 'ai', 'charts'])
    for (const part of parts) expect(part.closest('[aria-hidden="true"]'), part.getAttribute('data-part')!).not.toBeNull()
    // 숫자 칸은 물리치료까지 여섯(spec desk-feedback AC-6302.4) + 매출(dash-money AC-18704.1) — 시안 B 숫자 카드 격자 한 줄(ui-mockb AC-17204.2)
    expect(parts[1]!.children).toHaveLength(7)
    expect(parts[1]!.className.split(' ')).toEqual(expect.arrayContaining(['grid', 'grid-cols-[1.1fr_repeat(4,1fr)_1.3fr_1.45fr]']))

    // 보이는 글자는 status 글뿐이고 숫자가 없다(지어낸 숫자 없음)
    expect(container.textContent).toBe('대시보드 숫자를 불러오고 있어요')
    expect(container.textContent).not.toMatch(/\d/)
    expect(container.textContent).not.toContain('비트 PC를 연결하면')
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })
})

describe('AC-18704.1: 뼈대의 숫자 칸 수', () => {
  it('AC-18704.1: 통계 탭이 숨겨진 계정은 매출 자리 없이 예전 여섯 칸 · 예전 격자다 — 그려질 때 칸이 바뀌지 않게', () => {
    const { container } = render(
      <HiddenTabsProvider hidden={['/stats']}>
        <DashboardSkeleton />
      </HiddenTabsProvider>,
    )
    const numbers = container.querySelector('[data-part="numbers"]')!
    expect(numbers.children).toHaveLength(6)
    expect(numbers.className.split(' ')).toEqual(expect.arrayContaining(['grid-cols-[1.17fr_repeat(4,1fr)_1.25fr]']))
  })
})

describe('AC-17404.1: 뼈대가 번쩍이지 않는다', () => {
  it('AC-17404.1: 뼈대 겉 칸 하나에 data-skeleton이 있고(늦게 나타나기 — globals.css), 화면 읽기 글은 그 안에 그대로 있다', () => {
    const { container } = render(<DashboardSkeleton />)
    const root = container.firstElementChild as HTMLElement
    expect(root.hasAttribute('data-skeleton')).toBe(true)
    expect(container.querySelectorAll('[data-skeleton]')).toHaveLength(1)
    expect(root.contains(screen.getByRole('status'))).toBe(true)
  })
})
