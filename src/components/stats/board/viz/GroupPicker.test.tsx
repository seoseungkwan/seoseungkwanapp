// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import type { GroupPick } from '@/types/statsBoard'
import { GroupPicker } from './GroupPicker'

// 원장님 탭 묶음 고르기 부품(stats-board REQ-10053 · AC-10053.5~9, design.md §33 '고르기 부품', 시안 docs/mockups/board-group-pick .gp · .gp-btn · .gp-pop).
// 탭 줄 끝 글 단추 `묶음 고르기` → 뜬 창(보여 줄 묶음 · 체크 줄 · 이 브라우저에 기억해요). 묶음 이름은 모두 지어낸 값이다

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

// 목록: 주사 · 도수 · 이 기간 없음 하나 · 나머지
const PICK: GroupPick = {
  card: 'c54',
  items: [
    { name: '주사', none: false },
    { name: '도수치료', none: false },
    { name: '신경차단술', none: true },
    { name: '체외충격파', none: false },
  ],
  chosen: ['주사', '도수치료'],
}
const ONE: GroupPick = { ...PICK, card: 'c55', chosen: ['체외충격파'] }

const button = () => screen.getByRole('button', { name: '묶음 고르기' })
const pop = () => screen.queryByRole('group', { name: '보여 줄 묶음' })
const box = (name: string) => screen.getByRole('checkbox', { name: new RegExp(`^${name}`) }) as HTMLInputElement
const rowOf = (name: string) => box(name).closest('label')!
const classOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const PHONE = /^(?:max-)?(?:sm|md|lg|xl|2xl):/

function open(pick: GroupPick = PICK, onPick = vi.fn()) {
  const view = render(
    <div>
      <p>카드 밖</p>
      <GroupPicker pick={pick} onPick={onPick} />
    </div>,
  )
  fireEvent.click(button())
  return { ...view, onPick }
}

describe('AC-10053.5: 단추 `묶음 고르기`', () => {
  it('AC-10053.5: 글 단추 · aria-expanded 거짓 → 누르면 참 · aria-haspopup="true", 뿌리는 탭 줄 맨 오른쪽(ml-auto)', () => {
    const { container } = render(<GroupPicker pick={PICK} onPick={() => {}} />)
    const btn = button()
    expect(btn.getAttribute('type')).toBe('button')
    expect(btn.textContent).toBe('묶음 고르기')
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(btn.getAttribute('aria-haspopup')).toBe('true')
    expect(classOf(container.firstElementChild!)).toEqual(expect.arrayContaining(['relative', 'ml-auto']))
    expect(pop()).toBeNull()
    fireEvent.click(btn)
    expect(btn.getAttribute('aria-expanded')).toBe('true')
    expect(pop()).not.toBeNull()
    fireEvent.click(btn)
    expect(btn.getAttribute('aria-expanded')).toBe('false')
    expect(pop()).toBeNull()
  })

  it('AC-10053.5: 화살표 그림(꾸밈 aria-hidden)은 닫힘에 돌지 않고(아래) 열리면 rotate-180(위)', () => {
    render(<GroupPicker pick={PICK} onPick={() => {}} />)
    const svg = button().querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(classOf(svg)).not.toContain('rotate-180')
    fireEvent.click(button())
    expect(classOf(button().querySelector('svg')!)).toContain('rotate-180')
  })

  it('AC-10053.5 · AC-10053.9: 단추 모양은 보고 탭 글 단추와 같은 accent 글 단추 + ds.focusRing(바탕 없음)', () => {
    render(<GroupPicker pick={PICK} onPick={() => {}} />)
    const cls = classOf(button())
    expect(cls).toEqual(expect.arrayContaining(['inline-flex', 'h-7.5', 'cursor-pointer', 'items-center', 'rounded-control', 'px-1.5', 'text-small', 'font-medium', 'whitespace-nowrap', 'text-accent', 'hover:underline']))
    expect(cls).toEqual(expect.arrayContaining(ds.focusRing.split(' ')))
    expect(cls.filter((c) => c.startsWith('bg-'))).toEqual([])
  })
})

describe('AC-10053.6: 뜬 창 — 머리 · 줄 · 맨 아래 글', () => {
  it('AC-10053.6: 창은 role group `보여 줄 묶음` · ds.layer · 단추 아래 오른쪽 끝 맞춤, 차례는 머리 글 → items 차례 줄 → 맨 아래 글', () => {
    open()
    const group = pop()!
    expect(classOf(group)).toEqual(expect.arrayContaining([...ds.layer.split(' '), 'absolute', 'top-full', 'right-0', 'z-30', 'mt-1']))
    const kids = [...group.children]
    expect(kids[0]!.textContent).toBe('보여 줄 묶음')
    expect(classOf(kids[0]!)).toEqual(expect.arrayContaining(['text-caption', 'text-st-muted']))
    expect(kids.slice(1, -1).map((el) => el.tagName)).toEqual(['LABEL', 'LABEL', 'LABEL', 'LABEL'])
    expect(within(group).getAllByRole('checkbox').map((el) => el.closest('label')!.textContent)).toEqual(['주사', '도수치료', '신경차단술이 기간 없음', '체외충격파'])
    expect(kids.at(-1)!.textContent).toBe('이 브라우저에 기억해요')
  })

  it('AC-10053.6: 맨 아래 `이 브라우저에 기억해요`는 글만(그림 svg 없음) · 가는 선 위 · text-caption text-st-muted', () => {
    open()
    const foot = pop()!.lastElementChild!
    expect(foot.textContent).toBe('이 브라우저에 기억해요')
    expect(foot.querySelector('svg')).toBeNull()
    expect(classOf(foot)).toEqual(expect.arrayContaining(['border-t', 'border-st-line', 'text-caption', 'text-st-muted']))
  })

  it('AC-10053.6: 체크 = chosen, 진짜 체크 상자(ds.checkbox · checkboxWrap · checkboxMark)', () => {
    open()
    expect(box('주사').checked).toBe(true)
    expect(box('도수치료').checked).toBe(true)
    expect(box('체외충격파').checked).toBe(false)
    const input = box('주사')
    expect(input.type).toBe('checkbox')
    expect(input.className).toBe(ds.checkbox)
    expect(input.parentElement!.className).toBe(ds.checkboxWrap)
    expect(input.nextElementSibling!.getAttribute('class')).toBe(ds.checkboxMark)
    expect(input.disabled).toBe(false)
    expect(rowOf('주사').getAttribute('title')).toBeNull()
  })

  it('AC-10053.6: none 줄은 막힘 · 체크 아님 · 오른쪽 끝 `이 기간 없음` · 풍선 `이 기간 이 묶음을 받은 분이 없어요`', () => {
    open({ ...PICK, chosen: ['주사', '도수치료', '신경차단술'] })
    const none = box('신경차단술')
    expect(none.disabled).toBe(true)
    expect(none.checked).toBe(false)
    const row = rowOf('신경차단술')
    expect(row.getAttribute('title')).toBe('이 기간 이 묶음을 받은 분이 없어요')
    const tail = within(row).getByText('이 기간 없음')
    expect(classOf(tail)).toEqual(expect.arrayContaining(['ml-auto', 'text-caption', 'text-st-muted']))
    expect(classOf(row)).toEqual(expect.arrayContaining(['has-disabled:cursor-not-allowed', 'has-disabled:text-st-muted']))
  })

  it('AC-10053.6: 고른 것이 하나면 그 줄은 막힘 · 체크 · 풍선 `한 개는 남아야 해요`, 다른 줄은 누를 수 있다', () => {
    open(ONE)
    const last = box('체외충격파')
    expect(last.checked).toBe(true)
    expect(last.disabled).toBe(true)
    expect(rowOf('체외충격파').getAttribute('title')).toBe('한 개는 남아야 해요')
    expect(box('주사').disabled).toBe(false)
    expect(rowOf('주사').getAttribute('title')).toBeNull()
  })
})

describe('AC-10053.7: 체크 바꾸기 → onPick', () => {
  it('AC-10053.7: 체크를 켜면 onPick(card, items 차례 새 이름, 고를 수 있는 이름 — none 줄 빠짐) 한 번 · 창은 열린 채', () => {
    const { onPick } = open()
    fireEvent.click(box('체외충격파'))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('c54', ['주사', '도수치료', '체외충격파'], ['주사', '도수치료', '체외충격파'])
    expect(pop()).not.toBeNull()
  })

  it('AC-10053.7: 체크를 풀면 그 이름이 빠진 이름(items 차례)으로 부른다', () => {
    const { onPick } = open({ ...PICK, chosen: ['주사', '체외충격파'] })
    fireEvent.click(box('주사'))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('c54', ['체외충격파'], ['주사', '도수치료', '체외충격파'])
  })

  it('AC-10053.7: 고른 차례가 섞여 와도 새 이름은 items 차례다', () => {
    const { onPick } = open({ ...PICK, chosen: ['체외충격파', '주사'] })
    fireEvent.click(box('도수치료'))
    expect(onPick).toHaveBeenCalledExactlyOnceWith('c54', ['주사', '도수치료', '체외충격파'], ['주사', '도수치료', '체외충격파'])
  })

  it('AC-10053.7: 막힌 상자(none · 마지막 하나)는 눌러도 onPick이 없다', () => {
    const { onPick } = open(ONE)
    fireEvent.click(box('신경차단술'))
    fireEvent.click(rowOf('신경차단술'))
    fireEvent.click(box('체외충격파'))
    fireEvent.click(rowOf('체외충격파'))
    expect(onPick).not.toHaveBeenCalled()
    expect(pop()).not.toBeNull()
  })
})

describe('AC-10053.8: 닫기 — 밖 누름 · Esc', () => {
  it('AC-10053.8: 창과 단추 밖을 누르면(pointerdown) 닫힌다', () => {
    open()
    fireEvent.pointerDown(screen.getByText('카드 밖'))
    expect(pop()).toBeNull()
    expect(button().getAttribute('aria-expanded')).toBe('false')
  })

  it('AC-10053.8: 창 안(체크 상자 · 이름 · 빈 곳 · 머리 글)을 누르면 열린 채다', () => {
    open()
    fireEvent.pointerDown(box('주사'))
    fireEvent.pointerDown(within(rowOf('주사')).getByText('주사'))
    fireEvent.pointerDown(pop()!)
    fireEvent.pointerDown(within(pop()!).getByText('보여 줄 묶음'))
    expect(pop()).not.toBeNull()
  })

  it('AC-10053.8: Esc를 누르면 닫히고 초점이 `묶음 고르기` 단추로 간다', () => {
    open()
    box('주사').focus()
    fireEvent.keyDown(box('주사'), { key: 'Escape' })
    expect(pop()).toBeNull()
    expect(document.activeElement).toBe(button())
  })

  it('AC-10053.8: 닫힌 뒤에는 밖 누름 · Esc에 아무 일 없다(창이 열린 동안만 듣는다)', () => {
    const add = vi.spyOn(document, 'addEventListener')
    render(<GroupPicker pick={PICK} onPick={() => {}} />)
    expect(add.mock.calls.filter(([type]) => type === 'pointerdown' || type === 'keydown')).toEqual([])
    fireEvent.click(button())
    expect(add.mock.calls.map(([type]) => type)).toEqual(expect.arrayContaining(['pointerdown', 'keydown']))
  })
})

describe('AC-10053.9: 모양 — 앱 토큰 · ds만, 폰 전용 없음', () => {
  it('AC-10053.9: 단추 · 창 · 줄 · 머리 · 맨 아래 글 어디에도 폰 전용 변형(max-md: · md: 등)이 없다', () => {
    const { container } = open()
    const all = [container.querySelector('span')!, ...container.querySelectorAll('span *')]
    expect(all.length).toBeGreaterThan(10)
    for (const el of all) expect(classOf(el).filter((c) => PHONE.test(c)), el.outerHTML.slice(0, 60)).toEqual([])
  })

  it('AC-10053.9: 줄은 원장님 체크 칸과 같은 꼴(32px · 사이 8px · 올림 바탕 st-canvas · 막히면 바꿀 수 없다는 커서)', () => {
    open()
    expect(classOf(rowOf('주사'))).toEqual(expect.arrayContaining(['flex', 'h-8', 'w-full', 'cursor-pointer', 'items-center', 'gap-2', 'rounded-st-sm', 'px-2', 'text-small', 'font-medium', 'hover:bg-st-canvas', 'has-disabled:cursor-not-allowed']))
  })

  it('AC-10053.9 · AC-10053.12: GroupPicker.tsx는 브라우저 저장소 · 쿠키 · console · fetch( · groupPick 기억 모듈을 쓰지 않는다(받은 HTML 꾸러미에도 들어감)', () => {
    const text = readFileSync(join(process.cwd(), 'src/components/stats/board/viz/GroupPicker.tsx'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1')
    for (const word of ['localStorage', 'sessionStorage', 'indexedDB', 'document.cookie', 'console', 'fetch(']) expect(text, word).not.toContain(word)
    expect(text).not.toMatch(/from\s+['"][^'"]*\/groupPick['"]/)
  })
})
