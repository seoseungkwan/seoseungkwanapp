// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { ds } from '@/components/ui/classes'
import { announceLive } from '@/lib/announce/live'
import { unreadCount } from '@/lib/storage/notices'
import { ANNOUNCE_TAB, MENU, NOTICE_MEMBERS, type MenuPath } from './menu'
import { BADGE_CLASS } from './NoticeBadge'
import { NoticeSwitch } from './NoticeSwitch'
import { HiddenTabsProvider } from './role'

// 공지 안 메뉴 [고시·공지 | 공지사항] (specs/tab-tidy REQ-16902 AC-16902.4 · AC-16902.5, design.md 4절, 시안 docs/mockups/tab-tidy ?s=notice).
// 탭 띠의 '공지' 자리 하나로 두 화면을 잇는다 — 둘 다 숨김이 아닐 때만 그리고, 칸마다 그쪽 안 읽은 수(탭과 같은 숫자 모양)가 붙는다.
// 저장소만 가짜다(실제 Supabase에 붙지 않는다). 숫자 글자는 진짜 lib/notices/view가 만든다
const { pathname } = vi.hoisted(() => ({ pathname: vi.fn<() => string | null>(() => '/notices') }))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }) }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn() }))

const count = vi.mocked(unreadCount)
const NOTICES = MENU.find((m) => m.path === '/notices')!
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
// 칸 모양은 설정 안 메뉴(SettingsPage)와 같은 시안 B 작은 탭(알약, ds.tabs.pill — ui-mockb AC-17208.1 '탭 안 나눔은 시안 작은 탭').
// 설정 안 메뉴 소스가 그 칸을 쓰는지도 본다(같은 줄 · 칸 클래스, design.md 4절)
const settingsSrc = read('src/components/settings/SettingsPage.tsx')
const tokens = (classes: string) => classes.split(/\s+/).filter(Boolean)
const classesOf = (el: Element) => tokens(el.getAttribute('class') ?? '')
// 칸 안 숫자는 BADGE_CLASS의 ml-1.5로 이름과 띄운다(탭과 같다) — 알약 칸의 gap-1.75(꼬리표 · 작은 수 자리)는 숫자와 겹쳐 쓰지 않는다.
// 알약 칸의 폰 전용 높이(max-md:h-11)는 새 화면에 폰 전용 모양을 만들지 않는 규칙(2026-11-21)이라 뺀다 — 모든 폭에서 PC 모양 그대로
const BASE = tokens(`${ds.tabs.pill.item} whitespace-nowrap no-underline`).filter((c) => c !== 'gap-1.75' && c !== 'max-md:h-11')
const IDLE = BASE
const CURRENT = [...BASE.filter((c) => c !== 'text-ink-2'), ...tokens(ds.tabs.pill.on)]

const sw = () => screen.queryByRole('navigation', { name: '공지 안 메뉴' })
const cells = () => within(sw()!).getAllByRole('link')
const cell = (label: string) => cells().find((a) => a.firstChild?.textContent === label)!

function mount(ui: ReactElement = <NoticeSwitch />, { hidden = [], demo = false }: { hidden?: readonly MenuPath[]; demo?: boolean } = {}) {
  return render(
    <DemoContext.Provider value={demo}>
      <HiddenTabsProvider hidden={hidden}>{ui}</HiddenTabsProvider>
    </DemoContext.Provider>,
  )
}

beforeEach(() => {
  pathname.mockReturnValue('/notices')
  count.mockReset()
  count.mockResolvedValue('failed')
  announceLive.set(null)
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
})
afterEach(() => {
  cleanup()
  announceLive.set(null)
})

describe('공지 안 메뉴 (AC-16902.4)', () => {
  it('AC-17208.1: 설정 안 메뉴도 같은 알약 칸(ds.tabs.pill)을 쓴다 — 두 안 메뉴가 같은 모양이다', () => {
    expect(settingsSrc).toContain('const subIdle = `${ds.tabs.pill.item} whitespace-nowrap no-underline`')
    expect(settingsSrc).toContain('className={ds.tabs.pill.row}')
  })

  it('AC-16902.4: 둘 다 숨김이 아니면 nav "공지 안 메뉴" 안에 [고시·공지 → /notices] · [공지사항 → /announce] 두 칸이 이 차례로 있다(공지 자리 NOTICE_MEMBERS 차례)', () => {
    mount()
    const nav = sw()!
    expect(nav.tagName).toBe('NAV')
    expect(cells().map((a) => [a.firstChild?.textContent, a.getAttribute('href')])).toEqual([
      ['고시·공지', '/notices'],
      ['공지사항', '/announce'],
    ])
    expect(NOTICE_MEMBERS.map((m) => m.href)).toEqual(['/notices', '/announce'])
    // 줄 모양: 설정 안 메뉴와 같은 알약 줄(ds.tabs.pill.row, ui-mockb AC-17208.1) + 위 16px(제목 줄 아래), 인쇄에 나오지 않는다(AC-16902.5)
    expect(classesOf(nav)).toEqual(expect.arrayContaining([...tokens(ds.tabs.pill.row), 'mt-4', 'print:hidden']))
    // 링크만 있고 단추 · 고르기 칸은 없다(페이지 이동 링크라 tablist가 아니다)
    expect(nav.querySelectorAll('button, [role="tab"], [role="tablist"]')).toHaveLength(0)
    // 폰 전용 모양(화면 폭 앞말)이 없다
    const all = [nav, ...Array.from(nav.querySelectorAll('[class]'))].flatMap((el) => classesOf(el))
    expect(all.filter((c) => /(^|:)(?:max-|min-)?(?:sm|md|lg|\d*xl):/.test(c))).toEqual([])
  })

  it.each([
    ['/notices', '고시·공지'],
    ['/notices/week', '고시·공지'],
    ['/notices/x', '고시·공지'],
    ['/announce', '공지사항'],
    ['/announce/x', '공지사항'],
  ])('AC-16902.4: %s에서는 [%s] 칸이 지금 칸(aria-current="page" · 지금 모양, 설정 안 메뉴와 같은 칸 클래스)이고 다른 칸은 기본 모양이다', (path, current) => {
    pathname.mockReturnValue(path)
    mount()
    const on = cell(current)
    expect(on.getAttribute('aria-current')).toBe('page')
    expect(classesOf(on).sort()).toEqual([...CURRENT].sort())
    const off = cells().filter((a) => a !== on)
    expect(off).toHaveLength(1)
    expect(off[0]!.hasAttribute('aria-current')).toBe(false)
    expect(classesOf(off[0]!).sort()).toEqual([...IDLE].sort())
    expect(sw()!.querySelectorAll('[aria-current]')).toHaveLength(1)
  })

  it.each(['/noticesx', '/announces', '/dashboard'])('AC-16902.4: %s는 두 화면 아래가 아니라 지금 칸이 없다', (path) => {
    pathname.mockReturnValue(path)
    mount()
    expect(sw()!.querySelectorAll('[aria-current]')).toHaveLength(0)
  })

  it('AC-16902.4: 주소를 모르면(경로 null) 지금 칸 없이 두 칸을 그린다', () => {
    pathname.mockReturnValue(null)
    mount()
    expect(cells()).toHaveLength(2)
    expect(sw()!.querySelectorAll('[aria-current]')).toHaveLength(0)
  })

  it('AC-16902.4: 칸마다 그쪽 안 읽은 수가 탭과 같은 숫자 모양(BADGE_CLASS)으로 붙는다 — 고시·공지 3건 · 공지사항 2개, 바뀌면 따라 바뀐다', async () => {
    count.mockResolvedValue(3)
    announceLive.set(['n1', 'n2'])
    mount()
    await waitFor(() => expect(cell('고시·공지').textContent).toBe('고시·공지3안 읽은 관련 글 3건'))
    expect(count).toHaveBeenCalledTimes(1)
    expect(cell('공지사항').textContent).toBe('공지사항2안 읽은 공지 2개')
    for (const [label, n] of [['고시·공지', '3'], ['공지사항', '2']] as const) {
      const [, dot, sr] = Array.from(cell(label).childNodes) as HTMLElement[]
      expect(dot!.getAttribute('aria-hidden'), label).toBe('true')
      expect(dot!.getAttribute('class'), label).toBe(BADGE_CLASS)
      expect(dot!.textContent, label).toBe(n)
      expect(classesOf(sr!), label).toContain('sr-only')
    }
    act(() => announceLive.set([]))
    expect(cell('공지사항').textContent).toBe('공지사항')
  })

  it('AC-16902.4: 안 읽은 수가 0 · 모름이면 칸은 이름뿐이다', async () => {
    count.mockResolvedValue(0)
    mount()
    await waitFor(() => expect(count).toHaveBeenCalledTimes(1))
    await act(async () => {})
    expect(cells().map((a) => a.textContent)).toEqual(['고시·공지', '공지사항'])
  })

  it.each([
    [['/notices'], false],
    [['/notices', '/announce'], false],
    [['/notices'], true],
    [['/announce'], true],
    [['/notices', '/announce'], true],
  ] as const)('AC-16902.4: 숨김 %j(체험판 %s)이면 하나만 보이거나 둘 다 없어 안 메뉴를 그리지 않는다(고시·공지 수도 읽지 않는다)', async (hidden, demo) => {
    count.mockResolvedValue(3)
    const { container } = mount(<NoticeSwitch />, { hidden, demo })
    await act(async () => {})
    expect(sw()).toBeNull()
    expect(container.innerHTML).toBe('')
    expect(count).not.toHaveBeenCalled()
  })

  it.each([
    [[] as MenuPath[], false],
    [[] as MenuPath[], true],
    [['/announce'] as MenuPath[], false],
    [['/stats', '/claim', '/sunap'] as MenuPath[], false],
    [['/stats', '/library'] as MenuPath[], true],
  ])('AC-16902.4: 숨김 %j(체험판 %s)에서는 고시·공지 · 공지사항이 둘 다 보여 안 메뉴가 있다(로그인한 사람에게 공지사항은 늘 보인다, announce AC-2759.2)', (hidden, demo) => {
    mount(<NoticeSwitch />, { hidden, demo })
    expect(cells().map((a) => a.getAttribute('href'))).toEqual(['/notices', '/announce'])
  })
})

describe('공지 안 메뉴 — 이름 · 주소 · 모양 그대로 (AC-16902.5)', () => {
  it("AC-16902.5: 칸 이름 · 주소는 지금 탭 이름 · 주소 그대로다(MENU '고시·공지' /notices · ANNOUNCE_TAB '공지사항' /announce) — 새 주소가 없다", () => {
    mount()
    expect(cells().map((a) => a.firstChild?.textContent)).toEqual([NOTICES.label, ANNOUNCE_TAB.label])
    expect(cells().map((a) => a.getAttribute('href'))).toEqual([NOTICES.href, ANNOUNCE_TAB.href])
    expect(NOTICE_MEMBERS).toEqual([NOTICES, ANNOUNCE_TAB])
  })

  it('AC-16902.4·AC-16902.5: 소스 — next/link로 잇고, 칸 숫자는 탭 띠와 같은 NoticeBadge · AnnounceBadge를 쓰며, 보이는지는 탭 띠와 같은 거르기(숨김 · 체험판)다', () => {
    const src = read('src/components/shell/NoticeSwitch.tsx')
    expect(src).toMatch(/import Link from 'next\/link'/)
    expect(src).toMatch(/<NoticeBadge \/>/)
    expect(src).toMatch(/<AnnounceBadge \/>/)
    expect(src).toMatch(/useHiddenTabs\(\)/)
    expect(src).toMatch(/useDemo\(\)/)
    expect(src).toMatch(/\(!inDemo && item === ANNOUNCE_TAB\) \|\| !hidden\.includes\(item\.path\)/)
    // 탭 띠(TabBar)의 거르기와 같은 말이다(NEVER_HIDDEN 가운데 공지 자리에 드는 것은 ANNOUNCE_TAB 하나). 거르기는 TabBar가 부르는 tabSlots.ts에 있다(ui-mockb AC-17202.6)
    expect(read('src/components/shell/TabBar.tsx')).toMatch(/import \{[^}]*\bstripGroups\b[^}]*\} from '\.\/tabSlots'/)
    const bar = read('src/components/shell/tabSlots.ts')
    expect(bar).toMatch(/\(!inDemo && NEVER_HIDDEN\.includes\(item\)\) \|\| !hidden\.includes\(item\.path\)/)
    expect(/const NEVER_HIDDEN = \[([^\]]*)\]/.exec(bar)?.[1]?.split(',').map((s) => s.trim())).toEqual(['LIBRARY_TAB', 'ANNOUNCE_TAB'])
    // 서식 · 글자 · 색 값을 새로 짓지 않는다
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\[[0-9]+px\]/)
  })
})
