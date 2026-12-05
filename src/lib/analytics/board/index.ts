import type { BoardComputeInput } from './input'
import { computeOps, type OpsTotals } from './ops'
import { computePatients, type PatientsTotals } from './patients'
import { computePeople, type PeopleTotals } from './people'
import { computeRetention, type RetentionTotals } from './retention'
import { computeRevenue, type RevenueTotals } from './revenue'
import { computeRx, type RxTotals } from './rx'
import { computeSummary, type SummaryTotals } from './summary'

// 통계 카드 새 합계 묶음 셈(spec stats-board design.md §3, 환자 자료 구역 — Worker 'board' 일). 탭 셈 일곱을 같은 입력으로 부르고
// 합계 하나(저장본 board 칸 몸 { v: 1, totals })로 모은다. 한 탭 셈이 던지면 그 탭만 null이다(다른 탭 카드는 그대로 보인다).
// 이 묶음 파일은 TASK-1만 고친다 — 탭 셈은 board/<탭>.ts에

export type { BoardAppt, BoardComputeInput } from './input'
export type { OpsTotals, PatientsTotals, PeopleTotals, RetentionTotals, RevenueTotals, RxTotals, SummaryTotals }

export type BoardTotals = {
  v: 1
  summary: SummaryTotals | null
  revenue: RevenueTotals | null
  patients: PatientsTotals | null
  retention: RetentionTotals | null
  rx: RxTotals | null
  people: PeopleTotals | null
  ops: OpsTotals | null
}
export type BoardTotalsTab = Exclude<keyof BoardTotals, 'v'>

/** 합계의 탭 열쇠 차례(저장 몸 · 검사 · 시험이 같이 쓴다) */
export const BOARD_TOTALS_TABS: readonly BoardTotalsTab[] = ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops']

function safely<T>(compute: (input: BoardComputeInput) => T | null, input: BoardComputeInput): T | null {
  try {
    return compute(input)
  } catch {
    return null
  }
}

export function computeBoard(input: BoardComputeInput): BoardTotals {
  return {
    v: 1,
    summary: safely(computeSummary, input),
    revenue: safely(computeRevenue, input),
    patients: safely(computePatients, input),
    retention: safely(computeRetention, input),
    rx: safely(computeRx, input),
    people: safely(computePeople, input),
    ops: safely(computeOps, input),
  }
}
