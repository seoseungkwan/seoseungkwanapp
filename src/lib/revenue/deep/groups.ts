import type { DateRange } from '@/types/dates'
import { cutsOf, stepOf } from './calendar'
import type { DeepDay } from './days'
import { addUp, type DeepSum } from './sum'

// 붐비는 날과 한산한 날 · 월초와 월말(spec stats-deep REQ-20907). 진료한 날만 나눈다

const within = (days: readonly DeepDay[], { from, to }: DateRange) => days.filter(({ day, work }) => work && day >= from && day <= to)

export type CrowdGroup = { name: string; min: number; max: number; sum: DeepSum }
/** 하루 치료량(daily/spread.ts)도 같은 이름 · 같은 나눔을 쓴다 */
export const CROWD = ['한산한 날', '보통보다 적은 날', '보통보다 많은 날', '붐비는 날'] as const

/** 내원 수로 네 묶음. 같은 내원 수는 같은 묶음이라 묶음 크기가 조금씩 다르고, 빈 묶음은 없다 */
export function crowdOf(days: readonly DeepDay[], range: DateRange): CrowdGroup[] {
  const list = within(days, range).flatMap((day) => (day.visits === null ? [] : [{ day, visits: day.visits }]))
  const cuts = cutsOf(
    list.map(({ visits }) => visits),
    CROWD.length,
  )
  return CROWD.flatMap((name, i) => {
    const mine = list.filter(({ visits }) => stepOf(visits, cuts) === i)
    if (mine.length === 0) return []
    const visits = mine.map((row) => row.visits)
    return [{ name, min: Math.min(...visits), max: Math.max(...visits), sum: addUp(mine.map(({ day }) => day)) }]
  })
}

export type ThirdGroup = { name: string; text: string; sum: DeepSum }
const THIRDS = [
  { name: '월초', text: '1~10일', from: 1, to: 10 },
  { name: '중순', text: '11~20일', from: 11, to: 20 },
  { name: '월말', text: '21일부터', from: 21, to: 31 },
] as const

export function thirdsOf(days: readonly DeepDay[], range: DateRange): ThirdGroup[] {
  const list = within(days, range).map((day) => ({ day, at: Number(day.day.slice(8)) }))
  return THIRDS.map(({ name, text, from, to }) => ({ name, text, sum: addUp(list.filter(({ at }) => at >= from && at <= to).map(({ day }) => day)) }))
}
