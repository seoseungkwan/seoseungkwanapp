// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { contactShare, type ContactShare } from './lane'
import { useContactShare } from './useContactShare'

// 환자 탭에서 언제 맞추나(specs/account-share AC-20901.7 · AC-20902.3)
vi.mock('./lane', () => ({ contactShare: vi.fn(), contactShareDeps: vi.fn(() => ({})) }))

const stop = vi.fn()
const share = { listen: vi.fn(() => stop), open: vi.fn(), poll: vi.fn(), subscribe: vi.fn(() => () => {}), failed: vi.fn(() => false) } satisfies ContactShare
const worker = {} as never
const bridge = { call: vi.fn(), stream: vi.fn() } as never
const hook = (on: boolean, ready: boolean) => renderHook((props: { on: boolean; ready: boolean }) => useContactShare({ worker, bridge, ...props }), { initialProps: { on, ready } })
let visible: DocumentVisibilityState = 'visible'

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  visible = 'visible'
  vi.mocked(contactShare).mockReturnValue(share)
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('AC-20901.7: 명단이 보인 뒤에 한 번, 그 뒤 탭이 보이는 동안 20초마다 · 돌아올 때 맞춘다. 다시 불러오는 동안은 쉰다', () => {
  const view = hook(true, false)
  expect(share.listen).toHaveBeenCalledTimes(1) // 켜기는 처음부터: 명단이 오기 전 누른 것도 적는다
  act(() => void vi.advanceTimersByTime(60_000))
  expect(share.open).not.toHaveBeenCalled()
  view.rerender({ on: true, ready: true })
  expect(share.open).toHaveBeenCalledTimes(1)
  act(() => void vi.advanceTimersByTime(20_000))
  expect(share.poll).toHaveBeenCalledTimes(1)
  visible = 'hidden'
  act(() => void vi.advanceTimersByTime(40_000))
  expect(share.poll).toHaveBeenCalledTimes(1)
  visible = 'visible'
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  expect(share.poll).toHaveBeenCalledTimes(2)
  view.rerender({ on: true, ready: false })
  act(() => void vi.advanceTimersByTime(60_000))
  expect(share.poll).toHaveBeenCalledTimes(2)
  view.rerender({ on: true, ready: true })
  expect(share.open).toHaveBeenCalledTimes(2)
  expect(stop).not.toHaveBeenCalled()
  view.unmount()
  expect(stop).toHaveBeenCalledTimes(1)
})

it('AC-20902.3: 켜지 않으면(체험판 · 관리자 보기 중) 아무것도 하지 않는다', () => {
  const view = hook(false, true)
  act(() => void vi.advanceTimersByTime(60_000))
  expect(contactShare).not.toHaveBeenCalled()
  expect(view.result.current).toBe(false)
})
