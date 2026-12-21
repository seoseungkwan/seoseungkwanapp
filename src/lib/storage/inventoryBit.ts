import type { SupabaseClient } from '@supabase/supabase-js'
import { compareYmd, isYmd } from '@/lib/analytics/dates'
import type { BitSpan, BitUse, BitUseRow } from '@/lib/inventory/bitUse'
import { supabaseBrowser } from '@/lib/supabase/browser'

// 재고 비트 처방 읽기 (spec inv-bit-out REQ-17703 AC-17703.3·AC-17703.4, design.md §4 · §5-1). 브라우저 Supabase 클라이언트 + RLS로만 읽는다.
// DB 함수 둘(supabase/migrations/20261221140000_inv_bit_out.sql, TASK-3): inventory_bit_use(p_from, p_to) → 날 · 코드 · 총투여량(이어진 물품 코드만),
// inventory_bit_days(p_from, p_to) → 총투여량이 올라온 날. 읽을 병원은 함수가 read_hospital_id()로 정한다(데스크 · 관리자 보기도 같은 함수).
// 1,000줄씩 .range()로 나눠 끝까지 읽고, 모양이 틀린 줄은 뺀다. 오류 · 함수 없음 · 예외는 모두 'failed'이고 오류 글은 밖으로 내지 않는다

export type { BitUse }

type Client = Pick<SupabaseClient, 'rpc'>
type Reply = { data: unknown; error: unknown }

const PAGE_ROWS = 1000 // Supabase가 한 번에 주는 줄 수 기본값. 넘는 줄은 알리지 않고 잘라 주므로 쪽으로 나눠 다 읽는다
const USE_FN = 'inventory_bit_use'
const DAYS_FN = 'inventory_bit_days'

class Failed extends Error {}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isDay = (value: unknown): value is string => typeof value === 'string' && isYmd(value)
const okSpan = (span: BitSpan) => isRecord(span) && isDay(span.from) && isDay(span.to) && compareYmd(span.from, span.to) <= 0

// 쪽마다 줄 차례를 못 박는다(함수 안 order by에 기대지 않는다, storage/revenue.ts와 같은 약속)
const ORDER = { [USE_FN]: ['day', 'code'], [DAYS_FN]: ['day'] } as const

/** rpc(fn, { p_from, p_to }).order(…).range(i, i + 999)를 짧은 쪽이 올 때까지 */
async function readAll(client: Client, fn: keyof typeof ORDER, span: BitSpan): Promise<unknown[]> {
  const rows: unknown[] = []
  for (;;) {
    let query = client.rpc(fn, { p_from: span.from, p_to: span.to })
    for (const column of ORDER[fn]) query = query.order(column)
    const reply: Reply = await query.range(rows.length, rows.length + PAGE_ROWS - 1)
    if (reply.error || !Array.isArray(reply.data)) throw new Failed()
    rows.push(...(reply.data as unknown[]))
    if (reply.data.length < PAGE_ROWS) return rows
  }
}

function toDays(rows: unknown[]): string[] {
  return rows.flatMap((row) => (isRecord(row) && isDay(row.day) ? [row.day] : []))
}

function toUseRows(rows: unknown[]): BitUseRow[] {
  return rows.flatMap((row) => {
    if (!isRecord(row) || !isDay(row.day) || typeof row.code !== 'string' || row.code.trim() === '') return []
    if (row.qty === null || typeof row.qty === 'boolean' || row.qty === '') return []
    const qty = Number(row.qty)
    return Number.isFinite(qty) && qty >= 0 ? [{ day: row.day, code: row.code, qty }] : []
  })
}

async function attempt<T>(span: BitSpan, work: (client: Client) => Promise<T>): Promise<T | 'failed'> {
  if (!okSpan(span)) return 'failed'
  try {
    return await work(supabaseBrowser())
  } catch {
    return 'failed'
  }
}

/** 그 기간에 총투여량이 올라온 날(날 차례) */
export async function loadBitDays(span: BitSpan): Promise<string[] | 'failed'> {
  return attempt(span, async (client) => toDays(await readAll(client, DAYS_FN, span)))
}

/** 그 기간의 올라온 날과 이어진 물품 코드의 날마다 총투여량. 기간은 400일까지(함수가 본다) */
export async function loadBitUse(span: BitSpan): Promise<BitUse | 'failed'> {
  return attempt(span, async (client) => {
    const [days, rows] = await Promise.all([readAll(client, DAYS_FN, span), readAll(client, USE_FN, span)])
    return { days: toDays(days), rows: toUseRows(rows) }
  })
}
