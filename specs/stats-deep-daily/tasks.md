# 작업 분할: 통계 탭 [깊이 보기]의 [하루 치료량] 보기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 하루 한 줄로 읽는 함수와 저장소 읽기
- Step: Phase 1
- REQ: REQ-21302
- AC: AC-21302.1
- Files: supabase/migrations/20261226020000_sales_day_counts.sql, supabase/salesDayCounts.rls.test.ts, supabase/adminView.rls.test.ts, src/lib/storage/revenue.ts, src/lib/storage/revenue.test.ts, src/lib/supabase/viewKey.ts, src/lib/supabase/viewKey.test.ts, src/types/revenue.ts
- Tests: supabase/salesDayCounts.rls.test.ts, src/lib/storage/revenue.test.ts, src/lib/supabase/viewKey.test.ts
- TDD: required

## TASK-2: 셈(순수 함수)
- Step: Phase 1
- REQ: REQ-21302, REQ-21303, REQ-21304, REQ-21305, REQ-21306, REQ-21307, REQ-21308, REQ-21309
- AC: AC-21302.2, AC-21302.3, AC-21303.1, AC-21303.2, AC-21303.3, AC-21304.1, AC-21304.2, AC-21305.1, AC-21305.2, AC-21306.1, AC-21306.2, AC-21307.1, AC-21307.2, AC-21308.1, AC-21309.1
- Files: src/lib/revenue/deep/**
- Tests: src/lib/revenue/deep/daily/daily.test.ts, src/lib/revenue/deep/daily/dailyRecount.test.ts
- TDD: required

## TASK-3: 화면 칸과 읽기 훅
- Step: Phase 2
- REQ: REQ-21301, REQ-21302, REQ-21303, REQ-21304, REQ-21305, REQ-21306, REQ-21307, REQ-21308
- AC: AC-21301.1, AC-21301.2, AC-21301.3, AC-21301.4, AC-21302.2, AC-21303.1, AC-21303.2, AC-21304.1, AC-21304.2, AC-21305.1, AC-21305.2, AC-21306.1, AC-21306.2, AC-21307.1, AC-21307.2, AC-21308.1, AC-21308.2
- Files: src/components/stats/deep/**
- Tests: src/components/stats/deep/daily/DailyPane.test.tsx, src/components/stats/deep/hooks.test.tsx, src/components/stats/deep/DeepTab.test.tsx
- TDD: required

## TASK-4: 통계 탭에 잇기
- Step: Phase 3
- REQ: REQ-21301, REQ-21302
- AC: AC-21301.1, AC-21301.2, AC-21302.1
- Files: src/components/stats/board/registry.ts, src/components/stats/board/StatsBoard.tsx, src/components/stats/board/StatsBoard.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/mockbScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/components/stats/deepWiring.test.tsx, src/lib/demo/**, e2e/stats-board.spec.ts, docs/PRD.md, docs/ARCHITECTURE.md
- Tests: src/components/stats/deepWiring.test.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/viewMode.test.tsx, src/lib/demo/packs/stats/stats.test.ts
- TDD: required
