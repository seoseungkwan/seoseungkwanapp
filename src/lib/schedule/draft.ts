import { addDays, diffDays, isYmd, todayInKorea } from '@/lib/analytics/dates'
import { privacyProblem } from '@/lib/worklog/notes'
import type { ChangeScope, Draft, Occurrence, ScheduleFields, ScheduleView } from '@/types/schedule'

// 오른쪽 칸 값·저장 계획 (spec schedule REQ-10103, design.md 4절 draft.ts, requirements.md 기본값 8·12). 순수 함수다 — 오늘·지금은 받는다.
// 칸 값(Draft)은 하루 종일이어도 숨은 시각을 쥐고, 보낼 때만 toFields가 시각을 비운다

export type TimeProblem = 'format' | 'step' | 'order'
export type DraftProblems = { title?: true; time?: TimeProblem; privacyTitle?: true; privacyMemo?: true }

type Notice = { notice: string }
type ChangePlan = { kind: 'change'; id: string; day: string; scope: ChangeScope } & Notice
type AskPlan = { kind: 'ask' }
/** [저장] 계획. ask = 반복 일정인데 범위를 아직 안 골랐다(반복 확인 창을 연다) */
export type SavePlan = ({ kind: 'add' } & Notice) | ({ kind: 'update'; id: string } & Notice) | ChangePlan | AskPlan
/** [지우기] 계획. change는 새 값 없이(null) 부른다 */
export type DeletePlan = ({ kind: 'delete'; id: string } & Notice) | ChangePlan | AskPlan
/** 실제로 돌릴 계획(ask 뺌) */
export type RunPlan = Exclude<SavePlan | DeletePlan, AskPlan>

const HIDDEN_START = 540 // 하루 종일 칸이 쥐는 숨은 시각 09:00~10:00
const HIDDEN_END = 600
const DAY_END = 1440
const LAST_START = 1435 // 시작은 23:55까지
const LAST_DEFAULT = 1380 // 오늘 [일정 추가] 기본 시작은 23:00까지
const MAX_EXTRA_DAYS = 30 // 여러 날 일정은 31일까지(끝 − 시작 ≤ 30)
const STEP = 5

const NOTICE = {
  add: '일정을 저장했어요.',
  update: '일정을 고쳤어요.',
  editOne: '이 일정만 고쳤어요.',
  editFuture: '앞으로의 반복 일정을 모두 고쳤어요.',
  delete: '일정을 지웠어요.',
  deleteOne: '이 일정만 지웠어요.',
  deleteFuture: '앞으로의 반복 일정을 모두 지웠어요.',
} as const

/** 새 일정 기본 시작(분): 그날이 오늘이면 지금 다음 정각(23:00까지), 아니면 09:00 */
export function addStart(day: string, today: string, nowMin: number): number {
  return day === today ? Math.min(Math.ceil((nowMin + 1) / 60) * 60, LAST_DEFAULT) : HIDDEN_START
}

/** [일정 추가]의 날: 월 보기이고 보는 달(해·달)이 오늘 달이 아니면 그달 1일, 아니면 보는 날 */
export function addDay(view: ScheduleView, anchor: string, today: string): string {
  return view === 'month' && anchor.slice(0, 7) !== today.slice(0, 7) ? `${anchor.slice(0, 7)}-01` : anchor
}

/** 빈 칸: 그날 하루, 시작부터 1시간(24:00 넘지 않음), 하루 종일이면 숨은 시각 09:00~10:00 */
export function blankDraft(day: string, startMin: number, allDay = false): Draft {
  return {
    title: '',
    startDay: day,
    endDay: day,
    allDay,
    startMin: allDay ? HIDDEN_START : startMin,
    endMin: allDay ? HIDDEN_END : Math.min(startMin + 60, DAY_END),
    repeat: 'none',
    color: 'peacock',
    memo: '',
  }
}

/** 고치기 칸: 그 회차의 날(시작 날 = 회차 날, 끝 날 = 회차 끝)과 일정 값 */
export function draftOf(occ: Occurrence): Draft {
  const { title, allDay, startMin, endMin, repeat, color, memo } = occ.event
  return {
    title,
    startDay: occ.day,
    endDay: occ.endDay,
    allDay,
    startMin: allDay || startMin === null ? HIDDEN_START : startMin,
    endMin: allDay || endMin === null ? HIDDEN_END : endMin,
    repeat,
    color,
    memo,
  }
}

/** 시간 글 → 분. 빈칸은 뺀다. H·HH·HMM·HHMM·H:MM·HH:MM, 0:00~24:00(24시는 0분만), 5분 단위가 아니면 step */
export function parseTime(text: string): number | 'format' | 'step' {
  const t = text.replace(/\s/g, '')
  let hour: number
  let minute: number
  if (/^\d{1,2}:\d{2}$/.test(t)) [hour, minute] = t.split(':').map(Number)
  else if (/^\d{1,2}$/.test(t)) [hour, minute] = [Number(t), 0]
  else if (/^\d{3,4}$/.test(t)) [hour, minute] = [Number(t.slice(0, -2)), Number(t.slice(-2))]
  else return 'format'
  if (hour > 24 || minute > 59 || (hour === 24 && minute > 0)) return 'format'
  if (minute % STEP !== 0) return 'step'
  return hour * 60 + minute
}

/** 시작을 옮기면 길이를 지켜 끝도 옮긴다(시작은 23:55까지, 끝은 24:00까지) */
export function setStart(draft: Draft, min: number): Draft {
  const length = Math.max(draft.endMin - draft.startMin, STEP)
  const startMin = Math.min(min, LAST_START)
  return { ...draft, startMin, endMin: Math.min(startMin + length, DAY_END) }
}

/** 끝만 바꾼다. 끝 ≤ 시작이면 order */
export function setEnd(draft: Draft, min: number): Draft | 'order' {
  return min <= draft.startMin ? 'order' : { ...draft, endMin: min }
}

/** 날짜 칸: 시작을 바꾸면 길이 그대로 끝도, 끝은 시작보다 앞이면 시작·시작 + 30일보다 뒤면 시작 + 30일. 여러 날이면 하루 종일 */
export function setDates(draft: Draft, change: { start: string } | { end: string }): Draft {
  let { startDay, endDay } = draft
  if ('start' in change) {
    if (!isYmd(change.start)) return draft
    const length = Math.min(Math.max(diffDays(startDay, endDay), 0), MAX_EXTRA_DAYS)
    startDay = change.start
    endDay = addDays(startDay, length)
  } else {
    if (!isYmd(change.end)) return draft
    const last = addDays(startDay, MAX_EXTRA_DAYS)
    endDay = change.end < startDay ? startDay : change.end > last ? last : change.end
  }
  return { ...draft, startDay, endDay, allDay: endDay > startDay ? true : draft.allDay }
}

/** 칸마다 문제. 하루 종일이면 시각을 보지 않는다 */
export function draftProblems(draft: Draft): DraftProblems {
  const problems: DraftProblems = {}
  if (draft.title.trim() === '') problems.title = true
  const time = draft.allDay ? null : timeProblem(draft.startMin, draft.endMin)
  if (time) problems.time = time
  if (privacyProblem(draft.title)) problems.privacyTitle = true
  if (privacyProblem(draft.memo)) problems.privacyMemo = true
  return problems
}

function timeProblem(start: number, end: number): TimeProblem | null {
  const inDay = (min: number) => Number.isInteger(min) && min >= 0 && min <= DAY_END
  if (!inDay(start) || !inDay(end)) return 'format'
  if (start % STEP !== 0 || end % STEP !== 0) return 'step'
  return end <= start ? 'order' : null
}

export function canSave(problems: DraftProblems): boolean {
  return Object.keys(problems).length === 0
}

/** 보내는 칸 아홉: 제목·메모 앞뒤 빈칸 뺌, 하루 종일이면 시각 null, 시간 일정이면 끝 날 = 시작 날 */
export function toFields(draft: Draft): ScheduleFields {
  return {
    title: draft.title.trim(),
    start_day: draft.startDay,
    end_day: draft.allDay ? draft.endDay : draft.startDay,
    all_day: draft.allDay,
    start_min: draft.allDay ? null : draft.startMin,
    end_min: draft.allDay ? null : draft.endMin,
    repeat: draft.repeat,
    color: draft.color,
    memo: draft.memo.trim(),
  }
}

/** [저장]: 새 일정 add · 반복 아닌 일정 update · 반복 일정은 고른 범위로 change(범위가 없으면 ask) */
export function savePlan(original: Occurrence | null, _draft: Draft, scope?: ChangeScope): SavePlan {
  if (original === null) return { kind: 'add', notice: NOTICE.add }
  const { id, repeat } = original.event
  if (repeat === 'none') return { kind: 'update', id, notice: NOTICE.update }
  if (scope === undefined) return { kind: 'ask' }
  return { kind: 'change', id, day: original.day, scope, notice: scope === 'one' ? NOTICE.editOne : NOTICE.editFuture }
}

/** [지우기]: 반복 아닌 일정 delete · 반복 일정은 고른 범위로 change(범위가 없으면 ask) */
export function deletePlan(occ: Occurrence, scope?: ChangeScope): DeletePlan {
  const { id, repeat } = occ.event
  if (repeat === 'none') return { kind: 'delete', id, notice: NOTICE.delete }
  if (scope === undefined) return { kind: 'ask' }
  return { kind: 'change', id, day: occ.day, scope, notice: scope === 'one' ? NOTICE.deleteOne : NOTICE.deleteFuture }
}

const KOREA_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** 한국 날짜와 0시부터 분 */
export function koreaNow(now: Date): { day: string; min: number } {
  const parts = Object.fromEntries(KOREA_TIME.formatToParts(now).map((part) => [part.type, part.value]))
  return { day: todayInKorea(now), min: (Number(parts.hour) % 24) * 60 + Number(parts.minute) }
}
