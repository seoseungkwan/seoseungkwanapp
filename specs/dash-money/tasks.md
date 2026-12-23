# 작업 분할: 대시보드 '오늘 매출' 카드 · '오늘 처방 묶음' 줄

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: DB — 두 칸과 저장 함수 둘
- Step: Phase 1
- REQ: REQ-18701
- AC: AC-18701.1, AC-18701.2, AC-18701.3, AC-18701.4
- Files: supabase/migrations/20261222200000_dash_sales.sql, supabase/dashSales.rls.test.ts, supabase/quietUpload.rls.test.ts
- Tests: supabase/dashSales.rls.test.ts
- TDD: required

## TASK-2: 매출 합계 셈 · 저장 · 읽기
- Step: Phase 1
- REQ: REQ-18702, REQ-18703
- AC: AC-18702.1, AC-18702.3, AC-18703.1
- Files: src/lib/revenue/summary.ts, src/lib/revenue/daySales.ts, src/lib/revenue/daySales.test.ts, src/lib/storage/daySales.ts, src/lib/storage/daySales.test.ts, src/lib/storage/dashDays.ts, src/lib/storage/dashDays.test.ts, src/lib/demo/packs/stats/tables.ts, src/lib/demo/packs/stats/stats.test.ts
- Tests: src/lib/revenue/daySales.test.ts, src/lib/storage/daySales.test.ts, src/lib/storage/dashDays.test.ts
- TDD: required

## TASK-3: 비트에서 오늘 매출 읽기
- Step: Phase 2
- REQ: REQ-18702
- AC: AC-18702.1, AC-18702.2, AC-18702.3
- Files: src/components/dashboard/live/readBitDays.ts, src/components/dashboard/live/readBitDays.test.ts, src/components/dashboard/live/saveBitDays.ts, src/components/dashboard/live/saveBitDays.test.ts, src/components/quiet/quietRun.ts, src/components/quiet/quietRun.test.ts, src/components/quiet/QuietUpload.test.tsx, specs/quiet-upload/requirements.md
- Tests: src/components/dashboard/live/readBitDays.test.ts, src/components/dashboard/live/saveBitDays.test.ts, src/components/quiet/quietRun.test.ts
- TDD: required

## TASK-4: 화면
- Step: Phase 3
- REQ: REQ-18703, REQ-18704
- AC: AC-18703.2, AC-18703.3, AC-18703.4, AC-18704.1, AC-18704.2, AC-18704.3, AC-18704.4, AC-18704.5
- Files: src/components/dashboard/live/MoneySection.tsx, src/components/dashboard/live/MoneySection.test.tsx, src/components/dashboard/live/useDaySales.ts, src/components/dashboard/live/useDaySales.test.tsx, src/components/dashboard/live/DataBoard.tsx, src/components/dashboard/live/DashboardSkeleton.tsx, src/components/dashboard/live/DashboardSkeleton.test.tsx, src/components/dashboard/mobileUi.test.tsx, src/components/dashboard/live/BitDashboard.tsx, src/components/dashboard/live/BitDashboard.test.tsx, src/components/dashboard/live/BitDashboard.uisPull.test.tsx, src/components/dashboard/live/uisDashboard.test.tsx, src/components/dashboard/live/viewRefresh.test.tsx, src/components/dashboard/summary/DailySection.tsx, src/components/dashboard/summary/LiveDashboard.test.tsx, src/components/dashboard/summary/DashboardAnalysis.test.tsx, src/components/dashboard/mockbLayout.test.tsx, src/components/dashboard/viewMode.test.tsx, src/components/dashboard/uiGlow.test.tsx, src/lib/demo/walk.test.data.ts, src/lib/demo/packs/stats/screens.test.tsx, src/app/(app)/dashboard/page.test.tsx
- Tests: src/components/dashboard/live/MoneySection.test.tsx, src/components/dashboard/live/useDaySales.test.tsx, src/components/dashboard/mockbLayout.test.tsx
- TDD: required

## TASK-5: 결정 기록
- Step: Phase 3
- REQ: REQ-18701
- AC: AC-18701.1
- Files: docs/ADR.md, docs/ARCHITECTURE.md, specs/dash-save/requirements.md
- Tests: supabase/dashSales.rls.test.ts
- TDD: exempt
