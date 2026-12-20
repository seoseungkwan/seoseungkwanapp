// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BodyText } from './BodyText'
import { FileList } from './FileList'
import { BackIcon, ClipIcon, PinIcon, PlusIcon } from './icons'

// 공지 글 내용·붙은 파일 부품 (spec announce REQ-2755 AC-2755.4, design.md 5절, 승인 시안 ?s=read·popup의 .txt·linkify·filesHtml).
// 글 읽기(TASK-4)와 뜨는 창(TASK-5)이 같이 쓴다. 글·파일 이름·크기는 모두 지어낸 값이다

afterEach(cleanup)

const classes = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const MB = 1024 * 1024

type TestFile = { id: string; name: string; path: string; size: number }
const ZIP: TestFile = { id: 'f1', name: 'precheck-helper-0.17.1.zip', path: '0f8fad5b-d9cb-469f-a165-70867728950e', size: Math.round(1.2 * MB) }
const PDF: TestFile = { id: 'f2', name: '도우미_새판_까는법.pdf', path: '7c9e6679-7425-40de-944b-e07fc1f90ae7', size: 820 * 1024 }
const FILES = [ZIP, PDF]

describe('AC-2755.4 BodyText — 글자 노드와 http·https 링크만', () => {
  const BODY = [
    '원장님, 청구 도우미 새 판이 나왔어요.',
    '',
    '1. 아래 붙은 파일을 받아요.',
    '2. 까는 법은 https://example.com/guide?v=0.17.1 에 있어요.',
    '물어볼 곳: http://help.example.org',
  ].join('\n')

  it('AC-2755.4: http·https 주소는 새 창 링크(target="_blank" rel="noopener noreferrer")다', () => {
    render(<BodyText text={BODY} />)
    const links = screen.getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual(['https://example.com/guide?v=0.17.1', 'http://help.example.org'])
    for (const a of links) {
      expect(a.getAttribute('href')).toBe(a.textContent)
      expect(a.getAttribute('target')).toBe('_blank')
      expect(a.getAttribute('rel')).toBe('noopener noreferrer')
    }
  })

  it('AC-2755.4: 줄바꿈·빈 줄·빈칸이 적은 그대로다(white-space: pre-wrap, 글자 그대로)', () => {
    const { container } = render(<BodyText text={BODY} />)
    const box = container.firstElementChild as HTMLElement
    expect(box.textContent).toBe(BODY)
    expect(classes(box)).toEqual(expect.arrayContaining(['whitespace-pre-wrap', 'wrap-anywhere', 'text-body', 'text-ink']))
    expect(box.querySelector('br, p')).toBeNull()
  })

  it('AC-2755.4: 안은 글자 노드와 링크(<a>)뿐이다', () => {
    const { container } = render(<BodyText text={BODY} />)
    const box = container.firstElementChild as HTMLElement
    for (const node of box.childNodes) {
      if (node.nodeType === Node.TEXT_NODE) continue
      expect((node as Element).tagName).toBe('A')
      expect([...node.childNodes].every((child) => child.nodeType === Node.TEXT_NODE)).toBe(true)
    }
  })

  it('AC-2755.4: 글 속 HTML은 그리지 않고 글자 그대로 보인다(<b>·<script>·<img>·<a>)', () => {
    const html = '<b>굵게</b> <script>alert(1)</script> <img src=x onerror=alert(1)> <a href="https://evil.example">눌러</a>'
    const { container } = render(<BodyText text={html} />)
    const box = container.firstElementChild as HTMLElement
    expect(box.querySelector('b, script, img')).toBeNull()
    expect(box.textContent).toBe(html)
    // 주소 모양 글자는 링크가 되지만 " 에서 끝나지 않고 < 에서 끊긴다(시안 정규식) — 링크는 늘 http(s)://로 시작한다
    const links = within(box).getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0]!.getAttribute('href')).toBe('https://evil.example">눌러')
  })

  it.each(['javascript:alert(1)', 'ftp://files.example/a.zip', 'mailto:someone@example.com', 'data:text/html,hi'])(
    'AC-2755.4: %s는 링크가 아니라 글자다',
    (s) => {
      const { container } = render(<BodyText text={`보세요 ${s} 끝`} />)
      expect(screen.queryByRole('link')).toBeNull()
      expect(container.textContent).toBe(`보세요 ${s} 끝`)
    },
  )

  it('AC-2755.4: 링크 모양은 시안 .txt a(accent·밑줄 3px)이고 키보드 초점 고리가 있다', () => {
    render(<BodyText text="https://example.com" />)
    expect(classes(screen.getByRole('link'))).toEqual(
      expect.arrayContaining(['text-accent', 'underline', 'underline-offset-3', 'focus-visible:outline-2', 'focus-visible:outline-accent']),
    )
  })

  it('AC-2755.4: 뜨는 창의 내용 칸처럼 속성을 더 받는다(tabIndex·화면 읽기 이름·모양 클래스 더함)', () => {
    const { container } = render(<BodyText text="내용" tabIndex={0} aria-label="공지 내용" className="max-h-90 overflow-y-auto" />)
    const box = container.firstElementChild as HTMLElement
    expect(box.getAttribute('tabindex')).toBe('0')
    expect(box.getAttribute('aria-label')).toBe('공지 내용')
    expect(classes(box)).toEqual(expect.arrayContaining(['whitespace-pre-wrap', 'max-h-90', 'overflow-y-auto']))
  })

  it('AC-2755.4: 빈 글이면 빈 칸이다', () => {
    const { container } = render(<BodyText text="" />)
    expect(container.firstElementChild?.textContent).toBe('')
  })
})

describe('AC-2755.4 FileList — 붙은 파일 칸(시안 .files·.fl)', () => {
  it('AC-2755.4: 화면 읽기 이름 "붙은 파일" 구역 · 머리 "붙은 파일 {n}개" · 줄마다 파일 그림·이름·크기·[받기]("{이름} 받기")', () => {
    render(<FileList files={FILES} busyId={null} onDownload={vi.fn()} heading="h2" />)
    const region = screen.getByRole('region', { name: '붙은 파일' })
    const head = within(region).getByRole('heading', { level: 2 })
    expect(head.textContent).toBe('붙은 파일 2개')
    expect(within(head).getByText('2개').tagName).toBe('SPAN')

    const items = within(region).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual(['precheck-helper-0.17.1.zip1.2MB받기', '도우미_새판_까는법.pdf820KB받기'])
    for (const [i, file] of FILES.entries()) {
      const li = items[i]!
      expect(li.querySelector(':scope > svg')?.getAttribute('aria-hidden')).toBe('true')
      const button = within(li).getByRole('button', { name: `${file.name} 받기` })
      expect(button.textContent).toBe('받기')
      expect(button.getAttribute('type')).toBe('button')
      expect(button.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    }
  })

  it('AC-2755.4: heading="h3"이면 머리가 h3이다(뜨는 창 안)', () => {
    render(<FileList files={[PDF]} busyId={null} onDownload={vi.fn()} heading="h3" compact />)
    const region = screen.getByRole('region', { name: '붙은 파일' })
    expect(within(region).getByRole('heading', { level: 3 }).textContent).toBe('붙은 파일 1개')
    expect(within(region).queryByRole('heading', { level: 2 })).toBeNull()
  })

  it('AC-2755.4: 파일이 없으면 아무것도 그리지 않는다', () => {
    const { container } = render(<FileList files={[]} busyId={null} onDownload={vi.fn()} heading="h2" />)
    expect(container.innerHTML).toBe('')
  })

  it('AC-2755.4: [받기]를 누르면 그 파일로 onDownload를 한 번 부른다', () => {
    const onDownload = vi.fn()
    render(<FileList files={FILES} busyId={null} onDownload={onDownload} heading="h2" />)
    fireEvent.click(screen.getByRole('button', { name: `${PDF.name} 받기` }))
    expect(onDownload).toHaveBeenCalledOnce()
    expect(onDownload).toHaveBeenCalledWith(PDF)
  })

  it('AC-2755.4: busyId인 파일의 [받기]는 aria-busy이고 다시 눌러도 onDownload를 또 부르지 않는다(다른 파일은 그대로)', () => {
    const onDownload = vi.fn()
    render(<FileList files={FILES} busyId={ZIP.id} onDownload={onDownload} heading="h2" />)
    const busy = screen.getByRole('button', { name: `${ZIP.name} 받기` })
    const other = screen.getByRole('button', { name: `${PDF.name} 받기` })
    expect(busy.getAttribute('aria-busy')).toBe('true')
    expect(other.hasAttribute('aria-busy')).toBe(false)
    // 기다리는 동안도 눌리는 단추다(disabled 아님 — 60% 흐림 모양은 aria-busy가 준다)
    expect(busy.hasAttribute('disabled')).toBe(false)
    fireEvent.click(busy)
    fireEvent.click(busy)
    expect(onDownload).not.toHaveBeenCalled()
    fireEvent.click(other)
    expect(onDownload).toHaveBeenCalledExactlyOnceWith(PDF)
  })

  it('AC-2755.4: busyId가 없으면 aria-busy인 단추가 없다', () => {
    const { container } = render(<FileList files={FILES} busyId={null} onDownload={vi.fn()} heading="h2" />)
    expect(container.querySelector('[aria-busy]')).toBeNull()
  })

  it('AC-2755.4: 파일 이름은 글자 그대로다(HTML 모양도 그리지 않음)', () => {
    const odd = { ...PDF, name: '<b>굵게</b><img src=x>.pdf' }
    const { container } = render(<FileList files={[odd]} busyId={null} onDownload={vi.fn()} heading="h2" />)
    expect(container.querySelector('b, img')).toBeNull()
    expect(screen.getByRole('button', { name: `${odd.name} 받기` })).toBeTruthy()
    expect(screen.getByText(odd.name).tagName).toBe('SPAN')
  })

  it('AC-2755.4: 크기 글자는 lib/library/files의 sizeText 규칙이다(900KB부터 MB 한 자리, 아래는 KB, 적어도 1KB)', () => {
    const sizes = [
      { id: 'a', name: 'a', size: 0 },
      { id: 'b', name: 'b', size: 900 * 1024 - 1 },
      { id: 'c', name: 'c', size: 900 * 1024 },
      { id: 'd', name: 'd', size: 52_428_800 },
    ]
    render(<FileList files={sizes} busyId={null} onDownload={vi.fn()} heading="h2" />)
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['a1KB받기', 'b900KB받기', 'c0.9MB받기', 'd50.0MB받기'])
  })

  it('AC-2755.4: 모양은 시안 그대로다 — 패널 · 머리 줄(14px 600, 아래 선) · 줄 52px(아래 선, 마지막 없음) · 작은 [받기] · 폰 전용 클래스 없음', () => {
    const { container } = render(<FileList files={FILES} busyId={null} onDownload={vi.fn()} heading="h2" className="mt-6" />)
    const region = screen.getByRole('region', { name: '붙은 파일' })
    expect(classes(region)).toEqual(expect.arrayContaining(['min-w-0', 'rounded-control', 'border', 'border-line', 'bg-surface', 'mt-6']))
    const head = within(region).getByRole('heading', { level: 2 })
    expect(classes(head)).toEqual(expect.arrayContaining(['flex', 'items-baseline', 'gap-2', 'border-b', 'border-line', 'px-5', 'py-3', 'text-body', 'font-semibold', 'text-ink']))
    expect(classes(within(head).getByText('2개'))).toEqual(expect.arrayContaining(['text-small', 'font-medium', 'text-muted']))
    const li = within(region).getAllByRole('listitem')[0]!
    expect(classes(li)).toEqual(expect.arrayContaining(['flex', 'items-center', 'gap-2', 'min-h-13', 'px-5', 'py-2', 'border-b', 'border-line', 'last:border-b-0']))
    expect(classes(within(li).getByText(ZIP.name))).toEqual(expect.arrayContaining(['min-w-0', 'flex-1', 'wrap-anywhere', 'font-medium', 'text-ink']))
    expect(classes(within(li).getByText('1.2MB'))).toEqual(expect.arrayContaining(['text-small', 'whitespace-nowrap', 'text-muted']))
    expect(classes(within(li).getByRole('button'))).toEqual(expect.arrayContaining(['h-7.5', 'px-2.5', 'text-small']))
    for (const el of [container.firstElementChild!, ...container.querySelectorAll('[class]')]) {
      expect(classes(el).filter((c) => c.startsWith('max-md:'))).toEqual([])
    }
  })

  it('AC-2755.4: compact(뜨는 창)는 시안 .pop .files — 머리 13px·위아래 8px·좌우 16px, 줄 44px·왼쪽 16px, 줄어들지 않음', () => {
    render(<FileList files={FILES} busyId={null} onDownload={vi.fn()} heading="h3" compact />)
    const region = screen.getByRole('region', { name: '붙은 파일' })
    expect(classes(region)).toContain('shrink-0')
    const head = within(region).getByRole('heading', { level: 3 })
    expect(classes(head)).toEqual(expect.arrayContaining(['px-4', 'py-2', 'text-small', 'font-semibold']))
    expect(classes(head)).not.toContain('text-body')
    const li = within(region).getAllByRole('listitem')[0]!
    expect(classes(li)).toEqual(expect.arrayContaining(['min-h-11', 'py-1.5', 'pr-2', 'pl-4']))
    expect(classes(li)).not.toContain('min-h-13')
  })
})

describe('AC-2755.4 icons — 시안 ICON.pin·clip·plus·back 그대로(꾸밈)', () => {
  it.each([
    ['PinIcon', PinIcon, '12'],
    ['ClipIcon', ClipIcon, '14'],
    ['PlusIcon', PlusIcon, '16'],
    ['BackIcon', BackIcon, '16'],
  ] as const)('AC-2755.4: %s는 aria-hidden · %s px · 16 칸 · 글자색(currentColor)이다', (_, Icon, size) => {
    const { container } = render(<Icon className="text-muted" />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('aria-hidden')).toBe('true')
    expect(svg.getAttribute('width')).toBe(size)
    expect(svg.getAttribute('height')).toBe(size)
    expect(svg.getAttribute('viewBox')).toBe('0 0 16 16')
    expect(svg.getAttribute('stroke')).toBe('currentColor')
    expect(svg.getAttribute('fill')).toBe('none')
    expect(classes(svg)).toEqual(['text-muted'])
    expect(svg.querySelectorAll('path').length).toBeGreaterThan(0)
  })

  it('AC-2755.4: 그림 선은 시안 그대로다', () => {
    const paths = (el: ReactElement) => [...render(el).container.querySelectorAll('path')].map((p) => p.getAttribute('d'))
    expect(paths(<PinIcon />)).toEqual(['M5.5 1.5h5l-.8 4.6 2.8 2.6v1.3h-9V8.7l2.8-2.6z', 'M8 10v4.5'])
    expect(paths(<ClipIcon />)).toEqual(['M13.2 7.6 8.1 12.7a3.4 3.4 0 0 1-4.8-4.8l5.6-5.6a2.2 2.2 0 0 1 3.2 3.2L6.6 11a1.1 1.1 0 0 1-1.6-1.6l4.8-4.8'])
    expect(paths(<PlusIcon />)).toEqual(['M8 3v10M3 8h10'])
    expect(paths(<BackIcon />)).toEqual(['M13 8H3M7 4 3 8l4 4'])
  })
})
