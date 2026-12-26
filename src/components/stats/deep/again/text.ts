import { formatCount, truncatedOne } from '@/components/charts/format'
import type { NumberCell, NumberColumn } from '../daily/NumberTable'
import { NONE } from '../parts'

// [재방문] 칸이 함께 쓰는 숫자 글(spec stats-deep-again). 모르는 숫자는 0이 아니라 –다

const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '')
const cell = (value: number | null, text: (n: number) => string): NumberCell => ({ text: value === null ? NONE : text(value) })

export const peopleText = (n: number) => `${formatCount(n)}명`
export const rateText = (n: number) => `${truncatedOne(n)}%`
export const peopleCell = (n: number | null) => cell(n, peopleText)
export const rateCell = (n: number | null) => cell(n, rateText)
export const timesCell = (n: number | null) => cell(n, (value) => `${truncatedOne(value)}번`)
/** 부호를 붙인 사람 수 · 두 비율의 차이 */
export const signedCell = (n: number | null) => cell(n, (value) => `${sign(value)}${peopleText(Math.abs(value))}`)
export const gapCell = (n: number | null) => cell(n, (value) => `${sign(value)}${truncatedOne(value)}%p`)

export const column = (name: string, ...notes: readonly string[]): NumberColumn => ({ key: name, name, notes: notes.map((text) => ({ text })) })
