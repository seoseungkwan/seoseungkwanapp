// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { BoardCtx, ItemSize, Viz as VizModel } from '@/types/statsBoard'
import { Viz } from './Viz'

// 좁은 카드 가로 막대 두 줄(stats-board TASK-54, REQ-10046, design.md §30, 시안 board-group-edit ?s=bars).
// jsdom은 컨테이너 쿼리를 계산하지 않으므로 class로 본다: 그림 뿌리 @container,
// 줄은 좁을 때 두 칸(이름 | 값) · 넓을 때(@2xs = 18rem = 288px) 세 칸(104px | 막대 | 값),
// 막대 칸은 좁을 때 아랫줄 전체 폭(col-span-2) · 넓을 때 가운데 칸으로 돌아감. 화면 읽기 차례는 이름 → 값 → 막대.

afterEach(cleanup)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const SIZES: ItemSize[] = ['S', 'M', 'L']
const DOCS: VizModel = {
  kind: 'hbars',
  rows: [
    { label: '김하늘', value: 28, text: '28.0%', max: 100 },
    { label: '이바다', value: 71.7, text: '71.7%', max: 100 },
  ],
}
const TOP: VizModel = { kind: 'hbars', rows: [{ label: '물리치료만', value: 34.4, text: '34.4%' }, { label: '주사', value: 17.2, text: '17.2%' }] }

const cls = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const rowsOf = (container: HTMLElement) => [...container.firstElementChild!.children]
const barOf = (row: Element) => row.querySelector('.gw')!.parentElement!

describe('AC-10046.1: 가로 막대는 그림 자리 폭으로 한 줄 · 두 줄을 고른다', () => {
  it('AC-10046.1: 그림 뿌리가 컨테이너(@container)이고 줄 사이는 8px(gap-2)다', () => {
    for (const size of SIZES) {
      const { container } = render(<Viz viz={DOCS} size={size} ctx={ALL} mode="stats" readOnly={false} />)
      const root = container.firstElementChild!
      expect(cls(root), size).toEqual(expect.arrayContaining(['@container', 'grid', 'gap-2']))
      expect(rowsOf(container), size).toHaveLength(2)
      cleanup()
    }
  })

  it('AC-10046.1: 줄은 좁을 때 두 칸(이름 | 값, 사이 8px · 줄 사이 4px), 넓을 때 세 칸(104px | 막대 | 값, 사이 12px · 줄 사이 0)', () => {
    const { container } = render(<Viz viz={DOCS} size="S" ctx={ALL} mode="stats" readOnly={false} />)
    for (const row of rowsOf(container)) {
      expect(cls(row)).toEqual(
        expect.arrayContaining([
          'grid',
          'items-center',
          'text-small',
          'grid-cols-[minmax(0,1fr)_auto]',
          'gap-x-2',
          'gap-y-1',
          '@2xs:grid-cols-[104px_minmax(0,1fr)_auto]',
          '@2xs:gap-x-3',
          '@2xs:gap-y-0',
        ]),
      )
      // 옛 한 줄 class(좁아도 세 칸)는 없다
      expect(cls(row)).not.toContain('grid-cols-[104px_minmax(0,1fr)_auto]')
      expect(cls(row)).not.toContain('gap-3')
    }
  })

  it('AC-10046.1: 화면 읽기 차례는 이름 → 값 → 막대이고, 넓을 때 값은 맨 뒤 칸(@2xs:order-last)이라 이름 | 막대 | 값으로 보인다', () => {
    const { container } = render(<Viz viz={DOCS} size="S" ctx={ALL} mode="stats" readOnly={false} />)
    const [row] = rowsOf(container)
    const [label, value, bar] = [...row!.children]
    expect(label!.textContent).toBe('김하늘')
    expect(value!.textContent).toBe('28.0%')
    expect(bar!.querySelector('.gw')).not.toBeNull()
    expect(cls(value!)).toEqual(expect.arrayContaining(['@2xs:order-last', 'text-right', 'font-semibold', 'whitespace-nowrap', 'text-st-ink']))
    // 값 칸 최소 64px는 넓을 때만
    expect(cls(value!)).toContain('@2xs:min-w-16')
    expect(cls(value!)).not.toContain('min-w-16')
    // 이름 칸은 그대로(줄바꿈 됨)
    expect(cls(label!)).toEqual(expect.arrayContaining(['min-w-0', 'break-keep', 'text-st-ink-2']))
  })

  it('AC-10046.1: 막대 칸은 좁을 때 아랫줄 전체 폭(col-span-2) · 넓을 때 가운데 한 칸(@2xs:col-span-1), 높이 12px · 바탕 색 그대로', () => {
    const { container } = render(<Viz viz={DOCS} size="S" ctx={ALL} mode="stats" readOnly={false} />)
    for (const row of rowsOf(container)) {
      const bar = barOf(row)
      expect(bar.parentElement).toBe(row)
      expect(cls(bar)).toEqual(expect.arrayContaining(['col-span-2', '@2xs:col-span-1', 'h-3', 'overflow-clip', 'bg-st-h0']))
      expect(cls(row.querySelector('.gw'))).toEqual(expect.arrayContaining(['gw', 'block', 'h-full', 'bg-accent']))
    }
  })

  it('AC-10046.1: 막대 길이 · 값 글 · 줄 title · 차례 움직임(--i)은 바뀌지 않는다', () => {
    const { container } = render(<Viz viz={TOP} size="S" ctx={ALL} mode="stats" readOnly={false} />)
    const rows = rowsOf(container)
    expect(rows.map((row) => row.getAttribute('title'))).toEqual(['물리치료만 · 34.4%', '주사 · 17.2%'])
    const fills = [...container.querySelectorAll<HTMLElement>('.gw')]
    expect(fills.map((el) => el.style.width)).toEqual(['100%', '50%'])
    expect(fills.map((el) => el.style.getPropertyValue('--i'))).toEqual(['0', '1'])
    expect(container.textContent).toBe('물리치료만34.4%주사17.2%')
    cleanup()
    const docs = render(<Viz viz={DOCS} size="S" ctx={ALL} mode="stats" readOnly={false} />)
    expect([...docs.container.querySelectorAll<HTMLElement>('.gw')].map((el) => el.style.width)).toEqual(['28%', '71.7%'])
  })
})

describe('AC-10046.2: 통계 탭 · 보고 미리 보기 · 받은 HTML이 같은 부품 · 같은 규칙', () => {
  it('AC-10046.2: 보고(report) 모드에서도 같은 컨테이너 · 두 칸/세 칸 · 막대 칸 class다', () => {
    for (const mode of ['stats', 'report'] as const) {
      const { container } = render(<Viz viz={DOCS} size="M" ctx={ALL} mode={mode} readOnly={mode === 'report'} />)
      expect(cls(container.firstElementChild), mode).toContain('@container')
      for (const row of rowsOf(container)) {
        expect(cls(row), mode).toEqual(expect.arrayContaining(['grid-cols-[minmax(0,1fr)_auto]', '@2xs:grid-cols-[104px_minmax(0,1fr)_auto]']))
        expect(cls(barOf(row)), mode).toEqual(expect.arrayContaining(['col-span-2', '@2xs:col-span-1']))
      }
      cleanup()
    }
  })
})
