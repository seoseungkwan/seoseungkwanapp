// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SAMPLE_TODAY, sampleCodes, sampleData } from '@/lib/cashbook/fixture'
import { CashbookStoreError } from '@/lib/storage/cashbook'
import type { CashData, CashFixed, CashLine, CashLineInput, SaveResult } from '@/types/cashbook'
import { useCareCodes, useCashbook } from './useCashbook'

// 수입지출 자료와 저장을 쥔 훅(specs/cashbook AC-13508.1 · AC-13508.6, design.md §6). 저장 모듈은 가짜다

const mocks = vi.hoisted(() => {
  const store = {
    load: vi.fn(),
    loadCodes: vi.fn(),
    saveLine: vi.fn(),
    deleteLine: vi.fn(),
    saveFixed: vi.fn(),
    deleteFixed: vi.fn(),
    setSkip: vi.fn(),
    saveRecipe: vi.fn(),
    saveGoal: vi.fn(),
    saveCares: vi.fn(),
  }
  return { store, browser: vi.fn() }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: mocks.browser }))
vi.mock('@/lib/storage/cashbook', async (original) => ({
  ...(await original<typeof import('@/lib/storage/cashbook')>()),
  createCashbookStore: () => mocks.store,
}))

const { store } = mocks
const NOV = '2026-11'

/** 부른 달 범위의 자료 */
const dataOf = (from: string, to: string, more: Partial<CashData> = {}): CashData => ({ ...sampleData(), from, to, ...more })

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

beforeEach(() => {
  mocks.browser.mockReturnValue({})
  store.load.mockImplementation(async (from: string, to: string) => dataOf(from, to))
  store.loadCodes.mockResolvedValue(sampleCodes())
})
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})

async function open(month = NOV) {
  const view = renderHook((selected: string) => useCashbook(selected, SAMPLE_TODAY), { initialProps: month })
  await act(async () => {})
  return view
}

describe('읽기 — 달을 바꿀 때 (AC-13508.1)', () => {
  it('AC-13508.1: 그래프 첫 달의 앞 달부터 이번 달까지 한 번에 읽고, 읽는 동안은 자료가 없다', async () => {
    const wait = deferred<CashData>()
    store.load.mockReturnValueOnce(wait.promise)
    const { result } = await open()
    expect(store.load.mock.calls).toEqual([['2026-05', '2026-12']])
    expect(result.current).toMatchObject({ state: 'loading', data: null })
    await act(async () => wait.resolve(dataOf('2026-05', '2026-12')))
    expect(result.current.state).toBe('ready')
    expect(result.current.data?.from).toBe('2026-05')
  })

  it('AC-13508.1: 이미 읽은 범위 안이면 다시 읽지 않는다', async () => {
    const { result, rerender } = await open()
    for (const month of ['2026-12', '2026-10', '2026-06', NOV]) {
      rerender(month)
      await act(async () => {})
      expect(result.current.state, month).toBe('ready')
    }
    expect(store.load).toHaveBeenCalledTimes(1)
  })

  it('AC-13508.1: 더 앞 달이면 넓혀 읽고, 그동안 앞에 읽은 숫자를 주지 않는다. 돌아오면 바로 준다', async () => {
    const { result, rerender } = await open()
    const wait = deferred<CashData>()
    store.load.mockReturnValueOnce(wait.promise)
    rerender('2026-05')
    expect(result.current).toMatchObject({ state: 'loading', data: null })
    expect(store.load).toHaveBeenLastCalledWith('2025-11', '2026-12')
    rerender(NOV)
    expect(result.current.state).toBe('ready')
    expect(result.current.data?.from).toBe('2026-05')
  })

  it('AC-13508.1: 달을 빨리 바꿔 늦게 온 답은 새 답을 덮지 않는다', async () => {
    const { result, rerender } = await open()
    const [late, next] = [deferred<CashData>(), deferred<CashData>()]
    store.load.mockReturnValueOnce(late.promise).mockReturnValueOnce(next.promise)
    rerender('2026-05')
    rerender('2026-04')
    await act(async () => next.resolve(dataOf('2025-10', '2026-12')))
    await act(async () => late.resolve(dataOf('2025-11', '2026-12')))
    expect(result.current.state).toBe('ready')
    expect(result.current.data?.from).toBe('2025-10')
  })
})

describe('읽기 실패 (AC-13508.6)', () => {
  it.each([
    ['저장 모듈이 번호를 줌', () => store.load.mockRejectedValueOnce(new CashbookStoreError('E-CASH-READ'))],
    ['클라이언트를 못 만듦', () => mocks.browser.mockImplementationOnce(() => { throw new Error('no env') })], // prettier-ignore
  ])('AC-13508.6: 못 읽으면 실패이고 자료는 null이다 · [다시 불러오기]로 다시 읽는다 — %s', async (_name, fail) => {
    fail()
    const { result } = await open()
    expect(result.current).toMatchObject({ state: 'failed', data: null })
    const wait = deferred<CashData>()
    store.load.mockReturnValueOnce(wait.promise)
    act(() => result.current.reload())
    expect(result.current).toMatchObject({ state: 'loading', data: null })
    await act(async () => wait.resolve(dataOf('2026-05', '2026-12')))
    expect(result.current.state).toBe('ready')
  })

  it('AC-13508.6: 못 읽은 앞 달을 떠났다 돌아오면 다시 읽는다(실패가 남아 있지 않다)', async () => {
    const { result, rerender } = await open()
    store.load.mockRejectedValueOnce(new CashbookStoreError('E-CASH-READ'))
    rerender('2026-05')
    await act(async () => {})
    expect(result.current.state).toBe('failed')
    rerender(NOV)
    expect(result.current.state).toBe('ready')
    rerender('2026-05')
    expect(result.current.state).toBe('loading')
    await act(async () => {})
    expect(result.current.state).toBe('ready')
  })

  it('AC-13508.6: 읽은 뒤 다시 읽기를 불러도 다시 읽는 동안은 읽는 중이다', async () => {
    const { result } = await open()
    act(() => result.current.reload())
    expect(result.current).toMatchObject({ state: 'loading', data: null })
    await act(async () => {})
    expect(result.current.state).toBe('ready')
    expect(store.load).toHaveBeenCalledTimes(2)
  })
})

describe('저장 — 그 줄만 바꾼다 (AC-13508.1)', () => {
  const INPUT: CashLineInput = { day: '2026-11-03', kind: 'out', item: '수리 · 집기', memo: '문 고침', amount: 90_000 }
  const LINE: CashLine = { ...INPUT, id: 'line-new' }
  const FIXED: CashFixed = { id: 'rent', name: '월세', payDay: 31, memo: '', until: null, steps: [{ from: '2026-05', amount: 15_000_000 }] }

  it('AC-13508.1: 저장이 되면 다시 읽지 않고 그 줄만 바꾼다(넣기 · 고치기 · 지우기)', async () => {
    const { result } = await open()
    const before = result.current.data!
    store.saveLine.mockResolvedValueOnce(LINE)
    expect(await act(() => result.current.saveLine(INPUT))).toBe('ok')
    expect(store.saveLine).toHaveBeenCalledWith(INPUT, undefined)
    expect(result.current.data!.lines).toEqual([...before.lines, LINE])
    expect(result.current.data!.days).toBe(before.days)

    const edited = { ...LINE, amount: 70_000 }
    store.saveLine.mockResolvedValueOnce(edited)
    expect(await act(() => result.current.saveLine({ ...INPUT, amount: 70_000 }, LINE.id))).toBe('ok')
    expect(store.saveLine).toHaveBeenLastCalledWith({ ...INPUT, amount: 70_000 }, LINE.id)
    expect(result.current.data!.lines).toEqual([...before.lines, edited])

    store.deleteLine.mockResolvedValueOnce(undefined)
    expect(await act(() => result.current.deleteLine(LINE.id))).toBe('ok')
    expect(result.current.data!.lines).toEqual(before.lines)
    expect(store.load).toHaveBeenCalledTimes(1)
  })

  it('AC-13508.1: 달마다 나가는 돈 · 뺀 줄 · 치료 재료 · 목표도 저장된 값으로 바꾼다', async () => {
    const { result } = await open()
    const fixedNow = () => result.current.data!.fixed
    const count = fixedNow().length
    store.saveFixed.mockResolvedValueOnce(FIXED)
    const { id, ...input } = FIXED
    expect(await act(() => result.current.saveFixed(input, id))).toBe('ok')
    expect(fixedNow()).toHaveLength(count)
    expect(fixedNow()[0]).toEqual(FIXED) // 제자리에서 바뀐다
    expect(await act(() => result.current.deleteFixed(id))).toBe('ok')
    expect(fixedNow().some((f) => f.id === id)).toBe(false)

    const skip = { month: NOV, key: 'fix:lease' }
    const skips = () => result.current.data!.skips.filter((s) => s.month === NOV && s.key === skip.key)
    expect(await act(() => result.current.toggleSkip(skip, true))).toBe('ok')
    expect(await act(() => result.current.toggleSkip(skip, true))).toBe('ok')
    expect(store.setSkip).toHaveBeenLastCalledWith(skip, true)
    expect(skips()).toEqual([skip]) // 두 번 빼도 한 줄
    expect(await act(() => result.current.toggleSkip(skip, false))).toBe('ok')
    expect(skips()).toEqual([])

    const recipe = { groupId: 'cast', uses: [] }
    store.saveRecipe.mockResolvedValue(recipe)
    expect(await act(() => result.current.saveRecipe(recipe))).toBe('ok')
    expect(await act(() => result.current.saveRecipe(recipe))).toBe('ok')
    expect(result.current.data!.recipes.filter((r) => r.groupId === 'cast')).toEqual([recipe])

    const cares = [{ id: 'cast', name: '통깁스', codes: null, pay: null, hidden: false }, { id: 'new', name: '촬영', codes: ['XRAY01'], pay: 9, hidden: false }]
    store.saveCares.mockResolvedValueOnce(cares).mockResolvedValueOnce([{ ...cares[0], hidden: true }])
    expect(await act(() => result.current.saveCares(cares))).toBe('ok')
    expect(result.current.data!.cares).toEqual(cares)
    expect(await act(() => result.current.saveCares([cares[0]]))).toBe('ok') // AC-13513.5 저장된 줄만 제자리에서 바뀐다
    expect(result.current.data!.cares).toEqual([{ ...cares[0], hidden: true }, cares[1]])

    store.saveGoal.mockResolvedValueOnce(25)
    expect(await act(() => result.current.saveGoal(25))).toBe('ok')
    expect(result.current.data!.goal).toBe(25)
    expect(store.load).toHaveBeenCalledTimes(1)
  })

  it("AC-13508.1: 개인정보 모양이면 'blocked', 실패면 'failed'이고 자료는 그대로다(던지지 않는다)", async () => {
    const { result } = await open()
    const before = result.current.data
    store.saveLine.mockResolvedValueOnce('blocked')
    expect(await act(() => result.current.saveLine(INPUT))).toBe('blocked')
    const error = new CashbookStoreError('E-CASH-SAVE')
    for (const save of [store.saveLine, store.deleteLine, store.saveFixed, store.deleteFixed, store.setSkip, store.saveRecipe, store.saveGoal, store.saveCares]) save.mockRejectedValueOnce(error)
    const { current: book } = result
    const { id, ...fixed } = FIXED
    const results: SaveResult[] = []
    await act(async () => {
      results.push(
        await book.saveLine(INPUT),
        await book.deleteLine('line-aircon'),
        await book.saveFixed(fixed, id),
        await book.deleteFixed(id),
        await book.toggleSkip({ month: NOV, key: 'fix:rent' }, true),
        await book.saveRecipe({ groupId: 'cast', uses: [] }),
        await book.saveGoal(25),
        await book.saveCares([]),
      )
    })
    expect(results).toEqual(Array.from({ length: 8 }, () => 'failed'))
    expect(result.current.data).toBe(before)
  })

  it('AC-13508.1: 같은 때 여러 저장이 겹쳐도 서로를 덮지 않는다', async () => {
    const { result } = await open()
    const count = result.current.data!.lines.length
    const [first, second] = [deferred<CashLine>(), deferred<CashLine>()]
    store.saveLine.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { current: book } = result
    await act(async () => {
      const both = Promise.all([book.saveLine(INPUT), book.saveLine(INPUT), book.deleteFixed('rent')])
      second.resolve({ ...LINE, id: 'b' })
      first.resolve({ ...LINE, id: 'a' })
      await both
    })
    const { lines, fixed } = result.current.data!
    expect(lines).toHaveLength(count + 2)
    expect(lines.slice(-2).map((l) => l.id).sort()).toEqual(['a', 'b'])
    expect(fixed.some((f) => f.id === 'rent')).toBe(false)
  })

  it('AC-13508.1: 읽는 동안 끝난 저장은 나중에 온 자료에도 들어 있다', async () => {
    const { result, rerender } = await open()
    const [save, read] = [deferred<CashLine>(), deferred<CashData>()]
    store.saveLine.mockReturnValueOnce(save.promise)
    store.load.mockReturnValueOnce(read.promise)
    let saved!: Promise<SaveResult>
    act(() => {
      saved = result.current.saveLine(INPUT)
    })
    rerender('2026-05')
    await act(async () => {
      save.resolve(LINE)
      await saved
    })
    await act(async () => read.resolve(dataOf('2025-11', '2026-12'))) // 저장 전에 읽은 자료
    expect(result.current.data!.lines.filter((l) => l.id === LINE.id)).toEqual([LINE])
  })
})

describe('그달 처방 코드 (useCareCodes)', () => {
  const openCodes = async () => {
    const view = renderHook((month: string) => useCareCodes(month), { initialProps: NOV })
    await act(async () => {})
    return view
  }

  it('AC-13508.2: 달마다 한 번 읽고, 다른 달을 읽는 동안 앞 달 것을 주지 않는다', async () => {
    const { result, rerender } = await openCodes()
    expect(result.current).toMatchObject({ state: 'ready', codes: sampleCodes() })
    const wait = deferred<ReturnType<typeof sampleCodes>>()
    store.loadCodes.mockReturnValueOnce(wait.promise)
    rerender('2026-10')
    expect(result.current).toMatchObject({ state: 'loading', codes: [] })
    rerender(NOV)
    expect(result.current.state).toBe('ready')
    await act(async () => wait.resolve([{ code: 'A', count: 1, amount: 1 }])) // 늦게 온 10월 답은 11월을 덮지 않는다
    expect(result.current.codes).toEqual(sampleCodes())
    rerender('2026-10')
    expect(result.current.codes).toEqual([{ code: 'A', count: 1, amount: 1 }])
    expect(store.loadCodes.mock.calls.map(([month]) => month)).toEqual([NOV, '2026-10'])
  })

  it('AC-13508.6: 못 읽으면 실패이고 다시 읽을 수 있다', async () => {
    store.loadCodes.mockRejectedValueOnce(new CashbookStoreError('E-CASH-READ'))
    const { result } = await openCodes()
    expect(result.current).toMatchObject({ state: 'failed', codes: [] })
    act(() => result.current.reload())
    expect(result.current.state).toBe('loading')
    await act(async () => {})
    expect(result.current.state).toBe('ready')
  })
})
