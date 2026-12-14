import { addMonths, compareYmd, eachDay, monthOf, monthRange } from '@/lib/analytics/dates'
import { dayRevenue } from '@/lib/revenue/summary'
import type { CashData, CashDay, MonthSum } from '@/types/cashbook'
import { bookRows } from './book'
import { ratioOf } from './format'
import { MATERIAL_ITEM, STAFF_ITEM } from './items'

// 달 합계 · 비율 · 빠진 것 · 앞 달과 견주기 (spec cashbook REQ-13506, design.md 5절 · 7절). 모르는 값은 0이 아니라 null이다

const CHART_MONTHS = 6
const SALES_GAP_DAYS = 4 // 이보다 오래 매출 줄이 없으면 덜 찬 매출(비트는 쉬는 날도 줄이 있다)

/** 그날 나눔 셋. 모르는 칸이 있거나 음수거나 합이 그날 매출보다 크면 나눔을 모르는 날이다(lib/revenue/summary splitDay와 같은 뜻) */
function splitOf(day: CashDay, revenue: number) {
  const { noncovered, copay, insurer } = day
  if (noncovered === null || copay === null || insurer === null) return null
  if (noncovered < 0 || copay < 0 || insurer < 0 || noncovered + copay + insurer > revenue) return null
  return { noncovered, copay, insurer }
}

/** from~to에서 매출을 모르는 날이 SALES_GAP_DAYS보다 오래 이어진 첫 자리. 매출은 31일씩 나눠 저장돼 달 앞이나 가운데만 빌 수도 있다 */
function holeOf(known: ReadonlySet<string>, from: string, to: string): MonthSum['salesHole'] {
  let run: string[] = []
  for (const date of eachDay({ from, to })) {
    if (!known.has(date)) run.push(date)
    else if (run.length > SALES_GAP_DAYS) break
    else run = []
  }
  return run.length > SALES_GAP_DAYS ? { from: run[0], to: run[run.length - 1] } : null
}

/** 한 달 합계. 장부 줄(bookRows)에서 뺀 줄을 빼고 세므로 장부 화면의 합과 늘 같다 */
export function monthSum(data: CashData, month: string, today: string): MonthSum {
  const current = month >= monthOf(today)
  const split = { noncovered: 0, copay: 0, insurer: 0, rest: 0 }
  let sales: number | null = null
  let salesUntil: string | null = null
  const known = new Set<string>()
  for (const day of data.days) {
    const revenue = monthOf(day.date) === month ? dayRevenue(day) : null
    if (revenue === null) continue
    sales = (sales ?? 0) + revenue
    known.add(day.date)
    if (compareYmd(day.date, today) <= 0 && (salesUntil === null || compareYmd(day.date, salesUntil) > 0)) salesUntil = day.date
    const parts = splitOf(day, revenue) ?? { noncovered: 0, copay: 0, insurer: 0 }
    split.noncovered += parts.noncovered
    split.copay += parts.copay
    split.insurer += parts.insurer
    split.rest += revenue - parts.noncovered - parts.copay - parts.insurer
  }

  let other = 0
  let out = 0
  const byItem = new Map<string, number>()
  for (const row of bookRows(data, month)) {
    if (row.skipped || row.source === 'sales') continue
    if (row.kind === 'in') {
      other += row.amount
      continue
    }
    out += row.amount
    byItem.set(row.item, (byItem.get(row.item) ?? 0) + row.amount)
  }
  const range = monthRange(month)
  const salesHole = salesUntil === null ? null : holeOf(known, range.from, current ? salesUntil : range.to)
  const staffKnown = byItem.has(STAFF_ITEM)
  const material = byItem.get(MATERIAL_ITEM) ?? null
  const income = sales === null ? null : sales + other
  const costs: MonthSum['costs'] = [...byItem].map(([item, amount]) => ({ item, amount })).sort((a, b) => b.amount - a.amount)
  if (!staffKnown) costs.push({ item: STAFF_ITEM, amount: null })

  return {
    month,
    current,
    sales,
    salesUntil,
    salesHole,
    split,
    other,
    income,
    costs,
    out,
    staffKnown,
    material,
    left: current || !staffKnown || income === null || salesHole !== null ? null : income - out,
    ratio: sales === null || material === null || salesHole !== null ? null : ratioOf(material, sales),
  }
}

/** '들어온 돈' 나눔 표의 줄. 그 밖의 진료비는 0이면 없고, 매출을 모르면 진료비 줄은 null이다 */
export function incomeRows(sum: MonthSum): { name: string; amount: number | null }[] {
  const part = (amount: number) => (sum.sales === null ? null : amount)
  return [
    { name: '비급여', amount: part(sum.split.noncovered) },
    { name: '환자가 낸 급여 진료비', amount: part(sum.split.copay) },
    { name: '공단에서 받을 돈', amount: part(sum.split.insurer) },
    ...(sum.split.rest === 0 ? [] : [{ name: '그 밖의 진료비', amount: sum.split.rest }]),
    { name: '그 밖의 수입', amount: sum.other },
  ]
}

export type CashGap = 'current' | 'sales' | 'salesPart' | 'staff' | 'material'

/**
 * 띠에 쓸 빠진 것(design.md 7절 차례). 이번 달은 ['current', 'salesPart'?, 'staff'?]만 준다 — 매출이 아직 없는지는 sum.salesUntil === null로 본다.
 * 지난 달은 sales(하나도 없음) 또는 salesPart(salesHole이 있음) → staff → material(매출 · 급여가 있을 때만)
 */
export function gapsOf(sum: MonthSum, today: string): CashGap[] {
  const staff: CashGap[] = sum.staffKnown ? [] : ['staff']
  const part: CashGap[] = sum.salesHole === null ? [] : ['salesPart']
  if (sum.month >= monthOf(today)) return ['current', ...part, ...staff]
  const gaps: CashGap[] = []
  if (sum.sales === null || sum.salesUntil === null) gaps.push('sales')
  gaps.push(...part, ...staff)
  if (sum.sales !== null && sum.staffKnown && sum.material === null) gaps.push('material')
  return gaps
}

/** 그래프 여섯 달: 지난달까지. 그보다 앞 달을 고르면 그 달까지 */
export function chartMonths(selected: string, today: string): string[] {
  const last = addMonths(monthOf(today), -1)
  const end = selected < addMonths(last, 1 - CHART_MONTHS) ? selected : last
  return Array.from({ length: CHART_MONTHS }, (_, i) => addMonths(end, i + 1 - CHART_MONTHS))
}

/** 읽을 달 범위: 그래프 첫 달의 앞 달(견줄 달) ~ 이번 달 */
export const loadMonths = (selected: string, today: string): { from: string; to: string } => ({
  from: addMonths(chartMonths(selected, today)[0], -1),
  to: monthOf(today),
})

/** 앞 달과의 차이. null = 견주지 않는 칸. ratio는 보이는 숫자끼리 뺀 0.1%p 단위 정수, costs는 now.costs의 항목마다 */
export type MonthDiff = { income: number | null; out: number | null; left: number | null; ratio: number | null; costs: Record<string, number | null> }

const gap = (now: number | null, prev: number | null) => (now === null || prev === null ? null : now - prev)

/** 이번 달은 모두 null(AC-13506.3). 나간 돈은 두 달 모두 직원 급여가 있을 때만(AC-13506.6) */
export function diff(now: MonthSum, prev: MonthSum): MonthDiff {
  // 앞 달에 없던 항목은 그만큼 늘어난 돈이다. 다른 탭에서 오는 급여 · 재료비가 없거나 앞 달에 적은 돈이 하나도 없으면 안 적은 것이라 견주지 않는다
  const prevUsed = prev.costs.some((c) => c.amount !== null)
  const prevCost = (item: string) => {
    const found = prev.costs.find((c) => c.item === item)
    if (found) return found.amount
    return prevUsed && item !== STAFF_ITEM && item !== MATERIAL_ITEM ? 0 : null
  }
  const costs = Object.fromEntries(now.costs.map((c) => [c.item, now.current ? null : gap(c.amount, prevCost(c.item))]))
  if (now.current) return { income: null, out: null, left: null, ratio: null, costs }
  return {
    income: now.salesHole !== null || prev.salesHole !== null ? null : gap(now.income, prev.income),
    out: now.staffKnown && prev.staffKnown ? now.out - prev.out : null,
    left: gap(now.left, prev.left),
    ratio: gap(now.ratio, prev.ratio),
    costs,
  }
}
