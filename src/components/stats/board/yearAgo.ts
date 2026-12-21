import type { DateRange } from '@/types/dates'
import type { BoardPeriod } from '@/types/statsBoard'

// 처방 골라 보기 표의 '작년 같은 달보다' 칸(rx-pick-yoy design.md §1). 순수 함수 하나다.
// 모델(43)이 칸을 붙일지와 통계 화면이 작년 같은 날들 저장된 숫자를 읽을지를 같은 함수로 정한다(두 쪽이 어긋나지 않게)

const sameRange = (a: DateRange | null, b: DateRange) => a !== null && a.from === b.from && a.to === b.to

/** 달 하나를 바로 앞과 견줄 때 작년 같은 날들. 달 하나가 아니거나(하루 · 한 주 · 여러 날) 이미 작년과 견주면 null */
export function yearAgoOf(period: BoardPeriod): DateRange | null {
  const { key, span, vs, yoy, prev } = period
  const month = span === undefined ? vs !== 'year' && (key === 'this' || key === 'last' || key.startsWith('m')) : span === 'month'
  if (!month || yoy === null || sameRange(prev, yoy)) return null
  return yoy
}
