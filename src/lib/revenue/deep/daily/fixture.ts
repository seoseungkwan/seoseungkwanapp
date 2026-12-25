import { weekdayOf } from '@/lib/analytics/dates'
import type { RevenueDayCodeRow, RevenueDayCounts, RevenueDayRow } from '@/types/revenue'
import { madeDayCodes } from '../rx/fixture'

// 하루 치료량 시험 · 화면 사진 자료(specs/stats-deep-daily). 모두 지어낸 처방 · 숫자다:
// 도수 30분은 자리가 정해져 있어 평일 9건 · 토요일 4건까지, 충격파는 수요일에 쉰다. 나머지는 내원 수를 따른다

const FULL = { weekday: 9, saturday: 4 }
const PRICE = 70_000

export const madeDaily = (rows: readonly RevenueDayRow[]): RevenueDayCodeRow[] =>
  madeDayCodes(rows).flatMap((row): RevenueDayCodeRow[] => {
    const [day, code, count] = row
    const done = Math.min(count, weekdayOf(day) === 6 ? FULL.saturday : FULL.weekday)
    if (code === 'ESWT1' && weekdayOf(day) === 3) return []
    return code === 'MT030' ? [[day, code, done, done * PRICE]] : [row]
  })

/** sales_day_counts가 하는 묶기: 날마다 저장된 코드 글자 그대로 */
export function madeCounts(codes: readonly RevenueDayCodeRow[]): RevenueDayCounts[] {
  const days = new Map<string, Record<string, number>>()
  for (const [day, code, count] of codes) days.set(day, { ...days.get(day), [code]: count })
  return [...days].map(([day, counts]) => ({ day, counts })).sort((a, b) => (a.day < b.day ? -1 : 1))
}
