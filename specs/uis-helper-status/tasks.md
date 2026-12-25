# 작업 분할: 의사랑 병원도 도우미 현황 칸에

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: DB — 표와 함수 둘
- Step: Phase 1
- REQ: REQ-20501
- AC: AC-20501.1, AC-20501.2, AC-20501.3, AC-20501.4, AC-20501.5
- Files: supabase/migrations/20261225110000_uis_helper_seen.sql, supabase/uisHelperSeen.rls.test.ts
- Tests: supabase/uisHelperSeen.rls.test.ts
- TDD: required

## TASK-2: 판 적기 — 저장 함수와 두 자리
- Step: Phase 1
- REQ: REQ-20502
- AC: AC-20502.1, AC-20502.2, AC-20502.3
- Files: src/lib/storage/helperSeen.ts, src/lib/storage/helperSeen.test.ts, src/components/uispull/useUisDoor.ts, src/components/uispull/useUisDoor.test.tsx, src/components/uispull/UisPullProvider.test.tsx, src/components/erp/uis/phone/UisPhoneHost.tsx, src/components/erp/uis/phone/UisPhoneHost.test.tsx, src/components/erp/source.test.ts, src/lib/demo/walk.test.data.ts
- Tests: src/lib/storage/helperSeen.test.ts, src/components/uispull/useUisDoor.test.tsx, src/components/erp/uis/phone/UisPhoneHost.test.tsx, src/components/erp/source.test.ts
- TDD: required

## TASK-3: 읽기 · 셈 · 화면
- Step: Phase 1
- REQ: REQ-20503
- AC: AC-20503.1, AC-20503.2, AC-20503.3, AC-20503.4, AC-20503.5
- Files: src/lib/auth/adminSync.ts, src/lib/auth/adminSync.test.ts, src/lib/autoUpload/helperSeen.ts, src/lib/autoUpload/helperSeen.test.ts, src/components/admin/HelperCells.tsx, src/components/admin/HelperCells.test.tsx, src/components/admin/AdminApplications.tsx, src/components/admin/AdminApplications.test.tsx, src/components/admin/clinicRemove.test.tsx, src/components/ui/classes.test.ts, src/test/shots/admin.shots.test.tsx
- Tests: src/lib/auth/adminSync.test.ts, src/lib/autoUpload/helperSeen.test.ts, src/components/admin/HelperCells.test.tsx, src/components/admin/AdminApplications.test.tsx
- TDD: required

## TASK-4: 결정 기록
- Step: Phase 2
- REQ: REQ-20501
- AC: AC-20501.1
- Files: docs/ADR.md, docs/ARCHITECTURE.md
- Tests: supabase/uisHelperSeen.rls.test.ts
- TDD: exempt

## TASK-5: 로그인하지 않은 PC — DB 함수 하나
- Step: Phase 3
- REQ: REQ-20504
- AC: AC-20504.1, AC-20504.2
- Files: supabase/migrations/20261225150000_uis_key_helper_seen.sql, supabase/uisKeyHelperSeen.rls.test.ts
- Tests: supabase/uisKeyHelperSeen.rls.test.ts
- TDD: required

## TASK-6: 로그인하지 않은 PC — 조용한 불러오기가 판 적기
- Step: Phase 3
- REQ: REQ-20504
- AC: AC-20504.3, AC-20504.4
- Files: src/lib/storage/helperSeen.ts, src/lib/storage/helperSeen.test.ts, src/lib/storage/uisKeyClient.ts, src/lib/storage/uisKeyClient.test.ts, src/components/uispull/quiet/quietPull.ts, src/components/uispull/quiet/quietPull.test.ts, src/lib/demo/walk.test.data.ts
- Tests: src/lib/storage/helperSeen.test.ts, src/lib/storage/uisKeyClient.test.ts, src/components/uispull/quiet/quietPull.test.ts
- TDD: required

## TASK-7: 결정 기록 (REQ-20504)
- Step: Phase 4
- REQ: REQ-20504
- AC: AC-20504.1
- Files: docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md
- Tests: supabase/uisKeyHelperSeen.rls.test.ts
- TDD: exempt
