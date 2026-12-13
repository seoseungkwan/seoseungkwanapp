import { describe, expect, it } from 'vitest'
import { fromKeys, KNOWN, mend, namesOf } from './typos'
import type { AskHospital } from './types'

// 오타 고쳐 읽기(spec mediai-numbers AC-13401.10). 자모 하나만 다른 아는 말로 바꾼다. 병원 이름은 지어낸 것이다

/** 앱이 쓰는 목록 그대로에 병원 이름 조각을 더한 것 */
const ALL = [...KNOWN, '하이튼튼', '물금바른']
/** 못 알아들은 말 하나가 글 전체일 때 */
const fix = (word: string, known: readonly string[] = ALL) => mend(word, [{ at: 0, word }], known)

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
    ['각병언', '각병원', '각병언', '각병원'],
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

  it('AC-13401.10: 맞는 말이 둘이면 바꾸지 않는다', () => {
    expect(fix('가나', ['가다', '가라'])).toBeNull()
    expect(fix('가나', ['가다'])).toEqual({ text: '가다', heard: [{ from: '가나', to: '가다' }] })
  })

  it('AC-13401.10: 뜻이 있는 다른 말은 바꾸지 않는다', () => {
    const real =
      '언제 이제 매일 매달 매주 매년 내일 모레 환불 한자 환아 재직 재질 자진 내진 대진 촉진 추진 오진 소진 신청 신고 신구 신관 작은 오는 학년 오해 영원 별원 개원 대원 위원 요원 전원 전일 전치 전제 이날 지난날 그저 점수 정수 접시 항문 반문 혼자 순환 퇴근 억제 엄마 설마 하부 대출 배출 매진 병명 병가 재원 포진 이탈 장년 깨진 매물'.split(' ')
    for (const word of real) expect(fix(word), word).toBeNull()
  })

  it('AC-13401.10: 글 속 다른 자리는 그대로 두고 말마다 한 자리씩 바꾼다', () => {
    const text = '어쟤 신한 몇 명'
    expect(mend(text, [{ at: 0, word: '어쟤' }, { at: 3, word: '신한' }], ALL)).toEqual({ text: '어제 신환 몇 명', heard: [{ from: '어쟤', to: '어제' }, { from: '신한', to: '신환' }] })
    expect(mend('어제 도수', [{ at: 3, word: '도수' }], ALL)).toBeNull()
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
    expect(mend('어제 tlsghks 몇 명', [{ at: 3, word: 'tlsghks' }], ALL)).toEqual({ text: '어제 신환 몇 명', heard: [{ from: 'tlsghks', to: '신환' }] })
    expect(mend('어제 MRI 몇 건', [{ at: 3, word: 'MRI' }], ALL)).toBeNull()
  })
})

describe('AC-13401.10: 병원 이름 조각', () => {
  const of = (name: string): AskHospital => ({ id: name, name, mine: false })

  it('AC-13401.10: 진료과와 병원 글자를 뺀 이름의 세 글자 이상 조각이다(두 글자는 다른 말과 겹친다)', () => {
    const names = namesOf([of('물금바른정형외과의원')])
    expect([...names].sort()).toEqual(['금바른', '물금바', '물금바른'].sort())
    expect(namesOf([of('가의원')])).toEqual([])
  })
})
