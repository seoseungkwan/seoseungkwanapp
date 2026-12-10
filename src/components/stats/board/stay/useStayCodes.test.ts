// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StayCodeStoreError } from '@/lib/storage/stayCodes'
import type { SavedStayCode, StayCodeKind } from '@/types/db'
import { useStayCodes, type StayCodeStore } from './useStayCodes'

// 102 환자가 머문 시간 고른 코드 상태(spec new-stay design.md '화면' — 코드 상태, AC-10905.3 · AC-10905.5).
// 저장소(read · add · remove)를 받아 읽고, 넣기 · 지우기 뒤 늘 다시 읽는다. 저장소는 가짜(코드는 모두 지어낸 값)

afterEach(cleanup)

/** 메모리 저장소: 한 코드는 한쪽에만, 다른 쪽에 있으면 옮김(맨 뒤) */
function memoryStore(start: SavedStayCode[] = []) {
  let rows = [...start]
  const store = {
    read: vi.fn(async () => rows.map((row) => ({ ...row }))),
    add: vi.fn(async (kind: StayCodeKind, code: string) => {
      if (rows.some((row) => row.kind === kind && row.code === code)) return
      rows = [...rows.filter((row) => row.code !== code), { kind, code }]
    }),
    remove: vi.fn(async (code: string) => {
      rows = rows.filter((row) => row.code !== code)
    }),
  } satisfies StayCodeStore
  return store
}

const START: SavedStayCode[] = [
  { kind: 'skip', code: 'PT101' },
  { kind: 'view', code: 'IJ201' },
  { kind: 'skip', code: 'PT102' },
]

describe('AC-10905.3 · AC-10905.5 useStayCodes', () => {
  it('AC-10905.3: 처음에 저장소를 한 번 읽어 볼 코드 · 뺄 코드를 만든 차례로 나눈다(읽는 동안 reading)', async () => {
    const store = memoryStore(START)
    const { result } = renderHook(() => useStayCodes(store))
    expect(result.current.state).toBe('reading')
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(result.current.view).toEqual(['IJ201'])
    expect(result.current.skip).toEqual(['PT101', 'PT102'])
    expect(result.current.error).toBeNull()
    expect(store.read).toHaveBeenCalledTimes(1)
  })

  it('AC-10905.5: 넣기는 저장 뒤 다시 읽어 띠가 바뀌고 true다. 다른 쪽 코드를 넣으면 옮겨진다', async () => {
    const store = memoryStore(START)
    const { result } = renderHook(() => useStayCodes(store))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    let done = false
    await act(async () => {
      done = await result.current.add('view', 'PT101')
    })
    expect(done).toBe(true)
    expect(store.add).toHaveBeenCalledWith('view', 'PT101')
    expect(result.current.view).toEqual(['IJ201', 'PT101'])
    expect(result.current.skip).toEqual(['PT102'])
    expect(store.read).toHaveBeenCalledTimes(2)
  })

  it('AC-10905.5: 지우기는 그 코드를 지운 뒤 다시 읽는다', async () => {
    const store = memoryStore(START)
    const { result } = renderHook(() => useStayCodes(store))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    await act(async () => {
      await result.current.remove('PT102')
    })
    expect(store.remove).toHaveBeenCalledWith('PT102')
    expect(result.current.skip).toEqual(['PT101'])
  })

  it('AC-10905.5: 저장이 실패하면 false · 띠는 그대로 · 오류는 E-STATS-STAY-SAVE-FAILED(번호 없는 실패도 같음)', async () => {
    const store = memoryStore(START)
    store.add.mockRejectedValueOnce(new StayCodeStoreError('E-STATS-STAY-SAVE-FAILED'))
    store.remove.mockRejectedValueOnce(new Error('끊김'))
    const { result } = renderHook(() => useStayCodes(store))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    let done = true
    await act(async () => {
      done = await result.current.add('skip', 'MM042')
    })
    expect(done).toBe(false)
    expect(result.current.state).toBe('ready')
    expect(result.current.skip).toEqual(['PT101', 'PT102'])
    expect(result.current.error).toBe('E-STATS-STAY-SAVE-FAILED')
    await act(async () => {
      done = await result.current.remove('IJ201')
    })
    expect(done).toBe(false)
    expect(result.current.view).toEqual(['IJ201'])
    expect(result.current.error).toBe('E-STATS-STAY-SAVE-FAILED')
    // 다음 일이 되면 오류가 지워진다
    await act(async () => {
      await result.current.add('skip', 'MM042')
    })
    expect(result.current.error).toBeNull()
  })

  it('AC-10905.5: 읽기가 실패하면 failed · 코드 없음 · E-STATS-STAY-READ-FAILED, [다시 읽기](retry)로 다시 읽으면 ready', async () => {
    const store = memoryStore(START)
    store.read.mockRejectedValueOnce(new StayCodeStoreError('E-STATS-STAY-READ-FAILED'))
    const { result } = renderHook(() => useStayCodes(store))
    await waitFor(() => expect(result.current.state).toBe('failed'))
    expect(result.current.error).toBe('E-STATS-STAY-READ-FAILED')
    expect(result.current.view).toEqual([])
    expect(result.current.skip).toEqual([])
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.state).toBe('ready'))
    expect(result.current.error).toBeNull()
    expect(result.current.skip).toEqual(['PT101', 'PT102'])
  })

  it('AC-10905.5: 일하는 동안 누른 넣기 · 지우기는 버린다(false, 저장소를 부르지 않음)', async () => {
    const store = memoryStore(START)
    let finish: () => void = () => undefined
    store.add.mockImplementationOnce(() => new Promise<void>((resolve) => (finish = resolve)))
    const { result } = renderHook(() => useStayCodes(store))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    let first: Promise<boolean> = Promise.resolve(false)
    act(() => {
      first = result.current.add('view', 'MM042')
    })
    await waitFor(() => expect(result.current.busy).toBe(true))
    let second = true
    await act(async () => {
      second = await result.current.remove('PT101')
    })
    expect(second).toBe(false)
    expect(store.remove).not.toHaveBeenCalled()
    await act(async () => {
      finish()
      await first
    })
    expect(result.current.busy).toBe(false)
    expect(store.add).toHaveBeenCalledTimes(1)
  })

  it('AC-10905.5: 다시 읽어 내용이 같으면 볼 · 뺄 목록은 같은 값이다(묻기 손잡이가 괜히 바뀌지 않음)', async () => {
    const store = memoryStore(START)
    const { result } = renderHook(() => useStayCodes(store))
    await waitFor(() => expect(result.current.state).toBe('ready'))
    const { view, skip } = result.current
    act(() => result.current.retry())
    await waitFor(() => expect(store.read).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.busy).toBe(false))
    expect(result.current.view).toBe(view)
    expect(result.current.skip).toBe(skip)
  })
})
