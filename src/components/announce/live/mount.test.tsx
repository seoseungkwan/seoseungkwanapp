// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from '@/components/shell/AppShell'
import { announceLive } from '@/lib/announce/live'

// 앱 틀에 붙이기 (spec announce REQ-2758 AC-2758.1·AC-2758.4·AC-2758.7, design.md 6절 'AppShell', tasks TASK-5 mount.test.tsx).
// 저장 함수(lib/storage/announce)는 흉내 내지 않고 진짜를 쓴다 — 그 아래 브라우저 Supabase 클라이언트만 가짜다(rpc 이름·인자만 본다).
// 원장·관리자 앱 틀은 AnnounceLive를 그려 안 읽은 공지를 묻고 창을 띄우고, 데스크는 그리지 않으며, 다른 의원 보는 중이면 숫자만 맞춘다.
// rpc가 없는 가짜 클라이언트(auth만 — 앱 틀을 그리는 지금 시험들의 모양)에서도 앱 틀은 던지지 않는다. 글·메일·의원은 지어낸 값이다

vi.setConfig({ testTimeout: 60_000 })

type Call = { name: string; args: unknown }
const { world, pathname, router } = vi.hoisted(() => ({
  // withRpc 거짓 = auth만 있는 클라이언트(rpc 없음)
  world: { withRpc: true, unread: [] as string[], rows: [] as unknown[], calls: [] as Call[] },
  pathname: vi.fn(() => '/dashboard'),
  router: { replace: vi.fn(), push: vi.fn() },
}))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => {
    const auth = { signOut: vi.fn(async () => ({ error: null })) }
    if (!world.withRpc) return { auth }
    return {
      auth,
      rpc: (name: string, args?: unknown) => {
        // 공지 함수만 답한다. 다른 부품(저절로 올리기 등)의 함수는 rpc가 없는 것처럼 던진다
        if (!name.startsWith('announce_')) throw new TypeError('가짜 클라이언트에 없는 함수')
        world.calls.push({ name, args })
        if (name === 'announce_unread') return Promise.resolve({ data: [...world.unread], error: null })
        if (name === 'announce_list') {
          const ids = new Set((args as { p_ids?: string[] } | undefined)?.p_ids ?? [])
          return Promise.resolve({ data: world.rows.filter((r) => ids.has((r as { id: string }).id)), error: null })
        }
        return Promise.resolve({ data: null, error: null })
      },
    }
  },
}))
vi.mock('next/navigation', () => ({ usePathname: pathname, useRouter: () => router, useSearchParams: () => new URLSearchParams() }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: vi.fn(async () => 'failed') }))
vi.mock('@/lib/auth/adminView', () => ({ listViewHospitals: vi.fn(async () => []), startAdminView: vi.fn(), stopAdminView: vi.fn() }))

const HOSPITAL = '바사재활의학과의원'
const EMAIL = 'owner@example.com'
const VIEWING = { hospitalId: '22222222-2222-4222-8222-222222222222', name: '가나정형외과의원' }
const ID = '0b5c6d7e-1111-4a2b-8c3d-000000000006'
// announce_list 한 줄(DB 모양)
const ROW = {
  id: ID,
  title: '오늘 낮 12시 30분 청구 도우미 잠깐 멈춰요',
  body: '오늘 낮 12시 30분부터 10분쯤 청구 도우미 쪽을 손봐요.',
  pinned: false,
  created_at: '2026-12-05T01:39:00Z',
  edited_at: null,
  files: [],
  unread: true,
}

type ShellProps = Partial<Parameters<typeof AppShell>[0]>
const shell = (props: ShellProps = {}) => (
  <AppShell hospitalName={HOSPITAL} email={EMAIL} isAdmin={false} {...props}>
    <p data-testid="page">본문</p>
  </AppShell>
)
const flush = async () => {
  for (let i = 0; i < 5; i += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}
const names = () => world.calls.map((c) => c.name)

beforeEach(() => {
  world.withRpc = true
  world.unread = [ID]
  world.rows = [ROW]
  world.calls = []
  pathname.mockReturnValue('/dashboard')
  router.replace.mockReset()
  announceLive.set(null)
  window.sessionStorage.clear()
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: vi.fn(), configurable: true, writable: true })
})

afterEach(() => {
  cleanup()
  announceLive.set(null)
  window.sessionStorage.clear()
  delete (Element.prototype as Partial<Element>).scrollIntoView
})

describe('AC-2758.1 앱 틀이 AnnounceLive를 그린다', () => {
  it.each([
    ['원장', false],
    ['관리자', true],
  ])('AC-2758.1: %s 앱 틀은 켤 때 안 읽은 공지를 묻고(announce_unread) 그 글을 가져와(announce_list) 창을 띄운다', async (_who, isAdmin) => {
    render(shell({ isAdmin }))
    await flush()
    expect(names()).toEqual(['announce_unread', 'announce_list'])
    expect(world.calls[1]?.args).toEqual({ p_ids: [ID] })
    const popup = screen.getByRole('dialog', { name: ROW.title })
    expect(popup.hasAttribute('data-announce-popup')).toBe(true)
    expect(within(popup).getByText('1 / 1')).toBeTruthy()
    expect(announceLive.get()).toEqual([ID])
    expect(screen.getByTestId('page').textContent).toBe('본문')
  })

  it('AC-2758.7: 데스크 앱 틀은 AnnounceLive가 없다 — 묻지도 띄우지도 않고 숫자도 모름(null) 그대로', async () => {
    pathname.mockReturnValue('/sunap')
    render(shell({ desk: true }))
    await flush()
    expect(names()).toEqual([])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(announceLive.get()).toBeNull()
  })

  it('AC-2758.7: 다른 의원 보는 중(viewing)이면 AnnounceLive가 viewing 참으로 돈다 — 숫자만 맞추고 글을 가져오지 않으며 창이 없다', async () => {
    render(shell({ isAdmin: true, viewing: VIEWING }))
    await flush()
    expect(names()).toEqual(['announce_unread'])
    expect(announceLive.get()).toEqual([ID])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-2758.7: rpc가 없는 가짜 클라이언트(auth만)에서도 앱 틀은 던지지 않고 본문을 그린다 — 숫자는 모름, 창 없음', async () => {
    world.withRpc = false
    expect(() => render(shell({ isAdmin: true }))).not.toThrow()
    await flush()
    expect(screen.getByTestId('page').textContent).toBe('본문')
    expect(announceLive.get()).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('AC-2758.4: 창은 본문 밖(앱 틀 뿌리)에 떠서 보던 화면 위에 있다', async () => {
    pathname.mockReturnValue('/sunap')
    render(shell())
    await flush()
    const popup = screen.getByRole('dialog', { name: ROW.title })
    expect(screen.getByRole('main').contains(popup)).toBe(false)
    expect(popup.className).toContain('z-50')
  })

  it('AC-2758.1: AppShell 소스는 데스크가 아닐 때만 <AnnounceLive viewing={viewing !== null} />를 한 번, OpenTabsAnswer 다음에 그린다', () => {
    const source = readFileSync(join(process.cwd(), 'src/components/shell/AppShell.tsx'), 'utf8')
    expect(source).toContain("import { AnnounceLive } from '@/components/announce/live/AnnounceLive'")
    expect(source.match(/<AnnounceLive\b/g)).toHaveLength(1)
    expect(source).toContain('<OpenTabsAnswer />\n      {!desk && <AnnounceLive viewing={viewing !== null} />}')
  })
})
