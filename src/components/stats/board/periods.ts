import { addDays, addMonths, addMonthsToDay, compareYmd, isMonth, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { lastMonthEnd, yearAgoEnd } from '@/lib/snapshot/keys'
import type { DateRange } from '@/types/dates'
import type { SnapshotWant } from '@/types/snapshot'
import type { BoardPeriod, BoardPeriodKey } from '@/types/statsBoard'
import { pickRange, type StatsChoice } from '../periodPick'
import { keyOfChoice } from '../snapshot/spans'
import { rangeOf, statsRange, type StatsPeriod, type StatsRange } from '../view'

// 통계 탭 기간(spec stats-board REQ-10003 · 시안과 다른 것 3 · 11): 고르기 목록 · BoardPeriod 만들기 · 기간 글 · 조사.
// 순수 모듈이다. 범위는 지금 통계 화면 · 통째 저장본과 같은 함수로 정한다(빠른 기간 statsRange, 달 · 직접 pickRange — 어제까지) →
// 저장본 열쇠의 숫자와 화면 기간 글이 같은 날을 가리킨다. 올해 누적만 새로 정한다(저장본 ytd = 1/1~지난달 말일, 이 창에 불러오면 어제까지)

export type PeriodPick = { key: Exclude<BoardPeriodKey, 'custom'> } | { key: 'custom'; from: string; to: string }
/** 고르기 한 칸. group: quick = 빠른 기간 · month = 저장본에 있는 달 · custom = 직접 고르기 */
export type PeriodChoice = { key: BoardPeriodKey; name: string; group: 'quick' | 'month' | 'custom' }

/** 처음 고른 기간(시안과 다른 것 11) */
export const DEFAULT_PICK: PeriodPick = { key: 'q30d' }
export const CUSTOM_CHOICE = '직접 고르기'

const YEAR_PREV = '작년 같은 때'
const QUICK: readonly { key: 'q7d' | 'q30d' | 'q90d' | 'q12m'; period: StatsPeriod; name: string; prevName: string }[] = [
  { key: 'q7d', period: '7d', name: '최근 7일', prevName: '지난 7일' },
  { key: 'q30d', period: '30d', name: '최근 30일', prevName: '지난 30일' },
  { key: 'q90d', period: '90d', name: '최근 90일', prevName: '지난 90일' },
  { key: 'q12m', period: '12m', name: '최근 12달', prevName: YEAR_PREV },
]
const THIS_NAME = '이번 달'
const LAST_NAME = '지난달'
const YTD_NAME = '올해 누적'
const CUSTOM_NAME = '직접 고른 기간'
const WEEKDAY = ['', '월', '화', '수', '목', '금', '토', '일']
const MONTH_KEY = /^m(\d{4}-\d{2})$/

const monthNumber = (ymd: string) => Number(ymd.slice(5, 7))
const monthName = (month: string) => `${Number(month.slice(0, 4))}년 ${monthNumber(month)}월`
const shortDay = (ymd: string) => `${monthNumber(ymd)}/${Number(ymd.slice(8, 10))}`
const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)
const later = (a: string, b: string) => (compareYmd(a, b) >= 0 ? a : b)

/** 저장본 달 'YYYY-MM' → 기간 열쇠 'mYYYY-MM' */
export function monthPeriodKey(month: string): BoardPeriodKey {
  return `m${month}`
}

/** 기간 열쇠의 달('mYYYY-MM' → 'YYYY-MM'). 달 열쇠가 아니면 null */
export function monthOfKey(key: BoardPeriodKey): string | null {
  const month = MONTH_KEY.exec(key)?.[1]
  return month !== undefined && isMonth(month) ? month : null
}

/**
 * 고르기 목록(AC-10003.1): 최근 7일 · 30일 · 90일 · 12달 · 이번 달 · 지난달 · 올해 누적 · 저장본에 있는 달들(새 달부터) · 직접 고르기.
 * 이번 달은 달 1일이면 없다(셀 날이 없음). 올해 누적은 1월이면 없다. 저장본 달은 이번 달 · 지난달을 다시 넣지 않는다. 직접 고르기는 비트 PC만(canCustom)
 */
export function periodChoices(a: { today: string; savedMonths: readonly string[]; canCustom: boolean }): PeriodChoice[] {
  const thisMonth = monthOf(a.today)
  const lastMonth = addMonths(thisMonth, -1)
  const quick: PeriodChoice[] = [
    ...QUICK.map(({ key, name }) => ({ key, name, group: 'quick' as const })),
    ...(a.today.endsWith('-01') ? [] : [{ key: 'this' as const, name: THIS_NAME, group: 'quick' as const }]),
    { key: 'last', name: LAST_NAME, group: 'quick' },
    ...(monthNumber(a.today) === 1 ? [] : [{ key: 'ytd' as const, name: YTD_NAME, group: 'quick' as const }]),
  ]
  const months = [...new Set(a.savedMonths)]
    .filter((month) => isMonth(month) && month !== thisMonth && month !== lastMonth && compareYmd(month, thisMonth) < 0)
    .sort((x, y) => compareYmd(y, x))
    .map((month): PeriodChoice => ({ key: monthPeriodKey(month), name: monthName(month), group: 'month' }))
  return [...quick, ...months, ...(a.canCustom ? [{ key: 'custom' as const, name: CUSTOM_CHOICE, group: 'custom' as const }] : [])]
}

const span = ({ from, to }: DateRange): DateRange => ({ from, to })
/** 열두 달 앞 같은 날들(2-29 → 2-28). 한 달로 볼 때 작년 같은 날들도 이것이다(rx-pick-yoy AC-17602.1) */
export const yearBefore = ({ from, to }: DateRange): DateRange => ({ from: addMonthsToDay(from, -12), to: addMonthsToDay(to, -12) })

type Parts = Omit<BoardPeriod, 'key' | 'partial' | 'savedAt' | 'today'>

// 달 · 직접: 지금 통계 화면 달 고르기 · 직접 날짜와 같은 범위(어제까지, pickRange)
function fromPick(range: StatsRange, name: string): Parts {
  return { name, range: span(range.current), prev: span(range.previous), prevName: range.previous.name, yoy: range.lastYear === null ? null : span(range.lastYear) }
}

function partsOf(pick: PeriodPick, today: string, saved: boolean): Parts {
  const yesterday = addDays(today, -1)
  const quick = QUICK.find((one) => one.key === pick.key)
  if (quick !== undefined) {
    const range = statsRange(today, quick.period)
    // 최근 12달은 달 끝까지 잡힌다 → 저장본은 지난달 말일(달마다 저장), 이 창은 어제까지 보인다
    const to = quick.key === 'q12m' ? earlier(range.current.to, saved ? lastMonthEnd(today) : yesterday) : range.current.to
    const current = { from: range.current.from, to }
    // 작년 쪽도 같은 날까지만 센다(spec year-compare AC-12901.1) — 열두 달을 다 세면 올해가 늘 줄어 보인다
    const prev = quick.key === 'q12m' ? { from: range.previous.from, to: yearAgoEnd(to) } : span(range.previous)
    return { name: quick.name, range: current, prev, prevName: quick.prevName, yoy: quick.key === 'q12m' ? prev : yearBefore(current) }
  }
  if (pick.key === 'ytd') {
    const from = `${today.slice(0, 4)}-01-01`
    const current = { from, to: later(from, saved ? lastMonthEnd(today) : yesterday) }
    const prev = yearBefore(current)
    return { name: YTD_NAME, range: current, prev, prevName: YEAR_PREV, yoy: prev }
  }
  if (pick.key === 'custom') {
    return fromPick(pickRange(today, { kind: 'custom', unit: 'day', from: pick.from, to: pick.to }, false), CUSTOM_NAME)
  }
  const thisMonth = monthOf(today)
  const month = pick.key === 'this' ? thisMonth : pick.key === 'last' ? addMonths(thisMonth, -1) : (monthOfKey(pick.key) ?? addMonths(thisMonth, -1))
  const name = pick.key === 'this' ? THIS_NAME : pick.key === 'last' ? LAST_NAME : monthName(month)
  const parts = fromPick(pickRange(today, { kind: 'month', unit: 'day', month }, false), name)
  // 달 1일의 이번 달은 셀 날이 없다(고르기 목록에 없음) — 첫날 하루로 둔다
  return compareYmd(parts.range.to, parts.range.from) < 0 ? { ...parts, range: { from: parts.range.from, to: parts.range.from } } : parts
}

// 달로 세는 기간(이번 달 · 최근 12달 · 올해 누적 · 달). 최근 7·30·90일 · 직접은 날로 세어 '집계 중인 달'이 없다
const byMonth = (key: BoardPeriodKey) => key === 'q12m' || key === 'ytd' || key === 'this' || key === 'last' || monthOfKey(key) !== null

/**
 * 고른 기간 → BoardPeriod. savedAt = 저장본으로 그릴 때 그 저장 시각(없으면 이 창에서 불러온 자료로 본다).
 * partial = 달로 세는 기간이 이번 달(집계 중인 달)에 닿음. 끝이 지난달 말일까지인 저장본 최근 12달 · 올해 누적은 집계 중이 아니다
 */
export function boardPeriod(pick: PeriodPick, a: { today: string; savedAt: string | null }): BoardPeriod {
  const parts = partsOf(pick, a.today, a.savedAt !== null)
  const thisMonth = monthRange(monthOf(a.today))
  return {
    key: pick.key,
    ...parts,
    partial: byMonth(pick.key) && compareYmd(parts.range.to, thisMonth.from) >= 0,
    savedAt: a.savedAt,
    today: a.today,
  }
}

/**
 * 고른 기간 → 지금 통계 화면의 불러오기 · 저장 숫자 읽기 기간(StatsChoice, spec stats-board TASK-21). 이 창 기간 줄(boardPeriod, 저장본 아님)과 같은 날을 가리킨다:
 * 빠른 넷 = 지금 빠른 단추, 이번 달 · 지난달 · 저장본 달 = 그 달 일별, 올해 누적 = 1월 1일 ~ 어제 월별(저장본 ytd와 같은 직접 날짜 모양), 직접 = 그 날짜 일별
 */
export function statsChoiceOf(pick: PeriodPick, today: string): StatsChoice {
  const quick = QUICK.find((one) => one.key === pick.key)
  if (quick !== undefined) return quick.period
  if (pick.key === 'custom') return { kind: 'custom', unit: 'day', from: pick.from, to: pick.to }
  if (pick.key === 'ytd') {
    const yesterday = addDays(today, -1)
    const from = `${today.slice(0, 4)}-01-01`
    return { kind: 'custom', unit: 'month', from, to: later(from, yesterday) }
  }
  const thisMonth = monthOf(today)
  const month = pick.key === 'this' ? thisMonth : pick.key === 'last' ? addMonths(thisMonth, -1) : (monthOfKey(pick.key) ?? addMonths(thisMonth, -1))
  return { kind: 'month', unit: 'day', month }
}

/**
 * 저장본으로 그릴 때(period.savedAt) 매출을 셀 기간과 마지막 날(spec saved-first AC-12701.5). 기간 글 · 내원 수와 같은 날까지만 센다:
 * 올해 누적은 지난달 말일까지인 직접 날짜(비교 기간도 같은 길이), 최근 12달은 끝난 날만 지난달 말일(달 범위는 그대로 — 온전한 달만 견준다), 그 밖은 어제까지
 */
export function savedSales(pick: PeriodPick, period: BoardPeriod): { range: StatsRange; lastDay: string } {
  const { today } = period
  const { from, to } = period.range
  if (pick.key === 'ytd') return { range: rangeOf(today, { kind: 'custom', unit: 'month', from, to }, false), lastDay: to }
  return { range: rangeOf(today, statsChoiceOf(pick, today), false), lastDay: pick.key === 'q12m' ? to : addDays(today, -1) }
}

/**
 * 날 줄 문맥 · 고른 기간 보고 문장이 세는 날들(stats-restore AC-17702.2 · AC-17703.2): 읽은 날 줄 기간(range)을 카드 기간(period)에 맞춘다.
 * 저장본으로 그리는 최근 12달 · 올해 누적은 지난달 말일까지라(partsOf) 이번 달 날 줄을 세지 않게 줄인다 — 최근 12달은 보는 쪽 · 비교 쪽 끝을
 * 카드 기간 끝으로(달끼리 짝은 그대로), 올해 누적은 줄인 날들의 고른 기간(savedSales와 같다)이다. 그 밖(저장본 아님 · 다른 기간 · 이미 같음)은 그대로다
 */
export function savedDaysRange(range: StatsRange, period: BoardPeriod): StatsRange {
  const { from, to } = period.range
  if (period.savedAt === null || compareYmd(to, range.current.to) >= 0) return range
  if (period.key === 'ytd') return rangeOf(period.today, { kind: 'custom', unit: 'month', from, to }, false)
  if (period.key !== 'q12m' || period.prev === null) return range
  const prevTo = period.prev.to
  const label = `${monthName(range.current.from)} – ${monthName(to)}`
  return {
    ...range,
    current: { ...range.current, to, label },
    previous: { ...range.previous, to: prevTo, label: `${monthName(range.previous.from)} – ${monthName(prevTo)}` },
    label,
  }
}

/** 고른 기간 → 읽을 저장본 열쇠(AC-10007.4): 올해 누적은 ytd(1월이면 custom), 그 밖은 불러오기 기간의 열쇠(keyOfChoice) */
export function wantOf(pick: PeriodPick, today: string): SnapshotWant {
  return keyOfChoice(pick.key === 'ytd' ? 'ytd' : statsChoiceOf(pick, today), today)
}

/** 기간 글: 'M/D–M/D', 하루면 'M/D (요일)'(말 규칙) */
export function rangeText(range: DateRange): string {
  if (range.from === range.to) return `${shortDay(range.from)} (${WEEKDAY[weekdayOf(range.from)]})`
  return `${shortDay(range.from)}–${shortDay(range.to)}`
}

// 끝 글자 받침 번호(0 = 없음, 8 = ㄹ). 숫자는 읽는 소리(영 일 이 삼 사 오 육 칠 팔 구), 영어는 L·M·N·R만 받침으로 본다(시안 jo)
const DIGIT_FINAL = [21, 8, 0, 16, 0, 0, 1, 8, 8, 0]
function finalOf(word: string): number {
  const last = word.trim().replace(/\)+$/, '').slice(-1) // 닫는 괄호는 떼고 본다: '12/11 (금)'은 '금'
  const code = last.charCodeAt(0)
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28
  if (/[0-9]/.test(last)) return DIGIT_FINAL[Number(last)]!
  return /[LMNRlmnr]/.test(last) ? 8 : 0
}

/** 조사: '과'(과/와) · '은'(은/는) · '이'(이/가) · '으로'(으로/로 — ㄹ 받침은 '로') */
export function josa(word: string, kind: '과' | '으로' | '은' | '이'): string {
  const final = finalOf(word)
  if (kind === '과') return final === 0 ? '와' : '과'
  if (kind === '은') return final === 0 ? '는' : '은'
  if (kind === '이') return final === 0 ? '가' : '이'
  return final === 0 || final === 8 ? '로' : '으로'
}

/**
 * 탭 줄 오른쪽 기간 글(AC-10003.2): `{이름} · {범위} · {비교 이름}과/와 비교`.
 * 하루 · 한 주 · 한 달은 이름이 곧 날짜라 범위를 뺀다(spec stats-compare AC-12603.5)
 */
export function periodText(period: BoardPeriod): string {
  const head = period.span === undefined ? `${period.name} · ${rangeText(period.range)}` : period.name
  return period.prev === null ? head : `${head} · ${period.prevName}${josa(period.prevName, '과')} 비교`
}

/**
 * 기간 줄 비교 글(AC-10003.1): `{비교 이름}({비교 범위})과/와 비교`. 비교가 없으면 빈 글. 작년 같은 때를 골랐으면 해도 적는다(stats-compare AC-12603.2).
 * 한 해(stats-restore AC-17704.3)는 끝나지 않은 해면 `{앞 해} 같은 때({범위})와 비교`, 다 찬 해는 보통 모양 `2024년(1/1–12/31)과 비교`
 */
export function compareText(period: BoardPeriod): string {
  if (period.prev === null) return ''
  if (period.span === 'year' && !period.range.to.endsWith('-12-31')) return `${period.prevName} 같은 때(${rangeText(period.prev)})와 비교`
  const year = period.vs === 'year' ? `${period.prev.from.slice(0, 4)}년 ` : ''
  return `${period.prevName}(${year}${rangeText(period.prev)})${josa(period.prevName, '과')} 비교`
}

const STAMP = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Seoul',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** 저장 시각(ISO) → 한국 시간 'M/D HH:MM'(AC-10003.3) */
export function savedStamp(at: string): string {
  const parts = Object.fromEntries(STAMP.formatToParts(new Date(at)).map((part) => [part.type, part.value]))
  return `${Number(parts.month)}/${Number(parts.day)} ${parts.hour}:${parts.minute}`
}
