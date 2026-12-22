// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isValidElement } from 'react'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from '@/components/shell/AppShell'
import { guardPage } from '@/lib/auth/guard.server'
import { HospitalReadError, NotSignedInError, readMe, type Hospital, type Me } from '@/lib/auth/hospital.server'
import { TabAccessReadError, readTabAccessRows } from '@/lib/auth/tabAccess.server'
import { AdminViewReadError, readAdminView } from '@/lib/auth/adminView.server'
import type { TabAccessRow } from '@/components/shell/menu'
import { currentMe, currentView } from './currentMe.server'
import AppLayout, { generateMetadata } from './layout'

// 앱 화면 틀((app) 레이아웃): 그리기 전에 guard가 병원 상태를 보고, 승인된 사람만 AppShell 안에 페이지를 그린다(자동 로그아웃 없음, login-numbers REQ-9806)
// (design.md '앱 틀'·'데이터 흐름'). 읽기(readMe)만 흉내 내고, guard·gate(어디로 보낼지)는 진짜를 쓴다

vi.mock('@/lib/auth/hospital.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/hospital.server')>()),
  readMe: vi.fn(),
}))
// 관리자만 보는 탭 목록 읽기(multi-admin AC-7706.2)도 흉내 낸다 — 실제 Supabase에 붙지 않는다.
// 기본값은 migration 씨앗 12줄 '모두에게'(숨김 없음)라 아래 지금 시험들은 그대로 지난다
vi.mock('@/lib/auth/tabAccess.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/tabAccess.server')>()),
  readTabAccessRows: vi.fn(),
}))
// 진짜 guardPage를 감싸 어떤 경로로 불렀는지만 본다
vi.mock('@/lib/auth/guard.server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/auth/guard.server')>()
  return { ...real, guardPage: vi.fn(real.guardPage) }
})
// 레이아웃과 generateMetadata가 같은 읽기(currentMe)를 쓰는지 보려고 진짜 currentMe를 감싼다.
// 시험(react-server 밖)에서 React cache는 그냥 부르기라 부를 때마다 guard가 한 번 돈다 — 요청 안 한 번 읽기는 Next 서버 몫
vi.mock('./currentMe.server', async (importOriginal) => {
  const real = await importOriginal<typeof import('./currentMe.server')>()
  return { ...real, currentMe: vi.fn(real.currentMe), currentView: vi.fn(real.currentView) }
})
// 보는 의원 읽기(admin-view AC-8006.1)도 흉내 낸다 — 실제 Supabase에 붙지 않는다. 기본은 '보는 중 아님'(null)이라 아래 지금 시험들은 그대로 지난다
vi.mock('@/lib/auth/adminView.server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/auth/adminView.server')>()),
  readAdminView: vi.fn(),
}))
// 진짜 AppShell을 감싸 레이아웃이 넘긴 값(병원 이름·메일·관리자·데스크)만 본다 (desk-feedback AC-6305.3)
vi.mock('@/components/shell/AppShell', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/components/shell/AppShell')>()
  return { ...real, AppShell: vi.fn(real.AppShell) }
})
// redirect()는 Next에서 던져서 그리기를 멈춘다 → 같은 모양으로 흉내 낸다.
// 데스크 앱 틀 안 DeskGate(desk-feedback AC-6306.3)가 쓰는 usePathname·useRouter도 흉내 낸다(같은 router를 늘 돌려준다 — Next처럼)
const { redirect, pathname, router } = vi.hoisted(() => ({
  redirect: vi.fn((to: string): never => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  }),
  pathname: vi.fn(() => '/dashboard'),
  router: { replace: vi.fn() },
}))
vi.mock('next/navigation', () => ({ redirect, usePathname: pathname, useRouter: () => router }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))

const read = vi.mocked(readMe)
const readView = vi.mocked(readAdminView)
const currentViewMock = vi.mocked(currentView)
const readTabs = vi.mocked(readTabAccessRows)
// 지금 탭 16개(mediai AC-13007.2·erp-tab AC-11409.4·cashbook AC-13501.2로 카톡알림 다음에 MediAi·ERP 마감·수입지출) 모두 '모두에게'(multi-admin AC-7705.3)
const SEED_PATHS = ['/stats', '/claim', '/notices', '/patients', '/worklog', '/sunap', '/calendar', '/kakao', '/mediai', '/erp', '/cashbook', '/ai-report', '/forms', '/staff', '/inventory', '/contacts']
const SEED: TabAccessRow[] = SEED_PATHS.map((path) => ({ path, adminOnly: false }))
const guard = vi.mocked(guardPage)
const current = vi.mocked(currentMe)
const shell = vi.mocked(AppShell)

const HOSPITAL: Hospital = {
  id: 'h1',
  name: '가나 정형외과의원',
  applicantName: '홍길동',
  phone: null,
  email: 'manager@example.com',
  status: 'approved',
  createdAt: '2026-10-28T01:23:45+00:00',
}
const me = (status: Hospital['status'] | null, isAdmin = false): Me => ({
  email: 'manager@example.com',
  hospital: status === null ? null : { ...HOSPITAL, status },
  isAdmin,
})

beforeEach(() => {
  read.mockReset()
  read.mockResolvedValue(me('approved'))
  readTabs.mockReset()
  readTabs.mockResolvedValue(SEED)
  readView.mockReset()
  readView.mockResolvedValue(null)
  currentViewMock.mockClear()
  guard.mockClear()
  current.mockClear()
  shell.mockClear()
  redirect.mockClear()
  pathname.mockReturnValue('/dashboard')
  router.replace.mockClear()
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true, writable: true })
})

afterEach(() => {
  cleanup()
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

const page = <h1>페이지</h1>

describe('(app) 레이아웃', () => {
  it('AC-008.1: 승인된 사용자 — 그리기 전에 guard를 한 번 부르고, 앱 틀(띠·탭 줄) 본문에 페이지를 그린다', async () => {
    render(await AppLayout({ children: page }))
    expect(guard).toHaveBeenCalledTimes(1)
    expect(redirect).not.toHaveBeenCalled()
    const banner = screen.getByRole('banner')
    expect(within(banner).getByText('가나 정형외과의원')).toBeTruthy()
    expect(within(banner).getByRole('button', { name: /manager@example\.com/ })).toBeTruthy()
    expect(screen.getByRole('navigation', { name: '메뉴' })).toBeTruthy()
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('페이지')
  })

  it('AC-008.1: guard에 넘기는 경로는 앱 화면 경로(/dashboard) — 병원 상태로만 정해지는 앱 공통 문지기', async () => {
    await AppLayout({ children: page })
    expect(guard).toHaveBeenCalledExactlyOnceWith('/dashboard')
  })

  // 옛 AC-303.4는 세로 구분선을 아예 막았다. 탭 줄 정리(specs/tab-tidy AC-16901.1·AC-16901.2)부터 세로 줄은 탭 띠 묶음 사이 칸막이뿐이다(원장 넷 · 관리자 다섯)
  it('AC-303.4·AC-16901.1·AC-16901.2: 관리자든 아니든 탭 줄에 [관리자] 링크가 없고 세로 줄은 묶음 사이 칸막이뿐이다(원장 넷 · 관리자 다섯)', async () => {
    for (const isAdmin of [true, false]) {
      read.mockResolvedValue(me('approved', isAdmin))
      render(await AppLayout({ children: page }))
      const nav = screen.getByRole('navigation', { name: '메뉴' })
      expect(within(nav).queryByRole('link', { name: '관리자' }), String(isAdmin)).toBeNull()
      expect(within(nav).queryByText('관리자'), String(isAdmin)).toBeNull()
      const seps = Array.from(nav.querySelectorAll('[aria-hidden="true"].w-px'))
      expect(seps, String(isAdmin)).toHaveLength(isAdmin ? 5 : 4)
      // 칸막이는 링크가 아니고 맨 앞 · 맨 끝에 없다(앞뒤가 모두 탭 링크)
      for (const sep of seps) {
        expect(sep.closest('a'), String(isAdmin)).toBeNull()
        expect(sep.previousElementSibling?.tagName, String(isAdmin)).toBe('A')
        expect(sep.nextElementSibling?.tagName, String(isAdmin)).toBe('A')
      }
      expect(screen.queryByRole('link', { name: '관리자' }), String(isAdmin)).toBeNull()
      cleanup()
    }
  })

  // 자동 로그아웃 없앰 (login-numbers REQ-9806, 2026-12-02 사용자 결정). 직접 누르는 [로그아웃]은 계정 메뉴에 그대로다
  it('AC-9806.1: 앱 화면 틀은 자동 로그아웃(IdleLogout)을 붙이지 않고 AppShell 하나만 돌려준다 — 원장·데스크 모두, 넘기는 값은 그대로', async () => {
    const desk: Me = { email: 'desk@example.com', hospital: null, isAdmin: false, desk: { hospitalId: 'h1', hospitalName: '가나 정형외과의원' } }
    const cases = [
      ['원장', me('approved'), { hospitalId: 'h1', hospitalName: '가나 정형외과의원', email: 'manager@example.com', isAdmin: false, desk: false }],
      ['데스크', desk, { hospitalId: null, hospitalName: '가나 정형외과의원', email: 'desk@example.com', isAdmin: false, desk: true }],
    ] as const
    for (const [who, user, props] of cases) {
      read.mockResolvedValue(user)
      const tree = await AppLayout({ children: page })
      // 뿌리가 AppShell 자체다 — 옆에 붙는 형제(옛 <IdleLogout />)를 묶는 조각이 아니다
      expect(isValidElement(tree), who).toBe(true)
      expect(tree.type, who).toBe(AppShell)
      expect(tree.props, who).toEqual({ ...props, hiddenTabs: [], viewing: null, children: page })
    }
  })

  it('AC-9806.1: 앱 화면을 29분 넘게 그대로 두어도 1분 전 안내(alert)·자동 로그아웃 글이 뜨지 않는다', async () => {
    const tree = await AppLayout({ children: page })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      render(tree)
      await act(() => vi.advanceTimersByTimeAsync(29 * 60_000 + 1_000))
      expect(screen.queryByRole('alert')).toBeNull()
      const text = document.body.textContent ?? ''
      for (const old of ['자동으로 로그아웃', '계속 쓰기', '다시 30분']) expect(text, old).not.toContain(old)
    } finally {
      vi.useRealTimers()
    }
  })

  it('AC-002.2: 로그인했고 병원 줄이 없으면(/login → /dashboard로 온 사람 포함) /signup으로 보내고 그리지 않는다', async () => {
    read.mockResolvedValue(me(null))
    await expect(AppLayout({ children: page })).rejects.toThrow('NEXT_REDIRECT /signup')
    expect(redirect).toHaveBeenCalledExactlyOnceWith('/signup')
  })

  it('AC-002.3: 대기·거절이면 /pending으로 보내고 그리지 않는다', async () => {
    for (const status of ['pending', 'rejected'] as const) {
      redirect.mockClear()
      read.mockResolvedValue(me(status))
      await expect(AppLayout({ children: page })).rejects.toThrow('NEXT_REDIRECT /pending')
      expect(redirect).toHaveBeenCalledExactlyOnceWith('/pending')
    }
  })

  it('AC-002.1: 로그인이 풀렸으면 /login으로 보낸다', async () => {
    read.mockRejectedValue(new NotSignedInError())
    await expect(AppLayout({ children: page })).rejects.toThrow('NEXT_REDIRECT /login')
  })

  it('AC-002.8: 내 병원 줄 읽기가 실패하면 돌려보내지 않고 그대로 던진다 → 오류 화면(E-PAGE-FAILED)', async () => {
    read.mockRejectedValue(new HospitalReadError('읽기 실패'))
    await expect(AppLayout({ children: page })).rejects.toBeInstanceOf(HospitalReadError)
    expect(redirect).not.toHaveBeenCalled()
  })

  it('AC-002.2: guard가 지나보낸 Me에 승인된 병원 줄이 없으면(올 수 없는 상태) 그리지 않고 던진다 → 오류 화면', async () => {
    guard.mockResolvedValueOnce(me(null))
    await expect(AppLayout({ children: page })).rejects.toThrow()
    guard.mockResolvedValueOnce(me('pending'))
    await expect(AppLayout({ children: page })).rejects.toThrow()
  })

  it("AC-402.3: generateMetadata — 탭 이름 틀은 { template: '%s · <의원 이름>', default: '<의원 이름>' }이고 currentMe(guard '/dashboard') 읽기를 쓴다", async () => {
    expect(await generateMetadata()).toEqual({ title: { template: '%s · 가나 정형외과의원', default: '가나 정형외과의원' } })
    expect(current).toHaveBeenCalledTimes(1)
    expect(guard).toHaveBeenCalledExactlyOnceWith('/dashboard')
  })

  it('AC-402.3: 레이아웃 그리기와 generateMetadata는 같은 읽기 currentMe를 같이 쓴다(레이아웃이 guard를 따로 부르지 않는다)', async () => {
    await generateMetadata()
    render(await AppLayout({ children: page }))
    expect(current).toHaveBeenCalledTimes(2)
    expect(guard.mock.calls).toEqual([['/dashboard'], ['/dashboard']])
    expect(within(screen.getByRole('banner')).getByText('가나 정형외과의원')).toBeTruthy()
  })

  it("AC-402.3: currentMe는 요청 안에서 한 번 캐시한 guardPage('/dashboard') 읽기다(React cache, 서버 전용)", () => {
    const source = readFileSync(join(process.cwd(), 'src/app/(app)/currentMe.server.ts'), 'utf8')
    expect(source).toMatch(/^import 'server-only'$/m)
    expect(source).toMatch(/import \{ cache \} from 'react'/)
    expect(source).toMatch(/export const currentMe = cache\(\(\) => guardPage\('\/dashboard'\)\)/)
  })

  it('AC-402.3: 승인 전이면 generateMetadata도 지금처럼 guard가 보낸다(대기·거절 → /pending, 병원 줄 없음 → /signup)', async () => {
    read.mockResolvedValue(me('pending'))
    await expect(generateMetadata()).rejects.toThrow('NEXT_REDIRECT /pending')
    read.mockResolvedValue(me(null))
    await expect(generateMetadata()).rejects.toThrow('NEXT_REDIRECT /signup')
  })

  it('AC-008.1: 요청마다 그린다(로그인 세션으로만 그릴 수 있다 — 빌드 때 미리 그리지 않는다)', async () => {
    const layout = await import('./layout')
    expect((layout as { dynamic?: unknown }).dynamic).toBe('force-dynamic')
  })
})

// desk-feedback REQ-6305: 데스크(내 병원 줄 없음 + 데스크 줄)는 그 병원 이름으로 데스크 앱 틀(AppShell desk)을 그린다.
// 세 탭·칩·막힌 화면·첫 화면 바꾸기는 AppShell 안 DeskGate가 한다(shell.test.tsx·DeskGate.test.tsx). 여기서는 레이아웃이 넘기는 값과 이어짐만 본다
describe('(app) 레이아웃 — 데스크 (desk-feedback AC-6305.3)', () => {
  const DESK = { hospitalId: 'h1', hospitalName: '가나 정형외과의원' }
  const deskMe = (isAdmin = false): Me => ({ email: 'desk@example.com', hospital: null, isAdmin, desk: DESK })
  const shellProps = () => {
    expect(shell).toHaveBeenCalled()
    return shell.mock.calls[shell.mock.calls.length - 1]![0]
  }

  it('AC-6305.3: 데스크면 AppShell에 그 병원 이름·로그인 메일·desk 참·관리자 거짓을 넘기고, 보내지 않는다(guard는 /dashboard로 한 번)', async () => {
    read.mockResolvedValue(deskMe())
    pathname.mockReturnValue('/sunap')
    render(await AppLayout({ children: page }))
    expect(redirect).not.toHaveBeenCalled()
    expect(guard).toHaveBeenCalledExactlyOnceWith('/dashboard')
    expect(shellProps()).toMatchObject({ hospitalName: '가나 정형외과의원', email: 'desk@example.com', isAdmin: false, desk: true })
    // 의사랑 자료 불러오기는 원장만이다: 데스크에는 의원 번호를 주지 않는다(uis-helper AC-18112.1)
    expect(shellProps()).toMatchObject({ hospitalId: null })
  })

  it('AC-6305.3: admins에 있는 데스크여도 관리자 거짓을 넘긴다', async () => {
    read.mockResolvedValue(deskMe(true))
    pathname.mockReturnValue('/sunap')
    render(await AppLayout({ children: page }))
    expect(shellProps()).toMatchObject({ isAdmin: false, desk: true })
  })

  it('AC-6305.3·AC-8108.3: 데스크 앱 틀 — 띠에 그 병원 이름·데스크 칩, 탭은 업무일지·수납일지·예약·카톡알림·자료실 다섯, 데스크 탭 주소(/sunap)에서는 본문에 페이지를 그린다', async () => {
    read.mockResolvedValue(deskMe())
    pathname.mockReturnValue('/sunap')
    render(await AppLayout({ children: page }))
    const banner = screen.getByRole('banner')
    expect(within(banner).getByText('가나 정형외과의원')).toBeTruthy()
    const account = within(banner).getByRole('button', { name: /desk@example\.com/ })
    expect(within(account).getByText('데스크')).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: '메뉴' })
    expect(within(nav).getAllByRole('link').map((a) => a.textContent)).toEqual(['업무일지', '수납일지', '예약', '카톡알림', '자료실'])
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('페이지')
  })

  it('AC-6305.3: 데스크가 로그인 뒤 첫 주소(/dashboard)에 오면 레이아웃은 보내지 않고 앱 틀의 DeskGate가 /sunap으로 바꾼다(그동안 본문은 비어 있다)', async () => {
    read.mockResolvedValue(deskMe())
    pathname.mockReturnValue('/dashboard')
    render(await AppLayout({ children: page }))
    expect(redirect).not.toHaveBeenCalled()
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/sunap')
    expect(within(screen.getByRole('main')).queryByText('페이지')).toBeNull()
  })

  it('AC-6305.3: 데스크가 막힌 주소(/stats)에 있으면 본문 대신 막힌 화면이다(앱 틀이 그린다)', async () => {
    read.mockResolvedValue(deskMe())
    pathname.mockReturnValue('/stats')
    render(await AppLayout({ children: page }))
    const main = screen.getByRole('main')
    expect(within(main).getByRole('heading', { level: 1 }).textContent).toBe('데스크 계정은 볼 수 없는 화면이에요')
    expect(within(main).queryByText('페이지')).toBeNull()
  })

  it("AC-6305.3: 데스크의 generateMetadata — 탭 이름 틀은 '%s · {그 병원 이름}'", async () => {
    read.mockResolvedValue(deskMe())
    expect(await generateMetadata()).toEqual({ title: { template: '%s · 가나 정형외과의원', default: '가나 정형외과의원' } })
  })

  it('AC-6305.3: 승인된 원장은 지금과 같다 — 병원 이름·관리자 값 그대로, desk는 참이 아니다', async () => {
    read.mockResolvedValue(me('approved', true))
    render(await AppLayout({ children: page }))
    const props = shellProps()
    expect(props).toMatchObject({ hospitalName: '가나 정형외과의원', email: 'manager@example.com', isAdmin: true })
    expect(props).toMatchObject({ hospitalId: 'h1' }) // uis-helper AC-18112.1
    expect(props.desk).toBeFalsy()
    expect(screen.getByRole('navigation', { name: '메뉴' })).toBeTruthy()
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('AC-6305.3: 승인된 병원 줄이 있으면 데스크 칸이 있어도 원장으로 그린다(병원 줄이 먼저)', async () => {
    guard.mockResolvedValueOnce({ ...me('approved'), desk: { hospitalId: 'h9', hospitalName: '다른 의원' } })
    render(await AppLayout({ children: page }))
    const props = shellProps()
    expect(props.hospitalName).toBe('가나 정형외과의원')
    expect(props.desk).toBeFalsy()
  })

  it('AC-6305.3: 그 밖의 사용자는 지금처럼 그리지 않는다 — 대기·거절 병원 줄이 있으면 데스크 칸이 있어도 던진다', async () => {
    for (const status of ['pending', 'rejected'] as const) {
      guard.mockResolvedValueOnce({ ...me(status), desk: DESK })
      await expect(AppLayout({ children: page }), status).rejects.toThrow()
      guard.mockResolvedValueOnce({ ...me(status), desk: DESK })
      await expect(generateMetadata(), status).rejects.toThrow()
    }
    expect(shell).not.toHaveBeenCalled()
  })
})

// multi-admin REQ-7706 AC-7706.2: 관리자만 보는 탭 — 레이아웃이 관리자가 아닌 원장·데스크를 그릴 때 tab_access를 한 번 읽어
// adminOnlyTabs 결과를 AppShell의 hiddenTabs로 넘긴다. 관리자는 읽지 않고 숨김이 없다. 읽기 실패는 던진다 → 오류 화면(E-PAGE-FAILED).
// generateMetadata는 목록을 읽지 않는다(design.md '앱 틀'·기본값 18~21)
describe('(app) 레이아웃 — 관리자만 보는 탭 (multi-admin AC-7706.2)', () => {
  const DESK = { hospitalId: 'h1', hospitalName: '가나 정형외과의원' }
  const deskMe = (isAdmin = false): Me => ({ email: 'desk@example.com', hospital: null, isAdmin, desk: DESK })
  const shellProps = () => {
    expect(shell).toHaveBeenCalled()
    return shell.mock.calls[shell.mock.calls.length - 1]![0]
  }
  // 통계·직원은 관리자만(참), 주소록은 줄 없음(= 관리자만), 목록 밖 줄은 버린다
  const ROWS: TabAccessRow[] = [
    ...SEED.filter((row) => !['/stats', '/staff', '/contacts'].includes(row.path)),
    { path: '/stats', adminOnly: true },
    { path: '/staff', adminOnly: true },
    { path: '/new-tab', adminOnly: true },
  ]
  const tabsOf = () => within(screen.getByRole('navigation', { name: '메뉴' })).getAllByRole('link').map((a) => a.textContent)

  it('AC-7706.2: 관리자(데스크 아님)면 목록을 읽지 않고 숨김 없이 그린다 — 탭 띠는 지금 그대로', async () => {
    read.mockResolvedValue(me('approved', true))
    readTabs.mockResolvedValue(ROWS)
    render(await AppLayout({ children: page }))
    expect(readTabs).not.toHaveBeenCalled()
    expect(shellProps().hiddenTabs ?? []).toEqual([])
    expect(tabsOf()).toContain('통계')
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('페이지')
  })

  it('AC-7706.2: 관리자가 아닌 원장이면 목록을 한 번 읽어 adminOnlyTabs 결과(MENU 차례)를 hiddenTabs로 넘긴다 — 탭 띠에서 통계가 빠진다', async () => {
    readTabs.mockResolvedValue(ROWS)
    render(await AppLayout({ children: page }))
    expect(readTabs).toHaveBeenCalledTimes(1)
    expect(readTabs).toHaveBeenCalledWith()
    expect(shellProps()).toMatchObject({ isAdmin: false, hiddenTabs: ['/stats', '/staff', '/contacts'] })
    expect(tabsOf()).not.toContain('통계')
    expect(tabsOf()).toContain('대시보드')
    // 대시보드는 숨긴 탭 자리가 아니라 본문을 그대로 그린다
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('페이지')
  })

  it('AC-7706.2·AC-2759.2·AC-10111.2·AC-11409.1·AC-13007.1·AC-13501.1·AC-16901.1: 16줄이 모두 모두에게면 관리자가 아닌 원장도 숨김이 없다(hiddenTabs 빈 목록) — 원장 탭 띠 그대로(묶음 다섯, 맨 끝 공지 자리)', async () => {
    render(await AppLayout({ children: page }))
    expect(readTabs).toHaveBeenCalledTimes(1)
    expect(shellProps().hiddenTabs).toEqual([])
    // schedule AC-10111.2·mediai AC-13007.1·erp-tab AC-11409.1·cashbook AC-13501.1: 예약 다음·공지사항 앞에 일정·MediAi·ERP 마감·수입지출. 카톡알림은 환자 탭 도구 줄에 있다(kakao-alimtalk AC-11301.1)
    expect(tabsOf()).toEqual(['대시보드', '통계', '환자', '예약', '청구', '수납일지', '수입지출', 'ERP 마감', '업무일지', '내 일정', 'MediAi', '공지'])
  })

  it('AC-11301.1: 환자가 관리자만이면 카톡알림도 원장·데스크에게 함께 숨겨지고, 관리자에게는 숨기지 않는다(맨 위 탭이 아니라 환자 탭 안에 있다)', async () => {
    readTabs.mockResolvedValue(SEED_PATHS.map((path) => ({ path, adminOnly: path === '/patients' })))
    render(await AppLayout({ children: page }))
    expect(shellProps().hiddenTabs).toEqual(['/patients', '/kakao'])
    expect(tabsOf()).not.toContain('카톡알림')
    expect(tabsOf()).toContain('예약')
    cleanup()
    read.mockResolvedValue(deskMe())
    pathname.mockReturnValue('/sunap')
    render(await AppLayout({ children: page }))
    expect(tabsOf()).toEqual(['업무일지', '수납일지', '예약', '자료실'])
    cleanup()
    read.mockResolvedValue(me('approved', true))
    render(await AppLayout({ children: page }))
    expect(shellProps().hiddenTabs ?? []).toEqual([])
    expect(tabsOf()).toContain('환자')
    expect(tabsOf()).not.toContain('카톡알림')
  })

  it('AC-11409.4: ERP 마감 줄이 아직 없는 DB면 관리자가 아닌 원장에게는 ERP 마감이 없고(관리자만) /erp는 대시보드로 돌아간다. 관리자에게는 있다', async () => {
    readTabs.mockResolvedValue(SEED.filter((row) => row.path !== '/erp'))
    pathname.mockReturnValue('/erp')
    render(await AppLayout({ children: page }))
    expect(shellProps().hiddenTabs).toEqual(['/erp'])
    expect(tabsOf()).not.toContain('ERP 마감')
    expect(tabsOf()).toContain('예약') // 다른 탭은 그대로다
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
    cleanup()
    router.replace.mockClear()
    read.mockResolvedValue(me('approved', true))
    render(await AppLayout({ children: page }))
    expect(tabsOf()).toContain('ERP 마감')
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('AC-13007.2: MediAi 줄이 아직 없는 DB면 관리자가 아닌 원장에게는 MediAi가 없고(관리자만) /mediai는 대시보드로 돌아간다. 관리자에게는 있다', async () => {
    readTabs.mockResolvedValue(SEED.filter((row) => row.path !== '/mediai'))
    pathname.mockReturnValue('/mediai')
    render(await AppLayout({ children: page }))
    expect(shellProps().hiddenTabs).toEqual(['/mediai'])
    expect(tabsOf()).not.toContain('MediAi')
    expect(tabsOf()).toContain('ERP 마감') // 다른 탭은 그대로다
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
    cleanup()
    router.replace.mockClear()
    read.mockResolvedValue(me('approved', true))
    render(await AppLayout({ children: page }))
    expect(tabsOf()).toContain('MediAi')
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('AC-13501.2: 수입지출 줄이 아직 없는 DB면 관리자가 아닌 원장에게는 수입지출이 없고(관리자만) /cashbook은 대시보드로 돌아간다. 관리자에게는 있다', async () => {
    readTabs.mockResolvedValue(SEED.filter((row) => row.path !== '/cashbook'))
    pathname.mockReturnValue('/cashbook')
    render(await AppLayout({ children: page }))
    expect(shellProps().hiddenTabs).toEqual(['/cashbook'])
    expect(tabsOf()).not.toContain('수입지출')
    expect(tabsOf()).toContain('ERP 마감') // 다른 탭은 그대로다
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/dashboard')
    cleanup()
    router.replace.mockClear()
    read.mockResolvedValue(me('approved', true))
    render(await AppLayout({ children: page }))
    expect(tabsOf()).toContain('수입지출')
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('AC-2759.1·AC-2759.2·AC-10111.2·AC-16902.1: 탭 목록에 줄이 하나도 없어(16개 모두 관리자만) 관리자가 아닌 원장의 탭이 다 숨어도 공지사항은 탭 띠 끝 공지 자리(/announce)에 남고 /announce 본문을 그린다(숨김 판정 밖)', async () => {
    readTabs.mockResolvedValue([])
    pathname.mockReturnValue('/announce')
    render(await AppLayout({ children: page }))
    expect(shellProps().hiddenTabs).toEqual(SEED_PATHS)
    // schedule AC-10111.2: 내 일정도 숨김 판정 밖이라 공지 앞에 남는다(MediAi·ERP 마감·수입지출은 빠진다, mediai AC-13007.2·erp-tab AC-11409.4)
    expect(tabsOf()).toEqual(['대시보드', '내 일정', '공지'])
    const nav = screen.getByRole('navigation', { name: '메뉴' })
    expect(within(nav).getByRole('link', { name: '공지' }).getAttribute('href')).toBe('/announce')
    expect(within(nav).getByRole('link', { name: '공지' }).getAttribute('aria-current')).toBe('page')
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('페이지')
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('AC-7706.2: 그리기마다 한 번 읽는다(두 번 그리면 두 번)', async () => {
    readTabs.mockResolvedValue(ROWS)
    render(await AppLayout({ children: page }))
    cleanup()
    render(await AppLayout({ children: page }))
    expect(readTabs).toHaveBeenCalledTimes(2)
  })

  it('AC-7706.2·AC-8108.3: 데스크면(admins에 있는 데스크도 관리자 거짓) 목록을 한 번 읽어 hiddenTabs로 넘긴다 — 수납일지를 숨기면 탭 띠에서 빠지고(자료실은 남음) /dashboard는 업무일지로 간다', async () => {
    for (const isAdmin of [false, true]) {
      read.mockResolvedValue(deskMe(isAdmin))
      readTabs.mockReset()
      readTabs.mockResolvedValue([...SEED.filter((row) => row.path !== '/sunap'), { path: '/sunap', adminOnly: true }])
      router.replace.mockClear()
      pathname.mockReturnValue('/dashboard')
      render(await AppLayout({ children: page }))
      expect(readTabs, String(isAdmin)).toHaveBeenCalledTimes(1)
      expect(shellProps(), String(isAdmin)).toMatchObject({ desk: true, isAdmin: false, hiddenTabs: ['/sunap'] })
      expect(tabsOf(), String(isAdmin)).toEqual(['업무일지', '예약', '카톡알림', '자료실'])
      expect(router.replace, String(isAdmin)).toHaveBeenCalledExactlyOnceWith('/worklog')
      cleanup()
    }
  })

  it('AC-7706.2: 목록 읽기가 실패하면 숨김 없이 그리지 않고 그대로 던진다 → 오류 화면(E-PAGE-FAILED). 돌려보내지 않는다', async () => {
    readTabs.mockRejectedValue(new TabAccessReadError('관리자만 보는 탭 목록을 읽지 못했어요'))
    await expect(AppLayout({ children: page })).rejects.toBeInstanceOf(TabAccessReadError)
    expect(shell).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
    read.mockResolvedValue(deskMe())
    await expect(AppLayout({ children: page })).rejects.toBeInstanceOf(TabAccessReadError)
    expect(shell).not.toHaveBeenCalled()
  })

  it('AC-7706.2: generateMetadata는 목록을 읽지 않는다(관리자가 아닌 원장·데스크 모두)', async () => {
    await generateMetadata()
    read.mockResolvedValue(deskMe())
    await generateMetadata()
    expect(readTabs).not.toHaveBeenCalled()
  })

  it('AC-7706.2: 레이아웃 소스는 tabAccess.server의 readTabAccessRows와 menu의 adminOnlyTabs를 쓴다(목록을 직접 읽지 않는다)', () => {
    const source = readFileSync(join(process.cwd(), 'src/app/(app)/layout.tsx'), 'utf8')
    expect(source).toMatch(/import \{[^}]*\breadTabAccessRows\b[^}]*\} from '@\/lib\/auth\/tabAccess\.server'/)
    expect(source).toMatch(/\badminOnlyTabs\(/)
    expect(source).not.toMatch(/tab_access|supabase/)
  })
})

// admin-view REQ-8006 AC-8006.1·AC-8006.2·AC-8006.5: 관리자(데스크 아님, 승인)를 그릴 때만 보는 의원(readAdminView — 보기 쿠키가 있을 때만 DB)을
// currentView로 한 번 읽어 AppShell viewing으로 넘긴다. 그리기와 탭 이름(generateMetadata)이 같은 요청에서 한 번(React cache — 시험에서는 그냥 부르기라
// 그리기 한 번·탭 이름 한 번씩 센다). 관리자 아님·데스크·승인 전은 읽지 않는다. 읽기 실패는 던진다 → 오류 화면(E-PAGE-FAILED)
describe('(app) 레이아웃 — 다른 의원 보기 (admin-view AC-8006.1)', () => {
  const VIEW = { hospitalId: '22222222-2222-4222-8222-222222222222', name: '다라 정형외과의원' }
  const DESK = { hospitalId: 'h1', hospitalName: '가나 정형외과의원' }
  const deskMe = (isAdmin = false): Me => ({ email: 'desk@example.com', hospital: null, isAdmin, desk: DESK })
  const shellProps = () => {
    expect(shell).toHaveBeenCalled()
    return shell.mock.calls[shell.mock.calls.length - 1]![0]
  }
  let cookieWrites: string[] = []

  beforeEach(() => {
    cookieWrites = []
    Object.defineProperty(document, 'cookie', {
      configurable: true,
      get: () => 'ssk_view=33333333-3333-4333-8333-333333333333',
      set: (text: string) => void cookieWrites.push(text),
    })
  })
  afterEach(() => {
    delete (document as unknown as Record<string, unknown>).cookie
  })

  it('AC-8006.1: 관리자(승인)면 그리기마다 readAdminView()를 currentView로 한 번 읽어 AppShell viewing으로 넘긴다 — 병원 이름은 내 의원 그대로, 머리 이름은 보는 의원', async () => {
    read.mockResolvedValue(me('approved', true))
    readView.mockResolvedValue(VIEW)
    render(await AppLayout({ children: page }))
    expect(readView).toHaveBeenCalledTimes(1)
    expect(readView).toHaveBeenCalledWith()
    expect(currentViewMock).toHaveBeenCalledTimes(1)
    expect(shellProps()).toMatchObject({ hospitalName: '가나 정형외과의원', email: 'manager@example.com', isAdmin: true, viewing: VIEW })
    const banner = screen.getByRole('banner')
    expect(within(banner).getByText('다라 정형외과의원')).toBeTruthy()
    expect(document.querySelector('[data-view-band]')!.textContent).toContain('다라 정형외과의원 보는 중 · 읽기만')
    expect(within(screen.getByRole('main')).getByRole('heading', { level: 1 }).textContent).toBe('페이지')
  })

  it("AC-8006.1·AC-8006.2: 보는 중 탭 이름(generateMetadata)은 보는 의원 이름이다 — '%s · {보는 의원}'", async () => {
    read.mockResolvedValue(me('approved', true))
    readView.mockResolvedValue(VIEW)
    expect(await generateMetadata()).toEqual({ title: { template: '%s · 다라 정형외과의원', default: '다라 정형외과의원' } })
    expect(readView).toHaveBeenCalledTimes(1)
  })

  it('AC-8006.1: 그리기와 탭 이름은 같은 읽기 currentView를 쓴다(그리기 한 번·탭 이름 한 번 — 요청 안에서는 React cache가 하나로 묶는다)', async () => {
    read.mockResolvedValue(me('approved', true))
    readView.mockResolvedValue(VIEW)
    await generateMetadata()
    render(await AppLayout({ children: page }))
    expect(currentViewMock).toHaveBeenCalledTimes(2)
    expect(readView).toHaveBeenCalledTimes(2)
  })

  it('AC-8006.1: 관리자인데 보는 의원이 없으면(null) viewing이 없고 이름·탭 이름은 내 의원이다', async () => {
    read.mockResolvedValue(me('approved', true))
    render(await AppLayout({ children: page }))
    expect(readView).toHaveBeenCalledTimes(1)
    expect(shellProps().viewing ?? null).toBeNull()
    expect(within(screen.getByRole('banner')).getByText('가나 정형외과의원')).toBeTruthy()
    expect(document.querySelector('[data-view-band]')).toBeNull()
    expect(await generateMetadata()).toEqual({ title: { template: '%s · 가나 정형외과의원', default: '가나 정형외과의원' } })
  })

  it('AC-8006.1: 관리자가 아닌 원장은 읽지 않고 viewing이 없다(그리기·탭 이름 모두)', async () => {
    readView.mockResolvedValue(VIEW)
    render(await AppLayout({ children: page }))
    await generateMetadata()
    expect(readView).not.toHaveBeenCalled()
    expect(currentViewMock).not.toHaveBeenCalled()
    expect(shellProps().viewing ?? null).toBeNull()
    expect(within(screen.getByRole('banner')).getByText('가나 정형외과의원')).toBeTruthy()
  })

  it('AC-8006.1: 데스크면(admins에 있는 데스크도) 읽지 않고 viewing이 없다', async () => {
    readView.mockResolvedValue(VIEW)
    for (const isAdmin of [false, true]) {
      read.mockResolvedValue(deskMe(isAdmin))
      pathname.mockReturnValue('/sunap')
      render(await AppLayout({ children: page }))
      await generateMetadata()
      expect(shellProps().viewing ?? null, String(isAdmin)).toBeNull()
      cleanup()
    }
    expect(readView).not.toHaveBeenCalled()
  })

  it('AC-8006.1: currentView는 관리자·승인된 병원 줄일 때만 readAdminView를 부른다(데스크·관리자 아님·승인 전은 null, DB 안 부름)', async () => {
    readView.mockResolvedValue(VIEW)
    for (const who of [me('approved'), me('pending', true), me('rejected', true), deskMe(true), deskMe()]) {
      guard.mockResolvedValueOnce(who)
      expect(await currentView()).toBeNull()
    }
    expect(readView).not.toHaveBeenCalled()
    guard.mockResolvedValueOnce(me('approved', true))
    expect(await currentView()).toEqual(VIEW)
    expect(readView).toHaveBeenCalledTimes(1)
  })

  it('AC-8006.1: 보는 의원 읽기가 실패하면 그리지 않고 그대로 던진다 → 오류 화면(E-PAGE-FAILED). 탭 이름도 던진다', async () => {
    read.mockResolvedValue(me('approved', true))
    readView.mockRejectedValue(new AdminViewReadError('보는 의원을 읽지 못했어요'))
    await expect(AppLayout({ children: page })).rejects.toBeInstanceOf(AdminViewReadError)
    await expect(generateMetadata()).rejects.toBeInstanceOf(AdminViewReadError)
    expect(shell).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
  })

  it('AC-8006.5: 새로 고쳐도(다시 그리기) 보던 의원 그대로 — 쿠키가 남아 같은 의원을 다시 읽고, 앱 틀은 쿠키를 지우지 않는다', async () => {
    read.mockResolvedValue(me('approved', true))
    readView.mockResolvedValue(VIEW)
    for (let i = 0; i < 2; i += 1) {
      render(await AppLayout({ children: page }))
      expect(document.querySelector('[data-view-band]')!.textContent, String(i)).toContain('다라 정형외과의원 보는 중')
      cleanup()
    }
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(readView).toHaveBeenCalledTimes(2)
    expect(cookieWrites).toEqual([])
  })

  it('AC-8006.1: currentView는 요청 안에서 한 번 캐시한 읽기이고(React cache) readAdminView를 쓴다. currentMe 줄은 그대로다', () => {
    const source = readFileSync(join(process.cwd(), 'src/app/(app)/currentMe.server.ts'), 'utf8')
    expect(source).toMatch(/^import 'server-only'$/m)
    expect(source).toMatch(/export const currentMe = cache\(\(\) => guardPage\('\/dashboard'\)\)/)
    expect(source).toMatch(/export const currentView = cache\(async \(\)/)
    expect(source).toMatch(/import \{ readAdminView \} from '@\/lib\/auth\/adminView\.server'/)
    const layout = readFileSync(join(process.cwd(), 'src/app/(app)/layout.tsx'), 'utf8')
    expect(layout).toMatch(/import \{[^}]*\bcurrentView\b[^}]*\} from '\.\/currentMe\.server'/)
    expect(layout).not.toMatch(/readAdminView|supabase/)
  })
})
