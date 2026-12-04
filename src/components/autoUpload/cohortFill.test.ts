import { afterEach, describe, expect, it, vi } from 'vitest'
import { COHORT_FILL_KEY, cohortFillOf } from './cohortFill'

// 신환 따라가기 한 번 채우기 표시(spec treat-cohort REQ-2573 AC-2573.3, design.md §5 '한 번 채우기 표시').
// 브라우저 저장소는 가짜(getItem·setItem만)로 넣는다. 이 쪽 메모리는 모듈에 남아 시험마다 다른 사용자 id를 쓴다(모두 지어낸 값)

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial))
  return {
    map,
    getItem: vi.fn((key: string): string | null => map.get(key) ?? null),
    setItem: vi.fn((key: string, value: string): void => void map.set(key, value)),
  }
}
const throwing = () => ({
  getItem: vi.fn<Storage['getItem']>(() => {
    throw new Error('저장소 막힘')
  }),
  setItem: vi.fn<Storage['setItem']>(() => {
    throw new Error('저장소 막힘')
  }),
})
const keyOf = (id: string) => `ssk-inj-cohort-fill-v3:${id}`

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('AC-2573.3 · AC-2593.1 cohortFillOf — 브라우저 저장소 칸 ssk-inj-cohort-fill-v3:{사용자 id}', () => {
  it('AC-2593.1 열쇠 앞부분은 ssk-inj-cohort-fill-v3이다', () => {
    expect(COHORT_FILL_KEY).toBe('ssk-inj-cohort-fill-v3')
  })

  it("AC-2593.1 v1·v2 칸이 '1'이어도(앞 채우기를 마친 PC) v3 칸이 없으면 due 참이다 — 새 칸(첫날 묶음 신환 셋)을 채우려 한 번 더 다시 저장", () => {
    const storage = fakeStorage({ 'ssk-inj-cohort-fill-v1:user-v2done': '1', 'ssk-inj-cohort-fill-v2:user-v2done': '1' })
    expect(cohortFillOf('user-v2done', storage).due).toBe(true)
    expect(storage.getItem).toHaveBeenCalledWith('ssk-inj-cohort-fill-v3:user-v2done')
  })

  it('AC-2573.3 그 사용자 칸이 없으면 due 참이고, 칸은 열쇠 {앞부분}:{사용자 id}로 읽는다', () => {
    const storage = fakeStorage({ [keyOf('u-other')]: '1' })
    expect(cohortFillOf('u-none', storage).due).toBe(true)
    expect(storage.getItem).toHaveBeenCalledWith(keyOf('u-none'))
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it("AC-2573.3 그 사용자 칸이 '1'이면 due 거짓이고, '1'이 아닌 값이면 칸이 없는 것과 같다", () => {
    expect(cohortFillOf('u-one', fakeStorage({ [keyOf('u-one')]: '1' })).due).toBe(false)
    expect(cohortFillOf('u-zero', fakeStorage({ [keyOf('u-zero')]: '0' })).due).toBe(true)
  })

  it("AC-2573.3 done()은 그 칸에 '1'을 한 번 쓰고, 다음 읽기부터 due 거짓이다", () => {
    const storage = fakeStorage()
    const fill = cohortFillOf('u-done', storage)
    expect(fill.due).toBe(true)
    fill.done()
    expect(storage.setItem.mock.calls).toEqual([[keyOf('u-done'), '1']])
    expect(storage.map.get(keyOf('u-done'))).toBe('1')
    expect(cohortFillOf('u-done', storage).due).toBe(false)
  })

  it('AC-2573.3 done()은 이 쪽 메모리에도 적는다 — 메모리에 적힌 사용자는 저장소 칸과 상관없이 due 거짓(다른 사용자는 그대로)', () => {
    cohortFillOf('u-memory', fakeStorage()).done()
    expect(cohortFillOf('u-memory', fakeStorage()).due).toBe(false)
    expect(cohortFillOf('u-memory', null).due).toBe(false)
    expect(cohortFillOf('u-memory', throwing()).due).toBe(false)
    expect(cohortFillOf('u-memory-other', fakeStorage()).due).toBe(true)
  })

  it('AC-2573.3 저장소 읽기가 던지면 던지지 않고 칸이 없는 것으로 본다(due 참)', () => {
    const storage = throwing()
    expect(() => cohortFillOf('u-read-fail', storage)).not.toThrow()
    expect(cohortFillOf('u-read-fail', storage).due).toBe(true)
  })

  it('AC-2573.3 저장소 쓰기가 던지면 done()은 던지지 않고 메모리에만 적는다', () => {
    const storage = throwing()
    const fill = cohortFillOf('u-write-fail', storage)
    expect(() => fill.done()).not.toThrow()
    expect(storage.setItem).toHaveBeenCalledTimes(1)
    expect(cohortFillOf('u-write-fail', fakeStorage()).due).toBe(false)
  })

  it('AC-2573.3 저장소가 null이면 메모리만 본다(due 참, done()은 메모리에만)', () => {
    const fill = cohortFillOf('u-no-storage', null)
    expect(fill.due).toBe(true)
    expect(() => fill.done()).not.toThrow()
    expect(cohortFillOf('u-no-storage', null).due).toBe(false)
  })

  it('AC-2573.3 사용자 id를 모르면(null) due 거짓이고 done()은 아무것도 안 한다(저장소를 읽거나 쓰지 않음)', () => {
    const storage = fakeStorage()
    const fill = cohortFillOf(null, storage)
    expect(fill.due).toBe(false)
    fill.done()
    expect(storage.getItem).not.toHaveBeenCalled()
    expect(storage.setItem).not.toHaveBeenCalled()
  })

  it('AC-2573.3 저장소를 주지 않으면 globalThis.localStorage를 쓴다', () => {
    const storage = fakeStorage({ [keyOf('u-global-done')]: '1' })
    vi.stubGlobal('localStorage', storage)
    expect(cohortFillOf('u-global-done').due).toBe(false)
    const fill = cohortFillOf('u-global')
    expect(fill.due).toBe(true)
    fill.done()
    expect(storage.map.get(keyOf('u-global'))).toBe('1')
  })

  it('AC-2573.3 globalThis.localStorage를 꺼내는 것부터 던져도(막힌 브라우저) 던지지 않고 메모리만 본다', () => {
    const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('SecurityError')
      },
    })
    try {
      let fill: ReturnType<typeof cohortFillOf> | undefined
      expect(() => {
        fill = cohortFillOf('u-global-blocked')
      }).not.toThrow()
      expect(fill?.due).toBe(true)
      expect(() => fill?.done()).not.toThrow()
      expect(cohortFillOf('u-global-blocked').due).toBe(false)
    } finally {
      if (before === undefined) Reflect.deleteProperty(globalThis, 'localStorage')
      else Object.defineProperty(globalThis, 'localStorage', before)
    }
  })
})
