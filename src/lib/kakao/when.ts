import { addDays, todayInKorea, weekdayOf } from '@/lib/analytics/dates'
import { clockText } from '@/lib/clinic/format'
import { WEEKDAY_NAMES } from '@/types/clinicProfile'

// 카톡알림의 때 글(spec kakao-alimtalk design.md 3-1). 순수 함수만.
// 날짜 계산은 lib/analytics/dates 한 곳, 시각은 Asia/Seoul로 읽어 PC 시간대와 상관없다. DB 시각(UTC 글)을 그대로 받는다.

// h23: 자정을 '24:00'이 아니라 '00:00'으로
const KOREA_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

const monthDay = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`

/** 때 → 한국 날짜 · 'HH:MM'. 못 읽으면 null */
export function koreaParts(at: string | Date): { day: string; time: string } | null {
  const date = typeof at === 'string' ? new Date(at) : at
  if (Number.isNaN(date.getTime())) return null
  const parts = Object.fromEntries(KOREA_TIME.formatToParts(date).map((p) => [p.type, p.value]))
  return { day: todayInKorea(date), time: `${parts.hour}:${parts.minute}` }
}

/** '오늘' | '내일' | 'M월 d일' */
export function dayWord(day: string, today: string): string {
  if (day === today) return '오늘'
  return day === addDays(today, 1) ? '내일' : monthDay(day)
}

/** 보낼 때 '오늘 20:00' | '내일 08:00' | 'M월 d일 20:00'. 못 읽으면 빈 글 */
export function dueLabel(at: string | Date, now: Date): string {
  const due = koreaParts(at)
  return due === null ? '' : `${dayWord(due.day, todayInKorea(now))} ${due.time}`
}

/** 늘 날짜로 적는 때 '12월 14일 14:05'(보낸 기록의 때 칸). 못 읽으면 빈 글 */
export function stampLabel(at: string | Date): string {
  const when = koreaParts(at)
  return when === null ? '' : `${monthDay(when.day)} ${when.time}`
}

/** 예약 칸 '내일 10:00'(시각이 없으면 날만) */
export function visitLabel(day: string, start: number | null, today: string): string {
  return start === null ? dayWord(day, today) : `${dayWord(day, today)} ${clockText(start)}`
}

/** 문구의 {예약일시} '12월 15일 (화) 10:00'(시각이 없으면 '12월 15일 (화)') */
export function apptLabel(day: string, start: number | null): string {
  const date = `${monthDay(day)} (${WEEKDAY_NAMES[weekdayOf(day) - 1]})`
  return start === null ? date : `${date} ${clockText(start)}`
}

/** 그 예약의 보낼 때(한국 시각 ISO 글): 전날 = 오실 날 하루 전 + 전날 시각, 당일 = 오실 날 + 당일 시각 */
export function dueAtOf(day: string, stage: 'pre' | 'day', times: { preAt: string; dayAt: string }): string {
  return stage === 'pre' ? `${addDays(day, -1)}T${times.preAt}:00+09:00` : `${day}T${times.dayAt}:00+09:00`
}

/** 전날 · 당일 시각의 다음 차례: 오늘 그 시각 전이면 오늘, 아니면 내일(AC-11321.4). day = 보낼 날, at = 보낼 때(한국 시각 ISO 글) */
export function nextDue(stage: 'pre' | 'day', times: { preAt: string; dayAt: string }, now: Date): { day: string; at: string } {
  const today = todayInKorea(now)
  const on = (day: string) => ({ day, at: `${day}T${stage === 'pre' ? times.preAt : times.dayAt}:00+09:00` })
  return isPast(on(today).at, now) ? on(addDays(today, 1)) : on(today)
}

/** 표시한 날 글 '12월 14일'(오늘이어도 날짜로) */
export const sentDay = monthDay

/** 그 때가 되었거나 지났나(DB는 due_at > now()인 줄만 만든다) */
export function isPast(at: string | Date, now: Date): boolean {
  return new Date(at).getTime() <= now.getTime()
}
