// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readInjGroupChoice, saveInjGroupChoice } from '@/lib/storage/injGroup'
import type { InjWeekPick } from '@/types/injWeek'
import type { StatsRxGroup } from '@/types/rxGroups'
import { useInjGroupPick } from './useInjGroupPick'

// 관리자 보는 의원 저장 묶음 고르기 훅 (inj-group AC-8304.5, design.md §4). 저장소는 가짜다. 묶음 이름·id는 모두 지어낸 값이다.
// 답은 잡아 두었다(deferred) 푼다. '언제 읽고 무엇을 넘기는가 · choose가 무엇을 부르는가'만 본다(그리기는 InjWeekSection의 일)

vi.mock('@/lib/storage/injGroup', () => ({ readInjGroupChoice: vi.fn(), saveInjGroupChoice: vi.fn() }))

const HOSPITAL = '00000000-0000-4000-8000-0000000000d2'
const OTHER_HOSPITAL = '00000000-0000-4000-8000-0000000000d3'
const CHOSEN = '11111111-1111-4111-8111-111111111111'
const NEXT = '22222222-2222-4222-8222-222222222222'
const GROUPS: readonly StatsRxGroup[] = [
  { id: CHOSEN, name: '가짜 블록', codes: ['B100'], sortOrder: 0 },
  { id: NEXT, name: '가짜 주사', codes: ['J100'], sortOrder: 1 },
]

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

type Props = { enabled: boolean; hospitalId: string | null; groups: readonly StatsRxGroup[] }
const draw = (props: Partial<Props> = {}) =>
  renderHook((p: Props) => useInjGroupPick(p.enabled, p.hospitalId, p.groups), {
    initialProps: { enabled: true, hospitalId: HOSPITAL, groups: GROUPS, ...props },
  })
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done))))
const picked = (value: InjWeekPick | 'reading' | null): InjWeekPick => {
  if (value === null || value === 'reading') throw new Error(`pick이 아님: ${String(value)}`)
  return value
}

beforeEach(() => {
  vi.mocked(readInjGroupChoice).mockReset()
  vi.mocked(saveInjGroupChoice).mockReset()
  vi.mocked(readInjGroupChoice).mockResolvedValue(CHOSEN)
  vi.mocked(saveInjGroupChoice).mockResolvedValue(undefined)
})

afterEach(() => {
  cleanup()
})

describe('useInjGroupPick (AC-8304.5)', () => {
  it('AC-8304.5: 꺼져 있으면 읽지 않고 null이다', async () => {
    const view = draw({ enabled: false })
    await settle()
    expect(readInjGroupChoice).not.toHaveBeenCalled()
    expect(view.result.current).toBeNull()
  })

  it('AC-8304.5: 보는 의원 id가 없으면(null) 켜져 있어도 읽지 않고 null이다', async () => {
    const view = draw({ hospitalId: null })
    await settle()
    expect(readInjGroupChoice).not.toHaveBeenCalled()
    expect(view.result.current).toBeNull()
  })

  it('AC-8304.5: 켜지면 고른 묶음을 인자 없이 한 번 읽고, 읽는 동안 reading, 다 읽으면 { groups, chosen, choose }다', async () => {
    const answer = deferred<string | null>()
    vi.mocked(readInjGroupChoice).mockReturnValue(answer.promise)
    const view = draw()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    expect(readInjGroupChoice).toHaveBeenCalledWith()
    expect(view.result.current).toBe('reading')
    await act(async () => answer.resolve(CHOSEN))
    expect(view.result.current).toEqual({ groups: GROUPS, chosen: CHOSEN, choose: expect.any(Function) })
    expect(picked(view.result.current).groups).toBe(GROUPS)
    expect(saveInjGroupChoice).not.toHaveBeenCalled()
  })

  it('AC-8304.5: 고른 묶음이 없으면(null) chosen null이다', async () => {
    vi.mocked(readInjGroupChoice).mockResolvedValue(null)
    const view = draw()
    await waitFor(() => expect(view.result.current).toEqual({ groups: GROUPS, chosen: null, choose: expect.any(Function) }))
  })

  it('AC-8304.5: 읽기에 실패하면 chosen null로 넘긴다(던지지 않고 reading에 머물지 않음)', async () => {
    vi.mocked(readInjGroupChoice).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-STATS-READ-FAILED' }))
    const view = draw()
    await waitFor(() => expect(view.result.current).toEqual({ groups: GROUPS, chosen: null, choose: expect.any(Function) }))
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
  })

  it('AC-8304.5: 켜진 채 같은 값으로 다시 그려도 다시 읽지 않고 같은 객체다(카드 입력 memo가 바뀌지 않게)', async () => {
    const view = draw()
    await waitFor(() => expect(view.result.current).not.toBe('reading'))
    const first = view.result.current
    view.rerender({ enabled: true, hospitalId: HOSPITAL, groups: GROUPS })
    view.rerender({ enabled: true, hospitalId: HOSPITAL, groups: GROUPS })
    await settle()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    expect(view.result.current).toBe(first)
  })

  it('AC-8304.5: 묶음 목록이 바뀌면 새 groups를 넘기고 다시 읽지 않는다', async () => {
    const view = draw()
    await waitFor(() => expect(view.result.current).not.toBe('reading'))
    const fewer = GROUPS.slice(0, 1)
    view.rerender({ enabled: true, hospitalId: HOSPITAL, groups: fewer })
    expect(picked(view.result.current).groups).toBe(fewer)
    expect(picked(view.result.current).chosen).toBe(CHOSEN)
    await settle()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
  })

  it('AC-8304.5: 꺼지면 null이고, 다시 켜지면 한 번 더 읽어 새 답이 올 때까지 reading이다', async () => {
    const view = draw()
    await waitFor(() => expect(picked(view.result.current).chosen).toBe(CHOSEN))
    view.rerender({ enabled: false, hospitalId: HOSPITAL, groups: GROUPS })
    expect(view.result.current).toBeNull()
    await settle()
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
    const again = deferred<string | null>()
    vi.mocked(readInjGroupChoice).mockReturnValueOnce(again.promise)
    view.rerender({ enabled: true, hospitalId: HOSPITAL, groups: GROUPS })
    expect(readInjGroupChoice).toHaveBeenCalledTimes(2)
    expect(view.result.current).toBe('reading')
    await act(async () => again.resolve(NEXT))
    expect(picked(view.result.current).chosen).toBe(NEXT)
  })

  it('AC-8304.5: 보는 의원이 바뀌면 다시 읽고, 늦게 온 앞 의원 답은 쓰지 않는다', async () => {
    const first = deferred<string | null>()
    const second = deferred<string | null>()
    vi.mocked(readInjGroupChoice).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const view = draw()
    view.rerender({ enabled: true, hospitalId: OTHER_HOSPITAL, groups: GROUPS })
    expect(readInjGroupChoice).toHaveBeenCalledTimes(2)
    await act(async () => second.resolve(NEXT))
    expect(picked(view.result.current).chosen).toBe(NEXT)
    await act(async () => first.resolve(CHOSEN))
    expect(picked(view.result.current).chosen).toBe(NEXT)
  })

  it('AC-8304.5: 꺼진 뒤 온 답은 쓰지 않는다(꺼진 동안 null)', async () => {
    const answer = deferred<string | null>()
    vi.mocked(readInjGroupChoice).mockReturnValueOnce(answer.promise)
    const view = draw()
    view.rerender({ enabled: false, hospitalId: HOSPITAL, groups: GROUPS })
    await act(async () => answer.resolve(CHOSEN))
    expect(view.result.current).toBeNull()
  })

  it('AC-8304.5: choose(id)는 saveInjGroupChoice(보는 의원 id, id)를 한 번 부르고, 성공이면 참이고 chosen이 그 id가 된다', async () => {
    const view = draw()
    await waitFor(() => expect(picked(view.result.current).chosen).toBe(CHOSEN))
    let answer: boolean | undefined
    await act(async () => {
      answer = await picked(view.result.current).choose(NEXT)
    })
    expect(answer).toBe(true)
    expect(saveInjGroupChoice).toHaveBeenCalledTimes(1)
    expect(saveInjGroupChoice).toHaveBeenCalledWith(HOSPITAL, NEXT)
    expect(picked(view.result.current).chosen).toBe(NEXT)
    expect(readInjGroupChoice).toHaveBeenCalledTimes(1)
  })

  it('AC-8304.5: 저장이 실패하면 choose는 던지지 않고 거짓이며 chosen은 그대로다', async () => {
    vi.mocked(saveInjGroupChoice).mockRejectedValue(Object.assign(new Error('가짜 실패'), { code: 'E-INJ-GROUP-SAVE-FAILED' }))
    const view = draw()
    await waitFor(() => expect(picked(view.result.current).chosen).toBe(CHOSEN))
    let answer: boolean | undefined
    await act(async () => {
      answer = await picked(view.result.current).choose(NEXT)
    })
    expect(answer).toBe(false)
    expect(saveInjGroupChoice).toHaveBeenCalledWith(HOSPITAL, NEXT)
    expect(picked(view.result.current).chosen).toBe(CHOSEN)
  })

  it('AC-8304.5: 저장을 기다리는 동안은 chosen이 바뀌지 않고, 성공한 뒤에 바뀐다', async () => {
    const saving = deferred<void>()
    vi.mocked(saveInjGroupChoice).mockReturnValue(saving.promise)
    const view = draw()
    await waitFor(() => expect(picked(view.result.current).chosen).toBe(CHOSEN))
    let done: Promise<boolean> | undefined
    act(() => {
      done = picked(view.result.current).choose(NEXT)
    })
    expect(picked(view.result.current).chosen).toBe(CHOSEN)
    await act(async () => saving.resolve())
    expect(await done).toBe(true)
    expect(picked(view.result.current).chosen).toBe(NEXT)
  })
})
