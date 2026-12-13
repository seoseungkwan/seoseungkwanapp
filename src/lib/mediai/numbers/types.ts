import type { Totals } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'

// MediAi에서 병원 숫자 묻기의 모양(spec mediai-numbers design.md 2절). 날 합계뿐이고 환자 이름 · 차트번호는 없다

/** 내원 · 신환 · 90일초진 · 재진 · 매출 */
export type Metric = 'visits' | 'new' | 'first90' | 'returning' | 'revenue'
/** 물을 수 있는 병원. 원장은 자기 병원 하나(id null = RLS로 읽음), 관리자는 승인된 병원 모두 */
export type AskHospital = { id: string | null; name: string; mine: boolean }
export type Ask = { kind: 'ask'; hospitals: AskHospital[]; range: DateRange; metrics: Metric[] }
/** ask = 숫자를 읽어 답함 · say = 숫자 대신 정해 둔 글 */
export type NumberAsk = Ask | { kind: 'say'; text: string }
export type DayTotals = { day: string; partial: boolean; totals: Totals }
/** stats · sales는 묻지 않았으면 null */
export type NumberRows = { stats: { days: DayTotals[]; covered: DateRange[] } | null; sales: RevenueDayRow[] | null }
