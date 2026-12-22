import type { SupabaseClient } from '@supabase/supabase-js'
import { validateUisSpanRow, type UisSpanPart, type UisSpanRow } from '@/lib/payload/validate'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { UisSpanStoredRow } from '@/types/db'
import type { ErrorCode } from '@/types/errors'
import { readAllPages } from './stats'

// 의사랑 고른 기간 저장본 저장·읽기(브라우저 → Supabase, spec uis-helper REQ-18110 · AC-18113.1, ADR-098).
// 서버로 가는 값은 검사한 여섯 칸(두 날짜 · 칸 · 자료 끝 날 · 서명 · 합계 몸)뿐이고 병원은 DB 함수가 정한다.
// 실패는 번호 하나로 던지고 서버 답은 옮기지 않는다(cause도 없다)

export type { UisSpanPart, UisSpanRow }
export type UisSavedSpan = { span: DateRange; savedAt: string }

type Client = Pick<SupabaseClient, 'from' | 'rpc'>
/** 시험에서 바꾸는 자리. 안 주면 로그인한 브라우저 클라이언트를 스스로 쓴다(화면은 클라이언트를 모른다, AC-11112.6) */
type Deps = { client?: Client }
type UisStorageCode = Extract<ErrorCode, 'E-UIS-PUBLISH' | 'E-UIS-SPAN' | 'E-UIS-BOOK'>

export class UisStorageError extends Error {
  readonly code: UisStorageCode

  constructor(code: UisStorageCode) {
    super(code)
    this.name = 'UisStorageError'
    this.code = code
  }
}

/** 어디서 실패하든 번호 하나로 바꾼다. 원래 오류는 버린다 */
export async function uisAttempt<T>(code: UisStorageCode, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new UisStorageError(code)
  }
}

const toSent = ({ span, part, asOf, sig, body }: UisSpanRow) => ({ span_from: span.from, span_to: span.to, part, as_of: asOf, sig, body })

/** 한 기간의 칸 1~4줄. 하나라도 검사에 걸리면 아무것도 보내지 않는다 */
export function saveUisSpans(rows: readonly UisSpanRow[], deps?: Deps): Promise<void> {
  return uisAttempt('E-UIS-PUBLISH', async () => {
    const checked = rows.map((row) => validateUisSpanRow(row))
    if (checked.some((row) => row === null)) throw new Error('검사에 걸림')
    const { error } = await (deps?.client ?? supabaseBrowser()).rpc('save_uis_spans', { p_rows: (checked as UisSpanRow[]).map(toSent) })
    if (error) throw error
  })
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

// 줄 목록이 아닌 답을 "저장본이 없다"로 보이지 않는다(readAllPages는 빈 답을 빈 목록으로 읽는다)
function listed<T extends { data: unknown; error: unknown }>(answer: T): T {
  if (!answer.error && !Array.isArray(answer.data)) throw new Error('줄 목록이 아님')
  return answer
}

/** 그 기간의 저장본(검사를 지난 줄만). hospitalId = 관리자가 보는 의원, 없으면 RLS가 내 병원으로 좁힌다 */
export function loadUisSpans(span: DateRange, hospitalId?: string, deps?: Deps): Promise<UisSpanRow[]> {
  return uisAttempt('E-UIS-SPAN', async () => {
    const client = deps?.client ?? supabaseBrowser()
    const stored = await readAllPages<unknown>(async (first, last) => {
      const picked = client.from('uis_spans').select('span_from, span_to, part, as_of, sig, body').eq('span_from', span.from).eq('span_to', span.to)
      const mine = hospitalId === undefined ? picked : picked.eq('hospital_id', hospitalId)
      return listed(await mine.order('part', { ascending: true }).range(first, last))
    })
    return stored.flatMap((row) => {
      if (!isRecord(row)) return []
      const { span_from: from, span_to: to, part, as_of: asOf, sig, body } = row as Partial<UisSpanStoredRow>
      return validateUisSpanRow({ span: { from, to }, part, asOf, sig, body }) ?? []
    })
  })
}

/** 볼 수 있는 기간 목록(몸 없이, 마지막에 저장한 것부터) */
export function listUisSpans(hospitalId?: string, deps?: Deps): Promise<UisSavedSpan[]> {
  return uisAttempt('E-UIS-SPAN', async () => {
    const client = deps?.client ?? supabaseBrowser()
    const stored = await readAllPages<unknown>(async (first, last) => {
      const all = client.from('uis_spans').select('span_from, span_to, updated_at')
      const mine = hospitalId === undefined ? all : all.eq('hospital_id', hospitalId)
      return listed(await mine.order('updated_at', { ascending: false }).range(first, last))
    })
    const spans = new Map<string, UisSavedSpan>()
    for (const row of stored) {
      if (!isRecord(row)) continue
      const { span_from: from, span_to: to, updated_at: savedAt } = row
      if (typeof from !== 'string' || typeof to !== 'string' || typeof savedAt !== 'string') continue
      if (!spans.has(`${from}~${to}`)) spans.set(`${from}~${to}`, { span: { from, to }, savedAt })
    }
    return [...spans.values()]
  })
}
