// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { decideRoute } from '@/lib/auth/gate'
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

// MediAi 탭 자리 · 막기 (specs/mediai REQ-13007 AC-13007.1~AC-13007.4, design.md 8절 '탭', 시안 docs/mockups/mediai).
// MediAi는 원장(팀장)·관리자가 병원 메뉴얼을 묻는 탭이라 ERP 마감처럼 MENU 밖 상수 MEDIAI_TAB 하나다 — 탭 띠에서 일정 바로 다음·ERP 마감 앞.
// 그 뒤 ERP 마감과 공지사항 사이에 수입지출(cashbook AC-13501.1, CASHBOOK_TAB)이 끼었다 — 자리·막기는 cashbookTab.test.tsx가 본다.
// '관리자만 보는 탭' 목록에 들어 주 관리자가 풀기 전에는 관리자에게만 보인다. 데스크는 탭이 늘 없다: 관리자만일 때는 TabGate가 /dashboard로 보내
// 데스크의 첫 탭으로 가고, 풀려 있으면 DeskGate가 막는다. 관리자가 다른 의원을 보는 중이면 탭을 숨기고 ViewGate가 /dashboard로 돌린다(VIEW_HIDDEN_TABS).
// /mediai 페이지 파일은 mediai TASK-5가, /mediai/computer(앱 틀 없음)는 TASK-7이 만든다 — 여기서는 앱 틀만 본다(페이지 파일이 없어도 된다).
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
const LABEL = 'MediAi'

const PRIMARY = ['대시보드', '통계', '청구', '고시·공지', '환자', '업무일지', '수납일지', '예약', '카톡알림']
// 원장·관리자 탭 띠(specs/tab-tidy AC-16901.1): 대시보드 · 통계 | 환자 · 예약 · 청구 | 수납일지 · 수입지출 · ERP 마감 | 업무일지 · 내 일정 · MediAi | 공지 — 열둘(카톡알림은 환자 탭 도구 줄, kakao-alimtalk AC-11301.1).
// '공지' 자리는 고시·공지(/notices) + 공지사항(/announce) 하나이고(AC-16902.1), 칸막이는 링크가 아니라 stripLabels에 들지 않는다
const STRIP = ['대시보드', '통계', '환자', '예약', '청구', '수납일지', '수입지출', 'ERP 마감', '업무일지', '내 일정', 'MediAi', '공지']
const STRIP_HREFS = ['/dashboard', '/stats', '/patients', '/calendar', '/claim', '/sunap', '/cashbook', '/erp', '/worklog', '/schedule', '/mediai', '/notices']
// consulting AC-13201.1: 관리자에게만 공지 다음 맨 끝에 컨설팅(/consulting)이 하나 더 있다(칸막이 뒤, AC-16901.2)
const stripFor = (isAdmin: boolean) => (isAdmin ? [...STRIP, '컨설팅'] : STRIP)
const hrefsFor = (isAdmin: boolean) => (isAdmin ? [...STRIP_HREFS, '/consulting'] : STRIP_HREFS)
const DESK_STRIP = ['업무일지', '수납일지', '예약', '카톡알림', '자료실']
// 보는 중: 청구·환자·예약·카톡알림·내 일정·ERP 마감·MediAi·수입지출이 빠진다(빈 묶음은 사라지고 공지는 업무일지 다음, AC-16901.3)
const VIEW_STRIP = ['대시보드', '통계', '수납일지', '업무일지', '공지', '컨설팅']
// [더보기] 판 묶음 차례(AC-16904.1·AC-16904.2)
const OWNER_MORE = ['직원', '재고', '주소록', '서식', 'AI 리포트', '자료실', '설정']
const ADMIN_MORE = ['직원', '재고', '주소록', '서식', 'AI 리포트', '입지 분석', '컨설팅', '자료실', '설정']
// '관리자만 보는 탭' 16개(MENU 차례에서 대시보드·설정을 빼고 카톡알림 다음에 MediAi·ERP 마감·수입지출, AC-13007.2·cashbook AC-13501.2)
const TAB_PATHS = ['/stats', '/claim', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/kakao', '/mediai', '/erp', '/cashbook', '/ai-report', '/forms', '/staff', '/inventory', '/contacts'] as MenuPath[]
const ONLY = ['/mediai'] as MenuPath[]
const OTHERS = TAB_PATHS.filter((path) => (path as string) !== '/mediai')

// MEDIAI_TAB은 이 TASK가 menu.ts에 더한다 — 없을 때도 다른 시험이 이름 오류 없이 실패하도록 모듈에서 꺼낸다
const mediaiTab = () => (menuModule as unknown as Record<string, MenuItem | undefined>).MEDIAI_TAB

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
const mediaiLink = () => within(strip()).getByRole('link', { name: LABEL })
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
    <h1>물어보기 본문</h1>
  </AppShell>
)

describe('MediAi 탭 — menu.ts (mediai AC-13007.1·AC-13007.2)', () => {
  it("AC-13007.1: MEDIAI_TAB = { label: 'MediAi', path: '/mediai', href: '/mediai', ready: true, primary: false } 하나이고 MENU·PRIMARY_MENU·MORE_MENU·DESK_MENU·DESK_TABS 밖이다(그 목록들은 그대로)", () => {
    expect(mediaiTab()).toEqual({ label: LABEL, path: '/mediai', href: '/mediai', ready: true, primary: false })
    for (const list of [MENU, PRIMARY_MENU, MORE_MENU, DESK_MENU, DESK_TABS]) {
      expect(list.map((m) => m.label as string)).not.toContain(LABEL)
      expect(list.map((m) => m.path as string)).not.toContain('/mediai')
      expect(list).not.toContain(mediaiTab())
    }
    expect(MENU).toHaveLength(15)
    expect(PRIMARY_MENU.map((m) => m.label)).toEqual(PRIMARY)
    expect(MORE_MENU.map((m) => m.label)).toEqual(['AI 리포트', '서식', '직원', '재고', '주소록', '설정'])
    expect(DESK_TABS.map((m) => m.label)).toEqual(DESK_STRIP)
  })

  it('AC-13007.2·AC-13501.2: 관리자만 보는 탭 목록은 16개이고 카톡알림 다음·ERP 마감 바로 앞에 MEDIAI_TAB 그대로가 한 번 있다', () => {
    expect(TAB_ACCESS_MENU.map((m) => m.path)).toEqual(TAB_PATHS)
    expect(TAB_ACCESS_MENU).toHaveLength(16)
    expect(TAB_ACCESS_MENU.filter((m) => m === mediaiTab())).toHaveLength(1)
    const labels = TAB_ACCESS_MENU.map((m) => m.label as string)
    expect(labels.slice(labels.indexOf(LABEL) - 1, labels.indexOf(LABEL) + 3)).toEqual(['카톡알림', LABEL, 'ERP 마감', '수입지출'])
  })

  it("AC-13007.1·AC-16903.1: 지금 탭 — /mediai와 그 아래는 'MediAi'이고 /mediais·/mediai-x·/media는 아니다", () => {
    expect(currentMenuLabel('/mediai')).toBe(LABEL)
    expect(currentMenuLabel('/mediai/x')).toBe(LABEL)
    for (const path of ['/mediais', '/mediai-x', '/media']) expect(currentMenuLabel(path), path).toBeNull()
    expect(currentMenuLabel('/schedule')).toBe('내 일정')
    expect(currentMenuLabel('/erp')).toBe('ERP 마감')
  })

  it.each(['/mediai', '/mediai/x'])('AC-13007.2: isHiddenPath(%s)는 숨김에 /mediai가 있을 때만 참이다', (path) => {
    expect(isHiddenPath(path, ONLY)).toBe(true)
    expect(isHiddenPath(path, TAB_PATHS)).toBe(true)
    expect(isHiddenPath(path, [])).toBe(false)
    expect(isHiddenPath(path, OTHERS)).toBe(false)
  })

  it('AC-13007.2: 숨김에 /mediai가 있어도 이름이 비슷한 주소(/mediais·/mediai-x)와 일정·ERP 마감은 거짓이다', () => {
    for (const path of ['/mediais', '/mediai-x', '/schedule', '/erp']) expect(isHiddenPath(path, ONLY), path).toBe(false)
  })

  it('AC-13007.2: adminOnlyTabs — /mediai 줄이 없으면(지금 DB) 관리자만, 참이면 관리자만, 거짓이면 숨길 탭에서 빠진다. 데스크 첫 화면은 그대로', () => {
    expect(adminOnlyTabs([])).toEqual(TAB_PATHS)
    const others = OTHERS.map((path) => ({ path, adminOnly: false }))
    expect(adminOnlyTabs(others)).toEqual(['/mediai'])
    expect(adminOnlyTabs([...others, { path: '/mediai', adminOnly: true }])).toEqual(['/mediai'])
    expect(adminOnlyTabs([...others, { path: '/mediai', adminOnly: false }])).toEqual([])
    expect(deskHomeOf(ONLY)).toBe('/sunap')
  })

  it('AC-13007.1: 문지기 — /mediai는 관리자 경로가 아니다. 승인된 원장·관리자는 지나고(데스크는 앱 틀의 DeskGate가 막는다), 대기는 /pending, 로그인 안 함은 /login', () => {
    for (const path of ['/mediai', '/mediai/x']) {
      expect(decideRoute({ path, signedIn: true, hospital: 'approved', isAdmin: true }), path).toBeNull()
      expect(decideRoute({ path, signedIn: true, hospital: 'approved', isAdmin: false }), path).toBeNull()
      expect(decideRoute({ path, signedIn: true, hospital: 'pending', isAdmin: false }), path).toBe('/pending')
      expect(decideRoute({ path, signedIn: false, hospital: 'unknown', isAdmin: false }), path).toBe('/login')
    }
  })
})

describe('MediAi 탭 — 원장·관리자 탭 띠 (mediai AC-13007.1·AC-13007.2)', () => {
  it.each([false, true])('AC-13007.1·AC-16901.1: 원장·관리자(관리자 %s) 탭 띠는 묶음 다섯(관리자는 맨 끝에 컨설팅) — MediAi는 업무일지 묶음 끝, 내 일정 바로 다음·칸막이 앞(/mediai)이고 띠 다음이 [더보기]다. 지금 탭이 아니면 기본 모양, 숫자 없음', (isAdmin) => {
    render(<TabBar isAdmin={isAdmin} />)
    expect(stripLabels()).toEqual(stripFor(isAdmin))
    expect(stripLinks().map((a) => a.getAttribute('href'))).toEqual(hrefsFor(isAdmin))
    const link = mediaiLink()
    expect(link.getAttribute('href')).toBe('/mediai')
    expect(link.previousElementSibling).toBe(within(strip()).getByRole('link', { name: '내 일정' }))
    // 묶음 끝이라 다음은 칸막이(aria-hidden 세로 줄)이고 그다음이 다음 묶음 첫 탭이다(AC-16901.1)
    expect(link.nextElementSibling?.getAttribute('aria-hidden')).toBe('true')
    expect(link.nextElementSibling?.className).toContain('w-px')
    expect(link.nextElementSibling?.nextElementSibling).toBe(within(strip()).getByRole('link', { name: '공지' }))
    expect(link.hasAttribute('aria-current')).toBe(false)
    expect(link.getAttribute('class')).toBe(within(strip()).getByRole('link', { name: '청구' }).getAttribute('class'))
    expect(link.textContent).toBe(LABEL)
    expect(link.firstElementChild?.getAttribute('data-label')).toBe(LABEL)
    expect(strip().nextElementSibling).toBe(moreButton().parentElement)
    expect(moreButton().textContent).toBe('더보기')
  })

  it.each([
    [false, '/mediai', OWNER_MORE],
    [false, '/mediai/x', OWNER_MORE],
    [true, '/mediai', ADMIN_MORE],
  ] as const)('AC-13007.1·AC-16904.1: 관리자 %s가 %s에 있으면 탭 띠의 MediAi가 지금 탭(aria-current 하나)이고 [더보기]는 "더보기", 판은 그대로(원장 7·관리자 9, MediAi 없음)', async (isAdmin, path, more) => {
    pathname.mockReturnValue(path)
    render(<TabBar isAdmin={isAdmin} />)
    expect(mediaiLink().getAttribute('aria-current')).toBe('page')
    expect(nav().querySelectorAll('[aria-current]')).toHaveLength(1)
    expect(moreButton().textContent).toBe('더보기')
    await userEvent.setup().click(moreButton())
    expect(panelLabels()).toEqual(more)
    expect((panel() as HTMLElement).textContent).toContain(`다른 메뉴 ${more.length}개`)
    expect((panel() as HTMLElement).textContent).not.toContain(LABEL)
    expect((panel() as HTMLElement).querySelectorAll('[aria-current]')).toHaveLength(0)
  })

  it('AC-13007.2·AC-16901.3: 관리자만이면(숨김 /mediai) 탭 띠에서 MediAi만 빠지고, 다른 탭만 숨기면 남는다. 16개를 모두 숨기면 대시보드·내 일정·공지. [더보기] 판 수는 숨김 규칙 그대로', async () => {
    render(<TabBar hidden={ONLY} />)
    expect(stripLabels()).toEqual(STRIP.filter((label) => label !== LABEL))
    cleanup()
    render(<TabBar hidden={OTHERS} />)
    expect(stripLabels()).toEqual(['대시보드', '내 일정', LABEL, '공지'])
    expect(mediaiLink().getAttribute('href')).toBe('/mediai')
    cleanup()
    render(<TabBar hidden={TAB_PATHS} />)
    expect(stripLabels()).toEqual(['대시보드', '내 일정', '공지'])
    await userEvent.setup().click(moreButton())
    expect(panelLabels()).toEqual(['자료실', '설정'])
  })

  it.each([false, true])('AC-13007.1: 원장·관리자(관리자 %s) 앱 틀은 /mediai에서 본문을 그대로 그리고(다른 탭을 숨겨도 TabGate가 돌려보내지 않음) 탭 띠의 MediAi가 지금 탭이다', (isAdmin) => {
    pathname.mockReturnValue('/mediai')
    for (const hiddenTabs of [[], OTHERS] as MenuPath[][]) {
      render(shell({ isAdmin, hiddenTabs }))
      expect(mainHeading(), hiddenTabs.join()).toBe('물어보기 본문')
      expect(router.replace).not.toHaveBeenCalled()
      expect(stripLabels()).toContain(LABEL)
      expect(mediaiLink().getAttribute('aria-current')).toBe('page')
      cleanup()
    }
  })

  it.each(['/mediai', '/mediai/x'])('AC-13007.2: 관리자만이면(숨김 /mediai) 원장 앱 틀은 %s에서 본문 없이 /dashboard로 한 번 바꾸고 탭 띠에 MediAi가 없다', (path) => {
    pathname.mockReturnValue(path)
    render(shell({ hiddenTabs: ONLY }))
    expect(within(screen.getByRole('main')).queryByText('물어보기 본문')).toBeNull()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
    expect(stripLabels()).not.toContain(LABEL)
  })

  it('AC-13007.1·AC-16901.1: 원장 탭 띠 묶음(menu.ts OWNER_TAB_GROUPS)의 업무일지 묶음 끝에 MEDIAI_TAB이 있고, TabBar 소스는 그 묶음으로 띠를 그리며 누른 탭 찾기(TABS)에 MEDIAI_TAB을 넣고, 늘 보이는 탭(NEVER_HIDDEN)에는 넣지 않는다. MoreMenu는 MediAi를 모른다', () => {
    expect(menuModule.OWNER_TAB_GROUPS[3]?.at(-1)).toBe(mediaiTab())
    expect(menuModule.OWNER_TAB_GROUPS.flat().filter((slot) => slot === mediaiTab())).toHaveLength(1)
    // 띠 칸 고르기(묶음 · 늘 보이는 탭)는 TabBar가 부르는 tabSlots.ts에 있다(ui-mockb AC-17202.6 — 맨 위 띠 채움과 같은 차례) → 두 소스를 함께 본다
    const bar = readFileSync(join(process.cwd(), 'src/components/shell/TabBar.tsx'), 'utf8')
    expect(bar).toMatch(/import \{[^}]*\bstripGroups\b[^}]*\} from '\.\/tabSlots'/)
    const src = `${bar}\n${readFileSync(join(process.cwd(), 'src/components/shell/tabSlots.ts'), 'utf8')}`
    expect(src).toMatch(/\(isAdmin \? ADMIN_TAB_GROUPS : OWNER_TAB_GROUPS\)/)
    expect(src).toMatch(/const TABS = \[[^\]]*\bMEDIAI_TAB\b[^\]]*\]/)
    const neverHidden = /const NEVER_HIDDEN = \[([^\]]*)\]/.exec(src)?.[1]
    expect(neverHidden).toBeDefined()
    expect(neverHidden).not.toContain('MEDIAI_TAB')
    const more = readFileSync(join(process.cwd(), 'src/components/shell/MoreMenu.tsx'), 'utf8')
    expect(more).not.toMatch(/mediai/i)
  })
})

describe('MediAi 탭 — 데스크 (mediai AC-13007.3)', () => {
  it('AC-13007.3: 데스크 탭 띠는 다섯 그대로(업무일지·수납일지·예약·카톡알림·자료실) — 숨김이 있어도 없어도 MediAi 탭이 없다. /mediai에서는 지금 탭이 없다', () => {
    for (const path of ['/sunap', '/mediai']) {
      for (const hidden of [[], ['/worklog'], TAB_PATHS] as MenuPath[][]) {
        pathname.mockReturnValue(path)
        render(<TabBar desk hidden={hidden} />)
        const labels = stripLabels()
        if (hidden.length === 0) expect(labels, path).toEqual(DESK_STRIP)
        expect(labels, `${path} ${hidden.join()}`).not.toContain(LABEL)
        expect(nav().querySelector('a[href="/mediai"]'), `${path} ${hidden.join()}`).toBeNull()
        if (path === '/mediai') expect(nav().querySelectorAll('[aria-current]')).toHaveLength(0)
        cleanup()
      }
    }
  })

  it.each(['/mediai', '/mediai/x'])('AC-13007.3: %s는 데스크 주소가 아니라 DeskGate가 본문 대신 지금 막힌 화면(글·[수납일지로 가기])을 그리고 수납일지로 바꾸지 않는다 — 데스크 탭을 숨겨도 같다', (path) => {
    expect(isDeskPath(path)).toBe(false)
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

  it('AC-13007.3: 관리자만이면(숨김 /mediai) 데스크 앱 틀은 /mediai에서 본문도 막힌 화면도 없이 /dashboard로 바꾸고, 거기서 데스크의 첫 탭(수납일지)으로 간다. 탭 띠는 다섯 그대로다', () => {
    pathname.mockReturnValue('/mediai')
    render(shell({ desk: true, hiddenTabs: ONLY }))
    expect(within(screen.getByRole('main')).queryByText('물어보기 본문')).toBeNull()
    expect(screen.queryByText(DESK_TITLE)).toBeNull()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
    expect(within(nav()).getAllByRole('link').map((a) => a.textContent)).toEqual(DESK_STRIP)
    cleanup()
    router.replace.mockClear()
    pathname.mockReturnValue('/dashboard')
    render(shell({ desk: true, hiddenTabs: ONLY }))
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/sunap')
  })

  it('AC-13007.3: 풀려 있으면 데스크 앱 틀은 /mediai에서 본문 대신 막힌 화면이고 탭 띠는 다섯 그대로다', () => {
    pathname.mockReturnValue('/mediai')
    render(shell({ desk: true }))
    expect(within(screen.getByRole('main')).queryByText('물어보기 본문')).toBeNull()
    expect(mainHeading()).toBe(DESK_TITLE)
    expect(router.replace).not.toHaveBeenCalled()
    expect(within(nav()).getAllByRole('link').map((a) => a.textContent)).toEqual(DESK_STRIP)
  })
})

describe('MediAi 탭 — 관리자가 다른 의원 보는 중 (mediai AC-13007.4)', () => {
  it('AC-13007.4·AC-13501.4: VIEW_HIDDEN_TABS는 지금 여섯(청구·환자·예약·카톡알림·일정·ERP 마감) 다음에 /mediai다(그 뒤 끝에 수입지출 /cashbook)', () => {
    expect([...VIEW_HIDDEN_TABS]).toEqual(['/claim', '/patients', '/calendar', '/kakao', '/schedule', '/erp', '/mediai', '/cashbook'])
  })

  it('AC-13007.4: 보는 중 막는 주소에 /mediai와 그 아래(AI 컴퓨터 창 /mediai/computer)가 든다(/mediais·/mediai-x·/announce는 아님)', () => {
    for (const path of ['/mediai', '/mediai/', '/mediai/computer']) expect(isViewBlockedPath(path), path).toBe(true)
    for (const path of ['/mediais', '/mediai-x', '/announce', '/dashboard']) expect(isViewBlockedPath(path), path).toBe(false)
  })

  it.each([false, true])('AC-13007.4·AC-16901.3: 보는 중(관리자, 숨긴 탭 %s) 탭 띠에 MediAi가 없고 공지는 업무일지 다음이다(맨 끝은 관리자의 컨설팅)', (withHidden) => {
    render(shell({ isAdmin: true, viewing: VIEWING, hiddenTabs: withHidden ? ['/stats'] : [] }))
    const labels = within(nav()).getAllByRole('link').map((a) => a.textContent)
    expect(labels).toEqual(withHidden ? VIEW_STRIP.filter((l) => l !== '통계') : VIEW_STRIP)
    expect(nav().querySelector('a[href="/mediai"]')).toBeNull()
  })

  it.each(['/mediai', '/mediai/x'])('AC-13007.4: 보는 중 %s이면 ViewGate가 본문을 그리지 않고 /dashboard로 한 번 바꾼다', (path) => {
    pathname.mockReturnValue(path)
    render(shell({ isAdmin: true, viewing: VIEWING }))
    expect(within(screen.getByRole('main')).queryByText('물어보기 본문')).toBeNull()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
  })

  it('AC-13007.4: 보는 중이 아니면 관리자 앱 틀은 /mediai 본문을 그대로 그린다(돌려보내지 않는다)', () => {
    pathname.mockReturnValue('/mediai')
    render(shell({ isAdmin: true, viewing: null }))
    expect(mainHeading()).toBe('물어보기 본문')
    expect(router.replace).not.toHaveBeenCalled()
  })
})
