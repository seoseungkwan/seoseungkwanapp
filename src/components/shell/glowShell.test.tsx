// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { AppShell } from './AppShell'
import { TabBar } from './TabBar'

// 빛결 나이트 앱 틀 (ui-glow REQ-17107 AC-17107.1~AC-17107.5 · AC-17119.2, design.md §3 위쪽 띠 · §7 앱 틀, 시안 docs/mockups/ui-glow/b ?p=1 header · #runner · #progress).
// jsdom은 CSS를 계산하지 않고 자리를 재지 않는다 → 모양은 class · data-* 표시로, 밑줄 자리는 가짜 getBoundingClientRect로 본다.
// 실제 Supabase에 붙지 않는다. 의원 이름 · 메일은 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

const { pathname, router } = vi.hoisted(() => ({ pathname: vi.fn(() => '/dashboard'), router: { replace: vi.fn() } }))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => router }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))
vi.mock('@/lib/auth/adminView', () => ({ listViewHospitals: vi.fn(async () => []), startAdminView: vi.fn(), stopAdminView: vi.fn() }))

const HOSPITAL = '가나 정형외과의원'
const EMAIL = 'manager@example.com'

const tokens = (classes: string) => classes.split(/\s+/).filter(Boolean)
const classesOf = (el: Element) => tokens(el.getAttribute('class') ?? '')
const hasAll = (el: Element, classes: string) => expect(classesOf(el)).toEqual(expect.arrayContaining(tokens(classes)))
const hasNone = (el: Element, classes: string) => {
  for (const t of tokens(classes)) expect(classesOf(el), t).not.toContain(t)
}
// 움직임 class(전환 · 시간 · 곡선 · 옮김 · 크기 · 투명도). 탭 밑줄의 미끄러짐은 class가 아니라 globals.css에만 있다
const motionOf = (el: Element) => classesOf(el).filter((c) => /(?:^|:)(?:animate-|transition|duration-|delay-|ease-|-?translate-|-?scale-)/.test(c))

const nav = () => screen.getByRole('navigation', { name: '메뉴' })
const line = () => nav().firstElementChild as HTMLElement
const strip = () => line().firstElementChild as HTMLElement
const row = () => strip().firstElementChild as HTMLElement
const link = (label: string) => within(strip()).getByText(label, { selector: 'span[data-label]' }).parentElement as HTMLAnchorElement
const moreButton = () => within(nav()).getByRole('button', { name: /^더보기/ })
const panel = () => {
  const id = moreButton().getAttribute('aria-controls')
  return id ? document.getElementById(id) : null
}
const runner = () => nav().querySelector<HTMLElement>('[data-tab-runner]')
// 불러오기 줄(시안 B 맨 위 띠, ui-mockb AC-17202.6): 탭 줄(nav) 바로 다음 span(track)과 그 안 채움([data-progress])
const loadBar = () => nav().nextElementSibling as HTMLElement | null
const fill = () => loadBar()?.querySelector<HTMLElement>('[data-progress]') ?? null

// 가짜 자리(px). 탭 줄(nav)은 창 왼쪽 40px에서, 탭 띠의 보이는 칸은 40~1040px, 탭은 차례대로 100px 간격 · 90px 폭, [더보기]는 1100px · 120px
const NAV_LEFT = 40
const STRIP_RIGHT = 1040
const box = (left: number, width: number) =>
  ({ left, width, right: left + width, top: 0, bottom: 44, height: 44, x: left, y: 0, toJSON: () => ({}) }) as DOMRect
let tabLefts = new Map<string, number>()
let moreBox = box(1100, 120)
function placeTabs() {
  tabLefts = new Map(Array.from(row().querySelectorAll('span[data-label]')).map((span, at) => [span.getAttribute('data-label')!, 60 + at * 100]))
}
function fakeRects() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.tagName === 'NAV') return box(NAV_LEFT, 1200)
    if (this.classList.contains('overflow-x-auto')) return box(NAV_LEFT, STRIP_RIGHT - NAV_LEFT)
    if (this.tagName === 'BUTTON' && this.textContent?.startsWith('더보기')) return moreBox
    const label = this.tagName === 'A' ? this.querySelector('span[data-label]')?.getAttribute('data-label') : undefined
    const left = label ? tabLefts.get(label) : undefined
    return left === undefined ? box(0, 0) : box(left, 90)
  })
}
// 시안 B 밑줄(ui-mockb AC-17202.5, 시안 #runner offsetLeft + 10 · width − 20): 좌우 10px 안쪽, nav 기준 자리.
// 탭 띠 첫 탭은 왼쪽 안쪽이 없어(padding-left 0) 왼쪽 0, [더보기]는 오른쪽 안쪽이 2px이라 오른쪽 0
type Edge = 'first' | 'more' | undefined
const spotOf = (left: number, width: number, edge?: Edge) => {
  const from = left + (edge === 'first' ? 0 : 10)
  const to = left + width - (edge === 'more' ? 0 : 10)
  return { transform: `translateX(${from - NAV_LEFT}px)`, width: `${to - from}px` }
}
const spotNow = () => ({ transform: runner()!.style.transform, width: runner()!.style.width })

// requestAnimationFrame을 손으로 돌린다(data-still은 다음 프레임에 떨어진다)
let frames: FrameRequestCallback[] = []
const nextFrame = () =>
  act(() => {
    const now = frames
    frames = []
    for (const run of now) run(0)
  })

// jsdom은 페이지를 옮기지 않는다 → 문서까지 올라온 누름의 기본 동작(이동)만 막는다
const stopNavigation = (e: MouseEvent) => e.preventDefault()

beforeEach(() => {
  pathname.mockReturnValue('/dashboard')
  router.replace.mockReset()
  frames = []
  moreBox = box(1100, 120)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
    frames.push(run)
    return frames.length
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true, writable: true })
  document.addEventListener('click', stopNavigation)
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  document.removeEventListener('click', stopNavigation)
})

const shell = (isAdmin = false) =>
  render(
    <AppShell hospitalName={HOSPITAL} email={EMAIL} isAdmin={isAdmin}>
      <h1>본문 제목</h1>
    </AppShell>,
  )
// TabBar를 가짜 자리로 그린다(처음 잴 때 자리가 있게 렌더 전에 막고, 그린 뒤 탭 차례로 자리를 정해 한 번 더 잰다)
function tabBar(props: Parameters<typeof TabBar>[0] = {}) {
  fakeRects()
  const view = render(<TabBar {...props} />)
  placeTabs()
  view.rerender(<TabBar {...props} />)
  act(() => void window.dispatchEvent(new Event('resize')))
  return view
}

describe('REQ-17107 위쪽 띠 (AC-17107.1)', () => {
  it('AC-17107.1: 뿌리와 main은 bg-canvas이고 bg-surface가 없다', () => {
    const { container } = shell()
    const root = container.firstElementChild as HTMLElement
    for (const el of [root, screen.getByRole('main')]) {
      hasAll(el, 'bg-canvas')
      hasNone(el, 'bg-surface')
    }
    hasAll(root, 'group/app app-ui flex min-h-dvh flex-col text-ink')
  })

  it('AC-17107.1·AC-17202.1: 위쪽 띠 묶음(sticky · 띠와 탭 줄, 그 뒤 맨 위 띠)이 data-app-header를 가지고, 묶음 자신 · 띠 · 탭 줄에는 흐림 · 바탕 class가 없다', () => {
    shell()
    const banner = screen.getByRole('banner')
    const group = banner.parentElement as HTMLElement
    expect(group.hasAttribute('data-app-header')).toBe(true)
    expect(Array.from(group.children)).toEqual([banner, nav(), loadBar()])
    hasAll(group, 'sticky top-0 z-10 print:hidden')
    for (const el of [group, banner, nav()]) {
      expect(classesOf(el).filter((c) => /(?:^|:)(?:backdrop-|blur|bg-|filter|transform)/.test(c)), el.tagName).toEqual([])
    }
    // 시안 B: 가로 선은 탭 줄 아래 하나(위쪽 띠 아래 선 없음)
    hasNone(banner, 'border-b border-line')
    hasAll(nav(), 'relative flex border-b border-line')
    // 앱 틀에 data-app-header는 하나뿐이다
    expect(document.querySelectorAll('[data-app-header]')).toHaveLength(1)
  })

  it('AC-17107.1: 흐림은 globals.css의 [data-app-header]::before에만 있다(묶음 자신에는 없어 불러오기 줄 fixed 기준이 창 그대로)', () => {
    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
    const block = (selector: string) => {
      const at = css.indexOf(`${selector} {`)
      expect(at, selector).toBeGreaterThanOrEqual(0)
      return css.slice(at, css.indexOf('}', at))
    }
    expect(block('[data-app-header]::before')).toMatch(/backdrop-filter:\s*blur\(/)
    expect(block('[data-app-header]::before')).toContain('var(--canvas-veil)')
    expect(block('[data-app-header]')).not.toMatch(/backdrop-filter|filter:|transform/)
  })
})

describe('REQ-17107 탭 글자 · 밑줄 자리 (AC-17107.2)', () => {
  it('AC-17107.2: 탭 글자는 text-muted, 지금 탭은 text-accent font-semibold이고 옛 after: 밑줄 class가 없다', () => {
    tabBar()
    hasAll(link('대시보드'), 'text-accent font-semibold')
    hasNone(link('대시보드'), 'text-ink text-ink-2 text-muted font-medium')
    for (const label of ['통계', '환자', '예약', '청구', '수납일지', '공지']) {
      hasAll(link(label), 'text-muted font-medium hover:text-ink')
      hasNone(link(label), 'text-ink-2 text-accent font-semibold')
    }
    hasAll(moreButton(), 'text-muted font-medium hover:text-ink')
    for (const el of [...Array.from(row().querySelectorAll('a')), moreButton()]) {
      expect(classesOf(el).filter((c) => /^after:(?:absolute|bg-accent|h-0\.5|inset-x-3|bottom-0)$/.test(c)), el.textContent ?? '').toEqual([])
    }
  })

  it('AC-17107.2·AC-17202.5: 밑줄은 nav의 맨 끝 자식 하나 — aria-hidden span(data-tab-runner, 높이 2px · bg-accent · 탭 줄 아래 선에 겹침, 누름을 가로채지 않음, 글자 없음)', () => {
    tabBar()
    const bar = runner()!
    expect(nav().lastElementChild).toBe(bar)
    expect(nav().querySelectorAll('[data-tab-runner]')).toHaveLength(1)
    expect(bar.tagName).toBe('SPAN')
    expect(bar.getAttribute('aria-hidden')).toBe('true')
    expect(bar.textContent).toBe('')
    hasAll(bar, 'pointer-events-none absolute -bottom-px left-0 h-0.5 bg-accent')
    // 미끄러짐은 class가 아니라 globals.css(250ms, 움직임을 켠 기기에서만)
    expect(motionOf(bar)).toEqual([])
    expect(line().contains(bar)).toBe(false)
  })

  it('AC-17107.2·AC-17202.5: 밑줄은 지금 탭 아래에 그 글자 폭(좌우 10px 안쪽, 첫 탭은 왼쪽 0)으로 놓인다', () => {
    tabBar()
    expect(runner()!.hidden).toBe(false)
    expect(spotNow()).toEqual(spotOf(tabLefts.get('대시보드')!, 90, 'first'))
  })

  it('AC-17107.2: 누른 탭이 있으면 누른 탭 아래로 간다(경로는 아직 그대로)', async () => {
    const user = userEvent.setup()
    tabBar()
    await user.click(link('청구'))
    expect(link('청구').getAttribute('data-pending')).toBe('true')
    expect(spotNow()).toEqual(spotOf(tabLefts.get('청구')!, 90))
  })

  it.each([
    ['/contacts', '주소록'],
    ['/settings', '설정'],
  ])('AC-17107.2: 지금 화면(%s)이 [더보기] 안이면 [더보기] 단추 아래 그 폭으로 놓인다', (path, label) => {
    pathname.mockReturnValue(path)
    moreBox = box(1080, 160)
    tabBar()
    expect(moreButton().textContent).toBe(`더보기 · ${label}`)
    hasAll(moreButton(), 'text-accent font-semibold')
    expect(spotNow()).toEqual(spotOf(1080, 160, 'more'))
  })

  it.each(['/admin', '/admin/compare'])('AC-17107.2: 지금 탭이 없는 화면(%s)에서는 밑줄이 숨는다', (path) => {
    pathname.mockReturnValue(path)
    tabBar()
    expect(nav().querySelectorAll('[aria-current]')).toHaveLength(0)
    expect(runner()!.hidden).toBe(true)
  })

  it('AC-17107.2: 데스크 탭 띠에서도 지금 탭 아래에 놓인다([더보기] 없음)', () => {
    pathname.mockReturnValue('/sunap')
    tabBar({ desk: true })
    expect(within(nav()).queryByRole('button')).toBeNull()
    expect(nav().lastElementChild).toBe(runner())
    expect(spotNow()).toEqual(spotOf(tabLefts.get('수납일지')!, 90))
  })

  it('AC-17107.2: 탭이 띠 밖으로 밀려 일부만 보이면 보이는 만큼만, 다 밀려 안 보이면 숨는다(옛 밑줄이 띠에 잘리던 것과 같다)', () => {
    pathname.mockReturnValue('/notices')
    tabBar()
    // 공지는 띠 끝(보이는 칸 오른쪽 끝 1040px)을 넘는 자리로 옮긴다
    tabLefts.set('공지', 1000)
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(spotNow()).toEqual({ transform: `translateX(${1010 - NAV_LEFT}px)`, width: `${STRIP_RIGHT - 1010}px` })
    tabLefts.set('공지', 1200)
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(runner()!.hidden).toBe(true)
  })

  it('AC-17107.2: 탭 링크끼리의 차례 · 이웃 · 묶음은 그대로다 — 밑줄은 탭 줄 감싸개 밖 nav 끝이라 탭 띠 · [더보기] 감싸개에 끼지 않는다', () => {
    tabBar({ isAdmin: true })
    expect(Array.from(line().children)).toEqual([strip(), moreButton().parentElement])
    expect(Array.from(nav().children)).toEqual([line(), runner()])
    // 묶음 끝 탭 다음은 칸막이, 그다음이 다음 묶음 첫 탭
    expect(link('통계').nextElementSibling?.getAttribute('aria-hidden')).toBe('true')
    expect(link('통계').nextElementSibling?.nextElementSibling).toBe(link('환자'))
    expect(link('컨설팅').nextElementSibling).toBeNull()
    expect(strip().nextElementSibling).toBe(moreButton().parentElement)
  })
})

describe('REQ-17107 밑줄 미끄러짐 (AC-17107.3)', () => {
  it('AC-17107.3: 처음 그릴 때는 data-still이 붙어 그 자리에 바로 서고, 다음 프레임에 떨어진다', () => {
    tabBar()
    expect(runner()!.hasAttribute('data-still')).toBe(true)
    nextFrame()
    expect(runner()!.hasAttribute('data-still')).toBe(false)
    expect(spotNow()).toEqual(spotOf(tabLefts.get('대시보드')!, 90, 'first'))
  })

  it('AC-17107.3: 다른 탭으로 옮기면 transform · width 인라인 값이 새 자리로 바뀌고 data-still이 없다(미끄러짐은 globals.css)', () => {
    const view = tabBar()
    nextFrame()
    pathname.mockReturnValue('/stats')
    view.rerender(<TabBar />)
    expect(runner()!.hasAttribute('data-still')).toBe(false)
    expect(spotNow()).toEqual(spotOf(tabLefts.get('통계')!, 90))
    pathname.mockReturnValue('/settings')
    view.rerender(<TabBar />)
    expect(runner()!.hasAttribute('data-still')).toBe(false)
    expect(spotNow()).toEqual(spotOf(1100, 120, 'more'))
  })

  it('AC-17107.3: 창 크기가 바뀌어 자리가 바뀌면 data-still이 붙어 미끄러지지 않고 새 자리에 바로 선다', () => {
    tabBar()
    nextFrame()
    for (const [label, at] of tabLefts) tabLefts.set(label, at + 30)
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(runner()!.hasAttribute('data-still')).toBe(true)
    expect(spotNow()).toEqual(spotOf(tabLefts.get('대시보드')!, 90, 'first'))
    nextFrame()
    expect(runner()!.hasAttribute('data-still')).toBe(false)
  })

  it('AC-17107.3: 탭 띠가 옆으로 밀리면(scroll) 밑줄도 data-still로 바로 따라간다', () => {
    tabBar()
    nextFrame()
    // 첫 탭이 보이는 칸 왼쪽(40px) 밖으로 8px 밀렸다 → 보이는 칸 왼쪽부터 그 탭 오른쪽 안쪽(32 + 90 − 10)까지
    tabLefts.set('대시보드', 32)
    act(() => void fireEvent.scroll(strip()))
    expect(runner()!.hasAttribute('data-still')).toBe(true)
    expect(spotNow()).toEqual({ transform: `translateX(${40 - NAV_LEFT}px)`, width: '72px' })
  })

  it('AC-17107.3: 자리가 그대로면 창 크기 알림이 와도 아무것도 바꾸지 않는다(미끄러지는 중에 끊지 않는다)', () => {
    const view = tabBar()
    nextFrame()
    pathname.mockReturnValue('/stats')
    view.rerender(<TabBar />)
    act(() => void window.dispatchEvent(new Event('resize')))
    expect(runner()!.hasAttribute('data-still')).toBe(false)
    expect(frames).toEqual([])
  })

  it('AC-17107.3: 숨었다가 다시 자리가 생기면 미끄러지지 않고 바로 선다', () => {
    pathname.mockReturnValue('/admin')
    const view = tabBar()
    expect(runner()!.hidden).toBe(true)
    nextFrame()
    pathname.mockReturnValue('/claim')
    view.rerender(<TabBar />)
    expect(runner()!.hidden).toBe(false)
    expect(runner()!.hasAttribute('data-still')).toBe(true)
    expect(spotNow()).toEqual(spotOf(tabLefts.get('청구')!, 90))
  })

  it('AC-17107.3: 밑줄 소스에는 움직임 class · 타이머가 없고, 미끄러짐 250ms는 globals.css의 움직임을 켠 기기 블록 안에만 있다', () => {
    const tabBarSource = readFileSync(join(process.cwd(), 'src/components/shell/TabBar.tsx'), 'utf8')
    expect(tabBarSource).not.toMatch(/setTimeout|setInterval|duration-250|transition-\[/)
    const css = readFileSync(join(process.cwd(), 'src/app/globals.css'), 'utf8')
    const motion = css.slice(css.indexOf('@media (prefers-reduced-motion: no-preference)'))
    expect(motion).toMatch(/\[data-tab-runner\]\s*\{\s*transition: transform 250ms/)
    expect(motion).toMatch(/\[data-tab-runner\]\[data-still\]\s*\{\s*transition: none/)
  })
})

describe('REQ-17107 불러오기 줄 (AC-17107.4 · AC-17202.6)', () => {
  it('AC-17107.4·AC-17202.6: 불러오기 줄은 TabBar가 탭 줄 바로 다음에 그리는 aria-hidden 줄 하나 — 창 맨 위(fixed inset-x-0 top-0) 3px, 시안 B는 늘 보이고 채움은 지금 탭 차례다(그라데이션은 globals.css)', () => {
    tabBar()
    const bar = loadBar()!
    expect(document.querySelectorAll('[data-progress]')).toHaveLength(1)
    expect(bar.tagName).toBe('SPAN')
    expect(bar.getAttribute('aria-hidden')).toBe('true')
    expect(bar.textContent).toBe('')
    hasAll(bar, 'pointer-events-none fixed inset-x-0 top-0 h-0.75')
    hasNone(bar, 'absolute bottom-0 h-0.5 bg-accent opacity-0')
    // 평소(누른 탭 없음): 불러오는 중 표시 없이 대시보드 차례(1 / 13)까지 채운다
    expect(fill()!.hasAttribute('data-loading')).toBe(false)
    expect(Number(fill()!.style.getPropertyValue('--to'))).toBeCloseTo(1 / 13, 6)
    for (const el of [bar, fill()!]) expect(classesOf(el).filter((c) => /^(?:bg-(?:linear|gradient)|from-|via-|to-|shadow)/.test(c))).toEqual([])
  })

  it('AC-17107.4·AC-17202.6: 누른 뒤 경로가 그대로인 동안 누른 탭 차례까지 채우며 불러오는 중(data-loading)이고, 경로가 바뀌면 그 표시가 사라진다', async () => {
    const user = userEvent.setup()
    const view = tabBar()
    await user.click(link('통계'))
    expect(fill()!.hasAttribute('data-loading')).toBe(true)
    expect(Number(fill()!.style.getPropertyValue('--to'))).toBeCloseTo(2 / 13, 6)
    pathname.mockReturnValue('/stats')
    view.rerender(<TabBar />)
    expect(fill()!.hasAttribute('data-loading')).toBe(false)
    expect(Number(fill()!.style.getPropertyValue('--to'))).toBeCloseTo(2 / 13, 6)
  })

  it('AC-17107.4: 앱 틀 안에서 줄의 조상(위쪽 띠 묶음 · 탭 줄)에 fixed 기준을 바꾸는 class(흐림 · 변형 · 거르기)가 없다', () => {
    shell()
    for (let el = loadBar()!.parentElement; el && el !== document.body; el = el.parentElement) {
      expect(classesOf(el).filter((c) => /(?:^|:)(?:backdrop-|blur|filter|transform|translate-|scale-|rotate-|will-change|contain-)/.test(c)), el.tagName).toEqual([])
    }
  })
})

describe('REQ-17107 [더보기] 판 (AC-17107.5)', () => {
  it('AC-17107.5·AC-17202.7·AC-19303.1: 판은 ds.layer 모양이고, 768px 이상은 화면 가운데 창(폭 min(490px, 88%))이다 — 폰은 아래 메뉴 위에 붙는 판(phoneSheet.test)', async () => {
    const user = userEvent.setup()
    tabBar()
    await user.click(moreButton())
    const p = panel()!
    hasAll(p, ds.layer)
    hasAll(p, 'fixed top-1/2 left-1/2 w-[min(490px,88%)] -translate-x-1/2 -translate-y-1/2')
    expect(classesOf(p).filter((c) => c.startsWith('md:'))).toEqual([])
  })

  it('AC-17107.5·AC-17202.7: 지금 화면 항목은 border-accent-rim bg-accent-soft text-accent이고 다른 항목은 기본 모양이다. 항목 · 차례는 그대로다', async () => {
    pathname.mockReturnValue('/contacts')
    const user = userEvent.setup()
    tabBar()
    await user.click(moreButton())
    const links = within(panel()!).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/staff', '/inventory', '/contacts', '/forms', '/ai-report', '/library', '/settings'])
    const current = links.filter((a) => a.getAttribute('aria-current') === 'page')
    expect(current.map((a) => a.getAttribute('href'))).toEqual(['/contacts'])
    hasAll(current[0]!, 'border border-accent-rim bg-accent-soft text-accent font-semibold')
    hasNone(current[0]!, 'text-accent-strong before:bg-accent before:w-0.5 border-line border-line-strong')
    // 다른 항목은 시안 B 기본 단추(.more-tabs .btn): 1px line-strong 테두리 · field 바탕 · ink 600
    for (const a of links.filter((x) => x !== current[0])) {
      hasAll(a, 'border border-line-strong bg-field text-ink font-semibold')
      hasNone(a, 'border-accent-rim bg-accent-soft text-accent')
    }
  })

  it('AC-17107.5: 키보드 동작은 그대로다 — Esc로 닫히고 초점은 [더보기]로 돌아온다', async () => {
    const user = userEvent.setup()
    tabBar()
    await user.click(moreButton())
    expect(panel()).not.toBeNull()
    await user.keyboard('{Escape}')
    expect(panel()).toBeNull()
    expect(document.activeElement).toBe(moreButton())
  })
})

describe('REQ-17119 탭이 빠지지 않는다 (AC-17119.2)', () => {
  it.each([
    [false, ['/dashboard', '/stats', '/patients', '/calendar', '/claim', '/sunap', '/cashbook', '/erp', '/worklog', '/schedule', '/mediai', '/notices'], ['/staff', '/inventory', '/contacts', '/forms', '/ai-report', '/library', '/settings']],
    [
      true,
      ['/dashboard', '/stats', '/patients', '/calendar', '/claim', '/sunap', '/cashbook', '/erp', '/worklog', '/schedule', '/mediai', '/notices', '/consulting'],
      ['/staff', '/inventory', '/contacts', '/forms', '/ai-report', '/location', '/consulting', '/library', '/settings'],
    ],
  ] as const)('AC-17119.2: 관리자 %s — 탭 띠 · [더보기] 판의 주소와 차례는 그대로이고, 밑줄 · 불러오기 줄은 링크 · 단추를 더하지 않는다', async (isAdmin, stripPaths, morePaths) => {
    const user = userEvent.setup()
    tabBar({ isAdmin })
    expect(Array.from(row().querySelectorAll(':scope > a')).map((a) => a.getAttribute('href'))).toEqual(stripPaths)
    expect(within(nav()).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(stripPaths)
    expect(within(nav()).getAllByRole('button')).toEqual([moreButton()])
    await user.click(moreButton())
    expect(within(panel()!).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual(morePaths)
  })
})
