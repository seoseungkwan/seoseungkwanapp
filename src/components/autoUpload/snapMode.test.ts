import { describe, expect, it } from 'vitest'
import { SNAP_MODE_KEY, snapModeOf } from './snapMode'

// 이 브라우저의 달마다 통째 저장 방식 기억(spec snap-split REQ-10302, design.md '기억은 브라우저 저장소').
// 가짜 저장소(Map)와 던지는 저장소로 본다. 사용자 id·달은 지어낸 값이다

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function mapStore(): Store & { map: Map<string, string> } {
  const map = new Map<string, string>()
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  }
}

const throwing: Store = {
  getItem: () => {
    throw new Error('막힘')
  },
  setItem: () => {
    throw new Error('막힘')
  },
  removeItem: () => {
    throw new Error('막힘')
  },
}

describe('AC-10302.1 snapModeOf — 사용자마다 저장소 칸 하나에 달 · 방식', () => {
  it("AC-10302.1 write('2026-11','trying') → 칸 ssk-snap-month-mode:{id}에 JSON이 들고 같은 달 read가 그 값을 준다", () => {
    const store = mapStore()
    const mode = snapModeOf('user-a', store)
    expect(mode.read('2026-11')).toBeNull()
    mode.write('2026-11', 'trying')
    expect(SNAP_MODE_KEY).toBe('ssk-snap-month-mode')
    expect(JSON.parse(store.map.get('ssk-snap-month-mode:user-a')!)).toEqual({ month: '2026-11', mode: 'trying' })
    expect(mode.read('2026-11')).toBe('trying')
    mode.write('2026-11', 'split')
    expect(mode.read('2026-11')).toBe('split')
    // 새로 만든 기억도 저장소에서 같은 값을 읽는다
    expect(snapModeOf('user-a', store).read('2026-11')).toBe('split')
  })

  it('AC-10302.1 다른 달이면 read는 null이다(달이 바뀌면 다시 2년 읽기부터)', () => {
    const store = mapStore()
    snapModeOf('user-a', store).write('2026-10', 'split')
    expect(snapModeOf('user-a', store).read('2026-11')).toBeNull()
  })

  it('AC-10302.1 write(month, null)은 칸을 지운다 · 다른 사용자 칸은 건드리지 않는다', () => {
    const store = mapStore()
    snapModeOf('user-b', store).write('2026-11', 'split')
    const mode = snapModeOf('user-a', store)
    mode.write('2026-11', 'trying')
    mode.write('2026-11', null)
    expect(store.map.has('ssk-snap-month-mode:user-a')).toBe(false)
    expect(mode.read('2026-11')).toBeNull()
    expect(snapModeOf('user-b', store).read('2026-11')).toBe('split')
  })
})

describe('AC-10302.2 저장소가 막혔거나 사용자 id가 없으면 이 쪽 메모리로 · 모양이 틀린 칸은 null', () => {
  it('AC-10302.2 읽기·쓰기·지우기가 던지는 저장소에서도 던지지 않고 이 쪽 메모리로 기억한다', () => {
    const mode = snapModeOf('user-blocked', throwing)
    expect(() => mode.write('2026-11', 'split')).not.toThrow()
    expect(mode.read('2026-11')).toBe('split')
    expect(snapModeOf('user-blocked', throwing).read('2026-11')).toBe('split')
    expect(() => mode.write('2026-11', null)).not.toThrow()
    expect(mode.read('2026-11')).toBeNull()
  })

  it('AC-10302.2 저장소가 없으면(null) 메모리로 기억한다', () => {
    const mode = snapModeOf('user-none', null)
    mode.write('2026-11', 'trying')
    expect(snapModeOf('user-none', null).read('2026-11')).toBe('trying')
  })

  it('AC-10302.2 사용자 id가 null이면 저장소에 쓰지 않고 메모리 한 칸으로 기억한다', () => {
    const store = mapStore()
    const mode = snapModeOf(null, store)
    mode.write('2026-11', 'split')
    expect(store.map.size).toBe(0)
    expect(snapModeOf(null, store).read('2026-11')).toBe('split')
    mode.write('2026-11', null)
  })

  it.each([
    ['JSON 아님', '{깨짐'],
    ['방식이 틀림', JSON.stringify({ month: '2026-11', mode: 'done' })],
    ['달 모양이 틀림', JSON.stringify({ month: '2026-13', mode: 'split' })],
    ['달 칸 없음', JSON.stringify({ mode: 'split' })],
    ['배열', JSON.stringify(['2026-11', 'split'])],
  ])('AC-10302.2 저장소 칸 글이 %s이면 null', (_name, text) => {
    const store = mapStore()
    store.map.set('ssk-snap-month-mode:user-bad', text)
    expect(snapModeOf('user-bad', store).read('2026-11')).toBeNull()
  })
})
