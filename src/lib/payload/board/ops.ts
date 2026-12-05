import type { OpsTotals } from '@/lib/analytics/board/ops'

// 운영·예약 탭 board 합계 모양 검사(spec stats-board AC-10007.2, 환자 자료 구역). 공통 검사(열쇠 · 차트번호 모양 글 · 날짜 줄)는 index.ts가 먼저 한다.
// null = 그 탭을 세지 못함(늘 받는다). Phase 1 빈 자리라 null만 받는다 — TASK-17가 OpsTotals 모양을 받게 채운다
export function checkOpsTotals(value: unknown): value is OpsTotals | null {
  return value === null
}
