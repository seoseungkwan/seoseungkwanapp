# 작업 분할: 앱 왼쪽 위 — 병원 이름 대신 병원 로고

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- AC:`, `- Files:`(수정 범위), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다.

Phase 1 — TASK-1 · TASK-2

## TASK-1: 이름 자리에 로고
- REQ: REQ-12601
- AC: AC-12601.1, AC-12601.2, AC-12601.3, AC-12601.4, AC-12601.5
- Files: src/components/shell/HospitalBrand.tsx, src/components/shell/AppShell.tsx, src/lib/storage/clinicProfile.ts, src/types/clinicProfile.ts, src/components/settings/ClinicProfileCard.tsx, docs/ADR.md, docs/UI_GUIDE.md, docs/ARCHITECTURE.md
- Tests: src/components/shell/HospitalBrand.test.tsx, src/lib/storage/clinicProfile.test.ts, src/components/settings/ClinicProfileCard.test.tsx, src/components/shell/shell.test.tsx, src/components/shell/viewShell.test.tsx
- TDD: required
- 비고: `docs/ADR.md`(ADR-033 한 줄) · `docs/UI_GUIDE.md`(앱 틀 한 줄) · `docs/ARCHITECTURE.md`(clinic-logos 한 줄)는 설명 글만.

## TASK-2: 데스크 로고 읽기 정책
- REQ: REQ-12602
- AC: AC-12602.1, AC-12602.2
- Files: supabase/migrations/20261212120000_desk_logo.sql
- Tests: supabase/deskLogo.rls.test.ts
- TDD: required
