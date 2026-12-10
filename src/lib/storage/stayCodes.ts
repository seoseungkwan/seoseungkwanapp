import { validateStayCode } from '@/lib/payload/validate'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { SavedStayCode, StayCodeKind } from '@/types/db'
import type { ErrorCode } from '@/types/errors'
import { readAllPages, type SupabaseLike } from './stats'

// 통계 '환자가 머문 시간' 고른 처방 코드 저장·읽기(브라우저 → Supabase, new-stay REQ-10904). 서버로 가는 값은 검사한 종류·코드 두 칸뿐이다(AC-10908.3).
// hospital_id·created_at은 보내지 않는다 — DB가 정하고, 어느 줄인지는 RLS가 고른다(데스크는 그 병원 줄 읽기만, 관리자 보는 중이면 그 의원 줄만 · 쓰기 막힘).
// 한 코드는 한쪽에만 있다(기본 열쇠 hospital_id, code): 다른 쪽에 있는 코드를 넣으면 지운 뒤 넣어 옮긴다(맨 뒤로 감). 고치기는 없다.
// 실패는 번호 하나로 던지고 서버 답은 옮기지 않는다(cause도 없다). 화면은 오류 번호의 정해 둔 문구만 보인다(doctorLines.ts와 같은 틀)

const TABLE = 'stats_stay_codes'
const READ_FAILED = 'E-STATS-STAY-READ-FAILED'
const SAVE_FAILED = 'E-STATS-STAY-SAVE-FAILED'

/** 한 병원 한 종류에 둘 수 있는 코드 수. 넘게 넣지 않는다(DB 트리거가 한 번 더 막는다 — 54000) */
export const MAX_STAY_CODES = 30

type Deps = { client?: SupabaseLike }

export class StayCodeStoreError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode) {
    super(code)
    this.name = 'StayCodeStoreError'
    this.code = code
  }
}

// 어디서 실패하든(검사·클라이언트 만들기·보내기·읽기) 번호 하나로 바꾼다. 원래 오류는 버린다
async function attempt<T>(code: ErrorCode, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new StayCodeStoreError(code)
  }
}

const isKind = (value: unknown): value is StayCodeKind => value === 'view' || value === 'skip'

/** 읽은 줄 하나를 검사해 {kind, code}로. 모양이 틀리거나 다듬지 않은 코드(앞뒤 빈칸·소문자)인 줄은 뺀다 */
function savedOf(row: unknown): SavedStayCode[] {
  if (typeof row !== 'object' || row === null) return []
  const { kind, code } = row as Partial<Record<'kind' | 'code', unknown>>
  return isKind(kind) && typeof code === 'string' && validateStayCode(code) === code ? [{ kind, code }] : []
}

/** 지금 고른 코드 목록을 읽는다(실패는 그대로 던짐 — 부르는 쪽 attempt가 번호로 바꾼다) */
async function readWith(client: SupabaseLike): Promise<SavedStayCode[]> {
  const stored = await readAllPages<unknown>(async (first, last) => {
    const answer = await client
      .from(TABLE)
      .select('kind, code')
      .order('created_at', { ascending: true })
      .order('code', { ascending: true })
      .range(first, last)
    // 읽기 실패를 "고른 코드가 없다"로 보이지 않는다. readAllPages는 빈 답을 빈 목록으로 읽는다
    if (!answer.error && !Array.isArray(answer.data)) throw new Error('줄 목록이 아님')
    return answer
  })
  return stored.flatMap(savedOf)
}

/** 내 병원(데스크면 그 병원, 보는 중이면 그 의원) 고른 코드를 만든 차례(created_at, 같으면 코드)로 */
export async function readStayCodes(deps?: Deps): Promise<SavedStayCode[]> {
  return attempt(READ_FAILED, async () => readWith(deps?.client ?? supabaseBrowser()))
}

/**
 * 검사(validateStayCode)를 지난 코드를 그 종류에 넣는다. 먼저 지금 목록을 읽어 —
 * 이미 그쪽에 있으면 아무것도 보내지 않고, 그쪽이 30개면 보내지 않고 E-STATS-STAY-SAVE-FAILED,
 * 다른 쪽에 있으면 그 코드를 지운 뒤 넣는다(옮김, 맨 뒤로 감). 본문은 kind·code 두 칸뿐이다
 */
export async function addStayCode(kind: StayCodeKind, code: string, deps?: Deps): Promise<void> {
  return attempt(SAVE_FAILED, async () => {
    const clean = validateStayCode(code)
    if (!isKind(kind) || clean === null) throw new Error('검사에 걸림')
    const client = deps?.client ?? supabaseBrowser()
    const current = await readWith(client)
    const found = current.find((saved) => saved.code === clean)
    if (found?.kind === kind) return
    if (current.filter((saved) => saved.kind === kind).length >= MAX_STAY_CODES) throw new Error('한쪽 30개')
    if (found !== undefined) {
      const removed = await client.from(TABLE).delete().eq('code', clean)
      if (removed.error) throw removed.error
    }
    const { error } = await client.from(TABLE).insert({ kind, code: clean })
    if (error) throw error
  })
}

/** 그 코드인 줄을 지운다(어느 쪽이든 — 한 코드는 한쪽에만 있다). 없는 코드를 지워도 성공이다 */
export async function removeStayCode(code: string, deps?: Deps): Promise<void> {
  return attempt(SAVE_FAILED, async () => {
    const clean = validateStayCode(code)
    if (clean === null) throw new Error('검사에 걸림')
    const client = deps?.client ?? supabaseBrowser()
    const { error } = await client.from(TABLE).delete().eq('code', clean)
    if (error) throw error
  })
}
