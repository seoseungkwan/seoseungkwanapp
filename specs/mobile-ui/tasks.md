# 작업 분할: 폰 화면 맞춤 (1차)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 대시보드 — 숫자 카드 2열 · 머리 왼쪽 정렬 · 아래 한 열
- Step: Phase 1
- REQ: REQ-18701, REQ-18702
- AC: AC-18701.1, AC-18701.2, AC-18701.3, AC-18701.4, AC-18702.1, AC-18702.2, AC-18702.3, AC-18702.4
- Files: src/components/dashboard/summary/DailySection.tsx, src/components/dashboard/summary/FlowSection.tsx, src/components/dashboard/live/ReadStatus.tsx, src/components/dashboard/live/DataBoard.tsx, src/components/dashboard/live/DashboardSkeleton.tsx, src/components/ui/MetricCard.tsx, src/components/dashboard/mobileUi.test.tsx, src/components/dashboard/mockbLayout.test.tsx, src/components/dashboard/uiGlow.test.tsx, src/components/dashboard/live/DashboardSkeleton.test.tsx, src/components/dashboard/live/BitDashboard.test.tsx, src/components/dashboard/summary/DashboardAnalysis.test.tsx, src/components/dashboard/summary/LiveDashboard.test.tsx, src/components/ui/MetricCard.test.tsx
- Tests: src/components/dashboard/mobileUi.test.tsx
- TDD: required

## TASK-2: 통계 — 기간 머리 세로 · 요약 2열 · 묶음 한 열
- Step: Phase 1
- REQ: REQ-18703
- AC: AC-18703.1, AC-18703.2, AC-18703.3, AC-18703.4
- Files: src/components/stats/board/PeriodHead.tsx, src/components/stats/board/SummaryRow.tsx, src/components/stats/board/GroupBlock.tsx, src/components/stats/board/mobileUi.test.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/GroupBlock.test.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/StatsBoard.test.tsx
- Tests: src/components/stats/board/mobileUi.test.tsx
- TDD: required

## TASK-3: 환자 줄 · 문서가 폰보다 넓어지는 원인
- Step: Phase 1
- REQ: REQ-18704, REQ-18705
- AC: AC-18704.1, AC-18704.2, AC-18704.3, AC-18705.1, AC-18705.2
- Files: src/components/patients/PlanSegment.tsx, src/components/patients/RecallKakao.tsx, src/components/patients/mobileUi.test.tsx, src/components/patients/RecallKakao.test.tsx, src/components/patients/RecallTool.test.tsx, src/components/shell/TabBar.tsx, src/components/shell/MoreMenu.tsx, src/components/shell/LoadBar.tsx, src/components/shell/mobileWidth.test.tsx, src/components/shell/TabBar.test.tsx, src/components/shell/MoreMenu.test.tsx, src/components/shell/LoadBar.test.tsx, src/components/ui/Dialog.tsx, src/components/ui/Dialog.test.tsx, src/app/globals.css, src/app/globals.test.ts, specs/mobile-ui/design.md, specs/mobile-ui/tasks.md
- Tests: src/components/patients/mobileUi.test.tsx, src/components/shell/mobileWidth.test.tsx
- TDD: required
