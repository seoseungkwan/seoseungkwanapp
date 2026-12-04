import type { SupabaseClient } from '@supabase/supabase-js'
import { INJ_SAVE_MAX_BYTES } from '@/components/stats/report/injWeekSaved'
import { GROUP_KEY } from '@/components/stats/treatmentView'
import { isMonth, isYmd, monthOf } from '@/lib/analytics/dates'
import { jsonbBytes } from '@/lib/payload/jsonbText'
import { validateInjWeekSave } from '@/lib/payload/validate'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { StatsInjWeekRow } from '@/types/db'
import type { InjWeekMark, InjWeekSaved, InjWeekSaveRow } from '@/types/injWeek'
import { readAllPages, StorageError } from './stats'

// 치료 현황 저장본 저장·읽기(브라우저 → Supabase, spec inj-save REQ-8202 AC-8202.2~8202.4, treat-week AC-1906.2).
// 줄은 병원·달·묶음마다 하나다(열쇠 (hospital_id, month, grp), ADR-064). 서버로 가는 값은 검사한 몸(원장님 이름·숫자·묶음 이름)과 달·묶음 열쇠·끝 날뿐이다. hospital_id·updated_at은 DB가 정한다.
// 원장은 표(RLS 내 병원 — 관리자 보는 중이면 그 의원 줄만 읽고 쓰기 막힘), 데스크는 정의자 함수 둘(ADR-049 꼴)로 쓴다.
// 실패는 StorageError 하나로 던지고 서버 답은 옮기지 않는다(cause도 없다)

type Client = Pick<SupabaseClient, 'from' | 'rpc'>
type Reply = { data: unknown; error: unknown }
type ReadRow = Record<string, unknown>

const TABLE = 'stats_inj_weeks'

// 어디서 실패하든(검사·클라이언트 만들기·보내기·읽기) 번호 하나로 바꾼다. 원래 오류는 버린다
async function attempt<T>(code: 'E-STATS-SAVE-FAILED' | 'E-STATS-READ-FAILED', work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new StorageError(code)
  }
}

const isRecord = (value: unknown): value is ReadRow => typeof value === 'object' && value !== null && !Array.isArray(value)

// 보낼 줄 하나: 검사를 넘고 달·끝 날이 몸과 같고 표 크기 안일 때만 검사한 새 몸으로. 아니면 null(조용히 뺀다)
function sendable(row: InjWeekSaveRow): InjWeekSaveRow | null {
  const { month, grp, loaded_to } = row
  if (typeof month !== 'string' || !isMonth(month) || typeof grp !== 'string' || !GROUP_KEY.test(grp) || typeof loaded_to !== 'string') return null
  const page = validateInjWeekSave(row.page)
  if (page === null || page.month.month !== month || page.month.to !== loaded_to) return null
  // 표 check octet_length(page::text) <= 65536과 같은 잼(jsonb 글자, 빈칸 있음)
  return jsonbBytes(page) <= INJ_SAVE_MAX_BYTES ? { month, grp, loaded_to, page } : null
}

/** 원장: stats_inj_weeks upsert(onConflict 'hospital_id,month,grp') · desk: rpc('desk_upsert_inj_weeks', { p_rows }). 실패 StorageError('E-STATS-SAVE-FAILED') */
export async function saveInjWeeks(rows: readonly InjWeekSaveRow[], deps?: { client?: Client; desk?: boolean }): Promise<{ saved: number }> {
  return attempt('E-STATS-SAVE-FAILED', async () => {
    const kept = rows.flatMap((row) => sendable(row) ?? [])
    if (kept.length === 0) return { saved: 0 }
    // 한 번에 다 보낸다(부르는 쪽이 한 묶음씩 — 통계 탭 13달, 저절로 올리기 최근 3달까지 — 줄마다 64KB 안)
    const client = deps?.client ?? supabaseBrowser()
    const { error } =
      deps?.desk === true ? await client.rpc('desk_upsert_inj_weeks', { p_rows: kept }) : await client.from(TABLE).upsert(kept, { onConflict: 'hospital_id,month,grp' })
    if (error) throw error
    // 보낸 줄 수다. 트리거가 더 채운 옛 줄을 남겨도 서버는 오류 없이 답하므로, 실제로 바뀐 줄 수가 아니다
    return { saved: kept.length }
  })
}

type StoredSave = Pick<StatsInjWeekRow, 'month' | 'grp' | 'loaded_to' | 'page' | 'updated_at'>

// 읽은 줄 하나: 몸 검사를 넘고 달·끝 날이 줄과 맞고 묶음 열쇠 모양일 때만(장에는 v·group을 빼고 넣는다).
// 신환 따라가기 cohort는 몸에 있을 때만 장에 싣는다(treat-cohort AC-2572.3 — 이 기능 전 저장본에는 없다)
function savedOf(row: unknown): InjWeekSaved[] {
  if (!isRecord(row)) return []
  const { month, grp, loaded_to, page, updated_at } = row as Partial<StoredSave>
  if (typeof grp !== 'string' || !GROUP_KEY.test(grp)) return []
  const body = validateInjWeekSave(page)
  if (body === null || body.month.month !== month || body.month.to !== loaded_to || typeof updated_at !== 'string') return []
  const cohort = body.cohort === undefined ? {} : { cohort: body.cohort }
  return [
    { month: body.month.month, grp, group: body.group, savedAt: updated_at, page: { month: body.month, previous: body.previous, fates: body.fates, fees: body.fees, ...cohort } },
  ]
}

/** 내 병원(보는 중이면 보는 의원) 모든 묶음의 저장본 전부, 달 오래된 차례·같은 달은 grp 차례. 실패 StorageError('E-STATS-READ-FAILED') */
export async function readInjWeeks(deps?: { client?: Pick<SupabaseClient, 'from'> }): Promise<InjWeekSaved[]> {
  return attempt('E-STATS-READ-FAILED', async () => {
    const client = deps?.client ?? supabaseBrowser()
    const stored = await readAllPages<unknown>(async (first, last) => {
      // 같은 달에 묶음 줄이 여럿이라 grp까지 정렬해야 쪽 경계에서 줄이 빠지거나 겹치지 않는다
      const answer = await client
        .from(TABLE)
        .select('month, grp, loaded_to, page, updated_at')
        .order('month', { ascending: true })
        .order('grp', { ascending: true })
        .range(first, last)
      // 읽기 실패를 "저장본이 없다"로 보이지 않는다. readAllPages는 빈 답을 빈 목록으로 읽는다
      if (!answer.error && !Array.isArray(answer.data)) throw new Error('줄 목록이 아님')
      return answer
    })
    return stored.flatMap(savedOf)
  })
}

// 표시 줄 하나: 달 모양 · 묶음 열쇠 모양 · 그 달 안 날짜. 하나라도 틀리면 null(목록 전체를 막는다)
function markOf(row: unknown): InjWeekMark | null {
  if (!isRecord(row)) return null
  const { month, grp, loaded_to } = row
  if (typeof month !== 'string' || !isMonth(month) || typeof grp !== 'string' || !GROUP_KEY.test(grp)) return null
  if (typeof loaded_to !== 'string' || !isYmd(loaded_to) || monthOf(loaded_to) !== month) return null
  return { month, grp, loadedTo: loaded_to }
}

/** from·to = YYYY-MM-DD. 원장: 표 select month, grp, loaded_to · desk: rpc('desk_inj_week_marks', { p_from, p_to }). 실패 StorageError('E-STATS-READ-FAILED') */
export async function readInjWeekMarks(from: string, to: string, deps?: { client?: Client; desk?: boolean }): Promise<InjWeekMark[]> {
  return attempt('E-STATS-READ-FAILED', async () => {
    if (!isYmd(from) || !isYmd(to)) throw new Error('날짜가 아님')
    const client = deps?.client ?? supabaseBrowser()
    // 부르는 쪽(저절로 올리기)은 최근 3달만 읽어 (달, 묶음) 줄이 1,000을 넘지 않는다(묶음 50개까지) — 쪽으로 나누지 않는다. 달 차례·같은 달은 grp 차례
    const reply: Reply =
      deps?.desk === true
        ? await client.rpc('desk_inj_week_marks', { p_from: from, p_to: to })
        : await client.from(TABLE).select('month, grp, loaded_to').gte('month', monthOf(from)).lte('month', monthOf(to)).order('month', { ascending: true }).order('grp', { ascending: true })
    if (reply.error || !Array.isArray(reply.data)) throw new Error('읽지 못함')
    return (reply.data as unknown[]).map((row) => {
      const mark = markOf(row)
      if (mark === null) throw new Error('표시 모양이 틀림')
      return mark
    })
  })
}
