# 작업 분할: 통계 탭 [깊이 보기]

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 셈(순수 함수)
- Step: Phase 1
- REQ: REQ-20902, REQ-20903, REQ-20904, REQ-20905, REQ-20906, REQ-20907, REQ-20908, REQ-20909
- AC: AC-20902.1, AC-20902.2, AC-20902.3, AC-20902.4, AC-20902.5, AC-20903.1, AC-20903.2, AC-20903.3, AC-20903.4, AC-20904.1, AC-20904.3, AC-20905.1, AC-20905.2, AC-20905.3, AC-20906.1, AC-20906.2, AC-20907.1, AC-20907.2, AC-20908.1, AC-20909.1, AC-20909.3
- Files: src/lib/revenue/deep/**
- Tests: src/lib/revenue/deep/deep.test.ts, src/lib/revenue/deep/recount.test.ts
- TDD: required

## TASK-2: 읽기 · 맞춰 보기 · 화면 칸
- Step: Phase 2
- REQ: REQ-20901, REQ-20903, REQ-20904, REQ-20905, REQ-20906, REQ-20907, REQ-20908, REQ-20909
- AC: AC-20901.2, AC-20901.4, AC-20903.3, AC-20903.4, AC-20904.2, AC-20908.1, AC-20908.2, AC-20908.3, AC-20908.4, AC-20908.5, AC-20908.6, AC-20909.2
- Files: src/components/stats/deep/**
- Tests: src/components/stats/deep/hooks.test.tsx, src/components/stats/deep/DeepTab.test.tsx
- TDD: required

## TASK-3: 통계 탭에 잇기
- Step: Phase 3
- REQ: REQ-20901
- AC: AC-20901.1, AC-20901.2, AC-20901.3, AC-20908.2
- Files: src/types/statsBoard.ts, src/components/stats/board/registry.ts, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/mockbScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/deepWiring.test.tsx, src/lib/demo/**, e2e/stats-board.spec.ts, docs/PRD.md, docs/ARCHITECTURE.md
- Tests: src/components/stats/board/StatsBoard.test.tsx, src/components/stats/deepWiring.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/mockbScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/lib/demo/packs/stats/stats.test.ts
- TDD: required
