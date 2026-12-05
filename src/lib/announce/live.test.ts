// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ANNOUNCE_CHECK, LATER_KEY, addLater, announceLive, clearLater, readLater, requestAnnounceCheck } from './live'

// 공지사항 앱 전체 상태 (specs/announce TASK-2, REQ-2752 · AC-2752.6, design.md 3절 live.ts).
// 안 읽은 id는 한 화면 안의 메모리 값이고, [다음에 보기]한 글 id만 그 탭의 sessionStorage 한 키에 둔다.
// id는 모두 지어낸 값이다

const ID_A = '0b5c6d7e-1111-4a2b-8c3d-000000000001'
const ID_B = '0b5c6d7e-1111-4a2b-8c3d-000000000002'
const ID_C = '0b5c6d7e-1111-4a2b-8c3d-000000000003'

beforeEach(() => {
  announceLive.set(null)
  window.sessionStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
  announceLive.set(null)
  window.sessionStorage.clear()
})

describe('AC-2752.6 announceLive', () => {
  it('AC-2752.6: 처음 값은 null(모름)이다', () => {
    expect(announceLive.get()).toBeNull()
  })

  it('AC-2752.6: set하면 구독자가 한 번 불리고 get이 그 id를 준다', () => {
    const heard = vi.fn()
    announceLive.subscribe(heard)
    announceLive.set([ID_A, ID_B])
    expect(heard).toHaveBeenCalledTimes(1)
    expect(announceLive.get()).toEqual([ID_A, ID_B])
  })

  it('AC-2752.6: 바뀌기 전에는 get이 같은 값(같은 배열)을 준다', () => {
    announceLive.set([ID_A])
    expect(announceLive.get()).toBe(announceLive.get())
  })

  it('AC-2752.6: 같은 id 묶음을 다시 넣으면(차례만 다름) 알리지 않고 값도 그대로다', () => {
    announceLive.set([ID_A, ID_B])
    const before = announceLive.get()
    const heard = vi.fn()
    announceLive.subscribe(heard)
    announceLive.set([ID_B, ID_A])
    expect(heard).not.toHaveBeenCalled()
    expect(announceLive.get()).toBe(before)
  })

  it('AC-2752.6: 묶음이 바뀌거나 null·빈 배열 사이로 바뀌면 알린다', () => {
    const heard = vi.fn()
    announceLive.subscribe(heard)
    announceLive.set([])
    announceLive.set([ID_A])
    announceLive.set([ID_A, ID_C])
    announceLive.set(null)
    expect(heard).toHaveBeenCalledTimes(4)
    expect(announceLive.get()).toBeNull()
  })

  it('AC-2752.6: 넣은 배열을 나중에 바꿔도 값은 그대로다', () => {
    const list = [ID_A]
    announceLive.set(list)
    list.push(ID_B)
    expect(announceLive.get()).toEqual([ID_A])
  })

  it('AC-2752.6: 돌려준 함수로 거두면 더는 불리지 않는다', () => {
    const heard = vi.fn()
    const stop = announceLive.subscribe(heard)
    stop()
    announceLive.set([ID_A])
    expect(heard).not.toHaveBeenCalled()
  })

  it("AC-2752.6: requestAnnounceCheck는 창에 'announce:check' 사건을 보낸다", () => {
    expect(ANNOUNCE_CHECK).toBe('announce:check')
    const heard = vi.fn()
    window.addEventListener(ANNOUNCE_CHECK, heard)
    requestAnnounceCheck()
    window.removeEventListener(ANNOUNCE_CHECK, heard)
    expect(heard).toHaveBeenCalledTimes(1)
  })
})

describe('AC-2752.6 다음에 보기(sessionStorage)', () => {
  it("AC-2752.6: 키는 'ssk-announce-later' 하나이고 처음에는 빈 묶음이다", () => {
    expect(LATER_KEY).toBe('ssk-announce-later')
    expect(readLater()).toEqual(new Set())
  })

  it('AC-2752.6: addLater는 지금 묶음에 더해 한 키에만 적는다', () => {
    addLater([ID_A, ID_B])
    addLater([ID_B, ID_C])
    expect(readLater()).toEqual(new Set([ID_A, ID_B, ID_C]))
    expect(window.sessionStorage.length).toBe(1)
    expect(window.sessionStorage.key(0)).toBe(LATER_KEY)
    expect(JSON.parse(window.sessionStorage.getItem(LATER_KEY) ?? 'null')).toEqual([ID_A, ID_B, ID_C])
  })

  it('AC-2752.6: clearLater는 그 키를 지운다', () => {
    addLater([ID_A])
    window.sessionStorage.setItem('other-key', 'keep')
    clearLater()
    expect(window.sessionStorage.getItem(LATER_KEY)).toBeNull()
    expect(window.sessionStorage.getItem('other-key')).toBe('keep')
    expect(readLater()).toEqual(new Set())
  })

  it.each([
    ['JSON이 아님', '{not json'],
    ['배열이 아님', JSON.stringify({ ids: [ID_A] })],
    ['null', 'null'],
  ])('AC-2752.6: 저장된 값이 틀리면(%s) 빈 묶음이다', (_label, raw) => {
    window.sessionStorage.setItem(LATER_KEY, raw)
    expect(readLater()).toEqual(new Set())
  })

  it('AC-2752.6: 배열 안의 글자가 아닌 값은 버린다', () => {
    window.sessionStorage.setItem(LATER_KEY, JSON.stringify([ID_A, 7, null, { id: ID_B }, '', ID_C]))
    expect(readLater()).toEqual(new Set([ID_A, ID_C]))
  })

  it('AC-2752.6: 저장소 읽기·쓰기·지우기가 던져도 던지지 않는다(읽기는 빈 묶음)', () => {
    const boom = () => {
      throw new DOMException('blocked', 'SecurityError')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom)
    expect(readLater()).toEqual(new Set())
    expect(() => addLater([ID_A])).not.toThrow()
    expect(() => clearLater()).not.toThrow()
  })

  it('AC-2752.6: sessionStorage 자체가 막혀(꺼내기가 던짐) 있어도 던지지 않는다', () => {
    const own = Object.getOwnPropertyDescriptor(window, 'sessionStorage')
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get() {
        throw new DOMException('blocked', 'SecurityError')
      },
    })
    try {
      expect(readLater()).toEqual(new Set())
      expect(() => addLater([ID_A])).not.toThrow()
      expect(() => clearLater()).not.toThrow()
    } finally {
      if (own) Object.defineProperty(window, 'sessionStorage', own)
    }
  })
})

describe('AC-2752.6 이 파일이 쓰지 않는 것', () => {
  const code = readFileSync(join(process.cwd(), 'src/lib/announce/live.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')

  it.each([
    ['React', /\breact\b/i],
    ['supabase', /supabase/i],
    ['네트워크', /\bfetch\s*\(|XMLHttpRequest|WebSocket/],
    ['localStorage·indexedDB·쿠키', /localStorage|indexedDB|document\.cookie/],
    ['console', /\bconsole\b/],
  ])('AC-2752.6: %s를 쓰지 않는다', (_label, pattern) => {
    expect(code).not.toMatch(pattern)
  })

  it('AC-2752.6: sessionStorage 키는 LATER_KEY 하나뿐이다', () => {
    expect(code.match(/'ssk-[^']*'/g)).toEqual(["'ssk-announce-later'"])
  })
})
