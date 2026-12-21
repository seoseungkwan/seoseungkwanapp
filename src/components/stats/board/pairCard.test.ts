import { beforeAll, describe, expect, it } from 'vitest'
import { CARD_CTX, tabBoard, testClinic, TEST_TODAY } from '@/components/admin/compare/stats/testParts'
import type { BoardCtx, BoardItem, BoardPeriod, CardModel, Delta, Num, Viz } from '@/types/statsBoard'
import { pickRange } from '../periodPick'
import { collectAll, type BaseLack, type BoardBase, type BoardData, type BoardSources } from './collect'
import { collectRetention } from './collect/retention'
import { deltaText, numParts } from './format'
import { cardModel, MODELS } from './models'
import { pairCard, pairValue } from './pairCard'
import { BOARD_ITEMS, itemById } from './registry'

// 카드 짝짓기(spec stats-compare REQ-12608 · REQ-12609 · REQ-12610 · REQ-12611, design.md §8).
// 앞쪽은 손으로 만든 작은 모델로 규칙 하나씩, 뒤쪽은 지어낸 의원(의원 비교 시험 자료)의 11월에 10월을 붙여 89장을 모두 본다

type Ok = Extract<CardModel, { kind: 'ok' }>
type Of<K extends Viz['kind']> = Extract<Viz, { kind: K }>
const ok = (model: CardModel): Ok => {
  if (model.kind !== 'ok') throw new Error(`ok가 아님: ${JSON.stringify(model)}`)
  return model
}
const as = <K extends Viz['kind']>(viz: Viz | null, kind: K): Of<K> => {
  if (viz?.kind !== kind) throw new Error(`${kind}이 아님: ${JSON.stringify(viz)}`)
  return viz as Of<K>
}
const total = (values: readonly (number | null)[]) => values.reduce<number>((all, one) => all + (one ?? 0), 0)

// ── 손 자료 ──────────────────────────────────────────────────

const TABLE = { head: ['항목', '값'], rows: [['신환', 31]], lefts: [0] }
const card = (parts: Partial<Ok>): Ok => ({ kind: 'ok', num: null, phrase: null, delta: null, viz: null, alt: null, compare: null, table: TABLE, tags: [], ...parts })
const num = (value: number, unit: Num['unit'] = '명', digits: 0 | 1 = 0): Num => ({ value, unit, digits })
const SPARK: Viz = { kind: 'spark', values: [1, 2], partialLast: false }
const LINES: Viz = { kind: 'sentences', rows: [] }
const empty = (text: string, title = ''): CardModel => ({ kind: 'empty', note: { title, text } })
const item = (id: string, over: Partial<BoardItem> = {}): BoardItem => ({ ...itemById(id)!, ...over })

const period = (over: Partial<BoardPeriod> = {}): BoardPeriod => ({
  key: 'm2026-11',
  name: '11월',
  range: { from: '2026-11-01', to: '2026-11-30' },
  prev: { from: '2026-10-01', to: '2026-10-31' },
  prevName: '10월',
  yoy: null,
  partial: false,
  savedAt: null,
  today: TEST_TODAY,
  span: 'month',
  ...over,
})
/** 짝짓기가 읽는 칸만 있는 자료: 보는 쪽 기간 + 비교할 쪽(까닭 · 이름) */
function paired(over: Partial<BoardBase> = {}, view: Partial<BoardPeriod> = {}): BoardData {
  const was = { period: period({ name: '10월', range: { from: '2026-10-01', to: '2026-10-31' }, prev: null, prevName: '' }) } as BoardData
  return { period: period(view), base: { data: was, name: '10월', nowName: '11월', lack: null, ...over } } as BoardData
}
const pair = (id: string, now: CardModel, was: CardModel | null, data = paired()) => pairCard(item(id), now, was, data)
const rise: Delta = { abs: 5, pct: 19.2, unit: '명', rate: false, better: 'up' }

describe('AC-12608.1 두 쪽에 큰 숫자가 있으면 ▲▼', () => {
  const was = card({ num: num(26) })

  it('AC-12608.1: 지금 ▲▼가 있던 카드는 그 값 그대로다', () => {
    expect(ok(pair('c18', card({ num: num(31), delta: rise }), was)).delta).toBe(rise)
  })

  it('AC-12608.1: 없던 카드는 두 큰 숫자의 차이이고 비율은 버린다', () => {
    expect(ok(pair('c21', card({ num: num(31) }), was)).delta).toEqual(rise)
    // 그쪽이 0이면 비율이 없다
    expect(ok(pair('c21', card({ num: num(31) }), card({ num: num(0) }))).delta).toMatchObject({ abs: 31, pct: null })
  })

  it('AC-12608.1: 비율이면 앞%→이번%로 읽히고, 보이는 소수 첫째 자리끼리 뺀다', () => {
    const { delta } = ok(pair('c23', card({ num: num(73.07, '%', 1) }), card({ num: num(72.99, '%', 1) })))
    expect(delta).toEqual({ abs: 0.1, pct: null, unit: '%', rate: true, better: 'up', now: 73 })
    expect(deltaText(delta, 73.07)).toBe('▲ 72.9%→73.0%')
  })

  it('AC-12608.1: 낮을수록 좋은 카드는 방향이 반대다', () => {
    expect(ok(pairCard(item('c21', { lowerIsBetter: true }), card({ num: num(31) }), was, paired())).delta).toMatchObject({ better: 'down' })
  })

  it('AC-12608.1: 소수가 있는 만원 값은 원으로 뺀다(만원 글은 소수를 버려 0으로 보인다)', () => {
    const { delta } = ok(pair('c6', card({ num: num(14.2, '만원', 1) }), card({ num: num(13.7, '만원', 1) })))
    expect(delta).toEqual({ abs: 5000, pct: 3.6, unit: '원', rate: false, better: 'up' })
    expect(deltaText(delta)).toBe('▲ 5,000원 +3.6%')
  })

  it('AC-12608.1: 단위가 다르면 차이를 만들지 않는다', () => {
    expect(ok(pair('c21', card({ num: num(31) }), card({ num: num(26, '건') }))).delta).toBeNull()
  })

  it('AC-12608.1: 보는 쪽이 비었거나 흐리면 그대로 둔다', () => {
    const none = empty('이 기간 숫자가 없어요')
    expect(pair('c18', none, was)).toBe(none)
    const dim: CardModel = { kind: 'dim', why: 'rx' }
    expect(pair('c18', dim, was)).toBe(dim)
  })

  it('AC-12608.1: pairValue — 위 네 칸 · 접힌 줄도 같은 규칙이다(있는 변화는 그대로, 없으면 두 숫자의 차이)', () => {
    const value = { num: num(22, '건'), phrase: null, delta: null }
    expect(pairValue(value, { num: num(20, '건'), phrase: null, delta: null }, item('c82'))).toEqual({ ...value, delta: { abs: 2, pct: 10, unit: '건', rate: false, better: 'up' } })
    expect(pairValue(value, null, item('c82'))).toEqual(value)
    expect(pairValue(null, value, item('c82'))).toBeNull()
    const kept = { ...value, delta: rise }
    expect(pairValue(kept, { num: num(1, '건'), phrase: null, delta: null }, item('c82'))).toEqual(kept)
  })
})

describe('AC-12609.1 작은 카드 두 줄 막대', () => {
  it('AC-12609.1: 큰 숫자가 있고 꺾은선이거나 그림이 없으면 [비교할 쪽, 보는 쪽] 두 줄이고 다른 그림은 없다', () => {
    for (const viz of [SPARK, null]) {
      const made = ok(pair('c18', card({ num: num(31), viz, alt: SPARK }), card({ num: num(26), viz })))
      expect(made.viz).toEqual({ kind: 'pair', rows: [{ name: '10월', value: 26, text: '26명' }, { name: '11월', value: 31, text: '31명' }] })
      expect(made.alt).toBeNull()
    }
  })

  it('AC-12609.1: 값 글은 큰 숫자와 같은 꼴이다', () => {
    for (const [value, unit, digits] of [[1234, '건', 0], [54.28, '%', 1], [14.2, '만원', 1], [67116, '원', 0]] as const) {
      const made = ok(pair('c18', card({ num: num(value, unit, digits) }), card({ num: num(value, unit, digits) })))
      const big = numParts(num(value, unit, digits))
      expect(as(made.viz, 'pair').rows.map((row) => row.text)).toEqual([`${big.text}${big.unit}`, `${big.text}${big.unit}`])
    }
  })

  it('AC-12609.1: 비교 값이 없으면 null과 –다(0이 아니다)', () => {
    const made = ok(pair('c18', card({ num: num(31), viz: SPARK }), empty('없어요')))
    expect(as(made.viz, 'pair').rows[0]).toEqual({ name: '10월', value: null, text: '–' })
    expect(made.delta).toBeNull()
  })

  it('AC-12609.1: 작은 카드라도 도넛은 그대로, 중간 카드는 그림이 없어도 두 줄 막대를 만들지 않는다', () => {
    const donut: Viz = { kind: 'donut', parts: [{ name: '카드', value: 1 }] }
    expect(ok(pair('c10', card({ num: num(79.9, '%', 1), viz: donut, alt: SPARK }), card({ num: num(80, '%', 1), viz: donut })))).toMatchObject({ viz: donut, alt: SPARK })
    expect(ok(pair('c28', card({ num: num(88, '%', 1) }), card({ num: num(80, '%', 1) }))).viz).toBeNull()
  })

  it('AC-12609.1: 그쪽 자료가 없어도 지금 ▲▼가 있으면 그 변화로 되짚은 값을 위 줄에 쓰고 까닭을 붙이지 않는다', () => {
    const now = card({ num: num(31), delta: rise, viz: SPARK, compare: '10월 26명 → 11월 31명' })
    for (const lack of ['away', 'load', null] as const) {
      const made = ok(pair('c18', now, null, paired({ data: null, lack })))
      expect(as(made.viz, 'pair').rows).toEqual([{ name: '10월', value: 26, text: '26명' }, { name: '11월', value: 31, text: '31명' }])
      expect(made.delta).toBe(rise)
      expect(made.compare).toBeNull()
    }
    const rate = card({ num: num(81.3, '%', 1), delta: { abs: 6.6, pct: null, unit: '%', rate: true, better: 'up' } })
    const made = ok(pair('c23', rate, empty('없어요')))
    expect(as(made.viz, 'pair').rows[0]!.text).toBe('74.7%')
    expect(made.compare).toBeNull()
  })
})

describe('AC-12608.4 막대와 같은 말은 뺀다', () => {
  const compareOf = (compare: string) => ok(pair('c18', card({ num: num(31), compare }), card({ num: num(26) }))).compare

  it('AC-12608.4: 비교 이름으로 시작하는 조각만 빼고 나머지 말은 남긴다', () => {
    expect(compareOf('10월 26명 → 11월 31명')).toBeNull()
    expect(compareOf('진료시간 176시간 기준 · 10월 45,566원')).toBe('진료시간 176시간 기준')
    expect(compareOf('신환 31명 · 한 사람이 평균 2.1번 왔어요')).toBe('신환 31명 · 한 사람이 평균 2.1번 왔어요')
    expect(compareOf('10월 12명 → 11월 7명\n의사랑 초진으로 셌어요.')).toBe('의사랑 초진으로 셌어요.')
  })

  it('AC-12608.4: 두 줄 막대가 아닌 카드의 꼬리 글은 그대로다', () => {
    const donut: Viz = { kind: 'donut', parts: [] }
    expect(ok(pair('c10', card({ num: num(79.9, '%', 1), viz: donut, compare: '10월엔 카드 79.9%였어요' }), card({ num: num(79.9, '%', 1) }))).compare).toBe('10월엔 카드 79.9%였어요')
  })
})

describe('AC-12608.2 큰 숫자가 없는 카드의 꼬리 글', () => {
  const now = card({ phrase: '토요일 11시에 신환이 가장 많아요 (3명)', compare: '접수 시각 기준', viz: LINES })
  const was = card({ phrase: '토요일 11시에 신환이 가장 많아요 (4명)' })

  it('AC-12608.2: 지금 꼬리 글 아래에 비교 이름과 그쪽 글 한 줄을 더한다', () => {
    expect(ok(pair('c83', now, was)).compare).toBe('접수 시각 기준\n10월: 토요일 11시에 신환이 가장 많아요 (4명)')
    expect(ok(pair('c83', { ...now, compare: null }, was)).compare).toBe('10월: 토요일 11시에 신환이 가장 많아요 (4명)')
  })

  it('AC-12608.2: 큰 숫자가 있거나 그쪽 글이 없으면 더하지 않는다', () => {
    expect(ok(pair('c69', { ...now, num: num(4, '건') }, { ...was, num: num(4, '건') })).compare).toBe('접수 시각 기준')
    expect(ok(pair('c41', now, card({}))).compare).toBe('접수 시각 기준')
  })

  it('AC-12608.2: 스스로 비교를 말하는 카드에는 더하지 않는다', () => {
    for (const id of ['c7', 'c42', 'c43', 'c87', 'c92', 'c101', 'c102', 'cRX']) expect(ok(pair(id, now, was)).compare, id).toBe('접수 시각 기준')
    // 3 급여·비급여는 견준 때만 제 꼬리 글이 같은 말을 한다 → 그때는 더하지 않는다
    const said = card({ phrase: '매출의 49.0%가 비급여예요', compare: '10월엔 비급여 47.7%였어요' })
    const there = card({ phrase: '매출의 47.7%가 비급여예요' })
    expect(ok(pair('c3', said, there)).compare).toBe('10월엔 비급여 47.7%였어요')
    expect(ok(pair('c3', { ...said, compare: null }, there)).compare).toBe('10월: 매출의 47.7%가 비급여예요')
    // 53d는 글이 묶음 개수와 '보는 기간'뿐이라 그쪽 글로 쓰면 틀린 말이 된다
    expect(ok(pair('c53d', now, card({ phrase: '약·처방 1가지 · 보는 기간 총 투여량' }))).compare).toBe('접수 시각 기준')
  })

  it('AC-12608.2: 원장님 한 분 카드는 견줄 것이 없어 그대로다', () => {
    const one = card({ phrase: '원장님 한 분', compare: '원장님이 한 분이에요' })
    expect(pair('c56', one, one)).toBe(one)
    expect(pair('c56', one, null, paired({ data: null, lack: 'away' }))).toBe(one)
  })
})

describe('AC-12608.3 비교할 쪽 값이 없는 까닭', () => {
  const now = card({ num: num(31), viz: SPARK, compare: '신환만' })
  const why = (lack: BaseLack | null, over: Partial<BoardBase> = {}, was: CardModel | null = null) => ok(pair('c18', now, was, paired({ lack, ...over }))).compare

  it('AC-12608.3: 까닭마다 화면 글자 표의 글이고 조사가 이름에 맞는다', () => {
    expect(why('load')).toBe('신환만\n10월은 불러오면 비교해요')
    expect(why('away')).toBe('신환만\n10월은 비트 컴퓨터에서만 비교할 수 있어요')
    expect(why('merge')).toBe('신환만\n10월은 엑셀을 더 합치면 비교해요')
    expect(why('far', { name: '11/30 주' })).toBe('신환만\n11/30 주는 날마다 저장된 숫자만 비교해요')
    expect(why('load', { name: '12/4 (금)' })).toBe('신환만\n12/4 (금)은 불러오면 비교해요')
    expect(why('closed')).toBe('신환만\n쉰 날이라 비교할 숫자가 없어요')
  })

  it('AC-12608.3: 읽는 중이면 아무 말도 붙이지 않는다', () => {
    expect(why('reading')).toBe('신환만')
  })

  it('AC-12608.3: 자료는 있는데 그 카드만 비었으면 그 카드가 빈 까닭을 쓴다', () => {
    expect(why(null, {}, empty('이 기간에 신환이 없어요'))).toBe('신환만\n10월: 이 기간에 신환이 없어요')
    expect(why(null, {}, empty('', '도우미를 업데이트하면 보여요'))).toBe('신환만\n10월: 도우미를 업데이트하면 보여요')
    expect(why(null, {}, empty(''))).toBe('신환만')
  })

  it('AC-12608.3: 까닭이 있어도 그 카드의 그쪽 값이 있으면 보통처럼 짝짓고 까닭을 붙이지 않는다', () => {
    const made = ok(pair('c18', now, card({ num: num(26) }), paired({ lack: 'away' })))
    expect(as(made.viz, 'pair').rows[0]).toEqual({ name: '10월', value: 26, text: '26명' })
    expect(made.delta).toMatchObject({ abs: 5 })
    expect(made.compare).toBe('신환만')
    expect(ok(pair('c83', card({ phrase: '가' }), card({ phrase: '나' }), paired({ lack: 'far' }))).compare).toBe('10월: 나')
  })

  it('AC-12608.3: 지금 글이 이미 그쪽 값을 말하면 까닭을 붙이지 않는다(저장본 합계의 비교 칸)', () => {
    const sales = card({ phrase: '하루 평균 30만 원', compare: '10월 765만 원', viz: LINES })
    expect(ok(pair('c83', sales, null, paired({ data: null, lack: 'away' }))).compare).toBe('10월 765만 원')
    // 이름이 다른 날짜의 끝에 걸린 것은 말한 것이 아니다(12/6 속의 2/6)
    const day = card({ phrase: '12/6 (일)만 셌어요', viz: LINES })
    expect(ok(pair('c83', day, null, paired({ data: null, lack: 'away', name: '2/6 (일)' }))).compare).toBe('2/6 (일)은 비트 컴퓨터에서만 비교할 수 있어요')
  })

  it('AC-12608.3: 스스로 비교하는 표 카드는 비교 칸이 모두 비었을 때만 까닭을 붙인다', () => {
    const trend = (cell: string | null) => card({ table: { head: ['치료 묶음', '10월보다'], rows: [['주사', cell]], lefts: [0] }, viz: LINES })
    const away = paired({ data: null, lack: 'away' })
    for (const id of ['c42', 'c43', 'cRX']) {
      expect(ok(pair(id, trend('▲ 24.3%'), null, away)).compare, id).toBeNull()
      expect(ok(pair(id, trend(null), null, away)).compare, id).toBe('10월은 비트 컴퓨터에서만 비교할 수 있어요')
    }
    const stay = (sub: string) => card({ viz: { kind: 'custom', key: 'c102', data: { sub }, fallback: TABLE }, compare: '62건을 셌어요' })
    expect(ok(pair('c102', stay('전체는 10월보다 3분 줄었어요'), null, away)).compare).toBe('62건을 셌어요')
    expect(ok(pair('c102', stay('가운데값이에요'), null, away)).compare).toBe('62건을 셌어요\n10월은 비트 컴퓨터에서만 비교할 수 있어요')
    // 다른 병원과 견주거나 저장 여부를 말하는 카드는 비교할 기간이 없다
    for (const id of ['c92', 'c101']) expect(ok(pair(id, card({ phrase: '가' }), null, away)).compare, id).toBeNull()
  })

  it('AC-12608.3: 쉰 날은 값이 0으로 나와도 견주지 않는다 — 위 줄 –, ▲▼ 없음, 그 이름이 든 말도 뺀다', () => {
    const zero: Delta = { abs: 31, pct: null, unit: '명', rate: false, better: 'up' }
    const shut = paired({ lack: 'closed', name: '12/6 (일)' })
    const made = ok(pair('c18', card({ num: num(31), delta: zero, viz: SPARK, compare: '12/6 (일) 0명 → 12/11 (금) 31명' }), card({ num: num(0) }), shut))
    expect(as(made.viz, 'pair').rows[0]).toEqual({ name: '12/6 (일)', value: null, text: '–' })
    expect(made.delta).toBeNull()
    expect(made.compare).toBe('쉰 날이라 비교할 숫자가 없어요')
    // 네 칸 그림의 ▲▼도, 글 가운데에 든 그쪽 0도 없다
    const cells: Viz = { kind: 'stat4', cells: [{ label: '하루 평균', num: num(31), delta: zero }] }
    const four = ok(pair('c1', card({ num: num(31), delta: zero, viz: cells, compare: '하루 평균 내원 12/6 (일) 0건 → 12/11 (금) 31건' }), card({ num: num(0), viz: cells }), shut))
    expect(as(four.viz, 'stat4').cells[0]!.delta).toBeNull()
    expect(four.compare).toBe('쉰 날이라 비교할 숫자가 없어요')
    expect(as(ok(pair('c1', card({ num: num(31), viz: LINES, alt: cells }), null, shut)).alt, 'stat4').cells[0]!.delta).toBeNull()
    expect(ok(pair('c83', card({ phrase: '가', viz: LINES }), card({ phrase: '나' }), shut)).compare).toBe('쉰 날이라 비교할 숫자가 없어요')
    // 달라진 것만 말하는 카드는 할 말이 없다
    expect(pair('c87', card({ phrase: '가장 크게 달라진 것: 내원 늘어남', viz: LINES }), null, shut)).toEqual(empty('쉰 날이라 비교할 숫자가 없어요'))
  })
})

describe('AC-12609.4 c19 꼬리 글', () => {
  const visits = (fresh: number, f90: number, back: number, day = '11/2'): Ok =>
    card({
      num: num(fresh + f90 + back, '건'),
      phrase: `내원 ${fresh + f90 + back}건 가운데 신환 ${fresh}건 · 90일초진 ${f90}건 · 재진 ${back}건`,
      compare: `신환 ${fresh}건 · 90일초진 ${f90}건 · 재진 ${back}건`,
      viz: { kind: 'stack', labels: [day], series: [{ name: '신환', values: [fresh] }, { name: '90일초진', values: [f90] }, { name: '재진', values: [back] }] },
    })

  it('AC-12609.4: 비교할 쪽 · 보는 쪽 차례로 쪽마다 세 숫자 한 줄이다', () => {
    const made = ok(pair('c19', visits(31, 7, 74), visits(26, 12, 69, '10/9')))
    expect(made.compare).toBe('10월: 신환 26건 · 90일초진 12건 · 재진 69건\n11월: 신환 31건 · 90일초진 7건 · 재진 74건')
    expect(as(made.viz, 'stack').prev).toEqual({ name: '10월', values: [null, 107, null, null, null] })
  })

  it('AC-12609.4: 90일초진을 모르는 쪽은 그 카드의 한 줄 글을 쓴다(없는 숫자를 만들지 않는다)', () => {
    const unknown: Ok = { ...visits(26, 0, 81, '10/9'), compare: null, phrase: '내원 107건 가운데 신환 26건 · 재진 81건 (90일초진은 재진에 넣음)' }
    expect(ok(pair('c19', visits(31, 7, 74), unknown)).compare).toBe('10월: 내원 107건 가운데 신환 26건 · 재진 81건 (90일초진은 재진에 넣음)\n11월: 신환 31건 · 90일초진 7건 · 재진 74건')
  })

  it('AC-12609.4: 비교할 쪽이 없으면 보는 쪽 한 줄과 까닭이다', () => {
    expect(ok(pair('c19', visits(31, 7, 74), null, paired({ data: null, lack: 'load' }))).compare).toBe('11월: 신환 31건 · 90일초진 7건 · 재진 74건\n10월은 불러오면 비교해요')
  })

  it('AC-12609.4: 하루면 두 줄 막대의 위 줄이 그쪽 큰 숫자다(자료 없이 ▲▼만 있으면 되짚은 값)', () => {
    const friday = { from: '2026-12-04', to: '2026-12-04' }
    const data = paired({ name: '12/4 (금)', nowName: '12/11 (금)', data: { period: period({ range: friday }) } as BoardData }, { span: 'day', range: { from: '2026-12-11', to: '2026-12-11' }, prev: friday })
    const now = { ...visits(5, 3, 42, '12/11'), delta: { abs: 10, pct: 25, unit: '건', rate: false, better: 'up' } as Delta }
    const both = ok(pair('c19', now, visits(4, 2, 34, '12/4'), data))
    const back = ok(pair('c19', now, null, { ...data, base: { ...data.base!, data: null, lack: 'away' } }))
    for (const made of [both, back]) {
      expect(as(made.viz, 'pair')).toMatchObject({ wide: true, rows: [{ name: '12/4 (금)', value: 40, text: '40건' }, { name: '12/11 (금)', value: 50, text: '50건', parts: [5, 3, 42] }] })
    }
    expect(back.compare).toBe('12/11 (금): 신환 5건 · 90일초진 3건 · 재진 42건')
  })
})

describe('AC-12610.1 하루 · 한 주에 셀 수 없는 카드', () => {
  it('AC-12610.1: c17 · c37은 까닭 글만 있다(비교할 쪽 자료가 없어도)', () => {
    const made = card({ phrase: '가' })
    for (const span of ['day', 'week'] as const) {
      for (const data of [paired({}, { span }), { period: period({ span }) } as BoardData]) {
        expect(pair('c17', made, made, data)).toEqual(empty('급여는 달마다 적어서 한 달로 볼 때만 보여요'))
        expect(pair('c37', made, made, data)).toEqual(empty('첫 내원 달마다 세는 카드라 한 달로 볼 때만 보여요'))
      }
    }
    expect(ok(pair('c17', made, card({ phrase: '나' }))).compare).toBe('10월: 나')
    expect(pair('c17', made, null, { period: period({ span: undefined }) } as BoardData)).toBe(made)
  })
})

// ── 89장 모두(지어낸 의원, 11월 · 10월) ─────────────────────────

/** NaN · Infinity · undefined를 어디서든 찾는다 */
function bad(value: unknown, path = '$'): string[] {
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [path]
  if (typeof value === 'string') return /NaN|undefined|Infinity/.test(value) ? [path] : []
  if (Array.isArray(value)) return value.flatMap((one, i) => bad(one, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, one]) => (one === undefined ? [] : bad(one, `${path}.${key}`)))
  return []
}

/** 큰 숫자가 있는 작은 카드인데 두 줄 막대가 아닌 카드와 까닭(여기에 없는 카드가 생기면 시험이 실패한다) */
const NOT_PAIR: Readonly<Record<string, string>> = {
  c1: '하루 평균 · 진료한 날 네 칸 그림이 있다',
  c10: '카드 · 계좌이체 · 현금 도넛이 있다',
  c97: '예약 · 예약 없이 옴 도넛이 있다',
  c24: '원장님마다 가로 막대가 있다(줄마다 회색 짝)',
  c58: '원장님마다 가로 막대가 있다(줄마다 회색 짝)',
  c23: '신환 · 90일초진 예약률 두 줄 그림이 있다(stats-restore AC-17706.1)',
}

describe('지어낸 의원의 11월에 10월을 붙이면', () => {
  let src: BoardSources
  let now: BoardData
  let was: BoardData
  let joined: BoardData
  beforeAll(() => {
    const clinic = testClinic('many')
    const made = tabBoard(clinic, { kind: 'month', month: '2026-11' })
    src = made.src
    now = made.data
    // 화면처럼 단위를 실은 기간으로 모은다(31은 단위가 있으면 이 기간 합계로 센다)
    const spanned = ({ src: from, data }: { src: BoardSources; data: BoardData }): BoardData => {
      const view: BoardPeriod = { ...data.period, span: 'month' }
      return { ...data, period: view, slices: { ...data.slices, retention: collectRetention({ ...from, period: view }) } }
    }
    was = spanned(tabBoard(clinic, { kind: 'month', month: '2026-10' }))
    joined = { ...spanned(made), base: { data: was, name: '10월', nowName: '11월', lack: null } }
  }, 60_000)
  const filters = (): BoardCtx[] => [
    CARD_CTX,
    { ...CARD_CTX, rx: { kind: 'group', key: now.clinic.groups[0]!.key } },
    { ...CARD_CTX, doc: now.clinic.doctors[0]!.code },
    { ...CARD_CTX, skip: [now.clinic.doctors[0]!.name] },
  ]
  const model = (id: string, data: BoardData, ctx = CARD_CTX) => ok(cardModel(itemById(id)!, data, ctx))

  it('AC-12611.3: 의원 비교가 모으는 자료에도 비교할 쪽 · 단위가 없어 89장 모두 모델 그대로다', () => {
    const { data } = tabBoard(testClinic('many'), { kind: 'month', month: '2026-11' }, { same: true })
    expect([data.base, data.period.span, data.period.vs]).toEqual([undefined, undefined, undefined])
    for (const one of BOARD_ITEMS) expect(cardModel(one, data, CARD_CTX), one.id).toEqual(MODELS[one.id]!(data, CARD_CTX))
  }, 60_000)

  it('AC-12611.1 AC-12611.2: base가 없으면 어느 거르기든 89장 모두 모델 그대로이고, 모으기는 base를 만들지 않는다', () => {
    expect(BOARD_ITEMS).toHaveLength(89)
    expect(collectAll(src)).not.toHaveProperty('base')
    for (const ctx of filters()) {
      for (const one of BOARD_ITEMS) {
        const made = cardModel(one, now, ctx)
        if (made.kind !== 'dim') expect(made, one.id).toEqual(MODELS[one.id]!(now, ctx))
        expect(JSON.stringify(made), one.id).not.toMatch(/"kind":"pair"|"prev":|"pairNames":/)
      }
    }
  }, 60_000)

  it('AC-12608.7: 노란 꼬리표 카드는 비교할 쪽을 붙여도 그대로다', () => {
    const fixed = BOARD_ITEMS.filter((one) => one.period !== 'view')
    expect(fixed.length).toBeGreaterThan(15)
    for (const ctx of filters()) for (const one of fixed) expect(cardModel(one, joined, ctx), one.id).toEqual(cardModel(one, now, ctx))
  }, 60_000)

  it('AC-12608.1 AC-12609.1: 89장 모두 던지지 않고 NaN · undefined가 없으며, 큰 숫자가 있는 작은 카드는 모두 두 줄 막대와 ▲▼가 있다', () => {
    const notPair = new Set<string>()
    for (const ctx of filters()) {
      for (const one of BOARD_ITEMS) {
        const made = cardModel(one, joined, ctx)
        expect(bad(made), one.id).toEqual([])
        if (one.period !== 'view' || made.kind !== 'ok' || made.num === null) continue
        const there = cardModel(one, was, ctx)
        if (there.kind !== 'ok' || there.num === null) continue
        expect(made.delta, `${one.id} ▲▼`).not.toBeNull()
        if (one.size !== 'S') continue
        if (made.viz?.kind === 'pair') {
          expect(made.alt, one.id).toBeNull()
          expect(made.viz.rows.map((row) => row.name), one.id).toEqual(['10월', '11월'])
          expect(made.viz.rows.map((row) => row.value), one.id).toEqual([there.num.value, made.num.value])
        } else notPair.add(one.id)
      }
    }
    expect([...notPair].sort()).toEqual(Object.keys(NOT_PAIR).sort())
  }, 60_000)

  // 독립 검토: 매출이 일부 날만 저장된 기간의 합은 작게 나온다 → 모델은 견주지 않는데 짝짓기가 ▲▼를 만들면 거짓으로 크게 오른다
  it('AC-12608.3: 두 쪽 매출이 하루도 빠짐없이 저장되지 않았으면 매출 카드는 ▲▼ · 비교 값 없이 까닭만 있다', () => {
    const days = { ...joined.slices.revenue.days!, main: null }
    const gap: BoardData = { ...joined, slices: { ...joined.slices, revenue: { ...joined.slices.revenue, days } } }
    for (const id of ['c1', 'c5', 'c15', 'c11']) {
      const made = model(id, gap)
      expect(made.delta, id).toBeNull()
      if (id === 'c1') expect(as(made.viz, 'stat4').cells.map((cell) => cell.delta)).toEqual([null, null])
      else expect(as(made.viz, 'pair').rows.map((row) => [row.name, row.value]), id).toEqual([['10월', null], ['11월', made.num!.value]])
      expect(made.compare!.split('\n').filter((line) => line.includes('비교할 자료가 없어요')), id).toHaveLength(1)
    }
    for (const id of ['c3', 'c4', 'c8', 'c10']) {
      const made = model(id, gap)
      expect(made.delta, id).toBeNull()
      expect(made.compare, id).toContain('비교할 자료가 없어요')
      expect(JSON.stringify(made), id).not.toMatch(/10월|"prev":/)
    }
    // 원장님으로 거르면 비트 합계로 세므로 그대로 견준다. 내원 · 신환도 그대로다
    const doc = { ...CARD_CTX, doc: now.clinic.doctors[0]!.code }
    expect(cardModel(itemById('c1')!, gap, doc)).toEqual(cardModel(itemById('c1')!, joined, doc))
    expect(model('c18', gap)).toEqual(model('c18', joined))
  })

  it('AC-12608.3: 급여 · 비급여를 나누지 못한 날이 있으면 c3는 견주지 않는다', () => {
    const { days } = joined.slices.revenue
    const main = { ...days!.main!, before: { ...days!.main!.before, noSplit: 2 } }
    const made = model('c3', { ...joined, slices: { ...joined.slices, revenue: { ...joined.slices.revenue, days: { ...days!, main } } } })
    expect(made.delta).toBeNull()
    expect(made.compare).toBe('비교할 자료가 없어요')
  })

  it('AC-12608.6: 처방 · 원장님 거르기를 켜면 그쪽도 같은 거르기로 센 값이다', () => {
    for (const ctx of filters().slice(1, 3)) {
      const there = model('c18', was, ctx).num!.value
      expect(as(model('c18', joined, ctx).viz, 'pair').rows[0]!.value).toBe(there)
      expect(there).not.toBe(model('c18', was).num!.value)
    }
  })

  it('AC-12610.2: 31은 그 달 신환으로 센 줄이다(저장본 줄이면 어느 달을 봐도 같다). 아직 30일이 안 지난 달은 비었다고 말한다', () => {
    expect(model('c31', was).table).not.toEqual(model('c31', now).table)
    expect(cardModel(itemById('c31')!, joined, CARD_CTX)).toEqual(empty('치료를 마친 신환(마지막으로 받은 뒤 30일 지남)이 없어요'))
  })

  it('AC-12608.2: 원장님이 한 분인 의원의 원장님 카드는 비교할 쪽을 붙여도 그대로다', () => {
    const single = tabBoard(testClinic('single'), { kind: 'month', month: '2026-11' }).data
    const data: BoardData = { ...single, period: { ...single.period, span: 'month' }, base: { data: null, name: '10월', nowName: '11월', lack: 'away' } }
    const ones = BOARD_ITEMS.filter((one) => one.period === 'view' && JSON.stringify(cardModel(one, single, CARD_CTX)).includes('원장님이 한 분이라'))
    expect(ones.length).toBeGreaterThan(5)
    for (const one of ones) expect(cardModel(one, data, CARD_CTX), one.id).toEqual(cardModel(one, single, CARD_CTX))
  }, 60_000)

  it('AC-12609.2: 이름이 같은 막대 · 가로 막대 카드는 모두 회색 짝이 있고 그쪽 값의 합이 그쪽 카드와 같다', () => {
    const inner = (viz: Viz | null): (Of<'bars'> | Of<'hbars'>)[] => {
      if (viz === null) return []
      if (viz.kind === 'tabs') return viz.tabs.flatMap((tab) => inner(tab.viz))
      return viz.kind === 'bars' || viz.kind === 'hbars' ? [viz] : []
    }
    const tenth = (values: readonly (number | null)[]) => Math.round(total(values) * 10)
    const done: string[] = []
    for (const one of BOARD_ITEMS.filter((it) => it.period === 'view' && it.id !== 'c2')) {
      const made = cardModel(one, joined, CARD_CTX)
      const there = cardModel(one, was, CARD_CTX)
      if (made.kind !== 'ok' || there.kind !== 'ok' || made.viz?.kind !== there.viz?.kind) continue
      const charts = inner(made.viz)
      const others = inner(there.viz)
      if (charts.length === 0 || charts.length !== others.length) continue
      done.push(one.id)
      charts.forEach((viz, i) => {
        const other = others[i]!
        if (viz.kind === 'bars' && other.kind === 'bars') expect(tenth(viz.prev!.values), one.id).toBe(tenth(other.values))
        else if (viz.kind === 'hbars' && other.kind === 'hbars') {
          expect(viz.pairNames, one.id).toEqual(['10월', '11월'])
          expect(tenth(viz.rows.map((row) => row.prev?.value ?? null)), one.id).toBe(tenth(other.rows.map((row) => row.value)))
        } else throw new Error(one.id)
      })
    }
    // 53c는 나눠 보기 부품(custom, stats-restore AC-17708.4)이 되어 이 막대 목록에 없다
    expect(done).toEqual(expect.arrayContaining(['c4', 'c8', 'c14', 'c24', 'c25', 'c28', 'c29', 'c39', 'c40', 'c44', 'c45', 'c47', 'c56', 'c59', 'c69', 'c74', 'c75', 'c76', 'c96']))
  })

  it('AC-12609.3: c2 · c19 한 달은 7일씩이고 c19 칸의 합은 큰 숫자, c2 칸의 합은 날 막대의 합과 같다', () => {
    const bars = (data: BoardData, ctx: BoardCtx) => as(model('c2', data, ctx).viz, 'bars')
    for (const ctx of filters()) {
      const visits = model('c19', joined, ctx)
      const stack = as(visits.viz, 'stack')
      expect(stack.labels).toEqual(['1–7일', '8–14일', '15–21일', '22–28일', '29–31일'])
      expect(total(stack.series.map((one) => total(one.values)))).toBe(visits.num!.value)
      expect(total(stack.prev!.values)).toBe(model('c19', was, ctx).num!.value)
      const sales = bars(joined, ctx)
      expect(sales.labels).toEqual(stack.labels)
      expect(total(sales.values)).toBe(total(bars(now, ctx).values))
      expect(total(sales.prev!.values)).toBe(total(bars(was, ctx).values))
    }
  })

  it('AC-12609.3: 날 숫자로 센 한 주 — c2 · c19가 요일마다이고 쉰 일요일이 없다', () => {
    const weekOf = (range: { from: string; to: string }, name: string): BoardData => {
      const picked = pickRange(TEST_TODAY, { kind: 'custom', unit: 'day', ...range }, false)
      const view: BoardPeriod = { ...now.period, key: 'custom', name, range, prev: null, prevName: '', yoy: null, span: 'week' }
      return collectAll({ ...src, period: view, totals: null, revenue: { ...src.revenue!, range: picked } })
    }
    const here = weekOf({ from: '2026-11-16', to: '2026-11-22' }, '11/16 주')
    const there = weekOf({ from: '2026-11-09', to: '2026-11-15' }, '11/9 주')
    const data: BoardData = { ...here, period: { ...here.period, prev: there.period.range, prevName: '11/9 주' }, base: { data: there, name: '11/9 주', nowName: '11/16 주', lack: null } }
    const visits = as(model('c19', data).viz, 'stack')
    expect(visits.labels).toEqual(['월', '화', '수', '목', '금', '토'])
    expect(total(visits.prev!.values)).toBe(model('c19', there).num!.value)
    const sales = as(model('c2', data).viz, 'bars')
    expect(sales.labels).toEqual(['월', '화', '수', '목', '금', '토'])
    expect(sales.values.every((value) => value !== null)).toBe(true)
    expect(sales.prev!.name).toBe('11/9 주')
  })

  it('AC-12608.3: 합계가 없는 10월(다른 컴퓨터)도 날마다 저장된 숫자로 되는 카드는 까닭 없이 짝짓고, 나머지는 까닭을 말한다', () => {
    const daysOnly: BoardData = { ...was, slices: collectAll({ ...src, period: was.period, totals: null, bit: null, split: null, lines: null, wide: null, months: {} }).slices }
    const data: BoardData = { ...joined, base: { data: daysOnly, name: '10월', nowName: '11월', lack: 'away' } }
    const fresh = model('c18', data)
    expect(as(fresh.viz, 'pair').rows[0]!.value).toBe(model('c18', was).num!.value)
    expect(fresh.compare).toBeNull()
    // 6은 M 카드(stats-restore AC-17709.4)라 두 줄 막대 대신 제 그림(달마다 · 받은 치료별 탭) 그대로이고, 0으로 견주지 않고 꼬리 글에 까닭이 있다
    const perNew = model('c6', data)
    expect(perNew.viz?.kind).toBe('tabs')
    expect(perNew.delta).toBeNull()
    expect(perNew.compare).toMatch(/\n10월은 비트 컴퓨터에서만 비교할 수 있어요$/)
    for (const one of BOARD_ITEMS) expect(bad(cardModel(one, data, CARD_CTX)), one.id).toEqual([])
  })
})

describe('AC-17704.4 한 해 보기는 날 칸으로 묶지 않는다(stats-restore)', () => {
  it('AC-17704.4: 한 해면 막대 · 쌓은 막대 카드의 칸 이름 · 수는 제 그림 그대로이고', () => {
    const clinic = testClinic('many')
    const spanned = ({ src: from, data }: { src: BoardSources; data: BoardData }, span: BoardPeriod['span']): BoardData => {
      const view: BoardPeriod = { ...data.period, span }
      return { ...data, period: view, slices: { ...data.slices, retention: collectRetention({ ...from, period: view }) } }
    }
    const made = tabBoard(clinic, { kind: 'month', month: '2026-11' })
    const before = tabBoard(clinic, { kind: 'month', month: '2026-10' })
    const joined = (span: BoardPeriod['span']): BoardData => ({ ...spanned(made, span), base: { data: spanned(before, span), name: '10월', nowName: '11월', lack: null } })
    const year = joined('year')
    for (const one of BOARD_ITEMS) {
      const now = cardModel(one, year, CARD_CTX)
      if (now.kind !== 'ok' || (now.viz?.kind !== 'bars' && now.viz?.kind !== 'stack')) continue
      const was = cardModel(one, year.base!.data!, CARD_CTX)
      // 이름이 같은 칸끼리 회색 짝은 붙어도 되지만(AC-12609.2) 칸 이름 · 수는 제 그림 그대로다
      const labelsOf = (viz: Viz | null) => (viz !== null && (viz.kind === 'bars' || viz.kind === 'stack') ? viz.labels : null)
      expect(labelsOf((pairCard(one, now, was, year) as Ok).viz), one.id).toEqual(labelsOf(now.viz))
    }
  }, 120_000)
})
