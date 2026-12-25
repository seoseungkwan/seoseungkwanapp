import { addDays, eachDay } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { REVENUE_MAX_DAYS, type RevenueDayRow } from '@/types/revenue'
import { dayRevenue } from '../summary'

// 비트와 맞춰 보기(spec stats-deep REQ-20908): 저장된 날 줄과 방금 비트에서 읽은 날 줄을 하루 · 칸마다 견준다. 1원 · 1건이라도 다르면 다른 날이다.
// 비트가 스스로 숫자를 정하지 못한 날(빈 값)은 같다고도 다르다고도 하지 않는다: 저장된 숫자를 빈 값으로 덮지 않으려고 따로 센다

const NAMES = {
  visits: '내원',
  newPatients: '신환',
  returnVisits: '재진',
  total: '매출',
  insurer: '공단부담',
  copay: '본인부담',
  noncovered: '비급여',
  otherTotal: '기타',
  card: '카드',
  transfer: '계좌이체',
  cash: '현금',
  receivableIn: '미수금 받은 돈',
  roughTotal: '참고 금액',
} as const satisfies Partial<Record<keyof RevenueDayRow, string>>
const KEYS = Object.keys(NAMES) as (keyof typeof NAMES)[]

export type CheckChange = { name: string; from: number | null; to: number | null }
export type CheckDay = {
  day: string
  /** 저장된 줄이 없었음 */
  missing: boolean
  changes: CheckChange[]
}
export type CheckAnswer = {
  /** 비트에서 읽어 견준 날 수 · 그 가운데 저장된 줄이 있던 날 수 */
  days: number
  saved: number
  diffs: CheckDay[]
  /** 비트 답에 줄이 없던 날(같다고 말하지 않는다) */
  unread: string[]
  /** 비트가 숫자를 정하지 못해 견주지 않은 날 */
  unsure: string[]
}

/** 새 날부터 31일씩(도우미가 한 번에 읽는 한도) */
export function checkRanges({ from, to }: DateRange): DateRange[] {
  const ranges: DateRange[] = []
  for (let end = to; end >= from; end = addDays(end, -REVENUE_MAX_DAYS)) {
    const start = addDays(end, 1 - REVENUE_MAX_DAYS)
    ranges.push({ from: start < from ? from : start, to: end })
  }
  return ranges
}

/** 비트가 내원 · 신환 · 매출을 정하지 못했거나, 저장된 숫자가 비트에서는 비어 있음(참고 금액은 금액이 확인되면 비는 것이 맞다) */
function isUnsure(was: RevenueDayRow | undefined, now: RevenueDayRow): boolean {
  if (now.visits === null || now.newPatients === null || dayRevenue(now) === null) return true
  return was !== undefined && KEYS.some((key) => key !== 'roughTotal' && (was[key] ?? null) !== null && (now[key] ?? null) === null)
}

/** 고칠 자리: 첫 다른 날 ~ 마지막 다른 날(사이의 같은 날은 같은 값이라 함께 저장해도 그대로다). 비트가 모르는 날에서는 끊는다. 날짜 차례 */
export function runsOf({ diffs, unread, unsure }: Pick<CheckAnswer, 'diffs' | 'unread' | 'unsure'>): DateRange[] {
  const walls = [...unread, ...unsure]
  const runs: DateRange[] = []
  for (const { day } of diffs) {
    const last = runs.at(-1)
    if (last !== undefined && !walls.some((wall) => wall > last.to && wall < day)) last.to = day
    else runs.push({ from: day, to: day })
  }
  return runs
}

export function diffDays(saved: readonly RevenueDayRow[], bit: readonly RevenueDayRow[], range: DateRange): CheckAnswer {
  const mine = new Map(saved.map((row) => [row.date, row]))
  const real = new Map(bit.map((row) => [row.date, row]))
  const answer: CheckAnswer = { days: 0, saved: 0, diffs: [], unread: [], unsure: [] }
  for (const day of eachDay(range)) {
    const was = mine.get(day)
    const now = real.get(day)
    if (now === undefined) {
      answer.unread.push(day)
      continue
    }
    if (isUnsure(was, now)) {
      answer.unsure.push(day)
      continue
    }
    answer.days++
    if (was !== undefined) answer.saved++
    if (was === undefined) {
      answer.diffs.push({ day, missing: true, changes: [] })
      continue
    }
    const changes = KEYS.flatMap((key): CheckChange[] => {
      const from = was[key] ?? null
      const to = now[key] ?? null
      return from === to ? [] : [{ name: NAMES[key], from, to }]
    })
    if (changes.length > 0) answer.diffs.push({ day, missing: false, changes })
  }
  return answer
}
