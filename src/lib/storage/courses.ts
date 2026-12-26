import type { SupabaseClient } from '@supabase/supabase-js'
import { courseBodyOf } from '@/lib/analytics/course/check'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { CourseBody, CourseSaved } from '@/types/course'
import type { StatsCourseRow } from '@/types/db'

// 우리 의원 경험 저장본 읽고 쓰기(브라우저 → Supabase, spec dx-course REQ-21803 · ADR-114). 병원마다 한 줄이고 합계뿐이다(환자 줄 없음).
// 의원 · 저장한 때는 DB가 정한다. 실패는 오류 번호 하나로 던지고 서버 답은 옮기지 않는다(cause도 없다)

type Client = Pick<SupabaseClient, 'from'>
type Code = 'E-STATS-READ-FAILED' | 'E-COURSE-SAVE-FAILED'
const TABLE = 'stats_courses'

export class CourseStoreError extends Error {
  constructor(readonly code: Code) {
    super(code)
    this.name = 'CourseStoreError'
  }
}

async function attempt<T>(code: Code, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new CourseStoreError(code)
  }
}

function savedOf(body: unknown, at: unknown): CourseSaved {
  const checked = courseBodyOf(body)
  if (checked === null || typeof at !== 'string') throw new Error('모양이 틀림')
  return { body: checked, savedAt: at }
}

/** 내 의원(보는 중이면 보는 의원) 것. 아직 센 적이 없으면 null */
export function readCourse(deps?: { client?: Client }): Promise<CourseSaved | null> {
  return attempt('E-STATS-READ-FAILED', async () => {
    const { data, error } = await (deps?.client ?? supabaseBrowser()).from(TABLE).select('body, updated_at').maybeSingle<Pick<StatsCourseRow, 'body' | 'updated_at'>>()
    if (error) throw error
    return data === null ? null : savedOf(data.body, data.updated_at)
  })
}

export function saveCourse(body: CourseBody, deps?: { client?: Client }): Promise<CourseSaved> {
  return attempt('E-COURSE-SAVE-FAILED', async () => {
    const checked = courseBodyOf(body)
    if (checked === null) throw new Error('모양이 틀림')
    const { data, error } = await (deps?.client ?? supabaseBrowser()).from(TABLE).upsert({ body: checked }, { onConflict: 'hospital_id' }).select('updated_at').single<Pick<StatsCourseRow, 'updated_at'>>()
    if (error) throw error
    return savedOf(checked, data.updated_at)
  })
}
