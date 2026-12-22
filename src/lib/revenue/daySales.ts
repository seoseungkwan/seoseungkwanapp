import type { RevenueDayRow } from '@/types/revenue'
import { dayRevenue, splitDay, type SplitInput } from './summary'

// 하루 매출 합계 세 숫자(spec dash-money REQ-18702 · REQ-18703, design.md 2절). 대시보드 '오늘 매출' 카드가 쓴다. 순수 함수다.
// 셈은 통계 매출과 같다: 총액 = dayRevenue(총진료비, 확인 필요인 날은 참고 금액), 급여 · 비급여 = splitDay

/** 원 단위. pay = 급여(청구액 + 본인부담), non = 비급여. 나눔을 모르는 날은 둘 다 null */
export type DaySales = { total: number; pay: number | null; non: number | null }

/** 금액을 모르는 날은 null(0을 지어내지 않는다) */
export function daySalesOf(row: SplitInput & Pick<RevenueDayRow, 'roughTotal'>): DaySales | null {
  const total = dayRevenue(row)
  if (total === null) return null
  const split = splitDay(row)
  return { total, pay: split?.covered ?? null, non: split?.noncovered ?? null }
}

const isWon = (value: unknown): value is number => Number.isSafeInteger(value)

/** 서버에 저장된 값(dash_days.sales)의 모양 검사. 다르면 null */
export function readDaySales(value: unknown): DaySales | null {
  if (typeof value !== 'object' || value === null) return null
  const { total, pay, non } = value as Record<string, unknown>
  if (!isWon(total) || !(pay === null || isWon(pay)) || !(non === null || isWon(non))) return null
  return { total, pay, non }
}
