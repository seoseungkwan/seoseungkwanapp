// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { BoardToc } from './BoardToc'
import { groupDomId } from './GroupBlock'

// 묶음 차례(spec stats-board AC-10002.3 · AC-10027.4 → ui-mockb AC-17205.2): 옆 막대 없이 요약 줄 오른쪽 한 줄(`{탭} 묶음` · 링크 · [모두 접기]).
// jsdom은 너비를 계산하지 않으므로 모양은 클래스로, 묶음으로 가기는 scrollIntoView로 본다

const GROUPS = [
  { id: 'r1', name: '한눈에', count: 4 },
  { id: 'r2', name: '구성', count: 4 },
  { id: 'r3', name: '원인·효율', count: 4 },
  { id: 'r4', name: '비용·수금', count: 4 },
]
const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function draw(allFolded = false) {
  const onFoldAll = vi.fn()
  render(
    <div>
      <BoardToc tabName="매출" groups={GROUPS} allFolded={allFolded} onFoldAll={onFoldAll} />
      {GROUPS.map((group) => (
        <h2 key={group.id} id={groupDomId(group.id)}>
          {group.name}
        </h2>
      ))}
    </div>,
  )
  return { onFoldAll, nav: screen.getByRole('navigation', { name: '매출 묶음' }) }
}

describe('AC-10002.3 묶음 차례', () => {
  it('AC-10002.3: 차례는 `{탭} 묶음` · 묶음 이름 + 카드 수 · [모두 접기]다', () => {
    const { nav } = draw()
    expect(within(nav).getByText('매출 묶음')).toBeTruthy()
    expect(within(nav).getAllByRole('link').map((link) => link.textContent)).toEqual(['한눈에 4', '구성 4', '원인·효율 4', '비용·수금 4'])
    expect(within(nav).getByRole('button', { name: '모두 접기' })).toBeTruthy()
  })

  it('AC-10002.3 · AC-17205.2: 차례는 붙어 따라오는 옆 막대가 아니라 한 줄 글 링크(ds.link)이고 [모두 접기]는 작은 보조 단추다', () => {
    const { nav } = draw()
    expect(tokens(nav)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'items-center']))
    expect(tokens(nav).some((token) => /sticky/.test(token))).toBe(false)
    const link = within(nav).getAllByRole('link')[0]!
    expect(tokens(link)).toEqual(expect.arrayContaining(ds.link.split(' ')))
    expect(tokens(within(nav).getByRole('button', { name: '모두 접기' }))).toEqual(expect.arrayContaining(ds.button.compact.split(' ')))
    expect(nav.outerHTML).not.toMatch(/(?:^|\s|")(?:xl|lg):/)
  })

  it('AC-10002.3: 차례·칩을 누르면 그 묶음 제목으로 간다(주소는 바꾸지 않음)', () => {
    const { nav } = draw()
    const target = document.getElementById(groupDomId('r3'))!
    const scroll = vi.fn()
    target.scrollIntoView = scroll
    const link = within(nav).getByRole('link', { name: /원인·효율/ })
    expect(link.getAttribute('href')).toBe(`#${groupDomId('r3')}`)
    const event = fireEvent.click(link)
    expect(event).toBe(false) // preventDefault — 주소(#…)가 바뀌지 않는다
    expect(scroll).toHaveBeenCalledTimes(1)
    expect(scroll.mock.calls[0]![0]).toMatchObject({ block: 'start' })
    expect(link.getAttribute('aria-current')).toBe('true')
  })

  it('AC-10002.3: [모두 접기]는 onFoldAll을 부르고, 모두 접혔으면 [모두 펼치기]다', () => {
    const { onFoldAll } = draw()
    fireEvent.click(screen.getByRole('button', { name: '모두 접기' }))
    expect(onFoldAll).toHaveBeenCalledTimes(1)
    cleanup()
    draw(true)
    expect(screen.getByRole('button', { name: '모두 펼치기' })).toBeTruthy()
  })
})
