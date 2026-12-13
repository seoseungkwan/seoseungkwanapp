// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ds } from '@/components/ui/classes'
import { nestedBoxes } from '@/testing/boxes'
import { DirectorReport } from './DirectorReport'

// 원장님 보고 예시 한 장 (login-report REQ-13104). 글은 data.test.ts가 보고, 여기서는 차례·표 짜임을 본다

afterEach(cleanup)
const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

describe('AC-13104.1: 보고서 차례', () => {
  it('AC-13104.1: 제목 + "예시 데이터" 칩 → 보고 기간 → 핵심 요약 두 문장 → 비교표 → 보고 포인트', () => {
    const { container } = render(<DirectorReport />)
    const title = screen.getByRole('heading', { level: 2, name: '2026년 11월 의원 운영 보고' })
    const chip = screen.getByText('예시 데이터')
    expect(tokens(chip)).toEqual(expect.arrayContaining(tokens(Object.assign(document.createElement('i'), { className: ds.chip.accent }))))
    const order = [
      title,
      chip,
      screen.getByText('보고 기간'),
      screen.getByText('2026년 11월 1일 – 11월 30일'),
      screen.getByText('11월 내원 환자는 1,284명으로 전월보다 87명 늘었습니다.'),
      screen.getByText('한 달 내 재방문율은 68.0%로 전월보다 2.1%p 높아졌습니다.'),
      screen.getByRole('table'),
      screen.getByText('보고 포인트'),
      screen.getByText('전체 내원은 늘었지만 신환은 4명 줄었습니다.'),
    ]
    for (let i = 1; i < order.length; i++) {
      expect((order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0, String(i)).toBe(true)
    }
    expect(nestedBoxes(container)).toEqual([])
    expect(container.querySelectorAll('button, a, input')).toHaveLength(0)
  })
})

describe('AC-13104.2: 전월 비교표', () => {
  it('AC-13104.2: 머리 줄 네 칸과 세 줄, 머리 칸 scope, 숫자 오른쪽 정렬', () => {
    render(<DirectorReport />)
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    expect(rows.map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      ['주요 지표', '10월', '11월', '전월 대비'],
      ['내원 환자', '1,197명', '1,284명', '+87명'],
      ['신환', '100명', '96명', '\u22124명'],
      ['한 달 내 재방문율', '65.9%', '68.0%', '+2.1%p'],
    ])
    expect([...rows[0]!.children].map((c) => c.getAttribute('scope'))).toEqual(['col', 'col', 'col', 'col'])
    for (const row of rows.slice(1)) {
      expect(row.firstElementChild!.getAttribute('scope')).toBe('row')
      for (const cell of [...row.children].slice(1)) expect(tokens(cell)).toContain('text-right')
    }
    expect(tokens(screen.getByText('+87명'))).toContain('text-positive')
    expect(tokens(screen.getByText('\u22124명'))).toContain('text-negative')
  })
})
