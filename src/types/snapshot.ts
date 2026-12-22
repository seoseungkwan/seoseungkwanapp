import type { BoardTotals } from '@/lib/analytics/board'
import type { ClinicReportNumbers } from './clinicReport'
import type { DoctorBreakdown, SunapRates } from './sunap'
import type { UisCaps } from './uisMerge'
import type { BitSectionsView, DoctorLines, DoctorRxView, DoctorsView, DropoffLine, MonthValue, PatientMix, PeriodValue, RxSplit, RxSplitView, StatsChecks, VisitHours } from './stats'

// 통계 통째 저장본(spec stats-snapshot, ADR-061). 그 병원 비트 PC가 저절로 올리기 마지막 할 일로 기간 단추·달마다 비트 칸 결과를
// 표 stats_snapshots에 두고, 관리자 '보는 의원'이 그 병원 화면과 같은 칸으로 그린다.
// 몸은 Worker가 이미 화면에 주는 합계(묶음 이름·원장님 이름·처방 코드·수·금액)뿐이다. 차트번호·환자 번호·환자별 날짜·주소 앞부분·생년월일은 없다.
// 모양 검사는 lib/payload/validate.ts validateSnapshotRow 한 곳(저장 전·읽은 뒤)

// 기간 열쇠: 빠른 단추 넷 · 달 번호 고리 m01~m12(그 번호 달 하나, 어느 해 달인지는 span이 정한다) ·
// 올해 ytd(1월 1일 ~ 지난달 말일, 견줄 기간 = 작년 같은 범위, spec stats-board AC-10007.1) · 기간과 상관없는 칸 all
export type SnapshotMonthKey = 'm01' | 'm02' | 'm03' | 'm04' | 'm05' | 'm06' | 'm07' | 'm08' | 'm09' | 'm10' | 'm11' | 'm12'
export type SnapshotQuickKey = 'q7d' | 'q30d' | 'q90d' | 'q12m'
export type SnapshotKey = SnapshotQuickKey | SnapshotMonthKey | 'ytd' | 'all'
// bit·split·rx·board = q*·m*·ytd 열쇠만, wide·report = all만
export type SnapshotPart = 'bit' | 'split' | 'rx' | 'wide' | 'report' | 'board'
/** 센 기간. all은 from~to = 읽은 범위, prevFrom·prevTo null */
export type SnapshotSpan = { from: string; to: string; prevFrom: string | null; prevTo: string | null }

// bit = 환자 구성(동네 5명 미만 줄은 '그 밖'으로 접음)·시간대별 접수·원장님별·Block 전환·원장님별 Block 전환·신환 1명당 기간 값·확인 건수
export type SnapshotBitBody = {
  v: 1
  mix: { all: PatientMix; new: PatientMix }
  hours: VisitHours
  doctors: DoctorsView
  sunap: SunapRates | null
  sunapDoctors: DoctorBreakdown | null
  period: PeriodValue | null
  checks: StatsChecks
}
// split = 처방별 신환·재진(글·날짜별 줄은 두지 않는다 — 화면이 다시 만든다)
export type SnapshotSplitBody = { v: 1; split: RxSplit | null }
// rx = 원장님별 진료와 그때 실은 만든 줄(신환 재방문·총투여량 줄 번호가 이 줄을 가리킨다)
export type SnapshotRxBody = { v: 1; doctorRx: DoctorRxView; lines: DoctorLines }
// wide = 메모리 전체 값(몇 번까지 받나·달마다 신환 1명당). 열쇠마다 같아 all 한 줄
export type SnapshotWideBody = { v: 1; dropoff: DropoffLine[] | null; values: MonthValue[] | null }
// report = 원장님 보고 숫자: 어제 일일 한 벌, 그 달·앞 달 월말 두 벌
export type SnapshotReportBody = { v: 1; daily: [ClinicReportNumbers]; monthly: [ClinicReportNumbers, ClinicReportNumbers] }
// board = 통계 카드 새 합계(Worker 'board' 일 답, spec stats-board AC-10007.1). 탭 합계 모양은 lib/payload/board가 본다
// uis = 의사랑 자료로 센 저장본에만 있다(spec uis-helper AC-18110.2): 보는 쪽이 카드마다 까닭 글을 같은 규칙으로 고르게
export type SnapshotBoardBody = { v: 1; totals: BoardTotals; uis?: UisSavedCaps }
/** 할 수 있는 것 표 · 센 끝 날 · 못 받은 것의 이름(처방 이름 · 날짜, 많아야 20) */
export type UisSavedCaps = { caps: UisCaps; asOf: string; misses: string[] }
export type SnapshotBodies = {
  bit: SnapshotBitBody
  split: SnapshotSplitBody
  rx: SnapshotRxBody
  wide: SnapshotWideBody
  report: SnapshotReportBody
  board: SnapshotBoardBody
}

/** 저장·읽기 한 줄. asOf = 자료 끝 날 'YYYY-MM-DD' */
export type SnapshotRow = {
  [P in SnapshotPart]: { key: SnapshotKey; part: P; asOf: string; span: SnapshotSpan; sig: string; body: SnapshotBodies[P] }
}[SnapshotPart]
export type SavedSnapshotRow = SnapshotRow & { updatedAt: string }
/** 저장 표시(몸 없음) */
export type SnapshotMark = { key: SnapshotKey; part: SnapshotPart; asOf: string; sig: string; span: SnapshotSpan; updatedAt: string }

/** 보는 쪽이 고른 기간 → 읽을 열쇠 */
export type SnapshotWant = { kind: 'key'; key: Exclude<SnapshotKey, 'all'>; month: string | null } | { kind: 'custom' } | { kind: 'old' }
export type SnapshotReady = {
  kind: 'ready'
  key: Exclude<SnapshotKey, 'all'>
  bit: Extract<BitSectionsView, { kind: 'ready' }>
  split: Extract<RxSplitView, { kind: 'split' }> | null
  lines: DoctorLines | null
  checks: StatsChecks
  updatedAt: string
  asOf: string
  stale: boolean
  /** 같은 열쇠 board 줄의 합계(bit 줄과 같은 저장일 때만, 없으면 null — spec stats-board AC-10007.4). 옛 값은 열쇠가 없다 */
  board?: BoardTotals | null
  /** 의사랑 자료로 센 저장본이면 그 board 줄의 할 수 있는 것 표(spec uis-helper AC-18113.4) */
  uis?: UisSavedCaps | null
}
export type SnapshotKeyState = { kind: 'none' } | { kind: 'custom' } | { kind: 'old' } | SnapshotReady
export type SavedReport = { numbers: { daily: ClinicReportNumbers[]; monthly: ClinicReportNumbers[] }; updatedAt: string; asOf: string; stale: boolean }
/** months = m 열쇠 board 줄 'YYYY-MM'(span 첫날의 달) → 합계(12달 그림용, 고른 기간과 상관없음, spec stats-board AC-10007.4) */
export type ComposedSnapshot = { key: SnapshotKeyState; report: SavedReport | null; months?: Partial<Record<string, BoardTotals>> }
