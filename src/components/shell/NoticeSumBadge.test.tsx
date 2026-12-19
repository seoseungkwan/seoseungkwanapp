// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announceLive } from '@/lib/announce/live'
import { unreadCount } from '@/lib/storage/notices'
import { BADGE_CLASS } from './NoticeBadge'
import { NoticeSumBadge } from './NoticeSumBadge'

// 탭 띠 '공지' 옆 합 숫자 (specs/tab-tidy REQ-16902 AC-16902.3, design.md 3절).
// 숨김이 아닌 쪽의 수 — 안 읽은 고시·공지 관련 글 수(NoticeBadge와 같은 읽기)와 안 읽은 공지 수(AnnounceBadge와 같은 announceLive) — 를 더한다.
// 저장소만 가짜다(실제 Supabase에 붙지 않는다). 글자(99+ · 화면 읽기 글)는 진짜 lib/notices/view가 만든다
vi.mock('@/lib/storage/notices', () => ({
  NOTICES_CHANGED: 'notices:changed',
  unreadCount: vi.fn(),
}))

const count = vi.mocked(unreadCount)
const ids = (n: number) => Array.from({ length: n }, (_, i) => `a${i}`)
const dot = (root: HTMLElement) => root.querySelector<HTMLElement>('[aria-hidden="true"]')
const srText = (root: HTMLElement) => root.querySelector<HTMLElement>('.sr-only')?.textContent ?? null
const mount = (notices = true, announce = true) =>
  render(
    <span data-testid="tab">
      공지
      <NoticeSumBadge notices={notices} announce={announce} />
    </span>,
  )
const tabEl = () => screen.getByTestId('tab')

beforeEach(() => {
  count.mockReset()
  count.mockResolvedValue('failed')
  announceLive.set(null)
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
})
afterEach(() => {
  cleanup()
  announceLive.set(null)
})

describe('NoticeSumBadge (AC-16902.3)', () => {
  it('AC-16902.3: 안 읽은 관련 글 3건 + 안 읽은 공지 1개면 숫자 "4"(aria-hidden, BADGE_CLASS 그대로)와 화면 읽기 "안 읽은 관련 글 3건, 안 읽은 공지 1개"가 있다', async () => {
    count.mockResolvedValue(3)
    announceLive.set(['a1'])
    mount()
    await waitFor(() => expect(dot(tabEl())?.textContent).toBe('4'))
    expect(count).toHaveBeenCalledTimes(1)
    expect(dot(tabEl())!.getAttribute('class')).toBe(BADGE_CLASS)
    expect(srText(tabEl())).toBe('안 읽은 관련 글 3건, 안 읽은 공지 1개')
    expect(tabEl().textContent).toBe('공지4안 읽은 관련 글 3건, 안 읽은 공지 1개')
    expect(Array.from(tabEl().children).map((el) => el.tagName)).toEqual(['SPAN', 'SPAN'])
  })

  it.each([
    [98, 5, '99+', '안 읽은 관련 글 98건, 안 읽은 공지 5개'],
    [150, null, '99+', '안 읽은 관련 글 150건'],
    [60, 39, '99', '안 읽은 관련 글 60건, 안 읽은 공지 39개'],
  ] as const)('AC-16902.3: %s건 + 공지 %s개면 숫자는 "%s"(100 이상은 99+)이고 화면 읽기 글은 실제 수다', async (n, a, shown, sr) => {
    count.mockResolvedValue(n)
    announceLive.set(a === null ? null : ids(a))
    mount()
    await waitFor(() => expect(dot(tabEl())?.textContent).toBe(shown))
    expect(srText(tabEl())).toBe(sr)
  })

  it('AC-16902.3: 한쪽만 알면 그쪽 수만 — 고시·공지 읽기 실패 · 공지 2개면 "2"와 "안 읽은 공지 2개"', async () => {
    announceLive.set(ids(2))
    mount()
    await waitFor(() => expect(count).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(dot(tabEl())?.textContent).toBe('2')
    expect(srText(tabEl())).toBe('안 읽은 공지 2개')
  })

  it('AC-16902.3: 0인 쪽은 화면 읽기 글에 넣지 않는다(지금 배지처럼 0은 글이 없다) — 관련 글 0건 · 공지 2개면 "안 읽은 공지 2개"', async () => {
    count.mockResolvedValue(0)
    announceLive.set(ids(2))
    mount()
    await waitFor(() => expect(count).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(dot(tabEl())?.textContent).toBe('2')
    expect(srText(tabEl())).toBe('안 읽은 공지 2개')
  })

  it.each([
    [0, [] as string[], '합이 0'],
    ['failed' as const, null, '둘 다 모름'],
    [0, null, '0과 모름'],
    ['failed' as const, [] as string[], '모름과 0'],
  ])('AC-16902.3: %s · %s(%s)이면 아무것도 그리지 않는다', async (n, a, why) => {
    count.mockResolvedValue(n)
    announceLive.set(a)
    mount()
    await waitFor(() => expect(count).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(tabEl().textContent, why).toBe('공지')
    expect(tabEl().children, why).toHaveLength(0)
  })

  it('AC-16902.3: 고시·공지가 숨김(notices 거짓)이면 그 수를 읽지 않고(알림이 와도) 공지 수만 그린다', async () => {
    count.mockResolvedValue(7)
    announceLive.set(ids(2))
    mount(false, true)
    await act(async () => {})
    expect(count).not.toHaveBeenCalled()
    expect(dot(tabEl())?.textContent).toBe('2')
    expect(srText(tabEl())).toBe('안 읽은 공지 2개')
    act(() => void window.dispatchEvent(new Event('notices:changed')))
    expect(count).not.toHaveBeenCalled()
  })

  it('AC-16902.3: 공지사항이 숨김(announce 거짓, 체험판)이면 공지 수는 더하지 않는다', async () => {
    count.mockResolvedValue(3)
    announceLive.set(ids(5))
    mount(true, false)
    await waitFor(() => expect(dot(tabEl())?.textContent).toBe('3'))
    expect(srText(tabEl())).toBe('안 읽은 관련 글 3건')
  })

  it('AC-16902.3: 둘 다 숨김이면 아무것도 읽지도 그리지도 않는다', async () => {
    announceLive.set(ids(5))
    mount(false, false)
    await act(async () => {})
    expect(count).not.toHaveBeenCalled()
    expect(tabEl().textContent).toBe('공지')
  })

  it('AC-16902.3: notices:changed가 오면 고시·공지 수를 다시 읽고, announceLive가 바뀌면 바로 따라 바뀐다', async () => {
    count.mockResolvedValueOnce(2).mockResolvedValueOnce(1)
    announceLive.set(ids(1))
    mount()
    await waitFor(() => expect(dot(tabEl())?.textContent).toBe('3'))
    act(() => void window.dispatchEvent(new Event('notices:changed')))
    await waitFor(() => expect(dot(tabEl())?.textContent).toBe('2'))
    act(() => announceLive.set(ids(4)))
    expect(dot(tabEl())?.textContent).toBe('5')
    expect(srText(tabEl())).toBe('안 읽은 관련 글 1건, 안 읽은 공지 4개')
    expect(count).toHaveBeenCalledTimes(2)
  })

  it('AC-16902.3: 서버 그림(renderToString)에는 숫자가 없다', () => {
    announceLive.set(ids(2))
    expect(renderToString(<NoticeSumBadge notices announce />)).toBe('')
  })

  it('AC-16902.3: 읽기는 두 배지와 같은 훅을 쓴다 — NoticeBadge · NoticeSumBadge는 useNoticeUnread, AnnounceBadge · NoticeSumBadge는 useAnnounceUnread. 모양은 BADGE_CLASS, 글자는 badgeText · badgeLabel', () => {
    const read = (name: string) => readFileSync(join(process.cwd(), 'src/components/shell', name), 'utf8')
    const sum = read('NoticeSumBadge.tsx')
    expect(sum).toMatch(/\buseNoticeUnread\(notices\)/)
    expect(sum).toMatch(/\buseAnnounceUnread\(\)/)
    expect(sum).toMatch(/\bBADGE_CLASS\b/)
    expect(sum).toMatch(/\bbadgeText\b/)
    expect(sum).toMatch(/\bbadgeLabel\b/)
    expect(sum).not.toMatch(/supabase|@\/lib\/storage|fetch\(|localStorage|sessionStorage|addEventListener/)
    expect(read('NoticeBadge.tsx')).toMatch(/export function useNoticeUnread\(enabled: boolean\)/)
    expect(read('NoticeBadge.tsx')).toMatch(/useNoticeUnread\(true\)/)
    expect(read('AnnounceBadge.tsx')).toMatch(/export function useAnnounceUnread\(\)/)
    expect(read('AnnounceBadge.tsx')).toMatch(/useAnnounceUnread\(\)/)
  })
})
