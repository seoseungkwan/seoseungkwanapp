import { addMonths } from '@/lib/analytics/dates'
import type { YearBody, YearTotals } from '@/types/freshYear'
import { passed, STEPS } from './span'

// 신환 1년 시험이 함께 쓰는 지어낸 몸(저장 몸 검사를 지난다). 앱은 쓰지 않는다

const TO = '2026-11'
/** 앞 열두 달은 달마다 신환 10명, 뒤 열두 달은 8명 */
export function madeYearTotals(): YearTotals {
  const months = Array.from({ length: 24 }, (_, i) => {
    const month = addMonths('2024-12', i)
    const n = i < 12 ? 10 : 8
    const steps = (values: readonly number[]) => STEPS.map((step, k) => (passed(month, step, TO) ? values[k]! * n : null))
    return { month, n, sums: steps(i < 12 ? [50_000, 100_003, 150_000, 180_000, 200_007] : [60_000, 110_000, 165_000, 170_000, 0]), days: steps([1, 3, 5, 6, 8]), once: passed(month, 365, TO) ? 3 : null }
  })
  return {
    from: '2024-12',
    to: TO,
    months,
    bands: [12, 24, 60, 12, 6, 6],
    first: [
      { id: 'inj', n: 60, sum: 60 * 150_001, days: 60 * 6 + 5, once: 20 },
      { id: 'pt', n: 24, sum: 24 * 900_000, days: 24 * 20, once: 1 },
      { id: null, n: 40, sum: 40 * 30_000, days: 60, once: 30 },
    ],
    shares: Array.from({ length: 12 }, (_, i) => ({ month: addMonths('2025-12', i), people: [8, 20, 70] as [number, number, number], sums: (i === 11 ? [0, 0, 0] : [1_000_000, 3_000_000, 6_000_000]) as [number, number, number] })),
    top: { people: 500, sum: 110_000_000, tops: [{ percent: 1, people: 5, sum: 11_000_000 }, { percent: 5, people: 25, sum: 33_000_000 }, { percent: 10, people: 50, sum: 55_000_000 }, { percent: 20, people: 100, sum: 77_000_000 }, { percent: 50, people: 250, sum: 104_500_000 }] },
  }
}

/** 저장된 몸 */
export const madeYear = (patch: Partial<YearBody> = {}): YearBody => ({ v: 1, ...madeYearTotals(), names: { pt: '도수치료', inj: '주사' }, ...patch })
