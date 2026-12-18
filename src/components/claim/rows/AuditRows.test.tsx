// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuditGroup, AuditMark } from '@/types/audit'
import { AuditRows } from './AuditRows'

const rows = Array.from({ length: 130 }, (_, i) => {
  const date = `2026-${i < 60 ? '11' : '10'}-${String(28 - (i % 28)).padStart(2, '0')}`
  return { key: `IJ-08|가상${i + 1}|${date}|${i}`, date, chart: `가상${i + 1}`, name: `가상환자${i + 1}`, detail: `걸린 내용 ${i + 1}` }
})
const group: AuditGroup = { ruleId: 'IJ-08', title: '가상 규칙', message: '', basis: [], grade: '확인필요', kind: 'self', total: 172, months: { '2026-11': 172 }, last: '2026-11', rows }
afterEach(cleanup)

describe('실사 대비 환자 줄', () => {
  it('AC-15303.3: 진료일 · 차트번호 · 이름 · 걸린 내용을 받은 차례(최근부터)로 보이고, 나머지는 눌러서 더 본다', async () => {
    const user = userEvent.setup()
    render(<AuditRows group={group} marks={new Map()} onMark={vi.fn()} />)
    expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['진료일', '차트번호', '이름', '걸린 내용', '확인 결과'])
    const first = screen.getAllByRole('row')[1]
    expect(within(first).getAllByRole('cell').slice(0, 4).map((cell) => cell.textContent)).toEqual(['2026-11-28', '가상1', '가상환자1', '걸린 내용 1'])
    expect(screen.getAllByText(/^걸린 내용 \d+$/)).toHaveLength(20)
    await user.click(screen.getByText('100건 더 보기'))
    await user.click(screen.getByText('10건 더 보기'))
    expect(screen.getAllByText(/^걸린 내용 \d+$/)).toHaveLength(130)
    expect(screen.queryByText(/더 보기$/)).toBeNull()
    expect(screen.getByText('최근 130건까지만 보여요. 나머지 42건은 [엑셀 받기]로 받은 엑셀에 있어요.')).toBeTruthy()
  })

  it('AC-15303.3: 다 보이면 엑셀 안내가 없다', () => {
    render(<AuditRows group={{ ...group, total: 2, rows: rows.slice(0, 2) }} marks={new Map()} onMark={vi.fn()} />)
    expect(screen.queryByText(/나머지/)).toBeNull()
    expect(screen.queryByRole('button', { name: /더 보기$/ })).toBeNull()
  })

  it("AC-15303.4: '문제 없음' · '잘못 청구'를 키보드로도 켜고, 다시 누르면 꺼진다", async () => {
    const user = userEvent.setup()
    const toggled = vi.fn()
    function Screen() {
      const [marks, setMarks] = useState<ReadonlyMap<string, AuditMark>>(new Map())
      return (
        <AuditRows
          group={{ ...group, total: 2, rows: rows.slice(0, 2) }}
          marks={marks}
          onMark={(key, mark) => {
            toggled(key, mark)
            setMarks((now) => (now.get(key) === mark ? new Map() : new Map([[key, mark]])))
          }}
        />
      )
    }
    render(<Screen />)
    const wrong = screen.getByRole('button', { name: '가상환자1 2026-11-28 잘못 청구' })
    const fine = screen.getByRole('button', { name: '가상환자1 2026-11-28 문제 없음' })
    expect(wrong.getAttribute('aria-pressed')).toBe('false')
    wrong.focus()
    await user.keyboard('{Enter}')
    expect(toggled).toHaveBeenLastCalledWith(rows[0].key, 'wrong')
    expect(wrong.getAttribute('aria-pressed')).toBe('true')
    await user.click(fine)
    expect([wrong, fine].map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true'])
    await user.click(fine)
    expect(fine.getAttribute('aria-pressed')).toBe('false')
  })
})
