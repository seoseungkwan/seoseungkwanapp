import { compareYmd } from '@/lib/analytics/dates'
import type { LocalQty } from '@/lib/uispull/localQty'
import { codeKey, type BitSpan, type BitUse } from './bitUse'

// 이 PC의 의사랑 하루 처방량 → 재고 '처방으로 나간 양'이 읽는 모양(spec uis-helper AC-18115.5). 순수 함수만.
// 비트와 같은 BitUse지만 local이 붙어, 자료 없는 날이 끼면 셈(bitUse.ts)이 0이나 모자란 합 대신 모름(null)을 준다

/** months = 달마다의 날 · 코드 양(환자 값 없음). 물은 코드와 기간 안 것만 남긴다 */
export function uisUse(months: readonly LocalQty[], span: BitSpan, codes: readonly string[], today: string): BitUse {
  const asked = new Set(codes.map(codeKey))
  const inside = (day: string) => compareYmd(span.from, day) <= 0 && compareYmd(day, span.to) <= 0
  const blanks = new Map<string, Set<string>>()
  for (const [code, days] of months.flatMap((month) => month.blanks)) {
    if (!asked.has(codeKey(code))) continue
    const set = blanks.get(codeKey(code)) ?? new Set<string>()
    for (const day of days) if (inside(day)) set.add(day)
    blanks.set(codeKey(code), set)
  }
  return {
    days: months.flatMap((month) => month.days).filter(inside),
    rows: months.flatMap((month) => month.rows).flatMap(({ code, day, qty }) => (asked.has(codeKey(code)) && inside(day) ? [{ code: codeKey(code), day, qty }] : [])),
    local: { today, blanks },
  }
}
