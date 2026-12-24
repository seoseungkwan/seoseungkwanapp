import { describe, expect, it } from 'vitest'
import type { PhoneRx } from '@/types/phoneMemo'
import { pickByCode } from './codes'

// 폰 목록 거르기(specs/phone-memo REQ-19121). 코드 · 이름은 지어낸 값이다
const rx = (code: string, name: string): PhoneRx => ({ ...(code ? { code } : {}), name, qty: 1, benefit: true })
const block = rx('LA358', '신경차단술')
const sono = rx('EB422', '초음파')
const heat = rx('MM015', '표층열')
const people = [
  { id: 'a', rx: [block, block, heat] },
  { id: 'b', rx: [heat, rx('LA357', '신경차단술 천추')] },
  { id: 'c', rx: [block, sono, heat] },
  { id: 'd', rx: [] },
]
const none = { code: null, typed: '' }
const ids = (list: readonly { id: string }[]) => list.map(({ id }) => id).join('')

describe('REQ-19121 처방코드로 거르기', () => {
  it('AC-19121.1 처방코드마다 그 처방이 있는 사람을 한 번씩 세어, 많은 차례 · 같으면 코드 차례로 준다', () => {
    const { codes, shown, on, picked } = pickByCode(people, none)
    expect(codes).toEqual([
      { code: 'MM015', name: '표층열', count: 3 },
      { code: 'LA358', name: '신경차단술', count: 2 },
      { code: 'EB422', name: '초음파', count: 1 },
      { code: 'LA357', name: '신경차단술 천추', count: 1 },
    ])
    expect(shown).toEqual(people)
    expect(on).toBe(false)
    expect(picked).toBeNull()
  })

  it.each([
    ['la 35', ['LA358', 'LA357'], 'abc'],
    ['LA358', ['LA358'], 'ac'],
    ['신경차단술천추', ['LA357'], 'b'],
    ['초음파', ['EB422'], 'c'],
    ['도수', [], ''],
  ])('AC-19121.2 "%s"을 적으면 대소문자 · 빈칸에 상관없이 코드나 이름에 그 글이 든 칩과 그 처방이 있는 사람만 준다', (typed, codes, shown) => {
    const picked = pickByCode(people, { code: null, typed })
    expect(picked.codes.map(({ code }) => code)).toEqual(codes)
    expect(ids(picked.shown)).toBe(shown)
    expect(picked.on).toBe(true)
  })

  it('AC-19121.2 빈칸만 적은 것은 거르기가 아니다', () => {
    expect(pickByCode(people, { code: null, typed: '  ' })).toMatchObject({ on: false, shown: people })
  })

  it('AC-19121.3 코드를 고르면 바로 그 코드가 있는 사람만 준다. 적은 글이 남아 있으면 칩은 그 글이 든 것만이다', () => {
    const picked = pickByCode(people, { code: 'LA358', typed: 'LA35' })
    expect(ids(picked.shown)).toBe('ac')
    expect(picked.codes.map(({ code }) => code)).toEqual(['LA358', 'LA357'])
    expect(picked.picked).toEqual({ code: 'LA358', name: '신경차단술', count: 2 })
  })

  it('AC-19121.5 적은 글이 처방코드 하나로 모이면 그 코드이고, 여럿이면 없다', () => {
    expect(pickByCode(people, { code: null, typed: 'la358' }).picked?.code).toBe('LA358')
    expect(pickByCode(people, { code: null, typed: '신경' }).picked).toBeNull()
  })

  it('AC-19121.8 코드 칸이 없는 옛 PC의 목록은 칩이 없고 이름으로만 거른다', () => {
    const old = [{ id: 'a', rx: [rx('', '신경차단술')] }, { id: 'b', rx: [rx('', '표층열')] }]
    expect(pickByCode(old, none)).toMatchObject({ codes: [], shown: old, on: false })
    expect(pickByCode(old, { code: null, typed: '신경 차단' })).toMatchObject({ codes: [], shown: [old[0]], picked: null, on: true })
  })

  it('AC-19121.5 코드 하나로 모여 보여도 그 코드 없이 이름만 맞는 사람이 섞이면 적은 글로 둔다', () => {
    const mixed = [{ id: 'a', rx: [block] }, { id: 'b', rx: [rx('', '신경차단술')] }]
    const picked = pickByCode(mixed, { code: null, typed: '신경차단술' })
    expect(ids(picked.shown)).toBe('ab')
    expect(picked.picked).toBeNull()
  })
})
