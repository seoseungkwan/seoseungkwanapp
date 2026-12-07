// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { BoardData } from './collect'
import { DOC_SKIP_KEY, actualSkip, doctorNames, readDocSkip, skipTag, useDocSkip, withPaperNames, writeDocSkip } from './doctorSkip'

// 원장님 체크 칸 상태(spec stats-board REQ-10044, design.md §28): 뺀 원장님 이름 목록을 이 브라우저 저장소 한 열쇠
// 'ssk-stats-doc-skip'(이름 글자 배열 JSON)에 둔다. 서버에는 보내지 않는다. 실제 뺀 목록 = 저장된 이름 ∩ 지금 이름 목록(이름 목록 차례),
// 그것이 이름 목록 모두면 아무도 빼지 않는다. 읽기 · 쓰기가 막히거나 글이 깨졌으면 조용히 빈 목록이다

const NAMES = ['원장 A', '원장 B', '원장 C']

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const dataWith = (doctors: { code: string; name: string }[]): BoardData =>
  ({ clinic: { name: '시험 의원', doctors, groups: [] } }) as unknown as BoardData

describe('AC-10044.1 원장님 이름 목록', () => {
  it('AC-10044.1: clinic.doctors의 이름을 차례 그대로, 같은 이름은 하나, 진료의 미지정은 뺀다', () => {
    expect(
      doctorNames(
        dataWith([
          { code: 'D2', name: '원장 B' },
          { code: 'D1', name: '원장 A' },
          { code: 'D9', name: '진료의 미지정' },
          { code: 'D3', name: '원장 B' },
          { code: 'D4', name: '원장 C' },
        ]),
      ),
    ).toEqual(['원장 B', '원장 A', '원장 C'])
    expect(doctorNames(dataWith([]))).toEqual([])
  })
})

describe('AC-10044.2 꼬리표', () => {
  it("AC-10044.2: 뺀 이름이 있으면 '{뺀 이름들} 빼고 보기'(' · '로 이음), 없으면 null", () => {
    expect(skipTag([])).toBeNull()
    expect(skipTag(['원장 C'])).toBe('원장 C 빼고 보기')
    expect(skipTag(['원장 A', '원장 C'])).toBe('원장 A · 원장 C 빼고 보기')
  })
})

describe('AC-10044.3 저장소 한 열쇠', () => {
  it('AC-10044.3: 열쇠는 ssk-stats-doc-skip이고 이름 글자 배열 JSON을 쓰고 다시 읽는다', () => {
    expect(DOC_SKIP_KEY).toBe('ssk-stats-doc-skip')
    writeDocSkip(['원장 C', '원장 Z'])
    expect(JSON.parse(localStorage.getItem(DOC_SKIP_KEY) ?? 'null')).toEqual(['원장 C', '원장 Z'])
    expect(readDocSkip()).toEqual(['원장 C', '원장 Z'])
  })

  it('AC-10044.3: 저장된 것이 없거나 깨졌거나 배열이 아니면 빈 목록, 배열 안 글자 아닌 칸은 버린다', () => {
    expect(readDocSkip()).toEqual([])
    localStorage.setItem(DOC_SKIP_KEY, '{깨짐')
    expect(readDocSkip()).toEqual([])
    localStorage.setItem(DOC_SKIP_KEY, JSON.stringify({ a: '원장 A' }))
    expect(readDocSkip()).toEqual([])
    localStorage.setItem(DOC_SKIP_KEY, JSON.stringify(['원장 A', 3, null, '원장 C']))
    expect(readDocSkip()).toEqual(['원장 A', '원장 C'])
  })

  it('AC-10044.3: 읽기가 막히면(던짐) 빈 목록, 쓰기가 막혀도 던지지 않는다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    expect(readDocSkip()).toEqual([])
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    expect(() => writeDocSkip(['원장 A'])).not.toThrow()
  })

  it('AC-10044.3: 실제 뺀 목록 = 저장된 이름 ∩ 지금 이름 목록(이름 목록 차례), 모두면 빈 목록, 이름이 하나 이하면 빈 목록', () => {
    expect(actualSkip(['원장 C', '원장 Z', '원장 A'], NAMES)).toEqual(['원장 A', '원장 C'])
    expect(actualSkip(['원장 Z'], NAMES)).toEqual([])
    expect(actualSkip([], NAMES)).toEqual([])
    expect(actualSkip(['원장 C', '원장 B', '원장 A'], NAMES)).toEqual([])
    expect(actualSkip(['원장 A'], ['원장 A'])).toEqual([])
    expect(actualSkip(['원장 A'], [])).toEqual([])
  })
})

describe('AC-10044.2 · AC-10044.3 useDocSkip', () => {
  it('AC-10044.3: 처음 그림은 모두 체크(빈 목록)이고, 그린 뒤 저장소를 읽어 실제 뺀 목록을 낸다', () => {
    localStorage.setItem(DOC_SKIP_KEY, JSON.stringify(['원장 C', '원장 Z']))
    const seen: string[][] = []
    const { result } = renderHook(() => {
      const state = useDocSkip(NAMES)
      seen.push([...state.skip])
      return state
    })
    expect(seen[0]).toEqual([])
    expect(result.current.skip).toEqual(['원장 C'])
    expect(result.current.names).toEqual(NAMES)
  })

  it('AC-10044.2 · AC-10044.3: 체크를 풀면 뺀 목록에 들고 다시 체크하면 빠진다 — 쓰는 목록은 저장된 목록 ± 그 이름(지금 없는 이름은 지우지 않는다)', () => {
    localStorage.setItem(DOC_SKIP_KEY, JSON.stringify(['원장 Z']))
    const { result } = renderHook(() => useDocSkip(NAMES))
    expect(result.current.skip).toEqual([])
    act(() => result.current.toggle('원장 B'))
    expect(result.current.skip).toEqual(['원장 B'])
    expect(JSON.parse(localStorage.getItem(DOC_SKIP_KEY) ?? 'null')).toEqual(['원장 Z', '원장 B'])
    act(() => result.current.toggle('원장 A'))
    expect(result.current.skip).toEqual(['원장 A', '원장 B'])
    expect(JSON.parse(localStorage.getItem(DOC_SKIP_KEY) ?? 'null')).toEqual(['원장 Z', '원장 B', '원장 A'])
    act(() => result.current.toggle('원장 B'))
    expect(result.current.skip).toEqual(['원장 A'])
    expect(JSON.parse(localStorage.getItem(DOC_SKIP_KEY) ?? 'null')).toEqual(['원장 Z', '원장 A'])
  })

  it('AC-10044.2: 체크가 하나만 남으면 그 이름의 toggle은 아무것도 하지 않는다', () => {
    localStorage.setItem(DOC_SKIP_KEY, JSON.stringify(['원장 A', '원장 C']))
    const { result } = renderHook(() => useDocSkip(NAMES))
    expect(result.current.skip).toEqual(['원장 A', '원장 C'])
    act(() => result.current.toggle('원장 B'))
    expect(result.current.skip).toEqual(['원장 A', '원장 C'])
    expect(JSON.parse(localStorage.getItem(DOC_SKIP_KEY) ?? 'null')).toEqual(['원장 A', '원장 C'])
  })

  it('AC-10044.3: 저장된 목록이 지금 이름 모두를 담아 아무도 안 뺀 상태에서도 체크를 풀면 그 이름만 빠진다', () => {
    localStorage.setItem(DOC_SKIP_KEY, JSON.stringify(['원장 A', '원장 B', '원장 C', '원장 Z']))
    const { result } = renderHook(() => useDocSkip(NAMES))
    expect(result.current.skip).toEqual([])
    act(() => result.current.toggle('원장 B'))
    expect(result.current.skip).toEqual(['원장 B'])
    expect(JSON.parse(localStorage.getItem(DOC_SKIP_KEY) ?? 'null')).toEqual(['원장 Z', '원장 B'])
  })

  it('AC-10044.3: 이름 목록에 없는 이름의 toggle은 아무것도 하지 않고, 쓰기가 막혀도 화면 상태는 바뀐다', () => {
    const { result } = renderHook(() => useDocSkip(NAMES))
    act(() => result.current.toggle('원장 Z'))
    expect(result.current.skip).toEqual([])
    expect(localStorage.getItem(DOC_SKIP_KEY)).toBeNull()
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    act(() => result.current.toggle('원장 C'))
    expect(result.current.skip).toEqual(['원장 C'])
  })

  it('AC-10044.3: 같은 이름 목록을 새 배열로 다시 넘겨도 뺀 목록은 같은 배열이다(카드를 다시 셈하지 않게)', () => {
    localStorage.setItem(DOC_SKIP_KEY, JSON.stringify(['원장 C']))
    const { result, rerender } = renderHook(({ names }) => useDocSkip(names), { initialProps: { names: [...NAMES] } })
    const first = result.current.skip
    rerender({ names: [...NAMES] })
    expect(result.current.skip).toBe(first)
  })
})

// 보고 탭 체크 줄에 종이 원장님도(spec stats-board REQ-10054, design.md §34): 체크 줄 이름 = 보는 기간 이름(차례 그대로) + 종이 이름 가운데
// 기간에 없고 진료의 미지정 · 빈 글이 아닌 것(받은 차례, 한 번씩)
describe('AC-10054.1 withPaperNames', () => {
  it('AC-10054.1: 기간 이름 차례 그대로 뒤에 종이에만 있는 이름을 받은 차례로 붙인다 — 겹치는 이름은 기간 자리 그대로', () => {
    expect(withPaperNames(NAMES, ['원장 E', '원장 C', '원장 D', '원장 A'])).toEqual(['원장 A', '원장 B', '원장 C', '원장 E', '원장 D'])
    expect(withPaperNames(NAMES, ['원장 C', '원장 A'])).toEqual(NAMES)
    expect(withPaperNames([], ['원장 D', '원장 A'])).toEqual(['원장 D', '원장 A'])
  })

  it('AC-10054.1: 진료의 미지정 · 빈 글(앞뒤 빈칸만 포함)은 넣지 않고 같은 이름은 한 번만', () => {
    expect(withPaperNames(NAMES, ['진료의 미지정', '', '  ', '원장 D', '원장 D', '	'])).toEqual([...NAMES, '원장 D'])
    expect(withPaperNames(['원장 A'], ['진료의 미지정'])).toEqual(['원장 A'])
  })

  it('AC-10054.1: 종이 이름이 비면 기간 이름과 같은 배열 내용이고 받은 배열은 바꾸지 않는다', () => {
    const base = [...NAMES]
    const paper = ['원장 D']
    expect(withPaperNames(base, [])).toEqual(NAMES)
    expect(withPaperNames([], [])).toEqual([])
    withPaperNames(base, paper)
    expect(base).toEqual(NAMES)
    expect(paper).toEqual(['원장 D'])
  })
})
