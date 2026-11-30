import { addDays, addMonthsToDay, compareYmd, diffDays, isYmd, todayInKorea } from '@/lib/analytics/dates'
import type { RevisitPlan, RevisitRun, RevisitRunKind } from '@/types/revisit'

// 언제 · 무엇을 넣나(spec revisit-sync AC-9710.2 · AC-9706.1 · AC-9707.3, design.md 3-2 schedule.ts · 5절).
// 서버(revisit_claim)가 같은 규칙을 다시 본다 — 여기는 앱 틀이 '통로를 열 만한가'를 고르는 데만 쓴다(할 일이 없으면 통로를 건드리지 않음).
// 오늘(T)은 서버 계획의 today(한국 날짜), 저녁 시각은 now의 한국 시각으로 본다. 기록은 시작한 때의 한국 날짜로 '오늘 것'을 가른다.
// 실패 다시 하기(마지막 실패 30분 뒤 · 그날 3번 아래, 처음 1년은 오류 30분 뒤)는 서버와 같은 규칙을 기록이 보이는 만큼 미리 본다.

/** 넣기 설정 처음 값(AC-9707.3) — 서버 칸 기본값과 같다 */
export const REVISIT_SCHEDULE_DEFAULTS = Object.freeze({ autoOn: true, firstOpenOn: true, eveningOn: true, eveningAt: '19:30' })
/** 한 번에 넣는 기간의 가장 긴 날 수(양 끝 포함) */
export const WINDOW_MAX_DAYS = 400
/** 실패한 넣기를 다시 잡기까지(ms) */
export const RETRY_AFTER_MS = 30 * 60_000
/** 그날 같은 종류 실패가 이만큼이면 그날은 더 하지 않는다 */
export const FAILS_PER_DAY = 3

const EVENING_AT = /^([01][0-9]|2[0-3]):[0-5][0-9]$/

// h23: 자정을 '24:00'이 아니라 '00:00'으로
const KOREA_TIME = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** 저녁 넣기 시각 꼴 'HH:MM'(00:00~23:59) — 서버 검사와 같다 */
export function isEveningTime(at: unknown): at is string {
  return typeof at === 'string' && EVENING_AT.test(at)
}

/** 한국 시각 'HH:MM' */
function koreaHm(at: Date): string {
  const parts = Object.fromEntries(KOREA_TIME.formatToParts(at).map((p) => [p.type, p.value]))
  return `${parts.hour}:${parts.minute}`
}

/** 시각 글자 → 한국 날짜(못 읽으면 null) */
function koreaDayOf(at: string): string | null {
  const time = Date.parse(at)
  return Number.isFinite(time) ? todayInKorea(new Date(time)) : null
}

const finishedMs = (run: RevisitRun) => (run.finishedAt === null ? Number.NaN : Date.parse(run.finishedAt))
const failed = (run: RevisitRun) => run.finishedAt !== null && (run.error !== null || run.stopped)
const succeeded = (run: RevisitRun) => run.finishedAt !== null && run.error === null && !run.stopped
const recentlyFailed = (run: RevisitRun, now: Date) => failed(run) && now.getTime() - finishedMs(run) < RETRY_AFTER_MS

/** 그날 처음 열 때 · 저녁: 오늘 성공이 없고, 오늘 실패가 3번 아래이고, 마지막 실패 30분 뒤 */
function dailyDue(kind: 'open' | 'evening', runs: readonly RevisitRun[], today: string, now: Date): boolean {
  const mine = runs.filter((r) => r.kind === kind)
  const ofToday = mine.filter((r) => koreaDayOf(r.startedAt) === today)
  if (ofToday.some(succeeded)) return false
  if (ofToday.filter(failed).length >= FAILS_PER_DAY) return false
  return !mine.some((r) => recentlyFailed(r, now))
}

/**
 * 앱 틀이 지금 할 일(AC-9710.2). 차례는 처음 1년(끝나지 않았고 멈춘 날이 오늘이 아님) → 그날 처음 열 때 → 저녁(지금 ≥ 저녁 시각).
 * 꺼짐 · 넣는 PC 없음 · 저절로 넣기 꺼짐 · 멈춤 오류면 아무 일도 없다(AC-9710.1). 처음 1년이 끝나기 전에는 날마다 넣기가 없다.
 * runs는 최근 기록(오늘 것 말고도 섞여도 된다 — 시작한 때의 한국 날짜로 가른다)
 */
export function dueKind(plan: RevisitPlan, now: Date, runs: readonly RevisitRun[]): 'first' | 'open' | 'evening' | null {
  if (!plan.enabled || plan.pcTag === null || !plan.autoOn || plan.stopError !== null) return null
  const today = plan.today
  if (plan.firstState !== 'done') {
    if (plan.firstPausedOn === today) return null
    const firstErrored = runs.some((r) => r.kind === 'first' && r.error !== null && recentlyFailed(r, now))
    return firstErrored ? null : 'first'
  }
  if (plan.firstOpenOn && dailyDue('open', runs, today, now)) return 'open'
  if (plan.eveningOn && isEveningTime(plan.eveningAt) && koreaHm(now) >= plan.eveningAt && dailyDue('evening', runs, today, now)) return 'evening'
  return null
}

/** 끝에서 400일(양 끝 포함)로 자른다 */
function clip(from: string, to: string): { from: string; to: string } {
  return diffDays(from, to) + 1 > WINDOW_MAX_DAYS ? { from: addDays(to, -(WINDOW_MAX_DAYS - 1)), to } : { from, to }
}

/**
 * 넣을 기간(내원 날, 양 끝 포함). null = 기간 없음(꼬리표가 바뀐 분만).
 * first = 서버에 정한 firstFrom~firstTo, 없으면 T − 1년 + 1일 ~ T(AC-9706.1) · open = through + 1 ~ T − 1(비면 null) ·
 * evening · manual = min(through + 1, T) ~ T. through가 없으면 open은 어제 하루, evening · manual은 오늘 하루. 400일보다 길면 끝에서 400일
 */
export function windowFor(
  kind: RevisitRunKind,
  plan: Pick<RevisitPlan, 'throughDay' | 'firstFrom' | 'firstTo'>,
  today: string,
): { from: string; to: string } | null {
  if (kind === 'first') {
    const { firstFrom, firstTo } = plan
    if (firstFrom !== null && firstTo !== null && isYmd(firstFrom) && isYmd(firstTo)) return { from: firstFrom, to: firstTo }
    return { from: addDays(addMonthsToDay(today, -12), 1), to: today }
  }
  const next = plan.throughDay !== null && isYmd(plan.throughDay) ? addDays(plan.throughDay, 1) : null
  if (kind === 'open') {
    const to = addDays(today, -1)
    const from = next ?? to
    return compareYmd(from, to) > 0 ? null : clip(from, to)
  }
  const from = next !== null && compareYmd(next, today) < 0 ? next : today
  return clip(from, today)
}
