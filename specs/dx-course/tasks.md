# 작업 분할: 우리 의원 경험으로 설명하기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 셈(순수 함수)
- Step: Phase 1
- REQ: REQ-21802, REQ-21804, REQ-21805, REQ-21806
- AC: AC-21802.1, AC-21802.2, AC-21802.3, AC-21802.4, AC-21802.5, AC-21802.6, AC-21802.7, AC-21802.8, AC-21802.9, AC-21804.6, AC-21805.1, AC-21806.1
- Files: src/lib/analytics/course/**, src/types/course.ts
- Tests: src/lib/analytics/course/count.test.ts, src/lib/analytics/course/view.test.ts
- TDD: required

## TASK-2: 저장 표와 읽고 쓰기
- Step: Phase 1
- REQ: REQ-21803
- AC: AC-21803.6, AC-21803.7
- Files: supabase/migrations/20261226230000_stats_courses.sql, src/types/db.ts, src/lib/storage/courses.ts, src/lib/errors.ts, src/types/errors.ts
- Tests: supabase/statsCourses.rls.test.ts, src/lib/storage/courses.test.ts, src/lib/errors.test.ts
- TDD: required

## TASK-3: 통계 Worker에 잇기
- Step: Phase 2
- REQ: REQ-21803
- AC: AC-21803.1, AC-21803.3, AC-21803.4
- Files: src/types/stats.ts, src/workers/stats/jobs.ts, src/workers/statsClient.ts, src/components/stats/useStatsWorker.ts
- Tests: src/workers/stats/jobs.test.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.test.ts
- TDD: required

## TASK-4: 화면
- Step: Phase 3
- REQ: REQ-21801, REQ-21803, REQ-21804, REQ-21805, REQ-21806
- AC: AC-21801.1, AC-21801.2, AC-21801.3, AC-21801.4, AC-21803.1, AC-21803.2, AC-21803.4, AC-21803.5, AC-21804.1, AC-21804.2, AC-21804.3, AC-21804.4, AC-21804.5, AC-21804.7, AC-21805.1, AC-21805.2, AC-21806.1, AC-21806.2, AC-21806.3
- Files: src/components/stats/deep/**, src/app/(app)/stats/explain/**, src/components/stats/board/registry.ts, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/**/*.test.tsx, src/components/demo/**, src/lib/demo/**, src/app/*.test.tsx, src/app/*.test.ts, src/components/shell/*.test.tsx, src/components/shell/*.test.ts, e2e/**, docs/PRD.md, docs/ARCHITECTURE.md, docs/ADR.md
- Tests: src/components/stats/deep/course/course.test.tsx, src/components/stats/deepWiring.test.tsx, src/lib/demo/packs/stats/stats.test.ts, src/app/(app)/stats/explain/page.test.tsx
- TDD: required

## TASK-5: 검토에서 나온 것 고치기
- Step: Phase 4
- REQ: REQ-21801, REQ-21802, REQ-21803, REQ-21804, REQ-21806
- AC: AC-21803.3, AC-21803.4, AC-21803.8, AC-21804.1, AC-21804.2, AC-21804.4, AC-21804.8, AC-21806.1, AC-21806.2
- Files: src/lib/analytics/course/**, src/types/course.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/storage/courses.ts, src/components/stats/deep/course/**, src/components/stats/StatsScreen.tsx, src/components/library/dialogBits.ts, src/components/ui/paperRoots.ts, src/app/*.test.tsx, src/components/demo/screens.tsx, src/app/(app)/stats/explain/page.tsx, src/lib/demo/**
- Tests: src/lib/analytics/course/view.test.ts, src/lib/storage/courses.test.ts, src/components/stats/deep/course/course.test.tsx, src/components/stats/deepWiring.test.tsx, src/app/(app)/stats/explain/page.test.tsx, src/lib/errors.test.ts
- TDD: required
