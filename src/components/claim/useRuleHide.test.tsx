// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useRuleHide } from './useRuleHide'

// 안 보는 규칙의 화면 값과 저장 차례(specs/claim-easy REQ-15301). 저장소는 가짜다

const server = vi.hoisted(() => ({ list: [] as string[], fail: false, gate: null as Promise<void> | null }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({}) }))
vi.mock('@/lib/storage/claimRuleHide', () => ({
  readHiddenRules: async () => {
    const now = [...server.list]
    await server.gate
    if (server.fail) throw new Error('x')
    return now
  },
  saveHiddenRules: async (_sb: unknown, change: (now: readonly string[]) => readonly string[]) => {
    if (server.fail) throw new Error('x')
    server.list = [...change(server.list)]
    return server.list
  },
}))
beforeEach(() => Object.assign(server, { list: [], fail: false, gate: null }))

const add = (id: string) => (now: readonly string[]) => [...now, id]

describe('안 보는 규칙', () => {
  it('AC-15301.3: 열면 저장된 목록을 읽고, 이어서 바꾼 것은 차례대로 저장한다', async () => {
    server.list = ['A']
    const { result } = renderHook(() => useRuleHide())
    await waitFor(() => expect(result.current.hidden).toEqual(['A']))
    act(() => {
      result.current.change(add('B'))
      result.current.change(add('C'))
    })
    expect(result.current.hidden).toEqual(['A', 'B', 'C'])
    await waitFor(() => expect(server.list).toEqual(['A', 'B', 'C']))
  })

  it('AC-20705.2: 저장된 목록을 다 읽었거나 못 읽었으면 ready다. 그 앞에는 세지 않는다', async () => {
    let open = () => {}
    server.gate = new Promise((resolve) => (open = resolve))
    const { result } = renderHook(() => useRuleHide())
    expect(result.current.ready).toBe(false)
    open()
    await waitFor(() => expect(result.current.ready).toBe(true))
    Object.assign(server, { gate: null, fail: true })
    const failed = renderHook(() => useRuleHide())
    await waitFor(() => expect(failed.result.current.ready).toBe(true))
  })

  it('AC-15301.2: 다른 창이 그사이 끈 것도 저장 뒤 함께 보인다', async () => {
    const { result } = renderHook(() => useRuleHide())
    await act(async () => {})
    server.list = ['Z']
    act(() => result.current.change(add('A')))
    await waitFor(() => expect(result.current.hidden).toEqual(['Z', 'A']))
  })

  it('AC-15301.3: 다 읽기 전에 끈 것은 늦게 온 답이 지우지 않는다', async () => {
    let open = () => {}
    server.gate = new Promise((resolve) => (open = resolve))
    const { result } = renderHook(() => useRuleHide())
    act(() => result.current.change(add('A')))
    await waitFor(() => expect(server.list).toEqual(['A']))
    await act(async () => open())
    expect(result.current.hidden).toEqual(['A'])
  })

  it('AC-15301.4: 저장하지 못하면 화면에서는 꺼진 채로 알리고, 다음에 저장되면 알림이 사라진다', async () => {
    const { result } = renderHook(() => useRuleHide())
    await act(async () => {})
    server.fail = true
    act(() => result.current.change(add('A')))
    await waitFor(() => expect(result.current.failed).toBe(true))
    expect(result.current.hidden).toEqual(['A'])
    server.fail = false
    act(() => result.current.change(add('B')))
    await waitFor(() => expect(result.current.failed).toBe(false))
    expect(server.list).toEqual(['A', 'B'])
    expect(result.current.hidden).toEqual(['A', 'B'])
  })
})
