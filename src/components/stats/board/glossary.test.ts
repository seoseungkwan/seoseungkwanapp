import { describe, expect, it } from 'vitest'
import { GLOSSARY, termTip } from './glossary'

// 낱말 뜻 목록(stats-board REQ-10031, design.md §16): 범례 · 표 머리 · 네 칸 이름 · 가로 막대 이름이 목록 낱말이면 '{낱말}: {뜻}' 글 상자를 띄운다.
// 뜻 글은 AC-10031.2 그대로다. 순수 모듈(화면 · 환자 자료 없음)

const WORDS: Readonly<Record<string, string>> = {
  신환: "비트 접수에 '신환'으로 표시된 내원이에요.",
  '90일초진': '예전에 왔던 환자가 90일 넘게 지나 다시 와서 비트 접수에 초진으로 표시된 내원이에요.',
  재진: '신환 · 90일초진이 아닌 내원이에요.',
  내원: '비트 외래 접수 한 건이에요.',
  '한 번 평균 진료비': '매출을 내원 건수로 나눈 값이에요.',
  공단부담: '급여 가운데 건강보험공단이 내는 금액이에요.',
  본인부담: '급여 가운데 환자가 낸 금액이에요.',
  급여: '공단부담금과 급여 본인부담금을 더한 금액이에요.',
  비급여: '보험이 안 되는 항목의 금액이에요.',
  기타: '급여 · 비급여에 들지 않는 금액이에요.',
  '한 번만 온 신환': '첫 내원 뒤 다음 달 말까지 다시 오지 않은 신환이에요.',
  '다니는 환자': '최근 90일 안에 한 번이라도 온 환자예요.',
  '끊긴 환자': '90일 넘게 안 온 환자예요.',
  '그 밖 처방': '처방 묶음에 들지 않은 처방 코드예요.',
}

describe('AC-10031.2: 낱말 뜻 목록', () => {
  it('AC-10031.2: 낱말 열넷과 뜻 글이 명세 그대로다', () => {
    expect(GLOSSARY).toEqual(WORDS)
    expect(Object.keys(GLOSSARY)).toHaveLength(14)
  })

  it('AC-10031.2: termTip은 목록 낱말이면 "{낱말}: {뜻}"이다', () => {
    for (const [word, meaning] of Object.entries(WORDS)) expect(termTip(word), word).toBe(`${word}: ${meaning}`)
  })

  it('AC-10031.2: termTip은 뒤 " (…)"를 빼고 견준다(표 머리 "신환 (명)" · "내원 (건)")', () => {
    expect(termTip('신환 (명)')).toBe(`신환: ${WORDS['신환']}`)
    expect(termTip('재진 (건)')).toBe(`재진: ${WORDS['재진']}`)
    expect(termTip('내원 (건)')).toBe(`내원: ${WORDS['내원']}`)
    expect(termTip('한 번만 온 신환 (명)')).toBe(`한 번만 온 신환: ${WORDS['한 번만 온 신환']}`)
  })

  it('AC-10031.2: 목록에 없는 글이면 null이다(낱말을 품기만 한 글 · 앞에 붙은 괄호 · 빈 글도)', () => {
    for (const text of ['도수치료', '신환 수', '신환 비율', '재진 (건) 합계', '(명)', '', '매출', '물리치료만']) expect(termTip(text), text).toBeNull()
  })

  it('AC-10031.2: 객체 기본 이름(constructor · toString)은 낱말이 아니다', () => {
    expect(termTip('constructor')).toBeNull()
    expect(termTip('toString')).toBeNull()
  })
})
