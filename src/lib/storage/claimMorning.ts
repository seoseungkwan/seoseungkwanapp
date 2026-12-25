import type { SupabaseClient } from '@supabase/supabase-js'

// 저절로 점검 켜고 끄기(브라우저 → Supabase RLS, specs/claim-morning REQ-20706). 표 sam_check_settings의 칸 morning_check(의원마다 한 줄).
// 보내는 것은 참거짓 하나뿐이다. 병원 번호는 거르지도 보내지도 않는다(DB 기본값 · 정책)

const TABLE = 'sam_check_settings'
const COLUMNS = 'morning_check, updated_at'
const TRIES = 3

type Row = { morning_check: unknown; updated_at: string }
type Reply = { data: Row | null; error: { code?: string } | null }

async function readRow(sb: SupabaseClient): Promise<Row | null> {
  const { data, error } = (await sb.from(TABLE).select(COLUMNS).maybeSingle()) as Reply
  if (error) throw new Error('claim: morning check', { cause: error })
  return data
}

/** 켜져 있나. 줄이 없으면 켜짐(DB 기본값). 읽지 못하면 던진다: 부르는 쪽은 저절로 하지 않는다 */
export async function readMorningOn(sb: SupabaseClient): Promise<boolean> {
  const row = await readRow(sb)
  if (row === null) return true
  if (typeof row.morning_check !== 'boolean') throw new Error('claim: morning check')
  return row.morning_check
}

/** 켜거나 끈다. 그사이 다른 창이 같은 줄을 바꿨으면 다시 읽어 저장한다 */
export async function saveMorningOn(sb: SupabaseClient, on: boolean): Promise<void> {
  for (let i = 0; i < TRIES; i++) {
    const row = await readRow(sb)
    const body = { morning_check: on }
    const { data, error } = (await (row
      ? sb.from(TABLE).update(body).eq('updated_at', row.updated_at).select(COLUMNS).maybeSingle()
      : sb.from(TABLE).insert(body).select(COLUMNS).maybeSingle())) as Reply
    if (error && !(row === null && error.code === '23505')) throw new Error('claim: morning check', { cause: error })
    if (!error && data) return
  }
  throw new Error('claim: morning check')
}
