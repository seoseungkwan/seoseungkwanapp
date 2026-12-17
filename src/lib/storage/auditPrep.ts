import type { SupabaseClient } from '@supabase/supabase-js'
import { cleanPrep } from '@/lib/audit/prep'
import type { AuditPrep } from '@/types/auditPrep'
import type { ErrorCode } from '@/types/errors'

// 실사 대비의 서류 · 통보 칸 읽기 · 저장(브라우저 → Supabase RLS, specs/audit-ready design.md 4절). 표 audit_prep은 병원마다 한 줄이다.
// 보내는 것은 cleanPrep이 남긴 칸뿐이다(환자 이름 · 차트번호 · 건수 · 걸린 규칙 없음). 병원 번호는 거르지도 보내지도 않는다(DB 기본값 · 정책)

export class AuditPrepError extends Error {
  readonly code: ErrorCode = 'E-AUDIT-PREP'
  constructor(options?: ErrorOptions) {
    super('E-AUDIT-PREP', options)
    this.name = 'AuditPrepError'
  }
}

const TABLE = 'audit_prep'
const COLUMNS = 'docs, notice, updated_at'
const TRIES = 3

type Row = { docs: unknown; notice: unknown; updated_at: string }
type Reply = { data: Row | null; error: { code?: string } | null }

async function ask(run: () => PromiseLike<unknown>): Promise<Reply> {
  try {
    return (await run()) as Reply
  } catch (cause) {
    throw new AuditPrepError({ cause })
  }
}

async function readRow(sb: SupabaseClient): Promise<Row | null> {
  const { data, error } = await ask(() => sb.from(TABLE).select(COLUMNS).maybeSingle())
  if (error) throw new AuditPrepError({ cause: error })
  return data
}

export async function readAuditPrep(sb: SupabaseClient): Promise<AuditPrep> {
  return cleanPrep(await readRow(sb))
}

/** 지금 저장된 것에 change를 적용해 저장하고 저장된 것을 돌려준다. 그 사이 다른 컴퓨터가 바꿨으면 다시 읽어 합친다 */
export async function saveAuditPrep(sb: SupabaseClient, change: (now: AuditPrep) => AuditPrep): Promise<AuditPrep> {
  for (let i = 0; i < TRIES; i++) {
    const row = await readRow(sb)
    const next = cleanPrep(change(cleanPrep(row)))
    const { data, error } = await ask(() =>
      row ? sb.from(TABLE).update(next).eq('updated_at', row.updated_at).select(COLUMNS).maybeSingle() : sb.from(TABLE).insert(next).select(COLUMNS).maybeSingle(),
    )
    if (error && !(row === null && error.code === '23505')) throw new AuditPrepError({ cause: error })
    if (!error && data) return next
  }
  throw new AuditPrepError()
}
