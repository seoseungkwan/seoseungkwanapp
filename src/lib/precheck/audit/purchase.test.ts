import { beforeAll, describe, expect, it } from 'vitest'
import { euckr } from '../../../../fixtures/precheck/make-fake-sam'
import type { PurchasePick } from '@/types/audit'
import type { Tables } from '@/types/precheck'
import { loadTables } from '@/workers/precheck/tables'
import { PURCHASE_HEAD, sheetBytes } from './fakeMonth.test.data'
import { addPurchase, readPurchase, type PurchaseFile } from './purchase'

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error(loaded.code)
  tables = loaded.value
}, 60_000)

type Cell = string | number
const read = (rows: Cell[][], pick: PurchasePick | null = null) => readPurchase(sheetBytes(rows), pick, tables)
function ok(result: ReturnType<typeof readPurchase>) {
  if (result?.state !== 'ok') throw new Error('칸을 못 찾았다')
  return result
}
const line = (date: Cell, code: Cell, qty: Cell, name = '가상영상주'): Cell[] => [date, code, name, '가상약품', qty, 99000]
function file(rows: Cell[][], name = '입고.xlsx', pick: PurchasePick | null = null): PurchaseFile {
  return { ...ok(read(rows, pick)), name }
}

describe('입고 엑셀 읽기', () => {
  it('AC-15305.2: 머리글에서 코드 · 이름 · 수량 · 날짜 칸을 찾고 합계 줄은 버린다', () => {
    const result = ok(read([['의약품 입고 조회'], [], PURCHASE_HEAD, line('2026-10-02', '645102953', '1,000'), line('2026.11.03', '645102953', 5), ['합계', '', '', '', 1005, 0]]))
    expect(result).toMatchObject({ count: 2, from: '2026-10-02', to: '2026-11-03', whole: false })
    expect(result.lines).toEqual([
      { key: '64510295', name: '가상영상주', cls: 'contrast', known: true, qty: 1000, day: '2026-10-02' },
      { key: '64510295', name: '가상영상주', cls: 'contrast', known: true, qty: 5, day: '2026-11-03' },
    ])
  })

  it('AC-15305.2: 엑셀 날짜 · 8자리 날짜 · 숫자로 저장된 코드(앞자리 0이 빠짐)를 읽는다. 옛 엑셀과 EUC-KR CSV도 된다', () => {
    const zero = Object.keys(tables.drugInfo.map).find((code) => code.startsWith('0'))!
    const rows = [PURCHASE_HEAD, line(46296, 8806451029588, 1), line(20261002, 645102953, 2), line('2026-10-03', Number(zero), 3)]
    for (const type of ['xlsx', 'biff8'] as const) {
      const result = ok(readPurchase(sheetBytes(rows, type), null, tables))
      expect(result.count).toBe(3) // 0으로 시작하는 약은 세 갈래가 아니어서 줄에서 빠지지만 읽은 줄이다
      expect(result.lines.map(({ key, day }) => [key, day])).toEqual([['64510295', '2026-10-01'], ['64510295', '2026-10-02']])
    }
    const csv = '거래일자,보험코드,품명,구입수량\r\n20261005,645102953,가상영상주,"1,200"'
    expect(ok(readPurchase(new Uint8Array(euckr(csv)), null, tables)).lines).toMatchObject([{ qty: 1200, day: '2026-10-05' }])
  })

  it('AC-15305.2: 칸을 못 찾으면 머리글을 내고, 사람이 고른 칸과 달로 읽는다', () => {
    const rows: Cell[][] = [['가상병원'], ['번호', '제품코드', '들어온 수', '업체'], [1, '645102953', 4, '가상약품'], [2, '642306741', 6, '가상약품']]
    expect(read(rows)).toEqual({ state: 'pick', unread: 0, sheet: 0, header: 1, heads: ['번호', '제품코드', '들어온 수', '업체'], found: { code: 1 } })
    const result = ok(read(rows, { sheet: 0, header: 1, cols: { code: 1, qty: 2 }, month: '2026-02' }))
    expect(result).toMatchObject({ count: 2, from: '2026-02-01', to: '2026-02-28', whole: true })
    // 이름 칸이 없으면 코드를 이름 자리에 보인다
    expect(result.lines.map(({ name, qty, day }) => [name, qty, day])).toEqual([['645102953', 4, '2026-02-01'], ['642306741', 6, '2026-02-01']])
    expect(read(rows, { sheet: 0, header: 1, cols: { code: 1, qty: 2 } })).toMatchObject({ state: 'pick', found: { code: 1, qty: 2 } })
  })

  it('AC-15305.2: 금액 · 단가는 수량이 아니고, 읽을 줄이 하나도 없으면 다시 고르게 한다. 못 여는 파일은 null이다', () => {
    expect(read([['입고일자', '제품코드', '입고수량금액', '입고단가'], ['2026-10-01', '645102953', 5000, 100]])).toMatchObject({ state: 'pick', found: { code: 1, date: 0 } })
    expect(read([PURCHASE_HEAD, line('지난달', '645102953', 5)])).toMatchObject({ state: 'pick', unread: 1 })
    expect(readPurchase(new Uint8Array(), null, tables)).toBeNull()
    expect(read([])).toBeNull()
  })

  it('AC-15305.2: 정한 단위가 붙은 수량과 한글 날짜도 읽는다', () => {
    const days = ['2026-10-05', '20261006', '2026년 10월 7일', '2026년 10월 08일', '2026. 10. 9.', '2026-10-10 09:30']
    const counts = ['5 앰플', '1,200개', '3EA', '-2 병', '4.5', '6 바이알']
    const result = ok(read([PURCHASE_HEAD, ...days.map((day, index) => line(day, '645102953', counts[index]))]))
    expect(result).toMatchObject({ count: 6, unread: 0 })
    expect(result.lines.map(({ day }) => day)).toEqual(['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10'])
    expect(result.lines.map(({ qty }) => qty)).toEqual([5, 1200, 3, -2, 4.5, 6])
  })

  it('AC-15305.2: 약 코드나 이름이 있는데 날짜나 수량을 못 읽은 줄은 몇 줄인지 센다. 합계 · 빈 줄은 세지 않는다', () => {
    // 두 자리 해는 월 · 일과 헷갈려 읽지 않는다: 잘못 읽으면 파일이 2010년부터 맡아 앞서 올린 파일이 빠진다
    const days = ['지난달', '2026-13-40', '26-10-05', '10/05/26', '26년 10월 2일', ''].map((day) => line(day, '645102953', 5))
    const counts = ['2 x 10', '5 10', '', '5만', '2천개', '10mg', '5ml', '10개입', '(5)'].map((qty) => line('2026-10-02', '645102953', qty))
    const named0 = line('언제', '', 5, '가상 이름만 있는 주')
    const none = [['', '', '합계', '', 16, 0], ['', '', '', '', '', '']]
    const result = ok(read([PURCHASE_HEAD, line('2026-10-02', '645102953', 1), ...days, ...counts, named0, ...none]))
    expect(result).toMatchObject({ count: 1, unread: 16, from: '2026-10-02', to: '2026-10-02' })
    // 코드 칸이 없는 파일은 이름으로 세고, 합계 줄은 뺀다
    const named = [['일자', '품명', '수량'], ['2026-10-02', '가상영상주', 1], ['언제', '가상영상주', 1], ['', '소 계', 2], ['', '총합계', 2]]
    expect(read(named, { sheet: 0, header: 0, cols: { date: 0, name: 1, qty: 2 } })).toMatchObject({ state: 'ok', count: 1, unread: 1 })
  })

  it('AC-15305.5: 반품(음수)은 산 것에서 뺀다', () => {
    expect(ok(read([PURCHASE_HEAD, line('2026-10-02', '645102953', 10), line('2026-10-09', '645102953', -3), line('2026-10-10', '645102953', '-1,000')])).lines.map(({ qty }) => qty)).toEqual([10, -3, -1000])
  })

  it('AC-15305.3: 코드가 약 표에 있으면 코드로만 정하고(세 갈래가 아니면 이름이 같아도 버림), 없으면 이름을 남긴다', () => {
    const result = ok(read([PURCHASE_HEAD, line('2026-10-02', '645100741', 1, '덱사메타손주'), line('2026-10-02', '999999999', 2, '리도카인 주'), line('2026-10-02', '', 3, '가상 소모품')]))
    expect(result.count).toBe(3)
    expect(result.lines).toEqual([
      { key: '999999999', name: '리도카인 주', cls: 'local_anesthetic', known: false, qty: 2, day: '2026-10-02' },
      { key: 'name:가상소모품', name: '가상 소모품', cls: null, known: false, qty: 3, day: '2026-10-02' },
    ])
  })
})

describe('겹치는 입고 파일', () => {
  const total = (files: PurchaseFile[]) => files.flatMap((item) => item.lines).reduce((sum, { qty }) => sum + qty, 0)
  const add = (files: PurchaseFile[], next: PurchaseFile) => {
    const result = addPurchase(files, next)
    if ('clash' in result) throw new Error('겹쳤다')
    return result
  }
  const oct = () => file([PURCHASE_HEAD, line('2026-10-01', '645102953', 10), line('2026-10-31', '645102953', 20)], '10월')
  const autumn = () => file([PURCHASE_HEAD, line('2026-09-01', '645102953', 1), line('2026-10-15', '645102953', 2), line('2026-11-30', '645102953', 4)], '가을')
  const whole = (month: string, qty = 7) => file([['제품코드', '들어온 수'], ['645102953', qty]], `달 ${month}`, { sheet: 0, header: 0, cols: { code: 0, qty: 1 }, month })

  it('AC-15305.5: 같은 파일을 다시 올려도 그대로고 겹쳤다고 알린다', () => {
    const once = add([], oct())
    expect(once.overlap).toBe(false)
    const twice = add(once.files, oct())
    expect([twice.files.length, total(twice.files), twice.overlap]).toEqual([1, 30, true])
  })

  it('AC-15305.5: 겹친 날짜는 나중에 올린 파일만 쓴다. 올린 차례를 바꾸면 남는 줄이 달라진다', () => {
    const late = add([autumn()], oct())
    expect([late.files.map((item) => item.name), total(late.files)]).toEqual([['가을', '10월'], 35])
    const early = add([oct()], autumn())
    expect([early.files.map((item) => item.name), total(early.files)]).toEqual([['가을'], 7])
  })

  it('AC-15305.5: 달을 고른 앞 파일은 새 파일이 그 달을 모두 덮을 때만 빠지고, 일부만 덮으면 새 파일을 받지 않는다', () => {
    expect(add([whole('2026-10')], autumn()).files.map((item) => item.name)).toEqual(['가을'])
    const part = file([PURCHASE_HEAD, line('2026-10-10', '645102953', 1), line('2026-11-20', '645102953', 1)], '일부')
    const before = [whole('2026-09'), whole('2026-10')]
    expect(addPurchase(before, part)).toEqual({ clash: before[1] })
    expect(addPurchase([whole('2026-09')], part)).toMatchObject({ overlap: false })
    expect(add([autumn()], whole('2026-10')).files.map((item) => total([item]))).toEqual([5, 7])
    expect(total(add([whole('2026-10', 3)], whole('2026-10')).files)).toBe(7)
  })
})
