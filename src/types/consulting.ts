import type { FlowMonth, FreshCounts, KeepCounts } from '@/lib/analytics/board/retention'
import type { RxLineTotals } from '@/lib/analytics/board/rx'
import type { ScheduleWeekPlan } from '@/lib/staff/schedule'
import type { DayHours, EmrKind } from './clinicProfile'
import type { DateRange } from './dates'
import type { StatsRxGroup } from './rxGroups'
import type { Employment, StaffJob } from './staff'
import type { AdCost } from './statsBoard'

// 컨설팅 탭(spec consulting, design.md §4). 관리자만 쓰는 화면의 모양을 한 곳에 모은다.
// 여기 있는 숫자는 모두 의원 단위 합계다 — 환자 이름·차트번호·전화·메모, 직원 이름은 어느 칸에도 없다(원장님 이름만 통계 저장본과 같이 있다).
// null은 '모름'이다(0과 다르다). 금액은 원 정수

// ── 의원 숫자 ────────────────────────────────────────────

export type Clinic = { id: string; name: string; own: boolean; region: string }

/** 하루 한 줄. 내원·신환은 통계 저장값이 먼저, 없으면 매출 탭 값 */
export type DayRow = {
  day: string
  visits: number | null
  fresh: number | null
  first90: number | null
  back: number | null // 재진 = 내원 − 신환
  revenue: number | null // 총진료비, 없으면 참고 금액
  rough: boolean // 참고 금액(미납·할인을 못 뺀 값)이면 true
  insured: number | null // 급여 = 공단 + 본인. 나눔 확인이 필요한 날은 null
  nonPay: number | null
  other: number | null
  cohort: number | null // 그날 신환 무리와 7·14·30일 안에 다시 온 사람
  back7: number | null
  back14: number | null
  back30: number | null
  partial: boolean // 덜 찬 날(불러온 때가 그날 중간)
  sunap: SunapRow | null // 마감한 수납일지가 있는 날만
}
export type SunapRow = {
  visits: number
  fresh: number
  first90: number
  back: number
  block: number
  pt: number
  rsvFresh: number // 다음 예약을 잡고 간 신환
  rsvFirst90: number
  blockFresh: number
  blockFirst90: number
  blockBack: number
}
/** 하루 · 예약 종류 한 줄. came·noshow = 사람이 정한 것, 없으면 저절로 정한 것 */
export type ApptRow = { day: string; kindId: string; kind: string; n: number; came: number; noshow: number; cancel: number; moved: number }
export type ClinicSeries = {
  id: string
  from: string
  to: string
  days: DayRow[] // 날 차례, 줄이 있는 날만
  appts: ApptRow[]
  covers: DateRange[] // 비트에서 불러온 기간(휴진과 안 불러온 날을 가른다)
  lastDay: string | null // 내원이나 매출이 든 마지막 날
}

export type JobPay = { count: number; total: number }
/** 한 달 급여(직원 탭). staff = 사람별 합(원장 급여는 직원 탭에 없다), employer = 회사 부담금(안 넣었으면 null) */
export type MonthPay = { month: string; staff: number; employer: number | null; byJob: Partial<Record<StaffJob, JobPay>> }
export type ClinicMember = { id: string; job: StaffJob; employment: Employment; weeklyHours: number; hiredOn: string; leftOn: string | null }
export type ClinicGoal = { month: string; visits: number | null; fresh: number | null; revenue: number | null }
export type ClinicFacts = {
  id: string
  joinedOn: string
  emr: EmrKind | null // 병원 정보를 저장한 적이 없으면 null
  hours: DayHours[] // 7칸 월~일
  hoursSaved: boolean // 병원 정보를 저장한 적이 없으면 false(기본 시간표)
  closedDates: string[]
  doctors: { id: string; name: string }[]
  members: ClinicMember[]
  pay: MonthPay[] // 달 차례
  plans: ScheduleWeekPlan[]
  groups: StatsRxGroup[]
  blockKey: string | null // 수납일지가 쓰는 블락·물리치료 묶음 열쇠
  ptKey: string | null
  goals: ClinicGoal[]
  ads: AdCost[]
  offs: { day: string; doctorId: string; part: 'am' | 'pm' | null }[]
  saves: Record<string, string> // 저장본 기간 열쇠 → 저장한 날(as_of)
}

export type MonthDoctor = {
  key: string | null // 통계 저장본의 원장님 열쇠(docKey). 이름과 못 이으면 null
  name: string
  patients: number
  fresh: number
  visits: number
  days: number
  amount: number | null
  nonPay: number | null
  revisit: FreshCounts | null
}
/** 열두 달 저장본에서 흐름에 쓰는 칸만. lines·mix의 열쇠 = 묶음 열쇠 또는 'code:…' */
export type MonthBoard = {
  month: string
  asOf: string
  full: boolean // 그 달이 다 끝난 뒤 저장한 것
  doctors: MonthDoctor[]
  fresh: FreshCounts | null
  keep: KeepCounts | null
  lines: Record<string, RxLineTotals>
  mix: Record<string, [visits: number, won: number]>
  flow: FlowMonth | null
}

// ── 관리자가 적는 것 ─────────────────────────────────────

export type ClinicInfo = {
  id: string
  manager: string | null
  openedOn: string | null
  district: string | null // 상권 글
  doctors: number | null
  beds: number | null
  rooms: number | null
  memo: string | null
}
export const COST_KEYS = ['rent', 'mgmt', 'interest', 'lease', 'material', 'outsourcing', 'other', 'doctorPay', 'staffPay'] as const
export type CostKey = (typeof COST_KEYS)[number]
/** 그 달부터 다음 줄이 나올 때까지 이어지는 한 달 비용 */
export type CostRow = { id: string; month: string; note: string | null } & Record<CostKey, number | null>

export type VisitKind = 'visit' | 'meeting' | 'call' | 'online'
export type VisitStatus = 'planned' | 'done' | 'canceled'
/** 미팅 모드에서 보던 고르기. 원장님은 코드와 이름을 함께 둔다(이름표가 바뀌어도 읽히게) */
export type MeetingState = {
  v: 1
  from: string
  to: string
  compare: 'prev' | 'yoy' | 'custom'
  customFrom?: string
  customTo?: string
  doctors: { key: string; name: string }[] // 빈 목록 = 모두
  skipped: { key: string; name: string }[]
  rx: string[] // 묶음 열쇠. 빈 목록 = 모두
  issues: string[] // 다룬 문제 글
  answers: { ask: string; answer: string }[]
  tips?: string[] // 개선 제안 글
}
export type Visit = {
  id: string
  clinicId: string
  kind: VisitKind
  status: VisitStatus
  day: string
  nextDay: string | null
  title: string
  attendee: string | null
  summary: string | null
  requests: string | null
  state: MeetingState | null
  createdAt: string
}
export type VisitDraft = Omit<Visit, 'id' | 'createdAt'> & { id?: string }

export type TaskKind = 'problem' | 'request' | 'task'
export const TASK_CATEGORIES = ['revenue', 'fresh', 'revisit', 'booking', 'desk', 'hours', 'labor', 'stock', 'wait', 'equipment', 'marketing', 'other'] as const
export type TaskCategory = (typeof TASK_CATEGORIES)[number]
export type TaskPriority = 'high' | 'mid' | 'low'
export type TaskStatus = 'open' | 'doing' | 'hold' | 'done' | 'dropped'
export type TaskVerdict = 'success' | 'partial' | 'fail' | 'unclear'
export type ConsultTask = {
  id: string
  clinicId: string
  visitId: string | null
  kind: TaskKind
  category: TaskCategory
  title: string
  detail: string | null
  owner: string | null
  priority: TaskPriority
  due: string | null
  status: TaskStatus
  doneOn: string | null
  metric: MetricId | null // 기준 지표. 모르는 값이면 null
  target: number | null // 비율 지표는 % 숫자(45.5), 금액은 원
  startedOn: string | null // 시행일
  verdict: TaskVerdict | null
  verdictNote: string | null
  shared: boolean // 다른 의원에 이름 없이 보여 줄 사례
  createdAt: string
  updatedAt: string
}
export type TaskDraft = Omit<ConsultTask, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }
export type TaskLog = {
  id: number
  clinicId: string
  taskId: string
  kind: 'created' | 'status' | 'due' | 'owner' | 'note'
  before: string | null
  after: string | null
  note: string | null
  at: string
}
export type Saving = { taskId: string; clinicId: string; month: string; amount: number; note: string | null }
export type ConsultFile = { id: string; clinicId: string; taskId: string | null; visitId: string | null; name: string; mime: string; size: number; createdAt: string }
/** 시뮬레이션 저장본. body·result의 모양은 lib/consulting/simulate.ts가 정하고 검사한다 */
export type SavedScenario = { id: string; clinicId: string; name: string; body: Record<string, unknown>; result: Record<string, unknown>; createdAt: string; updatedAt: string }
export type ReportAudience = 'internal' | 'owner'
export type SavedReport = { id: string; clinicId: string; month: string; audience: ReportAudience; title: string; ai: boolean; body: ReportBody; createdAt: string }

/** 기록 표에서 한꺼번에 읽은 것. 보고서 몸은 열 때 따로 읽는다 */
export type ConsultNotes = {
  infos: ClinicInfo[]
  costs: CostRow[]
  visits: Visit[]
  tasks: ConsultTask[]
  logs: TaskLog[]
  savings: Saving[]
  files: ConsultFile[]
  scenarios: SavedScenario[]
  reports: Omit<SavedReport, 'body'>[]
}

// ── 보고서 ───────────────────────────────────────────────

export type ReportItem = { id: string; text: string; sub?: string; refs: string[] }
export const REPORT_KINDS = ['kpi', 'summary', 'problems', 'causes', 'checks', 'actions', 'plan', 'past', 'peers', 'qna'] as const
export type ReportSection = { id: string; title: string; kind: (typeof REPORT_KINDS)[number]; items: ReportItem[] }
export type ReportEvidence = { id: string; label: string; value: string; basis: Basis; note?: string }
export type ReportBody = {
  v: 1
  title: string
  clinicName: string
  month: string
  audience: ReportAudience
  madeOn: string
  sections: ReportSection[]
  evidence: ReportEvidence[]
  /** 그 달까지 열두 달 흐름(그림). 모르는 달은 null */
  trend?: { month: string; revenue: number | null; visits: number | null }[]
  ai: boolean
}

// ── 셈 모듈이 주고받는 것 ─────────────────────────────────

export const METRIC_IDS = [
  'revenue', 'revenuePerDay', 'visits', 'visitsPerDay', 'fresh', 'freshPerDay', 'back', 'backPerDay', 'openDays', 'perVisit',
  'freshShare', 'revisit7', 'revisit14', 'revisit30', 'nonPayShare', 'rsvFresh', 'noshowRate', 'cancelRate', 'blockRate', 'ptRate',
  'laborCost', 'laborRatio', 'revenuePerStaff', 'revenuePerDoctor', 'adPerFresh',
] as const
export type MetricId = (typeof METRIC_IDS)[number]

/** 화면 꼬리표: 실제 · 보정(조건을 맞춤) · 추정 */
export type Basis = 'actual' | 'adjusted' | 'estimate'
/** 비율 지표의 value는 % 숫자(45.5), 금액은 원, 사람은 명. days = 셈에 쓴 날, missing = 숫자가 빠진 날, burden = 인건비에 회사 부담금이 들었나(달마다 다르면 mixed) */
export type Value = { value: number; basis: Basis; days: number; missing: number; burden?: 'in' | 'out' | 'mixed' } | { value: null; why: string }

export type Compare = { kind: 'prev' } | { kind: 'yoy' } | { kind: 'custom'; range: DateRange }
export type TimeUnit = 'day' | 'week' | 'month' | 'year'

/** 셈 모듈이 받는 의원 하나의 자료. today = 한국 날짜 오늘 */
export type ClinicInput = {
  clinic: Clinic
  series: ClinicSeries
  facts: ClinicFacts | null
  months: MonthBoard[] // 달 차례
  info: ClinicInfo | null
  costs: CostRow[] // 달 차례
  today: string
}

// ── 이상 신호 ────────────────────────────────────────────

export type SignalKind =
  | 'revenue' | 'visits' | 'freshStreak' | 'fee' | 'revisit' | 'doctorRevisit' | 'labor' | 'cancel' | 'noshow' | 'rsv'
  | 'days' | 'treatment' | 'goal' | 'breakeven' | 'stale'
export type SignalLevel = 'danger' | 'watch'
export type Signal = {
  id: string // kind + 대상(원장님·예약 종류·치료)
  kind: SignalKind
  level: SignalLevel
  title: string
  detail: string
  since: string | null // 시작된 날
  evidence: { label: string; value: string }[]
  rule: string // 어떤 기준으로 골랐는지
  won: number | null // 한 달로 친 영향(추정). 셀 수 없으면 null
  subject: string | null // 원장님 이름 · 예약 종류 · 치료 이름
  seasonal: boolean // 작년 이맘때도 비슷했음
  ask: string // 원장님께 여쭤볼 것
  tip: string // 개선 제안
}
export type HealthStatus = 'danger' | 'watch' | 'ok' | 'none'
export type Health = { id: string; status: HealthStatus; signals: Signal[]; notes: string[]; score: number; reasons: string[] }
