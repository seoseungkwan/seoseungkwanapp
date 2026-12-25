// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BADGE_CLASS } from '@/components/shell/NoticeBadge'
import { TabBar } from '@/components/shell/TabBar'
import { ClaimFixBadge } from './ClaimFixBadge'
import { slotOf, writeDay } from './memo'

// 청구 탭의 숫자(specs/claim-morning AC-20705.1 · .2). 이 브라우저의 기록만 읽는다

const auth = vi.hoisted(() => ({ user: 'user-1' as string | null }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ auth: { getSession: async () => ({ data: { session: auth.user ? { user: { id: auth.user } } : null }, error: null }) } }) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }), usePathname: () => '/dashboard' }))
vi.mock('@/lib/storage/notices', () => ({ NOTICES_CHANGED: 'notices:changed', unreadCount: async () => 'failed' }))

const today = '2026-12-25'
const DONE = { done: true, from: '2026-12-24', to: '2026-12-24' } as const
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)))
async function badge() {
  const { container } = render(<ClaimFixBadge />)
  await settle()
  return { text: () => container.querySelector('[aria-hidden]')?.textContent ?? null, said: () => container.querySelector('.sr-only')?.textContent ?? null, container }
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-25T09:00:00+09:00') })
  localStorage.clear()
  auth.user = 'user-1'
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('청구 탭 옆 고칠 환자 수', () => {
  it('AC-20705.1: 끝난 점검의 수를 공지 탭 숫자와 같은 모양으로 보이고, 화면 읽기에는 뜻을 붙인다', async () => {
    writeDay('user-1', today, { ...DONE, fix: 5 })
    const { text, said, container } = await badge()
    expect(text()).toBe('5')
    expect(said()).toBe('고칠 환자 5명')
    expect(container.querySelector('[aria-hidden]')?.className).toBe(BADGE_CLASS)
  })

  it('AC-20705.1: 100명부터 99+이고 화면 읽기는 진짜 수다. 0명 · 아직 안 끝남 · 다른 사람 기록 · 로그인을 모르면 없다', async () => {
    writeDay('user-1', today, { ...DONE, fix: 130 })
    const many = await badge()
    expect(many.text()).toBe('99+')
    expect(many.said()).toBe('고칠 환자 130명')
    for (const patch of [{ ...DONE, fix: 0 }, { done: undefined, fix: 3 }]) {
      cleanup()
      writeDay('user-1', today, patch)
      expect((await badge()).container.innerHTML).toBe('')
    }
    writeDay('user-1', today, { ...DONE, fix: 5 })
    for (const user of ['user-2', null]) {
      cleanup()
      auth.user = user
      expect((await badge()).container.innerHTML).toBe('')
    }
  })

  it('AC-20705.2: 기록이 바뀌면(이 창 · 다른 창) 바로 바뀌고, 날이 바뀌면 1분 안에 없어진다', async () => {
    writeDay('user-1', today, { ...DONE, fix: 5 })
    const { text, container } = await badge()
    act(() => writeDay('user-1', today, { fix: 4 }))
    expect(text()).toBe('4')
    localStorage.setItem(slotOf('user-1'), JSON.stringify({ day: today, ...DONE, fix: 3 }))
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: slotOf('user-1') })))
    expect(text()).toBe('3')
    vi.setSystemTime(new Date('2026-12-26T00:00:10+09:00'))
    await act(async () => void (await vi.advanceTimersByTimeAsync(60_000)))
    expect(container.innerHTML).toBe('')
  })

  it('AC-20705.1: 탭 줄의 청구 옆에 붙는다', async () => {
    writeDay('user-1', today, { ...DONE, fix: 7 })
    const { getAllByRole } = render(<TabBar desk={false} isAdmin={false} hidden={[]} />)
    await settle()
    const claim = getAllByRole('link').find((link) => link.getAttribute('href') === '/claim')!
    expect(claim.textContent).toBe('청구7고칠 환자 7명')
  })
})
