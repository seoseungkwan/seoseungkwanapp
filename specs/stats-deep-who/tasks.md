# 작업 분할: 통계 탭 [깊이 보기]의 [환자] 보기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 셈(순수 함수)과 저장소 읽기
- Step: Phase 1
- REQ: REQ-21202, REQ-21203, REQ-21204, REQ-21205, REQ-21206, REQ-21207, REQ-21208, REQ-21209
- AC: AC-21202.1, AC-21202.2, AC-21202.3, AC-21202.4, AC-21203.1, AC-21203.2, AC-21204.1, AC-21204.2, AC-21205.1, AC-21205.2, AC-21206.1, AC-21206.2, AC-21207.1, AC-21207.2, AC-21208.1, AC-21208.2, AC-21209.1
- Files: src/lib/revenue/deep/**, src/lib/storage/stats.ts, src/lib/storage/stats.test.ts
- Tests: src/lib/revenue/deep/who/who.test.ts, src/lib/revenue/deep/who/whoRecount.test.ts, src/lib/storage/stats.test.ts
- TDD: required

## TASK-2: 화면 칸과 읽기 훅
- Step: Phase 2
- REQ: REQ-21201, REQ-21202, REQ-21203, REQ-21204, REQ-21205, REQ-21206, REQ-21207, REQ-21208
- AC: AC-21201.1, AC-21201.2, AC-21201.3, AC-21202.1, AC-21202.3, AC-21203.1, AC-21203.2, AC-21204.1, AC-21204.2, AC-21205.1, AC-21205.2, AC-21206.1, AC-21206.2, AC-21207.1, AC-21207.2, AC-21208.2
- Files: src/components/stats/deep/**
- Tests: src/components/stats/deep/who/WhoPane.test.tsx, src/components/stats/deep/hooks.test.tsx, src/components/stats/deep/DeepTab.test.tsx
- TDD: required

## TASK-3: 통계 탭에 잇기
- Step: Phase 3
- REQ: REQ-21201, REQ-21202
- AC: AC-21201.1, AC-21201.2, AC-21202.2
- Files: src/components/stats/board/registry.ts, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/mockbScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/deepWiring.test.tsx, src/lib/demo/**, e2e/stats-board.spec.ts, docs/PRD.md, docs/ARCHITECTURE.md
- Tests: src/components/stats/deepWiring.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/lib/demo/packs/stats/stats.test.ts
- TDD: required
