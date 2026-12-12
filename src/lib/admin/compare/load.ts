import { monthRange } from '@/lib/analytics/dates'

// 의원 비교 옛 세 표(의원 순위 · 월급 · 매출)의 한 의원 불러오기(spec admin-view REQ-8014, compare-all REQ-12516 AC-12516.4).
// 의원 하나 = 세 표가 쓰는 종류 열둘을 한 번씩, 모두 고른 달 1일 ~ 말일(셈이 그 달 줄만 본다). 통계 나란히 보기는 따로 읽는다(compare/stats).
// 줄은 jsonb 그대로 종류별로 묶고, 줄 검사는 쓰는 쪽(rank.ts · useCompareData.ts)이 지금 줄 검사 함수로 한다.
// read는 readAdminRows(lib/storage/adminRows.ts) 모양의 함수다 — 저장소 파일을 부르지 않으려고 종류 이름과 모양을 여기 따로 둔다.
// 의사랑 두 종류(uis_periods·clinic_emr, admin_uis_rows — spec uisarang-upload REQ-8813, design.md §10-4)도 함께 읽는다. 그 함수가 DB에 없으면
// (SQL을 아직 붙이지 않음 — readAdminRows가 오류에 missing을 담) 그 둘만 빈 목록으로 받아 그 의원은 비트 의원처럼 그려진다(AC-8813.7).
// 그 밖 오류·나머지 열 종류의 함수 없음은 실패다

/** 세 표가 쓰는 admin_rows 열 종류 + 의사랑 둘 */
export const COMPARE_KINDS = [
  'stats_days',
  'stats_months',
  'stats_rx_groups',
  'stats_goals',
  'sales_days',
  'sunap_days',
  'calendar_counts',
  'staff_members',
  'staff_pay',
  'staff_settings',
  'uis_periods',
  'clinic_emr',
] as const
export type CompareKind = (typeof COMPARE_KINDS)[number]
/** 의사랑 두 종류 — 함수가 없을 때 빈 목록으로 받는 것 */
type CompareUisKind = 'uis_periods' | 'clinic_emr'
export type CompareRead = (
  kind: CompareKind,
  hospitalIds: readonly string[],
  from: string,
  to: string,
) => Promise<readonly { hospitalId: string; row: Record<string, unknown> }[]>
type Rows = Record<string, unknown>[]
/**
 * 종류마다 그 의원 줄(jsonb 그대로, 읽은 차례). loadHospital은 열둘을 다 채우지만, 의사랑 두 종류는 열쇠가 없어도 되는 칸으로 둔다 —
 * 읽는 곳은 `raw.uis_periods ?? []`·`raw.clinic_emr ?? []`로 읽어 나머지 열 종류만 만든 값도 비트 의원으로 그대로 센다
 */
export type CompareRaw = Record<Exclude<CompareKind, CompareUisKind>, Rows> & Partial<Record<CompareUisKind, Rows>>

const UIS_KINDS: readonly CompareKind[] = ['uis_periods', 'clinic_emr']
// readAdminRows의 AdminRowsError.missing(함수 없음) — 저장소 파일을 부르지 않으려고 모양으로 본다
const isMissing = (error: unknown) => typeof error === 'object' && error !== null && (error as { missing?: unknown }).missing === true

/**
 * 열두 종류를 함께 읽는다. 기간을 보지 않는 종류(설정·처방 묶음·직원)도 고른 달을 넘긴다(admin_rows가 기간을 늘 받는다).
 * 하나라도 실패하면 그 오류로 실패한다(저절로 다시 읽지 않음). 다른 의원 줄은 버린다.
 * 다만 의사랑 두 종류가 함수 없음(missing)이면 그 둘만 빈 목록이다(AC-8813.7)
 */
export async function loadHospital(read: CompareRead, hospitalId: string, month: string): Promise<CompareRaw> {
  const { from, to } = monthRange(month)
  const readKind = async (kind: CompareKind) => {
    try {
      return await read(kind, [hospitalId], from, to)
    } catch (error) {
      if (UIS_KINDS.includes(kind) && isMissing(error)) return []
      throw error
    }
  }
  const lists = await Promise.all(
    COMPARE_KINDS.map(async (kind) => {
      const rows = await readKind(kind)
      return [kind, rows.filter((item) => item.hospitalId === hospitalId).map((item) => item.row)] as const
    }),
  )
  return Object.fromEntries(lists) as CompareRaw
}
