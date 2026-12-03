// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readInjGroupChoice, saveInjGroupChoice } from '@/lib/storage/injGroup'
import { useInjGroupPick } from './useInjGroupPick'

// 저장본 카드의 처음 묶음 읽기 훅 (treat-week AC-1908.1, design.md §7 '공유 약속'). 저장소는 가짜다. 묶음 id·의원 id는 모두 지어낸 값이다.
// 답은 잡아 두었다(deferred) 푼다. '언제 읽고 무엇을 넘기는가'만 본다(고르기 저장 함수는 없다 — 카드 고르기는 보기만 바꾼다)

vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice: vi.fn(), saveInjGroupChoice: vi.fn() }))

const SCOPE = '00000000-0000-4000-8000-0000000000d2'
const OTHER_SCOPE = '00000000-0000-4000-8000-0000000000d3'
const CHOSEN = '11111111-1111-4111-8111-111111111111'
const NEXT = '22222222-2222-4222-8222-222222222222'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

type Props = { enabled: boolean; scope: string }
type Answer = ReturnType<typeof useInjGroupPick>
const draw = (props: Partial<Props> = {}) =>
  renderHook((p: Props) => useInjGroupPick(p.enabled, p.scope), { initialProps: { enabled: true, scope: SCOPE, ...props } })
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done))))
const chosenOf = (value: Answer): string | null => {
  if (value === 'off' || value === 'reading') throw new Error(`읽은 답이 아님: ${value}`)
  return value.chosen
}

beforeEach(() => {
  vi.mocked(readInjGroupChoice).mockReset()
  vi.mocked(saveInjGroupChoice).mockReset()
  vi.mocked(readInjGroupChoice).mockResolvedValue(CHOSEN)
})

afterEach(() => {
  cleanup()
})

describe('useInjGroupPick (treat-week AC-1908.1)', () => {
  it("AC-1908.1: 꺼져 있으면 읽지 않고 'off'다", async () => {
    const view = draw({ enabled: false })
    await settle()
    expect(readInjGroupChoice).not.toHaveBeenCalled()
    expect(view.result.current).toBe('off')
  })

  it("AC-1908.1: 켜지면 고른 묶음을 인자 없이 한 번 읽고, 읽는 동안 'reading', 다 읽으면 { chosen }만 넘긴다(고르기 함수 없음 · 저장하지 않음)", async () => {
    const answer = deferred<string | null>()
    vi.mocked(readInjGroupChoice).mockReturnValue(answer.promise)
    const view = draw()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    expect(readInjGroupChoice).toHaveBeenCalledWith()
    expect(view.result.current).toBe('reading')
    await act(async () => answer.resolve(CHOSEN))
    expect(view.result.current).toEqual({ chosen: CHOSEN })
    expect(Object.keys(view.result.current as object)).toEqual(['chosen'])
    await settle()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    expect(saveInjGroupChoice).not.toHaveBeenCalled()
  })

  it('AC-1908.1: scope가 빈 글(그 병원 화면)이어도 켜지면 한 번 읽는다', async () => {
    const view = draw({ scope: '' })
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(view.result.current).toEqual({ chosen: CHOSEN }))
  })

  it('AC-1908.1: 고른 묶음이 없으면(null) { chosen: null }이다', async () => {
    vi.mocked(readInjGroupChoice).mockResolvedValue(null)
    const view = draw()
    await waitFor(() => expect(view.result.current).toEqual({ chosen: null }))
  })

  it("AC-1908.1: 읽기에 실패하면 { chosen: null }로 넘긴다(던지지 않고 'reading'에 머물지 않음)", async () => {
    vi.mocked(readInjGroupChoice).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-READ-FAILED' }))
    const view = draw()
    await waitFor(() => expect(view.result.current).toEqual({ chosen: null }))
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
  })

  it('AC-1908.1: 켜진 채 같은 값으로 다시 그려도 다시 읽지 않고 같은 객체다(카드 입력 memo가 바뀌지 않게)', async () => {
    const view = draw()
    await waitFor(() => expect(view.result.current).toEqual({ chosen: CHOSEN }))
    const first = view.result.current
    view.rerender({ enabled: true, scope: SCOPE })
    view.rerender({ enabled: true, scope: SCOPE })
    await settle()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    expect(view.result.current).toBe(first)
  })

  it("AC-1908.1: 꺼지면 'off'이고, 다시 켜지면 한 번 더 읽어 새 답이 올 때까지 'reading'이다", async () => {
    const view = draw()
    await waitFor(() => expect(chosenOf(view.result.current)).toBe(CHOSEN))
    view.rerender({ enabled: false, scope: SCOPE })
    expect(view.result.current).toBe('off')
    await settle()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    const again = deferred<string | null>()
    vi.mocked(readInjGroupChoice).mockReturnValueOnce(again.promise)
    view.rerender({ enabled: true, scope: SCOPE })
    expect(readInjGroupChoice).toHaveBeenCalledTimes(2)
    expect(view.result.current).toBe('reading')
    await act(async () => again.resolve(NEXT))
    expect(chosenOf(view.result.current)).toBe(NEXT)
  })

  it("AC-1908.1: scope가 바뀌면 다시 읽어 새 답이 올 때까지 'reading'이고, 늦게 온 앞 scope 답은 쓰지 않는다", async () => {
    const first = deferred<string | null>()
    const second = deferred<string | null>()
    vi.mocked(readInjGroupChoice).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const view = draw()
    view.rerender({ enabled: true, scope: OTHER_SCOPE })
    expect(readInjGroupChoice).toHaveBeenCalledTimes(2)
    expect(view.result.current).toBe('reading')
    await act(async () => second.resolve(NEXT))
    expect(chosenOf(view.result.current)).toBe(NEXT)
    await act(async () => first.resolve(CHOSEN))
    expect(chosenOf(view.result.current)).toBe(NEXT)
  })

  it("AC-1908.1: 다 읽은 뒤 scope가 바뀌어도 다시 읽고, 그동안 앞 답 대신 'reading'이다", async () => {
    const view = draw()
    await waitFor(() => expect(chosenOf(view.result.current)).toBe(CHOSEN))
    const next = deferred<string | null>()
    vi.mocked(readInjGroupChoice).mockReturnValueOnce(next.promise)
    view.rerender({ enabled: true, scope: OTHER_SCOPE })
    expect(readInjGroupChoice).toHaveBeenCalledTimes(2)
    expect(view.result.current).toBe('reading')
    await act(async () => next.resolve(null))
    expect(view.result.current).toEqual({ chosen: null })
  })

  it("AC-1908.1: 꺼진 뒤 온 답은 쓰지 않는다(꺼진 동안 'off')", async () => {
    const answer = deferred<string | null>()
    vi.mocked(readInjGroupChoice).mockReturnValueOnce(answer.promise)
    const view = draw()
    view.rerender({ enabled: false, scope: SCOPE })
    await act(async () => answer.resolve(CHOSEN))
    expect(view.result.current).toBe('off')
  })

  it('AC-1908.1: 꺼진 동안 scope만 바뀌면 읽지 않는다', async () => {
    const view = draw({ enabled: false })
    view.rerender({ enabled: false, scope: OTHER_SCOPE })
    await settle()
    expect(readInjGroupChoice).not.toHaveBeenCalled()
    expect(view.result.current).toBe('off')
  })
})
