// 환자 탭(F/U 명단 · 정기 주사 문자 명단) 계산 모양. 계산은 lib/patients(환자 자료 구역)가 한다.
// 날짜는 모두 'YYYY-MM-DD' 글자다(원본 양지바른의 Date 값을 글자로 바꿈).

import type { RevisitColumn } from '@/lib/patients/revisit'
import type { KakaoScreenMessage, KakaoWorkerMessage } from '@/workers/kakao/messages'
import type { ShareHead, SharePush, ShareRow } from './claimShare'

// ── F/U 계산(lib/patients/followup.ts, 원본 revisit_schedule.html 옮김) ─────────────

export type FuKind = '예정' | '조건부' | ''

// 원본 visitKind: 다음에 왜 오는지
export type VisitKind = '주사' | 'F/U'

// 원본 parseFU의 답. sortDate는 날짜가 잡혔을 때만(N월 초·미정은 null).
// visit은 이미 정한 종류(원본에 없음, 병원이 정한 차트 낱말로 가른 줄을 다시 읽을 때만, spec plan-count AC-14902.4)
export type FuNext = { dateStr: string; sortDate: string | null; kind: FuKind; evidence: string; visit?: VisitKind }

// 원본 prepareSchedule의 내원 하나(같은 내원번호·차트번호 줄을 묶은 것)
export type ChartVisit = {
  visitNo: string
  chart: string
  name: string
  date: string
  recordedAt: string // 'YYYY-MM-DDTHH:mm:ss' 또는 ''(시각 없음)
  lines: string[]
  next: FuNext
  tx: string
  site: string
  /** 그날 진료한 원장님 코드(spec fu-doctor). 빈 글은 모름, 칸이 없으면 도우미가 주지 않은 것 */
  doctor?: string
}
/** 원장님 한 분: 비트 코드와 이름(비트에 없으면 null) */
export type VisitDoctor = { code: string; name: string | null }

export type PreparedSchedule = { visits: ChartVisit[]; latest: Record<string /* 차트번호 */, ChartVisit> }

export type PhoneToken = { number: string; raw: string }
export type PhoneTokens = { values: PhoneToken[]; invalid: boolean }

// 원본 preparePhones의 답 중 명단에 쓰는 칸. map: 차트번호(앞자리 0 뗀 것도) → 번호(번호가 하나인 차트만)
export type PreparedPhones = { map: Record<string, string>; loaded: boolean; count: number; missing: boolean }
export type PhoneBook = Pick<PreparedPhones, 'map' | 'loaded'>

// 원본이 화면 칸(document.getElementById)에서 읽던 값
export type ScheduleOptions = { includeCond: boolean; includePast: boolean; base: string }
export type VisitFilter = { kind: '' | VisitKind; from?: string; to?: string }
export type PasteOptions = { from?: string; to?: string; withDate: boolean }

// 원본이 멈추는 곳(throw new Error). 오류 번호는 모두 E-PATIENTS-SOURCE이고 이유는 이 목록뿐(환자 값을 싣지 않는다).
// 화면은 오류 번호 줄에 이 낱말을 그대로 붙여 진단에 쓴다(patients-source-reason). 목록 밖 글은 그리지 않는다
export const PATIENTS_SOURCE_REASONS = [
  'header-missing',
  'header-duplicate',
  'row-unreadable',
  'visit-number-empty',
  'visit-conflict',
  'no-visits',
  'phone-column-missing',
  'phone-column-duplicate',
  'phone-conflict',
] as const
export type PatientsSourceReason = (typeof PATIENTS_SOURCE_REASONS)[number]

export const isPatientsSourceReason = (x: unknown): x is PatientsSourceReason =>
  typeof x === 'string' && (PATIENTS_SOURCE_REASONS as readonly string[]).includes(x)

// ── 정기 주사 계산(lib/patients/recall.ts, 원본 revisit_source_boot.js 옮김) ─────────────

// 쌓인 기록 하나: 원본 ingest 모양 그대로
export type RecallRecord = { chart: string; name: string; date: string; codes: string[]; text: string; phone: string }
// readThrough(마지막으로 읽은 날)와 asked만 원본에 없다.
// asked: 다 읽은 코드와 처음 읽은 날(spec plan-count AC-14904.3). 없으면 A49·A32와 from으로 본다
export type RecallHistory = { from: string | null; readThrough: string | null; records: RecallRecord[]; asked?: { codes: string[]; from: string } }

// ── 병원이 정한 정기 주사(lib/patients/injections.ts, spec plan-count REQ-14901) ─────────────

// times번을 gapDays일마다 맞고, 다 맞은 뒤(한 번이면 맞을 때마다) months달 뒤에 다시 맞는다. 환자 값이 아니라 병원 설정이다
export type InjectionCode = { code: string; name: string }
export type InjectionItem = {
  id: string
  enabled: boolean
  label: string
  codes: InjectionCode[]
  /** 차트에 적는 이름 */
  words: string[]
  times: number
  gapDays: number
  months: number
}
// 화면이 plan에 싣는 값. 못 읽었으면 번호만(정기 주사는 그 번호로 멈추고 F/U는 기본 낱말로 읽는다, AC-14904.2)
export type InjectionsPlan = { ok: true; items: InjectionItem[] } | { ok: false; code: string }

// ── 보기 모양(Worker → 화면, design.md '계산 모양') ───────────────────────────────

export type FollowupRow = {
  key: string
  chart: string
  name: string
  phone: string
  lastVisit: string
  next: string // YYYY-MM-DD
  nextLabel: string // 원본 dateStr
  plan: '예정' | '조건부'
  visitKind: VisitKind
  site: string
  tx: string
  evidence: string
  contacted: boolean
  // '리비짓에 넣음' 표시(contact.marks의 v|줄 열쇠, spec patients-excel AC-9606.5). Worker는 늘 참·거짓을 넣는다
  revisit?: boolean
  /** 이 예정을 적은 원장님 코드. 빈 글은 모름(spec fu-doctor AC-15702.1) */
  doctor?: string
}
export type UndecidedRow = {
  key: string
  chart: string
  name: string
  phone: string
  lastVisit: string
  nextLabel: string
  evidence: string
  revisit?: boolean
  /** 병원이 정한 차트 낱말로 가른 종류(spec plan-count AC-14902.4). 정한 낱말이 없으면 없다 */
  visitKind?: VisitKind
  doctor?: string
}
export type FollowupView = {
  read: { from: string; to: string }
  base: string // 원본 baseDate
  rows: FollowupRow[]
  undecided: UndecidedRow[]
  phoneLoaded: boolean
  marksLoaded: boolean // store.load가 됐는가(AC-604.8)
  /** 31~92일 전 기록까지 이었는가(spec plan-count AC-14905.2). 없거나 거짓이면 최근 30일로만 만든 명단이다 */
  full?: boolean
  /** 읽은 기록에 있는 원장님. 옛 도우미면 없다(spec fu-doctor) */
  doctors?: VisitDoctor[]
}
export type RecallRow = {
  key: string
  ruleId: string
  label: string
  months: number
  chart: string
  name: string
  phone: string
  last: string
  due: string
  status: string
  evidence: string
  contacted: boolean
  /** '보냄'으로 표시한 날 YYYY-MM-DD(spec kakao-alimtalk AC-11321.3). 안 했으면 없음 */
  contactedOn?: string
  revisit?: boolean
}
export type RecallCoverage = {
  records: number
  from: string | null
  short: { label: string; months: number }[]
  trimmed: number // handler가 채움: 30MB에 맞추려 이번에 뺀 오래된 기록 수(AC-604.6)
  /** 이 PC의 의사랑 자료로 만든 명단이 모르는 것(spec uis-helper AC-18115.3). 수와 날짜뿐이다. 비트 명단에는 없다 */
  notes?: string[]
}
export type RecallView = { rows: RecallRow[]; coverage: RecallCoverage }
export type ContactCount = { followup_left: number; injection_left: number }

// ── 비트 명단: 예약 문자 명단 · 장기 미방문 명단(lib/patients/reservations.ts·lapsed.ts, spec patients-bit-lists) ─────
// 도우미 contact.targets {kind:'reservation'|'lapsed'} 답을 읽은 모양(…Entry·…Data)은 Worker 메모리에만 있다(차트번호 포함).
// 화면 줄(…Row)에는 차트번호 칸이 없다. 차트번호는 줄 열쇠(key) 안에만 있고, 줄 열쇠가 곧 도우미 저장(contact.marks)의 표시 열쇠다(AC-2802.7·2803.8·2804.5)

// 예약 하나(AC-2801.2). key는 s|차트번호|예약 시각(차트번호가 없으면 빈 글). 같은 열쇠가 또 오면 뒤에 |2·|3을 붙인다
export type ReservationEntry = {
  key: string
  chart: string | null
  name: string // 없으면 ''
  phone: string // 없으면 ''
  at: string | null // 예약 시각 yyyyMMddHHmm(도우미 글 그대로). 의사랑 표에는 시각이 없어 null(spec uis-helper AC-18115.2)
  day: string // 예약 날 YYYY-MM-DD
  status: string | null // 비트 접수 상태(OcmComStt): WR·NR(예약 대기)·CR(예약 취소)·WN 등. 의사랑 표에는 없어 null
  rsv: string | null // 비트 예약 표시(RsvSts): OC·OS 등
  came: boolean // 그날 같은 차트로 센 접수가 있음
  cameAfter: string | null // 예약 날 다음 날부터 오늘까지 처음 온 날 YYYY-MM-DD
}
// known: 예약을 받은 날(의사랑만). 없으면 기간 안 모든 날을 안다. 여기 없는 날의 수는 0이 아니라 모름이다
export type ReservationData = { from: string; to: string; today: string; rows: ReservationEntry[]; known?: ReadonlySet<string> }

// 고른 날 예약 줄(AC-2803.1). time은 '오전 9:00' 글(모르면 null), sent는 보냄 표시가 있음
export type ReservationRow = { key: string; time: string | null; name: string; phone: string; sent: boolean }
// 처음 고를 날(AC-2803.0). note는 내일이 아닌 날을 골랐을 때의 안내 글
export type ReservationPick = { preset: 'tomorrow' | 'after' | 'custom'; day: string; note: string | null }
// [내일]·[모레] 단추의 인원수. null은 모름(그 날 예약을 안 받음)
export type ReservationCounts = { tomorrow: number | null; after: number | null }
export type MissedMark = '예약 취소' | '예약 그대로'
// 지난 예약 중 안 오신 분 줄(AC-2803.5). day는 예약 날, after는 그 뒤 처음 온 날(YYYY-MM-DD). mark null은 취소인지 모름
export type MissedRow = { key: string; day: string; time: string | null; name: string; phone: string; mark: MissedMark | null; after: string | null }
// 예약 N건(total) 중 안 오신 분 M건(missed) · P%(percent) · 아직 안 오신 분 K명(notYet). 아직 안 오신 분만 거르기와 상관없다(AC-2803.6)
// blank: 기간 가운데 예약을 안 받아 세지 못한 날 수(의사랑만)
export type MissedSummary = { total: number; missed: number; percent: number; notYet: number; blank?: number }

// 장기 미방문 환자 하나(AC-2801.3). key는 l|차트번호|마지막 내원일(YYYYMMDD, 도우미 글 그대로). 다시 왔다가 또 끊기면 새 열쇠다
export type LapsedRx = { code: string; name: string | null }
export type LapsedEntry = {
  key: string
  chart: string
  name: string // 없으면 ''
  phone: string // 없으면 ''
  last: string // 마지막 내원일 YYYY-MM-DD
  visits: number // 진료 받은 날 수
  reserved: boolean // 오늘 이후 예약 대기가 있음
  rx: LapsedRx[] // 마지막 진료 처방(처음 나온 차례, 20개까지)
  atLeast?: true // visits보다 많을 수 있음(이 PC 자료가 시작한 날 앞은 모름, 의사랑만)
}
// since: 이 날부터의 자료로 만들었다(의사랑만). 그 앞에 마지막으로 온 분은 모른다
export type LapsedData = { from: string; to: string; today: string; rows: LapsedEntry[]; since?: string }

// 마지막 내원 묶음: 1~3달 · 3~6달 · 6~12달 · 1~2년(AC-2804.1)
export type LapsedBucket = '1-3' | '3-6' | '6-12' | '12-24'
// 통계 탭 '처방 추세' 묶음(stats_rx_groups)의 이름·코드. 화면이 읽어 그대로 넘긴다(AC-2804.6)
export type LapsedGroup = { name: string; codes: readonly string[] }
// 마지막 진료 고르기(AC-2804.7): 전체 · 묶음 이름 하나 · 묶음 없음
export type LapsedRxPick = { kind: 'all' } | { kind: 'group'; name: string } | { kind: 'none' }
export type LapsedFilters = { bucket: LapsedBucket; rx: LapsedRxPick }
// 표 줄(AC-2804.3). groups는 겹치는 묶음 이름(묶음 차례), 없으면 rxNames에 처방 이름 두 개까지(AC-2804.6)
export type LapsedRow = {
  key: string
  name: string
  phone: string
  last: string // YYYY-MM-DD
  daysAgo: number
  visits: number
  atLeast?: true // 'N번 이상'
  reserved: boolean
  contacted: boolean
  groups: string[]
  rxNames: string[]
}
// 묶음마다 사람 수. null은 모름(자료가 그만큼 길지 않음, 의사랑만)
export type LapsedCounts = Record<LapsedBucket, number | null>
// counts는 고른 마지막 진료 기준 묶음마다 사람 수, range는 고른 묶음의 기간, groupNames는 고른 기간 줄에 나온 묶음 이름(묶음 차례)
export type LapsedView = { rows: LapsedRow[]; counts: LapsedCounts; range: { from: string; to: string }; groupNames: string[] }

// ── 리비짓 캘린더용 줄(lib/patients/revisit.ts, spec revisit-day design.md 2-1, 바탕 patients-excel) ─────────────
// 화면 메모리에만 있다(서버·브라우저 저장소·도우미에 가지 않는다, AC-9605.2)

// F/U 줄(visitKind 있음) · 정기 주사 줄(visitKind null, label = 주사 종류 이름). date는 고르기에만 쓰고 칸에는 넣지 않는다, note는 원장님이 쓴 말·근거 문구
export type RevisitSource = { key: string; name: string; phone: string; chart: string; date: string; visitKind: VisitKind | null; label: string; note: string }
// F/U 날짜 미정 줄(AC-8603.6). key는 날짜 미정 줄 열쇠(f|내원번호|차트번호|)
export type RevisitUndecided = { key: string; name: string; phone: string; chart: string; lastVisit: string; note: string }
// hidden = '아직 안 넣은 분만'으로 뺀 사람 수(넣을 날짜 그날 줄 + 날짜 미정 줄, AC-8602.2)
export type RevisitPick = { rows: RevisitSource[]; undecided: RevisitUndecided[]; hidden: number }
// key는 명단에서 온 줄의 줄 열쇠(더한 줄은 null), initial은 처음 채운 값(파란 칸 판단), note는 파일에 안 들어가는 글.
// fu·missed는 구글 예약 줄만(spec revisit-gcal design.md 3-3): fu = 같은 날 F/U 명단에도 있음, missed = Worker가 번호를 못 찾음. F/U·정기 주사 줄은 없음(거짓)
export type RevisitRow = {
  id: string
  key: string | null
  cells: Record<RevisitColumn, string>
  initial: Record<RevisitColumn, string>
  note: string
  fu?: boolean
  missed?: boolean
}

// ── 구글 예약 명단(spec revisit-gcal design.md 3-2, lib/patients/revisitGcal.ts) ─────────────
// 예약 탭 하루 예약에서 필요한 8칸만(메모·구글 제목·시행자 이름·도착·구글 칸 없음). start는 그날 0시부터 분, len은 분
export type RevisitGcalAppt = {
  id: string
  start: number
  len: number
  name: string
  chart: string | null
  kindName: string
  staffMark: string | null
  cancelled: boolean
}
// 한 분 한 줄. key는 g|{YYYYMMDD}|{차트번호} 또는 g|{YYYYMMDD}|#{가장 이른 예약 id}
export type RevisitGcalRow = {
  key: string
  name: string
  chart: string // 없으면 ''
  phone: string // 찾은 번호 글(없으면 '')
  time: string // HH:MM
  items: string // '도수, 충격파'
  note: string // '10:00 도수 50분 (김) · 10:30 충격파 20분 (박)'
  fu: boolean
  revisit: boolean
}
export type RevisitGcalView = { day: string; rows: RevisitGcalRow[]; cancelled: number; marksLoaded: boolean }

// ── 엑셀 파일(Worker가 만든다, spec patients-excel design.md 3-2) ─────────────────────

export type ExcelTool = 'followup' | 'recall' | 'reservations' | 'lapsed' | 'revisit-followup' | 'revisit-recall' | 'revisit-gcal'
export type ExcelMessage =
  | { type: 'excel'; ask: number; tool: ExcelTool; ok: true; bytes: ArrayBuffer; fileName: string; count: number }
  | { type: 'excel'; ask: number; tool: ExcelTool; ok: false; code: string }

// ── 연락 저장(contact.dat 안쪽, Worker가 만들고 읽는다. design.md 'contact 안쪽 모양') ─────

export type ContactStoreData = {
  v: 1
  marks: Record<string /* 줄 열쇠 */, string /* 연락한 날 YYYY-MM-DD */>
  recall: RecallHistory
  /** 다른 컴퓨터에 아직 못 올린 바꿈(spec account-share, 줄 열쇠마다). 없으면 칸이 없다 */
  pend?: Record<string, MarkChange>
  /** 다른 컴퓨터의 줄까지 이 PC가 본 가장 나중 때(ms). 탭을 다시 연 뒤 처음 맞추기 전에 누른 것도 본 것보다 나중이 되게 한다(시계가 느린 PC) */
  seen?: number
}
/** 표시 바꿈 하나: on = 표시한 날(null이면 풀었다), at = 바꾼 때(ms) */
export type MarkChange = { on: string | null; at: number }

// ── 화면 고르기(다시 읽지 않고 Worker가 거른다, AC-611.1·612.1) ─────────────────────

// doctor: 원장님 코드. 없으면 모두, 빈 글이면 모르는 줄만
export type FollowupFilters = { kind: '' | VisitKind; from?: string; to?: string; includeCond: boolean; includePast: boolean; doctor?: string }
export type RecallFilters = { from: string | null; to: string | null; overdue: boolean }

// 비트 명단 고르기(spec patients-bit-lists, 다시 읽지 않고 Worker가 거른다). day가 null이면 처음 고를 날(firstPick)
export type ReservationFilters = { day: string | null; withDate: boolean; unsentOnly: boolean; missedDays: 7 | 30; notYetOnly: boolean }
// groups는 화면이 읽은 통계 탭 '처방 추세' 묶음(못 읽었으면 null)
export type LapsedListFilters = LapsedFilters & { groups: LapsedGroup[] | null }

// ── 비트 명단 보기 모양(Worker → 화면). 줄 열쇠(key·keys) 밖에는 차트번호가 없다(AC-2802.7) ─────

// 복사 글은 F/U·정기 주사 filtered와 같은 자리(copy.list)에 둔다. 그 두 도구의 다른 복사 칸은 없다(undefined)
type ListCopy<T> = T & { listWithDate?: undefined; phones?: undefined; missingPhones?: undefined }
// copy.keys는 복사 글에 든 줄의 열쇠(복사한 수 = keys.length). [보냄으로 표시 (N명)]이 이 열쇠로 mark-many를 보낸다(AC-2803.8).
// count는 복사한 수(번호 없는 분은 빠진다). marksLoaded: 도우미 저장(contact.marks)을 불러왔는가. 아니면 보냄·연락함은 모두 꺼져 있고 표시는 막는다
export type ReservationListView = {
  day: string // 고른 날(받은 날이 없거나 틀리면 처음 고를 날)
  unknown?: true // 고른 날의 예약을 안 받아 모름(의사랑만). 빈 명단이 '예약 없음'이 아니다
  rows: ReservationRow[]
  copy: ListCopy<{ list: string; keys: string[] }>
  missed: { range: PatientsRange; rows: MissedRow[]; summary: MissedSummary; copy: { list: string; count: number } }
  marksLoaded: boolean
}
export type LapsedListView = LapsedView & { copy: ListCopy<{ list: string; count: number }>; marksLoaded: boolean }

// ── Worker 메시지(design.md 'Worker 메시지 약속'). 화면으로 가는 메시지에는 조각·보낼 글자가 없다 ─────

export type PatientsRange = { from: string; to: string }
// 그날 오실 분의 수(spec plan-count REQ-14906). visit 진료 · inject 주사 · therapy 치료만 · due 정기 주사를 다시 맞을 때. 환자 값은 없다
// came 그날 오신 분 · missed 그날 안 오신 분(오늘 앞의 날만). 둘 다 진료 + 주사에서만 센다(spec fu-missed REQ-15501)
export type DayExpect = {
  day: string
  visit: number
  inject: number
  therapy: number
  due: number
  came: number
  missed: number
  /** missed 가운데 그 뒤에 오신 분(spec fu-late). 그 달 뒤 석 달까지 읽고 셌을 때만 있고, 없으면 모름이다. 안 오신 분 = missed - late */
  late?: number
  /** 예정을 적은 원장님 코드마다의 수(빈 글은 모름). 더하면 위의 수와 같다. 원장님을 모르는 기록이면 없다(spec fu-doctor AC-15702.3) */
  by?: Record<string, DoctorExpect>
  /** 그날 진료 본 분의 다음 날짜 나눔(spec fu-weekday). 그 달을 늦게 오셨는지까지 셌을 때만, 진료 본 분이 있는 날에만 있다 */
  next?: NextSpread
}
/** 진료 본 분 · 다음 날짜 받은 분 · 다음 날짜 요일마다(7칸, 월 → 일) · 며칠 뒤마다(6칸: 1~6 · 7 · 8~13 · 14 · 15~28 · 29일부터) 수 */
export type NextSpread = { seen: number; got: number; to: number[]; gap: number[] }
export type DoctorExpect = Omit<DayExpect, 'day' | 'due' | 'by'>
export type MonthExpect = { month: string /* YYYY-MM */; days: DayExpect[] }
// 예정 인원의 이름 명단 한 줄(spec fu-missed REQ-15502). 화면 메모리에만 있다
// state: came 그날 오심 · late 그 뒤에 오심(cameOn) · missed 그 뒤로도 안 오심 · today 오늘인데 아직 · ahead 앞으로
export type PlanPersonState = 'came' | 'late' | 'missed' | 'today' | 'ahead'
export type PlanPerson = {
  key: string // F/U 명단과 같은 줄 열쇠(f|…)
  chart: string
  name: string
  phone: string
  day: string // 오실 날
  kind: 'visit' | 'inject'
  state: PlanPersonState
  cameOn: string | null
  lastVisit: string // 오실 날 앞에 마지막으로 오신 날
  evidence: string
  contacted: boolean
  doctor?: string // 이 예정을 적은 원장님 코드(빈 글은 모름)
}
export type TargetsKind = 'followup' | 'injection'
// 처음 열 때 한 번 읽는 비트 명단 도구(F/U·정기 주사 읽기와 따로다, AC-2802.2)
export type BitListTool = 'reservations' | 'lapsed'
export type ViewCodes = { followup?: string; recall?: string; store?: string }
// E-PATIENTS-SOURCE로 멈춘 종류의 이유 낱말. 그런 종류가 없으면 views에 이 칸이 없다
export type ViewReasons = { followup?: PatientsSourceReason; recall?: PatientsSourceReason }

// 스트림이 거절되면 화면은 id를 모른다. 그때는 id 없이 받은 오류 번호(code)를 알린다
export type PatientsScreenMessage =
  // injections: 병원이 정한 정기 주사. 없으면 기본값이다
  | { type: 'plan'; today: string; injections?: InjectionsPlan }
  // 지난 조각(spec plan-count design.md 5): F/U와 같은 contact.targets 조각을 명단 뒤에 더 읽어 알린다. 답은 같은 from·to의 past
  | { type: 'past'; from: string; to: string; id?: string; code?: string }
  // 예정 인원: 달(YYYY-MM)마다 날마다의 수를 묻는다. 답은 같은 ask의 expected
  | { type: 'expect'; ask: number; months: string[] }
  // 예정 인원의 이름 명단(spec fu-missed): 기간(31일까지) 하나. 답은 같은 ask의 people
  | { type: 'people'; ask: number; from: string; to: string }
  | { type: 'piece'; id?: string; kind: TargetsKind; from: string; to: string; code?: string }
  | { type: 'stored'; id?: string; code?: string }
  | { type: 'reload' }
  | { type: 'build'; today: string }
  | { type: 'filter'; tool: 'followup'; filters: FollowupFilters }
  | { type: 'filter'; tool: 'recall'; filters: RecallFilters }
  | { type: 'mark'; key: string; on: boolean; today: string }
  // 비트 명단: 화면이 contact.targets 스트림을 연 뒤 id(거절되면 code)와 그 기간을 정한 오늘을 알린다
  | { type: 'list'; tool: BitListTool; today: string; id?: string; code?: string }
  | { type: 'filter'; tool: 'reservations'; filters: ReservationFilters }
  | { type: 'filter'; tool: 'lapsed'; filters: LapsedListFilters }
  // [보냄으로 표시 (N명)]: 방금 복사한 줄(copy.keys)을 저장 한 번에 표시한다. 답은 열쇠마다 marked
  | { type: 'mark-many'; keys: string[]; on: true; today: string }
  // [엑셀로 받기](spec patients-excel AC-9601.3): 지금 고르기로 Worker가 표 줄을 다시 만들어 파일 바이트로 답한다(ExcelMessage)
  | { type: 'excel'; ask: number; tool: 'followup'; filters: FollowupFilters }
  | { type: 'excel'; ask: number; tool: 'recall'; filters: RecallFilters }
  | { type: 'excel'; ask: number; tool: 'reservations'; filters: ReservationFilters }
  | { type: 'excel'; ask: number; tool: 'lapsed'; filters: LapsedListFilters }
  // [리비짓 양식으로 받기](spec revisit-day AC-8603.7): 넣을 날짜 day(YYYY-MM-DD) 하루, 줄마다 7칸 글(REVISIT_COLUMNS 차례)
  | { type: 'revisit-excel'; ask: number; tool: 'followup' | 'recall' | 'gcal'; day: string; rows: string[][] }
  // '리비짓에 넣음' 표시(AC-9606.3·9606.6): v|줄 열쇠만. 답은 열쇠마다 marked
  | { type: 'revisit-mark'; keys: string[]; on: boolean; today: string }
  // 정기 주사 [완료] · [되돌리기](spec kakao-alimtalk AC-11321.3): r|줄 열쇠만, 저장 한 번. today = 누른 날. 답은 열쇠마다 marked
  | { type: 'recall-mark'; keys: string[]; on: boolean; today: string }
  // 구글 예약 명단(spec revisit-gcal AC-9007.1): 넣을 날짜 day 하루의 예약 줄. 답은 같은 ask의 gcal-view
  | { type: 'gcal-list'; ask: number; day: string; appts: RevisitGcalAppt[] }
  // 환자 탭 안의 카톡알림(spec kakao-alimtalk AC-11301.5): 통로가 하나라 환자 Worker가 함께 받는다. 답은 같은 표 번호의 kakao
  | KakaoScreenMessage
  // 컴퓨터끼리 연락 표시 맞추기(spec account-share, ADR-113). 잠긴 줄과 '다음에 할 일'만 오간다: 켜기 · 열쇠 묻기 · 받은 줄 합치기 · 올라간 줄 알림
  | { type: 'share-on' }
  | { type: 'share-key'; ask: number; head: ShareHead | null; target: string; id: string | null; month: string | null }
  | { type: 'share-pull'; ask: number; rows: ShareRow[]; all: boolean }
  | { type: 'share-pushed'; ivs: string[]; dropped: string[] }

export type FilteredFollowup = {
  type: 'filtered'
  tool: 'followup'
  rows: FollowupRow[]
  undecided: UndecidedRow[]
  copy: { list: string; listWithDate: string; phones?: undefined; missingPhones?: undefined }
}
export type FilteredRecall = {
  type: 'filtered'
  tool: 'recall'
  rows: RecallRow[]
  copy: { list: string; phones: string; missingPhones: number; listWithDate?: undefined }
}

// 비트 명단 고르기의 답: 그 도구의 보기 모양을 펼친 것. 읽은 명단이 있을 때만 온다(읽기 전·실패 뒤에는 답이 없다).
// 저장을 불러오거나 못 불러왔을 때, 그 도구 표시를 저장했을 때 Worker가 마지막 고르기로 다시 보낸다
export type FilteredReservations = { type: 'filtered'; tool: 'reservations' } & ReservationListView
export type FilteredLapsed = { type: 'filtered'; tool: 'lapsed' } & LapsedListView

// 비트 명단 읽기의 답(그 도구만). readAt은 다 읽은 때(ms), total은 읽은 줄 수. 예약은 처음 고를 날과 [내일]·[모레] 인원수를 함께 보낸다
export type ListViewMessage =
  | { type: 'list-view'; tool: 'reservations'; ok: true; readAt: number; total: number; pick: ReservationPick; dayCounts: ReservationCounts }
  | { type: 'list-view'; tool: 'lapsed'; ok: true; readAt: number; total: number }
  | { type: 'list-view'; tool: BitListTool; ok: false; code: string }

export type PatientsWorkerMessage =
  // past: 명단을 먼저 보인 뒤 뒤에서 더 읽을 F/U 조각(AC-14905.1)
  | { type: 'plan'; followup: PatientsRange[]; recall: PatientsRange[] | null; past?: PatientsRange[]; code?: string }
  | { type: 'past'; id?: string | null; from: string; to: string; ok: boolean; code?: string }
  // need: 이 답을 다 만들려면 더 읽어야 할 조각(오래된 것부터). 자료가 다 있는 달만 months에 든다(AC-14906.5)
  // doctors: 지금까지 읽은 기록에 있는 원장님
  | { type: 'expected'; ask: number; ok: true; today: string; months: MonthExpect[]; need: PatientsRange[]; doctors?: VisitDoctor[] }
  | { type: 'expected'; ask: number; ok: false; code: string }
  // rows가 null이면 아직 다 읽지 않았다(AC-15502.4)
  | { type: 'people'; ask: number; ok: true; rows: PlanPerson[] | null }
  | { type: 'people'; ask: number; ok: false; code: string }
  | { type: 'piece'; id: string | null; ok: boolean; code?: string }
  | { type: 'stored'; ok: boolean; code?: string; recall: PatientsRange[] }
  | { type: 'views'; followup: FollowupView | null; recall: RecallView | null; counts: ContactCount | null; codes: ViewCodes; reasons?: ViewReasons }
  | FilteredFollowup
  | FilteredRecall
  | FilteredReservations
  | FilteredLapsed
  | ListViewMessage
  | { type: 'marked'; key: string; ok: boolean; code?: string; counts: ContactCount | null }
  | ExcelMessage
  // 구글 예약 명단 줄(spec revisit-gcal AC-9007.1·9007.5). views·list-view를 보낼 때 마지막 gcal-list로 다시 온다
  | { type: 'gcal-view'; ask: number; ok: true; view: RevisitGcalView }
  | { type: 'gcal-view'; ask: number; ok: false; code: string }
  // 환자 탭 안의 카톡알림 답(spec kakao-alimtalk AC-11301.5). 명단 화면은 지나치고 components/kakao/useKakaoHelper만 듣는다
  | KakaoWorkerMessage
  // 연락 표시 맞추기 답(spec account-share). components/patients/share만 듣는다. share-push는 저장된 바꿈을 Worker가 스스로 내놓은 것
  | { type: 'share-key'; ask: number; ok: boolean; kid?: string; need?: string; start?: ShareHead; add?: ShareHead; why?: 'few' | 'key' | 'bad' }
  | { type: 'share-pull'; ask: number; ok: true; changed: number; push: SharePush[] }
  // why: store = 도우미 저장을 못 읽음(명단이 이미 알린다), save = 받은 것을 저장하지 못했거나 열쇠가 바뀜
  | { type: 'share-pull'; ask: number; ok: false; why: 'store' | 'save' }
  | { type: 'share-push'; rows: SharePush[] }

// 리비짓 칸(RevisitPanel)이 쓰는 좁은 형: usePatientsWorker의 ToolRequest를 기다리지 않게 둔다
export type RevisitRequest = Extract<PatientsScreenMessage, { type: 'revisit-excel' | 'revisit-mark' }>
// gcal-view도 들어온다(F/U·정기 주사 도구가 filtered 아닌 답을 넘김) — 리비짓 칸은 excel·marked만 보고 나머지는 지나친다
export type RevisitReply = ExcelMessage | Extract<PatientsWorkerMessage, { type: 'marked' | 'gcal-view' }>

// 예정 인원 화면이 쓰는 자료(usePatientsWorker가 준다, spec plan-count design.md 7).
// want로 보려는 달을 알리면(차례가 곧 읽는 차례) 모자란 조각을 읽고 months에 하나씩 채운다
export type PlanCounts = {
  today: string
  months: ReadonlyMap<string /* YYYY-MM */, readonly DayExpect[]>
  /** 읽는 중이면 몇 번째 조각인지(done은 끝난 수) */
  reading: { done: number; total: number } | null
  /** 못 읽은 달과 그 번호. retry로 다시 읽는다 */
  errors: ReadonlyMap<string /* YYYY-MM */, string>
  want(months: readonly string[]): void
  retry(): void
}
