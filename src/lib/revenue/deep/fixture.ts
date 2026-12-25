import { addDays, eachDay, weekdayOf } from '@/lib/analytics/dates'
import type { RevenueDayRow } from '@/types/revenue'

// 깊이 보기 시험 · 화면 사진 자료(specs/stats-deep). 모두 지어낸 숫자다: 일요일은 쉬는 날(0원 줄), 토요일은 반나절, dipFrom부터 내원이 줄어든다

/** 같은 씨앗이면 늘 같은 수(0 이상 1 미만) */
function dice(seed: number): () => number {
  let state = seed
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648
    return state / 2147483648
  }
}

export const closedRow = (date: string): RevenueDayRow => ({
  date, visits: 0, newPatients: 0, returnVisits: 0, total: 0, insurer: 0, noncovered: 0, copay: 0, otherTotal: 0,
  cash: 0, card: 0, transfer: 0, receivableIn: 0, unconfirmed: false, splitUnconfirmed: false, roughTotal: null,
})

/** 하루 줄: 금액은 칸끼리 맞는다(total = insurer + copay + noncovered + otherTotal) */
export function madeRow(date: string, visits: number, fresh: number, money: { insurer: number; copay: number; noncovered: number; other: number; transfer?: number; cash?: number; receivable?: number }): RevenueDayRow {
  const { insurer, copay, noncovered, other, transfer = 0, cash = 0, receivable = 0 } = money
  return {
    ...closedRow(date), visits, newPatients: fresh, returnVisits: visits - fresh, total: insurer + copay + noncovered + other, insurer, copay, noncovered, otherTotal: other,
    cash, card: Math.max(0, copay + noncovered - cash - transfer), transfer, receivableIn: receivable,
  }
}

export function madeYears({ from = '2024-12-01', to = '2026-12-24', dipFrom = '2026-08-03', dip = 0.8, seed = 7 }: { from?: string; to?: string; dipFrom?: string; dip?: number; seed?: number } = {}): RevenueDayRow[] {
  const roll = dice(seed)
  return eachDay({ from, to }).map((date) => {
    const weekday = weekdayOf(date)
    const a = roll()
    const b = roll()
    const c = roll()
    if (weekday === 7 || date.endsWith('-01-01') || date === '2026-09-25') return closedRow(date)
    const base = weekday === 6 ? 45 : weekday === 1 ? 96 : 82
    const visits = Math.round((base + a * 12) * (date >= dipFrom ? dip : 1))
    const fresh = Math.min(visits, 3 + Math.floor(b * 8))
    const row = madeRow(date, visits, fresh, {
      insurer: visits * (91_000 + Math.floor(c * 9_000)) + 7, copay: visits * 27_300 + Math.floor(a * 900), noncovered: Math.floor(visits * (14_000 + b * 6_000)),
      other: b > 0.7 ? 1_300 : 0, transfer: c > 0.9 ? 50_000 : 0, cash: 90_000 + Math.floor(b * 50_000), receivable: a > 0.9 ? 12_000 : 0,
    })
    // 가끔 나눔을 못 한 날 · 금액을 못 맞춘 날(참고 금액만 있음)
    if (c < 0.01) return { ...row, insurer: null, copay: null, noncovered: null, otherTotal: null, splitUnconfirmed: true }
    if (c > 0.995) return { ...row, total: null, insurer: null, copay: null, noncovered: null, otherTotal: null, cash: null, card: null, transfer: null, receivableIn: null, unconfirmed: true, roughTotal: row.total }
    return row
  })
}

export const nextDay = (day: string) => addDays(day, 1)
