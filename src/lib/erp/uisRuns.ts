import { addDays, compareYmd, diffDays, isYmd, weekdayOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { UisErpRun } from '@/types/uisDoor'

// 의사랑 도우미의 ERP 채운 기록 · 기간 · 시간표를 화면 글로(spec uis-helper REQ-18114, 글은 승인 시안 docs/mockups/uis-pull 그대로).
// 기록에는 날짜 · 결과 · 칸 수뿐이다. 날짜는 모두 한국 날짜 글자. 순수 함수

/** 도우미의 [기간 채우기] 규칙(erp-auto REQ-17023): 한 번에 31일, 62일 전부터 오늘까지 */
export const FILL_MAX_DAYS = 31
export const FILL_BACK_DAYS = 62

const WEEKDAYS = ['월', '화', '수', '목', '금', '토', '일']
export const monthDay = (ymd: string) => `${Number(ymd.slice(5, 7))}월 ${Number(ymd.slice(8, 10))}일`

/** '12월 17일 목' */
export const dayText = (ymd: string): string => `${monthDay(ymd)} ${WEEKDAYS[weekdayOf(ymd) - 1]}`

/** '12월 1일 ~ 12월 18일'. 올해가 아니면 해를 붙인다 */
export function spanText({ from, to }: DateRange, today: string): string {
  const text = (ymd: string) => (ymd.slice(0, 4) === today.slice(0, 4) ? '' : `${ymd.slice(0, 4)}년 `) + monthDay(ymd)
  return from === to ? text(from) : `${text(from)} ~ ${text(to)}`
}

export const firstFillDay = (today: string): string => addDays(today, -FILL_BACK_DAYS)

/** [ERP에 채우기]를 막는 까닭. 채울 수 있는 기간이면 null */
export function fillProblem({ from, to }: DateRange, today: string): string | null {
  if (!isYmd(from) || !isYmd(to)) return '날짜를 두 칸 모두 골라 주세요.'
  if (compareYmd(to, today) > 0) return `오늘(${monthDay(today)})까지만 고를 수 있어요.`
  if (compareYmd(from, to) > 0) return '끝 날짜가 시작 날짜보다 앞이에요.'
  if (compareYmd(from, firstFillDay(today)) < 0) return `${monthDay(firstFillDay(today))}부터 고를 수 있어요.`
  return lengthOf(from, to) > FILL_MAX_DAYS ? `한 번에 ${FILL_MAX_DAYS}일까지 채울 수 있어요.` : null
}

const lengthOf = (from: string, to: string) => Math.abs(diffDays(from, to)) + 1

// ── 기록 ──────────────────────────────────────────────

const timeOf = (run: UisErpRun) => Date.parse(run.at) || 0

/** 날마다 마지막 기록 */
export function lastRuns(runs: readonly UisErpRun[]): Map<string, UisErpRun> {
  const last = new Map<string, UisErpRun>()
  for (const run of runs) {
    const seen = last.get(run.date)
    if (seen === undefined || timeOf(run) > timeOf(seen)) last.set(run.date, run)
  }
  return last
}

/** 못 채운 날(그날의 마지막 기록이 못 채움), 옛날부터 */
export const missedDays = (runs: readonly UisErpRun[]): string[] =>
  [...lastRuns(runs).values()].filter((run) => run.result === 'failed').map((run) => run.date).sort()

/** 빠른 단추 [못 채운 날]: 가장 최근에 못 채운 날부터, 기록이 이어서 못 채움인 날까지. 고를 수 있는 날이 없으면 null */
export function missedSpan(runs: readonly UisErpRun[], today: string): DateRange | null {
  const first = firstFillDay(today)
  const days = [...lastRuns(runs).values()].filter(({ date }) => compareYmd(date, first) >= 0 && compareYmd(date, today) <= 0).sort((a, b) => compareYmd(b.date, a.date))
  const newest = days.findIndex((run) => run.result === 'failed')
  if (newest < 0) return null
  const to = days[newest]!.date
  let from = to
  for (const { date, result } of days.slice(newest + 1)) {
    if (result !== 'failed' || lengthOf(date, to) > FILL_MAX_DAYS) break
    from = date
  }
  return { from, to }
}

const KST = 9 * 3_600_000

/** 기록 시각 '12/17 19:30'(한국 시각). 모르는 모양이면 빈 글 */
export function runWhen(at: string): string {
  const ms = Date.parse(at)
  if (Number.isNaN(ms)) return ''
  const kst = new Date(ms + KST).toISOString()
  return `${Number(kst.slice(5, 7))}/${Number(kst.slice(8, 10))} ${kst.slice(11, 16)}`
}

const HOW: Readonly<Record<UisErpRun['by'], string>> = { auto: '저절로', now: '지금 채우기', span: '기간 채우기', late: '저절로 다시' }
export const howText = (by: UisErpRun['by']): string => HOW[by]

export type RunTone = 'positive' | 'warning' | 'negative'
export function resultText({ result, cells }: UisErpRun): { text: string; tone: RunTone } {
  const tail = cells === null ? '' : ` · 칸 ${cells}개`
  switch (result) {
    case 'filled':
      return { text: `채움${tail}`, tone: 'positive' }
    case 'part':
      return { text: `일부만 채움${tail}`, tone: 'warning' }
    case 'skipped':
      return { text: '건너뜀', tone: 'warning' }
    case 'failed':
      return { text: '못 채움', tone: 'negative' }
  }
}

// ── 채우기의 끝 ───────────────────────────────────────

export type FillResult = {
  /** login = 의사랑 · ERP 로그인이 풀림, stopped = 사람이 멈춤, failed = 하나도 못 채움 */
  kind: 'done' | 'stopped' | 'login' | 'failed'
  filled: number
  cells: number
  skipped: number
  failed: number
  /** 못 채운 까닭(도우미의 정해 둔 글) */
  why: string | null
}

const LOGIN = /^E-AUTO-(ERP|UIS)-LOGIN(-|$)/
const CANCELLED = 'E-AUTO-CANCELLED'

/** 부탁한 뒤(since)에 적힌, 고른 날의 기록으로 끝을 센다. 아직 하나도 없으면 null */
export function fillResult(runs: readonly UisErpRun[], { from, to }: DateRange, since: number): FillResult | null {
  // 기록 시각은 초까지라 같은 초에 적힌 것도 뒤로 본다
  const mine = [...lastRuns(runs.filter((run) => timeOf(run) >= Math.floor(since / 1000) * 1000)).values()].filter(({ date }) => date >= from && date <= to)
  if (mine.length === 0) return null
  const put = mine.filter(({ result }) => result === 'filled' || result === 'part')
  const bad = mine.filter(({ result }) => result === 'failed')
  const has = (test: (code: string) => boolean) => bad.some(({ code }) => code !== null && test(code))
  return {
    kind: has((code) => LOGIN.test(code)) ? 'login' : has((code) => code === CANCELLED) ? 'stopped' : put.length === 0 && bad.length > 0 ? 'failed' : 'done',
    filled: put.length,
    cells: put.reduce((sum, { cells }) => sum + (cells ?? 0), 0),
    skipped: mine.filter(({ result }) => result === 'skipped').length,
    failed: bad.length,
    why: bad.find(({ why }) => why !== null)?.why ?? null,
  }
}

// ── 저절로 채우기 ─────────────────────────────────────

/** '저녁 7:30' */
export function autoTimeText(hour: number, minute: number): string {
  const part = hour < 6 ? '새벽' : hour < 12 ? '오전' : hour < 18 ? '오후' : '저녁'
  return `${part} ${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, '0')}`
}

/** 1 = 월 … 7 = 일. 셋 이상 이어지면 '월 ~ 토' */
export function autoDaysText(days: readonly number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b)
  if (sorted.length === 0) return '고른 요일 없음'
  if (sorted.length === 7) return '매일'
  const name = (day: number) => WEEKDAYS[day - 1]
  const last = sorted[sorted.length - 1]!
  return sorted.length >= 3 && last - sorted[0]! === sorted.length - 1 ? `${name(sorted[0]!)} ~ ${name(last)}` : sorted.map(name).join(' · ')
}
export const WEEKDAY_NAMES: readonly string[] = WEEKDAYS
