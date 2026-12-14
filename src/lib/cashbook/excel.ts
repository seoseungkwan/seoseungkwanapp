import * as XLSX from 'xlsx'
import type { BookRow, CareRow, MonthSum } from '@/types/cashbook'
import { SOURCE_TEXT } from './book'
import { careTotals, noPay } from './care'
import { dayName, monthName, monthShort, ratioOf, spanText, won } from './format'
import { incomeRows } from './month'

// 엑셀로 받기 (spec cashbook REQ-13512). 화면이 셈한 값을 그대로 시트 셋에 옮긴다. 글은 글자 칸이라 수식이 되지 않고, 모르는 값은 '–'다

/** rows = bookRows() 전부(거르지 않은 것), care = careRows() · 치료 자료를 못 읽었으면 null */
export type CashbookFile = { month: string; sum: MonthSum; rows: readonly BookRow[]; care: readonly CareRow[] | null }
type Cell = string | null | XLSX.CellObject

const UNKNOWN = '–'
const number = (v: number, z: string): XLSX.CellObject => ({ t: 'n', v, z })
const money = (v: number | null): Cell => (v === null ? UNKNOWN : number(v, '#,##0'))
const percent = (tenths: number | null): Cell => (tenths === null ? UNKNOWN : number(tenths / 1000, '0.0%'))
const share = (part: number | null, whole: number | null): Cell => percent(part === null || whole === null ? null : ratioOf(part, whole))

function homeRows({ month, sum }: CashbookFile): Cell[][] {
  const until = sum.salesUntil === null ? '이번 달 매출이 아직 없어요.' : `${dayName(sum.salesUntil)}까지 들어온 매출이에요.`
  const notes = [sum.current ? `${monthShort(month)}은 아직 안 끝났어요. ${until}` : '', sum.salesHole === null ? '' : `${spanText(sum.salesHole)} 매출이 없어요.`]
  const whole = sum.salesHole === null ? sum.sales : null // 덜 찬 매출로 나눈 비율은 틀린 숫자다
  return [
    [`수입지출 ${monthName(month)} · 금액 단위 원`],
    [notes.filter(Boolean).join(' ') || null],
    ['들어온 돈', money(sum.income)],
    ['나간 돈', money(sum.out)],
    ['남은 돈', money(sum.left)],
    ['재료비 비율', percent(sum.ratio)],
    [],
    ['어디에 썼나', '금액(원)', '매출에서'],
    ...sum.costs.map((c): Cell[] => [c.item, c.amount === null ? '아직 없음' : money(c.amount), share(c.amount, whole)]),
    ['합계', money(sum.out), share(sum.out, whole)],
    [],
    [`${monthShort(month)}에 들어온 돈`, '금액(원)', '들어온 돈에서'],
    ...incomeRows(sum).map((r): Cell[] => [r.name, money(r.amount), share(r.amount, sum.income)]),
    ['합계', money(sum.income), share(sum.income, sum.income)],
  ]
}

// 뺀 줄은 금액 칸을 비우고 메모에 적는다. 엑셀에서 세로로 더해도 합계와 같게
function bookSheetRows({ sum, rows }: CashbookFile): Cell[][] {
  return [
    ['날짜', '항목', '내용', '들어온 돈(원)', '나간 돈(원)', '어디서 왔나', '메모'],
    ...rows.map((r): Cell[] => {
      const amount = (kind: BookRow['kind']) => (r.kind === kind && !r.skipped ? money(r.amount) : null)
      return [r.day, r.item, r.text, amount('in'), amount('out'), SOURCE_TEXT[r.source], r.skipped ? `장부에서 뺌 · ${won(r.amount)}원` : null]
    }),
    ['합계', null, null, money(sum.income), money(sum.out), null, null],
  ]
}

function careNote(r: CareRow): string | null {
  const notes = [
    r.over ? '목표 넘음' : '',
    r.uses === null ? '재료를 아직 안 적음' : r.uses.length === 0 ? '재료 없음' : '',
    r.priceMissing ? '단가 없는 재료가 있어요' : '',
    r.amountMissing ? '금액을 모르는 처방이 있어요' : '',
    r.pay === null ? '' : '1건 받는 돈을 직접 적음',
    noPay(r) ? '처방 금액이 0원이라 비율을 몰라요' : '',
  ]
  return notes.filter(Boolean).join(' · ') || null
}

function careSheetRows({ month, sum, care }: CashbookFile): Cell[][] {
  const head: Cell[] = ['치료', '건수', '받은 돈(원)', '1건 재료값(원)', '재료비(원)', '비율', '재료 빼고 남는 돈(원)', '메모']
  if (care === null) return [head, ['치료 자료를 불러오지 못했어요.']]
  if (care.length === 0) return [head, [`${monthShort(month)}에 보여 줄 치료가 없어요.`]]
  const totals = careTotals(care, sum.material)
  return [
    head,
    ...care.map((r): Cell[] => [r.name, number(r.count, '#,##0'), money(r.amount), money(r.one), money(r.cost), percent(r.ratio), money(r.rest), careNote(r)]),
    [],
    [`${monthShort(month)}에 산 재료비`, money(totals.bought)],
    ['치료에 들어간 재료값', money(totals.used)],
    ['치료로 설명 안 되는 돈', money(totals.gap)],
  ]
}

/** 엑셀 통: 한눈에 · 장부 · 치료별 재료비 */
export function cashbookBook(file: CashbookFile): XLSX.WorkBook {
  const book = XLSX.utils.book_new()
  const add = (name: string, rows: Cell[][], widths: number[]) => {
    const sheet = XLSX.utils.aoa_to_sheet(rows)
    sheet['!cols'] = widths.map((wch) => ({ wch }))
    XLSX.utils.book_append_sheet(book, sheet, name)
  }
  add('한눈에', homeRows(file), [26, 16, 14])
  add('장부', bookSheetRows(file), [12, 18, 34, 16, 16, 18, 30])
  add('치료별 재료비', careSheetRows(file), [26, 14, 16, 16, 16, 10, 22, 40])
  return book
}

/** [엑셀로 받기]: 그 PC에만 내려받는다. 서버로 보내지 않는다 */
export function downloadCashbook(file: CashbookFile): void {
  XLSX.writeFile(cashbookBook(file), `수입지출_${file.month}.xlsx`)
}
