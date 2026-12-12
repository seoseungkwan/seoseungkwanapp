import type { SupabaseClient } from '@supabase/supabase-js'
import { isSnapshotKey } from '@/lib/snapshot/keys'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { SavedSnapshotRow, SnapshotKey } from '@/types/snapshot'
import { savedOf } from './snapshots'

// 의원 비교 '통계 나란히 보기'의 새 읽기 둘(spec compare-all REQ-12505, design.md §4). 관리자만 부르는 정의자 함수
// admin_compare_rows(줄 종류 열둘)와 admin_snapshot_rows(저장본 조각 하나)로 의원 하나씩 읽는다 — 관리자인지 · 승인된 의원 · 기간 한도 · 주는 칸은
// 함수가 정한다(supabase/compareAll.rls.test.ts가 증명). 규칙은 adminRows.ts와 같다: 1,000줄씩 짧은 쪽이 올 때까지 다 읽고, 쪽 하나라도
// 실패하면 반쪽 목록 대신 CompareRowsError 하나, 원래 오류는 cause에만, 저절로 다시 부르지 않는다.
// 함수가 DB에 없으면(SQL을 아직 붙이지 않음 — PostgREST PGRST202 · Postgres 42883) missing이 참이다

/** design.md §4-2 표의 종류 열둘 */
export const COMPARE_ROW_KINDS = [
  'day_lite',
  'day_groups',
  'rx_codes',
  'rx_picks',
  'appt_days',
  'ad_costs',
  'group_goals',
  'doctor_goals',
  'material_costs',
  'work_plans',
  'work_changes',
  'work_leaves',
] as const
export type CompareRowKind = (typeof COMPARE_ROW_KINDS)[number]

/** design.md §4-1의 조각 이름 열하나(한 번에 하나) */
export const SNAPSHOT_PART_NAMES = [
  'bit',
  'rx',
  'wide',
  'board:summary',
  'board:revenue',
  'board:patients',
  'board:retention',
  'board:rx',
  'board:people',
  'board:ops',
  'board:names',
] as const
export type SnapshotPartName = (typeof SNAPSHOT_PART_NAMES)[number]

export class CompareRowsError extends Error {
  /** 부른 함수가 DB에 없음(PGRST202 · 42883) */
  readonly missing: boolean
  constructor(options?: ErrorOptions & { missing?: boolean }) {
    super('의원 비교 숫자를 읽지 못했어요', options)
    this.name = 'CompareRowsError'
    this.missing = options?.missing === true
  }
}

type Client = Pick<SupabaseClient, 'rpc'>
type Deps = { client?: Client }

const PAGE_ROWS = 1000
const MISSING_CODES: readonly unknown[] = ['PGRST202', '42883']
/** 달 조각(m01~m12 board 줄)이 있는 탭 넷 */
const MONTH_PARTS: readonly SnapshotPartName[] = ['board:retention', 'board:rx', 'board:people', 'board:ops']
const MONTH_KEY = /^m(0[1-9]|1[0-2])$/

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isMissing = (error: unknown) => isRecord(error) && MISSING_CODES.includes(error.code)

/** rpc(fn, args).range(i, i + 999)를 짧은 쪽이 올 때까지 — 받은 줄 그대로 */
async function readAll(fn: 'admin_compare_rows' | 'admin_snapshot_rows', args: Record<string, unknown>, deps?: Deps): Promise<unknown[]> {
  const all: unknown[] = []
  try {
    const client = deps?.client ?? supabaseBrowser()
    for (;;) {
      const { data, error }: { data: unknown; error: unknown } = await client.rpc(fn, args).range(all.length, all.length + PAGE_ROWS - 1)
      if (error) throw new CompareRowsError({ cause: error, missing: isMissing(error) })
      if (!Array.isArray(data)) throw new CompareRowsError()
      all.push(...(data as unknown[]))
      if (data.length < PAGE_ROWS) return all
    }
  } catch (cause) {
    throw cause instanceof CompareRowsError ? cause : new CompareRowsError({ cause })
  }
}

/**
 * 의원 하나의 줄(함수가 준 row 안쪽, 받은 차례). from~to는 둘 다 포함하고 한도는 함수가 본다.
 * 줄 모양이 틀리면 반쪽 대신 실패하고, 다른 의원 줄은 버린다. row 안 칸은 부르는 쪽이 본다
 */
export async function readCompareRows(kind: CompareRowKind, hospitalId: string, from: string, to: string, deps?: Deps): Promise<unknown[]> {
  if (!COMPARE_ROW_KINDS.includes(kind)) throw new CompareRowsError()
  const rows = await readAll('admin_compare_rows', { p_kind: kind, p_hospital_ids: [hospitalId], p_from: from, p_to: to }, deps)
  return rows.flatMap((value) => {
    if (!isRecord(value) || typeof value.hospital_id !== 'string' || value.hospital_id === '' || !isRecord(value.row)) throw new CompareRowsError()
    return value.hospital_id === hospitalId ? [value.row] : []
  })
}

/** 그 열쇠에 있는 조각인지(design.md §4-1 표): wide = all만, 달 조각 = 네 탭만, 나머지 = 기간 열쇠 */
function isPart(key: SnapshotKey | 'months', part: SnapshotPartName): boolean {
  if (!SNAPSHOT_PART_NAMES.includes(part)) return false
  if (key === 'months') return MONTH_PARTS.includes(part)
  return isSnapshotKey(key) && (key === 'all') === (part === 'wide')
}

/**
 * 의원 하나의 저장본 조각 하나. 기간 열쇠 · all은 많아야 한 줄, months는 m01~m12 board 줄 여럿이다.
 * 저장본 검사(snapshots.ts savedOf)를 지난 줄만 준다 — 다른 의원 · 다른 열쇠나 칸 · 모양이 틀린 줄은 버린다(없는 저장본으로 봄)
 */
export async function readSnapshotPart(hospitalId: string, key: SnapshotKey | 'months', part: SnapshotPartName, deps?: Deps): Promise<SavedSnapshotRow[]> {
  if (!isPart(key, part)) throw new CompareRowsError()
  const rows = await readAll('admin_snapshot_rows', { p_hospital_ids: [hospitalId], p_key: key, p_part: part }, deps)
  const name = part.startsWith('board:') ? 'board' : part
  return rows
    .flatMap((value) => (isRecord(value) && value.hospital_id === hospitalId ? savedOf(value.row) : []))
    .filter((row) => row.part === name && (key === 'months' ? MONTH_KEY.test(row.key) : row.key === key))
}
