import { addDays, eachDay } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import { REVENUE_MAX_DAYS, type RevenueDayRow } from '@/types/revenue'

// 비트와 맞춰 보기(spec stats-deep REQ-20908): 저장된 날 줄과 방금 비트에서 읽은 날 줄을 하루 · 칸마다 견준다. 1원 · 1건이라도 다르면 다른 날이다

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
  /** 비트에서 읽어 견준 날 수 */
  days: number
  diffs: CheckDay[]
  /** 비트 답에 줄이 없던 날(같다고 말하지 않는다) */
  unread: string[]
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

export function diffDays(saved: readonly RevenueDayRow[], bit: readonly RevenueDayRow[], range: DateRange): CheckAnswer {
  const mine = new Map(saved.map((row) => [row.date, row]))
  const real = new Map(bit.map((row) => [row.date, row]))
  const answer: CheckAnswer = { days: 0, diffs: [], unread: [] }
  for (const day of eachDay(range)) {
    const was = mine.get(day)
    const now = real.get(day)
    if (now === undefined) {
      answer.unread.push(day)
      continue
    }
    answer.days++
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
