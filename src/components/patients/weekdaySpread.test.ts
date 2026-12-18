import { describe, expect, it } from 'vitest'
import { eachDay, monthRange, weekdayOf } from '@/lib/analytics/dates'
import type { DayExpect, PlanCounts } from '@/types/patients'
import { spreadOf, spreadTables } from './weekdaySpread'

// 다음 날짜 요일 표 셈(specs/fu-weekday REQ-15902). 수는 모두 지어낸 값이다.
// 9 ~ 11월 월 ~ 토(요일마다 13일)에 날마다 10분 진료, 5분이 받음: 같은 요일 3 · 다음 진료 요일 2(토 → 월), 6일 안 2 · 1주 뒤 3. 10월 5일(월)은 쉬는 날

const LIST = ['2026-09', '2026-10', '2026-11']
const OFF = '2026-10-05'
const dayOf = (day: string): DayExpect => {
  const w = weekdayOf(day) - 1
  const to = [0, 0, 0, 0, 0, 0, 0]
  to[w] = 3
  to[(w + 1) % 6] = 2
  return { day, visit: 0, inject: 0, therapy: 0, due: 0, came: 0, missed: 0, late: 0, next: { seen: 10, got: 5, to, gap: [2, 3, 0, 0, 0, 0] } }
}
const monthOfDays = (month: string, over: (day: string) => DayExpect | null = dayOf) =>
  eachDay(monthRange(month))
    .filter((day) => weekdayOf(day) !== 7 && day !== OFF)
    .map(over)
    .filter((one): one is DayExpect => one !== null)
const MONTHS: PlanCounts['months'] = new Map(LIST.map((month) => [month, monthOfDays(month)]))

describe('AC-15902 다음 날짜 요일 표', () => {
  it('AC-15902.1 진료 본 요일마다 하루 평균 진료 본 분 · 받은 분(%) · 다음 날짜 요일 나눔', () => {
    const tables = spreadTables(spreadOf(MONTHS, LIST)!)
    expect(tables.first.heads).toEqual(['진료 본 요일', '진료 본 분', '다음 날짜 받은 분', '월', '화', '수', '목', '금', '토'])
    expect(tables.first.rows.map((row) => row[0])).toEqual(['월요일', '화요일', '수요일', '목요일', '금요일', '토요일'])
    expect(tables.first.rows[0]).toEqual(['월요일', '10명', '5명 · 50%', '60%', '40%', '0%', '0%', '0%', '0%'])
    expect(tables.first.rows[5]).toEqual(['토요일', '10명', '5명 · 50%', '40%', '0%', '0%', '0%', '0%', '60%'])
  })

  it('AC-15902.2 잡힌 요일마다 하루 평균 잡힌 분 · 언제 본 분인지, 가장 많은 요일의 풀이 한 줄', () => {
    const tables = spreadTables(spreadOf(MONTHS, LIST)!)
    expect(tables.second.heads).toEqual(['잡힌 요일', '하루 평균 잡힌 분', '월에 본 분', '화에 본 분', '수에 본 분', '목에 본 분', '금에 본 분', '토에 본 분'])
    // 월요일로 잡힌 분: 월 3 × 12일 + 토 2 × 13일 = 62, 월요일 진료일 12일
    expect(tables.second.rows[0]).toEqual(['월요일', '5.2명', '58%', '0%', '0%', '0%', '0%', '42%'])
    expect(tables.second.rows[1]).toEqual(['화요일', '4.8명', '38%', '62%', '0%', '0%', '0%', '0%'])
    expect(tables.say).toBe('월요일로 잡힌 분(하루 5.2명)의 58%는 지난 월요일에 진료 본 분이에요. 그다음은 토요일 42%예요.')
  })

  it('AC-15902.3 진료 본 요일마다 며칠 뒤 나눔', () => {
    const tables = spreadTables(spreadOf(MONTHS, LIST)!)
    expect(tables.third.heads).toEqual(['진료 본 요일', '6일 안', '1주 뒤', '8~13일', '2주 뒤', '15~28일', '4주 넘게'])
    expect(tables.third.rows[0]).toEqual(['월요일', '40%', '60%', '0%', '0%', '0%', '0%'])
  })

  it('AC-15902.1 일요일로 잡힌 분이 있으면 일요일 칸이 생기고, 받은 분이 없으면 –다', () => {
    const months: PlanCounts['months'] = new Map(
      LIST.map((month) => [
        month,
        monthOfDays(month, (day) =>
          day === '2026-09-05' ? { ...dayOf(day), next: { seen: 4, got: 1, to: [0, 0, 0, 0, 0, 0, 1], gap: [1, 0, 0, 0, 0, 0] } } : day === '2026-09-07' ? { ...dayOf(day), next: { seen: 2, got: 0, to: [0, 0, 0, 0, 0, 0, 0], gap: [0, 0, 0, 0, 0, 0] } } : dayOf(day),
        ),
      ]),
    )
    const tables = spreadTables(spreadOf(months, LIST)!)
    expect(tables.first.heads.at(-1)).toBe('일')
    expect(tables.second.rows.at(-1)!.slice(0, 2)).toEqual(['일요일', '–'])
    const only = spreadTables({ open: [1, 0, 0, 0, 0, 0, 0], seen: [3, 0, 0, 0, 0, 0, 0], got: [0, 0, 0, 0, 0, 0, 0], cross: Array.from({ length: 7 }, () => [0, 0, 0, 0, 0, 0, 0]), gap: Array.from({ length: 7 }, () => [0, 0, 0, 0, 0, 0]) })
    expect(only.first.rows).toEqual([['월요일', '3명', '0명 · 0%', '–', '–', '–', '–', '–', '–']])
    expect(only.say).toBeNull()
  })

  it('AC-15902.4 한 달이라도 없거나 늦게 오셨는지까지 세지 않았으면 null', () => {
    expect(spreadOf(new Map([...MONTHS].slice(1)), LIST)).toBeNull()
    const raw = new Map(MONTHS)
    raw.set('2026-11', monthOfDays('2026-11').map(({ late: _late, ...rest }) => rest))
    expect(spreadOf(raw, LIST)).toBeNull()
  })
})
