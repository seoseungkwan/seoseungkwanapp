# 작업 분할: 휴가 고치기가 실패해도 원래 휴가 남기기

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다. SQL을 먼저 넣고 사이트에 올린다.

## TASK-1: DB 함수
- Step: Phase 1
- REQ: REQ-20201
- AC: AC-20201.1, AC-20201.2, AC-20201.3, AC-20201.4, AC-20201.5, AC-20201.6
- Files: supabase/migrations/20261224200000_leave_keep.sql, supabase/leaveKeep.rls.test.ts
- Tests: supabase/leaveKeep.rls.test.ts
- TDD: required

## TASK-2: 저장 · 체험판 · 화면 확인
- Step: Phase 2
- REQ: REQ-20202
- AC: AC-20202.1, AC-20202.2, AC-20202.3, AC-20202.4
- Files: src/lib/storage/staff.ts, src/lib/storage/staff.test.ts, src/lib/storage/staffLeave.test.ts, src/lib/demo/packs/office/staff.ts, src/lib/demo/packs/office/staffLeave.test.ts, src/components/staff/leave/LeaveEditor.tsx, src/components/staff/leave/LeaveEditor.test.tsx, docs/ARCHITECTURE.md
- Tests: src/lib/storage/staffLeave.test.ts, src/lib/demo/packs/office/staffLeave.test.ts, src/components/staff/leave/LeaveEditor.test.tsx
- TDD: required
