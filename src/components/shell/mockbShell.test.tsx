// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DemoContext } from '@/components/demo/useDemo'
import { ds } from '@/components/ui/classes'
import { PAPER_ROOTS } from '@/components/ui/paperRoots'
import { bitmapToPngUrl, readLogoBitmap } from '@/lib/forms/png'
import { loadLogo } from '@/lib/storage/clinicProfile'
import { AppShell } from './AppShell'
import { HospitalBrand } from './HospitalBrand'
import { KstClock } from './KstClock'
import { kstClock, kstNow } from './kstNow'
import { BADGE_CLASS } from './NoticeBadge'
import { ENTER_KEY } from './ShellRoot'
import { TabBar } from './TabBar'

// 시안 B 앱 틀 (ui-mockb REQ-17202 AC-17202.1~AC-17202.9, design.md §4 · §7 · §8, notes/gap.md 1-2 · 1-3 · 1-4, 시안 docs/mockups/ui-glow/b header · nav · #progress · changeView).
// jsdom은 CSS를 셈하지 않는다 → 높이 · 너비 · 판 · 빛은 class와 data-* 표시로, 움직임은 표시가 붙고 떨어지는 때로 본다.
// 실제 Supabase에 붙지 않는다. 의원 이름 · 메일 · 그림은 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

const { pathname, router } = vi.hoisted(() => ({ pathname: vi.fn(() => '/dashboard'), router: { replace: vi.fn() } }))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => router }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))
vi.mock('@/lib/auth/adminView', () => ({ listViewHospitals: vi.fn(async () => []), startAdminView: vi.fn(), stopAdminView: vi.fn() }))
vi.mock('@/lib/storage/clinicProfile', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/clinicProfile')>()), loadLogo: vi.fn() }))
vi.mock('@/lib/forms/png', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/forms/png')>()), readLogoBitmap: vi.fn(), bitmapToPngUrl: vi.fn() }))

const HOSPITAL = '가나 정형외과의원'
const EMAIL = 'manager@example.com'
const WIDTH = 'w-[min(89%,1540px)]'
const RAW = 'data:image/png;base64,UkFX'
const CUT = 'data:image/png;base64,Q1VU'

const tokens = (classes: string) => classes.split(/\s+/).filter(Boolean)
const classesOf = (el: Element) => tokens(el.getAttribute('class') ?? '')
const hasAll = (el: Element, classes: string) => expect(classesOf(el)).toEqual(expect.arrayContaining(tokens(classes)))
const hasNone = (el: Element, classes: string) => {
  for (const t of tokens(classes)) expect(classesOf(el), t).not.toContain(t)
}

const nav = () => screen.getByRole('navigation', { name: '메뉴' })
const line = () => nav().firstElementChild as HTMLElement
const strip = () => line().firstElementChild as HTMLElement
const row = () => strip().firstElementChild as HTMLElement
const link = (label: string) => within(strip()).getByText(label, { selector: 'span[data-label]' }).parentElement as HTMLAnchorElement
const tabLinks = () => Array.from(row().querySelectorAll('a'))
const moreButton = () => within(nav()).getByRole('button', { name: /^더보기/ })
const banner = () => screen.getByRole('banner')
const bannerInner = () => banner().firstElementChild as HTMLElement
const stage = () => document.querySelector<HTMLElement>('[data-view-stage]')!
const fill = () => document.querySelector<HTMLElement>('[data-progress]')!
const fillTo = () => Number(fill().style.getPropertyValue('--to'))

// 투명 바탕에 rgb 색 네모 width × height(흰 바탕을 지울 것이 없고, 자르면 그 네모만 남는다)
function picture(rgb: readonly [number, number, number], width = 40, height = 20, margin = 2) {
  const w = width + margin * 2
  const h = height + margin * 2
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = margin; y < margin + height; y++) for (let x = margin; x < margin + width; x++) data.set([...rgb, 255], (y * w + x) * 4)
  return { data, width: w, height: h }
}
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 0))))

// jsdom은 페이지를 옮기지 않는다 → 문서까지 올라온 누름의 기본 동작(이동)만 막는다
const stopNavigation = (e: MouseEvent) => e.preventDefault()

beforeEach(() => {
  pathname.mockReturnValue('/dashboard')
  router.replace.mockReset()
  sessionStorage.clear()
  vi.mocked(loadLogo).mockReset().mockResolvedValue(null)
  vi.mocked(readLogoBitmap).mockReset().mockResolvedValue(null)
  vi.mocked(bitmapToPngUrl).mockReset().mockReturnValue(CUT)
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true, writable: true })
  document.addEventListener('click', stopNavigation)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.removeEventListener('click', stopNavigation)
})

type ShellProps = Partial<Parameters<typeof AppShell>[0]>
const shellTree = (props: ShellProps = {}) => (
  <AppShell hospitalName={HOSPITAL} email={EMAIL} isAdmin={false} {...props}>
    <h1>본문 제목</h1>
  </AppShell>
)
const shell = (props: ShellProps = {}) => render(shellTree(props))

describe('AC-17202.1 머리 띠 · 탭 줄 높이와 너비', () => {
  it('AC-17202.1: 윗줄은 64px(h-16), 탭 줄의 탭 · [더보기]는 52px(h-13)이다', () => {
    shell()
    hasAll(bannerInner(), 'h-16')
    hasNone(bannerInner(), 'h-14')
    for (const el of [...tabLinks(), moreButton()]) {
      hasAll(el, 'h-13')
      hasNone(el, 'h-11')
    }
  })

  it('AC-17202.1: 가로 선은 탭 줄 아래 하나뿐이다 — 위쪽 띠에는 아래 선이 없다', () => {
    shell()
    expect(classesOf(banner()).filter((c) => /^border/.test(c))).toEqual([])
    expect(classesOf(bannerInner()).filter((c) => /^border/.test(c))).toEqual([])
    hasAll(nav(), 'border-b border-line')
  })

  it('AC-17202.1: 머리 띠 · 탭 줄 · 본문 안쪽 너비는 같은 min(89%, 1540px) 가운데이고 옛 1280 폭 · 좌우 24px이 없다', () => {
    shell()
    const main = screen.getByRole('main').firstElementChild as HTMLElement
    for (const el of [bannerInner(), line(), main]) {
      hasAll(el, `mx-auto ${WIDTH}`)
      expect(classesOf(el).filter((c) => /(?:^|:)(?:max-w-7xl|px-6)$/.test(c) && !c.includes('data-wide-page')), el.tagName).toEqual([])
    }
    hasNone(row(), 'px-6')
  })

  it('AC-17202.1: 넓게 쓰는 화면(data-wide-page)은 지금처럼 본문만 푼다 — 머리 띠 · 탭 줄에는 넓힘 class가 없다', () => {
    shell()
    const main = screen.getByRole('main').firstElementChild as HTMLElement
    expect(classesOf(main).filter((c) => c.includes('data-wide-page'))).not.toEqual([])
    for (const el of [bannerInner(), line(), row()]) expect(classesOf(el).filter((c) => c.includes('data-wide-page'))).toEqual([])
  })

  it('AC-17202.1: 마우스 빛(PointerGlow)은 앱 틀에 하나만 둔다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/shell/AppShell.tsx'), 'utf8')
    expect(source.match(/<PointerGlow\s*\/>/g)).toHaveLength(1)
  })
})

describe('AC-17202.2 위쪽 띠 로고', () => {
  it('AC-17202.2: 로고가 없으면 31px 표시 + 병원 이름이고 꼬리표가 없다', async () => {
    shell()
    await settle()
    const mark = banner().querySelector('svg')!
    expect(mark.getAttribute('width')).toBe('31')
    expect(mark.getAttribute('height')).toBe('31')
    expect(within(banner()).getByText(HOSPITAL)).toBeTruthy()
    expect(within(banner()).queryByText('체험판')).toBeNull()
  })

  it("AC-17202.2: 체험판이면 이름 뒤 ' · 체험판' 글자 대신 '체험판' 강조 꼬리표(ds.chip.accent)다", async () => {
    render(<DemoContext.Provider value>{shellTree({ hospitalName: '샘플정형외과의원 · 체험판' })}</DemoContext.Provider>)
    await settle()
    expect(within(banner()).getByText('샘플정형외과의원')).toBeTruthy()
    const chip = within(banner()).getByText('체험판')
    expect(chip.getAttribute('class')).toBe(ds.chip.accent)
    expect(banner().textContent).not.toContain('·')
    expect(banner().textContent?.match(/체험/g)).toHaveLength(1)
  })

  it("AC-17202.2: 진짜 앱에서는 ' · 체험판'으로 끝나는 이름도 그대로 둔다(꼬리표는 체험판 안에서만)", async () => {
    shell({ hospitalName: '샘플정형외과의원 · 체험판' })
    await settle()
    expect(within(banner()).getByText('샘플정형외과의원 · 체험판')).toBeTruthy()
  })

  it('AC-17202.2: 어두운 로고는 흰 종이 판(data-paper) 없이 어두운 작은 판(bg-raised · 1px line · 모서리 control) 위에 놓인다', async () => {
    vi.mocked(loadLogo).mockResolvedValue(RAW)
    vi.mocked(readLogoBitmap).mockResolvedValue(picture([20, 24, 40]))
    render(
      <HospitalBrand name={HOSPITAL} logo>
        <svg data-testid="mark" />
      </HospitalBrand>,
    )
    const img = await waitFor(() => {
      const found = document.querySelector('img')
      if (found === null) throw new Error('로고 그림이 아직 없다')
      return found
    })
    expect(img.getAttribute('src')).toBe(CUT)
    expect(document.querySelector('[data-paper]')).toBeNull()
    const plate = img.parentElement as HTMLElement
    hasAll(plate, 'rounded-control border border-line bg-raised')
  })

  it('AC-17202.2: 밝은 로고는 판 없이 어두운 띠 위에 바로 놓인다(바탕 · 테두리 class 없음)', async () => {
    vi.mocked(loadLogo).mockResolvedValue(RAW)
    vi.mocked(readLogoBitmap).mockResolvedValue(picture([250, 210, 60]))
    render(
      <HospitalBrand name={HOSPITAL} logo>
        <svg data-testid="mark" />
      </HospitalBrand>,
    )
    const img = await waitFor(() => {
      const found = document.querySelector('img')
      if (found === null) throw new Error('로고 그림이 아직 없다')
      return found
    })
    expect(document.querySelector('[data-paper]')).toBeNull()
    let el: HTMLElement | null = img
    while (el && el !== document.body) {
      expect(classesOf(el).filter((c) => /^(?:bg-|border)/.test(c)), el.tagName).toEqual([])
      el = el.parentElement
    }
  })
})

describe('AC-17202.3 설정 로고 미리 보기 판', () => {
  it('AC-17202.3: 밝은 울타리 목록(PAPER_ROOTS)에 위쪽 띠 로고 · 설정 로고 미리 보기 파일이 없다', () => {
    const files = PAPER_ROOTS.map(({ file }) => file)
    expect(files).not.toContain('src/components/settings/ClinicProfileCard.tsx')
    expect(files).not.toContain('src/components/shell/HospitalBrand.tsx')
  })

  it('AC-17202.3: 위쪽 띠와 설정 미리 보기는 같은 판 조각(LogoPlate)과 같은 판 규칙(logoTone)을 쓴다', () => {
    const read = (file: string) => readFileSync(join(process.cwd(), file), 'utf8')
    for (const file of ['src/components/shell/HospitalBrand.tsx', 'src/components/settings/ClinicProfileCard.tsx']) {
      const source = read(file)
      expect(source, file).toContain("from '@/components/common/LogoPlate'")
      expect(source, file).toMatch(/<LogoPlate\b/)
      expect(source, file).not.toContain('data-paper')
    }
    expect(read('src/components/common/LogoPlate.tsx')).toContain("from '@/lib/forms/logoTone'")
  })
})

describe('AC-17202.4 위쪽 띠 오른쪽', () => {
  it('AC-17202.4: 시계 글은 "YYYY년 M월 D일 (요일)　HH:MM (한국 시간)"(가운데 빈칸은 U+3000)이다', () => {
    expect(kstClock(new Date('2026-12-18T10:12:00Z'))).toBe('2026년 12월 18일 (금)　19:12 (한국 시간)')
    expect(kstClock(new Date('2026-01-04T15:05:00Z'))).toBe('2026년 1월 5일 (월)　00:05 (한국 시간)')
    // 다른 화면이 쓰는 옛 글(KST)은 그대로다
    expect(kstNow(new Date('2026-12-18T10:12:00Z'))).toBe('2026년 12월 18일 (금) 19:12 (KST)')
  })

  it('AC-17202.4: 시계는 시계 그림 + 그 글이다(그림은 꾸밈)', () => {
    render(<KstClock />)
    const time = document.querySelector('time')!
    expect(time.textContent).toMatch(/^\d{4}년 \d{1,2}월 \d{1,2}일 \([월화수목금토일]\)　\d{2}:\d{2} \(한국 시간\)$/)
    const box = time.parentElement as HTMLElement
    const icon = box.querySelector('svg')!
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    expect(icon.getAttribute('width')).toBe('15')
    expect(box.firstElementChild).toBe(icon)
  })

  it('AC-17202.4: 계정 단추는 테두리 없는 29px 동그라미(병원 이름 첫 글자) + 메일 + ▾이다', () => {
    shell()
    const button = within(banner()).getByRole('button', { name: `${EMAIL} 계정 메뉴` })
    expect(classesOf(button).filter((c) => /^border(?:-|$)/.test(c) && c !== 'border-0' && c !== 'border-transparent')).toEqual([])
    const avatar = button.querySelector('[data-avatar]') as HTMLElement
    expect(avatar.textContent).toBe('가')
    expect(avatar.getAttribute('aria-hidden')).toBe('true')
    hasAll(avatar, 'size-7.25 bg-accent-soft text-accent font-semibold')
    expect(avatar.style.borderRadius).toBe('50%')
    expect(within(button).getByText(EMAIL)).toBeTruthy()
    expect(button.lastElementChild?.tagName.toLowerCase()).toBe('svg')
  })

  it('AC-17202.4: 관리자 의원 고르기는 그대로 시계 앞에 있다', () => {
    shell({ isAdmin: true })
    const picker = within(banner()).getByRole('button', { name: /보는 의원/ })
    const clock = banner().querySelector('time')!
    expect(picker.compareDocumentPosition(clock) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('AC-17202.5 탭 줄 글자 · 여백 · 지금 탭 빛 · 안 읽은 수', () => {
  it('AC-17202.5: 탭 글자는 15px(탭 줄 감싸개 한 곳)이고 탭 · [더보기]는 따로 글자 크기 class를 두지 않는다', () => {
    shell()
    expect(line().style.fontSize).toBe('15px')
    for (const el of [...tabLinks(), moreButton()]) expect(classesOf(el).filter((c) => /^text-(?:caption|small|body|lead)$/.test(c))).toEqual([])
  })

  it('AC-17202.5: 좌우 여백은 시안 값(16px)이고 첫 탭은 왼쪽 여백이 없다(글자가 로고 왼쪽과 맞음), [더보기]는 오른쪽 2px', () => {
    shell()
    for (const el of tabLinks()) hasAll(el, 'px-4')
    hasAll(row(), '[&>:first-child]:pl-0')
    hasAll(moreButton(), 'pl-4 pr-0.5')
  })

  it('AC-17202.5: 지금 탭에만 data-current(글자 빛)가 있고, 지금 화면이 [더보기] 안이면 [더보기] 단추에 있다', () => {
    const view = shell()
    expect(link('대시보드').hasAttribute('data-current')).toBe(true)
    expect(nav().querySelectorAll('[data-current]')).toHaveLength(1)
    pathname.mockReturnValue('/settings')
    view.rerender(shellTree())
    expect(moreButton().hasAttribute('data-current')).toBe(true)
    expect(nav().querySelectorAll('[data-current]')).toHaveLength(1)
    pathname.mockReturnValue('/admin')
    view.rerender(shellTree())
    expect(nav().querySelectorAll('[data-current]')).toHaveLength(0)
  })

  it('AC-17202.5: 안 읽은 수는 빨간 네모(bg-alert · 흰 글자 · 모서리 6px · 높이 18px)다', () => {
    hasAll(document.body, '') // 자리 맞춤
    const words = tokens(BADGE_CLASS)
    expect(words).toEqual(expect.arrayContaining(['bg-alert', 'text-on-action', 'rounded-input', 'h-4.5', 'min-w-4.5', 'font-semibold', 'text-caption']))
    for (const old of ['bg-accent', 'text-surface', 'rounded-control']) expect(words).not.toContain(old)
  })

  it('AC-17202.5: 탭 차례 · 묶음 · 이름은 그대로다(원장 열둘 · 칸막이 넷, 관리자는 + 칸막이 · 컨설팅)', () => {
    const view = shell()
    const labels = () => tabLinks().map((a) => a.querySelector('[data-label]')!.getAttribute('data-label'))
    expect(labels()).toEqual(['대시보드', '통계', '환자', '예약', '청구', '수납일지', '수입지출', 'ERP 마감', '업무일지', '내 일정', 'MediAi', '공지'])
    expect(row().querySelectorAll(':scope > [aria-hidden="true"]')).toHaveLength(4)
    view.unmount()
    shell({ isAdmin: true })
    expect(labels().at(-1)).toBe('컨설팅')
    expect(row().querySelectorAll(':scope > [aria-hidden="true"]')).toHaveLength(5)
  })
})

describe('AC-17202.6 맨 위 3px 띠', () => {
  it('AC-17202.6: 늘 보이고(옅어지지 않음) 채움은 (지금 탭 차례 + 1) / 칸 수 — 원장은 탭 열둘 + [더보기] = 13칸', () => {
    const view = shell()
    const track = fill().parentElement as HTMLElement
    hasAll(track, 'pointer-events-none fixed inset-x-0 top-0 h-0.75')
    hasNone(track, 'opacity-0')
    expect(track.getAttribute('aria-hidden')).toBe('true')
    expect(fillTo()).toBeCloseTo(1 / 13, 6)
    pathname.mockReturnValue('/claim')
    view.rerender(shellTree())
    expect(fillTo()).toBeCloseTo(5 / 13, 6)
    pathname.mockReturnValue('/notices/week')
    view.rerender(shellTree())
    expect(fillTo()).toBeCloseTo(12 / 13, 6)
    pathname.mockReturnValue('/settings')
    view.rerender(shellTree())
    expect(fillTo()).toBeCloseTo(1, 6)
    pathname.mockReturnValue('/admin')
    view.rerender(shellTree())
    expect(fillTo()).toBe(0)
  })

  it('AC-17202.6: 관리자는 탭 열셋 + [더보기] = 14칸, 데스크는 탭 다섯([더보기] 없음)', () => {
    pathname.mockReturnValue('/consulting')
    const view = shell({ isAdmin: true })
    expect(fillTo()).toBeCloseTo(13 / 14, 6)
    view.unmount()
    pathname.mockReturnValue('/sunap')
    shell({ desk: true })
    expect(fillTo()).toBeCloseTo(2 / 5, 6)
  })

  it('AC-17202.6: 탭 띠 칸(1px 바탕)은 탭 줄 nav 밖 — 첫 진입 움직임이 nav를 옮겨도 창 맨 위에 그대로 있다', () => {
    shell()
    expect(nav().contains(fill())).toBe(false)
    expect(nav().nextElementSibling).toBe(fill().parentElement)
  })

  it('AC-17202.6: 탭을 누르면 채움이 누른 탭 자리로 가고, 경로가 바뀔 때까지 data-loading 반짝임이 붙는다', async () => {
    const user = userEvent.setup()
    const view = shell()
    expect(fill().hasAttribute('data-loading')).toBe(false)
    await user.click(link('청구'))
    expect(fillTo()).toBeCloseTo(5 / 13, 6)
    expect(fill().hasAttribute('data-loading')).toBe(true)
    pathname.mockReturnValue('/claim')
    view.rerender(shellTree())
    expect(fill().hasAttribute('data-loading')).toBe(false)
    expect(fillTo()).toBeCloseTo(5 / 13, 6)
  })

  it('AC-17202.6: 지금 탭을 다시 누르면 읽는 중이 아니다(채움 · 반짝임 그대로)', async () => {
    const user = userEvent.setup()
    shell()
    await user.click(link('대시보드'))
    expect(fill().hasAttribute('data-loading')).toBe(false)
    expect(fillTo()).toBeCloseTo(1 / 13, 6)
  })
})

describe('AC-17202.7 [더보기] · 계정 창', () => {
  const dialog = () => screen.getByRole('dialog')

  it('AC-17202.7: [더보기]를 누르면 흐린 가림막(data-scrim) 위 화면 가운데 창 "더보기"가 열리고 두 칸 격자 46px 단추다', async () => {
    const user = userEvent.setup()
    shell({ isAdmin: true })
    expect(moreButton().getAttribute('aria-haspopup')).toBe('dialog')
    await user.click(moreButton())
    const box = dialog()
    expect(box.getAttribute('aria-modal')).toBe('true')
    expect(within(box).getByRole('heading', { name: '더보기' })).toBeTruthy()
    expect(moreButton().getAttribute('aria-controls')).toBe(box.id)
    hasAll(box, `${ds.layer} fixed top-1/2 left-1/2`)
    const scrim = document.querySelector('[data-scrim]') as HTMLElement
    hasAll(scrim, `fixed inset-0 ${ds.tone.scrim}`)
    for (const list of within(box).getAllByRole('list')) hasAll(list, 'grid grid-cols-2 gap-2')
    for (const a of within(box).getAllByRole('link')) hasAll(a, 'min-h-11.5')
    expect(within(box).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '/staff', '/inventory', '/contacts', '/forms', '/ai-report', '/location', '/consulting', '/library', '/settings',
    ])
    expect(within(box).getAllByText('관리자만')).toHaveLength(2)
    expect(box.querySelector('p')?.textContent).toMatch(/^다른 메뉴 9개/)
  })

  it('AC-17202.7: [더보기] 창은 Esc(초점은 단추로) · 가림막 누르기 · [닫기]로 닫힌다', async () => {
    const user = userEvent.setup()
    shell()
    await user.click(moreButton())
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(moreButton())
    await user.click(moreButton())
    fireEvent.click(document.querySelector('[data-scrim]')!)
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(moreButton())
    await user.click(within(dialog()).getByRole('button', { name: '닫기' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-17202.7: [더보기] 창 안에서 Tab은 창 밖으로 나가지 않는다', async () => {
    const user = userEvent.setup()
    shell()
    await user.click(moreButton())
    for (let i = 0; i < 12; i++) {
      await user.tab()
      expect(dialog().contains(document.activeElement)).toBe(true)
    }
  })

  it('AC-17202.7: 계정 단추를 누르면 병원 이름 창이 열리고 메일 · 관리자 계정 · 가입 승인 · 로그아웃이 다 있다', async () => {
    const user = userEvent.setup()
    shell({ isAdmin: true })
    const button = within(banner()).getByRole('button', { name: `${EMAIL} 계정 메뉴` })
    expect(button.getAttribute('aria-haspopup')).toBe('dialog')
    await user.click(button)
    const box = dialog()
    expect(box.getAttribute('aria-modal')).toBe('true')
    expect(within(box).getByRole('heading', { name: HOSPITAL })).toBeTruthy()
    expect(within(box).getByText(EMAIL)).toBeTruthy()
    expect(within(box).getByText('관리자 계정')).toBeTruthy()
    const menu = within(box).getByRole('menu', { name: '계정' })
    expect(within(menu).getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['가입 승인', '로그아웃'])
    hasAll(menu, 'grid grid-cols-2 gap-2')
    for (const item of within(menu).getAllByRole('menuitem')) hasAll(item, 'min-h-11.5')
    expect(document.activeElement).toBe(within(menu).getAllByRole('menuitem')[0])
    expect(document.querySelector('[data-scrim]')).not.toBeNull()
  })

  it('AC-17202.7: 데스크 계정 창은 데스크 꼬리표 · 비트 PC 연결 · 로그아웃이다', async () => {
    const user = userEvent.setup()
    pathname.mockReturnValue('/sunap')
    shell({ desk: true })
    await user.click(within(banner()).getByRole('button', { name: `${EMAIL} 데스크 계정 메뉴` }))
    const box = dialog()
    expect(within(box).getAllByText('데스크').length).toBeGreaterThan(0)
    expect(within(box).getAllByRole('menuitem').map((el) => el.textContent)).toEqual(['비트 PC 연결', '로그아웃'])
    expect(within(box).queryByText('관리자 계정')).toBeNull()
  })

  it('AC-17202.7: 계정 창은 Esc(초점은 단추로) · 가림막 누르기로 닫힌다', async () => {
    const user = userEvent.setup()
    shell()
    const button = within(banner()).getByRole('button', { name: `${EMAIL} 계정 메뉴` })
    await user.click(button)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(button)
    await user.click(button)
    fireEvent.click(document.querySelector('[data-scrim]')!)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('AC-17202.8 화면 바뀜', () => {
  it('AC-17202.8: 처음 그릴 때는 들어옴이 없다', () => {
    shell()
    expect(stage().hasAttribute('data-arrive')).toBe(false)
    expect(stage().hasAttribute('data-depart')).toBe(false)
  })

  it('AC-17202.8: 차례가 뒤인 탭으로 옮기면 오른쪽 90px에서, 앞인 탭으로 옮기면 왼쪽 90px에서 들어온다(data-arrive · --shift)', () => {
    const view = shell()
    pathname.mockReturnValue('/claim')
    view.rerender(shellTree())
    expect(stage().hasAttribute('data-arrive')).toBe(true)
    expect(stage().style.getPropertyValue('--shift')).toBe('90px')
    pathname.mockReturnValue('/stats')
    view.rerender(shellTree())
    expect(stage().hasAttribute('data-arrive')).toBe(true)
    expect(stage().style.getPropertyValue('--shift')).toBe('-90px')
  })

  it('AC-17202.8: 탭을 누르면 경로가 바뀌기 전에 본문이 반대쪽으로 나가기 시작하고(data-depart), 경로가 바뀌면 들어온다', async () => {
    const user = userEvent.setup()
    const view = shell()
    await user.click(link('청구'))
    expect(stage().hasAttribute('data-depart')).toBe(true)
    expect(stage().style.getPropertyValue('--shift')).toBe('90px')
    pathname.mockReturnValue('/claim')
    view.rerender(shellTree())
    expect(stage().hasAttribute('data-depart')).toBe(false)
    expect(stage().hasAttribute('data-arrive')).toBe(true)
  })

  it('AC-17202.8: 옮기기를 늦추지 않는다 — 누름을 막지 않고(기본 동작 그대로) 탭 줄에 타이머가 없다', () => {
    shell()
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    document.removeEventListener('click', stopNavigation)
    const seen: boolean[] = []
    const watch = (e: MouseEvent) => {
      seen.push(e.defaultPrevented)
      e.preventDefault()
    }
    window.addEventListener('click', watch, { capture: true })
    link('통계').querySelector('span')!.dispatchEvent(event)
    window.removeEventListener('click', watch, { capture: true })
    document.addEventListener('click', stopNavigation)
    expect(seen).toEqual([false])
    const source = readFileSync(join(process.cwd(), 'src/components/shell/TabBar.tsx'), 'utf8')
    expect(source).not.toMatch(/setTimeout|setInterval/)
  })

  it('AC-17202.8: 같은 탭 안 주소가 바뀌면(고시·공지 → 그 주) 들어옴이 없다', () => {
    pathname.mockReturnValue('/notices')
    const view = shell()
    pathname.mockReturnValue('/notices/week')
    view.rerender(shellTree())
    expect(stage().hasAttribute('data-arrive')).toBe(false)
  })
})

describe('AC-17202.7 창 높이 · 층 자리', () => {
  const dialog = () => screen.getByRole('dialog')

  it('AC-17202.7: 창은 화면 높이를 넘지 않고(100dvh 기준 최대 높이) 넘치면 창 안에서 세로로 밀린다 — 짧은 창 · 크게 키운 화면에서도 첫 · 끝 링크에 닿는다', async () => {
    const user = userEvent.setup()
    shell({ isAdmin: true })
    await user.click(moreButton())
    hasAll(dialog(), 'max-h-[calc(100dvh-32px)] overflow-y-auto')
    await user.keyboard('{Escape}')
    await user.click(within(banner()).getByRole('button', { name: `${EMAIL} 계정 메뉴` }))
    hasAll(dialog(), 'max-h-[calc(100dvh-32px)] overflow-y-auto')
  })
})

describe('AC-17202.8 새 문서로 가는 누름 · 뒤로 가기', () => {
  const dialog = () => screen.getByRole('dialog')

  it('AC-17202.8: 입지 분석으로 가는 링크(새 문서)는 본문을 내보내지 않는다 — 떠나기를 취소해 경로가 그대로여도 본문이 보이고 눌린다(누른 탭 · 불러오기 줄은 그대로)', async () => {
    const user = userEvent.setup()
    shell({ isAdmin: true })
    await user.click(moreButton())
    await user.click(within(dialog()).getByRole('link', { name: /입지 분석/ }))
    expect(stage().hasAttribute('data-depart')).toBe(false)
    expect(fill().hasAttribute('data-loading')).toBe(true)
  })

  it('AC-17202.8: 입지 분석 화면에서 다른 탭을 누르는 것(새 문서)도 본문을 내보내지 않는다', async () => {
    const user = userEvent.setup()
    pathname.mockReturnValue('/location')
    shell({ isAdmin: true })
    expect(link('통계').tagName).toBe('A')
    await user.click(link('통계'))
    expect(stage().hasAttribute('data-depart')).toBe(false)
    expect(fill().hasAttribute('data-loading')).toBe(true)
  })

  it('AC-17202.8: 누른 뒤 뒤로 · 앞으로 가기(popstate)가 오면 누른 탭과 본문 나감 · 읽는 중 반짝임을 거둔다', async () => {
    const user = userEvent.setup()
    shell()
    await user.click(link('청구'))
    expect(stage().hasAttribute('data-depart')).toBe(true)
    expect(fill().hasAttribute('data-loading')).toBe(true)
    act(() => void window.dispatchEvent(new PopStateEvent('popstate')))
    expect(stage().hasAttribute('data-depart')).toBe(false)
    expect(fill().hasAttribute('data-loading')).toBe(false)
    expect(link('청구').hasAttribute('data-pending')).toBe(false)
  })
})

describe('AC-17202.9 첫 진입', () => {
  it('AC-17202.9: 로그인에서 막 들어옴 표시(nmedi-enter = 1)가 있으면 앱 틀 뿌리에 data-enter를 한 번 달고 표시를 지운다', () => {
    expect(ENTER_KEY).toBe('nmedi-enter')
    sessionStorage.setItem('nmedi-enter', '1')
    const { container } = shell()
    const root = container.firstElementChild as HTMLElement
    expect(root.hasAttribute('data-enter')).toBe(true)
    expect(sessionStorage.getItem('nmedi-enter')).toBeNull()
    hasAll(root, 'group/app app-ui flex min-h-dvh flex-col bg-canvas text-ink')
  })

  it('AC-17401.4: 앱 틀을 처음 그리면 <html>의 막 들어옴 덮개 표시(data-arriving)를 뗀다 — 막 들어옴 표시가 있을 때', () => {
    document.documentElement.setAttribute('data-arriving', '')
    sessionStorage.setItem('nmedi-enter', '1')
    const { container } = shell()
    expect(document.documentElement.hasAttribute('data-arriving')).toBe(false)
    // 지금 있는 첫 진입은 그대로다(AC-17202.9)
    expect((container.firstElementChild as HTMLElement).hasAttribute('data-enter')).toBe(true)
    expect(sessionStorage.getItem('nmedi-enter')).toBeNull()
  })

  it('AC-17401.4: 막 들어옴 표시가 없어도 data-arriving을 뗀다(덮개가 남지 않게)', () => {
    document.documentElement.setAttribute('data-arriving', '')
    const { container } = shell()
    expect(document.documentElement.hasAttribute('data-arriving')).toBe(false)
    expect((container.firstElementChild as HTMLElement).hasAttribute('data-enter')).toBe(false)
  })

  it('AC-17202.9: 표시가 없으면 data-enter가 없다(새로 고침 · 다른 화면에서 옴)', () => {
    const { container } = shell()
    expect((container.firstElementChild as HTMLElement).hasAttribute('data-enter')).toBe(false)
    sessionStorage.setItem('nmedi-enter', '0')
    cleanup()
    const again = shell()
    expect((again.container.firstElementChild as HTMLElement).hasAttribute('data-enter')).toBe(false)
  })

  it('AC-17202.9: 움직임이 끝난 뒤(1.5초) data-enter를 떼어 다시 그려도 되풀이하지 않는다', () => {
    vi.useFakeTimers()
    sessionStorage.setItem('nmedi-enter', '1')
    const { container } = shell()
    const root = container.firstElementChild as HTMLElement
    expect(root.hasAttribute('data-enter')).toBe(true)
    act(() => void vi.advanceTimersByTime(1500))
    expect(root.hasAttribute('data-enter')).toBe(false)
  })

  it('AC-17202.9: 머리 띠(data-app-header) · 탭 줄(data-tabbar) · 탭 차례(data-tab + --i) · 밑줄(data-runner) 표시가 있다', () => {
    shell()
    expect(document.querySelectorAll('[data-app-header]')).toHaveLength(1)
    expect(nav().hasAttribute('data-tabbar')).toBe(true)
    const tabs = Array.from(nav().querySelectorAll<HTMLElement>('[data-tab]'))
    expect(tabs).toEqual([...tabLinks(), moreButton()])
    expect(tabs.map((el) => el.style.getPropertyValue('--i'))).toEqual(tabs.map((_, at) => String(at)))
    expect(nav().querySelectorAll('[data-runner]')).toHaveLength(1)
    expect(nav().querySelector('[data-runner]')?.hasAttribute('data-tab-runner')).toBe(true)
  })

  it('AC-17202.9: 표시 읽기 · 지우기는 앱 틀 뿌리 한 곳이고, 로그인 쪽 표시 글과 같은 열쇠다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/shell/ShellRoot.tsx'), 'utf8')
    expect(source).toContain('sessionStorage.getItem(ENTER_KEY)')
    expect(source).toContain('sessionStorage.removeItem(ENTER_KEY)')
  })
})

describe('TabBar 홀로 그려도(AppShell 밖) 맨 위 띠가 있다', () => {
  it('AC-17202.6: TabBar 하나만 그려도 맨 위 띠와 채움이 있고, 본문 무대가 없으면 나감 표시를 달 곳이 없어 아무 일도 없다', async () => {
    const user = userEvent.setup()
    render(<TabBar />)
    expect(fillTo()).toBeCloseTo(1 / 13, 6)
    await user.click(link('통계'))
    expect(fill().hasAttribute('data-loading')).toBe(true)
  })
})
