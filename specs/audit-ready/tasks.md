# 작업 분할: 청구 탭 실사 대비

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 시험 자료는 모두 지어낸 값이다. TASK-1 · 2 · 3은 나란히 한다(모양은 design.md 2 · 4절이 정한 그대로). TASK-4는 셋을 합친 뒤다

## TASK-1: Worker — 한 달 살펴보기 · 주사약 · 엑셀
- REQ: REQ-15302, REQ-15303, REQ-15304, REQ-15305, REQ-15309
- AC: AC-15302.5, AC-15303.1, AC-15303.2, AC-15303.3, AC-15303.5, AC-15304.3, AC-15305.1, AC-15305.2, AC-15305.3, AC-15305.4, AC-15305.5, AC-15305.6, AC-15309.1
- Files: src/types/audit.ts, src/lib/precheck/audit/*, src/lib/precheck/sheet.ts, src/lib/precheck/sheet.test.ts, src/lib/precheck/sam/notice.ts, src/lib/audit/drugSheet.ts, src/lib/audit/drugSheet.test.ts, src/workers/audit*, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/guardrails.test.ts
- Tests: src/lib/precheck/audit/scan.test.ts, src/lib/precheck/audit/drugs.test.ts, src/lib/precheck/audit/purchase.test.ts, src/lib/precheck/audit/excel.test.ts, src/lib/audit/drugSheet.test.ts, src/workers/auditJobs.test.ts, src/lib/errors.test.ts
- TDD: required

## TASK-2: 저장 표와 서류 · 통보 · 사례 칸
- REQ: REQ-15306, REQ-15307, REQ-15308, REQ-15309
- AC: AC-15306.1, AC-15306.2, AC-15306.3, AC-15307.1, AC-15307.2, AC-15307.3, AC-15307.4, AC-15308.1, AC-15308.2, AC-15309.2, AC-15309.3
- Files: supabase/migrations/20261217200000_audit_prep.sql, supabase/auditPrep.rls.test.ts, src/types/auditPrep.ts, src/lib/audit/prep.ts, src/lib/audit/prep.test.ts, src/lib/audit/cases.ts, src/lib/audit/cases.json, src/lib/audit/cases.test.ts, src/lib/storage/auditPrep.ts, src/lib/storage/auditPrep.test.ts, src/components/claim/audit/DocsTab.tsx, src/components/claim/audit/DocsTab.test.tsx, src/components/claim/audit/NoticeTab.tsx, src/components/claim/audit/NoticeTab.test.tsx, src/components/claim/audit/CasesTab.tsx, src/components/claim/audit/CasesTab.test.tsx, src/components/claim/audit/usePrep.ts
- Tests: supabase/auditPrep.rls.test.ts, src/lib/audit/prep.test.ts, src/lib/audit/cases.test.ts, src/lib/storage/auditPrep.test.ts, src/components/claim/audit/DocsTab.test.tsx, src/components/claim/audit/NoticeTab.test.tsx, src/components/claim/audit/CasesTab.test.tsx
- TDD: required
- 할 일: 목업 승인 대신 사용자 결정(requirements.md 배경)

## TASK-3: 살펴보기 · 위험한 곳 · 신고서 · 주사약 화면
- REQ: REQ-15302, REQ-15303, REQ-15304, REQ-15305
- AC: AC-15302.1, AC-15302.2, AC-15302.3, AC-15302.4, AC-15302.6, AC-15303.3, AC-15303.4, AC-15303.6, AC-15304.1, AC-15304.2, AC-15304.3, AC-15305.4, AC-15305.5
- Files: src/components/claim/audit/useAudit.ts, src/components/claim/audit/useAudit.test.tsx, src/components/claim/audit/auditLane.ts, src/components/claim/audit/auditLane.test.ts, src/components/claim/audit/months.ts, src/components/claim/audit/months.test.ts, src/components/claim/audit/report.ts, src/components/claim/audit/report.test.ts, src/components/claim/audit/RiskTab.tsx, src/components/claim/audit/RiskTab.test.tsx, src/components/claim/audit/ReportDialog.tsx, src/components/claim/audit/DrugTab.tsx, src/components/claim/audit/DrugTab.test.tsx, src/components/claim/audit/PurchasePick.tsx, src/components/claim/rows/AuditRows.tsx, src/components/claim/rows/AuditRows.test.tsx
- Tests: src/components/claim/audit/useAudit.test.tsx, src/components/claim/audit/auditLane.test.ts, src/components/claim/audit/months.test.ts, src/components/claim/audit/report.test.ts, src/components/claim/audit/RiskTab.test.tsx, src/components/claim/audit/DrugTab.test.tsx, src/components/claim/rows/AuditRows.test.tsx
- TDD: required
- 할 일: 목업 승인 대신 사용자 결정(requirements.md 배경)

## TASK-4: 청구 탭에 잇기 · 체험판 · 문서
- REQ: REQ-15301
- AC: AC-15301.1, AC-15301.2
- Files: src/components/claim/audit/AuditScreen.tsx, src/components/claim/audit/AuditScreen.test.tsx, src/components/claim/ClaimNav.tsx, src/components/claim/ClaimNav.test.tsx, src/app/(app)/claim/audit/*, src/components/demo/paths.ts, src/components/demo/screens.tsx, src/lib/demo/packs/claim/*, src/lib/demo/route.test.ts, src/components/shell/demoTabs.test.ts, docs/ADR.md, docs/mockups/audit-ready/*, CLAUDE.md
- Tests: src/components/claim/audit/AuditScreen.test.tsx, src/components/claim/ClaimNav.test.tsx, src/components/demo/screens.test.tsx, src/lib/demo/packs/claim/screens.test.tsx
- TDD: required
