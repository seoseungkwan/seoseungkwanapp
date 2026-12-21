import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { memoProblem } from './ai'
import { BLANK_GUIDE, checkGuide } from './guide'
import { subjectProblem } from './guideDrawing'
import { isPrivateText } from './private'

// 지어낸 번호만 쓴다(privacy-wide REQ-17901)
const WIDE = [
  ['나눔표 앞뒤 빈칸 전화', '010 - 1234 - 5678'],
  ['구역번호 괄호', '(02)123-4567'],
  ['+82 전화', '+82 10-1234-5678'],
  ['붙임표 하나 전화', '010-12345678'],
  ['전각 숫자 전화', '０１０-１２３４-５６７８'],
  ['빈칸으로 나눈 주민번호', '900101 1234567'],
  ['점으로 나눈 주민번호', '900101.1234567'],
] as const
const NARROW = ['010-1234-5678', '900101-1234567', 'a.b@clinic.kr'] as const
const PLAIN = ['2026.12.21', '09:00-18:00', '1588-1234', '월~금 오전 9시', '643501250'] as const

describe('AC-17901.1: 서식 AI 글은 넓은 개인정보 모양도 막는다', () => {
  it.each(WIDE)('AC-17901.1: %s(%s)는 개인정보 글이다', (_name, text) => {
    expect(isPrivateText(text)).toBe(true)
  })
  it.each(NARROW)('AC-17901.1: 지금 막던 %s도 그대로 막는다', (text) => {
    expect(isPrivateText(text)).toBe(true)
  })
  it.each(WIDE)('AC-17901.1: 휴진 안내 AI로 보낼 글 — %s면 보내지 않는다(memoProblem)', (_name, text) => {
    expect(memoProblem(`12월 24일 휴진 ${text}`)).toBe(true)
  })
  it.each(WIDE)('AC-17901.1: AI 그림의 그릴 것 — %s면 보내지 않는다(subjectProblem)', (_name, text) => {
    expect(subjectProblem(text)).toBe(true)
  })
  it.each(WIDE)('AC-17901.1: 환자 안내문 줄 — %s면 지금 좁은 모양과 같은 까닭 글', (_name, text) => {
    const narrow = checkGuide({ ...BLANK_GUIDE, lines: [{ text: '010-1234-5678', em: '' }] }).line0
    expect(narrow).toBe('전화번호·주민번호·메일 주소 모양은 넣을 수 없어요')
    expect(checkGuide({ ...BLANK_GUIDE, lines: [{ text, em: '' }] }).line0).toBe(narrow)
  })
  it('AC-17901.1: lib/forms에서 개인정보 모양을 보는 다섯 파일은 isPrivateText 한 곳으로 본다', () => {
    for (const name of ['ai.ts', 'notice.ts', 'guide.ts', 'guideAi.ts', 'guideDrawing.ts']) {
      const source = readFileSync(join(__dirname, name), 'utf8')
      expect(source, name).not.toMatch(/\bhasPrivateShape\b/)
      expect(source, name).toMatch(/import \{ isPrivateText \} from '\.\/private'/)
    }
  })
})

describe('AC-17901.2: 개인정보가 아닌 글은 지금처럼 통과한다', () => {
  it.each(PLAIN)('AC-17901.2: %s는 개인정보 글이 아니다', (text) => {
    expect(isPrivateText(text)).toBe(false)
    expect(memoProblem(`진료 ${text}`)).toBe(false)
    expect(subjectProblem(text)).toBe(false)
  })
})
