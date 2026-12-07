import { eachDay } from '@/lib/analytics/dates'
import { dayRevenue, perVisit, sumPeriod } from '@/lib/revenue/summary'
import type { DateRange } from '@/types/dates'
import type { InjWeekPage } from '@/types/injWeek'
import type { RevenueDayRow } from '@/types/revenue'

// 주차별 치료 현황 1장 맨 위 돈 세 칸 = 매출 탭(spec stats-board REQ-10056, design.md §36). 순수 셈 — 네트워크 · React 없음.
// 통계 판 매출 카드(board/collect/revenue.ts collectDays · savedAll · daySums, board/models/revenue.ts 하루 평균)와 같은 함수 · 같은 날 고르기라
// 총매출 · 하루 평균 · 한 번 평균 진료비가 한 원도 다르지 않다

/** 매출 탭 셈 한 기간: 총매출 · 하루 평균(총매출 ÷ 진료한 날, 원 미만 버림) · 한 번 평균 진료비(÷ 접수 건수, 셀 수 없으면 null) */
export type InjSales = { total: number; daily: number; perVisit: number | null }

/**
 * 기간 span의 매출 탭 셈(AC-10056.1). 그날 매출(dayRevenue)이 숫자인 줄만 날짜마다 두고, span의 모든 날에 그런 줄이 있을 때만 센다.
 * 하루라도 빠지거나(금액 모르는 날 포함) sumPeriod가 null이거나 진료한 날이 0이면 null(부르는 쪽은 지금 숫자를 쓴다)
 */
export function injSalesOf(rows: readonly RevenueDayRow[], span: DateRange): InjSales | null {
  const byDay = new Map(rows.filter((row) => dayRevenue(row) !== null).map((row) => [row.date, row]))
  if (!eachDay(span).every((day) => byDay.has(day))) return null
  const sum = sumPeriod([...byDay.values()], span)
  if (sum === null || sum.workDays === 0) return null
  return { total: sum.total, daily: Math.floor(sum.total / sum.workDays), perVisit: perVisit(sum) }
}

/** 장들을 그리려고 읽을 매출 날(AC-10056.1): 앞 달 첫 날(앞 달 없으면 그 달 첫 날) 가운데 가장 이른 날 ~ 그 달 끝 날 가운데 가장 늦은 날. 장이 없으면 null */
export function injSalesSpan(pages: readonly InjWeekPage[]): DateRange | null {
  if (pages.length === 0) return null
  const froms = pages.map((page) => page.previous?.from ?? page.month.from).sort()
  const tos = pages.map((page) => page.month.to).sort()
  return { from: froms[0]!, to: tos.at(-1)! }
}
