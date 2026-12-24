import type { PhoneSpan } from '@/types/phoneMemo'
import type { InputSelection } from '@/types/precheck'

// 폰이 부른 날(하루 또는 시작 ~ 끝, REQ-19120). 하루면 to 칸이 없다: 옛 화면도 하루 글은 그대로 읽는다

/** 글에 실을 날만. 하루면 to 칸을 만들지 않는다 */
export const spanOf = ({ day, to }: PhoneSpan): PhoneSpan => (to === undefined ? { day } : { day, to })

export const sameSpan = (a: PhoneSpan, b: PhoneSpan) => a.day === b.day && a.to === b.to

/** 그날(기간) 고르기: 지금 [비트에 입력]의 날짜 고르기와 같다 */
export const spanSelection = ({ day, to }: PhoneSpan): InputSelection => ({ mode: 'date', from: day, to: to ?? day, typed: '', chip: '', kind: to === undefined ? 'day' : 'range', day, rangeFrom: day, rangeTo: to ?? day })

/** 고르기가 바로 그날(기간)인가 */
export const isSelected = ({ mode, kind, day, rangeFrom, rangeTo }: InputSelection, span: PhoneSpan) =>
  mode === 'date' && (span.to === undefined ? kind === 'day' && day === span.day : kind === 'range' && rangeFrom === span.day && rangeTo === span.to)
