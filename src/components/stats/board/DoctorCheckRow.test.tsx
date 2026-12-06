// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DoctorCheckRow } from './DoctorCheckRow'

// 원장님 체크 줄(spec stats-board REQ-10044, design.md §28, 시안 docs/mockups/board-doctor-check .dcbar · .dcnote).
// 이름표 '원장님' + 이름마다 진짜 체크 상자와 이름(처음 모두 체크). 하나만 남으면 그 상자는 막힘(disabled).
// 뺀 이름이 있으면 마지막 이름 뒤 꼬리표 '{뺀 이름들} 빼고 보기', 줄 아래 작은 글과 오른쪽 '이 브라우저에 기억해요'

const NAMES = ['원장 A', '원장 B', '원장 C']
const NOTE = '체크를 푼 원장님은 원장님별 표·그래프에서 빠져요. 병원 전체 숫자는 그대로예요.'

afterEach(cleanup)

function draw(names: readonly string[], skip: readonly string[] = []) {
  const onToggle = vi.fn()
  const view = render(<DoctorCheckRow names={names} skip={skip} onToggle={onToggle} />)
  return { onToggle, view }
}
const boxes = () => screen.getAllByRole('checkbox') as HTMLInputElement[]

describe('AC-10044.1 원장님 체크 줄', () => {
  it("AC-10044.1: 이름이 둘 이상이면 이름표 '원장님' + 이름마다 체크 상자와 이름(이름 목록 차례, 처음 모두 체크)이다", () => {
    draw(NAMES)
    const row = screen.getByRole('group', { name: '원장님 체크' })
    expect(row.firstElementChild?.textContent).toBe('원장님')
    expect(boxes().map((box) => box.checked)).toEqual([true, true, true])
    expect(NAMES.map((name) => (screen.getByRole('checkbox', { name }) as HTMLInputElement).type)).toEqual(['checkbox', 'checkbox', 'checkbox'])
    expect(within(row).getAllByRole('checkbox')).toHaveLength(3)
    expect(boxes().every((box) => !box.disabled)).toBe(true)
    expect(screen.queryByText(/빼고 보기/)).toBeNull()
  })

  it('AC-10044.1: 이름이 하나 이하면 줄이 없다', () => {
    const one = draw(['원장 A'])
    expect(one.view.container.innerHTML).toBe('')
    cleanup()
    const none = draw([])
    expect(none.view.container.innerHTML).toBe('')
  })
})

describe('AC-10044.2 누르기 · 꼬리표 · 작은 글', () => {
  it('AC-10044.2: 상자를 누르면 그 이름으로 onToggle을 부른다(체크 · 풀기 모두)', () => {
    const { onToggle } = draw(NAMES, ['원장 C'])
    fireEvent.click(screen.getByRole('checkbox', { name: '원장 B' }))
    expect(onToggle).toHaveBeenLastCalledWith('원장 B')
    fireEvent.click(screen.getByRole('checkbox', { name: '원장 C' }))
    expect(onToggle).toHaveBeenLastCalledWith('원장 C')
    expect(onToggle).toHaveBeenCalledTimes(2)
  })

  it("AC-10044.2: 뺀 이름은 체크가 풀려 있고 마지막 이름 뒤에 꼬리표 '{뺀 이름} 빼고 보기'가 있다", () => {
    draw(NAMES, ['원장 C'])
    expect(boxes().map((box) => box.checked)).toEqual([true, true, false])
    const tag = screen.getByText('원장 C 빼고 보기')
    const last = screen.getByRole('checkbox', { name: '원장 C' }).closest('label')!
    expect(last.compareDocumentPosition(tag) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(tag.closest('[role="group"]')).toBe(screen.getByRole('group', { name: '원장님 체크' }))
  })

  it("AC-10044.2: 두 분 이상 빼면 이름 목록 차례로 ' · '로 잇고, 체크가 하나만 남으면 그 상자는 누를 수 없다(disabled)", () => {
    draw(NAMES, ['원장 C', '원장 A'])
    expect(screen.getByText('원장 A · 원장 C 빼고 보기')).toBeTruthy()
    const only = screen.getByRole('checkbox', { name: '원장 B' }) as HTMLInputElement
    expect(only.checked).toBe(true)
    expect(only.disabled).toBe(true)
    expect((screen.getByRole('checkbox', { name: '원장 A' }) as HTMLInputElement).disabled).toBe(false)
  })

  it("AC-10044.2: 줄 아래 작은 글과 그 줄 오른쪽 '이 브라우저에 기억해요'가 있다", () => {
    draw(NAMES)
    const note = screen.getByText(NOTE)
    const mem = screen.getByText('이 브라우저에 기억해요')
    expect(note.parentElement).toBe(mem.closest('p'))
    expect(note.compareDocumentPosition(mem) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const row = screen.getByRole('group', { name: '원장님 체크' })
    expect(row.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(row.contains(note)).toBe(false)
  })
})
