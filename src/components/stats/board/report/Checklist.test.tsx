// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BOARD_ITEMS, BOARD_TEMPLATES } from '@/components/stats/board/registry'
import type { ItemId } from '@/types/statsBoard'
import { Checklist } from './Checklist'

// 보고 탭 왼쪽 체크 목록(spec stats-board AC-10021.2, 시안 docs/mockups/stats-board/index.html?s=report, TASK-9).
// props만 받는다(고른 것은 부모 상태). 글자는 notes.md '보고 탭' 그대로다(탭 · 묶음 · 카드 이름은 design.md §19 쉬운 말, 치료사 61~67은 뺌 → 88개, new-stay 102 더함 → 89개)

afterEach(cleanup)

const MONTHLY = BOARD_TEMPLATES.find((tpl) => tpl.id === 'monthly')!.items
const ALL = BOARD_ITEMS.map((item) => item.id)
const N = BOARD_ITEMS.length

function draw(picked: readonly ItemId[] = MONTHLY) {
  const onPick = vi.fn()
  render(<Checklist picked={picked} onPick={onPick} />)
  return { onPick }
}

/** 고른 것을 진짜로 바꾸는 부모(고르기 → 다시 그림) */
function Live({ start }: { start: readonly ItemId[] }) {
  const [picked, setPicked] = useState<readonly ItemId[]>(start)
  return (
    <Checklist
      picked={picked}
      onPick={(ids, on) => setPicked((now) => (on ? [...new Set([...now, ...ids])] : now.filter((id) => !ids.includes(id))))}
    />
  )
}

const tabHead = (name: RegExp) => screen.getByRole('button', { name })
const tabBox = (name: string) => screen.getByRole('region', { name })
const search = () => screen.getByRole('searchbox', { name: '항목 찾기' }) as HTMLInputElement
const box = (name: string, within0: HTMLElement = document.body) => within(within0).getByRole('checkbox', { name }) as HTMLInputElement

describe('AC-10021.2 Checklist: 위 칸', () => {
  it('AC-10021.2 · AC-10032.1 · AC-10907.1: 항목 찾기 칸 · {n} / 89 고름 · [모두] [모두 빼기] · 비트 꼬리표 설명이 있다', () => {
    draw()
    expect(search().placeholder).toBe('항목 찾기 (예: 재방문)')
    expect(N).toBe(89)
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '15 / 89 고름')).toBeTruthy()
    expect(screen.getByRole('button', { name: '모두' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '모두 빼기' })).toBeTruthy()
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === '비트 비트 PC에서 연 날 저장본에만 있는 항목')).toBeTruthy()
  })

  it('AC-10021.2 · AC-10032.1 · AC-10907.1: [모두]는 89개 모두, [모두 빼기]는 89개 모두 빼기로 부른다', () => {
    const { onPick } = draw()
    expect(ALL).toHaveLength(89)
    fireEvent.click(screen.getByRole('button', { name: '모두' }))
    expect(onPick).toHaveBeenLastCalledWith(ALL, true)
    fireEvent.click(screen.getByRole('button', { name: '모두 빼기' }))
    expect(onPick).toHaveBeenLastCalledWith(ALL, false)
  })
})

describe('AC-10021.2 Checklist: 탭 · 묶음 · 항목', () => {
  it('AC-10021.2 · AC-10032.1 · AC-10034.4 · AC-10907.1: 탭마다 {탭} {고른 수} / {전체} 머리가 통계 탭 차례로 있고 처음엔 모두 펼쳐져 있다(운영·예약 12)', () => {
    draw()
    const heads = screen.getAllByRole('button', { name: / \d+ \/ \d+$/ })
    expect(heads.map((head) => head.textContent)).toEqual([
      '요약 2 / 8',
      '매출 6 / 16',
      '환자 2 / 15',
      '재방문·끊김 3 / 14',
      '진료·처방 0 / 9',
      '원장님 1 / 15',
      '운영·예약 1 / 12',
    ])
    expect(heads.every((head) => head.getAttribute('aria-expanded') === 'true')).toBe(true)
  })

  it('AC-10021.2: 탭 머리를 누르면 그 탭만 접고 다시 누르면 편다', () => {
    draw()
    expect(within(tabBox('매출')).getAllByRole('checkbox')).toHaveLength(16 + 4) // 항목 16 + 묶음 4
    fireEvent.click(tabHead(/^매출 /))
    expect(tabHead(/^매출 /).getAttribute('aria-expanded')).toBe('false')
    expect(within(tabBox('매출')).queryAllByRole('checkbox')).toHaveLength(0)
    expect(within(tabBox('환자')).getAllByRole('checkbox').length).toBeGreaterThan(0)
    fireEvent.click(tabHead(/^매출 /))
    expect(within(tabBox('매출')).getAllByRole('checkbox')).toHaveLength(20)
  })

  it('AC-10021.2: 항목 칸은 고른 것이 체크되고, 누르면 그 항목 하나로 부른다', () => {
    const { onPick } = draw()
    expect(box('총매출·하루 평균').checked).toBe(true)
    expect(box('진료 1시간당 매출').checked).toBe(false)
    fireEvent.click(box('진료 1시간당 매출'))
    expect(onPick).toHaveBeenLastCalledWith(['c15'], true)
    fireEvent.click(box('총매출·하루 평균'))
    expect(onPick).toHaveBeenLastCalledWith(['c1'], false)
  })

  it('AC-10021.2: 비트 항목에만 초록 비트 꼬리표가 붙는다', () => {
    draw()
    const bitRow = box('한 번에 낸 진료비별 내원').closest('label')!
    const plainRow = box('총매출·하루 평균').closest('label')!
    expect(within(bitRow).getByText('비트').getAttribute('title')).toBe('비트 PC에서 연 날 저장본에만 있어요')
    expect(within(bitRow).getByText('비트').className).toContain('text-st-f90')
    expect(within(plainRow).queryByText('비트')).toBeNull()
    // 모든 비트 항목 수만큼 꼬리표(설명 줄의 꼬리표 하나 더)
    expect(screen.getAllByText('비트')).toHaveLength(BOARD_ITEMS.filter((item) => item.bit).length + 1)
  })

  it('AC-10907.1: 운영·예약 › 언제 붐비나에 환자가 머문 시간이 시간대별 접수 바로 다음에 있고 비트 꼬리표가 없다', () => {
    draw([])
    const ops = tabBox('운영·예약')
    const names = within(ops)
      .getAllByRole('checkbox')
      .map((el) => el.getAttribute('aria-label') ?? el.closest('label')?.textContent ?? '')
    const at = names.findIndex((name) => name.includes('시간대별 접수'))
    expect(at).toBeGreaterThanOrEqual(0)
    expect(names[at + 1]).toContain('환자가 머문 시간')
    const row = box('환자가 머문 시간', ops).closest('label')!
    expect(within(row).queryByText('비트')).toBeNull()
    expect(within(ops).getAllByRole('checkbox').filter((el) => !(el.getAttribute('aria-label') ?? '').endsWith('모두 고르기'))).toHaveLength(12)
  })

  it('AC-10021.2 · AC-10034.1: 묶음 칸은 모두 고르면 체크, 일부면 반쯤 표시, 없으면 빈 칸이다', () => {
    draw()
    const revenue = tabBox('매출')
    expect(box('매출 나눠 보기 모두 고르기', revenue).checked).toBe(false) // c3 · c4 고름, c9 · c14 안 고름
    expect(box('매출 나눠 보기 모두 고르기', revenue).indeterminate).toBe(true)
    expect(box('비용·받은 돈 모두 고르기', revenue).checked).toBe(false)
    expect(box('비용·받은 돈 모두 고르기', revenue).indeterminate).toBe(false)
    expect(box('왜 달라졌나·언제 많나 모두 고르기', revenue).indeterminate).toBe(true)
    cleanup()
    draw(['c3', 'c4', 'c9', 'c14'])
    expect(box('매출 나눠 보기 모두 고르기', tabBox('매출')).checked).toBe(true)
    expect(box('매출 나눠 보기 모두 고르기', tabBox('매출')).indeterminate).toBe(false)
  })

  it('AC-10021.2: 묶음 칸을 누르면 그 묶음 항목 모두를 넣고(일부면 넣기), 모두 골랐으면 모두 뺀다', () => {
    const { onPick } = draw()
    fireEvent.click(box('매출 나눠 보기 모두 고르기', tabBox('매출')))
    expect(onPick).toHaveBeenLastCalledWith(['c3', 'c4', 'c9', 'c14'], true)
    cleanup()
    const again = draw(['c3', 'c4', 'c9', 'c14'])
    fireEvent.click(box('매출 나눠 보기 모두 고르기', tabBox('매출')))
    expect(again.onPick).toHaveBeenLastCalledWith(['c3', 'c4', 'c9', 'c14'], false)
  })

  it('AC-10021.2 · AC-10032.1: 고르면 수 · 머리 · 묶음 표시가 바로 바뀐다', () => {
    render(<Live start={[]} />)
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '0 / 89 고름')).toBeTruthy()
    fireEvent.click(box('많이 한 치료 모두 고르기', tabBox('진료·처방')))
    // 진료·처방 많이 한 치료 = 어떤 치료가 늘었나요? · 치료 건수 · 진찰·약만 받고 간 비율
    expect(tabHead(/^진료·처방 /).textContent).toBe('진료·처방 3 / 9')
    expect(screen.getByText((_, el) => el?.tagName === 'SPAN' && el.textContent === '3 / 89 고름')).toBeTruthy()
    expect(box('많이 한 치료 모두 고르기', tabBox('진료·처방')).checked).toBe(true)
  })
})

describe('AC-10021.2 Checklist: 항목 찾기', () => {
  it('AC-10021.2: 찾는 글이 이름이나 탭 이름에 든 항목만 남고, 맞는 탭은 접혀 있어도 펼쳐 보이며 수는 남은 항목으로 센다', () => {
    draw()
    fireEvent.click(tabHead(/^원장님 /))
    fireEvent.change(search(), { target: { value: '재방문' } })
    expect(search().value).toBe('재방문')
    expect(screen.queryByRole('region', { name: '요약' })).toBeNull()
    expect(tabHead(/^원장님 /).getAttribute('aria-expanded')).toBe('true')
    expect(box('원장님별 신환 재방문')).toBeTruthy()
    expect(tabHead(/^재방문·끊김 /).textContent).toBe('재방문·끊김 3 / 14')
    expect(screen.queryByRole('checkbox', { name: '총매출·하루 평균' })).toBeNull()
  })

  it('AC-10021.2: 찾는 중 묶음 칸은 남은 항목만 넣고 뺀다', () => {
    const { onPick } = draw([])
    fireEvent.change(search(), { target: { value: '1시간당' } })
    fireEvent.click(box('한눈에 모두 고르기', tabBox('매출')))
    expect(onPick).toHaveBeenLastCalledWith(['c15'], true)
  })

  it('AC-10021.2: 맞는 항목이 없으면 찾는 항목이 없어요다', () => {
    draw()
    fireEvent.change(search(), { target: { value: '없는 카드 이름' } })
    expect(screen.getByText('찾는 항목이 없어요')).toBeTruthy()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })
})
