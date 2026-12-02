// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RevisitUndecided } from '@/types/patients'
import { RevisitUndecidedRows } from './RevisitUndecided'

// 리비짓 칸의 '날짜 미정' 목록(spec revisit-day AC-8603.6, 바탕 patients-excel AC-9605.7, 시안 revisitPanel .undr). 환자 줄 울타리 안이다:
// 줄은 props로만 받고 [넣기]는 줄 열쇠로만 올린다. 날짜 칸은 없다(넣을 날짜는 칸 전체에 하나). 이름·전화는 모두 지어낸 값이다
afterEach(cleanup)

const OH: RevisitUndecided = { key: 'f|9|920|', name: '오지환', phone: '010-0000-1201', chart: '920', lastVisit: '2026-12-01', note: '좋아지지 않으면 다시 오세요' }
const SEO: RevisitUndecided = { key: 'f|10|2650|', name: '서다인', phone: '', chart: '2650', lastVisit: '2026-11-30', note: '경과 보고 재진' }

function draw(rows: RevisitUndecided[] = [OH, SEO], day = '2026-12-02') {
  const onInsert = vi.fn()
  const view = render(<RevisitUndecidedRows rows={rows} day={day} onInsert={onInsert} />)
  return { ...view, onInsert, table: within(screen.getByRole('table')) }
}

const desc = (label: string) => `다시 오라고 적었지만 날짜가 없는 분이에요. 전화로 ${label}에 오시기로 했으면 [넣기]를 누르세요.`

describe('RevisitUndecidedRows (AC-8603.6·AC-9605.7)', () => {
  it('AC-8603.6: 제목 `날짜 미정 N명`과 넣을 날짜를 넣은 설명 글이 있다', () => {
    draw()
    expect(screen.getByText('날짜 미정 2명')).toBeTruthy()
    expect(screen.getByText(desc('12월 2일 (수)'))).toBeTruthy()
  })

  it('AC-8603.6: 넣을 날짜가 바뀌면 설명 글의 날짜도 바뀐다', () => {
    const t = draw()
    t.rerender(<RevisitUndecidedRows rows={[OH, SEO]} day="2026-12-06" onInsert={t.onInsert} />)
    expect(screen.getByText(desc('12월 6일 (일)'))).toBeTruthy()
  })

  it('AC-8603.6: 칸은 이름 | 전화 | 마지막 진료 | 원장님이 쓴 말 | (넣기, 화면 읽기 글만)이고 날짜 칸이 없다', () => {
    const t = draw()
    expect(t.table.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['이름', '전화', '마지막 진료', '원장님이 쓴 말', '넣기'])
    expect(t.table.getAllByRole('columnheader').at(-1)!.querySelector('.sr-only')?.textContent).toBe('넣기')
    const cells = [...t.table.getAllByRole('row')[1]!.querySelectorAll('td')].slice(0, 4).map((td) => td.textContent)
    expect(cells).toEqual(['오지환', '010-0000-1201', '12월 1일 (화)', '좋아지지 않으면 다시 오세요'])
    expect(t.container.querySelector('input')).toBeNull()
    expect(screen.queryByLabelText('오지환 날짜')).toBeNull()
  })

  it('AC-9605.7: 번호가 없으면 `번호 없음`이다. 차트번호는 그리지 않는다', () => {
    const t = draw()
    const second = t.table.getAllByRole('row')[2]!
    expect(within(second).getByText('번호 없음')).toBeTruthy()
    expect(t.container.textContent).not.toContain('2650')
  })

  it('AC-8603.6: [넣기]는 늘 누를 수 있고(aria-disabled 없음), 누르면 그 줄 열쇠만 올린다', async () => {
    const t = draw()
    const insert = within(t.table.getByText('서다인').closest('tr')!).getByRole('button', { name: '넣기' })
    expect(insert.getAttribute('aria-disabled')).toBeNull()
    expect(within(t.table.getByText('오지환').closest('tr')!).getByRole('button', { name: '넣기' }).getAttribute('aria-disabled')).toBeNull()
    await userEvent.setup().click(insert)
    expect(t.onInsert).toHaveBeenCalledTimes(1)
    expect(t.onInsert.mock.calls[0]).toEqual(['f|10|2650|'])
  })
})
