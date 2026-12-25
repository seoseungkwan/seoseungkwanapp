import { eachDay } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow, RevenueDaysResult } from '@/types/revenue'
import type { DemoDb, DemoVisit, DemoWorld, Row, TableRule } from '../../types'
import { sumByCode, sumVisits } from '../../world'

// 매출: 도우미 `revenue.days` 답과 매출 표 셋(sales_days · sales_day_codes · sales_codes). 총진료비 = 청구액 + 비급여 + 급여 본인부담이고
// 날마다 처방 금액을 더하면 총진료비다. 저장 표도 이 답을 저장 함수에 넣은 것과 같은 줄이다

const ROW_KEYS = {
  visits: 'visits', newPatients: 'new_patients', returnVisits: 'return_visits', total: 'total', insurer: 'insurer', noncovered: 'noncovered',
  copay: 'copay', otherTotal: 'other_total', cash: 'cash', card: 'card', transfer: 'transfer', receivableIn: 'receivable_in',
  unconfirmed: 'unconfirmed', splitUnconfirmed: 'split_unconfirmed',
} as const satisfies Record<Exclude<keyof RevenueDayRow, 'date' | 'roughTotal'>, string>

/** 비급여는 본인이 낸 만큼만 센다(자동차보험 · 산재의 비급여는 청구액에 들어 있다) → 나눔 셋의 합이 총진료비이고 음수가 없다 */
const ownNoncovered = ({ patientPay, orders }: DemoVisit) => Math.min(patientPay, orders.reduce((sum, order) => sum + (order.covered ? 0 : order.amount), 0))

function dayRow(w: DemoWorld, date: string): RevenueDayRow {
  const visits = w.visitsOn(date)
  const sum = sumVisits(visits)
  const noncovered = visits.reduce((all, visit) => all + ownNoncovered(visit), 0)
  return {
    date,
    visits: sum.visits,
    newPatients: sum.new,
    returnVisits: sum.visits - sum.new,
    total: sum.total,
    insurer: sum.claim,
    noncovered,
    copay: sum.total - sum.claim - noncovered,
    otherTotal: 0,
    cash: sum.cash,
    card: sum.card,
    transfer: sum.transfer,
    receivableIn: 0,
    unconfirmed: false,
    splitUnconfirmed: false,
  }
}

/** 처방마다 건수(낸 줄 수 — 도우미가 세는 것과 같다)와 금액 */
const codesOn = (w: DemoWorld, date: string) => sumByCode(w.visitsOn(date)).sort((a, b) => (a.code < b.code ? -1 : 1))

export function revenueDays(w: DemoWorld, range: DateRange): RevenueDaysResult {
  const dates = eachDay(range)
  const codes = new Map<string, { code: string; name: string; count: number; amount: number }>()
  const dayCodes = dates.flatMap((date) =>
    codesOn(w, date).map(({ code, name, visits, amount }): [string, string, number, number, number] => {
      const known = codes.get(code) ?? { code, name, count: 0, amount: 0 }
      codes.set(code, { ...known, count: known.count + visits, amount: known.amount + amount })
      return [date, code, visits, amount, visits] // 끝 칸 = 총투여량(도우미 0.28.0부터): 체험 처방은 모두 한 번씩이다
    }),
  )
  return { days: dates.map((date) => dayRow(w, date)), codes: [...codes.values()].sort((a, b) => (a.code < b.code ? -1 : 1)), dayCodes }
}

const savedDay = ({ date, roughTotal, ...row }: RevenueDayRow): Row => ({
  day: date,
  ...Object.fromEntries(Object.entries(ROW_KEYS).map(([key, column]) => [column, row[key as keyof typeof ROW_KEYS]])),
  rough_total: roughTotal ?? null,
  day_codes: true,
})

/** 어제까지 저장된 매출 */
export const revenueTables = (w: DemoWorld, yesterday: string) => ({
  get sales_days(): Row[] {
    return eachDay({ from: w.from, to: yesterday }).map((date) => savedDay(dayRow(w, date)))
  },
  get sales_day_codes(): Row[] {
    return eachDay({ from: w.from, to: yesterday }).flatMap((day) => codesOn(w, day).map(({ code, visits, amount }) => ({ day, code, count: visits, amount })))
  },
  /** 날마다 저장하기 전의 달 합계. 처음부터 날마다 저장한 의원이라 비어 있다 */
  get sales_codes(): Row[] {
    return []
  },
})

export const revenueRules: Record<string, TableRule> = {
  sales_days: { key: ['hospital_id', 'day'] },
  sales_day_codes: { key: ['hospital_id', 'day', 'code'] },
  sales_codes: { key: ['hospital_id', 'month', 'code'] },
}

const within = (from: unknown, to: unknown) => {
  const [first, last] = [String(from), String(to)]
  return ({ day }: Row) => String(day) >= first && String(day) <= last
}

/** save_revenue_range: 그 범위 날 줄을 덮고, 처방 줄은 지우고 새로 넣는다 */
export function saveRevenue(args: Row, db: DemoDb, fail: (code: string, text: string) => never): null {
  const { p_from, p_to, p_days, p_day_codes } = args
  const inside = within(p_from, p_to)
  if (!Array.isArray(p_days) || !p_days.every(inside)) fail('P0001', 'bad days')
  if (p_day_codes !== null && (!Array.isArray(p_day_codes) || !p_day_codes.every(inside))) fail('P0001', 'bad day codes')
  const days = (p_days as Row[]).map((row) => ({ ...row, day_codes: p_day_codes !== null }))
  db.remove('sales_days', inside)
  db.insert('sales_days', days)
  db.remove('sales_day_codes', inside)
  if (p_day_codes !== null) db.insert('sales_day_codes', p_day_codes as Row[])
  return null
}

/** sales_code_totals: 범위 안 처방 줄을 코드마다 더한다(코드 차례) */
export function codeTotals({ p_from, p_to }: Row, db: DemoDb): Row[] {
  const totals = new Map<string, { code: string; count: number; amount: number; missing: boolean }>()
  for (const { code, count, amount } of db.rows('sales_day_codes').filter(within(p_from, p_to))) {
    const key = String(code)
    const known = totals.get(key) ?? { code: key, count: 0, amount: 0, missing: false }
    totals.set(key, { code: key, count: known.count + Number(count), amount: known.amount + Number(amount ?? 0), missing: known.missing || amount === null })
  }
  return [...totals.values()].sort((a, b) => (a.code < b.code ? -1 : 1))
}

/** sales_day_counts: 범위 안 처방 줄을 하루 한 줄 {코드: 건수}로 묶는다(날 차례) */
export function dayCounts({ p_from, p_to }: Row, db: DemoDb): Row[] {
  const days = new Map<string, Record<string, number>>()
  for (const { day, code, count } of db.rows('sales_day_codes').filter(within(p_from, p_to))) {
    const counts = days.get(String(day)) ?? {}
    counts[String(code)] = Number(count)
    days.set(String(day), counts)
  }
  return [...days].map(([day, counts]) => ({ day, counts })).sort((a, b) => (a.day < b.day ? -1 : 1))
}
