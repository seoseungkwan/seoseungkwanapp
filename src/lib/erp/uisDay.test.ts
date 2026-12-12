import { describe, expect, it } from 'vitest'
import type { ErpUisRead } from '@/types/erp'
import { dayOf, fullReads, type ReadOf } from './uis.test.data'
import { mergeReads, UIS_CODES_LIMIT, uisCodes, uisDays } from './uisDay'

// 읽은 엑셀 숫자 → 날마다 묶음 · [엑셀 더 넣기] · 설정 화면 코드 목록(specs/erp-tab design.md 5절). 숫자는 모두 지은 값

const D7 = '2026-12-07'
const D8 = '2026-12-08'
const rx = (date: string, rows: ReadOf<'rx'>['rows']): ErpUisRead => ({ kind: 'rx', date, rows, sum: null, columns: [] })

describe('AC-11407.2 uisDays — 날짜 차례로 하루에 종류마다 하나', () => {
  it('AC-11407.2: 넣은 차례와 상관없이 날짜 차례, 그날 있는 종류만', () => {
    const late = fullReads(D8)
    const early = fullReads(D7)
    expect(uisDays([late.rx, early.income, late.income, early.rsvPatients])).toEqual([
      { date: D7, reads: { income: early.income, rsvPatients: early.rsvPatients } },
      { date: D8, reads: { rx: late.rx, income: late.income } },
    ])
  })

  it('AC-11407.2: 여섯 엑셀이 다 있는 하루 · 빈 목록', () => {
    expect(uisDays(Object.values(fullReads(D7)))).toEqual([dayOf({}, D7)])
    expect(uisDays([])).toEqual([])
  })
})

describe('AC-11406.5 mergeReads — 나중에 [엑셀 더 넣기]', () => {
  it('AC-11406.5: 같은 날 같은 종류는 새것으로 바뀌고 나머지는 남는다', () => {
    const { income, rx: rx7 } = fullReads(D7)
    const newer: ErpUisRead = { ...income, card: 1 }
    const other = fullReads(D8).income
    expect(uisDays(mergeReads([income, rx7], [newer, other]))).toEqual([
      { date: D7, reads: { income: newer, rx: rx7 } },
      { date: D8, reads: { income: other } },
    ])
  })

  it('AC-11406.5: 받은 목록은 바꾸지 않고, 합친 목록에 같은 날 같은 종류가 둘이 되지 않는다', () => {
    const { income } = fullReads(D7)
    const old = [income]
    const merged = mergeReads(old, [{ ...income, card: 1 }])
    expect(old).toEqual([income])
    expect(merged).toHaveLength(1)
    expect(mergeReads(old, [])).toEqual(old)
  })
})

describe('AC-11407.4 uisCodes — 설정 화면이 고를 코드 목록', () => {
  it('AC-11407.4: 여러 날 처방통계의 코드마다 이름 · 총투여량 합 · 총액 합, 총액 큰 차례(같으면 코드 글자 차례)', () => {
    const reads = [
      rx(D7, [
        { code: 'B1', name: null, qty: 0.1, amount: 500 },
        { code: 'C1', name: '이름 씨', qty: 1, amount: 900 },
      ]),
      fullReads(D7).income,
      rx(D8, [
        { code: 'A1', name: '이름 가', qty: 1, amount: 500 },
        { code: 'B1', name: '이름 비', qty: 0.2, amount: 0 },
        { code: 'C1', name: '다른 이름', qty: 2, amount: 100 },
      ]),
    ]
    expect(uisCodes(reads)).toEqual([
      { code: 'C1', name: '이름 씨', qty: 3, amount: 1000 },
      { code: 'A1', name: '이름 가', qty: 1, amount: 500 },
      { code: 'B1', name: '이름 비', qty: 0.3, amount: 500 },
    ])
  })

  it('AC-11407.4: 처방통계를 넣지 않았으면 빈 목록, 코드는 총액 큰 것부터 2,000개까지', () => {
    expect(uisCodes([fullReads(D7).income])).toEqual([])
    const many = Array.from({ length: 2_100 }, (_, i) => ({ code: `C${String(i).padStart(4, '0')}`, name: null, qty: 1, amount: i }))
    const list = uisCodes([rx(D7, many)])
    expect(UIS_CODES_LIMIT).toBe(2_000)
    expect(list).toHaveLength(2_000)
    expect([list[0].code, list.at(-1)?.code]).toEqual(['C2099', 'C0100'])
  })
})
