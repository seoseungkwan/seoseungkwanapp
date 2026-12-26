# 작업 분할: 신환 1년

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 셈(순수 함수)
- Step: Phase 1
- REQ: REQ-21902, REQ-21903, REQ-21904, REQ-21905, REQ-21906, REQ-21907, REQ-21908, REQ-21909
- AC: AC-21902.1, AC-21902.2, AC-21902.3, AC-21902.4, AC-21902.5, AC-21902.6, AC-21902.7, AC-21902.8, AC-21902.9, AC-21903.5, AC-21903.6, AC-21904.1, AC-21904.2, AC-21905.1, AC-21906.1, AC-21906.2, AC-21907.1, AC-21908.1, AC-21908.2, AC-21909.1, AC-21909.2
- Files: src/lib/analytics/freshYear/**, src/types/freshYear.ts
- Tests: src/lib/analytics/freshYear/count.test.ts, src/lib/analytics/freshYear/view.test.ts
- TDD: required

## TASK-2: 저장 표와 읽고 쓰기
- Step: Phase 1
- REQ: REQ-21903
- AC: AC-21903.6, AC-21903.7
- Files: supabase/migrations/20261227030000_stats_fresh_years.sql, src/types/db.ts, src/lib/storage/counted.ts, src/lib/storage/courses.ts, src/lib/storage/freshYears.ts, src/lib/errors.ts, src/types/errors.ts
- Tests: supabase/statsFreshYears.rls.test.ts, src/lib/storage/freshYears.test.ts, src/lib/storage/courses.test.ts, src/lib/errors.test.ts
- TDD: required

## TASK-3: 통계 Worker에 잇기
- Step: Phase 2
- REQ: REQ-21902, REQ-21903
- AC: AC-21902.8, AC-21903.3, AC-21903.4
- Files: src/types/stats.ts, src/workers/stats/jobs.ts, src/workers/statsClient.ts, src/components/stats/useStatsWorker.ts
- Tests: src/workers/stats/jobs.test.ts, src/workers/statsClient.test.ts, src/components/stats/useStatsWorker.test.ts
- TDD: required

## TASK-4: 화면
- Step: Phase 3
- REQ: REQ-21901, REQ-21903, REQ-21904, REQ-21905, REQ-21906, REQ-21907, REQ-21908, REQ-21909
- AC: AC-21901.1, AC-21901.2, AC-21901.3, AC-21901.4, AC-21901.5, AC-21903.1, AC-21903.2, AC-21903.4, AC-21903.5, AC-21903.8, AC-21904.1, AC-21904.2, AC-21904.3, AC-21905.1, AC-21905.2, AC-21906.1, AC-21907.1, AC-21908.1, AC-21908.2, AC-21909.1
- Files: src/components/stats/deep/**, src/components/stats/board/registry.ts, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/**/*.test.tsx, src/components/demo/**, src/lib/demo/**, src/app/*.test.tsx, src/app/*.test.ts, src/components/ui/paperRoots.ts, docs/PRD.md, docs/ARCHITECTURE.md, docs/ADR.md
- Tests: src/components/stats/deep/year/year.test.tsx, src/components/stats/deep/course/course.test.tsx, src/components/stats/deepWiring.test.tsx, src/lib/demo/packs/stats/stats.test.ts
- TDD: required
