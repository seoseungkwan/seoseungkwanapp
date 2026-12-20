import { addDays, addMonths, diffDays, monthRange, weekdayOf, weekStartOf } from '@/lib/analytics/dates'
import type { Draft, Occurrence, ScheduleColor, ScheduleRepeat, ScheduleView } from '@/types/schedule'
import type { TimeProblem } from './draft'

// 일정 탭 글자·기간 (spec schedule REQ-10104, design.md 4절 text.ts). 글자는 requirements.md '화면 글자'(= 승인 시안 글자) 그대로다.
// 순수 함수다. 날짜 계산은 lib/analytics/dates만 쓴다

const WEEKDAY = ['', '월', '화', '수', '목', '금', '토', '일'] // weekdayOf: 1=월 … 7=일

const pad = (n: number) => String(n).padStart(2, '0')
const yearOf = (day: string) => Number(day.slice(0, 4))
const monthOf = (day: string) => Number(day.slice(5, 7))
const dateOf = (day: string) => Number(day.slice(8, 10))
const weekdayName = (day: string) => WEEKDAY[weekdayOf(day)]

export const COLOR_NAMES: Readonly<Record<ScheduleColor, string>> = {
  peacock: '공작',
  sage: '세이지',
  banana: '바나나',
  tomato: '토마토',
  grape: '포도',
  graphite: '흑연',
}

/** 인라인 색(예약 색판 토큰만 같이 쓴다 — 예약 CAL_TONES 클래스는 빌리지 않는다) */
export function colorVars(color: ScheduleColor) {
  return {
    background: `var(--cal-${color}-soft)`,
    color: `var(--cal-${color}-on)`,
    borderLeftColor: `var(--cal-${color})`,
  }
}

// ── 기간 ────────────────────────────────────────────────

/** 보는 기간: 월 = 그달 1일이 든 주 월요일 ~ 말일이 든 주 일요일, 주 = 월~일, 일 = 그날 */
export function viewRange(view: ScheduleView, anchor: string): { from: string; to: string } {
  if (view === 'day') return { from: anchor, to: anchor }
  if (view === 'week') {
    const from = weekStartOf(anchor)
    return { from, to: addDays(from, 6) }
  }
  const month = monthRange(anchor.slice(0, 7))
  return { from: weekStartOf(month.from), to: addDays(weekStartOf(month.to), 6) }
}

/** 앞뒤 옮기기: 일 ±1 · 주 ±7 · 월은 (해·달 ±1)의 1일 */
export function step(view: ScheduleView, anchor: string, dir: 1 | -1): string {
  if (view === 'day') return addDays(anchor, dir)
  if (view === 'week') return addDays(anchor, 7 * dir)
  return `${addMonths(anchor.slice(0, 7), dir)}-01`
}

/** 도구 줄 h1 기간 글 */
export function periodLabel(view: ScheduleView, anchor: string): string {
  if (view === 'month') return `${yearOf(anchor)}년 ${monthOf(anchor)}월`
  if (view === 'day') return `${yearOf(anchor)}년 ${dayLabel(anchor)}`
  const { from, to } = viewRange('week', anchor)
  const head = `${yearOf(from)}년 ${monthOf(from)}월 ${dateOf(from)}일`
  if (yearOf(from) !== yearOf(to)) return `${head} – ${yearOf(to)}년 ${monthOf(to)}월 ${dateOf(to)}일`
  if (monthOf(from) !== monthOf(to)) return `${head} – ${monthOf(to)}월 ${dateOf(to)}일`
  return `${head} – ${dateOf(to)}일`
}

// ── 날짜·시각 글 ─────────────────────────────────────────

/** {M}월 {D}일 ({요일}) */
export function dayLabel(day: string): string {
  return `${monthOf(day)}월 ${dateOf(day)}일 (${weekdayName(day)})`
}

/** 날짜 범위: 같은 날이면 dayLabel, 다른 날이면 `… ~ {D}일 ({요일})`(다른 달이면 달, 다른 해면 해도) */
export function rangeText(a: string, b: string): string {
  if (a === b) return dayLabel(a)
  const otherYear = yearOf(a) !== yearOf(b)
  const year = otherYear ? `${yearOf(b)}년 ` : ''
  const month = otherYear || monthOf(a) !== monthOf(b) ? `${monthOf(b)}월 ` : ''
  return `${dayLabel(a)} ~ ${year}${month}${dateOf(b)}일 (${weekdayName(b)})`
}

/** 길이: {n}분 · {h}시간 · {h}시간 {m}분 */
export function durText(min: number): string {
  if (min < 60) return `${min}분`
  const hours = Math.floor(min / 60)
  return min % 60 === 0 ? `${hours}시간` : `${hours}시간 ${min % 60}분`
}

/** HH:MM (1440 → 24:00) */
export function hm(min: number): string {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`
}

/** 여러 날 막대 끝 글: 같은 달 {D}~{D}일, 다른 달 {M}/{D}~{M}/{D} */
export function barRange(day: string, endDay: string): string {
  return day.slice(0, 7) === endDay.slice(0, 7)
    ? `${dateOf(day)}~${dateOf(endDay)}일`
    : `${monthOf(day)}/${dateOf(day)}~${monthOf(endDay)}/${dateOf(endDay)}`
}

// ── 반복·칸 도움 글 ───────────────────────────────────────

/** 안 함 · 매주 {요일}요일 · 매달 {D}일 (묶음 시작 날 기준) */
export function repeatText(repeat: ScheduleRepeat, startDay: string): string {
  if (repeat === 'week') return `매주 ${weekdayName(startDay)}요일`
  if (repeat === 'month') return `매달 ${dateOf(startDay)}일`
  return '안 함'
}

/** 반복 칸 아래 글. 하루 종일은 '같은 시간에 ' 없음, 매달 29~31일은 끝 글이 붙는다 */
export function repeatHint(draft: Draft): string {
  const same = draft.allDay ? '' : '같은 시간에 '
  if (draft.repeat === 'week') return `매주 ${weekdayName(draft.startDay)}요일마다 ${same}보여요`
  if (draft.repeat === 'month') {
    const date = dateOf(draft.startDay)
    return `매달 ${date}일마다 ${same}보여요${date >= 29 ? `. ${date}일이 없는 달은 그달 마지막 날에 보여요` : ''}`
  }
  return '한 번만 보여요'
}

/** 날짜 칸 아래 글: {날} 하루 · {범위} · {n}일 */
export function dateHint(draft: Draft): string {
  return draft.endDay > draft.startDay
    ? `${rangeText(draft.startDay, draft.endDay)} · ${diffDays(draft.startDay, draft.endDay) + 1}일`
    : `${dayLabel(draft.startDay)} 하루`
}

/** 시간 칸 아래 글 */
export function timeHint(draft: Draft): string {
  return `${durText(draft.endMin - draft.startMin)} · 1430처럼 쳐도 돼요 · 5분 단위`
}

const TIME_ERRORS: Readonly<Record<TimeProblem, string>> = {
  format: '시간을 14:30처럼 적어 주세요',
  step: '5분 단위로 적어 주세요 (예: 14:30)',
  order: '끝 시간을 시작보다 뒤로 적어 주세요',
}

export function timeError(kind: TimeProblem): string {
  return TIME_ERRORS[kind]
}

// ── 일정 글 ──────────────────────────────────────────────

const timeRange = (occ: Occurrence, dash: string) => `${hm(occ.event.startMin ?? 0)}${dash}${hm(occ.event.endMin ?? 0)}`
const repeatTail = (occ: Occurrence) => (occ.event.repeat === 'none' ? '' : ` · ${repeatText(occ.event.repeat, occ.event.startDay)}`)

/** 말풍선·화면 읽기: {제목} · {HH:MM}–{HH:MM} | 하루 종일 | {범위} 하루 종일 [· {반복 글}] */
export function itemLabel(occ: Occurrence): string {
  const when = occ.event.allDay ? (occ.span > 1 ? `${rangeText(occ.day, occ.endDay)} 하루 종일` : '하루 종일') : timeRange(occ, '–')
  return `${occ.event.title} · ${when}${repeatTail(occ)}`
}

/** 시간 칸의 시각 글 {HH:MM}–{HH:MM} */
export function blockTime(occ: Occurrence): string {
  return occ.event.allDay ? '하루 종일' : timeRange(occ, '–')
}

export type DetailRow = { label: '날짜' | '시간' | '반복' | '색' | '메모'; text: string }

/** 일정 보기 칸 다섯 줄(날짜는 그 회차, 반복 글은 묶음 시작 날 기준, 메모가 없으면 '없음') */
export function detailRows(occ: Occurrence): DetailRow[] {
  const { event } = occ
  const minutes = (event.endMin ?? 0) - (event.startMin ?? 0)
  return [
    { label: '날짜', text: occ.span > 1 ? `${rangeText(occ.day, occ.endDay)} · ${occ.span}일` : dayLabel(occ.day) },
    { label: '시간', text: event.allDay ? '하루 종일' : `${timeRange(occ, ' – ')} · ${durText(minutes)}` },
    { label: '반복', text: repeatText(event.repeat, event.startDay) },
    { label: '색', text: COLOR_NAMES[event.color] },
    { label: '메모', text: event.memo === '' ? '없음' : event.memo },
  ]
}

/** 반복 확인 창 글. '앞으로 모두'의 과/와는 요일 글자 받침으로(월·목·금·일 과, 화·수·토 와) */
export function scopeHints(occ: Occurrence, act: 'edit' | 'delete'): { title: string; sub: string; one: string; future: string } {
  const remove = act === 'delete'
  const day = dayLabel(occ.day)
  const particle = '월목금일'.includes(weekdayName(occ.day)) ? '과' : '와'
  return {
    title: `반복 일정을 어디까지 ${remove ? '지울까요' : '바꿀까요'}?`,
    sub: `'${occ.event.title}' · ${repeatText(occ.event.repeat, occ.event.startDay)}`,
    one: `${day} 하나만 ${remove ? '지워요' : '바꿔요'}. 다른 날은 그대로예요.`,
    future: `${day}${particle} 그 뒤의 반복 일정을 모두 ${remove ? '지워요. 지난 일정은 남아요.' : '바꿔요. 지난 일정은 그대로예요.'}`,
  }
}

/** 지우기 창 둘째 줄: {날짜 또는 범위} + ( · 하루 종일 | {HH:MM} – {HH:MM}) */
export function deleteSummary(occ: Occurrence): string {
  const when = occ.span > 1 ? rangeText(occ.day, occ.endDay) : dayLabel(occ.day)
  return `${when}${occ.event.allDay ? ' · 하루 종일' : ` ${timeRange(occ, ' – ')}`}`
}
