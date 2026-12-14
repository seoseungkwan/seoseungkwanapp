# 작업 분할: 가입 승인 목록 — 의원 숨기기 · 삭제(강제 탈퇴)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.

## TASK-1: 숨기기 · 삭제 DB
- REQ: REQ-13601, REQ-13602, REQ-13603
- AC: AC-13601.1, AC-13601.2, AC-13602.1, AC-13602.2, AC-13602.3, AC-13602.4, AC-13602.5, AC-13602.6, AC-13603.1
- Files: supabase/migrations/20261214200000_clinic_remove.sql
- Tests: supabase/clinicRemove.rls.test.ts
- TDD: required

## TASK-2: 부르는 층과 화면
- REQ: REQ-13601, REQ-13603, REQ-13604
- AC: AC-13601.3, AC-13601.4, AC-13601.5, AC-13603.2, AC-13604.1, AC-13604.2, AC-13604.3, AC-13604.4, AC-13604.5, AC-13604.6
- Files: src/lib/auth/adminRemove.ts, src/components/admin/AdminApplications.tsx, src/components/admin/DeleteClinicDialog.tsx, src/components/admin/applications.ts, src/lib/errors.ts, src/types/errors.ts
- Tests: src/lib/auth/adminRemove.test.ts, src/components/admin/clinicRemove.test.tsx, src/components/admin/AdminApplications.test.tsx, src/lib/errors.test.ts, src/app/(app)/admin/page.test.tsx
- TDD: required

## TASK-3: 문서
- REQ: REQ-13602
- AC: AC-13602.2
- Files: docs/ADR.md, docs/UI_GUIDE.md, CLAUDE.md
- TDD: exempt
- 비고: 설명 글만.
