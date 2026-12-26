# 작업 분할: 통계 탭 [깊이 보기]의 [재방문] 보기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 셈(순수 함수)
- Step: Phase 1
- REQ: REQ-21502, REQ-21503, REQ-21504, REQ-21505, REQ-21506, REQ-21507, REQ-21508, REQ-21509
- AC: AC-21502.1, AC-21502.2, AC-21502.3, AC-21502.4, AC-21502.5, AC-21503.1, AC-21503.2, AC-21504.1, AC-21505.1, AC-21505.2, AC-21506.1, AC-21506.2, AC-21507.1, AC-21508.1, AC-21509.1
- Files: src/lib/revenue/deep/**
- Tests: src/lib/revenue/deep/again/again.test.ts, src/lib/revenue/deep/again/againRecount.test.ts
- TDD: required

## TASK-2: 화면 칸과 읽기 훅
- Step: Phase 2
- REQ: REQ-21501, REQ-21502, REQ-21503, REQ-21504, REQ-21505, REQ-21506, REQ-21507, REQ-21508
- AC: AC-21501.1, AC-21501.2, AC-21501.3, AC-21501.4, AC-21502.1, AC-21502.2, AC-21502.3, AC-21502.4, AC-21502.5, AC-21503.1, AC-21503.2, AC-21504.1, AC-21505.1, AC-21505.2, AC-21506.1, AC-21506.2, AC-21507.1, AC-21508.1, AC-21508.2
- Files: src/components/stats/deep/**, src/lib/storage/stats.ts, src/lib/storage/stats.test.ts
- Tests: src/components/stats/deep/again/AgainPane.test.tsx, src/components/stats/deep/hooks.test.tsx, src/components/stats/deep/DeepTab.test.tsx, src/lib/storage/stats.test.ts
- TDD: required

## TASK-3: 통계 탭에 잇기
- Step: Phase 3
- REQ: REQ-21501
- AC: AC-21501.1, AC-21501.2
- Files: src/components/stats/board/registry.ts, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/mockbScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/deepWiring.test.tsx, src/lib/demo/**, e2e/stats-board.spec.ts, docs/PRD.md, docs/ARCHITECTURE.md
- Tests: src/components/stats/deepWiring.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/lib/demo/packs/stats/stats.test.ts
- TDD: required

## TASK-4: 통계를 불러올 때 첫 30일의 '시작한 분' 바로잡기
- Step: Phase 4
- REQ: REQ-21510
- AC: AC-21510.1, AC-21510.2, AC-21510.3
- Files: src/components/stats/loadPlan.ts, src/components/stats/loadPlan.test.ts, src/components/stats/StatsScreen.tsx, src/components/stats/useStatsWorker.ts, src/components/stats/**/*.test.tsx, src/components/stats/**/*.test.ts, src/lib/demo/**
- Tests: src/components/stats/loadPlan.test.ts, src/components/stats/useStatsWorker.test.ts, src/components/stats/StatsScreen.test.tsx, src/lib/demo/packs/stats/stats.test.ts
- TDD: required
