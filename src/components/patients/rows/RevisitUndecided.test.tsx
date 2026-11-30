// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RevisitUndecided } from '@/types/patients'
import { RevisitUndecidedRows } from './RevisitUndecided'

// 리비짓 칸의 '날짜 미정' 목록(spec patients-excel AC-9605.7, 시안 revisitPanel .undr). 환자 줄 울타리 안이다:
// 줄은 props로만 받고 [넣기]는 콜백으로만 올린다. 이름·전화는 모두 지어낸 값이다
afterEach(cleanup)

const OH: RevisitUndecided = { key: 'f|9|920|', name: '오지환', phone: '010-0000-1201', chart: '920', lastVisit: '2026-12-01', note: '좋아지지 않으면 다시 오세요' }
const SEO: RevisitUndecided = { key: 'f|10|2650|', name: '서다인', phone: '', chart: '2650', lastVisit: '2026-11-30', note: '경과 보고 재진' }

function draw(rows: RevisitUndecided[] = [OH, SEO]) {
  const onInsert = vi.fn()
  const view = render(<RevisitUndecidedRows rows={rows} onInsert={onInsert} />)
  return { ...view, onInsert, table: within(screen.getByRole('table')) }
}

describe('RevisitUndecidedRows (AC-9605.7)', () => {
  it('AC-9605.7: 제목 `날짜 미정 N명`과 설명 글이 있다', () => {
    draw()
    expect(screen.getByText('날짜 미정 2명')).toBeTruthy()
    expect(screen.getByText('다시 오라고 적었지만 날짜가 없는 분이에요. 전화로 날짜를 잡았으면 날짜를 고르고 [넣기]를 누르세요.')).toBeTruthy()
  })

  it('AC-9605.7: 칸은 이름 | 전화 | 마지막 진료 | 원장님이 쓴 말 | 날짜 | (넣기, 화면 읽기 글만)이다', () => {
    const t = draw()
    expect(t.table.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['이름', '전화', '마지막 진료', '원장님이 쓴 말', '날짜', '넣기'])
    const cells = [...t.table.getAllByRole('row')[1]!.querySelectorAll('td')].slice(0, 4).map((td) => td.textContent)
    expect(cells).toEqual(['오지환', '010-0000-1201', '12월 1일 (화)', '좋아지지 않으면 다시 오세요'])
  })

  it('AC-9605.7: 번호가 없으면 `번호 없음`이다. 차트번호는 그리지 않는다', () => {
    const t = draw()
    const second = t.table.getAllByRole('row')[2]!
    expect(within(second).getByText('번호 없음')).toBeTruthy()
    expect(t.container.textContent).not.toContain('2650')
  })

  it('AC-9605.7: 날짜 칸(`{이름} 날짜`)은 날짜 고르기이고, 고르기 전에는 [넣기]가 aria-disabled이며 눌러도 올리지 않는다', async () => {
    const t = draw()
    const date = t.table.getByLabelText('오지환 날짜') as HTMLInputElement
    expect(date.type).toBe('date')
    const insert = within(date.closest('tr')!).getByRole('button', { name: '넣기' })
    expect(insert.getAttribute('aria-disabled')).toBe('true')
    await userEvent.setup().click(insert)
    expect(t.onInsert).not.toHaveBeenCalled()
  })

  it('AC-9605.7: 날짜를 고르면 [넣기]가 열리고, 누르면 줄 열쇠와 고른 날을 올린다', async () => {
    const t = draw()
    const date = t.table.getByLabelText('서다인 날짜')
    fireEvent.change(date, { target: { value: '2026-12-09' } })
    const insert = within(date.closest('tr')!).getByRole('button', { name: '넣기' })
    expect(insert.getAttribute('aria-disabled')).toBeNull()
    await userEvent.setup().click(insert)
    expect(t.onInsert).toHaveBeenCalledWith('f|10|2650|', '2026-12-09')
    // 다른 줄의 [넣기]는 그대로 막혀 있다
    expect(within(t.table.getByLabelText('오지환 날짜').closest('tr')!).getByRole('button', { name: '넣기' }).getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-9605.7: 날짜가 아닌 값(지운 칸)이면 다시 막힌다', () => {
    const t = draw()
    const date = t.table.getByLabelText('오지환 날짜')
    fireEvent.change(date, { target: { value: '2026-12-09' } })
    fireEvent.change(date, { target: { value: '' } })
    expect(within(date.closest('tr')!).getByRole('button', { name: '넣기' }).getAttribute('aria-disabled')).toBe('true')
  })
})
