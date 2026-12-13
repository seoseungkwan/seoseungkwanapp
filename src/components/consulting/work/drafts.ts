import { CATEGORY_NAMES, PRIORITY_NAMES, TASK_KIND_NAMES, TASK_STATUS_NAMES, titleOf, VISIT_KIND_NAMES, VISIT_STATUS_NAMES } from '@/lib/consulting/timeline'
import type { ConsultTask, TaskDraft, TaskPriority, TaskStatus, Visit, VisitDraft } from '@/types/consulting'

// 업무관리의 고르기 목록과 새 줄의 첫 값(spec consulting AC-13217.1 · AC-13217.2)

const optionsOf = <T extends string>(names: Record<T, string>): { id: T; name: string }[] => (Object.entries(names) as [T, string][]).map(([id, name]) => ({ id, name }))
export const VISIT_KINDS = optionsOf(VISIT_KIND_NAMES)
export const VISIT_STATUSES = optionsOf(VISIT_STATUS_NAMES)
export const TASK_KINDS = optionsOf(TASK_KIND_NAMES)
export const CATEGORIES = optionsOf(CATEGORY_NAMES)
export const PRIORITIES: { id: TaskPriority; name: string }[] = optionsOf(PRIORITY_NAMES)
export const TASK_STATUSES: { id: TaskStatus; name: string }[] = optionsOf(TASK_STATUS_NAMES)

/** 다른 화면이 넘긴 과제 첫 값(나머지 칸은 있을 수도) */
export type TaskStart = Partial<TaskDraft>
export const newTask = (start: TaskStart = {}): TaskDraft => ({
  clinicId: '', visitId: null, kind: 'task', category: 'other', detail: null, owner: null, priority: 'mid', due: null, status: 'open', doneOn: null,
  metric: null, target: null, startedOn: null, verdict: null, verdictNote: null, shared: false, ...start, title: titleOf(start.title ?? ''),
})
export const newVisit = (start: Partial<VisitDraft> & { day: string }, today: string): VisitDraft => ({
  clinicId: '', kind: 'visit', status: start.day > today ? 'planned' : 'done', nextDay: null, title: '', attendee: null, summary: null, requests: null, state: null, ...start,
})

const drop = <T extends object, K extends keyof T>(row: T, keys: readonly K[]) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key as K))) as Omit<T, K>
/** 저장된 줄 → 고쳐 보낼 값(만든 때 · 고친 때는 서버가 정한다) */
export const draftOf = (task: ConsultTask): TaskDraft & { id: string } => drop(task, ['createdAt', 'updatedAt'])
export const visitDraftOf = (visit: Visit): VisitDraft & { id: string } => drop(visit, ['createdAt'])
