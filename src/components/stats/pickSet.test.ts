import { describe, expect, it } from 'vitest'
import { PICK_KEY_MARK, pickKeyOf, pickSetOf } from './pickSet'
import { GROUP_KEY, groupKey } from './treatmentView'

// 고른 처방 묶음(rx-month-once REQ-4302 AC-4302.5). 코드·이름은 모두 지어낸 값이다
const pick = (code: string, name = '가짜 처방') => ({ code, name })

describe('AC-4302.5 pickSetOf', () => {
  it('AC-4302.5: 고른 처방이 없으면 null', () => {
    expect(pickSetOf([])).toBeNull()
  })

  it('AC-4302.5·AC-2303.2: codes = codeKey(대문자)·겹침 뺌·글자 차례, key = pickKeyOf(codes)(판 2 열쇠)', () => {
    const set = pickSetOf([pick('mm101'), pick('AA154'), pick('D1001')])
    expect(set).toEqual({ key: pickKeyOf(['AA154', 'D1001', 'MM101']), codes: ['AA154', 'D1001', 'MM101'] })
    expect(set!.key).toMatch(GROUP_KEY)
  })

  it('AC-4302.5: 차례·대소문자·겹침이 달라도 같은 key·codes', () => {
    const one = pickSetOf([pick('AA154'), pick('MM101')])
    const other = pickSetOf([pick('mm101'), pick('aa154'), pick('MM101', '같은 코드 다른 이름')])
    expect(other).toEqual(one)
    expect(other!.codes).toEqual(['AA154', 'MM101'])
  })

  it('AC-4302.5·AC-2303.2: 처방 하나면 그 코드 하나의 묶음(key = pickKeyOf)', () => {
    expect(pickSetOf([pick('d1001')])).toEqual({ key: pickKeyOf(['D1001']), codes: ['D1001'] })
  })

  it('AC-4302.5: 고른 처방이 다르면 key가 다르다', () => {
    expect(pickSetOf([pick('AA154')])!.key).not.toBe(pickSetOf([pick('AA154'), pick('MM101')])!.key)
  })

  it('AC-4302.5: 이름 등 다른 칸은 싣지 않고, 넣은 목록을 바꾸지 않는다(codes는 새 배열)', () => {
    const picks = [pick('mm101', '가짜 도수'), pick('AA154', '가짜 처치')]
    const before = structuredClone(picks)
    const set = pickSetOf(picks)!
    expect(Object.keys(set).sort()).toEqual(['codes', 'key'])
    set.codes.push('ZZ999')
    expect(picks).toEqual(before)
    expect(pickSetOf(picks)!.codes).toEqual(['AA154', 'MM101'])
  })
})

// 고른 처방 열쇠 판 2(rx-once-doctor REQ-2303). 이 기능 전 열쇠(코드만의 groupKey)와 달라 저절로 올리기가 한 번 다시 센다
describe('AC-2303.1 pickKeyOf · AC-2303.2 pickSetOf 열쇠', () => {
  it('AC-2303.1: 판 표시는 처방 코드에 없는 글자 #로 시작하는 #BY-DOCTOR', () => {
    expect(PICK_KEY_MARK).toBe('#BY-DOCTOR')
  })

  it('AC-2303.1: pickKeyOf(codes) = groupKey([...codes, PICK_KEY_MARK]), GROUP_KEY 모양', () => {
    const key = pickKeyOf(['AA154', 'MM101'])
    expect(key).toBe(groupKey(['AA154', 'MM101', PICK_KEY_MARK]))
    expect(key).toMatch(GROUP_KEY)
  })

  it.each<[string, string[]]>([
    ['처방 하나', ['D1001']],
    ['처방 둘', ['AA154', 'MM101']],
    ['처방 셋', ['AA154', 'D1001', 'MM101']],
  ])('AC-2303.1: 같은 코드의 판 1 열쇠 groupKey(codes)와 다르다: %s', (_name, codes) => {
    expect(pickKeyOf(codes)).not.toBe(groupKey(codes))
    expect(pickKeyOf(codes)).toMatch(GROUP_KEY)
  })

  it('AC-2303.1: 차례·대소문자·겹침이 달라도 같은 열쇠', () => {
    const one = pickKeyOf(['AA154', 'MM101'])
    expect(pickKeyOf(['mm101', 'aa154'])).toBe(one)
    expect(pickKeyOf(['MM101', 'AA154', 'mm101'])).toBe(one)
  })

  it('AC-2303.1: 고른 처방이 다르면 열쇠가 다르다', () => {
    expect(pickKeyOf(['AA154'])).not.toBe(pickKeyOf(['AA154', 'MM101']))
  })

  it('AC-2303.1: 넣은 목록을 바꾸지 않는다', () => {
    const codes = ['MM101', 'AA154']
    pickKeyOf(codes)
    expect(codes).toEqual(['MM101', 'AA154'])
  })

  it('AC-2303.2: pickSetOf key = pickKeyOf(codes)이고 판 1 열쇠가 아니다. 고른 처방이 없으면 null 그대로', () => {
    const set = pickSetOf([pick('MM101'), pick('aa154')])!
    expect(set.key).toBe(pickKeyOf(set.codes))
    expect(set.key).not.toBe(groupKey(set.codes))
    expect(pickSetOf([])).toBeNull()
  })
})
