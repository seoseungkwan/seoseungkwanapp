import * as XLSX from 'xlsx'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CashData } from '@/types/cashbook'
import { bookRows } from './book'
import { careRows, careTotals } from './care'
import { cashbookBook, downloadCashbook, type CashbookFile } from './excel'
import { SAMPLE_TODAY, sampleCodes, sampleData } from './fixture'
import { monthSum } from './month'

// 엑셀로 받기 (spec cashbook REQ-13512). 통을 파일 바이트로 썼다가 다시 읽어 칸을 본다. 내려받기는 writeFile만 흉내 낸다

vi.mock('xlsx', async (importOriginal) => ({ ...(await importOriginal<typeof import('xlsx')>()), writeFile: vi.fn() }))

afterEach(() => {
  vi.mocked(XLSX.writeFile).mockClear()
})

const NOV = '2026-11'
const file = (data: CashData = sampleData(), month = NOV): CashbookFile => ({
  month,
  sum: monthSum(data, month, SAMPLE_TODAY),
  rows: bookRows(data, month),
  care: careRows(month === NOV ? sampleCodes() : [], data),
})
type Cell = string | number | null
const read = (input: CashbookFile) => {
  const book = XLSX.read(XLSX.write(cashbookBook(input), { type: 'array', bookType: 'xlsx' }), { type: 'array' })
  return { names: book.SheetNames, sheet: (name: string) => XLSX.utils.sheet_to_json<Cell[]>(book.Sheets[name], { header: 1, defval: null }) }
}
const rowOf = (rows: Cell[][], head: string) => rows.find((r) => r[0] === head)

describe('엑셀로 받기', () => {
  it('AC-13512.1: 시트 셋이 있고 한눈에 합계가 화면과 같다', () => {
    const input = file()
    const { names, sheet } = read(input)
    expect(names).toEqual(['한눈에', '장부', '치료별 재료비'])
    const home = sheet('한눈에')
    expect(home[0][0]).toBe('수입지출 2026년 11월 · 금액 단위 원')
    expect(rowOf(home, '들어온 돈')?.[1]).toBe(input.sum.income)
    expect(rowOf(home, '나간 돈')?.[1]).toBe(input.sum.out)
    expect(rowOf(home, '남은 돈')?.[1]).toBe(input.sum.left)
    expect(rowOf(home, '재료비 비율')?.[1]).toBe((input.sum.ratio ?? 0) / 1000)
    for (const c of input.sum.costs) expect(rowOf(home, c.item)?.[1], c.item).toBe(c.amount)
    expect(home.filter((r) => r[0] === '합계').map((r) => r[1])).toEqual([input.sum.out, input.sum.income])
  })

  it('AC-13512.1: 장부는 화면과 같은 차례이고 뺀 줄은 금액 칸이 비어 세로 합이 합계와 같다', () => {
    const input = file()
    const rows = read(input).sheet('장부')
    expect(rows[0]).toEqual(['날짜', '항목', '내용', '들어온 돈(원)', '나간 돈(원)', '어디서 왔나', '메모'])
    const body = rows.slice(1, -1)
    expect(body.map((r) => [r[0], r[1], r[2]])).toEqual(input.rows.map((r) => [r.day, r.item, r.text]))
    const total = rows.at(-1) ?? []
    expect([total[0], total[3], total[4]]).toEqual(['합계', input.sum.income, input.sum.out])
    const add = (at: number) => body.reduce((sum, r) => sum + (typeof r[at] === 'number' ? r[at] : 0), 0)
    expect([add(3), add(4)]).toEqual([input.sum.income, input.sum.out])
    const skipped = body.filter((r) => r[6] !== null)
    expect(skipped).toHaveLength(input.rows.filter((r) => r.skipped).length)
    expect(skipped[0].slice(3, 5)).toEqual([null, null])
    expect(skipped[0][6]).toMatch(/^장부에서 뺌 · [\d,]+원$/)
  })

  it('AC-13512.1: 치료별 재료비 시트와 위 세 칸', () => {
    const input = file()
    const rows = read(input).sheet('치료별 재료비')
    expect(rows[0]).toEqual(['치료', '건수', '받은 돈(원)', '1건 재료값(원)', '재료비(원)', '비율', '재료 빼고 남는 돈(원)', '메모'])
    const care = input.care ?? []
    expect(rows.slice(1, 1 + care.length).map((r) => r.slice(0, 3))).toEqual(care.map((c) => [c.name, c.count, c.amount]))
    expect(rows[1].slice(3, 7)).toEqual([care[0].one, care[0].cost, (care[0].ratio ?? 0) / 1000, care[0].rest])
    expect(rows[1][7]).toBe('목표 넘음')
    expect(rows[care.length].slice(3, 7)).toEqual(['–', '–', '–', '–'])
    expect(rows[care.length][7]).toContain('재료를 아직 안 적음')
    expect(care.some((c) => c.priceMissing)).toBe(true)
    expect(rows[1 + care.findIndex((c) => c.priceMissing)][7]).toContain('단가 없는 재료가 있어요')
    expect(rows[1 + care.findIndex((c) => c.uses?.length === 0)][7]).toBe('재료 없음')
    const totals = careTotals(care, input.sum.material)
    expect(rowOf(rows, '11월에 산 재료비')?.[1]).toBe(totals.bought)
    expect(rowOf(rows, '치료에 들어간 재료값')?.[1]).toBe(totals.used)
    expect(rowOf(rows, '치료로 설명 안 되는 돈')?.[1]).toBe(totals.gap)
  })

  it('AC-13513.3: 1건 받는 돈을 직접 적은 치료와 처방 금액이 0원인 치료는 메모로 알린다', () => {
    const data = sampleData()
    data.cares = [{ id: 'sono', name: null, codes: null, pay: 70_000, hidden: false }]
    const codes = sampleCodes().map((c) => (c.code === 'COL01' ? { ...c, amount: 0 } : c))
    const rows = read({ ...file(data), care: careRows(codes, data) }).sheet('치료별 재료비')
    expect(rowOf(rows, '초음파 유도 주사')?.[7]).toContain('1건 받는 돈을 직접 적음')
    expect(rowOf(rows, '콜라겐 주사')?.slice(2)).toEqual([0, 62_000, 5_952_000, '–', '–', '처방 금액이 0원이라 비율을 몰라요'])
  })

  it("AC-13512.1: 모르는 값은 0이 아니라 '–'나 '아직 없음'으로 쓰고 이번 달은 안 끝났다고 적는다", () => {
    const input = file(sampleData(), '2026-12')
    const { sheet } = read(input)
    const home = sheet('한눈에')
    expect(home[1][0]).toBe('12월은 아직 안 끝났어요. 12월 13일까지 들어온 매출이에요.')
    expect(rowOf(home, '남은 돈')?.[1]).toBe('–')
    expect(rowOf(home, '직원 급여')?.[1]).toBe('아직 없음')
    expect(sheet('치료별 재료비')[1][0]).toBe('12월에 보여 줄 치료가 없어요.')
    expect(read({ ...input, care: null }).sheet('치료별 재료비')[1][0]).toBe('치료 자료를 불러오지 못했어요.')

    const part = read(file({ ...sampleData(), days: sampleData().days.filter((d) => d.date >= '2026-11-13') })).sheet('한눈에')
    expect(part[1][0]).toBe('11월 1일부터 11월 12일까지 매출이 없어요.') // AC-13506.7
    expect(rowOf(part, '월세')?.[2]).toBe('–')
    const none = read(file({ ...sampleData(), days: [] })).sheet('한눈에')
    for (const head of ['들어온 돈', '남은 돈', '재료비 비율', '비급여']) expect(rowOf(none, head)?.[1], head).toBe('–')
  })

  it('AC-13512.1: 적은 글이 수식 모양이어도 글자로만 들어간다', () => {
    const data = sampleData()
    data.lines.push({ id: 'x', day: '2026-11-30', kind: 'out', item: '그 밖의 지출', memo: '=1+1', amount: 10 })
    const cells = Object.values(cashbookBook(file(data)).Sheets['장부']) as XLSX.CellObject[]
    const cell = cells.find((c) => c.v === '=1+1')
    expect([cell?.t, cell?.f]).toEqual(['s', undefined])
  })

  it('AC-13512.1: 파일 이름은 수입지출_2026-11.xlsx이고 그 PC에만 내려받는다', () => {
    downloadCashbook(file())
    expect(XLSX.writeFile).toHaveBeenCalledTimes(1)
    expect(vi.mocked(XLSX.writeFile).mock.calls[0][1]).toBe('수입지출_2026-11.xlsx')
  })
})
