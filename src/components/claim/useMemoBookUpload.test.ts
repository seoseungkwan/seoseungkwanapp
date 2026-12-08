// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ComponentProps, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { MemoBookError, saveMemoBook } from '@/lib/storage/memoBook'
import type { MemoBook } from '@/types/memoBook'
import { useMemoBookUpload } from './useMemoBookUpload'

// 지난 메모 받아 올리기(specs/memo-book design.md 3절, AC-10502.2). saveMemoBook만 흉내 내고 장 검사(checkMemoBook)는 진짜로 돈다.
// 실제 DB에 붙지 않는다. 장의 코드 · 글 · 수는 모두 지어낸 것이다

const fake = vi.hoisted(() => ({ client: { fake: 'supabase-client' } }))

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => fake.client }))
vi.mock('@/lib/storage/memoBook', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/storage/memoBook')>()
  return { ...actual, saveMemoBook: vi.fn(() => Promise.resolve()) }
})

const BOOK: MemoBook = {
  v: 1,
  from: '2025-12-01',
  to: '2026-11-30',
  focusFrom: '2026-11-01',
  focusTo: '2026-11-30',
  memoVisits: 7,
  groups: [{ codes: [{ c: 'ZZ101', n: '가짜 시술' }], v: 7, p: 3, memos: [{ t: '가짜 메모 글 {날짜}', v: 5, p: 3 }], once: { k: 1, v: 2 }, extra: 0 }],
  extraGroups: 0,
}

type Listener = (event: Event) => void
/** 가짜 Worker: 듣는 곳을 적어 두고 시험이 메시지를 보낸다 */
function fakeWorker() {
  const listeners: Listener[] = []
  return {
    listeners,
    addEventListener(type: string, fn: Listener) {
      if (type === 'message') listeners.push(fn)
    },
    emit(data: unknown) {
      for (const fn of listeners) fn({ data } as unknown as Event)
    },
  }
}

const viewingAs = (children: ReactNode) => createElement(ViewingProvider, { viewing: { hospitalId: 'hospital-b', name: '가짜의원' } } as ComponentProps<typeof ViewingProvider>, children)
/** 비동기 올리기가 시작할 틈 */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

beforeEach(() => {
  vi.mocked(saveMemoBook).mockClear()
})
afterEach(() => {
  cleanup()
})

describe('AC-10502.2 화면이 memoBook 메시지를 받아 올린다', () => {
  it('AC-10502.2: memoBook 메시지를 받으면 검사를 지난 장을 saveMemoBook으로 올린다', async () => {
    const worker = fakeWorker()
    renderHook(() => useMemoBookUpload(worker))
    act(() => worker.emit({ type: 'memoBook', load: 1, book: BOOK }))
    await waitFor(() => expect(saveMemoBook).toHaveBeenCalledTimes(1))
    const [client, book] = vi.mocked(saveMemoBook).mock.calls[0]
    expect(client).toBe(fake.client)
    expect(book).toEqual(BOOK)
  })

  it('AC-10502.2: memoBook이 아닌 메시지(check · dayCounts · 모양 없는 값)는 올리지 않는다', async () => {
    const worker = fakeWorker()
    renderHook(() => useMemoBookUpload(worker))
    act(() => {
      worker.emit({ type: 'dayCounts', load: 1, rows: [], range: { from: '2026-11-01', to: '2026-11-30' } })
      worker.emit({ type: 'check', check: 1, load: 1, ok: false, code: 'E-CLAIM-PARTIAL' })
      worker.emit(null)
      worker.emit('memoBook')
      worker.emit({ type: 'memoBook', load: 1 })
    })
    await settle()
    expect(saveMemoBook).not.toHaveBeenCalled()
  })

  it('AC-10502.2: 모양 검사를 지나지 못한 장(정해 두지 않은 열쇠 · 전화 모양 글 · 판이 다름)은 올리지 않는다', async () => {
    const worker = fakeWorker()
    renderHook(() => useMemoBookUpload(worker))
    act(() => {
      worker.emit({ type: 'memoBook', load: 1, book: { ...BOOK, chart: '900001' } })
      worker.emit({ type: 'memoBook', load: 1, book: { ...BOOK, groups: [{ ...BOOK.groups[0], memos: [{ t: '연락처 010-1234-5678', v: 2, p: 2 }] }] } })
      worker.emit({ type: 'memoBook', load: 1, book: { ...BOOK, v: 2 } })
    })
    await settle()
    expect(saveMemoBook).not.toHaveBeenCalled()
  })

  it('AC-10502.2: 관리자 보기 중에는 memoBook을 받아도 아무것도 하지 않는다', async () => {
    const worker = fakeWorker()
    renderHook(() => useMemoBookUpload(worker), { wrapper: ({ children }) => viewingAs(children) })
    act(() => worker.emit({ type: 'memoBook', load: 1, book: BOOK }))
    await settle()
    expect(saveMemoBook).not.toHaveBeenCalled()
  })

  it('AC-10502.2: 올리기 실패는 삼키고(화면에 던지지 않음) 다음 메시지는 다시 올린다', async () => {
    const worker = fakeWorker()
    vi.mocked(saveMemoBook).mockRejectedValueOnce(new MemoBookError())
    const { result } = renderHook(() => {
      useMemoBookUpload(worker)
      return 'still-here'
    })
    act(() => worker.emit({ type: 'memoBook', load: 1, book: BOOK }))
    await waitFor(() => expect(saveMemoBook).toHaveBeenCalledTimes(1))
    await settle()
    expect(result.current).toBe('still-here')
    act(() => worker.emit({ type: 'memoBook', load: 2, book: BOOK }))
    await waitFor(() => expect(saveMemoBook).toHaveBeenCalledTimes(2))
  })

  it('AC-10502.2: 화면을 다시 그리거나 다시 열어도 한 메시지는 한 번만 올리고, 화면이 사라진 뒤 온 메시지는 올리지 않는다', async () => {
    const worker = fakeWorker()
    const first = renderHook(() => useMemoBookUpload(worker))
    first.rerender()
    first.unmount()
    act(() => worker.emit({ type: 'memoBook', load: 1, book: BOOK }))
    await settle()
    expect(saveMemoBook).not.toHaveBeenCalled()
    renderHook(() => useMemoBookUpload(worker))
    act(() => worker.emit({ type: 'memoBook', load: 2, book: BOOK }))
    await waitFor(() => expect(saveMemoBook).toHaveBeenCalledTimes(1))
    await settle()
    expect(saveMemoBook).toHaveBeenCalledTimes(1)
  })
})
