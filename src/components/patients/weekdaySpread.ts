import { eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { PlanCounts } from '@/types/patients'
import { avgText, WEEKDAY_NAMES } from './planAverage'
import { countOf } from './planCount'

// 다음 날짜 요일(spec fu-weekday REQ-15902)의 셈. 순수 모듈이고 날마다의 수(PlanCounts.months의 next)만 쓴다.
// 진료 본 요일 w · 잡힌 요일 t는 0 = 월 … 6 = 일

export const GAP_HEADS = ['6일 안', '1주 뒤', '8~13일', '2주 뒤', '15~28일', '4주 넘게'] as const
const SHORT = ['월', '화', '수', '목', '금', '토', '일'] as const

/** 기간의 요일마다 합. open은 진료 본 분이 있던 그 요일 날 수 */
export type Spread = { open: number[]; seen: number[]; got: number[]; cross: number[][]; gap: number[][] }

const zeros = (n: number) => Array.from({ length: n }, () => 0)

/** 그 달들의 합. 한 달이라도 안 읽었거나 늦게 오셨는지까지 세지 않았으면 null */
export function spreadOf(months: PlanCounts['months'], list: readonly string[]): Spread | null {
  if (!list.length) return null
  const spread: Spread = { open: zeros(7), seen: zeros(7), got: zeros(7), cross: zeros(7).map(() => zeros(7)), gap: zeros(7).map(() => zeros(6)) }
  for (const day of eachDay({ from: monthRange(list[0]!).from, to: monthRange(list.at(-1)!).to })) {
    const count = countOf(months, day)
    if (count === null || count.late === undefined) return null
    const next = count.next
    if (!next || next.seen === 0) continue
    const w = weekdayOf(day) - 1
    spread.open[w]!++
    spread.seen[w]! += next.seen
    spread.got[w]! += next.got
    next.to.forEach((n, t) => (spread.cross[w]![t]! += n))
    next.gap.forEach((n, g) => (spread.gap[w]![g]! += n))
  }
  return spread
}

/** 정수 %. 나눌 수가 0이면 – */
export const pctText = (part: number, whole: number): string => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '–')
const perDay = (sum: number, days: number): string => (days > 0 ? avgText(sum / days) : '–')

export type SpreadTables = {
  /** 잡힌 요일 칸(월 ~ 토, 일요일은 수가 있을 때만) */
  cols: number[]
  first: { heads: string[]; rows: string[][] }
  second: { heads: string[]; rows: string[][] }
  /** 월요일로 잡힌 분의 풀이(시안). 월요일로 잡힌 분이나 월요일 진료일이 없으면 null */
  say: string | null
  third: { heads: string[]; rows: string[][] }
}

export function spreadTables(spread: Spread): SpreadTables {
  const { open, seen, got, cross, gap } = spread
  const landed = zeros(7).map((_, t) => cross.reduce((sum, row) => sum + row[t]!, 0))
  const cols = [0, 1, 2, 3, 4, 5, ...(open[6]! > 0 || landed[6]! > 0 ? [6] : [])]
  const seenDays = cols.filter((w) => open[w]! > 0)

  const first = {
    heads: ['진료 본 요일', '진료 본 분', '다음 날짜 받은 분', ...cols.map((t) => SHORT[t]!)],
    rows: seenDays.map((w) => [WEEKDAY_NAMES[w]!, perDay(seen[w]!, open[w]!), `${perDay(got[w]!, open[w]!)} · ${pctText(got[w]!, seen[w]!)}`, ...cols.map((t) => pctText(cross[w]![t]!, got[w]!))]),
  }
  const second = {
    heads: ['잡힌 요일', '하루 평균 잡힌 분', ...cols.map((w) => `${SHORT[w]}에 본 분`)],
    rows: cols.filter((t) => landed[t]! > 0).map((t) => [WEEKDAY_NAMES[t]!, perDay(landed[t]!, open[t]!), ...cols.map((w) => pctText(cross[w]![t]!, landed[t]!))]),
  }
  const third = {
    heads: ['진료 본 요일', ...GAP_HEADS],
    rows: seenDays.map((w) => [WEEKDAY_NAMES[w]!, ...gap[w]!.map((n) => pctText(n, got[w]!))]),
  }

  // 풀이: 사용자가 나누고 싶은 월요일(spec fu-weekday '결정과 트레이드오프'). '그다음'은 비율 큰 차례, 같으면 앞 요일
  const busy = 0
  let say: string | null = null
  if (landed[busy]! > 0 && open[busy]! > 0) {
    const from = cols.filter((w) => cross[w]![busy]! > 0).sort((a, b) => cross[b]![busy]! - cross[a]![busy]! || a - b)
    const name = (w: number) => `${w === busy ? '지난 ' : ''}${WEEKDAY_NAMES[w]}`
    const share = (w: number) => pctText(cross[w]![busy]!, landed[busy]!)
    const rest = from.slice(1, 3).map((w) => `${WEEKDAY_NAMES[w]} ${share(w)}`)
    say = `${WEEKDAY_NAMES[busy]}로 잡힌 분(하루 ${perDay(landed[busy]!, open[busy]!)})의 ${share(from[0]!)}는 ${name(from[0]!)}에 진료 본 분이에요.${rest.length ? ` 그다음은 ${rest.join(', ')}예요.` : ''}`
  }
  return { cols, first, second, say, third }
}
