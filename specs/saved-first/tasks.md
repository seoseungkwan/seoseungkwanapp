# 작업 분할: 비트 PC도 저장된 통계를 바로 보기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 웹만(SQL · 도우미 · 확장 없음).

Phase 1 — TASK-1, TASK-2

## TASK-1: 비트 PC 저장본 켜기
- REQ: REQ-12701, REQ-12702
- AC: AC-12701.1, AC-12701.2, AC-12701.3, AC-12701.4, AC-12701.5, AC-12702.3
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/board/periods.ts, src/components/stats/board/periods.test.ts, src/components/stats/board/sources.ts, src/components/stats/board/sources.test.ts, src/components/stats/useStatsRevenue.ts, src/components/stats/useStatsRevenue.test.ts
- Tests: src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/board/periods.test.ts, src/components/stats/board/sources.test.ts, src/components/stats/useStatsRevenue.test.ts
- TDD: required

## TASK-2: 저절로 올리기 끝 신호로 다시 읽기
- REQ: REQ-12702
- AC: AC-12702.1, AC-12702.2
- Files: src/lib/snapshot/savedSignal.ts, src/components/stats/useSavedSnapshot.ts, src/components/stats/useSavedSnapshot.test.ts, src/components/autoUpload/AutoUpload.tsx, src/components/autoUpload/AutoUpload.test.tsx
- Tests: src/components/stats/useSavedSnapshot.test.ts, src/components/autoUpload/AutoUpload.test.tsx
- TDD: required
