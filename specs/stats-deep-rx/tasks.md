# 작업 분할: 통계 탭 [깊이 보기]의 [처방] 보기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 셈(순수 함수)
- Step: Phase 1
- REQ: REQ-21102, REQ-21103, REQ-21104, REQ-21105, REQ-21106, REQ-21107, REQ-21108, REQ-21109
- AC: AC-21102.1, AC-21102.2, AC-21102.3, AC-21102.4, AC-21103.1, AC-21103.2, AC-21103.3, AC-21104.1, AC-21104.2, AC-21104.3, AC-21105.1, AC-21105.2, AC-21105.3, AC-21106.1, AC-21106.2, AC-21107.1, AC-21107.2, AC-21108.1, AC-21109.1, AC-21109.2, AC-21109.3
- Files: src/lib/revenue/deep/**
- Tests: src/lib/revenue/deep/rx/rx.test.ts, src/lib/revenue/deep/rx/rxRecount.test.ts
- TDD: required

## TASK-2: 저장소 읽기 · 맞춰 보기 · 화면 칸
- Step: Phase 2
- REQ: REQ-21101, REQ-21102, REQ-21103, REQ-21104, REQ-21105, REQ-21106, REQ-21107, REQ-21108, REQ-21109
- AC: AC-21101.2, AC-21101.3, AC-21101.4, AC-21102.4, AC-21103.1, AC-21104.1, AC-21104.2, AC-21104.3, AC-21105.3, AC-21106.2, AC-21107.2, AC-21108.2, AC-21109.1, AC-21109.2
- Files: src/components/stats/deep/**, src/lib/storage/revenue.ts, src/lib/storage/revenue.test.ts
- Tests: src/components/stats/deep/rx/RxPane.test.tsx, src/components/stats/deep/hooks.test.tsx, src/components/stats/deep/DeepTab.test.tsx, src/lib/storage/revenue.test.ts
- TDD: required

## TASK-3: 통계 탭에 잇기
- Step: Phase 3
- REQ: REQ-21101
- AC: AC-21101.1, AC-21101.2, AC-21109.1
- Files: src/components/stats/board/registry.ts, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/mockbScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/deepWiring.test.tsx, src/lib/demo/**, e2e/stats-board.spec.ts, docs/PRD.md, docs/ARCHITECTURE.md
- Tests: src/components/stats/board/StatsBoard.test.tsx, src/components/stats/deepWiring.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/lib/demo/packs/stats/stats.test.ts
- TDD: required
