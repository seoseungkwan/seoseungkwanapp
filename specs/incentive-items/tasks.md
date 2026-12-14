# 작업 분할: 인센티브 치료 항목 — 가격 × 사람마다 %

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.

## TASK-1: DB
- REQ: REQ-13801
- AC: AC-13801.1, AC-13801.2, AC-13801.3, AC-13801.4, AC-13801.5
- Files: supabase/migrations/20261214400000_incentive_items.sql
- Tests: supabase/incentiveItems.rls.test.ts
- TDD: required

## TASK-2: 형과 셈
- REQ: REQ-13802
- AC: AC-13802.1, AC-13802.2, AC-13802.3, AC-13802.4, AC-13802.5, AC-13802.6
- Files: src/types/staff.ts, src/lib/staff/pay.ts, src/lib/staff/care.ts, src/components/staff/labels.ts, src/components/staff/pay/RulesEditor.tsx
- Tests: src/lib/staff/care.test.ts, src/lib/staff/pay.test.ts, src/lib/admin/compare/pay.test.ts, src/lib/storage/consulting.test.ts, src/components/admin/compare/useCompareData.test.tsx, src/components/admin/compare/stats/source.test.ts
- TDD: required

## TASK-3: 저장
- REQ: REQ-13803
- AC: AC-13803.1, AC-13803.2, AC-13803.3, AC-13803.4
- Files: src/lib/storage/staff.ts
- Tests: src/lib/storage/staff.test.ts, src/lib/storage/staffCare.test.ts
- TDD: required

## TASK-4: 화면
- REQ: REQ-13804, REQ-13805
- AC: AC-13804.1, AC-13804.2, AC-13804.3, AC-13804.4, AC-13804.5, AC-13804.6, AC-13804.7, AC-13805.1, AC-13805.2, AC-13805.3, AC-13805.4, AC-13805.5, AC-13805.6
- Files: src/components/staff/pay/usePayData.ts, src/components/staff/pay/PayView.tsx, src/components/staff/pay/IncentivePart.tsx, src/components/staff/pay/CareTables.tsx, src/components/staff/pay/CareEditor.tsx, src/components/staff/pay/parts.tsx
- Tests: src/components/staff/pay/care.test.tsx, src/components/staff/pay/payTestKit.tsx, src/components/staff/pay/IncentivePart.test.tsx, src/components/staff/pay/pcOnly.test.tsx, src/components/staff/viewMode.test.tsx, src/app/(app)/staff/staff.integration.test.tsx
- TDD: required

## TASK-5: 명세서
- REQ: REQ-13806
- AC: AC-13806.1, AC-13806.2
- Files: src/components/staff/pay/PaySlip.tsx
- Tests: src/components/staff/pay/PaySlip.test.tsx
- TDD: required

## TASK-6: 문서
- REQ: REQ-13801
- AC: AC-13801.1
- Files: docs/ADR.md, docs/UI_GUIDE.md
- TDD: exempt
- 비고: 설명 글만.

## TASK-7: 엑셀로 받기
- REQ: REQ-13807
- AC: AC-13807.1, AC-13807.2, AC-13807.3, AC-13807.4
- Files: src/lib/staff/incentiveExcel.ts, src/components/staff/pay/IncentivePart.tsx, src/components/staff/pay/PayView.tsx
- Tests: src/lib/staff/incentiveExcel.test.ts, src/components/staff/pay/careExcel.test.tsx, src/components/staff/viewMode.test.tsx
- TDD: required
