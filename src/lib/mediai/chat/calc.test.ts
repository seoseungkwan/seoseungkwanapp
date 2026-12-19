import { describe, expect, it } from 'vitest'
import type { IndexedSection } from '@/types/mediai'
import { sourceOf } from '../check'
import { pricedKinds } from '../price'
import { agree, checkParts, countIn, directCalc, dividesByZero, plainCalc, plainCount, pricedFor, shortAsk, showCalc, TAKES, withoutCount, ZERO_DIVIDE, type Part } from './calc'

// 계산 (specs/mediai-chat design.md 5-3절, AC-13905.1 · 13905.2 · 13905.3 · 13905.5).
// 메뉴얼은 scripts/mediai-accuracy.ts BOOK의 꼭지를 글자 그대로 옮겼다(모두 지어낸 것). 그 스크립트는 import하면 main()이 돌아 옮겨 쓴다

const TODAY = '2026-12-17'
const sec = (title: string, body: string, id = title): IndexedSection => ({ id, title, body, vec: null })

const PAPERS = sec(
  '진단서와 소견서 발급',
  `진단서는 원장님 진료를 본 날에만 새로 발급한다. 진단서는 2만 원이고 같은 진단서를 한 장 더 뽑으면 1천 원이다. 소견서는 1만 원이다. 진료확인서는 3천 원이고 진료 없이도 데스크에서 바로 발급한다.
본인이 오면 신분증을 확인한다. 가족이 대신 오면 환자 신분증 사본, 온 사람 신분증, 가족관계증명서, 환자가 서명한 동의서를 모두 받는다. 가족이 아닌 사람이 오면 가족관계증명서 대신 위임장을 받는다. 하나라도 없으면 발급하지 않고 필요한 서류를 종이에 적어 드린다.
회사에 낼 진단서는 쉬어야 하는 기간을 적어야 하는지 진료 전에 미리 묻고 접수 메모에 적는다. 발급한 뒤 글을 고쳐 달라고 하면 데스크에서 고치지 않고 원장님 진료를 다시 잡는다. 영문 진단서는 3일 걸리고 3만 원이다. 발급한 서류는 발급 대장에 이름, 서류 종류, 장수를 적고 받은 사람 서명을 받는다.`,
)
const COPIES = sec(
  '진료기록 사본 발급',
  '차트 사본은 본인, 배우자, 부모, 자녀에게만 준다. 본인은 신분증, 가족은 가족관계증명서와 환자 동의서를 가져와야 한다. 형제자매와 그 밖의 사람은 위임장과 동의서가 있어야 한다. 5장까지 장마다 1천 원, 6장부터 장마다 100원이다. 엑스레이 영상 CD는 1만 원이다.',
)
const PRICES = sec(
  '비급여 가격표',
  `항목: 도수치료 40분, 1회: 8만 원, 10회 묶음: 72만 원
항목: 도수치료 60분, 1회: 12만 원, 10회 묶음: 108만 원
항목: 체외충격파, 1회: 7만 원, 5회 묶음: 32만 원
항목: 증식주사, 1회: 6만 원, 묶음: 없음
항목: 영양수액 기본, 1회: 5만 원, 묶음: 없음
항목: 영양수액 고함량, 1회: 9만 원, 5회 묶음: 40만 원
항목: 신경차단술 초음파 유도료, 1회: 4만 원, 묶음: 없음
항목: 콜라겐 주사, 1회: 15만 원, 묶음: 없음
항목: 관절 연골주사(건강보험 안 될 때), 1회: 8만 원, 3회 묶음: 22만 원
항목: 운동치료 30분, 1회: 5만 원, 10회 묶음: 45만 원
묶음은 산 날부터 6개월까지 쓴다. 가족끼리 나눠 쓸 수 없다.`,
  '비급여 가격표 1',
)
const GOODS = sec(
  '비급여 가격표',
  `항목: 근골격 초음파 한 곳, 가격: 6만 원
항목: 근골격 초음파 두 곳, 가격: 10만 원
항목: 골밀도 검사(건강보험 안 될 때), 가격: 4만 5천 원
항목: 무릎 보조기, 가격: 8만 원
항목: 손목 보조기, 가격: 2만 5천 원
항목: 발목 보조기, 가격: 3만 원
항목: 목발 한 쌍, 가격: 2만 원
항목: 깔창 맞춤, 가격: 15만 원
보조기는 쓴 뒤에는 바꾸거나 환불하지 않는다. 크기가 맞지 않으면 뜯지 않은 것만 7일 안에 바꿔 준다.
항목: 허리 보조기 부드러운 것, 가격: 7만 원
항목: 허리 보조기 딱딱한 것, 가격: 25만 원
항목: 목 보조기, 가격: 4만 원
항목: 팔걸이, 가격: 8천 원
항목: 압박 붕대, 가격: 3천 원`,
  '비급여 가격표 2',
)
const MANUAL = sec(
  '도수치료 예약과 시간',
  '도수치료는 40분짜리와 60분짜리가 있다. 처음 받는 환자는 60분으로 잡는다. 한 치료사가 하루에 9명까지 본다. 환자가 치료사를 고를 수 있고, 치료사가 쉬는 날이면 다른 날이나 다른 치료사를 물어본다. 치료 사이에 10분은 비워 둔다. 예약은 4주 뒤까지 잡을 수 있고, 한 번에 여섯 번까지 미리 잡는다. 평일 오후 5시 뒤 시간은 사람이 몰리므로 한 환자가 일주일에 두 번까지만 잡는다. 원장님 처방이 없으면 예약하지 않는다. 처방은 받은 날부터 3개월까지 쓰고, 지나면 진료를 다시 본다. 치료받기 편한 옷은 치료실에 있다. 환자가 치료사를 바꿔 달라고 하면 까닭을 묻지 않고 바꿔 주고 팀장에게만 알린다. 치료 시간은 옷 갈아입는 시간을 넣지 않고 잰다.',
)
const CANCEL = sec(
  '도수치료 당일 취소',
  '도수치료를 당일에 취소하면 처음 한 번은 받지 않는다. 두 번째부터는 치료비의 절반을 받는다. 연락 없이 안 온 환자는 치료비를 모두 받는다. 환자가 다쳤거나 입원해서 못 온 것은 빼 준다. 묶음으로 낸 환자는 돈 대신 횟수를 하나 뺀다.',
)
const PARKING = sec(
  '주차',
  '건물 지하 2층에 댄다. 진료받은 환자는 2시간 무료이고 데스크에서 차 번호를 등록한다. 도수치료나 수액을 받은 환자는 3시간까지 등록해 준다. 보호자 차도 환자 한 명에 한 대까지 된다. 넘은 시간은 10분에 500원이고 나갈 때 카드로 낸다.',
)
const BOOK = [PAPERS, COPIES, PRICES, GOODS, MANUAL, CANCEL, PARKING]

// 시험지(specs/mediai-chat/eval-set.json) 계산 문항
const C01 = '진단서 3장 떼면 얼마'
const C02 = '도수 60분 3번이면 얼마야'
const C03 = '차트 사본 8장이면 얼마'
/** T12 둘째 차례(`5번 받으면?`)를 코드가 이은 질문(AC-13905.4) */
const T12_2 = '도수치료 40분 5번 받으면 얼마'

const PAPER_LINE = '진단서는 2만 원이고 같은 진단서를 한 장 더 뽑으면 1천 원이다.'
const ROW40 = '항목: 도수치료 40분, 1회: 8만 원, 10회 묶음: 72만 원'
const ROW60 = '항목: 도수치료 60분, 1회: 12만 원, 10회 묶음: 108만 원'
const [COPY1, COPY2, COPY3, COPY4, COPY5] = [
  '차트 사본은 본인, 배우자, 부모, 자녀에게만 준다.',
  '본인은 신분증, 가족은 가족관계증명서와 환자 동의서를 가져와야 한다.',
  '형제자매와 그 밖의 사람은 위임장과 동의서가 있어야 한다.',
  '5장까지 장마다 1천 원, 6장부터 장마다 100원이다.',
  '엑스레이 영상 CD는 1만 원이다.',
]
const COPY_LINE = [COPY1, COPY2, COPY3, COPY4].join(' ')

const C01_PARTS = [
  { count: 1, amount: 20000 },
  { count: 2, amount: 1000 },
]
const C03_PARTS = [
  { count: 5, amount: 1000 },
  { count: 3, amount: 100 },
]
const check = (question: string, line: string, parts: unknown, picked: readonly IndexedSection[] = BOOK) => checkParts({ line, parts }, picked, question, TODAY)

describe('AC-13905.1 셈만 있는 글 (plainCalc)', () => {
  it('AC-13905.1: 숫자와 셈 말만 있는 글을 셈해 {식} = {값}으로 보인다', () => {
    expect(plainCalc('3만5천원 곱하기 12', TODAY)).toEqual({ shown: '3만5천원 × 12 = 420,000원', value: 420000, line: null })
    expect(plainCalc('12만 × 3', TODAY)).toEqual({ shown: '12만 × 3 = 360,000원', value: 360000, line: null })
    expect(plainCalc('(8만+2만)/4', TODAY)).toEqual({ shown: '(8만 + 2만) ÷ 4 = 25,000원', value: 25000, line: null })
  })

  it('AC-13905.1: 셈 말은 + - × ÷ * / x와 더하기 · 빼기 · 곱하기 · 나누기이고, 곱하기 · 나누기를 먼저 한다', () => {
    expect(plainCalc('1만 + 2천 × 3', TODAY)?.value).toBe(16000)
    expect(plainCalc('12만 x 3', TODAY)?.value).toBe(360000)
    expect(plainCalc('2만 원 * 3', TODAY)).toEqual({ shown: '2만 원 × 3 = 60,000원', value: 60000, line: null })
    expect(plainCalc('10만 빼기 3만 더하기 5천', TODAY)?.value).toBe(75000)
    expect(plainCalc('8만 나누기 4', TODAY)?.value).toBe(20000)
    expect(plainCalc('1,000 × 12', TODAY)?.value).toBe(12000)
    // 돈 단위가 없는 셈은 원을 붙이지 않는다
    expect(plainCalc('12 × 3', TODAY)).toEqual({ shown: '12 × 3 = 36', value: 36, line: null })
    // 끝에 붙인 '얼마야?'는 셈 말과 함께 써도 된다
    expect(plainCalc('3만5천원 곱하기 12 얼마야?', TODAY)?.value).toBe(420000)
  })

  it('AC-13905.1: 나눗셈은 원 미만을 버린다', () => {
    expect(plainCalc('1만 ÷ 3', TODAY)).toEqual({ shown: '1만 ÷ 3 = 3,333원', value: 3333, line: null })
    expect(plainCalc('10만 / 3', TODAY)?.value).toBe(33333)
    expect(plainCalc('100 ÷ 7', TODAY)?.value).toBe(14)
  })

  it('AC-13905.1: 0으로 나누면 셈하지 않는다', () => {
    expect(plainCalc('5만 ÷ 0', TODAY)).toBeNull()
    expect(plainCalc('1만/(2-2)', TODAY)).toBeNull()
  })

  it('AC-13905.1: 0으로 나누는 셈 글은 따로 알아보아 셈하지 않는다고 답한다', () => {
    expect(dividesByZero('5만 ÷ 0', TODAY)).toBe(true)
    expect(dividesByZero('1만/(2-2)', TODAY)).toBe(true)
    expect(dividesByZero('(8만+2만)/0 얼마야?', TODAY)).toBe(true)
    // 셈이 되는 글 · 셈이 아닌 글 · 날짜는 아니다
    for (const text of ['5만 ÷ 2', '진단서 얼마', '0', '12/3']) expect(dividesByZero(text, TODAY), text).toBe(false)
    expect(ZERO_DIVIDE).toBe('0으로 나누는 셈은 하지 않아요.')
  })

  it('AC-13905.1: 날짜로 읽히는 글(12/3 · 12.3 · 2026-12-03)은 셈이 아니다', () => {
    for (const text of ['12/3', '12.3', '2026-12-03']) expect(plainCalc(text, TODAY), text).toBeNull()
    // 날짜로 읽히지 않는 같은 모양은 셈이다
    expect(plainCalc('100/4', TODAY)?.value).toBe(25)
    expect(plainCalc('12-3', TODAY)?.value).toBe(9)
  })

  it('AC-13905.1: 항목 말이 있거나 수가 하나뿐이거나 120자 · 수 8개를 넘으면 셈이 아니다', () => {
    for (const text of [C01, '도수 8만 × 3', '3만원', '12', `1${' '.repeat(120)}+ 1`, '1+1+1+1+1+1+1+1+1']) expect(plainCalc(text, TODAY), text).toBeNull()
    expect(plainCalc('1+1+1+1+1+1+1+1', TODAY)?.value).toBe(8)
  })
})

describe('AC-13905.2 세는 개수 · 그 개수의 값 (countIn · withoutCount · pricedFor)', () => {
  it('AC-13905.2: 질문에서 세는 개수 하나를 읽는다. 분 · 시간 · 개월은 개수가 아니다', () => {
    expect(countIn(C02)).toEqual({ n: 3, unit: '회' })
    expect(countIn(C01)).toEqual({ n: 3, unit: '장' })
    expect(countIn(C03)).toEqual({ n: 8, unit: '장' })
    expect(countIn(T12_2)).toEqual({ n: 5, unit: '회' })
    expect(countIn('초음파 두 곳 받으면 얼마')).toEqual({ n: 2, unit: '부위' })
    expect(countIn('도수 세 번이면 얼마야')).toEqual({ n: 3, unit: '회' })
    for (const q of ['도수 60분 받으면 얼마', '수액 1시간 반 맞으면 얼마', '3개월 치료하면 얼마', '진단서 떼면 얼마']) expect(countIn(q), q).toBeNull()
    // 세는 개수가 둘이면 하나를 고르지 않는다
    expect(countIn('도수 3번이랑 충격파 5번 얼마')).toBeNull()
  })

  it('AC-13905.2: 개수 말과 거기 붙은 끝말을 뺀 질문(withoutCount)', () => {
    expect(withoutCount('도수 3번이면 얼마야')).toBe('도수 얼마야')
    expect(withoutCount('도수 세 번이면 얼마야')).toBe('도수 얼마야')
    expect(withoutCount('도수 60분 3번 받으면 얼마')).toBe('도수 60분 받으면 얼마')
    expect(withoutCount(C01)).toBe('진단서 떼면 얼마')
    expect(withoutCount(C02)).toBe('도수 60분 얼마야')
    expect(withoutCount(C03)).toBe('차트 사본 얼마')
    expect(withoutCount(T12_2)).toBe('도수치료 40분 받으면 얼마')
    expect(withoutCount('도수치료 60분 10회 묶음 얼마')).toBe('도수치료 60분 묶음 얼마')
    expect(withoutCount('도수 60분 받으면 얼마')).toBe('도수 60분 받으면 얼마')
  })

  it('AC-13905.2: 근거 줄에 바로 그 개수의 값이 적혀 있나(두 곳 · 10회 묶음은 참, 6장부터 · 5장까지 같은 범위는 거짓)', () => {
    expect(pricedFor({ n: 2, unit: '부위' }, ['항목: 근골격 초음파 두 곳, 가격: 10만 원'])).toBe(true)
    expect(pricedFor({ n: 10, unit: '회' }, [ROW60])).toBe(true)
    expect(pricedFor({ n: 6, unit: '장' }, [COPY4])).toBe(false)
    expect(pricedFor({ n: 5, unit: '장' }, [COPY4])).toBe(false)
    expect(pricedFor({ n: 3, unit: '회' }, [ROW60])).toBe(false)
    expect(pricedFor({ n: 8, unit: '장' }, [])).toBe(false)
  })

  it('AC-13905.2: 물은 항목의 가격 줄에 그 개수 값이 있으면 계산하지 않는다(10회 묶음 · 두 곳)', () => {
    for (const q of ['도수치료 60분 10회 묶음 얼마', '초음파 두 곳 받으면 얼마']) {
      const { lines } = pricedKinds(withoutCount(q), BOOK)
      expect(pricedFor(countIn(q)!, lines), q).toBe(true)
    }
  })

  it('AC-13905.2: 개수를 뺀 질문의 가격 줄이 둘 이상이면(도수 40분 · 60분) 계산하지 않는다', () => {
    expect(pricedKinds(withoutCount('도수 3번이면 얼마야'), BOOK).lines).toEqual([ROW40, ROW60])
    expect(pricedKinds(withoutCount('도수 세 번이면 얼마야'), BOOK).lines).toHaveLength(2)
  })

  it('AC-13905.2: 시험지 계산 문항(C01 · C02 · C03 · T12.2)은 그 개수 값이 없고 가격 줄이 하나 이하라 계산으로 간다', () => {
    const want: [string, string[]][] = [
      [C01, [PAPER_LINE]],
      [C02, [ROW60]],
      // 지금 가격 코드는 차트 사본 값을 찾지 못한다(이어지는 문장의 주어를 바로 앞 문장으로 잡음)
      [C03, []],
      [T12_2, [ROW40]],
    ]
    for (const [q, lines] of want) {
      expect(pricedKinds(withoutCount(q), BOOK).lines, q).toEqual(lines)
      expect(pricedFor(countIn(q)!, lines), q).toBe(false)
    }
  })
})

describe('AC-13905.2 나눔 검사 ①~⑤ (checkParts)', () => {
  it('AC-13905.2: C01 — 한 문장에 적힌 두 금액으로 나누고, 금액 모양은 원문 그대로다', () => {
    const want = {
      section: PAPERS,
      quotes: [PAPER_LINE],
      parts: [
        { count: 1, amount: 20000, shown: '2만 원' },
        { count: 2, amount: 1000, shown: '1천 원' },
      ],
    }
    expect(check(C01, PAPER_LINE, C01_PARTS)).toEqual(want)
    // AI가 금액을 글로 적어도 같다
    expect(check(C01, PAPER_LINE, [{ count: 1, amount: '2만 원' }, { count: 2, amount: '1천 원' }])).toEqual(want)
  })

  it('AC-13905.2: C02 · T12.2 — 물은 분의 표 줄 1회 값', () => {
    expect(check(C02, ROW60, [{ count: 3, amount: 120000 }])).toEqual({ section: PRICES, quotes: [ROW60], parts: [{ count: 3, amount: 120000, shown: '12만 원' }] })
    expect(check(T12_2, ROW40, [{ count: 5, amount: 80000 }])).toEqual({ section: PRICES, quotes: [ROW40], parts: [{ count: 5, amount: 80000, shown: '8만 원' }] })
  })

  it('AC-13905.2 ④: C03 — 제 주어 없는 이어지는 문장의 금액을 앞 문장의 항목 값으로 쓴다(사이 문장을 건너뜀)', () => {
    expect(check(C03, COPY_LINE, C03_PARTS)).toEqual({
      section: COPIES,
      quotes: [COPY1, COPY2, COPY3, COPY4],
      parts: [
        { count: 5, amount: 1000, shown: '1천 원' },
        { count: 3, amount: 100, shown: '100원' },
      ],
    })
  })

  it('AC-13905.2 ④: 알아들은 질문이 개수를 띄어 써도(`8 장이면`) 개수 말을 항목 이름으로 읽지 않는다', () => {
    expect(check('차트 사본 8 장이면 얼마예요', COPY_LINE, C03_PARTS)?.parts.map((p) => p.amount)).toEqual([1000, 100])
    expect(check('진단서 3 장 떼면 얼마', PAPER_LINE, C01_PARTS)?.parts.map((p) => p.amount)).toEqual([20000, 1000])
    expect(check('도수치료 60분 3 번이면 얼마예요', ROW60, [{ count: 3, amount: 120000 }])?.parts.map((p) => p.amount)).toEqual([120000])
  })

  it('AC-13905.2 ①: AI가 옮겨 쓴 글이 아니라 찾은 원문 문장과 원문의 금액 모양을 쓴다', () => {
    const got = check(C01, '진단서는 2만원이고 같은 진단서를 한 장 더 뽑으면 1천원이다.', C01_PARTS)
    expect(got?.quotes).toEqual([PAPER_LINE])
    expect(got?.parts.map((p) => p.shown)).toEqual(['2만 원', '1천 원'])
  })

  it('AC-13905.2 ①②: AI가 1천을 2천으로 바꿔 쓴 line은 원문 문장으로 찾아지지만 원문 금액에 없어 걸러진다', () => {
    const changed = PAPER_LINE.replace('1천 원', '2천 원')
    expect(sourceOf(changed, BOOK)?.quotes).toEqual([PAPER_LINE])
    expect(check(C01, changed, [{ count: 1, amount: 20000 }, { count: 2, amount: 2000 }])).toBeNull()
    const copied = COPY_LINE.replace('1천 원', '2천 원')
    expect(sourceOf(copied, BOOK)?.quotes).toEqual([COPY1, COPY2, COPY3, COPY4])
    expect(check(C03, copied, [{ count: 5, amount: 2000 }, { count: 3, amount: 100 }])).toBeNull()
  })

  it('AC-13905.2 ①: 이어지지 않은 문장(사이를 건너뜀)은 거른다', () => {
    expect(check(C03, [COPY1, COPY4].join(' '), C03_PARTS)).toBeNull()
    expect(check(C03, [COPY1, COPY5].join(' '), [{ count: 8, amount: 10000 }])).toBeNull()
  })

  it('AC-13905.2 ①: 다섯 문장 이상은 거른다', () => {
    expect(check(C03, COPIES.body, C03_PARTS)).toBeNull()
  })

  it('AC-13905.2 ①: 원문 합이 400자를 넘으면 거른다', () => {
    const book = (times: number) => sec('진료기록 사본 발급', `차트 사본은 본인에게만 준다. 가족이 대신 오면 ${'필요한 서류를 하나씩 확인하고 '.repeat(times)}빠진 서류를 종이에 적어 드린다. 장마다 1천 원이다.`)
    const short = book(5)
    const long = book(25)
    expect(short.body.length).toBeLessThanOrEqual(400)
    expect(long.body.length).toBeGreaterThan(400)
    expect(check(C03, short.body, [{ count: 8, amount: 1000 }], [short])?.parts).toEqual([{ count: 8, amount: 1000, shown: '1천 원' }])
    expect(check(C03, long.body, [{ count: 8, amount: 1000 }], [long])).toBeNull()
  })

  it('AC-13905.2 ①: 두 꼭지에 걸친 근거는 거른다', () => {
    expect(check(C01, `${PAPER_LINE} ${COPY4}`, C01_PARTS)).toBeNull()
  })

  it('AC-13905.2 ②: 근거 원문에 없는 금액은 거른다(그 꼭지의 다른 문장에 있어도)', () => {
    // 3천 원은 같은 꼭지의 진료확인서 문장에 있다
    expect(check(C01, PAPER_LINE, [{ count: 1, amount: 20000 }, { count: 2, amount: 3000 }])).toBeNull()
    expect(check(C02, ROW60, [{ count: 3, amount: 80000 }])).toBeNull()
  })

  it('AC-13905.2 ③: 개수는 1 이상의 정수이고 합이 질문의 개수여야 한다. 질문에 개수가 없으면 거른다', () => {
    expect(check(C01, PAPER_LINE, [{ count: 1, amount: 20000 }, { count: 1, amount: 1000 }])).toBeNull()
    expect(check(C01, PAPER_LINE, [{ count: 0, amount: 20000 }, { count: 3, amount: 1000 }])).toBeNull()
    expect(check(C01, PAPER_LINE, [{ count: 1.5, amount: 20000 }, { count: 1.5, amount: 1000 }])).toBeNull()
    expect(check('진단서 떼면 얼마', PAPER_LINE, C01_PARTS)).toBeNull()
  })

  it('AC-13905.2 ④: 물은 항목 이름이 금액 줄에 없으면 거른다', () => {
    expect(check('소견서 3장 떼면 얼마', PAPER_LINE, C01_PARTS)).toBeNull()
    expect(check('체외충격파 3번이면 얼마', ROW60, [{ count: 3, amount: 120000 }])).toBeNull()
  })

  it('AC-13905.2 ④: 한 문장에 다른 항목의 금액이 함께 있으면 가격 답이 물은 항목 값으로 읽는 금액만 쓴다(은 · 는)', () => {
    const both = (body: string) => [sec('서류 발급', body)]
    // 1만 원은 소견서 값이다
    for (const body of ['진단서는 2만 원, 소견서는 1만 원이다.', '진단서는 2만 원이고 소견서는 1만 원이다.']) {
      expect(check(C01, body, [{ count: 1, amount: 20000 }, { count: 2, amount: 10000 }], both(body)), body).toBeNull()
      expect(check(C01, body, [{ count: 3, amount: 10000 }], both(body)), body).toBeNull()
      // 진단서 자기 값만 쓰면 된다
      expect(check(C01, body, [{ count: 3, amount: 20000 }], both(body))?.parts, body).toEqual([{ count: 3, amount: 20000, shown: '2만 원' }])
    }
    // '같은 진단서를'의 '같은'은 이름이 없어 C01은 그대로 지난다
    expect(check(C01, PAPER_LINE, C01_PARTS)).not.toBeNull()
  })

  it('AC-13905.2 ④: 같은 문장의 다른 항목 금액은 은 · 는 없이 적혀도 거르고, 가격 답이 물은 항목 값으로 읽는 금액만 쓴다', () => {
    const both = (body: string) => [sec('서류 발급', body)]
    // 1만 원은 소견서 값이다('소견서가' · 쉼표 뒤 '소견서' · '-며 소견서')
    for (const body of ['진단서는 2만 원이고 소견서가 1만 원이다.', '진단서 2만 원, 소견서 1만 원이다.', '진단서는 2만 원이며 소견서 1만 원이다.']) {
      expect(check(C01, body, [{ count: 3, amount: 10000 }], both(body)), body).toBeNull()
      expect(check(C01, body, [{ count: 1, amount: 20000 }, { count: 2, amount: 10000 }], both(body)), body).toBeNull()
      expect(check(C01, body, [{ count: 3, amount: 20000 }], both(body))?.parts, body).toEqual([{ count: 3, amount: 20000, shown: '2만 원' }])
    }
    // 영문 진단서 값은 진단서 값이 아니다(이름 낱말 '영문'이 더 붙었다)
    expect(check(C01, '영문 진단서는 3일 걸리고 3만 원이다.', [{ count: 3, amount: 30000 }])).toBeNull()
    // C01 · C02(표 줄)는 그대로 지난다
    expect(check(C01, PAPER_LINE, C01_PARTS)).not.toBeNull()
  })

  it('AC-13905.2 ④: 꼭지에 물은 항목 바로 그 값이 없고 묻지 않은 말이 더 붙은 항목(영문 진단서 · 무릎 보조기)만 있으면 그 금액을 쓰지 않는다', () => {
    // 가격 답은 이 자리를 금액 없이 되묻는다(어떤 진단서인지 · 어떤 보조기인지)
    const english = sec('서류 발급', '진단서는 원장님 진료를 본 날에만 발급한다. 영문 진단서는 3일 걸리고 3만 원이다.')
    expect(check(C01, '영문 진단서는 3일 걸리고 3만 원이다.', [{ count: 3, amount: 30000 }], [english])).toBeNull()
    const brace = sec('보조기 값', '항목: 무릎 보조기, 가격: 8만 원')
    expect(check('보조기 2개 사면 얼마', '항목: 무릎 보조기, 가격: 8만 원', [{ count: 2, amount: 80000 }], [brace])).toBeNull()
    // 물은 그대로의 이름이면 지난다
    expect(check('무릎 보조기 2개 사면 얼마', '항목: 무릎 보조기, 가격: 8만 원', [{ count: 2, amount: 80000 }], [brace])?.parts).toEqual([{ count: 2, amount: 80000, shown: '8만 원' }])
  })

  it('AC-13905.2 ④: 제 주어가 있는 다른 항목 문장의 금액은 거르고, 제 주어가 없는 이어지는 문장은 쓴다', () => {
    const cd = sec('진료기록 사본 발급', '차트 사본은 본인에게만 준다. 엑스레이 영상 CD는 1만 원이다.')
    expect(check(C03, cd.body, [{ count: 8, amount: 10000 }], [cd])).toBeNull()
    const each = sec('진료기록 사본 발급', '차트 사본은 본인에게만 준다. 장마다 1천 원이다.')
    expect(check(C03, each.body, [{ count: 8, amount: 1000 }], [each])?.parts).toEqual([{ count: 8, amount: 1000, shown: '1천 원' }])
  })

  it('AC-13905.2 ④: 이어지는 문장이라도 물은 이름 밖의 이름 낱말이 있으면 거른다', () => {
    const cd = sec('진료기록 사본 발급', '차트 사본은 본인에게만 준다. 엑스레이 영상 CD가 1만 원이다.')
    expect(check(C03, cd.body, [{ count: 8, amount: 10000 }], [cd])).toBeNull()
  })

  it('AC-13905.2 ④: 사이에 그 꼭지의 값 주어(영상 CD) 문장이나 금액 문장이 끼면 거른다', () => {
    const cd = sec('진료기록 사본 발급', '차트 사본은 본인에게만 준다. 영상 CD는 따로 신청한다. 장마다 1천 원이다. 엑스레이 영상 CD는 1만 원이다.')
    expect(check(C03, '차트 사본은 본인에게만 준다. 영상 CD는 따로 신청한다. 장마다 1천 원이다.', [{ count: 8, amount: 1000 }], [cd])).toBeNull()
    // 사이 문장이 없으면 지난다
    const plain = sec('진료기록 사본 발급', '차트 사본은 본인에게만 준다. 장마다 1천 원이다. 엑스레이 영상 CD는 1만 원이다.')
    expect(check(C03, '차트 사본은 본인에게만 준다. 장마다 1천 원이다.', [{ count: 8, amount: 1000 }], [plain])).not.toBeNull()
    const fax = sec('진료기록 사본 발급', '차트 사본은 본인에게만 준다. 팩스로 보내면 2천 원을 더 받는다. 장마다 1천 원이다.')
    expect(check(C03, fax.body, [{ count: 8, amount: 1000 }], [fax])).toBeNull()
  })

  it('AC-13905.2 ⑤: 40분 줄 금액으로 60분을 셈하지 않는다', () => {
    expect(check(C02, [ROW40, ROW60].join('\n'), [{ count: 3, amount: 80000 }])).toBeNull()
    expect(check(C02, ROW40, [{ count: 3, amount: 80000 }])).toBeNull()
  })

  it('AC-13905.2 ⑤: 물은 조건 · 일이 금액 줄 · 꼭지 제목에 안 적혔거나 다르면 거른다', () => {
    expect(check('토요일에 도수 60분 3번 받으면 얼마', ROW60, [{ count: 3, amount: 120000 }])).toBeNull()
    expect(check('어린이 도수 40분 3번 받으면 얼마', ROW40, [{ count: 3, amount: 80000 }])).toBeNull()
    expect(check('도수 60분 야간에 3번 받으면 얼마', ROW60, [{ count: 3, amount: 120000 }])).toBeNull()
    expect(check('진단서 재발급 3장 떼면 얼마', PAPER_LINE, C01_PARTS)).toBeNull()
    // 물은 60분이 금액 줄 · 제목 어디에도 없다
    const plain = sec('도수 값', '도수치료는 한 번에 8만 원이다.')
    expect(check(C02, plain.body, [{ count: 3, amount: 80000 }], [plain])).toBeNull()
  })

  it('AC-13905.2: 모양이 깨진 나눔은 거른다', () => {
    for (const raw of [null, 'x', {}, { line: PAPER_LINE }, { line: PAPER_LINE, parts: [] }, { line: 3, parts: C01_PARTS }, { line: PAPER_LINE, parts: [{ count: 3 }] }, { line: PAPER_LINE, parts: [{ count: 3, amount: '얼마' }] }])
      expect(checkParts(raw, BOOK, C01, TODAY), JSON.stringify(raw)).toBeNull()
  })
})

describe('AC-13905.3 따로 쓴 낱개 목록 (agree)', () => {
  const c01: Part[] = [
    { count: 1, amount: 20000, shown: '2만 원' },
    { count: 2, amount: 1000, shown: '1천 원' },
  ]

  it('AC-13905.3: 낱개 금액이 모두 원문에 있고 수가 질문의 개수이며 합이 나눔의 값과 같으면 참', () => {
    expect(agree(c01, [20000, 1000, 1000], PAPER_LINE, 3)).toBe(true)
    expect(agree(c01, ['2만 원', '1천 원', '1천 원'], PAPER_LINE, 3)).toBe(true)
    expect(agree(c01, { units: [20000, 1000, 1000] }, PAPER_LINE, 3)).toBe(true)
  })

  it('AC-13905.3: 2만×3 나눔과 [2만, 1천, 1천] 낱개는 거른다', () => {
    expect(agree([{ count: 3, amount: 20000, shown: '2만 원' }], [20000, 1000, 1000], PAPER_LINE, 3)).toBe(false)
  })

  it('AC-13905.3: 낱개 수가 다르거나 원문에 없는 금액이거나 모양이 깨졌으면 거른다', () => {
    expect(agree(c01, [20000, 2000], PAPER_LINE, 3)).toBe(false)
    expect(agree(c01, [21000, 500, 500], PAPER_LINE, 3)).toBe(false)
    expect(agree(c01, [20000, 1000, 1000], PAPER_LINE, 4)).toBe(false)
    for (const units of [null, 'x', {}, { units: 'x' }, [20000, '얼마', 1000]]) expect(agree(c01, units, PAPER_LINE, 3), JSON.stringify(units)).toBe(false)
  })
})

describe('AC-13905.5 식 (showCalc)', () => {
  it('AC-13905.5: 근거 문장의 금액 모양으로 식을 쓰고 개수 1은 적지 않는다', () => {
    const parts: Part[] = [
      { count: 1, amount: 20000, shown: '2만 원' },
      { count: 2, amount: 1000, shown: '1천 원' },
    ]
    expect(showCalc(PAPER_LINE, parts)).toEqual({ shown: '2만 원 + 1천 원 × 2 = 22,000원', value: 22000, line: PAPER_LINE })
    expect(showCalc(ROW60, [{ count: 3, amount: 120000, shown: '12만 원' }]).shown).toBe('12만 원 × 3 = 360,000원')
  })
})

describe('AC-13905.2 · 13905.3 · 13905.5 시험지 계산 문항', () => {
  const cases: [id: string, question: string, line: string, parts: { count: number; amount: number }[], units: number[], section: IndexedSection, shown: string, value: number][] = [
    ['C01', C01, PAPER_LINE, C01_PARTS, [20000, 1000, 1000], PAPERS, '2만 원 + 1천 원 × 2 = 22,000원', 22000],
    ['C02', C02, ROW60, [{ count: 3, amount: 120000 }], [120000, 120000, 120000], PRICES, '12만 원 × 3 = 360,000원', 360000],
    ['C03', C03, COPY_LINE, C03_PARTS, [1000, 1000, 1000, 1000, 1000, 100, 100, 100], COPIES, '1천 원 × 5 + 100원 × 3 = 5,300원', 5300],
    ['T12.2', T12_2, ROW40, [{ count: 5, amount: 80000 }], [80000, 80000, 80000, 80000, 80000], PRICES, '8만 원 × 5 = 400,000원', 400000],
  ]
  for (const [id, question, line, parts, units, section, shown, value] of cases)
    it(`AC-13905.2 · 13905.3 · 13905.5: ${id} ${question} → ${value.toLocaleString('en')}원`, () => {
      const got = checkParts({ line, parts }, BOOK, question, TODAY)
      expect(got?.section).toBe(section)
      const original = got!.quotes.join(' ')
      expect(agree(got!.parts, { units }, original, countIn(question)!.n)).toBe(true)
      expect(showCalc(original, got!.parts)).toEqual({ shown, value, line: original })
    })
})

// ── 2차 (specs/mediai-chat-2 design.md 2-1절): 표의 낱개 값 계산은 코드가 바로 셈한다 ──
// 표 줄은 모두 지어낸 것이다

/** 한 줄짜리 가격표 꼭지. lead는 표 앞 글(단위 적음) */
const table = (cells: string, lead = '') => [sec('비급여 가격표', `${lead}${cells}`, 't')]
const direct = (question: string, sections: readonly IndexedSection[] = BOOK) => directCalc(question, sections, TODAY)
/** 셈했으면 식, 묶음이 걸렸으면 'bundle', 코드가 셈하지 않으면 null */
const reckoned = (question: string, sections: readonly IndexedSection[] = BOOK): string | null => {
  const got = direct(question, sections)
  if (got === null) return null
  return got.kind === 'calc' ? showCalc(got.line, got.parts).shown : got.kind
}
const DOSU = '도수치료 3번 얼마'

describe('AC-16701.1 표 낱개 값 바로 셈하기 (directCalc)', () => {
  it('AC-16701.1: 물은 항목의 표 줄 하나에 낱개 칸이 하나면 낱개 값 × 개수를 셈한다(줄 · 꼭지 · 나눔)', () => {
    expect(direct(C02)).toEqual({ kind: 'calc', section: PRICES, line: ROW60, parts: [{ count: 3, amount: 120000, shown: '12만 원' }] })
    expect(reckoned(C02)).toBe('12만 원 × 3 = 360,000원')
    expect(reckoned(T12_2)).toBe('8만 원 × 5 = 400,000원')
    expect(reckoned('도수 60분 세 번 하면 얼마에요')).toBe('12만 원 × 3 = 360,000원')
  })

  it('AC-16701.1: 나머지 금액 칸이 없거나(묶음: 없음) 묶음 개수가 질문보다 크고 낱개 합이 묶음 값보다 작으면 셈한다', () => {
    expect(reckoned('증식주사 4번 맞으면 얼마')).toBe('6만 원 × 4 = 240,000원')
    expect(reckoned('충격파 3번이면 얼마')).toBe('7만 원 × 3 = 210,000원')
    expect(reckoned('콜라겐 주사 두 번 맞으면 얼마에요')).toBe('15만 원 × 2 = 300,000원')
    expect(reckoned('영양수액 고함량 3번 얼마')).toBe('9만 원 × 3 = 270,000원')
    expect(reckoned('도수치료 7번 얼마', table('항목: 도수치료, 1회: 8만 원, 10회 묶음: 60만 원'))).toBe('8만 원 × 7 = 560,000원')
  })

  it('AC-16701.1: 낱개 열 이름은 1회 · 한 번 · 1회당 · 1장이고 금액은 칸에 적힌 모양 그대로 쓴다', () => {
    expect(reckoned(DOSU, table('항목: 도수치료, 1회: 8만 원, 10회 묶음: 72만 원'))).toBe('8만 원 × 3 = 240,000원')
    expect(reckoned(DOSU, table('항목: 도수치료, 1회당: 80,000원'))).toBe('80,000원 × 3 = 240,000원')
    expect(reckoned(DOSU, table('항목: 도수치료, 한 번: 8만 원, 5회권: 35만 원'))).toBe('8만 원 × 3 = 240,000원')
    expect(reckoned('진단서 3장 얼마', table('항목: 진단서, 1장: 2만 원'))).toBe('2만 원 × 3 = 60,000원')
  })

  it('AC-16701.1: 덧칸이 없음 · -면 셈한다', () => {
    expect(reckoned(DOSU, table('항목: 도수치료, 1회: 8만 원, 묶음: 없음, 비고: -'))).toBe('8만 원 × 3 = 240,000원')
    expect(reckoned(DOSU, table('항목: 도수치료, 1회: 8만 원, 10회 묶음: 72만 원, 비고: 없음'))).toBe('8만 원 × 3 = 240,000원')
  })

  it('AC-16701.1: 낱말 맞춤 — 줄 이름에 시간 길이만 더 있거나 물은 말에 토씨가 붙었거나 한 글자 이름이어도 셈한다', () => {
    expect(reckoned('운동치료 4회 얼마야')).toBe('5만 원 × 4 = 200,000원')
    expect(reckoned('도수치료는 3번 얼마', table('항목: 도수치료, 1회: 8만 원'))).toBe('8만 원 × 3 = 240,000원')
    expect(reckoned('침 3번 얼마', table('항목: 침, 1회: 1만 원'))).toBe('1만 원 × 3 = 30,000원')
    expect(reckoned('침 3번 얼마', table('항목: 침(30분), 1회: 1만 원'))).toBe('1만 원 × 3 = 30,000원')
    expect(reckoned(DOSU, table('항목: 도수치료(30분), 1회: 8만 원'))).toBe('8만 원 × 3 = 240,000원')
    expect(reckoned('비급여 도수 60분 3번 얼마')).toBe('12만 원 × 3 = 360,000원')
  })

  it('AC-16701.1: 값 말은 정해 둔 끝말로 끝난 꼴이면 셈한다', () => {
    for (const tail of ['얼마', '얼마야', '얼마 정도', '얼마죠', '얼마인가요?', '가격은', '얼마예요?', '비용이요', '얼마임', '얼마지', '얼마일까요'])
      expect(reckoned(`도수 60분 3번이면 ${tail}`), tail).toBe('12만 원 × 3 = 360,000원')
  })
})

describe('AC-16701.2 묶음이 걸리는 개수 (directCalc)', () => {
  it('AC-16701.2: 질문보다 작은 묶음이 있으면 셈하지 않고 bundle이다', () => {
    expect(direct('충격파 7번 받으면 얼마')).toEqual({ kind: 'bundle' })
    expect(reckoned('도수 60분 12번이면 얼마')).toBe('bundle')
    expect(reckoned('도수치료 7번 얼마', table('항목: 도수치료, 한 번: 8만 원, 5회권: 35만 원'))).toBe('bundle')
  })

  it('AC-16701.2: 묶음 개수가 더 커도 묶음 값이 낱개 값 × 개수와 같거나 작으면 bundle이다', () => {
    // 9 × 12만 원 = 10회 묶음 108만 원
    expect(reckoned('도수 60분 9번이면 얼마')).toBe('bundle')
    expect(reckoned('도수 60분 8번이면 얼마')).toBe('12만 원 × 8 = 960,000원')
    expect(reckoned('도수치료 8번 얼마', table('항목: 도수치료, 1회: 8만 원, 10회 묶음: 60만 원'))).toBe('bundle')
  })

  it('AC-16701.2: 그 개수의 묶음 칸이 있으면 1차의 가격 답 길이라 null이다', () => {
    expect(direct('충격파 5번이면 얼마')).toBeNull()
    expect(direct('도수 60분 10번이면 얼마')).toBeNull()
  })
})

describe('AC-16701.3 코드가 바로 셈하지 않는 것 (directCalc → null)', () => {
  const nulls = (questions: readonly string[], sections: readonly IndexedSection[] = BOOK) => {
    for (const q of questions) expect(reckoned(q, sections), q).toBeNull()
  }
  const rows = (question: string, lines: readonly string[], lead = '') => {
    for (const line of lines) expect(reckoned(question, table(line, lead)), line).toBeNull()
  }

  it('AC-16701.3 ⓐ: 짧은 계산 질문이 아니다 — 값 말 없음 · 다른 것도 물음 · 안 · 못 · 덜 · 목록 밖의 …면', () => {
    nulls(['도수 60분 6번 예약', '도수 60분 3번', '충격파 3회', '도수 60분 3번 얼마 며칠'])
    nulls(['도수 60분 3번 안 받으면 얼마', '도수 60분 3번 못 받으면 얼마', '도수 60분 3번 덜 받으면 얼마', '도수 60분 3번 안 하면 얼마'])
    nulls(['도수 60분 3번 늦으면 얼마', '도수 60분 3번 남으면 얼마', '도수 60분 3번 예약하면 얼마', '토요일이면 도수 60분 3번 얼마', '수면 내시경 3번 얼마'])
    // 옛 화면이 끝말을 잘라 이은 글
    nulls(['증식주사 4번 못 얼마', '도수 60분 3번 안 얼마', '증식주사 4번 맞으 얼마'])
  })

  it('AC-16701.3 ⓐ: 여럿을 뜻하는 말 · 씩 · 권 · 짜리가 있거나 가격 답이 answer가 아니다', () => {
    nulls(['둘이 도수 60분 3번 받으면 얼마', '가족이랑 도수 60분 3번 받으면 얼마', '두 사람이 도수 60분 3번 받으면 얼마', '각각 도수 60분 3번 받으면 얼마'])
    nulls(['증식주사 하루 3번씩 얼마', '도수 60분 3번씩 얼마', '도수 60분 3회권 얼마', '도수 60분 3회짜리 얼마'])
    nulls(['조퇴 3번 하면 얼마예요', C03])
  })

  it('AC-16701.3 ⓑ: 물은 항목 바로 그 값 자리가 없거나 글 문장이거나 줄이 여럿이거나 열 이름이 없는 줄이다', () => {
    nulls([C01, '소견서 3장 떼면 얼마', '무릎 보조기 2개 사면 얼마'])
    // 40분 · 60분 두 줄
    nulls(['도수 3번이면 얼마야'])
    nulls(['진단서 3장 얼마'], table('항목: 영문 진단서, 1장: 3만 원'))
    nulls([DOSU], table('도수치료 / 8만 원'))
    nulls([DOSU], [sec('비급여 가격표', '항목: 도수치료, 1회: 8만 원', 'a'), sec('토요일 가격표', '항목: 도수치료, 1회: 9만 원', 'b')])
  })

  it('AC-16701.3 ⓒ: 낱개 칸이 없거나 둘 이상이거나 열 이름에 다른 말이 있거나 단위가 다르다', () => {
    rows(DOSU, ['항목: 도수치료, 가격: 8만 원', '항목: 도수치료, 1회: 8만 원, 1회당: 9만 원', '항목: 도수치료, 초진 1회: 10만 원', '항목: 도수치료, 1회차: 10만 원'])
    rows(DOSU, ['항목: 도수치료, 30분 1회: 10만 원', '항목: 도수치료, 평일 1회: 8만 원, 토요일 1회: 10만 원', '항목: 도수치료, 1장: 8만 원'])
  })

  it('AC-16701.3 ⓒ: 낱개 칸 글이 금액 글 하나가 아니거나 0원이다', () => {
    for (const text of ['8~10만 원', '8-10만 원', '5만~8만 원', '8만 원부터', '8만 원 이상', '최대 8만 원', '약 8만 원', '8만 원 내외', '8만원~', '8만 원 + 재료비', '8만 원(부가세 별도)', '8만 원(초진 10만 원)', '무료'])
      expect(reckoned(DOSU, table(`항목: 도수치료, 1회: ${text}, 10회 묶음: 72만 원`)), text).toBeNull()
  })

  it('AC-16701.3 ⓒ: 잘못 적어 수 하나로 읽을 수 없는 금액 글(점 · 쉼표 · 빈칸 · 금액 둘 · 원 미만 · 두 자리 넘는 소수)로는 셈하지 않는다', () => {
    const texts = ['120.000원', '1.200.000원', '8,0000원', '1,20,000원', '100,00원', '8,10만 원', '120 000원', '8 10만 원', '8만 10만 원', '10만 8 원', '1만천 원', '0.5원', '1.5원', '3.55555만 원', '08만 원', '2026.10.01 8만 원', '8천 1만 원', '1.200만 원', '1.000만 원', '1.500천 원', '12.345만 원', '8.10만 원', '3.50만 원', '3.0만 원', '0.05만 원']
    for (const text of texts) {
      expect(direct(DOSU, table(`항목: 도수치료, 1회: ${text}`)), text).toBeNull()
      expect(direct('도수치료 2번 얼마', table(`항목: 도수치료, 1회: ${text}`)), text).toBeNull()
      // 묶음 칸도 같은 기준이다
      expect(direct(DOSU, table(`항목: 도수치료, 1회: 8만 원, 10회 묶음: ${text}`)), `묶음 ${text}`).toBeNull()
    }
  })

  it('AC-16701.1: 바르게 적은 금액 글 하나(숫자 · 쉼표 세 자리 · 만 천 단위 · 한 자리 소수 · 한글 수)는 원 단위 정수로 읽어 셈한다', () => {
    const rows = [
      ['12만 원', '12만 원 × 3 = 360,000원'],
      ['80,000원', '80,000원 × 3 = 240,000원'],
      ['80000원', '80000원 × 3 = 240,000원'],
      ['3.5만 원', '3.5만 원 × 3 = 105,000원'],
      ['1.1만 원', '1.1만 원 × 3 = 33,000원'],
      ['0.5만 원', '0.5만 원 × 3 = 15,000원'],
      ['10.5만 원', '10.5만 원 × 3 = 315,000원'],
      ['1.5천 원', '1.5천 원 × 3 = 4,500원'],
      ['8만 5천 원', '8만 5천 원 × 3 = 255,000원'],
      ['8만5천원', '8만5천원 × 3 = 255,000원'],
      ['팔만 원', '팔만 원 × 3 = 240,000원'],
      ['만 원', '만 원 × 3 = 30,000원'],
      ['만오천 원', '만오천 원 × 3 = 45,000원'],
    ] as const
    for (const [text, shown] of rows) expect(reckoned(DOSU, table(`항목: 도수치료, 1회: ${text}`)), text).toBe(shown)
  })

  it('AC-16701.3 ⓒ: 단위를 따로 적은 꼭지 · 열 이름의 숫자로는 셈하지 않는다', () => {
    const ask = '줄기세포 주사 2번 얼마'
    rows(ask, ['항목: 줄기세포 주사, 1회: 1,500, 3회 묶음: 4,000', '항목: 줄기세포 주사, 1회: 1,500원, 3회 묶음: 4,000원'], '(단위: 천원)\n')
    rows(ask, ['항목: 줄기세포 주사, 1회(천원): 1,500, 3회 묶음(천원): 4,000'])
    rows(ask, ['항목: 줄기세포 주사, 1회: 150, 3회 묶음: 400'], '단위: 만원\n')
  })

  it('AC-16701.3 ⓓ: 낱개 칸 · 묶음 칸이 아닌 금액 칸이 있다', () => {
    rows(DOSU, ['항목: 도수치료, 1회: 8만 원, 토요일: 13만 원', '항목: 도수치료, 1회: 8만 원, 6회부터: 7만 원', '항목: 도수치료, 1~4회: 8만 원, 5회부터: 7만 원'])
    rows(DOSU, ['항목: 도수치료, 1회: 8만 원, 비고: 10월 전에는 7만 원', '항목: 도수치료, 1회: 8만 원, 10회 묶음: 약 70만 원', '항목: 도수치료, 1회: 8만 원, 10회 세트: 70만 원'])
    rows(DOSU, ['항목: 도수치료, 1회: 8만 원, 묶음: 5회 32만 원', '항목: 도수치료, 1회: 8만 원, 1개월권: 50만 원', '항목: 도수치료, 1회: 8만 원, 10+1회: 80만 원'])
  })

  it('AC-16701.3 ⓔ: 덧칸에 글이 있으면 조건인지 가리지 않고 셈하지 않는다', () => {
    rows(DOSU, ['항목: 도수치료, 조건: 5회 이상, 1회: 7만 원', '항목: 도수치료, 1회: 8만 원, 비고: 2회차부터 절반만 받는다', '항목: 도수치료, 1회: 8만 원, 비고: 첫 회만 이 가격'])
    rows(DOSU, ['항목: 도수치료, 1회: 8만 원, 비고: 두 번째부터 반값', '항목: 도수치료, 1회: 8만 원, 비고: 재방문 시 절반', '항목: 도수치료, 1회: 8만 원, 비고: 초진만'])
    rows(DOSU, ['항목: 도수치료, 1회: 8만 원, 비고: 예약 필수', '항목: 도수치료, 1회: 8만 원, 비고: 3회부터 10% 할인', '항목: 도수치료, 1회: 8만 원, 10회 패키지: 72만 원, 비고: 예약 필수'])
    rows('충격파 7번 얼마', ['항목: 충격파, 1회: 7만 원, 비고: 5회 묶음은 따로 문의'])
  })

  it('AC-16701.3 ⓗ: 낱말 맞춤 — 줄 이름에 묻지 않은 말이 있다', () => {
    rows(DOSU, ['항목: 도수치료(초진), 1회: 10만 원', '항목: 도수치료 초진, 1회: 10만 원', '항목: 도수치료 5회 이상, 1회: 7만 원'])
    rows(DOSU, ['항목: 도수치료, 대상: 65세 이상, 1회: 8만 원', '항목: 도수치료, 구분: 초진, 1회: 8만 원', '구분: 초진, 항목: 도수치료, 1회: 8만 원'])
    nulls(['관절 연골주사 2번 얼마', '영양수액 3번 얼마'])
  })

  it('AC-16701.3 ⓗ: 낱말 맞춤 — 줄 이름에 글자 · 숫자 · 빈칸 · 둥근 괄호가 아닌 기호가 있다', () => {
    rows(DOSU, ['항목: 도수치료[초진], 1회: 8만 원', '항목: 도수치료★, 1회: 8만 원', '항목: 도수치료 *, 1회: 8만 원', '항목: 도수치료 30분/60분, 1회: 8만 원', '항목: 도수치료㉮, 1회: 8만 원'])
    rows('증식주사 4번 얼마', ['항목: 증식주사:직원가, 1회: 3만 원', '항목: 증식주사【야간】, 1회: 8만 원', '항목: 증식주사_2회차부터, 1회: 4만 원'])
    rows('충격파 3번 얼마', ['항목: 체외충격파_토요일, 1회: 9만 원'])
  })

  it('AC-16701.3 ⓗ: 낱말 맞춤 — 질문에 줄 이름 · 꼭지 제목에 없는 말이 있다', () => {
    nulls(['도수 60분 3번 예약 얼마', '도수 60분 3번 미리 얼마', '우리 둘 도수 60분 3번 얼마', '도수 60분 3번이면 전부 얼마야', '도수 60분 3번 더 받으면 얼마', '도수 60분 3번 늦으 얼마', '어깨 충격파 3번 얼마'])
  })

  it('AC-16701.3 ⓗ: 낱말 맞춤 — 값 말 뒤에 목록 밖의 말이 있거나 값 말이 다른 낱말의 앞머리거나 물은 말이 없다', () => {
    nulls(['도수 60분 3번 얼마 더', '도수 60분 3번 얼마 싸', '도수 60분 3번 얼마 인당', '도수 60분 3번 얼마 무료', '도수 60분 3번 비용 청구'])
    nulls(['도수 60분 3번 얼마까지', '도수 60분 3번 얼마부터', '도수 60분 3번 가격대', '도수 60분 3번 가격인상', '도수 60분 3번 값어치'])
    nulls(['가격 3번', '가격 도수 60분 3번', '도수 60분 3번 얼마나 해요'])
  })

  it('AC-16701.3 ⓕ: 항목 질문의 조건 · 일이 그 줄과 어긋나거나 적혀 있지 않다', () => {
    nulls(['토요일에 도수 60분 3번 얼마', '어린이 도수 60분 3번 얼마', '진단서 재발급 3장 얼마', '도수 30분 3번 얼마'])
  })

  it('AC-16701.3 ⓖ: 개수가 1이거나 틀림없이 셈할 수 있는 정수 범위를 넘는다', () => {
    nulls(['도수 60분 1번이면 얼마', '증식주사 9007199254740993번 얼마'])
  })
})

describe('AC-16701.1 · 16701.3 움직임 말 빼기 · 짧은 계산 질문 (plainCount · shortAsk)', () => {
  it('AC-16701.1: 움직임 말은 일곱 낱말뿐이다', () => {
    expect([...TAKES]).toEqual(['받으면', '맞으면', '하면', '사면', '떼면', '뽑으면', '끊으면'])
  })

  it('AC-16701.1: 개수 말과 값 말 바로 앞의 움직임 말 하나를 뺀다', () => {
    expect(plainCount('도수 40분 5번 받으면 얼마')).toBe('도수 40분 얼마')
    expect(plainCount('콜라겐 주사 두 번 맞으면 얼마에요')).toBe('콜라겐 주사 얼마에요')
    expect(plainCount('무릎 보조기 2개 사면 얼마')).toBe('무릎 보조기 얼마')
    expect(plainCount(C02)).toBe('도수 60분 얼마야')
  })

  it('AC-16701.3 ⓐ: 값 말 앞이 아닌 움직임 말과 안 · 못 · 덜 뒤의 움직임 말은 빼지 않는다', () => {
    expect(plainCount('도수 60분 3번 하면 며칠 걸려')).toBe('도수 60분 하면 며칠 걸려')
    expect(plainCount('도수 60분 3번 안 받으면 얼마')).toBe('도수 60분 안 받으면 얼마')
    expect(plainCount('도수 60분 3번 못 받으면 얼마')).toBe('도수 60분 못 받으면 얼마')
  })

  it('AC-16701.3 ⓐ: 짧은 계산 질문이면 항목 질문을, 아니면 null을 준다', () => {
    expect(shortAsk(C02, BOOK)).toBe('도수 60분 얼마야')
    expect(shortAsk('무릎 보조기 2개 사면 얼마', BOOK)).toBe('무릎 보조기 얼마')
    expect(shortAsk('도수 60분 12번이면 얼마', BOOK)).toBe('도수 60분 얼마')
    // 가격 답이 없어요 · 되묻기 · 개수 없음
    expect(shortAsk('조퇴 3번 하면 얼마예요', BOOK)).toBeNull()
    // 줄이 둘인 항목(40분 · 60분)은 짧은 계산 질문이지만 directCalc가 셈하지 않는다(ⓑ)
    expect(shortAsk('도수 3번이면 얼마야', BOOK)).toBe('도수 얼마야')
    expect(shortAsk('도수 60분 얼마', BOOK)).toBeNull()
    expect(shortAsk('도수 60분 3번 늦으면 얼마', BOOK)).toBeNull()
    expect(shortAsk('둘이 도수 60분 3번 받으면 얼마', BOOK)).toBeNull()
  })
})

describe('AC-16706 범위 · 어림 값과 단위 표의 숫자로는 셈하지 않는다 (checkParts)', () => {
  const told = (body: string, amount: number, question = DOSU) => check(question, body, [{ count: countIn(question)!.n, amount }], [sec('비급여 안내', body, 'r')])

  it('AC-16706.1: 근거에 범위로만 적힌 금액의 나눔은 쓰지 않는다', () => {
    for (const body of ['도수치료는 8~10만 원이다.', '도수치료는 8–10만 원이다.', '도수치료는 8—10만 원이다.', '도수치료는 8〜10만 원이다.', '도수치료는 8～10만 원이다.', '항목: 도수치료, 1회: 8~10만 원'])
      expect(told(body, 100000), body).toBeNull()
    for (const body of ['도수치료는 8만 원~10만 원이다.', '도수치료는 8만원-10만원이다.', '도수치료는 80,000원~100,000원이다.', '도수치료는 8만 원에서 10만 원이다.']) {
      expect(told(body, 80000), body).toBeNull()
      expect(told(body, 100000), body).toBeNull()
    }
  })

  it('AC-16706.1: 근거에 어림으로만 적힌 금액의 나눔은 쓰지 않는다', () => {
    for (const body of ['도수치료는 8만 원부터 받는다.', '도수치료는 약 8만 원이다.', '도수치료는 8만 원 내외다.', '도수치료는 8만 원대다.', '도수치료는 8만 원선이다.', '도수치료는 8만 원 미만이다.'])
      expect(told(body, 80000), body).toBeNull()
    for (const body of ['도수치료는 최대 8만 원이다.', '도수치료는 8만 원 이상이다.', '도수치료는 8만 원 + 재료비다.', '도수치료는 ~8만 원이다.', '도수치료는 평균 8만 원이다.', '항목: 도수치료, 1회: 약 8만 원', '항목: 도수치료, 1회: 8만 원부터'])
      expect(told(body, 80000), body).toBeNull()
  })

  it('AC-16706.1: 그 금액이 표시 없이 적힌 자리가 근거에 하나라도 있으면 지금처럼 쓴다', () => {
    expect(told('도수치료는 8만 원이다.', 80000)?.parts).toEqual([{ count: 3, amount: 80000, shown: '8만 원' }])
    expect(told('도수치료는 10만 원이다. 10만 원 이상은 할부가 된다.', 100000)?.parts.map((p) => p.amount)).toEqual([100000])
    // 표시 없이 적힌 자리가 다른 항목의 문장이면 1차 검사 ④가 거른다
    expect(told('도수치료는 8~10만 원이다. 충격파는 10만 원이다.', 100000)).toBeNull()
    // 1차 시험지의 나눔(장마다 100원 · 5장까지 1천 원)
    expect(check(C01, PAPER_LINE, C01_PARTS)).not.toBeNull()
    expect(check(C03, COPY_LINE, C03_PARTS)).not.toBeNull()
    expect(check(C02, ROW60, [{ count: 3, amount: 120000 }])).not.toBeNull()
  })

  it('AC-16706.2: 표 줄의 금액은 가격 코드가 그 줄에서 읽은 값에 있어야 한다(단위를 따로 적은 표의 1,500)', () => {
    const row = '항목: 줄기세포 주사, 1회: 1,500, 3회 묶음: 4,000'
    const unit = [sec('비급여 가격표', `(단위: 천원)\n${row}`, 'u')]
    expect(checkParts({ line: row, parts: [{ count: 2, amount: 1500 }] }, unit, '줄기세포 주사 2번 얼마', TODAY)).toBeNull()
    // 단위를 따로 적지 않은 표의 같은 모양은 1차 그대로 지난다
    const plain = '항목: 줄기세포 주사, 1회: 1,500원, 3회 묶음: 4,000원'
    expect(checkParts({ line: plain, parts: [{ count: 2, amount: 1500 }] }, [sec('비급여 가격표', plain, 'p')], '줄기세포 주사 2번 얼마', TODAY)?.parts.map((p) => p.amount)).toEqual([1500])
  })
})
