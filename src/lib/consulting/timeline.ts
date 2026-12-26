import { addDays } from '@/lib/analytics/dates'
import type { ConsultFile, ConsultNotes, ConsultTask, TaskCategory, TaskKind, TaskLog, TaskPriority, TaskStatus, Visit, VisitKind, VisitStatus } from '@/types/consulting'
import type { DateRange } from '@/types/dates'

// 업무관리의 차례(spec consulting REQ-13217): 달력에 놓을 줄 · 마지막과 다음 방문 · 의원 타임라인, 그리고 화면이 함께 쓰는 이름표.
// 적은 기록(ConsultNotes)만 본다. 날짜는 모두 한국 날짜 글자다

export const VISIT_KIND_NAMES: Record<VisitKind, string> = { visit: '방문', meeting: '미팅', call: '전화', online: '온라인' }
export const VISIT_STATUS_NAMES: Record<VisitStatus, string> = { planned: '예정', done: '끝남', canceled: '취소' }
export const TASK_KIND_NAMES: Record<TaskKind, string> = { problem: '문제', request: '요청', task: '개선 과제' }
export const PRIORITY_NAMES: Record<TaskPriority, string> = { high: '높음', mid: '보통', low: '낮음' }
export const TASK_STATUS_NAMES: Record<TaskStatus, string> = { open: '할 일', doing: '하는 중', hold: '미뤄 둠', done: '끝냄', dropped: '그만둠' }
export const CATEGORY_NAMES: Record<TaskCategory, string> = {
  revenue: '매출', fresh: '신환', revisit: '재방문', booking: '예약', desk: '접수 · 응대', hours: '진료 시간', labor: '인력 · 인건비', stock: '재고 · 재료',
  wait: '대기', equipment: '장비 · 시설', marketing: '홍보', other: '그 밖',
}

// ── 글과 날짜 ─────────────────────────────────────────────

const HOUR = 3_600_000
/** 서버 시각 → 한국 날짜 */
export const koreaDay = (at: string): string => new Date(Date.parse(at) + 9 * HOUR).toISOString().slice(0, 10)

/** 서버 시각 → 한국 시각 '15:40' */
export const koreaTime = (at: string): string => new Date(Date.parse(at) + 9 * HOUR).toISOString().slice(11, 16)

/** '12월 3일'. near와 해가 다르면 해까지 */
export function dayText(day: string, near = day): string {
  const text = `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`
  return day.slice(0, 4) === near.slice(0, 4) ? text : `${day.slice(0, 4)}년 ${text}`
}

/** 요청 사항 글 → 한 줄에 하나(앞의 점 · 번호는 뗀다) */
export const requestLines = (text: string | null): string[] =>
  (text ?? '').split('\n').map((line) => line.trim().replace(/^(?:[-*•·]|\d{1,2}[.)])\s+/, '').trim()).filter(Boolean)

const TITLE_MAX = 80
/** 긴 글을 과제 제목 길이로 */
export function titleOf(text: string): string {
  const chars = [...text.trim()]
  return chars.length <= TITLE_MAX ? chars.join('') : `${chars.slice(0, TITLE_MAX - 1).join('')}…`
}

// ── 과제 ─────────────────────────────────────────────────

export const isOpenTask = (task: ConsultTask): boolean => task.status !== 'done' && task.status !== 'dropped'
export const isLate = (task: ConsultTask, today: string): boolean => isOpenTask(task) && task.due !== null && task.due < today

/** 상태를 바꿀 때 함께 바뀌는 끝낸 날: 끝냄이면 오늘(이미 끝낸 것은 그날 그대로), 아니면 비운다 */
export const withStatus = (task: Pick<ConsultTask, 'doneOn'>, status: TaskStatus, today: string): Pick<ConsultTask, 'status' | 'doneOn'> => ({ status, doneOn: status === 'done' ? (task.doneOn ?? today) : null })

const PRIORITY_ORDER: Record<TaskPriority, number> = { high: 0, mid: 1, low: 2 }
/** 급한 차례: 중요도 → 기한(없으면 뒤) → 먼저 적은 것 */
export const byUrgency = (a: ConsultTask, b: ConsultTask): number =>
  PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority] || (a.due ?? '9999').localeCompare(b.due ?? '9999') || a.createdAt.localeCompare(b.createdAt)

// ── 방문 ─────────────────────────────────────────────────

/** 만난 기록. 전화는 다음 방문을 채우거나 '지난 방문'이 되지 않는다 */
const isMeeting = (visit: Visit) => visit.kind !== 'call'
const NEAR_DAYS = 3 // 정한 날보다 이만큼 먼저 다녀와도 그 방문으로 본다

/** 방문에 적은 '다음 방문 예정'이 아직 살아 있는가. 그 뒤에 잡거나 다녀온 방문, 또는 더 새로 정한 다음 방문이 있으면 채워진 것이다 */
export function nextStands(visit: Visit, visits: readonly Visit[]): boolean {
  const { nextDay } = visit
  if (nextDay === null || visit.status === 'canceled') return false
  const near = addDays(nextDay, -NEAR_DAYS)
  return !visits.some((other) => {
    if (other.id === visit.id || other.clinicId !== visit.clinicId || other.status === 'canceled') return false
    if (other.day < visit.day || (other.day === visit.day && other.createdAt <= visit.createdAt)) return false
    return other.nextDay !== null || (isMeeting(other) && other.day >= near)
  })
}

const newest = (a: Visit, b: Visit) => b.day.localeCompare(a.day) || b.createdAt.localeCompare(a.createdAt)

/** 마지막으로 끝난 방문(전화 빼고) */
export const lastVisitOf = (visits: readonly Visit[], clinicId: string, today: string): Visit | null =>
  visits.filter((v) => v.clinicId === clinicId && v.status === 'done' && isMeeting(v) && v.day <= today).sort(newest)[0] ?? null

/** planned = 잡아 둔 방문 줄, 아니면 visit(지난 방문)에서 정한 다음 날 */
export type NextVisit = { day: string; planned: boolean; visit: Visit }
export function nextVisitOf(visits: readonly Visit[], clinicId: string, today: string): NextVisit | null {
  const mine = visits.filter((v) => v.clinicId === clinicId)
  const coming = mine.flatMap((visit): NextVisit[] => [
    ...(visit.status === 'planned' && visit.day >= today ? [{ day: visit.day, planned: true, visit }] : []),
    ...(visit.nextDay !== null && visit.nextDay >= today && nextStands(visit, mine) ? [{ day: visit.nextDay, planned: false, visit }] : []),
  ])
  return coming.sort((a, b) => a.day.localeCompare(b.day))[0] ?? null
}

// ── 달력 ─────────────────────────────────────────────────

type Placed = { key: string; day: string; clinicId: string; /** 지났는데 안 끝남 */ late: boolean }
export type AgendaItem = Placed & ({ kind: 'visit'; visit: Visit } | { kind: 'next'; /** 다음 방문을 정한 방문 */ visit: Visit } | { kind: 'due'; task: ConsultTask })

const AGENDA_ORDER = { visit: 0, next: 1, due: 2 } as const

/** 기간 안의 방문 · 다음 방문 예정 · 과제 기한을 날 차례로(같은 날은 방문 먼저). clinicId를 주면 그 의원만 */
export function agendaOf({ visits, tasks }: Pick<ConsultNotes, 'visits' | 'tasks'>, range: DateRange, today: string, clinicId?: string | null): AgendaItem[] {
  const mine = (row: { clinicId: string }) => !clinicId || row.clinicId === clinicId
  const items: AgendaItem[] = []
  for (const visit of visits.filter(mine)) {
    const base = { clinicId: visit.clinicId, visit }
    items.push({ ...base, kind: 'visit', key: `visit-${visit.id}`, day: visit.day, late: visit.status === 'planned' && visit.day < today })
    if (visit.nextDay !== null && nextStands(visit, visits)) items.push({ ...base, kind: 'next', key: `next-${visit.id}`, day: visit.nextDay, late: visit.nextDay < today })
  }
  for (const task of tasks.filter(mine)) {
    if (task.due !== null && task.status !== 'dropped') items.push({ kind: 'due', key: `due-${task.id}`, day: task.due, clinicId: task.clinicId, task, late: isLate(task, today) })
  }
  return items.filter((i) => i.day >= range.from && i.day <= range.to).sort((a, b) => a.day.localeCompare(b.day) || AGENDA_ORDER[a.kind] - AGENDA_ORDER[b.kind])
}

// ── 타임라인 ──────────────────────────────────────────────

const NONE = '없음'
/** 과제 바뀜 한 줄의 글 */
export function logText(log: TaskLog): string {
  const change = (name: string, read: (value: string) => string) => `${name}: ${log.before ? read(log.before) : NONE} → ${log.after ? read(log.after) : NONE}`
  switch (log.kind) {
    case 'created':
      return '과제를 적었어요'
    case 'status':
      return change('상태', (value) => TASK_STATUS_NAMES[value as TaskStatus] ?? value)
    case 'due':
      return change('기한', (value) => dayText(value, koreaDay(log.at)))
    case 'owner':
      return change('담당', (value) => value)
    case 'note':
      return log.note ?? ''
  }
}

export type TimelineItem = { key: string; day: string; /** 같은 날 안의 차례 */ at: string } & (
  | { kind: 'visit'; visit: Visit }
  | { kind: 'task'; log: TaskLog; task: ConsultTask | null }
  | { kind: 'file'; file: ConsultFile }
  | { kind: 'report'; report: ConsultNotes['reports'][number] }
)

/** 한 의원에 쌓인 일: 최근 날 먼저, 같은 날은 방문이 먼저이고 나머지는 늦게 적은 것 먼저 */
export function timelineOf(notes: Pick<ConsultNotes, 'visits' | 'tasks' | 'logs' | 'files' | 'reports'>, clinicId: string): TimelineItem[] {
  const mine = <T extends { clinicId: string }>(rows: readonly T[]) => rows.filter((row) => row.clinicId === clinicId)
  const tasks = new Map(mine(notes.tasks).map((task) => [task.id, task]))
  const items: TimelineItem[] = [
    ...mine(notes.visits).map((visit): TimelineItem => ({ kind: 'visit', key: `visit-${visit.id}`, day: visit.day, at: visit.createdAt, visit })),
    ...mine(notes.logs).map((log): TimelineItem => ({ kind: 'task', key: `task-${log.id}`, day: koreaDay(log.at), at: log.at, log, task: tasks.get(log.taskId) ?? null })),
    ...mine(notes.files).map((file): TimelineItem => ({ kind: 'file', key: `file-${file.id}`, day: koreaDay(file.createdAt), at: file.createdAt, file })),
    ...mine(notes.reports).map((report): TimelineItem => ({ kind: 'report', key: `report-${report.id}`, day: koreaDay(report.createdAt), at: report.createdAt, report })),
  ]
  const visitFirst = (item: TimelineItem) => (item.kind === 'visit' ? 0 : 1)
  return items.sort((a, b) => b.day.localeCompare(a.day) || visitFirst(a) - visitFirst(b) || b.at.localeCompare(a.at))
}
