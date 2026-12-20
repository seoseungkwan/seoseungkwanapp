// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announceLive } from '@/lib/announce/live'
import { AnnounceBadge } from './AnnounceBadge'
import * as noticeBadge from './NoticeBadge'

// 탭 띠 '공지사항' 옆 안 읽은 공지 수 (specs/announce REQ-2759 AC-2759.3, design.md 7절, 시안 ?s=tabs .badge).
// 수는 앱 상태 announceLive(lib/announce/live — 켜 둔 동안 확인이 넣는다)의 안 읽은 id 수다. 이 부품은 듣기만 하고 서버를 부르지 않는다.
// 모양은 고시·공지 숫자(NoticeBadge)가 내보내는 BADGE_CLASS 그대로, 글자는 lib/notices/view의 badgeText(100 이상 99+)

const ids = (n: number) => Array.from({ length: n }, (_, i) => `a${i}`)
const dot = (root: HTMLElement) => root.querySelector<HTMLElement>('[aria-hidden="true"]')
const srText = (root: HTMLElement) => root.querySelector<HTMLElement>('.sr-only')?.textContent ?? null
const mount = () => render(<span data-testid="tab">공지사항<AnnounceBadge /></span>)
const tabEl = () => screen.getByTestId('tab')
const setIds = (value: readonly string[] | null) => act(() => announceLive.set(value))

beforeEach(() => {
  announceLive.set(null)
})

afterEach(() => {
  cleanup()
  announceLive.set(null)
  vi.restoreAllMocks()
})

describe('AnnounceBadge (AC-2759.3)', () => {
  it('AC-2759.3: 안 읽은 공지가 2개면 이름 뒤에 숫자 "2"(aria-hidden)와 화면 읽기 "안 읽은 공지 2개"가 있다 — 모양은 NoticeBadge의 BADGE_CLASS 그대로', () => {
    announceLive.set(['a1', 'a2'])
    mount()
    const circle = dot(tabEl())!
    expect(circle.tagName).toBe('SPAN')
    expect(circle.textContent).toBe('2')
    expect(circle.getAttribute('class')).toBe(noticeBadge.BADGE_CLASS)
    expect(srText(tabEl())).toBe('안 읽은 공지 2개')
    expect(tabEl().textContent).toBe('공지사항2안 읽은 공지 2개')
    // 숫자(aria-hidden)와 화면 읽기 글 둘뿐이다
    expect(Array.from(tabEl().children).map((el) => el.tagName)).toEqual(['SPAN', 'SPAN'])
  })

  it('AC-2759.3·AC-17202.5: BADGE_CLASS는 시안 B .badge 모양(18px·빨간 alert 바탕·흰 글자 600·모서리 6px rounded-input·이름과 6px)이다', () => {
    const classes = noticeBadge.BADGE_CLASS.split(/\s+/)
    expect(classes).toEqual(expect.arrayContaining(['ml-1.5', 'h-4.5', 'min-w-4.5', 'rounded-input', 'bg-alert', 'text-on-action', 'font-semibold', 'tabular-nums']))
  })

  it('AC-2759.3: announceLive가 바뀌면 바로 따라 바뀐다 — 1 → 3 → 0(없음) → 1', () => {
    announceLive.set(['a1'])
    mount()
    expect(dot(tabEl())?.textContent).toBe('1')
    setIds(['a1', 'a2', 'a3'])
    expect(dot(tabEl())?.textContent).toBe('3')
    expect(srText(tabEl())).toBe('안 읽은 공지 3개')
    setIds([])
    expect(tabEl().textContent).toBe('공지사항')
    setIds(['b1'])
    expect(dot(tabEl())?.textContent).toBe('1')
    expect(srText(tabEl())).toBe('안 읽은 공지 1개')
  })

  it.each([
    [99, '99'],
    [100, '99+'],
    [250, '99+'],
  ])('AC-2759.3: %i개면 숫자는 "%s"이고 화면 읽기 글은 실제 수다', (n, text) => {
    announceLive.set(ids(n))
    mount()
    expect(dot(tabEl())?.textContent).toBe(text)
    expect(srText(tabEl())).toBe(`안 읽은 공지 ${n}개`)
  })

  it('AC-2759.3: 0개(빈 목록)거나 모름(null — 아직 확인 전·확인 실패)이면 아무것도 그리지 않는다', () => {
    mount()
    expect(tabEl().textContent).toBe('공지사항')
    expect(tabEl().children).toHaveLength(0)
    setIds([])
    expect(tabEl().textContent).toBe('공지사항')
    setIds(['a1'])
    setIds(null)
    expect(tabEl().textContent).toBe('공지사항')
    expect(tabEl().children).toHaveLength(0)
  })

  it('AC-2759.3: 서버 그림(renderToString)에는 숫자가 없다(서버는 안 읽은 수를 모른다)', () => {
    announceLive.set(['a1', 'a2'])
    expect(renderToString(<AnnounceBadge />)).toBe('')
  })

  it('AC-2759.3: 거둔 뒤에는 듣지 않는다(바꿔도 던지지 않는다)', () => {
    const { unmount } = mount()
    unmount()
    expect(() => announceLive.set(['a1'])).not.toThrow()
  })

  it('AC-2759.3: 소스는 announceLive만 듣고 서버·저장소·창 사건을 쓰지 않는다 — 글자는 badgeText, 모양은 BADGE_CLASS', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/shell/AnnounceBadge.tsx'), 'utf8')
    expect(src).toMatch(/from '@\/lib\/announce\/live'/)
    expect(src).toMatch(/useSyncExternalStore\(announceLive\.subscribe/)
    expect(src).toMatch(/\bbadgeText\b/)
    expect(src).toMatch(/\bBADGE_CLASS\b/)
    expect(src).not.toMatch(/supabase|@\/lib\/storage|fetch\(|localStorage|sessionStorage|addEventListener|setInterval|setTimeout/)
  })
})
