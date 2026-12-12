import { describe, expect, it } from 'vitest'
import { grams, sentences } from './text'

// 글자 묶음과 문장 나누기 (spec mediai design.md 5절)

describe('AC-13003.1 grams: 낱말 안 두 글자 묶음', () => {
  it('AC-13003.1: 전각·대문자를 같은 글자로 보고 문장 부호는 뺀다', () => {
    expect([...grams('ＭＲＩ 검사!').entries()]).toEqual([['mr', 1], ['ri', 1], ['검사', 1]])
    expect(grams('mri검사').has('i검')).toBe(true)
  })

  it('AC-13003.1: 낱말을 넘어 묶지 않고 여러 번 나오면 센다', () => {
    const g = grams('당일 취소, 당일 예약')
    expect(g.get('당일')).toBe(2)
    expect(g.has('일취')).toBe(false)
  })

  it('AC-13003.1: 한 글자 낱말은 그대로 두고 빈 글은 빈 목록이다', () => {
    expect([...grams('약 먹는').keys()]).toEqual(['약', '먹는'])
    expect(grams(' ?! ').size).toBe(0)
  })
})

describe('AC-13003.4 sentences: 원문에 그대로 있는 문장', () => {
  it('AC-13003.4: 마침표와 줄에서 나누고 모두 원문에 그대로 있다', () => {
    const body = '신분증을 확인한다. 없으면 일반 수가로 받는다.\n차액은 14일 안에 돌려준다'
    const got = sentences(body)
    expect(got).toEqual(['신분증을 확인한다.', '없으면 일반 수가로 받는다.', '차액은 14일 안에 돌려준다'])
    for (const s of got) expect(body).toContain(s)
  })

  it('AC-13003.4: 소수점과 차례 번호에서는 자르지 않는다', () => {
    expect(sentences('1. 체온이 37.5도를 넘으면 알린다. 2. 마스크를 준다.')).toEqual(['1. 체온이 37.5도를 넘으면 알린다.', '2. 마스크를 준다.'])
    expect(sentences('가. 문을 잠근다.')).toEqual(['가. 문을 잠근다.'])
  })

  it('AC-13003.4: 표에서 온 줄은 한 줄이 한 문장이고 빈 글은 없다', () => {
    expect(sentences('항목: 도수치료, 값: 8만 원\n\n항목: 주차, 값: 무료')).toEqual(['항목: 도수치료, 값: 8만 원', '항목: 주차, 값: 무료'])
    expect(sentences(' \n ')).toEqual([])
  })
})
