// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FOLD_KEY, foldAll, readFold, toggleFold, writeFold } from './fold'

// 묶음 접기 기억(spec stats-board AC-10002.5): 이 기기 브라우저 저장소 localStorage 'stats-board-fold'에 접은 묶음 id 목록.
// 읽기·쓰기 실패(막힘 · 깨진 글)면 다 펼친 채(빈 목록)이고 던지지 않는다

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('AC-10002.5 접은 묶음 기억', () => {
  it('AC-10002.5: 열쇠는 stats-board-fold이고 접은 묶음 id 목록을 쓰고 다시 읽는다', () => {
    expect(FOLD_KEY).toBe('stats-board-fold')
    writeFold(new Set(['r1', 'r3']))
    expect(JSON.parse(localStorage.getItem(FOLD_KEY) ?? 'null')).toEqual(['r1', 'r3'])
    expect([...readFold()]).toEqual(['r1', 'r3'])
  })

  it('AC-10002.5: 저장된 것이 없거나 깨졌거나 모양이 틀리면 다 펼친 채(빈 목록)다', () => {
    expect(readFold().size).toBe(0)
    localStorage.setItem(FOLD_KEY, '{깨짐')
    expect(readFold().size).toBe(0)
    localStorage.setItem(FOLD_KEY, JSON.stringify({ r1: true }))
    expect(readFold().size).toBe(0)
    // 없는 묶음 id · 글이 아닌 값은 버린다
    localStorage.setItem(FOLD_KEY, JSON.stringify(['r1', 'zz', 3, null, 's2']))
    expect([...readFold()]).toEqual(['r1', 's2'])
  })

  it('AC-10002.5: 읽기가 막히면(던짐) 다 펼친 채, 쓰기가 막혀도 던지지 않는다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    expect(readFold().size).toBe(0)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('막힘')
    })
    expect(() => writeFold(new Set(['r1']))).not.toThrow()
  })

  it('AC-10002.5: 하나 접기·펼치기와 모두 접기·펼치기는 새 목록을 돌려준다(그 탭 묶음만)', () => {
    const start = new Set(['s1'])
    expect([...toggleFold(start, 'r1')]).toEqual(['s1', 'r1'])
    expect([...toggleFold(start, 's1')]).toEqual([])
    expect([...start]).toEqual(['s1'])
    expect([...foldAll(start, ['r1', 'r2'], true)].sort()).toEqual(['r1', 'r2', 's1'])
    expect([...foldAll(new Set(['r1', 'r2', 's1']), ['r1', 'r2'], false)]).toEqual(['s1'])
  })
})
