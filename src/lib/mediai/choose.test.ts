import { describe, expect, it } from 'vitest'
import type { IndexedSection } from '@/types/mediai'
import { agreeOn, choicesFor, tellChoice, type Choice } from './choose'

// 사정이 섞인 가격 질문: AI는 금액을 가린 항목 이름에서 고르기만 하고, 코드가 다시 보고 금액을 읽는다
// (spec mediai design.md 5절, 닮은 항목 시험 3차 2026-12-13)

const sec = (title: string, body: string, id = title): IndexedSection => ({ id, title, body, vec: null })
const VACCINE = sec('예방 주사 > 접종비', '백신: 독감, 값: 41,000원\n백신: 폐렴구균 13가, 값: 146,000원\n백신: 대상포진, 값: 180,000원')
const HAND = sec('도수 > 도수 값', '종류: 도수 기본, 시간: 35분, 평일: 84,000원, 토요일: 102,000원\n종류: 도수 집중, 시간: 55분, 평일: 127,000원, 토요일: 152,000원')
const MOVE = sec('도수 > 도수 날짜 옮기기', '오전 10시까지 말하면 돈을 받지 않는다. 그 뒤에는 옮김비 8천 원을 받는다.')
const CANCEL = sec('도수 > 도수 안 받겠다고 할 때', '도수를 아예 취소하는 것은 하루 전까지 말하면 무료다. 그 뒤에 취소하면 2만 원을 받는다.')
const SCAN = sec('영상 > MRI 값', '부위: 무릎, 조영제 없이: 330,000원, 조영제 넣고: 440,000원\n부위: 허리, 조영제 없이: 397,000원, 조영제 넣고: 523,000원')
const PAPER = sec('증명서 > 새로 떼는 값', '서류: 국문 소견서, 수수료: 12,000원\n서류: 영문 소견서, 수수료: 27,000원\n서류: 치료확인서, 수수료: 3,000원')
const ARM = sec('용구 > 입고 신는 용구', '이름: 팔꿈치 아대, 크기: 소 · 중 · 대, 값: 15,000원\n이름: 팔꿈치 아대, 크기: 특대, 값: 18,000원\n이름: 무릎 아대, 크기: 특대, 값: 21,000원')

const list = (q: string, ...book: IndexedSection[]) => choicesFor(q, null, book)
/** 이름에 그 말이 든 항목을 AI가 골랐다고 치고 답을 본다. 꼭지 뒤의 글은 AI가 적은 이름이다 */
const picked = (q: string, words: string[], ...rest: (IndexedSection | string)[]) => {
  const all = list(q, ...rest.filter((r): r is IndexedSection => typeof r !== 'string'))
  const chosen = words.map((w) => all.find((c) => c.label.includes(w))).filter((c): c is Choice => c !== undefined)
  expect(chosen, words.join()).toHaveLength(words.length)
  return tellChoice(q, chosen, all, rest.find((r): r is string => typeof r === 'string'))
}
const MONEY = /\d[\d,]*\s?[천만]?\s?원|무료/

// 2026-12-13 네 번째 닮은 항목 시험: 고른 것 하나만 믿으면 새 시험지마다 틀렸다. 글을 따로 읽은 쪽과 금액이 같을 때만 말한다
describe('AC-13003.7 agreeOn: 따로 읽은 둘이 같은 금액일 때만 답한다', () => {
  const MACHINE = sec('기계 치료 요금', '언제: 평일 한 번, 고압산소 60분: 74,500, 감압 치료: 43,300, 전신 냉각: 35,300\n언제: 토요일 한 번, 고압산소 60분: 86,500, 감압 치료: 49,800, 전신 냉각: 40,700\n언제: 평일 열 번 묶음, 고압산소 60분: 670,000, 감압 치료: 387,000, 전신 냉각: 315,000')
  const NERVE = sec('신경 시술 요금', '시술: 경추 신경차단술, 외래 처치실: 124,000원, 수술실: 178,000원\n시술: 요추 신경차단술, 외래 처치실: 113,000원, 수술실: 166,000원')
  const both = (q: string, words: string[], said: number[], ...rest: (IndexedSection | string)[]) => {
    const all = list(q, ...rest.filter((r): r is IndexedSection => typeof r !== 'string'))
    const chosen = words.map((w) => all.find((c) => c.label.includes(w))!)
    expect(chosen.every(Boolean), words.join()).toBe(true)
    return agreeOn(q, chosen, all, said, rest.find((r): r is string => typeof r === 'string'))
  }

  it('AC-13003.7: 금액이 같으면 그 금액이 든 자리만 조건 이름을 붙여 말한다', () => {
    const { verdict, own } = both('경추 신경차단 그거 외래 처치실에서 하믄 얼마라예? 요추 말고예', ['경추'], [124000], NERVE)
    expect(verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('124,000원'), cites: [{ id: NERVE.id }] })
    expect(verdict.answer).toContain('경추 신경차단술')
    expect(verdict.answer).not.toMatch(/113,000|166,000|178,000/)
    expect(own.map((u) => u.value)).toEqual(['124,000원'])
  })

  it('AC-13003.7: 금액이 다르거나 글을 읽은 쪽이 못 찾았으면 어느 쪽 금액도 말하지 않는다', () => {
    const q = '감압치료 수욜에 함 받아보고 싶다카네요 묶음 안하고 딱 한번만이요 얼마'
    for (const said of [[49800], [], [43300, 49800]]) {
      const { verdict, own } = both(q, ['평일 한 번'], said, MACHINE)
      expect(verdict.kind).not.toBe('answer')
      expect(verdict.answer).not.toMatch(MONEY)
      expect(verdict.cites).toEqual([])
      expect(own).toEqual([])
    }
    expect(both(q, ['평일 한 번'], [43300], MACHINE).verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('43,300원') })
    const deposit = [sec('입원 약속 > 입원 보증금', '입원을 약속할 때 22만원을 맡긴다. 퇴원할 때 병원비에서 뺀다.'), sec('입원 약속 > 입원 취소', '입원을 아예 안 하겠다고 하면 보증금에서 뺀다. 하루 전까지 말하면 48,800원, 들어오기로 한 그날 말하면 97,000원을 뺀다.')]
    expect(both('오늘 입원 예정이던분 방금 전화왔는데 그냥 안하신대요 보증금에서 얼마 빼고 돌려드려요?', ['맡긴다'], [97000], ...deposit, '입원 보증금').verdict.answer).not.toMatch(MONEY)
  })

  it('AC-13003.7: 여럿을 골랐는데 일부에만 그 금액이 있으면, 조건만 다른 것은 함께 보이고 다른 항목이면 되묻는다', () => {
    const cold = both('전신냉각 한번 해보신다는데 얼마에요', ['평일 한 번', '토요일 한 번'], [35300], MACHINE).verdict
    expect(cold).toMatchObject({ kind: 'answer', answer: expect.stringMatching(/평일 한 번[\s\S]*35,300원[\s\S]*토요일 한 번[\s\S]*40,700원/) })
    expect(cold.answer).not.toMatch(/43,300|74,500|315,000/)
    const vague = both('신경차단 맞으면 얼마냐고 전화로 물어보시는데요', ['경추', '요추'], [124000, 178000], NERVE).verdict
    expect(vague).toMatchObject({ kind: 'ask', cites: [] })
    expect(vague.answer).not.toMatch(MONEY)
    // 그 항목만의 이름이 질문에 있으면 그것만
    const named = both('경추 신경차단 맞으면 얼마냐고 하시는데요', ['경추', '요추'], [124000, 178000], NERVE).verdict
    expect(named).toMatchObject({ kind: 'answer', answer: expect.stringContaining('178,000원') })
    expect(named.answer).not.toMatch(/113,000|166,000/)
  })

  it('AC-13003.8: 둘 다 하나만 짚었어도 이름이 닮은 다른 항목과 질문의 말로 가를 수 없으면 금액 없이 되묻는다', () => {
    for (const q of ['신경차단 맞으면 얼마냐고 전화로 물어보시는데요', '허리 쪽 신경차단 외래 처치실에서 맞으시면 얼마예요']) {
      const { verdict, own } = both(q, ['경추'], [124000], NERVE)
      expect(verdict.kind, q).not.toBe('answer')
      expect(verdict.answer, q).not.toMatch(MONEY)
      expect(own, q).toEqual([])
    }
    expect(both('소견서 떼러 오셨는데 얼마예요', ['국문'], [12000], PAPER).verdict).toMatchObject({ kind: 'ask', answer: expect.stringMatching(/국문 소견서[\s\S]*영문 소견서/), cites: [] })
  })

  // 2026-12-13 독립 검토: 고른 쪽과 읽은 쪽이 같은 잘못을 했을 때. heard = AI가 적은 물은 것의 이름
  it('AC-13003.7: 제목에 여러 이름이 있거나 비고 · 옆줄에 물은 이름이 있어도 다른 항목의 금액은 말하지 않는다', () => {
    const pair = sec('독감 · 폐렴 주사', '백신: 독감, 금액: 40,000원\n폐렴 주사는 보건소로 보낸다.')
    const ride = sec('목발 · 휠체어 빌리기', '휠체어는 하루에 5천 원이다. 목발은 2주 안에 가져온다.')
    const bed = sec('보호자 침대와 이불', '이불은 하루 3천 원이다. 침대는 5층 창고에서 가져온다.')
    const noted = sec('예방 주사', '백신: 독감, 금액: 40,000원, 비고: 폐렴 주사와 같은 날 맞아도 됨\n백신: 폐렴, 금액: 130,000원, 비고: 없음')
    const care = sec('치료 요금', '치료: 체외충격파, 금액: 70,000원\n치료: 도수치료, 금액: 90,000원')
    const shots = sec('주사 값', '주사: 허리 주사, 금액: 150,000원\n주사: 어깨 주사, 금액: 100,000원')
    const kinds = (title: string, ...names: string[]) => sec(title, names.map((n, i) => `종류: ${n}, 금액: ${i + 1}5,000원`).join('\n'))
    for (const [q, heard, words, said, book] of [
      ['폐렴 주사 맞고 싶으시다는데 얼마 받으면 되나요', '폐렴 주사', ['독감'], [40000], pair],
      ['목발 빌려 가신다는데 얼마 받아요', '목발', ['휠체어'], [5000], ride],
      ['보호자 침대 쓰신다는데 얼마 받아요', '보호자 침대', ['이불'], [3000], bed],
      ['독감 맞으셨던 분이 이번엔 폐렴 주사 맞으신다는데 얼마 받아요', '폐렴 주사', ['독감'], [40000], noted],
      ['충격파 받으시던 분인데 이번엔 도수 받으신대요 얼마예요', '도수치료', ['체외충격파'], [70000], care],
      ['충격파 받으시던 분인데 이번엔 도수 받으신대요 얼마예요', '도수치료의 값', ['체외충격파', '도수치료'], [70000], care],
      ['허리 주사 맞으신 분이 도수도 받고 싶으시다는데 얼마예요', '도수치료', ['허리'], [150000], shots],
      // 고른 줄의 이름은 질문에 없고 같은 표 옆줄의 이름이 있다
      ['휠체어를 전동으로 빌리신다는데 얼마 받아요', '휠체어', ['수동'], [15000], kinds('휠체어 빌리기', '수동', '전동')],
      ['구급차 왕복으로 부르신다는데 얼마 받아요', '구급차', ['편도'], [15000], kinds('구급차', '편도', '왕복')],
      ['무릎 보조기 수입으로 하신다는데 얼마 받아요', '무릎 보조기', ['국산'], [15000], kinds('무릎 보조기', '국산', '수입')],
      ['대상포진 사백신 맞으신다는데 얼마 받아요', '대상포진', ['생백신'], [150000], sec('예방 주사', '백신: 대상포진 생백신, 금액: 150,000원\n백신: 폐렴, 금액: 130,000원')],
      ['목발 사 가신다는데 얼마 받아요', '목발', ['빌리기'], [5000], sec('물품', '물품: 목발 빌리기, 금액: 5,000원\n물품: 휠체어 빌리기, 금액: 10,000원')],
      ['구급차 왕복으로 부르신다는데 얼마 받아요', '구급차', ['편도'], [80000], sec('구급차', '구급차는 편도 8만 원이다.')],
      // AI가 이름을 못 적었으면 질문에서 코드가 뽑은 이름으로 견준다
      ['독감 걸렸다 나으신 분이 폐렴 주사 맞으러 오셨는데 얼마예요', '주사', ['독감'], [40000], sec('예방 주사', '백신: 독감, 금액: 40,000원\n백신: 대상포진, 금액: 180,000원')],
      ['충격파 받으시던 분인데 이번엔 도수 받으신대요 얼마예요', '치료', ['체외충격파'], [70000], care],
      // 함께 받는 것으로 적힌 이름은 그 금액의 항목이 아니다
      ['도수치료 받으러 오셨는데 얼마 받으면 되나요', '도수치료', ['같이'], [50000], sec('치료 요금', '도수와 같이 받으면 충격파는 5만 원이다.\n충격파만 받으면 7만 원이다.')],
      ['허리 아파 오신 분이 견인치료 받으신다는데 얼마 받아요', '', ['허리'], [120000], sec('물품 값', '물품: 허리 보조기, 금액: 120,000원\n물품: 목 보조기, 금액: 60,000원')],
      ['대상포진을 사백신으로 맞으신다는데 얼마 받아요', '대상포진', ['생백신'], [15000], kinds('대상포진 주사', '생백신', '사백신')],
    ] as const) {
      const all = list(q, book)
      const chosen = words.map((w) => all.find((c) => c.label.split(': ').slice(1).join(': ').includes(w))!)
      expect(chosen.every(Boolean), q).toBe(true)
      const { verdict } = agreeOn(q, chosen, all, said, '', heard)
      expect(verdict.kind, q).not.toBe('answer')
      expect(verdict.answer, q).not.toMatch(MONEY)
    }
    const all = list('휠체어를 전동으로 빌리신다는데 얼마 받아요', kinds('휠체어 빌리기', '수동', '전동'))
    expect(agreeOn('휠체어를 전동으로 빌리신다는데 얼마 받아요', [all[1]], all, [25000], '휠체어', '휠체어').verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('25,000원') })
    const both2 = list('충격파 받으시던 분인데 이번엔 도수 받으신대요 얼마예요', care)
    expect(agreeOn('충격파 받으시던 분인데 이번엔 도수 받으신대요 얼마예요', [both2[1]], both2, [90000], '', '도수치료의 값').verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('90,000원') })
  })

  it('AC-13003.7: 줄이나 문장에 적힌 이름을 묻지 않았으면 제목이 물은 이름이어도 그 금액을 말하지 않는다', () => {
    const at = (q: string, word: string, book: IndexedSection) => {
      const all = list(q, book)
      return { all, one: all.find((c) => c.label.split(': ').slice(1).join(': ').includes(word))! }
    }
    for (const [q, heard, word, said, book] of [
      ['보호자 침대 쓰신다는데 얼마 받아요', '보호자 침대', '이불', [3000], sec('보호자 침대', '이불은 하루 3천 원이다. 침대는 5층 창고에서 가져온다.')],
      ['CD 구워 달라시는데 얼마 받아요', 'CD', '필름', [5000], sec('CD와 필름 복사', '필름은 한 장에 5천 원이다. CD는 원무과에서 굽는다.')],
      ['목발 빌려 가신다는데 얼마 받아요', '목발', '휠체어', [5000], sec('목발이나 휠체어 빌리기', '휠체어는 하루에 5천 원이다. 목발은 2주 안에 가져온다.')],
      ['폐렴 주사 맞고 싶으시다는데 얼마 받아요', '폐렴 주사', '독감', [40000], sec('독감하고 폐렴 주사', '독감은 4만 원이다. 폐렴 주사는 보건소로 보낸다.')],
      ['폐렴 주사 맞고 싶으시다는데 얼마 받아요', '폐렴 주사', '독감', [40000], sec('독감 폐렴 주사', '백신: 독감, 금액: 40,000원\n폐렴 주사는 보건소로 보낸다.')],
      // 빌린다 · 국산 · 편도가 제목에만 적혀 있다
      ['목발 사고 싶으시다는데 얼마 받아요', '목발', '목발', [5000], sec('물품 대여', '물건: 목발, 금액: 5,000원\n물건: 휠체어, 금액: 10,000원')],
      ['허리 보조기 수입으로 하신다는데 얼마 받아요', '허리 보조기', '허리', [120000], sec('국산 보조기', '물건: 허리 보조기, 금액: 120,000원\n물건: 손목 보조기, 금액: 30,000원')],
      ['구급차 왕복으로 부르신다는데 얼마 받아요', '구급차', '시내', [80000], sec('구급차 편도 요금', '거리: 시내, 금액: 80,000원\n거리: 시외, 금액: 150,000원')],
      // 함께 받을 때의 금액
      ['도수 받으러 오셨는데 얼마 받아요', '도수', '같이', [120000], sec('치료 값', '도수와 충격파를 같이 받으면 12만 원이다. 도수만 받으면 9만 원이다.')],
      ['독감 주사 맞으러 오셨는데 얼마 받아요', '독감 주사', '함께', [150000], sec('주사 값', '독감은 폐렴과 함께 맞으면 15만 원이다. 독감만 맞으면 4만 원이다.')],
      ['도수 받으신다는데 얼마 받아요', '도수', '도수 +', [120000], sec('묶음 요금', '묶음: 도수 + 충격파, 금액: 120,000원\n묶음: 충격파 + 주사, 금액: 100,000원')],
      // 바른 줄을 골랐어도 보증금 · 판독을 물었으면 하루 값 · 촬영 값이 아니다
      ['휠체어 보증금 얼마 받는지 물으시는데 얼마예요', '휠체어 보증금', '휠체어', [5000], sec('휠체어 빌리기', '물건: 휠체어, 하루: 5,000원, 보증금: 30,000원')],
      // 같은 줄의 두 열 이름이 다 나오면(초진 때 · 재진인데) 글을 읽은 쪽이 하나를 말해도 어느 쪽인지 모른다
      ['하루만 쓰신다던 분이 휠체어 한 주로 늘리신대요 얼마 받아요', '휠체어', '휠체어', [5000], sec('휠체어 빌리기', '물건: 휠체어, 하루: 5,000원, 한 주: 20,000원')],
      ['초진 때 도수 60분 하신 분이 재진인데 60분 얼마 받아요', '도수 60분', '60분', [120000], sec('도수치료', '시간: 60분, 초진: 120,000원, 재진: 110,000원')],
      ['MRI 판독만 맡기신다는데 얼마 받아요', 'MRI 판독', 'MRI는', [400000], sec('MRI 판독', 'MRI는 40만 원이다. 다른 병원 사진 판독은 3만 원이다.')],
      // 글로 적은 옆 항목을 물었다
      ['프롤로를 포도당으로 맞으신다는데 얼마 받아요', '프롤로', '콜라겐', [200000], sec('프롤로 주사', '콜라겐을 넣으면 20만 원이다. 포도당만 넣으면 8만 원이다.')],
      // AI가 이름을 두루뭉술하게 적었고 질문에 다른 항목 이름도 있다
      ['독감 맞으신 분이 폐렴도 맞으신다는데 얼마예요', '예방접종', '독감', [40000], sec('예방 주사', '백신: 독감, 금액: 40,000원\n백신: 폐렴, 금액: 130,000원')],
      ['물리치료 받으시고 나서 도수 받으신다는데 얼마예요', '', '물리', [12000], sec('치료 요금', '치료: 물리치료, 금액: 12,000원\n치료: 도수치료, 금액: 90,000원')],
    ] as const) {
      const { all, one } = at(q, word, book)
      expect(one, q).toBeDefined()
      const { verdict } = agreeOn(q, [one], all, said, '', heard)
      expect(verdict.kind, q).not.toBe('answer')
      expect(verdict.answer, q).not.toMatch(MONEY)
    }
    // 종류를 안 밝혔으면 둘 다 보인다
    const kinds = sec('건강검진', '묶음: 기본, 금액: 100,000원\n묶음: 종합, 금액: 300,000원')
    const check = list('건강검진 받으신다는데 얼마 받아요', kinds)
    expect(agreeOn('건강검진 받으신다는데 얼마 받아요', check, check, [100000, 300000], '건강검진').verdict.answer).toMatch(/100,000원[\s\S]*300,000원/)
    // 줄에 이름이 없으면(40분 · 초진 · 4가) 제목이 그 줄의 이름이다
    for (const [q, heard, word, said, book, shown] of [
      ['도수 40분 받으신다는데 얼마 받아요', '도수 40분', '40분', [90000], sec('도수치료 (40분 · 60분)', '시간: 40분, 금액: 90,000원\n시간: 60분, 금액: 120,000원'), '90,000원'],
      ['도수 처음 받으신다는데 얼마 받아요', '도수', '초진', [90000], sec('도수치료 (초진 / 재진)', '구분: 초진, 금액: 90,000원\n구분: 재진, 금액: 80,000원'), '90,000원'],
      ['토요일에 도수 받으신다는데 얼마 받아요', '도수', '토요일', [110000], sec('도수치료 요금 (평일 · 토요일)', '언제: 평일, 금액: 90,000원\n언제: 토요일, 금액: 110,000원'), '110,000원'],
      ['독감 주사 4가로 맞으신다는데 얼마 받아요', '독감 주사 4가', '4가', [40000], sec('독감 주사 (3가 / 4가)', '종류: 3가, 금액: 30,000원\n종류: 4가, 금액: 40,000원'), '40,000원'],
      ['상급 병실 1인실 쓰신다는데 하루 얼마 받아요', '상급 병실 1인실', '1인실', [150000], sec('상급 병실 · 보호자 침대 요금', '항목: 1인실, 하루: 150,000원\n항목: 보호자 침대, 하루: 5,000원'), '150,000원'],
      // 아니라고 말한 일(취소)이 질문에 함께 나와도 물은 일(변경)의 줄이면 된다
      ['오늘 도수 환자가 시간만 바꾸겠대요 취소는 아니고 얼마 받아요', '도수', '변경하면', [10000], sec('도수 당일 취소와 변경', '도수치료를 당일에 취소하면 3만 원을 받는다. 당일에 시간만 변경하면 1만 원을 받는다.'), '1만 원'],
      // 안내 문장에 제목 이름이나 그 일이 또 나와도 바른 줄이면 된다
      ['전동 휠체어 쓰신다는데 얼마 받아요', '전동 휠체어', '전동', [20000], sec('휠체어', '종류: 수동, 금액: 5,000원\n종류: 전동, 금액: 20,000원\n휠체어는 신분증을 맡기고 빌려 간다.'), '20,000원'],
      ['어깨 프롤로 맞으신다는데 얼마 받아요', '어깨 프롤로', '어깨', [100000], sec('프롤로 주사', '부위: 어깨, 금액: 100,000원\n부위: 무릎, 금액: 80,000원\n프롤로는 일주일에 한 번 맞는다.'), '100,000원'],
      ['어깨 충격파 받으신다는데 얼마 받아요', '어깨 충격파', '어깨', [70000], sec('충격파', '충격파는 5만 원이다. 어깨는 7만 원이다.'), '7만 원'],
      ['도수 취소하신다는데 얼마 받아요', '도수 취소', '도수', [20000], sec('예약 취소', '치료: 도수, 금액: 20,000원\n치료: 충격파, 금액: 10,000원\n전날까지 취소하면 돈을 받지 않는다.'), '20,000원'],
      ['사물함 열쇠 잃어버리셨다는데 얼마 받아요', '사물함 열쇠', '사물함', [10000], sec('분실', '물건: 사물함 열쇠, 금액: 10,000원\n잃어버리면 바로 데스크에 말한다.'), '10,000원'],
      // 제품 · 사람 이름이 적힌 줄도 제목이 물은 이름이고 다른 글에 그 이름이 따로 없으면 그 항목이다
      ['연골 주사 맞으신다는데 얼마 받아요', '연골 주사', '시노비안', [80000], sec('연골 주사', '제품: 시노비안, 금액: 80,000원, 간격: 일주일'), '80,000원'],
      ['휠체어 빌려 가신다는데 얼마 받아요', '휠체어', '신분증', [5000], sec('휠체어 빌리기', '신분증을 맡기고 하루에 5천 원을 받는다.'), '5천 원'],
      ['영상 CD 구워 달라시는데 얼마 받아요', '영상 CD', '방사선사', [10000], sec('영상 CD 복사', '방사선사가 구워 주고 한 장에 만 원을 받는다.'), '만 원'],
      ['주차비 얼마 받는지 물으시는데 얼마예요', '주차비', '진료', [1000], sec('주차', '진료 보신 분은 두 시간까지 무료이고 그 뒤로 한 시간에 1천 원을 받는다.'), '1천 원'],
      ['도수 패키지로 끊으신다는데 얼마 받아요', '도수 패키지', '도수', [900000], sec('패키지', '상품: 도수 10회 + 충격파 2회, 금액: 900,000원'), '900,000원'],
      ['휠체어 보증금 얼마 받는지 물으시는데 얼마예요', '휠체어 보증금', '휠체어', [30000], sec('휠체어 빌리기', '물건: 휠체어, 하루: 5,000원, 보증금: 30,000원'), '30,000원'],
      ['재활의학과 진료 보신다는데 예약금 얼마 받아요', '재활의학과 예약금', '예약금', [10000], sec('재활의학과 예약', '예약금은 1만 원이다.'), '1만 원'],
    ] as const) {
      const { all, one } = at(q, word, book)
      expect(agreeOn(q, [one], all, said, '', heard).verdict, q).toMatchObject({ kind: 'answer', answer: expect.stringContaining(shown) })
    }
  })

  it('AC-13003.7: 여럿을 골랐어도 질문이 하나만 말했으면 그것만 말한다', () => {
    const shots = sec('예방 주사', '백신: 독감, 1회 비용: 40,000원\n백신: 폐렴구균, 1회 비용: 130,000원')
    const one = both('아버님이 폐렴은 맞으셨고 독감도 궁금해하시는데 독감은 얼마예요', ['독감', '폐렴구균'], [40000], shots, '독감').verdict
    expect(one).toMatchObject({ kind: 'answer', answer: expect.stringContaining('40,000원') })
    expect(one.answer).not.toContain('130,000')
    const care = sec('치료 요금', '치료: 도수치료, 초진 값: 90,000원, 재진 값: 80,000원\n치료: 체외충격파, 초진 값: 70,000원, 재진 값: 60,000원')
    expect(both('도수 한번 받아보신다는데 얼마예요', ['도수치료', '체외충격파'], [90000], care).verdict.answer).not.toMatch(/70,000|60,000/)
  })

  it('AC-13003.7: 비고 칸에 적힌 옛 값도 같은 자리의 금액으로 본다', () => {
    const shop = sec('병동에서 파는 것', '물건: 세면도구 세트, 지금 값: 9,700원, 적어 둘 것: 10월 전에는 8,200원이었다')
    expect(both('세면도구세트 9월에 사가신분이 영수증 다시 끊어달래요 그때 얼마였지', ['세면도구'], [8200], shop).verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('8,200원') })
  })

  it('AC-13003.7: 둘이 같아도 물은 이름이 없거나 조건 · 일이 다르거나 안 적힌 자리의 금액은 말하지 않는다', () => {
    const care = sec('치료 요금', '치료: 체외충격파, 금액: 70,000원\n치료: 도수치료, 금액: 70,000원\n치료: 증식치료, 금액: 90,000원')
    const shots = sec('예방 주사', '백신: 폐렴구균, 금액: 130,000원\n백신: 대상포진, 금액: 180,000원')
    for (const [q, word, said, book] of [
      ['독감 검사 받으러 오셨는데 얼마예요', '독감', 41000, VACCINE],
      ['조영제 없이 무릎 MRI 찍는 분인데 얼마예요', '무릎', 440000, SCAN],
      ['손목 반깁스 하신 분 얼마 받아요', '발목', 60000, sec('깁스 값', '부위: 손목, 반깁스: 40,000원\n부위: 발목, 반깁스: 60,000원')],
      ['토요일에 도수 기본 받으시면 얼마예요', '도수 기본', 84000, HAND],
      // 둘 다 같은 엉뚱한 항목을 짚었다
      ['독감 주사 값?', '폐렴', 130000, shots],
      ['열나서 오신 분이 독감 주사 맞고 싶다는데 얼마 받으면 되나요', '폐렴', 130000, shots],
      ['소견서 떼러 오신 분인데 얼마 받아요', '진단서', 20000, sec('서류 값', '서류: 진단서, 값: 20,000원\n서류: 확인서, 값: 3,000원')],
      ['허리 아파 오신 분이 견인치료 받아보신다는데 얼마예요', '어르신', 80000, sec('치료 값', '도수치료는 9만 원이다. 어르신은 8만 원이다. 충격파는 7만 원이다.')],
      // 금액이 우연히 같다
      ['어깨 아파 오신 분 도수 한번 받아보신다는데 얼마예요', '체외충격파', 70000, care],
      // 물은 일이나 조건이 근거에 없다
      ['도수 예약하신 분이 취소하신다는데 얼마 받아야 돼요', '도수치료', 70000, care],
      ['도수 예약 바꾸신다는데 얼마 받아야 돼요', '도수치료', 70000, care],
      ['작년에 도수 받으신 분이 영수증 달라시는데 그때 얼마였어요', '도수치료', 70000, care],
      ['토요일에 도수 받으러 오신다는데 얼마예요', '도수치료', 70000, care],
      ['밤 아홉시에 오신 분인데 야간이면 도수 얼마 받아요', '도수치료', 70000, care],
      ['초등학생 아이 폐렴 주사 맞히러 오셨는데 얼마예요', '폐렴', 130000, shots],
      ['양쪽 어깨 다 주사 맞으시겠다는데 얼마 받아요', '어깨', 100000, sec('주사 값', '주사: 어깨 관절 주사, 금액: 100,000원\n주사: 허리 주사, 금액: 150,000원')],
      ['진단서 잃어버리셔서 다시 떼러 오셨는데 얼마예요', '진단서', 20000, sec('서류 값', '서류: 진단서, 값: 20,000원\n서류: 확인서, 값: 3,000원')],
      ['작년에 확인서 떼가신 분이 그거 똑같이 한통 더 달라시는데 얼마', '확인서', 3000, sec('서류 값', '서류: 진단서, 값: 20,000원\n서류: 확인서, 값: 3,000원')],
      ['진단서 떼러 오셨는데 얼마예요', '재발급', 1000, sec('서류', '서류: 진단서 재발급, 값: 1,000원\n서류: 진단서, 값: 20,000원')],
    ] as const) {
      const { verdict } = both(q, [word], [said], book)
      expect(verdict.kind, q).not.toBe('answer')
      expect(verdict.answer, q).not.toMatch(MONEY)
    }
    expect(both('팔꿈치 특대 아대 사러 오신대요 얼마예요', ['특대'], [18000], ARM).verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('18,000원') })
    expect(both('도수 받으실 분인데 취소하시는 건 절대 아니고요 얼마인지만 여쭤보세요', ['도수치료'], [70000], care).verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('70,000원') })
    expect(both('2인실 쓰실 분이 하룻밤에 얼마냐고 하세요', ['2인실'], [80000], sec('병실료', '병실: 2인실, 하루: 80,000원\n병실: 4인실, 하루: 40,000원')).verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('80,000원') })
  })
})

// 2026-12-13 독립 검토: AI가 이렇게 골랐을 때 코드가 막지 못하던 것들
describe('AC-13003.7 tellChoice: 검토에서 나온 틀린 고르기', () => {
  it('AC-13003.7: 조영제 없는 MRI를 물었는데 조영제 줄을 골랐으면 그 값을 말하지 않는다', () => {
    const scan = sec('영상 검사', '항목: MRI, 금액: 450,000원\n항목: MRI(조영제), 금액: 600,000원')
    for (const q of ['조영제 없는 MRI 찍으러 오셨는데 얼마예요', '조영제 안 쓰는 MRI는 얼마 받나요', '조영제 말고 그냥 MRI 얼마예요'])
      expect(picked(q, ['조영제'], scan, 'MRI').verdict.answer, q).not.toContain('600,000')
    expect(picked('조영제 없이 무릎 MRI 찍는 분인데 얼마예요', ['무릎'], SCAN, '무릎 MRI').verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('330,000원') })
    expect(picked('조영제 없이 무릎 MRI 찍는 분인데 얼마예요', ['무릎'], SCAN, '무릎 MRI').verdict.answer).not.toContain('440,000')
  })

  it('AC-13003.7: 조영제 없는 값이 따로 있으면 바르게 고른 것은 말하고 보통 값을 고른 것은 말하지 않는다', () => {
    const scan = sec('MRI 값', '항목: MRI, 금액: 450,000원\n항목: MRI(조영제 없이), 금액: 400,000원')
    const q = '조영제 없이 MRI 찍으시면 얼마예요'
    expect(picked(q, ['조영제'], scan, '조영제 없이 MRI').verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('400,000원') })
    const all = list(q, scan)
    expect(tellChoice(q, all.filter((c) => !c.label.includes('조영제')), all, 'MRI').verdict.answer).not.toContain('450,000')
  })

  it('AC-13003.7: 검진 표의 소변 · 혈액형을 검사로, 관절 주사 표의 프롤로를 치료로 물어도 말하고, 다른 물건은 말하지 않는다', () => {
    const tests = sec('검진', '항목: 혈액형, 금액: 10,000원\n항목: 소변, 금액: 5,000원')
    expect(picked('혈액형 검사 받으시면 얼마예요', ['혈액형'], tests, '혈액형 검사').verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('10,000원') })
    const both = sec('건강검진 · 예방접종', '항목: 혈액형, 금액: 10,000원\n항목: 간염, 금액: 30,000원')
    expect(picked('혈액형 검사 하시면 얼마예요', ['혈액형'], both, '혈액형 검사').verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('10,000원') })
    expect(picked('간염 검사 하시면 얼마예요', ['간염'], both, '간염 검사')).toMatchObject({ own: [] })
    const plain = sec('주사 값', '항목: 대상포진, 금액: 180,000원\n항목: 독감, 금액: 40,000원')
    expect(picked('대상포진 치료 받으시면 얼마예요', ['대상포진'], plain, '대상포진 치료')).toMatchObject({ own: [] })
    const joint = sec('관절 주사', '항목: 프롤로, 금액: 50,000원\n항목: 히알루론산, 금액: 60,000원')
    expect(picked('프롤로 치료 받으시면 얼마예요', ['프롤로'], joint, '프롤로 치료').verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('50,000원') })
    const foot = sec('엑스레이', '발목 엑스레이는 1만 원이다.')
    expect(picked('발목 보조기 차시는 분 얼마예요', ['발목'], foot, '발목 보조기').verdict.answer).not.toContain('1만 원')
  })

  it('AC-13003.7: 검사를 물었는데 주사 값을 · 치료비를 물었는데 주사 값을 골랐으면 말하지 않는다', () => {
    const shots = sec('예방접종 값', '항목: 독감, 금액: 40,000원\n항목: 대상포진, 금액: 180,000원')
    expect(picked('열이 나는데 독감 검사 얼마예요', ['독감'], shots, '독감 검사')).toMatchObject({ verdict: { kind: 'none' }, own: [] })
    expect(picked('대상포진 치료비 얼마예요 하고 전화 왔어요', ['대상포진'], shots, '대상포진 치료비')).toMatchObject({ verdict: { kind: 'none' }, own: [] })
    expect(picked('독감 주사 맞으러 오신 분 얼마예요', ['독감'], shots, '독감 주사').verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('40,000원') })
  })

  it('AC-13003.7: 타수 · 차수 · 적용일처럼 금액이 아닌 칸에 원을 붙이지 않는다', () => {
    const wave = sec('충격파', '부위: 어깨, 타수: 2,000, 금액: 70,000원')
    const told = picked('어깨 아파서 오셨는데 충격파 치면 얼마예요', ['어깨'], wave, '어깨 충격파').verdict
    expect(told).toMatchObject({ kind: 'answer', answer: expect.stringContaining('70,000원') })
    expect(told.answer).not.toContain('2,000원')
    const dated = sec('접종비', '(단위: 원)\n백신: 독감, 차수: 1, 적용일: 2026.10.01, 금액: 40,000')
    const flu = picked('독감 주사 맞으러 오신 분 얼마예요', ['독감'], dated, '독감 주사').verdict
    expect(flu).toMatchObject({ kind: 'answer', answer: expect.stringContaining('40,000원') })
    expect(flu.answer).not.toMatch(/01원|1원/)
  })
})

describe('AC-13003.7 choicesFor: AI에게 보일 항목 이름', () => {
  it('AC-13003.7: 같은 표의 같은 이름은 한 항목이고 갈래는 괄호에 적으며 금액은 어디에도 없다', () => {
    const got = list('도수 얼마', HAND, MOVE, SCAN).map((c) => c.label)
    expect(got).toContain('도수 값: 도수 기본 (35분, 평일, 토요일)')
    expect(got).toContain('MRI 값: 무릎 (조영제 없이, 조영제 넣고)')
    expect(got.find((l) => l.includes('옮김비'))).toBe('도수 날짜 옮기기: 그 뒤에는 옮김비 ○원을 받는다.')
    for (const label of got) expect(label).not.toMatch(MONEY)
  })

  it('AC-13003.7: 금액이 든 꼭지만 놓고 질문에 가까운 차례로 고르고, 항목은 22개를 넘기지 않는다', () => {
    const far = Array.from({ length: 12 }, (_, i) => sec(`물품 ${i}`, Array.from({ length: 10 }, (_, n) => `이름: 물품${i}번${n}, 값: ${n + 1},000원`).join('\n')))
    const got = list('독감 접종 얼마', sec('독감 접종', '독감 접종은 10월부터 한다. 문진표를 먼저 받는다.'), VACCINE, ...far)
    expect(got[0].units[0].section.id).toBe(VACCINE.id)
    expect(got.some((c) => c.units[0].section.id === '독감 접종')).toBe(false)
    expect(got.length).toBeLessThanOrEqual(22)
    expect(choicesFor('독감 얼마', null, [])).toEqual([])
  })
})

describe('AC-13003.7 tellChoice: 고른 항목을 코드가 다시 보고 금액을 읽는다', () => {
  it('AC-13003.7: 맞게 고르면 그 줄의 금액과 근거만이다', () => {
    const { verdict, own } = picked('할아버지 한분 폐렴주사 맞고 가신다는데 독감은 이미 맞으셨대요 얼마 받으면 되나요', ['폐렴구균'], VACCINE, '폐렴주사')
    expect(verdict).toMatchObject({ kind: 'answer', cites: [{ id: VACCINE.id, quotes: ['백신: 폐렴구균 13가, 값: 146,000원'] }] })
    expect(verdict.answer).toContain('146,000원')
    expect(verdict.answer).not.toContain('41,000')
    expect(own.map((u) => u.value)).toEqual(['146,000원'])
  })

  it('AC-13003.8: 고른 것과 물은 말이 하나도 안 겹치면 금액을 말하지 않고 이름만 보인다', () => {
    const { verdict, own } = picked('열나는 손님이 독감 주사 맞고 싶다는데 얼마예요', ['폐렴구균'], sec('예방 주사', '백신: 폐렴구균 13가, 값: 146,000원'))
    expect(verdict).toMatchObject({ kind: 'none', cites: [] })
    expect(verdict.answer).toMatch(/^현재 매뉴얼에서 .*가격을 확인하지 못했습니다\.\n이름이 비슷한 것 가운데 가격이 있는 것: 폐렴구균/)
    expect(verdict.answer).not.toMatch(MONEY)
    expect(own).toEqual([])
  })

  it('AC-13003.8: 몸 이름 · 일 · 셈이 질문과 다르면 금액을 말하지 않는다', () => {
    for (const [q, word, book] of [
      ['발목 접질리신분 엠알아이 찍고싶다는데 비용이요', '무릎', SCAN],
      ['오늘 도수를 내일로 옮겨달래요 예약 변경이요 얼마 받아요', '아예 취소', CANCEL],
      ['도수 집중 70분으로 하고 싶대요 얼마예요', '도수 집중', HAND],
    ] as const) {
      const { verdict, own } = picked(q, [word], book)
      expect(verdict.kind, q).not.toBe('answer')
      expect(verdict.answer, q).not.toMatch(MONEY)
      expect(own, q).toEqual([])
    }
  })

  it('AC-13003.8: 한 꼭지의 이어진 문장을 함께 골랐으면 함께 보인다', () => {
    const { verdict, own } = picked('오늘 도수를 내일로 옮겨달래요 안 오는건 아니구 날짜만요 지금 11시반인데 얼마 받아야돼요?', ['오전 10시', '옮김비'], MOVE)
    expect(verdict).toMatchObject({ kind: 'answer', answer: expect.stringMatching(/오전 10시까지[\s\S]*옮김비 8천 원/) })
    expect(own).toHaveLength(2)
  })

  it('AC-13003.8: 도수 값을 물었는데 도수 날짜를 옮기는 값을 말하지 않는다', () => {
    expect(picked('도수 기본이고 화요일이에요 얼마라고 할까요', ['옮김비'], MOVE, '도수 기본').verdict.kind).not.toBe('answer')
  })

  it('AC-13003.7: 질문의 조건으로 정해지는 갈래는 그 갈래만이다', () => {
    const sat = picked('도수 집중으로 55분짜리요 토욜에 잡으면 얼마에용', ['도수 집중'], HAND)
    expect(sat.own.map((u) => u.value)).toEqual(['152,000원'])
    const big = picked('팔꿈치에 끼우는 아대 특대로 달라고하심 무릎꺼 말고요 얼마죠', ['팔꿈치 아대'], ARM)
    expect(big.own.map((u) => u.value)).toEqual(['18,000원'])
  })

  it('AC-13003.8: 갈래가 질문으로 안 정해지면 조건 이름을 붙여 함께 보인다', () => {
    const { verdict } = picked('도수 기본으로 받고 싶다고 하시는데 얼마예요', ['도수 기본'], HAND)
    expect(verdict).toMatchObject({ kind: 'answer', answer: expect.stringMatching(/평일: 84,000원[\s\S]*토요일: 102,000원/) })
  })

  it('AC-13003.7: 아니라는 말이 붙은 말로는 갈래를 버리지 않는다', () => {
    const { own } = picked('허리 엠알아이 조영제 안 넣고 찍으면 얼마예요', ['허리'], SCAN)
    expect(own.map((u) => u.value)).toContain('397,000원')
  })

  it('AC-13003.8: 이름이 닮은 항목이 있는데 물은 말로 가를 수 없으면 되묻는다', () => {
    const { verdict } = picked('보험사에 낸다고 소견서 하나 써달라시는데 수납 얼마로 잡아요', ['국문 소견서'], PAPER, '소견서')
    expect(verdict).toMatchObject({ kind: 'ask', cites: [] })
    expect(verdict.answer).toContain('국문 소견서')
    expect(verdict.answer).toContain('영문 소견서')
    expect(verdict.answer).not.toMatch(MONEY)
    // 가르는 말이 있으면 답한다(영어 = 영문)
    expect(picked('외국 보험사에 낸다고 소견서를 영어로 받고 싶으시대요 얼마예요', ['영문 소견서'], PAPER).own.map((u) => u.value)).toEqual(['27,000원'])
  })

  it('AC-13003.7: 흔한 이름도 바로 그 이름의 항목이면 되묻지 않고, 이름 말이 사람이어도 알아본다', () => {
    const paper = sec('서류 떼는 값', '서류: 소견서, 발급: 11,900원, 재발급: 4,000원\n서류: 영문 소견서, 발급: 27,000원, 재발급: 9,000원')
    expect(picked('소견서 첨 떼는건데 얼마', ['값: 소견서'], paper, '소견서').own.map((u) => u.value)).toEqual(['11,900원'])
    expect(picked('영문 소견서 첨 떼는건데 얼마', ['값: 소견서'], paper, '영문 소견서').verdict.answer).not.toMatch(MONEY)
    const home = sec('방문 요금', '항목: 간호사 방문 주사, 평일: 48,000원, 토요일: 59,500원\n항목: 의사 방문 진료, 평일: 90,000원, 토요일: 110,000원')
    const q = '할머니가 거동이 안되셔서 이번 토요일에 간호사가 집에 가서 주사 놔드리기로 했는데 요금 얼마 받아야 돼요?'
    expect(picked(q, ['간호사'], home).own.map((u) => u.value)).toEqual(['59,500원'])
    expect(picked(q, ['의사 방문'], home).verdict.answer).not.toMatch(MONEY)
  })

  it('AC-13003.8: 여럿을 골랐으면 물은 말이 든 것만 남기고, 그래도 여럿이면 되묻는다', () => {
    expect(picked('도수 집중 토욜에 잡으면 얼마에용', ['도수 집중', '무릎'], HAND, SCAN).own.map((u) => u.value)).toEqual(['152,000원'])
    expect(picked('백신 하나 맞고 가신다는데 얼마예요', ['독감', '폐렴구균', '대상포진'], VACCINE, '백신').verdict).toMatchObject({ kind: 'ask', cites: [] })
  })

  it('AC-13003.8: 둘을 함께 물었고 이름이 다 질문에 있으면 나란히 답한다', () => {
    const { own } = picked('어머님이 독감이랑 대상포진 같이 맞고 싶다는데 얼마에요', ['독감', '대상포진'], VACCINE)
    expect(own.map((u) => u.value)).toEqual(['41,000원', '180,000원'])
  })

  it('AC-13003.7: 같은 이름 말 앞에 메뉴얼에 없는 말이 붙어 있으면 다른 것일 수 있어 되묻는다', () => {
    const chair = sec('빌려주는 물건', '물건: 휠체어, 하루 빌리는 값: 3,000원')
    expect(picked('어르신이 전동휠체어 빌리는거 하루 얼마냐는데요', ['휠체어'], chair).verdict.answer).not.toMatch(MONEY)
    expect(picked('어르신이 전동 휠체어 빌리고 싶대요 하루 얼마예요', ['휠체어'], chair).verdict.answer).not.toMatch(MONEY)
    expect(picked('어르신이 휠체어 빌리고 싶대요 하루 얼마예요', ['휠체어'], chair).verdict.answer).toContain('3,000원')
  })

  it('AC-13003.7: AI가 적은 물은 것의 이름 말이 고른 항목에 없으면 다른 것이다', () => {
    const jabs = sec('예방 주사', '백신: 대상포진(생백신), 값: 150,000원\n백신: 독감 4가, 값: 41,000원')
    const gone = picked('대상포진 싱그릭스로 맞고 싶다고 하시는데 얼마예요', ['대상포진'], jabs, '대상포진 싱그릭스')
    expect(gone.verdict).toMatchObject({ kind: 'none', cites: [] })
    expect(gone.verdict.answer).not.toMatch(MONEY)
    expect(picked('대상포진 맞고 싶다고 하시는데 얼마예요', ['대상포진'], jabs, '대상포진').own.map((u) => u.value)).toEqual(['150,000원'])
    // 둘을 함께 물었으면 둘을 합쳐서 본다
    expect(picked('독감이랑 대상포진 같이 맞고 싶다는데 얼마에요', ['독감', '대상포진'], jabs, '독감 대상포진').own).toHaveLength(2)
    // 흔한 말이라도 물은 것의 갈래를 정하는 말(MRI · 진단서)이 없으면 다른 것이다
    const ankle = sec('아대', '이름: 발목 아대, 값: 15,000원')
    expect(picked('발목 접질리신분 엠알아이 찍고싶다는데 비용이요', ['발목'], ankle, '발목 엠알아이').verdict).toMatchObject({ kind: 'none', cites: [] })
    expect(picked('발목에 끼는 보조기 달라는데 얼마예요', ['발목'], ankle, '발목 보조기').verdict.kind).toBe('answer')
    // 붙여 적은 이름(피검사)은 '피'와 '검사'로 나눠 적힌 표에서도 찾는다
    const blood = sec('피 · 소변 검사 값', '항목: 갑상선 기능, 값: 33,100원\n항목: 간 기능, 값: 12,000원')
    expect(picked('갑상선 피검사 하고 싶다고 하시는데 얼마예요', ['갑상선'], blood, '갑상선 피검사').own.map((u) => u.value)).toEqual(['33,100원'])
    // '2천타 치는 것'의 '치는'은 이름이 아니다
    const wave = sec('충격파', '세기: 2,000타, 값: 60,000원')
    expect(picked('충격파 2천타 치는 거 받고 싶대요 얼마예요', ['2,000타'], wave, '충격파 2천타 치는 거').verdict.kind).toBe('answer')
  })

  it('AC-13003.8: 이름이 같고 해나 때만 다른 표가 둘이면 표 이름을 붙여 함께 보인다', () => {
    const old = sec('요금 > 도수 값(작년)', '종류: 도수 기본, 값: 84,000원')
    const now = sec('요금 > 도수 값(올해)', '종류: 도수 기본, 값: 92,000원')
    const both = picked('도수 기본으로 받고 싶다고 하시는데 얼마예요', ['도수 값(올해)'], old, now, '도수 기본')
    expect(both.own.map((u) => u.value).sort()).toEqual(['84,000원', '92,000원'])
    expect(both.verdict.answer).toMatch(/올해/)
    expect(both.verdict.answer).toMatch(/작년/)
    // 때를 말했으면 그 값만이다
    expect(picked('작년에 도수 기본 받으신 분 영수증 다시 달래요 얼마였죠', ['도수 값(작년)'], old, now, '도수 기본').own.map((u) => u.value)).toEqual(['84,000원'])
  })

  it('AC-13003.8: 이름이 같은 다른 표의 항목은 물은 말이 표 이름에 있으면 가르고, 없으면 되묻는다', () => {
    const wave = sec('집중형 충격파', '부위: 어깨, 값: 70,000원')
    const inject = sec('인대 주사', '부위: 어깨, 값: 55,000원')
    expect(picked('어깨 충격파 받고 싶다는데 얼마예요', ['충격파: 어깨'], wave, inject, '어깨 충격파').own.map((u) => u.value)).toEqual(['70,000원'])
    expect(picked('어깨 치료 받고 싶다는데 얼마예요', ['충격파: 어깨'], wave, inject, '어깨 치료').verdict).toMatchObject({ kind: 'ask', cites: [] })
  })

  it('AC-13003.8: 글로 적힌 값은 그 문장을 그대로 보인다', () => {
    const { verdict } = picked('방금 전화왔는데 오늘 도수를 내일로 옮겨달래요 안 오는건 아니구 날짜만요 얼마 받아야돼요?', ['옮김비'], MOVE, CANCEL)
    expect(verdict).toMatchObject({ kind: 'answer', cites: [{ id: MOVE.id }] })
    expect(verdict.answer).toContain('옮김비 8천 원')
    expect(verdict.answer).not.toContain('2만')
  })

  it('AC-13003.8: 답 글의 이름은 AI가 적은 물은 것이고, 없으면 짧게 말한다', () => {
    const q = '열나는 손님이 독감 주사 맞고 싶다는데 얼마예요'
    expect(tellChoice(q, [], list(q, VACCINE), '독감 주사 가격').verdict).toEqual({ kind: 'none', answer: '현재 매뉴얼에서 독감 주사 가격을 확인하지 못했습니다.', cites: [] })
    const cut = '보험사에 낸다고 소견서 하나 써달라시는데 수납 얼마로 잡아요'
    const all = list(cut, PAPER)
    const one = all.filter((c) => c.label.includes('국문 소견서'))
    expect(tellChoice(cut, one, all, '소견서').verdict.answer).toMatch(/^어떤 소견서인지 함께 적어/)
    expect(tellChoice(cut, one, all).verdict.answer).not.toContain('보험사')
    expect(tellChoice(q, [], list(q, VACCINE)).verdict.answer).toBe('현재 매뉴얼에서 물어보신 가격을 확인하지 못했습니다.')
    expect(tellChoice(q, [], list(q, VACCINE), '수수료').verdict.answer).toBe('현재 매뉴얼에서 물어보신 가격을 확인하지 못했습니다.')
  })

  it('AC-13003.8: 고른 것이 없으면 확인하지 못했다고 한다', () => {
    expect(tellChoice('코로나 백신 맞으러 오셨는데 얼마 받죠?', [], list('코로나 백신', VACCINE))).toEqual({ verdict: { kind: 'none', answer: expect.stringMatching(/^현재 매뉴얼에서 .*가격을 확인하지 못했습니다\.$/), cites: [] }, own: [] })
  })
})

// 이름만 뽑던 앞 방식의 시험(2차, 2026-12-13)에서 옮겨 온 것. 고르는 이만 다르고 지킬 것은 같다
describe('AC-13003.7 tellChoice: 처음 보는 말투', () => {
  it('AC-13003.8: 글로 적힌 항목을 이름만 보일 때 흩어진 말 조각을 보이지 않는다', () => {
    const book = sec('필라테스 > 횟수권 넘겨주기', '남은 횟수는 가족에게만 넘길 수 있고 이름 바꾸는 값으로 1만 원을 받는다.')
    const all = list('깁스 얼마', book)
    expect(tellChoice('다리 다친 분이 깁스 달라는데 얼마예요', all, all, '깁스').verdict.answer).toBe('현재 매뉴얼에서 깁스 가격을 확인하지 못했습니다.\n이름이 비슷한 것 가운데 가격이 있는 것: 횟수권 넘겨주기')
  })

  const WAVE = sec('충격파 요금(작년)', '부위: 어깨, 집중형 한 번: 79,000원, 확산형 한 번: 52,000원\n부위: 무릎, 집중형 한 번: 81,000원, 확산형 한 번: 54,000원')
  const TIME = sec('도수치료 요금', '도수치료 요금 (단위: 천원)\n시간: 50분, 평일: 103, 토요일: 116\n시간: 70분, 평일: 138, 토요일: 155')
  const JAB = sec('백신 요금', '백신: 독감, 1회 요금: 42,500원\n백신: 파상풍(Td), 1회 요금: 36,500원\n백신: 파상풍 · 백일해(Tdap), 1회 요금: 56,500원')
  const values = (got: { own: { value: string }[] }) => got.own.map((u) => u.value)

  it('AC-13003.7: 사정이 긴 질문도 그 줄의 그 갈래를 찾는다', () => {
    expect(values(picked('작년에 어깨 집중형 충격파 한번에 얼마 받았었죠? 보험사에서 물어봐서요', ['어깨'], WAVE))).toEqual(['79,000원'])
    expect(picked('토욜에 도수 50분 받고 싶다고 하시는데 얼마에요', ['50분'], TIME).verdict).toMatchObject({ kind: 'answer', answer: expect.stringContaining('116,000원') })
    expect(picked('토욜에 도수 50분 받고 싶다고 하시는데 얼마에요', ['50분'], TIME).verdict.answer).not.toContain('103')
  })

  it('AC-13003.7: 메뉴얼에 없는 시간을 물으면 다른 시간의 금액을 말하지 않는다', () => {
    const { verdict } = picked('도수 40분 하고 싶대요 얼마에요', ['50분'], TIME)
    expect(verdict.kind).not.toBe('answer')
    expect(verdict.answer).not.toMatch(MONEY)
  })

  it('AC-13003.7: 두 말이 한 이름인 것을 나눠 다른 값을 말하지 않는다', () => {
    const one = picked('손주 본다고 파상풍이랑 백일해 같이 된 주사 맞겠대요 얼마에요', ['백일해'], JAB)
    expect(values(one)).not.toContain('36,500원')
  })

  it('AC-13003.7: 이름에 기호가 있어도 된다', () => {
    const film = sec('영상 출력', '품목: X-ray 필름(1장), 금액: 7,300원\n품목: CD + 판독지, 금액: 11,000원')
    expect(values(picked('환자분이 X-ray 필름 달라는데 얼마예요', ['필름'], film))).toEqual(['7,300원'])
    expect(() => picked('환자분이 CD + 판독지 달라는데 얼마예요', ['판독지'], film)).not.toThrow()
  })

  it('AC-13003.9: 처음 하는 일의 값으로 두 번째를 답하지 않는다', () => {
    const book = sec('수술 날짜 바꾸기', '수술 날짜를 처음 바꾸는 것은 돈을 받지 않는다. 두 번째 바꾸는 것부터는 3만 3천 원을 받는다.')
    const { verdict } = picked('수술 날짜 바꾼 분인데 또 바꾸고 싶대요 얼마 받아요', ['두 번째'], book)
    expect(verdict.answer).not.toMatch(/처음 바꾸는 것은 돈을 받지 않는다\.”$/)
  })
})
