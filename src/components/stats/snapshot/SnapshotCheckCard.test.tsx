// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { ToneIcon } from '../tabs/StatusLine'
import { SnapshotCheckCard } from './SnapshotCheckCard'

// 보는 의원 확인 필요 경고 카드 (stats-snapshot REQ-4204 AC-4204.5, design.md §4 '경고 카드', 시안 docs/mockups/stats-snapshot ?s=check).
// IncompleteCard와 같은 경고 바탕 · role status, 아이콘은 상태 줄 'part' 반달 그림(경고 색). 건수는 지어낸 값이다

afterEach(cleanup)

const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const TITLE = '그 병원 비트 자료에 확인할 기록이 있어요'
const TAIL = '이 있어요. 그 병원 비트에서 이 기록을 고치면 다음 저장부터 맞춰져요.'

describe('AC-4204.5: 확인 필요 경고 카드', () => {
  it('AC-4204.5: 제목과 0보다 큰 건수만 " · "로 이은 글이다(시안 check: 차트번호 없는 내원 3건 · 중복 내원 1건)', () => {
    render(<SnapshotCheckCard checks={{ noChart: 3, duplicate: 1, noFirst: 0 }} />)
    const card = screen.getByRole('status')
    expect(card.textContent).toBe(`${TITLE}차트번호 없는 내원 3건 · 중복 내원 1건${TAIL}`)
    expect(screen.getByText(`차트번호 없는 내원 3건 · 중복 내원 1건${TAIL}`)).toBeTruthy()
  })

  it('AC-4204.5: 세 건수가 다 있으면 차트번호 없는 내원 · 중복 내원 · 첫 내원을 못 찾은 환자 차례다', () => {
    render(<SnapshotCheckCard checks={{ noChart: 2, duplicate: 5, noFirst: 7 }} />)
    expect(screen.getByText(`차트번호 없는 내원 2건 · 중복 내원 5건 · 첫 내원을 못 찾은 환자 7명${TAIL}`)).toBeTruthy()
  })

  it('AC-4204.5: 하나만 있으면 그것만이다', () => {
    render(<SnapshotCheckCard checks={{ noChart: 0, duplicate: 0, noFirst: 1 }} />)
    expect(screen.getByText(`첫 내원을 못 찾은 환자 1명${TAIL}`)).toBeTruthy()
  })

  it('AC-4204.5: IncompleteCard와 같은 경고 바탕(role status) · 굵은 경고 색 제목 · 진회색 글이고 아이콘은 상태 줄 part 반달 그림(경고 색)이다', () => {
    const { container } = render(<SnapshotCheckCard checks={{ noChart: 1, duplicate: 0, noFirst: 0 }} />)
    const card = screen.getByRole('status')
    expect(container.firstElementChild).toBe(card)
    expect(classes(card)).toEqual(expect.arrayContaining(['mt-4', 'flex', 'items-start', 'gap-2', 'rounded-control', 'bg-warning-soft', 'px-4', 'py-3']))
    const icon = card.firstElementChild!
    expect(icon.outerHTML).toBe(renderToStaticMarkup(<ToneIcon tone="part" />))
    expect(classes(icon)).toContain('text-warning')
    const title = screen.getByText(TITLE)
    expect(classes(title)).toEqual(expect.arrayContaining(['text-body', 'font-semibold', 'text-warning']))
    const line = screen.getByText(`차트번호 없는 내원 1건${TAIL}`)
    expect(classes(line)).toEqual(expect.arrayContaining(['mt-0.5', 'text-body', 'text-ink-2']))
  })

  it('AC-4204.5: 건수 합이 0이면 카드가 없다', () => {
    const { container } = render(<SnapshotCheckCard checks={{ noChart: 0, duplicate: 0, noFirst: 0 }} />)
    expect(container.innerHTML).toBe('')
    expect(screen.queryByRole('status')).toBeNull()
  })
})
