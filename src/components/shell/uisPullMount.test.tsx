// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from './AppShell'

// 의사랑 자료 불러오기를 놓는 자리(spec uis-helper AC-18112.1 · AC-18112.4): 내 의원 원장 화면의 본문만 싼다

vi.mock('next/navigation', () => ({ usePathname: () => '/dashboard', useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { signOut: vi.fn() } }) }))
vi.mock('@/components/uispull/UisPullProvider', () => ({
  UisPullProvider: ({ hospitalId, children }: { hospitalId: string; children: ReactNode }) => <div data-testid="pull" data-hospital={hospitalId}>{children}</div>,
}))
afterEach(cleanup)

const ME = { hospitalId: 'h1', hospitalName: '가나 정형외과의원', email: 'manager@example.com', isAdmin: false }

describe('AC-18112.1 불러오기 자리', () => {
  it('AC-18112.1 · AC-18112.4 원장이면 본문을 싸고 내 의원 번호를 준다', () => {
    render(<AppShell {...ME}>본문 글</AppShell>)
    expect(screen.getByTestId('pull').dataset.hospital).toBe('h1')
    expect(screen.getByTestId('pull').textContent).toContain('본문 글')
  })
  it.each([
    ['의원 번호가 없는 곳(체험판)', { ...ME, hospitalId: undefined }],
    ['데스크', { ...ME, desk: true }],
    ['다른 의원을 보는 중', { ...ME, isAdmin: true, viewing: { hospitalId: 'h2', name: '다라 의원' } }],
  ])('AC-18112.1 %s에는 없다', (_, props) => {
    render(<AppShell {...props}>본문 글</AppShell>)
    expect(screen.queryByTestId('pull')).toBeNull()
  })
})
