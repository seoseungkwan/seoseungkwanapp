import { validateDoctorLine } from '@/lib/payload/validate'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { NewDoctorLine, SavedDoctorLine, StatsDoctorLineRow } from '@/types/db'
import type { ErrorCode } from '@/types/errors'
import { readAllPages, type SupabaseLike } from './stats'

// 통계 '원장님별 진료' 만든 줄 저장·읽기(브라우저 → Supabase, room-rx REQ-9904). 서버로 가는 값은 검사한 종류·이름·코드뿐이다.
// hospital_id·id·line_order·created_at은 보내지 않는다 — DB가 정하고, 어느 줄인지는 RLS가 고른다(관리자 보는 중이면 그 의원 줄만, 쓰기 막힘).
// 실패는 번호 하나로 던지고 서버 답은 옮기지 않는다(cause도 없다). 화면은 오류 번호의 정해 둔 문구만 보인다(rxPicks.ts와 같은 틀)

const TABLE = 'stats_doctor_lines'
const READ_FAILED = 'E-STATS-LINE-READ-FAILED'
const SAVE_FAILED = 'E-STATS-LINE-SAVE-FAILED'
const LINE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Deps = { client?: SupabaseLike }
type StoredLine = Pick<StatsDoctorLineRow, 'id' | 'kind' | 'name' | 'codes'>

export class DoctorLineStoreError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode) {
    super(code)
    this.name = 'DoctorLineStoreError'
    this.code = code
  }
}

// 어디서 실패하든(검사·클라이언트 만들기·보내기·읽기) 번호 하나로 바꾼다. 원래 오류는 버린다
async function attempt<T>(code: ErrorCode, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new DoctorLineStoreError(code)
  }
}

const isLineId = (value: unknown): value is string => typeof value === 'string' && LINE_ID.test(value)

/** 읽은 줄 하나를 검사해 {id, kind, name, codes}로. 모양이 틀린 줄은 뺀다 */
function savedOf(row: unknown): SavedDoctorLine[] {
  if (typeof row !== 'object' || row === null) return []
  const { id, kind, name, codes } = row as Partial<StoredLine>
  const line = validateDoctorLine({ kind, name, codes })
  return line !== null && isLineId(id) ? [{ id, ...line }] : []
}

/** 내 병원(보는 중이면 그 의원) 만든 줄을 만든 차례(line_order)로 */
export async function readDoctorLines(deps?: Deps): Promise<SavedDoctorLine[]> {
  return attempt(READ_FAILED, async () => {
    const client = deps?.client ?? supabaseBrowser()
    const stored = await readAllPages<unknown>(async (first, last) => {
      const answer = await client.from(TABLE).select('id, kind, name, codes').order('line_order', { ascending: true }).range(first, last)
      // 읽기 실패를 "만든 줄이 없다"로 보이지 않는다. readAllPages는 빈 답을 빈 목록으로 읽는다
      if (!answer.error && !Array.isArray(answer.data)) throw new Error('줄 목록이 아님')
      return answer
    })
    return stored.flatMap(savedOf)
  })
}

/** 검사(validateDoctorLine)를 지난 종류·이름·코드만 넣는다. 걸리면 보내지 않고 E-STATS-LINE-SAVE-FAILED */
export async function addDoctorLine(line: NewDoctorLine, deps?: Deps): Promise<void> {
  return attempt(SAVE_FAILED, async () => {
    const body = validateDoctorLine(line)
    if (body === null) throw new Error('검사에 걸림')
    const client = deps?.client ?? supabaseBrowser()
    const { error } = await client.from(TABLE).insert(body)
    if (error) throw error
  })
}

/** 그 id인 줄을 지운다(readDoctorLines가 준 id). 없는 줄을 지워도 성공이다 */
export async function removeDoctorLine(id: string, deps?: Deps): Promise<void> {
  return attempt(SAVE_FAILED, async () => {
    if (!isLineId(id)) throw new Error('줄 id가 아님')
    const client = deps?.client ?? supabaseBrowser()
    const { error } = await client.from(TABLE).delete().eq('id', id)
    if (error) throw error
  })
}
