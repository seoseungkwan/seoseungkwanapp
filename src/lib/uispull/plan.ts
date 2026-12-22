import { addDays, addMonths, compareYmd, eachDay, monthOf, weekdayOf } from '@/lib/analytics/dates'
import { uisUnitOf } from '@/lib/payload/uisarang'
import type { DateRange } from '@/types/dates'
import type { Ymd } from '@/types/uisMerge'
import type { UisIndexBlob, UisPullStep } from '@/types/uisPull'

// 의사랑 자료 불러오기 계획(specs/uis-helper REQ-18108). 순수 셈 — 날짜와 개수만 있다. 불러오기 Worker와 화면(기간 고르는 창)이 같이 쓴다

/** 예약을 앞으로 며칠까지 받나 · 줄 수가 안 맞을 때 하루씩 받는 날 수(AC-18108.7) */
export const RSV_AHEAD_DAYS = 60
export const RSV_DAILY_DAYS = 7

/** 달 한 조각. span = want의 처음 ~ 끝(위쪽 표 · 처방을 이 기간으로 받는다), want = 새로 받을 날(쉬는 날도 듦 — 받아 봐야 안다) */
export type PullChunk = { month: string; span: DateRange; want: Ymd[] }
type PullPick = { span: DateRange; index: UisIndexBlob | null; again: boolean; today: Ymd }

const earlier = (a: Ymd, b: Ymd) => (compareYmd(a, b) <= 0 ? a : b)
const later = (a: Ymd, b: Ymd) => (compareYmd(a, b) >= 0 ? a : b)
const spanOfDays = (days: readonly Ymd[]): DateRange => ({ from: days[0], to: days[days.length - 1] })

/** 날들 → 이어진 덩어리(차례 · 겹침 상관없음) */
export function rangesOf(days: Iterable<Ymd>): DateRange[] {
  const ranges: DateRange[] = []
  for (const day of [...new Set(days)].sort(compareYmd)) {
    const last = ranges.at(-1)
    if (last !== undefined && addDays(last.to, 1) === day) last.to = day
    else ranges.push({ from: day, to: day })
  }
  return ranges
}

/** 날들 → 달마다(앞 달부터) */
function byMonth(days: readonly Ymd[]): Map<string, Ymd[]> {
  const months = new Map<string, Ymd[]>()
  for (const day of days) {
    const list = months.get(monthOf(day))
    if (list === undefined) months.set(monthOf(day), [day])
    else list.push(day)
  }
  return months
}

/** 고른 기간에서 오늘 뒤를 뺀 날들 */
const pickedDays = ({ from, to }: DateRange, today: Ymd): Ymd[] => (compareYmd(from, to) > 0 ? [] : eachDay({ from, to: earlier(to, today) }))

/** 받을 날인가: 다시 받기 · 오늘은 늘, 그 밖은 다 받은 날이 아니면(AC-18108.1) */
const wanted = (day: Ymd, { again, today }: Pick<PullPick, 'again' | 'today'>, done: ReadonlySet<Ymd>) => again || day === today || !done.has(day)

/** 기간 + 가진 날 + 오늘 → 달 조각들(앞 달부터, 받을 날이 없는 달은 뺌) */
export function planPull(pick: PullPick): PullChunk[] {
  return [...byMonth(pickedDays(pick.span, pick.today))].flatMap(([month, days]) => {
    const done = new Set(pick.index?.months[month]?.done)
    const want = days.filter((day) => wanted(day, pick, done))
    return want.length === 0 ? [] : [{ month, span: spanOfDays(want), want }]
  })
}

export const wantDays = (chunks: readonly PullChunk[]): Ymd[] => chunks.flatMap((chunk) => chunk.want)

const isSunday = (day: Ymd) => weekdayOf(day) === 7

/**
 * 기간 고르는 창의 '진료한 날 · 이미 불러온 날 · 새로 받을 날'. 이미 받은 날은 진료한 날만 세고, 아직 모르는 날은 일요일을 빼고 센다(어림).
 * 셀 날이 모르는 일요일뿐이면 그 날을 센다: 일요일에 진료하는 병원이 그 하루를 받을 수 있어야 한다
 */
export function countPullDays(pick: PullPick): { all: number; old: number; fresh: number } {
  const count = { all: 0, old: 0, fresh: 0 }
  let sundays = 0
  for (const day of pickedDays(pick.span, pick.today)) {
    const month = pick.index?.months[monthOf(day)]
    const known = month?.done.includes(day) ?? false
    if (!known && isSunday(day)) sundays += 1
    if (known ? !month?.worked.includes(day) : isSunday(day)) continue
    count.all += 1
    if (wanted(day, pick, new Set(known ? [day] : []))) count.fresh += 1
    else count.old += 1
  }
  return count.all === 0 ? { all: sundays, old: 0, fresh: sundays } : count
}

/**
 * 처방 위쪽 표를 그대로 처방량으로 쓰는 기간인가(통계의 처방량은 온 달 · 온 주 · 하루만 겹치지 않게 이어 붙인다). 아니면 진료한 날마다 하루씩 더 받는다.
 * 이번 달과 지난달은 하루만 쓴다: 빠른 기간(최근 7일 · 30일)이 온 달 표에 걸리지 않게(AC-18108.9)
 */
export function isRxUnit(span: DateRange, today: Ymd): boolean {
  const unit = uisUnitOf(span.from, span.to)
  return unit === 'day' || (unit !== null && monthOf(span.from) < addMonths(monthOf(today), -1))
}

/** 단계마다 받을 엑셀 어림 수. codes = 읽을 처방 코드 수, rsv = 예약 조각 수 */
export function pullEstimate({ chunks, codes, rsv, today }: { chunks: readonly PullChunk[]; codes: number; rsv: number; today: Ymd }): Record<Exclude<UisPullStep, 'book' | 'publish'>, number> {
  const sum = { visits: 0, income: 0, rx: 0, rsv: rsv * 2 }
  for (const { span, want } of chunks) {
    const worked = want.filter((day) => !isSunday(day)).length
    sum.visits += 1 + worked
    sum.income += 2 * worked
    sum.rx += 1 + codes + (isRxUnit(span, today) ? 0 : worked)
  }
  return sum
}

/**
 * 예약을 받을 조각(AC-18108.7): 고른 기간(오늘까지)에서 이미 받은 지난 날(has)을 뺀 날 + 오늘 ~ 60일 뒤. 달을 넘지 않게 나눈다(겹치는 날은 한 번).
 * 오늘은 늘 받는다. 다시 받기면 이미 받은 날도 받는다
 */
export function rsvPieces({ span, today, again, has }: { span: DateRange; today: Ymd; again: boolean; has: (day: Ymd) => boolean }): DateRange[] {
  const past = pickedDays(span, today).filter((day) => again || !has(day))
  const ahead = eachDay({ from: today, to: addDays(today, RSV_AHEAD_DAYS) })
  return rangesOf([...past, ...ahead]).flatMap((range) => [...byMonth(eachDay(range)).values()].map(spanOfDays))
}

/** 날들의 처음 ~ 끝(없으면 null) */
export function boundsOf(days: Iterable<Ymd>): DateRange | null {
  let bounds: DateRange | null = null
  for (const day of days) bounds = bounds === null ? { from: day, to: day } : { from: earlier(bounds.from, day), to: later(bounds.to, day) }
  return bounds
}
