import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { StatsCountedRow } from '@/types/db'

// 비트 PC에서 한 번 센 합계를 병원마다 한 줄로 읽고 쓴다(브라우저 → Supabase, ADR-114 · ADR-115). 표마다 다른 것은 표 이름과 몸 검사뿐이다.
// 환자 줄은 없다. 의원 · 저장한 때는 DB가 정한다. 실패는 오류 번호 하나로 던지고 서버 답은 옮기지 않는다(cause도 없다)

type Client = Pick<SupabaseClient, 'from'>
type Code = 'E-STATS-READ-FAILED' | 'E-COURSE-SAVE-FAILED'
type Stamp = Pick<StatsCountedRow, 'hospital_id' | 'updated_at'>
export type CountedSaved<Body> = { body: Body; savedAt: string; hospitalId: string }
/** 저장 답을 기다리는 한도. 답이 없으면 세는 일이 끝나지 않아 다른 불러오기도 못 한다 */
const SAVE_LIMIT_MS = 20_000

export class CountedStoreError extends Error {
  constructor(readonly code: Code) {
    super(code)
    this.name = 'CountedStoreError'
  }
}

async function attempt<T>(code: Code, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new CountedStoreError(code)
  }
}

export function countedStore<Body>(table: 'stats_courses' | 'stats_fresh_years', check: (value: unknown) => Body | null) {
  function savedOf(body: unknown, { hospital_id: hospitalId, updated_at: savedAt }: Stamp): CountedSaved<Body> {
    const checked = check(body)
    if (checked === null || typeof savedAt !== 'string' || typeof hospitalId !== 'string') throw new Error('모양이 틀림')
    return { body: checked, savedAt, hospitalId }
  }
  return {
    /** 내 의원(보는 중이면 보는 의원) 것. 아직 센 적이 없으면 null */
    read: (deps?: { client?: Client }): Promise<CountedSaved<Body> | null> =>
      attempt('E-STATS-READ-FAILED', async () => {
        const { data, error } = await (deps?.client ?? supabaseBrowser()).from(table).select('hospital_id, body, updated_at').maybeSingle<StatsCountedRow>()
        if (error) throw error
        return data === null ? null : savedOf(data.body, data)
      }),
    save: (body: Body, deps?: { client?: Client }): Promise<CountedSaved<Body>> =>
      attempt('E-COURSE-SAVE-FAILED', async () => {
        const checked = check(body)
        if (checked === null) throw new Error('모양이 틀림')
        const { data, error } = await (deps?.client ?? supabaseBrowser())
          .from(table)
          .upsert({ body: checked }, { onConflict: 'hospital_id' })
          .select('hospital_id, updated_at')
          .abortSignal(AbortSignal.timeout(SAVE_LIMIT_MS))
          .single<Stamp>()
        if (error) throw error
        return savedOf(checked, data)
      }),
  }
}
