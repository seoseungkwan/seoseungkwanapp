import type { Totals } from '@/types/analysis'
import type { DateRange } from '@/types/dates'
import type { RevenueDayRow } from '@/types/revenue'

// MediAi에서 병원 숫자 묻기의 모양(spec mediai-numbers design.md 2절). 날 합계뿐이고 환자 이름 · 차트번호는 없다

/** 내원 · 신환 · 90일초진 · 재진 · 매출 */
export type Metric = 'visits' | 'new' | 'first90' | 'returning' | 'revenue'
/** 물을 수 있는 병원. 원장은 자기 병원 하나(id null = RLS로 읽음), 관리자는 승인된 병원 모두 */
export type AskHospital = { id: string | null; name: string; mine: boolean }
/** every = '각 병원'처럼 모든 병원을 물음(병원마다 한 줄로 답한다) */
export type Ask = { kind: 'ask'; hospitals: AskHospital[]; range: DateRange; metrics: Metric[]; every?: true; heard?: Heard[] }
/** 오타를 고쳐 읽은 말. from이 빈 글이면 한/영을 바꾸지 않고 친 글 전체다 */
export type Heard = { from: string; to: string }
/** ask = 숫자를 읽어 답함 · say = 숫자 대신 정해 둔 글 */
export type NumberAsk = Ask | { kind: 'say'; text: string }
export type DayTotals = { day: string; partial: boolean; totals: Totals }
/** stats · sales는 묻지 않았으면 null */
export type NumberRows = { stats: { days: DayTotals[]; covered: DateRange[] } | null; sales: RevenueDayRow[] | null }
