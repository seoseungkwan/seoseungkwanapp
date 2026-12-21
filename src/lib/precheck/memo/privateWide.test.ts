import { describe, expect, it } from 'vitest'
import { personalHit, personalTest } from './learn'

// 지어낸 번호만 쓴다(privacy-wide REQ-17902)
const WIDE = [
  ['빈칸으로 나눈 전화', '연락 010 1234 5678'],
  ['점으로 나눈 전화', '010.1234.5678'],
  ['외국인번호', '900101-5123456'],
  ['빈칸으로 나눈 주민번호', '900101 1234567'],
  ['전각 숫자 전화', '０１０-１２３４-５６７８'],
] as const
const KEPT = ['연락 010-1234-5678', '01012345678', '02-123-4567', '900101-1234567', '9001011234567', 'a.b@clinic.kr'] as const
const PLAIN = ['요추부 압통으로 C-arm guide하에 Rt L4-5 SNRB 1회차 시행함', '2026.12.21 재진', 'PDRN 2cc 1.5', 'L4,5,S1'] as const

describe('AC-17902.1: 메모 학습 글은 넓은 개인정보 모양도 거른다', () => {
  it.each(WIDE)('AC-17902.1: %s(%s)는 개인정보 글이다', (_name, text) => {
    expect(personalHit(text, [])).toBe(true)
    expect(personalTest(['홍길동'])(`MBB ${text}`)).toBe(true)
  })
  it.each(KEPT)('AC-17902.1: 지금 걸리던 %s는 그대로 걸린다', (text) => {
    expect(personalHit(text, [])).toBe(true)
  })
  it('AC-17902.1: 환자 이름 · 차트번호도 그대로 걸린다', () => {
    expect(personalHit('홍 길동 MBB', ['홍길동'])).toBe(true)
    expect(personalHit('차트 12345 MBB', ['12345'])).toBe(true)
  })
})

describe('AC-17902.2: 개인정보가 아닌 메모 글은 지금처럼 통과한다', () => {
  it.each(PLAIN)('AC-17902.2: %s는 개인정보 글이 아니다', (text) => {
    expect(personalHit(text, ['홍길동', '12345'])).toBe(false)
  })
})
