import type { SupabaseClient } from '@supabase/supabase-js'
import { isPrivateText } from '@/lib/forms/private'
import { readNoteCodes } from '@/lib/precheck/extras'
import type { NoteCode } from '@/types/precheck'

// 특정내역을 넣을 처방코드 읽기 · 저장(브라우저 → Supabase RLS, specs/dx-input REQ-18501). 표 sam_check_settings의 칸 note_codes(의원마다 한 줄).
// 보내는 것은 코드 · 이름 · 문구 틀뿐이다(환자마다의 특정내역 글 · 환자 정보는 없다). 이름에 전화 · 주민번호 모양이 있으면 이름을 비우고,
// 문구에 있으면 readNoteCodes가 문구를 버린다(AC-18511.2).
// 병원 번호는 거르지도 보내지도 않는다(DB 기본값 · 정책)

const TABLE = 'sam_check_settings'
const COLUMNS = 'note_codes, updated_at'
const TRIES = 3

type Row = { note_codes: unknown; updated_at: string }
type Reply = { data: Row | null; error: { code?: string } | null }

const clean = (value: unknown): NoteCode[] => readNoteCodes(value).map((row) => (isPrivateText(row.name) ? { ...row, name: '' } : row))

async function readRow(sb: SupabaseClient): Promise<Row | null> {
  const { data, error } = (await sb.from(TABLE).select(COLUMNS).maybeSingle()) as Reply
  if (error) throw new Error('claim: note codes', { cause: error })
  return data
}

export async function readClaimNoteCodes(sb: SupabaseClient): Promise<NoteCode[]> {
  return clean((await readRow(sb))?.note_codes)
}

/** 지금 저장된 목록에 change를 적용해 저장하고 저장된 목록을 돌려준다. 그사이 다른 창이 바꿨으면 다시 읽어 그 위에 한 번 더 한다(AC-18501.3) */
export async function saveClaimNoteCodes(sb: SupabaseClient, change: (now: readonly NoteCode[]) => readonly NoteCode[]): Promise<NoteCode[]> {
  for (let i = 0; i < TRIES; i++) {
    const row = await readRow(sb)
    const next = clean(change(clean(row?.note_codes)))
    const body = { note_codes: next }
    const { data, error } = (await (row
      ? sb.from(TABLE).update(body).eq('updated_at', row.updated_at).select(COLUMNS).maybeSingle()
      : sb.from(TABLE).insert(body).select(COLUMNS).maybeSingle())) as Reply
    if (error && !(row === null && error.code === '23505')) throw new Error('claim: note codes', { cause: error })
    if (!error && data) return next
  }
  throw new Error('claim: note codes')
}
