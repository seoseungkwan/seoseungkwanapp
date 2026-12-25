import { monthText } from '../parts'
import { AGAINST_NAMES, type Pair } from '@/lib/revenue/deep/treated/book'

// [치료받은 분] 칸이 함께 쓰는 글(spec stats-deep-people)

/** 표 머리 · 막대 옆의 달: 26년 11월 */
export const shortMonth = (month: string) => `${month.slice(2, 4)}년 ${Number(month.slice(5))}월`

/** 견줄 달을 쓸 수 없을 때(AC-21403.2) */
export const cantCompare = ({ against, otherMonth }: Pick<Pair, 'against' | 'otherMonth'>) => `${AGAINST_NAMES[against]}(${monthText(otherMonth)}) 숫자가 비어 있어 견주지 않아요`
