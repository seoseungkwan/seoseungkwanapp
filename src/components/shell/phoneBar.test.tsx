// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { announceLive } from '@/lib/announce/live'
import { fillStatus } from '@/lib/gsheet/status'
import { AccountMenu } from './AccountMenu'
import { TabBar } from './TabBar'

// 폰 아래 메뉴 · 전체 메뉴 (specs/phone-app REQ-19301 · REQ-19302, design.md 1 · 2절, 시안 docs/mockups/phone-app).
// 폭은 가짜 matchMedia로 정한다. 저장소는 가짜이고 실제 Supabase에 붙지 않는다. 시험 자료는 모두 지어낸 값이다

const { pathname, unreadCount } = vi.hoisted(() => ({
  pathname: vi.fn(() => '/dashboard'),
  unreadCount: vi.fn(async (): Promise<number | 'failed'> => 'failed'),
}))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => ({ replace: vi.fn() }) }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount }))
vi.mock('@/components/auth/SignOutButton', () => ({ SignOutButton: () => <button type="button">로그아웃</button> }))

// Tailwind max-md:와 같은 글이어야 한다 — 브라우저 글꼴을 크게 쓰면 rem 폭과 px 폭이 갈려 위 · 아래 메뉴가 둘 다 사라진다
const PHONE = 'screen and (width < 48rem)'
let phone = true
let listeners: (() => void)[] = []
// jsdom은 다른 문서로 옮기지 못한다 → 앱이 누름을 다 본 뒤(문서까지 올라온 뒤) 옮김만 막는다
const stay = (e: Event) => e.preventDefault()
const setPhone = (next: boolean) => {
  phone = next
  act(() => listeners.forEach((listener) => listener()))
}

beforeEach(() => {
  document.addEventListener('click', stay)
  phone = true
  listeners = []
  pathname.mockReturnValue('/dashboard')
  unreadCount.mockReset()
  unreadCount.mockResolvedValue('failed')
  announceLive.set(null)
  fillStatus.reset()
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === PHONE && phone
    },
    media: query,
    addEventListener: (_: string, listener: () => void) => listeners.push(listener),
    removeEventListener: (_: string, listener: () => void) => {
      listeners = listeners.filter((one) => one !== listener)
    },
  }))
})
afterEach(() => {
  cleanup()
  document.removeEventListener('click', stay)
  announceLive.set(null)
  fillStatus.reset()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const bar = () => screen.getByRole('navigation', { name: '아래 메뉴' })
const cells = () => Array.from(bar().querySelectorAll<HTMLElement>(':scope > a, :scope > button'))
const all = () => within(bar()).getByRole('button', { name: /^전체/ })
const classesOf = (el: Element) => Array.from(el.classList)
const source = (path: string) => readFileSync(join(process.cwd(), 'src', path), 'utf8')
/** 전체 메뉴를 열고 그 창을 준다 */
const openAll = () => {
  fireEvent.click(all())
  return screen.getByRole('dialog', { name: '전체 메뉴' })
}

describe('REQ-19301 아래 고정 메뉴', () => {
  it('AC-19301.1: 화면 맨 아래에 고정된 다섯 칸 — 대시보드 · 통계 · 예약 · 청구 · 전체, 칸마다 그림과 이름', () => {
    render(<TabBar />)
    expect(cells().map((cell) => cell.textContent)).toEqual(['대시보드', '통계', '예약', '청구', '전체'])
    expect(classesOf(bar())).toEqual(expect.arrayContaining(['fixed', 'inset-x-0', 'bottom-0', 'h-(--phone-bar)']))
    for (const cell of cells()) {
      expect(cell.querySelector('svg')?.getAttribute('aria-hidden'), cell.textContent ?? '').toBe('true')
      expect(classesOf(cell), cell.textContent ?? '').toContain('min-h-11')
    }
    expect(cells().slice(0, 4).map((cell) => cell.getAttribute('href'))).toEqual(['/dashboard', '/stats', '/calendar', '/claim'])
  })

  it('AC-19301.3: 데스크는 데스크 탭 다섯이고 [전체]가 없다', () => {
    pathname.mockReturnValue('/sunap')
    render(<TabBar desk />)
    expect(cells().map((cell) => cell.textContent)).toEqual(['업무일지', '수납일지', '예약', '카톡알림', '자료실'])
    expect(within(bar()).queryByRole('button')).toBeNull()
  })

  it('AC-19301.4: 지금 화면의 칸이 강조색이고 aria-current가 있다', () => {
    pathname.mockReturnValue('/stats')
    render(<TabBar />)
    const stats = within(bar()).getByRole('link', { name: '통계' })
    expect(stats.getAttribute('aria-current')).toBe('page')
    expect(classesOf(stats)).toContain('text-accent')
    expect(cells().filter((cell) => classesOf(cell).includes('text-accent'))).toEqual([stats])
  })

  it('AC-19301.4: 아래 메뉴에 없는 화면이면 [전체]가 지금 모양이다', () => {
    pathname.mockReturnValue('/inventory')
    render(<TabBar />)
    expect(cells().filter((cell) => classesOf(cell).includes('text-accent'))).toEqual([all()])
    expect(bar().querySelector('[aria-current]')).toBeNull()
  })

  it('AC-19301.4: 누르면 경로가 바뀌기 전에 누른 칸이 먼저 지금 모양이 된다(aria-current는 그대로)', () => {
    render(<TabBar />)
    const stats = within(bar()).getByRole('link', { name: '통계' })
    fireEvent.click(stats)
    expect(stats.getAttribute('data-pending')).toBe('true')
    expect(cells().filter((cell) => classesOf(cell).includes('text-accent'))).toEqual([stats])
    expect(within(bar()).getByRole('link', { name: '대시보드' }).getAttribute('aria-current')).toBe('page')
  })

  it('AC-19301.5: 768px 이상이면 아래 메뉴가 없고 위쪽 탭 줄 그대로다. 폭이 바뀌면 서로 바뀐다', () => {
    phone = false
    render(<TabBar />)
    expect(screen.queryByRole('navigation', { name: '아래 메뉴' })).toBeNull()
    expect(screen.getByRole('navigation', { name: '메뉴' })).toBeTruthy()
    setPhone(true)
    expect(screen.queryByRole('navigation', { name: '메뉴' })).toBeNull()
    expect(cells()).toHaveLength(5)
    setPhone(false)
    expect(screen.queryByRole('navigation', { name: '아래 메뉴' })).toBeNull()
    expect(screen.getByRole('navigation', { name: '메뉴' })).toBeTruthy()
  })

  it('AC-19301.5: 폭을 모르면(서버 · matchMedia 없음) 위쪽 탭 줄이다', () => {
    expect(renderToString(<TabBar />)).not.toContain('아래 메뉴')
    vi.stubGlobal('matchMedia', undefined)
    render(<TabBar />)
    expect(screen.getByRole('navigation', { name: '메뉴' })).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: '아래 메뉴' })).toBeNull()
  })

  it('AC-19301.6: 위쪽 탭 줄은 768px 미만에서 처음 그림부터 숨고, 위쪽 띠는 보는 중 띠가 없을 때만 붙지 않는다', () => {
    phone = false
    render(<TabBar />)
    expect(classesOf(screen.getByRole('navigation', { name: '메뉴' }))).toContain('max-md:hidden')
    const css = source('app/globals.css')
    const at = css.indexOf('[data-app-header]:not(:has([data-view-band]))')
    expect(at).toBeGreaterThan(0)
    expect(css.slice(at, css.indexOf('}', at))).toMatch(/position:\s*relative/)
    expect(css.lastIndexOf('@media screen and (width < 48rem)', at)).toBeGreaterThan(0)
  })

  it('AC-19301.7: 아래 메뉴 높이(--phone-bar)는 화면의 768px 미만에서만 60px + 손잡이 자리이고 본문이 그만큼 비운다', () => {
    const css = source('app/globals.css')
    expect(css).toMatch(/\.app-ui \{\s*--phone-bar:\s*0px;/)
    expect(css).toMatch(/@media screen and \(width < 48rem\) \{\s*:has\(> \[data-app-header\]\) \{\s*--phone-bar:\s*calc\(60px \+ env\(safe-area-inset-bottom, 0px\)\);/)
    expect(css).toMatch(/\.app-ui > :where\(main\) \{\s*padding-bottom:\s*var\(--phone-bar\);/)
  })

  it('AC-19301.7: 아래에 붙는 저장 줄과 알림 글은 아래 메뉴 위에 선다', () => {
    const STICKY = [
      'dashboard/briefing/StickyConnect.tsx',
      'gsheet/settings/SheetSettings.tsx',
      'inventory/CountTool.tsx',
      'inventory/ExcelImport.tsx',
      'inventory/ReceiptConfirm.tsx',
    ]
    for (const file of STICKY) expect(source(`components/${file}`), file).toMatch(/sticky bottom-0 max-md:bottom-\(--phone-bar\)/)
    // ERP 마감은 폭 앞말을 쓰지 않는 폴더다(AC-11420.2) — 768px 이상에서 이 값은 0px이라 그대로다
    expect(source('components/erp/settings/SettingsPanel.tsx')).toContain('sticky bottom-(--phone-bar) ')
    for (const file of ['ui/Toast.tsx', 'calendar/CalendarScreen.tsx', 'gcalSettings/frame/notice.tsx']) {
      expect(source(`components/${file}`), file).toContain('max-md:bottom-[calc(var(--phone-bar)+16px)]')
    }
  })

  it('AC-19301.1: 아래 메뉴는 본문에서 붙는 것(z 10 — 목록 제목 줄 · 저장 줄)보다 위, 본문이 여는 창(z 20부터)보다 아래다', () => {
    expect(source('app/globals.css')).toMatch(/@media screen and \(width < 48rem\) \{[\s\S]*?\n {2}\[data-app-header\] \{\s*z-index:\s*15;\s*\}/)
  })

  it('AC-19301.5: 폰 폭으로 갔다가 돌아오면 위쪽 탭 줄의 지금 탭 밑줄이 다시 선다(폰을 돌리거나 창을 좁혔다 넓힐 때)', () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const [left, width] = this.hasAttribute('data-tab-shown') ? [100, 80] : [0, 1000]
      return { left, width, right: left + width, top: 0, bottom: 40, height: 40, x: left, y: 0, toJSON: () => ({}) } as DOMRect
    })
    phone = false
    render(<TabBar />)
    const runner = () => screen.getByRole('navigation', { name: '메뉴' }).querySelector<HTMLElement>('[data-tab-runner]')!
    const width = runner().style.width
    expect(width).not.toBe('')
    setPhone(true)
    setPhone(false)
    expect(runner().hidden).toBe(false)
    expect(runner().style.width).toBe(width)
  })
})

describe('REQ-19302 전체 메뉴', () => {
  it('AC-19302.1: [전체]를 누르면 묶음 이름과 모든 탭이 있는 창이 열리고, 다시 누르면 닫힌다', () => {
    render(<TabBar />)
    expect(all().getAttribute('aria-expanded')).toBe('false')
    const dialog = openAll()
    expect(all().getAttribute('aria-expanded')).toBe('true')
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['숫자', '환자 · 진료', '돈', '의원 일'])
    const links = within(dialog).getAllByRole('link')
    expect(links.map((a) => a.textContent)).toEqual([
      '대시보드', '통계', 'AI 리포트', '환자', '예약', '청구', '수납일지', '수입지출', 'ERP 마감',
      '업무일지', '내 일정', 'MediAi', '공지', '직원', '재고', '주소록', '서식', '자료실', '설정',
    ])
    expect(links.map((a) => a.getAttribute('href'))).toContain('/notices')
    fireEvent.click(all())
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-19302.1: 관리자는 관리자 묶음(컨설팅 · 입지 분석)이 더 있다', () => {
    render(<TabBar isAdmin />)
    const dialog = openAll()
    expect(within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toContain('관리자')
    expect(within(dialog).getByRole('link', { name: '컨설팅' })).toBeTruthy()
    expect(within(dialog).getByRole('link', { name: '입지 분석' })).toBeTruthy()
  })

  it('AC-19302.1: 열면 초점이 지금 화면의 칸(없으면 첫 칸)으로 간다', () => {
    pathname.mockReturnValue('/inventory')
    render(<TabBar />)
    const dialog = openAll()
    const inventory = within(dialog).getByRole('link', { name: '재고' })
    expect(inventory.getAttribute('aria-current')).toBe('page')
    expect(document.activeElement).toBe(inventory)
  })

  it('AC-19302.2: 탭을 누르면 창이 닫히고, 경로가 바뀌어도 닫혀 있다', () => {
    const view = render(<TabBar />)
    const link = within(openAll()).getByRole('link', { name: '재고' })
    fireEvent.click(link)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(all().getAttribute('data-pending')).toBe('true')
    openAll()
    pathname.mockReturnValue('/stats')
    view.rerender(<TabBar />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-19302.3: 숨긴 탭은 전체 메뉴에도 없다', () => {
    render(<TabBar hidden={['/erp', '/mediai', '/cashbook']} />)
    const names = within(openAll()).getAllByRole('link').map((a) => a.textContent)
    for (const name of ['ERP 마감', 'MediAi', '수입지출']) expect(names).not.toContain(name)
    expect(names).toContain('수납일지')
  })

  it("AC-19302.4: 안 읽은 공지 수가 [전체]와 전체 메뉴의 '공지'에 보인다", async () => {
    unreadCount.mockResolvedValue(3)
    render(<TabBar />)
    act(() => announceLive.set([{ id: 'a' }] as never))
    await waitFor(() => expect(all().textContent).toContain('4'))
    expect(all().getAttribute('aria-label') ?? all().textContent).toContain('안 읽은 관련 글 3건, 안 읽은 공지 1개')
    const notice = within(openAll()).getByRole('link', { name: /^공지/ })
    expect(notice.textContent).toContain('4')
    // 숫자는 칸의 그림 위에 겹쳐 놓여 칸 폭에 잘리지 않는다
    for (const holder of [all(), notice]) {
      expect(classesOf(holder)).toContain('relative')
      expect(classesOf(within(holder).getByText('4'))).toContain('absolute')
    }
    // 수는 한 번만 읽는다
    expect(unreadCount).toHaveBeenCalledTimes(1)
  })
})

describe('계정 창', () => {
  it('AC-19302.1 · AC-19302.2: 창이 열려 있어도 아래 메뉴는 가림막에 덮이지 않고 눌린다 — 지금 화면의 칸을 눌러도 창이 닫힌다', () => {
    render(<TabBar />)
    const dialog = openAll()
    // 창 · 가림막(z 40)은 아래 메뉴(z 50) 안이 아니라 그 옆에 그린다
    expect(bar().contains(dialog)).toBe(false)
    expect(bar().querySelector('[data-scrim]')).toBeNull()
    fireEvent.click(within(bar()).getByRole('link', { name: '대시보드' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-19302.2 · AC-19304.2: 앱 틀 창은 한 번에 하나다 — 계정 창을 연 채 [전체]를 누르면 계정 창이 닫히고 초점은 전체 메뉴 안이다', () => {
    render(
      <>
        <AccountMenu email="a@example.com" hospitalName="가짜의원" isAdmin={false} />
        <TabBar />
      </>,
    )
    fireEvent.click(screen.getByRole('button', { name: /계정 메뉴/ }))
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    const dialog = openAll()
    expect(screen.getAllByRole('dialog')).toEqual([dialog])
    expect(dialog.contains(document.activeElement)).toBe(true)
    // 거꾸로도 같다
    fireEvent.click(screen.getByRole('button', { name: /계정 메뉴/ }))
    expect(screen.getAllByRole('dialog').map((el) => el.contains(screen.getByRole('menu', { name: '계정' })))).toEqual([true])
  })

  it('AC-19302.2: 계정 창을 연 채 아래 메뉴로 다른 화면에 가면 창이 닫힌다', () => {
    const view = render(<AccountMenu email="demo@example.com" hospitalName="샘플의원" isAdmin={false} />)
    fireEvent.click(screen.getByRole('button', { name: /계정 메뉴/ }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    pathname.mockReturnValue('/stats')
    view.rerender(<AccountMenu email="demo@example.com" hospitalName="샘플의원" isAdmin={false} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
