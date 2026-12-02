// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { StatusLine, type StatusLineItem } from './StatusLine'

// 상태 한 줄 (stats-tabs REQ-9106, design.md §3, 시안 docs/mockups/stats-tabs/index.html .status·.st-item·IC.ok/part/no).
// 칸 글은 순수 규칙(statsTabs.ts savedItem·bitItem)이 만든 값을 그대로 받아 그리기만 한다. 날짜·시각은 지어낸 값이다

afterEach(cleanup)

const cls = (el: Element) => (el.getAttribute('class') ?? '').split(' ').filter(Boolean)

const SAVED: StatusLineItem = { tone: 'part', name: '저장된 숫자', main: '이 기간 일부만 있어요(30일 가운데 23일)', rest: ' · 마지막 저장 11월 25일 09:05 · 비트 PC' }
const BIT: StatusLineItem = { tone: 'ok', name: '비트 자료', main: '이 창에 불러왔어요', rest: ' · 오늘 15:20' }
const FILE_NOTE = '파일 자료는 처방이 없는 접수와 같은 날 다시 접수한 건이 빠져 비트 PC 숫자보다 적을 수 있어요.'

// 칸 하나 = 굵은 이름(b)의 부모(글 묶음)의 부모
const itemOf = (name: string) => screen.getByText(name).parentElement!.parentElement!
// 칸 묶음 줄 = 칸의 부모
const rowOf = (name: string) => itemOf(name).parentElement!

describe('AC-9106.1 상태 한 줄 칸 모양', () => {
  it('AC-9106.1 칸 둘 `저장된 숫자` · `비트 자료`가 차례로 있고, 칸마다 그림 → 굵은 이름 → 글 → 흐린 뒷글 차례다', () => {
    render(<StatusLine items={[SAVED, BIT]} />)
    const row = rowOf('저장된 숫자')
    expect(row.children).toHaveLength(2)
    expect(row.children[0]).toBe(itemOf('저장된 숫자'))
    expect(row.children[1]).toBe(itemOf('비트 자료'))

    for (const item of [SAVED, BIT]) {
      const el = itemOf(item.name)
      expect([...el.children].map((c) => c.tagName.toLowerCase())).toEqual(['svg', 'span'])
      const text = el.children[1]
      const nodes = [...text.childNodes]
      expect(nodes.map((n) => n.nodeName)).toEqual(['B', '#text', 'SPAN'])
      expect(nodes.map((n) => n.textContent)).toEqual([item.name, item.main, item.rest])
      expect(el.textContent).toBe(`${item.name}${item.main}${item.rest}`)
    }
  })

  it('AC-9106.1 이름은 굵은 st-ink(줄 바꿈 없음), 글은 13px st-ink-2, 뒷글은 흐린 st-muted다', () => {
    const { container } = render(<StatusLine items={[SAVED, BIT]} />)
    const wrap = container.firstElementChild!
    expect(cls(wrap)).toEqual(expect.arrayContaining(['mt-4', 'text-small', 'text-st-ink-2']))
    const name = screen.getByText('저장된 숫자')
    expect(name.tagName).toBe('B')
    expect(cls(name)).toEqual(expect.arrayContaining(['font-semibold', 'text-st-ink', 'whitespace-nowrap', 'mr-1.5']))
    const rest = itemOf('비트 자료').children[1].lastElementChild!
    expect(rest.textContent).toBe(' · 오늘 15:20')
    expect(cls(rest)).toContain('text-st-muted')
  })

  it('AC-9106.1 상태 그림 셋이 다르다: ok 초록 ✓ · part 주황 반달 · none 회색 점선 동그라미(꾸밈 그림)', () => {
    render(
      <StatusLine
        items={[
          { tone: 'ok', name: '가', main: '모두', rest: '' },
          { tone: 'part', name: '나', main: '일부', rest: '' },
          { tone: 'none', name: '다', main: '없음', rest: '' },
        ]}
      />,
    )
    const [ok, part, none] = ['가', '나', '다'].map((n) => itemOf(n).firstElementChild!)
    for (const svg of [ok, part, none]) {
      expect(svg.tagName.toLowerCase()).toBe('svg')
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.getAttribute('width')).toBe('16')
      expect(cls(svg)).toEqual(expect.arrayContaining(['mt-0.5', 'shrink-0']))
    }
    expect(cls(ok)).toContain('text-positive')
    expect(cls(part)).toContain('text-warning')
    expect(cls(none)).toContain('text-st-muted')
    // ✓: 동그라미 + 꺾은 선
    expect(ok.querySelector('circle')).not.toBeNull()
    expect(ok.querySelector('path')?.getAttribute('d')).toBe('m5.4 8.2 1.8 1.8 3.4-3.7')
    // 반달: 동그라미 + 반쪽 채움
    expect(part.querySelector('circle')).not.toBeNull()
    expect(part.querySelector('path[fill="currentColor"]')).not.toBeNull()
    // 점선 동그라미: 선 없이 점선 원 하나
    expect(none.querySelector('circle')?.getAttribute('stroke-dasharray')).toBe('2.6 2.2')
    expect(none.querySelector('path')).toBeNull()
    expect(new Set([ok.innerHTML, part.innerHTML, none.innerHTML]).size).toBe(3)
  })

  it('AC-9106.1 넓으면 한 줄, 좁으면 두 줄로 내려간다(칸 묶음은 flex-wrap)', () => {
    render(<StatusLine items={[SAVED, BIT]} />)
    const row = rowOf('저장된 숫자')
    expect(cls(row)).toEqual(expect.arrayContaining(['flex', 'flex-wrap', 'gap-x-8', 'gap-y-1.5']))
    expect(cls(itemOf('비트 자료'))).toEqual(expect.arrayContaining(['flex', 'items-start', 'gap-1.5', 'min-w-0']))
  })

  it('AC-9106.1 뒷글이 없는 칸(불러오는 중 · 옛 도우미)은 흐린 글 자리가 없다', () => {
    render(<StatusLine items={[SAVED, { tone: 'none', name: '비트 자료', main: '불러오는 중', rest: '' }]} />)
    const text = itemOf('비트 자료').children[1]
    expect([...text.childNodes].map((n) => n.nodeName)).toEqual(['B', '#text'])
    expect(itemOf('비트 자료').textContent).toBe('비트 자료불러오는 중')
  })

  it('AC-9106.1 칸이 없으면(읽는 중 · 읽기 실패) 아무것도 그리지 않는다', () => {
    const { container, rerender } = render(<StatusLine items={[]} />)
    expect(container.innerHTML).toBe('')
    rerender(<StatusLine items={[]} fileNote={FILE_NOTE} />)
    expect(container.innerHTML).toBe('')
  })
})

describe('AC-9106.5 의사랑 · 보는 중 · 파일 자료 안내 줄', () => {
  it('AC-9106.5 의사랑 의원 · 다른 의원 보는 중은 `저장된 숫자` 칸 하나만 있다', () => {
    render(<StatusLine items={[{ tone: 'ok', name: '저장된 숫자', main: '이 기간 모두 있어요', rest: ' · 마지막 저장 12월 2일 08:55 · 의사랑 엑셀' }]} />)
    expect(rowOf('저장된 숫자').children).toHaveLength(1)
    expect(screen.queryByText('비트 자료')).toBeNull()
    expect(itemOf('저장된 숫자').textContent).toBe('저장된 숫자이 기간 모두 있어요 · 마지막 저장 12월 2일 08:55 · 의사랑 엑셀')
  })

  it('AC-9106.5 파일 자료 안내 줄은 상태 한 줄 아래 줄이다(글자 그대로, 칸 묶음 밖)', () => {
    const { container } = render(<StatusLine items={[SAVED, BIT]} fileNote={FILE_NOTE} />)
    const note = screen.getByText(FILE_NOTE)
    const row = rowOf('저장된 숫자')
    expect(note.textContent).toBe(FILE_NOTE)
    expect(row.contains(note)).toBe(false)
    expect(note.previousElementSibling).toBe(row)
    expect([...container.firstElementChild!.children]).toEqual([row, note])
  })

  it('AC-9106.5 파일 자료가 아니면(fileNote 없음 · null) 안내 줄이 없다', () => {
    const { container, rerender } = render(<StatusLine items={[SAVED]} />)
    expect(screen.queryByText(FILE_NOTE)).toBeNull()
    expect(container.firstElementChild!.children).toHaveLength(1)
    rerender(<StatusLine items={[SAVED]} fileNote={null} />)
    expect(screen.queryByText(FILE_NOTE)).toBeNull()
    expect(container.firstElementChild!.children).toHaveLength(1)
  })
})
