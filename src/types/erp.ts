// ERP 마감 탭이 함께 쓰는 모양 (spec erp-tab design.md 3 · 4 · 5절). 환자를 가리키는 값은 없다: 코드 설정, 날짜별 집계, 표 모양뿐
import type { Where } from '@/lib/erp/fillJob'
import type { AmountKey, AmountRule, EtcKey, ExcludeRule, GroupKey, OverlapChoice, RsvRow } from './closing'
import type { UisKind, UisRefuseCode } from './uisarang'

// --- 코드 설정(표 erp_settings) ---

/** 비트 코드 설정. 처음 값은 모두 비어 있고 overlap만 'both' */
export type BitErpSettings = {
  v: 1
  /** 묶음마다 고른 처방 코드(20개까지) */
  picks: Partial<Record<GroupKey, string[]>>
  /** ERP 기타1~4 줄 이름(1~20자, 안 쓰면 '') */
  etcNames: Record<EtcKey, string>
  /** 예약 줄마다 고른 비트 예약 메모 번호 */
  reservations: Partial<Record<RsvRow, string[]>>
  /** 씨암 · SONO 매출 규칙(앞글자 5개 · 코드 20개까지) */
  amounts: Record<AmountKey, AmountRule>
  /** 읽지 않을 처방(건수 줄마다 20개까지) */
  excludes: Partial<Record<GroupKey, ExcludeRule[]>>
  overlap: OverlapChoice
}

/** 의사랑 '건수로 셀 코드'를 고르는 묶음 13개. 차례 = GROUP_KEYS 차례 */
export const UIS_COUNT_KEYS = [
  'carm',
  'sono',
  'arthro',
  'manual',
  'eswt',
  'manualConsult',
  'lipus',
  'nail',
  'ct',
  'surgery',
  'eswtStd',
  'eswtRadial',
  'ptVisit',
] as const satisfies readonly GroupKey[]
/** 의사랑 '매출로 셀 코드'를 고르는 묶음 10개. 차례 = GROUP_KEYS 차례 */
export const UIS_SALES_KEYS = ['carm', 'sono', 'arthro', 'manual', 'eswt', 'pt', 'etc1', 'etc2', 'etc3', 'etc4'] as const satisfies readonly GroupKey[]
export type UisCountKey = (typeof UIS_COUNT_KEYS)[number]
export type UisSalesKey = (typeof UIS_SALES_KEYS)[number]

/** 의사랑 코드 설정 */
export type UisErpSettings = {
  v: 1
  counts: Partial<Record<UisCountKey, string[]>>
  sales: Partial<Record<UisSalesKey, string[]>>
  etcNames: Record<EtcKey, string>
}

/** [저장] 전에 알리는 것 하나: 어느 줄의 무엇 */
export type SettingProblem = { row: GroupKey | RsvRow; text: string }

// --- 의사랑 엑셀에서 읽은 것(Worker → 화면, 숫자만) ---

/** 의사랑이 모르거나 읽지 못한 값은 null */
type N = number | null

/** columns = 못 찾은 칸 이름. 그 값만 null이고 나머지는 쓴다 */
export type ErpUisRead =
  | {
      kind: 'income'
      date: string
      total: N
      covered: N
      insurer: N
      received: N
      noncovered: N
      first: N
      again: N
      heads: N
      cash: N
      card: N
      columns: string[]
    }
  | { kind: 'rx'; date: string; rows: { code: string; name: string | null; qty: number; amount: number }[]; sum: N; columns: string[] }
  | { kind: 'visits'; date: string; people: N; fresh: N; columns: string[] }
  /** bands = 10대미만 ~ 90대 열 개(신규 · 그 밖), noAge = 나이를 못 센 환자 수 */
  | { kind: 'visitPatients'; date: string; rows: number; fresh: number; bands: { fresh: number; rest: number }[]; noAge: number; columns: string[] }
  | { kind: 'rsv'; date: string; total: N; visited: N; columns: string[] }
  /** people = 서로 다른 차트번호 수(차트번호는 Worker 밖으로 나가지 않는다) */
  | { kind: 'rsvPatients'; date: string; rows: number; visited: number; people: number; columns: string[] }

export type ErpUisFile =
  | { status: 'read'; read: ErpUisRead }
  /** 같은 날 같은 종류의 똑같은 엑셀이라 하나만 씀 */
  | { status: 'same'; kind: UisKind; date: string }
  | { status: 'refused'; code: UisRefuseCode; kind: UisKind | null; span: { from: string; to: string } | null }

/** 의사랑 하루: 그날 읽은 엑셀을 종류마다 하나씩 */
export type UisDay = { date: string; reads: { [K in UisKind]?: Extract<ErpUisRead, { kind: K }> } }

// --- 목록(화면 · 엑셀 · 쪽지가 함께 쓰는 표 모양) ---

/** 값이 없는 까닭: 코드 안 고름 · 비트에서 셀 수 없음 · 그날 엑셀 없음(못 읽음) · 의사랑에 없음 · 직접 입력 */
export type ErpWhy = 'unpicked' | 'unknown' | 'missing' | 'none' | 'direct'

/** 이 PC 도우미를 쓸 수 있나(design.md 7절 관문 표). ready가 아니면 모두 막는다 */
export type HelperGate = 'ready' | 'old' | 'error' | 'wait' | 'ask' | 'blocked' | 'busy' | 'missing'

export type PlannedCell = { where: Where; value: string | null; why?: ErpWhy }
export type ErpCell = { value: string } | { why: ErpWhy }
/** 줄 하나(ERP 칸 하나 × 날짜들). where가 null이면 직접 입력 줄. rowWhy = 모든 날이 같은 까닭으로 빔 */
export type ErpRow = {
  kind: 'row'
  key: string
  where: Where | null
  section: string
  name: string
  col: string | null
  cells: ErpCell[]
  rowWhy: ErpWhy | null
}
export type ErpLine = { kind: 'journal'; text: string } | { kind: 'section'; text: string; sub?: string } | ErpRow
/** files = 그날 읽은 의사랑 엑셀 수(6 가운데), 비트는 null */
export type ErpDay = { date: string; zero: boolean; warn: boolean; files: number | null }
export type ErpList = {
  source: 'bit' | 'uisarang'
  days: ErpDay[]
  lines: ErpLine[]
  /** 값이 들어갈 수 있는 줄 수(직접 입력 줄 빼고) */
  rowCount: number
  directCount: number
  /** 목록에 나온 까닭(빈 칸 까닭 상자) */
  whys: ErpWhy[]
  /** 확인할 것, 날짜 차례 */
  warnings: { date: string; text: string }[]
  /** 빈 칸 까닭 상자 끝에 붙는 글 */
  notes: string[]
}
