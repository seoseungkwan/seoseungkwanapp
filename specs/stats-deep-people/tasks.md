# 작업 분할: 통계 탭 [깊이 보기]의 [치료받은 분] 보기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 셈(순수 함수)
- Step: Phase 1
- REQ: REQ-21402, REQ-21403, REQ-21404, REQ-21405, REQ-21406, REQ-21407, REQ-21408, REQ-21409
- AC: AC-21402.1, AC-21402.2, AC-21402.3, AC-21403.1, AC-21403.2, AC-21404.1, AC-21405.1, AC-21406.1, AC-21407.1, AC-21407.2, AC-21408.1, AC-21409.1
- Files: src/lib/revenue/deep/**
- Tests: src/lib/revenue/deep/treated/treated.test.ts, src/lib/revenue/deep/treated/treatedRecount.test.ts
- TDD: required

## TASK-2: 화면 칸과 읽기 훅
- Step: Phase 2
- REQ: REQ-21401, REQ-21402, REQ-21403, REQ-21404, REQ-21405, REQ-21406, REQ-21407, REQ-21408
- AC: AC-21401.1, AC-21401.2, AC-21401.3, AC-21401.4, AC-21402.1, AC-21402.2, AC-21402.3, AC-21403.1, AC-21403.2, AC-21404.1, AC-21405.1, AC-21406.1, AC-21407.1, AC-21407.2, AC-21408.1, AC-21408.2
- Files: src/components/stats/deep/**
- Tests: src/components/stats/deep/treated/TreatedPane.test.tsx, src/components/stats/deep/hooks.test.tsx, src/components/stats/deep/DeepTab.test.tsx
- TDD: required

## TASK-3: 통계 탭에 잇기
- Step: Phase 3
- REQ: REQ-21401
- AC: AC-21401.1, AC-21401.2
- Files: src/components/stats/board/registry.ts, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/mockbScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/deepWiring.test.tsx, src/lib/demo/**, e2e/stats-board.spec.ts, docs/PRD.md, docs/ARCHITECTURE.md
- Tests: src/components/stats/deepWiring.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/lib/demo/packs/stats/stats.test.ts
- TDD: required
