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
- Files: src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/board/PeriodHead.tsx, src/components/stats/board/SummaryRow.tsx, src/components/stats/board/GroupBlock.tsx, src/components/stats/board/mobileUi.test.tsx, src/components/stats/board/SummaryRow.test.tsx, src/components/stats/board/GroupBlock.test.tsx, src/components/stats/board/PeriodLine.test.tsx, src/components/stats/board/StatsBoard.test.tsx
- Tests: src/components/stats/board/mobileUi.test.tsx
- TDD: required

## TASK-3: 환자 줄 · 문서가 폰보다 넓어지는 원인
- Step: Phase 1
- REQ: REQ-18704, REQ-18705
- AC: AC-18704.1, AC-18704.2, AC-18704.3, AC-18705.1, AC-18705.2
- Files: src/components/patients/PlanSegment.tsx, src/components/patients/RecallKakao.tsx, src/components/patients/mobileUi.test.tsx, src/components/patients/RecallKakao.test.tsx, src/components/patients/RecallTool.test.tsx, src/components/shell/TabBar.tsx, src/components/shell/mobileWidth.test.tsx
- Tests: src/components/patients/mobileUi.test.tsx, src/components/shell/mobileWidth.test.tsx
- TDD: required

## TASK-5: 검토 뒤 고침
- Step: Phase 2
- REQ: REQ-18702, REQ-18703, REQ-18704
- AC: AC-18702.1, AC-18703.1, AC-18703.2, AC-18703.5, AC-18704.1, AC-18704.4
- Files: src/components/dashboard/live/ReadStatus.tsx, src/components/dashboard/mobileUi.test.tsx, src/components/stats/StatsScreen.tsx, src/components/stats/StatsScreen.test.tsx, src/components/stats/board/SummaryRow.tsx, src/components/stats/board/report/ReportTab.tsx, src/components/stats/board/report/ReportTab.test.tsx, src/components/stats/board/mobileUi.test.tsx, src/components/patients/PlanCountTool.tsx, src/components/patients/PlanCountTool.test.tsx, src/components/patients/FollowupTool.tsx, src/components/patients/FollowupTool.test.tsx, src/components/patients/KakaoPanel.tsx, src/components/patients/KakaoPanel.test.tsx, src/components/patients/KakaoSendPanel.tsx, src/components/patients/KakaoSendPanel.test.tsx, src/components/patients/mobileUi.test.tsx
- Tests: src/components/dashboard/mobileUi.test.tsx, src/components/stats/board/mobileUi.test.tsx, src/components/patients/mobileUi.test.tsx
- TDD: required

## TASK-6: 운영 판(대시보드 매출 · 처방 묶음 줄)을 합친 뒤 맞춤
- Step: Phase 2
- REQ: REQ-18701
- AC: AC-18701.5
- Files: src/components/dashboard/live/MoneySection.tsx, src/components/dashboard/live/MoneySection.test.tsx, src/components/dashboard/summary/DailySection.tsx
- Tests: src/components/dashboard/live/MoneySection.test.tsx
- TDD: required

## TASK-7: 재 보니 넓던 탭(재고 · 수입지출 · 청구) 맞춤
- Step: Phase 2
- REQ: REQ-18705
- AC: AC-18705.4
- Files: src/components/inventory/ItemsTool.tsx, src/components/cashbook/home/HomeView.tsx, src/components/cashbook/home/StartView.tsx, src/components/cashbook/parts/Kpis.tsx, src/components/claim/DateStep.tsx, src/components/shell/mobileWidth.test.tsx
- Tests: src/components/shell/mobileWidth.test.tsx
- TDD: required

## TASK-4: 올린 뒤 폰 폭 재기
- Step: Phase 3
- REQ: REQ-18705
- AC: AC-18705.3
- Files: specs/mobile-ui/tasks.md
- Tests: (브라우저로 잼 — 배포 직후 운영 체험판에 412 × 915 isMobile, 모든 탭, 6초 뒤 innerWidth. 로컬 빌드는 이 PC 메모리가 모자라 운영 체험판으로 잰다)
- TDD: exempt
- 결과(2026-12-23):
  - 운영 06d8c908에서 재니 24개 탭 중 21개가 412였다. 재고 1,004 · 수입지출 819 · 청구 422는 넓었다 → TASK-7로 고쳤다.
  - 운영 689f2d71(dpl_8UtGdxEKFq72t1RNixPGAzuJXPSV)에서 다시 재니 24개 탭이 모두 innerWidth 412 · scrollWidth 412였다(체험판, 412 × 915 isMobile, 6초).
    - 잰 탭: 대시보드 · 통계 · 환자 · 청구 · 예약 · 업무일지 · 수납일지 · 카톡 · 재고 · 주소록 · 직원 · 고시 · 공지 · 일정 · 자료실 · 서식 · AI 보고 · MediAi · 수입지출 · ERP · 설정 · 관리자 · 컨설팅 · 입지.
  - 앱 확인 파일: `/.well-known/assetlinks.json`은 200 application/json이었다. `/.Well-Known/…` · `/.WELL-KNOWN/ASSETLINKS.JSON`은 307 → /login이었다.
