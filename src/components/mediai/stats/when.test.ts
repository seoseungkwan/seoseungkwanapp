import { describe, expect, it } from 'vitest'
import { CARD_SPECS } from '@/components/admin/compare/stats/cells'
import { comparePeriod, type AnySpan } from '@/components/admin/compare/stats/period'
import { cardOf, compareTab, exceptionsOf, faceOf, tabBoard, TEST_TODAY, testClinic, type FakeClinic } from '@/components/admin/compare/stats/testParts'
import { cardModel } from '@/components/stats/board/models'
import { BOARD_ITEMS, itemById } from '@/components/stats/board/registry'
import { addDays, addMonths, diffDays, monthOf, monthRange } from '@/lib/analytics/dates'
import { findDays } from '@/lib/mediai/numbers/days'
import type { DateRange } from '@/types/dates'
import type { BoardCtx, BoardTabId, CardModel } from '@/types/statsBoard'
import type { StatsAsk } from './types'
import { topic, whenOf, YOY } from './when'

// 날짜 → 통계 기간(spec mediai-stats REQ-13502, design.md 4절). 오늘은 2026-12-12 토요일, 한 주는 월요일부터, 세는 끝 날은 어제(12-11)다.
// 뒤쪽 시험은 지어낸 의원으로 카드를 만들어 통계 탭 길(tabBoard)과 견준다

const TODAY = TEST_TODAY
/** 지어낸 의원을 만드는 시험의 시간(처음 만들 때 몇 초 걸린다) */
const LONG = 300_000
const month = (value: string): AnySpan => ({ kind: 'month', month: value })
const range = (from: string, to: string): AnySpan => ({ kind: 'range', from, to })
const specOf = (id: string) => CARD_SPECS.find((one) => one.id === id)!
type More = Partial<Pick<StatsAsk, 'cmp' | 'than'>>
/** 질문에서 날짜를 읽어 그 통계의 기간을 정한다. 빈 글 = 날짜가 없음 */
function ask(id: string, question: string, more: More = {}, today = TODAY) {
  const { days, recent } = findDays(question, today)
  if (typeof days === 'string') throw new Error(`날짜를 못 읽음: ${question} ${days}`)
  return whenOf({ days, recent, cmp: 'prev', than: null, ...more }, itemById(id)!, specOf(id), today)
}
const askDays = (id: string, days: DateRange, today = TODAY) => whenOf({ days, recent: null, cmp: 'prev', than: null }, itemById(id)!, specOf(id), today)
const when = (span: AnySpan, months: string[] = [], note: 'none' | 'lastMonth' = 'none') => ({ span, note, months })

const say = (text: string) => ({ kind: 'say', text })
const TODAY_ONLY = say('이 통계는 어제까지 세요. 어제나 그 앞 날짜로 다시 물어봐 주세요.')
const ONE_SPAN = say('한 번에 하루나 한 기간만 물어봐 주세요.')
const monthly = (name: string, n = 12) => say(`${name} 달마다 세요. 최근 ${n}달 가운데 한 달로 다시 물어봐 주세요.`)
const only = (name: string, period: string) => say(`${name} ${period} 세요. 날짜를 빼고 다시 물어봐 주세요.`)
const noYoy = (name: string) => say(`${name} 작년과 견줄 수 없어요. 그 말을 빼고 다시 물어봐 주세요.`)
const noRange = (name: string) => say(`${name} 하루나 한 주처럼 고른 날짜로는 셀 수 없어요. 이번 달 · 지난달 · 최근 7일 · 30일 · 90일 · 12달 · 올해나 지난 11달 가운데 한 달로 다시 물어봐 주세요.`)

describe('AC-13502.1 날짜 말 → 통계 기간', () => {
  it.each<[string, AnySpan]>([
    ['이번 달 신환', month('2026-12')],
    ['지난달 신환', month('2026-11')],
    ['10월 신환', month('2026-10')],
    ['올해 1월 신환', month('2026-01')],
    ['최근 7일 신환', { kind: 'q7d' }],
    ['최근 일주일 신환', { kind: 'q7d' }],
    ['최근 30일 신환', { kind: 'q30d' }],
    ['최근 한 달 신환', { kind: 'q30d' }],
    ['최근 90일 신환', { kind: 'q90d' }],
    ['최근 세 달 신환', { kind: 'q90d' }],
    ['최근 12달 신환', { kind: 'q12m' }],
    ['최근 1년 신환', { kind: 'q12m' }],
    ['올해 신환', { kind: 'ytd' }],
  ])('AC-13502.1: 통계 탭의 그 기간이다 — %s', (question, span) => {
    expect(ask('c18', question)).toEqual(when(span))
  })

  it.each<[string, AnySpan]>([
    ['어제 신환', range('2026-12-11', '2026-12-11')],
    ['12월 3일 신환', range('2026-12-03', '2026-12-03')],
    ['지난주 신환', range('2026-11-30', '2026-12-06')],
    ['이번 주 신환', range('2026-12-07', '2026-12-11')], // 끝은 어제까지
    ['최근 5일 신환', range('2026-12-07', '2026-12-11')],
    ['최근 두 달 신환', range('2026-10-12', '2026-12-11')],
    ['12월 3일부터 8일까지 신환', range('2026-12-03', '2026-12-08')],
    ['10월부터 지금까지 신환', range('2026-10-01', '2026-12-11')],
    ['작년 12월 신환', range('2025-12-01', '2025-12-31')], // 이번 달 −11보다 앞 달
    ['작년 신환', range('2025-01-01', '2025-12-31')],
    ['1월 1일부터 어제까지 신환', range('2026-01-01', '2026-12-11')], // 통계 탭의 올해는 지난달 말일까지라 똑같지 않다
  ])('AC-13502.1: 그 밖은 적은 날짜 그대로다 — %s', (question, span) => {
    expect(ask('c18', question)).toEqual(when(span))
  })

  it('AC-13502.1: 직접 적은 기간은 첫날 · 끝 날이 통계 탭 기간과 똑같을 때만 그 기간이다', () => {
    const october = '2026-10-14' // 12월에는 최근 12달과 올해가 같은 날들이라 10월에 본다
    for (const kind of ['q7d', 'q30d', 'q90d', 'q12m', 'ytd'] as const) {
      const { from, to } = comparePeriod({ kind }, october).range
      expect(askDays('c18', { from, to }, october), kind).toEqual(when({ kind }))
      expect(askDays('c18', { from, to: addDays(to, -1) }, october), kind).toEqual(when(range(from, addDays(to, -1))))
    }
    expect(ask('c18', '11월 1일부터 11월 30일까지')).toEqual(when(month('2026-11')))
    expect(ask('c18', '12월 1일부터 어제까지')).toEqual(when(month('2026-12')))
  })

  it('AC-13502.1: 1월의 올해는 이번 달이다(올해 누적 저장본이 없다). 어제 하루는 이번 달과 날이 같아도 하루다', () => {
    expect(ask('c18', '올해 신환', {}, '2027-01-15')).toEqual(when(month('2027-01')))
    expect(ask('c18', '어제 신환', {}, '2026-12-02')).toEqual(when(range('2026-12-01', '2026-12-01')))
  })
})

describe('AC-13502.2 날짜를 적지 않음', () => {
  it('AC-13502.2: 지난달이고 그렇게 했다고 알린다', () => {
    expect(ask('c18', '신환')).toEqual(when(month('2026-11'), [], 'lastMonth'))
    expect(ask('c79', '성별')).toEqual(when(month('2026-11'), [], 'lastMonth'))
    expect(ask('c18', '신환', {}, '2027-01-01')).toEqual(when(month('2026-12'), [], 'lastMonth'))
  })

  it('AC-13502.2: 기간이 정해진 통계 스무 개는 그 기간이고 알림이 없다', () => {
    const spans = Object.fromEntries(BOARD_ITEMS.filter((one) => one.period !== 'view').map((one) => [one.id, ask(one.id, '')]))
    expect(Object.keys(spans)).toHaveLength(20)
    expect(spans).toEqual({
      ...Object.fromEntries(['c89', 'c88', 'c9', 'c27', 'c84', 'c32', 'c33', 'c35', 'c36', 'c46', 'c52', 'c53a', 'c77', 'c71', 'c93'].map((id) => [id, when(month('2026-11'))])),
      ...Object.fromEntries(['c72', 'c91', 'c54'].map((id) => [id, when({ kind: 'q7d' })])),
      ...Object.fromEntries(['c85', 'c60'].map((id) => [id, when(month('2026-12'))])),
    })
  })

  it('AC-13502.2: 목표는 1일이면 셀 날이 없어 지난달이다', () => {
    for (const id of ['c85', 'c60']) expect(ask(id, '', {}, '2026-12-01'), id).toEqual(when(month('2026-11')))
  })
})

describe('AC-13502.3 그 날짜로 셀 수 있나', () => {
  const views = BOARD_ITEMS.filter((one) => one.period === 'view' && one.id !== 'c94')
  const saved = (id: string) => specOf(id).snap || specOf(id).old === 'no'

  it.each(['어제', '지난주', '12월 3일부터 8일까지', '작년 10월'])('AC-13502.3: 저장본이 있어야 하는 통계는 숫자 대신 글이다 — %s', (question) => {
    for (const item of views) {
      const got = ask(item.id, question)
      if (saved(item.id)) expect(got, item.id).toEqual(noRange(topic(item.title)))
      else expect(got, item.id).toMatchObject({ span: { kind: 'range' }, months: [] })
    }
    expect(views.filter((item) => saved(item.id)).length).toBeGreaterThan(30)
    expect(views.filter((item) => !saved(item.id)).length).toBeGreaterThan(20)
  })

  it('AC-13502.3: 글은 정해 둔 글자 그대로다(받침 조사 · 물음표 · 닫는 괄호)', () => {
    expect(ask('c79', '어제')).toEqual(noRange('‘성별’은'))
    expect(topic('다른 정형외과와 견주면?')).toBe('‘다른 정형외과와 견주면?’은')
    expect(topic('목표를 얼마나 채웠나요?')).toBe('‘목표를 얼마나 채웠나요?’는')
    expect(topic('신환이 다시 오나요? (7·14·30일 안)')).toBe('‘신환이 다시 오나요? (7·14·30일 안)’은')
  })

  it('AC-13502.3: 저장본이 있는 기간이면 저장본 통계도 답한다', () => {
    for (const question of ['이번 달', '지난달', '올해 1월', '최근 7일', '최근 한 달', '최근 1년', '올해']) expect(ask('c79', question), question).toMatchObject({ note: 'none', months: [] })
  })

  it('AC-13502.3: 종류별 예약은 예약 줄을 읽는 열두 달 안이면 고른 날짜로도 답한다', () => {
    expect(ask('c94', '어제')).toEqual(when(range('2026-12-11', '2026-12-11')))
    expect(ask('c94', '1월 1일부터 1월 7일까지')).toEqual(when(range('2026-01-01', '2026-01-07')))
    expect(ask('c94', '2025년 12월 31일부터 2026년 1월 7일까지')).toEqual(noRange('‘종류별 예약’은'))
  })

  it('AC-13502.3: 오늘 하루(달 첫날의 이번 달 · 월요일의 이번 주도)는 어제까지 센다고 알린다', () => {
    for (const id of ['c18', 'c79', 'c94', 'c88', 'c72', 'c85']) expect(ask(id, '오늘'), id).toEqual(TODAY_ONLY)
    for (const id of ['c18', 'c88', 'c85', 'c52']) expect(ask(id, '이번 달', {}, '2026-12-01'), id).toEqual(TODAY_ONLY)
    for (const id of ['c18', 'c72', 'c91']) expect(ask(id, '이번 주', {}, '2026-12-14'), id).toEqual(TODAY_ONLY)
    expect(ask('c18', '올해', {}, '2027-01-01')).toEqual(TODAY_ONLY)
  })
})

describe('AC-13502.4 견주는 말', () => {
  const october = { from: '2026-10-01', to: '2026-10-31' }
  const november = { from: '2026-11-01', to: '2026-11-30' }

  it('AC-13502.4: 견주는 말만 있으면 지난달보다는 이번 달, 작년보다는 올해다(1월은 올해로 셀 수 없어 지난달)', () => {
    expect(ask('c18', '', { than: november })).toEqual(when(month('2026-12')))
    expect(ask('c18', '', { than: 'month' })).toEqual(when(month('2026-12')))
    expect(ask('c18', '', { cmp: 'yoy' })).toEqual(when({ kind: 'ytd' }))
    expect(ask('c18', '', { cmp: 'yoy' }, '2027-01-15')).toEqual(when(month('2026-12'), [], 'lastMonth'))
    expect(ask('c18', '', { than: november }, '2026-12-01')).toEqual(TODAY_ONLY)
  })

  it('AC-13502.4: 물은 기간의 바로 앞 기간이면 답한다', () => {
    expect(ask('c18', '지난달', { than: october })).toEqual(when(month('2026-11')))
    expect(ask('c18', '이번 달', { than: november })).toEqual(when(month('2026-12'))) // 이번 달은 지난달 같은 날까지와 견준다
    expect(ask('c18', '어제', { than: { from: '2026-12-10', to: '2026-12-10' } })).toEqual(when(range('2026-12-11', '2026-12-11')))
    expect(ask('c18', '지난주', { than: { from: '2026-11-23', to: '2026-11-29' } })).toEqual(when(range('2026-11-30', '2026-12-06')))
    expect(ask('c18', '지난달', { than: 'month' })).toEqual(when(month('2026-11')))
    expect(ask('c18', '지난주', { than: 'week' })).toEqual(when(range('2026-11-30', '2026-12-06')))
    expect(ask('c18', '어제', { than: 'day' })).toEqual(when(range('2026-12-11', '2026-12-11')))
    expect(ask('c18', '최근 30일', { than: 'before' })).toEqual(when({ kind: 'q30d' }))
  })

  it.each<[string, NonNullable<StatsAsk['than']>]>([
    ['이번 달', october],
    ['지난달', { from: '2026-09-01', to: '2026-09-30' }],
    ['지난달', { from: '2026-10-01', to: '2026-10-15' }],
    ['어제', november],
    ['이번 주', { from: '2026-11-30', to: '2026-12-06' }], // 이번 주 월 ~ 금의 바로 앞 닷새는 지난주가 아니다
    ['어제', 'month'],
    ['지난달', 'week'],
    ['지난주', 'day'],
    ['', 'week'],
    ['올해', november],
  ])('AC-13502.4: 바로 앞 기간이 아닌 것과 견주라고 하면 한 기간만 물어 달라고 한다 — %s · %o', (question, than) => {
    expect(ask('c18', question, { than })).toEqual(ONE_SPAN)
  })

  it('AC-13502.4: 작년과 견줄 날을 적었으면 작년 같은 때일 때만이다', () => {
    const lastYear = { from: '2025-11-01', to: '2025-11-30' }
    expect(ask('c18', '지난달', { cmp: 'yoy', than: lastYear })).toEqual(when(month('2026-11')))
    expect(ask('c18', '올해', { cmp: 'yoy', than: { from: '2025-01-01', to: '2025-12-31' } })).toEqual(when({ kind: 'ytd' }))
    expect(ask('c18', '이번 달', { cmp: 'yoy', than: lastYear })).toEqual(ONE_SPAN)
  })

  it('AC-13502.4: 작년 숫자를 읽지 않는 통계는 견줄 수 없다는 글이다(열셋만 견준다)', () => {
    expect([...YOY].sort()).toEqual(['c1', 'c10', 'c11', 'c15', 'c18', 'c19', 'c2', 'c20', 'c28', 'c5', 'c69', 'c77', 'c89'])
    for (const item of BOARD_ITEMS.filter((one) => !YOY.has(one.id))) {
      for (const question of ['', '지난달']) expect(ask(item.id, question, { cmp: 'yoy' }), item.id).toEqual(noYoy(topic(item.title)))
    }
  })

  it('AC-13502.4: 최근 7일 · 30일 · 90일 · 12달을 작년과 견주면 같은 날을 직접 고른 기간으로 센다(통계 탭의 그 기간에는 작년 값이 없다)', () => {
    for (const [question, kind] of [['최근 7일', 'q7d'], ['최근 30일', 'q30d'], ['최근 세 달', 'q90d'], ['최근 12달', 'q12m']] as const) {
      const { from, to } = comparePeriod({ kind }, TODAY).range
      for (const id of ['c1', 'c18', 'c28']) expect(ask(id, question, { cmp: 'yoy' }), `${id} ${question}`).toEqual(when(range(from, to)))
    }
  })

  it('AC-13502.4: 달마다 적힌 표는 견줄 두 달의 줄을 함께 보인다', () => {
    const last = month('2026-11')
    expect(ask('c35', '', { than: 'month' })).toEqual(when(last)) // 카드의 큰 숫자가 지난달과 그 앞 달을 견준다
    expect(ask('c35', '', { than: november })).toEqual(when(last, ['2026-11', '2026-12']))
    expect(ask('c35', '지난달', { than: october })).toEqual(when(last, ['2026-10', '2026-11']))
    expect(ask('c35', '지난달', { than: 'month' })).toEqual(when(last, ['2026-10', '2026-11']))
  })

  it.each<[string, string, NonNullable<StatsAsk['than']>]>([
    ['c35', '지난달', november],
    ['c35', '1월', 'month'], // 작년 12월은 그 표에 없다
    ['c35', '올해', november],
    ['c85', '', november],
    ['c89', '', november],
    ['c72', '', 'week'],
    ['c71', '', november],
  ])('AC-13502.4: 기간이 정해진 나머지는 한 기간만이라는 글이다 — %s %s %o', (id, question, than) => {
    expect(ask(id, question, { than })).toEqual(ONE_SPAN)
  })

  it('AC-13502.4: 올해 매출 합계는 올해 통째로만 작년과 견준다. 달을 고르면 견준 값이 없어 날짜를 빼 달라고 한다', () => {
    for (const question of ['', '올해']) expect(ask('c89', question, { cmp: 'yoy' }), question).toEqual(when(month('2026-11')))
    expect(ask('c89', '3월', { cmp: 'yoy' })).toEqual(only('‘올해 매출 합계’는', '올해로만'))
    expect(ask('c77', '지난달', { cmp: 'yoy' })).toEqual(when(month('2026-11'), ['2026-11'])) // 해가 칸이라 한 줄에 작년이 함께 있다
  })
})

describe('AC-13502.5 기간이 정해진 통계에 날짜를 적음', () => {
  const months = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `2026-${String(from + i).padStart(2, '0')}`)
  const last = month('2026-11')

  it.each<[string, string, string[]]>([
    ['c88', '지난달', ['2026-11']],
    ['c88', '이번 달', ['2026-12']],
    ['c88', '올해 1월', ['2026-01']],
    ['c88', '10월부터 11월까지', ['2026-10', '2026-11']],
    ['c88', '최근 3개월', months(10, 12)],
    ['c88', '올해', []], // 12월에는 표의 열두 달이 모두 올해라 카드 통째다
    ['c88', '최근 12달', []],
    ['c88', '최근 1년', []],
    ['c9', '작년 12월', ['2025-12']],
    ['c9', '올해', months(1, 11)], // 이번 달은 이 표에 아직 없다
    ['c9', '최근 12달', []],
    ['c27', '7월', ['2026-07']],
    ['c27', '최근 6달', []],
    ['c27', '최근 두 달', ['2026-11', '2026-12']],
    ['c32', '올해', []],
    ['c32', '최근 12달', []],
    ['c32', '10월', ['2026-10']],
    ['c77', '지난달', ['2026-11']],
    ['c77', '올해', months(1, 11)],
    ['c77', '작년 3월', ['2025-03']],
    ['c93', '지난달', ['2026-11']],
  ])('AC-13502.5: 달마다 적힌 표는 적은 달의 줄만 — %s %s', (id, question, want) => {
    expect(ask(id, question)).toEqual(when(last, want))
  })

  it.each<[string, string, number?]>([
    ['c88', '작년 12월'],
    ['c88', '작년'],
    ['c88', '어제'],
    ['c88', '지난주'],
    ['c88', '최근 30일'],
    ['c88', '최근 한 달'],
    ['c88', '12월 3일부터 8일까지'],
    ['c9', '이번 달'],
    ['c9', '작년 11월'],
    ['c32', '이번 달'],
    ['c77', '이번 달'],
    ['c93', '어제'],
    ['c27', '1월', 6],
    ['c27', '올해', 6],
    ['c27', '최근 12달', 6],
    ['c52', '지난주'],
    ['c52', '올해'],
    ['c52', '작년 12월'],
    ['c53a', '최근 30일'],
    ['c85', '어제'],
    ['c85', '올해'],
    ['c60', '작년 12월'],
  ])('AC-13502.5: 그 표에 없는 달 · 하루 · 한 주는 달마다 센다는 글이다 — %s %s', (id, question, n) => {
    expect(ask(id, question)).toEqual(monthly(topic(itemById(id)!.title), n))
  })

  it('AC-13502.5: 글은 정해 둔 글자 그대로다', () => {
    expect(ask('c93', '어제')).toEqual(say('‘12달 예약·취소·안 옴’은 달마다 세요. 최근 12달 가운데 한 달로 다시 물어봐 주세요.'))
    expect(ask('c71', '지난달')).toEqual(say('‘연휴 앞뒤 날 내원’은 최근 12달로만 세요. 날짜를 빼고 다시 물어봐 주세요.'))
  })

  it('AC-13502.5: 원장님이 줄이고 달이 칸인 둘은 그 달로 읽고 그 달 칸만 보인다', () => {
    for (const id of ['c52', 'c53a']) {
      expect(ask(id, '10월'), id).toEqual(when(month('2026-10'), ['2026-10']))
      expect(ask(id, '이번 달'), id).toEqual(when(month('2026-12'), ['2026-12']))
      expect(ask(id, '최근 6달'), id).toEqual(when(last))
    }
  })
  it('AC-13502.5: 그 둘의 표에는 고른 달 칸이 정말 있다', { timeout: LONG }, () => {
    for (const id of ['c52', 'c53a']) {
      for (const name of ['10월', '이번 달', '올해 1월']) {
        const got = ask(id, name)
        if (!('months' in got)) throw new Error(`${id} ${name}`)
        const model = cardOf(id, compareTab(testClinic('many'), 'people', got.span).data)
        if (model.kind !== 'ok') throw new Error(`${id} ${name}: ${model.kind}`)
        expect(model.table.head, `${id} ${name}`).toContain(`${Number(got.months[0]!.slice(5, 7))}월`)
      }
    }
  })

  it('AC-13502.5: 달 목표는 적은 달이다. 날 숫자로 되는 목표(c85)는 열두 달보다 앞 달도 본다', () => {
    for (const id of ['c85', 'c60']) {
      expect(ask(id, '지난달'), id).toEqual(when(month('2026-11')))
      expect(ask(id, '이번 달'), id).toEqual(when(month('2026-12')))
    }
    expect(ask('c85', '작년 12월')).toEqual(when(month('2025-12')))
  })

  it('AC-13502.5: 올해 매출 합계는 올해와 올해의 달만이다', () => {
    expect(ask('c89', '올해')).toEqual(when(last))
    expect(ask('c89', '3월')).toEqual(when(last, ['2026-03']))
    expect(ask('c89', '이번 달')).toEqual(when(last, ['2026-12']))
    expect(ask('c89', '올해', {}, '2027-01-15')).toEqual(when(month('2026-12')))
    for (const question of ['작년 12월', '어제', '작년', '최근 12달', '최근 30일']) expect(ask('c89', question), question).toEqual(only('‘올해 매출 합계’는', '올해로만'))
  })

  it.each<[string, string, string, string]>([
    ['c72', '이번 주', '지난주', '이번 주로만'],
    ['c91', '이번 주', '어제', '이번 주로만'],
    ['c54', '최근 5주', '지난주', '최근 5주로만'],
    ['c33', '지난달', '10월', '지난달로만'],
    ['c71', '최근 12달', '올해', '최근 12달로만'],
    ['c84', '최근 1년', '최근 30일', '최근 12달로만'],
  ])('AC-13502.5: 달로 나뉘지 않는 통계는 그 기간만이다 — %s', (id, ok, bad, period) => {
    expect(ask(id, ok)).toEqual(ask(id, ''))
    expect(ask(id, bad)).toEqual(only(topic(itemById(id)!.title), period))
  })

  it.each(['2026-12-12', '2027-01-15', '2027-02-10'])('AC-13502.5: 고른 달은 그 카드의 표에 정말 있는 달이다(오늘 %s)', { timeout: LONG }, (today) => {
    const clinic = until(testClinic('many'), today)
    const thisMonth = monthOf(today)
    const rows = ['c88', 'c9', 'c27', 'c77', 'c93', ...(today === TEST_TODAY ? ['c32', 'c35', 'c36', 'c46'] : [])] // 뒤 넷은 저장본이 있는 날만
    for (const id of rows) {
      const item = itemById(id)!
      const model = cardOf(id, compareTab(clinic, item.tab, month(addMonths(thisMonth, -1)), today).data)
      if (model.kind !== 'ok') throw new Error(`${today} ${id}: ${model.kind}`)
      const names = model.table.rows.map(([name]) => String(name))
      const picked = Array.from({ length: 30 }, (_, i) => addMonths(thisMonth, -i)).filter((one) => {
        const { from, to } = monthRange(one)
        return 'months' in askDays(id, { from, to: to < today ? to : today }, today)
      })
      expect(picked.length, `${today} ${id}`).toBeGreaterThanOrEqual(id === 'c27' ? 6 : 11)
      for (const one of picked) expect(names, `${today} ${id} ${one}`).toContain(`${Number(one.slice(5, 7))}월`)
      // 해가 칸인 c77 말고는 표의 줄 수만큼이다(빠뜨린 달도 없다)
      if (id !== 'c77') expect(picked, `${today} ${id}`).toHaveLength(names.length)
    }
  })
})

// ── 지어낸 의원으로 통계 탭 길과 견주기 ───────────────────────

/** 지어낸 의원의 줄을 그 오늘의 어제까지로 민다(저장본은 옛 오늘 것이라 뺀다 — 날 줄로만 되는 카드를 볼 때만 쓴다) */
function until(clinic: FakeClinic, today: string): FakeClinic {
  const days = diffDays(TEST_TODAY, today)
  if (days === 0) return clinic
  const months = Array.from({ length: 12 }, (_, i) => i).find((n) => addMonths(monthOf(TEST_TODAY), n) === monthOf(today))!
  return {
    ...clinic,
    snapshots: [],
    days: clinic.days.map((row) => ({ ...row, day: addDays(row.day, days) })),
    sales: clinic.sales.map((row) => ({ ...row, date: addDays(row.date, days) })),
    appts: clinic.appts.map((row) => ({ ...row, day: addDays(row.day, days) })),
    monthCodes: clinic.monthCodes.map((row) => ({ ...row, month: addMonths(row.month, months) })),
    adCosts: clinic.adCosts.map((row) => ({ ...row, month: addMonths(row.month, months) })),
  }
}
const YEAR: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'yoy' }
const rowsOf = (model: CardModel) => (model.kind === 'ok' ? model.table.rows : [])
const numbersOf = (model: CardModel) => (model.kind === 'ok' ? { num: model.num, delta: model.delta } : model)

describe('AC-13502.1·AC-13502.3 고른 날짜의 카드 = 통계 탭 직접 고르기', () => {
  it.each(['many', 'uis'] as const)(
    'AC-13502.1·AC-13502.3: 날 숫자로 되는 카드가 모두 똑같다(%s)',
    (name) => {
      const clinic = testClinic(name)
      const sorted = (model: CardModel) => rowsOf(model).map((row) => JSON.stringify(row)).sort()
      for (const question of ['12월 3일', '지난주', '이번 주', '작년 10월', '작년']) {
        const mine = new Map<BoardTabId, ReturnType<typeof compareTab>>()
        const tab = new Map<boolean, ReturnType<typeof tabBoard>>()
        let compared = 0
        for (const item of BOARD_ITEMS.filter((one) => one.period === 'view')) {
          const got = ask(item.id, question)
          if (!('span' in got)) continue
          const hows = exceptionsOf(item.id, got.span).map((one) => one.how)
          const same = hows.includes('same-data')
          if (!mine.has(item.tab)) mine.set(item.tab, compareTab(clinic, item.tab, got.span))
          if (!tab.has(same)) tab.set(same, tabBoard(clinic, got.span, { same }))
          const card = cardOf(item.id, mine.get(item.tab)!.data)
          const want = cardOf(item.id, tab.get(same)!.data)
          const label = `${question} ${item.id}`
          if (item.id === 'c94') expect(sorted(card), label).toEqual(sorted(want)) // 건수가 같은 줄의 차례는 예약을 읽은 차례라 견주지 않는다
          else expect(faceOf(card, hows), label).toEqual(faceOf(want, hows))
          compared += 1
        }
        expect(compared, question).toBeGreaterThanOrEqual(23)
      }
    },
    LONG,
  )
})

describe('AC-13502.4 작년과 견준 카드 = 통계 탭', () => {
  it.each(['2026-12-12', '2027-01-15', '2027-02-10'])(
    'AC-13502.4: 열셋이 통계 탭에서 작년과 견준 값과 똑같고, 작년 쪽 날을 빠뜨리지 않는다(오늘 %s)',
    (today) => {
      const clinic = until(testClinic('many'), today)
      for (const question of ['', '이번 달', '지난달', '10월', '작년 12월', '올해', '지난주', '최근 7일', '최근 30일', '최근 90일', '최근 12달']) {
        for (const item of BOARD_ITEMS.filter((one) => YOY.has(one.id))) {
          const label = `${today} ${question} ${item.id}`
          const got = ask(item.id, question, { cmp: 'yoy' }, today)
          if (!('span' in got)) {
            expect(item.period, label).not.toBe('view')
            continue
          }
          const hows = exceptionsOf(item.id, got.span).map((one) => one.how)
          const card = cardModel(item, compareTab(clinic, item.tab, got.span, today, { yoy: true }).data, YEAR)
          if (got.span.kind === 'ytd' && today !== TEST_TODAY) {
            // 민 의원에는 저장본이 없어 통계 탭의 올해는 어제까지다 → 같은 날을 직접 골라 숫자와 작년 변화를 견준다
            const { from, to } = comparePeriod(got.span, today).range
            const picked = cardModel(item, tabBoard(clinic, { kind: 'range', from, to }, { today }).data, YEAR)
            expect(numbersOf(card), label).toEqual(numbersOf(picked))
            continue
          }
          const want = cardModel(item, tabBoard(clinic, got.span, { same: hows.includes('same-data'), today }).data, YEAR)
          if (item.id === 'c77') {
            // 예외 ②: 통계 탭에서 비는 달이 차는 것뿐이다 — 통계 탭에 있는 칸은 모두 같다
            const filled = rowsOf(want).flatMap((row, r) => row.flatMap((cell, c) => (cell === null ? [] : [[cell, rowsOf(card)[r]?.[c]]])))
            expect(filled.length, label).toBeGreaterThan(12)
            for (const [cell, own] of filled) expect(own, label).toBe(cell)
            continue
          }
          expect(faceOf(card, hows), label).toEqual(faceOf(want, hows))
          if (question !== '지난달') continue
          // 둘 다 비어서 같은 것이 아니다: 지난달은 작년 값이 정말 있다
          if (card.kind !== 'ok') throw new Error(`${label}: ${card.kind}`)
          expect(card.compare ?? '', label).not.toContain('견줄 수 없어요')
          expect(card.delta !== null || (card.compare ?? '').startsWith('작년'), label).toBe(true)
        }
      }
    },
    LONG,
  )
})
