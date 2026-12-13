import { describe, expect, it } from 'vitest'
import { askedItem, asksAlso, asksMore, asksPrice, daysIn, extraEvent, extraOf, matchEvents, matchTimes, missing, nounsOf, otherCount, otherSide, unlike, withoutIn } from './item'

// 질문이 묻는 항목 · 조건 · 일과 짝말 (spec mediai design.md 5절)

describe('AC-13003.7 daysIn · extraEvent: 요일 묶음과 묻지 않은 일', () => {
  it('AC-13003.7: 범위 · 나열 · 붙여 쓴 요일을 모두 읽고, 금일 · 수일 · 3일 · 목 보조기는 요일이 아니다', () => {
    const read = (text: string) => [...daysIn(text)].sort().map((d) => '일월화수목금토'[d]).join('')
    for (const [text, want] of [
      ['일 ~ 목 밤', '일월화수목'], ['금 · 토 밤', '금토'], ['월~금', '월화수목금'], ['금요일 ~ 일요일', '일금토'], ['평일 한 번', '월화수목금'], ['주말', '일토'], ['공휴일', '일'],
      ['월화수 3일 계실 분', '월화수'], ['화목에 오시는', '화목'], ['수욜에 함', '수'], ['월 / 수 / 금', '월수금'], ['토 · 일', '일토'],
      ['금일 접수', ''], ['수일 안에', ''], ['3일 ~ 5일', ''], ['10월 ~ 12월', ''], ['목 보조기', ''], ['수금 담당', ''], ['월 2회', ''],
    ] as const) expect(read(text), text).toBe(want)
  })

  it('AC-13003.7: 요일이 하나도 안 겹치면 다른 값이고, 안 적혀 있으면 평일만 보통 값이다', () => {
    expect(matchTimes('2인실 수요일 밤', ['2인실 | 금 · 토 밤', '', ''], 2026)).toBe('other')
    expect(matchTimes('2인실 수요일 밤', ['2인실 | 일 ~ 목 밤', '', ''], 2026)).toBe('told')
    expect(matchTimes('월화수 계실 분', ['1인실 | 일 ~ 목 밤', '', ''], 2026)).toBe('told')
    expect(matchTimes('금요일에', ['평일', '', ''], 2026)).toBe('told')
    expect(matchTimes('수요일에', ['도수치료', '', ''], 2026)).toBe('ok')
    expect(matchTimes('토요일에', ['도수치료', '', ''], 2026)).toBe('lacks')
  })

  it('AC-13003.7: 근거만 재발급 · 할인의 돈이면 짚고, 질문의 일이 근거에 없는 것은 짚지 않는다', () => {
    expect(extraEvent('진단서 얼마', '진단서 재발급')).toBe(true)
    expect(extraEvent('진단서 재발급 얼마', '진단서 재발급')).toBe(false)
    expect(extraEvent('취소하면 얼마', '진단서')).toBe(false)
  })
})

describe('AC-13003.7 withoutIn · unlike: 빼고 물은 것은 물은 이름이 아니다', () => {
  it('AC-13003.7: 없이 · 안 넣고 · 말고 앞의 말을 짚고, 예약 없이 온 · 아직 안 맞은 것은 아니다', () => {
    expect(withoutIn('조영제 없이 MRI 얼마예요')).toEqual(['조영제'])
    expect(withoutIn('조영제 안 쓰는 MRI')).toEqual(['조영제'])
    expect(withoutIn('수면 안 하고 위내시경')).toEqual(['수면'])
    expect(withoutIn('깔창 말고 보조기')).toEqual(['깔창'])
    expect(withoutIn('조영제는 빼고')).toEqual(['조영제'])
    expect(withoutIn('예약 없이 온 도수 환자')).toEqual([])
    expect(withoutIn('파상풍 아직 안 맞았는데 얼마')).toEqual([])
    expect(withoutIn('파상풍 안 맞으신 분 얼마')).toEqual([])
  })
  it('AC-13003.7: 한쪽은 빼고 한쪽은 넣은 것 · 전과 후가 다른 것은 어긋난다', () => {
    expect(unlike('조영제 없이 MRI 얼마', 'MRI(조영제)')).toBe(true)
    expect(unlike('조영제 없이 MRI 얼마', 'MRI | 조영제 없이')).toBe(false)
    expect(unlike('조영제 넣고 MRI 얼마', 'MRI | 조영제 없이')).toBe(true)
    expect(unlike('MRI 얼마', 'MRI | 조영제 없이')).toBe(false)
    expect(unlike('수면 없이 위내시경', '비수면 위내시경')).toBe(false)
    expect(unlike('비수면 위내시경', '수면 위내시경')).toBe(true)
    expect(unlike('수면 위내시경', '비수면 위내시경')).toBe(true)
    expect(unlike('수술 전 검사 얼마', '수술 후 검사')).toBe(true)
    expect(unlike('수술전 검사 얼마', '수술 뒤 검사')).toBe(true)
    expect(unlike('수술 전 검사 얼마', '수술 전 검사')).toBe(false)
    expect(unlike('수술 전 검사 얼마', '수술 검사')).toBe(false)
  })
  it('AC-13003.7: 지팡이 · 백일해는 통째로 이름이다', () => {
    expect(nounsOf('지팡이 얼마')).toEqual(['지팡이'])
    expect(nounsOf('파상풍 백일해 얼마')).toEqual(['파상풍', '백일해'])
  })
})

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

describe('AC-13003.7 처음 보는 말투(닮은 항목 시험 3차)', () => {
  it('AC-13003.7: 받는 게 맞냐고 덧붙인 것은 다른 것을 묻는 게 아니다', () => {
    expect(asksAlso('스타킹 취소해달래요 배송비 받는거 맞죠? 얼마')).toBe(false)
    expect(asksAlso('소견서 떼면 돈 받아도 되죠? 얼마예요')).toBe(false)
    expect(asksAlso('소견서 바로 떼 드릴 수 있죠? 얼마예요')).toBe(true)
  })

  it('AC-13003.7: 힘주는 말 · 때를 이르는 말 · 사람을 가리키는 말은 항목 이름이 아니다', () => {
    for (const w of ['아예', '진짜', '방금', '일단', '갑자기', '나중에', '그분이', '어머님이', '아까']) expect(nounsOf(w), w).toEqual([])
    expect(nounsOf('아예 도수 취소')).toContain('도수')
  })

  it('AC-13003.7: 얼마 안내드려요도 값을 묻는 말이다', () => {
    expect(asksPrice('로봇 보행 토욜꺼 예약하셨는데 얼마 안내드려요?')).toBe(true)
    expect(asksPrice('다친 지 얼마 안 됐는데 사진 찍어요?')).toBe(false)
  })

  it('AC-13003.7: 맞고싶대여의 대여는 빌리는 일이 아니다', () => {
    for (const q of ['글루타치온 맞고싶대여 얼마', '독감도 맞는대여 얼마예요', '내일 온대여 얼마 받아요']) expect(matchEvents(q, '글루타치온 링거 | 7만 원', '링거 값'), q).toBe('ok')
    for (const q of ['휠체어 대여 얼마', '휠체어대여 얼마', '목발 대여료 얼마']) expect(matchEvents(q, '휠체어 사는 값 | 7만 원', ''), q).toBe('other')
  })

  it('AC-13003.7: 열 이름에 해만 적은 값(2025 · 2026)도 옛 값 · 새 값이다', () => {
    expect(matchTimes('작년에 상품권 얼마였어요', ['생일 상품권 | 2025 | 32,100원'], 2026)).toBe('told')
    expect(matchTimes('작년에 상품권 얼마였어요', ['생일 상품권 | 2026 | 35,000원'], 2026)).toBe('other')
    expect(matchTimes('상품권 올해 얼마예요', ['생일 상품권 | 2025 | 32,100원'], 2026)).toBe('other')
    // 금액이 해처럼 생겨도 해가 아니다
    expect(matchTimes('작년에 볼펜 얼마였어요', ['볼펜 | 2025원'], 2026)).toBe('lacks')
  })

  it('AC-13003.7: 화요일은 평일이고 반년은 6개월이다', () => {
    expect(matchTimes('화요일에 도수 얼마예요', ['도수 | 토요일 | 9만 원'], 2026)).toBe('other')
    expect(matchTimes('화욜에 도수 얼마예요', ['도수 | 평일 | 8만 원'], 2026)).toBe('told')
    expect(otherCount('반년에 한번 맞는 주사 얼마', '6개월에 한 번 맞는 것')).toBe(false)
    expect(otherCount('반년에 한번 맞는 주사 얼마', '한 달에 한 번 맞는 것')).toBe(true)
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
