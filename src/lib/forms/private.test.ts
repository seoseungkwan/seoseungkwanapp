import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { sheetProblem } from '@/lib/inventory/ai'
import { cardsFromAnswer, memoProblem } from './ai'
import { wordsProblem } from './background'
import { guideFromAnswer } from './guideAi'
import { subjectProblem } from './guideDrawing'
import { isPrivateText } from './private'

// 지어낸 번호만 쓴다(privacy-wide REQ-17901)
const WIDE = [
  ['빈칸으로 나눈 전화', '010 1234 5678'],
  ['나눔표 앞뒤 빈칸 전화', '010 - 1234 - 5678'],
  ['점으로 나눈 전화', '010.1234.5678'],
  ['구역번호 괄호', '(02)123-4567'],
  ['닫는 괄호만', '055)123-4567'],
  ['지역 번호 빈칸', '055 123 4567'],
  ['050 번호', '0505-123-4567'],
  ['+82 전화', '+82 10-1234-5678'],
  ['붙임표 하나 전화', '010-12345678'],
  ['탭으로 나눈 전화', '010\t1234\t5678'],
  ['전각 숫자 전화', '０１０-１２３４-５６７８'],
  ['빈칸으로 나눈 주민번호', '900101 1234567'],
  ['점으로 나눈 주민번호', '900101.1234567'],
  ['줄표 앞뒤를 띄운 주민번호', '900101 - 1234567'],
] as const
const NARROW = ['010-1234-5678', '01012345678', '900101-1234567', '9001011234567', 'a.b@clinic.kr'] as const
const PLAIN = ['2026.12.21', '09:00-18:00', '1588-1234', '월~금 오전 9시', '643501250', '052300041', '가상정(051234567) 1정', '12월 24일 휴진', '12.05 0900 - 1800', '12.02 0900 - 1800', '2026-12-02 1000 - 1300', '09:00 1500 - 3000원'] as const
const cardAnswer = (name: string) => JSON.stringify({ cards: [{ year: null, month: 12, day: 24, endMonth: null, endDay: null, name, status: '휴진' }] })

describe('AC-17901.1: 바깥 AI로 보내고 받는 서식 글은 넓은 개인정보 모양도 막는다', () => {
  it.each(WIDE)('AC-17901.1: %s(%s)는 개인정보 글이다', (_name, text) => {
    expect(isPrivateText(text)).toBe(true)
  })
  it.each(NARROW)('AC-17901.1: 지금 막던 %s도 그대로 막는다', (text) => {
    expect(isPrivateText(text)).toBe(true)
  })
  it.each(WIDE)('AC-17901.1: 휴진 안내 · 환자 안내문 메모 — %s면 보내지 않는다(memoProblem)', (_name, text) => {
    expect(memoProblem(`12월 24일 휴진 ${text}`)).toBe(true)
  })
  it.each(WIDE)('AC-17901.1: AI 그림의 그릴 것 · AI 배경 말 — %s면 보내지 않는다', (_name, text) => {
    expect(subjectProblem(text)).toBe(true)
    expect(wordsProblem(text.replace(/\t/g, ' '))).toBe(true)
  })
  it.each(WIDE)('AC-17901.1: 재고 엑셀 칸 — %s가 든 칸이 있으면 보내지 않는다(sheetProblem)', (_name, text) => {
    expect(sheetProblem(['품명', '연락처'], [['가상정', text.replace(/\t/g, ' ')]])).toBe(true)
  })
  it.each(WIDE)('AC-17901.1: 휴진 안내 AI 답에 %s가 있으면 지금 좁은 모양과 같은 오류', (_name, text) => {
    expect(cardsFromAnswer(cardAnswer('정기 휴진'), '2026-12-01').ok).toBe(true)
    expect(cardsFromAnswer(cardAnswer('010-1234-5678'), '2026-12-01')).toEqual({ ok: false, code: 'E-AI-FAILED' })
    expect(cardsFromAnswer(cardAnswer(text), '2026-12-01')).toEqual({ ok: false, code: 'E-AI-FAILED' })
  })
  it('AC-17901.1: 환자 안내문 AI 답에 넓은 모양이 있으면 좁은 모양과 같은 결과', () => {
    const answer = (line: string) =>
      JSON.stringify({ tag: '안내', subtitle: '', big1: '주사', big2: '안내', firstSmall: false, boxTop: '', boxBottom: '', picture: 'none', bandTitle: '', mark: 'check', lines: [{ text: line, em: '' }], note: '' })
    expect(guideFromAnswer(answer('문의는 데스크로'), '문의는 데스크로').ok).toBe(true)
    const narrow = guideFromAnswer(answer('문의 010-1234-5678'), '문의 010-1234-5678')
    expect(narrow.ok).toBe(false)
    expect(guideFromAnswer(answer('문의 (02)123-4567'), '문의 (02)123-4567')).toEqual(narrow)
  })
  it('AC-17901.1: 보내고 받는 글을 보는 세 파일은 isPrivateText 한 곳으로 본다', () => {
    for (const name of ['ai.ts', 'guideAi.ts', 'guideDrawing.ts']) {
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
    expect(sheetProblem(['품명', '코드'], [[text, text]])).toBe(false)
  })
})

describe('AC-17901.3: 저장한 서식 칸 검사와 청구메모 학습 검사는 그대로다', () => {
  it('AC-17901.3: notice.ts · guide.ts는 hasPrivateShape를, learn.ts는 자기 정규식을 그대로 쓴다', () => {
    for (const name of ['notice.ts', 'guide.ts']) {
      const source = readFileSync(join(__dirname, name), 'utf8')
      expect(source, name).toMatch(/import \{ hasPrivateShape \} from '@\/lib\/payload\/validate'/)
      expect(source, name).not.toMatch(/\bisPrivateText\b/)
    }
    const learn = readFileSync(join(__dirname, '../precheck/memo/learn.ts'), 'utf8')
    expect(learn).not.toMatch(/privacyProblem|isPrivateText/)
  })
})
