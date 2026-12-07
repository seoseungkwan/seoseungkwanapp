import { addMonths, compareYmd, monthRange } from '@/lib/analytics/dates'
import type { DateRange } from '@/types/dates'

// 큰 의원의 달마다 통째 저장 — 달 열쇠 하나를 나눠 읽는 창(spec snap-split REQ-10301, design.md '창 크기'). 순수 모듈이다(날짜 셈은 dates.ts만).
// 2년 읽기(monthRead)가 도우미 상한을 넘는 의원은 그 달에 한해 달 열쇠마다 이 창으로 따로 읽는다.
// 넓은 창: 뒤쪽 끝을 2년 읽기와 같은 읽은 끝으로 두어 '데이터 끝까지' 세는 칸이 같고, 앞쪽 6달이 board 셈이 앞을 보는 가장 긴 창(최근 6달)을 담는다.
// 좁은 창(넓은 창도 너무 많을 때): 앞뒤 3달씩, 7달 이하

const WIDE_BEFORE = 6
const NARROW_SIDE = 3

const earlier = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)

/** 달 'YYYY-MM' · 달마다 일의 읽은 끝(지난달 말일) → [넓은 창, 좁은 창] */
export function splitReads(month: string, readTo: string): [DateRange, DateRange] {
  return [
    { from: monthRange(addMonths(month, -WIDE_BEFORE)).from, to: readTo },
    { from: monthRange(addMonths(month, -NARROW_SIDE)).from, to: earlier(monthRange(addMonths(month, NARROW_SIDE)).to, readTo) },
  ]
}
