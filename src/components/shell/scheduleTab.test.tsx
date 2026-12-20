// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from './AppShell'
import { DeskGate } from './DeskGate'
import * as menuModule from './menu'
import {
  DESK_MENU,
  DESK_TABS,
  MENU,
  MORE_MENU,
  PRIMARY_MENU,
  TAB_ACCESS_MENU,
  adminOnlyTabs,
  currentMenuLabel,
  deskHomeOf,
  isDeskPath,
  isHiddenPath,
  type MenuItem,
  type MenuPath,
} from './menu'
import { TabBar } from './TabBar'
import { VIEW_HIDDEN_TABS, isViewBlockedPath } from './viewPaths'

// 일정 탭 자리 · 막기 (specs/schedule REQ-10111 AC-10111.1~AC-10111.4, design.md 7절, 시안 docs/mockups/schedule ?s=month·more1024).
// 일정은 원장·관리자 자기 계정만 쓰는 탭이라 공지사항처럼 MENU 밖 상수 SCHEDULE_TAB 하나다 — 탭 띠에서 예약 바로 다음·공지사항 앞.
// 그 뒤 일정과 공지사항 사이에 MediAi(mediai AC-13007.1, MEDIAI_TAB)·ERP 마감(erp-tab AC-11409.1, ERP_TAB)·수입지출(cashbook AC-13501.1, CASHBOOK_TAB)이 끼었다 — 자리·막기는 mediaiTab.test.tsx·erpTab.test.tsx·cashbookTab.test.tsx가 본다
// 데스크는 탭이 없고 주소로 와도 DeskGate가 막는다. 관리자가 다른 의원을 보는 중이면 탭을 숨기고 ViewGate가 /dashboard로 돌린다(VIEW_HIDDEN_TABS).
// 실제 Supabase에 붙지 않는다. 의원 이름·메일은 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

const { pathname, router } = vi.hoisted(() => ({ pathname: vi.fn(() => '/dashboard'), router: { replace: vi.fn(), push: vi.fn() } }))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => router }))
// 탭 숫자(NoticeBadge)가 읽는 안 읽은 수 — 실패 = 아무것도 그리지 않음
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))
vi.mock('@/lib/auth/adminView', () => ({ listViewHospitals: vi.fn(async () => []), startAdminView: vi.fn(), stopAdminView: vi.fn() }))

const HOSPITAL = '가나 정형외과의원'
const EMAIL = 'manager@example.com'
const VIEWING = { hospitalId: '22222222-2222-4222-8222-222222222222', name: '다라 정형외과의원' }
const DESK_TITLE = '데스크 계정은 볼 수 없는 화면이에요'

const PRIMARY = ['대시보드', '통계', '청구', '고시·공지', '환자', '업무일지', '수납일지', '예약', '카톡알림']
// 원장·관리자 탭 띠(specs/tab-tidy AC-16901.1): 대시보드 · 통계 | 환자 · 예약 · 청구 | 수납일지 · 수입지출 · ERP 마감 | 업무일지 · 내 일정 · MediAi | 공지 — 열둘(카톡알림은 환자 탭 도구 줄, kakao-alimtalk AC-11301.1).
// 일정은 이름이 '내 일정'(AC-16903.1)이고 업무일지 묶음의 업무일지 다음 · MediAi 앞이다
const STRIP = ['대시보드', '통계', '환자', '예약', '청구', '수납일지', '수입지출', 'ERP 마감', '업무일지', '내 일정', 'MediAi', '공지']
const STRIP_HREFS = ['/dashboard', '/stats', '/patients', '/calendar', '/claim', '/sunap', '/cashbook', '/erp', '/worklog', '/schedule', '/mediai', '/notices']
// consulting AC-13201.1: 관리자에게만 공지 다음 맨 끝에 컨설팅(/consulting)이 하나 더 있다(칸막이 뒤, AC-16901.2)
const stripFor = (isAdmin: boolean) => (isAdmin ? [...STRIP, '컨설팅'] : STRIP)
const hrefsFor = (isAdmin: boolean) => (isAdmin ? [...STRIP_HREFS, '/consulting'] : STRIP_HREFS)
const DESK_STRIP = ['업무일지', '수납일지', '예약', '카톡알림', '자료실']
// 보는 중: 청구·환자·예약·카톡알림·내 일정·ERP 마감·MediAi·수입지출이 빠진다(빈 묶음은 사라지고 공지는 업무일지 다음, AC-16901.3)
// 보는 사람은 관리자라 맨 끝에 컨설팅이 있다(consulting AC-13201.1)
const VIEW_STRIP = ['대시보드', '통계', '수납일지', '업무일지', '공지', '컨설팅']
// [더보기] 판 묶음 차례(AC-16904.1·AC-16904.2)
const OWNER_MORE = ['직원', '재고', '주소록', '서식', 'AI 리포트', '자료실', '설정']
const ADMIN_MORE = ['직원', '재고', '주소록', '서식', 'AI 리포트', '입지 분석', '컨설팅', '자료실', '설정']
// '관리자만 보는 탭' 16개(MENU 차례에서 대시보드·설정을 빼고 카톡알림 다음에 MediAi·ERP 마감·수입지출, mediai AC-13007.2·erp-tab AC-11409.4·cashbook AC-13501.2)
const TAB_PATHS: MenuPath[] = ['/stats', '/claim', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/kakao', '/mediai', '/erp', '/cashbook', '/ai-report', '/forms', '/staff', '/inventory', '/contacts']

// SCHEDULE_TAB은 이 TASK가 menu.ts에 더한다 — 없을 때도 다른 시험이 이름 오류 없이 실패하도록 모듈에서 꺼낸다
const scheduleTab = () => (menuModule as unknown as Record<string, MenuItem | undefined>).SCHEDULE_TAB

beforeEach(() => {
  pathname.mockReturnValue('/dashboard')
  router.replace.mockReset()
  router.push.mockReset()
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
const scheduleLink = () => within(strip()).getByRole('link', { name: '내 일정' })
const moreButton = () => within(nav()).getByRole('button', { name: /^더보기/ })
const panel = () => {
  const id = moreButton().getAttribute('aria-controls')
  return id ? (document.getElementById(id) as HTMLElement) : null
}
const panelLabels = () => within(panel() as HTMLElement).getAllByRole('link').map((a) => a.firstElementChild?.textContent)
const mainHeading = () => within(screen.getByRole('main')).queryByRole('heading', { level: 1 })?.textContent ?? null

type ShellProps = Partial<Parameters<typeof AppShell>[0]>
const shell = (props: ShellProps = {}) => (
  <AppShell hospitalName={HOSPITAL} email={EMAIL} isAdmin={false} {...props}>
    <h1>일정 본문</h1>
  </AppShell>
)

describe('일정 탭 — menu.ts (schedule AC-10111.1)', () => {
  it("AC-10111.1·AC-16903.1: SCHEDULE_TAB = { label: '내 일정', path: '/schedule', href: '/schedule', ready: true, primary: false } 하나이고 MENU·PRIMARY_MENU·MORE_MENU·DESK_MENU·DESK_TABS·TAB_ACCESS_MENU 밖이다(그 목록들은 그대로)", () => {
    expect(scheduleTab()).toEqual({ label: '내 일정', path: '/schedule', href: '/schedule', ready: true, primary: false })
    for (const list of [MENU, PRIMARY_MENU, MORE_MENU, DESK_MENU, DESK_TABS, TAB_ACCESS_MENU]) {
      expect(list.map((m) => m.label as string)).not.toContain('내 일정')
      expect(list.map((m) => m.label as string)).not.toContain('일정')
      expect(list.map((m) => m.path as string)).not.toContain('/schedule')
      expect(list).not.toContain(scheduleTab())
    }
    expect(MENU).toHaveLength(15)
    expect(PRIMARY_MENU.map((m) => m.label)).toEqual(PRIMARY)
    expect(MORE_MENU.map((m) => m.label)).toEqual(['AI 리포트', '서식', '직원', '재고', '주소록', '설정'])
    expect(DESK_TABS.map((m) => m.label)).toEqual(DESK_STRIP)
    expect(TAB_ACCESS_MENU.map((m) => m.path)).toEqual(TAB_PATHS)
  })

  it("AC-10111.1·AC-16903.1: 지금 탭 — /schedule과 그 아래는 '내 일정'이고 /schedules·/schedule-x·/staff/schedule은 내 일정이 아니다(직원 근무표는 직원)", () => {
    expect(currentMenuLabel('/schedule')).toBe('내 일정')
    expect(currentMenuLabel('/schedule/x')).toBe('내 일정')
    for (const path of ['/schedules', '/schedule-x', '/schedulex']) expect(currentMenuLabel(path), path).toBeNull()
    expect(currentMenuLabel('/staff/schedule')).toBe('직원')
  })

  it('AC-10111.1: /schedule은 데스크 주소가 아니다(isDeskPath 거짓 — DeskGate가 막는다)', () => {
    for (const path of ['/schedule', '/schedule/x']) expect(isDeskPath(path), path).toBe(false)
  })

  it.each(['/schedule', '/schedule/x'])('AC-10111.1: isHiddenPath(%s, 어떤 숨김)은 거짓이다(일정 탭 자리는 관리자만 보는 탭 자리가 아니다)', (path) => {
    expect(isHiddenPath(path, [])).toBe(false)
    expect(isHiddenPath(path, TAB_PATHS)).toBe(false)
    expect(isHiddenPath(path, [...TAB_PATHS, '/dashboard', '/settings', '/library', '/announce', '/schedule'] as MenuPath[])).toBe(false)
  })

  it('AC-10111.1: adminOnlyTabs는 그대로다 — 줄이 없으면 16개 모두, /schedule 관리자만 줄이 와도 /schedule을 내지 않는다. 데스크 첫 화면도 그대로', () => {
    expect(adminOnlyTabs([])).toEqual(TAB_PATHS)
    const everyone = TAB_PATHS.map((path) => ({ path, adminOnly: false }))
    expect(adminOnlyTabs([...everyone, { path: '/schedule', adminOnly: true }])).toEqual([])
    expect(adminOnlyTabs([...everyone, { path: '/schedule', adminOnly: false }])).toEqual([])
    expect(deskHomeOf(['/schedule'] as MenuPath[])).toBe('/sunap')
  })
})

describe('일정 탭 — 원장·관리자 탭 띠 (schedule AC-10111.2)', () => {
  it.each([false, true])('AC-10111.2·AC-11409.1·AC-13007.1·AC-13501.1·AC-16901.1·AC-16903.1: 원장·관리자(관리자 %s) 탭 띠는 묶음 다섯(관리자는 맨 끝에 컨설팅 하나 더, consulting AC-13201.1) — 내 일정은 업무일지 바로 다음·MediAi 바로 앞(/schedule)이고 띠 다음이 [더보기]다. 지금 탭이 아니면 기본 모양, 숫자 없음', (isAdmin) => {
    render(<TabBar isAdmin={isAdmin} />)
    expect(stripLabels()).toEqual(stripFor(isAdmin))
    expect(stripLinks().map((a) => a.getAttribute('href'))).toEqual(hrefsFor(isAdmin))
    const link = scheduleLink()
    expect(link.getAttribute('href')).toBe('/schedule')
    expect(link.previousElementSibling).toBe(within(strip()).getByRole('link', { name: '업무일지' }))
    expect(link.nextElementSibling).toBe(within(strip()).getByRole('link', { name: 'MediAi' }))
    expect(link.hasAttribute('aria-current')).toBe(false)
    expect(link.getAttribute('class')).toBe(within(strip()).getByRole('link', { name: '청구' }).getAttribute('class'))
    expect(link.textContent).toBe('내 일정')
    expect(link.firstElementChild?.getAttribute('data-label')).toBe('내 일정')
    expect(strip().nextElementSibling).toBe(moreButton().parentElement)
    expect(moreButton().textContent).toBe('더보기')
  })

  it.each([
    [false, '/schedule', OWNER_MORE],
    [false, '/schedule/x', OWNER_MORE],
    [true, '/schedule', ADMIN_MORE],
  ] as const)('AC-10111.2·AC-16904.1: 관리자 %s가 %s에 있으면 탭 띠의 내 일정이 지금 탭(aria-current 하나)이고 [더보기]는 "더보기", 판은 그대로(원장 7·관리자 9, 일정 없음)', async (isAdmin, path, more) => {
    pathname.mockReturnValue(path)
    render(<TabBar isAdmin={isAdmin} />)
    expect(scheduleLink().getAttribute('aria-current')).toBe('page')
    expect(nav().querySelectorAll('[aria-current]')).toHaveLength(1)
    expect(moreButton().textContent).toBe('더보기')
    await userEvent.setup().click(moreButton())
    expect(panelLabels()).toEqual(more)
    expect((panel() as HTMLElement).textContent).toContain(`다른 메뉴 ${more.length}개`)
    expect((panel() as HTMLElement).textContent).not.toContain('일정')
    expect((panel() as HTMLElement).querySelectorAll('[aria-current]')).toHaveLength(0)
  })

  it('AC-10111.2·AC-11409.4·AC-16901.3: 관리자만 보는 탭으로 숨긴 탭이 있어도 내 일정은 남는다 — 예약을 숨기면 그 자리만 빠지고, 16개를 모두 숨기면 대시보드·내 일정·공지. [더보기] 판 수는 숨김 규칙 그대로', async () => {
    render(<TabBar hidden={['/calendar']} />)
    expect(stripLabels()).toEqual(['대시보드', '통계', '환자', '청구', '수납일지', '수입지출', 'ERP 마감', '업무일지', '내 일정', 'MediAi', '공지'])
    cleanup()
    render(<TabBar hidden={TAB_PATHS} />)
    expect(stripLabels()).toEqual(['대시보드', '내 일정', '공지'])
    expect(scheduleLink().getAttribute('href')).toBe('/schedule')
    await userEvent.setup().click(moreButton())
    expect(panelLabels()).toEqual(['자료실', '설정'])
  })

  it.each([false, true])('AC-10111.2·AC-16903.1: 원장·관리자(관리자 %s) 앱 틀은 /schedule에서 본문을 그대로 그리고(숨긴 탭이 있어도 TabGate가 돌려보내지 않음) 탭 띠의 내 일정이 지금 탭이다', (isAdmin) => {
    pathname.mockReturnValue('/schedule')
    for (const hiddenTabs of [[], TAB_PATHS] as MenuPath[][]) {
      render(shell({ isAdmin, hiddenTabs }))
      expect(mainHeading(), hiddenTabs.join()).toBe('일정 본문')
      expect(router.replace).not.toHaveBeenCalled()
      expect(stripLabels()).toContain('내 일정')
      expect(scheduleLink().getAttribute('aria-current')).toBe('page')
      cleanup()
    }
  })

  it('AC-10111.2·AC-11409.1·AC-13007.1·AC-16901.1: 원장 탭 띠 묶음(menu.ts OWNER_TAB_GROUPS)의 업무일지 묶음에 SCHEDULE_TAB이 있고, TabBar 소스는 그 묶음으로 띠를 그리며 누른 탭 찾기(TABS)에 SCHEDULE_TAB을 넣고, 늘 보이는 탭(NEVER_HIDDEN)에는 넣지 않는다. MoreMenu는 일정을 모른다', () => {
    expect(menuModule.OWNER_TAB_GROUPS[3]).toEqual([MENU.find((m) => m.path === '/worklog'), scheduleTab(), menuModule.MEDIAI_TAB])
    // 띠 칸 고르기(묶음 · 늘 보이는 탭)는 TabBar가 부르는 tabSlots.ts에 있다(ui-mockb AC-17202.6 — 맨 위 띠 채움과 같은 차례) → 두 소스를 함께 본다
    const bar = readFileSync(join(process.cwd(), 'src/components/shell/TabBar.tsx'), 'utf8')
    expect(bar).toMatch(/import \{[^}]*\bstripGroups\b[^}]*\} from '\.\/tabSlots'/)
    const src = `${bar}\n${readFileSync(join(process.cwd(), 'src/components/shell/tabSlots.ts'), 'utf8')}`
    expect(src).toMatch(/\(isAdmin \? ADMIN_TAB_GROUPS : OWNER_TAB_GROUPS\)/)
    expect(src).toMatch(/const TABS = \[[^\]]*\bSCHEDULE_TAB\b[^\]]*\]/)
    const neverHidden = /const NEVER_HIDDEN = \[([^\]]*)\]/.exec(src)?.[1]
    expect(neverHidden).toBeDefined()
    expect(neverHidden).not.toContain('SCHEDULE_TAB')
    const more = readFileSync(join(process.cwd(), 'src/components/shell/MoreMenu.tsx'), 'utf8')
    expect(more).not.toMatch(/SCHEDULE|일정|\/schedule/)
  })
})

describe('일정 탭 — 데스크 (schedule AC-10111.3)', () => {
  it('AC-10111.3: 데스크 탭 띠는 다섯 그대로(업무일지·수납일지·예약·카톡알림·자료실) — 숨김이 있어도 없어도 일정 탭이 없다. /schedule에서는 지금 탭이 없다', () => {
    for (const path of ['/sunap', '/schedule']) {
      for (const hidden of [[], ['/worklog'], TAB_PATHS] as MenuPath[][]) {
        pathname.mockReturnValue(path)
        render(<TabBar desk hidden={hidden} />)
        const labels = stripLabels()
        if (hidden.length === 0) expect(labels, path).toEqual(DESK_STRIP)
        expect(labels, `${path} ${hidden.join()}`).not.toContain('일정')
        expect(labels, `${path} ${hidden.join()}`).not.toContain('내 일정')
        expect(nav().querySelector('a[href="/schedule"]'), `${path} ${hidden.join()}`).toBeNull()
        if (path === '/schedule') expect(nav().querySelectorAll('[aria-current]')).toHaveLength(0)
        cleanup()
      }
    }
  })

  it.each(['/schedule', '/schedule/x'])('AC-10111.3: DeskGate는 %s에서 본문 대신 지금 막힌 화면(글·[수납일지로 가기])을 그리고 수납일지로 바꾸지 않는다 — 데스크 탭을 숨겨도 같다', (path) => {
    pathname.mockReturnValue(path)
    for (const hidden of [undefined, ['/sunap']] as (MenuPath[] | undefined)[]) {
      render(
        <DeskGate hidden={hidden}>
          <p>본문</p>
        </DeskGate>,
      )
      expect(screen.queryByText('본문')).toBeNull()
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(DESK_TITLE)
      expect(screen.getByRole('link', { name: '수납일지로 가기' }).getAttribute('href')).toBe('/sunap')
      expect(router.replace).not.toHaveBeenCalled()
      cleanup()
    }
  })

  it('AC-10111.3: 데스크 앱 틀은 /schedule에서 본문 대신 막힌 화면이고 탭 띠는 다섯 그대로다', () => {
    pathname.mockReturnValue('/schedule')
    render(shell({ desk: true }))
    expect(within(screen.getByRole('main')).queryByText('일정 본문')).toBeNull()
    expect(mainHeading()).toBe(DESK_TITLE)
    expect(router.replace).not.toHaveBeenCalled()
    expect(within(nav()).getAllByRole('link').map((a) => a.textContent)).toEqual(DESK_STRIP)
  })
})

describe('일정 탭 — 관리자가 다른 의원 보는 중 (schedule AC-10111.4)', () => {
  it('AC-10111.4·AC-11409.3·AC-13007.4: VIEW_HIDDEN_TABS는 지금 넷(청구·환자·예약·카톡알림, MENU 차례) 다음에 /schedule이다(그 뒤에 ERP 마감 /erp·MediAi /mediai·수입지출 /cashbook)', () => {
    expect([...VIEW_HIDDEN_TABS]).toEqual(['/claim', '/patients', '/calendar', '/kakao', '/schedule', '/erp', '/mediai', '/cashbook'])
  })

  it('AC-10111.4: 보는 중 막는 주소에 /schedule과 그 아래가 든다(/schedules·/staff/schedule은 아님)', () => {
    for (const path of ['/schedule', '/schedule/', '/schedule/x']) expect(isViewBlockedPath(path), path).toBe(true)
    for (const path of ['/schedules', '/schedule-x', '/staff/schedule', '/announce', '/dashboard']) expect(isViewBlockedPath(path), path).toBe(false)
  })

  it.each([false, true])('AC-10111.4·AC-16901.3: 보는 중(관리자, 숨긴 탭 %s) 탭 띠에 예약·내 일정이 없고 공지는 업무일지 다음이다(맨 끝은 관리자의 컨설팅, consulting AC-13201.1)', (withHidden) => {
    render(shell({ isAdmin: true, viewing: VIEWING, hiddenTabs: withHidden ? ['/stats'] : [] }))
    const labels = within(nav()).getAllByRole('link').map((a) => a.textContent)
    expect(labels).toEqual(withHidden ? VIEW_STRIP.filter((l) => l !== '통계') : VIEW_STRIP)
    expect(nav().querySelector('a[href="/schedule"]')).toBeNull()
    expect(nav().querySelector('a[href="/calendar"]')).toBeNull()
  })

  it.each(['/schedule', '/schedule/x'])('AC-10111.4: 보는 중 %s이면 ViewGate가 본문을 그리지 않고 /dashboard로 한 번 바꾼다', (path) => {
    pathname.mockReturnValue(path)
    render(shell({ isAdmin: true, viewing: VIEWING }))
    expect(within(screen.getByRole('main')).queryByText('일정 본문')).toBeNull()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
  })

  it('AC-10111.4: 보는 중이 아니면 관리자 앱 틀은 /schedule 본문을 그대로 그린다(돌려보내지 않는다)', () => {
    pathname.mockReturnValue('/schedule')
    render(shell({ isAdmin: true, viewing: null }))
    expect(mainHeading()).toBe('일정 본문')
    expect(router.replace).not.toHaveBeenCalled()
  })
})
