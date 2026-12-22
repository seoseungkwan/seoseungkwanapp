import { addDays, eachDay, monthOf } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'
import type { UisIndexBlob } from '@/types/uisPull'

// 저절로 불러오기의 셈(spec uis-helper REQ-18118). 날짜와 시각만 본다

const QUIET_DAYS = 31

/** 불러올 기간: 지난 31일부터 오늘까지(AC-18118.2) */
export const quietSpan = (today: string): DateRange => ({ from: addDays(today, -QUIET_DAYS), to: today })

/** 올릴 달: 그 기간이 걸친 달 모두(3월 초에는 1월 끝까지 셋이다) */
export const quietMonths = (span: DateRange): string[] => [...new Set(eachDay(span).map(monthOf))]

/** 이 PC 자료가 올린 새 엑셀보다 새것인 달(AC-18118.6). 열쇠로는 파일을 못 올려 로그인해 열 때 채운다 */
export function staleBooks(index: UisIndexBlob, books: ReadonlyArray<{ month: string; savedAt: string }>, today: string): string[] {
  const at = Date.parse(`${index.at.replace(' ', 'T')}:00+09:00`)
  if (Number.isNaN(at)) return []
  const saved = new Map(books.map((book) => [book.month, Date.parse(book.savedAt)]))
  return quietMonths(quietSpan(today)).filter((month) => (index.months[month]?.worked.length ?? 0) > 0 && !((saved.get(month) ?? 0) >= at))
}
