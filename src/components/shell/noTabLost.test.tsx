// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { AppShell } from './AppShell'
import type { MenuPath } from './menu'
import { NoticeSwitch } from './NoticeSwitch'

// 빠지는 것이 없다 (specs/tab-tidy REQ-16905 AC-16905.1, design.md '시험 전략').
// 경우 일곱마다 바뀌기 전(이 기능 전 TabBar · MoreMenu 코드) 탭 띠와 [더보기] 판으로 갈 수 있던 주소를 글자로 적어 두고,
// 바뀐 뒤 앱 틀(AppShell)이 그린 탭 띠 + [더보기] 판 + 공지 안 메뉴(고시·공지 · 공지사항 화면 위)로 갈 수 있는 주소와 견준다 — 빠진 것 0 · 새로 생긴 것 0.
// 바뀌기 전 주소는 옛 코드로 셈한 값이다(옛 탭 띠: 대시보드 · 통계 · 청구 · 고시·공지 · 환자 · 업무일지 · 수납일지 · 예약 · 일정 · MediAi · ERP 마감 · 수입지출 · 공지사항(+ 관리자 컨설팅),
// 옛 판: AI 리포트 · 서식 · 직원 · 재고 · 주소록 (+ 관리자 입지 분석 · 컨설팅) · 자료실 · 설정, 데스크: 업무일지 · 수납일지 · 예약 · 카톡알림 · 자료실 — [더보기] 없음).
// 의원 이름 · 메일은 지어낸 값이다. 실제 Supabase에 붙지 않는다
vi.setConfig({ testTimeout: 60_000 })

const { pathname, router } = vi.hoisted(() => ({
  pathname: vi.fn(() => '/dashboard'),
  router: { replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() },
}))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => router }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))
vi.mock('@/lib/auth/adminView', () => ({ listViewHospitals: vi.fn(async () => []), startAdminView: vi.fn(), stopAdminView: vi.fn() }))

const VIEWING = { hospitalId: '22222222-2222-4222-8222-222222222222', name: '다라 정형외과의원' }

type Case = {
  name: string
  isAdmin: boolean
  desk?: boolean
  demo?: boolean
  viewing?: boolean
  hidden: readonly MenuPath[]
  /** 바뀌기 전 탭 띠로 갈 수 있던 주소(옛 차례) */
  beforeStrip: readonly string[]
  /** 바뀌기 전 [더보기] 판으로 갈 수 있던 주소(옛 차례, 데스크는 판이 없다) */
  beforeMore: readonly string[]
}

const CASES: readonly Case[] = [
  {
    name: '원장 · 숨김 없음',
    isAdmin: false,
    hidden: [],
    beforeStrip: ['/dashboard', '/stats', '/claim', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/schedule', '/mediai', '/erp', '/cashbook', '/announce'],
    beforeMore: ['/ai-report', '/forms', '/staff', '/inventory', '/contacts', '/library', '/settings'],
  },
  {
    name: '원장 · 관리자만 보는 탭 숨김(고시·공지 · 수납일지 · ERP 마감 · 수입지출 · 카톡알림 · 직원)',
    isAdmin: false,
    hidden: ['/notices', '/sunap', '/erp', '/cashbook', '/kakao', '/staff'],
    beforeStrip: ['/dashboard', '/stats', '/claim', '/patients', '/worklog', '/calendar', '/schedule', '/mediai', '/announce'],
    beforeMore: ['/ai-report', '/forms', '/inventory', '/contacts', '/library', '/settings'],
  },
  {
    name: '원장 · 체험판에서 끈 탭(공지사항 · 자료실 · 수입지출 · 서식 · 일정)',
    isAdmin: false,
    demo: true,
    hidden: ['/announce', '/library', '/cashbook', '/forms', '/schedule'],
    beforeStrip: ['/dashboard', '/stats', '/claim', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/mediai', '/erp'],
    beforeMore: ['/ai-report', '/staff', '/inventory', '/contacts', '/settings'],
  },
  {
    name: '관리자 · 숨김 없음',
    isAdmin: true,
    hidden: [],
    beforeStrip: ['/dashboard', '/stats', '/claim', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/schedule', '/mediai', '/erp', '/cashbook', '/announce', '/consulting'],
    beforeMore: ['/ai-report', '/forms', '/staff', '/inventory', '/contacts', '/location', '/consulting', '/library', '/settings'],
  },
  {
    name: '관리자 · 다른 의원 보는 중',
    isAdmin: true,
    viewing: true,
    hidden: [],
    beforeStrip: ['/dashboard', '/stats', '/notices', '/worklog', '/sunap', '/announce', '/consulting'],
    beforeMore: ['/ai-report', '/forms', '/staff', '/inventory', '/contacts', '/location', '/consulting', '/library', '/settings'],
  },
  {
    name: '데스크 · 숨김 없음',
    isAdmin: false,
    desk: true,
    hidden: [],
    beforeStrip: ['/worklog', '/sunap', '/calendar', '/kakao', '/library'],
    beforeMore: [],
  },
  {
    name: '데스크 · 관리자만 보는 탭 숨김(예약 · 카톡알림)',
    isAdmin: false,
    desk: true,
    hidden: ['/calendar', '/kakao'],
    beforeStrip: ['/worklog', '/sunap', '/library'],
    beforeMore: [],
  },
]

const sorted = (hrefs: Iterable<string>) => [...new Set(hrefs)].sort()

function mount(c: Case, path: string, body: ReactNode) {
  pathname.mockReturnValue(path)
  const shell = (
    <AppShell hospitalName="가나 정형외과의원" email="manager@example.com" isAdmin={c.isAdmin} desk={c.desk} hiddenTabs={c.hidden} viewing={c.viewing ? VIEWING : null}>
      {body}
    </AppShell>
  )
  return render(<DemoContext.Provider value={c.demo ?? false}>{shell}</DemoContext.Provider>)
}

const navHrefs = (name: string) => {
  const nav = screen.queryByRole('navigation', { name })
  return nav ? within(nav).queryAllByRole('link').map((a) => a.getAttribute('href') ?? '') : []
}

/** 바뀐 뒤 갈 수 있는 주소: 탭 띠 + [더보기] 판(열어서) + 고시·공지 · 공지사항 화면 위 공지 안 메뉴 */
async function reachableAfter(c: Case) {
  const found: string[] = []
  mount(c, c.desk ? '/sunap' : '/dashboard', <p>본문</p>)
  found.push(...navHrefs('메뉴'))
  const more = within(screen.getByRole('navigation', { name: '메뉴' })).queryByRole('button', { name: /^더보기/ })
  if (more) {
    await userEvent.setup().click(more)
    found.push(...navHrefs('메뉴'))
  }
  cleanup()
  // 안 메뉴는 두 화면 위에 놓인다 — 그 화면을 막는 계정(데스크 · 숨김)에서는 본문이 그려지지 않아 안 메뉴도 없다
  for (const at of ['/notices', '/announce']) {
    mount(c, at, <NoticeSwitch />)
    found.push(...navHrefs('공지 안 메뉴'))
    cleanup()
  }
  return sorted(found)
}

beforeEach(() => {
  router.replace.mockReset()
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true, writable: true })
})
afterEach(() => {
  cleanup()
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

describe('빠지는 것이 없다 (AC-16905.1)', () => {
  it('AC-16905.1: 경우는 일곱이다 — 원장 셋 · 관리자 둘 · 데스크 둘', () => {
    expect(CASES).toHaveLength(7)
    expect(CASES.filter((c) => !c.isAdmin && !c.desk)).toHaveLength(3)
    expect(CASES.filter((c) => c.isAdmin)).toHaveLength(2)
    expect(CASES.filter((c) => c.desk)).toHaveLength(2)
  })

  it.each(CASES.map((c) => [c.name, c] as const))('AC-16905.1: %s — 바뀌기 전 탭 띠 · [더보기] 판 주소와 바뀐 뒤 탭 띠 · [더보기] 판 · 공지 안 메뉴 주소가 같다(빠진 것 0 · 새로 생긴 것 0)', async (_name, c) => {
    const before = sorted([...c.beforeStrip, ...c.beforeMore])
    const after = await reachableAfter(c)
    expect(after.filter((href) => !before.includes(href)), '새로 생긴 주소').toEqual([])
    expect(before.filter((href) => !after.includes(href)), '빠진 주소').toEqual([])
    expect(after).toEqual(before)
  })

  it('AC-16905.1: 고시·공지 · 공지사항이 둘 다 보이는 경우에는 공지사항(/announce)으로 가는 길이 공지 안 메뉴에 있다(탭 띠의 공지 자리는 /notices)', async () => {
    const c = CASES[0]!
    mount(c, '/dashboard', <p>본문</p>)
    expect(navHrefs('메뉴')).not.toContain('/announce')
    cleanup()
    mount(c, '/notices', <NoticeSwitch />)
    expect(navHrefs('공지 안 메뉴')).toEqual(['/notices', '/announce'])
  })
})
