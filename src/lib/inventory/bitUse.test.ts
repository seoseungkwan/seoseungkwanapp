import { describe, expect, it } from 'vitest'
import { eachDay } from '@/lib/analytics/dates'
import {
  BIT_READ_DAYS,
  bitOut,
  codeKey,
  countDayOf,
  formatQty,
  isLinked,
  itemOuts,
  lastUp,
  leftQty,
  linkCounts,
  listRange,
  monthRx,
  periodCards,
  periodCols,
  periodTable,
  prevSpan,
  readSpan,
  rxGap,
  withLeft,
  type BitUse,
  type BitUseRow,
} from './bitUse'

// 재고 비트 처방 셈 (spec inv-bit-out REQ-17704 · REQ-17705, design.md §5-1). 순수 함수만 본다 — 저장 · 화면은 다른 시험이 본다.
// 물품 · 코드 · 날짜 · 숫자는 모두 지어낸 값이다(실제 비트 자료 아님). 오늘은 2026-11-21(토), 마지막 올라온 날은 2026-11-20(금)

const TODAY = '2026-11-21'
const UP = '2026-11-20'
const MINUS = '\u2212'

type Item = { id: string; bitCode: string | null; hidden: boolean; lastCountedAt: string | null; qty: number }
const item = (over: Partial<Item> & Pick<Item, 'id'>): Item => ({ bitCode: null, hidden: false, lastCountedAt: null, qty: 0, ...over })
// 한국 11월 14일 10시에 센 물품
const COUNTED = '2026-11-14T01:00:00.000Z'
const days = (from: string, to: string) => eachDay({ from, to })
const row = (day: string, code: string, qty: number): BitUseRow => ({ day, code, qty })
const use = (rows: BitUseRow[], up: string[] = days('2026-10-01', UP)): BitUse => ({ days: up, rows })

describe('AC-17704.1 코드 견주기 · 이어진 물품', () => {
  it('AC-17704.1: 코드는 앞뒤 공백을 떼고 대문자로 견준다', () => {
    expect(codeKey(' xh0201 ')).toBe('XH0201')
    expect(codeKey('Lido-20')).toBe('LIDO-20')
  })

  it('AC-17704.1: 이어진 물품 = 비트 코드가 있고(공백뿐이면 없음) 숨기지 않은 것', () => {
    expect(isLinked(item({ id: 'a', bitCode: 'XH0201' }))).toBe(true)
    expect(isLinked(item({ id: 'b', bitCode: null }))).toBe(false)
    expect(isLinked(item({ id: 'c', bitCode: '  ' }))).toBe(false)
    expect(isLinked(item({ id: 'd', bitCode: 'XH0201', hidden: true }))).toBe(false)
  })

  it('AC-17704.2: 마지막 올라온 날 = 받은 날 가운데 가장 늦은 날(없으면 null)', () => {
    expect(lastUp(['2026-11-18', '2026-11-20', '2026-11-19'])).toBe('2026-11-20')
    expect(lastUp([])).toBeNull()
  })

  it('AC-17704.1: 마지막 세기 날 = last_counted_at의 한국 날짜(못 읽으면 null)', () => {
    expect(countDayOf(COUNTED)).toBe('2026-11-14')
    // UTC 11월 14일 15:30 = 한국 11월 15일 00:30
    expect(countDayOf('2026-11-14T15:30:00.000Z')).toBe('2026-11-15')
    expect(countDayOf(null)).toBeNull()
    expect(countDayOf('어제')).toBeNull()
  })
})

describe('AC-17704.1 비트 처방(물품) · 남았을 수량', () => {
  const ha = item({ id: 'ha', bitCode: ' xh0201 ', lastCountedAt: COUNTED, qty: 4 })
  const rows = [
    row('2026-11-14', 'XH0201', 5), // 세기 날 — 빼지 않는다
    row('2026-11-15', 'xh0201', 1.2),
    row('2026-11-16', 'OTHER', 3), // 다른 코드
    row('2026-11-20', 'XH0201 ', 0.8),
    row('2026-11-21', 'XH0201', 9), // 마지막 올라온 날 뒤
  ]

  it('AC-17704.1: 마지막 세기 날 다음 날 ~ 마지막 올라온 날의 그 코드 총투여량 합(코드는 대소문자 · 공백 무시)', () => {
    expect(bitOut(ha, use(rows), UP)).toBe(2)
  })

  it('AC-17704.1: 세기 날은 한국 날짜로 — 한국 자정 넘어 센 물품은 그 날까지 빼지 않는다', () => {
    expect(bitOut({ ...ha, lastCountedAt: '2026-11-14T15:30:00.000Z' }, use(rows), UP)).toBe(0.8)
  })

  it('AC-17704.1: 이어지지 않음 · 숨김 · 세기 날 없음은 null, 올라온 날이 없거나 세기 날 뒤가 없으면 0', () => {
    expect(bitOut({ ...ha, bitCode: null }, use(rows), UP)).toBeNull()
    expect(bitOut({ ...ha, hidden: true }, use(rows), UP)).toBeNull()
    expect(bitOut({ ...ha, lastCountedAt: null }, use(rows), UP)).toBeNull()
    expect(bitOut(ha, use(rows), null)).toBe(0)
    expect(bitOut(ha, use(rows), '2026-11-14')).toBe(0)
  })

  it('AC-17704.1: 소수 더하기 오차는 남기지 않는다(0.1 + 0.2 = 0.3)', () => {
    expect(bitOut(ha, use([row('2026-11-15', 'XH0201', 0.1), row('2026-11-16', 'XH0201', 0.2)]), UP)).toBe(0.3)
  })

  it('AC-17704.1: 남았을 수량 = 지금 수량 − 비트 처방을 버림, 0 아래면 0. 비트 처방이 없으면(null) 지금 수량 그대로', () => {
    expect(leftQty(26, 3.4)).toBe(22)
    expect(leftQty(4, 2)).toBe(2)
    expect(leftQty(3, 5)).toBe(0)
    expect(leftQty(-2, 0)).toBe(0)
    expect(leftQty(5, 1.0000000000000002)).toBe(4) // 아주 작은 오차로 하나 덜 세지 않는다
    expect(leftQty(7, null)).toBe(7)
    expect(leftQty(-2, null)).toBe(-2)
  })

  it('AC-17704.3: withLeft는 수량만 남았을 수량으로 바꾼 사본이다(받은 물품은 그대로)', () => {
    const items = [item({ id: 'a', qty: 26 }), item({ id: 'b', qty: 40 }), item({ id: 'c', qty: 3 })]
    const outs = new Map<string, number | null>([
      ['a', 3.4],
      ['b', null],
    ])
    const left = withLeft(items, outs)
    expect(left.map((it) => [it.id, it.qty])).toEqual([
      ['a', 22],
      ['b', 40],
      ['c', 3],
    ])
    expect(items[0]!.qty).toBe(26)
    expect(left[0]).not.toBe(items[0])
  })
})

describe('AC-17704.1 목록 · 챙길 것 · 세기가 읽는 기간과 물품마다 비트 처방', () => {
  it('AC-17704.6: 이어진 물품이 없으면 읽지 않는다(null)', () => {
    expect(listRange([item({ id: 'a', lastCountedAt: COUNTED }), item({ id: 'b', bitCode: 'X', hidden: true, lastCountedAt: COUNTED })], TODAY)).toBeNull()
  })

  it('AC-17704.1: 이어진 물품의 가장 이른 마지막 세기 날 다음 날 ~ 오늘', () => {
    const items = [
      item({ id: 'a', bitCode: 'A', lastCountedAt: COUNTED }),
      item({ id: 'b', bitCode: 'B', lastCountedAt: '2026-11-07T01:00:00.000Z' }),
      item({ id: 'c', lastCountedAt: '2026-01-02T01:00:00.000Z' }), // 이어지지 않은 물품은 보지 않는다
    ]
    expect(listRange(items, TODAY)).toEqual({ from: '2026-11-08', to: TODAY })
  })

  it('AC-17704.1: 400일 넘으면 오늘에서 399일 앞부터, 센 물품이 없어도 같은 범위, 오늘 센 물품뿐이면 오늘만', () => {
    expect(BIT_READ_DAYS).toBe(400)
    expect(listRange([item({ id: 'a', bitCode: 'A', lastCountedAt: '2024-01-02T01:00:00.000Z' })], TODAY)).toEqual({ from: '2025-10-18', to: TODAY })
    expect(listRange([item({ id: 'a', bitCode: 'A' })], TODAY)).toEqual({ from: '2025-10-18', to: TODAY })
    expect(listRange([item({ id: 'a', bitCode: 'A', lastCountedAt: '2026-11-21T01:00:00.000Z' })], TODAY)).toEqual({ from: TODAY, to: TODAY })
  })

  it('AC-17704.1·AC-17704.2: itemOuts는 마지막 올라온 날과 물품마다 비트 처방을 준다', () => {
    const items = [
      item({ id: 'ha', bitCode: 'XH0201', lastCountedAt: COUNTED }),
      item({ id: 'syr' }),
      item({ id: 'new', bitCode: 'NEW' }), // 센 적 없음
      item({ id: 'zero', bitCode: 'ZERO', lastCountedAt: COUNTED }),
    ]
    const got = itemOuts(items, use([row('2026-11-15', 'XH0201', 2), row('2026-11-16', 'NEW', 1)], days('2026-11-08', UP)))
    expect(got.lastUp).toBe(UP)
    expect([...got.outs]).toEqual([
      ['ha', 2],
      ['syr', null],
      ['new', null],
      ['zero', 0],
    ])
  })

  it('AC-17704.2: itemOuts에 올라온 날 목록(400일)을 따로 주면 마지막 올라온 날은 거기서 찾고, 세기 날보다 앞이면 비트 처방은 0이다', () => {
    const got = itemOuts([item({ id: 'ha', bitCode: 'XH0201', lastCountedAt: `${TODAY}T01:00:00.000Z` })], use([], []), days('2026-11-08', UP))
    expect(got.lastUp).toBe(UP)
    expect([...got.outs]).toEqual([['ha', 0]])
  })

  it('AC-17703.4: 못 읽었으면 마지막 올라온 날 없음 · 물품마다 null', () => {
    const got = itemOuts([item({ id: 'ha', bitCode: 'XH0201', lastCountedAt: COUNTED })], 'failed')
    expect(got.lastUp).toBeNull()
    expect([...got.outs]).toEqual([['ha', null]])
  })
})

describe('AC-17704.5 달별 비트 처방 · ▲', () => {
  const ha = item({ id: 'ha', bitCode: 'XH0201' })
  const iv = (from: string, to: string, month = '2026-11') => ({ itemId: 'ha', from, to, month, used: 0, missing: false })
  const intervals = [iv('2026-10-24', '2026-10-31', '2026-10'), iv('2026-10-31', '2026-11-07'), iv('2026-11-07', '2026-11-14'), { ...iv('2026-11-07', '2026-11-14'), itemId: 'other' }]
  const rows = [
    row('2026-10-31', 'XH0201', 50), // 10월에 끝난 기간(그리고 11월 기간의 첫날 = 지난 세기 날)
    row('2026-11-01', 'xh0201', 2),
    row('2026-11-07', 'XH0201', 3),
    row('2026-11-08', 'XH0201', 1.5),
    row('2026-11-14', 'XH0201', 4),
    row('2026-11-15', 'XH0201', 9), // 기간 밖
  ]

  it('AC-17704.5: 그 달에 끝난 쓴 양 기간들의 (지난 세기 다음 날 ~ 이번 세기 날) 총투여량 합', () => {
    expect(monthRx(ha, intervals, '2026-11', use(rows))).toBe(10.5)
    expect(monthRx(ha, intervals, '2026-10', use(rows))).toBe(50)
  })

  it('AC-17704.5: 그 기간에 올라오지 않은 날이 있으면 null', () => {
    const up = days('2026-10-01', UP).filter((d) => d !== '2026-11-03')
    expect(monthRx(ha, intervals, '2026-11', use(rows, up))).toBeNull()
  })

  it('AC-17704.5: 그 달에 끝난 기간이 없거나 이어지지 않은 물품이면 null', () => {
    expect(monthRx(ha, intervals, '2026-09', use(rows))).toBeNull()
    expect(monthRx({ ...ha, bitCode: null }, intervals, '2026-11', use(rows))).toBeNull()
  })

  it('AC-17704.5: ▲ = 쓴 양이 처방보다 1 이상 많을 때, 차이가 처방의 10% 이상이면 노랑(warn)', () => {
    expect(rxGap(14, 13)).toEqual({ diff: 1, warn: false })
    expect(rxGap(8, 6.2)).toEqual({ diff: 1.8, warn: true })
    expect(rxGap(11, 10)).toEqual({ diff: 1, warn: true })
    expect(rxGap(5, 0)).toEqual({ diff: 5, warn: true })
    expect(rxGap(13.5, 13)).toBeNull()
    expect(rxGap(12, 13)).toBeNull()
    expect(rxGap(null, 3)).toBeNull()
    expect(rxGap(3, null)).toBeNull()
  })
})

describe('AC-17705.2·AC-17705.3 소모량 칸: 일 14 · 주 8(월~일) · 월 6, 앞 · 뒤', () => {
  it('AC-17705.2: 일 = 마지막 올라온 날로 끝나는 14일, 칸마다 하루', () => {
    const cols = periodCols('day', UP, 0)
    expect(cols).toHaveLength(14)
    expect(cols[0]).toEqual({ from: '2026-11-07', to: '2026-11-07' })
    expect(cols[13]).toEqual({ from: UP, to: UP })
  })

  it('AC-17705.2: 주 = 월~일 8주, 끝 주는 마지막 올라온 날까지', () => {
    const cols = periodCols('week', UP, 0)
    expect(cols).toHaveLength(8)
    expect(cols[0]).toEqual({ from: '2026-09-28', to: '2026-10-04' })
    expect(cols[6]).toEqual({ from: '2026-11-09', to: '2026-11-15' })
    expect(cols[7]).toEqual({ from: '2026-11-16', to: UP })
  })

  it('AC-17705.2: 월 = 6달, 끝 달은 마지막 올라온 날까지', () => {
    const cols = periodCols('month', UP, 0)
    expect(cols.map((c) => [c.from, c.to])).toEqual([
      ['2026-06-01', '2026-06-30'],
      ['2026-07-01', '2026-07-31'],
      ['2026-08-01', '2026-08-31'],
      ['2026-09-01', '2026-09-30'],
      ['2026-10-01', '2026-10-31'],
      ['2026-11-01', UP],
    ])
  })

  it('AC-17705.3: 앞으로 한 번 = 같은 길이만큼 앞 기간(끝 주 · 끝 달도 다 찬 기간)', () => {
    expect(periodCols('day', UP, 1).map((c) => c.from)).toEqual(days('2026-10-24', '2026-11-06'))
    const weeks = periodCols('week', UP, 1)
    expect(weeks[0]).toEqual({ from: '2026-08-03', to: '2026-08-09' })
    expect(weeks[7]).toEqual({ from: '2026-09-21', to: '2026-09-27' })
    const months = periodCols('month', UP, 1)
    expect(months[0]).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(months[5]).toEqual({ from: '2026-05-01', to: '2026-05-31' })
    expect(periodCols('month', UP, 2)[0]).toEqual({ from: '2025-06-01', to: '2025-06-30' })
  })

  it('AC-17705.6: 바로 앞 같은 길이 기간 = 보이는 날 수만큼 바로 앞, 읽을 기간 = 앞 기간 첫날 ~ 보이는 끝 날(400일 안)', () => {
    const cols = periodCols('day', UP, 0)
    expect(prevSpan(cols)).toEqual({ from: '2026-10-24', to: '2026-11-06' })
    expect(readSpan(cols)).toEqual({ from: '2026-10-24', to: UP })
    // 6월 1일 ~ 11월 20일 = 173일
    const months = periodCols('month', UP, 0)
    expect(prevSpan(months)).toEqual({ from: '2025-12-10', to: '2026-05-31' })
    for (const unit of ['day', 'week', 'month'] as const) {
      for (const back of [0, 1, 5]) {
        const span = readSpan(periodCols(unit, '2026-03-31', back))
        expect(eachDay(span).length, `${unit} ${back}`).toBeLessThanOrEqual(BIT_READ_DAYS)
      }
    }
  })
})

describe('AC-17705.2·AC-17705.4·AC-17705.5 소모량 표', () => {
  const ha = item({ id: 'ha', bitCode: 'XH0201' })
  const lido = item({ id: 'lido', bitCode: ' lido20' })
  const cols = periodCols('day', UP, 0) // 11/7 ~ 11/20
  const rows = [
    row('2026-11-09', 'XH0201', 2),
    row('2026-11-12', 'XH0201', 3),
    row('2026-11-13', 'xh0201', 2),
    row('2026-11-07', 'LIDO20', 0.2),
    row('2026-11-12', 'LIDO20', 0.4),
    row('2026-11-12', 'LIDO20 ', 0.2), // 같은 날 같은 코드가 둘로 와도 더한다
    row('2026-11-01', 'XH0201', 4), // 앞 기간
    row('2026-10-24', 'LIDO20', 1),
  ]

  it('AC-17705.2·AC-17705.5: 칸 값은 그 칸 날들의 총투여량 합, 합계 · 줄 최댓값 · 앞 기간 합', () => {
    const table = periodTable([ha, lido], use(rows), cols)
    expect(table.missing).toEqual(Array(14).fill(false))
    const [h, l] = table.rows
    expect(h!.values).toEqual([0, 0, 2, 0, 0, 3, 2, 0, 0, 0, 0, 0, 0, 0])
    expect(h!.total).toBe(7)
    expect(h!.max).toBe(3)
    expect(h!.prev).toBe(4)
    expect(l!.values[0]).toBe(0.2)
    expect(l!.values[5]).toBe(0.6)
    expect(l!.total).toBe(0.8)
    expect(l!.max).toBe(0.6)
    expect(l!.prev).toBe(1)
    expect(table.prevMissing).toBe(false)
  })

  it('AC-17705.4: 칸 날 가운데 올라오지 않은 날이 있으면 그 칸은 모두 null, 합계 · 최댓값은 아는 칸만', () => {
    const up = days('2026-10-01', UP).filter((d) => d !== '2026-11-12')
    const table = periodTable([ha, lido], use(rows, up), cols)
    expect(table.missing[5]).toBe(true)
    expect(table.missing.filter(Boolean)).toHaveLength(1)
    expect(table.rows[0]!.values[5]).toBeNull()
    expect(table.rows[1]!.values[5]).toBeNull()
    expect(table.rows[0]!.total).toBe(4)
    expect(table.rows[0]!.max).toBe(2)
  })

  it('AC-17705.4: 주 칸은 그 주 하루라도 빠지면 빈 칸이고, 앞 기간에 빠진 날이 있으면 prevMissing', () => {
    const weeks = periodCols('week', UP, 0)
    const up = days('2026-09-01', UP).filter((d) => d !== '2026-10-07' && d !== '2026-08-20')
    const table = periodTable([ha], use(rows, up), weeks)
    expect(table.missing).toEqual([false, true, false, false, false, false, false, false])
    expect(table.prevMissing).toBe(true)
  })
})

describe('AC-17705.6 카드 셋 고르기', () => {
  const t = (rows: { id: string; total: number; prev: number }[], prevMissing = false) => ({
    missing: [],
    prevMissing,
    rows: rows.map((r) => ({ item: { id: r.id }, values: [], total: r.total, max: 0, prev: r.prev })),
  })

  it('AC-17705.6: 가장 많이 쓴 것 = 합계가 가장 큰 물품(같으면 앞 줄), 모두 0이면 null', () => {
    expect(periodCards(t([{ id: 'a', total: 8, prev: 0 }, { id: 'b', total: 15, prev: 0 }, { id: 'c', total: 15, prev: 0 }])).top?.item.id).toBe('b')
    expect(periodCards(t([{ id: 'a', total: 0, prev: 3 }])).top).toBeNull()
  })

  it('AC-17705.6: 앞 기간보다 가장 는 것 = 는 양 ÷ max(앞 기간 양, 3)이 가장 큰 물품', () => {
    const cards = periodCards(
      t([
        { id: 'a', total: 8, prev: 5 }, // 3 ÷ 5 = 0.6
        { id: 'b', total: 2, prev: 0 }, // 2 ÷ 3 = 0.67
        { id: 'c', total: 30, prev: 20 }, // 10 ÷ 20 = 0.5
        { id: 'd', total: 1, prev: 4 }, // 줆
      ]),
    )
    expect(cards.rise).toEqual({ item: { id: 'b' }, diff: 2, prev: 0 })
  })

  it('AC-17705.6: 는 것이 없으면 null, 앞 기간에 빠진 날이 있으면 missing', () => {
    expect(periodCards(t([{ id: 'a', total: 3, prev: 3 }, { id: 'b', total: 1, prev: 4 }])).rise).toBeNull()
    expect(periodCards(t([{ id: 'a', total: 9, prev: 3 }], true)).rise).toBe('missing')
  })

  it('AC-17705.6: 비트 코드가 이어진 물품 수와 이어지지 않은 숨기지 않은 물품 수', () => {
    const items = [
      item({ id: 'a', bitCode: 'A' }),
      item({ id: 'b', bitCode: 'B' }),
      item({ id: 'c' }),
      item({ id: 'd', hidden: true }),
      item({ id: 'e', bitCode: 'E', hidden: true }),
    ]
    expect(linkCounts(items)).toEqual({ linked: 2, rest: 1 })
  })
})

describe('AC-17704.1 숫자 글(formatQty)', () => {
  it('AC-17704.1: 소수 둘째 자리까지(버림), 끝 0은 떼고, 천 단위 쉼표', () => {
    expect(formatQty(3.4)).toBe('3.4')
    expect(formatQty(2)).toBe('2')
    expect(formatQty(0)).toBe('0')
    expect(formatQty(0.6000000000000001)).toBe('0.6')
    expect(formatQty(0.29)).toBe('0.29')
    expect(formatQty(3.456)).toBe('3.45')
    expect(formatQty(10.1)).toBe('10.1')
    expect(formatQty(1234.5)).toBe('1,234.5')
    expect(formatQty(1234567)).toBe('1,234,567')
    expect(formatQty(-3.4)).toBe(`${MINUS}3.4`)
  })
})
