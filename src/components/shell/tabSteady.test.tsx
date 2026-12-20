// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from './AppShell'

// 탭 줄 자리 고정 (tab-steady REQ-17001, 시안 docs/mockups/tab-steady ?s=a — 사용자 "1").
// 넓게 쓰는 화면(data-wide-page)이 있어도 위쪽 띠 · 보는 의원 띠 · 탭 줄은 1280 가운데 그대로이고, 본문 안쪽만 넓어진다.
// jsdom은 CSS를 계산하지 않는다 → 감싸개마다 class를 글자 그대로 견준다. 실제 Supabase에 붙지 않는다. 의원 이름 · 메일은 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

const { pathname, router } = vi.hoisted(() => ({ pathname: vi.fn(() => '/sunap'), router: { replace: vi.fn() } }))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => router }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))
vi.mock('@/lib/auth/adminView', () => ({ listViewHospitals: vi.fn(async () => []), startAdminView: vi.fn(), stopAdminView: vi.fn() }))

const HOSPITAL = '가나 정형외과의원'
const EMAIL = 'manager@example.com'
const VIEWING = { hospitalId: '22222222-2222-4222-8222-222222222222', name: '다라 정형외과의원' }

const tokens = (classes: string) => classes.split(/\s+/).filter(Boolean)
const classesOf = (el: Element) => tokens(el.getAttribute('class') ?? '')
// class 모음이 글자 그대로 같다(차례는 보지 않는다)
const same = (el: Element, classes: string) => expect([...classesOf(el)].sort()).toEqual([...tokens(classes)].sort())
// 넓힘: 시안 B(ui-mockb AC-17202.1)에서는 본문 안쪽만 폭 제한(min(89%, 1540px))을 풀고 창 폭 · 좌우 24px이 된다
const WIDE = 'lg:group-has-[[data-wide-page]]/app:w-full lg:group-has-[[data-wide-page]]/app:px-6'
const isWide = (c: string) => c.includes('group-has-[[data-wide-page]]')
const wideOnes = (root: Element) => Array.from(root.querySelectorAll('*')).filter((el) => classesOf(el).some(isWide))

// 지금 class에서 넓힘 class만 뺀 것(그 밖의 class는 한 글자도 그대로). 시안 B(ui-mockb AC-17202.1): 1280 · 좌우 24px 대신 모든 감싸개가 같은 min(89%, 1540px) 가운데
const CAP = 'w-[min(89%,1540px)]'
const HEADER_INNER = `mx-auto ${CAP} flex h-16 items-center justify-between gap-4 max-md:h-12 max-md:gap-2`
const TAB_LINE = `mx-auto flex ${CAP} min-w-0`
// 탭 줄(옆으로 밀리는 칸 안)은 감싸개 폭을 채운다 — 폭 제한은 감싸개 한 곳
const TAB_ROW = 'flex w-max min-w-full items-stretch gap-1.25 [&>:first-child]:pl-0'
const BAND_INNER = `mx-auto flex h-11 ${CAP} items-center gap-2`
// 본문 안쪽은 넓힘 class까지 지금 그대로
const MAIN_INNER = `mx-auto ${CAP} pt-6 ${WIDE} pb-12 max-md:pt-4 max-md:pb-8 print:w-full print:p-0`

type Viewing = typeof VIEWING | undefined
const shell = (viewing: Viewing) =>
  render(
    <AppShell hospitalName={HOSPITAL} email={EMAIL} isAdmin viewing={viewing}>
      <div data-wide-page="">
        <h1>넓게 쓰는 화면</h1>
      </div>
    </AppShell>,
  )

const headerInner = () => screen.getByRole('banner').firstElementChild as HTMLElement
const tabLine = () => screen.getByRole('navigation', { name: '메뉴' }).firstElementChild as HTMLElement
// 탭 줄: 탭 줄 감싸개 안 탭 띠(옆으로 밀리는 칸)의 첫 자식(shell.test의 strip().firstElementChild와 같다)
const tabRow = () => tabLine().firstElementChild?.firstElementChild as HTMLElement
const mainInner = () => screen.getByRole('main').firstElementChild as HTMLElement
const bandInner = () => document.querySelector('[data-view-band]')?.firstElementChild as HTMLElement

beforeEach(() => {
  pathname.mockReturnValue('/sunap')
  router.replace.mockReset()
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true, writable: true })
})
afterEach(() => cleanup())

describe('tab-steady REQ-17001 · ui-mockb AC-17202.1 앱 틀 위쪽은 늘 같은 폭 가운데, 넓힘은 본문만', () => {
  it.each([
    ['보는 의원 없음', undefined],
    ['다른 의원 보는 중', VIEWING],
  ] as const)('AC-17001.1: 넓은 화면(%s)에서도 위쪽 띠 안쪽 · 탭 줄 감싸개 · 탭 줄은 지금 class 그대로이고 넓힘 class가 없다', (_name, viewing) => {
    shell(viewing)
    same(headerInner(), HEADER_INNER)
    same(tabLine(), TAB_LINE)
    same(tabRow(), TAB_ROW)
    for (const el of [headerInner(), tabLine(), tabRow()]) expect(classesOf(el).filter(isWide)).toEqual([])
  })

  it('AC-17001.2·AC-17202.1: 보는 의원 띠 안쪽은 지금 class(mx-auto flex h-11 w-[min(89%,1540px)] items-center gap-2) 그대로이고 넓힘 class가 없다', () => {
    shell(VIEWING)
    expect(bandInner()).toBeTruthy()
    same(bandInner(), BAND_INNER)
    expect(classesOf(bandInner()).filter(isWide)).toEqual([])
  })

  it.each([
    ['보는 의원 없음', undefined],
    ['다른 의원 보는 중', VIEWING],
  ] as const)('AC-17001.3: 뿌리는 group/app 그대로이고, 넓힘 class를 가진 것은 본문 안쪽 감싸개 하나뿐이다(%s)', (_name, viewing) => {
    const { container } = shell(viewing)
    const root = container.firstElementChild as HTMLElement
    expect(classesOf(root).filter((c) => c === 'group' || c.startsWith('group/'))).toEqual(['group/app'])
    same(mainInner(), MAIN_INNER)
    expect(wideOnes(container)).toEqual([mainInner()])
    // 같은 폭 감싸개는 그대로 있다(위쪽 띠 안쪽 · 탭 줄 감싸개 · 본문 안쪽, 보는 중이면 띠 안쪽까지). 옛 1280(max-w-7xl)은 없다
    const capped = Array.from(container.querySelectorAll('*')).filter((el) => classesOf(el).includes(CAP))
    expect(capped).toEqual(viewing ? [bandInner(), headerInner(), tabLine(), mainInner()] : [headerInner(), tabLine(), mainInner()])
    expect(Array.from(container.querySelectorAll('*')).filter((el) => classesOf(el).some((c) => /(?:^|:)max-w-7xl$/.test(c)))).toEqual([])
  })

  // 넓게 쓰는 화면 여섯은 고치지 않는다 — 뿌리의 data-wide-page가 지금 자리 그대로다(청구는 메모 칸, 수납일지는 시트를 띄울 때만)
  const WIDE_SCREENS: readonly (readonly [string, string])[] = [
    ['src/components/calendar/CalendarScreen.tsx', '<div data-wide-page="" style={style} className="grid gap-3 max-md:gap-2">'],
    ['src/components/claim/memo/MemoPanel.tsx', '<div data-wide-page="" className="flex flex-col gap-3">'],
    ['src/components/gsheet/SunapTab.tsx', "<div data-wide-page={sheet ? '' : undefined} className={sheet ? SHEET_ROOT : WEB_ROOT}>"],
    ['src/components/erp/ErpScreen.tsx', '<div data-wide-page="" className="grid grid-cols-[minmax(0,1fr)] gap-4">'],
    ['src/components/schedule/ScheduleScreen.tsx', '<div data-wide-page="" className="grid gap-3">'],
    // 컨설팅은 ui-mockb AC-17209.1(TASK-9)에서 왼쪽 메뉴가 머리말 아래 작은 탭 줄이 되어 뿌리는 옆 나눔(flex) 없이 한 칸이다 — 넓힘 · 회색 바탕 표시 자리는 같다
    ['src/components/consulting/ConsultingFrame.tsx', '<div data-wide-page="" data-st-canvas="" className="min-w-0">'],
  ]
  it.each(WIDE_SCREENS)('AC-17001.4: %s는 지금처럼 뿌리에 data-wide-page를 단다', (file, root) => {
    // 예약 뿌리에 병원 기본 색 표시(data-cal-root, ui-glow AC-17110.5)가 더해져도 넓힘 표시 자리는 같다 — 그 표시만 빼고 견준다
    const source = readFileSync(join(process.cwd(), file), 'utf8').replace(/ data-cal-root(?:=""|=\{[^}]*\})?/g, '')
    expect(source).toContain(root)
  })
})
