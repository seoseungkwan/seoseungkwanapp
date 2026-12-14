// 리비짓 넣기 · 꼬리표 모양 (spec revisit-sync design.md 3-1, ADR-057).
// 환자 정보 없음 — 꼬리표 규칙(이름 · 조건 숫자), 서버 계획 · 기록(숫자 · 날짜 · 오류 번호 · pc_tag), 도우미 답(숫자 · 참거짓 · 짧은 글자)뿐이다.
// 차트번호 → 꼬리표 표와 사람 줄은 Worker · 도우미 안에만 있고 이 모양에 담지 않는다(Worker 메시지의 답도 숫자만).

import type { InjectionsPlan } from './patients'

export type RevisitTagKind = 'fu' | 'recall' | 'lapsed' | 'rx'
/** F/U 예정: 구분 · 다음 날짜가 오늘부터 days(1~90)일 안 · 조건부 날짜도 */
export type FuParams = { split: 'all' | '주사' | 'F/U'; days: number; cond: boolean }
/** 정기 주사: 주사 · 다음 예정일이 오늘부터 days(1~180)일 안 · 지난 예정도 */
export type RecallParams = { rule: 'all' | 'cartilage' | 'vitamin-d'; days: number; past: boolean }
/** 장기 미방문: 마지막 내원 뒤 months달 넘게 */
export type LapsedParams = { months: 1 | 3 | 6 | 12 }
/** 마지막 진료: 처방 묶음(stats_rx_groups.id) */
export type RxParams = { group: string }
export type RevisitTagRule = { id: string; name: string; enabled: boolean; sort: number } & (
  | { kind: 'fu'; params: FuParams }
  | { kind: 'recall'; params: RecallParams }
  | { kind: 'lapsed'; params: LapsedParams }
  | { kind: 'rx'; params: RxParams }
)
/** 편집기에서 고치는 꼬리표(새 꼬리표는 id null) */
export type RevisitTagDraft = Omit<RevisitTagRule, 'id' | 'sort'> & { id: string | null }
export type RevisitRxGroup = { id: string; name: string; codes: string[] }
export type RevisitRunKind = 'first' | 'open' | 'evening' | 'manual'
/** 서버 revisit_plan() 답 — 그 병원 설정 칸과 꼬리표 규칙. 날짜는 'YYYY-MM-DD', 시각은 DB 글자 그대로 */
export type RevisitPlan = {
  enabled: boolean
  autoOn: boolean
  firstOpenOn: boolean
  eveningOn: boolean
  eveningAt: string
  pcTag: string | null
  revisitHospital: number | null
  testedAt: string | null
  stopError: 'E-REVISIT-KEY' | 'E-REVISIT-IP' | 'E-REVISIT-HOSPITAL' | null
  stopAt: string | null
  throughDay: string | null
  firstFrom: string | null
  firstTo: string | null
  firstState: 'none' | 'running' | 'done'
  firstPausedOn: string | null
  firstFinishedAt: string | null
  today: string
  tags: RevisitTagRule[]
}
export type RevisitCounts = {
  picked: number
  created: number
  updated: number
  same: number
  noPhone: number
  rejected: number
  duplicate: number
  tagOnly: number
}
/** 넣기 기록 한 줄(revisit_runs) — 숫자 · 날짜 · 오류 번호뿐 */
export type RevisitRun = {
  id: string
  kind: RevisitRunKind
  from: string | null
  to: string | null
  startedAt: string
  beatAt: string
  finishedAt: string | null
  stopped: boolean
  error: string | null
  planned: number | null
  plannedVisit: number | null
  plannedTagOnly: number | null
  batchesTotal: number | null
  batchesDone: number
  counts: RevisitCounts
  tagCounts: Record<string, number>
}

// 도우미 답(숫자 · 참거짓 · 짧은 글자만)
export type RevisitStatus = { v: 1; hasKey: boolean; hospital: number | null; pcTag: string | null; testedAt: string | null }
export type RevisitPing = { v: 1; ok: true; hospital: number; testedAt: string }
export type RevisitLink = { v: 1; saved: true; hospital: number; pcTag: string; testedAt: string } | { v: 1; saved: false }
export type RevisitDryReply = { v: 1; dry: true; picked: number; visit: number; tagOnly: number; batches: number }
export type RevisitPushReply = {
  v: 1
  dry: false
  picked: number
  visit: number
  tagOnly: number
  sent: number
  created: number
  updated: number
  same: number
  noPhone: number
  rejected: number
  duplicate: number
  left: number
  more: boolean
}

// Worker 메시지(화면 → Worker / Worker → 화면)
export type RevisitScreenMessage =
  | { type: 'stored'; id?: string; code?: string }
  // injections: 병원이 정한 정기 주사(spec plan-count AC-14904.4). 화면은 늘 싣는다. 없으면 기본값이다
  | { type: 'plan'; today: string; injections?: Extract<InjectionsPlan, { ok: true }> }
  | { type: 'piece'; kind: 'followup' | 'injection'; from: string; to: string; id?: string; code?: string }
  | { type: 'lastvisit'; from: string; to: string; id?: string; code?: string }
  | { type: 'tags'; today: string; rules: RevisitTagRule[]; groups: RevisitRxGroup[] }
  | { type: 'count'; today: string; rule: RevisitTagDraft; groups: RevisitRxGroup[] }
  | { type: 'push'; run: RevisitRunKind; from: string | null; to: string | null; dry: boolean }
export type RevisitWorkerMessage =
  | { type: 'stored' | 'piece' | 'lastvisit'; ok: true }
  | { type: 'stored' | 'piece' | 'lastvisit'; ok: false; code: string }
  | { type: 'plan'; followup: { from: string; to: string }[]; recall: { from: string; to: string }[] }
  | { type: 'tags'; ok: true; counts: Record<string, number>; charts: number }
  | { type: 'tags'; ok: false; code: string }
  | { type: 'count'; ok: true; n: number }
  | { type: 'count'; ok: false; code: string }
  | { type: 'pushed'; ok: true; reply: RevisitDryReply | RevisitPushReply }
  | { type: 'pushed'; ok: false; code: string }
