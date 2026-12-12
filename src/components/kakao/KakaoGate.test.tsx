// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MenuPath } from '@/components/shell/menu'
import { HiddenTabsProvider, RoleProvider } from '@/components/shell/role'
import { KakaoGate } from './KakaoGate'
import type { KakaoTab } from './KakaoScreen'

// 옛 주소 /kakao의 갈림길(spec kakao-alimtalk AC-11301.1 · AC-11301.2, TASK-24). 카톡알림 화면은 흉내 낸다 —
// 원장은 환자 탭의 같은 안 탭으로 바뀌고, 환자 탭이 없는 계정(데스크 · 환자 탭이 숨겨진 원장)은 그대로 그린다
const { router, KakaoScreen } = vi.hoisted(() => ({
  router: { replace: vi.fn() },
  KakaoScreen: vi.fn<(props: Record<string, unknown>) => React.ReactNode>(() => <p>카톡알림 화면</p>),
}))
vi.mock('next/navigation', () => ({ useRouter: () => router }))
vi.mock('./KakaoScreen', () => ({ KakaoScreen }))

const at = (tab: KakaoTab, { logToday = false, desk = false, hidden = [] }: { logToday?: boolean; desk?: boolean; hidden?: MenuPath[] } = {}) => (
  <HiddenTabsProvider hidden={hidden}>
    <RoleProvider desk={desk}>
      <KakaoGate tab={tab} logToday={logToday} />
    </RoleProvider>
  </HiddenTabsProvider>
)

beforeEach(() => {
  router.replace.mockReset()
  KakaoScreen.mockClear()
})
afterEach(cleanup)

describe('KakaoGate', () => {
  it.each<[KakaoTab, boolean, string]>([
    ['wait', false, '/patients?tool=kakao&s=wait'],
    ['log', false, '/patients?tool=kakao&s=log'],
    ['log', true, '/patients?tool=kakao&s=log&p=today'],
    ['tmpl', false, '/patients?tool=kakao&s=tmpl'],
    ['set', false, '/patients?tool=kakao&s=set'],
  ])('AC-11301.2: 원장이 옛 주소의 안 탭 %s(오늘 %s)으로 오면 %s로 바꾼다(replace 한 번). 그동안 아무것도 그리지 않는다(화면 · 자료 읽기 없음)', (tab, logToday, href) => {
    const { container, rerender } = render(at(tab, { logToday }))
    rerender(at(tab, { logToday }))
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(href)
    expect(container.innerHTML).toBe('')
    expect(KakaoScreen).not.toHaveBeenCalled()
  })

  it.each<[string, Parameters<typeof at>[1]]>([
    ['데스크', { desk: true }],
    ['환자 탭이 숨겨진 원장', { hidden: ['/stats', '/patients'] }],
    ['환자 탭이 숨겨진 데스크', { desk: true, hidden: ['/patients'] }],
  ])('AC-11301.1: %s는 /kakao에서 카톡알림 화면을 그대로 열고 주소를 바꾸지 않는다', (_who, options) => {
    render(at('log', { ...options, logToday: true }))
    expect(KakaoScreen.mock.calls.at(-1)![0]).toEqual({ tab: 'log', logToday: true })
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('AC-11301.1: 다른 탭만 숨겨진 원장은 환자 탭으로 간다', () => {
    render(at('wait', { hidden: ['/stats'] }))
    expect(router.replace).toHaveBeenCalledExactlyOnceWith('/patients?tool=kakao&s=wait')
  })
})
