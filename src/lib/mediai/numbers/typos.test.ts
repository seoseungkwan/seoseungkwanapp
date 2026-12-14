import { describe, expect, it } from 'vitest'
import { fromKeys, mend, namesOf } from './typos'
import type { AskHospital } from './types'

// 오타 고쳐 읽기(spec mediai-numbers AC-13401.10). 자모 하나만 다른 아는 말로 바꾼다. 병원 이름은 지어낸 것이다

const NAMES = ['하이튼튼', '물금바른']
/** 못 알아들은 말 하나가 글 전체일 때 */
const fix = (word: string, names: readonly string[] = NAMES) => mend(word, [{ at: 0, word }], names)

describe('AC-13401.10: 자모 하나만 다른 아는 말로 바꾼다', () => {
  it.each([
    ['신한', '신환', '신한', '신환'],
    ['매충', '매출', '매충', '매출'],
    ['환쟈', '환자', '환쟈', '환자'],
    ['지난댤', '지난달', '지난댤', '지난달'],
    ['지냔달', '지난달', '지냔달', '지난달'],
    ['어쟤', '어제', '어쟤', '어제'],
    // 붙여 쓴 글 속에서도 그 자리만
    ['신한수좀', '신환수좀', '신한', '신환'],
    ['각병언', '각병원', '병언', '병원'],
    ['병언별', '병원별', '병언', '병원'],
    ['우리병언', '우리병원', '병언', '병원'],
    // 병원 이름은 긴 것부터 맞춘다
    ['하이튼튠', '하이튼튼', '하이튼튠', '하이튼튼'],
    ['물금바룬은', '물금바른은', '물금바룬', '물금바른'],
  ])('AC-13401.10: %s', (word, text, from, to) => {
    expect(fix(word)).toEqual({ text, heard: [{ from, to }] })
  })

  it('AC-13401.10: 글자 수가 다르거나 자모가 둘 넘게 다르거나 한 글자뿐이면 두지 않는다', () => {
    for (const word of ['신', '심한', '산한', '매', '환자분', '도수', '초음파', '신규']) expect(fix(word), word).toBeNull()
  })

  it('AC-13401.10: 낱말일 수 없게 길게 이어진 글은 견주지 않는다', () => {
    expect(fix('가'.repeat(27) + '매충')).not.toBeNull()
    expect(fix('가'.repeat(40) + '매충')).toBeNull()
  })

  it('AC-14702.1: 다른 낱말 속에 든 글자는 신환 · 초진 · 재진으로 바꾸지 않는다', () => {
    for (const word of ['임신한', '임신한환자', '임신한수', '조신한', '참신한', '당신한', '물금임신한']) expect(fix(word), word).toBeNull()
    expect(mend('지난달 임신한 환자 몇 명', [{ at: 4, word: '임신한' }], NAMES)).toBeNull()
  })

  it.each([
    ['신한수좀', '신환수좀'],
    ['90일초잔', '90일초진'],
    ['총신한', '총신환'],
    ['전체신한', '전체신환'],
    ['오늘의신한', '오늘의신환'],
    ['매출이랑신한', '매출이랑신환'],
    ['매출하고신한', '매출하고신환'],
    ['병원별신한', '병원별신환'],
    // 병원 이름 조각은 두 글자부터
    ['하이튼튼신한', '하이튼튼신환'],
    ['물금신한', '물금신환'],
    ['바른신한', '바른신환'],
    ['튼튼신한', '튼튼신환'],
  ])('AC-14702.2: 앞에 붙은 말이 아는 말이면 고친다 — %s', (word, text) => {
    expect(fix(word)?.text).toBe(text)
  })

  it('AC-13401.10: 맞는 말이 둘이면 바꾸지 않는다', () => {
    expect(fix('가나', ['가다', '가라'])).toBeNull()
    expect(fix('가나', ['가다'])).toEqual({ text: '가다', heard: [{ from: '가나', to: '가다' }] })
  })

  it('AC-13401.10: 뜻이 있는 다른 말은 바꾸지 않는다', () => {
    const real =
      '언제 이제 매일 매달 매주 매년 내일 모레 환불 한자 환아 재직 재질 자진 내진 대진 촉진 추진 오진 소진 신청 신고 신구 신관 작은 오는 학년 오해 영원 별원 개원 대원 위원 요원 전원 전일 전치 전제 이날 지난날 그저 점수 정수 접시 항문 반문 혼자 순환 퇴근 억제 엄마 설마 하부 대출 배출 매진 병명 병가 재원 포진 이탈 장년 깨진 매물 그게 어케 어데 올래 몇병 대출액 배출액 노원 해원 예원 명원 평원 태원 채원 민규 해진 호진 강병원 곽병원 박병원 모은'.split(' ')
    for (const word of real) expect(fix(word), word).toBeNull()
  })

  it('AC-13401.10: 글 속 다른 자리는 그대로 두고 말마다 한 자리씩 바꾼다', () => {
    const text = '어쟤 신한 몇 명'
    expect(mend(text, [{ at: 0, word: '어쟤' }, { at: 3, word: '신한' }], NAMES)).toEqual({ text: '어제 신환 몇 명', heard: [{ from: '어쟤', to: '어제' }, { from: '신한', to: '신환' }] })
    expect(mend('어제 도수', [{ at: 3, word: '도수' }], NAMES)).toBeNull()
  })
})

describe('AC-13401.10: 한/영을 바꾸지 않고 친 글', () => {
  it.each([
    ['djwp tlsghks', '어제 신환'],
    ['wlsksekf aocnf djfak', '지난달 매출 얼마'],
    ['12dnjf 3dlf ghkswk?', '12월 3일 환자?'],
    ['Rkr eho', '깍 돼'],
    ['rkqtdms djqt', '값은 없'],
    // 온전한 글자가 되지 않으면 한글을 친 것이 아니다
    ['MRI', null],
    ['CT', null],
    ['hello', null],
  ])('AC-13401.10: %s', (keys, text) => {
    expect(fromKeys(keys)).toBe(text)
  })

  it('AC-13401.10: 겹받침과 겹모음 · 받침이 다음 글자로 넘어가는 자리', () => {
    expect(fromKeys('rhksfl')).toBe('관리')
    expect(fromKeys('ekfr')).toBe('닭')
    expect(fromKeys('ekfrdms')).toBe('닭은')
    expect(fromKeys('djqtdj')).toBe('없어')
    expect(fromKeys('dhkTdj')).toBe('왔어')
    expect(fromKeys('eotjr')).toBe('대석')
  })

  it('AC-13401.10: 못 알아들은 영문 낱말만 바꾼다', () => {
    expect(mend('어제 tlsghks 몇 명', [{ at: 3, word: 'tlsghks' }], NAMES)).toEqual({ text: '어제 신환 몇 명', heard: [{ from: 'tlsghks', to: '신환' }] })
    expect(mend('어제 MRI 몇 건', [{ at: 3, word: 'MRI' }], NAMES)).toBeNull()
  })
})

describe('AC-13401.10: 병원 이름 조각', () => {
  const of = (name: string): AskHospital => ({ id: name, name, mine: false })

  it('AC-13401.10: 진료과와 병원 글자를 뺀 이름의 앞에서부터 세 글자 이상이다(두 글자는 다른 말과 겹친다)', () => {
    const names = namesOf([of('물금바른정형외과의원')])
    expect([...names].sort()).toEqual(['물금바', '물금바른'].sort())
    expect(namesOf([of('가의원')])).toEqual([])
  })
})

describe('AC-13501.9: 통계 말까지 견줘 고칠 때', () => {
  const MORE = { known: ['요일별', '시간대별'], counted: ['도수'], real: ['도시'] }
  const at = (text: string, word: string) => mend(text, [{ at: text.indexOf(word), word }], NAMES, MORE)

  it('AC-13501.9: 더한 말은 주었을 때만 견준다', () => {
    expect(at('요일뵬 매출', '요일뵬')).toEqual({ text: '요일별 매출', heard: [{ from: '요일뵬', to: '요일별' }] })
    expect(fix('요일뵬')).toBeNull()
  })
  it('AC-13501.9: 두 글자 치료 말은 바로 뒤에 세는 말이 있을 때만 고친다', () => {
    expect(at('지난달 도슈 몇 건', '도슈')?.text).toBe('지난달 도수 몇 건')
    expect(at('도슈 10월 매출', '도슈')).toBeNull()
    expect(at('도슈의원 몇 건', '도슈')).toBeNull()
  })
  it('AC-13501.9: 뒤에 병원이 붙은 글은 이름이고, 뜻이 있는 말은 고치지 않는다', () => {
    expect(at('시간돼별의원 10월 매출', '시간돼별')).toBeNull()
    expect(at('요일뵬병원 매출', '요일뵬')).toBeNull()
    expect(at('도시 몇 건', '도시')).toBeNull()
  })
})
