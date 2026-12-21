import { addMonths, addMonthsToDay, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { BoardPeriod } from '@/types/statsBoard'

// 처방 골라 보기 표의 '작년 같은 달보다' 칸(rx-pick-yoy design.md §1). 순수 함수 하나다.
// 모델(43)이 칸을 붙일지와 통계 화면이 작년 같은 날들 저장된 숫자를 읽을지를 같은 함수로 정한다(두 쪽이 어긋나지 않게)

/** 달 하나를 바로 앞과 견줄 때 작년 같은 날들. 달 하나가 아니거나(하루 · 한 주 · 여러 날) 이미 작년과 견주면 null.
 *  비교할 쪽 첫날이 작년 같은 날들 첫날과 같으면 이미 작년 같은 달이다(윤년 2월은 끝날만 29일 · 28일로 다르다, AC-17601.3) */
export function yearAgoOf(period: BoardPeriod): DateRange | null {
  const { key, span, vs, yoy, prev } = period
  const month = span === undefined ? vs !== 'year' && (key === 'this' || key === 'last' || key.startsWith('m')) : span === 'month'
  if (!month || yoy === null || prev?.from === yoy.from) return null
  return yoy
}

/**
 * 달 하나(1일 ~ 말일 또는 끝난 날)의 작년 같은 날들(stats-restore AC-17701.7). 통계 탭 한 달 보기(viewPick) · 달 고르기(periodPick — 매출 · 의원 비교)가 이것 하나로 정한다.
 * 다 찬 달은 작년 그 달 통째(윤년 2월이 끼면 29일 · 28일까지), 끝나지 않은 달은 작년 그 달 1일 ~ 같은 날(그 날이 없으면 말일)
 */
export function monthYearAgo(range: DateRange): DateRange {
  const month = monthOf(range.from)
  const yearAgo = monthRange(addMonths(month, -12))
  return range.to === monthRange(month).to ? yearAgo : { from: yearAgo.from, to: addMonthsToDay(range.to, -12) }
}
