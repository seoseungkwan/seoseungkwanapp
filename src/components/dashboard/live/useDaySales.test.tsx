// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { readViewedHospital } from '@/lib/auth/adminView'
import type { DaySales } from '@/lib/revenue/daySales'
import { listDaySales } from '@/lib/storage/daySales'
import { useDaySales } from './useDaySales'

// 저장된 매출을 언제 읽고 무엇을 남기나 (specs/dash-money AC-18703.2). 저장소는 가짜이고 금액은 지어낸 값이다
vi.mock('@/lib/storage/daySales', () => ({ listDaySales: vi.fn() }))
vi.mock('@/lib/auth/adminView', () => ({ readViewedHospital: vi.fn() }))

type Sales = ReadonlyMap<string, DaySales>
const of = (total: number): Sales => new Map([['2026-12-22', { total, pay: null, non: null }]])
type Read = { resolve(sales: Sales): void; reject(error: Error): void }
const reads: Read[] = []
const FROM = '2026-09-13'
const TO = '2026-12-22'
type Props = { on: boolean; from: string; to: string; again: unknown }
const start = (over: Partial<Props> = {}) => {
  const props = { on: true, from: FROM, to: TO, again: 1 as unknown, ...over }
  const hook = renderHook((p: Props) => useDaySales(p.on, p.from, p.to, p.again), { initialProps: props })
  return { ...hook, change: (next: Partial<Props>) => hook.rerender({ ...props, ...next }) }
}
const settle = (work: () => void) =>
  act(async () => {
    work()
  })

beforeEach(() => {
  reads.length = 0
  vi.mocked(readViewedHospital).mockReset()
  vi.mocked(listDaySales).mockReset().mockImplementation(() => new Promise((resolve, reject) => void reads.push({ resolve, reject })))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('useDaySales', () => {
  it('AC-18703.2: 켜져 있으면 그 기간을 한 번 읽는다. 읽는 중 undefined → 표', async () => {
    const { result } = start()
    expect(listDaySales).toHaveBeenCalledExactlyOnceWith({ from: FROM, to: TO })
    expect(result.current).toBeUndefined()
    await settle(() => reads[0]!.resolve(of(1)))
    expect(result.current).toEqual(of(1))
  })

  it('AC-18703.2: 꺼져 있으면(숫자가 없는 화면 · 통계 탭이 숨겨진 계정) 읽지 않고, 켜지면 읽는다', () => {
    const { change } = start({ on: false })
    expect(listDaySales).not.toHaveBeenCalled()
    change({ on: true })
    expect(listDaySales).toHaveBeenCalledTimes(1)
  })

  it('AC-18703.2: 저장 숫자가 새로 오면(again) 다시 읽고, 그동안과 실패 뒤에는 앞 숫자를 그대로 둔다', async () => {
    const { result, change } = start()
    await settle(() => reads[0]!.resolve(of(1)))
    change({ again: 2 })
    expect(result.current).toEqual(of(1))
    await settle(() => reads[1]!.reject(new Error('끊김')))
    expect(result.current).toEqual(of(1))
    change({ again: 3 })
    await settle(() => reads[2]!.resolve(of(3)))
    expect(result.current).toEqual(of(3))
  })

  it('AC-18703.2: 늦게 온 옛 답은 버린다', async () => {
    const { result, change } = start()
    change({ again: 2 })
    await settle(() => reads[1]!.resolve(of(2)))
    await settle(() => reads[0]!.resolve(of(1)))
    expect(result.current).toEqual(of(2))
  })

  it('AC-18703.2: 처음부터 못 읽거나 10초 안에 안 오면 null이다', async () => {
    const { result } = start()
    await settle(() => reads[0]!.reject(new Error('끊김')))
    expect(result.current).toBeNull()
    vi.useFakeTimers()
    const slow = start({ again: 9 })
    await act(async () => void (await vi.advanceTimersByTimeAsync(9_000)))
    expect(slow.result.current).toBeUndefined()
    await act(async () => void (await vi.advanceTimersByTimeAsync(1_500)))
    expect(slow.result.current).toBeNull()
  })

  it('AC-18703.2: 기간이 바뀌면 앞 기간의 숫자를 보이지 않고 새로 읽는다', async () => {
    const { result, change } = start()
    await settle(() => reads[0]!.resolve(of(1)))
    change({ from: '2025-01-01', to: '2025-04-11' })
    expect(result.current).toBeUndefined()
    expect(listDaySales).toHaveBeenLastCalledWith({ from: '2025-01-01', to: '2025-04-11' })
  })

  it('AC-18703.4: 다른 의원을 보는 중이면 읽은 뒤에도 그 의원을 보는 중일 때만 쓴다. 끝났거나 못 물었으면 앞 숫자 그대로다', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => <ViewingProvider viewing={{ hospitalId: 'seen', name: '가짜의원' }}>{children}</ViewingProvider>
    const { result, rerender } = renderHook(({ again }: { again: number }) => useDaySales(true, FROM, TO, again), { initialProps: { again: 1 }, wrapper })
    expect(readViewedHospital).not.toHaveBeenCalled() // 읽은 뒤에 묻는다
    vi.mocked(readViewedHospital).mockResolvedValue('seen')
    await settle(() => reads[0]!.resolve(of(1)))
    expect(result.current).toEqual(of(1))
    vi.mocked(readViewedHospital).mockResolvedValue(null)
    rerender({ again: 2 })
    await settle(() => reads[1]!.resolve(of(2)))
    expect(result.current).toEqual(of(1))
    vi.mocked(readViewedHospital).mockRejectedValue(new Error('끊김'))
    rerender({ again: 3 })
    await settle(() => reads[2]!.resolve(of(3)))
    expect(result.current).toEqual(of(1))
  })

  it('AC-18703.4: 보는 중이 아니면 보는 의원을 묻지 않는다', async () => {
    const { result } = start()
    await settle(() => reads[0]!.resolve(of(1)))
    expect(result.current).toEqual(of(1))
    expect(readViewedHospital).not.toHaveBeenCalled()
  })
})
