// @vitest-environment jsdom
// 저절로 점검의 이 브라우저 기록(specs/claim-morning AC-20705.2 · AC-20707.1). 사용자 번호는 지어낸 것이다
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fixCount, MAX_TRIES, mayStart, readMemo, slotOf, subscribeMemo, usedLately, writeDay, writeUsed } from './memo'

const USER = '00000000-0000-4000-8000-0000000000a1'
const TODAY = '2026-12-25'
const SPAN = { from: '2026-12-24', to: '2026-12-24' }

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('이 브라우저의 기록', () => {
  it('AC-20707.1: 날짜 · 기간 · 수 · 표시만 적고 로그인한 사람마다 따로다', () => {
    writeUsed(USER, TODAY)
    writeDay(USER, TODAY, { tries: 1 })
    writeDay(USER, TODAY, { done: true, ...SPAN, fix: 7 })
    expect(Object.keys(localStorage)).toEqual([slotOf(USER)])
    expect(JSON.parse(localStorage.getItem(slotOf(USER))!)).toEqual({ used: TODAY, day: TODAY, tries: 1, done: true, ...SPAN, fix: 7 })
    expect(readMemo('00000000-0000-4000-8000-0000000000b2')).toEqual({})
  })
  it('AC-20707.1: 정해 둔 칸 · 모양이 아니면 읽지 않는다', () => {
    localStorage.setItem(slotOf(USER), JSON.stringify({ used: 'x', day: TODAY, tries: 'a', fix: -1, from: '김가상', name: '김가상', done: 'yes' }))
    expect(readMemo(USER)).toEqual({ day: TODAY })
    localStorage.setItem(slotOf(USER), '{')
    expect(readMemo(USER)).toEqual({})
  })
  it('AC-20705.2: 숫자는 그날만 산다. 날이 바뀌면 청구 탭을 쓴 날만 남는다', () => {
    writeUsed(USER, TODAY)
    writeDay(USER, TODAY, { done: true, ...SPAN, fix: 7 })
    expect(fixCount(readMemo(USER), TODAY)).toBe(7)
    expect(fixCount(readMemo(USER), '2026-12-26')).toBe(0)
    writeDay(USER, '2026-12-26', { tries: 1 })
    expect(readMemo(USER)).toEqual({ used: TODAY, day: '2026-12-26', tries: 1 })
  })
  it('AC-20701.3: 14일 안에 청구 탭을 썼을 때만, AC-20701.4: 하루 다섯 번까지, AC-20701.7: 멈춘 날은 하지 않는다', () => {
    const NOON = new Date(`${TODAY}T12:00:00+09:00`)
    expect(usedLately({}, TODAY)).toBe(false)
    expect(usedLately({ used: '2026-12-11' }, TODAY)).toBe(true)
    expect(usedLately({ used: '2026-12-10' }, TODAY)).toBe(false)
    expect(mayStart({}, TODAY, NOON)).toBe(true)
    expect(mayStart({ day: TODAY, tries: MAX_TRIES - 1 }, TODAY, NOON)).toBe(true)
    expect(mayStart({ day: TODAY, tries: MAX_TRIES }, TODAY, NOON)).toBe(false)
    expect(mayStart({ day: '2026-12-24', tries: MAX_TRIES, off: true }, TODAY, NOON)).toBe(true)
    expect(mayStart({ day: TODAY, off: true }, TODAY, NOON)).toBe(false)
  })
  it('AC-20701.8: 밤 11시 45분부터 자정까지는 시작하지 않는다', () => {
    expect(mayStart({}, '2026-12-25', new Date('2026-12-25T23:44:00+09:00'))).toBe(true)
    expect(mayStart({}, '2026-12-25', new Date('2026-12-25T23:46:00+09:00'))).toBe(false)
    expect(mayStart({}, '2026-12-26', new Date('2026-12-26T00:00:00+09:00'))).toBe(true)
  })

  it('AC-20705.2: 이 창과 다른 창에서 바뀌면 알린다', () => {
    const seen = vi.fn()
    const stop = subscribeMemo(seen)
    writeDay(USER, TODAY, { fix: 1 })
    expect(seen).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new StorageEvent('storage', { key: slotOf(USER) }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'other' }))
    expect(seen).toHaveBeenCalledTimes(2)
    stop()
    writeDay(USER, TODAY, { fix: 2 })
    expect(seen).toHaveBeenCalledTimes(2)
  })
  it('AC-20707.1: 저장소가 막혀 있어도 던지지 않는다', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('막힘') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('막힘') })
    expect(readMemo(USER)).toEqual({})
    expect(() => writeUsed(USER, TODAY)).not.toThrow()
    expect(() => writeDay(USER, TODAY, { tries: 1 })).not.toThrow()
  })
})
