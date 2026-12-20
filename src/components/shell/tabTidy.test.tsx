// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { announceLive } from '@/lib/announce/live'
import { fillStatus, type FillDone } from '@/lib/gsheet/status'
import { DEMO_TAB_MENU, hiddenDemoTabs } from './demoTabs'
import {
  ADMIN_TAB_GROUPS,
  ANNOUNCE_TAB,
  CASHBOOK_TAB,
  CONSULTING_TAB,
  ERP_TAB,
  MEDIAI_TAB,
  LIBRARY_TAB,
  LOCATION_TAB,
  MENU,
  MORE_MENU,
  NOTICE_MEMBERS,
  NOTICE_TAB_LABEL,
  OWNER_TAB_GROUPS,
  PRIMARY_MENU,
  SCHEDULE_TAB,
  currentMenuLabel,
  type MenuItem,
  type MenuPath,
} from './menu'
import { TabBar } from './TabBar'
import { VIEW_HIDDEN_TABS } from './viewPaths'

// 탭 줄 정리 (specs/tab-tidy REQ-16901~16904, design.md 1·2·6절, 시안 docs/mockups/tab-tidy ?s=owner·admin·check).
// 탭 띠를 같은 종류끼리 묶고 사이에 칸막이, 고시·공지 + 공지사항을 '공지' 자리 하나로, '일정' → '내 일정', [더보기] 판도 묶음 차례.
// 주소 · 숨김 규칙 · 지금 탭 판정은 그대로다. 저장소는 가짜이고 실제 Supabase에 붙지 않는다. 시험 자료는 모두 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

const { pathname, unreadCount } = vi.hoisted(() => ({
  pathname: vi.fn(() => '/dashboard'),
  unreadCount: vi.fn(async (): Promise<number | 'failed'> => 'failed'),
}))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount }))

beforeEach(() => {
  pathname.mockReturnValue('/dashboard')
  unreadCount.mockReset()
  unreadCount.mockResolvedValue('failed')
  announceLive.set(null)
  fillStatus.reset()
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true, writable: true })
})
afterEach(() => {
  cleanup()
  announceLive.set(null)
  fillStatus.reset()
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

const nav = () => screen.getByRole('navigation', { name: '메뉴' })
const strip = () => (nav().firstElementChild as HTMLElement).firstElementChild as HTMLElement
// 탭 줄 하나(탭 띠 안 첫 자식): 링크와 칸막이가 화면 차례로 놓인다
const row = () => strip().firstElementChild as HTMLElement
// 화면 차례: 링크는 이름(data-label), 칸막이는 '|'
const seq = () => Array.from(row().children).map((el) => (el.tagName === 'A' ? el.querySelector('span[data-label]')?.getAttribute('data-label') : '|'))
const stripLinks = () => Array.from(row().querySelectorAll<HTMLAnchorElement>(':scope > a'))
const hrefs = () => stripLinks().map((a) => a.getAttribute('href'))
const seps = () => Array.from(row().children).filter((el) => el.tagName !== 'A') as HTMLElement[]
const link = (label: string) => within(strip()).getByText(label, { selector: 'span[data-label]' }).parentElement as HTMLAnchorElement
const moreButton = () => within(nav()).getByRole('button', { name: /^더보기/ })
const panel = () => {
  const id = moreButton().getAttribute('aria-controls')
  return id ? (document.getElementById(id) as HTMLElement) : null
}
const openMore = async () => {
  await userEvent.setup().click(moreButton())
  expect(panel()).not.toBeNull()
}
const panelItems = () => within(panel() as HTMLElement).getAllByRole('listitem')
const panelLabels = () => within(panel() as HTMLElement).getAllByRole('link').map((a) => a.firstElementChild?.textContent)
// 묶음 첫 줄 위 선(line-strong)이 있는 판 항목 이름. 시안 B(ui-mockb AC-17202.7) 판은 묶음마다 두 칸 격자(ul)이고 선은 그 묶음(ul) 위에 있다 → 선 있는 묶음의 첫 항목
const groupLists = () => Array.from((panel() as HTMLElement).querySelectorAll('ul'))
const groupStarts = () =>
  groupLists()
    .filter((ul) => (ul.getAttribute('class') ?? '').split(/\s+/).includes('border-line-strong'))
    .map((ul) => ul.querySelector('li a')?.firstElementChild?.textContent)
const classesOf = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
const hasAll = (el: Element, classes: string) => expect(classesOf(el)).toEqual(expect.arrayContaining(classes.split(/\s+/)))
// 지금 탭 모양(ui-glow AC-17107.2: accent 600 — 밑줄은 nav 끝 밑줄 하나가 그 탭 아래로 온다)
const CURRENT_LOOK = 'text-accent font-semibold'

const inDemo = (ui: ReactElement) => <DemoContext.Provider value>{ui}</DemoContext.Provider>
// 링크를 눌러도 jsdom이 옮기지 않게 문서에서 막는다(React가 먼저 누름을 받는다 — 셸 시험과 같은 방법)
async function pressWithoutLeaving(run: () => Promise<void>) {
  const stop = (e: MouseEvent) => e.preventDefault()
  document.addEventListener('click', stop)
  try {
    await run()
  } finally {
    document.removeEventListener('click', stop)
  }
}
// 실패한 수납일지 넣기 한 줄(넣기 멈춤 점을 켠다)
const failed: FillDone = { at: new Date().toISOString(), day: '2026-12-19', via: 'auto', mode: 'fillEmpty', outcome: 'fail', code: 'E-GSHEET-NET', rows: 0 }

// 바뀐 뒤 원장 탭 띠(AC-16901.1): 대시보드 · 통계 | 환자 · 예약 · 청구 | 수납일지 · 수입지출 · ERP 마감 | 업무일지 · 내 일정 · MediAi | 공지
const OWNER_SEQ = ['대시보드', '통계', '|', '환자', '예약', '청구', '|', '수납일지', '수입지출', 'ERP 마감', '|', '업무일지', '내 일정', 'MediAi', '|', '공지']
const OWNER_HREFS = ['/dashboard', '/stats', '/patients', '/calendar', '/claim', '/sunap', '/cashbook', '/erp', '/worklog', '/schedule', '/mediai', '/notices']
// 관리자(AC-16901.2): 그 끝에 칸막이와 컨설팅
const ADMIN_SEQ = [...OWNER_SEQ, '|', '컨설팅']
const ADMIN_HREFS = [...OWNER_HREFS, '/consulting']
// 관리자만 보는 탭 목록 16개(menu.ts TAB_ACCESS_MENU 차례)
const ALL_TAB_ACCESS: MenuPath[] = ['/stats', '/claim', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/kakao', '/mediai', '/erp', '/cashbook', '/ai-report', '/forms', '/staff', '/inventory', '/contacts']
// 칸막이 모양(design.md 2절, 시안 B .sep — ui-mockb AC-17202.5): 1px × 16px line, 좌우 6px, 세로 가운데, 줄지 않음
const SEP_LOOK = 'h-4 w-px shrink-0 self-center bg-line mx-1.5'

describe('REQ-16901 탭 띠 묶음 — menu.ts', () => {
  const labelsOf = (groups: typeof OWNER_TAB_GROUPS) => groups.map((g) => g.map((slot) => (slot === 'notice' ? NOTICE_TAB_LABEL : slot.label)))

  it('AC-16901.1: OWNER_TAB_GROUPS는 묶음 다섯 — [대시보드, 통계] · [환자, 예약, 청구] · [수납일지, 수입지출, ERP 마감] · [업무일지, 내 일정, MediAi] · [공지 자리]이고 항목은 MENU · 따로 둔 상수 그대로다', () => {
    expect(labelsOf(OWNER_TAB_GROUPS)).toEqual([['대시보드', '통계'], ['환자', '예약', '청구'], ['수납일지', '수입지출', 'ERP 마감'], ['업무일지', '내 일정', 'MediAi'], ['공지']])
    const byPath = (path: MenuPath) => MENU.find((item) => item.path === path)
    expect(OWNER_TAB_GROUPS[0]).toEqual([byPath('/dashboard'), byPath('/stats')])
    expect(OWNER_TAB_GROUPS[1]![0]).toBe(byPath('/patients'))
    expect(OWNER_TAB_GROUPS[2]).toEqual([byPath('/sunap'), CASHBOOK_TAB, ERP_TAB])
    expect(OWNER_TAB_GROUPS[2]![1]).toBe(CASHBOOK_TAB)
    expect(OWNER_TAB_GROUPS[3]![1]).toBe(SCHEDULE_TAB)
    expect(OWNER_TAB_GROUPS[3]![2]).toBe(MEDIAI_TAB)
    expect(OWNER_TAB_GROUPS[4]).toEqual(['notice'])
    expect(NOTICE_TAB_LABEL).toBe('공지')
  })

  it('AC-16901.2: ADMIN_TAB_GROUPS는 원장 묶음 다섯 다음에 [컨설팅] 하나다', () => {
    expect(ADMIN_TAB_GROUPS.slice(0, 5)).toEqual(OWNER_TAB_GROUPS)
    expect(ADMIN_TAB_GROUPS).toHaveLength(6)
    expect(ADMIN_TAB_GROUPS[5]).toEqual([CONSULTING_TAB])
  })

  it('AC-16902.1: 공지 자리의 둘(NOTICE_MEMBERS)은 MENU의 고시·공지 항목과 ANNOUNCE_TAB 그대로다 — MENU · 상수에서 빠지지 않는다', () => {
    expect(NOTICE_MEMBERS).toEqual([MENU.find((item) => item.path === '/notices'), ANNOUNCE_TAB])
    expect(NOTICE_MEMBERS[0]).toBe(MENU.find((item) => item.path === '/notices'))
    expect(NOTICE_MEMBERS[1]).toBe(ANNOUNCE_TAB)
    expect(MENU.map((item) => item.label)).toContain('고시·공지')
    expect(ANNOUNCE_TAB).toEqual({ label: '공지사항', path: '/announce', href: '/announce', ready: true, primary: false })
  })

  it('AC-16901.1·AC-16901.5: 묶음 항목 + 공지 자리의 둘 = 바뀌기 전 원장 탭 띠 항목(주요 메뉴에서 카톡알림을 뺀 여덟 + 일정 · MediAi · ERP 마감 · 수입지출 · 공지사항)이다 — 빠지거나 새로 생긴 탭이 없다. 카톡알림은 지금처럼 탭 띠에 없다', () => {
    const flat = OWNER_TAB_GROUPS.flat().flatMap((slot) => (slot === 'notice' ? NOTICE_MEMBERS : [slot]))
    const before: readonly MenuItem[] = [...PRIMARY_MENU.filter((item) => item.path !== '/kakao'), SCHEDULE_TAB, MEDIAI_TAB, ERP_TAB, CASHBOOK_TAB, ANNOUNCE_TAB]
    expect(flat).toHaveLength(before.length)
    expect(new Set(flat)).toEqual(new Set(before))
    expect(flat.map((item) => item.path)).not.toContain('/kakao')
  })
})

describe('REQ-16901 탭 띠 묶음 — TabBar', () => {
  it('AC-16901.1: 원장 탭 띠는 대시보드 · 통계 | 환자 · 예약 · 청구 | 수납일지 · 수입지출 · ERP 마감 | 업무일지 · 내 일정 · MediAi | 공지 이고 그 오른쪽(띠 밖 바로 다음)에 [더보기]가 있다', () => {
    render(<TabBar />)
    expect(seq()).toEqual(OWNER_SEQ)
    expect(hrefs()).toEqual(OWNER_HREFS)
    const line = nav().firstElementChild as HTMLElement
    expect(Array.from(line.children)).toEqual([strip(), moreButton().parentElement])
    expect(moreButton().textContent).toBe('더보기')
  })

  it('AC-16901.1·AC-17202.5: 칸막이는 묶음 사이 넷뿐이고 글자 없는 span(aria-hidden="true") — 1px × 16px line, 좌우 6px, 세로 가운데. 화면 읽기 · 키보드가 닿지 않는다', () => {
    render(<TabBar />)
    expect(seps()).toHaveLength(4)
    for (const sep of seps()) {
      expect(sep.tagName).toBe('SPAN')
      expect(sep.getAttribute('aria-hidden')).toBe('true')
      expect(sep.textContent).toBe('')
      expect(sep.children).toHaveLength(0)
      expect(sep.hasAttribute('tabindex')).toBe(false)
      expect(sep.hasAttribute('role')).toBe(false)
      hasAll(sep, SEP_LOOK)
    }
    // 첫 자식은 늘 링크다(첫 탭의 왼쪽 안쪽을 빼는 [&>:first-child]:pl-0이 칸막이에 닿지 않는다)
    expect(row().firstElementChild?.tagName).toBe('A')
    expect(row().lastElementChild?.tagName).toBe('A')
  })

  it('AC-16901.2: 관리자 탭 띠는 원장 차례 끝에 칸막이와 컨설팅(/consulting)이 더 있다', () => {
    render(<TabBar isAdmin />)
    expect(seq()).toEqual(ADMIN_SEQ)
    expect(hrefs()).toEqual(ADMIN_HREFS)
    expect(seps()).toHaveLength(5)
  })

  // 숨김으로 빠지는 탭은 지금과 같다: 바뀌기 전 탭 띠 주소(before) = 바뀐 뒤 탭 띠 주소에서 공지 자리를 그 자리의 보이는 둘(notice)로 바꾼 것
  it.each<{ name: string; admin?: boolean; demo?: boolean; hidden: MenuPath[]; seq: string[]; notice: string[]; before: string[] }>([
    {
      name: '돈 묶음(수납일지 · 수입지출 · ERP 마감)을 모두 숨김',
      hidden: ['/sunap', '/cashbook', '/erp'],
      seq: ['대시보드', '통계', '|', '환자', '예약', '청구', '|', '업무일지', '내 일정', 'MediAi', '|', '공지'],
      notice: ['/notices', '/announce'],
      before: ['/dashboard', '/stats', '/claim', '/notices', '/patients', '/worklog', '/calendar', '/schedule', '/mediai', '/announce'],
    },
    {
      name: '관리자만 보는 탭 16개를 모두 숨김',
      hidden: ALL_TAB_ACCESS,
      seq: ['대시보드', '|', '내 일정', '|', '공지'],
      notice: ['/announce'],
      before: ['/dashboard', '/schedule', '/announce'],
    },
    {
      name: '고시·공지 · 통계만 숨김',
      hidden: ['/notices', '/stats'],
      seq: ['대시보드', '|', '환자', '예약', '청구', '|', '수납일지', '수입지출', 'ERP 마감', '|', '업무일지', '내 일정', 'MediAi', '|', '공지'],
      notice: ['/announce'],
      before: ['/dashboard', '/claim', '/patients', '/worklog', '/sunap', '/calendar', '/schedule', '/mediai', '/erp', '/cashbook', '/announce'],
    },
    {
      name: '관리자가 다른 의원을 보는 중(VIEW_HIDDEN_TABS)',
      admin: true,
      hidden: [...VIEW_HIDDEN_TABS],
      seq: ['대시보드', '통계', '|', '수납일지', '|', '업무일지', '|', '공지', '|', '컨설팅'],
      notice: ['/notices', '/announce'],
      before: ['/dashboard', '/stats', '/notices', '/worklog', '/sunap', '/announce', '/consulting'],
    },
    {
      name: '체험판에서 고시·공지 · 공지사항을 둘 다 끔(맨 끝 묶음이 빔)',
      demo: true,
      hidden: ['/notices', '/announce'],
      seq: ['대시보드', '통계', '|', '환자', '예약', '청구', '|', '수납일지', '수입지출', 'ERP 마감', '|', '업무일지', '내 일정', 'MediAi'],
      notice: [],
      before: ['/dashboard', '/stats', '/claim', '/patients', '/worklog', '/sunap', '/calendar', '/schedule', '/mediai', '/erp', '/cashbook'],
    },
    {
      name: '체험판에서 모두 끔(대시보드만)',
      demo: true,
      hidden: hiddenDemoTabs([]),
      seq: ['대시보드'],
      notice: [],
      before: ['/dashboard'],
    },
    {
      name: '체험판에서 고시·공지만 켬(앞 · 가운데 묶음이 빔)',
      demo: true,
      hidden: hiddenDemoTabs([{ path: '/notices', shown: true }]),
      seq: ['대시보드', '|', '공지'],
      notice: ['/notices'],
      before: ['/dashboard', '/notices'],
    },
  ])('AC-16901.3: $name — 빠지는 탭은 지금과 같고, 빈 묶음의 칸막이는 없다(맨 앞 · 맨 끝 · 이어진 칸막이 없음)', ({ admin, demo, hidden, seq: expected, notice, before }) => {
    const bar = <TabBar isAdmin={admin} hidden={hidden} />
    render(demo ? inDemo(bar) : bar)
    expect(seq()).toEqual(expected)
    const shown = seq()
    expect(shown[0]).not.toBe('|')
    expect(shown.at(-1)).not.toBe('|')
    expect(shown.join(',')).not.toContain('|,|')
    // 공지 자리는 보이는 둘의 첫 주소로 간다
    const noticeHref = notice[0]
    if (noticeHref) expect(link('공지').getAttribute('href')).toBe(noticeHref)
    else expect(within(strip()).queryByText('공지', { selector: 'span[data-label]' })).toBeNull()
    const expanded = hrefs().flatMap((href) => (noticeHref !== undefined && href === noticeHref && link('공지').getAttribute('href') === href ? notice : [href]))
    expect([...expanded].sort()).toEqual([...before].sort())
  })

  it('AC-16901.4: 데스크 탭 띠는 지금 그대로 — 업무일지 · 수납일지 · 예약 · 카톡알림 · 자료실, 칸막이 · [더보기] · 공지 없음(숨김이 있어도 칸막이 없음)', () => {
    pathname.mockReturnValue('/sunap')
    for (const [hidden, expected] of [
      [[], ['업무일지', '수납일지', '예약', '카톡알림', '자료실']],
      [['/worklog', '/kakao'], ['수납일지', '예약', '자료실']],
      [ALL_TAB_ACCESS, ['자료실']],
    ] as [MenuPath[], string[]][]) {
      render(<TabBar desk isAdmin hidden={hidden} />)
      expect(seq(), hidden.join()).toEqual(expected)
      expect(seps(), hidden.join()).toHaveLength(0)
      expect(within(nav()).queryByRole('button', { name: /^더보기/ }), hidden.join()).toBeNull()
      expect(within(nav()).queryByText('공지'), hidden.join()).toBeNull()
      cleanup()
    }
  })

  it('AC-16901.5: 탭은 지금처럼 자기 주소로 가는 링크이고 지금 탭(aria-current) · 지금 탭 모양은 하나다', () => {
    for (const [path, label] of [
      ['/dashboard', '대시보드'],
      ['/patients', '환자'],
      ['/claim/close', '청구'],
      ['/cashbook', '수입지출'],
      ['/erp', 'ERP 마감'],
      ['/schedule', '내 일정'],
      ['/mediai', 'MediAi'],
    ] as const) {
      pathname.mockReturnValue(path)
      render(<TabBar />)
      expect(link(label).getAttribute('aria-current'), path).toBe('page')
      hasAll(link(label), CURRENT_LOOK)
      expect(nav().querySelectorAll('[aria-current]'), path).toHaveLength(1)
      cleanup()
    }
  })

  it('AC-16901.5: 누른 탭(data-pending · 지금 탭 모양)과 불러오기 줄은 지금 그대로다 — 묶음이 달라도 같다', async () => {
    render(<TabBar />)
    const user = userEvent.setup()
    await pressWithoutLeaving(() => user.click(link('ERP 마감')))
    expect(link('ERP 마감').getAttribute('data-pending')).toBe('true')
    hasAll(link('ERP 마감'), CURRENT_LOOK)
    expect(link('대시보드').getAttribute('aria-current')).toBe('page')
    hasAll(link('대시보드'), 'text-muted font-medium')
    // 불러오기 줄 = 탭 줄 바로 다음 맨 위 띠의 채움(ui-mockb AC-17202.6) — 누른 동안 data-loading
    expect(nav().nextElementSibling?.querySelector('[data-progress]')?.hasAttribute('data-loading')).toBe(true)
  })

  it('AC-16901.5: 넘치면 띠만 옆으로 밀리는 감싸개 · 수납일지 넣기 멈춤 점은 지금 그대로다', () => {
    render(<TabBar />)
    hasAll(strip(), 'min-w-0 flex-1 overflow-x-auto [scrollbar-width:thin]')
    hasAll(row(), 'flex w-max min-w-full items-stretch')
    expect(link('수납일지').querySelector('[title="넣기가 멈췄어요"]')).toBeNull()
    act(() => fillStatus.finish(failed))
    expect(link('수납일지').querySelector('[title="넣기가 멈췄어요"]')).not.toBeNull()
    expect(nav().querySelectorAll('[title="넣기가 멈췄어요"]')).toHaveLength(1)
  })
})

describe('REQ-16902 공지 자리 — TabBar', () => {
  it("AC-16902.1: 원장 · 관리자 탭 띠에는 '고시·공지' · '공지사항' 대신 '공지' 하나가 있고 /notices로 간다", () => {
    for (const isAdmin of [false, true]) {
      render(<TabBar isAdmin={isAdmin} />)
      expect(link('공지').getAttribute('href')).toBe('/notices')
      expect(within(strip()).queryByText('고시·공지', { selector: 'span[data-label]' })).toBeNull()
      expect(within(strip()).queryByText('공지사항', { selector: 'span[data-label]' })).toBeNull()
      expect(stripLinks().filter((a) => a.getAttribute('href') === '/announce')).toHaveLength(0)
      expect(link('공지').firstElementChild?.getAttribute('data-label')).toBe('공지')
      cleanup()
    }
  })

  it('AC-16902.1: 고시·공지가 숨김이면 공지는 /announce로 간다. 체험판에서 둘 다 끄면 공지 탭이 없고, 공지사항만 끄면 /notices로 간다', () => {
    render(<TabBar hidden={['/notices']} />)
    expect(link('공지').getAttribute('href')).toBe('/announce')
    cleanup()
    render(inDemo(<TabBar hidden={['/notices', '/announce']} />))
    expect(within(nav()).queryByText('공지')).toBeNull()
    expect(nav().querySelector('a[href="/notices"], a[href="/announce"]')).toBeNull()
    cleanup()
    render(inDemo(<TabBar hidden={['/announce']} />))
    expect(link('공지').getAttribute('href')).toBe('/notices')
    cleanup()
    // 체험판 밖에서는 공지사항이 늘 보이는 탭이라 숨김에 와도 남는다(지금 규칙 그대로)
    render(<TabBar hidden={['/notices', '/announce']} />)
    expect(link('공지').getAttribute('href')).toBe('/announce')
  })

  it.each(['/notices', '/notices/week', '/announce', '/announce/x'])("AC-16902.2: %s에 있으면 '공지'가 지금 탭(aria-current · 지금 탭 모양, 하나뿐)이고 [더보기]는 '더보기' 그대로다", (path) => {
    pathname.mockReturnValue(path)
    render(<TabBar />)
    expect(link('공지').getAttribute('aria-current')).toBe('page')
    hasAll(link('공지'), CURRENT_LOOK)
    expect(nav().querySelectorAll('[aria-current]')).toHaveLength(1)
    expect(moreButton().textContent).toBe('더보기')
  })

  it("AC-16902.2: 고시·공지가 숨김이면 /announce에서 '공지'가 지금 탭이다", () => {
    pathname.mockReturnValue('/announce')
    render(<TabBar hidden={['/notices']} />)
    expect(link('공지').getAttribute('aria-current')).toBe('page')
  })

  it("AC-16902.2·AC-16901.5: 다른 탭에서 '공지'를 누르면 누른 탭(data-pending · 지금 탭 모양)이 되고, /announce에서 누르면(/notices로 감) 그대로 공지가 누른 탭이다", async () => {
    const user = userEvent.setup()
    for (const from of ['/dashboard', '/announce']) {
      pathname.mockReturnValue(from)
      render(<TabBar />)
      await pressWithoutLeaving(() => user.click(link('공지')))
      expect(link('공지').getAttribute('data-pending'), from).toBe('true')
      hasAll(link('공지'), CURRENT_LOOK)
      expect(nav().querySelectorAll('[data-pending="true"]'), from).toHaveLength(1)
      expect(moreButton().textContent, from).toBe('더보기')
      cleanup()
    }
  })

  it('AC-16902.3: 공지 옆 숫자는 안 읽은 고시·공지 관련 글 수 + 안 읽은 공지 수다 — 화면 읽기에는 쪽마다 지금 글을 준다. 다른 탭에는 숫자가 없다', async () => {
    unreadCount.mockResolvedValue(3)
    announceLive.set(['a1'])
    render(<TabBar />)
    await waitFor(() => expect(link('공지').textContent).toBe('공지4안 읽은 관련 글 3건, 안 읽은 공지 1개'))
    expect(unreadCount).toHaveBeenCalledTimes(1)
    const [label, dot, sr] = Array.from(link('공지').children) as HTMLElement[]
    expect(label!.getAttribute('data-label')).toBe('공지')
    expect(dot!.getAttribute('aria-hidden')).toBe('true')
    expect(dot!.textContent).toBe('4')
    // 시안 B 숫자는 빨간 네모(ui-mockb AC-17202.5)
    hasAll(dot!, 'rounded-input bg-alert text-on-action')
    hasAll(sr!, 'sr-only')
    expect(nav().querySelectorAll('.bg-alert.text-on-action')).toHaveLength(1)
    for (const other of OWNER_SEQ.filter((l) => l !== '|' && l !== '공지')) expect(link(other).textContent, other).toBe(other)
  })

  it('AC-16902.3: 100 이상은 99+, 합이 0이거나 둘 다 모르면 숫자가 없다', async () => {
    unreadCount.mockResolvedValue(98)
    announceLive.set(['a1', 'a2'])
    const view = render(<TabBar />)
    await waitFor(() => expect(link('공지').querySelector('[aria-hidden="true"]')?.textContent).toBe('99+'))
    view.unmount()
    for (const [n, ids] of [
      [0, []],
      ['failed', null],
      [0, null],
    ] as [number | 'failed', string[] | null][]) {
      unreadCount.mockReset()
      unreadCount.mockResolvedValue(n)
      announceLive.set(ids)
      const again = render(<TabBar />)
      await waitFor(() => expect(unreadCount).toHaveBeenCalledTimes(1))
      await act(async () => {})
      expect(link('공지').textContent, `${n} ${String(ids)}`).toBe('공지')
      again.unmount()
    }
  })

  it('AC-16902.3: 고시·공지가 숨김이면 그 수는 읽지도 더하지도 않는다 — 공지사항 수만 붙는다', async () => {
    unreadCount.mockResolvedValue(5)
    announceLive.set(['a1', 'a2'])
    render(<TabBar hidden={['/notices']} />)
    await act(async () => {})
    expect(unreadCount).not.toHaveBeenCalled()
    expect(link('공지').textContent).toBe('공지2안 읽은 공지 2개')
  })

  it('AC-16902.3: 체험판에서 공지사항을 끄면 공지 옆 숫자는 고시·공지 수만이다', async () => {
    unreadCount.mockResolvedValue(3)
    announceLive.set(['a1', 'a2'])
    render(inDemo(<TabBar hidden={['/announce']} />))
    await waitFor(() => expect(link('공지').textContent).toBe('공지3안 읽은 관련 글 3건'))
  })

  it('AC-16902.3·AC-16901.4: 데스크 탭 띠는 안 읽은 수를 읽지도 그리지도 않는다', async () => {
    unreadCount.mockResolvedValue(3)
    announceLive.set(['a1'])
    pathname.mockReturnValue('/sunap')
    render(<TabBar desk />)
    await act(async () => {})
    expect(unreadCount).not.toHaveBeenCalled()
    expect(nav().querySelectorAll('.bg-alert.text-on-action')).toHaveLength(0)
  })

  it('AC-16902.3: TabBar 소스는 공지 자리에만 NoticeSumBadge를 한 번 붙이고, 탭 띠에 NoticeBadge · AnnounceBadge를 따로 붙이지 않는다', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/shell/TabBar.tsx'), 'utf8')
    expect(src).toMatch(/import \{ NoticeSumBadge \} from '\.\/NoticeSumBadge'/)
    expect([...src.matchAll(/<NoticeSumBadge\b/g)]).toHaveLength(1)
    expect(src).not.toMatch(/<NoticeBadge\b|<AnnounceBadge\b/)
  })
})

describe("REQ-16903 '내 일정' — 탭 이름이 나오는 곳", () => {
  it("AC-16903.1: SCHEDULE_TAB 이름은 '내 일정'이고 다른 값(주소 /schedule · 화면 · 주요 아님)은 그대로다. 지금 탭 이름도 '내 일정'이다", () => {
    expect(SCHEDULE_TAB).toEqual({ label: '내 일정', path: '/schedule', href: '/schedule', ready: true, primary: false })
    expect(currentMenuLabel('/schedule')).toBe('내 일정')
    expect(currentMenuLabel('/schedule/x')).toBe('내 일정')
    expect(currentMenuLabel('/staff/schedule')).toBe('직원')
  })

  it("AC-16903.1: 탭 띠의 이름은 '내 일정'이고 '일정'이라는 탭은 없다(원장 · 관리자)", () => {
    for (const isAdmin of [false, true]) {
      render(<TabBar isAdmin={isAdmin} />)
      expect(link('내 일정').getAttribute('href')).toBe('/schedule')
      expect(within(strip()).queryByText('일정', { selector: 'span[data-label]' })).toBeNull()
      cleanup()
    }
  })

  it("AC-16903.1: 설정 '체험판에 보이는 탭' 목록(DEMO_TAB_MENU)의 이름은 '내 일정'이다(자리 · 주소는 그대로)", () => {
    const labels = DEMO_TAB_MENU.map((item) => item.label as string)
    expect(labels).toContain('내 일정')
    expect(labels).not.toContain('일정')
    expect(DEMO_TAB_MENU.find((item) => item.path === '/schedule')).toBe(SCHEDULE_TAB)
    expect(labels.indexOf('내 일정')).toBe(labels.indexOf('예약') + 1)
  })

  it("AC-16903.1: 비트 연결 '어느 창' 안내의 답(OpenTabsAnswer)은 지금 탭 이름(currentMenuLabel)을 쓴다 — /schedule 창의 이름은 '일정'이 아니다", () => {
    const src = readFileSync(join(process.cwd(), 'src/components/shell/OtherTabsLine.tsx'), 'utf8')
    expect(src).toMatch(/answerOpenTabs\(\(\) => currentMenuLabel\(now\.current\)\)/)
    expect(currentMenuLabel('/schedule')).not.toBe('일정')
  })
})

describe('REQ-16904 [더보기] 판 묶음 차례', () => {
  it('AC-16904.1·AC-17202.7: 원장 판은 직원 · 재고 · 주소록 · 서식 | AI 리포트 | 자료실 · 설정 이고 묶음 첫 줄(AI 리포트 · 자료실) 위에만 line-strong 선이 있다', async () => {
    render(<TabBar />)
    await openMore()
    expect(panelLabels()).toEqual(['직원', '재고', '주소록', '서식', 'AI 리포트', '자료실', '설정'])
    expect(within(panel() as HTMLElement).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(['/staff', '/inventory', '/contacts', '/forms', '/ai-report', '/library', '/settings'])
    expect(groupStarts()).toEqual(['AI 리포트', '자료실'])
    // 선은 묶음 첫 줄 위에만: 선 있는 묶음(ul)은 그 첫 항목부터 시작하고, 맨 위 묶음과 항목(li) 자신에는 선이 없다
    expect(classesOf(groupLists()[0]!)).not.toContain('border-t')
    for (const li of panelItems()) {
      const name = li.querySelector('a')?.firstElementChild?.textContent ?? ''
      const list = li.parentElement as HTMLElement
      if (groupStarts().includes(name)) {
        hasAll(list, 'border-t border-line-strong')
        expect(list.firstElementChild, name).toBe(li)
      }
      expect(classesOf(li), name).not.toContain('border-t')
    }
  })

  it('AC-16904.1·AC-16904.2: 판 항목은 바뀌기 전과 같다 — MORE_MENU 여섯 + 자료실(관리자는 + 입지 분석 · 컨설팅). 차례만 바뀐다', async () => {
    for (const isAdmin of [false, true]) {
      render(<TabBar isAdmin={isAdmin} />)
      await openMore()
      const before = [...MORE_MENU.map((item) => item.path), LIBRARY_TAB.path, ...(isAdmin ? [LOCATION_TAB.path, CONSULTING_TAB.path] : [])]
      const now = within(panel() as HTMLElement)
        .getAllByRole('link')
        .map((a) => a.getAttribute('href'))
      expect(now).toHaveLength(before.length)
      expect(new Set(now)).toEqual(new Set(before))
      cleanup()
    }
  })

  it("AC-16904.2: 관리자 판은 직원 · 재고 · 주소록 · 서식 | AI 리포트 | 입지 분석 · 컨설팅('관리자만' 칩) | 자료실 · 설정 이다", async () => {
    render(<TabBar isAdmin />)
    await openMore()
    expect(panelLabels()).toEqual(['직원', '재고', '주소록', '서식', 'AI 리포트', '입지 분석', '컨설팅', '자료실', '설정'])
    expect(groupStarts()).toEqual(['AI 리포트', '입지 분석', '자료실'])
    const chipped = within(panel() as HTMLElement)
      .getAllByRole('link')
      .filter((a) => a.textContent?.includes('관리자만'))
      .map((a) => a.firstElementChild?.textContent)
    expect(chipped).toEqual(['입지 분석', '컨설팅'])
    expect(within(panel() as HTMLElement).getByRole('link', { name: /^입지 분석/ }).getAttribute('href')).toBe('/location')
  })

  it("AC-16904.3: 머리 글 '다른 메뉴 N개'는 보이는 항목 수 그대로다(원장 7 · 관리자 9 · 숨김 뺌)", async () => {
    for (const [props, n] of [
      [{}, 7],
      [{ isAdmin: true }, 9],
      [{ hidden: ['/staff'] as MenuPath[] }, 6],
    ] as const) {
      render(<TabBar {...props} />)
      await openMore()
      expect((panel() as HTMLElement).querySelector('p')?.textContent).toBe(`다른 메뉴 ${n}개`)
      cleanup()
    }
  })

  it('AC-16904.3: 숨김으로 빠지는 항목은 지금과 같고, 앞 묶음이 비면 선은 다음 남은 묶음 첫 줄에만 있고 판 맨 위에는 없다', async () => {
    render(<TabBar hidden={['/staff', '/inventory', '/contacts', '/forms']} />)
    await openMore()
    expect(panelLabels()).toEqual(['AI 리포트', '자료실', '설정'])
    expect(groupStarts()).toEqual(['자료실'])
    cleanup()
    render(<TabBar hidden={['/ai-report']} />)
    await openMore()
    expect(panelLabels()).toEqual(['직원', '재고', '주소록', '서식', '자료실', '설정'])
    expect(groupStarts()).toEqual(['자료실'])
    cleanup()
    render(<TabBar hidden={ALL_TAB_ACCESS} isAdmin />)
    await openMore()
    expect(panelLabels()).toEqual(['입지 분석', '컨설팅', '자료실', '설정'])
    expect(groupStarts()).toEqual(['자료실'])
    cleanup()
    // 체험판: 자료실 · 설정까지 끌 수 있다(지금 규칙) — 남은 묶음만 선이 있다
    render(inDemo(<TabBar hidden={['/library', '/settings', '/ai-report']} />))
    await openMore()
    expect(panelLabels()).toEqual(['직원', '재고', '주소록', '서식'])
    expect(groupStarts()).toEqual([])
  })

  it("AC-16904.3: 판 안 항목 주소에 있으면 단추가 '더보기 · {이름}'이고 판 안 그 항목만 aria-current다", async () => {
    pathname.mockReturnValue('/forms')
    render(<TabBar />)
    expect(moreButton().textContent).toBe('더보기 · 서식')
    await openMore()
    const current = within(panel() as HTMLElement)
      .getAllByRole('link')
      .filter((a) => a.getAttribute('aria-current') === 'page')
      .map((a) => a.firstElementChild?.textContent)
    expect(current).toEqual(['서식'])
  })

  it('AC-16904.3: 판 링크를 누르면 판이 닫히고 단추가 누른 탭(data-pending)이 된다 — Esc로도 닫힌다', async () => {
    const user = userEvent.setup()
    render(<TabBar />)
    await openMore()
    await user.keyboard('{Escape}')
    expect(panel()).toBeNull()
    await openMore()
    await pressWithoutLeaving(() => user.click(within(panel() as HTMLElement).getByRole('link', { name: 'AI 리포트' })))
    expect(panel()).toBeNull()
    expect(moreButton().getAttribute('data-pending')).toBe('true')
    expect(moreButton().textContent).toBe('더보기 · AI 리포트')
  })
})
