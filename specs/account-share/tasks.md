# 작업 분할: 한 계정으로 한 것은 어느 컴퓨터에서나 남기 (2차)

> 형식: `## TASK-n: 제목` 아래에 `- REQ:`, `- Files:`(수정 범위, glob 허용), `- Tests:`, `- TDD: required|exempt`.
> 승인되면 Files/Tests 에 적힌 경로만 수정할 수 있다. 작업 하나는 한 모듈·한 레이어만 다룬다.
> 도우미 · 비트 읽기 문장은 그대로다. 시험 자료는 모두 지어낸 값이다.

## TASK-1: 서버 표
- Step: Phase 1
- REQ: REQ-20903
- AC: AC-20903.1, AC-20903.2, AC-20903.3, AC-20903.4
- Files: supabase/migrations/20261225160000_contact_share.sql, supabase/contactShare.rls.test.ts
- Tests: supabase/contactShare.rls.test.ts
- TDD: required

## TASK-2: 열쇠 여는 차례와 서버 읽기를 같이 쓰게 떼기
- Step: Phase 1
- REQ: REQ-20902
- AC: AC-20902.1
- Files: src/lib/precheck/share/keyring.ts, src/lib/precheck/share/keyring.test.ts, src/workers/precheck/share.ts, src/components/claim/share/openKey.ts, src/components/claim/share/lane.ts, src/lib/storage/claimShare.ts, src/lib/storage/claimShare.test.ts, src/lib/storage/contactShare.ts, src/lib/storage/contactShare.test.ts, src/types/claimShare.ts, src/lib/demo/walk.test.data.ts
- Tests: src/lib/storage/contactShare.test.ts, src/lib/precheck/share/keyring.test.ts
- TDD: required

## TASK-3: 환자 Worker
- Step: Phase 2
- REQ: REQ-20901
- AC: AC-20901.2, AC-20901.3, AC-20901.4, AC-20901.5, AC-20901.6, AC-20901.7
- Files: src/workers/patients/share.ts, src/workers/patients/share.test.ts, src/workers/patients/handler.ts, src/workers/patients/handler.test.ts, src/workers/patients/jobs.ts, src/workers/patients/jobs.test.ts, src/types/patients.ts
- Tests: src/workers/patients/share.test.ts
- TDD: required

## TASK-4: 환자 화면 잇기
- Step: Phase 2
- REQ: REQ-20901, REQ-20902
- AC: AC-20901.1, AC-20901.7, AC-20901.8, AC-20902.1, AC-20902.2, AC-20902.3
- Files: src/components/patients/share/**, src/components/patients/PatientsScreen.tsx, src/components/patients/PatientsScreen.test.tsx, src/components/patients/PatientsEntry.tsx, src/components/patients/PatientsEntry.test.tsx, src/components/patients/usePlanPeople.ts, src/contactShareGuard.test.ts, src/guardrails.test.ts
- Tests: src/components/patients/share/lane.test.ts, src/components/patients/share/useContactShare.test.tsx, src/contactShareGuard.test.ts
- TDD: required

## TASK-5: 청구에서 고른 것
- Step: Phase 2
- REQ: REQ-20904
- AC: AC-20904.1, AC-20904.2, AC-20904.3, AC-20904.4, AC-20904.5, AC-20904.6
- Files: src/workers/precheck/jobs.ts, src/workers/precheck/*.test.ts, src/workers/precheck/*.test.data.ts, src/lib/precheck/share/state.ts, src/lib/precheck/share/state.test.ts, src/types/precheck.ts, src/components/claim/ClaimScreen.tsx, src/components/claim/ClaimScreen*.test.tsx, src/components/claim/rows/leftGroups.ts, src/components/claim/memo/MemoPanel.tsx, src/components/claim/memo/MemoPanel.test.tsx
- Tests: src/workers/precheck/picks.test.ts
- TDD: required

## TASK-6: 결정 기록
- Step: Phase 3
- REQ: REQ-20905
- AC: AC-20905.1
- Files: docs/ADR.md, docs/ARCHITECTURE.md, CLAUDE.md, src/contactShareGuard.test.ts
- Tests: src/contactShareGuard.test.ts
- TDD: exempt
