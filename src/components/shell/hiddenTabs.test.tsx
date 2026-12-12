// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from './AppShell'
import { ANNOUNCE_TAB, LIBRARY_TAB, MORE_MENU, PRIMARY_MENU, type MenuPath } from './menu'
import { useHiddenTabs } from './role'
import { TabBar } from './TabBar'
import { TabGate } from './TabGate'

// 관리자만 보는 탭 — 메뉴에서 빼기 (multi-admin REQ-7706 AC-7706.3, design.md '앱 틀'·기본값 23, ADR-042).
// 숨긴 탭은 탭 띠(원장 주요 메뉴·데스크 네 탭)와 [더보기] 판에서 빠지고 판 머리 수는 보이는 항목 수다. 대시보드·설정·[가입 승인]은 그대로.
// 숨김이 없거나 빈 목록이면 지금 앱 틀과 같고 TabGate를 그리지 않는다(지금 시험들이 useRouter 흉내 없이 AppShell을 그린다)

const { pathname, router, unreadCount } = vi.hoisted(() => ({
  pathname: vi.fn(() => '/dashboard'),
  router: { replace: vi.fn() },
  unreadCount: vi.fn(async (): Promise<number | 'failed'> => 'failed'),
}))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => router }))
// 탭 숫자(NoticeBadge)가 읽는 안 읽은 수 — 실제 Supabase에 붙지 않는다(실패 = 아무것도 그리지 않음)
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))
// 진짜 TabGate를 감싸 앱 틀이 그렸는지·무엇을 넘겼는지만 본다
vi.mock('./TabGate', async (importOriginal) => {
  const real = await importOriginal<typeof import('./TabGate')>()
  return { ...real, TabGate: vi.fn(real.TabGate) }
})
const tabGate = vi.mocked(TabGate)

beforeEach(() => {
  pathname.mockReturnValue('/dashboard')
  router.replace.mockReset()
  unreadCount.mockClear()
  tabGate.mockClear()
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true, writable: true })
})
afterEach(() => {
  cleanup()
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

const nav = () => screen.getByRole('navigation', { name: '메뉴' })
const strip = () => (nav().firstElementChild as HTMLElement).firstElementChild as HTMLElement
const stripLinks = () => Array.from(strip().querySelectorAll<HTMLAnchorElement>('a'))
const stripLabels = () => stripLinks().map((a) => a.querySelector('span[data-label]')?.textContent)
const moreButton = () => within(nav()).getByRole('button', { name: /^더보기/ })
const panel = () => {
  const id = moreButton().getAttribute('aria-controls')
  return id ? (document.getElementById(id) as HTMLElement) : null
}
const panelLabels = () => within(panel() as HTMLElement).getAllByRole('link').map((a) => a.firstElementChild?.textContent)
const openMore = async () => {
  await userEvent.setup().click(moreButton())
  expect(panel()).not.toBeNull()
}
// 열린 판 머리의 "다른 메뉴 {n}개"
const panelHead = () => (panel() as HTMLElement).querySelector('p') as HTMLElement

// 원장 탭 띠에는 카톡알림이 없다 — 환자 탭 도구 줄에 있다(kakao-alimtalk AC-11301.1)
const PRIMARY = PRIMARY_MENU.map((m) => m.label).filter((label) => label !== '카톡알림')
// 원장·관리자 탭 띠: 주요 메뉴 여덟 + 맨 끝 공지사항(MENU 밖 ANNOUNCE_TAB — 숨기지 않는 탭, announce AC-2759.2)
// schedule AC-10111.2: 예약 다음·공지사항 앞에 일정(MENU 밖 SCHEDULE_TAB — 관리자만 보는 탭 목록 밖이라 숨김에 들지 않음)
// erp-tab AC-11409.1: 일정 다음·공지사항 앞에 ERP 마감(MENU 밖 ERP_TAB — 일정과 달리 관리자만 보는 탭 목록에는 든다, AC-11409.4)
const STRIP = [...PRIMARY, '일정', 'ERP 마감', ANNOUNCE_TAB.label]
// [더보기] 판(숨김 없음): MORE_MENU 차례에서 설정 바로 앞에 자료실(MENU 밖 LIBRARY_TAB — 숨기지 않는 탭, library AC-8108.2)
const MORE = MORE_MENU.flatMap((m) => (m.path === '/settings' ? [LIBRARY_TAB.label, m.label] : [m.label]))
const ALL_TAB_ACCESS: MenuPath[] = ['/stats', '/claim', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/kakao', '/erp', '/ai-report', '/forms', '/staff', '/inventory', '/contacts']

describe('AC-7706.3 TabBar hidden — 원장 탭 띠', () => {
  it('AC-7706.3·AC-2759.2·AC-10111.2·AC-11409.1: 숨긴 주요 메뉴(통계·청구)는 탭 띠에 없고 나머지는 MENU 차례·href 그대로다(일정·ERP 마감·맨 끝 공지사항은 남는다)', () => {
    render(<TabBar hidden={['/stats', '/claim']} />)
    // schedule AC-10111.2·erp-tab AC-11409.1: 예약 다음에 일정·ERP 마감이 낀다
    expect(stripLabels()).toEqual(['대시보드', '고시·공지', '환자', '업무일지', '수납일지', '예약', '일정', 'ERP 마감', '공지사항'])
    expect(stripLinks().map((a) => a.getAttribute('href'))).toEqual(['/dashboard', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/schedule', '/erp', '/announce'])
    expect(within(nav()).queryByText('통계')).toBeNull()
    expect(within(nav()).queryByText('청구')).toBeNull()
  })

  it.each([false, true])('AC-11301.1: 환자 탭이 숨겨진 원장(관리자 %s)은 카톡알림이 맨 위 탭(예약 다음·일정 앞, /kakao) 그대로이고 /kakao에서 지금 탭이다. [더보기]에는 없다', async (isAdmin) => {
    pathname.mockReturnValue('/kakao')
    render(<TabBar isAdmin={isAdmin} hidden={['/patients']} />)
    expect(stripLabels()).toEqual(['대시보드', '통계', '청구', '고시·공지', '업무일지', '수납일지', '예약', '카톡알림', '일정', 'ERP 마감', '공지사항'])
    const link = stripLinks().find((a) => a.getAttribute('href') === '/kakao')
    expect(link?.getAttribute('aria-current')).toBe('page')
    await openMore()
    expect(panelLabels()).not.toContain('카톡알림')
  })

  it('AC-11301.1: 환자 탭과 카톡알림이 모두 숨겨진 원장과, 카톡알림만 숨겨진 원장은 맨 위에도 [더보기]에도 카톡알림이 없다', async () => {
    for (const hidden of [['/patients', '/kakao'], ['/kakao']] as MenuPath[][]) {
      render(<TabBar hidden={hidden} />)
      expect(stripLabels(), hidden.join()).not.toContain('카톡알림')
      expect(stripLabels(), hidden.join()).toContain('예약')
      await openMore()
      expect(panelLabels(), hidden.join()).toEqual(MORE)
      cleanup()
    }
  })

  it('AC-7706.3: 고시·공지를 숨기면 그 탭도 탭 숫자(NoticeBadge)도 없다', async () => {
    unreadCount.mockResolvedValue(3)
    render(<TabBar hidden={['/notices']} />)
    await act(async () => {})
    expect(stripLabels()).not.toContain('고시·공지')
    expect(within(nav()).queryByText(/안 읽은 관련 글/)).toBeNull()
  })

  it('AC-7706.3·AC-8108.2·AC-2759.2·AC-10111.2·AC-11409.4: 14개 탭을 모두 숨겨도 대시보드·일정·공지사항은 탭 띠에, 자료실·설정은 [더보기] 판에 있다(판 머리 "다른 메뉴 2개")', async () => {
    render(<TabBar hidden={ALL_TAB_ACCESS} />)
    // schedule AC-10111.2: 일정은 관리자만 보는 탭 목록 밖이라 남는다(ERP 마감은 목록에 들어 빠진다, erp-tab AC-11409.4)
    expect(stripLabels()).toEqual(['대시보드', '일정', '공지사항'])
    await openMore()
    expect(panelLabels()).toEqual(['자료실', '설정'])
    expect(within(panelHead()).getByText('다른 메뉴 2개')).toBeTruthy()
  })
})

describe('AC-7706.3 MoreMenu hidden — [더보기] 판', () => {
  it('AC-7706.3·AC-8108.2: 숨긴 탭(직원·주소록)은 판 목록에 없고 판 머리 수는 보이는 항목 수(5)다. 나머지는 MORE_MENU 차례·href 그대로이고 자료실은 설정 앞에 남는다', async () => {
    render(<TabBar hidden={['/staff', '/contacts']} />)
    await openMore()
    expect(panelLabels()).toEqual(['AI 리포트', '서식', '재고', '자료실', '설정'])
    expect(within(panel() as HTMLElement).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/ai-report', '/forms', '/inventory', '/library', '/settings'])
    expect(panelHead().textContent).toBe('다른 메뉴 5개')
    // 판 안 링크 모양은 숨김이 없을 때와 같다
    for (const a of within(panel() as HTMLElement).getAllByRole('link')) expect(a.getAttribute('class')).toContain('h-11')
  })

  it('AC-7706.3·AC-8108.2: 주요 메뉴만 숨기면 판 목록·머리 수는 지금 그대로(다른 메뉴 7개)', async () => {
    render(<TabBar hidden={['/stats']} />)
    await openMore()
    expect(panelLabels()).toEqual(MORE)
    expect(panelHead().textContent).toBe(`다른 메뉴 ${MORE.length}개`)
  })

  it('AC-7706.3: 지금 주소가 숨긴 판 항목(/staff)이면 [더보기] 단추는 "더보기"(지금 탭 표시 없음)이고 판에 그 항목이 없다', async () => {
    pathname.mockReturnValue('/staff')
    render(<TabBar hidden={['/staff']} />)
    expect(moreButton().textContent).toBe('더보기')
    await openMore()
    expect(panelLabels()).not.toContain('직원')
    expect((panel() as HTMLElement).querySelectorAll('[aria-current]')).toHaveLength(0)
  })

  it('AC-7706.3: 숨기지 않은 판 항목 주소(/inventory)면 지금처럼 "더보기 · 재고"이고 판 안 그 링크가 aria-current다', async () => {
    pathname.mockReturnValue('/inventory')
    render(<TabBar hidden={['/staff']} />)
    expect(moreButton().textContent).toBe('더보기 · 재고')
    await openMore()
    const current = within(panel() as HTMLElement)
      .getAllByRole('link')
      .filter((a) => a.getAttribute('aria-current') === 'page')
    expect(current.map((a) => a.firstElementChild?.textContent)).toEqual(['재고'])
  })
})

describe('AC-7706.3 데스크 탭 띠 hidden', () => {
  it('AC-7706.3·AC-8108.3: 데스크 — 숨긴 데스크 탭(업무일지)은 탭 띠에 없고 나머지(수납일지·예약·자료실)는 차례 그대로, [더보기]는 없다', () => {
    pathname.mockReturnValue('/sunap')
    render(<TabBar desk hidden={['/worklog']} />)
    expect(stripLabels()).toEqual(['수납일지', '예약', '카톡알림', '자료실'])
    expect(within(nav()).queryByRole('button', { name: /^더보기/ })).toBeNull()
  })

  it('AC-7706.3·AC-8108.3: 데스크 — 데스크 밖 탭만 숨기면 네 탭 그대로', () => {
    pathname.mockReturnValue('/sunap')
    render(<TabBar desk hidden={['/stats', '/staff']} />)
    expect(stripLabels()).toEqual(['업무일지', '수납일지', '예약', '카톡알림', '자료실'])
  })

  it('AC-2759.4: 데스크 — 숨김이 있어도 없어도 탭 띠에 공지사항이 없다', () => {
    pathname.mockReturnValue('/sunap')
    for (const hidden of [[], ['/worklog'], ALL_TAB_ACCESS] as MenuPath[][]) {
      render(<TabBar desk hidden={hidden} />)
      expect(stripLabels(), hidden.join()).not.toContain('공지사항')
      expect(nav().querySelector('a[href="/announce"]'), hidden.join()).toBeNull()
      cleanup()
    }
  })

  it('AC-8108.3: 데스크 — 세 데스크 탭을 모두 숨겨도 자료실 탭은 남는다(href /library)', () => {
    pathname.mockReturnValue('/library')
    render(<TabBar desk hidden={ALL_TAB_ACCESS} />)
    expect(stripLabels()).toEqual(['자료실'])
    expect(stripLinks().map((a) => a.getAttribute('href'))).toEqual(['/library'])
    expect(stripLinks()[0]!.getAttribute('aria-current')).toBe('page')
  })
})

describe('AC-7706.3 숨김이 없으면 지금과 같다', () => {
  // 판 id(useId)는 그릴 때마다 다를 수 있다 → 견줄 때만 지운다
  const withoutIds = (html: string) => html.replace(/ (id|aria-controls)="[^"]*"/g, '')

  it('AC-7706.3: TabBar — hidden이 없을 때와 빈 목록일 때 탭 띠의 글자·차례·클래스가 같다(원장·데스크)', () => {
    expect(renderToStaticMarkup(<TabBar hidden={[]} />)).toBe(renderToStaticMarkup(<TabBar />))
    pathname.mockReturnValue('/sunap')
    expect(renderToStaticMarkup(<TabBar desk hidden={[]} />)).toBe(renderToStaticMarkup(<TabBar desk />))
    render(<TabBar hidden={[]} />)
    expect(stripLabels()).toEqual(STRIP)
  })

  it('AC-7706.3: [더보기] 판 — hidden이 없을 때와 빈 목록일 때 판(머리 수·목록·클래스)이 같다', async () => {
    pathname.mockReturnValue('/settings')
    const { unmount } = render(<TabBar />)
    await openMore()
    const before = withoutIds((panel() as HTMLElement).outerHTML)
    const buttonBefore = withoutIds(moreButton().outerHTML)
    unmount()
    render(<TabBar hidden={[]} />)
    await openMore()
    expect(withoutIds((panel() as HTMLElement).outerHTML)).toBe(before)
    expect(withoutIds(moreButton().outerHTML)).toBe(buttonBefore)
    expect(panelLabels()).toEqual(MORE)
    expect(panelHead().textContent).toContain(`다른 메뉴 ${MORE.length}개`)
  })
})

describe('AC-7706.3 AppShell hiddenTabs', () => {
  const shell = (props: { hiddenTabs?: readonly MenuPath[]; isAdmin?: boolean; desk?: boolean } = {}) => (
    <AppShell hospitalName="가나 정형외과의원" email="manager@example.com" isAdmin={props.isAdmin ?? false} desk={props.desk} hiddenTabs={props.hiddenTabs}>
      <h1>페이지</h1>
    </AppShell>
  )

  it('AC-7706.3: 숨긴 탭이 없거나(prop 없음) 빈 목록이면 TabGate를 그리지 않고 앱 틀이 지금과 같다(원장·데스크)', () => {
    for (const desk of [false, true]) {
      pathname.mockReturnValue(desk ? '/sunap' : '/dashboard')
      const plain = render(shell({ desk }))
      const before = withoutTime(plain.container.innerHTML)
      plain.unmount()
      const empty = render(shell({ desk, hiddenTabs: [] }))
      expect(withoutTime(empty.container.innerHTML), String(desk)).toBe(before)
      empty.unmount()
    }
    expect(tabGate).not.toHaveBeenCalled()
  })

  it('AC-7706.3: 숨긴 탭이 있으면 TabGate가 본문을 감싸고(숨긴 탭을 넘김) 탭 띠에서 그 탭이 빠진다', () => {
    render(shell({ hiddenTabs: ['/stats'] }))
    expect(tabGate).toHaveBeenCalled()
    expect(tabGate.mock.calls[0]![0]).toMatchObject({ hidden: ['/stats'] })
    expect(stripLabels()).not.toContain('통계')
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('페이지')
  })

  it.each([false, true])('AC-11301.1: 본문은 이 계정에게 숨긴 탭 목록을 안다(useHiddenTabs, 데스크 %s) — 숨김이 없으면 빈 목록이고, 앱 틀 밖도 빈 목록이다', (desk) => {
    const seen: (readonly MenuPath[])[] = []
    const Probe = () => {
      seen.push(useHiddenTabs())
      return null
    }
    pathname.mockReturnValue('/worklog')
    for (const hiddenTabs of [undefined, [], ['/stats', '/kakao']] as (MenuPath[] | undefined)[]) {
      render(
        <AppShell hospitalName="가나 정형외과의원" email="manager@example.com" isAdmin={false} desk={desk} hiddenTabs={hiddenTabs}>
          <Probe />
        </AppShell>,
      )
      expect(seen.at(-1), String(hiddenTabs)).toEqual(hiddenTabs ?? [])
      cleanup()
    }
    render(<Probe />)
    expect(seen.at(-1)).toEqual([])
  })

  it('AC-7706.3·AC-8108.3: 데스크 — 숨긴 탭이 데스크 탭 띠에서 빠진다(자료실은 남는다)', () => {
    pathname.mockReturnValue('/worklog')
    render(shell({ desk: true, hiddenTabs: ['/sunap'] }))
    expect(stripLabels()).toEqual(['업무일지', '예약', '카톡알림', '자료실'])
  })

  it('AC-8108.2: 숨긴 탭이 있는 원장 앱 틀도 [더보기] 판에 자료실이 있고 /library 본문을 그린다(TabGate가 돌려보내지 않는다)', async () => {
    pathname.mockReturnValue('/library')
    render(shell({ hiddenTabs: ALL_TAB_ACCESS }))
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('페이지')
    expect(router.replace).not.toHaveBeenCalled()
    expect(moreButton().textContent).toBe('더보기 · 자료실')
    await openMore()
    expect(panelLabels()).toEqual(['자료실', '설정'])
  })

  it('AC-2759.2·AC-10111.2: 숨긴 탭이 있는 원장 앱 틀도 /announce 본문을 그린다(TabGate가 돌려보내지 않는다) — 탭 띠 끝 공지사항이 지금 탭이다', () => {
    pathname.mockReturnValue('/announce')
    render(shell({ hiddenTabs: ALL_TAB_ACCESS }))
    expect(tabGate).toHaveBeenCalled()
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('페이지')
    expect(router.replace).not.toHaveBeenCalled()
    // schedule AC-10111.2: 대시보드와 공지사항 사이에 일정이 남아 공지사항은 셋째다(ERP 마감은 빠진다, erp-tab AC-11409.4)
    expect(stripLabels()).toEqual(['대시보드', '일정', '공지사항'])
    expect(stripLinks()[2]!.getAttribute('href')).toBe('/announce')
    expect(stripLinks()[2]!.getAttribute('aria-current')).toBe('page')
    expect(moreButton().textContent).toBe('더보기')
  })

  it('AC-7706.3: 숨긴 탭이 있어도 계정 메뉴의 [가입 승인](관리자)은 그대로다', async () => {
    render(shell({ isAdmin: true, hiddenTabs: ALL_TAB_ACCESS }))
    const user = userEvent.setup()
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: /manager@example\.com/ }))
    const item = screen.getByRole('menuitem', { name: '가입 승인' })
    expect(item.getAttribute('href')).toBe('/admin')
    // schedule AC-10111.2: 일정도 남는다(ERP 마감은 빠진다, erp-tab AC-11409.4)
    expect(stripLabels()).toEqual(['대시보드', '일정', '공지사항'])
  })
})

// 시계(KstClock)는 그릴 때의 한국 시각이라 두 번 그리는 사이에 바뀔 수 있다 → 견줄 때만 시각 글자를 지운다
function withoutTime(html: string) {
  return html.replace(/<time\b[^>]*>[\s\S]*?<\/time>/g, '<time></time>').replace(/ (id|aria-controls)="[^"]*"/g, '')
}
