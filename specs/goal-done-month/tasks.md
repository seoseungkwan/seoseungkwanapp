# 작업 분할: 통계 끝난 달 목표 카드 — 그 달 목표 읽기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 웹만 고치고 DB · 도우미는 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 읽을 날 + 통계 화면 잇기
- Step: Phase 1
- REQ: REQ-17801
- AC: AC-17801.1, AC-17801.2, AC-17801.3, AC-17801.4, AC-17801.5
- Files: src/components/stats/useStatsGoals.ts, src/components/stats/useStatsGoals.test.ts, src/components/stats/StatsScreen.tsx, src/components/stats/goalDoneWiring.test.tsx, src/components/stats/board/format.ts, src/components/stats/board/format.test.ts, src/components/stats/board/goalDay.ts, src/components/stats/board/sources.ts, src/components/stats/board/sources.test.ts, src/components/stats/board/collect/index.ts, src/components/stats/board/useBoardSources.ts
- Tests: src/components/stats/useStatsGoals.test.ts, src/components/stats/goalDoneWiring.test.tsx, src/components/stats/board/format.test.ts, src/components/stats/board/sources.test.ts
- TDD: required
