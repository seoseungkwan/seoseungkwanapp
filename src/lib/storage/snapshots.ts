import type { SupabaseClient } from '@supabase/supabase-js'
import { isYmd } from '@/lib/analytics/dates'
import { validateSnapshotRow } from '@/lib/payload/validate'
import { isSnapshotKey } from '@/lib/snapshot/keys'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { StatsSnapshotRow } from '@/types/db'
import type { ErrorCode } from '@/types/errors'
import type { SavedSnapshotRow, SnapshotKey, SnapshotMark, SnapshotPart, SnapshotRow } from '@/types/snapshot'
import { readAllPages } from './stats'

// 통계 통째 저장본 저장·읽기(브라우저 → Supabase, spec stats-snapshot AC-4202.9, ADR-061). 서버로 가는 값은 검사한 여섯 칸
// (기간 열쇠·칸·자료 끝 날·센 기간·서명·몸)뿐이다. hospital_id·updated_at은 DB가 정한다.
// 원장은 표(RLS 내 병원 — 관리자 보는 중이면 그 의원 줄만 읽고 쓰기 막힘), 데스크는 정의자 함수 둘(ADR-049 꼴)로 쓴다.
// 실패는 번호 하나로 던지고 서버 답은 옮기지 않는다(cause도 없다)

type Client = Pick<SupabaseClient, 'from' | 'rpc'>
type Deps = { client?: Client }
type ReadRow = Record<string, unknown>

const TABLE = 'stats_snapshots'
const SAVE_FAILED = 'E-STATS-SAVE-FAILED'
const READ_FAILED = 'E-STATS-READ-FAILED'
const ROW_COLUMNS = 'period_key, part, as_of, span, sig, body, updated_at'
const MARK_COLUMNS = 'period_key, part, as_of, sig, span, updated_at'
// 12달 그림용으로 늘 함께 읽는 m 열쇠(board 줄만, spec stats-board AC-10007.4)
const MONTH_KEYS = ['m01', 'm02', 'm03', 'm04', 'm05', 'm06', 'm07', 'm08', 'm09', 'm10', 'm11', 'm12'] as const

// 기간 열쇠: 지금 열쇠 고리(lib/snapshot/keys) + 올해 ytd(spec stats-board AC-10007.1)
const isKey = (value: unknown): value is SnapshotKey => value === 'ytd' || isSnapshotKey(value)

export class SnapshotStoreError extends Error {
  readonly code: ErrorCode

  constructor(code: typeof SAVE_FAILED | typeof READ_FAILED) {
    super(code)
    this.name = 'SnapshotStoreError'
    this.code = code
  }
}

// 어디서 실패하든(검사·클라이언트 만들기·보내기·읽기) 번호 하나로 바꾼다. 원래 오류는 버린다
async function attempt<T>(code: typeof SAVE_FAILED | typeof READ_FAILED, work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch {
    throw new SnapshotStoreError(code)
  }
}

const isRecord = (value: unknown): value is ReadRow => typeof value === 'object' && value !== null && !Array.isArray(value)

// 보낼 줄(표 칸 이름). hospital_id·updated_at은 보내지 않는다
const toSent = (row: SnapshotRow): Omit<StatsSnapshotRow, 'hospital_id' | 'updated_at'> => ({
  period_key: row.key,
  part: row.part,
  as_of: row.asOf,
  span: row.span,
  sig: row.sig,
  body: row.body as unknown as Record<string, unknown>,
})

/**
 * 모든 줄을 validateSnapshotRow로 본 뒤(하나라도 걸리면 보내지 않음) 원장: 표 upsert(onConflict 'hospital_id,period_key,part') ·
 * desk: rpc('desk_upsert_snapshots', { p_rows }). 한 번에 보낸다. 실패 SnapshotStoreError('E-STATS-SAVE-FAILED')
 */
export async function saveSnapshots(rows: readonly SnapshotRow[], opts?: { desk?: boolean }, deps?: Deps): Promise<{ saved: number }> {
  return attempt(SAVE_FAILED, async () => {
    const checked = rows.map((row) => validateSnapshotRow(row))
    if (checked.some((row) => row === null)) throw new Error('검사에 걸림')
    if (checked.length === 0) return { saved: 0 }
    const sent = (checked as SnapshotRow[]).map(toSent)
    const client = deps?.client ?? supabaseBrowser()
    const { error } =
      opts?.desk === true ? await client.rpc('desk_upsert_snapshots', { p_rows: sent }) : await client.from(TABLE).upsert(sent, { onConflict: 'hospital_id,period_key,part' })
    if (error) throw error
    // 보낸 줄 수다. 트리거가 새 줄을 버리고 옛 줄을 남겨도(같은 서명에 더 이른 자료 끝 날) 서버는 오류 없이 답한다
    return { saved: sent.length }
  })
}

// 읽은 줄 하나: 검사를 지난 줄에 저장 시각을 붙인다. 모양이 틀린 줄은 뺀다
export function savedOf(row: unknown): SavedSnapshotRow[] {
  if (!isRecord(row) || typeof row.updated_at !== 'string') return []
  const checked = validateSnapshotRow({ key: row.period_key, part: row.part, asOf: row.as_of, span: row.span, sig: row.sig, body: row.body })
  return checked === null ? [] : [{ ...checked, updatedAt: row.updated_at }]
}

// 열쇠들의 줄(parts를 주면 그 칸만)을 1,000줄씩 다 읽어 검사를 지난 줄만
async function readRows(client: Client, keys: readonly string[], parts: readonly SnapshotPart[] | null): Promise<SavedSnapshotRow[]> {
  const stored = await readAllPages<unknown>(async (first, last) => {
    const picked = client.from(TABLE).select(ROW_COLUMNS).in('period_key', [...keys])
    const answer = await (parts === null ? picked : picked.in('part', [...parts]))
      .order('period_key', { ascending: true })
      .order('part', { ascending: true })
      .range(first, last)
    // 읽기 실패를 "저장본이 없다"로 보이지 않는다. readAllPages는 빈 답을 빈 목록으로 읽는다
    if (!answer.error && !Array.isArray(answer.data)) throw new Error('줄 목록이 아님')
    return answer
  })
  return stored.flatMap(savedOf)
}

/**
 * 그 열쇠들의 줄(보는 중이면 보는 의원 것)과 12달 그림용 m01~m12의 board 줄(고른 열쇠에 없는 m 열쇠만 — 같은 줄이 두 번 오지 않는다,
 * spec stats-board AC-10007.4)을 함께 1,000줄씩 다 읽어 검사를 지난 줄만. m 열쇠의 다른 칸(bit·split·rx)은 고른 열쇠일 때만 읽는다.
 * 둘 중 하나라도 실패하면 SnapshotStoreError('E-STATS-READ-FAILED')
 */
export async function readSnapshots(keys: readonly SnapshotKey[], deps?: Deps): Promise<SavedSnapshotRow[]> {
  return attempt(READ_FAILED, async () => {
    if (!keys.every(isKey)) throw new Error('모르는 열쇠')
    if (keys.length === 0) return []
    const client = deps?.client ?? supabaseBrowser()
    const months = MONTH_KEYS.filter((key) => !keys.includes(key))
    const [picked, boards] = await Promise.all([readRows(client, keys, null), months.length === 0 ? [] : readRows(client, months, ['board'])])
    return [...picked, ...boards]
  })
}

// 표시 하나: 줄 검사와 같은 열쇠·칸·날짜·서명·센 기간 모양(몸은 빈 자리로 보지 않는다). 틀리면 null — 없는 것으로 보아 다시 저장하게 한다
function markOf(row: unknown): SnapshotMark | null {
  if (!isRecord(row)) return null
  const { period_key: key, part, as_of: asOf, sig, span, updated_at: updatedAt } = row
  if (!isKey(key) || typeof updatedAt !== 'string' || typeof asOf !== 'string' || !isYmd(asOf) || typeof sig !== 'string') return null
  const parts: readonly SnapshotPart[] = key === 'all' ? ['wide', 'report'] : ['bit', 'split', 'rx', 'board']
  const found = parts.find((one) => one === part)
  if (found === undefined || !/^s[0-9a-f]{16}$/.test(sig) || !isRecord(span)) return null
  const { from, to, prevFrom, prevTo } = span
  const day = (value: unknown): value is string => typeof value === 'string' && isYmd(value)
  const prevOk = key === 'all' ? prevFrom === null && prevTo === null : day(prevFrom) && day(prevTo)
  if (!day(from) || !day(to) || !prevOk || Object.keys(span).length !== 4) return null
  return { key, part: found, asOf, sig, span: { from, to, prevFrom: prevFrom as string | null, prevTo: prevTo as string | null }, updatedAt }
}

/** 원장: 표의 몸 없는 칸(period_key·part·as_of·sig·span·updated_at) · desk: rpc('desk_snapshot_marks'). 실패 SnapshotStoreError('E-STATS-READ-FAILED') */
export async function readSnapshotMarks(opts?: { desk?: boolean }, deps?: Deps): Promise<SnapshotMark[]> {
  return attempt(READ_FAILED, async () => {
    const client = deps?.client ?? supabaseBrowser()
    // 표 줄은 병원마다 많아야 50줄(열쇠 고리)이라 쪽으로 나누지 않는다
    const reply =
      opts?.desk === true
        ? await client.rpc('desk_snapshot_marks')
        : await client.from(TABLE).select(MARK_COLUMNS).order('period_key', { ascending: true }).order('part', { ascending: true })
    if (reply.error || !Array.isArray(reply.data)) throw new Error('읽지 못함')
    return (reply.data as unknown[]).flatMap((row) => markOf(row) ?? [])
  })
}
