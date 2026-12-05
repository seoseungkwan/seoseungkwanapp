import { supabaseBrowser } from '@/lib/supabase/browser'
import type { ErrorCode } from '@/types/errors'
import type { SavedTemplate, TemplateId } from '@/types/statsBoard'
import type { SupabaseLike } from './stats'

// 보고 틀 저장·읽기(spec stats-board REQ-10021 AC-10021.4, design.md §6 stats_report_templates). 브라우저 → Supabase, 권한은 RLS가 막는다(ADR-004).
// 보내는 값은 틀 id와 항목 id 목록(차례 그대로)뿐이다. hospital_id · updated_at은 DB가 정한다(칸 권한도 없다).
// 번호는 통계 숫자 저장·읽기와 같다(E-STATS-SAVE-FAILED · E-STATS-READ-FAILED — 새 번호는 공용 types/errors.ts를 고쳐야 해 이 명세 범위 밖, design.md '결정').
// 실패는 번호만 던지고 서버 답·받은 값은 옮기지 않는다(cause도 없다). 모양이 틀린 줄은 버린다(DB 검사가 막으므로 생기지 않아야 한다).
// 항목이 지금 항목 목록에 있는지는 보지 않는다(목록에서 빠진 항목은 화면 templates.ts가 버린다 — 저장 모듈은 화면 목록을 import하지 않는다)

const TABLE = 'stats_report_templates'
const READ_FAILED = 'E-STATS-READ-FAILED'
const SAVE_FAILED = 'E-STATS-SAVE-FAILED'
const ITEMS_MAX = 100
// SQL stats_report_templates_items_check와 같은 모양: c + 1~3자리 숫자 + (a~d) 또는 cRX
const ITEM_ID = /^c(?:[0-9]{1,3}[a-d]?|RX)$/
const TEMPLATE_IDS: readonly TemplateId[] = ['monthly', 'weekly', 'marketing', 'sentence', 'monthreport', 'injweek']

type StoreErrorCode = typeof READ_FAILED | typeof SAVE_FAILED
type Deps = { client?: SupabaseLike }

export class ReportTemplateStoreError extends Error {
  readonly code: ErrorCode

  constructor(code: StoreErrorCode) {
    super(code)
    this.name = 'ReportTemplateStoreError'
    this.code = code
  }
}

// 어디서 실패하든(검사·클라이언트 만들기·보내기·읽기) 번호 하나로 바꾼다. 원래 오류는 버린다
async function attempt<T>(code: StoreErrorCode, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new ReportTemplateStoreError(code)
  }
}

const isTemplateId = (value: unknown): value is TemplateId => typeof value === 'string' && (TEMPLATE_IDS as readonly string[]).includes(value)
const isItems = (value: unknown): value is string[] =>
  Array.isArray(value) && value.length <= ITEMS_MAX && value.every((id) => typeof id === 'string' && ITEM_ID.test(id))

/** 받은 줄 하나: 틀 id · 항목 id 목록 모양이면 그 값, 아니면 null */
function fromDb(row: unknown): SavedTemplate | null {
  if (typeof row !== 'object' || row === null) return null
  const { tpl, items } = row as { tpl?: unknown; items?: unknown }
  return isTemplateId(tpl) && isItems(items) ? { tpl, items: [...items] } : null
}

/** 저장된 틀(이 병원 · 관리자 보는 중이면 그 의원). 없으면 빈 목록. 실패는 E-STATS-READ-FAILED */
export async function readReportTemplates(deps?: Deps): Promise<SavedTemplate[]> {
  return attempt(READ_FAILED, async () => {
    const client = deps?.client ?? supabaseBrowser()
    const { data, error } = await client.from(TABLE).select('tpl, items')
    if (error) throw error
    if (data === null) return []
    if (!Array.isArray(data)) throw new Error('줄 목록이 아님')
    return data.flatMap((row) => fromDb(row) ?? [])
  })
}

/** 틀 하나 저장(있으면 바꿈). 모양이 틀리면(없는 틀 · 항목 id 모양 아님 · 100개 넘음 · 겹침) 보내지 않고 E-STATS-SAVE-FAILED */
export async function saveReportTemplate(template: SavedTemplate, deps?: Deps): Promise<void> {
  return attempt(SAVE_FAILED, async () => {
    const { tpl, items } = template
    if (!isTemplateId(tpl) || !isItems(items) || new Set(items).size !== items.length) throw new Error('틀 모양이 아님')
    const client = deps?.client ?? supabaseBrowser()
    const { error } = await client.from(TABLE).upsert({ tpl, items: [...items] }, { onConflict: 'hospital_id,tpl' })
    if (error) throw error
  })
}
