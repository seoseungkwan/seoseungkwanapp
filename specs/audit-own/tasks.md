# 작업 분할: 실사 대비에 내가 볼 것 더하기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 시험 자료는 모두 지어낸 값이다. 차례: TASK-1 → TASK-2 → TASK-3

## TASK-1: 모양 · 글 · 저장 표
- REQ: REQ-15601, REQ-15605, REQ-15606
- AC: AC-15601.1, AC-15601.3, AC-15601.4, AC-15606.1, AC-15606.2, AC-15606.3
- Files: src/types/auditOwn.ts, src/types/audit.ts, src/types/errors.ts, src/lib/errors.ts, src/lib/errors.test.ts, src/lib/audit/own.ts, src/lib/audit/own.test.ts, src/lib/audit/prep.ts, src/lib/storage/auditRow.ts, src/lib/storage/auditPrep.ts, src/lib/storage/auditPrep.test.ts, src/lib/storage/auditOwn.ts, src/lib/storage/auditOwn.test.ts, supabase/migrations/20261218060000_audit_own.sql, supabase/auditOwn.rls.test.ts, supabase/clinicRemove.rls.test.ts
- Tests: src/lib/audit/own.test.ts, src/lib/storage/auditOwn.test.ts, supabase/auditOwn.rls.test.ts
- TDD: required

## TASK-2: Worker — 더한 항목과 차트 글 없는 날 찾기
- REQ: REQ-15602, REQ-15603, REQ-15604
- AC: AC-15602.1, AC-15602.2, AC-15602.3, AC-15602.4, AC-15602.5, AC-15603.1, AC-15603.4, AC-15604.1, AC-15604.2
- Files: src/lib/precheck/audit/*, src/lib/precheck/shape.ts, src/types/audit.ts, src/workers/auditJobs.ts, src/workers/auditJobs.test.ts, src/workers/auditClient.ts, src/workers/auditClient.test.ts, src/guardrails.test.ts
- Tests: src/lib/precheck/audit/own.test.ts, src/lib/precheck/audit/view.test.ts, src/workers/auditJobs.test.ts
- TDD: required

## TASK-3: 화면 · 체험판 · 문서
- REQ: REQ-15601, REQ-15603, REQ-15604, REQ-15605, REQ-15606
- AC: AC-15601.1, AC-15601.2, AC-15601.3, AC-15601.4, AC-15601.5, AC-15603.1, AC-15603.2, AC-15603.3, AC-15603.5, AC-15604.1, AC-15604.2, AC-15605.1, AC-15605.2, AC-15606.2, AC-15606.3, AC-15606.4
- Files: src/components/claim/audit/*, src/components/claim/rows/AuditRows.tsx, src/components/claim/rows/AuditRows.test.tsx, src/components/claim/rows/OwnDxForm.tsx, src/components/consulting/parts/Dialog.tsx, src/lib/demo/packs/claim/*, docs/ADR.md, docs/mockups/audit-own/*, CLAUDE.md
- Tests: src/components/claim/audit/OwnItems.test.tsx, src/components/claim/audit/CasesTab.test.tsx, src/components/claim/audit/useAudit.test.tsx, src/lib/demo/packs/claim/screens.test.tsx
- TDD: required
- 할 일: 목업 승인은 docs/mockups/audit-own/notes.md(2026-12-18 "바로 배포해")
