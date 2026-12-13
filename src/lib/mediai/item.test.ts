import { describe, expect, it } from 'vitest'
import { askedItem, asksMore, asksPrice, extraOf, matchEvents, matchTimes, missing, nounsOf, otherSide } from './item'

// 질문이 묻는 항목 · 조건 · 일과 짝말 (spec mediai design.md 5절)

describe('AC-13003.7 asksPrice: 가격을 묻는 질문인가', () => {
  it.each([
    '독감 주사 값?', '독감주사 얼마에요', '폐렴 가격 알려줘', '주차요금 있어요?', '진단서 비용이 어떻게 돼요', '목발 몇만원이에요', '주차비 알려줘',
    '독감 주사 얼마나 해요', '독감 주사 얼만가요', '도수 얼마 받아야 돼요', '주차 무료예요?', '폐렴 주사 공짜인가요', '진단서 돈 받아요?', '물리치료 본인부담금 있어요',
  ])('AC-13003.7: %s → 가격', (q) => {
    expect(asksPrice(q)).toBe(true)
  })
  it.each([
    '수액은 얼마나 걸려요', '얼마 만에 다시 와요', '들어온지 얼마 지나야 면담해요', '7만 원을 현금으로 환불해 줘도 되나요', '할 수가 있나요', '몇 시까지 해요', '금액이 다르게 나왔대요',
    '치료비 카드로 나눠 내도 돼요', '무릎 치료 돼요', '수납 금액을 잘못 받았어요',
  ])('AC-13003.7: %s → 가격 아님', (q) => {
    expect(asksPrice(q)).toBe(false)
  })
  it.each([
    ['독감 주사 며칠 전에 말해야 하고 얼마예요', true],
    ['도수 얼마예요? 예약은 어디서 해요', true],
    ['독감 주사 얼마예요? 빨리요', false],
    ['허리 아파서 온 분인데 도수 얼마예요', false],
  ])('AC-13003.7: %s → 다른 것도 물었나 %s', (q, out) => {
    expect(asksMore(q)).toBe(out)
  })
})

describe('AC-13003.7 askedItem · missing: 물은 항목 말이 근거에 모두 있나', () => {
  const lost = (q: string, text: string) => missing(askedItem(q).names, text)

  it('AC-13003.7: 값 말 · 부탁하는 말 · 사람 · 토씨를 뺀 항목 말만 남긴다', () => {
    expect(askedItem('독감 주사 값?')).toMatchObject({ names: ['독감'], kind: '주사', shown: '독감 주사' })
    expect(askedItem('독감주사 얼마에요')).toMatchObject({ names: ['독감'], kind: '주사', shown: '독감주사' })
    expect(askedItem('저기요 혹시 진단서는 떼는데 얼마 받아요?').shown).toBe('진단서')
    expect(askedItem('주사 얼마예요?')).toMatchObject({ names: [], kind: '주사', shown: '주사' })
    expect(askedItem('안 왔는데 얼마 받아요')).toMatchObject({ names: [], kind: '' })
    const sad = askedItem('할아버지 돌아가셨는데 위로금 얼마예요')
    expect(sad.names).toEqual(['위로금'])
    expect(sad.asides).toHaveLength(1)
    expect(missing(sad.asides, '할아버지')).toEqual([])
  })

  it('AC-13003.7: 못 알아본 말은 버리지 않고 항목으로 남긴다', () => {
    expect(askedItem('프롤로 주사 얼마').names).toEqual(['프롤로'])
    expect(askedItem('상해 진단서 얼마').names).toEqual(['상해', '진단서'])
    expect(askedItem('허리 사진 얼마').names).toEqual(['허리', '사진'])
  })

  it('AC-13003.7: 시간 · 횟수 · 요일 · 나이는 항목이 아니라 조건이다', () => {
    expect(askedItem('도수 한시간 얼마')).toMatchObject({ names: ['도수'], counts: ['1시간'] })
    expect(askedItem('어린이 독감 얼마')).toMatchObject({ names: ['독감'], shown: '어린이 독감' })
    expect(askedItem('재진환자 진찰료 얼마').names).toEqual(['진찰'])
    expect(askedItem('65세 독감 주사 얼마').names).toEqual(['독감'])
  })

  it('AC-13003.7: 말고 앞의 말은 묻지 않은 것이다', () => {
    expect(askedItem('독감 주사 말고 폐렴 주사 얼마').names).toEqual(['폐렴'])
  })

  it('AC-13003.7: 흔한 말(주사)만 같으면 다른 항목이다', () => {
    expect(lost('독감 주사 값?', '폐렴 주사')).toEqual(['독감'])
    expect(lost('독감주사 얼마에요', '폐렴 예방 주사도 맞을 수 있나요')).toEqual(['독감'])
    expect(lost('독감 주사 값?', '예방 주사 | 독감')).toEqual([])
    expect(lost('허리보조기 얼마예요', '허리 보조기')).toEqual([])
  })

  it('AC-13003.7: 확인된 같은 말은 같은 것으로 본다', () => {
    expect(lost('인플루엔자 주사 가격', '독감 주사')).toEqual([])
    expect(lost('독감 백신 얼마예요', '독감 예방접종')).toEqual([])
    expect(lost('X-ray 비용', '엑스레이 촬영')).toEqual([])
    expect(lost('영문진단서 얼마', '영어 진단서')).toEqual([])
    const counts = (q: string, text: string) => missing(askedItem(q).counts, text)
    expect(counts('도수 열번 끊으면 얼마', '도수 치료 10회권')).toEqual([])
    expect(counts('도수 5번 끊으면 얼마', '도수 치료 15회권')).not.toEqual([])
    expect(counts('도수 60분 얼마', '도수 치료, 60세부터')).not.toEqual([])
    expect(counts('도수 한 시간 얼마', '도수 치료 60분')).toEqual([])
  })

  it('AC-13003.7: 한 글자가 앞에 붙어 뜻이 달라지는 말은 다른 것이다', () => {
    expect(lost('반깁스 얼마예요', '통깁스')).not.toEqual([])
    expect(lost('대상포진 사백신 얼마예요', '대상포진 생백신')).not.toEqual([])
  })
})

describe('AC-13003.7 matchTimes · matchEvents: 조건과 일', () => {
  it.each([
    ['토요일 도수 얼마', ['평일 도수'], 'other'],
    ['토요일 도수 얼마', ['도수 치료'], 'lacks'],
    ['평일 도수 얼마', ['도수 치료'], 'ok'],
    ['어린이 독감 얼마', ['어른 독감'], 'other'],
    ['재진 진찰료 얼마', ['초진'], 'other'],
    ['작년 목 보조기 얼마', ['올해 값'], 'other'],
    ['작년 목 보조기 얼마', ['목 보조기'], 'lacks'],
    ['올해 목 보조기 얼마', ['2025년 값'], 'other'],
    ['양쪽 초음파 얼마', ['한쪽 초음파'], 'other'],
    ['토요일 도수 얼마', ['토요일 도수', '평일 값'], 'told'],
  ])('AC-13003.7: %s ↔ %j → %s', (q, near, out) => {
    expect(matchTimes(q, near, 2026)).toBe(out)
  })
  it.each([
    ['도수 얼마', '당일 취소하면 3만 원', 'other'],
    ['도수 취소하면 얼마', '당일 취소하면 3만 원', 'ok'],
    ['진찰권 얼마', '진찰권을 잃어버려 다시 만들면 2천 원', 'other'],
    ['진찰권 재발급 얼마', '진찰권 1천 원', 'other'],
    ['도수 얼마', '직원은 2만 원 할인', 'other'],
    ['목발 얼마', '목발을 빌려 줄 때 하루 1천 원', 'mild'],
    ['독감 주사 얼마', '독감 주사 지원금 2만 원', 'other'],
  ])('AC-13003.7: %s ↔ %s → %s', (q, own, out) => {
    expect(matchEvents(q, own, '')).toBe(out)
  })
})

describe('AC-13003.9 otherSide: 짝말의 다른 쪽만 있나', () => {
  it.each([
    ['토요일 몇시까지 해요', '평일은 저녁 7시까지 본다.', true],
    ['토요일 몇시까지 해요', '평일은 저녁 7시, 토요일은 낮 1시까지 본다.', false],
    ['예약 취소는 언제까지 해야돼요', '예약 변경은 하루 전 저녁 6시까지 받는다.', true],
    ['예약 바꾸려면 언제까지요', '예약 변경은 하루 전 저녁 6시까지 받는다.', false],
    ['진찰권 재발급 돼요?', '진찰권은 처음 온 날 발급한다.', true],
    ['초진 접수 몇시까지', '재진은 6시 반까지 받는다.', true],
    ['소아 진료 돼요', '성인 진료는 7시까지 한다.', true],
    ['소아 진료 돼요', '성인만 본다.', false],
    ['토요일에 독감 맞아도 돼요', '독감 주사는 평일에만 놓는다.', false],
    ['주차 몇시간 돼요', '평일은 2시간까지 무료다.', false],
  ])('AC-13003.9: %s ↔ %s → %s', (q, text, out) => {
    expect(otherSide(q, text)).toBe(out)
  })
})

describe('AC-13003.7 extraOf: 이름에서 질문에 없는 말', () => {
  it.each([
    ['독감 주사', '독감주사 얼마', []],
    ['독감 주사', '주사 얼마', ['독감']],
    ['폐렴 예방 주사', '주사 얼마', ['폐렴']],
    ['도수 치료 60분', '도수 얼마', []],
    ['허리 보조기 단단한 것', '허리보조기 얼마', ['단단한']],
    ['발목 보조기 끈형', '발목보조기 끈으로 묶는 거 얼마', []],
    ['대상포진 생백신', '대상포진 얼마', ['생주사']],
  ])('AC-13003.7: %s ← %s → %j', (name, q, extra) => {
    expect(extraOf(nounsOf(name), askedItem(q))).toEqual(extra)
  })
})
