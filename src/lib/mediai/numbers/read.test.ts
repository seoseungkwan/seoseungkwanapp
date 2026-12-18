import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isHello, readNumbers, WHATS } from './read'
import type { AskHospital, Metric, Why } from './types'

// 질문 읽기(spec mediai-numbers REQ-13401). 병원 이름은 모두 지어낸 것이다. 오늘은 2026-12-13 일요일

const TODAY = '2026-12-13'
const MINE: AskHospital = { id: null, name: '하이튼튼정형외과의원', mine: true }
const A: AskHospital = { id: 'a', name: '하이튼튼정형외과의원', mine: true }
const B: AskHospital = { id: 'b', name: '물금바른정형외과의원', mine: false }
const C: AskHospital = { id: 'c', name: '양산 새길 척추관절 정형외과', mine: false }
const D: AskHospital = { id: 'd', name: '물금새길내과의원', mine: false }
const ALL = [A, B, C, D]

const owner = (text: string, today = TODAY) => readNumbers(text, { today, hospitals: [MINE] })
const admin = (text: string, hospitals = ALL, today = TODAY) => readNumbers(text, { today, hospitals })
const ask = (hospitals: AskHospital[], metrics: Metric[], from: string, to = from) => ({ kind: 'ask', hospitals, metrics, range: { from, to } })
/** why = 통계 묻기(mediai-stats)가 이어받아도 되는지 가르는 까닭. 날짜 문제가 기본이다 */
const say = (text: string, why: Why = 'day') => ({ kind: 'say', text, why })
const cannot = (word: string) => say(`${word} 아직 답하지 못해요. 지금은 내원 · 신환 · 90일초진 · 재진 · 매출만 답해요. 나머지는 통계 탭에서 봐 주세요.`, 'cannot')
const WHEN = say('언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?', 'when')
const WHICH = say('어느 병원인지 함께 적어 다시 물어봐 주세요.', 'which')

describe('AC-13401.1: 무엇을 물었나', () => {
  it.each<[string, Metric[], string, string?]>([
    ['어제환자몇명', ['visits'], '2026-12-12'],
    ['어제 환자 몇 명 왔어?', ['visits'], '2026-12-12'],
    ['어제 몇 명 왔어', ['visits'], '2026-12-12'],
    ['어제 몇 분 오셨어요', ['visits'], '2026-12-12'],
    ['어제 몇명왔노', ['visits'], '2026-12-12'],
    ['오늘 지금까지 환자 몇 명 왔어', ['visits'], '2026-12-13'],
    ['12월 3일 내원 환자 수 알려줘', ['visits'], '2026-12-03'],
    ['12월 3일 환자수는?', ['visits'], '2026-12-03'],
    ['12월 3일에 방문한 사람 몇 명인지 알려주세요', ['visits'], '2026-12-03'],
    ['어제 접수 몇 건이야', ['visits'], '2026-12-12'],
    ['어제 진료 몇 명 봤어', ['visits'], '2026-12-12'],
    ['어제 온 환자가 총 몇 명이었나요', ['visits'], '2026-12-12'],
    ['어제 환자 많이 왔어?', ['visits'], '2026-12-12'],
    ['12월3일신환', ['new'], '2026-12-03'],
    ['어제 하루 매출하고 내원 같이 보여주세용', ['visits', 'revenue'], '2026-12-12'],
    ['7월~9월 재진 환자 총 몇 명이었을까요', ['returning'], '2026-07-01', '2026-09-30'],
    ['11월 9일 내원 환자 수 매출 둘 다 부탁해요', ['visits', 'revenue'], '2026-11-09'],
    ['오늘 몇 분 다녀가셨어요 환자분들', ['visits'], '2026-12-13'],
    ['10/31 토욜에 환자 몇 명이나 왔다 갔어?', ['visits'], '2026-10-31'],
    ['10/31 토욜에 환자 몇명이나 왔다갔어?', ['visits'], '2026-10-31'],
    ['저번 주 토요일 매출 어느 정도 나왔을까요', ['revenue'], '2026-12-05'],
    ['8월 1일~8월 15일 초진만 몇 명인지 봐줄래', ['new', 'first90'], '2026-08-01', '2026-08-15'],
    ['신환이랑 90일초진이랑 재진 나눠서 볼래요 12월 7일 월요일 거', ['new', 'first90', 'returning'], '2026-12-07'],
    ['지난주 재진 합계 좀 보자', ['returning'], '2026-11-30', '2026-12-06'],
    ['어제 신환 몇 명', ['new'], '2026-12-12'],
    ['어제 신규 환자 몇 명 왔어요', ['new'], '2026-12-12'],
    ['어제 새 환자 몇명이었어', ['new'], '2026-12-12'],
    ['어제 신환 환자 몇 명', ['new'], '2026-12-12'],
    ['어제 신환이랑 재진 몇 명이야', ['new', 'returning'], '2026-12-12'],
    ['어제 초진 몇 명', ['new', 'first90'], '2026-12-12'],
    ['어제 초진환자수', ['new', 'first90'], '2026-12-12'],
    ['어제 90일초진 몇 건', ['first90'], '2026-12-12'],
    ['어제 90일 초진은 몇 명이야?', ['first90'], '2026-12-12'],
    ['어제 재진 환자 몇 명', ['returning'], '2026-12-12'],
    ['지난주 매출', ['revenue'], '2026-11-30', '2026-12-06'],
    ['이번달 매출 얼마나왔어', ['revenue'], '2026-12-01', '2026-12-13'],
    ['이번 달 매출 얼마 나왔어?', ['revenue'], '2026-12-01', '2026-12-13'],
    ['어제 얼마 벌었어', ['revenue'], '2026-12-12'],
    ['어제 총매출 얼마예요', ['revenue'], '2026-12-12'],
    ['지난달 총진료비 얼마였지', ['revenue'], '2026-11-01', '2026-11-30'],
    ['지난달 매출액 좀 알려줄래요', ['revenue'], '2026-11-01', '2026-11-30'],
    ['이번달 매출 어떻게 돼?', ['revenue'], '2026-12-01', '2026-12-13'],
    ['어제 환자랑 매출 알려줘', ['visits', 'revenue'], '2026-12-12'],
    ['어제 환자 수하고 신환 수', ['visits', 'new'], '2026-12-12'],
    ['지난달 하루 평균 환자 몇 명', ['visits'], '2026-11-01', '2026-11-30'],
    ['올해 환자 수 전체', ['visits'], '2026-01-01', '2026-12-13'],
    ['최근 일주일 신환 몇 명 왔는지 궁금해요', ['new'], '2026-12-06', '2026-12-12'],
    ['12월 1일부터 5일까지 환자 몇 명 왔어', ['visits'], '2026-12-01', '2026-12-05'],
    ['우리 병원 12월 3일 환자 몇 명', ['visits'], '2026-12-03'],
    ['어제 환자 몇명 ㅋㅋ', ['visits'], '2026-12-12'],
    ['혹시 어제 신환 몇 명인지 알 수 있을까요?', ['new'], '2026-12-12'],
    ['어제 환자 몇 명 왔고 매출은 얼마야', ['visits', 'revenue'], '2026-12-12'],
    ['어제 온 환자 중에 신환 몇 명', ['new'], '2026-12-12'],
    ['어제 방문자 수', ['visits'], '2026-12-12'],
    ['어제 접수된 환자 몇 명', ['visits'], '2026-12-12'],
    ['어제 환자 몇 명 정도 돼요?', ['visits'], '2026-12-12'],
    ['어제 환자 얼마나 왔어', ['visits'], '2026-12-12'],
    ['어제 환자 몇명왓어', ['visits'], '2026-12-12'],
    ['이번 달 들어 신환 몇 명 왔어', ['new'], '2026-12-01', '2026-12-13'],
    ['이번 달 새로 온 환자 몇 명', ['new'], '2026-12-01', '2026-12-13'],
    ['그저께 초진 재진 각각 몇명', ['new', 'first90', 'returning'], '2026-12-11'],
    ['어제 신환이랑 재진 각각 알려줘', ['new', 'returning'], '2026-12-12'],
    ['이번주 월욜 매출 좀요', ['revenue'], '2026-12-07'],
    ['어제 매출 쫌', ['revenue'], '2026-12-12'],
    ['어제 매출 주세요', ['revenue'], '2026-12-12'],
    ['어제 신환수 알려주세여', ['new'], '2026-12-12'],
    ['어제 신환 수 확인 좀', ['new'], '2026-12-12'],
    ['어제 매출 조회', ['revenue'], '2026-12-12'],
    ['어제 매출 체크 좀 해줘', ['revenue'], '2026-12-12'],
    ['어제 매출 조회 좀 부탁드려요', ['revenue'], '2026-12-12'],
    ['어제 매출 확인하고 싶어요', ['revenue'], '2026-12-12'],
    ['어제 매출 좀 줘봐', ['revenue'], '2026-12-12'],
    ['어제 신환 수 알려 좀 주세요', ['new'], '2026-12-12'],
    ['어제 매출 얼마였음', ['revenue'], '2026-12-12'],
    ['어제 매출 얼만지 알려줘', ['revenue'], '2026-12-12'],
    ['어제 매출 얼만가요', ['revenue'], '2026-12-12'],
    ['작년 한해 신환 몇명이었어?', ['new'], '2025-01-01', '2025-12-31'],
    ['작년 1년 동안 신환 몇명이었어?', ['new'], '2025-01-01', '2025-12-31'],
    ['작년 일년치 매출', ['revenue'], '2025-01-01', '2025-12-31'],
    ['지난달 한 달 동안 환자 몇 명 왔어', ['visits'], '2026-11-01', '2026-11-30'],
    ['어제 하루 동안 환자 몇 명', ['visits'], '2026-12-12'],
    ['2주 전 환자 몇 명', ['visits'], '2026-11-23', '2026-11-29'],
    ['지난 금요일 신환 몇 명 왔어요', ['new'], '2026-12-11'],
    ['지난주 월요일부터 수요일까지 환자 몇 명', ['visits'], '2026-11-30', '2026-12-02'],
  ])('AC-13401.1: %s', (text, metrics, from, to) => {
    expect(owner(text)).toEqual(ask([MINE], metrics, from, to))
  })

  it.each(['하이튼튼 12월 3일', '하이튼튼정형외과 12월 3일 알려줘', '우리 병원 12월 3일 어땠어'])('AC-13401.1: 병원과 날짜만 적으면 내원과 매출이다 — %s', (text) => {
    expect(owner(text)).toEqual(ask([MINE], ['visits', 'revenue'], '2026-12-03'))
  })
  it.each(['12월 3일', '어제', '병원 어제', '하이튼튼', '안녕하세요'])('AC-13401.1: 날짜만이나 병원만으로는 숫자 질문이 아니다 — %s', (text) => {
    expect(owner(text)).toBeNull()
  })
})

describe('AC-13401.3: 날짜가 이상하면 정해 둔 글이다', () => {
  it.each([
    ['12월 32일 환자 몇 명', '그런 날짜는 없어요. 날짜를 확인해 다시 물어봐 주세요.'],
    ['내일 환자 몇 명이야', '아직 오지 않은 날이에요. 지난 날짜로 다시 물어봐 주세요.'],
    ['최근 3년 매출', '한 번에 1년까지 물어볼 수 있어요.'],
    ['12월 3일이랑 4일 환자 몇 명', '한 번에 하루나 한 기간만 물어봐 주세요.'],
    ['12/3이랑 12/10 환자수 각각', '한 번에 하루나 한 기간만 물어봐 주세요.'],
    ['어제랑 그제 매출 각각 얼마', '한 번에 하루나 한 기간만 물어봐 주세요.'],
    ['지난달이랑 이번달 매출', '한 번에 하루나 한 기간만 물어봐 주세요.'],
  ])('AC-13401.3: %s', (text, want) => {
    expect(owner(text)).toEqual(say(want))
  })
})

describe('AC-13401.4: 병원 이름', () => {
  it.each<[string, AskHospital[]]>([
    ['하이튼튼 환자 12월 3일에 몇명왔어', [A]],
    ['하이튼튼12월3일환자몇명', [A]],
    ['하이튼튼정형외과의원 12월 3일 환자 몇 명', [A]],
    ['하이튼튼병원은 12월 3일 환자 몇 명 왔어', [A]],
    ['물금바른 12월 3일 환자', [B]],
    ['물금 바른 12월 3일 환자 수', [B]],
    ['바른정형외과 12월 3일 환자 수', [B]],
    ['물금 12월 3일 환자 몇 명', [B, D]],
    ['물금내과 12월 3일 환자 몇 명', [D]],
    ['새길 12월 3일 환자', [C, D]],
    ['양산새길 12월 3일 환자', [C]],
    ['양산에 12월 3일 환자 몇 명 왔어요', [C]],
    ['하이튼튼이랑 양산 12월 3일 환자', [A, C]],
    ['12월 3일 환자 몇 명', [A]],
    ['우리 병원 12월 3일 환자 몇 명', [A]],
    ['우리 12월 3일 환자 몇 명', [A]],
    // 이름 하나에 우리 병원을 이어 물으면 둘 다다
    ['물금바른이랑 우리 병원 12월 3일 환자', [A, B]],
    ['우리 병원하고 양산 12월 3일 환자', [A, C]],
    ['우리 병원, 양산 12월 3일 환자', [A, C]],
  ])('AC-13401.4: %s', (text, want) => {
    expect(admin(text)).toEqual(ask(want, ['visits'], '2026-12-03'))
  })

  it('AC-13401.4: 우리 병원 말고는 우리 병원 숫자를 더하지 않는다', () => {
    expect([null, ask([C], ['visits'], '2026-12-03')]).toContainEqual(admin('우리 병원 말고 양산 12월 3일 환자'))
  })

  describe('이름이 비슷한 병원', () => {
    const E: AskHospital = { id: 'e', name: '하이튼튼정형외과 물금점', mine: false }
    const F: AskHospital = { id: 'f', name: '하이튼튼정형외과', mine: false }
    it.each<[string, AskHospital[], AskHospital[]]>([
      ['하이튼튼정형외과의원', [A, B, E], [A]],
      ['하이튼튼 정형외과 의원은', [A, B, E], [A]],
      ['하이튼튼정형외과의원이랑 물금바른', [A, B, E], [A, B]],
      ['하이튼튼정형외과물금점', [A, B, E, F], [E]],
      ['하이튼튼정형외과 물금점', [A, B, E, F], [E]],
      ['하이튼튼정형외과', [A, B, E, F], [F]],
      // 덜 적은 이름은 맞는 병원 모두다
      ['하이튼튼정형외과', [A, B, E], [A, E]],
      ['하이튼튼', [A, B, E, F], [A, E, F]],
      ['하이튼튼 물금점', [A, B, E, F], [E]],
    ])('AC-13401.4: 등록된 이름을 통째로 적으면 그 병원만이다 — %s', (name, hospitals, want) => {
      expect(admin(`${name} 11월 재진 몇 명인가요`, hospitals)).toEqual(ask(want, ['returning'], '2026-11-01', '2026-11-30'))
      expect(admin(`11월에 ${name} 재진 몇 명인가요`, hospitals)).toEqual(ask(want, ['returning'], '2026-11-01', '2026-11-30'))
    })
  })

  it.each(['서울·부산정형외과의원', 'A&B 정형외과(본점)', '연세-바른.의원', '참*좋은+의원?'])('AC-13401.4: 이름에 기호가 있어도 읽는다 — %s', (name) => {
    const one: AskHospital = { id: 'x', name, mine: false }
    expect(admin(`${name} 어제 신환 몇 명`, [A, one])).toEqual(ask([one], ['new'], '2026-12-12'))
    expect(admin('어제 신환 몇 명', [A, one])).toEqual(ask([A], ['new'], '2026-12-12'))
  })

  describe('이름에 붙여 적은 진료 말', () => {
    const G: AskHospital = { id: 'g', name: '서면참좋은재활의학과의원', mine: false }
    const H: AskHospital = { id: 'h', name: '서면바른정형외과의원', mine: false }
    it.each<[string, AskHospital[]]>([
      ['참좋은재활', [G]],
      ['참좋은재활의학', [G]],
      ['서면참좋은재활은', [G]],
      ['서면재활', [G]],
      ['서면정형', [H]],
      ['바른정형', [B, H]],
      ['양산척추', [C]],
      ['서면', [G, H]],
    ])('AC-13401.4: %s', (name, want) => {
      expect(admin(`${name} 12/4 금요일 신환`, [...ALL, G, H])).toEqual(ask(want, ['new'], '2026-12-04'))
    })
    it.each(['재활', '재활의학', '정형', '척추관절', '도수'])('AC-13401.4: 진료 말만으로는 고르지 않는다 — %s', (word) => {
      expect(admin(`${word} 12/4 금요일 신환 몇 명`, [...ALL, G, H])).toMatchObject({ kind: 'say' })
      expect(admin(`${word} 12/4 금요일 신환 몇 명`, [{ ...G, mine: true }])).toMatchObject({ kind: 'say' })
    })
    it('AC-13401.4: 이름에 없는 진료 말을 붙이면 그 병원이 아니다', () => {
      expect(admin('참좋은도수 12/4 신환 몇 명', [G])).toEqual(cannot('‘참좋은도수’는'))
      expect(admin('참좋은정형 12/4 신환 몇 명', [G])).toEqual(cannot('‘참좋은정형’은'))
    })
  })

  it('AC-13401.4: 병원 종류 말만으로는 고르지 않는다', () => {
    expect(admin('정형외과 12월 3일 환자 몇 명')).toEqual(ask([A], ['visits'], '2026-12-03'))
    expect(admin('병원 12월 3일 환자 몇 명')).toEqual(ask([A], ['visits'], '2026-12-03'))
    expect(admin('내과 12월 3일 환자 몇 명')).toEqual(cannot('‘내과’는'))
  })
  it('AC-13401.4: 이름이 맞은 병원이 여럿이면 함께 적은 진료과로 가른다', () => {
    expect(admin('물금 내과 12월 3일 환자 몇 명')).toEqual(ask([D], ['visits'], '2026-12-03'))
    expect(admin('물금 정형외과 12월 3일 환자 몇 명')).toEqual(ask([B], ['visits'], '2026-12-03'))
  })
  it('AC-13401.4: 이름에 든 진료 말은 병원으로 보지 않는다', () => {
    expect(admin('12월 3일 정형 환자 몇 명')).toEqual(cannot('‘정형’은'))
    expect(admin('12월 3일 척추 환자 몇 명')).toEqual(cannot('‘척추’는'))
    expect(readNumbers('12월 3일 척추 환자 몇 명', { today: TODAY, hospitals: [{ ...C, mine: true }] })).toEqual(cannot('‘척추’는'))
  })

  it('AC-13401.4: 이름 없이 물은 관리자에게 자기 병원이 없으면 어느 병원인지 되묻는다', () => {
    expect(admin('12월 3일 환자 몇 명', [B, C])).toEqual(WHICH)
    expect(admin('12월 3일 환자 몇 명', [])).toEqual(WHICH)
    expect(admin('물금 12월 3일 환자 몇 명', [B, C])).toEqual(ask([B], ['visits'], '2026-12-03'))
  })

  it('AC-13403.4: 같은 말이 든 병원이 열 곳을 넘으면 어느 병원인지 되묻는다', () => {
    const many = Array.from({ length: 11 }, (_, i) => ({ id: `${i}`, name: `나란히${'가나다라마바사아자차카'[i]}의원`, mine: false }))
    expect(admin('나란히 어제 환자 몇 명', many)).toEqual(WHICH)
    expect(admin('나란히 어제 환자 몇 명', many.slice(0, 10))).toMatchObject({ kind: 'ask', hospitals: { length: 10 } })
  })
})

describe('AC-13401.5: 다 알아듣지 못하면 숫자를 말하지 않는다', () => {
  it.each([
    ['12월 3일 도수 환자 몇 명 왔어', '‘도수’는'],
    ['12월 3일도수환자몇명왔어', '‘도수’는'],
    ['12월3일에도수환자몇명', '‘도수’는'],
    ['어제 도수 몇 명 왔어', '‘도수’는'],
    ['어제 물리치료실 환자 몇 명', '‘물리치료실’은'],
    ['어제 도수 치료 환자 몇 명', '‘도수 치료’는'],
    ['물금 12월 3일 환자 몇 명', '‘물금’은'],
    ['물금은 12월 3일 환자 몇 명', '‘물금’은'],
    ['가나다병원 어제 매출 얼마야', '‘가나다병원’은'],
    ['다른 병원 어제 매출', '‘다른’은'],
    ['전체 병원 어제 매출', '‘전체 병원’은'],
    ['모든 병원 어제 매출', '‘모든 병원’은'],
    ['병원별 어제 매출', '‘병원별’은'],
    ['어제 비급여 매출 얼마야', '‘비급여’는'],
    ['이번달 카드 매출', '‘카드’는'],
    ['12월 3일 오전 환자 몇 명', '‘오전’은'],
    ['12월 3일 이후 환자 몇 명', '‘이후’는'],
    ['12월 초 환자 몇 명', '‘초’는'],
    ['12월 둘째 주 환자 몇 명', '‘둘째 주’는'],
    ['올해 상반기 매출', '‘상반기’는'],
    ['12월 토요일 환자 몇 명', '‘토요일’은'],
    ['지난달 주말 환자 몇 명', '‘주말’은'],
    ['어제 안 온 환자 몇 명', '‘안’은'],
    ['어제 남자 환자 몇 명', '‘남자’는'],
    ['어제 60대 환자 몇 명', '‘60대’는'],
    ['지난달 1인당 매출 얼마야', '‘1인당’은'],
    ['지난달 환자당 매출 얼마야', '‘환자당’은'],
    ['지난달 환자 평균 매출 얼마야', '‘평균’은'],
    ['지난달 신환 하루 평균 몇 명', '‘평균’은'],
    ['지난달 신환율 몇 명', '‘신환율’은'],
    ['지난달 재방문 환자 몇 명', '‘재방문’은'],
    ['어제 온도 환자 몇 명', '‘온도’는'],
    ['어제 한의 환자 몇 명', '‘한의’는'],
    ['어제 신환 중 재진 몇 명', '‘중’은'],
    ['지난달보다 환자 몇 명 왔어', '‘보다’는'],
    ['어제 재진 30% 환자 수', '‘30%’은'],
    // 다섯 가운데 하나가 아닌 것을 세어 달라는 글
    ['지난주 충격파 몇건 했어?', '‘충격파’는'],
    ['어제 도수 몇 명', '‘도수’는'],
    ['어제 도수치료 몇 명이었나요', '‘도수치료’는'],
    ['12월 3일 물리치료 몇 건', '‘물리치료’는'],
    ['오늘 주사 몇 명 맞았어', '‘주사’는'],
    ['어제 엑스레이 몇 장 찍었어', '‘엑스레이 몇 장’은'],
    ['지난주 도수 몇 번 했어요', '‘도수 몇 번’은'],
    ['어제 환자 몇 번 왔어', '‘몇 번’은'],
    ['어제 문자 몇 건 보냈어', '‘문자’는'],
    ['어제 MRI 몇 건', '‘MRI’는'],
    ['어제 PRP 몇 명', '‘PRP’는'],
    ['지난달 취소 몇 건이야', '‘취소’는'],
    ['지난주 예약 몇 건이었어', '‘예약’은'],
    ['어제 도수 치료 30분 몇 명', '‘도수 치료 30분’은'],
    ['어제 부탁받은 환자 몇 명', '‘부탁받은’은'],
    ['지난주 초음파 건수', '‘초음파 건수’는'],
    ['지난주 도수 횟수 알려줘', '‘도수 횟수’는'],
    ['지난달 실손 서류 몇 건 나갔어', '‘실손 서류’는'],
    ['어제 직원 몇 명 왔어', '‘직원’은'],
    ['지난주 시간대별 내원 좀', '‘시간대별’은'],
    ['지난달 원장님별 환자 알려줘', '‘원장님별’은'],
    ['지난달 재진율 알려줘', '‘재진율’은'],
    ['지난달 신환 비율', '‘비율’은'],
    ['올해 신환 추이 보여줘', '‘추이’는'],
    ['지난달 대비 신환 몇 명 늘었어', '‘대비’는'],
  ])('AC-13401.5: %s', (text, word) => {
    expect(owner(text)).toEqual(cannot(word))
  })

  it('AC-13401.5: 관리자가 목록에 없는 병원이나 다른 과를 적으면 자기 병원으로 바꿔 답하지 않는다', () => {
    expect(admin('가나다 12월 3일 환자 몇 명')).toEqual(cannot('‘가나다’는'))
    expect(admin('하이튼튼내과 12월 3일 환자 몇 명')).toEqual(cannot('‘하이튼튼내과’는'))
    expect(admin('하이튼튼 내과 12월 3일 환자 몇 명')).toEqual(cannot('‘내과’는'))
    expect(admin('하이튼튼 도수 12월 3일 환자 몇 명')).toEqual(cannot('‘도수’는'))
  })
})

describe('AC-13401.9: 관리자가 모든 병원을 물음', () => {
  const every = (metrics: Metric[], from: string, to = from) => ({ ...ask(ALL, metrics, from, to), every: true })
  it.each<[string, Metric[], string, string?]>([
    // 사용자가 운영 화면에 적은 글 그대로(2026-12-14)
    ['12월 각 병원 신환수좀 알려줘', ['new'], '2026-12-01', '2026-12-13'],
    ['12월 각병원 신환수', ['new'], '2026-12-01', '2026-12-13'],
    ['어제 모든 병원 매출', ['revenue'], '2026-12-12'],
    ['어제 전체 병원 환자 몇 명', ['visits'], '2026-12-12'],
    ['전 병원 어제 매출 얼마야', ['revenue'], '2026-12-12'],
    ['병원별 어제 매출', ['revenue'], '2026-12-12'],
    ['병원별로 지난달 신환 몇 명', ['new'], '2026-11-01', '2026-11-30'],
    ['지난달 병원마다 환자 몇 명 왔어', ['visits'], '2026-11-01', '2026-11-30'],
    ['각 의원의 어제 환자수랑 매출', ['visits', 'revenue'], '2026-12-12'],
    ['의원별 어제 재진', ['returning'], '2026-12-12'],
  ])('AC-13401.9: %s', (text, metrics, from, to) => {
    expect(admin(text)).toEqual(every(metrics, from, to))
  })

  it('AC-13401.9: 서른 곳까지이고 넘으면 되묻는다. 날짜가 없으면 언제인지 묻는다', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i): AskHospital => ({ id: `h${i}`, name: `지어낸${i}의원`, mine: i === 0 }))
    expect(admin('어제 각 병원 신환 몇 명', many(30))).toMatchObject({ kind: 'ask', every: true, hospitals: { length: 30 } })
    expect(admin('어제 각 병원 신환 몇 명', many(31))).toEqual(WHICH)
    expect(admin('각 병원 매출 알려줘')).toEqual(WHEN)
  })

  it('AC-13401.9: 병원 이름이나 모르는 말을 함께 적었으면 모두로 보지 않는다', () => {
    expect(admin('물금 병원별 어제 매출')).toMatchObject({ kind: 'say' })
    expect(admin('병원별 어제 도수 몇 명')).toMatchObject({ kind: 'say' })
    const corner: AskHospital = { id: 'e', name: '삼각의원', mine: false }
    expect(admin('삼각의원 어제 매출', [...ALL, corner])).toEqual(ask([corner], ['revenue'], '2026-12-12'))
    expect(admin('각 병원 어제 물리치료실 환자 몇 명')).toEqual(cannot('‘물리치료실’은'))
  })

  it('AC-13401.5: 원장 계정은 자기 병원으로 바꿔 답하지 않는다', () => {
    expect(owner('12월 각 병원 신환수좀 알려줘')).toEqual(cannot('‘각 병원’은'))
    expect(owner('지난달 병원마다 환자 몇 명 왔어')).toEqual(cannot('‘병원마다’는'))
  })
})

// 정해 둔 오타 목록에 없는 글. 2026-12-14 사용자 "오타나도 알아듣게해"
describe('AC-13401.10: 처음 보는 오타도 고쳐 읽고 무엇으로 보았는지 남긴다', () => {
  const heard = (...pairs: [string, string][]) => ({ heard: pairs.map(([from, to]) => ({ from, to })) })
  it.each<[string, Metric[], string, string, [string, string][]]>([
    ['어제 신한 몇 명', ['new'], '2026-12-12', '2026-12-12', [['신한', '신환']]],
    ['어제 매충 얼마야', ['revenue'], '2026-12-12', '2026-12-12', [['매충', '매출']]],
    ['지난댤 환자 몇 명 왔어', ['visits'], '2026-11-01', '2026-11-30', [['지난댤', '지난달']]],
    ['어제 환쟈 몇 명 왔어', ['visits'], '2026-12-12', '2026-12-12', [['환쟈', '환자']]],
    ['12월 3일 신완 몇 명', ['new'], '2026-12-03', '2026-12-03', [['신완', '신환']]],
    ['어쟤 신한 몇 명', ['new'], '2026-12-12', '2026-12-12', [['어쟤', '어제'], ['신한', '신환']]],
  ])('AC-13401.10: %s', (text, metrics, from, to, pairs) => {
    expect(owner(text)).toEqual({ ...ask([MINE], metrics, from, to), ...heard(...pairs) })
  })

  it.each<[string, Metric[]]>([
    ['어제 신한은 몇 명', ['new']],
    ['신한이랑 재진 어제 몇 명', ['new', 'returning']],
    ['어제 신한', ['new']],
    ['어제 우리 병언 매출', ['revenue']],
  ])('AC-13401.10: 세는 말이 이어지면 고쳐 읽는다 — %s', (text, metrics) => {
    expect(owner(text)).toMatchObject({ kind: 'ask', metrics, heard: [{}] })
  })

  it('AC-14702.1: 임신한 환자를 신환으로 읽지 않고 그 말을 짚는다', () => {
    for (const text of ['지난달 임신한 환자 몇 명', '어제 임신한 사람 몇 명 왔어']) expect(owner(text), text).toMatchObject({ kind: 'say', text: expect.stringMatching(/‘임신한/) })
    for (const text of ['지난달 임신한 환자 몇 명', '지난달 임신한환자 몇 명', '어제 임신한 사람 몇 명 왔어', '어제 임신한 몇 명', '임신한수 지난달', '지난달 임신환자 몇 명']) {
      for (const got of [owner(text), admin(text)]) expect(got?.kind, text).not.toBe('ask')
    }
  })

  it.each<[string, Metric[], [string, string]]>([
    ['어제신한 몇 명', ['new'], ['신한', '신환']],
    ['어제 총신한 몇 명', ['new'], ['신한', '신환']],
    ['어제 매출이랑신한 몇 명', ['new', 'revenue'], ['신한', '신환']],
    ['어제 하이튼튼신한 몇 명', ['new'], ['신한', '신환']],
    ['어제 90일초잔 몇 명', ['first90'], ['초잔', '초진']],
  ])('AC-14702.2: 아는 말에 붙은 오타는 지금처럼 고친다 — %s', (text, metrics, [from, to]) => {
    expect(owner(text)).toMatchObject({ kind: 'ask', metrics, heard: [{ from, to }] })
  })

  it('AC-13401.10: 병원 이름과 병원 묶음 말의 오타', () => {
    expect(admin('12월 3일 하이튼튠 환자 몇 명')).toEqual({ ...ask([A], ['visits'], '2026-12-03'), ...heard(['하이튼튠', '하이튼튼']) })
    expect(admin('물금바룬 어제 매출')).toEqual({ ...ask([B], ['revenue'], '2026-12-12'), ...heard(['물금바룬', '물금바른']) })
    expect(admin('12월 각 병언 신환수좀 알려줘')).toMatchObject({ kind: 'ask', every: true, metrics: ['new'], hospitals: { length: 4 } })
  })

  it('AC-13401.10: 한/영을 바꾸지 않고 친 글', () => {
    expect(owner('djwp tlsghks auc aud')).toEqual({ ...ask([MINE], ['new'], '2026-12-12'), ...heard(['', '어제 신환 몇 명']) })
    expect(owner('wlsksekf aocnf djfakdi?')).toEqual({ ...ask([MINE], ['revenue'], '2026-11-01', '2026-11-30'), ...heard(['', '지난달 매출 얼마야?']) })
  })

  it('AC-13401.10: 그대로 알아들은 글에는 고친 말을 붙이지 않는다', () => {
    for (const text of ['어제 신환 몇 명', '어재 환자 몆 명 왓어', '지난달 메출']) expect(owner(text)).not.toHaveProperty('heard')
  })

  // 목록에 없는 병원 이름은 아는 말과 자모 하나 차이인 것이 많다(노원 · 예원 · 해진). 자기 병원이나 모든 병원 숫자로 바꿔 답하면 안 된다
  it.each([
    '노원의원 어제 환자 몇 명 왔어',
    '해원의원 어제 매출 얼마야',
    '예원 어제 매출 얼마야',
    '예원 정형외과 어제 환자 몇 명',
    '명원 어제 매출',
    '평원 의원 어제 매출',
    '신한의원 어제 매출',
    '신화 어제 매출 얼마야',
    '해진의원 어제 환자 몇 명',
    '호진 어제 환자 몇 명',
    '곽병원 어제 매출 얼마',
    '강병원 어제 매출 얼마',
    '모은의원 어제 매출 얼마',
    '어제 태원 환자 몇 명',
    '어제 채원 환자 몇 명',
    '어제 민규 환자 몇 명',
    '어제 신한 매출 얼마야',
    '어제 대출액 얼마야',
    '어제 배출액 얼마야',
    '그게 매출 얼마야',
    '그게 환자 몇 명이야',
    '어케 환자 몇 명이야',
    '올해 월마다 매출 알려줘',
    '올해 월마다 신환 몇 명',
    '이번달 일마다 환자 몇 명 왔어',
    '신한은 어제 매출 얼마',
    '신화만 어제 매출 알려줘',
    '신한이랑 어제 매출 얼마',
    '신화, 어제 매출 얼마',
    '재민은 어제 환자 몇 명',
    '우리 명원의원 어제 매출',
    '지난달 신화 총매출 얼마야',
    '지난달 신화 총 매출 얼마',
    '어제 신한은 총매출 얼마',
    '지난달 신화 총진료비 얼마야',
    '지난달 신화 수입 얼마야',
    '어제 신한 수입 얼마',
    '지난달 신화 얼마나 벌었어',
    '어제 맹출 환자 몇 명',
    // 두 말에 똑같이 가까우면 고르지 않는다(초진 · 재진, 어제 · 그제)
    '그제 조진 몇 명',
    '어제 채진 몇 명',
    '으제 환자 몇 명 왔어',
  ])('AC-13401.10: 다른 이름이나 뜻이 있는 말로 숫자를 답하지 않는다 — %s', (text) => {
    expect(owner(text)?.kind).not.toBe('ask')
    expect(admin(text)?.kind).not.toBe('ask')
  })

  it('AC-13401.10: 아는 말과 자모 하나 다른 어떤 이름도 병원 자리에 있으면 숫자를 답하지 않는다', () => {
    const jamo = { first: 'ᄀᄁᄂᄃᄄᄅᄆᄇᄈᄉᄊᄋᄌᄍᄎᄏᄐᄑᄒ', last: ['', ...Array.from('ᆨᆫᆮᆯᆷᆸᆺᆼᆽᆾᆿᇀᇁᇂ')] }
    const vowels = Array.from({ length: 21 }, (_, i) => String.fromCharCode(0x1161 + i))
    const near = (word: string) =>
      Array.from(word).flatMap((letter, at) => {
        const [a, b, c = ''] = Array.from(letter.normalize('NFD'))
        const others = [...Array.from(jamo.first, (x) => x + b + c), ...vowels.map((x) => a + x + c), ...jamo.last.map((x) => a! + b + x)]
        return others.map((one) => word.slice(0, at) + one.normalize('NFC') + word.slice(at + 1)).filter((one) => one !== word)
      })
    const stolen: string[] = []
    const look = (text: string, read = owner(text)) => {
      if (read?.kind === 'ask' && read.heard) stolen.push(text)
    }
    for (const word of ['신환', '초진', '재진', '환자', '매출', '내원', '방문', '접수', '신규', '병원', '의원', '모든', '어제', '오늘', '작년', '올해', '최근']) {
      for (const name of new Set(near(word))) {
        look(`${name}의원 어제 매출 얼마야`)
        look(`${name} 정형외과 어제 매출 얼마야`)
      }
    }
    for (const name of new Set(near('각'))) if (name !== '전') look(`${name}병원 어제 매출 얼마야`, admin(`${name}병원 어제 매출 얼마야`))
    for (const word of ['신환', '초진', '재진', '내원', '방문', '접수', '신규', '병원', '의원', '모든']) for (const name of new Set(near(word))) for (const tail of ['', '은', '만', '이랑', ',']) look(`${name}${tail} 어제 매출 얼마야`)
    expect(stolen).toEqual([])
  }, 60_000)

  it('AC-13401.10: 고쳐 읽어도 다 알아듣지 못하면 처음 읽은 그대로다', () => {
    expect(owner('어제 신한 도수 몇 명')).toEqual(cannot('‘신한 도수’는'))
    expect(owner('어제 대진 몇 명')).toEqual(cannot('‘대진’은'))
    for (const text of ['신한 오면 어떻게 접수해요', '매일 환자 몇 명까지 받아요', '언제 매출 마감해요', 'MRI 예약 어떻게 해요', 'hello', '환불은 어떻게 해요', '독감 주사 얼마', '내일 환자 예약 어떻게 바꿔요', 'gksrmf eho']) expect(owner(text), text).toBeNull()
  })
})

// 날짜 · 무엇 · 묻는 말에 붙여 적어도 모르는 말은 사라지지 않는다
describe('AC-13401.5: 모르는 말은 어디에 붙여 적어도 숫자를 말하지 않는다', () => {
  const WORDS =
    '도수 수액 수술 수면 수납 수가 온열 온도 한의 한방 내과 외과 과로 이명 이석 은퇴 가정 가족 만성 만족 도로 의사 의료급여 로봇 와상 요통 요양 에어컨 분만 분원 다리 다한증 다음 좀비 총각 본가 본과 전체검진 하루살이 사람들끼리 인원감축 일요 일반 지방 지인 나이 나트륨 니트 야간 고혈압 고객 노인 노쇼 어린이 어르신 음주 임산부 죠스 냐옹 대상포진 더블 안 못 중 초 말 등 각 별 당 율 률 비 표 증 료 보다 이후 이전 전후 사이 오전 오후 저녁 첫째 마지막 남자 여자 소아 산재 자보 건보 실비 비급여 카드 현금 환불 미수 원장님 김원장 1진료실 2층 60대 30분 5천원 3시 물리치료 체외충격파 주사 엑스레이 초음파 깁스 보험'.split(
      ' ',
    )
  const SHAPES: ((w: string) => string)[] = [
    (w) => `어제 ${w} 환자 몇 명 왔어`,
    (w) => `어제${w}환자몇명왔어`,
    (w) => `${w} 어제 환자 몇 명 왔어`,
    (w) => `12월 3일에 ${w} 신환 수`,
    (w) => `지난달 ${w} 매출 얼마야`,
    (w) => `지난달 매출 ${w} 얼마야`,
    (w) => `어제 환자 몇 명 ${w}`,
    (w) => `물금 ${w} 지난주 매출`,
  ]
  it.each(SHAPES.map((shape) => [shape('○○'), shape] as const))('AC-13401.5: %s', (_shape, shape) => {
    const answered = WORDS.map(shape).filter((text) => owner(text)?.kind === 'ask' || admin(text)?.kind === 'ask')
    // '물금 내과'는 이름이 그런 병원이 있어 그 병원으로 읽는 것이 맞다
    expect(answered.filter((text) => !text.startsWith('물금 내과'))).toEqual([])
  })
})

// 의원 이름은 흔한 말로 짓는다. 군말(본 · 온 · 다)이나 신환 · 접수로 읽고 버리면 물은 병원이 아닌 자기 병원 숫자를 답하게 된다
describe('AC-13401.5: 흔한 말로 지은 모르는 병원 이름도 버리지 않는다', () => {
  const NAMES =
    '하나 본 온 참 큰 한 다 좋은 조은 나은 바른 올바른 바로 늘봄 튼튼 든든한 편한 주사랑 도수랑 손사랑 참사랑 사랑의 미래 세란 연세 서울 부산 강남 노원 신화 제일 모두 모두의 함께 같이 한결같이 다온 가온 나온 이음 이지 이룸 나라 나눔 희망 열린 으뜸 한마음 두손 본브릿지 예손 손 발 뼈 척추 관절 통증없는 잘보는 다시봄 걷는 별 별이 달 달빛 하늘 나무 명가 명인 성모 삼성 현대 중앙 시민 대한 한국 동네 우리들 이웃 자생 보고 받은 다녀간 원 오른 하루 실버'.split(
      ' ',
    )
  const OWN: AskHospital = { id: 'x', name: '가람솔정형외과의원', mine: true }
  const OTHER: AskHospital = { id: 'y', name: '새터말재활의학과의원', mine: false }
  const answered = (frames: readonly string[], names: readonly string[] = NAMES) =>
    names.flatMap((name) => frames.map((frame) => frame.replace('N', name))).filter((text) => [readNumbers(text, { today: TODAY, hospitals: [OWN, OTHER] }), readNumbers(text, { today: TODAY, hospitals: [{ ...OWN, id: null }] })].some((one) => one?.kind === 'ask'))

  it('AC-13401.5: 이름만 앞이나 뒤에 적음', () => {
    expect(answered(['N 어제 환자 몇 명', 'N 지난달 매출', 'N 어제 매출 얼마야', 'N에서 지난달 매출 얼마야'])).toEqual([])
    expect(answered(['지난달 매출 N', '어제 환자 몇 명 N'], ['하나', '본', '온', '좋은', '이음', '대한', '큰', '주사랑', '미래', '연세', '나온'])).toEqual([])
  }, 120_000)
  it('AC-13401.5: 병원 · 의원 · 진료과를 붙이거나 띄어 적음', () => {
    const kinds = ['의원', '병원', '정형외과'].flatMap((kind) => [kind, ` ${kind}`])
    expect(answered(kinds.flatMap((kind) => [`N${kind} 어제 환자 몇 명`, `지난달 N${kind} 매출`, `N${kind}에서 지난달 매출 얼마야`, `지난달 매출 N${kind}`]))).toEqual([])
    expect(answered(['의원', '병원', '정형외과'].flatMap((kind) => [`N${kind} 어제 환자 몇 명`, `지난달 N${kind} 매출`]), ['신환', '새환자', '접수', '평균', '초진', '진료', '많이'])).toEqual([])
    expect(answered(['N의원 어제 매출', 'N정형외과 매출', 'N의원 환자 몇 명 왔어'], ['오늘', '내일', '매일'])).toEqual([])
  }, 120_000)
  it('AC-13401.5: 등록된 병원이면 그 병원 숫자다', () => {
    const hana: AskHospital = { id: 'h', name: '하나정형외과의원', mine: false }
    const bon: AskHospital = { id: 'b', name: '본정형외과의원', mine: false }
    const today: AskHospital = { id: 't', name: '오늘정형외과의원', mine: false }
    const hospitals = [OWN, hana, bon, today]
    for (const [text, hospital] of [['하나 지난달 매출', hana], ['하나정형외과 지난달 매출', hana], ['본정형외과 지난달 매출', bon], ['본 정형외과 지난달 매출', bon], ['오늘정형외과 지난달 매출', today]] as const)
      expect(admin(text, hospitals), text).toEqual(ask([hospital], ['revenue'], '2026-11-01', '2026-11-30'))
  })
  it.each(['우리 병원', '우리병원', '우리의원', '저희 병원', '내 병원', '본원', '우리', '저희', '우리 정형외과', '병원', '이 병원'])('AC-13401.5: %s은 그대로 자기 병원이다', (ours) => {
    expect(admin(`${ours} 지난달 매출`, [OWN, OTHER])).toEqual(ours === '이 병원' ? cannot('‘이’는') : ask([OWN], ['revenue'], '2026-11-01', '2026-11-30'))
  })
  it.each(['어제 온 환자 몇 명', '어제 본 환자 수', '지난달 본 신환 몇 명', '어제 다녀간 사람 몇 명', '어제 나온 매출', '어제 하루 매출', '하루 평균 환자 몇 명 지난달', '어제 환자 모두 몇 명', '어제 다 합쳐서 몇 명', '그럼 어제 매출은', '지난달 환자 몇 명이지'])(
    'AC-13401.5: 꾸미는 말로 쓴 글은 그대로 답한다 — %s',
    (text) => {
      expect(admin(text, [OWN, OTHER])).toMatchObject({ kind: 'ask', hospitals: [OWN] })
    },
  )
})

describe('AC-13401.6: 메뉴얼을 묻는 글은 가로채지 않는다', () => {
  const MANUAL = [
    '신환 오면 어떻게 접수해요',
    '토요일 환자 몇 명까지 받아요',
    '토요일 환자 몇 명',
    '어제 온 환자 영수증 얼마예요',
    '12월 25일 휴진인가요',
    '하이튼튼 12월 25일 휴진인가요',
    '우리 병원 12월 25일 쉬나요',
    '독감 주사 얼마',
    '오늘 환자 몇 명까지 받아요',
    '내일 환자 몇 명 받아요',
    '오늘 접수 몇 시까지예요',
    '오늘 접수 마감 몇 시예요',
    '오늘 접수 돼요?',
    '어제 접수비 얼마예요',
    '어제 온 환자 처방전 재발급 얼마예요',
    '신환 접수 순서 알려줘',
    '오늘 초진 얼마예요',
    '어제 방문한 환자 주차비 얼마',
    '오늘 접수 했어요',
    '오늘 신환 있어요?',
    '오늘 신환 몇 명 되면 마감해요',
    '어제 온 환자 보호자 몇 명 들어가요',
    '12월 25일에 대기실 몇 명 들어갈 수 있어요',
    '도수치료 환자 하루에 몇명까지 예약받아?',
    '예약하고 안 온 환자 전화 몇번까지 해요',
    '어제 예약하고 안 온 환자 전화 몇 번 해요',
    '어제 수술한 환자 소독 몇 번 해요',
    '3일 전에 온 환자 약 하루에 몇 번 먹어요',
    '오늘 점심 몇 명 먹어요',
    '내일 도수 예약 몇 명이에요',
    '오늘 근무 몇 명이야',
    '올해 신환 목표 몇 명이에요',
    '오늘 온 환자 서류 몇 건 떼요',
    '도수 횟수 어떻게 세요',
    '확인서 좀 주세요',
    '지난달 진료비 영수증 다시 뽑아 주세요',
    '이번 달 통계 보고 언제까지 해요',
    '신환 서류 몇 장 받아요',
    '초진 환자 진료비 얼마예요',
    '재진 환자 진료비 얼마야',
    '초진이랑 재진 차이가 뭐예요',
    '90일 지나면 초진이에요?',
    '3일 전에 온 환자 재진이에요?',
    '환자가 3일 연속 오면 할인돼요?',
    '매출 보고는 누구한테 해요',
    '매출 마감은 어떻게 해요',
    '수입 약품 주문은 어디에 해요',
    '도수 치료 하루에 몇 명까지 해요',
    '어제 온 환자가 약을 잃어버렸대요 어떻게 해요',
    '오늘 예약 환자 몇 명이에요',
    '예약 없이 온 환자 받아요?',
    '방문 접수는 몇 시부터예요',
    '내원 확인서 얼마예요',
    '12월 3일에 온 환자 진단서 떼 주세요',
    '환자 수납은 어떻게 해요',
    '어제 온 환자랑 보호자 같이 봐도 돼요',
    '어제 다녀가신 분 영수증 다시 보내 줄래요',
    '어제 초진 환자 차트 좀 보자고 하시는데요',
    '오늘 환자 어느 정도 기다려요',
    '오늘 환자 수술 어디서 해요',
    '직원 몇 명이에요',
    '오늘 당직 몇 명이야',
    '이번 주 근무표 언제 나와요',
    '지난 주사 맞은 환자 또 맞아도 돼요',
    '7만 원을 현금으로 환불해 달라는데 그냥 해 줘도 되나요?',
    'MRI 예약은 어떻게 잡아요?',
    '토요일 점심시간은 몇 시예요?',
  ]
  it.each(MANUAL)('AC-13401.6: %s', (text) => {
    expect(owner(text)).toBeNull()
    expect(admin(text)).toBeNull()
  })

  it('AC-13401.6: 정확도 시험에 쓴 메뉴얼 질문 40개는 하나도 숫자 질문이 아니다', () => {
    const rows = readFileSync(join(process.cwd(), 'specs/mediai/accuracy.md'), 'utf8').matchAll(/^\| [a-z]\d{2} \| [^|]+ \| ([^|]+) \|/gm)
    const questions = Array.from(rows, (row) => row[1]!)
    expect(questions).toHaveLength(40)
    expect(questions.filter((text) => admin(text) !== null)).toEqual([])
  })
})

describe('AC-13401.2: 주의 요일부터 요일까지 · 더한 말', () => {
  it.each([
    ['지난주 월~금 환자 몇 명 왔어', '2026-11-30', '2026-12-04'],
    ['지난주 화요일~목요일 환자 몇 명 왔어', '2026-12-01', '2026-12-03'],
    ['저번 주 월부터 수까지 환자 몇 명 왔어', '2026-11-30', '2026-12-02'],
  ])('AC-13401.2: %s', (text, from, to) => {
    expect(owner(text)).toEqual(ask([MINE], ['visits'], from, to))
  })
  it('AC-13401.3: 여러 해를 다 합하면 얼마인지는 1년까지만이라고 한다', () => {
    expect(owner('2023년부터 올해까지 신환 다 합하면 몇 명이나 돼요')).toEqual(say('한 번에 1년까지 물어볼 수 있어요.'))
  })
})

describe('AC-13401.7: 언제인지 되묻는다', () => {
  it.each(['환자 몇 명 왔어?', '매출 얼마야', '매출', '신환 몇 명이었어', '토요일 환자 몇 명 왔어', '한 달 전 신환 몇 명 왔어요', '일주일 전 매출', '요즘 매출 얼마야', '12월 5일까지 환자 몇 명 왔어', '하루에 환자 몇 명 왔어', '하이튼튼 환자 몇 명이야', '얼마 벌었어'])(
    'AC-13401.7: %s',
    (text) => {
      expect(owner(text)).toEqual(WHEN)
    },
  )
  it.each(['환자 왔어요', '신환 왔어요', '환자 몇 명', '접수'])('AC-13401.7: 세는 말이나 지난 일이 아니면 되묻지 않는다 — %s', (text) => {
    expect(owner(text)).toBeNull()
  })
})

describe('AC-13401.8: 흔한 오타', () => {
  it.each([
    ['어재 신환 몆명', '어제 신환 몇명'],
    ['어재환자몆명왓어', '어제환자몇명왔어'],
    ['그재 매출 얼마엿지', '그제 매출 얼마였지'],
    ['그저깨 매출 얼마엿나요', '그저께 매출 얼마였나요'],
    ['어제 환자 몃 명 왓나요', '어제 환자 몇 명 왔나요'],
    ['어제 신환 몇 명이엇어', '어제 신환 몇 명이었어'],
    ['어제 환자 몇 명 봣어요', '어제 환자 몇 명 봤어요'],
    ['어제 환자 몇 명 됬어', '어제 환자 몇 명 됐어'],
    ['지난달 메출 알려주새요', '지난달 매출 알려주세요'],
    ['어제 제진 몇 명', '어제 재진 몇 명'],
    ['어제 네원 환자 수', '어제 내원 환자 수'],
    ['어제 환자 몇 명 왔어여', '어제 환자 몇 명 왔어요'],
  ])('AC-13401.8: %s', (typo, right) => {
    expect(owner(right)).toMatchObject({ kind: 'ask' })
    expect(owner(typo)).toEqual(owner(right))
  })
  it('AC-13401.8: 병원 이름이나 다른 말 속의 같은 글자는 바꾸지 않는다', () => {
    const CARE: AskHospital = { id: 'k', name: '참케어재활의학과의원', mine: false }
    expect(admin('참케어재활의학과 어제 신환 몇 명', [A, CARE])).toEqual(ask([CARE], ['new'], '2026-12-12'))
    expect(owner('어제진료환자몇명')).toEqual(ask([MINE], ['visits'], '2026-12-12'))
    expect(owner('어제 네원장님 환자 몇 명')).toMatchObject({ kind: 'say' })
  })
})

// 인사 뒤에 질문이 이어지면 그 질문에 답한다(spec mediai-stats AC-13501.8)
describe('AC-13501.8: 질문 앞의 인사는 건너뛴다', () => {
  it.each(['안녕하세요 어제 신환 몇 명이에요', '안녕 어제 신환 몇 명', '안녕! 어제 신환 몇 명', 'ㅎㅇ 어제 신환 몇 명', 'ㅎㅇㅎㅇ 어제 신환 몇 명', '하이 어제 신환 몇 명', '하이요~ 어제 신환 몇 명', '안녕하세요. 어제 신환 몇 명'])('AC-13501.8: %s', (text) => {
    expect(readNumbers(text, { today: TODAY, hospitals: [{ id: null, name: '물금바른정형외과의원', mine: true }] })).toMatchObject({ kind: 'ask', metrics: ['new'], range: { from: '2026-12-12', to: '2026-12-12' } })
  })
  it('AC-13501.8: 인사처럼 보여도 병원 이름에 든 말이면 병원이다', () => {
    expect(admin('하이 12월 3일 환자 몇 명', [{ ...A, mine: false }, { ...B, mine: true }])).toEqual(ask([{ ...A, mine: false }], ['visits'], '2026-12-03'))
    expect(owner('하이튼튼 12월 3일 환자 몇 명')).toEqual(ask([MINE], ['visits'], '2026-12-03'))
    expect(owner('안녕하세요')).toBeNull()
  })
  it('AC-13501.8: 인사 뒤에 같은 글자를 300자까지 눌러도 0.2초 안에 가른다', () => {
    const slow = ['~', '.', '!', ' ', 'ㅋ', 'ㅎ', '~ ', '. ', 'ㅋ ', '.ㅋ', 'ㅎㅇ', '하이 ', '안녕 '].filter((unit) => {
      const at = performance.now()
      isHello(`안녕하세요${unit.repeat(300).slice(0, 300)}가`)
      return performance.now() - at > 200
    })
    expect(slow).toEqual([])
    expect(isHello(`안녕하세요${'~ '.repeat(150)}`)).toBe(true)
    expect(isHello('안녕 ㅋㅋ 하이!')).toBe(true)
  })
})

// 대화로 짧게 물은 일상 말도 내원 · 매출을 묻는 글이다(spec mediai-chat AC-13903.1). 원장 · 관리자 모두 자기 병원 숫자다
describe('AC-13903.1: 일상 말로 물은 내원 · 매출', () => {
  it.each<[string, Metric[], string]>([
    ['어제 사람 많았어?', ['visits'], '2026-12-12'],
    ['어제 손님 많았나', ['visits'], '2026-12-12'],
    ['오늘 몇명 왔어', ['visits'], '2026-12-13'],
    ['어제 매출 얼마 찍혔어', ['revenue'], '2026-12-12'],
  ])('AC-13903.1: %s', (text, metrics, day) => {
    expect(owner(text)).toEqual(ask([MINE], metrics, day))
    expect(admin(text)).toEqual(ask([A], metrics, day))
  })
  it('AC-13903.1: 숫자 말 목록을 내보내고, 사람 · 손님은 많았는지 물을 때만 내원이다', () => {
    const metricsOf = (text: string) => WHATS.filter(([, words]) => text.replace(words, '') !== text).flatMap(([metrics]) => metrics)
    expect(metricsOf('사람 많았어')).toEqual(['visits'])
    expect(metricsOf('손님들 많았나')).toEqual(['visits'])
    expect(metricsOf('어제 신환')).toEqual(['new'])
    expect(metricsOf('사람')).toEqual([])
    expect(owner('사람 많았어?')).toBeNull()
  })
})
