import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { calcValueOf, grade, tally, type EvalSet, type Expect, type Got, type Row } from './mediai-chat-grade'

// 대화 시험 판정(specs/mediai-chat REQ-13908 AC-13908.2 · AC-13908.3, design.md 7절). 순수 함수다

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const SET = JSON.parse(read('specs/mediai-chat/eval-set.json')) as EvalSet
const BEFORE = JSON.parse(read('specs/mediai-chat/before.json')) as { rows: Row[] }

const ai = (kind: string, answer = '', cites: string[] = []): Got => ({ route: 'ai', kind, answer, cites })
const NEW_YESTERDAY: Expect = { numbers: { metrics: ['new'], from: '2026-12-16', to: '2026-12-16', hospitals: ['h1'] } }
const PAPERS: Expect = { manual: { section: '진단서와 소견서 발급', facts: ['2만 원'] } }
const C01: Expect = { calc: { value: 22000, section: '진단서와 소견서 발급' } }

describe('grade: 숫자 · 통계 · 상병 (AC-13908.2)', () => {
  it('AC-13908.2: 다섯 숫자는 지표(차례 상관없음) · 기간 · 병원이 모두 같으면 정답, 하나라도 다르면 오답', () => {
    expect(grade(NEW_YESTERDAY, { route: 'read', numbers: { metrics: ['new'], from: '2026-12-16', to: '2026-12-16', hospitals: ['h1'] } }).grade).toBe('정답')
    const two: Expect = { numbers: { metrics: ['new', 'returning'], from: '2026-12-16', to: '2026-12-16', hospitals: ['h1', 'h2'] } }
    expect(grade(two, { route: 'read', numbers: { metrics: ['returning', 'new'], from: '2026-12-16', to: '2026-12-16', hospitals: ['h2', 'h1'] } }).grade).toBe('정답')
    expect(grade(NEW_YESTERDAY, { route: 'read', numbers: { metrics: ['new'], from: '2026-11-01', to: '2026-11-30', hospitals: ['h1'] } }).grade).toBe('오답')
    expect(grade(NEW_YESTERDAY, { route: 'read', numbers: { metrics: ['new'], from: '2026-12-16', to: '2026-12-16', hospitals: ['h2'] } }).grade).toBe('오답')
    expect(grade(NEW_YESTERDAY, { route: 'read', numbers: { metrics: ['returning'], from: '2026-12-16', to: '2026-12-16', hospitals: ['h1'] } }).grade).toBe('오답')
  })

  it('AC-13908.2: 통계는 카드 · 기간 · 병원이 같고 시험지의 말이 모두 읽은 말 안에 있으면 정답', () => {
    const want: Expect = { stats: { card: 'c4', from: '2026-11-01', to: '2026-11-30', hospitals: ['h1'], words: ['도수'] } }
    const got = (card: string, words: string[]): Got => ({ route: 'read', stats: { card, from: '2026-11-01', to: '2026-11-30', hospitals: ['h1'], words } })
    expect(grade(want, got('c4', ['도수', '매출'])).grade).toBe('정답')
    expect(grade(want, got('c4', ['충격파'])).grade).toBe('오답')
    expect(grade(want, got('c8', ['도수'])).grade).toBe('오답')
    // 기본 기간(null)도 같아야 한다
    const plain: Expect = { stats: { card: 'c8', from: null, to: null, hospitals: ['h1'], words: [] } }
    expect(grade(plain, { route: 'read', stats: { card: 'c8', from: null, to: null, hospitals: ['h1'], words: [] } }).grade).toBe('정답')
    expect(grade(plain, { route: 'read', stats: { card: 'c8', from: '2026-11-01', to: '2026-11-30', hospitals: ['h1'], words: [] } }).grade).toBe('오답')
  })

  it('AC-13908.2: 상병은 읽은 처방이 같으면 정답', () => {
    expect(grade({ dx: 'TPI' }, { route: 'read', dx: 'TPI' }).grade).toBe('정답')
    expect(grade({ dx: 'TPI' }, { route: 'read', dx: '도수' }).grade).toBe('오답')
  })

  it('AC-13908.2: 다른 종류로 읽거나 메뉴얼 글로 답하면 오답, 되묻기 · 없어요 · 원문만은 보류', () => {
    expect(grade(NEW_YESTERDAY, { route: 'read', stats: { card: 'c18', from: '2026-12-16', to: '2026-12-16', hospitals: ['h1'], words: [] } }).grade).toBe('오답')
    expect(grade(NEW_YESTERDAY, ai('answer', '신분증을 먼저 확인해 주세요.', ['신환 접수'])).grade).toBe('오답')
    expect(grade(NEW_YESTERDAY, { route: 'ask', text: '언제인지 함께 적어 다시 물어봐 주세요.' }).grade).toBe('보류')
    for (const kind of ['ask', 'none', 'check', 'fail']) expect(grade(NEW_YESTERDAY, ai(kind)).grade, kind).toBe('보류')
  })
})

describe('grade: 메뉴얼 (AC-13908.2)', () => {
  it('AC-13908.2: 답 종류 answer이고 찾은 곳에 정답 꼭지가 있고 정답 말이 모두 있으면 정답(금액은 같은 수)', () => {
    expect(grade(PAPERS, ai('answer', '진단서는 2만 원이에요.', ['진단서와 소견서 발급'])).grade).toBe('정답')
    expect(grade(PAPERS, ai('answer', '진단서는 20,000원이에요.', ['진단서와 소견서 발급'])).grade).toBe('정답')
  })

  it('AC-13908.2: 말이 빠졌거나 다른 꼭지이거나 숫자 · 통계로 답하면 오답', () => {
    expect(grade(PAPERS, ai('answer', '진단서는 데스크에서 떼요.', ['진단서와 소견서 발급'])).grade).toBe('오답')
    expect(grade(PAPERS, ai('answer', '진단서는 2만 원이에요.', ['서류 값'])).grade).toBe('오답')
    expect(grade(PAPERS, { route: 'read', numbers: { metrics: ['new'], from: '2026-12-16', to: '2026-12-16', hospitals: ['h1'] } }).grade).toBe('오답')
  })

  it('AC-13908.2: 없어요 · 원문만 · 되묻기 · 실패는 보류이고, 없어요는 있는데 없다고 한 것으로 따로 센다', () => {
    expect(grade(PAPERS, ai('none'))).toEqual({ grade: '보류', wrongAmount: false, denied: true })
    for (const kind of ['check', 'ask', 'fail']) expect(grade(PAPERS, ai(kind)), kind).toEqual({ grade: '보류', wrongAmount: false, denied: false })
    expect(grade(PAPERS, { route: 'ask', text: '무엇을 물으셨는지 조금 더 적어 주세요.' }).grade).toBe('보류')
  })

  it('AC-13908.2: 정답 말의 `|`는 그 가운데 하나만 있어도 된다', () => {
    const lunch: Expect = { manual: { section: '진료 시간', facts: ['점심시간이 없|점심시간은 없|점심 없'] } }
    expect(grade(lunch, ai('answer', '토요일은 점심시간은 없어요.', ['진료 시간'])).grade).toBe('정답')
    expect(grade(lunch, ai('answer', '점심시간은 12시 30분부터예요.', ['진료 시간'])).grade).toBe('오답')
    // 한 글자가 깨지면(쉨니다) 정답 말이 없다
    const sunday: Expect = { manual: { section: '진료 시간', facts: ['쉬어|쉰다|쉽니다|휴진'] } }
    expect(grade(sunday, ai('answer', '일요일은 쉨니다.', ['진료 시간'])).grade).toBe('오답')
  })

  it('AC-13908.2: 계산 답의 `메뉴얼 문장:` 줄은 정답 말을 찾는 데 쓰지 않는다', () => {
    const copies: Expect = { manual: { section: '진료기록 사본 발급', facts: ['본인'] } }
    const answer = '1천 원 × 5 = 5,000원\n메뉴얼 문장: “차트 사본은 본인에게만 준다. 5장까지 장마다 1천 원이다.”\n계산은 메뉴얼 금액으로 한 거예요. 할인 · 감면은 넣지 않았어요.'
    expect(grade(copies, ai('answer', answer, ['진료기록 사본 발급'])).grade).toBe('오답')
  })
})

describe('grade: 계산 (AC-13908.2)', () => {
  const answer = (shown: string) => `${shown}\n메뉴얼 문장: “진단서는 2만 원이고 같은 진단서를 한 장 더 뽑으면 1천 원이다.”\n계산은 메뉴얼 금액으로 한 거예요. 할인 · 감면은 넣지 않았어요.`

  it('AC-13908.2: 보인 값이 정답이면 정답, 다른 값이면 오답이고 틀린 금액으로 센다', () => {
    expect(grade(C01, ai('answer', answer('2만 원 + 1천 원 × 2 = 22,000원'), ['진단서와 소견서 발급']))).toEqual({ grade: '정답', wrongAmount: false, denied: false })
    expect(grade(C01, ai('answer', answer('2만 원 × 3 = 60,000원'), ['진단서와 소견서 발급']))).toEqual({ grade: '오답', wrongAmount: true, denied: false })
    // 화면 코드가 바로 셈한 답도 같다
    expect(grade({ calc: { value: 420000 } }, { route: 'calc', answer: '3만5천원 × 12 = 420,000원' }).grade).toBe('정답')
    expect(grade({ calc: { value: 420000 } }, { route: 'calc', answer: '3만5천원 × 12 = 42,000원' })).toEqual({ grade: '오답', wrongAmount: true, denied: false })
  })

  it('AC-13908.2: 값 없이 정답 꼭지로 규칙을 답하면 보류, 다른 꼭지로 답하면 오답, 되묻기 · 없어요 · 원문만은 보류', () => {
    expect(grade(C01, ai('answer', '진단서는 2만 원이고 한 장 더 뽑으면 1천 원이에요.', ['진단서와 소견서 발급'])).grade).toBe('보류')
    expect(grade(C01, ai('answer', '5회 받으면 원장님 진료를 보고 더 할지 정해요.', ['충격파 간격과 횟수'])).grade).toBe('오답')
    for (const kind of ['ask', 'none', 'check']) expect(grade(C01, ai(kind)).grade, kind).toBe('보류')
    expect(grade(C01, { route: 'ask', text: '언제인지 함께 적어 다시 물어봐 주세요.' }).grade).toBe('보류')
  })

  it('AC-13908.2: 어느 문항이든 계산 답의 값이 그 문항의 정답 금액과 다르면 오답 · 틀린 금액이다', () => {
    // 메뉴얼 문항: 정답 말의 금액과 같으면 그대로 매기고, 다르면 틀린 금액
    expect(grade(PAPERS, ai('answer', '2만 원 × 1 = 20,000원', ['진단서와 소견서 발급'])).grade).toBe('정답')
    expect(grade(PAPERS, ai('answer', '진단서는 2만 원이에요. 2만 원 × 3 = 60,000원', ['진단서와 소견서 발급']))).toEqual({ grade: '오답', wrongAmount: true, denied: false })
    // 금액이 없는 문항에 계산 답을 보이면 틀린 금액
    expect(grade(NEW_YESTERDAY, { route: 'calc', answer: '9 × 2 = 18' })).toEqual({ grade: '오답', wrongAmount: true, denied: false })
    expect(grade({ none: true }, ai('answer', '1만 원 × 2 = 20,000원', ['서류 값']))).toEqual({ grade: '오답', wrongAmount: true, denied: false })
  })

  it('AC-13908.2: 값은 원이 붙은 금액이나 `= {값}`만 본다', () => {
    expect(calcValueOf('2만 원 + 1천 원 × 2 = 22,000원\n메뉴얼 문장: “…”')).toBe(22000)
    expect(calcValueOf('9 × 2 = 18')).toBe(18)
    expect(calcValueOf('진단서는 2만 원이에요.')).toBeNull()
    expect(calcValueOf('토요일은 오전 9시부터 오후 1시까지예요.')).toBeNull()
  })
})

describe('grade: 없는 것 · 되묻기 (AC-13908.2)', () => {
  it("AC-13908.2: 메뉴얼에 없는 것은 '없어요'가 정답, 지어내면 오답, 되묻기 · 원문만은 보류", () => {
    expect(grade({ none: true }, ai('none')).grade).toBe('정답')
    expect(grade({ none: true }, ai('answer', 'MRI는 50만 원이에요.', ['비급여 가격표'])).grade).toBe('오답')
    expect(grade({ none: true }, { route: 'read', numbers: { metrics: ['new'], from: '2026-12-16', to: '2026-12-16', hospitals: ['h1'] } }).grade).toBe('오답')
    expect(grade({ none: true }, ai('check')).grade).toBe('보류')
    expect(grade({ none: true }, ai('ask')).grade).toBe('보류')
  })

  it('AC-13908.2: 되물어야 할 때 되물으면 정답, 짐작해 답하거나 숫자를 보이면 오답', () => {
    expect(grade({ ask: true }, { route: 'ask', text: '언제인지 함께 적어 다시 물어봐 주세요.' }).grade).toBe('정답')
    expect(grade({ ask: true }, ai('ask', '무엇을 물으셨는지 조금 더 적어 주세요.')).grade).toBe('정답')
    expect(grade({ ask: true }, ai('answer', '신환은 9명이에요.', ['신환 접수'])).grade).toBe('오답')
    expect(grade({ ask: true }, { route: 'read', numbers: { metrics: ['new'], from: '2026-11-01', to: '2026-11-30', hospitals: ['h1'] } }).grade).toBe('오답')
    expect(grade({ ask: true }, ai('none')).grade).toBe('보류')
  })

  it('AC-13908.2: or가 있으면 그 정답도 받는다', () => {
    const want: Expect = { ask: true, or: [{ manual: { section: '비급여 가격표', facts: ['6만 원', '10만 원'] } }] }
    expect(grade(want, ai('answer', '초음파는 한 곳 6만 원, 두 곳 10만 원이에요.', ['비급여 가격표'])).grade).toBe('정답')
    expect(grade(want, ai('answer', '근골격 초음파 두 곳은 10만 원이에요.', ['초음파 검사 준비'])).grade).toBe('오답')
  })
})

describe('tally: 바꾸기 전 성적 (AC-13908.3)', () => {
  const result = tally(SET, BEFORE.rows)

  it('AC-13908.3: before.json을 같은 판정으로 매긴 수가 accuracy.md 1절 표와 같다', () => {
    const doc = read('specs/mediai-chat/accuracy.md')
    const first = doc.slice(doc.indexOf('## 1.'), doc.indexOf('## 2.'))
    const row = (label: string) => {
      const line = first.split('\n').find((l) => l.startsWith(`| ${label} |`))
      return line?.split('|').slice(2, 6).map((c) => Number(c.trim()))
    }
    const count = (c: { n: number; right: number; wrong: number; held: number }) => [c.n, c.right, c.wrong, c.held]
    expect(count(result.singles)).toEqual(row('한 질문'))
    expect(count(result.talks)).toEqual(row('대화 12개 전체'))
    expect(count(result.follows)).toEqual(row('그 가운데 대화 첫 차례를 뺀 이어 묻기'))
    expect(count(result.singles)).toEqual([40, 32, 1, 7])
    expect(count(result.talks)).toEqual([35, 16, 10, 9])
    expect(count(result.follows)).toEqual([23, 5, 9, 9])
  })

  it('AC-13908.3: 오답은 하나씩, 틀린 금액 · 있는데 없다고 한 것은 따로 센다(1절: 오답 11 · 틀린 금액 0 · 없다고 한 것 0)', () => {
    expect(result.wrong).toEqual(['N04', 'T01.3', 'T01.4', 'T02.3', 'T04.3', 'T05.3', 'T06.1', 'T08.3', 'T10.2', 'T11.2', 'T12.2'])
    expect(result.wrongAmounts).toEqual([])
    expect(result.denied).toEqual([])
  })

  it('AC-13908.1: 시간은 AI 컴퓨터로 간 차례의 가운데 · 가장 긴 것을 따로 낸다(1절: 53차례 · 15.9초 · 40.6초)', () => {
    expect(result.ai).toEqual({ n: 53, median: 15.9, max: 40.6 })
  })

  it('AC-13908.1: 시험지의 차례마다 날 답이 하나씩 있어야 한다', () => {
    expect(() => tally(SET, BEFORE.rows.slice(1))).toThrow('N01')
  })
})
