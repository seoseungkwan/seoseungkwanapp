import type { BoardAppt, BoardTotals } from '@/lib/analytics/board'
import type { StayCodes } from '@/lib/analytics/board/stays'
import type { RxGroupDef } from './analysis'
import type { ClinicReportNumbers } from './clinicReport'
import type { CourseTotals } from './course'
import type { DateRange } from './dates'
import type { YearAsk, YearTotals } from './freshYear'
import type { InjWeekView, StatsInjWeekRequest } from './injWeek'
import type { MonthOnceAsk } from './monthOnce'
import type { DayPayload, MonthPayload, MonthSections } from './payload'
import type { DoctorBreakdown, SunapRates } from './sunap'
import type { StatsUisHapbonRequest, StatsUisMergeRequest, StatsUisSettleRequest, StatsUisStoreRequest, UisMergeReply } from './uisMerge'

// 화면 ↔ 통계 Worker가 주고받는 모양. 화면이 받는 값에는 차트번호·환자 번호·진료 줄·접수 줄이 없다(AC-505.5)

// 기간 합계의 확인 건수: 차트번호 없는 내원·중복 내원·첫 내원 못 찾은 환자. 하나라도 0이 아니면 품질 incomplete
export type StatsChecks = { noChart: number; duplicate: number; noFirst: number }

export type StatsLoaded = {
  range: DateRange
  // 저장할 덮은 기간 = [from, min(to, 끝난 마지막 날)], 끝난 마지막 날 = 오늘 진료 끝이면 오늘, 아니면 어제. 비면 null.
  // (요약 buildSummary에 넣는 덮은 기간은 [from, min(to, 오늘)]이라 다르다 — 오늘 줄은 partial이다)
  covered: DateRange | null
  quality: 'valid' | 'incomplete'
  checks: StatsChecks
  months: MonthPayload[] | null // incomplete면 null
  days: DayPayload[] | null // incomplete면 null
  // 달 줄마다 같은 달의 세 칸 합계(spec stats-bit-ai AC-2901.1). v3 답이면 늘 있고 incomplete면 null, v2 답이면 열쇠가 없다(AC-2901.6).
  // 묶음 이름과 수, 원장님 이름·매출뿐이다. 통계 탭이 비트 저장에 함께 싣는다
  sections?: MonthSections[] | null
  report: { daily: ClinicReportNumbers[]; monthly: ClinicReportNumbers[] }
  // 우리 의원 경험(dx-course REQ-21803): course를 물었을 때만 있다. 상병 코드 · 묶음 열쇠와 수뿐이다. 상병 줄이 없는 옛 도우미 답이면 null
  course?: CourseTotals | null
  // 신환 1년(fresh-year REQ-21902): year를 물었을 때만 있다. 다음 조각을 기다리면 'more', 마지막 조각이면 합계뿐이다. 금액 줄이 없는 옛 도우미 답이면 null
  year?: YearTotals | 'more' | null
}

// 처방별 신환·재진(AC-509.4). 처방마다 수와 이름뿐이다. 환자 번호·진료 줄은 Worker 밖으로 나오지 않는다
export type RxSplitLine = { code: string; label: string; newPatients: number; returning: number; total: number }
export type RxSplit = {
  from: string
  to: string
  visits: number
  patients: number
  newPatients: number
  returning: number
  lines: RxSplitLine[]
  invalidCodes: number
}
export type RxSplitDay = { date: string; visits: number; patients: number; newPatients: number; returning: number; lines: RxSplitLine[] }
// lines·days의 줄은 합계가 큰 차례(같으면 코드 순)이고 처방 줄뿐이다.
// text는 첫 줄이 비어 있다: Worker에는 병원 이름이 가지 않는다(AC-505.7). 병원 이름을 넣은 글은 화면이 formatRxVisitSplit(병원 이름, split)로 만든다
export type RxSplitView = { kind: 'none' } | { kind: 'split'; split: RxSplit; days: RxSplitDay[]; text: string; headline: string }

// ── 비트 전용 세 칸(stats-bit-sections): 환자 구성 · 시간대별 접수 · 원장님별 ──
// 묶음 이름(연령대·보험·동네·원장님 이름)과 수뿐이다. 차트번호·생년월일·주소 앞부분·접수 줄·진료의 코드는 없다(AC-2702.4)

// row = 보통 줄 · rest = '그 밖 N곳' · noTown = '동 없는 주소' · none = '생년월일 없음'·'주소 없음'. 증감은 row에만 있다(AC-2703.9)
export type MixRowKind = 'row' | 'rest' | 'noTown' | 'none'
// people = 명(서로 다른 환자) · visits = 건(접수) · share = people ÷ 묶음 전체 명(0~1) · previous = 견줄 기간의 명(견주지 않거나 row가 아니면 null)
export type MixRow = { label: string; people: number; visits: number; share: number; kind: MixRowKind; previous: number | null }
// compared = 견줄 기간도 세었는지. 줄은 화면에 보이는 차례다(연령대는 나이 차례, 나머지는 명이 큰 차례)
export type PatientMix = {
  total: { people: number; visits: number }
  compared: boolean
  age: MixRow[]
  insurance: MixRow[]
  city: MixRow[]
  town: MixRow[]
}
// 증감 글자(DeltaView와 같은 모양). text에는 ▲▼가 없다: 화면이 dir로 붙인다(DeltaText와 같음)
export type MixDelta = { dir: 'up' | 'down' | 'flat' | 'none'; text: string; srText: string }

// 시간대별 접수. weekday 1=월 … 7=일, cells는 hours와 같은 차례의 접수 합계(평균은 화면이 openDays로 나눈다)
export type VisitHourRow = { weekday: number; openDays: number; cells: number[] }
export type VisitPeak = { weekday: number; hour: number; average: number }
export type VisitHours = { hours: number[]; rows: VisitHourRow[]; unknown: number; peak: VisitPeak | null }

// 원장님별. amount는 원 단위 정수, perVisit = 매출 ÷ 내원의 원 미만을 버린 값(내원 0이면 null), share = 매출 ÷ 합계 매출(합계 0이면 null)
export type DoctorRow = {
  label: string
  patients: number
  newPatients: number
  visits: number
  amount: number
  perVisit: number | null
  share: number | null
}
export type DoctorTable = { kind: 'table'; rows: DoctorRow[]; total: DoctorRow }
export type DoctorsView = { kind: 'single' } | DoctorTable

// 몇 번까지 받나(stats-insights AC-6103.1) 묶음 한 줄. group = 묶음 열쇠(불러올 때 실은 RxGroupDef.id, 이름은 화면이 붙인다). 환자 번호는 없다.
// n = 대상(첫 내원일이 불러온 기간 안이고 그 묶음을 받았고, 마지막으로 받은 날이 자료 끝 날 − 30일보다 앞이거나 같은 환자),
// atLeast = 1·2·3·4·5·6회 이상 인원, ten = 10회 이상, once = 1회만(= atLeast[0] − atLeast[1]), average = 평균 횟수(소수 1자리 반올림),
// drop = 가장 많이 빠지는 곳 k(1~5, k회 이상 − (k+1)회 이상이 가장 큰 k, 같으면 작은 k). 횟수 = 그 묶음을 받은 서로 다른 날 수
export type DropoffLine = {
  group: string
  n: number
  atLeast: [number, number, number, number, number, number]
  ten: number
  once: number
  average: number
  drop: number
}

// 신환 1명당 매출(bit-total AC-6911.1) 받은 치료별 한 줄. groups = 그 달 안에 받은 묶음 열쇠(불러올 때 실은 RxGroupDef.id, 그 차례, 이름은 화면이 붙인다).
// [] = 진료만(묶음을 하나도 안 받음), null = '그 밖'(인원 5명 미만 조합과 인원 6번째부터의 조합을 합친 줄). n = 인원, average = 1명당 금액(원 미만 버림)
export type PatientValueLine = { groups: string[] | null; n: number; average: number }
// 한 달의 대상 = 그 달 센 기간에 신환 날 표시가 있는 접수 줄의 서로 다른 환자. 금액은 원 단위 정수(환불이 더 크면 음수일 수 있다).
// n = 대상 수, average = 1명당 평균(원 미만 버림), times = 1명당 내원 횟수(소수 1자리 버림), perVisit = 한 번 올 때 평균(전체 금액 ÷ 전체 내원, 버림).
// lines = 받은 치료별(평균이 작은 순, '그 밖'은 맨 끝). 대상이 없으면 n 0·숫자 0·lines []. 환자 번호·환자별 금액은 없다
export type PatientValue = { n: number; average: number; times: number; perVisit: number; lines: PatientValueLine[] }
// 그 달 신환 1명당 매출 한 줄(bit-total AC-6911.1). month = 'YYYY-MM', to = 센 끝 날(그 달 말일과 메모리 끝 날 가운데 이른 날, 센 기간 = 그 달 1일 ~ to)
export type MonthValue = PatientValue & { month: string; to: string }
// 고른 기간 그대로 센 신환 1명당 매출(pv-month AC-7201.1). from·to = 묻기의 고른 기간(센 기간 그대로)
export type PeriodValue = PatientValue & { from: string; to: string }

// ── 원장님별 진료(spec room-rx REQ-9901) ─────────────────────────────
// 병원이 처방 코드로 만든 줄(신환 재방문 fresh · 총투여량 dose). 이름·코드만, 환자 칸 없음(저장은 stats_doctor_lines)
export type DoctorLine = { name: string; codes: string[] }
export type DoctorLines = { fresh: DoctorLine[]; dose: DoctorLine[] }
// 도우미 v6 양 줄(Worker 메모리에만). p = 메모리 환자 번호, d = YYYY-MM-DD, code = 대문자 처방 코드, qty = Σ 투여량 × 일수(소수 셋째 자리까지)
export type DoseLine = { p: number; d: string; code: string; qty: number }
// 원장님마다 한 칸(DoctorRxView.doctors 차례)
export type Per = number[]
// 칸 셋: sum = 기간 전체, week = 월~일 일곱 칸(0 = 월 … 6 = 일), month = 기간에 걸친 달마다(YYYY-MM, 빈 달도)
export type Split<T> = { sum: T; week: T[]; month: { key: string; value: T }[] }
// 다시 온 간격: counted = 센 기준 날(d + 30 ≤ 불러온 끝 날), d7·d14·d30 = 간격 ≤ 7·14·30일, days = 30일 안 간격의 합
export type RxInterval = { counted: Per; d7: Per; d14: Per; d30: Per; days: Per }
// 몇 번 왔나(기간 합만): patients = 환자 수, times = 1·2·3·4회 이상 환자 수, sum = 횟수 합
export type RxTimes = { patients: Per; times: [Per, Per, Per, Per]; sum: Per }
// 기준 묶음 하나: key = 기준 묶음 열쇠, with = 함께 본 묶음 열쇠(불러온 차례, 기준 뺌, withCounts와 같은 차례),
// only = 다른 묶음이 하나도 안 맞은 기준 날, waiting = 30일이 다 지나지 않아 간격을 못 센 기준 날 수(기간 합, 원장님 모두)
export type DoctorRxBase = {
  key: string
  with: string[]
  base: Split<Per>
  withCounts: Split<Per>[]
  only: Split<Per>
  interval: { visit: Split<RxInterval>; base: Split<RxInterval> }
  waiting: number
  times: { visit: RxTimes; base: RxTimes }
}
// 신환 재방문 창 하나: cohort = d + N ≤ 불러온 끝 날인 신환 날, within = 그중 d 다음 날부터 d + N일 안에 다시 온 수
export type FreshWindow = { cohort: Split<Per>; within: Split<Per> }
// line: null = 모든 신환, 숫자 = DoctorLines.fresh 줄 차례
export type FreshRow = { line: number | null; d7: FreshWindow; d14: FreshWindow; d30: FreshWindow }
// 처방별 비교: counts = 묶음이 맞은 진료 건, codes = 기간 합에서 묶음 넣는 처방 코드(대문자)마다 건수(합이 0인 코드는 없음)
export type CompareGroup = { key: string; counts: Split<Per>; codes: { code: string; counts: Per }[] }
// 총투여량: line = DoctorLines.dose 줄 차례, n = 줄이 맞은 진료 건, q = 그 진료 건의 줄 코드 양 합(소수 셋째 자리, 양 자료가 없으면 null)
export type DoseRow = { line: number; n: Split<Per>; q: Split<(number | null)[]> }
// one = 기간 안 접수 줄의 진료의 코드가 하나 이하. ready의 doctors = 원장님 이름(진료 건 많은 차례), visits = 진료 건(처방별 비교의 분모).
// 차트번호·환자 번호·환자별 날짜·진료의 코드는 없다(AC-9901.12)
export type DoctorRxView =
  | { kind: 'one' }
  | {
      kind: 'ready'
      doctors: string[]
      visits: Split<Per>
      bases: DoctorRxBase[]
      fresh: FreshRow[]
      compare: CompareGroup[]
      dose: DoseRow[]
      hasDose: boolean
    }

// 고른 기간의 세 칸 보기(AC-2702.1·AC-2702.3). none = 불러온 적 없음·고른 기간이 불러온 범위 밖, old-helper = 옛 도우미(v2) 답.
// mix는 [전체]·[신환] 둘 다, 동네는 [구·시]·[동] 둘 다 싣는다: 단추를 눌러도 Worker에 다시 묻지 않는다.
// sunap = 통계 '예약·전환'의 Block 전환 수(spec sunap-ilji AC-4906.3, 숫자 아홉 칸). 묻기에 묶음 정의(sunap)가 있었을 때만 있다.
// sunapDoctors = 같은 셈의 원장님별 표(spec sunap-doctors AC-5004.1, 원장님 이름과 수만). sunap과 함께만 있고, 원장님이 한 분 이하면 null.
// dropoff = 몇 번까지 받나(stats-insights AC-6103.1). 고른 기간과 상관없이 불러온 범위 전체를 센 묶음마다 한 줄(대상 0인 묶음은 없다).
// 불러올 때 묶음을 실었을 때만 있다(없으면 열쇠가 없다).
// values = 신환 1명당 매출을 달마다(bit-total AC-6911.1·AC-6911.3). 고른 기간과 상관없이 불러온 범위 전체에서 1일이 든 달마다 한 줄(옛 → 새 차례).
// 답에 환자·날 금액 줄(도우미 0.11.0의 v5 pays)이 있었을 때만 있다(없으면 열쇠가 없다 — 화면은 '도우미를 0.11.0으로 올리면 볼 수 있어요').
// period = 신환 1명당 매출을 묻기의 고른 기간 그대로(pv-month AC-7201.2, 통계 탭이 쓴다). values와 같은 때만 있다.
// doctorRx = 원장님별 진료(spec room-rx AC-9903.3). 불러온 메모리에 묶음이 하나 이상일 때만 있다(없으면 열쇠가 없다)
export type BitSectionsView =
  | { kind: 'none' }
  | { kind: 'old-helper' }
  | {
      kind: 'ready'
      mix: { all: PatientMix; new: PatientMix }
      hours: VisitHours
      doctors: DoctorsView
      sunap?: SunapRates
      sunapDoctors?: DoctorBreakdown | null
      dropoff?: DropoffLine[]
      values?: MonthValue[]
      period?: PeriodValue
      doctorRx?: DoctorRxView
    }

// 수납일지 설정에서 고른 Block·물리치료 묶음의 정의(열쇠·코드·빼는 처방·조건만, 이름은 안 감). 둘 다 골랐을 때만 화면이 싣는다(AC-4906.3)
export type StatsSunapGroups = { block: RxGroupDef; pt: RxGroupDef }

// 화면 → Worker. 기간·오늘·"오늘 진료 끝" 표시·통로 요청 id와 묶음 열쇠·코드만 간다(AC-505.7, 묶음은 treatment-trend AC-1205.4).
// 조각은 통로 포트로 따로 온다. groups는 선택 칸이고 없으면 []로 본다(requestLoad는 늘 배열을 싣는다). 묶음 이름은 가지 않는다(AC-1213.3)
export type StatsLoadRequest = {
  type: 'load'
  streamId: string
  from: string
  to: string
  today: string
  closeToday: boolean
  groups?: RxGroupDef[]
  // false면 이 답의 진료 줄·접수 줄을 메모리에 남기지 않는다(나눠 읽기의 다른 조각, stats-load-range AC-3304.1). 없거나 true면 지금처럼 바꾼다
  keep?: boolean
  // 수납일지 Block·물리치료 묶음 정의(열쇠·코드만). 있으면 날 저장 줄마다 그날 Block 전환 아홉 칸(sunap)을 싣는다(admin-view REQ-8018). 없으면 열쇠가 없다
  sunap?: StatsSunapGroups
  monthOnce?: MonthOnceAsk // 있으면 날 줄에 monthOnce·monthOnceTo(·pickOnce)를 싣는다(rx-month-once REQ-4301). 없으면 열쇠가 없다
  report?: false // 보고를 빼고 읽은 답이다(stats.rows에 같은 칸을 보낸 때만, quiet-upload AC-18208.2)
  course?: DateRange // 우리 의원 경험(dx-course REQ-21803): 시작한 날을 셀 기간. 있으면 답에 course를 싣는다. 읽는 기간은 앞 90일 · 뒤 12주를 더한 from · to다
  year?: YearAsk // 신환 1년(fresh-year AC-21902.8): 스물네 달을 여섯 달씩 나눠 읽는 몇 번째 답인가. 0부터 차례로 와야 이어 센다
}
// split의 streamId는 통로 요청이 아니라 requestSplit이 정한 일 번호다. 답을 가려 받는 쓰임은 같다
export type StatsSplitRequest = { type: 'split'; streamId: string; from: string; to: string }
// 세 칸 보기 묻기. streamId는 requestSections가 정한 일 번호다. previous = 견줄 기간(지금 통계 탭의 range.previous, from·to만). 없으면 null(AC-2703.9).
// sunap = Block·물리치료 묶음 정의(있으면 답에 sunapRates를 함께 싣는다, sunap-ilji AC-4906.3). 없으면 열쇠가 없다(지금 모양 그대로).
// lines = 병원이 만든 줄(이름·코드만, room-rx AC-9903.2). 없거나 null이면 빈 줄로 센다
export type StatsSectionsRequest = {
  type: 'sections'
  streamId: string
  from: string
  to: string
  previous: DateRange | null
  sunap?: StatsSunapGroups
  lines?: DoctorLines | null
}
// 통계 카드 새 합계 묻기(spec stats-board AC-10007.1, design.md §4). streamId는 requestBoard가 정한 일 번호(board-N)다.
// previous = 견줄 기간(from·to만, 없으면 null), appts = 예약 탭 예약 여섯 칸(차트·날·시행자·종류·상태·만든 날 — Worker 안에서만 쓴다),
// stay = 환자가 머문 시간 카드의 볼 · 뺄 처방 코드(병원 설정, new-stay design.md '묻기 잇기' — 처방 코드 글자만, 없으면 빈 코드)
export type StatsBoardRequest = {
  type: 'board'
  streamId: string
  from: string
  to: string
  previous: DateRange | null
  today: string
  appts: BoardAppt[]
  stay?: StayCodes
}
// 주차별 주사치료 현황 묻기(StatsInjWeekRequest, inj-week AC-8401.1)는 달 글자·묶음 열쇠만 싣는다(모양은 types/injWeek.ts).
// 의사랑 합치기 · 합본 만들기(StatsUisMergeRequest · StatsUisHapbonRequest, uis-merge design.md §9)는 파일 바이트(이름 없이) · 날짜만 싣는다(모양은 types/uisMerge.ts).
// 이 PC에 둔 달 자료 넣기(StatsUisStoreRequest, uis-helper AC-18109.4)는 기간만 싣고, 자료는 uis-port로 받은 포트(의사랑 도우미 통로)로만 온다.
// 합치기 답을 화면이 받았는지(StatsUisSettleRequest)는 번호와 참/거짓만 싣는다(uis-merge AC-11109.5)
export type StatsWorkerRequest =
  | { type: 'bridge-port' }
  | { type: 'uis-port' }
  | StatsLoadRequest
  | StatsSplitRequest
  | StatsSectionsRequest
  | StatsInjWeekRequest
  | StatsBoardRequest
  | StatsUisMergeRequest
  | StatsUisSettleRequest
  | StatsUisHapbonRequest
  | StatsUisStoreRequest

// Worker → 화면. streamId는 화면이 준 요청 id를 돌려주는 것이다: 시간이 지나 포기한 앞 일의 늦은 답을 다음 일의 답으로 받지 않으려고.
// code는 오류 번호뿐이다(예외 내용을 싣지 않는다)
export type StatsWorkerMessage =
  | { type: 'loaded'; streamId: string; view: StatsLoaded }
  | { type: 'split-result'; streamId: string; view: RxSplitView }
  | { type: 'sections-result'; streamId: string; view: BitSectionsView }
  | { type: 'inj-week-result'; streamId: string; view: InjWeekView } // 원장님 이름·달·날짜 칸·숫자만(inj-week AC-8401.5)
  | { type: 'board-result'; streamId: string; totals: BoardTotals | null } // 합계만(검사를 지난 탭만, 못 세면 null — stats-board AC-10024.1)
  | { type: 'uis-merged'; streamId: string; reply: UisMergeReply } // 숫자 · 날짜 · 종류 · 처방 코드만(uis-merge AC-11109.2)
  // 합본 바이트(transfer)와 이름. 환자 줄이 든 파일이라 화면은 받자마자 saveFile에만 넘긴다(uis-merge AC-11113.2 · AC-11115.3)
  | { type: 'uis-hapbon-result'; streamId: string; bytes: ArrayBuffer; fileName: string }
  | { type: 'failed'; streamId: string; code: string }
