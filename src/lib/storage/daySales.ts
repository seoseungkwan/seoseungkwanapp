import { daySalesOf, readDaySales, type DaySales } from '@/lib/revenue/daySales'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import { readAllPages } from './stats'

// 대시보드가 쓰는 날마다의 매출 합계 읽기 (spec dash-money REQ-18703, design.md 4절).
// 통계 매출(sales_days)은 어제까지라, 비트 PC가 오늘 줄과 함께 올린 합계(dash_days.sales)를 함께 읽어 날마다 나중에 저장된 쪽을 쓴다.
// 내 병원 · 보는 의원 줄만 오는 것은 두 표의 정책이 맡는다(supabase/dashSales.rls.test.ts)

type SalesLine = {
  day: string
  total: number | null
  insurer: number | null
  copay: number | null
  noncovered: number | null
  other_total: number | null
  unconfirmed: boolean
  split_unconfirmed: boolean
  rough_total: number | null
  fetched_at: string
}
type DashLine = { day: string; sales?: unknown; sales_at?: string | null }
type Dated = { sales: DaySales; at: number }

const inRange = <Row>(table: string, columns: string, { from, to }: DateRange) => {
  const client = supabaseBrowser()
  return readAllPages<Row>((first, last) => client.from(table).select(columns).gte('day', from).lte('day', to).order('day', { ascending: true }).range(first, last))
}

/** 대시보드 쪽(곁 읽기)을 기다리는 시간. 부르는 쪽 한도(useDaySales 10초)보다 짧아야 통계 매출이라도 보인다 */
const DASH_WAIT_MS = 5_000

/** 실패했거나 제때 안 오면 빈 줄이다 */
const orNone = (read: Promise<DashLine[]>) =>
  new Promise<DashLine[]>((resolve) => {
    const timer = setTimeout(() => resolve([]), DASH_WAIT_MS)
    const settle = (rows: DashLine[]) => {
      clearTimeout(timer)
      resolve(rows)
    }
    read.then(settle, () => settle([]))
  })

/** 날 → 매출. 통계 매출을 못 읽으면 거절하고, 대시보드 쪽만 못 읽거나 늦으면 통계 매출만 준다. 금액을 모르는 날은 없다 */
export async function listDaySales(range: DateRange): Promise<ReadonlyMap<string, DaySales>> {
  const [stats, dash] = await Promise.all([
    inRange<SalesLine>('sales_days', 'day,total,insurer,copay,noncovered,other_total,unconfirmed,split_unconfirmed,rough_total,fetched_at', range),
    orNone(inRange<DashLine>('dash_days', 'day,sales,sales_at', range)),
  ])
  const latest = new Map<string, Dated>()
  for (const row of stats) {
    const sales = daySalesOf({ ...row, otherTotal: row.other_total, splitUnconfirmed: row.split_unconfirmed, roughTotal: row.rough_total })
    if (sales !== null) latest.set(row.day, { sales, at: Date.parse(row.fetched_at) })
  }
  for (const { day, sales: value, sales_at } of dash) {
    const sales = readDaySales(value)
    if (sales === null || typeof sales_at !== 'string') continue
    const at = Date.parse(sales_at)
    const other = latest.get(day)
    if (other === undefined || at > other.at) latest.set(day, { sales, at })
  }
  return new Map([...latest].map(([day, { sales }]) => [day, sales]))
}
