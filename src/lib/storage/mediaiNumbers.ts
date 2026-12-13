import type { SupabaseClient } from '@supabase/supabase-js'
import { mergeRanges } from '@/lib/analytics/coverage'
import { isYmd } from '@/lib/analytics/dates'
import type { Ask, AskHospital, DayTotals, NumberRows } from '@/lib/mediai/numbers/types'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { Totals } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import { REVENUE_DAY_KEYS, type RevenueDayRow } from '@/types/revenue'
import { readAdminRows, type AdminRowKind } from './adminRows'
import { MediaiError } from './mediai'
import { createRevenueStore } from './revenue'
import { readAllPages, readCoverage } from './stats'

// MediAi에서 물은 병원 숫자 읽기(spec mediai-numbers REQ-13402). 나가는 것은 날짜 둘과 병원 id뿐이고 질문 글은 보내지 않는다.
// 원장(id null)은 자기 병원 줄을 RLS로, 관리자는 승인된 병원 줄을 admin_rows로 읽는다. 이름 · 차트번호 · 처방 줄은 받지 않는다.
// 물은 것만 읽고, 하나라도 못 읽거나 줄 모양이 틀리면 반쪽 숫자 대신 E-STATS-READ-FAILED 하나다(원래 오류는 버린다)

type Row = Record<string, unknown>
type Wants = { stats: boolean; sales: boolean }

const isWhole = (value: unknown): value is number => Number.isSafeInteger(value)
const isDay = (value: unknown): value is string => typeof value === 'string' && isYmd(value)

function sure(ok: boolean): asserts ok {
  if (!ok) throw new Error('줄 모양이 틀림')
}

/** 다섯 칸은 0 이상 정수이고 내원 = 신환 + 90일초진 + 재진 + 알 수 없음이다. 90일초진을 모르는 옛 날은 칸이 없다 */
function dayOf({ day, partial, totals }: Row): DayTotals {
  sure(isDay(day) && typeof partial === 'boolean' && typeof totals === 'object' && totals !== null)
  const { patients, newPatients, first90, returning, unknown } = totals as Totals
  sure([patients, newPatients, first90 ?? 0, returning, unknown].every((count) => isWhole(count) && count >= 0))
  sure(patients === newPatients + (first90 ?? 0) + returning + unknown)
  return { day, partial, totals: { patients, newPatients, returning, unknown, ...(typeof first90 === 'number' ? { first90 } : {}) } }
}

const coverOf = ({ from_day: from, to_day: to }: Row): DateRange => {
  sure(isDay(from) && isDay(to))
  return { from, to }
}

/** 매출 날 줄 검사. 금액 칸은 정수나 null(모름)이다 */
function saleOf(row: Row): RevenueDayRow {
  for (const key of REVENUE_DAY_KEYS) {
    const value = row[key]
    sure(key === 'date' ? isDay(value) : key === 'unconfirmed' || key === 'splitUnconfirmed' ? typeof value === 'boolean' : value === null || isWhole(value))
  }
  sure(row.roughTotal === null || isWhole(row.roughTotal))
  return row as RevenueDayRow
}
/** admin_rows의 sales_days 줄(뱀 이름 칸)을 lib/storage/revenue.ts가 읽는 줄과 같은 이름으로 */
const columnOf = (key: string) => (key === 'date' ? 'day' : key.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`))
const camelOf = (row: Row): Row => ({ ...Object.fromEntries(REVENUE_DAY_KEYS.map((key) => [key, row[columnOf(key)]])), roughTotal: row.rough_total ?? null })

async function readOwn(client: SupabaseClient, range: DateRange, wants: Wants): Promise<NumberRows> {
  const [days, covered, sales] = await Promise.all([
    wants.stats
      ? readAllPages<Row>((first, last) =>
          client.from('stats_days').select('day, partial, totals:payload->totals').gte('day', range.from).lte('day', range.to).order('day').range(first, last),
        )
      : null,
    wants.stats ? readCoverage(range, { client }) : null,
    wants.sales ? createRevenueStore(client).loadDays(range) : null,
  ])
  return { stats: days && covered && { days: days.map(dayOf), covered }, sales: sales && sales.map(saleOf) }
}

async function readAdmin(client: SupabaseClient, ids: readonly string[], range: DateRange, wants: Wants): Promise<(id: string | null) => NumberRows> {
  const read = (kind: AdminRowKind, on: boolean) => (on ? readAdminRows(kind, ids, range.from, range.to, { client }) : null)
  const [days, covered, sales] = await Promise.all([read('stats_day_totals', wants.stats), read('stats_coverage', wants.stats), read('sales_days', wants.sales)])
  return (id) => {
    const mine = (rows: NonNullable<typeof days>) => rows.filter(({ hospitalId }) => hospitalId === id).map(({ row }) => row)
    return {
      stats: days && covered && { days: mine(days).map(dayOf), covered: mergeRanges(mine(covered).map(coverOf)) },
      sales: sales && mine(sales).map(camelOf).map(saleOf),
    }
  }
}

/** 물은 병원마다 날 줄. 저절로 다시 부르지 않는다 */
export async function loadNumbers({ hospitals, range, metrics }: Ask, deps?: { client?: SupabaseClient }): Promise<Map<AskHospital, NumberRows>> {
  const wants: Wants = { stats: metrics.some((metric) => metric !== 'revenue'), sales: metrics.includes('revenue') }
  const ids = hospitals.flatMap(({ id }) => id ?? [])
  try {
    const client = deps?.client ?? supabaseBrowser()
    const own = ids.length < hospitals.length ? await readOwn(client, range, wants) : null
    const admin = ids.length > 0 ? await readAdmin(client, ids, range, wants) : null
    return new Map(hospitals.map((hospital) => [hospital, (hospital.id === null ? own : admin?.(hospital.id)) ?? { stats: null, sales: null }]))
  } catch {
    throw new MediaiError('E-MEDIAI-NUMBERS')
  }
}
