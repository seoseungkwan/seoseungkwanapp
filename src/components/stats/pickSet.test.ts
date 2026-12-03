import { describe, expect, it } from 'vitest'
import { pickSetOf } from './pickSet'
import { GROUP_KEY, groupKey } from './treatmentView'

// 고른 처방 묶음(rx-month-once REQ-4302 AC-4302.5). 코드·이름은 모두 지어낸 값이다
const pick = (code: string, name = '가짜 처방') => ({ code, name })

describe('AC-4302.5 pickSetOf', () => {
  it('AC-4302.5: 고른 처방이 없으면 null', () => {
    expect(pickSetOf([])).toBeNull()
  })

  it('AC-4302.5: codes = codeKey(대문자)·겹침 뺌·글자 차례, key = groupKey(codes)(빼는 처방·조건 없음)', () => {
    const set = pickSetOf([pick('mm101'), pick('AA154'), pick('D1001')])
    expect(set).toEqual({ key: groupKey(['AA154', 'D1001', 'MM101']), codes: ['AA154', 'D1001', 'MM101'] })
    expect(set!.key).toMatch(GROUP_KEY)
  })

  it('AC-4302.5: 차례·대소문자·겹침이 달라도 같은 key·codes', () => {
    const one = pickSetOf([pick('AA154'), pick('MM101')])
    const other = pickSetOf([pick('mm101'), pick('aa154'), pick('MM101', '같은 코드 다른 이름')])
    expect(other).toEqual(one)
    expect(other!.codes).toEqual(['AA154', 'MM101'])
  })

  it('AC-4302.5: 처방 하나면 그 코드 하나의 묶음', () => {
    expect(pickSetOf([pick('d1001')])).toEqual({ key: groupKey(['D1001']), codes: ['D1001'] })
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
