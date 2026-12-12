import { describe, expect, it } from 'vitest'
import type { ErpUisFile, ErpUisRead } from '@/types/erp'
import { settleErpFiles } from './settle'

// 한 번에 넣은 엑셀 가운데 같은 날 같은 종류(specs/erp-tab AC-11406.5)

const DAY = '2026-11-23'
type Income = Extract<ErpUisRead, { kind: 'income' }>
type Rx = Extract<ErpUisRead, { kind: 'rx' }>

const income = (over: Partial<Income> = {}): Income => ({
  kind: 'income', date: DAY, total: 100, covered: 70, insurer: 60, received: 40, noncovered: 30, first: 2, again: 3, heads: 5, cash: 10, card: 30, columns: [], ...over,
})
const rx = (rows: Rx['rows'], over: Partial<Rx> = {}): Rx => ({ kind: 'rx', date: DAY, rows, sum: 300, columns: [], ...over })
const read = (r: ErpUisRead): ErpUisFile => ({ status: 'read', read: r })
const twice = (kind: ErpUisRead['kind'], date = DAY): ErpUisFile => ({ status: 'refused', code: 'E-UIS-TWICE', kind, span: { from: date, to: date } })

describe('AC-11406.5 settleErpFiles — 같은 날 같은 종류 둘', () => {
  it('AC-11406.5: 숫자가 모두 같으면 첫 것만 쓰고 나머지는 same(차례 그대로)', () => {
    expect(settleErpFiles([read(income()), read(rx([])), read(income()), read(income())])).toEqual([
      read(income()),
      read(rx([])),
      { status: 'same', kind: 'income', date: DAY },
      { status: 'same', kind: 'income', date: DAY },
    ])
  })

  it('AC-11406.5: 숫자 하나라도 다르면(빈칸 포함) 그 날 그 종류 모두 E-UIS-TWICE', () => {
    expect(settleErpFiles([read(income()), read(income()), read(income({ card: 31 }))])).toEqual([twice('income'), twice('income'), twice('income')])
    expect(settleErpFiles([read(income()), read(income({ cash: null }))])).toEqual([twice('income'), twice('income')])
  })

  it('AC-11406.5: 처방은 줄 차례가 달라도 코드마다 양 · 액이 같으면 같은 엑셀, 양이 다르면 다른 엑셀', () => {
    const a = { code: 'A1', name: '가', qty: 1, amount: 100 }
    const b = { code: 'B1', name: '나', qty: 0.5, amount: 200 }
    expect(settleErpFiles([read(rx([a, b])), read(rx([b, a]))])).toEqual([read(rx([a, b])), { status: 'same', kind: 'rx', date: DAY }])
    expect(settleErpFiles([read(rx([a, b])), read(rx([a, { ...b, qty: 0.6 }]))])).toEqual([twice('rx'), twice('rx')])
    expect(settleErpFiles([read(rx([a, b])), read(rx([a, b], { sum: 301 }))])).toEqual([twice('rx'), twice('rx')])
  })

  it('AC-11406.5: 환자별 표도 나이 띠 숫자까지 견준다', () => {
    const bands = Array.from({ length: 10 }, () => ({ fresh: 0, rest: 1 }))
    const people = (n: number): ErpUisRead => ({ kind: 'visitPatients', date: DAY, rows: 10, fresh: 0, bands: bands.map((b, i) => (i === 3 ? { ...b, rest: n } : b)), noAge: 0, columns: [] })
    expect(settleErpFiles([read(people(1)), read(people(1))])[1]).toEqual({ status: 'same', kind: 'visitPatients', date: DAY })
    expect(settleErpFiles([read(people(1)), read(people(2))])).toEqual([twice('visitPatients'), twice('visitPatients')])
  })

  it('AC-11406.5: 날이 다르거나 종류가 다르면 그대로, 받지 않은 파일도 그대로', () => {
    const refused: ErpUisFile = { status: 'refused', code: 'E-UIS-KIND', kind: null, span: null }
    const files = [read(income()), refused, read(income({ date: '2026-11-24' })), read(rx([])), refused]
    expect(settleErpFiles(files)).toEqual(files)
  })
})
