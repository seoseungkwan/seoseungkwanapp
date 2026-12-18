import type { SupabaseClient } from '@supabase/supabase-js'
import { OWN_CODE, OWN_RULE_ID } from '@/lib/precheck/ownDx'

// 청구 점검 결과에서 안 보는 규칙 읽기 · 저장(브라우저 → Supabase RLS, specs/claim-easy REQ-15301). 표 sam_check_settings의 칸 hidden_rules(의원마다 한 줄).
// 보내는 것은 규칙 번호뿐이다. 번호 모양이 아닌 글은 여기서 버린다. 병원 번호는 거르지도 보내지도 않는다(DB 기본값 · 정책).
// 켠 것이 아니라 끈 것을 적는다: 다음 점검에서 처음 나온 규칙은 늘 보인다

const TABLE = 'sam_check_settings'
const COLUMNS = 'hidden_rules, updated_at'
const TRIES = 3
export const MAX_HIDDEN = 300
/** 규칙표 번호(IJ-05) · 처방별 상병 표 줄(상병:xr-knee) · 추천 상병 확인 줄. '직접:' 뒤는 처방 코드 모양이다 */
const RULE_ID = /^(?:[A-Z]{2}-\d{2,3}|상병:[A-Za-z0-9_-]{1,60}|추천:상병)$/
const isRuleId = (id: unknown): id is string => typeof id === 'string' && (RULE_ID.test(id) || (id.startsWith(OWN_RULE_ID) && OWN_CODE.test(id.slice(OWN_RULE_ID.length))))

export const cleanHiddenRules = (value: unknown): string[] => (Array.isArray(value) ? [...new Set(value.filter(isRuleId))].slice(0, MAX_HIDDEN) : [])

type Row = { hidden_rules: unknown; updated_at: string }
type Reply = { data: Row | null; error: { code?: string } | null }

async function readRow(sb: SupabaseClient): Promise<Row | null> {
  const { data, error } = (await sb.from(TABLE).select(COLUMNS).maybeSingle()) as Reply
  if (error) throw new Error('claim: hidden rules', { cause: error })
  return data
}

export async function readHiddenRules(sb: SupabaseClient): Promise<string[]> {
  return cleanHiddenRules((await readRow(sb))?.hidden_rules)
}

/** 지금 저장된 목록에 change를 적용해 저장하고 저장된 목록을 돌려준다. 그사이 다른 창이 바꿨으면 다시 읽어 한 번 더 한다 */
export async function saveHiddenRules(sb: SupabaseClient, change: (now: readonly string[]) => readonly string[]): Promise<string[]> {
  for (let i = 0; i < TRIES; i++) {
    const row = await readRow(sb)
    const next = cleanHiddenRules(change(cleanHiddenRules(row?.hidden_rules)))
    const body = { hidden_rules: next }
    const { data, error } = (await (row
      ? sb.from(TABLE).update(body).eq('updated_at', row.updated_at).select(COLUMNS).maybeSingle()
      : sb.from(TABLE).insert(body).select(COLUMNS).maybeSingle())) as Reply
    if (error && !(row === null && error.code === '23505')) throw new Error('claim: hidden rules', { cause: error })
    if (!error && data) return next
  }
  throw new Error('claim: hidden rules')
}
