import type { ReactNode } from 'react'
import { oneText } from '@/lib/consulting/metrics'
import type { Why } from '@/lib/consulting/forecast'

// 진료 과정 카드들이 함께 쓰는 글과 까닭 줄(spec consulting REQ-13212). 모르는 값은 0이 아니라 '–'다

export const people = (n: number | null) => (n === null ? '–' : `${n.toLocaleString('ko-KR')}명`)
export const percent = (n: number | null) => (n === null ? '–' : `${oneText(n)}%`)
export const days = (n: number | null) => (n === null ? '–' : `${oneText(n)}일`)
export const monthName = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5))}월`
export const missing = <T extends object>(value: T | Why): value is Why => 'why' in value

export const WhyLine = ({ children }: { children: ReactNode }) => <p className="text-body text-st-ink-2">{children}</p>
export const Note = ({ children }: { children: ReactNode }) => <p className="mt-3 text-small text-st-ink-2">{children}</p>
