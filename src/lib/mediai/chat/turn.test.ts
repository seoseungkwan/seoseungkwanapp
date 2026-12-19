import { describe, expect, it } from 'vitest'
import type { AskHospital, Metric } from '@/lib/mediai/numbers/types'
import { ASK_WHAT } from './understand'
import { ZERO_DIVIDE } from './calc'
import { contextOf, planRoute, planTurn, readsAsNumbers, whenOff, type Plan, type TurnKnown } from './turn'
import type { Frame, Turn } from './types'

// 대화 두뇌 (specs/mediai-chat design.md 2 · 6절, TASK-7). 병원 이름 · 질문은 모두 지어낸 것이다. 오늘은 2026-12-17 목요일

const H1: AskHospital = { id: 'h1', name: '가나정형외과의원', mine: true }
const H2: AskHospital = { id: 'h2', name: '다라정형외과의원', mine: false }
const H3: AskHospital = { id: 'h3', name: '마바의원', mine: false }
const KNOWN: TurnKnown = { today: '2026-12-17', hospitals: [H1, H2, H3], isAdmin: true, dxHidden: false }

const turn = (said: string, frame: Frame | null, heard: string | null = null): Turn => ({ said, heard, frame })
const numbers = (text: string) => turn(text, { kind: 'numbers', text })
const manual = (text: string, said = text) => turn(said, { kind: 'manual', text }, said === text ? null : text)
const price = (item: string, text: string) => turn(text, { kind: 'price', item, text })

/** 화면 코드가 답하는 숫자 질문의 읽은 것(병원 id · 숫자 · 기간) */
function numbersOf(plan: Plan) {
  if (plan.go !== 'here' || plan.read.kind !== 'numbers') return plan
  const { ask } = plan.read
  return { hospitals: ask.hospitals.map((h) => h.id), metrics: ask.metrics, from: ask.range.from, to: ask.range.to }
}
const asked = (metrics: Metric[], from: string, to = from, hospitals = ['h1']) => ({ hospitals, metrics, from, to })

describe('planTurn 0~1: 개인정보 · 셈만 있는 글', () => {
  it('AC-13909.1: 개인정보 모양이면 읽지도 보내지도 않는다', () => {
    expect(planTurn('010-1234-5678 진단서 얼마', [], KNOWN)).toEqual({ go: 'private' })
  })

  it('AC-13905.1: 셈만 있는 글은 코드가 셈한다(AI를 부르지 않음)', () => {
    expect(planTurn('3만5천원 곱하기 12', [], KNOWN)).toEqual({ go: 'calc', text: '3만5천원 × 12 = 420,000원' })
    expect(planTurn('5만 ÷ 0', [], KNOWN)).toEqual({ go: 'calc', text: ZERO_DIVIDE })
  })
})

describe('planTurn 2~4: 코드가 읽고 잇기', () => {
  it('AC-13903.2: 앞 대화 없이 `ㅇㅈ 매출` · `ㄱㅈ 매출`은 어제 · 그저께 매출이고 알아들은 말이 있다', () => {
    const yesterday = planTurn('ㅇㅈ 매출', [], KNOWN)
    expect(numbersOf(yesterday)).toEqual(asked(['revenue'], '2026-12-16'))
    expect(yesterday).toMatchObject({ heard: '어제 매출', frame: { kind: 'numbers', text: '어제 매출' } })
    expect(numbersOf(planTurn('ㄱㅈ 매출', [], KNOWN))).toEqual(asked(['revenue'], '2026-12-15'))
  })

  it('AC-13902.1 · AC-13902.3: 앞 차례가 숫자일 때 `매출은` · `그럼 매출은?`은 언제 되묻기가 아니라 앞 때의 매출이다', () => {
    const turns = [numbers('어제 신환 몇명?')]
    for (const said of ['매출은', '그럼 매출은?']) {
      const plan = planTurn(said, turns, KNOWN)
      expect(numbersOf(plan), said).toEqual(asked(['revenue'], '2026-12-16'))
      expect(plan).toMatchObject({ heard: expect.stringContaining('매출') })
    }
    const later = planTurn('그럼 지난달은?', turns, KNOWN)
    expect(numbersOf(later)).toEqual(asked(['new'], '2026-11-01', '2026-11-30'))
    expect(later).toMatchObject({ heard: '지난달 신환 몇명?', frame: { kind: 'numbers', text: '지난달 신환 몇명?' } })
  })

  it('AC-13902.9: 온전한 새 질문은 앞 대화를 섞지 않는다(알아들은 말 없음)', () => {
    const plan = planTurn('어제 매출 얼마', [numbers('지난달 신환 몇명?')], KNOWN)
    expect(numbersOf(plan)).toEqual(asked(['revenue'], '2026-12-16'))
    expect(plan).toMatchObject({ heard: null })
  })

  it('AC-13907.2: 때가 없는 숫자 질문은 언제 되묻기 하나이고 짐작해 답하지 않는다', () => {
    const plan = planTurn('신환 몇명왔어', [], KNOWN)
    expect(plan).toMatchObject({ go: 'here', read: { kind: 'say', why: 'when' }, frame: { kind: 'pending', why: 'when', text: '신환 몇명왔어' } })
  })

  it('AC-13902.7: 언제 되묻기 뒤 때만 적으면 앞 질문에 그 때를 넣어 답한다', () => {
    const asking = planTurn('신환 몇명왔어', [], KNOWN)
    const plan = planTurn('어제', [turn('신환 몇명왔어', asking.go === 'here' ? asking.frame : null)], KNOWN)
    expect(numbersOf(plan)).toEqual(asked(['new'], '2026-12-16'))
    expect(plan).toMatchObject({ heard: '어제 신환 몇명왔어' })
  })

  it('AC-13902.1: 가격 차례 뒤 다른 항목 이름은 코드가 이은 글을 앞 대화 없이 보낸다', () => {
    const plan = planTurn('소견서는?', [price('진단서', '진단서 얼마예요')], KNOWN)
    expect(plan).toEqual({ go: 'server', text: '소견서 얼마', context: [], heard: '소견서 얼마', frame: { kind: 'price', item: '소견서', text: '소견서 얼마' } })
  })

  it('AC-13909.1: 가격 차례 뒤라도 코드가 숫자 · 통계로 읽은 글은 보내지 않고 화면이 되묻는다', () => {
    const before = [price('도수 40분', '도수 40분 얼마')]
    for (const said of ['매출은?', '매출 알려줘', '다라정형외과의원 매출은?']) {
      const plan = planTurn(said, before, KNOWN)
      expect(plan.go, said).toBe('here')
    }
    expect(planTurn('매출은?', before, { ...KNOWN, isAdmin: false }).go).toBe('here')
    // 코드가 못 읽는 숫자 말 · 병원 이름도 앞 가격 항목으로 바꿔 '… 얼마'를 만들지 않는다
    for (const said of ['신환도', '누적 신환은?', '다라정형외과의원은?']) {
      const plan = planTurn(said, before, KNOWN)
      expect(plan.go === 'server' && plan.heard !== null, said).toBe(false)
    }
  })

  it('AC-13901.3: 앞 대화가 없으면(새 대화) 이어 묻기 모양도 잇지 않는다', () => {
    expect(planTurn('그럼 지난달은?', [], KNOWN)).toEqual({ go: 'server', text: '그럼 지난달은?', context: [], heard: null, frame: { kind: 'manual', text: '그럼 지난달은?' } })
  })
})

describe('planTurn 5: AI 컴퓨터로 보내기와 앞 대화', () => {
  it('AC-13903.3: 코드가 읽지 못한 짧은 글 · 일상 표현은 앞 대화와 함께 AI 컴퓨터로 간다', () => {
    const plan = planTurn('반차는?', [manual('연차 언제까지 신청해')], KNOWN)
    expect(plan).toEqual({ go: 'server', text: '반차는?', context: ['연차 언제까지 신청해'], heard: null, frame: { kind: 'manual', text: '반차는?' } })
  })

  it('AC-13907.1: 메뉴얼에 없을 수 있는 것도 앞 항목으로 잇지 않고 친 글 그대로 보낸다', () => {
    const plan = planTurn('MRI 가격', [price('진단서', '진단서 얼마예요')], KNOWN)
    expect(plan).toEqual({ go: 'server', text: 'MRI 가격', context: ['진단서 얼마예요'], heard: null, frame: { kind: 'price', item: 'MRI', text: 'MRI 가격' } })
  })

  it('AC-13904.1: 보내는 앞 대화는 메뉴얼 · 가격 차례의 알아들은 질문만 최근 것부터 셋이다', () => {
    const turns = [
      manual('주차 어디야'),
      manual('연차 언제까지 신청해'),
      numbers('어제 신환 몇명?'),
      turn('TPI 상병 뭐 넣어야 돼', { kind: 'dx', word: 'TPI' }),
      turn('지난달 원장님별 신환', { kind: 'stats', text: '지난달 원장님별 신환' }),
      price('진단서', '진단서 얼마예요'),
      manual('소견서 얼마', '소견서는?'),
    ]
    expect(contextOf(turns)).toEqual(['소견서 얼마', '진단서 얼마예요', '연차 언제까지 신청해'])
    const sent = contextOf(turns).join('\n')
    for (const word of ['신환', 'TPI', '원장님별']) expect(sent).not.toContain(word)
  })

  it('AC-13901.2: 앞 대화로 쓰는 것은 가장 최근 여섯 차례뿐이다', () => {
    const turns = [manual('주차 어디야'), ...Array.from({ length: 6 }, (_, i) => numbers(`${i + 1}일 신환 몇명?`))]
    expect(contextOf(turns)).toEqual([])
    expect(contextOf(turns.slice(1 - 7))).toEqual([])
    expect(contextOf([manual('주차 어디야'), ...turns.slice(2)])).toEqual(['주차 어디야'])
  })

  it('AC-13904.1: 줄바꿈으로 이은 글이 600자면 되고, 601자면 오래된 차례를 뺀다', () => {
    const a = '가'.repeat(298)
    const b = '나'.repeat(300)
    // 298 + 줄바꿈 1 + 300 = 599, 여기에 1자를 더해 600
    expect(contextOf([manual(`${a}다`), manual(b)])).toEqual([b, `${a}다`])
    expect(contextOf([manual(`${a}다라`), manual(b)])).toEqual([b])
  })

  it('AC-13909.1: 개인정보 모양인 앞 대화 글은 빼고 보낸다', () => {
    expect(contextOf([manual('010-1234-5678로 전화 온 환자 진단서'), manual('주차 어디야')])).toEqual(['주차 어디야'])
  })
})

describe('planRoute: AI 컴퓨터가 숫자 질문으로 돌려준 글 (AC-13904.3)', () => {
  it('AC-13904.3: 바꾼 질문을 지금 읽기 코드로 읽어 답하고 알아들은 말을 보인다', () => {
    const plan = planRoute('어제 내원 환자 몇 명', KNOWN)
    expect(numbersOf(plan)).toEqual(asked(['visits'], '2026-12-16'))
    expect(plan).toMatchObject({ heard: '어제 내원 환자 몇 명', frame: { kind: 'numbers' } })
  })

  it('AC-13904.3: 때가 없으면 지금 언제 되묻기, 읽지 못하면 무엇을 물었는지 되묻기다', () => {
    expect(planRoute('신환 몇명왔어', KNOWN)).toMatchObject({ go: 'here', read: { kind: 'say', why: 'when' }, frame: { kind: 'pending', why: 'when' } })
    expect(planRoute('바람이 분다', KNOWN)).toEqual({ go: 'here', read: { kind: 'say', text: ASK_WHAT, why: null }, heard: null, frame: null })
  })
})

describe('whenOff: AI 컴퓨터가 답하지 못할 때 (AC-13904.7)', () => {
  it('AC-13904.7: 코드가 이은 글은 그 글로 AC-13005.5를 보인다', () => {
    const plan = planTurn('소견서는?', [price('진단서', '진단서 얼마예요')], KNOWN)
    expect(whenOff('소견서는?', plan, [price('진단서', '진단서 얼마예요')])).toEqual({ text: '소견서 얼마' })
  })

  it('AC-13904.7: 잇지 못한 이어 묻기 모양만 이어 묻기를 알아듣지 못했다고 하고, 그 밖은 친 글로 AC-13005.5다', () => {
    const turns = [manual('연차 언제까지 신청해')]
    for (const said of ['소견서는?', '5번 받으면?', '그거 몇 시까지야']) expect(whenOff(said, planTurn(said, turns, KNOWN), turns), said).toEqual({ lost: true })
    for (const said of ['주차 어디야', '독감 주사 얼마']) expect(whenOff(said, planTurn(said, turns, KNOWN), turns), said).toEqual({ text: said })
    expect(whenOff('소견서는?', planTurn('소견서는?', [], KNOWN), [])).toEqual({ text: '소견서는?' })
  })
})

// ── 2차 (specs/mediai-chat-2 design.md 2-3절): AI가 숫자 질문이라 한 글을 화면의 읽기 코드가 읽을 만한가 ──
describe('REQ-16703 숫자로 읽을 만한 글인가 (readsAsNumbers)', () => {
  const TODAY = '2026-12-17'

  it('AC-16703.1: 숫자 이름 말도 때 말도 없고 읽기 코드도 읽지 못하는 글은 거짓이다(메뉴얼로 답할 글)', () => {
    for (const text of ['월급날 언제', '급여 언제 들어와', '급여 명세서 어디로 와', '통장 바꾸려면 언제까지 내', '쉬는 날이면 급여 언제 들어와']) expect(readsAsNumbers(text, TODAY), text).toBe(false)
  })

  it('AC-16703.2: 숫자 이름 말(신환 · 매출 · 몇 명)이 있으면 참이다', () => {
    for (const text of ['어제 신환', '지난달 매출 얼마야', '어제 몇 명 왔어', '직원 몇 명이야', '매출']) expect(readsAsNumbers(text, TODAY), text).toBe(true)
  })

  it('AC-16703.2: 병원 이름이 든 글은 병원 목록 없이도 숫자 이름 말 · 때 말로 참이다', () => {
    for (const text of ['다라 어제 신환', '다라 어제 어땠어', '지난달 어땠어']) expect(readsAsNumbers(text, TODAY), text).toBe(true)
  })

  it('AC-16703.2: 읽기 코드가 읽는 글(인사 · 상병 · 통계, 되묻는 글도)은 참이다', () => {
    for (const text of ['안녕', '도수치료 상병 뭐 있어야 해', '노쇼율 알려줘']) expect(readsAsNumbers(text, TODAY), text).toBe(true)
  })

  it('AC-16703.3: 같은 글로 여러 번 불러도 답이 같고 인자는 글과 오늘뿐이다', () => {
    for (const text of ['어제 몇 명 왔어', '직원 몇 명이야', '몇 명 왔어']) expect([1, 2, 3, 4].map(() => readsAsNumbers(text, TODAY)), text).toEqual([true, true, true, true])
    expect([1, 2, 3].map(() => readsAsNumbers('월급날 언제', TODAY))).toEqual([false, false, false])
    expect(readsAsNumbers.length).toBe(2)
  })
})
