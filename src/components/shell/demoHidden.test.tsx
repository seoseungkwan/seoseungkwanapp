// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BitDashboard } from '@/components/dashboard/live/BitDashboard'
import { DemoContext } from '@/components/demo/useDemo'
import { AppShell } from './AppShell'
import { hiddenDemoTabs } from './demoTabs'
import type { MenuPath } from './menu'
import { HiddenTabsProvider } from './role'

// 체험판에서 꺼 둔 탭: 앱 틀의 메뉴 · 주소 막기 (specs/demo AC-14009.5). 로그인한 사람의 숨김은 hiddenTabs.test.tsx · TabGate.test.tsx가 지킨다
const { pathname, router } = vi.hoisted(() => ({ pathname: vi.fn(() => '/dashboard'), router: { replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() } }))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => router }))
// 탭 숫자 · 로그아웃이 부르는 것 — 실제 Supabase에 붙지 않는다(hiddenTabs.test.tsx와 같다)
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: async () => 'failed' }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))

const shell = (hidden: readonly MenuPath[], demo = true) => {
  const tree: ReactNode = (
    <AppShell hospitalName="샘플정형외과의원 · 체험판" email="sample@example.com" isAdmin={false} hiddenTabs={hidden}>
      <p>본문</p>
    </AppShell>
  )
  return render(<DemoContext.Provider value={demo}>{tree}</DemoContext.Provider>)
}
const nav = () => screen.getByRole('navigation', { name: '메뉴' })
const strip = () => within(nav()).getAllByRole('link').map((a) => a.getAttribute('href'))
const more = () => within(nav()).queryByRole('button', { name: /더보기/ })
async function panel() {
  const before = strip()
  await userEvent.setup().click(more()!)
  return strip().filter((href) => !before.includes(href))
}

beforeEach(() => {
  pathname.mockReturnValue('/dashboard')
  router.replace.mockReset()
})
afterEach(cleanup)

describe('AC-14009.5 메뉴', () => {
  it('AC-14009.5·AC-16901.3: 꺼 둔 탭이 탭 띠에 없고 나머지는 묶음 차례 그대로다(공지사항 · 내 일정도 숨긴다 — 공지 자리는 고시·공지만)', () => {
    shell(['/claim', '/schedule', '/cashbook', '/announce'])
    expect(strip()).toEqual(['/dashboard', '/stats', '/patients', '/calendar', '/sunap', '/erp', '/worklog', '/mediai', '/notices'])
  })

  it('AC-14009.5·AC-16904.3: [더보기] 판에서도 빠진다(자료실 · 설정도 숨긴다)', async () => {
    shell(['/staff', '/library', '/settings'])
    expect(await panel()).toEqual(['/inventory', '/contacts', '/forms', '/ai-report'])
  })

  it('AC-14009.5: 모두 끄면 대시보드만 남고 [더보기]도 없다', () => {
    shell(hiddenDemoTabs([]))
    expect(strip()).toEqual(['/dashboard'])
    expect(more()).toBeNull()
    expect(screen.getByText('본문')).toBeTruthy()
  })

  it('AC-14009.5: 하나도 끄지 않으면 로그인한 원장의 메뉴와 같다', async () => {
    shell([])
    const demo = [strip(), await panel()]
    cleanup()
    shell([], false)
    expect(demo).toEqual([strip(), await panel()])
  })

  it('AC-14009.5·AC-16902.1: 로그인한 사람의 메뉴는 그대로다 — 자료실 · 공지사항은 늘 보인다(공지사항은 공지 자리에 남아, 고시·공지까지 숨기면 공지가 /announce로 간다)', async () => {
    shell(['/announce', '/library'], false)
    expect(strip()).toContain('/notices')
    expect(within(nav()).getByRole('link', { name: '공지' }).getAttribute('href')).toBe('/notices')
    expect(await panel()).toContain('/library')
    cleanup()
    shell(['/notices', '/announce', '/library'], false)
    expect(strip()).toContain('/announce')
    expect(within(nav()).getByRole('link', { name: '공지' }).getAttribute('href')).toBe('/announce')
  })
})

describe('AC-14009.5 주소 막기', () => {
  it.each<[string, MenuPath]>([
    ['/stats', '/stats'],
    ['/staff/leave', '/staff'],
    ['/schedule', '/schedule'],
    ['/announce', '/announce'],
    ['/library', '/library'],
    ['/settings/google-calendar', '/settings'],
    ['/claim/setup', '/settings'],
  ])('AC-14009.5: %s를 열면(끈 탭 %s) 본문을 그리지 않고 대시보드로 간다', (path, tab) => {
    pathname.mockReturnValue(path)
    shell([tab])
    expect(screen.queryByText('본문')).toBeNull()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
  })

  it('AC-14009.5: 끄지 않은 탭과 대시보드는 그대로 열린다', () => {
    for (const path of ['/dashboard', '/claim', '/library']) {
      pathname.mockReturnValue(path)
      shell(['/settings', '/stats'])
      expect(screen.getByText('본문'), path).toBeTruthy()
      cleanup()
    }
    expect(router.replace).not.toHaveBeenCalled()
  })
})

describe('AC-14009.5 대시보드 기능 목차', () => {
  const index = (hidden: readonly MenuPath[], demo: boolean) => {
    const html = renderToStaticMarkup(
      <DemoContext.Provider value={demo}>
        <HiddenTabsProvider hidden={hidden}>
          <BitDashboard today="2026-12-14" initial={{ kind: 'none' }} />
        </HiddenTabsProvider>
      </DemoContext.Provider>,
    )
    const list = new DOMParser().parseFromString(html, 'text/html').querySelector('ul[aria-label="기능"]')
    return [...(list?.querySelectorAll('a') ?? [])].map((a) => a.getAttribute('href'))
  }

  it('AC-14009.5: 체험판이면 꺼 둔 탭의 칸이 대시보드 목차에도 없다', () => {
    const all = index([], true)
    expect(all).toContain('/stats')
    expect(index(['/stats', '/settings'], true)).toEqual(all.filter((href) => href !== '/stats' && href !== '/settings'))
  })

  it('AC-14009.5: 로그인한 사람의 목차는 관리자만 보는 탭이 있어도 지금 그대로다', () => {
    expect(index(['/stats', '/settings'], false)).toEqual(index([], false))
  })
})
