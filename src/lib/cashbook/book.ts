import { compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { dayRevenue } from '@/lib/revenue/summary'
import type { BookRow, CashData, CashReceiptPart, CashSource } from '@/types/cashbook'
import { fixedAmount, payDate } from './fixed'
import { monthShort } from './format'
import { MATERIAL_ITEM, OFFICE_ITEM, SALES_ITEM, spendItem, STAFF_ITEM } from './items'

// 한 달 장부 줄 (spec cashbook REQ-13505, design.md 5절). 다른 탭 자료는 베껴 두지 않고 볼 때마다 여기서 줄로 만든다(ADR-084)

export type BookFilter = 'all' | 'in' | 'out' | 'mine'

/** 장부 '어디서 왔나' 글 */
export const SOURCE_TEXT: Record<CashSource, string> = {
  sales: '매출에서',
  staff: '직원 탭에서',
  inv: '재고 탭에서',
  sunap: '수납일지에서',
  fixed: '달마다 나가는 돈',
  own: '직접 적음',
}

/**
 * 최근 날짜부터, 같은 날은 들어온 돈 먼저. 그 안은 매출 · 직접(들어온 돈) · 급여 · 달마다 · 재고 · 수납일지 · 직접(나간 돈) 차례다.
 * 금액이 0인 줄은 만들지 않는다. 뺀 줄도 skipped로 들어 있으니 합계는 skipped를 빼고 센다. 매출 · 직접 적은 줄은 뺀 줄 표에 있어도 빠지지 않는다.
 * 직접 적은 줄의 내용이 비면 text는 '–'다(고치기 창은 lineId로 data.lines의 memo를 쓴다)
 */
export function bookRows(data: CashData, month: string): BookRow[] {
  const skips = new Set(data.skips.filter((s) => s.month === month).map((s) => s.key))
  const inMonth = ({ day }: { day: string }) => monthOf(day) === month
  const auto = (row: Pick<BookRow, 'key' | 'day' | 'item' | 'text' | 'amount' | 'source'>): BookRow => ({ ...row, kind: 'out', skipped: skips.has(row.key), lineId: null })

  const sales = data.days.map((d): BookRow => ({
    key: `sales:${d.date}`,
    day: d.date,
    kind: 'in',
    item: SALES_ITEM,
    text: '그날 진료 매출',
    amount: dayRevenue(d) ?? 0, // 모르는 날은 0원인 날처럼 줄이 없다
    source: 'sales',
    skipped: false,
    lineId: null,
  }))
  const own = data.lines.map((l): BookRow => ({
    key: `own:${l.id}`,
    day: l.day,
    kind: l.kind,
    item: l.item,
    text: l.memo || '–',
    amount: l.amount,
    source: 'own',
    skipped: false,
    lineId: l.id,
  }))
  const staff = data.pay
    .filter((p) => p.month === month)
    .map((p) => auto({ key: `pay:${month}`, day: monthRange(month).to, item: STAFF_ITEM, text: `${monthShort(month)} 급여 ${p.count}명`, amount: p.cost, source: 'staff' }))
  const fixed = data.fixed.map((f) =>
    auto({ key: `fix:${f.id}`, day: payDate(f.payDay, month), item: f.name, text: f.memo || `${monthShort(month)} ${f.name}`, amount: fixedAmount(f, month) ?? 0, source: 'fixed' }),
  )
  const receipts = data.receipts.flatMap((r) => {
    const part = (key: string, item: string, { amount, lines }: CashReceiptPart) =>
      auto({ key, day: r.day, item, text: `${r.vendor ? `${r.vendor} ` : ''}${lines}줄 · 거래명세서`, amount, source: 'inv' })
    return [part(`inv:${r.id}`, MATERIAL_ITEM, r.material), part(`inv:${r.id}:office`, OFFICE_ITEM, r.office)]
  })
  const spends = data.spends.map((s) => auto({ key: `sunap:${s.id}`, day: s.day, item: spendItem(s.memo), text: s.memo, amount: s.amount, source: 'sunap' }))

  const rows = [...sales, ...own.filter((r) => r.kind === 'in'), ...staff, ...fixed, ...receipts, ...spends, ...own.filter((r) => r.kind === 'out')]
  return rows.filter((r) => r.amount !== 0 && inMonth(r)).sort((a, b) => compareYmd(b.day, a.day)) // 안정 정렬이라 같은 날은 위 차례 그대로
}

/** 날마다 묶기(받은 차례 그대로). '최근 일곱 날'은 이 목록의 앞 일곱이다 */
export function rowsByDay(rows: readonly BookRow[]): { day: string; rows: BookRow[] }[] {
  const days: { day: string; rows: BookRow[] }[] = []
  for (const row of rows) {
    const last = days.at(-1)
    if (last?.day === row.day) last.rows.push(row)
    else days.push({ day: row.day, rows: [row] })
  }
  return days
}

export const filterRows = (rows: readonly BookRow[], filter: BookFilter): BookRow[] =>
  rows.filter((r) => filter === 'all' || (filter === 'mine' ? r.source === 'own' : r.kind === filter))
