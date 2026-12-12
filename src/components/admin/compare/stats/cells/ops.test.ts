import { describe, expect, it } from 'vitest'
import { blankSources, collectAll, type BoardData } from '@/components/stats/board/collect'
import type { OpsSlice } from '@/components/stats/board/collect/ops'
import { OPS_MONTHS, OPS_PERIODS, OPS_SLICE, opsData } from '@/components/stats/board/fixtures/ops'
import { cardModel } from '@/components/stats/board/models'
import { itemById, itemsOf } from '@/components/stats/board/registry'
import type { BoardCtx, BoardPeriod, ItemId } from '@/types/statsBoard'
import { noteWords } from '../period'
import { whyOf } from '../reasons'
import type { CellOut } from '../types'
import { SPECS } from './ops'

// 운영·예약 탭 칸 값 열둘(spec compare-all design.md §7). 자료는 stats/board/fixtures/ops.ts(모두 지어낸 값, 오늘 2026-12-05)
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const BLANK = blankSources(OPS_PERIODS.q30d)
const FULL = opsData()
const specOf = (id: ItemId) => SPECS.find((one) => one.id === id)!
const inputOf = (id: ItemId, data: BoardData) => {
  const item = itemById(id)!
  return { item, data, model: cardModel(item, data, CTX), src: BLANK, picks: [] }
}
const okOf = (id: ItemId, data: BoardData = FULL) => {
  const { model } = inputOf(id, data)
  if (model.kind !== 'ok') throw new Error(`${id} 모델이 ok가 아니다`)
  return model
}
const cell = (id: ItemId, data: BoardData = FULL): CellOut => specOf(id).cell(inputOf(id, data))
const numText = (id: ItemId, data?: BoardData) => {
  const out = cell(id, data)
  if (out?.kind !== 'num') throw new Error(`${id} 숫자 칸이 아니다`)
  return specOf(id).fmt!(out.value)
}
/** 화면에 나올 까닭(저장본 · 날 줄이 있다고 치고) */
const why = (id: ItemId, data: BoardData) => whyOf({ spec: specOf(id), saved: 'ready', hasDays: true, out: cell(id, data), model: inputOf(id, data).model })?.why ?? null
const at = (today: string, over: Partial<OpsSlice>) => opsData(over, { period: { ...OPS_PERIODS.q30d, today } as BoardPeriod })

describe('AC-12509.5 운영·예약 카드 정의', () => {
  it('AC-12509.5: 열두 장이 통계 탭 차례대로 있고 꼴 · 방향 · 작은 글 · 되는 곳이 §7 표와 같다', () => {
    const words = noteWords({ kind: 'q30d' }, '2026-12-12')
    expect(SPECS.map((one) => one.id)).toEqual(itemsOf('ops').map((one) => one.id))
    expect(Object.fromEntries(SPECS.map((one) => [one.id, [one.shape, one.dir, one.note(words), one.snap, one.old, one.uis]]))).toEqual({
      c70: ['text', 0, '가장 붐비는 때', true, 'no', false],
      c102: ['num', -1, '접수부터 수납까지 보통', true, 'no', false],
      c69: ['num', 1, '하루 평균 내원', false, 'month', true],
      c75: ['num', 0, '접수 가운데 진료시간 밖', true, 'no', false],
      c76: ['num', 0, '가장 바쁜 시간 하루 평균', true, 'no', false],
      c77: ['num', 1, '11월이 작년 11월보다', false, 'month', true],
      c71: ['num', 0, '연휴 다음 날, 평소 날보다', false, 'month', true],
      c97: ['num', 1, '내원 가운데', true, 'no', false],
      c98: ['num', -1, '안 온 예약으로 놓친 돈(어림)', true, 'no', false],
      c93: ['num', -1, '11월 예약 가운데 안 온', false, 'month', true],
      c94: ['text', 0, '안 온 비율이 가장 높은 예약', false, 'no', true],
      c96: ['text', 0, '예약을 가장 많이 잡는 때', true, 'no', false],
    })
    for (const one of SPECS) expect(one.fmt !== undefined, one.id).toBe(one.shape === 'num')
  })
})

describe('AC-12506.2 운영·예약 칸은 모델 큰 숫자와 같은 값이다', () => {
  it('AC-12506.2: c69 · c97 · c98은 모델 숫자 그대로다(c98은 이미 만 원이라 다시 나누지 않는다)', () => {
    for (const id of ['c69', 'c97', 'c98'] as ItemId[]) expect(cell(id), id).toEqual({ kind: 'num', value: okOf(id).num!.value })
    expect([numText('c69'), numText('c97'), numText('c98')]).toEqual(['95건', '54.8%', '410만 원'])
  })
})

describe('AC-12509.5 언제 붐비나', () => {
  it('AC-12509.5: c70은 가장 붐비는 요일 · 시와 하루 평균이다', () => {
    const out = cell('c70')
    expect(out).toMatchObject({ kind: 'text', big: '월요일 10시' })
    if (out?.kind !== 'text') throw new Error('글 칸이 아니다')
    expect(out.small).toMatch(/^하루 \d+\.\d건$/)
    expect(okOf('c70').phrase).toBe(`가장 붐비는 때: ${out.big} (${out.small!.replace('하루', '하루 평균')})`)
    const empty = { ...OPS_SLICE.heat!, rows: OPS_SLICE.heat!.rows.map((row) => ({ ...row, cells: row.cells.map(() => 0) })), peak: null }
    expect(why('c70', opsData({ heat: empty }))).toBe('셀 것 없음')
    expect(why('c70', opsData({ heat: null }))).toBe('저장 안 됨')
  })

  it('AC-12509.5: c102는 모든 환자의 가운데값(버림 분)이다. 옛 도우미면 도우미 옛 판이다', () => {
    expect(cell('c102')).toEqual({ kind: 'num', value: 43 })
    expect(numText('c102')).toBe('43분')
    expect(why('c102', opsData({ stay: { ...OPS_SLICE.stay!, known: false } }))).toBe('도우미 옛 판')
    expect(why('c102', opsData({ board: false, stay: null }))).toBe('저장 안 됨')
  })

  it('AC-12509.5: c75는 진료시간 밖 접수 ÷ 모든 접수이고 작은 글이 건수다', () => {
    const outside = okOf('c75').num!.value
    expect(outside).toBeGreaterThan(0)
    expect(cell('c75')).toEqual({ kind: 'num', value: (outside / 64) * 100, small: `${outside}건` })
    const none = { ...OPS_SLICE.visits!, all: { n: 0, wd: [0, 0, 0, 0, 0, 0, 0], mn: [] } }
    expect(why('c75', opsData({ visits: none }))).toBe('셀 것 없음')
    expect(why('c75', opsData({ clinicHours: null }))).toBe('진료시간 없음')
    expect(why('c75', opsData({ visits: null, board: false }))).toBe('저장 안 됨')
  })

  it('AC-12509.5: c76은 가장 큰 칸이다(n.n건). 근무표가 없으면 근무표 없음이다', () => {
    expect(cell('c76')).toEqual({ kind: 'num', value: 4.1 })
    expect(numText('c76')).toBe('4.1건')
    expect(why('c76', opsData({ perStaff: 'no-schedule' }))).toBe('근무표 없음')
    expect(why('c76', opsData({ perStaff: { hours: [9, 10], values: [null, 0] } }))).toBe('셀 것 없음')
  })

  it('AC-12509.5: c71은 연휴 다음 날이 평소보다 몇 %인지이고 5일 미만이면 셀 것 없음이다', () => {
    expect(numText('c71')).toBe('+38.0%')
    const after = (over: object) => opsData({ holiday: OPS_SLICE.holiday!.map((row) => (row.key === 'after' ? { ...row, ...over } : row)) })
    expect(numText('c71', after({ vsUsual: -7 }))).toBe('−7.0%')
    expect(why('c71', after({ days: 4 }))).toBe('셀 것 없음')
    expect(why('c71', after({ vsUsual: null }))).toBe('셀 것 없음')
    expect(why('c71', opsData({ holiday: null }))).toBe('저장 안 됨')
  })
})

describe('AC-12509.5 예약', () => {
  it('AC-12509.5: c93은 지난달 예약 가운데 안 온 비율이다(11월 83 ÷ 1,284)', () => {
    expect(cell('c93')).toEqual({ kind: 'num', value: (83 / 1284) * 100 })
    expect(numText('c93')).toBe('6.4%')
    expect(okOf('c93').compare).toContain('안 옴 6.4%')
    const months = OPS_MONTHS.map((month) => (month.month === '2026-11' ? { ...month, total: 0, cancel: 0, moved: 0, noshow: 0 } : month))
    expect(why('c93', opsData({ calendar: { current: '2026-12', months, kinds: [] } }))).toBe('예약 없음')
    expect(why('c93', opsData({ calendar: null }))).toBe('예약 없음')
  })

  it('AC-12509.5: c94는 안 온 비율이 가장 높은 종류다. 모두 왔으면 셀 것 없음이다', () => {
    expect(cell('c94')).toEqual({ kind: 'text', big: '진료', small: '8.1%가 안 옴' })
    expect(okOf('c94').phrase).toBe('진료 예약에서 안 온 비율이 가장 높아요 (8.1%)')
    const kinds = [{ label: '도수', total: 10, cancel: 0, moved: 0, noshow: 0 }]
    expect(why('c94', opsData({ calendar: { current: '2026-12', months: OPS_MONTHS, kinds } }))).toBe('셀 것 없음')
    expect(why('c94', opsData({ calendar: { current: '2026-12', months: OPS_MONTHS, kinds: [] } }))).toBe('예약 없음')
  })

  it('AC-12509.5: c96은 예약을 가장 많이 잡는 구간(모델 이름)과 몫이다', () => {
    // 264 ÷ 1,000
    expect(cell('c96')).toEqual({ kind: 'text', big: '1일 전', small: '예약의 26.4%' })
    expect(okOf('c96').phrase).toContain('26.4%')
    const lead = (counts: number[]) => opsData({ appts: { ...OPS_SLICE.appts!, lead: counts } })
    expect(['당일', '1일 전', '2–3일 전', '4–7일 전', '8일 넘게'].map((_, i) => cell('c96', lead([0, 0, 0, 0, 0].map((n, j) => (i === j ? 5 : n)))))).toEqual(
      ['당일', '1일 전', '2–3일 전', '4–7일 전', '8일 넘게'].map((big) => ({ kind: 'text', big, small: '예약의 100.0%' })),
    )
  })

  it('AC-12509.5: 예약을 안 적었으면 c96 · c97 · c98은 예약 없음, 놓친 돈을 못 세는 옛 판이면 c98만 도우미 옛 판이다', () => {
    for (const id of ['c96', 'c97', 'c98'] as ItemId[]) expect(why(id, opsData({ appts: null })), id).toBe('예약 없음')
    const old = opsData({ appts: { ...OPS_SLICE.appts!, lost: null } })
    expect(why('c98', old)).toBe('도우미 옛 판')
    expect(numText('c97', old)).toBe('54.8%')
  })
})

describe('AC-12509.7 c77 · c93은 늘 오늘 기준 지난달이다', () => {
  it('AC-12509.7: c77은 지난달과 작년 같은 달을 견준다(11월 1,050 ÷ 1,000)', () => {
    expect(numText('c77')).toBe('+5.0%')
    expect(numText('c77', opsData({}, { period: OPS_PERIODS.ytd }))).toBe('+5.0%')
  })

  it('AC-12509.7: 1월이면 작년 12월과 재작년 12월을 견준다', () => {
    const flat = (value: number, last: number) => [...Array.from({ length: 11 }, () => value), last]
    const season = { years: [2025, 2026, 2027], values: [flat(500, 800), flat(900, 1000), Array.from({ length: 12 }, () => null)] }
    expect(numText('c77', at('2027-01-10', { season }))).toBe('+25.0%')
  })

  it('AC-12509.7: 지난달이 비면 저장 안 됨, 작년 그 달이 비면 셀 것 없음이고 다른 달을 대신 견주지 않는다', () => {
    const { years, values } = OPS_SLICE.season!
    const blank = (year: number) => opsData({ season: { years, values: values.map((line, i) => (i === year ? line.map((n, m) => (m === 10 ? null : n)) : line)) } })
    expect(why('c77', blank(2))).toBe('저장 안 됨')
    expect(why('c77', blank(1))).toBe('셀 것 없음')
    expect(why('c77', opsData({ season: null }))).toBe('저장 안 됨')
  })

  it('AC-12509.7: 자료가 하나도 없으면 어느 카드도 값을 내지 않는다', () => {
    const data = collectAll(BLANK)
    for (const one of SPECS) expect(['num', 'text'], one.id).not.toContain(cell(one.id, data)?.kind)
  })
})
