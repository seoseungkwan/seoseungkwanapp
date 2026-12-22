# 작업 분할: 병원별 도우미 현황 칸

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: DB — 표와 함수 셋
- Step: Phase 1
- REQ: REQ-18401
- AC: AC-18401.1, AC-18401.2, AC-18401.3, AC-18401.4, AC-18401.5, AC-18401.6
- Files: supabase/migrations/20261222160000_helper_seen.sql, supabase/helperSeen.rls.test.ts, supabase/quietUpload.rls.test.ts
- Tests: supabase/helperSeen.rls.test.ts, supabase/quietUpload.rls.test.ts
- TDD: required

## TASK-2: 판 적기 — 저장 함수와 두 자리
- Step: Phase 2
- REQ: REQ-18402
- AC: AC-18402.1, AC-18402.2, AC-18402.3, AC-18402.4
- Files: src/lib/storage/helperSeen.ts, src/lib/storage/helperSeen.test.ts, src/lib/storage/keyClient.ts, src/lib/storage/keyClient.test.ts, src/components/quiet/quietRun.ts, src/components/quiet/quietRun.test.ts, src/components/quiet/todayOnly.test.ts, src/components/quiet/QuietUpload.test.tsx, src/lib/demo/walk.test.data.ts, src/components/autoUpload/keyIssue.ts, src/components/autoUpload/keyIssue.test.ts, src/components/autoUpload/afterQuiet.test.tsx, src/components/autoUpload/AutoUpload.test.tsx, src/components/autoUpload/AutoUpload.snapshot.test.tsx
- Tests: src/lib/storage/helperSeen.test.ts, src/lib/storage/keyClient.test.ts, src/components/quiet/quietRun.test.ts, src/components/autoUpload/keyIssue.test.ts
- TDD: required

## TASK-3: 읽기와 칸 글
- Step: Phase 2
- REQ: REQ-18403
- AC: AC-18403.1, AC-18403.2, AC-18403.3
- Files: src/lib/auth/adminSync.ts, src/lib/auth/adminSync.test.ts, src/lib/autoUpload/helperSeen.ts, src/lib/autoUpload/helperSeen.test.ts
- Tests: src/lib/auth/adminSync.test.ts, src/lib/autoUpload/helperSeen.test.ts
- TDD: required

## TASK-4: 화면 — '도우미' 칸과 안내 줄
- Step: Phase 3
- REQ: REQ-18404
- AC: AC-18404.1, AC-18404.2, AC-18404.3, AC-18404.4, AC-18404.5
- Files: src/components/admin/HelperCells.tsx, src/components/admin/HelperCells.test.tsx, src/components/admin/AdminApplications.tsx, src/components/admin/AdminApplications.test.tsx, src/components/admin/clinicRemove.test.tsx, src/components/ui/classes.test.ts, src/test/shots/admin.shots.test.tsx
- Tests: src/components/admin/HelperCells.test.tsx, src/components/admin/AdminApplications.test.tsx
- TDD: required

## TASK-5: 결정 기록
- Step: Phase 3
- REQ: REQ-18401
- AC: AC-18401.4
- Files: docs/ADR.md, docs/ARCHITECTURE.md
- Tests: supabase/helperSeen.rls.test.ts
- TDD: exempt
