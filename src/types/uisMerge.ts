import type { RxGroupDef } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { MonthOnceAsk } from '@/types/monthOnce'
import type { RevenueDayRow } from '@/types/revenue'
import type { StatsLoaded, StatsSunapGroups } from '@/types/stats'
import type { UisMonthGaps } from '@/types/uisPull'
import type { UisPlan, UisRefuseCode, UisRxPayload, UisSpan, UisVisitDay } from '@/types/uisarang'

// 의사랑 엑셀 합쳐 보기(specs/uis-merge design.md §2-3 · §3 · §5 · §9). 읽은 줄 · 창 메모리 · 덮은 날 · caps · 파일 결과의 모양.
// 환자 줄 모양(RxlogRow · PaidRow · PersonRow · UisMergeRead · UisMergedSnapshot)은 통계 Worker 안에서만 쓴다 — 화면 답에는 싣지 않는다.
// 화면 답에 가는 모양(UisCoverage · UisCaps · UisMergeFileResult · UisMergeNotice)은 날짜 · 숫자 · 종류 · 칸 이름만 있다.
// Worker 메시지 모양(uis-merge · uis-hapbon 요청과 답, design.md §9)은 맨 아래에 있다 — StatsWorkerRequest · StatsWorkerMessage(types/stats.ts)가 묶는다

/** 'YYYY-MM-DD' */
export type Ymd = string

/**
 * 넣을 파일 표의 종류 열쇠(design.md §2-2): 처방 기록 · 환자별 수납 · 환자 목록 · 처방 목록 · 날 합계 · 처방량 · 매출 합계.
 * 날 합계(daysum) · 처방량(rxqty) · 매출 합계(paysum)는 지금 의사랑 파서(visits · rx · income), 환자 목록(dayppl)은 지금 visitPatients를 넓힌 것
 */
export type FileKey = 'rxlog' | 'paid' | 'dayppl' | 'codes' | 'daysum' | 'rxqty' | 'paysum'

/** (종류, 날) 단위로 덮는 종류(design.md §3-1) */
export type UisDayKind = 'rxlog' | 'paid' | 'daysum' | 'paysum'

/** 날을 덮는 종류(UisCoverage.kinds 열쇠) — 처방량은 기간 덩어리라 rxPeriods로 따로 */
export type UisCoverKind = UisDayKind | 'dayppl'

// ── 읽은 줄(design.md §2-3, Worker 안에서만) ──────────────────────────────

/**
 * 처방 기록(특정처방병명 기록) 한 줄 = (차트, 날, 사용자코드). first = 초/재진(초진 참 · 재진 거짓 · 모름 null).
 * patient(수진자명)는 합본 첫 장 '성명' 칸 말고 어디에도 쓰지 않는다(AC-11103.6)
 */
export type RxlogRow = {
  chart: string
  day: Ymd
  code: string
  name: string | null
  doctor: string | null
  first: boolean | null
  room: string | null
  patient: string | null
  /** 총투여량(자료 불러오기로 받은 줄만, spec uis-helper AC-18119.4). 손으로 넣은 처방 기록에는 없다 */
  dose?: number | null
}

/** 환자별 수납(일일수입통계 아래쪽 표) 한 줄 = (차트, 날). 금액은 원 미만을 버린 정수, 칸이 없으면 null(total은 꼭 있음) */
export type PaidRow = {
  chart: string
  day: Ymd
  insurance: string | null
  total: number
  covered: number | null
  insurer: number | null
  copay: number | null
  noncovered: number | null
  paid: number | null
  cash: number | null
  card: number | null
  cashReceipt: number | null
}

/**
 * 환자 목록(내원일별환자현황 아래쪽 표) 한 줄. day = 줄의 날(날 칸이 없고 덩어리가 하루면 그 날, 아니면 null).
 * birth · sex는 주민번호에서, area는 주소에서 toRegion으로 만든 값 — 주민번호 · 주소 원문 · 전화는 읽은 자리에서 버린다
 */
export type PersonRow = {
  chart: string
  day: Ymd | null
  birth: Ymd | null
  sex: 'M' | 'F' | null
  area: string | null
  insurance: string | null
  room: string | null
  isNew: boolean
}

/** 처방 목록(기초자료 처방) 한 줄 */
export type CodeRow = { code: string; claimCode: string | null; name: string; type: string | null; price: number | null; payKind: string | null }

/** 처방량(기간별처방통계) 기간 하나 — 지금 rx 읽기 결과 그대로 */
export type RxPeriod = { from: Ymd; to: Ymd; payload: UisRxPayload }

/** 환자 목록 기간 덩어리(design.md §3-1) */
export type UisPeopleSpan = { span: DateRange; rows: PersonRow[] }

/**
 * 합본 하나에서 읽은 것(design.md §7). covered = '합본 정보' 장의 날 종류별 덮은 날(이어진 덩어리, 줄이 없는 날도 덮음).
 * dayppl · rxqty는 '합본 정보'에 적힌 기간 덩어리마다 하나(겹쳐도 그대로). codes가 빈 배열이면 처방 목록이 없는 합본
 */
export type HapbonParts = {
  covered: Record<UisDayKind, DateRange[]>
  rxlog: RxlogRow[]
  paid: PaidRow[]
  daysum: UisVisitDay[]
  paysum: RevenueDayRow[]
  dayppl: UisPeopleSpan[]
  rxqty: RxPeriod[]
  codes: CodeRow[]
}

/** 파일 하나를 합치기 모드로 읽은 것(design.md §2-3). dayppl은 날 칸이 없고 span이 하루면 줄 day = span.from */
export type UisMergeRead =
  | { kind: 'rxlog'; covered: DateRange; rows: RxlogRow[] }
  | { kind: 'paid'; covered: DateRange; rows: PaidRow[] }
  | { kind: 'dayppl'; span: DateRange; rows: PersonRow[] }
  | { kind: 'codes'; rows: CodeRow[] }
  | { kind: 'daysum'; span: UisSpan; days: UisVisitDay[] }
  | { kind: 'rxqty'; span: UisSpan; payload: UisRxPayload }
  | { kind: 'paysum'; span: UisSpan; row: RevenueDayRow }
  // pulled = 자료 불러오기로 이 PC에 둔 달 자료(specs/uis-helper) — 하루하루 받은 것이라 사이에 빠진 날은 쉰 날이 아니라 모르는 날이다
  | { kind: 'hapbon'; made: string; covered: DateRange; parts: HapbonParts; pulled?: true }

// ── 창 메모리(design.md §3, Worker 안에서만) ──────────────────────────────

/**
 * 덮는 단위의 주인(design.md §3-1). source = 원본 엑셀 'loose' · 합본 'hapbon', drop = 넣은 번 차례(창에서 0부터),
 * made = 합본 정보 '만든 때'('YYYY-MM-DD HH:MM', 원본은 null). 같은 번 안 파일 차례는 열쇠가 아니다(AC-11107.4).
 * 우선순위: 원본 > 합본 · 원본끼리 drop 큰 쪽 · 합본끼리 made 늦은 쪽(같으면 drop 큰 쪽).
 * pulled = 자료 불러오기로 받은 것(창 메모리 안에서만 — snapshot에는 싣지 않는다)
 */
export type UisOwner = { source: 'loose' | 'hapbon'; drop: number; made: string | null; pulled?: true }

/** 날 종류마다 그 날의 줄 모양 */
export type UisDayRows = { rxlog: RxlogRow[]; paid: PaidRow[]; daysum: UisVisitDay[]; paysum: RevenueDayRow[] }

/** 주인이 붙은 환자 목록 덩어리 · 처방량 기간(다른 기간 덩어리는 겹쳐도 함께 둔다 — 셈 쪽이 주인 우선순위로 고른다) */
export type UisOwnedPeople = UisPeopleSpan & { owner: UisOwner }
export type UisOwnedRx = RxPeriod & { owner: UisOwner }

/**
 * 창 메모리를 한때 찍은 것(store.snapshot() — toStatsRows · 합본 쓰기 · 저장 계획이 읽음).
 * days: 종류 → 날 → 그 날 줄. 열쇠가 있으면 그 날을 덮는다(0줄이어도 — 합본이 덮은 빈 날).
 * dayppl: 환자 목록 덩어리들 = 신규 후보 · first를 정하는 이력(design.md §3-4). rxqty: 처방량 기간들. codes: 처방 목록(빈 배열 = 없음)
 */
export type UisMergedSnapshot = {
  days: { [K in UisDayKind]: Record<Ymd, UisDayRows[K]> }
  dayppl: UisOwnedPeople[]
  rxqty: UisOwnedRx[]
  codes: CodeRow[]
}

// ── 화면 답에 가는 모양(날짜 · 숫자 · 종류만) ──────────────────────────────

/**
 * 덮은 날(design.md §3-5). kinds = 종류마다 덮은 날 덩어리(dayppl은 덩어리 span의 합), rxPeriods = 처방량 기간들,
 * codes = 처방 목록 코드 수, worked = 환자 1명 이상인 날(patientDays가 있는 날 ∪ 날 합계 인원수 > 0인 날),
 * range = 합친 범위(날 종류 · 환자 목록 · 처방량 기간의 처음 ~ 끝 — merge/store.ts mergedRange, Worker 통계 메모리 범위와 같음. 없으면 null).
 * 아래는 자료 불러오기로 받은 것이 있을 때만 있다(specs/uis-helper REQ-18119): known = 아는 날(손으로 넣은 것의 처음 ~ 끝 + 위쪽 표를 받은 날.
 * 칸이 있으면 range 대신 이것이 '합친 범위'다 — 9월과 12월만 받았으면 10월은 모르는 날) · came = 90일초진을 내원 날로 세는 날(초진 칸이 없음) ·
 * dose = 처방 줄마다 총투여량이 있는 날 · rsv = 의사랑 예약을 줄까지 아는 날(의사랑 예약이 한 건도 없으면 칸이 없다) · next = 다음 예약을 셀 수 있는 신환의 첫 날
 */
export type UisCoverage = {
  kinds: Record<UisCoverKind, DateRange[]>
  rxPeriods: DateRange[]
  codes: number
  worked: Ymd[]
  range: DateRange | null
  known?: DateRange[]
  came?: DateRange[]
  dose?: DateRange[]
  rsv?: DateRange[]
  next?: Ymd
}

/**
 * 할 수 있는 것 표(design.md §5-1). 의사랑에 없는 넷(시각 · 상병 · 머문 시간 · 미수금)은 늘 false.
 * pay = 환자별 수납이 보는 범위의 셀 날을 다 덮음 · rxAmount = tileRx가 보는 범위를 다 덮음 ·
 * payNote = `{기간 이름} 일일수입통계 아래쪽 표가 없어요.` · rxMonths = 처방량이 비는 달 `{M}월`(차례대로).
 * dose = 보는 범위의 셀 날마다 총투여량이 있음 · nextRsv = 다음 예약을 셀 수 있는 신환 날이 보는 범위에 있음.
 * 나머지는 자료 불러오기로 받은 것이 있을 때만 있다: doseGap = 총투여량이 없는 셀 날 수 · rsvGap = 의사랑 예약을 모르는 셀 날 수(0 = 다 앎) ·
 * nextFrom = 다음 예약을 셀 수 있는 신환의 첫 날 · f90Gap = 90일초진을 세려면 더 있어야 할 날 수(보는 범위 앞 90일부터)
 */
export type UisCaps = {
  time: false
  dx: false
  dose: boolean
  stay: false
  receivable: false
  nextRsv: boolean
  pay: boolean
  rxAmount: boolean
  payNote: string
  rxMonths: string[]
  doseGap?: number
  rsvGap?: number
  nextFrom?: Ymd
  f90Gap?: number
}

/**
 * 파일마다의 결과(Worker 답, 넣은 파일 차례 그대로 — design.md §9).
 * read: 날 칸으로 덮는 종류는 covered(줄 날짜 또는 위 기간 글), 조회일 종류(날 합계 · 처방량 · 매출 합계)는 span(하루 · 한 주 · 한 달), 처방 목록은 count.
 * hapbon: 합본이 덮은 범위. skipped: 예약환자통계(rsv) · 같은 번에 같은 엑셀(same).
 * refused: kind는 알아본 종류(합본이면 'hapbon', 모르면 null), columns = 빠진·겹친 머리 칸 이름, row = 빈 줄을 뺀 줄 번호(1부터)
 */
export type UisMergeFileResult =
  | { status: 'read'; kind: 'rxlog' | 'paid' | 'dayppl'; covered: DateRange }
  | { status: 'read'; kind: 'daysum' | 'rxqty' | 'paysum'; span: UisSpan }
  | { status: 'read'; kind: 'codes'; count: number }
  | { status: 'hapbon'; from: Ymd; to: Ymd }
  | { status: 'skipped'; why: 'rsv' | 'same'; kind: FileKey | 'rsv' | 'rsvPatients'; span: UisSpan | DateRange | null }
  | {
      status: 'refused'
      code: UisRefuseCode
      kind: FileKey | 'hapbon' | null
      span: DateRange | null
      columns?: string[]
      row?: number
    }

/**
 * 바꿈 알림(E-UIS-REPLACED, design.md §3-3): 이번 번 file(파일 차례)이 덮던 kind의 days가 다른 쪽 줄로 맞춰졌다.
 * 이번 번 파일이 졌어도 그 파일 줄에 붙는다. 화면 덧붙임 `{쉬운 이름} · {날 글}`
 */
export type UisMergeNotice = { file: number; kind: FileKey; days: Ymd[] }

// ── Worker 메시지(design.md §9) ──────────────────────────────────────────

/** 화면이 바이트를 꺼내지 못한 파일 자리의 번호: 50MB 넘음 · 보안 프로그램 잠금 · 넣은 뒤 지워짐(지금 의사랑 칸과 같음) */
export type UisFileFailure = Extract<UisRefuseCode, 'E-UIS-TOO-BIG' | 'E-UIS-UNREADABLE'>

/**
 * 화면 → 통계 Worker: 합치기. files = 넣은 차례 그대로 파일 바이트(transfer) 또는 꺼내지 못한 자리의 번호 — 파일 이름은 가지 않는다.
 * today · closeToday · groups · sunap · monthOnce는 지금 비트 load와 같은 뜻(loadJob에 그대로 넘김). groups는 열쇠 · 코드만
 */
export type StatsUisMergeRequest = {
  type: 'uis-merge'
  streamId: string
  files: Array<ArrayBuffer | UisFileFailure>
  today: string
  closeToday: boolean
  groups?: RxGroupDef[]
  sunap?: StatsSunapGroups
  monthOnce?: MonthOnceAsk
}

/**
 * 화면 → 통계 Worker: 그 합치기(streamId)의 답을 화면이 받았나(AC-11109.5). 답은 없다. 화면이 시간 한도를 넘겨 포기했거나 실패로 끝났으면
 * took false — Worker는 그 합치기가 바꾼 창 메모리 · 통계 메모리를 그 앞 상태로 되돌린다(화면이 아는 '합친 것'과 같게). took true면 되돌릴 앞 상태를 버린다
 */
export type StatsUisSettleRequest = { type: 'uis-settle'; streamId: string; took: boolean }

/**
 * 화면 → 통계 Worker: 이 PC에 둔 달 자료(자료 불러오기, spec uis-helper AC-18109.4)를 창 메모리에 넣기. 자료는 의사랑 도우미 통로의 포트로만 온다.
 * span = 볼 기간(걸친 달을 통째로 읽음, null이면 가진 달 모두). 나머지는 uis-merge와 같은 뜻이고 답도 같다(`uis-merged`, 받았는지는 uis-settle)
 */
export type StatsUisStoreRequest = Omit<StatsUisMergeRequest, 'type' | 'files'> & { type: 'uis-store'; span: DateRange | null }

/** 화면 → 통계 Worker: 창 메모리 전체로 합본 만들기. 합본 정보 '만든 때' = `{today} {nowHm}`(HH:MM) */
export type StatsUisHapbonRequest = { type: 'uis-hapbon'; streamId: string; today: string; nowHm: string }

/**
 * 통계 Worker → 화면: 합친 결과(숫자 · 날짜 · 종류 · 처방 코드만 — 차트번호 · 이름 · 생년월일 · 동네 없음, AC-11109.2).
 * files = 파일마다 결과(넣은 차례) · notices = E-UIS-REPLACED · coverage = 종류별 덮은 날 · codes = 처방 목록 사용자코드(복사용) ·
 * range = 합친 범위 · save = 저장 계획(지금 UisPlan) · rxPeriods = 처방량 기간마다 코드별 합 · codeDays = [날, 코드, 처방 기록 건수] ·
 * view = 지금 비트 load 답과 같은 StatsLoaded(덮은 날이 하나도 없으면 — 처방 목록만 — null) ·
 * gaps = 이 PC에 저장해 둔 못 받은 것(uis-store 답에만, 처방 이름 · 날짜)
 */
export type UisMergeReply = {
  files: UisMergeFileResult[]
  notices: UisMergeNotice[]
  coverage: UisCoverage
  codes: string[]
  range: DateRange | null
  save: UisPlan
  rxPeriods: RxPeriod[]
  codeDays: Array<[day: Ymd, code: string, count: number]>
  view: StatsLoaded | null
  gaps?: UisMonthGaps[]
}
