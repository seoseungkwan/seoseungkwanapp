import type { BoardComputeInput } from './input'

// 재방문·이탈 탭 합계 셈(spec stats-board design.md §3, 환자 자료 구역 — Worker 안에서만). Phase 1 빈 자리 — TASK-14가 채운다.
// 합계만 낸다: 숫자 · 묶음/코드/원장님/시행자 이름·코드 · 'YYYY-MM' · 'M/D' 글. 차트번호 · 환자별 날짜 줄은 내지 않는다
export type RetentionTotals = Record<string, never>

export const computeRetention: (input: BoardComputeInput) => RetentionTotals | null = () => null
