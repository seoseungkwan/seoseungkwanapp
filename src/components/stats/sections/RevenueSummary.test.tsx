// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { revenueCells, type RevenueCell } from '@/components/stats/revenueView'
import { SUMMARY_JUMPS } from '@/components/stats/tabs/statsTabs'
import { nestedBoxes } from '@/testing/boxes'
import { RevenueSummary } from './RevenueSummary'

// 매출 요약 (bit-total REQ-6904 AC-6904.1·AC-6904.4, design.md 2절. 처음 만든 것은 first90 REQ-4408, 시안 docs/mockups/first90/redesign.html #s-sum-rev).
// 칸은 둘(총매출 · 건당 진료비)뿐이고 스위치·꼬리표·바꿀 때 강조가 없다.
// 칸 값은 revenueView(revenueCells)가 주는 모양을 손으로 만든 가짜(시안 숫자·글)다. 읽는 중·읽기 실패는 revenueCells가 주는 값 그대로다

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const cell = (over: Partial<RevenueCell> & Pick<RevenueCell, 'key' | 'label' | 'value'>): RevenueCell => ({ hint: null, unit: null, tone: 'ink', delta: null, notes: [], ...over })
const CELLS: RevenueCell[] = [
  cell({ key: 'total', label: '총매출', value: '1억 3,759만', unit: '원', delta: { dir: 'up', text: '558만 원 (+4.2%)', srText: '지난 30일보다 늘어남' }, notes: ['진료한 날 26일 · 하루 평균 529만 원'] }),
  cell({ key: 'perVisit', label: '건당 진료비', hint: '매출 ÷ 접수 2,408건', value: '57,139', unit: '원', delta: { dir: 'up', text: '+2.5%', srText: '' } }),
]

const draw = (cells: readonly RevenueCell[]) => render(<RevenueSummary cells={cells} />)
const card = () => screen.getByRole('heading', { level: 2, name: '매출 요약' }).closest('section')!
const head = () => screen.getByRole('heading', { level: 2, name: '매출 요약' }).parentElement!
const grid = () => card().querySelector('.grid')!
const cellsOf = () => [...grid().children] as HTMLElement[]
const classes = (el: Element) => el.className.split(' ').filter(Boolean)

describe('AC-6904.1 매출 요약 칸 둘', () => {
  it('AC-6904.1 제목 "매출 요약" · 옆 글 "총진료비 · 수납한 날 기준"인 큰 카드이고 칸은 총매출 · 건당 진료비 둘뿐이다', () => {
    draw(CELLS)
    expect(within(head()).getByText('총진료비 · 수납한 날 기준')).toBeTruthy()
    expect(classes(card())).toEqual(expect.arrayContaining(['rounded-st', 'shadow-st-card', 'bg-surface']))
    expect(cellsOf().map((el) => el.textContent)).toEqual([
      '총매출1억 3,759만원▲ 558만 원 (+4.2%) 지난 30일보다 늘어남진료한 날 26일 · 하루 평균 529만 원',
      '건당 진료비매출 ÷ 접수 2,408건57,139원▲ +2.5%',
    ])
  })

  it("AC-6904.1 스위치 '참고 금액 포함'과 그 아래 글, '참고 포함' 꼬리표, '확인 필요한 날' 칸이 없다", () => {
    draw(CELLS)
    expect(screen.queryByRole('switch')).toBeNull()
    expect(card().textContent).not.toMatch(/참고 금액|참고 포함|확인 필요/)
    expect(head().textContent).toBe('매출 요약총진료비 · 수납한 날 기준')
  })

  it('AC-6904.1 총매출은 가장 큰 글자(40px), 건당 진료비는 34px이다', () => {
    draw(CELLS)
    expect(classes(within(cellsOf()[0]!).getByText('1억 3,759만'))).toContain('text-st-40')
    expect(classes(within(cellsOf()[1]!).getByText('57,139'))).toContain('text-st-34')
  })

  it('AC-6904.2·AC-6904.3 총매출 증감은 초록·빨강, 건당 진료비 증감은 비율만이고 ink-2다', () => {
    draw(CELLS)
    expect(classes(within(cellsOf()[0]!).getByText('지난 30일보다 늘어남').parentElement!)).toContain('text-positive')
    expect(classes(within(cellsOf()[1]!).getByText('+2.5%', { exact: false }))).toContain('text-st-ink-2')
  })

  it('AC-6904.1 768px 이상은 한 줄에 총매출 : 건당 진료비 = 3 : 2(사이 세로 선), 768px 미만은 총매출 한 줄 아래 건당 진료비 한 줄(사이 가로 선)이다', () => {
    draw(CELLS)
    expect(classes(grid())).toEqual(expect.arrayContaining(['grid', 'grid-cols-5', 'max-md:grid-cols-1']))
    expect(classes(grid())).not.toContain('grid-cols-7')
    const [total, perVisit] = cellsOf()
    expect(classes(total!)).toEqual(expect.arrayContaining(['col-span-3', 'max-md:col-span-1', 'max-md:border-b', 'max-md:border-st-line']))
    expect(classes(perVisit!)).toEqual(expect.arrayContaining(['col-span-2', 'border-l', 'border-st-line', 'max-md:col-span-1', 'max-md:border-l-0']))
  })

  it.each<[string, 'reading' | 'read-failed', string]>([
    ['읽는 중', 'reading', '불러오는 중'],
    ['읽기 실패', 'read-failed', '자료 없음'],
  ])('AC-6904.4 매출을 %s이면 두 칸 모두 값 `–`이고 아래 글은 지금 글 그대로다', (_name, state, note) => {
    draw(revenueCells(state))
    expect(cellsOf().map((el) => el.textContent)).toEqual([`총매출–${note}`, `건당 진료비–${note}`])
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('AC-6904.1 칸 사이는 선뿐이고 상자 안 상자가 없다', () => {
    const { container } = draw(CELLS)
    expect(nestedBoxes(container)).toEqual([])
  })

  it('AC-6904.1 바꿀 때 강조(st-flash)·타이머가 없다', () => {
    vi.useFakeTimers()
    const { rerender } = draw(CELLS)
    rerender(<RevenueSummary cells={CELLS.map((c) => ({ ...c }))} />)
    expect(cellsOf().some((el) => classes(el).includes('st-flash'))).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })

  it('AC-6904.1 소스에 스위치·강조 셈이 없다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/stats/sections/RevenueSummary.tsx'), 'utf8')
    expect(source).not.toMatch(/RoughSwitch|RevenueMode|RoughInfo|st-flash|useState|useEffect|setTimeout/)
  })
})

// stats-tabs AC-9107.1·9107.2: onJump를 주면 칸 둘이 누르면 매출 탭으로 가는 단추다 — 총매출 → 카드 안 탭 '매출 추이', 건당 진료비 → '건당 진료비'
describe('AC-9107.1·AC-9107.2·AC-9107.4 매출 요약 칸 → 매출 탭', () => {
  const GO = '매출 탭에서 보기'
  const names = () => screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'))

  it('AC-9107.1 칸마다 칸 전체를 덮는 단추(이름 `{칸 이름} {값}{단위}, 매출 탭에서 보기`)와 `›`가 하나씩 있다', () => {
    render(<RevenueSummary cells={CELLS} onJump={vi.fn()} />)
    expect(names()).toEqual([`총매출 1억 3,759만원, ${GO}`, `건당 진료비 57,139원, ${GO}`])
    for (const el of cellsOf()) {
      expect(within(el).getAllByRole('button')).toHaveLength(1)
      expect(within(el).getByText('›')).toBeTruthy()
      expect(within(el).getByText(GO)).toBeTruthy()
    }
  })

  it('AC-9107.2·AC-9107.4 총매출 → onJump(SUMMARY_JUMPS.total = 매출 · 매출 추이), 건당 진료비 → onJump(SUMMARY_JUMPS.perVisit = 매출 · 건당 진료비)이고 예약·전환으로 가지 않는다', () => {
    const onJump = vi.fn()
    render(<RevenueSummary cells={CELLS} onJump={onJump} />)
    fireEvent.click(screen.getByRole('button', { name: `총매출 1억 3,759만원, ${GO}` }))
    expect(onJump).toHaveBeenLastCalledWith(SUMMARY_JUMPS.total)
    fireEvent.click(screen.getByRole('button', { name: `건당 진료비 57,139원, ${GO}` }))
    expect(onJump).toHaveBeenLastCalledWith(SUMMARY_JUMPS.perVisit)
    expect(onJump).toHaveBeenCalledTimes(2)
    expect(SUMMARY_JUMPS.total).toEqual({ tab: 'revenue', inner: '매출 추이' })
    expect(SUMMARY_JUMPS.perVisit).toEqual({ tab: 'revenue', inner: '건당 진료비' })
  })

  it.each<[string, 'reading' | 'read-failed']>([
    ['읽는 중', 'reading'],
    ['읽기 실패', 'read-failed'],
  ])('AC-9107.1 매출을 %s이면 값 자리는 `–`이고 단위를 붙이지 않는다', (_name, state) => {
    render(<RevenueSummary cells={revenueCells(state)} onJump={vi.fn()} />)
    expect(names()).toEqual([`총매출 –, ${GO}`, `건당 진료비 –, ${GO}`])
  })

  it('AC-9107.1 칸 비율 3 : 2는 그대로이고, 칸은 안쪽 여백이 있으며 사이 세로 선은 칸 틈에 그린다(시안 .scell)', () => {
    render(<RevenueSummary cells={CELLS} onJump={vi.fn()} />)
    expect(classes(grid())).toEqual(expect.arrayContaining(['grid', 'grid-cols-5', 'gap-x-2']))
    const [total, perVisit] = cellsOf()
    expect(classes(total!)).toEqual(expect.arrayContaining(['col-span-3', 'px-4', 'pt-2', 'pb-3', 'relative', 'hover:bg-st-canvas']))
    expect(classes(total!)).not.toContain('before:bg-st-line')
    expect(classes(perVisit!)).toEqual(expect.arrayContaining(['col-span-2', 'px-4', 'pt-2', 'pb-3', 'before:absolute', 'before:inset-y-2', 'before:-left-1.25', 'before:w-px', 'before:bg-st-line']))
    expect(classes(perVisit!)).not.toContain('border-l')
  })

  it('AC-9107.1 onJump를 주지 않으면 단추·`›`가 없다(지금 그대로)', () => {
    draw(CELLS)
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByText('›')).toBeNull()
  })
})
