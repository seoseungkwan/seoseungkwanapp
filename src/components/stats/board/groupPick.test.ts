// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import type { BoardCtx, GroupPick, GroupPicks, ItemId, OnGroupPick, Viz } from '@/types/statsBoard'
import { GROUP_PICK_KEY, cleanPicks, nextPicks, readGroupPick, useGroupPick, writeGroupPick } from './groupPick'

// 원장님 탭 묶음 고르기 기억(spec stats-board REQ-10053, design.md §33 '타입' · '기억'). 카드 id → 고른 처방 묶음 이름 배열을
// 이 브라우저 저장소 한 열쇠 'ssk-stats-group-pick'(JSON 객체)에 둔다. 서버에는 보내지 않고 의원마다 열쇠를 나누지 않는다.
// 읽기가 막히거나 글이 깨졌거나 객체가 아니면 빈 객체, 쓰기가 막히면 조용히 이 창에서만 바뀐다

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

const stored = (): unknown => JSON.parse(localStorage.getItem(GROUP_PICK_KEY) ?? 'null')

describe('AC-10053.4 타입', () => {
  it('AC-10053.4: BoardCtx.picks · GroupPicks · GroupPick · OnGroupPick · 탭 그림 pick 칸이 명세 모양이다', () => {
    expectTypeOf<GroupPicks>().toEqualTypeOf<Readonly<Partial<Record<ItemId, readonly string[]>>>>()
    expectTypeOf<BoardCtx['picks']>().toEqualTypeOf<GroupPicks | undefined>()
    expectTypeOf<GroupPick>().toEqualTypeOf<{ card: ItemId; items: { name: string; none: boolean }[]; chosen: string[] }>()
    expectTypeOf<OnGroupPick>().toEqualTypeOf<(card: ItemId, chosen: string[], all: string[]) => void>()
    expectTypeOf<Extract<Viz, { kind: 'tabs' }>['pick']>().toEqualTypeOf<GroupPick | undefined>()

    // 선택 칸이라 지금 모양(picks 없는 ctx · pick 없는 탭 그림)도 그대로 맞다
    const pick: GroupPick = { card: 'c55', items: [{ name: '주사', none: false }, { name: '물리치료', none: true }], chosen: ['주사'] }
    const tabs: Viz[] = [
      { kind: 'tabs', tabs: [{ name: '주사', viz: { kind: 'spark', values: [1], partialLast: false } }], pick },
      { kind: 'tabs', tabs: [] },
    ]
    const ctxs: BoardCtx[] = [
      { doc: null, rx: { kind: 'all' }, cmp: 'prev' },
      { doc: null, rx: { kind: 'all' }, cmp: 'prev', skip: ['원장 A'], picks: { c55: ['주사'], c54: ['도수치료'] } },
    ]
    expect(tabs.map((viz) => (viz.kind === 'tabs' ? viz.pick : null))).toEqual([pick, undefined])
    expect(ctxs.map((ctx) => ctx.picks)).toEqual([undefined, { c55: ['주사'], c54: ['도수치료'] }])
  })

  it('AC-10053.4: 기억 모듈 함수 모양', () => {
    expectTypeOf(cleanPicks).toEqualTypeOf<(value: unknown) => Record<ItemId, string[]>>()
    expectTypeOf(readGroupPick).toEqualTypeOf<() => Record<ItemId, string[]>>()
    expectTypeOf(writeGroupPick).toEqualTypeOf<(picks: GroupPicks) => void>()
    expectTypeOf(nextPicks).toEqualTypeOf<
      (stored: GroupPicks, card: ItemId, chosen: readonly string[], all: readonly string[]) => Record<ItemId, string[]>
    >()
    expectTypeOf(useGroupPick).returns.toEqualTypeOf<{ picks: GroupPicks; onPick: OnGroupPick }>()
    expect(typeof useGroupPick).toBe('function')
  })
})

describe('AC-10053.12 저장소 한 열쇠 · 거르기', () => {
  it('AC-10053.12: 열쇠는 ssk-stats-group-pick이고 { 카드 id: 이름[] } JSON을 쓰고 다시 읽는다', () => {
    expect(GROUP_PICK_KEY).toBe('ssk-stats-group-pick')
    writeGroupPick({ c55: ['주사', '체외충격파'], c54: ['도수치료'] })
    expect(stored()).toEqual({ c55: ['주사', '체외충격파'], c54: ['도수치료'] })
    expect(readGroupPick()).toEqual({ c55: ['주사', '체외충격파'], c54: ['도수치료'] })
  })

  it('AC-10053.12: cleanPicks — 객체가 아니면(배열 · null · 글자 · 숫자 · 없음) 빈 객체', () => {
    for (const bad of [[], [['주사']], null, undefined, '주사', '{"c55":["주사"]}', 3, true]) {
      expect(cleanPicks(bad), JSON.stringify(bad) ?? 'undefined').toEqual({})
    }
  })

  it('AC-10053.12: cleanPicks — 값이 배열이 아닌 칸은 버리고, 배열 안 글자 아닌 칸은 버린다(새 객체 · 새 배열)', () => {
    const raw = { c55: ['주사', 3, null, '도수치료', { a: 1 }, ['x']], c54: '도수치료', c21: null, c39: { 0: '주사' }, c60: [], c53a: [7] }
    const clean = cleanPicks(raw)
    expect(clean).toEqual({ c55: ['주사', '도수치료'], c60: [], c53a: [] })
    expect(clean).not.toBe(raw)
    expect(clean.c60).not.toBe(raw.c60)
    expect(raw.c55).toHaveLength(6)
  })

  it("AC-10053.12: cleanPicks — '__proto__' 칸도 제 칸으로만 남고 모양을 바꾸지 않는다", () => {
    const clean = cleanPicks(JSON.parse('{"__proto__":["주사"],"c55":["도수치료"]}'))
    expect(Object.getPrototypeOf(clean)).toBe(Object.prototype)
    expect(Object.keys(clean).sort()).toEqual(['__proto__', 'c55'])
    expect(clean.c55).toEqual(['도수치료'])
  })

  it('AC-10053.12: readGroupPick — 없음 · 깨진 JSON · 객체 아님이면 빈 객체, 칸은 cleanPicks로 거른다', () => {
    expect(readGroupPick()).toEqual({})
    localStorage.setItem(GROUP_PICK_KEY, '{깨짐')
    expect(readGroupPick()).toEqual({})
    localStorage.setItem(GROUP_PICK_KEY, JSON.stringify(['주사']))
    expect(readGroupPick()).toEqual({})
    localStorage.setItem(GROUP_PICK_KEY, 'null')
    expect(readGroupPick()).toEqual({})
    localStorage.setItem(GROUP_PICK_KEY, JSON.stringify('주사'))
    expect(readGroupPick()).toEqual({})
    localStorage.setItem(GROUP_PICK_KEY, JSON.stringify({ c55: ['주사', 3], c54: '도수치료' }))
    expect(readGroupPick()).toEqual({ c55: ['주사'] })
  })

  it('AC-10053.12: 읽기가 막히면(getItem이 던짐) 빈 객체, 쓰기가 막혀도(setItem이 던짐) 조용하다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    expect(readGroupPick()).toEqual({})
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    expect(() => writeGroupPick({ c55: ['주사'] })).not.toThrow()
  })
})

describe('AC-10053.12 nextPicks — 쓸 값', () => {
  it('AC-10053.12: 그 카드 = 저장된 이름 가운데 all에 없는 것(저장 차례) + chosen, 다른 카드 칸은 그대로', () => {
    const before: GroupPicks = { c55: ['신경차단술', '주사', '다른의원묶음', '도수치료'], c54: ['도수치료', '체외충격파'] }
    const next = nextPicks(before, 'c55', ['주사', '체외충격파'], ['주사', '도수치료', '체외충격파', '약 처방'])
    expect(next).toEqual({ c55: ['신경차단술', '다른의원묶음', '주사', '체외충격파'], c54: ['도수치료', '체외충격파'] })
  })

  it('AC-10053.12: all 밖의 기억 이름(이 기간 없음 묶음 · 다른 기간 묶음)은 다른 체크를 바꿔도 남는다', () => {
    // 물리치료는 이 기간 받은 분이 없어(none) all에 들지 않는다 — 고르기 창에서 도수치료를 더해도 기억에서 지워지지 않는다
    const before: GroupPicks = { c54: ['주사', '물리치료'] }
    const next = nextPicks(before, 'c54', ['주사', '도수치료'], ['주사', '도수치료', '체외충격파'])
    expect(next.c54).toEqual(['물리치료', '주사', '도수치료'])
    // all에 든 이름을 풀면 그 이름은 빠진다
    expect(nextPicks(next, 'c54', ['도수치료'], ['주사', '도수치료', '체외충격파']).c54).toEqual(['물리치료', '도수치료'])
  })

  it('AC-10053.12: 그 카드 칸이 없으면 chosen만, 빈 기억에서도 그 카드 칸만 생긴다', () => {
    expect(nextPicks({}, 'c54', ['도수치료'], ['주사', '도수치료'])).toEqual({ c54: ['도수치료'] })
    expect(nextPicks({ c55: ['주사'] }, 'c54', ['주사'], ['주사'])).toEqual({ c55: ['주사'], c54: ['주사'] })
  })

  it('AC-10053.12: 넘긴 객체 · 배열을 바꾸지 않고 새 객체 · 새 배열을 낸다', () => {
    const c55 = ['주사', '도수치료']
    const c54 = ['체외충격파']
    const before = { c55, c54 }
    const chosen = ['도수치료']
    const next = nextPicks(before, 'c55', chosen, ['주사', '도수치료'])
    expect(before).toEqual({ c55: ['주사', '도수치료'], c54: ['체외충격파'] })
    expect(before.c55).toBe(c55)
    expect(next).not.toBe(before)
    expect(next.c55).not.toBe(chosen)
    expect(next.c54).toEqual(['체외충격파'])
    expect(next.c54).not.toBe(c54)
    next.c55!.push('바뀜')
    expect(chosen).toEqual(['도수치료'])
  })
})

describe('AC-10053.12 useGroupPick', () => {
  it('AC-10053.12: 처음 그림은 빈 picks이고, 그린 뒤 저장소를 읽어 picks로 낸다', () => {
    localStorage.setItem(GROUP_PICK_KEY, JSON.stringify({ c55: ['체외충격파', '주사'], c54: '도수치료' }))
    const seen: GroupPicks[] = []
    const { result } = renderHook(() => {
      const state = useGroupPick()
      seen.push(state.picks)
      return state
    })
    expect(seen[0]).toEqual({})
    expect(result.current.picks).toEqual({ c55: ['체외충격파', '주사'] })
  })

  it('AC-10053.12: 저장소가 비면 처음 빈 picks 그대로(다시 그리지 않음)', () => {
    let renders = 0
    const { result } = renderHook(() => {
      renders += 1
      return useGroupPick()
    })
    expect(result.current.picks).toEqual({})
    expect(renders).toBe(1)
  })

  it('AC-10053.12: onPick이 nextPicks 규칙으로 상태와 저장소를 같이 바꾼다(이 기간 없음 기억 이름 · 다른 카드 칸은 남음)', () => {
    localStorage.setItem(GROUP_PICK_KEY, JSON.stringify({ c54: ['주사', '물리치료'], c55: ['도수치료'] }))
    const { result } = renderHook(() => useGroupPick())
    act(() => result.current.onPick('c54', ['주사', '도수치료'], ['주사', '도수치료', '체외충격파']))
    const want = { c54: ['물리치료', '주사', '도수치료'], c55: ['도수치료'] }
    expect(result.current.picks).toEqual(want)
    expect(stored()).toEqual(want)
    act(() => result.current.onPick('c55', ['주사', '체외충격파'], ['주사', '도수치료', '체외충격파']))
    const again = { c54: ['물리치료', '주사', '도수치료'], c55: ['주사', '체외충격파'] }
    expect(result.current.picks).toEqual(again)
    expect(stored()).toEqual(again)
  })

  it('AC-10053.12: 저장소가 막혀도(읽기 · 쓰기 던짐) 상태는 바뀐다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    const { result } = renderHook(() => useGroupPick())
    expect(result.current.picks).toEqual({})
    act(() => result.current.onPick('c55', ['도수치료'], ['주사', '도수치료']))
    expect(result.current.picks).toEqual({ c55: ['도수치료'] })
  })

  it('AC-10053.12: 다시 그려도 기억이 같으면 picks · onPick은 같은 값이다(카드를 다시 세지 않게)', () => {
    localStorage.setItem(GROUP_PICK_KEY, JSON.stringify({ c55: ['주사'] }))
    const { result, rerender } = renderHook(() => useGroupPick())
    const first = result.current
    rerender()
    expect(result.current.picks).toBe(first.picks)
    expect(result.current.onPick).toBe(first.onPick)
  })
})

describe('AC-10053.12 서버에 보내지 않음', () => {
  it('AC-10053.12: 읽기 · 쓰기 · 고르기 동안 네트워크(fetch · XMLHttpRequest · sendBeacon)를 부르지 않는다', () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const openSpy = vi.spyOn(XMLHttpRequest.prototype, 'open')
    const beacon = vi.fn()
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true })
    localStorage.setItem(GROUP_PICK_KEY, JSON.stringify({ c55: ['주사'] }))
    const { result } = renderHook(() => useGroupPick())
    act(() => result.current.onPick('c55', ['도수치료'], ['주사', '도수치료']))
    writeGroupPick({ c54: ['주사'] })
    readGroupPick()
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(openSpy).not.toHaveBeenCalled()
    expect(beacon).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })

  it('AC-10053.12: 소스에 네트워크 · supabase · 쿠키 · console이 없고 저장소 열쇠는 하나다(의원마다 나누지 않음)', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/stats/board/groupPick.ts'), 'utf8')
    expect(src).not.toMatch(/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|supabase|document\.cookie|console\./)
    expect(src.match(/setItem\(/g) ?? []).toHaveLength(1)
    expect(src).toMatch(/setItem\(GROUP_PICK_KEY,/)
    expect(src).toMatch(/getItem\(GROUP_PICK_KEY\)/)
  })
})
